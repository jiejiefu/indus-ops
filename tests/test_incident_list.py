import tempfile
import unittest
from pathlib import Path

from indus_ops.database import Database


class IncidentListTest(unittest.TestCase):
    def test_list_returns_window_rms_for_signal_strips(self):
        with tempfile.TemporaryDirectory() as directory:
            database = Database(Path(directory) / "t.db")
            database.initialize()
            database.create_equipment({"equipment_id": "P1", "name": "P1", "equipment_type": "rotating_equipment", "site": None, "sample_rate_hz": 2000})
            analysis = database.create_analysis_run({
                "equipment_id": "P1", "source_filename": "a.csv", "source_sha256": "0" * 64, "sample_rate_hz": 2000,
                "signal_unit": "g", "feature_set": "core_bp_env", "sample_count": 4000, "window_seconds": 1.0,
                "baseline_filename": None, "baseline_sha256": None, "baseline_training_windows": 0,
                "baseline_calibration_windows": 0, "algorithm_versions": {}, "change_points_window_index": [],
                "windows": [{"features": {"rms": 0.5}}, {"features": {"rms": 0.7}}],
            })
            database.create_incident({
                "analysis_run_id": analysis["id"], "title": "t", "summary": "s", "created_by": "test",
                "knowledge_chunk_ids": [], "investigation_report": {},
            })
            item = database.list_incidents()[0]
            self.assertEqual(item["window_rms"], [0.5, 0.7])
            self.assertNotIn("windows_json", item)
