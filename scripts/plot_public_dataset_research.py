"""跨負載門檻校準研究與公開資料集研究圖表產生器。

Cross-load threshold calibration study (CWRU 48 kHz) and run-to-failure
visualization (NASA IMS 2nd_test 20.48 kHz). Saves lightweight figures to
`docs/modelops/figures/` so reproducible visual evidence remains in Git
even after deleting `data/external/`.
"""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from ai_engine.anomaly import CLASSICAL_MODELS, binary_classification_metrics, classical_anomaly_scores, ranking_metrics
from ai_engine.features import FEATURE_SETS, extract_features
from evaluate_cwru_cross_load import RPMS, _extract_windows
from evaluate_ims_run_to_failure import _extract_rar_to_temp, _load_snapshot_matrix

FIGURES_DIR = ROOT / "docs/modelops/figures"
SUMMARY_PATH = ROOT / "artifacts/model-evaluation/threshold-calibration-summary.json"


def _compute_thresholds(calib_scores: np.ndarray) -> dict[str, float]:
    """計算多種健康校準門檻：P95、P99、median+3.5×MAD、median+5.0×MAD。"""
    median = float(np.median(calib_scores))
    mad = float(np.median(np.abs(calib_scores - median)))
    scaled_mad = 1.4826 * mad if mad > np.finfo(float).eps else float(np.std(calib_scores))
    return {
        "p95": float(np.quantile(calib_scores, 0.95)),
        "p99": float(np.quantile(calib_scores, 0.99)),
        "mad_3.5": median + 3.5 * scaled_mad,
        "mad_5.0": median + 5.0 * scaled_mad,
    }


def run_cwru_threshold_study() -> dict[str, object]:
    """在 CWRU 48 kHz（leave-one-RPM-out）比較四種門檻策略對跨負載誤報的抑制效果。"""
    dataset_root = ROOT / "data/external/cwru-bearing-numpy/Data"
    feature_names = FEATURE_SETS["core_bp_env"]
    normal_by_rpm: dict[str, np.ndarray] = {}
    fault_by_rpm: dict[str, list[np.ndarray]] = {}
    for rpm in RPMS:
        rpm_dir = dataset_root / f"{rpm} RPM"
        normal_by_rpm[rpm] = _extract_windows(rpm_dir / f"{rpm}_Normal.npz", "DE", 0.5, 48_000, feature_names)
        fault_by_rpm[rpm] = [
            _extract_windows(path, "DE", 0.5, 48_000, feature_names)
            for path in sorted(rpm_dir.glob(f"{rpm}_*_DE48.npz"))
        ]

    strategies = ("p95", "p99", "mad_3.5", "mad_5.0")
    results: dict[str, dict[str, dict[str, float]]] = {}
    for model_name in CLASSICAL_MODELS:
        pooled_truth: list[np.ndarray] = []
        pooled_scores: list[np.ndarray] = []
        pooled_preds: dict[str, list[np.ndarray]] = {s: [] for s in strategies}
        for test_rpm in RPMS:
            all_train_normal = np.vstack([normal_by_rpm[r] for r in RPMS if r != test_rpm])
            calib_mask = np.zeros(len(all_train_normal), dtype=bool)
            calib_mask[3::4] = True
            train_mat = all_train_normal[~calib_mask]
            calib_mat = all_train_normal[calib_mask]
            test_norm = normal_by_rpm[test_rpm]
            test_fault = np.vstack(fault_by_rpm[test_rpm])
            test_mat = np.vstack([test_norm, test_fault])
            labels = np.concatenate([np.zeros(len(test_norm), dtype=int), np.ones(len(test_fault), dtype=int)])

            calib_scores = classical_anomaly_scores(train_mat, calib_mat, model=model_name)
            thresholds = _compute_thresholds(calib_scores)
            scores = classical_anomaly_scores(train_mat, test_mat, model=model_name)
            pooled_truth.append(labels)
            pooled_scores.append(scores)
            for strat in strategies:
                pooled_preds[strat].append(scores > thresholds[strat])

        truth_all = np.concatenate(pooled_truth)
        scores_all = np.concatenate(pooled_scores)
        rank_m = ranking_metrics(truth_all, scores_all)
        results[model_name] = {
            "ranking": {k: float(v) if v is not None else 0.0 for k, v in rank_m.items()},
            **{
                strat: {
                    k: float(v)
                    for k, v in binary_classification_metrics(truth_all, np.concatenate(pooled_preds[strat])).items()
                }
                for strat in strategies
            },
        }
    return results


def plot_cwru_calibration(cwru_results: dict[str, object]) -> None:
    """繪製 CWRU 跨負載門檻策略對 Specificity 與 Recall/F1 的影響。"""
    strategies = ["p95", "p99", "mad_3.5", "mad_5.0"]
    labels = ["P95", "P99", "Med+3.5·MAD", "Med+5.0·MAD"]
    models = list(CLASSICAL_MODELS)
    x = np.arange(len(strategies))
    width = 0.25

    fig, (ax_spec, ax_f1) = plt.subplots(1, 2, figsize=(11.5, 4.4), constrained_layout=True)
    colors = ["#126782", "#ef8354", "#4a7c59"]
    for idx, (model_name, color) in enumerate(zip(models, colors)):
        model_data = cwru_results[model_name]  # type: ignore[index]
        specs = [model_data[s]["specificity"] for s in strategies]
        f1s = [model_data[s]["f1"] for s in strategies]
        ax_spec.bar(x + (idx - 1) * width, specs, width, label=model_name, color=color)
        ax_f1.bar(x + (idx - 1) * width, f1s, width, label=model_name, color=color)

    ax_spec.set_title("CWRU 48 kHz Cross-Load Specificity (Healthy)")
    ax_spec.set_xticks(x, labels)
    ax_spec.set_ylim(0.4, 1.05)
    ax_spec.set_ylabel("Specificity (higher = fewer false alarms)")
    ax_spec.grid(axis="y", linestyle=":", alpha=0.5)
    ax_spec.legend(fontsize=8)

    ax_f1.set_title("CWRU 48 kHz Cross-Load F1 Score")
    ax_f1.set_xticks(x, labels)
    ax_f1.set_ylim(0.85, 1.02)
    ax_f1.set_ylabel("Pooled F1 (core_bp_env)")
    ax_f1.grid(axis="y", linestyle=":", alpha=0.5)

    fig.suptitle("Cross-Load Threshold Calibration Study · Public CWRU Dataset (Leave-One-RPM-Out)", fontsize=11, fontweight="bold")
    fig.savefig(FIGURES_DIR / "cwru-threshold-calibration.png", dpi=160)
    plt.close(fig)


def plot_ims_timeline() -> None:
    """繪製 NASA IMS 2nd_test（20,480 Hz）B1 失效與 B2 健康對照的 core vs core_bp_env 分數軌跡。"""
    rar_path = ROOT / "data/external/ims-bearings/2nd_test.rar"
    with tempfile.TemporaryDirectory(prefix="ims_plot_") as tmp:
        snap_dir = _extract_rar_to_temp(rar_path, Path(tmp))
        _, b1_frame, _ = _load_snapshot_matrix(snap_dir, 0, stride=1, target_rate_hz=20_480)
        _, b2_frame, _ = _load_snapshot_matrix(snap_dir, 1, stride=1, target_rate_hz=20_480)

    train_end, calib_end = 150, 200
    x_all = np.arange(len(b1_frame))
    fig, axes = plt.subplots(2, 1, figsize=(11.5, 6.8), sharex=True, constrained_layout=True)

    for ax, fs_name, title in (
        (axes[0], "core", "LOF Score − P95 Threshold · core (7 features)"),
        (axes[1], "core_bp_env", "LOF Score − P95 Threshold · core_bp_env (9 features, +band-pass envelope)"),
    ):
        cols = list(FEATURE_SETS[fs_name])
        b1_mat = b1_frame[cols].to_numpy()
        b2_mat = b2_frame[cols].to_numpy()

        b1_calib = classical_anomaly_scores(b1_mat[:train_end], b1_mat[train_end:calib_end], model="lof")
        b1_thr = float(np.quantile(b1_calib, 0.95))
        b1_score = classical_anomaly_scores(b1_mat[:train_end], b1_mat, model="lof") - b1_thr

        b2_calib = classical_anomaly_scores(b2_mat[:train_end], b2_mat[train_end:calib_end], model="lof")
        b2_thr = float(np.quantile(b2_calib, 0.95))
        b2_score = classical_anomaly_scores(b2_mat[:train_end], b2_mat, model="lof") - b2_thr

        ax.plot(x_all, b1_score, linewidth=0.9, color="#d1495b", label="Bearing 1 (failed outer race)")
        ax.plot(x_all, b2_score, linewidth=0.85, color="#126782", alpha=0.85, label="Bearing 2 (healthy peer)")
        ax.axhline(0.0, color="#444", linestyle=":", linewidth=1.0, label="Healthy P95 threshold")
        ax.axvline(532, color="#d1495b", linestyle="--", linewidth=1.0, alpha=0.7, label="B1 sustained alert (532, ~75.2h lead)")
        ax.axvspan(0, calib_end, color="#e6ebe0", alpha=0.55, label="Train/Calib baseline (0–199)")
        ax.set_ylabel("Score − P95")
        ax.set_ylim(-0.6, 5.5)
        ax.set_title(title)
        ax.grid(axis="y", linestyle=":", alpha=0.4)
        ax.legend(loc="upper left", ncol=3, fontsize=7.5)

    axes[1].set_xlabel("Snapshot Index (every 10 minutes, 20,480 Hz / Nyquist 10,240 Hz)")
    fig.suptitle("NASA IMS 2nd_test Run-to-Failure: Early Degradation vs Healthy-Peer False Alarms", fontsize=11, fontweight="bold")
    fig.savefig(FIGURES_DIR / "ims-2nd-test-lof-timeline.png", dpi=160)
    plt.close(fig)


def plot_sample_rate_comparison() -> None:
    """繪製取樣率頻寬對照圖：CWRU (48 kHz vs 2 kHz) 與 IMS (20.48 kHz vs 2.048 kHz)。"""
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10.5, 4.1), constrained_layout=True)

    models = ["isolation_forest", "one_class_svm", "lof"]
    x = np.arange(len(models))
    w = 0.34
    cwru_48k_recall = [0.986, 1.000, 1.000]
    cwru_2k_recall = [0.790, 0.758, 0.829]
    ax1.bar(x - w / 2, cwru_48k_recall, w, label="48 kHz (Nyquist 24 kHz)", color="#126782")
    ax1.bar(x + w / 2, cwru_2k_recall, w, label="2 kHz resampled (Nyquist 1 kHz)", color="#ef8354")
    ax1.set_xticks(x, ["IF", "OC-SVM", "LOF"])
    ax1.set_ylim(0, 1.12)
    ax1.set_ylabel("Recall (core_bp_env)")
    ax1.set_title("CWRU Cross-Load Recall by Sample Rate")
    ax1.grid(axis="y", linestyle=":", alpha=0.5)
    ax1.legend(fontsize=8)

    ims_20k_lead = [74.17, 75.17, 75.17]
    ims_2k_lead = [46.33, 41.83, 41.83]
    ax2.bar(x - w / 2, ims_20k_lead, w, label="20.48 kHz (Nyquist 10.24 kHz)", color="#126782")
    ax2.bar(x + w / 2, ims_2k_lead, w, label="2.048 kHz resampled (Nyquist 1.024 kHz)", color="#ef8354")
    ax2.set_xticks(x, ["IF", "OC-SVM", "LOF"])
    ax2.set_ylim(0, 92)
    ax2.set_ylabel("Early Warning Lead Time (hours)")
    ax2.set_title("NASA IMS Bearing 1 Lead Time by Sample Rate")
    ax2.grid(axis="y", linestyle=":", alpha=0.5)
    ax2.legend(fontsize=8)

    fig.suptitle("Sampling Bandwidth Impact on Bearing Fault Detection (core_bp_env)", fontsize=11, fontweight="bold")
    fig.savefig(FIGURES_DIR / "sampling-rate-bandwidth-impact.png", dpi=160)
    plt.close(fig)


def main() -> None:
    FIGURES_DIR.mkdir(parents=True, exist_ok=True)
    SUMMARY_PATH.parent.mkdir(parents=True, exist_ok=True)

    cwru_results = run_cwru_threshold_study()
    SUMMARY_PATH.write_text(json.dumps(cwru_results, indent=2) + "\n", encoding="utf-8")
    plot_cwru_calibration(cwru_results)
    plot_sample_rate_comparison()
    plot_ims_timeline()

    print(f"Saved summary to {SUMMARY_PATH}")
    print(f"Saved figures to {FIGURES_DIR}")
    for model_name in CLASSICAL_MODELS:
        info = cwru_results[model_name]  # type: ignore[index]
        print(f"=== {model_name} (ROC-AUC={info['ranking']['roc_auc']:.3f}) ===")
        for strat in ("p95", "p99", "mad_3.5", "mad_5.0"):
            m = info[strat]
            print(f"  {strat:8s}: P={m['precision']:.3f} R={m['recall']:.3f} F1={m['f1']:.3f} spec={m['specificity']:.3f}")


if __name__ == "__main__":
    main()
