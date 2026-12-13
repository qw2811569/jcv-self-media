"""組合各週期的原始指標與可追溯出處，供 rk card、rk scan 共用。"""

import datetime as dt
from decimal import Decimal
import os
from pathlib import Path
import re

from .. import financials, jsjson, toolbox
from ..common import RelayError, TAIPEI, TW_CODE, is_iso_date, parse_time, taipei_now, write_atomic


RULER = "market-rulers/v0-provisional"
HORIZONS = {"short": "短線", "swing": "波段與動能", "medium": "中長期"}
WINDOW_MONTHS = {"price": 14, "price_adj": 14, "inst": 2, "margin": 2, "sbl": 2,
                 "daytrade": 2, "foreign_hold": 2, "tdcc": 4, "valuation": 60,
                 "revenue": 16, "fin_q": 18, "index_tr": 14, "industry_index": 14}
ARROWS = {"up": "↑", "down": "↓", "flat": "→", None: "缺"}
BANNED = re.compile("買進|賣出|推薦|建議|加碼|減碼|目標價|進場|出場|停損|停利")
PAGE_LIMIT = 2200


def cutoff_time(value):
    if is_iso_date(value):
        return parse_time(value + "T23:59:59+08:00")
    if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?\+08:00", value):
        raise RelayError("invalid_as_of")
    return parse_time(value)


def private_root(path):
    path = Path(path).expanduser().absolute()
    if ".." in path.parts:
        raise RelayError("market_dir_invalid")
    for folder in (*reversed(path.parents), path):
        if folder.is_symlink():
            raise RelayError("state_symlink")
        marker = folder / ".git"
        if (folder.name == ".git" or marker.exists() or marker.is_symlink()
                or ((folder / "HEAD").is_file() and (folder / "objects").is_dir())):
            raise RelayError("market_dir_inside_git")
        if not folder.exists():
            folder.mkdir(mode=0o700, exist_ok=True)
    private_folder(path)
    return path


def private_folder(path):
    if path.is_symlink():
        raise RelayError("state_symlink")
    path.mkdir(mode=0o700, exist_ok=True)
    stat = path.stat()
    if not path.is_dir() or stat.st_mode & 0o077 or stat.st_uid != os.getuid():
        raise RelayError("market_dir_not_private")
    return path


def financial_evidence(home, code, name, cutoff):
    reports = []
    for path in sorted((home / "financials" / code).glob("*.json")):
        if path.is_symlink() or not path.is_file():
            continue
        report = jsjson.loads(path.read_bytes())
        if report.get("company_code") != code:
            continue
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
        if document["stock_code"] != code or document["doc_date"] > cutoff.date().isoformat():
            continue
        captured = (document.get("verification") or {}).get("captured_at")
        if captured and parse_time(captured) <= cutoff:
            eligible.append(document)
    if eligible:
        doc = max(eligible, key=lambda item: (item["doc_date"], item["original_sha256"], item["source_url"]))
        return {key: doc[key] for key in ("doc_date", "original_sha256", "source_url")}
    return None


def build_card(store, compute, target, *, cutoff, home, decks, clock):
    code, name = target["stock_code"], target["company_name"] or ""
    if not TW_CODE.fullmatch(code):
        raise RelayError("invalid_co_id")
    end, as_of = cutoff.date().isoformat(), cutoff.isoformat()
    missing = set()

    def read(dataset, asset):
        start = toolbox.subtract_months(cutoff.date(), WINDOW_MONTHS[dataset]).isoformat()
        rows = [row for row in store.rows(dataset, asset, start, end, as_of=as_of)
                if start <= row["date"] <= end and parse_time(row["available_at"]) <= cutoff]
        if not rows:
            coverage = store.coverage(dataset, asset, start, end, as_of=as_of)
            missing.add((dataset, coverage.get("reason") or "no_data"))
        return rows

    company_rows = {dataset: read(dataset, code) for dataset in WINDOW_MONTHS
                    if dataset not in ("index_tr", "industry_index")}
    benchmark = read("index_tr", "TAIEX_TR")
    industry = store.industry_of(code, as_of=as_of)
    industry_rows = read("industry_index", industry["index_code"]) if industry else None
    if not industry:
        missing.add(("industry_index", "no_data"))
    numbers = financial_evidence(home, code, name, cutoff)
    if not numbers or numbers["needs_human"]:
        missing.add(("rk_num", "needs_human" if numbers else "no_data"))
    citation = latest_deck(decks, code, cutoff)
    if not citation:
        missing.add(("deck", "no_data"))
    metrics = compute(company_rows, code=code, as_of=as_of, ruler=RULER,
                      benchmark_rows=benchmark, industry_rows=industry_rows, rk_num=numbers)
    sections = {key: [] for key in HORIZONS}
    directions = []
    for metric in metrics:
        sections[metric["horizon"]].append(metric)
        if metric["id"] == "medium.rk_num":
            continue
        directions.append({key: metric[key] for key in ("id", "horizon", "direction")})
        if metric["missing"]:
            datasets = {row["dataset"] for row in metric["inputs"] if "dataset" in row}
            for dataset in datasets or {metric["id"]}:
                missing.add((dataset, metric["missing"]))
    sections["medium"].append({"id": "medium.deck", "source": citation,
                               "missing": None if citation else "no_data"})
    body = {"code": code, "name": name, "as_of": as_of, "ruler": RULER, "sections": sections,
            "directions": directions,
            "missing": [{"dataset": dataset, "reason": reason} for dataset, reason in sorted(missing)],
            "inputs_sha256": jsjson.fingerprint([company_rows, benchmark, industry, industry_rows, numbers, citation])}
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
    return f"{metric['label']} {metric['value']} {metric['unit'] or ''}｜{date} {sources}"


def render_card(card):
    body = card["body"]
    sections = body["sections"]
    lines = [f"{body['code']} {body['name']}｜{body['as_of']}｜暫定"]
    groups = {}
    references = []
    for horizon, title in HORIZONS.items():
        group = []
        for metric in sections[horizon]:
            if metric["id"] == "medium.deck":
                doc = metric["source"]
                if doc:
                    references.append(f"簡報 {doc['doc_date']}｜SHA {doc['original_sha256'][:12]}")
            elif metric["id"] == "medium.rk_num":
                payload = metric.get("payload") or {}
                financial = [line for line in payload.get("text", "").splitlines() if line.startswith("- ")]
                for line in financial[-4:]:
                    references.append(line.split("；http", 1)[0].rstrip("）") + "）")
            else:
                line = metric_line(metric)
                if line:
                    group.append(line)
        groups[title] = group
    gaps = ["缺：" + item["dataset"] + "（" + item["reason"] + "）" for item in body["missing"]]
    tail = ["三個週期方向並排"]
    for horizon, title in HORIZONS.items():
        items = [item for item in sections[horizon] if item["id"] not in ("medium.rk_num", "medium.deck")]
        tail.append(title + "｜" + " ".join(item["label"] + ARROWS[item["direction"]] for item in items))

    def page():
        parts = list(lines)
        for title, group in groups.items():
            parts.extend([title] + group)
        return "\n".join(parts + references + gaps + tail) + "\n"

    rendered = page()
    if len(rendered) > PAGE_LIMIT:
        lines.append("完整指標與出處見 --json")
        while len(page()) > PAGE_LIMIT and any(len(group) > 1 for group in groups.values()):
            max(groups.values(), key=lambda group: (len(group), sum(map(len, group)))).pop()
        rendered = page()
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
    columns = []
    for card in cards:
        body = card["body"]
        values = {item["id"]: item["value"] for group in body["sections"].values() for item in group
                  if item["id"] not in ("medium.deck", "medium.rk_num")}
        columns.extend(key for key in values if key not in columns)
        rows.append({"code": body["code"], "name": body["name"], "values": values,
                     "card_sha256": card["card_sha256"], "missing": body["missing"]})
    if sort:
        if sort not in columns:
            raise RelayError("market_sort_unknown")
        def order(row):
            value = row["values"].get(sort)
            return (value is None, -Decimal(value) if value is not None else 0)
        rows.sort(key=order)
    return {"as_of": cards[0]["body"]["as_of"], "columns": columns, "rows": rows}


def run(args, *, pins_path, store_factory=None, compute=None, clock=None):
    cutoff = cutoff_time(args.as_of)
    home = toolbox.resolve_rk_home(args.home)
    registry = toolbox.load_company_registry(home, pins_path=pins_path)
    queries = scan_queries(args.company) if args.command == "scan" else [args.company]
    targets = [toolbox.resolve_company(query, registry) for query in queries]
    root = private_root(args.market_dir or os.environ.get("RK_MARKET_DIR") or home / "market")
    if store_factory is None:
        from .store import MarketStore as store_factory
    if compute is None:
        from .indicators import compute_all as compute
    store = store_factory(root, offline=args.offline)
    decks = toolbox.load_verified_decks(home)
    cards = [build_card(store, compute, target, cutoff=cutoff, home=home, decks=decks, clock=clock or taipei_now)
             for target in targets]
    if args.command == "card":
        rendered = jsjson.pretty(cards[0]) if args.json else render_card(cards[0])
    else:
        table = scan_table(cards, args.sort)
        if args.json:
            rendered = jsjson.pretty(table)
        else:
            columns = table["columns"]
            lines = ["\t".join(["代號", "公司", *columns, "card_sha256", "缺資料"])]
            for row in table["rows"]:
                cells = [row["values"].get(key) or "缺" for key in columns]
                gaps = "、".join("缺：" + item["dataset"] + "（" + item["reason"] + "）" for item in row["missing"])
                lines.append("\t".join([row["code"], row["name"], *cells, row["card_sha256"], gaps]))
            rendered = "\n".join(lines) + "\n"
    for card in cards:
        save_card(root, card)
    return rendered, 3 if any(card["body"]["missing"] for card in cards) else 0
