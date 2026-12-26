"""設備健康分析與 incident 審核的 FastAPI 入口。

FastAPI entry point for equipment analysis records and incident review.
"""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .database import AnalysisMetadataError, Database, DuplicateKnowledgeError, MissingRecordError, StateConflictError
from .investigation import run_investigation
from .knowledge import search_chunks
from .ollama_adapter import OllamaEmbeddingProvider, rerank_with_ollama
from .retrieval import hybrid_search_chunks
from .schemas import (
    AnalysisRunCreate,
    CsvAnalysisRequest,
    EquipmentCreate,
    InvestigationCreate,
    IncidentCreate,
    IncidentReviewCreate,
    KnowledgeDocumentCreate,
    KnowledgeSearchRequest,
)
from .upload import analyze_upload


def create_app(database_path: str | Path | None = None) -> FastAPI:
    """建立可指定 SQLite 路徑的應用，方便本機服務與隔離環境使用。

    Create an app with configurable SQLite storage for local serving and isolation.
    """
    db_path = database_path or os.getenv("INDUS_OPS_DB", "artifacts/indus-ops.sqlite3")
    database = Database(db_path)
    application = FastAPI(
        title="Indus Ops API",
        version="0.1.0",
        description="設備分析證據、異常事件與人工審核紀錄。 / Equipment evidence, incidents, and human review records.",
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type"],
    )
    application.state.database = database

    @application.get("/health", tags=["system"])
    def health() -> dict[str, str]:
        """回報 API 與 SQLite 可用狀態。 / Report API and SQLite readiness."""
        with database.transaction() as conn:
            conn.execute("SELECT 1").fetchone()
        return {"status": "ok", "storage": "sqlite"}

    @application.post("/v1/equipment", status_code=status.HTTP_201_CREATED, tags=["equipment"])
    def create_equipment(payload: EquipmentCreate) -> dict[str, Any]:
        """登錄設備識別與取樣率。 / Register equipment identity and sampling rate."""
        try:
            return database.create_equipment(payload.model_dump())
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="equipment_id already exists") from exc

    @application.get("/v1/equipment", tags=["equipment"])
    def list_equipment() -> list[dict[str, Any]]:
        """列出已登錄設備。 / List registered equipment."""
        return database.list_equipment()

    @application.post("/v1/analysis-runs", status_code=status.HTTP_201_CREATED, tags=["phm"])
    def create_analysis_run(payload: AnalysisRunCreate) -> dict[str, Any]:
        """保存分析摘要與視窗證據；不保存原始波形。

        Persist analysis metadata and window evidence; raw waveforms are not stored.
        """
        try:
            return database.create_analysis_run(payload.model_dump(mode="json"))
        except MissingRecordError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except AnalysisMetadataError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="analysis record conflicts with storage constraints") from exc

    @application.post("/v1/uploads/analyze", status_code=status.HTTP_201_CREATED, tags=["phm"])
    def analyze_csv_upload(payload: CsvAnalysisRequest) -> dict[str, Any]:
        """分析上傳的 CSV 並建立待審事件。 / Analyze an uploaded CSV and open a review incident."""
        try:
            return analyze_upload(database, payload)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @application.get("/v1/analysis-runs/{analysis_run_id}", tags=["phm"])
    def get_analysis_run(analysis_run_id: str) -> dict[str, Any]:
        """讀取包含來源雜湊與模型版本的完整分析證據。 / Read analysis evidence, source hash, and model versions."""
        record = database.get_analysis_run(analysis_run_id)
        if record is None:
            raise HTTPException(status_code=404, detail="analysis run not found")
        return record

    @application.post("/v1/incidents", status_code=status.HTTP_201_CREATED, tags=["incidents"])
    def create_incident(payload: IncidentCreate) -> dict[str, Any]:
        """由分析紀錄建立待工程師調查的 incident。 / Create an engineer-review incident from an analysis."""
        try:
            return database.create_incident(payload.model_dump())
        except MissingRecordError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @application.get("/v1/incidents", tags=["incidents"])
    def list_incidents(limit: int = Query(default=100, ge=1, le=500)) -> list[dict[str, Any]]:
        """按建立時間列出事件。 / List incidents by creation time."""
        return database.list_incidents(limit)

    @application.get("/v1/incidents/{incident_id}", tags=["incidents"])
    def get_incident(incident_id: str) -> dict[str, Any]:
        """讀取事件、關聯分析證據及審核歷程。 / Read an incident with linked analysis and review history."""
        record = database.get_incident(incident_id)
        if record is None:
            raise HTTPException(status_code=404, detail="incident not found")
        return record

    @application.post("/v1/incidents/{incident_id}/reviews", status_code=status.HTTP_201_CREATED, tags=["incidents"])
    def review_incident(incident_id: str, payload: IncidentReviewCreate) -> dict[str, Any]:
        """記錄人工結論並鎖定事件狀態，保留單一審核軌跡。

        Record a human disposition and close the review transition exactly once.
        """
        try:
            data = payload.model_dump()
            data["disposition"] = payload.disposition.value
            return database.review_incident(incident_id, data)
        except MissingRecordError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except StateConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="incident has already been reviewed") from exc

    @application.post("/v1/knowledge/documents", status_code=status.HTTP_201_CREATED, tags=["knowledge"])
    def create_knowledge_document(payload: KnowledgeDocumentCreate) -> dict[str, Any]:
        """切塊並索引一份具修訂版與雜湊的文件。 / Chunk and index a revisioned, hashed source document."""
        try:
            return database.create_knowledge_document(payload.model_dump())
        except DuplicateKnowledgeError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="source revision already indexed") from exc

    @application.get("/v1/knowledge/documents", tags=["knowledge"])
    def list_knowledge_documents() -> list[dict[str, Any]]:
        """列出索引來源與區塊數，不回傳整份文件。 / List indexed sources and chunk counts without returning full documents."""
        return database.list_knowledge_documents()

    @application.post("/v1/knowledge/search", tags=["knowledge"])
    def search_knowledge(payload: KnowledgeSearchRequest) -> dict[str, Any]:
        """搜尋知識來源，預設使用 BM25；啟用 use_hybrid 時可結合 Ollama embedding 並於失敗時平滑退回。

        Search knowledge sources with BM25 by default, or optional Ollama hybrid RRF with fallback.
        """
        chunks = database.list_knowledge_chunks(payload.equipment_type)
        retrieval_method = "bm25-lexical-v1"
        if payload.use_hybrid:
            try:
                matches = hybrid_search_chunks(
                    payload.query,
                    chunks,
                    limit=max(payload.top_k * 2, 10) if payload.use_ollama_rerank else payload.top_k,
                    equipment_type=payload.equipment_type,
                    embedding_provider=OllamaEmbeddingProvider(),
                )
                retrieval_method = "hybrid-bm25-ollama-rrf-v1"
            except RuntimeError:
                matches = search_chunks(payload.query, chunks, payload.top_k, payload.equipment_type)
                retrieval_method = "bm25-lexical-fallback-v1"
        else:
            matches = search_chunks(payload.query, chunks, payload.top_k, payload.equipment_type)
        if payload.use_ollama_rerank and matches:
            matches, reranked = rerank_with_ollama(payload.query, matches, top_k=payload.top_k)
            retrieval_method = f"{retrieval_method}+{'rerank' if reranked else 'rerank-unavailable'}"
        results = [
            {
                "score": round(item["score"], 6),
                "excerpt": item["content"],
                "citation": {
                    "document_id": item["document_id"],
                    "chunk_id": item["chunk_id"],
                    "source_name": item["source_name"],
                    "source_type": item["source_type"],
                    "title": item["title"],
                    "revision": item["revision"],
                    "equipment_type": item["equipment_type"],
                    "source_sha256": item["source_sha256"],
                    "chunk_index": item["chunk_index"],
                    "start_char": item["start_char"],
                    "end_char": item["end_char"],
                },
            }
            for item in matches
        ]
        return {"query": payload.query, "retrieval_method": retrieval_method, "results": results}

    @application.post("/v1/investigations", status_code=status.HTTP_201_CREATED, tags=["incidents"])
    def investigate(payload: InvestigationCreate) -> dict[str, Any]:
        """協調 PHM 證據與 Knowledge 檢索，產生待審報告並建立 incident。

        Coordinate PHM evidence and Knowledge retrieval, then create a review-required incident.
        """
        try:
            return run_investigation(
                database=database,
                analysis_run_id=payload.analysis_run_id,
                query=payload.query,
                created_by=payload.created_by,
                top_k=payload.top_k,
                equipment_type=payload.equipment_type,
                title=payload.title,
                use_hybrid=payload.use_hybrid,
                use_ollama_rerank=payload.use_ollama_rerank,
            )
        except MissingRecordError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    # 有打包好的前端時一併提供（Docker 使用）；放在最後，API 路由優先。
    # Serve the built frontend when provided; mounted last so API routes win.
    static_dir = os.getenv("INDUS_OPS_STATIC")
    if static_dir:
        application.mount("/", StaticFiles(directory=static_dir, html=True), name="frontend")

    return application


def seed_demo_knowledge(database: Database) -> None:
    """知識庫為空時索引 repo 的示意文件，讓新資料庫也有引用。 / Index bundled synthetic references into an empty database."""
    if database.list_knowledge_documents():
        return
    directory = Path(__file__).resolve().parents[2] / "data/synthetic/knowledge"
    for path in sorted(directory.glob("*.md")):
        content = path.read_text(encoding="utf-8")
        database.create_knowledge_document({
            "source_name": path.name, "title": content.splitlines()[0].lstrip("# ").strip(),
            "source_type": "synthetic_maintenance_guide", "revision": "1.0", "content": content,
            "equipment_type": next((line.split(":", 1)[1].strip() for line in content.splitlines() if line.startswith("Equipment type:")), None),
        })


def serve() -> None:
    """以 uvicorn 啟動本機 API；伺服器依賴採選擇性安裝。

    Start the local API with uvicorn; the server dependency is optional.
    """
    try:
        import uvicorn
    except ImportError as exc:
        raise RuntimeError("安裝 server extra 後再啟動 / Install the optional 'server' extra first") from exc
    seed_demo_knowledge(app.state.database)
    uvicorn.run(app, host=os.getenv("INDUS_OPS_HOST", "127.0.0.1"), port=8000, reload=False)


app = create_app()
