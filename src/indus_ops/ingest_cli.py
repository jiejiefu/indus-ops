"""將 PHM CSV 分析結果登錄到本機 API。

Register PHM CSV analysis output with the local API.
"""

from __future__ import annotations

import argparse
import hashlib
from importlib.metadata import PackageNotFoundError, version
import json
from math import ceil, isclose, isfinite
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import pandas as pd


def sha256_file(path: Path) -> str:
    """以串流方式計算來源 CSV 雜湊，避免一次讀入大型檔案。

    Hash the source CSV incrementally to avoid loading a large file at once.
    """
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def request_json(base_url: str, path: str, method: str = "GET", payload: dict | None = None) -> object:
    """使用標準函式庫呼叫本機 HTTP API。 / Call the local HTTP API using the standard library."""
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    request = Request(
        base_url.rstrip("/") + path,
        data=body,
        method=method,
        headers={"Accept": "application/json", "Content-Type": "application/json"},
    )
    try:
        with urlopen(request, timeout=30) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"API 回應 HTTP {exc.code}: {detail} / API returned HTTP {exc.code}: {detail}") from exc
    except URLError as exc:
        raise RuntimeError(f"無法連線到 API：{exc.reason} / Could not reach API: {exc.reason}") from exc


def build_windows(frame: pd.DataFrame) -> list[dict]:
    """把 CSV 每列轉成具量測、分數、門檻與警示的視窗證據。

    Convert each CSV row into feature, score, threshold, and alert evidence.
    """
    excluded = {"start_sample", "end_sample", "start_s", "end_s", "change_point", "synthetic_anomaly_label"}
    feature_columns = [column for column in frame.columns if column not in excluded and column != "condition" and not column.endswith(("_score", "_alert", "_threshold_p95"))]
    # Demo CSV 與單次 CSV 分析都提供 score + P95 threshold；後者有 *_alert
    # 欄位，前者沒有，因此在註冊時由相同門檻補回告警旗標。
    # Both analysis formats provide scores and P95 thresholds. The CSV analyzer
    # also writes *_alert columns; the seeded demo does not, so derive them here.
    model_names = {
        name.removesuffix("_score")
        for name in frame.columns
        if name.endswith("_score") and f"{name.removesuffix('_score')}_threshold_p95" in frame.columns
    }
    windows = []
    for index, row in enumerate(frame.to_dict(orient="records")):
        windows.append(
            {
                "window_index": index,
                "start_sample": int(row["start_sample"]),
                "end_sample": int(row["end_sample"]),
                "start_s": float(row["start_s"]),
                "end_s": float(row["end_s"]),
                "features": {name: float(row[name]) for name in feature_columns},
                "condition": str(row["condition"]) if "condition" in row else None,
                "anomaly_scores": {name.removesuffix("_score"): float(row[name]) for name in frame.columns if name.endswith("_score")},
                "thresholds": {name.removesuffix("_threshold_p95"): float(row[name]) for name in frame.columns if name.endswith("_threshold_p95")},
                "alerts": (
                    {name.removesuffix("_alert"): bool(row[name]) for name in frame.columns if name.endswith("_alert")}
                    or {name: float(row[f"{name}_score"]) > float(row[f"{name}_threshold_p95"]) for name in model_names}
                ),
            }
        )
    return windows


def validate_summary_windows(summary: dict, frame: pd.DataFrame) -> list[int]:
    """核對摘要時間軸與分析視窗邊界，避免不完整證據先寫入設備資料庫。

    Ensure summary timing and every exported window agree before making API writes.
    """
    try:
        sample_rate = float(summary["sample_rate_hz"])
        sample_count_value = float(summary["sample_count"])
        window_seconds = float(summary["window_seconds"])
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("analysis summary is missing valid sample rate, count, or window length") from exc
    if not isfinite(sample_rate) or sample_rate <= 0 or not isfinite(sample_count_value) or not sample_count_value.is_integer() or not isfinite(window_seconds) or window_seconds <= 0:
        raise ValueError("analysis summary has invalid sample rate, count, or window length")
    sample_count = int(sample_count_value)
    if sample_count <= 0:
        raise ValueError("analysis summary has invalid sample rate, count, or window length")

    window_size = max(8, int(round(sample_rate * window_seconds)))
    expected_windows = ceil(sample_count / window_size)
    if len(frame) != expected_windows:
        raise ValueError(f"analysis CSV has {len(frame)} windows; summary expects {expected_windows}")
    required_columns = {"start_sample", "end_sample", "start_s", "end_s"}
    missing_columns = required_columns.difference(frame.columns)
    if missing_columns:
        raise ValueError(f"analysis CSV is missing window columns: {', '.join(sorted(missing_columns))}")

    for index, row in enumerate(frame.to_dict(orient="records")):
        expected_start = index * window_size
        expected_end = min(sample_count, expected_start + window_size)
        start_sample = float(row["start_sample"])
        end_sample = float(row["end_sample"])
        if not isfinite(start_sample) or not isfinite(end_sample) or start_sample != expected_start or end_sample != expected_end:
            raise ValueError(f"analysis CSV window {index} sample boundaries do not match the summary")
        if not isclose(float(row["start_s"]), expected_start / sample_rate, rel_tol=1e-6, abs_tol=1e-6):
            raise ValueError(f"analysis CSV window {index} start time does not match the summary sample rate")
        if not isclose(float(row["end_s"]), expected_end / sample_rate, rel_tol=1e-6, abs_tol=1e-6):
            raise ValueError(f"analysis CSV window {index} end time does not match the summary sample rate")

    if "nyquist_hz" in summary and not isclose(float(summary["nyquist_hz"]), sample_rate / 2, rel_tol=1e-6):
        raise ValueError("analysis summary Nyquist limit does not equal half the sample rate")
    if "duration_s" in summary and not isclose(float(summary["duration_s"]), sample_count / sample_rate, rel_tol=1e-6):
        raise ValueError("analysis summary duration does not match sample count and rate")

    change_points = summary.get("change_points_window_index", summary.get("change_point_window_indexes", []))
    if not isinstance(change_points, list) or any(type(index) is not int or index < 0 or index >= len(frame) for index in change_points):
        raise ValueError("analysis summary contains change points outside the available windows")
    return change_points


def package_version(distribution: str) -> str:
    """讀取實際安裝套件版本，找不到時標示未知。

    Read the installed package version, returning an explicit unknown marker.
    """
    try:
        return version(distribution)
    except PackageNotFoundError:
        return "unknown"


def build_algorithm_versions(frame: pd.DataFrame) -> dict[str, str]:
    """記錄產生分析欄位的套件版本。 / Record the package versions behind the analysis columns."""
    versions = {"indus_ops": "0.1.0", "change_point": f"ruptures.Pelt/{package_version('ruptures')}"}
    for name in frame.columns:
        if name.endswith("_score"):
            distribution = "torch" if name == "dense_autoencoder_score" else "scikit-learn"
            versions[name.removesuffix("_score")] = package_version(distribution)
    return versions


def main() -> None:
    """提交分析證據並可選擇建立 incident。 / Submit evidence and optionally create an incident."""
    parser = argparse.ArgumentParser(description="登錄 PHM 分析結果 / Register PHM analysis output")
    parser.add_argument("analysis_csv", type=Path)
    parser.add_argument("summary_json", type=Path)
    parser.add_argument("source_csv", type=Path)
    parser.add_argument("--api-url", default="http://127.0.0.1:8000")
    parser.add_argument("--equipment-id", required=True)
    parser.add_argument("--equipment-name", required=True)
    parser.add_argument("--equipment-type", default="rotating_equipment")
    parser.add_argument("--site", default="local-demo")
    parser.add_argument("--baseline-csv", type=Path, help="分析摘要使用的正常基線 CSV；會先驗證雜湊 / Normal baseline CSV used by the summary; its digest is verified before registration")
    incident_action = parser.add_mutually_exclusive_group()
    incident_action.add_argument("--create-incident", action="store_true", help="create a basic linked incident")
    incident_action.add_argument("--investigate", action="store_true", help="run PHM + Knowledge evidence workflow")
    parser.add_argument("--created-by", default="local-engineer")
    parser.add_argument("--incident-title", default="Equipment health investigation")
    parser.add_argument("--query", help="maintenance knowledge query; required with --investigate")
    parser.add_argument("--top-k", type=int, default=5)
    args = parser.parse_args()
    if args.investigate and not args.query:
        parser.error("--query is required with --investigate")
    try:
        summary = json.loads(args.summary_json.read_text(encoding="utf-8"))
        frame = pd.read_csv(args.analysis_csv)
        if frame.empty:
            raise ValueError("analysis CSV is empty")
        source_digest = sha256_file(args.source_csv)
        signal_unit = str(summary.get("signal_unit", "unspecified")).strip()
        if not signal_unit or len(signal_unit) > 64:
            raise ValueError("analysis summary has an invalid signal unit")
        expected_source_digest = summary.get("source_sha256") or summary.get("signal_sha256")
        if not expected_source_digest:
            raise ValueError("analysis summary has no source SHA-256; regenerate it with the current analyzer")
        if source_digest.lower() != str(expected_source_digest).lower():
            raise ValueError("source CSV SHA-256 does not match the analysis summary")
        expected_analysis_digest = summary.get("analysis_sha256")
        if not expected_analysis_digest:
            raise ValueError("analysis summary has no analysis CSV SHA-256; regenerate it with the current analyzer")
        analysis_digest = sha256_file(args.analysis_csv)
        if analysis_digest.lower() != str(expected_analysis_digest).lower():
            raise ValueError("analysis CSV SHA-256 does not match the analysis summary")
        baseline_filename = summary.get("baseline_filename")
        expected_baseline_digest = summary.get("baseline_sha256")
        if bool(baseline_filename) != bool(expected_baseline_digest):
            raise ValueError("analysis summary has incomplete baseline provenance")
        if expected_baseline_digest:
            if args.baseline_csv is None:
                raise ValueError("analysis used a baseline CSV; pass it with --baseline-csv to verify its SHA-256")
            baseline_digest = sha256_file(args.baseline_csv)
            if baseline_digest.lower() != str(expected_baseline_digest).lower():
                raise ValueError("baseline CSV SHA-256 does not match the analysis summary")
        elif args.baseline_csv is not None:
            raise ValueError("analysis summary does not identify an explicit baseline CSV")
        change_points = validate_summary_windows(summary, frame)
        windows = build_windows(frame)
        equipment = request_json(args.api_url, "/v1/equipment")
        if not isinstance(equipment, list):
            raise ValueError("unexpected equipment response")
        if not any(item.get("equipment_id") == args.equipment_id for item in equipment):
            request_json(
                args.api_url,
                "/v1/equipment",
                "POST",
                {
                    "equipment_id": args.equipment_id,
                    "name": args.equipment_name,
                    "equipment_type": args.equipment_type,
                    "site": args.site,
                    "sample_rate_hz": float(summary["sample_rate_hz"]),
                },
            )
        algorithm_versions = build_algorithm_versions(frame)
        analysis = request_json(
            args.api_url,
            "/v1/analysis-runs",
            "POST",
            {
                "equipment_id": args.equipment_id,
                "source_filename": args.source_csv.name,
                "source_sha256": source_digest,
                "sample_rate_hz": float(summary["sample_rate_hz"]),
                "signal_unit": signal_unit,
                "feature_set": str(summary.get("feature_set") or "unspecified"),
                "sample_count": int(summary["sample_count"]),
                "window_seconds": float(summary["window_seconds"]),
                "baseline_filename": summary.get("baseline_filename"),
                "baseline_sha256": summary.get("baseline_sha256"),
                "baseline_training_windows": int(summary.get("baseline_training_windows", summary.get("baseline", {}).get("training_windows", 0))),
                "baseline_calibration_windows": int(summary.get("baseline_calibration_windows", summary.get("baseline", {}).get("calibration_windows", 0))),
                "algorithm_versions": algorithm_versions,
                "change_points_window_index": change_points,
                "windows": windows,
            },
        )
        if not isinstance(analysis, dict) or "id" not in analysis:
            raise ValueError("unexpected analysis response")
        result = {"equipment_id": args.equipment_id, "analysis_run": analysis}
        if args.create_incident:
            incident_summary = (
                f"Analysis of {args.source_csv.name}: {len(change_points)} change points; "
                f"score alerts are recorded in linked analysis evidence."
            )
            result["incident"] = request_json(
                args.api_url,
                "/v1/incidents",
                "POST",
                {
                    "analysis_run_id": analysis["id"],
                    "title": args.incident_title,
                    "summary": incident_summary,
                    "created_by": args.created_by,
                },
            )
        elif args.investigate:
            result["investigation"] = request_json(
                args.api_url,
                "/v1/investigations",
                "POST",
                {
                    "analysis_run_id": analysis["id"],
                    "query": args.query,
                    "top_k": args.top_k,
                    "equipment_type": args.equipment_type,
                    "created_by": args.created_by,
                    "title": args.incident_title,
                },
            )
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except (OSError, ValueError, KeyError, RuntimeError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
