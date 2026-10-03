#!/usr/bin/env python3
"""EP58 大小事後來呢：三把尺＋四因子判斷（資料截至 2026-10-02 收盤）。

課程做法：只用近一年資料；未來四季（2026Q3–2027Q2）EPS 由法說會／公司指引推，
指引只到第四季，2027 上半年先假設跟第四季一樣（國巨、奇鋐沿用課程 9/17–9/20 已釘的模型）。
重跑：python3 framework-20261004.py  → framework-20261004.json
"""
import json, os, statistics
H = os.path.dirname(os.path.abspath(__file__))
COURSE = os.path.join(H, '../../../../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917')

def load(n): return json.load(open(os.path.join(H, n)))
def pct(a, p):
    a = sorted(a); k = (len(a) - 1) * p; f = int(k); c = min(f + 1, len(a) - 1)
    return a[f] + (a[c] - a[f]) * (k - f)

def quarters(sid):
    q = {}
    for r in load(f'finmind-TaiwanStockFinancialStatements-{sid}-2025-01-01-2026-10-03.json')['data']:
        q.setdefault(r['date'], {})[r['type']] = r['value']
    return q

def close(sid):
    return load(f'finmind-TaiwanStockPrice-{sid}-2025-10-01-2026-10-02.json')['data'][-1]['close']

# 國巨 2025-11-13、11-14：官方剛換 114/3 財報時隱含近四季 EPS 40.9 元，11-17 起同季改 9.98 元（×4.10＝面額 10→2.5 元未追溯），兩天不同口徑，採用序列排除。
PE_EXCLUDE = {'2327': {'2025-11-13', '2025-11-14'}}
def pe_band(sid):
    d = [r for r in load(f'finmind-TaiwanStockPER-{sid}-2025-10-02-2026-10-02.json')['data'] if r['date'] not in PE_EXCLUDE.get(sid, set())]
    pe = [r['PER'] for r in d if r['PER'] > 0]
    return {'n': len(pe), 'min': min(pe), 'p20': pct(pe, .2), 'median': pct(pe, .5), 'p80': pct(pe, .8), 'max': max(pe), 'now': d[-1]['PER'], 'now_date': d[-1]['date'], 'excluded': sorted(PE_EXCLUDE.get(sid, set()))}

def guided(sid, q3_growth, q4_growth, margin):
    """Q3 = Q2 營收 ×(1+公司 Q3 指引)；Q4 = Q3 ×(1+Q4 指引)；2027Q1、Q2 先等於 Q4。
    EPS = 四季營收 × 歸母淨利率 ÷ 股數（股數 = Q2 歸母淨利 ÷ Q2 EPS）。"""
    q2 = quarters(sid)['2026-06-30']
    shares = q2['EquityAttributableToOwnersOfParent'] / q2['EPS']
    q3 = q2['Revenue'] * (1 + q3_growth); q4 = q3 * (1 + q4_growth)
    rev = q3 + 3 * q4
    return {'q3_rev_bn': q3 / 1e8, 'q4_rev_bn': q4 / 1e8, 'fwd_rev_bn': rev / 1e8, 'margin': margin, 'shares_bn': shares / 1e8, 'fwd_eps': rev * margin / shares}

def margins(sid):
    q = quarters(sid)
    m = lambda d: q[d]['EquityAttributableToOwnersOfParent'] / q[d]['Revenue']
    h1 = (q['2026-03-31']['EquityAttributableToOwnersOfParent'] + q['2026-06-30']['EquityAttributableToOwnersOfParent']) / (q['2026-03-31']['Revenue'] + q['2026-06-30']['Revenue'])
    return {'q1': m('2026-03-31'), 'q2': m('2026-06-30'), 'h1': h1}

def ttm_eps(sid):
    q = quarters(sid)
    return sum(q[d]['EPS'] for d in ['2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30'])

out = {'as_of_close': '2026-10-02(Fri)', 'window': '2026Q3–2027Q2', 'stocks': {}}

# 國巨：課程 r73/r82 已釘模型（9/20）；另列同公式 run-rate 對照
r73 = json.load(open(os.path.join(COURSE, 'proof-extension/r82-yageo-zerone-contract.json')))
y = [c for c in r73['companies'] if c['code'] == '2327'][0]
cases_2327 = {'low': 16.53, 'base': y['cases']['base']['forward_eps'], 'high': 20.44}
q = quarters('2327'); q2 = q['2026-06-30']
mr = {(r['revenue_year'], r['revenue_month']): r['revenue'] for r in load('finmind-TaiwanStockMonthRevenue-2327-2024-09-01-2026-10-03.json')['data']}
avg78 = (mr[(2026, 7)] + mr[(2026, 8)]) / 2
runrate_2327 = (mr[(2026, 7)] + mr[(2026, 8)] + avg78 + 3 * 3 * avg78) * (q2['EquityAttributableToOwnersOfParent'] / q2['Revenue']) / (q2['EquityAttributableToOwnersOfParent'] / q2['EPS'])
out['stocks']['2327'] = {'name': '國巨', 'basis': '課程 r73 同窗模型（2026-09-20 釘）；法說 7/29 只說 Q3 稼動率逾九成、下半年反映需求與成本，無營收數字指引',
    'cases_eps': cases_2327, 'course_values': {'low': 363.61, 'base': 480.49, 'high': 613.14}, 'course_pe': {'low': 22, 'base': 26, 'high': 30},
    'runrate_eps_check': runrate_2327}

# 奇鋐：課程 cooling-common-window（9/17）
cw = json.load(open(os.path.join(COURSE, 'cooling-common-window.json')))
out['stocks']['3017'] = {'name': '奇鋐', 'basis': '課程 cooling-common-window（2026-09-17 釘）；公司 8/12 法說訪談：GPU 第三季末起量、ASIC 第四季大量生產、下半年優於上半年',
    'cases_eps': {k: cw['results'][k]['forward_eps'] for k in ['bear', 'base', 'bull']},
    'course_values': {k: cw['results'][k]['conditional_price_twd'] for k in ['bear', 'base', 'bull']}, 'course_pe': {k: cw['results'][k]['pe'] for k in ['bear', 'base', 'bull']}}

# 雙鴻：公司 9/1 Q3 季增 15–20%、Q4 為今年高峰（9/18；法人估雙位數季增）
m = margins('3324')
out['stocks']['3324'] = {'name': '雙鴻', 'basis': '公司 2026-09-01：Q3 營收季增 15–20%、全年年增 70% 以上；2026-09-18：Q4 為今年營運高峰（法人估 Q4 雙位數季增）',
    'cases': {'bear': guided('3324', .15, .05, m['q2']), 'base': guided('3324', .175, .10, m['h1']), 'bull': guided('3324', .20, .15, m['q1'])}, 'margins': m}
# 健策：總經理 Q3 季增約 30%、Q4 再季增約 10%（優分析 9/21）；8 月自結歸母淨利率另列
m = margins('3653'); m['aug_self'] = 1078.99 / 3225.89
out['stocks']['3653'] = {'name': '健策', 'basis': '公司（總經理）指引：Q3 營收季增約 30%、Q4 再季增約 10%（優分析 2026-09-21）；8 月自結 EPS 7.35（MOPS 2026-09-29）',
    'cases': {'bear': guided('3653', .30, 0, m['h1']), 'base': guided('3653', .30, .10, m['q2']), 'bull': guided('3653', .30, .10, m['aug_self'])}, 'margins': m}

for sid, s in out['stocks'].items():
    px = close(sid); band = pe_band(sid); ttm = ttm_eps(sid)
    eps = s['cases_eps'] if 'cases_eps' in s else {k: v['fwd_eps'] for k, v in s['cases'].items()}
    base = eps['base']
    s.update({'close': px, 'pe_band_1y': band, 'ttm_eps': ttm,
        'fwd_pe': {k: px / v for k, v in eps.items()},
        'growth_vs_ttm': {k: v / ttm - 1 for k, v in eps.items()},
        'peg_base': (px / base) / ((base / ttm - 1) * 100),
        'fwd_pe_vs_own_median_base': (px / base) / band['median']})

# ── v2（Codex R5 後）：四檔同一規則，只用公司說法；不拿近四季中位當「便宜幾成」 ──
# 規則：Q3＝公司數字指引，沒有就用七、八月實際＋九月估（公司說九月不比八月差就取八月，否則取七八月平均）；
#       Q4＝公司數字指引，公司只說「第四季更好／高峰」就統一取 +10%，什麼都沒說就持平；
#       2027 上半年＝公司對 2027 有營收成長說法才放大（雙鴻：2027 增幅大於 2026 的 70%，取上半年＝2026 上半年×1.70），否則兩季都等於第四季；
#       淨利率一律用第二季歸母淨利率；股數＝第二季歸母淨利÷第二季 EPS。
def month_rev(sid):
    return {(r['revenue_year'], r['revenue_month']): r['revenue'] for r in load(f'finmind-TaiwanStockMonthRevenue-{sid}-2024-09-01-2026-10-03.json')['data']}
RULES = {
    '2327': {'q3': ('run_rate', 'avg'), 'q4': 0.0, 'h1_2027': None, 'why': '法說 7/29、9/8 簡報都沒有營收數字指引，也沒說第四季；九月取七八月平均、第四季持平'},
    '3017': {'q3': ('run_rate', 'aug'), 'q4': 0.10, 'h1_2027': None, 'why': '公司 8/12：八、九月比七月好，下半年逐季增溫，ASIC 第四季大批量；九月取八月、第四季取統一 +10%'},
    '3324': {'q3': ('guided', 0.175), 'q4': 0.10, 'h1_2027': 1.70, 'why': '公司 9/1：第三季季增 15–20%（取 17.5%）、2027 營收增幅大於 2026 的 70%；9/18：第四季為今年高峰（取統一 +10%）'},
    '3653': {'q3': ('guided', 0.30), 'q4': 0.10, 'h1_2027': None, 'why': '公司指引第三季季增約 30%、第四季再季增約 10%'},
}
out['consistent_v2'] = {'rules': '見上方註解；Codex R5 指出 v1 對國巨只准平速、對奇鋐卻用大和成長＋毛利上修，標準不一', 'stocks': {}}
for sid, rule in RULES.items():
    q = quarters(sid); q1, q2 = q['2026-03-31'], q['2026-06-30']
    mr = month_rev(sid); jul, aug = mr[(2026, 7)], mr[(2026, 8)]
    kind, arg = rule['q3']
    q3 = q2['Revenue'] * (1 + arg) if kind == 'guided' else jul + aug + (aug if arg == 'aug' else (jul + aug) / 2)
    q4 = q3 * (1 + rule['q4'])
    h1 = (q1['Revenue'] + q2['Revenue']) * rule['h1_2027'] if rule['h1_2027'] else 2 * q4
    rev = q3 + q4 + h1
    margin = q2['EquityAttributableToOwnersOfParent'] / q2['Revenue']
    shares = q2['EquityAttributableToOwnersOfParent'] / q2['EPS']
    eps = rev * margin / shares
    px = close(sid); band = pe_band(sid); ttm = ttm_eps(sid)
    pe_all = sorted(r['PER'] for r in load(f'finmind-TaiwanStockPER-{sid}-2025-10-02-2026-10-02.json')['data'] if r['PER'] > 0)
    pct_rank = sum(1 for v in pe_all if v < band['now']) / len(pe_all)
    g = eps / ttm - 1
    out['consistent_v2']['stocks'][sid] = {
        'why': rule['why'], 'q3_rev_bn': q3 / 1e8, 'q4_rev_bn': q4 / 1e8, 'h1_2027_rev_bn': h1 / 1e8, 'fwd_rev_bn': rev / 1e8,
        'q2_parent_margin': margin, 'shares_bn': shares / 1e8, 'fwd_eps': eps, 'close': px, 'fwd_pe': px / eps,
        'ttm_eps': ttm, 'ttm_pe_now': band['now'], 'ttm_pe_median_1y': band['median'], 'ttm_pe_pct_rank_1y': pct_rank,
        'growth_vs_ttm': g, 'peg': (px / eps) / (g * 100),
        # 單向檢驗：近一年中位（近四季口徑）×未來四季 EPS 會偏向「便宜」；這樣算仍低於現價，才算「偏貴」有據，反之不算便宜的證據。
        'one_sided_check_price': band['median'] * eps, 'one_sided_check_vs_close': band['median'] * eps / px - 1,
    }


# ── v3（2026-10-04 editorial-method〈未來股價：前瞻獲利、同期間同業與近一年倍數〉＋Codex R6）──
# 每股基礎照 canonical 第 2–3 點自建整條鏈：營收 → 成本 → 費用 → 業外 → 稅 → 歸母比例 → 含潛在稀釋股數，三段（Q3、Q4、2027H1）各算再相加。
# 比率先用第二季單季實際：成本率、費用率（不假設營業槓桿）、有效稅率、歸母比例。
# 業外（R9，依 Codex R7／R8）：利息收入－財務成本＋權益法投資損益＝上半年每季平均×4；
# 「其他收入」照財報附註分性質：已識別可延續的租金、股利＝上半年金額×2（一年）進主基準；
# 樣品、模具、補助、賠償與未拆「其他」不進主基準（賠償屬一次性；其餘未證可延續），另列「上半年其他收入合計一次／兩次」敏感度。
# 附註（仟元，上半年）：國巨 租金 24,579（p6）、股利 663（p43）；奇鋐 租金 25,256、其他 499,695（p36）；
# 雙鴻 樣品 163,286、賠償 39,285、模具 14,679、補助 8,895、其他 4,408（p49）；健策 租金 1,382、其他 5,799（p37）；華新科、凱美未取附註＝全數未識別。
# 「其他利益及損失」（匯兌、評價、處分）排除。MOPS t164sb04 明細見 nonop-breakdown-q2-2026.json 的 by_quarter_thousand。另列業外取 0 與總業外上半年平均兩個診斷敏感度。
# 股數：四檔改讀第二季財報 EPS 附註（見下方 DILUTED_NOTE_Q2，R8 起）；華新科、凱美 MOPS 稀釋 EPS＝基本，以歸母淨利÷EPS 近似並標明。
# 營收路徑沿用 v2 的公司說法規則；同業沒有公司數字指引，照九月＝七八月平均、第四季持平、2027H1＝第四季×2。
# 稀釋分母（R8，依 Codex R7）：讀第二季財報 EPS 附註的「稀釋每股盈餘之普通股加權平均股數」與分子加回（仟股／仟元，第二季單季）。
# 國巨 p47、雙鴻 p52、健策 p41：q2-reports/{sid}-2026Q2-AI1.pdf；奇鋐 p40：stock-reports/…/cooling-sources/3017-2026Q2-financial.pdf。
DILUTED_NOTE_Q2 = {
    '2327': {'shares_k': 2054090, 'addback_k_per_q': 0, 'note': '限制員工權利新股 79、員工酬勞 287'},
    '3017': {'shares_k': 399930, 'addback_k_per_q': 0, 'note': '員工股票紅利 118、員工認股權 7,225'},
    '3324': {'shares_k': 99745, 'addback_k_per_q': 26092, 'note': '員工酬勞 149、可轉換公司債 6,519 仟股；分子加回可轉債稅後利息 26,092 仟元'},
    '3653': {'shares_k': 146880, 'addback_k_per_q': 0, 'note': '員工酬勞 147'},
}
DILUTED_EPS_Q2 = {}  # 舊代理（歸母÷稀釋EPS）停用；同業華新科、凱美 MOPS 稀釋＝基本（3.24、1.06），股數仍以歸母÷EPS 近似並標明
PEERS = {'2492': '華新科', '2375': '凱美'}
RULES_V3 = dict(RULES)
for sid in PEERS:
    RULES_V3[sid] = {'q3': ('run_rate', 'avg'), 'q4': 0.0, 'h1_2027': None, 'why': '同業對照；沒有公司數字指引，九月取七八月平均、第四季持平'}
def fs_quarters(sid):
    q = {}
    for r in load(f'finmind-TaiwanStockFinancialStatements-{sid}-2025-01-01-2026-10-03.json')['data']:
        q.setdefault(r['date'], {})[r['type']] = r['value']
    return q
def close_any(sid):
    d = load('twse-bwibbu-20261002.json')
    i = d['fields'].index('收盤價')
    for r in d['data']:
        if r[0] == sid: return float(r[i].replace(',', ''))
    return close(sid)
OTHER_RECURRING_H1_K = {'2327': 24579 + 663, '3017': 25256, '3653': 1382}
def chain(sid, q4_override=None, nonop_mode='recurring', other_mode='identified'):
    rule = RULES_V3[sid]; q = fs_quarters(sid); q1, q2 = q['2026-03-31'], q['2026-06-30']
    mr = month_rev(sid); jul, aug = mr[(2026, 7)], mr[(2026, 8)]
    kind, arg = rule['q3']
    q3 = q2['Revenue'] * (1 + arg) if kind == 'guided' else jul + aug + (aug if arg == 'aug' else (jul + aug) / 2)
    g4 = rule['q4'] if q4_override is None else q4_override
    q4 = q3 * (1 + g4)
    h1 = (q1['Revenue'] + q2['Revenue']) * rule['h1_2027'] if rule['h1_2027'] else 2 * q4
    cogs_r = q2['CostOfGoodsSold'] / q2['Revenue']; opex_r = q2['OperatingExpenses'] / q2['Revenue']
    tax_r = q2['TAX'] / q2['PreTaxIncome']; parent_r = q2['EquityAttributableToOwnersOfParent'] / q2['IncomeAfterTaxes']
    other_once = 0.0
    if nonop_mode == 'recurring':
        bq = load('nonop-breakdown-q2-2026.json')[sid]['by_quarter_thousand']
        h1sum = lambda k: bq[k]['q1'] + bq[k]['q2']
        nonop_q = (h1sum('利息收入') - h1sum('財務成本淨額') + h1sum('採用權益法認列之關聯企業及合資損益之份額淨額')) / 2 * 1000
        other_once = OTHER_RECURRING_H1_K.get(sid, 0) * 2 * 1000 if other_mode == 'identified' else h1sum('其他收入') * 1000 * (2 if other_mode == 'h1x2' else 1)
    elif nonop_mode == 'zero': nonop_q = 0.0
    else: nonop_q = (q1['TotalNonoperatingIncomeAndExpense'] + q2['TotalNonoperatingIncomeAndExpense']) / 2
    segs = []
    for name, rev, nq in [('2026Q3', q3, 1), ('2026Q4', q4, 1), ('2027H1', h1, 2)]:
        op = rev * (1 - cogs_r - opex_r); pbt = op + nonop_q * nq + (other_once if name == '2027H1' else 0.0); tax = pbt * tax_r; ni = pbt - tax; parent = ni * parent_r
        segs.append({'period': name, 'rev_bn': rev / 1e8, 'op_bn': op / 1e8, 'pbt_bn': pbt / 1e8, 'parent_bn': parent / 1e8})
    note = DILUTED_NOTE_Q2.get(sid)
    if note:
        shares = note['shares_k'] * 1000; addback = note['addback_k_per_q'] * 1000 * 4
    else:
        shares = q2['EquityAttributableToOwnersOfParent'] / q2['EPS']; addback = 0.0
    eps = (sum(x['parent_bn'] for x in segs) * 1e8 + addback) / shares
    px = close_any(sid)
    return {'segments': segs, 'cogs_r': cogs_r, 'opex_r': opex_r, 'tax_r': tax_r, 'parent_r': parent_r, 'nonop_per_q_bn': nonop_q / 1e8, 'other_income_once_bn': other_once / 1e8,
            'shares_bn': shares / 1e8, 'shares_basis': '稀釋（財報附註）' if note else '近似（歸母÷EPS；MOPS 稀釋＝基本）', 'diluted_addback_bn': addback / 1e8,
            'fwd_eps': eps, 'close': px, 'fwd_pe': px / eps}
out['v3_chain'] = {'method': 'editorial-method.md〈未來股價〉第 1–6 點（R9）；業外＝淨利息＋權益法上半年每季平均×4，其他收入只算附註可辨識的租金、股利（上半年×2），樣品／模具／補助／賠償／未拆其他與匯兌評價不進主基準；敏感度：其他收入上半年合計一次／兩次、業外全 0；稀釋股數取第二季財報附註；第四季未量化者統一 +10% 另驗 0／5／20%', 'stocks': {}}
for sid in ['2327', '2492', '2375', '3017', '3324', '3653']:
    base = chain(sid)
    row = {'name': out['stocks'].get(sid, {}).get('name') or PEERS[sid], 'why': RULES_V3[sid]['why'], 'base': base,
           'nonop_zero': {k: chain(sid, nonop_mode='zero')[k] for k in ('fwd_eps', 'fwd_pe')},
           'other_income_h1_once': {k: chain(sid, other_mode='h1x1')[k] for k in ('fwd_eps', 'fwd_pe')},
           'other_income_h1_twice': {k: chain(sid, other_mode='h1x2')[k] for k in ('fwd_eps', 'fwd_pe')},
           'nonop_h1avg': {k: chain(sid, nonop_mode='h1avg')[k] for k in ('fwd_eps', 'fwd_pe', 'nonop_per_q_bn')}}
    if RULES_V3[sid]['q4'] == 0.10:
        row['q4_sensitivity'] = {f'+{int(g*100)}%': {k: chain(sid, q4_override=g)[k] for k in ('fwd_eps', 'fwd_pe')} for g in (0.0, 0.05, 0.10, 0.20)}
    out['v3_chain']['stocks'][sid] = row
out['v3_chain']['stocks']['3324']['without_2027_statement'] = (lambda saved: (RULES_V3.__setitem__('3324', dict(saved, h1_2027=None)), {k: chain('3324')[k] for k in ('fwd_eps', 'fwd_pe')}, RULES_V3.__setitem__('3324', saved))[1])(RULES_V3['3324'])

json.dump(out, open(os.path.join(H, 'framework-20261004.json'), 'w'), ensure_ascii=False, indent=1)
for sid, s in out['stocks'].items():
    b = s['pe_band_1y']
    print(f"{s['name']} 收{s['close']:.0f} TTM_EPS {s['ttm_eps']:.2f} 現PE {b['now']} 一年PE p20 {b['p20']:.1f} 中位 {b['median']:.1f} p80 {b['p80']:.1f} max {b['max']:.1f}")
    print('   前瞻EPS', {k: round(v, 2) for k, v in (s.get('cases_eps') or {k: v['fwd_eps'] for k, v in s['cases'].items()}).items()},
          '前瞻PE', {k: round(v, 1) for k, v in s['fwd_pe'].items()}, '成長', {k: f'{v*100:.0f}%' for k, v in s['growth_vs_ttm'].items()},
          'PEG(base) %.2f' % s['peg_base'], '前瞻PE/自己中位 %.2f' % s['fwd_pe_vs_own_median_base'])
    if 'runrate_eps_check' in s: print('   run-rate 對照 EPS %.2f → PE %.1f' % (s['runrate_eps_check'], s['close'] / s['runrate_eps_check']))
    if 'cases' in s: print('   ', {k: f"Q3 {v['q3_rev_bn']:.1f}億 Q4 {v['q4_rev_bn']:.1f}億 率{v['margin']*100:.2f}% 股{v['shares_bn']:.4f}億" for k, v in s['cases'].items()})
print('── v2 一致規則 ──')
for sid, v in out['consistent_v2']['stocks'].items():
    print(f"{out['stocks'][sid]['name']} Q3 {v['q3_rev_bn']:.1f} Q4 {v['q4_rev_bn']:.1f} 27H1 {v['h1_2027_rev_bn']:.1f} 率{v['q2_parent_margin']*100:.2f}% EPS {v['fwd_eps']:.2f} 前瞻PE {v['fwd_pe']:.2f} 成長 {v['growth_vs_ttm']*100:.1f}% PEG {v['peg']:.2f} 近四季PE {v['ttm_pe_now']} 一年百分位 {v['ttm_pe_pct_rank_1y']*100:.0f} 單向檢驗價 {v['one_sided_check_price']:.0f}（{v['one_sided_check_vs_close']*100:+.1f}%）")
print('── v3 整條鏈 R9（業外：淨利息＋權益法上半年平均×4；其他收入只算附註可辨識的租金、股利；稀釋股數取財報附註）──')
for sid, v in out['v3_chain']['stocks'].items():
    b = v['base']
    seg = '／'.join(f"{x['rev_bn']:.1f}" for x in b['segments'])
    print(f"{v['name']}{sid} 營收{seg} 成本率{b['cogs_r']*100:.2f}% 費用率{b['opex_r']*100:.2f}% 稅率{b['tax_r']*100:.1f}% 歸母{b['parent_r']*100:.1f}% 股{b['shares_bn']:.4f}億({b['shares_basis']}) EPS {b['fwd_eps']:.2f} 收{b['close']} PE {b['fwd_pe']:.2f}（其他收入一年{b['other_income_once_bn']:.3f}億；其他收入上半年一次→{v['other_income_h1_once']['fwd_pe']:.2f}、兩次→{v['other_income_h1_twice']['fwd_pe']:.2f}；業外0→{v['nonop_zero']['fwd_pe']:.2f}）")
    if 'q4_sensitivity' in v: print('   Q4敏感度', {k: round(x['fwd_pe'], 2) for k, x in v['q4_sensitivity'].items()})
print('雙鴻不用董事長 2027 說法（2027H1＝第四季×2）', {k: round(v, 2) for k, v in out['v3_chain']['stocks']['3324']['without_2027_statement'].items()})
