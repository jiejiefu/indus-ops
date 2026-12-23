"""振動訊號的視窗時域與頻域特徵。 / Windowed time and frequency features for vibration."""

from __future__ import annotations

import numpy as np
import pandas as pd
from numpy.typing import ArrayLike
from scipy.signal import butter, hilbert, sosfiltfilt, welch

# 核心 7 項特徵（v0.1.0 基線，保留供消融比較）。
# Core 7 baseline features (v0.1.0), kept explicit for reproducible ablation.
CORE_FEATURE_NAMES: tuple[str, ...] = (
    "rms",
    "peak",
    "crest_factor",
    "dominant_frequency_hz",
    "power_0_100_hz",
    "power_100_500_hz",
    "power_500_nyquist_hz",
)

# 擴充衝擊與包絡特徵（仍受限於取樣率對應的 Nyquist 上限）。
# Extended impulse and Hilbert-envelope features (still bounded by Nyquist).
EXTENDED_FEATURE_NAMES: tuple[str, ...] = (
    "kurtosis",
    "skewness",
    "spectral_entropy",
    "envelope_rms",
    "envelope_kurtosis",
)

# 高頻帶通後包絡解調特徵（隔離低頻轉頻諧波，僅用於 Nyquist 允許的頻帶）。
# High-band band-passed Hilbert envelope features (isolates structural ringdowns from low-freq shaft tones).
BP_ENVELOPE_FEATURE_NAMES: tuple[str, ...] = (
    "bp_envelope_rms",
    "bp_envelope_kurtosis",
)

ALL_FEATURE_NAMES: tuple[str, ...] = CORE_FEATURE_NAMES + EXTENDED_FEATURE_NAMES
FULL_FEATURE_NAMES: tuple[str, ...] = ALL_FEATURE_NAMES + BP_ENVELOPE_FEATURE_NAMES

FEATURE_SETS: dict[str, tuple[str, ...]] = {
    "core": CORE_FEATURE_NAMES,
    "core_bp_env": CORE_FEATURE_NAMES + BP_ENVELOPE_FEATURE_NAMES,
    "extended": ALL_FEATURE_NAMES,
    "full": FULL_FEATURE_NAMES,
}


def _bandpass_envelope_features(chunk: np.ndarray, sample_rate_hz: float) -> tuple[float, float]:
    """對高頻段做零相位帶通後取 Hilbert 包絡，回傳包絡 RMS 與超額峰度。

    Apply zero-phase high-band filtering before Hilbert demodulation.
    Returns (0.0, 0.0) when Nyquist is too low or the chunk is too short for filtfilt.
    """
    low_hz = 300.0
    high_hz = min(900.0, sample_rate_hz * 0.45)
    # sosfiltfilt 需要足夠長度（預設 padlen 約 3 * (2 * n_sections + 1)）。
    if high_hz <= low_hz + 20.0 or chunk.size < 64:
        return 0.0, 0.0
    sos = butter(4, [low_hz, high_hz], btype="bandpass", fs=sample_rate_hz, output="sos")
    centered = chunk - float(np.mean(chunk))
    filtered = sosfiltfilt(sos, centered)
    envelope = np.abs(hilbert(filtered))
    bp_env_rms = float(np.sqrt(np.mean(envelope**2)))
    _, bp_env_kurtosis = _safe_moments(envelope)
    return bp_env_rms, bp_env_kurtosis


def _safe_moments(values: np.ndarray) -> tuple[float, float]:
    """計算偏態與超額峰度（Fisher 定義）；零變異視窗回傳 0 避免 NaN。

    Compute skewness and excess kurtosis (Fisher); return 0 on zero-variance windows.
    """
    centered = values - float(np.mean(values))
    variance = float(np.mean(centered**2))
    if variance <= np.finfo(float).eps:
        return 0.0, 0.0
    std = float(np.sqrt(variance))
    normalized = centered / std
    skewness = float(np.mean(normalized**3))
    kurtosis = float(np.mean(normalized**4) - 3.0)
    return skewness, kurtosis


def _spectral_entropy(psd: np.ndarray) -> float:
    """以正頻率 PSD 計算正規化香農頻譜熵（0–1）；總能量為 0 時回傳 0。

    Compute normalized Shannon spectral entropy in [0, 1] over positive-frequency PSD.
    """
    positive = psd[1:] if psd.size > 1 else psd
    total = float(np.sum(positive))
    if positive.size <= 1 or total <= np.finfo(float).eps:
        return 0.0
    probabilities = positive / total
    nonzero = probabilities[probabilities > 0.0]
    entropy = float(-np.sum(nonzero * np.log(nonzero)))
    return entropy / float(np.log(positive.size))


def extract_features(signal: ArrayLike, sample_rate_hz: float, window_s: float = 1.0) -> pd.DataFrame:
    """計算時域、頻域與 Hilbert 包絡特徵（2,000 Hz 預設取樣率對應 Nyquist 上限 1,000 Hz）。

    Calculate time, frequency, and Hilbert-envelope features within the Nyquist limit.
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
        skewness, kurtosis = _safe_moments(chunk)
        freqs, psd = welch(chunk, fs=sample_rate_hz, nperseg=min(chunk.size, 1024))
        dominant = float(freqs[1 + np.argmax(psd[1:])]) if freqs.size > 1 else 0.0
        band_power = [
            float(np.trapezoid(psd[(freqs >= lo) & (freqs < hi)], freqs[(freqs >= lo) & (freqs < hi)]))
            if np.count_nonzero((freqs >= lo) & (freqs < hi)) > 1
            else 0.0
            for lo, hi in ((0, 100), (100, 500), (500, sample_rate_hz / 2 + 1))
        ]
        spec_entropy = _spectral_entropy(psd)
        # 對單一視窗去直流後做 Hilbert 轉換，降低低頻偏移對包絡峰度的影響。
        # Remove DC offset before Hilbert transform so envelope kurtosis reflects modulation.
        envelope = np.abs(hilbert(chunk - float(np.mean(chunk))))
        envelope_rms = float(np.sqrt(np.mean(envelope**2)))
        _, envelope_kurtosis = _safe_moments(envelope)
        bp_env_rms, bp_env_kurtosis = _bandpass_envelope_features(chunk, sample_rate_hz)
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
            "kurtosis": kurtosis,
            "skewness": skewness,
            "spectral_entropy": spec_entropy,
            "envelope_rms": envelope_rms,
            "envelope_kurtosis": envelope_kurtosis,
            "bp_envelope_rms": bp_env_rms,
            "bp_envelope_kurtosis": bp_env_kurtosis,
        })
    return pd.DataFrame(rows)
