"""實際產生器驗收（開 Chromium）：在合成內容根跑 wafer-report、wafer-social、ase-3711-report。

合成內容根＝從本 repo HEAD 以 `git archive` 取出的已追蹤檔（不含私人資料），放在系統暫存區。
預設略過；mac-mini 上用 `npm run test:live-edit-browser` 跑（需要 node_modules/playwright、
Chromium 與 macOS 系統字型）。
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TOOL_DIR = Path(__file__).resolve().parents[1]
REPO = TOOL_DIR.parent
ADAPTER = TOOL_DIR / "adapter.py"
sys.path.insert(0, str(TOOL_DIR))

import adapter  # noqa: E402

WAFER = "stock-reports/2026-07-19-wafer-silicon-sector"
ASE = "stock-reports/2026-07-20-ase-3711"
ENABLED = os.environ.get("JCV_LIVE_BROWSER_TESTS") == "1"


def build(root: Path, target: str):
    payload = json.dumps({"version": 1, "op": "build", "target": target, "content_root": str(root)}).encode()
    proc = subprocess.run([sys.executable, str(ADAPTER)], input=payload, capture_output=True, timeout=400)
    return proc.returncode, json.loads(proc.stdout.decode().strip().splitlines()[-1]), proc.stderr.decode()


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def snapshot(root: Path, rels) -> dict:
    return {r: digest(root / r) for r in rels}


@unittest.skipUnless(ENABLED, "設 JCV_LIVE_BROWSER_TESTS=1 才跑（要 Chromium 與系統字型）")
class BrowserBuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="jcv-live-browser-")
        cls.root = Path(cls.tmp.name).resolve() / "self-media"
        cls.root.mkdir()
        archive = subprocess.run(["git", "-C", str(REPO), "archive", "HEAD", WAFER, ASE], capture_output=True, check=True).stdout
        subprocess.run(["tar", "-x", "-C", str(cls.root)], input=archive, check=True)
        (cls.root / "LIVE-GUIDE.md").write_text("guide\n", encoding="utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def check_success(self, target):
        rc, out, err = build(self.root, target)
        self.assertEqual(rc, 0, f"{out} {err}")
        self.assertEqual(set(out), {"ok", "artifacts", "public_paths"})
        self.assertEqual(out["public_paths"], [])
        spec = adapter.TARGETS[target]
        self.assertEqual(len(out["artifacts"]), spec["expected"] + (1 if spec["pdf"] else 0))
        for rel in out["artifacts"]:
            self.assertFalse(rel.startswith("/"))
            p = (self.root / rel).resolve()
            p.relative_to(self.root)
            if rel.endswith(".png"):
                self.assertEqual(adapter.png_size(p), tuple(spec["png_size"]))
            else:
                self.assertEqual(adapter.pdf_pages(p), spec["expected"])
        return out["artifacts"]

    def test_1_wafer_report(self):
        arts = self.check_success("wafer-report")
        self.assertIn(f"{WAFER}/exports/page-010.png", arts)
        self.assertIn(f"{WAFER}/exports/矽晶圓四雄-族群完整研究.pdf", arts)

    def test_2_wafer_social_edit_rebuild_and_qa_failure(self):
        arts = self.check_success("wafer-social")
        post = self.root / WAFER / "social/post.html"
        original = post.read_text(encoding="utf-8")
        before = snapshot(self.root, arts)
        self.assertIn("矽晶圓超級循環", original)
        post.write_text(original.replace("矽晶圓超級循環", "矽晶圓景氣循環", 1), encoding="utf-8")
        self.check_success("wafer-social")
        after = snapshot(self.root, arts)
        self.assertNotEqual(before[arts[0]], after[arts[0]], "改字後封面應改變")
        self.assertEqual(before[arts[2]], after[arts[2]], "沒改的卡應一樣")
        # 星期寫錯 → qa_failed，成品不動
        post.write_text(original.replace("2026-07-17（五）", "2026-07-17（四）"), encoding="utf-8")
        rc, out, _ = build(self.root, "wafer-social")
        self.assertEqual((rc != 0, out), (True, {"ok": False, "error": "qa_failed"}))
        self.assertEqual(snapshot(self.root, arts), after)
        post.write_text(original, encoding="utf-8")

    def test_3_ase_report_and_page_count(self):
        arts = self.check_success("ase-3711-report")
        report = self.root / ASE / "report.html"
        original = report.read_text(encoding="utf-8")
        before = snapshot(self.root, arts)
        idx = original.rfind('<section class="page')
        self.assertGreater(idx, 0)
        report.write_text(original[:idx] + "</body></html>", encoding="utf-8")
        rc, out, _ = build(self.root, "ase-3711-report")
        self.assertEqual(out, {"ok": False, "error": "page_count_mismatch"})
        self.assertEqual(snapshot(self.root, arts), before, "失敗不得改動舊成品")
        report.write_text(original, encoding="utf-8")

    def test_4_external_and_cross_case_refs_not_loaded(self):
        report = self.root / ASE / "report.html"
        original = report.read_text(encoding="utf-8")
        probe = (
            '<img src="https://example.invalid/x.png"><img src="../2026-07-19-wafer-silicon-sector/assets/wafer-1.jpg">'
            '<img src="file:///etc/hosts"><link rel="stylesheet" href="http://127.0.0.1:18080/x.css">'
        )
        report.write_text(original.replace("<body>", "<body>" + probe, 1), encoding="utf-8")
        files, css, rewrites = adapter.font_plan(adapter.TARGETS["ase-3711-report"])
        with tempfile.TemporaryDirectory() as out_dir:
            job = {
                "case_root": str(self.root / ASE), "html": "report.html", "out_dir": out_dir,
                "viewport": adapter.REPORT_VIEWPORT, "device_scale_factor": 1, "selector": ".page",
                "expected_count": 12, "png_prefix": "page-", "png_naming": "pad2", "pdf_name": None,
                "checks": [], "font_loads": [], "font_required": [], "font_files": files,
                "google_css": css, "html_rewrites": rewrites,
            }
            node = adapter.find_node()
            proc = subprocess.run([node, str(adapter.RENDERER)], input=json.dumps(job).encode(), capture_output=True, cwd=str(TOOL_DIR), timeout=300)
            result = json.loads(proc.stdout.decode().strip().splitlines()[-1])
        report.write_text(original, encoding="utf-8")
        self.assertTrue(result["ok"], result)
        blocked = " ".join(result["blocked"])
        self.assertIn("external:https://example.invalid", blocked)
        self.assertIn("external:http://127.0.0.1:18080", blocked)
        # ../ 被瀏覽器正規化後只能落在本案資料夾內，找不到就 404，不會讀到別案的檔。
        self.assertIn("2026-07-19-wafer-silicon-sector/assets/wafer-1.jpg", blocked)


if __name__ == "__main__":
    unittest.main()
