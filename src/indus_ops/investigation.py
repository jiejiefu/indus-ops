"""以明確工具步驟組合 PHM 與 Knowledge 證據。

Coordinate PHM and Knowledge evidence through explicit, deterministic tool steps.
"""

from __future__ import annotations

from typing import Any
from uuid import uuid4

from .database import Database, MissingRecordError, utc_now
from .knowledge import search_chunks
from .ollama_adapter import OllamaEmbeddingProvider, rerank_with_ollama
from .retrieval import hybrid_search_chunks
from .summary_contract import build_deterministic_summary


def run_investigation(
    database: Database,
    analysis_run_id: str,
    query: str,
    created_by: str,
    top_k: int = 5,
    equipment_type: str | None = None,
    title: str | None = None,
    use_hybrid: bool = False,
    use_ollama_rerank: bool = False,
) -> dict[str, Any]:
    """呼叫分析與文件檢索工具，建立可追溯且待人工確認的調查報告。

    Call analysis and retrieval tools, then create a traceable report for human review.
    """
    analysis = database.get_analysis_run(analysis_run_id)
    if analysis is None:
        raise MissingRecordError("analysis run not found")

    windows = analysis["windows"]
    alert_models = sorted({model for window in windows for model, alert in window.get("alerts", {}).items() if alert})
    model_alerts = {
        model: {
            "window_indexes": [window["window_index"] for window in windows if window.get("alerts", {}).get(model, False)],
            "thresholds": sorted({float(window["thresholds"][model]) for window in windows if window.get("thresholds", {}).get(model) is not None}),
        }
        for model in alert_models
    }

    # 指定設備類型時只用同類與通用文件，同類排前面，避免引到其他設備。
    # With an equipment type, keep same-type and general references only, same type first.
    knowledge_chunks = database.list_knowledge_chunks()
    if equipment_type:
        knowledge_chunks = [c for c in knowledge_chunks if c.get("equipment_type") in (equipment_type, "rotating_equipment", None)]
    wanted = max(top_k * 2, 10) if use_ollama_rerank else top_k
    pool_size = max(len(knowledge_chunks), 1) if equipment_type else wanted
    retrieval_method = "bm25_lexical_v1"
    if use_hybrid:
        try:
            matches = hybrid_search_chunks(query, knowledge_chunks, limit=pool_size, embedding_provider=OllamaEmbeddingProvider())
            retrieval_method = "hybrid_bm25_ollama_rrf_v1"
        except RuntimeError:
            matches = search_chunks(query, knowledge_chunks, limit=pool_size)
            retrieval_method = "bm25_lexical_fallback_v1"
    else:
        matches = search_chunks(query, knowledge_chunks, limit=pool_size)
    if equipment_type:
        matches = sorted(matches, key=lambda item: item.get("equipment_type") != equipment_type)[:wanted]
    if use_ollama_rerank and matches:
        matches, reranked = rerank_with_ollama(query, matches, top_k=top_k)
        retrieval_method = f"{retrieval_method}+{'rerank' if reranked else 'rerank_unavailable'}"
    citations = [
        {
            "chunk_id": item["chunk_id"],
            "document_id": item["document_id"],
            "title": item["title"],
            "source_name": item["source_name"],
            "source_type": item["source_type"],
            "revision": item["revision"],
            "source_sha256": item["source_sha256"],
            "chunk_index": item["chunk_index"],
            "start_char": item["start_char"],
            "end_char": item["end_char"],
            "score": round(item["score"], 6),
            "excerpt": item["content"],
        }
        for item in matches
    ]
    change_points = analysis["change_points_window_index"]
    incident_id = str(uuid4())

    report = {
        "schema_version": "1.0",
        "workflow": "phm_knowledge_investigation_v1",
        "generated_at": utc_now(),
        "review_required": True,
        "root_cause_status": "not_determined",
        "user_query": query,
        "analysis_evidence": {
            "analysis_run_id": analysis["id"],
            "equipment_id": analysis["equipment_id"],
            "source_filename": analysis["source_filename"],
            "source_sha256": analysis["source_sha256"],
            "sample_rate_hz": analysis["sample_rate_hz"],
            "signal_unit": analysis["signal_unit"],
            "feature_set": analysis["feature_set"],
            "nyquist_hz": analysis["sample_rate_hz"] / 2,
            "sample_count": analysis["sample_count"],
            "window_seconds": analysis["window_seconds"],
            "baseline_filename": analysis["baseline_filename"],
            "baseline_sha256": analysis["baseline_sha256"],
            "baseline_training_windows": analysis["baseline_training_windows"],
            "baseline_calibration_windows": analysis["baseline_calibration_windows"],
            "algorithm_versions": analysis["algorithm_versions"],
        },
        "signal_findings": {
            "change_point_window_indexes": change_points,
            "model_alerts": model_alerts,
            "alerted_model_count": len(model_alerts),
        },
        "retrieval_method": retrieval_method,
        "knowledge_results": citations,
        "limitations": [
            "Model alerts indicate score threshold crossings; they do not establish a fault cause.",
            "Knowledge matches are retrieved excerpts; lexical fallback may omit relevant paraphrases.",
            "No maintenance action is recommended without qualified engineer review.",
        ],
        "tool_trace": [
            {"tool": "get_analysis_run", "input": {"analysis_run_id": analysis_run_id}, "result": "analysis evidence loaded"},
            {"tool": "search_knowledge", "input": {"query": query, "top_k": top_k, "equipment_type": equipment_type, "retrieval_method": retrieval_method}, "result_count": len(citations)},
            {"tool": "create_incident", "input": {"analysis_run_id": analysis_run_id, "incident_id": incident_id}, "result": "open incident created"},
        ],
    }
    report["grounded_summary"] = build_deterministic_summary(report)
    summary = (
        f"Evidence collection found change points at windows {change_points}; "
        f"{len(model_alerts)} model(s) flagged at least one window and {len(citations)} knowledge excerpt(s) matched. "
        "Root cause is not determined. Qualified engineer review is required."
    )
    incident = database.create_incident(
        {
            "id": incident_id,
            "analysis_run_id": analysis_run_id,
            "title": title or f"Investigation: {analysis['equipment_id']}",
            "summary": summary,
            "created_by": created_by,
            "knowledge_chunk_ids": [item["chunk_id"] for item in citations],
            "investigation_report": report,
        }
    )
    return {"incident_id": incident["id"], "status": "open", "report": report}
