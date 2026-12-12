import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "claims.py"
PODCAST = "podcast/ep901/published-calls.json"
JUDGMENT = "research/judgment/synthetic-a.json"
APPROVAL = "research/approvals/synthetic-a.json"


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def save(path, obj):
    raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(raw)
    return digest(raw)


class ClaimsCLI(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.repo = self.root / "src"
        self.repo.mkdir()
        self.data = self.root / "private"
        self.git("init", "-q")
        self.git("config", "user.email", "synthetic@example.invalid")
        self.git("config", "user.name", "Synthetic author")

    def git(self, *words):
        return subprocess.check_output(["git", "-C", str(self.repo), *words], text=True).strip()

    def commit(self):
        self.git("add", ".")
        self.git("commit", "-qm", "Pin synthetic input")
        return self.git("rev-parse", "HEAD")

    def command(self, verb, *words, data=None):
        return [sys.executable, str(SCRIPT), verb, "--data-dir", str(data or self.data),
                *(str(word) for word in words)]

    def run_cli(self, verb, *words, data=None, ok=True):
        result = subprocess.run(self.command(verb, *words, data=data), capture_output=True,
                                text=True, check=False)
        if ok:
            self.assertEqual(result.returncode, 0, result.stderr)
            return json.loads(result.stdout)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")
        return result.stderr

    def repo_args(self, commit, path):
        return ("--repo", self.repo, "--commit", commit, "--path", path)

    def make_podcast(self):
        card = "a" * 64
        calls = [
            {"call_id": f"synthetic-{seq}", "code": f"099{seq}", "signal": "synthetic signal"}
            for seq in range(1, 5)
        ]
        document = {
            "episode": 901,
            "issued_at": "2026-01-01",
            "published_at": "2026-01-01T10:00:00",
            "window": {"start": "2026-01-02", "end": "2026-01-12"},
            "card_html_sha256": card,
            "published_versions": [{
                "version": 1, "calls": ["0991", "0992", "0993"],
                "url": "https://example.invalid/post", "card_html_sha256": card,
            }],
            "calls": calls,
        }
        source_sha = save(self.repo / PODCAST, document)
        commit = self.commit()
        return document, source_sha, commit

    def make_map(self):
        bundle = {
            "schema": "imap.judgment/v2", "bundleId": "synthetic-a",
            "directions": [{
                "id": 11, "direction": "Synthetic direction", "representative": {"code": "0990"},
                "factors": {
                    name: {"level": 0.5, "reason": "Synthetic factor",
                           "observedAt": "2026-01-02", "validUntil": "2026-01-13"}
                    for name in ("漲", "缺", "財", "轉")
                },
            }],
        }
        digest_bundle = save(self.repo / JUDGMENT, bundle)
        self.approval = {
            "schema": "imap.approval/v1", "status": "adopted", "bundleSha256": digest_bundle,
            "decidedAt": "2026-01-01", "validFrom": "2026-01-02",
        }
        save(self.repo / APPROVAL, self.approval)
        commit = self.commit()
        self.manifest = self.root / "release.json"
        manifest_sha = save(self.manifest, {
            "schema": "imap.public-release/v1", "releaseId": "synthetic-release",
            "judgment": {"bundleId": "synthetic-a", "sha256": digest_bundle,
                         "approvedAt": self.approval["decidedAt"]},
        })
        self.copy = self.root / "approved-copy.json"
        copy_sha = save(self.copy, {
            "schema": "jcv.imap-map-approved-copy/v1", "releaseId": "synthetic-release",
            "releaseJsonSha256": manifest_sha,
        })
        self.switch = self.root / "switch.json"
        self.switch_data = {
            "schema": "brain-claim-map-release/v1", "status": "switched",
            "releaseId": "synthetic-release", "releaseJsonSha256": manifest_sha,
            "approvedCopySha256": copy_sha,
            "published_at": {"value": "2026-01-03T12:00:00+08:00",
                             "proof_kind": "release_receipt", "proof_ref": "Synthetic receipt"},
        }
        save(self.switch, self.switch_data)
        return (*self.repo_args(commit, JUDGMENT), "--release-manifest", self.manifest,
                "--approved-copy", self.copy, "--release-receipt", self.switch), digest_bundle

    def test_podcast_pinned_source_time_grades_and_byte_exact_rerun(self):
        _, source_sha, commit = self.make_podcast()
        save(self.repo / PODCAST, {"calls": []})
        evidence = self.root / "evidence.json"
        save(evidence, {
            "schema": "brain-claim-evidence/v1", "source_sha256": source_sha,
            "entries": {
                key: {"published_at": {"value": value, "proof_kind": "platform_observation",
                                       "proof_ref": "https://example.invalid/receipt"},
                      "strategy_refs": [{"strategy_id": "synthetic", "strategy_version": "v1",
                                         "source_ref": "synthetic rule"}]}
                for key, value in (("synthetic-1", "2026-01-01T23:59:59+08:00"),
                                   ("synthetic-2", "2026-01-02T00:00:00+08:00"))
            } | {
                "synthetic-3": {
                    "published_at": {"value": "2026-01-01T08:00:00+08:00",
                                     "proof_kind": "rss",
                                     "proof_ref": "https://example.invalid/feed"}
                }
            },
        })
        opts = (*self.repo_args(commit, PODCAST), "--evidence", evidence)
        receipt = self.run_cli("import-podcast", *opts)
        self.assertEqual(receipt["added"], 4)
        ledger = self.data / "claims.jsonl"
        old = ledger.read_bytes()
        second = self.run_cli("import-podcast", *opts)
        self.assertEqual((second["added"], second["duplicates"]), (0, 4))
        self.assertEqual(ledger.read_bytes(), old)
        for i, grade in enumerate(("A", "B", "B", "B"), 1):
            row = self.run_cli("show", f"podcast-{source_sha[:12]}-{i}")
            self.assertEqual(row["time_grade"], grade)
            self.assertEqual(row["source_ref"]["sha256"], source_sha)
            self.assertEqual(row["source_ref"]["pointer"], f"/calls/{i - 1}")
            self.assertEqual(row["source_ref"]["publication_flags"], [])
            self.assertEqual(row["source_ref"]["published_version_count"], 1)
            self.assertEqual(row["source_ref"]["matched_version"], "1" if i <= 3 else None)
            self.assertIsNone(row["written_at"]["value"])
            self.assertIsNotNone(row["imported_at"]["value"])
            text = self.data / "claim-texts" / (row["text_sha256"] + ".txt")
            self.assertEqual(digest(text.read_bytes()), row["text_sha256"])
        first = self.run_cli("show", f"podcast-{source_sha[:12]}-1")
        self.assertEqual(first["first_available_at"], first["published_at"])
        self.assertEqual(first["first_available_at"]["value"], "2026-01-01T23:59:59+08:00")
        self.assertEqual(first["strategy_refs"][0]["strategy_version"], "v1")
        rss = self.run_cli("show", f"podcast-{source_sha[:12]}-3")
        self.assertEqual(rss["published_at"]["proof"]["kind"], "rss")
        self.assertIsNone(rss["first_available_at"]["value"])
        self.assertNotIn("synthetic signal", old.decode())
        stats = self.run_cli("stats")["by_time_grade"]
        self.assertEqual((stats["A"]["claims"], stats["B"]["claims"]), (1, 3))
        self.assertEqual(stats["B"]["missing_time_proof"], 2)

    def test_published_git_source_keeps_missing_time_and_rejects_other_paths(self):
        document, _, _ = self.make_podcast()
        document["card_html_sha256"] = "b" * 64
        document["finalization_gap"] = {"note": "Synthetic flag"}
        document["published_versions"][0]["proof"] = {"type": "local_seal"}
        source_sha = save(self.repo / PODCAST, document)
        commit = self.commit()
        result = self.run_cli("import-podcast", *self.repo_args(commit, PODCAST))
        self.assertEqual(result["by_time_grade"]["B"]["missing_time_proof"], 4)
        row = self.run_cli("show", f"podcast-{source_sha[:12]}-1")
        self.assertEqual(row["source_ref"]["publication_flags"], [
            {"finalization_gap": {"note": "Synthetic flag"}}, {"proof.type": "local_seal"}
        ])
        self.assertIsNone(row["published_at"]["proof"])
        error = self.run_cli("import-podcast",
                             *self.repo_args(commit, "podcast/ep901/frozen-calls.json"), ok=False)
        self.assertIn("published-calls.json", error)

    def test_owner_ruled_card_preserves_exclusion_and_version_history(self):
        document, _, _ = self.make_podcast()
        document["card_sha256"] = document.pop("card_html_sha256")
        markers = {
            "source": "synthetic-owner-card",
            "publication_evidence": "synthetic-ruling",
            "excluded_from_formal_model_alpha": True,
            "waived_gates": [{"gate": "synthetic-gate", "waived_by": "synthetic-authority"}],
        }
        first = document["published_versions"][0]
        first["proof"] = {"type": "local_seal"}
        first["url"] = None
        second = dict(first, version=2, url="https://example.invalid/owner-card",
                      proof={"type": "url_verified"})
        document["published_versions"].append(second)
        document.update(markers)
        source_sha = save(self.repo / PODCAST, document)
        commit = self.commit()
        self.run_cli("import-podcast", *self.repo_args(commit, PODCAST))
        publication = self.run_cli("show", f"podcast-{source_sha[:12]}-1")
        source = publication["source_ref"]
        self.assertEqual(source["published_version_count"], 2)
        self.assertEqual(source["matched_version"], "2")
        self.assertEqual(source["publication_flags"],
                         [{key: value} for key, value in markers.items()]
                         + [{"proof.type": "local_seal"}, {"proof.type": "url_verified"}])
        self.assertEqual(publication["published_at"],
                         {"value": None, "proof": {"kind": "source_report", "ref": second["url"]}})
        self.assertEqual(publication["time_grade"], "B")

    def test_changed_evidence_requires_explicit_correction(self):
        _, source_sha, commit = self.make_podcast()
        opts = self.repo_args(commit, PODCAST)
        self.run_cli("import-podcast", *opts)
        ledger = self.data / "claims.jsonl"
        old = ledger.read_bytes()
        evidence = self.root / "new-evidence.json"
        save(evidence, {
            "schema": "brain-claim-evidence/v1", "source_sha256": source_sha,
            "written_at": {"value": "2026-01-01T09:00:00+08:00",
                           "proof_kind": "remote_observation",
                           "proof_ref": "https://example.invalid/event"},
        })
        error = self.run_cli("import-podcast", *opts, "--evidence", evidence, ok=False)
        self.assertIn("Existing claim has different evidence", error)
        self.assertEqual(ledger.read_bytes(), old)
        self.assertEqual(len(list((self.data / "receipts").glob("*.json"))), 1)

    def test_map_release_and_adoption_bindings_and_missing_window(self):
        opts, source_sha = self.make_map()
        receipt = self.run_cli("import-map", *opts)
        self.assertEqual(receipt["added"], 4)
        self.assertEqual(receipt["by_time_grade"]["B"]["missing_observation_start"], 4)
        self.assertEqual(receipt["by_time_grade"]["B"]["missing_time_proof"], 4)
        row = self.run_cli("show", f"map-{source_sha[:12]}-2")
        self.assertEqual(row["stock_codes"], ["0990"])
        self.assertEqual(row["source_ref"]["key"], "11/缺")
        self.assertIsNone(row["written_at"]["value"])
        self.assertIsNone(row["first_available_at"]["value"])
        self.assertIsNone(row["horizon"])
        self.assertIsNone(row["direction"])
        self.assertEqual(row["published_at"]["proof"]["kind"], "release_receipt")
        ledger = self.data / "claims.jsonl"
        old = ledger.read_bytes()
        self.assertEqual(self.run_cli("import-map", *opts)["duplicates"], 4)
        self.assertEqual(ledger.read_bytes(), old)
        self.switch_data["status"] = "approved"
        save(self.switch, self.switch_data)
        self.assertIn("went live", self.run_cli("import-map", *opts, ok=False))
        self.switch_data["status"] = "switched"
        save(self.switch, self.switch_data)
        self.copy.write_bytes(self.copy.read_bytes() + b" ")
        self.assertIn("went live", self.run_cli("import-map", *opts, ok=False))
        self.approval["status"] = "draft"
        save(self.repo / APPROVAL, self.approval)
        draft = self.commit()
        draft_opts = (*self.repo_args(draft, JUDGMENT), *opts[6:])
        self.assertIn("does not adopt", self.run_cli("import-map", *draft_opts, ok=False))
        self.assertEqual(ledger.read_bytes(), old)

    def test_rejects_git_tree_and_symlinked_receipts(self):
        _, _, commit = self.make_podcast()
        opts = self.repo_args(commit, PODCAST)
        dest = self.repo / "never-created"
        alias = self.root / "repo-link"
        alias.symlink_to(self.repo, target_is_directory=True)
        for path in (dest, alias / "never-created"):
            self.assertIn("Git working tree",
                          self.run_cli("import-podcast", *opts, data=path, ok=False))
            self.assertFalse(dest.exists())
        self.data.mkdir()
        (self.data / "receipts").symlink_to(self.repo, target_is_directory=True)
        self.assertIn("Unexpected directory", self.run_cli("import-podcast", *opts, ok=False))
        self.assertFalse((self.data / "claims.jsonl").exists())

    def test_concurrent_imports_do_not_duplicate(self):
        _, _, commit = self.make_podcast()
        cmd = self.command("import-podcast", *self.repo_args(commit, PODCAST))
        with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as left:
            with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as right:
                results = [proc.communicate(timeout=20) for proc in (left, right)]
                self.assertEqual((left.returncode, right.returncode), (0, 0), results)
        self.assertEqual(sorted(json.loads(out)["added"] for out, _ in results), [0, 4])
        self.assertEqual(len((self.data / "claims.jsonl").read_bytes().splitlines()), 4)
        self.assertEqual(len(list((self.data / "receipts").glob("*.json"))), 2)


if __name__ == "__main__":
    unittest.main()
