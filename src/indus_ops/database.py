"""SQLite 持久層與審核軌跡。 / SQLite persistence and review audit trail."""

from __future__ import annotations

import json
import hashlib
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator
from uuid import uuid4

from .knowledge import split_chunks


def utc_now() -> str:
    """產生 UTC ISO-8601 時間戳。 / Return a UTC ISO-8601 timestamp."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


class MissingRecordError(LookupError):
    """資料參照不存在時回報。 / Raised when a referenced record does not exist."""


class StateConflictError(RuntimeError):
    """狀態不允許操作時回報。 / Raised when an operation conflicts with record state."""


class AnalysisMetadataError(ValueError):
    """分析中繼資料與設備設定不一致時回報。 / Raised when analysis metadata conflicts with equipment configuration."""


class DuplicateKnowledgeError(RuntimeError):
    """同一來源修訂版已登錄時回報。 / Raised when the same source revision is already indexed."""


class Database:
    """提供設備、分析、事件與人工審核的本機資料儲存。 / Local persistence for equipment, analyses, incidents, and reviews."""

    def __init__(self, path: str | Path):
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).expanduser().resolve().parent.mkdir(parents=True, exist_ok=True)
        self.initialize()

    def connect(self) -> sqlite3.Connection:
        """建立啟用外鍵的連線。 / Open a connection with foreign keys enabled."""
        conn = sqlite3.connect(self.path, timeout=10)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        """保證每項跨表操作完整提交或回滾。 / Commit or roll back each multi-table operation atomically."""
        conn = self.connect()
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def initialize(self) -> None:
        """建立 MVP 所需資料表；JSON 欄位保留完整分析中繼資料。 / Create MVP tables; JSON columns preserve analysis metadata."""
        with self.transaction() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS equipment (
                    equipment_id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    equipment_type TEXT NOT NULL,
                    site TEXT,
                    sample_rate_hz REAL NOT NULL CHECK (sample_rate_hz > 0),
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS analysis_runs (
                    id TEXT PRIMARY KEY,
                    equipment_id TEXT NOT NULL REFERENCES equipment(equipment_id),
                    source_filename TEXT NOT NULL,
                    source_sha256 TEXT NOT NULL,
                    sample_rate_hz REAL NOT NULL CHECK (sample_rate_hz > 0),
                    signal_unit TEXT NOT NULL DEFAULT 'unspecified',
                    feature_set TEXT NOT NULL DEFAULT 'unspecified',
                    sample_count INTEGER NOT NULL CHECK (sample_count > 0),
                    window_seconds REAL NOT NULL CHECK (window_seconds > 0),
                    baseline_filename TEXT,
                    baseline_sha256 TEXT,
                    baseline_training_windows INTEGER NOT NULL DEFAULT 0,
                    baseline_calibration_windows INTEGER NOT NULL DEFAULT 0,
                    algorithm_versions_json TEXT NOT NULL,
                    change_points_json TEXT NOT NULL,
                    windows_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS incidents (
                    id TEXT PRIMARY KEY,
                    analysis_run_id TEXT NOT NULL REFERENCES analysis_runs(id),
                    title TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    created_by TEXT NOT NULL,
                    status TEXT NOT NULL CHECK (status IN ('open', 'reviewed')),
                    created_at TEXT NOT NULL,
                    reviewed_at TEXT,
                    knowledge_citations_json TEXT NOT NULL DEFAULT '[]',
                    investigation_report_json TEXT NOT NULL DEFAULT '{}'
                );
                CREATE TABLE IF NOT EXISTS incident_reviews (
                    id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL UNIQUE REFERENCES incidents(id),
                    reviewer TEXT NOT NULL,
                    disposition TEXT NOT NULL CHECK (disposition IN ('confirmed', 'false_positive', 'needs_more_data')),
                    note TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS knowledge_documents (
                    id TEXT PRIMARY KEY,
                    source_name TEXT NOT NULL,
                    title TEXT NOT NULL,
                    source_type TEXT NOT NULL,
                    revision TEXT NOT NULL,
                    equipment_type TEXT,
                    source_sha256 TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    UNIQUE(source_sha256, revision)
                );
                CREATE TABLE IF NOT EXISTS knowledge_chunks (
                    id TEXT PRIMARY KEY,
                    document_id TEXT NOT NULL REFERENCES knowledge_documents(id),
                    chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
                    start_char INTEGER NOT NULL CHECK (start_char >= 0),
                    end_char INTEGER NOT NULL CHECK (end_char > start_char),
                    content TEXT NOT NULL,
                    UNIQUE(document_id, chunk_index)
                );
                CREATE INDEX IF NOT EXISTS idx_analysis_equipment_created
                    ON analysis_runs(equipment_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_incidents_created
                    ON incidents(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_knowledge_equipment_type
                    ON knowledge_documents(equipment_type, source_type);
                """
            )
            self._migrate_older_schema(conn)

    @staticmethod
    def _migrate_older_schema(conn: sqlite3.Connection) -> None:
        """為早期本機資料庫補上新欄位，避免開發期 schema 漂移造成啟動失敗。

        Additive migrations keep earlier local databases usable as the MVP evolves.
        """
        additions = {
            "analysis_runs": {
                "baseline_filename": "TEXT",
                "baseline_sha256": "TEXT",
                "baseline_training_windows": "INTEGER NOT NULL DEFAULT 0",
                "baseline_calibration_windows": "INTEGER NOT NULL DEFAULT 0",
                "signal_unit": "TEXT NOT NULL DEFAULT 'unspecified'",
                "feature_set": "TEXT NOT NULL DEFAULT 'unspecified'",
            },
            "incidents": {
                "knowledge_citations_json": "TEXT NOT NULL DEFAULT '[]'",
                "investigation_report_json": "TEXT NOT NULL DEFAULT '{}'",
            },
        }
        for table, columns in additions.items():
            existing = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})")}
            for column, declaration in columns.items():
                if column not in existing:
                    conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {declaration}")

    @staticmethod
    def _json(value: Any) -> str:
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True)

    @staticmethod
    def _row(row: sqlite3.Row | None) -> dict[str, Any] | None:
        return dict(row) if row is not None else None

    def create_equipment(self, data: dict[str, Any]) -> dict[str, Any]:
        created_at = utc_now()
        with self.transaction() as conn:
            conn.execute(
                "INSERT INTO equipment VALUES (?, ?, ?, ?, ?, ?)",
                (data["equipment_id"], data["name"], data["equipment_type"], data.get("site"), data["sample_rate_hz"], created_at),
            )
            row = conn.execute("SELECT * FROM equipment WHERE equipment_id = ?", (data["equipment_id"],)).fetchone()
            return self._row(row) or {}

    def list_equipment(self) -> list[dict[str, Any]]:
        with self.transaction() as conn:
            return [dict(row) for row in conn.execute("SELECT * FROM equipment ORDER BY created_at, equipment_id")]

    def create_analysis_run(self, data: dict[str, Any]) -> dict[str, Any]:
        record_id, created_at = str(uuid4()), utc_now()
        with self.transaction() as conn:
            equipment = conn.execute("SELECT sample_rate_hz FROM equipment WHERE equipment_id = ?", (data["equipment_id"],)).fetchone()
            if equipment is None:
                raise MissingRecordError("equipment not found")
            expected_rate = float(equipment["sample_rate_hz"])
            if abs(float(data["sample_rate_hz"]) - expected_rate) / expected_rate > 0.01:
                raise AnalysisMetadataError("analysis sample rate differs from registered equipment by more than 1%")
            conn.execute(
                """INSERT INTO analysis_runs (
                       id, equipment_id, source_filename, source_sha256, sample_rate_hz, signal_unit,
                       sample_count, window_seconds, baseline_filename, baseline_sha256,
                       baseline_training_windows, baseline_calibration_windows, algorithm_versions_json,
                       change_points_json, windows_json, created_at, feature_set
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    record_id, data["equipment_id"], data["source_filename"], data["source_sha256"].lower(),
                    data["sample_rate_hz"], data.get("signal_unit", "unspecified"), data["sample_count"], data["window_seconds"],
                    data.get("baseline_filename"), data.get("baseline_sha256"),
                    data.get("baseline_training_windows", 0), data.get("baseline_calibration_windows", 0),
                    self._json(data["algorithm_versions"]), self._json(data["change_points_window_index"]),
                    self._json([item.model_dump(mode="json") if hasattr(item, "model_dump") else item for item in data["windows"]]), created_at,
                    data.get("feature_set", "unspecified"),
                ),
            )
        return {"id": record_id, "created_at": created_at}

    def get_analysis_run(self, record_id: str) -> dict[str, Any] | None:
        with self.transaction() as conn:
            row = conn.execute("SELECT * FROM analysis_runs WHERE id = ?", (record_id,)).fetchone()
        if row is None:
            return None
        result = dict(row)
        for source, target in (("algorithm_versions_json", "algorithm_versions"), ("change_points_json", "change_points_window_index"), ("windows_json", "windows")):
            result[target] = json.loads(result.pop(source))
        return result

    def create_incident(self, data: dict[str, Any]) -> dict[str, Any]:
        record_id, created_at = data.get("id", str(uuid4())), utc_now()
        with self.transaction() as conn:
            if conn.execute("SELECT 1 FROM analysis_runs WHERE id = ?", (data["analysis_run_id"],)).fetchone() is None:
                raise MissingRecordError("analysis run not found")
            citations = []
            for chunk_id in data.get("knowledge_chunk_ids", []):
                row = conn.execute(
                    """SELECT c.id AS chunk_id, c.document_id, c.chunk_index, c.start_char, c.end_char, c.content,
                              d.source_name, d.source_type, d.title, d.revision, d.equipment_type, d.source_sha256
                       FROM knowledge_chunks c JOIN knowledge_documents d ON d.id = c.document_id
                       WHERE c.id = ?""",
                    (chunk_id,),
                ).fetchone()
                if row is None:
                    raise MissingRecordError(f"knowledge chunk not found: {chunk_id}")
                citation = dict(row)
                citation["excerpt"] = citation.pop("content")
                citations.append(citation)
            conn.execute(
                "INSERT INTO incidents VALUES (?, ?, ?, ?, ?, 'open', ?, NULL, ?, ?)",
                (
                    record_id, data["analysis_run_id"], data["title"], data["summary"], data["created_by"],
                    created_at, self._json(citations), self._json(data.get("investigation_report", {})),
                ),
            )
        return {"id": record_id, "created_at": created_at}

    def list_incidents(self, limit: int = 100) -> list[dict[str, Any]]:
        with self.transaction() as conn:
            rows = conn.execute(
                "SELECT incidents.*, analysis_runs.windows_json FROM incidents "
                "LEFT JOIN analysis_runs ON analysis_runs.id = incidents.analysis_run_id "
                "ORDER BY incidents.created_at DESC LIMIT ?", (limit,)
            ).fetchall()
        incidents = [dict(row) for row in rows]
        for incident in incidents:
            # 清單只需要各視窗振幅畫訊號條，不回傳完整特徵。
            windows = json.loads(incident.pop("windows_json") or "[]")
            incident["window_rms"] = [window.get("features", {}).get("rms", 0) for window in windows]
            incident["knowledge_citations"] = json.loads(incident.pop("knowledge_citations_json"))
            incident["investigation_report"] = json.loads(incident.pop("investigation_report_json"))
        return incidents

    def get_incident(self, record_id: str) -> dict[str, Any] | None:
        with self.transaction() as conn:
            row = conn.execute("SELECT * FROM incidents WHERE id = ?", (record_id,)).fetchone()
            if row is None:
                return None
            incident = dict(row)
            incident["knowledge_citations"] = json.loads(incident.pop("knowledge_citations_json"))
            incident["investigation_report"] = json.loads(incident.pop("investigation_report_json"))
            analysis = conn.execute("SELECT * FROM analysis_runs WHERE id = ?", (incident["analysis_run_id"],)).fetchone()
            review_rows = conn.execute("SELECT * FROM incident_reviews WHERE incident_id = ? ORDER BY created_at", (record_id,)).fetchall()
        analysis_result = dict(analysis) if analysis is not None else None
        if analysis_result is not None:
            for source, target in (("algorithm_versions_json", "algorithm_versions"), ("change_points_json", "change_points_window_index"), ("windows_json", "windows")):
                analysis_result[target] = json.loads(analysis_result.pop(source))
        return {**incident, "analysis_run": analysis_result, "reviews": [dict(item) for item in review_rows]}

    def review_incident(self, record_id: str, data: dict[str, Any]) -> dict[str, Any]:
        review_id, created_at = str(uuid4()), utc_now()
        with self.transaction() as conn:
            incident = conn.execute("SELECT status FROM incidents WHERE id = ?", (record_id,)).fetchone()
            if incident is None:
                raise MissingRecordError("incident not found")
            if incident["status"] != "open":
                raise StateConflictError("incident has already been reviewed")
            conn.execute(
                "INSERT INTO incident_reviews VALUES (?, ?, ?, ?, ?, ?)",
                (review_id, record_id, data["reviewer"], data["disposition"], data["note"], created_at),
            )
            conn.execute("UPDATE incidents SET status = 'reviewed', reviewed_at = ? WHERE id = ?", (created_at, record_id))
        return {"id": review_id, "incident_id": record_id, "created_at": created_at}

    def create_knowledge_document(self, data: dict[str, Any]) -> dict[str, Any]:
        """儲存文件與定位原文的重疊區塊，重複修訂版不覆寫舊資料。

        Store a document and overlapping source-addressable chunks without overwriting revisions.
        """
        content = data["content"]
        source_sha256 = hashlib.sha256(content.encode("utf-8")).hexdigest()
        chunks = split_chunks(content)
        document_id, created_at = str(uuid4()), utc_now()
        with self.transaction() as conn:
            existing = conn.execute(
                "SELECT id FROM knowledge_documents WHERE source_sha256 = ? AND revision = ?",
                (source_sha256, data["revision"]),
            ).fetchone()
            if existing is not None:
                raise DuplicateKnowledgeError("source content and revision are already indexed")
            conn.execute(
                "INSERT INTO knowledge_documents VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    document_id, data["source_name"], data["title"], data["source_type"], data["revision"],
                    data.get("equipment_type"), source_sha256, created_at,
                ),
            )
            conn.executemany(
                "INSERT INTO knowledge_chunks VALUES (?, ?, ?, ?, ?, ?)",
                [
                    (str(uuid4()), document_id, item["chunk_index"], item["start_char"], item["end_char"], item["content"])
                    for item in chunks
                ],
            )
        return {"id": document_id, "source_sha256": source_sha256, "chunk_count": len(chunks), "created_at": created_at}

    def list_knowledge_documents(self) -> list[dict[str, Any]]:
        """列出文件來源中繼資料，不回傳全文。 / List source metadata without returning full document content."""
        with self.transaction() as conn:
            rows = conn.execute(
                """SELECT d.*, COUNT(c.id) AS chunk_count
                   FROM knowledge_documents d LEFT JOIN knowledge_chunks c ON c.document_id = d.id
                   GROUP BY d.id ORDER BY d.created_at DESC"""
            ).fetchall()
        return [dict(row) for row in rows]

    def list_knowledge_chunks(self, equipment_type: str | None = None) -> list[dict[str, Any]]:
        """讀取檢索所需區塊與引用中繼資料。 / Load chunks and citation metadata for retrieval."""
        query = """SELECT c.id AS chunk_id, c.document_id, c.chunk_index, c.start_char, c.end_char, c.content,
                          d.source_name, d.title, d.source_type, d.revision, d.equipment_type, d.source_sha256
                   FROM knowledge_chunks c JOIN knowledge_documents d ON d.id = c.document_id"""
        params: tuple[Any, ...] = ()
        if equipment_type:
            query += " WHERE d.equipment_type IS NULL OR d.equipment_type = ?"
            params = (equipment_type,)
        query += " ORDER BY d.created_at DESC, c.chunk_index"
        with self.transaction() as conn:
            return [dict(row) for row in conn.execute(query, params)]
