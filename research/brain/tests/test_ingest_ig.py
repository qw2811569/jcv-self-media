"""Synthetic IG exports through the public brain CLI."""

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


BRAIN = Path(__file__).resolve().parents[1] / "brain.py"
BODY = "TEST 合成內文甲，僅供驗證。"
NOTE = "TEST 私有附記"
STAMP = "2025-01-01T09:30:00+08:00"
BASIS = {"status": "inferred", "rule": "latest_drive_file_before_publish",
         "ref": "TEST-drive-A", "ref_created_at": "2025-01-01T01:30:00Z"}


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def publication(path):
    return {"file": path.name, "published_at": STAMP,
            "proof": {"kind": "buffer_sent", "ref": "TEST-post-" + path.stem}}


class IngestIgTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.posts = self.root / "posts"
        self.posts.mkdir()
        self.data = self.root / "data"
        self.ledger = self.data / "claims.jsonl"
        self.published = self.root / "published.json"
        self.first = self.posts / "EP901-TEST-A-IG內文.md"
        self.second = self.posts / "EP901-TEST-B-IG內文.md"
        self.third = self.posts / "EP902-TEST-C-IG內文.md"
        self.text = BODY + "\n代號 0008、0001，TEST公司（0008）"
        self.first.write_bytes((self.text.replace("\n", "\r\n") + "\r\n\r\n（不貼）來源："
                                + NOTE + "（0009）").encode())
        self.second.write_text("TEST公司，0099 年，成交 0003 張，EP0004，12.0005，0000000。")
        self.third.write_text("TEST 未發布")
        self.entries = [publication(self.first), publication(self.second)]

    def ingest(self, entries=None, *extra, error=False):
        self.published.write_text(json.dumps(self.entries if entries is None else entries))
        result = subprocess.run(
            [sys.executable, str(BRAIN), "claims", "ingest-ig", "--data-dir", str(self.data),
             "--input-dir", str(self.posts), "--published", str(self.published), *extra],
            capture_output=True, text=True)
        output = result.stdout + result.stderr
        for secret in (BODY, NOTE, "TEST 未發布", "TEST公司"):
            self.assertNotIn(secret, output)
        if error:
            self.assertEqual(result.returncode, 3, output)
            return json.loads(result.stdout)
        self.assertEqual(result.returncode, 0, output)
        receipt = json.loads(result.stdout)
        files = list((self.data / "receipts").glob("*-ingest-ig-*.json"))
        self.assertIn(receipt, [json.loads(path.read_bytes()) for path in files])
        for path in files + [self.ledger]:
            if path.exists():
                for secret in (BODY, NOTE, "TEST 未發布", "TEST公司"):
                    self.assertNotIn(secret, path.read_text())
        return receipt

    def rows(self):
        return [json.loads(line) for line in self.ledger.read_bytes().splitlines()]

    def check_ledger(self):
        check = subprocess.run([sys.executable, str(BRAIN), "check", "--data-dir", str(self.data)],
                               capture_output=True, text=True)
        self.assertEqual(check.returncode, 0, check.stdout + check.stderr)

    def assert_counts(self, report, confirmed, inferred, legacy):
        expected = {"confirmed": confirmed, "inferred": inferred, "legacy": legacy}
        self.assertEqual(report["by_ig_key_status"], expected)
        stats = subprocess.check_output([sys.executable, str(BRAIN.with_name("claims.py")),
                                         "stats", "--data-dir", str(self.data)])
        self.assertEqual(json.loads(stats)["by_ig_key_status"], expected)

    def test_only_published_posts_private_text_and_repeat(self):
        before = datetime.now(timezone.utc)
        report = self.ingest()
        self.assertEqual(report["added"], 2)
        self.assertEqual(report["unpublished"], [self.third.name])
        row, other = self.rows()
        sha = digest(self.first.read_bytes())
        self.assertEqual(row["schema"], "brain-claim/v1")
        self.assertEqual(row["source_kind"], "ig")
        self.assertEqual(row["claim_id"], f"ig-{sha[:12]}-1")
        self.assertEqual(row["source_ref"], {"kind": "local_file", "path": self.first.name,
                                           "sha256": sha, "pointer": None, "key": "EP901",
                                           "key_status": "confirmed", "key_basis": None})
        self.assertEqual(row["text_sha256"], digest(self.text.encode()))
        originals = self.data / "claim-texts"
        self.assertEqual((originals / (row["text_sha256"] + ".txt")).read_bytes(), self.text.encode())
        self.assertEqual(len(list(originals.iterdir())), 2)
        self.assertEqual(row["stock_codes"], ["0008", "0001"])
        self.assertIsNone(other["stock_codes"])
        self.assertEqual(row["written_at"], {"value": None, "proof": None})
        self.assertEqual(row["published_at"], {"value": STAMP, "proof": self.entries[0]["proof"]})
        self.assertEqual(row["first_available_at"], row["published_at"])
        self.assertLessEqual(before, datetime.fromisoformat(row["imported_at"]["value"]))
        self.assertEqual(row["time_grade"], "B")
        self.assertEqual(row["strategy_refs"], [])
        self.assertIsNone(row["direction"])
        self.assertIsNone(row["horizon"])
        old = self.ledger.read_bytes()
        self.assertEqual(self.ingest()["added"], 0)
        self.assertEqual(self.ledger.read_bytes(), old)

    def test_inferred_post_and_basis_changes_follow_active_revision(self):
        self.entries[0]["episode_basis"] = BASIS
        self.assert_counts(self.ingest(), 1, 1, 0)
        ref = self.rows()[0]["source_ref"]
        self.assertEqual((ref["key_status"], ref["key_basis"]), ("inferred", BASIS))
        for ordinal, basis in enumerate((dict(BASIS, ref="TEST-drive-B"), None, BASIS), 2):
            entry = publication(self.first)
            if basis:
                entry["episode_basis"] = basis
            report = self.ingest(entry)
            self.assertEqual(report["added"], 1)
            self.assert_counts(report, 1 if basis else 2, 1 if basis else 0, 0)
            row = self.rows()[-1]
            prefix = "ig-" + digest(self.first.read_bytes())[:12]
            self.assertEqual(row["claim_id"], f"{prefix}-{ordinal}")
            self.assertEqual(row["supersedes"], f"{prefix}-{ordinal - 1}")
            self.assertEqual(row["source_ref"]["key_status"], "inferred" if basis else "confirmed")
            self.assertEqual(row["source_ref"]["key_basis"], basis)
            self.assertEqual(self.ingest(entry)["added"], 0)
        self.check_ledger()

    def test_only_inferred_legacy_posts_get_revisions(self):
        self.ingest()
        rows = self.rows()
        for row in rows:
            row["source_ref"].pop("key_status", None)
            row["source_ref"].pop("key_basis", None)
        old = b"".join(json.dumps(row).encode() + b"\n" for row in rows)
        self.ledger.write_bytes(old)
        self.check_ledger()
        self.entries[0]["episode_basis"] = BASIS
        report = self.ingest()
        self.assertEqual((report["added"], report["duplicates"]), (1, 1))
        self.assertTrue(self.ledger.read_bytes().startswith(old))
        revised = self.rows()[-1]
        self.assertEqual(revised["claim_id"], rows[0]["claim_id"][:-1] + "2")
        self.assertEqual(revised["supersedes"], rows[0]["claim_id"])
        self.assertEqual(revised["source_ref"], dict(rows[0]["source_ref"],
                                                    key_status="inferred", key_basis=BASIS))
        for field in ("published_at", "first_available_at", "text_sha256", "stock_codes", "time_grade"):
            self.assertEqual(revised[field], rows[0][field])
        self.assert_counts(report, 0, 1, 1)
        after = self.ledger.read_bytes()
        repeat = self.ingest()
        self.assertEqual(repeat["added"], 0)
        self.assert_counts(repeat, 0, 1, 1)
        self.assertEqual(self.ledger.read_bytes(), after)
        self.check_ledger()

    def test_invalid_episode_basis_rejects_entire_batch(self):
        self.ingest(self.entries[0])
        old = self.ledger.read_bytes()
        missing = [{k: v for k, v in BASIS.items() if k != field} for field in BASIS]
        invalid = [None, [], "inferred", *missing, dict(BASIS, status="confirmed"),
                   dict(BASIS, rule="other"), dict(BASIS, ref="  "), dict(BASIS, ref=1),
                   dict(BASIS, filename="TEST-private"), dict(BASIS, ref_created_at=None),
                   dict(BASIS, ref_created_at="bad"), dict(BASIS, ref_created_at="2025-01-01T01:00:00"),
                   dict(BASIS, ref_created_at="2025-01-01T01:30:00.001Z")]
        for basis in invalid:
            with self.subTest(basis=basis):
                report = self.ingest([self.entries[1], dict(self.entries[0], episode_basis=basis)],
                                     error=True)
                self.assertEqual(report["issues"], [{"reason": "invalid_episode_basis"}])
                self.assertEqual(self.ledger.read_bytes(), old)

    def test_basis_does_not_exempt_changed_publication_or_file(self):
        self.ingest(self.entries[0])
        old = self.ledger.read_bytes()
        later = "2025-01-02T09:30:00+08:00"
        for entry in (dict(self.entries[0], published_at=later),
                      dict(self.entries[0], published_at=later, episode_basis=BASIS),
                      dict(self.entries[0], episode_basis=BASIS,
                           proof={"kind": "buffer_sent", "ref": "TEST-edited"})):
            report = self.ingest(entry, error=True)
            self.assertEqual(report["issues"][0]["reason"], "existing_claim_evidence_differs")
        original = self.first.read_bytes()
        entry = dict(self.entries[0], episode_basis=BASIS)
        self.first.write_bytes(original + b" TEST")
        self.assertEqual(self.ingest(entry)["added"], 0)
        self.first.write_text("TEST 新內文")
        self.assertEqual(self.ingest(entry, error=True)["issues"][0]["reason"], "published_proof_reused")
        self.assertEqual(self.ledger.read_bytes(), old)
        self.first.write_bytes(original)
        self.assertEqual(self.ingest(entry)["added"], 1)
        revised = self.rows()[-1]
        self.first.write_text("TEST 新內文")
        entry.update(published_at=later, proof={"kind": "buffer_sent", "ref": "TEST-new"})
        self.assertEqual(self.ingest(entry)["added"], 1)
        self.assertEqual(self.rows()[-1]["supersedes"], revised["claim_id"])
        self.first.write_bytes(original)
        self.assertEqual(self.ingest(self.entries[0])["added"], 0)
        self.check_ledger()

    def test_revisions_follow_filename_not_just_episode(self):
        original = self.first.read_bytes()
        self.ingest()
        start = self.ledger.read_bytes()
        self.first.write_text(self.first.read_text().replace(NOTE, "TEST 新附記"))
        self.assertEqual(self.ingest()["added"], 0)
        self.assertEqual(self.ledger.read_bytes(), start)
        self.first.write_text(self.first.read_text().replace("甲", "乙"))
        self.entries[0]["published_at"] = "2025-01-02T09:30:00+08:00"
        self.entries[0]["proof"]["ref"] = "TEST-next"
        self.assertEqual(self.ingest()["added"], 1)
        first, sibling, edited = self.rows()
        self.assertTrue(self.ledger.read_bytes().startswith(start))
        self.assertNotIn("supersedes", sibling)
        self.assertEqual(edited["supersedes"], first["claim_id"])
        self.assertNotEqual(edited["text_sha256"], first["text_sha256"])
        self.assertEqual(self.ingest()["added"], 0)
        self.first.write_text("TEST 第三版")
        self.entries[0]["published_at"] = "2025-01-03T09:30:00+08:00"
        self.entries[0]["proof"]["ref"] = publication(self.first)["proof"]["ref"]
        self.assertEqual(self.ingest(error=True)["issues"][0]["reason"], "published_proof_reused")
        self.entries[0]["proof"]["ref"] = "TEST-third"
        self.assertEqual(self.ingest()["added"], 1)
        self.assertEqual(self.rows()[-1]["supersedes"], edited["claim_id"])
        self.first.write_bytes(original)
        self.entries[0] = publication(self.first)
        self.assertEqual(self.ingest()["added"], 0)
        self.check_ledger()

    def test_changed_evidence_or_mode_rejects_replay(self):
        self.ingest()
        old = self.ledger.read_bytes()
        for patch in ({"published_at": "2025-01-02T09:30:00+08:00"},
                      {"proof": {"kind": "buffer_sent", "ref": "TEST-edited"}}):
            self.ingest([dict(self.entries[0], **patch)], error=True)
            self.assertEqual(self.ledger.read_bytes(), old)

    def test_revision_requires_new_proof_and_strictly_later_instant(self):
        self.ingest(self.entries[0])
        old = self.ledger.read_bytes()
        self.first.write_text("TEST 改文")
        prior = self.entries[0]["proof"]["ref"]
        for ref, stamp in ((prior, STAMP), (prior, "2025-01-03T00:00:00Z"),
                           ("TEST-new", "2025-01-01T01:30:00Z"),
                           ("TEST-new", "2025-01-01T01:30:00.500Z"),
                           ("TEST-new", "2025-01-01T01:29:59Z")):
            with self.subTest(ref=ref, stamp=stamp):
                self.entries[0].update(published_at=stamp, proof={"kind": "buffer_sent", "ref": ref})
                report = self.ingest(error=True)
                self.assertEqual(report["added"], 0)
                self.assertEqual(report["issues"], [{"file": self.first.name,
                                                     "reason": "published_proof_reused"}])
                files = (self.data / "receipts").glob("*-ingest-ig-*.json")
                self.assertIn(report, [json.loads(path.read_bytes()) for path in files])
                self.assertEqual(self.ledger.read_bytes(), old)
                self.assertEqual(len(list((self.data / "claim-texts").iterdir())), 1)

    def test_bad_publication_rejects_whole_batch_even_in_staging(self):
        self.ingest(self.entries[0])
        old = self.ledger.read_bytes()
        self.first.write_text("TEST 新版本")
        (self.data / ".staging").touch()
        for patch in ({"proof": None}, {"published_at": None}, {"published_at": "invalid"},
                      {"proof": {"kind": "buffer_sent", "ref": " "}},
                      {"proof": {"kind": "scheduled", "ref": "TEST"}}):
            with self.subTest(patch=patch):
                self.ingest([self.entries[0], dict(self.entries[1], **patch)],
                            "--allow-dry-run", error=True)
                self.assertEqual(self.ledger.read_bytes(), old)
        del self.entries[1]["proof"]
        self.ingest(error=True)
        self.assertEqual(self.ledger.read_bytes(), old)

    def test_staging_requires_marker_and_skips_null_pair(self):
        self.data.mkdir(mode=0o700)
        self.ingest(None, "--allow-dry-run", error=True)
        self.assertFalse(self.ledger.exists())
        marker = self.data / ".staging"
        marker.write_text("invalid")
        self.ingest(None, "--allow-dry-run", error=True)
        marker.write_bytes(b"")
        self.entries[1].update(published_at=None, proof=None)
        report = self.ingest(None, "--allow-dry-run")
        self.assertEqual(report["unpublished"], [self.second.name, self.third.name])
        self.assertTrue(self.rows()[0]["dry_run"])
        old = self.ledger.read_bytes()
        self.ingest(error=True)
        self.assertEqual(self.ledger.read_bytes(), old)

    def test_duplicate_bytes_duplicate_records_and_missing_file(self):
        self.second.write_bytes(self.first.read_bytes())
        self.ingest([self.entries[0]] * 2, error=True)
        self.ingest([publication(self.posts / "EP903-TEST-D-IG內文.md")], error=True)
        self.assertFalse(self.ledger.exists())
        self.entries[1]["proof"] = self.entries[0]["proof"]
        self.assertEqual(self.ingest()["added"], 1)
        self.assertEqual(self.ingest()["added"], 0)
        self.assertEqual(len(self.rows()), 1)

    def test_no_publications_and_git_directory(self):
        self.assertEqual(self.ingest([])["added"], 0)
        self.assertFalse(self.ledger.exists())
        (self.data / ".git").mkdir()
        self.ingest(error=True)
        self.assertFalse(self.ledger.exists())
