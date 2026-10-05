#!/usr/bin/env python3
"""③④同象限冷卻備案（q34-cooldown-unproven-fallback-r1）的行為測試。

EP46 起多數 published-calls.json 沒有 published_at、也沒有本人公開確認，正式 loader
只收已證明公開的帳本，冷卻因此從 EP48 起靜默失效。備案從生效週起讓「過去集數的本機
帳本」也進冷卻母體——只進冷卻，不是補公開證明。帳本全是本檔手寫的 fixture，
不讀正式 ep* 資料夾；行情是合成的 transport，代號 999x 不存在、不帶任何投資意涵。
"""
from __future__ import annotations

import contextlib
from datetime import date, timedelta
import importlib.util
import io
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest import mock


PODCAST = Path(__file__).resolve().parents[1]
MODULE_PATH = PODCAST / "tools" / "scan_biaotai.py"
SPEC = importlib.util.spec_from_file_location("scan_biaotai_cooldown_fallback", MODULE_PATH)
assert SPEC and SPEC.loader
SCAN = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SCAN)

DATA_FILES = (
    "sector-taxonomy.json",
    "ordinary-share-rule.json",
    "biaotai-policy-q34-r6-2026-08-09.json",
    "biaotai-selection-policy-a2-r1-2026-08-15.json",
    SCAN.COOLDOWN_UNPROVEN_FALLBACK_POLICY_FILE,
)
EFFECTIVE_WEEK = date(2026, 10, 9)
# 合成行情：法人淨額（張）。③雙賣取 F/T 同負、④分歧取 F 正 T 負，
# 絕對值越大排越前，所以前次已點名的四檔（2472/4958/6669/4749）原始名次都在前面。
Q3_STOCKS = {"2472": -400.0, "4958": -300.0, "9991": -200.0, "9993": -100.0}
Q4_STOCKS = {"6669": 400.0, "4749": 300.0, "9992": 200.0, "9994": 100.0}


def write_ledger(
    root: Path,
    episode: int,
    week_end: date,
    calls: list[tuple[str, int]],
    *,
    published_at: str | None = None,
    scan_gate: str | None = "PASS",
) -> None:
    """scan_gate=None 表示這集還沒有 source scan（草稿）。"""
    folder = root / f"ep{episode}"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "published-calls.json").write_text(json.dumps({
        "episode": f"EP{episode}",
        "published_at": published_at,
        "calls": [
            {"call_id": f"EP{episode}-{sid}", "code": sid,
             "card_role": "quadrants", "quadrant": quadrant}
            for sid, quadrant in calls
        ],
    }), encoding="utf-8")
    if scan_gate is not None:
        (folder / "biaotai-scan.json").write_text(json.dumps({
            "metadata": {"episode": episode, "week_end": SCAN.date_label(week_end)},
            "validation": {"official_date_gate": scan_gate},
        }), encoding="utf-8")


def write_owner_reply(root: Path, episode: int, recorded_at: str, published: bool) -> None:
    folder = root / f"ep{episode}" / "publication-confirmations"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"owner-{recorded_at[:10]}.json").write_text(json.dumps({
        "episode": f"EP{episode}",
        "source_type": "direct_owner_reply",
        "recorded_at": recorded_at,
        "published": published,
    }), encoding="utf-8")


def write_history(root: Path) -> None:
    """EP54 證明公開（只有②）；EP56 本人回覆沒發；EP58、EP60 只有本機帳本；
    EP62 是本集草稿、沒有 scan；EP64 是未來集、scan gate 失敗。"""
    write_ledger(root, 54, date(2026, 9, 11), [("2330", 2)],
                 published_at="2026-09-12T10:00:00+08:00")
    write_ledger(root, 56, date(2026, 9, 18), [("9991", 3)])
    write_owner_reply(root, 56, "2026-09-20T09:00:00+08:00", published=False)
    write_ledger(root, 58, date(2026, 9, 25),
                 [("2472", 3), ("4958", 3), ("6669", 4), ("4749", 4)])
    write_ledger(root, 60, date(2026, 10, 2), [("3037", 2)])
    write_ledger(root, 62, date(2026, 10, 9), [("2472", 3)], scan_gate=None)
    write_ledger(root, 64, date(2026, 10, 16), [("4958", 3)], scan_gate="FAIL")


def make_tree(base: Path) -> Path:
    podcast = base / "podcast"
    (podcast / "data").mkdir(parents=True)
    (podcast / "tools").mkdir()
    for name in DATA_FILES:
        shutil.copyfile(PODCAST / "data" / name, podcast / "data" / name)
    shutil.copyfile(PODCAST / 'tools/q1_rule_trial.py', podcast / 'tools/q1_rule_trial.py')
    (podcast / 'data/strategy-evaluation').mkdir()
    for name in ('q1-rule-trial-policy-v1.json', 'q1-rule-trial-owner-rulings-2026-10-06.md',
                 'q1-rule-trial-preregistration-2026-10-06.md'):
        shutil.copyfile(PODCAST / 'data/strategy-evaluation' / name, podcast / 'data/strategy-evaluation' / name)
    # 被執行的 scanner 必須是真實檔案（不是 symlink），它的 __file__ 才會指向這棵樹。
    shutil.copyfile(MODULE_PATH, podcast / "tools" / "scan_biaotai.py")
    shutil.copyfile(PODCAST / "tools" / "episode-types.json",
                    podcast / "tools" / "episode-types.json")
    registry = json.loads((PODCAST / "episode-registry.json").read_text(encoding="utf-8"))
    for episode, air_date in ((62, "2026-10-09"), (64, "2026-10-16")):
        registry["episodes"].setdefault(f"ep{episode}", {
            **registry["episodes"]["ep60"],
            "episode": episode, "air_date": air_date, "status": "in_production",
        })
    (podcast / "episode-registry.json").write_text(json.dumps(registry), encoding="utf-8")
    write_history(podcast)
    return podcast


class FallbackPolicyTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = make_tree(Path(temporary.name))

    def test_policy_is_inactive_before_its_effective_week(self) -> None:
        self.assertIsNone(SCAN.cooldown_unproven_fallback(self.root, EFFECTIVE_WEEK - timedelta(days=7)))
        active = SCAN.cooldown_unproven_fallback(self.root, EFFECTIVE_WEEK)
        self.assertEqual(active["effective_from_selection_week_end"], EFFECTIVE_WEEK.isoformat())
        self.assertEqual(active["policy_sha256"], SCAN.sha256_file(
            self.root / "data" / SCAN.COOLDOWN_UNPROVEN_FALLBACK_POLICY_FILE))

    def test_missing_or_mislabelled_policy_aborts(self) -> None:
        path = self.root / "data" / SCAN.COOLDOWN_UNPROVEN_FALLBACK_POLICY_FILE
        policy = json.loads(path.read_text(encoding="utf-8"))
        path.write_text(json.dumps({**policy, "applies_to": "q2_baseline"}), encoding="utf-8")
        with self.assertRaises(SCAN.DataAbort):
            SCAN.cooldown_unproven_fallback(self.root, EFFECTIVE_WEEK)
        path.unlink()
        with self.assertRaises(SCAN.DataAbort):
            SCAN.cooldown_unproven_fallback(self.root, EFFECTIVE_WEEK)


class FallbackLoaderTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = make_tree(Path(temporary.name))
        self.fallback = SCAN.cooldown_unproven_fallback(self.root, EFFECTIVE_WEEK)

    def load(self, **kwargs):
        return SCAN.load_published_call_ledger(
            self.root, selection_week_end=EFFECTIVE_WEEK,
            unproven_fallback=self.fallback, current_episode=62, **kwargs)

    def test_default_loader_keeps_only_proven_ledgers(self) -> None:
        calls, hashes = SCAN.load_published_call_ledger(self.root, selection_week_end=EFFECTIVE_WEEK)
        self.assertEqual({c["call_id"] for c in calls}, {"EP54-2330"})
        self.assertEqual(sorted(hashes), ["podcast/ep54/biaotai-scan.json",
                                          "podcast/ep54/published-calls.json"])

    def test_fallback_adds_past_unproven_ledgers_marked_as_unproven(self) -> None:
        calls, hashes = self.load()
        by_id = {c["call_id"]: c for c in calls}
        self.assertEqual(set(by_id), {"EP54-2330", "EP58-2472", "EP58-4958",
                                      "EP58-6669", "EP58-4749", "EP60-3037"})
        self.assertEqual(by_id["EP58-6669"]["publication_evidence"], "unproven_local_ledger")
        self.assertIs(by_id["EP58-6669"]["formally_published"], False)
        self.assertEqual(by_id["EP58-6669"]["cooldown_fallback_policy"],
                         SCAN.COOLDOWN_UNPROVEN_FALLBACK_POLICY_VERSION)
        self.assertNotIn("cooldown_fallback_policy", by_id["EP54-2330"])
        self.assertIn("podcast/ep58/published-calls.json", hashes)

    def test_owner_reply_saying_not_published_is_excluded_and_bound(self) -> None:
        denial = self.root / "ep56" / "publication-confirmations" / "owner-2026-09-20.json"
        denial_key = "podcast/ep56/publication-confirmations/owner-2026-09-20.json"
        calls, hashes = self.load()
        self.assertNotIn("EP56-9991", {c["call_id"] for c in calls})
        # 排除了這集也要留下「依哪份本人回覆排除」：回覆 bytes 綁進 hash，ledger／scan 不讀不綁。
        self.assertEqual(hashes[denial_key], SCAN.sha256_file(denial))
        self.assertNotIn("podcast/ep56/published-calls.json", hashes)
        decision = {d["episode"]: d for d in calls.fallback_decisions}["EP56"]
        self.assertEqual(decision["decision"], "excluded_owner_reply_not_published")
        self.assertEqual(decision["owner_reply"]["path"], denial_key)
        self.assertEqual(decision["owner_reply"]["sha256"], SCAN.sha256_file(denial))
        self.assertIs(decision["owner_reply"]["published"], False)
        # 回覆 bytes 變了（仍在選股日之前），收據跟著變。
        reply = json.loads(denial.read_text(encoding="utf-8"))
        denial.write_text(json.dumps({**reply, "recorded_at": "2026-09-21T09:00:00+08:00"}), encoding="utf-8")
        _, drifted = self.load()
        self.assertNotEqual(drifted[denial_key], hashes[denial_key])
        # 本人之後改口說有發（但沒附可驗證據）時，回到「本機帳本、未證明」，改口那份也綁進來。
        write_owner_reply(self.root, 56, "2026-09-27T09:00:00+08:00", published=True)
        calls, hashes = self.load()
        self.assertEqual(
            {c["call_id"]: c["publication_evidence"] for c in calls}["EP56-9991"],
            "unproven_local_ledger")
        later_key = "podcast/ep56/publication-confirmations/owner-2026-09-27.json"
        self.assertEqual(hashes[later_key], SCAN.sha256_file(self.root.parent / later_key))
        decision = {d["episode"]: d for d in calls.fallback_decisions}["EP56"]
        self.assertEqual(decision["decision"], "included_unproven_local_ledger")
        self.assertEqual(decision["owner_reply"]["path"], later_key)

    def test_included_episodes_without_owner_reply_are_receipted(self) -> None:
        calls, _ = self.load()
        decisions = {d["episode"]: d for d in calls.fallback_decisions}
        self.assertEqual(set(decisions), {"EP56", "EP58", "EP60"})
        self.assertEqual(decisions["EP58"]["decision"], "included_unproven_local_ledger")
        self.assertIsNone(decisions["EP58"]["owner_reply"])
        self.assertEqual(decisions["EP58"]["ledger_sha256"],
                         SCAN.sha256_file(self.root / "ep58" / "published-calls.json"))

    def test_current_and_future_drafts_neither_feed_nor_abort(self) -> None:
        # EP62 沒有 scan、EP64 gate=FAIL：讀了就會中止，所以必須在讀 scan 之前就排除。
        calls, hashes = self.load()
        self.assertFalse(any(c["episode"] in ("EP62", "EP64") for c in calls))
        self.assertFalse(any("/ep62/" in n or "/ep64/" in n for n in hashes))

    def test_past_unproven_ledger_with_a_broken_scan_fails_closed(self) -> None:
        (self.root / "ep58" / "biaotai-scan.json").unlink()
        with self.assertRaises(SCAN.DataAbort):
            self.load()
        write_ledger(self.root, 58, date(2026, 9, 25), [("2472", 3)], scan_gate="FAIL")
        with self.assertRaises(SCAN.DataAbort):
            self.load()

    def test_ledger_in_another_episode_folder_aborts(self) -> None:
        shutil.move(str(self.root / "ep58"), str(self.root / "ep57"))
        with self.assertRaises(SCAN.DataAbort):
            self.load()

    def test_fallback_requires_the_current_episode(self) -> None:
        with self.assertRaises(SCAN.DataAbort):
            SCAN.load_published_call_ledger(
                self.root, selection_week_end=EFFECTIVE_WEEK, unproven_fallback=self.fallback)


class MainWiringTests(unittest.TestCase):
    """跑完整 main()：只換掉行情 transport、history 與 CLI，loader／selector 都是真的。

    policy ledger 的 append 換成「原樣寫一行」：真的 append 要第二輪 selected-prefix
    preflight 才收得下（第一輪本來就帶 --no-policy-ledger-write），這裡要看的是 main
    交給 append 的那筆 record，以及 append 之前的重登檢查。
    """

    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        self.root = make_tree(self.base)
        spec = importlib.util.spec_from_file_location(
            f"scan_biaotai_tree_{id(self)}", self.root / "tools" / "scan_biaotai.py")
        assert spec and spec.loader
        self.scan = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.scan)
        self.ledger = self.base / "policy-ledger.jsonl"

    def capture_append(self, path: Path, record: dict, **_kwargs) -> str:
        with path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
        return "captured_for_test"

    def run_main(self, episode: int, week_end: date, *, ledger_write: bool = True,
                 real_append: bool = False) -> dict:
        week_start = week_end - timedelta(days=4)
        price_start = week_end - timedelta(days=7)
        days = [price_start] + [week_start + timedelta(days=i) for i in range(5)]
        stocks = {**Q3_STOCKS, **Q4_STOCKS}
        prices = {day: {"上市": {sid: {"close": 100.0, "high": 100.0, "shares": 4_000_000.0,
                                       "turnover": 400_000_000.0} for sid in stocks},
                        "上櫃": {}} for day in days}
        flows = {"上市": {sid: {"foreign_lots": lots,
                                "trust_lots": -abs(lots)} for sid, lots in stocks.items()},
                 "上櫃": {}}
        companies = {"上市": {sid: {"name": f"synthetic-{sid}", "industry_code": "24",
                                    "issued_common_shares": 100_000_000.0,
                                    "issued_common_shares_field": "synthetic_fixture"}
                              for sid in stocks},
                     "上櫃": {}}
        output = self.base / f"out-ep{episode}"
        argv = ["scan_biaotai.py", "--episode", f"ep{episode}",
                "--week-start", week_start.isoformat(), "--week-end", week_end.isoformat(),
                "--price-start", price_start.isoformat(), "--output-dir", str(output),
                "--policy-ledger", str(self.ledger), "--cache-dir", str(self.base / "cache"),
                "--history", str(self.base / "history.json"), "--no-history-write"]
        if episode >= 62:
            from q1_rule_trial import sha_bytes, latest_available_month
            snapshot = {"schema_version": "q1-rule-trial-snapshot-v1", "selection_date": week_end.isoformat(),
                        "observed_at": week_end.isoformat() + "T18:00:00+08:00",
                        "latest_month": latest_available_month(week_end), "sources": []}
            payload = json.dumps(snapshot).encode()
            file = self.base / 'synthetic-empty-revenue.json'
            file.write_bytes(payload)
            argv += ['--q1-revenue-snapshot', str(file), '--q1-revenue-snapshot-sha256', sha_bytes(payload)]
        if not ledger_write:
            argv.append("--no-policy-ledger-write")
        self.q2_inputs: list[list[str]] = []
        real_q2 = self.scan.latest_prior_published_q2_baseline

        def q2_spy(calls, **kwargs):
            self.q2_inputs.append([c["publication_evidence"] for c in calls])
            return real_q2(calls, **kwargs)

        patches = dict(
            latest_prior_published_q2_baseline=q2_spy,
            load_history=lambda *a, **k: {"weeks": [], "called_in": {}},
            fetch_price_history=lambda *a, **k: (prices, {
                "market_as_of_date": week_end.isoformat(), "snapshot_sha256": "a" * 64}),
            fetch_flow_day=lambda *a, **k: flows,
            fetch_benchmarks=lambda *a, **k: {m: {"start": 100.0, "end": 100.0, "return_pct": 0.0}
                                              for m in ("上市", "上櫃")},
            fetch_company_maps=lambda *a, **k: companies,
            fetch_corporate_actions=lambda *a, **k: ({}, {}, {"tpex_covers_window": True}),
        )
        if not real_append:
            patches["append_policy_week_record"] = self.capture_append
        with mock.patch.multiple(self.scan, **patches), \
                mock.patch.object(self.scan.sys, "argv", argv), \
                mock.patch.object(self.scan.urllib.request, "urlopen",
                                  side_effect=AssertionError("network forbidden")), \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(self.scan.main(), 0)
        return json.loads((output / "biaotai-scan.json").read_text(encoding="utf-8"))

    def ledger_rows(self) -> list[dict]:
        return [json.loads(line) for line in self.ledger.read_text(encoding="utf-8").splitlines()]

    def test_effective_week_cools_down_unproven_past_calls_through_main(self) -> None:
        result = self.run_main(62, EFFECTIVE_WEEK)
        roster = {key: [r["stock_id"] for r in result[key]]
                  for key in ("flow_out_ranking", "divergence_ranking")}
        # 9991 只在本人說沒發的 EP56 出現過，所以不冷卻；EP58 四檔冷卻。
        self.assertEqual(roster, {"flow_out_ranking": ["9991", "9993"],
                                  "divergence_ranking": ["9992", "9994"]})
        cooled = {r["stock_id"]: r["previous_published_call"] for r in result["same_quadrant_cooldown"]}
        self.assertEqual(set(cooled), {"2472", "4958", "6669", "4749"})
        self.assertTrue(all(p["publication_evidence"] == "unproven_local_ledger" for p in cooled.values()))
        self.assertEqual(result["same_quadrant_cooldown_fallback"]["fallback_episodes"], ["EP58", "EP60"])
        self.assertEqual(
            {d["episode"]: d["decision"] for d in result["same_quadrant_cooldown_fallback"]["decisions"]},
            {"EP56": "excluded_owner_reply_not_published",
             "EP58": "included_unproven_local_ledger", "EP60": "included_unproven_local_ledger"})
        # Q2 baseline 仍只吃已證明公開的母體：來源是 EP54，不是更晚的 EP58／EP60。
        self.assertEqual(self.q2_inputs, [["published_at"]])
        record = self.ledger_rows()[0]
        self.assertEqual(record["q2_entry_baseline"]["source_episode"], "EP54")
        hashes = record["input_hashes"]
        self.assertEqual(
            hashes[f"cooldown_policy:podcast/data/{SCAN.COOLDOWN_UNPROVEN_FALLBACK_POLICY_FILE}"],
            SCAN.sha256_file(self.root / "data" / SCAN.COOLDOWN_UNPROVEN_FALLBACK_POLICY_FILE))
        self.assertIn("cooldown:podcast/ep58/published-calls.json", hashes)
        self.assertIn("cooldown:podcast/ep56/publication-confirmations/owner-2026-09-20.json", hashes)
        self.assertNotIn("cooldown:podcast/ep56/published-calls.json", hashes)
        self.assertFalse(any("/ep62/" in n or "/ep64/" in n for n in hashes))

    def test_week_before_the_policy_keeps_the_old_population_and_identity(self) -> None:
        result = self.run_main(60, date(2026, 10, 2))
        self.assertEqual([r["stock_id"] for r in result["flow_out_ranking"]], ["2472", "4958"])
        self.assertEqual(result["same_quadrant_cooldown"], [])
        self.assertNotIn("same_quadrant_cooldown_fallback", result)
        hashes = self.ledger_rows()[0]["input_hashes"]
        self.assertFalse(any(n.startswith(("cooldown:", "cooldown_policy:")) for n in hashes))

    def assert_other_producer_week_is_not_reregistered(self, episode: int, week_end: date) -> None:
        self.ledger.write_text(json.dumps({
            "selection_week_end": week_end.isoformat(),
            "input_hashes": {"producer:scan_biaotai.py": "0" * 64},
        }) + "\n", encoding="utf-8")
        before = self.ledger.read_bytes()
        # 用真的 append：中止要發生在 append 之前，所以 ledger 一個 byte 都不能多（沒有 week_void）。
        with self.assertRaises(self.scan.DataAbort) as caught:
            self.run_main(episode, week_end, real_append=True)
        self.assertIn("本版不得重登這週", str(caught.exception))
        self.assertEqual(self.ledger.read_bytes(), before)
        # 唯讀比較仍可跑，且不寫 ledger。
        self.run_main(episode, week_end, ledger_write=False, real_append=True)
        self.assertEqual(self.ledger.read_bytes(), before)

    def test_effective_week_registered_by_another_producer_is_not_reregistered(self) -> None:
        self.assert_other_producer_week_is_not_reregistered(62, EFFECTIVE_WEEK)

    def test_week_before_the_policy_registered_by_another_producer_is_not_reregistered(self) -> None:
        # 生效前的週沒有任何冷卻 hash，但新 producer 的 SHA 本身就會讓它變成 week_void（Codex R2-N1）。
        self.assert_other_producer_week_is_not_reregistered(60, date(2026, 10, 2))

    def test_week_registered_under_the_policy_by_an_earlier_build_still_reaches_append(self) -> None:
        # 首筆已帶本政策標記：檢查只擋「本次 rollout 前」的登記，之後的版本差異仍交給既有 week_void 判定。
        policy_key = f"cooldown_policy:podcast/data/{SCAN.COOLDOWN_UNPROVEN_FALLBACK_POLICY_FILE}"
        self.ledger.write_text(json.dumps({
            "selection_week_end": EFFECTIVE_WEEK.isoformat(),
            "input_hashes": {"producer:scan_biaotai.py": "0" * 64, policy_key: "1" * 64},
        }) + "\n", encoding="utf-8")
        self.run_main(62, EFFECTIVE_WEEK)
        self.assertEqual(len(self.ledger_rows()), 2)

    def test_week_before_the_policy_first_registered_by_this_producer_can_run_again(self) -> None:
        first = self.run_main(60, date(2026, 10, 2))
        second = self.run_main(60, date(2026, 10, 2))
        rows = self.ledger_rows()
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["input_hashes"], rows[1]["input_hashes"])
        self.assertEqual(first["flow_out_ranking"], second["flow_out_ranking"])

    def test_week_first_registered_under_the_policy_can_run_again(self) -> None:
        first = self.run_main(62, EFFECTIVE_WEEK)
        second = self.run_main(62, EFFECTIVE_WEEK)
        rows = self.ledger_rows()
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["input_hashes"], rows[1]["input_hashes"])
        self.assertEqual(first["flow_out_ranking"], second["flow_out_ranking"])


if __name__ == "__main__":
    unittest.main()
