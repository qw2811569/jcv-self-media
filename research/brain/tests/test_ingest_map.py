"""Synthetic v3 judgments through the public brain CLI."""

import copy
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

BRAIN = Path(__file__).resolve().parents[1] / "brain.py"
DATE = "2026-12-10"
VALID = "2027-03-31"
EXPIRED = "2026-11-14"
WORDS = "買進 賣出 推薦 建議 加碼 減碼 目標價 進場 出場 停損 停利".split()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def save(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    raw = json.dumps(obj, ensure_ascii=False, indent=2).encode()
    path.write_bytes(raw)
    path.chmod(0o600)
    return sha(raw)


class IngestMapTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.judgment = self.root / "judgment/sample.json"
        self.approval = self.root / "approvals/sample.json"
        self.manifest_path = self.root / "evidence.json"
        self.ledger = self.root / "ledger"
        self.card = self.root / "market/cards" / DATE / "0001.json"
        self.body = {"code": "0001", "as_of": DATE + "T23:59:59+08:00",
                     "missing": [{"dataset": "price", "reason": "not_fetched"}]}
        self.digest = sha(json.dumps(self.body, sort_keys=True, separators=(",", ":")).encode())
        save(self.card, {"schema": "rk-card/v1", "body": self.body, "card_sha256": self.digest})
        self.manifest = {"schema": "rk-evidence/v1", "as_of": DATE, "tool_commit": "a" * 40,
                         "scan_sha256": "b" * 64, "cards": [{"code": "0001", "path": "cards/" + DATE + "/0001.json",
                         "card_sha256": self.digest, "missing_datasets": ["price"], "exit_code": 3}]}
        self.manifest_sha = save(self.manifest_path, self.manifest)
        self.direction = {"id": 7, "representative": {"code": "0001"}, "members": ["0002"],
                          "factors": {k: {"level": 1, "reason": "合成", "validUntil": VALID}
                                      for k in "漲缺財轉"},
                          "valuation": {"method": "pe", "validUntil": VALID},
                          "evidence": {"code": "0001", "horizon": "swing", "cardSha256": self.digest,
                                       "missingDatasets": ["price"]}}
        self.bundle = {"schema": "imap.judgment/v3", "bundleId": "sample",
                       "evidenceList": {"schema": "rk-evidence/v1", "sha256": self.manifest_sha,
                                        "asOf": DATE, "toolCommit": "a" * 40},
                       "directions": [self.direction]}
        self.write_signed()

    def write_signed(self, decided="2026-12-11"):
        digest = save(self.judgment, self.bundle)
        save(self.approval, {"schema": "imap.approval/v1", "status": "adopted",
                             "bundleSha256": digest, "decidedAt": decided})

    def cli(self, *extra, approved=True):
        cmd = [sys.executable, str(BRAIN), "claims", "ingest-map", "--judgment", str(self.judgment),
               "--evidence", str(self.manifest_path), "--market-dir", str(self.root / "market"),
               "--data-dir", str(self.ledger), *extra]
        if approved:
            cmd.extend(["--approval", str(self.approval)])
        run = subprocess.run(cmd, capture_output=True, text=True)
        for word in WORDS:
            self.assertNotIn(word, run.stdout + run.stderr)
        return run.returncode, run.stdout + run.stderr

    def rows(self):
        return [json.loads(line) for line in (self.ledger / "claims.jsonl").read_bytes().splitlines()]

    def rejected(self, expected, *extra, approved=True):
        status, output = self.cli(*extra, approved=approved)
        self.assertEqual(status, 3, output)
        self.assertIn(expected, output)
        self.assertFalse((self.ledger / "claims.jsonl").exists())

    def twenty_directions(self, expired):
        directions = []
        for ident in range(1, 21):
            direction = copy.deepcopy(self.direction)
            direction["id"] = ident
            if ident <= expired:
                for cell in [*direction["factors"].values(), direction["valuation"]]:
                    cell["validUntil"] = EXPIRED
            directions.append(direction)
        self.bundle["directions"] = directions
        self.write_signed()

    def test_seventeen_expired_directions_preserve_entire_ledger(self):
        self.direction["id"] = 21
        self.write_signed()
        self.assertEqual(self.cli()[0], 0)

        def snapshot():
            return {p.relative_to(self.ledger): p.read_bytes()
                    for p in self.ledger.rglob("*") if p.is_file()}

        before = snapshot()
        self.twenty_directions(expired=17)
        status, output = self.cli()
        self.assertEqual(status, 3, output)
        result = json.loads(output)
        self.assertEqual(result["added"], 0)
        self.assertCountEqual(result["issues"], [
            {"direction_id": ident, "reason": "valid_until_before_as_of", "cell": name,
             "valid_until": EXPIRED}
            for ident in range(1, 18) for name in (*"漲缺財轉", "valuation")])
        self.assertEqual(snapshot(), before)

    def test_twenty_valid_directions_write_only_factor_claims(self):
        self.twenty_directions(expired=0)
        status, output = self.cli()
        self.assertEqual(status, 0, output)
        self.assertEqual(json.loads(output), {"added": 80, "issues": []})
        self.assertCountEqual([row["source_ref"]["key"] for row in self.rows()],
                              [f"{i}/{k}" for i in range(1, 21) for k in "漲缺財轉"])

    def test_staging_accepts_as_of_day_and_ignores_catalyst(self):
        self.ledger.mkdir(mode=0o700)
        (self.ledger / ".staging").touch()
        self.direction["catalyst"] = {"validUntil": EXPIRED}
        self.direction["valuation"]["validUntil"] = DATE
        self.direction["factors"]["漲"]["validUntil"] = DATE
        self.write_signed()
        status, output = self.cli("--allow-dry-run", approved=False)
        self.assertEqual(status, 0, output)
        self.assertEqual(json.loads(output), {"added": 4, "issues": []})
        self.direction["valuation"]["validUntil"] = EXPIRED
        self.write_signed()
        status, output = self.cli("--allow-dry-run", approved=False)
        self.assertEqual(status, 3, output)
        self.assertEqual(json.loads(output), {"added": 0, "issues": [
            {"direction_id": 7, "reason": "valid_until_before_as_of",
             "cell": "valuation", "valid_until": EXPIRED}]})
        self.assertEqual(len(self.rows()), 4)

    def assert_invalid_cell(self, name, reason, day, *extra):
        status, output = self.cli(*extra)
        self.assertEqual(status, 3, output)
        self.assertEqual(json.loads(output), {"added": 0, "issues": [
            {"direction_id": 7, "reason": reason, "cell": name, "valid_until": day}]})
        self.assertFalse(self.ledger.exists())

    def test_single_expired_factor_or_valuation(self):
        for name, cell in (("財", self.direction["factors"]["財"]), ("valuation", self.direction["valuation"])):
            with self.subTest(name=name):
                cell["validUntil"] = EXPIRED
                self.write_signed()
                self.assert_invalid_cell(name, "valid_until_before_as_of", EXPIRED)
                cell["validUntil"] = VALID

    def test_missing_or_malformed_valid_until_never_echoes_input(self):
        for value in (None, 20270331, "20270331", "2027-02-29", "2027-3-1", str(self.root), "原文"):
            with self.subTest(value=value):
                self.direction["factors"]["轉"]["validUntil"] = value
                self.write_signed()
                self.assert_invalid_cell("轉", "valid_until_missing", None)
        self.direction["factors"]["轉"]["validUntil"] = VALID
        del self.direction["valuation"]["validUntil"]
        self.write_signed()
        self.assert_invalid_cell("valuation", "valid_until_missing", None)

    def test_valid_until_includes_taipei_approval_day(self):
        self.direction["factors"]["缺"]["validUntil"] = "2026-12-11"
        self.write_signed("2026-12-11T16:00:00Z")
        self.assert_invalid_cell("缺", "valid_until_before_approval", "2026-12-11")
        self.write_signed("2026-12-11T15:59:59Z")
        status, output = self.cli()
        self.assertEqual(status, 0, output)
        self.assertEqual(json.loads(output), {"added": 4, "issues": []})

    def test_approved_partial_card_four_claims_and_replay(self):
        status, output = self.cli()
        self.assertEqual(status, 0, output)
        original = (self.ledger / "claims.jsonl").read_bytes()
        rows = self.rows()
        self.assertEqual(len(rows), 4)
        for row in rows:
            self.assertEqual(row["schema"], "brain-claim/v1")
            self.assertEqual(row["stock_codes"], ["0001"])
            self.assertEqual(row["evidence"]["horizon"], "swing")
            self.assertEqual(row["evidence"]["card_sha256"], self.digest)
            self.assertEqual(row["evidence"]["evidence_list_sha256"], self.manifest_sha)
            self.assertEqual(row["evidence"]["missing_datasets"], ["price"])
            self.assertFalse(row["dry_run"])
        self.assertEqual(self.cli()[0], 0)
        self.assertEqual(original, (self.ledger / "claims.jsonl").read_bytes())

    def test_direction_evidence_errors(self):
        for field, value, error in (("cardSha256", "f" * 64, "card_sha256"), ("code", "0002", "code"),
                                    ("horizon", None, "horizon")):
            with self.subTest(field=field):
                old = self.direction["evidence"][field]
                self.direction["evidence"][field] = value
                self.write_signed()
                self.rejected(error)
                self.direction["evidence"][field] = old
        del self.direction["evidence"]
        self.write_signed()
        self.rejected("missing_evidence")

    def set_card_gaps(self, gaps, status, *, body_gaps=None):
        if body_gaps is None:
            body_gaps = gaps
        self.body["missing"] = [{"dataset": name, "reason": "not_fetched"} for name in body_gaps]
        digest = sha(json.dumps(self.body, sort_keys=True, separators=(",", ":")).encode())
        save(self.card, {"schema": "rk-card/v1", "body": self.body, "card_sha256": digest})
        self.manifest["cards"][0].update(card_sha256=digest, missing_datasets=gaps, exit_code=status)
        self.bundle["evidenceList"]["sha256"] = save(self.manifest_path, self.manifest)
        self.direction["evidence"].update(cardSha256=digest, missingDatasets=gaps)
        self.write_signed()

    def test_direction_missing_datasets_errors(self):
        for case, value, reason in (
                ("absent", None, "invalid_missingDatasets"),
                ("scalar", "price", "invalid_missingDatasets"),
                ("non_string", [{}], "invalid_missingDatasets"),
                ("unsorted", ["rk num", "price"], "invalid_missingDatasets"),
                ("duplicate", ["price", "price"], "invalid_missingDatasets"),
                ("different", [], "missingDatasets_mismatch")):
            with self.subTest(case=case):
                evidence = self.direction["evidence"]
                if case == "absent":
                    del evidence["missingDatasets"]
                else:
                    evidence["missingDatasets"] = value
                self.write_signed()
                status, output = self.cli()
                self.assertEqual(status, 3, output)
                self.assertEqual(json.loads(output)["issues"], [{"direction_id": 7, "reason": reason}])
                self.assertFalse((self.ledger / "claims.jsonl").exists())

    def test_card_body_missing_datasets_must_match_reported_gaps(self):
        for body_gaps in (["price", "rk num"], []):
            with self.subTest(body_gaps=body_gaps):
                self.set_card_gaps(["price"], 3, body_gaps=body_gaps)
                status, output = self.cli()
                self.assertEqual(status, 3, output)
                result = json.loads(output)
                self.assertEqual(result["issues"], [{"direction_id": 7, "reason": "missing_datasets"}])
                self.assertEqual(result["added"], 0)
                self.assertFalse((self.ledger / "claims.jsonl").exists())

    def test_complete_card_records_empty_list(self):
        self.set_card_gaps([], 0)
        status, output = self.cli()
        self.assertEqual(status, 0, output)
        self.assertEqual([r["evidence"]["missing_datasets"] for r in self.rows()], [[]] * 4)

    def test_dataset_with_space_is_preserved(self):
        gaps = ["price", "rk num"]
        self.set_card_gaps(gaps, 3)
        status, output = self.cli()
        self.assertEqual(status, 0, output)
        self.assertEqual([r["evidence"]["missing_datasets"] for r in self.rows()], [gaps] * 4)

    def test_inconsistent_unused_card_invalidates_manifest(self):
        unused = dict(self.manifest["cards"][0], code="0002", path="cards/" + DATE + "/0002.json")
        self.manifest["cards"].append(unused)
        for status, gaps in ((0, ["price"]), (3, [])):
            with self.subTest(status=status):
                unused.update(exit_code=status, missing_datasets=gaps)
                self.bundle["evidenceList"]["sha256"] = save(self.manifest_path, self.manifest)
                self.write_signed()
                self.rejected("exit_code_missing_datasets_mismatch")

    def test_mixed_directions_do_not_create_ledger_directory(self):
        bad = copy.deepcopy(self.direction)
        bad["id"] = 8
        del bad["evidence"]
        self.bundle["directions"].insert(0, bad)
        self.write_signed()
        status, output = self.cli()
        self.assertEqual(status, 3, output)
        self.assertEqual(json.loads(output), {"added": 0, "issues": [
            {"direction_id": 8, "reason": "missing_evidence"}]})
        self.assertFalse(self.ledger.exists())

    def test_missing_datasets_mismatch_preserves_existing_ledger_and_receipts(self):
        second = copy.deepcopy(self.direction)
        second["id"] = 8
        self.bundle["directions"].append(second)
        self.write_signed()
        status, output = self.cli()
        self.assertEqual(status, 0, output)
        self.assertEqual(json.loads(output), {"added": 8, "issues": []})
        self.assertEqual({row["source_ref"]["key"] for row in self.rows()},
                         {f"{i}/{k}" for i in (7, 8) for k in "漲缺財轉"})
        ledger = self.ledger / "claims.jsonl"
        receipts = self.ledger / "receipts"
        original = ledger.read_bytes()
        before = set(receipts.iterdir())

        self.direction["id"] = 9  # A new valid direction, not a replay.
        second["evidence"]["missingDatasets"] = []
        self.write_signed()
        status, output = self.cli()
        self.assertEqual(status, 3, output)
        self.assertEqual(json.loads(output), {"added": 0, "issues": [
            {"direction_id": 8, "reason": "missingDatasets_mismatch"}]})
        self.assertEqual(ledger.read_bytes(), original)
        self.assertEqual(set(receipts.iterdir()), before)

    def test_list_binding_and_raw_byte_hash(self):
        for field, value in (("asOf", "2026-12-09"), ("toolCommit", "b" * 40), ("schema", "other")):
            old = self.bundle["evidenceList"][field]
            self.bundle["evidenceList"][field] = value
            self.write_signed()
            self.rejected(field if field != "schema" else "evidenceList")
            self.bundle["evidenceList"][field] = old
        self.write_signed()
        with self.manifest_path.open("ab") as stream:
            stream.write(b"\n")
        self.rejected("evidence_list_sha256")

    def test_changed_card_and_approval_binding(self):
        changed = json.loads(self.card.read_bytes())
        changed["body"]["missing"] = []
        save(self.card, changed)
        self.rejected("card_sha256")
        with self.judgment.open("ab") as stream:
            stream.write(b"\n")
        self.rejected("approval")

    def test_as_of_after_writing(self):
        self.write_signed("2026-12-09")
        self.rejected("as_of_after_written_at")

    def test_unsigned_requires_both_marker_and_permission(self):
        self.rejected("staging", "--allow-dry-run", approved=False)
        self.ledger.mkdir(mode=0o700)
        marker = self.ledger / ".staging"
        marker.touch()
        self.rejected("staging", approved=False)
        marker.write_text("not empty")
        self.rejected("staging", "--allow-dry-run", approved=False)
        marker.write_text("")
        status, output = self.cli("--allow-dry-run", approved=False)
        self.assertEqual(status, 0, output)
        for row in self.rows():
            self.assertIsNone(row["approval"])
            self.assertTrue(row["dry_run"])
            self.assertIsNone(row["written_at"]["proof"])
            self.assertEqual(row["source_ref"]["kind"], "local_file")

    def test_equal_cutoff_or_date_only_same_day_is_rejected(self):
        for time in (DATE, DATE + "T23:59:59+08:00", DATE + "T15:59:58+00:00"):
            self.write_signed(time)
            self.rejected("as_of_after_written_at")
        self.write_signed(DATE + "T16:00:00+00:00")
        self.assertEqual(self.cli()[0], 0)

    def test_unverified_time_and_non_date_as_of(self):
        self.rejected("written_at", "--written-at", "2026-12-12")
        self.manifest["as_of"] = DATE + "T18:00+08:00"
        self.bundle["evidenceList"].update(asOf=self.manifest["as_of"],
                                           sha256=save(self.manifest_path, self.manifest))
        self.write_signed()
        self.rejected("asOf")

    def test_manifest_paths_cannot_escape_the_market_directory(self):
        for path in (str(self.card), "../" + self.card.name):
            self.manifest["cards"][0]["path"] = path
            self.bundle["evidenceList"]["sha256"] = save(self.manifest_path, self.manifest)
            self.write_signed()
            self.rejected("invalid_card_file")

    def test_git_time_is_bound_to_remotely_tracked_bundle_bytes(self):
        repo = self.root / "repo"
        subprocess.run(["git", "init", "-q", str(repo)], check=True)
        def git(*argv):
            env = {**os.environ, "GIT_AUTHOR_DATE": "2026-12-12T12:00:00+08:00",
                   "GIT_COMMITTER_DATE": "2026-12-12T12:00:00+08:00"}
            return subprocess.check_output(["git", "-C", str(repo), *argv], text=True, env=env).strip()
        copy_path = repo / "judgment" / self.judgment.name
        copy_path.parent.mkdir()
        copy_path.write_bytes(self.judgment.read_bytes())
        git("add", "judgment")
        git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
            "commit", "-qm", "Synthetic map")
        head = git("rev-parse", "HEAD")
        args = ["--source-commit", head, "--source-repo", str(repo)]
        self.rejected("source_ref", *args)
        git("update-ref", "refs/remotes/origin/main", head)
        self.rejected("source_ref", *args)
        git("remote", "add", "origin", "https://example.invalid/private/jcv-courses.git")
        self.rejected("source_ref", *args)
        git("remote", "set-url", "origin", "https://github.com/qw2811569/jcv-courses.git")
        self.write_signed("2027-04-01")
        status, output = self.cli(*args)
        self.assertEqual(status, 3, output)
        self.assertEqual(json.loads(output)["issues"], [
            {"direction_id": 7, "reason": "valid_until_before_approval", "cell": name,
             "valid_until": VALID} for name in (*"漲缺財轉", "valuation")])
        self.assertFalse(self.ledger.exists())
        self.write_signed()
        status, output = self.cli(*args)
        self.assertEqual(status, 0, output)
        self.assertEqual(self.rows()[0]["source_ref"]["git_object"]["commit"], head)
        self.bundle["directions"][0]["factors"]["缺"]["level"] = 0
        self.write_signed()
        status, output = self.cli(*args)
        self.assertEqual(status, 3, output)
        self.assertIn("source_ref", output)

    def test_invalid_card_status_gaps_and_missing_representative(self):
        row = self.manifest["cards"][0]
        for key, bad in (("missing_datasets", []), ("exit_code", True)):
            original = row[key]
            row[key] = bad
            self.bundle["evidenceList"]["sha256"] = save(self.manifest_path, self.manifest)
            self.write_signed()
            self.rejected(key)
            row[key] = original
        self.bundle["evidenceList"]["sha256"] = save(self.manifest_path, self.manifest)
        del self.direction["representative"]["code"]
        self.write_signed()
        self.rejected("representative.code")
