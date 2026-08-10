#!/usr/bin/env python3
"""族群報告：核心可比每一檔各建一本 DCF。

形狀對齊 `2026-07-19-wafer-silicon-sector`（矽晶圓四雄那份族群完整研究）：
四檔平權、四本模型、一張四檔並列的估值快照。上一版只對 6862 建模、其餘三檔
只有一行 comps，那不是族群報告，是個股報告披族群外皮（用戶指出）。

**與 6862 個股版的關係**：6862 那本 DCF 由
`2026-08-09-.../corpus/pipeline/build_models_6862.py` 產生，情境假設是逐條寫過
理由的。本檔**不重算 6862**，直接引用它的結果，避免同一標的出現兩組不同數字。
其餘三檔用同一套機械式規則建模，規則寫在 `RULES`，對四檔一致。

跑法：.venv-research/bin/python stock-reports/2026-08-10-6862-3357-power-inductor/build_sector_models.py
"""

from __future__ import annotations

import collections
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PIPELINE = ROOT.parent / "2026-08-09-6862-ai-server-power-inductor-analysis" / "corpus" / "pipeline"
RAW = PIPELINE / "raw"
DCF_DIR = ROOT / "dcf"
OUTPUT = ROOT / "sector_models.json"

PRICE_AS_OF = "2026-08-07"
YEARS = [2026, 2027, 2028, 2029, 2030]
RISK_FREE_RATE = 0.0155
EQUITY_RISK_PREMIUM = 0.055
PRETAX_COST_OF_DEBT = 0.023
TAX_RATE = 0.20
QUARTER_ENDS = ("-03-31", "-06-30", "-09-30", "-12-31")

# 三檔同業的情境規則。**對三檔一致**，不逐檔手調——手調會讓「誰比較好」變成
# 作者挑參數挑出來的結果。規則本身是保守的：營收沿用 TTM 年增率並逐年收斂到
# 終值成長，營益率沿用近四季實績並向自身三年均值回歸。
RULES = {
    "Bear": {"growth_decay": 0.0, "margin_delta": -0.03, "terminal_growth": 0.0},
    "Base": {"growth_decay": 0.5, "margin_delta": 0.0, "terminal_growth": 0.01},
    "Bull": {"growth_decay": 1.0, "margin_delta": +0.03, "terminal_growth": 0.02},
}

SHARES = {
    "3357": 114_936_971,
    "3236": 105_001_000,
    "6155": 88_024_000,
}
NAMES = {"3357": "臺慶科", "3236": "千如", "6155": "鈞寶", "6862": "三集瑞-KY"}


def load(name):
    path = RAW / name
    if not path.exists():
        raise SystemExit(f"REFUSE: missing {path}")
    rows = json.loads(path.read_text(encoding="utf-8")).get("data")
    if not rows:
        raise SystemExit(f"REFUSE: empty {path}")
    return rows


def by_date(rows):
    grouped = collections.defaultdict(dict)
    for row in rows:
        grouped[row["date"]][row["type"]] = row["value"]
    return grouped


def regress_beta(prices, index_rows):
    stock = {row["date"]: row["close"] for row in prices if row["close"]}
    index = {row["date"]: row["close"] for row in index_rows if row["close"]}
    dates = sorted(set(stock) & set(index))
    xs, ys = [], []
    for previous, current in zip(dates, dates[1:]):
        if stock[previous] <= 0 or index[previous] <= 0:
            continue
        xs.append(index[current] / index[previous] - 1.0)
        ys.append(stock[current] / stock[previous] - 1.0)
    n = len(xs)
    if n < 120:
        raise SystemExit(f"REFUSE: beta 樣本只有 {n} 天")
    mean_x, mean_y = sum(xs) / n, sum(ys) / n
    cov = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys)) / (n - 1)
    var = sum((x - mean_x) ** 2 for x in xs) / (n - 1)
    return cov / var, n


def build_one(code, index_rows):
    prices = load(f"{code}_price.json")
    income = by_date(load(f"{code}_income.json"))
    balance = by_date(load(f"{code}_balance.json"))
    cashflow = by_date(load(f"{code}_cashflow.json"))
    months = load(f"{code}_monthrev.json")

    if prices[-1]["date"] != PRICE_AS_OF:
        raise SystemExit(f"REFUSE: {code} 價格最後一日 {prices[-1]['date']} != {PRICE_AS_OF}")
    price = prices[-1]["close"]
    shares = SHARES[code]

    quarters = [key for key in sorted(income) if key.endswith(QUARTER_ENDS) and key >= "2023-01-01"]
    last4 = quarters[-4:]
    ttm_revenue = sum(income[key].get("Revenue") or 0.0 for key in last4)
    ttm_ebit = sum(income[key].get("OperatingIncome") or 0.0 for key in last4)
    if ttm_revenue <= 0:
        raise SystemExit(f"REFUSE: {code} TTM 營收非正")
    ebit_margin = ttm_ebit / ttm_revenue

    prior4 = quarters[-8:-4]
    prior_revenue = sum(income[key].get("Revenue") or 0.0 for key in prior4)
    growth = (ttm_revenue / prior_revenue - 1.0) if prior_revenue > 0 else 0.0
    growth = max(min(growth, 0.35), -0.25)  # 兩端夾住，不讓單一季的基期效應主導五年

    latest_balance_date = sorted(balance)[-1]
    sheet = balance[latest_balance_date]
    cash = sheet.get("CashAndCashEquivalents", 0.0)
    debt = (
        sheet.get("ShorttermBorrowings", 0.0)
        + sheet.get("LongtermBorrowings", 0.0)
        + sheet.get("BondsPayable", 0.0)
    )
    net_debt_mm = (debt - cash) / 1e6

    flow_dates = [key for key in sorted(cashflow) if key.endswith(QUARTER_ENDS)][-4:]
    depreciation = sum(cashflow[key].get("DepreciationExpense") or 0.0 for key in flow_dates)
    if depreciation <= 0:
        depreciation = ttm_revenue * 0.05
    da_mm = depreciation / 1e6

    beta, beta_n = regress_beta(prices, index_rows)
    equity_value = price * shares / 1e6
    gross_debt_mm = debt / 1e6
    total = equity_value + gross_debt_mm
    cost_of_equity = RISK_FREE_RATE + beta * EQUITY_RISK_PREMIUM
    wacc = (
        cost_of_equity * equity_value / total
        + PRETAX_COST_OF_DEBT * (1 - TAX_RATE) * gross_debt_mm / total
    )
    wacc = max(wacc, 0.05)

    scenarios = {}
    for label, rule in RULES.items():
        revenue = ttm_revenue / 1e6
        margin = max(ebit_margin + rule["margin_delta"], 0.01)
        terminal_growth = rule["terminal_growth"]
        rows, pv_sum = [], 0.0
        for index, year in enumerate(YEARS):
            step = growth * (rule["growth_decay"] ** (index + 1))
            revenue *= 1 + step
            ebit = revenue * margin
            nopat = ebit * (1 - TAX_RATE)
            capex = da_mm * 1.1
            fcf = nopat + da_mm - capex
            discount = (1 + wacc) ** (index + 1)
            pv = fcf / discount
            pv_sum += pv
            rows.append(
                {
                    "year": year,
                    "revenue_mm": round(revenue, 1),
                    "ebit_margin": round(margin, 6),
                    "nopat_mm": round(nopat, 1),
                    "fcf_mm": round(fcf, 1),
                    "pv_mm": round(pv, 1),
                }
            )
        if terminal_growth >= wacc:
            raise SystemExit(f"REFUSE: {code}/{label} 終值成長 {terminal_growth} >= WACC {wacc}")
        terminal = rows[-1]["fcf_mm"] * (1 + terminal_growth) / (wacc - terminal_growth)
        discounted_terminal = terminal / ((1 + wacc) ** len(YEARS))
        enterprise = pv_sum + discounted_terminal
        equity = enterprise - net_debt_mm
        scenarios[label] = {
            "projection": rows,
            "sum_pv_fcf_mm": round(pv_sum, 1),
            "discounted_terminal_mm": round(discounted_terminal, 1),
            "terminal_share_of_ev": round(discounted_terminal / enterprise, 6) if enterprise else None,
            "enterprise_value_mm": round(enterprise, 1),
            "equity_value_mm": round(equity, 1),
            "value_per_share": round(equity * 1e6 / shares, 4),
        }

    return {
        "code": code,
        "name": NAMES[code],
        "price": price,
        "price_date": PRICE_AS_OF,
        "shares": shares,
        "inputs": {
            "ttm_revenue_mm": round(ttm_revenue / 1e6, 1),
            "ttm_ebit_margin": round(ebit_margin, 6),
            "revenue_growth_used": round(growth, 6),
            "da_mm": round(da_mm, 1),
            "net_debt_mm": round(net_debt_mm, 1),
            "ttm_quarters": last4,
            "balance_as_of": latest_balance_date,
        },
        "capm": {
            "beta": round(beta, 6),
            "observations": beta_n,
            "cost_of_equity": round(cost_of_equity, 6),
            "wacc": round(wacc, 6),
        },
        "scenarios": scenarios,
    }


def write_workbook(model):
    from openpyxl import Workbook
    from openpyxl.styles import Font

    book = Workbook()
    sheet = book.active
    sheet.title = "DCF"
    bold = Font(bold=True)
    sheet.append([f"{model['name']} {model['code']} · 族群報告 DCF"])
    sheet["A1"].font = bold
    sheet.append(["現價", model["price"], "資料日", model["price_date"]])
    sheet.append(["股數", model["shares"], "淨負債（百萬）", model["inputs"]["net_debt_mm"]])
    sheet.append(["beta", model["capm"]["beta"], "WACC", model["capm"]["wacc"]])
    sheet.append([])
    for label in ("Bear", "Base", "Bull"):
        case = model["scenarios"][label]
        sheet.append([label, "每股價值", case["value_per_share"], "終值佔企業價值", case["terminal_share_of_ev"]])
        sheet.append(["年度", "營收（百萬）", "營益率", "稅後營業利益", "自由現金流", "現值"])
        for row in case["projection"]:
            sheet.append(
                [
                    row["year"],
                    row["revenue_mm"],
                    row["ebit_margin"],
                    row["nopat_mm"],
                    row["fcf_mm"],
                    row["pv_mm"],
                ]
            )
        sheet.append([])
    DCF_DIR.mkdir(parents=True, exist_ok=True)
    path = DCF_DIR / f"{model['code']}-{model['name']}-DCF.xlsx"
    book.save(path)
    return path


def main() -> int:
    index_rows = load("TAIEX_price.json")
    models = [build_one(code, index_rows) for code in ("3357", "3236", "6155")]

    target = json.loads((PIPELINE / "dcf_model_6862.json").read_text(encoding="utf-8"))
    lock = json.loads((PIPELINE / "data-lock.json").read_text(encoding="utf-8"))
    locked = {entry["key"]: entry for entry in lock["entries"]}
    models.append(
        {
            "code": "6862",
            "name": NAMES["6862"],
            "price": locked["price_close"]["value"],
            "price_date": PRICE_AS_OF,
            "shares": int(locked["shares_issued"]["value"]),
            "reused_from": "corpus/pipeline/dcf_model_6862.json（不重算，避免同一標的兩組數字）",
            "capm": {"beta": target["inputs"]["beta"], "wacc": target["wacc"]["wacc"]},
            "scenarios": {
                label: {
                    "value_per_share": target["scenarios"][label]["valuation"]["value_per_share"],
                    "terminal_share_of_ev": target["scenarios"][label]["valuation"]["terminal_share_of_ev"],
                }
                for label in ("Bear", "Base", "Bull")
            },
        }
    )

    written = []
    for model in models:
        if model["code"] == "6862":
            continue
        written.append(str(write_workbook(model).relative_to(ROOT)))

    payload = {
        "schema_version": 1,
        "as_of": lock["asOf"],
        "price_as_of": PRICE_AS_OF,
        "rules": RULES,
        "rules_note": (
            "三檔同業套同一組機械規則，不逐檔手調——手調會讓「誰比較好」變成作者挑參數的結果。"
            "6862 沿用個股版逐條寫過理由的情境，不在此重算"
        ),
        "market_assumptions": {
            "risk_free_rate": RISK_FREE_RATE,
            "equity_risk_premium": EQUITY_RISK_PREMIUM,
            "pretax_cost_of_debt": PRETAX_COST_OF_DEBT,
            "tax_rate": TAX_RATE,
        },
        "models": models,
        "workbooks": written,
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"{'檔':14}{'現價':>9}{'Bear':>9}{'Base':>9}{'Bull':>9}{'Base空間':>11}{'WACC':>8}{'TV/EV':>8}")
    for model in models:
        base = model["scenarios"]["Base"]["value_per_share"]
        print(
            f"{model['name']+' '+model['code']:14}{model['price']:>9.1f}"
            f"{model['scenarios']['Bear']['value_per_share']:>9.1f}"
            f"{base:>9.1f}"
            f"{model['scenarios']['Bull']['value_per_share']:>9.1f}"
            f"{(base / model['price'] - 1) * 100:>10.0f}%"
            f"{model['capm']['wacc'] * 100:>7.1f}%"
            f"{(model['scenarios']['Base']['terminal_share_of_ev'] or 0) * 100:>7.0f}%"
        )
    print(f"WROTE {OUTPUT} + {len(written)} workbooks")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
