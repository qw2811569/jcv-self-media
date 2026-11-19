#!/usr/bin/env python3
"""lesson_loop.py（RS-46）測試。

正件是 repo 裡真的登記檔（C084 走通、1b④ 待本人裁示）；規則測試用它的副本逐項改壞。
不連網、不寫 repo；配額測試用暫存目錄。
"""

import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import lesson_loop


HERE = Path(__file__).resolve().parent
REAL = lesson_loop.load(lesson_loop.REGISTRY)


def registry():
    return copy.deepcopy(REAL)


def loop(data, loop_id):
    return next(item for item in data["loops"] if item["id"] == loop_id)


def problems(data, repo=lesson_loop.ROOT):
    return lesson_loop.check_registry(data, repo)


class RealRegistryTests(unittest.TestCase):
    def test_real_registry_is_clean(self):
        self.assertEqual(problems(registry()), {})

    def test_c084_chain_reaches_check_and_negative(self):
        # 從漏網追到 F1 檢查與負件：負件真的被那支檢查擋下。
        c084 = loop(registry(), "LL-001")
        self.assertEqual(c084["authority"]["path"], "research/PLAYBOOK.md")
        self.assertEqual([c["code"] for c in c084["checks"]], ["F1.confirmed_sources_not_distinct"])
        for negative in c084["negatives"]:
            self.assertIn(negative["expected"], lesson_loop.run_negative(negative))

    def test_every_registered_negative_runs_and_is_caught(self):
        # check 只比字串；這裡在 CI 裡把登記檔每個負件都實際跑一次。
        for item in registry()["loops"]:
            for negative in item["negatives"]:
                with self.subTest(item["id"], negative=negative["name"]):
                    self.assertIn(negative["expected"], lesson_loop.run_negative(negative) or [])

    def test_playbook_1b4_stops_at_owner_ruling(self):
        pending = loop(registry(), "LL-002")
        self.assertEqual(pending["owner_ruling"]["status"], "pending")
        self.assertEqual(pending["stage"], "awaiting_owner")
        self.assertEqual((pending["checks"], pending["negatives"]), ([], []))

    def test_cli_check_and_show(self):
        script = str(HERE / "lesson_loop.py")
        result = subprocess.run([sys.executable, script, "check"], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        result = subprocess.run([sys.executable, script, "show", "LL-002"], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("待本人裁示", result.stdout)
        self.assertIn("固定檢查：無", result.stdout)


class RuleTests(unittest.TestCase):
    def assertProblem(self, data, loop_id, code):
        self.assertIn(code, problems(data).get(loop_id, []), problems(data))

    def test_pending_lesson_cannot_carry_checks(self):
        data = registry()
        loop(data, "LL-002")["checks"] = [{"path": "research/improvement/portable/frames.py",
                                           "code": "F1.date_format"}]
        self.assertProblem(data, "LL-002", "landed_without_owner_ruling")

    def test_approved_needs_ruling_ref(self):
        data = registry()
        loop(data, "LL-002")["owner_ruling"]["status"] = "approved"
        self.assertProblem(data, "LL-002", "owner_ruling.approved_without_ref")

    def test_placeholder_ref_is_not_a_ruling(self):
        # reviewer 第一輪 major：approved＋ref「TBD」不能掛檢查。
        data = registry()
        pending = loop(data, "LL-002")
        pending["owner_ruling"].update(status="approved", ref="TBD")
        pending["independent_check"]["status"] = "done"
        pending["checks"] = copy.deepcopy(loop(data, "LL-001")["checks"])
        loop(data, "LL-001")["checks"] = []
        loop(data, "LL-001")["negatives"] = []
        self.assertProblem(data, "LL-002", "landed_without_owner_ruling")
        self.assertProblem(data, "LL-002", "owner_ruling.ref_format")
        pending["owner_ruling"]["ref"] = "RS-99"
        self.assertNotIn("landed_without_owner_ruling", problems(data).get("LL-002", []))

    def test_landing_needs_finished_independent_check(self):
        data = registry()
        pending = loop(data, "LL-002")
        pending["owner_ruling"].update(status="approved", ref="RS-99")
        pending["stage"] = "approved"
        pending["checks"] = [{"path": "research/improvement/portable/frames.py", "code": "F1.date_format"}]
        self.assertProblem(data, "LL-002", "landed_without_independent_check")  # 狀態仍是 partial
        data = registry()
        loop(data, "LL-001")["independent_check"]["status"] = "pending"
        self.assertProblem(data, "LL-001", "landed_without_independent_check")

    def test_blind_spot_needs_live_case(self):
        # reviewer 第一輪 major：自稱 gate 盲點免裁示，至少要能在 repo 真資料上重跑。
        data = registry()
        loop(data, "LL-001")["live_cases"] = []
        self.assertProblem(data, "LL-001", "blind_spot_without_live_case")

    def test_code_in_comment_does_not_count(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "gate.py"
            path.write_text('# codes.append("F9.only_in_comment")\ncodes.append("F9.real")\n', encoding="utf-8")
            self.assertFalse(lesson_loop.code_in_source(path, "F9.only_in_comment"))
            self.assertTrue(lesson_loop.code_in_source(path, "F9.real"))

    def test_ruling_needed_for_non_blind_spot(self):
        data = registry()
        for kind in ("rule_without_gate", "optional_to_mandatory"):
            loop(data, "LL-001")["kind"] = kind
            self.assertProblem(data, "LL-001", "owner_ruling.required_for_kind")
            self.assertProblem(data, "LL-001", "landed_without_owner_ruling")

    def test_decision_sheet_needs_all_four_parts(self):
        for key in ("would_block", "may_misblock"):
            data = registry()
            loop(data, "LL-002")["proposal"][key] = []
            self.assertProblem(data, "LL-002", "decision_sheet_incomplete")
        data = registry()
        loop(data, "LL-002")["lesson"]["provenance"] = []
        self.assertProblem(data, "LL-002", "lesson.fields")

    def test_pending_stage_cannot_run_ahead(self):
        data = registry()
        loop(data, "LL-002")["stage"] = "synced"
        self.assertProblem(data, "LL-002", "stage.ahead_of_ruling")

    def test_authority_is_single_and_anchored(self):
        data = registry()
        c084 = loop(data, "LL-001")
        c084["authority"] = [c084["authority"]]
        self.assertProblem(data, "LL-001", "authority.not_single")
        data = registry()
        loop(data, "LL-001")["authority"]["anchor"] = "≥3 個獨立 `origin_id`"
        self.assertProblem(data, "LL-001", "authority.anchor_missing")
        data = registry()
        loop(data, "LL-001")["references"].append({"path": "research/PLAYBOOK.md", "anchor": "≥2 個獨立"})
        self.assertProblem(data, "LL-001", "references.is_authority")

    def test_paths_stay_inside_repo(self):
        data = registry()
        loop(data, "LL-001")["lesson"]["provenance"][0]["path"] = "research/../research/PLAYBOOK.md"
        self.assertProblem(data, "LL-001", "lesson.provenance.path_missing")
        data = registry()
        loop(data, "LL-001")["checks"][0]["path"] = "/etc/hosts"
        self.assertProblem(data, "LL-001", "checks.path_missing")

    def test_negative_must_be_real_history_not_spec_guard(self):
        data = registry()
        loop(data, "LL-001")["negatives"][0]["name"] = "F1 沒讀到原件卻填指紋"  # SPEC_GUARDS 裡的名稱
        self.assertProblem(data, "LL-001", "negatives.not_registered")
        data = registry()
        loop(data, "LL-001")["negatives"][0]["expected"] = "F1.date_format"
        self.assertProblem(data, "LL-001", "negatives.expected_not_a_check")

    def test_check_code_must_exist_and_belong_to_one_loop(self):
        data = registry()
        loop(data, "LL-001")["checks"][0]["code"] = "F1.no_such_code"
        self.assertProblem(data, "LL-001", "checks.code_missing")
        data = registry()
        twin = copy.deepcopy(loop(data, "LL-001"))
        twin["id"] = "LL-003"
        data["loops"].append(twin)
        self.assertProblem(data, "LL-003", "checks.code_claimed_twice")

    def test_sync_stage_matches_gaps(self):
        data = registry()
        loop(data, "LL-001")["stage"] = "synced"
        self.assertProblem(data, "LL-001", "stage.synced_incomplete")
        data = registry()
        loop(data, "LL-001")["sync_gaps"] = []
        self.assertProblem(data, "LL-001", "stage.partially_synced_inconsistent")

    def test_rejected_lesson_cannot_land(self):
        data = registry()
        c084 = loop(data, "LL-001")
        c084["owner_ruling"]["status"] = "rejected"
        self.assertProblem(data, "LL-001", "stage.rejected_but_landed")

    def test_duplicate_loop_id(self):
        data = registry()
        twin = copy.deepcopy(loop(data, "LL-002"))
        data["loops"].append(twin)
        self.assertProblem(data, "LL-002", "loop.duplicate_id")


class QuotaTests(unittest.TestCase):
    """v2 §7.3：有效可選教訓每領域最多 10 條。"""

    def build(self, rows):
        tmp = tempfile.TemporaryDirectory()
        repo = Path(tmp.name)
        (repo / "docs").mkdir()
        (repo / "docs/procedure.md").write_text("程序\n", encoding="utf-8")
        (repo / "docs/v2.md").write_text("有效可選教訓每領域最多10條\n", encoding="utf-8")
        (repo / "releases/9.9.9/payload").mkdir(parents=True)
        (repo / "releases/9.9.9/payload/lessons.jsonl").write_text(
            "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
        data = {"schema": lesson_loop.SCHEMA, "procedure": "docs/procedure.md", "loops": [],
                "optional_lesson_quota": {"per_domain": 10,
                                          "authority": {"path": "docs/v2.md", "anchor": "每領域最多10條"},
                                          "lesson_files": "releases/*/payload/lessons.jsonl"}}
        return tmp, repo, data

    def test_eleventh_active_lesson_in_one_domain_is_blocked(self):
        rows = [{"lesson_id": f"L{i}", "domain": "research", "status": "active"} for i in range(11)]
        tmp, repo, data = self.build(rows)
        with tmp:
            self.assertIn("quota.domain_over_limit", problems(data, repo).get("registry", []))

    def test_retired_and_other_domains_do_not_count(self):
        rows = [{"lesson_id": f"L{i}", "domain": "research", "status": "trial"} for i in range(10)]
        rows += [{"lesson_id": "R1", "domain": "research", "status": "retired"},
                 {"lesson_id": "E1", "domain": "imap-engineering", "status": "active"}]
        tmp, repo, data = self.build(rows)
        with tmp:
            self.assertEqual(problems(data, repo), {})

    def test_broken_lesson_file_is_reported_not_crashed(self):
        tmp, repo, data = self.build([])
        with tmp:
            (repo / "releases/9.9.9/payload/lessons.jsonl").write_text("{broken\n", encoding="utf-8")
            self.assertIn("quota.lesson_file_unreadable", problems(data, repo).get("registry", []))

    def test_real_releases_are_within_quota(self):
        counts = lesson_loop.count_optional_lessons(REAL["optional_lesson_quota"]["lesson_files"], lesson_loop.ROOT)
        self.assertTrue(counts)  # 真的有讀到已發包
        self.assertTrue(all(n <= 10 for c in counts.values() for n in c.values()))


if __name__ == "__main__":
    unittest.main()
