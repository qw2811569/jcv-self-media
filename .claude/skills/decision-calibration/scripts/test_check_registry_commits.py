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
            stamp = date if "T" in date else f"{date}T12:00:00+08:00"
            env["GIT_AUTHOR_DATE"] = stamp
            env["GIT_COMMITTER_DATE"] = stamp
        return subprocess.run(["git", "-C", str(self.root), *args], check=True, capture_output=True, env=env)

    def commit_forecast(self, date="2026-09-27"):
        self.folder.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(self.row, ensure_ascii=False) + "\n", encoding="utf-8")
        self.git("add", "research/forecasts/registry")
        self.git("commit", "-qm", "register", date=date)

    def test_valid_same_day_first_commit(self):
        self.commit_forecast()
        self.assertEqual(check(self.root), 1)

    def test_late_first_commit_is_rejected(self):
        self.commit_forecast("2026-09-29")
        with self.assertRaisesRegex(ValueError, "squash-or-rebase"):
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

    def test_utc_commit_is_compared_in_taipei(self):
        self.commit_forecast("2026-09-26T20:00:00+00:00")
        self.assertEqual(check(self.root), 1)

    def test_non_taipei_offset_is_converted_to_taipei(self):
        self.commit_forecast("2026-09-26T20:00:00-07:00")
        self.assertEqual(check(self.root), 1)

    def test_squash_mistake_can_only_be_recovered_as_voided(self):
        self.commit_forecast("2026-09-28")
        with self.assertRaisesRegex(ValueError, "squash-or-rebase"):
            check(self.root)
        voided = self.root / "research/forecasts/voided.jsonl"
        voided.write_text(json.dumps({
            "path": "research/forecasts/registry/2026-09-27-test.jsonl",
            "reason": "squash-or-rebase", "voided_at": "2026-09-28",
        }) + "\n", encoding="utf-8")
        self.git("add", "research/forecasts/voided.jsonl")
        self.git("commit", "-qm", "void invalid registration", date="2026-09-28")
        self.assertEqual(check(self.root), 0)

    def test_late_merge_is_void_even_when_branch_commit_was_on_time(self):
        self.git("commit", "--allow-empty", "-qm", "base", date="2026-09-26")
        base = self.git("branch", "--show-current").stdout.decode().strip()
        self.git("checkout", "-qb", "forecast")
        self.commit_forecast()
        self.git("checkout", "-q", base)
        self.git("merge", "--no-ff", "-qm", "merge forecast", "forecast", date="2026-09-28")
        with self.assertRaisesRegex(ValueError, "late-main-entry"):
            check(self.root)

    def test_same_day_squash_is_valid(self):
        self.git("commit", "--allow-empty", "-qm", "base", date="2026-09-26")
        base = self.git("branch", "--show-current").stdout.decode().strip()
        self.git("checkout", "-qb", "forecast")
        self.commit_forecast()
        self.git("checkout", "-q", base)
        self.git("merge", "--squash", "forecast")
        self.git("commit", "-qm", "squash forecast", date="2026-09-27")
        self.assertEqual(check(self.root), 1)

    def test_late_squash_is_void(self):
        self.git("commit", "--allow-empty", "-qm", "base", date="2026-09-26")
        base = self.git("branch", "--show-current").stdout.decode().strip()
        self.git("checkout", "-qb", "forecast")
        self.commit_forecast()
        self.git("checkout", "-q", base)
        self.git("merge", "--squash", "forecast")
        self.git("commit", "-qm", "squash forecast", date="2026-09-28")
        with self.assertRaisesRegex(ValueError, "squash-or-rebase"):
            check(self.root)

    def test_parallel_additions_of_same_path_must_agree(self):
        self.git("commit", "--allow-empty", "-qm", "base", date="2026-09-26")
        base = self.git("branch", "--show-current").stdout.decode().strip()
        self.git("checkout", "-qb", "forecast-a")
        self.commit_forecast()
        self.git("checkout", "-q", base)
        self.git("checkout", "-qb", "forecast-b")
        self.row["probability"] = 0.9
        self.commit_forecast()
        self.git("checkout", "-q", "forecast-a")
        self.git("merge", "--no-ff", "-s", "ours", "-qm", "merge alternate", "forecast-b", date="2026-09-27")
        with self.assertRaisesRegex(ValueError, "different content across branches"):
            check(self.root)

    def test_same_id_in_two_committed_files_is_rejected(self):
        self.commit_forecast()
        other = self.path.with_name("2026-09-27-another.jsonl")
        other.write_text(json.dumps({**self.row, "probability": 0.9}) + "\n", encoding="utf-8")
        self.git("add", "research/forecasts/registry")
        self.git("commit", "-qm", "second", date="2026-09-27")
        with self.assertRaisesRegex(ValueError, "duplicate forecast id"):
            check(self.root)

    def test_ignored_registry_file_is_not_a_valid_registration(self):
        (self.root / ".gitignore").write_text("research/forecasts/registry/\n", encoding="utf-8")
        self.git("add", ".gitignore")
        self.git("commit", "-qm", "ignore registry", date="2026-09-26")
        self.path.write_text(json.dumps(self.row) + "\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "uncommitted"):
            check(self.root)

    def test_voided_list_cannot_be_rewritten(self):
        self.commit_forecast("2026-09-28")
        voided = self.root / "research/forecasts/voided.jsonl"
        row = {"path": "research/forecasts/registry/2026-09-27-test.jsonl", "reason": "squash-or-rebase", "voided_at": "2026-09-28"}
        voided.write_text(json.dumps(row) + "\n", encoding="utf-8")
        self.git("add", "research/forecasts/voided.jsonl")
        self.git("commit", "-qm", "void", date="2026-09-28")
        voided.write_text("", encoding="utf-8")
        self.git("add", "research/forecasts/voided.jsonl")
        self.git("commit", "-qm", "erase void", date="2026-09-29")
        with self.assertRaisesRegex(ValueError, "only append"):
            check(self.root)


if __name__ == "__main__":
    unittest.main()
