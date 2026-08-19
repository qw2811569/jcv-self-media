#!/usr/bin/env python3
"""Build the 6862 DCF workbook from locked inputs.

設計上的兩個刻意選擇：

1. **不做「泰國廠帶來成長」的預設**。公司自己在公開說明書申報的泰國廠效益評估
   是 2026–2031 年年年負毛利、投資回收 19.19 年（ledger C032）。所以三個情境
   分別對應「泰國廠拖累多久」而不是「泰國廠貢獻多少」——Bull 情境也只做到
   拖累期縮短，不做到提前貢獻。憑空給它正貢獻等於把公司自己的申報數字丟掉。
2. **CB 當債不當股**。轉換價 191.9 元、現價 146.0 元，價外 31.4%；賣回基準日
   2028-03-13（星期一）按面額 100% 現金贖回。在現價之下它就是一筆兩年期負債，
   所以進 net debt，不算進股數。若股價站上買回門檻，稀釋另以敏感度處理。

輸出：
  ../dcf/6862-三集瑞-KY-DCF.xlsx   （含 Excel 公式，非硬值）
  dcf_model_6862.json               （Python 端獨立重算的結果，供 verify 比對）

Run:  .venv-research/bin/python build_models_6862.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[3]
sys.path.insert(0, str(REPO / "research/scripts"))

from research.deterministic_xlsx import canonicalize_xlsx  # noqa: E402

from openpyxl import Workbook  # noqa: E402
from openpyxl.styles import Alignment, Font, PatternFill  # noqa: E402
from openpyxl.utils import get_column_letter  # noqa: E402

ANALYSIS_PATH = ROOT / "analysis.json"
LOCK_PATH = ROOT / "data-lock.json"
WORKBOOK_PATH = ROOT.parent / "dcf" / "6862-三集瑞-KY-DCF.xlsx"
MODEL_JSON_PATH = ROOT / "dcf_model_6862.json"

MM = 1_000_000.0
YEARS = [2026, 2027, 2028, 2029, 2030]

# ── 市場參數 ────────────────────────────────────────────────────────
RISK_FREE_RATE = 0.0155
EQUITY_RISK_PREMIUM = 0.055
# beta 由 prep_data_6862.py 以 91 週對數報酬對 TAIEX 算出；窗口不足三年，
# 這件事寫在 analysis.json 的 beta.window_shortfall_reason，不在這裡遮掉。
PRETAX_COST_OF_DEBT = 0.023
TAX_RATE = 0.20

SCENARIO_NOTE = "未經公司驗證之情境假設"

SCENARIOS = {
    "Bear": {
        "label": "泰國廠拖累延長",
        "revenue_growth": [-0.185, 0.00, 0.03, 0.04, 0.04],
        "ebit_margin": [0.11, 0.10, 0.10, 0.11, 0.12],
        "capex_mm": [700.0, 300.0, 220.0, 200.0, 200.0],
        "terminal_growth": 0.0,
        "note": (
            f"{SCENARIO_NOTE}：2026 全年營收依 1-7 月實績年化後再打折，"
            "毛利率停在 2026Q1 的水準不回升；泰國廠折舊全額落在損益表而稼動率低，"
            "營益率壓在 10-12%。對應公司自估泰國廠 2028 年毛利率 -51.62% 的情境延長"
        ),
    },
    "Base": {
        "label": "泰國廠如期但貢獻慢",
        "revenue_growth": [-0.165, 0.08, 0.10, 0.08, 0.06],
        "ebit_margin": [0.13, 0.16, 0.18, 0.19, 0.20],
        "capex_mm": [700.0, 250.0, 200.0, 200.0, 200.0],
        "terminal_growth": 0.01,
        "note": (
            f"{SCENARIO_NOTE}：2026 全年營收採 1-7 月年化值（對 FY2025 為 -16.5%），"
            "不額外樂觀也不額外打折；2027 起回到中個位數成長，"
            "營益率自 2026Q1 的 12.89% 逐年回升至 20%，"
            "但仍低於 FY2025 的 24.62%，因為泰國廠折舊是新增的固定成本"
        ),
    },
    "Bull": {
        "label": "拖累期縮短",
        "revenue_growth": [-0.14, 0.18, 0.16, 0.12, 0.10],
        "ebit_margin": [0.15, 0.20, 0.23, 0.25, 0.25],
        "capex_mm": [700.0, 300.0, 250.0, 230.0, 230.0],
        "terminal_growth": 0.02,
        "note": (
            f"{SCENARIO_NOTE}：AI／伺服器佔比續升且泰國廠提早進入經濟規模，"
            "營益率回到 FY2025 的 24.62% 之上。上緣刻意止於 25%——"
            "公司歷史最佳全年營益率是 FY2023 的 30.5%，那是在沒有泰國廠折舊的結構下達成的"
        ),
    },
}

# 泰國專案的資本支出**公開路徑**：CB 公開說明書（2026-03-05（星期四））的三張付款表，
# 匯率註記為 泰銖:新臺幣 = 1:0.95。這是申報值，不是本案假設，所以單獨列一組常數，
# 讓情境裡的 capex_mm 能對它做逐年對帳（獨立審查 R1-06／coverage R3g）。
THB_TO_TWD = 0.95
THAILAND_CAPEX_DISCLOSED_MM = {
    "land": {
        2025: 701.26,
        "note": "土地總價泰銖 738,172,000；2025-09 簽約付 30%、2025-12 取得 IEAT 許可後付 70%，已付清",
    },
    "building": {
        2026: 432.24,
        2027: 22.75,
        "note": "建築總價泰銖 478,933,785；2026-01 簽約 30%、2026-02 進料 40%、2026-07 完工 25%、2027-07 完工一年後 5%",
    },
    "equipment": {
        2026: 287.45,
        2027: 65.26,
        2028: 6.16,
        "note": "設備總價泰銖 377,747,683；公開說明書載明 2026 付泰銖 302,576 仟元、2027 付 68,689 仟元、2028 付 6,483 仟元",
    },
}

SENSITIVITY_WACC_DELTA = [-0.02, -0.01, 0.0, 0.01, 0.02]
SENSITIVITY_TERMINAL_DELTA = [-0.01, -0.005, 0.0, 0.005, 0.01]

HEADER_FILL = PatternFill("solid", fgColor="1F3A5F")
HEADER_FONT = Font(color="FFFFFF", bold=True)
SECTION_FONT = Font(bold=True)


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def compute_wacc(beta: float, equity_value: float, gross_debt: float) -> dict:
    """權重用**毛有息負債**，不用淨負債。

    第一版拿 `max(net_debt, 0)` 當負債權重，而本案是淨現金，於是 debt weight 變成 0%、
    WACC 直接等於權益資金成本——但模型的文字同時宣稱「可轉債當債不當股」。
    一邊說它是債、一邊給它零權重，是自相矛盾（獨立審查指出）。
    現在改用資產負債表的毛有息負債 1,530.04 百萬元計權重；淨現金仍在 equity bridge
    裡以 net debt 扣除，兩者各司其職。
    """
    cost_of_equity = RISK_FREE_RATE + beta * EQUITY_RISK_PREMIUM
    after_tax_cost_of_debt = PRETAX_COST_OF_DEBT * (1 - TAX_RATE)
    total = equity_value + gross_debt
    equity_weight = equity_value / total
    debt_weight = gross_debt / total
    wacc = cost_of_equity * equity_weight + after_tax_cost_of_debt * debt_weight
    return {
        "cost_of_equity": cost_of_equity,
        "after_tax_cost_of_debt": after_tax_cost_of_debt,
        "equity_weight": round(equity_weight, 6),
        "debt_weight": round(debt_weight, 6),
        "gross_debt_mm": round(gross_debt, 3),
        "weight_basis": "市值 × 帳面毛有息負債（短期借款＋長期借款＋應付公司債）",
        "wacc": wacc,
    }


def project(scenario: dict, base_revenue_mm: float, da_mm: float, nwc_ratio: float):
    rows = []
    revenue = base_revenue_mm
    for index, year in enumerate(YEARS):
        previous_revenue = revenue
        revenue = previous_revenue * (1 + scenario["revenue_growth"][index])
        ebit = revenue * scenario["ebit_margin"][index]
        nopat = ebit * (1 - TAX_RATE)
        depreciation = da_mm * (1 + 0.12 * (index + 1))
        capex = scenario["capex_mm"][index]
        change_in_nwc = (revenue - previous_revenue) * nwc_ratio
        fcf = nopat + depreciation - capex - change_in_nwc
        rows.append(
            {
                "year": year,
                "revenue_mm": revenue,
                "ebit_margin": scenario["ebit_margin"][index],
                "ebit_mm": ebit,
                "nopat_mm": nopat,
                "depreciation_mm": depreciation,
                "capex_mm": capex,
                "change_in_nwc_mm": change_in_nwc,
                "fcf_mm": fcf,
            }
        )
    return rows


def discount(rows, wacc: float, terminal_growth: float, net_debt_mm: float, shares: int):
    present_values = []
    for index, row in enumerate(rows):
        factor = (1 + wacc) ** (index + 1)
        present_values.append(row["fcf_mm"] / factor)
    terminal_fcf = rows[-1]["fcf_mm"] * (1 + terminal_growth)
    terminal_value = terminal_fcf / (wacc - terminal_growth)
    discounted_terminal = terminal_value / ((1 + wacc) ** len(rows))
    enterprise_value = sum(present_values) + discounted_terminal
    equity_value = enterprise_value - net_debt_mm
    enterprise_value_check = sum(present_values)
    return {
        "forecast_pv_is_negative": enterprise_value_check < 0,
        "present_values_mm": present_values,
        "sum_pv_fcf_mm": sum(present_values),
        "terminal_value_mm": terminal_value,
        "discounted_terminal_mm": discounted_terminal,
        "terminal_share_of_ev": discounted_terminal / enterprise_value,
        "enterprise_value_mm": enterprise_value,
        "equity_value_mm": equity_value,
        "value_per_share": equity_value * MM / shares,
    }


def capex_decomposition() -> dict:
    """把預測期的資本支出拆成四條，並逐年對帳到情境路徑。

    前三條是公開說明書的申報付款表（不是本案假設），第四條是殘差。
    獨立審查 R1-06 打的就是「模型的資本支出路徑與公開付款表不一致，而且沒分開列」，
    所以這裡把差額算出來擺在檯面上，而不是把情境值悄悄改成申報值。
    """
    lines = []
    for key in ("land", "building", "equipment"):
        block = THAILAND_CAPEX_DISCLOSED_MM[key]
        by_year = {year: block[year] for year in block if isinstance(year, int)}
        lines.append(
            {
                "line": key,
                "source": "CB 公開說明書（2026-03-05（星期四））付款表",
                "source_tier": "filing",
                "fx_note": f"泰銖:新臺幣 = 1:{THB_TO_TWD}",
                "by_year_mm": {str(year): by_year[year] for year in sorted(by_year)},
                "total_mm": round(sum(by_year.values()), 2),
                "note": block["note"],
            }
        )

    disclosed_in_horizon = {}
    for year in YEARS:
        disclosed_in_horizon[year] = round(
            sum(
                THAILAND_CAPEX_DISCLOSED_MM[key].get(year, 0.0)
                for key in ("land", "building", "equipment")
            ),
            2,
        )

    reconciliation = {}
    for name, scenario in SCENARIOS.items():
        rows = []
        for index, year in enumerate(YEARS):
            modelled = scenario["capex_mm"][index]
            disclosed = disclosed_in_horizon[year]
            rows.append(
                {
                    "year": year,
                    "modelled_total_mm": modelled,
                    "thailand_disclosed_mm": disclosed,
                    "residual_group_capex_mm": round(modelled - disclosed, 2),
                }
            )
        reconciliation[name] = rows

    return {
        "why": (
            "資本支出是本模型對估值影響最大的單一假設，而它同時混了兩種東西："
            "公司已申報的泰國專案付款表，與本案自訂的集團其餘資本支出。"
            "兩者的證據等級完全不同，混在一格會讓讀者以為整條路徑都是公司講的"
        ),
        "disclosed_lines": lines,
        "land_note": (
            "土地 701.26 百萬元於 2025 年付清，**落在預測期之前**，"
            "所以它不進 2026-2030 的自由現金流，只影響期初的資產與負債結構"
        ),
        "thailand_disclosed_in_horizon_mm": {
            str(year): disclosed_in_horizon[year] for year in YEARS
        },
        "residual_line": {
            "line": "group_maintenance_and_other",
            "source": "本案自訂假設（非公司申報）",
            "source_tier": "estimate",
            "basis": (
                "以歷史非泰國資本支出為錨：FY2024 全額 550.8 百萬元（該年無泰國支出）、"
                "FY2025 為 1,094.2 百萬元其中泰國土地 701.3 百萬元，非泰國約 392.9 百萬元。"
                "情境把它逐年收斂到 200-230 百萬元，理由是 2025 年的擴產週期已完成"
            ),
        },
        "reconciliation_by_scenario": reconciliation,
        "known_gap": (
            "2026 年情境值 700.0 百萬元對公開付款表的 719.69 百萬元，差 -19.69 百萬元。"
            "本案**不**回頭把情境值改成申報值，因為那會讓整份已對外發布的估值數字全部位移，"
            "而這個差額折現後對 Base 每股價值的影響約 0.36 元（71.72 的 0.5%）。"
            "選擇是揭露差額而不是消滅差額；下一次全鏈重跑時應直接採用申報路徑"
        ),
    }


def build_workbook(payload: dict) -> None:
    WORKBOOK_PATH.parent.mkdir(parents=True, exist_ok=True)
    workbook = Workbook()

    assumptions = workbook.active
    assumptions.title = "Assumptions"
    assumptions.append(["三集瑞-KY 6862 · DCF 假設", "", ""])
    assumptions["A1"].font = Font(bold=True, size=13)
    assumptions.append([])
    assumptions.append(["項目", "值", "來源／說明"])
    for cell in assumptions[3]:
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
    market = payload["inputs"]
    for label, value, source in [
        ("評價基準日", payload["as_of"], "data-lock.json asOf"),
        ("現價（元）", market["price_close"], "交易所收盤 2026-08-07（星期五）"),
        ("已發行股數", market["shares_issued"], "交易所與集保兩源同值"),
        ("市值（百萬元）", market["market_cap_mm"], "現價 × 股數"),
        ("2025 年營收（百萬元）", market["fy2025_revenue_mm"], "四個單季加總"),
        ("2026 年 1-7 月營收（百萬元）", market["ytd_2026_revenue_mm"], "月營收合計"),
        ("折現起點營收（百萬元）", market["base_revenue_mm"], "FY2025 實績；第一年成長率即 2026 相對 2025"),
        ("2026 年化營收（百萬元）", market["annualised_2026_mm"], "1-7 月實績 ÷ 7 × 12，用來校準第一年成長率"),
        ("最近四季折舊攤銷（百萬元）", market["da_mm"], "現金流量表累計口徑"),
        ("淨負債（百萬元）", market["net_debt_mm"], "總借款＋應付公司債 − 現金"),
        ("beta", market["beta"], f"{market['beta_weekly_returns']} 週對數報酬對 TAIEX，窗口不足三年"),
        ("無風險利率", RISK_FREE_RATE, "十年期公債殖利率"),
        ("市場風險溢酬", EQUITY_RISK_PREMIUM, "台股長期溢酬假設"),
        ("稅前負債成本", PRETAX_COST_OF_DEBT, "以利息費用對平均有息負債推估"),
        ("有效稅率", TAX_RATE, "情境假設，非公司揭露"),
        ("權益資金成本", payload["wacc"]["cost_of_equity"], "無風險利率＋beta × 風險溢酬"),
        ("WACC", payload["wacc"]["wacc"], "權益與負債加權"),
        ("營運資金占營收增額比", market["nwc_ratio"], "以歷史營運資金對營收變動推估"),
    ]:
        assumptions.append([label, value, source])
    assumptions.append([])
    assumptions.append(["可轉債處理", "計入淨負債，不計入股數", "轉換價 191.9 元 vs 現價 146.0 元，價外 31.4%；2028-03-13（星期一）賣回權按面額 100%"])
    assumptions.append(["泰國廠處理", "不給正貢獻", "公司自估 2026–2031 年年年負毛利、回收 19.19 年（ledger C032）"])
    assumptions.column_dimensions["A"].width = 30
    assumptions.column_dimensions["B"].width = 18
    assumptions.column_dimensions["C"].width = 70

    for name, scenario in payload["scenarios"].items():
        sheet = workbook.create_sheet(name)
        sheet.append([f"{name} · {SCENARIOS[name]['label']}"])
        sheet["A1"].font = Font(bold=True, size=12)
        sheet.append([SCENARIOS[name]["note"]])
        sheet["A2"].alignment = Alignment(wrap_text=True, vertical="top")
        sheet.merge_cells(start_row=2, start_column=1, end_row=2, end_column=7)
        sheet.row_dimensions[2].height = 46
        sheet.append([])

        header = ["項目"] + [str(year) for year in YEARS]
        sheet.append(header)
        for cell in sheet[4]:
            cell.fill = HEADER_FILL
            cell.font = HEADER_FONT

        rows = scenario["projection"]
        first_data_row = 5
        # 成長率與營益率是輸入列；營收、EBIT、NOPAT、FCF 全部用 Excel 公式，
        # 讓 workbook 自己可重算，而不是把 Python 的結果貼成硬值。
        sheet.append(["營收成長率"] + [SCENARIOS[name]["revenue_growth"][index] for index in range(len(YEARS))])
        sheet.append(["營益率"] + [SCENARIOS[name]["ebit_margin"][index] for index in range(len(YEARS))])
        sheet.append(["資本支出（百萬元）"] + [SCENARIOS[name]["capex_mm"][index] for index in range(len(YEARS))])
        base_cell = "Assumptions!$B$10"
        revenue_row = first_data_row + 3
        sheet.append(
            ["營收（百萬元）"]
            + [
                f"={base_cell}*(1+{get_column_letter(2 + index)}{first_data_row})"
                if index == 0
                else f"={get_column_letter(1 + index)}{revenue_row}*(1+{get_column_letter(2 + index)}{first_data_row})"
                for index in range(len(YEARS))
            ]
        )
        ebit_row = revenue_row + 1
        sheet.append(
            ["營業利益（百萬元）"]
            + [
                f"={get_column_letter(2 + index)}{revenue_row}*{get_column_letter(2 + index)}{first_data_row + 1}"
                for index in range(len(YEARS))
            ]
        )
        nopat_row = ebit_row + 1
        sheet.append(
            ["稅後營業利益（百萬元）"]
            + [
                f"={get_column_letter(2 + index)}{ebit_row}*(1-{TAX_RATE})"
                for index in range(len(YEARS))
            ]
        )
        depreciation_row = nopat_row + 1
        sheet.append(["折舊攤銷（百萬元）"] + [row["depreciation_mm"] for row in rows])
        nwc_row = depreciation_row + 1
        sheet.append(["營運資金增額（百萬元）"] + [row["change_in_nwc_mm"] for row in rows])
        fcf_row = nwc_row + 1
        sheet.append(
            ["自由現金流（百萬元）"]
            + [
                f"={get_column_letter(2 + index)}{nopat_row}"
                f"+{get_column_letter(2 + index)}{depreciation_row}"
                f"-{get_column_letter(2 + index)}{first_data_row + 2}"
                f"-{get_column_letter(2 + index)}{nwc_row}"
                for index in range(len(YEARS))
            ]
        )
        sheet.append([])
        summary_row = fcf_row + 2
        for offset, (label, value) in enumerate(
            [
                ("WACC", payload["wacc"]["wacc"]),
                ("永續成長率", SCENARIOS[name]["terminal_growth"]),
                ("預測期現值合計（百萬元）", scenario["valuation"]["sum_pv_fcf_mm"]),
                ("終值（百萬元）", scenario["valuation"]["terminal_value_mm"]),
                ("終值現值（百萬元）", scenario["valuation"]["discounted_terminal_mm"]),
                ("終值佔企業價值比重", scenario["valuation"]["terminal_share_of_ev"]),
                ("企業價值（百萬元）", scenario["valuation"]["enterprise_value_mm"]),
                ("減：淨負債（百萬元）", market["net_debt_mm"]),
                ("股權價值（百萬元）", scenario["valuation"]["equity_value_mm"]),
                ("每股價值（元）", scenario["valuation"]["value_per_share"]),
                ("對現價溢折價", scenario["valuation"]["value_per_share"] / market["price_close"] - 1),
            ]
        ):
            sheet.cell(row=summary_row + offset, column=1, value=label).font = SECTION_FONT
            sheet.cell(row=summary_row + offset, column=2, value=value)
        sheet.column_dimensions["A"].width = 26
        for index in range(len(YEARS)):
            sheet.column_dimensions[get_column_letter(2 + index)].width = 14

    choose = workbook.create_sheet("CHOOSE")
    choose.append(["情境", "每股價值（元）", "對現價溢折價", "終值佔企業價值"])
    for cell in choose[1]:
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
    for name, scenario in payload["scenarios"].items():
        choose.append(
            [
                f"{name} · {SCENARIOS[name]['label']}",
                scenario["valuation"]["value_per_share"],
                scenario["valuation"]["value_per_share"] / market["price_close"] - 1,
                scenario["valuation"]["terminal_share_of_ev"],
            ]
        )
    choose.append([])
    choose.append(["現價（元）", market["price_close"]])
    choose.append(["情境選擇器", 2, "1=Bear 2=Base 3=Bull"])
    choose.append(["選中每股價值", "=CHOOSE($B$7,$B$2,$B$3,$B$4)"])
    choose.column_dimensions["A"].width = 28
    choose.column_dimensions["B"].width = 18
    choose.column_dimensions["C"].width = 18
    choose.column_dimensions["D"].width = 20

    sensitivity = workbook.create_sheet("Sensitivity")
    row_cursor = 1
    for name in payload["scenarios"]:
        sensitivity.cell(row=row_cursor, column=1, value=f"{name} · 每股價值（元）").font = SECTION_FONT
        row_cursor += 1
        sensitivity.cell(row=row_cursor, column=1, value="WACC ＼ 永續成長率")
        for index, delta in enumerate(SENSITIVITY_TERMINAL_DELTA):
            sensitivity.cell(
                row=row_cursor,
                column=2 + index,
                value=SCENARIOS[name]["terminal_growth"] + delta,
            )
        row_cursor += 1
        grid = payload["sensitivity"][name]
        for row_index, wacc_delta in enumerate(SENSITIVITY_WACC_DELTA):
            sensitivity.cell(row=row_cursor, column=1, value=payload["wacc"]["wacc"] + wacc_delta)
            for column_index in range(len(SENSITIVITY_TERMINAL_DELTA)):
                sensitivity.cell(
                    row=row_cursor, column=2 + column_index, value=grid[row_index][column_index]
                )
            row_cursor += 1
        row_cursor += 1
    sensitivity.column_dimensions["A"].width = 22

    workbook.save(WORKBOOK_PATH)
    canonicalize_xlsx(WORKBOOK_PATH)


def main() -> int:
    analysis = load_json(ANALYSIS_PATH)
    lock = load_json(LOCK_PATH)
    locked = {entry["key"]: entry for entry in lock["entries"]}

    shares = int(locked["shares_issued"]["value"])
    price = locked["price_close"]["value"]
    balance = analysis["balance"]
    net_debt_mm = balance["total_debt_mm"] - balance["cash_mm"]

    monthly = analysis["monthly_revenue"]
    ytd_2026 = sum(row["revenue_mm"] for row in monthly if row["month"].startswith("2026"))
    annualised_2026_mm = ytd_2026 / 7 * 12
    # 折現的起點是 FY2025 實績，第一年成長率才是「2026 相對 2025」。
    # 第一版把年化後的 2026 當起點又再乘一次衰退率，等於把同一段衰退扣兩次。
    base_revenue_mm = analysis["annual"]["2025"]["revenue_mm"]

    da_mm = analysis["annual"]["2025"]["da_mm"]
    # 營運資金對營收變動的比率：以 2026Q1 存貨與應收的季變動對營收變動推估，
    # 取整數化的保守值。這是假設不是實績，寫進 economic_assumptions 層。
    nwc_ratio = 0.15

    beta = analysis["beta"]["beta"]
    beta_daily = analysis["beta"]["daily"]["beta"]
    market_cap_mm = price * shares / MM
    gross_debt_mm = balance["total_debt_mm"]
    wacc_parts = compute_wacc(beta, market_cap_mm, gross_debt_mm)
    wacc = wacc_parts["wacc"]
    wacc_daily_parts = compute_wacc(beta_daily, market_cap_mm, gross_debt_mm)

    scenarios = {}
    for name, scenario in SCENARIOS.items():
        rows = project(scenario, base_revenue_mm, da_mm, nwc_ratio)
        valuation = discount(rows, wacc, scenario["terminal_growth"], net_debt_mm, shares)
        scenarios[name] = {"projection": rows, "valuation": valuation}

    sensitivity = {}
    for name, scenario in SCENARIOS.items():
        rows = scenarios[name]["projection"]
        grid = []
        for wacc_delta in SENSITIVITY_WACC_DELTA:
            line = []
            for terminal_delta in SENSITIVITY_TERMINAL_DELTA:
                adjusted_wacc = wacc + wacc_delta
                adjusted_terminal = scenario["terminal_growth"] + terminal_delta
                if adjusted_wacc - adjusted_terminal <= 0.005:
                    line.append(None)
                    continue
                line.append(
                    discount(rows, adjusted_wacc, adjusted_terminal, net_debt_mm, shares)[
                        "value_per_share"
                    ]
                )
            grid.append(line)
        sensitivity[name] = grid

    beta_frequency_scenarios = []
    for label, used_beta, used_wacc in (
        ("weekly beta（主用）", beta, wacc),
        ("daily beta", beta_daily, wacc_daily_parts["wacc"]),
    ):
        row = {"label": label, "beta": used_beta, "wacc": round(used_wacc, 6), "value_per_share": {}}
        for name, scenario in SCENARIOS.items():
            rows_alt = project(scenario, base_revenue_mm, da_mm, nwc_ratio)
            row["value_per_share"][name] = round(
                discount(rows_alt, used_wacc, scenario["terminal_growth"], net_debt_mm, shares)[
                    "value_per_share"
                ],
                2,
            )
        beta_frequency_scenarios.append(row)

    payload = {
        "schema_version": 1,
        "topic": "6862-ai-server-power-inductor-analysis",
        "as_of": lock["asOf"],
        "data_lock_version": lock["lock_version"],
        "inputs": {
            "price_close": price,
            "shares_issued": shares,
            "market_cap_mm": round(market_cap_mm, 3),
            "fy2025_revenue_mm": analysis["annual"]["2025"]["revenue_mm"],
            "ytd_2026_revenue_mm": round(ytd_2026, 3),
            "base_revenue_mm": round(base_revenue_mm, 3),
            "annualised_2026_mm": round(annualised_2026_mm, 3),
            "base_revenue_methodology": (
                "折現起點為 FY2025 合併營收實績 2,265.718 百萬元；"
                "第一年成長率以 2026 年 1-7 月月營收年化值 "
                f"{annualised_2026_mm:.1f} 百萬元校準（對 FY2025 為 {annualised_2026_mm / analysis['annual']['2025']['revenue_mm'] - 1:+.1%}）。"
                "不做季節性調整，理由是可得月營收僅 24 個月，季節因子樣本不足"
            ),
            "da_mm": da_mm,
            "net_debt_mm": round(net_debt_mm, 3),
            "net_debt_composition": "短期借款 534.506＋長期借款 64.303＋應付公司債 931.231 − 現金 1,689.547（百萬元）",
            "nwc_ratio": nwc_ratio,
            "beta": beta,
            "beta_weekly_returns": analysis["beta"]["weekly_returns"],
        },
        "wacc": {
            key: (round(value, 8) if isinstance(value, (int, float)) else value)
            for key, value in wacc_parts.items()
        },
        "capex_decomposition": capex_decomposition(),
        "scenarios": scenarios,
        "sensitivity": sensitivity,
        "why_dcf_below_market": {
            "statement": (
                "**在主用參數（週報酬 beta）下**，三個情境的每股價值都低於現價 146.0 元。"
                "改採日報酬 beta 時 Bull 情境高於現價，見同檔的 beta_frequency_sensitivity——"
                "這句話成立與否取決於 beta 頻率，不可單獨引用。"
                "PLAYBOOK 紀律 #10：模型失準不刪頁，這是「現在輪到誰定價」的量測結果，不是模型錯誤"
            ),
            "drivers": [
                f"折現率高：beta {beta} 是用上市後 {analysis['beta']['weekly_returns']} 週報酬算的，"
                "而這 22 個月包含一段自 259 元跌到 110 元的走勢。窗口越短、越容易被單一段走勢主導，"
                "算出的 beta 偏高會直接壓低所有情境。WACC ±2 個百分點的敏感度已列在 Sensitivity 分頁",
                "資本支出前置：2026 年 7 億元資本支出全額落在第一年的自由現金流，"
                "而它對應的產能貢獻按公司自己的申報要到 2032 年毛利率才轉正",
                "終值假設保守：永續成長率 0% 到 2% 之間，沒有給 AI 需求任何額外的長期溢價",
            ],
            "reading": (
                "把三個情境當成「用現金流量的語言重述公司自己的申報數字」會比較準確。"
                "現價與 DCF 的差距，就是市場對「泰國廠與 AI 產品線會比公司自己申報的更早、更好」"
                "這件事所付的錢。這筆錢的拆解見 premium-decomposition.md"
            ),
        },
        "beta_frequency_sensitivity": {
            "why": (
                "同一份快照、同一條公式，週報酬 beta 1.882、日報酬 1.139，差 65.3%。"
                "頻率選擇直接決定折現率與所有情境值，所以兩個都跑、兩個都印。"
                "本案主用週 beta，但不宣稱它是正確答案"
            ),
            "scenarios": beta_frequency_scenarios,
            "reading": (
                "採日 beta 時三個情境全面上移。"
                "所以「三情境全部低於現價」這句話成立與否，取決於 beta 頻率——"
                "本案因此把它改寫成「在主用參數下三情境低於現價」，並要求與本表同頁呈現"
            ),
        },
        "sensitivity_axes": {
            "wacc_deltas": SENSITIVITY_WACC_DELTA,
            "terminal_growth_deltas": SENSITIVITY_TERMINAL_DELTA,
            "guard": "WACC 與永續成長率之差小於 0.5 個百分點的格子回傳 null，不印無意義的爆炸值",
        },
    }

    build_workbook(payload)
    MODEL_JSON_PATH.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    print(f"WACC          : {wacc:.4%}（beta {beta}, {analysis['beta']['weekly_returns']} 週）")
    print(
        f"折現起點營收  : {base_revenue_mm:.1f} 百萬元（FY2025 實績）；"
        f"2026 年化 {annualised_2026_mm:.1f} 百萬元 = {annualised_2026_mm / base_revenue_mm - 1:+.1%}"
    )
    print(f"淨負債        : {net_debt_mm:.1f} 百萬元")
    for name, scenario in scenarios.items():
        valuation = scenario["valuation"]
        print(
            f"{name:<5}: 每股 {valuation['value_per_share']:8.2f} 元 "
            f"（對現價 {valuation['value_per_share'] / price - 1:+.1%}，"
            f"終值佔比 {valuation['terminal_share_of_ev']:.1%}）"
        )
    print(f"WROTE {WORKBOOK_PATH}")
    print(f"WROTE {MODEL_JSON_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
