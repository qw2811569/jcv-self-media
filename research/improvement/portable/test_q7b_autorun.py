"""Q7-B case contract and the observed CLI preface failure, offline."""

import io
from tempfile import TemporaryDirectory
import unittest
from pathlib import Path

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
        data["package"]["version"] = build.VERSION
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

        official = dict(item["sources"][0], url="https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=G0400152",
                        access_status="read")
        for field, value in (("statutoryDeadlineDate", "2027-03-16"), ("exception", "none")):
            pending_item = next(i for i in data["items"] if i["id"] == f"Q7B-3231-{field}")
            pending_item.update(observation=f"value: {value}", sources=[official], missing_evidence=["年底股本"])
            errors, _ = runner.check_contract(intake.encoded(data), run_id, build.ROOT)
            self.assertIn("q7b_year_end_original_pending", errors)

    def test_replay_cannot_attach_modified_raw_to_an_old_receipt(self):
        raw = b'{"fixture":null}'
        receipt = {"original_sha256": build.sha(raw), "original_bytes": len(raw)}
        changed = b'{"fixture":true}'
        with self.assertRaisesRegex(ValueError, "q7b_replay_receipt_raw_mismatch"):
            runner.receive_result(changed, Path("unused"), build.ROOT, "codex-cli", "unused", receipt)

    def test_supplement_replay_requires_the_persisted_receipt(self):
        raw = b"Reading done.\n" + intake.encoded(fake_feedback())
        with TemporaryDirectory() as folder:
            root = Path(folder)
            receipt = intake.receive(io.BytesIO(raw), "fixture", repo=root)
            self.assertEqual(receipt["errors"], ["invalid_json_or_structure"])
            forged = {**receipt, "errors": []}
            with self.assertRaisesRegex(ValueError, "q7b_replay_receipt_raw_mismatch"):
                runner.receive_result(raw, root, build.ROOT, "codex-cli", "unused", forged)

    def test_supplement_replay_cannot_reassign_the_receipt_platform(self):
        raw = b"Reading done.\n" + intake.encoded(fake_feedback())
        with TemporaryDirectory() as folder:
            root = Path(folder)
            receipt = intake.receive(io.BytesIO(raw), "fixture", repo=root,
                                     platform="claude-code-cli", package_version="0.2.1")
            with self.assertRaisesRegex(ValueError, "q7b_replay_receipt_platform_mismatch"):
                runner.receive_result(raw, root, build.ROOT, "codex-cli", "unused", receipt)
            self.assertEqual(list((root / ".tmp/feedback-intake").glob("r-*")),
                             [root / ".tmp/feedback-intake" / receipt["receipt_id"]])


if __name__ == "__main__":
    unittest.main()
