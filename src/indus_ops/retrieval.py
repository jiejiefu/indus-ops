"""可插拔檢索介面、SQLite FTS5 索引與 Reciprocal Rank Fusion（RRF）混合檢索。

Pluggable retrieval interface, SQLite FTS5 index, and Reciprocal Rank Fusion (RRF)
hybrid search without adding external embedding dependencies to the core package.
"""

from __future__ import annotations

import math
import sqlite3
from typing import Any, Protocol, Sequence

from .knowledge import search_chunks, tokenize


class EmbeddingProvider(Protocol):
    """選擇性語意嵌入介面；未提供時混合檢索會退回純詞彙檢索。

    Optional embedding provider protocol; hybrid search falls back to lexical-only when omitted.
    """

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]: ...


def _cosine_similarity(left: Sequence[float], right: Sequence[float]) -> float:
    """計算兩個等長向量的餘弦相似度；零向量回傳 0。 / Compute cosine similarity safely."""
    if len(left) != len(right) or not left:
        return 0.0
    dot = sum(a * b for a, b in zip(left, right))
    norm_l = math.sqrt(sum(a * a for a in left))
    norm_r = math.sqrt(sum(b * b for b in right))
    if norm_l == 0.0 or norm_r == 0.0:
        return 0.0
    return dot / (norm_l * norm_r)


def reciprocal_rank_fusion(
    ranked_lists: Sequence[Sequence[dict[str, Any]]],
    *,
    k: int = 60,
    limit: int = 5,
) -> list[dict[str, Any]]:
    """以 RRF 融合多路排序結果，保留每筆最佳原始引用中繼資料。

    Fuse multiple ranked result lists with Reciprocal Rank Fusion while preserving citation metadata.
    """
    if k < 1:
        raise ValueError("RRF constant k must be positive")
    scores: dict[str, float] = {}
    records: dict[str, dict[str, Any]] = {}
    for results in ranked_lists:
        for rank, item in enumerate(results, start=1):
            key = str(item["chunk_id"])
            scores[key] = scores.get(key, 0.0) + 1.0 / (k + rank)
            if key not in records:
                records[key] = dict(item)
    ordered = sorted(
        scores.items(),
        key=lambda pair: (-pair[1], str(records[pair[0]].get("title", "")), int(records[pair[0]].get("chunk_index", 0))),
    )
    return [{**records[chunk_id], "score": score} for chunk_id, score in ordered[:limit]]


class FTS5ChunkIndex:
    """以標準庫 SQLite FTS5 保存切塊與預先分詞欄位（支援英文詞與中文字元 2-gram）。

    Lightweight SQLite FTS5 index storing pre-tokenized English terms and Chinese 2-grams.
    """

    def __init__(self, database_path: str = ":memory:") -> None:
        self._conn = sqlite3.connect(database_path)
        self._conn.execute(
            """CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
                chunk_id UNINDEXED,
                equipment_type UNINDEXED,
                tokens
            )"""
        )
        self._chunks: dict[str, dict[str, Any]] = {}

    def close(self) -> None:
        self._conn.close()

    def __enter__(self) -> FTS5ChunkIndex:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def index_chunks(self, chunks: Sequence[dict[str, Any]]) -> None:
        """建立或重建索引；以空白連接 tokenize() 結果交由 FTS5 BM25 排序。"""
        with self._conn:
            self._conn.execute("DELETE FROM chunks_fts")
            self._chunks.clear()
            rows = []
            for item in chunks:
                chunk_id = str(item["chunk_id"])
                self._chunks[chunk_id] = dict(item)
                token_text = " ".join(tokenize(item["content"]))
                rows.append((chunk_id, str(item.get("equipment_type") or ""), token_text))
            self._conn.executemany(
                "INSERT INTO chunks_fts(chunk_id, equipment_type, tokens) VALUES (?, ?, ?)",
                rows,
            )

    def search(self, query: str, limit: int = 5, equipment_type: str | None = None) -> list[dict[str, Any]]:
        """以 FTS5 OR 查詢與內建 bm25() 排序；無有效詞彙時回傳空清單。"""
        terms = list(dict.fromkeys(tokenize(query)))
        if not terms or not self._chunks:
            return []
        # 雙引號包裹避免含連字號或特殊字元被 FTS5 解析成查詢運算子。
        fts_query = " OR ".join(f'"{term}"' for term in terms)
        if equipment_type:
            cursor = self._conn.execute(
                """SELECT chunk_id, bm25(chunks_fts) AS rank_score
                   FROM chunks_fts
                   WHERE chunks_fts MATCH ? AND (equipment_type = '' OR equipment_type = ?)
                   ORDER BY rank_score ASC
                   LIMIT ?""",
                (fts_query, equipment_type, limit),
            )
        else:
            cursor = self._conn.execute(
                """SELECT chunk_id, bm25(chunks_fts) AS rank_score
                   FROM chunks_fts
                   WHERE chunks_fts MATCH ?
                   ORDER BY rank_score ASC
                   LIMIT ?""",
                (fts_query, limit),
            )
        results: list[dict[str, Any]] = []
        for chunk_id, rank_score in cursor.fetchall():
            # SQLite bm25() 回傳值越小代表越相關，取負號以維持分數越大越相關的慣例。
            results.append({**self._chunks[chunk_id], "score": float(-rank_score)})
        return results


def cosine_search_chunks(
    query: str,
    chunks: Sequence[dict[str, Any]],
    provider: EmbeddingProvider,
    limit: int = 5,
    equipment_type: str | None = None,
) -> list[dict[str, Any]]:
    """使用外部注入的 EmbeddingProvider 進行向量相似度排序（不含預設模型）。"""
    candidates = [
        item
        for item in chunks
        if not equipment_type or not item.get("equipment_type") or item.get("equipment_type") == equipment_type
    ]
    if not query.strip() or not candidates:
        return []
    vectors = provider.embed_texts([query, *(item["content"] for item in candidates)])
    query_vec = vectors[0]
    scored = []
    for item, vec in zip(candidates, vectors[1:]):
        similarity = _cosine_similarity(query_vec, vec)
        if similarity > 0.0:
            scored.append({**item, "score": similarity})
    scored.sort(key=lambda item: (-item["score"], item["title"], item["chunk_index"]))
    return scored[:limit]


def hybrid_search_chunks(
    query: str,
    chunks: list[dict[str, Any]],
    *,
    limit: int = 5,
    equipment_type: str | None = None,
    embedding_provider: EmbeddingProvider | None = None,
    rrf_k: int = 60,
) -> list[dict[str, Any]]:
    """結合 BM25 詞彙檢索與選擇性語意檢索（RRF 融合）；無 provider 時自動退回 BM25。"""
    lexical_hits = search_chunks(query, chunks, limit=max(limit * 2, 10), equipment_type=equipment_type)
    if embedding_provider is None:
        return lexical_hits[:limit]
    semantic_hits = cosine_search_chunks(
        query,
        chunks,
        embedding_provider,
        limit=max(limit * 2, 10),
        equipment_type=equipment_type,
    )
    return reciprocal_rank_fusion([lexical_hits, semantic_hits], k=rrf_k, limit=limit)
