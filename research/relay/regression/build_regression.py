#!/usr/bin/env python3
"""從公開紀錄檔（RS-55、RS-52）程式化產生回歸測試答案檔與題目檔，並可比對 SHA-256。

只讀取檔案結構、原件 SHA-256、更正後頁碼與結論，絕不抄錄任何簡報／新聞稿原文或摘錄。
"""

from __future__ import annotations

import argparse
from pathlib import Path
import re
import sys

RELAY_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = RELAY_DIR.parents[1]
sys.path.insert(0, str(RELAY_DIR))

from relaylib import jsjson, scoring  # noqa: E402
from relaylib.common import RelayError, sha256, write_atomic  # noqa: E402

RS55_SOURCE = REPO_ROOT / "research/docs/imap/rotation/rs55/field-review.json"
RS52_SOURCE = REPO_ROOT / "research/docs/imap/expired-evidence/rs52/disposition.json"
OUT_DIR = Path(__file__).resolve().parent

RS55_CUTOFF = "2026-11-21"
RS52_CUTOFF = "2026-11-21"

_FIELD_MAP = {
    "/factors/轉": "轉",
    "/factors/缺": "缺",
    "/factors/漲": "漲",
    "/factors/財": "財",
    "/catalyst": "催化",
    "factors.轉": "轉",
    "factors.缺": "缺",
    "factors.漲": "漲",
    "factors.財": "財",
    "catalyst": "催化",
    "valuation": "估值",
    "valuation.eps": "估值.EPS",
}

_PAREN_RE = re.compile(r"[（(][^（）()]*[）)]")
_RANGE_RE = re.compile(r"(?<![0-9])([0-9]+)\s*[–\-—~～]\s*([0-9]+)(?![0-9])")
_SINGLE_RE = re.compile(r"(?<![0-9])([0-9]+)(?![0-9])")


def parse_pdf_pages(locator_text):
    """從定位字串抽出 PDF 頁碼：先移除括號內印刷頁註記，只取主要 PDF 段再展開頁碼範圍。"""
    cleaned = _PAREN_RE.sub("", locator_text)
    primary = cleaned.split("；", 1)[0].strip()
    if "PDF" not in primary:
        return []
    after_pdf = primary.split("PDF", 1)[1]
    pages = set()
    used_spans = []
    for m in _RANGE_RE.finditer(after_pdf):
        start, end = int(m.group(1)), int(m.group(2))
        if 1 <= start <= end <= 1000:
            pages.update(range(start, end + 1))
            used_spans.append((m.start(), m.end()))
    for m in _SINGLE_RE.finditer(after_pdf):
        if any(a <= m.start() and m.end() <= b for a, b in used_spans):
            continue
        val = int(m.group(1))
        if 1 <= val <= 1000:
            pages.add(val)
    return sorted(pages)


def _deterministic_hex(seed_text):
    return sha256(seed_text.encode("utf-8"))


def _opaque_case_id(seed_text):
    digest = _deterministic_hex(seed_text)
    cid = "c-" + digest[:16]
    scoring.validate_case_id(cid)
    return cid


def _classify_rs55_source(record):
    """依來源實際型態分類：簡報 PDF 標 deck/in_corpus，非簡報（新聞稿、重大訊息、英文財報新聞）標 source_not_on_hand。"""
    url = record["original"]["url"]
    checks = record.get("sourceChecks", [])
    pdf_checks = [s for s in checks if s.get("representation") == "pdf"]
    if not pdf_checks:
        if "mopsov.twse.com.tw/mops/web/" in url:
            return "mops_announcement", "source_not_on_hand", None
        return "press_release", "source_not_on_hand", None

    # 日月光催化欄雖然附了 Q3 簡報 PDF，但原件紀錄載明 Q3 簡報全份未提該產線，證據來自五月／八月英文新聞與部落格。
    if record["assertion_id"] == "10/3711/catalyst":
        return "press_release", "source_not_on_hand", None

    # 保瑞 3Q26 financial-results 為季度財報新聞PDF，非公司法說簡報。
    if "financial-results" in url:
        return "press_release", "source_not_on_hand", pdf_checks[0]["retrievedSha256"]

    return "deck", "in_corpus", pdf_checks[0]["retrievedSha256"]


def _merge_equivalent_groups(primary_groups, secondary_groups):
    seen = set()
    merged = []
    for grp in [*primary_groups, *secondary_groups]:
        sig = tuple((ref["original_sha256"], ref["page_number"]) for ref in grp)
        if sig and sig not in seen:
            seen.add(sig)
            merged.append(grp)
    return merged


def _build_rs55_raw():
    raw_bytes = RS55_SOURCE.read_bytes()
    source_sha = sha256(raw_bytes)
    doc = jsjson.loads(raw_bytes)
    records = doc["records"]
    if len(records) != 16:
        raise RelayError("regression_rs55_count")

    cases = []
    for idx, rec in enumerate(records):
        target = rec["target"]
        field = _FIELD_MAP[target["field"]]
        source_type, retrieval_status, pdf_sha = _classify_rs55_source(rec)
        pages = parse_pdf_pages(rec["original"]["locator"]) if pdf_sha else []
        if source_type == "deck" and not pages:
            raise RelayError("regression_rs55_missing_pages")
        groups = [[{"original_sha256": pdf_sha, "page_number": p} for p in pages]] if (pdf_sha and pages) else []
        cases.append({
            "case_id": _opaque_case_id(f"rs55:{source_sha}:{idx}:{rec['assertion_id']}"),
            "stock_code": target["candidateCode"],
            "field": field,
            "cutoff": RS55_CUTOFF,
            "set": "regression",
            "kind": "stated",
            "expected_status": "supports",
            "expected_page_groups": groups,
            "source_type": source_type,
            "retrieval_status": retrieval_status,
            "provenance": {
                "source_ref": rec["assertion_id"],
                "corrected": rec["conclusion"] == "contradicted",
            },
        })
    return source_sha, cases


def _build_rs52_raw():
    raw_bytes = RS52_SOURCE.read_bytes()
    source_sha = sha256(raw_bytes)
    doc = jsjson.loads(raw_bytes)
    rows = [r for r in doc["rows"] if r["disposition"] in ("update", "withdraw")]
    if len(rows) != 5:
        raise RelayError("regression_rs52_count")

    cases = []
    for idx, row in enumerate(rows):
        field = _FIELD_MAP[row["field"]]
        src = row["sources"][0]
        pdf_sha = src["sha256"]
        pages = parse_pdf_pages(src["location"])
        if not pages:
            raise RelayError("regression_rs52_missing_pages")
        expected_status = "supports" if row["disposition"] == "update" else "weakens"
        cases.append({
            "case_id": _opaque_case_id(f"rs52:{source_sha}:{idx}:{row['directionId']}:{row['code']}:{row['field']}"),
            "stock_code": row["code"],
            "field": field,
            "cutoff": RS52_CUTOFF,
            "set": "regression",
            "kind": "stated",
            "expected_status": expected_status,
            "expected_page_groups": [[{"original_sha256": pdf_sha, "page_number": p} for p in pages]],
            "source_type": "deck",
            "retrieval_status": "in_corpus",
            "provenance": {
                "source_ref": f"{row['directionId']}/{row['code']}/{row['field']}",
                "corrected": False,
            },
        })
    return source_sha, cases


def _finalize_pair(cutoff, salt_seed, seed_hex, provenance, cases):
    key_body = {
        "schema": scoring.KEY_SCHEMA,
        "cutoff": cutoff,
        "salt": _deterministic_hex(salt_seed),
        "source_provenance": provenance,
        "cases": cases,
    }
    key_doc = dict(key_body, key_id=scoring.compute_key_id(key_body))
    scoring.validate_key(key_doc)
    questions_doc = scoring.export_questions(key_doc, seed=int(seed_hex[:8], 16))
    scoring.validate_question_key_pair(questions_doc, key_doc)
    return key_doc, questions_doc


def build_both():
    """交叉對照 RS-55 與 RS-52 重疊題（1303 轉、2344 缺、2344 漲），確保同題單一作答可同時命中兩份回歸題。"""
    rs55_sha, rs55_cases = _build_rs55_raw()
    rs52_sha, rs52_cases = _build_rs52_raw()

    rs55_by_key = {(c["stock_code"], c["field"]): c for c in rs55_cases if c["expected_status"] == "supports"}
    rs52_by_key = {(c["stock_code"], c["field"]): c for c in rs52_cases if c["expected_status"] == "supports"}

    # 1. 1303 轉：RS-55（11/18 簡報）與 RS-52（10/27 簡報）互列為等價頁組。
    key_1303 = ("1303", "轉")
    if key_1303 in rs55_by_key and key_1303 in rs52_by_key:
        g55 = rs55_by_key[key_1303]["expected_page_groups"]
        g52 = rs52_by_key[key_1303]["expected_page_groups"]
        merged_1303 = _merge_equivalent_groups(g55, g52)
        rs55_by_key[key_1303]["expected_page_groups"] = merged_1303
        rs52_by_key[key_1303]["expected_page_groups"] = _merge_equivalent_groups(g52, g55)

    # 2. 2344 缺：同一份 2344 簡報已由 RS-55 覆核剔除誤植之 p.24，RS-52 同步採用更正後頁碼 [21, 29, 30]。
    key_2344_gap = ("2344", "缺")
    if key_2344_gap in rs55_by_key and key_2344_gap in rs52_by_key:
        rs52_by_key[key_2344_gap]["expected_page_groups"] = [
            list(grp) for grp in rs55_by_key[key_2344_gap]["expected_page_groups"]
        ]
        rs52_by_key[key_2344_gap]["provenance"]["corrected"] = True

    # 3. 2344 漲：同一份 2344 簡報，RS-55 定位精準頁 [21]，RS-52 原附全欄位參考頁 [19,21,22,24,30]（包含 [21]）；
    #    採用 RS-55 覆核後精準頁 [21]，避免把額外無關參考頁列為必要條件。
    key_2344_up = ("2344", "漲")
    if key_2344_up in rs55_by_key and key_2344_up in rs52_by_key:
        rs52_by_key[key_2344_up]["expected_page_groups"] = [
            list(grp) for grp in rs55_by_key[key_2344_up]["expected_page_groups"]
        ]
        rs52_by_key[key_2344_up]["provenance"]["corrected"] = True

    rs55_key, rs55_q = _finalize_pair(
        RS55_CUTOFF,
        f"salt:rs55:{rs55_sha}",
        rs55_sha,
        {
            "source_path": "research/docs/imap/rotation/rs55/field-review.json",
            "source_sha256": rs55_sha,
            "note": "RS-55 16 格公開覆核紀錄；有更正的 5 格依更正後定位，非簡報來源標 source_not_on_hand，1303 轉並納 RS-52 同欄等價簡報。僅供回歸防再犯。",
        },
        rs55_cases,
    )
    rs52_key, rs52_q = _finalize_pair(
        RS52_CUTOFF,
        f"salt:rs52:{rs52_sha}",
        rs52_sha,
        {
            "source_path": "research/docs/imap/expired-evidence/rs52/disposition.json",
            "source_sha256": rs52_sha,
            "note": "RS-52 有答案之 5 筆（3 更新、2 撤回）公開處置紀錄；2344 缺／漲與 1303 轉已對齊 RS-55 獨立覆核等價頁組。僅供回歸防再犯。",
        },
        rs52_cases,
    )
    return (rs55_key, rs55_q), (rs52_key, rs52_q)


def build_rs55():
    return build_both()[0]


def build_rs52():
    return build_both()[1]


def expected_outputs():
    (rs55_key, rs55_q), (rs52_key, rs52_q) = build_both()
    return {
        OUT_DIR / "rs55-key.json": jsjson.pretty(rs55_key),
        OUT_DIR / "rs55-questions.json": jsjson.pretty(rs55_q),
        OUT_DIR / "rs52-key.json": jsjson.pretty(rs52_key),
        OUT_DIR / "rs52-questions.json": jsjson.pretty(rs52_q),
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="檢查已提交的 JSON 是否與來源檔重算結果逐位元組一致")
    args = parser.parse_args(argv)

    outputs = expected_outputs()
    if args.check:
        mismatches = []
        for path, expected in outputs.items():
            if not path.is_file() or path.read_text(encoding="utf-8") != expected:
                mismatches.append(path.name)
        if mismatches:
            print(jsjson.pretty({"ok": False, "code": "regression_drift", "files": mismatches}), end="")
            return 2
        print(jsjson.pretty({"ok": True, "checked": [p.name for p in outputs]}), end="")
        return 0

    for path, content in outputs.items():
        write_atomic(path, content)
        path.chmod(0o644)
    print(jsjson.pretty({"ok": True, "written": [p.name for p in outputs]}), end="")
    return 0


if __name__ == "__main__":
    sys.exit(main())
