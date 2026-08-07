#!/usr/bin/env python3
"""矽晶圓四檔 DCF workbook 產生器（model-builder skill 規格）
- 全活公式（藍=輸入、黑=公式、綠=跨表連結）
- Bear/Base/Bull 情境塊 + case selector + CHOOSE 彙整列
- 三張 5×5 敏感度表（每格完整 DCF 重算公式）
- 每個 hardcode 都有來源 cell comment
"""

# Legacy fixture：預設拒絕執行；這段必須在任何 import-time I/O 前。
import os as _os  # noqa: E402
import sys as _sys  # noqa: E402

_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
import _archived  # noqa: E402

_archived.refuse_unless_opted_in(_os.path.basename(__file__))
import json, os
from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Font, PatternFill, Border, Side, Alignment
from openpyxl.utils import get_column_letter

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'out')
os.makedirs(OUT, exist_ok=True)
A = json.load(open(os.path.join(ROOT, 'analysis.json')))
AS_OF = A['as_of']
TODAY = '2026-07-19'

# ---- styles ----
BLUE = Font(color='0000FF')
BLUEB = Font(color='0000FF', bold=True)
BLACK = Font(color='000000')
GREEN = Font(color='008000')
HDR_FILL = PatternFill('solid', fgColor='1F4E79')
SUB_FILL = PatternFill('solid', fgColor='D9E1F2')
IN_FILL = PatternFill('solid', fgColor='F2F2F2')
OUT_FILL = PatternFill('solid', fgColor='BDD7EE')
WHITEB = Font(color='FFFFFF', bold=True)
BOLD = Font(bold=True)
THICK = Side(style='medium')
THIN = Side(style='thin')
FMT_MM = '#,##0;(#,##0)'
FMT_PX = '#,##0.00;(#,##0.00)'
FMT_PC = '0.0%'
FMT_X = '0.00'

def C(text):
    c = Comment(text, 'model-builder')
    c.width, c.height = 320, 130
    return c

def box(ws, r1, c1, r2, c2, side=THICK):
    for r in range(r1, r2 + 1):
        for c in range(c1, c2 + 1):
            cell = ws.cell(row=r, column=c)
            b = {}
            if r == r1: b['top'] = side
            if r == r2: b['bottom'] = side
            if c == c1: b['left'] = side
            if c == c2: b['right'] = side
            if b:
                old = cell.border
                cell.border = Border(top=b.get('top', old.top), bottom=b.get('bottom', old.bottom),
                                     left=b.get('left', old.left), right=b.get('right', old.right))

def sec_hdr(ws, row, text, c1=1, c2=12):
    ws.cell(row=row, column=c1, value=text)
    ws.merge_cells(start_row=row, start_column=c1, end_row=row, end_column=c2)
    for c in range(c1, c2 + 1):
        cell = ws.cell(row=row, column=c)
        cell.fill = HDR_FILL
        cell.font = WHITEB

# ---- 每檔 scenario 假設（% 以小數存）----
# 依據：FinMind 歷史 GM/OPM/D&A/Capex 佔營收比、2026 YTD 月營收 YoY、擴產週期位置
CFG = {
 '6488': {
  'nci_pct': 0.0,
  'kd': 0.026, 'kd_note': 'TTM 利息費用 2026Q1 年化 / 平均借款餘額 ≈ 2.6%（FinMind 現金流量表 InterestExpense · 累計制已調整）',
  'scen': {
   'Bear': {'g': [-0.10, 0.00, 0.04, 0.04, 0.03], 'm': [0.10, 0.12, 0.14, 0.16, 0.18],
            'da': 0.15, 'cx': [0.28, 0.24, 0.22, 0.20, 0.18], 'nwc': 0.20, 'tax': 0.22, 'tg': 0.015},
   'Base': {'g': [-0.06, 0.08, 0.12, 0.10, 0.06], 'm': [0.12, 0.16, 0.20, 0.24, 0.26],
            'da': 0.15, 'cx': [0.26, 0.22, 0.19, 0.17, 0.16], 'nwc': 0.20, 'tax': 0.21, 'tg': 0.020},
   'Bull': {'g': [-0.04, 0.15, 0.18, 0.14, 0.08], 'm': [0.13, 0.20, 0.26, 0.30, 0.32],
            'da': 0.15, 'cx': [0.24, 0.20, 0.17, 0.15, 0.14], 'nwc': 0.20, 'tax': 0.21, 'tg': 0.030}},
  'scen_note': ('Base：2026 營收 −6%（YTD 1-6月 −7.6%、H2 落底），2027-2028 上行循環 +8%/+12%，'
                'EBIT 由 TTM 12.8% 回到中循環 26%（2021-23 平均 30.9%、峰值 35.5% 的保守值）；'
                'capex 由擴產高峰 26% 降至 16%（美德新廠完工後維持性水位）。[ASSUMPTION]')},
 '5483': {
  'nci_pct': 0.48,
  'kd': 0.026, 'kd_note': 'TTM 利息費用年化 / 平均借款餘額 ≈ 2.6%（FinMind 現金流量表）',
  'scen': {
   'Bear': {'g': [0.00, 0.02, 0.04, 0.04, 0.03], 'm': [0.11, 0.12, 0.14, 0.16, 0.17],
            'da': 0.14, 'cx': [0.26, 0.22, 0.20, 0.18, 0.16], 'nwc': 0.20, 'tax': 0.22, 'tg': 0.015},
   'Base': {'g': [0.02, 0.07, 0.10, 0.08, 0.05], 'm': [0.13, 0.15, 0.18, 0.20, 0.22],
            'da': 0.14, 'cx': [0.24, 0.20, 0.17, 0.15, 0.14], 'nwc': 0.20, 'tax': 0.21, 'tg': 0.020},
   'Bull': {'g': [0.04, 0.12, 0.15, 0.12, 0.07], 'm': [0.14, 0.18, 0.22, 0.25, 0.27],
            'da': 0.14, 'cx': [0.22, 0.18, 0.15, 0.13, 0.12], 'nwc': 0.20, 'tax': 0.21, 'tg': 0.025}},
  'scen_note': ('Base：合併報表（環球晶併入約佔營收 76%）+ 太陽能/其他事業，2026 +2%（YTD +2.3%），'
                'EBIT 由 TTM 13.0% 回到中循環 22%（2021-23 平均 26.7% 的保守值）。[ASSUMPTION]')},
 '3532': {
  'nci_pct': 0.0,
  'kd': 0.016, 'kd_note': '推算利率 0.5% 偏低（建廠期利息資本化干擾），改用台灣公司債/聯貸行情 1.6% [ASSUMPTION]',
  'scen': {
   'Bear': {'g': [0.08, 0.04, 0.03, 0.03, 0.02], 'm': [0.06, 0.08, 0.10, 0.12, 0.14],
            'da': 0.18, 'cx': [0.14, 0.12, 0.11, 0.10, 0.10], 'nwc': 0.20, 'tax': 0.20, 'tg': 0.015},
   'Base': {'g': [0.14, 0.10, 0.08, 0.06, 0.04], 'm': [0.08, 0.12, 0.16, 0.18, 0.20],
            'da': 0.18, 'cx': [0.12, 0.11, 0.10, 0.10, 0.09], 'nwc': 0.20, 'tax': 0.20, 'tg': 0.020},
   'Bull': {'g': [0.18, 0.15, 0.12, 0.08, 0.06], 'm': [0.10, 0.16, 0.21, 0.25, 0.28],
            'da': 0.18, 'cx': [0.11, 0.10, 0.09, 0.09, 0.08], 'nwc': 0.20, 'tax': 0.20, 'tg': 0.025}},
  'scen_note': ('Base：2026 +14%（YTD +15.8% 四檔中復甦最快），EBIT 由 TTM 4.9% 回到中循環 20%'
                '（2021-23 平均 24.6%、峰值 31.6% 的保守值）；新廠 capex 高峰已過（2023 183億→TTM 21億）。[ASSUMPTION]')},
 '6182': {
  'nci_pct': 0.30,
  'kd': 0.0155, 'kd_note': 'TTM 利息費用年化 / 平均借款餘額 ≈ 1.55%（含上海合晶人民幣借款）',
  'scen': {
   'Bear': {'g': [0.05, 0.03, 0.03, 0.02, 0.02], 'm': [0.04, 0.05, 0.06, 0.08, 0.09],
            'da': 0.19, 'cx': [0.35, 0.28, 0.22, 0.18, 0.15], 'nwc': 0.20, 'tax': 0.23, 'tg': 0.010},
   'Base': {'g': [0.09, 0.08, 0.08, 0.06, 0.04], 'm': [0.06, 0.08, 0.10, 0.12, 0.14],
            'da': 0.19, 'cx': [0.30, 0.24, 0.20, 0.16, 0.14], 'nwc': 0.20, 'tax': 0.22, 'tg': 0.015},
   'Bull': {'g': [0.12, 0.12, 0.12, 0.09, 0.06], 'm': [0.07, 0.11, 0.14, 0.17, 0.20],
            'da': 0.19, 'cx': [0.28, 0.22, 0.18, 0.14, 0.12], 'nwc': 0.20, 'tax': 0.22, 'tg': 0.020}},
  'scen_note': ('Base：2026 +9%（YTD +9.1%），EBIT 由 TTM 5.1% 回到 14%（歷史峰值 26.3%，但 6-8 吋為主'
                '結構性毛利偏弱，取保守中循環）；上海合晶 12 吋擴產 capex 30% 逐年降至 14%。[ASSUMPTION]')},
}

RF, ERP = 0.0155, 0.055
RF_NOTE = '台灣 10 年期公債殖利率約 1.55%（2026-07）[ASSUMPTION，藍字可改]'
ERP_NOTE = '台股股權風險溢酬 5.5%（市場慣用 5.0-6.0%）[ASSUMPTION]'

YEARS_H = ['2021A', '2022A', '2023A', '2024A', '2025A']
YEARS_P = ['FY2026E', 'FY2027E', 'FY2028E', 'FY2029E', 'FY2030E']
HC = list('BCDEF')   # historical cols
PC = list('GHIJK')   # projection cols

# ---- row map（先鎖版位，再寫公式）----
R_SEL, R_CASENAME = 4, 5
R_MKT_HDR = 7
R_PX, R_SH, R_MCAP, R_ND, R_NCI, R_TTMREV = 8, 9, 10, 11, 12, 13
SCEN_HDRS = {'Bear': 15, 'Base': 25, 'Bull': 35}   # header row; +1 col hdr; +2..+8 data
R_SEL_HDR = 45                                      # SELECTED 彙整塊
R_SG, R_SM, R_SDA, R_SCX, R_SNWC, R_STAX, R_STG = 46, 47, 48, 49, 50, 51, 52
R_FIN_HDR, R_FIN_COLS = 54, 55
R_REV, R_GRW, R_EBIT, R_EBITM, R_TAXROW, R_NOPAT = 56, 57, 58, 59, 60, 61
R_FCF_HDR, R_FCF_COLS = 63, 64
R_NOP2, R_DA, R_CX, R_DNWC, R_UFCF = 65, 66, 67, 68, 69
R_VAL_HDR, R_VAL_COLS = 71, 72
R_WACC, R_FCFROW, R_PER, R_DF, R_PV = 72, 73, 74, 75, 76   # B72 = WACC (green)
R_TFCF, R_TV, R_PVTV = 78, 79, 80
R_SUMPV, R_SUMTV, R_EV, R_LND, R_EQT, R_LNCI, R_EQP, R_SH2, R_IMP, R_CUR, R_UPS = \
    82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92
S1_TITLE, S1_HDR = 96, 97      # WACC × 終值成長（98-102 data）
S2_TITLE, S2_HDR = 106, 107    # 均勻營收成長 × EBIT margin（108-112）
S3_TITLE, S3_HDR = 116, 117    # Beta × 無風險利率（118-122）

SCEN_ROW_LABELS = ['營收成長 (%)', 'EBIT Margin (%)', 'D&A (%營收)', 'Capex (%營收)',
                   'ΔNWC (%Δ營收)', '稅率 (%)', '終值成長率 (%)']


def scen_block(ws, name, hdr_row, s, sid):
    sec_hdr(ws, hdr_row, f'{name.upper()} CASE 假設', 1, 11)
    ws.cell(row=hdr_row + 1, column=1, value='假設').font = BOLD
    for j, y in enumerate(YEARS_P):
        c = ws.cell(row=hdr_row + 1, column=7 + j, value=y)
        c.fill = SUB_FILL
        c.font = BOLD
        c.alignment = Alignment(horizontal='center')
    rows = [('g', True), ('m', True), ('da', False), ('cx', True), ('nwc', False), ('tax', False), ('tg', None)]
    for i, (key, per_year) in enumerate(rows):
        r = hdr_row + 2 + i
        ws.cell(row=r, column=1, value=SCEN_ROW_LABELS[i])
        vals = s[key] if per_year else ([s[key]] * 5 if per_year is False else None)
        if key == 'tg':
            cell = ws.cell(row=r, column=7, value=s['tg'])
            cell.font = BLUE
            cell.fill = IN_FILL
            cell.number_format = FMT_PC
            continue
        for j in range(5):
            cell = ws.cell(row=r, column=7 + j, value=vals[j])
            cell.font = BLUE
            cell.fill = IN_FILL
            cell.number_format = FMT_PC
    ws.cell(row=hdr_row + 2, column=7).comment = C(CFG[sid]['scen_note'])
    box(ws, hdr_row, 1, hdr_row + 8, 11)


def pv_chain(wacc_expr, tg_expr, netdebt='$B$11', nci='$B$12', sh='$B$9'):
    """完整 DCF 重算公式（引用模型 FCF 列，替換折現率/終值成長）"""
    return (f'=(SUMPRODUCT($G${R_FCFROW}:$K${R_FCFROW},(1+{wacc_expr})^(-$G${R_PER}:$K${R_PER}))'
            f'+($K${R_FCFROW}*(1+{tg_expr})/({wacc_expr}-{tg_expr}))/(1+{wacc_expr})^$K${R_PER}'
            f'-{netdebt})*(1-{nci})/{sh}')


def delta_dcf(dg, dm):
    """敏感度②：所選情境每年成長率 +dg、每年 EBIT margin +dm 之完整 DCF 重算。
    dg=dm=0 時精確重現基準路徑 → 中心格 = 每股隱含價值。"""
    r0, tax, da, nwc = f'$F${R_REV}', f'$G${R_STAX}', f'$K${R_SDA}', f'$K${R_SNWC}'
    w, tg = f'$B${R_WACC}', f'$G${R_STG}'
    R = {0: r0}
    for t in range(1, 6):
        R[t] = R[t - 1] + f'*(1+${PC[t - 1]}${R_SG}+{dg})'
    def fcf(t):
        cx = f'${PC[t - 1]}${R_SCX}'
        m = f'(${PC[t - 1]}${R_SM}+{dm})'
        return f'({R[t]}*({m}*(1-{tax})+{da}-{cx})-({R[t]}-{R[t - 1]})*{nwc})'
    terms = [f'{fcf(t)}/(1+{w})^{t - 0.5}' for t in range(1, 6)]
    tv = f'({fcf(5)}*(1+{tg})/({w}-{tg}))/(1+{w})^4.5'
    return '=(' + '+'.join(terms) + f'+{tv}-$B$11)*(1-$B$12)/$B$9'


def build_dcf(sid):
    d = A['stocks'][sid]
    cfg = CFG[sid]
    name = d['name']
    wb = Workbook()
    ws = wb.active
    ws.title = 'DCF'

    ws.column_dimensions['A'].width = 26
    for col in 'BCDEFGHIJKL':
        ws.column_dimensions[col].width = 12.5

    # Section 1: header
    ws['A1'] = f'{name}（{sid}.TW）DCF 估值模型'
    ws['A1'].font = Font(bold=True, size=14)
    ws['A2'] = f'Ticker: {sid} | 建模日: {TODAY} | 市場資料截至: {AS_OF} | 單位: 新台幣百萬元（每股/股價為元）'
    ws.cell(row=R_SEL, column=1, value='情境選擇 (1=Bear 2=Base 3=Bull)')
    sel = ws.cell(row=R_SEL, column=2, value=2)
    sel.font = BLUEB
    sel.fill = IN_FILL
    sel.comment = C('輸入 1/2/3 切換情境；全模型（含敏感度表）即時重算')
    ws.cell(row=R_CASENAME, column=1, value='目前情境')
    ws.cell(row=R_CASENAME, column=2, value='=IF($B$4=1,"Bear",IF($B$4=2,"Base","Bull"))').font = BOLD

    # Section 2: market data
    sec_hdr(ws, R_MKT_HDR, 'MARKET DATA & KEY INPUTS', 1, 11)
    lb = A['stocks'][sid]
    md = [
        (R_PX, '現價 (元)', d['price_asof']['close'], FMT_PX,
         f"Source: FinMind TaiwanStockPrice, {d['price_asof']['date']} 收盤（最近完整交易日）"),
        (R_SH, '流通股數 (百萬股)', d['shares_mm'], FMT_MM,
         'Source: FinMind TaiwanStockBalanceSheet 2026-03-31 OrdinaryShare（普通股股本）/ 面額10元'),
        (R_MCAP, '市值 (百萬元)', f'=B{R_PX}*B{R_SH}', FMT_MM, None),
        (R_ND, '淨負債 (百萬元)', round(d['balance_mm']['2026-03-31']['net_debt'], 0), FMT_MM,
         'Source: FinMind TaiwanStockBalanceSheet 2026-03-31：短期借款+長期借款+應付公司債−現金及約當現金'),
        (R_NCI, '少數股權價值占比', cfg['nci_pct'], FMT_PC,
         ('[ASSUMPTION] 合併權益價值中歸屬少數股東的比例。'
          + ('中美晶持環球晶 46.64%（2025 年報/董監持股 46.96% 實查）→ 53.4%×87% ≈ 46%，另含宏捷科/台特化等子公司少數股權 → 48%。可改。' if sid == '5483'
             else '主要為上海合晶（科創板掛牌）少數股東權益，帳面 NCI 109億 vs 母公司權益 153億。可改。' if sid == '6182'
             else '本公司 NCI ≈ 0。'))),
        (R_TTMREV, 'TTM 營收 (百萬元·參考)', round(d['income_mm']['Revenue']['TTM'], 0), FMT_MM,
         'Source: FinMind TaiwanStockFinancialStatements 2025Q2-2026Q1 單季加總'),
    ]
    for r, label, val, fmt, note in md:
        ws.cell(row=r, column=1, value=label)
        cell = ws.cell(row=r, column=2, value=val)
        cell.number_format = fmt
        if isinstance(val, str) and val.startswith('='):
            cell.font = BLACK
        else:
            cell.font = BLUE
            cell.fill = IN_FILL
            cell.comment = C(note)
    box(ws, R_MKT_HDR, 1, R_TTMREV, 11)

    # Section 3: scenario blocks
    for nm, hr in SCEN_HDRS.items():
        scen_block(ws, nm, hr, cfg['scen'][nm], sid)

    # SELECTED consolidation rows（CHOOSE 彙整列）
    sec_hdr(ws, R_SEL_HDR, 'SELECTED CASE（彙整列 — 依情境選擇自動切換）', 1, 11)
    for i, label in enumerate(SCEN_ROW_LABELS):
        r = R_SG + i
        ws.cell(row=r, column=1, value=label)
        cols = ['G'] if i == 6 else PC
        for col in cols:
            src = [f'{col}{SCEN_HDRS[n] + 2 + i}' for n in ['Bear', 'Base', 'Bull']]
            cell = ws[f'{col}{r}']
            cell.value = f'=CHOOSE($B${R_SEL},{src[0]},{src[1]},{src[2]})'
            cell.number_format = FMT_PC
    box(ws, R_SEL_HDR, 1, R_STG, 11)

    # Section 4: historical & projected P&L
    sec_hdr(ws, R_FIN_HDR, '歷史與預測損益（百萬元）', 1, 11)
    ws.cell(row=R_FIN_COLS, column=1, value='年度')
    for j, y in enumerate(YEARS_H + YEARS_P):
        c = ws.cell(row=R_FIN_COLS, column=2 + j, value=y)
        c.fill = SUB_FILL
        c.font = BOLD
        c.alignment = Alignment(horizontal='center')
    inc = d['income_mm']
    hist_years = [2021, 2022, 2023, 2024, 2025]
    ws.cell(row=R_REV, column=1, value='營收')
    ws.cell(row=R_GRW, column=1, value='  成長率 %')
    ws.cell(row=R_EBIT, column=1, value='EBIT（營業利益）')
    ws.cell(row=R_EBITM, column=1, value='  EBIT margin %')
    ws.cell(row=R_TAXROW, column=1, value='所得稅（推算）')
    ws.cell(row=R_NOPAT, column=1, value='NOPAT')
    for j, y in enumerate(hist_years):
        col = HC[j]
        c1 = ws[f'{col}{R_REV}']
        c1.value = round(inc['Revenue'][str(y)], 0)
        c1.font = BLUE
        c1.fill = IN_FILL
        c1.number_format = FMT_MM
        if j == 0:
            c1.comment = C('Source: FinMind TaiwanStockFinancialStatements 單季加總（2024 年與月營收合計 ratio 1.000 交叉驗證）')
        c2 = ws[f'{col}{R_EBIT}']
        c2.value = round(inc['OperatingIncome'][str(y)], 0)
        c2.font = BLUE
        c2.fill = IN_FILL
        c2.number_format = FMT_MM
        if j == 0:
            c2.comment = C('Source: FinMind TaiwanStockFinancialStatements OperatingIncome')
    for j, col in enumerate(PC):
        prev = (HC + PC)[4 + j]
        ws[f'{col}{R_REV}'] = f'={prev}{R_REV}*(1+{col}{R_SG})'
        ws[f'{col}{R_REV}'].number_format = FMT_MM
        ws[f'{col}{R_EBIT}'] = f'={col}{R_REV}*{col}{R_SM}'
        ws[f'{col}{R_EBIT}'].number_format = FMT_MM
        ws[f'{col}{R_TAXROW}'] = f'=MAX({col}{R_EBIT}*{col}{R_STAX},0)'
        ws[f'{col}{R_TAXROW}'].number_format = FMT_MM
        ws[f'{col}{R_NOPAT}'] = f'={col}{R_EBIT}-{col}{R_TAXROW}'
        ws[f'{col}{R_NOPAT}'].number_format = FMT_MM
    for j in range(1, 10):
        col = (HC + PC)[j]
        prev = (HC + PC)[j - 1]
        ws[f'{col}{R_GRW}'] = f'={col}{R_REV}/{prev}{R_REV}-1'
        ws[f'{col}{R_GRW}'].number_format = FMT_PC
    for j in range(10):
        col = (HC + PC)[j]
        ws[f'{col}{R_EBITM}'] = f'={col}{R_EBIT}/{col}{R_REV}'
        ws[f'{col}{R_EBITM}'].number_format = FMT_PC
    box(ws, R_FIN_HDR, 1, R_NOPAT, 11)

    # Section 5: FCF build
    sec_hdr(ws, R_FCF_HDR, '自由現金流（Unlevered FCF · 百萬元）', 1, 11)
    ws.cell(row=R_FCF_COLS, column=1, value='年度')
    for j, y in enumerate(YEARS_H + YEARS_P):
        c = ws.cell(row=R_FCF_COLS, column=2 + j, value=y)
        c.fill = SUB_FILL
        c.font = BOLD
        c.alignment = Alignment(horizontal='center')
    cfd = d['cashflow_mm']
    labels = [(R_NOP2, 'NOPAT'), (R_DA, '(+) D&A'), (R_CX, '(−) Capex'), (R_DNWC, '(−) ΔNWC'), (R_UFCF, 'Unlevered FCF')]
    for r, label in labels:
        ws.cell(row=r, column=1, value=label)
    for j, y in enumerate(hist_years):
        col = HC[j]
        da_v = cfd['Depreciation'][str(y)]
        am_v = cfd['AmortizationExpense'][str(y)] or 0
        cx_v = cfd['PropertyAndPlantAndEquipment'][str(y)]
        if da_v is not None:
            c = ws[f'{col}{R_DA}']
            c.value = round(da_v + am_v, 0)
            c.font = BLUE
            c.fill = IN_FILL
            c.number_format = FMT_MM
            if j == 0:
                c.comment = C('Source: FinMind TaiwanStockCashFlowsStatement Depreciation+Amortization（累計制→年度值）')
        if cx_v is not None:
            c = ws[f'{col}{R_CX}']
            c.value = round(cx_v, 0)
            c.font = BLUE
            c.fill = IN_FILL
            c.number_format = FMT_MM
            if j == 0:
                c.comment = C('Source: FinMind TaiwanStockCashFlowsStatement 取得不動產廠房設備（原始為負值=現金流出）')
    for col in PC:
        ws[f'{col}{R_NOP2}'] = f'={col}{R_NOPAT}'
        ws[f'{col}{R_DA}'] = f'={col}{R_REV}*{col}{R_SDA}'
        ws[f'{col}{R_CX}'] = f'=-{col}{R_REV}*{col}{R_SCX}'
        prev = (HC + PC)[4 + PC.index(col)]
        ws[f'{col}{R_DNWC}'] = f'=-({col}{R_REV}-{prev}{R_REV})*{col}{R_SNWC}'
        ws[f'{col}{R_UFCF}'] = f'=SUM({col}{R_NOP2}:{col}{R_DNWC})'
        for r in [R_NOP2, R_DA, R_CX, R_DNWC, R_UFCF]:
            ws[f'{col}{r}'].number_format = FMT_MM
        ws[f'{col}{R_UFCF}'].font = BOLD
    box(ws, R_FCF_HDR, 1, R_UFCF, 11)

    # Section 6: valuation
    sec_hdr(ws, R_VAL_HDR, 'DCF 折現與估值', 1, 11)
    ws.cell(row=R_FCFROW, column=1, value='Unlevered FCF')
    ws.cell(row=R_PER, column=1, value='折現期間（年中慣例）')
    ws.cell(row=R_DF, column=1, value='折現因子')
    ws.cell(row=R_PV, column=1, value='PV of FCF')
    wacc_cell = ws.cell(row=R_WACC, column=12, value='=WACC!B24')
    ws.cell(row=R_WACC, column=11, value='WACC →').font = BOLD
    wacc_cell.font = GREEN
    wacc_cell.number_format = FMT_PC
    # 讓公式引用 $B$72：把 WACC 也放 B72（同列 L 也顯示）
    b_wacc = ws.cell(row=R_WACC, column=2, value='=WACC!B24')
    b_wacc.font = GREEN
    b_wacc.number_format = FMT_PC
    ws.cell(row=R_WACC, column=1, value='WACC（連結 WACC 表）')
    for j, col in enumerate(PC):
        ws[f'{col}{R_FCFROW}'] = f'={col}{R_UFCF}'
        ws[f'{col}{R_FCFROW}'].number_format = FMT_MM
        per = ws[f'{col}{R_PER}']
        per.value = 0.5 + j
        per.font = BLUE
        per.fill = IN_FILL
        if j == 0:
            per.comment = C('年中折現慣例（mid-year convention）：現金流視為年中發生 [ASSUMPTION]')
        ws[f'{col}{R_DF}'] = f'=1/(1+$B${R_WACC})^{col}{R_PER}'
        ws[f'{col}{R_DF}'].number_format = '0.000'
        ws[f'{col}{R_PV}'] = f'={col}{R_FCFROW}*{col}{R_DF}'
        ws[f'{col}{R_PV}'].number_format = FMT_MM
    ws.cell(row=R_TFCF, column=1, value='終值年 FCF（FY2030×(1+g)）')
    ws.cell(row=R_TFCF, column=2, value=f'=K{R_FCFROW}*(1+$G${R_STG})').number_format = FMT_MM
    ws.cell(row=R_TV, column=1, value='終值 Terminal Value')
    ws.cell(row=R_TV, column=2, value=f'=B{R_TFCF}/($B${R_WACC}-$G${R_STG})').number_format = FMT_MM
    ws.cell(row=R_PVTV, column=1, value='終值現值 PV(TV)')
    ws.cell(row=R_PVTV, column=2, value=f'=B{R_TV}/(1+$B${R_WACC})^$K${R_PER}').number_format = FMT_MM
    summary = [
        (R_SUMPV, '預測期 FCF 現值合計', f'=SUM(G{R_PV}:K{R_PV})', FMT_MM),
        (R_SUMTV, '終值現值', f'=B{R_PVTV}', FMT_MM),
        (R_EV, '企業價值 EV', f'=B{R_SUMPV}+B{R_SUMTV}', FMT_MM),
        (R_LND, '(−) 淨負債', f'=-B{R_ND}', FMT_MM),
        (R_EQT, '權益價值（合併）', f'=B{R_EV}+B{R_LND}', FMT_MM),
        (R_LNCI, '(−) 少數股權價值', f'=-B{R_EQT}*$B${R_NCI}', FMT_MM),
        (R_EQP, '歸屬母公司權益價值', f'=B{R_EQT}+B{R_LNCI}', FMT_MM),
        (R_SH2, '股數（百萬股）', f'=B{R_SH}', FMT_MM),
        (R_IMP, '每股隱含價值（元）', f'=B{R_EQP}/B{R_SH2}', FMT_PX),
        (R_CUR, '現價（元）', f'=B{R_PX}', FMT_PX),
        (R_UPS, '隱含上漲/(下跌)空間', f'=B{R_IMP}/B{R_CUR}-1', FMT_PC),
    ]
    for r, label, f, fmt in summary:
        ws.cell(row=r, column=1, value=label)
        cell = ws.cell(row=r, column=2, value=f)
        cell.number_format = fmt
    for r in [R_EV, R_IMP, R_UPS]:
        ws.cell(row=r, column=2).font = BOLD
        ws.cell(row=r, column=2).fill = OUT_FILL
        ws.cell(row=r, column=1).font = BOLD
    box(ws, R_VAL_HDR, 1, R_UPS, 11)

    # ---- Sensitivity tables ----
    def sens_table(title_row, hdr_row, title, row_center, col_center, row_step, col_step,
                   cell_formula, note, row_fmt=FMT_PC, col_fmt=FMT_PC):
        sec_hdr(ws, title_row, title, 1, 7)
        ws.cell(row=title_row, column=1).comment = C(note)
        for jj in range(5):
            cc = ws.cell(row=hdr_row, column=3 + jj)
            cc.value = f'={col_center}' if jj == 2 else f'={get_column_letter(5)}{hdr_row}{"+" if jj > 2 else "-"}{abs(jj - 2) * col_step}'
            cc.number_format = col_fmt
            cc.font = BOLD
            cc.fill = SUB_FILL
        for ii in range(5):
            r = hdr_row + 1 + ii
            rc = ws.cell(row=r, column=2)
            rc.value = f'={row_center}' if ii == 2 else f'=B{hdr_row + 3}{"+" if ii > 2 else "-"}{abs(ii - 2) * row_step}'
            rc.number_format = row_fmt
            rc.font = BOLD
            rc.fill = SUB_FILL
            for jj in range(5):
                cell = ws.cell(row=r, column=3 + jj)
                cell.value = cell_formula(f'$B{r}', f'{get_column_letter(3 + jj)}${hdr_row}')
                cell.number_format = FMT_PX
        center = ws.cell(row=hdr_row + 3, column=5)
        center.fill = OUT_FILL
        center.font = BOLD
        box(ws, title_row, 1, hdr_row + 5, 7)

    sens_table(S1_TITLE, S1_HDR, '敏感度①：WACC × 終值成長率（每股隱含價值）',
               f'$B${R_WACC}', f'$G${R_STG}', 0.005, 0.005,
               lambda rr, cc: pv_chain(rr, cc),
               '每格為完整 DCF 重算（引用模型 FCF 列，替換 WACC 與終值成長率）。中心格=基準情境，應等於估值摘要之每股隱含價值。')
    sens_table(S2_TITLE, S2_HDR, '敏感度②：營收成長 Δ × EBIT Margin Δ（相對所選情境，每年同步增減）',
               '0', '0', 0.02, 0.02,
               lambda rr, cc: delta_dcf(rr, cc),
               '每格把所選情境「每年營收成長率」與「每年 EBIT margin」各加減固定百分點後重算完整 DCF。'
               '中心格 Δ=0 即基準情境，應精確等於每股隱含價值。',
               row_fmt='+0.0%;-0.0%;0.0%', col_fmt='+0.0%;-0.0%;0.0%')
    def s3_formula(rr, cc):
        wacc_expr = (f'(WACC!$B$19*({cc}+{rr}*WACC!$B$6)+WACC!$B$20*WACC!$B$12)')
        return pv_chain(wacc_expr, f'$G${R_STG}')
    sens_table(S3_TITLE, S3_HDR, '敏感度③：Beta × 無風險利率（每股隱含價值）',
               'WACC!$B$5', 'WACC!$B$4', 0.2, 0.0025,
               s3_formula,
               '每格重算 CAPM 權益成本→WACC→完整 DCF。中心格=基準 beta/無風險利率，應等於每股隱含價值。',
               row_fmt=FMT_X, col_fmt=FMT_PC)

    # ---- WACC sheet ----
    w = wb.create_sheet('WACC')
    w.column_dimensions['A'].width = 30
    w.column_dimensions['B'].width = 14
    sec_hdr(w, 1, f'{name}（{sid}）WACC 計算', 1, 4)
    rows = [
        (3, 'COST OF EQUITY（CAPM）', None, None, None),
        (4, '無風險利率（台灣10年公債）', RF, FMT_PC, RF_NOTE),
        (5, 'Beta（3年週報酬 vs 加權指數）', d['beta'], FMT_X,
         f"Source: FinMind TaiwanStockPrice/TAIEX 2023-07~2026-07 週報酬迴歸（n={d['beta_weeks']}週）"),
        (6, '股權風險溢酬 ERP', ERP, FMT_PC, ERP_NOTE),
        (7, '權益成本 Ke', '=B4+B5*B6', FMT_PC, None),
        (9, 'COST OF DEBT', None, None, None),
        (10, '稅前負債成本 Kd', cfg['kd'], FMT_PC, cfg['kd_note']),
        (11, '稅率（Base）', f"=DCF!G{R_STAX}", FMT_PC, None),
        (12, '稅後負債成本', '=B10*(1-B11)', FMT_PC, None),
        (14, 'CAPITAL STRUCTURE（市值權重）', None, None, None),
        (15, '市值（百萬元）', f'=DCF!B{R_MCAP}', FMT_MM, None),
        (16, '淨負債（百萬元）', f'=DCF!B{R_ND}', FMT_MM, None),
        (17, 'EV（百萬元）', '=B15+B16', FMT_MM, None),
        (19, '權益權重', '=B15/B17', FMT_PC, None),
        (20, '負債權重', '=B16/B17', FMT_PC, None),
        (22, 'WACC 計算', None, None, None),
        (23, '權益貢獻 + 負債貢獻', '=B19*B7+B20*B12', FMT_PC, None),
        (24, 'WACC', '=B23', FMT_PC, None),
    ]
    for r, label, val, fmt, note in rows:
        w.cell(row=r, column=1, value=label)
        if val is None:
            w.cell(row=r, column=1).font = BOLD
            w.cell(row=r, column=1).fill = SUB_FILL
            w.cell(row=r, column=2).fill = SUB_FILL
            continue
        cell = w.cell(row=r, column=2, value=val)
        cell.number_format = fmt
        if isinstance(val, str) and val.startswith('='):
            cell.font = GREEN if 'DCF!' in val else BLACK
        else:
            cell.font = BLUE
            cell.fill = IN_FILL
            if note:
                cell.comment = C(note)
    w['B24'].font = BOLD
    w['B24'].fill = OUT_FILL
    box(w, 3, 1, 24, 4)

    # ---- Checks sheet（xlsx-author：ties surface TRUE/FALSE）----
    ck = wb.create_sheet('Checks')
    ck.column_dimensions['A'].width = 52
    ck.column_dimensions['B'].width = 14
    sec_hdr(ck, 1, '模型自檢（全部應為 TRUE）', 1, 3)
    checks = [
        ('EV = 預測期PV + 終值PV', f'=ABS(DCF!B{R_EV}-(DCF!B{R_SUMPV}+DCF!B{R_SUMTV}))<0.01'),
        ('母公司權益 = (EV−淨負債)×(1−NCI%)', f'=ABS(DCF!B{R_EQP}-(DCF!B{R_EV}-DCF!B{R_ND})*(1-DCF!B{R_NCI}))<0.01'),
        ('敏感度① 中心格 = 每股隱含價值', f'=ABS(DCF!E{S1_HDR + 3}-DCF!B{R_IMP})<0.05'),
        ('敏感度③ 中心格 = 每股隱含價值', f'=ABS(DCF!E{S3_HDR + 3}-DCF!B{R_IMP})<0.05'),
        ('敏感度② 中心格(Δ=0) = 每股隱含價值', f'=ABS(DCF!E{S2_HDR + 3}-DCF!B{R_IMP})<0.05'),
        ('終值成長 < WACC', f'=DCF!G{R_STG}<WACC!B24'),
        ('FY2026 營收 = 2025A×(1+g)', f'=ABS(DCF!G{R_REV}-DCF!F{R_REV}*(1+DCF!G{R_SG}))<0.01'),
        ('FCF 列 = NOPAT+D&A−Capex−ΔNWC', f'=ABS(DCF!G{R_UFCF}-(DCF!G{R_NOP2}+DCF!G{R_DA}+DCF!G{R_CX}+DCF!G{R_DNWC}))<0.01'),
        ('折現因子 = 1/(1+WACC)^0.5', f'=ABS(DCF!G{R_DF}-1/(1+WACC!B24)^0.5)<0.0001'),
        ('終值佔 EV 比例（參考值）', f'=DCF!B{R_SUMTV}/DCF!B{R_EV}'),
    ]
    for i, (label, f) in enumerate(checks):
        ck.cell(row=3 + i, column=1, value=label)
        cell = ck.cell(row=3 + i, column=2, value=f)
        if '比例' in label:
            cell.number_format = FMT_PC
    ck.cell(row=14, column=1, value='ALL PASS').font = BOLD
    ck.cell(row=14, column=2, value=f'=AND(B3:B{3 + len(checks) - 2})').font = BOLD
    ck.cell(row=14, column=2).fill = OUT_FILL
    box(ck, 1, 1, 14, 3)

    path = os.path.join(OUT, f'{sid}_{name}_DCF_Model_{TODAY}.xlsx')
    wb.save(path)
    print('WROTE', path)
    return path


if __name__ == '__main__':
    paths = [build_dcf(sid) for sid in ['6488', '5483', '3532', '6182']]
    print(json.dumps(paths, ensure_ascii=False))
