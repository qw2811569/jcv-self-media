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


class InitLiveTests(unittest.TestCase):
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

    def init(self, root=None, *extra):
        return run_init("init", "--source-repo", str(self.src), "--ref", "main", "--main-ref", "main",
                        "--content-root", str(root or self.root), *extra)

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
        rc, out = self.init(None, "--push-remote", str(self.remote), "--receipt", str(self.base / "receipt.json"), "--expect-sha", self.sha)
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
        rc, v = run_init("verify", "--content-root", str(self.root), "--remote", str(self.remote))
        self.assertEqual((rc, v["push"]), (0, "fast-forward"), v)
        sh("git", "push", "-q", str(self.remote), "live:live", cwd=self.root)
        rc, v = run_init("verify", "--content-root", str(self.root), "--remote", str(self.remote))
        self.assertEqual(v["push"], "up-to-date")

        # 取回前一版
        sh("git", "revert", "--no-edit", "HEAD", cwd=self.root)
        self.assertEqual(report.read_text(encoding="utf-8"), "<html>wafer</html>")

        # 重做 init：本地已有內容 → 拒絕，內容不變
        rc, out2 = self.init()
        self.assertEqual((rc, out2["error"]), (1, "content_root_not_empty"))
        self.assertEqual(report.read_text(encoding="utf-8"), "<html>wafer</html>")

        # 換一個空根但遠端已有 live → 拒絕，遠端 live 不變
        before = sh("git", "rev-parse", "refs/heads/live", cwd=self.remote)
        rc, out3 = self.init(self.base / "other-root", "--push-remote", str(self.remote))
        self.assertEqual((rc, out3["error"]), (1, "remote_live_exists"))
        self.assertFalse((self.base / "other-root").exists())
        self.assertEqual(sh("git", "rev-parse", "refs/heads/live", cwd=self.remote), before)

        # 開發端收回：diff 只報映射路徑上的變化
        sh("git", "fetch", "-q", str(self.remote), "live:refs/remotes/origin/live", cwd=self.src)
        rc, d = run_init("diff", "--source-repo", str(self.src), "--live-ref", "origin/live")
        self.assertEqual(rc, 0, d)
        self.assertEqual(d["modified"], ["stock-reports/2026-07-19-wafer-silicon-sector/report.html"])
        self.assertEqual(d["deleted_in_live"], [])
        self.assertEqual(sh("git", "rev-parse", "main", cwd=self.src), self.sha)

    def test_diverged_remote_detected(self):
        rc, out = self.init(None, "--push-remote", str(self.remote))
        self.assertEqual(rc, 0, out)
        other = self.base / "other-clone"
        sh("git", "clone", "-q", "-b", "live", str(self.remote), str(other))
        (other / "LIVE-GUIDE.md").write_text("changed elsewhere\n", encoding="utf-8")
        sh("git", "commit", "-qam", "remote edit", cwd=other)
        sh("git", "push", "-q", "origin", "live", cwd=other)
        (self.root / "LIVE-GUIDE.md").write_text("changed locally\n", encoding="utf-8")
        sh("git", "commit", "-qam", "local edit", cwd=self.root)
        rc, v = run_init("verify", "--content-root", str(self.root), "--remote", str(self.remote))
        self.assertEqual((rc, v["error"]), (1, "remote_diverged"))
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


if __name__ == "__main__":
    unittest.main()
