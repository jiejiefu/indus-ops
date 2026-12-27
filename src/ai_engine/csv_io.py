"""振動 CSV 載入與取樣時間檢查。 / Vibration CSV loading and sampling checks."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

DEFAULT_SAMPLE_RATE_HZ = 2_000


@dataclass(frozen=True)
class VibrationSeries:
    """已驗證的一維振動序列與取樣中繼資料。 / Validated 1-D signal and sampling metadata."""

    time_s: np.ndarray
    signal: np.ndarray
    sample_rate_hz: float
    signal_column: str
    signal_unit: str
    time_column: str | None
    conditions: np.ndarray | None = None  # 逐點工況標籤（選填）


def load_signal_csv(
    path: str | Path,
    sample_rate_hz: float | None = None,
    signal_column: str | None = None,
    time_column: str | None = None,
    jitter_tolerance: float = 1e-4,
    sample_rate_tolerance: float = 0.01,
    signal_unit: str = "unspecified",
) -> VibrationSeries:
    """載入近似等間隔 CSV；時間戳抖動和標稱取樣率使用不同容差。

    Load a uniformly sampled CSV. Infer rate from time when present and check jitter.
    Small interval deviations are tolerated only as timestamp precision noise;
    this function does not resample uneven signals.
    """
    csv_path = Path(path)
    signal_unit = signal_unit.strip()
    if not signal_unit or len(signal_unit) > 64:
        raise ValueError("signal_unit 必須是 1 到 64 個字元 / signal_unit must contain 1 to 64 characters")
    if sample_rate_hz is not None and (not np.isfinite(sample_rate_hz) or sample_rate_hz <= 0):
        raise ValueError("sample_rate_hz 必須是有限正數 / sample_rate_hz must be finite and positive")
    try:
        frame = pd.read_csv(csv_path)
    except Exception as exc:
        raise ValueError(f"無法讀取 CSV / Could not read CSV: {csv_path}: {exc}") from exc
    if frame.empty:
        raise ValueError("CSV 沒有資料列 / CSV has no data rows")
    if not 0 <= jitter_tolerance < 0.1:
        raise ValueError("jitter_tolerance 必須介於 0 到 0.1 之間 / must be in [0, 0.1)")
    if not 0 <= sample_rate_tolerance < 0.1:
        raise ValueError("sample_rate_tolerance 必須介於 0 到 0.1 之間 / must be in [0, 0.1)")

    if signal_column is None:
        signal_column = next((name for name in ("signal", "value", "acceleration", "sensor_value") if name in frame.columns), None)
    if signal_column is None or signal_column not in frame.columns:
        raise ValueError(f"找不到訊號欄；請指定 --signal-column。可用欄位：{list(frame.columns)} / Signal column missing; specify --signal-column")
    signal = pd.to_numeric(frame[signal_column], errors="coerce").to_numpy(dtype=np.float64)
    if signal.size < 8 or not np.isfinite(signal).all():
        raise ValueError("訊號需至少 8 筆且不可含空值或非數字 / Signal needs >=8 finite numeric rows")

    if time_column is None:
        time_column = next((name for name in ("time_s", "time", "timestamp_s") if name in frame.columns), None)
    if time_column is None:
        rate = float(sample_rate_hz or DEFAULT_SAMPLE_RATE_HZ)
        if not np.isfinite(rate) or rate <= 0:
            raise ValueError("sample_rate_hz 必須是有限正數 / sample_rate_hz must be finite and positive")
        time_s = np.arange(signal.size, dtype=np.float64) / rate
    else:
        if time_column not in frame.columns:
            raise ValueError(f"找不到時間欄 {time_column!r} / Time column not found")
        raw_time = frame[time_column]
        if pd.api.types.is_numeric_dtype(raw_time):
            time_s = pd.to_numeric(raw_time, errors="coerce").to_numpy(dtype=np.float64)
        else:
            parsed = pd.to_datetime(raw_time, errors="coerce", utc=True)
            if parsed.isna().any():
                raise ValueError("時間欄須為秒數或可解析的 timestamp / Time must be seconds or parseable timestamps")
            time_s = (parsed - parsed.iloc[0]).dt.total_seconds().to_numpy(dtype=np.float64)
        intervals = np.diff(time_s)
        if not np.isfinite(time_s).all() or np.any(intervals <= 0):
            raise ValueError("時間欄必須有限且嚴格遞增 / Time values must be finite and strictly increasing")
        median_dt = float(np.median(intervals))
        if median_dt <= 0 or np.max(np.abs(intervals - median_dt)) > median_dt * jitter_tolerance:
            raise ValueError("取樣間隔不規則；請先重取樣再分析 / Irregular sampling; resample before analysis")
        inferred_rate = 1.0 / median_dt
        if sample_rate_hz is not None and abs(inferred_rate - sample_rate_hz) / sample_rate_hz > sample_rate_tolerance:
            raise ValueError(f"時間欄推定 {inferred_rate:.3f} Hz，與指定 {sample_rate_hz:g} Hz 不符 / Timestamp rate conflicts with requested sample rate")
        rate = inferred_rate
        time_s = time_s - time_s[0]

    conditions = None
    if "condition" in frame.columns:
        labels = frame["condition"].astype("string").str.strip()
        if labels.isna().any() or (labels == "").any() or (labels.str.len() > 64).any():
            raise ValueError("condition 欄每列都要有 1 到 64 個字元的工況名稱 / Every row needs a condition of 1-64 characters")
        conditions = labels.to_numpy(dtype=str)

    return VibrationSeries(conditions=conditions, time_s=time_s, signal=signal, sample_rate_hz=rate, signal_column=signal_column, signal_unit=signal_unit, time_column=time_column)
