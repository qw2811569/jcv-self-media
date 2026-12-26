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
                self.assertEqual(manifest["tool_commit_proof"], "git")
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

    def test_conflicting_snapshot_keeps_every_original_byte(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            candidates = root / "list"
            candidates.write_text("9991\n")
            argv = ["--home", str(root / "home"), "evidence", "--candidates", str(candidates),
                    "--as-of", "2026-10-08", "--market-dir", str(root / "market"), "--json"]
            def collect():
                out = io.StringIO()
                with contextlib.redirect_stdout(out):
                    status = rk.main(argv, pins_path=None)
                return status, out.getvalue()
            self.assertEqual(collect()[0], 3)
            folder = root / "market/cards/2026-10-08"
            original = {p.name: p.read_bytes() for p in folder.glob("*.json")}
            candidates.write_text("9992\n9991\n")
            status, raw = collect()
            self.assertEqual(status, 2)
            self.assertIn("market_evidence_snapshot_conflict", raw)
            self.assertEqual(original, {p.name: p.read_bytes() for p in folder.glob("*.json")})
            # Existing card changed while the existing scan is byte-identical.
            path = folder / "9991.json"
            old = json.loads(original[path.name])
            old["body"]["name"] = "合成變更"
            path.write_text(json.dumps(old))
            candidates.write_text("9991\n")
            changed = path.read_bytes()
            status, raw = collect()
            self.assertEqual(status, 2)
            self.assertIn("market_evidence_snapshot_conflict", raw)
            self.assertEqual(changed, path.read_bytes())

    def test_tool_commit_rejects_untracked_or_dirty_installation(self):
        from relaylib.common import RelayError
        from relaylib.market import evidence
        import subprocess
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            relay = root / "research/relay"
            module = relay / "relaylib/market/evidence.py"
            module.parent.mkdir(parents=True)
            module.write_text("# synthetic\n")
            (relay / "rk.py").write_text("# synthetic\n")
            def git(*args):
                return subprocess.check_output(["git", "-C", str(root), *args], text=True).strip()
            git("init", "-q")
            with patch.object(evidence, "__file__", str(module)):
                with self.assertRaises(RelayError):
                    evidence.tool_commit()
                git("add", "research")
                git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                    "commit", "-qm", "Synthetic program")
                self.assertEqual(evidence.tool_commit(), (git("rev-parse", "HEAD"), "git"))
                module.write_text("# changed\n")
                with self.assertRaises(RelayError):
                    evidence.tool_commit()

    def test_duplicate_candidates_and_changed_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            path = root / "candidates"
            path.write_text("9991\n9991\n")
            argv = ["--home", str(root / "home"), "evidence", "--candidates", str(path), "--as-of",
                    "2026-10-08", "--market-dir", str(root / "market"), "--json"]
            with contextlib.redirect_stdout(io.StringIO()) as out:
                self.assertEqual(rk.main(argv, pins_path=None), 2)
                self.assertIn("invalid_candidate_code", out.getvalue())
            path.write_text("9991\n")
            run_card = card.run
            def change_scan(args, **kwargs):
                raw, status = run_card(args, **kwargs)
                if args.command == "scan":
                    table = json.loads(raw)
                    table["rows"][0]["card_sha256"] = "f" * 64
                    raw = json.dumps(table)
                return raw, status
            with patch.object(card, "run", side_effect=change_scan), contextlib.redirect_stdout(io.StringIO()) as out:
                self.assertEqual(rk.main(argv, pins_path=None), 2)
                self.assertIn("market_cache_changed", out.getvalue())
            self.assertFalse((root / "market/cards/2026-10-08/9991.json").exists())

    def test_no_git_install_uses_exact_release_directory_or_exits_three(self):
        from relaylib.market import evidence
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp).resolve()
            releases = home / ".local/share/rk"
            sha = "a" * 40
            install = releases / sha
            module = install / "relaylib/market/evidence.py"
            module.parent.mkdir(parents=True)
            module.touch()
            (install / "rk.py").touch()
            (releases / "current").symlink_to(install)
            through_current = releases / "current/relaylib/market/evidence.py"
            with patch.object(Path, "home", return_value=home), patch.object(evidence, "__file__", str(through_current)):
                self.assertEqual(evidence.tool_commit(), (sha, "install_dir"))
            invalid = home / sha / "relaylib/market/evidence.py"
            with patch.object(evidence, "__file__", str(invalid)), contextlib.redirect_stdout(io.StringIO()) as out:
                status = rk.main(["evidence", "--candidates", str(home / "list"), "--as-of", "2026-10-08", "--json"])
                self.assertEqual(status, 3)
                self.assertIn("market_tool_commit_unknown", out.getvalue())

    def test_as_of_today_yesterday_and_timestamp(self):
        import datetime as dt
        from relaylib.market import evidence
        tz = dt.timezone(dt.timedelta(hours=8))
        today_now = dt.datetime(2026, 10, 8, 19, 0, 0, tzinfo=tz)
        tomorrow_now = dt.datetime(2026, 10, 9, 19, 0, 0, tzinfo=tz)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            candidates = root / "candidates"
            candidates.write_text("9991\n")

            def invoke(as_of_arg, clock_dt, label):
                market = root / ("market-" + label)
                out = io.StringIO()
                with contextlib.redirect_stdout(out), patch.object(
                        evidence, "tool_commit", return_value=("a" * 40, "git")):
                    rk.main(["--home", str(root / "home"), "evidence", "--candidates", str(candidates),
                             "--as-of", as_of_arg, "--market-dir", str(market), "--json"],
                            pins_path=None, market_clock=lambda: clock_dt)
                return out.getvalue(), market

            raw_today, m_today = invoke("2026-10-08", today_now, "today")
            manifest = json.loads(raw_today)
            self.assertEqual(manifest["as_of"], "2026-10-08")
            with patch.object(sys, "path", [str(AREA.parent / "scripts" / "research"), *sys.path]):
                from json_schema_subset import Validator
            validator = Validator(json.loads((AREA / "schema/rk-evidence-v1.json").read_bytes()))
            self.assertEqual(validator.errors(manifest), [])
            saved = m_today / "cards" / "2026-10-08" / "9991.json"
            self.assertTrue(saved.is_file())
            self.assertEqual(json.loads(saved.read_bytes())["body"]["as_of"], "2026-10-08T23:59:59+08:00")

            raw_yday, _ = invoke("2026-10-08", tomorrow_now, "yday")
            self.assertEqual(json.loads(raw_yday)["as_of"], "2026-10-08")
            self.assertEqual(raw_today, raw_yday)

            raw_exp, _ = invoke("2026-10-08T18:00+08:00", today_now, "exp")
            self.assertEqual(json.loads(raw_exp)["as_of"], "2026-10-08T18:00+08:00")
