"""分辨瞬時異常、工況改變、感測漂移與機械劣化的規則式初判。

Rule-based triage separating transients, operating changes, sensor drift and
mechanical change. It reports a suspected type with evidence, never a root cause.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

import numpy as np
import pandas as pd
from numpy.typing import ArrayLike
from scipy.stats import spearmanr, wasserstein_distance

from .features import extract_features

# 依物理意義分組。high_band_ratio 不受增益影響：感測器增益會讓各頻帶等比例放大，
# 機械問題通常只改變某個頻段。
GROUPS: dict[str, tuple[tuple[str, ...], int]] = {
    # 名稱: (特徵, 方向)。0 表示雙向，+1 只看上升，-1 只看下降。
    "bias": (("mean",), 0),
    "frequency": (("dominant_frequency_hz",), 0),
    "high_up": (("high_band_ratio",), 1),
    "impulsive": (("crest_factor", "kurtosis", "bp_envelope_kurtosis"), 1),
    "high_down": (("high_band_ratio",), -1),
    "amplitude": (("rms", "envelope_rms", "bp_envelope_rms"), 0),
}
FEATURES = tuple(dict.fromkeys(name for names, _ in GROUPS.values() for name in names))
TYPES = ("stable", "transient", "condition_change", "sensor_bias", "high_frequency_change", "low_frequency_change", "proportional_scaling")


def feature_table(signal: ArrayLike, sample_rate_hz: float) -> pd.DataFrame:
    """既有特徵加上平均值（直流偏壓）與高頻佔比。 / Standard features plus mean and high-band ratio."""
    x = np.asarray(signal, dtype=np.float64)
    table = extract_features(x, sample_rate_hz)
    table["mean"] = [float(np.mean(x[int(a) : int(b)])) for a, b in zip(table["start_sample"], table["end_sample"])]
    table["high_band_ratio"] = table["bp_envelope_rms"] / table["rms"].clip(lower=1e-12)
    return table


@dataclass(frozen=True)
class Reference:
    """健康基線的穩健中心與尺度。 / Robust centre and scale of the healthy baseline."""

    center: pd.Series
    scale: pd.Series
    values: pd.DataFrame

    @classmethod
    def fit(cls, baseline: pd.DataFrame) -> Reference:
        values = baseline[list(FEATURES)]
        center = values.median()
        mad = (values - center).abs().median() * 1.4826
        # 主頻在健康時幾乎不變，設下限避免除以零造成極端分數。
        floor = (center.abs() * 0.02).clip(lower=1e-3)
        floor["mean"] = max(float(baseline["rms"].median()) * 0.05, 1e-6)
        return cls(center, mad.clip(lower=floor), values)

    def z(self, table: pd.DataFrame) -> pd.DataFrame:
        return (table[list(FEATURES)] - self.center) / self.scale


def statistics(reference: Reference, current: pd.DataFrame) -> dict[str, float]:
    """計算判斷用的統計量。 / Compute the evidence statistics used by the rules."""
    z = reference.z(current)
    # 單窗分數：偏離最大的三個特徵平均。
    score = np.sort(z.abs().to_numpy(), axis=1)[:, -3:].mean(axis=1)
    # 整段與後三分之一各看一次中位數偏移：持續性改變才會拉動中位數，後段檢查抓較晚開始的改變。
    result: dict[str, float] = {}
    for prefix, part in (("", z), ("tail_", z.iloc[len(z) * 2 // 3 :])):
        median = part.median()
        for name, (columns, direction) in GROUPS.items():
            shift = median[list(columns)]
            shift = shift.abs() if direction == 0 else shift * direction
            result[prefix + name] = float(max(shift.max(), 0.0))
    result["peak_score"] = float(np.quantile(score, 0.98))
    result["trend"] = float(np.nan_to_num(spearmanr(np.arange(len(score)), score).statistic))
    result["distance"] = float(np.mean([
        wasserstein_distance(reference.values[name], current[name]) / reference.scale[name] for name in FEATURES
    ]))
    return result


def window_scores(reference: Reference, current: pd.DataFrame) -> np.ndarray:
    return np.sort(reference.z(current).abs().to_numpy(), axis=1)[:, -3:].mean(axis=1)


def calibrate(healthy_statistics: Iterable[dict[str, float]], margin: float = 1.2) -> dict[str, float]:
    """門檻只由健康資料決定：健康樣本的 P99 再乘安全係數。不使用任何故障資料。

    Thresholds come from healthy runs only (P99 times a margin), never from faults.
    """
    frame = pd.DataFrame(list(healthy_statistics))
    return {name: float(frame[name].quantile(0.99) * margin) for name in frame.columns if name != "trend"}


def classify(stats: dict[str, float], limits: dict[str, float]) -> str:
    """依序套用規則；順序代表「先排除外在原因，再懷疑機械」。"""
    moved = {name for name in GROUPS if stats[name] > limits[name] or stats[f"tail_{name}"] > limits[f"tail_{name}"]}
    if "frequency" in moved:
        return "condition_change"
    if "bias" in moved:
        return "sensor_bias"
    if "high_up" in moved or "impulsive" in moved:
        return "high_frequency_change"
    if "amplitude" in moved:
        # 振幅變了：高頻佔比下降代表只有低頻長大；不變代表各頻帶等比例縮放。
        return "low_frequency_change" if "high_down" in moved else "proportional_scaling"
    if stats["peak_score"] > limits["peak_score"]:
        return "transient"
    return "stable"


# 轉頻倍數：次諧波常見於鬆動或摩擦，一倍頻常見於不平衡，二倍頻常見於不對中。
ORDERS = {"half_order_change": 0.5, "second_order_change": 2.0, "first_order_change": 1.0}


def order_table(signal: ArrayLike, sample_rate_hz: float, shaft_hz: float, window_seconds: float = 1.0) -> pd.DataFrame:
    """每個視窗在各轉頻倍數附近的振幅。 / Per-window amplitude near each shaft order."""
    x = np.asarray(signal, dtype=np.float64)
    size = int(round(sample_rate_hz * window_seconds))
    frequencies = np.fft.rfftfreq(size, 1 / sample_rate_hz)
    rows = []
    for start in range(0, x.size - size + 1, size):
        chunk = x[start : start + size]
        spectrum = np.abs(np.fft.rfft((chunk - chunk.mean()) * np.hanning(size))) * 4 / size
        rows.append({
            name: float(spectrum[np.abs(frequencies - order * shaft_hz) <= max(order * shaft_hz * 0.06, 1.0)].max(initial=0.0))
            for name, order in ORDERS.items()
        })
    return pd.DataFrame(rows)


def _order_shift(reference: pd.DataFrame, current: pd.DataFrame) -> dict[str, float]:
    """整段與後三分之一的中位數上升量（以基線離散程度為單位），取較大者。"""
    center = reference.median()
    scale = ((reference - center).abs().median() * 1.4826).clip(lower=(center * 0.1).clip(lower=1e-6))
    z = (current - center) / scale
    tail = z.iloc[len(z) * 2 // 3 :]
    return {name: float(max(z[name].median(), tail[name].median(), 0.0)) for name in ORDERS}


def incident_triage(signal: ArrayLike, baseline: ArrayLike, sample_rate_hz: float) -> dict[str, object] | None:
    """由原始波形完成初判；轉頻取基線主頻中位數。 / Triage from raw waveforms."""
    base, current = feature_table(baseline, sample_rate_hz), feature_table(signal, sample_rate_hz)
    shaft = float(base["dominant_frequency_hz"].median())
    return triage(base, current, order_table(baseline, sample_rate_hz, shaft), order_table(signal, sample_rate_hz, shaft))


def triage(
    baseline: pd.DataFrame,
    current: pd.DataFrame,
    baseline_orders: pd.DataFrame | None = None,
    current_orders: pd.DataFrame | None = None,
    step: int = 3,
) -> dict[str, object] | None:
    """事件流程用：門檻由使用者自己的基線分段算出。資料不足時回傳 None。

    Incident-pipeline triage with limits calibrated on blocks of the user's own
    baseline, each block held out from the reference it is compared with.
    """
    length = len(current)
    if length < 20 or len(baseline) < length * 3:
        return None
    use_orders = baseline_orders is not None and current_orders is not None
    healthy, healthy_orders = [], []
    for start in range(0, len(baseline) - length + 1, step):
        rest = pd.concat([baseline.iloc[:start], baseline.iloc[start + length :]])
        healthy.append(statistics(Reference.fit(rest), baseline.iloc[start : start + length]))
        if use_orders:
            rest_orders = pd.concat([baseline_orders.iloc[:start], baseline_orders.iloc[start + length :]])
            healthy_orders.append(_order_shift(rest_orders, baseline_orders.iloc[start : start + length]))
    verdict = classify(statistics(Reference.fit(baseline), current), calibrate(healthy))
    # 工況改變時轉頻已移動，倍頻比較不再成立。
    if use_orders and verdict != "condition_change":
        limits = calibrate(healthy_orders)
        shifts = _order_shift(baseline_orders, current_orders)
        # 超過門檻倍數最多的倍頻；優先於偏移與振幅判斷。
        ratios = {name: shifts[name] / max(limits[name], 0.5) for name in ORDERS}
        strongest = max(ratios, key=ratios.get)
        if ratios[strongest] > 1:
            verdict = strongest
    return {"suspected_type": verdict, "calibration_blocks": len(healthy), "method": "baseline_block_rules_v2"}
