#!/usr/bin/env python3
"""公開資訊觀測站（MOPS）原件抓取命令列入口（RAG 第 4a 項）。

跨機可攜（MacBook 與 mac-mini 皆可執行）：不寫死本機路徑、不依賴 Obsidian 或外部瀏覽器，
狀態資料預設寫入工作區 `.tmp/relay/fetch`（亦可用 `--state` 或 `RELAY_FETCH_STATE_DIR` 指定）。
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys

AREA = Path(__file__).resolve().parent
REPO = AREA.parents[1]
sys.path.insert(0, str(AREA))

from relaylib import fetch as fetchlib  # noqa: E402
from relaylib import jsjson  # noqa: E402
from relaylib.common import RelayError  # noqa: E402


def default_state_dir() -> str:
    env = os.environ.get("RELAY_FETCH_STATE_DIR")
    if env:
        return str(Path(os.path.expanduser(env)))
    return str(REPO / ".tmp" / "relay" / "fetch")


def load_codes_file(path: str | Path) -> list[str]:
    """從 JSON（代號陣列、{codes} 或 P4 pins 快照）或純文字檔讀取公司代號清單。"""
    p = Path(os.path.expanduser(str(path)))
    if not p.is_file():
        raise RelayError("codes_file_missing", p.name)
    raw = p.read_bytes()
    text = raw.decode("utf-8")
    stripped = text.lstrip()
    codes: list[str] = []
    if stripped.startswith(("[", "{")):
        data = jsjson.loads(raw)
        if isinstance(data, list):
            codes = [str(item) for item in data]
        elif isinstance(data, dict) and isinstance(data.get("codes"), list):
            codes = [str(item) for item in data["codes"]]
        elif isinstance(data, dict) and isinstance(data.get("directions"), list):
            for direction in data["directions"]:
                if isinstance(direction, dict):
                    rep = direction.get("representative")
                    if isinstance(rep, dict) and rep.get("code"):
                        codes.append(str(rep["code"]))
        else:
            raise RelayError("codes_file_format")
    else:
        for line in text.splitlines():
            item = line.split("#", 1)[0].strip()
            if item:
                codes.append(item)

    deduped: list[str] = []
    for c in codes:
        validated = fetchlib.validate_co_id(c)
        if validated not in deduped:
            deduped.append(validated)
    if not deduped:
        raise RelayError("codes_empty")
    return deduped


def _collect_codes(args) -> list[str]:
    codes: list[str] = []
    if getattr(args, "codes_file", None):
        codes.extend(load_codes_file(args.codes_file))
    for c in getattr(args, "codes", None) or ():
        vc = fetchlib.validate_co_id(c)
        if vc not in codes:
            codes.append(vc)
    return codes


def load_urls_file(path: str | Path) -> list[str]:
    """從 JSON 陣列或純文字檔（每行一個網址）讀取已核定之中文簡報 PDF 網址清單。"""
    p = Path(os.path.expanduser(str(path)))
    if not p.is_file():
        raise RelayError("urls_file_missing", p.name)
    raw = p.read_bytes()
    text = raw.decode("utf-8")
    stripped = text.lstrip()
    if stripped.startswith("["):
        data = jsjson.loads(raw)
        if not isinstance(data, list):
            raise RelayError("urls_file_format")
        urls = [str(item).strip() for item in data if str(item).strip()]
    else:
        urls = []
        for line in text.splitlines():
            item = line.split("#", 1)[0].strip()
            if item:
                urls.append(item)
    if not urls:
        raise RelayError("urls_empty")
    return urls


def _collect_urls(args) -> list[str]:
    urls: list[str] = []
    if getattr(args, "urls_file", None):
        urls.extend(load_urls_file(args.urls_file))
    for u in getattr(args, "urls", None) or ():
        if u not in urls:
            urls.append(u)
    return urls


def _load_json_list(path: str | Path, err_code: str) -> list[dict]:
    p = Path(os.path.expanduser(str(path)))
    if not p.is_file():
        raise RelayError(err_code, p.name)
    data = jsjson.loads(p.read_bytes())
    if not isinstance(data, list):
        raise RelayError(err_code, "expected_json_array")
    return data


def _build_fetcher(
    args,
    *,
    transport=None,
    ledger_dir=None,
    now_fn=None,
    clock_fn=None,
    sleep_fn=None,
) -> fetchlib.Fetcher:
    if args.daily_limit < 1 or args.daily_limit > fetchlib.MAX_DAILY_LIMIT:
        raise RelayError("invalid_daily_limit", f"allowed=1..{fetchlib.MAX_DAILY_LIMIT}")
    if args.min_interval < fetchlib.DEFAULT_MIN_INTERVAL:
        raise RelayError("min_interval_too_low", f"min={fetchlib.DEFAULT_MIN_INTERVAL}")
    kwargs = {
        "daily_limit": args.daily_limit,
        "min_interval": args.min_interval,
        "timeout": args.timeout,
        "max_pdf_bytes": args.max_pdf_bytes,
        "max_html_bytes": args.max_html_bytes,
    }
    if transport is not None:
        kwargs["transport"] = transport
    if ledger_dir is not None:
        kwargs["ledger_dir"] = ledger_dir
    if now_fn is not None:
        kwargs["now_fn"] = now_fn
    if clock_fn is not None:
        kwargs["clock_fn"] = clock_fn
    if sleep_fn is not None:
        kwargs["sleep_fn"] = sleep_fn
    return fetchlib.Fetcher(args.state, **kwargs)


def cmd_decks(args, fetcher: fetchlib.Fetcher) -> dict:
    codes = _collect_codes(args)
    if not codes:
        raise RelayError("codes_required")
    return fetcher.fetch_decks(
        codes,
        args.start,
        args.end,
        list_only=args.list_only,
        job_id=args.job_id,
        resume=not args.no_resume,
    )


def cmd_pdfs(args, fetcher: fetchlib.Fetcher) -> dict:
    urls = _collect_urls(args)
    if not urls:
        raise RelayError("urls_required")
    return fetcher.fetch_deck_pdfs(
        urls,
        job_id=args.job_id,
        resume=not args.no_resume,
    )


def cmd_financials(args, fetcher: fetchlib.Fetcher) -> dict:
    codes = _collect_codes(args)
    if not codes:
        raise RelayError("codes_required")
    return fetcher.fetch_financials(
        codes,
        args.periods,
        job_id=args.job_id,
        resume=not args.no_resume,
    )


def cmd_material(args, fetcher: fetchlib.Fetcher) -> dict:
    specs = _load_json_list(args.specs, "material_specs_invalid")
    return fetcher.fetch_material_info(
        specs,
        job_id=args.job_id,
        resume=not args.no_resume,
    )


def cmd_batch(args, fetcher: fetchlib.Fetcher) -> dict:
    codes = _collect_codes(args)
    specs = _load_json_list(args.material_specs, "material_specs_invalid") if args.material_specs else []
    if bool(args.start) != bool(args.end):
        raise RelayError("invalid_year_month_range", "start_and_end_both_required")
    return fetcher.fetch_batch(
        codes=codes,
        deck_start_ym=args.start,
        deck_end_ym=args.end,
        periods=args.periods or (),
        material_specs=specs,
        list_only=args.list_only,
        job_id=args.job_id,
        resume=not args.no_resume,
    )


def cmd_recheck(args, fetcher: fetchlib.Fetcher) -> dict:
    items = _load_json_list(args.items, "recheck_items_invalid")
    return fetcher.recheck(items, job_id=args.job_id)


def cmd_status(args, fetcher: fetchlib.Fetcher) -> dict:
    snap = fetcher.ledger_status()
    return {
        "schema": fetchlib.SCHEMA,
        "state_dir": str(fetcher.state_dir),
        "daily_limit": fetcher.daily_limit,
        "min_interval_seconds": fetcher.min_interval,
        "ledger": snap,
        "exit_code": fetchlib.EXIT_OK,
    }


def build_parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(description=__doc__)
    top.add_argument("--state", default=default_state_dir(), help="本機狀態目錄（blobs、帳本、收據、續跑點）")
    top.add_argument("--daily-limit", type=int, default=fetchlib.DEFAULT_DAILY_LIMIT, help="每日請求上限（預設 120）")
    top.add_argument(
        "--min-interval",
        type=float,
        default=fetchlib.DEFAULT_MIN_INTERVAL,
        help="兩次請求最短間隔秒數（不得低於 5.0）",
    )
    top.add_argument("--timeout", type=float, default=fetchlib.DEFAULT_TIMEOUT, help="單次連線逾時秒數")
    top.add_argument("--max-pdf-bytes", type=int, default=fetchlib.DEFAULT_MAX_PDF_BYTES, help="PDF 大小上限")
    top.add_argument("--max-html-bytes", type=int, default=fetchlib.DEFAULT_MAX_HTML_BYTES, help="HTML 大小上限")

    sub = top.add_subparsers(dest="command", required=True)

    def add_code_args(p):
        p.add_argument("--codes", nargs="+", help="公司代號清單")
        p.add_argument("--codes-file", help="代號清單檔（JSON 陣列、P4 pins JSON 或純文字每行一個）")

    def add_job_args(p):
        p.add_argument("--job-id", help="續跑工作識別碼；中途當掉後帶同一個 job-id 會略過已成功項目")
        p.add_argument("--no-resume", action="store_true", help="忽略既有續跑點，全部重新抓取")

    p_decks = sub.add_parser("decks", help="查詢法說會列表並下載中文簡報 PDF")
    p_decks.set_defaults(func=cmd_decks)
    add_code_args(p_decks)
    add_job_args(p_decks)
    p_decks.add_argument("--start", required=True, help="起始年月 YYYY-MM")
    p_decks.add_argument("--end", required=True, help="結束年月 YYYY-MM")
    p_decks.add_argument("--list-only", action="store_true", help="只抓法說會列表，不下載 PDF")

    p_pdfs = sub.add_parser("pdfs", help="直接抓取已核定之中文簡報 PDF 網址（唯一可回 exit 0 之簡報模式）")
    p_pdfs.set_defaults(func=cmd_pdfs)
    add_job_args(p_pdfs)
    p_pdfs.add_argument("--urls", nargs="+", help="已核定之 MOPS 中文簡報 PDF 網址清單")
    p_pdfs.add_argument("--urls-file", help="PDF 網址清單檔（JSON 陣列或純文字每行一個）")

    p_fin = sub.add_parser("financials", help="抓取 MOPS 合併財報頁（t164sb01）")
    p_fin.set_defaults(func=cmd_financials)
    add_code_args(p_fin)
    add_job_args(p_fin)
    p_fin.add_argument("--periods", nargs="+", required=True, help="期別，例如 2026Q2 2026Q3")

    p_mat = sub.add_parser("material", help="抓取重大訊息全文頁（ajax_t05st01）")
    p_mat.set_defaults(func=cmd_material)
    add_job_args(p_mat)
    p_mat.add_argument("--specs", required=True, help="重大訊息查詢清單 JSON 檔")

    p_batch = sub.add_parser("batch", help="一次執行法說列表／簡報、財報與重大訊息")
    p_batch.set_defaults(func=cmd_batch)
    add_code_args(p_batch)
    add_job_args(p_batch)
    p_batch.add_argument("--start", help="法說起始年月 YYYY-MM")
    p_batch.add_argument("--end", help="法說結束年月 YYYY-MM")
    p_batch.add_argument("--list-only", action="store_true", help="只抓法說會列表，不下載 PDF")
    p_batch.add_argument("--periods", nargs="+", help="財報期別，例如 2026Q2 2026Q3")
    p_batch.add_argument("--material-specs", help="重大訊息查詢清單 JSON 檔")

    p_recheck = sub.add_parser("recheck", help="重核模式：依「網址＋舊指紋」重抓並比對變動")
    p_recheck.set_defaults(func=cmd_recheck)
    p_recheck.add_argument("--items", required=True, help="重核項目清單 JSON 檔")
    p_recheck.add_argument("--job-id", help="工作識別碼")

    p_status = sub.add_parser("status", help="檢視今日跨程序請求帳本與冷卻狀態（不連線）")
    p_status.set_defaults(func=cmd_status)

    return top


def main(
    argv=None,
    *,
    transport=None,
    ledger_dir=None,
    now_fn=None,
    clock_fn=None,
    sleep_fn=None,
) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        fetcher = _build_fetcher(
            args,
            transport=transport,
            ledger_dir=ledger_dir,
            now_fn=now_fn,
            clock_fn=clock_fn,
            sleep_fn=sleep_fn,
        )
        out = args.func(args, fetcher)
    except RelayError as error:
        print(jsjson.pretty({"ok": False, "code": error.code, "detail": error.detail}), end="")
        return fetchlib.EXIT_ERROR
    except Exception as error:  # noqa: BLE001
        print(jsjson.pretty({"ok": False, "code": "internal_error", "detail": type(error).__name__}), end="")
        return fetchlib.EXIT_ERROR

    print(jsjson.pretty(out), end="")
    nh_count = len(out.get("needs_human") or ())
    if nh_count > 0:
        print(f"needs_human: {nh_count}", file=sys.stderr)
    return int(out.get("exit_code", fetchlib.EXIT_OK))


if __name__ == "__main__":
    sys.exit(main())
