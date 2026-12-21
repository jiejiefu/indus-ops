"""振動訊號的視窗時域與頻域特徵。 / Windowed time and frequency features for vibration."""

from __future__ import annotations

import numpy as np
import pandas as pd
from numpy.typing import ArrayLike
from scipy.signal import welch


def extract_features(signal: ArrayLike, sample_rate_hz: float, window_s: float = 1.0) -> pd.DataFrame:
    """計算 RMS、峰值、波峰因數、主頻與頻帶能量。

    Calculate RMS, peak, crest factor, dominant frequency, and band power.
    """
    x = np.asarray(signal, dtype=np.float64)
    if x.ndim != 1 or x.size == 0 or not np.isfinite(x).all():
        raise ValueError("signal must be a non-empty, finite 1-D array")
    if sample_rate_hz <= 0 or window_s <= 0:
        raise ValueError("sample_rate_hz and window_s must be positive")
    size = max(8, int(round(sample_rate_hz * window_s)))
    rows = []
    for start in range(0, x.size, size):
        chunk = x[start : min(start + size, x.size)]
        if chunk.size < 8:
            continue
        rms = float(np.sqrt(np.mean(chunk**2)))
        peak = float(np.max(np.abs(chunk)))
        freqs, psd = welch(chunk, fs=sample_rate_hz, nperseg=min(chunk.size, 1024))
        dominant = float(freqs[1 + np.argmax(psd[1:])]) if freqs.size > 1 else 0.0
        band_power = [float(np.trapezoid(psd[(freqs >= lo) & (freqs < hi)], freqs[(freqs >= lo) & (freqs < hi)])) if np.count_nonzero((freqs >= lo) & (freqs < hi)) > 1 else 0.0 for lo, hi in ((0, 100), (100, 500), (500, sample_rate_hz / 2 + 1))]
        rows.append({
            "start_sample": start,
            "end_sample": start + chunk.size,
            "start_s": start / sample_rate_hz,
            "end_s": (start + chunk.size) / sample_rate_hz,
            "rms": rms,
            "peak": peak,
            "crest_factor": peak / max(rms, np.finfo(float).eps),
            "dominant_frequency_hz": dominant,
            "power_0_100_hz": band_power[0],
            "power_100_500_hz": band_power[1],
            "power_500_nyquist_hz": band_power[2],
        })
    return pd.DataFrame(rows)
