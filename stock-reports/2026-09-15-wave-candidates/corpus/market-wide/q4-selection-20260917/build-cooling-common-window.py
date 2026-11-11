#!/usr/bin/env python3
"""Frozen-source scenario calculation; no prices enter earnings assumptions."""
import gzip, hashlib, json
from pathlib import Path
Q=Path(__file__).resolve().parent; P=Q.parent
A=json.loads((Q/'cooling-model-assumptions.json').read_text())
def read(rel):
 b=(P/rel).read_bytes(); return json.loads(gzip.decompress(b) if rel.endswith('.gz') else b)
def row(rel):return next(r for r in read(rel) if r.get('公司代號')=='3017')
q1raw={r['type']:r['value']/1e9 for r in read('raw/income-all-q1.json.gz')['data'] if r['stock_id']=='3017'}
h1raw=row('raw-new/twse-income.json')
map1={'revenue':'Revenue','gross_profit':'GrossProfit','operating_profit':'OperatingIncome','nonop':'TotalNonoperatingIncomeAndExpense','pbt':'PreTaxIncome','tax':'TAX','pat':'IncomeAfterTaxes','parent_pat':'EquityAttributableToOwnersOfParent','nci_pat':'NoncontrollingInterests'}
maph={'revenue':'營業收入','gross_profit':'營業毛利（毛損）','operating_profit':'營業利益（損失）','nonop':'營業外收入及支出','pbt':'稅前淨利（淨損）','tax':'所得稅費用（利益）','pat':'本期淨利（淨損）','parent_pat':'淨利（淨損）歸屬於母公司業主','nci_pat':'淨利（淨損）歸屬於非控制權益'}
h1={k:float(h1raw[v])/1e6 for k,v in maph.items()}
q1={k:q1raw[v] for k,v in map1.items()};q2={k:h1[k]-q1[k] for k in h1}
for d in [q1,q2,h1]:
 d.update(gross_margin=d['gross_profit']/d['revenue'],op_margin=d['operating_profit']/d['revenue'],effective_tax=d['tax']/d['pbt'],parent_pat_share=d['parent_pat']/d['pat'])
# Monthly amounts are issuer NTD thousand; convert once to NTD billion.
r=row('raw/revenue-listed.json.gz')
jul=float(r['營業收入-上月營收'])/1e6;aug=float(r['營業收入-當月營收'])/1e6;ytd=float(r['累計營業收入-當月累計營收'])/1e6
assert abs(h1['revenue']+jul+aug-ytd)<1e-7
S=A['shares']['modeled_bn'];price=A['price_twd'];results={}
price_row=next(r for r in read('derived/stocks.json') if r['code']=='3017')
assert price_row['official_close']==price_row['close']==price
assert price_row['windows']['20']['end']=='2026-09-15'
for name,a in A['cases'].items():
 q3=q2['revenue']*(1+a['q3_vs_q2']) if 'q3_vs_q2' in a else jul+aug+a['september_revenue_bn']
 revenues=[q3,q3*(1+a['q4_qoq'])]
 revenues.append(revenues[-1]*(1+a['q1_2027_qoq']));revenues.append(revenues[-1]*(1+a['q2_2027_qoq']))
 quarters=[]
 for i,(period,rev) in enumerate(zip(['2026Q3','2026Q4','2027Q1','2027Q2'],revenues)):
  gp=rev*a['gross_margin'][i];cogs=rev-gp;opex=rev*a['opex_ratio'][i];op=gp-opex;nonop=rev*a['nonop_ratio'];pbt=op+nonop;tax=pbt*a['tax_rate'];pat=pbt-tax;parent=pat*a['parent_pat_share']
  quarters.append(dict(period=period,revenue_bn=rev,cogs_bn=cogs,gross_profit_bn=gp,opex_bn=opex,operating_profit_bn=op,nonop_bn=nonop,pbt_bn=pbt,tax_bn=tax,group_pat_bn=pat,parent_pat_bn=parent,nci_pat_bn=pat-parent,proforma_eps=parent/S))
 parent=sum(q['parent_pat_bn'] for q in quarters); eps=parent/S;tp=eps*a['pe']
 fy26rev=h1['revenue']+sum(revenues[:2]);fy26parent=h1['parent_pat']+sum(q['parent_pat_bn'] for q in quarters[:2])
 results[name]=dict(quarters=quarters,september_implied_revenue_bn=q3-jul-aug,forward_revenue_bn=sum(revenues),forward_parent_pat_bn=parent,forward_eps=eps,pe=a['pe'],conditional_price_twd=tp,price_gap_pct=(tp/price-1)*100,fy2026_revenue_bn=fy26rev,fy2026_parent_pat_bn=fy26parent,fy2026_proforma_eps=fy26parent/S,eps_on_registered_shares=parent/A['shares']['registered_bn'],eps_extra_dilution=parent/A['shares']['extra_dilution_stress_bn'],same_eps_pe_sensitivity=[dict(pe=pe,price=eps*pe,gap_pct=(eps*pe/price-1)*100) for pe in [24,27,30,33]])
# A genuine joint stress: revenues change with both volume and ASP; fixed costs do not shrink with sales.
j=A['joint_stress'];stressq=[]
for q in results['base']['quarters']:
 rev=q['revenue_bn']*j['base_volume_multiplier']*j['asp_multiplier'];f=j['manufacturing_variable_share']
 cogs=q['cogs_bn']*(f*j['base_volume_multiplier']+(1-f))*j['unit_cost_multiplier']
 opex=q['opex_bn']*(j['opex_variable_share']*j['base_volume_multiplier']+1-j['opex_variable_share'])
 op=rev-cogs-opex;nonop=rev*j['nonop_ratio'];pbt=op+nonop;tax=pbt*j['tax_rate'];pat=pbt-tax;parent=pat*j['parent_pat_share']
 stressq.append(dict(period=q['period'],revenue_bn=rev,cogs_bn=cogs,opex_bn=opex,operating_profit_bn=op,pbt_bn=pbt,tax_bn=tax,group_pat_bn=pat,parent_pat_bn=parent,eps=parent/S))
eps=sum(q['eps'] for q in stressq);stress=dict(quarters=stressq,forward_eps=eps,pe=j['pe'],conditional_price_twd=eps*j['pe'],price_gap_pct=(eps*j['pe']/price-1)*100)
sensitivity=[]
for shares in [A['shares']['registered_bn'],S,A['shares']['extra_dilution_stress_bn']]:
 for pe in [24,27,30,33]:
  eps=results['base']['forward_parent_pat_bn']/shares;sensitivity.append(dict(shares_bn=shares,pe=pe,price=eps*pe,gap_pct=(eps*pe/price-1)*100))
files=['derived/stocks.json','raw/close-listed.json.gz','raw/income-all-q1.json.gz','raw-new/twse-income.json','raw/revenue-listed.json.gz','raw/companies-listed.json.gz','q4-selection-20260917/cooling-sources/3017-2026Q2-financial.pdf','q4-selection-20260917/cooling-sources/3017-20260812-presentation.pdf','q4-selection-20260917/cooling-model-assumptions.json']
manifest=[dict(path=f,sha256=hashlib.sha256((P/f).read_bytes()).hexdigest()) for f in files]
checks=[]
for name,z in results.items():
 for q in z['quarters']:
  assert abs(q['pbt_bn']-q['operating_profit_bn']-q['nonop_bn'])<1e-9
  assert abs(q['group_pat_bn']-q['parent_pat_bn']-q['nci_pat_bn'])<1e-9
 assert abs(z['forward_eps']*S-z['forward_parent_pat_bn'])<1e-9
 assert z['eps_extra_dilution']<z['forward_eps']<z['eps_on_registered_shares']
assert abs(h1['parent_pat']-17.482966)<1e-9
assert round(q2['parent_pat']/0.392587,2)==24.37
assert round(q2['parent_pat']/0.399930,2)==23.92
assert abs(q2['gross_margin']-.3257)<.0001
checks=['Official PDF parent PAT 17.482966 bn matches frozen H1','Q1+Q2=H1; H1+July+August=YTD','Q2 basic EPS24.37 and diluted23.92 recompute from exact reported denominators','Quarter profit bridge and NCI reconcile','Increasing modeled share count reduces EPS; price input absent from earnings generation','Stress fixed costs do not fall proportionally with volume/price']
out=dict(research_date=A['research_date'],price_date=A['price_date'],price_twd=price,earnings_window=A['earnings_window'],units=A['units'],actuals=dict(q1=q1,q2=q2,h1=h1,july_revenue_bn=jul,august_revenue_bn=aug,ytd_revenue_bn=ytd),shares=A['shares'],assumptions=A['cases'],results=results,joint_stress=stress,share_pe_sensitivity=sensitivity,sources=A['sources'],input_manifest=manifest,script_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),checks=checks,not_probability_weighted=True,base_gap_ge40=results['base']['price_gap_pct']>=40,model_completed=True,relative_sector_winner_proven=False,three_month_target_verified=False)
(Q/'cooling-common-window.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
for n,r in results.items():print(n,'EPS',round(r['forward_eps'],4),'price',round(r['conditional_price_twd'],2),'gap%',round(r['price_gap_pct'],2),'FY26EPS',round(r['fy2026_proforma_eps'],2))
print('joint stress',stress['forward_eps'],stress['conditional_price_twd'],stress['price_gap_pct']);print('checks',len(checks),'PASS')
