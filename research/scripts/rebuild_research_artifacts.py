#!/usr/bin/env python3
"""Rebuild the tracked ASE and Innolux research artifacts in canonical order."""

from __future__ import annotations

import argparse
import hashlib
import os
import subprocess
import sys
from pathlib import Path


REPO = Path(__file__).resolve().parents[2]
LIB = REPO / "research" / "scripts" / "research"
sys.path.insert(0, str(LIB))

from check_raw_input_manifests import verify_manifest  # noqa: E402
from check_research_runtime import validate_runtime  # noqa: E402


TOPICS = {
    "ase-3711": {
        "root": REPO / "stock-reports/2026-07-20-ase-3711/corpus/pipeline",
        "steps": [
            ("python", "prep_data.py"),
            ("node", "build_tiandi_3711.mjs"),
            ("python", "build_models.py"),
            ("python", "verify_models.py"),
            ("python", "build_premium_bridge.py"),
        ],
        "artifacts": [
            "analysis.json",
            "tiandi_3711.json",
            "../dcf/3711-日月光投控-DCF.xlsx",
            "verify_report.json",
            "cells.json",
            "premium_bridge.json",
        ],
    },
    "innolux-3481": {
        "root": REPO / "stock-reports/2026-07-22-innolux-3481/corpus/pipeline",
        "steps": [
            ("python", "prep_data_3481.py"),
            ("node", "build_tiandi_3481.mjs"),
            ("python", "build_models_3481.py"),
            ("python", "verify_models_3481.py"),
            ("python", "build_premium_bridge_3481.py"),
        ],
        "artifacts": [
            "analysis.json",
            "tiandi_3481.json",
            "../dcf/3481-群創-DCF.xlsx",
            "verify_report.json",
            "premium_bridge_3481.json",
        ],
    },
}


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def artifact_hashes(config: dict) -> dict[str, str]:
    root = config["root"]
    return {relative: digest((root / relative).resolve()) for relative in config["artifacts"]}


def run_topic(name: str, check_only: bool) -> bool:
    config = TOPICS[name]
    root = config["root"]
    verify_manifest(root / "raw-inputs.lock.json")
    before = artifact_hashes(config) if check_only else None
    environment = dict(os.environ)
    environment["PYTHONDONTWRITEBYTECODE"] = "1"
    for runtime, relative in config["steps"]:
        executable = sys.executable if runtime == "python" else "node"
        subprocess.run(
            [executable, str(root / relative)],
            cwd=REPO,
            env=environment,
            check=True,
        )
    after = artifact_hashes(config)
    print(f"[{name}]")
    for relative, value in after.items():
        print(f"{value}  {relative}")
    if before is not None and before != after:
        changed = [relative for relative in before if before[relative] != after[relative]]
        print(f"REFUSE: rebuild changed tracked artifacts: {changed}", file=sys.stderr)
        return False
    return True


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--topic", choices=["all", *TOPICS], default="all")
    parser.add_argument(
        "--check",
        action="store_true",
        help="fail if rebuilding changes any tracked artifact bytes",
    )
    args = parser.parse_args(argv[1:])

    runtime_problems = validate_runtime()
    if runtime_problems:
        for problem in runtime_problems:
            print(f"REFUSE: {problem}", file=sys.stderr)
        return 2
    selected = list(TOPICS) if args.topic == "all" else [args.topic]
    return 0 if all(run_topic(name, args.check) for name in selected) else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
