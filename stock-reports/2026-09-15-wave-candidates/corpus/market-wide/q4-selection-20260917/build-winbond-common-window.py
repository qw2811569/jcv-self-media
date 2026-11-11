"""Explicit forward four-quarter research scenarios. TWD billions unless stated."""
import json, hashlib
from pathlib import Path

ROOT=Path(__file__).parent
PRICE=159.5
SHARES=4.72
OTHER=8.143
Q2_MEMORY=51.7
Q2_MEMORY_OPEX=6.938
Q2_OTHER_OPEX=10.666-6.938
KNOWN_JUL_AUG=26.773179+27.308717
PERIODS=['2026Q3','2026Q4','2027Q1','2027Q2']
# Forecast parameters fixed before computing targets; mixed ASP includes product mix.
QOQ_CMS_BITS=[None,1.04,.98,1.04]
QOQ_CMS_ASP=[None,1.10,.98,.98]
QOQ_FLASH_BITS=[None,1.04,.98,1.03]
QOQ_FLASH_ASP=[None,1.12,.98,.98]
CMS_GM=[.72,.73,.68,.66]
FLASH_GM=[.70,.72,.68,.66]
OTHER_COGS=59.843265-39.645280-(51.700-36.337)
# At Q3 each memory product's volume index is 1; allocation is not reported product mix.
BASE=[]
cms=(KNOWN_JUL_AUG+28-OTHER)*53/86
flash=(KNOWN_JUL_AUG+28-OTHER)*33/86
cms_bits=flash_bits=cms_asp=flash_asp=1.0
for i,period in enumerate(PERIODS):
    if i:
        cms*=QOQ_CMS_BITS[i]*QOQ_CMS_ASP[i]
        flash*=QOQ_FLASH_BITS[i]*QOQ_FLASH_ASP[i]
        cms_bits*=QOQ_CMS_BITS[i];cms_asp*=QOQ_CMS_ASP[i]
        flash_bits*=QOQ_FLASH_BITS[i];flash_asp*=QOQ_FLASH_ASP[i]
    memory_opex=Q2_MEMORY_OPEX+.13*(cms+flash-Q2_MEMORY)+[0,0,.5,1.0][i]
    other_opex=Q2_OTHER_OPEX*(1.02**(i+1))
    BASE.append(dict(period=period,cms_revenue_bn=cms,flash_revenue_bn=flash,other_revenue_bn=OTHER,
                     cms_bits_index=cms_bits,cms_asp_index=cms_asp,
                     flash_bits_index=flash_bits,flash_asp_index=flash_asp,
                     cms_cogs_bn=cms*(1-CMS_GM[i]),flash_cogs_bn=flash*(1-FLASH_GM[i]),
                     other_cogs_bn=OTHER_COGS,memory_opex_bn=memory_opex,
                     other_opex_bn=other_opex,explicit_ramp_rd_bn=[0,0,.5,1.0][i]))

def transform(name, pe, bit_shocks, asp_shocks, cost_inflation, opex_multiplier, tax):
    rows=[]
    for i,b in enumerate(BASE):
        r=dict(b);v,a=bit_shocks[i],asp_shocks[i]
        for product in ['cms','flash']:
            r[product+'_revenue_bn']=b[product+'_revenue_bn']*v*a
            r[product+'_bits_index']=b[product+'_bits_index']*v
            r[product+'_asp_index']=b[product+'_asp_index']*a
            # Stress cost is tied to physical output, never mechanically to selling price.
            r[product+'_cogs_bn']=b[product+'_cogs_bn']*(.35+.65*v)*cost_inflation
        if name=='upside':
            added_rev=sum(r[p+'_revenue_bn']-b[p+'_revenue_bn'] for p in ['cms','flash'])
            r['memory_opex_bn']=b['memory_opex_bn']+.13*added_rev
        else:
            r['memory_opex_bn']=b['memory_opex_bn']*opex_multiplier
        r['other_opex_bn']=b['other_opex_bn']*opex_multiplier
        r['revenue_bn']=sum(r[p+'_revenue_bn'] for p in ['cms','flash','other'])
        r['cogs_bn']=sum(r[p+'_cogs_bn'] for p in ['cms','flash','other'])
        r['gross_profit_bn']=r['revenue_bn']-r['cogs_bn']
        r['opex_bn']=r['memory_opex_bn']+r['other_opex_bn']
        r['operating_profit_bn']=r['gross_profit_bn']-r['opex_bn']
        r.update(nonoperating_bn=0,nci_profit_bn=0,tax_rate=tax,diluted_shares_bn=SHARES,scenario_pe=pe)
        r['attributable_profit_bn']=r['operating_profit_bn']*(1-tax)
        r['eps']=r['attributable_profit_bn']/SHARES
        r['gross_margin']=r['gross_profit_bn']/r['revenue_bn']
        r['operating_margin']=r['operating_profit_bn']/r['revenue_bn']
        r['shock_vs_same_quarter_base']=dict(bits=v,asp=a,cogs_inflation=cost_inflation,
                                             fixed_cost_share=.35,variable_cost_share=.65,
                                             opex_multiplier=opex_multiplier)
        rows.append(r)
    eps=sum(x['eps'] for x in rows)
    return dict(quarters=rows,forward_eps=eps,forward_revenue_bn=sum(x['revenue_bn'] for x in rows),
                price=eps*pe,pe=pe,gap_pct=(eps*pe/PRICE-1)*100,
                h2_2026_eps=sum(x['eps'] for x in rows[:2]),h1_2027_eps=sum(x['eps'] for x in rows[2:]),
                pe_sensitivity={str(p):dict(price=eps*p,gap_pct=(eps*p/PRICE-1)*100) for p in [4,6,8,10]})

q3_base_memory=BASE[0]['cms_revenue_bn']+BASE[0]['flash_revenue_bn']
scenarios={
 'base':transform('base',8,[1]*4,[1]*4,1,1,.20),
 'joint_adverse':transform('joint_adverse',6,[1,.95,.92,.92],
                          [(KNOWN_JUL_AUG+25-OTHER)/q3_base_memory,.88,.82,.82],1.05,1.05,.22),
 'upside':transform('upside',10,[1,1.03,1.05,1.05],
                     [(KNOWN_JUL_AUG+30-OTHER)/q3_base_memory,1.05,1.07,1.07],.98,1,.20),
}
# Full-period worst timing financing illustration; acquisition closes outside this forecast window.
deal_cash_bn=35.392
acq={}
for funding_rate in [.03,.05]:
    aftertax_cost=deal_cash_bn*funding_rate*(1-.20)
    eps_cost=aftertax_cost/SHARES
    acq[str(funding_rate)]={'full_year_interest_or_cash_yield_cost_bn':aftertax_cost,
                          'forward_eps_reduction':eps_cost,
                          'base_pe8_price_reduction':eps_cost*8,
                          'interpretation':'hypothetical full-year funding/foregone yield; no actual rate, timing or financing claim'}

out=dict(status='common_window_research_scenarios_pending_cross_review', research_date='2026-09-17(Thu)',
         price_asof='2026-09-15(Tue)',price=PRICE,
         valuation_window='2026-07-01(Wed) to 2027-06-30(Wed)',
         forecast_known_through='2026-08 actual revenue; 2026Q2 actual financials',
         new_information_after_price_cutoff='2026-09-16(Wed) announced Infineon NOR/F-RAM acquisition; excluded target consolidation before expected 2027H2 closing',
         units='TWD bn; EPS and prices TWD per share; shares bn',
         base_parameters=dict(september_revenue_bn=28,qoq_cms_bits=QOQ_CMS_BITS,qoq_cms_asp=QOQ_CMS_ASP,
                              qoq_flash_bits=QOQ_FLASH_BITS,qoq_flash_asp=QOQ_FLASH_ASP,
                              cms_gross_margins=CMS_GM,flash_gross_margins=FLASH_GM,
                              incremental_memory_opex_per_incremental_revenue=.13),
         scenarios=scenarios,acquisition_cost_sensitivity=acq,
         assumptions=['Q3 unknown CMS/Flash split uses Q2 53:33; Q3 volume index is normalization, not bit forecast from Q2',
                      'All future segment costs/margins and unit output assumptions are analyst scenarios, not company guidance',
                      'Cost split35%fixed65%variable is a sensitivity parameter, not disclosed accounting cost structure',
                      'PE6/8/10 not independently validated forward multiples; no probabilities or December execution guarantee',
                      'Other revenue/costs held flat; opex grows2%QoQ from Q2; no transaction revenue before2027H2',
                      'Fully converted4.72bn shares every quarter is valuation denominator, not GAAP weighted EPS'])
for n,r in scenarios.items():
    assert len(r['quarters'])==4
    assert abs(r['forward_eps']*SHARES-sum(x['attributable_profit_bn'] for x in r['quarters']))<1e-8
    print(n,'EPS',round(r['forward_eps'],4),'price',round(r['price'],2),'gap',round(r['gap_pct'],2))
    for x in r['quarters']:
        print(x['period'],round(x['revenue_bn'],3),round(x['operating_margin']*100,2),round(x['eps'],3))
(ROOT/'winbond-common-window.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
