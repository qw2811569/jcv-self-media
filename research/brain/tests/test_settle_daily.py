"""Offline end-to-end checks for the daily owner-ruled runner."""

import argparse
from datetime import datetime
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from test_owner_ruled import BRAIN, COMMON, EVIDENCE, WINDOW
from test_settle import AFTER, PROGRAM, json_bytes


PAIRS = [("synthetic-q2", "no_chase"), ("synthetic-q3", "underperform"), ("synthetic-q4", "watch")]
ROSTER = "published-calls.json"
RESULT = "owner-ruled-result.json"


def hashes(root):
    return {p.relative_to(root): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in root.rglob("*") if p.is_file()}


class DailyTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.data = self.root / "data"
        self.data.mkdir(mode=0o700)
        self.ledger = self.data / "settlements.jsonl"
        self.ledger.touch(mode=0o600)
        strategies = self.data / "strategies"
        strategies.mkdir()
        for key, direction in PAIRS:
            strategy = {"schema": "brain-strategy/v1", "strategy_id": key, "name": "demo",
                        "direction": direction, "status": "none", "sample_note": "樣本不足",
                        "status_evidence": [], "source_sha256": "1" * 64, "versions": [{
                            "version": "prior", "contract": {"conditions": [], "params": {}, "window": None,
                            "settle_rule": None, "data_sources": []}, "first_ep": 1, "last_ep": 2,
                            "adopted_on": None, "disabled_on": None, "enabled_from": None, "source_refs": []}]}
            (strategies / (key + ".json")).write_bytes(json_bytes(strategy))
        self.podcast = self.root / "episodes"
        self.work = self.root / "work"
        self.status = self.root / "status.json"
        self.alert = self.root / "alerts.md"
        self.mapping = self.root / "quadrants.json"
        self.mapping.write_bytes(json_bytes({str(i): {"strategy_id": key, "direction": direction}
                                             for i, (key, direction) in enumerate(PAIRS, 2)}))
        self.ep = self.episode(99)
        self.args = argparse.Namespace(data_dir=self.data, podcast_root=self.podcast, work_dir=self.work,
                                       status_file=self.status, alert_file=self.alert,
                                       quadrant_map=self.mapping, min_free_gib=0, as_of=AFTER.isoformat())

    def episode(self, number):
        folder = self.podcast / f"ep{number}"
        folder.mkdir(parents=True)
        ep, reveal = f"EP{number}", f"EP{number + 2}"
        calls, items = [], []
        for i in range(2, 5):
            calls.append({"call_id": f"slot-{i}", "scored": True, "quadrant": i,
                          "code": f"{i:04d}", "name": "合成"})
            items.append({"call_id": f"slot-{i}", "stock": f"合成 {i:04d}", "case_status": "closed",
                          "verdict": "中", "price_start": 100, "price_end": 103,
                          "return_pct": 3, "excess_pp": 1})
        calls.extend([{"quadrant": 1, "scored": False}, {"scored": 1}, {}])
        roster = {**COMMON, "episode": ep, "reveal_episode": reveal, "window": WINDOW, "calls": calls}
        result = {**COMMON, "episode": reveal, "call_episode": ep, "items": items,
                  "price_window": WINDOW, "benchmark": "合成", "recorded_evidence": EVIDENCE}
        for name, doc in [(ROSTER, roster), (RESULT, {"result": result})]:
            (folder / name).write_bytes(json_bytes(doc))
            os.utime(folder / name, (1609459200.5, 1609459200.5))
        return folder

    def expected(self):
        files = {}
        for field, name in [("published_calls", ROSTER), ("result", RESULT)]:
            path = self.ep / name
            files[field] = {"file": str(path), "ref": {"kind": "runtime_copy", "path": "podcast/ep99/" + name,
                            "mtime": "2021-01-01T00:00:00+00:00", "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}}
        return [{"claim": {"ep": "EP99", "call_id": f"slot-{i}", "stock_code": f"{i:04d}",
                           "direction": direction, "strategy_id": key, "strategy_version": None,
                           "window": WINDOW, "published_at": {"value": None, "proof": None}},
                 "podcast": {"owner_ruled": files}} for i, (key, direction) in enumerate(PAIRS, 2)]

    def test_map_missing_or_invalid(self):
        self.mapping.unlink()
        self.failure(0, "quadrant_map_invalid")
        for payload in (b"!", b"[]", b"{}", b'{"2":null}', b'{"2":{"strategy_id":"x"}}',
                        b'{"1":{"strategy_id":"x","direction":"watch"}}',
                        b'{"2":{"strategy_id":"bad id","direction":"watch"}}',
                        b'{"4":{"strategy_id":"x","direction":""}}'):
            with self.subTest(payload=payload):
                self.alert.unlink()
                self.mapping.write_bytes(payload)
                self.failure(0, "quadrant_map_invalid")
        self.assertFalse(self.work.exists())

    def test_unmapped_scored_quadrant_in_private_map(self):
        self.mapping.write_bytes(json_bytes({"2": {"strategy_id": "custom", "direction": "other"}}))
        self.failure(0, "unmapped_quadrant")

    def test_mapping_controls_both_claim_fields(self):
        from owner_ruled_requests import build_requests, load_quadrant_map
        mapping = json.loads(self.mapping.read_bytes())
        mapping["3"] = {"strategy_id": "custom", "direction": "other"}
        self.mapping.write_bytes(json_bytes(mapping))
        expected = self.expected()
        expected[1]["claim"].update(mapping["3"])
        self.assertEqual(build_requests(self.ep, load_quadrant_map(self.mapping)), expected)

    def test_requests(self):
        from owner_ruled_requests import build_requests, load_quadrant_map
        self.assertEqual(build_requests(self.ep, load_quadrant_map(self.mapping)), self.expected())

    def test_request_errors(self):
        from owner_ruled_requests import build_requests, load_quadrant_map
        for name in (RESULT, ROSTER):
            path = self.ep / name
            saved = path.read_bytes()
            path.unlink()
            with self.assertRaisesRegex(ValueError, "^missing_file$"):
                build_requests(self.ep, load_quadrant_map(self.mapping))
            path.write_bytes(b"{")
            with self.assertRaisesRegex(ValueError, "^invalid_json$"):
                build_requests(self.ep, load_quadrant_map(self.mapping))
            path.write_bytes(saved)
        roster = json.loads((self.ep / ROSTER).read_bytes())
        call = roster["calls"][2]
        del call["code"]
        (self.ep / ROSTER).write_bytes(json_bytes(roster))
        with self.assertRaisesRegex(ValueError, "^missing_code$"):
            build_requests(self.ep, load_quadrant_map(self.mapping))

    def cli(self, brain=BRAIN, expected=0):
        command = [sys.executable, "-I", "-B", str(brain / "brain.py"), "settle-daily"]
        for key, value in vars(self.args).items():
            if value is not None:
                command.extend(["--" + key.replace("_", "-"), str(value)])
        proc = subprocess.run(command, capture_output=True, text=True, timeout=120)
        self.assertEqual(proc.returncode, expected, proc.stdout + proc.stderr)
        return json.loads(self.status.read_bytes())

    def manual(self):
        formal = shutil.copytree(self.data, self.root / "manual")
        before = hashes(formal)
        spec = self.root / "requests.json"
        spec.write_bytes(json_bytes(self.expected()))
        for directory in (shutil.copytree(formal, self.root / "trial"), formal):
            if directory == formal:
                backup = shutil.copytree(formal, self.root / "manual-backup")
                self.assertEqual(hashes(backup), before)
                self.assertEqual(hashes(formal), before)
            for command in ([BRAIN / "settle.py", "--input", spec, "--as-of", AFTER.isoformat()],
                            [BRAIN / "brain.py", "check"]):
                proc = subprocess.run([sys.executable, *command, "--data-dir", directory],
                                      capture_output=True, text=True, timeout=120)
                self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        return (formal / self.ledger.name).read_bytes()

    def test_real_cli_matches_manual_five_steps_and_second_run_is_quiet(self):
        before = hashes(self.data)
        status = self.cli()
        self.assertEqual(self.ledger.read_bytes(), self.manual())
        program = json.loads(self.ledger.read_bytes().splitlines()[0])["program"]
        self.assertIsNotNone(datetime.fromisoformat(status["ran_at"]).tzinfo)
        self.assertEqual(status, {"schema": "brain-settle-daily/v1", "ran_at": status["ran_at"],
                                  "program": program, "as_of": AFTER.isoformat(), "result": "ok",
                                  "episode": "EP99", "rows_added": 3, "failed_step": None, "error_code": None})
        run, = self.work.iterdir()
        self.assertTrue(run.name.endswith("-ep99"))
        self.assertEqual(hashes(run / "backup"), before)
        self.assertEqual((run / "copy" / self.ledger.name).read_bytes(), self.ledger.read_bytes())
        alert = self.alert.read_text()
        self.assertEqual(alert.count("\n"), 1)
        self.assertTrue(alert.endswith(f"｜brain-settle（自動）｜{self.status}｜EP99寫入 3 筆，check ok｜不用回\n"))
        after = hashes(self.data)
        self.assertEqual(self.cli()["result"], "nothing_new")
        self.assertEqual(self.alert.read_text(), alert)
        self.assertEqual(hashes(self.data), after)

    def test_numeric_order_and_any_ref(self):
        self.episode(100)
        self.episode(8).joinpath(RESULT).unlink()
        self.assertEqual(self.cli()["episode"], "EP99")
        self.assertEqual({json.loads(line)["ep"] for line in self.ledger.read_bytes().splitlines()}, {"EP99"})
        self.assertEqual(self.cli()["episode"], "EP100")
        from owner_ruled_requests import pending_episodes
        sha = hashlib.sha256((self.ep / RESULT).read_bytes()).hexdigest()
        self.ledger.write_bytes(json_bytes({"inputs": {"source_refs": [{"sha256": sha}]}}))
        self.assertEqual(list(pending_episodes(self.podcast, self.ledger)), [self.podcast / "ep100"])

    def test_release_without_git(self):
        root = self.root / "prod-check" / PROGRAM / "research"
        ignore = shutil.ignore_patterns("__pycache__", "tests")
        brain = shutil.copytree(BRAIN, root / "brain", ignore=ignore)
        self.assertEqual(self.cli(brain, 1)["error_code"], "missing_dependency")
        self.assertEqual(self.ledger.read_bytes(), b"")
        shutil.copytree(BRAIN.parent / "relay/relaylib", root / "relay/relaylib", ignore=ignore)
        self.args.as_of = None
        status = self.cli(brain)
        self.assertIsNotNone(datetime.fromisoformat(status["as_of"]).tzinfo)
        self.assertEqual(status["program"], PROGRAM)
        self.assertEqual(status["rows_added"], 3)
        self.assertEqual({json.loads(line)["program"] for line in self.ledger.read_bytes().splitlines()}, {PROGRAM})

    def failure(self, step, code, rows=0, exit_code=1):
        import settle_daily
        before = self.ledger.read_bytes()
        self.assertEqual(settle_daily.run_daily(self.args), exit_code)
        status = json.loads(self.status.read_bytes())
        self.assertEqual(status["result"], "failed" if exit_code == 1 else "skipped_low_disk")
        self.assertEqual((status["failed_step"], status["error_code"], status["rows_added"]), (step, code, rows))
        if not rows:
            self.assertEqual(self.ledger.read_bytes(), before)
        else:
            self.assertEqual(len(self.ledger.read_bytes().splitlines()), rows)
        alert = self.alert.read_text()
        self.assertEqual(alert.count("\n"), 1)
        self.assertTrue(alert.endswith(f"在第 {step} 步停下：{code}；正式帳寫入 {rows}｜要 HA 做：看狀態檔，決定是否人工處理\n"))
        self.assertNotIn("slot-", alert + self.status.read_text())

    def test_low_disk_precedes_scan(self):
        self.args.min_free_gib = 13
        with patch("settle_daily.shutil.disk_usage") as usage:
            usage.return_value.free = 13 * 2**30 - 1
            self.failure(0, "low_disk", exit_code=3)
            usage.assert_called_once_with(self.data)
        self.assertFalse(self.work.exists())

    def test_last_scored_call_unmapped_stops_whole_episode(self):
        roster = json.loads((self.ep / ROSTER).read_bytes())
        roster["calls"][2]["quadrant"] = 1
        (self.ep / ROSTER).write_bytes(json_bytes(roster))
        self.failure(0, "unmapped_quadrant")
        self.assertFalse(self.work.exists())

    def test_wrong_episode_folder(self):
        self.ep.rename(self.podcast / "ep98")
        with patch("settle_daily.program_version", return_value=PROGRAM):
            self.failure(0, "episode_mismatch")

    def test_unexpected_preflight_error_redacted(self):
        with patch("settle_daily.shutil.disk_usage", side_effect=OverflowError("slot-2")), \
                patch("sys.stderr", new_callable=io.StringIO) as stderr:
            self.failure(0, "preflight_failed")
        self.assertIn("OverflowError", stderr.getvalue())
        self.assertNotIn("slot-", stderr.getvalue())

    def test_alert_on_status_write_failure(self):
        import settle_daily
        self.alert.write_text("previous")
        with patch("settle_daily.atomic_write", side_effect=OSError("slot-2")):
            self.assertEqual(settle_daily.run_daily(self.args), 1)
        previous, message = self.alert.read_text().splitlines()
        self.assertEqual(previous, "previous")
        self.assertIn("status_write_failed", message)
        self.assertIn("正式帳寫入 3", message)
        self.assertNotIn("slot-", message)

    def test_copy_check_fails(self):
        (self.data / "strategies" / (PAIRS[0][0] + ".json")).unlink()
        self.failure(2, "check_failed")

    def test_preflight_rejects_invalid_time_without_echoing_it(self):
        self.args.as_of = "slot-2"
        self.failure(0, "invalid_as_of")
        self.assertIsNone(json.loads(self.status.read_bytes())["as_of"])

    def test_invalid_last_result_leaves_existing_ledger_untouched(self):
        self.cli()
        self.alert.unlink()
        path = self.episode(100) / RESULT
        doc = json.loads(path.read_bytes())
        doc["result"]["items"][-1]["case_status"] = "open"
        path.write_bytes(json_bytes(doc))
        self.failure(1, "owner_ruled_case_status")

    def test_formal_change_during_trial(self):
        from settle_daily import check

        def change_data(root):
            rc = check(root)
            (self.data / "extra").write_bytes(b"concurrent write")
            return rc

        with patch("settle_daily.check", side_effect=change_data):
            self.failure(3, "fingerprint_mismatch")

    def test_source_changed_before_replay(self):
        from settle_daily import check

        def change_source(root):
            rc = check(root)
            path = self.ep / RESULT
            path.write_bytes(path.read_bytes() + b" ")
            return rc

        with patch("settle_daily.check", side_effect=change_source):
            self.failure(4, "podcast_source_hash_mismatch")

    def test_backup_mismatch(self):
        copytree = shutil.copytree

        def corrupt(src, dst, *args, **kwargs):
            result = copytree(src, dst, *args, **kwargs)
            if Path(dst).name == "backup":
                (Path(dst) / "extra").write_bytes(b"unexpected")
            return result

        with patch("settle_daily.shutil.copytree", side_effect=corrupt):
            self.failure(3, "fingerprint_mismatch")

    def test_final_check_fails_after_writes(self):
        with patch("settle_daily.check", side_effect=[0, 1]):
            self.failure(5, "check_failed", 3)
