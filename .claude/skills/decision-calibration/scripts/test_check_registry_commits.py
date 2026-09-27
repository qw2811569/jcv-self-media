import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

from check_registry_commits import check


class RegistryHistoryTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.folder = self.root / "research/forecasts/registry"
        self.folder.mkdir(parents=True)
        self.path = self.folder / "2026-09-27-test.jsonl"
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "user.name", "Test")
        self.row = {
            "id": "f-1", "entity_id": "1303", "forecaster": "human-v1",
            "rubric_version": "v1", "question": "2027-06-30 前是否過半？",
            "decision_as_of": "2026-09-26", "recorded_at": "2026-09-27",
            "event_end": "2027-06-30", "probability": 0.3,
            "baseline_probability": None, "evidence_ref": "official://report#p1",
        }

    def git(self, *args, date=None):
        env = os.environ.copy()
        if date:
            env["GIT_AUTHOR_DATE"] = f"{date}T12:00:00+08:00"
            env["GIT_COMMITTER_DATE"] = f"{date}T12:00:00+08:00"
        return subprocess.run(["git", "-C", str(self.root), *args], check=True, capture_output=True, env=env)

    def commit_forecast(self, date="2026-09-27"):
        self.path.write_text(json.dumps(self.row, ensure_ascii=False) + "\n", encoding="utf-8")
        self.git("add", "research/forecasts/registry")
        self.git("commit", "-qm", "register", date=date)

    def test_valid_same_day_first_commit(self):
        self.commit_forecast()
        self.assertEqual(check(self.root), 1)

    def test_late_first_commit_is_rejected(self):
        self.commit_forecast("2026-09-29")
        with self.assertRaisesRegex(ValueError, "filename date"):
            check(self.root)

    def test_change_after_first_commit_is_rejected_even_if_restored(self):
        self.commit_forecast()
        original = self.path.read_bytes()
        self.row["probability"] = 0.9
        self.path.write_text(json.dumps(self.row, ensure_ascii=False) + "\n", encoding="utf-8")
        self.git("add", "research/forecasts/registry")
        self.git("commit", "-qm", "rewrite", date="2026-09-28")
        self.path.write_bytes(original)
        self.git("add", "research/forecasts/registry")
        self.git("commit", "-qm", "restore", date="2026-09-29")
        with self.assertRaisesRegex(ValueError, "append-only"):
            check(self.root)

    def test_removed_forecast_is_rejected(self):
        self.commit_forecast()
        self.git("rm", "-q", "research/forecasts/registry/2026-09-27-test.jsonl")
        self.git("commit", "-qm", "delete", date="2026-10-01")
        with self.assertRaisesRegex(ValueError, "append-only"):
            check(self.root)

    def test_uncommitted_registry_is_rejected(self):
        self.path.write_text(json.dumps(self.row, ensure_ascii=False) + "\n", encoding="utf-8")
        self.git("commit", "--allow-empty", "-qm", "initial", date="2026-09-27")
        with self.assertRaisesRegex(ValueError, "uncommitted"):
            check(self.root)

    def test_question_deadline_mismatch_is_rejected_after_commit(self):
        self.row["question"] = "2026-06-30 前是否過半？"
        self.commit_forecast()
        with self.assertRaisesRegex(ValueError, "final date"):
            check(self.root)

    def test_shallow_clone_cannot_claim_complete_history(self):
        self.commit_forecast()
        self.git("commit", "--allow-empty", "-qm", "next", date="2026-09-28")
        other = tempfile.TemporaryDirectory()
        self.addCleanup(other.cleanup)
        clone = Path(other.name) / "shallow-copy"
        subprocess.run(["git", "clone", "--quiet", "--depth", "1", f"file://{self.root}", str(clone)], check=True)
        with self.assertRaisesRegex(ValueError, "full Git history"):
            check(clone)


if __name__ == "__main__":
    unittest.main()
