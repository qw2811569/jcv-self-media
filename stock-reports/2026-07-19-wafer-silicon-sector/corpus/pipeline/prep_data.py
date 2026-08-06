#!/usr/bin/env python3
"""整理 FinMind 原始資料 → 建模輸入 analysis.json（矽晶圓四檔 · asOf 2026-07-17）"""

# Legacy fixture：預設拒絕執行；這段必須在任何 import-time I/O 前。
import os as _os  # noqa: E402
import sys as _sys  # noqa: E402

_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
import _archived  # noqa: E402

_archived.refuse_unless_opted_in(_os.path.basename(__file__))
import json, os
import numpy as np

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ROOT, 'data')
STOCKS = ['6488', '5483', '3532', '6182']
NAMES = {'6488': '環球晶', '5483': '中美晶', '3532': '台勝科', '6182': '合晶'}
AS_OF = '2026-07-17'
MM = 1e6  # 元 → 百萬元


def load(tag):
    p = os.path.join(DATA, tag + '.json')
    return json.load(open(p)) if os.path.exists(p) else []


def pivot(rows):
    """rows -> {date: {type: value}}"""
    out = {}
    for r in rows:
        out.setdefault(r['date'], {})[r['type']] = r['value']
    return out


def month_rev_sum(mrows, year, m_from, m_to):
    tot = 0
    for r in mrows:
        if r['revenue_year'] == year and m_from <= r['revenue_month'] <= m_to:
            tot += r['revenue']
    return tot


def detect_cumulative(inc, mrows):
    """比較 2025Q2 Revenue 與月營收 4-6月 / 1-6月，判斷單季或累計"""
    q2 = inc.get('2025-06-30', {}).get('Revenue')
    if not q2:
        return None
    single = month_rev_sum(mrows, 2025, 4, 6)
    cum = month_rev_sum(mrows, 2025, 1, 6)
    if not single or not cum:
        return None
    return 'cumulative' if abs(q2 - cum) < abs(q2 - single) else 'single'


def detect_cf_cumulative(cf):
    """現金流量表獨立偵測：折舊 2025 年內單調遞增且 Q4≳3×Q1 → 累計值"""
    vals = [cf.get(d, {}).get('Depreciation') for d in qdates(2025)]
    if any(v is None for v in vals):
        return None
    monotonic = all(vals[i] < vals[i + 1] for i in range(3))
    return 'cumulative' if (monotonic and vals[3] > 2.5 * vals[0]) else 'single'


def qdates(year):
    return [f'{year}-03-31', f'{year}-06-30', f'{year}-09-30', f'{year}-12-31']


def annual_flow(piv, year, typ, cumulative):
    """年度流量值；cumulative 制 = Q4 累計值，single 制 = 四季加總"""
    ds = qdates(year)
    if cumulative:
        v = piv.get(ds[3], {}).get(typ)
        return v
    vals = [piv.get(d, {}).get(typ) for d in ds]
    if any(v is None for v in vals):
        return None
    return sum(vals)


def q_cum(piv, date, typ):
    return piv.get(date, {}).get(typ)


def ttm_flow(piv, typ, cumulative):
    """TTM = FY2025 − 2025Q1累計 + 2026Q1累計（cumulative 制）"""
    if cumulative:
        fy = q_cum(piv, '2025-12-31', typ)
        q1_25 = q_cum(piv, '2025-03-31', typ)
        q1_26 = q_cum(piv, '2026-03-31', typ)
        if None in (fy, q1_25, q1_26):
            return None
        return fy - q1_25 + q1_26
    vals = [q_cum(piv, d, typ) for d in ['2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31']]
    if any(v is None for v in vals):
        return None
    return sum(vals)


def get_bs(piv, date, typ, default=0.0):
    v = piv.get(date, {}).get(typ)
    return v if v is not None else default


def weekly_series(price_rows):
    """收盤價 → 週五(每週最後交易日)序列"""
    import datetime
    by_week = {}
    for r in price_rows:
        d = datetime.date.fromisoformat(r['date'])
        key = d.isocalendar()[:2]
        cur = by_week.get(key)
        if cur is None or r['date'] > cur[0]:
            by_week[key] = (r['date'], r['close'])
    return [v for k, v in sorted(by_week.items(), key=lambda kv: kv[1][0])]


def beta_vs_index(stock_rows, idx_rows):
    s = dict((d, c) for d, c in weekly_series(stock_rows))
    m = dict((d, c) for d, c in weekly_series(idx_rows))
    common = sorted(set(s) & set(m))
    rs, rm = [], []
    for a, b in zip(common, common[1:]):
        if s[a] > 0 and m[a] > 0:
            rs.append(np.log(s[b] / s[a]))
            rm.append(np.log(m[b] / m[a]))
    rs, rm = np.array(rs), np.array(rm)
    beta = float(np.cov(rs, rm)[0, 1] / np.var(rm))
    return round(beta, 2), len(rs)


idx_rows = load('TAIEX_price') or load('TAIEX_tri')
result = {'as_of': AS_OF, 'stocks': {}}

for sid in STOCKS:
    inc = pivot(load(f'{sid}_income'))
    bal = pivot(load(f'{sid}_balance'))
    cf = pivot(load(f'{sid}_cashflow'))
    mrows = load(f'{sid}_monthrev')
    prices = load(f'{sid}_price')
    pers = load(f'{sid}_per')

    mode = detect_cumulative(inc, mrows)
    cumulative = (mode == 'cumulative')
    cf_mode = detect_cf_cumulative(cf)
    cf_cumulative = (cf_mode == 'cumulative')

    # ---- 年度歷史 2021-2025 + TTM ----
    years = [2021, 2022, 2023, 2024, 2025]
    hist = {}
    for typ in ['Revenue', 'GrossProfit', 'OperatingExpenses', 'OperatingIncome',
                'PreTaxIncome', 'TAX', 'EquityAttributableToOwnersOfParent']:
        hist[typ] = {y: annual_flow(inc, y, typ, cumulative) for y in years}
        hist[typ]['TTM'] = ttm_flow(inc, typ, cumulative)
    ocf_typ = 'NetCashInflowFromOperatingActivities'
    for typ in [ocf_typ, 'Depreciation', 'AmortizationExpense', 'PropertyAndPlantAndEquipment', 'InterestExpense']:
        hist[typ] = {y: annual_flow(cf, y, typ, cf_cumulative) for y in years}
        hist[typ]['TTM'] = ttm_flow(cf, typ, cf_cumulative)

    # ---- 資產負債（年末 + 最新 2026Q1）----
    bs_dates = [f'{y}-12-31' for y in years] + ['2026-03-31']
    bs = {}
    for d in bs_dates:
        row = {
            'cash': get_bs(bal, d, 'CashAndCashEquivalents'),
            'st_borrow': get_bs(bal, d, 'ShorttermBorrowings'),
            'lt_borrow': get_bs(bal, d, 'LongtermBorrowings'),
            'bonds': get_bs(bal, d, 'BondsPayable'),
            'ar': get_bs(bal, d, 'AccountsReceivableNet'),
            'inv': get_bs(bal, d, 'Inventories'),
            'ap': get_bs(bal, d, 'AccountsPayable'),
            'equity_parent': get_bs(bal, d, 'EquityAttributableToOwnersOfParent'),
            'nci': get_bs(bal, d, 'NoncontrollingInterests'),
            'ordinary_share': get_bs(bal, d, 'OrdinaryShare'),
            'total_assets': get_bs(bal, d, 'TotalAssets'),
        }
        row['total_debt'] = row['st_borrow'] + row['lt_borrow'] + row['bonds']
        row['net_debt'] = row['total_debt'] - row['cash']
        row['nwc'] = row['ar'] + row['inv'] - row['ap']
        bs[d] = row

    latest_bs = bs['2026-03-31']
    shares = latest_bs['ordinary_share'] / 10.0  # 面額10元
    # 股數 freshness override：資產負債表股本落後增資/CB轉換時，以交易所實查為準
    # 6182 = TPEx 2026-07-17 實查 593,641,315 股（2026Q2 資本變更後；Codex review #13）
    SHARES_OVERRIDE = {'6182': 593641315.0}
    if sid in SHARES_OVERRIDE:
        shares = SHARES_OVERRIDE[sid]

    # ---- 價格 asOf ----
    p_asof = [r for r in prices if r['date'] <= AS_OF][-1]
    per_asof = [r for r in pers if r['date'] <= AS_OF]
    per_asof = per_asof[-1] if per_asof else {}

    # ---- 月營收 YTD YoY ----
    ytd26 = month_rev_sum(mrows, 2026, 1, 6)
    ytd25 = month_rev_sum(mrows, 2025, 1, 6)
    ytd_yoy = ytd26 / ytd25 - 1 if ytd25 else None
    last_m = sorted(mrows, key=lambda r: (r['revenue_year'], r['revenue_month']))[-1]

    # ---- beta / 負債成本 ----
    beta, nweeks = beta_vs_index(prices, idx_rows) if idx_rows else (1.0, 0)
    int_exp_ttm = hist['InterestExpense'].get('TTM')
    avg_debt = (bs['2025-12-31']['total_debt'] + latest_bs['total_debt']) / 2
    kd = (int_exp_ttm / avg_debt) if (int_exp_ttm and avg_debt > 0) else None

    # ---- 彙整（百萬元）----
    def mm_map(d):
        return {k: (round(v / MM, 1) if v is not None else None) for k, v in d.items()}

    rev = hist['Revenue']
    summary = {
        'name': NAMES[sid],
        'statement_mode': mode,
        'cf_mode': cf_mode,
        'price_asof': {'date': p_asof['date'], 'close': p_asof['close']},
        'per': {k: per_asof.get(k) for k in ['PER', 'PBR', 'dividend_yield']},
        'shares_mm': round(shares / MM, 1),
        'mktcap_mm': round(shares * p_asof['close'] / MM, 0),
        'income_mm': {t: mm_map(hist[t]) for t in ['Revenue', 'GrossProfit', 'OperatingExpenses',
                                                   'OperatingIncome', 'PreTaxIncome', 'TAX',
                                                   'EquityAttributableToOwnersOfParent']},
        'cashflow_mm': {t: mm_map(hist[t]) for t in [ocf_typ, 'Depreciation', 'AmortizationExpense',
                                                     'PropertyAndPlantAndEquipment', 'InterestExpense']},
        'balance_mm': {d: {k: round(v / MM, 1) for k, v in row.items() if k != 'ordinary_share'}
                       for d, row in bs.items()},
        'ytd_rev_yoy': round(ytd_yoy, 4) if ytd_yoy is not None else None,
        'last_month_rev': {'ym': f"{last_m['revenue_year']}-{last_m['revenue_month']:02d}",
                           'rev_mm': round(last_m['revenue'] / MM, 0)},
        'beta': beta, 'beta_weeks': nweeks,
        'kd_est': round(kd, 4) if kd else None,
    }
    result['stocks'][sid] = summary

    # ---- 衍生比率 sanity print ----
    print(f"===== {sid} {NAMES[sid]}  [inc:{mode} cf:{cf_mode}]  price {p_asof['date']} = {p_asof['close']}")
    # 年營收 vs 月營收獨立核對（2024）
    mr24 = month_rev_sum(mrows, 2024, 1, 12)
    if rev.get(2024) and mr24:
        print(f"  2024 rev cross-check: FS={rev[2024]/MM:,.0f} vs 月營收合計={mr24/MM:,.0f} (ratio {rev[2024]/mr24:.3f})")
    # 有效稅率
    trs = []
    for k in [2023, 2024, 2025, 'TTM']:
        pt, tx = hist['PreTaxIncome'].get(k), hist['TAX'].get(k)
        trs.append(f"{k}:{tx/pt*100:.0f}%" if (pt and tx is not None and pt > 0) else f"{k}:—")
    print('  eff tax: ' + '  '.join(trs))
    print(f"  shares(mm)={summary['shares_mm']}  mktcap(mm)={summary['mktcap_mm']}  "
          f"PER={per_asof.get('PER')} PBR={per_asof.get('PBR')} yield={per_asof.get('dividend_yield')}")
    hdr = ['2021', '2022', '2023', '2024', '2025', 'TTM']
    print('  ' + ' | '.join(f"{h:>10}" for h in ['Rev(mm)'] + hdr))
    row = [rev.get(k) for k in [2021, 2022, 2023, 2024, 2025, 'TTM']]
    print('  ' + ' | '.join(f"{'':>10}" if v is None else f"{v/MM:>10,.0f}" for v in [None] + row))
    for label, t in [('GM%', 'GrossProfit'), ('OPM%', 'OperatingIncome')]:
        vals = []
        for k in [2021, 2022, 2023, 2024, 2025, 'TTM']:
            r, v = rev.get(k), hist[t].get(k)
            vals.append(f"{v/r*100:>9.1f}%" if (r and v is not None) else f"{'—':>10}")
        print(f"  {label:>10} | " + ' | '.join(vals))
    for label, t in [('D&A', 'Depreciation'), ('Capex', 'PropertyAndPlantAndEquipment'), ('OCF', ocf_typ)]:
        vals = []
        for k in [2021, 2022, 2023, 2024, 2025, 'TTM']:
            v = hist[t].get(k)
            vals.append(f"{v/MM:>10,.0f}" if v is not None else f"{'—':>10}")
        print(f"  {label:>10} | " + ' | '.join(vals))
    lb = latest_bs
    print(f"  2026Q1: cash={lb['cash']/MM:,.0f} debt={lb['total_debt']/MM:,.0f} "
          f"netdebt={lb['net_debt']/MM:,.0f} equity(parent)={lb['equity_parent']/MM:,.0f} "
          f"NCI={lb['nci']/MM:,.0f} NWC={lb['nwc']/MM:,.0f}")
    print(f"  YTD1-6月營收YoY={summary['ytd_rev_yoy']}  last={summary['last_month_rev']}  "
          f"beta={beta}({nweeks}w)  kd_est={summary['kd_est']}")
    # P/B cross-check：自算 vs FinMind
    if lb['equity_parent'] > 0 and per_asof.get('PBR'):
        pb_calc = shares * p_asof['close'] / lb['equity_parent']
        print(f"  P/B cross-check: calc={pb_calc:.2f} vs FinMind={per_asof['PBR']}")

with open(os.path.join(ROOT, 'analysis.json'), 'w') as f:
    json.dump(result, f, ensure_ascii=False, indent=1)
print('WROTE analysis.json')
