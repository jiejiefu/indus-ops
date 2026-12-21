"""使用 ruptures 的選用變點偵測介面。 / Optional change-point detection with ruptures."""

from __future__ import annotations

import numpy as np
from numpy.typing import ArrayLike


def detect_change_points(values: ArrayLike, model: str = "rbf", penalty: float = 8.0, min_size: int = 2) -> list[int]:
    """回傳分段結尾索引，不包含訊號最後一點。

    Return segment end indices, excluding the final signal end index.
    """
    try:
        import ruptures as rpt
    except ImportError as exc:  # pragma: no cover - dependency is optional for library consumers
        raise RuntimeError("install ruptures to use change-point detection") from exc
    x = np.asarray(values, dtype=np.float64)
    if x.ndim == 1:
        x = x.reshape(-1, 1)
    if x.ndim != 2 or x.shape[0] < 2 * min_size or not np.isfinite(x).all():
        raise ValueError("values must be finite 1-D or 2-D data with enough samples")
    if penalty <= 0 or min_size <= 0:
        raise ValueError("penalty and min_size must be positive")
    endpoints = rpt.Pelt(model=model, min_size=min_size).fit(x).predict(pen=penalty)
    return [int(index) for index in endpoints[:-1]]
