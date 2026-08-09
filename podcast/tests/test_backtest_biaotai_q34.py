#!/usr/bin/env python3
"""Historical acceptance tests for the quadrant ③/④ backtest runner."""
from __future__ import annotations

import importlib.util
from pathlib import Path
import unittest


MODULE_PATH = Path(__file__).resolve().parents[1] / "tools" / "backtest_biaotai_q34.py"
SPEC = importlib.util.spec_from_file_location("backtest_biaotai_q34", MODULE_PATH)
assert SPEC and SPEC.loader
BACKTEST = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BACKTEST)


class HistoricalBacktestTests(unittest.TestCase):
    def test_ep42_and_ep44_reselect_and_score_mechanically(self) -> None:
        report = BACKTEST.build_report()

        self.assertEqual(
            report["windows"]["EP42"]["selected_ids"],
            {
                "flow_out": ["9904", "1504"],
                "divergence": ["2542", "2880"],
            },
        )
        self.assertEqual(
            report["windows"]["EP44"]["selected_ids"],
            {"flow_out": [], "divergence": ["2360", "3653"]},
        )
        self.assertTrue(report["quadrants_1_2_unchanged"])
        for window in report["windows"].values():
            for comparison in window["quadrants_1_2_comparison"].values():
                self.assertTrue(comparison["full_rows_unchanged"])

        miss_audit = {
            row["stock_id"]: (row["selected"], row["blocked_by"])
            for row in report["legacy_miss_audit"]
        }
        self.assertEqual(miss_audit["2880"], (True, []))
        self.assertEqual(miss_audit["2892"], (False, ["lane_capacity"]))
        self.assertEqual(
            miss_audit["2337"],
            (False, ["recent2_dual_sell", "near_market_before_drop"]),
        )
        self.assertEqual(
            miss_audit["2344"],
            (False, ["recent2_dual_sell", "near_market_before_drop"]),
        )
        self.assertEqual(
            miss_audit["1303"],
            (False, ["recent2_preserves_sides", "price_stuck_within_3pct"]),
        )

        self.assertIsNone(report["hit_rates_pct"]["flow_out"])
        self.assertEqual(report["hit_rates_pct"]["divergence"], 33.3)
        self.assertEqual(report["hit_rates_pct"]["combined"], 33.3)


if __name__ == "__main__":
    unittest.main()
