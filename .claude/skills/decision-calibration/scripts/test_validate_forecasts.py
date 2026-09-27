import datetime as dt
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from types import SimpleNamespace

SCRIPT = Path(__file__).with_name("validate_forecasts.py")
spec = importlib.util.spec_from_file_location("validate_forecasts", SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
TODAY = dt.date(2026, 9, 27)


class ForecastRegistryTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        folder = Path(self.temp.name) / "research/forecasts/registry"
        folder.mkdir(parents=True)
        self.path = folder / "2026-09-27-example.jsonl"
        self.row = {
            "id": "x-1", "entity_id": "1303", "forecaster": "human-v1",
            "rubric_version": "v1", "question": "2027-06-30 前營收占比是否過半？",
            "decision_as_of": "2026-09-26", "recorded_at": "2026-09-27",
            "event_end": "2027-06-30", "probability": 0.65,
            "baseline_probability": None, "evidence_ref": "official://report#p1",
        }

    def write(self, row=None):
        self.path.write_text(json.dumps(row or self.row, ensure_ascii=False) + "\n", encoding="utf-8")

    def test_valid_prospective_registry(self):
        self.write()
        self.assertEqual(module.validate(self.path, TODAY, self.temp.name), 1)

    def test_rejects_outcome_and_unexpected_field(self):
        self.write({**self.row, "outcome": 1})
        with self.assertRaisesRegex(ValueError, "unexpected"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_rejects_event_that_ended_before_registration(self):
        self.write({**self.row, "event_end": "2026-06-30"})
        with self.assertRaisesRegex(ValueError, "event_end"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_rejects_backdated_registration(self):
        self.write({**self.row, "recorded_at": "2026-09-26"})
        with self.assertRaisesRegex(ValueError, "today"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_rejects_duplicate_id(self):
        self.write()
        with self.path.open("a", encoding="utf-8") as file:
            file.write(json.dumps(self.row, ensure_ascii=False) + "\n")
        with self.assertRaisesRegex(ValueError, "duplicate forecast id"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_rejects_duplicate_json_key_and_bool_probability(self):
        self.path.write_text('{"id":"x","id":"y"}\n', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "duplicate JSON key"):
            module.validate(self.path, TODAY, self.temp.name)
        self.write({**self.row, "probability": True})
        with self.assertRaisesRegex(ValueError, "probability"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_cli_rejects_missing_file(self):
        today = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date()
        missing = self.path.with_name(f"{today.isoformat()}-missing.jsonl")
        result = subprocess.run([sys.executable, str(SCRIPT), str(missing)], capture_output=True, text=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn("INVALID", result.stderr)

    def test_filename_must_be_today(self):
        self.write()
        old = self.path.with_name("2026-09-26-old.jsonl")
        self.path.rename(old)
        with self.assertRaisesRegex(ValueError, "filename date"):
            module.validate(old, TODAY, self.temp.name)

    def test_event_end_must_be_after_today(self):
        self.write({**self.row, "event_end": "2026-09-27", "question": "2026-09-27 前是否過半？"})
        with self.assertRaisesRegex(ValueError, "event_end"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_evidence_cutoff_cannot_be_future(self):
        self.write({**self.row, "decision_as_of": "2026-09-28"})
        with self.assertRaisesRegex(ValueError, "decision_as_of"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_probability_bounds_and_strict_date(self):
        for value in (-0.1, 1.1, float("nan")):
            self.write({**self.row, "probability": value})
            with self.assertRaisesRegex(ValueError, "probability"):
                module.validate(self.path, TODAY, self.temp.name)
        self.write({**self.row, "decision_as_of": "20260926"})
        with self.assertRaisesRegex(ValueError, "YYYY-MM-DD"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_empty_registry_and_blank_identity(self):
        self.path.write_text("", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "empty"):
            module.validate(self.path, TODAY, self.temp.name)
        self.write({**self.row, "id": "   "})
        with self.assertRaisesRegex(ValueError, "id"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_question_deadline_must_match_event_end(self):
        self.write({**self.row, "question": "2026-06-30 前營收占比是否過半？"})
        with self.assertRaisesRegex(ValueError, "final date"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_question_with_multiple_dates_uses_final_date_as_deadline(self):
        self.write({**self.row, "question": "相對於 2026-09-25，2027-06-30 前是否過半？", "probability": 0})
        self.assertEqual(module.validate(self.path, TODAY, self.temp.name), 1)
        self.write({**self.row, "question": "2027-06-30 前是否高於 2026-09-25？"})
        with self.assertRaisesRegex(ValueError, "final date"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_rejects_outside_repository_and_cross_file_duplicate(self):
        self.write()
        with self.assertRaisesRegex(ValueError, "inside the self-media"):
            module.validate(self.path, TODAY, Path(self.temp.name) / "other")
        other = self.path.with_name("2026-09-27-another.jsonl")
        other.write_text(json.dumps({**self.row, "probability": 0.9}, ensure_ascii=False) + "\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "across files"):
            module.validate(self.path, TODAY, self.temp.name)

    def test_rejects_nested_registry_with_same_directory_names(self):
        nested = Path(self.temp.name) / "podcast/research/forecasts/registry"
        nested.mkdir(parents=True)
        bad = nested / self.path.name
        bad.write_text(json.dumps(self.row, ensure_ascii=False) + "\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "path must end"):
            module.validate(bad, TODAY, self.temp.name)

    def test_unicode_line_separator_is_part_of_question(self):
        self.write({**self.row, "question": "第一段\u2028第二段，2027-06-30 前是否過半？"})
        self.assertEqual(module.validate(self.path, TODAY, self.temp.name), 1)

    def test_taipei_clock_at_seven_am(self):
        self.write()
        class FakeDateTime:
            @staticmethod
            def now(zone):
                if zone.utcoffset(None) == dt.timedelta(hours=8):
                    return dt.datetime(2026, 9, 27, 7, tzinfo=zone)
                return dt.datetime(2026, 9, 26, 23, tzinfo=zone)
        fake_dt = SimpleNamespace(datetime=FakeDateTime, timezone=dt.timezone, timedelta=dt.timedelta, date=dt.date)
        with mock.patch.object(module, "dt", fake_dt):
            self.assertEqual(module.validate(self.path, repo_root=self.temp.name), 1)


if __name__ == "__main__":
    unittest.main()
