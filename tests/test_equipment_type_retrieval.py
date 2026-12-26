import tempfile
import unittest
from pathlib import Path

from indus_ops.api import seed_demo_knowledge
from indus_ops.database import Database
from indus_ops.investigation import run_investigation


class EquipmentTypeRetrievalTest(unittest.TestCase):
    def test_same_type_first_and_other_equipment_excluded(self):
        with tempfile.TemporaryDirectory() as directory:
            database = Database(Path(directory) / "t.db")
            database.initialize()
            seed_demo_knowledge(database)
            database.create_equipment({"equipment_id": "F1", "name": "F1", "equipment_type": "ffu_blower", "site": None, "sample_rate_hz": 2000})
            analysis = database.create_analysis_run({
                "equipment_id": "F1", "source_filename": "a.csv", "source_sha256": "0" * 64, "sample_rate_hz": 2000,
                "signal_unit": "g", "feature_set": "core_bp_env", "sample_count": 2000, "window_seconds": 1.0,
                "baseline_filename": None, "baseline_sha256": None, "baseline_training_windows": 0,
                "baseline_calibration_windows": 0, "algorithm_versions": {}, "change_points_window_index": [], "windows": [],
            })
            report = run_investigation(database, analysis["id"], "風扇 轉子 不平衡 振動", "test", equipment_type="ffu_blower")["report"]
            names = [item["source_name"] for item in report["knowledge_results"]]
            self.assertEqual(names[0], "fan-filter-unit-ffu-zh.md")
            types = {c["source_name"]: c["equipment_type"] for c in database.list_knowledge_chunks()}
            self.assertLessEqual({types[name] for name in names}, {"ffu_blower", "rotating_equipment"})
