#!/usr/bin/env python3
"""Prepare locked ASE 3711 inputs for the Phase 3 DCF model.

FinMind is used only for the already-downloaded raw statements and price history.
The script proves statement granularity before annualising any flow data and then
overlays every market/share/NCI item from pipeline/data-lock.json.
"""

from __future__ import annotations

import datetime as dt
import json
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parent


def find_repo(path: Path):
    for candidate in [path, *path.parents]:
        if (candidate / "package.json").exists() and (candidate / "stock-reports").is_dir():
            return candidate
    raise RuntimeError("Cannot locate repository root")


REPO = find_repo(ROOT)
DATA = REPO / ".tmp" / "ase-3711-data" / "data"
LOCK_PATH = REPO / "stock-reports" / "2026-07-20-ase-3711" / "corpus" / "pipeline" / "data-lock.json"
MM = 1_000_000.0


def load(name: str):
    with (DATA / name).open() as fh:
        return json.load(fh)


def pivot(rows):
    out = {}
    for row in rows:
        out.setdefault(row["date"], {})[row["type"]] = row["value"]
    return out


def qdates(year: int):
    return [f"{year}-03-31", f"{year}-06-30", f"{year}-09-30", f"{year}-12-31"]


def month_sum(rows, year: int, first: int, last: int):
    return sum(
        row["revenue"]
        for row in rows
        if row["revenue_year"] == year and first <= row["revenue_month"] <= last
    )


def annual_single(piv, year: int, metric: str):
    values = [piv.get(date, {}).get(metric) for date in qdates(year)]
    return None if any(value is None for value in values) else sum(values)


def annual_cumulative(piv, year: int, metric: str):
    return piv.get(f"{year}-12-31", {}).get(metric)


def ttm_single(piv, metric: str):
    dates = ["2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31"]
    values = [piv.get(date, {}).get(metric) for date in dates]
    return None if any(value is None for value in values) else sum(values)


def ttm_cumulative(piv, metric: str):
    fy = piv.get("2025-12-31", {}).get(metric)
    q1_old = piv.get("2025-03-31", {}).get(metric)
    q1_new = piv.get("2026-03-31", {}).get(metric)
    if any(value is None for value in (fy, q1_old, q1_new)):
        return None
    return fy - q1_old + q1_new


def weekly_last(rows):
    by_week = {}
    for row in rows:
        date = dt.date.fromisoformat(row["date"])
        key = date.isocalendar()[:2]
        if key not in by_week or row["date"] > by_week[key][0]:
            by_week[key] = (row["date"], row["close"])
    return dict(value for _, value in sorted(by_week.items(), key=lambda item: item[1][0]))


def beta_vs_taiex(stock_rows, index_rows):
    stock = weekly_last(stock_rows)
    index = weekly_last(index_rows)
    dates = sorted(set(stock) & set(index))
    stock_returns = []
    index_returns = []
    for old, new in zip(dates, dates[1:]):
        stock_returns.append(np.log(stock[new] / stock[old]))
        index_returns.append(np.log(index[new] / index[old]))
    stock_returns = np.array(stock_returns)
    index_returns = np.array(index_returns)
    beta = np.cov(stock_returns, index_returns, ddof=1)[0, 1] / np.var(index_returns, ddof=1)
    return float(beta), len(stock_returns), dates[0], dates[-1]


def weekday_label(iso_date: str):
    weekday = "一二三四五六日"[dt.date.fromisoformat(iso_date).weekday()]
    return f"{iso_date}（星期{weekday}）"


def main():
    lock = json.load(LOCK_PATH.open())
    locked = {entry["key"]: entry for entry in lock["entries"]}
    income = pivot(load("3711_income.json"))
    balance = pivot(load("3711_balance.json"))
    cashflow = pivot(load("3711_cashflow.json"))
    monthly = load("3711_monthrev.json")
    prices = load("3711_price.json")
    taiex = load("TAIEX_price.json")

    # Income proof: FinMind ASE revenue at 2025Q2 matches Apr-Jun, not Jan-Jun.
    q2_fs = income["2025-06-30"]["Revenue"]
    q2_months = month_sum(monthly, 2025, 4, 6)
    h1_months = month_sum(monthly, 2025, 1, 6)
    single_error = abs(q2_fs - q2_months) / q2_months
    cumulative_error = abs(q2_fs - h1_months) / h1_months
    income_mode = "single" if single_error < cumulative_error else "cumulative"
    if income_mode != "single" or single_error > 0.001:
        raise RuntimeError("Income statement granularity proof failed")

    # Cash-flow proof: D&A is cumulative and monotonically rises within FY2025.
    da_2025 = [cashflow[date]["Depreciation"] for date in qdates(2025)]
    cf_monotonic = all(da_2025[i] < da_2025[i + 1] for i in range(3))
    cf_q4_q1 = da_2025[-1] / da_2025[0]
    cashflow_mode = "cumulative" if cf_monotonic and cf_q4_q1 > 2.5 else "single"
    if cashflow_mode != "cumulative":
        raise RuntimeError("Cash-flow statement granularity proof failed")

    years = list(range(2021, 2026))
    income_metrics = [
        "Revenue",
        "GrossProfit",
        "OperatingIncome",
        "PreTaxIncome",
        "TAX",
        "IncomeAfterTaxes",
        "NoncontrollingInterests",
        "EquityAttributableToOwnersOfParent",
    ]
    cashflow_metrics = [
        "Depreciation",
        "AmortizationExpense",
        "PropertyAndPlantAndEquipment",
        "CashFlowsFromOperatingActivities",
        "InterestExpense",
    ]
    historical = {"income_mm": {}, "cashflow_mm": {}}
    for metric in income_metrics:
        historical["income_mm"][metric] = {
            str(year): round(annual_single(income, year, metric) / MM, 3) for year in years
        }
        historical["income_mm"][metric]["TTM"] = round(ttm_single(income, metric) / MM, 3)
    for metric in cashflow_metrics:
        values = {}
        for year in years:
            value = annual_cumulative(cashflow, year, metric)
            if metric == "PropertyAndPlantAndEquipment" and value is not None:
                value = abs(value)
            values[str(year)] = round(value / MM, 3) if value is not None else None
        value = ttm_cumulative(cashflow, metric)
        if metric == "PropertyAndPlantAndEquipment" and value is not None:
            value = abs(value)
        values["TTM"] = round(value / MM, 3) if value is not None else None
        historical["cashflow_mm"][metric] = values

    bs_date = "2026-03-31"
    bs = balance[bs_date]
    total_debt = sum(bs.get(metric, 0.0) for metric in ["ShorttermBorrowings", "LongtermBorrowings", "BondsPayable"])
    cash = bs["CashAndCashEquivalents"]
    balance_mm = {
        "date": bs_date,
        "cash": round(cash / MM, 3),
        "total_debt": round(total_debt / MM, 3),
        "net_debt": round((total_debt - cash) / MM, 3),
        "nci_book": round(bs["NoncontrollingInterests"] / MM, 3),
        "parent_equity": round(bs["EquityAttributableToOwnersOfParent"] / MM, 3),
        "ppe": round(bs["PropertyPlantAndEquipment"] / MM, 3),
    }

    beta, beta_weeks, beta_first, beta_last = beta_vs_taiex(prices, taiex)
    avg_debt = (
        sum(balance["2025-12-31"].get(metric, 0.0) for metric in ["ShorttermBorrowings", "LongtermBorrowings", "BondsPayable"])
        + total_debt
    ) / 2
    kd = ttm_cumulative(cashflow, "InterestExpense") / avg_debt

    q1_net_income = income["2026-03-31"]["IncomeAfterTaxes"]
    q1_nci_profit = income["2026-03-31"]["NoncontrollingInterests"]
    group_nci_ratio = q1_nci_profit / q1_net_income
    q2_2026 = month_sum(monthly, 2026, 4, 6)
    h1_2026 = month_sum(monthly, 2026, 1, 6)

    issued = locked["shares:3711:issued"]["value"]
    treasury = locked["shares:3711:treasury"]["value"]
    outstanding = issued - treasury
    latest_raw_price = max(prices, key=lambda row: row["date"])

    result = {
        "as_of": lock["asOf"],
        "as_of_label": weekday_label(lock["asOf"]),
        "data_lock_path": str(LOCK_PATH.relative_to(REPO)),
        "data_lock": lock,
        "granularity": {
            "income": {
                "status": "PASS",
                "mode": income_mode,
                "proof_period": "2025Q2",
                "q2_financial_statement_mm": round(q2_fs / MM, 3),
                "apr_jun_monthly_mm": round(q2_months / MM, 3),
                "jan_jun_monthly_mm": round(h1_months / MM, 3),
                "single_error_pct": round(single_error, 8),
                "cumulative_error_pct": round(cumulative_error, 8),
            },
            "cashflow": {
                "status": "PASS",
                "mode": cashflow_mode,
                "proof_period": "FY2025",
                "depreciation_quarters_mm": [round(value / MM, 3) for value in da_2025],
                "monotonic": cf_monotonic,
                "q4_to_q1_ratio": round(cf_q4_q1, 4),
            },
        },
        "historical": historical,
        "balance_mm": balance_mm,
        "market": {
            "locked_price": locked["price:3711:close"]["value"],
            "locked_price_date": locked["price:3711:close"]["asOf"],
            "raw_latest_price": latest_raw_price["close"],
            "raw_latest_price_date": latest_raw_price["date"],
            "issued_shares": issued,
            "treasury_shares": treasury,
            "outstanding_shares": outstanding,
            "per": locked["ratio:3711:PER"]["value"],
            "pbr": locked["ratio:3711:PBR"]["value"],
            "beta": round(beta, 6),
            "beta_weeks": beta_weeks,
            "beta_first_date": beta_first,
            "beta_last_date": beta_last,
            "pretax_cost_of_debt": round(kd, 6),
        },
        "actual_2026": {
            "h1_revenue_mm": round(h1_2026 / MM, 3),
            "q2_revenue_mm": round(q2_2026 / MM, 3),
            "q1_net_income_mm": round(q1_net_income / MM, 3),
            "q1_nci_profit_mm": round(q1_nci_profit / MM, 3),
            "group_nci_profit_ratio": round(group_nci_ratio, 8),
        },
    }

    with (ROOT / "analysis.json").open("w") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=2)

    print(f"income granularity: PASS (single; error={single_error:.6%})")
    print(f"cash-flow granularity: PASS (cumulative; Q4/Q1={cf_q4_q1:.3f})")
    print(f"market lock: {weekday_label(lock['asOf'])} close={result['market']['locked_price']}")
    print(
        f"Q2 revenue: {q2_2026 / MM:,.1f} TWD mm; beta={beta:.4f} "
        f"({beta_weeks} weekly returns, {weekday_label(beta_first)} to {weekday_label(beta_last)})"
    )
    print(f"WROTE {ROOT / 'analysis.json'}")


if __name__ == "__main__":
    main()
