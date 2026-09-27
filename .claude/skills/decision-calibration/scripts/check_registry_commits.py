#!/usr/bin/env python3
"""Reject late, edited, or removed prospective registry entries in Git history."""

import datetime as dt
import json
import subprocess
import sys
from pathlib import Path

from validate_forecasts import ROOT, validate

REGISTRY = "research/forecasts/registry/"
TAIPEI = dt.timezone(dt.timedelta(hours=8))


def git(repo, *args):
    result = subprocess.run(["git", "-C", str(repo), *args], capture_output=True)
    if result.returncode:
        raise ValueError(f"git {' '.join(args[:2])} failed: {result.stderr.decode(errors='replace').strip()}")
    return result.stdout


def check(repo_root=None):
    repo = Path(repo_root or ROOT).resolve()
    if git(repo, "rev-parse", "--show-toplevel").decode().strip() != str(repo):
        raise ValueError("registry check must run at the self-media repository root")
    if git(repo, "rev-parse", "--is-shallow-repository").decode().strip() == "true":
        raise ValueError("full Git history is required; shallow checkout cannot verify first commits")
    dirty = git(repo, "status", "--porcelain", "--", REGISTRY).decode()
    if dirty.strip():
        raise ValueError("registry has uncommitted changes; commit same day before using predictions")
    statuses = git(repo, "log", "--format=", "--name-status", "HEAD", "--", REGISTRY).decode().splitlines()
    for line in statuses:
        if line.strip() and not line.startswith("A\t"):
            raise ValueError(f"registry is append-only; forbidden Git change: {line}")
    log = git(repo, "log", "--reverse", "--diff-filter=A", "--format=COMMIT:%H", "--name-only", "HEAD", "--", REGISTRY).decode()
    first_add = {}
    commit = None
    for line in log.splitlines():
        if line.startswith("COMMIT:"):
            commit = line.removeprefix("COMMIT:")
        elif line.strip():
            first_add.setdefault(line, commit)
    all_ids = set()
    for path, sha in first_add.items():
        if not path.startswith(REGISTRY) or not path.endswith(".jsonl"):
            raise ValueError(f"unexpected registry path: {path}")
        original = git(repo, "show", f"{sha}:{path}")
        current = git(repo, "show", f"HEAD:{path}")
        if original != current:
            raise ValueError(f"registry entry changed after first commit: {path}")
        committed = dt.datetime.fromisoformat(git(repo, "show", "-s", "--format=%cI", sha).decode().strip()).astimezone(TAIPEI).date()
        content = original.decode("utf-8")
        validate(repo / path, today=committed, repo_root=repo, content=content)
        for line in content.split("\n"):
            if not line.strip():
                continue
            identity = json.loads(line)["id"]
            if identity in all_ids:
                raise ValueError(f"duplicate forecast id across committed files: {identity}")
            all_ids.add(identity)
    return len(all_ids)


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
