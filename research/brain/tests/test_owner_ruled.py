"""Offline owner rulings, with freshly hashed copies for each rejection."""

import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from test_settle import AFTER, PROGRAM, from_files, json_bytes, settle
from hypotheses import GateError, inventory
from hypothesis_scoring import SCORING, TURNOVER, score
from settlement_validation import SettlementValidationError, owner_errors, settlement_errors
from settle_store import PrivateStore
from storage import fingerprint


BRAIN = Path(__file__).resolve().parents[1]
WINDOW = {"start": "2025-02-03", "end": "2025-02-05"}
COMMON = {"source": "owner-ruled-card", "verdict_source": "recorded",
          "excluded_from_formal_model_alpha": True, "owner_ruling_id": "demo"}
EVIDENCE = {"recording_sha256": "a" * 64, "reveal_card_sha256": "b" * 64, "section": "demo"}
OUTCOMES = [("大中", "hit", True), ("中", "hit", False), ("失準", "miss", False), ("平手", "void", False)]


class OwnerRuledTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.ledger = self.root / "settlements.jsonl"
        self.roster = {**COMMON, "episode": "EP901", "reveal_episode": "EP903", "window": WINDOW, "calls": []}
        self.result = {**COMMON, "episode": "EP903", "call_episode": "EP901",
                       "price_window": WINDOW, "benchmark": "合成基準",
                       "recorded_evidence": EVIDENCE, "items": []}
        for i, (label, _, _) in enumerate(OUTCOMES):
            code = f"{i:04d}"
            name = f"合成股{i}"
            self.roster["calls"].append({"call_id": f"seat-{i}", "name": name, "code": code, "scored": True})
            self.result["items"].append({"call_id": f"seat-{i}", "stock": f"{name} {code}", "case_status": "closed",
                                         "verdict": label, "price_start": 100, "price_end": 103,
                                         "return_pct": 2.95, "excess_pp": -0.1})

    def spec(self, name, document):
        path = self.root / name
        raw = json_bytes(document)
        path.write_bytes(raw)
        return {"file": str(path), "ref": {"kind": "runtime_copy", "path": name,
                "mtime": AFTER.isoformat(), "sha256": hashlib.sha256(raw).hexdigest()}}

    def request(self, i=0):
        files = {"published_calls": self.spec("published-calls.json", self.roster),
                 "result": self.spec("owner-ruled-result.json", {"result": self.result})}
        claim = {"ep": 901, "call_id": f"seat-{i}", "stock_code": f"{i:04d}", "direction": "up",
                 "strategy_id": "s-demo", "strategy_version": None, "window": WINDOW,
                 "published_at": {"value": None, "proof": None}}
        return {"claim": claim, "podcast": {"owner_ruled": files}}

    def write(self, item):
        receipt = settle(from_files(item), None, AFTER, PROGRAM)
        return PrivateStore(self.root).write(receipt, json_bytes, append=True)

    def test_recorded_verdicts_and_evidence_without_price_source(self):
        for i, (_, expected, big) in enumerate(OUTCOMES):
            with self.subTest(expected=expected, big=big):
                item = self.request(i)
                files = item["podcast"]["owner_ruled"]
                receipt = self.write(item)
                row = receipt["settlement"]
                self.assertEqual((row["origin"], row["population"]), ("owner_ruled", "owner_ruled"))
                self.assertIs(row["excluded_from_formal_model_alpha"], True)
                self.assertEqual((receipt["status"], row["verdict"], row["big"]), (expected, expected, big))
                self.assertEqual(row["strategy_version"], "EP901 owner-ruled " + files["result"]["ref"]["sha256"][:12])
                self.assertEqual((row["prices"]["base"]["value"], row["prices"]["end"]["value"]), (100, 103))
                self.assertEqual((row["return_pct"], row["excess_pp"], row["benchmark"]), (2.95, -0.1, "合成基準"))
                self.assertEqual(receipt["market_evidence"], [])
                self.assertEqual(receipt["recorded_evidence"], EVIDENCE)
                self.assertEqual(receipt["owner_ruling_id"], "demo")
                self.assertEqual([r["episode"] for r in receipt["source_refs"]], ["EP901", "EP901"])
                self.assertEqual({r["sha256"] for r in receipt["source_refs"]},
                                 {v["ref"]["sha256"] for v in files.values()})

    def test_reveal_card_grade_in_row_and_evidence(self):
        for i, grade in enumerate(("inferred", "confirmed")):
            with self.subTest(grade=grade):
                evidence = {**EVIDENCE, "reveal_card_grade": grade}
                self.result["recorded_evidence"] = evidence
                receipt = self.write(self.request(i))
                self.assertEqual(receipt["recorded_evidence"], evidence)
                self.assertEqual(receipt["settlement"].get("reveal_card_grade"), grade)

    def test_legacy_row_bytes_without_reveal_card_grade(self):
        row = self.write(self.request())["settlement"]
        self.assertNotIn("reveal_card_grade", row)
        # SHA-256 of the complete JSONL line for this fixed request at 1ae48a1.
        self.assertEqual(hashlib.sha256(self.ledger.read_bytes()).hexdigest(),
                         "e5c0448c893056cfe1aab0b0933406552a2c757385036ffab17576e03dc247e1")

    def test_invalid_reveal_card_grade_never_appends(self):
        self.write(self.request())
        before = self.ledger.read_bytes()
        for grade in ("unknown", "", None, 1, False, [], {}):
            with self.subTest(grade=grade):
                self.result["recorded_evidence"] = {**EVIDENCE, "reveal_card_grade": grade}
                with self.assertRaises(SettlementValidationError) as caught:
                    self.write(self.request(1))
                self.assertEqual(caught.exception.codes, ["owner_ruled_invalid_card_grade"])
                self.assertEqual(self.ledger.read_bytes(), before)

    def test_reveal_card_grade_validation_on_existing_rows(self):
        row = self.write(self.request())["settlement"]
        for grade in ("unknown", None, []):
            with self.subTest(grade=grade):
                invalid = {**row, "reveal_card_grade": grade}
                self.assertIn("owner_ruled_invalid_card_grade", owner_errors(invalid))
                self.assertIn("settlement_schema_invalid", settlement_errors(invalid)[0])
        computed = {**row, "origin": "computed", "population": "official"}
        self.assertEqual(settlement_errors(computed), [])
        self.assertIn("owner_ruled_origin_mismatch", settlement_errors({**computed, "reveal_card_grade": "confirmed"}))

    def test_reject_missing_or_mismatched_episodes_before_writing(self):
        for doc, field, reason in [
            (self.roster, "episode", "owner_ruled_episode"),
            (self.result, "call_episode", "owner_ruled_call_episode"),
            (self.result, "episode", "owner_ruled_reveal_episode"),
            (self.roster, "reveal_episode", "owner_ruled_reveal_episode"),
        ]:
            original = doc[field]
            for value in ("EP902", None):
                with self.subTest(field=field, reason=reason, value=value):
                    if value is None:
                        del doc[field]
                    else:
                        doc[field] = value
                    with self.assertRaisesRegex(ValueError, reason):
                        self.write(self.request())
            doc[field] = original
        del self.roster["reveal_episode"], self.result["episode"]
        with self.assertRaisesRegex(ValueError, "owner_ruled_reveal_episode"):
            self.write(self.request())
        self.assertFalse(self.ledger.exists())
        self.assertFalse((self.root / "receipts").exists())

    def test_reject_stock_without_matching_name_before_writing(self):
        for stock in ("0000", "合成股1 0000"):
            with self.subTest(stock=stock):
                self.result["items"][0]["stock"] = stock
                with self.assertRaisesRegex(ValueError, "^owner_ruled_stock$"):
                    self.write(self.request())
        self.assertFalse(self.ledger.exists())
        self.assertFalse((self.root / "receipts").exists())

    def test_reject_each_mismatch_before_writing(self):
        for name in ("published_calls", "result"):
            for field, value in (("sha256", "0" * 64), ("mtime", None), ("path", "")):
                with self.subTest(name=name, field=field):
                    item = self.request()
                    item["podcast"]["owner_ruled"][name]["ref"][field] = value
                    code = "podcast_source_hash_mismatch" if field == "sha256" else "invalid_runtime_copy_ref"
                    with self.assertRaisesRegex(ValueError, code):
                        self.write(item)
        for doc in (self.roster, self.result):
            for field, value in (("source", "other"), ("verdict_source", "other"),
                                 ("excluded_from_formal_model_alpha", 1)):
                with self.subTest(document=list(doc)[-1], field=field):
                    original = doc[field]
                    doc[field] = value
                    with self.assertRaisesRegex(ValueError, "owner_ruled_" + field):
                        self.write(self.request())
                    doc[field] = original
        for entries, field, value, code in [
            (self.roster["calls"], "call_id", "other", "call"),
            (self.roster["calls"], "scored", 1, "scored"),
            (self.roster["calls"], "code", "0099", "code"),
            (self.result["items"], "call_id", "other", "item"),
            (self.result["items"], "stock", "合成股0 0099", "stock"),
            (self.result["items"], "case_status", "open", "case_status"),
            (self.result["items"], "verdict", "其他", "verdict"),
        ]:
            with self.subTest(code=code):
                original = entries[0][field]
                entries[0][field] = value
                with self.assertRaisesRegex(ValueError, "owner_ruled_" + code):
                    self.write(self.request())
                entries[0][field] = original
        self.assertFalse(self.ledger.exists())
        self.assertFalse((self.root / "receipts").exists())

    def test_cli_reports_rejection_code(self):
        path = self.root / "request.json"
        self.result["items"][0]["verdict"] = "其他"
        path.write_bytes(json_bytes(self.request()))
        proc = subprocess.run([sys.executable, str(BRAIN / "settle.py"), "--data-dir", str(self.root),
                               "--input", str(path), "--as-of", AFTER.isoformat()], capture_output=True, text=True)
        self.assertEqual(proc.returncode, 1)
        self.assertIn("owner_ruled_verdict", proc.stderr)
        self.assertIn("owner_ruled_verdict", json.loads(proc.stdout)["failures"][0]["codes"])
        self.assertFalse(self.ledger.exists())

    def test_open_window_and_duplicate_ids_never_append(self):
        receipt = settle(from_files(self.request()), None, AFTER.replace(day=4), PROGRAM)
        self.assertEqual(receipt["status"], "pending")
        self.assertIsNone(receipt["settlement"])
        for rows, reason in ((self.roster["calls"], "owner_ruled_call"), (self.result["items"], "owner_ruled_item")):
            rows.append(rows[0])
            with self.assertRaisesRegex(ValueError, reason):
                self.write(self.request())
            rows.pop()
        self.assertFalse(self.ledger.exists())

    def test_c_series_cannot_change_origin_or_stock(self):
        receipt = self.write(self.request())
        first = receipt["settlement"]
        for change in ({"origin": "computed"}, {"stock_code": "0099"}):
            with self.assertRaisesRegex(ValueError, "settlement_revision_identity_mismatch"):
                PrivateStore(self.root).write({**receipt, "settlement": {**first, **change}}, json_bytes, append=True)
        self.assertEqual(self.ledger.read_bytes(), json_bytes(first))

    def test_replay_correction_and_mixed_ledger_check(self):
        first = self.write(self.request())["settlement"]
        self.write(self.request())
        self.result["recorded_evidence"] = {**EVIDENCE, "reveal_card_grade": "inferred"}
        self.result["items"][0]["verdict"] = "失準"
        second = self.write(self.request())["settlement"]
        self.assertEqual(second.get("reveal_card_grade"), "inferred")
        self.write(self.request())
        self.assertEqual(first["settlement_id"], "EP901-seat-0-c1")
        self.assertEqual(second["settlement_id"], "EP901-seat-0-c2")
        self.assertEqual(second["supersedes"], first["settlement_id"])
        self.assertEqual(self.ledger.read_bytes(), json_bytes(first) + json_bytes(second))
        for change in ({"population": "official"}, {"excluded_from_formal_model_alpha": False},
                       {"inputs": {"source_refs": []}}, {"strategy_version": "demo", "rule_ref": "s-demo@demo"}):
            self.assertTrue(settlement_errors({**second, **change}))
        version = {"version": "demo", "first_ep": 1, "last_ep": None, "adopted_on": None,
                   "enabled_from": None, "disabled_on": None, "source_refs": [],
                   "contract": {"conditions": [], "params": {}, "data_sources": [], "settle_rule": None, "window": None}}
        strategy = {"schema": "brain-strategy/v1", "strategy_id": "s-demo", "name": "demo", "direction": "up",
                    "versions": [version], "status": "none", "sample_note": "樣本不足", "status_evidence": [],
                    "source_sha256": "0" * 64, "settled_n": 1, "hit": 1}
        (self.root / "strategies").mkdir()
        (self.root / "strategies/s-demo.json").write_bytes(json_bytes(strategy))
        imported = {"schema": "brain-settlement/v1", "settlement_id": "EP1-demo", "ep": "EP1", "call_id": "demo",
                    "strategy_id": "s-demo", "strategy_version": "demo", "stock_code": "0099", "direction": "up",
                    "origin": "imported", "published_at": {"value": None, "proof": None}, "window": WINDOW,
                    "prices": None, "excess_pp": None, "verdict": "hit", "rule_ref": "s-demo@demo",
                    "inputs_sha256": "0" * 64, "program": PROGRAM}
        with self.ledger.open("ab") as stream:
            stream.write(json_bytes(imported))
        check = [sys.executable, str(BRAIN / "brain.py"), "check", "--data-dir", str(self.root)]
        proc = subprocess.run(check, capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("superseded=1", proc.stdout)
        with self.ledger.open("ab") as stream:
            stream.write(json_bytes({**imported, "settlement_id": "EP1-extra", "call_id": "extra",
                                     "reveal_card_grade": "inferred"}))
        proc = subprocess.run(check, capture_output=True, text=True)
        self.assertEqual(proc.returncode, 1, proc.stdout + proc.stderr)
        report = json.loads((self.root / "receipts" / proc.stderr.split("receipt: ")[-1].strip()).read_bytes())
        self.assertIn("owner_ruled_origin_mismatch", " ".join(report["errors"]))

    def test_owner_ruling_cannot_supply_an_official_difference(self):
        row = self.write(self.request())["settlement"]
        kind = "candidate_pool_verdict_differs"
        prior = {"candidate_difference_counts": {kind: 1}, "candidate_differences": [
            {"kind": kind, "settlement_id": row["settlement_id"], "ep": row["ep"], "stock_code": row["stock_code"]}],
            "integrity": {"settlements": [[row["settlement_id"], fingerprint(row)]]}}
        with self.assertRaisesRegex(GateError, "imported official seat"):
            inventory(prior, [row])

    def test_owner_ruling_cannot_replace_a_paired_observation(self):
        seat = {"episode": 901, "stock_code": "0000", "strategy_id": "s-demo", TURNOVER: 4}
        arm = {"status": "issued", "produced_at": "2025-01-01T00:00:00Z", "ref": "demo", "seats": [seat]}
        week = {"start": "2025-02-03T00:00:00Z", "end": "2025-02-05T00:00:00Z",
                "rule_version": "demo", "arms": {"scan": arm, "official": arm}}
        design = {"kind": "institutional_flow", "registered_at": {"value": "2025-01-02T00:00:00Z"},
                  "frozen": {"test_cases": [week], "baseline_version": "old", "scoring": SCORING,
                             "change": {"scan": "old", "official": "new"}}}
        observations = [{**seat, "start": week["start"], "arm": name, "rule_version": "demo",
                         "verdict": "hit"} for name in week["arms"]]
        baseline = score(design, observations, set())
        extra = {**observations[1], "population": "owner_ruled", "origin": "owner_ruled"}
        self.assertEqual(score(design, observations + [extra], set()), baseline)
        with self.assertRaisesRegex(GateError, "missing observation"):
            score(design, [observations[0], extra], set())
