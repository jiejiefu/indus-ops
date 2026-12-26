"""評估 Knowledge BM25 詞彙檢索基線的 Recall@k 與 MRR。

Evaluate the BM25 lexical retrieval baseline using Recall@k and MRR.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from collections import defaultdict
from pathlib import Path
from typing import Any

from indus_ops.knowledge import search_chunks, split_chunks
from indus_ops.ollama_adapter import OllamaEmbeddingProvider, rerank_with_ollama
from indus_ops.retrieval import FTS5ChunkIndex, hybrid_search_chunks, reciprocal_rank_fusion


def _load_corpus(knowledge_dir: Path) -> list[dict[str, Any]]:
    """讀取目錄下的 Markdown 文件並切塊，模擬資料庫索引結構。 / Load and chunk markdown references."""
    chunks: list[dict[str, Any]] = []
    for path in sorted(knowledge_dir.glob("*.md")):
        content = path.read_text(encoding="utf-8")
        digest = hashlib.sha256(content.encode("utf-8")).hexdigest()
        title = content.splitlines()[0].lstrip("# ").strip() if content.strip() else path.stem
        for chunk in split_chunks(content):
            chunks.append(
                {
                    "chunk_id": f"{path.stem}:{chunk['chunk_index']}",
                    "document_id": path.stem,
                    "title": title,
                    "source_name": path.name,
                    "source_sha256": digest,
                    "equipment_type": "rotating_equipment",
                    **chunk,
                }
            )
    return chunks


def _score_metrics(rows: list[dict[str, Any]]) -> dict[str, float]:
    """彙整一組查詢的 Recall@1/3/5 與 MRR。 / Aggregate Recall@1/3/5 and MRR across queries."""
    total = max(len(rows), 1)
    return {
        "query_count": len(rows),
        "recall_at_1": sum(1 for row in rows if row["rank"] is not None and row["rank"] <= 1) / total,
        "recall_at_3": sum(1 for row in rows if row["rank"] is not None and row["rank"] <= 3) / total,
        "recall_at_5": sum(1 for row in rows if row["rank"] is not None and row["rank"] <= 5) / total,
        "mrr": sum(1.0 / row["rank"] for row in rows if row["rank"] is not None) / total,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--knowledge-dir", type=Path, default=Path("data/synthetic/knowledge"))
    parser.add_argument("--queries", type=Path, default=Path("data/synthetic/knowledge/eval_queries.json"))
    parser.add_argument(
        "--retriever",
        choices=("bm25", "fts5", "rrf_bm25_fts5", "hybrid_ollama", "hybrid_ollama_rerank"),
        default="bm25",
    )
    parser.add_argument("--embedding-model", default="bge-m3")
    parser.add_argument("--top-k", type=int, default=5)
    parser.add_argument("--output", type=Path, default=Path("artifacts/knowledge-eval/bm25-baseline.json"))
    args = parser.parse_args()

    chunks = _load_corpus(args.knowledge_dir)
    payload = json.loads(args.queries.read_text(encoding="utf-8"))
    queries = payload["queries"]

    fts_index = FTS5ChunkIndex()
    fts_index.index_chunks(chunks)
    embedding_provider = (
        OllamaEmbeddingProvider(model=args.embedding_model)
        if args.retriever in ("hybrid_ollama", "hybrid_ollama_rerank")
        else None
    )

    results: list[dict[str, Any]] = []
    by_category: dict[str, list[dict[str, Any]]] = defaultdict(list)

    try:
        for item in queries:
            expected = set(item["expected_sources"])
            if args.retriever == "bm25":
                hits = search_chunks(item["query"], chunks, limit=args.top_k, equipment_type="rotating_equipment")
            elif args.retriever == "fts5":
                hits = fts_index.search(item["query"], limit=args.top_k, equipment_type="rotating_equipment")
            elif args.retriever == "rrf_bm25_fts5":
                bm25_hits = search_chunks(item["query"], chunks, limit=max(args.top_k * 2, 10), equipment_type="rotating_equipment")
                fts_hits = fts_index.search(item["query"], limit=max(args.top_k * 2, 10), equipment_type="rotating_equipment")
                hits = reciprocal_rank_fusion([bm25_hits, fts_hits], limit=args.top_k)
            else:
                hits = hybrid_search_chunks(
                    item["query"],
                    chunks,
                    limit=max(args.top_k * 2, 10) if args.retriever == "hybrid_ollama_rerank" else args.top_k,
                    equipment_type="rotating_equipment",
                    embedding_provider=embedding_provider,
                )
                if args.retriever == "hybrid_ollama_rerank":
                    hits, reranked = rerank_with_ollama(item["query"], hits, top_k=args.top_k)
                    if not reranked:
                        raise SystemExit("rerank unavailable; refusing to record results as reranked")
            rank: int | None = None
            for index, hit in enumerate(hits, start=1):
                if hit["source_name"] in expected:
                    rank = index
                    break
            row = {
                "id": item["id"],
                "category": item["category"],
                "query": item["query"],
                "expected_sources": sorted(expected),
                "rank": rank,
                "returned_sources": [hit["source_name"] for hit in hits],
            }
            results.append(row)
            by_category[item["category"]].append(row)
    finally:
        fts_index.close()

    summary = {
        "synthetic_only": True,
        "retriever": args.retriever,
        "corpus_document_count": len({chunk["source_name"] for chunk in chunks}),
        "corpus_chunk_count": len(chunks),
        "top_k": args.top_k,
        "overall": _score_metrics(results),
        "by_category": {cat: _score_metrics(rows) for cat, rows in sorted(by_category.items())},
        "queries": results,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    overall = summary["overall"]
    print(f"Wrote {args.retriever} retrieval eval ({summary['corpus_document_count']} docs, {len(results)} queries) to {args.output}")
    print(
        f"overall: R@1={overall['recall_at_1']:.3f} R@3={overall['recall_at_3']:.3f} "
        f"R@5={overall['recall_at_5']:.3f} MRR={overall['mrr']:.3f}"
    )
    for cat, metrics in summary["by_category"].items():
        print(
            f"  {cat}: R@1={metrics['recall_at_1']:.3f} R@3={metrics['recall_at_3']:.3f} "
            f"R@5={metrics['recall_at_5']:.3f} MRR={metrics['mrr']:.3f}"
        )


if __name__ == "__main__":
    main()
