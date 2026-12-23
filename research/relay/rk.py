#!/usr/bin/env python3
"""研究工具箱統一入口 `rk`：只把相關簡報頁、財報數字與出處拿出來，不叫 AI、不下判斷。"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

AREA = Path(__file__).resolve().parent
if str(AREA) not in sys.path:
    sys.path.insert(0, str(AREA))

from relaylib import jsjson, search, toolbox  # noqa: E402
from relaylib.common import RelayError  # noqa: E402


def build_parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(
        prog="rk",
        description="個人研究工具箱：抓原件、取字、收件、建索引、一頁包、財報小表、原頁檢視與引文核對（不叫 AI）",
    )
    top.add_argument("--home", help="資料夾路徑（預設讀 RK_HOME，再預設 ~/rk-data）")
    top.add_argument("--json", action="store_true", help="改以 JSON 格式輸出")

    sub = top.add_subparsers(dest="command", required=True)

    p_get = sub.add_parser("get", help="抓法說列表與簡報 PDF、近兩季財報，取字收件並重建索引")
    p_get.add_argument("companies", nargs="+", metavar="公司", help="公司代號或名稱（可多家）")
    p_get.add_argument(
        "--months",
        type=int,
        default=toolbox.DEFAULT_MONTHS,
        help=f"簡報回溯月數（預設 {toolbox.DEFAULT_MONTHS} 個月；列表仍一次查整年）",
    )

    p_ask = sub.add_parser("ask", help="產出一頁包：相關簡報頁全文、近兩季財報數字與每段出處")
    p_ask.add_argument("company", metavar="公司", help="公司代號或名稱")
    p_ask.add_argument(
        "field",
        metavar="格子",
        help=f"查詢格子（{'／'.join(search.VALID_FIELDS)}）",
    )
    p_ask.add_argument("--cutoff", help="截止日 YYYY-MM-DD（預設今天，會印在第一行）")
    p_ask.add_argument(
        "--budget",
        type=int,
        default=toolbox.DEFAULT_BUDGET_TOKENS,
        help=f"約略 token 上限（預設 {toolbox.DEFAULT_BUDGET_TOKENS}）",
    )

    p_find = sub.add_parser("find", help="跨公司找簡報中的關鍵詞，列出命中原文與出處")
    p_find.add_argument("terms", nargs="+", metavar="詞", help="要找的一個或多個關鍵詞")
    p_find.add_argument("--cutoff", help="截止日 YYYY-MM-DD（預設今天）")
    p_find.add_argument(
        "--budget", type=int, default=toolbox.DEFAULT_BUDGET_TOKENS,
        help=f"約略 token 上限（預設 {toolbox.DEFAULT_BUDGET_TOKENS}）",
    )
    p_find.add_argument(
        "--per-company", type=int, default=search.DEFAULT_PER_DOC_LIMIT,
        help=f"每家公司最多列幾頁（預設 {search.DEFAULT_PER_DOC_LIMIT}）",
    )

    p_num = sub.add_parser("num", help="顯示該公司合併財報小表（含期別、單位、出處）")
    p_num.add_argument("company", metavar="公司", help="公司代號或名稱")

    p_page = sub.add_parser("page", help="將指定簡報頁轉成 PNG 圖片並開啟（限 macOS）")
    p_page.add_argument("company", metavar="公司", help="公司代號或名稱")
    p_page.add_argument("page_number", type=int, metavar="頁碼", help="1-based 頁碼")
    p_page.add_argument("--date", help="簡報日期 YYYY-MM-DD（省略時開最新一份）")
    p_page.add_argument("--sha", help="原件 SHA 前 8 碼以上（同一天有兩份簡報時用，rk ask 頁首印的是前 12 碼）")
    p_page.add_argument("--no-open", action="store_true", help="只產生 PNG 圖片檔，不呼叫 open 開啟")

    sub.add_parser("status", help="顯示資料夾內公司、最新日期、索引與上次抓取結果")

    p_check = sub.add_parser("check", help="唯讀核對筆記.md 或 JSON 裡的引文和數字")
    p_check.add_argument("note", nargs="?", type=Path, metavar="筆記.md", help="Markdown 筆記檔名")
    p_check.add_argument("--json", action="store_true", default=argparse.SUPPRESS, help="輸出 rk-check/v1")
    p_check.add_argument("--input", type=Path, metavar="檔案", help="rk-check-input/v1 JSON 檔名，搭配 --json")

    p_diff = sub.add_parser("diff", help="唯讀比對同一家公司兩份已收簡報，只列改動")
    p_diff.add_argument("company", metavar="公司", help="公司代號或名稱")
    p_diff.add_argument("--from", dest="from_date", help="舊簡報日期 YYYY-MM-DD（預設前一份）")
    p_diff.add_argument("--to", dest="to_date", help="新簡報日期 YYYY-MM-DD（預設截止日前最新一份）")
    p_diff.add_argument("--cutoff", help="截止日 YYYY-MM-DD（含當天，預設今天）")
    p_diff.add_argument("--budget", type=int, default=toolbox.DEFAULT_BUDGET_TOKENS, help="約略 token 上限（預設 2000）")

    market = sub.add_parser("market", help="抓取與檢視市場資料快取")
    actions = market.add_subparsers(dest="market_action", required=True)
    mfetch = actions.add_parser("fetch", help="抓取個股歷史市場資料")
    mfetch.add_argument("company", metavar="公司")
    mfetch.add_argument("--as-of", required=True, help="截止日或台北時間（給今天的日期等於現在）")
    mfetch.add_argument("--days", type=int, default=300)
    mfetch.add_argument("--finmind-env-file")
    mstatus = actions.add_parser("status", help="檢視快取期間與來源帳本")
    units = actions.add_parser("unit-check", help="從私人原件離線比對欄位單位，只輸出配對計數")
    for action in (market, mfetch, mstatus, units):
        action.add_argument("--market-dir", default=argparse.SUPPRESS)
        action.add_argument("--json", action="store_true", default=argparse.SUPPRESS)

    for command, help_text in (("card", "顯示一檔公司的三個週期證據卡"), ("scan", "並列多家公司的指標")):
        market = sub.add_parser(command, help=help_text)
        market.add_argument("company", metavar="公司" if command == "card" else "清單")
        market.add_argument("--as-of", required=True, help="截止日或台北時間 YYYY-MM-DDTHH:MM+08:00（給今天的日期等於現在）")
        market.add_argument("--offline", action="store_true", help="只讀既有來源快取")
        market.add_argument("--market-dir", help="市場資料私有目錄")
        market.add_argument("--json", action="store_true", default=argparse.SUPPRESS)
        if command == "scan":
            market.add_argument("--sort", metavar="指標ID", help="依此指標數字由大到小排列")

    evidence = sub.add_parser("evidence", help="從離線快取產生候選清單的證據")
    evidence.add_argument("--candidates", type=Path, required=True)
    evidence.add_argument("--as-of", required=True, help="截止日 YYYY-MM-DD（維持當天 23:59:59，供策略大腦匯入）")
    evidence.add_argument("--market-dir")
    evidence.add_argument("--json", action="store_true", default=argparse.SUPPRESS)

    return top


def main(
    argv: list[str] | None = None,
    *,
    fetcher_factory=None,
    pdftext_runner=None,
    search_mod=search,
    pins_path: Path | None = toolbox.DEFAULT_PINS_PATH,
    today=None,
    platform_name: str | None = None,
    renderer=None,
    opener=None,
    ledger_dir: str | Path | None = None,
    market_factory=None,
    market_compute=None,
    market_indicator_datasets=None,
    market_clock=None,
) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    home = args.home

    try:
        if args.command == "market":
            from relaylib.market import calendar, store
            import os

            market_dir = getattr(args, "market_dir", None) or os.environ.get("RK_MARKET_DIR")
            market_dir = market_dir or toolbox.resolve_rk_home(home) / "market"
            store_kwargs = dict(offline=args.market_action != "fetch", ledger_dir=ledger_dir,
                                finmind_env_file=getattr(args, "finmind_env_file", None))
            if market_clock is not None:
                store_kwargs["now_fn"] = market_clock
            cache = (market_factory or store.MarketStore)(market_dir, **store_kwargs)
            cache.home = home
            try:
                if args.market_action == "unit-check":
                    report = cache.unit_check()
                    code = 0 if any(group["paired"] for group in report.values()) else 3
                elif args.market_action == "status":
                    report = cache.status(as_of=cache.now().isoformat())
                    code = 0
                else:
                    as_of = calendar.resolve_as_of(args.as_of, cache.now())
                    limit = calendar.cutoff(as_of)
                    registry = toolbox.load_company_registry(toolbox.resolve_rk_home(home), pins_path=pins_path)
                    target = toolbox.resolve_company(args.company, registry)
                    report, code = store.fetch_company(cache, target["stock_code"], limit.date().isoformat(),
                                                       args.days, as_of)
            except RelayError as error:
                if error.code not in store.EXIT_CODES:
                    raise
                report = {"code": error.code, "detail": error.detail, "requests": cache.client.counts}
                code = store.EXIT_CODES[error.code]
            if args.json:
                print(jsjson.pretty(report), end="")
            else:
                for label, value in report.items():
                    print(label, store.packed(value))
            return code

        if args.command in ("card", "scan", "evidence"):
            from relaylib.market import card, evidence
            run = evidence.run if args.command == "evidence" else card.run
            rendered, status = run(args, pins_path=pins_path, store_factory=market_factory,
                                   compute=market_compute, clock=market_clock,
                                   indicator_datasets=market_indicator_datasets, ledger_dir=ledger_dir)
            print(rendered, end="")
            return status

        if args.command == "get":
            res = toolbox.run_get(
                args.companies,
                home=home,
                months=args.months,
                today=today,
                fetcher_factory=fetcher_factory,
                pdftext_runner=pdftext_runner,
                search_mod=search_mod,
                pins_path=pins_path,
                ledger_dir=ledger_dir,
                platform_name=platform_name,
            )
            rendered = jsjson.pretty(res) if args.json else toolbox.format_get_report(res)
            print(rendered, end="")
            return int(res["exit_code"])

        if args.command == "ask":
            res = toolbox.run_ask(
                args.company,
                args.field,
                home=home,
                cutoff=args.cutoff,
                budget=args.budget,
                search_mod=search_mod,
                pins_path=pins_path,
            )
            if args.json:
                print(jsjson.pretty(res), end="")
            else:
                print(res["text"], end="")
            return int(res["exit_code"])

        if args.command == "find":
            res = toolbox.run_find(
                args.terms,
                home=home,
                cutoff=args.cutoff,
                budget=args.budget,
                per_company=args.per_company,
                search_mod=search_mod,
            )
            print(jsjson.pretty(res) if args.json else res["text"], end="")
            return res["exit_code"]

        if args.command == "num":
            res = toolbox.run_num(args.company, home=home, pins_path=pins_path)
            if args.json:
                print(jsjson.pretty(res), end="")
            else:
                print(res["text"], end="")
            return int(res["exit_code"])

        if args.command == "page":
            res = toolbox.run_page(
                args.company,
                args.page_number,
                home=home,
                date=args.date,
                sha=args.sha,
                open_image=not args.no_open,
                platform_name=platform_name,
                renderer=renderer,
                opener=opener,
                pins_path=pins_path,
            )
            if args.json:
                print(jsjson.pretty(res), end="")
            else:
                print(
                    f"已轉出原頁：{res['stock_code']} {res['company_name']}｜{res['doc_date']}｜"
                    f"第 {res['page_number']} 頁｜原件 SHA：{res['original_sha256'][:12]}\n"
                    f"圖片：{res['image_path']}\n",
                    end="",
                )
            return int(res["exit_code"])

        if args.command == "status":
            res = toolbox.run_status(home=home, ledger_dir=ledger_dir, pins_path=pins_path)
            rendered = jsjson.pretty(res) if args.json else toolbox.format_status_report(res)
            print(rendered, end="")
            return int(res["exit_code"])

        if args.command == "diff":
            res = toolbox.run_diff(
                args.company,
                home=home,
                from_date=args.from_date,
                to_date=args.to_date,
                cutoff=args.cutoff,
                budget=args.budget,
                pins_path=pins_path,
            )
            print(jsjson.pretty(res) if args.json else res["text"], end="")
            return int(res["exit_code"])

        if args.command == "check":
            if args.json and args.input is not None and args.note is None:
                data = jsjson.loads(args.input.read_bytes())
                if (
                    not isinstance(data, dict) or set(data) != {"schema", "items"}
                    or data["schema"] != toolbox.SCHEMA_CHECK_INPUT
                ):
                    raise toolbox.RkError("check_input_invalid", "請提供 rk-check-input/v1")
                res = toolbox.check_items(data["items"], data_dir=home)
                rendered = jsjson.pretty(res)
            elif not args.json and args.input is None and args.note is not None:
                res, rendered = toolbox.check_note(args.note.read_text(encoding="utf-8"), data_dir=home)
            else:
                raise toolbox.RkError("check_input_invalid", "用法：rk check 筆記.md 或 rk check --json --input 檔案")
            print(rendered, end="")
            return toolbox.EXIT_NEEDS_HUMAN if res["summary"]["failed"] else toolbox.EXIT_OK

    except RelayError as error:
        if args.command in ("card", "scan", "evidence") and card.BANNED.search(
                jsjson.canonical([error.detail, getattr(error, "candidates", None)])):
            error = RelayError(error.code)
        if args.json and args.command != "check":
            payload = {"ok": False, "code": error.code, "detail": error.detail}
            cands = getattr(error, "candidates", None)
            if cands:
                payload["candidates"] = cands
            print(jsjson.pretty(payload), end="")
        else:
            print(toolbox.format_error_report(error), end="", file=sys.stderr)
        if args.command == "evidence" and error.code == "market_tool_commit_unknown":
            return toolbox.EXIT_NEEDS_HUMAN
        return toolbox.EXIT_ERROR
    except Exception as error:  # noqa: BLE001 - 不把檔案內容或秘密帶進 log
        if args.json and args.command != "check":
            print(jsjson.pretty({"ok": False, "code": "internal_error", "detail": type(error).__name__}), end="")
        else:
            print(f"錯誤（internal_error）：{type(error).__name__}\n", end="", file=sys.stderr)
        return toolbox.EXIT_ERROR

    return toolbox.EXIT_ERROR


if __name__ == "__main__":
    sys.exit(main())
