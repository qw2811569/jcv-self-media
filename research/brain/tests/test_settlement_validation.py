"""Synthetic, offline regressions for the settle and check entry points."""

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from test_settle import AFTER, PROGRAM, json_bytes, prices, request, settle
from settle_store import PrivateStore


BRAIN = Path(__file__).resolve().parents[1]


class SettlementValidationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.item = request()
        self.receipt = settle(self.item, prices(), AFTER, PROGRAM)
        self.row = self.receipt["settlement"]
        self.ledger = self.root / "settlements.jsonl"
        version = self.item["strategy"]["versions"][0]
        version = {**version, "contract": {**version["contract"], "conditions": [], "params": {},
                                           "data_sources": []}, "adopted_on": None, "enabled_from": None,
                   "disabled_on": None, "source_refs": []}
        strategy = {**self.item["strategy"], "versions": [version], "name": "Sample", "direction": "up",
                    "status": "none", "sample_note": "樣本不足", "status_evidence": [], "source_sha256": "0" * 64}
        (self.root / "strategies").mkdir()
        (self.root / "strategies/sample.json").write_bytes(json_bytes(strategy))

    def append(self, row):
        with self.ledger.open("ab") as handle:
            handle.write(json_bytes(row))
        self.ledger.chmod(0o600)

    def check(self, expected):
        proc = subprocess.run([sys.executable, str(BRAIN / "brain.py"), "check", "--data-dir", str(self.root)],
                              capture_output=True, text=True)
        output = proc.stdout + proc.stderr
        report = json.loads((self.root / "receipts" / output.split("receipt: ")[-1].strip()).read_bytes())
        self.assertEqual(proc.returncode, expected, report["errors"])
        return report, output

    def test_cli_rejects_unpaired_publication_without_changing_ledger(self):
        self.append(self.row)
        before = self.ledger.read_bytes()
        price_file = self.root / "prices.json"
        price_file.write_bytes(json_bytes({"series": list(prices().series.values())}))
        for value, proof in ((None, {"kind": "fixture", "ref": {"path": "sample"}}),
                             ("2025-01-21T12:30:00+08:00", None)):
            with self.subTest(value=value):
                self.item["claim"]["published_at"] = {"value": value, "proof": proof}
                path = self.root / "request.json"
                path.write_bytes(json_bytes(self.item))
                proc = subprocess.run([sys.executable, str(BRAIN / "settle.py"), "--input", str(path),
                                       "--price-file", str(price_file), "--data-dir", str(self.root),
                                       "--as-of", AFTER.isoformat()], text=True, capture_output=True)
                self.assertEqual(proc.returncode, 1)
                self.assertIn("published_at_unpaired", proc.stderr)
                self.assertEqual(before, self.ledger.read_bytes())

    def test_valid_correction_makes_check_green_and_preserves_history(self):
        self.append({**self.row, "published_at": {"value": None, "proof": {"ref": "sample"}}})
        self.check(1)
        before = self.ledger.read_bytes()
        fixed = {**self.row, "settlement_id": "EP1-sample-a-c2", "supersedes": self.row["settlement_id"]}
        self.append(fixed)
        report, output = self.check(0)
        self.assertIn("superseded=1", output)
        self.assertEqual(report["superseded"], 1)
        self.assertEqual(report["reconciliation"]["sample"]["actual"]["settled_n"], 1)
        self.assertEqual(self.ledger.read_bytes(), before + json_bytes(fixed))
        self.assertEqual(len(report["integrity"]["settlements"]), 2)

    def test_missing_predecessor_and_cycle_fail(self):
        first = self.row["settlement_id"]
        second = "EP1-sample-a-c2"
        self.append({**self.row, "settlement_id": second, "supersedes": first})
        report, output = self.check(1)
        self.assertIn("supersedes", " ".join(report["errors"]))
        self.assertIn("superseded=0", output)
        self.append({**self.row, "supersedes": second})
        report, _ = self.check(1)
        self.assertEqual(report["superseded"], 0)

    def test_invalid_correction_cannot_hide_an_error_in_its_parent(self):
        self.append({**self.row, "rule_ref": "wrong"})
        self.append({**self.row, "settlement_id": "EP1-sample-a-c2", "supersedes": self.row["settlement_id"],
                     "strategy_id": "missing", "rule_ref": "missing@" + self.row["strategy_version"]})
        report, _ = self.check(1)
        self.assertEqual(report["superseded"], 0)
        self.assertIn("rule_ref_mismatch", " ".join(report["errors"]))
        self.assertIn("missing strategy", " ".join(report["errors"]))

    def test_valid_chain_repairs_old_schema_and_keeps_all_fingerprints(self):
        first = {**self.row, "prices": "broken"}
        second = {**self.row, "settlement_id": "EP1-sample-a-c2", "supersedes": first["settlement_id"],
                  "window": None}
        third = {**self.row, "settlement_id": "EP1-sample-a-c3", "supersedes": second["settlement_id"]}
        for row in (first, second, third):
            self.append(row)
        report, _ = self.check(0)
        self.assertEqual(report["superseded"], 2)
        self.assertEqual(len(report["integrity"]["settlements"]), 3)
        self.ledger.write_bytes(json_bytes({**first, "prices": None}) + json_bytes(second) + json_bytes(third))
        report, _ = self.check(1)
        self.assertIn("prior record changed", " ".join(report["errors"]))

    def test_same_row_and_reason_codes_at_both_boundaries(self):
        for change, code in [
            ({"published_at": {"value": None, "proof": {}}}, "published_at_unpaired"),
            ({"rule_ref": "wrong"}, "rule_ref_mismatch"),
            ({"prices": 10}, "settlement_schema_invalid"),
            ({"verdict": "miss", "big": True}, "big_requires_hit"),
        ]:
            with self.subTest(code=code):
                row = {**self.row, **change}
                self.ledger.write_bytes(b"")
                self.ledger.chmod(0o600)
                with self.assertRaisesRegex(ValueError, code):
                    PrivateStore(self.root).write({**self.receipt, "settlement": row}, json_bytes, append=True)
                self.assertEqual(self.ledger.read_bytes(), b"")
                self.append(row)
                report, _ = self.check(1)
                self.assertIn(code, " ".join(report["errors"]))

    def test_imported_correction_keeps_frozen_counts_and_updates_effective_counts(self):
        strategy_path = self.root / "strategies/sample.json"
        strategy = json.loads(strategy_path.read_bytes())
        expected = {"settled_n": 1, "hit": 1, "miss": 0, "void": 0}
        strategy.update(step1_baseline=True, **expected)
        strategy["versions"][0].update(step1_counts=expected, counted_episodes=[1])
        strategy_path.write_bytes(json_bytes(strategy))
        first = {**self.row, "settlement_id": "EP1-sample-a", "origin": "imported"}
        self.append(first)
        self.check(0)
        self.append({**first, "settlement_id": "EP1-sample-a-i2", "supersedes": first["settlement_id"],
                     "big": False, "verdict": "unknown"})
        report, _ = self.check(0)
        summary = report["reconciliation"]["sample"]
        self.assertEqual(summary["frozen_step1"]["actual"], expected)
        self.assertEqual(summary["actual"], summary["effective"])
        self.assertEqual(summary["effective"]["settled_n"], 0)
        self.assertEqual(report["population"]["official"], 0)
        self.assertEqual(report["superseded"], 1)
