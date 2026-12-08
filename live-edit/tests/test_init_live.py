"""live-edit/init_live.py 測試：用合成來源 repo 與本機 bare remote，不碰真資料、不連網。"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TOOL_DIR = Path(__file__).resolve().parents[1]
INIT = TOOL_DIR / "init_live.py"

ENV = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "TMPDIR") if k in os.environ}
ENV.update(GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")


def sh(*args, cwd=None, check=True):
    p = subprocess.run(list(args), cwd=cwd, capture_output=True, env=ENV)
    if check and p.returncode != 0:
        raise AssertionError(f"{args}: {p.stderr.decode()}")
    return p.stdout.decode().strip()


def run_init(*args):
    p = subprocess.run([sys.executable, str(INIT), *args], capture_output=True, env=ENV)
    return p.returncode, json.loads(p.stdout)


SOURCE_FILES = {
    "stock-reports/2026-07-19-wafer-silicon-sector/report.html": "<html>wafer</html>",
    "stock-reports/2026-07-19-wafer-silicon-sector/render.mjs": "console.log(1)",
    "stock-reports/2026-07-19-wafer-silicon-sector/.gitignore": ".blameprompt/\n",
    "stock-reports/2026-07-19-wafer-silicon-sector/assets/wafer-1.jpg": "jpg",
    "stock-reports/2026-07-19-wafer-silicon-sector/exports/page-01.png": "png",
    "stock-reports/2026-07-19-wafer-silicon-sector/exports/矽晶圓四雄-族群完整研究.pdf": "%PDF-",
    "stock-reports/2026-07-19-wafer-silicon-sector/social/post.html": "<html>post</html>",
    "stock-reports/2026-07-19-wafer-silicon-sector/social/render-post.mjs": "x",
    "stock-reports/2026-07-19-wafer-silicon-sector/corpus/sector-overview.md": "# notes",
    "stock-reports/2026-07-19-wafer-silicon-sector/corpus/pipeline/data.json": "{}",
    "stock-reports/2026-07-19-wafer-silicon-sector/corpus/dcf/6488_DCF.xlsx": "xlsx",
    "stock-reports/2026-08-09-x/report.template.html": "{{X}}",
    "stock-reports/2026-08-09-x/report.html": "<html>x</html>",
    "stock-reports/feigu/a.pdf": "%PDF-",
    "podcast/ep1/draft.md": "podcast",
    "package.json": "{}",
}


class _Fixture(unittest.TestCase):
    """合成來源 repo、本機 bare remote 與共用小工具；本身沒有測試。"""
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="jcv-live-init-")
        base = Path(self.tmp.name).resolve()
        self.base = base
        self.src = base / "src"
        self.src.mkdir()
        sh("git", "init", "-q", "-b", "main", cwd=self.src)
        for rel, text in SOURCE_FILES.items():
            p = self.src / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text, encoding="utf-8")
        os.symlink("../../package.json", self.src / "stock-reports/feigu/link.md")
        sh("git", "add", "-A", cwd=self.src)
        sh("git", "commit", "-q", "-m", "init", cwd=self.src)
        self.sha = sh("git", "rev-parse", "HEAD", cwd=self.src)
        # 模擬 GitHub：bare remote 只有 main
        self.remote = base / "remote.git"
        sh("git", "clone", "-q", "--bare", str(self.src), str(self.remote))
        (self.src / "untracked-secret.txt").write_text("nope", encoding="utf-8")
        self.root = base / "live" / "self-media"

    def tearDown(self):
        self.tmp.cleanup()

    def ops_config(self, visibility="PRIVATE", url=None, protocols=("file",)):
        cfg = {"sync": {"allowed_protocols": list(protocols),
                        "visibility_command": [sys.executable, "-c", f"print({visibility!r})"],
                        "repos": {"self-media": {"remote_name": "live-github", "remote_url": url or str(self.remote),
                                                 "github_repo": "qw2811569/jcv-self-media"}}}}
        path = self.base / f"ops-config-{visibility}-{len(list(self.base.glob('ops-config-*')))}.json"
        path.write_text(json.dumps(cfg), encoding="utf-8")
        return path

    def add_ops_remote(self, url=None):
        sh("git", "remote", "add", "live-github", url or str(self.remote), cwd=self.root)

    def verify(self, *extra, approved=None):
        return run_init("verify", "--content-root", str(self.root), "--source-repo", str(self.src),
                        "--approved-sha", approved or self.sha, *extra)

    def init(self, root=None, *extra):
        return run_init("init", "--source-repo", str(self.src), "--ref", "main", "--main-ref", "main",
                        "--content-root", str(root or self.root), *extra)

class InitLiveTests(_Fixture):
    def test_plan_selects_sources_and_skips_code(self):
        rc, out = run_init("plan", "--source-repo", str(self.src), "--ref", "main", "--main-ref", "main", "--full")
        self.assertEqual(rc, 0, out)
        paths = {f["live_path"] for f in out["files"]}
        self.assertIn("stock-reports/2026-07-19-wafer-silicon-sector/report.html", paths)
        self.assertIn("stock-reports/2026-07-19-wafer-silicon-sector/social/post.html", paths)
        self.assertIn("stock-reports/2026-07-19-wafer-silicon-sector/corpus/dcf/6488_DCF.xlsx", paths)
        self.assertIn("stock-reports/feigu/a.pdf", paths)
        for bad in ("render.mjs", "render-post.mjs", ".gitignore", "pipeline/data.json", "report.template.html", "link.md"):
            self.assertFalse(any(p.endswith(bad) for p in paths), bad)
        self.assertFalse(any(p.startswith("podcast/") or p == "package.json" for p in paths))
        self.assertIn("stock-reports/feigu/link.md", out["excluded"]["not-regular-file"]["paths"])
        for f in out["files"]:
            self.assertEqual(f["source_path"], f["live_path"])

    def test_init_push_sync_undo_and_refusals(self):
        rc, out = self.init(None, "--test-bare-remote", str(self.remote), "--receipt", str(self.base / "receipt.json"), "--expect-sha", self.sha)
        self.assertEqual(rc, 0, out)
        receipt = json.loads((self.base / "receipt.json").read_text())
        self.assertEqual(receipt["source_main"], self.sha)
        tracked = sh("git", "-c", "core.quotepath=false", "ls-files", cwd=self.root).splitlines()
        self.assertIn("LIVE-GUIDE.md", tracked)
        self.assertNotIn("untracked-secret.txt", tracked)
        self.assertEqual(sorted(tracked), sorted([f["live_path"] for f in receipt["files"]] + ["LIVE-GUIDE.md"]))
        self.assertEqual(sh("git", "rev-parse", "refs/heads/live", cwd=self.remote), out["initial_commit"])
        self.assertEqual(sh("git", "rev-parse", "refs/heads/main", cwd=self.remote), self.sha, "main 不得被動")
        self.assertEqual(sh("git", "rev-list", "--count", "HEAD", cwd=self.root), "1")
        self.assertEqual(list((self.root / ".git" / "hooks").iterdir()), [])

        # 一筆改稿＋Ops 式普通 push
        report = self.root / "stock-reports/2026-07-19-wafer-silicon-sector/report.html"
        report.write_text("<html>wafer v2</html>", encoding="utf-8")
        sh("git", "commit", "-qam", "edit title", cwd=self.root)
        self.add_ops_remote()
        cfg = self.ops_config()
        rc, v = self.verify("--ops-config", str(cfg))
        self.assertEqual((rc, v["local_root_tree"], v["remote_live"]["status"]), (0, "match", "verified"), v)
        self.assertTrue(v["remote_live"]["relation"].startswith("behind-local"))
        sh("git", "push", "-q", str(self.remote), "live:live", cwd=self.root)
        rc, v = self.verify("--ops-config", str(cfg))
        self.assertEqual((rc, v["remote_live"]["relation"], v["remote_live"]["sha"]), (0, "up-to-date", v["head"]))

        # 取回前一版
        sh("git", "revert", "--no-edit", "HEAD", cwd=self.root)
        self.assertEqual(report.read_text(encoding="utf-8"), "<html>wafer</html>")

        # 重做 init：本地已有內容 → 拒絕，內容不變
        rc, out2 = self.init()
        self.assertEqual((rc, out2["error"]), (1, "content_root_not_empty"))
        self.assertEqual(report.read_text(encoding="utf-8"), "<html>wafer</html>")

        # 換一個空根但遠端已有 live → 拒絕，遠端 live 不變
        before = sh("git", "rev-parse", "refs/heads/live", cwd=self.remote)
        rc, out3 = self.init(self.base / "other-root", "--test-bare-remote", str(self.remote))
        self.assertEqual((rc, out3["error"]), (1, "remote_live_exists"))
        self.assertFalse((self.base / "other-root").exists())
        self.assertEqual(sh("git", "rev-parse", "refs/heads/live", cwd=self.remote), before)

        # 開發端收回：diff 只報映射路徑上的變化
        sh("git", "fetch", "-q", str(self.remote), "live:refs/remotes/origin/live", cwd=self.src)
        rc, d = run_init("diff", "--source-repo", str(self.src), "--live-ref", "origin/live", "--approved-sha", self.sha)
        self.assertEqual(rc, 0, d)
        self.assertEqual(d["modified"], ["stock-reports/2026-07-19-wafer-silicon-sector/report.html"])
        self.assertEqual(d["deleted_in_live"], [])
        self.assertEqual(sh("git", "rev-parse", "main", cwd=self.src), self.sha)

    def test_diverged_remote_detected(self):
        rc, out = self.init(None, "--test-bare-remote", str(self.remote))
        self.assertEqual(rc, 0, out)
        other = self.base / "other-clone"
        sh("git", "clone", "-q", "-b", "live", str(self.remote), str(other))
        (other / "LIVE-GUIDE.md").write_text("changed elsewhere\n", encoding="utf-8")
        sh("git", "commit", "-qam", "remote edit", cwd=other)
        sh("git", "push", "-q", "origin", "live", cwd=other)
        (self.root / "LIVE-GUIDE.md").write_text("changed locally\n", encoding="utf-8")
        sh("git", "commit", "-qam", "local edit", cwd=self.root)
        self.add_ops_remote()
        rc, v = self.verify("--ops-config", str(self.ops_config()))
        self.assertEqual((rc, v["error"], v["local_root_tree"]), (1, "remote_commit_unknown", "match"), v)
        sh("git", "fetch", "-q", "live-github", "live:refs/remotes/live-github/live", cwd=self.root)
        rc, v = self.verify("--ops-config", str(self.ops_config()))
        self.assertEqual((rc, v["error"]), (1, "diverged"), v)
        p = subprocess.run(["git", "push", str(self.remote), "live:live"], cwd=self.root, capture_output=True, env=ENV)
        self.assertNotEqual(p.returncode, 0, "普通 push 必須被拒")
        self.assertEqual(sh("git", "log", "-1", "--format=%s", cwd=self.root), "local edit")

    def test_ref_must_be_in_main(self):
        sh("git", "checkout", "-q", "-b", "feature", cwd=self.src)
        (self.src / "stock-reports/feigu/b.md").write_text("x", encoding="utf-8")
        sh("git", "add", "-A", cwd=self.src)
        sh("git", "commit", "-qm", "feature", cwd=self.src)
        rc, out = run_init("init", "--source-repo", str(self.src), "--ref", "feature", "--main-ref", "main", "--content-root", str(self.root))
        self.assertEqual((rc, out["error"]), (1, "source_not_in_main"))
        self.assertFalse(self.root.exists())

    def test_expect_sha_mismatch(self):
        rc, out = self.init(None, "--expect-sha", "0" * 40)
        self.assertEqual((rc, out["error"]), (1, "sha_mismatch"))
        self.assertFalse(self.root.exists())

    def test_receipt_and_root_overlap_refused(self):
        rc, out = self.init(None, "--receipt", str(self.root / "r.json"))
        self.assertEqual(out["error"], "bad_receipt_path")
        rc, out = self.init(self.src / "live")
        self.assertEqual(out["error"], "bad_content_root")
        rc, out = self.init(None, "--receipt", str(self.src / "receipt.json"))
        self.assertEqual(out["error"], "bad_receipt_path", "收據不得寫進來源 repo")
        rc, out = self.init(None, "--receipt", str(TOOL_DIR / "receipt.json"))
        self.assertEqual(out["error"], "bad_receipt_path", "收據不得寫進工具目錄")
        self.assertFalse(self.root.exists())

    def test_symlinked_root_or_ancestor_refused(self):
        target = self.base / "elsewhere"
        target.mkdir()
        link = self.base / "link-root"
        link.symlink_to(target, target_is_directory=True)
        rc, out = self.init(link)
        self.assertEqual((rc, out["error"]), (1, "bad_content_root"))
        rc, out = self.init(link / "self-media")
        self.assertEqual((rc, out["error"]), (1, "bad_content_root"))
        self.assertEqual(list(target.iterdir()), [])
        receipt_link = self.base / "r-link.json"
        receipt_link.symlink_to(self.base / "r-target.json")
        rc, out = self.init(None, "--receipt", str(receipt_link))
        self.assertEqual(out["error"], "bad_receipt_path")
        self.assertFalse(self.root.exists())

    def test_production_remote_refused(self):
        for remote in ("https://github.com/qw2811569/jcv-self-media.git", "git@github.com:x/y.git", "relative/path", str(self.src)):
            rc, out = self.init(None, "--test-bare-remote", remote)
            self.assertEqual((rc, out["error"]), (1, "test_remote_only"), remote)
            self.assertFalse(self.root.exists())

    def test_hostile_git_config_does_not_change_first_tree(self):
        evil = self.base / "evil.gitconfig"
        evil.write_text("[core]\n\tautocrlf = true\n\teol = crlf\n\thooksPath = /nonexistent\n[filter \"x\"]\n\tclean = sed s/a/b/\n", encoding="utf-8")
        crlf = self.src / "stock-reports/2026-07-19-wafer-silicon-sector/corpus/crlf.md"
        crlf.write_bytes(b"line a\r\nline b\n")
        sh("git", "add", "-A", cwd=self.src)
        sh("git", "commit", "-qm", "crlf", cwd=self.src)
        env = dict(ENV, GIT_CONFIG_GLOBAL=str(evil))
        p = subprocess.run([sys.executable, str(INIT), "init", "--source-repo", str(self.src), "--ref", "main", "--main-ref", "main",
                            "--content-root", str(self.root)], capture_output=True, env=env)
        self.assertEqual(p.returncode, 0, p.stdout)
        rel = "stock-reports/2026-07-19-wafer-silicon-sector/corpus/crlf.md"
        self.assertEqual(sh("git", "rev-parse", f"HEAD:{rel}", cwd=self.root), sh("git", "rev-parse", f"main:{rel}", cwd=self.src))
        self.assertEqual((self.root / rel).read_bytes(), b"line a\r\nline b\n")

    def test_verify_rejects_tampered_root_but_accepts_later_edits(self):
        rc, out = self.init()
        self.assertEqual(rc, 0, out)
        verify = lambda: self.verify()
        (self.root / "LIVE-GUIDE.md").write_text("edited later\n", encoding="utf-8")
        sh("git", "commit", "-qam", "later edit", cwd=self.root)
        rc, v = verify()
        self.assertEqual((rc, v.get("local_root_tree"), v["remote_live"]["status"]), (0, "match", "not_checked"), v)
        # 偽造根提交：同樣的標記、不同內容
        report = self.root / "stock-reports/2026-07-19-wafer-silicon-sector/report.html"
        report.write_text("<html>tampered</html>", encoding="utf-8")
        sh("git", "add", "-A", cwd=self.root)
        tree = sh("git", "write-tree", cwd=self.root)
        msg = sh("git", "log", "-1", "--format=%B", out["initial_commit"], cwd=self.root)
        fake = subprocess.run(["git", "commit-tree", tree, "-F", "-"], cwd=self.root, input=msg.encode(), capture_output=True, env=ENV).stdout.decode().strip()
        sh("git", "update-ref", "refs/heads/live", fake, cwd=self.root)
        rc, v = verify()
        self.assertEqual((rc, v["error"]), (1, "tree_mismatch"))

    def test_default_content_root_and_symlink_verify_rejected(self):
        sys.path.insert(0, str(TOOL_DIR))
        import init_live  # noqa: E402
        self.assertEqual(init_live.DEFAULT_CONTENT_ROOT, "/Volumes/JCV-Projects/runtime/live-edit/content/self-media")
        env = dict(ENV, JCV_LIVE_CONTENT_ROOT=str(self.root))
        p_init = subprocess.run(
            [sys.executable, str(INIT), "init", "--source-repo", str(self.src), "--ref", "main", "--main-ref", "main"],
            capture_output=True,
            env=env,
        )
        self.assertEqual(p_init.returncode, 0, p_init.stdout)
        p_verify = subprocess.run(
            [sys.executable, str(INIT), "verify", "--source-repo", str(self.src), "--approved-sha", self.sha],
            capture_output=True,
            env=env,
        )
        self.assertEqual(p_verify.returncode, 0, p_verify.stdout)
        self.assertEqual(json.loads(p_verify.stdout)["local_root_tree"], "match")
        link = self.base / "link-content-root"
        link.symlink_to(self.root, target_is_directory=True)
        rc, out = run_init("verify", "--content-root", str(link), "--source-repo", str(self.src), "--approved-sha", self.sha)
        self.assertEqual((rc, out["error"]), (1, "bad_content_root"))


if __name__ == "__main__":
    unittest.main()


class ApprovedAndRemoteTests(_Fixture):
    """r2：核准來源 SHA 由 HA 外部指定；遠端 live 只走 Ops 設定的專用唯讀查證。"""

    def test_internally_consistent_unapproved_version_rejected(self):
        # 來源上另一版（也在 main 上），用它起一個內部完全一致的內容根
        (self.src / "stock-reports/2026-07-19-wafer-silicon-sector/report.html").write_text("<html>v2</html>", encoding="utf-8")
        sh("git", "commit", "-qam", "v2", cwd=self.src)
        other_sha = sh("git", "rev-parse", "HEAD", cwd=self.src)
        rc, out = run_init("init", "--source-repo", str(self.src), "--ref", other_sha, "--main-ref", "main",
                           "--content-root", str(self.root))
        self.assertEqual(rc, 0, out)
        rc, v = self.verify(approved=other_sha)
        self.assertEqual((rc, v["local_root_tree"]), (0, "match"), "對它自己的 SHA 是一致的")
        rc, v = self.verify(approved=self.sha)
        self.assertEqual((rc, v["error"]), (1, "source_not_approved"), v)
        rc, v = self.verify(approved="1234")
        self.assertEqual(v["error"], "bad_approved_sha")
        rc, d = run_init("diff", "--source-repo", str(self.src), "--live-ref", "main", "--approved-sha", self.sha)
        self.assertEqual(rc, 1)

    def test_root_with_approved_trailer_but_other_tree_rejected(self):
        rc, out = self.init()
        self.assertEqual(rc, 0, out)
        (self.root / "stock-reports/feigu/a.pdf").write_bytes(b"%PDF-other")
        sh("git", "add", "-A", cwd=self.root)
        tree = sh("git", "write-tree", cwd=self.root)
        msg = sh("git", "log", "-1", "--format=%B", out["initial_commit"], cwd=self.root)
        fake = subprocess.run(["git", "commit-tree", tree, "-F", "-"], cwd=self.root, input=msg.encode(), capture_output=True, env=ENV).stdout.decode().strip()
        sh("git", "update-ref", "refs/heads/live", fake, cwd=self.root)
        rc, v = self.verify()
        self.assertEqual((rc, v["error"]), (1, "tree_mismatch"))

    def test_remote_checks_fail_closed(self):
        rc, out = self.init(None, "--test-bare-remote", str(self.remote))
        self.assertEqual(rc, 0, out)
        # 沒加專用 remote → mapping_mismatch
        rc, v = self.verify("--ops-config", str(self.ops_config()))
        self.assertEqual((rc, v["error"], v["local_root_tree"]), (1, "mapping_mismatch", "match"))
        self.add_ops_remote()
        rc, v = self.verify("--ops-config", str(self.ops_config(visibility="PUBLIC")))
        self.assertEqual((rc, v["error"]), (1, "remote_not_private"))
        rc, v = self.verify("--ops-config", str(self.ops_config(protocols=("ssh", "https"))))
        self.assertEqual((rc, v["error"]), (1, "mapping_mismatch"))
        rc, v = self.verify("--ops-config", str(self.ops_config(url="https://github.com/OWNER/x.git")))
        self.assertEqual((rc, v["error"]), (1, "mapping_unclear"))
        bad_vis = self.ops_config()
        cfg = json.loads(bad_vis.read_text())
        cfg["sync"]["visibility_command"] = [sys.executable, "-c", "import sys; sys.exit(1)"]
        bad_vis.write_text(json.dumps(cfg))
        rc, v = self.verify("--ops-config", str(bad_vis))
        self.assertEqual((rc, v["error"]), (1, "visibility_unknown"))
        rc, v = self.verify("--ops-config", str(self.ops_config()))
        self.assertEqual((rc, v["remote_live"]["status"], v["remote_live"]["relation"]), (0, "verified", "up-to-date"))
        # 遠端刪掉 live → live_missing；遠端整個不見 → remote_unreachable
        sh("git", "update-ref", "-d", "refs/heads/live", cwd=self.remote)
        rc, v = self.verify("--ops-config", str(self.ops_config()))
        self.assertEqual((rc, v["error"]), (1, "live_missing"))
        self.remote.rename(self.base / "gone.git")
        rc, v = self.verify("--ops-config", str(self.ops_config()))
        self.assertEqual((rc, v["error"]), (1, "remote_unreachable"))

    def test_case_alias_overlap(self):
        alias = Path(str(self.src.parent / self.src.name.upper()))
        if not (alias.exists() and os.path.samefile(alias, self.src)):
            self.skipTest("這個暫存目錄所在的檔案系統分大小寫，大小寫別名本來就是不同目錄")
        rc, out = self.init(alias / "live")
        self.assertEqual((rc, out["error"]), (1, "bad_content_root"))
        rc, out = self.init(None, "--receipt", str(alias / "receipt.json"))
        self.assertEqual((rc, out["error"]), (1, "bad_receipt_path"))
        self.assertFalse(self.root.exists())

    def test_unborn_tail_alias_overlap(self):
        root = self.base / "NewRoot" / "self-media"
        rc, out = self.init(root, "--receipt", str(self.base / "newroot" / "SELF-MEDIA" / "r.json"))
        self.assertEqual((rc, out["error"]), (1, "bad_receipt_path"))
        self.assertFalse((self.base / "NewRoot").exists())


class RootOidTests(_Fixture):
    """HA 裁決第 3 項：根 OID 只由 Git 決定，提交訊息不能覆寫；只解析明列的標記名稱。"""

    def fake_root(self, out, extra_lines):
        """以竄改過的 tree 做一個新根提交，訊息沿用真根的標記並加上 extra_lines。真根仍掛在 ref 上（物件存在）。"""
        genuine = out["initial_commit"]
        sh("git", "update-ref", "refs/keep/genuine", genuine, cwd=self.root)
        (self.root / "stock-reports/feigu/a.pdf").write_bytes(b"%PDF-tampered")
        sh("git", "add", "-A", cwd=self.root)
        tree = sh("git", "write-tree", cwd=self.root)
        msg = sh("git", "log", "-1", "--format=%B", genuine, cwd=self.root) + "\n" + "\n".join(extra_lines) + "\n"
        fake = subprocess.run(["git", "commit-tree", tree, "-F", "-"], cwd=self.root, input=msg.encode(),
                              capture_output=True, env=ENV).stdout.decode().strip()
        sh("git", "update-ref", "refs/heads/live", fake, cwd=self.root)
        return genuine, fake

    def test_message_root_field_cannot_redirect_check(self):
        rc, out = self.init()
        self.assertEqual(rc, 0, out)
        genuine, fake = self.fake_root(out, [f"root: {out['initial_commit']}", f"Root: {out['initial_commit']}"])
        rc, v = self.verify()
        self.assertEqual((rc, v["error"]), (1, "tree_mismatch"), "要核真正的根（fake），不是訊息裡寫的 genuine")

    def test_genuine_root_reports_git_oid(self):
        rc, out = self.init()
        rc, v = self.verify()
        self.assertEqual((rc, v["root_commit"]), (0, out["initial_commit"]))

    def test_unrelated_same_name_fields_in_later_commit_ignored(self):
        rc, out = self.init()
        self.assertEqual(rc, 0, out)
        (self.root / "LIVE-GUIDE.md").write_text("later edit\n", encoding="utf-8")
        sh("git", "add", "-A", cwd=self.root)
        msg = f"手改\n\nroot: {'0' * 40}\nSource-Main: {'1' * 40}\nSource-Repo: other\n"
        subprocess.run(["git", "commit", "-q", "-F", "-"], cwd=self.root, input=msg.encode(), env=ENV, check=True)
        rc, v = self.verify()
        self.assertEqual((rc, v["local_root_tree"], v["root_commit"]), (0, "match", out["initial_commit"]), v)

    def test_duplicate_trailer_in_root_rejected(self):
        rc, out = self.init()
        genuine, fake = self.fake_root(out, [f"Source-Main: {'2' * 40}"])
        rc, v = self.verify()
        self.assertEqual((rc, v["error"]), (1, "bad_root_commit"))
