#!/usr/bin/env python3
"""Append-only and week-void behavior for the Round 6 policy ledger."""
from __future__ import annotations

import copy
import hashlib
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
SELECTION_POLICY_PATH = (
    REPO_ROOT
    / "podcast/data/biaotai-selection-policy-a2-r1-2026-08-15.json"
)
SELECTION_POLICY, SELECTION_POLICY_SHA256 = SCAN.load_selection_policy(
    SELECTION_POLICY_PATH
)
TRACKED_LEDGER_PATH = REPO_ROOT / "podcast/tools/biaotai-policy-ledger.jsonl"
# Q2 provenance v2：append 前要以 podcast root 重驗 baseline。這些測試的週沒有任何
# 已公開集，所以給一個空 podcast root，重算結果就是空 baseline。
EMPTY_PODCAST_ROOT = Path(tempfile.mkdtemp(prefix="empty-podcast-root-")) / "podcast"
EMPTY_PODCAST_ROOT.mkdir()


def append_record(path: Path, record: dict) -> str:
    return SCAN.append_policy_week_record(path, record, podcast_dir=EMPTY_PODCAST_ROOT)


def record() -> dict:
    selection_week_end = SCAN.date.fromisoformat("2026-08-07")
    episode_contract = {
        "slot_type": "fri",
        "snapshot_sha256": "d" * 64,
    }
    market_calendar = {"snapshot_sha256": "e" * 64}
    owner_override_exclusion = {
        "episode": "EP48",
        "owner_override_episode": "EP46",
        "owner_override_counts_toward_validation": False,
        "excluded": False,
    }
    issuance_contract = SCAN.selection_experiment_issuance_contract(
        episode=48,
        selection_slot_date=selection_week_end,
        market_as_of_date=selection_week_end,
        episode_contract_snapshot_sha256=episode_contract["snapshot_sha256"],
        market_calendar_snapshot_sha256=market_calendar["snapshot_sha256"],
        owner_override_exclusion=owner_override_exclusion,
    )
    live_ranked = ["2603", "2610"]
    shadow_ranked = ["2610", "2603"]
    experiment_snapshot = SCAN.selection_experiment_snapshot_sha256(
        selection_slot_date=selection_week_end,
        market_as_of_date=selection_week_end,
        selection_policy_sha256=SELECTION_POLICY_SHA256,
        episode_contract_snapshot_sha256=episode_contract["snapshot_sha256"],
        market_calendar_snapshot_sha256=market_calendar["snapshot_sha256"],
        owner_override_exclusion=owner_override_exclusion,
        live_ranked_stock_ids=live_ranked,
        shadow_ranked_stock_ids=shadow_ranked,
        issuance_contract=issuance_contract,
    )
    proof = "c" * 64
    def roster(ranked: list[str]) -> dict:
        return {
            "ranked_stock_ids": ranked,
            "actual_selected_stock_ids": ranked[:2],
            "source_proof_sha256": proof,
            "resolution": {
                "capacity": 2,
                "gate": "PASS",
                "resolved_prefix": [
                    {"stock_id": stock_id, "status": "PASS"}
                    for stock_id in ranked[:2]
                ],
                "selected_stock_ids": ranked[:2],
            },
        }
    return {
        "schema_version": 1,
        "selection_week_start": "2026-08-03",
        "selection_week_start_label": "2026-08-03(Mon)",
        "selection_week_end": "2026-08-07",
        "selection_week_end_label": "2026-08-07(Fri)",
        "market_as_of_date": "2026-08-07",
        "price_start": "2026-07-31",
        "price_start_label": "2026-07-31(Fri)",
        "episode": 48,
        "rule_version": SCAN.RULE_VERSION,
        "q2_entry_policy": SCAN.Q2_ENTRY_POLICY,
        "q2_entry_baseline": {
            "publication_provenance_contract": SCAN.Q2_PUBLICATION_PROVENANCE_CONTRACT,
            "source_episode": None,
            "source_selection_week_end": None,
            "source_selection_week_end_label": None,
            "source_published_calls_path": None,
            "source_published_calls_sha256": None,
            "source_scan_path": None,
            "source_scan_sha256": None,
            "source_publication_evidence": None,
            "source_published_at": None,
            "source_owner_confirmation_recorded_at": None,
            "source_publication_proof_refs": [],
            "public_q2_stock_ids": [],
        },
        "q2_entry_review_eligible": True,
        "policy_version": POLICY["policy_version"],
        "policy_sha256": POLICY_SHA256,
        "policy": POLICY,
        "selection_policy_version": SELECTION_POLICY["policy_version"],
        "selection_policy_sha256": SELECTION_POLICY_SHA256,
        "selection_policy": SELECTION_POLICY,
        "episode_contract": episode_contract,
        "market_calendar": market_calendar,
        "owner_override_exclusion": owner_override_exclusion,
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
        "selection_finalization_identity": {
            "contract_version": "selected-prefix-finalization-identity-v1",
            "selection_snapshot_sha256": "f" * 64,
            "preflight_contract_version": "selected-prefix-preflight-v1",
            "preflight_gate": "PASS",
            "selected_stock_ids": {
                "q1": ["2603", "2610"],
                "q2": [],
                "q3": ["9938"],
                "q4": ["5434", "4551"],
            },
        },
        "selection_experiment": {
            "contract_version": SCAN.SELECTION_EXPERIMENT_CONTRACT_VERSION,
            "experiment_id": SCAN.SELECTION_EXPERIMENT_ID,
            "phase": "FROZEN",
            "required_for_paired_evaluation": True,
            "experiment_snapshot_sha256": experiment_snapshot,
            "issuance_contract": issuance_contract,
            "issuance_contract_sha256": SCAN.canonical_payload_sha256(
                issuance_contract
            ),
            "gate_a2": "PASS",
            "gate_a1": "PASS",
            "paired_admissible": True,
            "paired_inadmissible_reason": None,
            "union_ranked_stock_ids": live_ranked,
            "union_resolved_stock_ids": live_ranked,
            "shared_source_proof_sha256": proof,
            "rosters": {
                "a2_live": roster(live_ranked),
                "a1_shadow": roster(shadow_ranked),
            },
        },
        "data_gate": "PASS",
    }


class PolicyLedgerTests(unittest.TestCase):
    def test_tracked_host_patch_and_ep46_prereg_stay_append_only_after_owner_override(self) -> None:
        rows = SCAN.load_policy_week_records(TRACKED_LEDGER_PATH)
        ep44_rows = [row for row in rows if row.get("episode") == 44]
        ep46_rows = [row for row in rows if row.get("episode") == 46]
        self.assertEqual([row["revision"] for row in ep44_rows], [1, 2, 3])
        self.assertEqual([row["revision"] for row in ep46_rows], [1, 2, 3])
        original = ep44_rows[0]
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
        row = ep44_rows[-1]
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
        self.assertEqual(row["supersedes_run_id"], ep44_rows[-2]["run_id"])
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

        # EP46 的 selection preregistration 在本集 freeze 前已落帳（當時 disclosure=8）。
        # 後來主持人在看到結果後採用 Q2 新進 >20% owner override；舊 rev1 不得回寫，
        # 新規格只能 append rev2 並把本週標成 week_void／不納入 prospective review；
        # 後續 A2 pre-publication override 同樣只能 append rev3，不能回寫 rev2。
        ep46 = ep46_rows[0]
        self.assertTrue(ep46["valid_for_review"])
        self.assertNotEqual(ep46["policy_sha256"], POLICY_SHA256)
        self.assertEqual(
            ep46["policy"]["q4_disclosure_payload"]["historical_record"],
            {
                "published_count": 8,
                "opened_count": 8,
                "pending_count": 0,
                "tie_count": 0,
                "effective_denominator": 8,
                "hit_count": 5,
                "miss_count": 3,
            },
        )
        self.assertEqual(ep46["public_ranks"]["q3"], ["8299", "2458"])
        self.assertEqual(ep46["public_ranks"]["q4"], ["3583", "6515"])
        self.assertEqual(ep46["supersedes_run_id"], None)

        override = ep46_rows[1]
        self.assertFalse(override["valid_for_review"])
        self.assertFalse(override["q2_entry_review_eligible"])
        # 這筆是 A2 採用前已 append 的 Q2 override；A2 不得回寫歷史 ledger，
        # 且 EP46 仍排除於新規則的 prospective validation。
        self.assertEqual(
            override["rule_version"], "v5-q2-entry-r1-2026-08-14"
        )
        self.assertNotEqual(override["rule_version"], SCAN.RULE_VERSION)
        self.assertEqual(
            override["invalid_reason"],
            "input_or_rank_changed_after_preregistration; week_void",
        )
        self.assertEqual(override["supersedes_run_id"], ep46["run_id"])
        self.assertEqual(override["raw_pool"]["q2"], ["3017", "3443", "6446"])
        self.assertEqual(
            override["q2_entry_baseline"]["public_q2_stock_ids"],
            ["3017", "3081"],
        )

        a2_override = ep46_rows[2]
        self.assertEqual(
            a2_override["rule_version"],
            "v5.1-a2-provisional-r1-2026-08-15",
        )
        self.assertFalse(a2_override["valid_for_review"])
        self.assertEqual(
            a2_override["invalid_reason"],
            "input_or_rank_changed_after_preregistration; week_void",
        )
        self.assertFalse(a2_override["q2_entry_review_eligible"])
        self.assertEqual(a2_override["supersedes_run_id"], override["run_id"])
        # EP46 的三筆歷史列仍全部排除；EP48 後來切到 A3，latest revision
        # 已是 material week_void，不能拿較早的 A2 rev1 復活。EP50 的
        # selection-critical facts 沒變，typed rev4 仍是有效樣本。
        # 這裡原本斷言「EP50 是唯一樣本」，是在帳本只寫到 EP50 時寫的；之後
        # EP52／54／56 各 append 一筆 preregistration，oracle 跟著帳本長大而漂移
        # （Codex R8）。改成只看 Q2 v2 前的 18 行，四個樣本由下面的定案測試釘住。
        with tempfile.TemporaryDirectory(prefix="ledger-first-18-") as raw:
            first_18 = Path(raw) / "ledger.jsonl"
            first_18.write_bytes(b"".join(
                TRACKED_LEDGER_PATH.read_bytes().splitlines(keepends=True)[:18]
            ))
            valid_rows = SCAN.valid_policy_week_records(first_18, POLICY_SHA256)
        self.assertIn(
            (50, 4, "non_selection_revision"),
            [
                (row["episode"], row["revision"], row.get("revision_kind"))
                for row in valid_rows
            ],
        )

    def test_exact_rerun_is_idempotent_and_changed_rerun_voids_week(self) -> None:
        with tempfile.TemporaryDirectory(prefix="biaotai-policy-ledger-") as raw:
            path = Path(raw) / "ledger.jsonl"
            first = record()
            self.assertEqual(
                append_record(path, first), "appended_valid"
            )
            first_bytes = path.read_bytes()
            self.assertEqual(
                append_record(path, copy.deepcopy(first)),
                "already_recorded",
            )
            self.assertEqual(path.read_bytes(), first_bytes)
            self.assertEqual(len(SCAN.valid_policy_week_records(path)), 1)

            changed = copy.deepcopy(first)
            changed["policy_sha256"] = "b" * 64
            changed["policy"] = {**POLICY, "q4_public_capacity": 1}
            self.assertEqual(
                append_record(path, changed),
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

    def test_source_html_and_q4_disclosure_refresh_are_non_selection_revisions(self) -> None:
        with tempfile.TemporaryDirectory(prefix="biaotai-policy-ledger-") as raw:
            path = Path(raw) / "ledger.jsonl"
            first = record()
            self.assertEqual(
                append_record(path, first), "appended_valid"
            )

            source_html = copy.deepcopy(first)
            source_html["episode_contract"] = {
                **source_html["episode_contract"],
                "source_hashes": {"episode_types": "2" * 64},
                "type_snapshot": {
                    "manifest_artifacts": {
                        "friday_carousel": {"source_html": "ep/card.html"}
                    }
                },
            }
            self.assertEqual(
                append_record(path, source_html),
                "appended_non_selection_revision",
            )

            disclosure = copy.deepcopy(source_html)
            disclosure["policy"] = copy.deepcopy(disclosure["policy"])
            disclosure["policy"]["q4_disclosure_payload"] = {
                "requirement": "required",
                "record_source": {
                    "quadrant": 4,
                    "join_key": "call_id",
                    "published_calls": [],
                    "verdicts": [],
                },
                "historical_record": {
                    "published_count": 0,
                    "opened_count": 0,
                    "pending_count": 0,
                    "tie_count": 0,
                    "effective_denominator": 0,
                    "hit_count": 0,
                    "miss_count": 0,
                },
                "opened_pairs": [],
                "card_copy": "④ 歷史發布 0 筆，其中 0 筆尚未開獎；已開獎 0 筆為 0 中、0 平手、0 失準。",
            }
            disclosure["policy_sha256"] = "3" * 64
            self.assertEqual(
                append_record(path, disclosure),
                "appended_non_selection_revision",
            )
            rows = SCAN.load_policy_week_records(path)
            self.assertEqual(
                [row["revision_kind"] for row in rows],
                ["preregistration", "non_selection_revision", "non_selection_revision"],
            )
            self.assertTrue(rows[-1]["valid_for_review"])
            self.assertIsNone(rows[-1]["invalid_reason"])
            self.assertEqual(len(SCAN.valid_policy_week_records(path)), 1)

    def test_typed_identity_is_permanent_after_legacy_migration(self) -> None:
        with tempfile.TemporaryDirectory(prefix="biaotai-policy-ledger-") as raw:
            path = Path(raw) / "ledger.jsonl"
            current = record()
            legacy = copy.deepcopy(current)
            legacy.pop("selection_finalization_identity")
            comparable = {
                key: value for key, value in legacy.items()
                if key not in SCAN.POLICY_LEDGER_MANAGED_FIELDS
            }
            legacy.update({
                "revision": 1,
                "content_sha256": SCAN.canonical_payload_sha256(comparable),
                "valid_for_review": True,
                "invalid_reason": None,
                "supersedes_run_id": None,
            })
            legacy["run_id"] = SCAN.canonical_payload_sha256(legacy)
            path.write_text(
                json.dumps(legacy, ensure_ascii=False, sort_keys=True) + "\n",
                encoding="utf-8",
            )

            self.assertEqual(
                append_record(path, current),
                "appended_non_selection_revision",
            )

            changed = copy.deepcopy(current)
            changed["selection_finalization_identity"]["selected_stock_ids"][
                "q1"
            ] = ["9999"]
            changed["selection_finalization_identity"][
                "selection_snapshot_sha256"
            ] = "9" * 64
            self.assertEqual(
                append_record(path, changed),
                "appended_week_void",
            )
            self.assertFalse(
                SCAN.load_policy_week_records(path)[-1]["valid_for_review"]
            )

            missing_identity = copy.deepcopy(current)
            missing_identity.pop("selection_finalization_identity")
            with self.assertRaisesRegex(
                SCAN.DataAbort, "缺 selection finalization identity"
            ):
                append_record(path, missing_identity)

    def test_legacy_material_revision_cannot_be_reclassified_as_non_selection(self) -> None:
        with tempfile.TemporaryDirectory(prefix="biaotai-policy-ledger-") as raw:
            path = Path(raw) / "ledger.jsonl"
            first = record()
            first.pop("selection_finalization_identity")
            second = copy.deepcopy(first)
            second["input_hashes"]["fixture"] = "9" * 64

            rows = []
            for revision, payload in enumerate((first, second), 1):
                comparable = {
                    key: value for key, value in payload.items()
                    if key not in SCAN.POLICY_LEDGER_MANAGED_FIELDS
                }
                row = {
                    **payload,
                    "revision": revision,
                    "content_sha256": SCAN.canonical_payload_sha256(comparable),
                    "valid_for_review": revision == 1,
                    "invalid_reason": (
                        None if revision == 1
                        else "input_or_rank_changed_after_preregistration; week_void"
                    ),
                    "supersedes_run_id": (
                        rows[-1]["run_id"] if rows else None
                    ),
                }
                row["run_id"] = SCAN.canonical_payload_sha256(row)
                rows.append(row)
            path.write_text(
                "\n".join(
                    json.dumps(row, ensure_ascii=False, sort_keys=True)
                    for row in rows
                ) + "\n",
                encoding="utf-8",
            )

            self.assertEqual(
                append_record(path, record()),
                "appended_week_void",
            )
            latest = SCAN.load_policy_week_records(path)[-1]
            self.assertEqual(
                latest["revision_kind"], "selection_material_revision"
            )
            self.assertFalse(latest["valid_for_review"])

    def test_finalization_q3_q4_must_match_public_ranks(self) -> None:
        bad = record()
        bad["selection_finalization_identity"]["selected_stock_ids"]["q4"] = [
            "4551",
            "5434",
        ]
        with self.assertRaisesRegex(
            SCAN.DataAbort, "Q3/Q4 與 public_ranks 不一致"
        ):
            append_record(Path("unused.jsonl"), bad)

    def test_schema_version_must_be_exact_supported_integer(self) -> None:
        for bad_version in (0, "1", 2, None, True):
            with self.subTest(schema_version=bad_version), tempfile.TemporaryDirectory(
                prefix="biaotai-policy-ledger-"
            ) as raw:
                bad = record()
                bad["schema_version"] = bad_version
                with self.assertRaisesRegex(
                    SCAN.DataAbort, "schema_version 必須是整數 1"
                ):
                    append_record(Path(raw) / "ledger.jsonl", bad)

    def test_rank_or_input_change_remains_week_void(self) -> None:
        for mutation in ("rank", "input"):
            with self.subTest(mutation=mutation), tempfile.TemporaryDirectory(
                prefix="biaotai-policy-ledger-"
            ) as raw:
                path = Path(raw) / "ledger.jsonl"
                first = record()
                self.assertEqual(
                    append_record(path, first), "appended_valid"
                )
                changed = copy.deepcopy(first)
                if mutation == "rank":
                    changed["public_ranks"]["q4"] = ["4551", "5434"]
                    changed["selection_finalization_identity"][
                        "selected_stock_ids"
                    ]["q4"] = ["4551", "5434"]
                else:
                    changed["input_hashes"]["fixture"] = "9" * 64
                self.assertEqual(
                    append_record(path, changed),
                    "appended_week_void",
                )
                row = SCAN.load_policy_week_records(path)[-1]
                self.assertEqual(row["revision_kind"], "selection_material_revision")
                self.assertFalse(row["valid_for_review"])

    def test_abort_week_and_bad_date_label_do_not_append(self) -> None:
        with tempfile.TemporaryDirectory(prefix="biaotai-policy-ledger-") as raw:
            path = Path(raw) / "ledger.jsonl"
            aborted = record()
            aborted["data_gate"] = "ABORT"
            with self.assertRaisesRegex(SCAN.DataAbort, "不得 append"):
                append_record(path, aborted)
            self.assertFalse(path.exists())

            mislabeled = record()
            mislabeled["selection_week_end_label"] = "2026-08-07(Thu)"
            with self.assertRaisesRegex(SCAN.DataAbort, r"2026-08-07\(Fri\)"):
                append_record(path, mislabeled)
            self.assertFalse(path.exists())

    def test_prospective_review_excludes_old_rule_and_rejects_wrong_slot_flag(self) -> None:
        with tempfile.TemporaryDirectory(prefix="biaotai-q2-review-") as raw:
            old_path = Path(raw) / "old.jsonl"
            old = record()
            old.update({
                "rule_version": "v4-round6-2026-08-09",
                "valid_for_review": True,
                "q2_entry_review_eligible": True,
            })
            old_path.write_text(json.dumps(old) + "\n", encoding="utf-8")
            self.assertEqual(SCAN.valid_policy_week_records(old_path), [])

            bad_slot = record()
            bad_slot["episode"] = 47
            bad_slot["q2_entry_review_eligible"] = True
            with self.assertRaisesRegex(SCAN.DataAbort, "owner adoption"):
                append_record(Path(raw) / "bad.jsonl", bad_slot)


if __name__ == "__main__":
    unittest.main()


# Q2 provenance v2 的 18 行相容性（Codex R8 §4 settling tests）：v2 只適用新週首次
# preregistration；Q2 v2 之前的 18 行逐 byte 不變、有效樣本集不變，舊週 replay 照舊形狀。
FIRST_18_LINES_SHA256 = "c6cc6e84a952d088a1865a077229601d54a312fbdc4a8ebefaa4e2bc017927fc"


class Q2ProvenanceV2LedgerCompatibilityTests(unittest.TestCase):
    def first_18_lines(self) -> bytes:
        return b"".join(TRACKED_LEDGER_PATH.read_bytes().splitlines(keepends=True)[:18])

    def test_first_18_lines_are_byte_identical(self) -> None:
        self.assertEqual(
            hashlib.sha256(self.first_18_lines()).hexdigest(), FIRST_18_LINES_SHA256
        )

    def test_first_18_lines_keep_exactly_the_four_prospective_samples(self) -> None:
        with tempfile.TemporaryDirectory(prefix="ledger-first-18-") as raw:
            ledger = Path(raw) / "ledger.jsonl"
            ledger.write_bytes(self.first_18_lines())
            valid_rows = SCAN.valid_policy_week_records(ledger, POLICY_SHA256)
        self.assertEqual(
            [(row["selection_week_end"], row["revision"]) for row in valid_rows],
            [("2026-08-28", 4), ("2026-09-04", 1), ("2026-09-11", 1), ("2026-09-18", 1)],
        )

    def test_historical_rows_have_no_v2_fields_and_old_week_replay_stays_old_shape(self) -> None:
        rows = [
            json.loads(line)
            for line in self.first_18_lines().decode("utf-8").splitlines()
            if line.strip()
        ]
        for row in rows:
            baseline = row.get("q2_entry_baseline")
            if baseline is not None:
                self.assertNotIn("publication_provenance_contract", baseline)
        old_week = next(row for row in rows if row.get("q2_entry_baseline"))
        legacy = old_week["q2_entry_baseline"]
        v2 = {
            **legacy,
            "publication_provenance_contract": SCAN.Q2_PUBLICATION_PROVENANCE_CONTRACT,
            "source_publication_evidence": "published_at",
            "source_owner_confirmation_recorded_at": None,
            "source_publication_proof_refs": [],
        }
        self.assertEqual(SCAN.legacy_q2_entry_baseline(v2), legacy)
        with self.assertRaisesRegex(SCAN.DataAbort, "舊 schema 週無法表示本人確認出處"):
            SCAN.legacy_q2_entry_baseline({
                **v2,
                "source_publication_evidence": "owner_confirmed_exact_ledger",
            })

    def test_scanner_keeps_each_week_in_the_shape_of_its_first_ledger_row(self) -> None:
        rows = [
            json.loads(line)
            for line in self.first_18_lines().decode("utf-8").splitlines()
            if line.strip()
        ]
        old_week = next(row for row in rows if row.get("q2_entry_baseline"))
        week_end = SCAN.date.fromisoformat(old_week["selection_week_end"])
        resolved_v2 = {
            **old_week["q2_entry_baseline"],
            "publication_provenance_contract": SCAN.Q2_PUBLICATION_PROVENANCE_CONTRACT,
            "source_publication_evidence": "published_at",
            "source_owner_confirmation_recorded_at": None,
            "source_publication_proof_refs": [],
        }
        with tempfile.TemporaryDirectory(prefix="q2-week-shape-") as raw:
            ledger = Path(raw) / "ledger.jsonl"
            ledger.write_bytes(self.first_18_lines())
            self.assertEqual(
                SCAN.q2_entry_baseline_for_ledger_week(ledger, week_end, resolved_v2),
                old_week["q2_entry_baseline"],
                "已用舊形狀預登記的週，重跑要逐欄等於舊列",
            )
            new_week = SCAN.date.fromisoformat("2026-10-09")
            self.assertEqual(
                SCAN.q2_entry_baseline_for_ledger_week(ledger, new_week, resolved_v2),
                resolved_v2,
            )

    def test_new_week_without_contract_cannot_downgrade_to_legacy(self) -> None:
        legacy_shaped = record()
        for field in SCAN.Q2_V2_BASELINE_EXTRA_FIELDS:
            del legacy_shaped["q2_entry_baseline"][field]
        with tempfile.TemporaryDirectory(prefix="q2-no-downgrade-") as raw:
            ledger = Path(raw) / "ledger.jsonl"
            with self.assertRaisesRegex(SCAN.DataAbort, "缺版本不得降級"):
                append_record(ledger, legacy_shaped)
            self.assertFalse(ledger.exists())
            unknown = record()
            unknown["q2_entry_baseline"]["publication_provenance_contract"] = "q2-publication-provenance/v3"
            with self.assertRaisesRegex(SCAN.DataAbort, "出處契約版本不明"):
                append_record(ledger, unknown)
            self.assertFalse(ledger.exists())
            self.assertEqual(append_record(ledger, record()), "appended_valid")
            with self.assertRaisesRegex(SCAN.DataAbort, "不得混用新舊契約"):
                append_record(ledger, legacy_shaped)
            with self.assertRaisesRegex(SCAN.DataAbort, "必須以 podcast root 重驗"):
                SCAN.append_policy_week_record(ledger, record())
