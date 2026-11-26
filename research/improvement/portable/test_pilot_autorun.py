"""自動重跑的工程測試：假 CLI 代替 claude／codex，不呼叫任何真模型，也不證平台行為。"""

import contextlib
import io
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import tempfile
import textwrap
import unittest
from unittest import mock

import build
import intake
import pilot_autorun as autorun
import pilot_projection as projection
from test_intake import RELEASE as FEEDBACK_RELEASE, TRUSTED as FEEDBACK_RECEIPT, fake_feedback


# macOS 的暫存目錄在 /var → /private/var 這種 symlink 底下，製包工具會拒收；測試一律用實際路徑。
tempfile.tempdir = os.path.realpath(tempfile.gettempdir())


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), "-c", "user.name=Test",
                                    "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
                                    "-c", "tag.gpgsign=false", *args], stderr=subprocess.PIPE).decode().strip()


# 假引擎同時接受 claude -p（stdout）與 codex exec（-o 檔）；只依內嵌附件與原文 prompt 產出合規 checkpoint。
FAKE = textwrap.dedent('''\
    #!/usr/bin/env python3
    import copy, json, os, re, sys
    prompt = sys.stdin.read()
    log = os.environ["FAKE_LOG"]
    mode = os.environ.get("FAKE_MODE", "ok")
    with open(log, "a") as stream:
        stream.write(json.dumps({"argv": sys.argv[1:], "cwd": os.getcwd(), "stdin_chars": len(prompt)}) + "\\n")
    if mode == "fail":
        sys.exit(3)
    files = {m.group(1): m.group(2) for m in re.finditer(r"=== 附件：(.+?) ===\\n(.*?)\\n=== 附件結束：\\1 ===", prompt, re.S)}
    tag = re.search(r"重跑代號 (\\S+?)。", prompt).group(1)
    if mode == "garbage":
        answer = "沒有 JSON 的回答"
    else:
        template = json.loads(re.search(r"## checkpoint 範本\\n\\n```json\\n(.*?)```", files["pilot.md"], re.S).group(1))
        tail = prompt.split("=== 附件結束：")[-1]  # 方向只看附件之後的原文 prompt，pilot.md 內也有兩個方向的字樣
        direction = "chatgpt-to-claude" if "chatgpt-to-claude" in tail or mode == "wrong" else "claude-to-chatgpt"
        if "checkpoint.json" in files and mode != "wrong":
            data = json.loads(files["checkpoint.json"])
            parent = data["checkpoint_id"]
            if mode != "echo-parent":
                data.update(checkpoint_id="fake-" + tag + "-" + parent, parent_checkpoint_id=parent, state="complete",
                            read_ids=template["read_ids"] + template["unread_ids"], unread_ids=[], next_step=None)
                data["findings"] += [{"claim_id": c, "observation": "已接讀摘要。", "limitation": "缺官方原件（B-OFFICIAL-REV）。"}
                                     for c in data["read_ids"][3:]]
        else:
            data = template
            data.update(checkpoint_id="fake-" + tag + "-" + direction, run_id="run-" + tag + "-" + direction,
                        direction=direction)
            for row in data["findings"]:
                row.update(observation="已讀此投影摘要。", limitation="缺官方原件。")
        answer = "版本與已讀項如下。\\n```json\\n" + json.dumps(data, ensure_ascii=False, indent=2) + "\\n```\\n"
    if sys.argv[1] == "exec":
        open(sys.argv[sys.argv.index("-o") + 1], "w").write(answer)
    else:
        print(answer)
''')


class AutorunTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.base_tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.base_tmp.cleanup)
        cls.base = Path(cls.base_tmp.name) / "source"
        paths = projection.CODE + [build.PREFIX + "legacy-sources.json"]
        paths += [projection.AREA + n for n in ("policy.json", "sources.json", "contracts.json", "TWO-PLATFORM.md")]
        paths += [p.relative_to(build.ROOT).as_posix() for p in (build.ROOT / projection.AREA / "events").glob("*.json")]
        for path in paths:
            target = cls.base / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((build.ROOT / path).read_bytes())
        git(cls.base, "init", "-q")
        git(cls.base, "add", ".")
        git(cls.base, "commit", "-qm", "fixture source")
        cls.source = git(cls.base, "rev-parse", "HEAD")
        git(cls.base, "update-ref", build.MAINLINE, cls.source)
        git(cls.base, "tag", "-a", "portable-src/" + projection.SOURCE_VERSION + "-candidate", "-m", "fixture source")
        build.write_delivery(projection.assemble(cls.base, cls.source),
                             cls.base / projection.AREA / "releases" / (projection.VERSION + "-candidate"))
        git(cls.base, "add", ".")
        git(cls.base, "commit", "-qm", "fixture release")
        fake = Path(cls.base_tmp.name) / "fake-cli"
        fake.write_text(FAKE)
        fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
        cls.fake = str(fake)

    def setUp(self):
        # 假 CLI 用的是合成新包，不是已交付的 0.1.0。
        published = mock.patch.object(projection, "PUBLISHED_SOURCES", {})
        published.start()
        self.addCleanup(published.stop)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.repo = Path(self.tmp.name) / "repo"
        shutil.copytree(self.base, self.repo)
        self.log = Path(self.tmp.name) / "fake.log"
        os.environ["FAKE_LOG"] = str(self.log)
        os.environ.pop("FAKE_MODE", None)
        self.addCleanup(os.environ.pop, "FAKE_LOG", None)
        self.addCleanup(os.environ.pop, "FAKE_MODE", None)

    def run_main(self, *extra, tag="T1"):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = autorun.main(["--claude-bin", self.fake, "--codex-bin", self.fake, "--tag", tag,
                                 "--workdir", str(Path(self.tmp.name) / ("wd-" + tag)), *extra], repo=self.repo)
        return code, out.getvalue(), err.getvalue()

    def calls(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []

    def state(self, workdir, checkpoint_id):
        return json.loads((Path(workdir) / projection.AREA / "handoffs" / checkpoint_id / "state-receipt.json").read_bytes())

    def test_prompts_are_read_verbatim_from_the_operation_card(self):
        card = (build.ROOT / autorun.CARD).read_text()
        prompts = autorun.card_prompts(card)
        self.assertEqual(sorted(prompts), [1, 2, 3, 4])
        self.assertIn("方向 claude-to-chatgpt", prompts[1])
        self.assertIn("這輪接 chatgpt-to-claude", prompts[4])
        with self.assertRaises(ValueError):
            autorun.card_prompts(card.replace("**反向接手（整段貼）：**", "**別的標題：**"))

    def test_dry_run_prints_sandboxed_commands_and_runs_nothing(self):
        code, out, err = self.run_main("--dry-run")
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(self.calls(), [])
        self.assertFalse((Path(self.tmp.name) / "wd-T1").exists())
        self.assertNotIn("pilot-autorun/T1", git(self.repo, "branch", "--list"))
        for needle in ("--tools ''", "--strict-mcp-config", "--setting-sources ''", "--sandbox read-only",
                       "--ephemeral", "web_search", "codex-cli", "claude-code-cli"):
            self.assertIn(needle, out)

    def test_prompt_names_the_required_output_after_the_attachments(self):
        prompts = autorun.card_prompts((build.ROOT / autorun.CARD).read_text())
        for step in autorun.STEPS:
            with self.subTest(step=step["n"]):
                original = prompts[step["n"]]
                files = [("pilot.md", b"input")]
                if step["parent"]:
                    files += [("checkpoint.json", b"parent"), ("state-receipt.json", b"receipt")]
                prompt = autorun.build_prompt(step, original, "T1", files)
                _, note = prompt.split("\n\n" + original + "\n\n", 1)
                self.assertIn("direction=" + step["direction"], note)
                self.assertIn("state=" + step["state"], note)
                if step["parent"]:
                    self.assertIn("run_id 沿用父存檔", note)
                    self.assertIn("parent_checkpoint_id 填父存檔的 checkpoint_id", note)
                    self.assertIn("新 checkpoint_id", note)
                    self.assertIn("unread_ids=[]", note)
                    self.assertNotIn("新 run_id", note)
                else:
                    self.assertIn("新 run_id", note)
                    self.assertIn("parent_checkpoint_id=null", note)

    def test_four_steps_run_receive_export_and_commit_with_cli_labels(self):
        before = git(self.repo, "rev-parse", "HEAD")
        code, out, err = self.run_main("--branch", "pilot-autorun/T1")
        self.assertEqual((code, err), (0, ""), out)
        result = json.loads(out.strip().splitlines()[-1])
        self.assertTrue(result["all_committed"])
        self.assertEqual([r["platform"] for r in result["steps"]],
                         ["claude-code-cli", "codex-cli", "codex-cli", "claude-code-cli"])
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), before)  # 主 checkout 不動
        self.assertEqual(git(self.repo, "rev-list", "--count", before + "..pilot-autorun/T1"), "4")
        ids = [r["checkpoint_id"] for r in result["steps"]]
        for row, identifier in zip(result["steps"], ids):
            state = self.state(result["worktree"], identifier)
            self.assertEqual((state["platform_identity"], state["platform"]), ("cli-proxy-run", row["platform"]))
            self.assertFalse(state["research_adoption"])
        self.assertEqual(result["steps"][3]["traceability"], {"findings": 6, "with_gap_code": 3})
        # 每次呼叫都在乾淨空目錄、無工具、唯讀；步驟 2／4 的 prompt 內嵌父狀態檔。
        calls = self.calls()
        self.assertEqual(len(calls), 4)
        for call in calls:
            self.assertFalse(call["cwd"].startswith(str(self.repo)) or call["cwd"].startswith(self.tmp.name + "/wd-"))
        self.assertEqual(calls[0]["argv"][:3], ["-p", "--model", "opus"])
        self.assertIn("--sandbox", calls[1]["argv"])
        self.assertEqual(calls[1]["argv"][calls[1]["argv"].index("--sandbox") + 1], "read-only")
        self.assertGreater(calls[1]["stdin_chars"], calls[0]["stdin_chars"])

    def test_resume_later_steps_from_a_committed_parent(self):
        code, out, _ = self.run_main("--branch", "pilot-autorun/A", "--steps", "1", tag="A")
        self.assertEqual(code, 0, out)
        parent = json.loads(out.strip().splitlines()[-1])["steps"][0]["checkpoint_id"]
        code, out, err = self.run_main("--branch", "pilot-autorun/B", "--base", "pilot-autorun/A",
                                       "--steps", "2", "--parent", parent, tag="B")
        self.assertEqual(code, 0, out + err)
        self.assertEqual(json.loads(out.strip().splitlines()[-1])["steps"][0]["platform"], "codex-cli")

    def test_mixed_steps_attach_the_given_reverse_parent(self):
        code, out, err = self.run_main("--steps", "3", tag="R")
        self.assertEqual((code, err), (0, ""), out)
        parent = json.loads(out.strip().splitlines()[-1])["steps"][0]["checkpoint_id"]

        code, out, err = self.run_main("--steps", "1,4", "--base", "pilot-autorun/R", "--parent", parent, tag="M")
        self.assertEqual((code, err), (0, ""), out)
        result = json.loads(out.strip().splitlines()[-1])
        forward, resumed = result["steps"]
        self.assertNotEqual(forward["checkpoint_id"], parent)
        path = Path(result["worktree"]) / projection.AREA / "handoffs" / resumed["checkpoint_id"] / "checkpoint.json"
        self.assertEqual(json.loads(path.read_bytes())["parent_checkpoint_id"], parent)

    def test_missing_parent_branch_exists_and_bad_steps_stop_before_any_cli_call(self):
        code, _, err = self.run_main("--branch", "pilot-autorun/C", "--steps", "2", tag="C")
        self.assertEqual(code, 1)
        self.assertIn("parent_checkpoint_required", err)
        self.assertNotIn("pilot-autorun/C", git(self.repo, "branch", "--list"))  # 空分支與 worktree 已拆掉
        self.assertFalse((Path(self.tmp.name) / "wd-C").exists())
        git(self.repo, "branch", "taken")
        self.assertEqual(self.run_main("--branch", "taken", tag="D")[0], 1)
        self.assertEqual(self.run_main("--steps", "5", tag="E")[0], 1)
        self.assertEqual(self.calls(), [])

    def test_engine_failure_and_unparseable_answer_stop_without_committing(self):
        os.environ["FAKE_MODE"] = "fail"
        code, out, _ = self.run_main("--branch", "pilot-autorun/F", tag="F")
        self.assertEqual(code, 2)
        self.assertEqual(json.loads(out.strip().splitlines()[-1])["steps"][0]["outcome"], "engine_error")
        os.environ["FAKE_MODE"] = "garbage"
        code, out, _ = self.run_main("--branch", "pilot-autorun/G", tag="G")
        self.assertEqual(code, 2)
        row = json.loads(out.strip().splitlines()[-1])["steps"][0]
        self.assertEqual((row["outcome"], row["disposition"]), ("intake_rejected", "needs_supplement"))
        self.assertEqual(git(self.repo, "rev-list", "--count", "HEAD..pilot-autorun/G"), "0")

    def test_codex_echoing_the_paused_parent_still_conflicts_and_exits_two(self):
        # 1119a 第 2 步回了 schema 合規的正向停點，且沿用第 1 步的 checkpoint_id。
        os.environ["FAKE_MODE"] = "echo-parent"
        code, out, err = self.run_main()
        self.assertEqual((code, err), (2, ""))
        result = json.loads(out.strip().splitlines()[-1])
        self.assertFalse(result["all_committed"])
        first, rejected = result["steps"]
        self.assertEqual(first["outcome"], "committed")
        self.assertEqual(rejected["checkpoint_id"], first["checkpoint_id"])
        self.assertEqual((rejected["platform"], rejected["disposition"], rejected["outcome"]),
                         ("codex-cli", "conflict", "intake_rejected"))
        self.assertEqual(rejected["errors"], ["checkpoint_direction_platform_conflict"])
        self.assertEqual(len(self.calls()), 2)
        self.assertEqual(git(self.repo, "rev-list", "--count", "HEAD..pilot-autorun/T1"), "1")

    def test_feedback_instead_of_a_checkpoint_is_rejected_without_creating_a_candidate(self):
        release_dir = self.repo / FEEDBACK_RELEASE.relative_to(build.ROOT)
        shutil.copytree(FEEDBACK_RELEASE, release_dir)
        git(self.repo, "add", str(release_dir))
        git(self.repo, "commit", "-qm", "fixture feedback release", "--", str(release_dir))
        feedback = fake_feedback()
        feedback.update(platform="unknown", source_commit_sha=FEEDBACK_RECEIPT["source_commit_sha"])
        raw = intake.encoded(feedback)
        run_engine = autorun.run_engine

        def answer(step, prompt, cfg):
            if step["n"] == 2:
                return raw.decode(), 0.1
            return run_engine(step, prompt, cfg)

        with mock.patch.object(autorun, "run_engine", side_effect=answer) as engine:
            code, out, err = self.run_main()
        self.assertEqual((code, err), (2, ""))
        result = json.loads(out.strip().splitlines()[-1])
        self.assertEqual([row["outcome"] for row in result["steps"]], ["committed", "intake_rejected"])
        rejected = result["steps"][1]
        self.assertEqual((rejected["disposition"], rejected["errors"]),
                         ("needs_supplement", ["checkpoint_schema_required"]))
        receipt_dir = Path(result["worktree"]) / ".tmp/feedback-intake" / rejected["receipt_id"]
        receipt = json.loads((receipt_dir / "receipt.json").read_bytes())
        self.assertEqual((receipt["platform_identity"], receipt["candidate_count"]), ("cli-proxy-run", 0))
        self.assertEqual((receipt_dir / "candidates.jsonl").read_bytes(), b"")
        self.assertEqual((receipt_dir / "original.bin").read_bytes(), raw)
        self.assertEqual(engine.call_count, 2)

    def test_commit_failure_keeps_worktree_and_private_receipt(self):
        hook = self.repo / ".git" / "hooks" / "pre-commit"
        hook.write_text("#!/bin/sh\nexit 1\n")
        hook.chmod(0o755)
        code, out, err = self.run_main("--branch", "pilot-autorun/H", tag="H")
        self.assertEqual(code, 1)
        workdir = Path(self.tmp.name) / "wd-H"
        self.assertIn("已保留工作樹", err)
        self.assertTrue(workdir.is_dir())
        receipts = list((workdir / ".tmp/feedback-intake").glob("r-*/original.bin"))
        self.assertEqual(len(receipts), 1)
        self.assertEqual(stat.S_IMODE(receipts[0].stat().st_mode), 0o600)
        # 原文沒有第二份無保護副本。
        self.assertFalse((workdir / ".tmp/incoming").exists())
        self.assertEqual(len([p for p in (workdir / ".tmp").rglob("*") if p.is_file() and "H-step" in p.name]), 0)

    def test_commit_failure_before_receipt_rename_keeps_pending_original(self):
        real = intake.private_write

        def fail_on_receipt(path, data):
            if Path(path).name == "receipt.json":
                raise OSError("simulated failure before the pending directory is renamed")
            return real(path, data)

        with mock.patch.object(intake, "private_write", side_effect=fail_on_receipt):
            code, _, err = self.run_main("--branch", "pilot-autorun/P", tag="P")
        workdir = Path(self.tmp.name) / "wd-P"
        self.assertEqual(code, 1)
        self.assertIn("已保留工作樹", err)
        self.assertEqual(len(list((workdir / ".tmp/feedback-intake").glob(".pending-r-*/original.bin"))), 1)

    def test_answer_that_is_not_this_steps_deliverable_is_not_committed(self):
        code, out, _ = self.run_main("--branch", "pilot-autorun/A", "--steps", "1", tag="A")
        self.assertEqual(code, 0, out)
        parent = json.loads(out.strip().splitlines()[-1])["steps"][0]["checkpoint_id"]
        os.environ["FAKE_MODE"] = "wrong"  # 第 2 步應交正向 complete，假引擎改交反向 paused（通用 gate 看不出錯）
        code, out, _ = self.run_main("--branch", "pilot-autorun/W", "--base", "pilot-autorun/A",
                                     "--steps", "2", "--parent", parent, tag="W")
        self.assertEqual(code, 2)
        row = json.loads(out.strip().splitlines()[-1])["steps"][0]
        self.assertEqual((row["disposition"], row["outcome"]), ("received", "step_contract_mismatch"))
        self.assertIn("expected_claude-to-chatgpt_complete_got_chatgpt-to-claude_paused", row["detail"])
        self.assertIn("step_contract_mismatch", out.splitlines()[3])  # 表格「結果」欄要看得到，不能顯示成功
        self.assertEqual(git(self.repo, "rev-list", "--count", "pilot-autorun/A..pilot-autorun/W"), "0")

    def test_step_contract_checks_direction_state_parent_and_fresh_run(self):
        step1, step2 = autorun.STEPS[0], autorun.STEPS[1]
        data = {"direction": "claude-to-chatgpt", "state": "paused", "parent_checkpoint_id": None, "run_id": "r1"}
        self.assertIsNone(autorun.contract_error(step1, data, None, set()))
        self.assertEqual(autorun.contract_error(step1, data, None, {"r1"}), "fresh_run_id_reused")
        self.assertIn("got_claude-to-chatgpt_paused", autorun.contract_error(step2, data, "p", set()))
        done = {**data, "state": "complete", "parent_checkpoint_id": "other"}
        self.assertEqual(autorun.contract_error(step2, done, "p", set()), "parent_is_not_the_attached_checkpoint")
        self.assertIsNone(autorun.contract_error(step2, {**done, "parent_checkpoint_id": "p"}, "p", set()))


if __name__ == "__main__":
    unittest.main()
