"""事件流程漂移初判的合成評估：30 秒訊號、180 秒基線。

Evaluate the incident-pipeline triage on synthetic signals.
用法 / Usage: PYTHONPATH=src python scripts/evaluate_incident_triage.py
"""

from __future__ import annotations

from ai_engine.drift import feature_table, triage
from ai_engine.signals import SignalScenario, generate_signal

CONDITIONS = ("healthy", "imbalance", "bearing_fault", "misalignment", "looseness", "rubbing", "speed_ramp")
RUNS = 30


def signal(condition: str, seconds: float, seed: int):
    scenario = SignalScenario(condition=condition, duration_s=seconds, fault_start_s=seconds if condition == "healthy" else seconds * 0.55, activity_cycle_s=18.0)
    return generate_signal(scenario, seed=seed)[1]


def main() -> None:
    for condition in CONDITIONS:
        counts: dict[str, int] = {}
        for seed in range(RUNS):
            result = triage(feature_table(signal("healthy", 180, 7000 + seed), 2000), feature_table(signal(condition, 30, 8000 + seed), 2000))
            kind = str(result["suspected_type"])
            counts[kind] = counts.get(kind, 0) + 1
        print(condition, counts)


if __name__ == "__main__":
    main()
