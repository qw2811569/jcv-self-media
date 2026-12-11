"""公開資訊觀測站（MOPS）原件抓取、驗證、去重存證與重核模組（RAG 第 4a 項）。

僅使用 Python 標準函式庫與既有共用模組，不呼叫任何 AI、不依賴 Obsidian 或外部瀏覽器、
不寫死本機路徑。所有對外網址一律由程式組裝並嚴格白名單驗證，不跟隨轉址，
並以本機跨工作樹共用帳本鎖、每日限額、單線程最少間隔 5 秒與擋頁熔斷保護來源站點。
"""

from __future__ import annotations

import contextlib
import datetime as dt
import http.client
from html.parser import HTMLParser
import os
from pathlib import Path
import re
import ssl
import tempfile
import time
from urllib import parse as urlparse

from . import jsjson
from .common import (
    TAIPEI,
    TW_CODE,
    RelayError,
    is_iso_date,
    locked,
    safe_dir,
    sha256,
    taipei_now,
    write_atomic,
)

SCHEMA = "relay-fetch/v1"
LEDGER_SCHEMA = "relay-fetch-ledger/v1"
PACING_SCHEMA = "relay-fetch-pacing/v1"
INDEX_SCHEMA = "relay-fetch-index/v1"
CHECKPOINT_SCHEMA = "relay-fetch-checkpoint/v1"

ALLOWED_HOST = "mopsov.twse.com.tw"
ALLOWED_SCHEME = "https"
ALLOWED_PORT = 443
# 固定使用一般工具名稱，不含人名、信箱或專案名稱，且不輪替偽裝。
USER_AGENT = "python-http-client/1.0"

DEFAULT_LEDGER_DIR_REL = Path(".local") / "state" / "jcv-self-media" / "mops-fetch-ledger"
DEFAULT_DAILY_LIMIT = 120
MAX_DAILY_LIMIT = 120
DEFAULT_MIN_INTERVAL = 5.0
DEFAULT_TIMEOUT = 30.0
DEFAULT_MAX_PDF_BYTES = 50 * 1024 * 1024
DEFAULT_MAX_HTML_BYTES = 20 * 1024 * 1024
_NON_200_SNIPPET_BYTES = 65536

EXIT_OK = 0
EXIT_ERROR = 2
EXIT_FAILED = 3
EXIT_BLOCKED = 42
EXIT_DAILY_CAP = 43

HEX64 = re.compile(r"^[a-f0-9]{64}\Z")
VALID_TYPEK = frozenset({"sii", "otc", "rotc", "pub", "all"})
DECK_FILENAME_RE = re.compile(r"^([0-9]{4,6}[A-Z]?)((?:19|20)[0-9]{6})([ME])([0-9]{3})\.pdf\Z")
_DECK_UNSUPPORTED_FMT_RE = re.compile(
    r"^([0-9]{4,6}[A-Z]?)((?:19|20)[0-9]{6})([ME])([0-9]{3})\.(?:pptx?|docx?|xlsx?|zip)\Z",
    re.I,
)
_PDF_HEADER_RE = re.compile(rb"^%PDF-[12]\.[0-9]")
_ROC_DATE_RE = re.compile(r"^([0-9]{2,3})/([0-9]{1,2})/([0-9]{1,2})\Z")
_YM_RE = re.compile(r"^([0-9]{4})-([0-9]{2})\Z")
_PERIOD_RE = re.compile(r"^([0-9]{4})Q([1-4])\Z")
_ONCLICK_FILENAME_RE = re.compile(r"""fileName\.value\s*=\s*["']([^"']+)["']""")
_EXTERNAL_URL_RE = re.compile(r"https?://[^\s<>\"'()（）「」『』【】、，。；！？\u4e00-\u9fff]+")
_META_CHARSET_RE = re.compile(r"<meta\b[^>]*charset\s*=\s*['\"]?([A-Za-z0-9._-]+)", re.I)
_CONTENT_TYPE_CHARSET_RE = re.compile(r"charset\s*=\s*['\"]?([A-Za-z0-9._-]+)", re.I)
_TITLE_TAG_RE = re.compile(r"<title\b[^>]*>(.*?)</title>", re.I | re.S)
_HEADER_DIV_RE = re.compile(r"<div\b[^>]*class\s*=\s*['\"]?header['\"]?[^>]*>(.*?)</div>\s*</div>", re.I | re.S)

_WAF_UNMISTAKABLE_RE = re.compile(
    r"THE\s+PAGE\s+CANNOT\s+BE\s+ACCESSED"
    r"|The\s+requested\s+URL\s+was\s+rejected"
    r"|Your\s+support\s+ID\s+is",
    re.I,
)
_BLOCK_SHORT_PAGE_RE = re.compile(
    r"over\s+query\s+limit"
    r"|Access\s+Denied"
    r"|Request\s+Rejected"
    r"|Attention\s+Required"
    r"|Web\s+Application\s+Firewall"
    r"|查詢過於頻繁|過度頻繁|請勿頻繁|請求過於頻繁"
    r"|基於資安考量|安全性考量|安全機制阻擋|存取遭拒|禁止存取"
    r"|IP\s*已被封鎖|暫時封鎖|偵測到異常|請輸入驗證碼",
    re.I,
)
_SOFT_NOT_FOUND_RE = re.compile(
    r"檔案不存在|無此檔案|找不到檔案|查無資料|查無符合條件之資料|資料庫中查無需求資料"
)
_INDIVIDUAL_SCOPE_RE = re.compile(
    r"Individual\s+Financial\s+Report|Parent\s+Company\s+Only|個體財務報|個別財務報",
    re.I,
)

_BLOCKING_CODES = frozenset({
    "http_403_blocked",
    "http_429_rate_limited",
    "blocked_security_page",
    "blocked_cooldown_active",
})
_STORAGE_HALT_CODES = frozenset({
    "url_index_corrupt",
    "blob_integrity_mismatch",
    "state_symlink",
    "storage_error",
})
_LIST_OK_CODES = frozenset({
    "list_ok_with_files",
    "list_ok_partial_files",
    "list_ok_no_files",
    "list_no_sessions",
    "list_ok_unsupported_only",
    "list_ok_external_only",
})
_SUCCESS_CODES = frozenset({"ok", "ok_content_changed"}) | _LIST_OK_CODES

AVAILABILITY_NOTE = "檔名日期為法說會日期，上傳日不明；不可作為當時已公開之證明"


def default_ledger_dir() -> Path:
    """跨工作樹共用的本機帳本目錄（以使用者家目錄推算，不寫死絕對路徑）。"""
    return Path.home() / DEFAULT_LEDGER_DIR_REL


# ---------------------------------------------------------------------------
# 民國年與日期工具
# ---------------------------------------------------------------------------

def gregorian_to_roc(year: int) -> int:
    if type(year) is not int or year < 1912 or year > 2111:
        raise RelayError("invalid_year", str(year))
    return year - 1911


def roc_to_gregorian(roc_year: int) -> int:
    if type(roc_year) is not int or roc_year < 1 or roc_year > 200:
        raise RelayError("invalid_roc_year", str(roc_year))
    return roc_year + 1911


def iter_year_months(start_ym: str, end_ym: str) -> list[tuple[int, int, int]]:
    """依起訖年月（YYYY-MM）跨年逐月列舉 (西元年, 民國年, 月)。"""
    if not isinstance(start_ym, str) or not isinstance(end_ym, str):
        raise RelayError("invalid_year_month")
    m1 = _YM_RE.match(start_ym.strip())
    m2 = _YM_RE.match(end_ym.strip())
    if not m1 or not m2:
        raise RelayError("invalid_year_month")
    y1, mo1 = int(m1.group(1)), int(m1.group(2))
    y2, mo2 = int(m2.group(1)), int(m2.group(2))
    if not (1 <= mo1 <= 12 and 1 <= mo2 <= 12):
        raise RelayError("invalid_year_month")
    gregorian_to_roc(y1)
    gregorian_to_roc(y2)
    if (y1, mo1) > (y2, mo2):
        raise RelayError("invalid_year_month_range", f"{start_ym}>{end_ym}")
    out: list[tuple[int, int, int]] = []
    cy, cmo = y1, mo1
    while (cy, cmo) <= (y2, mo2):
        out.append((cy, gregorian_to_roc(cy), cmo))
        cmo += 1
        if cmo > 12:
            cmo = 1
            cy += 1
    return out


def parse_roc_date(text: str) -> str:
    """民國日期 YYY/MM/DD（或 YYY/M/D）轉為 ISO YYYY-MM-DD。"""
    if not isinstance(text, str):
        raise RelayError("invalid_roc_date")
    m = _ROC_DATE_RE.match(text.strip())
    if not m:
        raise RelayError("invalid_roc_date", text.strip()[:40])
    roc_y, month, day = int(m.group(1)), int(m.group(2)), int(m.group(3))
    west_y = roc_to_gregorian(roc_y)
    iso = f"{west_y:04d}-{month:02d}-{day:02d}"
    if not is_iso_date(iso):
        raise RelayError("invalid_roc_date", iso)
    return iso


def parse_conference_date(raw: str) -> dict:
    """解析法說會單日（115/11/10）或多日場次（115/11/17 至 115/11/18）。"""
    if not isinstance(raw, str) or not raw.strip():
        raise RelayError("invalid_conference_date")
    cleaned = " ".join(raw.split())
    parts = re.split(r"\s*(?:至|到|[~～\-－])\s*", cleaned)
    if len(parts) == 1:
        start = parse_roc_date(parts[0])
        return {"raw": cleaned, "start": start, "end": start, "is_multi_day": False, "date_status": "parsed"}
    if len(parts) == 2:
        start = parse_roc_date(parts[0])
        end = parse_roc_date(parts[1])
        if end < start:
            raise RelayError("invalid_conference_date", "end_before_start")
        return {"raw": cleaned, "start": start, "end": end, "is_multi_day": end > start, "date_status": "parsed"}
    raise RelayError("invalid_conference_date", cleaned[:40])


def parse_period(period: str) -> tuple[int, int]:
    """解析財報期別 YYYYQ1..YYYYQ4。"""
    if not isinstance(period, str):
        raise RelayError("invalid_period")
    m = _PERIOD_RE.match(period.strip().upper())
    if not m:
        raise RelayError("invalid_period", str(period)[:20])
    year, season = int(m.group(1)), int(m.group(2))
    gregorian_to_roc(year)
    return year, season


# ---------------------------------------------------------------------------
# 代號、檔名與網址白名單（只組裝不收任意網址，並強制正規唯一寫法）
# ---------------------------------------------------------------------------

def validate_co_id(co_id: str) -> str:
    if not isinstance(co_id, str):
        raise RelayError("invalid_co_id")
    code = co_id.strip()
    if not TW_CODE.match(code):
        raise RelayError("invalid_co_id", code[:20])
    return code


def validate_deck_filename(filename: str, expected_co_id: str | None = None) -> dict:
    """嚴格檢查法說會列表裡的簡報檔名；擋掉 ../、別家代號、英文版、不支援格式與非標準字元。"""
    if not isinstance(filename, str):
        return {"ok": False, "code": "deck_filename_invalid"}
    fn = filename.strip()
    if (
        not fn
        or not fn.isascii()
        or any(ch.isspace() or ch in "/\\%?#" or ord(ch) < 32 for ch in fn)
        or ".." in fn
    ):
        return {"ok": False, "code": "deck_filename_invalid"}
    m_unsup = _DECK_UNSUPPORTED_FMT_RE.match(fn)
    if m_unsup:
        code_u, _ymd_u, lang_u, _seq_u = m_unsup.groups()
        if lang_u.upper() == "E":
            return {"ok": False, "code": "deck_filename_english_skipped"}
        if expected_co_id is not None and code_u != expected_co_id:
            return {"ok": False, "code": "deck_filename_company_mismatch"}
        return {"ok": False, "code": "deck_format_unsupported"}

    m = DECK_FILENAME_RE.match(fn)
    if not m:
        return {"ok": False, "code": "deck_filename_invalid"}
    code, ymd, lang, seq = m.groups()
    if lang == "E":
        return {"ok": False, "code": "deck_filename_english_skipped"}
    iso_date = f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:8]}"
    if not is_iso_date(iso_date):
        return {"ok": False, "code": "deck_filename_invalid_date"}
    if expected_co_id is not None and code != expected_co_id:
        return {"ok": False, "code": "deck_filename_company_mismatch"}
    return {
        "ok": True,
        "code": "ok",
        "filename": fn,
        "co_id": code,
        "filename_date": iso_date,
        "seq": seq,
    }


def build_conference_list_url(co_id: str, western_year: int, month: int | None = None) -> str:
    code = validate_co_id(co_id)
    roc_year = gregorian_to_roc(int(western_year))
    if month is None:
        mm = ""
    else:
        mo = int(month)
        if not 1 <= mo <= 12:
            raise RelayError("invalid_month", str(month))
        mm = f"{mo:02d}"
    return (
        f"https://{ALLOWED_HOST}/mops/web/ajax_t100sb02_1"
        f"?encodeURIComponent=1&firstin=true&step=1&TYPEK=all"
        f"&co_id={code}&year={roc_year}&month={mm}"
    )


def build_deck_pdf_url(co_id: str, filename: str) -> str:
    code = validate_co_id(co_id)
    checked = validate_deck_filename(filename, expected_co_id=code)
    if not checked["ok"]:
        raise RelayError(checked["code"], str(filename)[:40])
    return f"https://{ALLOWED_HOST}/nas/STR/{checked['filename']}"


def build_financial_report_url(co_id: str, western_year: int, season: int) -> str:
    code = validate_co_id(co_id)
    if type(western_year) is not int or western_year < 1912 or western_year > 2111:
        raise RelayError("invalid_year", str(western_year))
    if type(season) is not int or season not in (1, 2, 3, 4):
        raise RelayError("invalid_season", str(season))
    return (
        f"https://{ALLOWED_HOST}/server-java/t164sb01"
        f"?step=1&CO_ID={code}&SYEAR={western_year}&SSEASON={season}&REPORT_ID=C"
    )


def _normalize_spoke_date(spoke_date: str) -> str:
    if not isinstance(spoke_date, str):
        raise RelayError("invalid_spoke_date")
    s = spoke_date.strip()
    if re.fullmatch(r"[0-9]{8}", s):
        iso = f"{s[:4]}-{s[4:6]}-{s[6:8]}"
    elif is_iso_date(s):
        iso = s
    else:
        raise RelayError("invalid_spoke_date", s[:20])
    if not is_iso_date(iso):
        raise RelayError("invalid_spoke_date", s[:20])
    return iso.replace("-", "")


def _normalize_spoke_time(spoke_time: str) -> str:
    if not isinstance(spoke_time, str):
        raise RelayError("invalid_spoke_time")
    s = spoke_time.strip().replace(":", "")
    if not re.fullmatch(r"[0-9]{6}", s):
        raise RelayError("invalid_spoke_time", spoke_time[:20])
    hh, mm, ss = int(s[:2]), int(s[2:4]), int(s[4:6])
    if not (0 <= hh <= 23 and 0 <= mm <= 59 and 0 <= ss <= 59):
        raise RelayError("invalid_spoke_time", s)
    return s


def build_material_info_url(
    co_id: str,
    spoke_date: str,
    spoke_time: str,
    seq_no: int | str,
    typek: str = "sii",
    *,
    roc_year: int | None = None,
    month: int | None = None,
) -> str:
    code = validate_co_id(co_id)
    ymd = _normalize_spoke_date(spoke_date)
    hms = _normalize_spoke_time(spoke_time)
    if isinstance(seq_no, bool):
        raise RelayError("invalid_seq_no")
    try:
        seq_int = int(str(seq_no).strip())
    except ValueError:
        raise RelayError("invalid_seq_no") from None
    if seq_int < 1:
        raise RelayError("invalid_seq_no")
    if not isinstance(typek, str) or typek not in VALID_TYPEK:
        raise RelayError("invalid_typek", str(typek)[:20])

    derived_roc = gregorian_to_roc(int(ymd[:4]))
    derived_mo = int(ymd[4:6])
    use_roc = derived_roc if roc_year is None else int(roc_year)
    use_mo = derived_mo if month is None else int(month)
    roc_to_gregorian(use_roc)
    if not 1 <= use_mo <= 12:
        raise RelayError("invalid_month", str(use_mo))
    return (
        f"https://{ALLOWED_HOST}/mops/web/ajax_t05st01"
        f"?encodeURIComponent=1&firstin=true&step=2&off=1"
        f"&year={use_roc}&month={use_mo:02d}&seq_no={seq_int}"
        f"&spoke_time={hms}&spoke_date={ymd}&co_id={code}&TYPEK={typek}"
    )


def _parse_exact_query(query: str) -> dict[str, str]:
    if not query:
        return {}
    pairs = urlparse.parse_qsl(query, keep_blank_values=True, strict_parsing=True)
    out: dict[str, str] = {}
    for k, v in pairs:
        if k in out:
            raise RelayError("url_not_allowed", "duplicate_query_key")
        out[k] = v
    return out


def validate_mops_url(url: str) -> dict:
    """驗證網址是否嚴格符合四種 MOPS 規範唯一寫法、小寫主機、無明確埠與無帳密；否則拒絕。"""
    if not isinstance(url, str) or not url or not url.isascii():
        raise RelayError("url_not_allowed", "invalid_string")
    if any(ch.isspace() or ch in "\\%#" or ord(ch) < 32 for ch in url):
        raise RelayError("url_not_allowed", "forbidden_chars")
    try:
        parsed = urlparse.urlsplit(url)
        port = parsed.port
    except ValueError:
        raise RelayError("url_not_allowed", "parse_error") from None

    if parsed.scheme != ALLOWED_SCHEME:
        raise RelayError("url_not_allowed", "scheme")
    if parsed.username is not None or parsed.password is not None or "@" in parsed.netloc:
        raise RelayError("url_not_allowed", "userinfo")
    if parsed.netloc != ALLOWED_HOST or port is not None:
        raise RelayError("url_not_allowed", "host_or_port")
    if parsed.fragment:
        raise RelayError("url_not_allowed", "fragment")

    path = parsed.path
    if path.startswith("/nas/STR/") and not parsed.query:
        filename = path[len("/nas/STR/"):]
        checked = validate_deck_filename(filename)
        if not checked["ok"]:
            raise RelayError("url_not_allowed", checked["code"])
        canonical = build_deck_pdf_url(checked["co_id"], checked["filename"])
        if url != canonical:
            raise RelayError("url_not_allowed", "non_canonical_url")
        return {
            "kind": "deck_pdf",
            "co_id": checked["co_id"],
            "filename": checked["filename"],
            "filename_date": checked["filename_date"],
            "seq": checked["seq"],
        }

    try:
        q = _parse_exact_query(parsed.query)
    except ValueError:
        raise RelayError("url_not_allowed", "bad_query") from None

    if path == "/mops/web/ajax_t100sb02_1":
        expected_keys = {"encodeURIComponent", "firstin", "step", "TYPEK", "co_id", "year", "month"}
        if set(q) != expected_keys:
            raise RelayError("url_not_allowed", "conference_list_keys")
        if (
            q["encodeURIComponent"] != "1"
            or q["firstin"] != "true"
            or q["step"] != "1"
            or q["TYPEK"] != "all"
        ):
            raise RelayError("url_not_allowed", "conference_list_fixed_params")
        code = validate_co_id(q["co_id"])
        if not re.fullmatch(r"[0-9]{2,3}", q["year"]):
            raise RelayError("url_not_allowed", "conference_list_year")
        west_year = roc_to_gregorian(int(q["year"]))
        mo_raw = q["month"]
        if mo_raw != "":
            if not re.fullmatch(r"(?:0[1-9]|1[0-2])", mo_raw):
                raise RelayError("url_not_allowed", "conference_list_month")
        month_val = int(mo_raw) if mo_raw else None
        canonical = build_conference_list_url(code, west_year, month_val)
        if url != canonical:
            raise RelayError("url_not_allowed", "non_canonical_url")
        return {
            "kind": "conference_list",
            "co_id": code,
            "western_year": west_year,
            "roc_year": int(q["year"]),
            "month": month_val,
        }

    if path == "/server-java/t164sb01":
        expected_keys = {"step", "CO_ID", "SYEAR", "SSEASON", "REPORT_ID"}
        if set(q) != expected_keys:
            raise RelayError("url_not_allowed", "financial_keys")
        if q["step"] != "1" or q["REPORT_ID"] != "C":
            raise RelayError("url_not_allowed", "financial_fixed_params")
        code = validate_co_id(q["CO_ID"])
        if not re.fullmatch(r"[0-9]{4}", q["SYEAR"]):
            raise RelayError("url_not_allowed", "financial_year")
        year = int(q["SYEAR"])
        gregorian_to_roc(year)
        if q["SSEASON"] not in ("1", "2", "3", "4"):
            raise RelayError("url_not_allowed", "financial_season")
        season = int(q["SSEASON"])
        canonical = build_financial_report_url(code, year, season)
        if url != canonical:
            raise RelayError("url_not_allowed", "non_canonical_url")
        return {
            "kind": "financial_report",
            "co_id": code,
            "western_year": year,
            "season": season,
            "period": f"{year}Q{season}",
        }

    if path == "/mops/web/ajax_t05st01":
        expected_keys = {
            "encodeURIComponent",
            "firstin",
            "step",
            "off",
            "year",
            "month",
            "seq_no",
            "spoke_time",
            "spoke_date",
            "co_id",
            "TYPEK",
        }
        if set(q) != expected_keys:
            raise RelayError("url_not_allowed", "material_info_keys")
        if (
            q["encodeURIComponent"] != "1"
            or q["firstin"] != "true"
            or q["step"] != "2"
            or q["off"] != "1"
        ):
            raise RelayError("url_not_allowed", "material_info_fixed_params")
        code = validate_co_id(q["co_id"])
        if not re.fullmatch(r"[0-9]{2,3}", q["year"]):
            raise RelayError("url_not_allowed", "material_info_year")
        roc_year = int(q["year"])
        roc_to_gregorian(roc_year)
        if not re.fullmatch(r"(?:0[1-9]|1[0-2])", q["month"]):
            raise RelayError("url_not_allowed", "material_info_month")
        if not re.fullmatch(r"[0-9]+", q["seq_no"]) or int(q["seq_no"]) < 1:
            raise RelayError("url_not_allowed", "material_info_seq_no")
        ymd = _normalize_spoke_date(q["spoke_date"])
        hms = _normalize_spoke_time(q["spoke_time"])
        if q["TYPEK"] not in VALID_TYPEK:
            raise RelayError("url_not_allowed", "material_info_typek")
        canonical = build_material_info_url(
            code,
            ymd,
            hms,
            int(q["seq_no"]),
            q["TYPEK"],
            roc_year=roc_year,
            month=int(q["month"]),
        )
        if url != canonical:
            raise RelayError("url_not_allowed", "non_canonical_url")
        return {
            "kind": "material_info",
            "co_id": code,
            "spoke_date": ymd,
            "spoke_time": hms,
            "seq_no": int(q["seq_no"]),
            "typek": q["TYPEK"],
        }

    raise RelayError("url_not_allowed", "unknown_path")


# ---------------------------------------------------------------------------
# HTML 解碼、可見文字抽取與擋頁／軟性不存在偵測
# ---------------------------------------------------------------------------

def decode_html(raw: bytes, content_type: str | None = None) -> tuple[str, str]:
    """依 HTTP 標頭與檔案開頭第一個 meta charset 決定編碼順序；相容 MOPS Big5/CP950 與 UTF-8。"""
    hints: list[str] = []
    if content_type:
        m_ct = _CONTENT_TYPE_CHARSET_RE.search(content_type)
        if m_ct:
            hints.append(m_ct.group(1).lower())
    head_ascii = raw[:2048].decode("ascii", "ignore")
    m_meta = _META_CHARSET_RE.search(head_ascii)
    if m_meta:
        hints.append(m_meta.group(1).lower())

    prefer_big5 = any(h in ("big5", "big5-hkscs", "big5hkscs", "cp950", "ms950", "x-windows-950") for h in hints)
    candidates = ("cp950", "big5hkscs", "utf-8") if prefer_big5 else ("utf-8", "cp950", "big5hkscs")
    for enc in candidates:
        try:
            return raw.decode(enc, errors="strict"), enc
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace"), "utf-8-replace"


class _VisibleTextParser(HTMLParser):
    _BREAK_TAGS = frozenset({
        "p", "div", "tr", "td", "th", "br", "li", "ul", "ol",
        "h1", "h2", "h3", "h4", "h5", "h6", "table", "section",
        "header", "footer", "hr", "title", "span",
    })
    _SKIP_TAGS = frozenset({"script", "style", "noscript"})

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self._parts: list[str] = []

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t in self._SKIP_TAGS:
            self._skip_depth += 1
        elif self._skip_depth == 0 and t in self._BREAK_TAGS:
            self._parts.append(" ")

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in self._SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
        elif self._skip_depth == 0 and t in self._BREAK_TAGS:
            self._parts.append(" ")

    def handle_data(self, data):
        if self._skip_depth == 0 and data:
            self._parts.append(data)

    def visible_text(self) -> str:
        return " ".join("".join(self._parts).split())


def extract_visible_text(html_text: str) -> str:
    """移除 script/style/noscript、註解與標籤屬性後，回傳正規化空白的可見文字。"""
    parser = _VisibleTextParser()
    parser.feed(html_text)
    parser.close()
    return parser.visible_text()


def visible_text_sha256(html_text: str) -> str:
    return sha256(extract_visible_text(html_text).encode("utf-8"))


def detect_security_block(raw: bytes, visible_text: str | None = None) -> str | None:
    """偵測 MOPS／WAF 安全性擋頁或頻率限制頁（僅在無正常結構或命中明確 WAF 頁時呼叫）。"""
    if visible_text is None:
        decoded, _ = decode_html(raw[:131072])
        visible_text = extract_visible_text(decoded)
    if _WAF_UNMISTAKABLE_RE.search(visible_text):
        return "blocked_security_page"
    if len(raw) <= 65536 and _BLOCK_SHORT_PAGE_RE.search(visible_text):
        return "blocked_security_page"
    return None


def detect_soft_not_found(visible_text: str) -> bool:
    """偵測 HTTP 200 但可見文字為「檔案不存在」／「查無資料」的短頁。"""
    if len(visible_text) >= 16384:
        return False
    return bool(_SOFT_NOT_FOUND_RE.search(visible_text))


# ---------------------------------------------------------------------------
# 表格與四類原件核對
# ---------------------------------------------------------------------------

class _TableParser(HTMLParser):
    """擷取 HTML 表格每一列與儲存格文字、class、超連結與 onclick 檔名。"""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables: list[dict] = []
        self._table: dict | None = None
        self._row: list[dict] | None = None
        self._row_in_thead = False
        self._in_thead = False
        self._cell: dict | None = None
        self._anchor: dict | None = None

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        if t == "table":
            self._table = {"id": attr_map.get("id", ""), "rows": []}
        elif self._table is not None:
            if t == "thead":
                self._in_thead = True
            elif t == "tr":
                self._row = []
                self._row_in_thead = self._in_thead
            elif t in ("td", "th") and self._row is not None:
                self._cell = {
                    "tag": t,
                    "class": attr_map.get("class", ""),
                    "parts": [],
                    "outside_parts": [],
                    "anchors": [],
                }
            elif t == "br" and self._cell is not None:
                self._cell["parts"].append(" ")
                if self._anchor is not None:
                    self._anchor["parts"].append(" ")
                else:
                    self._cell["outside_parts"].append(" ")
            elif t == "a" and self._cell is not None:
                self._anchor = {
                    "href": attr_map.get("href", ""),
                    "onclick": attr_map.get("onclick", ""),
                    "parts": [],
                }

    def handle_endtag(self, tag):
        t = tag.lower()
        if t == "a" and self._anchor is not None and self._cell is not None:
            text = " ".join("".join(self._anchor["parts"]).split())
            self._cell["anchors"].append({
                "href": self._anchor["href"],
                "onclick": self._anchor["onclick"],
                "text": text,
            })
            self._cell["outside_parts"].append(" ")
            self._anchor = None
        elif t in ("td", "th") and self._cell is not None and self._row is not None:
            text = " ".join("".join(self._cell["parts"]).replace("\xa0", " ").split())
            outside_text = " ".join("".join(self._cell["outside_parts"]).replace("\xa0", " ").split())
            self._row.append({
                "tag": self._cell["tag"],
                "class": self._cell["class"],
                "text": text,
                "outside_text": outside_text,
                "anchors": self._cell["anchors"],
            })
            self._cell = None
        elif t == "tr" and self._row is not None and self._table is not None:
            if self._row:
                is_header = self._row_in_thead or all(c["tag"] == "th" for c in self._row)
                self._table["rows"].append({"is_header": is_header, "cells": self._row})
            self._row = None
        elif t == "thead":
            self._in_thead = False
        elif t == "table" and self._table is not None:
            self.tables.append(self._table)
            self._table = None

    def handle_data(self, data):
        if self._cell is not None:
            self._cell["parts"].append(data)
            if self._anchor is None:
                self._cell["outside_parts"].append(data)
        if self._anchor is not None:
            self._anchor["parts"].append(data)


def verify_pdf(raw: bytes, content_type: str | None = None) -> dict:
    """核對 PDF 檔頭 (%PDF-) 與檔尾 (%%EOF)，並先攔截 200 擋頁或不存在訊息。"""
    if not raw:
        return {"ok": False, "code": "empty_body"}
    if not raw.startswith(b"%PDF-"):
        text, _ = decode_html(raw[:131072], content_type=content_type)
        visible = extract_visible_text(text)
        if detect_security_block(raw, visible):
            return {"ok": False, "code": "blocked_security_page"}
        if detect_soft_not_found(visible):
            return {"ok": False, "code": "soft_not_found"}
        return {"ok": False, "code": "pdf_invalid_header"}
    if not _PDF_HEADER_RE.match(raw[:10]):
        return {"ok": False, "code": "pdf_invalid_header"}
    if b"%%EOF" not in raw[-1024:]:
        return {"ok": False, "code": "pdf_truncated_no_eof"}
    return {"ok": True, "code": "ok"}


def _contains_token(text: str, token: str) -> bool:
    pat = re.compile(rf"(?<![0-9A-Za-z]){re.escape(token)}(?![0-9A-Za-z])")
    return bool(pat.search(text))


def verify_financial_report(
    raw: bytes,
    co_id: str,
    western_year: int,
    season: int,
    content_type: str | None = None,
) -> dict:
    """核對 MOPS 合併財報頁的公司代號、期別與合併範圍（REPORT_ID=C）。"""
    if not raw:
        return {"ok": False, "code": "empty_body"}
    text, enc = decode_html(raw, content_type=content_type)

    m_title = _TITLE_TAG_RE.search(text)
    title = " ".join(m_title.group(1).split()) if m_title else ""
    m_hdr = _HEADER_DIV_RE.search(text)
    header_visible = extract_visible_text(m_hdr.group(1)) if m_hdr else ""
    identity_zone = f"{title} {header_visible}".strip()
    visible = extract_visible_text(text)
    if not identity_zone:
        identity_zone = visible[:8192]

    expected_period = f"{western_year}Q{season}"
    roc_year = gregorian_to_roc(western_year)
    zh_period_west = f"{western_year}年第{season}季"
    zh_period_roc = f"{roc_year}年第{season}季"

    # 先確認結構是否已是正式財報頁（避免正常長報表誤中擋頁字樣）。
    has_report_identity = (
        f"{expected_period} Consolidated Financial Report" in identity_zone
        or "Financial report" in title
        or "Consolidated Financial Report" in identity_zone
        or "合併財務報告" in identity_zone
        or "合併財務報表" in identity_zone
    )
    if not has_report_identity:
        if detect_security_block(raw, visible):
            return {"ok": False, "code": "blocked_security_page"}
        if detect_soft_not_found(visible):
            return {"ok": False, "code": "soft_not_found"}

    # 1. 核對公司代號（排除後接「年」或 Q 的西元年份數字，避免如「2026 年第2季」誤當公司代號）
    title_codes = re.findall(r"(?<![0-9A-Za-z])([0-9]{4,6}[A-Z]?)(?![0-9A-Za-z]|\s*年|\s*Q[1-4])", title)
    if title_codes and co_id not in title_codes:
        return {"ok": False, "code": "financial_company_mismatch"}
    if not _contains_token(identity_zone, co_id):
        return {"ok": False, "code": "financial_company_mismatch"}

    # 2. 核對期別（YYYYQ1..4 或 YYYY年第S季）
    title_periods = re.findall(r"\b[0-9]{4}Q[1-4]\b", title)
    if title_periods and expected_period not in title_periods:
        return {"ok": False, "code": "financial_period_mismatch"}
    if (
        expected_period not in identity_zone
        and zh_period_west not in identity_zone
        and zh_period_roc not in identity_zone
    ):
        return {"ok": False, "code": "financial_period_mismatch"}

    # 3. 嚴格在識別區核對合併範圍（不得因個體財報附註提到「合併財務報告」而放行）
    if _INDIVIDUAL_SCOPE_RE.search(identity_zone):
        return {"ok": False, "code": "financial_scope_mismatch"}
    is_consolidated = (
        f"{expected_period} Consolidated Financial Report" in identity_zone
        or "Consolidated Financial Report" in identity_zone
        or "合併財務報告" in identity_zone
        or "合併財務報表" in identity_zone
    )
    if not is_consolidated:
        return {"ok": False, "code": "financial_scope_mismatch"}

    vsha = sha256(visible.encode("utf-8"))
    return {"ok": True, "code": "ok", "encoding": enc, "visible_text_sha256": vsha}


def _extract_material_fields(tables: list[dict]) -> tuple[dict[str, str], str]:
    """從重大訊息頁面表格擷取「標籤欄 → 值欄」精確配對與公司提供者文字。"""
    fields: dict[str, str] = {}
    comp_banner = ""
    for table in tables:
        for row in table["rows"]:
            cells = row["cells"]
            for cell in cells:
                if "compname" in cell["class"].lower() or "本資料由" in cell["text"]:
                    comp_banner = (comp_banner + " " + cell["text"]).strip()
            i = 0
            while i < len(cells) - 1:
                c = cells[i]
                is_label = c["tag"] == "th" or "tblhead" in c["class"].lower()
                if is_label:
                    label = c["text"].strip()
                    val_cell = cells[i + 1]
                    val_is_label = val_cell["tag"] == "th" or "tblhead" in val_cell["class"].lower()
                    if label and not val_is_label and label not in fields:
                        fields[label] = val_cell["text"].strip()
                    i += 2
                else:
                    i += 1
    return fields, comp_banner


def verify_material_info(
    raw: bytes,
    co_id: str,
    content_type: str | None = None,
    *,
    spoke_date: str | None = None,
    spoke_time: str | None = None,
    seq_no: int | None = None,
) -> dict:
    """核對重大訊息全文頁（ajax_t05st01）：逐欄核對公司代號、序號、發言日期與發言時間。"""
    if not raw:
        return {"ok": False, "code": "empty_body"}
    text, enc = decode_html(raw, content_type=content_type)
    visible = extract_visible_text(text)

    if _WAF_UNMISTAKABLE_RE.search(visible):
        return {"ok": False, "code": "blocked_security_page"}

    parser = _TableParser()
    parser.feed(text)
    parser.close()
    fields, comp_banner = _extract_material_fields(parser.tables)

    # 先確認是否為結構正常的重大訊息頁（含序號、發言日期、發言時間、主旨等欄位標籤）
    required_labels = ("序號", "發言日期", "主旨")
    has_structure = all(lbl in fields for lbl in required_labels)
    if not has_structure:
        if detect_security_block(raw, visible):
            return {"ok": False, "code": "blocked_security_page"}
        if detect_soft_not_found(visible):
            return {"ok": False, "code": "soft_not_found"}
        if not _contains_token(visible, co_id):
            return {"ok": False, "code": "material_info_company_mismatch"}
        return {"ok": False, "code": "material_info_invalid_format"}

    # 1. 公司代號必須相符（以「本資料由 (上市公司) <代號> ...」或「公司代號」欄位為準）
    co_zone = fields.get("公司代號") or comp_banner
    if co_zone:
        if not _contains_token(co_zone, co_id):
            return {"ok": False, "code": "material_info_company_mismatch"}
    elif not _contains_token(visible, co_id):
        return {"ok": False, "code": "material_info_company_mismatch"}

    # 2. 逐欄完全比對序號
    if seq_no is not None:
        if fields["序號"].strip() != str(seq_no):
            return {"ok": False, "code": "material_info_seq_mismatch"}

    # 3. 逐欄完全比對發言日期（支援民國 YYY/MM/DD 或西元 YYYY/MM/DD／YYYYMMDD）
    if spoke_date is not None:
        expected_ymd = _normalize_spoke_date(spoke_date)
        raw_date = fields["發言日期"].strip()
        actual_ymd = None
        try:
            actual_ymd = parse_roc_date(raw_date).replace("-", "")
        except RelayError:
            try:
                actual_ymd = _normalize_spoke_date(raw_date.replace("/", "-"))
            except RelayError:
                actual_ymd = None
        if actual_ymd != expected_ymd:
            return {"ok": False, "code": "material_info_date_mismatch"}

    # 4. 逐欄完全比對發言時間
    if spoke_time is not None:
        expected_hms = _normalize_spoke_time(spoke_time)
        raw_time = fields.get("發言時間", "")
        if not raw_time:
            return {"ok": False, "code": "material_info_time_mismatch"}
        try:
            actual_hms = _normalize_spoke_time(raw_time)
        except RelayError:
            return {"ok": False, "code": "material_info_time_mismatch"}
        if actual_hms != expected_hms:
            return {"ok": False, "code": "material_info_time_mismatch"}

    return {
        "ok": True,
        "code": "ok",
        "encoding": enc,
        "visible_text_sha256": sha256(visible.encode("utf-8")),
    }


_BLANK_CELL_VALUES = frozenset({"", "無", "無。", "-", "--", "－", "—", "N/A", "n/a"})
_EMBEDDED_FILENAME_RE = re.compile(
    r"(?<![A-Za-z0-9_./\\%?#-])"
    r"(?:[A-Za-z0-9_.%/\\-]*[A-Za-z0-9_-]+\.[A-Za-z0-9]{2,5}"
    r"(?:[?#][^\s<>\"'()（）「」『』【】、，。；！？\u4e00-\u9fff]*)?)"
    r"(?![A-Za-z0-9_./\\%?#-])"
)
_BARE_MOPS_STEM_RE = re.compile(
    r"(?<![A-Za-z0-9_./\\%?#-])[0-9]{4,6}[A-Z]?(?:19|20)[0-9]{6}[ME][0-9]{3}(?![A-Za-z0-9_./\\%?#-])"
)
_NOT_UPLOADED_NOTICE_RE = re.compile(
    r"(?:會後|會前|當日|尚未|稍後|另行|預計|後續|待).{0,16}(?:公告|上傳|揭露|補傳|提供)"
)
_NOTICE_CONFLICT_RE = re.compile(
    r"公司網站|本公司網|官網|網頁|網址|公司網頁|詳公司|另見|請至|請參|http|www\.",
    re.I,
)
_URL_CAPTION_RE = re.compile(
    r"^(?:(?:相關)?(?:資料|簡報|檔案)?(?:內容)?(?:請)?(?:至|見|詳|參|參考|查詢|參閱|另見|另詳|詳見|請見|請至|請詳)"
    r"(?:本)?(?:公司)?(?:網站|網頁|官網)?(?:查詢|查閱|參閱|下載)?|"
    r"(?:另見|詳見|詳|見|官網|公司網站|本公司網頁|連結|網址))[:：]?$"
)
_FILENAME_ANNOTATION_RE = re.compile(
    r"^[（(\[【「]?\s*(?:中文版?|簡報(?:檔|檔案)?|PDF)\s*[）)\]】」]?$",
    re.I,
)
_PUNCT_SEP_ONLY_RE = re.compile(r"^[\s()（）\[\]【】「」『』、，,。；;:：/／|｜\-－—–·•]+$")
_NO_DATA_ROW_RE = re.compile(r"查無資料|查無符合條件之資料|資料庫中查無需求資料")


def _is_allowed_not_uploaded_notice(text: str) -> bool:
    """只允許單純說明稍後／會後公告或尚未上傳之單一句型，排除混合語意或公司網站引導文字。"""
    cleaned = text.strip().rstrip("。")
    if not cleaned or len(cleaned) > 80:
        return False
    if re.search(r"[，,；;、]", cleaned):
        return False
    if _NOTICE_CONFLICT_RE.search(cleaned):
        return False
    return bool(_NOT_UPLOADED_NOTICE_RE.search(cleaned))


def _classify_external_url(raw_u: str) -> dict | None:
    """安全分類非 MOPS 外部網址；若為 ALLOWED_HOST 回傳 None。"""
    try:
        parsed = urlparse.urlsplit(raw_u)
        _ = parsed.port
        if parsed.scheme in ("http", "https") and parsed.hostname:
            if parsed.hostname == ALLOWED_HOST:
                return None
            return {"url": raw_u, "status": "not_fetched_company_site"}
        return {"url": raw_u, "status": "invalid_external_url"}
    except ValueError:
        return {"url": raw_u, "status": "invalid_external_url"}


def _extract_chinese_file_candidates(cell: dict) -> dict:
    """擷取中文檔案格的候選檔名、外部網址與允許清單內之尚未上傳說明文字。"""
    file_candidates: list[tuple[str, str | None]] = []
    notices: list[str] = []
    external_urls: list[str] = []
    seen_ext_urls: set[str] = set()

    def _add_external(raw_u: str) -> None:
        if raw_u not in seen_ext_urls:
            seen_ext_urls.add(raw_u)
            external_urls.append(raw_u)

    for anchor in cell["anchors"]:
        text_fn = anchor["text"].strip()
        href = anchor["href"].strip()
        m_oc = _ONCLICK_FILENAME_RE.search(anchor["onclick"])
        oc_fn = m_oc.group(1).strip() if m_oc else ""
        if oc_fn:
            if text_fn and text_fn != oc_fn:
                file_candidates.append((oc_fn, "deck_filename_mismatch_attr"))
            else:
                file_candidates.append((oc_fn, None))
        elif href.startswith(("http://", "https://")):
            ext = _classify_external_url(href)
            if ext is not None:
                _add_external(href)
            else:
                file_candidates.append((text_fn or href, None))
        elif text_fn.startswith(("http://", "https://")):
            ext = _classify_external_url(text_fn)
            if ext is not None:
                _add_external(text_fn)
            else:
                file_candidates.append((text_fn, None))
        elif text_fn:
            file_candidates.append((text_fn, None))
        else:
            file_candidates.append((href[:80], "deck_link_unrecognized"))

    # 先從整格文字抽出外部網址（含已有超連結的儲存格），並與 href 去重
    for m_u in _EXTERNAL_URL_RE.finditer(cell["text"]):
        raw_u = m_u.group(0).rstrip(".,;:!?")
        if _classify_external_url(raw_u) is not None:
            _add_external(raw_u)

    # 再處理超連結以外的純文字（網址 -> 內嵌檔名樣式 -> 允許清單 / 未辨識失敗）
    outside_text = cell.get("outside_text", cell["text"]).strip()
    if outside_text and outside_text not in _BLANK_CELL_VALUES:
        found_outside_url = False
        for m_u in _EXTERNAL_URL_RE.finditer(outside_text):
            raw_u = m_u.group(0).rstrip(".,;:!?")
            if _classify_external_url(raw_u) is not None:
                _add_external(raw_u)
            else:
                file_candidates.append((raw_u, None))
            found_outside_url = True

        rem = " ".join(_EXTERNAL_URL_RE.sub(" ", outside_text).split())

        found_outside_filename = False
        if rem:
            for m_fn in _EMBEDDED_FILENAME_RE.finditer(rem):
                file_candidates.append((m_fn.group(0), None))
                found_outside_filename = True
            rem = _EMBEDDED_FILENAME_RE.sub(" ", rem)

            for m_stem in _BARE_MOPS_STEM_RE.finditer(rem):
                file_candidates.append((m_stem.group(0), None))
                found_outside_filename = True
            rem = " ".join(_BARE_MOPS_STEM_RE.sub(" ", rem).split())

        if rem and rem not in _BLANK_CELL_VALUES:
            if (found_outside_filename or found_outside_url or cell["anchors"]) and _PUNCT_SEP_ONLY_RE.match(rem):
                pass
            elif (found_outside_filename or cell["anchors"]) and _FILENAME_ANNOTATION_RE.match(rem):
                pass
            elif found_outside_url and _URL_CAPTION_RE.match(rem):
                pass
            elif _is_allowed_not_uploaded_notice(rem):
                notices.append(rem)
            else:
                file_candidates.append((rem[:80], "deck_cell_text_unrecognized"))

    return {"candidates": file_candidates, "notices": notices, "external_urls": external_urls}


def _extract_external_urls(cell: dict) -> list[dict]:
    """安全擷取公司官網連結或原始異常字串；絕不因畸形 URL（例如全形冒號）拋錯中斷。"""
    raw_candidates: list[str] = []
    for anchor in cell["anchors"]:
        href = anchor["href"].strip()
        if href and href != "#" and not href.lower().startswith("javascript:"):
            raw_candidates.append(href)
    for m in _EXTERNAL_URL_RE.finditer(cell["text"]):
        raw_candidates.append(m.group(0))

    results: list[dict] = []
    seen: set[str] = set()
    for raw_u in raw_candidates:
        if raw_u in seen:
            continue
        seen.add(raw_u)
        classified = _classify_external_url(raw_u)
        if classified is not None:
            results.append(classified)
    return results


def parse_conference_list(raw: bytes, expected_co_id: str, content_type: str | None = None) -> dict:
    """解析法說會列表（ajax_t100sb02_1），驗證表頭欄位、嚴格比對公司代號並檢核簡報檔名。"""
    expected_co_id = validate_co_id(expected_co_id)
    if not raw:
        return {"ok": False, "code": "empty_body"}
    text, enc = decode_html(raw, content_type=content_type)
    visible = extract_visible_text(text)
    vsha = sha256(visible.encode("utf-8"))

    if _WAF_UNMISTAKABLE_RE.search(visible):
        return {"ok": False, "code": "blocked_security_page", "encoding": enc, "visible_text_sha256": vsha}

    parser = _TableParser()
    parser.feed(text)
    parser.close()

    conf_table = None
    for table in parser.tables:
        header_text = " ".join(
            c["text"] for row in table["rows"] if row["is_header"] for c in row["cells"]
        )
        if table["id"] == "myTable" or ("公司代號" in header_text and "召開法人說明會日期" in header_text):
            conf_table = table
            break

    if conf_table is None:
        if detect_security_block(raw, visible):
            return {"ok": False, "code": "blocked_security_page", "encoding": enc, "visible_text_sha256": vsha}
        if re.search(r"查無資料|查無符合條件之資料|資料庫中查無需求資料", visible) and len(visible) < 16384:
            return {
                "ok": True,
                "code": "list_no_sessions",
                "encoding": enc,
                "visible_text_sha256": vsha,
                "sessions": [],
                "valid_files": [],
                "invalid_files": [],
                "unsupported_files": [],
                "external_file_urls": [],
                "invalid_rows": [],
                "skipped_other_company_rows": 0,
                "company_websites": [],
            }
        if detect_soft_not_found(visible):
            return {"ok": False, "code": "soft_not_found", "encoding": enc, "visible_text_sha256": vsha}
        return {"ok": False, "code": "list_invalid_format", "encoding": enc, "visible_text_sha256": vsha}

    # 核對表頭欄位順序是否仍為預期版面（缺少表頭亦視為格式不符）
    header_rows = [row for row in conf_table["rows"] if row["is_header"]]
    if not header_rows:
        return {"ok": False, "code": "list_invalid_format", "encoding": enc, "visible_text_sha256": vsha}
    top_headers = [c["text"] for c in header_rows[0]["cells"]]
    all_headers = [c["text"] for r in header_rows for c in r["cells"]]
    if len(top_headers) < 7 or top_headers[0] != "公司代號" or "召開法人說明會日期" not in top_headers[2]:
        return {"ok": False, "code": "list_invalid_format", "encoding": enc, "visible_text_sha256": vsha}
    if "中文檔案" not in all_headers:
        return {"ok": False, "code": "list_invalid_format", "encoding": enc, "visible_text_sha256": vsha}

    sessions: list[dict] = []
    valid_files: list[dict] = []
    seen_filenames: set[str] = set()
    invalid_files: list[dict] = []
    unsupported_files: list[dict] = []
    external_file_urls: list[dict] = []
    seen_file_ext_urls: set[str] = set()
    invalid_rows: list[dict] = []
    company_websites: list[dict] = []
    seen_ext_urls: set[str] = set()
    skipped_other_company_rows = 0
    unrecognized_rows = 0

    for row in conf_table["rows"]:
        if row["is_header"]:
            continue
        cells = row["cells"]
        if not cells:
            continue
        row_code = cells[0]["text"].strip()
        if row_code != expected_co_id:
            row_joined = " ".join(c["text"].strip() for c in cells if c["text"].strip())
            if not row_joined:
                continue
            if row_code and TW_CODE.match(row_code):
                skipped_other_company_rows += 1
            elif _NO_DATA_ROW_RE.search(row_joined):
                pass
            else:
                unrecognized_rows += 1
            continue
        if len(cells) < 7:
            return {
                "ok": False,
                "code": "list_invalid_format",
                "encoding": enc,
                "visible_text_sha256": vsha,
            }

        try:
            date_info = parse_conference_date(cells[2]["text"])
        except RelayError as err:
            date_info = {
                "raw": " ".join(cells[2]["text"].split()),
                "start": None,
                "end": None,
                "is_multi_day": None,
                "date_status": "unknown_date",
                "error_code": err.code,
            }
            invalid_rows.append({
                "co_id": expected_co_id,
                "raw_date": date_info["raw"][:60],
                "code": err.code,
            })

        # 即使該列日期格式異常，仍照常檢查簡報檔名與官網，避免漏抓合格 PDF
        extracted = _extract_chinese_file_candidates(cells[6])
        session_files: list[dict] = []
        session_unsupported: list[dict] = []
        session_invalid: list[dict] = []
        for raw_fn, explicit_err in extracted["candidates"]:
            if explicit_err is not None:
                entry_bad = {
                    "raw_filename": raw_fn,
                    "code": explicit_err,
                    "session_date": date_info["raw"],
                }
                invalid_files.append(entry_bad)
                session_invalid.append(entry_bad)
                continue
            checked = validate_deck_filename(raw_fn, expected_co_id=expected_co_id)
            if not checked["ok"]:
                entry_bad = {
                    "raw_filename": raw_fn,
                    "code": checked["code"],
                    "session_date": date_info["raw"],
                }
                if checked["code"] == "deck_format_unsupported":
                    unsupported_files.append(entry_bad)
                    session_unsupported.append(entry_bad)
                else:
                    invalid_files.append(entry_bad)
                    session_invalid.append(entry_bad)
                continue
            pdf_url = build_deck_pdf_url(expected_co_id, checked["filename"])
            file_entry = {
                "filename": checked["filename"],
                "url": pdf_url,
                "co_id": expected_co_id,
                "filename_date": checked["filename_date"],
                "filename_date_meaning": "conference_date_not_upload_date",
                "upload_date": None,
                "upload_date_status": "unknown",
                "availability_note": AVAILABILITY_NOTE,
            }
            session_files.append(file_entry)
            if checked["filename"] not in seen_filenames:
                seen_filenames.add(checked["filename"])
                valid_files.append(file_entry)

        session_external_urls: list[dict] = []
        for raw_ext_u in extracted["external_urls"]:
            classified = _classify_external_url(raw_ext_u)
            if classified is None:
                continue
            session_external_urls.append(classified)
            if raw_ext_u not in seen_file_ext_urls:
                seen_file_ext_urls.add(raw_ext_u)
                external_file_urls.append(classified)
            if raw_ext_u not in seen_ext_urls:
                seen_ext_urls.add(raw_ext_u)
                company_websites.append({"co_id": expected_co_id, **classified})

        ext_urls: list[str] = []
        for idx in (8, 9):
            if idx < len(cells):
                for ext_item in _extract_external_urls(cells[idx]):
                    u = ext_item["url"]
                    if u not in ext_urls:
                        ext_urls.append(u)
                    if u not in seen_ext_urls:
                        seen_ext_urls.add(u)
                        company_websites.append({
                            "co_id": expected_co_id,
                            "url": u,
                            "status": ext_item["status"],
                        })

        non_en_session_invalid = [x for x in session_invalid if x["code"] != "deck_filename_english_skipped"]
        has_unfetched = bool(session_unsupported or session_external_urls or session_invalid)
        if session_files:
            file_status = "files_partial" if has_unfetched else "files_available"
        elif non_en_session_invalid:
            file_status = "invalid_filename"
        elif session_unsupported or session_invalid:
            file_status = "unsupported_format"
        elif session_external_urls:
            file_status = "external_link_only"
        elif extracted["notices"]:
            file_status = "not_uploaded_yet"
        else:
            file_status = "none"

        sessions.append({
            "co_id": expected_co_id,
            "company_name": cells[1]["text"].strip(),
            "date": date_info,
            "time": cells[3]["text"].strip(),
            "location": cells[4]["text"].strip(),
            "summary": cells[5]["text"].strip(),
            "file_status": file_status,
            "file_notices": extracted["notices"],
            "files": session_files,
            "unsupported_files": session_unsupported,
            "invalid_files": session_invalid,
            "external_file_urls": session_external_urls,
            "company_websites": ext_urls,
        })

    if invalid_rows and not valid_files and len(invalid_rows) == len(sessions):
        return {
            "ok": False,
            "code": "list_invalid_format",
            "encoding": enc,
            "visible_text_sha256": vsha,
            "sessions": sessions,
            "valid_files": valid_files,
            "invalid_files": invalid_files,
            "unsupported_files": unsupported_files,
            "external_file_urls": external_file_urls,
            "invalid_rows": invalid_rows,
            "skipped_other_company_rows": skipped_other_company_rows,
            "company_websites": company_websites,
        }

    non_en_invalid = [x for x in invalid_files if x["code"] != "deck_filename_english_skipped"]
    en_only_invalid = [x for x in invalid_files if x["code"] == "deck_filename_english_skipped"]
    has_list_unfetched = bool(unsupported_files or external_file_urls or invalid_files)
    if not sessions:
        if skipped_other_company_rows > 0:
            return {
                "ok": False,
                "code": "list_company_mismatch",
                "encoding": enc,
                "visible_text_sha256": vsha,
                "sessions": sessions,
                "valid_files": valid_files,
                "invalid_files": invalid_files,
                "unsupported_files": unsupported_files,
                "external_file_urls": external_file_urls,
                "invalid_rows": invalid_rows,
                "skipped_other_company_rows": skipped_other_company_rows,
                "company_websites": company_websites,
            }
        if unrecognized_rows > 0:
            return {
                "ok": False,
                "code": "list_invalid_format",
                "encoding": enc,
                "visible_text_sha256": vsha,
                "sessions": sessions,
                "valid_files": valid_files,
                "invalid_files": invalid_files,
                "unsupported_files": unsupported_files,
                "external_file_urls": external_file_urls,
                "invalid_rows": invalid_rows,
                "skipped_other_company_rows": skipped_other_company_rows,
                "company_websites": company_websites,
            }
        code = "list_no_sessions"
    elif valid_files:
        code = "list_ok_partial_files" if has_list_unfetched else "list_ok_with_files"
    elif non_en_invalid:
        return {
            "ok": False,
            "code": "list_all_filenames_invalid",
            "encoding": enc,
            "visible_text_sha256": vsha,
            "sessions": sessions,
            "valid_files": valid_files,
            "invalid_files": invalid_files,
            "unsupported_files": unsupported_files,
            "external_file_urls": external_file_urls,
            "invalid_rows": invalid_rows,
            "skipped_other_company_rows": skipped_other_company_rows,
            "company_websites": company_websites,
        }
    elif unsupported_files or en_only_invalid:
        code = "list_ok_unsupported_only"
    elif external_file_urls:
        code = "list_ok_external_only"
    else:
        code = "list_ok_no_files"

    return {
        "ok": True,
        "code": code,
        "encoding": enc,
        "visible_text_sha256": vsha,
        "sessions": sessions,
        "valid_files": valid_files,
        "invalid_files": invalid_files,
        "unsupported_files": unsupported_files,
        "external_file_urls": external_file_urls,
        "invalid_rows": invalid_rows,
        "skipped_other_company_rows": skipped_other_company_rows,
        "company_websites": company_websites,
    }


# ---------------------------------------------------------------------------
# 跨程序每日限額帳本、單連線節流與擋頁熔斷
# ---------------------------------------------------------------------------

class FetchLedger:
    """本機跨程序帳本：鎖內檢查冷卻／上限、跨日節流、等待後才取當天日期並先記帳再連線。"""

    def __init__(self, ledger_dir: str | Path, date_str: str):
        if not is_iso_date(date_str):
            raise RelayError("invalid_date", str(date_str))
        self.dir = safe_dir(ledger_dir)
        self.date = date_str
        self.path = self.dir / f"{date_str}.json"
        self.pacing_path = self.dir / "pacing.json"

    def _read_locked(self, path: Path, date_str: str) -> dict:
        if not path.exists():
            return {
                "schema": LEDGER_SCHEMA,
                "date": date_str,
                "count": 0,
                "blocked": None,
            }
        try:
            data = jsjson.loads(path.read_bytes())
            good = (
                isinstance(data, dict)
                and data.get("schema") == LEDGER_SCHEMA
                and data.get("date") == date_str
                and type(data.get("count")) is int
                and data["count"] >= 0
                and (data.get("blocked") is None or isinstance(data.get("blocked"), dict))
            )
        except (RelayError, OSError):
            good = False
        if not good:
            raise RelayError("fetch_ledger_corrupt")
        return data

    def _read_pacing_locked(self) -> dict:
        if not self.pacing_path.exists():
            return {"schema": PACING_SCHEMA, "last_request_epoch": None}
        try:
            data = jsjson.loads(self.pacing_path.read_bytes())
            if not isinstance(data, dict):
                raise RelayError("fetch_ledger_corrupt", "pacing")
            ep = data.get("last_request_epoch")
            good = (
                data.get("schema") == PACING_SCHEMA
                and (ep is None or (not isinstance(ep, bool) and isinstance(ep, (int, float))))
            )
        except (RelayError, OSError):
            good = False
        if not good:
            raise RelayError("fetch_ledger_corrupt", "pacing")
        return data

    def snapshot(self) -> dict:
        with locked(self.dir, "mops-fetch"):
            data = self._read_locked(self.path, self.date)
            pacing = self._read_pacing_locked()
            return {**data, "last_request_epoch": pacing["last_request_epoch"]}

    @contextlib.contextmanager
    def acquire_slot(
        self,
        *,
        daily_limit: int,
        min_interval: float,
        now_fn=taipei_now,
        clock_fn=time.monotonic,
        sleep_fn=time.sleep,
    ):
        """取得單連線名額；在鎖內檢查冷卻／上限，等待後依當時台北日期記帳再連線。"""
        with locked(self.dir, "mops-fetch"):
            pacing = self._read_pacing_locked()

            # 先檢查取得鎖當下的帳本（若此時已被擋或滿額，不必白等）
            pre_date = now_fn().astimezone(TAIPEI).date().isoformat()
            pre_path = self.dir / f"{pre_date}.json"
            pre_data = self._read_locked(pre_path, pre_date)
            if pre_data["blocked"] is not None:
                yield {
                    "allowed": False,
                    "code": "blocked_cooldown_active",
                    "blocked": pre_data["blocked"],
                    "count": pre_data["count"],
                    "daily_limit": daily_limit,
                }
                return
            if pre_data["count"] >= daily_limit:
                yield {
                    "allowed": False,
                    "code": "daily_cap_reached",
                    "count": pre_data["count"],
                    "daily_limit": daily_limit,
                }
                return

            last_ep = pacing["last_request_epoch"]
            if last_ep is not None and min_interval > 0:
                now_ep = float(clock_fn())
                if now_ep < float(last_ep):
                    wait = float(min_interval)
                else:
                    wait = float(min_interval) - (now_ep - float(last_ep))
                if wait > 0:
                    sleep_fn(wait)

            # 等待結束後才重算實際台北日期，避免跨午夜時把隔天請求記到昨天
            active_date = now_fn().astimezone(TAIPEI).date().isoformat()
            active_path = self.dir / f"{active_date}.json"
            data = self._read_locked(active_path, active_date)
            if data["blocked"] is not None:
                yield {
                    "allowed": False,
                    "code": "blocked_cooldown_active",
                    "blocked": data["blocked"],
                    "count": data["count"],
                    "daily_limit": daily_limit,
                }
                return
            if data["count"] >= daily_limit:
                yield {
                    "allowed": False,
                    "code": "daily_cap_reached",
                    "count": data["count"],
                    "daily_limit": daily_limit,
                }
                return

            req_ep = float(clock_fn())
            data["count"] += 1
            write_atomic(active_path, jsjson.pretty(data))
            pacing["last_request_epoch"] = req_ep
            write_atomic(self.pacing_path, jsjson.pretty(pacing))

            def mark_blocked(reason: str, url: str, at_iso: str) -> None:
                latest = self._read_locked(active_path, active_date)
                latest["blocked"] = {"reason": reason, "url": url, "at": at_iso}
                write_atomic(active_path, jsjson.pretty(latest))

            try:
                yield {
                    "allowed": True,
                    "count": data["count"],
                    "daily_limit": daily_limit,
                    "mark_blocked": mark_blocked,
                }
            finally:
                pacing["last_request_epoch"] = float(clock_fn())
                write_atomic(self.pacing_path, jsjson.pretty(pacing))


# ---------------------------------------------------------------------------
# Content-addressed 不可覆寫倉庫與 URL 歷史索引
# ---------------------------------------------------------------------------

class BlobStore:
    """以 SHA-256 命名的不可覆寫原件倉與網址歷程索引。"""

    def __init__(self, state_dir: str | Path):
        self.state_dir = safe_dir(state_dir)
        self.blobs_dir = safe_dir(self.state_dir / "blobs")
        self.index_path = self.state_dir / "url_index.json"

    def _read_index_locked(self) -> dict:
        if not self.index_path.exists():
            return {"schema": INDEX_SCHEMA, "urls": {}}
        try:
            data = jsjson.loads(self.index_path.read_bytes())
        except (RelayError, OSError) as err:
            raise RelayError("url_index_corrupt") from err
        if not isinstance(data, dict) or data.get("schema") != INDEX_SCHEMA or not isinstance(data.get("urls"), dict):
            raise RelayError("url_index_corrupt")
        for url_key, entry in data["urls"].items():
            if (
                not isinstance(url_key, str)
                or not isinstance(entry, dict)
                or not isinstance(entry.get("latest_sha256"), str)
                or not HEX64.match(entry["latest_sha256"])
                or not isinstance(entry.get("history"), list)
                or not all(isinstance(item, dict) for item in entry["history"])
            ):
                raise RelayError("url_index_corrupt")
        return data

    def check_ready(self) -> None:
        """連線前預先檢查本機索引與原件倉是否完好可讀。"""
        with locked(self.state_dir, "store"):
            self._read_index_locked()

    def _write_blob_immutable(self, target: Path, raw: bytes, digest: str) -> None:
        if target.is_symlink():
            raise RelayError("state_symlink")
        fd, temp = tempfile.mkstemp(prefix=".tmp-blob-", dir=str(self.blobs_dir))
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(raw)
                stream.flush()
                os.fsync(stream.fileno())
            os.chmod(temp, 0o600)
            try:
                os.link(temp, target)
            except FileExistsError:
                if target.is_symlink():
                    raise RelayError("state_symlink") from None
                if sha256(target.read_bytes()) != digest:
                    raise RelayError("blob_integrity_mismatch", target.name) from None
        finally:
            with contextlib.suppress(OSError):
                os.unlink(temp)

    def get_url_entry(self, url: str) -> dict | None:
        with locked(self.state_dir, "store"):
            idx = self._read_index_locked()
            return idx["urls"].get(url)

    def find_record_for_sha(self, url: str, sha_hex: str) -> dict | None:
        with locked(self.state_dir, "store"):
            idx = self._read_index_locked()
            entry = idx["urls"].get(url)
            if not isinstance(entry, dict):
                return None
            for item in reversed(entry.get("history", [])):
                if isinstance(item, dict) and item.get("sha256") == sha_hex:
                    return item
            return None

    def read_blob(self, sha_hex: str, kind: str) -> bytes | None:
        if not HEX64.match(sha_hex):
            return None
        ext = ".pdf" if kind == "deck_pdf" else ".html"
        path = self.blobs_dir / f"{sha_hex}{ext}"
        if path.is_symlink():
            raise RelayError("state_symlink")
        if not path.is_file():
            return None
        return path.read_bytes()

    def store(
        self,
        url: str,
        kind: str,
        raw: bytes,
        *,
        visible_text_sha256: str | None = None,
        content_type: str | None = None,
        captured_at: str,
    ) -> dict:
        digest = sha256(raw)
        ext = ".pdf" if kind == "deck_pdf" else ".html"
        target = self.blobs_dir / f"{digest}{ext}"
        rel_path = f"blobs/{digest}{ext}"

        with locked(self.state_dir, "store"):
            self._write_blob_immutable(target, raw, digest)
            idx = self._read_index_locked()
            entry = idx["urls"].get(url)
            if entry is None:
                storage_status = "stored_new"
                content_changed = False
                previous_sha = None
                idx["urls"][url] = {
                    "kind": kind,
                    "latest_sha256": digest,
                    "latest_visible_text_sha256": visible_text_sha256,
                    "latest_content_type": content_type,
                    "latest_blob_path": rel_path,
                    "history": [{
                        "sha256": digest,
                        "visible_text_sha256": visible_text_sha256,
                        "content_type": content_type,
                        "blob_path": rel_path,
                        "bytes": len(raw),
                        "captured_at": captured_at,
                    }],
                }
            elif entry["latest_sha256"] == digest:
                storage_status = "unchanged"
                content_changed = False
                previous_sha = digest
                if visible_text_sha256 and not entry.get("latest_visible_text_sha256"):
                    entry["latest_visible_text_sha256"] = visible_text_sha256
                if content_type and not entry.get("latest_content_type"):
                    entry["latest_content_type"] = content_type
            else:
                storage_status = "content_changed"
                content_changed = True
                previous_sha = entry["latest_sha256"]
                entry["latest_sha256"] = digest
                entry["latest_visible_text_sha256"] = visible_text_sha256
                entry["latest_content_type"] = content_type
                entry["latest_blob_path"] = rel_path
                entry["history"].append({
                    "sha256": digest,
                    "visible_text_sha256": visible_text_sha256,
                    "content_type": content_type,
                    "blob_path": rel_path,
                    "bytes": len(raw),
                    "captured_at": captured_at,
                })
            write_atomic(self.index_path, jsjson.pretty(idx))

        return {
            "sha256": digest,
            "blob_path": rel_path,
            "storage_status": storage_status,
            "content_changed": content_changed,
            "previous_sha256": previous_sha,
        }


# ---------------------------------------------------------------------------
# 低階 HTTP 傳輸（不跟隨轉址、大小上限、Content-Length 實長核對、非 200 擋頁檢查）
# ---------------------------------------------------------------------------

def _execute_http(conn: http.client.HTTPConnection, url: str, *, max_bytes: int) -> dict:
    parsed = urlparse.urlsplit(url)
    target = parsed.path + (f"?{parsed.query}" if parsed.query else "")
    headers = {
        "Host": ALLOWED_HOST,
        "User-Agent": USER_AGENT,
        "Accept": "*/*",
        "Accept-Encoding": "identity",
        "Connection": "close",
    }
    try:
        conn.request("GET", target, headers=headers)
        resp = conn.getresponse()
        status = int(resp.status)
        content_type = resp.getheader("Content-Type")

        if 300 <= status < 400:
            return {
                "ok": False,
                "http_status": status,
                "code": "redirect_disallowed",
                "redirect_location": resp.getheader("Location"),
                "retryable": False,
                "raw": b"",
            }
        if status == 403:
            return {"ok": False, "http_status": 403, "code": "http_403_blocked", "retryable": False, "raw": b""}
        if status == 429:
            return {"ok": False, "http_status": 429, "code": "http_429_rate_limited", "retryable": False, "raw": b""}
        if status != 200:
            snippet = b""
            with contextlib.suppress(Exception):
                snippet = resp.read(_NON_200_SNIPPET_BYTES)
            if snippet:
                with contextlib.suppress(Exception):
                    text, _ = decode_html(snippet, content_type=content_type)
                    visible = extract_visible_text(text)
                    if detect_security_block(snippet, visible):
                        return {
                            "ok": False,
                            "http_status": status,
                            "code": "blocked_security_page",
                            "retryable": False,
                            "raw": b"",
                        }
            if status in (502, 503, 504):
                return {"ok": False, "http_status": status, "code": f"http_{status}", "retryable": True, "raw": b""}
            return {"ok": False, "http_status": status, "code": "http_error", "retryable": False, "raw": b""}

        cl_headers = resp.headers.get_all("Content-Length") or []
        if len(cl_headers) > 1:
            return {"ok": False, "http_status": 200, "code": "invalid_content_length", "retryable": False, "raw": b""}
        declared_len = None
        if len(cl_headers) == 1:
            cl_str = cl_headers[0].strip()
            if not re.fullmatch(r"[0-9]+", cl_str):
                return {"ok": False, "http_status": 200, "code": "invalid_content_length", "retryable": False, "raw": b""}
            declared_len = int(cl_str)
            if declared_len > max_bytes:
                return {"ok": False, "http_status": 200, "code": "body_too_large", "retryable": False, "raw": b""}

        chunks: list[bytes] = []
        total = 0
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                return {"ok": False, "http_status": 200, "code": "body_too_large", "retryable": False, "raw": b""}
            chunks.append(chunk)
        raw = b"".join(chunks)
        if declared_len is not None and len(raw) != declared_len:
            return {
                "ok": False,
                "http_status": 200,
                "code": "content_length_mismatch",
                "retryable": False,
                "raw": b"",
            }
        return {"ok": True, "http_status": 200, "content_type": content_type, "raw": raw}
    except http.client.IncompleteRead:
        return {"ok": False, "http_status": 200, "code": "content_length_mismatch", "retryable": False, "raw": b""}
    except ssl.SSLCertVerificationError as exc:
        return {
            "ok": False,
            "http_status": None,
            "code": "tls_cert_error",
            "error_detail": type(exc).__name__,
            "retryable": False,
            "raw": b"",
        }
    except ssl.SSLError as exc:
        return {
            "ok": False,
            "http_status": None,
            "code": "tls_error",
            "error_detail": type(exc).__name__,
            "retryable": False,
            "raw": b"",
        }
    except TimeoutError:
        return {"ok": False, "http_status": None, "code": "timeout", "retryable": True, "raw": b""}
    except (OSError, http.client.HTTPException) as exc:
        return {
            "ok": False,
            "http_status": None,
            "code": "network_error",
            "error_detail": type(exc).__name__,
            "retryable": False,
            "raw": b"",
        }
    finally:
        with contextlib.suppress(Exception):
            conn.close()


class MopsHttpsTransport:
    """正式環境 HTTPS 傳輸器：只連 mopsov.twse.com.tw:443，不用系統 proxy、不跟隨轉址。"""

    def __init__(self, timeout: float = DEFAULT_TIMEOUT):
        self.timeout = float(timeout)
        self._ssl_ctx = ssl.create_default_context()

    def get(self, url: str, *, max_bytes: int) -> dict:
        validate_mops_url(url)
        conn = http.client.HTTPSConnection(ALLOWED_HOST, ALLOWED_PORT, timeout=self.timeout, context=self._ssl_ctx)
        return _execute_http(conn, url, max_bytes=max_bytes)


class LocalTestTransport:
    """測試用本機假伺服器傳輸器（僅供 Python 測試注入，不暴露在 CLI）。"""

    def __init__(self, host: str, port: int, timeout: float = DEFAULT_TIMEOUT):
        self.host = host
        self.port = int(port)
        self.timeout = float(timeout)

    def get(self, url: str, *, max_bytes: int) -> dict:
        validate_mops_url(url)
        conn = http.client.HTTPConnection(self.host, self.port, timeout=self.timeout)
        return _execute_http(conn, url, max_bytes=max_bytes)


# ---------------------------------------------------------------------------
# Checkpoint（中途當掉續跑不重抓已成功的項目）
# ---------------------------------------------------------------------------

class _Checkpoint:
    def __init__(self, state_dir: Path, job_id: str):
        if not re.fullmatch(r"[A-Za-z0-9._-]+", job_id):
            raise RelayError("invalid_job_id", job_id[:40])
        self.dir = safe_dir(state_dir / "checkpoints")
        self.path = self.dir / f"{job_id}.json"
        self.job_id = job_id

    def load(self) -> dict:
        if not self.path.exists():
            return {"schema": CHECKPOINT_SCHEMA, "job_id": self.job_id, "status": "in_progress", "completed": {}}
        data = jsjson.loads(self.path.read_bytes())
        if not isinstance(data, dict) or data.get("schema") != CHECKPOINT_SCHEMA:
            raise RelayError("checkpoint_corrupt")
        return data

    def save(self, data: dict) -> None:
        write_atomic(self.path, jsjson.pretty(data))


# ---------------------------------------------------------------------------
# 主協調器：Fetcher
# ---------------------------------------------------------------------------

class Fetcher:
    """MOPS 原件抓取與重核協調器，產出 relay-fetch/v1 收據。"""

    def __init__(
        self,
        state_dir: str | Path,
        *,
        ledger_dir: str | Path | None = None,
        daily_limit: int = DEFAULT_DAILY_LIMIT,
        min_interval: float = DEFAULT_MIN_INTERVAL,
        timeout: float = DEFAULT_TIMEOUT,
        max_pdf_bytes: int = DEFAULT_MAX_PDF_BYTES,
        max_html_bytes: int = DEFAULT_MAX_HTML_BYTES,
        transport=None,
        now_fn=taipei_now,
        clock_fn=time.monotonic,
        sleep_fn=time.sleep,
    ):
        if type(daily_limit) is not int or daily_limit < 1 or daily_limit > MAX_DAILY_LIMIT:
            raise RelayError("invalid_daily_limit", f"allowed=1..{MAX_DAILY_LIMIT}")
        self.state_dir = safe_dir(state_dir)
        self.ledger_dir = safe_dir(ledger_dir) if ledger_dir is not None else safe_dir(default_ledger_dir())
        self.receipts_dir = safe_dir(self.state_dir / "receipts")
        self.daily_limit = daily_limit
        self.min_interval = float(min_interval)
        self.timeout = float(timeout)
        self.max_pdf_bytes = int(max_pdf_bytes)
        self.max_html_bytes = int(max_html_bytes)
        self.transport = transport if transport is not None else MopsHttpsTransport(timeout=self.timeout)
        # 正式環境連線強制最少間隔 5 秒；僅允許非正式測試傳輸器放寬間隔
        if isinstance(self.transport, MopsHttpsTransport) and self.min_interval < DEFAULT_MIN_INTERVAL:
            raise RelayError("min_interval_too_low", f"min={DEFAULT_MIN_INTERVAL}")
        if self.min_interval < 0:
            raise RelayError("invalid_min_interval")
        self.now_fn = now_fn
        self.clock_fn = clock_fn
        self.sleep_fn = sleep_fn
        self.store = BlobStore(self.state_dir)

    def _now_iso(self) -> str:
        return self.now_fn().astimezone(TAIPEI).isoformat()

    def _today_str(self) -> str:
        return self.now_fn().astimezone(TAIPEI).date().isoformat()

    def ledger_status(self) -> dict:
        return FetchLedger(self.ledger_dir, self._today_str()).snapshot()

    def _reserve_receipt_path(self, base_id: str) -> Path:
        """以 O_EXCL 原子保留收據檔名，避免同秒併發程序覆蓋彼此收據。"""
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
        pid = os.getpid()
        for seq in range(1, 1000):
            stem = f"{base_id}-{pid}" if seq == 1 else f"{base_id}-{pid}-{seq}"
            candidate = self.receipts_dir / f"{stem}.json"
            try:
                fd = os.open(str(candidate), flags, 0o600)
                os.close(fd)
                return candidate
            except FileExistsError:
                continue
        raise RelayError("receipt_alloc_failed")

    def _init_receipt(self, mode: str, job_id: str | None) -> tuple[dict, Path]:
        now = self.now_fn().astimezone(TAIPEI)
        base_id = f"{now.strftime('%Y%m%dT%H%M%S')}-{mode}"
        if job_id:
            safe_job = re.sub(r"[^A-Za-z0-9._-]", "_", job_id)[:40]
            base_id = f"{base_id}-{safe_job}"
        candidate = self._reserve_receipt_path(base_id)
        receipt = {
            "schema": SCHEMA,
            "run_id": candidate.stem,
            "mode": mode,
            "job_id": job_id,
            "started_at": now.isoformat(),
            "finished_at": None,
            "status": "in_progress",
            "exit_code": None,
            "halted_reason": None,
            "daily_limit": self.daily_limit,
            "min_interval_seconds": self.min_interval,
            "user_agent": USER_AGENT,
            "rows": [],
            "company_websites": [],
            "invalid_deck_filenames": [],
            "unsupported_deck_filenames": [],
            "invalid_rows": [],
            "skipped_resumed": [],
            "summary": {},
        }
        write_atomic(candidate, jsjson.pretty(receipt))
        return receipt, candidate

    def _flush_receipt(self, receipt: dict, path: Path) -> None:
        write_atomic(path, jsjson.pretty(receipt))

    def _is_checkpoint_done(self, ckpt_data: dict, target_key: str) -> dict | None:
        entry = ckpt_data.get("completed", {}).get(target_key)
        if not isinstance(entry, dict):
            return None
        blob_path = entry.get("blob_path")
        sha_hex = entry.get("sha256")
        if not blob_path or not sha_hex or not HEX64.match(sha_hex):
            return None
        full = self.state_dir / blob_path
        if full.is_symlink() or not full.is_file():
            return None
        if sha256(full.read_bytes()) != sha_hex:
            return None
        return entry

    def _record_row(self, receipt: dict, receipt_path: Path, row: dict) -> None:
        receipt["rows"].append(row)
        self._flush_receipt(receipt, receipt_path)

    def _fetch_one_url(self, url: str, *, receipt: dict, receipt_path: Path) -> dict:
        """對單一已驗證 MOPS 網址進行最多 1 次重試之請求、內容核對、存檔與記帳。"""
        meta = validate_mops_url(url)
        kind = meta["kind"]
        max_bytes = self.max_pdf_bytes if kind == "deck_pdf" else self.max_html_bytes

        last_outcome: dict = {}
        for attempt in (1, 2):
            ledger = FetchLedger(self.ledger_dir, self._today_str())
            with ledger.acquire_slot(
                daily_limit=self.daily_limit,
                min_interval=self.min_interval,
                now_fn=self.now_fn,
                clock_fn=self.clock_fn,
                sleep_fn=self.sleep_fn,
            ) as slot:
                captured_at = self._now_iso()
                if not slot["allowed"]:
                    row = {
                        "url": url,
                        "kind": kind,
                        "co_id": meta["co_id"],
                        "attempt": attempt,
                        "attempted": False,
                        "captured_at": captured_at,
                        "http_status": None,
                        "bytes": 0,
                        "sha256": None,
                        "visible_text_sha256": None,
                        "result_code": slot["code"],
                        "blob_path": None,
                        "content_changed": False,
                    }
                    if kind == "deck_pdf":
                        self._attach_deck_date_fields(row, meta)
                    self._record_row(receipt, receipt_path, row)
                    return {
                        "ok": False,
                        "halted": True,
                        "halt_reason": slot["code"],
                        "row": row,
                        "parsed": None,
                    }

                # 連線本身也包入保護區段：任何非預期例外先留失敗收據列與錯誤狀態，再往外拋
                try:
                    resp = self.transport.get(url, max_bytes=max_bytes)
                except Exception as exc:  # noqa: BLE001
                    captured_at = self._now_iso()
                    row = {
                        "url": url,
                        "kind": kind,
                        "co_id": meta["co_id"],
                        "attempt": attempt,
                        "attempted": True,
                        "captured_at": captured_at,
                        "http_status": None,
                        "bytes": 0,
                        "sha256": None,
                        "visible_text_sha256": None,
                        "result_code": exc.code if isinstance(exc, RelayError) else "transport_error",
                        "error_detail": type(exc).__name__,
                        "blob_path": None,
                        "content_changed": False,
                    }
                    if kind == "deck_pdf":
                        self._attach_deck_date_fields(row, meta)
                    receipt["status"] = "crashed"
                    receipt["exit_code"] = EXIT_ERROR
                    receipt["finished_at"] = captured_at
                    self._record_row(receipt, receipt_path, row)
                    raise

                captured_at = self._now_iso()
                if not resp["ok"]:
                    code = resp["code"]
                    row = {
                        "url": url,
                        "kind": kind,
                        "co_id": meta["co_id"],
                        "attempt": attempt,
                        "attempted": True,
                        "captured_at": captured_at,
                        "http_status": resp.get("http_status"),
                        "bytes": 0,
                        "sha256": None,
                        "visible_text_sha256": None,
                        "result_code": code,
                        "blob_path": None,
                        "content_changed": False,
                    }
                    if resp.get("redirect_location"):
                        row["redirect_location"] = resp["redirect_location"]
                    if resp.get("error_detail"):
                        row["error_detail"] = resp["error_detail"]
                    if kind == "deck_pdf":
                        self._attach_deck_date_fields(row, meta)
                    try:
                        self._record_row(receipt, receipt_path, row)
                    finally:
                        if code in _BLOCKING_CODES:
                            slot["mark_blocked"](code, url, captured_at)

                    if code in _BLOCKING_CODES:
                        return {
                            "ok": False,
                            "halted": True,
                            "halt_reason": code,
                            "row": row,
                            "parsed": None,
                        }
                    last_outcome = {"ok": False, "halted": False, "row": row, "parsed": None}
                    if resp.get("retryable") and attempt == 1:
                        continue
                    return last_outcome

                raw = resp["raw"]
                ctype = resp.get("content_type")
                parsed = None
                try:
                    if kind == "deck_pdf":
                        verified = verify_pdf(raw, content_type=ctype)
                    elif kind == "financial_report":
                        verified = verify_financial_report(
                            raw, meta["co_id"], meta["western_year"], meta["season"], content_type=ctype
                        )
                    elif kind == "material_info":
                        verified = verify_material_info(
                            raw,
                            meta["co_id"],
                            content_type=ctype,
                            spoke_date=meta["spoke_date"],
                            spoke_time=meta["spoke_time"],
                            seq_no=meta["seq_no"],
                        )
                    else:
                        parsed = parse_conference_list(raw, meta["co_id"], content_type=ctype)
                        verified = parsed
                except Exception as exc:  # noqa: BLE001
                    err_code = exc.code if isinstance(exc, RelayError) else "parse_error"
                    row = {
                        "url": url,
                        "kind": kind,
                        "co_id": meta["co_id"],
                        "attempt": attempt,
                        "attempted": True,
                        "captured_at": captured_at,
                        "http_status": 200,
                        "bytes": len(raw),
                        "sha256": sha256(raw) if raw else None,
                        "visible_text_sha256": None,
                        "result_code": err_code,
                        "error_detail": type(exc).__name__,
                        "blob_path": None,
                        "content_changed": False,
                    }
                    if kind == "deck_pdf":
                        self._attach_deck_date_fields(row, meta)
                    self._record_row(receipt, receipt_path, row)
                    return {"ok": False, "halted": False, "halt_reason": None, "row": row, "parsed": None}

                if not verified["ok"]:
                    code = verified["code"]
                    row = {
                        "url": url,
                        "kind": kind,
                        "co_id": meta["co_id"],
                        "attempt": attempt,
                        "attempted": True,
                        "captured_at": captured_at,
                        "http_status": 200,
                        "bytes": len(raw),
                        "sha256": sha256(raw) if raw else None,
                        "visible_text_sha256": verified.get("visible_text_sha256"),
                        "result_code": code,
                        "blob_path": None,
                        "content_changed": False,
                    }
                    if verified.get("encoding"):
                        row["encoding"] = verified["encoding"]
                    if kind == "deck_pdf":
                        self._attach_deck_date_fields(row, meta)
                    try:
                        self._record_row(receipt, receipt_path, row)
                    finally:
                        if code in _BLOCKING_CODES:
                            slot["mark_blocked"](code, url, captured_at)
                    return {
                        "ok": False,
                        "halted": code in _BLOCKING_CODES,
                        "halt_reason": code if code in _BLOCKING_CODES else None,
                        "row": row,
                        "parsed": parsed,
                    }

                # 存檔錯誤（索引毀損、符號連結、磁碟滿等）會影響後續每一筆，必須立即停掉整輪
                vsha = verified.get("visible_text_sha256")
                try:
                    stored = self.store.store(
                        url,
                        kind,
                        raw,
                        visible_text_sha256=vsha,
                        content_type=ctype,
                        captured_at=captured_at,
                    )
                except (RelayError, OSError) as exc:
                    err_code = exc.code if isinstance(exc, RelayError) else "storage_error"
                    row = {
                        "url": url,
                        "kind": kind,
                        "co_id": meta["co_id"],
                        "attempt": attempt,
                        "attempted": True,
                        "captured_at": captured_at,
                        "http_status": 200,
                        "bytes": len(raw),
                        "sha256": sha256(raw) if raw else None,
                        "visible_text_sha256": vsha,
                        "result_code": err_code,
                        "error_detail": type(exc).__name__,
                        "blob_path": None,
                        "content_changed": False,
                    }
                    if kind == "deck_pdf":
                        self._attach_deck_date_fields(row, meta)
                    self._record_row(receipt, receipt_path, row)
                    return {
                        "ok": False,
                        "halted": True,
                        "halt_reason": err_code,
                        "row": row,
                        "parsed": parsed,
                    }

                result_code = verified["code"]
                if kind != "conference_list" and stored["content_changed"]:
                    result_code = "ok_content_changed"

                row = {
                    "url": url,
                    "kind": kind,
                    "co_id": meta["co_id"],
                    "attempt": attempt,
                    "attempted": True,
                    "captured_at": captured_at,
                    "http_status": 200,
                    "bytes": len(raw),
                    "sha256": stored["sha256"],
                    "visible_text_sha256": vsha,
                    "content_type": ctype,
                    "result_code": result_code,
                    "blob_path": stored["blob_path"],
                    "storage_status": stored["storage_status"],
                    "content_changed": stored["content_changed"],
                    "previous_sha256": stored["previous_sha256"],
                }
                if verified.get("encoding"):
                    row["encoding"] = verified["encoding"]
                if kind == "deck_pdf":
                    self._attach_deck_date_fields(row, meta)
                self._record_row(receipt, receipt_path, row)
                return {
                    "ok": True,
                    "halted": False,
                    "row": row,
                    "parsed": parsed,
                }
        return last_outcome

    @staticmethod
    def _attach_deck_date_fields(row: dict, meta: dict) -> None:
        row["filename"] = meta["filename"]
        row["filename_date"] = meta["filename_date"]
        row["filename_date_meaning"] = "conference_date_not_upload_date"
        row["upload_date"] = None
        row["upload_date_status"] = "unknown"
        row["availability_note"] = AVAILABILITY_NOTE

    def _finalize_receipt(
        self,
        receipt: dict,
        receipt_path: Path,
        *,
        halted_reason: str | None,
        non_blocking_failures: int,
        extra_summary: dict | None = None,
    ) -> dict:
        receipt["finished_at"] = self._now_iso()
        receipt["halted_reason"] = halted_reason
        if halted_reason in _BLOCKING_CODES:
            receipt["status"] = "halted_blocked"
            receipt["exit_code"] = EXIT_BLOCKED
        elif halted_reason == "daily_cap_reached":
            receipt["status"] = "halted_daily_cap"
            receipt["exit_code"] = EXIT_DAILY_CAP
        elif halted_reason in _STORAGE_HALT_CODES:
            receipt["status"] = "halted_storage_error"
            receipt["exit_code"] = EXIT_ERROR
        elif halted_reason is not None:
            receipt["status"] = "halted_error"
            receipt["exit_code"] = EXIT_ERROR
        elif non_blocking_failures > 0:
            receipt["status"] = "completed_with_failures"
            receipt["exit_code"] = EXIT_FAILED
        else:
            receipt["status"] = "complete"
            receipt["exit_code"] = EXIT_OK

        attempted_rows = [r for r in receipt["rows"] if r.get("attempted", True)]
        skipped_halt_rows = [r for r in receipt["rows"] if not r.get("attempted", True)]
        summary = {
            "total_requests": len(attempted_rows),
            "total_rows": len(receipt["rows"]),
            "skipped_blocked_or_capped": len(skipped_halt_rows),
            "succeeded": sum(1 for r in attempted_rows if r["result_code"] in _SUCCESS_CODES),
            "failed": sum(1 for r in attempted_rows if r["result_code"] not in _SUCCESS_CODES),
            "content_changed_count": sum(1 for r in attempted_rows if r.get("content_changed")),
            "skipped_resumed_count": len(receipt["skipped_resumed"]),
            "company_websites_count": len(receipt["company_websites"]),
            "invalid_deck_filenames_count": len(receipt["invalid_deck_filenames"]),
            "unsupported_deck_filenames_count": len(receipt["unsupported_deck_filenames"]),
            "invalid_rows_count": len(receipt["invalid_rows"]),
            "receipt_path": str(receipt_path),
        }
        if extra_summary:
            summary.update(extra_summary)
        receipt["summary"] = summary
        self._flush_receipt(receipt, receipt_path)
        return receipt

    @staticmethod
    def _is_conference_list_complete(parsed: dict | None) -> bool:
        """檢查法說會列表是否可標記為續跑完成（有壞列或非英文版異常檔名時不可略過）。"""
        if not parsed or not parsed.get("ok"):
            return False
        if parsed.get("invalid_rows"):
            return False
        return not any(
            x.get("code") != "deck_filename_english_skipped"
            for x in parsed.get("invalid_files", [])
        )

    def fetch_batch(
        self,
        *,
        codes: list[str] | tuple[str, ...] = (),
        deck_start_ym: str | None = None,
        deck_end_ym: str | None = None,
        periods: list[str] | tuple[str, ...] = (),
        material_specs: list[dict] | tuple[dict, ...] = (),
        list_only: bool = False,
        job_id: str | None = None,
        resume: bool = True,
    ) -> dict:
        """批次抓取法說列表／簡報 PDF、合併財報與重大訊息全文；連線前先驗證全部輸入與本機索引。"""
        clean_codes = [validate_co_id(c) for c in codes]
        ym_list = iter_year_months(deck_start_ym, deck_end_ym) if (deck_start_ym or deck_end_ym) else []
        parsed_periods = [(p, *parse_period(p)) for p in periods]

        if ym_list and not clean_codes:
            raise RelayError("codes_required")
        if parsed_periods and not clean_codes:
            raise RelayError("codes_required")
        if not ym_list and not parsed_periods and not material_specs:
            raise RelayError("nothing_to_fetch")

        mat_urls: list[str] = []
        for idx, spec in enumerate(material_specs):
            if not isinstance(spec, dict):
                raise RelayError("material_spec_invalid", f"index_{idx}")
            for req_key in ("co_id", "spoke_date", "spoke_time", "seq_no"):
                if req_key not in spec:
                    raise RelayError("material_spec_missing_field", f"{req_key}@{idx}")
            mat_urls.append(
                build_material_info_url(
                    spec["co_id"],
                    spec["spoke_date"],
                    spec["spoke_time"],
                    spec["seq_no"],
                    spec.get("typek", "sii"),
                    roc_year=spec.get("roc_year"),
                    month=spec.get("month"),
                )
            )

        ckpt = _Checkpoint(self.state_dir, job_id) if job_id else None
        ckpt_data = ckpt.load() if (ckpt and resume) else (
            {"schema": CHECKPOINT_SCHEMA, "job_id": job_id, "status": "in_progress", "completed": {}} if ckpt else None
        )
        # 連線前預檢本機索引與當日帳本是否完好
        self.store.check_ready()
        FetchLedger(self.ledger_dir, self._today_str()).snapshot()

        receipt, receipt_path = self._init_receipt("batch", job_id)
        halted_reason: str | None = None
        failures = 0
        sessions_found: list[dict] = []
        seen_websites: set[tuple[str, str]] = set()
        discovered_pdfs: list[tuple[str, str]] = []
        seen_pdf_urls: set[str] = set()
        skipped_other_company_total = 0

        def _collect_list_parsed(parsed: dict) -> None:
            nonlocal skipped_other_company_total
            sessions_found.extend(parsed.get("sessions", []))
            receipt["invalid_deck_filenames"].extend(parsed.get("invalid_files", []))
            receipt["unsupported_deck_filenames"].extend(parsed.get("unsupported_files", []))
            receipt["invalid_rows"].extend(parsed.get("invalid_rows", []))
            skipped_other_company_total += int(parsed.get("skipped_other_company_rows", 0))
            for cw in parsed.get("company_websites", []):
                k = (cw["co_id"], cw["url"])
                if k not in seen_websites:
                    seen_websites.add(k)
                    receipt["company_websites"].append(cw)
            for f in parsed.get("valid_files", []):
                if f["url"] not in seen_pdf_urls:
                    seen_pdf_urls.add(f["url"])
                    discovered_pdfs.append((f["url"], f["filename"]))

        # 1. 法說會列表
        for code in clean_codes:
            for west_y, _roc_y, month in ym_list:
                if halted_reason:
                    break
                list_url = build_conference_list_url(code, west_y, month)
                target_key = f"list:{list_url}"
                done_entry = self._is_checkpoint_done(ckpt_data, target_key) if (ckpt_data and resume) else None
                if done_entry is not None:
                    cached_bytes = self.store.read_blob(done_entry["sha256"], "conference_list")
                    if cached_bytes is not None:
                        rec = self.store.find_record_for_sha(list_url, done_entry["sha256"])
                        cached_ct = rec.get("content_type") if rec else None
                        reparsed = parse_conference_list(cached_bytes, code, content_type=cached_ct)
                        if self._is_conference_list_complete(reparsed):
                            receipt["skipped_resumed"].append({"target_key": target_key, **done_entry})
                            _collect_list_parsed(reparsed)
                            self._flush_receipt(receipt, receipt_path)
                            continue
                    # 舊列表遺失或重解析異常：丟掉失效續跑點並改走正常抓取
                    if ckpt and ckpt_data is not None:
                        ckpt_data["completed"].pop(target_key, None)
                        ckpt.save(ckpt_data)

                res = self._fetch_one_url(list_url, receipt=receipt, receipt_path=receipt_path)
                if res["halted"]:
                    halted_reason = res["halt_reason"]
                    break
                if res["parsed"] is not None:
                    _collect_list_parsed(res["parsed"])
                    self._flush_receipt(receipt, receipt_path)
                if not res["ok"]:
                    failures += 1
                    continue
                if not self._is_conference_list_complete(res["parsed"]):
                    # 有壞列或非英文版異常檔名時仍抓該列表內其他合格 PDF，但整輪必算失敗且不標記完成續跑點
                    failures += 1
                    continue
                if ckpt and ckpt_data is not None:
                    ckpt_data["completed"][target_key] = {
                        "url": list_url,
                        "sha256": res["row"]["sha256"],
                        "blob_path": res["row"]["blob_path"],
                        "result_code": res["row"]["result_code"],
                    }
                    ckpt.save(ckpt_data)

        # 2. 法說會簡報中文 PDF
        if not list_only and not halted_reason:
            for pdf_url, _fn in discovered_pdfs:
                if halted_reason:
                    break
                target_key = f"pdf:{pdf_url}"
                done_entry = self._is_checkpoint_done(ckpt_data, target_key) if (ckpt_data and resume) else None
                if done_entry is not None:
                    receipt["skipped_resumed"].append({"target_key": target_key, **done_entry})
                    self._flush_receipt(receipt, receipt_path)
                    continue
                res = self._fetch_one_url(pdf_url, receipt=receipt, receipt_path=receipt_path)
                if res["halted"]:
                    halted_reason = res["halt_reason"]
                    break
                if not res["ok"]:
                    failures += 1
                    continue
                if ckpt and ckpt_data is not None:
                    ckpt_data["completed"][target_key] = {
                        "url": pdf_url,
                        "sha256": res["row"]["sha256"],
                        "blob_path": res["row"]["blob_path"],
                        "result_code": res["row"]["result_code"],
                    }
                    ckpt.save(ckpt_data)

        # 3. 合併財報
        if not halted_reason:
            for code in clean_codes:
                for _p_str, west_y, season in parsed_periods:
                    if halted_reason:
                        break
                    fin_url = build_financial_report_url(code, west_y, season)
                    target_key = f"fin:{fin_url}"
                    done_entry = self._is_checkpoint_done(ckpt_data, target_key) if (ckpt_data and resume) else None
                    if done_entry is not None:
                        receipt["skipped_resumed"].append({"target_key": target_key, **done_entry})
                        self._flush_receipt(receipt, receipt_path)
                        continue
                    res = self._fetch_one_url(fin_url, receipt=receipt, receipt_path=receipt_path)
                    if res["halted"]:
                        halted_reason = res["halt_reason"]
                        break
                    if not res["ok"]:
                        failures += 1
                        continue
                    if ckpt and ckpt_data is not None:
                        ckpt_data["completed"][target_key] = {
                            "url": fin_url,
                            "sha256": res["row"]["sha256"],
                            "blob_path": res["row"]["blob_path"],
                            "result_code": res["row"]["result_code"],
                        }
                        ckpt.save(ckpt_data)

        # 4. 重大訊息全文
        if not halted_reason:
            for mat_url in mat_urls:
                if halted_reason:
                    break
                target_key = f"mat:{mat_url}"
                done_entry = self._is_checkpoint_done(ckpt_data, target_key) if (ckpt_data and resume) else None
                if done_entry is not None:
                    receipt["skipped_resumed"].append({"target_key": target_key, **done_entry})
                    self._flush_receipt(receipt, receipt_path)
                    continue
                res = self._fetch_one_url(mat_url, receipt=receipt, receipt_path=receipt_path)
                if res["halted"]:
                    halted_reason = res["halt_reason"]
                    break
                if not res["ok"]:
                    failures += 1
                    continue
                if ckpt and ckpt_data is not None:
                    ckpt_data["completed"][target_key] = {
                        "url": mat_url,
                        "sha256": res["row"]["sha256"],
                        "blob_path": res["row"]["blob_path"],
                        "result_code": res["row"]["result_code"],
                    }
                    ckpt.save(ckpt_data)

        if ckpt and ckpt_data is not None and not halted_reason and failures == 0:
            ckpt_data["status"] = "complete"
            ckpt.save(ckpt_data)

        receipt["sessions"] = sessions_found
        return self._finalize_receipt(
            receipt,
            receipt_path,
            halted_reason=halted_reason,
            non_blocking_failures=failures,
            extra_summary={
                "sessions_found_count": len(sessions_found),
                "pdfs_discovered_count": len(discovered_pdfs),
                "skipped_other_company_rows": skipped_other_company_total,
            },
        )

    def fetch_decks(
        self,
        codes: list[str] | tuple[str, ...],
        start_ym: str,
        end_ym: str,
        *,
        list_only: bool = False,
        job_id: str | None = None,
        resume: bool = True,
    ) -> dict:
        return self.fetch_batch(
            codes=codes,
            deck_start_ym=start_ym,
            deck_end_ym=end_ym,
            list_only=list_only,
            job_id=job_id,
            resume=resume,
        )

    def fetch_financials(
        self,
        codes: list[str] | tuple[str, ...],
        periods: list[str] | tuple[str, ...],
        *,
        job_id: str | None = None,
        resume: bool = True,
    ) -> dict:
        return self.fetch_batch(
            codes=codes,
            periods=periods,
            job_id=job_id,
            resume=resume,
        )

    def fetch_material_info(
        self,
        specs: list[dict] | tuple[dict, ...],
        *,
        job_id: str | None = None,
        resume: bool = True,
    ) -> dict:
        return self.fetch_batch(
            material_specs=specs,
            job_id=job_id,
            resume=resume,
        )

    def recheck(self, items: list[dict], *, job_id: str | None = None) -> dict:
        """重核模式：依「網址＋舊指紋」重抓並判定相同／檔異文同／待比文字／內容不同／抓不到。"""
        if not isinstance(items, list) or not items:
            raise RelayError("recheck_items_empty")
        if job_id is not None:
            _Checkpoint(self.state_dir, job_id)

        validated_items: list[dict] = []
        for idx, item in enumerate(items):
            if not isinstance(item, dict):
                raise RelayError("recheck_item_invalid", f"index_{idx}")
            url = item.get("url")
            meta = validate_mops_url(url)
            exp_sha = item.get("expected_sha256")
            if not isinstance(exp_sha, str) or not HEX64.match(exp_sha):
                raise RelayError("recheck_invalid_sha256", f"index_{idx}")
            exp_vsha = item.get("expected_visible_text_sha256")
            if exp_vsha is not None and (not isinstance(exp_vsha, str) or not HEX64.match(exp_vsha)):
                raise RelayError("recheck_invalid_visible_sha256", f"index_{idx}")
            validated_items.append({
                "url": url,
                "kind": meta["kind"],
                "co_id": meta["co_id"],
                "expected_sha256": exp_sha,
                "expected_visible_text_sha256": exp_vsha,
            })

        # 連線前預檢本機索引與當日帳本是否完好
        self.store.check_ready()
        FetchLedger(self.ledger_dir, self._today_str()).snapshot()

        receipt, receipt_path = self._init_receipt("recheck", job_id)
        results: list[dict] = []
        halted_reason: str | None = None
        non_blocking_failures = 0

        for item in validated_items:
            url = item["url"]
            kind = item["kind"]
            exp_sha = item["expected_sha256"]
            exp_vsha = item["expected_visible_text_sha256"]
            old_lossy = False

            # 優先讀取索引已存的可見文字指紋或原始 Content-Type，避免無標頭重解碼偏差
            if kind != "deck_pdf" and exp_vsha is None:
                hist_rec = self.store.find_record_for_sha(url, exp_sha)
                if hist_rec and hist_rec.get("visible_text_sha256"):
                    exp_vsha = hist_rec["visible_text_sha256"]
                else:
                    old_raw = self.store.read_blob(exp_sha, kind)
                    if old_raw is not None:
                        old_ct = hist_rec.get("content_type") if hist_rec else None
                        old_text, old_enc = decode_html(old_raw, content_type=old_ct)
                        if old_enc == "utf-8-replace":
                            old_lossy = True
                        else:
                            exp_vsha = visible_text_sha256(old_text)

            if halted_reason is not None:
                results.append({
                    "url": url,
                    "kind": kind,
                    "co_id": item["co_id"],
                    "expected_sha256": exp_sha,
                    "actual_sha256": None,
                    "expected_visible_text_sha256": exp_vsha,
                    "actual_visible_text_sha256": None,
                    "recheck_status": "fetch_failed",
                    "result_code": halted_reason,
                    "unverified": True,
                })
                continue

            res = self._fetch_one_url(url, receipt=receipt, receipt_path=receipt_path)
            if res["halted"]:
                halted_reason = res["halt_reason"]
            if not res["ok"]:
                if not res["halted"]:
                    non_blocking_failures += 1
                results.append({
                    "url": url,
                    "kind": kind,
                    "co_id": item["co_id"],
                    "expected_sha256": exp_sha,
                    "actual_sha256": res["row"].get("sha256"),
                    "expected_visible_text_sha256": exp_vsha,
                    "actual_visible_text_sha256": res["row"].get("visible_text_sha256"),
                    "recheck_status": "fetch_failed",
                    "result_code": res["row"]["result_code"],
                    "unverified": True,
                })
                continue

            act_sha = res["row"]["sha256"]
            act_vsha = res["row"].get("visible_text_sha256")
            act_lossy = res["row"].get("encoding") == "utf-8-replace"
            if act_sha == exp_sha:
                entry = {
                    "url": url,
                    "kind": kind,
                    "co_id": item["co_id"],
                    "expected_sha256": exp_sha,
                    "actual_sha256": act_sha,
                    "expected_visible_text_sha256": exp_vsha,
                    "actual_visible_text_sha256": act_vsha,
                    "recheck_status": "same",
                    "result_code": "recheck_same",
                    "unverified": False,
                }
            elif kind == "deck_pdf":
                # PDF 指紋不同時不判文字，標「待比文字」，交由 4b 取字程式接手。
                non_blocking_failures += 1
                entry = {
                    "url": url,
                    "kind": kind,
                    "co_id": item["co_id"],
                    "expected_sha256": exp_sha,
                    "actual_sha256": act_sha,
                    "expected_visible_text_sha256": None,
                    "actual_visible_text_sha256": None,
                    "recheck_status": "pending_text_compare",
                    "result_code": "recheck_pending_text_compare",
                    "text_compare_pending": True,
                    "handoff": "4b_pdf_extract",
                    "unverified": False,
                }
            elif exp_vsha is not None and not old_lossy and not act_lossy and act_vsha == exp_vsha:
                entry = {
                    "url": url,
                    "kind": kind,
                    "co_id": item["co_id"],
                    "expected_sha256": exp_sha,
                    "actual_sha256": act_sha,
                    "expected_visible_text_sha256": exp_vsha,
                    "actual_visible_text_sha256": act_vsha,
                    "recheck_status": "bytes_changed_text_same",
                    "result_code": "recheck_bytes_changed_text_same",
                    "unverified": False,
                }
            else:
                non_blocking_failures += 1
                text_cmp_status = (
                    "decode_lossy"
                    if (old_lossy or act_lossy)
                    else ("old_visible_text_unavailable" if exp_vsha is None else "visible_text_changed")
                )
                entry = {
                    "url": url,
                    "kind": kind,
                    "co_id": item["co_id"],
                    "expected_sha256": exp_sha,
                    "actual_sha256": act_sha,
                    "expected_visible_text_sha256": exp_vsha,
                    "actual_visible_text_sha256": act_vsha,
                    "recheck_status": "content_changed",
                    "result_code": "recheck_content_changed",
                    "text_compare_status": text_cmp_status,
                    "unverified": False,
                }
            results.append(entry)

        receipt["recheck_results"] = results
        counts = {
            "same": sum(1 for r in results if r["recheck_status"] == "same"),
            "bytes_changed_text_same": sum(1 for r in results if r["recheck_status"] == "bytes_changed_text_same"),
            "pending_text_compare": sum(1 for r in results if r["recheck_status"] == "pending_text_compare"),
            "content_changed": sum(1 for r in results if r["recheck_status"] == "content_changed"),
            "fetch_failed": sum(1 for r in results if r["recheck_status"] == "fetch_failed"),
        }
        return self._finalize_receipt(
            receipt,
            receipt_path,
            halted_reason=halted_reason,
            non_blocking_failures=non_blocking_failures,
            extra_summary={
                "recheck_counts": counts,
                "unverified_urls": [r["url"] for r in results if r["unverified"]],
                "changed_urls": [r["url"] for r in results if r["recheck_status"] in ("content_changed", "pending_text_compare")],
            },
        )
