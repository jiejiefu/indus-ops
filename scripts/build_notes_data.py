"""產生「分析筆記」網頁用的圖表資料（全部由合成訊號實際計算）。

Build the chart data behind the engineering notes page from synthetic signals.
用法 / Usage: PYTHONPATH=src python scripts/build_notes_data.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from scipy.signal import butter, hilbert, sosfiltfilt, welch

from ai_engine.anomaly import classical_anomaly_scores
from ai_engine.conditions import score_by_condition, split_calibration
from ai_engine.features import FEATURE_SETS, extract_features
from ai_engine.signals import SignalScenario, generate_signal

FS = 2000
COLUMNS = list(FEATURE_SETS["core_bp_env"])
OUTPUT = Path("frontend/src/notes-data.json")
CONDITIONS = {"healthy": "健康", "imbalance": "不平衡", "misalignment": "不對中", "looseness": "鬆動", "bearing_fault": "軸承故障"}
LOADS = {"low": (20.0, 0.7), "mid": (30.0, 1.0), "high": (45.0, 1.5)}


def rounded(values, digits: int = 4) -> list[float]:
    return [round(float(v), digits) for v in values]


def make(condition: str = "healthy", seconds: float = 20, seed: int = 7, shaft: float = 30.0, amplitude: float = 1.0, start: float = 0.0, noise: float = 0.08) -> np.ndarray:
    scenario = SignalScenario(noise_std=noise, condition=condition, duration_s=seconds, shaft_hz=shaft, amplitude=amplitude, fault_start_s=start)
    return generate_signal(scenario, seed=seed)[1]


def features(signal: np.ndarray) -> np.ndarray:
    return extract_features(signal, FS)[COLUMNS].to_numpy()


def peak_pool(frequency: np.ndarray, power: np.ndarray, limit: float, points: int) -> tuple[list[float], list[float]]:
    """縮減頻譜點數時保留峰值。 / Downsample a spectrum while keeping peaks."""
    keep = frequency <= limit
    chunks_f = np.array_split(frequency[keep], points)
    chunks_p = np.array_split(power[keep], points)
    return rounded([c[np.argmax(p)] for c, p in zip(chunks_f, chunks_p)], 1), rounded([np.sqrt(p.max()) for p in chunks_p], 5)


def signal_gallery() -> list[dict]:
    gallery = []
    band = butter(4, [300, 900], btype="bandpass", fs=FS, output="sos")
    for key, label in CONDITIONS.items():
        # 圖鑑是教學用途，把量測雜訊調低才看得出各故障的特徵。
        x = make(key, noise=0.01)
        tail = x[FS * 8 :]
        spectrum = peak_pool(*welch(tail, fs=FS, nperseg=4096), 1000, 250)
        envelope = np.abs(hilbert(sosfiltfilt(band, tail)))
        envelope_spectrum = peak_pool(*welch(envelope - envelope.mean(), fs=FS, nperseg=4096), 300, 200)
        table = extract_features(tail, FS)
        gallery.append({
            "id": key, "label": label,
            "waveform": rounded(x[FS * 10 : FS * 10 + 600]),
            "spectrum": {"hz": spectrum[0], "value": spectrum[1]},
            "envelope": {"hz": envelope_spectrum[0], "value": envelope_spectrum[1]},
            "features": {name: round(float(table[name].mean()), 3) for name in ("rms", "crest_factor", "kurtosis", "bp_envelope_rms")},
        })
    return gallery


def threshold_study(seeds: range) -> dict:
    """用許多組獨立資料看分數分布與門檻分位數的取捨。"""
    healthy, faulty = [], {"bearing_fault": [], "misalignment": []}
    thresholds: dict[float, list[tuple[np.ndarray, dict]]] = {q: [] for q in (0.9, 0.95, 0.975, 0.99, 1.0)}
    for seed in seeds:
        training, calibration = split_calibration(features(make(seconds=120, seed=seed + 500)))
        query = {"healthy": features(make(seconds=60, seed=seed))}
        query.update({name: features(make(name, seconds=60, seed=seed + 100)) for name in faulty})
        calibration_scores = classical_anomaly_scores(training, calibration, model="lof")
        scores = {name: classical_anomaly_scores(training, values, model="lof") for name, values in query.items()}
        healthy.extend(scores["healthy"])
        for name in faulty:
            faulty[name].extend(scores[name])
        for q, rows in thresholds.items():
            limit = np.quantile(calibration_scores, q)
            rows.append({name: float(np.mean(values > limit)) for name, values in scores.items()})
    edges = np.linspace(0.9, 2.4, 46)

    def density(values: list[float]) -> list[float]:
        return rounded(np.histogram(np.clip(values, edges[0], edges[-1]), edges)[0] / len(values))

    return {
        "bins": rounded((edges[:-1] + edges[1:]) / 2, 2),
        "healthy": density(healthy),
        "bearing_fault": density(faulty["bearing_fault"]),
        "misalignment": density(faulty["misalignment"]),
        "quantiles": [
            {"q": q, **{name: round(float(np.mean([row[name] for row in rows])), 3) for name in ("healthy", "bearing_fault", "misalignment")}}
            for q, rows in thresholds.items()
        ],
    }


def baseline_example() -> dict:
    """同一段訊號在三種基線做法下的分數與門檻。"""
    base = {name: features(make(seconds=120, seed=11 + i, shaft=s, amplitude=a)) for i, (name, (s, a)) in enumerate(LOADS.items())}
    query = np.vstack([
        features(make("bearing_fault" if name == "mid" else "healthy", seconds=40, seed=200 + i, shaft=s, amplitude=a, start=20))
        for i, (name, (s, a)) in enumerate(LOADS.items())
    ])
    labels = np.repeat(list(LOADS), 40)
    mid_training, mid_calibration = split_calibration(features(make(seconds=360, seed=12)))
    parts = [split_calibration(values) for values in base.values()]
    mixed = (np.vstack([p[0] for p in parts]), np.vstack([p[1] for p in parts]))
    result = {}
    for key, (training, calibration) in (("single", (mid_training, mid_calibration)), ("mixed", mixed)):
        threshold = np.quantile(classical_anomaly_scores(training, calibration, model="lof"), 0.95)
        result[key] = {"score": rounded(classical_anomaly_scores(training, query, model="lof"), 3), "threshold": rounded([threshold] * len(query), 3)}
    scores, limits = score_by_condition(np.vstack(list(base.values())), np.repeat(list(base), 120), query, labels, "lof")
    result["per_condition"] = {"score": rounded(scores, 3), "threshold": rounded(limits, 3)}
    result["rms"] = rounded(query[:, COLUMNS.index("rms")])
    return result


def main() -> None:
    summary = json.loads(Path("artifacts/model-evaluation/condition-baseline-summary.json").read_text(encoding="utf-8"))
    data = {
        "gallery": signal_gallery(),
        "threshold": threshold_study(range(30)),
        "baseline": baseline_example(),
        "baseline_summary": summary["results"],
    }
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(OUTPUT, OUTPUT.stat().st_size)
    for item in data["gallery"]:
        print(item["id"], item["features"])
    for row in data["threshold"]["quantiles"]:
        print(row)
    for key in ("single", "mixed", "per_condition"):
        v = data["baseline"][key]
        flags = [s > t for s, t in zip(v["score"], v["threshold"])]
        print(key, [sum(flags[i : i + 20]) for i in range(0, 120, 20)])


if __name__ == "__main__":
    main()
