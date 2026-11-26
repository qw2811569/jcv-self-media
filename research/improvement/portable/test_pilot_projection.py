"""合成來源 repo 的工程測試；不代表兩網站已實際載入或接手。"""

import copy
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import build
import intake
import pilot_projection as projection


# macOS 的暫存目錄在 /var → /private/var 這種 symlink 底下，製包工具會拒收；測試一律用實際路徑。
tempfile.tempdir = os.path.realpath(tempfile.gettempdir())


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), "-c", "user.name=Test",
                                    "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
                                    "-c", "tag.gpgsign=false", *args], stderr=subprocess.PIPE).decode().strip()


class PilotProjectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.base_tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.base_tmp.cleanup)
        cls.base = Path(cls.base_tmp.name)
        paths = projection.CODE + [build.PREFIX + "legacy-sources.json"] + [projection.AREA + n for n in ("policy.json", "sources.json", "contracts.json")]
        paths += [p.relative_to(build.ROOT).as_posix() for p in (build.ROOT / projection.AREA / "events").glob("*.json")]
        for path in paths:
            target = cls.base / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((build.ROOT / path).read_bytes())
        git(cls.base, "init", "-q")
        git(cls.base, "add", ".")
        git(cls.base, "commit", "-qm", "fixture source")
        cls.commit = git(cls.base, "rev-parse", "HEAD")
        git(cls.base, "update-ref", build.MAINLINE, cls.commit)
        git(cls.base, "tag", "-a", "portable-src/" + projection.SOURCE_VERSION + "-candidate", "-m", "fixture source")

    def setUp(self):
        # 合成測試不是已交付的 0.1.0，驗證走新包的 origin/main 路徑。
        published = patch.object(projection, "PUBLISHED_SOURCES", {})
        published.start()
        self.addCleanup(published.stop)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.repo = Path(self.tmp.name) / "repo"
        shutil.copytree(self.base, self.repo)
        self.delivery = projection.assemble(self.repo, self.commit)
        self.release = self.repo / projection.AREA / "releases" / (projection.VERSION + "-candidate")
        build.write_delivery(self.delivery, self.release)
        self.data = json.loads(self.delivery["payload/projection.json"])

    def checkpoint(self, identifier="local-pause"):
        data = projection.template(self.data)
        data.update(checkpoint_id=identifier, run_id="local-run", origin="local-example")
        for finding in data["findings"]:
            finding.update(observation="已讀此投影摘要。", limitation="尚未核官方原件。")
        return data

    def receive(self, data, **kwargs):
        return intake.receive(io.BytesIO(intake.encoded(data)), "local-test", repo=self.repo,
                              platform=kwargs.pop("platform", "claude.ai"), **kwargs)

    def test_rebuild_is_identical_and_upload_is_one_common_file(self):
        mask = os.umask(0o077)
        try:
            self.assertEqual(self.delivery, projection.assemble(self.repo, self.commit))
        finally:
            os.umask(mask)
        self.assertEqual(projection.verify(self.release, self.repo)["projection_sha256"], intake.fingerprint(self.data))
        self.assertEqual(len(self.data["claims"]), 6)
        for row in self.data["claims"]:
            self.assertEqual(set(row), projection.SHARE_FIELDS)
        self.assertNotIn("numeric_contract", self.delivery["payload/pilot.md"].decode())
        self.assertNotIn("internal_path", self.delivery["payload/pilot.md"].decode())

    def test_payload_scan_ignores_phone_like_commit_and_projection_hash(self):
        # RS-43：CI run 44451980181 第 1 次嘗試，隨機 commit 雜湊含電話樣式數字，assemble 掃描整包誤判。
        colliding = {self.commit: "ab" + "02" + "23456789" + "c" * 28,
                     intake.fingerprint(self.data): "d" + "4" + "1" * 15 + "a" * 47}
        for path in ("payload/projection.json", "payload/pilot.md", "payload/checkpoint-template.json"):
            text = self.delivery[path].decode()
            for original, replacement in colliding.items():
                text = text.replace(original, replacement)
            with self.subTest(path=path):
                self.assertIn(colliding[self.commit], text)
                self.assertEqual(intake.scan(text), [])

    def test_missing_or_lightweight_tag_and_task_only_source_rejected(self):
        tag = "portable-src/" + projection.SOURCE_VERSION + "-candidate"
        git(self.repo, "tag", "-d", tag)
        with self.assertRaises(ValueError):
            projection.assemble(self.repo, self.commit)
        git(self.repo, "tag", tag)
        with self.assertRaises(ValueError):
            projection.assemble(self.repo, self.commit)
        git(self.repo, "tag", "-d", tag)
        git(self.repo, "tag", "-a", tag, "-m", "source")
        git(self.repo, "update-ref", "-d", build.MAINLINE)
        with self.assertRaises(ValueError):
            projection.assemble(self.repo, self.commit)

    def test_modified_payload_or_extra_file_rejected(self):
        (self.release / "payload/pilot.md").write_text("changed")
        with self.assertRaises(ValueError):
            projection.verify(self.release, self.repo)
        (self.release / "payload/pilot.md").write_bytes(self.delivery["payload/pilot.md"])
        (self.release / "extra").write_text("extra")
        with self.assertRaises(ValueError):
            projection.verify(self.release, self.repo)

    def test_checkpoint_received_raw_preserved_duplicate_and_conflict(self):
        data = self.checkpoint()
        receipt = self.receive(data)
        self.assertEqual(receipt["disposition"], "received", receipt["errors"])
        self.assertEqual(receipt["candidate_count"], 0)
        self.assertFalse(receipt["pr_eligible"])
        original = self.repo / ".tmp/feedback-intake" / receipt["receipt_id"] / "original.bin"
        self.assertEqual(original.read_bytes(), intake.encoded(data))
        self.assertEqual(self.receive(data)["disposition"], "duplicate")
        data["findings"][0]["observation"] = "同 ID 異內容。"
        self.assertEqual(self.receive(data)["disposition"], "conflict")

    def test_wrong_version_hash_unknown_field_overlap_missing_and_unsafe_text_rejected(self):
        mutations = [
            lambda d: d["projection"].update(version="0.2.0"),
            lambda d: d["projection"].update(sha256="0" * 64),
            lambda d: d.update(extra="unknown"),
            lambda d: d["unread_ids"].append(d["read_ids"][0]),
            lambda d: d["unread_ids"].pop(),
            lambda d: d["next_step"].update(claim_id=d["read_ids"][0]),
            lambda d: d["findings"][0].update(observation="/home/private/original.txt"),
        ]
        for mutate in mutations:
            data = self.checkpoint()
            mutate(data)
            with self.subTest(mutate=mutate):
                self.assertEqual(self.receive(data)["disposition"], "needs_supplement")

    def test_sensitive_checkpoint_quarantined(self):
        data = self.checkpoint()
        data["findings"][0]["observation"] = "sk-" + "Z" * 24
        result = self.receive(data)
        self.assertEqual(result["disposition"], "quarantined")
        self.assertIsNone(result.get("checkpoint_id"))

    def test_resume_requires_committed_parent_of_same_version(self):
        first = self.checkpoint()
        receipt = self.receive(first)
        projection.export_state(receipt["receipt_id"], self.repo)
        second = copy.deepcopy(first)
        second.update(checkpoint_id="local-resume", parent_checkpoint_id=first["checkpoint_id"],
                      state="complete", read_ids=projection.CLAIMS, unread_ids=[], next_step=None)
        second["findings"] += [{"claim_id": c, "observation": "已接讀摘要。", "limitation": "待補官方原件。"}
                               for c in projection.CLAIMS[3:]]
        self.assertIn("checkpoint_parent_not_committed", self.receive(second, platform="ChatGPT")["errors"])
        path = projection.AREA + "handoffs/" + first["checkpoint_id"]
        git(self.repo, "add", path)
        git(self.repo, "commit", "-qm", "commit received state", "--", path)
        result = self.receive(second, platform="ChatGPT")
        self.assertEqual(result["disposition"], "received", result["errors"])
        second["projection"]["sha256"] = "0" * 64
        self.assertIn("checkpoint_parent_mismatch", self.receive(second, platform="ChatGPT")["errors"])

    def test_reverse_direction_and_wrong_platform(self):
        data = self.checkpoint()
        data["direction"] = "chatgpt-to-claude"
        self.assertEqual(self.receive(data, platform="ChatGPT")["disposition"], "received")
        self.assertEqual(self.receive(data, platform="claude.ai")["disposition"], "conflict")

    def test_resume_cannot_remove_or_replace_parent_findings(self):
        for direction, source, target in (("claude-to-chatgpt", "claude.ai", "ChatGPT"),
                                           ("chatgpt-to-claude", "ChatGPT", "claude.ai")):
            with self.subTest(direction=direction):
                first = self.checkpoint("local-pause-" + direction)
                first["direction"] = direction
                receipt = self.receive(first, platform=source)
                self.assertEqual(receipt["disposition"], "received", receipt["errors"])
                projection.export_state(receipt["receipt_id"], self.repo)
                path = projection.AREA + "handoffs/" + first["checkpoint_id"]
                git(self.repo, "add", path)
                git(self.repo, "commit", "-qm", "commit parent with missing evidence", "--", path)
                second = copy.deepcopy(first)
                second.update(checkpoint_id="local-complete-" + direction,
                              parent_checkpoint_id=first["checkpoint_id"], state="complete",
                              read_ids=projection.CLAIMS, unread_ids=[], next_step=None)
                second["findings"] += [{"claim_id": c, "observation": "已接讀摘要。", "limitation": "待補官方原件。"}
                                       for c in projection.CLAIMS[3:]]
                second["findings"][0].update(observation="合成負件宣稱已核原件。", limitation="無缺件。")
                rejected = self.receive(second, platform=target)
                self.assertEqual(rejected["disposition"], "needs_supplement", rejected["errors"])
                self.assertIn("checkpoint_parent_findings_changed", rejected["errors"])
                second["findings"][:3] = copy.deepcopy(first["findings"])
                accepted = self.receive(second, platform=target)
                self.assertEqual(accepted["disposition"], "received", accepted["errors"])

    def commit_state(self, data, platform):
        receipt = self.receive(data, platform=platform)
        self.assertEqual(receipt["disposition"], "received", receipt["errors"])
        projection.export_state(receipt["receipt_id"], self.repo)
        path = projection.AREA + "handoffs/" + data["checkpoint_id"]
        git(self.repo, "add", path)
        git(self.repo, "commit", "-qm", "commit state", "--", path)
        return receipt

    def complete_from(self, first, identifier):
        second = copy.deepcopy(first)
        second.update(checkpoint_id=identifier, parent_checkpoint_id=first["checkpoint_id"], state="complete",
                      read_ids=projection.CLAIMS, unread_ids=[], next_step=None)
        second["findings"] += [{"claim_id": c, "observation": "已接讀摘要。", "limitation": "待補官方原件。"}
                               for c in projection.CLAIMS[3:]]
        return second

    def test_cli_platform_accepted_and_labelled_as_proxy_run(self):
        # 兩方向、暫停與完成各用 CLI 平台值走一遍；官方 CLI 代跑要在收據與狀態明標，不冒充網頁版。
        for direction, first_cli, second_cli in (("claude-to-chatgpt", "claude-code-cli", "codex-cli"),
                                                 ("chatgpt-to-claude", "codex-cli", "claude-code-cli")):
            with self.subTest(direction=direction):
                first = self.checkpoint("cli-pause-" + direction)
                first["direction"] = direction
                paused = self.commit_state(first, first_cli)
                self.assertEqual(paused["platform_identity"], "cli-proxy-run")
                self.assertEqual(paused["actual_platform"], first_cli)
                self.assertTrue(any("CLI 代跑" in row for row in paused["not_proven"]))
                state = json.loads((self.repo / projection.AREA / "handoffs" / first["checkpoint_id"]
                                    / "state-receipt.json").read_bytes())
                self.assertEqual((state["platform_identity"], state["platform"]), ("cli-proxy-run", first_cli))
                self.assertTrue(any("非網頁版" in row for row in state["not_proven"]))
                second = self.complete_from(first, "cli-complete-" + direction)
                done = self.receive(second, platform=second_cli)
                self.assertEqual(done["disposition"], "received", done["errors"])
                self.assertEqual(done["platform_identity"], "cli-proxy-run")

    def test_web_platform_receipts_unchanged_by_cli_support(self):
        receipt = self.commit_state(self.checkpoint("web-pause"), "claude.ai")
        self.assertNotIn("platform_identity", receipt)
        state = json.loads((self.repo / projection.AREA / "handoffs/web-pause/state-receipt.json").read_bytes())
        self.assertEqual(state["platform_identity"], "unverified-self-report")
        self.assertNotIn("platform", state)
        self.assertFalse(any("非網頁版" in row for row in state["not_proven"]))

    def test_cli_platform_wrong_side_conflicts_and_unknown_value_rejected(self):
        data = self.checkpoint("cli-wrong-side")  # claude-to-chatgpt 暫停只能由 Anthropic 側產出
        self.assertEqual(self.receive(data, platform="codex-cli")["disposition"], "conflict")
        unknown = self.receive(data, platform="gemini-cli")
        self.assertEqual(unknown["disposition"], "needs_supplement")
        self.assertIn("supplement_platform_format", unknown["errors"])
        self.commit_state(data, "claude-code-cli")
        done = self.complete_from(data, "cli-wrong-side-complete")
        wrong = self.receive(done, platform="claude-code-cli")  # 完成接手應是 OpenAI 側
        self.assertEqual(wrong["disposition"], "conflict")
        self.assertIn("checkpoint_direction_platform_conflict", wrong["errors"])

    def test_cli_supplement_conflicts_with_contradicting_self_report(self):
        data = self.checkpoint("cli-self-report")
        data["platform"] = "claude.ai"
        receipt = self.receive(data, platform="claude-code-cli")
        self.assertEqual(receipt["disposition"], "conflict")
        self.assertIn("supplement_platform_conflict", receipt["errors"])

    def test_release_verifies_after_builder_code_moves_on(self):
        # 來源 commit 的 builder 與工作樹不同：新建仍拒絕（gate 不放寬），已發佈包改用固定 builder 驗證。
        repo = Path(self.tmp.name) / "drift"
        shutil.copytree(self.base, repo)
        old = repo / build.PREFIX / "intake.py"
        old.write_bytes(old.read_bytes() + "\n# 較早版本的 builder\n".encode())
        git(repo, "add", ".")
        git(repo, "commit", "-qm", "older builder")
        commit = git(repo, "rev-parse", "HEAD")
        git(repo, "update-ref", build.MAINLINE, commit)
        tag = "portable-src/" + projection.SOURCE_VERSION + "-candidate"
        git(repo, "tag", "-d", tag)
        git(repo, "tag", "-a", tag, "-m", "older source")
        with self.assertRaises(ValueError):
            projection.assemble(repo, commit)
        delivery = projection.assemble_pinned(repo, commit)
        release = repo / projection.AREA / "releases" / (projection.VERSION + "-candidate")
        build.write_delivery(delivery, release)
        before = {name: sys.modules[name] for name in ("build", "intake", "pilot", "pilot_projection")}
        self.assertEqual(projection.verify(release, repo)["source_commit_sha"], commit)
        self.assertTrue(all(sys.modules[name] is module for name, module in before.items()))
        (release / "payload/pilot.md").write_text("changed")
        with self.assertRaises(ValueError):
            projection.verify(release, repo)
        self.assertTrue(all(sys.modules[name] is module for name, module in before.items()))


class PublishedPilotTests(unittest.TestCase):
    def test_verify_published_release_requires_historical_ref_even_with_main_and_correct_tag(self):
        release = build.ROOT / projection.AREA / "releases/0.1.0-candidate"
        receipt = json.loads((release / "release-receipt.json").read_bytes())
        tag = "refs/tags/" + receipt["source_tag"]
        old_ref = "refs/remotes/origin/research/entry-20261112"
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            git(repo, "init", "-q")
            # 用整併工作樹的 HEAD 模擬合併後的 main，只匯入 main 與正確 tag。
            git(repo, "fetch", "-q", "--no-tags", str(build.ROOT), "HEAD:refs/remotes/origin/main", f"{tag}:{tag}")
            git(repo, "merge-base", "--is-ancestor", receipt["source_commit_sha"], "refs/remotes/origin/main")
            self.assertEqual(git(repo, "rev-parse", tag), receipt["source_tag_object_sha"])
            self.assertEqual(git(repo, "for-each-ref", "--format=%(refname)", "refs/remotes"), "refs/remotes/origin/main")
            with self.assertRaisesRegex(ValueError, "published_source_not_on_historical_mainline"):
                projection.verify(release, repo)
            git(repo, "fetch", "-q", "--no-tags", str(build.ROOT), f"{old_ref}:{old_ref}")
            git(repo, "update-ref", "-d", "refs/remotes/origin/main")
            self.assertEqual(projection.verify(release, repo), receipt)
            git(repo, "tag", "-d", receipt["source_tag"])
            git(repo, "tag", "-a", receipt["source_tag"], "-m", "replacement", receipt["source_commit_sha"])
            with self.assertRaisesRegex(ValueError, "published_source_mismatch"):
                projection.verify(release, repo)


if __name__ == "__main__":
    unittest.main()
