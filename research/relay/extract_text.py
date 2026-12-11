#!/usr/bin/env python3
"""PDF 取字與圖片辨識獨立指令入口（第 4b 項）。預設不印出任何 PDF 原文。"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from relaylib import jsjson, pdftext  # noqa: E402
from relaylib.common import RelayError  # noqa: E402


def _read_json(path_str):
    path = Path(path_str)
    if path.is_symlink():
        raise RelayError("file_symlink", path.name)
    if not path.is_file():
        raise RelayError("file_missing", path.name)
    return jsjson.loads(path.read_bytes())


def _validate_out_path(out_str, *input_strs):
    out_path = Path(out_str)
    if out_path.is_symlink():
        raise RelayError("file_symlink", out_path.name)
    parent = out_path.parent
    if not parent.is_dir():
        raise RelayError("output_dir_missing", parent.name)
    resolved_out = out_path.resolve()
    out_exists = out_path.exists()
    for inp in input_strs:
        if not inp:
            continue
        inp_path = Path(inp)
        if inp_path.resolve() == resolved_out:
            raise RelayError("file_same_path", out_path.name)
        if out_exists and inp_path.exists() and os.path.samefile(out_path, inp_path):
            raise RelayError("file_same_path", out_path.name)
    return out_path


def cmd_extract(args):
    out_path = _validate_out_path(args.out, args.pdf) if args.out else None
    doc = pdftext.extract_pdf(
        args.pdf,
        dpi=args.dpi,
        timeout_sec=args.timeout,
        max_pages=args.max_pages,
        max_page_dim_pt=args.max_page_dim_pt,
        cache_dir=args.cache_dir,
    )
    if out_path is not None:
        pdftext.save_json_atomic(out_path, doc)
    if args.print_text:
        return doc
    return pdftext.redact_document_summary(doc, output_path=out_path)


def cmd_compare(args):
    out_path = _validate_out_path(args.out, args.left, args.right, args.citations) if args.out else None
    left = _read_json(args.left)
    right = _read_json(args.right)
    has_citations = args.citations is not None or bool(args.cite)
    citations = []
    if args.citations is not None:
        loaded = _read_json(args.citations)
        if not isinstance(loaded, list):
            raise RelayError("compare_citation_invalid", "citations_file_must_be_list")
        citations.extend(loaded)
    for spec in args.cite or ():
        citations.append(pdftext.parse_cite_arg(spec))
    result = pdftext.compare_documents(left, right, citations=citations if has_citations else None)
    if out_path is not None:
        pdftext.save_json_atomic(out_path, result)
    return result


def cmd_info(args):
    return pdftext.swift_info(cache_dir=args.cache_dir)


def parser():
    top = argparse.ArgumentParser(description=__doc__)
    sub = top.add_subparsers(dest="command", required=True)

    ext = sub.add_parser("extract", help="擷取單份 PDF（預設只印指紋與統計，不印原文）")
    ext.add_argument("--pdf", required=True, help="PDF 檔案路徑")
    ext.add_argument("--out", help="完整 relay-pdftext/v1 JSON 輸出檔路徑（0600 原子寫入）")
    ext.add_argument("--dpi", type=int, default=pdftext.DEFAULT_DPI, help="渲染解析度（預設 200）")
    ext.add_argument("--timeout", type=float, default=pdftext.DEFAULT_TIMEOUT_SEC, help="Swift 子程序逾時秒數")
    ext.add_argument("--max-pages", type=int, default=pdftext.MAX_PAGES, help="頁數上限")
    ext.add_argument("--max-page-dim-pt", type=float, default=pdftext.MAX_PAGE_DIM_PT, help="單頁寬高上限（pt）")
    ext.add_argument("--cache-dir", help="Swift 編譯快取目錄（預設 .tmp/relay-pdftext）")
    ext.add_argument("--print-text", action="store_true", help="明示要求在 stdout 印出完整原文 JSON")
    ext.set_defaults(func=cmd_extract)

    cmp_p = sub.add_parser("compare", help="比對兩份 relay-pdftext/v1 輸出（只報件數與位置，不印原文）")
    cmp_p.add_argument("--left", required=True, help="第一份（例如 MacBook）輸出 JSON")
    cmp_p.add_argument("--right", required=True, help="第二份（例如 mac-mini）輸出 JSON")
    cmp_p.add_argument("--citations", help="引文位置清單 JSON 檔（行號以 --left 的 page_text 1-based 行號為準）")
    cmp_p.add_argument("--cite", action="append", help="引文位置 PAGE:LINE 或 PAGE:START-END（以 --left 1-based 行號為準，可重複）")
    cmp_p.add_argument("--out", help="比對結果輸出檔路徑")
    cmp_p.set_defaults(func=cmd_compare)

    info_p = sub.add_parser("info", help="顯示目前環境與規則版本（不讀 PDF）")
    info_p.add_argument("--cache-dir", help="Swift 編譯快取目錄")
    info_p.set_defaults(func=cmd_info)

    return top


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        out = args.func(args)
    except RelayError as error:
        print(jsjson.pretty({"ok": False, "code": error.code, "detail": error.detail}), end="")
        return 2
    except Exception as error:  # noqa: BLE001 - 僅印例外類別，不把檔案內容帶進輸出
        print(jsjson.pretty({"ok": False, "code": "internal_error", "detail": type(error).__name__}), end="")
        return 2
    print(jsjson.pretty(out), end="")
    return 0


if __name__ == "__main__":
    sys.exit(main())
