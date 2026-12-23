"""可插拔檢索介面、SQLite FTS5 與 RRF 融合的回歸測試。

Regression tests for the pluggable retrieval interface, SQLite FTS5 index, and RRF fusion.
"""

from __future__ import annotations

import unittest
from typing import Sequence

from indus_ops.retrieval import FTS5ChunkIndex, hybrid_search_chunks, reciprocal_rank_fusion


def _sample_chunks() -> list[dict[str, object]]:
    return [
        {
            "chunk_id": "bearing:0",
            "title": "Bearing Inspection",
            "chunk_index": 0,
            "equipment_type": "rotating_equipment",
            "content": "Inspect repeated high frequency impact and lubricant contamination.",
        },
        {
            "chunk_id": "looseness-zh:0",
            "title": "機械鬆動與基礎固定調查參考",
            "chunk_index": 0,
            "equipment_type": "rotating_equipment",
            "content": "檢查螺栓與基礎結構位置，整體振動幅值變大可能與機械鬆動相關。",
        },
        {
            "chunk_id": "alignment:0",
            "title": "Alignment Check",
            "chunk_index": 0,
            "equipment_type": "rotating_equipment",
            "content": "Compare axial and radial vibration at shaft running speed harmonics.",
        },
    ]


class _StubEmbeddingProvider:
    """僅供測試使用的確定性向量替身，不依賴外部模型。"""

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        vectors: list[list[float]] = []
        for text in texts:
            lowered = text.lower()
            if "anchor" in lowered or "bolts" in lowered or "螺栓" in text or "鬆動" in text:
                vectors.append([0.0, 1.0])
            elif "bearing" in lowered or "impact" in lowered:
                vectors.append([1.0, 0.0])
            else:
                vectors.append([0.1, 0.1])
        return vectors


class RetrievalTests(unittest.TestCase):
    def test_fts5_indexes_english_and_traditional_chinese_chunks(self) -> None:
        chunks = _sample_chunks()
        with FTS5ChunkIndex() as index:
            index.index_chunks(chunks)
            en_hits = index.search("high frequency impact", limit=3, equipment_type="rotating_equipment")
            zh_hits = index.search("機械鬆動 螺栓", limit=3, equipment_type="rotating_equipment")
        self.assertEqual(en_hits[0]["chunk_id"], "bearing:0")
        self.assertGreater(en_hits[0]["score"], 0.0)
        self.assertEqual(zh_hits[0]["chunk_id"], "looseness-zh:0")
        self.assertGreater(zh_hits[0]["score"], 0.0)

    def test_rrf_combines_and_deduplicates_ranked_lists(self) -> None:
        chunks = _sample_chunks()
        fused = reciprocal_rank_fusion([[chunks[0], chunks[2]], [chunks[2], chunks[0]]], k=60, limit=2)
        self.assertEqual(len(fused), 2)
        self.assertEqual({item["chunk_id"] for item in fused}, {"bearing:0", "alignment:0"})
        self.assertAlmostEqual(fused[0]["score"], fused[1]["score"])

    def test_hybrid_search_falls_back_to_bm25_and_accepts_embedding_provider(self) -> None:
        chunks = _sample_chunks()
        query = "baseplate anchor bolts shaking"
        lexical_only = hybrid_search_chunks(query, chunks, limit=3, embedding_provider=None)
        self.assertEqual(lexical_only, [])

        with_provider = hybrid_search_chunks(
            query,
            chunks,
            limit=3,
            embedding_provider=_StubEmbeddingProvider(),
        )
        self.assertGreater(len(with_provider), 0)
        self.assertEqual(with_provider[0]["chunk_id"], "looseness-zh:0")


if __name__ == "__main__":
    unittest.main()
