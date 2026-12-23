"""執行可重現的合成 PHM 分析並輸出檢視產物。

Run a reproducible synthetic PHM analysis and write reviewable artifacts.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.preprocessing import StandardScaler

from .anomaly import binary_classification_metrics, classical_anomaly_scores, model_catalog, train_autoencoder_scores
from .change_points import detect_change_points
from .features import FEATURE_SETS, extract_features
from .signals import SignalScenario, generate_signal, list_scenarios


def main() -> None:
    """分析一種合成機況並輸出 CSV 與圖表。 / Analyze one synthetic condition and write CSV/plot."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--condition", choices=list_scenarios(), default="bearing_fault")
    parser.add_argument("--duration", type=float, default=30.0)
    parser.add_argument("--seed", type=int, default=11)
    parser.add_argument("--activity-cycle-seconds", type=float, default=18.0, help="operation/standby cycle; use 0 to keep continuous operation")
    parser.add_argument("--standby-fraction", type=float, default=0.18)
    parser.add_argument("--out-dir", type=Path, default=Path("artifacts/demo"))
    parser.add_argument("--feature-set", choices=tuple(FEATURE_SETS.keys()), default="core_bp_env", help="feature subset for anomaly scoring and change points")
    parser.add_argument("--skip-deep-learning", action="store_true", help="skip the optional PyTorch autoencoder")
    args = parser.parse_args()
    if args.duration < 4:
        parser.error("--duration must be at least 4 seconds for a useful baseline and fault segment")
    cycle = args.activity_cycle_seconds if args.activity_cycle_seconds > 0 else None
    scenario = SignalScenario(
        condition=args.condition,
        duration_s=args.duration,
        fault_start_s=args.duration * 0.55,
        activity_cycle_s=cycle,
        standby_fraction=args.standby_fraction,
    )
    time_s, signal, labels = generate_signal(scenario, seed=args.seed)
    features = extract_features(signal, scenario.sample_rate_hz)
    feature_names = list(FEATURE_SETS[args.feature_set])
    matrix = features[feature_names].to_numpy()
    baseline_scenario = SignalScenario(
        condition="healthy",
        duration_s=args.duration,
        fault_start_s=args.duration,
        activity_cycle_s=cycle,
        standby_fraction=args.standby_fraction,
    )

    def baseline_windows(seeds: range) -> np.ndarray:
        chunks = []
        for baseline_seed in seeds:
            _, baseline, _ = generate_signal(baseline_scenario, seed=baseline_seed)
            chunks.append(extract_features(baseline, scenario.sample_rate_hz)[feature_names].to_numpy())
        return np.vstack(chunks)

    # 依不同 seed 分開訓練與門檻校準，避免用訓練分數替代留出資料。
    # Separate seeds for training and threshold calibration to avoid in-sample thresholds.
    train_seeds = range(args.seed + 100, args.seed + 108)
    calibration_seeds = range(args.seed + 200, args.seed + 204)
    train = baseline_windows(train_seeds)
    calibration = baseline_windows(calibration_seeds)
    window_labels = np.array([int(np.any(labels[int(row.start_sample):int(row.end_sample)])) for row in features.itertuples()])
    output = features.copy()
    output["synthetic_anomaly_label"] = window_labels
    model_scores: dict[str, np.ndarray] = {}
    model_thresholds: dict[str, float] = {}
    for model_name in ("isolation_forest", "one_class_svm", "lof"):
        scores = classical_anomaly_scores(train, matrix, model=model_name)
        baseline_scores = classical_anomaly_scores(train, calibration, model=model_name)
        output[f"{model_name}_score"] = scores
        output[f"{model_name}_threshold_p95"] = float(np.quantile(baseline_scores, 0.95))
        model_thresholds[model_name] = float(np.quantile(baseline_scores, 0.95))
        model_scores[model_name] = scores
    if not args.skip_deep_learning:
        scores = train_autoencoder_scores(train, matrix)
        baseline_scores = train_autoencoder_scores(train, calibration)
        output["dense_autoencoder_score"] = scores
        output["dense_autoencoder_threshold_p95"] = float(np.quantile(baseline_scores, 0.95))
        model_thresholds["dense_autoencoder"] = float(np.quantile(baseline_scores, 0.95))
        model_scores["dense_autoencoder"] = scores

    normalized_features = StandardScaler().fit_transform(matrix)
    change_points = detect_change_points(normalized_features, model="rbf", penalty=1.0)
    output["change_point"] = False
    for cp in change_points:
        if 0 <= cp < len(output):
            output.loc[cp, "change_point"] = True

    args.out_dir.mkdir(parents=True, exist_ok=True)
    signal_path = args.out_dir / "signal.csv"
    analysis_path = args.out_dir / "analysis.csv"
    pd.DataFrame({"time_s": time_s, "signal": signal, "synthetic_anomaly_label": labels}).to_csv(signal_path, index=False)
    output.to_csv(analysis_path, index=False)

    # 保存快照所需的完整來源與偵測摘要，避免前端展示手抄分數。
    # Persist provenance and detections so the static showcase never hand-copies scores.
    alert_summary = {
        name: {
            "threshold_p95": model_thresholds[name],
            "window_indexes": np.flatnonzero(scores > model_thresholds[name]).astype(int).tolist(),
            "flagged_fault_windows": int(np.count_nonzero((scores > model_thresholds[name]) & (window_labels == 1))),
            "flagged_normal_windows": int(np.count_nonzero((scores > model_thresholds[name]) & (window_labels == 0))),
            "metrics": binary_classification_metrics(window_labels, scores > model_thresholds[name]),
        }
        for name, scores in model_scores.items()
    }
    summary = {
        "synthetic_only": True,
        "condition": scenario.condition,
        "seed": args.seed,
        "sample_rate_hz": scenario.sample_rate_hz,
        "signal_unit": "non-dimensional",
        "nyquist_hz": scenario.sample_rate_hz / 2,
        "sample_count": int(signal.size),
        "duration_s": float(signal.size / scenario.sample_rate_hz),
        "window_seconds": 1.0,
        "feature_set": args.feature_set,
        "feature_names": feature_names,
        "fault_start_s": scenario.fault_start_s,
        "activity_cycle_s": scenario.activity_cycle_s,
        "standby_fraction": scenario.standby_fraction,
        "signal_sha256": hashlib.sha256(signal_path.read_bytes()).hexdigest(),
        "analysis_sha256": hashlib.sha256(analysis_path.read_bytes()).hexdigest(),
        "baseline": {
            "method": "seeded held-out healthy operating cycles",
            "training_seeds": list(train_seeds),
            "calibration_seeds": list(calibration_seeds),
            "training_windows": int(train.shape[0]),
            "calibration_windows": int(calibration.shape[0]),
        },
        "change_point_window_indexes": [int(index) for index in change_points],
        "labeled_fault_window_indexes": np.flatnonzero(window_labels).astype(int).tolist(),
        "evaluation": {
            "unit": "one-second feature window",
            "label_definition": "positive when the window overlaps the simulator's labeled fault interval",
            "threshold_source": "independent seeded healthy calibration windows",
            "scope": "single seeded synthetic fault scenario; illustrative, not field-validated",
        },
        "models": alert_summary,
    }
    (args.out_dir / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    fig, (ax_signal, ax_score) = plt.subplots(2, 1, figsize=(12, 7), sharex=True, constrained_layout=True)
    ax_signal.plot(time_s, signal, linewidth=0.55, color="#126782")
    ax_signal.set_ylabel("Illustrative amplitude")
    ax_signal.set_title(f"{scenario.condition.replace('_', ' ').title()} · synthetic vibration · {scenario.sample_rate_hz} Hz sampling")
    centers = (features["start_s"] + features["end_s"]) / 2
    for name, scores in model_scores.items():
        # 各模型分數單位不同，先扣除各自留出 P95 門檻再放在同一圖比較告警時序。
        # Model score scales differ; center each series at its held-out P95 threshold.
        ax_score.plot(centers, scores - model_thresholds[name], marker="o", markersize=3, label=name)
    ax_score.axhline(0.0, color="#54616c", linestyle=":", linewidth=1.2, label="held-out P95 threshold")
    for cp in change_points:
        if cp < len(centers):
            ax_score.axvline(features["start_s"].iloc[cp], color="#d1495b", linestyle="--", alpha=0.8)
    ax_score.set_xlabel("Time (s)")
    ax_score.set_ylabel("Score − P95 threshold")
    ax_score.legend(ncol=2)
    fig.savefig(args.out_dir / "analysis.png", dpi=150)
    plt.close(fig)

    print("Synthetic and illustrative only; not operational equipment diagnosis.")
    print(f"Condition: {scenario.condition}; {signal.size} samples at {scenario.sample_rate_hz} Hz; Nyquist {scenario.sample_rate_hz / 2:g} Hz")
    print(f"Feature windows: {len(features)}; anomaly-labeled windows: {int(window_labels.sum())}; change points: {change_points}")
    print(f"Baseline: {len(train)} training + {len(calibration)} held-out calibration windows from 12 deterministic seeds")
    print(f"Wrote {args.out_dir / 'signal.csv'}, {args.out_dir / 'analysis.csv'}, and {args.out_dir / 'analysis.png'}")
    print(f"Model catalog: {model_catalog()}")


if __name__ == "__main__":
    main()
