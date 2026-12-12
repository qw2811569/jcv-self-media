import fcntl
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


BRAIN_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BRAIN_DIR))
from checks import audit
from storage import json_bytes, jsonl, read_records

CLI = BRAIN_DIR / "brain.py"
ZERO = "0" * 64


class BrainCLI(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.data = self.root / "private"
        self.podcast = self.root / "podcast-source"
        self.podcast.mkdir()
        self.step1 = self.root / "step1"
        self.step1.mkdir()
        self.sources = self.root / "sources.json"
        self.write_sources()

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.podcast), *args],
                                       stderr=subprocess.PIPE, text=True).strip()

    def write_json(self, path, payload):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(json_bytes(payload))

    def write_sources(self):
        self.git("init", "-q")
        self.git("config", "user.email", "fixture@example.invalid")
        self.git("config", "user.name", "Fixture")
        published = "podcast/ep4/published-calls.json"
        forecast = "podcast/ep4/forecast-contracts.json"
        verdict = "podcast/ep6/verdicts.computed.json"
        shadow_issuance = "podcast/ep4/shadow-issuance.json"
        shadow_report = "podcast/ep6/shadow-report.json"
        pool = "podcast/candidates.csv"
        self.window = {"start": "2000-01-03", "end": "2000-01-07"}
        self.rank = "synthetic-profile@1"
        calls = {
            "episode": "EP4", "window": self.window, "published_at": "2000-01-02T00:00:00Z",
            "published_versions": [{"proof": {"type": "local_seal"},
                                    "url": None, "published_at": "2000-01-02T00:00:00Z"}],
            "calls": [
                {"call_id": "fake-a", "code": "000A", "quadrant": 3, "scored": True},
                {"call_id": "fake-b", "code": "000B", "quadrant": 3, "scored": True},
                {"call_id": "fake-c", "code": "000C", "quadrant": 3, "scored": False},
            ],
        }
        self.write_json(self.podcast / published, calls)
        self.write_json(self.podcast / forecast, {
            "episode": "EP4", "window": self.window,
            "contracts": [{"call_id": "fake-a", "contract_profile": "different-profile@1"},
                          {"call_id": "fake-b", "contract_profile": self.rank}],
        })
        self.write_json(self.podcast / verdict, {
            "episode": "ep6", "parent_population": "ep4/published-calls.json",
            "results": [
                {"call_id": "fake-a", "code": "000A", "quadrant": 3, "profile": self.rank,
                 "baseline_verdict": "大中", "verdict": "平手", "excess_pp": 11},
                {"call_id": "fake-b", "code": "000B", "quadrant": 3, "profile": self.rank,
                 "verdict": "失準"},
                {"call_id": "fake-c", "code": "000C", "quadrant": 3, "profile": self.rank,
                 "verdict": "中"},
            ],
        })
        frozen_at = "2000-01-02T00:00:00Z"
        self.write_json(self.podcast / shadow_issuance, {
            "episode": "ep4", "kind": "WEEKLY", "status": "FROZEN", "frozen_at": frozen_at,
            "projection": {"window": self.window, "calls": [
                {"call_id": "fake-a", "code": "000A", "quadrant": 3,
                 "decisions": {"B": "RETAIN", "C": "RETAIN"}},
                {"call_id": "fake-b", "code": "000B", "quadrant": 3,
                 "decisions": {"B": "RESEARCH_NEEDED", "C": "RESEARCH_NEEDED"}},
            ]},
        })
        totals = [{"key": "Q3/synthetic-profile@1", "retained_n": 1, "retained_hit": 1,
                   "retained_miss": 0, "retained_tie": 0}]
        self.write_json(self.podcast / shadow_report, {"prospective": {"cohorts": [
            {"episode": "ep4", "kind": "WEEKLY", "status": "SETTLED", "frozen_at": frozen_at,
             "window": self.window, "settlement": {"B": totals, "C": totals}},
        ]}})
        (self.podcast / pool).write_text(
            "signal_ep,quadrant,stock_id,published,verdict_official_rule,next_excess_pp\n"
            "ep4,3,000A,True,失準,-3\n", encoding="utf-8",
        )
        self.git("add", ".")
        self.git("commit", "-qm", "Synthetic fixed source")
        self.source_commit = self.git("rev-parse", "HEAD")

        def pinned(path):
            raw = (self.podcast / path).read_bytes()
            return {"commit": self.source_commit, "path": path, "sha256": hashlib.sha256(raw).hexdigest()}

        self.manifest = {
            "schema": "brain-step1-sources/v1",
            "strategy_by_quadrant": {"3": "synthetic-flow"},
            "episodes": [{"ep": 4, "published": pinned(published), "forecast": pinned(forecast),
                          "verdict": pinned(verdict)}],
            "candidate_pools": [pinned(pool)],
            "shadow": {"strategy_id": "synthetic-shadow", "report": pinned(shadow_report),
                       "issuances": [pinned(shadow_issuance)]},
        }
        self.write_json(self.sources, self.manifest)
        official = {
            "id": "synthetic-flow", "direction": "down", "name": "Synthetic",
            "conditions": ["synthetic filter"], "params": {"threshold": 1}, "window": "one week",
            "settle_rule": "synthetic rule", "data_sources": ["fixture"], "sources": [],
            "first_seen_ep": 4, "last_seen_ep": 4, "uses_exam_items": False, "protected_ids": [],
            "settled_n": 2, "hit": 1, "miss": 1, "void": 0,
            "settlement_by_version": [{"label": self.rank, "ep": [4], "settled_n": 2,
                                       "hit": 1, "miss": 1, "void": 0}],
        }
        shadow = {**official, "id": "synthetic-shadow", "settled_n": 1, "miss": 0,
                  "settlement_by_version": []}
        (self.step1 / "strategies.jsonl").write_bytes(json_bytes(official) + json_bytes(shadow))
        (self.step1 / "strategies.md").write_text(
            "| 策略 | 選股版本與開獎口徑 | 開獎週／有輸贏週 | 筆 | 中／失準／平手 |\n"
            f"| synthetic-flow | {self.rank} | 1／1 | 2 | 1／1／0 |\n",
            encoding="utf-8",
        )
        for name in ("method.md", "KNOWN-GAPS.md"):
            (self.step1 / name).write_text("Synthetic evidence.\n", encoding="utf-8")

    def run_cli(self, command, data=None):
        args = [sys.executable, str(CLI), command, "--data-dir", str(data or self.data)]
        if command == "import-step1":
            args.extend(["--step1", str(self.step1), "--podcast-repo", str(self.podcast),
                         "--sources", str(self.sources)])
        return subprocess.run(args, cwd=self.root, capture_output=True, text=True)

    def report(self, process):
        combined = process.stdout + process.stderr
        name = combined.split("receipt: ")[1].strip()
        return json.loads((self.data / "receipts" / name).read_text())

    def imported(self):
        process = self.run_cli("import-step1")
        self.assertEqual(process.returncode, 0, process.stderr)
        return self.report(process)

    def test_import_matches_pinned_objects_and_is_idempotent(self):
        self.git("rm", "-q", "podcast/ep6/verdicts.computed.json")
        self.git("commit", "-qm", "Remove checkout copy")
        first = self.imported()
        ledger = self.data / "settlements.jsonl"
        raw = ledger.read_bytes()
        official, miss, shadow = jsonl(raw)
        self.assertEqual(first["population"], {"official": 2, "shadow": 1})
        self.assertEqual((official["verdict"], official["big"]), ("hit", True))
        self.assertEqual(official["published_at"], {"value": None, "proof": None})
        self.assertEqual(official["source_evidence"]["publication_flags"], ["local_seal"])
        self.assertEqual(official["source_evidence"]["publication_evidence"]["published_versions"][0]["proof"],
                         {"type": "local_seal"})
        version = json.loads((self.data / "strategies" / "synthetic-flow.json").read_text())["versions"][0]
        self.assertEqual(version["contract_source"], "step1_jsonl_shared")
        issuance = version["issuance_rules"]["fake-a"]
        self.assertEqual(issuance["contract_source"], "podcast_forecast_contract")
        self.assertEqual(issuance["source"]["path"], "podcast/ep4/forecast-contracts.json")
        self.assertEqual(miss["verdict"], "miss")
        self.assertEqual(shadow["source_evidence"]["source_call_id"], official["call_id"])
        self.assertIsNone(shadow["strategy_version"])
        self.assertEqual(self.imported()["added"], {"strategies": 0, "settlements": 0})
        self.assertEqual(ledger.read_bytes(), raw)
        check = self.run_cli("check")
        self.assertEqual(check.returncode, 0, check.stderr)
        report = self.report(check)
        kinds = {conflict["kind"] for conflict in report["conflicts"]}
        self.assertIn("forecast_reveal_profile_mismatch", kinds)
        self.assertIn("post_result_ruling", kinds)
        self.assertIn("step1_version_unresolved", kinds)
        self.assertEqual(report["candidate_difference_counts"], {
            "candidate_pool_verdict_differs": 1, "official_slot_missing_from_candidate_pool": 1,
        })
        self.assertNotIn("fake-a", check.stdout)

    def test_wrong_parent_population_and_wrong_fingerprint_fail_closed(self):
        self.manifest["episodes"][0]["verdict"]["sha256"] = ZERO
        self.write_json(self.sources, self.manifest)
        result = self.run_cli("import-step1")
        self.assertEqual(result.returncode, 1)
        self.assertIn("fingerprint", self.report(result)["errors"][0])
        self.assertFalse((self.data / "settlements.jsonl").exists())

        path = self.podcast / "podcast/ep6/verdicts.computed.json"
        payload = json.loads(path.read_text())
        self.write_json(path, {**payload, "parent_population": "ep2/published-calls.json"})
        self.git("add", ".")
        self.git("commit", "-qm", "Synthetic wrong parent")
        ref = self.manifest["episodes"][0]["verdict"]
        ref.update(commit=self.git("rev-parse", "HEAD"), sha256=hashlib.sha256(path.read_bytes()).hexdigest())
        self.write_json(self.sources, self.manifest)
        result = self.run_cli("import-step1")
        self.assertEqual(result.returncode, 1)
        self.assertIn("parent_population", self.report(result)["errors"][0])
        self.assertFalse((self.data / "strategies").exists())

    def test_check_detects_changes_deletions_and_reordering(self):
        self.imported()
        path = self.data / "settlements.jsonl"
        rows = jsonl(path.read_bytes())
        for changed in ([{**rows[0], "excess_pp": 12}, *rows[1:]], rows[1:], list(reversed(rows))):
            with self.subTest(changed=changed[0]["settlement_id"]):
                path.write_bytes(b"".join(map(json_bytes, changed)))
                result = self.run_cli("check")
                self.assertEqual(result.returncode, 1)
                self.assertTrue(any("prior record changed" in issue for issue in self.report(result)["errors"]))

    def test_correction_appends_and_leaves_historical_counts_unchanged(self):
        self.imported()
        path = self.data / "settlements.jsonl"
        original = path.read_bytes()
        prior = jsonl(original)[0]
        correction = {**prior, "settlement_id": "EP4-fake-a-i2",
                      "supersedes": prior["settlement_id"], "verdict": "miss", "big": False}
        with path.open("ab") as handle:
            handle.write(json_bytes(correction))
        result = self.run_cli("check")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(path.read_bytes(), original + json_bytes(correction))
        self.assertEqual(self.report(result)["population"]["official"], 2)

    def test_conflicting_markdown_rule_and_window_are_preserved_in_check_receipt(self):
        strategy_doc = self.step1 / "strategies.md"
        with strategy_doc.open("a", encoding="utf-8") as output:
            output.write("Synthetic scope: different rule.\n")
        (self.step1 / "method.md").write_text("Observation: two weeks.\n", encoding="utf-8")
        self.manifest["step1_rule_checks"] = [
            {"strategy_id": "synthetic-flow", "field": "settle_rule", "facet": "rule",
             "document": "strategies.md", "lines": [3, 3],
             "jsonl_pattern": "(synthetic rule)", "markdown_pattern": "scope: ([^.]+)"},
            {"strategy_id": "synthetic-flow", "field": "window", "facet": "window",
             "document": "method.md", "lines": [1, 1],
             "jsonl_pattern": "(one week)", "markdown_pattern": "Observation: ([^.]+)"},
        ]
        self.write_json(self.sources, self.manifest)
        self.imported()
        (self.data / "receipts" / ".integrity.json").unlink()
        result = self.run_cli("check")
        self.assertEqual(result.returncode, 0, result.stderr)
        report = self.report(result)
        conflicts = [row for row in report["conflicts"] if row["kind"] == "step1_settle_rule_conflict"]
        self.assertEqual({row["field"] for row in conflicts}, {"settle_rule", "window"})
        conflict = conflicts[0]
        self.assertEqual(conflict["jsonl"]["text"], "synthetic rule")
        self.assertEqual(conflict["markdown"]["source"]["lines"], [3, 3])
        self.assertTrue(any(row["strategy_id"] == "synthetic-shadow"
                            and row["kind"] == "settle_rule_not_cross_checked" for row in report["source_gaps"]))

    def test_computed_revision_is_current_and_preserves_the_imported_base(self):
        self.imported()
        path = self.data / "settlements.jsonl"
        original = path.read_bytes()
        first = jsonl(original)[0]
        computed = {**first, "origin": "computed", "settlement_id": "EP4-fake-a-c1",
                    "inputs": {"source_refs": [{"kind": "runtime_copy", "path": "fixture",
                                                "sha256": ZERO, "mtime": None}]}}
        followup = {**computed, "settlement_id": "EP4-fake-a-c2", "supersedes": computed["settlement_id"],
                    "verdict": "miss", "big": False}
        path.write_bytes(original + json_bytes(computed) + json_bytes(followup))
        result = self.run_cli("check")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.report(result)["population"]["official"], 2)
        wrong_revision = {**followup, "settlement_id": "EP4-fake-a-c4", "supersedes": followup["settlement_id"]}
        with path.open("ab") as output:
            output.write(json_bytes(wrong_revision))
        result = self.run_cli("check")
        self.assertEqual(result.returncode, 1)
        self.assertTrue(any("revision" in issue for issue in self.report(result)["errors"]))

    def test_changed_contract_requires_owner_ruling(self):
        self.imported()
        path = self.data / "strategies" / "synthetic-flow.json"
        strategy = json.loads(path.read_text())
        previous = strategy["versions"][0]
        version = {key: value for key, value in previous.items() if key != "step1_counts"}
        version.update(version="revision", contract={**previous["contract"], "params": {"threshold": 0}})
        strategy["versions"].append(version)
        self.write_json(path, strategy)
        result = self.run_cli("check")
        self.assertEqual(result.returncode, 1)
        self.assertTrue(any("requires a documented owner ruling" in issue for issue in self.report(result)["errors"]))
        version["owner_ruling"] = {"text": "Synthetic decision.", "date": "2000-02-01"}
        self.write_json(path, strategy)
        result = self.run_cli("check")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_gate_checks_evidence_risk_and_sample(self):
        self.imported()
        records = read_records(self.data)
        flow = next(row for row in records["strategies"] if row["strategy_id"] == "synthetic-flow")
        flow.update(status_evidence=[{}], sample_note="Sample is sufficient", win_rate=1)
        flow["versions"][0]["change_risk"] = "relaxation"
        errors, _, _ = audit(records, None)
        self.assertTrue(any("empty object" in issue for issue in errors))
        flow["status_evidence"] = [{"unrelated": "text"}]
        errors, _, _ = audit(records, None)
        for phrase in ("status needs evidence", "relaxation requires", "sample_note", "win-rate conclusion"):
            self.assertTrue(any(phrase in issue for issue in errors), errors)

    def test_claim_accepts_original_publication_flags_and_version_metadata(self):
        stamp = {"value": None, "proof": None}
        claims = [{
            "schema": "brain-claim/v1", "claim_id": "podcast-0123456789ab-1",
            "source_kind": "podcast",
            "source_ref": {
                "repo": "fixture", "commit": self.source_commit, "path": "fixture.json", "sha256": ZERO,
                "publication_flags": [{"waived_gates": ["synthetic"]}, {"finalization_gap": {"fixture": True}}],
                "published_version_count": 0, "matched_version": None,
            },
            "text_sha256": ZERO, "stock_codes": None, "direction": None, "horizon": None,
            "written_at": stamp, "published_at": stamp, "imported_at": stamp,
            "first_available_at": stamp, "time_grade": "B", "strategy_refs": [],
        }]
        self.data.mkdir()
        (self.data / "claims.jsonl").write_bytes(json_bytes(claims[0]))
        result = self.run_cli("check")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_check_uses_the_shared_directory_lock(self):
        self.imported()
        with (self.data / ".brain.lock").open("rb") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            with subprocess.Popen(
                [sys.executable, str(CLI), "check", "--data-dir", str(self.data)],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            ) as process:
                try:
                    with self.assertRaises(subprocess.TimeoutExpired):
                        process.wait(timeout=0.2)
                finally:
                    fcntl.flock(lock, fcntl.LOCK_UN)
                _, stderr = process.communicate(timeout=10)
                self.assertEqual(process.returncode, 0, stderr)

    def test_writers_reject_git_worktrees_and_private_path_aliases(self):
        linked = self.root / "linked"
        self.git("worktree", "add", "-q", "--detach", str(linked))
        bare = self.root / "bare"
        self.git("init", "--bare", "-q", str(bare))
        alias = self.root / "git-alias"
        alias.symlink_to(linked, target_is_directory=True)
        for command in ("check", "import-step1"):
            for invalid in (self.podcast / "missing" / "private", linked / "private", alias / "private"):
                with self.subTest(command=command, path=invalid):
                    result = self.run_cli(command, invalid)
                    self.assertEqual(result.returncode, 1)
                    self.assertIn("inside a Git working tree", result.stderr)
                    self.assertFalse(invalid.exists())
        for command in ("check", "import-step1"):
            result = self.run_cli(command, bare / "private")
            self.assertEqual(result.returncode, 1)
            self.assertIn("bare Git repository", result.stderr)
        result = self.run_cli("check")
        self.assertEqual(result.returncode, 1)
        self.assertFalse(self.data.exists())
        self.data.mkdir()
        (self.data / "settlements.jsonl").symlink_to(self.podcast / "never-write")
        result = self.run_cli("check")
        self.assertEqual(result.returncode, 1)
        self.assertFalse((self.podcast / "never-write").exists())


if __name__ == "__main__":
    unittest.main()
