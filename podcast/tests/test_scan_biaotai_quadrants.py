#!/usr/bin/env python3
"""Behavior tests for the Round 6 four-quadrant biaotai policy."""
from __future__ import annotations

import copy
from datetime import date, datetime
import importlib.util
import json
from pathlib import Path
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
                "published_count": 10,
                "opened_count": 8,
                "pending_count": 2,
                "tie_count": 0,
                "effective_denominator": 8,
                "hit_count": 5,
                "miss_count": 3,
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
    return {
        "stock_id": stock_id,
        "name": f"fixture-{stock_id}",
        "market": "上市",
        "industry_code": industry_code,
        "industry": f"industry-{industry_code}",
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
            "excess_pct_points": 5.0,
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
        with self.assertRaisesRegex(SCAN.DataAbort, "尚未到安全盤後時間"):
            SCAN.fetch_price_history(
                mock.Mock(sources={}),
                date(2026, 8, 14),
                required_dates=[],
                minimum_sessions=1,
                now_taipei=datetime(2026, 8, 14, 19),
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
                "input_hashes": hashes,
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
                SCAN.append_policy_week_record(policy_ledger, record),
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

