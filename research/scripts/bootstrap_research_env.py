#!/usr/bin/env python3
"""Create the pinned research environment with the current Python 3.9.6."""

from __future__ import annotations

import platform
import subprocess
import sys
import venv
from pathlib import Path


REQUIRED_PYTHON = "3.9.6"


def main(argv: list[str]) -> int:
    if platform.python_version() != REQUIRED_PYTHON:
        print(
            f"REFUSE: bootstrap must run with Python {REQUIRED_PYTHON}; "
            f"got {platform.python_version()}",
            file=sys.stderr,
        )
        return 2
    requested_destination = Path(argv[1] if len(argv) > 1 else ".venv-research")
    if requested_destination.is_symlink():
        print(f"REFUSE: environment destination is a symlink: {requested_destination}", file=sys.stderr)
        return 2
    destination = requested_destination.resolve()
    if destination.exists() and (
        not destination.is_dir() or any(destination.iterdir())
    ):
        print(f"REFUSE: environment destination is not empty: {destination}", file=sys.stderr)
        return 2
    repo = Path(__file__).resolve().parents[2]
    lock = repo / "research" / "requirements.lock.txt"
    venv.EnvBuilder(with_pip=True, clear=False).create(destination)
    python = destination / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    subprocess.run(
        [str(python), "-m", "pip", "install", "--require-hashes", "-r", str(lock)],
        cwd=repo,
        check=True,
    )
    subprocess.run(
        [str(python), str(repo / "research/scripts/research/check_research_runtime.py")],
        cwd=repo,
        check=True,
    )
    print(f"research environment ready: {python}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
