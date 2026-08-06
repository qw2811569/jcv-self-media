#!/usr/bin/env python3
"""Build the locked 3711 DCF workbook (DCF + WACC + Checks)."""

from __future__ import annotations

import json
from pathlib import Path

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation


ROOT = Path(__file__).resolve().parent
OUT = ROOT.parent / "dcf" if ROOT.name == "pipeline" else ROOT / "dcf"
OUT.mkdir(exist_ok=True)
ANALYSIS = json.load((ROOT / "analysis.json").open())
LOCKED = {entry["key"]: entry for entry in ANALYSIS["data_lock"]["entries"]}

AS_OF = ANALYSIS["as_of_label"]
YEARS_H = ["2021A", "2022A", "2023A", "2024A", "2025A"]
YEARS_P = ["2026E", "2027E", "2028E", "2029E", "2030E"]
HC = list("BCDEF")
PC = list("GHIJK")

# DCF row map
R_SEL, R_CASE = 4, 5
R_PX, R_ISS, R_TREAS, R_OUT, R_MCAP = 8, 9, 10, 11, 12
R_CASH, R_DEBT, R_ND, R_PER_MKT, R_PBR = 13, 14, 15, 16, 17
R_FX, R_GROUP_NCI, R_USI_FWD, R_USI_ACT, R_SPIL = 18, 19, 20, 21, 22
R_EMS_SHARE, R_DA_RUNOFF, R_ASSET_LIFE, R_H1ACT, R_Q2ACT = 23, 24, 25, 26, 27
SCEN_HDRS = {"Bear": 30, "Base": 41, "Bull": 52}
R_SEL_HDR = 64
R_H2MULT, R_SLEAP, R_STRAD, R_SEBITDA = 65, 66, 67, 68
R_SCAPEX, R_SNWC, R_STAX, R_STG = 69, 70, 71, 72
R_FIN_HDR, R_FIN_COLS = 74, 75
R_REV, R_GRW, R_LEAP, R_TRAD = 76, 77, 78, 79
R_EBITDA, R_EBITDAM, R_EXISTDA = 80, 81, 82
R_COHORT_START, R_DA, R_DAPCT = 83, 88, 89
R_EBIT, R_EBITM, R_TAX, R_NOPAT = 90, 91, 92, 93
R_CAPEX, R_DNWC, R_UFCF = 94, 95, 96
R_VAL_HDR, R_WACC, R_FCFROW, R_PERIOD, R_DF, R_PV = 98, 99, 100, 101, 102, 103
R_TFCF, R_TV, R_PVTV = 105, 106, 107
R_SUMPV, R_SUMTV, R_EV, R_LND, R_EQT, R_LNCI = 109, 110, 111, 112, 113, 114
R_EQP, R_SH2, R_IMP, R_CUR, R_UPS, R_TVPCT = 115, 116, 117, 118, 119, 120
S1_TITLE, S1_HDR = 123, 124
S2_TITLE, S2_HDR = 132, 133
S3_TITLE, S3_HDR = 141, 142
S4_TITLE, S4_HDR, S4_VALUE = 150, 151, 152

RETAIL_GUARDRAIL = "本模型為現金流情境分析非估值結論；三情境區間寬度即主要訊息；TV 佔比 Base 96.7%"

# WACC convention requested by the user / wafer precedent.
RF = 0.0155
ERP = 0.055

SCENARIOS = {
    "Bear": {
        "h2_mult": 0.97,
        "leap": [3.0, 3.8, 4.3, 4.6, 4.8],
        "trad_g": [0.0, -0.01, 0.01, 0.015, 0.02],
        "ebitda_m": [0.20, 0.205, 0.21, 0.215, 0.22],
        "capex_usd": [8.1, 6.2, 4.8, 4.0, 3.6],
        "nwc": 0.18,
        "tax": 0.21,
        "tg": 0.015,
        "note": "Bear：傳統封裝 2027 續回落、LEAP 2026 僅 US$3.0bn，2027 ramp 偏弱；2026 capex 仍高於 US$8bn。未經公司驗證之情境假設。",
    },
    "Base": {
        "h2_mult": 1.00,
        "leap": [3.5, 5.6, 6.8, 7.6, 8.2],
        "trad_g": [0.0, 0.04, 0.04, 0.035, 0.03],
        "ebitda_m": [0.22, 0.24, 0.26, 0.27, 0.28],
        "capex_usd": [8.5, 7.0, 5.5, 4.5, 4.0],
        "nwc": 0.16,
        "tax": 0.20,
        "tg": 0.020,
        "note": "Base：2Q26 實績 run-rate 延續、LEAP 2026 達 US$3.5bn，2027 US$5.6bn 使增量高於 2026；2026 capex 採 US$8.5bn。未經公司驗證之情境假設。",
    },
    "Bull": {
        "h2_mult": 1.04,
        "leap": [3.8, 6.5, 8.2, 9.5, 10.5],
        "trad_g": [0.0, 0.07, 0.06, 0.05, 0.04],
        "ebitda_m": [0.23, 0.26, 0.29, 0.305, 0.315],
        "capex_usd": [9.0, 8.0, 6.8, 5.5, 4.8],
        "nwc": 0.14,
        "tax": 0.19,
        "tg": 0.025,
        "note": "Bull：2H26 高於 2Q26 run-rate、LEAP 2026 上修至 US$3.8bn，2027 US$6.5bn 且傳統封裝同步回升。未經公司驗證之情境假設。",
    },
}


# Styles
NAVY = "17365D"
PALE_BLUE = "D9EAF7"
PALE_GREY = "F2F2F2"
OUTPUT_BLUE = "BDD7EE"
PALE_GREEN = "E2F0D9"
WHITE = "FFFFFF"
BLUE = Font(color="0000FF")
BLUE_BOLD = Font(color="0000FF", bold=True)
BLACK = Font(color="000000")
GREEN = Font(color="008000")
BOLD = Font(bold=True)
WHITE_BOLD = Font(color=WHITE, bold=True)
THIN = Side(style="thin", color="A6A6A6")
MEDIUM = Side(style="medium", color="595959")
FMT_MM = '#,##0;[Red](#,##0);-'
FMT_PX = '#,##0.00;[Red](#,##0.00);-'
FMT_PC = '0.0%;[Red](0.0%);-'
FMT_X = '0.00x'


def comment(text: str):
    obj = Comment(text, "Codex model-builder")
    obj.width = 420
    obj.height = 170
    return obj


def sec_header(ws, row: int, text: str, first: int = 1, last: int = 11):
    ws.cell(row=row, column=first, value=text)
    ws.merge_cells(start_row=row, start_column=first, end_row=row, end_column=last)
    for col in range(first, last + 1):
        cell = ws.cell(row=row, column=col)
        cell.fill = PatternFill("solid", fgColor=NAVY)
        cell.font = WHITE_BOLD
        cell.alignment = Alignment(vertical="center")


def box(ws, first_row, first_col, last_row, last_col):
    for row in range(first_row, last_row + 1):
        for col in range(first_col, last_col + 1):
            cell = ws.cell(row=row, column=col)
            cell.border = Border(
                left=MEDIUM if col == first_col else cell.border.left,
                right=MEDIUM if col == last_col else cell.border.right,
                top=MEDIUM if row == first_row else cell.border.top,
                bottom=MEDIUM if row == last_row else cell.border.bottom,
            )


def blue_input(cell, value, note: str, number_format=None):
    cell.value = value
    cell.font = BLUE
    cell.fill = PatternFill("solid", fgColor=PALE_GREY)
    cell.comment = comment(note)
    if number_format:
        cell.number_format = number_format


def scenario_block(ws, name: str, row: int):
    scenario = SCENARIOS[name]
    sec_header(ws, row, f"{name.upper()} CASE 假設", 1, 11)
    ws.cell(row=row + 1, column=1, value="假設").font = BOLD
    for offset, year in enumerate(YEARS_P):
        cell = ws.cell(row=row + 1, column=7 + offset, value=year)
        cell.fill = PatternFill("solid", fgColor=PALE_BLUE)
        cell.font = BOLD
        cell.alignment = Alignment(horizontal="center")

    labels = [
        "2H26 / 2Q26 run-rate 倍數",
        "LEAP 營收（US$bn）",
        "傳統/其他營收成長",
        "EBITDA margin",
        "Capex（US$bn）",
        "ΔNWC / Δ營收",
        "稅率",
        "Terminal growth",
    ]
    for offset, label in enumerate(labels, start=2):
        ws.cell(row=row + offset, column=1, value=label)

    note = scenario["note"]
    blue_input(ws.cell(row=row + 2, column=7), scenario["h2_mult"], note, "0.00x")
    for col_offset in range(5):
        col = 7 + col_offset
        blue_input(ws.cell(row=row + 3, column=col), scenario["leap"][col_offset], note, '0.0')
        blue_input(ws.cell(row=row + 4, column=col), scenario["trad_g"][col_offset], note, FMT_PC)
        blue_input(ws.cell(row=row + 5, column=col), scenario["ebitda_m"][col_offset], note, FMT_PC)
        blue_input(ws.cell(row=row + 6, column=col), scenario["capex_usd"][col_offset], note, '0.0')
        blue_input(ws.cell(row=row + 7, column=col), scenario["nwc"], note, FMT_PC)
        blue_input(ws.cell(row=row + 8, column=col), scenario["tax"], note, FMT_PC)
    blue_input(ws.cell(row=row + 9, column=7), scenario["tg"], note, FMT_PC)
    box(ws, row, 1, row + 9, 11)


def full_dcf_formula(fcf, wacc, terminal_growth, nci):
    pv_terms = [f"({cash})/(1+({wacc}))^{index + 0.5}" for index, cash in enumerate(fcf)]
    terminal = f"(({fcf[-1]})*(1+({terminal_growth}))/(({wacc})-({terminal_growth})))/(1+({wacc}))^4.5"
    return f"(({' + '.join(pv_terms)}+{terminal}-$B${R_ND})*(1-({nci}))/$B${R_OUT})"


def fcf_expression(revenue, previous_revenue, margin, da, capex, nwc, tax):
    ebit = f"(({revenue})*({margin})-({da}))"
    nopat = f"(({ebit})-MAX(({ebit})*({tax}),0))"
    return f"({nopat}+({da})-({capex})-(({revenue})-({previous_revenue}))*({nwc}))"


def sensitivity_two_formula(growth_delta: str, margin_delta: str):
    revenue = []
    for index, col in enumerate(PC):
        revenue.append(f"(${col}${R_REV})*(1+({growth_delta}))^{index}")
    fcf = []
    for index, col in enumerate(PC):
        previous = f"$F${R_REV}" if index == 0 else revenue[index - 1]
        fcf.append(
            fcf_expression(
                revenue[index],
                previous,
                f"${col}${R_SEBITDA}+({margin_delta})",
                f"${col}${R_DA}",
                f"${col}${R_CAPEX}",
                f"${col}${R_SNWC}",
                f"${col}${R_STAX}",
            )
        )
    return full_dcf_formula(fcf, f"$B${R_WACC}", f"$G${R_STG}", f"$B${R_GROUP_NCI}")


def sensitivity_three_formula(fx: str, ems_share: str):
    capex = [f"${col}${R_SCAPEX}*({fx})*1000" for col in PC]
    leap = [f"${col}${R_SLEAP}*({fx})*1000" for col in PC]
    revenue = [f"$G${R_REV}"]
    traditional = [f"($G${R_REV}-({leap[0]}))"]
    for index in range(1, 5):
        col = PC[index]
        traditional.append(f"({traditional[index - 1]})*(1+${col}${R_STRAD})")
        revenue.append(f"({traditional[index]})+({leap[index]})")

    total_da = []
    base_da = ANALYSIS["historical"]["cashflow_mm"]["Depreciation"]["2025"] + ANALYSIS["historical"]["cashflow_mm"]["AmortizationExpense"]["2025"]
    for year_index in range(5):
        existing = f"{base_da}*(1-$B${R_DA_RUNOFF})^{year_index + 1}"
        cohorts = []
        for cohort in range(year_index + 1):
            factor = "0.5" if cohort == year_index else "1"
            cohorts.append(f"({capex[cohort]})/$B${R_ASSET_LIFE}*{factor}")
        total_da.append(f"({existing}+{' + '.join(cohorts)})")

    fcf = []
    for index, col in enumerate(PC):
        previous = f"$F${R_REV}" if index == 0 else revenue[index - 1]
        fcf.append(
            fcf_expression(
                revenue[index],
                previous,
                f"${col}${R_SEBITDA}",
                total_da[index],
                capex[index],
                f"${col}${R_SNWC}",
                f"${col}${R_STAX}",
            )
        )
    nci = f"({ems_share})*$B${R_USI_FWD}"
    return full_dcf_formula(fcf, f"$B${R_WACC}", f"$G${R_STG}", nci)


def leap_2027_sensitivity_formula(leap_2027: str):
    """Vary only 2027 LEAP revenue; keep every other selected-case input fixed."""
    revenue = [f"${col}${R_REV}" for col in PC]
    revenue[1] = f"($H${R_TRAD}+({leap_2027})*$B${R_FX}*1000)"
    fcf = []
    for index, col in enumerate(PC):
        previous = f"$F${R_REV}" if index == 0 else revenue[index - 1]
        fcf.append(
            fcf_expression(
                revenue[index],
                previous,
                f"${col}${R_SEBITDA}",
                f"${col}${R_DA}",
                f"${col}${R_CAPEX}",
                f"${col}${R_SNWC}",
                f"${col}${R_STAX}",
            )
        )
    return full_dcf_formula(fcf, f"$B${R_WACC}", f"$G${R_STG}", f"$B${R_GROUP_NCI}")


def build():
    wb = Workbook()
    wb.calculation.fullCalcOnLoad = True
    wb.calculation.forceFullCalc = True
    wb.calculation.calcMode = "auto"
    ws = wb.active
    ws.title = "DCF"
    ws.freeze_panes = "G75"
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 32
    ws.column_dimensions["B"].width = 16
    for col in "CDEFGHIJKL":
        ws.column_dimensions[col].width = 13

    ws["A1"] = "日月光投控（3711.TW）DCF 估值模型"
    ws["A1"].font = Font(bold=True, size=16, color=NAVY)
    ws["A2"] = f"建模基準：{AS_OF}｜單位：新台幣百萬元；每股為元｜模型輸出不是投資建議"
    ws["A2"].font = Font(italic=True, color="666666")
    ws["A4"] = "情境選擇（1=Bear / 2=Base / 3=Bull）"
    blue_input(ws["B4"], 2, "輸入 1、2 或 3；CHOOSE 會切換整本模型與三張敏感度表。", "0")
    dv = DataValidation(type="whole", operator="between", formula1="1", formula2="3")
    dv.error = "請輸入 1、2 或 3"
    dv.errorTitle = "情境值無效"
    ws.add_data_validation(dv)
    dv.add(ws["B4"])
    ws["A5"] = "目前情境"
    ws["B5"] = '=CHOOSE($B$4,"Bear","Base","Bull")'
    ws["B5"].font = BOLD

    sec_header(ws, 7, "DATA-LOCK & KEY INPUTS", 1, 11)
    market = ANALYSIS["market"]
    actual = ANALYSIS["actual_2026"]
    balance = ANALYSIS["balance_mm"]
    issued_mm = market["issued_shares"] / 1_000_000
    treasury_mm = market["treasury_shares"] / 1_000_000
    outstanding_mm = market["outstanding_shares"] / 1_000_000
    inputs = [
        (R_PX, "現價（元）", market["locked_price"], FMT_PX, "data-lock price:3711:close；TWSE STOCK_DAY，2026-07-20（星期一）。不得改用 FinMind 2026-07-17（星期五）614 元。"),
        (R_ISS, "已發行股數（百萬股）", issued_mm, "#,##0.000000", "data-lock shares:3711:issued；SEC 20-F，截至 2026-02-28（星期六）。"),
        (R_TREAS, "庫藏股（百萬股）", treasury_mm, "#,##0.000000", "data-lock shares:3711:treasury；SEC 20-F，截至 2026-02-28（星期六）。"),
        (R_OUT, "流通股數（百萬股）", f"=B{R_ISS}-B{R_TREAS}", "#,##0.000000", None),
        (R_MCAP, "市值（百萬元）", f"=B{R_PX}*B{R_OUT}", FMT_MM, None),
        (R_CASH, "現金（百萬元）", balance["cash"], FMT_MM, "FinMind balance sheet 2026-03-31（星期二）CashAndCashEquivalents。"),
        (R_DEBT, "有息負債（百萬元）", balance["total_debt"], FMT_MM, "FinMind balance sheet 2026-03-31（星期二）：短借＋長借＋應付公司債。"),
        (R_ND, "淨負債（百萬元）", f"=B{R_DEBT}-B{R_CASH}", FMT_MM, None),
        (R_PER_MKT, "官方本益比（倍）", market["per"], "0.00x", "data-lock ratio:3711:PER；TWSE BWIBBU，2026-07-20（星期一），僅展示不進 DCF。"),
        (R_PBR, "官方股價淨值比（倍）", market["pbr"], "0.00x", "data-lock ratio:3711:PBR；TWSE BWIBBU，2026-07-20（星期一），僅展示不進 DCF。"),
        (R_FX, "USD/TWD", LOCKED["fx:usdtwd:assumption"]["value"], "0.00", "data-lock fx:usdtwd:assumption；模型假設 29.2，敏感度含 ±3% 與 ±6%。"),
        (R_GROUP_NCI, "主模型 NCI 扣減率", actual["group_nci_profit_ratio"], FMT_PC, "1Q26 實績：NCI 稅後利益 417.458 / 合併稅後利益 14,564.995 = 2.866%。主模型只用此集團實績比例。若 EMS 獲利占比升至 15-20%，NCI 低估 ~0.2-0.4 元/股。"),
        (R_USI_FWD, "環旭 forward NCI（僅 EMS 敏感度）", LOCKED["nci:usi:forward"]["value"], FMT_PC, "data-lock nci:usi:forward；28.4% 只可乘 EMS 價值占比，禁止套全公司。"),
        (R_USI_ACT, "環旭 FY2025 actual NCI（揭露）", LOCKED["nci:usi:actual-fy2025"]["value"], FMT_PC, "data-lock nci:usi:actual-fy2025；僅揭露與口徑對帳，年內轉股非定值，不進主模型。"),
        (R_SPIL, "SPIL 持股比例", LOCKED["holding:spil"]["value"], FMT_PC, "data-lock holding:spil；20-F wholly owned，本體無頂層 NCI。"),
        (R_EMS_SHARE, "隱含 EMS 價值占比（敏感度中心）", f"=B{R_GROUP_NCI}/B{R_USI_FWD}", FMT_PC, None),
        (R_DA_RUNOFF, "既有資產 D&A 年衰減", 0.05, FMT_PC, "[ASSUMPTION] 既有資產折舊攤銷每年衰減 5%；未經公司驗證。"),
        (R_ASSET_LIFE, "新 capex 折舊年限（年）", 8.0, "0.0", "[ASSUMPTION] 新 capex 直線折舊 8 年，首年半年度；未經公司驗證。"),
        (R_H1ACT, "1H26 實際營收（百萬元）", actual["h1_revenue_mm"], FMT_MM, "FinMind 月營收 2026 年 1-6 月加總。"),
        (R_Q2ACT, "2Q26 實際營收（百萬元）", actual["q2_revenue_mm"], FMT_MM, "FinMind 月營收 2026 年 4-6 月加總 = 191,063.522 百萬元（約 1,910.6 億）。"),
    ]
    for row, label, value, fmt, note in inputs:
        ws.cell(row=row, column=1, value=label)
        cell = ws.cell(row=row, column=2, value=value)
        cell.number_format = fmt
        if isinstance(value, str) and value.startswith("="):
            cell.font = BLACK
        else:
            blue_input(cell, value, note, fmt)
    box(ws, 7, 1, R_Q2ACT, 11)

    for name, row in SCEN_HDRS.items():
        scenario_block(ws, name, row)

    sec_header(ws, R_SEL_HDR, "SELECTED CASE（CHOOSE 彙整）", 1, 11)
    selected_labels = [
        "2H26 / 2Q26 run-rate 倍數",
        "LEAP 營收（US$bn）",
        "傳統/其他營收成長",
        "EBITDA margin",
        "Capex（US$bn）",
        "ΔNWC / Δ營收",
        "稅率",
        "Terminal growth",
    ]
    for offset, label in enumerate(selected_labels):
        row = R_H2MULT + offset
        ws.cell(row=row, column=1, value=label)
        cols = ["G"] if row in (R_H2MULT, R_STG) else PC
        for col in cols:
            source_row_offset = 2 + offset
            refs = [f"{col}{SCEN_HDRS[name] + source_row_offset}" for name in ["Bear", "Base", "Bull"]]
            cell = ws[f"{col}{row}"]
            cell.value = f"=CHOOSE($B${R_SEL},{','.join(refs)})"
            cell.number_format = "0.00x" if row == R_H2MULT else ("0.0" if row in (R_SLEAP, R_SCAPEX) else FMT_PC)
    box(ws, R_SEL_HDR, 1, R_STG, 11)

    sec_header(ws, R_FIN_HDR, "歷史與預測財務（百萬元）", 1, 11)
    ws.cell(row=R_FIN_COLS, column=1, value="年度")
    for offset, year in enumerate(YEARS_H + YEARS_P):
        cell = ws.cell(row=R_FIN_COLS, column=2 + offset, value=year)
        cell.font = BOLD
        cell.fill = PatternFill("solid", fgColor=PALE_BLUE)
        cell.alignment = Alignment(horizontal="center")

    labels = {
        R_REV: "營收",
        R_GRW: "  成長率",
        R_LEAP: "  其中：LEAP 營收",
        R_TRAD: "  傳統/其他營收",
        R_EBITDA: "EBITDA",
        R_EBITDAM: "  EBITDA margin",
        R_EXISTDA: "D&A：既有資產",
        R_DA: "D&A 合計",
        R_DAPCT: "  D&A / 營收",
        R_EBIT: "EBIT",
        R_EBITM: "  EBIT margin（折舊後）",
        R_TAX: "所得稅",
        R_NOPAT: "NOPAT",
        R_CAPEX: "Capex",
        R_DNWC: "ΔNWC",
        R_UFCF: "Unlevered FCF",
    }
    for index in range(5):
        labels[R_COHORT_START + index] = f"  {2026 + index} capex cohort 折舊"
    for row, label in labels.items():
        ws.cell(row=row, column=1, value=label)

    hist = ANALYSIS["historical"]
    for index, year in enumerate(range(2021, 2026)):
        col = HC[index]
        revenue = hist["income_mm"]["Revenue"][str(year)]
        ebit = hist["income_mm"]["OperatingIncome"][str(year)]
        da = hist["cashflow_mm"]["Depreciation"][str(year)] + hist["cashflow_mm"]["AmortizationExpense"][str(year)]
        capex = hist["cashflow_mm"]["PropertyAndPlantAndEquipment"][str(year)]
        for row, value, note in [
            (R_REV, revenue, "FinMind income statement；已實證為單季，年度值為四季加總。"),
            (R_EBITDA, ebit + da, "EBIT + D&A；FinMind 損益單季加總、現金流累計 Q4 年度值。"),
            (R_DA, da, "FinMind cash flow；累計制取 Q4，Depreciation + AmortizationExpense。"),
            (R_EBIT, ebit, "FinMind income statement OperatingIncome；單季四季加總。"),
            (R_CAPEX, capex, "FinMind cash flow PropertyAndPlantAndEquipment；累計制取 Q4，轉為正數現金流出。"),
        ]:
            blue_input(ws[f"{col}{row}"], value, note, FMT_MM)
        ws[f"{col}{R_EBITDAM}"] = f"={col}{R_EBITDA}/{col}{R_REV}"
        ws[f"{col}{R_DAPCT}"] = f"={col}{R_DA}/{col}{R_REV}"
        ws[f"{col}{R_EBITM}"] = f"={col}{R_EBIT}/{col}{R_REV}"
        for row in [R_EBITDAM, R_DAPCT, R_EBITM]:
            ws[f"{col}{row}"].number_format = FMT_PC
        if index > 0:
            ws[f"{col}{R_GRW}"] = f"={col}{R_REV}/{HC[index - 1]}{R_REV}-1"
            ws[f"{col}{R_GRW}"].number_format = FMT_PC

    # Forecast revenue bridge: 2026 is anchored to actual H1 + Q2 run-rate; 2027+
    # decomposes traditional/other and LEAP to avoid double counting the ramp.
    ws[f"G{R_REV}"] = f"=$B${R_H1ACT}+2*$B${R_Q2ACT}*$G${R_H2MULT}"
    ws[f"G{R_LEAP}"] = f"=$G${R_SLEAP}*$B${R_FX}*1000"
    ws[f"G{R_TRAD}"] = f"=G{R_REV}-G{R_LEAP}"
    for index, col in enumerate(PC):
        if index > 0:
            previous = PC[index - 1]
            ws[f"{col}{R_LEAP}"] = f"=${col}${R_SLEAP}*$B${R_FX}*1000"
            ws[f"{col}{R_TRAD}"] = f"={previous}{R_TRAD}*(1+{col}{R_STRAD})"
            ws[f"{col}{R_REV}"] = f"={col}{R_LEAP}+{col}{R_TRAD}"
        previous_revenue = "F" if index == 0 else PC[index - 1]
        ws[f"{col}{R_GRW}"] = f"={col}{R_REV}/{previous_revenue}{R_REV}-1"
        ws[f"{col}{R_EBITDA}"] = f"={col}{R_REV}*{col}{R_SEBITDA}"
        ws[f"{col}{R_EBITDAM}"] = f"={col}{R_EBITDA}/{col}{R_REV}"
        ws[f"{col}{R_EXISTDA}"] = f"=$F${R_DA}*(1-$B${R_DA_RUNOFF})^{index + 1}"
        ws[f"{col}{R_CAPEX}"] = f"={col}{R_SCAPEX}*$B${R_FX}*1000"
        for cohort in range(5):
            row = R_COHORT_START + cohort
            if index < cohort:
                ws[f"{col}{row}"] = "=0"
            else:
                cohort_col = PC[cohort]
                factor = 0.5 if index == cohort else 1.0
                ws[f"{col}{row}"] = f"={cohort_col}{R_CAPEX}/$B${R_ASSET_LIFE}*{factor}"
        ws[f"{col}{R_DA}"] = f"=SUM({col}{R_EXISTDA}:{col}{R_COHORT_START + 4})"
        ws[f"{col}{R_DAPCT}"] = f"={col}{R_DA}/{col}{R_REV}"
        ws[f"{col}{R_EBIT}"] = f"={col}{R_EBITDA}-{col}{R_DA}"
        ws[f"{col}{R_EBITM}"] = f"={col}{R_EBIT}/{col}{R_REV}"
        ws[f"{col}{R_TAX}"] = f"=MAX({col}{R_EBIT}*{col}{R_STAX},0)"
        ws[f"{col}{R_NOPAT}"] = f"={col}{R_EBIT}-{col}{R_TAX}"
        ws[f"{col}{R_DNWC}"] = f"=-({col}{R_REV}-{previous_revenue}{R_REV})*{col}{R_SNWC}"
        ws[f"{col}{R_UFCF}"] = f"={col}{R_NOPAT}+{col}{R_DA}-{col}{R_CAPEX}+{col}{R_DNWC}"
        for row in [R_REV, R_LEAP, R_TRAD, R_EBITDA, R_EXISTDA, *range(R_COHORT_START, R_COHORT_START + 5), R_DA, R_EBIT, R_TAX, R_NOPAT, R_CAPEX, R_DNWC, R_UFCF]:
            ws[f"{col}{row}"].number_format = FMT_MM
        for row in [R_GRW, R_EBITDAM, R_DAPCT, R_EBITM]:
            ws[f"{col}{row}"].number_format = FMT_PC
    for row in [R_EBITDA, R_DA, R_EBIT, R_UFCF]:
        ws.cell(row=row, column=1).font = BOLD
    box(ws, R_FIN_HDR, 1, R_UFCF, 11)

    sec_header(ws, R_VAL_HDR, "DCF 折現與估值", 1, 11)
    ws[f"A{R_WACC}"] = "WACC（連結 WACC 表）"
    ws[f"B{R_WACC}"] = "=WACC!B24"
    ws[f"B{R_WACC}"].font = GREEN
    ws[f"B{R_WACC}"].number_format = FMT_PC
    ws[f"A{R_FCFROW}"] = "Unlevered FCF"
    ws[f"A{R_PERIOD}"] = "折現期間（mid-year）"
    ws[f"A{R_DF}"] = "折現因子"
    ws[f"A{R_PV}"] = "PV of FCF"
    for index, col in enumerate(PC):
        ws[f"{col}{R_FCFROW}"] = f"={col}{R_UFCF}"
        ws[f"{col}{R_FCFROW}"].number_format = FMT_MM
        blue_input(ws[f"{col}{R_PERIOD}"], index + 0.5, "Mid-year convention：預測現金流視為年中發生。", "0.0")
        ws[f"{col}{R_DF}"] = f"=1/(1+$B${R_WACC})^{col}{R_PERIOD}"
        ws[f"{col}{R_DF}"].number_format = "0.000"
        ws[f"{col}{R_PV}"] = f"={col}{R_FCFROW}*{col}{R_DF}"
        ws[f"{col}{R_PV}"].number_format = FMT_MM
    ws[f"A{R_TFCF}"] = "Terminal year FCF"
    ws[f"B{R_TFCF}"] = f"=K{R_FCFROW}*(1+$G${R_STG})"
    ws[f"A{R_TV}"] = "Terminal value"
    ws[f"B{R_TV}"] = f"=B{R_TFCF}/($B${R_WACC}-$G${R_STG})"
    ws[f"A{R_PVTV}"] = "PV of terminal value"
    ws[f"B{R_PVTV}"] = f"=B{R_TV}/(1+$B${R_WACC})^4.5"
    for row in [R_TFCF, R_TV, R_PVTV]:
        ws[f"B{row}"].number_format = FMT_MM
    summary = [
        (R_SUMPV, "預測期 FCF 現值合計", f"=SUM(G{R_PV}:K{R_PV})", FMT_MM),
        (R_SUMTV, "終值現值", f"=B{R_PVTV}", FMT_MM),
        (R_EV, "Enterprise value", f"=B{R_SUMPV}+B{R_SUMTV}", FMT_MM),
        (R_LND, "(−) 淨負債", f"=-B{R_ND}", FMT_MM),
        (R_EQT, "合併權益價值", f"=B{R_EV}+B{R_LND}", FMT_MM),
        (R_LNCI, "(−) NCI（1Q26 集團實績比例）", f"=-B{R_EQT}*$B${R_GROUP_NCI}", FMT_MM),
        (R_EQP, "歸屬母公司權益價值", f"=B{R_EQT}+B{R_LNCI}", FMT_MM),
        (R_SH2, "流通股數（百萬股）", f"=B{R_OUT}", "#,##0.000000"),
        (R_IMP, "每股隱含價值（元）", f"=B{R_EQP}/B{R_SH2}", FMT_PX),
        (R_CUR, "現價（元）", f"=B{R_PX}", FMT_PX),
        (R_UPS, "隱含上漲/(下跌)空間", f"=B{R_IMP}/B{R_CUR}-1", FMT_PC),
        (R_TVPCT, "終值現值 / EV", f"=B{R_SUMTV}/B{R_EV}", FMT_PC),
    ]
    for row, label, formula, fmt in summary:
        ws.cell(row=row, column=1, value=label)
        ws.cell(row=row, column=2, value=formula).number_format = fmt
    for row in [R_EV, R_EQP, R_IMP, R_UPS]:
        ws.cell(row=row, column=1).font = BOLD
        ws.cell(row=row, column=2).font = BOLD
        ws.cell(row=row, column=2).fill = PatternFill("solid", fgColor=OUTPUT_BLUE)
    box(ws, R_VAL_HDR, 1, R_TVPCT, 11)

    # Sensitivity 1: WACC x terminal growth, TV growth never exceeds 2.5%.
    sec_header(ws, S1_TITLE, "敏感度①：WACC × Terminal growth（每股價值）", 1, 7)
    ws.cell(row=S1_TITLE, column=1).comment = comment("5×5；terminal growth 固定 0.5%-2.5%，全部符合 ≤2.5%。")
    terminal_grid = [0.005, 0.010, 0.015, 0.020, 0.025]
    for index, value in enumerate(terminal_grid):
        cell = ws.cell(row=S1_HDR, column=3 + index, value=f"={value}")
        cell.number_format = FMT_PC
        cell.fill = PatternFill("solid", fgColor=PALE_BLUE)
        cell.font = BOLD
    for row_index, delta in enumerate([-0.01, -0.005, 0.0, 0.005, 0.01]):
        row = S1_HDR + 1 + row_index
        ws.cell(row=row, column=2, value=f"=$B${R_WACC}{delta:+.3f}").number_format = FMT_PC
        ws.cell(row=row, column=2).fill = PatternFill("solid", fgColor=PALE_BLUE)
        for col_index in range(5):
            col = get_column_letter(3 + col_index)
            formula = full_dcf_formula(
                [f"${p}${R_FCFROW}" for p in PC],
                f"$B{row}",
                f"{col}${S1_HDR}",
                f"$B${R_GROUP_NCI}",
            )
            ws.cell(row=row, column=3 + col_index, value=f"={formula}").number_format = FMT_PX
    box(ws, S1_TITLE, 1, S1_HDR + 5, 7)

    # Sensitivity 2: total revenue growth delta x EBITDA margin delta.
    sec_header(ws, S2_TITLE, "敏感度②：2027-30 營收成長 Δ × EBITDA margin Δ（每股價值）", 1, 7)
    ws.cell(row=S2_TITLE, column=1).comment = comment("5×5；每格獨立重算 revenue→EBITDA→D&A→NOPAT→FCF→DCF，中心 Δ=0 應等於主模型。")
    deltas = [-0.04, -0.02, 0.0, 0.02, 0.04]
    for index, value in enumerate(deltas):
        cell = ws.cell(row=S2_HDR, column=3 + index, value=f"={value}")
        cell.number_format = "+0.0%;-0.0%;0.0%"
        cell.fill = PatternFill("solid", fgColor=PALE_BLUE)
        cell.font = BOLD
    for row_index, value in enumerate(deltas):
        row = S2_HDR + 1 + row_index
        ws.cell(row=row, column=2, value=f"={value}").number_format = "+0.0%;-0.0%;0.0%"
        ws.cell(row=row, column=2).fill = PatternFill("solid", fgColor=PALE_BLUE)
        for col_index in range(5):
            col = get_column_letter(3 + col_index)
            formula = sensitivity_two_formula(f"$B{row}", f"{col}${S2_HDR}")
            ws.cell(row=row, column=3 + col_index, value=f"={formula}").number_format = FMT_PX
    box(ws, S2_TITLE, 1, S2_HDR + 5, 7)

    # Sensitivity 3: FX x EMS value share. 28.4% is confined to this grid.
    sec_header(ws, S3_TITLE, "敏感度③：USD/TWD × EMS 價值占比（28.4% 僅乘 EMS；每股價值）", 1, 7)
    ws.cell(row=S3_TITLE, column=1).comment = comment("FX rows = data-lock 29.2 的 -6%/-3%/0/+3%/+6%；EMS columns center = 1Q26 集團 NCI 率 ÷ 28.4%。嚴禁把 28.4% 套全公司。")
    ems_deltas = [-0.04, -0.02, 0.0, 0.02, 0.04]
    for index, delta in enumerate(ems_deltas):
        cell = ws.cell(row=S3_HDR, column=3 + index, value=f"=$B${R_EMS_SHARE}{delta:+.3f}")
        cell.number_format = FMT_PC
        cell.fill = PatternFill("solid", fgColor=PALE_BLUE)
        cell.font = BOLD
    for row_index, fx_delta in enumerate([-0.06, -0.03, 0.0, 0.03, 0.06]):
        row = S3_HDR + 1 + row_index
        ws.cell(row=row, column=2, value=f"=$B${R_FX}*(1{fx_delta:+.2f})").number_format = "0.00"
        ws.cell(row=row, column=2).fill = PatternFill("solid", fgColor=PALE_BLUE)
        for col_index in range(5):
            col = get_column_letter(3 + col_index)
            formula = sensitivity_three_formula(f"$B{row}", f"{col}${S3_HDR}")
            ws.cell(row=row, column=3 + col_index, value=f"={formula}").number_format = FMT_PX
    box(ws, S3_TITLE, 1, S3_HDR + 5, 7)
    for coord in [f"F{S1_HDR + 3}", f"E{S2_HDR + 3}", f"E{S3_HDR + 3}"]:
        ws[coord].fill = PatternFill("solid", fgColor=OUTPUT_BLUE)
        ws[coord].font = BOLD

    # Sensitivity 4: one-dimensional 2027 LEAP revenue range.
    sec_header(ws, S4_TITLE, "敏感度④：LEAP 2027 營收（其餘 selected case 假設不變）", 1, 5)
    ws.cell(row=S4_TITLE, column=1).comment = comment(
        "只改 2027 LEAP 營收；2026 與 2028-2030 LEAP、傳統/其他營收、margin、capex、NWC、稅率、WACC、terminal growth 均維持所選情境。"
    )
    ws.cell(row=S4_HDR, column=1, value="LEAP 2027（US$bn）").font = BOLD
    ws.cell(row=S4_VALUE, column=1, value="每股隱含價值（元）").font = BOLD
    for index, value in enumerate([3.8, 4.9, 5.6, 6.5], start=2):
        col = get_column_letter(index)
        input_cell = ws.cell(row=S4_HDR, column=index, value=value)
        input_cell.number_format = "0.0"
        input_cell.fill = PatternFill("solid", fgColor=PALE_BLUE)
        input_cell.font = BOLD
        output_cell = ws.cell(
            row=S4_VALUE,
            column=index,
            value=f"={leap_2027_sensitivity_formula(f'${col}${S4_HDR}')}",
        )
        output_cell.number_format = FMT_PX
    ws[f"D{S4_VALUE}"].fill = PatternFill("solid", fgColor=OUTPUT_BLUE)
    ws[f"D{S4_VALUE}"].font = BOLD
    box(ws, S4_TITLE, 1, S4_VALUE, 5)

    # WACC sheet
    wacc = wb.create_sheet("WACC")
    wacc.sheet_view.showGridLines = False
    wacc.freeze_panes = "A3"
    wacc.column_dimensions["A"].width = 57
    wacc.column_dimensions["B"].width = 18
    wacc.column_dimensions["C"].width = 30
    sec_header(wacc, 1, "日月光投控（3711）WACC · CAPM", 1, 4)
    wacc_rows = [
        (3, "COST OF EQUITY", None, None, None),
        (4, "無風險利率 Rf（研究慣例假設，非當日市場值）", RF, FMT_PC, "1.55% 為研究慣例假設非當日市場值；本 Phase 未刷新當日台灣 10 年期公債殖利率。"),
        (5, "Beta（3 年週報酬 vs TAIEX）", market["beta"], "0.00", f"FinMind 週末交易日對齊；{market['beta_weeks']} 筆週報酬，2023-07-07（星期五）至 2026-07-17（星期五）。"),
        (6, "Equity risk premium", ERP, FMT_PC, "ERP 5.5%；沿用 wafer 慣例，未即時驗證之模型假設。"),
        (7, "Cost of equity (CAPM)", "=B4+B5*B6", FMT_PC, None),
        (9, "COST OF DEBT", None, None, None),
        (10, "稅前負債成本", market["pretax_cost_of_debt"], FMT_PC, "TTM interest expense ÷ 2025Q4/2026Q1 平均有息負債；帳面 proxy，非債券即時 YTM。"),
        (11, "稅率（selected case）", f"=DCF!G{R_STAX}", FMT_PC, None),
        (12, "稅後負債成本", "=B10*(1-B11)", FMT_PC, None),
        (14, "CAPITAL STRUCTURE", None, None, None),
        (15, "股權市值（百萬元）", f"=DCF!B{R_MCAP}", FMT_MM, None),
        (16, "有息負債（百萬元）", f"=DCF!B{R_DEBT}", FMT_MM, None),
        (17, "總資本（百萬元）", "=B15+B16", FMT_MM, None),
        (19, "股權權重", "=B15/B17", FMT_PC, None),
        (20, "負債權重", "=B16/B17", FMT_PC, None),
        (22, "WACC", None, None, None),
        (23, "權益貢獻＋負債貢獻", "=B19*B7+B20*B12", FMT_PC, None),
        (24, "WACC", "=B23", FMT_PC, None),
    ]
    for row, label, value, fmt, note in wacc_rows:
        wacc.cell(row=row, column=1, value=label)
        if value is None:
            wacc.cell(row=row, column=1).font = BOLD
            wacc.cell(row=row, column=1).fill = PatternFill("solid", fgColor=PALE_BLUE)
            wacc.cell(row=row, column=2).fill = PatternFill("solid", fgColor=PALE_BLUE)
        elif isinstance(value, str) and value.startswith("="):
            wacc.cell(row=row, column=2, value=value).number_format = fmt
        else:
            blue_input(wacc.cell(row=row, column=2), value, note, fmt)
    wacc["B24"].font = BOLD
    wacc["B24"].fill = PatternFill("solid", fgColor=OUTPUT_BLUE)
    box(wacc, 3, 1, 24, 4)

    # Checks sheet: formulas plus visible granularity/NCI evidence.
    checks = wb.create_sheet("Checks")
    checks.sheet_view.showGridLines = False
    checks.freeze_panes = "A3"
    checks.column_dimensions["A"].width = 57
    checks.column_dimensions["B"].width = 18
    checks.column_dimensions["D"].width = 46
    checks.column_dimensions["E"].width = 18
    sec_header(checks, 1, "模型自檢（B 欄全部應為 TRUE）", 1, 2)
    sec_header(checks, 1, "粒度與 NCI 證據", 4, 5)
    check_rows = [
        ("情境 selector 合法", f"=AND(DCF!B{R_SEL}>=1,DCF!B{R_SEL}<=3)"),
        ("流通股數 = issued − treasury", f"=ABS(DCF!B{R_OUT}-(DCF!B{R_ISS}-DCF!B{R_TREAS}))<0.000001"),
        ("EV = 預測期 PV + 終值 PV", f"=ABS(DCF!B{R_EV}-(DCF!B{R_SUMPV}+DCF!B{R_SUMTV}))<0.01"),
        ("歸母權益 = (EV−淨負債)×(1−集團 NCI)", f"=ABS(DCF!B{R_EQP}-(DCF!B{R_EV}-DCF!B{R_ND})*(1-DCF!B{R_GROUP_NCI}))<0.01"),
        ("2026 revenue = H1 actual + 2×Q2 actual×run-rate multiplier", f"=ABS(DCF!G{R_REV}-(DCF!B{R_H1ACT}+2*DCF!B{R_Q2ACT}*DCF!G{R_H2MULT}))<0.01"),
        ("FCF = NOPAT + D&A − capex − ΔNWC", f"=ABS(DCF!G{R_UFCF}-(DCF!G{R_NOPAT}+DCF!G{R_DA}-DCF!G{R_CAPEX}+DCF!G{R_DNWC}))<0.01"),
        ("D&A bridge 至少涵蓋 3 年 capex cohorts", f"=AND(DCF!H{R_COHORT_START}>0,DCF!I{R_COHORT_START}>0,DCF!I{R_COHORT_START+1}>0,DCF!J{R_COHORT_START+2}>0)"),
        ("三情境 2026 capex 均 > US$8bn", f"=MIN(DCF!G{SCEN_HDRS['Bear']+6},DCF!G{SCEN_HDRS['Base']+6},DCF!G{SCEN_HDRS['Bull']+6})>8"),
        ("所有 terminal growth ≤ 2.5%", f"=MAX(DCF!G{SCEN_HDRS['Bear']+9},DCF!G{SCEN_HDRS['Base']+9},DCF!G{SCEN_HDRS['Bull']+9})<=2.5%"),
        ("Selected terminal growth < WACC", f"=DCF!G{R_STG}<WACC!B24"),
        ("主模型 NCI = 1Q26 集團實績比例", f"=ABS(DCF!B{R_GROUP_NCI}-{actual['group_nci_profit_ratio']})<0.00000001"),
        ("28.4% 未套全公司（主模型 NCI < 10%）", f"=AND(DCF!B{R_GROUP_NCI}<10%,ABS(DCF!B{R_GROUP_NCI}-DCF!B{R_USI_FWD})>10%)"),
        ("EMS share × 28.4% = 主模型 NCI（敏感度中心）", f"=ABS(DCF!B{R_EMS_SHARE}*DCF!B{R_USI_FWD}-DCF!B{R_GROUP_NCI})<0.00000001"),
        ("敏感度① selected case 對齊主模型", f"=ABS(CHOOSE(DCF!B{R_SEL},DCF!E{S1_HDR+3},DCF!F{S1_HDR+3},DCF!G{S1_HDR+3})-DCF!B{R_IMP})<0.05"),
        ("敏感度② 中心 Δ=0 對齊主模型", f"=ABS(DCF!E{S2_HDR+3}-DCF!B{R_IMP})<0.05"),
        ("敏感度③ 中心 FX/EMS 對齊主模型", f"=ABS(DCF!E{S3_HDR+3}-DCF!B{R_IMP})<0.05"),
        ("折現因子採 mid-year convention", f"=ABS(DCF!G{R_DF}-1/(1+WACC!B24)^0.5)<0.0001"),
        ("股數每股分母使用 outstanding", f"=ABS(DCF!B{R_SH2}-DCF!B{R_OUT})<0.000001"),
        ("data-lock FX ±3% 出現在敏感度", f"=AND(ABS(DCF!B{S3_HDR+2}-DCF!B{R_FX}*0.97)<0.0001,ABS(DCF!B{S3_HDR+4}-DCF!B{R_FX}*1.03)<0.0001)"),
        ("2Q26 月營收 anchor 約 1,910.6 億", f"=ABS(DCF!B{R_Q2ACT}-191063.522)<0.001"),
    ]
    for index, (label, formula) in enumerate(check_rows, start=3):
        checks.cell(row=index, column=1, value=label)
        checks.cell(row=index, column=2, value=formula)
    all_pass_row = 3 + len(check_rows) + 1
    checks.cell(row=all_pass_row, column=1, value="ALL PASS").font = BOLD
    checks.cell(row=all_pass_row, column=2, value=f"=AND(B3:B{2+len(check_rows)})").font = BOLD
    checks.cell(row=all_pass_row, column=2).fill = PatternFill("solid", fgColor=OUTPUT_BLUE)
    disclosure_row = all_pass_row + 2
    checks.merge_cells(start_row=disclosure_row, start_column=1, end_row=disclosure_row, end_column=5)
    checks.cell(row=disclosure_row, column=1, value=RETAIL_GUARDRAIL)
    checks.cell(row=disclosure_row, column=1).font = BOLD
    checks.cell(row=disclosure_row, column=1).fill = PatternFill("solid", fgColor=PALE_BLUE)
    checks.row_dimensions[disclosure_row].height = 30

    gran = ANALYSIS["granularity"]
    evidence = [
        (3, "2025Q2 FS revenue（百萬元）", gran["income"]["q2_financial_statement_mm"], "FinMind income statement 2025-06-30；候選單季值。"),
        (4, "2025 Apr-Jun 月營收（百萬元）", gran["income"]["apr_jun_monthly_mm"], "FinMind monthly revenue Apr-Jun 2025 加總。"),
        (5, "2025 Jan-Jun 月營收（百萬元）", gran["income"]["jan_jun_monthly_mm"], "FinMind monthly revenue Jan-Jun 2025 加總；用來排除累計制。"),
    ]
    for row, label, value, note in evidence:
        checks.cell(row=row, column=4, value=label)
        blue_input(checks.cell(row=row, column=5), value, note, FMT_MM)
    for offset, value in enumerate(gran["cashflow"]["depreciation_quarters_mm"], start=7):
        checks.cell(row=offset, column=4, value=f"2025 Q{offset-6} 累計折舊（百萬元）")
        blue_input(checks.cell(row=offset, column=5), value, "FinMind cash flow；Q1→Q4 單調上升且 Q4/Q1 > 2.5，實證為累計。", FMT_MM)
    nci_evidence = [
        (13, "1Q26 NCI 稅後利益（百萬元）", actual["q1_nci_profit_mm"], "FinMind 1Q26 income NoncontrollingInterests。"),
        (14, "1Q26 合併稅後利益（百萬元）", actual["q1_net_income_mm"], "FinMind 1Q26 income IncomeAfterTaxes。"),
        (15, "集團 NCI 實績比率", f"=E13/E14", None),
        (16, "環旭 forward NCI（只乘 EMS）", f"=DCF!B{R_USI_FWD}", None),
        (17, "隱含 EMS 價值占比", f"=E15/E16", None),
    ]
    for row, label, value, note in nci_evidence:
        checks.cell(row=row, column=4, value=label)
        cell = checks.cell(row=row, column=5, value=value)
        if isinstance(value, str) and value.startswith("="):
            cell.number_format = FMT_PC
        else:
            blue_input(cell, value, note, FMT_MM)
    checks["D19"] = "NCI POLICY"
    checks["D19"].font = BOLD
    checks["D20"] = "主模型：1Q26 集團 NCI/稅後利益實績約 2.9%。"
    checks["D21"] = "敏感度：環旭 28.4% × EMS 價值占比；禁止套全公司。"
    checks["D22"] = "SPIL：wholly owned，本體不另扣頂層 NCI。"
    box(checks, 1, 1, all_pass_row, 2)
    box(checks, 1, 4, 22, 5)
    box(checks, disclosure_row, 1, disclosure_row, 5)

    # Formula colours: green across sheets, black within sheet.
    for sheet in wb.worksheets:
        for row in sheet.iter_rows():
            for cell in row:
                if isinstance(cell.value, str) and cell.value.startswith("="):
                    cell.font = GREEN if "!" in cell.value else BLACK
    checks.cell(row=all_pass_row, column=2).font = Font(bold=True, color="000000")
    for sheet in wb.worksheets:
        sheet.sheet_properties.pageSetUpPr.fitToPage = True
        sheet.page_setup.fitToWidth = 1
        sheet.page_setup.fitToHeight = 0
        sheet.sheet_properties.outlinePr.summaryBelow = True
        for row in sheet.iter_rows():
            for cell in row:
                cell.alignment = Alignment(vertical="center", wrap_text=False)

    ws.auto_filter.ref = f"A{R_FIN_COLS}:K{R_UFCF}"
    ws.print_area = f"A1:K{S4_VALUE}"
    wacc.print_area = "A1:D24"
    checks.cell(row=disclosure_row, column=1).alignment = Alignment(vertical="center", wrap_text=True)
    checks.print_area = f"A1:E{max(disclosure_row,22)}"

    path = OUT / "3711-日月光投控-DCF.xlsx"
    wb.save(path)
    print(f"WROTE {path}")
    return path


if __name__ == "__main__":
    build()
