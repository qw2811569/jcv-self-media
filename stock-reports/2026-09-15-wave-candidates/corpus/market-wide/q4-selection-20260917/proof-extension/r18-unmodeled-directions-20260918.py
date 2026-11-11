"""R18: same-window (2026H2–2027H1) conditional bridges for directions not yet modeled.

Price basis: 2026-09-16(Wed) official TWSE/TPEx close (raw/twse-20260916.json, raw/tpex-20260916.json).
Financials: MOPS-filed quarterly statements + monthly revenue via FinMind (raw copies in
.tmp/course-gap-closure-20260918-r18/raw/, receipts in finmind-receipts.json).
Every forward number below is a CONDITION with its assumption printed next to it; none is a forecast.
Run: python3 r18-unmodeled-directions-20260918.py  (writes .md and .json beside this file)
"""
from pathlib import Path
import json, datetime, hashlib

HERE = Path(__file__).resolve().parent
OUT_MD = HERE / 'r18-unmodeled-directions-20260918.md'
OUT_JSON = HERE / 'r18-unmodeled-directions-20260918.json'
RAW = HERE / 'raw'
PRICE_DATE = '2026-09-16(Wed)'
RESEARCH_DATE = '2026-09-18(Fri)'
WINDOW = '2026H2–2027H1'
TAX = 0.20  # statutory-ish; each name's actual Q2 rate printed for comparison


def wd(s):
    d = datetime.date.fromisoformat(s)
    return f"{s}({d.strftime('%a')})"


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


# ---------- official closes, read from the frozen raw files (no hand typing) ----------
tw = json.load(open(RAW / 'twse-20260916.json'))
tp = json.load(open(RAW / 'tpex-20260916.json'))
CLOSE, OPEN, ISSUED = {}, {}, {}
for t in tw['tables']:
    if '每日收盤行情' in t.get('title', ''):
        for r in t['data']:
            try:
                CLOSE[r[0]] = float(r[8].replace(',', ''))
                OPEN[r[0]] = float(r[5].replace(',', ''))
            except ValueError:
                pass
for t in tp['tables']:
    if t.get('title') == '上櫃股票行情':
        for r in t['data']:
            try:
                CLOSE[r[0]] = float(r[2].replace(',', ''))
                OPEN[r[0]] = float(r[4].replace(',', ''))
                ISSUED[r[0]] = int(r[15].replace(',', ''))
            except ValueError:
                pass
TWSE_URL = 'https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=20260916&type=ALLBUT0999'
TPEX_URL = 'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=2026%2F09%2F16&id=&response=json'


def pct(a, b):
    return (a / b - 1) * 100


def eps_from(rev_m, gm, opex_m, nonop_m, shares, tax=TAX, minority=0.0):
    """rev_m/opex_m/nonop_m in NT$ million; shares absolute. Returns (EPS, dict)."""
    gp = rev_m * gm
    oi = gp - opex_m
    pretax = oi + nonop_m
    ni = pretax * (1 - tax) - minority
    return ni * 1e6 / shares, {'rev_m': round(rev_m, 1), 'gm': gm, 'gp_m': round(gp, 1), 'opex_m': opex_m,
                                'oi_m': round(oi, 1), 'nonop_m': nonop_m, 'pretax_m': round(pretax, 1),
                                'tax': tax, 'ni_m': round(ni, 1), 'shares': shares}


rows = []  # per-ticker records
challenges = []  # things I think Codex's current line has wrong


def grid(price, eps, mults):
    return [{'multiple': m, 'value': round(eps * m, 2), 'gap_pct': round(pct(eps * m, price), 2)} for m in mults]


def need40(price, eps):
    return round(price * 1.4 / eps, 1) if eps and eps > 0 else None

# =====================================================================
# 1. 聯亞 3081 — 光通訊／矽光子（CW 雷射）
# =====================================================================
p = CLOSE['3081']; sh = ISSUED['3081']
# official quarters (NT$ million): Q1 rev 904.4 GP 495.2 opex 122.0 nonop 23.7 tax 79.4 NI 317.5 EPS 3.44
#                                   Q2 rev 1221.2 GP 701.6 opex 129.0 nonop 13.0 tax 117.1 NI 468.5 EPS 4.62
q2 = dict(rev=1221.2, gm=701.6 / 1221.2, opex=129.0, nonop=13.0, ni=468.5, tax_rate=117.1 / 585.6)
# company guidance (2026-08-12 法說, via 2026-08-13 摘要): Q3 QoQ ≥ 2Q25's +21.7%; GM target ≥55%; 2027 capacity 2.5x
q3_rev = q2['rev'] * 1.217           # company floor
q4_rev = q3_rev * 1.10               # ASSUMPTION: +10% QoQ (no company number)
q1_rev = q4_rev * 1.10               # ASSUMPTION: +10% QoQ (capacity 2.5x is 2027 capacity, not 1H27 revenue)
q2b_rev = q1_rev * 1.10              # ASSUMPTION
gm = 0.55                            # company floor target, below Q2 actual 57.45%
opex = 135.0                         # ASSUMPTION: Q2 129.0 + modest growth
e3, b3 = eps_from(q3_rev, gm, opex, 10, sh, q2['tax_rate'])
e4, b4 = eps_from(q4_rev, gm, 140, 10, sh, q2['tax_rate'])
e5, b5 = eps_from(q1_rev, gm, 145, 10, sh, q2['tax_rate'])
e6, b6 = eps_from(q2b_rev, gm, 150, 10, sh, q2['tax_rate'])
win = e3 + e4 + e5 + e6
mult = 35  # optical research multiple already used for 光聖 in latest-comparison.json (35x)
rows.append({
    'direction': '光通訊／矽光子（CW 雷射光源）', 'ticker': '3081', 'company': '聯亞', 'market': 'tpex',
    'price_date': PRICE_DATE, 'close': p, 'issued_shares': sh,
    'earnings_window': WINDOW, 'eps': round(win, 2), 'multiple': mult, 'target': round(win * mult, 2),
    'upside': round(pct(win * mult, p), 2),
    'status': 'CONDITIONAL_MODEL_BELOW_40',
    'status_reason': '官方 H1 與公司 Q3 指引可建同窗條件橋；但即使把公司下限指引往後再連乘三季 +10%%，同窗 EPS 仍只有 %.2f 元，現價 %.0f 元是它的 %.1f 倍；要 +40%% 需 %.0f 倍。' % (win, p, p / win, need40(p, win)),
    'official_actuals': {'2026Q1_EPS': 3.44, '2026Q2_EPS': 4.62, 'H1_EPS': 7.75, '2026Q2_GM_pct': round(q2['gm'] * 100, 2),
                         '2026Q2_OPM_pct': round(572.6 / 1221.2 * 100, 2), '2026Q2_tax_rate_pct': round(q2['tax_rate'] * 100, 1),
                         'Jul2026_rev_m': 420.5, 'Aug2026_rev_m': 520.5, 'Aug_YoY_pct': round(pct(520.469, 185.285), 2),
                         'TTM_EPS_to_2026Q2': round(1.08 + 2.07 + 3.44 + 4.62, 2), 'trailing_PE': round(p / (1.08 + 2.07 + 3.44 + 4.62), 1)},
    'bridge': {'2026Q3': {'eps': round(e3, 2), **b3, 'basis': '公司：Q3 季增≥2Q25 的 +21.7%；GM 用公司下限 55%（Q2 實績 57.45%）'},
               '2026Q4': {'eps': round(e4, 2), **b4, 'basis': '假設：+10% QoQ（無公司數字）'},
               '2027Q1': {'eps': round(e5, 2), **b5, 'basis': '假設：+10% QoQ；2027 產能 2.5 倍是產能不是上半年營收'},
               '2027Q2': {'eps': round(e6, 2), **b6, 'basis': '假設：+10% QoQ'}},
    'multiple_grid': grid(p, win, [25, 35, 50, 75, 100]),
    'multiple_required_for_40pct': need40(p, win),
    'what_would_change_the_verdict': '同窗 EPS 要到 %.1f 元（現模型的 %.1f 倍）才在 35 倍下 +40%%；等於 2027H1 就要做到 2027 全年 2.5 倍產能滿載且淨利率不降。' % (p * 1.4 / mult, p * 1.4 / mult / win),
    'four_factors': {
        '需求': 'AI 資料中心光模組／CPO 需要連續波（CW）雷射當光源；公司說 Datacom 佔營收 80–85%，矽光 CW 雷射為主，1.6T 已量產、3.2T 驗證中（2026-08-12 法說）。',
        '台灣角色': '磷化銦（InP）磊晶與雷射晶粒的台灣唯一量產供應者；終端客戶主要是美系 CSP，70–80% 出貨地在中國（公司法說）。',
        '供給或規格瓶頸': '公司自述 CW 雷射產能吃緊、後段代工產能遠不足；4 吋以上 InP 基板全球供給緊；三季資本支出近 60 億元、2027 產能 2.5 倍。',
        'Q4可回查事件': '10 月上旬 9 月營收（Q3 是否 ≥ 14.9 億元＝Q2×1.217）、11 月中 Q3 財報 GM 是否守住 55%；2.5 倍產能設備到位進度。'},
    'source_urls': [
        {'url': 'https://www.simpletechtrend.com/post/landmark-3081-2026-q2-earnings-cw-laser-siph', 'type': '外部轉述（2026-08-13 法說摘要：營收 12.21 億、GM 57%、OPM 47%、EPS 4.62、Q3 季增≥21.7%、三季 capex 近 60 億、2027 產能 2.5x）'},
        {'url': 'https://udn.com/news/story/7252/9735577', 'type': '外部轉述（2026-09-05：8 月營收 5.2 億、月增 3.8%、年增 1.8 倍、1–8 月 31.47 億）'},
        {'url': 'https://uanalyze.com.tw/articles/1095253305', 'type': '外部轉述（2026-08-12 法說：CW 雷射產能吃緊、基板缺料不大）'},
        {'url': TPEX_URL, 'type': '官方（TPEx 2026-09-16 收盤 2,805、發行股數 101,769,004）'},
        {'url': 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockFinancialStatements&data_id=3081', 'type': 'MOPS 季報轉載（FinMind；raw 已存）'}],
    'failure_condition': '9 月營收讓 Q3 低於 14.9 億元、或 Q3 GM 跌破 55%；或 2.5 倍擴產設備延後——任一發生，連本檔的條件橋都要下修，現價的 100 倍以上同窗本益比沒有緩衝。',
})

# =====================================================================
# 2. 上詮 3363 — 光通訊／CPO 光纖陣列（FAU）
# =====================================================================
p = CLOSE['3363']; sh = ISSUED['3363']
h1_eps = -0.98 + -0.22
rows.append({
    'direction': '光通訊／CPO 光纖陣列（FAU）', 'ticker': '3363', 'company': '上詮', 'market': 'tpex',
    'price_date': PRICE_DATE, 'close': p, 'issued_shares': sh,
    'earnings_window': WINDOW, 'eps': None, 'multiple': None, 'target': None, 'upside': None,
    'status': 'UNQUALIFIED_FOR_SAME_WINDOW_MODEL',
    'status_reason': 'H1 2026 官方 EPS −1.20 元（Q1 −0.98、Q2 −0.22），Q2 毛利只剩 0.98 百萬元（GM 0.23%）；沒有正的獲利基底、沒有公司獲利指引，唯一外部 2026 EPS 2.69 元是 2025-12-31 匿名法人估計且已被 H1 虧損否證。用 PE 建同窗模型會是憑空造分子。',
    'official_actuals': {'2026Q1_EPS': -0.98, '2026Q2_EPS': -0.22, 'H1_EPS': round(h1_eps, 2), '2026Q2_rev_m': 429.2, '2026Q2_GP_m': 0.979,
                         '2026Q2_OI_m': -91.973, 'Jul2026_rev_m': 170.8, 'Aug2026_rev_m': 204.5, 'Aug_YoY_pct': round(pct(204.482, 180.642), 2),
                         'FY2025_EPS': 0.16, 'book_value_per_share': round(5717.152 / (sh / 1e6), 2)},
    'bridge': None,
    'multiple_grid': None,
    'arithmetic_only_condition': {
        'note': '純算術，不是模型：若市場給 35 倍（光聖研究倍數），+40%% 的價格 %.1f 元需要同窗 EPS %.2f 元＝稅後 %.0f 百萬元；FY2025 全年稅後只有 16 百萬元。' % (p * 1.4, p * 1.4 / 35, p * 1.4 / 35 * sh / 1e6),
        'eps_needed_at_35x': round(p * 1.4 / 35, 2), 'ni_needed_m_at_35x': round(p * 1.4 / 35 * sh / 1e6, 0)},
    'four_factors': {
        '需求': 'CPO 把光引擎封到交換晶片旁，需要把光纖精準對到矽光子晶片的光纖陣列單元（FAU）；NVIDIA Spectrum-X 光子版官方頁標 2026 下半年上市（見主稿光通訊卡）。',
        '台灣角色': '公司自述與台積電 COUPE 封裝配合、ReLFACon 平台；2026 capex 約 15.8 億元、10 億以上買 FAU 自動化設備（2026-03-19 外部轉述）。',
        '供給或規格瓶頸': '1.6T 系統廠驗證排 2026Q3；3.2T 下半年、6.4T 2027；瓶頸是「驗證→量產→規模經濟」，Q1 因增資與員工認股費用約 1.27 億、矽光小量出貨仍虧。',
        'Q4可回查事件': '10 月 9 月營收是否延續 8 月 2.04 億、11 月中 Q3 財報 GM 是否由 0.2% 轉正、1.6T 系統驗證是否公告完成。'},
    'source_urls': [
        {'url': 'https://uanalyze.com.tw/articles/9030549200', 'type': '外部轉述（2026-03-19：capex 15.8 億、FAU 設備 10 億+、1.6T Q3 驗證、獲利轉折 2026H2–2027）'},
        {'url': 'https://www.moneyweekly.com.tw/ArticleData/Info/Article/206535', 'type': '外部轉述（2025-12-31：匿名法人 2026 EPS 2.69 元；1.6T 量產排 2026Q3；客戶以 IC 設計廠為主）'},
        {'url': TPEX_URL, 'type': '官方（TPEx 2026-09-16 收盤 684、發行股數 113,640,567）'},
        {'url': 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockFinancialStatements&data_id=3363', 'type': 'MOPS 季報轉載（FinMind；raw 已存）'}],
    'source_limit': '沒有取得公司 2026 法說原件；兩條外部轉述一條是 2025 年底、一條是 2026 年 3 月，都早於 H1 虧損公布。',
    'failure_condition': '本檔不建模型，所以沒有「模型失效」；要升級成候選的最低條件是：連兩季 GM 轉正到兩位數、且公司給出 FAU 出貨或營收指引。',
})

# =====================================================================
# 3. 波若威 3163 — 光通訊／光纖套件與被動元件
# =====================================================================
p = CLOSE['3163']; sh = ISSUED['3163']
h1_oi = 34.908 + 10.204
op_eps_h1 = h1_oi * (1 - TAX) * 1e6 / sh
rows.append({
    'direction': '光通訊／400G–800G 光纖套件與被動元件', 'ticker': '3163', 'company': '波若威', 'market': 'tpex',
    'price_date': PRICE_DATE, 'close': p, 'issued_shares': sh,
    'earnings_window': WINDOW, 'eps': None, 'multiple': None, 'target': None, 'upside': None,
    'status': 'UNQUALIFIED_FOR_SAME_WINDOW_MODEL',
    'status_reason': 'H1 2026 報表 EPS 3.96 元，但營業利益只有 45.1 百萬元（H1 營收 1,247.9 百萬、營益率 3.6%%）；稅前 346.5 百萬元裡 301.4 百萬元是業外（Q1 217.6、Q2 83.8，主要為金融資產評價）。本業 EPS 只有約 %.2f 元／半年，業外評價不能往前推四季。分子是評價損益不是營運，所以不建同窗 PE 模型。' % op_eps_h1,
    'official_actuals': {'2026Q1_EPS': 3.03, '2026Q2_EPS': 0.93, 'H1_EPS': 3.96, '2026Q1_OI_m': 34.908, '2026Q2_OI_m': 10.204,
                         '2026Q1_nonop_m': 217.6, '2026Q2_nonop_m': 83.8, 'H1_operating_only_EPS_at_20pct_tax': round(op_eps_h1, 2),
                         '2026Q2_GM_pct': round(89.928 / 591.851 * 100, 2), 'Jul2026_rev_m': 210.1, 'Aug2026_rev_m': 205.1,
                         'Aug_YoY_pct': round(pct(205.091, 186.973), 2)},
    'bridge': None, 'multiple_grid': None,
    'arithmetic_only_condition': {
        'note': '純算術：35 倍下 +40%% 的 %.1f 元需要同窗 EPS %.2f 元＝稅後 %.0f 百萬元；H1 本業稅前只有 45 百萬元，差 %.0f 倍（以半年×2 比）。' % (p * 1.4, p * 1.4 / 35, p * 1.4 / 35 * sh / 1e6, (p * 1.4 / 35 * sh / 1e6) / (h1_oi * (1 - TAX) * 2)),
        'eps_needed_at_35x': round(p * 1.4 / 35, 2)},
    'four_factors': {
        '需求': '資料中心 400G／800G 光纖跳線、分光與被動元件隨機櫃數增加；需求真實但是「數量」生意，單價與毛利被壓在 15–19%（Q2 GM 15.19%）。',
        '台灣角色': '是 NVIDIA 2025-03-18 舊新聞稿名單裡確認的台灣公司之一（主稿已更正 TFC≠上詮）；但 2026 現行產品頁只點名台積電，名單效力弱。',
        '供給或規格瓶頸': '菲律賓擴產折舊侵蝕本業（外部分析）；本業營益率 Q1 5.3% → Q2 1.7%，瓶頸在利潤不在產能。',
        'Q4可回查事件': '11 月中 Q3 財報：營業利益是否回到 Q1 的 35 百萬元以上、業外佔比是否下降；9–10 月營收是否突破 2.5 億。'},
    'source_urls': [
        {'url': 'https://vocus.cc/article/6a1158ddfd89780001c96f9b', 'type': '外部分析（Q1 2026：營益 34.9 百萬、業外 217 百萬，其中金融資產評價 204 百萬；持有流動金融資產 10.57 億）'},
        {'url': 'https://vocus.cc/article/6a7dd21afd89780001a6a19c', 'type': '外部分析（Q2 2026：菲律賓擴產折舊侵蝕獲利；EPS 靠金融資產評價）——抓取失敗，只採標題與搜尋摘要，證據等級降一級'},
        {'url': TPEX_URL, 'type': '官方（TPEx 2026-09-16 收盤 663、發行股數 94,635,370）'},
        {'url': 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockFinancialStatements&data_id=3163', 'type': 'MOPS 季報轉載（FinMind；raw 已存，本業／業外拆分以此為準）'}],
    'source_limit': '沒有公司法說原件；業外明細只有外部分析對 Q1 的拆解，Q2 拆解抓取失敗。本業／業外的金額本身來自官方季報，可獨立成立。',
    'failure_condition': '不建模型；升級最低條件：連兩季營業利益 ≥ 60 百萬元且營益率 ≥ 8%，並有公司對 800G 以上產品的出貨指引。',
})

# =====================================================================
# 4. 世芯-KY 3661 — ASIC（N3 AI 加速器量產）
# =====================================================================
p = CLOSE['3661']; sh = 86204700  # OrdinaryShare 862,047 千元 ÷ 10 (2026-06-30 balance sheet)
# official Q2: rev 7639.8 GP 2662.0 (34.84%) opex 1015.3 OI 1646.7 nonop 388.2 pretax 2034.9 tax 397.0 (19.5%) NI 1638.6 EPS 20.01
q2tax = 397.0 / 2034.9
jul, aug = 7433.2, 8776.3  # official monthly revenue (NT$ million)
sep_base = aug            # ASSUMPTION A: Sep = Aug
sep_low = jul             # ASSUMPTION B: Sep = Jul
gm_q3 = 0.24              # CFO 2026-08-20: "20%-something" for Q3–Q4; 24% is the midpoint I pick, grid 21/27 below
opex_q3 = 1100.0          # ASSUMPTION: Q2 1015.3 + growth
nonop = 300.0             # ASSUMPTION: below Q2 388.2 (interest on ~NT$60bn equity)
e3, b3 = eps_from(jul + aug + sep_base, gm_q3, opex_q3, nonop, sh, q2tax)
q4_rev = (jul + aug + sep_base) * 1.10  # company: "another sequential increase in Q4"; +10% is my number
e4, b4 = eps_from(q4_rev, 0.23, 1150, nonop, sh, q2tax)
factset_2026 = 138.85; factset_2027 = 183.5; factset_target = 6000  # FactSet 2026-08-22, 17 analysts
# 2027H1: company gives no quarterly number. Flat-to-Q4 would be 2×51 ≈ 102 > FactSet 2027 median ÷ 2 = 91.75,
# so flat-to-Q4 would be ABOVE consensus. Anchor 2027H1 to consensus instead (lower), and show flat-to-Q4 only as sensitivity.
e5 = factset_2027 / 4; b5 = {'basis_value': 'FactSet 2027 中位數 183.5 ÷ 4'}
e6 = factset_2027 / 4; b6 = {'basis_value': 'FactSet 2027 中位數 183.5 ÷ 4'}
e5_flat, _ = eps_from(q4_rev, 0.23, 1150, nonop, sh, q2tax)
win = e3 + e4 + e5 + e6
win_flat = e3 + e4 + 2 * e5_flat
# sensitivity: Sep=Jul and GM 21/27
e3l, _ = eps_from(jul + aug + sep_low, 0.21, opex_q3, nonop, sh, q2tax)
q4l = (jul + aug + sep_low) * 1.10
e4l, _ = eps_from(q4l, 0.21, 1150, nonop, sh, q2tax)
win_low = e3l + e4l + e5 + e6          # 2027H1 still consensus-anchored
e3h, _ = eps_from(jul + aug + sep_base, 0.27, opex_q3, nonop, sh, q2tax)
e4h, _ = eps_from(q4_rev, 0.26, 1150, nonop, sh, q2tax)
win_high = e3h + e4h + e5 + e6
mult = 25
rows.append({
    'direction': 'ASIC（北美客戶 N3 AI 加速器量產統包）', 'ticker': '3661', 'company': '世芯-KY', 'market': 'twse',
    'price_date': PRICE_DATE, 'close': p, 'issued_shares': sh,
    'earnings_window': WINDOW, 'eps': round(win, 2), 'multiple': mult, 'target': round(win * mult, 2),
    'upside': round(pct(win * mult, p), 2),
    'status': 'CONDITIONAL_MODEL_40_ONLY_AT_STATED_MULTIPLE',
    'status_reason': '官方 7、8 月營收（74.3 億、87.8 億）已是 Q2 全季 76.4 億的兩倍多，公司說 Q3 創新高、Q4 再季增、GM 降到「20%% 出頭」。用這些做條件橋得同窗 EPS %.1f 元（Sep=Jul、GM 21%% 的低情境 %.1f；GM 27%% 高情境 %.1f）。現價 %.0f 元＝%.1f 倍；+40%% 需 %.1f 倍。25 倍是研究折讓（FactSet 隱含 %.1f 倍、trailing 46.4 倍），不是券商同窗原報；跨線與否完全取決於這個倍數，這一格 Codex 必須對決。' % (win, win_low, win_high, p, p / win, need40(p, win), factset_target / factset_2026),
    'official_actuals': {'2026Q1_EPS': 17.55, '2026Q2_EPS': 20.01, 'H1_EPS': 37.56, '2026Q2_rev_m': 7639.8, '2026Q2_GM_pct': 34.84,
                         '2026Q2_opex_m': 1015.3, '2026Q2_nonop_m': 388.2, '2026Q2_tax_rate_pct': round(q2tax * 100, 1),
                         'Jul2026_rev_m': jul, 'Aug2026_rev_m': aug, 'Aug_YoY_pct': round(pct(8776.286, 2349.049), 2),
                         'Q2_weighted_shares_implied_m': round(1638.6 / 20.01, 1), 'issued_shares_used_m': round(sh / 1e6, 1),
                         'TTM_EPS_to_2026Q2': round(16.4 + 18.29 + 17.55 + 20.01, 2), 'trailing_PE': round(p / (16.4 + 18.29 + 17.55 + 20.01), 1),
                         'Q2_2026_USD': {'revenue_m': 241.7, 'net_income_m': 51.8, 'gross_profit_m': 84.2, 'mix_3nm_2nm_pct': 47, 'north_america_pct': 51}},
    'bridge': {'2026Q3': {'eps': round(e3, 2), **b3, 'basis': '官方 7+8 月 162.1 億；假設 9 月＝8 月；GM 24%（CFO：Q3–Q4「20% 出頭」，全年 low-to-mid 20s）；opex 1,100；業外 300'},
               '2026Q4': {'eps': round(e4, 2), **b4, 'basis': '公司：Q4 再季增；+10% 是我的數字；GM 23%'},
               '2027Q1': {'eps': round(e5, 2), 'basis': '外部錨：FactSet 2027 EPS 中位數 183.5 ÷ 4（公司無季度數字；「持平 Q4」會得 %.1f 元、高於共識，只列敏感度）' % e5_flat},
               '2027Q2': {'eps': round(e6, 2), 'basis': '外部錨：FactSet 2027 EPS 中位數 183.5 ÷ 4'}},
    'sensitivity': {'window_eps_low_SepEqJul_GM21': round(win_low, 2), 'window_eps_base': round(win, 2), 'window_eps_high_GM27': round(win_high, 2),
                    'window_eps_if_2027H1_flat_to_Q4': round(win_flat, 2), 'gap_at_25x_if_2027H1_flat_to_Q4': round(pct(win_flat * 25, p), 2),
                    'gap_at_25x': {'low': round(pct(win_low * 25, p), 2), 'base': round(pct(win * 25, p), 2), 'high': round(pct(win_high * 25, p), 2)},
                    'gap_at_20x': {'low': round(pct(win_low * 20, p), 2), 'base': round(pct(win * 20, p), 2), 'high': round(pct(win_high * 20, p), 2)}},
    'multiple_grid': grid(p, win, [15, 20, 25, 30, 35]),
    'multiple_required_for_40pct': need40(p, win),
    'external_cross_check': {'FactSet_2026-08-22': {'analysts': 17, 'eps_2026_median': factset_2026, 'eps_2026_range': [114.85, 171.12], 'eps_2027_median': factset_2027,
                                                    'target_median': factset_target, 'implied_2026_PE_at_target': round(factset_target / factset_2026, 1),
                                                    'target_gap_vs_0916_close_pct': round(pct(factset_target, p), 2)},
                             'consistency': 'FactSet 2026 全年 138.85 − 官方 H1 37.56 ＝ 2026H2 101.3 元；本檔 Q3+Q4 ＝ %.1f 元，比共識%s %.0f%%。2027H1 直接用 FactSet 2027 中位數的一半 91.8 元（本檔「持平 Q4」會是 %.1f 元、高於共識，所以不採）。' % (e3 + e4, '低' if e3 + e4 < 101.3 else '高', abs(1 - (e3 + e4) / 101.3) * 100, 2 * e5_flat)},
    'four_factors': {
        '需求': '北美單一 CSP 自研 AI 加速器（N3）5 月底量產、6 月出貨；公司說 Q3 營收與獲利創新高、Q4 再季增，成長動能 3–4 年；N2 專案年底 tape-out、2027 年底量產（2026-08-20 法說）。',
        '台灣角色': 'ASIC 設計服務＋量產統包，台積電 3nm／CoWoS 的採購與整合窗口；3nm/2nm 佔 Q2 營收 47%（Q1 21%）；北美 51%。',
        '供給或規格瓶頸': 'CoWoS 與 3nm 晶圓配額（公司表示台積電 2027–2028「強力支持」，是公司說法不是台積電說法）；量產佔比升到 80–90% 讓 GM 從 50% 掉到 20% 出頭；單一客戶佔 ASIC 營收多數。',
        'Q4可回查事件': '10/10 前 9 月營收（Q3 是否 ≥ 240 億）、11 月中 Q3 財報 GM 是否落在 21–27%、N2 tape-out 是否年底完成、Q4 月營收是否續增。'},
    'source_urls': [
        {'url': 'https://www.globenewswire.com/news-release/2026/08/26/3351381/0/en/alchip-technologies-reports-2026-second-quarter-financial-results.html', 'type': '公司原件（2026-08-26 新聞稿：Q2 營收 US$241.7M、毛利 US$84.2M、淨利 US$51.8M、3nm/2nm 47%、北美 51%）'},
        {'url': 'https://finance.yahoo.com/markets/stocks/articles/alchip-technologies-ltd-tpe-3661-010414151.html', 'type': '法說摘要（2026-08-20：Q3 創新高、Q4 再季增；CFO：Q3–Q4 GM「20%-something」、全年 low-to-mid 20s；N2 年底 tape-out）'},
        {'url': 'https://news.cnyes.com/news/id/6584148', 'type': '外部整理（2026-08-22 FactSet：17 位分析師 2026 EPS 中位數 138.85、2027 183.5、目標價 6,000）'},
        {'url': 'https://uanalyze.com.tw/articles/6790855045', 'type': '外部分析（Q2 76.4 億、7 月 74.3 億；法人估 Q3–Q4 GM 20% 出頭）'},
        {'url': TWSE_URL, 'type': '官方（TWSE 2026-09-16 收盤 3,345）'},
        {'url': 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockMonthRevenue&data_id=3661', 'type': 'MOPS 月營收轉載（FinMind；7 月 7,433.2、8 月 8,776.3 百萬）'}],
    'failure_condition': '（1）9 月營收低於 7 月 74 億讓 Q3 < 236 億；（2）Q3 GM 低於 21%%；（3）單一客戶下修 N3 量；（4）市場對量產型 ASIC 只給 ≤ 20 倍——(4) 單獨就讓 +40%% 消失（20 倍下只有 +%.0f%%）。' % pct(win * 20, p),
})

# =====================================================================
# 5. 巨有科技 8227 — ASIC 設計服務（成熟製程為主，4nm design-in）
# =====================================================================
p = CLOSE['8227']; sh = ISSUED['8227']
# official Q2: rev 613.0 GP 104.7 (17.08%) opex 58.4 OI 46.3 nonop 66.8 pretax 113.1 tax 10.6 NI 102.5 EPS 2.59
q2tax = 10.6 / 113.1
jul, aug = 131.1, 149.8
e3, b3 = eps_from(jul + aug + aug, 104.7 / 613.0, 58.0, 5.0, sh, q2tax)   # Sep=Aug; GM Q2; nonop normalised to Q1 level
e4, b4 = eps_from(500.0, 0.20, 60.0, 5.0, sh, q2tax)                     # ASSUMPTION: 4nm NRE starts Q4 (company: 最快 Q4), rev 500, GM 20%
e5, b5 = eps_from(550.0, 0.20, 62.0, 5.0, sh, q2tax)
e6, b6 = eps_from(550.0, 0.20, 62.0, 5.0, sh, q2tax)
win = e3 + e4 + e5 + e6
mult = 30
rows.append({
    'direction': 'ASIC 設計服務（12nm 量產＋4nm design-in）', 'ticker': '8227', 'company': '巨有科技', 'market': 'tpex',
    'price_date': PRICE_DATE, 'close': p, 'issued_shares': sh,
    'earnings_window': WINDOW, 'eps': round(win, 2), 'multiple': mult, 'target': round(win * mult, 2),
    'upside': round(pct(win * mult, p), 2),
    'status': 'CONDITIONAL_MODEL_BELOW_40',
    'status_reason': 'Q2 EPS 2.59 裡 66.8 百萬元是業外（稅前 113.1 的 59%%），本業營業利益只有 46.3 百萬元；7、8 月營收 1.31、1.50 億低於 Q2 月均 2.04 億，Q3 本業正在往下。把 4nm NRE 從 Q4 算進來、GM 給到 20%%，同窗本業 EPS 也只有 %.2f 元；現價 %.0f 元＝%.0f 倍。20 日漲 66.89%% 與同期本業方向相反，是「熱門≠波段」最直接的例子。' % (win, p, p / win),
    'official_actuals': {'2026Q1_EPS': 0.64, '2026Q2_EPS': 2.59, 'H1_EPS': 3.23, '2026Q2_rev_m': 613.0, '2026Q2_GM_pct': round(104.7 / 613.0 * 100, 2),
                         '2026Q2_OI_m': 46.3, '2026Q2_nonop_m': 66.8, '2026Q2_pretax_m': 113.1, 'Jul2026_rev_m': jul, 'Aug2026_rev_m': aug,
                         'Aug_YoY_pct': round(pct(149.751, 105.274), 2), 'Q2_monthly_avg_rev_m': round(613.0 / 3, 1),
                         'TTM_EPS_to_2026Q2': round(1.26 + 0.66 + 0.64 + 2.59, 2), 'trailing_PE': round(p / (1.26 + 0.66 + 0.64 + 2.59), 1)},
    'bridge': {'2026Q3': {'eps': round(e3, 2), **b3, 'basis': '官方 7+8 月 2.81 億；假設 9 月＝8 月；GM 用 Q2 17.08%；業外正常化到 Q1 水準 5 百萬（Q2 66.8 百萬不重複）'},
               '2026Q4': {'eps': round(e4, 2), **b4, 'basis': '假設：4nm 北美 FPGA 客戶 NRE 最快 Q4 認列（公司說法）；營收 5.0 億、GM 20%'},
               '2027Q1': {'eps': round(e5, 2), **b5, 'basis': '假設：5.5 億、GM 20%'},
               '2027Q2': {'eps': round(e6, 2), **b6, 'basis': '假設：5.5 億、GM 20%'}},
    'multiple_grid': grid(p, win, [15, 20, 30, 50, 80]),
    'multiple_required_for_40pct': need40(p, win),
    'four_factors': {
        '需求': 'AI／HPC／高速 SerDes 的中小型客戶 ASIC 設計與量產統包；Q2 營收 6.13 億創高（季增 65.9%、年增 121.7%），H1 9.83 億（+107.9%）。',
        '台灣角色': '台積電設計服務生態（VCA）成員；12nm 以下多案進入量產；Q2 取得台積電 4nm PDK 與認證，4nm 案由美系設計服務公司主導、巨有為參與方（2026-09-10 外部轉述）。',
        '供給或規格瓶頸': '瓶頸不在產能在案源：4nm 是 design-in 且以 NRE 為主，量產貢獻在 2027 之後；7、8 月營收較 Q2 月均下滑 28–36%。',
        'Q4可回查事件': '10 月 9 月營收（Q3 是否 < Q2 6.13 億）、11 月中 Q3 財報本業／業外拆分、4nm NRE 是否如公司說「最快 Q4」開始認列。'},
    'source_urls': [
        {'url': 'https://tw.stock.yahoo.com/news/%E5%B7%A8%E6%9C%89%E7%A7%91%E6%8A%80q2%E7%87%9F%E6%94%B6%E5%89%B5%E6%96%B0%E9%AB%98-12%E5%A5%88%E7%B1%B3%E9%87%8F%E7%94%A2-4%E5%A5%88%E7%B1%B3%E6%9C%89%E6%96%AC%E7%8D%B2-%E4%B8%8B%E5%8D%8A%E5%B9%B4%E7%87%9F%E9%81%8B%E6%A8%82%E8%A7%80-012300734.html', 'type': '外部轉述（2026-07-08：Q2 6.13 億、H1 9.83 億、4nm design-in、12nm 量產）'},
        {'url': 'https://tw.stock.yahoo.com/news/%E5%B7%A8%E6%9C%89%E7%A7%91%E6%8A%804%E5%A5%88%E7%B1%B3%E4%BC%B0q4%E6%8C%B9%E6%B3%A8-%E5%85%88%E9%80%B2%E8%A3%BD%E7%A8%8B%E5%B8%83%E5%B1%80%E5%8D%87%E7%B4%9A-010900373.html', 'type': '外部轉述（2026-09-10：8 月 1.5 億、1–8 月 12.63 億；4nm 終端為美系 FPGA、最快 Q4 認列）'},
        {'url': TPEX_URL, 'type': '官方（TPEx 2026-09-16 收盤 272、發行股數 39,543,000）'},
        {'url': 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockFinancialStatements&data_id=8227', 'type': 'MOPS 季報轉載（FinMind；本業／業外拆分以此為準）'}],
    'failure_condition': '本檔已是負空間；若 Q3 營收 < 4.3 億或 4nm NRE 延到 2027，條件橋再降。反向：若 Q4 單月營收回到 2 億以上且 GM > 20%%，重算，但要跨 40%% 仍需 %.0f 倍。' % need40(p, win),
})

# =====================================================================
# 6. 創意 3443 — ASIC（同窗 EPS 已有，倍數缺）
# =====================================================================
p = CLOSE['3443']
win = 58.28  # asic-common-window.json base case, diluted, 2026H2–2027H1
rows.append({
    'direction': 'ASIC（Turnkey 量產＋NRE）', 'ticker': '3443', 'company': '創意', 'market': 'twse',
    'price_date': PRICE_DATE, 'close': p, 'issued_shares': 134011900,
    'earnings_window': WINDOW, 'eps': win, 'multiple': None, 'target': None, 'upside': None,
    'status': 'UNQUALIFIED_FOR_SAME_WINDOW_MODEL',
    'status_reason': '同窗 EPS 58.28 元已由 asic-common-window.json 逐季正算；缺的是可靠前瞻倍數。現價 6,170 元＝%.1f 倍同窗；+40%% 需 %.1f 倍。統一投顧 8,600 元（2026-09-08 媒體轉述）對 6,170 是 +39.38%%，方法未重建。這一檔不是資料不足，是倍數沒有任何具名來源公開推導；沿用既有裁決不重寫。' % (p / win, need40(p, win)),
    'official_actuals': {'2026Q1_EPS': 12.28, '2026Q2_EPS': 11.61, 'H1_EPS': 23.89, 'Jul2026_rev_m': 5769.2, 'Aug2026_rev_m': 5840.1,
                         'TTM_EPS_to_2026Q2': 39.01, 'trailing_PE': round(p / 39.01, 1)},
    'bridge': {'pointer': 'asic-common-window.json / asic-common-window.md §5（基準 58.28、熊 34.11、牛 94.50）'},
    'multiple_grid': grid(p, win, [80, 100, 105.9, 120, 148.2]),
    'multiple_required_for_40pct': need40(p, win),
    'four_factors': {'pointer': '主稿 ASIC 課後卡與 asic-common-window.md 已完整列四格；本檔不重複。'},
    'source_urls': [{'url': 'asic-common-window.json', 'type': '本 corpus 正算模型'}, {'url': 'https://udn.com/news/story/7252/9701583', 'type': '外部轉述（統一投顧 8,600 元；proof-extension/claude-sources/udn-3443-20260908.html 已存）'}, {'url': TWSE_URL, 'type': '官方（TWSE 2026-09-16 收盤 6,170）'}],
    'failure_condition': '10/05 九月營收、10/29 Q3 財報若毛利額或營業利益低於 Q2，58.28 的基準要下修；倍數缺口不因這些事件自動補上。',
})

# =====================================================================
# 7. 台積電 2330 — 先進封裝／先進製程
# =====================================================================
p = CLOSE['2330']; sh = 25932370100
# Q2 official: rev 1,270,380 OI 766,603 nonop 95,827 pretax 862,430 tax 155,649 NI(parent) 706,562 EPS 27.25
q3_rev_usd_mid = 45.2  # bn, company guidance 2026-07-16: 44.6–45.8
fx = 32.0              # company Q3 guidance FX, official 2Q26 presentation
q3_rev = q3_rev_usd_mid * fx * 1000
opm = 0.57             # company guidance 56–58%
# Remove Vanguard disposal/mark-to-market gain before carrying Q2 ratios forward.
# Official transcript: NT$63bn pretax, NT$2.24 EPS contribution (rounded).
fs2330 = json.load(open(RAW / '2330-financials-frozen.json'))
q2 = {r['type']: r['value'] / 1e6 for r in fs2330['data'] if r['date'] == '2026-06-30'}
assert abs(q2['GrossProfit'] - q2['OperatingExpenses'] + q2['OTHNOE'] - q2['OperatingIncome']) < 0.001
normalized_nonop = q2['TotalNonoperatingIncomeAndExpense'] - 63000
normalized_parent_ni = q2['EquityAttributableToOwnersOfParent'] - 2.24 * sh / 1e6
normalized_parent_retention = normalized_parent_ni / (q2['PreTaxIncome'] - 63000)
def normalized_eps(operating_income_m):
    return (operating_income_m + normalized_nonop) * normalized_parent_retention / sh * 1e6
e3 = normalized_eps(q3_rev * opm)
e4 = normalized_eps(q3_rev * 1.05 * opm)  # ASSUMPTION +5% QoQ, fixed recurring nonop
e5 = e4; e6 = e4                                   # ASSUMPTION flat
win = e3 + e4 + e5 + e6
mult = 25
rows.append({
    'direction': '先進製程／先進封裝（CoWoS、2nm）', 'ticker': '2330', 'company': '台積電', 'market': 'twse',
    'price_date': PRICE_DATE, 'close': p, 'issued_shares': sh,
    'earnings_window': WINDOW, 'eps': round(win, 2), 'multiple': mult, 'target': round(win * mult, 2),
    'upside': round(pct(win * mult, p), 2),
    'status': 'CONDITIONAL_MODEL_BELOW_40',
    'status_reason': '公司 Q3 指引接上研究假設，先剔除 Q2 世界先進投資處分與評價利益，固定正常化業外，再延伸歸母留存比例：同窗 EPS %.2f 元。現價 2,380 元＝%.1f 倍；25 倍 +%.2f%%；要 +40%% 需 %.2f 倍。這是本輪獲利與倍數假設下的空間，不是由股本大小判定漲幅。' % (win, p / win, pct(win * mult, p), p * 1.4 / win),
    'normalization': {'revision_date': '2026-09-19(Sat)', 'gain_pretax_m': 63000, 'gain_eps_rounded': 2.24, 'recurring_nonop_m': normalized_nonop, 'parent_retention_assumption': normalized_parent_retention, 'source_raw': 'raw/2330-financials-frozen.json', 'limitation': '公司 EPS 貢獻已四捨五入；正常化業外與歸母留存比例外推仍是研究假設，不是未來指引。'},
    'official_actuals': {'2026Q1_EPS': 22.08, '2026Q2_EPS': 27.25, 'H1_EPS': 49.33, '2026Q2_rev_m': 1270380.2, '2026Q2_GM_pct': round(860310.7 / 1270380.2 * 100, 2),
                         '2026Q2_OPM_pct': round(766602.7 / 1270380.2 * 100, 2), 'Jul2026_rev_m': 467580.5, 'Aug2026_rev_m': 514805.3,
                         'TTM_EPS_to_2026Q2': round(17.44 + 19.51 + 22.08 + 27.25, 2), 'trailing_PE': round(p / (17.44 + 19.51 + 22.08 + 27.25), 1)},
    'bridge': {'2026Q3': {'eps': round(e3, 2), 'rev_m': round(q3_rev, 0), 'basis': '公司指引中位 US$45.2B×指引匯率 32.0、營益率 57%%。假設每季正常化業外 %.3f 百萬元、歸母留存比例 %.4f%%，兩者均已剔除 Q2 一次性世界先進利益。' % (normalized_nonop, normalized_parent_retention * 100)},
               '2026Q4': {'eps': round(e4, 2), 'basis': '假設：+5% QoQ（公司全年美元營收 >40% 成長的展望不拆季度）'},
               '2027Q1': {'eps': round(e5, 2), 'basis': '假設：持平 Q4'}, '2027Q2': {'eps': round(e6, 2), 'basis': '假設：持平 Q4'}},
    'multiple_grid': grid(p, win, [18, 20, 22, 25, 27.6, 30]),
    'multiple_required_for_40pct': round(p * 1.4 / win, 2),
    'four_factors': {
        '需求': 'AI 加速器需要先進製程與高密度封裝；台積電供應相關製造能力。公司 7/16 上修全年美元營收展望，是需求進入接單與交付的觀察依據。',
        '台灣角色': '提供先進晶圓代工與 CoWoS 封裝。新製程與海外擴廠也有成本；公司指引提到 2nm 與海外廠對毛利率的稀釋。',
        '供給或規格瓶頸': 'CoWoS 產能、2nm 良率與擴產進度共同影響能交多少貨；掌握產能也要承擔良率、折舊與交期風險。',
        'Q4可回查事件': '10/10 9 月營收、10 月中 Q3 法說（是否落在 US$44.6–45.8B、GM 65–67%）與 Q4 指引。'},
    'source_urls': [
        {'url': 'https://investor.tsmc.com/english/quarterly-results/2026/q2', 'type': '公司原件：Q3 指引、簡報及逐字稿；逐字稿 p3 一次性利益 NT$63bn／EPS 2.24'},
        {'url': 'https://www.chinatimes.com/realtimenews/20260716003037-260410', 'type': '外部轉述（2026-07-16 法說：Q3 US$44.6–45.8B、GM 65–67%、OPM 56–58%、2nm 稀釋 3–4pp）'},
        {'url': 'https://finance.ettoday.net/news/3202256', 'type': '外部轉述（2026-07-16：全年美元營收 >40%、capex US$60–64B）'},
        {'url': 'https://investor.tsmc.com/english/monthly-revenue/2026', 'type': '公司官網（月營收）'},
        {'url': TWSE_URL, 'type': '官方（TWSE 2026-09-16 收盤 2,380）'}],
    'failure_condition': '本檔空間本來就 <40%；若 Q3 GM 低於 65% 或台幣升值讓 NT$ 營收低於指引換算，25 倍下空間再縮。',
})

# =====================================================================
# 8. 欣興 3037 — ABF 載板
# =====================================================================
p = CLOSE['3037']; sh = 1591322600
# Q2 official: rev 42,889.8 GP 10,638.1 (24.08%) opex 4,005.7 OI 6,651.2 nonop 8,924.6 pretax 15,575.8 tax 2,233.4 NI(parent) 13,114.9 minority 227.4 EPS 8.45
jul, aug = 16253.6, 17745.5
q2tax = 2233.4 / 15575.8
minority_q = 230.0
e3, b3 = eps_from(jul + aug + aug, 0.26, 4100, 300, sh, q2tax, minority_q)  # nonop normalised to 300 (NOT 8,924.6)
q4 = (jul + aug + aug) * 1.05
e4, b4 = eps_from(q4, 0.27, 4200, 300, sh, q2tax, minority_q)
e5, b5 = eps_from(q4, 0.27, 4200, 300, sh, q2tax, minority_q)
e6, b6 = eps_from(q4, 0.27, 4200, 300, sh, q2tax, minority_q)
win = e3 + e4 + e5 + e6
mult = 25
rows.append({
    'direction': 'ABF 載板（AI GPU／HPC）', 'ticker': '3037', 'company': '欣興', 'market': 'twse',
    'price_date': PRICE_DATE, 'close': p, 'issued_shares': sh,
    'earnings_window': WINDOW, 'eps': round(win, 2), 'multiple': mult, 'target': round(win * mult, 2),
    'upside': round(pct(win * mult, p), 2),
    'status': 'CONDITIONAL_MODEL_BELOW_40',
    'status_reason': 'Q2 EPS 8.45 元裡業外 89.2 億（利息倍增、權益法與金融資產評價轉盈、深圳聯能處分利益），營業利益只有 66.5 億；本業 Q2 EPS 約 %.2f 元。用 8 月營收 177 億年增 56%% 與 ABF 漲價 15–20%% 做條件橋，同窗本業 EPS %.1f 元，現價 %.0f 元＝%.1f 倍；+40%% 需 %.0f 倍。把 8.45 直接年化會把一次性處分當成四季都有。' % (6651.2 * (1 - q2tax) * 1e6 / sh, win, p, p / win, need40(p, win)),
    'official_actuals': {'2026Q1_EPS': 3.28, '2026Q2_EPS': 8.45, 'H1_EPS': 11.73, '2026Q2_rev_m': 42889.8, '2026Q2_GM_pct': 24.08, '2026Q2_OI_m': 6651.2,
                         '2026Q2_nonop_m': 8924.6, '2026Q2_pretax_m': 15575.8, 'Jul2026_rev_m': jul, 'Aug2026_rev_m': aug, 'Aug_YoY_pct': round(pct(17745.519, 11356.606), 2),
                         'TTM_EPS_to_2026Q2': round(1.44 + 2.32 + 3.28 + 8.45, 2), 'trailing_PE': round(p / (1.44 + 2.32 + 3.28 + 8.45), 1)},
    'bridge': {'2026Q3': {'eps': round(e3, 2), **b3, 'basis': '官方 7+8 月 340 億；假設 9 月＝8 月；GM 26%（Q2 24.08% ＋ ABF 漲價）；業外正常化 3 億；少數股權 2.3 億'},
               '2026Q4': {'eps': round(e4, 2), **b4, 'basis': '假設：+5% QoQ、GM 27%'},
               '2027Q1': {'eps': round(e5, 2), **b5, 'basis': '假設：持平 Q4'}, '2027Q2': {'eps': round(e6, 2), **b6, 'basis': '假設：持平 Q4'}},
    'multiple_grid': grid(p, win, [15, 20, 25, 30, 40]),
    'multiple_required_for_40pct': need40(p, win),
    'four_factors': {
        '需求': 'AI GPU／HPC 用 ABF 載板；公司：ABF 佔營收 52%、AI 相關上半年約 60%、下半年目標 70%、Blackwell 供應鏈市占約三成（2026-07-29 法說）。',
        '台灣角色': '全球 ABF 龍頭；2026 capex 三度上修至 537 億元、80% 以上投 ABF；T-glass 缺貨延續到 2028（公司說法）。',
        '供給或規格瓶頸': 'T-glass 與高階 ABF 產能；ABF 2026 漲幅估 15–20%（公司）；新廠折舊在 2027–2028 才進來。',
        'Q4可回查事件': '10 月 9 月營收是否站穩 170 億以上、11 月中 Q3 財報 GM 是否 ≥ 26%、業外是否回到個位數億。'},
    'source_urls': [
        {'url': 'https://news.cnyes.com/news/id/6548888', 'type': '外部轉述（2026-07-29：Q2 純益 131.15 億、業外 89.24 億含利息、權益法、金融資產評價、深圳聯能處分）'},
        {'url': 'https://cmnews.com.tw/article/cmoney-ad0e49b7-8b4f-11f1-896e-0247e0b10160', 'type': '外部轉述（2026-07-29 法說：ABF 52%、AI 60%→70%、capex 537 億、T-glass 缺到 2028、ABF 漲 15–20%）'},
        {'url': 'https://news.cnyes.com/news/id/6600408', 'type': '外部轉述（8 月營收 177.46 億、年增 56.26%）'},
        {'url': TWSE_URL, 'type': '官方（TWSE 2026-09-16 收盤 961）'}],
    'failure_condition': '本檔已 <40%；若 Q3 GM 未達 26% 或 9 月營收回落 160 億以下，條件橋再降；若市場繼續把 8.45 當常態，那是倍數不是盈利。',
})

# =====================================================================
# 9. 華城 1519 — 重電／電網
# =====================================================================
p = CLOSE['1519']; sh = 347468929
jul, aug = 2049.9, 1916.4
nm = 1021.3 / 5455.7  # Q2 parent net margin 18.7%
q3_rev = jul + aug + aug
q4_rev = 8096.6 * 1.125          # ASSUMPTION: Q4 2025 × (1 + Aug YoY 12.5%)
h1_2027_rev = (4756.5 + 5455.7) * 1.125
e3 = q3_rev * nm * 1e6 / sh; e4 = q4_rev * nm * 1e6 / sh; e56 = h1_2027_rev * nm * 1e6 / sh
win = e3 + e4 + e56
mult = 30
rows.append({
    'direction': '重電／電網（變壓器、AIDC 電力）', 'ticker': '1519', 'company': '華城', 'market': 'twse',
    'price_date': PRICE_DATE, 'close': p, 'issued_shares': sh,
    'share_basis': {'effective_date': '2026-09-04(Fri)',
                   'original_shares': 315880844, 'stock_dividend_shares': 31588085,
                   'source': 'https://www.moneydj.com/KMDJ/news/newsviewer.aspx?a=a36754f2-929a-45a8-9b33-2b692384a6b2',
                   'source_type': '2026-08-31(Mon) 公司公開資訊觀測站公告轉載；新股9/4上市，早於9/16估值日',
                   'correction': 'R79修正舊分母315880800；營運假設與30倍研究倍數不變'},
    'earnings_window': WINDOW, 'eps': round(win, 2), 'multiple': mult, 'target': round(win * mult, 2),
    'upside': round(pct(win * mult, p), 2),
    'status': 'CONDITIONAL_MODEL_BELOW_40',
    'status_reason': '訂單能見度到 2028、交期 2.5–3 年是真的，但認列是工程進度：H1 EPS 6.52 元、8 月營收年增只有 12.5%%。用 Q2 淨利率 18.7%% 與 +12.5%% 成長做同窗橋得 EPS %.1f 元；現價 706 元＝%.1f 倍；30 倍 %.1f%%；+40%% 需 %.0f 倍。FactSet 目標 1,035 元對 2026 EPS 21.16 隱含 49 倍，本檔不採用。' % (win, p / win, pct(win * mult, p), need40(p, win)),
    'official_actuals': {'2026Q1_EPS': 3.29, '2026Q2_EPS': 3.23, 'H1_EPS': 6.52, '2026Q2_rev_m': 5455.7, '2026Q2_GM_pct': round(2373.4 / 5455.7 * 100, 2),
                         '2026Q2_net_margin_pct': round(nm * 100, 2), 'Jul2026_rev_m': jul, 'Aug2026_rev_m': aug, 'Aug_YoY_pct': round(pct(1916.427, 1703.482), 2),
                         'TTM_EPS_to_2026Q2': round(3.45 + 5.31 + 3.29 + 3.23, 2), 'trailing_PE': round(p / (3.45 + 5.31 + 3.29 + 3.23), 1)},
    'bridge': {'2026Q3': {'eps': round(e3, 2), 'rev_m': round(q3_rev, 1), 'basis': '官方 7+8 月 39.7 億；假設 9 月＝8 月；淨利率沿用 Q2 18.7%'},
               '2026Q4': {'eps': round(e4, 2), 'rev_m': round(q4_rev, 1), 'basis': '假設：Q4 2025 81.0 億 × 1.125（8 月年增）'},
               '2027H1': {'eps': round(e56, 2), 'rev_m': round(h1_2027_rev, 1), 'basis': '假設：2026H1 × 1.125'}},
    'multiple_grid': grid(p, win, [20, 25, 30, 40, 49]),
    'multiple_required_for_40pct': need40(p, win),
    'four_factors': {
        '需求': '北美電網汰換與 AIDC 變壓器；公司：已承接 2028 年訂單、交期由 2 年拉長到 2.5–3 年；市場估 AIDC 2026 佔比 >10%。',
        '台灣角色': '台灣重電三雄之一，美國 UL 認證變壓器出口；瓶頸是產能與工程認列節奏。',
        '供給或規格瓶頸': '大型變壓器全球缺、交期長是護城河也是認列上限：訂單多不等於本季營收多（8 月年增 12.5%）。',
        'Q4可回查事件': '10 月 9 月營收、11 月中 Q3 財報淨利率是否守 18%、公司是否公布新 backlog 金額。'},
    'source_urls': [
        {'url': 'https://cmnews.com.tw/article/newsyoudeservetoknow-fb59db47-41c6-11f1-ae62-6b3c76ac6ecb', 'type': '外部轉述（市場估 2026 營收 330.6 億 +35%、EPS 20.9；AIDC 訂單 >150 億）'},
        {'url': 'https://today.line.me/tw/v3/article/Gg5KVMY', 'type': '外部整理（FactSet：2026 EPS 21.16、目標價 1,035）'},
        {'url': 'https://blog.fugle.tw/post/earnings-call-1519-2025-12-12', 'type': '外部轉述（2025-12-12 法說：交期 2.5–3 年、承接 2028 訂單）'},
        {'url': TWSE_URL, 'type': '官方（TWSE 2026-09-16 收盤 706）'},
        {'url': 'https://www.moneydj.com/KMDJ/news/newsviewer.aspx?a=a36754f2-929a-45a8-9b33-2b692384a6b2',
         'type': '公司公告轉載（2026-08-31：增資後347,468,929股，2026-09-04新股上市；R79據此修正估值分母）'}],
    'failure_condition': '本檔 <40%；若 Q3 淨利率跌破 16% 或 9 月營收年減，條件橋再降。Q4收入認列與淨利率提高時須重算獲利，不能把多年訂單直接當成本季收入。',
})

# =====================================================================
# 10. 昇達科 3491 — 低軌衛星／高速互連
# =====================================================================
p = CLOSE['3491']; sh = ISSUED['3491']
nm_q1 = 253.1 / 1020.2  # Q1 net margin 24.8% (Q2 34.1% inflated by 補償金 → not used)
q3_rev = 902.0 * 1.172   # company: Q3 > Q2 (~+17.2% per 2026-08-06 report)
q4_rev = 1100.0          # company: Q4 to exceed prior record 1,020; 1,100 is my number
h1_27 = 1922.2 * 1.20    # ASSUMPTION: "2027 明顯優於 2026" → +20% over 2026H1
e3 = q3_rev * nm_q1 * 1e6 / sh; e4 = q4_rev * nm_q1 * 1e6 / sh; e56 = h1_27 * nm_q1 * 1e6 / sh
win = e3 + e4 + e56
mult = 35
rows.append({
    'direction': '低軌衛星／高速互連（併巨頻）', 'ticker': '3491', 'company': '昇達科', 'market': 'tpex',
    'price_date': PRICE_DATE, 'close': p, 'issued_shares': sh,
    'earnings_window': WINDOW, 'eps': round(win, 2), 'multiple': mult, 'target': round(win * mult, 2),
    'upside': round(pct(win * mult, p), 2),
    'status': 'CONDITIONAL_MODEL_BELOW_40',
    'status_reason': 'Q2 EPS 4.47 含客戶備料補償金（GM 55.6%%）與業外 114 百萬，用 Q1 淨利率 24.8%% 較誠實。按公司「Q3 > Q2、Q4 創高、2027 明顯優於 2026」做橋得同窗 EPS %.1f 元；現價 1,440 元＝%.0f 倍；35 倍 %.1f%%；+40%% 需 %.0f 倍。巨頻 51%% 以現金 17 億併購，不稀釋股數但要扣少數股權（本檔未扣，偏樂觀）。' % (win, p / win, pct(win * mult, p), need40(p, win)),
    'official_actuals': {'2026Q1_EPS': 3.68, '2026Q2_EPS': 4.47, 'H1_EPS': 8.15, '2026Q2_rev_m': 902.0, '2026Q2_GM_pct': round(501.5 / 902.0 * 100, 2),
                         '2026Q2_nonop_m': 114.3, '2026Q1_net_margin_pct': round(nm_q1 * 100, 2), 'Jul2026_rev_m': 230.1, 'Aug2026_rev_m': 321.2,
                         'Aug_YoY_pct': round(pct(321.180, 166.254), 2), 'TTM_EPS_to_2026Q2': round(1.33 + 3.23 + 3.68 + 4.47, 2),
                         'trailing_PE': round(p / (1.33 + 3.23 + 3.68 + 4.47), 1)},
    'bridge': {'2026Q3': {'eps': round(e3, 2), 'rev_m': round(q3_rev, 1), 'basis': '公司：Q3 優於 Q2（外部轉述季增約 17.2%）；淨利率用 Q1 24.8%'},
               '2026Q4': {'eps': round(e4, 2), 'rev_m': q4_rev, 'basis': '公司：Q4 全年高峰、超過 10.2 億；11.0 億是我的數字'},
               '2027H1': {'eps': round(e56, 2), 'rev_m': round(h1_27, 1), 'basis': '假設：2026H1 × 1.20（公司只說 2027 明顯優於 2026）'}},
    'multiple_grid': grid(p, win, [25, 35, 50, 90, 125]),
    'multiple_required_for_40pct': need40(p, win),
    'four_factors': {
        '需求': '低軌衛星地面站／使用者終端的微波元件；客戶改版 7 月結束、8 月出貨恢復、兩筆新訂單（2026-08-06 公司轉述）；併巨頻切入 AI 資料中心 RF／高速訊號。',
        '台灣角色': '微波被動元件與濾波器的台灣龍頭；2026 capex >10 億。',
        '供給或規格瓶頸': '瓶頸在單一大客戶改版節奏（Q2 營收季減 11.6% 就是例子），不在產能；8 月年增 93% 含併表。',
        'Q4可回查事件': '10 月 9 月營收（Q3 是否 ≥ 10.6 億）、11 月中 Q3 財報 GM 是否回到 45–50%（沒有補償金）、巨頻併表後少數股權金額。'},
    'source_urls': [
        {'url': 'https://news.cnyes.com/news/id/6562930', 'type': '外部轉述（2026-08-06：Q2 9.02 億、GM 55.6%、EPS 4.47；Q3 > Q2、Q4 > 10.2 億；2027 明顯優於 2026；併巨頻 51% 17 億）'},
        {'url': 'https://n.yam.com/Article/20260907229170', 'type': '外部評論（2026-09-07：股價破 1,500、本益比 120 倍的質疑）'},
        {'url': TPEX_URL, 'type': '官方（TPEx 2026-09-16 收盤 1,440、發行股數 68,805,125）'},
        {'url': 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockFinancialStatements&data_id=3491', 'type': 'MOPS 季報轉載（FinMind）'}],
    'failure_condition': '本檔 <40%；客戶再改版或巨頻併表後毛利被拉低，條件橋再降。',
})

# =====================================================================
# 11. 順達 3211 — BBU／電池模組
# =====================================================================
p = CLOSE['3211']; sh = ISSUED['3211']
jul, aug = 1228.7, 1676.8
nm = 0.065  # between Q2 5.9% and H1 7.7%
q3_rev = jul + aug + 1500.0  # ASSUMPTION: Sep 15.0 億
q4_rev = 3984.0 * 1.15       # ASSUMPTION: Q4 2025 × 1.15 (Jul/Aug YoY +21%/+17%)
h1_27 = 6836.0 * 1.15
e3 = q3_rev * nm * 1e6 / sh; e4 = q4_rev * nm * 1e6 / sh; e56 = h1_27 * 0.07 * 1e6 / sh
win = e3 + e4 + e56
mult = 24  # AES-KY research multiple in latest-comparison.json (BBU peer)
rows.append({
    'direction': 'BBU 備援電源／電池模組', 'ticker': '3211', 'company': '順達', 'market': 'tpex',
    'price_date': PRICE_DATE, 'close': p, 'issued_shares': sh,
    'earnings_window': WINDOW, 'eps': round(win, 2), 'multiple': mult, 'target': round(win * mult, 2),
    'upside': round(pct(win * mult, p), 2),
    'status': 'CONDITIONAL_MODEL_BELOW_40',
    'status_reason': 'H1 EPS 3.40 元（公司法說 2026-07-29 原件），Q2 營益率降到 6.5%%；8 月營收 16.8 億年增 17%%。用 6.5–7%% 淨利率做橋得同窗 EPS %.2f 元；現價 370 元＝%.0f 倍；用 AES 的 24 倍 %.1f%%；+40%% 需 %.0f 倍。2025H1 EPS 4.96 含土地開發業外 6.49 億，本檔不重演。' % (win, p / win, pct(win * mult, p), need40(p, win)),
    'official_actuals': {'2026Q1_EPS': 2.05, '2026Q2_EPS': 1.35, 'H1_EPS': 3.40, 'H1_rev_m': 6836, 'H1_GM_pct': 16.9, 'H1_OPM_pct': 9.5, '2026Q2_OPM_pct': 6.5,
                         'Jul2026_rev_m': jul, 'Aug2026_rev_m': aug, 'Aug_YoY_pct': round(pct(1676.806, 1429.009), 2),
                         'TTM_EPS_to_2026Q2': round(1.56 + 2.52 + 2.05 + 1.35, 2), 'trailing_PE': round(p / (1.56 + 2.52 + 2.05 + 1.35), 1)},
    'bridge': {'2026Q3': {'eps': round(e3, 2), 'rev_m': round(q3_rev, 1), 'basis': '官方 7+8 月 29.1 億；假設 9 月 15.0 億；淨利率 6.5%'},
               '2026Q4': {'eps': round(e4, 2), 'rev_m': round(q4_rev, 1), 'basis': '假設：Q4 2025 39.8 億 × 1.15；公司說 Q4 新增 CSP 與 8kW／12kW 機種'},
               '2027H1': {'eps': round(e56, 2), 'rev_m': round(h1_27, 1), 'basis': '假設：2026H1 × 1.15、淨利率 7%'}},
    'multiple_grid': grid(p, win, [12, 15, 20, 24, 30]),
    'multiple_required_for_40pct': need40(p, win),
    'four_factors': {
        '需求': '資料中心機櫃級 BBU（備援電池）與 NB 電池模組；公司 Q2 法說列 Q4 新增 CSP、8kW／12kW 機種（challengers-research.md 已引）。',
        '台灣角色': 'NB 電池模組二哥轉 BBU；生產在蘇州、桃園 A7、泰國。',
        '供給或規格瓶頸': '瓶頸是毛利：H1 GM 16.9%、Q2 OPM 6.5%；BBU 佔比要拉高才會改變利潤結構，公司未給占比數字。',
        'Q4可回查事件': '10 月 9 月營收、11 月中 Q3 財報 OPM 是否回到 9% 以上、新 CSP 是否進營收。'},
    'source_urls': [
        {'url': '3211-20260729.pdf', 'type': '公司原件（2026-07-29 Q2 法說簡報，本 corpus 已存：H1 營收 68.36 億、GM 16.9%、OPM 9.5%、EPS 3.40）'},
        {'url': 'https://gfe-desktop.cnyes.com/news/id/6597559', 'type': '外部轉述（2026-09-04：BBU 出貨與 Q4 新增 CSP；challengers-research.md 已引）'},
        {'url': TPEX_URL, 'type': '官方（TPEx 2026-09-16 收盤 370、發行股數 154,394,021）'},
        {'url': 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockMonthRevenue&data_id=3211', 'type': 'MOPS 月營收轉載（FinMind）'}],
    'failure_condition': '本檔 <40%；Q3 OPM 若再降或 Q4 CSP 延後，條件橋再降。',
})

# =====================================================================
# Codex-line challenges (things I think are wrong or need a decision)
# =====================================================================
gb_open, gb_close = OPEN['2376'], CLOSE['2376']
ch_open, ch_close = OPEN['8210'], CLOSE['8210']
challenges.append({
    'id': 'C1', 'file': 'original-candidate-bridge-20260918.md / .json',
    'claim': '技嘉 9/16「收盤」344.50、勤誠「收盤」884 —— 兩個數字都是 TWSE 原始列的**開盤價**（index 5），收盤價（index 8）是 350.00 與 883.00。同一份 original-candidates-price-20260916.json 的 raw 列就能對出來。',
    'evidence': {'2376_open': gb_open, '2376_close': gb_close, '8210_open': ch_open, '8210_close': ch_close},
    'consequence': {'技嘉_487_gap_pct_corrected': round(pct(487, gb_close), 2), '技嘉_490_gap_pct_corrected': round(pct(490, gb_close), 2),
                    '技嘉_487_gap_pct_as_written': round(pct(487, gb_open), 2), '技嘉_490_gap_pct_as_written': round(pct(490, gb_open), 2),
                    '勤誠_1.5x_gap_pct_corrected': round(pct(1246.21, ch_close), 2), '勤誠_2.0x_gap_pct_corrected': round(pct(1453.60, ch_close), 2)},
    'impact': '技嘉的「+41.36%／+42.24% 外部情境」改為 +39.14%／+40.00%：487 元線索掉到四成以下，只剩 490 元剛好壓線。結論方向不變（仍是條件席），但主稿「技嘉外部線索 +41.98–42.86%」那句與 bridge 的 41.36/42.24 兩套數字本來就對不上，現在兩套都要換。',
})
challenges.append({
    'id': 'C2', 'file': 'latest-comparison.json 智邦 2345',
    'claim': '25 倍「研究折讓」的來源是 5 月 25→35 倍的媒體交叉歸因；同一份 FactSet 2026-09-11 把 2026 EPS 中位數由 89.16 下修到 87.47。我們的 2026 pro forma 84.59 比共識低是好事，但同窗 102.59 元是把 2027H1 算成比 2026H2 高多少？bridge 沒有把 2027H1 的季增假設單獨列成一格可被 10/29 之後證偽的數字。',
    'ask': '請把智邦 2027Q1／Q2 兩季的營收與毛利率假設攤成兩列（像本檔每檔的 bridge 那樣），否則 39.39% 這個「差 0.61 個百分點」的判斷，讀者無法知道它對哪個假設最敏感。',
})
challenges.append({
    'id': 'C3', 'file': '主稿 20 方向表「ASIC」列',
    'claim': '該列只列創意為評分代表、世芯標「Q2 官方簡報本輪查不到」。世芯 2026-08-26 公司新聞稿與 2026-08-20 法說摘要都可取得（見本檔 3661 source_urls），且 7、8 月官方月營收已是 Q2 全季的 2.1 倍。ASIC 方向的「現價估值待補」可以用世芯補上，且它是本輪唯一在合理折讓倍數（25 倍）下跨 40% 的新名字。',
    'ask': '請 Codex 對決 25 倍：若你認為量產型 ASIC 只值 ≤ 20 倍，那 40%% 消失（20 倍 +%.0f%%）；若你接受 FactSet 隱含 43 倍的一半，它就跨線。這是倍數裁決不是資料缺口。' % pct(rows[3]['eps'] * 20, CLOSE['3661']),
})
challenges.append({
    'id': 'C4', 'file': '主稿光通訊卡「本輪只取得價格與族群歸類；基本面未對帳」（上詮、波若威）',
    'claim': '官方季報一直都在 MOPS：上詮 H1 EPS −1.20、波若威 H1 本業營益 45 百萬元／業外 301 百萬元。「待補」在這兩檔不是研究進度問題，而是**算完會被排除**：一檔沒有正 EPS，一檔的 EPS 是金融資產評價。主稿把「待補≠輸」講得很對，但這兩檔補完就是「不合格」，課堂上可以直接用它們示範 UNQUALIFIED 這個狀態。',
})

# =====================================================================
# the 20 directions, with what exists now
# =====================================================================
directions = [
    ('ODM／伺服器', '緯創 3231', '已建模型 +47.05%', '唯一跨 40% 的同窗基準'),
    ('高速交換器', '智邦 2345', '已建模型 +39.39%', '見 C2'),
    ('散熱', '奇鋐 3017', '已建模型 +28.24%', '—'),
    ('NOR／一般 DRAM', '華邦 2344', '已建模型 +42.84%（計新 CB 39.30–40.41%）', '—'),
    ('CCL', '聯茂 6213／台燿 6274', '已建模型 +25.30%／−3.02%', '—'),
    ('光通訊／矽光子', '光聖 6442', '已建模型 +17.08%', '本檔補：聯亞（條件橋 <40%）、上詮（UNQUALIFIED）、波若威（UNQUALIFIED）'),
    ('ASIC', '創意 3443', '有 EPS 無倍數', '本檔補：世芯（25 倍跨 40%，倍數待對決）、巨有（<40%，本業下滑）'),
    ('BBU 備援電源', 'AES-KY 6781', '已建模型 +35.64%', '本檔補：順達（<40%）'),
    ('半導體製程耗材', '中砂 1560', '已建模型 −27.39%', '—'),
    ('先進封裝', '台積電 2330／日月光 3711', '有原件未建模', '本檔補：台積電（25 倍 <40%；正常化一次性利益後，約需 29.98 倍才 +40%）'),
    ('ABF 載板', '欣興 3037／南電 8046', '有原件未建模', '本檔補：欣興（本業同窗 <40%；Q2 業外 89 億不可年化）'),
    ('重電／電網', '華城 1519／中興電 1513', '有原件未建模', '本檔補：華城（<40%）'),
    ('先進製程廠務', '漢唐 2404／帆宣 6196', '有原件未建模', '未補（工程認列跨期，Q4 事件弱；優先序低）'),
    ('被動元件', '國巨 2327／立隆電 2472', '有原件未建模', '未補（需求 1 分；優先序低）'),
    ('藥品／CDMO', '藥華藥 6446', '有原件未建模', '未補（非 AI 資本支出鏈，適合當獨立風險席；需要商業化銷售季報才有分子）'),
    ('金融', '凱基金 2883', 'PB 同口徑 +5–23%', '已算完，<40%'),
    ('資訊服務', '零壹 3029', '有原件未建模', '未補（單一代表、利潤薄）'),
    ('醫材／隱形眼鏡', '視陽 6782', '有原件未建模', '未補'),
    ('塑化', '南亞 1303', '有原件未建模', '未補（報酬紀錄不是盈利證據）'),
    ('低軌衛星', '昇達科 3491', '僅線索', '本檔補：昇達科（<40%）'),
]

# ---------- write JSON ----------
data = {
    'title': 'R18 未建模方向同窗條件橋（2026H2–2027H1）',
    'research_date': RESEARCH_DATE, 'price_date': PRICE_DATE, 'earnings_window': WINDOW,
    'method': {
        'price_source': 'raw/twse-20260916.json + raw/tpex-20260916.json（官方全市場收盤，proof-extension 既有 receipt）',
        'financial_source': 'MOPS 季報／月營收經 FinMind v4 轉載；raw JSON 與 sha256 在 .tmp/course-gap-closure-20260918-r18/raw/finmind-receipts.json',
        'bridge_rule': '每季 EPS ＝（營收×毛利率 − 營業費用 ＋ 業外）×（1−稅率）÷ 發行股數；每一格標「公司指引／官方實績／假設」；業外一律正常化，不年化一次性利益',
        'status_vocab': {'UNQUALIFIED_FOR_SAME_WINDOW_MODEL': '缺可靠 EPS／倍數／股數或分子非營運，不建模型、不給目標價',
                         'CONDITIONAL_MODEL_BELOW_40': '可建條件橋，但在列出的研究倍數下 <40%',
                         'CONDITIONAL_MODEL_40_ONLY_AT_STATED_MULTIPLE': '在本檔明列的研究倍數下 ≥40%；倍數本身是待對決的裁決'},
        'no_multiple_inflation': '本檔沒有為了湊檔數提高任何倍數；世芯 25 倍低於 FactSet 隱含 43 倍與 trailing 46.4 倍。'},
    'headline': {
        'count_unqualified': sum(1 for r in rows if r['status'].startswith('UNQUALIFIED')),
        'count_conditional_below_40': sum(1 for r in rows if r['status'] == 'CONDITIONAL_MODEL_BELOW_40'),
        'count_conditional_ge_40_at_stated_multiple': sum(1 for r in rows if r['status'] == 'CONDITIONAL_MODEL_40_ONLY_AT_STATED_MULTIPLE'),
        'names_ge_40_at_stated_multiple': [r['company'] for r in rows if r['status'] == 'CONDITIONAL_MODEL_40_ONLY_AT_STATED_MULTIPLE'],
        'verdict': '補完 11 檔後，嚴格同窗模型仍只有緯創一檔在既有基準假設下跨 40%；世芯在 25 倍下跨線但倍數需對決；其餘 9 檔不是不合格就是 <40%。3–5 檔各 40–50% 在 2026-09-16 價格下無法誠實湊滿。'},
    'directions_20': [{'direction': d, 'representative': r, 'existing_evidence': e, 'r18_addition': a} for d, r, e, a in directions],
    'models': rows,
    'codex_challenges': challenges,
    'normalization_revision': '2026-09-19(Sat)',
    'input_hashes': {'raw/2330-financials-frozen.json': sha(RAW / '2330-financials-frozen.json'), 'raw/twse-20260916.json': sha(RAW / 'twse-20260916.json'), 'raw/tpex-20260916.json': sha(RAW / 'tpex-20260916.json')},
}
OUT_JSON.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')

# ---------- write MD ----------
L = []
L.append('# R18 未建模方向：同一價格日、同一獲利窗口的條件橋（2026-09-18(Fri)）\n')
L.append('**結論先講：補完 11 檔（指定 5 檔＋加做 6 檔）之後，嚴格同窗模型還是只有緯創一檔在既有基準假設下跨 40%%。** 新名字裡只有世芯-KY 在 25 倍研究折讓下跨線（基準 +%.1f%%；9 月＝7 月、GM 21%% 的低情境只有 +%.1f%%；20 倍下基準只剩 +%.1f%%），那條線由倍數與 Q3 毛利率決定，不是資料缺口；其餘 9 檔要嘛不合格（上詮、波若威、創意的倍數），要嘛在可辯護的倍數下低於 40%%。所以「3–5 檔各 40–50%%」在 2026-09-16(Wed) 的價格下**無法誠實湊滿**，本檔把「為什麼湊不滿」逐檔算給你看。\n' % (rows[3]['upside'], rows[3]['sensitivity']['gap_at_25x']['low'], rows[3]['sensitivity']['gap_at_20x']['base']))
L.append('價格：%s 官方收盤（TWSE／TPEx 全市場檔，與 proof-extension 既有 receipt 同一份）。獲利窗口：%s。每季 EPS ＝（營收×毛利率 − 營業費用 ＋ 業外）×（1−稅率）÷ 發行股數；每一格標明是**官方實績、公司指引、還是我的假設**。業外一律正常化，一次性利益不年化。倍數沒有為了湊檔數調高。重算：`python3 r18-unmodeled-directions-20260918.py`。\n' % (PRICE_DATE, WINDOW))
L.append('## 一、20 個方向現在有什麼\n')
L.append('|方向|代表|既有證據|本檔補了什麼|\n|---|---|---|---|')
for d, r, e, a in directions:
    L.append(f'|{d}|{r}|{e}|{a}|')
L.append('')
L.append('## 二、11 檔逐檔結果（先看表，算式在第三節）\n')
L.append('|公司|9/16 收盤|H1 2026 官方 EPS|同窗 EPS（條件）|倍數|條件價|空間|狀態|\n|---|---:|---:|---:|---:|---:|---:|---|')
for r in rows:
    h1 = r['official_actuals'].get('H1_EPS')
    L.append('|%s %s|%s|%s|%s|%s|%s|%s|`%s`|' % (
        r['company'], r['ticker'], f"{r['close']:,.2f}", h1,
        r['eps'] if r['eps'] is not None else '—', r['multiple'] if r['multiple'] else '—',
        f"{r['target']:,.2f}" if r['target'] else '—', f"{r['upside']:+.2f}%" if r['upside'] is not None else '—', r['status']))
L.append('')
L.append('讀法：`UNQUALIFIED_FOR_SAME_WINDOW_MODEL`＝分子不成立，不給價；`CONDITIONAL_MODEL_BELOW_40`＝橋接得起來但在列出的倍數下不到四成；`CONDITIONAL_MODEL_40_ONLY_AT_STATED_MULTIPLE`＝只在本檔明列的倍數下跨線，倍數要被對決。\n')
L.append('## 三、逐檔：四格、算式、失效條件\n')
for r in rows:
    L.append(f"### {r['company']} {r['ticker']}｜{r['direction']}\n")
    L.append(f"**狀態 `{r['status']}`** — {r['status_reason']}\n")
    ff = r['four_factors']
    if 'pointer' in ff:
        L.append(f"四格：{ff['pointer']}\n")
    else:
        L.append('|四格|內容|\n|---|---|')
        for k in ('需求', '台灣角色', '供給或規格瓶頸', 'Q4可回查事件'):
            L.append(f'|{k}|{ff[k]}|')
        L.append('')
    oa = r['official_actuals']
    L.append('官方實績（MOPS 季報／月營收）：' + '；'.join(f'{k}={v}' for k, v in oa.items()) + '\n')
    if r['bridge'] and 'pointer' not in r['bridge']:
        L.append('|季|條件 EPS|依據|\n|---|---:|---|')
        for q, b in r['bridge'].items():
            extra = ''
            if 'rev_m' in b:
                extra = f"（營收 {b['rev_m']:,.0f} 百萬" + (f"、GM {b['gm']*100:.1f}%、營益 {b['oi_m']:,.0f}、稅後 {b['ni_m']:,.0f}" if 'gm' in b else '') + '）'
            L.append(f"|{q}|{b['eps']}|{b['basis']}{extra}|")
        L.append(f"|**同窗合計**|**{r['eps']}**|現價 ÷ 同窗 EPS ＝ {r['close']/r['eps']:.1f} 倍；+40% 需 {r['multiple_required_for_40pct']} 倍|\n")
    elif r['bridge'] and 'pointer' in r['bridge']:
        L.append(f"橋接：{r['bridge']['pointer']}\n")
    if r.get('multiple_grid'):
        L.append('倍數格：' + '；'.join(f"{g['multiple']}x→{g['value']:,.0f}（{g['gap_pct']:+.1f}%）" for g in r['multiple_grid']) + '\n')
    if r.get('sensitivity'):
        s = r['sensitivity']
        L.append(f"敏感度：同窗 EPS 低／基準／高 ＝ {s['window_eps_low_SepEqJul_GM21']}／{s['window_eps_base']}／{s['window_eps_high_GM27']}；25 倍空間 {s['gap_at_25x']['low']:+.1f}%／{s['gap_at_25x']['base']:+.1f}%／{s['gap_at_25x']['high']:+.1f}%；20 倍 {s['gap_at_20x']['low']:+.1f}%／{s['gap_at_20x']['base']:+.1f}%／{s['gap_at_20x']['high']:+.1f}%。\n")
    if r.get('external_cross_check'):
        x = r['external_cross_check']
        L.append(f"外部對帳：{x['consistency']} FactSet 目標 {x['FactSet_2026-08-22']['target_median']:,} 元對 9/16 是 {x['FactSet_2026-08-22']['target_gap_vs_0916_close_pct']:+.1f}%，隱含 2026 本益比 {x['FactSet_2026-08-22']['implied_2026_PE_at_target']} 倍——那是外部 12 個月目標，不是本檔同窗基準。\n")
    if r.get('arithmetic_only_condition'):
        L.append(f"純算術條件（不是模型）：{r['arithmetic_only_condition']['note']}\n")
    if r.get('what_would_change_the_verdict'):
        L.append(f"改判條件：{r['what_would_change_the_verdict']}\n")
    L.append('來源：')
    for s in r['source_urls']:
        L.append(f"- {s['url']} — {s['type']}")
    if r.get('source_limit'):
        L.append(f"- 證據限制：{r['source_limit']}")
    L.append(f"\n失效條件：{r['failure_condition']}\n")
L.append('## 四、我認為 Codex 現行主線或數字有問題的地方\n')
for c in challenges:
    L.append(f"**{c['id']}｜{c['file']}** — {c['claim']}")
    if 'evidence' in c:
        L.append('  證據：`' + json.dumps(c['evidence'], ensure_ascii=False) + '`')
    if 'consequence' in c:
        L.append('  後果：`' + json.dumps(c['consequence'], ensure_ascii=False) + '`')
    if 'impact' in c:
        L.append(f"  影響：{c['impact']}")
    if 'ask' in c:
        L.append(f"  請回應：{c['ask']}")
    L.append('')
L.append('## 五、對「3–5 檔各 40–50%」的裁決建議\n')
L.append('既有 10 檔與本檔 11 筆橋接合計 20 家公司（創意重複一筆），在既有基準假設下跨 40% 的只有緯創；世芯要一個倍數裁決；華邦、智邦、技嘉壓在線上下 1–2 個百分點。**課程應改成「研究優先序＋候選分級」，不硬湊 3–5 檔。** 理由不是保守，而是：把條件席寫成達標席，學員帶走的是錯的方法（拿外部目標價當可重算模型）；把三檔壓線名單攤開，學員帶走的是對的方法（同價格日、同窗口、同稀釋、同倍數，然後看誰在 Q4 被證實）。分級建議：A 級「既有基準假設下跨線」緯創；B 級「跨線但有一個待裁決假設」世芯（倍數）、華邦（CB 條款）、智邦（0.61 個百分點）、技嘉（490 元線索剛好 +40.00%，到價期限未明）；C 級「條件橋 <40%」聯亞、台積電、欣興、華城、昇達科、順達、巨有、奇鋐、AES、聯茂、光聖、勤誠；D 級「不合格」上詮、波若威、創意（倍數）、台燿、中砂。')
L.append('\n本檔不改主稿、不改驗收矩陣、不 commit；Codex 讀原文後逐條回應第四節。')
OUT_MD.write_text('\n'.join(L) + '\n')
print('wrote', OUT_MD.name, OUT_JSON.name)
for r in rows:
    print(r['ticker'], r['company'], r['close'], 'winEPS', r['eps'], 'mult', r['multiple'], 'upside', r['upside'], r['status'])
print('challenge C1', challenges[0]['evidence'], challenges[0]['consequence'])
