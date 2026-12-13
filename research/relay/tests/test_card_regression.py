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


class RegressionTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.rows = [("2026-09-29T18:00:00+08:00", "3")]
        self.args = ["--name", "september", "--market-dir", str(self.root)]
        self.record = ["record", *self.args, "--codes", "9991,9992",
                       "--as-of", "2026-09-29T18:00:00+08:00"]
        self.verify = ["verify", *self.args]

    def card(self, code, as_of, root):
        self.assertEqual(root, self.root)
        inputs = [row for row in self.rows if row[0] <= as_of] if code == "9991" else []
        indicator = {"id": "short.inst_streak", "value": inputs[-1][1] if inputs else None}
        body = {"code": code, "as_of": as_of, "inputs_sha256": regression.jsjson.fingerprint(inputs),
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

    def test_cutoff_and_changed_indicator(self):
        self.assertEqual(self.invoke(self.record), (0, {"recorded": 2}))
        path = self.root / "regression/september/manifest.json"
        baseline = path.read_bytes()
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(path.parent.stat().st_mode & 0o777, 0o700)
        self.rows.append(("2026-09-29T18:00:01+08:00", "9"))
        self.assertEqual(self.invoke(self.verify), (0, {"checked": 2, "changed": []}))
        self.rows[0] = (self.rows[0][0], "4")
        status, report = self.invoke(self.verify)
        self.assertEqual(status, 3)
        self.assertEqual(report["changed"], [{"code": "9991", "indicators": ["short.inst_streak"],
                                               "fields": ["card_sha256", "inputs_sha256"]}])
        self.assertEqual(self.invoke(self.record)[0], 3)
        self.assertEqual(path.read_bytes(), baseline)
        receipts = [json.loads(item.read_bytes()) for item in (self.root / "receipts").glob("*.json")]
        self.assertIn(("verify", 3), [(item["action"], item["exit_code"]) for item in receipts])

    def test_offline_subprocess_forwards_cutoff_and_root(self):
        as_of = self.record[-1]
        raw = json.dumps(self.card("9991", as_of, self.root)).encode()
        with patch.object(subprocess, "run", return_value=subprocess.CompletedProcess([], 0, raw)) as call:
            result = regression.offline_card("9991", as_of, self.root)
        self.assertEqual(result["body"]["code"], "9991")
        self.assertEqual(call.call_args.args[0][2:], ["card", "9991", "--as-of", as_of, "--offline", "--json"])
        self.assertEqual(call.call_args.kwargs["env"]["RK_MARKET_DIR"], str(self.root))

    def test_bad_card_or_missing_data_cannot_create_baseline(self):
        def wrong(code, as_of, root):
            return self.card("9992", as_of, root)

        def missing(code, as_of, root):
            raise subprocess.CalledProcessError(3, "rk")

        self.assertEqual(self.invoke(self.record, wrong)[0], 2)
        self.assertEqual(self.invoke(self.record, missing)[0], 3)
        self.assertFalse((self.root / "regression/september/manifest.json").exists())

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
