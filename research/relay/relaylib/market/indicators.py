"""由已知時間與 market-row/v1 列計算市場指標。"""

from copy import deepcopy
from datetime import date, datetime, time, timedelta, timezone
from decimal import Context, Decimal, ROUND_HALF_UP, localcontext

from . import rulers as rules


TAIPEI = timezone(timedelta(hours=8))


class Missing(Exception):
    """計算所需的資料缺口。"""


def _timestamp(value, *, end_of_day=False):
    if end_of_day and len(value) == 10:
        return datetime.combine(date.fromisoformat(value), time(23, 59, 59), TAIPEI)
    moment = datetime.fromisoformat(value)
    if moment.utcoffset() is None:
        raise ValueError("timestamp requires UTC offset")
    return moment.astimezone(TAIPEI)


def _one_series(rows, code=None):
    selected = {}
    versions = {}
    for row in rows:
        if code is not None and row["code"] != code:
            continue
        day = row["date"]
        version = day, row["revision"]
        if version in versions and versions[version] != row["values"]:
            raise ValueError("conflicting market row revision")
        versions[version] = row["values"]
        if day not in selected or selected[day]["revision"] < row["revision"]:
            selected[day] = row
    return selected


def _ratio(numerator, denominator):
    if denominator == 0:
        raise Missing("not_applicable")
    return numerator / denominator


def _change(current, baseline):
    return _ratio(current - baseline, baseline) * rules.PERCENT


class History:
    def __init__(self, series, as_of):
        self.series = series
        self.sessions = sorted(series["index_tr"])
        self.as_of = as_of
        self.used = {}

    def days(self, dataset, count):
        if not self.series.get(dataset) or not self.sessions:
            raise Missing("no_data")
        sessions = self.sessions
        if (sessions and sessions[-1] == self.as_of.date().isoformat()
                and self.as_of.time() < rules.DAILY_RELEASE.get(dataset, rules.PRICE_RELEASE)):
            sessions = sessions[:-1]
        if dataset == "daytrade":
            latest = self.series[dataset][max(self.series[dataset])]
            kind = latest["source"]["kind"]
            delayed = _timestamp(latest["available_at"]).date() > date.fromisoformat(latest["date"])
            if kind == "tpex" or (kind not in ("twse", "tpex") and delayed):
                sessions = sessions[:-rules.TPEX_DAYTRADE_LAG]
        if len(sessions) < count:
            raise Missing("insufficient_history")
        return sessions[-count:]

    def number(self, dataset, day, field, *, nullable=False):
        if not self.series[dataset]:
            raise Missing("no_data")
        row = self.series[dataset].get(day)
        if row is None:
            raise Missing("insufficient_history")
        ref = (dataset, row["code"], day, row["revision"])
        self.used[ref] = dict(zip(("dataset", "code", "date", "revision"), ref))
        value = row["values"].get(field)
        if value is None:
            if nullable:
                return None
            raise Missing("no_data")
        number = Decimal(value)
        if not number.is_finite():
            raise ValueError("market values must be finite")
        return number

    def values(self, dataset, dates, field):
        return [self.number(dataset, day, field) for day in dates]

    def lag_pair(self, dataset, field, lag, dates=None):
        if dates is None:
            dates = self.days(dataset, lag + 1)
        return self.values(dataset, (dates[-1], dates[0]), field)

    def difference(self, dataset, field, lag):
        latest, earlier = self.lag_pair(dataset, field, lag)
        return latest - earlier

    def streak(self, field):
        latest = self.days("inst", 1)[0]
        end = self.sessions.index(latest) + 1
        window = self.sessions[max(0, end - rules.STREAK_LIMIT):end]
        length = 0
        for day in reversed(window):
            value = self.number("inst", day, field)
            sign = (value > 0) - (value < 0)
            if not sign or (length and sign * length < 0):
                return length
            length += sign
        if len(window) < rules.STREAK_LIMIT:
            raise Missing("insufficient_history")
        return length

    def volume_ratio(self, dataset, field):
        dates = self.days(dataset, rules.VOLUME_SESSIONS)
        total = sum(self.values("price", dates, "volume"))
        current = self.number(dataset, dates[-1], field)
        if dataset == "inst":
            current *= rules.SHARES_PER_LOT * rules.PERCENT
        return _ratio(current * len(dates), total)

    def daytrade(self):
        day = self.days("daytrade", 1)[0]
        row = self.series["daytrade"].get(day)
        if row is not None and row["values"].get("daytrade_ratio") is None:
            return _ratio(self.number("daytrade", day, "daytrade_volume"),
                          self.number("price", day, "volume")) * rules.PERCENT
        return self.number("daytrade", day, "daytrade_ratio")

    def gap(self):
        first, last = self.days("price_adj", rules.GAP_LAG + 1)
        return _change(self.number("price_adj", last, "open"),
                       self.number("price_adj", first, "close"))

    def relative(self, dataset):
        dates = self.days(dataset, rules.RELATIVE_LAG + 1)
        stock = self.lag_pair("price_adj", "close", rules.RELATIVE_LAG, dates)
        index = self.lag_pair(dataset, "close", rules.RELATIVE_LAG, dates)
        return _change(*stock) - _change(*index)

    def distance(self, count, field, average=False):
        dates = self.days("price_adj", count)
        values = self.values("price_adj", dates, field)
        baseline = sum(values) / count if average else max(values)
        return _change(self.number("price_adj", dates[-1], "close"), baseline)

    def atr(self):
        dates = self.days("price", rules.ATR_SESSIONS + 1)
        total = Decimal(0)
        for previous, current in zip(dates, dates[1:]):
            close = self.number("price", previous, "close")
            high = self.number("price", current, "high")
            low = self.number("price", current, "low")
            total += max(high - low, abs(high - close), abs(low - close))
        return total / rules.ATR_SESSIONS

    def periodic(self, dataset, field, count, period):
        rows = self.series[dataset]
        if not rows:
            raise Missing("no_data")
        dates = sorted(rows)[-count:]
        if date.fromisoformat(dates[-1]) < self.oldest_current(period):
            raise Missing("stale")
        if len(dates) < count:
            raise Missing("insufficient_history")
        periods = []
        for day in dates:
            observed = date.fromisoformat(day)
            if period == "week":
                periods.append((observed.toordinal() - 1) // 7)
            else:
                month = observed.year * 12 + observed.month - 1
                periods.append(month if period == "month" else month // 3)
        if any(right != left + 1 for left, right in zip(periods, periods[1:])):
            raise Missing("insufficient_history")
        if dataset == "revenue":
            values = [self.revenue_yoy(day) for day in dates]
        else:
            values = self.values(dataset, dates, field)
        return values[-1] if count == 1 else values[-1] - values[0]

    def oldest_current(self, period):
        today = self.as_of.date()
        if period == "week":
            friday = today - timedelta(days=(today.weekday() - rules.TDCC_WEEK_END) % 7)
            release = datetime.combine(friday + timedelta(days=1),
                                       time(rules.TDCC_RELEASE_HOUR_NEXT_DAY), TAIPEI)
            if self.as_of < release:
                friday -= timedelta(weeks=1)
            return friday - timedelta(days=friday.weekday())
        publication = time(*rules.PUBLICATION_TIME)
        if period == "month":
            due = today.replace(day=rules.MONTHLY_RELEASE_DAY)
            previous = today.replace(day=1) - timedelta(days=1)
            if (today, self.as_of.time()) < (due, publication):
                previous = previous.replace(day=1) - timedelta(days=1)
            return previous.replace(day=1)
        for year in (today.year, today.year - 1):
            for month, day, year_offset, end_month, end_day in reversed(rules.QUARTER_DEADLINES):
                if (today, self.as_of.time()) >= (date(year, month, day), publication):
                    return date(year + year_offset, end_month, end_day)

    def revenue_yoy(self, day):
        if self.series["revenue"][day]["values"].get("revenue_yoy") is not None:
            return self.number("revenue", day, "revenue_yoy")
        observed = date.fromisoformat(day)
        baseline_year, baseline_month = divmod(
            observed.year * 12 + observed.month - 1 - rules.YEAR_OVER_YEAR_MONTHS, 12)
        baseline = date(baseline_year, baseline_month + 1, 1).isoformat()
        return _change(self.number("revenue", day, "revenue"),
                       self.number("revenue", baseline, "revenue"))

    def percentile(self, field, years):
        dates = self.days("valuation", rules.SESSIONS_PER_YEAR * years)
        nullable = field in rules.EXCLUDE_HISTORICAL_NULL
        values = [self.number("valuation", day, field, nullable=nullable) for day in dates]
        if values[-1] is None:
            raise Missing("not_applicable")
        valid = [value for value in values if value is not None]
        if len(valid) < len(dates) * rules.MIN_VALID_FRACTION:
            raise Missing("insufficient_history")
        return Decimal(sum(value <= values[-1] for value in valid)) * rules.PERCENT / len(valid)


def compute_all(rows_by_dataset, *, code, as_of, ruler=rules.VERSION,
                benchmark_rows=None, industry_rows=None, rk_num=None):
    """三個週期的指標，依固定順序輸出。時間皆換算為台北時間。"""
    if ruler != rules.VERSION:
        raise ValueError("unsupported ruler")
    cutoff = _timestamp(as_of, end_of_day=True)
    stock_rows = {name: list(rows) for name, rows in rows_by_dataset.items()}
    benchmark = list(benchmark_rows) if benchmark_rows is not None else stock_rows.get("index_tr", [])
    industry = list(industry_rows) if industry_rows is not None else []
    for group in [*stock_rows.values(), benchmark, industry]:
        for row in group:
            if _timestamp(row["available_at"]) > cutoff:
                raise ValueError("available_at exceeds as_of")
            if date.fromisoformat(row["date"]) > cutoff.date():
                raise ValueError("row date exceeds as_of")
    series = {name: _one_series(stock_rows.get(name, []), code) for name in
              ("inst", "price", "price_adj", "margin", "sbl", "daytrade",
               "valuation", "tdcc", "revenue", "fin_q")}
    series["index_tr"] = _one_series(benchmark, "TAIEX_TR")
    if len({row["code"] for row in industry}) > 1:
        raise ValueError("industry_rows requires one index")
    series["industry_index"] = _one_series(industry)
    history = History(series, cutoff)
    result = []

    def add(name, label, unit, calculate, *args, threshold=rules.ZERO_CHANGE):
        history.used.clear()
        value = direction = missing = None
        try:
            number = Decimal(calculate(*args))
            places = rules.WHOLE if unit in ("days", "lots") else rules.TWO_PLACES
            rounded = number.quantize(places, rounding=ROUND_HALF_UP)
            value = format(rounded if rounded else abs(rounded), "f")
            if threshold is not None:
                direction = "up" if rounded > threshold else "down" if rounded < threshold else "flat"
        except Missing as reason:
            missing = str(reason)
        result.append({"id": name, "horizon": name.split(".")[0], "ruler": ruler,
                       "label": label, "value": value, "unit": unit, "direction": direction,
                       "as_of": cutoff.isoformat(), "inputs": list(history.used.values()),
                       "missing": missing})

    with localcontext(Context(prec=50, rounding=ROUND_HALF_UP)):
        for institution, label in rules.INSTITUTIONS:
            field = institution + "_net"
            streak_id = "inst_streak" if institution == "foreign" else institution + "_streak"
            add("short." + streak_id, f"{label}近{rules.STREAK_LIMIT}日連續淨買賣天數",
                "days", history.streak, field)
            add("short." + institution + "_volume_pct", label + "淨張數佔均量", "pct",
                history.volume_ratio, "inst", field)
        for field, label in (("margin_balance", "融資"), ("short_balance", "融券")):
            for lag in rules.BALANCE_LAGS:
                add(f"short.{field}_change_{lag}d", f"{label}餘額{lag}日變化", "lots",
                    history.difference, "margin", field, lag)
        add("short.sbl_change", "借券放空量變化", "lots", history.difference,
            "sbl", "sbl_sell", rules.SBL_LAG)
        add("short.daytrade_pct", "當沖比", "pct", history.daytrade,
            threshold=rules.DIRECTIONLESS)
        add("short.volume_ratio", "當日成交量對均量", "multiple", history.volume_ratio,
            "price", "volume", threshold=rules.NORMAL_VOLUME)
        add("short.gap", "開盤跳空幅度", "pct", history.gap)
        for lag in rules.RETURN_LAGS:
            add(f"swing.ret_{lag}d", f"{lag}日報酬", "pct",
                lambda days: _change(*history.lag_pair("price_adj", "close", days)), lag)
        for dataset, label in (("index_tr", "加權報酬指數"), ("industry_index", "產業指數")):
            add("swing.relative_" + dataset, "相對" + label + "報酬差", "pp", history.relative, dataset)
        for count in rules.MA_SESSIONS:
            add(f"swing.ma_{count}d", f"離{count}日均線距離", "pct",
                history.distance, count, "close", True)
        add("swing.high_52w", "離52週高點距離", "pct", history.distance, rules.HIGH_52W_SESSIONS, "high")
        add("swing.atr_14d", "14日平均真實波幅", "twd", history.atr, threshold=rules.DIRECTIONLESS)
        add("swing.drawdown", "近期高點回檔幅度", "pct", history.distance, rules.DRAWDOWN_SESSIONS, "high")
        add("medium.revenue_yoy", "月營收年增率", "pct", history.periodic, "revenue", "revenue_yoy", 1, "month")
        add("medium.revenue_trend", f"營收年增率較{rules.REVENUE_MONTHS - 1}個月前變化", "pp", history.periodic,
            "revenue", "revenue_yoy", rules.REVENUE_MONTHS, "month")
        for field, label, unit in (("gross_margin", "毛利率", "pp"), ("eps", "EPS", "twd")):
            add("medium." + field + "_trend", f"{label}較{rules.FINANCIAL_QUARTERS - 1}季前變化", unit, history.periodic,
                "fin_q", field, rules.FINANCIAL_QUARTERS, "quarter")
        for field, label in (("pe", "本益比"), ("pb", "股價淨值比")):
            for years in rules.VALUATION_YEARS:
                add(f"medium.{field}_pctile_{years}y", f"{label}{years}年歷史分位", "pct",
                    history.percentile, field, years, threshold=rules.MEDIAN_PERCENTILE)
        for field, label in (("big400_ratio", "四百張以上"), ("big1000_ratio", "千張以上"),
                             ("small50_ratio", "未滿五十張")):
            add("medium." + field + "_change", f"{label}持股比較{rules.HOLDING_WEEKS - 1}週前變化", "pp", history.periodic,
                "tdcc", field, rules.HOLDING_WEEKS, "week")
    document = {"id": "medium.rk_num", "horizon": "medium", "ruler": ruler, "label": "財報數字",
                "value": None, "unit": None, "direction": None, "as_of": cutoff.isoformat(),
                "inputs": [], "missing": "no_data"}
    if rk_num is not None:
        document.update(payload=deepcopy(rk_num), inputs=[{"source": "rk num"}], missing=None)
    result.append(document)
    return result
