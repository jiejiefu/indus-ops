"""用合成訊號實際跑上傳分析流程，產生靜態展示的多情境事件。

Run the real upload pipeline on synthetic signals to build static showcase incidents.
Usage: PYTHONPATH=src python scripts/build_demo_cases.py
"""

from __future__ import annotations

import json
import tempfile
from pathlib import Path

from ai_engine.signals import SignalScenario, generate_signal
from indus_ops.api import seed_demo_knowledge
from indus_ops.database import Database
from indus_ops.schemas import CsvAnalysisRequest
from indus_ops.upload import analyze_upload

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "frontend/src/demo-sim.json"
# (機況, 設備代號, 設備類型, 中文名稱, 知識檢索查詢, seed)
CASES = [
    ("imbalance", "SIM-FAN-01", "ffu_blower", "風扇轉子不平衡", "風扇 轉子 不平衡 振動", 21),
    ("misalignment", "SIM-PUMP-02", "chiller_pump", "幫浦軸心不對中", "幫浦 聯軸器 不對中 對心 振動", 22),
    ("looseness", "SIM-BLOWER-03", "ffu_blower", "鼓風機結構鬆動", "鬆動 基座 螺栓 衝擊 振動", 23),
    ("rubbing", "SIM-TMP-04", "turbo_molecular_pump", "真空幫浦轉子摩擦", "轉子 摩擦 碰磨 真空幫浦 振動", 24),
    ("speed_ramp", "SIM-CHILLER-05", "facility_chiller", "冰水機轉速爬升", "冰水機 轉速 變化 負載 振動", 25),
    ("healthy", "SIM-CDA-06", "facility_cda", "空壓機健康對照", "空壓機 定期檢查 振動 基線", 26),
]


def csv_text(condition: str, seed: int, duration: float) -> str:
    scenario = SignalScenario(condition=condition, duration_s=duration, fault_start_s=duration if condition == "healthy" else duration * 0.55, activity_cycle_s=18.0)
    time_s, signal, _ = generate_signal(scenario, seed=seed)
    return "time_s,signal\n" + "".join(f"{t:.6f},{value:.8f}\n" for t, value in zip(time_s, signal))


def main() -> None:
    incidents = []
    with tempfile.TemporaryDirectory() as directory:
        database = Database(Path(directory) / "demo.db")
        database.initialize()
        seed_demo_knowledge(database)
        for condition, equipment_id, equipment_type, name, query, seed in CASES:
            created = analyze_upload(database, CsvAnalysisRequest(
                equipment_id=equipment_id, equipment_type=equipment_type, filename=f"{condition}.csv", content=csv_text(condition, seed, 30.0),
                baseline_filename="healthy-baseline.csv", baseline_content=csv_text("healthy", seed + 100, 180.0),
                sample_rate_hz=2000, signal_unit="non-dimensional", query=query,
            ))
            incident = database.get_incident(created["incident_id"])
            incident.pop("reviews")
            windows = incident["analysis_run"]["windows"]
            alerted = sum(any(window["alerts"].values()) for window in windows)
            incident.update({
                "id": f"demo-sim-{condition}",
                "title": f"{equipment_id} {name}（合成情境）",
                "summary": f"合成 {condition} 訊號實際執行分析流程：{len(windows)} 個視窗中有 {alerted} 個被至少一個模型告警。根因未確認。",
                "created_by": "synthetic-pipeline",
            })
            incident["analysis_run"] = {"windows": [
                {key: {n: round(v, 6) for n, v in window[key].items()} for key in ("features", "anomaly_scores", "thresholds")}
                for window in windows
            ]}
            incidents.append(incident)
            print(condition, alerted, "/", len(windows), {m: len(a["window_indexes"]) for m, a in incident["investigation_report"]["signal_findings"]["model_alerts"].items()},
                  [c["source_name"] for c in incident["knowledge_citations"]][:3])
    OUTPUT.write_text(json.dumps(incidents, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
