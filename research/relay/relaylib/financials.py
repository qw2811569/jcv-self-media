"""從官方財報 HTML 取單季數字、依規則檔算「財」因子、計算已公布季 EPS。

全部採程式決定性計算，使用 Python 標準函式庫與十進位精確算術（Decimal／Fraction），
不呼叫 AI、不出網、不從累計相減湊單季。
"""

from __future__ import annotations

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext
import errno
from fractions import Fraction
from html.parser import HTMLParser
import os
from pathlib import Path
import re
import stat
import unicodedata
from urllib import parse

from . import jsjson
from .common import RelayError, TW_CODE, parse_time, sha256, well_formed

EXTRACTION_SCHEMA = "relay-financial-report/v1"
EVALUATION_SCHEMA = "relay-financial-eval/v1"
REGRESSION_SCHEMA = "relay-financial-rs32-regression/v1"

MAX_HTML_BYTES = 50 * 1024 * 1024
HEX64 = re.compile(r"^[a-f0-9]{64}\Z")
PERIOD_RE = re.compile(r"^((?:19|20)\d{2})Q([1-4])\Z")
DECIMAL_DISPLAY_RE = re.compile(r"^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\Z")
SCALE_RE = re.compile(r"^-?\d+\Z")
MISSING_FILE_MARKER = "檔案不存在"
ALLOWED_MOPS_HOSTS = ("mopsov.twse.com.tw", "mops.twse.com.tw")

COMPANY_TYPES = ("general", "financial_holding")
METRIC_SPECS = {
    "general": {
        "operating_profit": ("ifrs-full:ProfitLossFromOperatingActivities", "營業利益", "monetary"),
        "revenue": ("ifrs-full:Revenue", "營業收入", "monetary"),
        "basic_eps": ("ifrs-full:BasicEarningsLossPerShare", "基本每股盈餘", "eps"),
        "net_profit_parent": ("ifrs-full:ProfitLossAttributableToOwnersOfParent", "歸屬母公司淨利", "monetary"),
    },
    "financial_holding": {
        "net_revenue": ("tifrs-bsci-fh:NetIncomeLoss", "淨收益", "monetary"),
        "net_profit": ("ifrs-full:ProfitLoss", "本期淨利", "monetary"),
        "basic_eps": ("ifrs-full:BasicEarningsLossPerShare", "基本每股盈餘", "eps"),
        "net_profit_parent": ("ifrs-full:ProfitLossAttributableToOwnersOfParent", "歸屬母公司淨利", "monetary"),
    },
}

_QUARTER_RANGES = {
    1: ("01-01", "03-31"),
    2: ("04-01", "06-30"),
    3: ("07-01", "09-30"),
    4: ("10-01", "12-31"),
}

_META_CHARSET_RE = re.compile(r"charset\s*=\s*['\"]?\s*([A-Za-z0-9._-]+)", re.I)
_XML_ENCODING_RE = re.compile(r"<\?xml\b[^>]*\bencoding\s*=\s*['\"]([A-Za-z0-9._-]+)['\"]", re.I)
_TITLE_IDENTITY_RE = re.compile(r"^\s*([0-9]{4,6}[A-Z]?)\s+((?:19|20)\d{2}Q[1-4])\s+Financial\s+report\s*\Z", re.I)
_CONSOLIDATED_RE = re.compile(r"\b((?:19|20)\d{2}Q[1-4])\s+Consolidated\s+Financial\s+Report\b", re.I)
_NON_CONSOLIDATED_RE = re.compile(
    r"\b(?:Parent\s+Company\s+Only|Individual)\s+Financial\s+Report\b",
    re.I,
)
_SCRIPT_STYLE_RE = re.compile(r"<(script|style)\b[^>]*>.*?</\1>", re.I | re.S)
_HTML_TAG_RE = re.compile(r"<[^>]+>", re.S)
_HTML_STRUCTURE_RE = re.compile(
    r"(?:<!doctype|<html\b|<head\b|<body\b|<table\b|<title\b|<ix:|<xbrli:)",
    re.I,
)

# 已知規則句型：必須整句吻合（fullmatch）並核對期別，不接受未定義文字、附加條件或暗改規則。
_NON_FINANCIAL_RULE_RE = re.compile(
    r"一般公司比較\s*((?:19|20)\d{2}Q[1-4])\s*與\s*((?:19|20)\d{2}Q[1-4])\s*單季同口徑營業利益[：:]\s*"
    r"((?:19|20)\d{2}Q[1-4])\s*金額高於\s*((?:19|20)\d{2}Q[1-4])\s*即為本業改善"
    r"(?:[；;]\s*營益率與\s*EPS\s*須另行揭露，不作為得分必要條件)?[。.]?"
)
_FINANCIAL_RULE_RE = re.compile(
    r"金融業比較\s*((?:19|20)\d{2}Q[1-4])\s*與\s*((?:19|20)\d{2}Q[1-4])\s*單季同口徑淨收益與本期淨利[；;]\s*"
    r"兩者\s*((?:19|20)\d{2}Q[1-4])\s*均高於\s*((?:19|20)\d{2}Q[1-4])\s*才算獲利改善"
    r"(?:[，,]\s*不套用一般公司的營業利益口徑)?[。.]?"
)
_ALLOWED_FINANCIAL_FACTOR_KEYS = {"periods", "nonFinancial", "financial"}

_MOPS_ZH_MARKERS = (
    "財務報告",
    "合併",
    "營業",
    "淨利",
    "淨收益",
    "每股盈餘",
    "檔案不存在",
    "新臺幣",
    "新台幣",
    "仟元",
    "資產負債",
    "綜合損益",
    "母公司業主",
)

_EXPECTED_RS32_CODES = (
    "3231", "2345", "3017", "2344", "6213", "6442", "3661",
    "6781", "1560", "2330", "3037", "1519", "2404", "2327",
    "6446", "2883", "3029", "6782", "1303", "3491", "2882",
)


def parse_period(period: str) -> tuple[int, int, str, str]:
    """驗證 YYYYQ[1-4] 並回傳 (year, quarter, start_iso, end_iso)；不寫死任何年份季度。"""
    if not isinstance(period, str):
        raise RelayError("financial_invalid_period", str(period))
    m = PERIOD_RE.match(period.strip())
    if not m:
        raise RelayError("financial_invalid_period", period)
    year = int(m.group(1))
    quarter = int(m.group(2))
    start_md, end_md = _QUARTER_RANGES[quarter]
    return year, quarter, f"{year:04d}-{start_md}", f"{year:04d}-{end_md}"


def parse_exact_decimal(value, code: str = "financial_invalid_number") -> Decimal:
    """嚴格解析十進位數字，明確拒絕 float 與 bool。"""
    if isinstance(value, bool):
        raise RelayError(code, "bool_not_allowed")
    if isinstance(value, float):
        raise RelayError("financial_float_forbidden", repr(value))
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise RelayError(code, "non_finite")
        return value
    if isinstance(value, int):
        return Decimal(value)
    if isinstance(value, str):
        text = value.strip()
        if not text:
            raise RelayError(code, "empty")
        try:
            dec = Decimal(text)
        except InvalidOperation:
            raise RelayError(code, text) from None
        if not dec.is_finite():
            raise RelayError(code, "non_finite")
        return dec
    raise RelayError(code, type(value).__name__)


def format_decimal(value: Decimal) -> str:
    """正規化 -0 並以固定小數點字串輸出，不用科學記號。"""
    if not value.is_finite():
        raise RelayError("financial_invalid_number", "non_finite")
    normalized = abs(value) if value == 0 else value
    text = format(normalized, "f")
    if text == "-0":
        return "0"
    if "." in text and text.startswith("-0.") and set(text[3:]) == {"0"}:
        return text[1:]
    return text


def quantize_half_away(frac: Fraction, places: int) -> Decimal:
    """以高精度十進位將有理數四捨五入（half-away-from-zero / ROUND_HALF_UP on magnitude）。"""
    if places < 0:
        raise ValueError("places must be >= 0")
    sign = -1 if frac < 0 else 1
    mag = abs(frac)
    with localcontext() as ctx:
        ctx.prec = 80
        dec_mag = Decimal(mag.numerator) / Decimal(mag.denominator)
        rounded = dec_mag.quantize(Decimal("1").scaleb(-places), rounding=ROUND_HALF_UP)
    result = rounded * sign
    return abs(result) if result == 0 else result


def _validate_company_code(company_code) -> str:
    if not isinstance(company_code, str) or company_code != company_code.strip() or not TW_CODE.match(company_code):
        raise RelayError("financial_invalid_company_code", str(company_code))
    return company_code


def _validate_mops_url(url: str) -> str:
    if not isinstance(url, str) or not url or not url.isascii():
        raise RelayError("financial_url_invalid")
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in url):
        raise RelayError("financial_url_invalid")
    try:
        parsed = parse.urlsplit(url)
        port = parsed.port
    except ValueError:
        raise RelayError("financial_url_invalid") from None
    if parsed.scheme.lower() != "https" or not parsed.netloc or parsed.username or parsed.password:
        raise RelayError("financial_url_invalid")
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_MOPS_HOSTS or port is not None:
        raise RelayError("financial_url_host_not_allowed", host)
    return url


def _validate_single_receipt_row(receipt: dict, actual_sha: str) -> dict:
    url = _validate_mops_url(receipt.get("url"))

    expected_sha = receipt.get("sha256")
    if not isinstance(expected_sha, str) or not HEX64.match(expected_sha):
        raise RelayError("financial_receipt_invalid", "sha256_format")
    if actual_sha != expected_sha:
        raise RelayError("financial_sha256_mismatch", f"expected={expected_sha},actual={actual_sha}")

    cap_snake = receipt.get("captured_at")
    cap_camel = receipt.get("capturedAt")
    if cap_snake is not None and cap_camel is not None and cap_snake != cap_camel:
        raise RelayError("financial_receipt_invalid", "captured_at_conflict")
    captured_raw = cap_snake if cap_snake is not None else cap_camel
    if not isinstance(captured_raw, str) or not captured_raw.strip():
        raise RelayError("financial_captured_at_invalid")
    try:
        parsed_time = parse_time(captured_raw.strip())
    except RelayError:
        raise RelayError("financial_captured_at_invalid") from None

    return {
        "url": url,
        "sha256": actual_sha,
        "captured_at": parsed_time.isoformat(),
    }


def validate_receipt(receipt: dict, raw_bytes: bytes) -> dict:
    """核對輸入 HTML bytes 與收據（單一列物件或 relay-fetch/v1 整份收據）。"""
    if not isinstance(raw_bytes, (bytes, bytearray)):
        raise RelayError("financial_receipt_invalid", "bytes_required")
    raw = bytes(raw_bytes)
    if not raw:
        raise RelayError("financial_empty_html")
    if len(raw) > MAX_HTML_BYTES:
        raise RelayError("financial_html_too_large")
    if not isinstance(receipt, dict):
        raise RelayError("financial_receipt_invalid", "dict_required")

    actual_sha = sha256(raw)
    schema = receipt.get("schema")
    if schema == "relay-fetch/v1":
        rows = receipt.get("rows")
        if not isinstance(rows, list):
            raise RelayError("financial_receipt_invalid", "rows_must_be_list")
        if any(not isinstance(row, dict) for row in rows):
            raise RelayError("financial_receipt_invalid", "row_not_dict")

        matched = [row for row in rows if row.get("sha256") == actual_sha]
        if not matched:
            raise RelayError("financial_receipt_row_not_found", f"sha256={actual_sha}")

        def _validate_fetch_row(row: dict) -> dict:
            kind = row.get("kind")
            if kind != "financial_report":
                raise RelayError("financial_receipt_invalid", f"unsupported_kind:{kind}")
            result_code = row.get("result_code")
            if not isinstance(result_code, str) or not result_code:
                raise RelayError("financial_receipt_invalid", "missing_result_code")
            if result_code not in ("ok", "ok_content_changed", "soft_not_found"):
                raise RelayError("financial_receipt_row_failed", result_code)
            row_co_id = row.get("co_id")
            if not isinstance(row_co_id, str) or row_co_id != row_co_id.strip() or not TW_CODE.match(row_co_id):
                raise RelayError("financial_receipt_invalid", f"invalid_co_id:{row_co_id}")
            norm = _validate_single_receipt_row(row, actual_sha)
            query = parse.parse_qs(parse.urlsplit(norm["url"]).query, keep_blank_values=True)
            if "CO_ID" in query and query["CO_ID"] != [row_co_id]:
                raise RelayError("financial_receipt_invalid", "row_co_id_url_mismatch")
            return norm

        if len(matched) == 1:
            return _validate_fetch_row(matched[0])

        validated_pairs = []
        for row in matched:
            try:
                validated_pairs.append((_validate_fetch_row(row), None))
            except RelayError as err:
                validated_pairs.append((None, err))
        errors = [err for _, err in validated_pairs if err is not None]
        norms = [norm for norm, err in validated_pairs if err is None]
        if errors and norms:
            raise RelayError("financial_receipt_ambiguous_rows", "inconsistent_rows")
        if errors:
            first_sig = (errors[0].code, errors[0].detail)
            if any((e.code, e.detail) != first_sig for e in errors[1:]):
                raise RelayError("financial_receipt_ambiguous_rows", "inconsistent_rows")
            raise errors[0]

        sigs = {
            (
                norm["url"],
                norm["sha256"],
                norm["captured_at"],
                row.get("kind"),
                row.get("co_id"),
                row.get("result_code"),
            )
            for row, (norm, _) in zip(matched, validated_pairs)
        }
        if len(sigs) > 1:
            if len({norm["url"] for norm in norms}) > 1:
                detail = "url_mismatch"
            elif len({norm["captured_at"] for norm in norms}) > 1:
                detail = "captured_at_mismatch"
            else:
                detail = "metadata_mismatch"
            raise RelayError("financial_receipt_ambiguous_rows", detail)
        return norms[0]

    if isinstance(schema, str) and schema.startswith("relay-fetch/"):
        raise RelayError("financial_receipt_schema_unsupported", schema)

    return _validate_single_receipt_row(receipt, actual_sha)


def read_html_bytes(path) -> bytes:
    """安全讀取本機 HTML 原始 bytes（拒絕符號連結、非常規檔與過大檔案）。"""
    if not path or not isinstance(path, (str, os.PathLike)):
        raise RelayError("financial_html_path_invalid")
    target = Path(path)
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(str(target), flags)
    except FileNotFoundError:
        raise RelayError("financial_html_missing", target.name) from None
    except OSError as error:
        if error.errno == errno.ELOOP:
            raise RelayError("financial_html_symlink", target.name) from None
        raise RelayError("financial_html_unreadable", target.name) from None
    with os.fdopen(fd, "rb") as stream:
        st = os.fstat(stream.fileno())
        if not stat.S_ISREG(st.st_mode):
            raise RelayError("financial_html_unreadable", "not_regular_file")
        if st.st_size > MAX_HTML_BYTES:
            raise RelayError("financial_html_too_large")
        raw = stream.read(MAX_HTML_BYTES + 1)
    if len(raw) > MAX_HTML_BYTES:
        raise RelayError("financial_html_too_large")
    if not raw:
        raise RelayError("financial_empty_html")
    return raw


def _is_valid_non_ascii_char(ch: str) -> bool:
    code = ord(ch)
    cat = unicodedata.category(ch)
    if cat in ("Cc", "Cf", "Cs", "Co", "Cn"):
        return False
    if (
        0x4E00 <= code <= 0x9FFF
        or 0x3400 <= code <= 0x4DBF
        or 0xF900 <= code <= 0xFAFF
        or 0x3000 <= code <= 0x303F
        or 0xFF00 <= code <= 0xFFEF
        or 0x2000 <= code <= 0x206F
        or 0x2100 <= code <= 0x26FF
        or 0x3100 <= code <= 0x312F
        or 0x00A0 <= code <= 0x00FF
        or 0x0391 <= code <= 0x03C9
    ):
        return True
    return False


def _is_plausible_decoded_text(text: str, has_non_ascii_bytes: bool) -> bool:
    if "\ufffd" in text:
        return False
    for ch in text:
        if ch in ("\t", "\n", "\r", "\x0c"):
            continue
        if unicodedata.category(ch) in ("Cc", "Cf", "Cs", "Co", "Cn"):
            return False
    if not (_HTML_STRUCTURE_RE.search(text) or MISSING_FILE_MARKER in text):
        return False
    if has_non_ascii_bytes:
        non_ascii = [ch for ch in text if ord(ch) >= 0x80]
        if not non_ascii:
            return False
        valid_count = sum(1 for ch in non_ascii if _is_valid_non_ascii_char(ch))
        if valid_count * 100 < len(non_ascii) * 80:
            return False
    return True


def _compute_visible_text_sha256(html_text: str) -> str:
    stripped = _SCRIPT_STYLE_RE.sub(" ", html_text)
    stripped = _HTML_TAG_RE.sub(" ", stripped)
    collapsed = " ".join(stripped.split())
    return sha256(collapsed.encode("utf-8"))


def _pick_big5_family_candidate(raw: bytes, has_non_ascii: bool) -> tuple[str, str] | None:
    """在 Big5 家族內部擇優：純 Big5（與 cp950 完全同字）標 big5；含 ～/‧/碁 等 Windows/ETen 字標 cp950；其餘才退回 big5hkscs。"""
    decoded_by_codec = {}
    for codec in ("cp950", "big5", "big5hkscs"):
        try:
            text = raw.decode(codec, errors="strict")
        except UnicodeDecodeError:
            continue
        if _is_plausible_decoded_text(text, has_non_ascii):
            decoded_by_codec[codec] = text

    if not decoded_by_codec:
        return None
    if "cp950" in decoded_by_codec:
        if "big5" in decoded_by_codec and decoded_by_codec["big5"] == decoded_by_codec["cp950"]:
            return ("big5", decoded_by_codec["big5"])
        return ("cp950", decoded_by_codec["cp950"])
    if "big5" in decoded_by_codec:
        return ("big5", decoded_by_codec["big5"])
    return ("big5hkscs", decoded_by_codec["big5hkscs"])


def decode_html_bytes(raw: bytes) -> dict:
    """偵測並驗證 HTML 實際編碼；不輕信檔頭宣告，判不出來就拒收。"""
    if not isinstance(raw, (bytes, bytearray)) or not raw:
        raise RelayError("financial_empty_html")
    raw = bytes(raw)

    if b"\x00" in raw or raw.startswith((b"\xff\xfe", b"\xfe\xff", b"\x00\x00\xfe\xff")):
        raise RelayError("financial_encoding_unrecognized", "null_or_utf16_bom")
    if any(b < 32 and b not in (9, 10, 12, 13) for b in raw):
        raise RelayError("financial_encoding_unrecognized", "control_bytes")

    head_latin = raw[:2048].decode("latin-1")
    declared = []
    for regex in (_META_CHARSET_RE, _XML_ENCODING_RE):
        for match in regex.finditer(head_latin):
            val = match.group(1).strip()
            if val and val not in declared:
                declared.append(val)

    has_non_ascii = any(b >= 0x80 for b in raw)
    candidates = []

    if raw.startswith(b"\xef\xbb\xbf"):
        try:
            text = raw.decode("utf-8-sig", errors="strict")
        except UnicodeDecodeError:
            text = None
        if text is not None and _is_plausible_decoded_text(text, has_non_ascii):
            candidates.append(("utf-8", text))
    else:
        try:
            utf8_text = raw.decode("utf-8", errors="strict")
        except UnicodeDecodeError:
            utf8_text = None
        if utf8_text is not None and _is_plausible_decoded_text(utf8_text, has_non_ascii):
            candidates.append(("utf-8", utf8_text))

        # Big5 家族內部只取一個代表，避免 big5 / cp950 / big5hkscs 因少數標點（如 ～／•）互判歧義。
        big5_cand = _pick_big5_family_candidate(raw, has_non_ascii)
        if big5_cand is not None:
            if not candidates or big5_cand[1] != candidates[0][1]:
                candidates.append(big5_cand)

    if not candidates:
        raise RelayError("financial_encoding_unrecognized")

    if len(candidates) == 1:
        detected_encoding, text = candidates[0]
    else:
        # 只有跨編碼家族（例如 UTF-8 與 CP950）解出不同字串時，才用中文關鍵詞消歧；打平即拒收。
        scored = []
        for codec, cand_text in candidates:
            hits = sum(1 for marker in _MOPS_ZH_MARKERS if marker in cand_text)
            scored.append((hits, codec, cand_text))
        scored.sort(key=lambda item: item[0], reverse=True)
        top_hits = scored[0][0]
        tied = [item for item in scored if item[0] == top_hits]
        if top_hits == 0 or len(tied) > 1:
            raise RelayError("financial_encoding_ambiguous", ",".join(item[1] for item in tied))
        _, detected_encoding, text = scored[0]

    declared_lower = {item.lower() for item in declared}
    encoding_mismatch = bool(declared_lower) and declared_lower != {detected_encoding.lower()}

    return {
        "text": text,
        "detected_encoding": detected_encoding,
        "declared_charsets": declared,
        "encoding_mismatch": encoding_mismatch,
        "raw_sha256": sha256(raw),
        "decoded_utf8_sha256": sha256(text.encode("utf-8")),
        "visible_text_sha256": _compute_visible_text_sha256(text),
    }


class ReportParser(HTMLParser):
    """結構化解析 MOPS iXBRL HTML：title、contexts、units、表格列與 ix:nonfraction。"""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.titles = []
        self._in_title = False
        self._title_parts = []

        self.contexts = {}
        self._ctx_id = None
        self._ctx_data = None
        self._ctx_field = None
        self._ctx_parts = []
        self._ctx_dim_depth = 0

        self.units = {}
        self._unit_id = None
        self._unit_data = None
        self._unit_bucket = "measures"
        self._in_measure = False
        self._measure_parts = []

        self._in_tr = False
        self._td_index = -1
        self._in_td = False
        self._td_parts = []
        self._row_code = None
        self._in_zh_span = False
        self._zh_parts = []
        self._row_label_zh = None

        self.facts = []
        self._fact = None
        self._fact_depth = 0

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        attributes = {k.lower(): v for k, v in attrs}

        if t == "title":
            self._in_title = True
            self._title_parts = []
        elif t == "xbrli:context":
            cid = attributes.get("id")
            if not cid:
                raise RelayError("financial_malformed_xbrl", "context_missing_id")
            self._ctx_id = cid
            self._ctx_data = {
                "id": cid,
                "identifier": None,
                "start": None,
                "end": None,
                "instant": None,
                "dimensions": [],
                "has_dimensions": False,
            }
            self._ctx_dim_depth = 0
        elif self._ctx_data is not None:
            if t in ("xbrli:segment", "xbrli:scenario"):
                self._ctx_data["has_dimensions"] = True
                self._ctx_dim_depth += 1
            elif t in ("xbrldi:explicitmember", "xbrldi:typedmember"):
                self._ctx_data["has_dimensions"] = True
                self._ctx_field = "dimension_member"
                self._ctx_parts = []
                dim = attributes.get("dimension", "")
                if dim:
                    self._ctx_data["dimensions"].append(dim)
            elif self._ctx_dim_depth > 0:
                self._ctx_data["has_dimensions"] = True
            elif t in ("xbrli:identifier", "xbrli:startdate", "xbrli:enddate", "xbrli:instant"):
                self._ctx_field = {
                    "xbrli:identifier": "identifier",
                    "xbrli:startdate": "start",
                    "xbrli:enddate": "end",
                    "xbrli:instant": "instant",
                }[t]
                self._ctx_parts = []

        if t == "xbrli:unit":
            uid = attributes.get("id")
            if not uid:
                raise RelayError("financial_malformed_xbrl", "unit_missing_id")
            self._unit_id = uid
            self._unit_data = {"measures": [], "numerator": [], "denominator": []}
            self._unit_bucket = "measures"
        elif self._unit_data is not None:
            if t == "xbrli:unitnumerator":
                self._unit_bucket = "numerator"
            elif t == "xbrli:unitdenominator":
                self._unit_bucket = "denominator"
            elif t == "xbrli:measure":
                self._in_measure = True
                self._measure_parts = []

        if t == "tr":
            self._in_tr = True
            self._td_index = -1
            self._row_code = None
            self._row_label_zh = None
        elif self._in_tr and t in ("td", "th"):
            self._td_index += 1
            self._in_td = True
            self._td_parts = []
        elif self._in_tr and t == "span" and "zh" in (attributes.get("class") or "").split():
            self._in_zh_span = True
            self._zh_parts = []

        if t == "ix:nonfraction":
            line, col = self.getpos()
            self._fact = {
                "attributes": attributes,
                "parts": [],
                "line": line,
                "col": col,
                "row_code": self._row_code,
                "row_label_zh": self._row_label_zh,
            }
            self._fact_depth = 1
        elif self._fact is not None:
            self._fact_depth += 1

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        t = tag.lower()
        if t == "title" and self._in_title:
            self._in_title = False
            title = " ".join("".join(self._title_parts).split())
            if title:
                self.titles.append(title)

        if self._ctx_data is not None:
            if self._ctx_field and t in (
                "xbrli:identifier",
                "xbrli:startdate",
                "xbrli:enddate",
                "xbrli:instant",
                "xbrldi:explicitmember",
                "xbrldi:typedmember",
            ):
                val = "".join(self._ctx_parts).strip()
                if self._ctx_field == "dimension_member":
                    if val:
                        self._ctx_data["dimensions"].append(val)
                else:
                    self._ctx_data[self._ctx_field] = val
                self._ctx_field = None
                self._ctx_parts = []
            elif t in ("xbrli:segment", "xbrli:scenario"):
                self._ctx_dim_depth = max(0, self._ctx_dim_depth - 1)
            elif t == "xbrli:context":
                cid = self._ctx_id
                existing = self.contexts.get(cid)
                if existing is not None and existing != self._ctx_data:
                    raise RelayError("financial_duplicate_context", cid)
                self.contexts[cid] = self._ctx_data
                self._ctx_id = None
                self._ctx_data = None
                self._ctx_field = None
                self._ctx_parts = []
                self._ctx_dim_depth = 0

        if self._unit_data is not None:
            if t == "xbrli:measure" and self._in_measure:
                val = "".join(self._measure_parts).strip()
                if val:
                    self._unit_data[self._unit_bucket].append(val)
                self._in_measure = False
                self._measure_parts = []
            elif t in ("xbrli:unitnumerator", "xbrli:unitdenominator"):
                self._unit_bucket = "measures"
            elif t == "xbrli:unit":
                uid = self._unit_id
                existing = self.units.get(uid)
                if existing is not None and existing != self._unit_data:
                    raise RelayError("financial_duplicate_unit", uid)
                self.units[uid] = self._unit_data
                self._unit_id = None
                self._unit_data = None
                self._unit_bucket = "measures"
                self._in_measure = False

        if self._in_tr:
            if t == "span" and self._in_zh_span:
                self._in_zh_span = False
                label = " ".join("".join(self._zh_parts).split())
                if label and self._row_label_zh is None:
                    self._row_label_zh = label
            elif t in ("td", "th") and self._in_td:
                self._in_td = False
                cell = " ".join("".join(self._td_parts).split())
                if self._td_index == 0 and cell and re.match(r"^[0-9A-Za-z-]{2,12}\Z", cell):
                    self._row_code = cell
                elif self._td_index == 1 and cell and self._row_label_zh is None:
                    self._row_label_zh = cell
            elif t == "tr":
                self._in_tr = False
                self._in_td = False
                self._in_zh_span = False

        if self._fact is not None:
            self._fact_depth -= 1
            if self._fact_depth == 0:
                self._fact["display_value"] = "".join(self._fact.pop("parts")).strip()
                self.facts.append(self._fact)
                self._fact = None

    def handle_data(self, text):
        if self._in_title:
            self._title_parts.append(text)
        if self._ctx_field is not None:
            self._ctx_parts.append(text)
        if self._in_measure:
            self._measure_parts.append(text)
        if self._in_td:
            self._td_parts.append(text)
        if self._in_zh_span:
            self._zh_parts.append(text)
        if self._fact is not None:
            self._fact["parts"].append(text)


def _check_url_identity(url: str, company_code: str, year: int, quarter: int) -> None:
    parsed = parse.urlsplit(url)
    query = parse.parse_qs(parsed.query, keep_blank_values=True)
    if "t164sb01" in parsed.path.lower():
        for required_key in ("CO_ID", "SYEAR", "SSEASON", "REPORT_ID"):
            if required_key not in query:
                raise RelayError("financial_url_identity_mismatch", f"missing_{required_key}")
    if not query:
        return
    if "CO_ID" in query and query["CO_ID"] != [company_code]:
        raise RelayError("financial_url_identity_mismatch", f"CO_ID={query['CO_ID']}")
    if "SYEAR" in query and query["SYEAR"] != [str(year)]:
        raise RelayError("financial_url_identity_mismatch", f"SYEAR={query['SYEAR']}")
    if "SSEASON" in query and query["SSEASON"] != [str(quarter)]:
        raise RelayError("financial_url_identity_mismatch", f"SSEASON={query['SSEASON']}")
    if "REPORT_ID" in query and [v.upper() for v in query["REPORT_ID"]] != ["C"]:
        raise RelayError("financial_url_identity_mismatch", f"REPORT_ID={query['REPORT_ID']}")


def _verify_identity_and_scope(parser: ReportParser, text: str, company_code: str, period: str) -> str:
    matched_title = None
    for title in parser.titles:
        m = _TITLE_IDENTITY_RE.match(title)
        if m:
            if m.group(1) != company_code:
                raise RelayError("financial_company_mismatch", m.group(1))
            if m.group(2).upper() != period:
                raise RelayError("financial_period_mismatch", m.group(2).upper())
            matched_title = title
            break
    if matched_title is None:
        raise RelayError("financial_identity_unverified", "missing_or_invalid_title")

    normalized_text = " ".join(text.split())
    if _NON_CONSOLIDATED_RE.search(normalized_text):
        raise RelayError("financial_scope_not_consolidated")
    cons_matches = [m.group(1).upper() for m in _CONSOLIDATED_RE.finditer(normalized_text)]
    if not cons_matches:
        raise RelayError("financial_scope_not_consolidated", "missing_consolidated_header")
    if period not in cons_matches:
        raise RelayError("financial_period_mismatch", ",".join(sorted(set(cons_matches))))

    if not parser.contexts:
        raise RelayError("financial_malformed_xbrl", "no_xbrl_contexts")

    identifiers = {
        ctx["identifier"]
        for ctx in parser.contexts.values()
        if ctx.get("identifier") and (ctx.get("start") or ctx.get("instant"))
    }
    if identifiers and company_code not in identifiers:
        raise RelayError("financial_company_mismatch", ",".join(sorted(identifiers)))

    return matched_title


def _extract_single_metric(
    parser: ReportParser,
    single_quarter_contexts: dict[str, dict],
    company_code: str,
    company_type: str,
    period: str,
    start_iso: str,
    end_iso: str,
    metric_key: str,
    spec: tuple[str, str, str],
    source_meta: dict,
) -> dict:
    xbrl_name, label_zh, kind = spec
    matches = [
        fact
        for fact in parser.facts
        if fact["attributes"].get("name") == xbrl_name
        and fact["attributes"].get("contextref") in single_quarter_contexts
    ]
    if not matches:
        raise RelayError("financial_missing_metric", f"{company_code}/{period}/{metric_key}")
    if len(matches) > 1:
        raise RelayError("financial_ambiguous_fact", f"{company_code}/{period}/{metric_key}")

    fact = matches[0]
    attrs = fact["attributes"]
    ctx_id = attrs["contextref"]
    ctx = single_quarter_contexts[ctx_id]

    fmt = (attrs.get("format") or "").strip().lower()
    ctx_tag = f"{company_code}/{period}/{metric_key}"
    if fmt not in ("ixt:numdotdecimal", "ixt:num-dot-decimal"):
        raise RelayError("financial_unsupported_format", f"{ctx_tag}:{fmt or 'missing'}")

    unit_ref = attrs.get("unitref")
    if not unit_ref or unit_ref not in parser.units:
        raise RelayError("financial_unsupported_unit", f"{ctx_tag}:{unit_ref}")
    unit_def = parser.units[unit_ref]
    if kind == "eps":
        expected_unit = {"measures": [], "numerator": ["iso4217:TWD"], "denominator": ["xbrli:shares"]}
        if unit_def != expected_unit:
            raise RelayError("financial_unsupported_unit", f"{ctx_tag}:{unit_ref}")
        canonical_unit = "TWD/share"
    else:
        expected_unit = {"measures": ["iso4217:TWD"], "numerator": [], "denominator": []}
        if unit_def != expected_unit:
            raise RelayError("financial_unsupported_currency", f"{ctx_tag}:{unit_ref}")
        canonical_unit = "TWD"

    sign = attrs.get("sign", "")
    if sign not in ("", "-"):
        raise RelayError("financial_unsupported_sign", f"{ctx_tag}:{sign}")

    raw_display = fact["display_value"]
    cleaned_display = raw_display.replace("\xa0", "").replace("\u3000", "").strip()
    if not DECIMAL_DISPLAY_RE.match(cleaned_display):
        raise RelayError("financial_invalid_number", f"{ctx_tag}:{raw_display}")

    scale_str = attrs.get("scale", "0").strip()
    if not SCALE_RE.match(scale_str):
        raise RelayError("financial_unsupported_scale", f"{ctx_tag}:{scale_str}")
    scale = int(scale_str)
    if kind == "eps":
        if scale != 0:
            raise RelayError("financial_unsupported_scale", f"{ctx_tag}:eps_scale={scale}")
        raw_unit_label = "元/股"
    else:
        if scale < 0 or scale > 9:
            raise RelayError("financial_unsupported_scale", f"{ctx_tag}:monetary_scale={scale}")
        raw_unit_label = {0: "元", 3: "仟元", 6: "百萬元"}.get(scale, f"TWD*10^{scale}")

    base = parse_exact_decimal(cleaned_display.replace(",", ""), "financial_invalid_number")
    scaled = base * (Decimal(10) ** scale)
    if sign == "-":
        scaled = -scaled
    value_str = format_decimal(scaled)

    raw_field_name = fact["row_label_zh"] or xbrl_name
    locator = f'ix:nonfraction[name="{xbrl_name}"][contextref="{ctx_id}"]@line:{fact["line"]}:col:{fact["col"]}'

    return {
        "metric": metric_key,
        "label_zh": label_zh,
        "company_code": company_code,
        "company_type": company_type,
        "period": period,
        "period_start": start_iso,
        "period_end": end_iso,
        "basis": "consolidated_single_quarter",
        "value": value_str,
        "unit": canonical_unit,
        "currency": "TWD",
        "raw_field_name": raw_field_name,
        "xbrl_name": xbrl_name,
        "raw_row_code": fact["row_code"],
        "raw_row_label": fact["row_label_zh"],
        "raw_display_value": raw_display,
        "raw_scale": scale,
        "raw_sign": sign,
        "raw_unit_ref": unit_ref,
        "raw_unit_label": raw_unit_label,
        "unit_definition": unit_def,
        "context": {
            "id": ctx_id,
            "entity": ctx["identifier"],
            "start": ctx["start"],
            "end": ctx["end"],
            "dimensions": list(ctx["dimensions"]),
        },
        "locator": locator,
        "source": dict(source_meta),
    }


def _provenance_brief(metric: dict) -> dict:
    return {
        "value": metric.get("value"),
        "unit": metric.get("unit"),
        "period": metric.get("period"),
        "basis": metric.get("basis"),
        "raw_field_name": metric.get("raw_field_name"),
        "raw_display_value": metric.get("raw_display_value"),
        "raw_unit_label": metric.get("raw_unit_label"),
        "locator": metric.get("locator"),
        "source": metric.get("source"),
    }


def extract_report(
    raw_bytes: bytes,
    receipt: dict,
    company_code: str,
    period: str,
    company_type: str = "general",
    *,
    allow_partial: bool = False,
) -> dict:
    """解析並驗證單份官方財報 HTML，回傳單季數字與完整出處指紋。"""
    company_code = _validate_company_code(company_code)
    if company_type not in COMPANY_TYPES:
        raise RelayError("financial_unsupported_company_type", str(company_type))
    year, quarter, start_iso, end_iso = parse_period(period)
    period = f"{year:04d}Q{quarter}"

    receipt_norm = validate_receipt(receipt, raw_bytes)
    _check_url_identity(receipt_norm["url"], company_code, year, quarter)

    decoded = decode_html_bytes(raw_bytes)
    text = decoded["text"]
    encoding_info = {
        "detected_encoding": decoded["detected_encoding"],
        "declared_charsets": decoded["declared_charsets"],
        "encoding_mismatch": decoded["encoding_mismatch"],
    }
    source_meta = {
        "url": receipt_norm["url"],
        "raw_sha256": decoded["raw_sha256"],
        "decoded_utf8_sha256": decoded["decoded_utf8_sha256"],
        "visible_text_sha256": decoded["visible_text_sha256"],
        "captured_at": receipt_norm["captured_at"],
    }

    text_lower = text.lower()
    if MISSING_FILE_MARKER in text and len(text) < 2000 and "<xbrli:context" not in text_lower and "<ix:nonfraction" not in text_lower:
        return {
            "schema": EXTRACTION_SCHEMA,
            "status": "file_not_found",
            "status_zh": MISSING_FILE_MARKER,
            "reason_code": "file_not_found",
            "note": "檔案不存在頁不代表未公告",
            "company_code": company_code,
            "company_type": company_type,
            "period": period,
            "period_start": start_iso,
            "period_end": end_iso,
            "basis": "consolidated_single_quarter",
            "report_title": None,
            "encoding": encoding_info,
            "source": source_meta,
            "metrics": {},
            "derived": {},
        }

    parser = ReportParser()
    parser.feed(text)
    parser.close()

    report_title = _verify_identity_and_scope(parser, text, company_code, period)

    available_duration_contexts = [
        {
            "id": ctx["id"],
            "entity": ctx["identifier"],
            "start": ctx["start"],
            "end": ctx["end"],
        }
        for ctx in parser.contexts.values()
        if ctx["identifier"] == company_code
        and ctx["start"]
        and ctx["end"]
        and ctx["instant"] is None
        and not ctx["has_dimensions"]
        and not ctx["dimensions"]
    ]
    single_quarter_contexts = {
        ctx["id"]: ctx
        for ctx in parser.contexts.values()
        if ctx["identifier"] == company_code
        and ctx["start"] == start_iso
        and ctx["end"] == end_iso
        and ctx["instant"] is None
        and not ctx["has_dimensions"]
        and not ctx["dimensions"]
    }

    if not single_quarter_contexts:
        return {
            "schema": EXTRACTION_SCHEMA,
            "status": "no_single_quarter_data",
            "status_zh": "無單季數字",
            "reason_code": "no_single_quarter_column",
            "note": "原件未提供該期單季欄（例如全年累計），不從累計相減湊數",
            "company_code": company_code,
            "company_type": company_type,
            "period": period,
            "period_start": start_iso,
            "period_end": end_iso,
            "basis": "consolidated_single_quarter",
            "report_title": report_title,
            "encoding": encoding_info,
            "source": source_meta,
            "available_duration_contexts": available_duration_contexts,
            "metrics": {},
            "derived": {},
        }

    specs = METRIC_SPECS[company_type]
    metrics = {}
    missing = []
    for metric_key, spec in specs.items():
        try:
            metrics[metric_key] = _extract_single_metric(
                parser,
                single_quarter_contexts,
                company_code,
                company_type,
                period,
                start_iso,
                end_iso,
                metric_key,
                spec,
                source_meta,
            )
        except RelayError as err:
            if err.code == "financial_missing_metric":
                missing.append(metric_key)
            else:
                raise
    if missing and not allow_partial:
        raise RelayError("financial_missing_metric", f"{company_code}/{period}:{','.join(missing)}")

    derived = {}
    if company_type == "general" and "operating_profit" in metrics and "revenue" in metrics:
        op_m = metrics["operating_profit"]
        rev_m = metrics["revenue"]
        op = parse_exact_decimal(op_m["value"])
        rev = parse_exact_decimal(rev_m["value"])
        margin_common = {
            "label_zh": "營業利益率",
            "raw_field_name": "營業利益÷營業收入×100",
            "unit": "%",
            "period": period,
            "period_start": start_iso,
            "period_end": end_iso,
            "basis": "consolidated_single_quarter",
            "locator": {
                "operating_profit": op_m["locator"],
                "revenue": rev_m["locator"],
            },
            "source": dict(source_meta),
            "input_facts": {
                "operating_profit": _provenance_brief(op_m),
                "revenue": _provenance_brief(rev_m),
            },
        }
        if rev == 0:
            derived["operating_margin"] = dict(margin_common, value=None, reason_code="zero_revenue")
        else:
            exact = Fraction(op) / Fraction(rev) * 100
            rounded = quantize_half_away(exact, 2)
            derived["operating_margin"] = dict(
                margin_common,
                value=format_decimal(rounded),
                exact_fraction={
                    "numerator": str(exact.numerator),
                    "denominator": str(exact.denominator),
                },
            )

    status = "partial" if missing else "ok"
    out = {
        "schema": EXTRACTION_SCHEMA,
        "status": status,
        "company_code": company_code,
        "company_type": company_type,
        "period": period,
        "period_start": start_iso,
        "period_end": end_iso,
        "basis": "consolidated_single_quarter",
        "report_title": report_title,
        "encoding": encoding_info,
        "source": source_meta,
        "metrics": metrics,
        "derived": derived,
    }
    if missing:
        out["missing_metrics"] = missing
        out["reason_code"] = "missing_required_metric"
    return out


def consolidate_reports(reports: list[dict]) -> dict[tuple[str, str], dict]:
    """依 (company_code, period) 彙整財報；同公司同期數字不同時兩份都留並標 restated。"""
    grouped: dict[tuple[str, str], list[dict]] = {}
    for report in reports:
        if not isinstance(report, dict):
            raise RelayError("financial_invalid_report")
        code = report.get("company_code")
        period = report.get("period")
        if not code or not period:
            raise RelayError("financial_period_required")
        parse_period(period)
        grouped.setdefault((code, period), []).append(report)

    out: dict[tuple[str, str], dict] = {}
    for key, items in sorted(grouped.items()):
        code, period = key
        val_items = [item for item in items if item.get("status") in ("ok", "partial")]
        no_sq_items = [item for item in items if item.get("status") == "no_single_quarter_data"]
        fnf_items = [item for item in items if item.get("status") == "file_not_found"]
        err_items = [item for item in items if item.get("status") == "extraction_error"]
        other_items = [
            item
            for item in items
            if item.get("status")
            not in ("ok", "partial", "no_single_quarter_data", "file_not_found", "extraction_error")
        ]
        if other_items:
            raise RelayError("financial_invalid_report", f"{code}/{period}:{other_items[0].get('status')}")

        if err_items and not val_items and not no_sq_items:
            out[key] = {
                "company_code": code,
                "company_type": err_items[0].get("company_type"),
                "period": period,
                "status": "extraction_error",
                "restated": False,
                "selected": None,
                "versions": err_items,
                "other_attempts": fnf_items,
            }
            continue

        if val_items:
            dedup: dict[str, dict] = {}
            for item in val_items:
                sha_key = (item.get("source") or {}).get("raw_sha256") or jsjson.fingerprint(item)
                dedup.setdefault(sha_key, item)
            versions = sorted(
                dedup.values(),
                key=lambda item: (
                    (item.get("source") or {}).get("captured_at") or "",
                    (item.get("source") or {}).get("raw_sha256") or "",
                ),
            )
            if no_sq_items or err_items:
                out[key] = {
                    "company_code": code,
                    "company_type": versions[0].get("company_type"),
                    "period": period,
                    "status": "report_conflict",
                    "restated": False,
                    "conflict_reason": "mixed_ok_and_error_or_no_single_quarter_data",
                    "selected": None,
                    "versions": versions + no_sq_items + err_items,
                    "other_attempts": fnf_items,
                }
                continue

            all_keys = sorted({k for v in versions for k in (v.get("metrics") or {})})
            differing = []
            incomplete_mismatch = []
            for metric_key in all_keys:
                vals = []
                non_null_comparable = []
                missing_in_any = False
                for v in versions:
                    m = (v.get("metrics") or {}).get(metric_key)
                    if m is None or m.get("value") is None:
                        missing_in_any = True
                        vals.append(
                            {
                                "value": None,
                                "unit": None,
                                "raw_sha256": (v.get("source") or {}).get("raw_sha256"),
                                "captured_at": (v.get("source") or {}).get("captured_at"),
                            }
                        )
                    else:
                        vals.append(
                            {
                                "value": m.get("value"),
                                "unit": m.get("unit"),
                                "raw_sha256": (v.get("source") or {}).get("raw_sha256"),
                                "captured_at": (v.get("source") or {}).get("captured_at"),
                            }
                        )
                        non_null_comparable.append(
                            (
                                parse_exact_decimal(m.get("value")),
                                m.get("unit"),
                                m.get("currency"),
                                m.get("basis"),
                            )
                        )
                if len(set(non_null_comparable)) > 1:
                    differing.append({"metric": metric_key, "versions": vals})
                elif missing_in_any:
                    incomplete_mismatch.append({"metric": metric_key, "versions": vals})

            if differing:
                out[key] = {
                    "company_code": code,
                    "company_type": versions[0].get("company_type"),
                    "period": period,
                    "status": "restated",
                    "restated": True,
                    "selected": None,
                    "versions": versions,
                    "differing_metrics": differing,
                    "other_attempts": fnf_items,
                }
            elif incomplete_mismatch:
                out[key] = {
                    "company_code": code,
                    "company_type": versions[0].get("company_type"),
                    "period": period,
                    "status": "report_conflict",
                    "restated": False,
                    "conflict_reason": "incomplete_version_mismatch",
                    "selected": None,
                    "versions": versions,
                    "incomplete_metrics": incomplete_mismatch,
                    "other_attempts": fnf_items,
                }
            else:
                selected_status = "partial" if any(v.get("status") == "partial" for v in versions) else "ok"
                out[key] = {
                    "company_code": code,
                    "company_type": versions[0].get("company_type"),
                    "period": period,
                    "status": selected_status,
                    "restated": False,
                    "selected": versions[0],
                    "versions": versions,
                    "other_attempts": fnf_items,
                }
        elif no_sq_items and err_items:
            out[key] = {
                "company_code": code,
                "company_type": no_sq_items[0].get("company_type") or err_items[0].get("company_type"),
                "period": period,
                "status": "report_conflict",
                "restated": False,
                "conflict_reason": "mixed_no_single_quarter_data_and_extraction_error",
                "selected": None,
                "versions": no_sq_items + err_items,
                "other_attempts": fnf_items,
            }
        elif no_sq_items:
            out[key] = {
                "company_code": code,
                "company_type": no_sq_items[0].get("company_type"),
                "period": period,
                "status": "no_single_quarter_data",
                "restated": False,
                "selected": None,
                "versions": no_sq_items,
                "other_attempts": fnf_items,
            }
        else:
            out[key] = {
                "company_code": code,
                "company_type": fnf_items[0].get("company_type"),
                "period": period,
                "status": "file_not_found",
                "restated": False,
                "selected": None,
                "versions": fnf_items,
                "other_attempts": [],
            }
    return out


def load_rubric(source) -> dict:
    """唯讀載入規則檔（路徑或 raw bytes），回傳內容與 SHA-256。"""
    if isinstance(source, (bytes, bytearray)):
        raw = bytes(source)
    else:
        path = Path(source)
        if path.is_symlink():
            raise RelayError("financial_rubric_symlink", path.name)
        if not path.is_file():
            raise RelayError("financial_rubric_missing", path.name)
        raw = path.read_bytes()
    data = jsjson.loads(raw)
    if not isinstance(data, dict):
        raise RelayError("financial_rubric_invalid", "not_object")
    return {
        "rubric": data,
        "rubric_sha256": sha256(raw),
        "version": data.get("version"),
    }


def _unknown_factor(
    company_code: str,
    company_type: str,
    reason_code: str,
    rubric_bundle: dict | None,
    periods: dict | None = None,
    detail: str | None = None,
    extra: dict | None = None,
) -> dict:
    out = {
        "schema": EVALUATION_SCHEMA,
        "company_code": company_code,
        "company_type": company_type,
        "factor": "財",
        "status": "unknown",
        "suggested_level": None,
        "reason_code": reason_code,
        "periods": periods,
        "rubric_version": (rubric_bundle or {}).get("version"),
        "rubric_sha256": (rubric_bundle or {}).get("rubric_sha256"),
    }
    if detail:
        out["detail"] = detail
    if extra:
        out.update(extra)
    return out


def _classify_metric_delta(from_val: Decimal, to_val: Decimal) -> tuple[str, bool]:
    """回傳 (change_kind, still_negative) 供檢視，比較仍嚴格照 to_val > from_val。"""
    if to_val == from_val:
        return "unchanged", to_val < 0
    if to_val > from_val:
        if from_val < 0 and to_val > 0:
            return "loss_to_profit", False
        if from_val < 0 and to_val < 0:
            return "loss_narrowed", True
        return "increased", to_val < 0
    return "decreased", to_val < 0


def _unwrap_period_slot(slot: dict | None) -> tuple[str, dict | None, dict | None]:
    """接受 consolidate_reports 的 slot 或單份 extract_report 物件，回傳 (status, report, raw_slot)。"""
    if slot is None:
        return "missing", None, None
    if not isinstance(slot, dict):
        return "invalid", None, None
    if "restated" in slot or "versions" in slot:
        status = slot.get("status")
        if status == "restated" or slot.get("restated"):
            return "restated", None, slot
        if status == "report_conflict":
            return "report_conflict", None, slot
        if status in ("ok", "partial") and isinstance(slot.get("selected"), dict):
            return status, slot["selected"], slot
        if status in ("file_not_found", "no_single_quarter_data", "extraction_error"):
            return status, None, slot
        return "missing", None, slot
    status = slot.get("status")
    if status in ("ok", "partial"):
        return status, slot, None
    if status in ("file_not_found", "no_single_quarter_data", "extraction_error"):
        return status, None, None
    return "missing", None, None


def _validate_rubric_rule_text(company_type: str, rule_text: str, period_from: str, period_to: str) -> bool:
    pattern = _NON_FINANCIAL_RULE_RE if company_type == "general" else _FINANCIAL_RULE_RE
    m = pattern.fullmatch(rule_text.strip())
    if not m:
        return False
    p_a, p_b, p_to, p_from = m.groups()
    return p_a == period_from and p_b == period_to and p_to == period_to and p_from == period_from


def evaluate_financial_factor(
    company_code: str,
    company_type: str,
    period_records: dict[str, dict],
    rubric_bundle: dict,
) -> dict:
    """完全照規則檔的 financialFactor.periods、規則句型與 levels 計算「財」建議值。

    規則檔沒寫到的情形、規則文字與期別不符、缺任一數字、身分不符、或存在重編衝突，一律回 unknown 與代碼，不給 0、不自補規則。
    """
    rubric = rubric_bundle.get("rubric") if isinstance(rubric_bundle, dict) else None
    if not isinstance(rubric, dict):
        return _unknown_factor(company_code, company_type, "rubric_incomplete", rubric_bundle)

    ff = rubric.get("financialFactor")
    levels = rubric.get("levels")
    if not isinstance(ff, dict) or not isinstance(levels, dict):
        return _unknown_factor(company_code, company_type, "rubric_incomplete", rubric_bundle)
    unknown_ff_keys = set(ff.keys()) - _ALLOWED_FINANCIAL_FACTOR_KEYS
    if unknown_ff_keys:
        return _unknown_factor(
            company_code,
            company_type,
            "rubric_rule_unsupported",
            rubric_bundle,
            detail="unknown_keys:" + ",".join(sorted(unknown_ff_keys)),
        )

    periods = ff.get("periods")
    if not isinstance(periods, dict) or set(periods.keys()) != {"from", "to"}:
        return _unknown_factor(company_code, company_type, "rubric_periods_unsupported", rubric_bundle)
    period_from = periods.get("from")
    period_to = periods.get("to")
    try:
        parse_period(period_from)
        parse_period(period_to)
    except RelayError:
        return _unknown_factor(
            company_code,
            company_type,
            "rubric_periods_unsupported",
            rubric_bundle,
            periods={"from": period_from, "to": period_to},
        )
    if period_from == period_to:
        return _unknown_factor(
            company_code,
            company_type,
            "rubric_periods_unsupported",
            rubric_bundle,
            periods={"from": period_from, "to": period_to},
        )

    period_pair = {"from": period_from, "to": period_to}

    if company_type not in COMPANY_TYPES:
        return _unknown_factor(
            company_code,
            company_type,
            "unsupported_company_type",
            rubric_bundle,
            periods=period_pair,
        )

    rule_key = "nonFinancial" if company_type == "general" else "financial"
    rule_text = ff.get(rule_key)
    if not isinstance(rule_text, str) or not rule_text.strip():
        return _unknown_factor(
            company_code,
            company_type,
            "rubric_category_rule_missing",
            rubric_bundle,
            periods=period_pair,
        )
    if not _validate_rubric_rule_text(company_type, rule_text, period_from, period_to):
        return _unknown_factor(
            company_code,
            company_type,
            "rubric_rule_unsupported",
            rubric_bundle,
            periods=period_pair,
            detail=rule_key,
        )

    if not isinstance(levels.get("0"), str) or not isinstance(levels.get("1"), str):
        return _unknown_factor(
            company_code,
            company_type,
            "rubric_level_undefined",
            rubric_bundle,
            periods=period_pair,
        )

    if not isinstance(period_records, dict):
        return _unknown_factor(
            company_code,
            company_type,
            "missing_period_data",
            rubric_bundle,
            periods=period_pair,
        )

    unwrapped = {}
    for target_period in (period_from, period_to):
        slot_status, report, raw_slot = _unwrap_period_slot(period_records.get(target_period))
        if slot_status == "restated":
            return _unknown_factor(
                company_code,
                company_type,
                "restated_conflict",
                rubric_bundle,
                periods=period_pair,
                detail=target_period,
                extra={
                    "conflicting_period": target_period,
                    "differing_metrics": (raw_slot or {}).get("differing_metrics", []),
                },
            )
        if slot_status == "report_conflict":
            return _unknown_factor(
                company_code,
                company_type,
                "report_conflict",
                rubric_bundle,
                periods=period_pair,
                detail=target_period,
            )
        if slot_status == "file_not_found":
            return _unknown_factor(
                company_code,
                company_type,
                "file_not_found",
                rubric_bundle,
                periods=period_pair,
                detail=target_period,
            )
        if slot_status == "no_single_quarter_data":
            return _unknown_factor(
                company_code,
                company_type,
                "no_single_quarter_data",
                rubric_bundle,
                periods=period_pair,
                detail=target_period,
            )
        if slot_status == "extraction_error":
            return _unknown_factor(
                company_code,
                company_type,
                "extraction_error",
                rubric_bundle,
                periods=period_pair,
                detail=target_period,
            )
        if slot_status not in ("ok", "partial") or report is None:
            return _unknown_factor(
                company_code,
                company_type,
                "missing_period_data",
                rubric_bundle,
                periods=period_pair,
                detail=target_period,
            )
        if report.get("company_code") != company_code or report.get("period") != target_period:
            return _unknown_factor(
                company_code,
                company_type,
                "report_identity_mismatch",
                rubric_bundle,
                periods=period_pair,
                detail=f"expected={company_code}/{target_period},actual={report.get('company_code')}/{report.get('period')}",
            )
        unwrapped[target_period] = report

    required_metrics = ("operating_profit",) if company_type == "general" else ("net_revenue", "net_profit")
    comparisons = []
    all_improved = True

    for metric_key in required_metrics:
        m_from = (unwrapped[period_from].get("metrics") or {}).get(metric_key)
        m_to = (unwrapped[period_to].get("metrics") or {}).get(metric_key)
        if not isinstance(m_from, dict) or not isinstance(m_to, dict):
            return _unknown_factor(
                company_code,
                company_type,
                "missing_required_metric",
                rubric_bundle,
                periods=period_pair,
                detail=metric_key,
            )
        if m_from.get("value") is None or m_to.get("value") is None:
            return _unknown_factor(
                company_code,
                company_type,
                "missing_required_metric",
                rubric_bundle,
                periods=period_pair,
                detail=metric_key,
            )
        if (
            m_from.get("company_code") != company_code
            or m_from.get("period") != period_from
            or m_to.get("company_code") != company_code
            or m_to.get("period") != period_to
        ):
            return _unknown_factor(
                company_code,
                company_type,
                "metric_identity_mismatch",
                rubric_bundle,
                periods=period_pair,
                detail=metric_key,
            )
        if (
            m_from.get("basis") != "consolidated_single_quarter"
            or m_to.get("basis") != "consolidated_single_quarter"
        ):
            return _unknown_factor(
                company_code,
                company_type,
                "incomparable_basis",
                rubric_bundle,
                periods=period_pair,
                detail=metric_key,
            )
        if m_from.get("unit") != m_to.get("unit") or m_from.get("currency") != m_to.get("currency"):
            return _unknown_factor(
                company_code,
                company_type,
                "currency_or_unit_mismatch",
                rubric_bundle,
                periods=period_pair,
                detail=metric_key,
            )

        try:
            val_from = parse_exact_decimal(m_from["value"])
            val_to = parse_exact_decimal(m_to["value"])
        except RelayError:
            return _unknown_factor(
                company_code,
                company_type,
                "invalid_metric_value",
                rubric_bundle,
                periods=period_pair,
                detail=metric_key,
            )

        increased = val_to > val_from
        if not increased:
            all_improved = False
        change_kind, still_negative = _classify_metric_delta(val_from, val_to)
        comparisons.append(
            {
                "metric": metric_key,
                "label_zh": m_to.get("label_zh") or m_from.get("label_zh") or metric_key,
                "from_period": period_from,
                "to_period": period_to,
                "from_value": format_decimal(val_from),
                "to_value": format_decimal(val_to),
                "delta": format_decimal(val_to - val_from),
                "increased": increased,
                "change_kind": change_kind,
                "still_negative": still_negative,
                "unit": m_to.get("unit"),
                "currency": m_to.get("currency"),
                "basis": "consolidated_single_quarter",
                "from_raw_field_name": m_from.get("raw_field_name"),
                "to_raw_field_name": m_to.get("raw_field_name"),
                "from_locator": m_from.get("locator"),
                "to_locator": m_to.get("locator"),
                "from_source": m_from.get("source"),
                "to_source": m_to.get("source"),
            }
        )

    suggested_level = 1 if all_improved else 0
    if company_type == "financial_holding" and not all_improved:
        if any(item["increased"] for item in comparisons):
            outcome = "partial_increase"
        elif all(item["change_kind"] == "unchanged" for item in comparisons):
            outcome = "unchanged"
        else:
            outcome = "not_increased"
    elif company_type == "general":
        outcome = comparisons[0]["change_kind"]
    else:
        outcome = "both_increased"

    return {
        "schema": EVALUATION_SCHEMA,
        "company_code": company_code,
        "company_type": company_type,
        "factor": "財",
        "status": "suggested",
        "suggested_level": suggested_level,
        "rubric_level_label": levels[str(suggested_level)],
        "outcome": outcome,
        "periods": period_pair,
        "comparisons": comparisons,
        "rule_text": rule_text,
        "rubric_version": rubric_bundle.get("version"),
        "rubric_sha256": rubric_bundle.get("rubric_sha256"),
    }


def _validate_share_source(share_source) -> str | dict:
    if isinstance(share_source, str):
        cleaned = share_source.strip()
        if not cleaned:
            raise RelayError("financial_share_source_required")
        return cleaned
    if isinstance(share_source, dict):
        if not share_source or not well_formed(share_source):
            raise RelayError("financial_share_source_required")
        return dict(share_source)
    raise RelayError("financial_share_source_required")


def _compute_single_version_eps(
    report: dict,
    share_count_dec: Decimal | None,
    share_source_norm,
    *,
    allow_missing_metrics: bool = False,
) -> dict:
    company_code = _validate_company_code(report.get("company_code"))

    period = report.get("period")
    if not isinstance(period, str) or not period.strip():
        raise RelayError("financial_period_required")
    _, _, start_iso, end_iso = parse_period(period)

    basis = report.get("basis")
    if basis != "consolidated_single_quarter":
        raise RelayError("financial_basis_required", str(basis))

    metrics = report.get("metrics") or {}
    eps_metric = metrics.get("basic_eps")
    npp_metric = metrics.get("net_profit_parent")

    if not isinstance(eps_metric, dict) or eps_metric.get("value") is None:
        if allow_missing_metrics:
            return {
                "company_code": company_code,
                "company_type": report.get("company_type"),
                "period": period,
                "period_start": start_iso,
                "period_end": end_iso,
                "basis": "consolidated_single_quarter",
                "status": "unknown",
                "reason_code": "missing_required_metric",
                "detail": "basic_eps",
                "reported_basic_eps": None,
                "computed_eps": None,
                "difference": None,
            }
        raise RelayError("financial_missing_metric", f"{company_code}/{period}/basic_eps")
    eps_co = eps_metric.get("company_code")
    if eps_co is None or eps_co == "":
        raise RelayError("financial_invalid_company_code", "basic_eps:missing_company_code")
    if _validate_company_code(eps_co) != company_code:
        raise RelayError("financial_company_mismatch", f"basic_eps:{eps_co}")
    if eps_metric.get("period") != period or eps_metric.get("basis") != "consolidated_single_quarter":
        raise RelayError("financial_period_required", "basic_eps")

    reported_val = parse_exact_decimal(eps_metric["value"])
    reported_block = {
        "value": format_decimal(reported_val),
        "raw_display_value": eps_metric.get("raw_display_value"),
        "raw_sign": eps_metric.get("raw_sign", ""),
        "unit": eps_metric.get("unit", "TWD/share"),
        "currency": eps_metric.get("currency", "TWD"),
        "period": period,
        "period_start": eps_metric.get("period_start", start_iso),
        "period_end": eps_metric.get("period_end", end_iso),
        "basis": "consolidated_single_quarter",
        "raw_field_name": eps_metric.get("raw_field_name"),
        "raw_unit_label": eps_metric.get("raw_unit_label"),
        "locator": eps_metric.get("locator"),
        "source": eps_metric.get("source"),
    }

    computed_block = None
    difference_block = None

    if share_count_dec is not None:
        if not isinstance(npp_metric, dict) or npp_metric.get("value") is None:
            if allow_missing_metrics:
                return {
                    "company_code": company_code,
                    "company_type": report.get("company_type"),
                    "period": period,
                    "period_start": start_iso,
                    "period_end": end_iso,
                    "basis": "consolidated_single_quarter",
                    "status": "unknown",
                    "reason_code": "missing_required_metric",
                    "detail": "net_profit_parent",
                    "reported_basic_eps": reported_block,
                    "computed_eps": None,
                    "difference": None,
                }
            raise RelayError("financial_missing_metric", f"{company_code}/{period}/net_profit_parent")
        npp_co = npp_metric.get("company_code")
        if npp_co is None or npp_co == "":
            raise RelayError("financial_invalid_company_code", "net_profit_parent:missing_company_code")
        if _validate_company_code(npp_co) != company_code:
            raise RelayError("financial_company_mismatch", f"net_profit_parent:{npp_co}")
        if npp_metric.get("period") != period or npp_metric.get("basis") != "consolidated_single_quarter":
            raise RelayError("financial_period_required", "net_profit_parent")
        if npp_metric.get("unit") != "TWD":
            raise RelayError("financial_unsupported_unit", str(npp_metric.get("unit")))

        npp_val = parse_exact_decimal(npp_metric["value"])
        computed_frac = Fraction(npp_val) / Fraction(share_count_dec)
        computed_4dp = quantize_half_away(computed_frac, 4)
        computed_2dp = quantize_half_away(computed_frac, 2)

        computed_block = {
            "value_4dp": format_decimal(computed_4dp),
            "value_2dp": format_decimal(computed_2dp),
            "exact_fraction": {
                "numerator": str(computed_frac.numerator),
                "denominator": str(computed_frac.denominator),
            },
            "unit": "TWD/share",
            "currency": "TWD",
            "period": period,
            "period_start": npp_metric.get("period_start", start_iso),
            "period_end": npp_metric.get("period_end", end_iso),
            "basis": "consolidated_single_quarter",
            "net_profit_parent": {
                "value": format_decimal(npp_val),
                "raw_display_value": npp_metric.get("raw_display_value"),
                "raw_sign": npp_metric.get("raw_sign", ""),
                "unit": npp_metric.get("unit", "TWD"),
                "raw_field_name": npp_metric.get("raw_field_name"),
                "raw_unit_label": npp_metric.get("raw_unit_label"),
                "locator": npp_metric.get("locator"),
                "source": npp_metric.get("source"),
            },
            "share_count": format_decimal(share_count_dec),
            "share_source": share_source_norm,
        }

        diff_frac = computed_frac - Fraction(reported_val)
        diff_4dp = quantize_half_away(diff_frac, 4)
        diff_2dp = quantize_half_away(diff_frac, 2)
        reported_2dp = quantize_half_away(Fraction(reported_val), 2)
        # 差異只照實列出數值差，不寫原因推論。
        difference_block = {
            "exact_fraction": {
                "numerator": str(diff_frac.numerator),
                "denominator": str(diff_frac.denominator),
            },
            "computed_minus_reported_4dp": format_decimal(diff_4dp),
            "computed_minus_reported_2dp": format_decimal(diff_2dp),
            "matches_at_2dp": computed_2dp == reported_2dp,
            "unit": "TWD/share",
            "period": period,
            "basis": "consolidated_single_quarter",
        }

    return {
        "company_code": company_code,
        "company_type": report.get("company_type"),
        "period": period,
        "period_start": start_iso,
        "period_end": end_iso,
        "basis": "consolidated_single_quarter",
        "status": "ok",
        "reported_basic_eps": reported_block,
        "computed_eps": computed_block,
        "difference": difference_block,
    }


def compute_published_eps(
    report_or_consolidated: dict,
    share_count=None,
    share_source=None,
    *,
    allow_missing_metrics: bool = False,
) -> dict:
    """分開輸出公告基本 EPS 與「歸屬母公司淨利 ÷ 股數」，附股數來源與數值差異（不寫原因）。"""
    if not isinstance(report_or_consolidated, dict):
        raise RelayError("financial_invalid_report")

    share_count_dec = None
    share_source_norm = None
    if share_count is not None:
        share_count_dec = parse_exact_decimal(share_count, "financial_invalid_share_count")
        if share_count_dec <= 0:
            raise RelayError("financial_invalid_share_count", "must_be_positive")
        share_source_norm = _validate_share_source(share_source)

    if "restated" in report_or_consolidated or "versions" in report_or_consolidated:
        outer_code = _validate_company_code(report_or_consolidated.get("company_code"))
        status = report_or_consolidated.get("status")
        if status == "restated" or report_or_consolidated.get("restated"):
            period = report_or_consolidated.get("period")
            if not isinstance(period, str) or not period.strip():
                raise RelayError("financial_period_required")
            _, _, start_iso, end_iso = parse_period(period)
            version_entries = []
            for ver in report_or_consolidated.get("versions") or []:
                if ver.get("status") in ("ok", "partial"):
                    ver_eps = _compute_single_version_eps(
                        ver,
                        share_count_dec,
                        share_source_norm,
                        allow_missing_metrics=allow_missing_metrics or ver.get("status") == "partial",
                    )
                    if ver_eps["company_code"] != outer_code:
                        raise RelayError("financial_company_mismatch", f"{ver_eps['company_code']}!={outer_code}")
                    version_entries.append(ver_eps)
                else:
                    ver_code = _validate_company_code(ver.get("company_code"))
                    if ver_code != outer_code:
                        raise RelayError("financial_company_mismatch", f"{ver_code}!={outer_code}")
                    version_entries.append(
                        {
                            "company_code": ver_code,
                            "period": ver.get("period"),
                            "basis": ver.get("basis"),
                            "status": ver.get("status"),
                            "source": ver.get("source"),
                        }
                    )
            return {
                "company_code": outer_code,
                "company_type": report_or_consolidated.get("company_type"),
                "period": period,
                "period_start": start_iso,
                "period_end": end_iso,
                "basis": "consolidated_single_quarter",
                "status": "restated",
                "restated": True,
                "selected": None,
                "versions": version_entries,
            }
        if status in ("ok", "partial") and isinstance(report_or_consolidated.get("selected"), dict):
            selected_eps = _compute_single_version_eps(
                report_or_consolidated["selected"],
                share_count_dec,
                share_source_norm,
                allow_missing_metrics=allow_missing_metrics or status == "partial",
            )
            if selected_eps["company_code"] != outer_code:
                raise RelayError("financial_company_mismatch", f"{selected_eps['company_code']}!={outer_code}")
            return selected_eps
        if status in ("file_not_found", "no_single_quarter_data", "report_conflict", "extraction_error"):
            period = report_or_consolidated.get("period")
            if not isinstance(period, str) or not period.strip():
                raise RelayError("financial_period_required")
            _, _, start_iso, end_iso = parse_period(period)
            return {
                "company_code": outer_code,
                "company_type": report_or_consolidated.get("company_type"),
                "period": period,
                "period_start": start_iso,
                "period_end": end_iso,
                "basis": "consolidated_single_quarter",
                "status": status,
                "reported_basic_eps": None,
                "computed_eps": None,
                "difference": None,
            }
        raise RelayError("financial_invalid_report")

    if report_or_consolidated.get("status") in ("file_not_found", "no_single_quarter_data", "extraction_error"):
        single_code = _validate_company_code(report_or_consolidated.get("company_code"))
        period = report_or_consolidated.get("period")
        if not isinstance(period, str) or not period.strip():
            raise RelayError("financial_period_required")
        _, _, start_iso, end_iso = parse_period(period)
        return {
            "company_code": single_code,
            "company_type": report_or_consolidated.get("company_type"),
            "period": period,
            "period_start": start_iso,
            "period_end": end_iso,
            "basis": "consolidated_single_quarter",
            "status": report_or_consolidated.get("status"),
            "reported_basic_eps": None,
            "computed_eps": None,
            "difference": None,
        }

    return _compute_single_version_eps(
        report_or_consolidated,
        share_count_dec,
        share_source_norm,
        allow_missing_metrics=allow_missing_metrics or report_or_consolidated.get("status") == "partial",
    )


def summarize_published_eps_quarters(eps_entries: list[dict], *, include_sum: bool = False) -> dict:
    """整理多季已公布季 EPS；每筆期間與公司代號必填且須同一家公司，絕不輸出沒有期間的四季合計。"""
    if not isinstance(eps_entries, list):
        raise RelayError("financial_invalid_report")
    seen_periods = set()
    normalized = []
    expected_code = None
    for entry in eps_entries:
        if not isinstance(entry, dict):
            raise RelayError("financial_invalid_report")
        code = _validate_company_code(entry.get("company_code"))
        if expected_code is None:
            expected_code = code
        elif code != expected_code:
            raise RelayError("financial_company_mismatch", f"expected={expected_code},actual={code}")

        period = entry.get("period")
        if not isinstance(period, str) or not period.strip():
            raise RelayError("financial_period_required")
        parse_period(period)
        if entry.get("basis") != "consolidated_single_quarter":
            raise RelayError("financial_basis_required", str(entry.get("basis")))
        if period in seen_periods:
            raise RelayError("financial_duplicate_period", period)
        seen_periods.add(period)
        normalized.append(entry)

    normalized.sort(key=lambda item: item["period"])
    periods = [item["period"] for item in normalized]

    out = {
        "company_code": expected_code,
        "periods": periods,
        "quarters": normalized,
    }
    if include_sum:
        if not normalized:
            raise RelayError("financial_period_required", "empty_quarters")
        if any(item.get("status") != "ok" or item.get("restated") for item in normalized):
            raise RelayError("financial_restated_cannot_sum")
        reported_sum = sum(
            (parse_exact_decimal(item["reported_basic_eps"]["value"]) for item in normalized),
            Decimal(0),
        )
        computed_sum = None
        if all(isinstance(item.get("computed_eps"), dict) for item in normalized):
            frac_sum = Fraction(0)
            for item in normalized:
                ef = item["computed_eps"]["exact_fraction"]
                frac_sum += Fraction(int(ef["numerator"]), int(ef["denominator"]))
            computed_sum = {
                "value_4dp": format_decimal(quantize_half_away(frac_sum, 4)),
                "value_2dp": format_decimal(quantize_half_away(frac_sum, 2)),
                "exact_fraction": {
                    "numerator": str(frac_sum.numerator),
                    "denominator": str(frac_sum.denominator),
                },
                "unit": "TWD/share",
            }
        out["sum"] = {
            "company_code": expected_code,
            "periods": periods,
            "period_count": len(periods),
            "basis": "consolidated_single_quarter",
            "reported_basic_eps_sum": format_decimal(reported_sum),
            "computed_eps_sum": computed_sum,
            "unit": "TWD/share",
        }
    return out


def _rs32_field_to_record(company_code: str, company_type: str, period: str, fields: list[dict]) -> dict | None:
    _, _, start_iso, end_iso = parse_period(period)
    by_metric = {f.get("metric"): f for f in fields if f.get("period") == period}
    if all(f.get("value") is None for f in by_metric.values()):
        attempts = [
            sa
            for f in by_metric.values()
            for sa in (f.get("sourceAttempts") or [])
        ]
        if any(a.get("readingStatus") == "file-not-found-response-not-proof-of-nonpublication" for a in attempts):
            return {
                "company_code": company_code,
                "company_type": company_type,
                "period": period,
                "period_start": start_iso,
                "period_end": end_iso,
                "basis": "consolidated_single_quarter",
                "status": "file_not_found",
            }
        return None

    metrics_out = {}
    mapping = {
        "operatingProfit": ("operating_profit", "營業利益"),
        "revenue": ("revenue", "營業收入"),
        "eps": ("basic_eps", "基本每股盈餘"),
        "netRevenue": ("net_revenue", "淨收益"),
        "netProfit": ("net_profit", "本期淨利"),
    }
    for old_key, (new_key, label_zh) in mapping.items():
        field = by_metric.get(old_key)
        if not field or field.get("value") is None:
            continue
        src0 = (field.get("sources") or [{}])[0]
        sf = src0.get("sourceFact") or {}
        metrics_out[new_key] = {
            "metric": new_key,
            "label_zh": label_zh,
            "company_code": company_code,
            "company_type": company_type,
            "period": period,
            "period_start": start_iso,
            "period_end": end_iso,
            "basis": "consolidated_single_quarter",
            "value": str(field["value"]),
            "unit": field.get("unit"),
            "currency": "TWD",
            "raw_field_name": (sf.get("attributes") or {}).get("name") or field.get("label") or new_key,
            "raw_display_value": sf.get("displayValue"),
            "locator": src0.get("locator"),
            "source": {
                "url": src0.get("url"),
                "raw_sha256": None,
                "wrapper_sha256": src0.get("wrapperSha256"),
                "rendered_html_sha256": src0.get("renderedHtmlSha256"),
                "captured_at": src0.get("capturedAt"),
            },
        }
    return {
        "company_code": company_code,
        "company_type": company_type,
        "period": period,
        "period_start": start_iso,
        "period_end": end_iso,
        "basis": "consolidated_single_quarter",
        "status": "ok",
        "metrics": metrics_out,
    }


def regress_rs32(
    rs32_inputs_path,
    rubric_path,
    sample_html_path=None,
    sample_receipt: dict | None = None,
) -> dict:
    """用 RS-32 已抽出的數字回歸 19 家「財」與金控狀態；如有 3231 Q3 樣本則重算並比對指紋差異。"""
    inputs_raw = Path(rs32_inputs_path).read_bytes()
    inputs_data = jsjson.loads(inputs_raw)
    rubric_bundle = load_rubric(rubric_path)

    companies = inputs_data.get("companies") or []
    factor_results = []
    other_originals_status = []

    for company in companies:
        code = company["code"]
        name = company.get("name", "")
        ctype = "financial_holding" if code in ("2883", "2882") else "general"
        fields = company.get("fields") or []
        periods_available = sorted({f.get("period") for f in fields if f.get("period")})
        period_records = {}
        for period in periods_available:
            rec = _rs32_field_to_record(code, ctype, period, fields)
            if rec is not None:
                period_records[period] = rec

        eval_res = evaluate_financial_factor(code, ctype, period_records, rubric_bundle)
        eval_res["company_name"] = name
        factor_results.append(eval_res)

        for period in periods_available:
            if sample_html_path and code == "3231" and period == "2026Q3":
                continue
            other_originals_status.append(
                {
                    "company_code": code,
                    "company_name": name,
                    "period": period,
                    "status": "not_recomputed",
                    "label_zh": "未重算",
                    "reason": "原件不在手上",
                }
            )

    expected_zero = {"6781", "6446", "3491"}
    expected_unknown = {"2883", "2882"}
    factor_mismatches = []

    actual_codes = {row["company_code"] for row in factor_results}
    missing_expected = sorted(set(_EXPECTED_RS32_CODES) - actual_codes)
    if missing_expected:
        factor_mismatches.append({"missing_companies": missing_expected})

    for row in factor_results:
        code = row["company_code"]
        if code in expected_unknown:
            if row["status"] != "unknown" or row["suggested_level"] is not None:
                factor_mismatches.append({"company_code": code, "expected": "unknown", "actual": row})
        elif code in expected_zero:
            if row["status"] != "suggested" or row["suggested_level"] != 0:
                factor_mismatches.append({"company_code": code, "expected": 0, "actual": row})
        else:
            if row["status"] != "suggested" or row["suggested_level"] != 1:
                factor_mismatches.append({"company_code": code, "expected": 1, "actual": row})

    sample_recomputation = None
    if sample_html_path is not None:
        if not isinstance(sample_receipt, dict):
            raise RelayError("financial_receipt_invalid", "sample_receipt_required")
        raw_bytes = read_html_bytes(sample_html_path)
        extracted = extract_report(raw_bytes, sample_receipt, "3231", "2026Q3", "general")
        c3231 = next(c for c in companies if c["code"] == "3231")
        rs32_q3 = {f["metric"]: f for f in c3231["fields"] if f.get("period") == "2026Q3"}
        rs32_src = (rs32_q3["operatingProfit"].get("sources") or [{}])[0]

        numeric_comparisons = [
            {
                "metric": "operating_profit",
                "rs32_value": str(rs32_q3["operatingProfit"]["value"]),
                "recomputed_value": extracted["metrics"]["operating_profit"]["value"],
                "matches": str(rs32_q3["operatingProfit"]["value"]) == extracted["metrics"]["operating_profit"]["value"],
            },
            {
                "metric": "revenue",
                "rs32_value": str(rs32_q3["revenue"]["value"]),
                "recomputed_value": extracted["metrics"]["revenue"]["value"],
                "matches": str(rs32_q3["revenue"]["value"]) == extracted["metrics"]["revenue"]["value"],
            },
            {
                "metric": "basic_eps",
                "rs32_value": str(rs32_q3["eps"]["value"]),
                "recomputed_value": extracted["metrics"]["basic_eps"]["value"],
                "matches": str(rs32_q3["eps"]["value"]) == extracted["metrics"]["basic_eps"]["value"],
            },
            {
                "metric": "operating_margin",
                "rs32_value": str(rs32_q3["operatingMargin"]["value"]),
                "recomputed_value": extracted["derived"]["operating_margin"]["value"],
                "rs32_exact_fraction": rs32_q3["operatingMargin"].get("exactFraction"),
                "recomputed_exact_fraction": extracted["derived"]["operating_margin"].get("exact_fraction"),
                "matches": (
                    str(rs32_q3["operatingMargin"]["value"]) == extracted["derived"]["operating_margin"]["value"]
                    and rs32_q3["operatingMargin"].get("exactFraction")
                    == extracted["derived"]["operating_margin"].get("exact_fraction")
                ),
            },
        ]

        sample_raw_sha = extracted["source"]["raw_sha256"]
        rs32_rendered_sha = rs32_src.get("renderedHtmlSha256")
        rs32_wrapper_sha = rs32_src.get("wrapperSha256")
        all_numbers_match = all(item["matches"] for item in numeric_comparisons)
        raw_matches = sample_raw_sha == rs32_rendered_sha
        detected_enc = extracted["encoding"]["detected_encoding"]
        fp_note = (
            f"樣本檔為 MOPS 原始 {detected_enc} 位元組，RS-32 收據為瀏覽器渲染後的 UTF-8 字串與 wrapper JSON，"
            + ("原件指紋相同，" if raw_matches else "原件指紋不同，")
            + ("單季數字完全一致" if all_numbers_match else "單季數字存在差異")
        )

        sample_recomputation = {
            "company_code": "3231",
            "period": "2026Q3",
            "status": "recomputed",
            "all_numbers_match": all_numbers_match,
            "numeric_comparisons": numeric_comparisons,
            "newly_extracted_metrics": {
                "net_profit_parent": extracted["metrics"]["net_profit_parent"]["value"],
            },
            "encoding": extracted["encoding"],
            "fingerprint_comparison": {
                "sample_raw_sha256": sample_raw_sha,
                "sample_decoded_utf8_sha256": extracted["source"]["decoded_utf8_sha256"],
                "sample_visible_text_sha256": extracted["source"]["visible_text_sha256"],
                "rs32_rendered_html_sha256": rs32_rendered_sha,
                "rs32_wrapper_sha256": rs32_wrapper_sha,
                "raw_matches_rs32_rendered": raw_matches,
                "note": fp_note,
            },
        }

    return {
        "schema": REGRESSION_SCHEMA,
        "rs32_inputs_sha256": sha256(inputs_raw),
        "rubric_version": rubric_bundle.get("version"),
        "rubric_sha256": rubric_bundle.get("rubric_sha256"),
        "factor_parity_ok": len(factor_mismatches) == 0,
        "factor_mismatches": factor_mismatches,
        "factor_results": factor_results,
        "sample_3231_q3": sample_recomputation,
        "other_originals": other_originals_status,
    }
