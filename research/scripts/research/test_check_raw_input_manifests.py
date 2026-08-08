#!/usr/bin/env python3
"""Tests for check_raw_input_manifests.py (stdlib only)."""

from __future__ import annotations

import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from check_raw_input_manifests import ManifestError, verify_manifest  # noqa: E402


class RawInputManifestTests(unittest.TestCase):
    def fixture(self, directory: Path, relative: str = "raw/input.json") -> Path:
        payload = b"[]\n"
        target = directory / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(payload)
        manifest = {
            "schema_version": 1,
            "files": [
                {
                    "path": relative,
                    "bytes": len(payload),
                    "sha256": hashlib.sha256(payload).hexdigest(),
                    "consumers": ["producer.py"],
                    "source": {"provider": "fixture", "dataset": "rows"},
                }
            ],
        }
        path = directory / "raw-inputs.lock.json"
        path.write_text(json.dumps(manifest), encoding="utf-8")
        return path

    def test_valid_manifest(self):
        with tempfile.TemporaryDirectory() as directory:
            self.assertEqual(verify_manifest(self.fixture(Path(directory))), 1)

    def test_hash_mismatch_fails(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            manifest = self.fixture(root)
            (root / "raw/input.json").write_text("changed", encoding="utf-8")
            with self.assertRaisesRegex(ManifestError, "sha256 mismatch"):
                verify_manifest(manifest)

    def test_parent_traversal_fails(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            manifest = self.fixture(root)
            doc = json.loads(manifest.read_text())
            doc["files"][0]["path"] = "../outside.json"
            manifest.write_text(json.dumps(doc), encoding="utf-8")
            with self.assertRaisesRegex(ManifestError, "unsafe path"):
                verify_manifest(manifest)

    def test_symlinked_input_fails(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            outside = root / "outside.json"
            outside.write_bytes(b"[]\n")
            manifest = self.fixture(root)
            target = root / "raw/input.json"
            target.unlink()
            target.symlink_to(outside)
            with self.assertRaisesRegex(ManifestError, "symlinked input"):
                verify_manifest(manifest)


if __name__ == "__main__":
    unittest.main()
