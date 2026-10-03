#!/usr/bin/env python3
"""Behavior tests for the Round 6 four-quadrant biaotai policy."""
from __future__ import annotations

import copy
from datetime import date, datetime, timedelta
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest import mock


MODULE_PATH = Path(__file__).resolve().parents[1] / "tools" / "scan_biaotai.py"
POLICY_PATH = (
    Path(__file__).resolve().parents[1]
    / "data"
    / "biaotai-policy-q34-r6-2026-08-09.json"
)
SPEC = importlib.util.spec_from_file_location("scan_biaotai", MODULE_PATH)
assert SPEC and SPEC.loader
SCAN = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SCAN)
POLICY, POLICY_SHA256 = SCAN.load_policy(POLICY_PATH)
SELECTION_POLICY_PATH = (
    Path(__file__).resolve().parents[1]
    / "data"
    / "biaotai-selection-policy-a2-r1-2026-08-15.json"
)
SELECTION_POLICY, SELECTION_POLICY_SHA256 = SCAN.load_selection_policy(
    SELECTION_POLICY_PATH
)
A3_SELECTION_POLICY_PATH = (
    Path(__file__).resolve().parents[1]
    / "data"
    / "biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json"
)
A3_SELECTION_POLICY, A3_SELECTION_POLICY_SHA256 = SCAN.load_selection_policy(
    A3_SELECTION_POLICY_PATH
)
A3_TRADING_DAYS = [
    "2026-08-17(Mon)",
    "2026-08-18(Tue)",
    "2026-08-19(Wed)",
    "2026-08-20(Thu)",
    "2026-08-21(Fri)",
]


def evidence_row(
    stock_id: str,
    *,
    foreign_lots: float,
    trust_lots: float,
    recent2_foreign_lots: float,
    recent2_trust_lots: float,
    raw_return_pct: float,
    excess_pct_points: float,
    industry_code: str,
    issued_common_shares: float = 100_000_000,
) -> dict:
    ratio = min(abs(foreign_lots), abs(trust_lots)) * 1000 / issued_common_shares
    return {
        "stock_id": stock_id,
        "name": f"fixture-{stock_id}",
        "market": "上市",
        "industry_code": industry_code,
        "industry": f"industry-{industry_code}",
        "metrics": {
            "foreign_lots": foreign_lots,
            "trust_lots": trust_lots,
            "recent2_foreign_lots": recent2_foreign_lots,
            "recent2_trust_lots": recent2_trust_lots,
            "avg_daily_volume_lots": 4_000,
            "issued_common_shares": issued_common_shares,
            "weak_share_ratio": ratio,
            "raw_return_pct": raw_return_pct,
            "adjusted_return_pct": raw_return_pct,
            "excess_pct_points": excess_pct_points,
            "price_state": "latent",
        },
        "gates": {
            "liquidity_at_least_50m": True,
            "close_at_least_5": True,
            "corporate_action_verified": True,
        },
        "status": {
            "called_in_status": None,
            "called_in_label": None,
            "last_day_fading": False,
        },
    }


def evaluate_12(**overrides: object) -> dict:
    values = {
        "foreign_lots": 100.0,
        "trust_lots": 100.0,
        "recent2_foreign_lots": 30.0,
        "recent2_trust_lots": 30.0,
        "q": 0.03,
        "raw_return_pct": 2.0,
        "end_close": 200.0,
        "issued_shares": 100_000_000.0,
        "liquidity_pass": True,
        "price_floor_pass": True,
        "corporate_action_verified": True,
        "regime_price_gate_pass": True,
        "policy": POLICY,
        "entry_class": SCAN.SignalEntryClass.NEW,
    }
    values.update(overrides)
    return SCAN.evaluate_quadrants_1_2(**values)


Q2_FIXTURE_RECORD_EPISODE = 46

class PolicyAndSharesTests(unittest.TestCase):
    def test_policy_locks_round6_parameters_and_round7_q4_disclosure(self) -> None:
        self.assertEqual(POLICY["q1_share_floor"], 0.0002)
        self.assertEqual(POLICY["q1_weak_ntd_floor"], 10_000_000)
        self.assertEqual(POLICY["q3_share_floor"], 0.001)
        self.assertEqual(POLICY["q4_share_floor"], 0.001)
        self.assertEqual(POLICY["q4_narrative_ratio"], 5)
        self.assertEqual(POLICY["ranking"], "weak_share_ratio")
        self.assertEqual(POLICY["q4_public_capacity"], 2)
        self.assertEqual(POLICY["q4_shadow_top_k"], 2)
        self.assertEqual(POLICY["q4_disclosure"], "required")
        self.assertEqual(
            POLICY["q4_disclosure_payload"]["historical_record"],
            {
                "published_count": 12,
                "opened_count": 12,
                "pending_count": 0,
                "tie_count": 0,
                "effective_denominator": 12,
                "hit_count": 8,
                "miss_count": 4,
            },
        )
        self.assertEqual(
            [
                [call["stock_id"] for call in pair["calls"]]
                for pair in POLICY["q4_disclosure_payload"]["opened_pairs"]
            ],
            [
                ["1303", "2618"],
                ["2880", "2892"],
                ["1303", "2330"],
                ["4551", "5434"],
                ["3583", "6515"],
                ["2316", "2428"],
            ],
        )
        self.assertNotIn("selection_limit_evidence", POLICY["q4_disclosure_payload"])
        self.assertEqual(POLICY["same_quadrant_cooldown_complete_weeks"], 8)
        self.assertEqual(POLICY["review_after_valid_complete_weeks"], 8)
        self.assertEqual(POLICY["shares_source"], "issued_common_shares_field")
        self.assertRegex(POLICY_SHA256, r"^[0-9a-f]{64}$")

    def test_official_share_fields_are_direct_and_missing_values_fail_closed(self) -> None:
        twse = {
            "公司代號": "910322",
            "已發行普通股數或TDR原股發行股數": "5,620,600,000",
            "實收資本額": "916513457",
            "普通股每股面額": "美金0.0050元",
        }
        tpex = {
            "SecuritiesCompanyCode": "fixture",
            "IssueShares": "123,456,789",
            "Paidin.Capital.NTDollars": "9876543210",
            "ParValueOfCommonStock": "10",
        }
        self.assertEqual(SCAN.issued_common_shares(twse, "上市"), 5_620_600_000)
        self.assertEqual(SCAN.issued_common_shares(tpex, "上櫃"), 123_456_789)
        with self.assertRaisesRegex(SCAN.DataAbort, "不得以實收資本額÷面額或 0 代替"):
            SCAN.issued_common_shares(
                {"公司代號": "6969", "實收資本額": "709197208", "普通股每股面額": "無面額"},
                "上市",
            )
        with self.assertRaisesRegex(SCAN.DataAbort, "缺值／非正數"):
            SCAN.weak_share_ratio(100, 100, 0)


class QuadrantOneTwoTests(unittest.TestCase):
    def test_normal_week_regime_gate_matches_q1_plus_three_ceiling(self) -> None:
        for value in (2.333333, 3.0):
            passed, detail = SCAN.normal_week_price_gate(
                raw_return_pct=value,
                adjusted_return_pct=value,
                corporate_action_present=False,
                excess_pct_points=-0.1,
            )
            self.assertTrue(passed)
            self.assertIn("raw event-aware R<=+3%", detail)

        above, _ = SCAN.normal_week_price_gate(
            raw_return_pct=3.000001,
            adjusted_return_pct=3.000001,
            corporate_action_present=False,
            excess_pct_points=5.0,
        )
        self.assertFalse(above)

    def test_normal_week_regime_gate_uses_adjusted_return_for_corporate_action(self) -> None:
        passed, detail = SCAN.normal_week_price_gate(
            raw_return_pct=5.0,
            adjusted_return_pct=2.5,
            corporate_action_present=True,
            excess_pct_points=-1.0,
        )
        self.assertTrue(passed)
        self.assertIn("adjusted event-aware R<=+3%", detail)

    def test_q1_replaces_500_lots_with_share_and_ntd_floors(self) -> None:
        result = evaluate_12()
        self.assertEqual(result["raw_price_stage"], "q1")
        self.assertFalse(result["q2_continuation_lots_gate_pass"])
        self.assertTrue(result["q1_scale_pass"])
        self.assertTrue(result["authoritative_price_stage_gate_pass"])
        self.assertTrue(result["trigger"])

    def test_continuation_q2_keeps_each_500_lots_gate(self) -> None:
        below = evaluate_12(
            raw_return_pct=16.0,
            entry_class=SCAN.SignalEntryClass.CONTINUATION,
        )
        at_floor = evaluate_12(
            raw_return_pct=16.0,
            foreign_lots=500.0,
            trust_lots=500.0,
            entry_class=SCAN.SignalEntryClass.CONTINUATION,
        )
        self.assertEqual(below["raw_price_stage"], "q2")
        self.assertFalse(below["trigger"])
        self.assertEqual(
            below["q2_entry_gate"]["rule_id"],
            "q2_continuation_foreign_and_trust_each_at_least_500_lots",
        )
        self.assertTrue(at_floor["trigger"])

    def test_new_q2_replaces_each_500_lots_with_strict_raw_return_gate(self) -> None:
        result = evaluate_12(
            raw_return_pct=20.242,
            foreign_lots=210.0,
            trust_lots=293.0,
            entry_class=SCAN.SignalEntryClass.NEW,
        )
        self.assertFalse(result["q2_continuation_lots_gate_pass"])
        self.assertTrue(result["q2_new_raw_return_gt_20"])
        self.assertTrue(result["q2_entry_gate_pass"])
        self.assertTrue(result["authoritative_price_stage_gate_pass"])
        self.assertTrue(result["trigger"])
        self.assertEqual(result["entry_class"], "new")

    def test_new_q2_raw_return_boundary_is_strictly_greater_than_20(self) -> None:
        at_boundary = evaluate_12(raw_return_pct=20.0)
        epsilon_above = evaluate_12(raw_return_pct=20.000001)
        self.assertFalse(at_boundary["q2_entry_gate_pass"])
        self.assertFalse(at_boundary["trigger"])
        self.assertTrue(epsilon_above["q2_entry_gate_pass"])
        self.assertTrue(epsilon_above["trigger"])

    def test_new_q2_keeps_every_shared_gate(self) -> None:
        failing_cases = {
            "weekly_dual_buy": {"foreign_lots": 0.0},
            "q_at_least_0_02": {"q": 0.019999},
            "recent2_both_positive": {"recent2_trust_lots": 0.0},
            "common_pass": {"liquidity_pass": False},
            "regime_price_gate": {"regime_price_gate_pass": False},
        }
        for gate, overrides in failing_cases.items():
            with self.subTest(gate=gate):
                result = evaluate_12(raw_return_pct=20.5, **overrides)
                self.assertTrue(result["q2_entry_gate_pass"])
                self.assertFalse(result[gate])
                self.assertFalse(result["trigger"])

    def test_continuation_does_not_bypass_500_lots_when_raw_return_is_high(self) -> None:
        result = evaluate_12(
            raw_return_pct=30.0,
            foreign_lots=500.0,
            trust_lots=499.999,
            entry_class=SCAN.SignalEntryClass.CONTINUATION,
        )
        self.assertTrue(result["q2_new_raw_return_gt_20"])
        self.assertFalse(result["q2_entry_gate_pass"])
        self.assertFalse(result["trigger"])

    def test_q2_entry_gate_rejects_presentation_status_text(self) -> None:
        with self.assertRaisesRegex(TypeError, "SignalEntryClass"):
            SCAN.evaluate_q2_entry_gate(
                entry_class="續訊號・第 2 週",
                foreign_lots=1_000,
                trust_lots=1_000,
                raw_return_pct=30,
            )

    def test_q2_policy_metadata_records_owner_override_and_review_start(self) -> None:
        self.assertEqual(
            SCAN.RULE_VERSION, "v5.1-a2-provisional-r1-2026-08-15"
        )
        self.assertEqual(
            SCAN.Q2_ENTRY_POLICY["new"]["raw_return_operator"], ">"
        )
        self.assertEqual(
            SCAN.Q2_ENTRY_POLICY["new"]["raw_return_threshold_pct"], 20.0
        )
        self.assertFalse(SCAN.q2_entry_policy_review_eligible(46))
        self.assertFalse(SCAN.q2_entry_policy_review_eligible(47))
        self.assertTrue(SCAN.q2_entry_policy_review_eligible(48))

    def test_q1_weak_ntd_backstop_is_real(self) -> None:
        result = evaluate_12(end_close=50.0)
        self.assertTrue(result["q1_share_floor_pass"])
        self.assertFalse(result["q1_weak_ntd_floor_pass"])
        self.assertFalse(result["trigger"])


def q2_selection_row(
    stock_id: str,
    *,
    entry_class: SCAN.SignalEntryClass,
    foreign_lots: float,
    trust_lots: float,
    raw_return_pct: float,
    display_score: float,
    industry_code: str,
) -> dict:
    evaluation = evaluate_12(
        entry_class=entry_class,
        foreign_lots=foreign_lots,
        trust_lots=trust_lots,
        raw_return_pct=raw_return_pct,
    )
    return {
        "stock_id": stock_id,
        "name": f"fixture-{stock_id}",
        "market": "上市",
        "industry_code": industry_code,
        "industry": f"industry-{industry_code}",
        "metrics": {
            "display_bucket": "expressed",
            "price_state": "expressed",
            "display_score": display_score,
            "raw_lane_score": display_score,
            "foreign_lots": foreign_lots,
            "trust_lots": trust_lots,
            "adjusted_return_pct": raw_return_pct,
            "excess_pct_points": 8.0,
        },
        "gates": {"quadrant_1_2": evaluation},
        "status": {
            "trigger": evaluation["trigger"],
            "label": "fixture",
            "called_in_status": None,
            "called_in_label": None,
            "previous_total_buy_lots": None,
            "trigger_streak_weeks": 1,
            "last_day_fading": False,
        },
    }


class QuadrantTwoRosterTests(unittest.TestCase):
    def test_hybrid_roster_keeps_3017_then_selects_3443_over_6446(self) -> None:
        rows = [
            q2_selection_row(
                "3017",
                entry_class=SCAN.SignalEntryClass.CONTINUATION,
                foreign_lots=900,
                trust_lots=600,
                raw_return_pct=16.0,
                display_score=85.0,
                industry_code="25",
            ),
            q2_selection_row(
                "3443",
                entry_class=SCAN.SignalEntryClass.NEW,
                foreign_lots=210,
                trust_lots=293,
                raw_return_pct=20.242,
                display_score=30.2471,
                industry_code="24",
            ),
            q2_selection_row(
                "6446",
                entry_class=SCAN.SignalEntryClass.NEW,
                foreign_lots=120,
                trust_lots=110,
                raw_return_pct=23.0,
                display_score=27.1544,
                industry_code="22",
            ),
        ]
        selected, overflow, _ = SCAN.select_quadrants_1_2(rows)
        self.assertEqual(
            [row["stock_id"] for row in selected["expressed"]],
            ["3017", "3443"],
        )
        self.assertEqual(
            [(row["stock_id"], row["overflow_reason"]) for row in overflow],
            [("6446", "lane_capacity")],
        )
        self.assertEqual(
            rows[1]["gates"]["quadrant_1_2"]["q2_entry_gate"],
            {
                "policy_version": SCAN.Q2_ENTRY_POLICY_VERSION,
                "entry_class": "new",
                "rule_id": "q2_new_raw_weekly_return_gt_20",
                "passed": True,
            },
        )


def a2_q1_selection_row(
    stock_id: str,
    *,
    foreign_lots: float,
    trust_lots: float,
    q: float,
    weak_ntd: float,
    persistence: float,
    industry_code: str = "24",
    excess_pct_points: float = 5.0,
    common_base_gate_pass: bool = True,
    weekly_dual_buy: bool | None = None,
    recent2_both_positive: bool | None = None,
    market: str = "上市",
    benchmark_name: str | None = None,
    daily_institutional: list[dict] | None = None,
) -> dict:
    issued_shares = 100_000_000.0
    evaluation = evaluate_12(
        foreign_lots=foreign_lots,
        trust_lots=trust_lots,
        q=q,
        issued_shares=issued_shares,
        adjusted_return_pct=2.0,
        corporate_action_present=False,
        selection_policy=SELECTION_POLICY,
    )
    weak_share = min(foreign_lots, trust_lots) * 1000 / issued_shares
    expected_benchmark_name = (
        "加權價指數 FMTQIK"
        if market == "上市"
        else "櫃買價指數 tradingIndex"
    )
    return {
        "stock_id": stock_id,
        "name": f"fixture-{stock_id}",
        "market": market,
        "industry_code": industry_code,
        "industry": f"industry-{industry_code}",
        "benchmark": {
            "name": benchmark_name or expected_benchmark_name,
        },
        "daily_institutional": copy.deepcopy(
            daily_institutional
            if daily_institutional is not None
            else [
                {
                    "date": day,
                    "market": market,
                    "official_source_row_present": True,
                    "foreign_lots": 1.0,
                    "trust_lots": 1.0,
                }
                for day in A3_TRADING_DAYS
            ]
        ),
        "metrics": {
            "display_bucket": "latent",
            "price_state": "latent",
            "display_score": 1.0,
            "raw_lane_score": 1.0,
            "foreign_lots": foreign_lots,
            "trust_lots": trust_lots,
            "weak_share_ratio": weak_share,
            "weak_ntd": weak_ntd,
            "q_weaker_side_over_adv": q,
            "persistence": persistence,
            "adjusted_return_pct": 2.0,
            "excess_pct_points": excess_pct_points,
        },
        "gates": {
            "liquidity_at_least_50m": common_base_gate_pass,
            "close_at_least_5": common_base_gate_pass,
            "corporate_action_verified": common_base_gate_pass,
            "quadrant_1_2": {
                **evaluation,
                "weekly_dual_buy": (
                    evaluation["weekly_dual_buy"]
                    if weekly_dual_buy is None
                    else weekly_dual_buy
                ),
                "recent2_both_positive": (
                    evaluation["recent2_both_positive"]
                    if recent2_both_positive is None
                    else recent2_both_positive
                ),
            },
        },
        "status": {
            "trigger": evaluation["trigger"],
            "label": "fixture",
            "called_in_status": None,
            "called_in_label": None,
            "previous_total_buy_lots": None,
            "trigger_streak_weeks": 1,
            "last_day_fading": False,
        },
    }


def a3_peer_row(
    stock_id: str,
    *,
    industry_code: str,
    excess_pct_points: float,
    common_base_gate_pass: bool = True,
    weekly_dual_buy: bool = False,
    recent2_both_positive: bool = False,
    market: str = "上市",
    benchmark_name: str | None = None,
) -> dict:
    row = a2_q1_selection_row(
        stock_id,
        foreign_lots=100,
        trust_lots=100,
        q=0.03,
        weak_ntd=20_000_000,
        persistence=0.5,
        industry_code=industry_code,
        excess_pct_points=excess_pct_points,
        common_base_gate_pass=common_base_gate_pass,
        weekly_dual_buy=weekly_dual_buy,
        recent2_both_positive=recent2_both_positive,
        market=market,
        benchmark_name=benchmark_name,
    )
    row["status"]["trigger"] = False
    row["status"]["label"] = "peer-only"
    return row


class A2ProvisionalSelectionTests(unittest.TestCase):
    def test_special_friday_binds_registry_exception_original_slot(self) -> None:
        registry = {
            "episodes": {
                "ep48": {
                    "episode": 48,
                    "air_date": "2026-08-22",
                    "weekday": "sat",
                    "slot_type": "fri",
                    "exception": {"original_slot": "2026-08-21(Fri)"},
                }
            }
        }
        episode_types = {
            "types": {
                "fri": {"id": "fri", "expected_weekday": "fri"},
            }
        }
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            registry_path = root / "episode-registry.json"
            types_path = root / "episode-types.json"
            registry_path.write_text(json.dumps(registry), encoding="utf-8")
            types_path.write_text(json.dumps(episode_types), encoding="utf-8")
            with self.assertRaisesRegex(
                SCAN.DataAbort,
                "2026-08-14 未綁定 ep48 canonical selection slot 2026-08-21",
            ):
                SCAN.load_episode_contract_snapshot(
                    episode=48,
                    selection_slot_date=date(2026, 8, 14),
                    registry_path=registry_path,
                    types_path=types_path,
                )
            loaded = SCAN.load_episode_contract_snapshot(
                episode=48,
                selection_slot_date=date(2026, 8, 21),
                registry_path=registry_path,
                types_path=types_path,
            )
            self.assertEqual(
                loaded["registry_entry"]["exception"]["original_slot"],
                "2026-08-21(Fri)",
            )

    def test_first_pass_symlink_escape_fails_before_materialization(self) -> None:
        ranked = {key: [] for key in ("q1", "q2", "q3", "q4")}
        selection_snapshot = SCAN.canonical_payload_sha256({
            "selection_slot_date": "2026-08-21",
            "market_as_of_date": "2026-08-20",
            "selection_policy_sha256": SELECTION_POLICY_SHA256,
            "provisional_rankings": ranked,
        })
        owner_exclusion = {
            "episode": "EP48",
            "owner_override_episode": "EP46",
            "owner_override_counts_toward_validation": False,
            "excluded": False,
        }
        receipt = {
            "contract_version": "selected-prefix-preflight-v1",
            "gate": "PASS",
            "selection_slot_date": "2026-08-21",
            "market_as_of_date": "2026-08-20",
            "as_of_date": "2026-08-20",
            "end_date_exclusive": "2026-08-21",
            "scan_sha256": "a" * 64,
            "first_pass_snapshot_path": "selection-first-pass.json",
            "source_hashes": {
                "selection_policy": SELECTION_POLICY_SHA256,
                "selection_snapshot": selection_snapshot,
                "first_pass_scan": "a" * 64,
            },
            "owner_override_exclusion": owner_exclusion,
            "ep46_excluded_from_validation": False,
        }
        with tempfile.TemporaryDirectory() as episode_temporary:
            with tempfile.TemporaryDirectory() as outside_temporary:
                episode_root = Path(episode_temporary)
                outside = Path(outside_temporary) / "outside.json"
                outside.write_text("{}", encoding="utf-8")
                (episode_root / "selection-first-pass.json").symlink_to(outside)
                receipt_path = episode_root / "selection-preflight.json"
                receipt_path.write_text(json.dumps(receipt), encoding="utf-8")
                with self.assertRaisesRegex(
                    SCAN.DataAbort,
                    "first-pass snapshot realpath 逃出 episode canonical raw root",
                ):
                    SCAN.materialize_selected_prefix_receipt(
                        receipt_path,
                        ranked_rows={key: [] for key in ranked},
                        shadow_ranked_rows=[],
                        selection_slot_date=date(2026, 8, 21),
                        market_as_of_date=date(2026, 8, 20),
                        selection_policy_sha256=SELECTION_POLICY_SHA256,
                        owner_override_exclusion=owner_exclusion,
                        experiment_required=True,
                    )

    def test_holiday_friday_freezes_last_complete_dual_market_day(self) -> None:
        class FixtureFetcher:
            def __init__(self) -> None:
                self.sources: dict[str, dict[str, str]] = {}

        fetcher = FixtureFetcher()

        def price_day(_fetcher: FixtureFetcher, day: date) -> dict | None:
            compact_day = day.strftime("%Y%m%d")
            _fetcher.sources[f"mi_{compact_day}.json"] = {"sha256": "1" * 64}
            _fetcher.sources[f"tpexq_{compact_day}.json"] = {"sha256": "2" * 64}
            if day == date(2026, 8, 14):
                return None
            return {
                "上市": {"1001": {"close": 100.0}},
                "上櫃": {"2001": {"close": 100.0}},
            }

        with mock.patch.object(SCAN, "fetch_price_day", side_effect=price_day):
            sessions, calendar = SCAN.fetch_price_history(
                fetcher,
                date(2026, 8, 14),
                required_dates=[date(2026, 8, 13)],
                minimum_sessions=1,
                now_taipei=datetime(2026, 8, 15, 12),
            )
        self.assertEqual(max(sessions), date(2026, 8, 13))
        self.assertEqual(calendar["selection_slot_date"], "2026-08-14")
        self.assertEqual(calendar["market_as_of_date"], "2026-08-13")
        self.assertEqual(
            [(row["date"], row["status"]) for row in calendar["observations"]],
            [("2026-08-13", "COMPLETE"), ("2026-08-14", "CLOSED")],
        )

    def test_market_calendar_refuses_to_call_current_friday_closed_before_postclose(self) -> None:
        # 5c7c9e7 把同日最早可選股時間改成 15:00（錄前早版要在下午跑，完整度另由雙市場檢查守），
        # 所以「盤後前」要用 15:00 之前的時間測；原本的 19:00 已在門檻之後，會一路走到抓資料。
        with self.assertRaisesRegex(SCAN.DataAbort, "尚未到安全盤後時間"):
            SCAN.fetch_price_history(
                mock.Mock(sources={}),
                date(2026, 8, 14),
                required_dates=[],
                minimum_sessions=1,
                now_taipei=datetime(2026, 8, 14, 14, 59),
            )

    def test_market_calendar_refuses_empty_current_friday_after_postclose(self) -> None:
        with mock.patch.object(SCAN, "fetch_price_day", return_value=None) as fetch_day:
            with self.assertRaisesRegex(SCAN.DataAbort, "不得把出刊日當休市"):
                SCAN.fetch_price_history(
                    mock.Mock(sources={}),
                    date(2026, 8, 14),
                    required_dates=[date(2026, 8, 13)],
                    minimum_sessions=1,
                    now_taipei=datetime(2026, 8, 14, 20, 30),
                )
        fetch_day.assert_called_once_with(
            mock.ANY, date(2026, 8, 14), require_complete=True
        )

    def test_union_issuance_hash_matches_cross_runtime_canonical_fixture(self) -> None:
        exclusion = {
            "episode": "EP48",
            "owner_override_episode": "EP46",
            "owner_override_counts_toward_validation": False,
            "excluded": False,
        }
        episode_contract_sha256 = (
            "e459f724ede877dd75160da13e58feb5423f9387c946ed6584c48e8243e19502"
        )
        market_calendar_sha256 = (
            "e5d4ed35961bef96871c2ff488f6fdc196bcee7fc47f986846331d2a4f8baac6"
        )
        issuance = SCAN.selection_experiment_issuance_contract(
            episode=48,
            selection_slot_date=date(2026, 8, 14),
            market_as_of_date=date(2026, 8, 14),
            episode_contract_snapshot_sha256=episode_contract_sha256,
            market_calendar_snapshot_sha256=market_calendar_sha256,
            owner_override_exclusion=exclusion,
        )
        self.assertEqual(
            SCAN.canonical_payload_sha256(issuance),
            "9e0f6af8d91ee855fcd6ff28a4d9294942343d153c75f07881faa101204dee9c",
        )
        self.assertEqual(
            SCAN.selection_experiment_snapshot_sha256(
                selection_slot_date=date(2026, 8, 14),
                market_as_of_date=date(2026, 8, 14),
                selection_policy_sha256="a" * 64,
                episode_contract_snapshot_sha256=episode_contract_sha256,
                market_calendar_snapshot_sha256=market_calendar_sha256,
                owner_override_exclusion=exclusion,
                live_ranked_stock_ids=["1001", "1002"],
                shadow_ranked_stock_ids=["1002", "1001"],
                issuance_contract=issuance,
            ),
            "92433341bcc70fd700ba0c358e8d9b5d548e54ed2b1e6fe8d19fe1ca6265d60e",
        )

    def test_cli_exposes_canonical_second_pass_receipt_flag(self) -> None:
        argv = [
            "scan_biaotai.py",
            "--episode", "ep46",
            "--week-start", "2026-08-10",
            "--week-end", "2026-08-14",
            "--price-start", "2026-08-07",
            "--selection-preflight", "/tmp/receipt.json",
        ]
        with mock.patch.object(SCAN.sys, "argv", argv):
            args = SCAN.parse_args()
        self.assertEqual(args.selection_preflight, Path("/tmp/receipt.json"))

    def test_q1_event_aware_price_stage_uses_adjusted_only_when_action_exists(self) -> None:
        adjusted = evaluate_12(
            raw_return_pct=-6.188467,
            adjusted_return_pct=-2.531646,
            corporate_action_present=True,
            selection_policy=SELECTION_POLICY,
        )
        raw = evaluate_12(
            raw_return_pct=-6.188467,
            adjusted_return_pct=-2.531646,
            corporate_action_present=False,
            selection_policy=SELECTION_POLICY,
        )
        unknown = evaluate_12(
            raw_return_pct=2.0,
            adjusted_return_pct=2.0,
            corporate_action_present=True,
            corporate_action_verified=False,
            selection_policy=SELECTION_POLICY,
        )
        self.assertEqual(adjusted["price_stage"], "q1")
        self.assertEqual(adjusted["price_stage_basis"], "adjusted_return_pct")
        self.assertTrue(adjusted["trigger"])
        self.assertEqual(raw["price_stage"], "outside")
        self.assertFalse(raw["trigger"])
        self.assertEqual(unknown["price_stage"], "UNKNOWN")
        self.assertFalse(unknown["trigger"])

    def test_q1_price_stage_serializes_one_rounded6_canonical_value(self) -> None:
        raw_full_precision = -2.6766595289
        result = evaluate_12(
            raw_return_pct=raw_full_precision,
            adjusted_return_pct=raw_full_precision,
            corporate_action_present=False,
            selection_policy=SELECTION_POLICY,
        )
        evidence_metric = SCAN.rounded(raw_full_precision, 6)
        self.assertEqual(evidence_metric, -2.67666)
        self.assertEqual(result["price_stage_return_pct"], evidence_metric)
        self.assertTrue(result["q1_price_band_pass"])

    def test_q1_price_band_is_closed_at_plus_minus_three(self) -> None:
        for value in (-3.0, 3.0):
            with self.subTest(value=value):
                self.assertTrue(evaluate_12(
                    raw_return_pct=value,
                    adjusted_return_pct=value,
                    selection_policy=SELECTION_POLICY,
                )["q1_price_band_pass"])
        for value in (-3.000001, 3.000001):
            with self.subTest(value=value):
                self.assertFalse(evaluate_12(
                    raw_return_pct=value,
                    adjusted_return_pct=value,
                    selection_policy=SELECTION_POLICY,
                )["q1_price_band_pass"])

    def test_a2_q1_ranks_weak_share_first_and_keeps_same_sector_top_two(self) -> None:
        rows = [
            a2_q1_selection_row(
                "1001", foreign_lots=200, trust_lots=200, q=0.03,
                weak_ntd=20_000_000, persistence=0.5,
            ),
            a2_q1_selection_row(
                "1002", foreign_lots=300, trust_lots=300, q=0.02,
                weak_ntd=15_000_000, persistence=0.4,
            ),
            a2_q1_selection_row(
                "1003", foreign_lots=100, trust_lots=100, q=0.20,
                weak_ntd=50_000_000, persistence=0.9,
            ),
        ]
        selected, overflow, audit = SCAN.select_quadrants_1_2(
            rows, selection_policy=SELECTION_POLICY
        )
        self.assertEqual(
            [row["stock_id"] for row in selected["latent"]],
            ["1002", "1001"],
        )
        self.assertEqual(
            [(row["stock_id"], row["overflow_reason"]) for row in overflow],
            [("1003", "lane_capacity")],
        )
        self.assertFalse(audit["sector_selection_gate"])
        self.assertEqual(audit["sector_concentration"], {"24": 2})
        self.assertEqual(
            [row["stock_id"] for row in audit["q1_shadow_ranked_candidates"]],
            ["1003", "1001", "1002"],
        )

    def test_legacy_sector_selection_gate_remains_true(self) -> None:
        rows = [
            a2_q1_selection_row(
                "1001", foreign_lots=200, trust_lots=200, q=0.03,
                weak_ntd=20_000_000, persistence=0.5,
            )
        ]
        _, _, audit = SCAN.select_quadrants_1_2(rows)
        self.assertTrue(audit["sector_selection_gate"])

    def test_daily_accumulation_owner_gate_does_not_rewrite_a2(self) -> None:
        row = a2_q1_selection_row(
            "1001",
            foreign_lots=200,
            trust_lots=200,
            q=0.03,
            weak_ntd=20_000_000,
            persistence=0.5,
            daily_institutional=[
                {
                    "date": day,
                    "foreign_lots": 1.0,
                    "trust_lots": -1.0 if index == 2 else 1.0,
                }
                for index, day in enumerate(A3_TRADING_DAYS)
            ],
        )
        selected, _, _ = SCAN.select_quadrants_1_2(
            [row], selection_policy=SELECTION_POLICY
        )
        self.assertEqual(
            [item["stock_id"] for item in selected["latent"]], ["1001"]
        )

    def test_selected_prefix_receipt_materializes_deeper_pass_after_hard_block(self) -> None:
        ranked = {
            "q1": [{"stock_id": value} for value in ("1001", "1002", "1003")],
            "q2": [], "q3": [], "q4": [],
        }
        snapshot_sha256 = SCAN.canonical_payload_sha256({
            "selection_slot_date": "2026-08-14",
            "market_as_of_date": "2026-08-14",
            "selection_policy_sha256": SELECTION_POLICY_SHA256,
            "provisional_rankings": {
                key: [row["stock_id"] for row in rows]
                for key, rows in ranked.items()
            },
        })
        receipt = {
            "contract_version": "selected-prefix-preflight-v1",
            "gate": "PASS",
            "selection_slot_date": "2026-08-14",
            "market_as_of_date": "2026-08-14",
            "as_of_date": "2026-08-14",
            "end_date_exclusive": "2026-08-15",
            "source_hashes": {
                "selection_policy": SELECTION_POLICY_SHA256,
                "selection_snapshot": snapshot_sha256,
            },
            "quadrants": {
                "q1": {
                    "capacity": 2,
                    "resolved_prefix": [
                        {"stock_id": "1001", "status": "HARD_BLOCK"},
                        {"stock_id": "1002", "status": "PASS"},
                        {"stock_id": "1003", "status": "PASS"},
                    ],
                    "selected_stock_ids": ["1002", "1003"],
                },
                **{
                    key: {
                        "capacity": 2,
                        "resolved_prefix": [],
                        "selected_stock_ids": [],
                    }
                    for key in ("q2", "q3", "q4")
                },
            },
            "request_hashes": {"audit_only": "allowed"},
            "owner_override_exclusion": {
                "episode": "EP46",
                "owner_override_episode": "EP46",
                "owner_override_counts_toward_validation": False,
                "excluded": True,
            },
            "ep46_excluded_from_validation": True,
        }
        with tempfile.TemporaryDirectory() as temporary:
            receipt_path = Path(temporary) / "receipt.json"
            receipt_path.write_text(json.dumps(receipt), encoding="utf-8")
            loaded, selected = SCAN.materialize_selected_prefix_receipt(
                receipt_path,
                ranked_rows=ranked,
                selection_slot_date=date(2026, 8, 14),
                market_as_of_date=date(2026, 8, 14),
                selection_policy_sha256=SELECTION_POLICY_SHA256,
                owner_override_exclusion=receipt["owner_override_exclusion"],
            )
        self.assertEqual(loaded["request_hashes"], {"audit_only": "allowed"})
        self.assertEqual(
            [row["stock_id"] for row in selected["q1"]], ["1002", "1003"]
        )

    def test_selected_prefix_unknown_fails_closed(self) -> None:
        ranked = {"q1": [{"stock_id": "1001"}], "q2": [], "q3": [], "q4": []}
        snapshot_sha256 = SCAN.canonical_payload_sha256({
            "selection_slot_date": "2026-08-14",
            "market_as_of_date": "2026-08-14",
            "selection_policy_sha256": SELECTION_POLICY_SHA256,
            "provisional_rankings": {
                key: [row["stock_id"] for row in rows]
                for key, rows in ranked.items()
            },
        })
        receipt = {
            "contract_version": "selected-prefix-preflight-v1",
            "gate": "PASS",
            "selection_slot_date": "2026-08-14",
            "market_as_of_date": "2026-08-14",
            "as_of_date": "2026-08-14",
            "end_date_exclusive": "2026-08-15",
            "source_hashes": {
                "selection_policy": SELECTION_POLICY_SHA256,
                "selection_snapshot": snapshot_sha256,
            },
            "quadrants": {
                "q1": {
                    "capacity": 2,
                    "resolved_prefix": [{"stock_id": "1001", "status": "UNKNOWN"}],
                    "selected_stock_ids": [],
                },
                **{
                    key: {"capacity": 2, "resolved_prefix": [], "selected_stock_ids": []}
                    for key in ("q2", "q3", "q4")
                },
            },
            "owner_override_exclusion": {
                "episode": "EP46",
                "owner_override_episode": "EP46",
                "owner_override_counts_toward_validation": False,
                "excluded": True,
            },
            "ep46_excluded_from_validation": True,
        }
        with tempfile.TemporaryDirectory() as temporary:
            receipt_path = Path(temporary) / "receipt.json"
            receipt_path.write_text(json.dumps(receipt), encoding="utf-8")
            with self.assertRaisesRegex(SCAN.DataAbort, "含 UNKNOWN"):
                SCAN.materialize_selected_prefix_receipt(
                    receipt_path,
                    ranked_rows=ranked,
                    selection_slot_date=date(2026, 8, 14),
                    market_as_of_date=date(2026, 8, 14),
                    selection_policy_sha256=SELECTION_POLICY_SHA256,
                    owner_override_exclusion=receipt["owner_override_exclusion"],
                )

    def test_prospective_shadow_unknown_freezes_invalid_pair_without_blocking_live(self) -> None:
        selection_slot_date = date(2026, 8, 28)
        market_as_of_date = date(2026, 8, 28)
        episode_contract_sha256 = "b" * 64
        market_calendar_sha256 = "c" * 64
        owner_override_exclusion = {
            "episode": "EP48",
            "owner_override_episode": "EP46",
            "owner_override_counts_toward_validation": False,
            "excluded": False,
        }
        ranked = {
            "q1": [
                {"stock_id": value} for value in ("1001", "1002", "1003")
            ],
            "q2": [], "q3": [], "q4": [],
        }
        shadow = [{"stock_id": value} for value in ("1001", "1003", "1002")]
        provisional = {
            key: [row["stock_id"] for row in rows]
            for key, rows in ranked.items()
        }
        selection_snapshot = SCAN.canonical_payload_sha256({
            "selection_slot_date": selection_slot_date.isoformat(),
            "market_as_of_date": market_as_of_date.isoformat(),
            "selection_policy_sha256": SELECTION_POLICY_SHA256,
            "provisional_rankings": provisional,
        })
        issuance_contract = SCAN.selection_experiment_issuance_contract(
            episode=48,
            selection_slot_date=selection_slot_date,
            market_as_of_date=market_as_of_date,
            episode_contract_snapshot_sha256=episode_contract_sha256,
            market_calendar_snapshot_sha256=market_calendar_sha256,
            owner_override_exclusion=owner_override_exclusion,
        )
        issuance_hash = SCAN.canonical_payload_sha256(issuance_contract)
        experiment_snapshot = SCAN.selection_experiment_snapshot_sha256(
            selection_slot_date=selection_slot_date,
            market_as_of_date=market_as_of_date,
            selection_policy_sha256=SELECTION_POLICY_SHA256,
            episode_contract_snapshot_sha256=episode_contract_sha256,
            market_calendar_snapshot_sha256=market_calendar_sha256,
            owner_override_exclusion=owner_override_exclusion,
            live_ranked_stock_ids=provisional["q1"],
            shadow_ranked_stock_ids=[row["stock_id"] for row in shadow],
            issuance_contract=issuance_contract,
        )
        live_resolution = {
            "capacity": 2,
            "gate": "PASS",
            "resolved_prefix": [
                {"stock_id": value, "status": "PASS"}
                for value in ("1001", "1002")
            ],
            "selected_stock_ids": ["1001", "1002"],
        }
        shadow_resolution = {
            "capacity": 2,
            "gate": "FAIL",
            "resolved_prefix": [
                {"stock_id": "1001", "status": "PASS"},
                {"stock_id": "1003", "status": "UNKNOWN"},
            ],
            "selected_stock_ids": ["1001"],
            "unknown_stock_id": "1003",
        }
        first_pass_raw = b'{"fixture":"immutable-first-pass"}'
        first_pass_sha256 = SCAN.hashlib.sha256(first_pass_raw).hexdigest()
        source_hashes = {
            "selection_policy": SELECTION_POLICY_SHA256,
            "selection_snapshot": selection_snapshot,
            "experiment_snapshot": experiment_snapshot,
            "experiment_issuance_contract": issuance_hash,
            "episode_contract": episode_contract_sha256,
            "market_calendar": market_calendar_sha256,
            "first_pass_scan": first_pass_sha256,
        }
        request_hashes = {"runner": "d" * 64}
        union_resolved = ["1001", "1002", "1003"]
        proof = SCAN.canonical_payload_sha256({
            "scan_sha256": first_pass_sha256,
            "selection_slot_date": selection_slot_date.isoformat(),
            "market_as_of_date": market_as_of_date.isoformat(),
            "end_date_exclusive": "2026-08-29",
            "union_resolved_stock_ids": union_resolved,
            "source_hashes": dict(sorted(source_hashes.items())),
            "request_hashes": dict(sorted(request_hashes.items())),
            "source_evidence": None,
            "evaluations": {
                "1001": {"stock_id": "1001", "status": "PASS"},
                "1002": {"stock_id": "1002", "status": "PASS"},
                "1003": {"stock_id": "1003", "status": "UNKNOWN"},
            },
        })
        experiment = {
            "contract_version": SCAN.SELECTION_EXPERIMENT_CONTRACT_VERSION,
            "experiment_id": SCAN.SELECTION_EXPERIMENT_ID,
            "phase": "FROZEN",
            "required_for_paired_evaluation": True,
            "experiment_snapshot_sha256": experiment_snapshot,
            "issuance_contract": issuance_contract,
            "issuance_contract_sha256": issuance_hash,
            "gate_a2": "PASS",
            "gate_a1": "FAIL",
            "paired_admissible": False,
            "paired_inadmissible_reason": "a1_prefix_incomplete",
            "union_ranked_stock_ids": [
                "1001", "1002", "1003"
            ],
            "union_resolved_stock_ids": union_resolved,
            "shared_source_proof_sha256": proof,
            "rosters": {
                "a2_live": {
                    "ranked_stock_ids": ["1001", "1002", "1003"],
                    "actual_selected_stock_ids": ["1001", "1002"],
                    "resolution": live_resolution,
                    "source_proof_sha256": proof,
                },
                "a1_shadow": {
                    "ranked_stock_ids": ["1001", "1003", "1002"],
                    "actual_selected_stock_ids": ["1001"],
                    "resolution": shadow_resolution,
                    "source_proof_sha256": proof,
                },
            },
        }
        receipt = {
            "contract_version": "selected-prefix-preflight-v1",
            "gate": "PASS",
            "selection_slot_date": selection_slot_date.isoformat(),
            "market_as_of_date": market_as_of_date.isoformat(),
            "as_of_date": market_as_of_date.isoformat(),
            "end_date_exclusive": "2026-08-29",
            "scan_sha256": first_pass_sha256,
            "first_pass_snapshot_path": "selection-first-pass.json",
            "source_hashes": source_hashes,
            "request_hashes": request_hashes,
            "evaluations": {
                "1001": {"stock_id": "1001", "status": "PASS"},
                "1002": {"stock_id": "1002", "status": "PASS"},
                "1003": {"stock_id": "1003", "status": "UNKNOWN"},
            },
            "quadrants": {
                "q1": live_resolution,
                **{
                    key: {
                        "capacity": 2,
                        "gate": "PASS",
                        "resolved_prefix": [],
                        "selected_stock_ids": [],
                    }
                    for key in ("q2", "q3", "q4")
                },
            },
            "owner_override_exclusion": owner_override_exclusion,
            "ep46_excluded_from_validation": False,
            "selection_experiment": experiment,
        }
        with tempfile.TemporaryDirectory() as temporary:
            receipt_path = Path(temporary) / "receipt.json"
            (Path(temporary) / "selection-first-pass.json").write_bytes(
                first_pass_raw
            )
            receipt_path.write_text(json.dumps(receipt), encoding="utf-8")
            verifier_ok = mock.Mock(returncode=0, stdout="", stderr="")
            with mock.patch.object(
                SCAN.subprocess, "run", return_value=verifier_ok
            ):
                loaded, selected = SCAN.materialize_selected_prefix_receipt(
                    receipt_path,
                    ranked_rows=ranked,
                    shadow_ranked_rows=shadow,
                    selection_slot_date=selection_slot_date,
                    market_as_of_date=market_as_of_date,
                    selection_policy_sha256=SELECTION_POLICY_SHA256,
                    episode_contract_snapshot_sha256=episode_contract_sha256,
                    market_calendar_snapshot_sha256=market_calendar_sha256,
                    owner_override_exclusion=owner_override_exclusion,
                    experiment_required=True,
                    experiment_snapshot_sha256=experiment_snapshot,
                    experiment_issuance_contract=issuance_contract,
                )
            self.assertEqual(loaded["gate"], "PASS")
            self.assertEqual(loaded["selection_experiment"]["gate_a1"], "FAIL")
            self.assertEqual(
                [row["stock_id"] for row in selected["q1"]],
                ["1001", "1002"],
            )

            receipt.pop("selection_experiment")
            receipt_path.write_text(json.dumps(receipt), encoding="utf-8")
            with self.assertRaisesRegex(SCAN.DataAbort, "不得事後回補"):
                with mock.patch.object(
                    SCAN.subprocess, "run", return_value=verifier_ok
                ):
                    SCAN.materialize_selected_prefix_receipt(
                        receipt_path,
                        ranked_rows=ranked,
                        shadow_ranked_rows=shadow,
                        selection_slot_date=selection_slot_date,
                        market_as_of_date=market_as_of_date,
                        selection_policy_sha256=SELECTION_POLICY_SHA256,
                        episode_contract_snapshot_sha256=episode_contract_sha256,
                        market_calendar_snapshot_sha256=market_calendar_sha256,
                        owner_override_exclusion=owner_override_exclusion,
                        experiment_required=True,
                        experiment_snapshot_sha256=experiment_snapshot,
                        experiment_issuance_contract=issuance_contract,
                    )


class PublishedQ2BaselineTests(unittest.TestCase):
    @staticmethod
    def write_episode(
        podcast_dir: Path,
        episode: int,
        *,
        published_at: str | None,
        scan_week_end: str | None,
        calls: list[tuple[str, int]],
        issued_at: str,
    ) -> None:
        episode_dir = podcast_dir / f"ep{episode}"
        episode_dir.mkdir(parents=True, exist_ok=True)
        ledger = {
            "episode": f"EP{episode}",
            "issued_at": issued_at,
            "published_at": published_at,
            "calls": [
                {
                    "call_id": f"EP{episode}-{stock_id}",
                    "code": stock_id,
                    "card_role": "quadrants",
                    "quadrant": quadrant,
                }
                for stock_id, quadrant in calls
            ],
        }
        (episode_dir / "published-calls.json").write_text(
            json.dumps(ledger), encoding="utf-8"
        )
        (episode_dir / "verdicts.computed.json").write_text(
            json.dumps({
                "results": [
                    {"call_id": f"EP{episode}-{stock_id}", "verdict": "中"}
                    for stock_id, _ in calls
                ]
            }),
            encoding="utf-8",
        )
        if scan_week_end is not None:
            scan_day = date.fromisoformat(scan_week_end)
            scan = {
                "metadata": {
                    "episode": episode,
                    "week_end": SCAN.date_label(scan_day),
                },
                "validation": {"official_date_gate": "PASS"},
            }
            (episode_dir / "biaotai-scan.json").write_text(
                json.dumps(scan), encoding="utf-8"
            )

    def build_podcast_fixture(self, podcast_dir: Path) -> None:
        self.write_episode(
            podcast_dir,
            38,
            published_at=None,
            scan_week_end="2026-07-17",
            calls=[("5434", 4)],
            issued_at="2026-07-17",
        )
        self.write_episode(
            podcast_dir,
            44,
            published_at="2026-08-14 05:31:31",
            scan_week_end="2026-08-07",
            calls=[("3017", 2), ("3081", 2), ("9938", 3)],
            # Deliberately differs from the source scan week end. The loader must
            # never mislabel this publication-workflow date as selection_week_end.
            issued_at="2026-08-08",
        )
        self.write_episode(
            podcast_dir,
            46,
            published_at=None,
            scan_week_end=None,
            calls=[("3443", 2)],
            issued_at="2026-08-14",
        )
        self.write_episode(
            podcast_dir,
            47,
            published_at="2026-08-15 09:00:00",
            scan_week_end="2026-08-14",
            calls=[("7777", 2)],
            issued_at="2026-08-15",
        )

    def test_baseline_uses_formal_prior_public_q2_and_source_scan_window(self) -> None:
        with tempfile.TemporaryDirectory(prefix="q2-published-baseline-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.build_podcast_fixture(podcast_dir)
            all_calls, _ = SCAN.load_published_call_ledger(podcast_dir)
            baseline = SCAN.latest_prior_published_q2_baseline(
                all_calls,
                selection_week_end=date(2026, 8, 14),
            )

            self.assertEqual(baseline["source_episode"], "EP44")
            self.assertEqual(
                baseline["source_selection_week_end"], "2026-08-07"
            )
            self.assertEqual(
                baseline["source_selection_week_end_label"],
                "2026-08-07(Fri)",
            )
            self.assertEqual(
                baseline["public_q2_stock_ids"], ["3017", "3081"]
            )
            self.assertEqual(
                baseline["source_published_at"], "2026-08-14 05:31:31"
            )
            self.assertRegex(
                baseline["source_published_calls_sha256"], r"^[0-9a-f]{64}$"
            )
            self.assertRegex(
                baseline["source_scan_sha256"], r"^[0-9a-f]{64}$"
            )

            # EP38 remains available to Q3/Q4 through an explicit migration, but
            # its null timestamp cannot become a Q2 continuation baseline.
            ep38 = next(call for call in all_calls if call["episode"] == "EP38")
            self.assertFalse(ep38["formally_published"])
            self.assertEqual(ep38["publication_evidence"], "legacy_migration_ep38")
            self.assertNotIn("3443", [call["stock_id"] for call in all_calls])

    def test_current_future_and_unpublished_inputs_do_not_affect_hashes(self) -> None:
        with tempfile.TemporaryDirectory(prefix="q2-input-hashes-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.build_podcast_fixture(podcast_dir)
            calls, hashes = SCAN.load_published_call_ledger(
                podcast_dir,
                selection_week_end=date(2026, 8, 14),
            )
            self.assertEqual(
                sorted({call["episode"] for call in calls}), ["EP38", "EP44"]
            )
            self.assertEqual(
                sorted(hashes),
                [
                    "podcast/ep38/biaotai-scan.json",
                    "podcast/ep38/published-calls.json",
                    "podcast/ep44/biaotai-scan.json",
                    "podcast/ep44/published-calls.json",
                ],
            )

    def test_owner_confirmed_exact_population_enters_future_cooldown_not_prior_scan(self) -> None:
        with tempfile.TemporaryDirectory(prefix="owner-publication-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.write_episode(podcast_dir, 54, published_at=None,
                scan_week_end="2026-09-11", calls=[("3037", 2), ("3227", 3)], issued_at="2026-09-11")
            ledger = podcast_dir / "ep54/published-calls.json"
            confirmation = podcast_dir / "ep56/publication-confirmations/owner.json"
            confirmation.parent.mkdir(parents=True)
            confirmation.write_text(json.dumps({
                "episode": "EP54", "source_type": "direct_owner_reply", "published": True,
                "recorded_at": "2026-09-19T09:22:55Z", "published_at": None,
                "local_population_ref": {"path": "ep54/published-calls.json",
                    "sha256": hashlib.sha256(ledger.read_bytes()).hexdigest()},
            }), encoding="utf-8")
            before, _ = SCAN.load_published_call_ledger(podcast_dir,
                selection_week_end=date(2026, 9, 18))
            self.assertEqual(before, [], "確認時點不能回灌先前選股")
            calls, hashes = SCAN.load_published_call_ledger(podcast_dir,
                selection_week_end=date(2026, 9, 25))
            self.assertEqual([row["stock_id"] for row in calls], ["3037", "3227"])
            self.assertTrue(all(row["publication_evidence"] == "owner_confirmed_exact_ledger" for row in calls))
            self.assertEqual(SCAN.latest_prior_published_q2_baseline(calls,
                selection_week_end=date(2026, 9, 25))["source_episode"], "EP54")
            self.assertIn("podcast/ep56/publication-confirmations/owner.json", hashes)
            ledger.write_text(ledger.read_text(encoding="utf-8") + "\n", encoding="utf-8")
            with self.assertRaisesRegex(SCAN.DataAbort, "母體與當版"):
                SCAN.load_published_call_ledger(podcast_dir,
                    selection_week_end=date(2026, 9, 25))

    def test_owner_reviewed_ig_post_requires_frozen_html_and_four_image_hashes(self) -> None:
        with tempfile.TemporaryDirectory(prefix="owner-reviewed-post-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.write_episode(podcast_dir, 56, published_at=None,
                scan_week_end="2026-09-18", calls=[("6147", 2)], issued_at="2026-09-19")
            ep_dir = podcast_dir / "ep56"
            card_dir = ep_dir / "下週族群風向"
            card_dir.mkdir()
            html = card_dir / "EP56-下週族群風向.html"
            html.write_text("reviewed card", encoding="utf-8")
            assets = []
            for n in range(1, 5):
                file = card_dir / f"card-{n}.png"
                file.write_bytes(f"image-{n}".encode())
                assets.append({"file": file.name, "sha256": hashlib.sha256(file.read_bytes()).hexdigest()})
            ledger = ep_dir / "published-calls.json"
            value = json.loads(ledger.read_text(encoding="utf-8"))
            value.update({"card_source": "ep56/下週族群風向/EP56-下週族群風向.html",
                "card_html_sha256": hashlib.sha256(html.read_bytes()).hexdigest(), "assets": assets})
            ledger.write_text(json.dumps(value), encoding="utf-8")
            proof = ep_dir / "publication-confirmations/owner.json"
            proof.parent.mkdir()
            proof.write_text(json.dumps({
                "episode": "EP56", "source_type": "direct_owner_reply", "published": True,
                "recorded_at": "2026-09-25T07:20:37Z", "published_url": "https://www.instagram.com/p/example/",
                "published_version_verified": True, "verification": {
                    "verified_at": "2026-09-25T07:27:02Z", "method": "four public images reviewed",
                    "local_source": "ep56/下週族群風向/four cards",
                },
            }), encoding="utf-8")
            calls, hashes = SCAN.load_published_call_ledger(podcast_dir,
                selection_week_end=date(2026, 10, 2))
            self.assertEqual(calls[0]["publication_evidence"], "owner_confirmed_reviewed_post")
            self.assertIn("podcast/ep56/下週族群風向/card-1.png", hashes)
            (card_dir / "card-4.png").write_bytes(b"changed")
            with self.assertRaisesRegex(SCAN.DataAbort, "卡圖與凍結母體不符"):
                SCAN.load_published_call_ledger(podcast_dir,
                    selection_week_end=date(2026, 10, 2))

    def test_baseline_provenance_appends_as_ep46_owner_override(self) -> None:
        with tempfile.TemporaryDirectory(prefix="q2-policy-integration-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.build_podcast_fixture(podcast_dir)
            calls, hashes = SCAN.load_published_call_ledger(
                podcast_dir,
                selection_week_end=date(2026, 8, 14),
            )
            baseline = SCAN.latest_prior_published_q2_baseline(
                calls,
                selection_week_end=date(2026, 8, 14),
            )
            record = {
                "schema_version": 1,
                "selection_week_start": "2026-08-10",
                "selection_week_start_label": "2026-08-10(Mon)",
                "selection_week_end": "2026-08-14",
                "selection_week_end_label": "2026-08-14(Fri)",
                "price_start": "2026-08-07",
                "price_start_label": "2026-08-07(Fri)",
                "episode": 46,
                "rule_version": SCAN.RULE_VERSION,
                "q2_entry_policy": SCAN.Q2_ENTRY_POLICY,
                "q2_entry_baseline": baseline,
                "q2_entry_review_eligible": False,
                "policy_version": POLICY["policy_version"],
                "policy_sha256": POLICY_SHA256,
                "policy": POLICY,
                "input_hashes": {f"published:{name}": digest for name, digest in hashes.items()},
                "raw_pool": {key: [] for key in ("q1", "q2", "q3", "q4")},
                "dedup_after_pool": {
                    key: [] for key in ("q1", "q2", "q3", "q4")
                },
                "same_quadrant_cooldown": [],
                "shadow_ranks": {"q4": []},
                "public_ranks": {"q3": [], "q4": []},
                "data_gate": "PASS",
            }
            policy_ledger = Path(raw) / "policy.jsonl"
            self.assertEqual(
                SCAN.append_policy_week_record(
                    policy_ledger, record, podcast_dir=podcast_dir
                ),
                "appended_valid",
            )
            appended = json.loads(policy_ledger.read_text(encoding="utf-8"))
            self.assertEqual(
                appended["q2_entry_baseline"]["public_q2_stock_ids"],
                ["3017", "3081"],
            )
            self.assertFalse(appended["q2_entry_review_eligible"])
            self.assertEqual(
                SCAN.valid_policy_week_records(policy_ledger), []
            )

    # ── Q2 publication provenance v2（Codex R8 §4 × Claude R9）────────────────
    # 每個 expected SHA／bytes 都由測試從自己寫進去的檔案算，不讀被測程式的輸出。
    @staticmethod
    def ref(podcast_dir: Path, role: str, rel: str) -> dict:
        data = (podcast_dir / rel).read_bytes()
        return {"role": role, "path": f"podcast/{rel}",
                "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)}

    def owner_exact_fixture(self, podcast_dir: Path, **proof_overrides: object) -> Path:
        self.write_episode(podcast_dir, 54, published_at=None,
            scan_week_end="2026-09-11", calls=[("3037", 2), ("3227", 3)], issued_at="2026-09-11")
        ledger = podcast_dir / "ep54/published-calls.json"
        confirmation = podcast_dir / "ep56/publication-confirmations/owner.json"
        confirmation.parent.mkdir(parents=True, exist_ok=True)
        proof = {
            "episode": "EP54", "source_type": "direct_owner_reply", "published": True,
            "recorded_at": "2026-09-19T09:22:55Z", "published_at": None,
            "local_population_ref": {"path": "ep54/published-calls.json",
                "sha256": hashlib.sha256(ledger.read_bytes()).hexdigest()},
        }
        proof.update(proof_overrides)
        confirmation.write_text(json.dumps(proof), encoding="utf-8")
        return confirmation

    def reviewed_post_fixture(self, podcast_dir: Path) -> None:
        self.write_episode(podcast_dir, 56, published_at=None,
            scan_week_end="2026-09-18", calls=[("6147", 2)], issued_at="2026-09-19")
        card_dir = podcast_dir / "ep56/下週族群風向"
        card_dir.mkdir()
        (card_dir / "EP56-下週族群風向.html").write_text("reviewed card", encoding="utf-8")
        assets = []
        for n in range(1, 5):
            file = card_dir / f"card-{n}.png"
            file.write_bytes(f"image-{n}".encode())
            assets.append({"file": file.name, "sha256": hashlib.sha256(file.read_bytes()).hexdigest()})
        ledger = podcast_dir / "ep56/published-calls.json"
        value = json.loads(ledger.read_text(encoding="utf-8"))
        value.update({"card_source": "ep56/下週族群風向/EP56-下週族群風向.html",
            "card_html_sha256": hashlib.sha256((card_dir / "EP56-下週族群風向.html").read_bytes()).hexdigest(),
            "assets": assets})
        ledger.write_text(json.dumps(value), encoding="utf-8")
        proof = podcast_dir / "ep56/publication-confirmations/owner.json"
        proof.parent.mkdir()
        proof.write_text(json.dumps({
            "episode": "EP56", "source_type": "direct_owner_reply", "published": True,
            "recorded_at": "2026-09-25T07:20:37Z", "published_url": "https://www.instagram.com/p/example/",
            "published_version_verified": True, "verification": {
                "verified_at": "2026-09-25T07:27:02Z", "method": "four public images reviewed",
                "local_source": "ep56/下週族群風向/four cards",
            },
        }), encoding="utf-8")

    def baseline_and_record(self, podcast_dir: Path, week_end: date, episode: int) -> tuple[dict, dict]:
        # record 的 episode 只決定是否屬於前瞻 A1/A2 實驗（>46 要整套 experiment 欄位），
        # 與 Q2 出處無關；一律記成 46 避開那層，baseline 仍由 week_end 與 fixture 決定。
        del episode
        episode = Q2_FIXTURE_RECORD_EPISODE
        calls, hashes = SCAN.load_published_call_ledger(podcast_dir, selection_week_end=week_end)
        baseline = SCAN.latest_prior_published_q2_baseline(calls, selection_week_end=week_end)
        week_start = week_end - timedelta(days=4)
        price_start = week_end - timedelta(days=7)
        record = {
            "schema_version": 1,
            "selection_week_start": week_start.isoformat(),
            "selection_week_start_label": SCAN.date_label(week_start),
            "selection_week_end": week_end.isoformat(),
            "selection_week_end_label": SCAN.date_label(week_end),
            "price_start": price_start.isoformat(),
            "price_start_label": SCAN.date_label(price_start),
            "episode": episode,
            "rule_version": SCAN.RULE_VERSION,
            "q2_entry_policy": SCAN.Q2_ENTRY_POLICY,
            "q2_entry_baseline": baseline,
            "q2_entry_review_eligible": SCAN.q2_entry_policy_review_eligible(episode),
            "policy_version": POLICY["policy_version"],
            "policy_sha256": POLICY_SHA256,
            "policy": POLICY,
            "input_hashes": {f"published:{name}": digest for name, digest in hashes.items()},
            "raw_pool": {key: [] for key in ("q1", "q2", "q3", "q4")},
            "dedup_after_pool": {key: [] for key in ("q1", "q2", "q3", "q4")},
            "same_quadrant_cooldown": [],
            "shadow_ranks": {"q4": []},
            "public_ranks": {"q3": [], "q4": []},
            "data_gate": "PASS",
        }
        return baseline, record

    def test_v2_owner_exact_ledger_baseline_is_typed_and_never_borrows_confirmation_time(self) -> None:
        with tempfile.TemporaryDirectory(prefix="q2-v2-exact-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.owner_exact_fixture(podcast_dir)
            baseline, record = self.baseline_and_record(podcast_dir, date(2026, 9, 25), 58)
            self.assertEqual(baseline["publication_provenance_contract"], "q2-publication-provenance/v2")
            self.assertEqual(baseline["source_episode"], "EP54")
            self.assertEqual(baseline["source_publication_evidence"], "owner_confirmed_exact_ledger")
            self.assertIsNone(baseline["source_published_at"], "確認時間不得冒充發布時間")
            self.assertEqual(baseline["source_owner_confirmation_recorded_at"], "2026-09-19T09:22:55+00:00")
            self.assertEqual(baseline["source_publication_proof_refs"], [
                self.ref(podcast_dir, "owner_confirmation", "ep56/publication-confirmations/owner.json"),
            ])
            self.assertEqual(baseline["public_q2_stock_ids"], ["3037"])
            ledger = Path(raw) / "policy.jsonl"
            self.assertEqual(SCAN.append_policy_week_record(ledger, record, podcast_dir=podcast_dir), "appended_valid")
            self.assertEqual(
                SCAN.append_policy_week_record(ledger, copy.deepcopy(record), podcast_dir=podcast_dir),
                "already_recorded",
            )

    def test_v2_reviewed_post_refs_cover_confirmation_html_and_every_asset(self) -> None:
        with tempfile.TemporaryDirectory(prefix="q2-v2-reviewed-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.reviewed_post_fixture(podcast_dir)
            baseline, record = self.baseline_and_record(podcast_dir, date(2026, 10, 2), 60)
            self.assertEqual(baseline["source_publication_evidence"], "owner_confirmed_reviewed_post")
            self.assertIsNone(baseline["source_published_at"])
            expected = [self.ref(podcast_dir, "owner_confirmation", "ep56/publication-confirmations/owner.json"),
                        self.ref(podcast_dir, "card_html", "ep56/下週族群風向/EP56-下週族群風向.html")]
            expected += [self.ref(podcast_dir, "card_asset", f"ep56/下週族群風向/card-{n}.png") for n in range(1, 5)]
            expected.sort(key=lambda ref: (ref["path"], ref["role"]))
            self.assertEqual(baseline["source_publication_proof_refs"], expected)
            ledger = Path(raw) / "policy.jsonl"
            self.assertEqual(SCAN.append_policy_week_record(ledger, record, podcast_dir=podcast_dir), "appended_valid")

    def test_v2_timestamp_baseline_has_no_owner_fields(self) -> None:
        with tempfile.TemporaryDirectory(prefix="q2-v2-timestamp-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.build_podcast_fixture(podcast_dir)
            baseline, _ = self.baseline_and_record(podcast_dir, date(2026, 8, 14), 46)
            self.assertEqual(baseline["source_publication_evidence"], "published_at")
            self.assertEqual(baseline["source_published_at"], "2026-08-14 05:31:31")
            self.assertIsNone(baseline["source_owner_confirmation_recorded_at"])
            self.assertEqual(baseline["source_publication_proof_refs"], [])

    def test_v2_owner_confirmation_that_does_not_prove_publication_is_not_counted(self) -> None:
        week = date(2026, 9, 25)
        not_counted = {
            "published=false": {"published": False},
            "錯集": {"episode": "EP52"},
            "同日確認": {"recorded_at": "2026-09-25T01:00:00+08:00"},
            "未來確認": {"recorded_at": "2026-09-26T09:00:00+08:00"},
        }
        for label, overrides in not_counted.items():
            with self.subTest(label), tempfile.TemporaryDirectory(prefix="q2-v2-neg-") as raw:
                podcast_dir = Path(raw) / "podcast"
                self.owner_exact_fixture(podcast_dir, **overrides)
                baseline, record = self.baseline_and_record(podcast_dir, week, 58)
                self.assertIsNone(baseline["source_episode"], label)
                self.assertEqual(baseline["source_publication_proof_refs"], [], label)
        with tempfile.TemporaryDirectory(prefix="q2-v2-notz-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.owner_exact_fixture(podcast_dir, recorded_at="2026-09-19T09:22:55")
            with self.assertRaisesRegex(SCAN.DataAbort, "recorded_at"):
                SCAN.load_published_call_ledger(podcast_dir, selection_week_end=week)
        with tempfile.TemporaryDirectory(prefix="q2-v2-symlink-") as raw:
            podcast_dir = Path(raw) / "podcast"
            confirmation = self.owner_exact_fixture(podcast_dir)
            outside = Path(raw) / "outside.json"
            confirmation.rename(outside)
            confirmation.symlink_to(outside)
            with self.assertRaisesRegex(SCAN.DataAbort, "symlink"):
                SCAN.load_published_call_ledger(podcast_dir, selection_week_end=week)

    def test_v2_validator_rejects_forged_owner_records(self) -> None:
        with tempfile.TemporaryDirectory(prefix="q2-v2-forged-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.reviewed_post_fixture(podcast_dir)
            _, good = self.baseline_and_record(podcast_dir, date(2026, 10, 2), 60)
            SCAN.validate_policy_week_record(good)

            def forged(mutate):
                record = copy.deepcopy(good)
                mutate(record["q2_entry_baseline"], record)
                return record

            first_ref_path = good["q2_entry_baseline"]["source_publication_proof_refs"][0]["path"]
            cases = {
                "確認時間冒充 published_at": (lambda b, r: b.update(source_published_at="2026-09-25T07:20:37+00:00"), "不得填 source_published_at"),
                "確認時間缺時區": (lambda b, r: b.update(source_owner_confirmation_recorded_at="2026-09-25T07:20:37"), "缺時區"),
                "確認不早於選擇日": (lambda b, r: b.update(source_owner_confirmation_recorded_at="2026-10-02T01:00:00+08:00"), "嚴格早於"),
                "refs 未排序": (lambda b, r: b["source_publication_proof_refs"].reverse(), "排序且去重"),
                "refs 重複": (lambda b, r: b["source_publication_proof_refs"].append(dict(b["source_publication_proof_refs"][0])), "排序且去重"),
                "ref 未進 input_hashes": (lambda b, r: r["input_hashes"].pop(f"published:{first_ref_path}"), "未以同一 sha256 進 input_hashes"),
                "少一張卡圖": (lambda b, r: b.update(source_publication_proof_refs=[x for x in b["source_publication_proof_refs"] if not x["path"].endswith("card-4.png")]), "至少四張卡圖"),
                "ref 越界路徑": (lambda b, r: b["source_publication_proof_refs"][0].update(path="podcast/../secret.json"), "路徑不合法"),
                "出處種類不明": (lambda b, r: b.update(source_publication_evidence="owner_said_so"), "source_publication_evidence 不合法"),
                "未定義欄位": (lambda b, r: b.update(source_extra="x"), "未定義欄位"),
                "缺 v2 欄位": (lambda b, r: b.pop("source_owner_confirmation_recorded_at"), "缺欄位"),
            }
            for label, (mutate, message) in cases.items():
                with self.subTest(label):
                    with self.assertRaisesRegex(SCAN.DataAbort, message):
                        SCAN.validate_policy_week_record(forged(mutate))

    def test_v2_append_rederives_baseline_from_root_and_leaves_ledger_untouched_on_mismatch(self) -> None:
        with tempfile.TemporaryDirectory(prefix="q2-v2-root-") as raw:
            podcast_dir = Path(raw) / "podcast"
            confirmation = self.owner_exact_fixture(podcast_dir)
            _, record = self.baseline_and_record(podcast_dir, date(2026, 9, 25), 58)
            ledger = Path(raw) / "policy.jsonl"
            # 自洽但與 root 不符：席位被改（validator 看不出來）。
            seat_forged = copy.deepcopy(record)
            seat_forged["q2_entry_baseline"]["public_q2_stock_ids"] = ["2330"]
            SCAN.validate_policy_week_record(seat_forged)
            with self.assertRaisesRegex(SCAN.DataAbort, "重算結果不符"):
                SCAN.append_policy_week_record(ledger, seat_forged, podcast_dir=podcast_dir)
            self.assertFalse(ledger.exists())
            # 證據檔在記錄產生後被改：重算出的 ref SHA 不同，同樣擋下。
            value = json.loads(confirmation.read_text(encoding="utf-8"))
            value["note"] = "edited after the record was built"
            confirmation.write_text(json.dumps(value), encoding="utf-8")
            with self.assertRaisesRegex(SCAN.DataAbort, "重算結果不符"):
                SCAN.append_policy_week_record(ledger, record, podcast_dir=podcast_dir)
            self.assertFalse(ledger.exists())

    def test_v2_changed_evidence_for_the_same_week_is_a_critical_revision(self) -> None:
        with tempfile.TemporaryDirectory(prefix="q2-v2-revision-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.owner_exact_fixture(podcast_dir)
            _, first = self.baseline_and_record(podcast_dir, date(2026, 9, 25), 58)
            ledger = Path(raw) / "policy.jsonl"
            self.assertEqual(SCAN.append_policy_week_record(ledger, first, podcast_dir=podcast_dir), "appended_valid")
            later = podcast_dir / "ep56/publication-confirmations/owner-later.json"
            later.write_text(json.dumps({
                **json.loads((podcast_dir / "ep56/publication-confirmations/owner.json").read_text(encoding="utf-8")),
                "recorded_at": "2026-09-22T10:00:00+08:00",
            }), encoding="utf-8")
            _, second = self.baseline_and_record(podcast_dir, date(2026, 9, 25), 58)
            self.assertNotEqual(first["q2_entry_baseline"], second["q2_entry_baseline"])
            self.assertEqual(SCAN.append_policy_week_record(ledger, second, podcast_dir=podcast_dir), "appended_week_void")

    def test_latest_published_episode_without_q2_does_not_fall_back_to_an_older_q2(self) -> None:
        with tempfile.TemporaryDirectory(prefix="q2-v2-latest-empty-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.write_episode(podcast_dir, 44, published_at="2026-08-14 05:31:31",
                scan_week_end="2026-08-07", calls=[("3017", 2)], issued_at="2026-08-08")
            self.write_episode(podcast_dir, 48, published_at="2026-08-21 05:00:00",
                scan_week_end="2026-08-14", calls=[("9938", 3)], issued_at="2026-08-15")
            baseline, _ = self.baseline_and_record(podcast_dir, date(2026, 8, 21), 50)
            self.assertEqual(baseline["source_episode"], "EP48")
            self.assertEqual(baseline["public_q2_stock_ids"], [])
            self.assertEqual(baseline["source_publication_evidence"], "published_at")


    def test_h5_latest_published_population_with_no_quadrant_rows_still_defines_the_source(self) -> None:
        # Codex R10 H5：最新已公開集 calls=[]（或全是非象限列）時，baseline 是它、Q2=[]，不得退回 EP44 的 3017。
        for label, rows in {
            "calls 空": [],
            "全是非象限列": [{"call_id": "EP48-x", "code": "2330", "card_role": "events", "quadrant": None}],
        }.items():
            with self.subTest(label), tempfile.TemporaryDirectory(prefix="q2-h5-") as raw:
                podcast_dir = Path(raw) / "podcast"
                self.write_episode(podcast_dir, 44, published_at="2026-08-14 05:31:31",
                    scan_week_end="2026-08-07", calls=[("3017", 2)], issued_at="2026-08-08")
                self.write_episode(podcast_dir, 48, published_at="2026-08-21 05:00:00",
                    scan_week_end="2026-08-14", calls=[], issued_at="2026-08-15")
                ledger = podcast_dir / "ep48/published-calls.json"
                value = json.loads(ledger.read_text(encoding="utf-8"))
                value["calls"] = rows
                ledger.write_text(json.dumps(value), encoding="utf-8")
                baseline, record = self.baseline_and_record(podcast_dir, date(2026, 8, 21), 50)
                self.assertEqual(baseline["source_episode"], "EP48", label)
                self.assertEqual(baseline["public_q2_stock_ids"], [], label)
                self.assertEqual(baseline["source_published_calls_path"], "podcast/ep48/published-calls.json", label)
                SCAN.validate_policy_week_record(record)
                ledger_path = Path(raw) / "policy.jsonl"
                self.assertEqual(SCAN.append_policy_week_record(ledger_path, record, podcast_dir=podcast_dir), "appended_valid")

    def test_h5_two_published_populations_in_the_same_latest_week_abort(self) -> None:
        with tempfile.TemporaryDirectory(prefix="q2-h5-conflict-") as raw:
            podcast_dir = Path(raw) / "podcast"
            self.write_episode(podcast_dir, 48, published_at="2026-08-21 05:00:00",
                scan_week_end="2026-08-14", calls=[], issued_at="2026-08-15")
            self.write_episode(podcast_dir, 49, published_at="2026-08-21 06:00:00",
                scan_week_end="2026-08-14", calls=[("3017", 2)], issued_at="2026-08-15")
            calls, _ = SCAN.load_published_call_ledger(podcast_dir, selection_week_end=date(2026, 8, 21))
            with self.assertRaisesRegex(SCAN.DataAbort, "同一個前期 selection week 有多個已公開 episode"):
                SCAN.latest_prior_published_q2_baseline(calls, selection_week_end=date(2026, 8, 21))

    def test_h5_resolver_refuses_plain_rows_without_population_identities(self) -> None:
        with self.assertRaisesRegex(SCAN.DataAbort, "populations"):
            SCAN.latest_prior_published_q2_baseline([], selection_week_end=date(2026, 8, 21))


class QuadrantEvaluationTests(unittest.TestCase):
    def evaluate_34(self, **overrides: object) -> dict:
        values = {
            "foreign_lots": -120.0,
            "trust_lots": -150.0,
            "recent2_foreign_lots": -30.0,
            "recent2_trust_lots": -40.0,
            "issued_shares": 100_000_000.0,
            "raw_return_pct": -2.0,
            "excess_pct_points": -4.5,
            "liquidity_pass": True,
            "price_floor_pass": True,
            "corporate_action_verified": True,
            "policy": POLICY,
        }
        values.update(overrides)
        return SCAN.evaluate_quadrants_3_4(**values)

    def test_flow_out_uses_replacement_share_floor_and_no_narrative_gate(self) -> None:
        result = self.evaluate_34(foreign_lots=-1_200, trust_lots=-120)
        self.assertTrue(result["flow_out"]["trigger"])
        self.assertNotIn("narrative_weak_side_comparable", result["flow_out"])
        self.assertEqual(result["bucket"], "flow_out")
        self.assertAlmostEqual(result["ranking_score"], 0.0012)

    def test_flow_out_blocks_more_than_five_points_from_market(self) -> None:
        result = self.evaluate_34(excess_pct_points=-5.01)
        self.assertFalse(result["flow_out"]["near_market_before_drop"])
        self.assertFalse(result["flow_out"]["trigger"])

    def test_divergence_uses_share_floor_narrative_gate_and_b_ranking(self) -> None:
        result = self.evaluate_34(
            foreign_lots=500,
            trust_lots=-100,
            recent2_foreign_lots=120,
            recent2_trust_lots=-70,
            raw_return_pct=2.5,
            excess_pct_points=8.0,
        )
        self.assertTrue(result["divergence"]["trigger"])
        self.assertEqual(result["bucket"], "divergence")
        self.assertAlmostEqual(result["ranking_score"], 0.001)

    def test_divergence_narrative_boundary_is_exact_five_times_weak(self) -> None:
        passing = self.evaluate_34(
            foreign_lots=500,
            trust_lots=-100,
            recent2_foreign_lots=10,
            recent2_trust_lots=-10,
            raw_return_pct=0,
            excess_pct_points=0,
        )
        failing = self.evaluate_34(
            foreign_lots=501,
            trust_lots=-100,
            recent2_foreign_lots=10,
            recent2_trust_lots=-10,
            raw_return_pct=0,
            excess_pct_points=0,
        )
        self.assertTrue(passing["divergence"]["narrative_weak_side_comparable"])
        self.assertFalse(failing["divergence"]["narrative_weak_side_comparable"])


class QuadrantRankingAndCooldownTests(unittest.TestCase):
    def rows(self) -> list[dict]:
        return [
            evidence_row(
                "3001", foreign_lots=-300, trust_lots=-200,
                recent2_foreign_lots=-50, recent2_trust_lots=-40,
                raw_return_pct=-1, excess_pct_points=-1, industry_code="A",
            ),
            evidence_row(
                "3002", foreign_lots=-250, trust_lots=-150,
                recent2_foreign_lots=-40, recent2_trust_lots=-30,
                raw_return_pct=-1, excess_pct_points=-1, industry_code="B",
            ),
            evidence_row(
                "3003", foreign_lots=-200, trust_lots=-120,
                recent2_foreign_lots=-30, recent2_trust_lots=-20,
                raw_return_pct=-1, excess_pct_points=-1, industry_code="C",
            ),
            evidence_row(
                "4001", foreign_lots=500, trust_lots=-300,
                recent2_foreign_lots=100, recent2_trust_lots=-50,
                raw_return_pct=1, excess_pct_points=0, industry_code="D",
            ),
            evidence_row(
                "4002", foreign_lots=-400, trust_lots=250,
                recent2_foreign_lots=-90, recent2_trust_lots=40,
                raw_return_pct=-1, excess_pct_points=0, industry_code="E",
            ),
            evidence_row(
                "4003", foreign_lots=300, trust_lots=-200,
                recent2_foreign_lots=80, recent2_trust_lots=-30,
                raw_return_pct=1, excess_pct_points=0, industry_code="F",
            ),
        ]

    def select(self, *, policy: dict | None = None, calls: list[dict] | None = None):
        return SCAN.select_quadrants_3_4(
            self.rows(),
            policy=policy or POLICY,
            published_calls=calls or [],
            selection_week_end=date(2026, 8, 7),
        )

    def test_q3_and_disclosed_q4_each_publish_two_while_q4_shadow_continues(self) -> None:
        selected, overflow, audit = self.select()
        self.assertEqual([row["stock_id"] for row in selected["flow_out"]], ["3001", "3002"])
        self.assertEqual(
            [row["stock_id"] for row in selected["divergence"]],
            ["4001", "4002"],
        )
        self.assertEqual(
            [row["stock_id"] for row in audit["shadow_rankings"]["divergence"]],
            ["4001", "4002"],
        )
        self.assertEqual(audit["raw_candidate_counts"], {"flow_out": 3, "divergence": 3})
        self.assertIn(("4003", "lane_capacity"), [(r["stock_id"], r["overflow_reason"]) for r in overflow])

    def test_q4_capacity_remains_policy_controlled_after_disclosure_gate(self) -> None:
        changed = copy.deepcopy(POLICY)
        changed["q4_public_capacity"] = 1
        selected, _, audit = self.select(policy=changed)
        self.assertEqual([row["stock_id"] for row in selected["divergence"]], ["4001"])
        self.assertEqual([row["stock_id"] for row in audit["shadow_rankings"]["divergence"]], ["4001", "4002"])

    def test_q4_publication_requires_disclosure_and_exposes_card_record(self) -> None:
        disclosure = copy.deepcopy(POLICY["q4_disclosure_payload"])
        publish_policy = copy.deepcopy(POLICY)
        publish_policy["q4_public_capacity"] = 2
        publish_policy["q4_disclosure"] = "required"
        publish_policy["q4_disclosure_payload"] = disclosure

        selected, _, audit = self.select(policy=publish_policy)
        self.assertEqual(
            [row["stock_id"] for row in selected["divergence"]],
            ["4001", "4002"],
        )
        self.assertEqual(audit["q4_disclosure"], disclosure)

        for disclosure_mode in (None, False):
            with self.subTest(q4_disclosure=disclosure_mode):
                blocked_policy = copy.deepcopy(publish_policy)
                if disclosure_mode is None:
                    blocked_policy.pop("q4_disclosure")
                else:
                    blocked_policy["q4_disclosure"] = disclosure_mode
                selected, _, audit = self.select(policy=blocked_policy)
                self.assertEqual(selected["divergence"], [])
                self.assertIsNone(audit["q4_disclosure"])

    def test_same_quadrant_eight_week_call_is_removed_after_ranking_with_receipt(self) -> None:
        calls = [{
            "stock_id": "4001",
            "quadrant": 4,
            "selection_week_end": "2026-06-12",
            "selection_week_end_label": "2026-06-12(Fri)",
            "call_id": "EPX-4001",
            "episode": "EPX",
            "verdict": "失準",
            "ledger_path": "podcast/epx/published-calls.json",
        }]
        _, _, audit = self.select(calls=calls)
        self.assertEqual(
            [row["stock_id"] for row in audit["eligible_rankings"]["divergence"]],
            ["4002", "4003"],
        )
        excluded = audit["cooldown_exclusions"][0]
        self.assertEqual(excluded["stock_id"], "4001")
        self.assertEqual(excluded["original_rank"], 1)
        self.assertEqual(excluded["public_eligibility"], "same_quadrant_cooldown")
        self.assertEqual(excluded["previous_published_call"]["call_id"], "EPX-4001")
        self.assertEqual(excluded["previous_published_call"]["verdict"], "失準")

    def test_cooldown_does_not_branch_on_the_previous_outcome(self) -> None:
        for verdict in ("大中", "中", "平手", "失準", None):
            with self.subTest(verdict=verdict):
                calls = [{
                    "stock_id": "4001",
                    "quadrant": 4,
                    "selection_week_end": "2026-06-12",
                    "selection_week_end_label": "2026-06-12(Fri)",
                    "call_id": "EPX-4001",
                    "episode": "EPX",
                    "verdict": verdict,
                    "ledger_path": "podcast/epx/published-calls.json",
                }]
                _, _, audit = self.select(calls=calls)
                self.assertEqual(
                    [row["stock_id"] for row in audit["cooldown_exclusions"]],
                    ["4001"],
                )

    def test_different_quadrant_does_not_block_and_week_nine_is_outside_window(self) -> None:
        calls = [
            {
                "stock_id": "4001", "quadrant": 3,
                "selection_week_end": "2026-07-31", "call_id": "OTHER-Q",
            },
            {
                "stock_id": "4002", "quadrant": 4,
                "selection_week_end": "2026-06-05", "call_id": "NINE-WEEKS",
            },
        ]
        _, _, audit = self.select(calls=calls)
        self.assertEqual(audit["cooldown_exclusions"], [])


class A3SectorFirstCandidateTests(unittest.TestCase):
    def markdown_result(
        self,
        *,
        selection_policy: dict,
        selection_policy_hash: str,
        overflow_reason: str,
    ) -> dict:
        overflow = [{
            "stock_id": "9941",
            "name": "裕融",
            "status": "新訊號",
            "display_bucket": "latent",
            "display_score": 1.0,
            "overflow_reason": overflow_reason,
        }]
        return {
            "metadata": {
                "episode": 48,
                "week_start_zh": "2026-08-17（週一）",
                "week_end_zh": "2026-08-21（週五）",
                "price_start_zh": "2026-08-14（週五）",
                "rule_source": "docs/self-media/podcast/tools/scan_biaotai.py",
                "rule_version": SCAN.selection_rule_version(selection_policy),
                "policy_version": POLICY["policy_version"],
                "policy_sha256": POLICY_SHA256,
                "selection_policy_version": selection_policy["policy_version"],
                "selection_policy_sha256": selection_policy_hash,
            },
            "selection_policy": selection_policy,
            "market_summary": {
                market: {
                    "benchmark_return_pct": 0.0,
                    "regime": "正常週",
                    "evidence_count": 1,
                    "trigger_count": 0,
                }
                for market in ("上市", "上櫃")
            },
            "main_ranking": [],
            "expressed_ranking": [],
            "flow_out_ranking": [],
            "divergence_ranking": [],
            "divergence_shadow_ranking": [],
            "quadrant_34_candidate_counts": {"flow_out": 0, "divergence": 0},
            "same_quadrant_cooldown": [],
            "overflow_display": SCAN.build_overflow_display(overflow),
            "overflow": overflow,
            "exits": [],
        }

    def candidate(
        self,
        stock_id: str,
        *,
        industry_code: str,
        foreign_lots: float,
        excess_pct_points: float = 0.0,
        daily_institutional: list[dict] | None = None,
    ) -> dict:
        return a2_q1_selection_row(
            stock_id,
            foreign_lots=foreign_lots,
            trust_lots=foreign_lots,
            q=0.03,
            weak_ntd=foreign_lots * 200_000,
            persistence=0.5,
            industry_code=industry_code,
            excess_pct_points=excess_pct_points,
            daily_institutional=daily_institutional,
        )

    def daily_rows(
        self,
        pairs: list[tuple[float, float]],
        *,
        days: list[str] | None = None,
    ) -> list[dict]:
        trading_days = days or A3_TRADING_DAYS
        self.assertEqual(len(pairs), len(trading_days))
        return [
            {
                "date": day,
                "market": "上市",
                "official_source_row_present": True,
                "foreign_lots": foreign,
                "trust_lots": trust,
            }
            for day, (foreign, trust) in zip(trading_days, pairs, strict=True)
        ]

    def context_candidate(self, audit: dict, stock_id: str) -> dict:
        context = audit["sector_context"]
        fixed = next(
            row for row in context["candidate_evaluations"]
            if row["stock_id"] == stock_id
        )
        display = next(
            row for row in context["display"]["candidate_evaluations"]
            if row["stock_id"] == stock_id
        )
        return {**fixed, **display}

    def test_a3_is_explicit_non_default_and_does_not_impersonate_a2_a1_experiment(self) -> None:
        self.assertEqual(
            SCAN.DEFAULT_SELECTION_POLICY_PATH.name,
            "biaotai-selection-policy-a2-r1-2026-08-15.json",
        )
        self.assertEqual(
            A3_SELECTION_POLICY["status"], "prospective_candidate"
        )
        self.assertRegex(A3_SELECTION_POLICY_SHA256, r"^[0-9a-f]{64}$")
        self.assertEqual(
            A3_SELECTION_POLICY["rule_version"], SCAN.A3_RULE_VERSION
        )
        self.assertEqual(
            A3_SELECTION_POLICY["q1_daily_accumulation"],
            {
                "contract_version": "q1-daily-one-side-buy-v1",
                "selection_gate": True,
                "scope": "q1_only",
                "rule": (
                    "foreign_lots > 0 or trust_lots > 0 on every actual trading day"
                ),
                "weekly_dual_buy_prerequisite": (
                    "inherited_from_a2_q1_eligibility"
                ),
                "trading_day_basis": "scanner_verified_actual_trading_days",
                "zero_lots": (
                    "not_positive_for_that_side; the other side must be > 0"
                ),
                "daily_buy_cap_lots": None,
                "quantity_interpretation": (
                    "continuity_only; small-buy size is not mechanically defined"
                ),
            },
        )
        self.assertEqual(
            A3_SELECTION_POLICY["q1_sector_confirmation"]["taxonomy"][
                "sha256"
            ],
            "f4297b2bbf852290aa6f580b262b9b5a"
            "e82d729ceadd2bd40129cfae2b274a43",
        )
        self.assertFalse(SCAN.selection_experiment_required(
            episode=50,
            episode_contract={"slot_type": "fri"},
            selection_policy=A3_SELECTION_POLICY,
        ))

    def test_taxonomy_prefers_curated_topic_and_catch_all_fails_by_id_or_label(self) -> None:
        curated = self.candidate(
            "2886", industry_code="17", foreign_lots=200
        )
        membership = SCAN.sector_membership(curated, A3_SELECTION_POLICY)
        self.assertEqual(membership["group_id"], "金控")
        self.assertEqual(membership["basis"], "curated_topic_taxonomy")

        with mock.patch.dict(
            SCAN.SECTOR_TAXONOMY["official_industry_fallback"]["names"],
            {"20": "非其他", "99": "其他"},
        ):
            id_only = SCAN.sector_membership(
                self.candidate("8501", industry_code="20", foreign_lots=200),
                A3_SELECTION_POLICY,
            )
            label_only = SCAN.sector_membership(
                self.candidate("8502", industry_code="99", foreign_lots=200),
                A3_SELECTION_POLICY,
            )
        self.assertTrue(id_only["catch_all_id_match"])
        self.assertFalse(id_only["catch_all_label_match"])
        self.assertTrue(id_only["is_catch_all"])
        self.assertFalse(label_only["catch_all_id_match"])
        self.assertTrue(label_only["catch_all_label_match"])
        self.assertTrue(label_only["is_catch_all"])

        for industry_code, label in (("31", "其他電子"), ("19", "綜合")):
            with self.subTest(industry_code=industry_code):
                catch_all = SCAN.sector_membership(
                    self.candidate(
                        f"88{industry_code}",
                        industry_code=industry_code,
                        foreign_lots=200,
                    ),
                    A3_SELECTION_POLICY,
                )
                self.assertEqual(catch_all["group_label"], label)
                self.assertTrue(catch_all["catch_all_id_match"])
                self.assertTrue(catch_all["catch_all_label_match"])
                self.assertTrue(catch_all["is_catch_all"])

    def test_synthetic_sector_shape_keeps_8422_and_9910_when_daily_gate_passes(self) -> None:
        candidates = [
            self.candidate("8422", industry_code="35", foreign_lots=300),
            self.candidate("9910", industry_code="37", foreign_lots=200),
            self.candidate("9941", industry_code="20", foreign_lots=100),
        ]
        candidates[2]["name"] = "裕融"
        peers = [
            a3_peer_row("8501", industry_code="35", excess_pct_points=-1.0),
            a3_peer_row("8502", industry_code="35", excess_pct_points=1.0),
            a3_peer_row("8503", industry_code="35", excess_pct_points=2.0),
            a3_peer_row("8601", industry_code="37", excess_pct_points=0.1),
            a3_peer_row("8602", industry_code="37", excess_pct_points=0.2),
            a3_peer_row("8603", industry_code="37", excess_pct_points=0.3),
            a3_peer_row("8701", industry_code="20", excess_pct_points=5.0),
            a3_peer_row("8702", industry_code="20", excess_pct_points=6.0),
            a3_peer_row("8703", industry_code="20", excess_pct_points=7.0),
        ]
        selected, overflow, audit = SCAN.select_quadrants_1_2(
            candidates + peers,
            selection_policy=A3_SELECTION_POLICY,
        )
        self.assertEqual(
            [row["stock_id"] for row in selected["latent"]],
            ["8422", "9910"],
        )
        self.assertEqual(
            [row["stock_id"] for row in audit["q1_shadow_ranked_candidates"]],
            ["8422", "9910", "9941"],
        )
        self.assertEqual(
            audit["q1_shadow_policy_version"],
            "a2-provisional-r1-2026-08-15",
        )
        rejected = next(row for row in overflow if row["stock_id"] == "9941")
        self.assertEqual(rejected["overflow_reason"], "sector_not_confirmed")
        self.assertIn(
            "catch_all_fail_closed",
            rejected["sector_confirmation"]["failure_reasons"],
        )
        context = audit["sector_context"]
        self.assertEqual(
            context["confirmed_candidate_stock_ids"], ["8422", "9910"]
        )
        self.assertRegex(context["context_sha256"], r"^[0-9a-f]{64}$")
        snapshot = SCAN.selection_snapshot_payload(
            selection_slot_date="2026-08-21",
            market_as_of_date="2026-08-21",
            selection_policy_sha256=A3_SELECTION_POLICY_SHA256,
            provisional_rankings={"q1": ["8422", "9910"], "q2": [], "q3": [], "q4": []},
            taxonomy_sha256=context["taxonomy"]["sha256"],
            sector_context_sha256=context["context_sha256"],
        )
        self.assertEqual(
            snapshot["taxonomy_sha256"], SCAN.SECTOR_TAXONOMY_SHA256
        )
        self.assertEqual(
            snapshot["sector_context_sha256"], context["context_sha256"]
        )

    def test_ep48_actual_daily_flows_keep_only_continuous_sector_confirmed_q1(self) -> None:
        candidates = [
            self.candidate(
                "8422",
                industry_code="35",
                foreign_lots=300,
                daily_institutional=self.daily_rows([
                    (435, 413),
                    (3009.503, 718),
                    (-583.844, -9),
                    (-283.434, 2559),
                    (638.127, 0),
                ]),
            ),
            self.candidate(
                "9910",
                industry_code="37",
                foreign_lots=200,
                daily_institutional=self.daily_rows([
                    (476.33, 269),
                    (-262.851, 99),
                    (983.372, 16),
                    (885.29, 0),
                    (295.19, 7),
                ]),
            ),
            self.candidate(
                "9941",
                industry_code="20",
                foreign_lots=100,
                daily_institutional=self.daily_rows([
                    (49.02, 0),
                    (159.148, -7),
                    (375.904, 0),
                    (112.09, 82),
                    (121.295, 73),
                ]),
            ),
        ]
        peers = [
            a3_peer_row("8501", industry_code="35", excess_pct_points=1.0),
            a3_peer_row("8502", industry_code="35", excess_pct_points=2.0),
            a3_peer_row("8503", industry_code="35", excess_pct_points=3.0),
            a3_peer_row("8601", industry_code="37", excess_pct_points=1.0),
            a3_peer_row("8602", industry_code="37", excess_pct_points=2.0),
            a3_peer_row("8603", industry_code="37", excess_pct_points=3.0),
            a3_peer_row("8701", industry_code="20", excess_pct_points=5.0),
            a3_peer_row("8702", industry_code="20", excess_pct_points=6.0),
            a3_peer_row("8703", industry_code="20", excess_pct_points=7.0),
        ]
        selected, overflow, audit = SCAN.select_quadrants_1_2(
            candidates + peers,
            selection_policy=A3_SELECTION_POLICY,
            expected_trading_days=A3_TRADING_DAYS,
        )
        self.assertEqual(
            [row["stock_id"] for row in selected["latent"]], ["9910"]
        )
        self.assertEqual(
            [row["stock_id"] for row in audit["q1_shadow_ranked_candidates"]],
            ["8422", "9910", "9941"],
        )
        self.assertEqual(
            {
                row["stock_id"]: row["overflow_reason"]
                for row in overflow
            },
            {
                "8422": "daily_accumulation_not_confirmed",
                "9941": "sector_not_confirmed",
            },
        )
        evaluations = {
            row["stock_id"]: row
            for row in audit["sector_context"]["candidate_evaluations"]
        }
        self.assertEqual(
            {
                stock_id: 5 - len(row["daily_accumulation"]["failing_trading_days"])
                for stock_id, row in evaluations.items()
            },
            {"8422": 4, "9910": 5, "9941": 5},
        )
        self.assertIn(
            "daily_accumulation_no_positive_side_on_some_trading_days",
            evaluations["8422"]["failure_reasons"],
        )
        self.assertEqual(evaluations["9910"]["failure_reasons"], [])
        self.assertNotIn(
            "daily_accumulation_no_positive_side_on_some_trading_days",
            evaluations["9941"]["failure_reasons"],
        )
        materialized = SCAN.materialize_preflight_overflow(
            initial_overflow=overflow,
            cooldown_exclusions=[],
            ranked_rows_by_quadrant={
                "q1": [], "q2": [], "q3": [], "q4": [],
            },
            selected_ids=set(),
            status_by_id={},
        )
        self.assertEqual(len(materialized), 2)
        self.assertEqual(
            SCAN.build_overflow_display(materialized)[0]["reason"],
            "逐日買盤不連續",
        )

    def test_daily_gate_uses_actual_four_day_week_and_has_no_buy_cap(self) -> None:
        holiday_week = [
            "2026-09-21(Mon)",
            "2026-09-23(Wed)",
            "2026-09-24(Thu)",
            "2026-09-25(Fri)",
        ]
        candidate = self.candidate(
            "9910",
            industry_code="37",
            foreign_lots=300,
            daily_institutional=self.daily_rows(
                [(0.001, 0.001), (1, 1), (2, 3), (9_999_999, 8_888_888)],
                days=holiday_week,
            ),
        )
        peers = [
            a3_peer_row("8601", industry_code="37", excess_pct_points=1.0),
            a3_peer_row("8602", industry_code="37", excess_pct_points=2.0),
            a3_peer_row("8603", industry_code="37", excess_pct_points=3.0),
        ]
        selected, _, audit = SCAN.select_quadrants_1_2(
            [candidate, *peers],
            selection_policy=A3_SELECTION_POLICY,
            expected_trading_days=holiday_week,
        )
        self.assertEqual(
            [row["stock_id"] for row in selected["latent"]], ["9910"]
        )
        daily = self.context_candidate(audit, "9910")["daily_accumulation"]
        self.assertEqual(daily["expected_trading_days"], holiday_week)
        self.assertTrue(
            daily["every_trading_day_at_least_one_side_positive"]
        )
        self.assertEqual(daily["failing_trading_days"], [])

    def test_daily_gate_needs_one_positive_side_and_structural_mutations_fail_closed(self) -> None:
        for value in (0.0, -0.0, -1.0):
            with self.subTest(value=value):
                rows = self.daily_rows([(1, 1)] * 5)
                rows[2]["trust_lots"] = value
                evaluated = SCAN.evaluate_q1_daily_accumulation(
                    stock_id="9910",
                    daily_rows=rows,
                    expected_trading_days=A3_TRADING_DAYS,
                )
                self.assertTrue(
                    evaluated[
                        "every_trading_day_at_least_one_side_positive"
                    ]
                )
                self.assertEqual(evaluated["failing_trading_days"], [])

        for pair in ((0.0, 0.0), (-0.0, -0.0), (-1.0, -2.0)):
            with self.subTest(pair=pair):
                rows = self.daily_rows([(1, 1)] * 5)
                rows[2]["foreign_lots"], rows[2]["trust_lots"] = pair
                evaluated = SCAN.evaluate_q1_daily_accumulation(
                    stock_id="9910",
                    daily_rows=rows,
                    expected_trading_days=A3_TRADING_DAYS,
                )
                self.assertFalse(
                    evaluated[
                        "every_trading_day_at_least_one_side_positive"
                    ]
                )
                self.assertEqual(
                    evaluated["failing_trading_days"],
                    ["2026-08-19(Wed)"],
                )

        valid = self.daily_rows([(1, 1)] * 5)
        mutations = [
            (valid[:-1], "實際交易日不一致"),
            ([valid[0], valid[0], *valid[2:]], "重複或未排序"),
            ([valid[1], valid[0], *valid[2:]], "重複或未排序"),
        ]
        for rows, message in mutations:
            with self.subTest(message=message):
                with self.assertRaisesRegex(SCAN.DataAbort, message):
                    SCAN.evaluate_q1_daily_accumulation(
                        stock_id="9910",
                        daily_rows=rows,
                        expected_trading_days=A3_TRADING_DAYS,
                    )

        malformed = self.daily_rows([(1, 1)] * 5)
        malformed[0]["foreign_lots"] = "1"
        with self.assertRaisesRegex(SCAN.DataAbort, "日期／張數不合法"):
            SCAN.evaluate_q1_daily_accumulation(
                stock_id="9910",
                daily_rows=malformed,
                expected_trading_days=A3_TRADING_DAYS,
            )

    def test_missing_official_stock_row_is_unknown_not_zero_or_rejection(self) -> None:
        missing = SCAN.institutional_flow_observation(
            day=date(2026, 8, 19),
            market="上市",
            stock_id="9910",
            market_rows={
                "8422": {
                    "foreign_lots": 10.0,
                    "trust_lots": 20.0,
                },
            },
        )
        self.assertEqual(missing["foreign_lots"], 0.0)
        self.assertEqual(missing["trust_lots"], 0.0)
        self.assertFalse(missing["official_source_row_present"])

        real_zero = SCAN.institutional_flow_observation(
            day=date(2026, 8, 19),
            market="上市",
            stock_id="9910",
            market_rows={
                "9910": {
                    "foreign_lots": 0.0,
                    "trust_lots": 0.0,
                },
            },
        )
        self.assertTrue(real_zero["official_source_row_present"])
        real_zero_rows = self.daily_rows([(1, 1)] * 5)
        real_zero_rows[2] = real_zero
        evaluated = SCAN.evaluate_q1_daily_accumulation(
            stock_id="9910",
            daily_rows=real_zero_rows,
            expected_trading_days=A3_TRADING_DAYS,
        )
        self.assertEqual(
            evaluated["failing_trading_days"],
            ["2026-08-19(Wed)"],
        )

        rows = self.daily_rows([(1, 1)] * 5)
        rows[2] = missing
        with self.assertRaisesRegex(
            SCAN.DataAbort,
            r"A3 Q1 9910 2026-08-19\(Wed\).*UNKNOWN",
        ):
            SCAN.evaluate_q1_daily_accumulation(
                stock_id="9910",
                daily_rows=rows,
                expected_trading_days=A3_TRADING_DAYS,
            )

    def test_daily_gate_requires_explicit_official_row_provenance(self) -> None:
        rows = self.daily_rows([(1, 1)] * 5)
        del rows[2]["official_source_row_present"]
        with self.assertRaisesRegex(SCAN.DataAbort, "資料狀態 UNKNOWN"):
            SCAN.evaluate_q1_daily_accumulation(
                stock_id="9910",
                daily_rows=rows,
                expected_trading_days=A3_TRADING_DAYS,
            )

    def test_sector_rejection_survives_materialized_second_pass_and_markdown(self) -> None:
        candidates = [
            self.candidate("8422", industry_code="35", foreign_lots=300),
            self.candidate("9910", industry_code="37", foreign_lots=200),
            self.candidate("9941", industry_code="20", foreign_lots=100),
        ]
        candidates[2]["name"] = "裕融"
        peers = [
            a3_peer_row("8501", industry_code="35", excess_pct_points=1.0),
            a3_peer_row("8502", industry_code="35", excess_pct_points=2.0),
            a3_peer_row("8503", industry_code="35", excess_pct_points=3.0),
            a3_peer_row("8601", industry_code="37", excess_pct_points=1.0),
            a3_peer_row("8602", industry_code="37", excess_pct_points=2.0),
            a3_peer_row("8603", industry_code="37", excess_pct_points=3.0),
            a3_peer_row("8701", industry_code="20", excess_pct_points=5.0),
            a3_peer_row("8702", industry_code="20", excess_pct_points=6.0),
            a3_peer_row("8703", industry_code="20", excess_pct_points=7.0),
        ]
        selected, first_pass_overflow, audit = SCAN.select_quadrants_1_2(
            candidates + peers,
            selection_policy=A3_SELECTION_POLICY,
        )
        ranked = {
            "q1": audit["ranked_candidates"]["q1"],
            "q2": audit["ranked_candidates"]["q2"],
            "q3": [],
            "q4": [],
        }
        selected_ids = {
            str(row["stock_id"])
            for rows in selected.values()
            for row in rows
        }
        materialized = SCAN.materialize_preflight_overflow(
            initial_overflow=first_pass_overflow,
            cooldown_exclusions=[],
            ranked_rows_by_quadrant=ranked,
            selected_ids=selected_ids,
            status_by_id={stock_id: "PASS" for stock_id in selected_ids},
        )
        rejected = next(row for row in materialized if row["stock_id"] == "9941")
        self.assertEqual(rejected["overflow_reason"], "sector_not_confirmed")

        result = self.markdown_result(
            selection_policy=A3_SELECTION_POLICY,
            selection_policy_hash=A3_SELECTION_POLICY_SHA256,
            overflow_reason="lane_capacity",
        )
        result["overflow"] = materialized
        result["overflow_display"] = SCAN.build_overflow_display(materialized)
        markdown = SCAN.build_markdown(result)
        self.assertIn("裕融 9941", markdown)
        self.assertIn("族群未確認", markdown)

    def test_candidate_cannot_confirm_itself_and_institutional_sync_is_disclosure_only(self) -> None:
        candidate = self.candidate(
            "8422",
            industry_code="35",
            foreign_lots=300,
            excess_pct_points=100.0,
        )
        negative_peers = [
            a3_peer_row(
                f"88{index:02d}",
                industry_code="35",
                excess_pct_points=value,
                weekly_dual_buy=False,
                recent2_both_positive=False,
            )
            for index, value in enumerate((-3.0, -2.0, -1.0), 1)
        ]
        selected, _, audit = SCAN.select_quadrants_1_2(
            [candidate, *negative_peers],
            selection_policy=A3_SELECTION_POLICY,
        )
        self.assertEqual(selected["latent"], [])
        evaluation = self.context_candidate(audit, "8422")
        self.assertNotIn("8422", evaluation["eligible_peer_stock_ids"])
        self.assertEqual(evaluation["peer_median_excess_pct_points"], -2.0)
        self.assertEqual(evaluation["peer_median_micro_pp_x2"], -4_000_000)
        self.assertEqual(evaluation["excluded_candidate_stock_id"], "8422")
        self.assertNotIn("candidate_excluded_from_peers", evaluation)
        self.assertFalse(evaluation["confirmed"])

        positive_peers = [
            a3_peer_row(
                f"89{index:02d}",
                industry_code="35",
                excess_pct_points=value,
                weekly_dual_buy=False,
                recent2_both_positive=False,
            )
            for index, value in enumerate((1.0, 2.0, 3.0), 1)
        ]
        selected, _, audit = SCAN.select_quadrants_1_2(
            [candidate, *positive_peers],
            selection_policy=A3_SELECTION_POLICY,
        )
        self.assertEqual(
            [row["stock_id"] for row in selected["latent"]], ["8422"]
        )
        disclosure = self.context_candidate(audit, "8422")[
            "institutional_sync_disclosure"
        ]
        self.assertFalse(disclosure["selection_gate"])
        self.assertEqual(disclosure["weekly_dual_buy_peer_stock_ids"], [])

    def test_common_base_gate_filters_peers_and_same_sector_can_fill_two_seats(self) -> None:
        candidates = [
            self.candidate("9910", industry_code="37", foreign_lots=300),
            self.candidate("9911", industry_code="37", foreign_lots=200),
        ]
        peers = [
            a3_peer_row("8601", industry_code="37", excess_pct_points=1.0),
            a3_peer_row("8602", industry_code="37", excess_pct_points=2.0),
            a3_peer_row("8603", industry_code="37", excess_pct_points=3.0),
        ]
        selected, _, audit = SCAN.select_quadrants_1_2(
            candidates + peers,
            selection_policy=A3_SELECTION_POLICY,
        )
        self.assertEqual(
            [row["stock_id"] for row in selected["latent"]],
            ["9910", "9911"],
        )
        for stock_id, co_candidate in (("9910", "9911"), ("9911", "9910")):
            evaluation = self.context_candidate(audit, stock_id)
            self.assertEqual(
                evaluation["excluded_co_candidate_stock_ids"], [co_candidate]
            )
            self.assertNotIn(co_candidate, evaluation["eligible_peer_stock_ids"])
            self.assertEqual(evaluation["eligible_peer_count"], 3)

        peers[-1]["gates"]["liquidity_at_least_50m"] = False
        one_candidate = [candidates[0], *peers]
        selected, _, audit = SCAN.select_quadrants_1_2(
            one_candidate,
            selection_policy=A3_SELECTION_POLICY,
        )
        self.assertEqual(selected["latent"], [])
        evaluation = self.context_candidate(audit, "9910")
        self.assertEqual(evaluation["eligible_peer_count"], 2)
        self.assertIn("eligible_peers_below_3", evaluation["failure_reasons"])

    def test_mixed_market_group_partitions_peers_per_candidate_without_group_abort(self) -> None:
        listed_candidate = self.candidate(
            "2002", industry_code="10", foreign_lots=300
        )
        listed_peers = [
            a3_peer_row(
                stock_id,
                industry_code="10",
                excess_pct_points=value,
                market="上市",
            )
            for stock_id, value in (("1101", 1.0), ("1301", 2.0), ("1802", 3.0))
        ]
        otc_peers = [
            a3_peer_row(
                stock_id,
                industry_code="10",
                excess_pct_points=99.0,
                market="上櫃",
            )
            for stock_id in ("1605", "1402")
        ]
        selected, _, audit = SCAN.select_quadrants_1_2(
            [listed_candidate, *listed_peers, *otc_peers],
            selection_policy=A3_SELECTION_POLICY,
        )
        self.assertEqual(
            [row["stock_id"] for row in selected["latent"]], ["2002"]
        )
        evaluation = self.context_candidate(audit, "2002")
        self.assertEqual(
            evaluation["benchmark"],
            {
                "identity": "twse_fmtqik",
                "name": "加權價指數 FMTQIK",
                "market": "上市",
            },
        )
        self.assertEqual(
            evaluation["eligible_peer_stock_ids"], ["1101", "1301", "1802"]
        )
        self.assertEqual(
            evaluation["excluded_benchmark_mismatch_stock_ids"],
            ["1402", "1605"],
        )

    def test_fixed_point_rounding_median_and_python_js_parity(self) -> None:
        values = [1, 1.2345675, -1.2345675, 5e-7, -5e-7, -0.0]
        python_micro = [
            SCAN.excess_pct_points_to_micro_pp(value) for value in values
        ]
        self.assertEqual(
            python_micro,
            [1_000_000, 1_234_568, -1_234_568, 1, -1, 0],
        )
        medians = {
            "odd": SCAN.median_micro_pp_x2([1, 2, 3]),
            "even": SCAN.median_micro_pp_x2([1, 2, 3, 4]),
            "negative_even": SCAN.median_micro_pp_x2([-4, -3, -2, -1]),
        }
        self.assertEqual(
            medians, {"odd": 4, "even": 5, "negative_even": -5}
        )
        displays = [
            SCAN.micro_pp_x2_to_display_pct_points(value)
            for value in (1, 3, -1, -3, 0, 3_527_381)
        ]
        self.assertEqual(
            displays,
            [0.0, 0.000002, 0.0, -0.000002, 0.0, 1.76369],
        )

        js_module = (
            Path(__file__).resolve().parents[1]
            / "tools"
            / "lib"
            / "q1-sector-confirmation.mjs"
        )
        script = f"""
import {{
  canonicalSha256,
  excessPctPointsToMicroPp,
  medianMicroPpX2,
  microPpX2ToDisplayPctPoints,
}} from {json.dumps(js_module.as_uri())}
const fixture = JSON.parse(process.argv[1])
console.log(JSON.stringify({{
  micro: fixture.values.map(excessPctPointsToMicroPp),
  medians: Object.fromEntries(Object.entries(fixture.medians).map(
    ([key, value]) => [key, medianMicroPpX2(value)],
  )),
  displays: fixture.displays.map(microPpX2ToDisplayPctPoints),
  hash: canonicalSha256(fixture.payload),
}}))
"""
        payload = {
            "中文": [1, -1, 0, None, True, "micro-pp"],
            "nested": {"peer_median_micro_pp_x2": 5},
        }
        completed = subprocess.run(
            [
                "node",
                "--input-type=module",
                "-e",
                script,
                json.dumps({
                    "values": values,
                    "medians": {
                        "odd": [1, 2, 3],
                        "even": [1, 2, 3, 4],
                        "negative_even": [-4, -3, -2, -1],
                    },
                    "displays": [1, 3, -1, -3, 0, 3_527_381],
                    "payload": payload,
                }),
            ],
            check=True,
            capture_output=True,
            text=True,
        )
        javascript = json.loads(completed.stdout)
        self.assertEqual(javascript["micro"], python_micro)
        self.assertEqual(javascript["medians"], medians)
        self.assertEqual(javascript["displays"], displays)
        self.assertEqual(
            javascript["hash"], SCAN.canonical_payload_sha256(payload)
        )

    def test_sector_context_hash_payload_uses_only_fixed_point_and_matches_js(self) -> None:
        evidence = [
            self.candidate(
                "9910", industry_code="37", foreign_lots=300,
                excess_pct_points=1.2345675,
            ),
            a3_peer_row("8601", industry_code="37", excess_pct_points=1.0),
            a3_peer_row("8602", industry_code="37", excess_pct_points=2.0),
            a3_peer_row("8603", industry_code="37", excess_pct_points=3.0),
        ]
        context = SCAN.build_q1_sector_context(
            evidence, A3_SELECTION_POLICY
        )
        payload = {
            key: value
            for key, value in context.items()
            if key not in {"context_sha256", "display"}
        }

        def assert_no_float(value: object) -> None:
            if isinstance(value, dict):
                for nested in value.values():
                    assert_no_float(nested)
            elif isinstance(value, list):
                for nested in value:
                    assert_no_float(nested)
            else:
                self.assertNotIsInstance(value, float)

        assert_no_float(payload)
        self.assertEqual(
            context["context_sha256"], SCAN.canonical_payload_sha256(payload)
        )
        fixed = context["candidate_evaluations"][0]
        self.assertEqual(fixed["peer_median_micro_pp_x2"], 4_000_000)
        self.assertEqual(
            fixed["median_including_candidate_micro_pp_x2"], 3_234_568
        )
        self.assertEqual(fixed["lco_delta_micro_pp_x2"], 765_432)

        js_module = (
            Path(__file__).resolve().parents[1]
            / "tools"
            / "lib"
            / "q1-sector-confirmation.mjs"
        )
        taxonomy_path = (
            Path(__file__).resolve().parents[1] / "data" / "sector-taxonomy.json"
        )
        script = f"""
import fs from 'node:fs'
import {{ rebuildA3Q1SectorConfirmation }} from {json.dumps(js_module.as_uri())}
const fixture = JSON.parse(process.argv[1])
const rebuilt = rebuildA3Q1SectorConfirmation({{
  evidence: fixture.evidence,
  selectionPolicy: fixture.selectionPolicy,
  taxonomyRaw: fs.readFileSync(fixture.taxonomyPath),
  expectedTradingDays: fixture.expectedTradingDays,
}})
console.log(JSON.stringify(rebuilt.sectorContext))
"""
        completed = subprocess.run(
            [
                "node",
                "--input-type=module",
                "-e",
                script,
                json.dumps({
                    "evidence": evidence,
                    "selectionPolicy": A3_SELECTION_POLICY,
                    "taxonomyPath": str(taxonomy_path),
                    "expectedTradingDays": A3_TRADING_DAYS,
                }),
            ],
            check=True,
            capture_output=True,
            text=True,
        )
        self.assertEqual(json.loads(completed.stdout), context)

    def test_taxonomy_structure_and_raw_hash_are_fail_closed(self) -> None:
        tampered_policy = copy.deepcopy(A3_SELECTION_POLICY)
        tampered_policy["q1_sector_confirmation"]["taxonomy"]["sha256"] = "0" * 64
        with tempfile.TemporaryDirectory(prefix="a3-policy-pin-") as raw:
            path = Path(raw) / "policy.json"
            path.write_text(
                json.dumps(tampered_policy, ensure_ascii=False),
                encoding="utf-8",
            )
            with self.assertRaisesRegex(SCAN.DataAbort, "contract|raw sha256"):
                SCAN.load_selection_policy(path)

        taxonomy = copy.deepcopy(SCAN.SECTOR_TAXONOMY)
        taxonomy["groups"]["空群"] = []
        with mock.patch.object(SCAN, "SECTOR_TAXONOMY", taxonomy):
            with self.assertRaisesRegex(SCAN.DataAbort, "不得為空"):
                SCAN.load_selection_policy(A3_SELECTION_POLICY_PATH)

        taxonomy = copy.deepcopy(SCAN.SECTOR_TAXONOMY)
        taxonomy["groups"]["重複群"] = ["2886"]
        with mock.patch.object(SCAN, "SECTOR_TAXONOMY", taxonomy):
            with self.assertRaisesRegex(SCAN.DataAbort, "同時屬於"):
                SCAN.load_selection_policy(A3_SELECTION_POLICY_PATH)

    def test_a3_rule_version_is_bound_in_history_and_policy_record_validation(self) -> None:
        with tempfile.TemporaryDirectory(prefix="a3-history-") as raw:
            history = SCAN.load_history(
                Path(raw) / "missing.json",
                rule_version=SCAN.A3_RULE_VERSION,
            )
        self.assertEqual(history["rule_version"], SCAN.A3_RULE_VERSION)
        self.assertEqual(history["rule_versions"], [SCAN.A3_RULE_VERSION])

        with tempfile.TemporaryDirectory(prefix="mixed-history-") as raw:
            history_path = Path(raw) / "history.json"
            history_path.write_text(json.dumps({
                "schema_version": 1,
                "rule_version": "stale-or-forged-top-level-version",
                "called_in": {},
                "weeks": [
                    {"rule_version": SCAN.RULE_VERSION},
                    {"rule_version": SCAN.A3_RULE_VERSION},
                ],
            }), encoding="utf-8")
            mixed = SCAN.load_history(history_path)
        self.assertEqual(
            mixed["rule_versions"],
            sorted([SCAN.RULE_VERSION, SCAN.A3_RULE_VERSION]),
        )

        empty_baseline = {
            "source_episode": None,
            "source_selection_week_end": None,
            "source_selection_week_end_label": None,
            "source_published_calls_path": None,
            "source_published_calls_sha256": None,
            "source_scan_path": None,
            "source_scan_sha256": None,
            "source_published_at": None,
            "public_q2_stock_ids": [],
        }
        record = {
            "schema_version": 1,
            "selection_week_start": "2026-08-17",
            "selection_week_start_label": "2026-08-17(Mon)",
            "selection_week_end": "2026-08-21",
            "selection_week_end_label": "2026-08-21(Fri)",
            "price_start": "2026-08-14",
            "price_start_label": "2026-08-14(Fri)",
            "episode": 48,
            "episode_contract": {"slot_type": "fri"},
            "rule_version": SCAN.A3_RULE_VERSION,
            "q2_entry_policy": SCAN.Q2_ENTRY_POLICY,
            "q2_entry_baseline": empty_baseline,
            "q2_entry_review_eligible": True,
            "policy_version": POLICY["policy_version"],
            "policy_sha256": POLICY_SHA256,
            "policy": POLICY,
            "selection_policy_version": A3_SELECTION_POLICY["policy_version"],
            "selection_policy_sha256": A3_SELECTION_POLICY_SHA256,
            "selection_policy": A3_SELECTION_POLICY,
            "input_hashes": {"fixture": "a" * 64},
            "raw_pool": {key: [] for key in ("q1", "q2", "q3", "q4")},
            "dedup_after_pool": {
                key: [] for key in ("q1", "q2", "q3", "q4")
            },
            "shadow_ranks": {"q1_a2_stock_first": [], "q4": []},
            "public_ranks": {"q3": [], "q4": []},
            "selection_finalization_identity": {
                "contract_version": "selected-prefix-finalization-identity-v1",
                "selection_snapshot_sha256": "f" * 64,
                "preflight_contract_version": "selected-prefix-preflight-v1",
                "preflight_gate": "PASS",
                "selected_stock_ids": {
                    key: [] for key in ("q1", "q2", "q3", "q4")
                },
            },
            "data_gate": "PASS",
        }
        SCAN.validate_policy_week_record(record)
        record["rule_version"] = SCAN.RULE_VERSION
        with self.assertRaisesRegex(SCAN.DataAbort, "selection policy 一致"):
            SCAN.validate_policy_week_record(record)

    def test_q2_review_sample_accepts_a2_and_a3_but_rejects_old_versions(self) -> None:
        def row(week_end: str, rule_version: str) -> dict:
            return {
                "selection_week_end": week_end,
                "valid_for_review": True,
                "rule_version": rule_version,
                "q2_entry_policy": SCAN.Q2_ENTRY_POLICY,
                "q2_entry_review_eligible": True,
                "policy_sha256": POLICY_SHA256,
            }

        rows = [
            row("2026-08-07", SCAN.RULE_VERSION),
            row("2026-08-14", SCAN.A3_RULE_VERSION),
            row("2026-08-21", "v4-legacy"),
            row("2026-08-28", "v99-unknown"),
        ]
        with tempfile.TemporaryDirectory(prefix="a2-a3-q2-sample-") as raw:
            ledger = Path(raw) / "policy.jsonl"
            ledger.write_text(
                "\n".join(json.dumps(item) for item in rows) + "\n",
                encoding="utf-8",
            )
            accepted = SCAN.valid_policy_week_records(ledger)
        self.assertEqual(
            [item["selection_week_end"] for item in accepted],
            ["2026-08-07", "2026-08-14"],
        )

    def test_a3_markdown_discloses_prospective_policy_and_sector_rejection(self) -> None:
        result = self.markdown_result(
            selection_policy=A3_SELECTION_POLICY,
            selection_policy_hash=A3_SELECTION_POLICY_SHA256,
            overflow_reason="sector_not_confirmed",
        )
        markdown = SCAN.build_markdown(result)
        self.assertIn(
            f"> Selection policy：{A3_SELECTION_POLICY['policy_version']} · "
            f"sha256 `{A3_SELECTION_POLICY_SHA256}` · "
            "status `prospective candidate`。",
            markdown,
        )
        self.assertEqual(
            result["overflow_display"],
            [{"stock_id": "9941", "status_pill": "新訊號", "reason": "族群未確認"}],
        )
        self.assertIn("| 裕融 9941 | latent | 族群未確認 |", markdown)
        self.assertNotIn("| 9941 | 新訊號 | 席次讓位 |", markdown)

    def test_a2_markdown_and_lane_capacity_display_remain_legacy(self) -> None:
        result = self.markdown_result(
            selection_policy=SELECTION_POLICY,
            selection_policy_hash=SELECTION_POLICY_SHA256,
            overflow_reason="lane_capacity",
        )
        markdown = SCAN.build_markdown(result)
        self.assertNotIn("Selection policy：", markdown)
        self.assertEqual(
            result["overflow_display"],
            [{"stock_id": "9941", "status_pill": "新訊號", "reason": "席次讓位"}],
        )


if __name__ == "__main__":
    unittest.main()

class RepoRelativePathTest(unittest.TestCase):
    """artifact 裡的 path 欄位必須是 repo-relative。

    2026-08-21：舊版寫 `str(path.resolve())`，於是 ep46/biaotai-scan.json 這種
    tracked artifact 裡存著 `/Users/<人名>/app/test/...`，只在產生它的那台機器上有效——
    CI（Linux runner）與 VM 都讀不到，7 支測試一起 ENOENT，而且沒有任何 gate 發現。
    """

    def test_inside_podcast_root_becomes_relative(self):
        podcast_root = Path(SCAN.__file__).resolve().parent.parent
        target = podcast_root / "data" / "biaotai-selection-policy-a2-r1-2026-08-15.json"
        self.assertEqual(
            SCAN._repo_relative_path(target),
            "data/biaotai-selection-policy-a2-r1-2026-08-15.json",
        )

    def test_outside_podcast_root_falls_back_to_basename(self):
        self.assertEqual(
            SCAN._repo_relative_path(Path("/somewhere/else/policy.json")),
            "policy.json",
        )

    def test_never_emits_an_absolute_home_path(self):
        podcast_root = Path(SCAN.__file__).resolve().parent.parent
        for candidate in (podcast_root / "data" / "x.json", Path("/Users/someone/x.json")):
            emitted = SCAN._repo_relative_path(candidate)
            self.assertFalse(emitted.startswith("/"), emitted)
            self.assertNotIn("/Users/", emitted)
            self.assertNotIn("/home/", emitted)


class A3SelectedPrefixMaterializationTests(unittest.TestCase):
    def test_a3_uses_generic_owner_and_replays_immutable_first_pass(self) -> None:
        selection_slot_date = date(2026, 8, 21)
        market_as_of_date = date(2026, 8, 21)
        taxonomy_sha256 = "b" * 64
        sector_context_sha256 = "c" * 64
        ranked = {
            "q1": [{"stock_id": "9910"}],
            "q2": [],
            "q3": [],
            "q4": [],
        }
        rankings = {
            key: [row["stock_id"] for row in rows]
            for key, rows in ranked.items()
        }
        selection_snapshot_sha256 = SCAN.canonical_payload_sha256(
            SCAN.selection_snapshot_payload(
                selection_slot_date=selection_slot_date.isoformat(),
                market_as_of_date=market_as_of_date.isoformat(),
                selection_policy_sha256=A3_SELECTION_POLICY_SHA256,
                provisional_rankings=rankings,
                taxonomy_sha256=taxonomy_sha256,
                sector_context_sha256=sector_context_sha256,
            )
        )
        owner_override_exclusion = {
            "episode": "EP48",
            "owner_override_episode": "EP48",
            "owner_override_counts_toward_validation": False,
            "excluded": True,
        }
        first_pass_raw = b'{"contract":"a3-first-pass-fixture"}\n'
        first_pass_sha256 = hashlib.sha256(first_pass_raw).hexdigest()
        receipt = {
            "contract_version": "selected-prefix-preflight-v1",
            "gate": "PASS",
            "selection_slot_date": selection_slot_date.isoformat(),
            "market_as_of_date": market_as_of_date.isoformat(),
            "as_of_date": market_as_of_date.isoformat(),
            "end_date_exclusive": "2026-08-22",
            "scan_sha256": first_pass_sha256,
            "first_pass_snapshot_path": "selection-first-pass.json",
            "source_hashes": {
                "selection_policy": A3_SELECTION_POLICY_SHA256,
                "selection_snapshot": selection_snapshot_sha256,
                "sector_taxonomy": taxonomy_sha256,
                "sector_context": sector_context_sha256,
                "first_pass_scan": first_pass_sha256,
            },
            "quadrants": {
                "q1": {
                    "capacity": 2,
                    "resolved_prefix": [
                        {"stock_id": "9910", "status": "PASS"}
                    ],
                    "selected_stock_ids": ["9910"],
                },
                **{
                    key: {
                        "capacity": 2,
                        "resolved_prefix": [],
                        "selected_stock_ids": [],
                    }
                    for key in ("q2", "q3", "q4")
                },
            },
            "owner_override_exclusion": owner_override_exclusion,
        }

        with tempfile.TemporaryDirectory() as temporary:
            episode_root = Path(temporary)
            first_pass_path = episode_root / "selection-first-pass.json"
            receipt_path = episode_root / "selection-preflight.json"
            first_pass_path.write_bytes(first_pass_raw)
            receipt_path.write_text(json.dumps(receipt), encoding="utf-8")
            verifier_ok = mock.Mock(returncode=0, stdout="PASS", stderr="")
            with mock.patch.object(
                SCAN.subprocess, "run", return_value=verifier_ok
            ) as verifier:
                loaded, selected = SCAN.materialize_selected_prefix_receipt(
                    receipt_path,
                    ranked_rows=ranked,
                    selection_slot_date=selection_slot_date,
                    market_as_of_date=market_as_of_date,
                    selection_policy_sha256=A3_SELECTION_POLICY_SHA256,
                    selection_policy_version=SCAN.A3_SELECTION_POLICY_VERSION,
                    owner_override_exclusion=owner_override_exclusion,
                    taxonomy_sha256=taxonomy_sha256,
                    sector_context_sha256=sector_context_sha256,
                )

            self.assertNotIn("ep46_excluded_from_validation", loaded)
            self.assertEqual(
                [row["stock_id"] for row in selected["q1"]], ["9910"]
            )
            verifier.assert_called_once()
            command = verifier.call_args.args[0]
            self.assertEqual(command[0], "node")
            self.assertEqual(
                command[2:4], ["--scan", str(first_pass_path.resolve())]
            )
            self.assertEqual(command[4:6], ["--verify-receipt", str(receipt_path)])

            receipt["ep46_excluded_from_validation"] = True
            receipt_path.write_text(json.dumps(receipt), encoding="utf-8")
            with self.assertRaisesRegex(
                SCAN.DataAbort,
                "A3 selected-prefix receipt 不得夾帶 legacy EP46",
            ):
                SCAN.materialize_selected_prefix_receipt(
                    receipt_path,
                    ranked_rows=ranked,
                    selection_slot_date=selection_slot_date,
                    market_as_of_date=market_as_of_date,
                    selection_policy_sha256=A3_SELECTION_POLICY_SHA256,
                    selection_policy_version=SCAN.A3_SELECTION_POLICY_VERSION,
                    owner_override_exclusion=owner_override_exclusion,
                    taxonomy_sha256=taxonomy_sha256,
                    sector_context_sha256=sector_context_sha256,
                )
