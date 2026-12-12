"""個人研究工具箱 `rk` 核心邏輯：整合抓檔、取字、收件、索引、一頁包、財報與原頁檢視。

只使用 Python 標準函式庫與既有 `relaylib` 模組；不呼叫 AI、不產出判斷、不寫入 Git 或 Obsidian。
所有資料存放於 `RK_HOME`（預設 `~/rk-data`），整包刪除後可由 `rk get` 重建。
"""

from __future__ import annotations

import calendar
from collections import Counter
import contextlib
from dataclasses import dataclass
import datetime as dt
from difflib import SequenceMatcher
import inspect
from itertools import zip_longest
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unicodedata

from . import citations, deck, fetch, financials, jsjson, pdftext, search
from .common import (
    TAIPEI,
    TW_CODE,
    RelayError,
    is_iso_date,
    safe_dir,
    sha256,
    taipei_now,
    well_formed,
    write_atomic,
)

SCHEMA_RUN = "rk-run/v1"
SCHEMA_COMPANIES = "rk-companies/v1"
SCHEMA_INDEX_META = "rk-index-meta/v1"
SCHEMA_CHECK_INPUT = "rk-check-input/v1"
SCHEMA_CHECK = "rk-check/v1"

EXIT_OK = 0
EXIT_ERROR = 2
EXIT_NEEDS_HUMAN = 3
EXIT_BLOCKED = fetch.EXIT_BLOCKED
EXIT_DAILY_CAP = fetch.EXIT_DAILY_CAP

DEFAULT_MONTHS = 6
DEFAULT_BUDGET_TOKENS = 2000
DEFAULT_PAGE_DPI = 200
DEFAULT_RENDER_TIMEOUT_SEC = 60.0

DEFAULT_PINS_PATH = Path(__file__).resolve().parents[1] / "pins" / "p4-map.json"
DEFAULT_RK_HOME_FALLBACK = "~/rk-data"

_SOURCE_TIERS = (
    ("company-names.json",),
    ("companies.json",),
    ("verified", "decks-md"),
    ("p4-map",),
)

# 法定公告期限（(月份, 日, 跨年偏移)）：嚴格避免截止日前偷看尚未公布的季報。
_QUARTER_FILING_DEADLINE = {
    1: (5, 15, 0),
    2: (8, 14, 0),
    3: (11, 14, 0),
    4: (3, 31, 1),
}
_SUSPECT_PAGE_MARKER_RE = re.compile(
    r"^[ \t]*(?:---|———|－－－)[ \t]*第.+?頁[ \t]*(?:---|———|－－－)[ \t]*\r?$",
    re.M,
)

# T2 v2 排序固定為「命中頁→相鄰頁→未命中頁」的版本；只有認得的版本才能推論截斷只截到未命中頁。
_KNOWN_V2_RANKING = "keyword-neighbor-none/v1"
_CJK_TOKEN_CHAR_RE = re.compile(
    r"[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]"
)
_FH_TAXONOMY_MARKER = "tifrs-bsci-fh:NetIncomeLoss"
_NAMED_PDF_RE = re.compile(r"^([0-9]{4,6}[A-Z]?)-(.+?)-([0-9]{8})\.pdf\Z")
_NAMED_MD_RE = re.compile(r"^([0-9]{4,6}[A-Z]?)-(.+?)-([0-9]{8})\.md\Z")

_SWIFT_RENDER_SOURCE = r"""import CoreGraphics
import Foundation
import ImageIO
import PDFKit
import UniformTypeIdentifiers

func fail(_ code: String, _ detail: String = "") -> Never {
    let msg = "{\"ok\":false,\"code\":\"\(code)\",\"detail\":\"\(detail)\"}"
    print(msg)
    exit(2)
}

let args = CommandLine.arguments
var inputPath: String?
var outputPath: String?
var pageNumber: Int = 0
var dpi: Int = 200

var i = 1
while i < args.count {
    switch args[i] {
    case "--input":
        guard i + 1 < args.count else { fail("pdf_bad_args", "missing_input") }
        inputPath = args[i + 1]
        i += 2
    case "--output":
        guard i + 1 < args.count else { fail("pdf_bad_args", "missing_output") }
        outputPath = args[i + 1]
        i += 2
    case "--page":
        guard i + 1 < args.count, let v = Int(args[i + 1]), v >= 1 else {
            fail("pdf_bad_args", "invalid_page")
        }
        pageNumber = v
        i += 2
    case "--dpi":
        guard i + 1 < args.count, let v = Int(args[i + 1]), v >= 72, v <= 600 else {
            fail("pdf_bad_args", "invalid_dpi")
        }
        dpi = v
        i += 2
    default:
        fail("pdf_bad_args", "unknown_arg")
    }
}

guard let pdfPath = inputPath, !pdfPath.isEmpty,
      let pngPath = outputPath, !pngPath.isEmpty,
      pageNumber >= 1 else {
    fail("pdf_bad_args", "missing_required")
}

let pdfUrl = URL(fileURLWithPath: pdfPath)
guard let data = try? Data(contentsOf: pdfUrl) else {
    fail("pdf_not_found", pdfUrl.lastPathComponent)
}
guard let doc = PDFDocument(data: data) else {
    fail("pdf_corrupt", "pdfdocument_init_failed")
}
if doc.isLocked {
    fail("pdf_encrypted", "pdfdocument_locked")
}
if pageNumber > doc.pageCount {
    fail("page_out_of_range", "\(pageNumber)>\(doc.pageCount)")
}
guard let page = doc.page(at: pageNumber - 1),
      let cgPage = page.pageRef else {
    fail("pdf_corrupt", "missing_page")
}
let cropBox = cgPage.getBoxRect(.cropBox)
let rotation = ((Int(cgPage.rotationAngle) % 360) + 360) % 360
let swapped = (rotation == 90 || rotation == 270)
let displayW = Double(swapped ? cropBox.height : cropBox.width)
let displayH = Double(swapped ? cropBox.width : cropBox.height)
if !displayW.isFinite || !displayH.isFinite || displayW <= 0 || displayH <= 0 {
    fail("pdf_corrupt", "invalid_page_bounds")
}

let scale = Double(dpi) / 72.0
let pxW = max(1, Int((displayW * scale).rounded()))
let pxH = max(1, Int((displayH * scale).rounded()))
guard let srgb = CGColorSpace(name: CGColorSpace.sRGB),
      let ctx = CGContext(
          data: nil,
          width: pxW,
          height: pxH,
          bitsPerComponent: 8,
          bytesPerRow: pxW * 4,
          space: srgb,
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
      ) else {
    fail("pdf_corrupt", "cgcontext_failed")
}

ctx.setFillColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0)
ctx.fill(CGRect(x: 0, y: 0, width: pxW, height: pxH))
ctx.saveGState()
ctx.scaleBy(x: CGFloat(pxW) / CGFloat(displayW), y: CGFloat(pxH) / CGFloat(displayH))
let ptRect = CGRect(x: 0, y: 0, width: displayW, height: displayH)
let transform = cgPage.getDrawingTransform(.cropBox, rect: ptRect, rotate: 0, preserveAspectRatio: true)
ctx.concatenate(transform)
ctx.drawPDFPage(cgPage)
for annot in page.annotations {
    annot.draw(with: .cropBox, in: ctx)
}
ctx.restoreGState()

guard let cgImage = ctx.makeImage() else {
    fail("pdf_corrupt", "cgimage_failed")
}
let outUrl = URL(fileURLWithPath: pngPath)
guard let dest = CGImageDestinationCreateWithURL(outUrl as CFURL, UTType.png.identifier as CFString, 1, nil) else {
    fail("png_write_failed", "dest_init")
}
CGImageDestinationAddImage(dest, cgImage, nil)
if !CGImageDestinationFinalize(dest) {
    fail("png_write_failed", "finalize")
}
print("{\"ok\":true,\"width\":\(pxW),\"height\":\(pxH)}")
"""


class RkError(RelayError):
    """帶候選清單或結構化說明的 `rk` 錯誤（仍屬 `RelayError`）。"""

    def __init__(self, code: str, detail: str = "", *, candidates: list[dict] | None = None):
        super().__init__(code, detail)
        self.candidates = candidates or []


def resolve_rk_home(home: str | Path | None = None) -> Path:
    """解析 `RK_HOME` 目錄並拒絕 symlink，不建立尚未要求的目錄。"""
    if home is not None:
        raw = str(home)
    else:
        raw = os.environ.get("RK_HOME") or DEFAULT_RK_HOME_FALLBACK
    expanded = os.path.expanduser(raw)
    if not expanded.strip():
        raise RkError("rk_home_invalid")
    path = Path(expanded)
    if path.is_symlink():
        raise RkError("state_symlink", path.name)
    return path


def ensure_rk_layout(home: Path) -> dict[str, Path]:
    """建立並檢查 `RK_HOME` 子目錄（全部可由 `rk get` 重建）。"""
    root = safe_dir(home)
    dirs = {
        "home": root,
        "fetch": safe_dir(root / "fetch"),
        "pdftext": safe_dir(root / "pdftext"),
        "pdftext_cache": safe_dir(root / "pdftext-cache"),
        "verified": safe_dir(root / "verified"),
        "verified_receipts": safe_dir(root / "verified-receipts"),
        "decks_md": safe_dir(root / "decks-md"),
        "index": safe_dir(root / "index"),
        "financials": safe_dir(root / "financials"),
        "pages": safe_dir(root / "pages"),
        "runs": safe_dir(root / "runs"),
    }
    return dirs


def _read_json_safe(path: Path, err_code: str) -> dict | list:
    if path.is_symlink():
        raise RkError("state_symlink", path.name)
    if not path.is_file():
        raise RkError(err_code, path.name)
    try:
        return jsjson.loads(path.read_bytes())
    except RelayError as err:
        raise RkError(err_code, f"{path.name}:{err.code}") from None


# ---------------------------------------------------------------------------
# 日期視窗與近期兩季計算
# ---------------------------------------------------------------------------

def subtract_months(day: dt.date, months: int) -> dt.date:
    """精確減去曆法月數，月底日期超過目標月天數時取目標月底。"""
    if type(months) is not int or months < 1 or months > 120:
        raise RkError("invalid_months", str(months))
    total_months = day.year * 12 + (day.month - 1) - months
    target_year = total_months // 12
    target_month = (total_months % 12) + 1
    max_day = calendar.monthrange(target_year, target_month)[1]
    return dt.date(target_year, target_month, min(day.day, max_day))


def compute_window(today: dt.date, months: int) -> tuple[str, str, list[int]]:
    """回傳 `(起始日期, 截止日期, 應查詢的西元年清單)`。"""
    start_day = subtract_months(today, months)
    years = list(range(start_day.year, today.year + 1))
    return start_day.isoformat(), today.isoformat(), years


def quarter_available_on(period: str) -> str:
    """回傳該季合併財報依台股法定公告期限最早可取得的日期（YYYY-MM-DD）。"""
    year, quarter, _, _ = financials.parse_period(period)
    month, day, year_offset = _QUARTER_FILING_DEADLINE[quarter]
    return dt.date(year + year_offset, month, day).isoformat()


def recent_two_quarters(today: dt.date) -> list[str]:
    """依台股法定財報公告期限回推最近兩季已公告之合併財報期別。"""
    today_iso = today.isoformat()
    candidates: list[tuple[str, str]] = []
    for y in (today.year - 1, today.year):
        for q in (1, 2, 3, 4):
            period = f"{y}Q{q}"
            avail = quarter_available_on(period)
            if avail <= today_iso:
                candidates.append((avail, period))
    candidates.sort(key=lambda item: (item[0], item[1]))
    return [period for _, period in candidates[-2:]]


# ---------------------------------------------------------------------------
# 公司名稱 <-> 代號對照表（只收明確對照；不到或重複就停，不猜）
# ---------------------------------------------------------------------------

def _source_rank(source: str) -> int:
    for rank, tier_sources in enumerate(_SOURCE_TIERS):
        if source in tier_sources:
            return rank
    return len(_SOURCE_TIERS)


def _upsert_company_entry(
    entries: dict[str, dict],
    code: str,
    *,
    name: str | None = None,
    aliases: list[str] | None = None,
    company_type: str | None = None,
    source: str,
    overwrite_name: bool = False,
) -> None:
    if not TW_CODE.match(code):
        raise RkError("company_map_invalid", f"bad_code:{code}")
    slot = entries.setdefault(
        code,
        {
            "stock_code": code,
            "name": None,
            "name_rank": None,
            "aliases": [],
            "source_aliases": {},
            "company_type": None,
            "sources": [],
        },
    )
    src_bucket = slot.setdefault("source_aliases", {}).setdefault(source, [])
    rank = _source_rank(source)
    cur_rank = slot.get("name_rank")
    # 顯示名稱照來源層級挑（與名稱比對同一套優先序），不受載入先後影響
    takes_name = cur_rank is None or rank < cur_rank or (rank == cur_rank and overwrite_name)
    if name is not None:
        cleaned = name.strip()
        if cleaned:
            if slot["name"] is None or takes_name:
                slot["name"] = cleaned
                slot["name_rank"] = rank
            if cleaned not in slot["aliases"]:
                slot["aliases"].append(cleaned)
            if cleaned not in src_bucket:
                src_bucket.append(cleaned)
    for alias in aliases or ():
        if isinstance(alias, str) and alias.strip():
            a = alias.strip()
            if a not in slot["aliases"]:
                slot["aliases"].append(a)
            if a not in src_bucket:
                src_bucket.append(a)
    if company_type is not None:
        if company_type not in financials.COMPANY_TYPES:
            raise RkError("company_map_invalid", f"bad_company_type:{company_type}")
        if slot["company_type"] is None or takes_name:
            slot["company_type"] = company_type
    if source not in slot["sources"]:
        slot["sources"].append(source)


def _load_pins_companies(entries: dict[str, dict], pins_path: Path | None) -> None:
    if pins_path is None or not pins_path.exists():
        return
    data = _read_json_safe(pins_path, "company_map_invalid")
    if not isinstance(data, dict) or not isinstance(data.get("directions"), list):
        return
    for direction in data["directions"]:
        if not isinstance(direction, dict):
            continue
        rep = direction.get("representative")
        if isinstance(rep, dict) and rep.get("code") and rep.get("name"):
            _upsert_company_entry(
                entries,
                str(rep["code"]).strip(),
                name=str(rep["name"]).strip(),
                source="p4-map",
            )
        for item in direction.get("pool") or ():
            if isinstance(item, dict) and item.get("code") and item.get("name"):
                _upsert_company_entry(
                    entries,
                    str(item["code"]).strip(),
                    name=str(item["name"]).strip(),
                    source="p4-map",
                )


def _load_user_company_names(entries: dict[str, dict], user_map_path: Path) -> None:
    if not user_map_path.exists():
        return
    data = _read_json_safe(user_map_path, "company_map_invalid")
    if not isinstance(data, dict):
        raise RkError("company_map_invalid", "expected_object")
    for raw_code, raw_val in data.items():
        code = str(raw_code).strip()
        if isinstance(raw_val, str):
            _upsert_company_entry(
                entries, code, name=raw_val, source="company-names.json", overwrite_name=True
            )
        elif isinstance(raw_val, list):
            if not raw_val or not all(isinstance(x, str) and x.strip() for x in raw_val):
                raise RkError("company_map_invalid", f"bad_aliases:{code}")
            _upsert_company_entry(
                entries,
                code,
                name=raw_val[0],
                aliases=raw_val,
                source="company-names.json",
                overwrite_name=True,
            )
        elif isinstance(raw_val, dict):
            name = raw_val.get("name")
            if name is not None and (not isinstance(name, str) or not name.strip()):
                raise RkError("company_map_invalid", f"bad_name:{code}")
            aliases = raw_val.get("aliases") or []
            if not isinstance(aliases, list) or not all(isinstance(x, str) and x.strip() for x in aliases):
                raise RkError("company_map_invalid", f"bad_aliases:{code}")
            ctype = raw_val.get("company_type")
            _upsert_company_entry(
                entries,
                code,
                name=name,
                aliases=aliases,
                company_type=ctype,
                source="company-names.json",
                overwrite_name=True,
            )
        else:
            raise RkError("company_map_invalid", f"bad_entry:{code}")


def _load_learned_companies(entries: dict[str, dict], learned_path: Path) -> None:
    if not learned_path.exists():
        return
    data = _read_json_safe(learned_path, "company_map_invalid")
    if not isinstance(data, dict) or not isinstance(data.get("companies"), dict):
        raise RkError("company_map_invalid", "learned_schema")
    for raw_code, info in data["companies"].items():
        code = str(raw_code).strip()
        if not isinstance(info, dict):
            raise RkError("company_map_invalid", f"learned_entry:{code}")
        _upsert_company_entry(
            entries,
            code,
            name=info.get("name"),
            aliases=info.get("aliases") or [],
            source="companies.json",
            overwrite_name=True,
        )


def learn_company_name(home: Path, stock_code: str, company_name: str, *, source: str = "deck_filename") -> None:
    """從已收簡報檔名或已驗原件學進 `RK_HOME/companies.json`（不改使用者對照檔）。"""
    code = str(stock_code).strip()
    name = str(company_name).strip()
    if not TW_CODE.match(code) or not name:
        return
    learned_path = home / "companies.json"
    if learned_path.exists():
        data = _read_json_safe(learned_path, "company_map_invalid")
        if not isinstance(data, dict) or not isinstance(data.get("companies"), dict):
            data = {"schema": SCHEMA_COMPANIES, "companies": {}}
    else:
        data = {"schema": SCHEMA_COMPANIES, "companies": {}}
    companies = data["companies"]
    slot = companies.setdefault(code, {"name": name, "aliases": [], "learned_from": []})
    if not slot.get("name"):
        slot["name"] = name
    aliases = slot.setdefault("aliases", [])
    if name not in aliases:
        aliases.append(name)
    learned_from = slot.setdefault("learned_from", [])
    if source not in learned_from:
        learned_from.append(source)
    data["schema"] = SCHEMA_COMPANIES
    data["updated_at"] = taipei_now().isoformat()
    write_atomic(learned_path, jsjson.pretty(data))


def learn_from_deck_filename(home: Path, filename: str) -> tuple[str, str] | None:
    """若檔名為 `<代號>-<公司名>-<YYYYMMDD>.(pdf|md)`，抽出並記錄公司名稱。"""
    for rx in (_NAMED_PDF_RE, _NAMED_MD_RE):
        m = rx.match(filename)
        if m:
            code, name, _ymd = m.groups()
            if TW_CODE.match(code) and name.strip():
                learn_company_name(home, code, name.strip(), source=f"filename:{filename}")
                return code, name.strip()
    return None


def _scan_learned_sources(home: Path, entries: dict[str, dict]) -> None:
    for subdir, pattern in (("verified", "*.json"), ("decks-md", "*.md")):
        folder = home / subdir
        if not folder.is_dir() or folder.is_symlink():
            continue
        for item in sorted(folder.iterdir(), key=lambda p: p.name):
            if item.is_symlink() or not item.is_file():
                continue
            if subdir == "verified" and item.suffix == ".json":
                try:
                    data = jsjson.loads(item.read_bytes())
                except RelayError:
                    continue
                if isinstance(data, dict) and data.get("stock_code") and data.get("company_name"):
                    _upsert_company_entry(
                        entries,
                        str(data["stock_code"]),
                        name=str(data["company_name"]),
                        source="verified",
                    )
            elif subdir == "decks-md" and item.suffix == ".md":
                m = _NAMED_MD_RE.match(item.name)
                if m:
                    code, name, _ymd = m.groups()
                    if TW_CODE.match(code):
                        _upsert_company_entry(entries, code, name=name, source="decks-md")


def load_company_registry(
    home: Path,
    *,
    pins_path: Path | None = DEFAULT_PINS_PATH,
) -> dict[str, dict]:
    """依優先序載入公司對照表：`company-names.json` > `companies.json` > 已收簡報 > `p4-map.json`。"""
    entries: dict[str, dict] = {}
    _load_pins_companies(entries, pins_path)
    _scan_learned_sources(home, entries)
    _load_learned_companies(entries, home / "companies.json")
    _load_user_company_names(entries, home / "company-names.json")
    return entries


def resolve_company(query: str, registry: dict[str, dict]) -> dict:
    """把使用者輸入的公司代號或名稱解成唯一一檔；找不到或對到兩家以上就停並附候選。"""
    if not isinstance(query, str) or not query.strip():
        raise RkError("company_query_invalid", "empty")
    q = query.strip()

    if TW_CODE.match(q):
        slot = registry.get(q)
        return {
            "stock_code": q,
            "company_name": slot["name"] if slot else None,
            "company_type": slot["company_type"] if slot else None,
            "matched_by": "code",
        }

    # 全數字但不符台灣股票代號格式（例如 2 碼或 7 碼以上），明確報錯而非當名稱模糊猜。
    if q.isdigit():
        raise RkError("invalid_co_id", q)

    norm_q = deck.normalize_company_name(q)
    if not norm_q:
        raise RkError("company_name_not_found", q)

    exact_matches: list[dict] = []
    partial_candidates: list[dict] = []

    for tier_sources in _SOURCE_TIERS:
        tier_hits: list[dict] = []
        for code in sorted(registry):
            slot = registry[code]
            sa = slot.get("source_aliases") or {}
            t_aliases = [a for src in tier_sources for a in (sa.get(src) or ()) if a]
            norm_aliases = [deck.normalize_company_name(a) for a in t_aliases if deck.normalize_company_name(a)]
            if norm_q in norm_aliases:
                tier_hits.append(
                    {
                        "stock_code": code,
                        "company_name": slot.get("name") or (t_aliases[0] if t_aliases else ""),
                        "company_type": slot.get("company_type"),
                    }
                )
        if tier_hits:
            exact_matches = tier_hits
            break

    if not exact_matches:
        for code in sorted(registry):
            slot = registry[code]
            if slot.get("source_aliases"):
                continue
            aliases = [a for a in ([slot.get("name")] + list(slot.get("aliases") or ())) if a]
            norm_aliases = [deck.normalize_company_name(a) for a in aliases if deck.normalize_company_name(a)]
            if norm_q in norm_aliases:
                exact_matches.append(
                    {
                        "stock_code": code,
                        "company_name": slot.get("name") or (aliases[0] if aliases else ""),
                        "company_type": slot.get("company_type"),
                    }
                )

    for code in sorted(registry):
        slot = registry[code]
        aliases = [a for a in ([slot.get("name")] + list(slot.get("aliases") or ())) if a]
        norm_aliases = [deck.normalize_company_name(a) for a in aliases if deck.normalize_company_name(a)]
        if norm_q not in norm_aliases and any((norm_q in na) or (na in norm_q) for na in norm_aliases):
            partial_candidates.append(
                {
                    "stock_code": code,
                    "company_name": slot.get("name") or (aliases[0] if aliases else ""),
                }
            )

    if len(exact_matches) == 1:
        hit = exact_matches[0]
        return {
            "stock_code": hit["stock_code"],
            "company_name": hit["company_name"],
            "company_type": hit["company_type"],
            "matched_by": "name",
        }
    if len(exact_matches) > 1:
        cand_list = [{"stock_code": m["stock_code"], "company_name": m["company_name"]} for m in exact_matches]
        raise RkError("company_name_ambiguous", q, candidates=cand_list)

    raise RkError("company_name_not_found", q, candidates=partial_candidates)


# ---------------------------------------------------------------------------
# MOPS 整年抓取子類別（不改 fetch.py，重用其傳輸、限流帳本、熔斷與驗證）
# ---------------------------------------------------------------------------

class ToolboxFetcher(fetch.Fetcher):
    """一次查整年法說列表（`month=` 空字串），並續抓視窗內 PDF 與最近兩季財報。"""

    def fetch_company_bundle(
        self,
        co_id: str,
        *,
        years: list[int],
        window_start: str,
        window_end: str,
        periods: list[str],
    ) -> dict:
        co_id = fetch.validate_co_id(co_id)
        parsed_periods = [(p, *fetch.parse_period(p)) for p in periods]

        self.store.check_ready()
        fetch.FetchLedger(self.ledger_dir, self._today_str()).snapshot()

        receipt, receipt_path = self._init_receipt("rk_get", job_id=None)
        halted_reason: str | None = None
        failures = 0
        discovered_pdfs: list[dict] = []
        seen_pdf_urls: set[str] = set()
        out_of_window_pdfs: list[dict] = []
        unfinished: list[dict] = []

        try:
            # 1. 一次查整年法說列表（不逐月查）
            for year in years:
                list_url = fetch.build_conference_list_url(co_id, year, month=None)
                if halted_reason:
                    receipt["needs_human"].append(
                        {
                            "co_id": co_id,
                            "year_month": f"{year:04d}",
                            "list_url": list_url,
                            "blob_sha256": None,
                            "receipt_id": receipt["run_id"],
                            "picked_pdfs": [],
                            "filename_like_count": 0,
                            "unpicked_filenames": [],
                            "tr_count": 0,
                            "table_count": 0,
                            "fetch_error_code": "not_attempted",
                        }
                    )
                    unfinished.append({"kind": "conference_list", "target": f"{year}", "reason": halted_reason})
                    continue

                res = self._fetch_one_url(list_url, receipt=receipt, receipt_path=receipt_path)
                if res["ok"] and res["parsed"] is not None and "review" in res["parsed"]:
                    review = dict(res["parsed"]["review"])
                    review["year_month"] = f"{year:04d}"
                    review["list_url"] = list_url
                    review["blob_sha256"] = res["row"].get("sha256")
                    review["receipt_id"] = receipt["run_id"]
                    receipt["needs_human"].append(review)
                    for f in res["parsed"].get("valid_files", []):
                        fdate = f.get("filename_date") or ""
                        if window_start <= fdate <= window_end:
                            if f["url"] not in seen_pdf_urls:
                                seen_pdf_urls.add(f["url"])
                                discovered_pdfs.append(f)
                        else:
                            out_of_window_pdfs.append(f)
                    self._flush_receipt(receipt, receipt_path)
                else:
                    err_code = res["row"]["result_code"]
                    receipt["needs_human"].append(
                        {
                            "co_id": co_id,
                            "year_month": f"{year:04d}",
                            "list_url": list_url,
                            "blob_sha256": None,
                            "receipt_id": receipt["run_id"],
                            "picked_pdfs": [],
                            "filename_like_count": 0,
                            "unpicked_filenames": [],
                            "tr_count": 0,
                            "table_count": 0,
                            "fetch_error_code": err_code,
                        }
                    )
                    self._flush_receipt(receipt, receipt_path)
                    if res["halted"]:
                        halted_reason = res["halt_reason"]
                        unfinished.append({"kind": "conference_list", "target": f"{year}", "reason": halted_reason})
                    else:
                        failures += 1

            # 2. 下載視窗內發現的簡報中文 PDF
            for idx, item in enumerate(discovered_pdfs):
                if halted_reason:
                    for rem in discovered_pdfs[idx:]:
                        unfinished.append({"kind": "deck_pdf", "target": rem["filename"], "reason": halted_reason})
                    break
                res = self._fetch_one_url(item["url"], receipt=receipt, receipt_path=receipt_path)
                if res["halted"]:
                    halted_reason = res["halt_reason"]
                    for rem in discovered_pdfs[idx:]:
                        unfinished.append({"kind": "deck_pdf", "target": rem["filename"], "reason": halted_reason})
                    break
                if not res["ok"]:
                    failures += 1

            # 3. 抓取最近兩季合併財報
            for idx, (p_str, west_y, season) in enumerate(parsed_periods):
                if halted_reason:
                    for rem_p, _, _ in parsed_periods[idx:]:
                        unfinished.append({"kind": "financial_report", "target": rem_p, "reason": halted_reason})
                    break
                fin_url = fetch.build_financial_report_url(co_id, west_y, season)
                res = self._fetch_one_url(fin_url, receipt=receipt, receipt_path=receipt_path)
                if res["halted"]:
                    halted_reason = res["halt_reason"]
                    for rem_p, _, _ in parsed_periods[idx:]:
                        unfinished.append({"kind": "financial_report", "target": rem_p, "reason": halted_reason})
                    break
                if not res["ok"]:
                    failures += 1

            lists_fetched_count = sum(
                1
                for nh in receipt["needs_human"]
                if not nh.get("fetch_error_code") and nh.get("blob_sha256") is not None
            )
            final_receipt = self._finalize_receipt(
                receipt,
                receipt_path,
                halted_reason=halted_reason,
                non_blocking_failures=failures,
                pending_human=bool(years),
                extra_summary={
                    "lists_fetched_count": lists_fetched_count,
                    "pdfs_discovered_count": len(discovered_pdfs),
                    "pdfs_out_of_window_count": len(out_of_window_pdfs),
                },
            )
            return {
                "receipt": final_receipt,
                "receipt_path": receipt_path,
                "discovered_pdfs": discovered_pdfs,
                "out_of_window_pdfs": out_of_window_pdfs,
                "unfinished": unfinished,
            }
        except BaseException as exc:  # noqa: BLE001 - 含 Ctrl-C（KeyboardInterrupt），收據不可停在 in_progress
            if receipt.get("status") == "in_progress":
                receipt["status"] = "interrupted" if isinstance(exc, KeyboardInterrupt) else "crashed"
                receipt["exit_code"] = fetch.EXIT_ERROR
                receipt["halted_reason"] = exc.code if isinstance(exc, RelayError) else type(exc).__name__
                receipt["finished_at"] = self._now_iso()
                with contextlib.suppress(OSError):
                    self._flush_receipt(receipt, receipt_path)
            raise


# ---------------------------------------------------------------------------
# 檢索索引建置與查詢（T2 verified-manifest 為主，保留前版 .md 相容路徑）
# ---------------------------------------------------------------------------


def _sanitize_tool_version(tool_version: str) -> str:
    cleaned = " ".join(str(tool_version or "unknown").replace(";", " ").replace("；", " ").split())
    for forbidden in ("來源網址", "SHA-256", "sha256", "頁數"):
        cleaned = cleaned.replace(forbidden, "")
    return cleaned.strip() or "relay-pdftext"


def _escape_suspect_page_markers(page_text: str) -> str:
    """僅用於舊格式 `.md` 索引替身：避免簡報正文內出現假分頁線造成 `deck.parse_deck_text` 拒收。"""
    out_lines = []
    for line in page_text.splitlines():
        if _SUSPECT_PAGE_MARKER_RE.match(line):
            out_lines.append("[內文] " + line)
        else:
            out_lines.append(line)
    return "\n".join(out_lines)


def _safe_md_filename(stock_code: str, company_name: str, doc_date: str) -> str:
    safe_name = company_name.strip().replace("/", "_").replace("\\", "_")
    if safe_name.endswith("*"):
        safe_name = safe_name[:-1].strip()
    if not safe_name:
        safe_name = stock_code
    return f"{stock_code}-{safe_name}-{doc_date.replace('-', '')}.md"


def format_verified_as_legacy_md(deck_obj: dict) -> str:
    """將已驗過原件轉成 `deck.parse_deck_text` 可讀的舊格式文字檔，檔頭保留原件 SHA 與網址。"""
    code = deck_obj["stock_code"]
    name = deck_obj["company_name"]
    date = deck_obj["doc_date"]
    url = deck_obj["source_url"]
    orig_sha = deck_obj["original_sha256"]
    verif = deck_obj.get("verification") or {}
    pdf_bytes = verif.get("pdf_bytes") or 0
    tool_ver = _sanitize_tool_version(verif.get("tool_version") or "relay-pdftext")
    captured_at = verif.get("captured_at") or ""

    lines = [
        f"# {code} {name} 法說會簡報文字（{date}）",
        "",
        f"- 來源網址：{url}",
        f"- 檔案大小：{pdf_bytes} bytes；SHA-256：{orig_sha}",
        f"- 頁數：{len(deck_obj['pages'])}；抽字工具：{tool_ver}",
    ]
    if captured_at:
        lines.append(f"- 下載時間：{captured_at}")
    lines.append("")
    lines.append("---")

    for page in sorted(deck_obj["pages"], key=lambda p: p["page_number"]):
        lines.append(f"--- 第 {page['page_number']} 頁 ---")
        body = _escape_suspect_page_markers(page["page_text"])
        if body:
            lines.append(body)
    return "\n".join(lines) + "\n"


def load_verified_decks(home: Path) -> list[dict]:
    """從 `RK_HOME/verified/` 讀取全部已驗過原件簡報。"""
    vdir = home / "verified"
    if not vdir.is_dir():
        return []
    out: list[dict] = []
    for path in sorted(vdir.iterdir(), key=lambda p: p.name):
        if path.is_symlink() or not path.is_file() or path.suffix != ".json":
            continue
        data = _read_json_safe(path, "verified_deck_corrupt")
        if not isinstance(data, dict) or data.get("schema") != deck.SCHEMA:
            raise RkError("verified_deck_corrupt", path.name)
        out.append(data)
    return out


def _supports_verified_index(search_mod) -> str | None:
    """回傳支援的已驗清單模式：`'verified_manifest'`（T2 正式版）、`'verified_list'` 或 `None`（舊 `.md` 替身）。"""
    try:
        sig = inspect.signature(search_mod.build_index)
        if "verified_manifest" in sig.parameters:
            return "verified_manifest"
        if "verified_decks" in sig.parameters:
            return "verified_list"
    except (TypeError, ValueError):
        pass
    if hasattr(search_mod, "build_index_from_verified"):
        return "verified_list"
    return None


def _verified_receipt_relpath(stock_code: str, doc_date: str, orig_sha: str) -> str:
    return f"verified-receipts/{stock_code}-{doc_date}-{orig_sha[:12]}.receipt.json"


def _clear_legacy_md_dir(decks_md_dir: Path) -> None:
    for existing in list(decks_md_dir.iterdir()):
        if existing.is_symlink() or existing.is_file():
            existing.unlink()


def rebuild_search_index(home: Path, *, search_mod=search) -> dict:
    """依 T2 是否已合併自動選擇直接給已驗清單（`verified_manifest`）或轉存舊格式 `.md` 建索引。"""
    dirs = ensure_rk_layout(home)
    verified = load_verified_decks(home)
    verified_sorted = sorted(
        verified,
        key=lambda d: (
            d.get("stock_code", ""),
            d.get("doc_date", ""),
            (d.get("verification") or {}).get("captured_at", ""),
            d.get("doc_id", ""),
        ),
    )

    warnings: list[dict] = []
    doc_id_map: dict[str, str] = {}
    verified_by_id = {d["doc_id"]: d for d in verified_sorted}
    verified_mode = _supports_verified_index(search_mod)

    if verified_mode == "verified_manifest":
        mode = "verified_manifest"
        _clear_legacy_md_dir(dirs["decks_md"])
        manifest_entries: list[dict] = []
        manifest_doc_ids: list[str] = []
        for d in verified_sorted:
            orig_sha = d["original_sha256"]
            fr_rel = _verified_receipt_relpath(d["stock_code"], d["doc_date"], orig_sha)
            if not (home / fr_rel).is_file():
                warnings.append(
                    {
                        "code": "verified_receipt_missing",
                        "doc_id": d["doc_id"],
                        "path": fr_rel,
                    }
                )
                continue
            manifest_entries.append(
                {
                    "pdf_path": f"fetch/blobs/{orig_sha}.pdf",
                    "pdftext_path": f"pdftext/{orig_sha}.pdftext.json",
                    "fetch_receipt_path": fr_rel,
                    "stock_code": d["stock_code"],
                    "company_name": d["company_name"],
                    "doc_date": d["doc_date"],
                }
            )
            manifest_doc_ids.append(d["doc_id"])

        manifest_path = home / "verified-manifest.json"
        manifest_payload = {
            "schema": getattr(search_mod, "VERIFIED_MANIFEST_SCHEMA", "relay-verified-manifest/v1"),
            "entries": manifest_entries,
        }
        if manifest_path.is_symlink():
            raise RkError("state_symlink", manifest_path.name)
        # 建新索引失敗時要把舊清單換回去，否則舊 SQLite 會因清單指紋改變而整個不能查
        old_manifest = manifest_path.read_bytes() if manifest_path.is_file() else None
        write_atomic(manifest_path, jsjson.pretty(manifest_payload))
        try:
            built = search_mod.build_index(
                dirs["decks_md"],
                index_dir=dirs["index"],
                verified_manifest=manifest_path,
            )
        except BaseException:
            with contextlib.suppress(OSError, RelayError):
                if old_manifest is None:
                    manifest_path.unlink()
                else:
                    write_atomic(manifest_path, old_manifest)
            raise
        rejected_entries = (built.get("verified_intake") or {}).get("rejected") or ()
        rejected_indices = {rej.get("entry_index") for rej in rejected_entries if not rej.get("duplicate_of")}
        doc_id_map = {
            f"verified:{doc_id}": doc_id
            for idx, doc_id in enumerate(manifest_doc_ids)
            if idx not in rejected_indices
        }
        for rej in rejected_entries:
            warnings.append({"code": "verified_index_rejected", **rej})
    elif verified_mode == "verified_list":
        mode = "verified_list"
        if hasattr(search_mod, "build_index_from_verified"):
            built = search_mod.build_index_from_verified(verified_sorted, index_dir=dirs["index"])
        else:
            built = search_mod.build_index(verified_decks=verified_sorted, index_dir=dirs["index"])
        for d in verified_sorted:
            doc_id_map[d["doc_id"]] = d["doc_id"]
    else:
        mode = "legacy_md_mirror"
        # 同公司同日期多份簡報時，舊格式檔名只有一個位置，保留最新一份並明確列要人看。
        chosen_by_fn: dict[str, dict] = {}
        for d in verified_sorted:
            fn = _safe_md_filename(d["stock_code"], d["company_name"], d["doc_date"])
            if fn in chosen_by_fn:
                prev = chosen_by_fn[fn]
                warnings.append(
                    {
                        "code": "same_date_multiple_decks",
                        "stock_code": d["stock_code"],
                        "doc_date": d["doc_date"],
                        "kept_doc_id": d["doc_id"],
                        "omitted_from_legacy_index": prev["doc_id"],
                    }
                )
            chosen_by_fn[fn] = d

        _clear_legacy_md_dir(dirs["decks_md"])

        for fn, d in sorted(chosen_by_fn.items()):
            md_text = format_verified_as_legacy_md(d)
            md_bytes = md_text.encode("utf-8")
            md_sha = sha256(md_bytes)
            md_doc_id = f"{d['stock_code']}:{d['doc_date']}:{md_sha[:12]}"
            doc_id_map[md_doc_id] = d["doc_id"]
            write_atomic(dirs["decks_md"] / fn, md_bytes)

        built = search_mod.build_index(dirs["decks_md"], index_dir=dirs["index"])

    meta = {
        "schema": SCHEMA_INDEX_META,
        "mode": mode,
        "index_sha256": built["index"]["index_sha256"],
        "corpus_sha256": built["index"]["corpus_sha256"],
        "doc_count": built["index"]["doc_count"],
        "page_count": built["index"]["page_count"],
        "doc_id_map": doc_id_map,
        "verified_index": {
            doc_id: {
                "stock_code": d["stock_code"],
                "company_name": d["company_name"],
                "doc_date": d["doc_date"],
                "original_sha256": d["original_sha256"],
                "source_url": d["source_url"],
            }
            for doc_id, d in verified_by_id.items()
        },
        "warnings": warnings,
    }
    write_atomic(dirs["index"] / "rk-index-meta.json", jsjson.pretty(meta))
    return {"build": built, "meta": meta, "warnings": warnings}


# ---------------------------------------------------------------------------
# `rk get`
# ---------------------------------------------------------------------------

def _existing_verified_by_sha(verified_decks: list[dict]) -> dict[str, dict]:
    return {
        d["original_sha256"]: d
        for d in verified_decks
        if isinstance(d.get("original_sha256"), str)
    }


def _find_blob_path(home: Path, blob_rel: str) -> Path:
    path = (home / "fetch" / blob_rel).resolve()
    fetch_root = (home / "fetch").resolve()
    if not path.is_relative_to(fetch_root):
        raise RkError("state_symlink", "blob_escape")
    return path


def _detect_financial_company_type(raw_html: bytes, configured_type: str | None) -> str:
    if configured_type in financials.COMPANY_TYPES:
        return configured_type
    try:
        decoded = financials.decode_html_bytes(raw_html)["text"]
    except RelayError:
        return "general"
    if _FH_TAXONOMY_MARKER in decoded:
        return "financial_holding"
    return "general"


def run_get(
    companies: list[str],
    *,
    home: str | Path | None = None,
    months: int = DEFAULT_MONTHS,
    today: dt.date | None = None,
    fetcher_factory=None,
    pdftext_runner=None,
    search_mod=search,
    pins_path: Path | None = DEFAULT_PINS_PATH,
    ledger_dir: str | Path | None = None,
    daily_limit: int = fetch.DEFAULT_DAILY_LIMIT,
    min_interval: float = fetch.DEFAULT_MIN_INTERVAL,
    platform_name: str | None = None,
) -> dict:
    """執行 `rk get`：抓法說列表＋PDF＋近兩季財報、取字、收件、財報抽數、建索引。"""
    if not companies:
        raise RkError("companies_required")
    if type(months) is not int or months < 1 or months > 120:
        raise RkError("invalid_months", str(months))

    rk_home = resolve_rk_home(home)
    dirs = ensure_rk_layout(rk_home)
    registry = load_company_registry(rk_home, pins_path=pins_path)

    # 先全部解析公司名／代號，任何一家對不到或重複就停下來列候選（不出網）
    targets: list[dict] = []
    seen_codes: set[str] = set()
    for raw_q in companies:
        resolved = resolve_company(raw_q, registry)
        if resolved["stock_code"] not in seen_codes:
            seen_codes.add(resolved["stock_code"])
            targets.append(resolved)

    missing_names = [t["stock_code"] for t in targets if not t.get("company_name")]
    if missing_names:
        raise RkError(
            "company_name_not_found",
            f"代號 {', '.join(missing_names)} 尚無公司名稱",
        )

    eff_platform = sys.platform if platform_name is None else platform_name
    if pdftext_runner is None and eff_platform != "darwin":
        raise RkError("pdf_platform_unsupported", eff_platform)

    now_day = today or taipei_now().date()
    window_start, window_end, years = compute_window(now_day, months)
    periods = recent_two_quarters(now_day)

    if fetcher_factory is not None:
        fetcher = fetcher_factory(dirs["fetch"])
    else:
        fetcher_kwargs = {
            "daily_limit": daily_limit,
            "min_interval": min_interval,
        }
        if ledger_dir is not None:
            fetcher_kwargs["ledger_dir"] = ledger_dir
        fetcher = ToolboxFetcher(dirs["fetch"], **fetcher_kwargs)

    existing_verified = load_verified_decks(rk_home)
    verified_by_sha = _existing_verified_by_sha(existing_verified)

    company_results: list[dict] = []
    needs_human_items: list[dict] = []
    unfinished_items: list[dict] = []
    halted_reason: str | None = None
    halted_exit_code: int | None = None
    total_requests = 0
    total_pdfs_fetched = 0
    total_pdfs_ingested = 0
    total_financials_extracted = 0
    any_company_failed = False

    for target in targets:
        co_id = target["stock_code"]
        co_name = target["company_name"]
        co_type_cfg = target["company_type"]

        if halted_reason is not None:
            unfinished_items.append(
                {
                    "stock_code": co_id,
                    "company_name": co_name,
                    "stage": "not_attempted",
                    "reason": halted_reason,
                }
            )
            company_results.append(
                {
                    "stock_code": co_id,
                    "company_name": co_name,
                    "status": "not_attempted",
                    "reason": halted_reason,
                }
            )
            continue

        co_errors: list[dict] = []
        bundle = None
        try:
            bundle = fetcher.fetch_company_bundle(
                co_id,
                years=years,
                window_start=window_start,
                window_end=window_end,
                periods=periods,
            )
        except RelayError as err:
            any_company_failed = True
            co_errors.append({"stage": "fetch", "code": err.code, "detail": err.detail})
            needs_human_items.append(
                {
                    "kind": "company_error",
                    "stock_code": co_id,
                    "stage": "fetch",
                    "code": err.code,
                    "detail": err.detail,
                }
            )
            if err.code in ("url_index_corrupt", "fetch_ledger_corrupt", "state_symlink", "storage_error"):
                halted_reason = err.code
                halted_exit_code = EXIT_ERROR
                unfinished_items.append(
                    {"stock_code": co_id, "company_name": co_name, "stage": "fetch", "reason": err.code}
                )
            company_results.append(
                {
                    "stock_code": co_id,
                    "company_name": co_name,
                    "status": "failed",
                    "errors": co_errors,
                }
            )
            continue

        receipt = bundle["receipt"]
        receipt_path = bundle["receipt_path"]
        total_requests += int((receipt.get("summary") or {}).get("total_requests", 0))

        for nh in receipt.get("needs_human") or ():
            nh_item = dict(nh)
            nh_item["kind"] = "conference_list"
            nh_item["stock_code"] = co_id
            nh_item["company_name"] = co_name
            needs_human_items.append(nh_item)

        for unfin in bundle.get("unfinished") or ():
            unfinished_items.append({"stock_code": co_id, "company_name": co_name, **unfin})

        if receipt.get("exit_code") in (EXIT_BLOCKED, EXIT_DAILY_CAP):
            halted_reason = receipt.get("halted_reason") or (
                "blocked" if receipt["exit_code"] == EXIT_BLOCKED else "daily_cap_reached"
            )
            halted_exit_code = int(receipt["exit_code"])
        elif receipt.get("status") in ("halted_storage_error", "halted_error", "crashed"):
            halted_reason = receipt.get("halted_reason") or receipt["status"]
            halted_exit_code = EXIT_ERROR

        # 處理該公司已抓到的 PDF（取字 + 驗收）
        co_pdfs_ingested = 0
        for row in receipt.get("rows") or ():
            if row.get("kind") != "deck_pdf":
                continue
            if row.get("result_code") not in ("ok", "ok_content_changed"):
                any_company_failed = True
                err_item = {
                    "kind": "pdf_fetch_failed",
                    "stock_code": co_id,
                    "filename": row.get("filename"),
                    "code": row.get("result_code"),
                }
                co_errors.append(err_item)
                needs_human_items.append(err_item)
                continue

            total_pdfs_fetched += 1
            pdf_sha = row["sha256"]
            pdf_path = _find_blob_path(rk_home, row["blob_path"])

            # 1) 取字（4b），非 macOS 且無注入 runner 時立刻清楚報錯，不可默默略過
            pt_path = dirs["pdftext"] / f"{pdf_sha}.pdftext.json"
            pt_doc = None
            if pt_path.exists():
                try:
                    cached = _read_json_safe(pt_path, "pdftext_cache_corrupt")
                    pdftext.validate_document(cached)
                    if (cached.get("source") or {}).get("sha256") == pdf_sha:
                        pt_doc = cached
                except RelayError:
                    pt_doc = None

            if pt_doc is None:
                if pdftext_runner is None and eff_platform != "darwin":
                    raise RkError("pdf_platform_unsupported", eff_platform)
                try:
                    pt_doc = pdftext.extract_pdf(
                        pdf_path,
                        cache_dir=dirs["pdftext_cache"],
                        runner=pdftext_runner,
                    )
                    pdftext.save_json_atomic(pt_path, pt_doc)
                except RelayError as err:
                    if err.code == "pdf_platform_unsupported":
                        raise RkError(err.code, err.detail) from None
                    any_company_failed = True
                    err_item = {
                        "kind": "pdftext_failed",
                        "stock_code": co_id,
                        "filename": row.get("filename"),
                        "code": err.code,
                        "detail": err.detail,
                    }
                    co_errors.append(err_item)
                    needs_human_items.append(err_item)
                    continue

            # 2) 收件（4d）：相同原件已收過且完整就不重複存。缺收據由索引列警告。
            existing_same = verified_by_sha.get(pdf_sha)
            if existing_same is not None:
                check = deck.verify_deck_original(existing_same, pdf_path)
                if check.get("ok") and check.get("original_intact"):
                    co_pdfs_ingested += 1
                    continue

            if not co_name:
                any_company_failed = True
                err_item = {
                    "kind": "company_name_missing",
                    "stock_code": co_id,
                    "filename": row.get("filename"),
                    "code": "company_name_missing",
                    "detail": "請在 company-names.json 補上公司名稱後重跑",
                }
                co_errors.append(err_item)
                needs_human_items.append(err_item)
                continue

            single_deck_receipt = {
                "schema": receipt["schema"],
                "run_id": receipt.get("run_id"),
                "rows": [row],
            }
            ingested = deck.ingest_verified(
                pdf_path,
                pt_path,
                single_deck_receipt,
                company_name=co_name,
                stock_code=co_id,
                doc_date=row.get("filename_date"),
                existing_decks=existing_verified,
            )
            if not ingested.get("ok"):
                any_company_failed = True
                err_item = {
                    "kind": "deck_ingest_failed",
                    "stock_code": co_id,
                    "filename": row.get("filename"),
                    "codes": ingested.get("codes"),
                }
                co_errors.append(err_item)
                needs_human_items.append(err_item)
                continue

            deck_obj = ingested["deck"]
            out_name = f"{deck_obj['stock_code']}-{deck_obj['doc_date']}-{pdf_sha[:12]}.json"
            write_atomic(
                rk_home / _verified_receipt_relpath(deck_obj["stock_code"], deck_obj["doc_date"], pdf_sha),
                jsjson.pretty(single_deck_receipt),
            )
            write_atomic(dirs["verified"] / out_name, jsjson.pretty(deck_obj))
            existing_verified.append(deck_obj)
            verified_by_sha[pdf_sha] = deck_obj
            learn_company_name(rk_home, co_id, co_name, source="rk_get")
            co_pdfs_ingested += 1
            total_pdfs_ingested += 1

        # 處理該公司已抓到的財報（4c，逐一隔離避免一家壞掉拖累其他家）
        co_fin_extracted = 0
        for row in receipt.get("rows") or ():
            if row.get("kind") != "financial_report":
                continue
            period = None
            try:
                meta = fetch.validate_mops_url(row["url"])
                period = meta["period"]
                if row.get("result_code") not in ("ok", "ok_content_changed"):
                    any_company_failed = True
                    err_item = {
                        "kind": "financial_fetch_failed",
                        "stock_code": co_id,
                        "period": period,
                        "code": row.get("result_code"),
                    }
                    co_errors.append(err_item)
                    needs_human_items.append(err_item)
                    continue

                html_sha = row["sha256"]
                html_path = _find_blob_path(rk_home, row["blob_path"])
                raw_html = financials.read_html_bytes(html_path)
                eff_type = _detect_financial_company_type(raw_html, co_type_cfg)
                report = financials.extract_report(
                    raw_html,
                    receipt,
                    co_id,
                    period,
                    eff_type,
                    allow_partial=True,
                )
            except RelayError as err:
                any_company_failed = True
                err_item = {
                    "kind": "financial_extract_failed",
                    "stock_code": co_id,
                    "period": period,
                    "code": err.code,
                    "detail": err.detail,
                }
                co_errors.append(err_item)
                needs_human_items.append(err_item)
                continue

            fin_dir = safe_dir(dirs["financials"] / co_id)
            fin_out = fin_dir / f"{period}-{html_sha[:12]}.json"
            write_atomic(fin_out, jsjson.pretty(report))
            co_fin_extracted += 1
            total_financials_extracted += 1
            if report.get("status") != "ok":
                needs_human_items.append(
                    {
                        "kind": "financial_needs_human",
                        "stock_code": co_id,
                        "period": period,
                        "status": report.get("status"),
                        "reason_code": report.get("reason_code"),
                    }
                )

        company_results.append(
            {
                "stock_code": co_id,
                "company_name": co_name,
                "status": "halted" if halted_reason else ("partial" if co_errors else "ok"),
                "receipt_path": str(receipt_path),
                "pdfs_discovered": len(bundle["discovered_pdfs"]),
                "pdfs_out_of_window": len(bundle["out_of_window_pdfs"]),
                "pdfs_ingested": co_pdfs_ingested,
                "financials_extracted": co_fin_extracted,
                "errors": co_errors,
            }
        )

    # 重建檢索索引（即使中途部分完成，仍重建目前已驗收簡報的索引；若建索引失敗仍保留摘要與要人看清單）
    index_error = False
    try:
        index_res = rebuild_search_index(rk_home, search_mod=search_mod)
        for warn in index_res["warnings"]:
            needs_human_items.append({"kind": "index_warning", **warn})
    except Exception as err:  # noqa: BLE001 - 磁碟滿（OSError）等任何建索引失敗都要保住本輪摘要與要人看清單
        index_error = True
        if isinstance(err, RelayError):
            err_code, err_detail = err.code, err.detail
        else:
            err_code = type(err).__name__
            err_detail = os.strerror(err.errno) if isinstance(err, OSError) and err.errno else ""
        needs_human_items.append({"kind": "index_rebuild_failed", "code": err_code, "detail": err_detail})
        index_res = {
            "meta": {"mode": "error", "index_sha256": None, "doc_count": 0, "page_count": 0},
            "warnings": [],
        }

    if halted_exit_code is not None:
        exit_code = halted_exit_code
    elif index_error:
        exit_code = EXIT_ERROR
    elif needs_human_items or any_company_failed or years:
        exit_code = EXIT_NEEDS_HUMAN
    else:
        exit_code = EXIT_OK

    summary = {
        "schema": SCHEMA_RUN,
        "ran_at": taipei_now().isoformat(),
        "rk_home": str(rk_home),
        "window_start": window_start,
        "window_end": window_end,
        "years_queried": years,
        "periods_queried": periods,
        "targets": [{"stock_code": t["stock_code"], "company_name": t["company_name"]} for t in targets],
        "exit_code": exit_code,
        "halted_reason": halted_reason,
        "total_requests": total_requests,
        "total_pdfs_fetched": total_pdfs_fetched,
        "total_pdfs_ingested": total_pdfs_ingested,
        "total_financials_extracted": total_financials_extracted,
        "index": {
            "mode": index_res["meta"]["mode"],
            "index_sha256": index_res["meta"]["index_sha256"],
            "doc_count": index_res["meta"]["doc_count"],
            "page_count": index_res["meta"]["page_count"],
        },
        "companies": company_results,
        "needs_human": needs_human_items,
        "unfinished": unfinished_items,
    }
    try:
        write_atomic(dirs["runs"] / "last_get.json", jsjson.pretty(summary))
    except (OSError, RelayError) as err:
        # 摘要存不進去時仍回傳給 CLI 印出要人看清單，結束碼改為資料錯誤
        err_code = err.code if isinstance(err, RelayError) else type(err).__name__
        summary["needs_human"].append({"kind": "run_summary_save_failed", "code": err_code})
        summary["exit_code"] = EXIT_ERROR if halted_exit_code is None else halted_exit_code
        summary["summary_saved"] = False
    return summary


# ---------------------------------------------------------------------------
# 數字核對與 token 估算
# ---------------------------------------------------------------------------

def _is_punctuation_or_symbol(ch: str) -> bool:
    return unicodedata.category(ch)[0] in "PS"


def _number_tokens(text: str) -> tuple[list[str], set[int]]:
    tokens = unicodedata.normalize("NFKC", text).split()
    numeric = {i for i, token in enumerate(tokens) if any(ch.isdigit() for ch in token)}
    marked_neighbors = {
        i for i, token in enumerate(tokens)
        if (i - 1 in numeric or i + 1 in numeric) and any(_is_punctuation_or_symbol(ch) for ch in token)
    }
    return tokens, numeric | marked_neighbors


def _numeric_token_counts(text: str) -> Counter[str]:
    tokens, checked = _number_tokens(text)
    return Counter(token for i, token in enumerate(tokens) if i in checked)


def _pair_mismatches(ocr_counter: Counter, tl_counter: Counter) -> list[dict]:
    ocr_extra = list((ocr_counter - tl_counter).elements())
    tl_extra = list((tl_counter - ocr_counter).elements())
    if not ocr_extra and not tl_extra:
        return []

    def skeleton(val: str) -> str:
        return "".join(ch for ch in val if ch.isdigit())

    used_tl: set[int] = set()
    pairs: list[dict] = []

    # 依數字骨架相似度先配對（例如 63056 vs 63066、4.476 vs 4476）
    for o_val in ocr_extra:
        o_skel = skeleton(o_val)
        if not o_skel:
            pairs.append({"image_ocr": o_val, "text_layer": None})
            continue
        best_idx = None
        best_score = -1
        for idx, t_val in enumerate(tl_extra):
            if idx in used_tl:
                continue
            t_skel = skeleton(t_val)
            if o_skel == t_skel:
                score = 1000
            elif len(o_skel) == len(t_skel) and len(o_skel) >= 2:
                diff = sum(1 for a, b in zip(o_skel, t_skel) if a != b)
                score = 500 - diff * 100 if diff <= 2 else -1
            else:
                score = -1
            if score > best_score:
                best_score = score
                best_idx = idx
        if best_idx is not None and best_score > 0:
            used_tl.add(best_idx)
            pairs.append({"image_ocr": o_val, "text_layer": tl_extra[best_idx]})
        else:
            pairs.append({"image_ocr": o_val, "text_layer": None})

    for idx, t_val in enumerate(tl_extra):
        if idx not in used_tl:
            pairs.append({"image_ocr": None, "text_layer": t_val})
    return pairs


def compare_page_numbers(image_ocr_text: str, text_layer_text: str) -> dict:
    """比對兩層文字中的數字串，以及緊鄰數字串且含記號的整串字。"""
    if not isinstance(text_layer_text, str) or not text_layer_text.strip():
        return {
            "needs_human": True,
            "reason": "no_text_layer",
            "mismatches": [],
        }
    ocr_tokens = _numeric_token_counts(image_ocr_text or "")
    tl_tokens = _numeric_token_counts(text_layer_text)
    if ocr_tokens != tl_tokens:
        return {
            "needs_human": True,
            "reason": "number_mismatch",
            "mismatches": _pair_mismatches(ocr_tokens, tl_tokens),
        }
    return {
        "needs_human": False,
        "reason": "ok",
        "mismatches": [],
    }


def estimate_tokens(text: str) -> int:
    """不連網、不叫 AI 的文字 token 粗估：中文約 1.5 token/字，其餘約 0.25 token/字。"""
    if not text:
        return 0
    cjk = len(_CJK_TOKEN_CHAR_RE.findall(text))
    other = len(text) - cjk
    return math.ceil(cjk * 1.5 + other * 0.25)


# ---------------------------------------------------------------------------
# 財報讀取與格式化（`rk num` 與 `rk ask` 共用）
# ---------------------------------------------------------------------------

def load_company_financials(home: Path, co_id: str, *, cutoff: str | None = None) -> dict:
    """載入該公司已抽取財報並以 `financials.consolidate_reports` 整合（偵測 restated）。"""
    fin_dir = home / "financials" / co_id
    if not fin_dir.is_dir():
        return {}
    reports: list[dict] = []
    for path in sorted(fin_dir.iterdir(), key=lambda p: p.name):
        if path.is_symlink() or not path.is_file() or path.suffix != ".json":
            continue
        rep = _read_json_safe(path, "financial_record_corrupt")
        if not isinstance(rep, dict) or rep.get("company_code") != co_id:
            continue
        if cutoff is not None:
            period_str = rep.get("period")
            try:
                avail_on = quarter_available_on(period_str) if period_str else None
            except RelayError:
                avail_on = None
            if not avail_on or avail_on > cutoff:
                continue
        reports.append(rep)
    if not reports:
        return {}
    return financials.consolidate_reports(reports)


def _format_decimal_commas(value_str: str) -> str:
    sign = ""
    s = value_str
    if s.startswith("-"):
        sign = "-"
        s = s[1:]
    if "." in s:
        whole, frac = s.split(".", 1)
        return f"{sign}{int(whole):,}.{frac}"
    return f"{sign}{int(s):,}"


def _format_metric_cell(metric: dict | None) -> str:
    if not isinstance(metric, dict) or metric.get("value") is None:
        return "（缺）"
    val_fmt = _format_decimal_commas(str(metric["value"]))
    unit = metric.get("unit") or ""
    unit_zh = {"TWD": "元", "TWD/share": "元/股"}.get(unit, unit)
    raw_disp = metric.get("raw_display_value")
    raw_unit = metric.get("raw_unit_label") or ""
    raw_note = f"原表 {raw_disp} {raw_unit}；" if raw_disp and raw_unit and raw_unit != unit_zh else ""
    raw_name = metric.get("raw_field_name") or ""
    src = metric.get("source") or {}
    sha12 = (src.get("raw_sha256") or "")[:12]
    url = src.get("url") or ""
    return f"{val_fmt} {unit_zh}（{raw_note}{raw_name}；SHA:{sha12}；{url}）"


def _render_financial_lines(consolidated: dict, *, max_periods: int | None = None) -> tuple[list[str], bool]:
    """回傳 `(文字行列表, 是否有人需確認)`。"""
    if not consolidated:
        return ["（尚無該截止日前之已抓取財報資料）"], False

    keys = sorted(consolidated.keys(), key=lambda k: k[1], reverse=True)
    if max_periods is not None:
        keys = keys[:max_periods]
    keys = list(reversed(keys))

    lines: list[str] = []
    needs_human = False

    for code, period in keys:
        slot = consolidated[(code, period)]
        status = slot.get("status")
        ctype = slot.get("company_type") or "general"
        metric_order = (
            ("revenue", "營業收入"),
            ("operating_profit", "營業利益"),
            ("net_profit_parent", "歸屬母公司淨利"),
            ("basic_eps", "基本EPS"),
        ) if ctype == "general" else (
            ("net_revenue", "淨收益"),
            ("net_profit", "本期淨利"),
            ("net_profit_parent", "歸屬母公司淨利"),
            ("basic_eps", "基本EPS"),
        )

        if status == "restated" or slot.get("restated"):
            needs_human = True
            lines.append(f"### {period}｜狀態：重編衝突（要人看，不自動選版）")
            for idx, ver in enumerate(slot.get("versions") or (), 1):
                src = ver.get("source") or {}
                lines.append(
                    f"- 版本 {idx}（SHA:{(src.get('raw_sha256') or '')[:12]}｜抓取：{src.get('captured_at', '')}）："
                )
                metrics = ver.get("metrics") or {}
                for m_key, m_zh in metric_order:
                    lines.append(f"  - {m_zh}（{period}）：{_format_metric_cell(metrics.get(m_key))}")
        elif status == "report_conflict":
            needs_human = True
            lines.append(f"### {period}｜狀態：版本衝突（{slot.get('conflict_reason', '')}，要人看）")
            for idx, ver in enumerate(slot.get("versions") or (), 1):
                src = ver.get("source") or {}
                lines.append(
                    f"- 嘗試 {idx}（status={ver.get('status')}｜SHA:{(src.get('raw_sha256') or '')[:12]}）："
                )
                metrics = ver.get("metrics") or {}
                for m_key, m_zh in metric_order:
                    if m_key in metrics:
                        lines.append(f"  - {m_zh}（{period}）：{_format_metric_cell(metrics.get(m_key))}")
        elif status in ("no_single_quarter_data", "file_not_found"):
            needs_human = True
            ver = (slot.get("versions") or [{}])[0]
            src = ver.get("source") or {}
            lines.append(
                f"### {period}｜狀態：{ver.get('status_zh') or status}（{ver.get('note', '')}；SHA:{(src.get('raw_sha256') or '')[:12]}；{src.get('url', '')}）"
            )
        else:
            if status != "ok":
                needs_human = True
            rep = slot.get("selected") or {}
            metrics = rep.get("metrics") or {}
            status_note = "（部分欄位缺漏，要人看）" if status != "ok" else ""
            lines.append(f"### {period}{status_note}")
            for m_key, m_zh in metric_order:
                lines.append(f"- {m_zh}（{period}）：{_format_metric_cell(metrics.get(m_key))}")

    return lines, needs_human


# ---------------------------------------------------------------------------
# `rk num`
# ---------------------------------------------------------------------------

def run_num(
    company: str,
    *,
    home: str | Path | None = None,
    pins_path: Path | None = DEFAULT_PINS_PATH,
) -> dict:
    rk_home = resolve_rk_home(home)
    registry = load_company_registry(rk_home, pins_path=pins_path)
    target = resolve_company(company, registry)
    co_id = target["stock_code"]
    co_name = target["company_name"] or ""

    consolidated = load_company_financials(rk_home, co_id)
    if not consolidated:
        raise RkError("no_financial_data", f"{co_id} {co_name}".strip())

    fin_lines, needs_human = _render_financial_lines(consolidated)
    header = f"# {co_id} {co_name}".strip() + "｜合併財報單季數字"
    rendered = "\n".join([header, ""] + fin_lines) + "\n"
    return {
        "stock_code": co_id,
        "company_name": co_name,
        "needs_human": needs_human,
        "exit_code": EXIT_NEEDS_HUMAN if needs_human else EXIT_OK,
        "period_count": len(consolidated),
        "text": rendered,
    }


# ---------------------------------------------------------------------------
# `rk ask`
# ---------------------------------------------------------------------------

def _truncate_text_to_token_budget(text: str, max_tokens: int) -> str:
    if max_tokens <= 0 or not text:
        return ""
    if estimate_tokens(text) <= max_tokens:
        return text
    lo, hi = 0, len(text)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if estimate_tokens(text[:mid]) <= max_tokens:
            lo = mid
        else:
            hi = mid - 1
    return text[:lo].rstrip()


def _load_pdftext_for_sha(home: Path, pdf_sha: str) -> dict | None:
    pt_path = home / "pdftext" / f"{pdf_sha}.pdftext.json"
    if not pt_path.is_file() or pt_path.is_symlink():
        return None
    try:
        doc = jsjson.loads(pt_path.read_bytes())
        pdftext.validate_document(doc)
        return doc
    except RelayError:
        return None


# ---------------------------------------------------------------------------
# `rk check`
# ---------------------------------------------------------------------------

_CHECK_NOTE_SOURCE = re.compile(r"\s*〔([0-9]{4,6}[A-Z]?)(?:\s*第\s*([0-9]+)\s*頁)?〕\s*\Z")
_CHECK_REASONS = {
    "verbatim": "引文與內建文字核對通過",
    "quote_not_found": "找不到引文",
    "quote_not_whole_sentence": "引文只符合原頁的一部分",
    "quote_cross_page": "引文跨頁",
    "quote_ambiguous": "找到多處相同引文",
    "page_unknown": "找不到指定頁碼",
    "original_missing": "原件缺失或無法驗證",
}


def _validate_check_items(items: list[dict]) -> None:
    required = {"id", "stock_code", "quote"}
    if not isinstance(items, list):
        raise RkError("check_input_invalid", "items 必須是陣列")
    for i, item in enumerate(items, 1):
        if (
            not isinstance(item, dict)
            or set(item) - (required | {"page"})
            or not all(
                isinstance(item.get(key), str) and item[key].strip() and well_formed(item[key])
                for key in required
            )
            or not TW_CODE.fullmatch(item["stock_code"])
        ):
            raise RkError("check_input_invalid", f"第 {i} 筆的 id、stock_code 或 quote 格式錯誤")
        if "page" in item:
            page = item["page"]
            if (
                not isinstance(page, dict)
                or set(page) != {"original_sha256", "page_number"}
                or not isinstance(page["original_sha256"], str)
                or not deck.HEX64.fullmatch(page["original_sha256"])
                or type(page["page_number"]) is not int
                or page["page_number"] < 1
            ):
                raise RkError("check_input_invalid", f"第 {i} 筆的 page 格式錯誤")


def _load_check_corpus(home: Path, stock_codes: set[str]) -> tuple[dict, dict, str]:
    blobs = home / "fetch" / "blobs"
    for folder in (home / "verified", home / "pdftext", blobs.parent, blobs):
        if folder.is_symlink():
            raise RkError("state_symlink", folder.name)

    companies: dict[str, list[dict]] = {}
    extracts = {}
    fingerprints = []
    for document in load_verified_decks(home):
        if document.get("intake_source") != "verified":
            continue
        code = document.get("stock_code")
        original_sha = document.get("original_sha256")
        if (
            not isinstance(code, str) or not TW_CODE.fullmatch(code)
            or not isinstance(original_sha, str) or not deck.HEX64.fullmatch(original_sha)
            or not is_iso_date(document.get("doc_date"))
            or not isinstance(document.get("pages"), list)
            or any(not isinstance(page, dict) for page in document["pages"])
        ):
            raise RkError("verified_deck_corrupt")
        companies.setdefault(code, []).append(document)

        extracted = _load_pdftext_for_sha(home, original_sha)
        if extracted and extracted["source"]["sha256"] != original_sha:
            extracted = None
        if code in stock_codes:
            extracts[original_sha] = extracted

        original = blobs / f"{original_sha}.pdf"
        fingerprints.append((
            jsjson.fingerprint(document),
            extracted["document_fingerprint"] if extracted else "",
            not original.is_symlink() and original.is_file(),
        ))

    return companies, extracts, jsjson.fingerprint(sorted(fingerprints))


def _compact_number_lines(text: str, before: str, after: str) -> list[tuple[str, list[tuple[int, int]]]]:
    text = unicodedata.normalize("NFKC", text)
    # 把外側相鄰的串納入記號判定，只比對引文範圍內的內容。
    _, checked = _number_tokens(f"{before}\n{text}\n{after}")
    lines = []
    token_index = int(bool(before))
    for line in text.split("\n"):
        parts = []
        checked_spans = []
        offset = 0
        for token in line.split():
            if token_index in checked:
                checked_spans.append((offset, offset + len(token)))
            else:
                token = "".join(ch for ch in token if not _is_punctuation_or_symbol(ch))
            parts.append(token)
            offset += len(token)
            token_index += 1
        lines.append(("".join(parts), checked_spans))
    return lines


def _native_contains_numeric_quote(quote: str, native_text: str) -> bool:
    quote = quote.strip()
    line_count = quote.count("\n") + 1
    layer_lines = unicodedata.normalize("NFKC", native_text).split("\n")
    # 預先找出每個行界後的第一串。空行沒有串，沿用下一個行界的結果。
    following_tokens = [""] * (len(layer_lines) + 1)
    for i in range(len(layer_lines) - 1, -1, -1):
        words = layer_lines[i].split(maxsplit=1)
        following_tokens[i] = words[0] if words else following_tokens[i + 1]

    before = ""
    for start in range(len(layer_lines) - line_count + 1):
        end = start + line_count
        after = following_tokens[end]
        candidate = "\n".join(layer_lines[start:end])
        if _compact_number_lines(candidate, before, after) == _compact_number_lines(quote, before, after):
            return True
        words = layer_lines[start].rsplit(maxsplit=1)
        if words:
            before = words[-1]
    return False


def _check_quote_numbers(quote: str, match: dict, extracted: dict | None) -> tuple[list[dict], str | None]:
    page_number = match["page_number"]
    cached_pages = extracted["pages"] if extracted else []
    native_text = None
    ocr_text = match["evidence_text"] if match["text_source"] == "image_ocr" else ""
    if page_number <= len(cached_pages):
        cached = cached_pages[page_number - 1]
        if cached["page_text_sha256"] == match["page_text_sha256"]:
            native_text = cached["text_layer"]["text"]
            ocr_text = cached["image_ocr"]["text"]

    required = _numeric_token_counts(quote)
    from_ocr = _numeric_token_counts(ocr_text)
    from_layer = _numeric_token_counts(native_text or "")
    numbers = [
        {"text": token, "in_image_ocr": count <= from_ocr[token], "in_text_layer": count <= from_layer[token]}
        for token, qty in required.items()
        for count in range(1, qty + 1)
    ]
    if native_text is None:
        return numbers, "找不到可核對的 PDF 內建文字取字紀錄"
    if not native_text.strip():
        return numbers, "整頁沒有 PDF 內建文字"
    missing = required - from_layer
    if missing:
        details = "、".join(f"「{token}」（少 {count} 次）" for token, count in missing.items())
        return numbers, f"PDF 內建文字找不到足夠次數的{details}"
    if required and not _native_contains_numeric_quote(quote, native_text):
        details = "、".join(f"「{token}」" for token in required)
        return numbers, f"PDF 內建文字找不到含{details}的原句"
    return numbers, None


def _check_item(item, documents, blobs, verified, extracts, note_page):
    result = {
        "id": item["id"], "ok": False, "code": "original_missing",
        "original_sha256": None, "url": None, "doc_date": None, "page_number": None,
        "page_text_sha256": None, "numbers": [], "needs_human": False,
    }
    locator = item.get("page")
    page_number = locator["page_number"] if locator else note_page
    if locator:
        documents = [d for d in documents if d["original_sha256"] == locator["original_sha256"]]
    elif note_page is not None:
        documents = [d for d in documents if any(p.get("page_number") == note_page for p in d["pages"])]
        if not documents:
            return dict(result, code="page_unknown", page_number=note_page), None
        latest = max(d["doc_date"] for d in documents)
        documents = [d for d in documents if d["doc_date"] == latest]
    if not documents:
        return result, None

    quote = item["quote"]
    matches = []
    failure_codes = set()
    pinned_source = {}
    for document in documents:
        original_sha = document["original_sha256"]
        key = id(document)
        if key not in verified:
            original = blobs / f"{original_sha}.pdf"
            verified[key] = deck.verify_deck_original(document, original)["ok"]
        if not verified[key]:
            return result, None

        source = {"original_sha256": original_sha, "url": document["source_url"], "doc_date": document["doc_date"]}
        pages = document["pages"]
        if page_number is not None:
            pages = [p for p in pages if p["page_number"] == page_number]
            if len(documents) == 1:
                pinned_source = dict(source, page_number=page_number)
                if pages:
                    pinned_source["page_text_sha256"] = pages[0]["page_text_sha256"]
            if not pages:
                return dict(result, code="page_unknown", **pinned_source), None
            citation_deck = dict(document, pages=pages)
        else:
            needle = citations.normalize(quote)[0]
            # 無單頁命中時仍請 citations 核一次，以保留跨頁結果。
            pages = [p for p in pages if needle in citations.normalize(p["page_text"])[0]] or pages[:1]
            citation_deck = document

        for page in pages:
            found = citations.find_in_deck(quote, citation_deck, page_number=page["page_number"])
            if not found["ok"]:
                if found["code"] in {"deck_metadata_missing", "deck_page_sha256_mismatch"}:
                    return result, None
                failure_codes.add(found["code"])
                continue
            if matches or (page_number is None and len(found["highlights"]) > 1):
                return dict(result, code="quote_ambiguous"), None
            matches.append((found, source))

    if not matches:
        code = "quote_not_found"
        if "quote_cross_page" in failure_codes:
            code = "quote_cross_page"
        elif "quote_not_whole_line" in failure_codes:
            code = "quote_not_whole_sentence"
        return dict(result, code=code, **pinned_source), None

    match, source = matches[0]
    numbers, number_issue = _check_quote_numbers(quote, match, extracts.get(source["original_sha256"]))
    ok = number_issue is None
    return dict(
        result, **source, ok=ok, code="verbatim" if ok else "number_mismatch", needs_human=not ok,
        page_number=match["page_number"], page_text_sha256=match["page_text_sha256"], numbers=numbers,
    ), number_issue


def _check_items(items, data_dir, note_pages):
    _validate_check_items(items)
    home = resolve_rk_home(data_dir)
    companies, extracts, fingerprint = _load_check_corpus(home, {item["stock_code"] for item in items})
    blobs = home / "fetch" / "blobs"
    verified = {}
    checked, number_issues = [], []
    for item in items:
        row, issue = _check_item(item, companies.get(item["stock_code"], []), blobs, verified, extracts, note_pages.get(item["id"]))
        checked.append(row)
        number_issues.append(issue)
    ok = sum(row["ok"] for row in checked)
    return {
        "schema": SCHEMA_CHECK,
        "data_dir_fingerprint": fingerprint,
        "items": checked,
        "summary": {"ok": ok, "failed": len(checked) - ok, "needs_human": sum(row["needs_human"] for row in checked)},
    }, number_issues


def check_items(items, data_dir=None):
    """唯讀核對 rk-check/v1，`items` 為 rk-check-input/v1 的陣列。"""
    report, _ = _check_items(items, data_dir, {})
    return report


def check_note(note: str, data_dir=None) -> tuple[dict, str]:
    items, note_pages, skipped = [], {}, []
    lines = []
    for line_no, line in enumerate(note.splitlines(), 1):
        if not line.startswith("> "):
            continue
        source = _CHECK_NOTE_SOURCE.search(line, 2)
        quote = line[2:source.start() if source else len(line)].strip()
        if not quote:
            lines.append((line_no, f"略過：引文是空的｜筆記第 {line_no} 行"))
            continue
        if source is None:
            skipped.append(line_no)
            continue
        items.append({"id": str(line_no), "stock_code": source[1], "quote": quote})
        if source[2]:
            note_pages[str(line_no)] = int(source[2])

    report, number_issues = _check_items(items, data_dir, note_pages)
    for item, row, number_issue in zip(items, report["items"], number_issues):
        status = "ok" if row["ok"] else "要人看" if row["needs_human"] else "不符"
        reason = number_issue or _CHECK_REASONS[row["code"]]
        date, page, sha, url = (row[k] for k in ("doc_date", "page_number", "original_sha256", "url"))
        where = f"{item['stock_code']}｜{date or '—'}｜第 {page if page is not None else '—'} 頁｜{sha[:12] if sha else '—'}｜{url or '—'}"
        lines.append((int(row["id"]), f"{status}｜筆記第 {row['id']} 行｜{reason}｜{where}"))

    rendered = []
    omitted = len(lines) + len(skipped)
    skip_heading = ["略過：沒標代號"] if skipped else []

    def append_rows(rows, reserved=()):
        nonlocal omitted
        for line in rows:
            notice = [f"還有 {omitted - 1} 筆沒列"] if omitted > 1 else []
            candidate = "\n".join([*rendered, line, *reserved, *notice]) + "\n"
            if estimate_tokens(candidate) > DEFAULT_BUDGET_TOKENS:
                break
            rendered.append(line)
            omitted -= 1

    append_rows((line for _, line in sorted(lines)), skip_heading)
    if skipped:
        rendered.extend(skip_heading)
        append_rows(f"- 筆記第 {line_no} 行" for line_no in skipped)
    if omitted:
        rendered.append(f"還有 {omitted} 筆沒列")
    if not rendered:
        rendered.append("沒有可核對的引用行")
    return report, "\n".join(rendered) + "\n"


def _build_page_footer_lines(
    co_id: str,
    page_num: int,
    doc_date: str,
    check_res: dict,
    orig_sha: str = "",
) -> list[str]:
    if not check_res.get("needs_human"):
        return []
    reason = check_res.get("reason")
    # 帶 --sha：同一天有兩份簡報時，這行指令仍能直接開對那一份
    cmd_hint = f"rk page {co_id} {page_num} --date {doc_date}" + (f" --sha {orig_sha[:12]}" if orig_sha else "")
    if reason == "no_text_layer":
        return [
            f"[要人看，用 `{cmd_hint}` 看原頁] 整頁沒有 PDF 內建文字，圖片辨識數字不可直接引用（HA 12/12 裁示）。"
        ]
    if reason == "no_pdftext":
        return [
            f"[要人看，用 `{cmd_hint}` 看原頁] 找不到取字紀錄供雙層數字核對，數字不可直接引用。"
        ]
    lines = [
        f"[要人看，用 `{cmd_hint}` 看原頁] 圖片辨識與 PDF 內建文字數字對不上，不可直接引用（HA 12/12 裁示）："
    ]
    for pair in check_res.get("mismatches") or ():
        ocr_s = pair["image_ocr"] if pair["image_ocr"] is not None else "（無）"
        tl_s = pair["text_layer"] if pair["text_layer"] is not None else "（無）"
        lines.append(f"- 圖片辨識：{ocr_s} ｜ PDF 內建文字：{tl_s}")
    return lines


def run_ask(
    company: str,
    field: str,
    *,
    home: str | Path | None = None,
    cutoff: str | None = None,
    budget: int = DEFAULT_BUDGET_TOKENS,
    search_mod=search,
    pins_path: Path | None = DEFAULT_PINS_PATH,
) -> dict:
    """組合一頁包：只出相關簡報頁全文、近兩季財報數字與每段出處，不產判斷。"""
    if field not in search.VALID_FIELDS:
        raise RkError("field_invalid", f"{field}（可用：{'／'.join(search.VALID_FIELDS)}）")
    if type(budget) is not int or budget < 1:
        raise RkError("budget_invalid", str(budget))

    eff_cutoff = cutoff if cutoff is not None else taipei_now().date().isoformat()
    if not is_iso_date(eff_cutoff):
        raise RkError("cutoff_invalid", str(eff_cutoff))

    rk_home = resolve_rk_home(home)
    registry = load_company_registry(rk_home, pins_path=pins_path)
    target = resolve_company(company, registry)
    co_id = target["stock_code"]
    co_name = target["company_name"] or ""

    meta_path = rk_home / "index" / "rk-index-meta.json"
    if not meta_path.is_file():
        raise RkError("no_data_for_company", f"{co_id} {co_name}（請先執行 rk get）".strip())
    index_meta = _read_json_safe(meta_path, "index_meta_invalid")
    if not isinstance(index_meta, dict) or index_meta.get("schema") != SCHEMA_INDEX_META:
        raise RkError("index_meta_invalid")

    verified_all = load_verified_decks(rk_home)
    verified_by_id = {d["doc_id"]: d for d in verified_all}
    visible_decks = [
        d for d in verified_all if d.get("stock_code") == co_id and d.get("doc_date", "") <= eff_cutoff
    ]
    consolidated = load_company_financials(rk_home, co_id, cutoff=eff_cutoff)

    # 已驗簡報 JSON 遺失但索引仍記得這家公司截止日前的簡報時，不可直接回「沒資料」：照樣檢索並警告遺失頁數。
    indexed_visible = [
        v
        for v in (index_meta.get("verified_index") or {}).values()
        if isinstance(v, dict) and v.get("stock_code") == co_id and str(v.get("doc_date") or "") <= eff_cutoff
    ]
    if not visible_decks and not consolidated and not indexed_visible:
        raise RkError(
            "no_data_for_company",
            f"截止日 {eff_cutoff} 前找不到 {co_id} {co_name}".strip(),
        )

    header_line = f"截止日：{eff_cutoff}｜公司：{co_id} {co_name}".strip() + f"｜格子：{field}｜預算：約 {budget} token"
    fin_lines, fin_needs_human = _render_financial_lines(consolidated, max_periods=2)
    fin_section = "\n".join(["## 最近兩季合併財報數字"] + fin_lines)

    mode = index_meta.get("mode", "legacy_md_mirror")
    corpus_arg = verified_all if mode == "verified_list" else (rk_home / "decks-md")
    eligible_only = mode in ("verified_manifest", "verified_list")
    search_kwargs: dict = {
        "stock_code": co_id,
        "field": field,
        "cutoff": eff_cutoff,
        "limit": search.MAX_LIMIT,
        "eligible_only": eligible_only,
    }
    try:
        if mode == "verified_manifest" and "schema" in inspect.signature(search_mod.search).parameters:
            search_kwargs["schema"] = "v2"
    except (TypeError, ValueError):
        pass

    search_res = search_mod.search(rk_home / "index", corpus_arg, **search_kwargs)
    raw_hits = search_res.get("results") or []
    # 保留 T2 的截斷訊號本身；只有在 T2 已知排序（命中頁→相鄰頁→未命中頁）下、且被截掉的只可能是未命中頁時，
    # 才判定「已知命中頁都列到了」。排序版本不認得或最後一筆不是未命中頁，一律當作可能漏掉命中頁。
    search_truncated = bool(search_res.get("truncated"))
    known_ranking = search_res.get("ranking_version") == _KNOWN_V2_RANKING
    search_truncated_hits = search_truncated and not (
        known_ranking and raw_hits and raw_hits[-1].get("match_type") == "none"
    )
    if mode == "verified_manifest" and search_kwargs.get("schema") == "v2":
        if search_res.get("status") != "ok":
            hits = []
        else:
            hits = [h for h in raw_hits if h.get("match_type") in ("keyword", "neighbor")]
    else:
        hits = raw_hits

    doc_id_map = index_meta.get("doc_id_map") or {}
    unindexed_decks = 0
    if mode == "verified_manifest":
        indexed_doc_ids = set(doc_id_map.values())
        # 舊索引的 doc_id_map 含送件時的全部簡報，拒收紀錄仍可用來辨認未索引的簡報。
        rejected_decks = {
            (warning.get("stock_code"), warning.get("doc_date"), warning.get("filename"))
            for warning in index_meta.get("warnings", ())
            if warning.get("code") == "verified_index_rejected" and not warning.get("duplicate_of")
        }
        unindexed_decks = sum(
            d["doc_id"] not in indexed_doc_ids
            or (d["stock_code"], d["doc_date"], f"{d['original_sha256']}.pdf") in rejected_decks
            for d in visible_decks
        )
    pdftext_cache: dict[str, dict | None] = {}
    verified_checked: set[str] = set()
    page_blocks: list[dict] = []
    missing_verified_pages = 0

    for hit in hits:
        v_doc_id = doc_id_map.get(hit["doc_id"], hit["doc_id"])
        v_deck = verified_by_id.get(v_doc_id)
        if v_deck is None:
            missing_verified_pages += 1
            continue
        if v_deck.get("doc_date", "") > eff_cutoff:
            continue

        orig_sha = v_deck["original_sha256"]
        pnum = int(hit["page_number"])
        if mode == "verified_manifest" and hasattr(search_mod, "read_page"):
            page_data = search_mod.read_page(
                rk_home / "index",
                rk_home / "decks-md",
                doc_id=hit["doc_id"],
                page_number=pnum,
                cutoff=eff_cutoff,
                eligible_only=True,
            )
            page_body = page_data["page_text"]
            tl_info = page_data.get("pdf_text_layer")
            if isinstance(tl_info, dict):
                tl_text = (tl_info.get("text") or "") if tl_info.get("available") else ""
                check_res = compare_page_numbers(page_body, tl_text)
            else:
                check_res = {"needs_human": True, "reason": "no_pdftext", "mismatches": []}
        else:
            if v_doc_id not in verified_checked:
                blob_pdf = rk_home / "fetch" / "blobs" / f"{orig_sha}.pdf"
                orig_check = deck.verify_deck_original(v_deck, blob_pdf)
                if not orig_check.get("ok") or not orig_check.get("original_intact"):
                    raise RkError("verified_original_tampered", f"{v_doc_id}:{','.join(orig_check.get('codes') or ())}")
                verified_checked.add(v_doc_id)

            v_page = next((p for p in v_deck["pages"] if p["page_number"] == pnum), None)
            if v_page is None:
                missing_verified_pages += 1
                continue
            page_body = v_page["page_text"]

            if orig_sha not in pdftext_cache:
                pdftext_cache[orig_sha] = _load_pdftext_for_sha(rk_home, orig_sha)
            pt_doc = pdftext_cache[orig_sha]
            if pt_doc is None:
                check_res = {"needs_human": True, "reason": "no_pdftext", "mismatches": []}
            else:
                pt_page = next((p for p in pt_doc["pages"] if p["page_number"] == pnum), None)
                if pt_page is None:
                    check_res = {"needs_human": True, "reason": "no_pdftext", "mismatches": []}
                else:
                    check_res = compare_page_numbers(
                        (pt_page.get("image_ocr") or {}).get("text", ""),
                        (pt_page.get("text_layer") or {}).get("text", ""),
                    )

        page_header = (
            f"## {co_id} {v_deck['company_name']}｜{v_deck['doc_date']}｜"
            f"第 {pnum} 頁｜原件 SHA：{orig_sha[:12]}｜{v_deck['source_url']}"
        )
        footer_lines = _build_page_footer_lines(co_id, pnum, v_deck["doc_date"], check_res, orig_sha)
        page_blocks.append(
            {
                "doc_id": v_doc_id,
                "doc_date": v_deck["doc_date"],
                "page_number": pnum,
                "original_sha256": orig_sha,
                "source_url": v_deck["source_url"],
                "header": page_header,
                "body": page_body,
                "footer_lines": footer_lines,
                "needs_human": bool(check_res.get("needs_human")),
                "check_reason": check_res.get("reason"),
            }
        )

    extra_warnings: list[str] = []
    if search_truncated_hits:
        extra_warnings.append(
            f"（注意：檢索結果超過 {search_kwargs['limit']} 頁上限被截斷，可能有命中頁沒列出，請縮短截止日範圍或直接核對原件）"
        )
    elif search_truncated:
        extra_warnings.append(
            f"（注意：檢索結果超過 {search_kwargs['limit']} 頁上限被截斷；被截掉的都是沒命中關鍵字的頁，命中頁與相鄰頁都已排進來）"
        )
    if missing_verified_pages > 0:
        extra_warnings.append(f"（注意：索引中有 {missing_verified_pages} 頁找不到對應的已驗原件 JSON，請重跑 rk get 重建索引）")
    if unindexed_decks > 0:
        extra_warnings.append(f"（注意：有 {unindexed_decks} 份已驗簡報未納入索引，請查 `rk get` 的待確認項目）")
    incomplete_search = search_truncated_hits or missing_verified_pages > 0 or unindexed_decks > 0

    # 依預算組合一頁包：首行、財報段、每頁出處行與 rk page 提示、末尾警告與省略數量全部計入預算。
    def join_parts(parts: list[str]) -> str:
        return "\n\n".join(p for p in parts if p) + "\n"

    def _omitted_notice(count: int, nh_count: int) -> str:
        if nh_count > 0:
            return f"還有 {count} 頁沒列（其中 {nh_count} 頁數字待核或無內建文字，要人看），加 --budget 看更多"
        return f"還有 {count} 頁沒列，加 --budget 看更多"

    def format_block(blk: dict, body_text: str | None = None) -> str:
        parts = [blk["header"]]
        b = blk["body"] if body_text is None else body_text
        if b:
            parts.append(b)
        if blk["footer_lines"]:
            parts.extend(blk["footer_lines"])
        return "\n".join(parts)

    def compact_block(blk: dict, avail_tokens: int) -> str:
        """預算不夠放整頁時：先保頁首、rk page 提示與省略數量，再依剩餘預算列差異，最後才放內文。"""
        hint = blk["footer_lines"][:1]
        pairs = blk["footer_lines"][1:]
        trunc_mark = "...（已截斷）"

        def pairs_note(left: int) -> list[str]:
            return [f"（還有 {left} 組對不上的數字沒列，用 rk page 看原頁）"] if left else []

        def render(body: str, shown: list[str]) -> str:
            return "\n".join([blk["header"], body] + hint + shown + pairs_note(len(pairs) - len(shown)))

        shown: list[str] = []
        for line in pairs:
            if estimate_tokens(render(trunc_mark, shown + [line])) > avail_tokens:
                break
            shown.append(line)
        body_avail = max(0, avail_tokens - estimate_tokens(render(trunc_mark, shown)))
        clipped = _truncate_text_to_token_budget(blk["body"], body_avail)
        return render(f"{clipped}\n{trunc_mark}" if clipped else trunc_mark, shown)

    def fit_fin_section(avail_tokens: int) -> str:
        if estimate_tokens(fin_section) <= avail_tokens:
            return fin_section
        title = "## 最近兩季合併財報數字"
        kept: list[str] = []
        for idx, line in enumerate(fin_lines):
            note = f"（財報還有 {len(fin_lines) - idx - 1} 行沒列，用 `rk num {co_id}` 看全部）"
            if estimate_tokens("\n".join([title] + kept + [line, note])) > avail_tokens:
                break
            kept.append(line)
        note = f"（財報還有 {len(fin_lines) - len(kept)} 行沒列，用 `rk num {co_id}` 看全部）"
        return "\n".join([title] + kept + [note])

    if not page_blocks:
        if unindexed_decks > 0:
            no_hit_msg = "## 相關簡報頁\n（本次未找到可列出的簡報頁）"
        elif visible_decks:
            no_hit_msg = "## 相關簡報頁\n（無符合此格子的簡報頁）"
        else:
            no_hit_msg = "## 相關簡報頁\n（截止日前無已收簡報）"
        reserve = estimate_tokens(join_parts([header_line, no_hit_msg] + extra_warnings))
        fin_part = fit_fin_section(max(0, budget - reserve))
        full_text = join_parts([header_line, fin_part, no_hit_msg] + extra_warnings)
        nh_empty = fin_needs_human or incomplete_search
        return {
            "stock_code": co_id,
            "company_name": co_name,
            "field": field,
            "cutoff": eff_cutoff,
            "budget": budget,
            "estimated_tokens": estimate_tokens(full_text),
            "char_count": len(full_text),
            "pages_included": 0,
            "pages_omitted": 0,
            "truncated": fin_part != fin_section,
            "search_truncated": search_truncated,
            "search_truncated_hits": search_truncated_hits,
            "missing_verified_pages": missing_verified_pages,
            "unindexed_decks": unindexed_decks,
            "needs_human_pages": 0,
            "needs_human": nh_empty,
            "exit_code": EXIT_NEEDS_HUMAN if nh_empty else EXIT_OK,
            "text": full_text,
        }

    # 財報段的上限：先替第一頁的最小骨架（頁首＋提示＋省略說明）與末尾警告留位置
    first_blk = page_blocks[0]
    first_skeleton = compact_block(first_blk, 0)
    worst_notice = _omitted_notice(len(page_blocks), sum(1 for b in page_blocks if b["needs_human"]))
    reserve = estimate_tokens(join_parts([header_line, first_skeleton] + extra_warnings + [worst_notice]))
    fin_part = fit_fin_section(max(0, budget - reserve))
    fin_clipped = fin_part != fin_section
    preamble_parts = [header_line, fin_part]

    included_texts: list[str] = []
    included_blocks: list[dict] = []
    truncated_single = False

    for idx, blk in enumerate(page_blocks):
        block_text = format_block(blk)
        remaining_after = len(page_blocks) - (idx + 1)
        rem_nh = sum(1 for b in page_blocks[idx + 1:] if b["needs_human"])
        tail = [_omitted_notice(remaining_after, rem_nh)] if remaining_after > 0 else []
        cand_text = join_parts(preamble_parts + included_texts + [block_text] + extra_warnings + tail)
        if estimate_tokens(cand_text) <= budget:
            included_texts.append(block_text)
            included_blocks.append(blk)
        else:
            if not included_texts:
                # 連第 1 頁都超過預算時，保留頁首、要人看提示與省略數量，差異清單與內文依剩餘預算截斷
                trunc_notice = (
                    _omitted_notice(remaining_after, rem_nh)
                    if remaining_after > 0
                    else "還有 0 頁沒列（本頁已截斷），加 --budget 看更多"
                )
                overhead = join_parts(preamble_parts + extra_warnings + [trunc_notice])
                avail_tokens = max(0, budget - estimate_tokens(overhead) - 1)
                included_texts.append(compact_block(blk, avail_tokens))
                included_blocks.append(blk)
                truncated_single = True
            break

    omitted_blocks = page_blocks[len(included_blocks):]
    omitted_nh = sum(1 for b in omitted_blocks if b["needs_human"])
    pages_omitted = len(omitted_blocks)
    final_parts = preamble_parts + included_texts + extra_warnings
    if pages_omitted > 0:
        final_parts.append(_omitted_notice(pages_omitted, omitted_nh))
    elif truncated_single:
        final_parts.append("還有 0 頁沒列（本頁已截斷），加 --budget 看更多")

    full_text = join_parts(final_parts)
    nh_pages_included = sum(1 for b in included_blocks if b["needs_human"])
    nh_pages_total = sum(1 for b in page_blocks if b["needs_human"])
    needs_human = fin_needs_human or nh_pages_total > 0 or incomplete_search
    return {
        "stock_code": co_id,
        "company_name": co_name,
        "field": field,
        "cutoff": eff_cutoff,
        "budget": budget,
        "estimated_tokens": estimate_tokens(full_text),
        "char_count": len(full_text),
        "pages_included": len(included_blocks),
        "pages_omitted": pages_omitted,
        "truncated": pages_omitted > 0 or truncated_single or fin_clipped,
        "search_truncated": search_truncated,
        "search_truncated_hits": search_truncated_hits,
        "missing_verified_pages": missing_verified_pages,
        "unindexed_decks": unindexed_decks,
        "needs_human_pages": nh_pages_total,
        "needs_human_pages_included": nh_pages_included,
        "needs_human_pages_omitted": omitted_nh,
        "needs_human": needs_human,
        "exit_code": EXIT_NEEDS_HUMAN if needs_human else EXIT_OK,
        "text": full_text,
    }


# ---------------------------------------------------------------------------
# `rk find`
# ---------------------------------------------------------------------------

def _find_excerpt(page_text: str, matched_lines: list[dict]) -> str:
    spans = []
    for start, end in sorted((line["start"], line["end"]) for line in matched_lines):
        if spans and start <= spans[-1][1]:
            start, previous_end = spans.pop()
            end = max(end, previous_end)
        spans.append((start, end))
    return "\n\n".join(page_text[start:end] for start, end in spans) if spans else page_text


def _find_index_meta(path: Path) -> dict:
    meta = _read_json_safe(path, "index_meta_invalid")
    if (
        not isinstance(meta, dict) or meta.get("schema") != SCHEMA_INDEX_META
        or type(meta.get("doc_count")) is not int or meta["doc_count"] < 0
        or not isinstance(meta.get("verified_index"), dict)
    ):
        raise RkError("index_meta_invalid")
    return meta


def _find_omitted_notice(pages: int, needs_human: int) -> str:
    detail = f"（其中 {needs_human} 頁數字待核或無內建文字，要人看）" if needs_human else ""
    return f"還有 {pages} 頁沒列{detail}，加 --budget 看更多"


def run_find(
    terms: list[str],
    *,
    home=None,
    cutoff=None,
    budget: int = DEFAULT_BUDGET_TOKENS,
    per_company: int = search.DEFAULT_PER_DOC_LIMIT,
    search_mod=search,
) -> dict:
    """跨公司列出已收簡報的命中原文，每頁保留可核對的出處。"""
    if type(budget) is not int or budget < 1:
        raise RkError("budget_invalid", str(budget))

    cutoff = cutoff if cutoff is not None else taipei_now().date().isoformat()
    rk_home = resolve_rk_home(home)
    index_dir = rk_home / "index"
    corpus_dir = rk_home / "decks-md"
    meta_path = index_dir / "rk-index-meta.json"
    if index_dir.is_symlink():
        raise RkError("state_symlink", index_dir.name)
    if rk_home.is_file() or index_dir.is_file():
        raise RkError("index_meta_invalid", "RK_HOME 或索引路徑不是資料夾")

    result = None
    try:
        result = search_mod.find(
            index_dir, corpus_dir, terms=terms, cutoff=cutoff,
            per_doc_limit=per_company, limit=search.MAX_LIMIT, eligible_only=True,
        )
    except RelayError as error:
        if error.code != "index_missing":
            raise
        if (
            meta_path.exists() or meta_path.is_symlink()
            or (rk_home / "verified-manifest.json").exists() or load_verified_decks(rk_home)
        ):
            raise RkError("index_missing", "請重跑 rk get 重建索引") from None

    if result is not None:
        terms = result["query"]["terms"]
    header = f"截止日：{cutoff}｜詞：{'、'.join(terms)}｜預算：約 {budget} token"
    if result is None or not result["results"]:
        empty = result is None
        if result is not None and result["status"] == "no_document":
            if meta_path.exists() or meta_path.is_symlink():
                empty = _find_index_meta(meta_path)["doc_count"] == 0
        message = "還沒收過簡報，先跑 `rk get`" if empty else "找不到符合的簡報頁"
        return {
            "pages_included": 0,
            "pages_omitted": 0,
            "exit_code": EXIT_NEEDS_HUMAN,
            "text": f"{header}\n\n{message}\n",
        }

    sources = _find_index_meta(meta_path)["verified_index"]
    company_counts = Counter()
    hits = []
    for hit in result["results"]:
        code = hit["stock_code"]
        if company_counts[code] < per_company:
            hits.append(hit)
            company_counts[code] += 1

    beyond_search_limit = result["total_matched_pages"] - len(result["results"])
    sections = [header]
    warnings = []
    if beyond_search_limit:
        warnings.append(
            f"檢索最多取 {search.MAX_LIMIT} 頁，另有 {beyond_search_limit} 頁未進候選。"
            "可能有公司未列到，可改用更明確的詞。"
        )

    checked_pages = []
    for hit in hits:
        code, date, page_num = hit["stock_code"], hit["doc_date"], hit["page_number"]
        source = sources.get(hit["doc_id"].removeprefix("verified:"))
        if not isinstance(source, dict):
            raise RkError("index_meta_invalid", "命中頁找不到原件出處，請重跑 rk get")
        orig_sha, url = source.get("original_sha256"), source.get("source_url")
        if (
            not isinstance(orig_sha, str) or not deck.HEX64.fullmatch(orig_sha)
            or hit["doc_id"] != f"verified:{code}:{date}:{orig_sha[:12]}"
            or not isinstance(url, str) or not url
        ):
            raise RkError("index_meta_invalid", "原件出處與命中頁不符，請重跑 rk get")
        page = search_mod.read_page(
            index_dir, corpus_dir, doc_id=hit["doc_id"], page_number=page_num,
            cutoff=cutoff, eligible_only=True,
        )
        if page["page_text_sha256"] != hit["page_text_sha256"]:
            raise RkError("index_corpus_changed", "查詢途中索引已更新，請重跑 rk find")
        body = page["page_text"]
        layer = page["pdf_text_layer"]
        check = compare_page_numbers(body, layer["text"] if layer["available"] else "")
        page_header = (
            f"## {code} {hit['company_name']}｜{date}｜第 {page_num} 頁｜原件 SHA：{orig_sha[:12]}｜{url}"
        )
        excerpt = _find_excerpt(body, hit["matched_lines"])
        footer = _build_page_footer_lines(code, page_num, date, check, orig_sha)
        section = "\n".join([page_header, excerpt] + footer)
        checked_pages.append((section, check["needs_human"]))

    needs_human_pages = sum(flag for _, flag in checked_pages)
    omitted_needs_human = needs_human_pages
    pages_included = 0
    for section, page_needs_human in checked_pages:
        remaining = len(checked_pages) - pages_included - 1
        remaining_needs_human = omitted_needs_human - page_needs_human
        notice = [_find_omitted_notice(remaining, remaining_needs_human)] if remaining else []
        candidate = "\n\n".join(sections + [section] + warnings + notice) + "\n"
        if estimate_tokens(candidate) > budget:
            break
        sections.append(section)
        pages_included += 1
        omitted_needs_human = remaining_needs_human

    pages_omitted = len(checked_pages) - pages_included
    if pages_omitted:
        warnings.append(_find_omitted_notice(pages_omitted, omitted_needs_human))
    needs_human = needs_human_pages > 0 or beyond_search_limit > 0 or not pages_included
    return {
        "pages_included": pages_included,
        "pages_omitted": pages_omitted,
        "exit_code": EXIT_NEEDS_HUMAN if needs_human else EXIT_OK,
        "text": "\n\n".join(sections + warnings) + "\n",
    }


# ---------------------------------------------------------------------------
# `rk page`（macOS 限定，非 macOS 明確報錯不可略過）
# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# rk diff
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class _DiffPage:
    number: int
    title: str
    lines: tuple[str, ...]
    native: str
    ocr: str
    blank: bool


def _select_diff_decks(
    home: Path, code: str, from_date: str | None, to_date: str | None, cutoff: str,
) -> tuple[dict, ...]:
    by_date: dict[str, list[dict]] = {}
    for doc in load_verified_decks(home):
        if doc.get("stock_code") != code or doc.get("intake_source") != "verified":
            continue
        date = doc.get("doc_date")
        if not is_iso_date(date):
            raise RkError("verified_deck_corrupt")
        if date <= cutoff:
            by_date.setdefault(date, []).append(doc)

    for date in (from_date, to_date):
        if date is not None and date not in by_date:
            raise RkError("deck_not_found_for_date", f"{code}:{date}")
    if not by_date:
        return ()

    newer = to_date or max(by_date)
    if from_date == newer and len(by_date) > 1:
        raise RkError("date_order_invalid", "--from 必須早於新版日期")
    older = from_date or max((date for date in by_date if date < newer), default=None)
    selected = []
    dates = (older, newer) if older is not None and older < newer else (newer,)
    for date in dates:
        candidates = by_date[date]
        if len(candidates) != 1:
            raise RkError("multiple_decks_on_date", f"{code}:{date}（該日有多份已收簡報，請改選日期）")
        selected.append(candidates[0])
    return tuple(selected)


def _load_diff_pages(home: Path, document: dict) -> list[_DiffPage]:
    original_sha = document.get("original_sha256")
    if not isinstance(original_sha, str) or not deck.HEX64.fullmatch(original_sha):
        raise RkError("verified_deck_corrupt")
    original = home / "fetch" / "blobs" / f"{original_sha}.pdf"
    checked = deck.verify_deck_original(document, original)
    if not checked.get("ok"):
        raise RkError("verified_original_tampered", f"{document['doc_date']}:{','.join(checked['codes'])}")

    extracted = _load_pdftext_for_sha(home, original_sha)
    if (
        extracted is None
        or extracted["source"]["sha256"] != original_sha
        or extracted["source"].get("bytes") != document["verification"]["pdf_bytes"]
        or extracted["page_count"] != document["page_count"]
    ):
        raise RkError("diff_pdftext_invalid", f"{document['doc_date']}:{original_sha[:12]}（缺少可核對的取字紀錄）")

    pages = []
    for cached, verified in zip(extracted["pages"], document["pages"]):
        image = cached["image_ocr"]
        layer = cached["text_layer"]
        bundle = layer if verified["text_source"] == "text_layer" else image
        if bundle["sha256"] != verified["page_text_sha256"]:
            raise RkError("diff_pdftext_invalid", f"{document['doc_date']}:{original_sha[:12]} 第 {cached['page_number']} 頁")
        native, ocr = layer["text"], image["text"]
        body = native if native.strip() else ocr
        lines = tuple(line.strip() for line in body.splitlines() if line.strip())
        number = cached["page_number"]
        title = deck.extract_page_title(citations.line_records(body), number)
        pages.append(_DiffPage(number, title, lines, native, ocr, cached["page_kind"] == "blank"))
    return pages


def _diff_page_features(pages: list[_DiffPage]) -> list[tuple[str, set[str]]]:
    def normalized(text: str) -> str:
        return " ".join(unicodedata.normalize("NFKC", text).casefold().split())

    titles = [normalized(page.title) for page in pages]
    title_frequency = Counter(titles)
    page_lines = [[normalized(line) for line in page.lines] for page in pages]
    first_line_frequency = Counter(lines[0] for lines in page_lines if lines)
    features = []
    for title, lines in zip(titles, page_lines):
        unique_title = title if title_frequency[title] == 1 and any(ch.isalpha() for ch in title) else ""
        content = lines[1:] if lines and first_line_frequency[lines[0]] > 1 else lines
        shingles = {
            line[i:i + 3]
            for line in content
            for i in range(max(1, len(line) - 2))
        }
        features.append((unique_title, shingles))
    return features


def _align_diff_pages(
    old_pages: list[_DiffPage], new_pages: list[_DiffPage],
) -> list[tuple[_DiffPage | None, _DiffPage | None]]:
    old_features = _diff_page_features(old_pages)
    new_features = _diff_page_features(new_pages)
    candidates = []
    for old, (old_title, old_shingles) in zip(old_pages, old_features):
        for new, (new_title, new_shingles) in zip(new_pages, new_features):
            combined_size = len(old_shingles) + len(new_shingles)
            similarity = 2 * len(old_shingles & new_shingles) / combined_size if combined_size else 0
            if old.lines == new.lines and (old.lines or old.blank and new.blank):
                priority = 2
            elif old_title and old_title == new_title:
                priority = 1
            elif similarity >= 0.5:
                priority = 0
            else:
                continue
            candidates.append((-priority, -similarity, abs(old.number - new.number), old.number, new.number))

    matches = {}
    used_new = set()
    for _, _, _, old_num, new_num in sorted(candidates):
        if old_num not in matches and new_num not in used_new:
            matches[old_num] = new_pages[new_num - 1]
            used_new.add(new_num)
    pairs = [(old, matches.get(old.number)) for old in old_pages]
    pairs.extend((None, new) for new in new_pages if new.number not in used_new)
    return pairs


def _diff_line_changes(old_lines: tuple[str, ...], new_lines: tuple[str, ...]) -> list[str]:
    lines = []
    matcher = SequenceMatcher(None, old_lines, new_lines, autojunk=False)
    for opcode, old_start, old_stop, new_start, new_stop in matcher.get_opcodes():
        if opcode == "equal":
            continue
        for old, new in zip_longest(old_lines[old_start:old_stop], new_lines[new_start:new_stop]):
            marker = "【含數字】" if _numeric_token_counts(old or "") or _numeric_token_counts(new or "") else ""
            lines.append(f"- {marker}舊：{old or '（無）'} ｜ 新：{new or '（無）'}")
    return lines


def _diff_page_section(
    code: str, name: str, older: dict, newer: dict, old: _DiffPage | None, new: _DiffPage | None,
) -> list[tuple[str, int, int]]:
    changes = _diff_line_changes(old.lines if old else (), new.lines if new else ())
    kind = "新增頁" if old is None else "刪除頁" if new is None else "改動頁"
    if not changes and (old is None or new is None):
        changes.append("- 頁面無可列文字")
    if old and new and not changes and _numeric_token_counts(old.ocr) == _numeric_token_counts(new.ocr):
        return []

    citations = []
    number_notes = []
    warnings = 0
    for side, doc, page in (("舊", older, old), ("新", newer, new)):
        sha_prefix = doc["original_sha256"][:12]
        page_label = f"第 {page.number} 頁" if page else "無對應頁"
        citation = f"{side} {doc['doc_date']}｜{page_label}｜SHA {sha_prefix}｜{doc['source_url']}"
        if page:
            checked = compare_page_numbers(page.ocr, page.native)
            if checked["needs_human"]:
                warnings += 1
                if checked["reason"] == "no_text_layer":
                    reason = "圖片辨識" if page.ocr.strip() else "無內建文字，圖片辨識無字"
                else:
                    reason = "圖片辨識與內建文字數字不同"
                citation += f" [要人看：{reason}]"
                for pair in checked["mismatches"]:
                    image = pair["image_ocr"] or "（無）"
                    layer = pair["text_layer"] or "（無）"
                    number_notes.append(f"- {side}版數字核對｜圖片辨識：{image} ｜ PDF 內建文字：{layer}")
        citations.append(citation)

    if not changes and not warnings:
        return []
    if not changes:
        kind = "待確認頁"
    header = f"\n## {code} {name}｜{kind}｜{' ／ '.join(citations)}\n"
    entries = [(line + "\n", 1, 0) for line in changes]
    entries.extend((line + "\n", 0, 1) for line in number_notes)
    first_line, first_change, first_warning = entries[0] if entries else ("", 0, 0)
    return [(header + first_line, first_change, first_warning + warnings), *entries[1:]]


def _render_diff(
    title: str, entries: list[tuple[str, int, int]], budget: int,
) -> tuple[str, int, int]:
    remaining_changes = sum(changes for _, changes, _ in entries)
    remaining_warnings = sum(warnings for _, _, warnings in entries)
    complete = title + "".join(chunk for chunk, _, _ in entries)
    if estimate_tokens(complete) <= budget:
        return complete, remaining_changes, 0

    def omission(changes: int, warnings: int) -> str:
        notes = []
        if changes:
            notes.append(f"還有 {changes} 處改動沒列")
        if warnings:
            notes.append(f"還有 {warnings} 筆待確認資訊沒列")
        return "，".join(notes) + "，加 --budget 看更多\n" if notes else ""

    output = title
    shown = 0
    for chunk, changes, warnings in entries:
        candidate = output + chunk
        footer = omission(remaining_changes - changes, remaining_warnings - warnings)
        if estimate_tokens(candidate + footer) > budget:
            break
        output = candidate
        shown += changes
        remaining_changes -= changes
        remaining_warnings -= warnings
    return output + omission(remaining_changes, remaining_warnings), shown, remaining_changes


def run_diff(
    company: str,
    *,
    home: str | Path | None = None,
    from_date: str | None = None,
    to_date: str | None = None,
    cutoff: str | None = None,
    budget: int = DEFAULT_BUDGET_TOKENS,
    pins_path: Path | None = DEFAULT_PINS_PATH,
) -> dict:
    """唯讀比較兩份已收簡報的文字，保留兩邊原頁出處。"""
    if type(budget) is not int or budget < 1:
        raise RkError("budget_invalid", str(budget))
    cutoff = cutoff if cutoff is not None else taipei_now().date().isoformat()
    for flag, date in (("--cutoff", cutoff), ("--from", from_date), ("--to", to_date)):
        if date is not None and not is_iso_date(date):
            raise RkError("date_invalid", f"{flag} {date}")
        if date is not None and date > cutoff:
            raise RkError("date_after_cutoff", f"{flag} {date} > {cutoff}")
    if from_date is not None and to_date is not None and from_date >= to_date:
        raise RkError("date_order_invalid", "--from 必須早於 --to")

    rk_home = resolve_rk_home(home)
    for folder in (rk_home / "verified", rk_home / "pdftext", rk_home / "fetch", rk_home / "fetch" / "blobs"):
        if folder.is_symlink():
            raise RkError("state_symlink", folder.name)
    target = resolve_company(company, load_company_registry(rk_home, pins_path=pins_path))
    code = target["stock_code"]
    decks = _select_diff_decks(rk_home, code, from_date, to_date, cutoff)
    name = target["company_name"] or (decks[-1]["company_name"] if decks else "")
    title = f"截止日：{cutoff}｜公司：{code} {name}".rstrip()
    entries = []
    review_entries = []
    if len(decks) == 2:
        older, newer = decks
        title += f"｜舊：{older['doc_date']}｜新：{newer['doc_date']}\n"
        old_pages = _load_diff_pages(rk_home, older)
        new_pages = _load_diff_pages(rk_home, newer)
        for old, new in _align_diff_pages(old_pages, new_pages):
            section = _diff_page_section(code, name, older, newer, old, new)
            if section:
                if section[0][1]:
                    entries.extend(section)
                else:
                    review_entries.extend(section)
    else:
        title += "\n"

    if entries or review_entries:
        if not entries:
            title += "頁面文字無改動行，圖片辨識的數字要人看。\n"
        text, shown, omitted = _render_diff(title, entries + review_entries, budget)
    else:
        shown = omitted = 0
        message = {
            0: "比對範圍內沒有已收簡報，無從比較。",
            1: "只收過一份，無從比較。",
            2: "兩份簡報的比對文字一樣。",
        }[len(decks)]
        text = title + message + "\n"
    needs_human = len(decks) < 2 or bool(review_entries) or any(warnings for _, _, warnings in entries)
    return {
        "stock_code": code,
        "company_name": name,
        "cutoff": cutoff,
        "from_date": decks[0]["doc_date"] if len(decks) == 2 else None,
        "to_date": decks[-1]["doc_date"] if decks else None,
        "budget": budget,
        "estimated_tokens": estimate_tokens(text),
        "changes_included": shown,
        "changes_omitted": omitted,
        "needs_human": needs_human,
        "exit_code": EXIT_NEEDS_HUMAN if needs_human else EXIT_OK,
        "text": text,
    }


def render_pdf_page_png_macos(
    pdf_path: Path,
    page_number: int,
    output_png: Path,
    *,
    cache_dir: Path,
    dpi: int = DEFAULT_PAGE_DPI,
    timeout_sec: float = DEFAULT_RENDER_TIMEOUT_SEC,
) -> Path:
    if sys.platform != "darwin":
        raise RkError("page_platform_unsupported", sys.platform)
    swift_src = cache_dir / "rk_render_page.swift"
    if swift_src.is_symlink():
        raise RkError("state_symlink", swift_src.name)
    if not swift_src.exists() or swift_src.read_text(encoding="utf-8") != _SWIFT_RENDER_SOURCE:
        safe_dir(cache_dir)
        write_atomic(swift_src, _SWIFT_RENDER_SOURCE)
    binary = pdftext.ensure_swift_binary(
        source_path=swift_src,
        cache_dir=cache_dir,
        binary_name="rk-render-page",
    )
    if output_png.is_symlink():
        raise RkError("state_symlink", output_png.name)
    safe_dir(output_png.parent)
    fd, tmp_name = tempfile.mkstemp(prefix=".tmp-page-", suffix=".png", dir=str(output_png.parent))
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        rc, stdout, _stderr = pdftext.run_subprocess_with_timeout(
            [
                str(binary),
                "--input",
                str(pdf_path),
                "--output",
                str(tmp_path),
                "--page",
                str(page_number),
                "--dpi",
                str(dpi),
            ],
            timeout_sec=timeout_sec,
        )
        if rc != 0:
            code = "page_render_failed"
            detail = f"exit={rc}"
            if stdout.strip():
                with contextlib.suppress(RelayError):
                    err_obj = jsjson.loads(stdout)
                    code = err_obj.get("code") or code
                    detail = err_obj.get("detail") or detail
            raise RkError(code, detail)
        os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, output_png)
        return output_png
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(tmp_path)
        raise


def run_page(
    company: str,
    page_number: int,
    *,
    home: str | Path | None = None,
    date: str | None = None,
    sha: str | None = None,
    open_image: bool = True,
    dpi: int = DEFAULT_PAGE_DPI,
    platform_name: str | None = None,
    renderer=None,
    opener=None,
    pins_path: Path | None = DEFAULT_PINS_PATH,
) -> dict:
    eff_platform = sys.platform if platform_name is None else platform_name
    if eff_platform != "darwin":
        raise RkError("page_platform_unsupported", eff_platform)
    if type(page_number) is not int or page_number < 1:
        raise RkError("page_number_invalid", str(page_number))
    if date is not None and not is_iso_date(date):
        raise RkError("date_invalid", str(date))
    if sha is not None:
        sha = sha.strip().lower()
        if not re.fullmatch(r"[0-9a-f]{8,64}", sha):
            raise RkError("sha_invalid", "請給原件 SHA 前 8～64 碼（rk ask 頁首印的是前 12 碼）")

    rk_home = resolve_rk_home(home)
    dirs = ensure_rk_layout(rk_home)
    registry = load_company_registry(rk_home, pins_path=pins_path)
    target = resolve_company(company, registry)
    co_id = target["stock_code"]

    verified_all = [d for d in load_verified_decks(rk_home) if d.get("stock_code") == co_id]
    if not verified_all:
        raise RkError("no_deck_for_company", co_id)

    if sha is not None:
        matched = [d for d in verified_all if d["original_sha256"].startswith(sha)]
        if date is not None:
            matched = [d for d in matched if d.get("doc_date") == date]
        if not matched:
            raise RkError("deck_not_found_for_sha", f"{co_id}:{sha}")
    elif date is not None:
        matched = [d for d in verified_all if d.get("doc_date") == date]
        if not matched:
            raise RkError("deck_not_found_for_date", f"{co_id}:{date}")
    else:
        latest_date = max(d["doc_date"] for d in verified_all)
        matched = [d for d in verified_all if d.get("doc_date") == latest_date]

    if len(matched) > 1:
        cands = [
            {
                "stock_code": d["stock_code"],
                "doc_date": d["doc_date"],
                "original_sha12": d["original_sha256"][:12],
            }
            for d in matched
        ]
        raise RkError(
            "multiple_decks_on_date",
            f"{co_id}:{matched[0]['doc_date']}（加 --sha <原件 SHA 前 12 碼> 指定哪一份）",
            candidates=cands,
        )

    deck_obj = matched[0]
    if page_number > int(deck_obj["page_count"]):
        raise RkError("page_out_of_range", f"{page_number}>{deck_obj['page_count']}")

    orig_sha = deck_obj["original_sha256"]
    pdf_path = rk_home / "fetch" / "blobs" / f"{orig_sha}.pdf"
    check = deck.verify_deck_original(deck_obj, pdf_path)
    if not check.get("ok") or not check.get("original_intact"):
        raise RkError("verified_original_tampered", ",".join(check.get("codes") or ()))

    png_name = f"{co_id}-{deck_obj['doc_date']}-p{page_number}-{orig_sha[:12]}.png"
    out_png = dirs["pages"] / png_name

    if renderer is not None:
        renderer(pdf_path, page_number, out_png, dpi=dpi)
    else:
        render_pdf_page_png_macos(
            pdf_path,
            page_number,
            out_png,
            cache_dir=dirs["pdftext_cache"],
            dpi=dpi,
        )

    opened = False
    if open_image:
        if opener is not None:
            opener(out_png)
        else:
            subprocess.run(["open", str(out_png)], check=True)
        opened = True

    return {
        "stock_code": co_id,
        "company_name": deck_obj["company_name"],
        "doc_date": deck_obj["doc_date"],
        "page_number": page_number,
        "original_sha256": orig_sha,
        "image_path": str(out_png),
        "opened": opened,
        "exit_code": EXIT_OK,
    }


# ---------------------------------------------------------------------------
# `rk status`
# ---------------------------------------------------------------------------

def run_status(
    *,
    home: str | Path | None = None,
    ledger_dir: str | Path | None = None,
    pins_path: Path | None = DEFAULT_PINS_PATH,
) -> dict:
    rk_home = resolve_rk_home(home)
    exists = rk_home.exists()
    registry = load_company_registry(rk_home, pins_path=pins_path) if exists else {}
    verified = load_verified_decks(rk_home) if exists else []

    by_code: dict[str, dict] = {}
    for d in verified:
        code = d["stock_code"]
        slot = by_code.setdefault(
            code,
            {
                "stock_code": code,
                "company_name": d["company_name"],
                "deck_count": 0,
                "total_pages": 0,
                "latest_deck_date": None,
                "financial_periods": [],
                "financial_flags": [],
            },
        )
        slot["deck_count"] += 1
        slot["total_pages"] += int(d["page_count"])
        if slot["latest_deck_date"] is None or d["doc_date"] > slot["latest_deck_date"]:
            slot["latest_deck_date"] = d["doc_date"]

    fin_root = rk_home / "financials"
    if fin_root.is_dir() and not fin_root.is_symlink():
        for code_dir in sorted(fin_root.iterdir(), key=lambda p: p.name):
            if code_dir.is_symlink() or not code_dir.is_dir():
                continue
            code = code_dir.name
            consolidated = load_company_financials(rk_home, code)
            if not consolidated:
                continue
            reg_entry = registry.get(code)
            slot = by_code.setdefault(
                code,
                {
                    "stock_code": code,
                    "company_name": reg_entry["name"] if reg_entry else "",
                    "deck_count": 0,
                    "total_pages": 0,
                    "latest_deck_date": None,
                    "financial_periods": [],
                    "financial_flags": [],
                },
            )
            for (_c, period), fslot in sorted(consolidated.items(), key=lambda kv: kv[0][1]):
                slot["financial_periods"].append(period)
                if fslot.get("status") != "ok":
                    slot["financial_flags"].append(f"{period}:{fslot.get('status')}")

    last_get = None
    last_get_path = rk_home / "runs" / "last_get.json"
    if last_get_path.is_file():
        last_get = _read_json_safe(last_get_path, "run_summary_invalid")

    index_meta = None
    meta_path = rk_home / "index" / "rk-index-meta.json"
    if meta_path.is_file():
        index_meta = _read_json_safe(meta_path, "index_meta_invalid")

    problems: list[dict] = []
    index_file_present = None
    if index_meta:
        index_file = rk_home / "index" / search.INDEX_FILENAME
        index_file_present = index_file.is_file() and not index_file.is_symlink()
        if not index_file_present:
            problems.append(
                {"code": "index_missing", "detail": f"索引檔 {search.INDEX_FILENAME} 不在，rk ask 查不到；重跑 rk get 重建"}
            )

    eff_ledger_dir = Path(ledger_dir) if ledger_dir is not None else fetch.default_ledger_dir()
    ledger_snap = None
    if eff_ledger_dir.is_symlink():
        problems.append({"code": "state_symlink", "detail": "MOPS 帳本目錄是 symlink"})
    elif eff_ledger_dir.exists():
        try:
            ledger_snap = fetch.FetchLedger(
                eff_ledger_dir, taipei_now().date().isoformat()
            ).snapshot()
        except RelayError as err:
            problems.append({"code": err.code, "detail": "MOPS 請求帳本讀不出來，rk get 會被擋；要人看"})

    return {
        "rk_home": str(rk_home),
        "exists": exists,
        "company_count": len(by_code),
        "companies": [by_code[k] for k in sorted(by_code)],
        "index": (
            {
                "mode": index_meta.get("mode"),
                "index_sha256": index_meta.get("index_sha256"),
                "doc_count": index_meta.get("doc_count"),
                "page_count": index_meta.get("page_count"),
                "index_file_present": index_file_present,
            }
            if index_meta
            else None
        ),
        "last_get": last_get,
        "ledger": ledger_snap,
        "problems": problems,
        "exit_code": EXIT_ERROR if problems else EXIT_OK,
    }


# ---------------------------------------------------------------------------
# 人類可讀輸出格式化
# ---------------------------------------------------------------------------

def format_get_report(summary: dict) -> str:
    lines = [
        f"RK_HOME：{summary['rk_home']}",
        f"簡報查詢區間：{summary['window_start']} ～ {summary['window_end']}（一次查整年：{','.join(str(y) for y in summary['years_queried'])}）",
        f"財報期別：{', '.join(summary['periods_queried'])}",
        f"連線數：{summary['total_requests']}｜抓到 PDF：{summary['total_pdfs_fetched']} 份｜收件：{summary['total_pdfs_ingested']} 份｜財報：{summary['total_financials_extracted']} 份",
        f"索引：{summary['index']['mode']}｜{summary['index']['doc_count']} 份 / {summary['index']['page_count']} 頁｜SHA：{(summary['index'].get('index_sha256') or 'none')[:12]}",
        "",
        "## 各公司結果",
    ]
    for co in summary["companies"]:
        name = co.get("company_name") or "（未命名）"
        if co["status"] == "not_attempted":
            lines.append(f"- {co['stock_code']} {name}：未執行（{co.get('reason')}）")
        else:
            lines.append(
                f"- {co['stock_code']} {name}：{co['status']}｜發現 PDF {co.get('pdfs_discovered', 0)} 份"
                f"（窗外 {co.get('pdfs_out_of_window', 0)} 份）｜收件 {co.get('pdfs_ingested', 0)} 份｜財報 {co.get('financials_extracted', 0)} 份"
            )
            for err in co.get("errors") or ():
                lines.append(f"  - 失敗：{err}")

    lines.append("")
    lines.append("## 要你看一眼")
    for item in summary["needs_human"]:
        kind = item.get("kind")
        if kind == "conference_list":
            picked = item.get("picked_pdfs") or []
            unpicked = item.get("unpicked_filenames") or []
            err = item.get("fetch_error_code")
            if err:
                lines.append(
                    f"- [法說列表] {item['stock_code']} {item.get('company_name') or ''} "
                    f"{item.get('year_month')}：未抓到（{err}）｜{item.get('list_url')}"
                )
            else:
                lines.append(
                    f"- [法說列表] {item['stock_code']} {item.get('company_name') or ''} "
                    f"{item.get('year_month')}：程式只抓固定連結 {len(picked)} 份，請親自對一次官網列表"
                    f"（像檔名未收 {len(unpicked)} 筆：{', '.join(unpicked[:5])}；<tr> {item.get('tr_count', 0)} 列）"
                    f"｜收據 {item.get('receipt_id')}｜SHA {(item.get('blob_sha256') or '')[:12]}"
                )
        else:
            lines.append(f"- [{kind}] {jsjson.canonical(item)}")

    if summary["unfinished"]:
        lines.append("")
        lines.append("## 中途停止，尚未處理項目")
        for u in summary["unfinished"]:
            lines.append(
                f"- {u.get('stock_code')} {u.get('company_name') or ''}｜{u.get('stage') or u.get('kind')}："
                f"{u.get('target', '')}（原因：{u.get('reason')}）"
            )
    return "\n".join(lines) + "\n"


def format_status_report(status: dict) -> str:
    lines = [f"RK_HOME：{status['rk_home']}（{'已存在' if status['exists'] else '尚未建立'}）"]
    if not status["companies"]:
        lines.append("資料夾內尚無已收簡報或財報。")
    else:
        lines.append("")
        lines.append("## 資料夾內公司")
        for co in status["companies"]:
            latest = co["latest_deck_date"] or "無簡報"
            fins = ", ".join(co["financial_periods"]) if co["financial_periods"] else "無財報"
            flags = f"｜警示：{','.join(co['financial_flags'])}" if co["financial_flags"] else ""
            lines.append(
                f"- {co['stock_code']} {co['company_name']}｜簡報 {co['deck_count']} 份 / {co['total_pages']} 頁（最新：{latest}）｜財報：{fins}{flags}"
            )

    if status["index"]:
        idx = status["index"]
        if idx.get("index_file_present") is False:
            lines.append(f"\n索引：遺失（紀錄寫 {idx['doc_count']} 份 / {idx['page_count']} 頁，但索引檔不在）")
        else:
            lines.append(
                f"\n索引：{idx['mode']}｜{idx['doc_count']} 份 / {idx['page_count']} 頁｜SHA：{(idx.get('index_sha256') or 'none')[:12]}"
            )
    if status["last_get"]:
        lg = status["last_get"]
        lines.append(
            f"上次 rk get：{lg['ran_at']}｜exit={lg['exit_code']}｜請求={lg['total_requests']}｜要人看={len(lg.get('needs_human') or ())}"
        )
        if lg.get("halted_reason"):
            lines.append(f"上次中止原因：{lg['halted_reason']}（未完成 {len(lg.get('unfinished') or ())} 項）")
    if status["ledger"]:
        led = status["ledger"]
        blk = led.get("blocked")
        blk_note = f"｜冷卻中：{blk.get('reason')}" if blk else ""
        lines.append(f"今日 MOPS 帳本（{led['date']}）：已用 {led['count']} 次{blk_note}")
    if status.get("problems"):
        lines.append("")
        lines.append("## 資料錯誤（要人看）")
        for prob in status["problems"]:
            lines.append(f"- {prob['code']}：{prob['detail']}")
    return "\n".join(lines) + "\n"


def format_error_report(error: RelayError) -> str:
    code = error.code
    cands = getattr(error, "candidates", None) or []
    if code == "company_name_not_found":
        if str(error.detail).startswith("代號 "):
            return f"找不到公司名稱（{error.detail}），程式不猜測。請先在 company-names.json 補上公司名稱後重跑。\n"
        base = f"找不到公司名稱「{error.detail}」，程式不猜測。請改用股票代號，或寫入 company-names.json。"
        if cands:
            cand_txt = "、".join(f"{c['stock_code']} {c['company_name']}" for c in cands)
            return f"{base}\n相近候選：{cand_txt}\n"
        return base + "\n"
    if code == "company_name_ambiguous":
        cand_txt = "、".join(f"{c['stock_code']} {c['company_name']}" for c in cands)
        return f"公司名稱「{error.detail}」對應到多家公司，請改用代號。\n候選：{cand_txt}\n"
    if code == "pdf_platform_unsupported":
        return f"錯誤（{code}）：目前平台為 {error.detail}，PDF 圖片辨識取字僅支援 macOS（PDFKit + Vision）。\n"
    if code == "page_platform_unsupported":
        return f"錯誤（{code}）：目前平台為 {error.detail}，rk page 開啟原頁僅支援 macOS。\n"
    if cands:
        cand_txt = "、".join(jsjson.canonical(c) for c in cands)
        return f"錯誤（{code}）：{error.detail}\n候選：{cand_txt}\n"
    detail = f"：{error.detail}" if error.detail else ""
    return f"錯誤（{code}）{detail}\n"
