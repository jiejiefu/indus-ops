import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

from indus_ops.database import Database
from indus_ops.schemas import CsvAnalysisRequest
from indus_ops.upload import analyze_upload

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from make_condition_sample import build  # noqa: E402


class ConditionBaselineTest(unittest.TestCase):
    def setUp(self) -> None:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.database = Database(Path(directory.name) / "t.sqlite3")
        self.baseline = build(40, None, 1)
        self.signal = build(10, "mid", 101)

    def upload(self, signal, baseline) -> dict:
        return analyze_upload(self.database, CsvAnalysisRequest(
            equipment_id="VFD-1", filename="s.csv", content=signal.to_csv(index=False),
            baseline_filename="b.csv", baseline_content=baseline.to_csv(index=False),
        ))

    def test_each_condition_gets_its_own_threshold(self) -> None:
        result = self.upload(self.signal, self.baseline)
        analysis = self.database.get_analysis_run(result["report"]["analysis_evidence"]["analysis_run_id"])
        thresholds = {w["condition"]: w["thresholds"]["lof"] for w in analysis["windows"]}
        self.assertEqual(set(thresholds), {"low", "mid", "high"})
        self.assertEqual(len(set(np.round(list(thresholds.values()), 9))), 3)
        self.assertEqual(analysis["baseline_calibration_windows"], 36)

    def test_unknown_or_missing_conditions_are_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "startup"):
            self.upload(self.signal.replace({"condition": {"mid": "startup"}}), self.baseline)
        with self.assertRaisesRegex(ValueError, "condition"):
            self.upload(self.signal, self.baseline[["signal"]])


if __name__ == "__main__":
    unittest.main()
