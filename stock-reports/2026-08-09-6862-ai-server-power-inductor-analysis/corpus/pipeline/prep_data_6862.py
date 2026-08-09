#!/usr/bin/env python3
"""Prepare the locked inputs for the 6862 Phase 3 model.

Reads only the tracked snapshots under ``raw/``.  Statement granularity is
proved from the data before any annual figure is assembled, every value the
workbook will consume is reconciled against ``data-lock.json``, and the beta
window reports its own observation count instead of assuming a full history —
6862 listed on 2024-10-23（星期三）, so a three-year window does not exist and
pretending otherwise would be the "舊股數時 Excel×Python 逐分吻合仍一起錯" trap
in a different costume.

Run:  python3 prep_data_6862.py
"""

from __future__ import annotations

import collections
import datetime as dt
import json
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / "raw"
LOCK_PATH = ROOT / "data-lock.json"
OUT_PATH = ROOT / "analysis.json"
MM = 1_000_000.0

TARGET = "6862"
PEERS = ("3357", "7912", "3236", "6155", "6284", "2492", "2327", "2308")
PEER_NAMES = {
    "6862": "三集瑞-KY",
    "3357": "臺慶科",
    "7912": "新聿科",
    "3236": "千如",
    "6155": "鈞寶",
    "6284": "佳邦",
    "2492": "華新科",
    "2327": "國巨",
    "2308": "台達電",
    "2456": "奇力新",
}
QUARTER_ENDS = ("03-31", "06-30", "09-30", "12-31")
# 觀測數門檻。6862 上市未滿兩年，三年窗口不存在，所以門檻訂在「一年份週報酬」，
# 低於此就不是精度問題而是根本算不出來。實際觀測數一律寫進產物。
MIN_BETA_WEEKS = 52


def load(name: str):
    with (RAW / name).open(encoding="utf-8") as handle:
        return json.load(handle)["data"]


def pivot(rows):
    result = collections.defaultdict(dict)
    for row in rows:
        result[row["date"]][row["type"]] = row["value"]
    return dict(result)


def weekday_label(iso_date: str) -> str:
    weekday = "一二三四五六日"[dt.date.fromisoformat(iso_date).weekday()]
    return f"{iso_date}（星期{weekday}）"


def quarter_dates(year: int):
    return [f"{year}-{suffix}" for suffix in QUARTER_ENDS]


def month_sum(rows, year: int, first_month: int, last_month: int) -> int:
    return sum(
        row["revenue"]
        for row in rows
        if row["revenue_year"] == year and first_month <= row["revenue_month"] <= last_month
    )


def annual_single(statement, year: int, metric: str):
    values = [statement.get(date, {}).get(metric) for date in quarter_dates(year)]
    return None if any(value is None for value in values) else sum(values)


def annual_cumulative(statement, year: int, metric: str):
    return statement.get(f"{year}-12-31", {}).get(metric)


def weekly_last(rows):
    by_week = {}
    for row in rows:
        key = dt.date.fromisoformat(row["date"]).isocalendar()[:2]
        if key not in by_week or row["date"] > by_week[key][0]:
            by_week[key] = (row["date"], row["close"])
    return {date: close for date, close in sorted(by_week.values())}


def _beta_from(stock, index, label: str, minimum: int):
    dates = sorted(set(stock) & set(index))
    if len(dates) - 1 < minimum:
        raise RuntimeError(f"{label}: only {len(dates) - 1} aligned returns; below the {minimum} floor")
    import math

    stock_returns = [math.log(stock[new] / stock[old]) for old, new in zip(dates, dates[1:])]
    index_returns = [math.log(index[new] / index[old]) for old, new in zip(dates, dates[1:])]
    count = len(stock_returns)
    stock_mean = statistics.fmean(stock_returns)
    index_mean = statistics.fmean(index_returns)
    stock_dev = [value - stock_mean for value in stock_returns]
    index_dev = [value - index_mean for value in index_returns]
    covariance = sum(a * b for a, b in zip(stock_dev, index_dev)) / (count - 1)
    index_variance = sum(value * value for value in index_dev) / (count - 1)
    stock_variance = sum(value * value for value in stock_dev) / (count - 1)
    beta = covariance / index_variance
    correlation = covariance / math.sqrt(stock_variance * index_variance)
    return {
        "frequency": label,
        "beta": round(beta, 6),
        "correlation": round(correlation, 6),
        "observations": len(stock_returns),
        "first_date": dates[0],
        "first_date_label": weekday_label(dates[0]),
        "last_date": dates[-1],
        "last_date_label": weekday_label(dates[-1]),
    }


def beta_vs_taiex(stock_rows, index_rows):
    """日與週兩個頻率都算，兩個都印。

    只報一個頻率是本輪被獨立審查打中的地方：同一份快照、同一條公式，
    週報酬給 1.88、日報酬給 1.14，差 65%。頻率選擇會直接改變 WACC 與所有情境值，
    所以它必須是一個看得見的選擇，不能藏在函式裡。
    """
    weekly = _beta_from(weekly_last(stock_rows), weekly_last(index_rows), "weekly", MIN_BETA_WEEKS)
    daily = _beta_from(
        {row["date"]: row["close"] for row in stock_rows},
        {row["date"]: row["close"] for row in index_rows},
        "daily",
        200,
    )
    return {
        "primary_frequency": "weekly",
        "primary_frequency_reason": (
            "週報酬對非同步交易與微結構雜訊較不敏感，是台股中小型股 beta 的常見做法；"
            "但本案兩個頻率差 65%，所以模型另跑日 beta 的敏感度，不宣稱週值是正確答案"
        ),
        "beta": weekly["beta"],
        "correlation": weekly["correlation"],
        "weekly_returns": weekly["observations"],
        "weekly": weekly,
        "daily": daily,
        "frequency_spread_pct": round(weekly["beta"] / daily["beta"] - 1, 4),
        "first_date": weekly["first_date"],
        "first_date_label": weekly["first_date_label"],
        "last_date": weekly["last_date"],
        "last_date_label": weekly["last_date_label"],
        "expected_weekly_returns_for_3y": 156,
        "window_shortfall_reason": (
            "6862 於 2024-10-23（星期三）掛牌，可得報價期間短於三年；"
            "兩個頻率的 beta 都以全部可得報酬計算，未以任何方式外推補齊"
        ),
        "methodology": (
            "與 TAIEX 對齊之收盤對數報酬，樣本共變異數／變異數；"
            "僅價格報酬，未還原股利與現金減資"
        ),
        "caveat": (
            "beta 衡量的是與市場報酬的共變動，不是個股自身的跌幅。"
            "第一版把「股價從 259 跌到 110 所以 beta 偏高」寫進理由，那是錯的機制描述"
        ),
    }


def prove_income_granularity(income, monthly):
    q2_statement = income["2025-06-30"]["Revenue"]
    single = month_sum(monthly, 2025, 4, 6)
    cumulative = month_sum(monthly, 2025, 1, 6)
    single_error = abs(q2_statement - single) / single
    cumulative_error = abs(q2_statement - cumulative) / cumulative
    mode = "single" if single_error < cumulative_error else "cumulative"
    if mode != "single" or single_error > 0.001:
        raise RuntimeError("Income-statement granularity proof failed")
    return {
        "status": "PASS",
        "mode": mode,
        "proof_period": "2025Q2",
        "statement_revenue_mm": round(q2_statement / MM, 3),
        "apr_jun_monthly_mm": round(single / MM, 3),
        "jan_jun_monthly_mm": round(cumulative / MM, 3),
        "single_error": round(single_error, 10),
        "cumulative_error": round(cumulative_error, 10),
    }


def prove_cashflow_granularity(cashflow):
    quarters = [cashflow[date]["Depreciation"] for date in quarter_dates(2025)]
    monotonic = all(quarters[index] < quarters[index + 1] for index in range(3))
    ratio = quarters[-1] / quarters[0]
    mode = "cumulative" if monotonic and ratio > 2.5 else "single"
    if mode != "cumulative":
        raise RuntimeError("Cash-flow-statement granularity proof failed")
    return {
        "status": "PASS",
        "mode": mode,
        "proof_period": "FY2025",
        "depreciation_quarters_mm": [round(value / MM, 3) for value in quarters],
        "monotonic": monotonic,
        "q4_to_q1_ratio": round(ratio, 4),
    }


def assert_near(name: str, actual: float, expected: float, tolerance: float) -> None:
    if abs(actual - expected) > tolerance:
        raise RuntimeError(
            f"data-lock mismatch {name}: raw={actual} locked={expected} tolerance={tolerance}"
        )


def load_optional(name: str):
    """興櫃個股在 FinMind 沒有本益比／財報／集保申報。缺集不是漏抓，回空 list。"""
    path = RAW / name
    if not path.exists():
        return []
    return load(name)


def peer_snapshot(stock_id: str):
    prices = load(f"{stock_id}_price.json")
    pers = load_optional(f"{stock_id}_per.json")
    monthly = load(f"{stock_id}_monthrev.json")
    income = pivot(load_optional(f"{stock_id}_income.json"))

    ordered = sorted(monthly, key=lambda row: (row["revenue_year"], row["revenue_month"]))
    ttm = sum(row["revenue"] for row in ordered[-12:]) if len(ordered) >= 12 else None
    prior = sum(row["revenue"] for row in ordered[-24:-12]) if len(ordered) >= 24 else None

    fy2025 = quarter_dates(2025)
    complete = all(date in income and "Revenue" in income[date] for date in fy2025)
    fy2025_revenue = sum(income[date]["Revenue"] for date in fy2025) if complete else None
    fy2025_gross = sum(income[date].get("GrossProfit", 0.0) for date in fy2025) if complete else None
    fy2025_eps = sum(income[date].get("EPS", 0.0) for date in fy2025) if complete else None

    quarters = [date for date in sorted(income) if income[date].get("Revenue")]
    latest_quarter = quarters[-1] if quarters else None
    latest = income.get(latest_quarter, {}) if latest_quarter else {}

    shareholding = load_optional(f"{stock_id}_shareholding.json")
    shares_issued = shareholding[-1]["NumberOfSharesIssued"] if shareholding else None
    market_cap = prices[-1]["close"] * shares_issued if prices and shares_issued else None
    per = pers[-1]["PER"] if pers else None
    # P/E 可用性：兩個獨立條件各自成立才算「這個倍數在講獲利」。
    # 千如與鈞寶的 TTM EPS 掉到 0.5 元附近，倍數衝到三位數——那不是估值高，
    # 是分母趨近零。混進中位數就會污染整組。
    ttm_eps_implied = (prices[-1]["close"] / per) if per and prices else None
    per_usable = bool(
        per
        and 0 < per < 60
        and latest.get("Revenue")
        and latest.get("OperatingIncome", 0.0) / latest["Revenue"] >= 0.05
    )

    return {
        "stock_id": stock_id,
        "name": PEER_NAMES[stock_id],
        "price_close": prices[-1]["close"] if prices else None,
        "price_date": prices[-1]["date"] if prices else None,
        "price_date_label": weekday_label(prices[-1]["date"]) if prices else None,
        "per": pers[-1]["PER"] if pers else None,
        "pbr": pers[-1]["PBR"] if pers else None,
        "per_date": pers[-1]["date"] if pers else None,
        "ttm_revenue_mm": round(ttm / MM, 1) if ttm else None,
        "ttm_revenue_yoy_pct": round(100 * (ttm / prior - 1), 1) if ttm and prior else None,
        "fy2025_revenue_mm": round(fy2025_revenue / MM, 1) if fy2025_revenue else None,
        "fy2025_gross_margin_pct": (
            round(100 * fy2025_gross / fy2025_revenue, 1) if fy2025_revenue else None
        ),
        "fy2025_eps_sum_rounded_quarters": round(fy2025_eps, 2) if fy2025_eps is not None else None,
        "latest_quarter": latest_quarter,
        "latest_quarter_gross_margin_pct": (
            round(100 * latest.get("GrossProfit", 0.0) / latest["Revenue"], 1)
            if latest.get("Revenue")
            else None
        ),
        "latest_quarter_operating_margin_pct": (
            round(100 * latest.get("OperatingIncome", 0.0) / latest["Revenue"], 1)
            if latest.get("Revenue")
            else None
        ),
        "shares_issued": shares_issued,
        "shares_issued_date": shareholding[-1]["date"] if shareholding else None,
        "shares_issued_date_label": (
            weekday_label(shareholding[-1]["date"]) if shareholding else None
        ),
        "data_gaps": [
            name
            for name, present in (
                ("per", bool(pers)),
                ("income", bool(income)),
                ("shareholding", bool(shareholding)),
            )
            if not present
        ],
        "market_cap_mm": round(market_cap / MM, 1) if market_cap else None,
        "ps_ttm": round(market_cap / ttm, 4) if market_cap and ttm else None,
        "ttm_eps_implied": round(ttm_eps_implied, 2) if ttm_eps_implied else None,
        "per_usable": per_usable,
        "per_usable_basis": (
            "P/E < 60 倍且最新季營益率 ≥ 5%。兩者都是為了排除『分母趨近零把倍數撐爆』"
            "的情形；不可用者不進 core 中位數，但仍列在表上並標明原因"
        ),
    }


def delisted_evidence():
    """奇力新 2456：抓不到報價本身就是證據，留在產物裡而不是只寫在正文。"""
    prices = load("2456_price.json")
    pers = load("2456_per.json")
    monthly = load("2456_monthrev.json")
    return {
        "stock_id": "2456",
        "name": PEER_NAMES["2456"],
        "price_rows": len(prices),
        "per_rows": len(pers),
        "monthrev_rows": len(monthly),
        "last_per_date": pers[-1]["date"] if pers else None,
        "last_per_value": pers[-1]["PER"] if pers else None,
        "reading": (
            "FinMind 對這檔已下市個股回傳了到 2026-07-09（星期四）為止的凍結本益比序列，"
            "看起來像『2026 年年中才停止交易』。實際是 TWSE 官方終止上市清單記載的 "
            "2022-01-05（星期三）——差了四年半。"
            "本案不採信 FinMind 的存續狀態，2456 依官方紀錄移出可比清單"
        ),
        "official_record": {
            "delisting_date": "2022-01-05",
            "delisting_date_label": "2022-01-05（星期三）",
            "source": "臺灣證券交易所 OpenAPI 終止上市公司清單（DelistingDate 111/01/05）",
            "url": "https://openapi.twse.com.tw/v1/company/suspendListingCsvAndHtml",
            "mechanism": "依企業併購法股份轉換予國巨（2327），每 1 股換發 0.2002 股國巨，最後交易日 2021-12-28（星期二）收 94.60 元",
        },
        "lesson": (
            "資料源的『序列到哪一天』不能拿來推論存續狀態。"
            "本案第一版就是這樣把終止上市日推成 2026-07，"
            "被交易所官方清單推翻。存續狀態一律以交易所清單為準"
        ),
    }


def main() -> int:
    lock = json.loads(LOCK_PATH.read_text(encoding="utf-8"))
    locked = {entry["key"]: entry for entry in lock["entries"]}

    income = pivot(load(f"{TARGET}_income.json"))
    balance = pivot(load(f"{TARGET}_balance.json"))
    cashflow = pivot(load(f"{TARGET}_cashflow.json"))
    monthly = load(f"{TARGET}_monthrev.json")
    prices = load(f"{TARGET}_price.json")
    pers = load(f"{TARGET}_per.json")
    taiex = load("TAIEX_price.json")
    foreign = load(f"{TARGET}_foreign_holding.json")
    tdcc = load(f"{TARGET}_tdcc_holding.json")

    income_granularity = prove_income_granularity(income, monthly)
    cashflow_granularity = prove_cashflow_granularity(cashflow)

    years = [2024, 2025]
    annual = {}
    for year in years:
        revenue = annual_single(income, year, "Revenue")
        gross = annual_single(income, year, "GrossProfit")
        operating = annual_single(income, year, "OperatingIncome")
        nonoperating = annual_single(income, year, "TotalNonoperatingIncomeAndExpense")
        net_parent = annual_single(income, year, "EquityAttributableToOwnersOfParent")
        eps = annual_single(income, year, "EPS")
        depreciation = annual_cumulative(cashflow, year, "Depreciation")
        amortisation = annual_cumulative(cashflow, year, "AmortizationExpense") or 0.0
        operating_cash = annual_cumulative(cashflow, year, "CashFlowsFromOperatingActivities")
        capex = abs(annual_cumulative(cashflow, year, "PropertyAndPlantAndEquipment"))
        annual[str(year)] = {
            "revenue_mm": round(revenue / MM, 3),
            "gross_profit_mm": round(gross / MM, 3),
            "gross_margin": round(gross / revenue, 6),
            "operating_income_mm": round(operating / MM, 3),
            "operating_margin": round(operating / revenue, 6),
            "nonoperating_mm": round(nonoperating / MM, 3),
            "net_profit_parent_mm": round(net_parent / MM, 3),
            "eps": round(eps, 2),
            "da_mm": round((depreciation + amortisation) / MM, 3),
            "operating_cash_flow_mm": round(operating_cash / MM, 3),
            "capex_mm": round(capex / MM, 3),
            "free_cash_flow_mm": round((operating_cash - capex) / MM, 3),
        }

    quarterly = {}
    for date in sorted(income):
        row = income[date]
        if not row.get("Revenue") or not date.endswith(QUARTER_ENDS):
            continue
        revenue = row["Revenue"]
        quarterly[date] = {
            "date_label": weekday_label(date),
            "revenue_mm": round(revenue / MM, 3),
            "gross_margin": round(row.get("GrossProfit", 0.0) / revenue, 6),
            "operating_margin": round(row.get("OperatingIncome", 0.0) / revenue, 6),
            "nonoperating_mm": round(row.get("TotalNonoperatingIncomeAndExpense", 0.0) / MM, 3),
            "net_profit_parent_mm": round(
                row.get("EquityAttributableToOwnersOfParent", 0.0) / MM, 3
            ),
            "eps": row.get("EPS"),
        }

    ordered_months = sorted(monthly, key=lambda row: (row["revenue_year"], row["revenue_month"]))
    monthly_series = [
        {
            "month": f"{row['revenue_year']}-{row['revenue_month']:02d}",
            "revenue_mm": round(row["revenue"] / MM, 3),
        }
        for row in ordered_months
    ]
    ttm_revenue = sum(row["revenue"] for row in ordered_months[-12:])
    prior_ttm_revenue = sum(row["revenue"] for row in ordered_months[-24:-12])
    latest_month = ordered_months[-1]
    year_ago_month = next(
        row
        for row in ordered_months
        if row["revenue_year"] == latest_month["revenue_year"] - 1
        and row["revenue_month"] == latest_month["revenue_month"]
    )

    balance_date = "2026-03-31"
    balance_row = balance[balance_date]
    cash = balance_row["CashAndCashEquivalents"]
    total_debt = (
        balance_row.get("ShorttermBorrowings", 0.0)
        + balance_row.get("LongtermBorrowings", 0.0)
        + balance_row.get("BondsPayable", 0.0)
    )

    latest_price = prices[-1]
    latest_per = pers[-1]
    per_history = [row["PER"] for row in pers if row["PER"] > 0]
    pbr_history = [row["PBR"] for row in pers if row["PBR"] > 0]

    def floor_percentile(values, ratio):
        ordered = sorted(values)
        return ordered[int((len(ordered) - 1) * ratio)]

    issued_shares = int(locked["shares_issued"]["value"])
    ttm_eps = sum(
        income[date]["EPS"]
        for date in ("2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31")
    )

    assert_near("price_close", latest_price["close"], locked["price_close"]["value"], 1e-9)
    assert_near("per_twse", latest_per["PER"], locked["per_twse"]["value"], 1e-9)
    assert_near("pbr_twse", latest_per["PBR"], locked["pbr_twse"]["value"], 1e-9)
    assert_near(
        "fy2025_revenue",
        annual_single(income, 2025, "Revenue"),
        locked["fy2025_revenue"]["value"],
        1.0,
    )
    assert_near("fy2025_eps_sum_rounded_quarters", annual_single(income, 2025, "EPS"), locked["fy2025_eps_sum_rounded_quarters"]["value"], 0.005)
    assert_near("fy2024_eps", annual_single(income, 2024, "EPS"), locked["fy2024_eps"]["value"], 0.005)
    assert_near("ttm_eps", ttm_eps, locked["ttm_eps"]["value"], 0.005)
    assert_near("ttm_revenue", ttm_revenue, locked["ttm_revenue"]["value"], 1.0)
    assert_near(
        "q1_2026_revenue", income["2026-03-31"]["Revenue"], locked["q1_2026_revenue"]["value"], 1.0
    )
    assert_near("q1_2026_eps", income["2026-03-31"]["EPS"], locked["q1_2026_eps"]["value"], 0.005)
    assert_near(
        "q2_2025_nonoperating",
        income["2025-06-30"]["TotalNonoperatingIncomeAndExpense"],
        locked["q2_2025_nonoperating"]["value"],
        1.0,
    )
    assert_near("net_cash_2026q1", cash - total_debt, locked["net_cash_2026q1"]["value"], 1.0)
    assert_near(
        "bonds_payable_2026q1",
        balance_row["BondsPayable"],
        locked["bonds_payable_2026q1"]["value"],
        1.0,
    )
    assert_near(
        "equity_parent_2026q1",
        balance_row["EquityAttributableToOwnersOfParent"],
        locked["equity_parent_2026q1"]["value"],
        1.0,
    )
    assert_near(
        "shares_issued", foreign[-1]["NumberOfSharesIssued"], locked["shares_issued"]["value"], 0.5
    )
    assert_near(
        "foreign_holding_ratio",
        foreign[-1]["ForeignInvestmentSharesRatio"],
        locked["foreign_holding_ratio"]["value"],
        1e-9,
    )
    tdcc_top = next(row for row in tdcc if row["level"] == "15")
    tdcc_total = next(row for row in tdcc if row["level"] == "17")
    assert_near("tdcc_top_tier_pct", tdcc_top["pct_of_custody"], locked["tdcc_top_tier_pct"]["value"], 1e-9)
    assert_near("tdcc_top_tier_holders", tdcc_top["holders"], locked["tdcc_top_tier_holders"]["value"], 0.5)

    peers = [peer_snapshot(stock_id) for stock_id in PEERS]
    assert_near(
        "peer_3357_ttm_revenue",
        next(peer for peer in peers if peer["stock_id"] == "3357")["ttm_revenue_mm"] * MM,
        locked["peer_3357_ttm_revenue"]["value"],
        60_000.0,
    )
    assert_near(
        "peer_3357_per",
        next(peer for peer in peers if peer["stock_id"] == "3357")["per"],
        locked["peer_3357_per"]["value"],
        1e-9,
    )

    result = {
        "as_of": lock["asOf"],
        "topic": "6862-ai-server-power-inductor-analysis",
        "data_lock_version": lock["lock_version"],
        "granularity": {"income": income_granularity, "cashflow": cashflow_granularity},
        "annual": annual,
        "quarterly": quarterly,
        "monthly_revenue": monthly_series,
        "revenue_momentum": {
            "ttm_revenue_mm": round(ttm_revenue / MM, 3),
            "prior_ttm_revenue_mm": round(prior_ttm_revenue / MM, 3),
            "ttm_yoy": round(ttm_revenue / prior_ttm_revenue - 1, 6),
            "latest_month": f"{latest_month['revenue_year']}-{latest_month['revenue_month']:02d}",
            "latest_month_revenue_mm": round(latest_month["revenue"] / MM, 3),
            "latest_month_yoy": round(latest_month["revenue"] / year_ago_month["revenue"] - 1, 6),
            "q1_2026_revenue_mm": round(month_sum(monthly, 2026, 1, 3) / MM, 3),
            "q2_2026_revenue_mm": round(month_sum(monthly, 2026, 4, 6) / MM, 3),
            "q1_2026_yoy": round(month_sum(monthly, 2026, 1, 3) / month_sum(monthly, 2025, 1, 3) - 1, 6),
            "q2_2026_yoy": round(month_sum(monthly, 2026, 4, 6) / month_sum(monthly, 2025, 4, 6) - 1, 6),
        },
        "balance": {
            "date": balance_date,
            "date_label": weekday_label(balance_date),
            "cash_mm": round(cash / MM, 3),
            "short_term_borrowings_mm": round(balance_row.get("ShorttermBorrowings", 0.0) / MM, 3),
            "long_term_borrowings_mm": round(balance_row.get("LongtermBorrowings", 0.0) / MM, 3),
            "bonds_payable_mm": round(balance_row.get("BondsPayable", 0.0) / MM, 3),
            "total_debt_mm": round(total_debt / MM, 3),
            "net_cash_mm": round((cash - total_debt) / MM, 3),
            "inventories_mm": round(balance_row["Inventories"] / MM, 3),
            "ppe_mm": round(balance_row["PropertyPlantAndEquipment"] / MM, 3),
            "equity_parent_mm": round(balance_row["EquityAttributableToOwnersOfParent"] / MM, 3),
            "noncontrolling_interests_mm": round(balance_row.get("NoncontrollingInterests", 0.0) / MM, 3),
            "treasury_shares": int(
                balance_row.get("NumberOfSharesInEntityHeldByEntityAndByItsSubsidiaries", 0)
            ),
            "book_value_per_share": round(
                balance_row["EquityAttributableToOwnersOfParent"] / issued_shares, 4
            ),
        },
        "market": {
            "price_close": latest_price["close"],
            "price_date": latest_price["date"],
            "price_date_label": weekday_label(latest_price["date"]),
            "listing_date": prices[0]["date"],
            "listing_date_label": weekday_label(prices[0]["date"]),
            "trading_days_since_listing": len(prices),
            "all_time_high_close": max(row["close"] for row in prices),
            "all_time_high_date": max(prices, key=lambda row: row["close"])["date"],
            "all_time_low_close": min(row["close"] for row in prices),
            "all_time_low_date": min(prices, key=lambda row: row["close"])["date"],
            "issued_shares": issued_shares,
            "market_cap_mm": round(latest_price["close"] * issued_shares / MM, 3),
            "per": latest_per["PER"],
            "pbr": latest_per["PBR"],
            "dividend_yield": latest_per["dividend_yield"],
            "ttm_eps": round(ttm_eps, 2),
            "ps_ttm": round(latest_price["close"] * issued_shares / ttm_revenue, 4),
            "per_percentiles": {
                f"p{int(ratio * 100)}": round(floor_percentile(per_history, ratio), 2)
                for ratio in (0.0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0)
            },
            "pbr_percentiles": {
                f"p{int(ratio * 100)}": round(floor_percentile(pbr_history, ratio), 2)
                for ratio in (0.0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0)
            },
            "per_observations": len(per_history),
            "pbr_observations": len(pbr_history),
            "percentile_selector": "floor selector sorted[floor((n-1)*p)]，與估值引擎同法，非線性內插",
            "history_caveat": (
                "百分位母體只有上市後 "
                f"{len(per_history)} 個交易日（2024-10-23（星期三）起），"
                "不含 2021-22 缺貨潮，不可當長週期估值帶使用"
            ),
        },
        "beta": beta_vs_taiex(prices, taiex),
        "ownership": {
            "foreign_ratio_pct": foreign[-1]["ForeignInvestmentSharesRatio"],
            "foreign_ratio_date": foreign[-1]["date"],
            "foreign_ratio_date_label": weekday_label(foreign[-1]["date"]),
            "foreign_shares": foreign[-1]["ForeignInvestmentShares"],
            "tdcc_date": tdcc_top["date"],
            "tdcc_date_label": weekday_label(tdcc_top["date"]),
            "tdcc_total_holders": tdcc_total["holders"],
            "tdcc_top_tier_holders": tdcc_top["holders"],
            "tdcc_top_tier_shares": tdcc_top["shares"],
            "tdcc_top_tier_pct": tdcc_top["pct_of_custody"],
            "implied_float_pct": round(100 - tdcc_top["pct_of_custody"], 2),
            "implied_float_shares": tdcc_total["shares"] - tdcc_top["shares"],
            "reconciliation_note": (
                "交易所外資持股 "
                f"{foreign[-1]['ForeignInvestmentSharesRatio']}% 與集保千張以上級距 "
                f"{tdcc_top['pct_of_custody']}% 兩個口徑同向且量級相近，"
                "指向同一批境外控股主體；本案只做對帳警告，不硬湊等式，"
                "實際身分待年報前十大股東表確認〔待確認〕"
            ),
        },
        "peers": peers,
        "delisted_peer": delisted_evidence(),
    }

    OUT_PATH.write_text(
        json.dumps(result, ensure_ascii=False, indent=2, sort_keys=False) + "\n", encoding="utf-8"
    )

    print(f"income granularity : PASS ({income_granularity['mode']}, err={income_granularity['single_error']:.2e})")
    print(f"cashflow granularity: PASS ({cashflow_granularity['mode']}, Q4/Q1={cashflow_granularity['q4_to_q1_ratio']})")
    print(f"data-lock reconcile : PASS (20 values)")
    print(
        f"beta               : {result['beta']['beta']} over {result['beta']['weekly_returns']} weekly returns "
        f"(expected 156 for 3y; listing {result['market']['listing_date']})"
    )
    print(f"WROTE {OUT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
