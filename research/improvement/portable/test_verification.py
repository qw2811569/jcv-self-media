"""核實流程的工程測試：離線，不連網；用 RS-26 真回件、RS-24 已保管來源與 RS-17 彩排原件。

不證真實平台回流、官方原件內容、研究改善或採用。
"""

import copy
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

import intake
import pilot_projection
import test_intake
import verification


ROOT = intake.ROOT
AREA = pilot_projection.AREA
CHECKPOINT_ID = "ckpt-jcv-pilot-a-c2g-20261119T0514-01"
HANDOFF = ROOT / AREA / "handoffs" / CHECKPOINT_ID
REAL_CHECKPOINT = (HANDOFF / "checkpoint.json").read_bytes()
PILOT_RELEASE = json.loads((ROOT / AREA / "releases/0.1.0-candidate/release-receipt.json").read_bytes())
S08 = ROOT / "stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/corpus/pipeline/raw/6862_monthrev.json"
RS17_ORIGINAL = ROOT / "research/improvement/portable/rehearsals/2026-11-14/attempt-1/feedback.json"
RS17_SHA = "f32e27988e062eab7ac4e54ac19625a1eedfce03599a0c8110e37454a81a3e9d"
PLATFORM_ON_RECEIPT = "claude.ai"


def verifier(handle="verifier-human", kind="human", platform="none", session_id=None, relationship="none"):
    return {"handle": handle, "kind": kind, "platform": platform, "session_id": session_id,
            "relationship": relationship}


def original(path=None, klass="publisher_original", as_of="2026-11", **extra):
    base = {"class": klass, "file": str(path) if path else None, "publisher": "假發行者",
            "url": "https://example.org/fake", "locator": "假表格甲", "retrieved_at": "2026-11-19T05:00:00+08:00",
            "as_of": as_of, "published_at": None}
    base.update(extra)
    return base


def submission(order_id, assertion_id, who, orig, rows, conclusion, reason, missing=(), notes=None):
    return {"schema": verification.INPUT_SCHEMA, "order_id": order_id, "assertion_id": assertion_id,
            "verifier": who, "original": orig, "comparisons": list(rows), "conclusion": conclusion,
            "reason": reason, "missing": list(missing), "notes": notes}


def good_rows():
    """覆蓋假主張的全部有意義數字（1000 與 911645）。"""
    return [number_row("1000", "1000"), number_row("911645", "911645")]


DECLARER = "assistant-declarer"
FIELDS = {"金額": "1000", "筆數": "911645"}  # 工單明確宣告的結構化主張欄位


def number_row(claimed="1000", found="1000", field=None):
    field = field or {"911645": "筆數"}.get(claimed, "金額")
    return {"field": field, "kind": "number", "claimed": claimed, "original": found}


def _unused_number_row(claimed="1000", found="1000"):
    return {"field": "假數字", "kind": "number", "claimed": claimed, "original": found}


class Base(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name) / "repo"
        for rel in (AREA + "releases/0.1.0-candidate", AREA + "events", AREA + "handoffs/" + CHECKPOINT_ID,
                    "research/improvement/portable/releases/0.1.0-candidate"):
            shutil.copytree(ROOT / rel, self.repo / rel)
        shutil.copy(ROOT / AREA / "sources.json", self.repo / AREA / "sources.json")
        self.files = Path(self.temp.name) / "files"
        self.files.mkdir()

    def receive(self, raw, repo=None, **kwargs):
        repo = repo or self.repo
        match = {k: PILOT_RELEASE[k] for k in ("package_id", "package_version", "source_commit_sha",
                                               "package_sha256", "release_channel", "projection_sha256")}
        kwargs.setdefault("platform", PLATFORM_ON_RECEIPT)
        kwargs.setdefault("package_version", "0.1.0")
        with patch.object(pilot_projection, "release_match", return_value=([], match)), \
                patch.object(pilot_projection, "parent_errors", return_value=[]):
            return intake.receive(io.BytesIO(raw), "本人", PILOT_RELEASE["source_commit_sha"], repo=repo, **kwargs)

    def checkpoint_receipt(self, raw=REAL_CHECKPOINT):
        result = self.receive(raw)
        self.assertIn(result["disposition"], ("received", "duplicate"), result["errors"])
        return result

    def feedback_receipt(self, data=None):
        data = data or test_intake.fake_feedback()
        result = intake.receive(io.BytesIO(intake.encoded(data)), "本人",
                                test_intake.TRUSTED["source_commit_sha"], repo=self.repo)
        self.assertEqual(result["disposition"], "received", result["errors"])
        return result

    def orders(self, receipt, **kwargs):
        return [o for o, _ in verification.create_orders(self.repo, self.repo, receipt["receipt_id"], **kwargs)]

    def file(self, name="original.bin", content=b"fake original bytes"):
        path = self.files / name
        path.write_bytes(content)
        return path

    def record(self, data):
        return verification.append_record(self.repo, data)[0]

    def refused(self, data):
        with self.assertRaises(verification.Refused) as caught:
            verification.append_record(self.repo, data)
        return str(caught.exception)

    def chain(self, order_id):
        return verification.private_chain(self.repo / ".tmp/feedback-verification", order_id)


class OrderTests(Base):
    def test_checkpoint_orders_list_receipt_package_fingerprints_and_producer(self):
        receipt = self.checkpoint_receipt()
        orders = self.orders(receipt)
        self.assertEqual([o["claim_key"] for o in orders], ["RS24-A-01", "RS24-A-02", "RS24-A-03"])
        first = orders[0]
        self.assertEqual(first["source"]["receipt_id"], receipt["receipt_id"])
        self.assertEqual(first["source"]["original_sha256"], hashlib.sha256(REAL_CHECKPOINT).hexdigest())
        self.assertEqual(first["package"]["package_version"], "0.1.0")
        self.assertEqual(first["package"]["source_commit_sha"], PILOT_RELEASE["source_commit_sha"])
        self.assertEqual(first["producer"]["platform"], "claude.ai")  # 取轉交者補述，不取模型自稱 unknown
        self.assertEqual(first["producer"]["claimed_platform"], "unknown")
        self.assertEqual(first["subject"]["self_reported_category"], "未提供")
        self.assertRegex(first["subject"]["content_fingerprint"], r"^[0-9a-f]{64}$")
        self.assertTrue(first["subject"]["missing_evidence"])
        self.assertFalse(first["pr_eligible"] or first["adoption"] or first["rules_changed"])
        kinds = {a["assertion_id"]: a["type"] for a in first["assertions"]}
        self.assertEqual(kinds["F-STATUS-snapshot_matches_claim"], "package_fidelity")
        self.assertEqual(kinds["F-BLIND-B-OFFICIAL-REV"], "package_fidelity")
        self.assertEqual(kinds["X-OFFICIAL"], "external_fact")
        external = [a for a in first["assertions"] if a["assertion_id"] == "X-OFFICIAL"][0]
        self.assertEqual(external["claimed_as_of"], "2026-06-30")
        self.assertEqual({h["source_id"] for h in external["expected_original"]["custody_hints"]}, {"S05", "S08"})
        self.assertEqual(external["claim_fields"], {"2025H1": "1259410", "2026H1": "911645"})  # 取自鎖定帳本，不含 unit／tolerance
        self.assertFalse(external["manual_check_required"])
        by_claim = {o["claim_key"]: o for o in orders}
        fields = lambda key: [a for a in by_claim[key]["assertions"] if a["assertion_id"] == "X-OFFICIAL"][0]["claim_fields"]
        self.assertEqual(fields("RS24-A-02"), {"3236": "47.09", "3357": "15.73", "6862": "20.73"})
        self.assertEqual(fields("RS24-A-03"), {"denominator": "1259410", "expected": "-27.61", "numerator": "911645"})

    def test_orders_are_idempotent_and_single_finding_selectable(self):
        receipt = self.checkpoint_receipt()
        a = self.orders(receipt, finding="RS24-A-02")
        b = self.orders(receipt, finding="RS24-A-02")
        self.assertEqual(len(a), 1)
        self.assertEqual(a[0]["order_id"], b[0]["order_id"])
        self.assertEqual(a[0], b[0])  # 冪等：回傳的是既有工單，內容完全相同
        with self.assertRaises(verification.Refused):
            self.orders(receipt, finding="RS24-A-99")
        with self.assertRaises(verification.Refused):
            self.orders(receipt, item="whatever")

    def test_feedback_item_order_uses_receipt_fingerprint_and_sources(self):
        receipt = self.feedback_receipt()
        (order,) = self.orders(receipt)
        self.assertEqual(order["subject"]["content_fingerprint"], receipt["item_results"][0]["content_fingerprint"])
        self.assertEqual(order["subject"]["self_reported_category"], "方法改進")
        self.assertEqual(order["producer"]["platform"], "ChatGPT")
        self.assertEqual(order["subject"]["contradictions"], [])
        self.assertEqual(order["subject"]["missing_evidence"], ["原件"])
        (assertion,) = order["assertions"]
        self.assertEqual(assertion["claimed_as_of"], "2026-11")
        self.assertEqual(assertion["expected_original"]["url"], "https://example.org/fake")

    def test_item_without_sources_yields_unverifiable_assertion(self):
        data = test_intake.fake_feedback()
        data["items"][0]["sources"] = []
        (order,) = self.orders(self.feedback_receipt(data))
        self.assertEqual(order["assertions"][0]["assertion_id"], "S0")
        self.assertIsNone(order["assertions"][0]["expected_original"])

    def test_non_received_receipts_are_refused_without_leaking(self):
        # RS-17 彩排原件：舊 CLI 收件只留退補，不能開工單。
        rs17 = intake.receive(io.BytesIO(RS17_ORIGINAL.read_bytes()), "本人", None, repo=self.repo)
        self.assertEqual(rs17["original_sha256"], RS17_SHA)
        self.assertEqual(rs17["disposition"], "needs_supplement")
        with self.assertRaises(verification.Refused) as caught:
            self.orders(rs17)
        self.assertEqual(str(caught.exception), "receipt_not_verifiable_needs_supplement")
        # 疑似秘密：隔離件不能開工單。
        data = test_intake.fake_feedback()
        data["items"][0]["observation"] = "token=" + "abcd1234efgh"
        quarantined = intake.receive(io.BytesIO(intake.encoded(data)), "本人",
                                     test_intake.TRUSTED["source_commit_sha"], repo=self.repo)
        self.assertEqual(quarantined["disposition"], "quarantined")
        with self.assertRaises(verification.Refused) as caught:
            self.orders(quarantined)
        self.assertEqual(str(caught.exception), "receipt_not_verifiable_quarantined")
        self.assertNotIn("abcd1234", str(caught.exception))
        # 補述與模型矛盾的 conflict 也一樣。
        conflict = self.receive(REAL_CHECKPOINT, platform="ChatGPT")
        self.assertEqual(conflict["disposition"], "conflict")
        with self.assertRaises(verification.Refused):
            self.orders(conflict)

    def test_tampered_original_or_loose_permissions_refused(self):
        receipt = self.checkpoint_receipt()
        directory = self.repo / ".tmp/feedback-intake" / receipt["receipt_id"]
        os.chmod(directory, 0o755)
        with self.assertRaises(verification.Refused) as caught:
            self.orders(receipt)
        self.assertEqual(str(caught.exception), "receipt_store_permissions")
        os.chmod(directory, 0o700)
        raw_path = directory / "original.bin"
        raw_path.write_bytes(raw_path.read_bytes() + b" ")
        with self.assertRaises(verification.Refused) as caught:
            self.orders(receipt)
        self.assertEqual(str(caught.exception), "original_sha_mismatch")

    def test_receipt_id_format_and_missing(self):
        with self.assertRaises(verification.Refused):
            verification.load_receipt(self.repo, "../etc")
        with self.assertRaises(verification.Refused):
            verification.load_receipt(self.repo, "r-" + "0" * 32)

    def test_package_projection_mismatch_refused(self):
        receipt = self.checkpoint_receipt()
        path = self.repo / AREA / "releases/0.1.0-candidate/payload/projection.json"
        data = json.loads(path.read_bytes())
        data["topic"] = "被改過"
        path.write_bytes(intake.encoded(data))
        with self.assertRaises(verification.Refused) as caught:
            self.orders(receipt)
        self.assertEqual(str(caught.exception), "projection_release_mismatch")


class AutocheckTests(Base):
    def test_real_checkpoint_fidelity_all_verified_by_tool(self):
        orders = self.orders(self.checkpoint_receipt())
        for order in orders:
            results = verification.autocheck(self.repo, order["order_id"])
            self.assertEqual({r["conclusion"] for r in results}, {"verified"})
            self.assertEqual(len(results), 3)
            self.assertEqual(verification.autocheck(self.repo, order["order_id"]), [])  # 不重複追加
            records = self.chain(order["order_id"])
            for r in records:
                self.assertEqual(r["verifier"]["kind"], "tool")
                self.assertEqual(r["original"]["evidence_level"], "release_payload")
                self.assertEqual(r["independence"]["class"], "independent")
                self.assertFalse(r["pr_eligible"])
            status = verification.order_status(order, records)
            self.assertEqual(status["assertions"]["X-OFFICIAL"]["status"], "pending")
            self.assertEqual(status["overall"], "pending")  # 外部事實層尚未有人核

    def test_finding_citing_wrong_status_or_phantom_blindspot_is_contradicted(self):
        data = json.loads(REAL_CHECKPOINT)
        data["checkpoint_id"] = "ckpt-negative-1"
        data["findings"][0]["observation"] = "已讀摘要。ledger 狀態 calculation_matches。"
        data["findings"][0]["limitation"] = "缺件 B-NO-SUCH-SPOT。"
        order = self.orders(self.checkpoint_receipt(intake.encoded(data)), finding="RS24-A-01")[0]
        results = {r["assertion_id"]: r["conclusion"] for r in verification.autocheck(self.repo, order["order_id"])}
        self.assertEqual(results["F-STATUS-calculation_matches"], "contradicted")
        self.assertEqual(results["F-BLIND-B-NO-SUCH-SPOT"], "contradicted")
        records = self.chain(order["order_id"])
        diffs = [c["diff"] for r in records for c in r["comparisons"] if not c["match"]]
        self.assertTrue(all(diffs))
        self.assertEqual(verification.order_status(order, records)["overall"], "contradicted")

    def test_fidelity_refuses_wrong_file(self):
        order = self.orders(self.checkpoint_receipt(), finding="RS24-A-01")[0]
        who = verifier("rs-verification-autocheck", "tool")
        row = {"field": "x", "kind": "text", "claimed": "a", "original": "a"}
        wrong = self.file(content=b"not the projection")
        data = submission(order["order_id"], "F-BLIND-B-P4-FG", who, original(wrong, "release_payload", url=None,
                          publisher=None, retrieved_at=None, as_of=None), [row], "unverified",
                          "original_not_obtained", ["固定包 projection"])
        record = self.record(data)
        self.assertEqual(record["original"]["evidence_level"], "none")
        data["conclusion"], data["reason"], data["missing"] = "verified", "verified_all_match", []
        self.assertEqual(self.refused(data), "conclusion_exceeds_evidence_verified")


class FidelityBindingTests(Base):
    def setUp(self):
        super().setUp()
        self.order = self.orders(self.checkpoint_receipt(), finding="RS24-A-01")[0]
        self.oid = self.order["order_id"]
        self.projection = self.repo / self.order["package_release_file"]["projection_path"]

    def fidelity(self, rows, who=None, assertion="F-BLIND-B-P4-FG", conclusion="verified", reason="verified_all_match"):
        orig = original(self.projection, "release_payload", url=None, publisher=None, retrieved_at=None, as_of=None)
        return submission(self.oid, assertion, who or verifier("human-checker"), orig, rows, conclusion, reason)

    def test_irrelevant_row_with_correct_file_cannot_verify_or_contradict(self):
        row = {"field": "irrelevant", "kind": "text", "claimed": "x", "original": "x"}
        self.assertEqual(self.refused(self.fidelity([row])), "comparison_not_bound_to_assertion")
        odd = dict(row, original="y")
        self.assertEqual(self.refused(self.fidelity([odd], conclusion="contradicted",
                                                    reason="contradicted_same_period")),
                         "comparison_not_bound_to_assertion")
        self.assertEqual(self.chain(self.oid), [])

    def test_tool_derived_row_is_the_only_accepted_row(self):
        assertion = [a for a in self.order["assertions"] if a["assertion_id"] == "F-BLIND-B-P4-FG"][0]
        derived = verification.fidelity_row(self.order, assertion, json.loads(self.projection.read_bytes()))
        record = self.record(self.fidelity([derived]))
        self.assertEqual(record["conclusion"], "verified")
        self.assertEqual(record["comparisons"][0]["original"], "是")

    def test_tool_kind_cannot_verify_external_facts(self):
        row = {"field": "x", "kind": "text", "claimed": "911645", "original": "911645"}
        data = submission(self.oid, "X-OFFICIAL", verifier("rs-verification-autocheck", "tool"),
                          original(S08, "publisher_original", as_of="2026-06"), [row], "unverified",
                          "verifier_judgment", ["官方原表"])
        self.assertEqual(self.refused(data), "tool_not_allowed_for_external_fact")

    def test_tampered_projection_copy_gets_no_release_level(self):
        copy_path = self.file("projection.json", self.projection.read_bytes().replace(b"RS24-A-01", b"RS24-A-0X", 1))
        orig = original(copy_path, "release_payload", url=None, publisher=None, retrieved_at=None, as_of=None)
        data = submission(self.oid, "F-BLIND-B-P4-FG", verifier("human-checker"), orig, [], "unverified",
                          "original_not_obtained", ["固定包原檔"])
        self.assertEqual(self.record(data)["original"]["evidence_level"], "none")


class PeriodAndIndependenceTests(unittest.TestCase):
    def test_alignment_requires_matching_coverage(self):
        a = verification.alignment
        self.assertEqual(a("2026-11", "2026-11"), "same_period")
        self.assertEqual(a("2026-06-30", "2026-06"), "same_period")  # 單日時點：只比截止日
        self.assertEqual(a("2026-06-30", "2026H1"), "same_period")
        self.assertEqual(a("2025", "2025Q4"), "unknown")  # 全年 ≠ 單季，即使截止日相同
        self.assertEqual(a("2026H1", "2026-06"), "unknown")
        self.assertEqual(a("2026Q1", "2026Q2"), "original_newer")
        self.assertEqual(a("2026Q2", "2026Q1"), "original_older")
        self.assertEqual(a("2026-11", "2026"), "original_newer")
        self.assertEqual(a(None, "2026-11"), "unknown")
        self.assertEqual(a("2026-02-30", "2026-11"), "unknown")

    def test_platform_aliases_do_not_defeat_independence(self):
        producer = {"platform": "ChatGPT", "run_id": "r", "export_or_checkpoint_id": "e"}
        for name in ("chatgpt.com", "https://chatgpt.com/", "ChatGPT (web)", "chat.openai.com", "OpenAI", " CHATGPT "):
            who = verifier("agent-x", "agent", name)
            self.assertEqual(verification.classify_independence(who, producer)[0], "weak_same_platform", name)
        claude = {"platform": "claude.ai", "run_id": "r", "export_or_checkpoint_id": "e"}
        for name in ("Claude", "claude.com", "claude.ai/new", "Claude Web"):
            self.assertEqual(verification.classify_independence(verifier("a", "agent", name), claude)[0],
                             "weak_same_platform", name)
        self.assertEqual(verification.classify_independence(verifier("a", "agent", "claude-code"), claude)[0],
                         "independent")
        self.assertEqual(verification.classify_independence(verifier("a", "agent", "codex"), producer)[0],
                         "independent")


class RecordTests(Base):
    def setUp(self):
        super().setUp()
        data = test_intake.fake_feedback()
        data["items"][0]["observation"] = "假資料的欄名可能混淆，尚未核實；宣稱數字為 1000 與 911645。"
        (self.order,) = self.orders(self.feedback_receipt(data), claim_fields=FIELDS, declared_by=DECLARER)
        self.oid = self.order["order_id"]

    def submit(self, who=None, orig=None, rows=None, conclusion="verified", reason="verified_all_match",
               missing=(), notes=None):
        return submission(self.oid, "S1", who or verifier(), orig if orig is not False else None,
                          rows if rows is not None else good_rows(), conclusion, reason, missing, notes)

    def test_independent_verifier_with_original_can_verify_and_tool_computes_sha(self):
        path = self.file()
        record = self.record(self.submit(orig=original(path)))
        self.assertEqual(record["conclusion"], "verified")
        self.assertEqual(record["original"]["file_sha256"], hashlib.sha256(path.read_bytes()).hexdigest())
        self.assertEqual(record["original"]["file_bytes"], len(path.read_bytes()))
        self.assertEqual(record["original"]["evidence_level"], "publisher_original")
        self.assertEqual(record["period_alignment"], "same_period")
        self.assertEqual(record["independence"]["class"], "independent")
        self.assertNotIn(str(path), json.dumps(record))  # 本機路徑不入紀錄
        self.assertEqual(verification.order_status(self.order, self.chain(self.oid))["overall"], "verified")

    def test_self_verification_is_refused_and_leaves_no_record(self):
        path = self.file()
        run_id = self.order["producer"]["run_id"]
        attempts = [
            verifier(relationship="same_session"), verifier(relationship="author_identity"),
            verifier(handle=run_id), verifier(session_id=run_id),
            verifier(handle="  " + run_id.upper() + " "),
        ]
        for who in attempts:
            self.assertTrue(self.refused(self.submit(who=who, orig=original(path))).startswith(
                "verifier_not_independent_"))
        self.assertEqual(self.chain(self.oid), [])

    def test_same_platform_other_session_cannot_verify_but_can_flag(self):
        path = self.file()
        weak = verifier("other-chatgpt-chat", "agent", "ChatGPT", "chat-2", "same_platform_other_session")
        self.assertEqual(self.refused(self.submit(who=weak, orig=original(path))), "conclusion_exceeds_evidence_verified")
        ok = self.record(self.submit(who=weak, orig=original(path), conclusion="unverified",
                                     reason="verifier_not_independent_enough", missing=["獨立驗證者"]))
        self.assertEqual(ok["independence"]["class"], "weak_same_platform")
        self.assertIn("verifier_not_independent_enough", ok["blockers"])
        flagged = self.record(self.submit(who=weak, orig=original(path), rows=[number_row("1000", "900")],
                                          conclusion="contradicted", reason="contradicted_same_period"))
        self.assertEqual(flagged["conclusion"], "contradicted")

    def test_platform_urls_hosts_and_unrecognized_names_cannot_claim_independence(self):
        producer = {"platform": "claude.ai", "run_id": "r", "export_or_checkpoint_id": "e"}
        for name in ("Claude (web)", "https://claude.com/new", "claude.ai/chat/abc", "www.claude.ai"):
            self.assertEqual(verification.classify_independence(verifier("a", "agent", name), producer)[0],
                             "weak_same_platform", name)
        chat = {"platform": "ChatGPT", "run_id": "r", "export_or_checkpoint_id": "e"}
        for name in ("https://chat.openai.com/c/session", "https://chatgpt.com/", "gpt via chatgpt.com"):
            self.assertEqual(verification.classify_independence(verifier("a", "agent", name), chat)[0],
                             "weak_same_platform", name)
        self.assertEqual(verification.platform_key("Claude Code"), "claude-code")
        codex_cli = {**producer, "platform": "codex-cli"}
        self.assertEqual(verification.classify_independence(verifier("a", "agent", "Codex"), codex_cli)[0],
                         "weak_same_platform")
        mystery = verification.classify_independence(verifier("a", "agent", "mystery-bot"), chat)
        self.assertEqual(mystery, ("weak_same_platform", "platform_unrecognized"))
        self.assertEqual(verification.classify_independence(verifier("human", "human", "none"), chat)[0], "independent")

    def test_agent_on_unknown_producer_platform_is_weak(self):
        who, producer = verifier("agent-x", "agent", "codex"), {"platform": None, "run_id": "r", "export_or_checkpoint_id": "e"}
        self.assertEqual(verification.classify_independence(who, producer)[0], "weak_same_platform")
        self.assertEqual(verification.classify_independence(verifier(), producer)[0], "independent")

    def test_mismatch_same_period_is_contradicted_with_numeric_diff(self):
        path = self.file()
        record = self.record(self.submit(orig=original(path), rows=[number_row("1000", "1,900"), number_row("911645")],
                                         conclusion="contradicted", reason="contradicted_same_period"))
        self.assertEqual(record["comparisons"][0]["match"], False)
        self.assertIn("差 900", record["comparisons"][0]["diff"])
        self.assertEqual(self.refused(self.submit(orig=original(path), rows=[number_row("1000", "1,900"), number_row("911645")])),
                         "conclusion_exceeds_evidence_verified")

    def test_newer_original_is_difference_not_contradiction(self):
        path = self.file()
        newer = original(path, as_of="2026-12")
        self.assertEqual(self.refused(self.submit(orig=newer, rows=[number_row("1000", "1200"), number_row("911645")],
                                                  conclusion="contradicted", reason="contradicted_same_period")),
                         "conclusion_exceeds_evidence_contradicted")
        record = self.record(self.submit(orig=newer, rows=[number_row("1000", "1200"), number_row("911645")], conclusion="unverified",
                                         reason="original_newer_than_claim", missing=["同期原件（2026-11）"]))
        self.assertEqual(record["period_alignment"], "original_newer")
        self.assertEqual(record["claimed_as_of"], "2026-11")
        self.assertEqual(record["original"]["as_of"], "2026-12")
        self.assertFalse(record["comparisons"][0]["match"])  # 新舊數字差異仍留存

    def test_unknown_or_missing_period_blocks_verified(self):
        path = self.file()
        self.assertEqual(self.refused(self.submit(orig=original(path, as_of=None))), "conclusion_exceeds_evidence_verified")
        self.assertEqual(self.refused(self.submit(orig=original(path, as_of="unknown"))), "input_original")

    def test_irrelevant_comparison_rows_are_refused_for_every_conclusion(self):
        path = self.file()
        bad = [{"field": "irrelevant", "kind": "text", "claimed": "xx", "original": "xx"}]
        self.assertEqual(self.refused(self.submit(orig=original(path), rows=bad)), "comparison_not_bound_to_claim")
        bad2 = [{"field": "irrelevant", "kind": "text", "claimed": "xx", "original": "yy"}]
        self.assertEqual(self.refused(self.submit(orig=original(path), rows=bad2, conclusion="contradicted",
                                                  reason="contradicted_same_period")), "comparison_not_bound_to_claim")
        short = [number_row("1", "1")]  # 太短的宣稱值不算綁定
        self.assertEqual(self.refused(self.submit(orig=original(path), rows=short)), "comparison_not_bound_to_claim")
        parts = [{"field": "兩值", "kind": "set", "claimed": "100|無此值", "original": "100|無此值"}]
        self.assertEqual(self.refused(self.submit(orig=original(path), rows=parts)), "comparison_not_bound_to_claim")
        self.assertEqual(self.chain(self.oid), [])

    def test_source_metadata_and_number_fragments_cannot_bind(self):
        path = self.file()
        for row in ({"field": "網址", "kind": "text", "claimed": "https", "original": "https"},
                    {"field": "片段", "kind": "number", "claimed": "91", "original": "91"},
                    {"field": "片段", "kind": "number", "claimed": "9116", "original": "9116"},
                    {"field": "日期", "kind": "text", "claimed": "2026-11", "original": "2026-11"},
                    {"field": "來源", "kind": "text", "claimed": "假發行者", "original": "假發行者"}):
            self.assertEqual(self.refused(self.submit(orig=original(path), rows=[row])),
                             "comparison_not_bound_to_claim", row["field"])
        self.assertEqual(self.chain(self.oid), [])

    def test_verified_requires_every_significant_number_covered(self):
        path = self.file()
        partial = [number_row("1000", "1000")]  # 漏掉 911645
        self.assertEqual(self.refused(self.submit(orig=original(path), rows=partial)),
                         "conclusion_exceeds_evidence_verified")
        record = self.record(self.submit(orig=original(path), rows=partial, conclusion="unverified",
                                         reason="claim_values_not_covered", missing=["911645 尚未核對"]))
        self.assertIn("claim_values_not_covered", record["blockers"])
        self.assertEqual(self.record(self.submit(orig=original(path), rows=list(reversed(good_rows()))))["conclusion"],
                         "verified")

    def test_incoming_original_or_package_projection_cannot_be_its_own_official_original(self):
        path = self.repo / ".tmp/feedback-intake" / self.order["source"]["receipt_id"] / "original.bin"
        record = self.record(self.submit(orig=original(path), conclusion="unverified", reason="verifier_judgment",
                                         missing=["非來件本身的原件"]))
        self.assertEqual(record["original"]["file_sha256"], self.order["source"]["original_sha256"])
        self.assertEqual(record["original"]["evidence_level"], "none")
        self.assertIn("self_referential_original", record["blockers"])
        self.assertEqual(self.refused(self.submit(orig=original(path))), "conclusion_exceeds_evidence_verified")

    def test_one_broken_pending_file_does_not_lock_other_orders(self):
        data = test_intake.fake_feedback()
        data["export_id"] = "fake-export-other"
        data["items"][0].update(id="fake-item-other", observation="宣稱數字為 1000 與 911645。")
        (other,) = self.orders(self.feedback_receipt(data), claim_fields=FIELDS, declared_by=DECLARER)
        store = self.repo / ".tmp/feedback-verification"
        (store / "heads" / (self.oid + ".pending")).write_bytes(b"{half written")
        path = self.file()
        sub = submission(other["order_id"], "S1", verifier(), original(path), good_rows(), "verified", "verified_all_match")
        self.assertEqual(self.record(sub)["conclusion"], "verified")  # 另一張工單照常寫入
        with self.assertRaises(ValueError):
            verification.private_chain(store, self.oid)  # 壞的那張 fail closed
        (store / "heads" / (self.oid + ".pending")).unlink()
        with verification.locked_store(self.repo):
            pass
        self.assertEqual(verification.private_chain(store, self.oid), [])

    def test_free_text_claim_without_declared_fields_needs_manual_check(self):
        data = test_intake.fake_feedback()
        data["export_id"] = "fake-export-q"
        data["items"][0].update(id="fake-item-q", observation="毛利率 45.3%，目標價 1500-1800 元，營收年減三成（2026-06-30）。")
        (order,) = self.orders(self.feedback_receipt(data))  # 沒宣告欄位
        self.assertTrue(order["assertions"][0]["manual_check_required"])
        self.assertEqual(order["assertions"][0]["claim_excerpt"], data["items"][0]["observation"])
        path = self.file()
        bait = [{"field": "毛利率", "kind": "number", "claimed": "45.3", "original": "45.3"}]
        sub = submission(order["order_id"], "S1", verifier(), original(path), bait, "verified", "verified_all_match")
        self.assertEqual(self.refused(sub), "comparison_not_bound_to_claim")  # 沒宣告就不收列
        sub["comparisons"] = []
        self.assertEqual(self.refused(sub), "conclusion_exceeds_evidence_verified")
        sub.update(conclusion="contradicted", reason="contradicted_same_period")
        self.assertEqual(self.refused(sub), "conclusion_exceeds_evidence_contradicted")
        sub.update(conclusion="unverified", reason="manual_check_required", missing=["人工逐句核對原文片段"])
        record = self.record(sub)
        self.assertIn("manual_check_required", record["blockers"])
        status = verification.order_status(order, self.chain(order["order_id"]))
        self.assertEqual(status["overall"], "unverified")

    def test_declared_fields_are_exact_not_guessed(self):
        data = test_intake.fake_feedback()
        data["export_id"] = "fake-export-exact"
        data["items"][0].update(id="fake-item-exact", observation="目標價 1500-1800 元；營收 100 億。")
        (order,) = self.orders(self.feedback_receipt(data), claim_fields={"目標價": "1500-1800", "營收": "100"}, declared_by=DECLARER)
        path = self.file()

        def row(field, claimed, kind="text"):
            return {"field": field, "kind": kind, "claimed": claimed, "original": claimed}

        def verdict(rows):
            sub = submission(order["order_id"], "S1", verifier(), original(path), rows, "verified", "verified_all_match")
            try:
                return self.record(sub)["conclusion"]
            except verification.Refused as error:
                return str(error)

        self.assertEqual(verdict([row("目標價", "0", "number")]), "comparison_not_bound_to_claim")  # 片段
        self.assertEqual(verdict([row("營收", "0", "number")]), "comparison_not_bound_to_claim")
        self.assertEqual(verdict([row("目標價", "1500")]), "comparison_not_bound_to_claim")  # 不是宣告的值
        self.assertEqual(verdict([row("未宣告", "100", "number")]), "comparison_not_bound_to_claim")
        self.assertEqual(verdict([row("目標價", "1500-1800")]), "conclusion_exceeds_evidence_verified")  # 漏營收
        self.assertEqual(verdict([row("目標價", "1500-1800"), row("營收", "100", "number")]), "verified")

    def test_claim_field_declaration_is_validated_and_immutable(self):
        receipt = self.feedback_receipt({**test_intake.fake_feedback(), "export_id": "fake-export-decl"})
        for bad in (["無等號"], ["=值"], ["名稱="], ["a=1", "a=2"], ["token=" + "abcd1234efgh"]):
            with self.assertRaises(verification.Refused) as caught:
                verification.parse_claim_fields(bad)
            self.assertEqual(str(caught.exception), "claim_field_format")
        self.assertEqual(verification.parse_claim_fields(["金額= 1000 ", "筆數=1"]), {"金額": "1000", "筆數": "1"})
        (order,) = self.orders(receipt, claim_fields={"用語": "欄名"}, declared_by=DECLARER)
        self.assertEqual(order["assertions"][0]["claim_fields"], {"用語": "欄名"})
        self.assertEqual(order["claim_fields_declared_by"], DECLARER)
        self.assertFalse(order["assertions"][0]["manual_check_required"])
        for kwargs in ({"claim_fields": {"用語": "假資料"}, "declared_by": DECLARER},  # 欄位偷換
                       {"claim_fields": {"用語": "欄名"}, "declared_by": "someone-else"}):  # 宣告者偷換
            with self.assertRaises(verification.Refused) as caught:
                self.orders(receipt, **kwargs)
            self.assertEqual(str(caught.exception), "order_exists_with_different_content")
        checkpoint = self.checkpoint_receipt()
        with self.assertRaises(verification.Refused) as caught:
            self.orders(checkpoint, finding="RS24-A-01", claim_fields={"x": "1"}, declared_by=DECLARER)
        self.assertEqual(str(caught.exception), "claim_fields_not_allowed_here")

    def test_declared_values_must_come_verbatim_from_the_incoming_text(self):
        def attempt(export_id, observation, fields, declared_by=DECLARER, sources=True):
            data = test_intake.fake_feedback()
            data["export_id"] = export_id
            data["items"][0].update(id=export_id + "-item", observation=observation)
            if not sources:
                data["items"][0]["sources"] = []
            receipt = self.feedback_receipt(data)
            try:
                return self.orders(receipt, claim_fields=fields, declared_by=declared_by)[0]
            except verification.Refused as error:
                return str(error)

        self.assertEqual(attempt("decl-a", "營收 100 億。", {"營收": "999"}), "claim_field_not_in_text")  # 手打的數字
        self.assertEqual(attempt("decl-b", "營收 1000 億。", {"營收": "100"}), "claim_field_not_in_text")  # 100 撞 1000
        self.assertEqual(attempt("decl-c", "營收 101 億。", {"營收": "101"}, declared_by=None), "declared_by_required")
        self.assertEqual(attempt("decl-d", "營收 102 億。", None, declared_by=DECLARER), "declared_by_without_claim_fields")
        self.assertEqual(attempt("decl-e", "營收 103 億。", {"營收": "103"}, sources=False), "claim_fields_need_a_source")
        self.assertEqual(attempt("decl-h", "營收 100.5 億。", {"營收": "100"}), "claim_field_not_in_text")  # 小數截斷
        self.assertEqual(attempt("decl-i", "金額 1,000,000 元。", {"金額": "1,000"}), "claim_field_not_in_text")  # 千分位截斷
        self.assertEqual(attempt("decl-j", "成長 -12%。", {"成長": "12"}), "claim_field_not_in_text")  # 丟掉負號
        self.assertEqual(attempt("decl-k", "營收 100.。", {"營收": "100"})["claim_fields_declared_by"], DECLARER)  # 句點結尾仍可
        self.assertEqual(attempt("decl-l", "成長 -13%。", {"成長": "-13"})["claim_fields_declared_by"], DECLARER)
        self.assertEqual(attempt("decl-m", "營收 104 億。", {"營收": "104"}, declared_by="Locked-Ledger"), "declared_by_format")
        ok = attempt("decl-f", "營收 100 億，另有 1000 億。", {"營收": "100", "另有": "1000"})
        self.assertEqual(ok["assertions"][0]["claim_fields"], {"營收": "100", "另有": "1000"})
        self.assertEqual(attempt("decl-g", "全形１００億與 1,000。", {"金額": "100", "另": "1,000"})["claim_fields_declared_by"], DECLARER)

    def test_the_person_who_declared_the_fields_cannot_verify_them(self):
        path = self.file()
        for handle in (DECLARER, "  " + DECLARER.upper()):
            sub = submission(self.oid, "S1", verifier(handle), original(path), good_rows(), "verified", "verified_all_match")
            self.assertEqual(self.refused(sub), "verifier_declared_the_claim_fields")
        self.assertEqual(self.chain(self.oid), [])
        sub = submission(self.oid, "S1", verifier("someone-else"), original(path), good_rows(), "verified", "verified_all_match")
        self.assertEqual(self.record(sub)["conclusion"], "verified")

    def test_write_interrupted_before_anchor_is_recovered_not_lost(self):
        path = self.file()
        first = self.submit(orig=original(path), conclusion="unverified", reason="verifier_judgment", missing=["第二來源"])
        with patch.object(verification, "write_head", side_effect=OSError("disk")):
            with self.assertRaises(OSError):
                verification.append_record(self.repo, first)
        store = self.repo / ".tmp/feedback-verification"
        self.assertTrue((store / "heads" / (self.oid + ".pending")).exists())
        with self.assertRaises(ValueError):  # 第一筆：有紀錄、無錨點，讀取 fail closed
            verification.private_chain(store, self.oid)
        again, appended = verification.append_record(self.repo, first)  # 進鎖先補完，重送不重複
        self.assertFalse(appended)
        self.assertEqual(len(self.chain(self.oid)), 1)
        self.assertFalse((store / "heads" / (self.oid + ".pending")).exists())
        # 第二筆在錨點步驟中斷後，把未錨定的尾筆刪掉也無法讓前面的結論復活：下次進鎖會依意圖檔補回。
        second = self.submit(who=verifier("second-human"), orig=original(path), rows=[number_row("1000", "7")],
                             conclusion="contradicted", reason="contradicted_same_period")
        with patch.object(verification, "write_head", side_effect=OSError("disk")):
            with self.assertRaises(OSError):
                verification.append_record(self.repo, second)
        orphan = sorted((store / "records" / self.oid).glob("0002-*.json"))[0]
        orphan.unlink()
        found = verification.lookup(self.repo, claim="fake-claim")
        self.assertEqual(found["matches"][0]["counts"]["unverified"] + found["matches"][0]["counts"]["contradicted"], 1)
        self.assertEqual(len(self.chain(self.oid)), 2)
        self.assertEqual(self.chain(self.oid)[-1]["conclusion"], "contradicted")

    def test_write_interrupted_before_record_file_is_recovered_from_intent(self):
        path = self.file()
        real = verification.intake.private_write

        def flaky(target, raw):
            if Path(target).name.startswith("0001-"):
                raise OSError("disk")
            return real(target, raw)

        data = self.submit(orig=original(path), conclusion="unverified", reason="verifier_judgment", missing=["x"])
        with patch.object(verification.intake, "private_write", side_effect=flaky):
            with self.assertRaises(OSError):
                verification.append_record(self.repo, data)
        self.assertEqual(verification.lookup(self.repo, claim="fake-claim")["matches"][0]["counts"]["unverified"], 1)
        self.assertEqual(len(self.chain(self.oid)), 1)

    def test_verified_cannot_carry_unresolved_missing_evidence(self):
        path = self.file()
        self.assertEqual(self.refused(self.submit(orig=original(path), missing=["尚未核查真正主張"])),
                         "conclusion_exceeds_evidence_verified")

    def test_verified_needs_notes_when_producer_declared_contradictions(self):
        data = test_intake.fake_feedback()
        data["export_id"] = "fake-export-2"
        item = data["items"][0]
        item.update(id="fake-item-2", contradictions=["來源 A 與來源 B 數字不同"],
                    observation="宣稱數字 1000，假資料。")
        (order,) = self.orders(self.feedback_receipt(data), claim_fields={"金額": "1000"}, declared_by=DECLARER)
        path = self.file()
        sub = submission(order["order_id"], "S1", verifier(), original(path), [number_row("1000", "1000")], "verified",
                         "verified_all_match")
        self.assertEqual(self.refused(sub), "verified_needs_notes_on_declared_contradictions")
        sub["notes"] = "已逐項處置：來源 B 為修訂版，與宣稱同期者為來源 A。"
        self.assertEqual(self.record(sub)["conclusion"], "verified")

    def test_unavailable_original_stays_unverified_with_missing_list(self):
        self.assertEqual(self.refused(self.submit(orig=False)), "conclusion_exceeds_evidence_verified")
        self.assertEqual(self.refused(self.submit(orig=False, rows=[], conclusion="unverified",
                                                  reason="original_not_obtained")), "unverified_requires_missing")
        record = self.record(self.submit(orig=False, rows=[], conclusion="unverified", reason="original_not_obtained",
                                         missing=["發行者原件", "取得時間"]))
        self.assertEqual(record["blockers"], ["original_not_obtained"])
        self.assertEqual(record["original"]["evidence_level"], "none")
        status = verification.order_status(self.order, self.chain(self.oid))
        self.assertEqual(status["overall"], "unverified")
        self.assertEqual(status["assertions"]["S1"]["latest_missing"], ["發行者原件", "取得時間"])

    def test_original_file_missing_or_symlink_refused(self):
        self.assertEqual(self.refused(self.submit(orig=original(self.files / "nope"))), "original_file_unreadable")
        target = self.file("real.bin")
        link = self.files / "link.bin"
        link.symlink_to(target)
        self.assertEqual(self.refused(self.submit(orig=original(link))), "original_file_unreadable")
        self.assertEqual(self.refused(self.submit(orig=original(self.files))), "original_file_not_regular")

    def test_attestation_must_be_complete_for_publisher_original(self):
        path = self.file()
        for field in ("publisher", "url", "locator", "retrieved_at"):
            self.assertEqual(self.refused(self.submit(orig=original(path, **{field: None}))),
                             "conclusion_exceeds_evidence_verified", field)
        self.assertEqual(self.refused(self.submit(orig=original(path, retrieved_at="2999-01-01T00:00:00+08:00"))),
                         "conclusion_exceeds_evidence_verified")
        self.assertEqual(self.refused(self.submit(orig=original(path, url="http://127.0.0.1/x"))), "input_original")
        self.assertEqual(self.refused(self.submit(orig=original(path, retrieved_at="2026-11-19"))), "input_original")

    def test_class_cannot_be_upgraded_by_declaration(self):
        path = self.file()
        self.assertEqual(self.refused(self.submit(orig=original(path, "release_payload"))),
                         "conclusion_exceeds_evidence_verified")
        fake_custody = self.refused(self.submit(orig=original(path, "custody_snapshot")))
        self.assertEqual(fake_custody, "conclusion_exceeds_evidence_verified")  # SHA 不在保管登錄

    def test_rs24_custody_snapshot_caps_at_unverified_even_if_declared_official(self):
        sha = hashlib.sha256(S08.read_bytes()).hexdigest()
        self.assertEqual(verification.custody_registry(self.repo)[sha], "S08")
        rows = [number_row("911645", "911645")]
        orig = original(S08, "publisher_original", as_of="2026-11")
        self.assertEqual(self.refused(self.submit(orig=orig, rows=rows)), "conclusion_exceeds_evidence_verified")
        record = self.record(self.submit(orig=orig, rows=rows, conclusion="unverified",
                                         reason="custody_snapshot_matches_only", missing=["官方原表 bytes"]))
        self.assertEqual(record["original"]["evidence_level"], "custody_snapshot")
        self.assertEqual(record["original"]["custody_id"], "S08")
        self.assertIn("custody_snapshot_matches_only", record["blockers"])
        # 快照層同期不符可留 contradicted；數字不符就是快照與宣稱不符。
        off = self.record(self.submit(orig=orig, rows=[number_row("911645", "911646")], conclusion="contradicted",
                                      reason="contradicted_same_period"))
        self.assertEqual(off["original"]["evidence_level"], "custody_snapshot")
        self.assertIn("差 1", off["comparisons"][0]["diff"])

    def test_rs17_rehearsal_original_hashes_to_receipt_value_but_is_not_registered(self):
        record = self.record(self.submit(orig=original(RS17_ORIGINAL), conclusion="unverified",
                                         reason="original_not_obtained", missing=["非保管來源"]))
        self.assertEqual(record["original"]["file_sha256"], RS17_SHA)
        self.assertEqual(record["original"]["evidence_level"], "publisher_original")  # 驗證者聲明，仍須完整聲明
        # 來件自報的來源指紋與原件實際 SHA 不同：留下差異。
        data = test_intake.fake_feedback()
        data["export_id"] = "fake-export-sha"
        data["items"][0].update(id="fake-item-sha", observation="來源指紋為 " + "f" * 64 + "。")
        data["items"][0]["sources"][0]["source_sha256"] = "f" * 64
        (order,) = self.orders(self.feedback_receipt(data), claim_fields={"source_sha256": "f" * 64}, declared_by=DECLARER)
        sha_row = {"field": "source_sha256", "kind": "sha256", "claimed": "f" * 64, "original": RS17_SHA}
        sub = submission(order["order_id"], "S1", verifier(), original(RS17_ORIGINAL), [sha_row], "contradicted",
                         "contradicted_same_period")
        mismatch = self.record(sub)
        self.assertEqual(mismatch["comparisons"][0]["diff"], "指紋不同")
        sub["comparisons"] = [dict(sha_row, claimed="e" * 64)]  # 不是宣告的指紋就不綁定
        self.assertEqual(self.refused(sub), "comparison_not_bound_to_claim")

    def test_conclusion_reason_consistency_and_schema_strictness(self):
        path = self.file()
        self.assertEqual(self.refused(self.submit(orig=original(path), reason="verifier_judgment")),
                         "reason_conclusion_mismatch")
        self.assertEqual(self.refused(self.submit(orig=original(path), conclusion="unverified",
                                                  reason="verified_all_match", missing=["x"])),
                         "reason_conclusion_mismatch")
        bad = self.submit(orig=original(path))
        bad["extra"] = 1
        self.assertEqual(self.refused(bad), "input_fields")
        bad = self.submit(orig=original(path))
        bad["comparisons"] = [{"field": "x", "kind": "magic", "claimed": "a", "original": "a"}]
        self.assertEqual(self.refused(bad), "input_comparisons")
        bad = self.submit(orig=original(path))
        bad["assertion_id"] = "NOPE"
        self.assertEqual(self.refused(bad), "assertion_not_found")
        bad = self.submit(orig=original(path))
        bad["order_id"] = "wo-" + "0" * 32
        self.assertEqual(self.refused(bad), "order_not_found")

    def test_sensitive_text_never_reaches_the_store(self):
        path = self.file()
        for notes in ("token=" + "abcd1234efgh", "聯絡 someone" + "@example.com"):
            self.assertEqual(self.refused(self.submit(orig=original(path), notes=notes)), "input_sensitive_pattern")
        self.assertEqual(self.chain(self.oid), [])

    def test_records_append_only_chain_detects_tamper_gap_and_dedupes(self):
        path = self.file()
        first = self.record(self.submit(orig=original(path), conclusion="unverified",
                                        reason="verifier_judgment", missing=["第二來源"]))
        again, appended = verification.append_record(self.repo, self.submit(
            orig=original(path), conclusion="unverified", reason="verifier_judgment", missing=["第二來源"]))
        self.assertFalse(appended)
        self.assertEqual(again["record_id"], first["record_id"])
        second = self.record(self.submit(orig=original(path)))
        self.assertEqual((first["seq"], second["seq"], second["prev_record_sha256"]),
                         (1, 2, first["record_sha256"]))
        directory = self.repo / ".tmp/feedback-verification/records" / self.oid
        files = sorted(directory.glob("*.json"))
        self.assertEqual(len(files), 2)
        for f in files:
            self.assertEqual(f.stat().st_mode & 0o777, 0o600)
        original_bytes = files[0].read_bytes()
        files[0].write_bytes(original_bytes.replace(b"unverified", b"verified  ", 1))
        with self.assertRaises(ValueError):
            self.chain(self.oid)
        files[0].write_bytes(original_bytes)
        files[0].rename(directory / "9999-gone.json")
        with self.assertRaises(ValueError):
            self.chain(self.oid)

    def test_deleting_chain_tail_or_whole_chain_or_anchor_is_detected(self):
        path = self.file()
        self.record(self.submit(orig=original(path), conclusion="unverified", reason="verifier_judgment",
                                missing=["第二來源"]))
        self.record(self.submit(who=verifier("second-human"), orig=original(path), rows=[number_row("1000", "7")],
                                conclusion="contradicted", reason="contradicted_same_period"))
        store = self.repo / ".tmp/feedback-verification"
        directory, head = store / "records" / self.oid, store / "heads" / (self.oid + ".json")
        last = sorted(directory.glob("*.json"))[-1]
        saved, saved_head = last.read_bytes(), head.read_bytes()
        last.unlink()  # 刪掉尾筆（矛盾紀錄），讓前面的 unverified 恢復有效
        with self.assertRaises(ValueError):
            self.chain(self.oid)
        with self.assertRaises(ValueError):
            verification.lookup(self.repo, claim="fake-claim")
        last.write_bytes(saved)
        shutil.rmtree(directory)
        with self.assertRaises(ValueError):
            self.chain(self.oid)
        directory.mkdir(mode=0o700)
        last.write_bytes(saved)
        head.unlink()
        with self.assertRaises(ValueError):
            self.chain(self.oid)
        head.write_bytes(saved_head)
        with self.assertRaises(ValueError):  # 只剩尾筆：seq 不連續
            self.chain(self.oid)

    def test_conflicting_independent_records_become_disputed_not_overwritten(self):
        path = self.file()
        self.record(self.submit(orig=original(path)))
        self.record(self.submit(who=verifier("second-human"), orig=original(path), rows=[number_row("1000", "7")],
                                conclusion="contradicted", reason="contradicted_same_period"))
        status = verification.order_status(self.order, self.chain(self.oid))
        self.assertEqual(status["assertions"]["S1"]["status"], "disputed")
        self.assertEqual(status["overall"], "disputed")
        self.assertEqual(len(self.chain(self.oid)), 2)

    def test_verification_does_not_touch_intake_receipt_or_pr_flags(self):
        store = self.repo / ".tmp/feedback-intake"
        before = {str(p): p.read_bytes() for p in store.rglob("*") if p.is_file()}
        self.record(self.submit(orig=original(self.file())))
        after = {str(p): p.read_bytes() for p in store.rglob("*") if p.is_file()}
        self.assertEqual(before, after)
        receipt = json.loads(next(store.glob("r-*/receipt.json")).read_bytes())
        self.assertFalse(receipt["pr_eligible"])
        self.assertEqual(receipt["verification"], "unverified")


class LookupAndExportTests(Base):
    def test_same_claim_across_receipts_is_found_and_records_do_not_leak_between_orders(self):
        first = self.checkpoint_receipt()
        replay = self.receive(REAL_CHECKPOINT, received_at="2026-11-19T06:00:00+08:00")
        self.assertEqual(replay["disposition"], "duplicate")
        a = self.orders(first, finding="RS24-A-01")[0]
        b = self.orders(replay, finding="RS24-A-01")[0]
        self.assertNotEqual(a["order_id"], b["order_id"])
        verification.autocheck(self.repo, a["order_id"])
        found = verification.lookup(self.repo, claim="RS24-A-01")
        self.assertEqual({m["order_id"] for m in found["matches"]}, {a["order_id"], b["order_id"]})
        self.assertEqual(list(found["same_content_groups"].values()), [sorted([a["order_id"], b["order_id"]])])
        self.assertEqual(len(found["same_content_groups"]), 1)
        by_id = {m["order_id"]: m for m in found["matches"]}
        self.assertEqual(by_id[a["order_id"]]["counts"]["verified"], 3)
        self.assertEqual(by_id[b["order_id"]]["counts"]["verified"], 0)  # 不自動互相核實
        by_fp = verification.lookup(self.repo, fingerprint=a["subject"]["content_fingerprint"])
        self.assertEqual(len(by_fp["matches"]), 2)
        self.assertEqual(verification.lookup(self.repo, claim="NOPE")["matches"], [])

    def test_cross_intake_same_claim_id_across_feedback_and_checkpoint(self):
        self.orders(self.checkpoint_receipt(), finding="RS24-A-01")
        data = test_intake.fake_feedback()
        data["items"][0]["claim_or_lesson_id"] = "RS24-A-01"
        self.orders(self.feedback_receipt(data))
        found = verification.lookup(self.repo, claim="RS24-A-01")
        self.assertEqual({m["candidate_id"].split("#")[0] for m in found["matches"]},
                         {CHECKPOINT_ID, "fake-item"})

    def test_export_only_committed_checkpoint_and_is_append_only(self):
        order = self.orders(self.checkpoint_receipt(), finding="RS24-A-02")[0]
        verification.autocheck(self.repo, order["order_id"])
        first = verification.export_order(self.repo, order["order_id"])
        self.assertEqual(first["records"], 3)
        directory = self.repo / first["directory"]
        _, chain, status = verification.verify_export(directory)
        self.assertEqual(len(chain), 3)
        self.assertEqual(status["counts"]["verified"], 3)
        self.assertEqual(verification.export_order(self.repo, order["order_id"])["new_files"], [])  # 冪等
        # 再追加一筆後匯出，只新增檔案、不改舊檔
        self.record(submission(order["order_id"], "X-OFFICIAL", verifier("human-v"), None, [], "unverified",
                               "original_not_obtained", ["官方原件"]))
        again = verification.export_order(self.repo, order["order_id"])
        self.assertEqual(len(again["new_files"]), 2)  # 新紀錄一筆＋前進的錨點
        self.assertIn("head.json", again["new_files"])
        # 已匯出檔被改動：拒絕覆寫。
        target = next((directory / "records").glob("0001-*.json"))
        target.write_bytes(target.read_bytes() + b" ")
        with self.assertRaises(verification.Refused):
            verification.export_order(self.repo, order["order_id"])
        with self.assertRaises(ValueError):
            verification.verify_export(directory)

    def test_exported_chain_tail_deletion_and_anchor_rollback_are_detected(self):
        order = self.orders(self.checkpoint_receipt(), finding="RS24-A-01")[0]
        verification.autocheck(self.repo, order["order_id"])
        directory = self.repo / verification.export_order(self.repo, order["order_id"])["directory"]
        self.assertEqual(verification.verify_export(directory)[2]["counts"]["verified"], 3)
        last = sorted((directory / "records").glob("*.json"))[-1]
        saved = last.read_bytes()
        last.unlink()
        with self.assertRaises(ValueError):
            verification.verify_export(directory)
        last.write_bytes(saved)
        head = directory / "head.json"
        saved_head = head.read_bytes()
        head.unlink()
        with self.assertRaises(ValueError):
            verification.verify_export(directory)
        head.write_bytes(intake.encoded({"order_id": order["order_id"], "records": 9, "head_sha256": "0" * 64}))
        with self.assertRaises(verification.Refused) as caught:
            verification.export_order(self.repo, order["order_id"])
        self.assertEqual(str(caught.exception), "export_rollback")
        head.write_bytes(saved_head)
        self.assertEqual(verification.verify_export(directory)[2]["counts"]["verified"], 3)

    def test_export_holds_the_store_lock_while_publishing(self):
        import fcntl
        order = self.orders(self.checkpoint_receipt(), finding="RS24-A-01")[0]
        verification.autocheck(self.repo, order["order_id"])
        lock_path = self.repo / ".tmp/feedback-verification/.lock"
        real, observed = verification.atomic_write, []

        def probing(path, raw):
            fd = os.open(lock_path, os.O_RDWR)
            try:
                with self.assertRaises(BlockingIOError):  # 其他匯出／寫入此時必須拿不到鎖
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                observed.append(path.name)
            finally:
                os.close(fd)
            return real(path, raw)

        with patch.object(verification, "atomic_write", side_effect=probing):
            result = verification.export_order(self.repo, order["order_id"])
        self.assertEqual(len(observed), len(result["new_files"]))
        self.assertIn("head.json", observed)
        self.assertEqual(verification.verify_export(self.repo / result["directory"])[2]["counts"]["verified"], 3)

    def test_feedback_item_order_never_exports(self):
        (order,) = self.orders(self.feedback_receipt())
        with self.assertRaises(verification.Refused) as caught:
            verification.export_order(self.repo, order["order_id"])
        self.assertEqual(str(caught.exception), "export_only_committed_checkpoint")

    def test_export_refused_when_handoff_missing_or_changed(self):
        order = self.orders(self.checkpoint_receipt(), finding="RS24-A-01")[0]
        handoff = self.repo / AREA / "handoffs" / CHECKPOINT_ID / "checkpoint.json"
        handoff.write_bytes(handoff.read_bytes() + b" ")
        with self.assertRaises(verification.Refused) as caught:
            verification.export_order(self.repo, order["order_id"])
        self.assertEqual(str(caught.exception), "export_source_not_committed_or_changed")

    def test_lookup_reads_committed_exports_without_private_store(self):
        order = self.orders(self.checkpoint_receipt(), finding="RS24-A-03")[0]
        verification.autocheck(self.repo, order["order_id"])
        verification.export_order(self.repo, order["order_id"])
        shutil.rmtree(self.repo / ".tmp/feedback-verification")
        found = verification.lookup(self.repo, claim="RS24-A-03")
        self.assertEqual([m["where"] for m in found["matches"]], ["exported"])
        self.assertEqual(found["matches"][0]["counts"]["verified"], 3)


class CliTests(Base):
    def run_cli(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        with patch("sys.stdout", out), patch("sys.stderr", err):
            code = verification.main(["--repo", str(self.repo), *argv])
        return code, out.getvalue(), err.getvalue()

    def test_cli_flow_and_exit_codes(self):
        receipt = self.checkpoint_receipt()
        code, out, _ = self.run_cli("order", "--receipt-id", receipt["receipt_id"], "--finding", "RS24-A-01")
        self.assertEqual(code, 0)
        order_id = json.loads(out)[0]["order_id"]
        code, out, _ = self.run_cli("autocheck", order_id)
        self.assertEqual(code, 0)
        code, out, _ = self.run_cli("show", order_id)
        self.assertEqual(json.loads(out)["status"]["counts"]["verified"], 3)
        code, out, _ = self.run_cli("lookup", "--claim", "RS24-A-01")
        self.assertEqual(code, 0)
        code, _, err = self.run_cli("lookup")
        self.assertEqual(code, 2)
        code, _, err = self.run_cli("order", "--receipt-id", "r-" + "1" * 32)
        self.assertEqual((code, json.loads(err)["refused"]), (2, "receipt_not_found"))
        bad = self.file("bad.json", b"{not json")
        code, _, err = self.run_cli("record", "--input", str(bad))
        self.assertEqual(code, 1)
        self.assertNotIn("not json", err)


class CommittedDrillTests(unittest.TestCase):
    """RS-40 對 2026-11-19 本人兩平台試用真回件的演練結果（已提交匯出）。"""

    def test_committed_drill_exports_are_intact_and_honest(self):
        directories = sorted((ROOT / verification.EXPORT_DIR).glob("wo-*"))
        if not directories:
            self.skipTest("演練匯出尚未提交")
        statuses = {}
        for directory in directories:
            order, chain, status = verification.verify_export(directory)
            self.assertEqual(order["source"]["original_sha256"], hashlib.sha256(REAL_CHECKPOINT).hexdigest())
            self.assertFalse(order["pr_eligible"] or order["adoption"] or order["rules_changed"])
            for record in chain:
                self.assertFalse(record["pr_eligible"] or record["adoption"])
            self.assertEqual(status["assertions"]["X-OFFICIAL"]["status"], "unverified")  # 缺官方原件，不得捏造
            statuses[order["claim_key"]] = status
        self.assertEqual(sorted(statuses), ["RS24-A-01", "RS24-A-02", "RS24-A-03"])
        self.assertEqual(sum(s["counts"]["verified"] for s in statuses.values()), 9)
        self.assertEqual(sum(s["counts"]["unverified"] for s in statuses.values()), 3)
        self.assertEqual(sum(s["counts"]["contradicted"] + s["counts"]["pending"] + s["counts"]["disputed"]
                             for s in statuses.values()), 0)


if __name__ == "__main__":
    unittest.main()
