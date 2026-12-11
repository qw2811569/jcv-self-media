"""法說會簡報離線檢索索引與查詢：在取資料層強制截止日隔離，只回傳整頁位置與指紋。

只使用 Python 標準函式庫（含 `sqlite3` FTS5）與既有 `relaylib` 模組；不呼叫 AI、不連網。
收件輸入沿用 `deck.ingest_dir`，單位一律是整頁，不切段。
本模組只負責檢索排序與讀頁核對；排得前面不代表原文支持任何研究結論。
"""

from __future__ import annotations

import contextlib
import os
from pathlib import Path
import sqlite3
import stat
import tempfile
import unicodedata
from urllib.parse import quote

from . import deck, jsjson
from .common import RelayError, TW_CODE, is_iso_date, locked, safe_dir, sha256, well_formed

SCHEMA = "relay-search/v1"
BUILD_SCHEMA = "relay-search-build/v1"
PAGE_SCHEMA = "relay-search-page/v1"
INDEX_SCHEMA = "relay-search-index/v1"
CORPUS_SCHEMA = "relay-search-corpus/v1"
TOKENIZER_VERSION = "cjk-bigram-alnum/v1"
TERMS_VERSION = "field-terms/v1"
INDEX_FILENAME = "deck-search.sqlite3"
DEFAULT_INDEX_DIR = Path(__file__).resolve().parents[3] / ".tmp" / "relay"

VALID_FIELDS = ("轉", "缺", "漲", "財", "催化")
DEFAULT_LIMIT = 10
MAX_LIMIT = 200
MAX_EXTRA_TERMS = 100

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
        if st.st_size > deck.MAX_DECK_BYTES:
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


def _prepare_documents(accepted):
    doc_rows = []
    page_rows = []
    seen_ids = set()
    for d in sorted(accepted, key=lambda item: (item["doc_id"], item["filename"])):
        if d["doc_id"] in seen_ids:
            raise RelayError("index_duplicate_doc_id", d["doc_id"])
        seen_ids.add(d["doc_id"])

        doc_corpus_sha = jsjson.fingerprint({
            "doc_id": d["doc_id"],
            "filename": d["filename"],
            "stock_code": d["stock_code"],
            "company_name": d["company_name"],
            "doc_date": d["doc_date"],
            "file_sha256": d["file_sha256"],
            "original_sha256": d["original_sha256"],
            "page_count": d["page_count"],
            "original": d["original"],
            "eligible": d["eligible"],
        })
        page_fingerprints = []
        for p in sorted(d["pages"], key=lambda item: item["page_number"]):
            title_tokens, title_chars = tokenize_text(p["page_title"])
            body_tokens, body_chars = tokenize_text(p["page_text"])
            tokens_sha = sha256("\n".join((title_tokens, body_tokens, title_chars, body_chars)))
            page_fingerprints.append({
                "doc_id": d["doc_id"],
                "stock_code": d["stock_code"],
                "company_name": d["company_name"],
                "doc_date": d["doc_date"],
                "page_number": p["page_number"],
                "page_title": p["page_title"],
                "page_text_sha256": p["page_text_sha256"],
                "original": d["original"],
                "eligible": d["eligible"],
                "text_source": p["text_source"],
                "tokens_sha256": tokens_sha,
            })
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
            "page_count": d["page_count"],
            "doc_corpus_sha256": doc_corpus_sha,
            "doc_index_sha256": doc_index_sha,
        })
    return doc_rows, page_rows


def _write_sqlite_index(conn, manifest, doc_rows, page_rows, summary):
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
        "page_count INTEGER NOT NULL, doc_corpus_sha256 TEXT NOT NULL, doc_index_sha256 TEXT NOT NULL)"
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
    conn.executemany(
        "INSERT INTO corpus_manifest (filename, kind, file_sha256) VALUES (?, ?, ?)",
        [(m["filename"], m["kind"], m["file_sha256"]) for m in manifest],
    )
    conn.executemany(
        "INSERT INTO documents ("
        "doc_id, filename, stock_code, company_name, doc_date, file_sha256, "
        "original_sha256, original, eligible, page_count, doc_corpus_sha256, doc_index_sha256"
        ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                d["doc_id"], d["filename"], d["stock_code"], d["company_name"], d["doc_date"],
                d["file_sha256"], d["original_sha256"], d["original"], d["eligible"],
                d["page_count"], d["doc_corpus_sha256"], d["doc_index_sha256"],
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
    meta_rows = [
        ("schema", INDEX_SCHEMA),
        ("deck_schema", deck.SCHEMA),
        ("tokenizer_version", TOKENIZER_VERSION),
        ("terms_version", TERMS_VERSION),
        ("corpus_sha256", summary["corpus_sha256"]),
        ("index_sha256", summary["index_sha256"]),
        ("doc_count", str(summary["doc_count"])),
        ("page_count", str(summary["page_count"])),
    ]
    conn.executemany("INSERT INTO meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()


def build_index(corpus_dir, index_dir=DEFAULT_INDEX_DIR):
    """由 `deck.ingest_dir` 建整頁檢索索引；先寫暫存檔再原子換名，失敗不留殘檔。"""
    ensure_fts5()
    manifest = _scan_corpus_manifest(corpus_dir)
    corpus_resolved = Path(corpus_dir).resolve()
    index_path = Path(index_dir)
    if index_path.is_symlink():
        raise RelayError("state_symlink")
    if index_path.resolve().is_relative_to(corpus_resolved):
        raise RelayError("index_dir_invalid", "index_dir_inside_corpus")
    out_dir = safe_dir(index_dir)

    ingested = deck.ingest_dir(corpus_dir)
    doc_rows, page_rows = _prepare_documents(ingested["accepted"])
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
            _write_sqlite_index(conn, manifest, doc_rows, page_rows, summary)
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

    return {
        "schema": BUILD_SCHEMA,
        "index": summary,
        "intake": {
            "accepted_count": ingested["accepted_count"],
            "rejected_count": ingested["rejected_count"],
            "skipped_index_count": ingested["skipped_index_count"],
        },
    }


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
            or meta.get("deck_schema") != deck.SCHEMA
            or meta.get("tokenizer_version") != TOKENIZER_VERSION
            or meta.get("terms_version") != TERMS_VERSION
        ):
            raise RelayError("index_schema_invalid")

        all_docs = [
            dict(row)
            for row in conn.execute(
                "SELECT doc_id, filename, page_count, doc_corpus_sha256, doc_index_sha256 "
                "FROM documents ORDER BY doc_id ASC, filename ASC"
            ).fetchall()
        ]
        expected = _compute_index_summary(all_docs)
        if (
            meta.get("index_sha256") != expected["index_sha256"]
            or meta.get("corpus_sha256") != expected["corpus_sha256"]
            or meta.get("doc_count") != str(expected["doc_count"])
            or meta.get("page_count") != str(expected["page_count"])
        ):
            raise RelayError("index_corrupted")

        _verify_corpus_freshness(conn, corpus_dir)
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


def _validate_eligible_only(eligible_only):
    if type(eligible_only) is not bool:
        raise RelayError("eligible_only_invalid")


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


def _dedup_terms(terms):
    out = []
    seen = set()
    for t in terms:
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out


def _superseded_map(visible_docs):
    if not visible_docs:
        return {}
    max_date = max(d["doc_date"] for d in visible_docs)
    latest_doc_id = max(d["doc_id"] for d in visible_docs if d["doc_date"] == max_date)
    return {
        d["doc_id"]: (latest_doc_id if d["doc_date"] < max_date else None)
        for d in visible_docs
    }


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
):
    """依公司代號、欄位與必填截止日檢索簡報頁；截止日後文件在取資料層完全隔離。"""
    ensure_fts5()
    _validate_stock_code(stock_code)
    _validate_field(field)
    _validate_cutoff(cutoff)
    _validate_limit(limit)
    _validate_eligible_only(eligible_only)
    extra = _normalize_extra_terms(extra_terms)
    terms = _dedup_terms(list(FIELD_TERMS[field]) + extra)

    conn = _open_verified_index(index_dir, corpus_dir)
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
            return {
                "schema": SCHEMA,
                "index": index_summary,
                "query": query_meta,
                "status": "no_document",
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
    finally:
        conn.close()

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

    if not scoped_pages or not fts_clauses:
        return {
            "schema": SCHEMA,
            "index": index_summary,
            "query": query_meta,
            "status": "no_match",
            "results": [],
        }

    # 只把截止日以前該公司的頁放進記憶體 FTS5 計分，避免被排除文件影響 BM25 IDF。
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
        hits = mem.execute(
            "SELECT rowid, bm25(scope_fts, 2.0, 1.0, 2.0, 1.0) AS raw_bm25 "
            "FROM scope_fts WHERE scope_fts MATCH ?",
            (" OR ".join(fts_clauses),),
        ).fetchall()
    finally:
        mem.close()

    candidates = []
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
        candidates.append({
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
        })

    if not candidates:
        return {
            "schema": SCHEMA,
            "index": index_summary,
            "query": query_meta,
            "status": "no_match",
            "results": [],
        }

    candidates.sort(
        key=lambda r: (-r["score"], -int(r["doc_date"].replace("-", "")), r["doc_id"], r["page_number"])
    )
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
        elig_sql = " AND p.eligible = 1" if eligible_only else ""
        row = conn.execute(
            f"SELECT p.doc_id, d.filename, p.stock_code, p.company_name, p.doc_date, "
            f"p.page_number, p.page_title, p.page_text, p.page_text_sha256, "
            f"p.original, p.eligible, p.text_source, d.file_sha256 "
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
    finally:
        conn.close()

    if sha256(row["page_text"]) != row["page_text_sha256"]:
        raise RelayError("page_text_sha256_mismatch")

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

    superseded = _superseded_map(visible_docs)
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
