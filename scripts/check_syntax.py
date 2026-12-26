#!/usr/bin/env python3
"""Check syntax of Python, JavaScript, and Shell files in a Git repository.

Uses only the Python standard library and works on Python 3.9 and 3.14.
Does not execute checked files or write .pyc bytecode.
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import platform
import re
import shutil
import stat
import subprocess
import sys
from typing import NamedTuple, Optional, Sequence


PYTHON_EXTS = (".py",)
JS_EXTS = (".mjs", ".js", ".cjs")
SHELL_EXTS = (".sh", ".bash")
REQUIRED_TOOLS = ("git", "node", "bash")

_NODE_LINE_RE = re.compile(r":(\d+)(?::\d+)?\s*$")
_NODE_ERROR_RE = re.compile(r"^[A-Za-z_]*Error:")
_BASH_LINE_RE = re.compile(r":\s*line\s+(\d+):\s*(.+)$")


class SyntaxIssue(NamedTuple):
    path: str
    lineno: Optional[int]
    message: str


def find_tools() -> tuple[dict[str, str], list[str]]:
    found: dict[str, str] = {}
    missing: list[str] = []
    for name in REQUIRED_TOOLS:
        resolved = shutil.which(name)
        if resolved:
            found[name] = resolved
        else:
            missing.append(name)
    return found, missing


def discover_repo_root(git_bin: str, start_dir: Path) -> Path:
    proc = subprocess.run(
        [git_bin, "rev-parse", "--show-toplevel"],
        cwd=start_dir,
        stdin=subprocess.DEVNULL,
        capture_output=True,
    )
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(detail or f"git rev-parse exited with status {proc.returncode}")
    top = proc.stdout.decode("utf-8", errors="surrogateescape").removesuffix("\n").removesuffix("\r")
    return Path(top)


def list_repo_files(git_bin: str, repo_root: Path) -> list[str]:
    proc = subprocess.run(
        [git_bin, "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        cwd=repo_root,
        stdin=subprocess.DEVNULL,
        capture_output=True,
    )
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(detail or f"git ls-files exited with status {proc.returncode}")

    seen: set[str] = set()
    files: list[str] = []
    for raw in proc.stdout.split(b"\x00"):
        if not raw:
            continue
        rel = raw.decode("utf-8", errors="surrogateescape")
        if rel in seen:
            continue
        seen.add(rel)
        try:
            st = os.lstat(repo_root / rel)
        except (FileNotFoundError, NotADirectoryError):
            continue
        except OSError:
            files.append(rel)
            continue
        if stat.S_ISREG(st.st_mode) or stat.S_ISLNK(st.st_mode):
            files.append(rel)
    files.sort()
    return files


def _nul_lineno(source: bytes) -> Optional[int]:
    idx = source.find(b"\x00")
    if idx == -1:
        return None
    return len((source[:idx] + b"x").splitlines())


def check_python(repo_root: Path, rel_path: str) -> Optional[SyntaxIssue]:
    source = b""
    try:
        source = (repo_root / rel_path).read_bytes()
        compile(source, rel_path, "exec", dont_inherit=True)
    except SyntaxError as exc:
        lineno = exc.lineno if exc.lineno is not None else _nul_lineno(source)
        return SyntaxIssue(rel_path, lineno, f"{type(exc).__name__}: {exc.msg or exc}")
    except ValueError as exc:
        return SyntaxIssue(rel_path, _nul_lineno(source), f"{type(exc).__name__}: {exc}")
    except (RecursionError, OSError) as exc:
        return SyntaxIssue(rel_path, None, f"{type(exc).__name__}: {exc}")
    return None


def _parse_node_error(output: str, returncode: int) -> tuple[Optional[int], str]:
    lines = [line.strip() for line in output.splitlines() if line.strip()]
    lineno: Optional[int] = None
    message: Optional[str] = None
    for line in lines:
        if lineno is None:
            match = _NODE_LINE_RE.search(line)
            if match:
                lineno = int(match.group(1))
        if message is None and _NODE_ERROR_RE.match(line):
            message = line
    if message is None:
        message = lines[0] if lines else f"node --check exited with status {returncode}"
    return lineno, message


def check_javascript(node_bin: str, repo_root: Path, rel_path: str) -> Optional[SyntaxIssue]:
    target = os.path.join(".", rel_path)
    proc = subprocess.run(
        [node_bin, "--check", "--", target],
        cwd=repo_root,
        stdin=subprocess.DEVNULL,
        capture_output=True,
    )
    if proc.returncode == 0:
        return None
    raw = proc.stderr if proc.stderr else proc.stdout
    output = raw.decode("utf-8", errors="replace")
    lineno, message = _parse_node_error(output, proc.returncode)
    return SyntaxIssue(rel_path, lineno, message)


def _parse_bash_error(output: str, returncode: int) -> tuple[Optional[int], str]:
    lines = [line.strip() for line in output.splitlines() if line.strip()]
    for line in lines:
        match = _BASH_LINE_RE.search(line)
        if match:
            return int(match.group(1)), match.group(2).strip()
    message = lines[0] if lines else f"bash -n exited with status {returncode}"
    return None, message


def check_shell(bash_bin: str, repo_root: Path, rel_path: str) -> Optional[SyntaxIssue]:
    target = os.path.join(".", rel_path)
    env = os.environ.copy()
    if "LC_ALL" not in env:
        env["LC_MESSAGES"] = "C"
    proc = subprocess.run(
        [bash_bin, "-n", "--", target],
        cwd=repo_root,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        env=env,
    )
    if proc.returncode == 0:
        return None
    raw = proc.stderr if proc.stderr else proc.stdout
    output = raw.decode("utf-8", errors="replace")
    lineno, message = _parse_bash_error(output, proc.returncode)
    return SyntaxIssue(rel_path, lineno, message)


def _print_issue(issue: SyntaxIssue) -> None:
    lineno_str = str(issue.lineno) if issue.lineno is not None else "?"
    print(f"{issue.path}:{lineno_str}: {issue.message}", file=sys.stderr)


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Check syntax of Python, JavaScript, and Shell files in a Git repository."
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=None,
        help="Starting directory inside the target Git repository (defaults to cwd).",
    )
    return parser.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = parse_args(argv)
    tools, missing = find_tools()
    if missing:
        for name in missing:
            print(f"error: required tool not found: {name}", file=sys.stderr)
        return 1

    start_dir = (args.root if args.root is not None else Path.cwd()).resolve()
    try:
        repo_root = discover_repo_root(tools["git"], start_dir)
        files = list_repo_files(tools["git"], repo_root)
    except FileNotFoundError as exc:
        print(f"error: required tool not found: {exc.filename or exc}", file=sys.stderr)
        return 1
    except RuntimeError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    py_files = [rel for rel in files if Path(rel).suffix in PYTHON_EXTS]
    js_files = [rel for rel in files if Path(rel).suffix in JS_EXTS]
    sh_files = [rel for rel in files if Path(rel).suffix in SHELL_EXTS]

    symlinks: set[str] = set()
    for rel in (*py_files, *js_files, *sh_files):
        try:
            st = os.lstat(repo_root / rel)
        except OSError:
            continue
        if stat.S_ISLNK(st.st_mode):
            symlinks.add(rel)

    issues: list[SyntaxIssue] = []
    try:
        for rel in py_files:
            if rel in symlinks:
                issues.append(SyntaxIssue(rel, None, "symlink not supported"))
                continue
            issue = check_python(repo_root, rel)
            if issue is not None:
                issues.append(issue)
        for rel in js_files:
            if rel in symlinks:
                issues.append(SyntaxIssue(rel, None, "symlink not supported"))
                continue
            issue = check_javascript(tools["node"], repo_root, rel)
            if issue is not None:
                issues.append(issue)
        for rel in sh_files:
            if rel in symlinks:
                issues.append(SyntaxIssue(rel, None, "symlink not supported"))
                continue
            issue = check_shell(tools["bash"], repo_root, rel)
            if issue is not None:
                issues.append(issue)
    except FileNotFoundError as exc:
        print(f"error: required tool not found: {exc.filename or exc}", file=sys.stderr)
        return 1

    for issue in issues:
        _print_issue(issue)

    empty_categories = [
        name
        for name, count in (
            ("Python", len(py_files)),
            ("JavaScript", len(js_files)),
            ("Shell", len(sh_files)),
        )
        if count == 0
    ]
    for name in empty_categories:
        print(f"error: 沒掃到檔（非語法錯）: {name} (0 files)", file=sys.stderr)

    print(
        f"Python {platform.python_version()} | "
        f"python={len(py_files)} javascript={len(js_files)} shell={len(sh_files)} | "
        f"failed={len(issues)}"
    )

    if issues or empty_categories:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
