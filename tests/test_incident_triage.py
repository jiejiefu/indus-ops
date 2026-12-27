import unittest

from ai_engine.drift import feature_table, triage
from ai_engine.signals import SignalScenario, generate_signal


def table(seconds, seed, **kwargs):
    return feature_table(generate_signal(SignalScenario(duration_s=seconds, **kwargs), seed=seed)[1], 2000)


class IncidentTriageTests(unittest.TestCase):
    def test_speed_change_is_reported_as_condition_change(self):
        result = triage(table(180, 1), table(30, 2, shaft_hz=38.0))
        self.assertEqual(result["suspected_type"], "condition_change")

    def test_short_baseline_gives_no_verdict(self):
        self.assertIsNone(triage(table(60, 1), table(30, 2)))


if __name__ == "__main__":
    unittest.main()
