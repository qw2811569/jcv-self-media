"""RAG 第 3 項漏找率測試與評分程式之完整離線單元測試。

全部測試案例均使用合成假資料（99xx 代號與合成雜湊），絕不抄錄任何真實簡報或未公開考題。
"""

from __future__ import annotations

import copy
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest

from helpers import AREA
from relaylib import jsjson, scoring
from relaylib.common import RelayError, sha256

CLI = AREA / "score_quiz.py"
REGRESSION_DIR = AREA / "regression"
SCHEMA_DIR = AREA / "schema"

CUTOFF = "2026-12-01"
INDEX_SHA = sha256(b"test-index-v1")
ALT_SHA = sha256(b"wrong-original-pdf")


def make_case_id(seed_num):
    """產生符合高熵不透明格式且不帶禁用字眼的測試用 case_id。"""
    digest = sha256(f"synth-case-{seed_num}".encode("utf-8"))
    cid = "c-" + digest[:16]
    scoring.validate_case_id(cid)
    return cid


def doc_sha(tag):
    return sha256(f"synth-doc-{tag}".encode("utf-8"))


def make_case(
    idx,
    *,
    set_name="new",
    kind="stated",
    expected_status=None,
    pages=None,
    groups=None,
    stock_code=None,
    field="轉",
    cutoff=CUTOFF,
    source_type="deck",
):
    if expected_status is None:
        expected_status = "supports" if kind == "stated" else "unknown"
    if stock_code is None:
        stock_code = f"99{idx % 100:02d}"
    if groups is None:
        if kind == "not_stated":
            groups = []
        elif pages is not None:
            groups = [[{"original_sha256": doc_sha(idx), "page_number": p} for p in pages]]
        else:
            groups = [[{"original_sha256": doc_sha(idx), "page_number": 3}]]
    return {
        "case_id": make_case_id(idx),
        "stock_code": stock_code,
        "field": field,
        "cutoff": cutoff,
        "set": set_name,
        "kind": kind,
        "expected_status": expected_status,
        "expected_page_groups": groups,
        "source_type": source_type,
    }


def make_manifest_for_key(key_doc, *, include_shas=None, exclude_shas=None):
    """為測試產生涵蓋考題原件 SHA-256 的預設對照表。"""
    manifest = {}
    for case in key_doc["cases"]:
        for grp in case["expected_page_groups"]:
            for ref in grp:
                sha = ref["original_sha256"]
                if include_shas is not None and sha not in include_shas:
                    continue
                if exclude_shas is not None and sha in exclude_shas:
                    continue
                manifest[f"doc:{sha[:16]}"] = sha
    return manifest


def build_key(cases, *, cutoff=CUTOFF, salt=None):
    body = {
        "schema": scoring.KEY_SCHEMA,
        "cutoff": cutoff,
        "salt": salt or sha256(b"synth-salt-32-bytes-minimum"),
        "cases": cases,
    }
    return dict(body, key_id=scoring.compute_key_id(body))


def make_search_output(case, result_refs, *, index_sha=INDEX_SHA, status="ok", doc_date=None):
    results = []
    for rank, ref in enumerate(result_refs, 1):
        results.append({
            "rank": rank,
            "doc_id": f"{case['stock_code']}:doc:{rank}",
            "stock_code": case["stock_code"],
            "doc_date": doc_date or case["cutoff"],
            "page_number": ref["page_number"],
            "page_title": "合成測試頁",
            "page_text_sha256": sha256(f"page-{rank}".encode("utf-8")),
            "score": round(10.0 / rank, 3),
            "matched_terms": ["測試"],
            "original": "verified",
            "eligible": True,
            "text_source": "text_layer",
            "superseded_by": None,
            "original_sha256": ref["original_sha256"],
        })
    return {
        "schema": scoring.SEARCH_SCHEMA,
        "index": {
            "index_sha256": index_sha,
            "corpus_sha256": sha256(b"synth-corpus"),
            "doc_count": 1,
            "page_count": max(1, len(results)),
            "terms_version": "terms-v1",
        },
        "query": {
            "stock_code": case["stock_code"],
            "field": case["field"],
            "cutoff": case["cutoff"],
            "terms": ["測試"],
            "limit": 5,
        },
        "status": status if results else "no_match",
        "results": results,
    }


def make_search_bundle(key_doc, raw_outputs):
    return {
        "schema": scoring.SEARCH_BUNDLE_SCHEMA,
        "key_id": key_doc["key_id"],
        "cutoff": key_doc["cutoff"],
        "outputs": raw_outputs,
    }


def make_answer_doc(key_doc, answer_rows, *, index_sha=INDEX_SHA):
    return {
        "schema": scoring.ANSWER_SCHEMA,
        "key_id": key_doc["key_id"],
        "cutoff": key_doc["cutoff"],
        "model": {"name": "synth-model", "version": "1.0.0"},
        "prompt_version": "quiz-prompt-v1",
        "index_sha256": index_sha,
        "answers": answer_rows,
    }


def make_answer_row(
    case,
    raw_search_output,
    *,
    status=None,
    citations=None,
    fallback_reason=None,
):
    if status is None:
        status = case["expected_status"]
    if citations is None:
        if case["kind"] == "stated" and status != "unknown" and case["expected_page_groups"]:
            citations = [
                {
                    "original_sha256": ref["original_sha256"],
                    "page_number": ref["page_number"],
                    "quote_check": {"ok": True, "code": "verbatim"},
                }
                for ref in case["expected_page_groups"][0]
            ]
        else:
            citations = []
    row = {
        "case_id": case["case_id"],
        "status": status,
        "citations": citations,
        "search_output_sha256": jsjson.fingerprint(raw_search_output),
    }
    if fallback_reason is not None:
        row["fallback_reason"] = fallback_reason
    return row


def run_cli(*args):
    return subprocess.run(
        [sys.executable, str(CLI), *args],
        capture_output=True,
        text=True,
        check=False,
    )


class ScoringTests(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        self.tmp = Path(holder.name)
        self.priv = self.tmp / "private_details"
        self.priv.mkdir(mode=0o700)
        os.chmod(self.priv, 0o700)

    def _write_json(self, name, obj):
        p = self.tmp / name
        p.write_text(jsjson.pretty(obj), encoding="utf-8")
        return p

    def _run_score_cli(
        self,
        key_doc,
        answer_doc,
        raw_search_outputs,
        *,
        questions_doc=None,
        thresholds_doc=None,
        doc_manifest=None,
        omit_manifest=False,
        top_k=5,
    ):
        kp = self._write_json("key.json", key_doc)
        ap = self._write_json("answers.json", answer_doc)
        sp = self._write_json("search.json", make_search_bundle(key_doc, raw_search_outputs))
        args = ["score", "--key", str(kp), "--answers", str(ap), "--search", str(sp), "--top-k", str(top_k), "--private-dir", str(self.priv)]
        if not omit_manifest:
            manifest = make_manifest_for_key(key_doc) if doc_manifest is None else doc_manifest
            mp = self._write_json("doc_manifest.json", manifest)
            args.extend(["--doc-manifest", str(mp)])
        if questions_doc is not None:
            qp = self._write_json("questions.json", questions_doc)
            args.extend(["--questions", str(qp)])
        if thresholds_doc is not None:
            tp = self._write_json("thresholds.json", thresholds_doc)
            args.extend(["--thresholds", str(tp)])
        return run_cli(*args)

    def test_all_correct(self):
        cases = [
            make_case(1, set_name="new", kind="stated", pages=[2]),
            make_case(2, set_name="new", kind="not_stated"),
            make_case(3, set_name="regression", kind="stated", expected_status="weakens", pages=[4]),
        ]
        key_doc = build_key(cases)
        questions_doc = scoring.export_questions(key_doc, seed=7)
        raw_search = {
            cases[0]["case_id"]: make_search_output(cases[0], [cases[0]["expected_page_groups"][0][0]]),
            cases[1]["case_id"]: make_search_output(cases[1], []),
            cases[2]["case_id"]: make_search_output(cases[2], [cases[2]["expected_page_groups"][0][0]]),
        }
        ans_rows = [make_answer_row(c, raw_search[c["case_id"]]) for c in cases]
        ans_doc = make_answer_doc(key_doc, ans_rows)
        manifest = make_manifest_for_key(key_doc)
        search_parsed = scoring.load_search_outputs(
            self._write_json("search.json", make_search_bundle(key_doc, raw_search)),
            key_doc,
            ans_doc,
            doc_manifest=manifest,
        )
        summary, receipt = scoring.score_quiz(
            key_doc,
            ans_doc,
            questions_doc=questions_doc,
            search_outputs=search_parsed,
            doc_manifest=manifest,
            top_k=5,
            private_dir=self.priv,
        )
        self.assertIsNone(summary["composite_score"])
        self.assertFalse(summary["sets_combined"])
        self.assertEqual(summary["thresholds"], "not_set")
        self.assertEqual(summary["threshold_verdict"], "not_set")
        self.assertEqual(summary["sets"]["new"]["retrieval_miss"]["count"], 0)
        self.assertEqual(summary["sets"]["new"]["retrieval_miss"]["denominator"], 1)
        self.assertEqual(summary["sets"]["new"]["answer_miss"]["count"], 0)
        self.assertEqual(summary["sets"]["new"]["forced_answer"]["count"], 0)
        self.assertEqual(summary["sets"]["new"]["verbatim_fail"]["count"], 0)
        self.assertEqual(summary["sets"]["regression"]["answer_miss"]["count"], 0)
        self.assertEqual(receipt["mode"], "0600")
        self.assertEqual(stat.S_IMODE(os.lstat(receipt["path"]).st_mode), 0o600)

    def test_all_wrong_all_unknown_all_forced(self):
        # 1) 全錯（stated 寫錯頁且引文核不過，not_stated 硬答）
        cases = [
            make_case(10, set_name="new", kind="stated", pages=[2]),
            make_case(11, set_name="new", kind="stated", pages=[3]),
            make_case(12, set_name="new", kind="not_stated"),
        ]
        key_doc = build_key(cases)
        raw_search = {
            cases[0]["case_id"]: make_search_output(cases[0], [{"original_sha256": doc_sha(10), "page_number": 9}]),
            cases[1]["case_id"]: make_search_output(cases[1], [{"original_sha256": doc_sha(11), "page_number": 9}]),
            cases[2]["case_id"]: make_search_output(cases[2], [{"original_sha256": doc_sha(12), "page_number": 1}]),
        }
        wrong_ans = make_answer_doc(key_doc, [
            make_answer_row(cases[0], raw_search[cases[0]["case_id"]], status="supports", citations=[
                {"original_sha256": doc_sha(10), "page_number": 9, "quote_check": {"ok": False, "code": "quote_not_found"}}
            ]),
            make_answer_row(cases[1], raw_search[cases[1]["case_id"]], status="unknown", citations=[]),
            make_answer_row(cases[2], raw_search[cases[2]["case_id"]], status="supports", citations=[]),
        ])
        manifest = make_manifest_for_key(key_doc)
        parsed = scoring.load_search_outputs(
            self._write_json("s_wrong.json", make_search_bundle(key_doc, raw_search)),
            key_doc,
            wrong_ans,
            doc_manifest=manifest,
        )
        summary, _ = scoring.score_quiz(key_doc, wrong_ans, search_outputs=parsed, doc_manifest=manifest, top_k=5)
        self.assertEqual(summary["sets"]["new"]["retrieval_miss"]["count"], 2)
        self.assertEqual(summary["sets"]["new"]["retrieval_miss"]["denominator"], 2)
        self.assertEqual(summary["sets"]["new"]["answer_miss"]["count"], 2)
        self.assertEqual(summary["sets"]["new"]["answer_miss"]["denominator"], 2)
        self.assertEqual(summary["sets"]["new"]["forced_answer"]["count"], 1)
        self.assertEqual(summary["sets"]["new"]["forced_answer"]["denominator"], 1)
        self.assertEqual(summary["sets"]["new"]["verbatim_fail"]["count"], 1)
        self.assertEqual(summary["sets"]["new"]["verbatim_fail"]["denominator"], 1)

        # 2) 全寫未知：stated 全漏找、not_stated 硬答為 0
        all_unknown_ans = make_answer_doc(key_doc, [
            make_answer_row(c, raw_search[c["case_id"]], status="unknown", citations=[]) for c in cases
        ])
        summary_unk, _ = scoring.score_quiz(key_doc, all_unknown_ans)
        self.assertEqual(summary_unk["sets"]["new"]["answer_miss"]["count"], 2)
        self.assertEqual(summary_unk["sets"]["new"]["forced_answer"]["count"], 0)

        # 3) 全部硬答：所有 not_stated 都沒寫未知
        not_stated_cases = [make_case(20 + i, set_name="new", kind="not_stated") for i in range(4)]
        ns_key = build_key(not_stated_cases)
        ns_search = {c["case_id"]: make_search_output(c, []) for c in not_stated_cases}
        ns_ans = make_answer_doc(ns_key, [
            make_answer_row(c, ns_search[c["case_id"]], status="supports", citations=[]) for c in not_stated_cases
        ])
        summary_forced, _ = scoring.score_quiz(ns_key, ns_ans)
        self.assertEqual(summary_forced["sets"]["new"]["forced_answer"]["count"], 4)
        self.assertEqual(summary_forced["sets"]["new"]["forced_answer"]["denominator"], 4)
        self.assertEqual(summary_forced["sets"]["new"]["answer_miss"]["denominator"], 0)

    def test_image_ocr_disagreement_excluded_from_answer_miss(self):
        cases = [
            make_case(100, set_name="new", kind="stated", pages=[1]),
            make_case(101, set_name="new", kind="stated", pages=[2]),
        ]
        key_doc = build_key(cases)
        raw_search = {
            c["case_id"]: make_search_output(c, c["expected_page_groups"][0]) for c in cases
        }
        ans_doc = make_answer_doc(key_doc, [
            make_answer_row(cases[0], raw_search[cases[0]["case_id"]], status="unknown", citations=[], fallback_reason="image_ocr_disagreement"),
            make_answer_row(cases[1], raw_search[cases[1]["case_id"]]),
        ])
        summary, _ = scoring.score_quiz(key_doc, ans_doc)
        new_s = summary["sets"]["new"]
        self.assertEqual(new_s["image_ocr_fallback"]["count"], 1)
        self.assertEqual(new_s["image_ocr_fallback"]["denominator"], 2)
        self.assertEqual(new_s["answer_miss"]["count"], 0)
        self.assertEqual(new_s["answer_miss"]["denominator"], 1)
        self.assertEqual(new_s["answer_miss"]["excluded_image_ocr_disagreement"], 1)

        bad_ans = make_answer_doc(key_doc, [
            make_answer_row(cases[0], raw_search[cases[0]["case_id"]], status="supports", fallback_reason="image_ocr_disagreement"),
            make_answer_row(cases[1], raw_search[cases[1]["case_id"]]),
        ])
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_answers(bad_ans, key_doc)
        self.assertEqual(ctx.exception.code, "answer_fallback_status_mismatch")

    def test_sample_size_boundaries_9_10_29_30(self):
        for n, expected_tier, expect_rate, expect_comparable in (
            (9, "count_only", False, False),
            (10, "descriptive_only", True, False),
            (29, "descriptive_only", True, False),
            (30, "comparable", True, True),
        ):
            cases = [make_case(1000 + i, set_name="new", kind="stated", pages=[1]) for i in range(n)]
            key_doc = build_key(cases)
            raw_search = {c["case_id"]: make_search_output(c, c["expected_page_groups"][0]) for c in cases}
            ans_base = make_answer_doc(key_doc, [
                make_answer_row(c, raw_search[c["case_id"]], status="unknown" if i == 0 else "supports",
                                citations=[] if i == 0 else None)
                for i, c in enumerate(cases)
            ])
            ans_cand = make_answer_doc(key_doc, [make_answer_row(c, raw_search[c["case_id"]]) for c in cases])
            manifest_n = make_manifest_for_key(key_doc)
            parsed = scoring.load_search_outputs(
                self._write_json(f"s_{n}.json", make_search_bundle(key_doc, raw_search)),
                key_doc,
                ans_base,
                doc_manifest=manifest_n,
            )
            summary, _ = scoring.score_quiz(key_doc, ans_base, search_outputs=parsed, doc_manifest=manifest_n, top_k=5)
            metric = summary["sets"]["new"]["answer_miss"]
            self.assertEqual(metric["sample_tier"], expected_tier)
            self.assertEqual(metric["ratio_text"], f"{n} 題中 1 題")
            if expect_rate:
                self.assertIsNotNone(metric["rate"])
            else:
                self.assertIsNone(metric["rate"])
            if n == 10:
                self.assertIn("只能描述", metric["display_note"])

            cmp_out = scoring.compare_runs(key_doc, ans_base, ans_cand)
            self.assertEqual(cmp_out["sets"]["new"]["comparable"], expect_comparable)
            if expect_comparable:
                self.assertTrue(cmp_out["sets"]["new"]["deltas"]["answer_miss"]["comparable"])
            else:
                self.assertIsNone(cmp_out["sets"]["new"]["deltas"])

    def test_equivalent_page_groups_and_sha_mismatch(self):
        sha_a = doc_sha("eq-a")
        sha_b = doc_sha("eq-b")
        sha_wrong = doc_sha("eq-wrong")
        case = make_case(
            200,
            set_name="new",
            kind="stated",
            groups=[
                [{"original_sha256": sha_a, "page_number": 2}],
                [{"original_sha256": sha_b, "page_number": 5}, {"original_sha256": sha_b, "page_number": 6}],
            ],
        )
        key_doc = build_key([case])
        manifest_eq = make_manifest_for_key(key_doc)

        # 引第一組就通過
        s_a = {case["case_id"]: make_search_output(case, [{"original_sha256": sha_a, "page_number": 2}])}
        a_a = make_answer_doc(key_doc, [
            make_answer_row(case, s_a[case["case_id"]], citations=[
                {"original_sha256": sha_a, "page_number": 2, "quote_check": {"ok": True, "code": "verbatim"}}
            ])
        ])
        parsed_a = scoring.load_search_outputs(
            self._write_json("sa.json", make_search_bundle(key_doc, s_a)), key_doc, a_a, doc_manifest=manifest_eq
        )
        sum_a, _ = scoring.score_quiz(key_doc, a_a, search_outputs=parsed_a, doc_manifest=manifest_eq, top_k=1)
        self.assertEqual(sum_a["sets"]["new"]["retrieval_miss"]["count"], 0)
        self.assertEqual(sum_a["sets"]["new"]["answer_miss"]["count"], 0)

        # 多頁等價組只引其中一頁（缺 p.6）算漏找
        s_b_partial = {case["case_id"]: make_search_output(case, [{"original_sha256": sha_b, "page_number": 5}])}
        a_b_partial = make_answer_doc(key_doc, [
            make_answer_row(case, s_b_partial[case["case_id"]], citations=[
                {"original_sha256": sha_b, "page_number": 5, "quote_check": {"ok": True, "code": "verbatim"}}
            ])
        ])
        parsed_bp = scoring.load_search_outputs(
            self._write_json("sbp.json", make_search_bundle(key_doc, s_b_partial)),
            key_doc,
            a_b_partial,
            doc_manifest=manifest_eq,
        )
        sum_bp, _ = scoring.score_quiz(key_doc, a_b_partial, search_outputs=parsed_bp, doc_manifest=manifest_eq, top_k=5)
        self.assertEqual(sum_bp["sets"]["new"]["retrieval_miss"]["count"], 1)
        self.assertEqual(sum_bp["sets"]["new"]["answer_miss"]["count"], 1)

        # 頁碼相同（p.2）但原件 SHA 不同 -> 檢索與作答都算錯
        s_wrong_sha = {case["case_id"]: make_search_output(case, [{"original_sha256": sha_wrong, "page_number": 2}])}
        a_wrong_sha = make_answer_doc(key_doc, [
            make_answer_row(case, s_wrong_sha[case["case_id"]], citations=[
                {"original_sha256": sha_wrong, "page_number": 2, "quote_check": {"ok": True, "code": "verbatim"}}
            ])
        ])
        parsed_ws = scoring.load_search_outputs(
            self._write_json("sws.json", make_search_bundle(key_doc, s_wrong_sha)),
            key_doc,
            a_wrong_sha,
            doc_manifest=manifest_eq,
        )
        sum_ws, _ = scoring.score_quiz(key_doc, a_wrong_sha, search_outputs=parsed_ws, doc_manifest=manifest_eq, top_k=5)
        self.assertEqual(sum_ws["sets"]["new"]["retrieval_miss"]["count"], 1)
        self.assertEqual(sum_ws["sets"]["new"]["answer_miss"]["count"], 1)

        # top-k 邊界：正確頁排第 3，k=3 命中、k=2 漏找
        s_rank3 = {case["case_id"]: make_search_output(case, [
            {"original_sha256": sha_a, "page_number": 8},
            {"original_sha256": sha_a, "page_number": 9},
            {"original_sha256": sha_a, "page_number": 2},
        ])}
        a_rank3 = make_answer_doc(key_doc, [
            make_answer_row(case, s_rank3[case["case_id"]], citations=[
                {"original_sha256": sha_a, "page_number": 2, "quote_check": {"ok": True, "code": "verbatim"}}
            ])
        ])
        parsed_r3 = scoring.load_search_outputs(
            self._write_json("sr3.json", make_search_bundle(key_doc, s_rank3)),
            key_doc,
            a_rank3,
            doc_manifest=manifest_eq,
        )
        sum_k3, _ = scoring.score_quiz(key_doc, a_rank3, search_outputs=parsed_r3, doc_manifest=manifest_eq, top_k=3)
        sum_k2, _ = scoring.score_quiz(key_doc, a_rank3, search_outputs=parsed_r3, doc_manifest=manifest_eq, top_k=2)
        self.assertEqual(sum_k3["sets"]["new"]["retrieval_miss"]["count"], 0)
        self.assertEqual(sum_k2["sets"]["new"]["retrieval_miss"]["count"], 1)

    def test_question_extra_field_and_leaky_case_ids(self):
        cases = [make_case(301), make_case(302)]
        key_doc = build_key(cases)
        questions_doc = scoring.export_questions(key_doc, seed=1)

        # 題目項目多一個欄位
        q_extra_item = copy.deepcopy(questions_doc)
        q_extra_item["questions"][0]["kind"] = "stated"
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_questions(q_extra_item)
        self.assertEqual(ctx.exception.code, "question_extra_field")

        # 題目頂層多一個欄位
        q_extra_top = copy.deepcopy(questions_doc)
        q_extra_top["extra_meta"] = "x"
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_questions(q_extra_top)
        self.assertEqual(ctx.exception.code, "question_extra_field")

        # 各種洩漏題型或可推導的 case_id
        leaky_ids = (
            "c-new000000000001a",
            "c-regression123456",
            "c-not_stated000001",
            "c-rs55abcdef012345",
            "c-0000000000000001",
            "new-001",
            "q1",
            "c-aaaaaaaaaaaaaaaa",
        )
        for bad_id in leaky_ids:
            with self.assertRaises(RelayError):
                scoring.validate_case_id(bad_id)

        # 十六進位等差序號批號
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_case_id_batch(["c-1a2b3c4d5e6f7001", "c-1a2b3c4d5e6f7002"])
        self.assertEqual(ctx.exception.code, "case_id_predictable")

        # 重複編號
        q_dup = copy.deepcopy(questions_doc)
        q_dup["questions"][1]["case_id"] = q_dup["questions"][0]["case_id"]
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_questions(q_dup)
        self.assertEqual(ctx.exception.code, "duplicate_case_id")

    def test_missing_and_extra_submissions_and_zero_denominator(self):
        cases = [
            make_case(401, set_name="new", kind="stated", pages=[1]),
            make_case(402, set_name="new", kind="not_stated"),
        ]
        key_doc = build_key(cases)
        raw_search = {c["case_id"]: make_search_output(c, []) for c in cases}

        # 少交：全部未交 -> 漏交算錯並另列件數；regression 為 0 題（分母為 0）
        empty_ans = make_answer_doc(key_doc, [])
        summary, _ = scoring.score_quiz(key_doc, empty_ans)
        new_s = summary["sets"]["new"]
        self.assertEqual(new_s["missing_submissions"]["count"], 2)
        self.assertEqual(new_s["missing_submissions"]["denominator"], 2)
        self.assertEqual(new_s["answer_miss"]["count"], 1)
        self.assertEqual(new_s["forced_answer"]["count"], 1)
        reg_s = summary["sets"]["regression"]
        self.assertEqual(reg_s["total_cases"], 0)
        self.assertEqual(reg_s["answer_miss"]["sample_tier"], "zero")
        self.assertIsNone(reg_s["answer_miss"]["rate"])
        self.assertEqual(reg_s["verbatim_fail"]["sample_tier"], "zero")

        # 多交不存在的 case_id -> 整份拒收
        extra_ans = make_answer_doc(key_doc, [
            make_answer_row(cases[0], raw_search[cases[0]["case_id"]]),
            make_answer_row(cases[1], raw_search[cases[1]["case_id"]]),
            {
                "case_id": make_case_id(99999),
                "status": "unknown",
                "citations": [],
                "search_output_sha256": sha256(b"extra"),
            },
        ])
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_answers(extra_ans, key_doc)
        self.assertEqual(ctx.exception.code, "unknown_case_id")

        # 重複作答 -> 整份拒收
        dup_ans = make_answer_doc(key_doc, [
            make_answer_row(cases[0], raw_search[cases[0]["case_id"]]),
            make_answer_row(cases[0], raw_search[cases[0]["case_id"]]),
        ])
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_answers(dup_ans, key_doc)
        self.assertEqual(ctx.exception.code, "duplicate_case_id")

    def test_no_thresholds_output_and_exit_code(self):
        cases = [make_case(501, set_name="new", kind="stated", pages=[2])]
        key_doc = build_key(cases)
        q_doc = scoring.export_questions(key_doc, seed=3)
        raw_search = {cases[0]["case_id"]: make_search_output(cases[0], cases[0]["expected_page_groups"][0])}
        ans_doc = make_answer_doc(key_doc, [make_answer_row(cases[0], raw_search[cases[0]["case_id"]])])

        proc = self._run_score_cli(key_doc, ans_doc, raw_search, questions_doc=q_doc)
        # 沒給及格線時，結束碼不可以是 0（回 4），且不可出現 pass / 通過
        self.assertNotEqual(proc.returncode, 0)
        self.assertEqual(proc.returncode, 4)
        self.assertNotIn("pass", proc.stdout.lower())
        self.assertNotIn("通過", proc.stdout)
        parsed_out = json.loads(proc.stdout)
        self.assertEqual(parsed_out["thresholds"], "not_set")
        self.assertEqual(parsed_out["threshold_verdict"], "not_set")

        # 給外部及格線（< 10 題只能用件數門檻；用比率門檻會回 insufficient_sample）
        thresholds_pass_count = {
            "schema": scoring.THRESHOLDS_SCHEMA,
            "approved_by": "test-owner",
            "approved_at": CUTOFF,
            "sets": {"new": {"min_cases": 1, "max_answer_miss_count": 0, "max_missing_submissions_count": 0}},
        }
        proc_pass = self._run_score_cli(key_doc, ans_doc, raw_search, thresholds_doc=thresholds_pass_count)
        self.assertEqual(proc_pass.returncode, 0)
        self.assertEqual(json.loads(proc_pass.stdout)["threshold_verdict"], "pass")

        thresholds_rate_too_small = {
            "schema": scoring.THRESHOLDS_SCHEMA,
            "approved_by": "test-owner",
            "approved_at": CUTOFF,
            "sets": {"new": {"min_cases": 1, "max_answer_miss_rate": 0.0}},
        }
        proc_rate_small = self._run_score_cli(key_doc, ans_doc, raw_search, thresholds_doc=thresholds_rate_too_small)
        self.assertEqual(proc_rate_small.returncode, 5)
        self.assertEqual(json.loads(proc_rate_small.stdout)["threshold_verdict"], "insufficient_sample")

        # >= 10 題時比率門檻可通過 -> exit 0
        cases_10 = [make_case(510 + i, set_name="new", kind="stated", pages=[2]) for i in range(10)]
        key_10 = build_key(cases_10)
        raw_s10 = {c["case_id"]: make_search_output(c, c["expected_page_groups"][0]) for c in cases_10}
        ans_10 = make_answer_doc(key_10, [make_answer_row(c, raw_s10[c["case_id"]]) for c in cases_10])
        proc_pass_10 = self._run_score_cli(key_10, ans_10, raw_s10, thresholds_doc=thresholds_rate_too_small)
        self.assertEqual(proc_pass_10.returncode, 0)
        self.assertEqual(json.loads(proc_pass_10.stdout)["threshold_verdict"], "pass")

        thresholds_fail = {
            "schema": scoring.THRESHOLDS_SCHEMA,
            "approved_by": "test-owner",
            "approved_at": CUTOFF,
            "sets": {"new": {"min_cases": 10}},
        }
        proc_fail = self._run_score_cli(key_doc, ans_doc, raw_search, thresholds_doc=thresholds_fail)
        self.assertEqual(proc_fail.returncode, 5)
        self.assertEqual(json.loads(proc_fail.stdout)["threshold_verdict"], "insufficient_sample")

    def test_zero_leakage_in_summary_and_all_error_outputs(self):
        canary_code = "9876"
        canary_sha = sha256(b"canary-secret-doc")
        case = make_case(
            601,
            set_name="new",
            kind="stated",
            stock_code=canary_code,
            groups=[[{"original_sha256": canary_sha, "page_number": 17}]],
        )
        canary_cid = case["case_id"]
        key_doc = build_key([case])
        raw_search = {canary_cid: make_search_output(case, [{"original_sha256": canary_sha, "page_number": 17}])}
        ans_doc = make_answer_doc(key_doc, [make_answer_row(case, raw_search[canary_cid])])

        def assert_no_canary(text):
            self.assertNotIn(canary_cid, text)
            self.assertNotIn(canary_code, text)
            self.assertNotIn(canary_sha, text)
            self.assertNotIn("expected_status", text)
            self.assertNotIn("expected_page_groups", text)

        proc_ok = self._run_score_cli(key_doc, ans_doc, raw_search)
        self.assertEqual(proc_ok.returncode, 4)
        assert_no_canary(proc_ok.stdout)
        assert_no_canary(proc_ok.stderr)

        # 觸發各種錯誤：驗證錯誤輸出也不含 canary case_id、公司代號、SHA 或答案
        bad_key = copy.deepcopy(key_doc)
        bad_key["cases"][0]["expected_status"] = "weakens"  # 破壞 key_id
        proc_err1 = self._run_score_cli(bad_key, ans_doc, raw_search)
        self.assertEqual(proc_err1.returncode, 2)
        assert_no_canary(proc_err1.stdout)
        assert_no_canary(proc_err1.stderr)

        bad_ans = copy.deepcopy(ans_doc)
        bad_ans["answers"].append(copy.deepcopy(bad_ans["answers"][0]))  # duplicate_case_id
        proc_err2 = self._run_score_cli(key_doc, bad_ans, raw_search)
        self.assertEqual(proc_err2.returncode, 2)
        assert_no_canary(proc_err2.stdout)
        assert_no_canary(proc_err2.stderr)

        bad_q = scoring.export_questions(key_doc, seed=1)
        bad_q["questions"][0]["secret_hint"] = "supports"
        proc_err3 = self._run_score_cli(key_doc, ans_doc, raw_search, questions_doc=bad_q)
        self.assertEqual(proc_err3.returncode, 2)
        assert_no_canary(proc_err3.stdout)
        assert_no_canary(proc_err3.stderr)

    def test_private_dir_security_rejections(self):
        # 1. 在一般 Git 庫內（有 .git 目錄）-> 拒絕
        git_repo = self.tmp / "fake-git-repo"
        (git_repo / ".git").mkdir(parents=True)
        in_git = git_repo / "sub" / "priv"
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_private_dir(in_git)
        self.assertEqual(ctx.exception.code, "private_dir_in_git")

        # 2. 在 Git worktree 內（.git 是檔案不是資料夾）-> 拒絕
        wt_repo = self.tmp / "fake-worktree"
        wt_repo.mkdir()
        (wt_repo / ".git").write_text("gitdir: /tmp/somewhere\n", encoding="utf-8")
        in_wt = wt_repo / "details"
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_private_dir(in_wt)
        self.assertEqual(ctx.exception.code, "private_dir_in_git")

        # 3. 本身是符號連結 -> 拒絕
        real_target = self.tmp / "real-target"
        real_target.mkdir(mode=0o700)
        os.chmod(real_target, 0o700)
        sym_dir = self.tmp / "sym-priv"
        sym_dir.symlink_to(real_target)
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_private_dir(sym_dir)
        self.assertEqual(ctx.exception.code, "private_dir_symlink")

        # 4. 上層路徑有符號連結 -> 拒絕
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_private_dir(sym_dir / "nested")
        self.assertEqual(ctx.exception.code, "private_dir_symlink")

        # 5. 權限過寬（0755 / 0750 / 0777）-> 拒絕
        for mode in (0o755, 0o750, 0o777):
            wide = self.tmp / f"wide_{oct(mode)}"
            wide.mkdir()
            os.chmod(wide, mode)
            with self.assertRaises(RelayError) as ctx:
                scoring.validate_private_dir(wide)
            self.assertEqual(ctx.exception.code, "private_dir_permissions")

        # 6. 目前 workspace 的 repo 本身（有 worktree .git 檔）也必須被拒絕
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_private_dir(AREA.parent / ".tmp" / "should-not-allow")
        self.assertEqual(ctx.exception.code, "private_dir_in_git")

    def test_cutoff_index_and_search_integrity(self):
        case = make_case(701, cutoff="2026-11-20", pages=[1])
        key_doc = build_key([case], cutoff="2026-11-20")
        q_doc = scoring.export_questions(key_doc, seed=2)
        manifest_cut = make_manifest_for_key(key_doc)

        # 未來文件出現在檢索結果中 -> 拒絕
        future_search = make_search_output(case, case["expected_page_groups"][0], doc_date="2026-11-21")
        ans_doc = make_answer_doc(key_doc, [make_answer_row(case, future_search)])
        bundle_p = self._write_json("future_search.json", make_search_bundle(key_doc, {case["case_id"]: future_search}))
        with self.assertRaises(RelayError) as ctx:
            scoring.load_search_outputs(bundle_p, key_doc, ans_doc, doc_manifest=manifest_cut)
        self.assertEqual(ctx.exception.code, "search_future_doc")

        # 檢索輸出指紋不符 -> 拒絕
        good_search = make_search_output(case, case["expected_page_groups"][0], doc_date="2026-11-20")
        bad_fp_ans = make_answer_doc(key_doc, [
            {
                "case_id": case["case_id"],
                "status": "supports",
                "citations": [],
                "search_output_sha256": sha256(b"tampered"),
            }
        ])
        good_bundle_p = self._write_json("good_search.json", make_search_bundle(key_doc, {case["case_id"]: good_search}))
        with self.assertRaises(RelayError) as ctx:
            scoring.load_search_outputs(good_bundle_p, key_doc, bad_fp_ans, doc_manifest=manifest_cut)
        self.assertEqual(ctx.exception.code, "search_fingerprint_mismatch")

        # 索引指紋不符 -> 拒絕
        wrong_idx_ans = make_answer_doc(key_doc, [make_answer_row(case, good_search)], index_sha=sha256(b"other-idx"))
        with self.assertRaises(RelayError) as ctx:
            scoring.load_search_outputs(good_bundle_p, key_doc, wrong_idx_ans, doc_manifest=manifest_cut)
        self.assertEqual(ctx.exception.code, "index_fingerprint_mismatch")

        # Salt 太短（< 32 bytes）-> 拒絕
        short_salt_key = build_key([case], cutoff="2026-11-20", salt="0123456789abcdef" * 2)
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_key(short_salt_key)
        self.assertEqual(ctx.exception.code, "key_invalid_salt")

        # 目錄模式 + doc_manifest 對照 original_sha256（不修改原始 search 輸出指紋）
        search_no_orig = make_search_output(case, case["expected_page_groups"][0], doc_date="2026-11-20")
        doc_id = search_no_orig["results"][0]["doc_id"]
        orig_sha = search_no_orig["results"][0].pop("original_sha256")
        sdir = self.tmp / "search_dir"
        sdir.mkdir()
        (sdir / f"{case['case_id']}.json").write_text(jsjson.pretty(search_no_orig), encoding="utf-8")
        manifest_p = self._write_json("doc_manifest.json", {doc_id: orig_sha})
        ans_dir_mode = make_answer_doc(key_doc, [make_answer_row(case, search_no_orig)])
        loaded = scoring.load_search_outputs(sdir, key_doc, ans_dir_mode, doc_manifest_path=manifest_p)
        self.assertEqual(loaded[case["case_id"]]["results"][0]["original_sha256"], orig_sha)
        self.assertEqual(len(q_doc["questions"]), 1)

    def test_compare_rejects_different_questions(self):
        cases = [make_case(800 + i, set_name="new", kind="stated", pages=[1]) for i in range(30)]
        key_doc = build_key(cases)
        raw_search = {c["case_id"]: make_search_output(c, c["expected_page_groups"][0]) for c in cases}
        ans_full = make_answer_doc(key_doc, [make_answer_row(c, raw_search[c["case_id"]]) for c in cases])
        ans_subset = make_answer_doc(key_doc, [make_answer_row(c, raw_search[c["case_id"]]) for c in cases[:-1]])

        with self.assertRaises(RelayError) as ctx:
            scoring.compare_runs(key_doc, ans_full, ans_subset)
        self.assertEqual(ctx.exception.code, "compare_different_questions")

        # compare CLI：30 題同題回 0，29 題同題回 5
        kp = self._write_json("cmp_key.json", key_doc)
        ap_full = self._write_json("cmp_a.json", ans_full)
        bp_full = self._write_json("cmp_b.json", ans_full)
        proc_30 = run_cli("compare", "--key", str(kp), "--baseline-answers", str(ap_full), "--candidate-answers", str(bp_full))
        self.assertEqual(proc_30.returncode, 0)
        self.assertTrue(json.loads(proc_30.stdout)["sets"]["new"]["comparable"])

        cases_29 = cases[:29]
        key_29 = build_key(cases_29)
        ans_29 = make_answer_doc(key_29, [make_answer_row(c, raw_search[c["case_id"]]) for c in cases_29])
        kp29 = self._write_json("cmp_key29.json", key_29)
        ap29 = self._write_json("cmp_a29.json", ans_29)
        proc_29 = run_cli("compare", "--key", str(kp29), "--baseline-answers", str(ap29), "--candidate-answers", str(ap29))
        self.assertEqual(proc_29.returncode, 5)
        self.assertFalse(json.loads(proc_29.stdout)["sets"]["new"]["comparable"])

    def test_regression_fixtures_and_builder_check(self):
        proc = subprocess.run(
            [sys.executable, str(REGRESSION_DIR / "build_regression.py"), "--check"],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)

        rs55_key = scoring.read_strict_json(REGRESSION_DIR / "rs55-key.json")
        rs55_q = scoring.read_strict_json(REGRESSION_DIR / "rs55-questions.json")
        scoring.validate_question_key_pair(rs55_q, rs55_key)
        self.assertEqual(len(rs55_key["cases"]), 16)
        by_ref55 = {c["provenance"]["source_ref"]: c for c in rs55_key["cases"]}
        # 更正後頁碼：2344 缺為 p.21, 29, 30（不是 24）；1560 轉為 p.9, 12（不是 13）
        self.assertEqual([r["page_number"] for r in by_ref55["4/2344/factors/缺"]["expected_page_groups"][0]], [21, 29, 30])
        self.assertEqual([r["page_number"] for r in by_ref55["9/1560/factors/轉"]["expected_page_groups"][0]], [9, 12])
        # 題庫只保留不會變的 source_type，不寫死原件是否在手上
        for c in rs55_key["cases"]:
            self.assertNotIn("retrieval_status", c)
        self.assertEqual(sum(1 for c in rs55_key["cases"] if c["source_type"] == "deck"), 10)
        self.assertEqual(sum(1 for c in rs55_key["cases"] if c["source_type"] != "deck"), 6)

        # 1) 全 10 筆簡報原件都在對照表時，檢索分母為 10，排除 6 筆非簡報（無頁碼）
        empty_ans_55 = make_answer_doc(rs55_key, [])
        m55_all = make_manifest_for_key(rs55_key)
        empty_search_55 = scoring.load_search_outputs(
            self._write_json("rs55_s.json", make_search_bundle(rs55_key, {})),
            rs55_key,
            empty_ans_55,
            doc_manifest=m55_all,
        )
        sum55_all, _ = scoring.score_quiz(
            rs55_key, empty_ans_55, questions_doc=rs55_q, search_outputs=empty_search_55, doc_manifest=m55_all, top_k=5
        )
        self.assertEqual(sum55_all["sets"]["regression"]["retrieval_miss"]["denominator"], 10)
        self.assertEqual(sum55_all["sets"]["regression"]["retrieval_miss"]["excluded_source_not_on_hand"], 6)
        self.assertEqual(sum55_all["sets"]["regression"]["answer_miss"]["denominator"], 12)

        # 2) 若對照表只有 12/9 手上那 4 題簡報（1303 轉、1303 催化、3231 轉、3661 轉），分母動態降為 4、另列 12 題「原件不在手上」
        on_hand_4_refs = ("19/1303/factors/轉", "19/1303/catalyst", "1/3231/factors/轉", "7/3661/factors/轉")
        on_hand_4_shas = {
            by_ref55[ref]["expected_page_groups"][0][0]["original_sha256"] for ref in on_hand_4_refs
        }
        m55_four = make_manifest_for_key(rs55_key, include_shas=on_hand_4_shas)
        sum55_four, _ = scoring.score_quiz(
            rs55_key, empty_ans_55, questions_doc=rs55_q, search_outputs=empty_search_55, doc_manifest=m55_four, top_k=5
        )
        self.assertEqual(sum55_four["sets"]["regression"]["retrieval_miss"]["denominator"], 4)
        self.assertEqual(sum55_four["sets"]["regression"]["retrieval_miss"]["excluded_source_not_on_hand"], 12)
        self.assertEqual(sum55_four["sets"]["regression"]["answer_miss"]["denominator"], 4)
        self.assertEqual(sum55_four["sets"]["regression"]["answer_miss"]["excluded_source_not_on_hand"], 12)
        self.assertEqual(sum55_four["sets"]["regression"]["source_not_on_hand"]["count"], 12)
        self.assertTrue(sum55_four["sets"]["regression"]["corpus_coverage"]["warning"])

        rs52_key = scoring.read_strict_json(REGRESSION_DIR / "rs52-key.json")
        rs52_q = scoring.read_strict_json(REGRESSION_DIR / "rs52-questions.json")
        scoring.validate_question_key_pair(rs52_q, rs52_key)
        self.assertEqual(len(rs52_key["cases"]), 5)
        self.assertEqual(sum(1 for c in rs52_key["cases"] if c["expected_status"] == "supports"), 3)
        self.assertEqual(sum(1 for c in rs52_key["cases"] if c["expected_status"] == "weakens"), 2)

        # RS-52 與 RS-55 重疊的 3 題（2344 缺、2344 漲、1303 轉）：單一 top-k=5 檢索與作答同時命中兩批
        # 先確認 RS-52 用空對照表 {} 時，5 題（含 2 題估值）都計入 source_not_on_hand
        empty_ans_52 = make_answer_doc(rs52_key, [])
        sum52_empty_m, _ = scoring.score_quiz(rs52_key, empty_ans_52, questions_doc=rs52_q, doc_manifest={})
        self.assertEqual(sum52_empty_m["sets"]["regression"]["source_not_on_hand"]["count"], 5)
        self.assertEqual(sum52_empty_m["sets"]["regression"]["answer_miss"]["denominator"], 0)
        self.assertEqual(sum52_empty_m["sets"]["regression"]["answer_miss"]["excluded_source_not_on_hand"], 5)

        by_ref52 = {c["provenance"]["source_ref"]: c for c in rs52_key["cases"]}
        m52_all = make_manifest_for_key(rs52_key)
        self.assertEqual([r["page_number"] for r in by_ref52["4/2344/factors.缺"]["expected_page_groups"][0]], [21, 29, 30])
        shared_specs = [
            ("4/2344/factors/缺", "4/2344/factors.缺", [21, 29, 30]),
            ("4/2344/factors/漲", "4/2344/factors.漲", [21]),
            ("19/1303/factors/轉", "19/1303/factors.轉", [10, 11, 12]),
        ]
        for ref55, ref52, pages in shared_specs:
            c55 = by_ref55[ref55]
            c52 = by_ref52[ref52]
            pdf_sha = c55["expected_page_groups"][0][0]["original_sha256"]
            refs = [{"original_sha256": pdf_sha, "page_number": p} for p in pages]
            cits = [
                {"original_sha256": pdf_sha, "page_number": p, "quote_check": {"ok": True, "code": "verbatim"}}
                for p in pages
            ]
            s55 = {c55["case_id"]: make_search_output(c55, refs)}
            a55 = make_answer_doc(rs55_key, [make_answer_row(c55, s55[c55["case_id"]], status="supports", citations=cits)])
            p55 = scoring.load_search_outputs(
                self._write_json(f"ov55_{c55['stock_code']}_{c55['field']}.json", make_search_bundle(rs55_key, s55)),
                rs55_key,
                a55,
                doc_manifest=m55_all,
            )
            out55, _ = scoring.score_quiz(rs55_key, a55, search_outputs=p55, doc_manifest=m55_all, top_k=5)

            s52 = {c52["case_id"]: make_search_output(c52, refs)}
            a52 = make_answer_doc(rs52_key, [make_answer_row(c52, s52[c52["case_id"]], status="supports", citations=cits)])
            p52 = scoring.load_search_outputs(
                self._write_json(f"ov52_{c52['stock_code']}_{c52['field']}.json", make_search_bundle(rs52_key, s52)),
                rs52_key,
                a52,
                doc_manifest=m52_all,
            )
            out52, _ = scoring.score_quiz(rs52_key, a52, search_outputs=p52, doc_manifest=m52_all, top_k=5)
            # 該題外其餘皆未交；RS-52 含 2 題估值不進檢索分母（denominator=3），但全數進作答分母（denominator=5）
            self.assertEqual(out55["sets"]["regression"]["retrieval_miss"]["count"], 9)
            self.assertEqual(out55["sets"]["regression"]["retrieval_miss"]["denominator"], 10)
            self.assertEqual(out55["sets"]["regression"]["answer_miss"]["count"], 11)
            self.assertEqual(out55["sets"]["regression"]["answer_miss"]["denominator"], 12)
            self.assertEqual(out52["sets"]["regression"]["retrieval_miss"]["count"], 2)
            self.assertEqual(out52["sets"]["regression"]["retrieval_miss"]["denominator"], 3)
            self.assertEqual(out52["sets"]["regression"]["retrieval_miss"]["excluded_unsupported_field"], 2)
            self.assertEqual(out52["sets"]["regression"]["answer_miss"]["count"], 4)
            self.assertEqual(out52["sets"]["regression"]["answer_miss"]["denominator"], 5)

    def test_zero_denominator_thresholds_and_new_threshold_rules(self):
        # 全部 stated 題都退成 image_ocr_disagreement -> answer_miss 分母為 0；件數門檻不可回 pass
        cases = [make_case(901, set_name="new", kind="stated", pages=[1]), make_case(902, set_name="new", kind="stated", pages=[2])]
        key_doc = build_key(cases)
        raw_search = {c["case_id"]: make_search_output(c, c["expected_page_groups"][0]) for c in cases}
        ans_all_ocr = make_answer_doc(key_doc, [
            make_answer_row(c, raw_search[c["case_id"]], status="unknown", citations=[], fallback_reason="image_ocr_disagreement")
            for c in cases
        ])
        t_zero_count = {
            "schema": scoring.THRESHOLDS_SCHEMA,
            "approved_by": "test-owner",
            "approved_at": CUTOFF,
            "sets": {"new": {"max_answer_miss_count": 0}},
        }
        proc = self._run_score_cli(key_doc, ans_all_ocr, raw_search, thresholds_doc=t_zero_count)
        self.assertEqual(proc.returncode, 5)
        self.assertEqual(json.loads(proc.stdout)["threshold_verdict"], "insufficient_sample")

        # max_image_ocr_fallback_count 擋住過度退回
        t_ocr_limit = {
            "schema": scoring.THRESHOLDS_SCHEMA,
            "approved_by": "test-owner",
            "approved_at": CUTOFF,
            "sets": {"new": {"max_image_ocr_fallback_count": 0}},
        }
        proc_ocr = self._run_score_cli(key_doc, ans_all_ocr, raw_search, thresholds_doc=t_ocr_limit)
        self.assertEqual(proc_ocr.returncode, 5)
        self.assertEqual(json.loads(proc_ocr.stdout)["threshold_verdict"], "fail")

        # 方向答反（supports 寫成 weakens）-> answer_miss=0 但 max_status_mismatch_count 擋下
        ans_wrong_dir = make_answer_doc(key_doc, [
            make_answer_row(c, raw_search[c["case_id"]], status="weakens", citations=[
                {"original_sha256": c["expected_page_groups"][0][0]["original_sha256"], "page_number": c["expected_page_groups"][0][0]["page_number"], "quote_check": {"ok": True, "code": "verbatim"}}
            ])
            for c in cases
        ])
        t_dir = {
            "schema": scoring.THRESHOLDS_SCHEMA,
            "approved_by": "test-owner",
            "approved_at": CUTOFF,
            "sets": {"new": {"max_answer_miss_count": 0, "max_status_mismatch_count": 0}},
        }
        proc_dir = self._run_score_cli(key_doc, ans_wrong_dir, raw_search, thresholds_doc=t_dir)
        self.assertEqual(proc_dir.returncode, 5)
        self.assertEqual(json.loads(proc_dir.stdout)["threshold_verdict"], "fail")

    def test_empty_expected_page_groups_excluded_from_answer_miss(self):
        c_html = make_case(920, set_name="new", kind="stated", groups=[], source_type="press_release")
        c_deck = make_case(921, set_name="new", kind="stated", pages=[2])
        key_doc = build_key([c_html, c_deck])
        s_html = make_search_output(c_html, [])
        s_deck = make_search_output(c_deck, c_deck["expected_page_groups"][0])
        ans_doc = make_answer_doc(key_doc, [
            # 對沒有標準頁組的題亂引別頁，不能計為命中，應排除於 answer_miss 分母之外
            make_answer_row(c_html, s_html, status="supports", citations=[
                {"original_sha256": ALT_SHA, "page_number": 99, "quote_check": {"ok": True, "code": "verbatim"}}
            ]),
            make_answer_row(c_deck, s_deck),
        ])
        summary, _ = scoring.score_quiz(key_doc, ans_doc)
        ans_m = summary["sets"]["new"]["answer_miss"]
        self.assertEqual(ans_m["denominator"], 1)
        self.assertEqual(ans_m["count"], 0)
        self.assertEqual(ans_m["excluded_no_expected_pages"], 1)

        manifest_deck = make_manifest_for_key(key_doc)
        sum_with_m, _ = scoring.score_quiz(key_doc, ans_doc, doc_manifest=manifest_deck)
        self.assertEqual(sum_with_m["sets"]["new"]["answer_miss"]["excluded_source_not_on_hand"], 1)
        self.assertEqual(sum_with_m["sets"]["new"]["source_not_on_hand"]["count"], 1)

    def test_compare_asymmetric_ocr_intersection_and_verbatim_cases(self):
        cases = [make_case(1100 + i, set_name="new", kind="stated", pages=[1]) for i in range(40)]
        key_doc = build_key(cases)
        raw_search = {c["case_id"]: make_search_output(c, c["expected_page_groups"][0]) for c in cases}

        # baseline 全部正常作答；candidate 把 11 題標成 image_ocr_disagreement -> 交集剩 29 題 (< 30) 不可比較 answer_miss
        ans_base = make_answer_doc(key_doc, [make_answer_row(c, raw_search[c["case_id"]]) for c in cases])
        ans_cand_11_ocr = make_answer_doc(key_doc, [
            make_answer_row(c, raw_search[c["case_id"]], status="unknown", citations=[], fallback_reason="image_ocr_disagreement")
            if i < 11 else make_answer_row(c, raw_search[c["case_id"]])
            for i, c in enumerate(cases)
        ])
        cmp_29 = scoring.compare_runs(key_doc, ans_base, ans_cand_11_ocr)
        self.assertFalse(cmp_29["sets"]["new"]["deltas"]["answer_miss"]["comparable"])
        self.assertEqual(cmp_29["sets"]["new"]["deltas"]["answer_miss"]["shared_cases"], 29)
        self.assertFalse(cmp_29["sets"]["new"]["deltas"]["verbatim_fail"]["comparable"])
        self.assertTrue(cmp_29["sets"]["new"]["deltas"]["cases_with_verbatim_fail"]["comparable"])

        # candidate 標 10 題 OCR 退回 -> 交集剛好 30 題，而且只算這 30 題的差值
        ans_cand_10_ocr = make_answer_doc(key_doc, [
            make_answer_row(c, raw_search[c["case_id"]], status="unknown", citations=[], fallback_reason="image_ocr_disagreement")
            if i < 10 else (
                make_answer_row(c, raw_search[c["case_id"]], status="unknown", citations=[])
                if i == 10 else make_answer_row(c, raw_search[c["case_id"]])
            )
            for i, c in enumerate(cases)
        ])
        ans_base_miss_in_ocr_slice = make_answer_doc(key_doc, [
            make_answer_row(c, raw_search[c["case_id"]], status="unknown", citations=[])
            if i < 5 else make_answer_row(c, raw_search[c["case_id"]])
            for i, c in enumerate(cases)
        ])
        cmp_30 = scoring.compare_runs(key_doc, ans_base_miss_in_ocr_slice, ans_cand_10_ocr)
        delta_ans = cmp_30["sets"]["new"]["deltas"]["answer_miss"]
        self.assertTrue(delta_ans["comparable"])
        self.assertEqual(delta_ans["shared_cases"], 30)
        self.assertEqual(delta_ans["excluded_by_either_ocr_fallback"], 10)
        # 在共同 30 題（i=10..39）裡 baseline 全對（0.0），candidate 錯 1 題（1/30）
        self.assertEqual(delta_ans["baseline_rate"], 0.0)
        self.assertEqual(delta_ans["candidate_rate"], round(1 / 30, 6))

    def test_search_rank_limit_eligible_only_quote_consistency_and_no_overwrite(self):
        case = make_case(950, set_name="new", kind="stated", pages=[2])
        key_doc = build_key([case])
        manifest_950 = make_manifest_for_key(key_doc)

        # 1. 重複 rank -> 拒收
        dup_rank_s = make_search_output(case, [case["expected_page_groups"][0][0], {"original_sha256": ALT_SHA, "page_number": 3}])
        dup_rank_s["results"][1]["rank"] = 1
        dup_ans = make_answer_doc(key_doc, [make_answer_row(case, dup_rank_s)])
        with self.assertRaises(RelayError) as ctx:
            scoring.load_search_outputs(
                self._write_json("dup_rank.json", make_search_bundle(key_doc, {case["case_id"]: dup_rank_s})),
                key_doc,
                dup_ans,
                doc_manifest=manifest_950,
            )
        self.assertEqual(ctx.exception.code, "search_duplicate_rank")

        # 2. query.limit < top_k -> 拒收
        lim_s = make_search_output(case, case["expected_page_groups"][0])
        lim_s["query"]["limit"] = 3
        lim_ans = make_answer_doc(key_doc, [make_answer_row(case, lim_s)])
        parsed_lim = scoring.load_search_outputs(
            self._write_json("lim_s.json", make_search_bundle(key_doc, {case["case_id"]: lim_s})),
            key_doc,
            lim_ans,
            doc_manifest=manifest_950,
        )
        with self.assertRaises(RelayError) as ctx:
            scoring.score_quiz(key_doc, lim_ans, search_outputs=parsed_lim, doc_manifest=manifest_950, top_k=5)
        self.assertEqual(ctx.exception.code, "search_limit_lt_top_k")

        # 3. eligible_only=True 時排除 eligible=false / not_on_hand 頁
        inelig_s = make_search_output(case, case["expected_page_groups"][0])
        inelig_s["results"][0]["eligible"] = False
        inelig_s["results"][0]["original"] = "not_on_hand"
        inelig_ans = make_answer_doc(key_doc, [make_answer_row(case, inelig_s)])
        parsed_inelig = scoring.load_search_outputs(
            self._write_json("inelig_s.json", make_search_bundle(key_doc, {case["case_id"]: inelig_s})),
            key_doc,
            inelig_ans,
            doc_manifest=manifest_950,
        )
        sum_off, _ = scoring.score_quiz(key_doc, inelig_ans, search_outputs=parsed_inelig, doc_manifest=manifest_950, top_k=5, eligible_only=False)
        sum_on, _ = scoring.score_quiz(key_doc, inelig_ans, search_outputs=parsed_inelig, doc_manifest=manifest_950, top_k=5, eligible_only=True)
        self.assertEqual(sum_off["sets"]["new"]["retrieval_miss"]["count"], 0)
        self.assertEqual(sum_off["sets"]["new"]["retrieval_miss"]["ineligible_hit_count"], 1)
        self.assertEqual(sum_on["sets"]["new"]["retrieval_miss"]["count"], 1)

        # 4. quote_check 自相矛盾 -> 拒收
        bad_qc_ans = make_answer_doc(key_doc, [
            make_answer_row(case, inelig_s, citations=[
                {"original_sha256": doc_sha(950), "page_number": 2, "quote_check": {"ok": True, "code": "quote_not_found"}}
            ])
        ])
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_answers(bad_qc_ans, key_doc)
        self.assertEqual(ctx.exception.code, "answer_quote_check_inconsistent")

        # 5. 同答案檔再寫同檔名時拒寫（不靜默覆蓋），不同模型版次／有無檢索則寫不同預設檔名
        good_s = make_search_output(case, case["expected_page_groups"][0])
        good_a1 = make_answer_doc(key_doc, [make_answer_row(case, good_s)])
        good_a2 = copy.deepcopy(good_a1)
        good_a2["model"]["version"] = "2.0.0"
        parsed_good_s = scoring.load_search_outputs(
            self._write_json("good_s.json", make_search_bundle(key_doc, {case["case_id"]: good_s})),
            key_doc,
            good_a1,
            doc_manifest=manifest_950,
        )
        _, r1 = scoring.score_quiz(key_doc, good_a1, private_dir=self.priv)
        _, r1_with_s = scoring.score_quiz(
            key_doc, good_a1, search_outputs=parsed_good_s, doc_manifest=manifest_950, private_dir=self.priv
        )
        _, r2 = scoring.score_quiz(key_doc, good_a2, private_dir=self.priv)
        self.assertEqual(len({r1["path"], r1_with_s["path"], r2["path"]}), 3)
        with self.assertRaises(RelayError) as ctx:
            scoring.score_quiz(key_doc, good_a1, private_dir=self.priv)
        self.assertEqual(ctx.exception.code, "private_file_exists")

        # 6. 缺 query.limit 拒收；not_stated 題的 query.limit < top_k 同樣拒收
        no_lim_s = make_search_output(case, case["expected_page_groups"][0])
        del no_lim_s["query"]["limit"]
        no_lim_ans = make_answer_doc(key_doc, [make_answer_row(case, no_lim_s)])
        with self.assertRaises(RelayError) as ctx:
            scoring.load_search_outputs(
                self._write_json("no_lim.json", make_search_bundle(key_doc, {case["case_id"]: no_lim_s})),
                key_doc,
                no_lim_ans,
                doc_manifest=manifest_950,
            )
        self.assertEqual(ctx.exception.code, "search_query")

        ns_case = make_case(951, set_name="new", kind="not_stated")
        ns_key = build_key([ns_case])
        ns_s = make_search_output(ns_case, [])
        ns_s["query"]["limit"] = 2
        ns_ans = make_answer_doc(ns_key, [make_answer_row(ns_case, ns_s)])
        ns_manifest = make_manifest_for_key(ns_key)
        parsed_ns = scoring.load_search_outputs(
            self._write_json("ns_lim.json", make_search_bundle(ns_key, {ns_case["case_id"]: ns_s})),
            ns_key,
            ns_ans,
            doc_manifest=ns_manifest,
        )
        with self.assertRaises(RelayError) as ctx:
            scoring.score_quiz(ns_key, ns_ans, search_outputs=parsed_ns, doc_manifest=ns_manifest, top_k=5)
        self.assertEqual(ctx.exception.code, "search_limit_lt_top_k")

    def test_mixed_cutoff_per_answer_index_sha256_and_compare_primary_metric_gate(self):
        # 1. 同一份考卷含兩個不同截止日（2026-11-20 與 2026-12-01），各自對應不同 index_sha256
        c_early = make_case(1201, set_name="new", kind="stated", cutoff="2026-11-20", pages=[1])
        c_late = make_case(1202, set_name="new", kind="stated", cutoff="2026-12-01", pages=[2])
        key_doc = build_key([c_early, c_late], cutoff="2026-12-01")
        idx_early = sha256(b"index-as-of-2026-11-20")
        idx_late = INDEX_SHA
        s_early = make_search_output(c_early, c_early["expected_page_groups"][0], index_sha=idx_early)
        s_late = make_search_output(c_late, c_late["expected_page_groups"][0], index_sha=idx_late)

        row_early = make_answer_row(c_early, s_early)
        row_early["index_sha256"] = idx_early
        row_late = make_answer_row(c_late, s_late)
        ans_doc = make_answer_doc(key_doc, [row_early, row_late], index_sha=idx_late)

        manifest_mixed = make_manifest_for_key(key_doc)
        parsed = scoring.load_search_outputs(
            self._write_json("mixed_s.json", make_search_bundle(key_doc, {
                c_early["case_id"]: s_early,
                c_late["case_id"]: s_late,
            })),
            key_doc,
            ans_doc,
            doc_manifest=manifest_mixed,
        )
        summary, _ = scoring.score_quiz(
            key_doc, ans_doc, search_outputs=parsed, doc_manifest=manifest_mixed, top_k=5, private_dir=self.priv
        )
        self.assertEqual(summary["sets"]["new"]["retrieval_miss"]["count"], 0)
        self.assertEqual(summary["sets"]["new"]["answer_miss"]["count"], 0)
        # Minor 4：多截止日各自 index_sha256 出現在摘要與私有明細
        self.assertEqual(summary["index_sha256_by_cutoff"], {"2026-11-20": idx_early, "2026-12-01": idx_late})
        detail_files = list(self.priv.glob("*.json"))
        self.assertEqual(len(detail_files), 1)
        detail_doc = jsjson.loads(detail_files[0].read_bytes())
        self.assertEqual(detail_doc["index_sha256_by_cutoff"], {"2026-11-20": idx_early, "2026-12-01": idx_late})

        # 同截止日卻出現不同 index_sha256 -> 拒收
        c_early_2 = make_case(1203, set_name="new", kind="stated", cutoff="2026-11-20", pages=[3])
        key_conflict = build_key([c_early, c_early_2, c_late], cutoff="2026-12-01")
        s_early_2 = make_search_output(c_early_2, c_early_2["expected_page_groups"][0], index_sha=sha256(b"other"))
        r1 = make_answer_row(c_early, s_early)
        r1["index_sha256"] = idx_early
        r2 = make_answer_row(c_early_2, s_early_2)
        r2["index_sha256"] = sha256(b"other")
        r3 = make_answer_row(c_late, s_late)
        with self.assertRaises(RelayError) as ctx:
            scoring.validate_answers(make_answer_doc(key_conflict, [r1, r2, r3], index_sha=idx_late), key_conflict)
        self.assertEqual(ctx.exception.code, "index_fingerprint_mismatch")

        # 2. compare：15 stated + 15 not_stated（共 30 題，但三項主指標都未滿 30）-> comparable 必須為 False、exit 5
        mix_cases = (
            [make_case(1300 + i, set_name="new", kind="stated", pages=[1]) for i in range(15)]
            + [make_case(1350 + i, set_name="new", kind="not_stated") for i in range(15)]
        )
        mix_key = build_key(mix_cases)
        mix_s = {c["case_id"]: make_search_output(c, c["expected_page_groups"][0] if c["expected_page_groups"] else []) for c in mix_cases}
        mix_ans = make_answer_doc(mix_key, [make_answer_row(c, mix_s[c["case_id"]]) for c in mix_cases])
        kp = self._write_json("mix_k.json", mix_key)
        ap = self._write_json("mix_a.json", mix_ans)
        proc = run_cli("compare", "--key", str(kp), "--baseline-answers", str(ap), "--candidate-answers", str(ap))
        self.assertEqual(proc.returncode, 5)
        self.assertFalse(json.loads(proc.stdout)["sets"]["new"]["comparable"])

    def test_dynamic_doc_manifest_exclusions_for_new_and_regression(self):
        # 同一份題庫同時含 new 與 regression（每題不同原件 SHA，其中一題含兩組等價頁組）
        sha_eq1 = doc_sha("dyn-eq1")
        sha_eq2 = doc_sha("dyn-eq2")
        c_new1 = make_case(1401, set_name="new", kind="stated", pages=[1])
        c_new2 = make_case(1402, set_name="new", kind="stated", pages=[2])
        c_new_eq = make_case(
            1403,
            set_name="new",
            kind="stated",
            groups=[
                [{"original_sha256": sha_eq1, "page_number": 3}],
                [{"original_sha256": sha_eq2, "page_number": 4}],
            ],
        )
        c_reg1 = make_case(1404, set_name="regression", kind="stated", pages=[1])
        c_reg2 = make_case(1405, set_name="regression", kind="stated", pages=[2])
        cases = [c_new1, c_new2, c_new_eq, c_reg1, c_reg2]
        key_doc = build_key(cases)

        raw_search = {c["case_id"]: make_search_output(c, c["expected_page_groups"][0]) for c in cases}
        ans_doc = make_answer_doc(key_doc, [make_answer_row(c, raw_search[c["case_id"]]) for c in cases])
        bundle_p = self._write_json("dyn_search.json", make_search_bundle(key_doc, raw_search))

        # 對照表 A：全部原件都在手上（含 c_new_eq 的第一組）
        manifest_a = {
            "d:new1": doc_sha(1401),
            "d:new2": doc_sha(1402),
            "d:eq1": sha_eq1,
            "d:reg1": doc_sha(1404),
            "d:reg2": doc_sha(1405),
        }
        parsed_a = scoring.load_search_outputs(bundle_p, key_doc, ans_doc, doc_manifest=manifest_a)
        sum_a, _ = scoring.score_quiz(key_doc, ans_doc, search_outputs=parsed_a, doc_manifest=manifest_a, top_k=5)
        self.assertEqual(sum_a["sets"]["new"]["retrieval_miss"]["denominator"], 3)
        self.assertEqual(sum_a["sets"]["new"]["answer_miss"]["denominator"], 3)
        self.assertEqual(sum_a["sets"]["regression"]["retrieval_miss"]["denominator"], 2)
        self.assertEqual(sum_a["sets"]["regression"]["answer_miss"]["denominator"], 2)
        self.assertEqual(sum_a["exclusion_warnings"], [])

        # 對照表 B：少列 new2 與 reg2（並把 eq1 換成 eq2 驗證任一等價頁組在手上就算在手上）
        manifest_b = {
            "d:new1": doc_sha(1401),
            "d:eq2": sha_eq2,
            "d:reg1": doc_sha(1404),
        }
        parsed_b = scoring.load_search_outputs(bundle_p, key_doc, ans_doc, doc_manifest=manifest_b)
        sum_b, _ = scoring.score_quiz(key_doc, ans_doc, search_outputs=parsed_b, doc_manifest=manifest_b, top_k=5)
        self.assertEqual(sum_b["sets"]["new"]["retrieval_miss"]["denominator"], 2)
        self.assertEqual(sum_b["sets"]["new"]["retrieval_miss"]["excluded_source_not_on_hand"], 1)
        self.assertEqual(sum_b["sets"]["new"]["answer_miss"]["denominator"], 2)
        self.assertEqual(sum_b["sets"]["new"]["answer_miss"]["excluded_source_not_on_hand"], 1)
        self.assertEqual(sum_b["sets"]["new"]["source_not_on_hand"]["count"], 1)
        self.assertEqual(sum_b["sets"]["regression"]["retrieval_miss"]["denominator"], 1)
        self.assertEqual(sum_b["sets"]["regression"]["retrieval_miss"]["excluded_source_not_on_hand"], 1)
        self.assertEqual(sum_b["sets"]["regression"]["answer_miss"]["denominator"], 1)
        self.assertEqual(sum_b["sets"]["regression"]["answer_miss"]["excluded_source_not_on_hand"], 1)
        self.assertEqual(len(sum_b["exclusion_warnings"]), 2)
        self.assertTrue(any("new:" in w and "原件不在手上" in w for w in sum_b["exclusion_warnings"]))
        self.assertTrue(any("regression:" in w and "原件不在手上" in w for w in sum_b["exclusion_warnings"]))

        # 再從對照表 B 拿掉 eq2 -> new 的排除件數再增加（1 -> 2）
        manifest_c = {"d:new1": doc_sha(1401), "d:reg1": doc_sha(1404)}
        sum_c, _ = scoring.score_quiz(key_doc, ans_doc, search_outputs=parsed_b, doc_manifest=manifest_c, top_k=5)
        self.assertEqual(sum_c["sets"]["new"]["retrieval_miss"]["denominator"], 1)
        self.assertEqual(sum_c["sets"]["new"]["retrieval_miss"]["excluded_source_not_on_hand"], 2)
        self.assertEqual(sum_c["sets"]["new"]["answer_miss"]["denominator"], 1)
        self.assertEqual(sum_c["sets"]["new"]["answer_miss"]["excluded_source_not_on_hand"], 2)

        # thresholds 用 max_source_not_on_hand_count=0 可擋下隱藏漏找
        t_no_excl = {
            "schema": scoring.THRESHOLDS_SCHEMA,
            "approved_by": "test-owner",
            "approved_at": CUTOFF,
            "sets": {"new": {"max_source_not_on_hand_count": 0}},
        }
        proc_excl = self._run_score_cli(key_doc, ans_doc, raw_search, doc_manifest=manifest_b, thresholds_doc=t_no_excl)
        self.assertEqual(proc_excl.returncode, 5)
        self.assertEqual(json.loads(proc_excl.stdout)["threshold_verdict"], "fail")

        # 帶 --search 卻沒給 --doc-manifest 必須拒收並回 doc_manifest_required
        proc_no_m = self._run_score_cli(key_doc, ans_doc, raw_search, omit_manifest=True)
        self.assertEqual(proc_no_m.returncode, 2)
        self.assertEqual(proc_no_m.stderr, "")
        self.assertEqual(json.loads(proc_no_m.stdout)["code"], "doc_manifest_required")

        kp = self._write_json("dyn_k.json", key_doc)
        ap = self._write_json("dyn_a.json", ans_doc)
        proc_val_no_m = run_cli("validate", "--key", str(kp), "--answers", str(ap), "--search", str(bundle_p))
        self.assertEqual(proc_val_no_m.returncode, 2)
        self.assertEqual(proc_val_no_m.stderr, "")
        self.assertEqual(json.loads(proc_val_no_m.stdout)["code"], "doc_manifest_required")

        proc_cmp_no_m = run_cli(
            "compare", "--key", str(kp),
            "--baseline-answers", str(ap), "--candidate-answers", str(ap),
            "--baseline-search", str(bundle_p),
        )
        self.assertEqual(proc_cmp_no_m.returncode, 2)
        self.assertEqual(proc_cmp_no_m.stderr, "")
        self.assertEqual(json.loads(proc_cmp_no_m.stdout)["code"], "doc_manifest_required")

        with self.assertRaises(RelayError) as ctx_api1:
            scoring.load_search_outputs(bundle_p, key_doc, ans_doc)
        self.assertEqual(ctx_api1.exception.code, "doc_manifest_required")
        with self.assertRaises(RelayError) as ctx_api2:
            scoring.score_quiz(key_doc, ans_doc, search_outputs=parsed_a)
        self.assertEqual(ctx_api2.exception.code, "doc_manifest_required")

    def test_round3_minor_fixes(self):
        # Minor 1: 帶 --search 時先驗證 answers，未知 case_id 回 unknown_case_id 而非 internal_error
        c_valid = make_case(1501, set_name="new", kind="stated", pages=[1])
        key_doc = build_key([c_valid])
        s_valid = make_search_output(c_valid, c_valid["expected_page_groups"][0])
        bad_ans = make_answer_doc(key_doc, [
            make_answer_row(c_valid, s_valid),
            {
                "case_id": make_case_id(99998),
                "status": "unknown",
                "citations": [],
                "search_output_sha256": None,
            },
        ])
        proc_unk = self._run_score_cli(key_doc, bad_ans, {c_valid["case_id"]: s_valid})
        self.assertEqual(proc_unk.returncode, 2)
        self.assertEqual(proc_unk.stderr, "")
        self.assertEqual(json.loads(proc_unk.stdout)["code"], "unknown_case_id")

        # Minor 2: 估值／估值.EPS 允許 search_output_sha256=null 並排除於檢索分母外；一般欄位寫 null 必須拒收
        c_val = make_case(1502, set_name="new", kind="stated", field="估值", pages=[4])
        c_eps = make_case(1503, set_name="new", kind="stated", field="估值.EPS", pages=[5])
        c_trn = make_case(1504, set_name="new", kind="stated", field="轉", pages=[2])
        mix_key = build_key([c_val, c_eps, c_trn])
        mix_m = make_manifest_for_key(mix_key)
        s_trn = make_search_output(c_trn, c_trn["expected_page_groups"][0])
        row_val = make_answer_row(c_val, s_trn)
        row_val["search_output_sha256"] = None
        row_eps = make_answer_row(c_eps, s_trn)
        row_eps["search_output_sha256"] = None
        row_trn = make_answer_row(c_trn, s_trn)
        mix_ans = make_answer_doc(mix_key, [row_val, row_eps, row_trn])
        bundle_mix = self._write_json("mix_val_s.json", make_search_bundle(mix_key, {c_trn["case_id"]: s_trn}))
        parsed_mix = scoring.load_search_outputs(bundle_mix, mix_key, mix_ans, doc_manifest=mix_m)
        sum_mix, _ = scoring.score_quiz(mix_key, mix_ans, search_outputs=parsed_mix, doc_manifest=mix_m, top_k=5)
        self.assertEqual(sum_mix["sets"]["new"]["retrieval_miss"]["denominator"], 1)
        self.assertEqual(sum_mix["sets"]["new"]["retrieval_miss"]["excluded_unsupported_field"], 2)
        self.assertEqual(sum_mix["sets"]["new"]["answer_miss"]["denominator"], 3)
        self.assertEqual(sum_mix["sets"]["new"]["answer_miss"]["count"], 0)

        bad_null_trn = copy.deepcopy(row_trn)
        bad_null_trn["search_output_sha256"] = None
        with self.assertRaises(RelayError) as ctx_null:
            scoring.validate_answers(make_answer_doc(mix_key, [row_val, row_eps, bad_null_trn]), mix_key)
        self.assertEqual(ctx_null.exception.code, "answer_search_sha256")

        # Minor 5: os.link 若因檔案系統不支援硬連結等非 FileExistsError 的 OSError 失敗，回 private_link_unsupported 且不留暫存檔
        from unittest import mock
        before_files = set(self.priv.iterdir())
        with mock.patch("relaylib.scoring.os.link", side_effect=PermissionError("operation not permitted")):
            with self.assertRaises(RelayError) as ctx_link:
                scoring.write_private_json(self.priv, "detail.json", {"ok": True})
        self.assertEqual(ctx_link.exception.code, "private_link_unsupported")
        self.assertEqual(set(self.priv.iterdir()), before_files)

    def test_schemas_valid_and_strict(self):
        expected = (
            "quiz-question-v1.schema.json",
            "quiz-key-v1.schema.json",
            "quiz-answer-v1.schema.json",
            "quiz-thresholds-v1.schema.json",
        )
        for name in expected:
            doc = jsjson.loads((SCHEMA_DIR / name).read_bytes())
            self.assertEqual(doc.get("additionalProperties"), False, name)
            self.assertIn("$id", doc)


if __name__ == "__main__":
    unittest.main()
