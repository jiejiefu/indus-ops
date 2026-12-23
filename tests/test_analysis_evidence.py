"""分析證據契約的回歸檢查。 / Regression checks for the analysis evidence contract."""

from __future__ import annotations

import sqlite3
import tempfile
import unittest
from pathlib import Path

import numpy as np
from pydantic import ValidationError

from ai_engine.anomaly import binary_classification_metrics, ranking_metrics
from ai_engine.csv_io import load_signal_csv
from ai_engine.features import ALL_FEATURE_NAMES, CORE_FEATURE_NAMES, EXTENDED_FEATURE_NAMES, extract_features
from indus_ops.database import AnalysisMetadataError, Database
from indus_ops.schemas import AnalysisRunCreate


def analysis_payload(signal_unit: str = "m/s^2") -> dict[str, object]:
    """建立一個完整的一秒分析視窗，供 schema 與資料庫測試共用。 / Build one complete one-second evidence window."""
    return {
        "equipment_id": "PUMP-001",
        "source_filename": "vibration.csv",
        "source_sha256": "a" * 64,
        "sample_rate_hz": 2_000,
        "signal_unit": signal_unit,
        "sample_count": 2_000,
        "window_seconds": 1,
        "algorithm_versions": {"feature_extractor": "1.0"},
        "change_points_window_index": [],
        "windows": [
            {
                "window_index": 0,
                "start_sample": 0,
                "end_sample": 2_000,
                "start_s": 0,
                "end_s": 1,
                "features": {"rms": 0.42},
            }
        ],
    }


class ClassificationMetricTests(unittest.TestCase):
    """固定 confusion matrix 與零分母行為。 / Pin confusion counts and zero-denominator behavior."""

    def test_metrics_match_binary_confusion_counts(self) -> None:
        metrics = binary_classification_metrics([1, 1, 0, 0], [1, 0, 1, 0])
        self.assertEqual(
            {name: metrics[name] for name in ("true_positive", "false_positive", "false_negative", "true_negative")},
            {"true_positive": 1, "false_positive": 1, "false_negative": 1, "true_negative": 1},
        )
        self.assertEqual(metrics["precision"], 0.5)
        self.assertEqual(metrics["recall"], 0.5)
        self.assertEqual(metrics["f1"], 0.5)
        self.assertEqual(metrics["specificity"], 0.5)

    def test_no_positive_predictions_returns_zero_ratios(self) -> None:
        metrics = binary_classification_metrics([0, 1], [0, 0])
        self.assertEqual(metrics["precision"], 0.0)
        self.assertEqual(metrics["recall"], 0.0)
        self.assertEqual(metrics["f1"], 0.0)


class AnalysisSchemaTests(unittest.TestCase):
    """確保輸入契約拒絕空白單位與超出訊號時間軸的視窗。 / Reject blank units and windows outside the signal timeline."""

    def test_signal_unit_is_trimmed_and_required(self) -> None:
        normalized = AnalysisRunCreate.model_validate(analysis_payload("  g  "))
        self.assertEqual(normalized.signal_unit, "g")
        with self.assertRaises(ValidationError):
            AnalysisRunCreate.model_validate(analysis_payload("   "))

    def test_window_must_end_within_signal_duration(self) -> None:
        payload = analysis_payload()
        payload["windows"] = [
            {
                "window_index": 0,
                "start_sample": 0,
                "end_sample": 2_000,
                "start_s": 0,
                "end_s": 1.1,
                "features": {"rms": 0.42},
            }
        ]
        with self.assertRaises(ValidationError):
            AnalysisRunCreate.model_validate(payload)


class AnalysisDatabaseTests(unittest.TestCase):
    """驗證分析證據持久化及早期 SQLite schema 的相容性。 / Verify evidence persistence and migration from an older SQLite schema."""

    def test_signal_unit_round_trips_with_analysis(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            database = Database(Path(directory) / "indus-ops.sqlite3")
            database.create_equipment(
                {
                    "equipment_id": "PUMP-001",
                    "name": "Synthetic pump",
                    "equipment_type": "rotating_equipment",
                    "sample_rate_hz": 2_000,
                }
            )
            record = AnalysisRunCreate.model_validate(analysis_payload())
            created = database.create_analysis_run(record.model_dump(mode="json"))
            stored = database.get_analysis_run(created["id"])
            self.assertIsNotNone(stored)
            self.assertEqual(stored["signal_unit"], "m/s^2")
            self.assertEqual(stored["windows"][0]["features"]["rms"], 0.42)

    def test_equipment_sample_rate_mismatch_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            database = Database(Path(directory) / "indus-ops.sqlite3")
            database.create_equipment(
                {
                    "equipment_id": "PUMP-001",
                    "name": "Synthetic pump",
                    "equipment_type": "rotating_equipment",
                    "sample_rate_hz": 2_000,
                }
            )
            payload = analysis_payload()
            payload["sample_rate_hz"] = 1_900
            with self.assertRaises(AnalysisMetadataError):
                database.create_analysis_run(AnalysisRunCreate.model_validate(payload).model_dump(mode="json"))

    def test_older_database_gets_signal_unit_default(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            database_path = Path(directory) / "older.sqlite3"
            connection = sqlite3.connect(database_path)
            try:
                connection.execute(
                    """CREATE TABLE analysis_runs (
                        id TEXT PRIMARY KEY,
                        equipment_id TEXT NOT NULL,
                        source_filename TEXT NOT NULL,
                        source_sha256 TEXT NOT NULL,
                        sample_rate_hz REAL NOT NULL,
                        sample_count INTEGER NOT NULL,
                        window_seconds REAL NOT NULL,
                        algorithm_versions_json TEXT NOT NULL,
                        change_points_json TEXT NOT NULL,
                        windows_json TEXT NOT NULL,
                        created_at TEXT NOT NULL
                    )"""
                )
                connection.commit()
            finally:
                connection.close()
            Database(database_path)
            connection = sqlite3.connect(database_path)
            try:
                columns = {row[1]: row[4] for row in connection.execute("PRAGMA table_info(analysis_runs)")}
            finally:
                connection.close()
            self.assertEqual(columns["signal_unit"], "'unspecified'")
            self.assertIn("baseline_filename", columns)


class CsvTimestampTests(unittest.TestCase):
    """區分時間戳精度抖動和需重取樣的不規則資料。 / Distinguish timestamp precision noise from data that needs resampling."""

    def test_small_timestamp_precision_noise_is_accepted(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            csv_path = Path(directory) / "uniform.csv"
            rows = [f"time_s,signal\n"]
            for index in range(8):
                time_s = index / 2_000 + (2e-8 if index >= 4 else 0)
                rows.append(f"{time_s:.10f},{index}\n")
            csv_path.write_text("".join(rows), encoding="utf-8")
            series = load_signal_csv(csv_path)
            self.assertAlmostEqual(series.sample_rate_hz, 2_000, delta=0.1)

    def test_materially_irregular_intervals_are_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            csv_path = Path(directory) / "irregular.csv"
            rows = ["time_s,signal\n"]
            for index in range(8):
                time_s = index / 2_000 + (2.5e-6 if index >= 4 else 0)
                rows.append(f"{time_s:.10f},{index}\n")
            csv_path.write_text("".join(rows), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "不規則"):
                load_signal_csv(csv_path)


class ExtendedFeatureAndRankingTests(unittest.TestCase):
    """驗證擴充特徵的有限值保護與 PR/ROC AUC 邊界行為。 / Verify extended feature safety and ranking metrics."""

    def test_extract_features_includes_extended_columns_and_handles_constant_signal(self) -> None:
        constant = np.full(2_000, 1.25, dtype=np.float64)
        frame = extract_features(constant, sample_rate_hz=2_000, window_s=1.0)
        self.assertEqual(len(frame), 1)
        for name in ALL_FEATURE_NAMES:
            self.assertIn(name, frame.columns)
            self.assertTrue(np.isfinite(frame.loc[0, name]))
        self.assertEqual(frame.loc[0, "kurtosis"], 0.0)
        self.assertEqual(frame.loc[0, "skewness"], 0.0)
        self.assertEqual(frame.loc[0, "envelope_kurtosis"], 0.0)
        self.assertEqual(len(CORE_FEATURE_NAMES), 7)
        self.assertEqual(len(EXTENDED_FEATURE_NAMES), 5)

    def test_ranking_metrics_return_auc_and_handle_single_class(self) -> None:
        scores = ranking_metrics([0, 0, 1, 1], [0.1, 0.2, 0.8, 0.9])
        self.assertEqual(scores["pr_auc"], 1.0)
        self.assertEqual(scores["roc_auc"], 1.0)
        single = ranking_metrics([0, 0, 0], [0.1, 0.2, 0.3])
        self.assertIsNone(single["pr_auc"])
        self.assertIsNone(single["roc_auc"])


if __name__ == "__main__":
    unittest.main()
