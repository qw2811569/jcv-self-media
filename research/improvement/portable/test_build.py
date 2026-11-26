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
from unittest.mock import patch


HERE = Path(__file__).resolve().parent
# macOS 的暫存目錄在 /var → /private/var 這種 symlink 底下，製包工具會拒收；測試一律用實際路徑。
tempfile.tempdir = os.path.realpath(tempfile.gettempdir())
spec = importlib.util.spec_from_file_location("portable_build", HERE / "build.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


def fixture_commit(repo):
    subprocess.run(["git", "-C", str(repo), "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                    "-c", "commit.gpgsign=false", "commit", "-qm", "fixture"], check=True)


def retain_fixture_source(repo, version):
    subprocess.run(["git", "-C", str(repo), "update-ref", build.MAINLINE, "HEAD"], check=True)
    subprocess.run(["git", "-C", str(repo), "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                    "-c", "tag.gpgsign=false", "tag", "-a", f"portable-src/{version}-candidate",
                    "-m", "fixture source"], check=True)


class PortableBuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.temporary.cleanup)
        cls.repo = Path(cls.temporary.name)
        catalog = json.loads((HERE / "catalog.json").read_bytes())
        paths = [e["path"] for e in catalog["sources"]] + [
            build.PREFIX + p for p in ("build.py", "legacy-sources.json", "catalog.json",
                                      "platform-limits.json", "official-sources.json")]
        paths += [build.PREFIX + "content/" + build.content_source(p) for p in build.CONTENT]
        for path in paths:
            target = cls.repo / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((build.ROOT / path).read_bytes())
        subprocess.run(["git", "init", "-q", str(cls.repo)], check=True)
        subprocess.run(["git", "-C", str(cls.repo), "add", "."], check=True)
        fixture_commit(cls.repo)
        cls.revision = build.source_commit(cls.repo, "HEAD")
        retain_fixture_source(cls.repo, build.VERSION)
        cls.delivery = build.assemble(cls.repo, cls.revision)
        cls.manifest = json.loads(cls.delivery["payload/manifest.json"])

    def test_all_bytes_reproducible_across_timezone_and_umask(self):
        previous_tz = os.environ.get("TZ")
        mask = os.umask(0o077)
        try:
            os.environ["TZ"] = "Pacific/Honolulu"
            second = build.assemble(self.repo, self.revision)
        finally:
            os.umask(mask)
            if previous_tz is None:
                os.environ.pop("TZ", None)
            else:
                os.environ["TZ"] = previous_tz
        self.assertEqual(self.delivery, second)

    def test_worktree_candidate_cannot_be_verified_as_a_tagged_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "candidate"
            candidate = build.assemble(self.repo, self.revision, worktree_candidate=True)
            build.write_delivery(candidate, output)
            self.assertNotEqual(candidate["package.zip"], self.delivery["package.zip"])
            self.assertEqual(build.verify_delivery(output, self.repo, worktree_candidate=True)["files"], len(candidate))
            with self.assertRaisesRegex(ValueError, "工作樹候選"):
                build.verify_delivery(output, self.repo)

    def test_try_guide_names_the_version_it_ships_in(self):
        # 本人照操作卡念版號；寫死舊版號，收件端會判版本衝突退件。
        guide = self.delivery["payload/HOW-TO-TRY.md"].decode()
        self.assertEqual(set(re.findall(r"(\d+\.\d+\.\d+) candidate", guide)), {build.VERSION})
        self.assertGreaterEqual(guide.count(build.VERSION + " candidate"), 3)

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
        catalog = json.loads(build.read_source(self.repo, commit, build.PREFIX + "catalog.json"))
        reference = self.delivery["payload/rules-reference.md"].decode()
        self.assertEqual(len(commit), 40)
        for ex in catalog["excerpts"]:
            original = build.read_source(self.repo, commit, ex["path"]).decode().splitlines(keepends=True)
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

    def test_old_0_1_0_cards_stay_byte_identical_to_released_source(self):
        # RS-45：舊卡不改；以 0.1.2 已固定來源 tag 的 blob 為準。
        tag = build.LEGACY_SOURCES["0.1.2"]["source_commit_sha"]
        for method in ("preexisting-evidence", "offline-comparison", "reading-operations"):
            path = f"{build.PREFIX}content/methods/{method}.md"
            with self.subTest(method=method):
                self.assertEqual((build.ROOT / path).read_bytes(), build.read_source(build.ROOT, tag, path))
                self.assertIn(b"method_version: 0.1.0", (build.ROOT / path).read_bytes())

    def test_candidate_cards_have_pattern_sections_and_hard_stop_block_first(self):
        commit = self.manifest["source_commit_sha"]
        for method in self.manifest["method_ids_and_versions"]:
            card = self.delivery[f"payload/methods/{method['id']}.md"].decode()
            with self.subTest(method=method["id"]):
                version = "0.2.2-candidate" if method["id"] == "industry-map" else "0.2.0-candidate"
                self.assertEqual(method["version"], version)
                source = build.read_source(self.repo, commit, build.PREFIX + "content/"
                                           + build.content_source(f"methods/{method['id']}.md")).decode()
                self.assertEqual(card, source.replace("{{SOURCE_COMMIT}}", commit))
                body = card.split("---", 2)[2]
                headings = re.findall(r"^## (.+)$", body, re.M)
                self.assertEqual(headings[0], "先做這段：必讀、停止、必答")
                for needed in ("作用力（為什麼會拉扯）", "失敗樣態與反例（只取真實紀錄）",
                               "驗證（交回後怎麼查）", "與其他卡的關係"):
                    self.assertIn(needed, headings)
                first = body.split("\n## ", 2)[1]
                self.assertIn("**停止條件", first)
                self.assertIn("**必讀", first)
                self.assertLess(len(first), 900, "開頭必讀／停止段要短")

    def test_candidate_card_evidence_paths_are_fingerprinted_sources(self):
        # 失敗樣態引用的 repo 文件都要在 catalog 來源清單內，才受來源漂移 gate 保護。
        commit = self.manifest["source_commit_sha"]
        catalog = json.loads(build.read_source(self.repo, commit, build.PREFIX + "catalog.json"))
        listed = {e["path"] for e in catalog["sources"]}
        for method in self.manifest["method_ids_and_versions"]:
            card = self.delivery[f"payload/methods/{method['id']}.md"].decode()
            cited = set(re.findall(r"`(research/[^`\s]+\.md)`", card))
            cited |= {"research/experiments/2026-11-harness-r1/" + p
                      for p in re.findall(r"`(rs1[0-4]/README\.md)`", card)}
            with self.subTest(method=method["id"]):
                # 地圖卡的內容權威在 P4，官方法規另附公開連結。
                if method["id"] != "industry-map":
                    self.assertTrue(cited)
                self.assertLessEqual(cited, listed)

    def test_feedback_is_original_design_schema_with_only_candidate(self):
        text = self.delivery["payload/output-template.md"].decode()
        feedback = json.loads(text.split("```json\n")[1].split("```", 1)[0])
        self.assertEqual(feedback["items"][0]["status"], "candidate")
        self.assertEqual(feedback["backend_version"], "unknown")
        self.assertTrue(feedback["items"][0]["requires_dev_recheck"])
        self.assertEqual(feedback["usage"]["cost"], "unknown")
        design = build.read_source(self.repo, self.manifest["source_commit_sha"],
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
        source = build.read_source(self.repo, commit,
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
            self.assertEqual(build.verify_delivery(out, self.repo)["status"], "VERIFIED_CANDIDATE")
            target = out / "payload/START-HERE.md"
            original = target.read_bytes()
            target.write_bytes(original + b"changed")
            with self.assertRaisesRegex(ValueError, "指紋不符"):
                build.verify_delivery(out, self.repo)
            target.write_bytes(original)
            extra = out / "payload/unlisted.md"
            extra.write_text("unlisted")
            with self.assertRaisesRegex(ValueError, "未列檔"):
                build.verify_delivery(out, self.repo)
            extra.unlink()
            extra.symlink_to(target)
            with self.assertRaisesRegex(ValueError, "symlink"):
                build.verify_delivery(out, self.repo)
            with self.assertRaisesRegex(ValueError, "已存在"):
                build.write_delivery(self.delivery, out)

    def test_git_allowlist_ignores_unlisted_private_canary_and_rejects_drift(self):
        # 真實小 Git fixture：包外誘餌不進包；規則漂移及 Git symlink 拒絕。
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            subprocess.run(["git", "init", "-q", str(repo)], check=True)
            commit = self.manifest["source_commit_sha"]
            catalog = json.loads(build.read_source(self.repo, commit, build.PREFIX + "catalog.json"))
            paths = [e["path"] for e in catalog["sources"]] + [
                build.PREFIX + p for p in ("build.py", "legacy-sources.json", "catalog.json", "platform-limits.json", "official-sources.json")]
            paths += [build.PREFIX + "content/" + build.content_source(p) for p in build.CONTENT]
            for path in paths:
                target = repo / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(build.read_source(self.repo, commit, path))
            canary = "PRIVATE_CANARY_NOT_AN_ORIGINAL_15"
            (repo / "unlisted-private.txt").write_text(canary)
            subprocess.run(["git", "-C", tmp, "add", "."], check=True)
            fixture_commit(repo)
            retain_fixture_source(repo, build.VERSION)
            first = build.assemble(repo, "HEAD")
            self.assertFalse(any(canary.encode() in data for data in first.values()))
            (repo / "research/PLAYBOOK.md").write_text("changed rules\n")
            subprocess.run(["git", "-C", tmp, "add", "."], check=True)
            fixture_commit(repo)
            retain_fixture_source(repo, "0.1.4")
            with patch.object(build, "VERSION", "0.1.4"), self.assertRaisesRegex(ValueError, "來源漂移"):
                build.assemble(repo, "HEAD")
            target = repo / "research/PLAYBOOK.md"
            target.unlink()
            target.symlink_to(repo / "unlisted-private.txt")
            subprocess.run(["git", "-C", tmp, "add", "."], check=True)
            fixture_commit(repo)
            retain_fixture_source(repo, "0.1.5")
            with patch.object(build, "VERSION", "0.1.5"), self.assertRaisesRegex(ValueError, "普通檔案"):
                build.assemble(repo, "HEAD")


class SourceRetentionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name)
        subprocess.run(["git", "init", "-q", str(self.repo)], check=True)
        (self.repo / "marker").write_text("mainline")
        subprocess.run(["git", "-C", str(self.repo), "add", "."], check=True)
        fixture_commit(self.repo)
        self.commit = build.source_commit(self.repo, "HEAD")

    def test_mainline_and_annotated_tag_allow_build_source(self):
        retain_fixture_source(self.repo, build.VERSION)
        self.assertEqual(build.check_source(self.repo, "HEAD", build.VERSION), self.commit)

    def test_tagged_source_reachable_only_from_origin_main(self):
        old_ref = "refs/remotes/origin/research/entry-20261112"
        build.git(self.repo, "update-ref", old_ref, self.commit)
        (self.repo / "marker").write_text("main-only source")
        build.git(self.repo, "add", "marker")
        fixture_commit(self.repo)
        source = build.source_commit(self.repo, "HEAD")
        build.git(self.repo, "update-ref", "refs/remotes/origin/main", source)
        build.git(self.repo, "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                  "-c", "tag.gpgsign=false", "tag", "-a", f"portable-src/{build.VERSION}-candidate",
                  "-m", "main-only fixture source", source)
        with self.assertRaises(subprocess.CalledProcessError) as not_ancestor:
            build.git(self.repo, "merge-base", "--is-ancestor", source, old_ref)
        self.assertEqual(not_ancestor.exception.returncode, 1)
        self.assertEqual(build.check_source(self.repo, source, build.VERSION), source)

    def test_missing_commit_gives_clear_error_in_build_and_verify(self):
        with self.assertRaisesRegex(ValueError, "來源 commit 不可達或不存在"):
            build.assemble(self.repo, "a" * 40)
        output = self.repo / "delivery"
        output.mkdir()
        (output / "release-receipt.json").write_bytes(build.encoded({
            "source_commit_sha": "a" * 40, "package_version": build.VERSION}))
        with self.assertRaisesRegex(ValueError, "來源 commit 不可達或不存在"):
            build.verify_delivery(output, self.repo)

    def test_task_only_source_rejected_even_with_annotated_tag(self):
        retain_fixture_source(self.repo, build.VERSION)
        (self.repo / "marker").write_text("task")
        subprocess.run(["git", "-C", str(self.repo), "add", "."], check=True)
        fixture_commit(self.repo)
        version = "9.0.0"
        subprocess.run(["git", "-C", str(self.repo), "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                        "-c", "tag.gpgsign=false", "tag", "-a", f"portable-src/{version}-candidate",
                        "-m", "task source"], check=True)
        with patch.object(build, "VERSION", version), self.assertRaisesRegex(ValueError, "不在研究主線可達歷史"):
            build.assemble(self.repo, "HEAD")
        output = self.repo / "delivery"
        output.mkdir()
        (output / "release-receipt.json").write_bytes(build.encoded({
            "source_commit_sha": build.source_commit(self.repo, "HEAD"), "package_version": version}))
        with patch.object(build, "VERSION", version), self.assertRaisesRegex(ValueError, "不在研究主線可達歷史"):
            build.verify_delivery(output, self.repo)

    def test_missing_lightweight_and_mismatched_tags_rejected(self):
        with self.assertRaisesRegex(ValueError, "缺少來源 annotated tag"):
            build.check_source(self.repo, "HEAD", build.VERSION)
        subprocess.run(["git", "-C", str(self.repo), "-c", "tag.gpgsign=false", "tag",
                        "portable-src/8.0.0-candidate"], check=True)
        with self.assertRaisesRegex(ValueError, "必須是 annotated tag"):
            build.check_source(self.repo, "HEAD", "8.0.0")
        retain_fixture_source(self.repo, build.VERSION)
        (self.repo / "marker").write_text("later")
        subprocess.run(["git", "-C", str(self.repo), "add", "."], check=True)
        fixture_commit(self.repo)
        with self.assertRaisesRegex(ValueError, "tag 與來源 commit 不符"):
            build.check_source(self.repo, "HEAD", build.VERSION)

    def test_replaced_legacy_tag_object_rejected(self):
        retain_fixture_source(self.repo, build.VERSION)
        record = {build.VERSION: {"source_commit_sha": self.commit, "tag_object_sha": "0" * 40}}
        with patch.object(build, "LEGACY_SOURCES", record), self.assertRaisesRegex(ValueError, "tag 物件指紋不符"):
            build.check_source(self.repo, "HEAD", build.VERSION, historical=True)

    def test_every_published_release_rebuilds_from_pinned_historical_builder(self):
        releases = HERE / "releases"
        self.assertEqual({p.parent.name.removesuffix("-candidate") for p in releases.glob("*/release-receipt.json")},
                         set(build.LEGACY_SOURCES))
        for version, entry in build.LEGACY_SOURCES.items():
            with self.subTest(version=version):
                self.assertEqual(entry["tag"], f"portable-src/{version}-candidate")
                result = build.verify_delivery(releases / f"{version}-candidate", build.ROOT)
                self.assertEqual(result["status"], "VERIFIED_CANDIDATE")


if __name__ == "__main__":
    unittest.main()
