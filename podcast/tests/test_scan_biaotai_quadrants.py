#!/usr/bin/env python3
"""Behavior tests for the Round 6 four-quadrant biaotai policy."""
from __future__ import annotations

import copy
from datetime import date
import importlib.util
from pathlib import Path
import unittest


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
                "published_count": 4,
                "tie_count": 1,
                "effective_denominator": 3,
                "hit_count": 1,
                "miss_count": 2,
            },
        )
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
        self.assertFalse(result["q2_scale_pass"])
        self.assertTrue(result["q1_scale_pass"])
        self.assertTrue(result["trigger"])

    def test_building_uses_q2_500_lots_even_if_display_would_choose_latent(self) -> None:
        below = evaluate_12(raw_return_pct=3.01)
        at_floor = evaluate_12(
            raw_return_pct=3.01,
            foreign_lots=500.0,
            trust_lots=500.0,
        )
        self.assertEqual(below["raw_price_stage"], "q2")
        self.assertFalse(below["trigger"])
        self.assertTrue(at_floor["trigger"])

    def test_q1_weak_ntd_backstop_is_real(self) -> None:
        result = evaluate_12(end_close=50.0)
        self.assertTrue(result["q1_share_floor_pass"])
        self.assertFalse(result["q1_weak_ntd_floor_pass"])
        self.assertFalse(result["trigger"])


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
        disclosure = {
            "requirement": "required",
            "historical_record": {
                "published_count": 4,
                "tie_count": 1,
                "effective_denominator": 3,
                "hit_count": 1,
                "miss_count": 2,
            },
            "selection_limit_evidence": {
                "selection_week_end": "2026-07-31",
                "selection_week_end_label": "2026-07-31(Fri)",
                "indistinguishable_at_selection": True,
                "contrasting_outcomes": [
                    {
                        "stock_id": "2360",
                        "name": "致茂",
                        "foreign_direction": "buy",
                        "investment_trust_direction": "sell",
                        "relative_outcome_direction": "down",
                        "excess_pp": -5.9,
                        "verdict": "中",
                    },
                    {
                        "stock_id": "3653",
                        "name": "健策",
                        "foreign_direction": "sell",
                        "investment_trust_direction": "buy",
                        "relative_outcome_direction": "up",
                        "excess_pp": 24.5,
                        "verdict": "失準",
                    },
                ],
            },
        }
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
