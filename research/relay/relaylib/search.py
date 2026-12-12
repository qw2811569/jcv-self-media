"""法說會簡報離線檢索索引與查詢：在取資料層強制截止日隔離，只回傳整頁位置與指紋。

只使用 Python 標準函式庫（含 `sqlite3` FTS5）與既有 `relaylib` 模組；不呼叫 AI、不連網。
收件輸入支援舊批 `deck.ingest_dir` 與已驗過原件清單（重跑 `deck.ingest_verified`），單位一律是整頁，不切段。
本模組只負責檢索排序與讀頁核對；排得前面不代表原文支持任何研究結論。
"""

from __future__ import annotations

import contextlib
import errno
import os
from pathlib import Path
import sqlite3
import stat
import tempfile
import unicodedata
from urllib.parse import quote

from . import citations, deck, jsjson
from .common import RelayError, TW_CODE, is_iso_date, locked, safe_dir, sha256, well_formed

SCHEMA = "relay-search/v1"
SCHEMA_V1 = SCHEMA
SCHEMA_V2 = "relay-search/v2"
FIND_SCHEMA = "relay-find/v1"
VERIFIED_MANIFEST_SCHEMA = "relay-verified-manifest/v1"
BUILD_SCHEMA = "relay-search-build/v1"
PAGE_SCHEMA = "relay-search-page/v1"
INDEX_SCHEMA = "relay-search-index/v1"
CORPUS_SCHEMA = "relay-search-corpus/v1"
TOKENIZER_VERSION = "cjk-bigram-alnum/v1"
TERMS_VERSION = "field-terms/v1"
RANKING_VERSION = "keyword-neighbor-none/v1"
DB_FORMAT_VERSION = "2"
INDEX_FILENAME = "deck-search.sqlite3"
DEFAULT_INDEX_DIR = Path(__file__).resolve().parents[3] / ".tmp" / "relay"

VALID_FIELDS = ("轉", "缺", "漲", "財", "催化")
VALID_SEARCH_SCHEMAS = ("v1", "v2")
DEFAULT_LIMIT = 10
DEFAULT_FIND_LIMIT = 50
DEFAULT_PER_DOC_LIMIT = 2
MAX_LIMIT = 200
MAX_PER_DOC_LIMIT = 50
MAX_EXTRA_TERMS = 100
MAX_FIND_TERMS = 100
PDF_TEXT_LAYER_NOTE = "僅供核對數字用，不可單獨當成引文依據；正文以 page_text（text_source）為準。"

# 一般化領域詞表：不針對特定公司或既有答案湊詞。
FIELD_TERMS = {
    "轉": (
        "轉型", "轉機", "產品組合", "營收占比", "營收比重", "營收結構",
        "成長動能", "新產品", "新應用", "新平台", "規格升級", "高階",
        "導入", "切入", "量產", "放量", "轉折", "復甦", "回溫", "布局",
        "轉虧為盈", "事業部",
        "transformation", "product mix", "revenue mix", "new product",
        "upgrade", "mass production", "ramp", "adoption", "turnaround",
    ),
    "缺": (
        "缺貨", "缺口", "供不應求", "供需", "吃緊", "緊俏", "稀缺",
        "產能", "利用率", "稼動率", "滿載", "擴產", "擴充", "擴建",
        "瓶頸", "交期", "庫存", "去化", "訂單", "能見度", "需求強勁", "供給",
        "shortage", "tight", "scarce", "capacity", "utilization",
        "bottleneck", "lead time", "expansion", "supply", "demand",
        "backlog", "inventory",
    ),
    "漲": (
        "漲價", "調漲", "報價", "價格", "單價", "定價", "售價",
        "利差", "價差", "毛利率", "毛利", "議價", "成本轉嫁",
        "反映成本", "價格上行", "價格上漲",
        "asp", "pricing", "price", "gross margin", "margin", "hike", "markup",
    ),
    "財": (
        "營收", "營業收入", "營業利益", "營業利益率", "營益率",
        "毛利率", "毛利", "稅後淨利", "淨利", "歸母淨利", "每股盈餘",
        "獲利", "損益", "財報", "財務", "季增", "年增",
        "現金流", "資本支出", "負債", "股利", "營業費用",
        "eps", "yoy", "qoq", "roe", "revenue", "operating income",
        "operating margin", "net income", "gross margin", "profit",
        "earnings", "capex", "cash flow", "balance sheet", "financial",
    ),
    "催化": (
        "催化", "時程", "里程碑", "預計", "預期", "規劃", "展望", "指引",
        "進度", "投產", "量產", "試產", "擴建", "新廠", "完工", "動土",
        "驗證", "認證", "出貨", "放量", "上市", "發表", "發布",
        "併購", "合作", "下半年", "明年",
        "milestone", "timeline", "schedule", "outlook", "guidance",
        "launch", "ramp", "expansion", "production", "qualification",
        "certification", "catalyst",
    ),
}


def _probe_fts5():
    """在記憶體資料庫實際建立 FTS5 虛擬表，確認 SQLite FTS5 可用。"""
    conn = sqlite3.connect(":memory:")
    try:
        options = {row[0] for row in conn.execute("PRAGMA compile_options").fetchall()}
        if "ENABLE_FTS5" not in options:
            return False
        conn.execute("CREATE VIRTUAL TABLE __fts5_probe USING fts5(x)")
        conn.execute("DROP TABLE __fts5_probe")
        return True
    except sqlite3.Error:
        return False
    finally:
        conn.close()


def ensure_fts5():
    """確認 SQLite FTS5 存在且可運作；缺少時明確失敗，絕不靜默換演算法。"""
    if not _probe_fts5():
        raise RelayError("fts5_unavailable", "sqlite3_fts5_required")


def _is_cjk(ch):
    cp = ord(ch)
    return (
        0x4E00 <= cp <= 0x9FFF
        or 0x3400 <= cp <= 0x4DBF
        or 0xF900 <= cp <= 0xFAFF
        or 0x20000 <= cp <= 0x2CEAF
    )


def _is_alnum_token_char(ch):
    return ch.isalnum() and not _is_cjk(ch) and unicodedata.category(ch)[0] in ("L", "N")


def _scan_runs(text):
    """NFKC + casefold 後拆成連續 CJK 片段與連續英數整詞片段。"""
    norm = unicodedata.normalize("NFKC", text).casefold()
    runs = []
    i = 0
    n = len(norm)
    while i < n:
        ch = norm[i]
        if _is_cjk(ch):
            j = i + 1
            while j < n and _is_cjk(norm[j]):
                j += 1
            runs.append(("cjk", norm[i:j]))
            i = j
        elif _is_alnum_token_char(ch):
            j = i + 1
            while j < n and _is_alnum_token_char(norm[j]):
                j += 1
            runs.append(("alnum", norm[i:j]))
            i = j
        else:
            i += 1
    return runs


def tokenize_text(text):
    """將文字轉為 `(二字與英數整詞串, 單字CJK串)` 供 FTS5 索引與精確比對。"""
    tokens = []
    cjk_chars = []
    for kind, run in _scan_runs(text):
        if kind == "alnum":
            tokens.append(run)
        else:
            cjk_chars.extend(run)
            if len(run) == 1:
                tokens.append(run)
            else:
                for k in range(len(run) - 1):
                    tokens.append(run[k:k + 2])
    return " ".join(tokens), " ".join(cjk_chars)


def compile_query_term(term):
    """將單一查詢詞編譯成安全的雙引號 FTS5 片語條件；純符號詞回傳 None。"""
    tokens = []
    cjk_chars = []
    has_alnum = False
    for kind, run in _scan_runs(term):
        if kind == "alnum":
            has_alnum = True
            tokens.append(run)
        else:
            cjk_chars.extend(run)
            if len(run) == 1:
                tokens.append(run)
            else:
                for k in range(len(run) - 1):
                    tokens.append(run[k:k + 2])
    if len(cjk_chars) == 1 and not has_alnum:
        ch = cjk_chars[0]
        return "chars", (ch,), f'{{title_chars body_chars}} : "{ch}"'
    if tokens:
        phrase = " ".join(tokens)
        return "tokens", tuple(tokens), f'{{title_tokens body_tokens}} : "{phrase}"'
    return None


def _term_matches_page(target, token_tuple, row):
    if target == "chars":
        needle = " " + token_tuple[0] + " "
        return needle in (" " + row["title_chars"] + " ") or needle in (" " + row["body_chars"] + " ")
    needle = " " + " ".join(token_tuple) + " "
    return needle in (" " + row["title_tokens"] + " ") or needle in (" " + row["body_tokens"] + " ")


def _read_regular_file_strict(entry, *, max_bytes=deck.MAX_DECK_BYTES):
    """安全讀取一般檔案並做 TOCTOU 雙重 stat 核對；失敗回傳固定狀態碼。"""
    path = Path(entry)
    if path.is_symlink():
        return None, "symlink"
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    try:
        fd = os.open(str(path), flags)
    except OSError as exc:
        if exc.errno == errno.ELOOP or path.is_symlink():
            return None, "symlink"
        if exc.errno == errno.ENOENT:
            return None, "missing"
        return None, "unreadable"
    try:
        st1 = os.fstat(fd)
        if not stat.S_ISREG(st1.st_mode):
            return None, "non_file"
        if st1.st_size > max_bytes:
            return None, "too_large"
        chunks = []
        total = 0
        while True:
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                return None, "too_large"
            chunks.append(chunk)
        data = b"".join(chunks)

        st_fd_after = os.fstat(fd)
        if (st_fd_after.st_size, st_fd_after.st_mtime_ns) != (st1.st_size, st1.st_mtime_ns) or st_fd_after.st_size != len(data):
            return None, "changed"
        try:
            st_path_after = os.lstat(str(path))
        except OSError:
            return None, "changed"
        if stat.S_ISLNK(st_path_after.st_mode):
            return None, "changed"
        if (st_path_after.st_dev, st_path_after.st_ino) != (st1.st_dev, st1.st_ino):
            return None, "changed"
        if (st_path_after.st_size, st_path_after.st_mtime_ns) != (st1.st_size, st1.st_mtime_ns):
            return None, "changed"
        return data, None
    finally:
        os.close(fd)


def _scan_single_file_state(path, *, max_bytes=deck.MAX_DECK_BYTES):
    data, err = _read_regular_file_strict(path, max_bytes=max_bytes)
    if err is None and data is not None:
        return "file", sha256(data)
    return err, None


def _read_regular_file(entry):
    raw, err = _read_regular_file_strict(entry, max_bytes=deck.MAX_DECK_BYTES)
    if err is None:
        return raw, None
    mapping = {
        "symlink": "deck_symlink",
        "non_file": "deck_not_markdown",
        "too_large": "deck_too_large",
    }
    return None, mapping.get(err, "deck_file_unreadable")


def _scan_corpus_manifest(corpus_dir):
    """掃描語料資料夾全部項目與檔案指紋；拒絕資料夾本身的符號連結，略過 macOS 中繼檔。"""
    root = Path(corpus_dir)
    if root.is_symlink() or not root.is_dir():
        raise RelayError("deck_dir_invalid")
    rows = []
    for entry in sorted(root.iterdir(), key=lambda p: p.name):
        if entry.is_symlink():
            rows.append({"filename": entry.name, "kind": "symlink", "file_sha256": None})
        elif entry.name == ".DS_Store" or entry.name.startswith("._"):
            continue
        elif not entry.is_file():
            rows.append({"filename": entry.name, "kind": "non_file", "file_sha256": None})
        else:
            raw, err = _read_regular_file(entry)
            if err == "deck_symlink":
                rows.append({"filename": entry.name, "kind": "symlink", "file_sha256": None})
            elif err == "deck_too_large":
                rows.append({"filename": entry.name, "kind": "too_large", "file_sha256": None})
            elif err is not None:
                rows.append({"filename": entry.name, "kind": "unreadable", "file_sha256": None})
            else:
                rows.append({"filename": entry.name, "kind": "file", "file_sha256": sha256(raw)})
    return rows


def _verify_corpus_freshness(conn, corpus_dir):
    recorded = {
        row["filename"]: (row["kind"], row["file_sha256"])
        for row in conn.execute("SELECT filename, kind, file_sha256 FROM corpus_manifest ORDER BY filename ASC").fetchall()
    }
    current_rows = _scan_corpus_manifest(corpus_dir)
    current = {r["filename"]: (r["kind"], r["file_sha256"]) for r in current_rows}

    for filename in sorted(recorded):
        if filename not in current:
            raise RelayError("index_corpus_missing")
    for filename in sorted(current):
        if filename not in recorded:
            raise RelayError("index_corpus_extra")
    for filename in sorted(recorded):
        if current[filename] != recorded[filename]:
            raise RelayError("index_corpus_changed")


def _verify_verified_files_freshness(conn):
    rows = conn.execute(
        "SELECT entry_index, role, path, kind, file_sha256 FROM verified_files ORDER BY file_id ASC"
    ).fetchall()
    for row in rows:
        max_b = deck.MAX_PDF_BYTES if row["role"] == "pdf" else deck.MAX_DECK_BYTES
        cur_kind, cur_sha = _scan_single_file_state(row["path"], max_bytes=max_b)
        if cur_kind == "missing" and row["kind"] == "file":
            raise RelayError("index_corpus_missing")
        if (cur_kind, cur_sha) != (row["kind"], row["file_sha256"]):
            raise RelayError("index_corpus_changed")


def _resolve_manifest_path(raw_path, base_dir):
    p = Path(raw_path)
    if not p.is_absolute() and base_dir is not None:
        p = Path(base_dir) / p
    # 不追隨最後一層符號連結，僅正規化父目錄，以便 _read_regular_file_strict 能偵測 symlink。
    return str(p.parent.resolve() / p.name)


def _load_verified_manifest(verified_manifest):
    """載入驗過原件清單（檔案路徑或序列），回傳 `(entries, base_dir, manifest_track_rows)`。"""
    if verified_manifest is None:
        return [], None, []

    if isinstance(verified_manifest, (str, Path)):
        mpath = Path(verified_manifest)
        if mpath.is_symlink():
            raise RelayError("state_symlink")
        raw, err = _read_regular_file_strict(mpath, max_bytes=deck.MAX_DECK_BYTES)
        if err is not None or raw is None:
            raise RelayError("verified_manifest_invalid", err or "unreadable")
        try:
            loaded = jsjson.loads(raw)
        except RelayError:
            raise RelayError("verified_manifest_invalid", "json") from None
        if isinstance(loaded, dict):
            extra_keys = set(loaded) - {"schema", "entries"}
            if extra_keys or "entries" not in loaded:
                raise RelayError("verified_manifest_invalid", "keys")
            if "schema" in loaded and loaded["schema"] != VERIFIED_MANIFEST_SCHEMA:
                raise RelayError("verified_manifest_invalid", "schema")
            entries = loaded["entries"]
        elif isinstance(loaded, list):
            entries = loaded
        else:
            raise RelayError("verified_manifest_invalid", "type")
        if not isinstance(entries, list):
            raise RelayError("verified_manifest_invalid", "entries_type")
        resolved_mpath = str(mpath.parent.resolve() / mpath.name)
        track_rows = [{
            "entry_index": -1,
            "role": "manifest",
            "path": resolved_mpath,
            "kind": "file",
            "file_sha256": sha256(raw),
        }]
        return entries, mpath.parent.resolve(), track_rows

    if isinstance(verified_manifest, (list, tuple)):
        return list(verified_manifest), None, []

    raise RelayError("verified_manifest_invalid", "type")


def _load_verified_json_bytes(path, invalid_code):
    """安全讀取並解析 4a/4b JSON 檔，同時回傳原始位元組、物件與 SHA-256（消除兩次讀檔 TOCTOU）。"""
    raw, err = _read_regular_file_strict(path, max_bytes=deck.MAX_DECK_BYTES)
    if err is not None or raw is None:
        if err == "symlink":
            return None, None, None, "deck_symlink"
        if err == "too_large":
            return None, None, None, "deck_too_large"
        if err == "changed":
            return None, None, None, "deck_file_changed_during_check"
        return None, None, None, invalid_code
    try:
        data = jsjson.loads(raw)
    except RelayError as exc:
        if exc.code == "json_utf8":
            return None, None, None, "deck_utf8"
        return None, None, None, invalid_code
    if not isinstance(data, dict) or not well_formed(data):
        return None, None, None, invalid_code
    return raw, data, sha256(raw), None


def _extract_verified_page_layers(pt_data, expected_deck):
    """從已解析之 4b 輸出物件擷取逐頁 `text_layer`（只供核對數字用）並與收件頁比對。"""
    if not isinstance(pt_data, dict):
        return None, "deck_pdftext_invalid"
    raw_pages = pt_data.get("pages")
    if not isinstance(raw_pages, list) or len(raw_pages) != len(expected_deck["pages"]):
        return None, "deck_page_count_mismatch"

    expected_by_num = {p["page_number"]: p for p in expected_deck["pages"]}
    layers = []
    for item in raw_pages:
        if not isinstance(item, dict):
            return None, "deck_pdftext_invalid"
        pnum = item.get("page_number")
        if type(pnum) is not int or pnum not in expected_by_num:
            return None, "deck_page_sequence"
        exp_p = expected_by_num[pnum]
        if (
            item.get("page_text") != exp_p["page_text"]
            or item.get("page_text_sha256") != exp_p["page_text_sha256"]
            or item.get("text_source") != exp_p["text_source"]
        ):
            return None, "deck_page_sha256_mismatch"

        if "text_layer" in item and item["text_layer"] is not None:
            tl = item["text_layer"]
            if not isinstance(tl, dict):
                return None, "deck_pdftext_invalid"
            tl_text = tl.get("text")
            if not isinstance(tl_text, str) or not well_formed(tl_text):
                return None, "deck_pdftext_invalid"
            tl_sha = sha256(tl_text)
            if "sha256" in tl and tl.get("sha256") != tl_sha:
                return None, "deck_pdftext_invalid"
            layers.append((pnum, tl_text, tl_sha))
        else:
            layers.append((pnum, None, None))
    return layers, None


def _ingest_verified_entries(entries, legacy_accepted, base_dir, initial_track_rows):
    """對驗過原件清單逐筆重跑 `deck.ingest_verified`；任何不符直接拒收，絕不降級或信 caller 自稱值。"""
    accepted_verified_raw = []
    accepted_verified_docs = []
    verified_entries_rows = []
    verified_files_rows = list(initial_track_rows)
    verified_page_layers = []
    verified_rejected = []

    def reject_entry(idx, *, filename=None, stock_code=None, doc_date=None, codes=None, duplicate_of=None):
        rec = {
            "entry_index": idx,
            "filename": filename,
            "stock_code": stock_code if isinstance(stock_code, str) else None,
            "doc_date": doc_date if isinstance(doc_date, str) else None,
            "eligible": False,
            "codes": list(codes or ("verified_intake_failed",)),
        }
        if duplicate_of:
            rec["duplicate_of"] = Path(str(duplicate_of)).name
        verified_rejected.append(rec)

    for idx, entry in enumerate(entries):
        if not isinstance(entry, dict):
            reject_entry(idx, codes=["verified_entry_invalid"])
            continue

        raw_pdf = entry.get("pdf_path")
        raw_pt = entry.get("pdftext_path")
        raw_fr = entry.get("fetch_receipt_path")
        raw_code = entry.get("stock_code")
        raw_company = entry.get("company_name")
        raw_date = entry.get("doc_date")

        pdf_name = Path(raw_pdf).name if isinstance(raw_pdf, str) and raw_pdf.strip() else None
        pre_codes = []
        if not isinstance(raw_pdf, str) or not raw_pdf.strip():
            pre_codes.append("verified_entry_missing_path")
        if not isinstance(raw_pt, str) or not raw_pt.strip():
            pre_codes.append("verified_entry_missing_path")
        if not isinstance(raw_fr, str) or not raw_fr.strip():
            pre_codes.append("verified_entry_missing_path")
        if not isinstance(raw_code, str) or not TW_CODE.match(raw_code):
            pre_codes.append("deck_missing_stock_code")
        if not isinstance(raw_company, str) or not deck.normalize_company_name(raw_company):
            pre_codes.append("deck_missing_company_name")
        if not is_iso_date(raw_date):
            pre_codes.append("deck_missing_date")

        if pre_codes:
            dedup_codes = []
            for c in pre_codes:
                if c not in dedup_codes:
                    dedup_codes.append(c)
            reject_entry(idx, filename=pdf_name, stock_code=raw_code, doc_date=raw_date, codes=dedup_codes)
            continue

        pdf_p = _resolve_manifest_path(raw_pdf.strip(), base_dir)
        pt_p = _resolve_manifest_path(raw_pt.strip(), base_dir)
        fr_p = _resolve_manifest_path(raw_fr.strip(), base_dir)

        _pt_raw, pt_data, pt_sha, pt_load_err = _load_verified_json_bytes(pt_p, "deck_pdftext_invalid")
        _fr_raw, fr_data, fr_sha, fr_load_err = _load_verified_json_bytes(fr_p, "deck_fetch_receipt_invalid")
        if pt_load_err is not None or fr_load_err is not None:
            pre_load_codes = [c for c in (pt_load_err, fr_load_err) if c is not None]
            reject_entry(idx, filename=pdf_name, stock_code=raw_code, doc_date=raw_date, codes=pre_load_codes)
            continue

        res = deck.ingest_verified(
            pdf_p,
            pt_data,
            fr_data,
            company_name=raw_company,
            stock_code=raw_code,
            doc_date=raw_date,
            existing_decks=accepted_verified_raw + list(legacy_accepted),
        )
        if (
            not res.get("ok")
            or not isinstance(res.get("deck"), dict)
            or res["deck"].get("intake_source") != "verified"
            or res["deck"].get("original") != "verified"
            or res["deck"].get("eligible") is not True
        ):
            reject_entry(
                idx,
                filename=res.get("filename") or pdf_name,
                stock_code=raw_code,
                doc_date=raw_date,
                codes=res.get("codes") or ["verified_intake_failed"],
                duplicate_of=res.get("duplicate_of"),
            )
            continue

        d = res["deck"]
        pdf_raw, pdf_err = _read_regular_file_strict(pdf_p, max_bytes=deck.MAX_PDF_BYTES)
        if pdf_err is not None or pdf_raw is None:
            reject_entry(
                idx,
                filename=d["filename"],
                stock_code=d["stock_code"],
                doc_date=d["doc_date"],
                codes=["deck_file_changed_during_check"],
            )
            continue

        pdf_sha = sha256(pdf_raw)
        if pdf_sha != d["original_sha256"]:
            reject_entry(
                idx,
                filename=d["filename"],
                stock_code=d["stock_code"],
                doc_date=d["doc_date"],
                codes=["deck_file_changed_during_check"],
            )
            continue

        layers, layer_err = _extract_verified_page_layers(pt_data, d)
        if layer_err is not None:
            reject_entry(
                idx,
                filename=d["filename"],
                stock_code=d["stock_code"],
                doc_date=d["doc_date"],
                codes=[layer_err],
            )
            continue

        search_doc_id = f"verified:{d['doc_id']}"
        indexed_doc = dict(d, doc_id=search_doc_id, intake_source="verified")
        accepted_verified_raw.append(d)
        accepted_verified_docs.append(indexed_doc)
        verified_entries_rows.append({
            "entry_index": idx,
            "doc_id": search_doc_id,
            "stock_code": d["stock_code"],
            "company_name": d["company_name"],
            "doc_date": d["doc_date"],
            "pdf_path": pdf_p,
            "pdftext_path": pt_p,
            "fetch_receipt_path": fr_p,
            "pdf_sha256": pdf_sha,
            "pdftext_sha256": pt_sha,
            "fetch_receipt_sha256": fr_sha,
        })
        verified_files_rows.extend([
            {"entry_index": idx, "role": "pdf", "path": pdf_p, "kind": "file", "file_sha256": pdf_sha},
            {"entry_index": idx, "role": "pdftext", "path": pt_p, "kind": "file", "file_sha256": pt_sha},
            {"entry_index": idx, "role": "fetch_receipt", "path": fr_p, "kind": "file", "file_sha256": fr_sha},
        ])
        for pnum, tl_text, tl_sha in layers:
            verified_page_layers.append({
                "doc_id": search_doc_id,
                "page_number": pnum,
                "text_layer_text": tl_text,
                "text_layer_sha256": tl_sha,
            })

    return (
        accepted_verified_docs,
        verified_entries_rows,
        verified_files_rows,
        verified_page_layers,
        verified_rejected,
    )


def _compute_index_summary(doc_rows):
    """依文件內容與分詞結果算確定性指紋，不含任何本機路徑或 SQLite 位元組。"""
    ordered = sorted(doc_rows, key=lambda r: (r["doc_id"], r["filename"]))
    corpus_sha256 = jsjson.fingerprint({
        "schema": CORPUS_SCHEMA,
        "docs": [r["doc_corpus_sha256"] for r in ordered],
    })
    index_sha256 = jsjson.fingerprint({
        "schema": INDEX_SCHEMA,
        "tokenizer_version": TOKENIZER_VERSION,
        "terms_version": TERMS_VERSION,
        "corpus_sha256": corpus_sha256,
        "docs": [r["doc_index_sha256"] for r in ordered],
    })
    return {
        "index_sha256": index_sha256,
        "corpus_sha256": corpus_sha256,
        "doc_count": len(ordered),
        "page_count": sum(int(r["page_count"]) for r in ordered),
        "terms_version": TERMS_VERSION,
    }


def _doc_corpus_fingerprint(doc):
    return jsjson.fingerprint({
        "doc_id": doc["doc_id"],
        "filename": doc["filename"],
        "stock_code": doc["stock_code"],
        "company_name": doc["company_name"],
        "doc_date": doc["doc_date"],
        "file_sha256": doc["file_sha256"],
        "original_sha256": doc["original_sha256"],
        "page_count": doc["page_count"],
        "original": doc["original"],
        "eligible": bool(doc["eligible"]),
    })


def _page_fingerprint_entry(page, *, doc_id, stock_code, company_name, doc_date, original, eligible, tokens_sha):
    return {
        "doc_id": doc_id,
        "stock_code": stock_code,
        "company_name": company_name,
        "doc_date": doc_date,
        "page_number": page["page_number"],
        "page_title": page["page_title"],
        "page_text_sha256": page["page_text_sha256"],
        "original": original,
        "eligible": bool(eligible),
        "text_source": page["text_source"],
        "tokens_sha256": tokens_sha,
    }


def _prepare_documents(accepted):
    doc_rows = []
    page_rows = []
    seen_ids = set()
    for d in sorted(accepted, key=lambda item: (item["doc_id"], item["filename"])):
        if d["doc_id"] in seen_ids:
            raise RelayError("index_duplicate_doc_id", d["doc_id"])
        seen_ids.add(d["doc_id"])

        intake_source = d.get("intake_source", "legacy")
        if intake_source == "legacy":
            if d["original"] != "not_on_hand" or d["eligible"] is not False:
                raise RelayError("legacy_eligible_forbidden", d["doc_id"])
        elif intake_source == "verified":
            if d["original"] != "verified" or d["eligible"] is not True or not d["doc_id"].startswith("verified:"):
                raise RelayError("verified_intake_invalid", d["doc_id"])
        else:
            raise RelayError("intake_source_invalid", str(intake_source))

        doc_corpus_sha = _doc_corpus_fingerprint(d)
        page_fingerprints = []
        for p in sorted(d["pages"], key=lambda item: item["page_number"]):
            title_tokens, title_chars = tokenize_text(p["page_title"])
            body_tokens, body_chars = tokenize_text(p["page_text"])
            tokens_sha = sha256("\n".join((title_tokens, body_tokens, title_chars, body_chars)))
            page_fingerprints.append(_page_fingerprint_entry(
                p,
                doc_id=d["doc_id"],
                stock_code=d["stock_code"],
                company_name=d["company_name"],
                doc_date=d["doc_date"],
                original=d["original"],
                eligible=d["eligible"],
                tokens_sha=tokens_sha,
            ))
            page_rows.append({
                "doc_id": d["doc_id"],
                "stock_code": d["stock_code"],
                "company_name": d["company_name"],
                "doc_date": d["doc_date"],
                "page_number": p["page_number"],
                "page_title": p["page_title"],
                "page_text": p["page_text"],
                "page_text_sha256": p["page_text_sha256"],
                "original": d["original"],
                "eligible": 1 if d["eligible"] else 0,
                "text_source": p["text_source"],
                "title_tokens": title_tokens,
                "body_tokens": body_tokens,
                "title_chars": title_chars,
                "body_chars": body_chars,
            })
        doc_index_sha = jsjson.fingerprint({
            "doc_corpus_sha256": doc_corpus_sha,
            "pages": page_fingerprints,
        })
        doc_rows.append({
            "doc_id": d["doc_id"],
            "filename": d["filename"],
            "stock_code": d["stock_code"],
            "company_name": d["company_name"],
            "doc_date": d["doc_date"],
            "file_sha256": d["file_sha256"],
            "original_sha256": d["original_sha256"],
            "original": d["original"],
            "eligible": 1 if d["eligible"] else 0,
            "intake_source": intake_source,
            "page_count": d["page_count"],
            "doc_corpus_sha256": doc_corpus_sha,
            "doc_index_sha256": doc_index_sha,
        })
    return doc_rows, page_rows


def _compute_fts_shadow_sha256(conn):
    """計算 FTS5 shadow tables 的確定性指紋，偵測直接改 FTS5 底表之竄改。"""
    data_rows = [
        [r[0], r[1]]
        for r in conn.execute("SELECT id, hex(block) FROM pages_fts_data ORDER BY id ASC").fetchall()
    ]
    idx_rows = [
        [r[0], r[1], r[2]]
        for r in conn.execute("SELECT hex(segid), hex(term), hex(pgno) FROM pages_fts_idx ORDER BY 1 ASC, 2 ASC, 3 ASC").fetchall()
    ]
    docsize_rows = [
        [r[0], r[1]]
        for r in conn.execute("SELECT id, hex(sz) FROM pages_fts_docsize ORDER BY id ASC").fetchall()
    ]
    config_rows = [
        [r[0], r[1]]
        for r in conn.execute("SELECT k, v FROM pages_fts_config ORDER BY k ASC").fetchall()
    ]
    return jsjson.fingerprint({
        "data": data_rows,
        "idx": idx_rows,
        "docsize": docsize_rows,
        "config": config_rows,
    })


def _compute_corpus_manifest_sha256(manifest_rows):
    ordered = sorted(manifest_rows, key=lambda r: r["filename"])
    return jsjson.fingerprint([
        [r["filename"], r["kind"], r["file_sha256"]]
        for r in ordered
    ])


def _compute_verified_files_sha256(entries_rows, files_rows):
    e_ordered = sorted(entries_rows, key=lambda r: r["entry_index"])
    f_ordered = sorted(files_rows, key=lambda r: (r["entry_index"], r["role"], r["path"]))
    return jsjson.fingerprint({
        "entries": [
            [
                r["entry_index"],
                r["doc_id"],
                r["stock_code"],
                r["company_name"],
                r["doc_date"],
                r["pdf_path"],
                r["pdftext_path"],
                r["fetch_receipt_path"],
                r["pdf_sha256"],
                r["pdftext_sha256"],
                r["fetch_receipt_sha256"],
            ]
            for r in e_ordered
        ],
        "files": [
            [r["entry_index"], r["role"], r["path"], r["kind"], r["file_sha256"]]
            for r in f_ordered
        ],
    })


def _compute_verified_layers_sha256(layer_rows):
    ordered = sorted(layer_rows, key=lambda r: (r["doc_id"], r["page_number"]))
    return jsjson.fingerprint([
        [r["doc_id"], r["page_number"], r["text_layer_sha256"]]
        for r in ordered
    ])


def _write_sqlite_index(
    conn,
    manifest,
    doc_rows,
    page_rows,
    summary,
    *,
    verified_entries_rows=(),
    verified_files_rows=(),
    verified_page_layers=(),
):
    conn.execute("PRAGMA journal_mode = DELETE")
    conn.execute("PRAGMA synchronous = FULL")
    conn.execute("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    conn.execute(
        "CREATE TABLE corpus_manifest (filename TEXT PRIMARY KEY, kind TEXT NOT NULL, file_sha256 TEXT)"
    )
    conn.execute(
        "CREATE TABLE documents ("
        "doc_id TEXT PRIMARY KEY, filename TEXT NOT NULL, stock_code TEXT NOT NULL, "
        "company_name TEXT NOT NULL, doc_date TEXT NOT NULL, file_sha256 TEXT NOT NULL, "
        "original_sha256 TEXT NOT NULL, original TEXT NOT NULL, eligible INTEGER NOT NULL, "
        "intake_source TEXT NOT NULL, page_count INTEGER NOT NULL, "
        "doc_corpus_sha256 TEXT NOT NULL, doc_index_sha256 TEXT NOT NULL)"
    )
    conn.execute("CREATE INDEX idx_documents_stock_date ON documents(stock_code, doc_date)")
    conn.execute(
        "CREATE TABLE pages ("
        "page_id INTEGER PRIMARY KEY, doc_id TEXT NOT NULL, stock_code TEXT NOT NULL, "
        "company_name TEXT NOT NULL, doc_date TEXT NOT NULL, page_number INTEGER NOT NULL, "
        "page_title TEXT NOT NULL, page_text TEXT NOT NULL, page_text_sha256 TEXT NOT NULL, "
        "original TEXT NOT NULL, eligible INTEGER NOT NULL, text_source TEXT NOT NULL, "
        "title_tokens TEXT NOT NULL, body_tokens TEXT NOT NULL, "
        "title_chars TEXT NOT NULL, body_chars TEXT NOT NULL, "
        "UNIQUE(doc_id, page_number))"
    )
    conn.execute("CREATE INDEX idx_pages_stock_date ON pages(stock_code, doc_date)")
    conn.execute(
        "CREATE TABLE verified_entries ("
        "entry_index INTEGER PRIMARY KEY, doc_id TEXT NOT NULL UNIQUE, stock_code TEXT NOT NULL, "
        "company_name TEXT NOT NULL, doc_date TEXT NOT NULL, pdf_path TEXT NOT NULL, "
        "pdftext_path TEXT NOT NULL, fetch_receipt_path TEXT NOT NULL, "
        "pdf_sha256 TEXT NOT NULL, pdftext_sha256 TEXT NOT NULL, fetch_receipt_sha256 TEXT NOT NULL)"
    )
    conn.execute(
        "CREATE TABLE verified_files ("
        "file_id INTEGER PRIMARY KEY, entry_index INTEGER NOT NULL, role TEXT NOT NULL, "
        "path TEXT NOT NULL, kind TEXT NOT NULL, file_sha256 TEXT)"
    )
    conn.execute(
        "CREATE TABLE verified_page_layers ("
        "doc_id TEXT NOT NULL, page_number INTEGER NOT NULL, "
        "text_layer_text TEXT, text_layer_sha256 TEXT, PRIMARY KEY (doc_id, page_number))"
    )
    conn.execute(
        "CREATE VIRTUAL TABLE pages_fts USING fts5("
        "title_tokens, body_tokens, title_chars, body_chars, "
        "tokenize='unicode61 remove_diacritics 0')"
    )

    conn.executemany(
        "INSERT INTO corpus_manifest (filename, kind, file_sha256) VALUES (?, ?, ?)",
        [(m["filename"], m["kind"], m["file_sha256"]) for m in manifest],
    )
    conn.executemany(
        "INSERT INTO documents ("
        "doc_id, filename, stock_code, company_name, doc_date, file_sha256, "
        "original_sha256, original, eligible, intake_source, page_count, "
        "doc_corpus_sha256, doc_index_sha256"
        ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                d["doc_id"], d["filename"], d["stock_code"], d["company_name"], d["doc_date"],
                d["file_sha256"], d["original_sha256"], d["original"], d["eligible"],
                d["intake_source"], d["page_count"], d["doc_corpus_sha256"], d["doc_index_sha256"],
            )
            for d in doc_rows
        ],
    )
    conn.executemany(
        "INSERT INTO pages ("
        "doc_id, stock_code, company_name, doc_date, page_number, page_title, "
        "page_text, page_text_sha256, original, eligible, text_source, "
        "title_tokens, body_tokens, title_chars, body_chars"
        ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                p["doc_id"], p["stock_code"], p["company_name"], p["doc_date"],
                p["page_number"], p["page_title"], p["page_text"], p["page_text_sha256"],
                p["original"], p["eligible"], p["text_source"],
                p["title_tokens"], p["body_tokens"], p["title_chars"], p["body_chars"],
            )
            for p in page_rows
        ],
    )
    conn.execute(
        "INSERT INTO pages_fts(rowid, title_tokens, body_tokens, title_chars, body_chars) "
        "SELECT page_id, title_tokens, body_tokens, title_chars, body_chars FROM pages ORDER BY page_id ASC"
    )
    conn.executemany(
        "INSERT INTO verified_entries ("
        "entry_index, doc_id, stock_code, company_name, doc_date, pdf_path, "
        "pdftext_path, fetch_receipt_path, pdf_sha256, pdftext_sha256, fetch_receipt_sha256"
        ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                v["entry_index"], v["doc_id"], v["stock_code"], v["company_name"], v["doc_date"],
                v["pdf_path"], v["pdftext_path"], v["fetch_receipt_path"],
                v["pdf_sha256"], v["pdftext_sha256"], v["fetch_receipt_sha256"],
            )
            for v in verified_entries_rows
        ],
    )
    conn.executemany(
        "INSERT INTO verified_files (entry_index, role, path, kind, file_sha256) VALUES (?, ?, ?, ?, ?)",
        [
            (f["entry_index"], f["role"], f["path"], f["kind"], f["file_sha256"])
            for f in verified_files_rows
        ],
    )
    conn.executemany(
        "INSERT INTO verified_page_layers (doc_id, page_number, text_layer_text, text_layer_sha256) "
        "VALUES (?, ?, ?, ?)",
        [
            (l["doc_id"], l["page_number"], l["text_layer_text"], l["text_layer_sha256"])
            for l in verified_page_layers
        ],
    )

    conn.commit()
    fts_shadow_sha256 = _compute_fts_shadow_sha256(conn)
    corpus_manifest_sha256 = _compute_corpus_manifest_sha256(manifest)
    verified_files_sha256 = _compute_verified_files_sha256(verified_entries_rows, verified_files_rows)
    verified_layers_sha256 = _compute_verified_layers_sha256(verified_page_layers)

    meta_rows = [
        ("schema", INDEX_SCHEMA),
        ("db_format_version", DB_FORMAT_VERSION),
        ("deck_schema", deck.SCHEMA),
        ("tokenizer_version", TOKENIZER_VERSION),
        ("terms_version", TERMS_VERSION),
        ("ranking_version", RANKING_VERSION),
        ("corpus_sha256", summary["corpus_sha256"]),
        ("index_sha256", summary["index_sha256"]),
        ("doc_count", str(summary["doc_count"])),
        ("page_count", str(summary["page_count"])),
        ("fts_shadow_sha256", fts_shadow_sha256),
        ("corpus_manifest_sha256", corpus_manifest_sha256),
        ("verified_files_sha256", verified_files_sha256),
        ("verified_layers_sha256", verified_layers_sha256),
    ]
    conn.executemany("INSERT INTO meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()


def build_index(corpus_dir, index_dir=DEFAULT_INDEX_DIR, *, verified_manifest=None):
    """由 `deck.ingest_dir` 與選填驗過原件清單建整頁檢索索引；先寫暫存檔再原子換名。"""
    ensure_fts5()
    manifest = _scan_corpus_manifest(corpus_dir)
    corpus_resolved = Path(corpus_dir).resolve()
    index_path = Path(index_dir)
    if index_path.is_symlink():
        raise RelayError("state_symlink")
    if index_path.resolve().is_relative_to(corpus_resolved):
        raise RelayError("index_dir_invalid", "index_dir_inside_corpus")

    entries, base_dir, initial_track_rows = _load_verified_manifest(verified_manifest)
    out_dir = safe_dir(index_dir)

    ingested = deck.ingest_dir(corpus_dir)
    verified_docs = []
    verified_entries_rows = []
    verified_files_rows = list(initial_track_rows)
    verified_page_layers = []
    verified_rejected = []
    if verified_manifest is not None:
        (
            verified_docs,
            verified_entries_rows,
            verified_files_rows,
            verified_page_layers,
            verified_rejected,
        ) = _ingest_verified_entries(entries, ingested["accepted"], base_dir, initial_track_rows)

    all_accepted = list(ingested["accepted"]) + verified_docs
    doc_rows, page_rows = _prepare_documents(all_accepted)
    summary = _compute_index_summary(doc_rows)

    target = out_dir / INDEX_FILENAME
    if target.is_symlink():
        raise RelayError("state_symlink")

    with locked(out_dir, "deck-search"):
        fd, temp_name = tempfile.mkstemp(prefix=".tmp-deck-search-", suffix=".sqlite3", dir=str(out_dir))
        os.close(fd)
        temp_path = Path(temp_name)
        conn = None
        try:
            conn = sqlite3.connect(str(temp_path))
            _write_sqlite_index(
                conn,
                manifest,
                doc_rows,
                page_rows,
                summary,
                verified_entries_rows=verified_entries_rows,
                verified_files_rows=verified_files_rows,
                verified_page_layers=verified_page_layers,
            )
            conn.close()
            conn = None

            sync_fd = os.open(str(temp_path), os.O_RDONLY)
            try:
                os.fsync(sync_fd)
            finally:
                os.close(sync_fd)
            os.chmod(temp_path, 0o600)
            os.replace(temp_path, target)
        except BaseException:
            if conn is not None:
                with contextlib.suppress(sqlite3.Error):
                    conn.close()
            for suffix in ("", "-journal", "-wal", "-shm"):
                with contextlib.suppress(OSError):
                    os.unlink(str(temp_path) + suffix)
            raise

    result = {
        "schema": BUILD_SCHEMA,
        "index": summary,
        "intake": {
            "accepted_count": ingested["accepted_count"],
            "rejected_count": ingested["rejected_count"],
            "skipped_index_count": ingested["skipped_index_count"],
        },
    }
    if verified_manifest is not None:
        result["verified_intake"] = {
            "requested_count": len(entries),
            "accepted_count": len(verified_docs),
            "rejected_count": len(verified_rejected),
            "rejected": verified_rejected,
        }
    return result


def _verify_index_integrity(conn, meta):
    """重算文件、全部頁列（含截止日後）、Fts5 表與已驗原件中介表指紋；不符即拒。"""
    all_docs = [
        dict(row)
        for row in conn.execute(
            "SELECT doc_id, filename, stock_code, company_name, doc_date, file_sha256, "
            "original_sha256, original, eligible, intake_source, page_count, "
            "doc_corpus_sha256, doc_index_sha256 "
            "FROM documents ORDER BY doc_id ASC, filename ASC"
        ).fetchall()
    ]
    doc_by_id = {}
    for doc in all_docs:
        for k in (
            "doc_id", "filename", "stock_code", "company_name", "doc_date",
            "file_sha256", "original_sha256", "original", "intake_source",
            "doc_corpus_sha256", "doc_index_sha256",
        ):
            if not isinstance(doc[k], str):
                raise RelayError("index_tampered", "column_type")
        if type(doc["eligible"]) is not int or type(doc["page_count"]) is not int:
            raise RelayError("index_tampered", "column_type")
        if doc["eligible"] not in (0, 1):
            raise RelayError("index_tampered", "doc_eligible_value")
        if doc["intake_source"] == "legacy":
            if doc["eligible"] != 0 or doc["original"] != "not_on_hand":
                raise RelayError("index_tampered", "legacy_eligible_invariant")
        elif doc["intake_source"] == "verified":
            if doc["eligible"] != 1 or doc["original"] != "verified" or not doc["doc_id"].startswith("verified:"):
                raise RelayError("index_tampered", "verified_eligible_invariant")
        else:
            raise RelayError("index_tampered", "intake_source")

        if _doc_corpus_fingerprint(doc) != doc["doc_corpus_sha256"]:
            raise RelayError("index_tampered", "doc_corpus_sha256")
        doc_by_id[doc["doc_id"]] = doc

    expected = _compute_index_summary(all_docs)
    if (
        meta.get("index_sha256") != expected["index_sha256"]
        or meta.get("corpus_sha256") != expected["corpus_sha256"]
        or meta.get("doc_count") != str(expected["doc_count"])
        or meta.get("page_count") != str(expected["page_count"])
    ):
        raise RelayError("index_tampered", "index_summary")

    all_pages = [
        dict(row)
        for row in conn.execute(
            "SELECT page_id, doc_id, stock_code, company_name, doc_date, page_number, "
            "page_title, page_text, page_text_sha256, original, eligible, text_source, "
            "title_tokens, body_tokens, title_chars, body_chars "
            "FROM pages ORDER BY page_id ASC"
        ).fetchall()
    ]
    if len(all_pages) != expected["page_count"]:
        raise RelayError("index_tampered", "page_count")

    pages_by_doc = {doc_id: [] for doc_id in doc_by_id}
    page_rows_by_id = {}
    for page in all_pages:
        for k in (
            "doc_id", "stock_code", "company_name", "doc_date", "page_title",
            "page_text", "page_text_sha256", "original", "text_source",
            "title_tokens", "body_tokens", "title_chars", "body_chars",
        ):
            if not isinstance(page[k], str):
                raise RelayError("index_tampered", "column_type")
        if type(page["page_id"]) is not int or type(page["page_number"]) is not int or type(page["eligible"]) is not int:
            raise RelayError("index_tampered", "column_type")
        doc = doc_by_id.get(page["doc_id"])
        if doc is None:
            raise RelayError("index_tampered", "orphan_page")
        if page["eligible"] not in (0, 1):
            raise RelayError("index_tampered", "page_eligible_value")
        if (
            page["stock_code"] != doc["stock_code"]
            or page["company_name"] != doc["company_name"]
            or page["doc_date"] != doc["doc_date"]
            or page["original"] != doc["original"]
            or page["eligible"] != doc["eligible"]
        ):
            raise RelayError("index_tampered", "page_doc_mismatch")
        if sha256(page["page_text"]) != page["page_text_sha256"]:
            raise RelayError("index_tampered", "page_text_sha256")

        exp_tt, exp_tc = tokenize_text(page["page_title"])
        exp_bt, exp_bc = tokenize_text(page["page_text"])
        if (
            page["title_tokens"] != exp_tt
            or page["body_tokens"] != exp_bt
            or page["title_chars"] != exp_tc
            or page["body_chars"] != exp_bc
        ):
            raise RelayError("index_tampered", "page_tokens")

        tokens_sha = sha256("\n".join((exp_tt, exp_bt, exp_tc, exp_bc)))
        fp_entry = _page_fingerprint_entry(
            page,
            doc_id=doc["doc_id"],
            stock_code=doc["stock_code"],
            company_name=doc["company_name"],
            doc_date=doc["doc_date"],
            original=doc["original"],
            eligible=bool(doc["eligible"]),
            tokens_sha=tokens_sha,
        )
        pages_by_doc[doc["doc_id"]].append((page["page_number"], fp_entry))
        page_rows_by_id[page["page_id"]] = page

    for doc_id, doc in doc_by_id.items():
        items = sorted(pages_by_doc[doc_id], key=lambda item: item[0])
        if len(items) != doc["page_count"]:
            raise RelayError("index_tampered", "doc_page_count")
        if [pnum for pnum, _ in items] != list(range(1, doc["page_count"] + 1)):
            raise RelayError("index_tampered", "doc_page_sequence")
        recomputed_doc_index_sha = jsjson.fingerprint({
            "doc_corpus_sha256": doc["doc_corpus_sha256"],
            "pages": [fp for _, fp in items],
        })
        if recomputed_doc_index_sha != doc["doc_index_sha256"]:
            raise RelayError("index_tampered", "doc_index_sha256")

    fts_rows = conn.execute(
        "SELECT rowid, title_tokens, body_tokens, title_chars, body_chars "
        "FROM pages_fts ORDER BY rowid ASC"
    ).fetchall()
    if len(fts_rows) != len(all_pages):
        raise RelayError("index_tampered", "fts_row_count")
    for fts_row in fts_rows:
        if type(fts_row["rowid"]) is not int:
            raise RelayError("index_tampered", "column_type")
        for k in ("title_tokens", "body_tokens", "title_chars", "body_chars"):
            if not isinstance(fts_row[k], str):
                raise RelayError("index_tampered", "column_type")
        page = page_rows_by_id.get(fts_row["rowid"])
        if page is None:
            raise RelayError("index_tampered", "fts_rowid")
        if (
            fts_row["title_tokens"] != page["title_tokens"]
            or fts_row["body_tokens"] != page["body_tokens"]
            or fts_row["title_chars"] != page["title_chars"]
            or fts_row["body_chars"] != page["body_chars"]
        ):
            raise RelayError("index_tampered", "fts_content")
    if _compute_fts_shadow_sha256(conn) != meta.get("fts_shadow_sha256"):
        raise RelayError("index_tampered", "fts_shadow")

    manifest_rows = [
        dict(row)
        for row in conn.execute("SELECT filename, kind, file_sha256 FROM corpus_manifest ORDER BY filename ASC").fetchall()
    ]
    for mr in manifest_rows:
        if not isinstance(mr["filename"], str) or not isinstance(mr["kind"], str):
            raise RelayError("index_tampered", "column_type")
        if mr["file_sha256"] is not None and not isinstance(mr["file_sha256"], str):
            raise RelayError("index_tampered", "column_type")
    if _compute_corpus_manifest_sha256(manifest_rows) != meta.get("corpus_manifest_sha256"):
        raise RelayError("index_tampered", "corpus_manifest")

    ve_rows = [
        dict(row)
        for row in conn.execute(
            "SELECT entry_index, doc_id, stock_code, company_name, doc_date, pdf_path, "
            "pdftext_path, fetch_receipt_path, pdf_sha256, pdftext_sha256, fetch_receipt_sha256 "
            "FROM verified_entries ORDER BY entry_index ASC"
        ).fetchall()
    ]
    for ve in ve_rows:
        if type(ve["entry_index"]) is not int:
            raise RelayError("index_tampered", "column_type")
        for k in (
            "doc_id", "stock_code", "company_name", "doc_date", "pdf_path",
            "pdftext_path", "fetch_receipt_path", "pdf_sha256", "pdftext_sha256", "fetch_receipt_sha256",
        ):
            if not isinstance(ve[k], str):
                raise RelayError("index_tampered", "column_type")
    vf_rows = [
        dict(row)
        for row in conn.execute(
            "SELECT entry_index, role, path, kind, file_sha256 FROM verified_files ORDER BY file_id ASC"
        ).fetchall()
    ]
    for vf in vf_rows:
        if type(vf["entry_index"]) is not int:
            raise RelayError("index_tampered", "column_type")
        for k in ("role", "path", "kind"):
            if not isinstance(vf[k], str):
                raise RelayError("index_tampered", "column_type")
        if vf["file_sha256"] is not None and not isinstance(vf["file_sha256"], str):
            raise RelayError("index_tampered", "column_type")
    if _compute_verified_files_sha256(ve_rows, vf_rows) != meta.get("verified_files_sha256"):
        raise RelayError("index_tampered", "verified_files")

    verified_doc_ids = {d["doc_id"] for d in all_docs if d["intake_source"] == "verified"}
    ve_by_id = {v["doc_id"]: v for v in ve_rows}
    if set(ve_by_id) != verified_doc_ids:
        raise RelayError("index_tampered", "verified_entries_mismatch")
    for doc_id, ve in ve_by_id.items():
        doc = doc_by_id[doc_id]
        if (
            ve["pdf_sha256"] != doc["original_sha256"]
            or ve["stock_code"] != doc["stock_code"]
            or ve["company_name"] != doc["company_name"]
            or ve["doc_date"] != doc["doc_date"]
        ):
            raise RelayError("index_tampered", "verified_entry_doc_mismatch")

    vl_rows = [
        dict(row)
        for row in conn.execute(
            "SELECT doc_id, page_number, text_layer_text, text_layer_sha256 "
            "FROM verified_page_layers ORDER BY doc_id ASC, page_number ASC"
        ).fetchall()
    ]
    for vl in vl_rows:
        if not isinstance(vl["doc_id"], str) or type(vl["page_number"]) is not int:
            raise RelayError("index_tampered", "column_type")
        if vl["doc_id"] not in verified_doc_ids:
            raise RelayError("index_tampered", "verified_layer_orphan")
        if vl["text_layer_text"] is None:
            if vl["text_layer_sha256"] is not None:
                raise RelayError("index_tampered", "verified_layer_sha256")
        elif not isinstance(vl["text_layer_text"], str) or not isinstance(vl["text_layer_sha256"], str):
            raise RelayError("index_tampered", "column_type")
        elif sha256(vl["text_layer_text"]) != vl["text_layer_sha256"]:
            raise RelayError("index_tampered", "verified_layer_sha256")
    if _compute_verified_layers_sha256(vl_rows) != meta.get("verified_layers_sha256"):
        raise RelayError("index_tampered", "verified_layers")


def _open_verified_index(index_dir, corpus_dir):
    root = Path(index_dir)
    if root.is_symlink() or not root.is_dir():
        raise RelayError("index_missing")
    target = root / INDEX_FILENAME
    if target.is_symlink():
        raise RelayError("state_symlink")
    if not target.is_file():
        raise RelayError("index_missing")

    uri = f"file:{quote(str(target.resolve()))}?mode=ro"
    try:
        conn = sqlite3.connect(uri, uri=True)
        conn.row_factory = sqlite3.Row
    except sqlite3.Error:
        raise RelayError("index_corrupted") from None

    try:
        meta_rows = conn.execute("SELECT key, value FROM meta").fetchall()
        meta = {row["key"]: row["value"] for row in meta_rows}
        if (
            meta.get("schema") != INDEX_SCHEMA
            or meta.get("db_format_version") != DB_FORMAT_VERSION
            or meta.get("deck_schema") != deck.SCHEMA
            or meta.get("tokenizer_version") != TOKENIZER_VERSION
            or meta.get("terms_version") != TERMS_VERSION
            or meta.get("ranking_version") != RANKING_VERSION
        ):
            raise RelayError("index_schema_invalid")

        _verify_index_integrity(conn, meta)
        _verify_corpus_freshness(conn, corpus_dir)
        _verify_verified_files_freshness(conn)
        return conn
    except sqlite3.Error:
        conn.close()
        raise RelayError("index_corrupted") from None
    except BaseException:
        conn.close()
        raise


def _validate_cutoff(cutoff):
    if cutoff is None:
        raise RelayError("cutoff_required")
    if not isinstance(cutoff, str) or not is_iso_date(cutoff):
        raise RelayError("cutoff_invalid")


def _validate_stock_code(stock_code):
    if not isinstance(stock_code, str) or not TW_CODE.match(stock_code):
        raise RelayError("stock_code_invalid")


def _validate_field(field):
    if not isinstance(field, str) or field not in VALID_FIELDS:
        raise RelayError("field_invalid")


def _validate_limit(limit):
    if type(limit) is not int or not 1 <= limit <= MAX_LIMIT:
        raise RelayError("limit_invalid")


def _validate_per_doc_limit(per_doc_limit):
    if type(per_doc_limit) is not int or not 1 <= per_doc_limit <= MAX_PER_DOC_LIMIT:
        raise RelayError("per_doc_limit_invalid")


def _validate_eligible_only(eligible_only):
    if type(eligible_only) is not bool:
        raise RelayError("eligible_only_invalid")


def _validate_search_schema(schema):
    if not isinstance(schema, str) or schema not in VALID_SEARCH_SCHEMAS:
        raise RelayError("schema_invalid")


def _normalize_extra_terms(extra_terms):
    if extra_terms is None:
        return []
    if isinstance(extra_terms, (str, bytes)) or not hasattr(extra_terms, "__iter__"):
        raise RelayError("terms_invalid")
    out = []
    for raw in extra_terms:
        if not isinstance(raw, str) or not well_formed(raw):
            raise RelayError("terms_invalid")
        cleaned = raw.strip()
        if cleaned:
            out.append(cleaned)
    if len(out) > MAX_EXTRA_TERMS:
        raise RelayError("terms_too_many")
    return out


def _normalize_find_terms(terms):
    if terms is None:
        raise RelayError("terms_required")
    if isinstance(terms, (str, bytes)) or not hasattr(terms, "__iter__"):
        raise RelayError("terms_invalid")
    out = []
    for raw in terms:
        if not isinstance(raw, str) or not well_formed(raw):
            raise RelayError("terms_invalid")
        cleaned = raw.strip()
        if cleaned:
            out.append(cleaned)
    out = _dedup_terms(out)
    if not out:
        raise RelayError("terms_required")
    if len(out) > MAX_FIND_TERMS:
        raise RelayError("terms_too_many")
    return out


def _dedup_terms(terms):
    out = []
    seen = set()
    for t in terms:
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out


def _compile_terms(terms):
    compiled = []
    seen_clauses = set()
    fts_clauses = []
    for term in terms:
        spec = compile_query_term(term)
        if spec is None:
            continue
        target, token_tuple, clause = spec
        compiled.append((term, target, token_tuple))
        if clause not in seen_clauses:
            seen_clauses.add(clause)
            fts_clauses.append(clause)
    return compiled, fts_clauses


def _run_scoped_fts(scoped_pages, fts_clauses):
    """只把截止日以前之頁放進記憶體 FTS5 計分，避免被排除文件影響 BM25 IDF。"""
    mem = sqlite3.connect(":memory:")
    try:
        mem.execute(
            "CREATE VIRTUAL TABLE scope_fts USING fts5("
            "title_tokens, body_tokens, title_chars, body_chars, "
            "tokenize='unicode61 remove_diacritics 0')"
        )
        mem.executemany(
            "INSERT INTO scope_fts(rowid, title_tokens, body_tokens, title_chars, body_chars) "
            "VALUES (?, ?, ?, ?, ?)",
            [
                (idx, p["title_tokens"], p["body_tokens"], p["title_chars"], p["body_chars"])
                for idx, p in enumerate(scoped_pages, 1)
            ],
        )
        return mem.execute(
            "SELECT rowid, bm25(scope_fts, 2.0, 1.0, 2.0, 1.0) AS raw_bm25 "
            "FROM scope_fts WHERE scope_fts MATCH ?",
            (" OR ".join(fts_clauses),),
        ).fetchall()
    except sqlite3.Error:
        raise RelayError("index_corrupted") from None
    finally:
        mem.close()


def _superseded_map(visible_docs):
    if not visible_docs:
        return {}
    max_date = max(d["doc_date"] for d in visible_docs)
    max_date_docs = [d for d in visible_docs if d["doc_date"] == max_date]
    eligible_latest = [d for d in max_date_docs if d["eligible"]]
    pool = eligible_latest or max_date_docs
    latest_doc_id = max(d["doc_id"] for d in pool)
    return {
        d["doc_id"]: (latest_doc_id if d["doc_date"] < max_date else None)
        for d in visible_docs
    }


def _page_base_row(page, superseded, *, score, matched_terms):
    return {
        "doc_id": page["doc_id"],
        "stock_code": page["stock_code"],
        "doc_date": page["doc_date"],
        "page_number": page["page_number"],
        "page_title": page["page_title"],
        "page_text_sha256": page["page_text_sha256"],
        "score": score,
        "matched_terms": matched_terms,
        "original": page["original"],
        "eligible": bool(page["eligible"]),
        "text_source": page["text_source"],
        "superseded_by": superseded[page["doc_id"]],
    }


def _rank_v2_pages(scoped_pages, keyword_rows, superseded):
    """三層固定順序（`keyword-neighbor-none/v1`）：命中頁緊接同文件前後頁，最後放未命中頁。"""
    pages_by_key = {(p["doc_id"], p["page_number"]): p for p in scoped_pages}
    keyword_keys = {(r["doc_id"], r["page_number"]) for r in keyword_rows}
    seen = set()
    ordered = []

    for hit in keyword_rows:
        hkey = (hit["doc_id"], hit["page_number"])
        seen.add(hkey)
        ordered.append(dict(hit, match_type="keyword", neighbor_of=None))

        for adj_num in (hit["page_number"] - 1, hit["page_number"] + 1):
            akey = (hit["doc_id"], adj_num)
            if akey in pages_by_key and akey not in keyword_keys and akey not in seen:
                seen.add(akey)
                adj_page = pages_by_key[akey]
                row = _page_base_row(adj_page, superseded, score=None, matched_terms=[])
                row["match_type"] = "neighbor"
                row["neighbor_of"] = hit["page_number"]
                ordered.append(row)

    remaining = [p for p in scoped_pages if (p["doc_id"], p["page_number"]) not in seen]
    remaining.sort(
        key=lambda p: (
            -int(p["doc_date"].replace("-", "")),
            0 if p["eligible"] else 1,
            p["doc_id"],
            p["page_number"],
        )
    )
    for page in remaining:
        row = _page_base_row(page, superseded, score=None, matched_terms=[])
        row["match_type"] = "none"
        row["neighbor_of"] = None
        ordered.append(row)
    return ordered


def search(
    index_dir,
    corpus_dir,
    *,
    stock_code,
    field,
    cutoff,
    extra_terms=None,
    limit=DEFAULT_LIMIT,
    eligible_only=False,
    schema=SCHEMA_V1.split("/", 1)[1],
):
    """依公司代號、欄位與必填截止日檢索簡報頁；截止日後文件在取資料層完全隔離。"""
    ensure_fts5()
    _validate_stock_code(stock_code)
    _validate_field(field)
    _validate_cutoff(cutoff)
    _validate_limit(limit)
    _validate_eligible_only(eligible_only)
    _validate_search_schema(schema)
    extra = _normalize_extra_terms(extra_terms)
    terms = _dedup_terms(list(FIELD_TERMS[field]) + extra)

    conn = _open_verified_index(index_dir, corpus_dir)
    try:
        try:
            # 索引摘要只看 doc_date <= cutoff，確保截止日後的文件存在與否完全不影響任何欄位。
            cutoff_docs = [
                dict(row)
                for row in conn.execute(
                    "SELECT doc_id, filename, page_count, doc_corpus_sha256, doc_index_sha256 "
                    "FROM documents WHERE doc_date <= ? ORDER BY doc_id ASC, filename ASC",
                    (cutoff,),
                ).fetchall()
            ]
            index_summary = _compute_index_summary(cutoff_docs)

            all_stock_docs = [
                dict(row)
                for row in conn.execute(
                    "SELECT doc_id, doc_date, eligible FROM documents "
                    "WHERE stock_code = ? AND doc_date <= ? "
                    "ORDER BY doc_date DESC, doc_id ASC",
                    (stock_code, cutoff),
                ).fetchall()
            ]

            query_meta = {
                "stock_code": stock_code,
                "field": field,
                "cutoff": cutoff,
                "terms": terms,
                "limit": limit,
                "eligible_only": eligible_only,
            }
            if not all_stock_docs:
                if schema == "v1":
                    return {
                        "schema": SCHEMA,
                        "index": index_summary,
                        "query": query_meta,
                        "status": "no_document",
                        "results": [],
                    }
                return {
                    "schema": SCHEMA_V2,
                    "ranking_version": RANKING_VERSION,
                    "index": index_summary,
                    "query": dict(query_meta, schema="v2"),
                    "status": "no_document",
                    "total_visible_pages": 0,
                    "truncated": False,
                    "results": [],
                }

            # 新舊版關係必須依截止日前該公司全部文件判定，不能因 --eligible-only 把過期舊版當成最新。
            superseded = _superseded_map(all_stock_docs)
            elig_sql = " AND eligible = 1" if eligible_only else ""
            scoped_pages = [
                dict(row)
                for row in conn.execute(
                    f"SELECT doc_id, stock_code, doc_date, page_number, page_title, "
                    f"page_text_sha256, original, eligible, text_source, "
                    f"title_tokens, body_tokens, title_chars, body_chars "
                    f"FROM pages "
                    f"WHERE stock_code = ? AND doc_date <= ?{elig_sql} "
                    f"ORDER BY doc_date DESC, doc_id ASC, page_number ASC",
                    (stock_code, cutoff),
                ).fetchall()
            ]
        except sqlite3.Error:
            raise RelayError("index_corrupted") from None
    finally:
        conn.close()

    compiled, fts_clauses = _compile_terms(terms)
    candidates = []
    if scoped_pages and fts_clauses:
        hits = _run_scoped_fts(scoped_pages, fts_clauses)
        for rowid, raw_bm25 in hits:
            page = scoped_pages[rowid - 1]
            score = round(max(0.0, -float(raw_bm25)), 8)
            matched_terms = [
                term
                for term, target, token_tuple in compiled
                if _term_matches_page(target, token_tuple, page)
            ]
            if not matched_terms:
                continue
            candidates.append(_page_base_row(page, superseded, score=score, matched_terms=matched_terms))

    candidates.sort(
        key=lambda r: (
            -r["score"],
            -int(r["doc_date"].replace("-", "")),
            0 if r["eligible"] else 1,
            r["doc_id"],
            r["page_number"],
        )
    )

    if schema == "v1":
        if not candidates:
            return {
                "schema": SCHEMA,
                "index": index_summary,
                "query": query_meta,
                "status": "no_match",
                "results": [],
            }
        results = [
            dict({"rank": rank}, **row)
            for rank, row in enumerate(candidates[:limit], 1)
        ]
        return {
            "schema": SCHEMA,
            "index": index_summary,
            "query": query_meta,
            "status": "ok",
            "results": results,
        }

    ordered = _rank_v2_pages(scoped_pages, candidates, superseded)
    results = [
        dict({"rank": rank}, **row)
        for rank, row in enumerate(ordered[:limit], 1)
    ]
    return {
        "schema": SCHEMA_V2,
        "ranking_version": RANKING_VERSION,
        "index": index_summary,
        "query": dict(query_meta, schema="v2"),
        "status": "ok" if candidates else "no_match",
        "total_visible_pages": len(scoped_pages),
        "truncated": len(ordered) > limit,
        "results": results,
    }


def _find_matched_lines(page_text, compiled_for_page):
    """回傳命中頁內各行（及跨行片語）之 1-based 行號與字元位置，不附原文。"""
    records = [r for r in citations.line_records(page_text) if not r["is_blank"]]
    if not records or not compiled_for_page:
        return []

    out = []
    single_hit_terms = set()
    for row in records:
        lt, lc = tokenize_text(row["stripped"])
        pseudo = {"title_tokens": "", "body_tokens": lt, "title_chars": "", "body_chars": lc}
        line_terms = [
            term
            for term, target, token_tuple in compiled_for_page
            if _term_matches_page(target, token_tuple, pseudo)
        ]
        if line_terms:
            single_hit_terms.update(line_terms)
            out.append({
                "line_number": row["line_number"],
                "line_end": row["line_number"],
                "start": row["c_start"],
                "end": row["c_end"],
                "matched_terms": line_terms,
            })

    missing = [spec for spec in compiled_for_page if spec[0] not in single_hit_terms]
    if missing and len(records) > 1:
        for i in range(len(records) - 1):
            r1, r2 = records[i], records[i + 1]
            pt, pc = tokenize_text(r1["stripped"] + "\n" + r2["stripped"])
            pseudo = {"title_tokens": "", "body_tokens": pt, "title_chars": "", "body_chars": pc}
            pair_terms = [
                term
                for term, target, token_tuple in missing
                if _term_matches_page(target, token_tuple, pseudo)
            ]
            if pair_terms:
                out.append({
                    "line_number": r1["line_number"],
                    "line_end": r2["line_number"],
                    "start": r1["c_start"],
                    "end": r2["c_end"],
                    "matched_terms": pair_terms,
                })
    return out


def find(
    index_dir,
    corpus_dir,
    *,
    terms,
    cutoff,
    per_doc_limit=DEFAULT_PER_DOC_LIMIT,
    limit=DEFAULT_FIND_LIMIT,
    eligible_only=False,
):
    """跨公司以一組以上查詢詞檢索全部文件；強制截止日隔離、防改驗證與每份上限。"""
    ensure_fts5()
    norm_terms = _normalize_find_terms(terms)
    _validate_cutoff(cutoff)
    _validate_per_doc_limit(per_doc_limit)
    _validate_limit(limit)
    _validate_eligible_only(eligible_only)

    conn = _open_verified_index(index_dir, corpus_dir)
    try:
        try:
            cutoff_docs = [
                dict(row)
                for row in conn.execute(
                    "SELECT doc_id, filename, stock_code, doc_date, eligible, "
                    "page_count, doc_corpus_sha256, doc_index_sha256 "
                    "FROM documents WHERE doc_date <= ? ORDER BY doc_id ASC, filename ASC",
                    (cutoff,),
                ).fetchall()
            ]
            index_summary = _compute_index_summary(cutoff_docs)
            query_meta = {
                "terms": norm_terms,
                "cutoff": cutoff,
                "per_doc_limit": per_doc_limit,
                "limit": limit,
                "eligible_only": eligible_only,
            }
            if not cutoff_docs:
                return {
                    "schema": FIND_SCHEMA,
                    "index": index_summary,
                    "query": query_meta,
                    "status": "no_document",
                    "total_matched_pages": 0,
                    "truncated": False,
                    "results": [],
                }

            docs_by_stock = {}
            for doc in cutoff_docs:
                docs_by_stock.setdefault(doc["stock_code"], []).append(doc)
            superseded = {}
            for stock_docs in docs_by_stock.values():
                superseded.update(_superseded_map(stock_docs))

            elig_sql = " AND eligible = 1" if eligible_only else ""
            scoped_pages = [
                dict(row)
                for row in conn.execute(
                    f"SELECT doc_id, stock_code, company_name, doc_date, page_number, page_title, "
                    f"page_text, page_text_sha256, original, eligible, text_source, "
                    f"title_tokens, body_tokens, title_chars, body_chars "
                    f"FROM pages "
                    f"WHERE doc_date <= ?{elig_sql} "
                    f"ORDER BY doc_date DESC, stock_code ASC, doc_id ASC, page_number ASC",
                    (cutoff,),
                ).fetchall()
            ]
        except sqlite3.Error:
            raise RelayError("index_corrupted") from None
    finally:
        conn.close()

    compiled, fts_clauses = _compile_terms(norm_terms)
    if not scoped_pages or not fts_clauses:
        return {
            "schema": FIND_SCHEMA,
            "index": index_summary,
            "query": query_meta,
            "status": "no_match",
            "total_matched_pages": 0,
            "truncated": False,
            "results": [],
        }

    hits = _run_scoped_fts(scoped_pages, fts_clauses)
    by_doc = {}
    for rowid, raw_bm25 in hits:
        page = scoped_pages[rowid - 1]
        score = round(max(0.0, -float(raw_bm25)), 8)
        matched_specs = [
            spec
            for spec in compiled
            if _term_matches_page(spec[1], spec[2], page)
        ]
        if not matched_specs:
            continue
        matched_terms = [spec[0] for spec in matched_specs]
        row = _page_base_row(page, superseded, score=score, matched_terms=matched_terms)
        row["company_name"] = page["company_name"]
        row["matched_lines"] = _find_matched_lines(page["page_text"], matched_specs)
        by_doc.setdefault(page["doc_id"], []).append(row)

    kept = []
    for doc_hits in by_doc.values():
        doc_hits.sort(key=lambda r: (-r["score"], r["page_number"]))
        kept.extend(doc_hits[:per_doc_limit])

    if not kept:
        return {
            "schema": FIND_SCHEMA,
            "index": index_summary,
            "query": query_meta,
            "status": "no_match",
            "total_matched_pages": 0,
            "truncated": False,
            "results": [],
        }

    kept.sort(
        key=lambda r: (
            -r["score"],
            -int(r["doc_date"].replace("-", "")),
            0 if r["eligible"] else 1,
            r["stock_code"],
            r["doc_id"],
            r["page_number"],
        )
    )
    results = [
        dict({"rank": rank}, **row)
        for rank, row in enumerate(kept[:limit], 1)
    ]
    return {
        "schema": FIND_SCHEMA,
        "index": index_summary,
        "query": query_meta,
        "status": "ok",
        "total_matched_pages": len(kept),
        "truncated": len(kept) > limit,
        "results": results,
    }


def read_page(index_dir, corpus_dir, *, doc_id, page_number, cutoff, eligible_only=False):
    """依 doc_id＋page_number＋cutoff 取整頁原文；重驗截止日、頁指紋與原檔內容。"""
    ensure_fts5()
    if not isinstance(doc_id, str) or not doc_id.strip():
        raise RelayError("doc_id_invalid")
    if type(page_number) is not int or page_number < 1:
        raise RelayError("page_number_invalid")
    _validate_cutoff(cutoff)
    _validate_eligible_only(eligible_only)

    conn = _open_verified_index(index_dir, corpus_dir)
    try:
        try:
            elig_sql = " AND p.eligible = 1" if eligible_only else ""
            row = conn.execute(
                f"SELECT p.doc_id, d.filename, p.stock_code, p.company_name, p.doc_date, "
                f"p.page_number, p.page_title, p.page_text, p.page_text_sha256, "
                f"p.original, p.eligible, p.text_source, d.file_sha256, d.intake_source "
                f"FROM pages p "
                f"JOIN documents d ON d.doc_id = p.doc_id "
                f"WHERE p.doc_id = ? AND p.page_number = ? AND p.doc_date <= ?{elig_sql}",
                (doc_id, page_number, cutoff),
            ).fetchone()
            if row is None:
                raise RelayError("page_not_available", f"{doc_id}:{page_number}")

            visible_docs = [
                dict(r)
                for r in conn.execute(
                    "SELECT doc_id, doc_date, eligible FROM documents "
                    "WHERE stock_code = ? AND doc_date <= ? "
                    "ORDER BY doc_date DESC, doc_id ASC",
                    (row["stock_code"], cutoff),
                ).fetchall()
            ]
            ve_row = None
            vl_row = None
            if row["intake_source"] == "verified":
                ve_row = conn.execute(
                    "SELECT entry_index, doc_id, stock_code, company_name, doc_date, "
                    "pdf_path, pdftext_path, fetch_receipt_path, "
                    "pdf_sha256, pdftext_sha256, fetch_receipt_sha256 "
                    "FROM verified_entries WHERE doc_id = ?",
                    (doc_id,),
                ).fetchone()
                vl_row = conn.execute(
                    "SELECT text_layer_text, text_layer_sha256 "
                    "FROM verified_page_layers WHERE doc_id = ? AND page_number = ?",
                    (doc_id, page_number),
                ).fetchone()
        except sqlite3.Error:
            raise RelayError("index_corrupted") from None
    finally:
        conn.close()

    if sha256(row["page_text"]) != row["page_text_sha256"]:
        raise RelayError("page_text_sha256_mismatch")

    superseded = _superseded_map(visible_docs)

    if row["intake_source"] == "verified":
        if ve_row is None:
            raise RelayError("index_tampered", "verified_entry_missing")
        pdf_raw, pdf_err = _read_regular_file_strict(ve_row["pdf_path"], max_bytes=deck.MAX_PDF_BYTES)
        pt_raw, pt_data, pt_sha, pt_load_err = _load_verified_json_bytes(
            ve_row["pdftext_path"], "deck_pdftext_invalid"
        )
        fr_raw, fr_data, fr_sha, fr_load_err = _load_verified_json_bytes(
            ve_row["fetch_receipt_path"], "deck_fetch_receipt_invalid"
        )
        if (
            pdf_err is not None
            or pdf_raw is None
            or pt_load_err is not None
            or fr_load_err is not None
            or sha256(pdf_raw) != ve_row["pdf_sha256"]
            or pt_sha != ve_row["pdftext_sha256"]
            or fr_sha != ve_row["fetch_receipt_sha256"]
        ):
            raise RelayError("index_corpus_changed")

        re_res = deck.ingest_verified(
            ve_row["pdf_path"],
            pt_data,
            fr_data,
            company_name=ve_row["company_name"],
            stock_code=ve_row["stock_code"],
            doc_date=ve_row["doc_date"],
        )
        if not re_res.get("ok"):
            raise RelayError("index_corpus_changed")
        re_deck = re_res["deck"]
        if (
            re_deck["eligible"] is not True
            or re_deck["original"] != "verified"
            or f"verified:{re_deck['doc_id']}" != row["doc_id"]
            or re_deck["stock_code"] != row["stock_code"]
            or re_deck["doc_date"] != row["doc_date"]
            or re_deck["doc_date"] > cutoff
        ):
            raise RelayError("index_corpus_changed")

        parsed_page = next(
            (p for p in re_deck["pages"] if p["page_number"] == page_number),
            None,
        )
        if (
            parsed_page is None
            or parsed_page["page_text"] != row["page_text"]
            or parsed_page["page_text_sha256"] != row["page_text_sha256"]
            or parsed_page["text_source"] != row["text_source"]
        ):
            raise RelayError("page_text_sha256_mismatch")

        layers, layer_err = _extract_verified_page_layers(pt_data, re_deck)
        if layer_err is not None:
            raise RelayError("index_corpus_changed")
        layer_entry = next((item for item in layers if item[0] == page_number), None)
        tl_text = vl_row["text_layer_text"] if vl_row is not None else None
        tl_sha = vl_row["text_layer_sha256"] if vl_row is not None else None
        if layer_entry is None or (layer_entry[1], layer_entry[2]) != (tl_text, tl_sha):
            raise RelayError("index_corpus_changed")

        return {
            "schema": PAGE_SCHEMA,
            "doc_id": row["doc_id"],
            "filename": row["filename"],
            "stock_code": row["stock_code"],
            "company_name": row["company_name"],
            "doc_date": row["doc_date"],
            "page_number": row["page_number"],
            "page_title": row["page_title"],
            "page_text_sha256": row["page_text_sha256"],
            "original": row["original"],
            "eligible": bool(row["eligible"]),
            "text_source": row["text_source"],
            "superseded_by": superseded.get(row["doc_id"]),
            "page_text": row["page_text"],
            "pdf_text_layer": {
                "available": tl_text is not None,
                "text": tl_text,
                "sha256": tl_sha,
                "char_count": len(tl_text) if tl_text is not None else 0,
                "usage_note": PDF_TEXT_LAYER_NOTE,
            },
        }

    source_path = Path(corpus_dir) / row["filename"]
    raw, read_err = _read_regular_file(source_path)
    if read_err is not None or raw is None:
        raise RelayError("index_corpus_changed")
    if sha256(raw) != row["file_sha256"]:
        raise RelayError("index_corpus_changed")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        raise RelayError("index_corpus_changed") from None

    parsed = deck.parse_deck_text(row["filename"], text, row["file_sha256"])
    if not parsed.get("ok"):
        raise RelayError("index_corpus_changed")
    parsed_deck = parsed["deck"]
    if (
        parsed_deck["doc_id"] != row["doc_id"]
        or parsed_deck["stock_code"] != row["stock_code"]
        or parsed_deck["doc_date"] != row["doc_date"]
        or parsed_deck["doc_date"] > cutoff
    ):
        raise RelayError("index_corpus_changed")
    parsed_page = next(
        (p for p in parsed_deck["pages"] if p["page_number"] == page_number),
        None,
    )
    if (
        parsed_page is None
        or parsed_page["page_text"] != row["page_text"]
        or parsed_page["page_text_sha256"] != row["page_text_sha256"]
    ):
        raise RelayError("page_text_sha256_mismatch")

    return {
        "schema": PAGE_SCHEMA,
        "doc_id": row["doc_id"],
        "filename": row["filename"],
        "stock_code": row["stock_code"],
        "company_name": row["company_name"],
        "doc_date": row["doc_date"],
        "page_number": row["page_number"],
        "page_title": row["page_title"],
        "page_text_sha256": row["page_text_sha256"],
        "original": row["original"],
        "eligible": bool(row["eligible"]),
        "text_source": row["text_source"],
        "superseded_by": superseded.get(row["doc_id"]),
        "page_text": row["page_text"],
    }
