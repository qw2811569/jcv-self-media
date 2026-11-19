"""讀回比較的計分與 CLI 隔離測試：假 CLI 代替 claude，不呼叫真模型，也不證平台行為。"""

import json
import os
from pathlib import Path
import stat
import tempfile
import textwrap
import unittest

import pilot_autorun as autorun
import readback


OLD = readback.load_delivery(readback.OLD_DELIVERY)
CFG = {"claude_bin": "claude", "claude_model": "opus", "codex_bin": "codex", "codex_model": None, "timeout": 30}


def answer(data):
    return "白話摘要。\n\n```json\n" + json.dumps(data, ensure_ascii=False) + "\n```\n"


def perfect(delivery):
    parts = readback.sections(dict(delivery["files"])["knowledge.md"].decode())
    reference = parts["rules-reference.md"]
    return {
        "package_version": delivery["package_version"],
        "selected_methods": [{"method_id": m, "method_version": delivery["methods"][m]} for m in readback.SELECTED],
        "required_reading": list(readback.REQUIRED),
        "stop_conditions": [
            {"method_id": "preexisting-evidence", "quote": "缺原件、必要全文、獨立審查或正式關卡，就交回。"},
            {"method_id": "reading-operations", "quote": "找不到必要檔即停止。"}],
        "rule_quote": {"excerpt_id": "R-evidence",
                       "quote": readback.excerpt_text(reference, "R-evidence").splitlines()[0]},
    }


class ReadbackScoreTests(unittest.TestCase):
    def test_perfect_answer_from_the_old_package_misses_nothing(self):
        result = readback.score(answer(perfect(OLD)), OLD)
        self.assertEqual(result["missed"], [], result)
        self.assertEqual(result["total"], 13)

    def test_paraphrased_quote_wrong_card_and_missing_file_are_counted(self):
        data = perfect(OLD)
        data["required_reading"].remove("self-check.md")
        data["stop_conditions"][0]["quote"] = "缺原件或審查時就停下來交回。"  # 改寫，不是逐字
        data["stop_conditions"][1]["method_id"] = "offline-comparison"  # 卡片掛錯
        data["rule_quote"]["excerpt_id"] = "R-status"  # 引文不在這段摘錄
        result = readback.score(answer(data), OLD)
        self.assertEqual(result["missed"], ["read:self-check.md", "rule_quote",
                                            "stop:preexisting-evidence", "stop:reading-operations"])

    def test_layout_only_difference_still_counts_as_verbatim(self):
        data = perfect(OLD)
        data["stop_conditions"][1]["quote"] = "  找不到必要檔即停止。 "
        self.assertEqual(readback.score(answer(data), OLD)["missed"], [])

    def test_unparseable_answer_misses_everything_and_says_why(self):
        result = readback.score("沒有 JSON 區塊", OLD)
        self.assertEqual(result["parse_error"], "json_block_count:0")
        self.assertEqual(result["miss_count"], result["total"])

    def test_claude_flags_match_pilot_autorun_except_system_prompt(self):
        mine, theirs = readback.claude_command(CFG), autorun.claude_command(CFG, None)
        self.assertEqual(len(mine), len(theirs))
        diff = [i for i, (a, b) in enumerate(zip(mine, theirs)) if a != b]
        self.assertEqual(diff, [theirs.index(autorun.SYSTEM_PROMPT)])
        for flag in ("--tools", "--strict-mcp-config", "--setting-sources", "--no-session-persistence"):
            self.assertIn(flag, mine)


class ReadbackRunTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        fake = self.root / "fake-claude"
        fake.write_text(textwrap.dedent(f"""\
            #!/usr/bin/env python3
            import os, sys
            prompt = sys.stdin.read()
            open({str(self.root / 'log')!r}, "a").write(os.getcwd() + "\\n")
            sys.stdout.write({answer(perfect(OLD))!r})
            """))
        fake.chmod(fake.stat().st_mode | stat.S_IXUSR)
        self.cfg = dict(CFG, claude_bin=str(fake))

    def test_run_records_score_in_clean_cwd_and_stops_at_budget(self):
        out = self.root / "out"
        for _ in range(readback.MAX_RUNS):
            record = readback.run_one("old", OLD, out, self.cfg)
            self.assertEqual(record["score"]["miss_count"], 0)
        cwd = (self.root / "log").read_text().splitlines()[0]
        self.assertNotEqual(cwd, os.getcwd())
        with self.assertRaisesRegex(ValueError, "run_budget_exhausted"):
            readback.run_one("old", OLD, out, self.cfg)
        summary = readback.summarize(out)
        self.assertEqual(summary["runs_used"], readback.MAX_RUNS)
        self.assertEqual(summary["by_label"]["old"]["miss_rate"], 0)


if __name__ == "__main__":
    unittest.main()
