"""Reproduce explicit research scenarios; amounts are TWD billions, not forecasts from Winbond."""
import json
from pathlib import Path
from datetime import date

ROOT = Path(__file__).parent
SOURCE = ROOT / 'winbond-sources'
PRICE = 159.5
SHARES = 4.72  # Q2 investor presentation p9: post full ECB conversion announced 2026-08-03
Q2_REVENUE = 59.843265
Q3_KNOWN = (26773179 + 27308717) / 1_000_000
OTHER_QUARTER = 8.143  # Q2 consolidated less memory revenue, held flat assumption

# All parameters below are analyst scenarios. ASP includes product-mix effects.
PARAMS = {
    'bear': dict(september=25, cms_q4_bits=0.98, cms_q4_asp=0.95,
                 flash_q4_bits=1.00, flash_q4_asp=1.03,
                 cms_2027_bits=1.05, cms_2027_asp=0.70,
                 flash_2027_bits=1.05, flash_2027_asp=0.80,
                 gross_margin=0.45, opex_ratio=0.18, pe=6),
    'base': dict(september=28, cms_q4_bits=1.04, cms_q4_asp=1.10,
                 flash_q4_bits=1.04, flash_q4_asp=1.12,
                 cms_2027_bits=1.12, cms_2027_asp=1.00,
                 flash_2027_bits=1.10, flash_2027_asp=1.00,
                 gross_margin=0.60, opex_ratio=0.16, pe=8),
    'bull': dict(september=30, cms_q4_bits=1.07, cms_q4_asp=1.20,
                 flash_q4_bits=1.07, flash_q4_asp=1.22,
                 cms_2027_bits=1.20, cms_2027_asp=1.10,
                 flash_2027_bits=1.15, flash_2027_asp=1.10,
                 gross_margin=0.66, opex_ratio=0.16, pe=10),
}

rows = {}
for name, p in PARAMS.items():
    q3 = Q3_KNOWN + p['september']
    q3_memory = q3 - OTHER_QUARTER
    # 53:33 is Q2 CMS:Flash mix; normalized within memory. Q3 actual mix is undisclosed.
    q3_cms, q3_flash = q3_memory * 53/86, q3_memory * 33/86
    q4_cms = q3_cms * p['cms_q4_bits'] * p['cms_q4_asp']
    q4_flash = q3_flash * p['flash_q4_bits'] * p['flash_q4_asp']
    q4 = q4_cms + q4_flash + OTHER_QUARTER
    fy27_cms = 4*q4_cms*p['cms_2027_bits']*p['cms_2027_asp']
    fy27_flash = 4*q4_flash*p['flash_2027_bits']*p['flash_2027_asp']
    revenue = fy27_cms + fy27_flash + 4*OTHER_QUARTER
    gross_profit = revenue*p['gross_margin']
    operating_expenses = revenue*p['opex_ratio']
    operating_profit = gross_profit-operating_expenses
    # No gains on securities/FX. NCI assumed zero (H1 NCI loss is not extrapolated).
    attributable_profit = operating_profit * 0.80
    eps = attributable_profit/SHARES
    rows[name] = dict(assumptions=p, q3_revenue_bn=q3, q3_cms_bn=q3_cms,
                     q3_flash_bn=q3_flash, q4_cms_bn=q4_cms, q4_flash_bn=q4_flash,
                     q4_revenue_bn=q4, fy2027_cms_revenue_bn=fy27_cms,
                     fy2027_flash_revenue_bn=fy27_flash, fy2027_revenue_bn=revenue,
                     gross_profit_bn=gross_profit, operating_expenses_bn=operating_expenses,
                     operating_profit_bn=operating_profit, effective_tax_rate=.20,
                     nonoperating_profit_bn=0, noncontrolling_profit_bn=0,
                     attributable_profit_bn=attributable_profit, diluted_shares_bn=SHARES,
                     fy2027_eps=eps, price=eps*p['pe'], return_pct=(eps*p['pe']/PRICE-1)*100,
                     price_sensitivity={str(pe):dict(price=eps*pe,return_pct=(eps*pe/PRICE-1)*100)
                                        for pe in [4,6,8,10]})

per_rows=json.loads((SOURCE/'finmind-per-20210101-20260915.json').read_text())['data']
history={}
for year in range(2021,2027):
    yearrows=[r for r in per_rows if r['date'].startswith(str(year))]
    history[str(year)]={}
    for field in ['PER','PBR']:
        vals=sorted(r[field] for r in yearrows if r[field]>0)
        history[str(year)][field]={'positive_observations':len(vals),'quantiles_nearest_rank':
                                 {str(q):vals[round((len(vals)-1)*q)] for q in [0,.1,.25,.5,.75,.9,1]}}

result=dict(status='research_scenarios_not_company_guidance_not_reviewed',
            created='2026-09-17(Thu)', price_asof='2026-09-15(Tue)', price=PRICE,
            forecast_period='2027-01-01(Fri)/2027-12-31(Fri)',
            share_assumption='4.72bn fully converted ECB; no further capital raises',
            deadline='Q4 2026 rerating requires Q3 report, Q4 price/order confirmation and visible 2027 durability',
            historical_facts={'q2_revenue_bn':Q2_REVENUE,'q2_gross_margin':.662,
                              'q2_operating_margin':.484,'q2_eps':5.40,'h1_eps':7.65,
                              'q2_bvps':36.67,'july_revenue_bn':26.773179,'august_revenue_bn':27.308717},
            assumptions_notes=['No probabilities assigned to scenarios',
                               'No H1 annualization; 2027 modeled from Q3 observed revenue and explicit operating assumptions',
                               'Historical PER is trailing; it does not empirically validate a forward multiple',
                               'Other business and Q3 product mix assumptions need future disclosure validation',
                               'High-capacity NOR H2 increase cannot be applied to all company revenue or all Q4'],
            scenarios=rows, historical_valuation=history)
(ROOT/'winbond-forward-model.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
for name,r in rows.items():
    print(name,{k:round(r[k],3) for k in ['q3_revenue_bn','q4_revenue_bn','fy2027_revenue_bn','fy2027_eps','price','return_pct']})
