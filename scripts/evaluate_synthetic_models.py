"""評估固定合成故障 seed 的模型敏感度，不代表現場效能。

Evaluate model sensitivity across seeded synthetic faults; this is not field performance.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from sklearn.preprocessing import StandardScaler

from ai_engine.anomaly import binary_classification_metrics, classical_anomaly_scores, train_autoencoder_scores
from ai_engine.features import extract_features
from ai_engine.signals import SignalScenario, generate_signal
from ai_engine.change_points import detect_change_points


FEATURE_NAMES = (
    "rms",
    "peak",
    "crest_factor",
    "dominant_frequency_hz",
    "power_0_100_hz",
    "power_100_500_hz",
    "power_500_nyquist_hz",
)
CLASSICAL_MODELS = ("isolation_forest", "one_class_svm", "lof")
COUNT_NAMES = ("true_positive", "false_positive", "false_negative", "true_negative")
SCORE_NAMES = ("precision", "recall", "f1", "specificity")


def _feature_windows(seed: int, duration_s: float, condition: str) -> tuple[np.ndarray, np.ndarray]:
    """產生一個帶逐點標籤的案例並轉為一秒特徵視窗。 / Generate a labeled case and convert it to one-second feature windows."""
    scenario = SignalScenario(
        condition=condition,  # type: ignore[arg-type]
        duration_s=duration_s,
        fault_start_s=duration_s * 0.55 if condition != "healthy" else duration_s,
        activity_cycle_s=18.0,
        standby_fraction=0.18,
    )
    _, signal, labels = generate_signal(scenario, seed=seed)
    features = extract_features(signal, scenario.sample_rate_hz)
    matrix = features[list(FEATURE_NAMES)].to_numpy()
    window_labels = np.array(
        [int(np.any(labels[int(row.start_sample) : int(row.end_sample)])) for row in features.itertuples()],
        dtype=np.int64,
    )
    return matrix, window_labels


def _mean_std(rows: list[dict[str, int | float]], name: str) -> dict[str, float]:
    values = np.asarray([float(row[name]) for row in rows], dtype=np.float64)
    return {"mean": float(values.mean()), "std": float(values.std(ddof=0))}


def main() -> None:
    """跨多個合成案例 seed 彙整逐窗分類指標。 / Aggregate window metrics across synthetic scenario seeds."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=int, default=10, help="number of fault scenario seeds (default: 10)")
    parser.add_argument("--start-seed", type=int, default=10)
    parser.add_argument("--duration", type=float, default=30.0)
    parser.add_argument("--skip-deep-learning", action="store_true", help="omit the optional PyTorch dense autoencoder")
    parser.add_argument("--output", type=Path, default=Path("artifacts/model-evaluation/synthetic-multiseed-summary.json"))
    args = parser.parse_args()
    if args.runs < 2 or args.runs > 100:
        parser.error("--runs must be between 2 and 100")
    if args.duration < 4:
        parser.error("--duration must be at least 4 seconds")

    training_seeds = tuple(range(101, 109))
    calibration_seeds = tuple(range(201, 205))
    evaluation_seeds = tuple(range(args.start_seed, args.start_seed + args.runs))
    baseline_features = [_feature_windows(seed, args.duration, "healthy")[0] for seed in training_seeds + calibration_seeds]
    train = np.vstack(baseline_features[: len(training_seeds)])
    calibration = np.vstack(baseline_features[len(training_seeds) :])
    threshold_calibration = calibration
    model_names = list(CLASSICAL_MODELS)
    if not args.skip_deep_learning:
        model_names.append("dense_autoencoder")

    thresholds: dict[str, float] = {}
    for model_name in CLASSICAL_MODELS:
        calibration_scores = classical_anomaly_scores(train, threshold_calibration, model=model_name)
        thresholds[model_name] = float(np.quantile(calibration_scores, 0.95))
    if not args.skip_deep_learning:
        calibration_scores = train_autoencoder_scores(train, threshold_calibration)
        thresholds["dense_autoencoder"] = float(np.quantile(calibration_scores, 0.95))

    runs: list[dict[str, object]] = []
    truth_by_model: dict[str, list[np.ndarray]] = {name: [] for name in model_names}
    prediction_by_model: dict[str, list[np.ndarray]] = {name: [] for name in model_names}
    per_seed_metrics: dict[str, list[dict[str, int | float]]] = {name: [] for name in model_names}
    for seed in evaluation_seeds:
        values, labels = _feature_windows(seed, args.duration, "bearing_fault")
        normalized = StandardScaler().fit_transform(values)
        change_points = detect_change_points(normalized, model="rbf", penalty=1.0) if len(values) >= 4 else []
        run_models: dict[str, dict[str, int | float]] = {}
        for model_name in CLASSICAL_MODELS:
            scores = classical_anomaly_scores(train, values, model=model_name)
            predictions = scores > thresholds[model_name]
            run_models[model_name] = binary_classification_metrics(labels, predictions)
            truth_by_model[model_name].append(labels)
            prediction_by_model[model_name].append(predictions)
            per_seed_metrics[model_name].append(run_models[model_name])
        if not args.skip_deep_learning:
            scores = train_autoencoder_scores(train, values)
            predictions = scores > thresholds["dense_autoencoder"]
            run_models["dense_autoencoder"] = binary_classification_metrics(labels, predictions)
            truth_by_model["dense_autoencoder"].append(labels)
            prediction_by_model["dense_autoencoder"].append(predictions)
            per_seed_metrics["dense_autoencoder"].append(run_models["dense_autoencoder"])
        runs.append(
            {
                "seed": seed,
                "window_count": int(labels.size),
                "positive_window_count": int(labels.sum()),
                "change_point_window_indexes": [int(index) for index in change_points],
                "models": run_models,
            }
        )

    aggregate_models = {}
    for model_name in model_names:
        pooled = binary_classification_metrics(
            np.concatenate(truth_by_model[model_name]),
            np.concatenate(prediction_by_model[model_name]),
        )
        aggregate_models[model_name] = {
            "threshold_p95": thresholds[model_name],
            "pooled_metrics": pooled,
            "per_seed_metrics": {
                metric: _mean_std(per_seed_metrics[model_name], metric)
                for metric in SCORE_NAMES
            },
        }

    result = {
        "synthetic_only": True,
        "condition": "bearing_fault",
        "signal_unit": "non-dimensional",
        "sample_rate_hz": 2_000,
        "window_seconds": 1.0,
        "evaluation": {
            "positive_label": "a one-second window overlaps the simulator's labeled fault interval",
            "threshold_source": "independent healthy calibration windows; P95 per model",
            "training_seeds": list(training_seeds),
            "calibration_seeds": list(calibration_seeds),
            "evaluation_seeds": list(evaluation_seeds),
            "scope": "synthetic seed sensitivity only; not field validation or a generalization claim",
        },
        "models": aggregate_models,
        "runs": runs,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote synthetic-only metrics for {len(evaluation_seeds)} seeds to {args.output}")
    for name, model in aggregate_models.items():
        metrics = model["pooled_metrics"]
        print(f"{name}: P={metrics['precision']:.3f} R={metrics['recall']:.3f} F1={metrics['f1']:.3f} specificity={metrics['specificity']:.3f}")


if __name__ == "__main__":
    main()
