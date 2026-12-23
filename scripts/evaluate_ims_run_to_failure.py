"""以 NASA Ames IMS 2nd_test（20,480 Hz run-to-failure）評估早期退化偵測與誤報表現。

Evaluate early-degradation detection and healthy-peer alert rates on the local
NASA IMS 2nd_test archive (`data/external/ims-bearings/2nd_test.rar`).
Raw datasets are never committed.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.signal import resample_poly
from sklearn.preprocessing import StandardScaler

from ai_engine.anomaly import classical_anomaly_scores
from ai_engine.change_points import detect_change_points
from ai_engine.features import ALL_FEATURE_NAMES, BP_ENVELOPE_FEATURE_NAMES, CORE_FEATURE_NAMES, FULL_FEATURE_NAMES, extract_features

RAW_SAMPLE_RATE_HZ = 20_480
SNAPSHOT_NAME_RE = re.compile(r"^\d{4}\.\d{2}\.\d{2}\.\d{2}\.\d{2}\.\d{2}$")
FEATURE_SETS: dict[str, tuple[str, ...]] = {
    "core": CORE_FEATURE_NAMES,
    "core_bp_env": CORE_FEATURE_NAMES + BP_ENVELOPE_FEATURE_NAMES,
    "extended": ALL_FEATURE_NAMES,
    "full": FULL_FEATURE_NAMES,
}
CLASSICAL_MODELS = ("isolation_forest", "one_class_svm", "lof")


def _parse_timestamp(name: str) -> datetime:
    return datetime.strptime(name, "%Y.%m.%d.%H.%M.%S")


def _first_sustained_index(alerts: np.ndarray, run_length: int = 3) -> int | None:
    """回傳連續 run_length 個異常告警的第一個索引，降低單點暫態干擾。"""
    if run_length < 1 or alerts.size < run_length:
        return None
    streak = 0
    for idx, flag in enumerate(alerts):
        streak = streak + 1 if bool(flag) else 0
        if streak >= run_length:
            return idx - run_length + 1
    return None


def _extract_rar_to_temp(rar_path: Path, dest_dir: Path) -> Path:
    """以 bsdtar 解壓縮 IMS .rar 至暫存目錄，不污染 repo。"""
    subprocess.run(["bsdtar", "-xf", str(rar_path), "-C", str(dest_dir)], check=True)
    nested = dest_dir / rar_path.stem
    return nested if nested.is_dir() else dest_dir


def _load_snapshot_matrix(
    snapshot_dir: Path,
    channel_index: int,
    stride: int,
    target_rate_hz: int | None,
) -> tuple[list[str], pd.DataFrame, int]:
    """逐筆讀取快照並擷取 1 秒特徵（每檔 20,480 點）。"""
    files = sorted(p for p in snapshot_dir.iterdir() if p.is_file() and SNAPSHOT_NAME_RE.match(p.name))
    if not files:
        raise ValueError(f"no IMS snapshot files found in {snapshot_dir}")
    selected = files[::stride]
    timestamps: list[str] = []
    rows: list[pd.Series] = []
    effective_fs = RAW_SAMPLE_RATE_HZ
    for path in selected:
        # 僅讀取指定欄位可顯著加速 984 個純文字檔載入。
        signal = np.loadtxt(path, usecols=(channel_index,), dtype=np.float64)
        if target_rate_hz is not None and target_rate_hz != RAW_SAMPLE_RATE_HZ:
            if RAW_SAMPLE_RATE_HZ % target_rate_hz != 0:
                raise ValueError(f"target_rate_hz ({target_rate_hz}) must divide {RAW_SAMPLE_RATE_HZ}")
            down = RAW_SAMPLE_RATE_HZ // target_rate_hz
            signal = resample_poly(signal, up=1, down=down)
            effective_fs = target_rate_hz
        feat = extract_features(signal, sample_rate_hz=effective_fs, window_s=1.0)
        rows.append(feat.iloc[0])
        timestamps.append(path.name)
    return timestamps, pd.DataFrame(rows).reset_index(drop=True), effective_fs


def _evaluate_channel(
    frame: pd.DataFrame,
    timestamps: list[str],
    feature_names: tuple[str, ...],
    train_end: int,
    calib_end: int,
    sustained_run: int,
) -> dict[str, object]:
    matrix = frame[list(feature_names)].to_numpy()
    train = matrix[:train_end]
    calib = matrix[train_end:calib_end]
    monitor = matrix[calib_end:]
    end_time = _parse_timestamp(timestamps[-1])

    normalized = StandardScaler().fit_transform(matrix)
    change_points = detect_change_points(normalized, model="rbf", penalty=3.0) if len(matrix) >= 8 else []

    models_out: dict[str, object] = {}
    for model_name in CLASSICAL_MODELS:
        calib_scores = classical_anomaly_scores(train, calib, model=model_name)
        threshold = float(np.quantile(calib_scores, 0.95))
        monitor_scores = classical_anomaly_scores(train, monitor, model=model_name)
        alerts = monitor_scores > threshold
        first_offset = _first_sustained_index(alerts, run_length=sustained_run)
        first_idx = calib_end + first_offset if first_offset is not None else None
        first_ts = timestamps[first_idx] if first_idx is not None else None
        lead_hours = (
            round((end_time - _parse_timestamp(first_ts)).total_seconds() / 3600.0, 2)
            if first_ts is not None
            else None
        )
        mid_end = min(len(alerts), max(0, 500 - calib_end))
        late_start = min(len(alerts), max(0, 700 - calib_end))
        models_out[model_name] = {
            "threshold_p95": threshold,
            "monitor_alert_rate": float(np.mean(alerts)) if alerts.size else 0.0,
            "early_window_alert_rate": float(np.mean(alerts[:mid_end])) if mid_end > 0 else None,
            "late_window_alert_rate": float(np.mean(alerts[late_start:])) if late_start < alerts.size else None,
            "first_sustained_index": first_idx,
            "first_sustained_timestamp": first_ts,
            "lead_time_hours_before_end": lead_hours,
        }

    return {
        "snapshot_count": int(len(timestamps)),
        "change_point_indexes": [int(i) for i in change_points],
        "change_point_timestamps": [timestamps[i] for i in change_points if 0 <= i < len(timestamps)],
        "models": models_out,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rar-path", type=Path, default=Path("data/external/ims-bearings/2nd_test.rar"))
    parser.add_argument("--extracted-dir", type=Path, help="optional already-extracted 2nd_test directory")
    parser.add_argument("--stride", type=int, default=1, help="take every N-th snapshot (default: 1 = all 984)")
    parser.add_argument("--target-sample-rate", type=int, default=RAW_SAMPLE_RATE_HZ, help="20480 (native) or divisor e.g. 2048")
    parser.add_argument("--train-end", type=int, default=150)
    parser.add_argument("--calib-end", type=int, default=200)
    parser.add_argument("--sustained-run", type=int, default=3)
    parser.add_argument("--feature-sets", nargs="+", choices=tuple(FEATURE_SETS.keys()), default=["core", "core_bp_env", "extended", "full"])
    parser.add_argument("--output", type=Path, default=Path("artifacts/model-evaluation/ims-2nd-test-summary.json"))
    args = parser.parse_args()

    if args.extracted_dir is not None:
        snapshot_dir = args.extracted_dir
        ctx = None
    else:
        if not args.rar_path.exists():
            parser.error(f"archive not found: {args.rar_path}")
        ctx = tempfile.TemporaryDirectory(prefix="ims_2nd_test_")
        snapshot_dir = _extract_rar_to_temp(args.rar_path, Path(ctx.name))

    try:
        # Bearing 1 (ch 0) 為 outer race 失效軸承；Bearing 2 (ch 1) 作為同機台健康對照。
        channels = {"bearing_1_failed_outer_race": 0, "bearing_2_healthy_peer": 1}
        extracted: dict[str, tuple[list[str], pd.DataFrame, int]] = {}
        for label, ch_idx in channels.items():
            extracted[label] = _load_snapshot_matrix(snapshot_dir, ch_idx, args.stride, args.target_sample_rate)
    finally:
        if ctx is not None:
            ctx.cleanup()

    sample_timestamps = extracted["bearing_1_failed_outer_race"][0]
    effective_fs = extracted["bearing_1_failed_outer_race"][2]
    results_by_feature_set: dict[str, object] = {}
    for fs_name in args.feature_sets:
        f_names = FEATURE_SETS[fs_name]
        results_by_feature_set[fs_name] = {
            "feature_names": list(f_names),
            "channels": {
                label: _evaluate_channel(frame, ts, f_names, args.train_end, args.calib_end, args.sustained_run)
                for label, (ts, frame, _) in extracted.items()
            },
        }

    summary = {
        "synthetic_only": False,
        "dataset": "NASA Ames IMS Bearing Dataset (2nd_test)",
        "source": "https://data.nasa.gov/dataset/ims-bearings",
        "raw_sample_rate_hz": RAW_SAMPLE_RATE_HZ,
        "sample_rate_hz": effective_fs,
        "nyquist_hz": effective_fs / 2,
        "stride": args.stride,
        "snapshot_count": len(sample_timestamps),
        "first_timestamp": sample_timestamps[0],
        "last_timestamp": sample_timestamps[-1],
        "split_protocol": {
            "train_range": [0, args.train_end],
            "calib_range": [args.train_end, args.calib_end],
            "monitor_range": [args.calib_end, len(sample_timestamps)],
            "sustained_alert_run": args.sustained_run,
        },
        "note": "No official per-snapshot onset label exists; reports sustained P95 crossing lead time before end-of-test and healthy-peer alert rates.",
        "feature_sets": results_by_feature_set,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    print(f"IMS 2nd_test ({effective_fs} Hz, {len(sample_timestamps)} snapshots, stride={args.stride}) -> {args.output}")
    for fs_name, block in results_by_feature_set.items():
        print(f"=== {fs_name} ===")
        for label, ch_info in block["channels"].items():  # type: ignore[index]
            print(f"  {label} | change_points={ch_info['change_point_indexes']}")
            for m_name, m_info in ch_info["models"].items():
                print(
                    f"    {m_name}: first={m_info['first_sustained_index']} ({m_info['lead_time_hours_before_end']}h) "
                    f"early={m_info['early_window_alert_rate']:.3f} late={m_info['late_window_alert_rate']:.3f}"
                )


if __name__ == "__main__":
    main()
