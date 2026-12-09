#!/usr/bin/env python3
"""三家的往後四季 EPS（2026Q3–2027Q2）：重跑 10/9 用的凍結模型，再只把 2026Q3 換成已公布實績。

順序固定：先用 base 假設重算每一季，跟凍結檔逐值相同，且 EPS 等於 10/9-c，才准換 Q3。
算式與浮點運算順序照原建模程式，所以比對用「完全相等」，不設容差。輸出 evidence/eps-model.json。
"""
from decimal import Decimal
from functools import reduce
import hashlib
import json
from operator import add
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
MODELS = 'stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/'
# SHA 與 10/9-c 的 p2-value-provenance.json 記的 sourceSha256 相同；eps 是 10/9-c 的 valuation.eps.value。
FROZEN = {
    '3231': dict(file='wistron-forward-model.json', sha='5256b241f55094c6a441b8b5220d9178834d75559d10269d06534e3b7e22aa17', eps='17.94062071108976'),
    '3017': dict(file='cooling-common-window.json', sha='e2ea9958d939428cc412412929954f3ade1dc3d452a575a7429ca231a9e445a8', eps='135.71640842342066'),
    '6213': dict(file='iteq-common-window.json', sha='5bded72278d31c86f3c36c832a79952ae3557466a789d2d99a6c84f0cae31dfe', eps='27.566918902287536'),
}
ITEQ_Q2 = dict(revenue=11.530007, opex=.690985)  # build-iteq-common-window.py 的 Q2_REV、Q2_OPEX


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load_model(code):
    raw = (ROOT / MODELS / FROZEN[code]['file']).read_bytes()
    require(hashlib.sha256(raw).hexdigest() == FROZEN[code]['sha'], 'frozen model drift ' + code)
    return json.loads(raw)


def wistron(model, q3_revenue=None):
    """build-wistron-forward-model.py forecast() 的 base 情境。"""
    a, actual = model['assumptions']['base'], model['actual_inputs']
    q3 = actual['july_revenue_bn'] + actual['august_revenue_bn'] + a['september_revenue_bn'] if q3_revenue is None else q3_revenue
    q4 = q3 * a['q4_over_q3']
    rows = []
    for i, (period, sales) in enumerate(zip(['2026Q3', '2026Q4', '2027H1'], [q3, q4, q4 * 2 * a['h1_2027_over_twice_q4']])):
        operating = sales * a['gross_margins'][i] - sales * a['opex_ratios'][i]
        pretax = operating + sales * a['nonoperating_ratios'][i]
        rows.append((period, sales, (pretax - pretax * a['tax_rate']) * a['parent_share_of_group_net']))
    shares = actual['post_gdr_announced_shares_bn'] + (actual['h1_potential_cb_shares_bn'] + actual['h1_potential_employee_remuneration_shares_bn'])
    frozen = [(q['period'], q['revenue_bn'], q['parent_net_bn']) for q in model['results']['base']['quarters']]
    return rows, shares, frozen


def cooling(model, q3_revenue=None):
    """build-cooling-common-window.py 的 base 情境。"""
    a = model['assumptions']['base']
    revenues = [model['actuals']['q2']['revenue'] * (1 + a['q3_vs_q2']) if q3_revenue is None else q3_revenue]
    for key in ('q4_qoq', 'q1_2027_qoq', 'q2_2027_qoq'):
        revenues.append(revenues[-1] * (1 + a[key]))
    rows = []
    for i, (period, sales) in enumerate(zip(['2026Q3', '2026Q4', '2027Q1', '2027Q2'], revenues)):
        pretax = sales * a['gross_margin'][i] - sales * a['opex_ratio'][i] + sales * a['nonop_ratio']
        rows.append((period, sales, (pretax - pretax * a['tax_rate']) * a['parent_pat_share']))
    frozen = [(q['period'], q['revenue_bn'], q['parent_pat_bn']) for q in model['results']['base']['quarters']]
    return rows, model['shares']['modeled_bn'], frozen


def iteq(model, q3_revenue=None):
    """build-iteq-common-window.py 的 base 情境（無衝擊）。"""
    a = model['base_assumptions']
    sales = model['known_july_august_revenue_bn'] + a['september_bn'] if q3_revenue is None else q3_revenue
    rows = []
    for i, period in enumerate(['2026Q3', '2026Q4', '2027Q1', '2027Q2']):
        if i:
            sales *= a['volume_qoq'][i] * a['asp_qoq'][i]
        cost = sales * (1 - a['gross_margin'][i])
        opex = ITEQ_Q2['opex'] + a['incremental_opex_per_revenue'] * (sales - ITEQ_Q2['revenue']) + a['ramp_opex_bn'][i]
        pretax = sales - cost - opex + sales * a['nonop_revenue_ratio'][i]
        rows.append((period, sales, pretax * (1 - a['tax'])))
    base = model['scenarios']['base']['quarters']
    return rows, base[0]['shares_bn'], [(q['period'], q['revenue_bn'], q['attributable_profit_bn']) for q in base]


RUN = {'3231': wistron, '3017': cooling, '6213': iteq}


def forward_eps(code, facts):
    """回傳重算、換 Q3、敏感度三組數；facts 是 financial-facts.json 以 id 為鍵的表。"""
    model = load_model(code)
    rows, shares, frozen = RUN[code](model)
    require(rows == frozen, 'model does not reproduce ' + code)
    # 逐項相加：Python 3.12 起 sum() 對浮點數改用補償加法，尾數會跟 10/9 差一位。
    total = lambda profits: reduce(add, profits) / shares
    require(repr(total([r[2] for r in rows])) == FROZEN[code]['eps'], 'EPS does not reproduce ' + code)
    actual = lambda metric: facts[f'{code}-2026Q3']['facts'][f'{metric}/2026-07-01..2026-09-30']
    profit, revenue = (int(actual(m)) / 10**9 for m in ('ownersProfit', 'revenue'))
    rebased = RUN[code](model, revenue)[0]
    later = [r[2] for r in rows[1:]]
    return {
        'window': '2026Q3–2027Q2', 'modelFile': MODELS + FROZEN[code]['file'], 'modelSha256': FROZEN[code]['sha'],
        'sharesBn': shares, 'frozenQuarters': [dict(period=p, revenueBn=s, ownersProfitBn=n, eps=n / shares) for p, s, n in rows],
        'reproducedEps': repr(total([r[2] for r in rows])),
        'q3Actual': dict(ownersProfitBn=profit, revenueBn=revenue, epsOnModelShares=profit / shares,
                         reportedBasicEps=actual('basicEps'), reportedDilutedEps=actual('dilutedEps'), source=facts[f'{code}-2026Q3']['url']),
        'eps': repr(total([profit, *later])),
        'rebasedEps': repr(total([profit, *[r[2] for r in rebased[1:]]])),
        'rebasedNote': '敏感度，不進判斷包：Q4 起營收以 Q3 實績為底、照原模型季增；毛利率、費用率、稅率等假設不變',
    }


def trailing_eps(code, facts, decks):
    """已作廢的第一版口徑（2025Q4＋2026 前三季，公司公布基本 EPS），只留給對照表。"""
    ids = f'{code}-2026Q3'
    prior, current = (Decimal(facts[ids]['facts'][f'basicEps/{y}-01-01..{y}-09-30']) for y in (2025, 2026))
    if code == '3231':
        quote = next(q for q in decks[code]['quotes'] if q['page'] == 13 and q['text'].startswith('每股盈餘'))
        full = Decimal(quote['text'].split()[1])
    else:
        full = Decimal(facts[f'{code}-2025Q4']['facts']['basicEps/2025-01-01..2025-12-31'])
    return format(full - prior + current, 'f')


def build():
    read = lambda name: json.loads((HERE / 'evidence' / name).read_text('utf-8'))
    facts = {r['id']: r for r in read('financial-facts.json')['originals']}
    decks = {d['code']: d for d in read('deck-readings.json')['decks']}
    return {'schema': 'imap-1219-eps-model/v1', 'units': 'TWD bn；股數 bn；EPS 為 TWD/share',
            'rule': '窗口 2026Q3–2027Q2 不變；只把 2026Q3 換成已公布歸母淨利÷原模型股數；2026Q4 起沿用 2026-09-17 凍結的 base 預估',
            'companies': {code: {**forward_eps(code, facts), 'supersededTrailingEps': trailing_eps(code, facts, decks)} for code in FROZEN}}


if __name__ == '__main__':
    out = build()
    (HERE / 'evidence/eps-model.json').write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    for code, row in out['companies'].items():
        print(code, 'reproduced', row['reproducedEps'], '| Q3 actual', round(row['q3Actual']['epsOnModelShares'], 4), 'vs model', round(row['frozenQuarters'][0]['eps'], 4),
              '| new', row['eps'], '| rebased', row['rebasedEps'], '| trailing', row['supersededTrailingEps'])
