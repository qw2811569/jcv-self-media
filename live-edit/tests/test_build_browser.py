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

    def assert_fails_unchanged(self, target, code, arts):
        before = snapshot(self.root, arts)
        rc, out, err = build(self.root, target)
        self.assertNotEqual(rc, 0)
        self.assertEqual(out, {"ok": False, "error": code}, err)
        self.assertEqual(snapshot(self.root, arts), before, "失敗不得改動舊成品")
        return err

    def edit(self, rel, fn):
        p = self.root / rel
        original = p.read_bytes()
        p.write_bytes(fn(original))
        return lambda: p.write_bytes(original)

    def test_4_external_and_cross_case_refs_fail(self):
        arts = self.check_success("ase-3711-report")
        probes = {
            "external": '<img src="https://example.invalid/x.png">',
            "loopback": '<link rel="stylesheet" href="http://127.0.0.1:18080/x.css">',
            "cross-case": '<img src="../2026-07-19-wafer-silicon-sector/assets/wafer-1.jpg">',
        }
        for label, probe in probes.items():
            with self.subTest(label):
                restore = self.edit(f"{ASE}/report.html", lambda b: b.replace(b"<body>", b"<body>" + probe.encode(), 1))
                try:
                    self.assert_fails_unchanged("ase-3711-report", "resource_missing", arts)
                finally:
                    restore()

    def test_5_missing_or_corrupt_asset_fails(self):
        arts = self.check_success("ase-3711-report")
        asset = self.root / ASE / "assets/wafer-1.jpg"
        data = asset.read_bytes()
        try:
            asset.write_bytes(b"not a jpeg")
            err = self.assert_fails_unchanged("ase-3711-report", "resource_missing", arts)
            self.assertIn("image", err)
            asset.unlink()
            self.assert_fails_unchanged("ase-3711-report", "resource_missing", arts)
        finally:
            asset.write_bytes(data)

    def test_6_extra_print_page_fails_vector_pdf(self):
        arts = self.check_success("wafer-report")
        # 螢幕上仍是 12 個 .page，但列印版會多一頁：完整 PDF 不是 12 頁就失敗，不能先截頁再計數。
        restore = self.edit(f"{WAFER}/report.html", lambda b: b.replace(b"</body>", b'<div style="height:2400px">tail</div></body>', 1))
        try:
            self.assert_fails_unchanged("wafer-report", "page_count_mismatch", arts)
        finally:
            restore()
        self.check_success("wafer-report")

    def test_7_extra_page_and_missing_font_weight(self):
        arts = self.check_success("wafer-social")
        restore = self.edit(f"{WAFER}/social/post.html", lambda b: b.replace(b"</body>", b'<div class="card">extra</div></body>', 1))
        try:
            self.assert_fails_unchanged("wafer-social", "page_count_mismatch", arts)
        finally:
            restore()
        spec = adapter.TARGETS["wafer-social"]
        files, css, rewrites = adapter.font_plan(spec)
        with tempfile.TemporaryDirectory() as out_dir:
            job = {
                "case_root": str(self.root / WAFER), "html": "social/post.html", "out_dir": out_dir,
                "viewport": spec["viewport"], "device_scale_factor": 1, "selector": ".card",
                "expected_count": 5, "png_prefix": "post-", "png_naming": "zero-prefix", "pdf_name": None,
                "checks": [], "font_loads": spec["font_loads"], "font_required": ['900 20px "PlexMono"'],
                "font_files": files, "google_css": css, "html_rewrites": rewrites,
            }
            proc = subprocess.run([adapter.find_node(), str(adapter.RENDERER)], input=json.dumps(job).encode(),
                                  capture_output=True, cwd=str(TOOL_DIR), timeout=300)
        result = json.loads(proc.stdout.decode().strip().splitlines()[-1])
        self.assertEqual(result, {"ok": False, "error": "font_missing"}, "PlexMono 只有 400，要求 900 必須失敗")

    def test_8_failure_does_not_create_output_dir(self):
        exports = self.root / ASE / "exports"
        moved = self.root / "exports-moved"
        exports.rename(moved)
        restore = self.edit(f"{ASE}/report.html", lambda b: b.replace(b"assets/wafer-2.png", b"assets/nope.png"))
        try:
            rc, out, _ = build(self.root, "ase-3711-report")
            self.assertEqual(out, {"ok": False, "error": "resource_missing"})
            self.assertFalse(exports.exists())
        finally:
            restore()
            moved.rename(exports)


if __name__ == "__main__":
    unittest.main()
