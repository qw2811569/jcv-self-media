"""法說會簡報收件檢查、整頁證據建頁、頁尾候選提示與離線量測。

只使用 Python 標準函式庫與既有共用模組，不呼叫模型、不連網。
證據單位一律是整頁（`page_text`），不再切段或猜測段落邊界。
從本機 markdown 簡報資料夾收件時，因為手上沒有原始 PDF，一律標為
`original: "not_on_hand"` 與 `eligible: false`，僅供離線測試；
`text_source` 一律標為 `"unknown"`（預留 `"text_layer"`／`"image_ocr"` 給第 4 項）。
"""

from __future__ import annotations

import os
from pathlib import Path
import random
import re
import stat
import statistics

from . import citations, jsjson
from .common import RelayError, TW_CODE, is_iso_date, sha256, well_formed

SCHEMA = "relay-deck/v2"
MEASURE_SCHEMA = "relay-deck-measure/v2"
MAX_DECK_BYTES = 20 * 1024 * 1024
HEX64 = re.compile(r"[a-f0-9]{64}\Z")
TEXT_SOURCES = ("unknown", "text_layer", "image_ocr")
ORIGINAL_STATUSES = ("not_on_hand", "verified")
ALLOWED_URL_HOST = "mopsov.twse.com.tw"
FOOTNOTE_CANDIDATES_DISCLAIMER = citations.FOOTNOTE_CANDIDATES_DISCLAIMER

_DENOM_MIN_LEN = 20

_FILENAME_RE = re.compile(r"^([0-9]{4,6}[A-Z]?)-(.+)-([0-9]{8})\.md\Z")
_TITLE_RE = re.compile(r"^#\s+([0-9]{4,6}[A-Z]?)\s+(.+?)\s+法說會簡報文字[（(]([0-9]{4}-[0-9]{2}-[0-9]{2})[）)]\s*\Z")
_TITLE_FALLBACK_RE = re.compile(r"^#\s*([0-9]{4,6}[A-Z]?)\b.*?([0-9]{4}-[0-9]{2}-[0-9]{2})")
_URL_PRESENT_RE = re.compile(r"^-\s*來源網址\s*[：:]", re.M)
_URL_LINE_RE = re.compile(r"^-\s*來源網址：(\S+)[ \t]*\r?$", re.M)
_SHA_PRESENT_RE = re.compile(r"SHA-256\s*[：:]", re.I)
_SHA_VALUE_RE = re.compile(r"SHA-256\s*[：:]\s*`?([^\s`；;，,]+)`?", re.I)
_PAGE_COUNT_PRESENT_RE = re.compile(r"^-\s*頁數\s*[：:]", re.M)
_PAGE_COUNT_RE = re.compile(r"^-\s*頁數：([0-9]{1,6})(?:[；;].*)?[ \t]*\r?$", re.M)
_HEADER_DIVIDER_RE = re.compile(r"^---[ \t]*\r?$", re.M)
_PAGE_MARKER_RE = re.compile(r"^--- 第 ([0-9]{1,6}) 頁 ---[ \t]*\r?$", re.M)
_MOPS_URL_RE = re.compile(
    r"^https://mopsov\.twse\.com\.tw/nas/STR/([0-9]{4,6}[A-Z]?)((?:19|20)[0-9]{6})M[0-9]{3}\.pdf\Z"
)

_EXPLICIT_PAGE_LABEL_RE = re.compile(
    r"^(?:(?:Page|P\.?)\s*[0-9]{1,3}(?:\s*/\s*[0-9]{1,3})?|[0-9]{1,3}\s*/\s*[0-9]{1,3}|[-–—]\s*[0-9]{1,3}\s*[-–—])\Z",
    re.I,
)
_BARE_INT_RE = re.compile(r"^[0-9]{1,3}\Z")
_COPYRIGHT_RE = re.compile(r"copyright|©|all\s+rights\s+reserved", re.I)
_CONFIDENTIAL_RE = re.compile(
    r"^(?:[A-Za-z0-9_.\- ]{0,40}\s+)?(?:proprietary\s+and\s+)?confidential(?:\s+information)?(?:\s+\d{1,3})?\.?\Z",
    re.I,
)

# 頁尾註解僅當提示：寧可多列，不作「沒有註解」推論。
_FOOTNOTE_CANDIDATE_RE = re.compile(
    r"^(?:"
    r"(?:備註|附註|註解|註記|資料來源|數據來源|圖表來源|資訊來源|來源)\s*[:：]"
    r"|(?:備註|附註|資料來源)\s+\S"
    r"|註\s*(?:[0-9０-９]+|[一二三四五六七八九十]+)?\s*[:：.．、]"
    r"|註\s*(?:[0-9０-９]+|[（(](?:[0-9０-９]+|[一二三四五六七八九十]+)[）)])\s*\S"
    r"|[（(]\s*(?:(?:註|備註|附註|資料來源)(?=\s|\d|[一二三四五六七八九十]|[:：.．、)）])|(?:Notes?|Sources?)(?=\s|\d|[:：.．、)）]))"
    r"|(?:Notes?|Sources?|Remarks?|Footnotes?)\s*(?:\d+\s*)?[:：.\s]"
    r"|[*＊]+\s*\S"
    r"|[※†‡]\s*\S"
    r")",
    re.I,
)


def _dedup(items):
    out, seen = [], set()
    for item in items:
        if item not in seen:
            seen.add(item)
            out.append(item)
    return out


def _validate_url(url, fn_code, fn_date):
    """嚴格檢查來源網址：僅收公開資訊觀測站單一完整格式，禁止非 ASCII、帳密、port、query、fragment 與百分比編碼。"""
    if not isinstance(url, str) or not url or not url.isascii():
        return ["deck_url_invalid"]
    if any(ch.isspace() or ch in "\\%?#" or ord(ch) < 32 for ch in url):
        return ["deck_url_invalid"]
    if url.startswith("http://"):
        return ["deck_url_scheme"]
    if not url.startswith("https://"):
        return ["deck_url_invalid"]

    rest = url[len("https://"):]
    authority = rest.split("/", 1)[0]
    if not authority or "@" in authority or ":" in authority:
        return ["deck_url_invalid"]
    if authority != ALLOWED_URL_HOST:
        return ["deck_url_host_not_allowed"]

    m = _MOPS_URL_RE.match(url)
    if not m:
        return ["deck_url_invalid"]

    url_code, url_ymd = m.groups()
    url_date = f"{url_ymd[:4]}-{url_ymd[4:6]}-{url_ymd[6:8]}"
    codes = []
    if fn_code and url_code != fn_code:
        codes.append("deck_stock_code_mismatch")
    if not is_iso_date(url_date) or (fn_date and url_date != fn_date):
        codes.append("deck_date_mismatch")
    return _dedup(codes)


def _is_top_boilerplate(stripped, page_number):
    if _EXPLICIT_PAGE_LABEL_RE.match(stripped):
        return True
    if _BARE_INT_RE.match(stripped) and abs(int(stripped) - page_number) <= 2:
        return True
    return bool(_COPYRIGHT_RE.search(stripped) or _CONFIDENTIAL_RE.match(stripped))


def extract_page_title(rows, page_number):
    """取本頁第一行非頁碼／版權字樣作為簡要頁標題，找不到則回空字串。"""
    non_blank = [r for r in rows if not r["is_blank"]]
    if not non_blank:
        return ""
    for row in non_blank:
        if not _is_top_boilerplate(row["stripped"], page_number):
            return row["stripped"][:80]
    return non_blank[0]["stripped"][:80]


def extract_footnote_candidates(rows):
    """僅依簡單關鍵字列出疑似頁尾註解行與原文起迄位置；可能漏列或多列，不當成確定分類。"""
    return [
        {
            "line_number": row["line_number"],
            "start": row["c_start"],
            "end": row["c_end"],
            "text": row["stripped"],
        }
        for row in rows
        if not row["is_blank"] and _FOOTNOTE_CANDIDATE_RE.match(row["stripped"])
    ]


def build_page(page_text, *, page_number=1, text_source="unknown"):
    """建立單頁簡報物件：完整保留整頁原文、頁標題與頁尾註解候選提示。"""
    if not isinstance(page_text, str):
        raise RelayError("deck_page_text")
    if text_source not in TEXT_SOURCES:
        raise RelayError("deck_text_source", str(text_source))
    if type(page_number) is not int or page_number < 1:
        raise RelayError("deck_page_number")

    rows = citations.line_records(page_text)
    return {
        "page_number": page_number,
        "page_title": extract_page_title(rows, page_number),
        "page_text": page_text,
        "page_text_sha256": sha256(page_text),
        "text_source": text_source,
        "line_count": sum(1 for r in rows if not r["is_blank"]),
        "footnote_candidates": extract_footnote_candidates(rows),
        "footnote_candidates_disclaimer": FOOTNOTE_CANDIDATES_DISCLAIMER,
    }


def _extract_pages_from_body(body):
    matches = list(_PAGE_MARKER_RE.finditer(body))
    if not matches:
        return [], ["deck_missing_page_markers"]
    nums = [int(m.group(1)) for m in matches]
    codes = []
    if len(set(nums)) != len(nums):
        codes.append("deck_duplicate_page")
    if nums != list(range(1, len(nums) + 1)):
        codes.append("deck_page_sequence")
    pages = []
    for i, m in enumerate(matches):
        p_start = m.end()
        if p_start < len(body) and body[p_start:p_start + 1] == "\n":
            p_start += 1
        p_end = matches[i + 1].start() if i + 1 < len(matches) else len(body)
        page_text = body[p_start:p_end].rstrip("\r\n")
        pages.append((int(m.group(1)), page_text))
    return pages, codes


def parse_deck_text(filename, text, file_sha256=None):
    """檢查單份 markdown 簡報的必要欄位與格式；合格才建頁並標記未持原件／未標文字來源。"""
    if not isinstance(text, str):
        return {"ok": False, "filename": filename, "codes": ["deck_utf8"]}
    if not well_formed(text):
        return {"ok": False, "filename": filename, "codes": ["deck_surrogate"]}
    if file_sha256 is None:
        file_sha256 = sha256(text.encode("utf-8"))

    codes = []
    m_fn = _FILENAME_RE.match(filename)
    fn_code, fn_name, fn_date = None, None, None
    if not m_fn:
        if re.match(r"^[0-9]{4,6}[A-Z]?-", filename):
            codes.append("deck_missing_date")
        else:
            codes.append("deck_missing_stock_code")
    else:
        fn_code, fn_name, fn_ymd = m_fn.groups()
        if not TW_CODE.match(fn_code):
            codes.append("deck_missing_stock_code")
            fn_code = None
        cand_date = f"{fn_ymd[:4]}-{fn_ymd[4:6]}-{fn_ymd[6:8]}"
        if not is_iso_date(cand_date):
            codes.append("deck_missing_date")
        else:
            fn_date = cand_date

    first_marker = _PAGE_MARKER_RE.search(text)
    if first_marker:
        raw_head = text[:first_marker.start()]
        body = text[first_marker.start():]
        div_m = _HEADER_DIVIDER_RE.search(raw_head)
        if div_m is None:
            codes.append("deck_missing_header_divider")
            header = raw_head
        else:
            header = raw_head[:div_m.start()]
            if raw_head[div_m.end():].strip():
                codes.append("deck_preamble_outside_pages")
    else:
        div_m = _HEADER_DIVIDER_RE.search(text)
        if div_m is not None:
            header = text[:div_m.start()]
            body = text[div_m.end():]
        else:
            codes.append("deck_missing_header_divider")
            header, body = text, ""
    header = header.strip()

    header_lines = [ln.strip() for ln in header.splitlines() if ln.strip()]
    first_line = header_lines[0] if header_lines else ""
    m_title = _TITLE_RE.match(first_line) or _TITLE_FALLBACK_RE.match(first_line)
    title_code, title_date = None, None
    if not m_title:
        if not re.match(r"^#\s*[0-9]{4,6}[A-Z]?\b", first_line):
            codes.append("deck_missing_stock_code")
        if not re.search(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", first_line):
            codes.append("deck_missing_date")
    else:
        title_code = m_title.group(1)
        cand_tdate = m_title.group(3) if len(m_title.groups()) >= 3 else m_title.group(2)
        if not TW_CODE.match(title_code):
            codes.append("deck_missing_stock_code")
            title_code = None
        elif fn_code and title_code != fn_code:
            codes.append("deck_stock_code_mismatch")
        if not is_iso_date(cand_tdate):
            codes.append("deck_missing_date")
        else:
            title_date = cand_tdate
            if fn_date and title_date != fn_date:
                codes.append("deck_date_mismatch")

    url_labels = _URL_PRESENT_RE.findall(header)
    source_url = None
    if len(url_labels) > 1:
        codes.append("deck_duplicate_header_field")
    else:
        m_url = _URL_LINE_RE.search(header)
        if not m_url:
            codes.append("deck_missing_url")
        else:
            source_url = m_url.group(1).strip()
            codes.extend(_validate_url(source_url, fn_code or title_code, fn_date or title_date))

    sha_labels = _SHA_PRESENT_RE.findall(header)
    original_sha256 = None
    if len(sha_labels) > 1:
        codes.append("deck_duplicate_header_field")
    elif not sha_labels:
        codes.append("deck_missing_sha256")
    else:
        m_sha = _SHA_VALUE_RE.search(header)
        if not m_sha or not HEX64.match(m_sha.group(1)):
            codes.append("deck_invalid_sha256")
        else:
            original_sha256 = m_sha.group(1)

    pc_labels = _PAGE_COUNT_PRESENT_RE.findall(header)
    declared_pages = None
    if len(pc_labels) > 1:
        codes.append("deck_duplicate_header_field")
    else:
        m_pc = _PAGE_COUNT_RE.search(header)
        if not m_pc:
            codes.append("deck_missing_page_count")
        else:
            declared_pages = int(m_pc.group(1))
            if declared_pages <= 0:
                codes.append("deck_missing_page_count")
                declared_pages = None

    raw_pages, page_codes = _extract_pages_from_body(body)
    codes.extend(page_codes)
    if declared_pages is not None and raw_pages and len(raw_pages) != declared_pages:
        codes.append("deck_page_count_mismatch")

    codes = _dedup(codes)
    if codes:
        return {
            "ok": False,
            "filename": filename,
            "file_sha256": file_sha256,
            "codes": codes,
        }

    stock_code = fn_code or title_code
    doc_date = fn_date or title_date
    doc_id = f"{stock_code}:{doc_date}:{file_sha256[:12]}"
    pages = [
        build_page(
            page_text,
            page_number=pnum,
            text_source="unknown",
        )
        for pnum, page_text in raw_pages
    ]

    deck = {
        "schema": SCHEMA,
        "doc_id": doc_id,
        "filename": filename,
        "stock_code": stock_code,
        "company_name": fn_name or "",
        "doc_date": doc_date,
        "source_url": source_url,
        "original_sha256": original_sha256,
        "file_sha256": file_sha256,
        "declared_pages": declared_pages,
        "page_count": len(pages),
        # 手上沒有原始 PDF，即使寫了 SHA 字串也絕不當成已驗過原件。
        "original": "not_on_hand",
        "eligible": False,
        "pages": pages,
    }
    return {"ok": True, "deck": deck}


def _read_regular_file(entry):
    if entry.is_symlink():
        return None, "deck_symlink"
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(str(entry), flags)
    except OSError:
        return None, "deck_symlink" if entry.is_symlink() else "deck_file_unreadable"
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            return None, "deck_not_markdown"
        if st.st_size > MAX_DECK_BYTES:
            return None, "deck_too_large"
        chunks = []
        while True:
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            chunks.append(chunk)
        return b"".join(chunks), None
    finally:
        os.close(fd)


def ingest_dir(directory):
    """唯讀掃描本機簡報資料夾。略過並計數 `00-` 開頭索引檔；拒絕任何符號連結。"""
    root = Path(directory)
    if root.is_symlink() or not root.is_dir():
        raise RelayError("deck_dir_invalid")

    entries = sorted(root.iterdir(), key=lambda p: p.name)
    skipped_index_files = []
    accepted = []
    rejected = []

    for entry in entries:
        if entry.is_symlink():
            rejected.append({"filename": entry.name, "file_sha256": None, "codes": ["deck_symlink"]})
            continue
        if entry.name.startswith("00-") and entry.is_file():
            skipped_index_files.append(entry.name)
            continue
        if not entry.is_file() or entry.suffix.lower() != ".md":
            rejected.append({"filename": entry.name, "file_sha256": None, "codes": ["deck_not_markdown"]})
            continue

        raw, read_err = _read_regular_file(entry)
        if read_err is not None:
            rejected.append({"filename": entry.name, "file_sha256": None, "codes": [read_err]})
            continue

        file_sha = sha256(raw)
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            rejected.append({"filename": entry.name, "file_sha256": file_sha, "codes": ["deck_utf8"]})
            continue

        res = parse_deck_text(entry.name, text, file_sha)
        if res["ok"]:
            accepted.append(res["deck"])
        else:
            rejected.append({"filename": entry.name, "file_sha256": file_sha, "codes": res["codes"]})

    return {
        "dir_name": root.name,
        "total_entries": len(entries),
        "skipped_index_count": len(skipped_index_files),
        "skipped_index_files": skipped_index_files,
        "checked_count": len(accepted) + len(rejected),
        "accepted_count": len(accepted),
        "rejected_count": len(rejected),
        "accepted": accepted,
        "rejected": rejected,
    }


def _length_stats(lengths):
    if not lengths:
        return {"min": 0, "median": 0, "p90": 0, "max": 0}
    sorted_lens = sorted(lengths)
    p90_idx = min(len(sorted_lens) - 1, int(0.9 * (len(sorted_lens) - 1)))
    return {
        "min": sorted_lens[0],
        "median": round(statistics.median(sorted_lens), 1),
        "p90": sorted_lens[p90_idx],
        "max": sorted_lens[-1],
    }


def _build_sample(accepted, *, sample, seed, rep_codes, must_include):
    if sample <= 0:
        if must_include or rep_codes:
            raise RelayError("deck_sample_invalid", "must_include/rep_codes require --sample > 0")
        return []
    candidates = []
    by_key = {}
    for deck in accepted:
        for page in deck["pages"]:
            if not page["page_text"].strip():
                continue
            item = {
                "filename": deck["filename"],
                "doc_id": deck["doc_id"],
                "stock_code": deck["stock_code"],
                "doc_date": deck["doc_date"],
                "page_number": page["page_number"],
                "page_text_sha256": page["page_text_sha256"],
                "line_count": page["line_count"],
                "footnote_candidate_count": len(page["footnote_candidates"]),
            }
            key = f"{deck['filename']}:{page['page_number']}"
            candidates.append((key, item))
            by_key[key] = item

    chosen = []
    seen = set()
    for raw_key in must_include or ():
        key = str(raw_key).strip()
        if key not in by_key:
            raise RelayError("deck_sample_missing", key)
        if key not in seen:
            seen.add(key)
            chosen.append(by_key[key])

    rng = random.Random(0 if seed is None else seed)
    for code in rep_codes or ():
        code_str = str(code).strip()
        pool_all = [item for key, item in candidates if item["stock_code"] == code_str]
        if not pool_all:
            raise RelayError("deck_sample_missing", f"rep_code:{code_str}")
        have = sum(1 for row in chosen if row["stock_code"] == code_str)
        pool = [item for item in pool_all if f"{item['filename']}:{item['page_number']}" not in seen]
        rng.shuffle(pool)
        for item in pool[:max(0, 3 - have)]:
            key = f"{item['filename']}:{item['page_number']}"
            seen.add(key)
            chosen.append(item)

    rest = [item for key, item in candidates if key not in seen]
    rng.shuffle(rest)
    for item in rest:
        if len(chosen) >= sample:
            break
        chosen.append(item)

    return sorted(chosen, key=lambda r: (r["filename"], r["page_number"]))


def _init_truncation_bucket():
    return {
        "checked": 0,
        "blocked": 0,
        "blocked_codes": {},
        "passed_total": 0,
        "matched_another_whole_line": 0,
        "matched_other_contiguous_lines": 0,
        "unexpected_self_match": 0,
        "passed_locations": [],
    }


def _record_truncation_result(bucket, got, filename, page_number, line_number):
    bucket["checked"] += 1
    if not got["ok"]:
        bucket["blocked"] += 1
        code = got.get("code", "rejected")
        bucket["blocked_codes"][code] = bucket["blocked_codes"].get(code, 0) + 1
        return

    bucket["passed_total"] += 1
    highlights = got.get("highlights") or []
    hits_self = any(
        h["line_start"] <= line_number <= h["line_end"] and h["line_start"] == h["line_end"] == line_number
        for h in highlights
    )
    all_single_other = bool(highlights) and all(
        h["line_start"] == h["line_end"] and h["line_start"] != line_number
        for h in highlights
    )
    if hits_self:
        bucket["unexpected_self_match"] += 1
        reason = "unexpected_self_match"
    elif all_single_other:
        bucket["matched_another_whole_line"] += 1
        reason = "matched_another_whole_line"
    else:
        bucket["matched_other_contiguous_lines"] += 1
        reason = "matched_other_contiguous_lines"

    bucket["passed_locations"].append({
        "filename": filename,
        "page_number": page_number,
        "line_number": line_number,
        "matched_lines": [[h["line_start"], h["line_end"]] for h in highlights],
        "reason": reason,
    })


def measure_dir(
    directory,
    *,
    sample=0,
    seed=None,
    rep_codes=(),
    must_include=(),
):
    """離線量測簡報資料夾。只輸出件數、比例、頁碼、檔名與指紋，不輸出任何簡報原文。"""
    ingested = ingest_dir(directory)
    accepted = ingested["accepted"]

    original_counts = {}
    text_source_counts = {}
    accepted_pages = 0
    blank_pages = 0
    denominator_pages = 0
    page_char_lens = []
    pages_with_candidates = 0
    pages_without_candidates = 0
    footnote_candidates_total = 0

    lines_checked = 0
    lines_skipped_too_short = 0
    lines_passed = 0
    line_failure_codes = {}
    line_failures = []

    chop_first = _init_truncation_bucket()
    chop_last = _init_truncation_bucket()
    deck_rows = []

    for deck in accepted:
        orig = deck["original"]
        original_counts[orig] = original_counts.get(orig, 0) + 1
        d_lines_checked = 0
        d_lines_passed = 0
        d_fn_candidates = 0

        for page in deck["pages"]:
            accepted_pages += 1
            ts = page["text_source"]
            text_source_counts[ts] = text_source_counts.get(ts, 0) + 1
            if not page["page_text"].strip():
                blank_pages += 1
            cand_count = len(page["footnote_candidates"])
            footnote_candidates_total += cand_count
            d_fn_candidates += cand_count
            if cand_count:
                pages_with_candidates += 1
            else:
                pages_without_candidates += 1

            if len(page["page_text"].strip()) < _DENOM_MIN_LEN:
                continue

            denominator_pages += 1
            page_char_lens.append(len(page["page_text"]))

            for row in citations.line_records(page["page_text"]):
                if row["is_blank"]:
                    continue
                norm_line, _, _ = citations.normalize(row["stripped"])
                if citations._content(norm_line) < citations.MIN_CHARS:
                    lines_skipped_too_short += 1
                    continue

                lines_checked += 1
                d_lines_checked += 1
                got = citations.find_in_deck(
                    row["stripped"],
                    deck,
                    page_number=page["page_number"],
                    expected_page_sha256=page["page_text_sha256"],
                )
                valid_contract = (
                    got["ok"]
                    and got.get("context_required") is True
                    and got.get("evidence_text") == page["page_text"]
                    and got.get("page_text_sha256") == page["page_text_sha256"]
                    and bool(got.get("highlights"))
                )
                if valid_contract:
                    lines_passed += 1
                    d_lines_passed += 1
                else:
                    code = got.get("code", "contract_mismatch")
                    line_failure_codes[code] = line_failure_codes.get(code, 0) + 1
                    line_failures.append({
                        "filename": deck["filename"],
                        "page_number": page["page_number"],
                        "line_number": row["line_number"],
                        "code": code,
                    })

                tr_first = citations.find_in_deck(
                    row["stripped"][1:],
                    deck,
                    page_number=page["page_number"],
                    expected_page_sha256=page["page_text_sha256"],
                )
                _record_truncation_result(
                    chop_first, tr_first, deck["filename"], page["page_number"], row["line_number"]
                )

                tr_last = citations.find_in_deck(
                    row["stripped"][:-1],
                    deck,
                    page_number=page["page_number"],
                    expected_page_sha256=page["page_text_sha256"],
                )
                _record_truncation_result(
                    chop_last, tr_last, deck["filename"], page["page_number"], row["line_number"]
                )

        deck_rows.append({
            "filename": deck["filename"],
            "doc_id": deck["doc_id"],
            "stock_code": deck["stock_code"],
            "doc_date": deck["doc_date"],
            "file_sha256": deck["file_sha256"],
            "original_sha256": deck["original_sha256"],
            "original": deck["original"],
            "eligible": deck["eligible"],
            "page_count": deck["page_count"],
            "lines_checked": d_lines_checked,
            "lines_passed": d_lines_passed,
            "footnote_candidates_count": d_fn_candidates,
        })

    sample_rows = _build_sample(
        accepted,
        sample=sample,
        seed=seed,
        rep_codes=rep_codes,
        must_include=must_include,
    )

    report = {
        "schema": MEASURE_SCHEMA,
        "dir_name": ingested["dir_name"],
        "intake": {
            "total_entries": ingested["total_entries"],
            "skipped_index_count": ingested["skipped_index_count"],
            "skipped_index_files": ingested["skipped_index_files"],
            "checked_count": ingested["checked_count"],
            "accepted_count": ingested["accepted_count"],
            "rejected_count": ingested["rejected_count"],
            "rejected": ingested["rejected"],
            "eligible_count": sum(1 for d in accepted if d["eligible"]),
            "original_status_counts": original_counts,
            "text_source_counts": text_source_counts,
        },
        "totals": {
            "accepted_pages": accepted_pages,
            "blank_pages": blank_pages,
            "denominator_rule": f"len(page_text.strip()) >= {_DENOM_MIN_LEN}",
            "denominator_pages": denominator_pages,
            "page_char_stats": _length_stats(page_char_lens),
            "pages_with_footnote_candidates": pages_with_candidates,
            "pages_without_footnote_candidates": pages_without_candidates,
            "footnote_candidates_total": footnote_candidates_total,
            "footnote_candidates_disclaimer": FOOTNOTE_CANDIDATES_DISCLAIMER,
        },
        "line_verification": {
            "denominator_pages": denominator_pages,
            "lines_checked": lines_checked,
            "lines_skipped_too_short": lines_skipped_too_short,
            "passed": lines_passed,
            "failed": len(line_failures),
            "pass_ratio": round(lines_passed / lines_checked, 4) if lines_checked else 0.0,
            "failure_codes": line_failure_codes,
            "failures": line_failures,
        },
        "truncation_check": {
            "chop_first": chop_first,
            "chop_last": chop_last,
        },
        "decks": deck_rows,
    }
    corpus_body = {k: v for k, v in report.items() if k != "dir_name"}
    report["corpus_fingerprint"] = jsjson.fingerprint(corpus_body)
    report["sample"] = {
        "requested": sample,
        "seed": seed,
        "count": len(sample_rows),
        "pages": sample_rows,
    }
    return report
