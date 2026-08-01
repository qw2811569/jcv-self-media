#!/usr/bin/env python3
"""Regression tests for scan_biaotai return-window corporate actions."""
from __future__ import annotations

from datetime import date
import importlib.util
from pathlib import Path
import unittest


MODULE_PATH = Path(__file__).resolve().parents[1] / "tools" / "scan_biaotai.py"
SPEC = importlib.util.spec_from_file_location("scan_biaotai", MODULE_PATH)
assert SPEC and SPEC.loader
SCAN = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SCAN)


class ReturnWindowTests(unittest.TestCase):
    def test_ma20_action_before_baseline_is_not_weekly_return_action(self) -> None:
        events = [
            {
                "date": "2026-07-20(Mon)",
                "cash_dividend": 1.5,
                "stock_dividend_ratio": 0.5,
            },
            {
                "date": "2026-07-28(Tue)",
                "cash_dividend": 2.0,
                "stock_dividend_ratio": 0.0,
            },
        ]
        selected = SCAN.return_window_events(
            events, date(2026, 7, 24), date(2026, 7, 29)
        )
        self.assertEqual([item["date"] for item in selected], ["2026-07-28(Tue)"])

    def test_single_cash_and_stock_event_matches_published_formula(self) -> None:
        actual = SCAN.adjusted_total_return_pct(
            100.0,
            90.0,
            [{
                "date": "2026-07-28(Tue)",
                "cash_dividend": 2.0,
                "stock_dividend_ratio": 0.1,
            }],
        )
        expected = ((90.0 * 1.1 + 2.0) / 100.0 - 1.0) * 100.0
        self.assertAlmostEqual(actual, expected, places=12)

    def test_multiple_events_multiply_shares_and_cashflows_in_date_order(self) -> None:
        actual = SCAN.adjusted_total_return_pct(
            100.0,
            80.0,
            [
                {
                    "date": "2026-07-27(Mon)",
                    "cash_dividend": 2.0,
                    "stock_dividend_ratio": 0.1,
                },
                {
                    "date": "2026-07-29(Wed)",
                    "cash_dividend": 1.0,
                    "stock_dividend_ratio": 0.2,
                },
            ],
        )
        # Event 1: shares 1 -> 1.1, cash +2.
        # Event 2: shares 1.1 -> 1.32, cash +(1.1 * 1).
        expected = ((80.0 * 1.32 + 3.1) / 100.0 - 1.0) * 100.0
        self.assertAlmostEqual(actual, expected, places=12)

    def test_subscription_cash_outflow_and_new_shares_are_both_counted(self) -> None:
        actual = SCAN.adjusted_total_return_pct(
            100.0,
            95.0,
            [{
                "date": "2026-07-29(Wed)",
                "subscription_ratio": 0.1,
                "subscription_price": 50.0,
            }],
        )
        expected = ((95.0 * 1.1 - 5.0) / 100.0 - 1.0) * 100.0
        self.assertAlmostEqual(actual, expected, places=12)


if __name__ == "__main__":
    unittest.main()
