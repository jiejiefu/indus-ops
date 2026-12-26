"""選擇性本機 Ollama Embedding / Reranker adapter（純標準庫實作，零額外依賴）。

Optional local Ollama embedding and reranker adapter using stdlib urllib only.
Matches the Hybrid RAG pattern (bge-m3 + BM25/FTS5 + optional bge-reranker-v2-m3)
while falling back cleanly to lexical retrieval when Ollama is unavailable.
"""

from __future__ import annotations

import json
import os
from typing import Any, Sequence
from urllib import error, request


def _post_json(url: str, payload: dict[str, Any], timeout_s: float) -> dict[str, Any]:
    body = json.dumps(payload).encode("utf-8")
    req = request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
    with request.urlopen(req, timeout=timeout_s) as response:
        return json.loads(response.read().decode("utf-8"))


class OllamaEmbeddingProvider:
    """呼叫本機 Ollama `/api/embeddings`（預設 `bge-m3`）。"""

    def __init__(
        self,
        base_url: str | None = None,
        model: str | None = None,
        timeout_s: float = 30.0,
    ) -> None:
        self.base_url = (base_url or os.getenv("INDUS_OPS_OLLAMA_URL", "http://127.0.0.1:11434")).rstrip("/")
        self.model = model or os.getenv("INDUS_OPS_EMBEDDING_MODEL", "bge-m3")
        self.timeout_s = timeout_s

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        """逐筆取得文字向量；服務不可用時拋出 RuntimeError 供上層決定是否回退。"""
        url = f"{self.base_url}/api/embeddings"
        vectors: list[list[float]] = []
        for text in texts:
            try:
                data = _post_json(url, {"model": self.model, "prompt": text}, timeout_s=self.timeout_s)
            except (error.URLError, TimeoutError, json.JSONDecodeError) as exc:
                raise RuntimeError(f"Ollama embedding request failed ({self.base_url}, model={self.model}): {exc}") from exc
            embedding = data.get("embedding")
            if not isinstance(embedding, list) or not embedding:
                raise RuntimeError(f"Ollama embedding response missing 'embedding' list for model={self.model}")
            vectors.append([float(value) for value in embedding])
        return vectors


def rerank_with_ollama(
    query: str,
    documents: Sequence[dict[str, Any]],
    *,
    top_k: int = 5,
    base_url: str | None = None,
    model: str | None = None,
    timeout_s: float = 30.0,
) -> tuple[list[dict[str, Any]], bool]:
    """嘗試以 Ollama `/api/rerank`（預設 `bge-reranker-v2-m3`）重排；失敗時回退原分數。第二個回傳值表示重排是否實際套用。"""
    if not documents:
        return [], False
    resolved_url = (base_url or os.getenv("INDUS_OPS_OLLAMA_URL", "http://127.0.0.1:11434")).rstrip("/")
    resolved_model = model or os.getenv("INDUS_OPS_RERANKER_MODEL", "bge-reranker-v2-m3")
    try:
        data = _post_json(
            f"{resolved_url}/api/rerank",
            {
                "model": resolved_model,
                "query": query,
                "documents": [str(doc.get("content", "")) for doc in documents],
                "top_n": top_k,
            },
            timeout_s=timeout_s,
        )
        results = data.get("results")
        if isinstance(results, list) and results:
            ranked: list[dict[str, Any]] = []
            for item in results:
                idx = int(item["index"])
                if 0 <= idx < len(documents):
                    ranked.append({**documents[idx], "score": float(item.get("relevance_score", 0.0))})
            if ranked:
                return ranked[:top_k], True
    except (error.URLError, TimeoutError, KeyError, ValueError, json.JSONDecodeError):
        pass
    ordered = sorted(documents, key=lambda item: float(item.get("score", 0.0)), reverse=True)
    return ordered[:top_k], False
