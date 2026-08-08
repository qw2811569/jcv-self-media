#!/usr/bin/env python3
"""Fail closed unless the research producer runtime matches the lock."""

from __future__ import annotations

import platform
import re
import sys
from importlib import metadata
from pathlib import Path


REQUIRED_PYTHON = "3.9.6"
LOCK_PATH = Path(__file__).resolve().parents[2] / "requirements.lock.txt"
PIN = re.compile(r"^([A-Za-z0-9_.-]+)==([^\\\s]+)")


def locked_distributions() -> dict[str, str]:
    distributions = {}
    for line in LOCK_PATH.read_text(encoding="utf-8").splitlines():
        match = PIN.match(line)
        if match:
            name, version = match.groups()
            if name in distributions:
                raise ValueError(f"duplicate lock entry: {name}")
            distributions[name] = version
    if not distributions:
        raise ValueError(f"no pinned distributions found in {LOCK_PATH}")
    return distributions


def validate_runtime(distributions=None) -> list[str]:
    if distributions is None:
        distributions = locked_distributions()
    problems = []
    actual_python = platform.python_version()
    if actual_python != REQUIRED_PYTHON:
        problems.append(f"Python expected {REQUIRED_PYTHON}, got {actual_python}")
    for name, expected in distributions.items():
        try:
            actual = metadata.version(name)
        except metadata.PackageNotFoundError:
            problems.append(f"{name} expected {expected}, not installed")
            continue
        if actual != expected:
            problems.append(f"{name} expected {expected}, got {actual}")
    return problems


def main() -> int:
    try:
        distributions = locked_distributions()
        problems = validate_runtime(distributions)
    except (OSError, ValueError) as error:
        print(f"research runtime: FAIL: {error}", file=sys.stderr)
        return 1
    if problems:
        for problem in problems:
            print(f"research runtime: FAIL: {problem}", file=sys.stderr)
        return 1
    print(
        f"research runtime: PASS (Python {REQUIRED_PYTHON}; "
        f"{len(distributions)} locked distributions)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
