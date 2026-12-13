"""End-to-end checks with a disposable Git object database and synthetic calls."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from test_settle import AFTER, BASE, END, PROGRAM, prices, request, json_bytes, settle
from settle_podcast import from_files
from settle_profiles import compile_profile


PATH = "podcast/tools/compute-verdicts.mjs"
PROGRAM_TEXT = r"""const LARGE_HIT_PP = (() => {
  const m = String(sourceContracts.large_hit_rule || '').match(/>=\s*(\d+(?:\.\d+)?)\s*pp/)
  return m ? Number(m[1]) : 9
})()

const largeHitUpgrade = (verdict, excess, trace, label, profile) => {
  if (profile?.large_hit_policy === 'none') {
    trace.push(`sample`)
    return verdict
  }
  if (verdict !== '中' || Math.abs(excess) < LARGE_HIT_PP) return verdict
  trace.push(`sample`)
  return '大中'
}
  baselineVerdict = largeHitUpgrade(baselineVerdict, excess, baselineTrace, 'baseline large_hit_upgrade', issuanceProfile)
    verdict = largeHitUpgrade(verdict, excess, trace, 'effective large_hit_upgrade', prof)
"""


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git("init", "-q")
        self.claim = request()["claim"]
        self.forecast = {
            "episode": "EP68", "window": self.claim["window"],
            "contracts": [{"call_id": "sample-a", "contract_profile": "sample"}],
            "profile_snapshots": {"sample": {"threshold": {
                "metric": "excess_return_vs_taiex_total_return_pp", "hit": "excess > +2",
                "miss": "excess < -2", "partial": "-2 <= excess <= +2"}}},
            "evaluation_order": ["threshold", "large_hit_upgrade"],
        }
        self.pin = self.commit(PROGRAM_TEXT)

    def git(self, *args, at="2025-02-01T09:00:00+08:00"):
        env = dict(os.environ, GIT_AUTHOR_DATE=at, GIT_COMMITTER_DATE=at)
        return subprocess.check_output(["git", "-C", str(self.root), "-c", "user.name=Fixture",
                                       "-c", "user.email=fixture@example.invalid", *args], env=env).decode().strip()

    def commit(self, program):
        path = self.root / PATH
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(program)
        self.git("add", PATH)
        self.git("-c", "commit.gpgsign=false", "commit", "-qm", "fixture")
        return {"episode": "EP68", "repo": str(self.root), "history_commit": self.git("rev-parse", "HEAD"),
                "podcast_commit": self.git("rev-parse", "HEAD"),
                "path": PATH, "blob_sha": self.git("rev-parse", "HEAD:" + PATH),
                "released_at": "2025-02-01T10:00:00+08:00"}

    def file(self, name, document):
        raw = json_bytes(document)
        (self.root / name).write_bytes(raw)
        return {"file": str(self.root / name), "ref": {"kind": "runtime_copy", "path": "sample/" + name,
                "sha256": hashlib.sha256(raw).hexdigest(), "mtime": "2025-02-01T10:00:00+08:00"}}

    def item(self, ep=68, contract=True):
        item = request()
        self.forecast["episode"] = "EP" + str(ep)
        item["claim"]["ep"] = ep
        item["sources"] = []
        if ep < 64:
            item["strategy"]["versions"][0]["first_ep"] = item["strategy"]["versions"][0]["last_ep"] = ep
            item["sources"] = request()["sources"][:2]
            for source in item["sources"]:
                source["rule"] = compile_profile(self.forecast, "sample-a")
                source["window"] = {**self.claim["window"], "base_date": BASE}
        roster = {"episode": ep, "issued_at": self.pin["released_at"], "window": self.claim["window"],
                  "calls": [{"call_id": "sample-a", "scored": True, "code": "SAMPLE"}]}
        item["podcast"] = {"published_calls": self.file("published-calls.json", roster),
                           "window_evidence": {"base_date": BASE}}
        if contract:
            item["podcast"]["forecast_contracts"] = self.file("forecast-contracts.json", self.forecast)
        archived = f"podcast/ep{ep}/published-calls.json"
        (self.root / archived).parent.mkdir(exist_ok=True, parents=True)
        (self.root / archived).write_bytes(json_bytes(roster))
        self.git("add", archived)
        archive = self.git("commit-tree", self.git("write-tree"), "-p", self.pin["history_commit"],
                           "-m", "archive", at="2025-02-02T11:00:00+08:00")
        item["podcast"]["published_calls"]["ref"].update(kind="git_object", path=archived, commit=archive)
        item["release_program"] = {**self.pin, "history_commit": archive, "episode": "EP" + str(ep)}
        return item

    def receipt(self, item, close=112):
        return settle(from_files(item), prices(close), AFTER, PROGRAM)

    def test_default_uses_pinned_blob_and_inclusive_boundary(self):
        original = self.pin
        self.commit(PROGRAM_TEXT.replace(": 9", ": 17"))
        for ep in (62, 68):
            with self.subTest(ep=ep):
                item = self.item(ep)
                row = self.receipt(item, 111)["settlement"]
                self.assertEqual((row["verdict"], row["big"]), ("hit", True))
                self.assertFalse(self.receipt(item, 110)["settlement"]["big"])
                ref, = [ref for ref in row["inputs"]["source_refs"] if ref["kind"] == "git_object"]
                for key in ("episode", "podcast_commit", "path", "blob_sha"):
                    self.assertEqual(ref[key], item["release_program"][key])
                self.assertEqual(ref["sha256"], hashlib.sha256(PROGRAM_TEXT.encode()).hexdigest())
                self.assertTrue(ref["lines"])
                self.assertEqual(ref["podcast_commit"], original["podcast_commit"])

    def test_runtime_bytes_name_version_and_explicit_policy_wins(self):
        self.forecast["profile_snapshots"]["sample"]["large_hit_policy"] = "none"
        item = self.item()
        row = self.receipt(item)["settlement"]
        sha = item["podcast"]["forecast_contracts"]["ref"]["sha256"]
        self.assertEqual((row["strategy_version"], row["verdict"], row["big"]),
                         ("EP68 發行契約 " + sha[:12], "hit", False))
        del self.forecast["profile_snapshots"]["sample"]["large_hit_policy"]
        self.forecast["large_hit_rule"] = "hit 且 |excess| >= 12pp"
        row = self.receipt(self.item())["settlement"]
        self.assertEqual((row["verdict"], row["big"]), ("hit", False))

    def test_wrong_blob_late_commit_or_foreign_episode_is_conflict(self):
        for override in ({"blob_sha": "1" * 40}, {"episode": "EP2"},
                         {"released_at": "2025-02-01T01:00:00+00:00"}):
            with self.subTest(override=override):
                item = self.item()
                item["release_program"].update(override)
                receipt = self.receipt(item)
                self.assertEqual(receipt["status"], "unknown")
                self.assertTrue(any(c.get("field") == "release_program" for c in receipt["conflicts"]))

    def test_only_official_history_and_precise_issuance_can_supply_default(self):
        item = self.item()
        later = self.commit(PROGRAM_TEXT.replace(": 9", ": 15"))
        item["release_program"]["history_commit"] = later["podcast_commit"]
        receipt = self.receipt(item)
        self.assertIn("release_history_mismatch", [c["reason"] for c in receipt["conflicts"]])
        self.pin["history_commit"] = later["podcast_commit"]
        receipt = self.receipt(self.item())
        self.assertIn("release_program_not_latest", [c["reason"] for c in receipt["conflicts"]])
        self.pin = later
        for time, reason in (("2025-02-01", "release_time_unproven"),
                             ("2025-02-01T01:00:00+00:00", "release_program_not_before_release")):
            with self.subTest(time=time):
                self.pin["released_at"] = time
                receipt = self.receipt(self.item())
                self.assertEqual(receipt["status"], "unknown")
                self.assertIn(reason, [c["reason"] for c in receipt["conflicts"]])

    def test_old_label_and_unverified_contract_cannot_score_later_episode(self):
        item = request()
        item["claim"]["ep"] = 68
        item["strategy"]["versions"][0]["last_ep"] = 68
        receipt = self.receipt(item)
        self.assertEqual(receipt["status"], "unknown")
        self.assertIsNone(receipt["settlement"]["strategy_version"])

    def test_missing_program_does_not_override_explicit_contract(self):
        item = self.item()
        del item["release_program"]
        receipt = self.receipt(item)
        self.assertEqual(receipt["status"], "unknown")
        self.assertIn("missing_release_program", [c["reason"] for c in receipt["conflicts"]])
        self.forecast["profile_snapshots"]["sample"]["large_hit_policy"] = "none"
        item = self.item()
        del item["release_program"]
        row = self.receipt(item)["settlement"]
        self.assertEqual((row["verdict"], row["big"]), ("hit", False))

    def test_explicit_none_survives_a_secondary_threshold(self):
        self.forecast["profile_snapshots"]["sample"]["large_hit_policy"] = "none"
        item = self.item(62)
        for index, source in enumerate(item["sources"]):
            source["rule"].pop("large_hit_policy", None)
            source["rule"]["large_hit_min_abs"] = 9 + index
        row = self.receipt(item)["settlement"]
        self.assertEqual((row["verdict"], row["big"]), ("hit", False))

    def test_omitted_upgrade_step_still_uses_release_program(self):
        del self.forecast["evaluation_order"]
        self.assertTrue(self.receipt(self.item())["settlement"]["big"])
        self.forecast["profile_snapshots"]["sample"]["large_hit_policy"] = "none"
        self.assertFalse(self.receipt(self.item())["settlement"]["big"])

    def test_archive_contents_must_match_the_issuance_copy(self):
        item = self.item()
        roster = item["podcast"]["published_calls"]
        doc = json.loads(Path(roster["file"]).read_bytes())
        doc["unrelated_field"] = True
        raw = json_bytes(doc)
        Path(roster["file"]).write_bytes(raw)
        roster["ref"]["sha256"] = hashlib.sha256(raw).hexdigest()
        receipt = self.receipt(item)
        self.assertIn("release_roster_blob_mismatch", [c["reason"] for c in receipt["conflicts"]])

    def test_written_contract_version_passes_shared_ledger_check(self):
        from checks import audit
        from settle_store import PrivateStore
        receipt = self.receipt(self.item())
        private = tempfile.TemporaryDirectory()
        self.addCleanup(private.cleanup)
        store = PrivateStore(Path(private.name) / "data")
        store.write(receipt, json_bytes, append=True)
        row = json.loads((store.root / "settlements.jsonl").read_bytes())
        strategy = {"schema": "brain-strategy/v1", "strategy_id": "sample", "name": "sample",
                    "direction": "up", "status": "none", "sample_note": "樣本不足", "status_evidence": [],
                    "source_sha256": "1" * 64, "versions": [{
                        "version": "prior", "contract": {"conditions": [], "params": {}, "window": None,
                        "settle_rule": None, "data_sources": []}, "first_ep": 1, "last_ep": 2,
                        "adopted_on": None, "disabled_on": None, "enabled_from": None, "source_refs": []}]}
        records = {"strategies": [strategy], "settlements": [row], "claims": [], "hypotheses": []}
        self.assertEqual(audit(records, None)[0], [])
        ref, = [r for r in row["inputs"]["source_refs"] if r.get("role") == "forecast_contract"]
        ref["episode"] = "EP67"
        self.assertTrue(any("missing strategy version" in err for err in audit(records, None)[0]))

    def test_unrecognized_upgrade_is_conflict(self):
        self.pin = self.commit(PROGRAM_TEXT.replace("Math.abs(excess)", "excess"))
        receipt = self.receipt(self.item())
        self.assertEqual(receipt["status"], "unknown")
        self.assertIn("unsupported_release_program", [c.get("reason") for c in receipt["conflicts"]])

    def test_missing_contract_and_non_trading_end(self):
        receipt = self.receipt(self.item(66, contract=False))
        self.assertIsNone(receipt["settlement"]["strategy_version"])
        self.assertIn("missing_release_contract", [c.get("reason") for c in receipt["conflicts"]])
        self.pin["released_at"] = "2025-02-01"
        item = self.item(64)
        self.assertIn("missing_window_end_calendar", [c["reason"] for c in self.receipt(item)["conflicts"]])
        item["window_end_calendar"] = self.file("calendar.json", {
            "year": int(END[:4]), "non_trading_dates": [END],
            "source_endpoint": "https://openapi.twse.com.tw/v1/holidaySchedule/holidaySchedule"})
        item["window_end_calendar"]["ref"]["kind"] = "official_calendar"
        receipt = self.receipt(item)
        conflict, = [c for c in receipt["conflicts"] if c.get("reason") == "window_end_non_trading"]
        self.assertEqual(receipt["status"], "unknown")
        self.assertEqual(receipt["settlement"]["window"]["end"], END)
        self.assertIn(END, conflict["values"])
        self.assertIn(item["window_end_calendar"]["ref"], conflict["sources"])
        self.assertEqual(receipt["market_evidence"], [])
        self.assertIn("release_time_unproven", [c["reason"] for c in receipt["conflicts"]])
        item["window_end_calendar"]["ref"]["sha256"] = "1" * 64
        self.assertIn("invalid_window_end_calendar", [c["reason"] for c in self.receipt(item)["conflicts"]])
