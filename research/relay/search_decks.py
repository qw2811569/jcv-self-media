#!/usr/bin/env python3
"""法說會簡報離線檢索指令入口（第 2 項）。只做收件建索引、截止日檢索與整頁讀取；不叫 AI、不連網。"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from relaylib import jsjson, search  # noqa: E402
from relaylib.common import RelayError  # noqa: E402

AREA = Path(__file__).resolve().parent
REPO = AREA.parents[1]
DEFAULT_INDEX_DIR = REPO / ".tmp" / "relay"


def cmd_build(args):
    return search.build_index(
        args.dir,
        index_dir=args.index_dir,
        verified_manifest=args.verified_manifest,
    )


def cmd_query(args):
    return search.search(
        args.index_dir,
        args.dir,
        stock_code=args.stock_code,
        field=args.field,
        cutoff=args.cutoff,
        extra_terms=args.terms,
        limit=args.limit,
        eligible_only=args.eligible_only,
        schema=args.schema,
    )


def cmd_find(args):
    return search.find(
        args.index_dir,
        args.dir,
        terms=args.terms,
        cutoff=args.cutoff,
        per_doc_limit=args.per_doc_limit,
        limit=args.limit,
        eligible_only=args.eligible_only,
    )


def cmd_page(args):
    out = search.read_page(
        args.index_dir,
        args.dir,
        doc_id=args.doc_id,
        page_number=args.page,
        cutoff=args.cutoff,
        eligible_only=args.eligible_only,
    )
    if not args.include_text:
        text = out.pop("page_text")
        out["page_text_omitted"] = True
        out["page_char_count"] = len(text)
        if "pdf_text_layer" in out and isinstance(out["pdf_text_layer"], dict):
            out["pdf_text_layer"].pop("text", None)
            out["pdf_text_layer"]["text_omitted"] = True
    return out


def parser():
    top = argparse.ArgumentParser(description=__doc__)
    sub = top.add_subparsers(dest="command", required=True)

    def add(name, func, help_text):
        item = sub.add_parser(name, help=help_text)
        item.set_defaults(func=func)
        item.add_argument("--dir", required=True, help="簡報語料資料夾（唯讀）")
        item.add_argument(
            "--index-dir",
            default=str(DEFAULT_INDEX_DIR),
            help="SQLite 索引輸出／讀取資料夾（預設 .tmp/relay）",
        )
        return item

    b = add("build", cmd_build, "依 deck.ingest_dir 與選填驗過原件清單建（或重建）整頁檢索索引")
    b.add_argument(
        "--verified-manifest",
        help="已驗過原件清單 JSON 檔路徑（每筆含 pdf_path、pdftext_path、fetch_receipt_path、stock_code、company_name、doc_date）",
    )

    q = add("query", cmd_query, "依公司代號、欄位與必填截止日查詢簡報頁")
    q.add_argument("--stock-code", required=True, help="台灣股票代號")
    q.add_argument("--field", required=True, help="查詢欄位：轉／缺／漲／財／催化")
    q.add_argument("--cutoff", required=True, help="必填截止日 YYYY-MM-DD（沒有預設值）")
    q.add_argument("--limit", type=int, default=search.DEFAULT_LIMIT, help="最多回傳頁數（預設 10）")
    q.add_argument("--terms", nargs="+", help="附加自訂查詢詞")
    q.add_argument("--eligible-only", action="store_true", help="只查 eligible=true 的頁")
    q.add_argument(
        "--schema",
        choices=search.VALID_SEARCH_SCHEMAS,
        default="v1",
        help="輸出版本：v1（預設，相容 scoring.py）或 v2（含鄰頁與未命中頁）",
    )

    f = add("find", cmd_find, "跨公司以關鍵詞與必填截止日搜尋全部簡報頁")
    f.add_argument("--terms", nargs="+", required=True, help="一個以上查詢詞")
    f.add_argument("--cutoff", required=True, help="必填截止日 YYYY-MM-DD（沒有預設值）")
    f.add_argument(
        "--per-doc-limit",
        type=int,
        default=search.DEFAULT_PER_DOC_LIMIT,
        help="每份文件最多回傳頁數（預設 2）",
    )
    f.add_argument(
        "--limit",
        type=int,
        default=search.DEFAULT_FIND_LIMIT,
        help="全部最多回傳頁數（預設 50）",
    )
    f.add_argument("--eligible-only", action="store_true", help="只查 eligible=true 的頁")

    p = add("page", cmd_page, "依 doc_id、頁碼與截止日讀取整頁資料（預設不印原文）")
    p.add_argument("--doc-id", required=True, help="文件識別碼")
    p.add_argument("--page", type=int, required=True, help="1-based 頁碼")
    p.add_argument("--cutoff", required=True, help="必填截止日 YYYY-MM-DD（沒有預設值）")
    p.add_argument("--eligible-only", action="store_true", help="只讀 eligible=true 的頁")
    p.add_argument("--include-text", action="store_true", help="明確要求輸出整頁原文 page_text")
    return top


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        out = args.func(args)
    except RelayError as error:
        print(jsjson.pretty({"ok": False, "code": error.code, "detail": error.detail}), end="")
        return 2
    except Exception as error:  # noqa: BLE001 - 只印型別，不把檔案內容或秘密帶進 log
        print(jsjson.pretty({"ok": False, "code": "internal_error", "detail": type(error).__name__}), end="")
        return 2
    print(jsjson.pretty(out), end="")
    return 0


if __name__ == "__main__":
    sys.exit(main())
