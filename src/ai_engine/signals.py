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
    activity_cycle_s: float | None = None
    standby_fraction: float = 0.18

    def validate(self) -> None:
        if self.duration_s <= 0 or self.sample_rate_hz <= 0:
            raise ValueError("duration_s and sample_rate_hz must be positive")
        if self.shaft_hz <= 0 or self.shaft_hz >= self.sample_rate_hz / 2:
            raise ValueError("shaft_hz must be between 0 and the Nyquist frequency")
        if self.noise_std < 0 or self.amplitude <= 0:
            raise ValueError("noise_std must be non-negative and amplitude must be positive")
        if self.activity_cycle_s is not None and self.activity_cycle_s <= 0:
            raise ValueError("activity_cycle_s must be positive when provided")
        if not 0.0 <= self.standby_fraction < 0.8:
            raise ValueError("standby_fraction must be in [0, 0.8)")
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


def _slow_profile(rng: np.random.Generator, t: FloatArray, step_s: float, scale: float) -> FloatArray:
    """插值低頻隨機漂移，模擬負載與轉速的緩慢變化。

    Interpolate a low-rate random profile to mimic slow load and speed variation.
    """
    knots = np.arange(0.0, t[-1] + step_s, step_s)
    values = rng.normal(0.0, scale, size=knots.size)
    return np.interp(t, knots, values)


def _ringdown(x: FloatArray, fs: int, index: int, amplitude: float, frequency_hz: float, decay_s: float) -> None:
    """加入短暫結構共振，供正常衝擊與故障脈衝共用。

    Add a short structural resonance shared by benign and fault transients.
    """
    width = min(x.size - index, max(8, int(round(0.035 * fs))))
    local_t = np.arange(width, dtype=np.float64) / fs
    phase = 2 * np.pi * frequency_hz * local_t
    x[index : index + width] += amplitude * np.exp(-local_t / decay_s) * np.sin(phase)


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
    # 正常機況本身也包含運轉波動，讓基線與故障資料具有重疊分布。
    # Healthy operation also varies, so baseline and fault feature distributions overlap.
    speed_ratio = 1.0 + 0.018 * np.sin(2 * np.pi * 0.17 * t + rng.uniform(0, 2 * np.pi))
    speed_ratio += _slow_profile(rng, t, 1.4, 0.009)
    inst_hz = shaft * speed_ratio
    phase = 2 * np.pi * np.cumsum(inst_hz) / fs
    load = 1.0 + 0.10 * np.sin(2 * np.pi * 0.075 * t + rng.uniform(0, 2 * np.pi))
    load += _slow_profile(rng, t, 2.2, 0.045)
    load = np.clip(load, 0.72, 1.28)
    activity = np.ones(n, dtype=np.float64)
    if scenario.activity_cycle_s is not None and scenario.standby_fraction > 0:
        # 參考設備運轉/待機循環；隨 seed 改變相位，避免模型只記住固定節拍。
        # Model operation/standby cycles with a seed-varying phase to avoid a fixed clock cue.
        cycle_s = scenario.activity_cycle_s
        operation_s = cycle_s * (1.0 - scenario.standby_fraction)
        cycle_position = np.mod(t + rng.uniform(0.0, cycle_s), cycle_s)
        transition_s = min(0.8, operation_s / 4.0, cycle_s * scenario.standby_fraction / 2.0)
        rise = np.clip(cycle_position / transition_s, 0.0, 1.0)
        fall = np.clip((operation_s - cycle_position) / transition_s, 0.0, 1.0)
        rise = rise * rise * (3.0 - 2.0 * rise)
        fall = fall * fall * (3.0 - 2.0 * fall)
        activity = 0.06 + 0.94 * np.minimum(rise, fall)
    mechanical = load * (0.12 * np.sin(phase) + 0.026 * np.sin(2 * phase + 0.2) + 0.009 * np.sin(3 * phase + 0.7))
    x = activity * mechanical
    x += activity * (0.012 * np.sin(2 * np.pi * 50.0 * t + rng.uniform(0, 2 * np.pi)))
    x += activity * (0.008 * np.sin(2 * np.pi * 117.0 * t + rng.uniform(0, 2 * np.pi)))
    x += _band_limited_noise(rng, n, fs, 0.022 + 0.010 * activity)
    x += 0.018 * np.sin(2 * np.pi * 0.31 * t + rng.uniform(0, 2 * np.pi))
    labels = np.zeros(n, dtype=np.int64)
    start = int(np.clip(scenario.fault_start_s, 0, scenario.duration_s) * fs)
    # 漸進包絡避免故障在單一樣本邊界突然出現。
    # A smooth envelope avoids a perfectly abrupt fault boundary.
    ramp_s = min(5.0, max(1.5, scenario.duration_s * 0.12))
    progress = np.clip((t - scenario.fault_start_s) / ramp_s, 0.0, 1.0)
    fault_envelope = progress * progress * (3.0 - 2.0 * progress) * activity
    post = fault_envelope > 0.02

    # 正常機況也會偶爾出現類似衝擊的短暫干擾，避免脈衝成為唯一辨識線索。
    # Benign impacts create confounders so impulses are not a unique fault cue.
    benign_count = rng.poisson(max(scenario.duration_s, 1.0) * 0.28)
    if benign_count:
        for idx in rng.integers(0, n, size=benign_count):
            _ringdown(x, fs, int(idx), float(rng.uniform(0.06, 0.17)), float(rng.uniform(280, min(760, fs * 0.42))), float(rng.uniform(0.004, 0.011)))

    if scenario.condition == "imbalance":
        x += 0.035 * fault_envelope * np.sin(phase + 0.4)
        labels[post] = 1
    elif scenario.condition == "misalignment":
        x += fault_envelope * (0.055 * np.sin(2 * phase + 0.5) + 0.026 * np.sin(3 * phase + 1.1))
        labels[post] = 1
    elif scenario.condition == "looseness":
        contact_phase = np.mod(phase, 2 * np.pi)
        contacts = (contact_phase < 0.13) & (rng.random(n) < 0.68)
        for idx in np.flatnonzero(contacts & post)[::2]:
            _ringdown(x, fs, int(idx), float(rng.uniform(0.08, 0.20) * fault_envelope[idx]), float(rng.uniform(330, 680)), float(rng.uniform(0.006, 0.014)))
        x += 0.035 * fault_envelope * np.sin(0.5 * phase + 0.6)
        labels[post] = 1
    elif scenario.condition == "bearing_fault":
        bearing_phase = np.cumsum(4.72 * inst_hz) / fs
        events = np.flatnonzero(np.diff(np.floor(bearing_phase)) > 0) + 1
        for idx in events:
            if idx < start or rng.random() < 0.24:
                continue
            strength = float(fault_envelope[idx] * load[idx] * rng.lognormal(mean=-2.8, sigma=0.45))
            if strength < 0.012:
                continue
            _ringdown(x, fs, int(idx), strength, float(rng.uniform(340, 620)), float(rng.uniform(0.004, 0.009)))
            labels[idx : min(n, idx + int(0.018 * fs))] = 1
    elif scenario.condition == "rubbing":
        friction = np.maximum(0.0, np.sin(0.5 * phase + 0.8)) ** 5
        x += fault_envelope * (0.07 * friction * np.sin(phase * 1.11) + 0.045 * friction)
        labels[post] = 1
    elif scenario.condition == "speed_ramp":
        speed_change = 0.16 * fault_envelope
        ramp_phase = 2 * np.pi * np.cumsum(inst_hz * (1 + speed_change)) / fs
        x += 0.10 * (np.sin(ramp_phase) - np.sin(phase))
        labels[post] = 1

    # 標籤代表漸進故障開始後的區段；幅值仍與正常操作背景重疊。
    # Labels mark the gradual fault interval; its amplitudes still overlap healthy operation.
    labels[t >= scenario.fault_start_s] = 1
    x = scenario.amplitude * x + rng.normal(0.0, scenario.noise_std, n)
    return t, x.astype(np.float64), labels


def list_scenarios() -> tuple[str, ...]:
    """列出支援的合成機況。 / List supported synthetic conditions."""
    return ("healthy", "imbalance", "misalignment", "looseness", "bearing_fault", "rubbing", "speed_ramp")
