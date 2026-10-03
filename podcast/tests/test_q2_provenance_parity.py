"""Q2 出處 v2 兩語言對帳（Codex R11 H6）。

同一張表 fixtures/q2-provenance-parity.json 的每一份 baseline bytes，Python 這邊走完整的
validate_policy_week_record，JS 那邊（tools/lib/q2-publication-provenance.test.mjs）走 CLI 用的同一個函式；
兩邊都必須得到表上寫死的結論。結論是宣告，不取自任何一邊的輸出，所以任一邊漂移都會在自己那側變紅。
"""

from __future__ import annotations

from datetime import date
import json
from pathlib import Path
import tempfile
import unittest

import test_scan_biaotai_quadrants as QUADRANTS

SCAN = QUADRANTS.SCAN
TABLE = json.loads(
    (Path(__file__).resolve().parent / "fixtures" / "q2-provenance-parity.json").read_text(encoding="utf-8")
)


class Q2ProvenanceParityTests(unittest.TestCase):
    def test_every_case_matches_the_declared_verdict(self) -> None:
        self.assertEqual(TABLE["schema"], "q2-provenance-parity/v1")
        self.assertGreaterEqual(len(TABLE["cases"]), 13)
        helper = QUADRANTS.PublishedQ2BaselineTests()
        selection_day = date.fromisoformat(TABLE["selection_day"])
        with tempfile.TemporaryDirectory(prefix="q2-parity-") as raw:
            podcast_dir = Path(raw) / "podcast"
            helper.write_episode(
                podcast_dir, 44, published_at="2026-08-14 05:31:31", scan_week_end="2026-08-07",
                calls=[("3017", 2)], issued_at="2026-08-08",
            )
            _, template = helper.baseline_and_record(podcast_dir, selection_day, 46)
        self.assertEqual(template["selection_week_end"], TABLE["selection_day"])
        verdicts = {}
        for case in TABLE["cases"]:
            # baseline_json 保留原始 JSON 文字（例如 8912.0 解出 float），兩邊各自解析同一份 bytes。
            baseline = json.loads(case["baseline_json"]) if "baseline_json" in case else case["baseline"]
            record = json.loads(json.dumps(template))
            record["q2_entry_baseline"] = baseline
            # input_hashes 依 baseline 自己宣告的雜湊補齊：這張表只對帳出處形狀，檔案雜湊由 root verifier 另驗。
            hashes = {
                f"published:{baseline['source_published_calls_path']}": baseline["source_published_calls_sha256"],
                f"published:{baseline['source_scan_path']}": baseline["source_scan_sha256"],
            }
            for ref in baseline.get("source_publication_proof_refs") or []:
                if isinstance(ref, dict) and isinstance(ref.get("path"), str) and "sha256" in ref:
                    hashes[f"published:{ref['path']}"] = ref["sha256"]
            record["input_hashes"] = hashes
            try:
                SCAN.validate_policy_week_record(record)
                verdicts[case["label"]] = True
            except SCAN.DataAbort:
                verdicts[case["label"]] = False
        self.assertEqual(verdicts, {case["label"]: case["accept"] for case in TABLE["cases"]})


if __name__ == "__main__":
    unittest.main()
