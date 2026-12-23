"""組合各週期的原始指標與可追溯出處，供 rk card、rk scan 共用。"""

from decimal import Decimal
from itertools import zip_longest
import os
from pathlib import Path
import re

from .. import financials, jsjson, toolbox
from ..common import RelayError, TAIPEI, TW_CODE, is_iso_date, parse_time, taipei_now, write_atomic
from . import calendar, rulers
from .indicators import History, Missing, compute_all
from .store import MarketStore, private_dir


RULER = rulers.VERSION
HORIZONS = {"short": "短線", "swing": "波段與動能", "medium": "中長期"}
VALUATION_MONTHS = 12 * (max(rulers.VALUATION_YEARS) + 1)
WINDOW_MONTHS = {"price": 14, "price_adj": 14, "inst": 2, "margin": 2, "sbl": 2,
                 "daytrade": 2, "tdcc": 4, "valuation": VALUATION_MONTHS,
                 "revenue": 16, "fin_q": 18, "index_tr": VALUATION_MONTHS, "industry_index": 3}
SCAN_COLUMNS = ("short.inst_streak", "short.volume_ratio", "short.daytrade_pct",
                "swing.ret_20d", "swing.relative_index_tr", "swing.relative_industry_index",
                "medium.revenue_yoy", "medium.eps_trend", "medium.pe_pctile_5y")
VOLUME_METRICS = {"short.volume_ratio", "short.daytrade_pct"} | {
    f"short.{institution}_volume_pct" for institution, label in rulers.INSTITUTIONS}
ARROWS = {"up": "↑", "down": "↓", "flat": "→", None: "—"}
UNITS = {"days": "日", "lots": "張", "pct": "%", "pp": "百分點", "multiple": "倍", "twd": "元"}
BANNED = re.compile("買進|賣出|推薦|建議|加碼|減碼|目標價|進場|出場|停損|停利")
PAGE_LIMIT = 2200
SOURCE_ERRORS = {"market_source_blocked", "market_daily_cap", "finmind_maintenance",
                 "finmind_token_missing", "market_source_error"}


def cutoff_time(value):
    if is_iso_date(value):
        return parse_time(value + "T23:59:59+08:00")
    if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?\+08:00", value):
        raise RelayError("invalid_as_of")
    return parse_time(value)


def private_folder(path):
    path = private_dir(path)
    if path.stat().st_uid != os.getuid():
        raise RelayError("market_dir_not_private")
    return path


def financial_evidence(home, code, name, cutoff):
    reports = []
    for path in sorted((home / "financials" / code).glob("*.json")):
        if path.is_symlink() or not path.is_file():
            continue
        report = toolbox._read_json_safe(path, "financial_record_corrupt")
        if not isinstance(report, dict) or report.get("company_code") != code:
            continue
        if not isinstance(report.get("period"), str):
            raise RelayError("financial_record_corrupt")
        available = toolbox.quarter_available_on(report["period"]) + "T23:59:00+08:00"
        captured = (report.get("source") or {}).get("captured_at")
        if parse_time(available) <= cutoff and captured and parse_time(captured) <= cutoff:
            reports.append(report)
    if not reports:
        return None
    slots = financials.consolidate_reports(reports)
    lines, needs_human = toolbox._render_financial_lines(slots)
    header = f"# {code} {name}".strip() + "｜合併財報單季數字"
    return {"stock_code": code, "company_name": name, "needs_human": needs_human,
            "exit_code": 3 if needs_human else 0, "period_count": len(slots),
            "text": "\n".join([header, ""] + lines) + "\n"}


def latest_deck(decks, code, cutoff):
    eligible = []
    for document in decks:
        if (document.get("stock_code") != code or document.get("eligible") is not True
                or document.get("original") != "verified" or document.get("intake_source") != "verified"
                or not is_iso_date(document.get("doc_date")) or document["doc_date"] > cutoff.date().isoformat()):
            continue
        captured = (document.get("verification") or {}).get("captured_at")
        if captured and parse_time(captured) <= cutoff:
            eligible.append(document)
    if eligible:
        return max(eligible, key=lambda item: (item["doc_date"], item["original_sha256"], item["source_url"]))
    return None


# Single-series rulers can only run short of trading sessions or of their own data.
DAILY_WINDOWS = {
    **{f"short.{field}_change_{lag}d": ("margin", lag + 1)
       for field in ("margin_balance", "short_balance") for lag in rulers.BALANCE_LAGS},
    "short.sbl_change": ("sbl", rulers.SBL_LAG + 1),
    "short.volume_ratio": ("price", rulers.VOLUME_SESSIONS),
    "short.gap": ("price_adj", rulers.GAP_LAG + 1),
    **{f"swing.ret_{lag}d": ("price_adj", lag + 1) for lag in rulers.RETURN_LAGS},
    **{f"swing.ma_{count}d": ("price_adj", count) for count in rulers.MA_SESSIONS},
    "swing.high_52w": ("price_adj", rulers.HIGH_52W_SESSIONS),
    "swing.atr_14d": ("price", rulers.ATR_SESSIONS + 1),
    "swing.drawdown": ("price_adj", rulers.DRAWDOWN_SESSIONS),
    **{f"medium.{field}_pctile_{years}y": ("valuation", years * rulers.SESSIONS_PER_YEAR)
       for field in ("pe", "pb") for years in rulers.VALUATION_YEARS},
}


def absent_daily_inputs(ident, history):
    try:
        if ident in DAILY_WINDOWS:
            dataset, count = DAILY_WINDOWS[ident]
            history.days(dataset, count)
            return {dataset}
        if ident in ("short.inst_streak", "short.trust_streak", "short.dealer_streak"):
            latest = history.days("inst", 1)[0]
            end = history.sessions.index(latest) + 1
            dates = history.sessions[max(0, end - rulers.STREAK_LIMIT):end]
            # B7 already ruled out a zero or reversal before the gap.
            return {"inst"} if any(day not in history.series["inst"] for day in dates) else {"index_tr"}
        if ident.startswith("short.") and ident.endswith("_volume_pct"):
            dates = history.days("inst", rulers.VOLUME_SESSIONS)
            windows = {"price": dates, "inst": dates[-1:]}
        elif ident == "short.daytrade_pct":
            day = history.days("daytrade", 1)
            windows = {"daytrade": day}
            record = history.series["daytrade"].get(day[0])
            if record and record["values"].get("daytrade_ratio") is None:
                windows["price"] = day
        elif ident in ("swing.relative_index_tr", "swing.relative_industry_index"):
            dataset = ident.split("relative_", 1)[1]
            dates = history.days(dataset, rulers.RELATIVE_LAG + 1)
            endpoints = (dates[0], dates[-1])
            windows = {"price_adj": endpoints, dataset: endpoints}
        else:
            return set()
    except Missing as error:
        return {"index_tr"} if str(error) == "insufficient_history" else set()
    return {dataset for dataset, dates in windows.items() if any(day not in history.series[dataset] for day in dates)}


def industry_note(basis):
    return f" 分類取自 as-of 之後（快照日期 {basis['snapshot_date']}）" if basis else ""


def build_card(store, compute, target, *, cutoff, home, decks, clock, indicator_datasets):
    code = target["stock_code"]
    if not TW_CODE.fullmatch(code):
        raise RelayError("invalid_co_id")
    end, as_of = cutoff.date().isoformat(), cutoff.isoformat()
    missing = set()
    gap_counts = {}
    coverage_cache = {}

    def coverage_for(dataset, asset, start, finish):
        key = (dataset, asset, start, finish)
        if key not in coverage_cache:
            try:
                coverage_cache[key] = store.coverage(dataset, asset, start, finish, as_of=as_of)
            except RelayError as error:
                if error.code not in SOURCE_ERRORS:
                    raise
                coverage_cache[key] = {"reason": error.code}
        return coverage_cache[key]

    def read(dataset, asset, start=None):
        start = start or toolbox.subtract_months(cutoff.date(), WINDOW_MONTHS[dataset]).isoformat()
        if dataset in ("revenue", "fin_q"):
            start = start[:7] + "-01"
        try:
            rows = [row for row in store.rows(dataset, asset, start, end, as_of=as_of)
                    if start <= row["date"] <= end and parse_time(row["available_at"]) <= cutoff]
        except RelayError as error:
            if error.code not in SOURCE_ERRORS:
                raise
            missing.add((dataset, error.code))
            return []
        if dataset == "daytrade" or not rows:
            coverage = coverage_for(dataset, asset, start, end)
            if dataset == "daytrade" and "gap_counts" in coverage:
                gap_counts.update(coverage["gap_counts"])
                for reason in ("source_missing", "not_fetched"):
                    if gap_counts[reason]:
                        missing.add((dataset, reason))
            elif not rows:
                missing.add((dataset, coverage.get("reason") or "no_data"))
            if coverage.get("reason") in SOURCE_ERRORS | {"source_error", "unit_unconfirmed", "no_source"}:
                missing.add((dataset, coverage["reason"]))
        return rows

    session_count = max(rulers.VALUATION_YEARS) * rulers.SESSIONS_PER_YEAR + 1
    index_start = toolbox.subtract_months(cutoff.date(), WINDOW_MONTHS["index_tr"]).isoformat()
    benchmark = read("index_tr", "TAIEX_TR", index_start)
    if hasattr(store, "hidden_calendar_dates"):
        hidden_days = store.hidden_calendar_dates(index_start, end, as_of=as_of)
        if hidden_days:
            benchmark = sorted(benchmark + [
                {"schema": "market-row/v1", "dataset": "index_tr", "code": "TAIEX_TR",
                 "date": d, "available_at": d + "T17:30:00+08:00", "revision": 0,
                 "values": {"close": None}, "units": {"close": "points"},
                 "source": {"kind": "fixture", "ref": "hidden_prerelease",
                            "fetched_at": d + "T17:30:00+08:00", "raw_sha256": "0" * 64}}
                for d in hidden_days], key=lambda r: r["date"])
    benchmark = benchmark[-session_count:]
    if any(r["values"].get("close") is None for r in benchmark):
        missing.add(("index_tr", "not_fetched"))
    first_session = benchmark[0]["date"] if len(benchmark) == session_count else None
    try:
        industry = store.industry_of(code, as_of=as_of)
    except RelayError as error:
        if error.code not in SOURCE_ERRORS:
            raise
        industry = None
        missing.add(("industry_index", error.code))
    industry_basis = None
    if industry and industry.get("basis") == "later_snapshot":
        industry_basis = {key: industry[key] for key in ("basis", "snapshot_date")}
    industry_rows = read("industry_index", industry["index_code"]) if industry else None
    if not industry and not any(dataset == "industry_index" for dataset, reason in missing):
        missing.add(("industry_index", "no_data"))
    starts = {"valuation": first_session}
    daytrade_sessions = rulers.TPEX_DAYTRADE_LAG + 2
    if len(benchmark) >= daytrade_sessions:
        starts["daytrade"] = benchmark[-daytrade_sessions]["date"]
    company_rows = {dataset: read(dataset, code, starts.get(dataset)) for dataset in WINDOW_MONTHS
                    if dataset not in ("index_tr", "industry_index")}
    document = latest_deck(decks, code, cutoff)
    name = (document or {}).get("company_name") or ""
    if BANNED.search(name):
        name = ""
    numbers = financial_evidence(home, code, name, cutoff)
    if numbers and BANNED.search(numbers["text"]):
        numbers = None
        missing.add(("rk num", "source_word"))
    elif not numbers or numbers["needs_human"]:
        missing.add(("rk num", "needs_human" if numbers else "no_data"))
    citation = {key: document[key] for key in ("doc_date", "original_sha256", "source_url")} if document else None
    deck_reason = None
    if not citation:
        deck_reason = "no_data"
    elif BANNED.search(citation["source_url"]):
        citation, deck_reason = None, "source_word"
    if deck_reason:
        missing.add(("deck", deck_reason))
    metrics = compute(company_rows, code=code, as_of=as_of, ruler=RULER,
                      benchmark_rows=benchmark, industry_rows=industry_rows, rk_num=numbers)
    sections = {key: [] for key in HORIZONS}
    directions = []
    scopes = {(row["code"], row["date"], row["revision"]): row["source"].get("volume_scope", "unknown")
              for row in company_rows["price"]}
    source_gaps = {dataset for dataset, reason in missing}
    history = None
    for metric in metrics:
        refs = []
        for ref in metric["inputs"]:
            if ref.get("dataset") == "price":
                scope = scopes.get((ref["code"], ref["date"], ref["revision"]))
                if scope is not None:
                    if scope not in ("incl_block", "excl_block", "unknown"):
                        raise RelayError("market_volume_scope_invalid")
                    ref = dict(ref, volume_scope=scope)
            refs.append(ref)
        metric = dict(metric, inputs=refs)
        if metric["id"] == "short.daytrade_pct" and gap_counts:
            metric["gap_counts"] = gap_counts
        if BANNED.search(metric.get("label", "")):
            metric = dict(metric, label=metric["id"])
        if industry_basis and metric["id"] == "swing.relative_industry_index":
            metric["label"] += industry_note(industry_basis)
        sections[metric["horizon"]].append(metric)
        if metric["id"] == "medium.rk_num":
            continue
        directions.append({key: metric[key] for key in ("id", "horizon", "direction")})
        if metric["missing"]:
            required = indicator_datasets[metric["id"]]
            if metric["missing"] == "insufficient_history":
                if history is None:
                    series = dict(company_rows, index_tr=benchmark, industry_index=industry_rows or [])
                    history = History({key: {row["date"]: row for row in rows} for key, rows in series.items()}, cutoff)
                absent = absent_daily_inputs(metric["id"], history)
                if absent:
                    for dataset in absent - source_gaps:
                        missing.add((dataset, "insufficient_history"))
                    continue
            if metric["id"] == "short.daytrade_pct" and gap_counts.get("awaiting_final") and not company_rows["daytrade"]:
                continue
            if source_gaps.isdisjoint(required):
                if metric["missing"] == "no_data" and refs:
                    last = refs[-1]
                    dataset, asset, date = last["dataset"], last["code"], last["date"]
                    reason = coverage_for(dataset, asset, date, date).get("reason")
                    missing.add((dataset, reason if reason in SOURCE_ERRORS | {"unit_unconfirmed", "source_error"} else "no_data"))
                    continue
                datasets = {ref["dataset"] for ref in refs if "dataset" in ref} or required
                for dataset in datasets:
                    missing.add((dataset, metric["missing"]))
    sections["medium"].append({"id": "medium.deck", "source": citation, "missing": deck_reason})
    gaps = []
    for dataset, reason in sorted(missing):
        gap = {"dataset": dataset, "reason": reason}
        if dataset == "daytrade" and reason in ("source_missing", "not_fetched") and gap_counts.get(reason):
            gap["count"] = gap_counts[reason]
        gaps.append(gap)
    body = {"code": code, "name": name, "as_of": as_of, "ruler": RULER, "sections": sections,
            "directions": directions,
            "missing": gaps,
            "inputs_sha256": jsjson.fingerprint([company_rows, benchmark, industry, industry_rows, numbers, citation, gap_counts])}
    if industry_basis:
        body["industry_basis"] = industry_basis
    if BANNED.search(jsjson.canonical(body)):
        raise RelayError("market_card_source_word")
    return {"schema": "rk-card/v1", "body": body, "card_sha256": jsjson.fingerprint(body),
            "meta": {"program": "unknown", "generated_at": clock().astimezone(TAIPEI).isoformat()}}


def save_card(root, card):
    body = card["body"]
    folder = private_folder(private_folder(root / "cards") / body["code"])
    path = folder / (body["as_of"] + "-" + card["card_sha256"][:12] + ".json")
    write_atomic(path, jsjson.pretty(card))


def metric_line(metric):
    if metric["missing"]:
        return None
    inputs = [item for item in metric["inputs"] if "dataset" in item]
    date = max((item["date"] for item in inputs), default=metric["as_of"][:10])
    sources = "+".join(dict.fromkeys(item["dataset"] for item in inputs))
    if metric["id"] in VOLUME_METRICS:
        scopes = {item.get("volume_scope") for item in inputs}
        if "excl_block" in scopes:
            sources += "（不含鉅額）"
        if "unknown" in scopes:
            sources += "（鉅額口徑未知）"
    return f"{metric['label']} {metric['value']}{UNITS[metric['unit']]}｜{date} {sources}"


def missing_line(item):
    reason = "單位未確認" if item["reason"] == "unit_unconfirmed" else item["reason"]
    return "缺：" + item["dataset"] + "（" + reason + "）"


def render_card(card, indicator_datasets):
    body = card["body"]
    note = industry_note(body.get("industry_basis"))
    sections = body["sections"]
    display_name = body["name"] if len(body["name"]) <= 40 else body["name"][:39] + "…"
    lines = [f"{body['code']} {display_name}｜{body['as_of']}｜暫定"]
    groups = {}
    gaps = {key: [] for key in HORIZONS}
    directions = []
    references = []
    for horizon, title in HORIZONS.items():
        group = []
        column = []
        for metric in sections[horizon]:
            if metric["id"] == "medium.deck":
                doc = metric["source"]
                if doc:
                    references.append(f"簡報 {doc['doc_date']}｜SHA {doc['original_sha256'][:12]}")
            elif metric["id"] == "medium.rk_num":
                payload = metric.get("payload") or {}
                if payload.get("needs_human"):
                    references.append("財報缺件或版本待核對，詳見 --json 的 rk num")
                else:
                    financial = [line for line in payload.get("text", "").splitlines() if line.startswith("- ")]
                    for line in financial[-4:]:
                        locator = re.search(r"；SHA:([a-f0-9]{12})", line)
                        heading, _, value = line.partition("：")
                        references.append(heading + "：" + value.split("（", 1)[0] + "｜rk num"
                                          + (" SHA " + locator.group(1) if locator else ""))
            else:
                line = metric_line(metric)
                if line:
                    group.append(line)
                counts = metric.get("gap_counts", {})
                categories = (("awaiting_final", "尚未定案"), ("source_missing", "來源沒有"), ("not_fetched", "未抓"))
                notes = [f"{label} {counts[key]} 日" for key, label in categories if counts.get(key)]
                if notes:
                    gaps[horizon].append("當沖：" + "、".join(notes))
                column.append((metric["label"], ARROWS[metric["direction"]]))
        groups[title] = group
        directions.append(column)
    for item in body["missing"]:
        dataset = item["dataset"]
        horizon = next((key for key in HORIZONS if any(dataset in indicator_datasets.get(metric["id"], ())
                        for metric in sections[key])), "medium")
        gaps[horizon].append(missing_line(item) + (note if dataset == "industry_index" else ""))

    def direction_label(label, limit):
        if limit and len(label) > limit and not (note and label.endswith(note)):
            return label[:limit - 1] + "…"
        return label

    def page(label_limit=None):
        parts = list(lines)
        for horizon, title in HORIZONS.items():
            parts.extend([title] + groups[title] + gaps[horizon])
        parts.extend(references + ["三個週期方向並排", "\t".join(HORIZONS.values())])
        columns = [[direction_label(label, label_limit) + arrow for label, arrow in column] for column in directions]
        parts.extend("\t".join(row).rstrip() for row in zip_longest(*columns, fillvalue=""))
        return "\n".join(parts) + "\n"

    rendered = page()
    if len(rendered) > PAGE_LIMIT:
        lines.append("完整指標與出處見 --json")
        while len(page(18)) > PAGE_LIMIT and any(len(group) > 1 for group in groups.values()):
            max(groups.values(), key=lambda group: (len(group), sum(map(len, group)))).pop()
        rendered = page(18)
    if len(rendered) > PAGE_LIMIT:
        raise RelayError("market_card_page_too_long")
    return rendered


def scan_queries(value):
    path = Path(value)
    if "," not in value and path.is_file():
        value = path.read_text(encoding="utf-8-sig")
    queries = [item.strip() for item in re.split(r"[,\n]", value) if item.strip()]
    if not queries:
        raise RelayError("market_scan_empty")
    return queries


def scan_table(cards, sort):
    rows = []
    available = set()
    for card in cards:
        body = card["body"]
        values = {item["id"]: item["value"] for group in body["sections"].values() for item in group
                  if item["id"] not in ("medium.deck", "medium.rk_num")}
        available.update(values)
        rows.append({"code": body["code"], "name": body["name"], "values": values,
                     "card_sha256": card["card_sha256"], "missing": body["missing"]})
    columns = [key for key in SCAN_COLUMNS if key in available]
    if sort:
        if sort not in available:
            raise RelayError("market_sort_unknown")
        if sort not in columns:
            columns.append(sort)
        def order(row):
            value = row["values"].get(sort)
            return (value is None, -Decimal(value) if value is not None else 0)
        rows.sort(key=order)
    for row in rows:
        row["values"] = {key: row["values"].get(key) for key in columns}
    return {"as_of": cards[0]["body"]["as_of"], "columns": columns, "rows": rows}


def run(args, *, pins_path, store_factory=None, compute=None, clock=None, indicator_datasets=None, ledger_dir=None):
    clock_fn = clock or taipei_now
    as_of = calendar.resolve_as_of(args.as_of, clock_fn())
    cutoff = cutoff_time(as_of)
    home = toolbox.resolve_rk_home(args.home)
    registry = toolbox.load_company_registry(home, pins_path=pins_path)
    queries = scan_queries(args.company) if args.command == "scan" else [args.company]
    targets = [toolbox.resolve_company(query, registry) for query in queries]
    root = private_folder(args.market_dir or os.environ.get("RK_MARKET_DIR") or home / "market")
    compute = compute or compute_all
    if indicator_datasets is None:
        indicator_datasets = rulers.INDICATOR_DATASETS
    store = (store_factory or MarketStore)(root, offline=args.offline, ledger_dir=ledger_dir, now_fn=clock)
    store.home = home
    decks = toolbox.load_verified_decks(home)
    cards = [build_card(store, compute, target, cutoff=cutoff, home=home, decks=decks, clock=clock or taipei_now,
                        indicator_datasets=indicator_datasets)
             for target in targets]
    if args.command == "card":
        rendered = jsjson.pretty(cards[0]) if args.json else render_card(cards[0], indicator_datasets)
    else:
        table = scan_table(cards, args.sort)
        if args.json:
            rendered = jsjson.pretty(table)
        else:
            columns = table["columns"]
            lines = ["\t".join(["代號", "公司", *columns, "card_sha256", "缺資料"])]
            for row in table["rows"]:
                cells = [row["values"].get(key) or "缺" for key in columns]
                gaps = "、".join(missing_line(item) for item in row["missing"])
                lines.append("\t".join([row["code"], row["name"], *cells, row["card_sha256"], gaps]))
            rendered = "\n".join(lines) + "\n"
    for card in cards:
        save_card(root, card)
    reasons = {gap["reason"] for card in cards for gap in card["body"]["missing"]}
    if "market_source_blocked" in reasons:
        return rendered, 42
    if "market_daily_cap" in reasons:
        return rendered, 43
    return rendered, 3 if reasons else 0
