"""異常與漂移初判的合成實驗；輸出網頁報告用的 JSON。

Synthetic study of anomaly-versus-drift triage; writes the JSON behind the web report.
用法 / Usage: PYTHONPATH=src python scripts/evaluate_drift_triage.py
河流偵測器 ADWIN 需要 `pip install river`。
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from river.drift import ADWIN

from ai_engine.drift import GROUPS, TYPES, Reference, calibrate, classify, feature_table, statistics, window_scores
from ai_engine.signals import SignalScenario, generate_signal

FS = 2000
SECONDS = 60
# 情境：(名稱, 說明, 依物理應得的類型)
SCENARIOS = {
    "healthy": ("健康運轉", "stable"),
    "shock": ("偶發撞擊", "transient"),
    "speed": ("轉速調高 20%", "condition_change"),
    "bias": ("感測器零點漂移", "sensor_bias"),
    "gain": ("感測器增益漂移", "proportional_scaling"),
    "imbalance": ("不平衡逐漸加大", "low_frequency_change"),
    "bearing": ("軸承衝擊故障", "high_frequency_change"),
}


def signal_for(name: str, seed: int) -> np.ndarray:
    def run(condition: str = "healthy", seconds: float = SECONDS, shaft: float = 30.0, start: float = 20.0) -> np.ndarray:
        return generate_signal(SignalScenario(condition=condition, duration_s=seconds, shaft_hz=shaft, fault_start_s=start), seed=seed)[1]

    ramp = np.clip((np.arange(SECONDS * FS) / FS - 10) / 40, 0, 1)
    if name == "bearing":
        return run("bearing_fault")
    if name == "imbalance":
        return run("imbalance")
    if name == "speed":
        return np.concatenate([run(seconds=20), run(seconds=40, shaft=36.0)])
    x = run()
    if name == "gain":
        return x * (1 + 0.6 * ramp)
    if name == "bias":
        return x + 0.15 * ramp
    if name == "shock":
        rng = np.random.default_rng(seed)
        for second in rng.choice(SECONDS, 2, replace=False):
            start = int(second) * FS + FS // 3
            t = np.arange(FS // 10) / FS
            x[start : start + t.size] += 1.2 * np.exp(-t / 0.02) * np.sin(2 * np.pi * 420 * t)
    return x


def one_run(name: str, seed: int):
    baseline = generate_signal(SignalScenario(duration_s=120), seed=seed + 50_000)[1]
    reference = Reference.fit(feature_table(baseline, FS))
    current = feature_table(signal_for(name, seed), FS)
    return reference, feature_table(baseline, FS), current


def adwin_fires(values: np.ndarray) -> bool:
    detector = ADWIN(delta=0.002, clock=1, min_window_length=5, grace_period=10)
    fired = False
    for value in values:
        detector.update(float(value))
        fired = fired or detector.drift_detected
    return fired


def evaluate(calibration_runs: int, test_runs: int) -> dict:
    healthy = []
    for seed in range(calibration_runs):
        reference, _, current = one_run("healthy", seed)
        healthy.append(statistics(reference, current))
    limits = calibrate(healthy)

    scenarios = []
    for name, (label, expected) in SCENARIOS.items():
        counts = dict.fromkeys(TYPES, 0)
        fired = 0
        example = None
        for index in range(test_runs):
            # 評估種子與校準種子完全分開。
            reference, baseline, current = one_run(name, 3000 + index)
            stats = statistics(reference, current)
            verdict = classify(stats, limits)
            counts[verdict] += 1
            fired += adwin_fires(np.concatenate([window_scores(reference, baseline.tail(60)), window_scores(reference, current)]))
            if index == 0:
                example = {
                    "score": [round(float(v), 2) for v in window_scores(reference, current)],
                    "rms": [round(float(v), 4) for v in current["rms"]],
                    "kurtosis": [round(float(v), 3) for v in current["bp_envelope_kurtosis"]],
                    "mean": [round(float(v), 4) for v in current["mean"]],
                    "ratio": [round(float(v), 4) for v in current["high_band_ratio"]],
                    "statistics": {key: round(stats[key], 2) for key in (*GROUPS, "peak_score", "trend", "distance")},
                }
        scenarios.append({
            "id": name, "label": label, "expected": expected, "counts": counts,
            "accuracy": round(counts[expected] / test_runs, 3), "adwin_rate": round(fired / test_runs, 3), "example": example,
        })
    return {
        "calibration_runs": calibration_runs, "test_runs": test_runs, "seconds": SECONDS,
        "limits": {key: round(limits[key], 2) for key in (*GROUPS, "peak_score")},
        "scenarios": scenarios,
        # 第一版規則（只看振幅與波形形狀）在另一批種子上的結果，保留作為對照。
        "first_attempt": {"healthy": 1.0, "shock": 0.983, "speed": 1.0, "bias": 1.0, "gain": 0.9, "imbalance": 0.0, "bearing": 0.133},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--calibration-runs", type=int, default=50)
    parser.add_argument("--test-runs", type=int, default=50)
    parser.add_argument("--output", type=Path, default=Path("frontend/src/drift-report.json"))
    args = parser.parse_args()
    report = evaluate(args.calibration_runs, args.test_runs)
    for scenario in report["scenarios"]:
        print(f"{scenario['label']:12s} 正確 {scenario['accuracy']:.2f}  ADWIN {scenario['adwin_rate']:.2f}  {scenario['counts']}")
    print(report["limits"])
    args.output.write_text(json.dumps(report, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
