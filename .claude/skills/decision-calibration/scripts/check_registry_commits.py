#!/usr/bin/env python3
"""Reject late, edited, or removed prospective registry entries in Git history."""

import datetime as dt
import json
import subprocess
import sys
from pathlib import Path

from validate_forecasts import DATE, ROOT, _no_duplicate_keys, validate

REGISTRY = "research/forecasts/registry/"
VOIDED = "research/forecasts/voided.jsonl"
TAIPEI = dt.timezone(dt.timedelta(hours=8))


def git(repo, *args):
    result = subprocess.run(["git", "-C", str(repo), *args], capture_output=True)
    if result.returncode:
        raise ValueError(f"git {' '.join(args[:2])} failed: {result.stderr.decode(errors='replace').strip()}")
    return result.stdout


def voided_paths(repo):
    versions = git(repo, "log", "--reverse", "--diff-merges=first-parent", "--format=%H", "HEAD", "--", VOIDED).decode().splitlines()
    previous = []
    for sha in versions:
        content = git(repo, "show", f"{sha}:{VOIDED}").decode("utf-8")
        lines = [line for line in content.split("\n") if line.strip()]
        if lines[:len(previous)] != previous:
            raise ValueError("voided registry list must only append lines")
        previous = lines
    result = set()
    for line in previous:
        row = json.loads(line, object_pairs_hook=_no_duplicate_keys)
        if not isinstance(row, dict) or set(row) != {"path", "reason", "voided_at"}:
            raise ValueError("voided row must contain path, reason, voided_at")
        path = row["path"]
        if not isinstance(path, str) or not path.startswith(REGISTRY) or not path.endswith(".jsonl"):
            raise ValueError("voided path must name a registry JSONL file")
        if row["reason"] != "squash-or-rebase":
            raise ValueError("voided reason must be squash-or-rebase")
        if not isinstance(row["voided_at"], str) or not DATE.fullmatch(row["voided_at"]):
            raise ValueError("voided_at must be YYYY-MM-DD")
        try:
            dt.date.fromisoformat(row["voided_at"])
        except (TypeError, ValueError) as exc:
            raise ValueError("voided_at must be a real ISO date") from exc
        if path in result:
            raise ValueError(f"duplicate voided path: {path}")
        result.add(path)
    return result


def check(repo_root=None):
    repo = Path(repo_root or ROOT).resolve()
    if git(repo, "rev-parse", "--show-toplevel").decode().strip() != str(repo):
        raise ValueError("registry check must run at the self-media repository root")
    if git(repo, "rev-parse", "--is-shallow-repository").decode().strip() == "true":
        raise ValueError("full Git history is required; shallow checkout cannot verify first commits")
    dirty = git(repo, "status", "--porcelain", "--ignored", "--", REGISTRY, VOIDED).decode()
    if dirty.strip():
        raise ValueError("registry has uncommitted changes; commit same day before using predictions")
    statuses = git(repo, "log", "--format=", "--name-status", "--diff-merges=first-parent", "HEAD", "--", REGISTRY).decode().splitlines()
    for line in statuses:
        if line.strip() and not line.startswith("A\t"):
            raise ValueError(f"registry is append-only; forbidden Git change: {line}")
    log = git(repo, "log", "--reverse", "--diff-filter=A", "--diff-merges=first-parent", "--format=COMMIT:%H", "--name-only", "HEAD", "--", REGISTRY).decode()
    first_add = {}
    commit = None
    for line in log.splitlines():
        if line.startswith("COMMIT:"):
            commit = line.removeprefix("COMMIT:")
        elif line.strip():
            first_add.setdefault(line, commit)
    voided = voided_paths(repo)
    if voided - first_add.keys():
        raise ValueError(f"voided list names unknown registry file(s): {sorted(voided - first_add.keys())}")
    all_ids = set()
    eligible = 0
    for path, sha in first_add.items():
        if not path.startswith(REGISTRY) or not path.endswith(".jsonl"):
            raise ValueError(f"unexpected registry path: {path}")
        original = git(repo, "show", f"{sha}:{path}")
        current = git(repo, "show", f"HEAD:{path}")
        if original != current:
            raise ValueError(f"registry entry changed after first commit: {path}")
        commit_seconds = int(git(repo, "show", "-s", "--format=%ct", sha).decode().strip())
        committed = dt.datetime.fromtimestamp(commit_seconds, TAIPEI).date()
        content = original.decode("utf-8")
        file_date = dt.date.fromisoformat(Path(path).name[:10])
        is_voided = path in voided
        if committed != file_date and not is_voided:
            raise ValueError(f"first commit date differs from registry date: {path}; squash/rebase may have rewritten the commit; record as voided")
        if committed == file_date and is_voided:
            raise ValueError(f"cannot void a registry with a valid same-day first commit: {path}")
        validate(repo / path, today=file_date, repo_root=repo, content=content)
        for line in content.split("\n"):
            if not line.strip():
                continue
            identity = json.loads(line)["id"]
            if identity in all_ids:
                raise ValueError(f"duplicate forecast id across committed files: {identity}")
            all_ids.add(identity)
            if not is_voided:
                eligible += 1
    return eligible


def main():
    try:
        count = check()
    except (ValueError, OSError, UnicodeError) as exc:
        print(f"INVALID registry history: {exc}", file=sys.stderr)
        return 2
    print(f"VALID append-only registry history: {count} forecast(s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
