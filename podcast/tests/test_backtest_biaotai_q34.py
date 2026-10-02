#!/usr/bin/env python3
"""Full-population Round 6 acceptance tests."""
from __future__ import annotations

import importlib.util
from pathlib import Path
import unittest


MODULE_PATH = Path(__file__).resolve().parents[1] / "tools" / "backtest_biaotai_q34.py"
FIXTURES_DIR = Path(__file__).resolve().parent / "fixtures"
SPEC = importlib.util.spec_from_file_location("backtest_biaotai_q34", MODULE_PATH)
assert SPEC and SPEC.loader
BACKTEST = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BACKTEST)


class Round6AcceptanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.report = BACKTEST.build_report()

    def test_direct_shares_population_and_dr_receipt(self) -> None:
        shares = self.report["shares"]
        self.assertEqual(shares["master_count"], 1_983)
        self.assertEqual(shares["direct_missing_population"], 0)
        self.assertEqual(shares["legacy_missing_population"], 1)
        self.assertEqual(shares["different_count"], 38)
        self.assertEqual(
            shares["kangshifu_dr"]["issued_common_shares"], 5_620_600_000
        )
        self.assertEqual(
            shares["kangshifu_dr"]["legacy_paidin_over_par"],
            183_302_691_400,
        )

    def test_historical_publications_are_immutable_while_pool_replay_changes(self) -> None:
        self.assertEqual(
            {
                episode: {
                    "q1": receipt["q1"],
                    "q2": receipt["q2"],
                }
                for episode, receipt in self.report["published_q12"].items()
            },
            {
                "EP40": {
                    "q1": [],
                    "q2": ["3231", "6669", "2317"],
                },
                "EP42": {
                    "q1": ["2881"],
                    "q2": ["2610", "2357", "2006"],
                },
            },
        )
        replay = self.report["round6_q1_pool_replay"]
        self.assertEqual(
            (
                replay["EP40"]["old_q1_count"],
                replay["EP40"]["round6_q1_count"],
                len(replay["EP40"]["q1_added"]),
                len(replay["EP40"]["q1_removed"]),
            ),
            (2, 10, 9, 1),
        )
        self.assertEqual(
            (
                replay["EP42"]["old_q1_count"],
                replay["EP42"]["round6_q1_count"],
                len(replay["EP42"]["q1_added"]),
                len(replay["EP42"]["q1_removed"]),
            ),
            (11, 15, 6, 2),
        )

    def test_scanner_rankings_are_not_publication_authority(self) -> None:
        scans = {
            episode: BACKTEST.historical_scan(episode)
            for episode in ("EP40", "EP42")
        }
        self.assertEqual(
            [row["stock_id"] for row in scans["EP40"]["main_ranking"]],
            ["1402", "2412"],
        )
        self.assertEqual(self.report["published_q12"]["EP40"]["q1"], [])
        self.assertEqual(
            [row["stock_id"] for row in scans["EP42"]["main_ranking"]],
            ["2881", "2006", "2845"],
        )
        self.assertEqual(
            self.report["published_q12"]["EP42"]["q1"],
            ["2881"],
        )

    def test_unpublished_current_episode_is_not_a_completed_public_sample(self) -> None:
        for fixture_name in (
            "biaotai-publication-unpublished-ep46.json",
            "biaotai-publication-unpublished.json",
        ):
            with self.subTest(fixture_name=fixture_name):
                receipt = BACKTEST.published_q12_receipt(
                    FIXTURES_DIR / fixture_name
                )
                self.assertEqual(receipt, {"q1": [], "q2": []})

    def test_only_scored_quadrant_card_calls_enter_formal_sample(self) -> None:
        receipt = BACKTEST.published_q12_receipt(
            FIXTURES_DIR / "biaotai-publication-formal.json"
        )
        self.assertEqual(receipt, {"q1": ["1111"], "q2": ["4444"]})

    def test_ep38_q1_uses_exact_legacy_card_and_transcript_evidence(self) -> None:
        receipt = BACKTEST.published_q12_receipt(
            BACKTEST.PODCAST_DIR / "ep38" / "published-calls.json"
        )
        self.assertEqual(receipt["q1"], ["2884", "2006", "2912"])
        self.assertEqual(
            BACKTEST.legacy_q12_published_ids("EP38", 1),
            ("2884", "2006", "2912"),
        )

    def test_three_week_q3_q4_pools_and_b_ranks(self) -> None:
        windows = self.report["q34_windows"]
        self.assertEqual(
            {
                label: (
                    row["q3_count"],
                    row["q4_count"],
                    row["q4_top2"],
                    row["huanan_q4_raw_rank"],
                )
                for label, row in windows.items()
            },
            {
                "EP40": (2, 38, ["3450", "2542"], 14),
                "EP42": (1, 8, ["2360", "3653"], None),
                "LIVE": (8, 6, ["5434", "4551"], 3),
            },
        )
        self.assertEqual(windows["LIVE"]["q4_public_ids"], ["5434", "4551"])
        self.assertEqual(windows["LIVE"]["q4_shadow_ids"], ["5434", "4551"])

    def test_nine_stock_ledger_is_unchanged_under_all_three_semantics(self) -> None:
        rows = self.report["nine_stock_ledger"]
        self.assertEqual(
            [row["stock_id"] for row in rows if row["expected"] == "IN"],
            ["2880", "2892", "2360", "3653"],
        )
        self.assertEqual(
            [row["stock_id"] for row in rows if row["expected"] == "OUT"],
            ["2337", "2344", "1303", "6488", "5483"],
        )
        for row in rows:
            expected = row["expected"] == "IN"
            self.assertEqual(set(row["semantics"].values()), {expected})

    def test_formal_call_cooldown_retains_rank_call_and_verdict(self) -> None:
        exclusions = self.report["q34_windows"]["LIVE"]["cooldown_exclusions"]
        self.assertEqual(len(exclusions), 1)
        row = exclusions[0]
        self.assertEqual(row["stock_id"], "2880")
        self.assertEqual(row["original_rank"], 3)
        self.assertEqual(row["public_eligibility"], "same_quadrant_cooldown")
        self.assertEqual(row["previous_published_call"]["call_id"], "EP40-2880")
        self.assertEqual(row["previous_published_call"]["verdict"], "失準")
        self.assertEqual(row["previous_published_call"]["complete_weeks_ago"], 2)

    def test_a_regression_would_put_huanan_back_at_live_rank_one(self) -> None:
        self.assertEqual(
            self.report["ranking_regression_witness"],
            {
                "round6_b_live_huanan_rank": 3,
                "legacy_a_live_top": "2880",
            },
        )


if __name__ == "__main__":
    unittest.main()
