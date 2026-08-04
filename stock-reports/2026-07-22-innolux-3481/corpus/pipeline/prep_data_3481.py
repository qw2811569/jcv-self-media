#!/usr/bin/env python3
"""Prepare locked inputs for the Innolux 3481 Phase 3 DCF model.

Only already-downloaded FinMind/TWSE artifacts are read.  Flow-statement
granularity is proved before annual values are assembled, and every locked
value used by the workbook is reconciled to pipeline/data-lock.json.
"""

from __future__ import annotations

import datetime as dt
import json
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parent


def find_repo(path: Path) -> Path:
    for candidate in [path, *path.parents]:
        if (candidate / "docs" / "research" / "PLAYBOOK.md").exists():
            return candidate
    raise RuntimeError("Cannot locate repository root")


REPO = find_repo(ROOT)
DATA = REPO / ".tmp" / "innolux-3481-data" / "data"
LOCK_PATH = ROOT / "data-lock.json"
SOURCES_PATH = ROOT / "sources.jsonl"
MM = 1_000_000.0


def load(name: str):
    with (DATA / name).open(encoding="utf-8") as fh:
        return json.load(fh)


def pivot(rows):
    result = {}
    for row in rows:
        result.setdefault(row["date"], {})[row["type"]] = row["value"]
    return result


def quarter_dates(year: int):
    return [f"{year}-03-31", f"{year}-06-30", f"{year}-09-30", f"{year}-12-31"]


def month_sum(rows, year: int, first_month: int, last_month: int):
    return sum(
        row["revenue"]
        for row in rows
        if row["revenue_year"] == year
        and first_month <= row["revenue_month"] <= last_month
    )


def annual_single(statement, year: int, metric: str):
    values = [statement.get(date, {}).get(metric) for date in quarter_dates(year)]
    return None if any(value is None for value in values) else sum(values)


def annual_cumulative(statement, year: int, metric: str):
    return statement.get(f"{year}-12-31", {}).get(metric)


def ttm_cumulative(statement, metric: str):
    values = [
        statement.get("2025-12-31", {}).get(metric),
        statement.get("2025-03-31", {}).get(metric),
        statement.get("2026-03-31", {}).get(metric),
    ]
    if any(value is None for value in values):
        return None
    return values[0] - values[1] + values[2]


def operating_nwc(balance_row):
    """Operating NWC excluding cash, current financial assets/debt and tax."""
    operating_current_assets = (
        balance_row["CurrentAssets"]
        - balance_row.get("CashAndCashEquivalents", 0.0)
        - balance_row.get("CurrentFinancialAssetsAtFairvalueThroughProfitOrLoss", 0.0)
        - balance_row.get("FinancialAssetsAtAmortizedCost", 0.0)
    )
    operating_current_liabilities = (
        balance_row["CurrentLiabilities"]
        - balance_row.get("ShorttermBorrowings", 0.0)
        - balance_row.get("CurrentFinancialLiabilitiesAtFairValueThroughProfitOrLoss", 0.0)
        - balance_row.get("CurrentTaxLiabilities", 0.0)
    )
    return operating_current_assets - operating_current_liabilities


def weekly_last(rows, first_date: str, last_date: str):
    by_week = {}
    for row in rows:
        if not first_date <= row["date"] <= last_date:
            continue
        date = dt.date.fromisoformat(row["date"])
        key = date.isocalendar()[:2]
        if key not in by_week or row["date"] > by_week[key][0]:
            by_week[key] = (row["date"], row["close"])
    return dict(value for _, value in sorted(by_week.items(), key=lambda item: item[1][0]))


def beta_vs_taiex(stock_rows, index_rows, as_of: str):
    as_of_date = dt.date.fromisoformat(as_of)
    first_date = as_of_date.replace(year=as_of_date.year - 3).isoformat()
    stock = weekly_last(stock_rows, first_date, as_of)
    index = weekly_last(index_rows, first_date, as_of)
    dates = sorted(set(stock) & set(index))
    if len(dates) < 100:
        raise RuntimeError(f"Only {len(dates)} aligned weekly prices; beta window is incomplete")
    stock_returns = np.array(
        [np.log(stock[new] / stock[old]) for old, new in zip(dates, dates[1:])]
    )
    index_returns = np.array(
        [np.log(index[new] / index[old]) for old, new in zip(dates, dates[1:])]
    )
    beta = np.cov(stock_returns, index_returns, ddof=1)[0, 1] / np.var(
        index_returns, ddof=1
    )
    correlation = np.corrcoef(stock_returns, index_returns)[0, 1]
    return float(beta), float(correlation), len(stock_returns), dates[0], dates[-1]


def weekday_label(iso_date: str):
    weekday = "一二三四五六日"[dt.date.fromisoformat(iso_date).weekday()]
    return f"{iso_date}（星期{weekday}）"


def load_source_refs():
    wanted = {"C011", "C012", "C013", "C014", "C022", "C042", "C043"}
    result = {}
    with SOURCES_PATH.open(encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            row = json.loads(line)
            if row.get("claim_id") in wanted:
                result[row["claim_id"]] = row
    missing = wanted - set(result)
    if missing:
        raise RuntimeError(f"Missing source-ledger references: {sorted(missing)}")
    return result


def assert_near(name: str, actual: float, expected: float, tolerance: float):
    if abs(actual - expected) > tolerance:
        raise RuntimeError(
            f"data-lock mismatch {name}: raw={actual} locked={expected} tolerance={tolerance}"
        )


def main():
    lock = json.load(LOCK_PATH.open(encoding="utf-8"))
    locked = {entry["key"]: entry for entry in lock["entries"]}
    source_refs = load_source_refs()
    income = pivot(load("3481_income.json"))
    balance = pivot(load("3481_balance.json"))
    cashflow = pivot(load("3481_cashflow.json"))
    monthly = load("3481_monthrev.json")
    prices = load("3481_price.json")
    taiex = load("TAIEX_price.json")

    # Income is single-quarter: 2025Q2 FS revenue matches Apr-Jun, not Jan-Jun.
    q2_fs = income["2025-06-30"]["Revenue"]
    q2_months = month_sum(monthly, 2025, 4, 6)
    h1_2025_months = month_sum(monthly, 2025, 1, 6)
    single_error = abs(q2_fs - q2_months) / q2_months
    cumulative_error = abs(q2_fs - h1_2025_months) / h1_2025_months
    income_mode = "single" if single_error < cumulative_error else "cumulative"
    if income_mode != "single" or single_error > 0.001:
        raise RuntimeError("Income-statement granularity proof failed")

    # Cash flow is cumulative: 2025 depreciation rises monotonically Q1 to Q4.
    depreciation_quarters = [
        cashflow[date]["Depreciation"] for date in quarter_dates(2025)
    ]
    cashflow_monotonic = all(
        depreciation_quarters[index] < depreciation_quarters[index + 1]
        for index in range(3)
    )
    q4_q1_ratio = depreciation_quarters[-1] / depreciation_quarters[0]
    cashflow_mode = (
        "cumulative" if cashflow_monotonic and q4_q1_ratio > 2.5 else "single"
    )
    if cashflow_mode != "cumulative":
        raise RuntimeError("Cash-flow-statement granularity proof failed")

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
        "CashFlowsFromOperatingActivities",
        "InterestExpense",
    ]
    historical = {
        "income_mm": {},
        "cashflow_mm": {},
        "operating_nwc_mm": {},
    }
    for metric in income_metrics:
        historical["income_mm"][metric] = {
            str(year): round(annual_single(income, year, metric) / MM, 3)
            for year in years
        }
    for metric in cashflow_metrics:
        historical["cashflow_mm"][metric] = {
            str(year): round(annual_cumulative(cashflow, year, metric) / MM, 3)
            for year in years
        }
    historical["cashflow_mm"]["D&A"] = {
        str(year): round(
            (
                annual_cumulative(cashflow, year, "Depreciation")
                + annual_cumulative(cashflow, year, "AmortizationExpense")
            )
            / MM,
            3,
        )
        for year in years
    }
    historical["cashflow_mm"]["Capex"] = {
        str(year): round(
            abs(annual_cumulative(cashflow, year, "PropertyAndPlantAndEquipment"))
            / MM,
            3,
        )
        for year in years
    }
    historical["operating_nwc_mm"] = {
        str(year): round(operating_nwc(balance[f"{year}-12-31"]) / MM, 3)
        for year in years
    }

    balance_date = "2026-03-31"
    balance_row = balance[balance_date]
    debt_metrics = ["ShorttermBorrowings", "LongtermBorrowings", "BondsPayable"]
    cash = balance_row["CashAndCashEquivalents"]
    total_debt = sum(balance_row.get(metric, 0.0) for metric in debt_metrics)
    net_cash = cash - total_debt
    balance_mm = {
        "date": balance_date,
        "date_label": weekday_label(balance_date),
        "cash": round(cash / MM, 3),
        "total_debt": round(total_debt / MM, 3),
        "net_cash": round(net_cash / MM, 3),
        "nci_book": round(balance_row["NoncontrollingInterests"] / MM, 3),
        "parent_equity": round(
            balance_row["EquityAttributableToOwnersOfParent"] / MM, 3
        ),
        "ppe": round(balance_row["PropertyPlantAndEquipment"] / MM, 3),
        "treasury_shares": int(
            balance_row.get("NumberOfSharesInEntityHeldByEntityAndByItsSubsidiaries", 0)
        ),
    }

    beta, beta_correlation, beta_weeks, beta_first, beta_last = beta_vs_taiex(
        prices, taiex, lock["asOf"]
    )
    debt_2025 = sum(balance["2025-12-31"].get(metric, 0.0) for metric in debt_metrics)
    average_debt = (debt_2025 + total_debt) / 2
    ttm_interest = ttm_cumulative(cashflow, "InterestExpense")
    pretax_cost_of_debt = ttm_interest / average_debt

    issued_shares = int(locked["shares_outstanding"]["value"])
    treasury_shares = balance_mm["treasury_shares"]
    outstanding_shares = issued_shares - treasury_shares
    latest_raw_price = max(prices, key=lambda row: row["date"])
    fy2025_revenue = annual_single(income, 2025, "Revenue")
    fy2025_operating_income = annual_single(income, 2025, "OperatingIncome")
    q1_2026_revenue = income[balance_date]["Revenue"]
    q1_2026_operating_income = income[balance_date]["OperatingIncome"]
    h1_2026_revenue = month_sum(monthly, 2026, 1, 6)
    ttm_2026_revenue = sum(
        row["revenue"]
        for row in monthly
        if (row["revenue_year"], row["revenue_month"]) >= (2025, 7)
    )

    # Hard reconciliations against all financial/market data-lock values.
    assert_near("price_close", latest_raw_price["close"], locked["price_close"]["value"], 1e-8)
    assert_near("fy2025_revenue", fy2025_revenue, locked["fy2025_revenue"]["value"], MM)
    assert_near(
        "fy2025_operating_income",
        fy2025_operating_income,
        locked["fy2025_operating_income"]["value"],
        MM,
    )
    assert_near(
        "q1_2026_operating_income",
        q1_2026_operating_income,
        locked["q1_2026_operating_income"]["value"],
        MM,
    )
    assert_near("ttm_revenue", ttm_2026_revenue, locked["ttm_revenue"]["value"], MM)
    assert_near("net_cash_2026q1", net_cash, locked["net_cash_2026q1"]["value"], 2 * MM)
    assert_near(
        "equity_parent_2026q1",
        balance_row["EquityAttributableToOwnersOfParent"],
        locked["equity_parent_2026q1"]["value"],
        2 * MM,
    )

    disposal_consideration_mm = 6_325.0 + 14_850.0 + 880.0
    disposal_expected_gain_mm = 5_800.0 + 13_300.0 + 659.0
    disposal_implied_book_mm = disposal_consideration_mm - disposal_expected_gain_mm
    disposal_tax_rate = 0.20
    disposal_after_tax_cash_mm = (
        disposal_consideration_mm - disposal_expected_gain_mm * disposal_tax_rate
    )
    disposal_after_tax_gain_mm = disposal_expected_gain_mm * (1 - disposal_tax_rate)

    scenario_note = "未經公司驗證之情境假設"
    scenarios = {
        "Bear": {
            "h2_run_rate_multiplier": 0.94,
            "revenue_growth": [0.0, -0.04, -0.03, -0.02, 0.0],
            "ebit_margin": [-0.01, -0.015, -0.02, -0.02, -0.02],
            "capex_mm": [11_000.0, 9_000.0, 8_000.0, 7_500.0, 7_500.0],
            "incremental_nwc_ratio": 0.01,
            "tax_rate": 0.20,
            "terminal_growth": 0.00,
            "disposal_completion_haircut": 0.50,
            "note": f"{scenario_note}：需求回落、營業利益率回到 -2%；低 capex 代表收縮/延後投資，不自動等同較低估值。",
        },
        "Base": {
            "h2_run_rate_multiplier": 1.02,
            "revenue_growth": [0.0, 0.025, 0.03, 0.025, 0.02],
            "ebit_margin": [0.01, 0.015, 0.02, 0.023, 0.025],
            "capex_mm": [13_000.0, 12_500.0, 11_500.0, 10_500.0, 10_000.0],
            "incremental_nwc_ratio": 0.02,
            "tax_rate": 0.20,
            "terminal_growth": 0.01,
            "disposal_completion_haircut": 0.90,
            "note": f"{scenario_note}：2026H2 採近 12 月 run-rate 微調，2027 起只給 2%-3% 成長，2030 營業利益率 2.5%。",
        },
        "Bull": {
            "h2_run_rate_multiplier": 1.08,
            "revenue_growth": [0.0, 0.08, 0.07, 0.06, 0.05],
            "ebit_margin": [0.02, 0.03, 0.04, 0.05, 0.055],
            "capex_mm": [16_000.0, 18_000.0, 19_000.0, 18_000.0, 17_000.0],
            "incremental_nwc_ratio": 0.03,
            "tax_rate": 0.20,
            "terminal_growth": 0.02,
            "disposal_completion_haircut": 1.00,
            "note": f"{scenario_note}：FOPLP/CarUX mix 改善但不拆 SOTP；2030 營業利益率 5.5%，高 capex 代表擴張路徑。",
        },
    }

    result = {
        "as_of": lock["asOf"],
        "as_of_label": weekday_label(lock["asOf"]),
        "data_lock_path": str(LOCK_PATH.relative_to(REPO)),
        "data_lock": lock,
        "data_lock_date_labels": {
            entry["key"]: weekday_label(entry["asOf"]) for entry in lock["entries"]
        },
        "source_references": {
            claim_id: {
                "metric": row["metric"],
                "as_of": row["as_of"],
                "as_of_label": weekday_label(row["as_of"]),
                "status": row["status"],
                "stage": row.get("stage"),
                "origin_id": row["origin_id"],
            }
            for claim_id, row in source_refs.items()
        },
        "granularity": {
            "income": {
                "status": "PASS",
                "mode": income_mode,
                "proof_period": "2025Q2",
                "q2_financial_statement_mm": round(q2_fs / MM, 3),
                "apr_jun_monthly_mm": round(q2_months / MM, 3),
                "jan_jun_monthly_mm": round(h1_2025_months / MM, 3),
                "single_error_pct": round(single_error, 8),
                "cumulative_error_pct": round(cumulative_error, 8),
            },
            "cashflow": {
                "status": "PASS",
                "mode": cashflow_mode,
                "proof_period": "FY2025",
                "depreciation_quarters_mm": [
                    round(value / MM, 3) for value in depreciation_quarters
                ],
                "monotonic": cashflow_monotonic,
                "q4_to_q1_ratio": round(q4_q1_ratio, 4),
            },
        },
        "historical": historical,
        "balance_mm": balance_mm,
        "market": {
            "locked_price": locked["price_close"]["value"],
            "locked_price_date": locked["price_close"]["asOf"],
            "locked_price_date_label": weekday_label(locked["price_close"]["asOf"]),
            "raw_latest_price": latest_raw_price["close"],
            "raw_latest_price_date": latest_raw_price["date"],
            "raw_latest_price_date_label": weekday_label(latest_raw_price["date"]),
            "issued_shares": issued_shares,
            "treasury_shares": treasury_shares,
            "outstanding_shares": outstanding_shares,
            "per": locked["per_twse"]["value"],
            "pbr": locked["pbr_twse"]["value"],
            "beta": round(beta, 6),
            "beta_correlation": round(beta_correlation, 6),
            "beta_weeks": beta_weeks,
            "beta_first_date": beta_first,
            "beta_first_date_label": weekday_label(beta_first),
            "beta_last_date": beta_last,
            "beta_last_date_label": weekday_label(beta_last),
            "beta_methodology": "3-year aligned weekly close-to-close log returns versus TAIEX; price return only, not adjusted for dividends or cash capital reductions.",
            "pretax_cost_of_debt": round(pretax_cost_of_debt, 6),
        },
        "actual_2026": {
            "q1_revenue_mm": round(q1_2026_revenue / MM, 3),
            "q1_operating_income_mm": round(q1_2026_operating_income / MM, 3),
            "q1_operating_margin": round(q1_2026_operating_income / q1_2026_revenue, 8),
            "h1_revenue_mm": round(h1_2026_revenue / MM, 3),
            "ttm_revenue_mm": round(ttm_2026_revenue / MM, 3),
            "h2_ttm_run_rate_mm": round(ttm_2026_revenue / MM / 2, 3),
        },
        "disposal_bridge_mm": {
            "source_claims": ["C012", "C013", "C014", "C042", "C043"],
            "gross_consideration": disposal_consideration_mm,
            "expected_pretax_gain": disposal_expected_gain_mm,
            "implied_carrying_value_reserve": disposal_implied_book_mm,
            "assumed_tax_rate": disposal_tax_rate,
            "estimated_after_tax_gross_cash": disposal_after_tax_cash_mm,
            "estimated_after_tax_equity_uplift": disposal_after_tax_gain_mm,
            "relocation_compensation_excluded": 982.0,
            "policy": "Bridge shows estimated after-tax gross cash and subtracts the inferred carrying-value/double-count reserve. Completion haircut applies to both. This is not recognized cash or EPS.",
        },
        "model_assumptions": {
            "rf": 0.0155,
            "erp": 0.055,
            "existing_da_runoff": 0.08,
            "new_capex_asset_life_years": 8.0,
            "capex_guidance_source": "C022",
            "capex_guidance_status": source_refs["C022"]["status"],
            "scenario_note_required_text": scenario_note,
            "scenarios": scenarios,
        },
    }

    with (ROOT / "analysis.json").open("w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    print(f"income granularity: PASS (single; error={single_error:.6%})")
    print(f"cash-flow granularity: PASS (cumulative; Q4/Q1={q4_q1_ratio:.3f})")
    print(
        f"market lock: {weekday_label(lock['asOf'])} close={result['market']['locked_price']}"
    )
    print(
        f"beta={beta:.4f} ({beta_weeks} weekly returns; "
        f"{weekday_label(beta_first)} to {weekday_label(beta_last)})"
    )
    print(
        "shares: "
        f"issued={issued_shares:,}, treasury={treasury_shares:,}, "
        f"outstanding={outstanding_shares:,}"
    )
    print(f"WROTE {ROOT / 'analysis.json'}")


if __name__ == "__main__":
    main()
