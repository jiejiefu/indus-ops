"""可重現的旋轉設備合成訊號。 / Reproducible synthetic rotating-equipment signals."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

import numpy as np
from numpy.typing import NDArray
from scipy.signal import butter, sosfilt

FloatArray = NDArray[np.float64]
Condition = Literal["healthy", "imbalance", "misalignment", "looseness", "bearing_fault", "rubbing", "speed_ramp"]
DEFAULT_SAMPLE_RATE_HZ = 2_000
NYQUIST_HZ = DEFAULT_SAMPLE_RATE_HZ / 2


@dataclass(frozen=True)
class SignalScenario:
    """訊號情境設定；高於或等於 Nyquist 的轉頻會拒絕。

    Signal recipe; shaft frequencies at or above Nyquist are rejected.
    """

    condition: Condition = "healthy"
    duration_s: float = 10.0
    shaft_hz: float = 30.0
    amplitude: float = 1.0
    noise_std: float = 0.08
    sample_rate_hz: int = DEFAULT_SAMPLE_RATE_HZ
    fault_start_s: float = 5.0

    def validate(self) -> None:
        if self.duration_s <= 0 or self.sample_rate_hz <= 0:
            raise ValueError("duration_s and sample_rate_hz must be positive")
        if self.shaft_hz <= 0 or self.shaft_hz >= self.sample_rate_hz / 2:
            raise ValueError("shaft_hz must be between 0 and the Nyquist frequency")
        if self.noise_std < 0 or self.amplitude <= 0:
            raise ValueError("noise_std must be non-negative and amplitude must be positive")
        if self.condition not in {"healthy", "imbalance", "misalignment", "looseness", "bearing_fault", "rubbing", "speed_ramp"}:
            raise ValueError(f"unsupported condition: {self.condition}")


def _band_limited_noise(rng: np.random.Generator, n: int, fs: int, scale: float) -> FloatArray:
    """產生可表示頻帶內的軸承寬頻噪聲。 / Create bearing-like noise within the representable band."""
    white = rng.normal(0.0, 1.0, n)
    upper = min(800.0, fs * 0.45)
    if upper <= 80.0:
        return white * scale
    sos = butter(3, [80.0, upper], btype="bandpass", fs=fs, output="sos")
    return sosfilt(sos, white) * scale


def generate_signal(scenario: SignalScenario, seed: int | None = None) -> tuple[FloatArray, FloatArray, NDArray[np.int64]]:
    """回傳時間（秒）、類加速度訊號與逐點異常標籤。

    Return time (seconds), acceleration-like signal, and point anomaly labels.

    產生值為無單位示意資料。預設 2 kHz 取樣率的 Nyquist 上限為 1 kHz，
    高於此頻率的內容無法由這批取樣還原。
    Values are illustrative and dimensionless. Above-Nyquist content cannot be
    recovered from the default 2 kHz samples.
    """
    scenario.validate()
    fs = scenario.sample_rate_hz
    n = int(round(scenario.duration_s * fs))
    t = np.arange(n, dtype=np.float64) / fs
    rng = np.random.default_rng(seed)
    shaft = scenario.shaft_hz
    phase = 2 * np.pi * shaft * t
    x = 0.12 * np.sin(phase) + 0.025 * np.sin(2 * phase + 0.2)
    labels = np.zeros(n, dtype=np.int64)
    start = int(np.clip(scenario.fault_start_s, 0, scenario.duration_s) * fs)
    post = t >= scenario.fault_start_s

    if scenario.condition == "imbalance":
        x += 0.58 * np.sin(phase)
        x[post] += 0.28 * np.sin(phase[post] + 0.4)
        labels[post] = 1
    elif scenario.condition == "misalignment":
        x += 0.08 * np.sin(phase)
        x[post] += 0.28 * np.sin(2 * phase[post]) + 0.12 * np.sin(3 * phase[post])
        labels[post] = 1
    elif scenario.condition == "looseness":
        x += 0.04 * np.sin(phase)
        x[post] += 0.18 * np.sin(phase[post]) + 0.14 * np.sin(3 * phase[post]) + 0.08 * np.sin(4 * phase[post])
        labels[post] = 1
    elif scenario.condition == "bearing_fault":
        x += _band_limited_noise(rng, n, fs, 0.025)
        interval = max(1, int(fs / (4.7 * shaft)))
        width = max(2, int(fs * 0.002))
        for idx in range(max(start, 0), n, interval):
            stop = min(n, idx + width)
            pulse_t = np.arange(stop - idx) / fs
            x[idx:stop] += 0.8 * np.exp(-pulse_t * 700) * np.sin(2 * np.pi * min(450.0, fs * 0.22) * pulse_t)
            labels[idx:stop] = 1
    elif scenario.condition == "rubbing":
        x[post] += 0.25 * np.sin(phase[post]) + 0.18 * np.sin(2 * np.pi * (shaft * 1.15) * t[post])
        x[post] += 0.08 * np.sign(np.sin(phase[post]))
        labels[post] = 1
    elif scenario.condition == "speed_ramp":
        ramp = np.clip((t - scenario.fault_start_s) / max(scenario.duration_s - scenario.fault_start_s, 1 / fs), 0, 1)
        inst_hz = shaft * (1 + 0.45 * ramp)
        ramp_phase = 2 * np.pi * np.cumsum(inst_hz) / fs
        x = 0.12 * np.sin(ramp_phase) + 0.025 * np.sin(2 * ramp_phase + 0.2)
        labels[post] = 1

    x = scenario.amplitude * x + rng.normal(0.0, scenario.noise_std, n)
    return t, x.astype(np.float64), labels


def list_scenarios() -> tuple[str, ...]:
    """列出支援的合成機況。 / List supported synthetic conditions."""
    return ("healthy", "imbalance", "misalignment", "looseness", "bearing_fault", "rubbing", "speed_ramp")
