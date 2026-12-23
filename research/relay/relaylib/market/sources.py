"""Market-source requests, shared quotas and conversion to market-row/v1 units."""
import calendar as monthcalendar
from collections import defaultdict
from dataclasses import dataclass, field
import csv
import datetime as dt
from decimal import Decimal, InvalidOperation
import hashlib
import io
import json
from pathlib import Path
import re
import socket
from urllib import error, parse, request as http

from .. import fetch, prices, toolbox
from ..common import RelayError, TAIPEI
from . import calendar

UNITS = {
    "price": {**dict.fromkeys(("open", "high", "low", "close"), "twd"), "volume": "shares", "turnover": "twd"},
    "price_adj": dict.fromkeys(("open", "high", "low", "close"), "twd"),
    "index_tr": {"close": "points"}, "industry_index": {"close": "points"},
    "inst": dict.fromkeys(("foreign_net", "trust_net", "dealer_net", "total_net"), "lots"),
    "margin": dict.fromkeys(("margin_balance", "margin_change", "short_balance", "short_change"), "lots"),
    "sbl": {"sbl_sell": "lots", "sbl_balance": "lots"},
    "daytrade": {"daytrade_volume": "shares", "daytrade_ratio": "pct"},
    "foreign_hold": {"foreign_ratio": "pct"},
    "valuation": {"pe": "times", "pb": "times", "dividend_yield": "pct"},
    "tdcc": {"holders_total": "persons", "big400_ratio": "pct", "big1000_ratio": "pct", "small50_ratio": "pct"},
    "revenue": {"revenue": "twd", "revenue_yoy": "pct"},
    "fin_q": {"revenue": "twd", "gross_profit": "twd", "gross_margin": "pct", "eps": "twd"},
}
FM = dict(zip(UNITS, (
    "TaiwanStockPrice", "TaiwanStockPriceAdj", "TaiwanStockTotalReturnIndex", None,
    "TaiwanStockInstitutionalInvestorsBuySell", "TaiwanStockMarginPurchaseShortSale",
    "TaiwanDailyShortSaleBalances", "TaiwanStockDayTrading", "TaiwanStockShareholding",
    "TaiwanStockPER", "TaiwanStockHoldingSharesPer", "TaiwanStockMonthRevenue",
    "TaiwanStockFinancialStatements")))
INDEX_IDS = {"TAIEX_TR": "TAIEX", "TPEX_TR": "TPEx"}
LIMITS = {"twse": (100, 5), "tpex": (100, 5), "tdcc": (20, 5), "finmind": (300, 2),
          "mops": (fetch.DEFAULT_DAILY_LIMIT, fetch.DEFAULT_MIN_INTERVAL)}
BASE = "https://www.twse.com.tw/rwd/zh/"
OTC = "https://www.tpex.org.tw/www/zh-tw/"


@dataclass
class Request:
    kind: str
    endpoint: str
    url: str
    params: dict
    date: str = ""
    vintage: str = ""
    payload: bytes = field(default=None, repr=False)
    sample: str = None

    @property
    def ref(self):
        query = parse.urlencode(sorted(self.params.items()))
        ref = self.endpoint + ("?" + query if query else "")
        if self.endpoint in ("1-5", "TaiwanStockHoldingSharesPer"):
            return ref + "#big400_ratio>=400001shares,big1000_ratio>=1000001shares,small50_ratio<=50000shares"
        if self.endpoint == "TWT93U":
            return ref + "#sbl_sell=shares,sbl_balance=shares"
        if self.endpoint in ("tpex_margin_sbl", "TaiwanDailyShortSaleBalances"):
            return ref + "#sbl_sell=unit_unconfirmed,sbl_balance=unit_unconfirmed"
        if self.endpoint in ("MI_MARGN", "tpex_mainboard_margin_balance"):
            return ref + "#margin_balance,margin_change,short_balance,short_change=unit_unconfirmed"
        if self.endpoint == "TaiwanStockMarginPurchaseShortSale":
            return ref + "#margin_balance,margin_change=lots;short_balance,short_change=unit_unconfirmed"
        return ref

    def key(self):
        return [self.kind, self.url, self.ref, self.vintage]


def source_error(endpoint, reason):
    return RelayError("market_source_error", f"{endpoint}: {reason}" if endpoint else reason)


class Client:
    def __init__(self, env_file, transports, ledger_dir, now):
        self.env_file = env_file
        self.finmind = env_file is not None
        self.transports = transports or {}
        self.ledger_dir = Path(ledger_dir) if ledger_dir else None
        self.now = now
        self.counts = dict.fromkeys(LIMITS, 0)

    def _directory(self, kind):
        if kind == "mops" and self.ledger_dir is None:
            return fetch.default_ledger_dir()
        root = self.ledger_dir or Path.home() / ".local/state/jcv-self-media/market-fetch-ledger"
        return root / kind

    def _ledger(self, kind):
        from .store import safe_path, private_dir
        path = private_dir(self._directory(kind))
        today = self.now().astimezone(TAIPEI).date().isoformat()
        for name in (today + ".json", "pacing.json", ".lock-mops-fetch"):
            safe_path(path / name)
        return fetch.FetchLedger(path, today)

    def usage(self):
        from .store import safe_path
        today = self.now().astimezone(TAIPEI).date().isoformat()
        return {kind: self._ledger(kind).snapshot()["count"]
                if safe_path(self._directory(kind) / (today + ".json")).exists() else 0 for kind in LIMITS}

    def get(self, req):
        if req.payload is not None:
            return req.payload
        if req.kind == "finmind":
            until = prices.finmind_maintenance_until(self.now())
            if until:
                raise prices.maintenance_error(until)
        headers = {"User-Agent": "rk-market/1", "Accept": "*/*"}
        transport = self.transports.get(req.kind)
        if req.kind == "finmind" and transport is None:
            headers["Authorization"] = "Bearer " + prices.read_finmind_env_file(self.env_file)
        limit, interval = LIMITS[req.kind]
        ledger = self._ledger(req.kind)
        with ledger.acquire_slot(daily_limit=limit, min_interval=interval, now_fn=self.now) as slot:
            if not slot["allowed"]:
                raise RelayError("market_daily_cap" if slot["code"] == "daily_cap_reached" else "market_source_blocked")
            self.counts[req.kind] += 1
            try:
                if transport:
                    status, raw = transport(req)
                else:
                    url = req.url + ("?" + parse.urlencode(req.params) if req.params else "")
                    opener = http.build_opener(prices.NoRedirect())
                    with opener.open(http.Request(url, headers=headers), timeout=50) as reply:
                        status, raw = reply.status, reply.read(32 * 1024 * 1024 + 1)
            except error.HTTPError as exc:
                status, raw = exc.code, b""
            except (OSError, ValueError) as exc:
                # urllib can wrap a socket timeout in URLError.
                cause = exc.reason if isinstance(exc, error.URLError) else exc
                reason = "timeout" if isinstance(cause, (TimeoutError, socket.timeout)) else "network"
                raise source_error(req.endpoint, reason) from None
            if status in (403, 429) or fetch.detect_security_block(raw[:16384]):
                slot["mark_blocked"]("source_blocked", req.endpoint, self.now().isoformat())
                raise RelayError("market_source_blocked")
            if status != 200:
                if not isinstance(status, int) or isinstance(status, bool):
                    raise source_error(req.endpoint, "shape")
                raise source_error(req.endpoint, f"http_{status:d}")
            if len(raw) > 32 * 1024 * 1024:
                raise source_error(req.endpoint, "response_too_large")
            if req.kind != "tdcc":
                try:
                    body = json.loads(raw)
                except (ValueError, UnicodeError):
                    raise source_error(req.endpoint, "parse") from None
                if not isinstance(body, (list, dict)):
                    raise source_error(req.endpoint, "shape")
                if req.kind in ("twse", "tpex") and isinstance(body, dict) and "stat" in body:
                    status_text = str(body["stat"]).lower()
                    if status_text != "ok" and not any(word in status_text for word in ("沒有符合", "查無", "無資料", "沒有資料")):
                        raise source_error(req.endpoint, "stat")
            else:
                try:
                    text = raw.decode("utf-8-sig")
                except UnicodeError:
                    raise source_error(req.endpoint, "parse") from None
                if not text.startswith("資料日期,"):
                    raise source_error(req.endpoint, "shape")
            if req.kind == "finmind":
                if not isinstance(body, dict):
                    raise source_error(req.endpoint, "shape")
                status = body.get("status")
                if status in (403, 429):
                    slot["mark_blocked"]("source_blocked", req.endpoint, self.now().isoformat())
                    raise RelayError("market_source_blocked")
                if type(status) is not int:
                    raise source_error(req.endpoint, "finmind_status_other")
                if status != 200:
                    raise source_error(req.endpoint, f"finmind_status_{status}")
                if not isinstance(body.get("data"), list):
                    raise source_error(req.endpoint, "finmind_data")
                if not all(isinstance(row, dict) for row in body["data"]):
                    raise source_error(req.endpoint, "shape")
            return raw


def number(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        n = Decimal(str(value).replace(",", "").replace("%", "").strip())
        return n if n.is_finite() else None
    except InvalidOperation:
        return None


def dec(value):
    n = number(value)
    if n is None:
        return None
    s = format(n, "f")
    return (s.rstrip("0").rstrip(".") if "." in s else s) if n else "0"


def diff(a, b):
    a, b = number(a), number(b)
    return a - b if a is not None and b is not None else None


def ratio(a, b):
    a, b = number(a), number(b)
    return a * 100 / b if a is not None and b else None


def values(dataset, fields):
    result = {key: dec(fields.get(key)) for key in UNITS[dataset]}
    if dataset in ("price", "price_adj"):
        for key in ("open", "high", "low", "close"):
            if (number(result[key]) or 0) <= 0:
                result[key] = None
    if dataset == "valuation" and (number(result["pe"]) or 0) <= 0:
        result["pe"] = None
    return result


def period_end(year, quarter):
    month = int(quarter) * 3
    return dt.date(int(year), month, monthcalendar.monthrange(int(year), month)[1]).isoformat()


def pick(row, *keys):
    return next((row[key] for key in keys if row.get(key) is not None), None)


def parse_day(value):
    parts = re.fullmatch(r"(\d{3,4})[-/](\d{1,2})[-/](\d{1,2})", str(value))
    if parts:
        y, m, d = map(int, parts.groups())
    elif re.fullmatch(r"\d{7,8}", str(value)):
        text = str(value)
        y, m, d = int(text[:-4]), int(text[-4:-2]), int(text[-2:])
    else:
        return None
    try:
        return dt.date(y + (1911 if y < 1911 else 0), m, d).isoformat()
    except ValueError:
        return None


BOARD_UNITS = {"inst", "margin", "sbl", "daytrade"}
UNIT_CHECK_TWSE = "+unit-check_2026-12-13_n2"
UNIT_CHECK_2026_12_23 = "+unit-check_2026-12-23"
UNIT_MARKERS = (UNIT_CHECK_TWSE, UNIT_CHECK_2026_12_23)
PRE_RELEASE_GUARD = frozenset({
    "price", "price_adj", "index_tr", "industry_index",
    "inst", "margin", "sbl", "daytrade", "foreign_hold", "valuation",
})


def _unit_ref(row):
    return row["source"]["ref"].partition(" | crosscheck=")[0]


def unconfirmed_units(row):
    if not row or row["dataset"] not in BOARD_UNITS or row["source"]["kind"] == "fixture":
        return False
    return "unit_unconfirmed" in _unit_ref(row)


def legacy_units(row):
    if not row or row["dataset"] not in BOARD_UNITS or row["source"]["kind"] == "fixture":
        return False
    ref = _unit_ref(row)
    return not any(marker in ref for marker in UNIT_MARKERS) and not ref.endswith("#unit_unconfirmed")


def stale_units(row):
    return legacy_units(row) or unconfirmed_units(row)


def fetched_before_release(row, earliest_available=None):
    if not row or row["dataset"] not in PRE_RELEASE_GUARD:
        return False
    fetched = (row.get("source") or {}).get("fetched_at")
    if not fetched:
        return False
    if row["dataset"] == "daytrade":
        base = calendar.cutoff(calendar.available_at("daytrade", row["date"]))
        release = max(base, earliest_available or calendar.cutoff(row["available_at"]))
    else:
        release = calendar.cutoff(calendar.available_at(row["dataset"], row["date"]))
    return calendar.cutoff(fetched) < release


def board_on(date, dated_boards, traded_on):
    if date in traded_on:
        return traded_on[date]
    dated = [r for r in dated_boards if r.get("board_since", r["date"]) <= date]
    if dated:
        return max(dated, key=lambda r: (r["date"], r["source"] != "finmind"))["market"]
    return None  # Unproven board: caller applies the later release and masks units.


def row_evidence(dataset, fields, source, market):
    source = dict(source)
    if dataset == "price":
        otc = source["kind"] == "tpex"
        source["volume_scope"] = "excl_block" if otc else "incl_block"
        source["ref"] += "#volume_scope=" + source["volume_scope"]
    if dataset not in BOARD_UNITS:
        return fields, source
    ref = source["ref"].split("#", 1)[0]
    if market not in ("twse", "tpex"):
        return dict.fromkeys(fields), dict(source, ref=ref + "#unit_unconfirmed")
    if market == "twse":
        evidence = {"inst": "T86_shares_to_lots", "margin": "margin_document_lots",
                    "daytrade": "TWTB4U_shares", "sbl": "TWT93U_shares_to_lots"}
        marker = UNIT_CHECK_2026_12_23 if dataset == "sbl" else UNIT_CHECK_TWSE
    else:
        evidence = {"inst": "dailyTrade_shares_to_lots", "margin": "tpex_margin_lots",
                    "daytrade": "tpex_stat_shares", "sbl": "tpex_margin_sbl_shares_to_lots"}
        marker = UNIT_CHECK_2026_12_23
    ref += "#" + evidence[dataset] + marker
    return fields, dict(source, ref=ref)


def records_by_level(rows):
    # TDCC's 15 classes are disjoint. Never treat a missing class as zero.
    classes = {}
    total = None
    for r in rows:
        level = str(pick(r, "持股分級", "HoldingSharesLevel") or "").strip()
        if level in ("17", "total", "合計"):
            total = pick(r, "人數", "people")
            continue
        if level.isdigit():
            idx = int(level)
        else:
            bounds = re.findall(r"\d+", level.replace(",", ""))
            if not bounds:
                continue
            upper = int(bounds[-1])
            uppers = (999, 5000, 10000, 15000, 20000, 30000, 40000, 50000,
                      100000, 200000, 400000, 600000, 800000, 1000000)
            idx = 15 if "more" in level.lower() or "以上" in level else (
                uppers.index(upper) + 1 if upper in uppers else 0)
        if 1 <= idx <= 15:
            classes[idx] = (number(pick(r, "占集保庫存數比例%", "percent")),
                            number(pick(r, "人數", "people")))
    def subtotal(indices, field):
        numbers = [classes.get(i, (None, None))[field] for i in indices]
        return sum(numbers) if all(n is not None for n in numbers) else None
    return {"holders_total": total if total is not None else subtotal(range(1, 16), 1),
            "big400_ratio": subtotal(range(12, 16), 0), "big1000_ratio": subtotal([15], 0),
            "small50_ratio": subtotal(range(1, 9), 0)}


def _lots(value):
    n = number(value)
    return n / 1000 if n is not None else None


def _scale_lots(fields, keys):
    scaled = dict(fields)
    for key in keys:
        scaled[key] = _lots(scaled.get(key))
    return scaled


def fm_raw_fields(dataset, rows):
    r = rows[0]
    if dataset in ("price", "price_adj"):
        return {"open": r.get("open"), "high": r.get("max"), "low": r.get("min"), "close": r.get("close"),
                "volume": r.get("Trading_Volume"), "turnover": r.get("Trading_money")}
    if dataset == "index_tr":
        return {"close": r.get("price")}
    if dataset == "inst":
        groups = {r["name"]: diff(r.get("buy"), r.get("sell")) for r in rows if "name" in r}
        def total(names):
            parts = [groups.get(n) for n in names]
            return sum(parts) if all(v is not None for v in parts) else None
        foreign = total(["Foreign_Investor"])
        trust = total(["Investment_Trust"])
        dealer = total(["Dealer_self", "Dealer_Hedging"])
        all_net = total(["Foreign_Investor", "Foreign_Dealer_Self", "Investment_Trust", "Dealer_self", "Dealer_Hedging"])
        return dict(foreign_net=foreign, trust_net=trust, dealer_net=dealer, total_net=all_net)
    if dataset == "margin":
        return dict(margin_balance=r.get("MarginPurchaseTodayBalance"),
                    margin_change=diff(r.get("MarginPurchaseTodayBalance"), r.get("MarginPurchaseYesterdayBalance")),
                    short_balance=r.get("ShortSaleTodayBalance"),
                    short_change=diff(r.get("ShortSaleTodayBalance"), r.get("ShortSaleYesterdayBalance")))
    if dataset == "sbl":
        return {"sbl_sell": r.get("SBLShortSalesShortSales"),
                "sbl_balance": r.get("SBLShortSalesCurrentDayBalance"),
                "short_balance": r.get("MarginShortSalesCurrentDayBalance")}
    if dataset == "daytrade":
        return {"daytrade_volume": r.get("Volume"), "daytrade_ratio": None}
    if dataset == "foreign_hold":
        return {"foreign_ratio": r.get("ForeignInvestmentSharesRatio")}
    if dataset == "valuation":
        return {"pe": r.get("PER"), "pb": r.get("PBR"), "dividend_yield": r.get("dividend_yield")}
    if dataset == "tdcc":
        return records_by_level(rows)
    if dataset == "revenue":
        return {"revenue": r.get("revenue"), "revenue_yoy": r.get("revenue_yoy")}
    if dataset == "fin_q":
        items = {r.get("type"): r.get("value") for r in rows}
        return {"eps": items.get("EPS"), "revenue": items.get("Revenue"), "gross_profit": items.get("GrossProfit"),
                "gross_margin": ratio(items.get("GrossProfit"), items.get("Revenue"))}
    return {}


def fm_fields(dataset, rows):
    fields = fm_raw_fields(dataset, rows)
    if dataset == "inst":
        return _scale_lots(fields, ("foreign_net", "trust_net", "dealer_net", "total_net"))
    if dataset == "sbl":
        return {"sbl_sell": _lots(fields.get("sbl_sell")),
                "sbl_balance": _lots(fields.get("sbl_balance"))}
    return fields


def fm_groups(body, ds, *, code=None, tracked=None):
    target = INDEX_IDS.get(code, code) if code is not None else None
    bins = defaultdict(list)
    for row in body["data"]:
        symbol = str(row.get("stock_id", ""))
        if target is not None and symbol != target:
            continue
        if tracked is not None and symbol not in tracked:
            continue
        date = parse_day(row.get("date"))
        if ds == "revenue" and row.get("revenue_year") and row.get("revenue_month"):
            date = dt.date(int(row["revenue_year"]), int(row["revenue_month"]), 1).isoformat()
        if date:
            key = (symbol, date) if tracked is not None else date
            bins[key].append(row)
    return bins.items()


def finmind(dataset, code, start, end, vintage):
    return Request("finmind", dataset, prices.FinMindPrices.url,
                   dict(dataset=dataset, data_id=code, start_date=start, end_date=end), vintage=vintage)


def fm_records(raw, ds, code):
    body = json.loads(raw, parse_float=Decimal)
    for date, rows in fm_groups(body, ds, code=code):
        yield date, values(ds, fm_fields(ds, rows)), None


def cache_through(dataset, start, end, now, obs):
    # Cache query coverage through the most recent date that could already be public.
    limit = now.astimezone(TAIPEI)
    last = calendar.day(end)
    if dataset == "fin_q":
        for date in calendar.dates(start, end):
            d = calendar.day(date)
            if date != period_end(d.year, (d.month - 1) // 3 + 1):
                continue
            if date not in obs and calendar.cutoff(calendar.available_at(dataset, date)) > limit:
                last = d - dt.timedelta(days=1)
                break
    elif dataset == "revenue":
        while last >= calendar.day(start):
            first = last.replace(day=1).isoformat()
            if calendar.cutoff(calendar.available_at(dataset, first)) <= limit or first in obs:
                break
            last = last.replace(day=1) - dt.timedelta(days=1)
    elif calendar.cutoff(calendar.available_at(dataset, last.isoformat())) > limit:
        last -= dt.timedelta(days=1)
    return last.isoformat()

# Monthly tables contain actual dates, while daily tables must echo the requested date.
TWSE = {"price": "afterTrading/STOCK_DAY", "index_tr": "TAIEX/MFI94U",
        "industry_index": "afterTrading/MI_INDEX", "inst": "fund/T86",
        "margin": "marginTrading/MI_MARGN", "sbl": "marginTrading/TWT93U",
        "daytrade": "dayTrading/TWTB4U", "foreign_hold": "fund/MI_QFIIS",
        "valuation": "afterTrading/BWIBBU_d"}
TPEX = {"price": "afterTrading/tradingStock", "industry_index": "indexInfo/sectinx",
        "inst": "insti/dailyTrade", "daytrade": "intraday/stat"}


OTC_SNAPSHOT = {"index_tr": "tpex_reward_index", "margin": "tpex_mainboard_margin_balance",
                "sbl": "tpex_margin_sbl", "foreign_hold": "tpex_3insti_qfii",
                "valuation": "tpex_mainboard_peratio_analysis"}


def markets(code, hint):
    if code in INDEX_IDS:
        return ["twse" if code == "TAIEX_TR" else "tpex"]
    if code.startswith("IND_"):
        return ["tpex" if code.startswith("IND_O_") else "twse"]
    return [hint] if hint in ("twse", "tpex") else ["twse", "tpex"]


def requests_for(dataset, code, start, end, hint, paired, today, home, *, sessions, limit, observations):
    live = today if calendar.day(end) >= calendar.day(today) - dt.timedelta(days=14) else ""
    if paired and FM[dataset]:
        fm_end = end
        if dataset == "revenue":
            fm_end = (calendar.day(end).replace(day=28) + dt.timedelta(days=4)).replace(day=1).isoformat()
        yield finmind(FM[dataset], INDEX_IDS.get(code, code), start, fm_end, live)
    if dataset == "price_adj":
        return
    if dataset == "fin_q":
        local = toolbox.load_company_financials(toolbox.resolve_rk_home(home), code)
        for (_, period), slot in sorted(local.items()):
            selected = slot.get("selected")
            if not selected or slot.get("restated"):
                continue
            date = period_end(period[:4], period[-1])
            if start <= date <= end:
                payload = json.dumps(selected, ensure_ascii=False, sort_keys=True).encode()
                yield Request("mops", "rk-num", "", {"company": code, "period": period},
                                      date, hashlib.sha256(payload).hexdigest(), payload)
        return
    if dataset == "tdcc":
        yield Request("tdcc", "1-5", "https://opendata.tdcc.com.tw/getOD.ashx",
                              {"id": "1-5"}, vintage=today)
        return
    for market in markets(code, hint):
        if dataset == "revenue":
            endpoint = "t187ap05_L" if market == "twse" else "mopsfin_t187ap05_O"
            base = "https://openapi.twse.com.tw/v1/opendata/" if market == "twse" else "https://www.tpex.org.tw/openapi/v1/"
            yield Request("mops", endpoint, base + endpoint, {}, vintage=today)
            continue
        if market == "tpex" and dataset in OTC_SNAPSHOT:
            endpoint = OTC_SNAPSHOT[dataset]
            if endpoint:
                yield Request("tpex", endpoint, "https://www.tpex.org.tw/openapi/v1/" + endpoint,
                                      {}, vintage=today)
            continue
        path = (TWSE if market == "twse" else TPEX)[dataset]
        month_table = dataset == "price" or (dataset == "index_tr" and market == "twse")
        sample = None
        if month_table:
            if paired:
                # The range provider yields first. Its actual, released trading
                # dates select a single official monthly document even at a holiday.
                eligible = [d for d in (sorted(observations) or sessions)
                            if start <= d <= end and calendar.cutoff(calendar.available_at(dataset, d)) <= limit]
                if not eligible:
                    continue
                sample = eligible[-1]
                days = [sample[:7] + "-01"]
            else:
                days = sorted({d[:7] + "-01" for d in calendar.dates(start, end)})
        else:
            days = []
            for date in sessions:
                if start <= date <= end:
                    released = calendar.available_at(dataset, date, market=market, sessions=sessions)
                    if released and calendar.cutoff(released) <= limit:
                        days.append(date)
            if paired:
                days = days[-1:]
        for date in days:
            params = {"date": date.replace("-", "" if market == "twse" else "/"), "response": "json"}
            if dataset == "price":
                params["stockNo" if market == "twse" else "code"] = code
            if market == "twse":
                if dataset in ("inst", "foreign_hold", "valuation", "margin", "sbl", "daytrade"):
                    params["selectType"] = {"inst": "ALLBUT0999", "foreign_hold": "ALLBUT0999", "daytrade": "All"}.get(dataset, "ALL")
                if dataset == "industry_index":
                    params["type"] = "ALLBUT0999"
            elif dataset == "daytrade":
                params["type"] = "Daily"
            elif dataset == "inst":
                params.update(type="Daily", sect="EW")
            recent = calendar.day(date) >= calendar.day(today) - dt.timedelta(days=7)
            stamp = today if recent or month_table and date[:7] == today[:7] else ""
            yield Request(market, path.split("/")[-1], (BASE if market == "twse" else OTC) + path,
                                  params, date, stamp, sample=sample)
    return


def clean_header(value):
    return re.sub(r"\s+|<[^>]*>", "", str(value)).replace("（", "(").replace("）", ")")


def table_rows(body, endpoint=None):
    if not isinstance(body, dict):
        raise source_error(endpoint, "shape")
    stat = str(body.get("stat", "ok"))
    if stat.lower() != "ok":
        if any(term in stat for term in ("沒有符合", "查無", "無資料", "沒有資料")):
            return
        raise source_error(endpoint, "stat")
    tables = body.get("tables", [body])
    if (not isinstance(tables, list) or not all(isinstance(table, dict) for table in tables)
            or not any("data" in table for table in tables)):
        raise source_error(endpoint, "shape")
    for table in tables:
        if not isinstance(table.get("fields", []), list) or not isinstance(table.get("data", []), list):
            raise source_error(endpoint, "shape")
        headers = [clean_header(k) for k in table.get("fields", [])]
        for cells in table.get("data", []):
            if not isinstance(cells, list):
                raise source_error(endpoint, "shape")
            if len(cells) >= len(headers) and headers:
                yield dict(zip(headers, cells)), cells, str(table.get("title", ""))


def official_raw_fields(ds, r, cells, title, kind):
    if ds == "price":
        result = {"open": pick(r, "開盤價", "開盤"), "high": pick(r, "最高價", "最高"),
                  "low": pick(r, "最低價", "最低"), "close": pick(r, "收盤價", "收盤"),
                  "volume": pick(r, "成交股數", "成交股數(股)"), "turnover": pick(r, "成交金額", "成交金額(元)")}
        for field, names in (("volume", ("成交張數", "成交仟股", "成交股數(仟股)")), ("turnover", ("成交仟元", "成交金額(仟元)"))):
            scaled = number(pick(r, *names))
            if scaled is not None:
                result[field] = scaled * 1000
        return result
    if ds == "index_tr":
        return {"close": pick(r, "發行量加權股價報酬指數", "櫃買報酬指數", "報酬指數", "報酬指數收盤指數")}
    if ds == "industry_index":
        return {"close": pick(r, "收盤指數", "收市", "收盤", "指數值")}
    if ds == "inst":
        if kind == "tpex":
            # The daily JSON repeats the same three labels for seven groups but
            # does not identify the owners of those groups. Only the named total
            # is evidence; the series provider supplies the category breakdown.
            return {"foreign_net": None, "trust_net": None, "dealer_net": None,
                    "total_net": r.get("三大法人買賣超股數合計")}
        return {"foreign_net": pick(r, "外陸資買賣超股數(不含外資自營商)", "外資及陸資買賣超股數(不含外資自營商)"),
                "trust_net": r.get("投信買賣超股數"), "dealer_net": r.get("自營商買賣超股數"),
                "total_net": r.get("三大法人買賣超股數")}
    if ds == "margin":
        if kind == "twse" and len(cells) >= 14 and "今日餘額" in r and "前日餘額" in r:
            return {"margin_balance": cells[6], "margin_change": diff(cells[6], cells[5]),
                    "short_balance": cells[12], "short_change": diff(cells[12], cells[11])}
        return {}
    if ds == "sbl":
        return {"sbl_sell": pick(r, "借券賣出當日賣出", "借券賣出", "當日賣出"),
                "sbl_balance": pick(r, "借券賣出當日餘額", "借券賣出餘額", "當日餘額"),
                "short_balance": r.get("今日餘額")}
    if ds == "daytrade":
        return {"daytrade_volume": pick(r, "當日沖銷交易成交股數", "當日沖銷成交股數", "當沖成交股數"),
                "daytrade_ratio": pick(r, "當沖成交股數占比", "當日沖銷交易成交股數占比(%)")}
    if ds == "foreign_hold":
        return {"foreign_ratio": pick(r, "全體外資及陸資持股比率", "全體外資及陸資持股比率(%)",
                                      "全體外資及陸資持股比率(含外資自營商)", "外資及陸資持股比率")}
    if ds == "valuation":
        return {"pe": pick(r, "本益比", "本益比(倍)"), "pb": pick(r, "股價淨值比", "股價淨值比(倍)"),
                "dividend_yield": pick(r, "殖利率(%)", "殖利率")}
    return {}


def official_fields(ds, r, cells, title, kind):
    fields = official_raw_fields(ds, r, cells, title, kind)
    if ds == "inst":
        return _scale_lots(fields, ("foreign_net", "trust_net", "dealer_net", "total_net"))
    if ds == "sbl":
        return {"sbl_sell": _lots(fields.get("sbl_sell")),
                "sbl_balance": _lots(fields.get("sbl_balance"))}
    return fields


def otc_snapshot_raw_fields(ds, r):
    if ds == "index_tr":
        return {"close": r.get("TPExTotalReturnIndex")}
    if ds == "valuation":
        return {"pe": r.get("PriceEarningRatio"), "pb": r.get("PriceBookRatio"),
                "dividend_yield": r.get("YieldRatio")}
    if ds == "foreign_hold":
        return {"foreign_ratio": r.get("PercentageOfSharesOC/FMIHeld")}
    if ds == "margin":
        return {"margin_balance": r.get("MarginPurchaseBalance"),
                "short_balance": r.get("ShortSaleBalance"),
                "margin_change": diff(r.get("MarginPurchaseBalance"), r.get("MarginPurchaseBalancePreviousDay")),
                "short_change": diff(r.get("ShortSaleBalance"), r.get("ShortSaleBalancePreviousDay"))}
    if ds == "sbl":
        return {"sbl_sell": r.get("SecuritiesBorrowingSale"),
                "sbl_balance": r.get("SecuritiesBorrowingBalanceOfTheMarketDay"),
                "short_balance": r.get("SaleBalanceOfTheMarketDay")}
    return {}


def otc_snapshot_rows(body, endpoint, ds, *, code=None, tracked=None):
    if not isinstance(body, list) or not all(isinstance(r, dict) for r in body):
        raise source_error(endpoint, "shape")
    for r in body:
        symbol = str(r.get("SecuritiesCompanyCode", "")).strip()
        if ds != "index_tr":
            if code is not None and symbol != code:
                continue
            if tracked is not None and symbol not in tracked:
                continue
        date = parse_day(r.get("Date"))
        if not date:
            continue
        yield symbol, date, otc_snapshot_raw_fields(ds, r)


def official_table_rows(body, endpoint, ds, kind, *, code=None, tracked=None, req_date=None):
    for r, cells, title in table_rows(body, endpoint):
        symbol = ""
        if ds not in ("industry_index", "index_tr", "price"):
            symbol = str(pick(r, "證券代號", "股票代號", "代號", "有價證券代號") or "").strip()
            if code is not None and symbol != code:
                continue
            if tracked is not None and symbol not in tracked:
                continue
        if ds == "industry_index":
            label = pick(r, "指數", "指數名稱", "類股名稱")
            if not label or "報酬" in str(label) or (code is not None and industry_code(kind, label) != code):
                continue
        explicit = parse_day(pick(r, "日期", "資料日期", "交易日期"))
        date = explicit or parse_day(body.get("date"))
        if not date or (req_date is not None and not explicit and date != req_date):
            continue
        yield symbol, date, r, cells, title


def records(req, raw, ds, code):
    if req.kind == "finmind":
        yield from fm_records(raw, ds, code)
        return
    if req.kind == "tdcc":
        bins = defaultdict(list)
        try:
            for r in csv.DictReader(io.StringIO(raw.decode("utf-8-sig")), strict=True):
                if str(r.get("證券代號", "")).strip() == code:
                    date = parse_day(r.get("資料日期"))
                    if date:
                        bins[date].append(r)
        except (UnicodeError, csv.Error):
            raise source_error(req.endpoint, "parse") from None
        for date, rows in bins.items():
            yield date, values(ds, records_by_level(rows)), None
        return
    try:
        body = json.loads(raw, parse_float=Decimal)
    except (ValueError, UnicodeError):
        raise source_error(req.endpoint, "parse") from None
    if req.endpoint == "rk-num":
        data = body["metrics"]
        def metric(k):
            return (data.get(k) or {}).get("value")
        yield req.date, values(ds, {"eps": metric("basic_eps"), "revenue": metric("revenue"),
                                    "gross_profit": metric("gross_profit"),
                                    "gross_margin": ratio(metric("gross_profit"), metric("revenue"))}), None
        return
    if ds == "revenue":
        if not isinstance(body, list) or not all(isinstance(r, dict) for r in body):
            raise source_error(req.endpoint, "shape")
        for r in body:
            if str(pick(r, "公司代號", "SecuritiesCompanyCode", "CompanyCode")).strip() != code:
                continue
            ym = str(pick(r, "資料年月", "年月", "YearMonth")).replace("/", "")
            if not re.fullmatch(r"\d{5,6}", ym):
                continue
            date = parse_day(ym + "01")
            n = number(pick(r, "營業收入-當月營收", "CurrentMonthRevenue", "當月營收"))
            yield date, values(ds, {"revenue": n * 1000 if n is not None else None,
                                    "revenue_yoy": pick(r, "營業收入-去年同月增減(%)", "YoY", "去年同月增減(%)")}), None
        return
    if req.kind == "tpex" and req.endpoint in OTC_SNAPSHOT.values():
        for _, date, raw_fields in otc_snapshot_rows(body, req.endpoint, ds, code=code):
            normalized = _scale_lots(raw_fields, ("sbl_sell", "sbl_balance")) if ds == "sbl" else raw_fields
            yield date, values(ds, normalized), None
        return
    for _, date, r, cells, title in official_table_rows(
            body, req.endpoint, ds, req.kind, code=code, req_date=req.date):
        fields = values(ds, official_fields(ds, r, cells, title, req.kind))
        if any(v is not None for v in fields.values()) or ds == "margin":
            yield date, fields, None

INDUSTRIES = dict(enumerate((
    "", "水泥工業", "食品工業", "塑膠工業", "紡織纖維", "電機機械", "電器電纜", "化學生技醫療",
    "玻璃陶瓷", "造紙工業", "鋼鐵工業", "橡膠工業", "汽車工業", "電子工業", "建材營造", "航運業",
    "觀光餐旅", "金融保險", "貿易百貨", "綜合", "其他", "化學工業", "生技醫療業", "油電燃氣業",
    "半導體業", "電腦及週邊設備業", "光電業", "通信網路業", "電子零組件業", "電子通路業",
    "資訊服務業", "其他電子業", "文化創意業", "農業科技業", "電子商務業", "綠能環保", "數位雲端",
    "運動休閒", "居家生活")))


def industry_code(market, name):
    name = re.sub(r"(類股指數|類指數|工業|業)$", "", str(name).strip())
    return "IND_{}_{}".format("L" if market == "twse" else "O", hashlib.sha256(name.encode()).hexdigest()[:16])


def industry_of(store, code, limit):
    from .store import load, packed, private_dir, save
    from ..common import locked
    path = store.root / "industry" / (code + ".json")
    entries = load(path, [])
    if not store.offline:
        today = store.now().astimezone(TAIPEI).date().isoformat()
        private_dir(store.root)
        with locked(store.root, "market"):
            entries = load(path, [])
            plans = [Request("twse", "t187ap03_L", "https://openapi.twse.com.tw/v1/opendata/t187ap03_L", {}, vintage=today),
                     Request("tpex", "mopsfin_t187ap03_O", "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O", {}, vintage=today)]
            if store.client.finmind:
                plans.append(Request("finmind", "TaiwanStockInfo", prices.FinMindPrices.url,
                                     {"dataset": "TaiwanStockInfo"}, vintage=today))
            for req in plans:
                raw, source = store._response(req)
                data = json.loads(raw)
                data = data["data"] if req.kind == "finmind" else data
                for r in data:
                    if str(pick(r, "公司代號", "SecuritiesCompanyCode", "stock_id")).strip() != code:
                        continue
                    market = req.kind
                    if market == "finmind":
                        market = {"twse": "twse", "tpex": "tpex"}.get(r.get("type"))
                    name = pick(r, "產業別", "SecuritiesIndustryCode", "industry_category")
                    if str(name).isdigit():
                        name = INDUSTRIES.get(int(name))
                    date = parse_day(pick(r, "出表日期", "Date", "date"))
                    if name and market and date:
                        entry = {"date": date, "market": market, "industry": name, "source": source["kind"],
                                 "index_code": industry_code(market, name)}
                        listed = parse_day(pick(r, "上市日期", "上櫃日期", "DateOfListing", "ListingDate"))
                        if listed and listed <= date:
                            entry["board_since"] = listed
                        if entry not in entries:
                            entries.append(entry)
            save(path, packed(entries))
    eligible = [r for r in entries if calendar.cutoff(calendar.available_at("industry_index", r["date"])) <= limit]
    # When backfilling a classification, keep the current board for routing.
    if entries:
        current = max(entries, key=lambda r: (r["date"], r["source"] != "finmind"))
        store.market_hint[code] = current["market"]
    if not eligible:
        if not entries:
            return None
        nearest = min(entries, key=lambda r: (r["date"], r["source"] == "finmind"))
        return {"industry": nearest["industry"], "index_code": nearest["index_code"],
                "basis": "later_snapshot", "snapshot_date": nearest["date"]}
    latest = max(eligible, key=lambda r: (r["date"], r["source"] != "finmind"))
    store.market_hint[code] = latest["market"]
    return {k: latest[k] for k in ("industry", "index_code")}

# Compare raw source units before normalization. The labels below are the entire
# public vocabulary of the diagnostic; stock codes, dates and amounts stay private.
UNIT_PAIRS = (
    ("TWT93U.short_balance", "MI_MARGN.short_balance"),
    ("TWT93U.short_balance", "TaiwanStockMarginPurchaseShortSale.short_balance"),
    ("TWT93U.short_balance", "TaiwanDailyShortSaleBalances.short_balance"),
    ("TWT93U.sbl_sell", "TaiwanDailyShortSaleBalances.sbl_sell"),
    ("TWT93U.sbl_balance", "TaiwanDailyShortSaleBalances.sbl_balance"),
    ("MI_MARGN.margin_balance", "TaiwanStockMarginPurchaseShortSale.margin_balance"),
    ("MI_MARGN.short_balance", "TaiwanStockMarginPurchaseShortSale.short_balance"),
    ("T86.foreign_net", "TaiwanStockInstitutionalInvestorsBuySell.foreign_net"),
    ("T86.trust_net", "TaiwanStockInstitutionalInvestorsBuySell.trust_net"),
    ("T86.dealer_net", "TaiwanStockInstitutionalInvestorsBuySell.dealer_net"),
    ("T86.total_net", "TaiwanStockInstitutionalInvestorsBuySell.total_net"),
    ("TWTB4U.daytrade_volume", "TaiwanStockDayTrading.daytrade_volume"),
    ("tpex_margin_sbl.short_balance", "tpex_mainboard_margin_balance.short_balance"),
    ("tpex_margin_sbl.short_balance", "TaiwanStockMarginPurchaseShortSale.short_balance"),
    ("tpex_margin_sbl.sbl_sell", "TaiwanDailyShortSaleBalances.sbl_sell"),
    ("tpex_margin_sbl.sbl_balance", "TaiwanDailyShortSaleBalances.sbl_balance"),
    ("tpex_mainboard_margin_balance.margin_balance", "TaiwanStockMarginPurchaseShortSale.margin_balance"),
    ("tpex_mainboard_margin_balance.short_balance", "TaiwanStockMarginPurchaseShortSale.short_balance"),
    ("dailyTrade.total_net", "TaiwanStockInstitutionalInvestorsBuySell.total_net"),
    ("stat.daytrade_volume", "TaiwanStockDayTrading.daytrade_volume"),
)
UNIT_ENDPOINT_META = {
    "TWT93U": ("twse", "sbl"),
    "MI_MARGN": ("twse", "margin"),
    "T86": ("twse", "inst"),
    "TWTB4U": ("twse", "daytrade"),
    "dailyTrade": ("tpex", "inst"),
    "tpex_mainboard_margin_balance": ("tpex", "margin"),
    "tpex_margin_sbl": ("tpex", "sbl"),
    "stat": ("tpex", "daytrade"),
    FM["inst"]: ("finmind", "inst"),
    FM["margin"]: ("finmind", "margin"),
    FM["sbl"]: ("finmind", "sbl"),
    FM["daytrade"]: ("finmind", "daytrade"),
}
UNIT_ENDPOINTS = {key.split(".")[0] for pair in UNIT_PAIRS for key in pair}


def raw_unit_observations(endpoint, raw, tracked):
    kind, ds = UNIT_ENDPOINT_META[endpoint]
    body = json.loads(raw, parse_float=Decimal)
    if kind == "finmind":
        for key, rows in fm_groups(body, ds, tracked=tracked):
            yield key, fm_raw_fields(ds, rows)
        return
    if kind == "tpex" and endpoint in OTC_SNAPSHOT.values():
        for code, date, fields in otc_snapshot_rows(body, endpoint, ds, tracked=tracked):
            yield (code, date), fields
        return
    for code, date, r, cells, title in official_table_rows(body, endpoint, ds, kind, tracked=tracked):
        fields = official_raw_fields(ds, r, cells, title, kind)
        if fields:
            yield (code, date), fields


def unit_buckets(series):
    result = {}
    for left, right in UNIT_PAIRS:
        buckets = dict.fromkeys(("paired", "near_1", "near_1000", "near_0.001", "other", "zero_denominator"), 0)
        first, second = series.get(left, {}), series.get(right, {})
        for key in first.keys() & second.keys():
            a, b = first[key], second[key]
            buckets["paired"] += 1
            if not b:
                buckets["zero_denominator"] += 1
                continue
            ratio_value = a / b
            for target in ("1", "1000", "0.001"):
                expected = Decimal(target)
                if abs(ratio_value - expected) <= expected / 100:
                    buckets["near_" + target] += 1
                    break
            else:
                buckets["other"] += 1
        result[left + " / " + right] = buckets
    return result
