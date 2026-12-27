"""上傳 CSV 的分析流程：沿用 CLI 分析器與登錄檢核。

Run uploaded CSV text through the existing analyzer CLI and ingest checks.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import pandas as pd

from .database import AnalysisMetadataError, Database
from .ingest_cli import build_algorithm_versions, build_windows, validate_summary_windows
from .investigation import run_investigation
from .schemas import AnalysisRunCreate, CsvAnalysisRequest


def analyze_upload(database: Database, payload: CsvAnalysisRequest) -> dict[str, Any]:
    """分析上傳內容，登錄證據並建立待審事件。原始波形隨暫存目錄刪除。

    Analyze the upload, store evidence, and open a review incident. Raw data is discarded.
    """
    with tempfile.TemporaryDirectory(prefix="indus-ops-upload-") as directory:
        root = Path(directory)
        (root / "source.csv").write_text(payload.content, encoding="utf-8", newline="")
        command = [
            sys.executable, "-m", "ai_engine.csv_analysis", str(root / "source.csv"),
            "--out-dir", str(root / "out"), f"--signal-unit={payload.signal_unit}",
        ]
        if payload.sample_rate_hz:
            command.append(f"--sample-rate={payload.sample_rate_hz}")
        if payload.baseline_content:
            (root / "baseline.csv").write_text(payload.baseline_content, encoding="utf-8", newline="")
            command += ["--baseline-csv", str(root / "baseline.csv")]
        source_root = str(Path(__file__).resolve().parents[1])
        env = {**os.environ, "PYTHONPATH": os.pathsep.join(filter(None, [source_root, os.environ.get("PYTHONPATH")]))}
        try:
            result = subprocess.run(command, capture_output=True, text=True, timeout=180, env=env, cwd=root)
        except subprocess.TimeoutExpired as exc:
            raise ValueError("分析逾時 / Analysis timed out") from exc
        if result.returncode != 0:
            lines = result.stderr.strip().splitlines() or ["analysis failed"]
            raise ValueError(lines[-1].split(": error: ", 1)[-1].replace(directory, "<upload>"))
        summary = json.loads((root / "out" / "summary.json").read_text(encoding="utf-8"))
        frame = pd.read_csv(root / "out" / "analysis.csv")

    change_points = validate_summary_windows(summary, frame)
    record = AnalysisRunCreate(
        equipment_id=payload.equipment_id,
        source_filename=Path(payload.filename).name or "upload.csv",
        source_sha256=summary["source_sha256"],
        sample_rate_hz=summary["sample_rate_hz"],
        signal_unit=summary["signal_unit"],
        feature_set=summary["feature_set"],
        sample_count=summary["sample_count"],
        window_seconds=summary["window_seconds"],
        baseline_filename=(Path(payload.baseline_filename or "baseline.csv").name if summary["baseline_sha256"] else None),
        baseline_sha256=summary["baseline_sha256"],
        baseline_training_windows=summary["baseline_training_windows"],
        baseline_calibration_windows=summary["baseline_calibration_windows"],
        algorithm_versions=build_algorithm_versions(frame),
        change_points_window_index=change_points,
        windows=build_windows(frame),
    )
    if not any(item["equipment_id"] == record.equipment_id for item in database.list_equipment()):
        database.create_equipment({
            "equipment_id": record.equipment_id, "name": record.equipment_id,
            "equipment_type": payload.equipment_type or "rotating_equipment", "site": None, "sample_rate_hz": record.sample_rate_hz,
        })
    try:
        analysis = database.create_analysis_run(record.model_dump(mode="json"))
    except AnalysisMetadataError as exc:
        raise ValueError(str(exc)) from exc
    return run_investigation(
        database=database, analysis_run_id=analysis["id"], query=payload.query,
        created_by="web-upload", equipment_type=payload.equipment_type or None,
        drift_triage=summary.get("drift_triage"),
    )
