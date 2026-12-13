"""Synthetic RS-69 acceptance through the public CLI, without private inputs."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

BRAIN = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BRAIN))
from storage import advance_integrity, fingerprint, json_bytes, jsonl, prior_report, receipt


class HypothesesCLI(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.data = self.root / "private"
        self.data.mkdir()
        self.items = [
            {"kind": kind, "settlement_id": f"EP4-demo-{i}", "ep": 4,
             "stock_code": f"demo-{i}", "quadrant": 1}
            for kind, n in (("official_slot_missing_from_candidate_pool", 22),
                            ("candidate_pool_verdict_differs", 6))
            for i in (range(n) if n == 22 else range(22, 22 + n))
        ]
        self.settlements = [{"settlement_id": item["settlement_id"], "stock_code": item["stock_code"],
                             "ep": "EP4", "strategy_id": "fixture", "origin": "imported"}
                            for item in self.items]
        self.write_lines("settlements.jsonl", self.settlements)
        self.strategy = {"strategy_id": "q9-fixture-shadow", "uses_exam_items": False,
                         "protected_ids": [], "versions": [{"contract": {"fixture": 2}}]}
        parent = self.data / "strategies"
        parent.mkdir()
        (parent / "q9-fixture-shadow.json").write_bytes(json_bytes(self.strategy))
        self.checkpoint(self.items)
        self.protected = [{"episode": "EP4", "strategy_id": "q9-fixture-shadow",
                           "pool_strategy_id": "fixture-pool", "item_id": f"EP4-{code}",
                           "ruling": "RS-69 #5 A", "ref": "fixture review line 2",
                           "reason": "fixture exposure"} for code in ("A01", "A02")]
        self.source = self.root / "reviewed.jsonl"
        self.source.write_bytes(b"".join(map(json_bytes, self.protected)))
        self.row = {
            "schema": "brain-hypothesis/v1", "hyp_id": "fixture-v1",
            "registered_at": {"value": "2000-01-01T00:00:00Z", "proof": "fixture receipt"},
            "frozen": {"baseline_version": "fixture-old", "change": "fixture alternative",
                       "test_cases": [], "scoring": "fixture scoring", "budget": "one window",
                       "stop_conditions": ["end of window"]},
            "holdout_rule": "exclude seen items", "owner_ruling": None, "status": "registered",
        }
        self.input = self.root / "input.json"

    def checkpoint(self, differences):
        from collections import Counter
        base = {k: v for k, v in self.strategy.items() if k != "versions"}
        strategies = {self.strategy["strategy_id"]: {"record": fingerprint(base), "versions": []}}
        report = {"ok": True, "candidate_differences": differences,
                  "candidate_difference_counts": dict(Counter(r["kind"] for r in differences)),
                  "integrity": {"hypotheses": {}, "strategies": strategies, "claims": [], "settlements": [[r["settlement_id"], fingerprint(r)] for r in self.settlements]}}
        advance_integrity(self.data, receipt(self.data, "import-step1", report))

    def write_lines(self, name, rows):
        (self.data / name).write_bytes(b"".join(map(json_bytes, rows)))

    def cli(self, action, *args, code, at=None):
        command = [sys.executable, str(BRAIN / "brain.py")]
        if at is not None:
            # Advance the synthetic clock between the real CLI register and check entry points.
            command = [sys.executable, "-c",
                       "import sys; from datetime import datetime; from unittest.mock import patch; "
                       "sys.path.insert(0, sys.argv.pop(1)); import brain; "
                       "clock = datetime.fromisoformat(sys.argv.pop(1)); "
                       "patch('hypothesis_scoring.utc_now', return_value=clock, create=True).start(); "
                       "sys.exit(brain.main())", str(BRAIN), at]
        result = subprocess.run([*command, "hyp", action,
                                 "--data-dir", str(self.data), *map(str, args)],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, code, result.stderr + result.stdout)
        return result

    def templates(self):
        self.cli("check", "--import-protected", self.source, code=3)
        rows = jsonl((self.data / "reconcile-rs69.jsonl").read_bytes())
        self.assertEqual(len(rows), 28)
        self.assertTrue(all(row["reason"] is None for row in rows))
        for row in rows:
            row.update(reason="fixture explanation", evidence_ref="fixture report line 3",
                       filled_by="fixture", filled_at="2000-01-01")
        return rows

    def fill(self):
        rows = self.templates()
        path = self.data / "reconcile-rs69.jsonl"
        with path.open("ab") as output:
            output.write(b"".join(map(json_bytes, rows)))
        return rows

    def register(self, code, at=None):
        self.input.write_bytes(json_bytes(self.row))
        return self.cli("register", "--input", self.input, code=code, at=at)

    def test_check_templates_every_b1_difference_and_preserves_partial_work(self):
        rows = self.templates()
        rows[-1]["reason"] = None
        rows[0]["evidence_ref"] = " "
        with (self.data / "reconcile-rs69.jsonl").open("ab") as output:
            output.write(b"".join(map(json_bytes, rows)))
        before = (self.data / "reconcile-rs69.jsonl").read_bytes()
        self.register(3)
        self.cli("check", code=3)
        self.assertEqual((self.data / "reconcile-rs69.jsonl").read_bytes(), before)
        self.assertFalse((self.data / "hypotheses.jsonl").exists())

    def test_short_or_duplicate_b1_inventory_never_opens_gate(self):
        self.fill()
        self.checkpoint(self.items[:-1])
        self.register(3)
        self.checkpoint(self.items[:-1] + self.items[-2:-1])
        self.register(3)

    def test_proof_id_revision_and_legacy_listing(self):
        self.fill()
        for invalid in (None, " ", {}, {"ref": ""}):
            self.row["registered_at"]["proof"] = invalid
            self.register(3)
        self.row["registered_at"]["proof"] = "fixture receipt"
        self.register(0)
        path = self.data / "hypotheses.jsonl"
        original = path.read_bytes()
        self.row["frozen"]["budget"] = "changed"
        self.register(3)
        self.assertEqual(path.read_bytes(), original)
        self.row.update(hyp_id="fixture-v2", supersedes="unknown")
        self.register(3)
        self.row["supersedes"] = "fixture-v1"
        self.register(0)
        self.assertTrue(path.read_bytes().startswith(original))
        self.assertEqual(len(jsonl(path.read_bytes())), 2)
        legacy = self.data / "hypotheses"
        legacy.mkdir()
        old = {**self.row, "hyp_id": "fixture-legacy"}
        del old["supersedes"]
        (legacy / "fixture-legacy.json").write_bytes(json_bytes(old))
        self.assertIn("legacy", self.cli("list", code=3).stderr)
        # Only a legacy record already pinned by B1 can be listed.
        report = prior_report(self.data)
        report["integrity"]["hypotheses"]["fixture-legacy"] = fingerprint(old)
        advance_integrity(self.data, receipt(self.data, "check", report))
        listing = self.cli("list", code=0).stdout
        for key in ("fixture-legacy", "fixture-v1", "fixture-v2"):
            self.assertIn(key, listing)

    def test_holdout_cannot_be_claimed_unseen(self):
        self.fill()
        case = {"episode": 4, "stock_code": "A01", "strategy_id": "fixture-pool"}
        self.row["frozen"]["test_cases"] = [case]
        self.register(3)
        self.row["frozen"]["test_cases"] = [{**case, "stock_code": "fresh"}]
        self.register(0)

    def test_git_tree_refused_before_writing(self):
        (self.data / ".git").mkdir()
        result = subprocess.run([sys.executable, str(BRAIN / "brain.py"), "hyp", "check",
                                 "--data-dir", str(self.data)], capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"inside a Git working tree", result.stderr)
        self.assertFalse(os.path.lexists(self.data / ".brain.lock"))

    def test_confirmed_window_threshold(self):
        from checks import MIN_INFORMATIVE_WINDOWS
        self.assertEqual(MIN_INFORMATIVE_WINDOWS, 20)
        self.assertIn("本人 2026-12-13 裁示（RS-69 第 6 題 A）", (BRAIN / "README.md").read_text())

    def test_reviewed_protection_changes_only_the_target_and_reads_private_corrections(self):
        strategy = self.strategy
        path = self.data / "strategies" / "q9-fixture-shadow.json"
        corrections = [{"subject": "R999", "note": "Synthetic review note."}]
        source = self.data / "known-corrections.json"
        source.write_bytes(json_bytes(corrections))
        self.cli("check", "--import-protected", self.source, code=3)
        result = json.loads(path.read_bytes())
        self.assertEqual(result, {**strategy, "uses_exam_items": True, "protected_ids": ["EP4-A01", "EP4-A02"]})
        self.assertEqual(prior_report(self.data)["known_corrections"], corrections)
        self.assertEqual(prior_report(self.data)["known_corrections_status"], "已提供")
        source.unlink()
        self.cli("check", code=3)
        self.assertIsNone(prior_report(self.data)["known_corrections"])
        self.assertEqual(prior_report(self.data)["known_corrections_status"], "未提供")
        self.cli("check", "--import-protected", self.source, code=3)
        self.assertEqual(jsonl((self.data / "holdout-protected.jsonl").read_bytes()), self.protected)
        self.write_lines("holdout-protected.jsonl", self.protected[:1])
        self.assertIn("removed", self.cli("check", code=3).stderr)

    def paired(self, kind):
        from hypothesis_scoring import ARMS, SCORING
        baseline, changed = ARMS[kind]
        self.row["kind"] = kind
        self.row["registered_at"]["value"] = "2000-01-02T12:00:00Z"
        change = {baseline: "fixture-old", changed: "fixture-new"}
        frozen = self.row["frozen"]
        frozen.update(change=change, baseline_version=change[baseline], scoring=SCORING)
        week = {"start": "2000-01-03T00:00:00Z", "end": "2000-01-07T00:00:00Z",
                "rule_version": "fixture-at-issuance", "arms": {}}
        observations = []
        for name in (baseline, changed):
            seats = [{"episode": 4, "stock_code": code, "strategy_id": "fixture",
                      "sig_avg_daily_turnover_100m": amount} for code, amount in (("F01", 3), ("F02", 2.99))]
            week["arms"][name] = {"status": "issued", "ref": {"published_calls": "fixture-published",
                                                              "frozen_calls": "fixture-frozen"},
                                  "program_commit": "a" * 40, "input_sha256": "b" * 64,
                                  "produced_at": "2000-01-01T00:00:00Z", "seats": seats}
            for i, seat in enumerate(seats):
                observations.append({**seat, "start": week["start"], "arm": name,
                                     "rule_version": week["rule_version"],
                                     "verdict": "hit" if i == 0 or name == baseline else "miss"})
        frozen["test_cases"] = [week]
        return week, observations

    def scored(self, observations, code=0):
        path = self.root / "observations.json"
        path.write_bytes(json_bytes(observations))
        process = self.cli("check", "--hyp-id", self.row["hyp_id"], "--observations", path, code=code)
        if not code:
            return json.loads(process.stdout.splitlines()[-1])

    def test_monthly_same_week_pre_window_sources_and_liquidity_strata(self):
        self.fill()
        week, observations = self.paired("monthly_rank")
        old = week["arms"]["pre_R065"]
        old["produced_at"] = week["start"]
        self.register(3, at="2000-01-02T15:00:00+00:00")
        old["produced_at"] = "2000-01-01T00:00:00Z"
        old["input_sha256"] = ""
        self.register(3, at="2000-01-02T15:00:00+00:00")
        old["input_sha256"] = "b" * 64
        self.assertIn("closed", self.register(3).stderr)
        self.register(0, at="2000-01-02T15:00:00+00:00")
        result = self.scored(observations)
        self.assertEqual(result["status"], "樣本不足")
        self.assertTrue(any(c["reason"] == "improvement_metric_unresolved" for c in result["conflicts"]))
        high = [c for c in result["strata"] if c["stratum"] == "high"]
        self.assertEqual([(c["hit"], c["informative_windows"]) for c in high], [(1, 1), (1, 1)])
        low = [c for c in result["strata"] if c["stratum"] == "low"]
        self.assertEqual([(c["hit"], c["miss"]) for c in low], [(1, 0), (0, 1)])
        observations[0]["verdict"] = "unknown"
        unknown = self.scored(observations)
        cell = next(s for s in unknown["strata"] if s["arm"] == "pre_R065" and s["stratum"] == "high")
        self.assertEqual([cell[k] for k in ("hit", "miss", "void", "informative_windows")], [0, 0, 0, 0])
        observations[0]["rule_version"] = "later-rule"
        self.scored(observations, code=3)

    def test_flow_empty_and_missing_weeks_never_become_hits_or_misses(self):
        self.fill()
        for i, status in enumerate(("empty", "missed_issue", "unavailable")):
            week, observations = self.paired("institutional_flow")
            week["arms"]["official"].update(status=status, seats=[])
            self.row["hyp_id"] = f"fixture-week-{i}"
            self.register(0, at="2000-01-02T15:00:00+00:00")
            report = self.scored([])
            self.assertEqual(report["weeks"][0]["status"], status)
            self.assertTrue(all(c["informative_windows"] == c["void"] == 0 for c in report["strata"]))
            self.assertEqual(status in [c["reason"] for c in report["conflicts"]], status != "empty")

    def test_recover_only_receipted_registration_and_detect_evidence_edits(self):
        self.fill()
        self.register(0)
        path = self.data / "hypotheses.jsonl"
        original = path.read_bytes()
        path.write_bytes(b"")
        self.cli("list", code=0)
        self.assertEqual(path.read_bytes(), original)
        unauthorized = {**self.row, "hyp_id": "unregistered"}
        with path.open("ab") as output:
            output.write(json_bytes(unauthorized))
        self.cli("list", code=3)
        path.write_bytes(original)
        reasons = jsonl((self.data / "reconcile-rs69.jsonl").read_bytes())
        reasons[-1]["reason"] = "replacement"
        self.write_lines("reconcile-rs69.jsonl", reasons)
        self.assertIn("reason or evidence", self.cli("check", code=3).stderr)

    def test_invalid_private_corrections_are_rejected_before_protection_import(self):
        source = self.data / "known-corrections.json"
        for doc in ({"subject": "R999", "note": "Fixture"}, [{"subject": "R999"}],
                    [{"subject": " ", "note": "Fixture"}], [{"subject": "R999", "note": 1}],
                    [{"subject": "R999", "note": "Fixture", "extra": True}]):
            with self.subTest(doc=doc):
                source.write_bytes(json_bytes(doc))
                result = self.cli("check", "--import-protected", self.source, code=3)
                self.assertIn("known_corrections", result.stderr)
                self.assertFalse((self.data / "holdout-protected.jsonl").exists())

    def test_new_b1_import_and_repeat_preserve_corrected_shadow(self):
        from test_brain import BrainCLI
        b1 = BrainCLI()
        b1.setUp()
        self.addCleanup(b1.doCleanups)
        source = b1.step1 / "strategies.jsonl"
        rows = jsonl(source.read_bytes())
        rows[1]["id"] = "q9-fixture-shadow"
        b1.manifest["shadow"]["strategy_id"] = rows[1]["id"]
        b1.write_json(b1.sources, b1.manifest)
        source.write_bytes(b"".join(map(json_bytes, rows)))
        b1.data.mkdir()
        (b1.data / "holdout-protected.jsonl").write_bytes(self.source.read_bytes())
        first = b1.imported()
        path = b1.data / "strategies" / "q9-fixture-shadow.json"
        row = json.loads(path.read_bytes())
        self.assertEqual(row["protected_ids"], ["EP4-A01", "EP4-A02"])
        self.assertTrue(row["uses_exam_items"])
        self.assertIsNone(first["known_corrections"])
        self.assertEqual(first["known_corrections_status"], "未提供")
        corrections = [{"subject": "R999", "note": "Synthetic import note."}]
        source = b1.data / "known-corrections.json"
        source.write_bytes(json_bytes(corrections))
        self.assertEqual(b1.imported()["known_corrections"], corrections)
        source.unlink()
        check = b1.run_cli("check")
        self.assertEqual(check.returncode, 0, check.stderr)
        self.assertIsNone(b1.report(check)["known_corrections"])
        self.assertEqual(b1.report(check)["known_corrections_status"], "未提供")
        self.assertEqual(b1.imported()["added"], {"strategies": 0, "settlements": 0})

    def test_threshold_counts_joint_high_weeks_of_one_strategy_and_rule(self):
        from copy import deepcopy
        from datetime import timedelta
        from hypothesis_scoring import stamp
        self.fill()
        template, results = self.paired("monthly_rank")
        weeks, observations = [], []
        for i in range(21):
            week = deepcopy(template)
            for field in ("start", "end"):
                week[field] = (stamp(template[field]) + timedelta(weeks=i)).isoformat()
            weeks.append(week)
            for result in results:
                row = {**result, "start": week["start"]}
                if (row["stock_code"] == "F01" and
                        ((i == 0 and row["arm"] == "R065") or (i == 1 and row["arm"] == "pre_R065"))):
                    row["verdict"] = "void"
                observations.append(row)
        self.row["frozen"]["test_cases"] = weeks
        self.register(0, at="2000-01-02T15:00:00+00:00")
        report = self.scored(observations)
        self.assertEqual(report["status"], "樣本不足")
        self.assertEqual(report["paired"][0]["high_informative_windows"], 19)
        self.assertEqual([r["informative_windows"] for r in report["strata"] if r["stratum"] == "high"], [20, 20])
        for row in observations:
            if row["start"] == weeks[0]["start"] and row["verdict"] == "void":
                row["verdict"] = "big_hit"
        report = self.scored(observations)
        self.assertEqual(report["status"], "conflict")
        self.assertEqual(report["paired"][0]["high_informative_windows"], 20)
        self.assertEqual({r["reason"] for r in report["conflicts"]},
                         {"improvement_metric_unresolved", "paired_threshold_pending_owner_confirmation"})
