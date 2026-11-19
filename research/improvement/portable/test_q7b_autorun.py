"""Q7-B case contract and the observed CLI preface failure, offline."""

import unittest

import build
import intake
import q7b_autorun as runner
from test_intake import fake_feedback


class Q7BAutorunTests(unittest.TestCase):
    def test_recovers_one_exact_json_suffix_without_altering_bytes(self):
        answer = intake.encoded(fake_feedback())
        preface = "已讀原件，開始整理。\n\n".encode()
        self.assertEqual(runner.trailing_answer(preface + answer), (len(preface), answer))
        for raw in (answer, preface + answer + answer, b"{}\n" + answer, b"```json\n" + answer):
            self.assertIsNone(runner.trailing_answer(raw))

    def test_null_rows_require_gaps_and_nonofficial_sources_fail(self):
        data = fake_feedback()
        run_id = "Q7B-test-claude-code-cli"
        data.update(export_id=run_id, run_id=run_id, method_versions=[f"industry-map {build.VERSION}-candidate"])
        data["items"] = [dict(data["items"][0], id=claim, claim_or_lesson_id=claim, domain="imap-engineering",
                              kind="new_information", observation="value: null", sources=[])
                         for claim in sorted(runner.CLAIM_IDS)]
        errors, gaps = runner.check_contract(intake.encoded(data), run_id, build.ROOT)
        self.assertEqual(errors, [])
        self.assertTrue(gaps["summary"]["clean"])
        item = data["items"][0]
        item["missing_evidence"] = []
        self.assertFalse(runner.check_contract(intake.encoded(data), run_id, build.ROOT)[1]["summary"]["clean"])
        item["sources"] = fake_feedback()["items"][0]["sources"]
        self.assertIn("q7b_nonofficial_source", runner.check_contract(intake.encoded(data), run_id, build.ROOT)[0])


if __name__ == "__main__":
    unittest.main()
