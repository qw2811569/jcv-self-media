#!/usr/bin/env python3
"""Verify tracked raw research snapshots against their SHA manifests."""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path


class ManifestError(ValueError):
    pass


def verify_manifest(manifest_path: Path) -> int:
    manifest_path = manifest_path.resolve()
    root = manifest_path.parent.resolve()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("schema_version") != 1:
        raise ManifestError(f"{manifest_path}: unsupported schema_version")
    files = manifest.get("files")
    if not isinstance(files, list) or not files:
        raise ManifestError(f"{manifest_path}: files must be a non-empty list")

    seen = set()
    for entry in files:
        relative = entry.get("path")
        if not isinstance(relative, str) or not relative:
            raise ManifestError(f"{manifest_path}: every file needs a path")
        relative_path = Path(relative)
        if relative_path.is_absolute() or ".." in relative_path.parts:
            raise ManifestError(f"{manifest_path}: unsafe path {relative}")
        if relative in seen:
            raise ManifestError(f"{manifest_path}: duplicate path {relative}")
        seen.add(relative)

        unresolved = root / relative_path
        cursor = root
        for part in relative_path.parts:
            cursor /= part
            if cursor.is_symlink():
                raise ManifestError(f"{manifest_path}: symlinked input {relative}")
        candidate = unresolved.resolve()
        try:
            candidate.relative_to(root)
        except ValueError as error:
            raise ManifestError(f"{manifest_path}: input escapes manifest root {relative}") from error
        if not candidate.is_file():
            raise ManifestError(f"{manifest_path}: missing input {relative}")
        payload = candidate.read_bytes()
        actual_hash = hashlib.sha256(payload).hexdigest()
        if actual_hash != entry.get("sha256"):
            raise ManifestError(f"{manifest_path}: sha256 mismatch for {relative}")
        if len(payload) != entry.get("bytes"):
            raise ManifestError(f"{manifest_path}: byte length mismatch for {relative}")
        consumers = entry.get("consumers")
        if not isinstance(consumers, list) or not consumers:
            raise ManifestError(f"{manifest_path}: {relative} has no declared consumer")
        source = entry.get("source")
        if not isinstance(source, dict) or not source.get("provider") or not source.get("dataset"):
            raise ManifestError(f"{manifest_path}: {relative} has incomplete source metadata")
    return len(files)


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print("Usage: check_raw_input_manifests.py <manifest> [...]", file=sys.stderr)
        return 2
    total = 0
    try:
        for raw_path in argv[1:]:
            total += verify_manifest(Path(raw_path))
    except (OSError, json.JSONDecodeError, ManifestError) as error:
        print(f"raw inputs: FAIL: {error}", file=sys.stderr)
        return 1
    print(f"raw inputs: PASS ({total} files across {len(argv) - 1} manifests)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
