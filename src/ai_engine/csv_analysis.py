"""使用者振動 CSV 的確定性 PHM CLI。

CLI for deterministic PHM analysis of a user-provided vibration CSV.
"""

from __future__ import annotations

import argparse
import hashlib
from importlib.util import find_spec
import json
from math import ceil
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.preprocessing import StandardScaler

from .conditions import score_by_condition, split_calibration, window_conditions
from .anomaly import classical_anomaly_scores, train_autoencoder_scores
from .change_points import detect_change_points
from .csv_io import load_signal_csv
from .drift import feature_table, triage
from .features import FEATURE_SETS, extract_features


def _sha256_file(path: Path) -> str:
    """串流計算來源或基線檔雜湊，供後續追溯使用。 / Hash source or baseline files incrementally for provenance."""
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def main() -> None:
    """讀取 CSV、計算特徵與變點並輸出結果。 / Analyze CSV and write features/change points."""
    parser = argparse.ArgumentParser(description="分析振動 CSV / Analyze vibration CSV")
    parser.add_argument("input_csv", type=Path, help="輸入 CSV 路徑 / Input CSV path")
    parser.add_argument("--signal-column", help="訊號欄名稱；預設自動偵測 / Signal column; auto-detect by default")
    parser.add_argument("--time-column", help="時間欄名稱；省略時使用取樣率 / Time column; omit to use sample rate")
    parser.add_argument("--sample-rate", type=float, help="取樣率 Hz；有時間欄時用於交叉檢查 / Sample rate Hz; cross-check when time exists")
    parser.add_argument("--signal-unit", default="unspecified", help="訊號量綱；不轉換數值，預設 unspecified / Signal unit label; values are not converted")
    parser.add_argument("--window-seconds", type=float, default=1.0, help="特徵視窗秒數 / Feature window in seconds")
    parser.add_argument("--baseline-csv", type=Path, help="正常基線 CSV；提供後才計算異常分數 / Normal baseline CSV; required for anomaly scores")
    parser.add_argument("--baseline-signal-column", help="基線訊號欄；預設自動偵測 / Baseline signal column; auto-detect by default")
    parser.add_argument("--baseline-time-column", help="基線時間欄 / Baseline time column")
    parser.add_argument("--baseline-signal-unit", help="基線訊號量綱；必須與輸入相同，預設沿用 --signal-unit / Baseline unit; must match input, defaults to --signal-unit")
    parser.add_argument("--feature-set", choices=tuple(FEATURE_SETS.keys()), default="core_bp_env", help="異常模型與變點使用的特徵集 / Feature subset for scoring and change points")
    parser.add_argument("--skip-deep-learning", action="store_true", help="略過 PyTorch autoencoder / Skip PyTorch autoencoder")
    parser.add_argument("--out-dir", type=Path, default=Path("artifacts/csv-analysis"))
    args = parser.parse_args()
    if args.window_seconds <= 0:
        parser.error("--window-seconds 必須大於 0 / must be positive")
    try:
        series = load_signal_csv(args.input_csv, args.sample_rate, args.signal_column, args.time_column, signal_unit=args.signal_unit)
        features = extract_features(series.signal, series.sample_rate_hz, args.window_seconds)
        feature_cols = list(FEATURE_SETS[args.feature_set])
        values = features[feature_cols].to_numpy()
        change_points = detect_change_points(StandardScaler().fit_transform(values), model="rbf", penalty=1.0) if len(values) >= 4 else []
        baseline_values = None
        if args.baseline_csv:
            baseline_series = load_signal_csv(args.baseline_csv, args.sample_rate, args.baseline_signal_column, args.baseline_time_column, signal_unit=args.baseline_signal_unit or args.signal_unit)
            if baseline_series.signal_unit != series.signal_unit:
                raise ValueError("基線與輸入訊號單位不同；請先轉換成相同單位 / Baseline and source signal units differ; convert them to the same unit first")
            if not np.isclose(baseline_series.sample_rate_hz, series.sample_rate_hz, rtol=0.01):
                raise ValueError("基線與輸入取樣率不同 / Baseline and input sample rates differ")
            if (baseline_series.conditions is None) != (series.conditions is None):
                raise ValueError("訊號與基線須同時提供或同時不提供 condition 欄 / Provide the condition column in both files or neither")
            baseline_features = extract_features(baseline_series.signal, baseline_series.sample_rate_hz, args.window_seconds)
            baseline_values = baseline_features[feature_cols].to_numpy()
            if baseline_values.shape[0] < 30:
                raise ValueError("P95 門檻校準至少需 30 個正常特徵視窗 / P95 threshold calibration needs at least 30 normal feature windows")
    except (ValueError, OSError) as exc:
        parser.error(str(exc))

    score_values: dict[str, np.ndarray] = {}
    thresholds: dict[str, float] = {}
    calibration_windows = 0
    # 訊號與基線都有 condition 欄時，依工況分開訓練與定門檻。
    by_condition = baseline_values is not None and series.conditions is not None
    conditions = None
    if series.conditions is not None:
        conditions = window_conditions(series.conditions, features["start_sample"], features["end_sample"])
        features["condition"] = conditions
    if by_condition:
        base_conditions = window_conditions(baseline_series.conditions, baseline_features["start_sample"], baseline_features["end_sample"])
        try:
            for model_name in ("isolation_forest", "one_class_svm", "lof"):
                scores, per_window = score_by_condition(baseline_values, base_conditions, values, conditions, model_name)
                score_values[model_name] = scores
                thresholds[model_name] = per_window
                features[f"{model_name}_score"] = scores
                features[f"{model_name}_threshold_p95"] = per_window
                features[f"{model_name}_alert"] = scores > per_window
        except ValueError as exc:
            parser.error(str(exc))
        calibration_windows = sum(split_calibration(baseline_values[base_conditions == name])[1].shape[0] for name in np.unique(base_conditions))
    elif baseline_values is not None:
        calibration_windows = max(10, ceil(baseline_values.shape[0] * 0.3))
        training_values = baseline_values[:-calibration_windows]
        calibration_values = baseline_values[-calibration_windows:]
        for model_name in ("isolation_forest", "one_class_svm", "lof"):
            calibration_scores = classical_anomaly_scores(training_values, calibration_values, model=model_name)
            scores = classical_anomaly_scores(training_values, values, model=model_name)
            threshold = float(np.quantile(calibration_scores, 0.95))
            score_values[model_name] = scores
            thresholds[model_name] = threshold
            features[f"{model_name}_score"] = scores
            features[f"{model_name}_threshold_p95"] = threshold
            features[f"{model_name}_alert"] = scores > threshold
        if not args.skip_deep_learning and find_spec("torch") is not None:
            calibration_scores = train_autoencoder_scores(training_values, calibration_values)
            scores = train_autoencoder_scores(training_values, values)
            threshold = float(np.quantile(calibration_scores, 0.95))
            score_values["dense_autoencoder"] = scores
            thresholds["dense_autoencoder"] = threshold
            features["dense_autoencoder_score"] = scores
            features["dense_autoencoder_threshold_p95"] = threshold
            features["dense_autoencoder_alert"] = scores > threshold

    # 漂移初判：有基線且未分工況時才做。
    drift_triage = None
    if baseline_values is not None and series.conditions is None:
        drift_triage = triage(
            feature_table(baseline_series.signal, baseline_series.sample_rate_hz),
            feature_table(series.signal, series.sample_rate_hz),
        )

    features["change_point"] = False
    for cp in change_points:
        features.loc[cp, "change_point"] = True
    args.out_dir.mkdir(parents=True, exist_ok=True)
    analysis_path = args.out_dir / "analysis.csv"
    features.to_csv(analysis_path, index=False)
    summary = {
        "source": str(args.input_csv),
        "source_sha256": _sha256_file(args.input_csv),
        "signal_unit": series.signal_unit,
        "analysis_sha256": _sha256_file(analysis_path),
        "signal_column": series.signal_column,
        "time_column": series.time_column,
        "sample_rate_hz": series.sample_rate_hz,
        "nyquist_hz": series.sample_rate_hz / 2,
        "sample_count": int(series.signal.size),
        "duration_s": float(series.signal.size / series.sample_rate_hz),
        "window_seconds": args.window_seconds,
        "feature_set": args.feature_set,
        "feature_names": feature_cols,
        "change_points_window_index": change_points,
        "drift_triage": drift_triage,
        "anomaly_scores": (
            {name: {"threshold_p95": (
                {str(c): float(thresholds[name][conditions == c][0]) for c in np.unique(conditions)} if by_condition else thresholds[name]
            ), "flagged_windows": int(np.count_nonzero(scores > thresholds[name]))} for name, scores in score_values.items()}
            if score_values else "not computed: no explicit normal baseline supplied"
        ),
        "baseline_filename": args.baseline_csv.name if baseline_values is not None else None,
        "baseline_sha256": _sha256_file(args.baseline_csv) if baseline_values is not None else None,
        "baseline_training_windows": int(baseline_values.shape[0] - calibration_windows) if baseline_values is not None else 0,
        "baseline_calibration_windows": calibration_windows,
    }
    (args.out_dir / "summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    centers = (features["start_s"] + features["end_s"]) / 2
    fig, axes = plt.subplots(3, 1, figsize=(12, 9), sharex=True, constrained_layout=True)
    ax_signal, ax_rms, ax_scores = axes
    ax_signal.plot(series.time_s, series.signal, linewidth=0.55, color="#126782")
    ax_signal.set_ylabel("Signal amplitude")
    ax_signal.set_title(f"CSV vibration analysis · {series.sample_rate_hz:.3f} Hz · Nyquist {series.sample_rate_hz / 2:.3f} Hz")
    ax_rms.plot(centers, features["rms"], marker="o", markersize=3, color="#ef8354", label="RMS")
    for cp in change_points:
        if cp < len(centers):
            ax_rms.axvline(features["start_s"].iloc[cp], color="#d1495b", linestyle="--", alpha=0.8)
    ax_rms.set_xlabel("Time (s)")
    ax_rms.set_ylabel("RMS")
    ax_rms.legend()
    if score_values:
        for name, scores in score_values.items():
            # 各模型分數尺度不同，圖上顯示相對各自門檻的偏差；原始分數仍保留在 CSV。
            # Center each score at its own threshold; raw values remain in the CSV.
            ax_scores.plot(centers, scores - thresholds[name], marker="o", markersize=3, label=name)
        ax_scores.axhline(0.0, color="#54616c", linestyle=":", linewidth=1.2, label="held-out P95 threshold")
        ax_scores.legend(ncol=2)
    else:
        ax_scores.text(0.5, 0.5, "Provide --baseline-csv to calculate anomaly scores", ha="center", va="center", transform=ax_scores.transAxes)
    ax_scores.set_ylabel("Score − P95 threshold")
    ax_scores.set_xlabel("Time (s)")
    fig.savefig(args.out_dir / "analysis.png", dpi=150)
    plt.close(fig)
    print(f"完成 / Complete: {series.signal.size} samples @ {series.sample_rate_hz:.3f} Hz; Nyquist {series.sample_rate_hz / 2:.3f} Hz")
    print(f"特徵視窗 {len(features)}；變點索引 {change_points} / Feature windows {len(features)}; change points {change_points}")
    if score_values:
        print(f"正常基線訓練 / calibration windows: {len(baseline_values) - calibration_windows} / {calibration_windows}")
        print(f"異常模型 / Anomaly models: {', '.join(score_values)}; 基線方式 / baseline: {'per condition' if by_condition else 'single'}")
    else:
        print("異常分數未計算：未提供正常基線 / No anomaly scores: no normal baseline supplied")
    print(f"輸出 / Outputs: {args.out_dir / 'analysis.csv'}, {args.out_dir / 'summary.json'}, {args.out_dir / 'analysis.png'}")


if __name__ == "__main__":
    main()
