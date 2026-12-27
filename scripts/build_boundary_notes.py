"""三種異常模型決策邊界的二維示意。 / 2-D decision boundaries of three anomaly models.

用法 / Usage: python scripts/build_boundary_notes.py
兩個特徵與兩群工況皆為合成，只用來呈現模型形狀差異。
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.neighbors import LocalOutlierFactor
from sklearn.svm import OneClassSVM

OUTPUT = Path(__file__).resolve().parents[1] / "frontend/src/boundary-notes.json"
SIZE, LOW, HIGH = 48, -3.0, 9.0
PROBES = [("兩群中間", 3.0, 2.5), ("密集群外緣", 1.2, 1.2), ("稀疏群內偏外", 7.3, 5.0), ("遠處", 0.0, 7.5)]


def sample(rng: np.random.Generator, n: int) -> np.ndarray:
    """低負載：緊密；高負載：鬆散。"""
    return np.vstack([rng.normal((0, 0), 0.4, (n, 2)), rng.normal((6, 5), 1.1, (n, 2))])


def main() -> None:
    rng = np.random.default_rng(11)
    train, calibration, fresh = sample(rng, 150), sample(rng, 150), sample(rng, 1000)
    models = {
        "孤立森林": IsolationForest(n_estimators=200, random_state=0),
        "單類 SVM": OneClassSVM(nu=0.05, gamma="scale"),
        "局部離群因子": LocalOutlierFactor(n_neighbors=20, novelty=True),
    }
    axis = np.linspace(LOW, HIGH, SIZE)
    grid = np.array([(x, y) for y in axis for x in axis])
    results = []
    for name, model in models.items():
        model.fit(train)
        score = lambda points: -model.score_samples(points)
        threshold = float(np.quantile(score(calibration), 0.98))
        probes = score(np.array([(x, y) for _, x, y in PROBES]))
        results.append({
            "name": name,
            # 每列一個字串，1 代表超過門檻。
            "rows": ["".join("1" if v > threshold else "0" for v in row) for row in score(grid).reshape(SIZE, SIZE)],
            "false_rate": round(float(np.mean(score(fresh) > threshold)), 3),
            "probes": [bool(v > threshold) for v in probes],
        })
    payload = {
        "low": LOW,
        "high": HIGH,
        "points": [[round(float(x), 2), round(float(y), 2)] for x, y in train],
        "probes": [{"name": n, "x": x, "y": y} for n, x, y in PROBES],
        "models": results,
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    for r in results:
        print(r["name"], r["false_rate"], r["probes"])


if __name__ == "__main__":
    main()
