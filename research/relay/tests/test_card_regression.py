from contextlib import redirect_stdout
from io import StringIO
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "regression"))
import card_regression as regression


def counts(as_of, later_snapshot=0, none=0):
    return {"as_of": as_of, "later_snapshot": later_snapshot, "none": none}


class RegressionTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.rows = [("2026-09-29T18:00:00+08:00", "3")]
        self.args = ["--name", "september", "--market-dir", str(self.root)]
        self.record = ["record", *self.args, "--codes", "0001,0002",
                       "--as-of", "2026-09-29T18:00:00+08:00"]
        self.path = self.root / "regression/september/manifest.json"
        self.missing = []
        self.verify = ["verify", *self.args]

    def card(self, code, as_of, root):
        self.assertEqual(root, self.root)
        inputs = [row for row in self.rows if row[0] <= as_of] if code == "0001" else []
        indicator = {"id": "short.inst_streak", "value": inputs[-1][1] if inputs else None}
        body = {"code": code, "as_of": as_of, "inputs_sha256": regression.jsjson.fingerprint(inputs),
                "missing": self.missing if code == "0001" else [],
                "directions": [], "sections": {"short": [indicator], "swing": [], "medium": []}}
        return {"schema": "rk-card/v1", "body": body,
                "card_sha256": regression.jsjson.fingerprint(body), "meta": {"generated_at": len(self.rows)}}

    def invoke(self, args, producer=None):
        stream = StringIO()
        with redirect_stdout(stream):
            status = regression.main(args, producer or self.card)
        for word in "買進 賣出 推薦 建議 加碼 減碼 目標價 進場 出場 停損 停利".split():
            self.assertNotIn(word, stream.getvalue())
        return status, json.loads(stream.getvalue())

    def invoke_offline(self, args, first_exit, stdout=None):
        def run(command, **kwargs):
            code, as_of = command[3], command[5]
            raw = json.dumps(self.card(code, as_of, self.root)).encode()
            if code == "0001":
                return subprocess.CompletedProcess(command, first_exit, raw if stdout is None else stdout)
            return subprocess.CompletedProcess(command, 0, raw)

        with patch.object(subprocess, "run", side_effect=run):
            return self.invoke(args, regression.offline_card)

    def test_industry_basis_counts_and_legacy_comparison(self):
        def produce(code, as_of, root):
            card = self.card(code, as_of, root)
            body = card["body"]
            if code == "0002":
                body["industry_basis"] = {"basis": "later_snapshot", "snapshot_date": "2026-10-03"}
            if code == "0003":
                body["missing"] = [{"dataset": "industry_index", "reason": "no_data"}]
            else:
                body["sections"]["swing"].append({"id": "swing.relative_industry_index",
                                                   "inputs": [{"dataset": "industry_index", "code": "IND_A"}]})
            card["card_sha256"] = regression.jsjson.fingerprint(body)
            card["card_exit"] = 3 if body["missing"] else 0
            return card

        args = [arg if arg != "0001,0002" else "0001,0002,0003" for arg in self.record]
        self.assertEqual(self.invoke(args, produce), (0, {"recorded": 3, "by_industry_basis": counts(1, 1, 1)}))
        manifest = json.loads(self.path.read_bytes())
        self.assertEqual([entry["industry_basis"] for entry in manifest["cards"]], ["as_of", "later_snapshot", "none"])
        clean = {"checked": 3, "changed": [], "by_industry_basis": counts(1, 1, 1)}
        self.assertEqual(self.invoke(self.verify, produce), (0, clean))
        manifest["cards"][1]["industry_basis"] = "as_of"
        self.path.write_text(json.dumps(manifest))
        change = {"code": "0002", "indicators": [], "fields": ["industry_basis"]}
        self.assertEqual(self.invoke(self.verify, produce), (3, dict(clean, changed=[change])))
        for entry in manifest["cards"]:
            del entry["industry_basis"]
        baseline = json.dumps(manifest)
        self.path.write_text(baseline)
        self.assertEqual(self.invoke(self.verify, produce), (0, clean))
        self.assertEqual(self.path.read_text(), baseline)
        self.rows[0] = (self.rows[0][0], "4")
        status, report = self.invoke(self.verify, produce)
        self.assertEqual(status, 3)
        self.assertEqual(report["changed"][0]["fields"], ["card_sha256", "inputs_sha256"])

    def test_industry_source_error_without_index_input_counts_as_none(self):
        self.missing = [{"dataset": "industry_index", "reason": "market_source_error"}]
        self.assertEqual(self.invoke_offline(self.record, 3), (0, {"recorded": 2, "by_industry_basis": counts(0, none=2)}))
        entry = json.loads(self.path.read_bytes())["cards"][0]
        self.assertEqual(entry["industry_basis"], "none")
        self.assertEqual(entry["missing"], self.missing)
        self.assertEqual(self.invoke_offline(self.verify, 3),
                         (0, {"checked": 2, "changed": [], "by_industry_basis": counts(0, none=2)}))

    def test_later_classification_without_index_input_counts_as_none(self):
        card = self.card("0001", self.record[-1], self.root)
        body = card["body"]
        body["industry_basis"] = {"basis": "later_snapshot", "snapshot_date": "2026-10-03"}
        body["missing"] = [{"dataset": "industry_index", "reason": "not_fetched"}]
        body["sections"]["swing"].append({"id": "swing.relative_industry_index",
                                         "inputs": [{"dataset": "price_adj", "code": "0001"}]})
        card["card_sha256"] = regression.jsjson.fingerprint(body)
        entry = regression.card_entry("0001", self.record[-1], card)
        self.assertEqual(entry.get("industry_basis"), "none")

    def test_missing_index_value_with_input_is_still_classified(self):
        card = self.card("0001", self.record[-1], self.root)
        body = card["body"]
        body["missing"] = [{"dataset": "industry_index", "reason": "no_data"}]
        body["sections"]["swing"].append({"id": "swing.relative_industry_index", "missing": "no_data",
                                          "inputs": [{"dataset": "industry_index", "code": "IND_A"}]})
        card["card_sha256"] = regression.jsjson.fingerprint(body)
        entry = regression.card_entry("0001", self.record[-1], card)
        self.assertEqual(entry.get("industry_basis"), "as_of")

    def test_missing_card_round_trip_and_receipts(self):
        expected = [{"dataset": "daytrade", "reason": "not_fetched"},
                    {"dataset": "daytrade", "reason": "source_missing"},
                    {"dataset": "industry_index", "reason": "no_data"}]
        self.missing = [expected[2], expected[1], dict(expected[0], count=5), expected[0]]
        self.assertEqual(self.invoke_offline(self.record, 3), (0, {"recorded": 2, "by_industry_basis": counts(0, none=2)}))
        manifest = json.loads(self.path.read_bytes())
        self.assertEqual(manifest["schema"], "rk-card-regression/v1")
        first, second = manifest["cards"]
        self.assertEqual((first["missing"], first["card_exit"]), (expected, 3))
        self.assertEqual((second["missing"], second["card_exit"]), ([], 0))
        self.assertEqual(self.invoke_offline(self.verify, 3), (0, {"checked": 2, "by_industry_basis": counts(0, none=2), "changed": []}))
        receipts = [json.loads(item.read_bytes()) for item in (self.root / "receipts").glob("*.json")]
        self.assertCountEqual([item["action"] for item in receipts], ["record", "verify"])
        for item in receipts:
            self.assertEqual([card["missing"] for card in item["cards"]], [expected, []])

    def test_changed_missing_and_exit_only(self):
        self.missing = [{"dataset": "industry_index", "reason": "no_data"},
                        {"dataset": "daytrade", "reason": "not_fetched"}]
        self.assertEqual(self.invoke_offline(self.record, 3)[0], 0)
        self.assertEqual(self.invoke_offline(self.verify, 0), (3, {"checked": 2, "by_industry_basis": counts(0, none=2), "changed": [
            {"code": "0001", "indicators": [], "fields": ["card_exit"]}]}))
        self.missing.pop()
        self.assertEqual(self.invoke_offline(self.verify, 3), (3, {"checked": 2, "by_industry_basis": counts(0, none=2), "changed": [
            {"code": "0001", "indicators": [], "fields": ["card_sha256", "missing"]}]}))

    def test_invalid_exit_three_and_other_failures(self):
        bad = self.card("0001", self.record[-1], self.root)
        bad["card_sha256"] = "0" * 64
        for raw in (b"", b"{}", json.dumps(bad).encode()):
            with self.subTest(raw=raw):
                self.assertEqual(self.invoke_offline(self.record, 3, raw), (3, {"error": "offline_card_failed"}))
                self.assertFalse(self.path.exists())
        for status in (2, 42, 43):
            with self.subTest(status=status):
                self.assertEqual(self.invoke_offline(self.record, status), (status, {"error": "offline_card_failed"}))
                self.assertFalse(self.path.exists())
        self.assertEqual(self.invoke(self.record)[0], 0)
        self.assertEqual(self.invoke_offline(self.verify, 3, b""), (3, {"checked": 2, "by_industry_basis": counts(0, none=1), "changed": [
            {"code": "0001", "missing": "card"}]}))

    def test_legacy_manifest_defaults_without_rewriting(self):
        self.assertEqual(self.invoke(self.record)[0], 0)
        manifest = json.loads(self.path.read_bytes())
        for entry in manifest["cards"]:
            entry.pop("missing", None)
            entry.pop("card_exit", None)
            entry.pop("industry_basis", None)
        baseline = regression.jsjson.canonical(manifest) + "\n"
        self.path.write_text(baseline)
        self.assertEqual(self.invoke(self.verify), (0, {"checked": 2, "by_industry_basis": counts(0, none=2), "changed": []}))
        self.assertEqual(self.path.read_text(), baseline)
        receipts = [json.loads(item.read_bytes()) for item in (self.root / "receipts").glob("*.json")]
        receipt = next(item for item in receipts if item["action"] == "verify")
        self.assertEqual(receipt["manifest_sha256"], regression.sha256(baseline))
        self.assertEqual(receipt["cards"][0]["missing"], [])

    def test_cutoff_and_changed_indicator(self):
        self.assertEqual(self.invoke(self.record), (0, {"recorded": 2, "by_industry_basis": counts(0, none=2)}))
        path = self.path
        baseline = path.read_bytes()
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(path.parent.stat().st_mode & 0o777, 0o700)
        self.rows.append(("2026-09-29T18:00:01+08:00", "9"))
        self.assertEqual(self.invoke(self.verify), (0, {"checked": 2, "by_industry_basis": counts(0, none=2), "changed": []}))
        self.rows[0] = (self.rows[0][0], "4")
        status, report = self.invoke(self.verify)
        self.assertEqual(status, 3)
        self.assertEqual(report["changed"], [{"code": "0001", "indicators": ["short.inst_streak"],
                                               "fields": ["card_sha256", "inputs_sha256"]}])
        self.assertEqual(self.invoke(self.record)[0], 3)
        self.assertEqual(path.read_bytes(), baseline)
        receipts = [json.loads(item.read_bytes()) for item in (self.root / "receipts").glob("*.json")]
        self.assertIn(("verify", 3), [(item["action"], item["exit_code"]) for item in receipts])

    def test_offline_subprocess_forwards_cutoff_and_root(self):
        as_of = self.record[-1]
        raw = json.dumps(self.card("0001", as_of, self.root)).encode()
        with patch.object(subprocess, "run", return_value=subprocess.CompletedProcess([], 0, raw)) as call:
            result = regression.offline_card("0001", as_of, self.root)
        self.assertEqual(result["body"]["code"], "0001")
        self.assertEqual(call.call_args.args[0][2:], ["card", "0001", "--as-of", as_of, "--offline", "--json"])
        self.assertEqual(call.call_args.kwargs["env"]["RK_MARKET_DIR"], str(self.root))

    def test_bad_card_or_missing_data_cannot_create_baseline(self):
        def wrong(code, as_of, root):
            return self.card("0002", as_of, root)

        def missing(code, as_of, root):
            raise subprocess.CalledProcessError(3, "rk")

        self.assertEqual(self.invoke(self.record, wrong)[0], 2)
        self.assertEqual(self.invoke(self.record, missing)[0], 3)
        self.assertFalse(self.path.exists())

    def test_git_symlink_and_name_escape(self):
        (self.root / ".git").mkdir()
        self.assertEqual(self.invoke(self.record)[0], 2)
        (self.root / ".git").rmdir()
        (self.root / "alias").symlink_to(self.root)
        for old, new in ((str(self.root), str(self.root / "alias")), ("september", "../escape")):
            self.assertEqual(self.invoke([new if arg == old else arg for arg in self.record])[0], 2)
        self.assertFalse((self.root / "regression").exists())


if __name__ == "__main__":
    unittest.main()
