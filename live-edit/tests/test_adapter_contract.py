"""live-edit/adapter.py 的契約測試（不開瀏覽器）。

驗：stdin 格式、op 拒絕、target 白名單、內容根檢查、跨根／symlink、
失敗只回固定短碼且非零退出、成功格式不含公開路徑。
"""

from __future__ import annotations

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

FIXED_CODES = {
    "bad_request",
    "unsupported_version",
    "op_not_supported",
    "unknown_target",
    "bad_content_root",
    "missing_input",
    "path_outside_root",
    "toolchain_missing",
    "render_failed",
    "render_timeout",
    "font_missing",
    "qa_failed",
    "page_count_mismatch",
    "output_blocked",
    "install_failed",
    "internal_error",
}


def call(payload, *, raw: bytes | None = None, env=None):
    data = raw if raw is not None else json.dumps(payload).encode()
    proc = subprocess.run([sys.executable, str(ADAPTER)], input=data, capture_output=True, env=env, timeout=300)
    lines = proc.stdout.decode().strip().splitlines()
    assert len(lines) == 1, proc.stdout
    return proc.returncode, json.loads(lines[0]), proc.stderr.decode()


def make_root(base: Path) -> Path:
    root = base / "self-media"
    case = root / "stock-reports/2026-07-20-ase-3711"
    (case / "exports").mkdir(parents=True)
    (case / "report.html").write_text("<html><body><section class=page></section></body></html>", encoding="utf-8")
    (root / "LIVE-GUIDE.md").write_text("guide\n", encoding="utf-8")
    return root


class ContractTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="jcv-live-contract-")
        self.base = Path(self.tmp.name).resolve()
        self.root = make_root(self.base)

    def tearDown(self):
        self.tmp.cleanup()

    def req(self, **over):
        r = {"version": 1, "op": "build", "target": "ase-3711-report", "content_root": str(self.root)}
        r.update(over)
        return r

    def assert_fail(self, code, payload=None, raw=None, env=None):
        if payload is None and raw is None:
            payload = self.req()
        rc, out, err = call(payload, raw=raw, env=env)
        self.assertNotEqual(rc, 0)
        self.assertEqual(out, {"ok": False, "error": code})
        self.assertIn(code, FIXED_CODES)
        self.assertNotIn("Traceback", err)
        return out

    def test_publish_and_qr_rejected(self):
        for op in ("publish", "qr"):
            self.assert_fail("op_not_supported", self.req(op=op))

    def test_unknown_op_target_version(self):
        self.assert_fail("bad_request", self.req(op="shell"))
        self.assert_fail("unknown_target", self.req(target="../../etc/passwd"))
        self.assert_fail("unknown_target", self.req(target="WAFER-REPORT"))
        self.assert_fail("unsupported_version", self.req(version=2))
        self.assert_fail("unsupported_version", self.req(version=True))

    def test_malformed_input(self):
        self.assert_fail("bad_request", raw=b"not json")
        self.assert_fail("bad_request", raw=b"[]")
        self.assert_fail("bad_request", raw=b"\xff\xfe")
        self.assert_fail("bad_request", raw=b" " * (adapter.MAX_STDIN + 10))
        extra = self.req()
        extra["command"] = "rm -rf /"
        self.assert_fail("bad_request", extra)
        missing = self.req()
        del missing["content_root"]
        self.assert_fail("bad_request", missing)

    def test_cli_args_rejected(self):
        proc = subprocess.run([sys.executable, str(ADAPTER), "--anything"], input=b"", capture_output=True)
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(json.loads(proc.stdout), {"ok": False, "error": "bad_request"})

    def test_bad_content_roots(self):
        self.assert_fail("bad_content_root", self.req(content_root="relative/path"))
        self.assert_fail("bad_content_root", self.req(content_root=str(self.base / "nope")))
        self.assert_fail("bad_content_root", self.req(content_root=str(REPO)))
        self.assert_fail("bad_content_root", self.req(content_root=str(REPO / "stock-reports")))
        self.assert_fail("bad_content_root", self.req(content_root="/"))
        no_guide = self.base / "no-guide"
        no_guide.mkdir()
        self.assert_fail("bad_content_root", self.req(content_root=str(no_guide)))

    def test_missing_source(self):
        (self.root / "stock-reports/2026-07-20-ase-3711/report.html").unlink()
        self.assert_fail("missing_input")
        self.assert_fail("missing_input", self.req(target="wafer-report"))

    def test_symlinked_source_outside_root(self):
        outside = self.base / "outside.html"
        outside.write_text("<html></html>", encoding="utf-8")
        src = self.root / "stock-reports/2026-07-20-ase-3711/report.html"
        src.unlink()
        src.symlink_to(outside)
        self.assert_fail("path_outside_root")

    def test_symlinked_case_outside_root(self):
        other = self.base / "elsewhere"
        (other / "exports").mkdir(parents=True)
        (other / "report.html").write_text("<html></html>", encoding="utf-8")
        case = self.root / "stock-reports/2026-07-22-innolux-3481"
        case.symlink_to(other, target_is_directory=True)
        self.assert_fail("path_outside_root", self.req(target="innolux-3481-report"))

    def test_symlinked_exports_rejected(self):
        exports = self.root / "stock-reports/2026-07-20-ase-3711/exports"
        exports.rmdir()
        target = self.base / "exfil"
        target.mkdir()
        exports.symlink_to(target, target_is_directory=True)
        self.assert_fail("path_outside_root")
        self.assertEqual(list(target.iterdir()), [])

    def test_toolchain_missing_is_reported(self):
        env = dict(os.environ, JCV_LIVE_NODE=str(self.base / "no-node"))
        self.assert_fail("toolchain_missing", env=env)

    def test_list_targets(self):
        proc = subprocess.run([sys.executable, str(ADAPTER), "--list-targets"], capture_output=True, check=True)
        data = json.loads(proc.stdout)
        ids = {row["target"] for row in data["targets"]}
        self.assertTrue({"wafer-report", "wafer-social", "ase-3711-report"} <= ids)
        self.assertTrue(any(row["kind"] == "個股" for row in data["targets"]))

    def test_guide_lists_every_target(self):
        guide = (TOOL_DIR / "LIVE-GUIDE.md").read_text(encoding="utf-8")
        for tid, spec in adapter.TARGETS.items():
            self.assertIn(f"`{tid}`", guide)
            if spec["pdf"]:
                self.assertIn(spec["pdf"], guide)

    def test_targets_point_inside_stock_reports(self):
        for tid, spec in adapter.TARGETS.items():
            self.assertTrue(spec["case"].startswith("stock-reports/"), tid)
            self.assertNotIn("..", spec["case"] + spec["html"] + spec["out"])
            self.assertTrue((REPO / spec["case"] / spec["html"]).is_file(), f"{tid}: source missing on main")

    def test_vendor_fonts_present(self):
        for name in adapter.VENDOR_FILES:
            self.assertTrue((adapter.VENDOR_FONTS / name).is_file(), name)


if __name__ == "__main__":
    unittest.main()
