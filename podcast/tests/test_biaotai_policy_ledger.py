#!/usr/bin/env python3
"""Append-only and week-void behavior for the Round 6 policy ledger."""
from __future__ import annotations

import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest


REPO_ROOT = Path(__file__).resolve().parents[2]
SCANNER_PATH = REPO_ROOT / "podcast/tools/scan_biaotai.py"
POLICY_PATH = REPO_ROOT / "podcast/data/biaotai-policy-q34-r6-2026-08-09.json"
SPEC = importlib.util.spec_from_file_location("scan_biaotai_policy_ledger", SCANNER_PATH)
assert SPEC and SPEC.loader
SCAN = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SCAN)
POLICY, POLICY_SHA256 = SCAN.load_policy(POLICY_PATH)
TRACKED_LEDGER_PATH = REPO_ROOT / "podcast/tools/biaotai-policy-ledger.jsonl"


def record() -> dict:
    return {
        "schema_version": 1,
        "selection_week_start": "2026-08-03",
        "selection_week_start_label": "2026-08-03(Mon)",
        "selection_week_end": "2026-08-07",
        "selection_week_end_label": "2026-08-07(Fri)",
        "price_start": "2026-07-31",
        "price_start_label": "2026-07-31(Fri)",
        "episode": 44,
        "policy_version": POLICY["policy_version"],
        "policy_sha256": POLICY_SHA256,
        "policy": POLICY,
        "input_hashes": {"fixture": "a" * 64},
        "raw_pool": {
            "q1": ["2603", "2610"],
            "q2": [],
            "q3": ["9938"],
            "q4": ["5434", "4551", "2880"],
        },
        "dedup_after_pool": {
            "q1": ["2603", "2610"],
            "q2": [],
            "q3": ["9938"],
            "q4": ["5434", "4551"],
        },
        "same_quadrant_cooldown": [{"stock_id": "2880", "quadrant": 4}],
        "shadow_ranks": {
            "q4": [
                {"rank": 1, "stock_id": "5434"},
                {"rank": 2, "stock_id": "4551"},
            ]
        },
        "public_ranks": {"q3": ["9938"], "q4": ["5434", "4551"]},
        "data_gate": "PASS",
    }


class PolicyLedgerTests(unittest.TestCase):
    def test_tracked_host_patch_stays_immutable_after_disclosure_correction(self) -> None:
        rows = SCAN.load_policy_week_records(TRACKED_LEDGER_PATH)
        self.assertEqual([row["revision"] for row in rows], [1, 2, 3])
        original = rows[0]
        self.assertTrue(original["valid_for_review"])
        self.assertEqual(original["public_ranks"]["q4"], [])
        self.assertEqual(
            [entry["stock_id"] for entry in original["shadow_ranks"]["q4"]],
            ["5434", "4551"],
        )
        # EP44 發布後才補齊 EP38／EP42 verdict grounding；只更新下一集使用的
        # policy，不得回寫 EP44 append-only ledger 冒充當時已知。歷史 revision 3
        # 因此刻意保留舊 policy hash，且兩版除了 disclosure payload 必須完全相同。
        matching_current_policy = [
            row for row in rows
            if row.get("selection_week_end") == "2026-08-07"
            and row.get("policy_sha256") == POLICY_SHA256
        ]
        self.assertEqual(matching_current_policy, [])
        row = rows[-1]
        self.assertNotEqual(row["policy_sha256"], POLICY_SHA256)
        historical_policy = copy.deepcopy(row["policy"])
        current_policy = copy.deepcopy(POLICY)
        historical_disclosure = historical_policy.pop("q4_disclosure_payload")
        current_disclosure = current_policy.pop("q4_disclosure_payload")
        self.assertEqual(historical_policy, current_policy)
        self.assertEqual(
            historical_disclosure["historical_record"],
            {
                "published_count": 6,
                "opened_count": 2,
                "pending_count": 4,
                "tie_count": 0,
                "effective_denominator": 2,
                "hit_count": 0,
                "miss_count": 2,
            },
        )
        self.assertEqual(
            current_disclosure["historical_record"],
            {
                "published_count": 6,
                "opened_count": 6,
                "pending_count": 0,
                "tie_count": 0,
                "effective_denominator": 6,
                "hit_count": 3,
                "miss_count": 3,
            },
        )
        self.assertEqual(
            (
                row["selection_week_start_label"],
                row["selection_week_end_label"],
                row["price_start_label"],
            ),
            (
                "2026-08-03(Mon)",
                "2026-08-07(Fri)",
                "2026-07-31(Fri)",
            ),
        )
        self.assertFalse(row["valid_for_review"])
        self.assertEqual(
            row["invalid_reason"],
            "input_or_rank_changed_after_preregistration; week_void",
        )
        self.assertEqual(row["supersedes_run_id"], rows[-2]["run_id"])
        self.assertEqual(row["data_gate"], "PASS")
        self.assertEqual(len(row["input_hashes"]), 97)
        self.assertEqual(
            row["input_hashes"]["official:twse_ind.json"],
            "6bdb06bd8dcc672fcf7036277993f533ae6c6ec4bf7aad07b0e22a6265e282af",
        )
        self.assertEqual(
            row["input_hashes"]["official:tpex_ind.json"],
            "eb4f639a0ffccd0d14133c3ced892be981ed03a6e43bd58e0a81721e643b08a2",
        )
        self.assertEqual(
            {key: len(value) for key, value in row["raw_pool"].items()},
            {"q1": 2, "q2": 8, "q3": 8, "q4": 6},
        )
        self.assertEqual(
            row["raw_pool"]["q4"],
            ["5434", "4551", "2880", "4919", "2855", "2912"],
        )
        self.assertEqual(
            row["dedup_after_pool"]["q4"],
            ["5434", "4551", "4919", "2855", "2912"],
        )
        self.assertEqual(
            [entry["stock_id"] for entry in row["shadow_ranks"]["q4"]],
            ["5434", "4551"],
        )
        self.assertEqual(row["public_ranks"]["q4"], ["5434", "4551"])
        self.assertEqual(
            SCAN.valid_policy_week_records(TRACKED_LEDGER_PATH, POLICY_SHA256),
            [],
        )

    def test_exact_rerun_is_idempotent_and_changed_rerun_voids_week(self) -> None:
        with tempfile.TemporaryDirectory(prefix="biaotai-policy-ledger-") as raw:
            path = Path(raw) / "ledger.jsonl"
            first = record()
            self.assertEqual(
                SCAN.append_policy_week_record(path, first), "appended_valid"
            )
            first_bytes = path.read_bytes()
            self.assertEqual(
                SCAN.append_policy_week_record(path, copy.deepcopy(first)),
                "already_recorded",
            )
            self.assertEqual(path.read_bytes(), first_bytes)
            self.assertEqual(len(SCAN.valid_policy_week_records(path)), 1)

            changed = copy.deepcopy(first)
            changed["policy_sha256"] = "b" * 64
            changed["policy"] = {**POLICY, "q4_public_capacity": 1}
            self.assertEqual(
                SCAN.append_policy_week_record(path, changed),
                "appended_week_void",
            )
            rows = [json.loads(line) for line in path.read_text().splitlines()]
            self.assertEqual([row["revision"] for row in rows], [1, 2])
            self.assertTrue(rows[0]["valid_for_review"])
            self.assertFalse(rows[1]["valid_for_review"])
            self.assertEqual(
                rows[1]["invalid_reason"],
                "input_or_rank_changed_after_preregistration; week_void",
            )
            self.assertEqual(rows[1]["supersedes_run_id"], rows[0]["run_id"])
            self.assertEqual(SCAN.valid_policy_week_records(path), [])

    def test_abort_week_and_bad_date_label_do_not_append(self) -> None:
        with tempfile.TemporaryDirectory(prefix="biaotai-policy-ledger-") as raw:
            path = Path(raw) / "ledger.jsonl"
            aborted = record()
            aborted["data_gate"] = "ABORT"
            with self.assertRaisesRegex(SCAN.DataAbort, "不得 append"):
                SCAN.append_policy_week_record(path, aborted)
            self.assertFalse(path.exists())

            mislabeled = record()
            mislabeled["selection_week_end_label"] = "2026-08-07(Thu)"
            with self.assertRaisesRegex(SCAN.DataAbort, r"2026-08-07\(Fri\)"):
                SCAN.append_policy_week_record(path, mislabeled)
            self.assertFalse(path.exists())


if __name__ == "__main__":
    unittest.main()
