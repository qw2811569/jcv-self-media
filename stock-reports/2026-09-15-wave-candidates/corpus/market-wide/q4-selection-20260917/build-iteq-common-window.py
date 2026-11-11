"""ITEQ common-window scenarios, TWD billions; no target-return input."""
import json,hashlib
from pathlib import Path
ROOT=Path(__file__).parent
PRICE=519
SHARES=.363597218
POTENTIAL=.000462 # H1 430k employee-compensation +32k option equivalent; sensitivity only
KNOWN=4.749174+5.044034
Q2_REV=11.530007
Q2_OPEX=.690985
PERIODS=['2026Q3','2026Q4','2027Q1','2027Q2']
# Parameters fixed before computing outputs; ASP is blended price/product mix.
PARAMETERS=dict(september_bn=5.2,volume_qoq=[None,1.08,.95,1.06],
                asp_qoq=[None,1.08,1.02,1.03],gross_margin=[.25,.27,.27,.28],
                incremental_opex_per_revenue=.03,ramp_opex_bn=[0,.05,.10,.15],
                tax=.30,nonop_revenue_ratio=[-.002,-.003,-.003,-.003])
base=[];revenue=KNOWN+PARAMETERS['september_bn'];vol=asp=1.
for i,quarter in enumerate(PERIODS):
    if i:
        vol*=PARAMETERS['volume_qoq'][i];asp*=PARAMETERS['asp_qoq'][i]
        revenue*=PARAMETERS['volume_qoq'][i]*PARAMETERS['asp_qoq'][i]
    base.append(dict(period=quarter,revenue_bn=revenue,volume_index=vol,asp_index=asp,
                     cogs_bn=revenue*(1-PARAMETERS['gross_margin'][i]),
                     opex_bn=Q2_OPEX+.03*(revenue-Q2_REV)+PARAMETERS['ramp_opex_bn'][i],
                     nonop_bn=revenue*PARAMETERS['nonop_revenue_ratio'][i]))

def scenario(name,vs,ps,cost_factor,opex_factor,tax,pe):
    rows=[]
    for i,b in enumerate(base):
        r=dict(b);v,p=vs[i],ps[i]
        r['revenue_bn']=b['revenue_bn']*v*p
        r['volume_index']=b['volume_index']*v;r['asp_index']=b['asp_index']*p
        # Price shock does not reduce the bill of materials. Fixed/variable split is assumed.
        r['cogs_bn']=b['cogs_bn']*(.2+.8*v)*cost_factor
        if name=='upside': r['opex_bn']=b['opex_bn']+.03*(r['revenue_bn']-b['revenue_bn'])
        else:r['opex_bn']=b['opex_bn']*opex_factor
        r['gross_profit_bn']=r['revenue_bn']-r['cogs_bn']
        r['operating_profit_bn']=r['gross_profit_bn']-r['opex_bn']
        if name=='joint_adverse':r['nonop_bn']=b['nonop_bn']-.03
        r['pretax_profit_bn']=r['operating_profit_bn']+r['nonop_bn']
        r['tax_rate']=tax;r['tax_bn']=r['pretax_profit_bn']*tax;r['attributable_profit_bn']=r['pretax_profit_bn']*(1-tax)
        r['implied_cost_per_quantity_index']=r['cogs_bn']/r['volume_index']
        r['shares_bn']=SHARES;r['eps']=r['attributable_profit_bn']/SHARES
        r['gross_margin']=r['gross_profit_bn']/r['revenue_bn']
        r['operating_margin']=r['operating_profit_bn']/r['revenue_bn']
        r['scenario_pe']=pe
        r['shocks_relative_same_quarter_base']=dict(volume=v,asp=p,cost_factor=cost_factor,
                                                    opex_factor=opex_factor,fixed_cogs=.2,variable_cogs=.8)
        rows.append(r)
    ni=sum(x['attributable_profit_bn'] for x in rows);eps=ni/SHARES
    return dict(quarters=rows,forward_revenue_bn=sum(x['revenue_bn'] for x in rows),
                forward_profit_bn=ni,forward_eps=eps,pe=pe,price=eps*pe,gap_pct=(eps*pe/PRICE-1)*100,
                h2_2026_eps=sum(x['eps'] for x in rows[:2]),h1_2027_eps=sum(x['eps'] for x in rows[2:]),
                pe_sensitivity={str(x):{'price':eps*x,'gap_pct':(eps*x/PRICE-1)*100} for x in [15,20,25,30]},
                extra_h1_potential_share_sensitivity={'shares_bn':SHARES+POTENTIAL,'price':ni/(SHARES+POTENTIAL)*pe})

scenarios={
 'base':scenario('base',[1]*4,[1]*4,1,1,.30,25),
 'joint_adverse':scenario('joint_adverse',[1,.95,.93,.93],[(KNOWN+4.8)/(KNOWN+5.2),.95,.92,.92],1.04,1.08,.32,20),
 'upside':scenario('upside',[1,1.04,1.06,1.06],[(KNOWN+5.6)/(KNOWN+5.2),1.06,1.08,1.08],1.01,1,.28,30),
}
# Working-capital check: maintain Q2 DSO/DIO/DPO rather than AR alone.
q4=scenarios['base']['quarters'][1]
def nwc(rev,cogs):return rev/90*164+cogs/90*76-cogs/90*113
wc={'method':'illustrative quarter90days; DSO164,DIO76,DPO113 held at Q2; not a cash-flow forecast',
    'q2_implied_nwc_bn':nwc(Q2_REV,8.990929),'base_q4_implied_nwc_bn':nwc(q4['revenue_bn'],q4['cogs_bn'])}
wc['increment_bn']=wc['base_q4_implied_nwc_bn']-wc['q2_implied_nwc_bn']
wc['annual_4pct_financing_cost_bn']=wc['increment_bn']*.04
out=dict(status='independent_common_window_model_pending_cross_review',research_date='2026-09-17(Thu)',
         price_asof='2026-09-15(Tue)',price=PRICE,window='2026-07-01(Wed)/2027-06-30(Wed)',
         units='TWD bn, shares bn, EPS/price TWD',known_july_august_revenue_bn=KNOWN,
         base_assumptions=PARAMETERS,shares_source='TWSE basics issued2026-09-16(Wed):363597218 ordinary shares',
         scenarios=scenarios,working_capital_sensitivity=wc,
         verdict={'base_40pct_qualified':scenarios['base']['gap_pct']>=40,
                  'base_50pct_qualified':scenarios['base']['gap_pct']>=50,
                  'multiples_independently_verified_for_exact_window':False,
                  'relative_rank_claim':'Reject automatic#2. Better current momentum than2344/3231 and more conditional upside than6274 under current models; not demonstrated superior investment outcome.'},
         notes=['No H1 annualization, no EPS target inversion, no TTM multiple applied to forward EPS',
                'Future quantity, mixedASP, costs, capex ramp expenses and multiples are research assumptions',
                'H1 tax31.22%,Q2tax30.24%; base30% notTaiwan statutory20%',
                'Thai phase2 2028 and Wuxi2027-29 capacity not pulled fully into2027H1',
                'No source confirms exact-windowPE25;20/25/30 are explicit sensitivity values, not broker consensus',
                'Q3 scenario ASP adjustment only allocates September forecast difference: reported July-August revenue remains fixed; quantity and mixedASP indices are modeled proxies, not physical disclosed sheets',
                'No signed 2027 sales/price commitment was found in the cited issuer presentation; 2027 growth remains a scenario',
                'Base COGS is explicitly calibrated to assumed gross margins; incremental cost per modeled volume embeds richer material mix, ramp and inflation, not separately observed product BOM'])
(ROOT/'iteq-common-window.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
for n,s in scenarios.items():
    assert abs(sum(x['eps'] for x in s['quarters'])-s['forward_eps'])<1e-8
    print(n,round(s['forward_eps'],4),round(s['price'],2),round(s['gap_pct'],2))
    for q in s['quarters']:print(q['period'],round(q['revenue_bn'],4),round(q['cogs_bn'],4),round(q['opex_bn'],4),round(q['eps'],4))
print(wc)
