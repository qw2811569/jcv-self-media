import json
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import copy
import sys
from urllib.error import URLError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from settle import fingerprint, json_bytes, settle
from settle_podcast import build_request, from_files
from settle_prices import LocalPrices, PaidPrices
from settle_profiles import band, compile_profile
from settle_store import PrivateStore
from relaylib.prices import FinMindPrices


PROGRAM = "a" * 40
FIRST, SECOND, END, BASE = "2025-02-03", "2025-02-04", "2025-02-05", "2025-01-24"
DATES = {"start": FIRST, "end": END, "base_date": BASE, "sessions": [FIRST, SECOND, END]}
AFTER = datetime.fromisoformat("2025-02-06T00:00:00+08:00")


def request(rule=None):
    rule = rule or {"metric": "excess_pp", "price_basis": "adjusted_prior_close",
                    "benchmark": "taiex_total", "large_hit_min_abs": 10,
                    "bands": [band("hit", (">", 2)), band("miss", ("<", -2)),
                              band("void", (">=", -2), ("<=", 2))]}
    contract = {"settle_rule": "A sample excess-return rule", "window": "A sample observation window"}
    version = {"version": "測試版 first", "first_ep": 1, "last_ep": 1, "contract": contract}
    future_version = {"version": "測試版 next", "first_ep": 2, "last_ep": None, "contract": {}}
    window = {"start": FIRST, "end": END}
    sources = [{"kind": kind, "ref": {"path": kind}, "rule": copy.deepcopy(rule), "window": DATES.copy()}
               for kind in ("strategies.jsonl", "strategies.md", "forecast-contracts.json")]
    sources[0]["contract_sha256"] = fingerprint(contract)
    return {"claim": {"ep": 1, "call_id": "sample-a", "stock_code": "SAMPLE",
                      "strategy_id": "sample", "strategy_version": version["version"],
                      "direction": "outperform", "window": window,
                      "published_at": {"value": None, "proof": None}},
            "strategy": {"schema": "brain-strategy/v1", "strategy_id": "sample",
                         "versions": [version, future_version]}, "sources": sources}


def prices(end=112, base=100):
    return LocalPrices({"series": [
        {"kind": "adjusted", "code": "SAMPLE", "source": "synthetic/adjusted",
         "rows": {BASE: {"close": base}, FIRST: {"open": 100, "close": 104},
                  SECOND: {"open": 103, "close": 105}, END: {"open": 106, "close": end}}},
        {"kind": "raw", "code": "SAMPLE", "source": "synthetic/raw",
         "rows": {FIRST: {"close": 105}, SECOND: {"close": 102}, END: {"close": end}}},
        {"kind": "index_total", "code": "TAIEX", "source": "synthetic/index",
         "rows": {BASE: {"close": 100}, END: {"close": 102}}}
    ]})


class SettlementTests(unittest.TestCase):
    def test_identical_inputs_produce_identical_receipt_and_one_ledger_row(self):
        item = request()
        first = settle(item, prices(), AFTER, PROGRAM)
        second = settle(json.loads(json_bytes(item)), prices(), AFTER, PROGRAM)
        row = first["settlement"]
        self.assertEqual(json_bytes(first), json_bytes(second))
        self.assertEqual((row["settlement_id"], row["excess_pp"], row["verdict"], row["big"]),
                         ("EP1-sample-a-c1", 10, "hit", True))
        self.assertEqual(row["prices"]["base"], {"date": BASE, "source": "synthetic/adjusted", "value": 100})
        self.assertEqual(row["program"], PROGRAM)
        self.assertNotEqual(row["inputs_sha256"], settle(item, prices(113), AFTER, PROGRAM)["inputs_sha256"])
        with TemporaryDirectory() as directory:
            store = PrivateStore(Path(directory))
            store.write(first, json_bytes, append=True)
            store.write(second, json_bytes, append=True)
            self.assertEqual((store.root / "settlements.jsonl").read_bytes(), json_bytes(row))
            self.assertEqual(len(list((store.root / "receipts").iterdir())), 1)
            correction = settle(item, prices(113), AFTER, PROGRAM)
            corrected = store.write(correction, json_bytes, append=True)["settlement"]
            self.assertEqual(corrected["settlement_id"], "EP1-sample-a-c2")
            self.assertEqual(corrected["supersedes"], row["settlement_id"])
            self.assertEqual(corrected["call_id"], row["call_id"])
            item["claim"]["ep"] = "EP1"
            third = settle(item, prices(113), AFTER, "b" * 40)
            self.assertEqual(store.write(third, json_bytes, append=True)["settlement"], corrected)
            self.assertEqual((store.root / "settlements.jsonl").read_bytes(),
                             json_bytes(row) + json_bytes(corrected))

    def test_imported_and_computed_coexist(self):
        receipt = settle(request(), prices(), AFTER, PROGRAM)
        with TemporaryDirectory() as directory:
            store = PrivateStore(Path(directory))
            imported = {**receipt["settlement"], "settlement_id": "EP1-sample-a", "origin": "imported"}
            path = store.root / "settlements.jsonl"
            path.write_bytes(json_bytes(imported))
            path.chmod(0o600)
            row = store.write(receipt, json_bytes, append=True)["settlement"]
            self.assertEqual(path.read_bytes(), json_bytes(imported) + json_bytes(row))

    def test_absent_or_out_of_range_version_clears_version_and_rule_ref(self):
        for version in ("missing", "測試版 next"):
            with self.subTest(version=version):
                item = request()
                item["claim"]["strategy_version"] = version
                receipt = settle(item, prices(), AFTER, PROGRAM)
                self.assertIsNone(receipt["settlement"]["strategy_version"])
                self.assertIsNone(receipt["settlement"]["rule_ref"])
                self.assertEqual(receipt["conflicts"][0]["field"], "strategy_version")
                self.assertEqual(receipt["conflicts"][0]["values"], [version])

    def test_window_open_skips_price_source_and_ledger(self):
        class NoRead:
            def read(self, *_args):
                raise AssertionError("pending must never fetch")
        receipt = settle(request(), NoRead(), datetime.fromisoformat(END + "T05:29:59+00:00"), PROGRAM)
        self.assertEqual(receipt["status"], "pending")
        self.assertIsNone(receipt["settlement"])
        self.assertEqual(settle(request(), prices(), datetime.fromisoformat(END + "T05:30:00+00:00"), PROGRAM)["status"], "hit")
        with TemporaryDirectory() as directory:
            store = PrivateStore(Path(directory))
            store.write(receipt, json_bytes, append=True)
            self.assertEqual(len(list((store.root / "receipts").iterdir())), 1)
            self.assertFalse((store.root / "settlements.jsonl").exists())

    def test_conflicting_window_and_ruler_are_reported_without_scoring(self):
        item = request()
        item["sources"][1]["rule"]["benchmark"] = "taiex_price"
        item["sources"][1]["window"] = {**DATES, "base_date": "2025-01-23"}
        receipt = settle(item, prices(), AFTER, PROGRAM)
        self.assertEqual((receipt["status"], receipt["reason"]), ("unknown", "rule_conflict"))
        self.assertEqual([c["field"] for c in receipt["conflicts"]], ["rule.benchmark", "window.base_date"])
        self.assertEqual(receipt["market_evidence"], [])

    def test_missing_explicit_version_allows_price_diagnostic_only(self):
        item = request()
        item["claim"]["strategy_version"] = None
        item["diagnose_prices"] = True
        receipt = settle(item, prices(), AFTER, PROGRAM)
        row = receipt["settlement"]
        self.assertIsNone(row["strategy_version"])
        self.assertIsNone(row["excess_pp"])
        self.assertEqual(row["prices"]["base"]["value"], 100)
        self.assertEqual(receipt["missing"], ["historical_strategy_version"])
        self.assertEqual(row["verdict"], "unknown")

    def test_exact_bands_and_first_open(self):
        self.assertEqual(settle(request(), prices(104), AFTER, PROGRAM)["status"], "void")
        rule = {"metric": "stock_return_pct", "price_basis": "adjusted_first_open",
                "bands": [band("miss", ("<", 5)), band("void", (">=", 5), ("<=", 10)),
                          band("hit", (">", 10), ("<", 20)), band("hit", (">=", 20), big=True)]}
        item = request(rule)
        for close, verdict, big in ((105, "void", False), (110, "void", False), (120, "hit", True)):
            with self.subTest(close=close):
                row = settle(item, prices(close, base=1), AFTER, PROGRAM)["settlement"]
                self.assertEqual((row["verdict"], row["big"]), (verdict, big))
                self.assertEqual(row["prices"]["base"]["date"], FIRST)
                self.assertIsNone(row["excess_pp"])

    def test_invalidation_and_missing_required_data(self):
        item = request()
        for evidence in item["sources"]:
            evidence["rule"]["invalidation"] = {"connector": "AND", "atoms": [
                {"metric": "close", "reducer": "sustained_n_of_window", "min_days": 2, "op": ">", "value": 104}
            ]}
        self.assertEqual(settle(item, prices(), AFTER, PROGRAM)["reason"], "invalidation")
        feed = prices()
        del feed.series[("raw", "SAMPLE")]["rows"][FIRST]
        self.assertEqual(settle(item, feed, AFTER, PROGRAM)["reason"], "missing_invalidation_inputs")
        del feed.series[("index_total", "TAIEX")]["rows"][END]
        receipt = settle(item, feed, AFTER, PROGRAM)
        self.assertEqual(receipt["reason"], "missing_required_prices")
        self.assertIsNone(receipt["settlement"]["prices"]["benchmark_end"])

    def test_finmind_sunday_and_transport_failure_yield_unknown(self):
        for now, expected, expected_requests in (
            (datetime(2025, 2, 8, 16, tzinfo=timezone.utc), "finmind_maintenance", 0),
            (datetime(2025, 2, 8, 23, tzinfo=timezone.utc), "price_source_unavailable", 2),
        ):
            with self.subTest(now=now):
                seen = []
                def opener(req, **_kwargs):
                    seen.append(req.full_url)
                    raise URLError("synthetic transport failure")
                finmind = FinMindPrices(token="SYNTHETIC", opener=opener, clock=lambda: now)
                receipt = settle(request(), PaidPrices(client=finmind), AFTER, PROGRAM)
                self.assertEqual((receipt["status"], receipt["reason"]), ("unknown", expected))
                self.assertEqual(len(seen), expected_requests)
                self.assertNotIn(b"SYNTHETIC", json_bytes(receipt))

    def test_git_worktree_and_linked_output_refused(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            repo = root / "repo"
            repo.mkdir()
            (repo / ".git").write_text("gitdir: elsewhere")
            with self.assertRaisesRegex(ValueError, "data_dir_inside_git"):
                PrivateStore(repo / "output")
            symlink = root / "repo-link"
            symlink.symlink_to(repo, target_is_directory=True)
            with self.assertRaisesRegex(ValueError, "data_dir_inside_git"):
                PrivateStore(symlink / "output")
            store = PrivateStore(root)
            (root / "settlements.jsonl").symlink_to(repo / ".git")
            with self.assertRaises(OSError):
                store.write(settle(request(), prices(), AFTER, PROGRAM), json_bytes, append=True)
            self.assertEqual((repo / ".git").read_text(), "gitdir: elsewhere")

    def test_profile_compilation_fails_closed(self):
        first = {"metric": "excess_return_vs_taiex_total_return_pp", "hit": "excess <= 0",
                 "miss": "excess > 0", "partial": "無平手帶"}
        doc = {"contracts": [{"call_id": "sample-a", "contract_profile": "v1"}],
               "profile_snapshots": {"v1": {"stage_b_threshold": first}},
               "large_hit_rule": "hit 且 |excess| >= 10pp"}
        rule = compile_profile(doc, "sample-a")
        self.assertEqual(rule["large_hit_min_abs"], "10")
        self.assertEqual(settle(request(rule), prices(), AFTER, PROGRAM)["status"], "miss")
        first["hit"] = "excess <= 0 or if otherwise agreed"
        with self.assertRaisesRegex(ValueError, "unsupported_frozen_threshold"):
            compile_profile(doc, "sample-a")

    def test_missing_frozen_upgrade_threshold_cannot_finalize_a_hit(self):
        threshold = {"metric": "excess_return_vs_taiex_total_return_pp", "hit": "excess < -2",
                     "miss": "excess > +2", "partial": "-2 <= excess <= +2"}
        doc = {"contracts": [{"call_id": "sample-a", "contract_profile": "frozen"}],
               "profile_snapshots": {"frozen": {"threshold": threshold}},
               "evaluation_order": ["threshold", "large_hit_upgrade"],
               "profile_snapshot_sources": {"frozen": "sample-earlier/forecast-contracts.json"}}
        rule = compile_profile(doc, "sample-a")
        item = request(rule)
        receipt = settle(item, prices(88), AFTER, PROGRAM)
        self.assertEqual(receipt["status"], "unknown")
        self.assertEqual(receipt["reason"], "missing_large_hit_threshold")
        self.assertEqual(receipt["conflicts"][0]["field"], "settle_rule.large_hit_min_abs")
        self.assertEqual(receipt["settlement"]["excess_pp"], -14)
        self.assertEqual(receipt["settlement"]["prices"]["end"]["value"], 88)
        with TemporaryDirectory() as directory:
            store = PrivateStore(Path(directory))
            store.write(receipt, json_bytes, append=True)
            self.assertFalse((store.root / "settlements.jsonl").exists())
        self.assertEqual(settle(item, prices(100), AFTER, PROGRAM)["status"], "void")
        self.assertEqual(settle(item, prices(105), AFTER, PROGRAM)["status"], "miss")
        doc["large_hit_rule"] = "hit 且 |excess| >= 10pp"
        declared = settle(request(compile_profile(doc, "sample-a")), prices(88), AFTER, PROGRAM)
        self.assertTrue(declared["settlement"]["big"])
        del doc["large_hit_rule"]
        doc["profile_snapshots"]["frozen"]["large_hit_policy"] = "none"
        disabled = settle(request(compile_profile(doc, "sample-a")), prices(88), AFTER, PROGRAM)
        self.assertEqual(disabled["status"], "hit")
        self.assertFalse(disabled["settlement"]["big"])

    def test_podcast_file_entry_compiles_frozen_rule_and_keeps_runtime_provenance(self):
        item = request()
        threshold = {"metric": "excess_return_vs_taiex_total_return_pp", "hit": "excess > +2",
                     "miss": "excess < -2", "partial": "-2 <= excess <= +2"}
        forecast = {"episode": "EP1", "window": item["claim"]["window"],
                    "contracts": [{"call_id": "sample-a", "contract_profile": "frozen"}],
                    "profile_snapshots": {"frozen": {"threshold": threshold}},
                    "large_hit_rule": "hit 且 |excess| >= 10pp"}
        item["sources"] = item["sources"][:2]
        for entry in item["sources"]:
            entry["rule"] = compile_profile(forecast, "sample-a")
        roster = {"episode": "EP1", "window": item["claim"]["window"],
                  "calls": [{"call_id": "sample-a", "scored": True, "code": "SAMPLE"}]}
        with TemporaryDirectory() as directory:
            item["podcast"] = {"window_evidence": {"base_date": BASE}}
            for name, document in (("published_calls", roster), ("forecast_contracts", forecast)):
                path = Path(directory) / (name + ".json")
                path.write_bytes(json_bytes(document))
                item["podcast"][name] = {"file": str(path), "ref": {
                    "kind": "runtime_copy", "path": "sample/" + path.name,
                    "sha256": fingerprint(document), "mtime": "2025-02-02 10:30:00"}}
            assembled = from_files(item)
            receipt = settle(assembled, prices(), AFTER, PROGRAM)
            self.assertEqual(receipt["status"], "hit")
            self.assertEqual(len(receipt["settlement"]["inputs"]["source_refs"]), 2)
            ref = item["podcast"]["published_calls"]["ref"]
            del ref["mtime"]
            with self.assertRaisesRegex(ValueError, "invalid_runtime_copy_ref"):
                settle(from_files(item), prices(), AFTER, PROGRAM)
            item["podcast"]["published_calls"]["ref"]["sha256"] = "0" * 64
            with self.assertRaisesRegex(ValueError, "podcast_source_hash_mismatch"):
                from_files(item)
        roster["calls"][0]["scored"] = False
        with self.assertRaisesRegex(ValueError, "missing_or_unscored_podcast_call"):
            build_request(item, roster, {})


if __name__ == "__main__":
    unittest.main()
