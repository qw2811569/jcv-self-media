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
    "resource_missing",
    "install_rollback_failed",
    "install_cleanup_failed",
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

    def test_case_symlink_to_other_case_inside_root(self):
        other = self.root / "stock-reports/2026-07-20-ase-3711"
        (self.root / "stock-reports/2026-07-22-innolux-3481").symlink_to(other, target_is_directory=True)
        self.assert_fail("path_outside_root", self.req(target="innolux-3481-report"))

    def test_symlinked_intermediate_dir(self):
        real = self.root / "real-stock"
        (self.root / "stock-reports").rename(real)
        (self.root / "stock-reports").symlink_to(real, target_is_directory=True)
        self.assert_fail("path_outside_root")

    def test_content_root_via_symlink_or_dotdot(self):
        link = self.base / "root-link"
        link.symlink_to(self.root, target_is_directory=True)
        self.assert_fail("bad_content_root", self.req(content_root=str(link)))
        self.assert_fail("bad_content_root", self.req(content_root=str(self.root / ".." / "self-media")))

    def test_exports_is_file(self):
        exports = self.root / "stock-reports/2026-07-20-ase-3711/exports"
        exports.rmdir()
        exports.write_text("x", encoding="utf-8")
        self.assert_fail("output_blocked")

    def test_toolchain_missing_is_reported(self):
        env = dict(os.environ, LIVE_EDIT_NODE=str(self.base / "no-node"), JCV_LIVE_NODE=str(self.base / "no-node"))
        self.assert_fail("toolchain_missing", env=env)

    def _make_fake_node(self, name: str = "fake-node") -> Path:
        p = self.base / name
        p.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
        p.chmod(0o755)
        return p

    def test_node_candidates_use_runtime_toolchain_no_nvm(self):
        self.assertEqual(
            adapter.NODE_CANDIDATES[0],
            "/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin/node",
        )
        for cand in adapter.NODE_CANDIDATES:
            self.assertNotIn(".nvm", cand)

    def test_live_edit_node_priority_and_fail_closed(self):
        from unittest import mock

        live_node = self._make_fake_node("live-node")
        legacy_node = self._make_fake_node("legacy-node")
        cand_node = self._make_fake_node("cand-node")

        with mock.patch.dict(os.environ, {"LIVE_EDIT_NODE": str(live_node), "JCV_LIVE_NODE": str(legacy_node)}, clear=False):
            self.assertEqual(adapter.find_node(), str(live_node))

        # 無效的 LIVE_EDIT_NODE 必須 fail-closed，不可退回 JCV_LIVE_NODE 或 NODE_CANDIDATES
        for bad in (str(self.base / "missing-node"), "relative/node"):
            with mock.patch.dict(os.environ, {"LIVE_EDIT_NODE": bad, "JCV_LIVE_NODE": str(legacy_node)}, clear=False):
                with self.assertRaises(adapter.AdapterError) as cm:
                    adapter.find_node()
                self.assertEqual(cm.exception.code, "toolchain_missing")

        non_exec = self.base / "non-exec-node"
        non_exec.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
        non_exec.chmod(0o644)
        with mock.patch.dict(os.environ, {"LIVE_EDIT_NODE": str(non_exec), "JCV_LIVE_NODE": str(legacy_node)}, clear=False):
            with self.assertRaises(adapter.AdapterError) as cm:
                adapter.find_node()
            self.assertEqual(cm.exception.code, "toolchain_missing")

        env_no_live = {k: v for k, v in os.environ.items() if k not in ("LIVE_EDIT_NODE", "JCV_LIVE_NODE")}
        with mock.patch.dict(os.environ, {**env_no_live, "JCV_LIVE_NODE": str(legacy_node)}, clear=True):
            self.assertEqual(adapter.find_node(), str(legacy_node))

        with mock.patch.dict(os.environ, env_no_live, clear=True), \
                mock.patch.object(adapter, "NODE_CANDIDATES", [str(cand_node)]):
            self.assertEqual(adapter.find_node(), str(cand_node))

    def test_selfcheck_respects_live_edit_node(self):
        fake_node = self._make_fake_node("selfcheck-node")
        bad_env = dict(os.environ, LIVE_EDIT_NODE=str(self.base / "missing-node"))
        bad_proc = subprocess.run([sys.executable, str(ADAPTER), "--selfcheck"], capture_output=True, env=bad_env, check=False)
        self.assertEqual(bad_proc.returncode, 1)
        bad_data = json.loads(bad_proc.stdout)
        self.assertFalse(bad_data["ok"])
        self.assertIsNone(bad_data["checks"]["node"])

        good_env = dict(os.environ, LIVE_EDIT_NODE=str(fake_node))
        good_proc = subprocess.run([sys.executable, str(ADAPTER), "--selfcheck"], capture_output=True, env=good_env, check=False)
        good_data = json.loads(good_proc.stdout)
        self.assertEqual(good_data["checks"]["node"], str(fake_node))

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


class InstallTests(unittest.TestCase):
    """install() 的整批換檔與還原：用受控的 os.replace 失敗，不碰真服務。"""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="jcv-live-install-")
        base = Path(self.tmp.name).resolve()
        self.src = base / "staged"
        self.src.mkdir()
        self.out = base / "case" / "exports"
        self.out.parent.mkdir()
        self.staged = []
        for i in range(3):
            f = self.src / f"page-0{i + 1}.png"
            f.write_bytes(f"new{i}".encode())
            self.staged.append((f, f.name))

    def tearDown(self):
        self.tmp.cleanup()

    def listing(self):
        return {p.name: p.read_bytes() for p in self.out.iterdir()} if self.out.exists() else None

    def fail_on(self, *ns):
        real = os.replace
        calls = {"n": 0}

        def flaky(a, b):
            calls["n"] += 1
            if calls["n"] in ns:
                raise OSError("injected")
            return real(a, b)

        return flaky

    def test_success_replaces_all_and_leaves_no_temp(self):
        self.out.mkdir()
        (self.out / "page-01.png").write_bytes(b"old0")
        adapter.install(self.staged, self.out, create_dir=False)
        self.assertEqual(self.listing(), {"page-01.png": b"new0", "page-02.png": b"new1", "page-03.png": b"new2"})

    def test_second_replace_failure_restores_old_files(self):
        self.out.mkdir()
        for i in range(3):
            (self.out / f"page-0{i + 1}.png").write_bytes(f"old{i}".encode())
        before = self.listing()
        from unittest import mock
        # 呼叫順序：dest→bak、tmp→dest（第 1 檔），dest→bak（第 2 檔）…；第 4 次是第 2 檔換上。
        with mock.patch.object(adapter.os, "replace", self.fail_on(4)):
            with self.assertRaises(adapter.AdapterError) as cm:
                adapter.install(self.staged, self.out, create_dir=False)
        self.assertEqual(cm.exception.code, "install_failed")
        self.assertEqual(self.listing(), before)

    def test_failure_with_new_dir_removes_dir(self):
        from unittest import mock
        with mock.patch.object(adapter.os, "replace", self.fail_on(2)):
            with self.assertRaises(adapter.AdapterError):
                adapter.install(self.staged, self.out, create_dir=True)
        self.assertFalse(self.out.exists())

    def test_partial_old_and_new_files_rollback(self):
        self.out.mkdir()
        (self.out / "page-02.png").write_bytes(b"old1")
        from unittest import mock
        with mock.patch.object(adapter.os, "replace", self.fail_on(4)):
            with self.assertRaises(adapter.AdapterError):
                adapter.install(self.staged, self.out, create_dir=False)
        self.assertEqual(self.listing(), {"page-02.png": b"old1"})

    def test_symlink_destination_blocked(self):
        self.out.mkdir()
        victim = self.out.parent / "victim.txt"
        victim.write_bytes(b"keep")
        (self.out / "page-02.png").symlink_to(victim)
        with self.assertRaises(adapter.AdapterError) as cm:
            adapter.install(self.staged, self.out, create_dir=False)
        self.assertEqual(cm.exception.code, "output_blocked")
        self.assertEqual(victim.read_bytes(), b"keep")
        self.assertEqual(sorted(p.name for p in self.out.iterdir()), ["page-02.png"])

    def test_temp_is_exclusive_and_does_not_follow_links(self):
        self.out.mkdir()
        victim = self.out.parent / "victim.txt"
        victim.write_bytes(b"keep")
        from unittest import mock
        tokens = iter(["aaaa", "aaaa", "bbbb"])
        planted = self.out / f"{adapter.TMP_PREFIX}aaaa-page-01.png"
        planted.symlink_to(victim)
        with mock.patch.object(adapter.secrets, "token_hex", lambda n: next(tokens)):
            tmp = adapter._exclusive_copy(self.staged[0][0], self.out, "page-01.png")
        self.assertEqual(tmp.name, f"{adapter.TMP_PREFIX}bbbb-page-01.png")
        self.assertEqual(victim.read_bytes(), b"keep")

    def test_rollback_failure_is_not_reported_as_restored(self):
        """第 2 檔換上失敗（第 4 次 replace），回退時第 2 檔的還原也失敗（第 5 次）。"""
        self.out.mkdir()
        for i in range(3):
            (self.out / f"page-0{i + 1}.png").write_bytes(f"old{i}".encode())
        from unittest import mock
        with mock.patch.object(adapter.os, "replace", self.fail_on(4, 5)):
            with self.assertRaises(adapter.AdapterError) as cm:
                adapter.install(self.staged, self.out, create_dir=False)
        self.assertEqual(cm.exception.code, "install_rollback_failed")
        names = sorted(p.name for p in self.out.iterdir())
        rec_name = [n for n in names if n.endswith("-recovery.json")]
        self.assertEqual(len(rec_name), 1, names)
        self.assertIn(rec_name[0], cm.exception.detail)
        rec = json.loads((self.out / rec_name[0]).read_text(encoding="utf-8"))
        by = {f["path"]: f for f in rec["files"]}
        self.assertEqual(by["page-02.png"]["status"], "restore_failed")
        self.assertEqual(by["page-01.png"]["status"], "restored")
        # 舊版仍在備份檔，可照收據換回；第 1 檔已還原；第 3 檔從未動過。
        bak = self.out / by["page-02.png"]["old_version_backup"]
        self.assertEqual(bak.read_bytes(), b"old1")
        self.assertEqual((self.out / "page-01.png").read_bytes(), b"old0")
        self.assertEqual((self.out / "page-03.png").read_bytes(), b"old2")
        self.assertTrue(all(n.startswith(adapter.TMP_PREFIX) or n.startswith("page-") for n in names))

    def test_rollback_remove_failure_reported(self):
        from unittest import mock
        real_unlink = Path.unlink

        def bad_unlink(self_path, *a, **k):
            if self_path.name.startswith("page-"):
                raise OSError("injected")
            return real_unlink(self_path, *a, **k)

        with mock.patch.object(adapter.os, "replace", self.fail_on(2)), mock.patch.object(Path, "unlink", bad_unlink):
            with self.assertRaises(adapter.AdapterError) as cm:
                adapter.install(self.staged, self.out, create_dir=True)
        self.assertEqual(cm.exception.code, "install_rollback_failed")
        self.assertTrue(self.out.exists(), "資料夾刪不掉時要留下並寫恢復收據")
        rec = [p for p in self.out.iterdir() if p.name.endswith("-recovery.json")]
        self.assertEqual(len(rec), 1)
        data = json.loads(rec[0].read_text(encoding="utf-8"))
        by = {f["path"]: f["status"] for f in data["files"]}
        self.assertEqual(by, {"page-01.png": "remove_failed", "page-02.png": "not_installed"})
        self.assertTrue(data["dir_created_by_build"])

    def test_backup_cleanup_failure_reported(self):
        self.out.mkdir()
        (self.out / "page-01.png").write_bytes(b"old0")
        from unittest import mock
        real_unlink = Path.unlink

        def bad_unlink(self_path, *a, **k):
            if "-bak-" in self_path.name:
                raise OSError("injected")
            return real_unlink(self_path, *a, **k)

        with mock.patch.object(Path, "unlink", bad_unlink):
            with self.assertRaises(adapter.AdapterError) as cm:
                adapter.install(self.staged, self.out, create_dir=False)
        self.assertEqual(cm.exception.code, "install_cleanup_failed")
        self.assertEqual((self.out / "page-01.png").read_bytes(), b"new0")

    def test_missing_backup_is_not_marked_restored(self):
        """第 2 檔換上失敗時，第 1 檔的備份已經不見：不能標 restored，要進恢復收據。"""
        self.out.mkdir()
        for i in range(3):
            (self.out / f"page-0{i + 1}.png").write_bytes(f"old{i}".encode())
        real = os.replace
        calls = {"n": 0, "bak1": None}

        def flaky(a, b):
            calls["n"] += 1
            if calls["n"] == 1:
                calls["bak1"] = Path(b)
            if calls["n"] == 4:
                os.unlink(calls["bak1"])  # 模擬備份被外力刪掉
                raise OSError("injected")
            return real(a, b)

        from unittest import mock
        with mock.patch.object(adapter.os, "replace", flaky):
            with self.assertRaises(adapter.AdapterError) as cm:
                adapter.install(self.staged, self.out, create_dir=False)
        self.assertEqual(cm.exception.code, "install_rollback_failed")
        rec = [p for p in self.out.iterdir() if p.name.endswith("-recovery.json")]
        self.assertEqual(len(rec), 1)
        by = {f["path"]: f["status"] for f in json.loads(rec[0].read_text(encoding="utf-8"))["files"]}
        self.assertEqual(by, {"page-01.png": "backup_missing", "page-02.png": "restored"})
        # 如實反映現況：第 1 檔現在是新版（舊版已無備份），第 2、3 檔是舊版，沒有殘留暫存
        self.assertEqual((self.out / "page-01.png").read_bytes(), b"new0")
        self.assertEqual((self.out / "page-02.png").read_bytes(), b"old1")
        self.assertEqual((self.out / "page-03.png").read_bytes(), b"old2")
        self.assertEqual(sorted(p.name for p in self.out.iterdir() if not p.name.endswith("-recovery.json")),
                         ["page-01.png", "page-02.png", "page-03.png"])

    def test_temp_write_failure_registered_and_cleaned(self):
        """暫存檔建立後寫入失敗：已登記的暫存由回退流程刪掉，結果是 install_failed、沒有殘檔。"""
        self.out.mkdir()
        (self.out / "page-01.png").write_bytes(b"old0")
        from unittest import mock
        real_read = Path.read_bytes

        def bad_read(p):
            if p.name == "page-02.png" and p.parent == self.src:
                raise OSError("injected write")
            return real_read(p)

        with mock.patch.object(Path, "read_bytes", bad_read):
            with self.assertRaises(adapter.AdapterError) as cm:
                adapter.install(self.staged, self.out, create_dir=False)
        self.assertEqual(cm.exception.code, "install_failed")
        self.assertEqual(self.listing(), {"page-01.png": b"old0"})

    def test_temp_write_and_cleanup_failure_recorded(self):
        """寫入失敗、清暫存也失敗：殘檔要記進同一份恢復收據，回 install_rollback_failed。"""
        self.out.mkdir()
        (self.out / "page-01.png").write_bytes(b"old0")
        from unittest import mock
        real_read, real_unlink = Path.read_bytes, Path.unlink

        def bad_read(p):
            if p.name == "page-02.png" and p.parent == self.src:
                raise OSError("injected write")
            return real_read(p)

        def bad_unlink(p, *a, **k):
            if p.name.startswith(adapter.TMP_PREFIX) and p.name.endswith("-page-02.png"):
                raise OSError("injected unlink")
            return real_unlink(p, *a, **k)

        with mock.patch.object(Path, "read_bytes", bad_read), mock.patch.object(Path, "unlink", bad_unlink):
            with self.assertRaises(adapter.AdapterError) as cm:
                adapter.install(self.staged, self.out, create_dir=False)
        self.assertEqual(cm.exception.code, "install_rollback_failed")
        rec = [p for p in self.out.iterdir() if p.name.endswith("-recovery.json")]
        self.assertEqual(len(rec), 1)
        data = json.loads(rec[0].read_text(encoding="utf-8"))
        self.assertEqual(len(data["leftover_temps"]), 1)
        self.assertTrue(data["leftover_temps"][0].endswith("-page-02.png"))
        self.assertIn(data["leftover_temps"][0], data["temps_registered"])
        self.assertTrue((self.out / data["leftover_temps"][0]).exists(), "殘檔確實還在，收據如實")
        self.assertEqual((self.out / "page-01.png").read_bytes(), b"old0", "舊檔未被動到")
