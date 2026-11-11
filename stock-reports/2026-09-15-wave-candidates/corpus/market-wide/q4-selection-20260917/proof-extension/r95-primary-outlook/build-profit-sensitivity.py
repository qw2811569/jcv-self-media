"""3491: revenue -> gross profit -> operating profit -> consolidated net income.

Research sensitivity only: does not set forward EPS, target price or ranking.
"""
from pathlib import Path
import json
import gzip
import hashlib
from itertools import product

R = Path(__file__).resolve().parent
P = R.parent
M = P.parent.parent
read = lambda p: json.loads(p.read_text())
sha = lambda b: hashlib.sha256(b).hexdigest()
raw_file = M / 'raw/revenue-otc.json.gz'
monthly_bytes = gzip.decompress(raw_file.read_bytes())
meta = read(M / 'raw/revenue-otc.meta.json')
assert sha(monthly_bytes) == meta['sha256_stored_json']
monthly = next(x for x in json.loads(monthly_bytes) if x['公司代號'] == '3491')
assert monthly['資料年月'] == '11508'
july = int(monthly['營業收入-上月營收'])
august = int(monthly['營業收入-當月營收'])
history_file = P / 'r94-operating-inputs/3491/inputs.json'
history = read(history_file)
h1, q2 = [history['periods'][x] for x in ('2026H1', '2026Q2')]
assert h1['revenue'] + july + august == int(monthly['累計營業收入-當月累計營收'])
expense_ratio = h1['operating_expense'] / h1['revenue']
q1 = history['periods']['2026Q1_calculated_as_H1_minus_Q2']
tax_ratio = q1['tax'] / q1['pretax']
shares = read(R / '3491-shares-receipt.json')['issued_shares']
news_file = P / 'r93-external-target-refresh/3491-context-supplement.json'
news = read(news_file)
assert news['operating_forecasts']['sep_to_dec_monthly_growth_percent_range'] == [17, 19]
news_raw = news_file.parent / news['source_file']
assert sha(news_raw.read_bytes()) == news['sha256']

rows = []
for growth in (.17, .18, .19):
    months = {'2026-07': july, '2026-08': august}
    previous = august
    for month in range(9, 13):
        previous *= 1 + growth
        months[f'2026-{month:02}'] = previous
    rev3 = sum(months[f'2026-{m:02}'] for m in (7, 8, 9))
    rev4 = sum(months[f'2026-{m:02}'] for m in (10, 11, 12))
    for gm3, h2_margin in product((q2['gross_margin_pct'] / 100, .60), (q2['gross_margin_pct'] / 100, .60)):
        gp3 = rev3 * gm3
        # H2 aggregate margin: latest actual repeated, or the company target achieved.
        gp4 = (rev3 + rev4) * h2_margin - gp3
        expense4 = rev4 * expense_ratio
        op4 = gp4 - expense4
        nonop4 = 0.0  # Explicit scenario; not company guidance or recurring nonop estimate.
        pretax4 = op4 + nonop4
        tax4 = pretax4 * tax_ratio
        net4 = pretax4 - tax4
        assert abs((gp3 + gp4) / (rev3 + rev4) - h2_margin) < 1e-12
        assert abs(pretax4 - tax4 - net4) < 1e-6
        rows.append({
            'monthly_growth_assumption': growth,
            'months_revenue_twd_thousand': months,
            'q3_revenue_twd_thousand': rev3,
            'q4_revenue_twd_thousand': rev4,
            'q3_gross_margin_assumption': gm3,
            'h2_gross_margin_assumption': h2_margin,
            'q4_implied_gross_margin': gp4 / rev4,
            'q4_gross_profit_twd_thousand': gp4,
            'q4_operating_expense_twd_thousand': expense4,
            'q4_operating_profit_twd_thousand': op4,
            'q4_nonoperating_assumption_twd_thousand': nonop4,
            'q4_pretax_twd_thousand': pretax4,
            'q4_tax_twd_thousand': tax4,
            'q4_consolidated_net_income_twd_thousand': net4,
            'parent_eps': None,
            'reason_parent_eps_missing': 'Future noncontrolling interests and weighted diluted shares are not yet modeled.',
            'one_gross_margin_pp_net_income_impact_twd_thousand': rev4 * .01 * (1 - tax_ratio),
        })

result = {
    'status': 'RESEARCH_SENSITIVITY_NOT_ADOPTED_FOR_RANKING',
    'code': '3491', 'units': 'TWD thousand unless ratio or shares',
    'historical_data_end': '2026-08',
    'sources': {
        'monthly': {'file': str(raw_file.relative_to(M)), 'uncompressed_sha256': sha(monthly_bytes), 'url': meta['url'], 'row': monthly},
        'financial': {'file': '../r94-operating-inputs/3491/inputs.json', 'sha256': sha(history_file.read_bytes())},
        'monthly_forecast': {'file': '../r93-external-target-refresh/3491-context-supplement.json', 'raw_sha256': news['sha256'], 'url': news['source_url'], 'kind': 'media relay of unnamed broker forecast'},
        'h2_margin': {'file': '../r91-q4-audit/group-a/raw/3491-cna-20260806.html', 'sha256': sha((P / 'r91-q4-audit/group-a/raw/3491-cna-20260806.html').read_bytes()), 'url': 'https://www.cna.com.tw/news/afe/202608060341.aspx', 'kind': 'company earnings-call statement relayed by CNA; H2 target, not achieved result'},
    },
    'assumptions': {
        'monthly_growth': 'Three constant-rate scenarios 17%, 18%, 19%; not the broker monthly spreadsheet.',
        'q3_gross_margin': 'Q2 actual margin repeated or 60%; both are researcher scenarios for Q3.',
        'h2_gross_margin': 'Q2 actual 55.598% repeated as a lower case, or company H2 target 60% achieved. Applying either rate to post-acquisition consolidated sales is an assumption.',
        'acquisition': 'August is the first reported consolidation month; no exact control date or full-month contribution is inferred from the by-August-12 ownership note.',
        'q4_expense_ratio': expense_ratio,
        'expense_ratio_basis': '2026H1 historical ratio held constant; no acquisition-specific expense adjustment.',
        'tax_rate': tax_ratio,
        'tax_rate_basis': '2026Q1 effective tax rate held constant. This is a historical scenario, not proof that the Q2 disposal gain was tax-exempt or a statutory tax rate.',
        'nonoperating': 'Zero scenario; neither disposal gains nor future acquisition remeasurement estimated.',
        'issued_shares_reference': shares,
        'shares_basis': 'Official issued shares reference only, not used to invent future weighted-average diluted shares.',
    },
    'rows': rows,
    'limits': ['No forecast probabilities assigned.', 'Vietnam November milestone not converted into incremental sales.', 'H1 2027 bridge absent; no four-quarter EPS or fair price.', 'No score or profitLink adoption authorized by this calculation.'],
}
(R / '3491-profit-sensitivity.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'scenarios': len(rows), 'q4_revenue_billion_twd': [min(r['q4_revenue_twd_thousand'] for r in rows)/1e6, max(r['q4_revenue_twd_thousand'] for r in rows)/1e6], 'q4_net_income_billion_twd': [min(r['q4_consolidated_net_income_twd_thousand'] for r in rows)/1e6, max(r['q4_consolidated_net_income_twd_thousand'] for r in rows)/1e6]}, ensure_ascii=False))
