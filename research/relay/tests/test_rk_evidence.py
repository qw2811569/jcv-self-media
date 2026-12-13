"""Offline evidence collection through the installed CLI entry point."""

import contextlib
import hashlib
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

AREA = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AREA))
import rk
from relaylib import jsjson
from relaylib.market import card


class EvidenceTests(unittest.TestCase):
    def test_replay_with_missing_datasets(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            candidates = root / "candidates"
            candidates.write_text("9991 合成甲\n9992\n")
            argv = ["--home", str(root / "home"), "evidence", "--candidates", str(candidates),
                    "--as-of", "2026-10-08", "--market-dir", str(root / "market"), "--json"]
            previous = None
            for _ in range(2):
                stream = io.StringIO()
                with contextlib.redirect_stdout(stream), patch.object(card, "run", wraps=card.run) as spy:
                    status = rk.main(argv, pins_path=None)
                self.assertEqual(status, 3, stream.getvalue())
                calls = [call.args[0] for call in spy.call_args_list]
                self.assertEqual([a.command for a in calls], ["card", "card", "scan"])
                self.assertTrue(all(a.offline for a in calls))
                raw = stream.getvalue()
                self.assertIsNone(card.BANNED.search(raw))
                if previous is not None:
                    self.assertEqual(raw, previous)
                previous = raw
                manifest = json.loads(raw)
                self.assertEqual(manifest["schema"], "rk-evidence/v1")
                self.assertEqual(manifest["as_of"], "2026-10-08")
                with patch.object(sys, "path", [str(AREA.parent / "scripts" / "research"), *sys.path]):
                    from json_schema_subset import Validator
                validator = Validator(json.loads((AREA / "schema/rk-evidence-v1.json").read_bytes()))
                self.assertEqual(validator.errors(manifest), [])
                self.assertRegex(manifest["tool_commit"], r"^[0-9a-f]{40}$")
                self.assertEqual([row["code"] for row in manifest["cards"]], ["9991", "9992"])
                for row in manifest["cards"]:
                    self.assertEqual(row["exit_code"], 3)
                    self.assertTrue(row["missing_datasets"])
                    path = root / "market" / "cards" / manifest["as_of"] / (row["code"] + ".json")
                    self.assertEqual(row["path"], path.relative_to(root / "market").as_posix())
                    self.assertEqual(path.stat().st_mode & 0o777, 0o600)
                    data = json.loads(path.read_bytes())
                    self.assertEqual(row["card_sha256"], jsjson.fingerprint(data["body"]))
                    self.assertEqual(set(row["missing_datasets"]), {g["dataset"] for g in data["body"]["missing"]})
                scan = path.parent / "scan.json"
                self.assertEqual(scan.stat().st_mode & 0o777, 0o600)
                self.assertEqual(hashlib.sha256(scan.read_bytes()).hexdigest(), manifest["scan_sha256"])
