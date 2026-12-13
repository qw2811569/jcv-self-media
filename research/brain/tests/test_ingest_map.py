"""Synthetic map ingestion through brain.py."""

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

BRAIN = Path(__file__).resolve().parents[1] / "brain.py"


class IngestMapTests(unittest.TestCase):
    def test_missing_direction_evidence(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            judgment = root / "bundle.json"
            judgment.write_text(json.dumps({"schema": "imap.judgment/v2", "bundleId": "sample",
                "directions": [{"id": 7, "representative": {"code": "9991"},
                                "factors": {"漲": {"level": 1, "reason": "合成"}}}]}))
            manifest = root / "evidence.json"
            manifest.write_text(json.dumps({"schema": "rk-evidence/v1", "as_of": "2026-10-08",
                "tool_commit": "a" * 40, "cards": [], "scan_sha256": "b" * 64}))
            run = subprocess.run([sys.executable, str(BRAIN), "claims", "ingest-map",
                                  "--judgment", str(judgment), "--evidence", str(manifest),
                                  "--data-dir", str(root / "brain")], capture_output=True, text=True)
            self.assertEqual(run.returncode, 3, run.stderr)
            self.assertIn("7", run.stdout + run.stderr)
            self.assertIn("evidence", run.stdout + run.stderr)
            self.assertFalse((root / "brain/claims.jsonl").exists())
