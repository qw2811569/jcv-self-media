#!/usr/bin/env python3
"""Recalculate own scenarios; input assumptions do not reference price or upside target."""
import json, hashlib
from pathlib import Path
P=Path(__file__).resolve().parent
A=json.loads((P/'optical-common-window-assumptions.json').read_text())
market=json.loads((P.parent/'derived/stocks.json').read_text())
stock=next(x for x in market if x['code']=='6442')
price=stock['official_close']
assert price==1510
issued=A['issued_shares_million']; shares=issued+A['gdr_assumed_new_shares_million']
actual_q1={'revenue':2.705681,'gross_profit':1.499180,'opex':.784913,'operating_profit':.714267,'nonoperating':.101500,'pretax_profit':.815767,'tax':.209541,'net_profit':.606226,'nci_profit':-.000537,'parent_profit':.606763,'basic_eps':7.82}
raw=next(x for x in json.loads((P.parent/'raw-new/twse-income.json').read_text()) if x['公司代號']=='6442')
mapkeys={'revenue':'營業收入','gross_profit':'營業毛利（毛損）','opex':'營業費用','operating_profit':'營業利益（損失）','nonoperating':'營業外收入及支出','pretax_profit':'稅前淨利（淨損）','tax':'所得稅費用（利益）','net_profit':'本期淨利（淨損）','nci_profit':'淨利（淨損）歸屬於非控制權益','parent_profit':'淨利（淨損）歸屬於母公司業主'}
h1={k:float(raw[v])/1e6 for k,v in mapkeys.items()}; h1['basic_eps']=float(raw['基本每股盈餘（元）'])
q2={k:h1[k]-actual_q1[k] for k in mapkeys};q2['basic_eps']=None;q2['eps_note']='Q2 basic EPS not obtained by subtracting H1 and Q1 EPS because weighted average share counts differ. Use profits.'
results={}
def profit_rows(case,revs,ss):
 rows=[]
 for i,(quarter,r) in enumerate(zip(A['quarters'],revs)):
  gp=r*case['gross_margin'][i];opex=r*case['opex_ratio'][i];op=gp-opex;nop=case['nonoperating_billion'][i];pretax=op+nop;tax=max(0,pretax)*case['tax_rate'];net=pretax-tax;nci=case['nci_profit_billion'][i];parent=net-nci
  rows.append({'quarter':quarter,'revenue_billion':r,'gross_margin':case['gross_margin'][i],'gross_profit_billion':gp,'opex_billion':opex,'operating_profit_billion':op,'nonoperating_billion':nop,'pretax_profit_billion':pretax,'tax_billion':tax,'net_profit_billion':net,'nci_profit_billion':nci,'parent_profit_billion':parent,'proforma_shares_million':ss,'proforma_eps':parent*1000/ss})
 eps=sum(x['proforma_eps'] for x in rows);value=eps*case['pe']
 return {'quarters':rows,'total_revenue_billion':sum(revs),'total_parent_profit_billion':sum(x['parent_profit_billion'] for x in rows),'proforma_eps':eps,'selected_sensitivity_pe':case['pe'],'scenario_value':value,'arithmetic_upside_pct':(value/price-1)*100,'pe_grid':{str(pe):{'value':eps*pe,'arithmetic_upside_pct':(eps*pe/price-1)*100} for pe in [20,25,30,35,40,45,50]},'qualified_base_40pct':False}
for name,c in A['cases'].items():
 q3=A['july_revenue']+A['august_revenue']+c['september_revenue'];revs=[q3]
 # Use normalized Jul-Aug run-rate, rather than a single exceptional month, for forward mix bridge.
 passive=A['q3_normalized_revenue']*A['initial_passive_mix'];other=A['q3_normalized_revenue']*(1-A['initial_passive_mix']);bridges=[]
 for i in range(3):
  prev=passive;passive*=c['passive_volume_qoq'][i]*c['same_product_asp_qoq'][i]*c['mix_value_qoq'][i];other*=c['other_revenue_qoq'][i];revs.append(passive+other)
  bridges.append({'quarter':A['quarters'][i+1],'starting_passive_revenue_billion':prev,'passive_volume_factor':c['passive_volume_qoq'][i],'same_product_asp_factor':c['same_product_asp_qoq'][i],'mix_value_factor':c['mix_value_qoq'][i],'passive_revenue_billion':passive,'other_revenue_billion':other})
 results[name]=profit_rows(c,revs,shares);results[name]['revenue_bridges']=bridges
stress=A['joint_adverse'];base=A['cases']['base'];case=dict(base);case.update({'gross_margin':[x+stress['gross_margin_pp_delta'] for x in base['gross_margin']],'opex_ratio':[x+stress['opex_ratio_pp_delta'] for x in base['opex_ratio']],'nonoperating_billion':[stress['nonoperating_billion']]*4,'tax_rate':stress['tax_rate'],'pe':stress['pe']})
revs=[A['july_revenue']+A['august_revenue']+base['september_revenue']*stress['future_revenue_factor']]+[x['revenue_billion']*stress['future_revenue_factor'] for x in results['base']['quarters'][1:]]
results['joint_adverse']=profit_rows(case,revs,shares+stress['extra_employee_shares_million'])
result={'model_id':A['model_id'],'asof':'2026-09-17(Thu)','earnings_period':A['period'],'price_date':'2026-09-15(Tue)','price':price,'price_source':'../derived/stocks.json official_close','assumptions_sha256':hashlib.sha256((P/'optical-common-window-assumptions.json').read_bytes()).hexdigest(),'actuals_billion':{'2026Q1':actual_q1,'2026Q2':q2,'2026H1':h1},'capital_basis':{'issued_million':issued,'gdr_assumed_new_million':5,'proforma_million':shares,'treasury_0_2m_not_deducted':True,'old_cb_not_added_again':True,'pending_1_367397m_not_added_again':'80.450155 + 1.367397 = 81.817552 current issued; reconcile historical balance display to avoid duplicate counting.','not_IAS33_weighted_EPS':True},'cases':results,'limitations':['No dated current consensus on this exact common window; no proved positive expectation gap.','PE grid is sensitivity, not empirically validated fair-value range.','No verified Q4 shipment volume or price commitment; supplied volume/ASP/mix factors are analyst assumptions.','GDR final price/completion and new employee grant completion not verified.','No statistical probability assigned to cases; bull upside is not a promised 2-3 month return.']}
(P/'optical-common-window.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
for name,r in results.items():print(name,'revenue',round(r['total_revenue_billion'],4),'EPS',round(r['proforma_eps'],4),'PE',r['selected_sensitivity_pe'],'value',round(r['scenario_value'],2),'upside',round(r['arithmetic_upside_pct'],2))
assert abs(h1['parent_profit']-actual_q1['parent_profit']-q2['parent_profit'])<1e-9
assert results['joint_adverse']['quarters'][0]['revenue_billion']>A['july_revenue']+A['august_revenue']
