#!/usr/bin/env python3
"""RAG 第 3 項：漏找率測試與評分指令入口（不連網、不叫 AI、錯誤輸出絕不洩漏答案）。"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from relaylib import jsjson, scoring  # noqa: E402
from relaylib.common import RelayError, write_atomic  # noqa: E402


def _write_public_output(path_str, payload):
    p = Path(path_str)
    if p.is_symlink():
        raise RelayError("output_symlink")
    p.parent.mkdir(parents=True, exist_ok=True)
    write_atomic(p, jsjson.pretty(payload))


def cmd_export_questions(args):
    key_doc = scoring.read_strict_json(args.key)
    questions = scoring.export_questions(key_doc, seed=args.seed)
    if args.out:
        _write_public_output(args.out, questions)
    return questions, 0


def cmd_validate(args):
    key_doc = scoring.read_strict_json(args.key)
    scoring.validate_key(key_doc)

    questions_doc = None
    if args.questions:
        questions_doc = scoring.read_strict_json(args.questions)
        scoring.validate_question_key_pair(questions_doc, key_doc)

    answer_doc = None
    if args.answers:
        answer_doc = scoring.read_strict_json(args.answers)
        scoring.validate_answers(answer_doc, key_doc, questions_doc)

    search_count = 0
    if args.search:
        if not args.doc_manifest:
            raise RelayError("doc_manifest_required")
        search_outputs = scoring.load_search_outputs(
            args.search, key_doc, answer_doc, doc_manifest_path=args.doc_manifest
        )
        search_count = len(search_outputs)
    elif args.doc_manifest:
        scoring.load_doc_manifest(args.doc_manifest)

    if args.thresholds:
        scoring.validate_thresholds(scoring.read_strict_json(args.thresholds))

    return {
        "schema": "relay-quiz-validate/v1",
        "ok": True,
        "cutoff": key_doc["cutoff"],
        "case_count": len(key_doc["cases"]),
        "questions_validated": questions_doc is not None,
        "answers_validated": answer_doc is not None,
        "search_outputs_validated": search_count,
        "thresholds_validated": args.thresholds is not None,
    }, 0


def cmd_score(args):
    key_doc = scoring.read_strict_json(args.key)
    questions_doc = scoring.read_strict_json(args.questions) if args.questions else None
    answer_doc = scoring.read_strict_json(args.answers)
    if args.search and not args.doc_manifest:
        raise RelayError("doc_manifest_required")
    doc_manifest = scoring.load_doc_manifest(args.doc_manifest) if args.doc_manifest else None
    search_outputs = (
        scoring.load_search_outputs(args.search, key_doc, answer_doc, doc_manifest=doc_manifest)
        if args.search
        else None
    )
    thresholds_doc = scoring.read_strict_json(args.thresholds) if args.thresholds else None

    summary, detail_receipt = scoring.score_quiz(
        key_doc,
        answer_doc,
        questions_doc=questions_doc,
        search_outputs=search_outputs,
        doc_manifest=doc_manifest,
        top_k=args.top_k,
        eligible_only=args.eligible_only,
        thresholds_doc=thresholds_doc,
        private_dir=args.private_dir,
        detail_filename=args.detail_name,
    )
    if args.summary_out:
        _write_public_output(args.summary_out, summary)

    if summary["thresholds"] == "not_set":
        # 未設及格線時絕不回 0，避免誤判為通過。
        code = 4
    elif summary["threshold_verdict"] == "pass":
        code = 0
    else:
        code = 5

    out = dict(summary)
    if detail_receipt is not None:
        out["detail_receipt"] = {
            "mode": detail_receipt["mode"],
            "sha256": detail_receipt["sha256"],
        }
    return out, code


def cmd_compare(args):
    key_doc = scoring.read_strict_json(args.key)
    questions_doc = scoring.read_strict_json(args.questions) if args.questions else None
    base_ans = scoring.read_strict_json(args.baseline_answers)
    cand_ans = scoring.read_strict_json(args.candidate_answers)
    if (args.baseline_search or args.candidate_search) and not args.doc_manifest:
        raise RelayError("doc_manifest_required")
    doc_manifest = scoring.load_doc_manifest(args.doc_manifest) if args.doc_manifest else None
    base_search = (
        scoring.load_search_outputs(args.baseline_search, key_doc, base_ans, doc_manifest=doc_manifest)
        if args.baseline_search
        else None
    )
    cand_search = (
        scoring.load_search_outputs(args.candidate_search, key_doc, cand_ans, doc_manifest=doc_manifest)
        if args.candidate_search
        else None
    )

    result = scoring.compare_runs(
        key_doc,
        base_ans,
        cand_ans,
        questions_doc=questions_doc,
        baseline_search_outputs=base_search,
        candidate_search_outputs=cand_search,
        doc_manifest=doc_manifest,
        top_k=args.top_k,
        eligible_only=args.eligible_only,
    )
    if args.out:
        _write_public_output(args.out, result)
    any_comparable = any(s.get("comparable") is True for s in result["sets"].values())
    return result, (0 if any_comparable else 5)


def build_parser():
    top = argparse.ArgumentParser(description=__doc__)
    sub = top.add_subparsers(dest="command", required=True)

    p_exp = sub.add_parser("export-questions", help="從答案檔匯出打散順序且去答案的題目檔")
    p_exp.add_argument("--key", required=True, help="答案檔路徑（relay-quiz-key/v1）")
    p_exp.add_argument("--out", help="題目輸出路徑（不給則印在 stdout）")
    p_exp.add_argument("--seed", type=int, default=None, help="選用打散種子（省略時使用密碼學隨機）")
    p_exp.set_defaults(func=cmd_export_questions)

    p_val = sub.add_parser("validate", help="檢查題目、答案、作答、檢索與及格線格式")
    p_val.add_argument("--key", required=True)
    p_val.add_argument("--questions")
    p_val.add_argument("--answers")
    p_val.add_argument("--search")
    p_val.add_argument("--doc-manifest")
    p_val.add_argument("--thresholds")
    p_val.set_defaults(func=cmd_validate)

    p_score = sub.add_parser("score", help="計算漏找率、硬答率、引文逐字與寫入私有明細")
    p_score.add_argument("--key", required=True, help="答案檔路徑")
    p_score.add_argument("--questions", help="題目檔路徑（可選，提供時嚴格對帳）")
    p_score.add_argument("--answers", required=True, help="作答檔路徑")
    p_score.add_argument("--search", help="檢索輸出束檔或資料夾路徑（relay-search/v1）")
    p_score.add_argument("--doc-manifest", help="doc_id -> original_sha256 對照表（帶 --search 時必填，亦用於動態判定原件是否在手上）")
    p_score.add_argument("--top-k", type=int, default=5, help="檢索前 k 頁（預設 5）")
    p_score.add_argument("--eligible-only", action="store_true", help="只將 eligible=true 且 original=verified 的檢索頁計為命中")
    p_score.add_argument("--thresholds", help="本人核准的外部及格線檔；不寫死於程式")
    p_score.add_argument("--private-dir", required=True, help="非 Git、非 symlink 之私有明細資料夾（0600 寫入）")
    p_score.add_argument("--detail-name", help="明細檔名（預設依截止日與 key_id 雜湊命名）")
    p_score.add_argument("--summary-out", help="摘要 JSON 輸出路徑（只含件數，不含答案或 case_id）")
    p_score.set_defaults(func=cmd_score)

    p_cmp = sub.add_parser("compare", help="比較同題 30 題以上的新舊方法")
    p_cmp.add_argument("--key", required=True)
    p_cmp.add_argument("--questions")
    p_cmp.add_argument("--baseline-answers", required=True)
    p_cmp.add_argument("--candidate-answers", required=True)
    p_cmp.add_argument("--baseline-search")
    p_cmp.add_argument("--candidate-search")
    p_cmp.add_argument("--doc-manifest")
    p_cmp.add_argument("--top-k", type=int, default=5)
    p_cmp.add_argument("--eligible-only", action="store_true", help="只將 eligible=true 且 original=verified 的檢索頁計為命中")
    p_cmp.add_argument("--out")
    p_cmp.set_defaults(func=cmd_compare)

    return top


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        out, exit_code = args.func(args)
    except RelayError as error:
        print(jsjson.pretty({"ok": False, "code": error.code, "detail": error.detail}), end="")
        return 2
    except Exception as error:  # noqa: BLE001 - 僅印例外類別，絕不帶出題目、檔案內容或答案
        print(jsjson.pretty({"ok": False, "code": "internal_error", "detail": type(error).__name__}), end="")
        return 2
    print(jsjson.pretty(out), end="")
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
