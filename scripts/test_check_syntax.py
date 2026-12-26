#!/usr/bin/env python3
"""Tests for scripts/check_syntax.py using real temporary Git repositories."""
from __future__ import annotations

import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().with_name("check_syntax.py")

VALID_PY = "def greet(name):\n    return f'hello {name}'\n"
VALID_JS = "export const answer = 42;\n"
VALID_CJS = "module.exports = { ok: true };\n"
VALID_SH = "#!/usr/bin/env bash\necho ok\n"

BROKEN_PY = "def broken(:\n    pass\n"
BROKEN_JS = "export const x = ;\n"
BROKEN_SH = "if true; then\n"


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def _git(repo: Path, *args: str, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(
        [
            "git",
            "-c",
            "user.name=Syntax Test",
            "-c",
            "user.email=test@example.invalid",
            "-c",
            "commit.gpgsign=false",
            *args,
        ],
        cwd=repo,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        check=check,
    )


def _init_repo(repo: Path) -> None:
    _git(repo, "init")


def _run_checker(
    repo: Path,
    extra_args: tuple[str, ...] = (),
    env: dict[str, str] | None = None,
) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, "-I", "-B", str(SCRIPT), *extra_args],
        cwd=repo,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        env=env,
    )


def _create_base_files(repo: Path) -> None:
    _write(repo / "app.py", VALID_PY)
    _write(repo / "mod.mjs", VALID_JS)
    _write(repo / "run.sh", VALID_SH)


class CheckSyntaxTest(unittest.TestCase):
    def _make_repo(self) -> Path:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        repo = Path(tmp.name)
        _init_repo(repo)
        return repo

    def test_all_valid_passes_with_expected_counts(self) -> None:
        repo = self._make_repo()
        _write(repo / ".gitignore", "ignored/\n")
        _write(repo / "ignored/bad.py", BROKEN_PY)
        _write(repo / "tracked.py", VALID_PY)
        _write(repo / "deleted.py", VALID_PY)
        _write(repo / "script.js", VALID_JS)
        _write(repo / "helper.cjs", VALID_CJS)
        _write(repo / "tool.bash", VALID_SH)
        _git(repo, "add", ".gitignore", "tracked.py", "deleted.py", "script.js", "helper.cjs", "tool.bash")
        _git(repo, "commit", "-m", "initial")

        # Tracked file deleted from working tree must be skipped.
        (repo / "deleted.py").unlink()
        # Untracked non-ignored files must also be checked and counted.
        _write(repo / "untracked.py", VALID_PY)
        _write(repo / "extra.mjs", VALID_JS)
        _write(repo / "extra.sh", VALID_SH)

        result = _run_checker(repo)
        self.assertEqual(result.returncode, 0, msg=result.stderr + result.stdout)
        expected_summary = (
            f"Python {platform.python_version()} | "
            "python=2 javascript=3 shell=2 | failed=0"
        )
        self.assertIn(expected_summary, result.stdout)
        self.assertEqual(result.stderr, "")

    def test_each_language_syntax_error_and_recovery(self) -> None:
        cases = (
            ("python", "broken.py", BROKEN_PY),
            ("javascript", "broken.mjs", BROKEN_JS),
            ("shell", "broken.sh", BROKEN_SH),
        )
        for label, filename, bad_content in cases:
            with self.subTest(language=label):
                repo = self._make_repo()
                _create_base_files(repo)
                bad_path = repo / filename
                _write(bad_path, bad_content)

                failed = _run_checker(repo)
                self.assertEqual(failed.returncode, 1, msg=failed.stdout + failed.stderr)
                self.assertRegex(failed.stderr, rf"{re.escape(filename)}:\d+:")
                self.assertIn("failed=1", failed.stdout)

                bad_path.unlink()
                recovered = _run_checker(repo)
                self.assertEqual(recovered.returncode, 0, msg=recovered.stdout + recovered.stderr)
                self.assertIn("python=1 javascript=1 shell=1 | failed=0", recovered.stdout)

    def test_all_three_languages_broken_listed_together(self) -> None:
        repo = self._make_repo()
        _create_base_files(repo)
        _write(repo / "bad_one.py", BROKEN_PY)
        _write(repo / "bad_two.mjs", BROKEN_JS)
        _write(repo / "bad_three.sh", BROKEN_SH)

        result = _run_checker(repo)
        self.assertEqual(result.returncode, 1)
        self.assertIn("bad_one.py:", result.stderr)
        self.assertIn("bad_two.mjs:", result.stderr)
        self.assertIn("bad_three.sh:", result.stderr)
        self.assertIn("python=2 javascript=2 shell=2 | failed=3", result.stdout)

    def test_chinese_and_space_paths_detected(self) -> None:
        repo = self._make_repo()
        _create_base_files(repo)
        bad_py = "含 空格/中文 程式.py"
        bad_js = "中文目錄/壞掉 腳本.mjs"
        bad_sh = "中文 腳本/壞 檔.sh"
        _write(repo / bad_py, BROKEN_PY)
        _write(repo / bad_js, BROKEN_JS)
        _write(repo / bad_sh, BROKEN_SH)
        _git(repo, "add", "--all")
        _git(repo, "commit", "-m", "add non-ascii paths")

        result = _run_checker(repo)
        self.assertEqual(result.returncode, 1)
        self.assertIn(f"{bad_py}:", result.stderr)
        self.assertIn(f"{bad_js}:", result.stderr)
        self.assertIn(f"{bad_sh}:", result.stderr)
        self.assertIn("python=2 javascript=2 shell=2 | failed=3", result.stdout)

    def test_leading_dash_filenames_safe(self) -> None:
        repo = self._make_repo()
        _write(repo / "-ok.py", VALID_PY)
        _write(repo / "-ok.mjs", VALID_JS)
        _write(repo / "-ok.sh", VALID_SH)

        ok_result = _run_checker(repo)
        self.assertEqual(ok_result.returncode, 0, msg=ok_result.stderr + ok_result.stdout)
        self.assertIn("python=1 javascript=1 shell=1 | failed=0", ok_result.stdout)

        _write(repo / "-bad.mjs", BROKEN_JS)
        _write(repo / "-bad.sh", BROKEN_SH)
        bad_result = _run_checker(repo)
        self.assertEqual(bad_result.returncode, 1)
        self.assertIn("-bad.mjs:", bad_result.stderr)
        self.assertIn("-bad.sh:", bad_result.stderr)
        self.assertIn("python=1 javascript=2 shell=2 | failed=2", bad_result.stdout)

    def test_zero_files_in_any_category_fails(self) -> None:
        cases = (
            ("Python", ("mod.mjs", "run.sh"), "python=0 javascript=1 shell=1"),
            ("JavaScript", ("app.py", "run.sh"), "python=1 javascript=0 shell=1"),
            ("Shell", ("app.py", "mod.mjs"), "python=1 javascript=1 shell=0"),
        )
        content_by_name = {
            "app.py": VALID_PY,
            "mod.mjs": VALID_JS,
            "run.sh": VALID_SH,
        }
        for missing_label, filenames, expected_counts in cases:
            with self.subTest(missing=missing_label):
                repo = self._make_repo()
                for name in filenames:
                    _write(repo / name, content_by_name[name])

                result = _run_checker(repo)
                self.assertEqual(result.returncode, 1)
                self.assertIn("沒掃到檔", result.stderr)
                self.assertIn("非語法錯", result.stderr)
                self.assertIn(missing_label, result.stderr)
                self.assertIn(f"{expected_counts} | failed=0", result.stdout)

    def test_python_side_effect_not_executed_and_no_pyc(self) -> None:
        repo = self._make_repo()
        _create_base_files(repo)
        _write(
            repo / "side_effect.py",
            "from pathlib import Path\nPath('marker.txt').write_text('ran', encoding='utf-8')\n",
        )

        result = _run_checker(repo)
        self.assertEqual(result.returncode, 0, msg=result.stderr + result.stdout)
        self.assertFalse((repo / "marker.txt").exists())
        pyc_files = list(repo.rglob("*.pyc"))
        pycache_dirs = [p for p in repo.rglob("__pycache__") if p.is_dir()]
        self.assertEqual(pyc_files, [])
        self.assertEqual(pycache_dirs, [])

    def test_missing_required_tool_fails(self) -> None:
        tools = {name: shutil.which(name) for name in ("git", "node", "bash")}
        for name, path in tools.items():
            self.assertIsNotNone(path, f"required tool missing in test environment: {name}")

        repo = self._make_repo()
        _create_base_files(repo)

        for omitted in ("node", "bash", "git"):
            with self.subTest(missing_tool=omitted):
                tmp_bin = tempfile.TemporaryDirectory()
                self.addCleanup(tmp_bin.cleanup)
                bin_dir = Path(tmp_bin.name)
                for name, path in tools.items():
                    if name == omitted:
                        continue
                    assert path is not None
                    (bin_dir / name).symlink_to(path)

                env = os.environ.copy()
                env["PATH"] = str(bin_dir)
                result = _run_checker(repo, env=env)
                self.assertEqual(result.returncode, 1)
                self.assertIn(omitted, result.stderr)

    def test_duplicate_git_index_entry_counted_once(self) -> None:
        repo = self._make_repo()
        _create_base_files(repo)
        _git(repo, "add", "--all")
        _git(repo, "commit", "-m", "base")
        base_branch = _git(repo, "branch", "--show-current").stdout.strip()

        _git(repo, "checkout", "-b", "branch-a")
        _write(repo / "app.py", "value = 1\n")
        _git(repo, "add", "app.py")
        _git(repo, "commit", "-m", "change a")

        _git(repo, "checkout", base_branch)
        _write(repo / "app.py", "value = 2\n")
        _git(repo, "add", "app.py")
        _git(repo, "commit", "-m", "change b")

        # Create unmerged index entries for app.py so git ls-files emits duplicates.
        merge = _git(repo, "merge", "branch-a", check=False)
        self.assertNotEqual(merge.returncode, 0)
        ls_raw = subprocess.run(
            ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
            cwd=repo,
            capture_output=True,
            check=True,
        ).stdout
        app_entries = [p for p in ls_raw.split(b"\x00") if p == b"app.py"]
        self.assertGreater(len(app_entries), 1)

        # Restore valid content without resolving the unmerged index entries.
        _write(repo / "app.py", "value = 3\n")
        result = _run_checker(repo)
        self.assertEqual(result.returncode, 0, msg=result.stderr + result.stdout)
        self.assertIn("python=1 javascript=1 shell=1 | failed=0", result.stdout)

    def test_python_compile_recursion_does_not_abort_scan(self) -> None:
        repo = self._make_repo()
        _create_base_files(repo)
        (repo / "deep.py").write_bytes(b"x+" * 4000 + b"y\n")
        _write(repo / "bad.mjs", BROKEN_JS)
        _write(repo / "bad.sh", BROKEN_SH)

        result = _run_checker(repo)
        self.assertEqual(result.returncode, 1)
        self.assertNotIn("Traceback", result.stderr)
        self.assertIn("bad.mjs:", result.stderr)
        self.assertIn("bad.sh:", result.stderr)
        self.assertIn("python=2 javascript=2 shell=2", result.stdout)
        if sys.version_info < (3, 10):
            self.assertIn("deep.py:", result.stderr)
            self.assertIn("RecursionError", result.stderr)
            self.assertIn("failed=3", result.stdout)

    def test_symlinks_rejected_without_following(self) -> None:
        repo = self._make_repo()
        _create_base_files(repo)

        outside_tmp = tempfile.TemporaryDirectory()
        self.addCleanup(outside_tmp.cleanup)
        outside = Path(outside_tmp.name)
        _write(outside / "outside.mjs", VALID_JS)

        (repo / "internal.py").symlink_to(repo / "app.py")
        (repo / "outside.mjs").symlink_to(outside / "outside.mjs")
        (repo / "loop.py").symlink_to("loop.py")
        (repo / "broken.sh").symlink_to("missing.sh")

        result = _run_checker(repo)
        self.assertEqual(result.returncode, 1)
        for name in ("internal.py", "outside.mjs", "loop.py", "broken.sh"):
            self.assertIn(f"{name}:", result.stderr)
        self.assertEqual(result.stderr.count("symlink not supported"), 4)
        self.assertIn("python=3 javascript=2 shell=2 | failed=4", result.stdout)

        for name in ("internal.py", "outside.mjs", "loop.py", "broken.sh"):
            (repo / name).unlink()
        recovered = _run_checker(repo)
        self.assertEqual(recovered.returncode, 0, msg=recovered.stderr + recovered.stdout)
        self.assertIn("python=1 javascript=1 shell=1 | failed=0", recovered.stdout)

    @unittest.skipIf(os.geteuid() == 0, "root ignores chmod 000")
    def test_unreadable_file_does_not_abort_scan(self) -> None:
        repo = self._make_repo()
        _create_base_files(repo)
        locked = repo / "locked"
        locked.mkdir()
        _write(locked / "bad.py", VALID_PY)
        _git(repo, "add", "locked/bad.py")
        _write(repo / "bad.sh", BROKEN_SH)

        os.chmod(locked, 0o000)
        self.addCleanup(os.chmod, locked, 0o755)

        result = _run_checker(repo)
        self.assertEqual(result.returncode, 1)
        self.assertNotIn("Traceback", result.stderr)
        self.assertIn("locked/bad.py:", result.stderr)
        self.assertIn("bad.sh:", result.stderr)
        self.assertIn("python=2 javascript=1 shell=2 | failed=2", result.stdout)

    def test_python_nul_byte_reports_line_number(self) -> None:
        repo = self._make_repo()
        _create_base_files(repo)
        (repo / "nul.py").write_bytes(b"x = 1\ny = \x00\n")

        result = _run_checker(repo)
        self.assertEqual(result.returncode, 1)
        self.assertIn("nul.py:2:", result.stderr)
        self.assertIn("python=2 javascript=1 shell=1 | failed=1", result.stdout)

    def test_python_cr_nul_byte_reports_line_number(self) -> None:
        repo = self._make_repo()
        _create_base_files(repo)
        (repo / "cr_nul.py").write_bytes(b"if True:\r  x = 1\ry = \x00\r")

        result = _run_checker(repo)
        self.assertEqual(result.returncode, 1)
        self.assertIn("cr_nul.py:3:", result.stderr)
        self.assertIn("python=2 javascript=1 shell=1 | failed=1", result.stdout)

    def test_repo_root_trailing_space_preserved(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        repo = Path(tmp.name) / "repo trailing "
        repo.mkdir()
        _init_repo(repo)
        _create_base_files(repo)

        result = _run_checker(repo)
        self.assertEqual(result.returncode, 0, msg=result.stderr + result.stdout)
        self.assertIn("python=1 javascript=1 shell=1 | failed=0", result.stdout)


if __name__ == "__main__":
    unittest.main()
