"""HTTP API 的輸入與輸出資料契約。 / HTTP API request and response contracts."""

from __future__ import annotations

from enum import Enum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class EquipmentCreate(BaseModel):
    """建立設備登錄資料。 / Create an equipment registry entry."""

    model_config = ConfigDict(str_strip_whitespace=True)

    equipment_id: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    equipment_type: str = Field(min_length=1, max_length=100)
    site: str | None = Field(default=None, max_length=200)
    sample_rate_hz: float = Field(default=2_000, gt=0, le=100_000)


class WindowEvidence(BaseModel):
    """單一分析視窗的可追溯數值與模型輸出。 / Traceable measurements and model outputs for one window."""

    model_config = ConfigDict(allow_inf_nan=False)

    window_index: int = Field(ge=0)
    start_sample: int = Field(ge=0)
    end_sample: int = Field(gt=0)
    start_s: float = Field(ge=0)
    end_s: float = Field(gt=0)
    features: dict[str, float]
    condition: str | None = Field(default=None, max_length=64)
    anomaly_scores: dict[str, float] = Field(default_factory=dict)
    thresholds: dict[str, float] = Field(default_factory=dict)
    alerts: dict[str, bool] = Field(default_factory=dict)

    @field_validator("end_sample")
    @classmethod
    def sample_range_is_valid(cls, value: int, info: Any) -> int:
        start = info.data.get("start_sample")
        if start is not None and value <= start:
            raise ValueError("end_sample must be greater than start_sample")
        return value

    @field_validator("end_s")
    @classmethod
    def time_range_is_valid(cls, value: float, info: Any) -> float:
        start = info.data.get("start_s")
        if start is not None and value <= start:
            raise ValueError("end_s must be greater than start_s")
        return value


class AnalysisRunCreate(BaseModel):
    """登錄一次已完成的訊號分析摘要與視窗證據。 / Register a completed analysis and window evidence."""

    model_config = ConfigDict(str_strip_whitespace=True)

    equipment_id: str = Field(min_length=1, max_length=100)
    source_filename: str = Field(min_length=1, max_length=255)
    source_sha256: str = Field(pattern=r"^[a-fA-F0-9]{64}$")
    sample_rate_hz: float = Field(gt=0, le=100_000)
    signal_unit: str = Field(default="unspecified", min_length=1, max_length=64)
    feature_set: str = Field(default="unspecified", min_length=1, max_length=64)
    sample_count: int = Field(gt=0)
    window_seconds: float = Field(gt=0)
    baseline_filename: str | None = Field(default=None, max_length=255)
    baseline_sha256: str | None = Field(default=None, pattern=r"^[a-fA-F0-9]{64}$")
    baseline_training_windows: int = Field(default=0, ge=0)
    baseline_calibration_windows: int = Field(default=0, ge=0)
    algorithm_versions: dict[str, str] = Field(default_factory=dict)
    change_points_window_index: list[int] = Field(default_factory=list, max_length=5_000)
    windows: list[WindowEvidence] = Field(min_length=1, max_length=5_000)

    @model_validator(mode="after")
    def evidence_is_within_signal(self) -> "AnalysisRunCreate":
        if any(window.end_sample > self.sample_count for window in self.windows):
            raise ValueError("window sample range exceeds sample_count")
        if any(index < 0 or index >= len(self.windows) for index in self.change_points_window_index):
            raise ValueError("change point index exceeds available windows")
        duration_s = self.sample_count / self.sample_rate_hz
        if any(window.end_s > duration_s + self.sample_rate_hz**-1 for window in self.windows):
            raise ValueError("window time range exceeds the recorded signal duration")
        if bool(self.baseline_filename) != bool(self.baseline_sha256):
            raise ValueError("baseline filename and SHA-256 must be provided together")
        return self


class IncidentCreate(BaseModel):
    """以一筆分析建立待調查事件。 / Create an investigation incident from one analysis run."""

    analysis_run_id: str = Field(min_length=1)
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(min_length=1, max_length=5_000)
    created_by: str = Field(min_length=1, max_length=100)
    knowledge_chunk_ids: list[str] = Field(default_factory=list, max_length=20)


class ReviewDisposition(str, Enum):
    """工程師審核結果。 / Engineer review outcomes."""

    CONFIRMED = "confirmed"
    FALSE_POSITIVE = "false_positive"
    NEEDS_MORE_DATA = "needs_more_data"


class IncidentReviewCreate(BaseModel):
    """新增人工審核紀錄。 / Add a human review record."""

    reviewer: str = Field(min_length=1, max_length=100)
    disposition: ReviewDisposition
    note: str = Field(default="", max_length=5_000)


class KnowledgeDocumentCreate(BaseModel):
    """建立可檢索文件及來源中繼資料。 / Register a searchable source document and metadata."""

    source_name: str = Field(min_length=1, max_length=255)
    title: str = Field(min_length=1, max_length=300)
    source_type: str = Field(default="reference", min_length=1, max_length=80)
    revision: str = Field(default="1", min_length=1, max_length=80)
    equipment_type: str | None = Field(default=None, max_length=100)
    content: str = Field(min_length=1, max_length=1_000_000)

    @field_validator("content")
    @classmethod
    def content_has_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("document content cannot be blank")
        return value


class KnowledgeSearchRequest(BaseModel):
    """建立限制來源的文件查詢。 / Create a source-scoped document search."""

    query: str = Field(min_length=1, max_length=2_000)
    top_k: int = Field(default=5, ge=1, le=20)
    equipment_type: str | None = Field(default=None, max_length=100)
    use_hybrid: bool = Field(default=False, description="啟用選擇性 Ollama embedding + BM25 RRF 混合檢索；失敗時退回 BM25")
    use_ollama_rerank: bool = Field(default=False, description="嘗試以本機 Ollama /api/rerank 重排；不可用時退回原分數")


class InvestigationCreate(BaseModel):
    """執行一輪 PHM 與知識檢索協調。 / Run one coordinated PHM and knowledge investigation."""

    analysis_run_id: str = Field(min_length=1)
    query: str = Field(min_length=1, max_length=2_000)
    top_k: int = Field(default=5, ge=1, le=20)
    equipment_type: str | None = Field(default=None, max_length=100)
    created_by: str = Field(min_length=1, max_length=100)
    title: str | None = Field(default=None, max_length=200)
    use_hybrid: bool = Field(default=False)
    use_ollama_rerank: bool = Field(default=False)


class CsvAnalysisRequest(BaseModel):
    """上傳 CSV 內容並執行分析。 / Upload CSV text and run the analysis."""

    model_config = ConfigDict(str_strip_whitespace=True)

    equipment_id: str = Field(min_length=1, max_length=100)
    filename: str = Field(min_length=1, max_length=255)
    content: str = Field(min_length=1, max_length=20_000_000)
    baseline_filename: str | None = Field(default=None, max_length=255)
    baseline_content: str | None = Field(default=None, max_length=20_000_000)
    sample_rate_hz: float | None = Field(default=None, gt=0, le=100_000)
    signal_unit: str = Field(default="unspecified", min_length=1, max_length=64)
    equipment_type: str | None = Field(default=None, max_length=100)
    query: str = Field(default="bearing vibration impact inspection 軸承 振動 異常", min_length=1, max_length=2_000)


class RecordCreated(BaseModel):
    """標準建立回應。 / Standard record creation response."""

    id: str
    created_at: str
