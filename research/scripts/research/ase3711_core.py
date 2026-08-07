#!/usr/bin/env python3
"""ase-3711 premium bridge 的**純計算核心**。零第三方相依，CI 跑得動。

## 為什麼要有這支

Codex 第五~九輪一直指的最強形狀：CI 真的重算 payload，再跟已提交的產出物
byte-compare。那是唯一能直接證明 output equivalence 的機制——其餘（收據、
input freshness）都只是代理量。

我用「CI 裝不了 openpyxl」擋了三輪。後來自己查證，那個理由是假的：

    build_premium_bridge.py:42-70   openpyxl 只用來讀 17 個儲存格
    build_premium_bridge.py:71+     之後全部是純算術

真的動手才發現第二層：`SCENARIOS` 住在 `build_models.py`，而那支 module 層也
`from openpyxl import Workbook`。所以先把它搬進 `ase3711_scenarios.py`。

## 邊界

payload 由兩個輸入完全決定：

    cells       17 個儲存格的純量（producer 用 openpyxl 讀出來釘成 cells.json）
    SCENARIOS   三情境假設（純資料模組）

producer 的其餘部分（provenance 斷言、workbook/code 參數 parity）是 **guard**，
不餵 payload——所以 CI 重算不需要它們。那些 guard 在 producer 執行時跑，
而 producer 的原始碼由 #920 的收據綁住。
"""

from __future__ import annotations

from copy import deepcopy

# ⚠️ **這支不 import SCENARIOS**。第一版 import 進來當 module global 用，
# 而 Codex 第十輪實播：同樣的顯式參數，只在記憶體改
# `SCENARIOS['Base']['h2_mult']` 1.00 → 1.01，`base.per_share` 就從
# 250.249634 變成 252.929553——而我的 AST fixture 把 `SCENARIOS` 主動列進
# 白名單，然後把空集合命名為「真純函式」。
#
# 「沒有 `globals()`」不是重點，**mutable module state 已經是實際洩漏管道**。
# 所以 scenarios 改成顯式參數，這支檔案不持有任何可變狀態。

def value_case(cells: dict, scenarios: dict, overrides: dict | None = None) -> dict:
    """Hold every non-overridden Base input fixed and rebuild the DCF in Python.

    `cells` 是 17 個儲存格的純量 dict——**這支不碰 workbook**，所以 CI 跑得動。
    """
    case = deepcopy(scenarios["Base"])
    for key, value in (overrides or {}).items():
        case[key] = value

    price = cells["price"]
    issued = cells["issued"]
    treasury = cells["treasury"]
    shares = issued - treasury
    debt = cells["debt"]
    cash = cells["cash"]
    net_debt = debt - cash
    fx = cells["fx"]
    nci = cells["nci"]
    runoff = cells["runoff"]
    life = cells["life"]
    h1_actual = cells["h1_actual"]
    q2_actual = cells["q2_actual"]
    base_da = cells["base_da"]
    base_revenue = cells["base_revenue"]

    market_cap = price * shares
    rf = cells["rf"]
    beta = cells["beta"]
    erp = cells["erp"]
    pretax_kd = cells["pretax_kd"]
    cost_equity = rf + beta * erp
    equity_weight = market_cap / (market_cap + debt)
    debt_weight = debt / (market_cap + debt)
    wacc = equity_weight * cost_equity + debt_weight * pretax_kd * (1 - case["tax"])

    leap_twd = [value * fx * 1000 for value in case["leap"]]
    revenue = [h1_actual + 2 * q2_actual * case["h2_mult"]]
    traditional = [revenue[0] - leap_twd[0]]
    for index in range(1, 5):
        traditional.append(traditional[index - 1] * (1 + case["trad_g"][index]))
        revenue.append(traditional[index] + leap_twd[index])

    capex = [value * fx * 1000 for value in case["capex_usd"]]
    depreciation = []
    for year in range(5):
        existing = base_da * (1 - runoff) ** (year + 1)
        cohorts = sum(
            capex[cohort] / life * (0.5 if cohort == year else 1.0)
            for cohort in range(year + 1)
        )
        depreciation.append(existing + cohorts)

    fcf = []
    previous_revenue = base_revenue
    for year in range(5):
        ebitda = revenue[year] * case["ebitda_m"][year]
        operating_income = ebitda - depreciation[year]
        tax = max(operating_income * case["tax"], 0.0)
        nopat = operating_income - tax
        delta_nwc = (revenue[year] - previous_revenue) * case["nwc"]
        fcf.append(nopat + depreciation[year] - capex[year] - delta_nwc)
        previous_revenue = revenue[year]

    pv_fcf = sum(value / (1 + wacc) ** (year + 0.5) for year, value in enumerate(fcf))
    terminal_value_pv = (
        fcf[-1]
        * (1 + case["tg"])
        / (wacc - case["tg"])
        / (1 + wacc) ** 4.5
    )
    enterprise_value = pv_fcf + terminal_value_pv
    parent_equity = (enterprise_value - net_debt) * (1 - nci)
    return {
        "per_share": parent_equity / shares,
        "terminal_value_pct_of_ev": terminal_value_pv / enterprise_value,
        "fcf_mm": fcf,
    }


def rounded_case(result: dict) -> dict:
    return {
        "per_share": round(result["per_share"], 6),
        "terminal_value_pct_of_ev": round(result["terminal_value_pct_of_ev"], 6),
        "fcf_mm": [round(value, 3) for value in result["fcf_mm"]],
    }


def build_payload(
    cells: dict,
    scenarios: dict,
    verify_report_sha256: str,
    current_price: float,
) -> dict:
    """從 17 個儲存格 ＋ 三情境假設 ＋ 兩個 provenance 純量組出整份 payload。

    這支跟 producer 走的是**同一段程式碼**（producer import 它），所以
    「CI 重算的結果」與「producer 寫出去的東西」不會因為兩份實作漂移而不同。

    ⚠️ **Bull 不再從 `verify_report.json` 取。** 第一版把 report 的 Bull 當輸入
    傳進來，而 checker 也從**同一份被驗的 report** 取它——Codex 第十輪實播：
    只改 report 的 Bull `python_per_share` 成 9999、同步 artifact 與 hash，
    三道 gate 全綠，而真跑 producer 會拿重算的 373.192323 對它 REFUSE。
    **三個發布 gate 接受了一份 producer 自己會拒絕的 output。**

    現在 Bull 在這支裡由 `cells + scenarios` 獨立重算（跟 producer 的
    `_bull_case` 同一條路）。report 的 Bull 只能是**待驗 output**，不是 oracle。
    `assert_all_finite` 等 guard 留在 producer：那些是發布前的守衛，不餵 payload，
    CI 重算不需要它們（它們的原始碼由 publication receipt 綁住）。
    """
    base = value_case(cells, scenarios)

    leap_path = deepcopy(scenarios["Base"]["leap"])
    leap_path[1] = scenarios["Bull"]["leap"][1]
    leap_2027 = value_case(cells, scenarios, {"leap": leap_path})

    margin_path = deepcopy(scenarios["Bull"]["ebitda_m"])
    margin_proxy = value_case(cells, scenarios, {"ebitda_m": margin_path})
    combined = value_case(cells, scenarios, {"leap": leap_path, "ebitda_m": margin_path})

    leap_increment = leap_2027["per_share"] - base["per_share"]
    margin_increment = margin_proxy["per_share"] - base["per_share"]
    combined_increment = combined["per_share"] - base["per_share"]
    interaction = combined_increment - leap_increment - margin_increment

    # Bull 自己算，不吃 report 給的值（見上面的 ⚠️）。
    bull_case = value_case(cells, scenarios, deepcopy(scenarios["Bull"]))
    # 捨入到 6 位：report 那份 Bull 是已捨入的，producer 的 `_SINK` 逐值對帳
    # 會拿 output 跟這裡的變數比。不捨入的話 output 帶 17 位而 _SINK 期待 6 位，
    # producer 自己會 REFUSE（實測抓到了——那正是 _SINK 該做的事）。
    bull = {
        "python_per_share": round(bull_case["per_share"], 6),
        "terminal_value_pct_of_ev": round(bull_case["terminal_value_pct_of_ev"], 6),
    }

    output = {
        "generator": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/build_premium_bridge.py",
        "methodology": (
            "Base-relative one-at-a-time bridge. Only the named parameter path changes; "
            "all other Base inputs remain fixed. This is not a fair-value conclusion."
        ),
        "base": rounded_case(base),
        "components": {
            "leap_2026_target_3_5bn": {
                "model_mapping": "Base already assumes 2026 LEAP US$3.5bn",
                "increment_per_share": 0.0,
            },
            "leap_2027_6_5bn_vs_base_5_6bn": {
                "model_mapping": "LEAP 2027 only; 6.5 vs 5.6 US$bn",
                "case": rounded_case(leap_2027),
                "increment_per_share": round(leap_increment, 6),
            },
            "cow_within_leap": {
                "model_mapping": "Internal source of total LEAP; no separate DCF parameter",
                "increment_per_share": 0.0,
            },
            "pricing_margin_proxy": {
                "model_mapping": "EBITDA margin path only; Bull margins on otherwise Base case",
                "warning": "Proxy also captures mix/operating leverage; it is not isolated pricing revenue.",
                "case": rounded_case(margin_proxy),
                "increment_per_share": round(margin_increment, 6),
            },
            "foplp": {
                "model_mapping": "No independently disclosed revenue, margin, capex or timing bridge",
                "increment_per_share": None,
                "status": "defer-not-added",
            },
            "sotp_equity_method_and_property": {
                "model_mapping": "Operating DCF contains no completed asset/FCF mapping",
                "increment_per_share": None,
                "status": "defer-not-added",
            },
        },
        "combined_quantified_components": {
            "case": rounded_case(combined),
            "increment_vs_base_per_share": round(combined_increment, 6),
            "interaction_per_share": round(interaction, 6),
            "gap_to_current_price_per_share": round(current_price - combined["per_share"], 6),
        },
        "published_bull_reference": {
            "per_share": bull["python_per_share"],
            "terminal_value_pct_of_ev": bull["terminal_value_pct_of_ev"],
            "gap_to_current_price_per_share": round(current_price - bull["python_per_share"], 6),
            "warning": (
                "Bull changes h2 run-rate, LEAP, traditional growth, margin, capex, NWC, tax and "
                "terminal growth together; it is not the sum of Phase 5 components."
            ),
        },
        "current_price": current_price,
        # 把來源 report 的指紋一起發出去：output 說「我是根據哪一份 report 算的」，
        # 事後可對帳。沒有這個欄位的話，output 與 report 的對應關係只能靠時間戳猜。
        "verify_report_sha256": verify_report_sha256,
    }

    return output
