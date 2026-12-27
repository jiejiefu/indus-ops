import unittest

import numpy as np

from ai_engine.drift import Reference, calibrate, classify, feature_table, statistics
from ai_engine.signals import SignalScenario, generate_signal

FS = 2000


def signal(seed: int, seconds: float = 60, **kwargs) -> np.ndarray:
    return generate_signal(SignalScenario(duration_s=seconds, **kwargs), seed=seed)[1]


class DriftTriageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.reference = Reference.fit(feature_table(signal(1), FS))
        cls.limits = calibrate(statistics(cls.reference, feature_table(signal(seed), FS)) for seed in range(2, 32))  # 健康樣本太少時門檻不穩

    def verdict(self, values: np.ndarray) -> str:
        return classify(statistics(self.reference, feature_table(values, FS)), self.limits)

    def test_uniform_gain_is_not_reported_as_mechanical(self) -> None:
        self.assertEqual(self.verdict(signal(20) * 1.6), "proportional_scaling")

    def test_offset_and_speed_are_ruled_out_first(self) -> None:
        self.assertEqual(self.verdict(signal(21) + 0.2), "sensor_bias")
        self.assertEqual(self.verdict(signal(22, shaft_hz=40.0)), "condition_change")

    def test_band_selective_growth_is_reported_by_band(self) -> None:
        self.assertEqual(self.verdict(signal(23, condition="imbalance", fault_start_s=0)), "low_frequency_change")


if __name__ == "__main__":
    unittest.main()
