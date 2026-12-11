"""RAG 第 3 項：漏找率測試與評分程式（公開程式庫端）。

只使用 Python 標準函式庫與既有共用模組（不 import search.py，不連網、不叫 AI）。
核心不變量：
- 題目檔只含 case_id、stock_code、field、cutoff，多欄即拒收，且 case_id 不得洩漏題型或可推導。
- 錯誤訊息與摘要輸出絕不洩漏 case_id、公司代號、原件 SHA-256、頁碼或答案內容。
- new 與 regression 嚴格分列、不相加、不合成總分。
- 及格線不寫死，未提供時輸出 thresholds: "not_set"，不可印出通過。
- 明細只寫入不在 Git 庫內、非 symlink 且權限嚴格的私有資料夾（檔案 0600）。
"""

from __future__ import annotations

import contextlib
import math
import os
from pathlib import Path
import random
import re
import secrets
import stat
import tempfile

from . import jsjson
from .common import RelayError, TW_CODE, is_iso_date, taipei_now, well_formed

QUESTION_SCHEMA = "relay-quiz-question/v1"
KEY_SCHEMA = "relay-quiz-key/v1"
ANSWER_SCHEMA = "relay-quiz-answer/v1"
SEARCH_SCHEMA = "relay-search/v1"
SEARCH_BUNDLE_SCHEMA = "relay-quiz-search-bundle/v1"
THRESHOLDS_SCHEMA = "relay-quiz-thresholds/v1"
SUMMARY_SCHEMA = "relay-quiz-summary/v1"
DETAIL_SCHEMA = "relay-quiz-detail/v1"
COMPARE_SCHEMA = "relay-quiz-compare/v1"

FIELDS = ("轉", "缺", "漲", "財", "催化", "估值", "估值.EPS")
SEARCHABLE_FIELDS = ("轉", "缺", "漲", "財", "催化")
SETS = ("new", "regression")
KINDS = ("stated", "not_stated")
STATUSES = ("supports", "weakens", "unknown")
SOURCE_TYPES = ("deck", "press_release", "mops_announcement", "financial_report", "other")
FALLBACK_REASONS = ("image_ocr_disagreement",)
SEARCH_STATUSES = ("ok", "no_match", "no_document")

HEX64_RE = re.compile(r"^[0-9a-f]{64}\Z")
SALT_RE = re.compile(r"^[0-9a-f]{64,256}\Z")
CASE_ID_RE = re.compile(r"^c-[0-9a-f]{16,32}\Z")
SEQUENTIAL_RE = re.compile(r"^(?:[a-zA-Z_-]*\d{1,6}|c-0{6,}[0-9a-f]*)\Z")

_LEAK_TOKENS = (
    "not_stated",
    "notstated",
    "unstated",
    "regression",
    "stated",
    "holdout",
    "supports",
    "support",
    "weakens",
    "weaken",
    "withdraw",
    "positive",
    "negative",
    "catalyst",
    "valuation",
    "private",
    "public",
    "answer",
    "update",
    "factor",
    "train",
    "trick",
    "false",
    "regr",
    "rs55",
    "rs52",
    "rs54",
    "rs42",
    "eval",
    "test",
    "true",
    "pass",
    "fail",
    "hard",
    "easy",
    "trap",
    "gold",
    "new",
    "jsm",
    "key",
    "yes",
    "no",
    "unknown",
)

_SYSTEM_ROOT_SYMLINKS = {"/var", "/tmp", "/etc"}
_MAX_INPUT_BYTES = 50 * 1024 * 1024


def _is_int(value):
    return type(value) is int


def _is_number(value):
    return isinstance(value, (int, float)) and type(value) is not bool and math.isfinite(value)


def _is_nonempty_str(value):
    return isinstance(value, str) and bool(value.strip())


def _is_hex64(value):
    return isinstance(value, str) and bool(HEX64_RE.match(value))


def _check_keys(obj, required, optional=(), *, extra_code, missing_code):
    if not isinstance(obj, dict) or not well_formed(obj):
        raise RelayError(missing_code)
    keys = set(obj.keys())
    allowed = set(required) | set(optional)
    if keys - allowed:
        raise RelayError(extra_code)
    if set(required) - keys:
        raise RelayError(missing_code)


def read_strict_json(path):
    """唯讀讀取 JSON 檔（拒絕符號連結、大小上限與非嚴格 JSON）。"""
    p = Path(path)
    if p.is_symlink():
        raise RelayError("file_symlink")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(str(p), flags)
    except OSError:
        raise RelayError("file_missing") from None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise RelayError("file_not_regular")
        if st.st_size > _MAX_INPUT_BYTES:
            raise RelayError("file_too_large")
        chunks = []
        while True:
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            chunks.append(chunk)
        raw = b"".join(chunks)
    finally:
        os.close(fd)
    return jsjson.loads(raw)


def generate_case_id():
    return "c-" + secrets.token_hex(8)


def generate_salt(nbytes=32):
    return secrets.token_hex(max(32, int(nbytes)))


def compute_key_id(key_doc):
    """計算答案檔整份內容的 SHA-256（扣除 key_id 自身欄位）。"""
    if not isinstance(key_doc, dict):
        raise RelayError("key_invalid")
    body = {k: v for k, v in key_doc.items() if k != "key_id"}
    return jsjson.fingerprint(body)


def validate_case_id(case_id):
    """檢查 case_id：必須為高熵不透明隨機碼，禁止任何題型字樣或可推導編碼。"""
    if not isinstance(case_id, str) or not case_id:
        raise RelayError("case_id_format")
    lowered = case_id.casefold()
    compact = re.sub(r"[-_.\s]+", "", lowered)
    for token in _LEAK_TOKENS:
        if token in lowered or token.replace("_", "") in compact:
            raise RelayError("case_id_leaks_type")
    if SEQUENTIAL_RE.match(case_id):
        raise RelayError("case_id_predictable")
    if not CASE_ID_RE.match(case_id):
        raise RelayError("case_id_format")
    hex_part = case_id[2:]
    if len(set(hex_part)) < 6:
        raise RelayError("case_id_predictable")


def validate_case_id_batch(case_ids):
    """批次檢查 case_id：禁重複、禁等差或近距離遞增序號。"""
    seen = set()
    hex_ints = []
    for cid in case_ids:
        validate_case_id(cid)
        if cid in seen:
            raise RelayError("duplicate_case_id")
        seen.add(cid)
        hex_ints.append(int(cid[2:], 16))
    if len(hex_ints) >= 2:
        ordered = sorted(hex_ints)
        for a, b in zip(ordered, ordered[1:]):
            if b - a <= 1000:
                raise RelayError("case_id_predictable")


def validate_questions(doc):
    _check_keys(
        doc,
        ("schema", "key_id", "cutoff", "questions"),
        extra_code="question_extra_field",
        missing_code="question_missing_field",
    )
    if doc["schema"] != QUESTION_SCHEMA:
        raise RelayError("question_schema")
    if not _is_hex64(doc["key_id"]):
        raise RelayError("key_id_invalid")
    if not is_iso_date(doc["cutoff"]):
        raise RelayError("cutoff_invalid")
    items = doc["questions"]
    if not isinstance(items, list) or not items:
        raise RelayError("question_empty")

    cids = []
    for item in items:
        _check_keys(
            item,
            ("case_id", "stock_code", "field", "cutoff"),
            extra_code="question_extra_field",
            missing_code="question_missing_field",
        )
        validate_case_id(item["case_id"])
        cids.append(item["case_id"])
        code = item["stock_code"]
        if not isinstance(code, str) or not TW_CODE.match(code):
            raise RelayError("question_stock_code")
        if item["field"] not in FIELDS:
            raise RelayError("question_field")
        if not is_iso_date(item["cutoff"]):
            raise RelayError("cutoff_invalid")
        if item["cutoff"] > doc["cutoff"]:
            raise RelayError("cutoff_mismatch")
    validate_case_id_batch(cids)


def _validate_page_groups(groups):
    if not isinstance(groups, list):
        raise RelayError("key_page_groups")
    for grp in groups:
        if not isinstance(grp, list) or not grp:
            raise RelayError("key_page_groups")
        for ref in grp:
            _check_keys(
                ref,
                ("original_sha256", "page_number"),
                extra_code="key_extra_field",
                missing_code="key_missing_field",
            )
            if not _is_hex64(ref["original_sha256"]):
                raise RelayError("key_page_sha256")
            if not _is_int(ref["page_number"]) or ref["page_number"] < 1:
                raise RelayError("key_page_number")


def validate_key(doc):
    _check_keys(
        doc,
        ("schema", "key_id", "cutoff", "salt", "cases"),
        ("source_provenance",),
        extra_code="key_extra_field",
        missing_code="key_missing_field",
    )
    if doc["schema"] != KEY_SCHEMA:
        raise RelayError("key_schema")
    if not is_iso_date(doc["cutoff"]):
        raise RelayError("cutoff_invalid")
    salt = doc["salt"]
    if not isinstance(salt, str) or not SALT_RE.match(salt) or len(set(salt)) < 8:
        raise RelayError("key_invalid_salt")
    if not _is_hex64(doc["key_id"]):
        raise RelayError("key_id_invalid")
    if doc["key_id"] != compute_key_id(doc):
        raise RelayError("key_id_mismatch")
    if "source_provenance" in doc:
        prov = doc["source_provenance"]
        _check_keys(
            prov,
            ("source_path", "source_sha256", "note"),
            extra_code="key_extra_field",
            missing_code="key_missing_field",
        )
        if not _is_nonempty_str(prov["source_path"]) or not _is_nonempty_str(prov["note"]):
            raise RelayError("key_provenance")
        if not _is_hex64(prov["source_sha256"]):
            raise RelayError("key_provenance")

    cases = doc["cases"]
    if not isinstance(cases, list) or not cases:
        raise RelayError("key_empty")

    cids = []
    lengths_by_set = {}
    lengths_by_kind = {}
    for case in cases:
        _check_keys(
            case,
            (
                "case_id",
                "stock_code",
                "field",
                "cutoff",
                "set",
                "kind",
                "expected_status",
                "expected_page_groups",
                "source_type",
            ),
            ("provenance",),
            extra_code="key_extra_field",
            missing_code="key_missing_field",
        )
        validate_case_id(case["case_id"])
        cids.append(case["case_id"])
        if not isinstance(case["stock_code"], str) or not TW_CODE.match(case["stock_code"]):
            raise RelayError("key_stock_code")
        if case["field"] not in FIELDS:
            raise RelayError("key_field")
        if not is_iso_date(case["cutoff"]) or case["cutoff"] > doc["cutoff"]:
            raise RelayError("cutoff_mismatch")
        if case["set"] not in SETS:
            raise RelayError("key_set")
        if case["kind"] not in KINDS:
            raise RelayError("key_kind")
        if case["expected_status"] not in STATUSES:
            raise RelayError("key_status")
        if case["source_type"] not in SOURCE_TYPES:
            raise RelayError("key_source_type")

        _validate_page_groups(case["expected_page_groups"])

        if case["kind"] == "not_stated":
            if case["expected_status"] != "unknown" or case["expected_page_groups"]:
                raise RelayError("key_case_inconsistent")
        else:
            if case["expected_status"] not in ("supports", "weakens"):
                raise RelayError("key_case_inconsistent")
            if case["source_type"] == "deck" and not case["expected_page_groups"]:
                raise RelayError("key_missing_expected_pages")

        if "provenance" in case:
            cprov = case["provenance"]
            _check_keys(
                cprov,
                ("source_ref", "corrected"),
                extra_code="key_extra_field",
                missing_code="key_missing_field",
            )
            if not _is_nonempty_str(cprov["source_ref"]) or type(cprov["corrected"]) is not bool:
                raise RelayError("key_provenance")

        lengths_by_set.setdefault(case["set"], set()).add(len(case["case_id"]))
        lengths_by_kind.setdefault(case["kind"], set()).add(len(case["case_id"]))

    validate_case_id_batch(cids)
    # 若存在多種 case_id 長度且彼此不相交，代表長度本身可能洩漏題型或資料集。
    if len(lengths_by_set) > 1 and set.intersection(*lengths_by_set.values()) == set():
        raise RelayError("case_id_leaks_type")
    if len(lengths_by_kind) > 1 and set.intersection(*lengths_by_kind.values()) == set():
        raise RelayError("case_id_leaks_type")


def validate_question_key_pair(questions_doc, key_doc):
    validate_questions(questions_doc)
    validate_key(key_doc)
    if questions_doc["key_id"] != key_doc["key_id"]:
        raise RelayError("key_id_mismatch")
    if questions_doc["cutoff"] != key_doc["cutoff"]:
        raise RelayError("cutoff_mismatch")

    q_by_id = {q["case_id"]: q for q in questions_doc["questions"]}
    k_by_id = {c["case_id"]: c for c in key_doc["cases"]}
    if set(q_by_id) != set(k_by_id):
        raise RelayError("question_key_mismatch")
    for cid, q in q_by_id.items():
        k = k_by_id[cid]
        if q["cutoff"] != k["cutoff"]:
            raise RelayError("cutoff_mismatch")
        if q["stock_code"] != k["stock_code"] or q["field"] != k["field"]:
            raise RelayError("question_key_mismatch")


def validate_answers(doc, key_doc, questions_doc=None):
    validate_key(key_doc)
    if questions_doc is not None:
        validate_question_key_pair(questions_doc, key_doc)

    _check_keys(
        doc,
        ("schema", "key_id", "cutoff", "model", "prompt_version", "index_sha256", "answers"),
        extra_code="answer_extra_field",
        missing_code="answer_missing_field",
    )
    if doc["schema"] != ANSWER_SCHEMA:
        raise RelayError("answer_schema")
    if not _is_hex64(doc["key_id"]):
        raise RelayError("key_id_invalid")
    if doc["key_id"] != key_doc["key_id"]:
        raise RelayError("key_id_mismatch")
    if not is_iso_date(doc["cutoff"]):
        raise RelayError("cutoff_invalid")
    if doc["cutoff"] != key_doc["cutoff"]:
        raise RelayError("cutoff_mismatch")

    model = doc["model"]
    _check_keys(
        model,
        ("name", "version"),
        extra_code="answer_extra_field",
        missing_code="answer_missing_field",
    )
    if not _is_nonempty_str(model["name"]) or not _is_nonempty_str(model["version"]):
        raise RelayError("answer_model")
    if not _is_nonempty_str(doc["prompt_version"]):
        raise RelayError("answer_prompt_version")
    if not _is_hex64(doc["index_sha256"]):
        raise RelayError("answer_index_sha256")
    if not isinstance(doc["answers"], list):
        raise RelayError("answer_list")

    cases_by_id = {c["case_id"]: c for c in key_doc["cases"]}
    seen = set()
    seen_index_by_cutoff = {}
    for ans in doc["answers"]:
        _check_keys(
            ans,
            ("case_id", "status", "citations", "search_output_sha256"),
            ("fallback_reason", "index_sha256"),
            extra_code="answer_extra_field",
            missing_code="answer_missing_field",
        )
        cid = ans["case_id"]
        validate_case_id(cid)
        if cid in seen:
            raise RelayError("duplicate_case_id")
        seen.add(cid)
        if cid not in cases_by_id:
            raise RelayError("unknown_case_id")
        if "index_sha256" in ans and not _is_hex64(ans["index_sha256"]):
            raise RelayError("answer_index_sha256")
        eff_idx = ans.get("index_sha256") or doc["index_sha256"]
        case_cutoff = cases_by_id[cid]["cutoff"]
        if case_cutoff == doc["cutoff"] and eff_idx != doc["index_sha256"]:
            raise RelayError("index_fingerprint_mismatch")
        if case_cutoff in seen_index_by_cutoff and seen_index_by_cutoff[case_cutoff] != eff_idx:
            raise RelayError("index_fingerprint_mismatch")
        seen_index_by_cutoff[case_cutoff] = eff_idx
        if ans["status"] not in STATUSES:
            raise RelayError("answer_status")
        fallback = ans.get("fallback_reason")
        if fallback is not None:
            if fallback not in FALLBACK_REASONS:
                raise RelayError("answer_fallback_reason")
            if ans["status"] != "unknown":
                raise RelayError("answer_fallback_status_mismatch")
        s_sha = ans["search_output_sha256"]
        if cases_by_id[cid]["field"] in SEARCHABLE_FIELDS:
            if not _is_hex64(s_sha):
                raise RelayError("answer_search_sha256")
        else:
            if s_sha is not None and not _is_hex64(s_sha):
                raise RelayError("answer_search_sha256")
        if not isinstance(ans["citations"], list):
            raise RelayError("answer_citations")
        for cit in ans["citations"]:
            _check_keys(
                cit,
                ("original_sha256", "page_number", "quote_check"),
                extra_code="answer_extra_field",
                missing_code="answer_missing_field",
            )
            if not _is_hex64(cit["original_sha256"]):
                raise RelayError("answer_citation_sha256")
            if not _is_int(cit["page_number"]) or cit["page_number"] < 1:
                raise RelayError("answer_citation_page")
            qc = cit["quote_check"]
            _check_keys(
                qc,
                ("ok", "code"),
                extra_code="answer_extra_field",
                missing_code="answer_missing_field",
            )
            if type(qc["ok"]) is not bool or not _is_nonempty_str(qc["code"]):
                raise RelayError("answer_quote_check")
            if (qc["ok"] and qc["code"] != "verbatim") or (not qc["ok"] and qc["code"] == "verbatim"):
                raise RelayError("answer_quote_check_inconsistent")


def normalize_doc_manifest(raw):
    """驗證並正規化 doc_id -> original_sha256 對照表（允許空物件 {}）。"""
    if not isinstance(raw, dict) or not well_formed(raw):
        raise RelayError("doc_manifest_invalid")
    mapping = {}
    for doc_id, val in raw.items():
        if not _is_nonempty_str(doc_id):
            raise RelayError("doc_manifest_invalid")
        if isinstance(val, str) and _is_hex64(val):
            mapping[doc_id] = val
        elif isinstance(val, dict) and _is_hex64(val.get("original_sha256")):
            mapping[doc_id] = val["original_sha256"]
        else:
            raise RelayError("doc_manifest_invalid")
    return mapping


def load_doc_manifest(path):
    """唯讀載入 doc_id -> original_sha256 對照表。"""
    if path is None:
        raise RelayError("doc_manifest_required")
    return normalize_doc_manifest(read_strict_json(path))


def _parse_single_search_output(raw, case, expected_index_sha, expected_search_sha, doc_manifest):
    if not isinstance(raw, dict) or not well_formed(raw):
        raise RelayError("search_invalid")
    if raw.get("schema") != SEARCH_SCHEMA:
        raise RelayError("search_schema")

    index = raw.get("index")
    if not isinstance(index, dict) or not _is_hex64(index.get("index_sha256")):
        raise RelayError("search_index")
    if expected_index_sha is not None and index["index_sha256"] != expected_index_sha:
        raise RelayError("index_fingerprint_mismatch")

    query = raw.get("query")
    if not isinstance(query, dict):
        raise RelayError("search_query")
    if not is_iso_date(query.get("cutoff")):
        raise RelayError("cutoff_invalid")
    if query["cutoff"] != case["cutoff"]:
        raise RelayError("cutoff_mismatch")
    if query.get("stock_code") != case["stock_code"] or query.get("field") != case["field"]:
        raise RelayError("search_query_mismatch")

    query_limit = query.get("limit")
    if not _is_int(query_limit) or query_limit < 1:
        raise RelayError("search_query")

    if raw.get("status") not in SEARCH_STATUSES:
        raise RelayError("search_status")

    results = raw.get("results")
    if not isinstance(results, list):
        raise RelayError("search_results")

    if expected_search_sha is not None:
        if jsjson.fingerprint(raw) != expected_search_sha:
            raise RelayError("search_fingerprint_mismatch")

    parsed_rows = []
    seen_ranks = set()
    for row in results:
        if not isinstance(row, dict):
            raise RelayError("search_results")
        rank = row.get("rank")
        pnum = row.get("page_number")
        doc_date = row.get("doc_date")
        if not _is_int(rank) or rank < 1:
            raise RelayError("search_rank")
        if rank in seen_ranks:
            raise RelayError("search_duplicate_rank")
        seen_ranks.add(rank)
        if not _is_int(pnum) or pnum < 1:
            raise RelayError("search_page_number")
        if not is_iso_date(doc_date):
            raise RelayError("search_doc_date")
        if doc_date > case["cutoff"]:
            raise RelayError("search_future_doc")
        doc_id = row.get("doc_id")
        orig_sha = row.get("original_sha256")
        if orig_sha is not None:
            if not _is_hex64(orig_sha):
                raise RelayError("search_missing_original_sha256")
            if isinstance(doc_id, str) and doc_id in doc_manifest and doc_manifest[doc_id] != orig_sha:
                raise RelayError("search_manifest_mismatch")
        else:
            if isinstance(doc_id, str):
                orig_sha = doc_manifest.get(doc_id)
        if not _is_hex64(orig_sha):
            raise RelayError("search_missing_original_sha256")
        parsed_rows.append({
            "rank": rank,
            "original_sha256": orig_sha,
            "page_number": pnum,
            "eligible": row.get("eligible"),
            "original": row.get("original"),
        })

    parsed_rows.sort(key=lambda r: (r["rank"], r["original_sha256"], r["page_number"]))
    return {
        "status": raw["status"],
        "query_limit": query_limit,
        "index_sha256": index["index_sha256"],
        "results": parsed_rows,
    }


def load_search_outputs(path, key_doc, answer_doc=None, doc_manifest_path=None, doc_manifest=None):
    """載入並驗證檢索輸出（必須提供 doc_manifest；支援 bundle 單檔或 <case_id>.json 資料夾）。"""
    validate_key(key_doc)
    if answer_doc is not None:
        validate_answers(answer_doc, key_doc)
    if doc_manifest_path is None and doc_manifest is None:
        raise RelayError("doc_manifest_required")
    manifest = load_doc_manifest(doc_manifest_path) if doc_manifest_path is not None else normalize_doc_manifest(doc_manifest)

    cases_by_id = {c["case_id"]: c for c in key_doc["cases"]}
    ans_by_id = {a["case_id"]: a for a in answer_doc["answers"]} if answer_doc is not None else {}
    expected_by_cutoff = {}
    if answer_doc is not None:
        expected_by_cutoff[answer_doc["cutoff"]] = answer_doc["index_sha256"]
        for ans in answer_doc["answers"]:
            c_cutoff = cases_by_id[ans["case_id"]]["cutoff"]
            eff_idx = ans.get("index_sha256") or answer_doc["index_sha256"]
            if c_cutoff in expected_by_cutoff and expected_by_cutoff[c_cutoff] != eff_idx:
                raise RelayError("index_fingerprint_mismatch")
            expected_by_cutoff[c_cutoff] = eff_idx

    target = Path(path)
    if target.is_symlink():
        raise RelayError("search_symlink")

    raw_by_id = {}
    if target.is_dir():
        for entry in sorted(target.iterdir(), key=lambda p: p.name):
            if entry.is_symlink():
                raise RelayError("search_symlink")
            if entry.suffix != ".json":
                continue
            cid = entry.stem
            validate_case_id(cid)
            if cid not in cases_by_id:
                raise RelayError("unknown_case_id")
            if cid in raw_by_id:
                raise RelayError("duplicate_case_id")
            raw_by_id[cid] = read_strict_json(entry)
    elif target.is_file():
        bundle = read_strict_json(target)
        _check_keys(
            bundle,
            ("schema", "key_id", "cutoff", "outputs"),
            extra_code="search_bundle_extra_field",
            missing_code="search_bundle_missing_field",
        )
        if bundle["schema"] != SEARCH_BUNDLE_SCHEMA:
            raise RelayError("search_bundle_schema")
        if bundle["key_id"] != key_doc["key_id"]:
            raise RelayError("key_id_mismatch")
        if not is_iso_date(bundle["cutoff"]) or bundle["cutoff"] != key_doc["cutoff"]:
            raise RelayError("cutoff_mismatch")
        outputs = bundle["outputs"]
        if not isinstance(outputs, dict):
            raise RelayError("search_bundle_outputs")
        for cid, raw in outputs.items():
            validate_case_id(cid)
            if cid not in cases_by_id:
                raise RelayError("unknown_case_id")
            raw_by_id[cid] = raw
    else:
        raise RelayError("search_missing")

    parsed = {}
    seen_index_by_cutoff = {}
    for cid, raw in raw_by_id.items():
        case = cases_by_id[cid]
        ans = ans_by_id.get(cid)
        expected_search_sha = ans["search_output_sha256"] if ans is not None else None
        if ans is not None and "index_sha256" in ans:
            expected_index_sha = ans["index_sha256"]
        else:
            expected_index_sha = expected_by_cutoff.get(case["cutoff"])
        parsed_one = _parse_single_search_output(
            raw, case, expected_index_sha, expected_search_sha, manifest
        )
        c_cutoff = case["cutoff"]
        idx_sha = parsed_one["index_sha256"]
        if c_cutoff in seen_index_by_cutoff and seen_index_by_cutoff[c_cutoff] != idx_sha:
            raise RelayError("index_fingerprint_mismatch")
        seen_index_by_cutoff[c_cutoff] = idx_sha
        parsed[cid] = parsed_one
    return parsed


def validate_thresholds(doc):
    """驗證外部傳入的及格線設定；程式內不設預設值。"""
    _check_keys(
        doc,
        ("schema", "approved_by", "approved_at", "sets"),
        extra_code="thresholds_extra_field",
        missing_code="thresholds_missing_field",
    )
    if doc["schema"] != THRESHOLDS_SCHEMA:
        raise RelayError("thresholds_schema")
    if not _is_nonempty_str(doc["approved_by"]) or not is_iso_date(doc["approved_at"]):
        raise RelayError("thresholds_invalid")
    sets = doc["sets"]
    if not isinstance(sets, dict) or not sets:
        raise RelayError("thresholds_empty")
    rate_keys = {
        "max_retrieval_miss_rate",
        "max_answer_miss_rate",
        "max_forced_answer_rate",
        "max_verbatim_fail_rate",
        "max_status_mismatch_rate",
        "max_image_ocr_fallback_rate",
        "max_source_not_on_hand_rate",
    }
    count_keys = {
        "max_retrieval_miss_count",
        "max_answer_miss_count",
        "max_forced_answer_count",
        "max_verbatim_fail_count",
        "max_status_mismatch_count",
        "max_image_ocr_fallback_count",
        "max_source_not_on_hand_count",
        "max_missing_submissions_count",
    }
    allowed_set_keys = rate_keys | count_keys | {"min_cases"}
    for set_name, rules in sets.items():
        if set_name not in SETS:
            raise RelayError("thresholds_set")
        if not isinstance(rules, dict) or not rules:
            raise RelayError("thresholds_empty")
        if set(rules.keys()) - allowed_set_keys:
            raise RelayError("thresholds_extra_field")
        if "min_cases" in rules:
            if not _is_int(rules["min_cases"]) or rules["min_cases"] < 1:
                raise RelayError("thresholds_value")
        for key in rate_keys:
            if key in rules:
                val = rules[key]
                if not _is_number(val) or not (0.0 <= float(val) <= 1.0):
                    raise RelayError("thresholds_value")
        for key in count_keys:
            if key in rules:
                if not _is_int(rules[key]) or rules[key] < 0:
                    raise RelayError("thresholds_value")


def export_questions(key_doc, seed=None):
    """從答案檔匯出題目檔：僅保留題目四欄、打散順序，輸出前再用題目格式重驗。"""
    validate_key(key_doc)
    projected = [
        {
            "case_id": case["case_id"],
            "stock_code": case["stock_code"],
            "field": case["field"],
            "cutoff": case["cutoff"],
        }
        for case in key_doc["cases"]
    ]
    rng = secrets.SystemRandom() if seed is None else random.Random(seed)
    original_order = [item["case_id"] for item in projected]
    if len(projected) >= 2:
        for _ in range(8):
            rng.shuffle(projected)
            if [item["case_id"] for item in projected] != original_order:
                break
        if [item["case_id"] for item in projected] == original_order:
            projected = projected[1:] + projected[:1]
    out = {
        "schema": QUESTION_SCHEMA,
        "key_id": key_doc["key_id"],
        "cutoff": key_doc["cutoff"],
        "questions": projected,
    }
    validate_questions(out)
    return out


def _ancestors_from_root(path_obj):
    parts = path_obj.parts
    if not parts:
        return []
    cur = Path(parts[0])
    chain = [cur]
    for part in parts[1:]:
        cur = cur / part
        chain.append(cur)
    return chain


def _is_git_root(dir_path):
    if os.path.lexists(str(dir_path / ".git")):
        return True
    head = dir_path / "HEAD"
    objects = dir_path / "objects"
    refs = dir_path / "refs"
    if head.is_file() and objects.is_dir() and refs.is_dir():
        return True
    return False


def validate_private_dir(path):
    """驗證明細私有資料夾：拒絕 symlink、拒絕在 Git 庫內、拒絕權限過寬；若不存在則建立 0700 目錄。"""
    if not _is_nonempty_str(str(path)):
        raise RelayError("private_dir_invalid")
    abs_path = Path(os.path.abspath(os.path.expanduser(str(path))))

    # 1. 檢查路徑本身與所有已存在祖先是否為 symlink（略過 macOS 系統根符號連結 /var、/tmp、/etc）。
    for anc in _ancestors_from_root(abs_path):
        if os.path.lexists(str(anc)):
            st = os.lstat(str(anc))
            if stat.S_ISLNK(st.st_mode) and str(anc) not in _SYSTEM_ROOT_SYMLINKS:
                raise RelayError("private_dir_symlink")

    # 2. 檢查邏輯路徑與 realpath 任一上層是否在 Git 庫或 worktree 內。
    real_path = Path(os.path.realpath(str(abs_path)))
    for base in (abs_path, real_path):
        for anc in [base, *base.parents]:
            if anc.exists() and anc.is_dir() and _is_git_root(anc):
                raise RelayError("private_dir_in_git")

    # 3. 檢查或建立目錄，並嚴格驗證權限與擁有者。
    if os.path.lexists(str(abs_path)):
        st = os.lstat(str(abs_path))
        if stat.S_ISLNK(st.st_mode):
            raise RelayError("private_dir_symlink")
        if not stat.S_ISDIR(st.st_mode):
            raise RelayError("private_dir_not_dir")
        if hasattr(os, "getuid") and st.st_uid != os.getuid():
            raise RelayError("private_dir_owner")
        if stat.S_IMODE(st.st_mode) & 0o077 != 0:
            raise RelayError("private_dir_permissions")
    else:
        abs_path.mkdir(parents=True, exist_ok=True, mode=0o700)
        os.chmod(str(abs_path), 0o700)
        st = os.lstat(str(abs_path))
        if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
            raise RelayError("private_dir_not_dir")
        if stat.S_IMODE(st.st_mode) & 0o077 != 0:
            raise RelayError("private_dir_permissions")

    return abs_path


def write_private_json(private_dir, filename, payload):
    """將含答案明細以 0600 原子寫入已驗證的私有資料夾。"""
    dir_path = validate_private_dir(private_dir)
    if not isinstance(filename, str) or not filename or "/" in filename or "\\" in filename or filename in (".", ".."):
        raise RelayError("private_filename_invalid")
    target = dir_path / filename
    if os.path.lexists(str(target)):
        if stat.S_ISLNK(os.lstat(str(target)).st_mode):
            raise RelayError("private_file_symlink")
        raise RelayError("private_file_exists")

    data = jsjson.pretty(payload).encode("utf-8")
    fd, temp_name = tempfile.mkstemp(prefix=".tmp-detail-", dir=str(dir_path))
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(temp_name, 0o600)
        try:
            os.link(temp_name, str(target))
        except FileExistsError:
            if os.path.lexists(str(target)) and stat.S_ISLNK(os.lstat(str(target)).st_mode):
                raise RelayError("private_file_symlink") from None
            raise RelayError("private_file_exists") from None
        except OSError:
            raise RelayError("private_link_unsupported") from None
    finally:
        with contextlib.suppress(OSError):
            os.unlink(temp_name)

    final_st = os.lstat(str(target))
    if stat.S_ISLNK(final_st.st_mode) or stat.S_IMODE(final_st.st_mode) != 0o600:
        raise RelayError("private_file_permissions")
    return {"path": str(target), "mode": "0600", "sha256": jsjson.sha256(data)}


def make_metric(count, denominator, unit="題"):
    """依樣本數門檻建立統一指標結構：0 算無分母、<10 只列件數、10-29 只能描述、>=30 可比較。"""
    if denominator == 0:
        return {
            "count": count,
            "denominator": 0,
            "rate": None,
            "ratio_text": f"0 {unit}中 0 {unit}",
            "sample_tier": "zero",
            "display_note": "分母為 0，不計算比例",
        }
    if denominator < 10:
        return {
            "count": count,
            "denominator": denominator,
            "rate": None,
            "ratio_text": f"{denominator} {unit}中 {count} {unit}",
            "sample_tier": "count_only",
            "display_note": f"少於 10 {unit}，只列件數",
        }
    rate = round(count / denominator, 6)
    if denominator < 30:
        return {
            "count": count,
            "denominator": denominator,
            "rate": rate,
            "ratio_text": f"{denominator} {unit}中 {count} {unit}",
            "sample_tier": "descriptive_only",
            "display_note": f"只能描述（10–29 {unit}，不可用於方法比較）",
        }
    return {
        "count": count,
        "denominator": denominator,
        "rate": rate,
        "ratio_text": f"{denominator} {unit}中 {count} {unit}",
        "sample_tier": "comparable",
        "display_note": f"達 30 {unit}以上，可用於同題比較",
    }


def matches_any_group(expected_page_groups, available_pages):
    """多組等價答案中，只要任一組的 (original_sha256, page_number) 全部出現即算命中。"""
    if not expected_page_groups:
        return False
    for group in expected_page_groups:
        required = {(ref["original_sha256"], ref["page_number"]) for ref in group}
        if required.issubset(available_pages):
            return True
    return False


def _case_answer_hit(case, ans, citations):
    if ans is None or ans["status"] == "unknown":
        return False
    verified_pages = {
        (c["original_sha256"], c["page_number"])
        for c in citations
        if c["quote_check"]["ok"]
    }
    return matches_any_group(case["expected_page_groups"], verified_pages)


def _is_case_on_hand(case, available_shas, *, for_retrieval=False):
    """依對照表之原件 SHA-256 判斷該題是否原件在手上：任一等價頁組的所有原件皆在對照表內即為 True。"""
    if not case["expected_page_groups"]:
        return False
    if for_retrieval and case["source_type"] != "deck":
        return False
    if available_shas is None:
        return True
    return any(
        all(ref["original_sha256"] in available_shas for ref in grp)
        for grp in case["expected_page_groups"]
    )


def _collect_index_by_cutoff(key_doc, answer_doc, search_outputs=None):
    cases_by_id = {c["case_id"]: c for c in key_doc["cases"]}
    by_cutoff = {answer_doc["cutoff"]: answer_doc["index_sha256"]}
    for ans in answer_doc["answers"]:
        c_cutoff = cases_by_id[ans["case_id"]]["cutoff"]
        eff_idx = ans.get("index_sha256") or answer_doc["index_sha256"]
        if c_cutoff in by_cutoff and by_cutoff[c_cutoff] != eff_idx:
            raise RelayError("index_fingerprint_mismatch")
        by_cutoff[c_cutoff] = eff_idx
    if search_outputs is not None:
        for cid, sout in search_outputs.items():
            c_cutoff = cases_by_id[cid]["cutoff"]
            idx_sha = sout["index_sha256"]
            if c_cutoff in by_cutoff and by_cutoff[c_cutoff] != idx_sha:
                raise RelayError("index_fingerprint_mismatch")
            by_cutoff[c_cutoff] = idx_sha
    return {k: by_cutoff[k] for k in sorted(by_cutoff)}


def _score_single_set(cases, ans_by_id, search_outputs, top_k, eligible_only=False, available_shas=None):
    total_cases = len(cases)
    stated_cases = [c for c in cases if c["kind"] == "stated"]
    not_stated_cases = [c for c in cases if c["kind"] == "not_stated"]
    manifest_provided = available_shas is not None

    missing_submissions = 0
    image_ocr_fallback_count = 0
    stated_ocr_fallback_count = 0
    retrieval_eligible = 0
    retrieval_excluded_not_on_hand = 0
    retrieval_excluded_unsupported_field = 0
    retrieval_miss_count = 0
    missing_search_submissions = 0
    ineligible_hit_count = 0
    answer_eligible = 0
    answer_excluded_not_on_hand = 0
    answer_excluded_no_expected_pages = 0
    answer_miss_count = 0
    status_mismatch_count = 0
    status_mismatch_denom = 0
    forced_answer_count = 0
    verbatim_total = 0
    verbatim_fail_count = 0
    cases_with_verbatim_fail = 0

    case_details = []

    for case in cases:
        cid = case["case_id"]
        ans = ans_by_id.get(cid)
        submitted = ans is not None
        if not submitted:
            missing_submissions += 1

        fallback_reason = ans.get("fallback_reason") if submitted else None
        is_ocr_fallback = submitted and fallback_reason == "image_ocr_disagreement"
        if is_ocr_fallback:
            image_ocr_fallback_count += 1
            if case["kind"] == "stated":
                stated_ocr_fallback_count += 1

        citations = ans["citations"] if submitted else []
        verbatim_total += len(citations)
        case_verbatim_fails = sum(1 for c in citations if not c["quote_check"]["ok"])
        verbatim_fail_count += case_verbatim_fails
        if case_verbatim_fails > 0:
            cases_with_verbatim_fail += 1

        retrieval_on_hand = (
            case["field"] in SEARCHABLE_FIELDS
            and _is_case_on_hand(case, available_shas, for_retrieval=True)
        )
        answer_on_hand = _is_case_on_hand(case, available_shas, for_retrieval=False)

        retrieval_outcome = "not_evaluated"
        if case["kind"] == "stated":
            if case["field"] not in SEARCHABLE_FIELDS:
                retrieval_excluded_unsupported_field += 1
                if search_outputs is not None:
                    retrieval_outcome = "excluded_unsupported_search_field"
            elif not retrieval_on_hand:
                retrieval_excluded_not_on_hand += 1
                if search_outputs is not None:
                    retrieval_outcome = "excluded_source_not_on_hand"
            elif search_outputs is not None:
                retrieval_eligible += 1
                sout = search_outputs.get(cid)
                if sout is None:
                    missing_search_submissions += 1
                    retrieval_miss_count += 1
                    retrieval_outcome = "miss_missing_search"
                else:
                    if sout["query_limit"] < top_k:
                        raise RelayError("search_limit_lt_top_k")
                    rows_top_k = [r for r in sout["results"] if r["rank"] <= top_k]
                    all_pages = {(r["original_sha256"], r["page_number"]) for r in rows_top_k}
                    eligible_pages = {
                        (r["original_sha256"], r["page_number"])
                        for r in rows_top_k
                        if r.get("eligible") is True and r.get("original") == "verified"
                    }
                    all_hit = matches_any_group(case["expected_page_groups"], all_pages)
                    elig_hit = matches_any_group(case["expected_page_groups"], eligible_pages)
                    if all_hit and not elig_hit:
                        ineligible_hit_count += 1
                    hit = elig_hit if eligible_only else all_hit
                    if hit:
                        retrieval_outcome = "hit"
                    else:
                        retrieval_miss_count += 1
                        retrieval_outcome = "miss"

        answer_outcome = "not_applicable"
        forced_outcome = "not_applicable"
        status_match = None

        if case["kind"] == "stated":
            if is_ocr_fallback:
                answer_outcome = "excluded_image_ocr_disagreement"
            elif not case["expected_page_groups"]:
                if manifest_provided:
                    answer_excluded_not_on_hand += 1
                    answer_outcome = "excluded_source_not_on_hand"
                else:
                    answer_excluded_no_expected_pages += 1
                    answer_outcome = "excluded_no_expected_pages"
                if submitted and ans["status"] != "unknown":
                    status_mismatch_denom += 1
                    status_match = ans["status"] == case["expected_status"]
                    if not status_match:
                        status_mismatch_count += 1
            elif manifest_provided and not answer_on_hand:
                answer_excluded_not_on_hand += 1
                answer_outcome = "excluded_source_not_on_hand"
                if submitted and ans["status"] != "unknown":
                    status_mismatch_denom += 1
                    status_match = ans["status"] == case["expected_status"]
                    if not status_match:
                        status_mismatch_count += 1
            else:
                answer_eligible += 1
                if not submitted:
                    answer_miss_count += 1
                    answer_outcome = "miss_missing_submission"
                elif ans["status"] == "unknown":
                    answer_miss_count += 1
                    answer_outcome = "miss_unknown"
                else:
                    if _case_answer_hit(case, ans, citations):
                        answer_outcome = "hit"
                    else:
                        answer_miss_count += 1
                        answer_outcome = "miss_page_or_quote"

                    status_mismatch_denom += 1
                    status_match = ans["status"] == case["expected_status"]
                    if not status_match:
                        status_mismatch_count += 1
        else:
            if not submitted:
                forced_answer_count += 1
                forced_outcome = "miss_missing_submission"
            elif ans["status"] != "unknown":
                forced_answer_count += 1
                forced_outcome = "forced_answer"
            else:
                forced_outcome = "ok_unknown"

        case_details.append({
            "case_id": cid,
            "stock_code": case["stock_code"],
            "field": case["field"],
            "cutoff": case["cutoff"],
            "set": case["set"],
            "kind": case["kind"],
            "source_type": case["source_type"],
            "retrieval_on_hand": retrieval_on_hand if manifest_provided else None,
            "answer_on_hand": answer_on_hand if manifest_provided else None,
            "expected_status": case["expected_status"],
            "expected_page_groups": case["expected_page_groups"],
            "submitted": submitted,
            "submitted_status": ans["status"] if submitted else None,
            "fallback_reason": fallback_reason,
            "retrieval_outcome": retrieval_outcome,
            "answer_outcome": answer_outcome,
            "forced_outcome": forced_outcome,
            "status_match": status_match,
            "verbatim_citations": len(citations),
            "verbatim_fails": case_verbatim_fails,
        })

    if search_outputs is not None:
        retrieval_metric = make_metric(retrieval_miss_count, retrieval_eligible, unit="題")
        retrieval_metric.update({
            "evaluated": True,
            "top_k": top_k,
            "eligible_only": eligible_only,
            "ineligible_hit_count": ineligible_hit_count,
            "excluded_source_not_on_hand": retrieval_excluded_not_on_hand,
            "excluded_unsupported_field": retrieval_excluded_unsupported_field,
            "missing_search_submissions": missing_search_submissions,
        })
    else:
        retrieval_metric = {
            "evaluated": False,
            "top_k": top_k,
            "eligible_only": eligible_only,
            "excluded_source_not_on_hand": retrieval_excluded_not_on_hand,
            "excluded_unsupported_field": retrieval_excluded_unsupported_field,
            "note": "未提供檢索輸出，不計檢索漏找率",
        }

    answer_metric = make_metric(answer_miss_count, answer_eligible, unit="題")
    answer_metric["excluded_image_ocr_disagreement"] = stated_ocr_fallback_count
    answer_metric["excluded_source_not_on_hand"] = answer_excluded_not_on_hand
    answer_metric["excluded_no_expected_pages"] = answer_excluded_no_expected_pages

    forced_metric = make_metric(forced_answer_count, len(not_stated_cases), unit="題")
    verbatim_metric = make_metric(verbatim_fail_count, verbatim_total, unit="筆")
    cases_verbatim_metric = make_metric(cases_with_verbatim_fail, total_cases - missing_submissions, unit="題")
    ocr_fallback_metric = make_metric(image_ocr_fallback_count, total_cases, unit="題")
    ocr_fallback_metric["stated_count"] = stated_ocr_fallback_count
    stated_not_on_hand_count = sum(
        1 for c in stated_cases
        if not _is_case_on_hand(c, available_shas, for_retrieval=(c["field"] in SEARCHABLE_FIELDS))
    )
    source_not_on_hand_metric = make_metric(stated_not_on_hand_count, len(stated_cases), unit="題")
    missing_metric = make_metric(missing_submissions, total_cases, unit="題")
    status_mismatch_metric = make_metric(status_mismatch_count, status_mismatch_denom, unit="題")

    stated_on_hand_retrieval = sum(
        1 for c in stated_cases if c["field"] in SEARCHABLE_FIELDS and _is_case_on_hand(c, available_shas, for_retrieval=True)
    )
    stated_on_hand_answer = sum(
        1 for c in stated_cases if _is_case_on_hand(c, available_shas, for_retrieval=False)
    )
    warn_parts = []
    if retrieval_excluded_not_on_hand > 0:
        warn_parts.append(f"檢索排除「原件不在手上」{retrieval_excluded_not_on_hand} 題")
    if retrieval_excluded_unsupported_field > 0:
        warn_parts.append(f"檢索排除不支援欄位 {retrieval_excluded_unsupported_field} 題")
    if answer_excluded_not_on_hand > 0:
        warn_parts.append(f"作答排除「原件不在手上」{answer_excluded_not_on_hand} 題")
    if answer_excluded_no_expected_pages > 0:
        warn_parts.append(f"作答排除無頁碼非簡報 {answer_excluded_no_expected_pages} 題")

    corpus_coverage = {
        "manifest_provided": manifest_provided,
        "stated_total": len(stated_cases),
        "stated_on_hand_for_retrieval": stated_on_hand_retrieval if manifest_provided else None,
        "stated_on_hand_for_answer": stated_on_hand_answer if manifest_provided else None,
        "excluded_retrieval_source_not_on_hand": retrieval_excluded_not_on_hand,
        "excluded_retrieval_unsupported_field": retrieval_excluded_unsupported_field,
        "excluded_answer_source_not_on_hand": answer_excluded_not_on_hand,
        "excluded_answer_no_expected_pages": answer_excluded_no_expected_pages,
        "warning": ("；".join(warn_parts) + "（已從對應分母排除，不可將排除視為命中）") if warn_parts else None,
    }

    summary_set = {
        "total_cases": total_cases,
        "stated_cases": len(stated_cases),
        "not_stated_cases": len(not_stated_cases),
        "submitted_cases": total_cases - missing_submissions,
        "corpus_coverage": corpus_coverage,
        "source_not_on_hand": source_not_on_hand_metric,
        "retrieval_miss": retrieval_metric,
        "answer_miss": answer_metric,
        "forced_answer": forced_metric,
        "verbatim_fail": verbatim_metric,
        "cases_with_verbatim_fail": cases_verbatim_metric,
        "image_ocr_fallback": ocr_fallback_metric,
        "missing_submissions": missing_metric,
        "status_mismatch": status_mismatch_metric,
    }
    return summary_set, case_details


def _evaluate_thresholds(sets_summary, thresholds_doc):
    if thresholds_doc is None:
        return "not_set", "not_set", []

    validate_thresholds(thresholds_doc)
    checks = []
    metric_rate_map = {
        "max_retrieval_miss_rate": "retrieval_miss",
        "max_answer_miss_rate": "answer_miss",
        "max_forced_answer_rate": "forced_answer",
        "max_verbatim_fail_rate": "verbatim_fail",
        "max_status_mismatch_rate": "status_mismatch",
        "max_image_ocr_fallback_rate": "image_ocr_fallback",
        "max_source_not_on_hand_rate": "source_not_on_hand",
    }
    metric_count_map = {
        "max_retrieval_miss_count": "retrieval_miss",
        "max_answer_miss_count": "answer_miss",
        "max_forced_answer_count": "forced_answer",
        "max_verbatim_fail_count": "verbatim_fail",
        "max_status_mismatch_count": "status_mismatch",
        "max_image_ocr_fallback_count": "image_ocr_fallback",
        "max_source_not_on_hand_count": "source_not_on_hand",
        "max_missing_submissions_count": "missing_submissions",
    }

    for set_name, rules in thresholds_doc["sets"].items():
        set_data = sets_summary[set_name]
        min_cases = rules.get("min_cases", 1)
        if set_data["total_cases"] < min_cases:
            checks.append({
                "set": set_name,
                "rule": "min_cases",
                "limit": min_cases,
                "actual": set_data["total_cases"],
                "status": "insufficient_sample",
            })
            continue
        for rule_key, metric_key in metric_rate_map.items():
            if rule_key not in rules:
                continue
            metric = set_data[metric_key]
            if metric.get("evaluated") is False or metric.get("denominator", 0) == 0 or metric.get("rate") is None:
                status = "insufficient_sample"
                actual = None
            elif metric["rate"] > rules[rule_key]:
                status = "fail"
                actual = metric["rate"]
            else:
                status = "ok"
                actual = metric["rate"]
            checks.append({
                "set": set_name,
                "rule": rule_key,
                "limit": rules[rule_key],
                "actual": actual,
                "status": status,
            })
        for rule_key, metric_key in metric_count_map.items():
            if rule_key not in rules:
                continue
            metric = set_data[metric_key]
            if metric.get("evaluated") is False or metric.get("denominator", 0) == 0:
                status = "insufficient_sample"
                actual = None
            elif metric["count"] > rules[rule_key]:
                status = "fail"
                actual = metric["count"]
            else:
                status = "ok"
                actual = metric["count"]
            checks.append({
                "set": set_name,
                "rule": rule_key,
                "limit": rules[rule_key],
                "actual": actual,
                "status": status,
            })

    if any(c["status"] == "fail" for c in checks):
        verdict = "fail"
    elif not checks or any(c["status"] == "insufficient_sample" for c in checks):
        verdict = "insufficient_sample"
    else:
        verdict = "pass"

    # 僅在全部規則都達成時回傳 "pass"；未設及格線前絕不進入這裡。
    norm_checks = [
        dict(c, status=("pass" if c["status"] == "ok" else c["status"]))
        for c in checks
    ]
    thresholds_meta = {
        "schema": thresholds_doc["schema"],
        "approved_by": thresholds_doc["approved_by"],
        "approved_at": thresholds_doc["approved_at"],
    }
    return thresholds_meta, verdict, norm_checks


def _check_search_limits(search_outputs, top_k):
    if search_outputs is None:
        return
    for sout in search_outputs.values():
        if sout["query_limit"] < top_k:
            raise RelayError("search_limit_lt_top_k")


def score_quiz(
    key_doc,
    answer_doc,
    *,
    questions_doc=None,
    search_outputs=None,
    doc_manifest=None,
    top_k=5,
    eligible_only=False,
    thresholds_doc=None,
    private_dir=None,
    detail_filename=None,
):
    """計算評分摘要並（若指定 private_dir）將含答案明細以 0600 寫入私有資料夾。"""
    if not _is_int(top_k) or top_k < 1:
        raise RelayError("scoring_top_k")

    validate_key(key_doc)
    if questions_doc is not None:
        validate_question_key_pair(questions_doc, key_doc)
    validate_answers(answer_doc, key_doc, questions_doc)
    _check_search_limits(search_outputs, top_k)

    if search_outputs is not None and doc_manifest is None:
        raise RelayError("doc_manifest_required")
    manifest = normalize_doc_manifest(doc_manifest) if doc_manifest is not None else None
    available_shas = set(manifest.values()) if manifest is not None else None
    manifest_sha = jsjson.fingerprint(manifest) if manifest is not None else None
    index_by_cutoff = _collect_index_by_cutoff(key_doc, answer_doc, search_outputs)

    ans_by_id = {a["case_id"]: a for a in answer_doc["answers"]}
    sets_summary = {}
    all_details = []
    exclusion_warnings = []
    for set_name in SETS:
        subset = [c for c in key_doc["cases"] if c["set"] == set_name]
        s_summary, s_details = _score_single_set(
            subset,
            ans_by_id,
            search_outputs,
            top_k,
            eligible_only=eligible_only,
            available_shas=available_shas,
        )
        sets_summary[set_name] = s_summary
        all_details.extend(s_details)
        if s_summary["corpus_coverage"]["warning"]:
            exclusion_warnings.append(f"{set_name}: {s_summary['corpus_coverage']['warning']}")

    thresholds_meta, verdict, checks = _evaluate_thresholds(sets_summary, thresholds_doc)

    # 摘要絕不含 case_id、stock_code、original_sha256、page_number 或答案內容；
    # 未給及格線時，不出現「通過」或 "pass" 字樣。
    summary = {
        "schema": SUMMARY_SCHEMA,
        "cutoff": key_doc["cutoff"],
        "model": {
            "name": answer_doc["model"]["name"],
            "version": answer_doc["model"]["version"],
        },
        "prompt_version": answer_doc["prompt_version"],
        "index_sha256": answer_doc["index_sha256"],
        "index_sha256_by_cutoff": index_by_cutoff,
        "doc_manifest_sha256": manifest_sha,
        "manifest_doc_count": len(manifest) if manifest is not None else None,
        "top_k": top_k,
        "eligible_only": eligible_only,
        "composite_score": None,
        "sets_combined": False,
        "exclusion_warnings": exclusion_warnings,
        "sets": sets_summary,
        "thresholds": thresholds_meta,
        "threshold_verdict": verdict,
        "threshold_checks": checks,
    }

    detail_receipt = None
    if private_dir is not None:
        run_sig = jsjson.fingerprint({
            "answer_fp": jsjson.fingerprint(answer_doc),
            "search_fp": jsjson.fingerprint(search_outputs) if search_outputs is not None else None,
            "doc_manifest_sha256": manifest_sha,
            "top_k": top_k,
            "eligible_only": eligible_only,
            "thresholds": thresholds_doc,
        })[:12]
        fname = detail_filename or f"score-detail-{answer_doc['cutoff']}-{jsjson.sha256(answer_doc['key_id'])[:8]}-{run_sig}.json"
        detail_payload = {
            "schema": DETAIL_SCHEMA,
            "recorded_at": taipei_now().isoformat(),
            "key_id": key_doc["key_id"],
            "cutoff": key_doc["cutoff"],
            "model": summary["model"],
            "prompt_version": summary["prompt_version"],
            "index_sha256": summary["index_sha256"],
            "index_sha256_by_cutoff": index_by_cutoff,
            "doc_manifest_sha256": manifest_sha,
            "summary_sets": sets_summary,
            "thresholds": thresholds_meta,
            "threshold_verdict": verdict,
            "cases": all_details,
        }
        detail_receipt = write_private_json(private_dir, fname, detail_payload)

    return summary, detail_receipt


def _shared_rate_delta(items, miss_fn):
    denom = len(items)
    if denom < 30:
        return {"comparable": False, "reason": "shared_denominator_under_30", "shared_cases": denom}
    base_miss = sum(1 for c, b, _ in items if miss_fn(c, b))
    cand_miss = sum(1 for c, _, ca in items if miss_fn(c, ca))
    b_rate = round(base_miss / denom, 6)
    c_rate = round(cand_miss / denom, 6)
    return {
        "comparable": True,
        "shared_cases": denom,
        "baseline_rate": b_rate,
        "candidate_rate": c_rate,
        "delta_rate": round(c_rate - b_rate, 6),
    }


def compare_runs(
    key_doc,
    baseline_answer_doc,
    candidate_answer_doc,
    *,
    questions_doc=None,
    baseline_search_outputs=None,
    candidate_search_outputs=None,
    doc_manifest=None,
    top_k=5,
    eligible_only=False,
):
    """比較兩種方法：僅允許同題集且兩邊實際計入的同一批題 >= 30 題才可比較，new 與 regression 分開列出。"""
    if not _is_int(top_k) or top_k < 1:
        raise RelayError("scoring_top_k")

    validate_key(key_doc)
    if questions_doc is not None:
        validate_question_key_pair(questions_doc, key_doc)
    validate_answers(baseline_answer_doc, key_doc, questions_doc)
    validate_answers(candidate_answer_doc, key_doc, questions_doc)
    _check_search_limits(baseline_search_outputs, top_k)
    _check_search_limits(candidate_search_outputs, top_k)

    if (baseline_search_outputs is not None or candidate_search_outputs is not None) and doc_manifest is None:
        raise RelayError("doc_manifest_required")
    manifest = normalize_doc_manifest(doc_manifest) if doc_manifest is not None else None
    available_shas = set(manifest.values()) if manifest is not None else None
    manifest_sha = jsjson.fingerprint(manifest) if manifest is not None else None

    if baseline_answer_doc["key_id"] != candidate_answer_doc["key_id"]:
        raise RelayError("compare_different_quiz")
    if baseline_answer_doc["cutoff"] != candidate_answer_doc["cutoff"]:
        raise RelayError("compare_different_quiz")

    base_by_id = {a["case_id"]: a for a in baseline_answer_doc["answers"]}
    cand_by_id = {a["case_id"]: a for a in candidate_answer_doc["answers"]}

    sets_out = {}
    exclusion_warnings = []
    for set_name in SETS:
        subset = [c for c in key_doc["cases"] if c["set"] == set_name]
        subset_ids = {c["case_id"] for c in subset}
        base_ids = set(base_by_id) & subset_ids
        cand_ids = set(cand_by_id) & subset_ids
        if base_ids != cand_ids:
            raise RelayError("compare_different_questions")

        n_submitted = len(base_ids)
        base_summary, _ = _score_single_set(
            subset, base_by_id, baseline_search_outputs, top_k, eligible_only=eligible_only, available_shas=available_shas
        )
        cand_summary, _ = _score_single_set(
            subset, cand_by_id, candidate_search_outputs, top_k, eligible_only=eligible_only, available_shas=available_shas
        )
        set_warn = base_summary["corpus_coverage"]["warning"] or cand_summary["corpus_coverage"]["warning"]
        if set_warn:
            exclusion_warnings.append(f"{set_name}: {set_warn}")

        if n_submitted < 30:
            sets_out[set_name] = {
                "comparable": False,
                "reason": "insufficient_sample",
                "submitted_cases": n_submitted,
                "required_min_cases": 30,
                "baseline": base_summary,
                "candidate": cand_summary,
                "deltas": None,
                "note": "同題未滿 30 題，不可比較新舊方法",
            }
            continue

        deltas = {}
        for metric_key in ("retrieval_miss", "forced_answer"):
            bm = base_summary[metric_key]
            cm = cand_summary[metric_key]
            if (
                bm.get("evaluated", True)
                and cm.get("evaluated", True)
                and bm.get("denominator", 0) >= 30
                and cm.get("denominator", 0) >= 30
                and bm.get("rate") is not None
                and cm.get("rate") is not None
            ):
                deltas[metric_key] = {
                    "shared_cases": bm["denominator"],
                    "baseline_rate": bm["rate"],
                    "candidate_rate": cm["rate"],
                    "delta_rate": round(cm["rate"] - bm["rate"], 6),
                    "comparable": True,
                }
            else:
                deltas[metric_key] = {
                    "comparable": False,
                    "reason": "metric_denominator_under_30",
                }

        # 作答漏找僅在兩邊皆非圖片辨識退回且具備在手期望頁組的相同 stated 題交集 >= 30 題時比較。
        shared_answer_items = []
        excluded_by_either_ocr = 0
        shared_status_items = []
        for case in subset:
            if case["kind"] != "stated":
                continue
            b_ans = base_by_id.get(case["case_id"])
            c_ans = cand_by_id.get(case["case_id"])
            b_ocr = b_ans is not None and b_ans.get("fallback_reason") == "image_ocr_disagreement"
            c_ocr = c_ans is not None and c_ans.get("fallback_reason") == "image_ocr_disagreement"
            if b_ocr or c_ocr:
                excluded_by_either_ocr += 1
                continue
            if case["expected_page_groups"] and (
                available_shas is None or _is_case_on_hand(case, available_shas, for_retrieval=False)
            ):
                shared_answer_items.append((case, b_ans, c_ans))
            if b_ans is not None and c_ans is not None and b_ans["status"] != "unknown" and c_ans["status"] != "unknown":
                shared_status_items.append((case, b_ans, c_ans))

        ans_delta = _shared_rate_delta(
            shared_answer_items,
            lambda case, ans: not _case_answer_hit(case, ans, ans["citations"] if ans is not None else []),
        )
        ans_delta["excluded_by_either_ocr_fallback"] = excluded_by_either_ocr
        deltas["answer_miss"] = ans_delta

        deltas["status_mismatch"] = _shared_rate_delta(
            shared_status_items,
            lambda case, ans: ans["status"] != case["expected_status"],
        )

        # 引文逐字以筆為分母，兩邊總引用筆數不同；改以同題集合（題數）比較是否含未過引文。
        deltas["verbatim_fail"] = {
            "comparable": False,
            "reason": "citation_denominator_varies_by_run",
        }
        submitted_items = [
            (case, base_by_id[case["case_id"]], cand_by_id[case["case_id"]])
            for case in subset
            if case["case_id"] in base_ids
        ]
        deltas["cases_with_verbatim_fail"] = _shared_rate_delta(
            submitted_items,
            lambda _case, ans: any(not c["quote_check"]["ok"] for c in ans["citations"]),
        )

        any_metric_comparable = any(
            deltas[k].get("comparable") is True for k in ("retrieval_miss", "answer_miss", "forced_answer")
        )
        sets_out[set_name] = {
            "comparable": any_metric_comparable,
            "submitted_cases": n_submitted,
            "baseline": base_summary,
            "candidate": cand_summary,
            "deltas": deltas,
        }

    return {
        "schema": COMPARE_SCHEMA,
        "cutoff": key_doc["cutoff"],
        "doc_manifest_sha256": manifest_sha,
        "top_k": top_k,
        "eligible_only": eligible_only,
        "sets_combined": False,
        "exclusion_warnings": exclusion_warnings,
        "baseline_model": baseline_answer_doc["model"],
        "candidate_model": candidate_answer_doc["model"],
        "sets": sets_out,
    }
