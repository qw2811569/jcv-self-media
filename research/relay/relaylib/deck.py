"""法說會簡報收件檢查、整頁證據建頁、頁尾候選提示與離線量測。

只使用 Python 標準函式庫與既有共用模組，不呼叫模型、不連網。
證據單位一律是整頁（`page_text`），不再切段或猜測段落邊界。
兩種收件來源嚴格分開：
- `legacy`（本機 markdown 簡報資料夾）：手上沒有原始 PDF，一律標為
  `original: "not_on_hand"` 與 `eligible: false`，永遠不得升格為可用。
- `verified`（官方原件 PDF＋`relay-fetch/v1` 收據＋`relay-pdftext/v1` 逐頁文字）：
  收件時由程式重算 PDF SHA-256、檢查 PDF 結構與頁數、核對三邊指紋與頁數一致，
  全數通過才由程式設定 `original: "verified"` 與 `eligible: true`。
"""

from __future__ import annotations

import errno
import os
from pathlib import Path
import random
import re
import stat
import statistics
import unicodedata
import zlib

from . import citations, jsjson
from .common import RelayError, TW_CODE, is_iso_date, parse_time, sha256, well_formed

SCHEMA = "relay-deck/v2"
MEASURE_SCHEMA = "relay-deck-measure/v2"
MAX_DECK_BYTES = 20 * 1024 * 1024
MAX_PDF_BYTES = 100 * 1024 * 1024
MAX_OBJSTM_BYTES = 16 * 1024 * 1024
MAX_TOTAL_OBJSTM_BYTES = 64 * 1024 * 1024
MAX_PDF_TREE_DEPTH = 64
HEX64 = re.compile(r"[a-f0-9]{64}\Z")
TEXT_SOURCES = ("unknown", "text_layer", "image_ocr")
VERIFIED_TEXT_SOURCES = ("text_layer", "image_ocr")
PDFTEXT_PAGE_KINDS = ("text_layer", "image_ocr", "mixed", "blank")
ORIGINAL_STATUSES = ("not_on_hand", "verified")
INTAKE_SOURCES = ("legacy", "verified")
FETCH_SCHEMA = "relay-fetch/v1"
PDFTEXT_SCHEMA = "relay-pdftext/v1"
FETCH_ALLOWED_RESULT_CODES = ("ok", "ok_content_changed")
ALLOWED_URL_HOST = "mopsov.twse.com.tw"
FOOTNOTE_CANDIDATES_DISCLAIMER = citations.FOOTNOTE_CANDIDATES_DISCLAIMER

# 檔名、標題、檔頭三處公司名比對時，僅允許下列固定差異；其餘字元差異一律拒收。
COMPANY_NAME_EQUIVALENCE_TABLE = (
    {
        "rule": "nfkc_and_strip",
        "description": "全半形與相容字元正規化（NFKC）並去除前後空白；保留內部字間空白不合併",
        "examples": [["ＡＢＣ科", "ABC科"], ["亞德客－ＫＹ", "亞德客-KY"], ["國巨＊", "國巨*"]],
    },
    {
        "rule": "hyphen_whitespace",
        "description": "統一 Unicode 連字號為 ASCII '-' 並去除緊鄰連字號兩側空白",
        "examples": [["亞德客 - KY", "亞德客-KY"]],
    },
    {
        "rule": "ascii_casefold_upper",
        "description": "僅將 ASCII 英文字母轉大寫",
        "examples": [["亞德客-ky", "亞德客-KY"]],
    },
    {
        "rule": "trailing_ky_dr_innovation",
        "description": "允許尾端固定掛牌標記 '-KY'、'KY'、'-DR'、'DR'、'-創'（及緊鄰 '-KY'/'-DR' 後之 '創'）",
        "examples": [["亞德客-KY", "亞德客"], ["亞德客KY", "亞德客-KY"], ["範例-DR", "範例"], ["範例-創", "範例"]],
    },
    {
        "rule": "trailing_flexible_par_asterisk",
        "description": "允許尾端單一彈性面額標記 '*'（檔名不可含 '*'；例如 '國巨*' 與 '國巨'、'矽力*-KY' 與 '矽力-KY'）",
        "examples": [["國巨*", "國巨"], ["矽力*-KY", "矽力-KY"]],
    },
)

# 舊批 markdown 檔頭允許之列點欄位白名單（逐行比對，未列者一律拒收）。
HEADER_FIELD_WHITELIST = (
    {"field": "source_url", "label": "來源網址", "required": True},
    {"field": "sha256", "label": "檔案大小／SHA-256", "required": True},
    {"field": "page_count", "label": "頁數（可附抽字工具）", "required": True},
    {"field": "company_name", "label": "公司名稱／公司名／公司", "required": False},
    {"field": "schedule", "label": "本週法說登記", "required": False},
    {"field": "downloaded_at", "label": "下載時間", "required": False},
    {"field": "char_count", "label": "原文字數", "required": False},
    {"field": "index_ref", "label": "總表", "required": False},
)

_DENOM_MIN_LEN = 20

_ASCII_INT_RE = re.compile(r"[0-9]{1,6}\Z")
_FILENAME_RE = re.compile(r"^([0-9]{4,6}[A-Z]?)-(.+)-([0-9]{8})\.md\Z")
_PDF_NAMED_RE = re.compile(r"^([0-9]{4,6}[A-Z]?)-(.+)-([0-9]{8})\.pdf\Z")
_PDF_MOPS_RE = re.compile(r"^([0-9]{4,6}[A-Z]?)((?:19|20)[0-9]{6})M[0-9]{3}\.pdf\Z")
_PDF_SHA_RE = re.compile(r"^([a-f0-9]{64})\.pdf\Z")
_TITLE_RE = re.compile(r"^#\s+([0-9]{4,6}[A-Z]?)\s+(.+?)\s+法說會簡報文字[（(]([0-9]{4}-[0-9]{2}-[0-9]{2})[）)]\s*\Z")
_TITLE_NO_DATE_RE = re.compile(r"^#\s+([0-9]{4,6}[A-Z]?)\s+(.+?)\s+法說會簡報文字\s*\Z")
_DOWNLOADED_AT_RE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|\s*[+-][0-9]{2}:[0-9]{2})\Z")

_HEADER_STRICT_PATTERNS = (
    ("source_url", re.compile(r"^-\s*來源網址：(\S+)[ \t]*\Z")),
    ("sha256", re.compile(r"^-\s*(?:檔案大小：[^；;\r\n]+?[；;]\s*)?SHA-256\s*[：:]\s*`?([^\s`；;，,]+)`?[ \t]*\Z")),
    ("page_count", re.compile(r"^-\s*頁數：([^\s；;]+)\s*(?:[；;]\s*抽字工具：([^\r\n]+))?[ \t]*\Z")),
    ("company_name", re.compile(r"^-\s*(?:公司名稱|公司名|公司)：(.+?)[ \t]*\Z")),
    ("schedule", re.compile(r"^-\s*本週法說登記：(.+?)[ \t]*\Z")),
    ("downloaded_at", re.compile(r"^-\s*下載時間：(.+?)[ \t]*\Z")),
    ("char_count", re.compile(r"^-\s*原文字數：([0-9,]+)[ \t]*\Z")),
    ("index_ref", re.compile(r"^-\s*總表：(.+?)[ \t]*\Z")),
)

_HEADER_DIVIDER_RE = re.compile(r"^---[ \t]*\r?$", re.M)
_PAGE_MARKER_RE = re.compile(r"^--- 第 ([0-9]{1,6}) 頁 ---[ \t]*\r?$", re.M)
_SUSPECT_PAGE_MARKER_RE = re.compile(r"^[ \t]*(?:---|———|－－－)[ \t]*第.+?頁[ \t]*(?:---|———|－－－)[ \t]*\r?$", re.M)
_MOPS_URL_RE = re.compile(
    r"^https://mopsov\.twse\.com\.tw/nas/STR/([0-9]{4,6}[A-Z]?)((?:19|20)[0-9]{6})M[0-9]{3}\.pdf\Z"
)

_UNICODE_HYPHENS_RE = re.compile(r"[\u2010\u2011\u2012\u2013\u2014\u2212]")
_HYPHEN_WS_RE = re.compile(r"\s*-\s*")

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


def normalize_company_name(name):
    """依固定等價表正規化公司名稱（僅全半形、'-KY'/'-DR'/'-創' 與尾端單一 '*'）。"""
    if not isinstance(name, str):
        return ""
    s = unicodedata.normalize("NFKC", name).strip()
    if not s:
        return ""
    s = _UNICODE_HYPHENS_RE.sub("-", s)
    s = _HYPHEN_WS_RE.sub("-", s)
    s = "".join(ch.upper() if ch.isascii() else ch for ch in s)

    # 先剝除尾端創新板／外國企業固定標記，再剝除最多一個彈性面額 '*'。
    if s.endswith("-創"):
        s = s[:-2]
    elif re.search(r"-(?:KY|DR)創\Z", s):
        s = s[:-1]

    m_suffix = re.search(r"-?(?:KY|DR)\Z", s)
    if m_suffix:
        s = s[:m_suffix.start()]

    if s.endswith("*"):
        s = s[:-1]

    s = s.strip()
    return s if s else ""


def compute_content_sha256(pages):
    """依整份逐頁文字與頁碼計算決定性全文指紋（不受檔名、檔頭影響）。"""
    return jsjson.fingerprint([[p["page_number"], p["page_text"]] for p in pages])


def check_duplicate(deck_obj, existing_decks):
    """依原件 SHA-256 與全文指紋各判一次重複；同公司不同日期僅比原件指紋，全空白不比全文指紋。"""
    orig_sha = deck_obj.get("original_sha256")
    has_text = any(p["page_text"].strip() for p in deck_obj["pages"])
    content_sha = (deck_obj.get("content_sha256") or compute_content_sha256(deck_obj["pages"])) if has_text else None
    cur_code = deck_obj.get("stock_code")
    cur_date = deck_obj.get("doc_date")

    orig_match = None
    content_match = None
    for existing in existing_decks:
        if orig_match is None and orig_sha and existing.get("original_sha256") == orig_sha:
            orig_match = existing
        if content_match is None and content_sha is not None:
            same_company_diff_date = (
                bool(cur_code)
                and existing.get("stock_code") == cur_code
                and bool(cur_date)
                and bool(existing.get("doc_date"))
                and existing.get("doc_date") != cur_date
            )
            if not same_company_diff_date and any(p["page_text"].strip() for p in existing["pages"]):
                ex_content_sha = existing.get("content_sha256") or compute_content_sha256(existing["pages"])
                if ex_content_sha == content_sha:
                    content_match = existing
        if orig_match is not None and (content_match is not None or content_sha is None):
            break

    codes = []
    matches = {}
    if orig_match is not None:
        codes.append("deck_duplicate_original_sha256")
        matches["original_sha256"] = {
            "filename": orig_match["filename"],
            "doc_id": orig_match["doc_id"],
            "sha256": orig_match["original_sha256"],
        }
    if content_match is not None:
        codes.append("deck_duplicate_content")
        matches["content_sha256"] = {
            "filename": content_match["filename"],
            "doc_id": content_match["doc_id"],
            "sha256": content_match.get("content_sha256") or compute_content_sha256(content_match["pages"]),
        }
    duplicate_of = orig_match["filename"] if orig_match is not None else (
        content_match["filename"] if content_match is not None else None
    )
    return codes, duplicate_of, matches


def _classify_header_alias(stripped_line):
    """依第 8 輪正規化規則辨識變形或重複的檔頭欄位名稱。"""
    norm = unicodedata.normalize("NFKC", stripped_line).casefold()
    alnum = "".join(ch for ch in norm if ch.isalnum())
    if not alnum:
        return None
    label_alnum = "".join(ch for ch in norm.split(":", 1)[0] if ch.isalnum()) if ":" in norm else ""

    if label_alnum == "來源網址" or alnum.startswith("來源網址"):
        return "source_url"
    if "sha256" in label_alnum or "sha256" in alnum:
        return "sha256"
    if label_alnum == "頁數" or alnum.startswith("頁數"):
        return "page_count"
    if label_alnum in ("公司名稱", "公司名", "公司"):
        return "company_name"
    if label_alnum == "本週法說登記" or alnum.startswith("本週法說登記"):
        return "schedule"
    if label_alnum == "下載時間" or alnum.startswith("下載時間"):
        return "downloaded_at"
    if label_alnum == "原文字數" or alnum.startswith("原文字數"):
        return "char_count"
    if label_alnum == "總表" or alnum.startswith("總表"):
        return "index_ref"
    return None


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
    valid_starts = {m.start() for m in matches}
    nums = [int(m.group(1)) for m in matches]
    codes = []
    for sm in _SUSPECT_PAGE_MARKER_RE.finditer(body):
        if sm.start() not in valid_starts:
            codes.append("deck_invalid_page_marker")
            break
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
    """檢查單份舊批 markdown 簡報的必要欄位、檔頭白名單與三處公司名；永遠標為未持原件與不可入選。"""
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

    raw_header_lines = [ln.rstrip("\r\n") for ln in header.splitlines() if ln.strip()]
    first_line = raw_header_lines[0].strip() if raw_header_lines else ""
    title_code, title_name, title_date = None, None, None

    m_title = _TITLE_RE.match(first_line)
    if m_title:
        title_code, title_name, cand_tdate = m_title.groups()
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
    else:
        m_no_date = _TITLE_NO_DATE_RE.match(first_line)
        if m_no_date:
            title_code, title_name = m_no_date.groups()
            codes.append("deck_missing_date")
            if not TW_CODE.match(title_code):
                codes.append("deck_missing_stock_code")
                title_code = None
            elif fn_code and title_code != fn_code:
                codes.append("deck_stock_code_mismatch")
        else:
            has_code = bool(re.match(r"^#\s+[0-9]{4,6}[A-Z]?\b", first_line))
            has_date = bool(re.search(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", first_line))
            if not has_code:
                codes.append("deck_missing_stock_code")
            if not has_date:
                codes.append("deck_missing_date")
            if has_code and has_date:
                codes.append("deck_invalid_title")

    seen_fields = set()
    source_url = None
    original_sha256 = None
    declared_pages = None
    header_company_name = None

    for raw_ln in raw_header_lines[1:]:
        stripped_ln = raw_ln.strip()
        if re.match(r"^[#＃]", stripped_ln):
            codes.append("deck_duplicate_title")
            continue

        matched_field = None
        matched_val = None
        matched_tail = None
        for field_name, rx in _HEADER_STRICT_PATTERNS:
            m_field = rx.match(raw_ln)
            if m_field:
                matched_field = field_name
                matched_val = m_field.group(1).strip()
                if field_name == "page_count":
                    matched_tail = m_field.group(2)
                break

        if matched_field is not None:
            if matched_field in seen_fields:
                codes.append("deck_duplicate_header_field")
                continue
            seen_fields.add(matched_field)

            # 檢查該行後方分號片段是否偷渡其他白名單欄位。
            if matched_field == "page_count":
                tail_segments = re.split(r"[;；]", matched_tail) if matched_tail else []
            elif matched_field in ("source_url", "sha256"):
                tail_segments = []
            else:
                tail_segments = re.split(r"[;；]", matched_val)[1:]
            smuggled = False
            for seg in tail_segments:
                seg_alias = _classify_header_alias(seg.strip())
                if seg_alias is not None:
                    codes.append("deck_duplicate_header_field" if seg_alias in seen_fields else "deck_unknown_header_line")
                    smuggled = True
            if smuggled:
                continue

            if matched_field == "source_url":
                source_url = matched_val
                codes.extend(_validate_url(source_url, fn_code or title_code, fn_date or title_date))
            elif matched_field == "sha256":
                if not HEX64.match(matched_val):
                    codes.append("deck_invalid_sha256")
                else:
                    original_sha256 = matched_val
            elif matched_field == "page_count":
                if not _ASCII_INT_RE.match(matched_val):
                    codes.append("deck_missing_page_count")
                else:
                    val_int = int(matched_val)
                    if val_int <= 0:
                        codes.append("deck_missing_page_count")
                    else:
                        declared_pages = val_int
            elif matched_field == "company_name":
                header_company_name = matched_val
            elif matched_field == "downloaded_at":
                if not _DOWNLOADED_AT_RE.match(matched_val):
                    codes.append("deck_unknown_header_line")
                else:
                    try:
                        parse_time(re.sub(r"\s+([+-][0-9]{2}:[0-9]{2})\Z", r"\1", matched_val).replace(" ", "T", 1))
                    except RelayError:
                        codes.append("deck_unknown_header_line")
            continue

        alias_field = _classify_header_alias(stripped_ln)
        if alias_field is not None:
            if alias_field in seen_fields:
                codes.append("deck_duplicate_header_field")
            else:
                seen_fields.add(alias_field)
                codes.append("deck_unknown_header_line")
        else:
            codes.append("deck_unknown_header_line")

    # 整段檔頭再做一次必備欄位字樣防偷渡計數，防止欄位值內夾帶第二個必備欄位。
    header_alnum = "".join(ch for ch in unicodedata.normalize("NFKC", header).casefold() if ch.isalnum())
    for required_tok in ("來源網址", "sha256", "頁數"):
        if header_alnum.count(required_tok) > 1:
            codes.append("deck_duplicate_header_field")

    if "source_url" not in seen_fields:
        codes.append("deck_missing_url")
    if "sha256" not in seen_fields:
        codes.append("deck_missing_sha256")
    if "page_count" not in seen_fields:
        codes.append("deck_missing_page_count")

    # 檔名、標題、檔頭三處公司名一致性檢查。
    raw_names = [n for n in (fn_name, title_name, header_company_name) if n is not None]
    norm_names = []
    for raw_n in raw_names:
        norm_n = normalize_company_name(raw_n)
        if not norm_n:
            codes.append("deck_missing_company_name")
        else:
            norm_names.append(norm_n)
    if len(set(norm_names)) > 1:
        codes.append("deck_company_name_mismatch")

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
        "intake_source": "legacy",
        "content_sha256": compute_content_sha256(pages),
        "pages": pages,
    }
    return {"ok": True, "deck": deck}


def _read_regular_file_checked(entry, *, max_bytes=MAX_DECK_BYTES, non_regular_code="deck_not_regular_file", _after_read_hook=None):
    """安全讀取一般檔案：拒絕 symlink、FIFO／非常規檔、大小超限與讀取期間換檔（TOCTOU）。"""
    path = Path(entry)
    if path.is_symlink():
        return None, "deck_symlink"
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    try:
        fd = os.open(str(path), flags)
    except OSError as exc:
        if exc.errno == errno.ELOOP or path.is_symlink():
            return None, "deck_symlink"
        return None, "deck_file_unreadable"

    try:
        st1 = os.fstat(fd)
        if not stat.S_ISREG(st1.st_mode):
            return None, non_regular_code
        if st1.st_size > max_bytes:
            return None, "deck_too_large"
        chunks = []
        total = 0
        while True:
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                return None, "deck_too_large"
            chunks.append(chunk)
        data = b"".join(chunks)

        if _after_read_hook is not None:
            _after_read_hook(path)

        st_fd_after = os.fstat(fd)
        if (st_fd_after.st_size, st_fd_after.st_mtime_ns) != (st1.st_size, st1.st_mtime_ns) or st_fd_after.st_size != len(data):
            return None, "deck_file_changed_during_check"
        try:
            st_path_after = os.lstat(str(path))
        except OSError:
            return None, "deck_file_changed_during_check"
        if stat.S_ISLNK(st_path_after.st_mode):
            return None, "deck_file_changed_during_check"
        if (st_path_after.st_dev, st_path_after.st_ino) != (st1.st_dev, st1.st_ino):
            return None, "deck_file_changed_during_check"
        if (st_path_after.st_size, st_path_after.st_mtime_ns) != (st1.st_size, st1.st_mtime_ns):
            return None, "deck_file_changed_during_check"
        return data, None
    finally:
        os.close(fd)


def _read_regular_file(entry):
    return _read_regular_file_checked(entry, max_bytes=MAX_DECK_BYTES, non_regular_code="deck_not_markdown")


_PDF_HEADER_RE = re.compile(rb"%PDF-[12]\.[0-9]")
_PDF_OBJ_START_RE = re.compile(rb"(?:^|[\r\n\s])([0-9]{1,12})\s+([0-9]{1,12})\s+obj(?=\s|<<|\[|/|\(|<|%|$)")
_PDF_STREAM_KW_RE = re.compile(rb"(?:<<|>>|\bstream\r?\n|\bstream\r|\bendobj\b)")
_PDF_ENDSTREAM_RE = re.compile(rb"\r?\n?endstream\b")
_PDF_ENDOBJ_RE = re.compile(rb"\bendobj\b")
_PDF_AFTER_LEN_ENDSTREAM_RE = re.compile(rb"[ \t\r\n]*endstream\b")
_PDF_TRAILER_RE = re.compile(rb"\btrailer\b")


def _extract_first_pdf_dict(raw, start_pos=0, end_pos=None):
    """從 PDF 物件位元組中擷取最外層平衡的 `<< ... >>` 字典片段（不切副本）。"""
    limit = len(raw) if end_pos is None else min(len(raw), end_pos)
    start = raw.find(b"<<", start_pos, limit)
    if start == -1:
        return None
    depth = 0
    i = start
    in_paren = 0
    while i < limit:
        ch = raw[i:i + 1]
        if in_paren > 0:
            if ch == b"\\":
                i += 2
                continue
            if ch == b"(":
                in_paren += 1
            elif ch == b")":
                in_paren -= 1
            i += 1
            continue
        if ch == b"(":
            in_paren = 1
            i += 1
            continue
        if raw[i:i + 2] == b"<<":
            depth += 1
            i += 2
            continue
        if raw[i:i + 2] == b">>":
            depth -= 1
            i += 2
            if depth == 0:
                return raw[start:i]
            continue
        i += 1
    return None


def _scan_pdf_objects_and_trailers(pdf_bytes):
    """掃描 PDF 間接物件與 trailer（跳過二進位 stream 內容），並展開 `/ObjStm` 壓縮物件。"""
    objects = {}
    trailers = []
    pos = 0
    n = len(pdf_bytes)
    total_objstm_bytes = 0

    while pos < n:
        m_obj = _PDF_OBJ_START_RE.search(pdf_bytes, pos)
        gap_end = m_obj.start() if m_obj else n
        for m_tr in _PDF_TRAILER_RE.finditer(pdf_bytes, pos, gap_end):
            tr_dict = _extract_first_pdf_dict(pdf_bytes, m_tr.end(), gap_end)
            if tr_dict is not None:
                trailers.append(tr_dict)
        if m_obj is None:
            break

        obj_num = int(m_obj.group(1))
        cur = m_obj.end()
        dict_depth = 0
        stream_pos = None
        endobj_pos = None
        scan = cur
        while scan < n:
            m_kw = _PDF_STREAM_KW_RE.search(pdf_bytes, scan)
            if m_kw is None:
                break
            tok = m_kw.group(0)
            if tok == b"<<":
                dict_depth += 1
                scan = m_kw.end()
            elif tok == b">>":
                if dict_depth > 0:
                    dict_depth -= 1
                scan = m_kw.end()
            elif tok.startswith(b"stream"):
                if dict_depth == 0:
                    stream_pos = m_kw
                    break
                scan = m_kw.end()
            else:  # endobj
                if dict_depth == 0:
                    endobj_pos = m_kw
                    break
                scan = m_kw.end()

        if stream_pos is not None:
            header_bytes = pdf_bytes[cur:stream_pos.start()]
            s_data_start = stream_pos.end()
            m_len = re.search(rb"/Length\s+([0-9]{1,12})\b(?!\s+[0-9]+\s+R)", header_bytes)
            endstream_found = False
            if m_len is not None:
                slen = int(m_len.group(1))
                cand_pos = s_data_start + slen
                if cand_pos <= n:
                    m_after = _PDF_AFTER_LEN_ENDSTREAM_RE.match(pdf_bytes, cand_pos, min(n, cand_pos + 32))
                    if m_after is not None:
                        stream_bytes = pdf_bytes[s_data_start:cand_pos]
                        endstream_end = m_after.end()
                        endstream_found = True
            if not endstream_found:
                m_es = _PDF_ENDSTREAM_RE.search(pdf_bytes, s_data_start)
                if m_es is None:
                    return None, None, "deck_pdf_invalid"
                stream_bytes = pdf_bytes[s_data_start:m_es.start()]
                endstream_end = m_es.end()

            m_eo = _PDF_ENDOBJ_RE.search(pdf_bytes, endstream_end)
            if m_eo is None:
                return None, None, "deck_pdf_invalid"
            pos = m_eo.end()

            obj_dict = _extract_first_pdf_dict(header_bytes)
            if obj_dict is not None and re.search(rb"/Type\s*/XRef\b", obj_dict):
                trailers.append(obj_dict)
            if obj_dict is not None and re.search(rb"/Type\s*/ObjStm\b", obj_dict):
                added, err = _expand_objstm(obj_dict, stream_bytes, objects, total_objstm_bytes)
                if err is not None:
                    return None, None, err
                total_objstm_bytes += added
            objects[obj_num] = header_bytes
        elif endobj_pos is not None:
            objects[obj_num] = pdf_bytes[cur:endobj_pos.start()]
            pos = endobj_pos.end()
        else:
            return None, None, "deck_pdf_invalid"

    return objects, trailers, None


def _expand_objstm(obj_dict, stream_bytes, objects, total_so_far):
    m_n = re.search(rb"/N\s+([0-9]{1,12})\b", obj_dict)
    m_first = re.search(rb"/First\s+([0-9]{1,12})\b", obj_dict)
    if m_n is None or m_first is None:
        return 0, "deck_pdf_invalid"
    count = int(m_n.group(1))
    first = int(m_first.group(1))

    remaining = min(MAX_OBJSTM_BYTES, MAX_TOTAL_OBJSTM_BYTES - total_so_far)
    if remaining <= 0:
        return 0, "deck_pdf_invalid"

    m_filter = re.search(rb"/Filter\s*(\[[^\]]*\]|/[A-Za-z0-9]+)", obj_dict)
    if m_filter is not None:
        flt = m_filter.group(1)
        if b"FlateDecode" not in flt:
            return 0, "deck_pdf_invalid"
        try:
            decomp = zlib.decompressobj()
            data = decomp.decompress(stream_bytes, remaining + 1)
        except zlib.error:
            return 0, "deck_pdf_invalid"
        if len(data) > remaining:
            return 0, "deck_pdf_invalid"
    else:
        if len(stream_bytes) > remaining:
            return 0, "deck_pdf_invalid"
        data = stream_bytes

    if first > len(data) or count <= 0:
        return 0, "deck_pdf_invalid"
    tokens = data[:first].split()
    if len(tokens) < count * 2:
        return 0, "deck_pdf_invalid"
    pairs = []
    for idx in range(count):
        t_num, t_off = tokens[idx * 2], tokens[idx * 2 + 1]
        if len(t_num) > 12 or len(t_off) > 12:
            return 0, "deck_pdf_invalid"
        try:
            sub_num = int(t_num)
            rel_off = int(t_off)
        except ValueError:
            return 0, "deck_pdf_invalid"
        pairs.append((sub_num, first + rel_off))
    for idx, (sub_num, start_off) in enumerate(pairs):
        end_off = pairs[idx + 1][1] if idx + 1 < len(pairs) else len(data)
        if not (first <= start_off <= end_off <= len(data)):
            return 0, "deck_pdf_invalid"
        objects[sub_num] = data[start_off:end_off]
    return len(data), None


def inspect_pdf_bytes(pdf_bytes):
    """僅用標準函式庫驗證 PDF 基本結構、偵測加密並從頁面樹算出實際頁數。"""
    if not isinstance(pdf_bytes, (bytes, bytearray)) or len(pdf_bytes) < 16:
        return None, "deck_pdf_invalid"
    if not _PDF_HEADER_RE.match(pdf_bytes[:16]):
        return None, "deck_pdf_invalid"
    if b"%%EOF" not in pdf_bytes[-1024:]:
        return None, "deck_pdf_invalid"

    objects, trailers, scan_err = _scan_pdf_objects_and_trailers(bytes(pdf_bytes))
    if scan_err is not None:
        return None, scan_err

    root_num = None
    for tr in trailers:
        if re.search(rb"/Encrypt\b", tr):
            return None, "deck_pdf_encrypted"
        m_root = re.search(rb"/Root\s+([0-9]{1,12})\s+[0-9]{1,12}\s+R\b", tr)
        if m_root is not None:
            root_num = int(m_root.group(1))

    if root_num is None:
        catalog_nums = [
            num for num, body in objects.items()
            if re.search(rb"/Type\s*/Catalog\b", body)
        ]
        if len(catalog_nums) != 1:
            return None, "deck_pdf_invalid"
        root_num = catalog_nums[0]

    root_body = objects.get(root_num)
    if root_body is None:
        return None, "deck_pdf_invalid"
    root_dict = _extract_first_pdf_dict(root_body)
    if root_dict is None:
        return None, "deck_pdf_invalid"
    m_pages = re.search(rb"/Pages\s+([0-9]{1,12})\s+[0-9]{1,12}\s+R\b", root_dict)
    if m_pages is None:
        return None, "deck_pdf_invalid"
    pages_root = int(m_pages.group(1))

    visited = set()

    def _walk_pages(obj_num, depth):
        if depth > MAX_PDF_TREE_DEPTH or obj_num in visited:
            return None
        visited.add(obj_num)
        body = objects.get(obj_num)
        if body is None:
            return None
        d = _extract_first_pdf_dict(body)
        if d is None:
            return None
        if re.search(rb"/Type\s*/Pages\b", d):
            m_cnt = re.search(rb"/Count\s+([0-9]{1,12})\b", d)
            m_kids = re.search(rb"/Kids\s*\[([^\]]*)\]", d, re.S)
            if m_cnt is None or m_kids is None:
                return None
            declared_cnt = int(m_cnt.group(1))
            if declared_cnt <= 0:
                return None
            kids = [int(x) for x in re.findall(rb"([0-9]{1,12})\s+[0-9]{1,12}\s+R\b", m_kids.group(1))]
            if not kids:
                return None
            total = 0
            for kid in kids:
                sub = _walk_pages(kid, depth + 1)
                if sub is None:
                    return None
                total += sub
            if total != declared_cnt:
                return None
            return total
        if re.search(rb"/Type\s*/Page\b", d):
            return 1
        return None

    page_count = _walk_pages(pages_root, 0)
    if page_count is None or page_count < 1:
        return None, "deck_pdf_invalid"
    return page_count, None


def _load_json_input(source, invalid_code, *, _after_read_hook=None):
    """載入 dict 或檔案路徑（拒絕 symlink 與不合法 JSON）。"""
    if isinstance(source, dict):
        if not well_formed(source):
            return None, invalid_code
        return source, None
    if isinstance(source, (str, Path)):
        raw, read_err = _read_regular_file_checked(
            source,
            max_bytes=MAX_DECK_BYTES,
            non_regular_code=invalid_code,
            _after_read_hook=_after_read_hook,
        )
        if read_err is not None:
            return None, read_err
        try:
            data = jsjson.loads(raw)
        except RelayError as exc:
            if exc.code == "json_utf8":
                return None, "deck_utf8"
            return None, invalid_code
        if not isinstance(data, dict) or not well_formed(data):
            return None, invalid_code
        return data, None
    return None, invalid_code


def _extract_fetch_row(
    receipt,
    actual_pdf_sha256,
    *,
    stock_code=None,
    doc_date=None,
    fn_code=None,
    fn_date=None,
    fn_mops_name=None,
):
    """從 4a `relay-fetch/v1` 收據挑選對應的 `deck_pdf` 請求列。"""
    if not isinstance(receipt, dict) or receipt.get("schema") != FETCH_SCHEMA:
        return None, "deck_fetch_receipt_invalid"
    rows = receipt.get("rows")
    if not isinstance(rows, list) or not rows or not all(isinstance(r, dict) for r in rows):
        return None, "deck_fetch_receipt_invalid"

    deck_rows = [r for r in rows if r.get("kind") == "deck_pdf"]
    if not deck_rows:
        return None, "deck_fetch_receipt_invalid"
    if len(deck_rows) == 1:
        return deck_rows[0], None

    sha_ok_rows = [
        r for r in deck_rows
        if r.get("sha256") == actual_pdf_sha256
        and type(r.get("http_status")) is int
        and r.get("http_status") == 200
        and r.get("result_code") in FETCH_ALLOWED_RESULT_CODES
    ]
    if len(sha_ok_rows) == 1:
        return sha_ok_rows[0], None
    if len(sha_ok_rows) > 1:
        cand = list(sha_ok_rows)
        if fn_mops_name is not None:
            cand = [r for r in cand if r.get("filename") == fn_mops_name]
        eff_code = stock_code or fn_code
        if eff_code is not None:
            cand = [r for r in cand if r.get("co_id") == eff_code]
        eff_date = doc_date or fn_date
        if eff_date is not None:
            cand = [r for r in cand if r.get("filename_date") == eff_date]
        if len(cand) == 1:
            return cand[0], None
        if not cand:
            return None, "deck_fetch_receipt_invalid"
        try:
            sigs = {
                jsjson.canonical([
                    r.get("url"),
                    r.get("co_id"),
                    r.get("filename"),
                    r.get("filename_date"),
                    r.get("bytes"),
                ])
                for r in cand
            }
        except (TypeError, RelayError):
            return None, "deck_fetch_receipt_invalid"
        if len(sigs) == 1:
            return cand[0], None
        return None, "deck_fetch_receipt_invalid"

    cand = deck_rows
    eff_code = stock_code or fn_code
    eff_date = doc_date or fn_date
    if fn_mops_name is not None:
        cand = [r for r in cand if r.get("filename") == fn_mops_name]
    if eff_code is not None:
        cand = [r for r in cand if r.get("co_id") == eff_code]
    if eff_date is not None:
        cand = [r for r in cand if r.get("filename_date") == eff_date]
    if len(cand) == 1:
        return cand[0], None
    return None, "deck_fetch_receipt_invalid"


def _parse_pdf_filename(pdf_name, actual_pdf_sha256):
    """僅接受三種 PDF 檔名（命名格式、MOPS 原名、4a SHA-256 檔名），其餘一律拒收。"""
    m_named = _PDF_NAMED_RE.match(pdf_name)
    if m_named:
        code, name, ymd = m_named.groups()
        date_str = f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:8]}"
        errs = []
        if not TW_CODE.match(code):
            errs.append("deck_missing_stock_code")
            code = None
        if not is_iso_date(date_str):
            errs.append("deck_missing_date")
            date_str = None
        return code, name, date_str, errs

    m_mops = _PDF_MOPS_RE.match(pdf_name)
    if m_mops:
        code, ymd = m_mops.groups()
        date_str = f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:8]}"
        errs = []
        if not TW_CODE.match(code):
            errs.append("deck_missing_stock_code")
            code = None
        if not is_iso_date(date_str):
            errs.append("deck_missing_date")
            date_str = None
        return code, None, date_str, errs

    m_sha = _PDF_SHA_RE.match(pdf_name)
    if m_sha:
        fn_sha = m_sha.group(1)
        errs = [] if fn_sha == actual_pdf_sha256 else ["deck_sha256_mismatch"]
        return None, None, None, errs

    return None, None, None, ["deck_invalid_filename"]


def ingest_verified(
    pdf_path,
    pdftext,
    fetch_receipt,
    *,
    company_name=None,
    stock_code=None,
    doc_date=None,
    existing_decks=(),
    _after_read_hook=None,
):
    """正式原件收件：親自重算 PDF SHA-256 並核對 PDF、4b 抽字、4a 抓取收據三邊一致。"""
    pdf_p = Path(pdf_path)
    pdf_bytes, pdf_err = _read_regular_file_checked(
        pdf_p,
        max_bytes=MAX_PDF_BYTES,
        non_regular_code="deck_pdf_invalid",
        _after_read_hook=_after_read_hook,
    )
    if pdf_err is not None:
        return {
            "ok": False,
            "filename": pdf_p.name,
            "file_sha256": None,
            "eligible": False,
            "codes": [pdf_err],
        }

    actual_pdf_sha256 = sha256(pdf_bytes)
    actual_pdf_bytes = len(pdf_bytes)
    codes = []

    actual_pdf_pages, pdf_struct_err = inspect_pdf_bytes(pdf_bytes)
    if pdf_struct_err is not None:
        codes.append(pdf_struct_err)

    pt_data, pt_load_err = _load_json_input(pdftext, "deck_pdftext_invalid")
    if pt_load_err is not None:
        codes.append(pt_load_err)
    fr_data, fr_load_err = _load_json_input(fetch_receipt, "deck_fetch_receipt_invalid")
    if fr_load_err is not None:
        codes.append(fr_load_err)

    if pt_data is None or fr_data is None:
        return {
            "ok": False,
            "filename": pdf_p.name,
            "file_sha256": actual_pdf_sha256,
            "eligible": False,
            "codes": _dedup(codes),
        }

    # 先解析磁碟 PDF 檔名（供 4a 多列收據消歧與三邊比對）。
    fn_code, fn_name, fn_date, pdf_fn_errs = _parse_pdf_filename(pdf_p.name, actual_pdf_sha256)
    fn_mops_name = pdf_p.name if _PDF_MOPS_RE.match(pdf_p.name) else None

    # 1. 檢查 4a 抓取收據（relay-fetch/v1）。
    row, row_err = _extract_fetch_row(
        fr_data,
        actual_pdf_sha256,
        stock_code=stock_code,
        doc_date=doc_date,
        fn_code=fn_code,
        fn_date=fn_date,
        fn_mops_name=fn_mops_name,
    )
    captured_at = None
    source_url = None
    url_code, url_date, url_mops_filename = None, None, None
    row_co_id, row_filename_date = None, None
    if row_err is not None:
        codes.append(row_err)
    else:
        http_status = row.get("http_status")
        if type(http_status) is not int or http_status != 200:
            codes.append("deck_fetch_receipt_not_ok")
        result_code = row.get("result_code")
        if not isinstance(result_code, str) or result_code not in FETCH_ALLOWED_RESULT_CODES:
            codes.append("deck_fetch_receipt_not_ok")
        raw_cap = row.get("captured_at")
        if not isinstance(raw_cap, str):
            codes.append("deck_fetch_receipt_invalid")
        else:
            try:
                parse_time(raw_cap)
                captured_at = raw_cap
            except RelayError:
                codes.append("deck_fetch_receipt_invalid")
        rec_bytes = row.get("bytes")
        if type(rec_bytes) is not int or rec_bytes <= 0:
            codes.append("deck_fetch_receipt_invalid")
        elif rec_bytes != actual_pdf_bytes:
            codes.append("deck_fetch_bytes_mismatch")
        rec_sha = row.get("sha256")
        if not isinstance(rec_sha, str) or not HEX64.match(rec_sha):
            codes.append("deck_invalid_sha256")
        elif rec_sha != actual_pdf_sha256:
            codes.append("deck_sha256_mismatch")

        source_url = row.get("url")
        url_codes = _validate_url(source_url, None, None)
        if url_codes:
            codes.extend(url_codes)
        else:
            m_url = _MOPS_URL_RE.match(source_url)
            if m_url:
                url_code = m_url.group(1)
                ymd = m_url.group(2)
                url_date = f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:8]}"
                url_mops_filename = source_url.rsplit("/", 1)[-1]

        raw_co = row.get("co_id")
        if not isinstance(raw_co, str) or not TW_CODE.match(raw_co):
            codes.append("deck_fetch_receipt_invalid")
        else:
            row_co_id = raw_co

        raw_rfn = row.get("filename")
        if not isinstance(raw_rfn, str) or not _PDF_MOPS_RE.match(raw_rfn):
            codes.append("deck_fetch_receipt_invalid")
        elif url_mops_filename is not None and raw_rfn != url_mops_filename:
            codes.append("deck_fetch_receipt_invalid")

        raw_fdate = row.get("filename_date")
        if not is_iso_date(raw_fdate):
            codes.append("deck_fetch_receipt_invalid")
        else:
            row_filename_date = raw_fdate

    # 2. 檢查 4b 逐頁文字輸出（relay-pdftext/v1）。
    tool_version = None
    pt_page_count = None
    pt_pages = None
    pt_fn_code, pt_fn_name, pt_fn_date = None, None, None
    if pt_data.get("schema") != PDFTEXT_SCHEMA:
        codes.append("deck_pdftext_invalid")
    else:
        pt_src = pt_data.get("source")
        if not isinstance(pt_src, dict):
            codes.append("deck_pdftext_invalid")
        else:
            pt_sha = pt_src.get("sha256")
            if not isinstance(pt_sha, str) or not HEX64.match(pt_sha):
                codes.append("deck_invalid_sha256")
            elif pt_sha != actual_pdf_sha256:
                codes.append("deck_sha256_mismatch")

            pt_bytes = pt_src.get("bytes")
            if type(pt_bytes) is not int or pt_bytes <= 0:
                codes.append("deck_pdftext_invalid")
            elif pt_bytes != actual_pdf_bytes:
                codes.append("deck_pdftext_bytes_mismatch")

            pt_fname = pt_src.get("filename")
            if not isinstance(pt_fname, str) or not pt_fname.strip():
                codes.append("deck_pdftext_invalid")
            else:
                pt_fn_code, pt_fn_name, pt_fn_date, pt_fn_errs = _parse_pdf_filename(
                    pt_fname, actual_pdf_sha256
                )
                codes.extend(pt_fn_errs)

        pt_env = pt_data.get("environment")
        raw_tv = pt_env.get("tool_version") if isinstance(pt_env, dict) else None
        if not isinstance(raw_tv, str) or not raw_tv.strip():
            codes.append("deck_pdftext_invalid")
        else:
            tool_version = raw_tv.strip()

        pt_pc = pt_data.get("page_count")
        if type(pt_pc) is not int or pt_pc < 1:
            codes.append("deck_missing_page_count")
        else:
            pt_page_count = pt_pc

        raw_pages = pt_data.get("pages")
        if not isinstance(raw_pages, list) or not raw_pages:
            codes.append("deck_missing_page_markers")
        else:
            pt_pages = raw_pages

    built_inputs = []
    if pt_pages is not None:
        if pt_page_count is not None and len(pt_pages) != pt_page_count:
            codes.append("deck_page_count_mismatch")
        if actual_pdf_pages is not None:
            if pt_page_count is not None and pt_page_count != actual_pdf_pages:
                codes.append("deck_page_count_mismatch")
            elif len(pt_pages) != actual_pdf_pages:
                codes.append("deck_page_count_mismatch")

        pnums = []
        for item in pt_pages:
            if not isinstance(item, dict):
                codes.append("deck_pdftext_invalid")
                continue
            pnum = item.get("page_number")
            ptext = item.get("page_text")
            psha = item.get("page_text_sha256")
            tsrc = item.get("text_source")
            has_pkind = "page_kind" in item
            pkind = item.get("page_kind")

            if type(pnum) is not int or pnum < 1:
                codes.append("deck_page_sequence")
            else:
                pnums.append(pnum)

            if not isinstance(ptext, str):
                codes.append("deck_pdftext_invalid")
            elif not well_formed(ptext):
                codes.append("deck_surrogate")

            if not isinstance(psha, str) or not HEX64.match(psha):
                codes.append("deck_invalid_sha256")
            elif isinstance(ptext, str) and psha != sha256(ptext):
                codes.append("deck_page_sha256_mismatch")

            if tsrc not in VERIFIED_TEXT_SOURCES:
                codes.append("deck_verified_text_source_invalid")
            if not has_pkind or pkind not in PDFTEXT_PAGE_KINDS:
                codes.append("deck_verified_text_source_invalid")
            elif pkind in ("mixed", "image_ocr") and tsrc != "image_ocr":
                codes.append("deck_verified_text_source_invalid")
            elif pkind == "text_layer" and tsrc != "text_layer":
                codes.append("deck_verified_text_source_invalid")
            elif pkind == "blank" and (not isinstance(ptext, str) or ptext.strip()):
                codes.append("deck_verified_text_source_invalid")

            if isinstance(ptext, str) and type(pnum) is int and tsrc in VERIFIED_TEXT_SOURCES:
                built_inputs.append((pnum, ptext, tsrc))

        if len(pnums) == len(pt_pages):
            if len(set(pnums)) != len(pnums):
                codes.append("deck_duplicate_page")
            if pnums != list(range(1, len(pnums) + 1)):
                codes.append("deck_page_sequence")

        if built_inputs and not any(ptext.strip() for _, ptext, _ in built_inputs):
            codes.append("deck_all_pages_blank")

    # 3. 核對 PDF 檔名白名單與公司代號、日期、公司名稱一致。
    codes.extend(pdf_fn_errs)

    code_candidates = []
    for cand in (stock_code, url_code, row_co_id, fn_code, pt_fn_code):
        if cand is not None:
            if not isinstance(cand, str) or not TW_CODE.match(cand):
                codes.append("deck_missing_stock_code")
            else:
                code_candidates.append(cand)
    if not code_candidates:
        codes.append("deck_missing_stock_code")
    elif len(set(code_candidates)) > 1:
        codes.append("deck_stock_code_mismatch")

    date_candidates = []
    for cand in (doc_date, url_date, row_filename_date, fn_date, pt_fn_date):
        if cand is not None:
            if not is_iso_date(cand):
                codes.append("deck_missing_date")
            else:
                date_candidates.append(cand)
    if not date_candidates:
        codes.append("deck_missing_date")
    elif len(set(date_candidates)) > 1:
        codes.append("deck_date_mismatch")

    raw_company_candidates = [c for c in (company_name, fn_name, pt_fn_name) if c is not None]
    if not raw_company_candidates:
        codes.append("deck_missing_company_name")
    else:
        norm_companies = []
        for raw_c in raw_company_candidates:
            norm_c = normalize_company_name(raw_c)
            if not norm_c:
                codes.append("deck_missing_company_name")
            else:
                norm_companies.append(norm_c)
        if len(set(norm_companies)) > 1:
            codes.append("deck_company_name_mismatch")

    codes = _dedup(codes)
    if codes:
        return {
            "ok": False,
            "filename": pdf_p.name,
            "file_sha256": actual_pdf_sha256,
            "eligible": False,
            "codes": codes,
        }

    resolved_code = code_candidates[0]
    resolved_date = date_candidates[0]
    resolved_company = raw_company_candidates[0].strip()
    pages = [
        build_page(ptext, page_number=pnum, text_source=tsrc)
        for pnum, ptext, tsrc in built_inputs
    ]
    content_sha = compute_content_sha256(pages)
    deck_obj = {
        "schema": SCHEMA,
        "doc_id": f"{resolved_code}:{resolved_date}:{actual_pdf_sha256[:12]}",
        "filename": pdf_p.name,
        "stock_code": resolved_code,
        "company_name": resolved_company,
        "doc_date": resolved_date,
        "source_url": source_url,
        "original_sha256": actual_pdf_sha256,
        "file_sha256": actual_pdf_sha256,
        "declared_pages": pt_page_count,
        "page_count": len(pages),
        "original": "verified",
        "eligible": True,
        "intake_source": "verified",
        "content_sha256": content_sha,
        "verification": {
            "fetch_schema": FETCH_SCHEMA,
            "pdftext_schema": PDFTEXT_SCHEMA,
            "captured_at": captured_at,
            "pdf_bytes": actual_pdf_bytes,
            "tool_version": tool_version,
        },
        "pages": pages,
    }

    if existing_decks:
        verified_existing = [d for d in existing_decks if d.get("intake_source") == "verified"]
        legacy_existing = [d for d in existing_decks if d.get("intake_source") != "verified"]
        dup_codes, dup_of, dup_matches = check_duplicate(deck_obj, verified_existing)
        if dup_codes:
            return {
                "ok": False,
                "filename": deck_obj["filename"],
                "file_sha256": actual_pdf_sha256,
                "eligible": False,
                "codes": dup_codes,
                "duplicate_of": dup_of,
                "duplicate_matches": dup_matches,
            }
        _, _, legacy_matches = check_duplicate(deck_obj, legacy_existing)
        if legacy_matches:
            deck_obj["verification"]["legacy_duplicate_matches"] = legacy_matches

    return {"ok": True, "deck": deck_obj}


def verify_deck_original(deck_obj, pdf_path, *, _after_read_hook=None):
    """使用前再次複查已驗證簡報之磁碟 PDF 原件與逐頁文字指紋是否仍完好一致（不重發 eligible）。"""
    if (
        not isinstance(deck_obj, dict)
        or deck_obj.get("intake_source") != "verified"
        or deck_obj.get("original") != "verified"
        or deck_obj.get("eligible") is not True
    ):
        return {"ok": False, "original_intact": False, "codes": ["deck_metadata_missing"]}

    expected_sha = deck_obj.get("original_sha256")
    if not isinstance(expected_sha, str) or not HEX64.match(expected_sha):
        return {"ok": False, "original_intact": False, "codes": ["deck_invalid_sha256"]}

    verif = deck_obj.get("verification")
    verif_ok = (
        isinstance(verif, dict)
        and verif.get("fetch_schema") == FETCH_SCHEMA
        and verif.get("pdftext_schema") == PDFTEXT_SCHEMA
        and isinstance(verif.get("captured_at"), str)
        and type(verif.get("pdf_bytes")) is int
        and verif["pdf_bytes"] > 0
        and isinstance(verif.get("tool_version"), str)
        and bool(verif["tool_version"].strip())
    )
    if verif_ok:
        try:
            parse_time(verif["captured_at"])
        except RelayError:
            verif_ok = False

    pdf_bytes, pdf_err = _read_regular_file_checked(
        pdf_path,
        max_bytes=MAX_PDF_BYTES,
        non_regular_code="deck_pdf_invalid",
        _after_read_hook=_after_read_hook,
    )
    if pdf_err is not None:
        return {"ok": False, "original_intact": False, "codes": [pdf_err]}

    codes = []
    if not verif_ok:
        codes.append("deck_metadata_missing")

    d_code = deck_obj.get("stock_code")
    d_date = deck_obj.get("doc_date")
    d_id = deck_obj.get("doc_id")
    d_url = deck_obj.get("source_url")
    if not isinstance(d_code, str) or not TW_CODE.match(d_code) or not is_iso_date(d_date):
        codes.append("deck_metadata_missing")
    else:
        if d_id != f"{d_code}:{d_date}:{expected_sha[:12]}":
            codes.append("deck_metadata_missing")
        codes.extend(_validate_url(d_url, d_code, d_date))

    actual_sha = sha256(pdf_bytes)
    if actual_sha != expected_sha:
        codes.append("deck_sha256_mismatch")

    if verif_ok and len(pdf_bytes) != verif["pdf_bytes"]:
        codes.append("deck_fetch_bytes_mismatch")

    actual_pages, pdf_struct_err = inspect_pdf_bytes(pdf_bytes)
    if pdf_struct_err is not None:
        codes.append(pdf_struct_err)
    elif actual_pages != deck_obj.get("page_count"):
        codes.append("deck_page_count_mismatch")

    pages = deck_obj.get("pages")
    if not isinstance(pages, list) or not pages or len(pages) != deck_obj.get("page_count"):
        codes.append("deck_metadata_missing")
    else:
        pages_valid = True
        pnums = []
        for page in pages:
            if not isinstance(page, dict):
                codes.append("deck_metadata_missing")
                pages_valid = False
                continue
            pnum = page.get("page_number")
            if type(pnum) is not int or pnum < 1:
                codes.append("deck_page_sequence")
                pages_valid = False
            else:
                pnums.append(pnum)
            ptext = page.get("page_text")
            psha = page.get("page_text_sha256")
            tsrc = page.get("text_source")
            if tsrc not in VERIFIED_TEXT_SOURCES:
                codes.append("deck_verified_text_source_invalid")
            if not isinstance(ptext, str) or not well_formed(ptext) or not isinstance(psha, str) or not HEX64.match(psha):
                codes.append("deck_metadata_missing")
                pages_valid = False
            elif sha256(ptext) != psha:
                codes.append("deck_page_sha256_mismatch")
        if len(pnums) == len(pages) and pnums != list(range(1, len(pages) + 1)):
            codes.append("deck_page_sequence")
        if pages_valid:
            expected_csha = deck_obj.get("content_sha256")
            if not isinstance(expected_csha, str) or not HEX64.match(expected_csha):
                codes.append("deck_metadata_missing")
            elif compute_content_sha256(pages) != expected_csha:
                codes.append("deck_content_sha256_mismatch")

    codes = _dedup(codes)
    if codes:
        return {"ok": False, "original_intact": False, "codes": codes}
    return {"ok": True, "original_intact": True, "original_sha256": actual_sha}


def ingest_dir(directory):
    """唯讀掃描本機舊批 markdown 資料夾。略過 `00-` 開頭索引檔；依日期先後去重；拒絕任何符號連結。"""
    root = Path(directory)
    if root.is_symlink() or not root.is_dir():
        raise RelayError("deck_dir_invalid")

    entries = sorted(root.iterdir(), key=lambda p: p.name)
    skipped_index_files = []
    parsed_ok = []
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
        if not res["ok"]:
            rejected.append({"filename": entry.name, "file_sha256": file_sha, "codes": res["codes"]})
            continue

        parsed_ok.append((entry.name, file_sha, res["deck"]))

    # 依文件日期先後（同日再依檔名）判重，確保較晚日期的檔案不會反過來擠掉較早的檔案。
    for fname, file_sha, deck_obj in sorted(parsed_ok, key=lambda item: (item[2]["doc_date"], item[0])):
        dup_codes, dup_of, dup_matches = check_duplicate(deck_obj, accepted)
        if dup_codes:
            rejected.append({
                "filename": fname,
                "file_sha256": file_sha,
                "codes": dup_codes,
                "duplicate_of": dup_of,
                "duplicate_matches": dup_matches,
            })
            continue
        accepted.append(deck_obj)

    accepted.sort(key=lambda d: d["filename"])
    rejected.sort(key=lambda r: r["filename"])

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
