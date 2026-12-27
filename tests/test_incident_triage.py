import unittest

from ai_engine.drift import incident_triage
from ai_engine.signals import SignalScenario, generate_signal


def wave(seconds, seed, **kwargs):
    return generate_signal(SignalScenario(duration_s=seconds, **kwargs), seed=seed)[1]


class IncidentTriageTests(unittest.TestCase):
    def test_speed_change_is_reported_as_condition_change(self):
        result = incident_triage(wave(30, 2, shaft_hz=38.0), wave(180, 1), 2000)
        self.assertEqual(result["suspected_type"], "condition_change")

    def test_misalignment_shows_second_order(self):
        result = incident_triage(wave(30, 2, condition="misalignment"), wave(180, 1), 2000)
        self.assertEqual(result["suspected_type"], "second_order_change")

    def test_short_baseline_gives_no_verdict(self):
        self.assertIsNone(incident_triage(wave(30, 2), wave(60, 1), 2000))


if __name__ == "__main__":
    unittest.main()
