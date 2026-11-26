"""合成資料只測F規則邊界／拒絕；真C6核對另有本機收據，不依賴CI外部檔案。"""

import copy
from fractions import Fraction
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import p4_diagnostic as p4


def sample():
    value = {"method": "pe", "quality": "anchored", "comparable": True,
             "eps": {"value": "10"}, "multiple": {"value": "11"}, "sources": []}
    direction = {"id": 1, "representative": {"code": "fake"}, "valuation": value,
                 "factors": {}, "catalyst": {"sources": [{"label": "synthetic-no-validUntil"}]}}
    assembled = {"directions": [{"directionId": 1, "representative": {"code": "fake"},
        "close": {"date": "2026-10-08", "value": "100"},
        "valuation": {"fairValue": {"exact": "110/1", "display": "110.00"},
            "upsidePct": {"exact": "10/1", "display": "10.00"}, "valuationScore": 8,
            "bandPct": 10, "thresholds": [
                {"bandPct": 10, "price": {"exact": "100/1", "display": "100.00"}, "scoreAtOrBelow": 8, "scoreAbove": 0},
                {"bandPct": 20, "price": {"exact": "275/3", "display": "91.67"}, "scoreAtOrBelow": 12, "scoreAbove": 8},
                {"bandPct": 30, "price": {"exact": "1100/13", "display": "84.62"}, "scoreAtOrBelow": 16, "scoreAbove": 12},
                {"bandPct": 40, "price": {"exact": "550/7", "display": "78.57"}, "scoreAtOrBelow": 20, "scoreAbove": 16}]},
        "scores": {"rank": 1, "total": 8, "breakdown": {"valuation": 8}}, "rankingSensitivity": []}]}
    inputs = {"judgment": {"directions": [direction]}, "rubric": {"valuationBands": [[10, 8], [20, 12], [30, 16], [40, 20]], "researchDeduction": 4},
              "market": {"tradeDate": "2026-10-08", "stocks": [{"code": "fake", "date": "2026-10-08", "close": "100"}]},
              "evaluationDate": "2026-10-08", "assembled": copy.deepcopy(assembled)}
    return inputs, assembled


class P4DiagnosticTests(unittest.TestCase):
    def test_paths_can_be_moved_to_another_machine(self):
        code = "import p4_diagnostic as d; print(d.P4_REPO, d.P4_RUNTIME)"
        here = Path(p4.__file__).parent
        for extra, want in (({}, "/home/chenkuichen/app/jcv-courses /home/chenkuichen/.local/share/jcv-imap"),
                            ({"RS_P4_REPO": "/x/p4", "RS_P4_RUNTIME": "/x/run"}, "/x/p4 /x/run")):
            env = {k: v for k, v in os.environ.items() if k not in ("RS_P4_REPO", "RS_P4_RUNTIME")}
            out = subprocess.run([sys.executable, "-B", "-c", code], cwd=here, env=dict(env, **extra),
                                 capture_output=True, text=True, check=True).stdout
            self.assertEqual(out.strip(), want)

    def test_exact_equality_is_inclusive_and_no_values_exported(self):
        inputs, assembled = sample()
        result = p4.calculate(inputs, assembled, 1)
        self.assertTrue(result["all_checks_match"])
        self.assertTrue(result["checks"]["threshold_10_inclusive_scores"])
        self.assertEqual(result["g_gap"]["sources_with_validUntil"], 0)
        self.assertNotIn("fair", result)
        self.assertNotIn("close", result)

    def test_frozen_wrong_threshold_or_score_detected(self):
        for field in ("exact", "display"):
            inputs, assembled = sample()
            assembled["directions"][0]["valuation"]["thresholds"][0]["price"][field] = "99"
            result = p4.calculate(inputs, assembled, 1)
            self.assertFalse(result["all_checks_match"])
        inputs, assembled = sample()
        assembled["directions"][0]["valuation"]["thresholds"][0]["scoreAbove"] = 8
        self.assertFalse(p4.calculate(inputs, assembled, 1)["all_checks_match"])

    def test_pin_drift_and_path_escape_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "input.json").write_text("changed")
            with self.assertRaisesRegex(ValueError, "p4_source_revision"):
                p4.read_pinned({"root": "repo", "path": "input.json", "sha256": "0" * 64}, {"repo": root})
            with self.assertRaisesRegex(ValueError, "p4_path_not_allowed"):
                p4.read_pinned({"root": "repo", "path": "../escape", "sha256": "0" * 64}, {"repo": root})

    def test_fixed_uses_exact_half_away_from_zero(self):
        self.assertEqual(p4.fixed(Fraction("1.005")), "1.01")
        self.assertEqual(p4.fixed(Fraction("-1.005")), "-1.01")
        self.assertEqual(p4.fixed(Fraction("-0.004")), "0.00")

    def test_unsupported_valuation_rejected(self):
        inputs, assembled = sample()
        inputs["judgment"]["directions"][0]["valuation"]["method"] = "pb"
        with self.assertRaisesRegex(ValueError, "p4_unsupported_rule"):
            p4.calculate(inputs, assembled, 1)


if __name__ == "__main__":
    unittest.main()
