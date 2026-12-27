"""機台匹配與保養前後比較筆記用的合成實驗。 / Synthetic study behind the chamber drift note.

用法 / Usage: python scripts/build_fab_drift_notes.py
數值為虛構的製程量測（目標 100），不代表任何真實機台或製程。
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from scipy import stats

OUTPUT = Path(__file__).resolve().parents[1] / "frontend/src/fab-drift-notes.json"
MARGIN = 0.5  # 工程上可接受的平均差（虛構）
TARGET, SIGMA = 100.0, 0.6


def equivalence(a: np.ndarray, b: np.ndarray) -> dict[str, float | bool]:
    """Welch t 檢定與以 90% 信賴區間做的等效性判斷（TOST）。"""
    va, vb = a.var(ddof=1) / len(a), b.var(ddof=1) / len(b)
    diff = float(b.mean() - a.mean())
    se = float(np.sqrt(va + vb))
    dof = (va + vb) ** 2 / (va**2 / (len(a) - 1) + vb**2 / (len(b) - 1))
    half = float(stats.t.ppf(0.95, dof)) * se
    return {
        "diff": round(diff, 3),
        "low": round(diff - half, 3),
        "high": round(diff + half, 3),
        "p": float(f"{stats.ttest_ind(a, b, equal_var=False).pvalue:.3g}"),
        "equivalent": bool(diff - half > -MARGIN and diff + half < MARGIN),
        "std_ratio": round(float(b.std(ddof=1) / a.std(ddof=1)), 2),
    }


def main() -> None:
    rng = np.random.default_rng(7)

    def draw(mean: float, n: int, sigma: float = SIGMA) -> np.ndarray:
        return rng.normal(mean, sigma, n)

    cases = [
        ("少量資料、差很多", draw(TARGET, 8), draw(TARGET + 0.8, 8)),
        ("大量資料、差很小", draw(TARGET, 2000), draw(TARGET + 0.12, 2000)),
        ("少量資料、同一分布", draw(TARGET, 6), draw(TARGET, 6)),
        ("平均一樣、變異較大", draw(TARGET, 200), draw(TARGET, 200, SIGMA * 2)),
    ]
    matching = [{"name": name, "n": len(a), **equivalence(a, b)} for name, a, b in cases]

    # 緩慢漂移後做保養：EWMA 管制圖，中心與標準差取自前 40 批。
    lots = np.arange(160)
    mean = TARGET + np.where(lots < 50, 0, np.minimum(lots - 50, 60) * 0.02)
    mean[110:] = TARGET - 0.45  # 保養後水準改變
    values = mean + rng.normal(0, SIGMA, lots.size)
    center, sigma = float(values[:40].mean()), float(values[:40].std(ddof=1))
    lam = 0.2
    ewma, z = [], center
    for v in values:
        z = lam * v + (1 - lam) * z
        ewma.append(z)
    limit = 3 * sigma * np.sqrt(lam / (2 - lam))
    out = np.abs(np.array(ewma) - center) > limit
    first = lambda mask: int(np.flatnonzero(mask)[0]) if mask.any() else None
    shewhart = np.abs(values - center) > 3 * sigma

    # 兩台完全相同、各 6 批時，平均差單靠運氣超過界限的比例。
    pairs = rng.normal(TARGET, SIGMA, (20000, 2, 6)).mean(axis=2)
    chance = float(np.mean(np.abs(pairs[:, 1] - pairs[:, 0]) > MARGIN))

    payload = {
        "small_sample_chance": round(chance, 3),
        "margin": MARGIN,
        "matching": matching,
        "values": [round(float(v), 3) for v in values],
        "ewma": [round(float(v), 3) for v in ewma],
        "upper": round(center + float(limit), 3),
        "lower": round(center - float(limit), 3),
        "drift_start": 50,
        "pm": 110,
        "first_ewma": first(out & (lots >= 50)),
        "first_shewhart": first(shewhart & (lots >= 50)),
        "false_before": int(out[40:50].sum()),
        "after_pm": equivalence(values[:40], values[110:]),
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print({k: v for k, v in payload.items() if k not in ("values", "ewma")})


if __name__ == "__main__":
    main()
