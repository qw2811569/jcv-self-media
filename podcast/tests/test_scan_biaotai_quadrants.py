#!/usr/bin/env python3
"""Behavior tests for the four-quadrant biaotai rules."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path
import unittest


MODULE_PATH = Path(__file__).resolve().parents[1] / "tools" / "scan_biaotai.py"
SPEC = importlib.util.spec_from_file_location("scan_biaotai", MODULE_PATH)
assert SPEC and SPEC.loader
SCAN = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SCAN)


def evidence_row(
    stock_id: str,
    *,
    foreign_lots: float,
    trust_lots: float,
    recent2_foreign_lots: float,
    recent2_trust_lots: float,
    avg_daily_volume_lots: float,
    raw_return_pct: float,
    excess_pct_points: float,
    industry_code: str,
) -> dict:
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
            "avg_daily_volume_lots": avg_daily_volume_lots,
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


class QuadrantEvaluationTests(unittest.TestCase):
    def test_flow_out_selects_persistent_dual_selling_near_the_market(self) -> None:
        result = SCAN.evaluate_quadrants_3_4(
            foreign_lots=-1_200.0,
            trust_lots=-800.0,
            recent2_foreign_lots=-300.0,
            recent2_trust_lots=-200.0,
            avg_daily_volume_lots=4_000.0,
            raw_return_pct=-2.0,
            excess_pct_points=-4.5,
            liquidity_pass=True,
            price_floor_pass=True,
            corporate_action_verified=True,
        )

        self.assertTrue(result["flow_out"]["trigger"])
        self.assertEqual(result["bucket"], "flow_out")
        self.assertAlmostEqual(result["ranking_score"], 0.2)

    def test_flow_out_blocks_a_stock_more_than_five_points_from_market(self) -> None:
        result = SCAN.evaluate_quadrants_3_4(
            foreign_lots=-1_200.0,
            trust_lots=-800.0,
            recent2_foreign_lots=-300.0,
            recent2_trust_lots=-200.0,
            avg_daily_volume_lots=4_000.0,
            raw_return_pct=-2.0,
            excess_pct_points=-5.01,
            liquidity_pass=True,
            price_floor_pass=True,
            corporate_action_verified=True,
        )

        self.assertFalse(result["flow_out"]["near_market_before_drop"])
        self.assertFalse(result["flow_out"]["trigger"])
        self.assertIsNone(result["bucket"])

    def test_divergence_selects_persistent_opposite_flows_with_a_stuck_price(self) -> None:
        result = SCAN.evaluate_quadrants_3_4(
            foreign_lots=5_000.0,
            trust_lots=-2_000.0,
            recent2_foreign_lots=1_200.0,
            recent2_trust_lots=-700.0,
            avg_daily_volume_lots=10_000.0,
            raw_return_pct=2.5,
            excess_pct_points=8.0,
            liquidity_pass=True,
            price_floor_pass=True,
            corporate_action_verified=True,
        )

        self.assertTrue(result["divergence"]["trigger"])
        self.assertEqual(result["bucket"], "divergence")
        self.assertAlmostEqual(result["ranking_score"], 0.2)

    def test_divergence_blocks_a_stock_outside_the_three_percent_stalemate(self) -> None:
        result = SCAN.evaluate_quadrants_3_4(
            foreign_lots=5_000.0,
            trust_lots=-2_000.0,
            recent2_foreign_lots=1_200.0,
            recent2_trust_lots=-700.0,
            avg_daily_volume_lots=10_000.0,
            raw_return_pct=3.01,
            excess_pct_points=0.0,
            liquidity_pass=True,
            price_floor_pass=True,
            corporate_action_verified=True,
        )

        self.assertFalse(result["divergence"]["price_stuck_within_3pct"])
        self.assertFalse(result["divergence"]["trigger"])
        self.assertIsNone(result["bucket"])


class QuadrantRankingTests(unittest.TestCase):
    def test_each_new_lane_keeps_two_and_sends_the_rest_to_overflow(self) -> None:
        rows = [
            evidence_row(
                "3001", foreign_lots=-3_000, trust_lots=-2_000,
                recent2_foreign_lots=-500, recent2_trust_lots=-400,
                avg_daily_volume_lots=2_000, raw_return_pct=-1,
                excess_pct_points=-1, industry_code="A",
            ),
            evidence_row(
                "3002", foreign_lots=-2_000, trust_lots=-1_500,
                recent2_foreign_lots=-400, recent2_trust_lots=-300,
                avg_daily_volume_lots=3_000, raw_return_pct=-1,
                excess_pct_points=-1, industry_code="B",
            ),
            evidence_row(
                "3003", foreign_lots=-1_000, trust_lots=-800,
                recent2_foreign_lots=-300, recent2_trust_lots=-200,
                avg_daily_volume_lots=4_000, raw_return_pct=-1,
                excess_pct_points=-1, industry_code="C",
            ),
            evidence_row(
                "4001", foreign_lots=5_000, trust_lots=-2_000,
                recent2_foreign_lots=1_000, recent2_trust_lots=-500,
                avg_daily_volume_lots=2_000, raw_return_pct=1,
                excess_pct_points=0, industry_code="D",
            ),
            evidence_row(
                "4002", foreign_lots=-4_000, trust_lots=1_500,
                recent2_foreign_lots=-900, recent2_trust_lots=400,
                avg_daily_volume_lots=3_000, raw_return_pct=-1,
                excess_pct_points=0, industry_code="E",
            ),
            evidence_row(
                "4003", foreign_lots=3_000, trust_lots=-1_200,
                recent2_foreign_lots=800, recent2_trust_lots=-300,
                avg_daily_volume_lots=4_000, raw_return_pct=1,
                excess_pct_points=0, industry_code="F",
            ),
        ]

        selected, overflow, counts = SCAN.select_quadrants_3_4(rows)

        self.assertEqual(
            [row["stock_id"] for row in selected["flow_out"]], ["3001", "3002"]
        )
        self.assertEqual(
            [row["stock_id"] for row in selected["divergence"]], ["4001", "4002"]
        )
        self.assertEqual(counts, {"flow_out": 3, "divergence": 3})
        self.assertEqual(
            [(row["stock_id"], row["overflow_reason"]) for row in overflow],
            [("3003", "lane_capacity"), ("4003", "lane_capacity")],
        )


class HistoricalQuadrantInvarianceTests(unittest.TestCase):
    def test_published_quadrants_one_and_two_rerun_identically(self) -> None:
        podcast_dir = Path(__file__).resolve().parents[1]
        for episode in (40, 42):
            with self.subTest(episode=episode):
                scan = json.loads(
                    (podcast_dir / f"ep{episode}" / "biaotai-scan.json").read_text(
                        encoding="utf-8"
                    )
                )
                selected, _, _ = SCAN.select_quadrants_1_2(scan["evidence"])

                self.assertEqual(selected["latent"], scan["main_ranking"])
                self.assertEqual(selected["expressed"], scan["expressed_ranking"])
                self.assertEqual(
                    [row["stock_id"] for row in selected["latent"]],
                    [row["stock_id"] for row in scan["main_ranking"]],
                )
                self.assertEqual(
                    [row["stock_id"] for row in selected["expressed"]],
                    [row["stock_id"] for row in scan["expressed_ranking"]],
                )


if __name__ == "__main__":
    unittest.main()
