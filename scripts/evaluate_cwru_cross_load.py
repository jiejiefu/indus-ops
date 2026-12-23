"""以 CWRU 公開軸承資料集進行跨負載／跨轉速（leave-one-RPM-out）特徵消融評估。

Cross-load (leave-one-RPM-out) anomaly detection evaluation on the local CWRU
NumPy mirror (`data/external/cwru-bearing-numpy`). Raw datasets are never committed.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly

from ai_engine.anomaly import binary_classification_metrics, classical_anomaly_scores, ranking_metrics
from ai_engine.features import ALL_FEATURE_NAMES, BP_ENVELOPE_FEATURE_NAMES, CORE_FEATURE_NAMES, FULL_FEATURE_NAMES, extract_features

RPMS = ("1797", "1772", "1750", "1730")
RAW_SAMPLE_RATE_HZ = 48_000
FEATURE_SETS: dict[str, tuple[str, ...]] = {
    "core": CORE_FEATURE_NAMES,
    "core_bp_env": CORE_FEATURE_NAMES + BP_ENVELOPE_FEATURE_NAMES,
    "extended": ALL_FEATURE_NAMES,
    "full": FULL_FEATURE_NAMES,
}
CLASSICAL_MODELS = ("isolation_forest", "one_class_svm", "lof")


def _load_channel(path: Path, channel: str, target_rate_hz: int | None) -> tuple[np.ndarray, int]:
    """讀取單一 .npz 通道，必要時先做多相抗混疊降取樣（resample_poly）。"""
    with np.load(path) as data:
        if channel not in data:
            raise KeyError(f"{path.name} missing channel {channel}")
        signal = np.asarray(data[channel], dtype=np.float64).reshape(-1)
    if target_rate_hz is None or target_rate_hz == RAW_SAMPLE_RATE_HZ:
        return signal, RAW_SAMPLE_RATE_HZ
    if RAW_SAMPLE_RATE_HZ % target_rate_hz != 0:
        raise ValueError(f"target_rate_hz ({target_rate_hz}) must divide {RAW_SAMPLE_RATE_HZ}")
    down = RAW_SAMPLE_RATE_HZ // target_rate_hz
    # resample_poly 內建低通抗混疊濾波器，降低高頻能量折疊至基頻的風險。
    return resample_poly(signal, up=1, down=down), target_rate_hz


def _extract_windows(
    path: Path,
    channel: str,
    window_s: float,
    target_rate_hz: int | None,
    feature_names: tuple[str, ...],
) -> np.ndarray:
    signal, fs = _load_channel(path, channel, target_rate_hz)
    frame = extract_features(signal, sample_rate_hz=fs, window_s=window_s)
    return frame[list(feature_names)].to_numpy()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dataset-root",
        type=Path,
        default=Path("data/external/cwru-bearing-numpy/Data"),
    )
    parser.add_argument("--channel", default="DE", choices=("DE", "FE"))
    parser.add_argument("--window-seconds", type=float, default=0.5)
    parser.add_argument(
        "--target-sample-rate",
        type=int,
        default=48_000,
        help="use 48000 for native DE48/Normal, or 2000 for anti-aliased downsampling",
    )
    parser.add_argument("--feature-set", choices=tuple(FEATURE_SETS.keys()), default="core_bp_env")
    parser.add_argument("--output", type=Path, default=Path("artifacts/model-evaluation/cwru-cross-load-summary.json"))
    args = parser.parse_args()

    if not args.dataset_root.exists():
        parser.error(f"dataset not found at {args.dataset_root}")

    feature_names = FEATURE_SETS[args.feature_set]
    normal_by_rpm: dict[str, np.ndarray] = {}
    fault_by_rpm: dict[str, list[np.ndarray]] = {}

    for rpm in RPMS:
        rpm_dir = args.dataset_root / f"{rpm} RPM"
        normal_by_rpm[rpm] = _extract_windows(
            rpm_dir / f"{rpm}_Normal.npz",
            args.channel,
            args.window_seconds,
            args.target_sample_rate,
            feature_names,
        )
        fault_files = sorted(rpm_dir.glob(f"{rpm}_*_DE48.npz"))
        fault_by_rpm[rpm] = [
            _extract_windows(path, args.channel, args.window_seconds, args.target_sample_rate, feature_names)
            for path in fault_files
        ]

    # Leave-one-RPM-out：以另外 3 個負載的 Normal 訓練並做 P95 門檻校準，測試未見過負載。
    pooled_truth: dict[str, list[np.ndarray]] = {m: [] for m in CLASSICAL_MODELS}
    pooled_scores: dict[str, list[np.ndarray]] = {m: [] for m in CLASSICAL_MODELS}
    pooled_preds: dict[str, list[np.ndarray]] = {m: [] for m in CLASSICAL_MODELS}
    folds: list[dict[str, object]] = []

    for test_rpm in RPMS:
        train_rpms = [r for r in RPMS if r != test_rpm]
        all_train_normal = np.vstack([normal_by_rpm[r] for r in train_rpms])
        # 以固定步長切片保留 25% 作為門檻校準集，避免與訓練重疊。
        calib_mask = np.zeros(len(all_train_normal), dtype=bool)
        calib_mask[3::4] = True
        train_matrix = all_train_normal[~calib_mask]
        calib_matrix = all_train_normal[calib_mask]

        test_normal = normal_by_rpm[test_rpm]
        test_fault = np.vstack(fault_by_rpm[test_rpm])
        test_matrix = np.vstack([test_normal, test_fault])
        test_labels = np.concatenate([np.zeros(len(test_normal), dtype=int), np.ones(len(test_fault), dtype=int)])

        fold_models: dict[str, object] = {}
        for model_name in CLASSICAL_MODELS:
            calib_scores = classical_anomaly_scores(train_matrix, calib_matrix, model=model_name)
            threshold = float(np.quantile(calib_scores, 0.95))
            scores = classical_anomaly_scores(train_matrix, test_matrix, model=model_name)
            preds = scores > threshold
            fold_models[model_name] = {
                "threshold_p95": threshold,
                **binary_classification_metrics(test_labels, preds),
                **ranking_metrics(test_labels, scores),
            }
            pooled_truth[model_name].append(test_labels)
            pooled_scores[model_name].append(scores)
            pooled_preds[model_name].append(preds)

        folds.append(
            {
                "test_rpm": test_rpm,
                "train_windows": int(len(train_matrix)),
                "calib_windows": int(len(calib_matrix)),
                "test_normal_windows": int(len(test_normal)),
                "test_fault_windows": int(len(test_fault)),
                "models": fold_models,
            }
        )

    models_summary = {}
    for model_name in CLASSICAL_MODELS:
        truth = np.concatenate(pooled_truth[model_name])
        scores = np.concatenate(pooled_scores[model_name])
        preds = np.concatenate(pooled_preds[model_name])
        models_summary[model_name] = {
            "pooled_metrics": binary_classification_metrics(truth, preds),
            "ranking_metrics": ranking_metrics(truth, scores),
        }

    result = {
        "synthetic_only": False,
        "dataset": "CWRU_Bearing_NumPy (DE48 + Normal)",
        "sources": [
            "https://engineering.case.edu/bearingdatacenter",
            "https://github.com/srigas/CWRU_Bearing_NumPy",
        ],
        "channel": args.channel,
        "raw_sample_rate_hz": RAW_SAMPLE_RATE_HZ,
        "sample_rate_hz": args.target_sample_rate,
        "nyquist_hz": args.target_sample_rate / 2,
        "window_seconds": args.window_seconds,
        "feature_set": args.feature_set,
        "feature_names": list(feature_names),
        "split_protocol": "leave-one-RPM-out (3 RPM Normal train/calib -> 1 held-out RPM Normal + DE48 faults)",
        "scope": "public benchmark evaluation only; not field validation for any specific customer machine",
        "models": models_summary,
        "folds": folds,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")

    print(f"CWRU cross-load ({args.target_sample_rate} Hz, {args.feature_set}, win={args.window_seconds}s) -> {args.output}")
    for name, info in models_summary.items():
        m = info["pooled_metrics"]
        r = info["ranking_metrics"]
        print(
            f"  {name}: P={m['precision']:.3f} R={m['recall']:.3f} F1={m['f1']:.3f} "
            f"spec={m['specificity']:.3f} PR-AUC={r['pr_auc']:.3f} ROC-AUC={r['roc_auc']:.3f}"
        )


if __name__ == "__main__":
    main()
