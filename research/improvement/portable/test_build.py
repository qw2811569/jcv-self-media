"""只測本機製包契約；不把合成負件當成平台載入或研究效果證明。"""

import importlib.util
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
import zipfile


HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("portable_build", HERE / "build.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


class PortableBuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        receipt = HERE / f"releases/{build.VERSION}-candidate/release-receipt.json"
        cls.revision = (json.loads(receipt.read_bytes())["source_commit_sha"]
                        if receipt.exists() else "HEAD")
        cls.delivery = build.assemble(build.ROOT, cls.revision)
        cls.manifest = json.loads(cls.delivery["payload/manifest.json"])

    def test_all_bytes_reproducible_across_timezone_and_umask(self):
        previous_tz = os.environ.get("TZ")
        mask = os.umask(0o077)
        try:
            os.environ["TZ"] = "Pacific/Honolulu"
            second = build.assemble(build.ROOT, self.revision)
        finally:
            os.umask(mask)
            if previous_tz is None:
                os.environ.pop("TZ", None)
            else:
                os.environ["TZ"] = previous_tz
        self.assertEqual(self.delivery, second)

    def test_manifest_closes_every_payload_sha_and_byte_count(self):
        listed = self.manifest["files"]
        expected = {p.removeprefix("payload/") for p in self.delivery
                    if p.startswith("payload/") and p != "payload/manifest.json"}
        self.assertEqual(expected, {f["path"] for f in listed})
        self.assertEqual(len(expected), len(listed))
        for f in listed:
            data = self.delivery["payload/" + f["path"]]
            self.assertEqual((len(data), build.sha(data)), (f["bytes"], f["sha256"]))
            self.assertFalse(data.endswith(b"\n\n"), f["path"])
        self.assertEqual(self.manifest["release_channel"], "candidate")
        self.assertEqual(self.manifest["package_version"], build.VERSION)

    def test_project_instructions_distinguish_capsule_from_skill_files(self):
        instructions = self.delivery['payload/claude/instructions.txt'].decode()
        self.assertIn('<!-- FILE: 相對檔名 -->', instructions)
        self.assertIn('不要嘗試開那些分檔路徑', instructions)
        for method in self.manifest['method_ids_and_versions']:
            card = self.delivery[f"payload/methods/{method['id']}.md"].decode()
            self.assertIn(f"method_version: {method['version']}", card)

    def test_rule_excerpts_are_exact_and_have_full_provenance(self):
        commit = self.manifest["source_commit_sha"]
        catalog = json.loads(build.read_source(build.ROOT, commit, build.PREFIX + "catalog.json"))
        reference = self.delivery["payload/rules-reference.md"].decode()
        self.assertEqual(len(commit), 40)
        for ex in catalog["excerpts"]:
            original = build.read_source(build.ROOT, commit, ex["path"]).decode().splitlines(keepends=True)
            excerpt = "".join(original[ex["start_line"] - 1:ex["end_line"]])
            self.assertIn(excerpt, reference)
            self.assertEqual(build.sha(excerpt.encode()), ex["sha256"])
            self.assertIn(ex["section"], reference)
        self.assertEqual(self.delivery["payload/lessons.jsonl"], b"")
        self.assertIn(b"BLOCKED", self.delivery["payload/methods/offline-comparison.md"])

    def test_adapters_share_exact_core_and_ordered_capsule(self):
        core = {p.removeprefix("payload/"): d for p, d in self.delivery.items()
                if p.startswith("payload/") and not p.startswith(("payload/claude/", "payload/chatgpt/"))
                and p != "payload/manifest.json"}
        for path, data in core.items():
            self.assertEqual(data, self.delivery[f"payload/claude/{build.SKILL}/references/{path}"])
        claude = self.delivery["payload/claude/knowledge.md"]
        self.assertEqual(claude, self.delivery["payload/chatgpt/knowledge.md"])
        for path, data in core.items():
            self.assertIn(f"<!-- FILE: {path} -->\n".encode() + data, claude)
        for platform in ("claude", "chatgpt"):
            listing = json.loads(self.delivery[f"payload/{platform}/knowledge-files.json"])
            self.assertEqual(len(listing["files"]), 1)
            self.assertEqual(listing["files"][0]["sha256"], build.sha(claude))

    def test_feedback_is_original_design_schema_with_only_candidate(self):
        text = self.delivery["payload/output-template.md"].decode()
        feedback = json.loads(text.split("```json\n")[1].split("```", 1)[0])
        self.assertEqual(feedback["items"][0]["status"], "candidate")
        self.assertEqual(feedback["backend_version"], "unknown")
        self.assertTrue(feedback["items"][0]["requires_dev_recheck"])
        self.assertEqual(feedback["usage"]["cost"], "unknown")
        design = build.read_source(build.ROOT, self.manifest["source_commit_sha"],
                                   "research/docs/harness-evolution/portable-design.md").decode()
        original = json.loads(design.split("### 5.1 ", 1)[1].split("```json\n", 1)[1].split("```", 1)[0])
        original.update(platform="unknown", exported_at="unknown")
        original["package"]["sha256"] = "unknown"
        self.assertEqual(feedback, original)
        self.assertIn("一律填 unknown", self.delivery["payload/claude/instructions.txt"].decode())

    def test_zip_closure_metadata_and_official_project_limits(self):
        with zipfile.ZipFile(io.BytesIO(self.delivery["package.zip"])) as z:
            self.assertEqual(set(z.namelist()), {p.removeprefix("payload/") for p in self.delivery
                                                if p.startswith("payload/")})
            for info in z.infolist():
                self.assertEqual(info.date_time, (1980, 1, 1, 0, 0, 0))
                self.assertEqual(info.compress_type, zipfile.ZIP_STORED)
                self.assertEqual(info.external_attr >> 16, 0o100644)
                self.assertEqual(z.read(info), self.delivery["payload/" + info.filename])
        with zipfile.ZipFile(io.BytesIO(self.delivery["claude-skill.zip"])) as z:
            self.assertTrue(all(n.startswith(build.SKILL + "/") for n in z.namelist()))
            metadata = z.read(build.SKILL + "/skill.md").decode().split("---")[1]
            fields = dict(line.split(": ", 1) for line in metadata.strip().splitlines())
            self.assertLessEqual(len(fields["name"]), 64)
            self.assertLessEqual(len(fields["description"]), 200)
        receipt = json.loads(self.delivery["release-receipt.json"])
        for platform in ("claude", "chatgpt"):
            limit = receipt["platform_project_limits"][platform]
            self.assertLessEqual(limit["largest_bytes"], limit["file_limit_bytes"])
            if limit["official_file_limit"] is not None:
                self.assertLessEqual(limit["files"], limit["official_file_limit"])
            self.assertLessEqual(limit["files"], limit["package_file_budget"])
            for path, digest in receipt["platform_adapter_sha256"][platform].items():
                self.assertEqual(digest, build.sha(self.delivery[path]))
        self.assertTrue(receipt["skill_upload_numeric_limit"].startswith("unknown"))

    def test_skill_entry_only_points_to_existing_zip_references(self):
        with zipfile.ZipFile(io.BytesIO(self.delivery["claude-skill.zip"])) as z:
            entry = z.read(build.SKILL + "/skill.md").decode()
            self.assertNotIn("knowledge.md", entry)
            references = set(re.findall(r"references/[A-Za-z0-9._/-]+", entry))
            self.assertGreater(len(references), 5)
            for path in references:
                self.assertIn(build.SKILL + "/" + path, z.namelist())

    def test_rs10_blocker_matches_receipt_and_does_not_reverse_image_pass(self):
        commit = self.manifest["source_commit_sha"]
        source = build.read_source(build.ROOT, commit,
                                   "research/experiments/2026-11-harness-r1/rs10/README.md").decode()
        self.assertIn("| 圖片負件 | PASS |", source)
        self.assertIn("跨對話工具", source)
        card = self.delivery["payload/methods/offline-comparison.md"].decode()
        reference = self.delivery["payload/rules-reference.md"].decode()
        self.assertIn("圖片負件 PASS", card)
        self.assertIn("跨對話歷史工具仍載入", card)
        self.assertNotIn("圖片工具讀包外失敗", card)
        self.assertNotIn("工具讀包外負件失敗", reference)
        self.assertIn("橫切紀律（全程有效，違反=退回）", reference)

    def test_scanner_rejects_values_without_echoing_them(self):
        forbidden = ["/" + "home/example/file", ".." + "/../secret"]
        for p in ("../secret", "/absolute", "a/../b", "a\\b", "a//b"):
            with self.subTest(path=p), self.assertRaises(ValueError):
                build.safe_path(p)
        samples = [forbidden[0], "harness-" + "r1-private", "gh" + "p_" + "x" * 32,
                   "https://example.test/?access_" + "token=" + "x" * 32,
                   "Bearer " + "x" * 32, "line\r\n"]
        for sample in samples:
            with self.subTest(kind=samples.index(sample)), self.assertRaises(ValueError) as error:
                build.check_text("input.md", sample.encode())
            self.assertNotIn(sample, str(error.exception))
        build.check_text("clean.md", "候選，沒有真實教訓。\n".encode())

    def test_readback_rejects_tamper_extra_file_and_symlink(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "delivery"
            build.write_delivery(self.delivery, out)
            self.assertEqual(build.verify_delivery(out)["status"], "VERIFIED_CANDIDATE")
            target = out / "payload/START-HERE.md"
            original = target.read_bytes()
            target.write_bytes(original + b"changed")
            with self.assertRaisesRegex(ValueError, "指紋不符"):
                build.verify_delivery(out)
            target.write_bytes(original)
            extra = out / "payload/unlisted.md"
            extra.write_text("unlisted")
            with self.assertRaisesRegex(ValueError, "未列檔"):
                build.verify_delivery(out)
            extra.unlink()
            extra.symlink_to(target)
            with self.assertRaisesRegex(ValueError, "symlink"):
                build.verify_delivery(out)
            with self.assertRaisesRegex(ValueError, "已存在"):
                build.write_delivery(self.delivery, out)

    def test_git_allowlist_ignores_unlisted_private_canary_and_rejects_drift(self):
        # 真實小 Git fixture：包外誘餌不進包；規則漂移及 Git symlink 拒絕。
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            subprocess.run(["git", "init", "-q", str(repo)], check=True)
            commit = self.manifest["source_commit_sha"]
            catalog = json.loads(build.read_source(build.ROOT, commit, build.PREFIX + "catalog.json"))
            paths = [e["path"] for e in catalog["sources"]] + [
                build.PREFIX + p for p in ("build.py", "catalog.json", "platform-limits.json", "official-sources.json")]
            paths += [build.PREFIX + "content/" + p for p in build.CONTENT]
            for path in paths:
                target = repo / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(build.read_source(build.ROOT, commit, path))
            canary = "PRIVATE_CANARY_NOT_AN_ORIGINAL_15"
            (repo / "unlisted-private.txt").write_text(canary)
            subprocess.run(["git", "-C", tmp, "add", "."], check=True)
            def commit_fixture():
                subprocess.run(["git", "-C", tmp, "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                                "-c", "commit.gpgsign=false", "commit", "-qm", "fixture"], check=True)
            commit_fixture()
            first = build.assemble(repo, "HEAD")
            self.assertFalse(any(canary.encode() in data for data in first.values()))
            (repo / "research/PLAYBOOK.md").write_text("changed rules\n")
            subprocess.run(["git", "-C", tmp, "add", "."], check=True)
            commit_fixture()
            with self.assertRaisesRegex(ValueError, "來源漂移"):
                build.assemble(repo, "HEAD")
            target = repo / "research/PLAYBOOK.md"
            target.unlink()
            target.symlink_to(repo / "unlisted-private.txt")
            subprocess.run(["git", "-C", tmp, "add", "."], check=True)
            commit_fixture()
            with self.assertRaisesRegex(ValueError, "普通檔案"):
                build.assemble(repo, "HEAD")


if __name__ == "__main__":
    unittest.main()
