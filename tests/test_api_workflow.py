"""FastAPI 端到端證據流程回歸檢查。 / FastAPI end-to-end evidence workflow regression checks."""

from __future__ import annotations

import asyncio
import atexit
import hashlib
import json
import os
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import patch


# module-level ASGI app 建立時使用隔離暫存資料庫，避免測試碰觸 repo 或使用者資料。
# Keep the module-level ASGI app isolated from repository and user databases.
_api_import_directory = tempfile.TemporaryDirectory(prefix="indus-ops-api-import-")
atexit.register(_api_import_directory.cleanup)
_previous_db = os.environ.get("INDUS_OPS_DB")
os.environ["INDUS_OPS_DB"] = str(Path(_api_import_directory.name) / "module.sqlite3")
try:
    from indus_ops.api import create_app
finally:
    if _previous_db is None:
        os.environ.pop("INDUS_OPS_DB", None)
    else:
        os.environ["INDUS_OPS_DB"] = _previous_db


def asgi_request(app: Any, method: str, path: str, payload: dict[str, Any] | None = None) -> tuple[int, dict[str, Any]]:
    """以標準庫組出單一 ASGI HTTP 請求並解析 JSON 回應。 / Send one ASGI HTTP request using only the standard library."""
    body = json.dumps(payload or {}).encode("utf-8") if method != "GET" else b""
    messages: list[dict[str, Any]] = []
    request_sent = False

    async def receive() -> dict[str, Any]:
        nonlocal request_sent
        if request_sent:
            return {"type": "http.disconnect"}
        request_sent = True
        return {"type": "http.request", "body": body, "more_body": False}

    async def send(message: dict[str, Any]) -> None:
        messages.append(message)

    async def invoke() -> None:
        encoded_path = path.encode("utf-8")
        await app(
            {
                "type": "http",
                "asgi": {"version": "3.0", "spec_version": "2.3"},
                "http_version": "1.1",
                "method": method,
                "scheme": "http",
                "path": path,
                "raw_path": encoded_path,
                "root_path": "",
                "query_string": b"",
                "headers": [
                    (b"host", b"testserver"),
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode("ascii")),
                ],
                "client": ("127.0.0.1", 12345),
                "server": ("testserver", 80),
                "state": {},
            },
            receive,
            send,
        )

    asyncio.run(invoke())
    start = next(message for message in messages if message["type"] == "http.response.start")
    response_body = b"".join(message.get("body", b"") for message in messages if message["type"] == "http.response.body")
    return int(start["status"]), json.loads(response_body) if response_body else {}


class ApiWorkflowTests(unittest.TestCase):
    """驗證由 PHM 證據到 Knowledge 引用與單次人工審核的完整路徑。 / Verify the PHM-to-knowledge-to-review path."""

    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        self.app = create_app(Path(self.directory.name) / "workflow.sqlite3")

    def tearDown(self) -> None:
        self.directory.cleanup()

    def test_feature_set_and_unavailable_rerank_are_recorded_truthfully(self) -> None:
        asgi_request(self.app, "POST", "/v1/equipment", {"equipment_id": "P1", "name": "pump", "equipment_type": "pump"})
        _, analysis = asgi_request(self.app, "POST", "/v1/analysis-runs", {
            "equipment_id": "P1", "source_filename": "a.csv", "source_sha256": "0" * 64,
            "sample_rate_hz": 2000, "sample_count": 2000, "window_seconds": 1, "feature_set": "extended",
            "windows": [{"window_index": 0, "start_sample": 0, "end_sample": 2000, "start_s": 0, "end_s": 1, "features": {"rms": 1}}],
        })
        asgi_request(self.app, "POST", "/v1/knowledge/documents", {"source_name": "s", "title": "t", "content": "bearing impact"})
        with patch.dict(os.environ, {"INDUS_OPS_OLLAMA_URL": "http://127.0.0.1:1"}):
            status_code, result = asgi_request(self.app, "POST", "/v1/investigations", {
                "analysis_run_id": analysis["id"], "query": "bearing", "created_by": "me", "use_ollama_rerank": True,
            })
        self.assertEqual(status_code, 201)
        self.assertEqual(result["report"]["analysis_evidence"]["feature_set"], "extended")
        self.assertEqual(result["report"]["retrieval_method"], "bm25_lexical_v1+rerank_unavailable")

    def test_csv_upload_creates_reviewable_incident_and_rejects_bad_input(self) -> None:
        content = "signal\n" + "\n".join(str((index % 20) / 20) for index in range(8000))
        status_code, result = asgi_request(self.app, "POST", "/v1/uploads/analyze", {
            "equipment_id": "UP-1", "filename": "../../run.csv", "content": content,
        })
        self.assertEqual(status_code, 201, result)
        evidence = result["report"]["analysis_evidence"]
        self.assertEqual(evidence["source_filename"], "run.csv")
        self.assertEqual(evidence["source_sha256"], hashlib.sha256(content.encode()).hexdigest())
        self.assertEqual(evidence["feature_set"], "core_bp_env")
        status_code, error = asgi_request(self.app, "POST", "/v1/uploads/analyze", {
            "equipment_id": "UP-1", "filename": "bad.csv", "content": "nope\n1",
        })
        self.assertEqual(status_code, 422)
        self.assertNotIn(tempfile.gettempdir(), error["detail"])

    def test_analysis_investigation_citation_snapshot_and_single_review(self) -> None:
        status_code, equipment = asgi_request(
            self.app,
            "POST",
            "/v1/equipment",
            {
                "equipment_id": "PUMP-TEST-001",
                "name": "Synthetic pump",
                "equipment_type": "rotating_equipment",
                "sample_rate_hz": 2_000,
            },
        )
        self.assertEqual(status_code, 201, equipment)

        analysis_payload = {
            "equipment_id": "PUMP-TEST-001",
            "source_filename": "vibration.csv",
            "source_sha256": hashlib.sha256(b"synthetic vibration").hexdigest(),
            "sample_rate_hz": 2_000,
            "signal_unit": "m/s^2",
            "sample_count": 2_000,
            "window_seconds": 1,
            "algorithm_versions": {"feature_extractor": "1.0"},
            "change_points_window_index": [],
            "windows": [
                {
                    "window_index": 0,
                    "start_sample": 0,
                    "end_sample": 2_000,
                    "start_s": 0,
                    "end_s": 1,
                    "features": {"rms": 0.42},
                    "anomaly_scores": {"isolation_forest": 0.9},
                    "thresholds": {"isolation_forest": 0.7},
                    "alerts": {"isolation_forest": True},
                }
            ],
        }
        status_code, analysis = asgi_request(self.app, "POST", "/v1/analysis-runs", analysis_payload)
        self.assertEqual(status_code, 201, analysis)
        analysis_id = analysis["id"]

        document_content = "Bearing inspection: check bearing vibration, housing looseness, and mounting bolts before changing the operating load."
        status_code, document = asgi_request(
            self.app,
            "POST",
            "/v1/knowledge/documents",
            {
                "source_name": "bearing-guide.md",
                "title": "Synthetic bearing inspection guide",
                "source_type": "synthetic_reference",
                "revision": "r1",
                "equipment_type": "rotating_equipment",
                "content": document_content,
            },
        )
        self.assertEqual(status_code, 201, document)

        status_code, investigation = asgi_request(
            self.app,
            "POST",
            "/v1/investigations",
            {
                "analysis_run_id": analysis_id,
                "query": "bearing vibration housing looseness",
                "created_by": "test-engineer",
                "equipment_type": "rotating_equipment",
                "title": "Synthetic bearing review",
            },
        )
        self.assertEqual(status_code, 201, investigation)
        incident_id = investigation["incident_id"]
        self.assertEqual(investigation["report"]["root_cause_status"], "not_determined")
        self.assertTrue(investigation["report"]["review_required"])
        self.assertEqual(investigation["report"]["analysis_evidence"]["signal_unit"], "m/s^2")
        self.assertEqual(len(investigation["report"]["knowledge_results"]), 1)

        status_code, incident = asgi_request(self.app, "GET", f"/v1/incidents/{incident_id}")
        self.assertEqual(status_code, 200, incident)
        self.assertEqual(incident["status"], "open")
        self.assertEqual(incident["analysis_run"]["source_sha256"], analysis_payload["source_sha256"])
        self.assertEqual(incident["analysis_run"]["signal_unit"], "m/s^2")
        self.assertEqual(incident["knowledge_citations"][0]["source_sha256"], document["source_sha256"])
        self.assertIn("bearing vibration", incident["knowledge_citations"][0]["excerpt"])

        status_code, review = asgi_request(
            self.app,
            "POST",
            f"/v1/incidents/{incident_id}/reviews",
            {"reviewer": "test-engineer", "disposition": "needs_more_data", "note": "Check a second operating cycle."},
        )
        self.assertEqual(status_code, 201, review)
        status_code, reviewed = asgi_request(self.app, "GET", f"/v1/incidents/{incident_id}")
        self.assertEqual(status_code, 200, reviewed)
        self.assertEqual(reviewed["status"], "reviewed")
        self.assertEqual(reviewed["reviews"][0]["disposition"], "needs_more_data")
        self.assertEqual(reviewed["reviews"][0]["note"], "Check a second operating cycle.")

        status_code, conflict = asgi_request(
            self.app,
            "POST",
            f"/v1/incidents/{incident_id}/reviews",
            {"reviewer": "another-engineer", "disposition": "confirmed", "note": "Attempted overwrite."},
        )
        self.assertEqual(status_code, 409, conflict)


if __name__ == "__main__":
    unittest.main()
