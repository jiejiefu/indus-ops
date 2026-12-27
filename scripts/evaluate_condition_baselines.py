"""比較三種基線策略在多工況合成訊號上的誤報與召回。

Compare baseline strategies on synthetic signals with several operating conditions.
用法 / Usage: PYTHONPATH=src python scripts/evaluate_condition_baselines.py
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from ai_engine.anomaly import CLASSICAL_MODELS, classical_anomaly_scores
from ai_engine.conditions import score_by_condition, split_calibration
from ai_engine.features import FEATURE_SETS, extract_features
from ai_engine.signals import SignalScenario, generate_signal

# 工況：(轉頻 Hz, 振幅倍率)。模擬低、中、高負載。
CONDITIONS = {"low": (20.0, 0.7), "mid": (30.0, 1.0), "high": (45.0, 1.5)}
FAULTS = ("bearing_fault", "looseness", "misalignment")
COLUMNS = list(FEATURE_SETS["core_bp_env"])


def windows(condition: str, fault: str, seconds: float, seed: int) -> tuple[np.ndarray, np.ndarray]:
    """回傳特徵矩陣與逐窗標籤（過半樣本為故障才算故障窗）。"""
    shaft, amplitude = CONDITIONS[condition]
    scenario = SignalScenario(condition=fault, duration_s=seconds, shaft_hz=shaft, amplitude=amplitude, fault_start_s=seconds / 2)
    _, signal, labels = generate_signal(scenario, seed=seed)
    fs = scenario.sample_rate_hz
    return extract_features(signal, fs)[COLUMNS].to_numpy(), labels.reshape(-1, fs).mean(axis=1) > 0.5


def evaluate(runs: int, per_condition_seconds: int = 60) -> dict[str, dict[str, dict[str, float]]]:
    counts: dict[tuple[str, str], np.ndarray] = {}
    for run in range(runs):
        seed = 1000 * run
        base = {name: windows(name, "healthy", per_condition_seconds, seed + i)[0] for i, name in enumerate(CONDITIONS)}
        # 只有中負載的基線，總窗數與混合基線相同，比較才公平。
        mid_only = windows("mid", "healthy", 3 * per_condition_seconds, seed + 10)[0]
        # 混合基線要在每個工況內分別切訓練／校準，否則校準段只剩最後一個工況。
        parts = [split_calibration(values) for values in base.values()]
        mixed = (np.vstack([p[0] for p in parts]), np.vstack([p[1] for p in parts]))
        for offset, (name, fault) in enumerate((n, f) for n in CONDITIONS for f in FAULTS):
            query, truth = windows(name, fault, 60, seed + 100 + offset)
            for model in CLASSICAL_MODELS:
                alerts = {}
                for strategy, (training, calibration) in (("single", split_calibration(mid_only)), ("mixed", mixed)):
                    threshold = np.quantile(classical_anomaly_scores(training, calibration, model=model), 0.95)
                    alerts[strategy] = classical_anomaly_scores(training, query, model=model) > threshold
                scores, thresholds = score_by_condition(
                    np.vstack(list(base.values())), np.repeat(list(base), [len(v) for v in base.values()]),
                    query, np.full(len(query), name), model,
                )
                alerts["per_condition"] = scores > thresholds
                for strategy, flagged in alerts.items():
                    total = counts.setdefault((model, strategy), np.zeros(4))
                    total += [(flagged & ~truth).sum(), (~truth).sum(), (flagged & truth).sum(), truth.sum()]
    result: dict[str, dict[str, dict[str, float]]] = {}
    for (model, strategy), (fp, negatives, tp, positives) in counts.items():
        result.setdefault(model, {})[strategy] = {"false_alarm_rate": round(fp / negatives, 3), "recall": round(tp / positives, 3)}
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=int, default=10)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = {}
    for seconds in (60, 180):
        result[f"{seconds}_windows_per_condition"] = evaluate(args.runs, seconds)
        print(f"每個工況 {seconds} 個基線視窗：")
        for model, strategies in result[f"{seconds}_windows_per_condition"].items():
            for strategy, metrics in strategies.items():
                print(f"  {model:18s} {strategy:14s} 誤報率 {metrics['false_alarm_rate']:.3f}  召回 {metrics['recall']:.3f}")
    if args.output:
        args.output.write_text(json.dumps({"runs": args.runs, "conditions": CONDITIONS, "results": result}, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
