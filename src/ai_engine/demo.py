"""執行可重現的合成 PHM 分析並輸出檢視產物。

Run a reproducible synthetic PHM analysis and write reviewable artifacts.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.preprocessing import StandardScaler

from .anomaly import classical_anomaly_scores, model_catalog, train_autoencoder_scores
from .change_points import detect_change_points
from .features import extract_features
from .signals import SignalScenario, generate_signal, list_scenarios


def main() -> None:
    """分析一種合成機況並輸出 CSV 與圖表。 / Analyze one synthetic condition and write CSV/plot."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--condition", choices=list_scenarios(), default="bearing_fault")
    parser.add_argument("--duration", type=float, default=10.0)
    parser.add_argument("--seed", type=int, default=11)
    parser.add_argument("--out-dir", type=Path, default=Path("artifacts/demo"))
    parser.add_argument("--skip-deep-learning", action="store_true", help="skip the optional PyTorch autoencoder")
    args = parser.parse_args()
    if args.duration < 4:
        parser.error("--duration must be at least 4 seconds for a useful baseline and fault segment")
    scenario = SignalScenario(condition=args.condition, duration_s=args.duration, fault_start_s=args.duration / 2)
    time_s, signal, labels = generate_signal(scenario, seed=args.seed)
    features = extract_features(signal, scenario.sample_rate_hz)
    feature_names = ["rms", "peak", "crest_factor", "dominant_frequency_hz", "power_0_100_hz", "power_100_500_hz", "power_500_nyquist_hz"]
    matrix = features[feature_names].to_numpy()
    train_matrices = []
    baseline_scenario = SignalScenario(condition="healthy", duration_s=args.duration, fault_start_s=args.duration)
    for train_seed in range(args.seed, args.seed + 8):
        _, baseline, _ = generate_signal(baseline_scenario, seed=train_seed)
        train_matrices.append(extract_features(baseline, scenario.sample_rate_hz)[feature_names].to_numpy())
    train = np.vstack(train_matrices)
    window_labels = np.array([int(np.any(labels[int(row.start_sample):int(row.end_sample)])) for row in features.itertuples()])
    output = features.copy()
    output["synthetic_anomaly_label"] = window_labels
    model_scores: dict[str, np.ndarray] = {}
    for model_name in ("isolation_forest", "one_class_svm", "lof"):
        scores = classical_anomaly_scores(train, matrix, model=model_name)
        baseline_scores = classical_anomaly_scores(train, train, model=model_name)
        output[f"{model_name}_score"] = scores
        output[f"{model_name}_threshold_p95"] = float(np.quantile(baseline_scores, 0.95))
        model_scores[model_name] = scores
    if not args.skip_deep_learning:
        scores = train_autoencoder_scores(train, matrix)
        baseline_scores = train_autoencoder_scores(train, train)
        output["dense_autoencoder_score"] = scores
        output["dense_autoencoder_threshold_p95"] = float(np.quantile(baseline_scores, 0.95))
        model_scores["dense_autoencoder"] = scores

    normalized_features = StandardScaler().fit_transform(matrix)
    change_points = detect_change_points(normalized_features, model="rbf", penalty=1.0)
    output["change_point"] = False
    for cp in change_points:
        if 0 <= cp < len(output):
            output.loc[cp, "change_point"] = True

    args.out_dir.mkdir(parents=True, exist_ok=True)
    pd.DataFrame({"time_s": time_s, "signal": signal, "synthetic_anomaly_label": labels}).to_csv(args.out_dir / "signal.csv", index=False)
    output.to_csv(args.out_dir / "analysis.csv", index=False)
    fig, (ax_signal, ax_score) = plt.subplots(2, 1, figsize=(12, 7), sharex=True, constrained_layout=True)
    ax_signal.plot(time_s, signal, linewidth=0.55, color="#126782")
    ax_signal.fill_between(time_s, signal.min(), signal.max(), where=labels.astype(bool), color="#ef8354", alpha=0.14, label="synthetic fault interval")
    ax_signal.set_ylabel("Illustrative amplitude")
    ax_signal.set_title(f"{scenario.condition.replace('_', ' ').title()} · synthetic vibration · {scenario.sample_rate_hz} Hz sampling")
    ax_signal.legend(loc="upper right")
    centers = (features["start_s"] + features["end_s"]) / 2
    for name, scores in model_scores.items():
        ax_score.plot(centers, scores, marker="o", markersize=3, label=name)
    for cp in change_points:
        if cp < len(centers):
            ax_score.axvline(features["start_s"].iloc[cp], color="#d1495b", linestyle="--", alpha=0.8)
    ax_score.set_xlabel("Time (s)")
    ax_score.set_ylabel("Anomaly score (higher is more anomalous)")
    ax_score.legend(ncol=2)
    fig.savefig(args.out_dir / "analysis.png", dpi=150)
    plt.close(fig)

    print("Synthetic and illustrative only; not operational equipment diagnosis.")
    print(f"Condition: {scenario.condition}; {signal.size} samples at {scenario.sample_rate_hz} Hz; Nyquist {scenario.sample_rate_hz / 2:g} Hz")
    print(f"Feature windows: {len(features)}; anomaly-labeled windows: {int(window_labels.sum())}; change points: {change_points}")
    print(f"Baseline: {len(train)} healthy feature windows from 8 deterministic seeds")
    print(f"Wrote {args.out_dir / 'signal.csv'}, {args.out_dir / 'analysis.csv'}, and {args.out_dir / 'analysis.png'}")
    print(f"Model catalog: {model_catalog()}")


if __name__ == "__main__":
    main()
