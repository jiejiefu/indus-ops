"""受約束調查摘要契約與本機 Ollama adapter 回退行為的回歸測試。

Regression tests for the constrained summary contract and Ollama adapter fallback.
"""

from __future__ import annotations

import unittest

from indus_ops.ollama_adapter import rerank_with_ollama
from indus_ops.summary_contract import (
    SummaryValidationError,
    build_deterministic_summary,
    validate_summary_claims,
)


class SummaryContractTests(unittest.TestCase):
    def test_deterministic_summary_passes_validation(self) -> None:
        report = {
            "signal_findings": {
                "change_point_window_indexes": [15, 20],
                "model_alerts": {"lof": {"window_indexes": [18, 19, 20]}},
            },
            "knowledge_results": [
                {"chunk_id": "bearing:0", "title": "Bearing Inspection", "revision": "1.0"}
            ],
        }
        summary = build_deterministic_summary(report)
        self.assertEqual(summary["root_cause_status"], "not_determined")
        self.assertTrue(summary["review_required"])
        self.assertEqual(len(summary["claims"]), 3)

    def test_rejects_unknown_citations_and_root_cause_override(self) -> None:
        base_claim = {"statement": "Observed alert.", "chunk_ids": ["bearing:0"], "window_indexes": []}
        with self.assertRaises(SummaryValidationError):
            validate_summary_claims(
                {
                    "root_cause_status": "not_determined",
                    "review_required": True,
                    "claims": [{"statement": "Bad chunk", "chunk_ids": ["fake:9"], "window_indexes": []}],
                },
                allowed_chunk_ids={"bearing:0"},
                allowed_window_indexes={1},
            )
        with self.assertRaises(SummaryValidationError):
            validate_summary_claims(
                {
                    "root_cause_status": "not_determined",
                    "review_required": True,
                    "claims": [{"statement": "Bad window", "chunk_ids": [], "window_indexes": [99]}],
                },
                allowed_chunk_ids={"bearing:0"},
                allowed_window_indexes={1},
            )
        with self.assertRaises(SummaryValidationError):
            validate_summary_claims(
                {
                    "root_cause_status": "confirmed_bearing_fault",
                    "review_required": True,
                    "claims": [base_claim],
                },
                allowed_chunk_ids={"bearing:0"},
                allowed_window_indexes={1},
            )

    def test_rerank_falls_back_to_original_scores_when_endpoint_unreachable(self) -> None:
        docs = [
            {"chunk_id": "a", "content": "first", "score": 0.2},
            {"chunk_id": "b", "content": "second", "score": 0.9},
        ]
        # 使用無效本機埠號模擬 Ollama 未啟動，應平滑退回原分數排序。
        ranked, applied = rerank_with_ollama("query", docs, top_k=2, base_url="http://127.0.0.1:1", timeout_s=0.5)
        self.assertFalse(applied)
        self.assertEqual([item["chunk_id"] for item in ranked], ["b", "a"])


if __name__ == "__main__":
    unittest.main()
