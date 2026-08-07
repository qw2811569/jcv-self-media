#!/usr/bin/env python3
"""矽晶圓四檔 Comparable Company Analysis workbook（comps-analysis skill 規格）"""

# Legacy fixture：預設拒絕執行；這段必須在任何 import-time I/O 前。
import os as _os  # noqa: E402
import sys as _sys  # noqa: E402

_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
import _archived  # noqa: E402

_archived.refuse_unless_opted_in(_os.path.basename(__file__))
import json, os
from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'out')
A = json.load(open(os.path.join(ROOT, 'analysis.json')))
AS_OF = A['as_of']
TODAY = '2026-07-19'
SIDS = ['6488', '5483', '3532', '6182']

BLUE = Font(color='0000FF')
GREY_FILL = PatternFill('solid', fgColor='F2F2F2')
HDR_FILL = PatternFill('solid', fgColor='1F4E79')
SUB_FILL = PatternFill('solid', fgColor='D9E1F2')
WHITEB = Font(color='FFFFFF', bold=True)
BOLD = Font(bold=True)
CENTER = Alignment(horizontal='center')
FMT_MM = '#,##0;(#,##0)'
FMT_PX = '#,##0.00'
FMT_PC = '0.0%'
FMT_X = '0.0"x"'


def C(t):
    c = Comment(t, 'model-builder')
    c.width, c.height = 320, 120
    return c


wb = Workbook()
ws = wb.active
ws.title = 'Comps'
widths = [14, 8, 12, 11, 10, 12, 12, 10, 12, 11, 11, 13, 12, 10, 10]
for i, w in enumerate(widths):
    ws.column_dimensions[get_column_letter(i + 1)].width = w

ws['A1'] = '台股矽晶圓族群 — COMPARABLE COMPANY ANALYSIS'
ws['A1'].font = Font(bold=True, size=13)
ws['A2'] = '環球晶(6488) • 中美晶(5483) • 台勝科(3532) • 合晶(6182)'
ws['A3'] = f'As of {AS_OF}（最近完整交易日收盤）| 金額單位：新台幣百萬元；每股與股價為元 | TTM = 2025Q2–2026Q1'

# ===== OPERATING =====
r = 5
ws.cell(row=r, column=1, value='OPERATING STATISTICS & FINANCIAL METRICS')
ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=9)
for c in range(1, 10):
    ws.cell(row=r, column=c).fill = HDR_FILL
ws.cell(row=r, column=1).font = WHITEB

op_hdr = ['公司', '代號', '營收 TTM', '2026 YTD 營收YoY', '毛利率 TTM', 'EBITDA TTM',
          'EBITDA Margin', 'EBIT Margin', '歸母淨利 TTM']
r = 6
for j, h in enumerate(op_hdr):
    c = ws.cell(row=r, column=1 + j, value=h)
    c.fill = SUB_FILL
    c.font = BOLD
    c.alignment = CENTER

OP0 = 7  # data rows 7-10
for i, sid in enumerate(SIDS):
    d = A['stocks'][sid]
    inc, cf = d['income_mm'], d['cashflow_mm']
    rr = OP0 + i
    rev = round(inc['Revenue']['TTM'], 0)
    gp = round(inc['GrossProfit']['TTM'], 0)
    ebit = round(inc['OperatingIncome']['TTM'], 0)
    da = round((cf['Depreciation']['TTM'] or 0) + (cf['AmortizationExpense']['TTM'] or 0), 0)
    ni = round(inc['EquityAttributableToOwnersOfParent']['TTM'], 0)
    ws.cell(row=rr, column=1, value=d['name'])
    ws.cell(row=rr, column=2, value=sid)
    vals = [
        (3, rev, FMT_MM, 'Source: FinMind TaiwanStockFinancialStatements 2025Q2-2026Q1 單季加總'),
        (4, d['ytd_rev_yoy'], FMT_PC, 'Source: FinMind TaiwanStockMonthRevenue 2026 1-6月 vs 2025 同期'),
        (9, ni, FMT_MM, 'Source: FinMind TaiwanStockFinancialStatements 歸屬母公司淨利 TTM'),
    ]
    for col, v, fmt, note in vals:
        cell = ws.cell(row=rr, column=col, value=v)
        cell.font = BLUE
        cell.fill = GREY_FILL
        cell.number_format = fmt
        cell.comment = C(note)
    # 毛利/EBITDA 以隱藏輔助輸入? 不：GP/D&A 也是 raw input → 放公式需要 cell。直接放 GP 於註解、毛利率用公式需 GP cell。
    # 改：毛利率 = GP/Rev，GP 藏在 N 欄（blue 輸入）；D&A 藏在 O 欄。
    gp_c = ws.cell(row=rr, column=14, value=gp)
    gp_c.font = BLUE
    gp_c.fill = GREY_FILL
    gp_c.number_format = FMT_MM
    gp_c.comment = C('毛利 TTM（百萬元）Source: FinMind GrossProfit 單季加總')
    da_c = ws.cell(row=rr, column=15, value=da)
    da_c.font = BLUE
    da_c.fill = GREY_FILL
    da_c.number_format = FMT_MM
    da_c.comment = C('D&A TTM（百萬元）Source: FinMind 現金流量表 折舊+攤銷（累計制→年度化）')
    ebit_c = ws.cell(row=rr, column=13, value=ebit)
    ebit_c.font = BLUE
    ebit_c.fill = GREY_FILL
    ebit_c.number_format = FMT_MM
    ebit_c.comment = C('EBIT（營業利益）TTM Source: FinMind OperatingIncome 單季加總')
    ws.cell(row=rr, column=5, value=f'=N{rr}/C{rr}').number_format = FMT_PC
    ws.cell(row=rr, column=6, value=f'=M{rr}+O{rr}').number_format = FMT_MM
    ws.cell(row=rr, column=7, value=f'=F{rr}/C{rr}').number_format = FMT_PC
    ws.cell(row=rr, column=8, value=f'=M{rr}/C{rr}').number_format = FMT_PC
ws.cell(row=6, column=13, value='EBIT TTM').fill = SUB_FILL
ws.cell(row=6, column=14, value='毛利 TTM').fill = SUB_FILL
ws.cell(row=6, column=15, value='D&A TTM').fill = SUB_FILL
for cc in [13, 14, 15]:
    ws.cell(row=6, column=cc).font = BOLD

# stats rows 12-16
STAT0 = 12
stats = [('Maximum', 'MAX({rg})'), ('75th Percentile', 'QUARTILE({rg},3)'),
         ('Median', 'MEDIAN({rg})'), ('25th Percentile', 'QUARTILE({rg},1)'), ('Minimum', 'MIN({rg})')]
for i, (label, f) in enumerate(stats):
    rr = STAT0 + i
    ws.cell(row=rr, column=1, value=label).font = BOLD
    for c in range(1, 10):
        ws.cell(row=rr, column=c).fill = GREY_FILL
    for col in ['D', 'E', 'G', 'H']:
        rg = f'{col}{OP0}:{col}{OP0 + 3}'
        cell = ws.cell(row=rr, column=ord(col) - 64, value='=' + f.format(rg=rg))
        cell.number_format = FMT_PC

# ===== VALUATION =====
r = 18
ws.cell(row=r, column=1, value='VALUATION MULTIPLES & INVESTMENT METRICS')
ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=12)
for c in range(1, 13):
    ws.cell(row=r, column=c).fill = HDR_FILL
ws.cell(row=r, column=1).font = WHITEB
val_hdr = ['公司', '股價', '股數(百萬)', '市值', '淨負債', 'NCI 帳面', 'EV',
           'EV/Revenue', 'EV/EBITDA', 'P/E (TTM)', 'P/B', '現金殖利率']
r = 19
for j, h in enumerate(val_hdr):
    c = ws.cell(row=r, column=1 + j, value=h)
    c.fill = SUB_FILL
    c.font = BOLD
    c.alignment = CENTER
V0 = 20
for i, sid in enumerate(SIDS):
    d = A['stocks'][sid]
    rr = V0 + i
    opr = OP0 + i
    bs = d['balance_mm']['2026-03-31']
    ws.cell(row=rr, column=1, value=d['name'])
    raw = [
        (2, d['price_asof']['close'], FMT_PX, f"Source: FinMind TaiwanStockPrice {d['price_asof']['date']} 收盤"),
        (3, d['shares_mm'], FMT_MM, 'Source: FinMind 資產負債表 2026-03-31 普通股股本/10'),
        (5, round(bs['net_debt'], 0), FMT_MM, 'Source: FinMind 資產負債表 2026-03-31 借款+公司債−現金'),
        (6, round(bs['nci'], 0), FMT_MM, 'Source: FinMind 資產負債表 2026-03-31 非控制權益（帳面值）'),
        (12, (d['per']['dividend_yield'] or 0) / 100.0, FMT_PC, 'Source: FinMind TaiwanStockPER dividend_yield（官方口徑）'),
    ]
    for col, v, fmt, note in raw:
        cell = ws.cell(row=rr, column=col, value=v)
        cell.font = BLUE
        cell.fill = GREY_FILL
        cell.number_format = fmt
        cell.comment = C(note)
    ws.cell(row=rr, column=4, value=f'=B{rr}*C{rr}').number_format = FMT_MM
    ws.cell(row=rr, column=7, value=f'=D{rr}+E{rr}+F{rr}').number_format = FMT_MM
    ws.cell(row=rr, column=7).comment = C('EV = 市值 + 淨負債 + NCI（帳面值近似；中美晶/合晶之上市子公司少數股權若以市值計會更高，見 Notes）')
    ws.cell(row=rr, column=8, value=f'=G{rr}/C{opr}').number_format = FMT_X
    ws.cell(row=rr, column=9, value=f'=G{rr}/F{opr}').number_format = FMT_X
    ws.cell(row=rr, column=10, value=f'=D{rr}/I{opr}').number_format = FMT_X
    # P/B = 市值 / 母公司權益帳面（藏 N 欄）
    eqp = ws.cell(row=rr, column=14, value=round(bs['equity_parent'], 0))
    eqp.font = BLUE
    eqp.fill = GREY_FILL
    eqp.number_format = FMT_MM
    eqp.comment = C('母公司權益帳面值 2026-03-31（百萬元）Source: FinMind 資產負債表')
    ws.cell(row=rr, column=11, value=f'=D{rr}/N{rr}').number_format = FMT_X
ws.cell(row=19, column=14, value='母公司權益帳面').fill = SUB_FILL
ws.cell(row=19, column=14).font = BOLD

VSTAT0 = 25
for i, (label, f) in enumerate(stats):
    rr = VSTAT0 + i
    ws.cell(row=rr, column=1, value=label).font = BOLD
    for c in range(1, 13):
        ws.cell(row=rr, column=c).fill = GREY_FILL
    for col in ['H', 'I', 'J', 'K', 'L']:
        rg = f'{col}{V0}:{col}{V0 + 3}'
        cell = ws.cell(row=rr, column=ord(col) - 64, value='=' + f.format(rg=rg))
        cell.number_format = FMT_PC if col == 'L' else FMT_X

# ===== NOTES =====
r = 32
ws.cell(row=r, column=1, value='NOTES & METHODOLOGY')
ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=12)
for c in range(1, 13):
    ws.cell(row=r, column=c).fill = HDR_FILL
ws.cell(row=r, column=1).font = WHITEB
notes = [
    '資料來源：FinMind API（財報/股價/PER/月營收），財報數字與月營收合計交叉驗證（2024 ratio=1.000）。',
    'TTM = 2025Q2–2026Q1 四個單季加總；資產負債表為 2026-03-31（2026Q1）。',
    'EBITDA = 營業利益(EBIT) + 折舊 + 攤銷（現金流量表口徑）；EV = 市值 + 淨負債 + NCI 帳面值。',
    'P/E 用 TTM 歸母淨利自算；P/B 用 2026Q1 母公司權益帳面；殖利率為 FinMind 官方口徑。',
    '台勝科/合晶 TTM 獲利處於循環谷底，P/E 極端值（>100x）比較意義低，建議以 EV/EBITDA、P/B 為主。',
    '注意：中美晶/合晶各有上市子公司（環球晶、上海合晶），NCI 以帳面計會低估其市場價值。',
]
for i, t in enumerate(notes):
    ws.cell(row=33 + i, column=1, value='• ' + t)

# 中美晶 holdco 折價參考（活公式）
r = 40
ws.cell(row=r, column=1, value='中美晶 SOTP 參考（活公式）').font = BOLD
gw_row, sas_row = V0 + SIDS.index('6488'), V0 + SIDS.index('5483')
ws.cell(row=41, column=1, value='46.64% × 環球晶市值')
c = ws.cell(row=41, column=2, value=f'=0.4664*D{gw_row}')
c.number_format = FMT_MM
c.comment = C('中美晶持環球晶 46.64%（2025 年報實查；董監持股 46.96%）')
ws.cell(row=42, column=1, value='中美晶市值')
ws.cell(row=42, column=2, value=f'=D{sas_row}').number_format = FMT_MM
ws.cell(row=43, column=1, value='中美晶市值 / 46.64%環球晶持股市值（holdco 折價）')
ws.cell(row=43, column=2, value='=B42/B41').number_format = FMT_PC

path = os.path.join(OUT, f'矽晶圓四檔_Comps_{TODAY}.xlsx')
wb.save(path)
print('WROTE', path)
