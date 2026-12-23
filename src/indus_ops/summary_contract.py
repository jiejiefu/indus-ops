"""受約束調查摘要契約與引用驗證器（含無 LLM 確定性 fallback）。

Constrained investigation summary contract and citation validator with a deterministic
no-LLM fallback. Every claim must cite a valid chunk_id or window_index.
"""

from __future__ import annotations

from typing import Any


class SummaryValidationError(ValueError):
    """摘要未滿足引用或邊界契約時拋出。"""


def validate_summary_claims(
    summary: dict[str, Any],
    *,
    allowed_chunk_ids: set[str],
    allowed_window_indexes: set[int],
) -> dict[str, Any]:
    """驗證每筆摘要陳述皆綁定既有證據（chunk_id 或 window_index），禁止捏造來源。

    Verify every statement references at least one valid chunk_id or window_index.
    Rejects unknown IDs and forbids overriding root_cause_status without human review.
    """
    if summary.get("root_cause_status") != "not_determined":
        raise SummaryValidationError("automated summary must keep root_cause_status='not_determined'")
    if summary.get("review_required") is not True:
        raise SummaryValidationError("automated summary must keep review_required=True")
    claims = summary.get("claims")
    if not isinstance(claims, list) or not claims:
        raise SummaryValidationError("summary must contain a non-empty 'claims' list")

    for index, claim in enumerate(claims):
        if not isinstance(claim, dict):
            raise SummaryValidationError(f"claim[{index}] must be a dict")
        statement = str(claim.get("statement", "")).strip()
        if not statement:
            raise SummaryValidationError(f"claim[{index}] has an empty statement")
        chunk_ids = [str(cid) for cid in claim.get("chunk_ids", [])]
        window_indexes = [int(wid) for wid in claim.get("window_indexes", [])]
        if not chunk_ids and not window_indexes:
            raise SummaryValidationError(f"claim[{index}] must cite at least one chunk_id or window_index")
        unknown_chunks = sorted(set(chunk_ids) - allowed_chunk_ids)
        if unknown_chunks:
            raise SummaryValidationError(f"claim[{index}] cites unknown chunk_ids: {unknown_chunks}")
        unknown_windows = sorted(set(window_indexes) - allowed_window_indexes)
        if unknown_windows:
            raise SummaryValidationError(f"claim[{index}] cites unknown window_indexes: {unknown_windows}")
    return summary


def build_deterministic_summary(report: dict[str, Any]) -> dict[str, Any]:
    """由既有確定性調查報告產生結構化摘要，作為無 LLM 或驗證失敗時的 fallback。

    Build a strictly grounded summary directly from the deterministic investigation report.
    """
    findings = report.get("signal_findings", {})
    change_points = [int(idx) for idx in findings.get("change_point_window_indexes", [])]
    model_alerts = findings.get("model_alerts", {})
    citations = report.get("knowledge_results", [])

    claims: list[dict[str, Any]] = []
    allowed_windows: set[int] = set(change_points)
    for model_name, details in sorted(model_alerts.items()):
        indexes = [int(idx) for idx in details.get("window_indexes", [])]
        if indexes:
            allowed_windows.update(indexes)
            claims.append(
                {
                    "statement": f"Model '{model_name}' exceeded its calibration threshold at window indexes {indexes}.",
                    "chunk_ids": [],
                    "window_indexes": indexes,
                }
            )
    if change_points:
        claims.append(
            {
                "statement": f"PELT detected structural feature change points at window indexes {change_points}.",
                "chunk_ids": [],
                "window_indexes": change_points,
            }
        )
    allowed_chunks = {str(item["chunk_id"]) for item in citations if "chunk_id" in item}
    if citations:
        for item in citations:
            claims.append(
                {
                    "statement": f"Reference '{item.get('title', item.get('source_name', 'unknown'))}' (rev {item.get('revision', 'unknown')}) provides supporting inspection context.",
                    "chunk_ids": [str(item["chunk_id"])],
                    "window_indexes": [],
                }
            )
    if not claims:
        # 報告無任何告警或變點時，仍保留明確紀錄並說明尚未判定根因。
        claims.append(
            {
                "statement": "No model alerts, change points, or knowledge citations were recorded for this investigation.",
                "chunk_ids": [],
                "window_indexes": [0],
            }
        )
        allowed_windows.add(0)

    summary = {
        "schema_version": "1.0",
        "generator": "deterministic_fallback_v1",
        "review_required": True,
        "root_cause_status": "not_determined",
        "claims": claims,
    }
    return validate_summary_claims(
        summary,
        allowed_chunk_ids=allowed_chunks,
        allowed_window_indexes=allowed_windows,
    )
