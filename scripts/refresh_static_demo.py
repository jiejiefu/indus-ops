"""由可重現 PHM 產物更新 GitHub Pages 靜態快照。 / Refresh the Pages snapshot from PHM artifacts."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd

from indus_ops.ingest_cli import build_windows


ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT_PATH = ROOT / "frontend/src/demo-data.json"
SUMMARY_PATH = ROOT / "artifacts/demo/summary.json"
ANALYSIS_PATH = ROOT / "artifacts/demo/analysis.csv"


def sha256(path: Path) -> str:
    """計算檔案雜湊，讓展示的來源證據可追溯。 / Hash a file for evidence provenance."""
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    summary = json.loads(SUMMARY_PATH.read_text(encoding="utf-8"))
    snapshot = json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8"))
    generated_at = datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")
    incident = snapshot["incidents"][0]
    report = incident["investigation_report"]
    evidence = report["analysis_evidence"]

    fault_indexes = summary["labeled_fault_window_indexes"]
    change_points = summary["change_point_window_indexes"]
    alerts = summary["models"]
    model_names = {
        "isolation_forest": "Isolation Forest",
        "one_class_svm": "One-Class SVM",
        "lof": "LOF",
        "dense_autoencoder": "Dense AE",
    }
    model_recap = "; ".join(
        f"{model_names.get(name, name)} {model['flagged_fault_windows']}/{len(fault_indexes)} fault windows, "
        f"{model['flagged_normal_windows']} normal-window flags, "
        f"P/R/F1 {model['metrics']['precision']:.2f}/{model['metrics']['recall']:.2f}/{model['metrics']['f1']:.2f}"
        for name, model in alerts.items()
    )
    report["generated_at"] = generated_at
    incident["created_at"] = generated_at
    snapshot["generated_at"] = generated_at
    snapshot["notice"] = "此為由本 repo 可重現合成訊號與示意文件生成的靜態快照；不是 API 執行結果或真實設備診斷。"
    incident["summary"] = (
        f"{summary['duration_s']:.0f} 秒合成軸承訊號，含變動轉速、負載與運轉/待機週期。"
        f"標記 {len(fault_indexes)} 個故障視窗；PELT 找到 {len(change_points)} 個候選變點。"
    )
    incident["model_recap"] = model_recap
    # 圖表資料直接取自分析輸出，先核對雜湊避免與摘要不一致。
    if sha256(ANALYSIS_PATH) != summary["analysis_sha256"]:
        raise SystemExit("analysis.csv does not match summary.json; regenerate the demo")
    incident["analysis_run"] = {"windows": [
        {key: {name: round(value, 6) for name, value in window[key].items()} for key in ("features", "anomaly_scores", "thresholds")}
        for window in build_windows(pd.read_csv(ANALYSIS_PATH))
    ]}

    evidence.pop("baseline_sha256", None)
    evidence.update({
        "source_filename": "signal.csv",
        "source_sha256": summary["signal_sha256"],
        "sample_rate_hz": summary["sample_rate_hz"],
        "signal_unit": summary.get("signal_unit", "non-dimensional"),
        "nyquist_hz": summary["nyquist_hz"],
        "sample_count": summary["sample_count"],
        "window_seconds": summary["window_seconds"],
        **({"feature_set": summary["feature_set"]} if "feature_set" in summary else {}),
        **({"feature_names": summary["feature_names"]} if "feature_names" in summary else {}),
        "baseline_filename": "seeded healthy operating cycles",
        "baseline_training_windows": summary["baseline"]["training_windows"],
        "baseline_calibration_windows": summary["baseline"]["calibration_windows"],
        "activity_cycle_s": summary["activity_cycle_s"],
        "standby_fraction": summary["standby_fraction"],
        "algorithm_versions": {
            "change_point": "ruptures.Pelt",
            **{name: "scikit-learn baseline" for name in ("isolation_forest", "one_class_svm", "lof") if name in alerts},
            **({"dense_autoencoder": "PyTorch baseline"} if "dense_autoencoder" in alerts else {}),
        },
    })
    report["signal_findings"] = {
        "change_point_window_indexes": change_points,
        "labeled_fault_window_indexes": fault_indexes,
        "model_alerts": {
            name: {"window_indexes": model["window_indexes"], "thresholds": [model["threshold_p95"]]}
            for name, model in alerts.items()
        },
    }
    report["limitations"] = [
        "這是本 repo 合成器輸出的靜態快照，不是 API 執行結果。",
        "訊號含轉速/負載漂移、運轉/待機切換、背景干擾與弱化的軸承脈衝；模型有漏報，部分模型也有正常視窗誤報。",
        "PELT 變點可能由操作模式切換引起，不能直接視為故障邊界。",
        "合成資料只用來檢視流程與模型差異，不代表實際設備診斷或經驗證的模型效能。",
        "模型告警不等於根因確認，維護處置需要合格工程師審核。",
    ]

    # 文件若更新，快照引用也同步重算雜湊，避免展示過期來源版本。
    # Refresh source hashes so citations cannot silently drift from repository documents.
    document_hashes = {}
    for document in snapshot["documents"]:
        path = ROOT / "data/synthetic/knowledge" / document["source_name"]
        document["source_sha256"] = sha256(path)
        document_hashes[document["id"]] = document["source_sha256"]
    for citation in incident["knowledge_citations"] + report["knowledge_results"]:
        citation["source_sha256"] = document_hashes[citation["document_id"]]

    SNAPSHOT_PATH.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Updated static snapshot from {summary['sample_count']} signal samples and {len(alerts)} model outputs.")


if __name__ == "__main__":
    main()
