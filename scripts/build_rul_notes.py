"""剩餘壽命預測筆記用的合成實驗。 / Synthetic study behind the RUL engineering note.

用法 / Usage: PYTHONPATH=src python scripts/build_rul_notes.py
健康指標為虛構的退化曲線，只用來比較方法，不代表任何真實設備。
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

OUTPUT = Path(__file__).resolve().parents[1] / "frontend/src/rul-notes.json"
FAIL = 3.0  # 健康指標到達此值視為失效
ONSET_LEVEL = 1.15  # 超過此值才開始外推
POINTS = (0.5, 0.6, 0.7, 0.8, 0.9)


def unit(seed: int) -> np.ndarray:
    """一台設備從健康到失效的健康指標，單位時間一點。"""
    rng = np.random.default_rng(seed)
    onset = rng.uniform(60, 140)
    rate = rng.uniform(0.025, 0.06)
    values, noise, t = [], 0.0, 0
    while True:
        noise = 0.6 * noise + rng.normal(0, 0.035)
        clean = 1 + (0.08 * (np.exp(rate * (t - onset)) - 1) if t > onset else 0)
        values.append(clean + noise)
        if clean >= FAIL:
            return np.array(values)
        t += 1


def smooth(x: np.ndarray, width: int = 9) -> np.ndarray:
    """只用過去資料的移動中位數。"""
    return np.array([np.median(x[max(i - width + 1, 0) : i + 1]) for i in range(len(x))])


def predict(history: np.ndarray, method: str) -> float | None:
    """回傳預估剩餘時間；看不出退化趨勢時回傳 None。"""
    s = smooth(history)
    above = np.flatnonzero(s > ONSET_LEVEL)
    if above.size == 0 or s[-1] <= ONSET_LEVEL:
        return None
    start = max(int(above[0]) - 10, 0) if method == "exponential" else max(len(s) - 30, 0)
    t = np.arange(start, len(s))
    if method == "exponential":
        y = np.log(np.clip(s[start:] - 1, 0.02, None))
        target = np.log(FAIL - 1)
    else:
        y, target = s[start:], FAIL
    if len(t) < 8:
        return None
    slope, intercept = np.polyfit(t, y, 1)
    if slope <= 1e-5:
        return None
    return float(max((target - intercept) / slope - (len(s) - 1), 0))


def main() -> None:
    train = [unit(seed) for seed in range(100, 140)]
    test = [unit(seed) for seed in range(500, 540)]
    mean_life = float(np.mean([len(u) for u in train]))
    rows = []
    for point in POINTS:
        errors: dict[str, list[float]] = {"average": [], "linear": [], "exponential": []}
        for series in test:
            cut = int(len(series) * point)
            truth = len(series) - cut
            errors["average"].append(max(mean_life - cut, 0) - truth)
            for method in ("linear", "exponential"):
                guess = predict(series[:cut], method)
                if guess is not None:
                    errors[method].append(guess - truth)
        row: dict[str, object] = {"point": point}
        for method, values in errors.items():
            v = np.array(values)
            row[method] = {
                "answered": len(values),
                "median_abs_error": round(float(np.median(np.abs(v))), 1) if v.size else None,
                "late_share": round(float(np.mean(v > 0)), 2) if v.size else None,
            }
        rows.append(row)
    example = test[3]
    payload = {
        "units": len(test),
        "train_units": len(train),
        "mean_life": round(mean_life),
        "life_range": [min(map(len, test)), max(map(len, test))],
        "fail": FAIL,
        "example": [round(float(v), 3) for v in example],
        "example_smooth": [round(float(v), 3) for v in smooth(example)],
        "rows": rows,
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in payload.items() if not k.startswith("example")}, indent=1))


if __name__ == "__main__":
    main()
