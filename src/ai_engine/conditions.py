"""依運轉工況分開建立基線與門檻。 / Per-operating-condition baselines and thresholds."""

from __future__ import annotations

from math import ceil

import numpy as np
from numpy.typing import ArrayLike

from .anomaly import ClassicalModel, classical_anomaly_scores

MIN_BASELINE_WINDOWS = 30


def split_calibration(values: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """前段訓練、後段 30%（至少 10 窗）校準門檻。 / Train on the head, calibrate on the held-out tail."""
    held_out = max(10, ceil(values.shape[0] * 0.3))
    return values[:-held_out], values[-held_out:]


def window_conditions(sample_conditions: np.ndarray, starts: ArrayLike, ends: ArrayLike) -> np.ndarray:
    """視窗工況取窗內最多的標籤。 / Label each window with its most frequent sample condition."""
    result = []
    for start, end in zip(np.asarray(starts, dtype=int), np.asarray(ends, dtype=int)):
        names, counts = np.unique(sample_conditions[start:end], return_counts=True)
        result.append(names[np.argmax(counts)])
    return np.asarray(result, dtype=str)


def score_by_condition(
    baseline: ArrayLike,
    baseline_conditions: ArrayLike,
    values: ArrayLike,
    conditions: ArrayLike,
    model: ClassicalModel,
    quantile: float = 0.95,
) -> tuple[np.ndarray, np.ndarray]:
    """每個工況各自訓練、各自定門檻，回傳逐窗分數與門檻。

    待測窗的工況沒有基線時直接拒絕，不借用其他工況的基線猜測。
    Reject query conditions that have no baseline instead of borrowing another one.
    """
    base = np.asarray(baseline, dtype=np.float64)
    query = np.asarray(values, dtype=np.float64)
    base_labels = np.asarray(baseline_conditions, dtype=str)
    labels = np.asarray(conditions, dtype=str)
    if base_labels.shape != (base.shape[0],) or labels.shape != (query.shape[0],):
        raise ValueError("每個視窗都需要一個工況 / Every window needs exactly one condition")
    scores = np.empty(query.shape[0])
    thresholds = np.empty(query.shape[0])
    for name in np.unique(labels):
        group = base[base_labels == name]
        if group.shape[0] < MIN_BASELINE_WINDOWS:
            raise ValueError(
                f"工況 {name!r} 的正常基線只有 {group.shape[0]} 窗，至少需要 {MIN_BASELINE_WINDOWS} 窗 / "
                f"Condition {name!r} needs at least {MIN_BASELINE_WINDOWS} baseline windows"
            )
        training, calibration = split_calibration(group)
        selected = labels == name
        scores[selected] = classical_anomaly_scores(training, query[selected], model=model)
        thresholds[selected] = np.quantile(classical_anomaly_scores(training, calibration, model=model), quantile)
    return scores, thresholds
