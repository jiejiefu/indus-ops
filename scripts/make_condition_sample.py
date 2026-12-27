"""產生含三種工況的示範 CSV，用來試用依工況分基線。

Write demo CSVs with three operating conditions for per-condition baselines.
用法 / Usage: PYTHONPATH=src python scripts/make_condition_sample.py --out-dir /tmp/samples
"""

from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd

from ai_engine.signals import SignalScenario, generate_signal

CONDITIONS = {"low": (20.0, 0.7), "mid": (30.0, 1.0), "high": (45.0, 1.5)}


def build(seconds: int, faulty: str | None, seed: int) -> pd.DataFrame:
    """依序串接各工況；faulty 指定的工況後半段帶軸承衝擊故障。"""
    parts = []
    for offset, (name, (shaft, amplitude)) in enumerate(CONDITIONS.items()):
        scenario = SignalScenario(
            condition="bearing_fault" if name == faulty else "healthy",
            duration_s=seconds, shaft_hz=shaft, amplitude=amplitude, fault_start_s=seconds / 2,
        )
        _, signal, _ = generate_signal(scenario, seed=seed + offset)
        parts.append(pd.DataFrame({"signal": signal, "condition": name}))
    return pd.concat(parts, ignore_index=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out-dir", type=Path, default=Path("artifacts/condition-sample"))
    args = parser.parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)
    build(40, None, 1).to_csv(args.out_dir / "baseline.csv", index=False, float_format="%.6f")
    build(20, "mid", 101).to_csv(args.out_dir / "signal.csv", index=False, float_format="%.6f")
    print(f"已寫出 {args.out_dir / 'baseline.csv'} 與 {args.out_dir / 'signal.csv'}")


if __name__ == "__main__":
    main()
