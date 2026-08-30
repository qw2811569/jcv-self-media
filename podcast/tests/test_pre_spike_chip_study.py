#!/usr/bin/env python3
"""Regression tests for the pre-spike chip study's fail-closed boundaries."""
from __future__ import annotations

import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import unittest


PODCAST_ROOT = Path(__file__).resolve().parents[1]
MODULE_PATH = PODCAST_ROOT / "tools" / "analyze-pre-spike-chips.py"
RESULT_PATH = (
    PODCAST_ROOT
    / "data"
    / "strategy-evaluation"
    / "pre-spike-chip-study-2026-08-30.json"
)
REPORT_PATH = PODCAST_ROOT / "ep50" / "pre-spike-chip-study-2026-08-30.md"
SPEC = importlib.util.spec_from_file_location("analyze_pre_spike_chips", MODULE_PATH)
assert SPEC and SPEC.loader
STUDY = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = STUDY
SPEC.loader.exec_module(STUDY)


class PreSpikeChipStudyTests(unittest.TestCase):
    def test_price_lanes_are_exhaustive_at_boundaries(self) -> None:
        self.assertEqual(STUDY.price_bucket(-3.000001), "-10_to_-3")
        self.assertEqual(STUDY.price_bucket(-3), "-3_to_3")
        self.assertEqual(STUDY.price_bucket(3), "-3_to_3")
        self.assertEqual(STUDY.price_bucket(3.000001), "3_to_10")

    def test_owner_outcome_grades_keep_five_to_ten_as_draw(self) -> None:
        self.assertEqual(STUDY.outcome_grade(4.999999), "miss")
        self.assertEqual(STUDY.outcome_grade(5), "draw")
        self.assertEqual(STUDY.outcome_grade(9.999999), "draw")
        self.assertEqual(STUDY.outcome_grade(10), "draw")
        self.assertEqual(STUDY.outcome_grade(10.000001), "hit")
        self.assertEqual(STUDY.outcome_grade(20), "big_hit")

    def test_cached_finmind_payload_uses_same_schema_checks_as_live(self) -> None:
        valid = {
            "status": 200,
            "data": [{"date": "2026-08-28", "stock_id": "2330"}],
        }
        self.assertIs(
            STUDY.validate_finmind_payload(valid, "TaiwanStockPriceAdj", "2330"),
            valid,
        )
        invalid_payloads = (
            {"status": 500, "data": []},
            {"status": 200, "data": {}},
            {"status": 200, "data": [{"date": "2026-08-28", "stock_id": "2317"}]},
            {"status": 200, "data": [{"date": "2025-08-28", "stock_id": "2330"}]},
        )
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                with self.assertRaises(STUDY.StudyError):
                    STUDY.validate_finmind_payload(
                        payload, "TaiwanStockPriceAdj", "2330"
                    )

    def test_tdcc_weekly_point_must_equal_feature_week_end(self) -> None:
        rows = [
            {
                "date": "2026-08-14",
                "HoldingSharesLevel": "more than 1,000,001",
                "percent": 40.0,
                "unit": 4_000_000,
            },
            {
                "date": "2026-08-21",
                "HoldingSharesLevel": "more than 1,000,001",
                "percent": 41.0,
                "unit": 4_100_000,
            },
        ]
        exact = STUDY.derive_large_holder(rows, "2026-08-21")
        self.assertEqual(exact["status"], "available")
        self.assertEqual(exact["delta_pp"], 1.0)
        stale = STUDY.derive_large_holder(rows, "2026-08-28")
        self.assertEqual(stale["status"], "unavailable")
        self.assertEqual(stale["reason"], "stale_latest_point")

    def test_checked_in_result_is_api_complete_and_runner_bound(self) -> None:
        result = json.loads(RESULT_PATH.read_text())
        runner_hash = hashlib.sha256(MODULE_PATH.read_bytes()).hexdigest()
        self.assertEqual(result["runner"]["sha256"], runner_hash)
        self.assertEqual(result["finmind_supplement"]["status"], "complete")
        self.assertEqual(
            result["large_holder_out_of_card_holdout"]["status"], "complete"
        )
        self.assertEqual(result["full_market"]["pooled"]["observation_n"], 3_138)
        self.assertEqual(result["full_market"]["pooled"]["hit_gt_10_n"], 498)
        self.assertEqual(
            result["large_holder_out_of_card_holdout"]["paired_result"]["paired_n"],
            82,
        )
        self.assertEqual(
            result["taxonomy_sensitive_market"]["excluded_weeks"],
            ["ep40_to_ep42"],
        )
        self.assertEqual(
            result["taxonomy_sensitive_market"]["pooled"]["observation_n"],
            2_520,
        )
        self.assertAlmostEqual(
            result["q1_role_analysis"]["q1_core_same_taxonomy_sensitivity"]
            ["one_sided_p_sim_le_actual"]["population_stddev_pct"],
            0.1516,
            places=4,
        )
        self.assertIn(
            "q1_core_plus_daily_same_taxonomy_sensitivity",
            result["q1_role_analysis"],
        )

    def test_out_of_card_holdout_is_stock_disjoint_on_both_sides(self) -> None:
        result = json.loads(RESULT_PATH.read_text())
        leader_ids = {row["stock_id"] for row in result["leader_observations"]}
        for pair in result["large_holder_out_of_card_holdout"]["pairs"]:
            with self.subTest(pair=pair):
                self.assertNotIn(pair["case_key"].split(":", 1)[1], leader_ids)
                self.assertNotIn(pair["control_key"].split(":", 1)[1], leader_ids)
        for pair in result["matched_controls"]["pairs"]:
            with self.subTest(leaderboard_pair=pair):
                self.assertNotIn(pair["control_key"].split(":", 1)[1], leader_ids)

    def test_report_keeps_method_boundaries_visible(self) -> None:
        report = REPORT_PATH.read_text()
        self.assertIn("不能冒充 exact A3 replay", report)
        self.assertIn("五週資料也沒有證明 8% 是特殊門檻", report)
        self.assertIn("| 補充特徵中位數 | 排行榜案例 | 同週對照 |", report)
        self.assertIn("Friday close 到下一週 Friday close", report)
        self.assertIn("結果對產業配對敏感，不能排除產業組成混淆", report)
        self.assertIn(
            "波動單尾 p=0.007，但同一批跌逾 5% 的單尾 p=0.392",
            report,
        )
        self.assertIn("FinMind current-view 層涵蓋", report)
        self.assertNotIn("籌碼條件抓到了風險", report)

    def test_api_receipts_expose_cache_or_live_provenance(self) -> None:
        result = json.loads(RESULT_PATH.read_text())
        for layer_name in (
            "finmind_supplement",
            "large_holder_out_of_card_holdout",
        ):
            layer = result[layer_name]
            self.assertEqual(
                layer["cache_hit_n"] + layer["live_fetch_n"],
                layer["dataset_stock_n"],
            )
            for receipt in layer["source_receipts"].values():
                self.assertIn("snapshot_file_mtime_utc", receipt)


if __name__ == "__main__":
    unittest.main()
