#!/usr/bin/env python3
"""Build the locked Innolux 3481 DCF workbook (DCF + WACC + Checks)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation


ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[3]
OUT = ROOT.parent / "dcf"
OUT.mkdir(exist_ok=True)
ANALYSIS = json.load((ROOT / "analysis.json").open(encoding="utf-8"))
LOCKED = {entry["key"]: entry for entry in ANALYSIS["data_lock"]["entries"]}
SCENARIOS = ANALYSIS["model_assumptions"]["scenarios"]

AS_OF = ANALYSIS["as_of_label"]
YEARS_H = ["2021A", "2022A", "2023A", "2024A", "2025A"]
YEARS_P = ["2026E", "2027E", "2028E", "2029E", "2030E"]
HC = list("BCDEF")
PC = list("GHIJK")

# DCF row map
R_SEL, R_CASE = 4, 5
R_PX, R_ISS, R_TREAS, R_OUT, R_MCAP = 8, 9, 10, 11, 12
R_CASH, R_DEBT, R_NETCASH, R_PARENT, R_NCI = 13, 14, 15, 16, 17
R_PER, R_PBR, R_FY25REV, R_FY25EBIT = 18, 19, 20, 21
R_Q1REV, R_Q1EBIT, R_TTMREV, R_H1REV, R_H2RUN = 22, 23, 24, 25, 26
R_DIV, R_CAPRED, R_RIVER, R_BASEDA, R_BETA, R_KD = 27, 28, 29, 30, 31, 32
R_RUNOFF, R_LIFE = 33, 34
R_DISP_GROSS, R_DISP_GAIN, R_DISP_BOOK, R_DISP_TAX = 35, 36, 37, 38
R_DISP_CASH, R_DISP_RESERVE, R_DISP_UPLIFT = 39, 40, 41

SCEN_HDRS = {"Bear": 44, "Base": 55, "Bull": 66}
R_SEL_HDR = 78
R_H2MULT, R_SGROW, R_SEBITM, R_SCAPEX = 79, 80, 81, 82
R_SNWC, R_STAX, R_SHAIR, R_STG = 83, 84, 85, 86

R_FIN_HDR, R_FIN_COLS = 88, 89
R_REV, R_GRW, R_EBIT, R_EBITM = 90, 91, 92, 93
R_EXISTDA, R_COHORT_START, R_DA, R_DAPCT = 94, 95, 100, 101
R_EBITDA, R_EBITDAM, R_TAX, R_NOPAT = 102, 103, 104, 105
R_CAPEX, R_NWC, R_DNWC, R_UFCF = 106, 107, 108, 109

R_VAL_HDR, R_WACC, R_FCFROW, R_PERIOD, R_DF, R_PV = 111, 112, 113, 114, 115, 116
R_TFCF, R_TV, R_PVTV = 118, 119, 120
R_SUMPV, R_SUMTV, R_EV = 122, 123, 124
R_BRIDGE_CASH, R_BRIDGE_NCI, R_BRIDGE_DISP_CASH = 125, 126, 127
R_BRIDGE_RESERVE, R_EQP, R_SH2, R_IMP = 128, 129, 130, 131
R_CUR, R_UPS, R_TVPCT = 132, 133, 134

S1_TITLE, S1_HDR = 137, 138
S2_TITLE, S2_HDR = 146, 147
S3_TITLE, S3_HDR = 155, 156

RF = ANALYSIS["model_assumptions"]["rf"]
ERP = ANALYSIS["model_assumptions"]["erp"]
REQUIRED_SCENARIO_NOTE = ANALYSIS["model_assumptions"]["scenario_note_required_text"]
RETAIL_GUARDRAIL = "本模型為現金流情境分析，不是估值結論；TV 佔比必須與情境值一起閱讀。"

sys.path.insert(0, str(REPO / "research" / "scripts" / "research"))
from deterministic_xlsx import canonicalize_xlsx  # noqa: E402

# Styles
NAVY = "17365D"
PALE_BLUE = "D9EAF7"
PALE_GREY = "F2F2F2"
OUTPUT_BLUE = "BDD7EE"
WHITE = "FFFFFF"
BLUE = Font(color="0000FF")
BLACK = Font(color="000000")
GREEN = Font(color="008000")
BOLD = Font(bold=True)
WHITE_BOLD = Font(color=WHITE, bold=True)
THIN = Side(style="thin", color="A6A6A6")
MEDIUM = Side(style="medium", color="595959")
FMT_MM = '#,##0;[Red](#,##0);-'
FMT_PX = '#,##0.00;[Red](#,##0.00);-'
FMT_PC = '0.0%;[Red](0.0%);-'


def comment(text: str):
    obj = Comment(text, "Codex model-builder")
    obj.width = 460
    obj.height = 190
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
    if not note:
        raise ValueError(f"Blue input {cell.coordinate} requires a source/assumption note")
    cell.value = value
    cell.font = BLUE
    cell.fill = PatternFill("solid", fgColor=PALE_GREY)
    cell.comment = comment(note)
    if number_format:
        cell.number_format = number_format


def scenario_block(ws, name: str, row: int):
    scenario = SCENARIOS[name]
    note = scenario["note"]
    if REQUIRED_SCENARIO_NOTE not in note:
        raise ValueError(f"{name} scenario note is missing required disclosure")
    sec_header(ws, row, f"{name.upper()} CASE 假設", 1, 11)
    ws.cell(row=row + 1, column=1, value="假設").font = BOLD
    for offset, year in enumerate(YEARS_P):
        cell = ws.cell(row=row + 1, column=7 + offset, value=year)
        cell.fill = PatternFill("solid", fgColor=PALE_BLUE)
        cell.font = BOLD
        cell.alignment = Alignment(horizontal="center")

    labels = [
        "2H26 / TTM half-year run-rate 倍數",
        "營收成長率",
        "EBIT margin",
        "Capex（百萬元）",
        "ΔNWC / Δ營收",
        "稅率",
        "處分 completion haircut",
        "Terminal growth",
    ]
    for offset, label in enumerate(labels, start=2):
        ws.cell(row=row + offset, column=1, value=label)

    blue_input(
        ws.cell(row=row + 2, column=7),
        scenario["h2_run_rate_multiplier"],
        note,
        "0.00x",
    )
    for index in range(5):
        col = 7 + index
        blue_input(
            ws.cell(row=row + 3, column=col),
            scenario["revenue_growth"][index],
            note,
            FMT_PC,
        )
        blue_input(
            ws.cell(row=row + 4, column=col),
            scenario["ebit_margin"][index],
            note,
            FMT_PC,
        )
        blue_input(
            ws.cell(row=row + 5, column=col),
            scenario["capex_mm"][index],
            note,
            FMT_MM,
        )
        blue_input(
            ws.cell(row=row + 6, column=col),
            scenario["incremental_nwc_ratio"],
            note,
            FMT_PC,
        )
        blue_input(
            ws.cell(row=row + 7, column=col),
            scenario["tax_rate"],
            note,
            FMT_PC,
        )
    blue_input(
        ws.cell(row=row + 8, column=7),
        scenario["disposal_completion_haircut"],
        note,
        FMT_PC,
    )
    blue_input(
        ws.cell(row=row + 9, column=7),
        scenario["terminal_growth"],
        note,
        FMT_PC,
    )
    ws.merge_cells(start_row=row + 10, start_column=1, end_row=row + 10, end_column=11)
    ws.cell(row=row + 10, column=1, value=note)
    ws.cell(row=row + 10, column=1).font = Font(italic=True, color="666666")
    ws.cell(row=row + 10, column=1).alignment = Alignment(wrap_text=True)
    ws.row_dimensions[row + 10].height = 32
    box(ws, row, 1, row + 10, 11)


def full_dcf_formula(fcf, wacc, terminal_growth, haircut):
    pv_terms = [
        f"({cash})/(1+({wacc}))^{index + 0.5}" for index, cash in enumerate(fcf)
    ]
    terminal = (
        f"(({fcf[-1]})*(1+({terminal_growth}))/(({wacc})-({terminal_growth})))"
        f"/(1+({wacc}))^4.5"
    )
    bridge = (
        f"+$B${R_NETCASH}-$B${R_NCI}+$B${R_DISP_CASH}*({haircut})"
        f"-$B${R_DISP_RESERVE}*({haircut})"
    )
    return f"(({' + '.join(pv_terms)}+{terminal}{bridge})/$B${R_OUT})"


def fcf_expression(revenue, prior_revenue, ebit_margin, da, capex, nwc, tax):
    ebit = f"(({revenue})*({ebit_margin}))"
    nopat = f"(({ebit})-MAX(({ebit})*({tax}),0))"
    return (
        f"({nopat}+({da})-({capex})-(({revenue})-({prior_revenue}))*({nwc}))"
    )


def sensitivity_growth_margin_formula(growth_delta: str, margin_delta: str):
    revenues = [
        f"(${col}${R_REV})*(1+({growth_delta}))^{index}"
        for index, col in enumerate(PC)
    ]
    fcf = []
    for index, col in enumerate(PC):
        prior = f"$F${R_REV}" if index == 0 else revenues[index - 1]
        fcf.append(
            fcf_expression(
                revenues[index],
                prior,
                f"${col}${R_SEBITM}+({margin_delta})",
                f"${col}${R_DA}",
                f"${col}${R_CAPEX}",
                f"${col}${R_SNWC}",
                f"${col}${R_STAX}",
            )
        )
    return full_dcf_formula(
        fcf, f"$B${R_WACC}", f"$G${R_STG}", f"$G${R_SHAIR}"
    )


def sensitivity_capex_haircut_formula(capex_multiplier: str, haircut: str):
    capex = []
    for index, col in enumerate(PC):
        capex.append(
            f"${col}${R_CAPEX}*({capex_multiplier})" if index == 0 else f"${col}${R_CAPEX}"
        )
    depreciation = []
    for year in range(5):
        existing = f"$F${R_DA}*(1-$B${R_RUNOFF})^{year + 1}"
        cohorts = []
        for cohort in range(year + 1):
            factor = "0.5" if cohort == year else "1"
            cohorts.append(f"({capex[cohort]})/$B${R_LIFE}*{factor}")
        depreciation.append(f"({existing}+{' + '.join(cohorts)})")
    fcf = []
    for index, col in enumerate(PC):
        prior = f"$F${R_REV}" if index == 0 else f"${PC[index - 1]}${R_REV}"
        fcf.append(
            fcf_expression(
                f"${col}${R_REV}",
                prior,
                f"${col}${R_SEBITM}",
                depreciation[index],
                capex[index],
                f"${col}${R_SNWC}",
                f"${col}${R_STAX}",
            )
        )
    return full_dcf_formula(fcf, f"$B${R_WACC}", f"$G${R_STG}", haircut)


def build():
    wb = Workbook()
    wb.calculation.fullCalcOnLoad = True
    wb.calculation.forceFullCalc = True
    wb.calculation.calcMode = "auto"
    ws = wb.active
    ws.title = "DCF"
    ws.freeze_panes = "G89"
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 36
    ws.column_dimensions["B"].width = 17
    for col in "CDEFGHIJKL":
        ws.column_dimensions[col].width = 13

    ws["A1"] = "群創光電（3481.TW）DCF 估值模型"
    ws["A1"].font = Font(bold=True, size=16, color=NAVY)
    ws["A2"] = (
        f"建模基準：{AS_OF}｜單位：新台幣百萬元；每股為元｜營運 UFCF 與處分 bridge 分離"
    )
    ws["A2"].font = Font(italic=True, color="666666")
    ws["A4"] = "情境選擇（1=Bear / 2=Base / 3=Bull）"
    blue_input(
        ws["B4"],
        2,
        "輸入 1、2 或 3；CHOOSE 會切換整本模型及三張 5×5 敏感度表。",
        "0",
    )
    validation = DataValidation(type="whole", operator="between", formula1="1", formula2="3")
    validation.error = "請輸入 1、2 或 3"
    validation.errorTitle = "情境值無效"
    ws.add_data_validation(validation)
    validation.add(ws["B4"])
    ws["A5"] = "目前情境"
    ws["B5"] = '=CHOOSE($B$4,"Bear","Base","Bull")'
    ws["B5"].font = BOLD

    sec_header(ws, 7, "DATA-LOCK、歷史錨點與處分 bridge", 1, 11)
    market = ANALYSIS["market"]
    balance = ANALYSIS["balance_mm"]
    actual = ANALYSIS["actual_2026"]
    disposal = ANALYSIS["disposal_bridge_mm"]
    hist = ANALYSIS["historical"]
    issued_mm = market["issued_shares"] / 1_000_000
    treasury_mm = market["treasury_shares"] / 1_000_000
    outstanding_mm = market["outstanding_shares"] / 1_000_000
    inputs = [
        (R_PX, "現價（元）", market["locked_price"], FMT_PX, "data-lock price_close；TWSE STOCK_DAY，2026-07-21（星期二）。"),
        (R_ISS, "已發行普通股（百萬股）", issued_mm, "#,##0.000000", "data-lock shares_outstanding；名稱雖寫 outstanding，來源實為已發行普通股 7,989,197,337 股。"),
        (R_TREAS, "庫藏股（百萬股）", treasury_mm, "#,##0.000000", "FinMind 2026-03-31（星期二）資產負債表：母子公司持有母公司庫藏股 4,072,200 股。"),
        (R_OUT, "流通股數（百萬股）", f"=B{R_ISS}-B{R_TREAS}", "#,##0.000000", None),
        (R_MCAP, "股權市值（百萬元）", f"=B{R_PX}*B{R_OUT}", FMT_MM, None),
        (R_CASH, "現金（百萬元）", balance["cash"], FMT_MM, "FinMind 資產負債表 CashAndCashEquivalents，2026-03-31（星期二）。"),
        (R_DEBT, "有息負債（百萬元）", balance["total_debt"], FMT_MM, "FinMind 2026-03-31（星期二）：短借＋長借＋應付公司債（本期無應付公司債列值）。"),
        (R_NETCASH, "淨現金（百萬元）", f"=B{R_CASH}-B{R_DEBT}", FMT_MM, None),
        (R_PARENT, "歸母權益（百萬元）", balance["parent_equity"], FMT_MM, "data-lock equity_parent_2026q1；FinMind 2026-03-31（星期二），只展示不進 DCF bridge。"),
        (R_NCI, "NCI 帳面值（百萬元）", balance["nci_book"], FMT_MM, "FinMind 2026-03-31（星期二）NoncontrollingInterests；CarUX 未拆 SOTP，帳面值僅為 bridge proxy。"),
        (R_PER, "TWSE 本益比（倍）", market["per"], "0.00x", "data-lock per_twse；TWSE BWIBBU，2026-07-21（星期二）；C043 媒體 EPS 2.47 不採用。"),
        (R_PBR, "TWSE 股價淨值比（倍）", market["pbr"], "0.00x", "data-lock pbr_twse；TWSE BWIBBU，2026-07-21（星期二）。"),
        (R_FY25REV, "2025 營收（百萬元）", hist["income_mm"]["Revenue"]["2025"], FMT_MM, "data-lock fy2025_revenue；FinMind 損益表單季四季加總，截至 2025-12-31（星期三）。"),
        (R_FY25EBIT, "2025 營業利益（百萬元）", hist["income_mm"]["OperatingIncome"]["2025"], FMT_MM, "data-lock fy2025_operating_income；FinMind 損益表單季四季加總，截至 2025-12-31（星期三）。"),
        (R_Q1REV, "2026Q1 營收（百萬元）", actual["q1_revenue_mm"], FMT_MM, "FinMind 單季損益表，2026-03-31（星期二）。"),
        (R_Q1EBIT, "2026Q1 營業利益（百萬元）", actual["q1_operating_income_mm"], FMT_MM, "data-lock q1_2026_operating_income；FinMind 單季損益表，2026-03-31（星期二）。"),
        (R_TTMREV, "TTM 月營收（百萬元）", actual["ttm_revenue_mm"], FMT_MM, "data-lock ttm_revenue；FinMind 2025-07 至 2026-06 月營收加總，截至 2026-06-30（星期二）。"),
        (R_H1REV, "2026H1 月營收（百萬元）", actual["h1_revenue_mm"], FMT_MM, "FinMind 2026 年 1-6 月月營收加總，截至 2026-06-30（星期二）。"),
        (R_H2RUN, "H2 近 12 月 run-rate（百萬元）", actual["h2_ttm_run_rate_mm"], FMT_MM, "TTM 月營收除以 2；模型 run-rate，不是公司指引。"),
        (R_DIV, "2026 現金股利（元/股）", LOCKED["dividend_2026"]["value"], FMT_PX, "data-lock dividend_2026；除息 2026-06-11（星期四），只展示不進 DCF。"),
        (R_CAPRED, "現金減資次數", LOCKED["capreduction_history"]["value"], "0", "data-lock capreduction_history；截至 2024-08-26（星期一）共三次，只展示。"),
        (R_RIVER, "河流帶現值 P/S（市值口徑）", LOCKED["river_band_mktcap"]["value"], "0.000x", "data-lock river_band_mktcap；2026-07-21（星期二）現值，只展示不進 DCF。"),
        (R_BASEDA, "2025 D&A（百萬元）", hist["cashflow_mm"]["D&A"]["2025"], FMT_MM, "FinMind 累計現金流量表：Depreciation + AmortizationExpense，截至 2025-12-31（星期三）。"),
        (R_BETA, "Beta（3 年週報酬 vs TAIEX）", market["beta"], "0.000", f"FinMind 價格週末對齊；{market['beta_weeks']} 筆週報酬，{market['beta_first_date_label']} 至 {market['beta_last_date_label']}；未調整股利/現金減資。"),
        (R_KD, "稅前負債成本", market["pretax_cost_of_debt"], FMT_PC, "TTM 利息費用 ÷ 2025Q4/2026Q1 平均有息負債；帳面 proxy，非債券即時殖利率。"),
        (R_RUNOFF, "既有 D&A 年衰減", ANALYSIS["model_assumptions"]["existing_da_runoff"], FMT_PC, "[ASSUMPTION] 既有折舊攤銷每年衰減 8%；未經公司驗證之情境假設。"),
        (R_LIFE, "新 capex 折舊年限（年）", ANALYSIS["model_assumptions"]["new_capex_asset_life_years"], "0.0", "[ASSUMPTION] 新 capex 直線折舊 8 年、首年半年度；未經公司驗證之情境假設。"),
        (R_DISP_GROSS, "2026 三案交易總價（百萬元）", disposal["gross_consideration"], FMT_MM, "C012/C013/C014：63.25＋148.5＋8.8 億元；三案截至 2026-07-21（星期二）均為 definitive、未見完成公告。"),
        (R_DISP_GAIN, "預計稅前處分利益（百萬元）", disposal["expected_pretax_gain"], FMT_MM, "C042：58＋133＋6.59 億元；預計、稅前、扣費前、完成前，不是 EPS。"),
        (R_DISP_BOOK, "推算帳面值／double-count reserve", disposal["implied_carrying_value_reserve"], FMT_MM, "交易總價減預計處分利益；因營運/資產邊界未驗，bridge 保守扣回，未經公司驗證。"),
        (R_DISP_TAX, "處分利益稅率假設", disposal["assumed_tax_rate"], FMT_PC, "[ASSUMPTION] 20% 粗估；未經公司驗證之情境假設。"),
        (R_DISP_CASH, "估計稅後處分現金（百萬元）", f"=B{R_DISP_GROSS}-B{R_DISP_GAIN}*B{R_DISP_TAX}", FMT_MM, None),
        (R_DISP_RESERVE, "(−) 帳面值／double-count reserve", f"=B{R_DISP_BOOK}", FMT_MM, None),
        (R_DISP_UPLIFT, "稅後權益增益（百萬元）", f"=B{R_DISP_CASH}-B{R_DISP_RESERVE}", FMT_MM, None),
    ]
    for row, label, value, number_format, note in inputs:
        ws.cell(row=row, column=1, value=label)
        cell = ws.cell(row=row, column=2)
        if isinstance(value, str) and value.startswith("="):
            cell.value = value
            cell.number_format = number_format
        else:
            blue_input(cell, value, note, number_format)
    box(ws, 7, 1, R_DISP_UPLIFT, 11)

    for name, row in SCEN_HDRS.items():
        scenario_block(ws, name, row)

    sec_header(ws, R_SEL_HDR, "SELECTED CASE（CHOOSE 彙整）", 1, 11)
    selected_labels = [
        "2H26 / TTM half-year run-rate 倍數",
        "營收成長率",
        "EBIT margin",
        "Capex（百萬元）",
        "ΔNWC / Δ營收",
        "稅率",
        "處分 completion haircut",
        "Terminal growth",
    ]
    selected_rows = [R_H2MULT, R_SGROW, R_SEBITM, R_SCAPEX, R_SNWC, R_STAX, R_SHAIR, R_STG]
    for offset, (label, row) in enumerate(zip(selected_labels, selected_rows), start=2):
        ws.cell(row=row, column=1, value=label)
        cols = ["G"] if row in (R_H2MULT, R_SHAIR, R_STG) else PC
        for col in cols:
            refs = [f"{col}{SCEN_HDRS[name] + offset}" for name in ["Bear", "Base", "Bull"]]
            ws[f"{col}{row}"] = f"=CHOOSE($B${R_SEL},{','.join(refs)})"
            ws[f"{col}{row}"].number_format = (
                "0.00x" if row == R_H2MULT else (FMT_MM if row == R_SCAPEX else FMT_PC)
            )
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
        R_EBIT: "EBIT／營業利益",
        R_EBITM: "  EBIT margin",
        R_EXISTDA: "D&A：既有資產",
        R_DA: "D&A 合計",
        R_DAPCT: "  D&A / 營收",
        R_EBITDA: "EBITDA（EBIT + D&A）",
        R_EBITDAM: "  EBITDA margin（折返）",
        R_TAX: "所得稅",
        R_NOPAT: "NOPAT",
        R_CAPEX: "Capex",
        R_NWC: "Operating NWC",
        R_DNWC: "ΔNWC 現金流效果",
        R_UFCF: "Unlevered FCF",
    }
    for index in range(5):
        labels[R_COHORT_START + index] = f"  {2026 + index} capex cohort 折舊"
    for row, label in labels.items():
        ws.cell(row=row, column=1, value=label)

    for index, year in enumerate(range(2021, 2026)):
        col = HC[index]
        revenue = hist["income_mm"]["Revenue"][str(year)]
        ebit = hist["income_mm"]["OperatingIncome"][str(year)]
        da = hist["cashflow_mm"]["D&A"][str(year)]
        capex = hist["cashflow_mm"]["Capex"][str(year)]
        nwc = hist["operating_nwc_mm"][str(year)]
        notes = {
            R_REV: "FinMind 損益表；已實證為單季，年度值為四季加總。",
            R_EBIT: "FinMind OperatingIncome；單季四季加總。",
            R_DA: "FinMind 現金流量表；累計制取 Q4，折舊＋攤銷。",
            R_CAPEX: "FinMind 現金流量表 PropertyAndPlantAndEquipment；累計制取 Q4 並轉正現金流出。",
            R_NWC: "Operating NWC = 流動資產扣現金/流動金融資產 − 流動負債扣短借/流動金融負債/當期稅負。",
        }
        for row, value in [(R_REV, revenue), (R_EBIT, ebit), (R_DA, da), (R_CAPEX, capex), (R_NWC, nwc)]:
            blue_input(ws[f"{col}{row}"], value, notes[row], FMT_MM)
        ws[f"{col}{R_EBITM}"] = f"={col}{R_EBIT}/{col}{R_REV}"
        ws[f"{col}{R_DAPCT}"] = f"={col}{R_DA}/{col}{R_REV}"
        ws[f"{col}{R_EBITDA}"] = f"={col}{R_EBIT}+{col}{R_DA}"
        ws[f"{col}{R_EBITDAM}"] = f"={col}{R_EBITDA}/{col}{R_REV}"
        for row in [R_EBITM, R_DAPCT, R_EBITDAM]:
            ws[f"{col}{row}"].number_format = FMT_PC
        ws[f"{col}{R_EBITDA}"].number_format = FMT_MM
        if index > 0:
            ws[f"{col}{R_GRW}"] = f"={col}{R_REV}/{HC[index - 1]}{R_REV}-1"
            ws[f"{col}{R_GRW}"].number_format = FMT_PC

    ws[f"G{R_REV}"] = f"=$B${R_H1REV}+$B${R_H2RUN}*$G${R_H2MULT}"
    for index, col in enumerate(PC):
        previous_col = "F" if index == 0 else PC[index - 1]
        if index > 0:
            ws[f"{col}{R_REV}"] = f"={previous_col}{R_REV}*(1+{col}{R_SGROW})"
        ws[f"{col}{R_GRW}"] = f"={col}{R_REV}/{previous_col}{R_REV}-1"
        ws[f"{col}{R_EBIT}"] = f"={col}{R_REV}*{col}{R_SEBITM}"
        ws[f"{col}{R_EBITM}"] = f"={col}{R_EBIT}/{col}{R_REV}"
        ws[f"{col}{R_EXISTDA}"] = f"=$F${R_DA}*(1-$B${R_RUNOFF})^{index + 1}"
        ws[f"{col}{R_CAPEX}"] = f"={col}{R_SCAPEX}"
        for cohort in range(5):
            row = R_COHORT_START + cohort
            if index < cohort:
                ws[f"{col}{row}"] = "=0"
            else:
                cohort_col = PC[cohort]
                factor = 0.5 if index == cohort else 1.0
                ws[f"{col}{row}"] = f"={cohort_col}{R_CAPEX}/$B${R_LIFE}*{factor}"
        ws[f"{col}{R_DA}"] = f"=SUM({col}{R_EXISTDA}:{col}{R_COHORT_START + 4})"
        ws[f"{col}{R_DAPCT}"] = f"={col}{R_DA}/{col}{R_REV}"
        ws[f"{col}{R_EBITDA}"] = f"={col}{R_EBIT}+{col}{R_DA}"
        ws[f"{col}{R_EBITDAM}"] = f"={col}{R_EBITDA}/{col}{R_REV}"
        ws[f"{col}{R_TAX}"] = f"=MAX({col}{R_EBIT}*{col}{R_STAX},0)"
        ws[f"{col}{R_NOPAT}"] = f"={col}{R_EBIT}-{col}{R_TAX}"
        ws[f"{col}{R_DNWC}"] = f"=-({col}{R_REV}-{previous_col}{R_REV})*{col}{R_SNWC}"
        ws[f"{col}{R_NWC}"] = f"={previous_col}{R_NWC}-{col}{R_DNWC}"
        ws[f"{col}{R_UFCF}"] = f"={col}{R_NOPAT}+{col}{R_DA}-{col}{R_CAPEX}+{col}{R_DNWC}"
        for row in [
            R_REV,
            R_EBIT,
            R_EXISTDA,
            *range(R_COHORT_START, R_COHORT_START + 5),
            R_DA,
            R_EBITDA,
            R_TAX,
            R_NOPAT,
            R_CAPEX,
            R_NWC,
            R_DNWC,
            R_UFCF,
        ]:
            ws[f"{col}{row}"].number_format = FMT_MM
        for row in [R_GRW, R_EBITM, R_DAPCT, R_EBITDAM]:
            ws[f"{col}{row}"].number_format = FMT_PC
    for row in [R_EBIT, R_DA, R_EBITDA, R_UFCF]:
        ws.cell(row=row, column=1).font = BOLD
    box(ws, R_FIN_HDR, 1, R_UFCF, 11)

    sec_header(ws, R_VAL_HDR, "DCF 折現與 equity bridge", 1, 11)
    ws[f"A{R_WACC}"] = "WACC（連結 WACC 表）"
    ws[f"B{R_WACC}"] = "=WACC!B24"
    ws[f"B{R_WACC}"].number_format = FMT_PC
    ws[f"A{R_FCFROW}"] = "Unlevered FCF"
    ws[f"A{R_PERIOD}"] = "折現期間（mid-year）"
    ws[f"A{R_DF}"] = "折現因子"
    ws[f"A{R_PV}"] = "PV of FCF"
    for index, col in enumerate(PC):
        ws[f"{col}{R_FCFROW}"] = f"={col}{R_UFCF}"
        ws[f"{col}{R_FCFROW}"].number_format = FMT_MM
        blue_input(
            ws[f"{col}{R_PERIOD}"],
            index + 0.5,
            "Mid-year convention：預測現金流視為年中發生。",
            "0.0",
        )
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
        (R_BRIDGE_CASH, "(+) 2026Q1 淨現金", f"=B{R_NETCASH}", FMT_MM),
        (R_BRIDGE_NCI, "(−) NCI 帳面值", f"=-B{R_NCI}", FMT_MM),
        (R_BRIDGE_DISP_CASH, "(+) 處分淨現金估計 × haircut", f"=B{R_DISP_CASH}*$G${R_SHAIR}", FMT_MM),
        (R_BRIDGE_RESERVE, "(−) 帳面值/double-count reserve × haircut", f"=-B{R_DISP_RESERVE}*$G${R_SHAIR}", FMT_MM),
        (R_EQP, "歸屬母公司權益價值", f"=SUM(B{R_EV}:B{R_BRIDGE_RESERVE})", FMT_MM),
        (R_SH2, "流通股數（百萬股）", f"=B{R_OUT}", "#,##0.000000"),
        (R_IMP, "每股隱含價值（元）", f"=B{R_EQP}/B{R_SH2}", FMT_PX),
        (R_CUR, "現價（元）", f"=B{R_PX}", FMT_PX),
        (R_UPS, "隱含上漲/(下跌)空間", f"=B{R_IMP}/B{R_CUR}-1", FMT_PC),
        (R_TVPCT, "終值現值 / EV", f"=B{R_SUMTV}/B{R_EV}", FMT_PC),
    ]
    for row, label, formula, number_format in summary:
        ws.cell(row=row, column=1, value=label)
        ws.cell(row=row, column=2, value=formula).number_format = number_format
    for row in [R_EV, R_EQP, R_IMP, R_UPS, R_TVPCT]:
        ws.cell(row=row, column=1).font = BOLD
        ws.cell(row=row, column=2).font = BOLD
        ws.cell(row=row, column=2).fill = PatternFill("solid", fgColor=OUTPUT_BLUE)
    box(ws, R_VAL_HDR, 1, R_TVPCT, 11)

    # Sensitivity 1: WACC × terminal growth. Columns map Bear/Base/Bull selected tg.
    sec_header(ws, S1_TITLE, "敏感度①：WACC × Terminal growth（每股價值）", 1, 7)
    ws.cell(row=S1_TITLE, column=1).comment = comment("5×5；terminal growth 固定 0.0%-2.0%，不高於 Bull 2.0%。")
    terminal_grid = [0.0, 0.005, 0.010, 0.015, 0.020]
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
                [f"${forecast_col}${R_FCFROW}" for forecast_col in PC],
                f"$B{row}",
                f"{col}${S1_HDR}",
                f"$G${R_SHAIR}",
            )
            ws.cell(row=row, column=3 + col_index, value=f"={formula}").number_format = FMT_PX
    box(ws, S1_TITLE, 1, S1_HDR + 5, 7)

    # Sensitivity 2: 2027-2030 revenue growth delta × EBIT-margin delta.
    sec_header(ws, S2_TITLE, "敏感度②：2027-30 營收成長 Δ × EBIT margin Δ（每股價值）", 1, 7)
    ws.cell(row=S2_TITLE, column=1).comment = comment("5×5；中心 Δ=0 獨立重算 revenue→EBIT→NOPAT→UFCF→DCF，應對齊主模型。")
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
            formula = sensitivity_growth_margin_formula(f"$B{row}", f"{col}${S2_HDR}")
            ws.cell(row=row, column=3 + col_index, value=f"={formula}").number_format = FMT_PX
    box(ws, S2_TITLE, 1, S2_HDR + 5, 7)

    # Sensitivity 3: 2026 capex multiplier × disposal completion haircut.
    sec_header(ws, S3_TITLE, "敏感度③：2026 Capex 倍數 × 處分 completion haircut（每股價值）", 1, 7)
    ws.cell(row=S3_TITLE, column=1).comment = comment("5×5；Capex 只改 2026 並重算其 D&A cohort；haircut 欄 50%/70%/90%/95%/100%，分別涵蓋 Bear/Base/Bull。")
    haircut_grid = [0.50, 0.70, 0.90, 0.95, 1.00]
    for index, value in enumerate(haircut_grid):
        cell = ws.cell(row=S3_HDR, column=3 + index, value=f"={value}")
        cell.number_format = FMT_PC
        cell.fill = PatternFill("solid", fgColor=PALE_BLUE)
        cell.font = BOLD
    capex_multipliers = [0.80, 0.90, 1.00, 1.10, 1.20]
    for row_index, value in enumerate(capex_multipliers):
        row = S3_HDR + 1 + row_index
        ws.cell(row=row, column=2, value=f"={value}").number_format = "0.00x"
        ws.cell(row=row, column=2).fill = PatternFill("solid", fgColor=PALE_BLUE)
        for col_index in range(5):
            col = get_column_letter(3 + col_index)
            formula = sensitivity_capex_haircut_formula(f"$B{row}", f"{col}${S3_HDR}")
            ws.cell(row=row, column=3 + col_index, value=f"={formula}").number_format = FMT_PX
    box(ws, S3_TITLE, 1, S3_HDR + 5, 7)
    for coord in [f"E{S1_HDR + 3}", f"E{S2_HDR + 3}", f"E{S3_HDR + 3}"]:
        ws[coord].fill = PatternFill("solid", fgColor=OUTPUT_BLUE)
        ws[coord].font = BOLD

    # WACC sheet
    wacc = wb.create_sheet("WACC")
    wacc.sheet_view.showGridLines = False
    wacc.freeze_panes = "A3"
    wacc.column_dimensions["A"].width = 60
    wacc.column_dimensions["B"].width = 18
    wacc.column_dimensions["C"].width = 30
    sec_header(wacc, 1, "群創光電（3481）WACC · CAPM", 1, 4)
    wacc_rows = [
        (3, "COST OF EQUITY", None, None, None),
        (4, "無風險利率 Rf（wafer 研究慣例，非當日市場值）", RF, FMT_PC, "1.55% 沿用 wafer 研究慣例，未刷新 2026-07-21（星期二）台灣 10 年期公債殖利率。"),
        (5, "Beta（3 年週報酬 vs TAIEX）", market["beta"], "0.000", f"FinMind 對齊週末價格；{market['beta_weeks']} 筆，{market['beta_first_date_label']} 至 {market['beta_last_date_label']}；價格報酬未調整股利/現金減資。"),
        (6, "Equity risk premium", ERP, FMT_PC, "ERP 5.5%；沿用 wafer 研究慣例，未即時驗證之模型假設。"),
        (7, "Cost of equity (CAPM)", "=B4+B5*B6", FMT_PC, None),
        (9, "COST OF DEBT", None, None, None),
        (10, "稅前負債成本", market["pretax_cost_of_debt"], FMT_PC, "TTM interest expense ÷ 2025Q4/2026Q1 平均有息負債；帳面 proxy。"),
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
    for row, label, value, number_format, note in wacc_rows:
        wacc.cell(row=row, column=1, value=label)
        if value is None:
            wacc.cell(row=row, column=1).font = BOLD
            wacc.cell(row=row, column=1).fill = PatternFill("solid", fgColor=PALE_BLUE)
            wacc.cell(row=row, column=2).fill = PatternFill("solid", fgColor=PALE_BLUE)
        elif isinstance(value, str) and value.startswith("="):
            wacc.cell(row=row, column=2, value=value).number_format = number_format
        else:
            blue_input(wacc.cell(row=row, column=2), value, note, number_format)
    wacc["B24"].font = BOLD
    wacc["B24"].fill = PatternFill("solid", fgColor=OUTPUT_BLUE)
    box(wacc, 3, 1, 24, 4)

    # Checks sheet
    checks = wb.create_sheet("Checks")
    checks.sheet_view.showGridLines = False
    checks.freeze_panes = "A3"
    checks.column_dimensions["A"].width = 62
    checks.column_dimensions["B"].width = 18
    checks.column_dimensions["D"].width = 49
    checks.column_dimensions["E"].width = 18
    sec_header(checks, 1, "模型自檢（B 欄全部應為 TRUE）", 1, 2)
    sec_header(checks, 1, "粒度／data-lock／處分證據", 4, 5)
    check_rows = [
        ("情境 selector 合法", f"=AND(DCF!B{R_SEL}>=1,DCF!B{R_SEL}<=3)"),
        ("流通股數 = issued − treasury", f"=ABS(DCF!B{R_OUT}-(DCF!B{R_ISS}-DCF!B{R_TREAS}))<0.000001"),
        ("淨現金 = cash − debt", f"=ABS(DCF!B{R_NETCASH}-(DCF!B{R_CASH}-DCF!B{R_DEBT}))<0.01"),
        ("處分稅後權益增益 = 稅後現金 − reserve", f"=ABS(DCF!B{R_DISP_UPLIFT}-(DCF!B{R_DISP_CASH}-DCF!B{R_DISP_RESERVE}))<0.01"),
        ("EV = 預測期 PV + 終值 PV", f"=ABS(DCF!B{R_EV}-(DCF!B{R_SUMPV}+DCF!B{R_SUMTV}))<0.01"),
        ("Equity bridge 加淨現金、扣 NCI、分列處分 cash/reserve", f"=ABS(DCF!B{R_EQP}-(DCF!B{R_EV}+DCF!B{R_NETCASH}-DCF!B{R_NCI}+(DCF!B{R_DISP_CASH}-DCF!B{R_DISP_RESERVE})*DCF!G{R_SHAIR}))<0.01"),
        ("2026 revenue = H1 actual + H2 run-rate × multiplier", f"=ABS(DCF!G{R_REV}-(DCF!B{R_H1REV}+DCF!B{R_H2RUN}*DCF!G{R_H2MULT}))<0.01"),
        ("FCF = NOPAT + D&A − capex + ΔNWC cash effect", f"=ABS(DCF!G{R_UFCF}-(DCF!G{R_NOPAT}+DCF!G{R_DA}-DCF!G{R_CAPEX}+DCF!G{R_DNWC}))<0.01"),
        ("D&A bridge 涵蓋 5 個 capex cohorts", f"=AND(DCF!H{R_COHORT_START}>0,DCF!I{R_COHORT_START+1}>0,DCF!J{R_COHORT_START+2}>0,DCF!K{R_COHORT_START+4}>0)"),
        ("2026 capex 情境 = 110/130/160 億", f"=AND(DCF!G{SCEN_HDRS['Bear']+5}=11000,DCF!G{SCEN_HDRS['Base']+5}=13000,DCF!G{SCEN_HDRS['Bull']+5}=16000)"),
        ("Terminal growth 情境 = 0%/1%/2%", f"=AND(DCF!G{SCEN_HDRS['Bear']+9}=0,DCF!G{SCEN_HDRS['Base']+9}=1%,DCF!G{SCEN_HDRS['Bull']+9}=2%)"),
        ("Selected terminal growth < WACC", f"=DCF!G{R_STG}<WACC!B24"),
        ("敏感度① selected tg/WACC 對齊主模型", f"=ABS(CHOOSE(DCF!B{R_SEL},DCF!C{S1_HDR+3},DCF!E{S1_HDR+3},DCF!G{S1_HDR+3})-DCF!B{R_IMP})<0.05"),
        ("敏感度② 中心 Δ=0 對齊主模型", f"=ABS(DCF!E{S2_HDR+3}-DCF!B{R_IMP})<0.05"),
        ("敏感度③ selected haircut / capex 1.0x 對齊主模型", f"=ABS(CHOOSE(DCF!B{R_SEL},DCF!C{S3_HDR+3},DCF!E{S3_HDR+3},DCF!G{S3_HDR+3})-DCF!B{R_IMP})<0.05"),
        ("折現因子採 mid-year convention", f"=ABS(DCF!G{R_DF}-1/(1+WACC!B24)^0.5)<0.0001"),
        ("每股分母使用 issued − treasury", f"=ABS(DCF!B{R_SH2}-(DCF!B{R_ISS}-DCF!B{R_TREAS}))<0.000001"),
        ("C043 媒體 EPS 2.47 未進 DCF", f"=ABS(DCF!B{R_DISP_UPLIFT}-15807.2)<0.01"),
        ("TV 佔比已明列", f"=AND(DCF!B{R_TVPCT}>0,DCF!B{R_TVPCT}<2)"),
    ]
    for index, (label, formula) in enumerate(check_rows, start=3):
        checks.cell(row=index, column=1, value=label)
        checks.cell(row=index, column=2, value=formula)
    all_pass_row = 3 + len(check_rows) + 1
    checks.cell(row=all_pass_row, column=1, value="ALL PASS").font = BOLD
    checks.cell(row=all_pass_row, column=2, value=f"=AND(B3:B{2 + len(check_rows)})").font = BOLD
    checks.cell(row=all_pass_row, column=2).fill = PatternFill("solid", fgColor=OUTPUT_BLUE)
    disclosure_row = all_pass_row + 2
    checks.merge_cells(start_row=disclosure_row, start_column=1, end_row=disclosure_row, end_column=5)
    checks.cell(row=disclosure_row, column=1, value=RETAIL_GUARDRAIL)
    checks.cell(row=disclosure_row, column=1).font = BOLD
    checks.cell(row=disclosure_row, column=1).fill = PatternFill("solid", fgColor=PALE_BLUE)
    checks.row_dimensions[disclosure_row].height = 30

    granularity = ANALYSIS["granularity"]
    evidence = [
        (3, "2025Q2 FS revenue（百萬元）", granularity["income"]["q2_financial_statement_mm"], "FinMind income statement 2025-06-30（星期一）；候選單季值。"),
        (4, "2025 Apr-Jun 月營收（百萬元）", granularity["income"]["apr_jun_monthly_mm"], "FinMind 月營收 2025 年 4-6 月加總；與 Q2 FS 差 0.001 百萬元。"),
        (5, "2025 Jan-Jun 月營收（百萬元）", granularity["income"]["jan_jun_monthly_mm"], "FinMind 月營收 2025 年 1-6 月加總；用來排除累計制。"),
        (12, "data-lock TTM revenue（百萬元）", LOCKED["ttm_revenue"]["value"] / 1_000_000, "data-lock ttm_revenue，截至 2026-06-30（星期二）。"),
        (13, "data-lock net cash（百萬元）", LOCKED["net_cash_2026q1"]["value"] / 1_000_000, "data-lock net_cash_2026q1，截至 2026-03-31（星期二）；鎖值四捨五入。"),
        (14, "C042 預計稅前處分利益（百萬元）", disposal["expected_pretax_gain"], "C042：三案預計、稅前、扣費前、完成前。"),
        (15, "C043 媒體 EPS", 2.47, "C043 not-adopted；只作辨識，不進公式。"),
    ]
    for row, label, value, note in evidence:
        checks.cell(row=row, column=4, value=label)
        blue_input(checks.cell(row=row, column=5), value, note, FMT_MM)
    for offset, value in enumerate(granularity["cashflow"]["depreciation_quarters_mm"], start=7):
        checks.cell(row=offset, column=4, value=f"2025 Q{offset - 6} 累計折舊（百萬元）")
        blue_input(
            checks.cell(row=offset, column=5),
            value,
            "FinMind cash flow；Q1→Q4 單調上升且 Q4/Q1 > 2.5，實證為累計。",
            FMT_MM,
        )
    checks["D17"] = "BRIDGE POLICY"
    checks["D17"].font = BOLD
    checks["D18"] = "三筆 2026 處分與營運 UFCF 分離；C011 已認列不再加。"
    checks["D19"] = "gross cash 與 carrying-value reserve 分列，避免把 197.59 億叫淨現金。"
    checks["D20"] = "CarUX 不做 SOTP；NCI 用 2026Q1 帳面值 proxy，均列未驗。"
    box(checks, 1, 1, all_pass_row, 2)
    box(checks, 1, 4, 20, 5)
    box(checks, disclosure_row, 1, disclosure_row, 5)

    # Formula colours: green for cross-sheet links, black for same-sheet formulas.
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
        for row in sheet.iter_rows():
            for cell in row:
                if cell.alignment.wrap_text is None:
                    cell.alignment = Alignment(vertical="center", wrap_text=False)

    ws.auto_filter.ref = f"A{R_FIN_COLS}:K{R_UFCF}"
    ws.print_area = f"A1:K{S3_HDR + 5}"
    wacc.print_area = "A1:D24"
    checks.cell(row=disclosure_row, column=1).alignment = Alignment(vertical="center", wrap_text=True)
    checks.print_area = f"A1:E{max(disclosure_row, 20)}"

    path = OUT / "3481-群創-DCF.xlsx"
    wb.save(path)
    canonicalize_xlsx(path)
    print(f"WROTE {path}")
    return path


if __name__ == "__main__":
    build()
