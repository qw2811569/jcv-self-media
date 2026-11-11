"""Reproduce research scenarios; values are hypotheses, not issuer forecasts."""
import datetime as dt
import gzip
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent

def read_gzip(name):
    return json.loads(gzip.decompress((ROOT / name).read_bytes()))

stock = next(r for r in json.loads((ROOT / 'derived/stocks.json').read_text()) if r['code'] == '3231')
revenue = next(r for r in read_gzip('raw/revenue-listed.json.gz') if r['公司代號'] == '3231')
h1 = next(r for r in json.loads((ROOT / 'raw-new/twse-income.json').read_text()) if r['公司代號'] == '3231')
q1_rows = [r for r in read_gzip('raw/income-all-q1.json.gz')['data'] if r['stock_id'] == '3231']
q1 = {r['type']: r['value'] / 1e9 for r in q1_rows if r['type'] != 'EPS'}

# Monetary inputs below are TWD billion; denominators are billion shares.
ACTUAL = {
    'h1_revenue_bn': float(h1['營業收入']) / 1e6,
    'h1_gross_profit_bn': float(h1['營業毛利（毛損）']) / 1e6,
    'h1_operating_profit_bn': float(h1['營業利益（損失）']) / 1e6,
    'h1_nonoperating_bn': float(h1['營業外收入及支出']) / 1e6,
    'h1_tax_bn': float(h1['所得稅費用（利益）']) / 1e6,
    'h1_pretax_bn': float(h1['稅前淨利（淨損）']) / 1e6,
    'h1_net_profit_bn': float(h1['本期淨利（淨損）']) / 1e6,
    'h1_parent_profit_bn': float(h1['淨利（淨損）歸屬於母公司業主']) / 1e6,
    'h1_weighted_basic_shares_bn': 3.144412,
    'h1_weighted_diluted_shares_bn': 3.414369,
    'h1_diluted_numerator_adjustment_bn': 0.266608,
    'july_revenue_bn': float(revenue['營業收入-上月營收']) / 1e6,
    'august_revenue_bn': float(revenue['營業收入-當月營收']) / 1e6,
    'pre_gdr_issued_shares_bn': 3.180052250,
    'gdr_new_shares_bn': 0.250,
    'post_gdr_announced_shares_bn': 3.430052250,
    'h1_potential_cb_shares_bn': 0.204239,
    'h1_potential_employee_remuneration_shares_bn': 0.043570,
    'h1_potential_restricted_shares_bn': 0.022148,
}
# Hypotheses are fixed explicitly before price calculation. No upside target is an input.
ASSUMPTIONS = {
    'bear': {
        'september_revenue_bn': 330.0, 'q4_over_q3': 1.0,
        'h1_2027_over_twice_q4': 0.85,
        'gross_margins': [0.050, 0.050, 0.050],
        'opex_ratios': [0.020, 0.020, 0.020],
        'nonoperating_ratios': [-0.0065, -0.0065, -0.0065],
        'tax_rate': 0.25, 'parent_share_of_group_net': 0.53,
        'pe': 10.0,
    },
    'base': {
        'september_revenue_bn': 370.0, 'q4_over_q3': 1.08,
        'h1_2027_over_twice_q4': 0.95,
        'gross_margins': [0.055, 0.055, 0.055],
        'opex_ratios': [0.019, 0.019, 0.019],
        'nonoperating_ratios': [-0.0045, -0.0045, -0.0045],
        'tax_rate': 0.24, 'parent_share_of_group_net': 0.586,
        'pe': 15.0,
    },
    'bull': {
        'september_revenue_bn': 410.0, 'q4_over_q3': 1.15,
        'h1_2027_over_twice_q4': 1.05,
        'gross_margins': [0.058, 0.059, 0.060],
        'opex_ratios': [0.019, 0.019, 0.019],
        'nonoperating_ratios': [-0.0025, -0.0025, -0.0025],
        'tax_rate': 0.23, 'parent_share_of_group_net': 0.62,
        'pe': 17.0,
    },
}

def weighted_shares_for_2026(issuance_date):
    # Simplified accounting estimate: actual H1 weighted denominator, then issued-share proxy.
    start, half, end = dt.date(2026, 1, 1), dt.date(2026, 7, 1), dt.date(2027, 1, 1)
    return (ACTUAL['h1_weighted_basic_shares_bn'] * (half-start).days
            + ACTUAL['pre_gdr_issued_shares_bn'] * (issuance_date-half).days
            + ACTUAL['post_gdr_announced_shares_bn'] * (end-issuance_date).days) / (end-start).days

def forecast(a):
    q3 = ACTUAL['july_revenue_bn'] + ACTUAL['august_revenue_bn'] + a['september_revenue_bn']
    q4 = q3 * a['q4_over_q3']
    next_h1 = q4 * 2 * a['h1_2027_over_twice_q4']
    rows = []
    for i, (period, sales) in enumerate(zip(['2026Q3','2026Q4','2027H1'], [q3,q4,next_h1])):
        gp = sales*a['gross_margins'][i]
        op = gp-sales*a['opex_ratios'][i]
        nonop = sales*a['nonoperating_ratios'][i]
        pbt = op+nonop
        tax = pbt*a['tax_rate']
        pat = pbt-tax
        parent = pat*a['parent_share_of_group_net']
        rows.append(dict(period=period,revenue_bn=sales,gross_profit_bn=gp,operating_profit_bn=op,
            nonoperating_bn=nonop,pretax_bn=pbt,tax_bn=tax,group_net_bn=pat,parent_net_bn=parent,
            parent_net_margin=parent/sales))
    fy_parent = ACTUAL['h1_parent_profit_bn'] + sum(x['parent_net_bn'] for x in rows[:2])
    forward_parent = sum(x['parent_net_bn'] for x in rows)
    post_shares = ACTUAL['post_gdr_announced_shares_bn']
    extra_shares = ACTUAL['h1_potential_cb_shares_bn'] + ACTUAL['h1_potential_employee_remuneration_shares_bn']
    # Issued-share proxy already includes issued restricted shares; do not add that item twice.
    eps = forward_parent/post_shares
    eps_potential = forward_parent/(post_shares+extra_shares)
    target = eps*a['pe']
    target_potential = eps_potential*a['pe']
    fy_weighted = weighted_shares_for_2026(dt.date(2026,9,16))
    return dict(quarters=rows,fy2026_revenue_bn=ACTUAL['h1_revenue_bn']+q3+q4,
        fy2026_parent_net_bn=fy_parent,fy2026_eps_weighted_estimate=fy_parent/fy_weighted,
        fy2026_eps_post_gdr_proforma=fy_parent/post_shares,
        fy2026_eps_weighted_sept10_sensitivity=fy_parent/weighted_shares_for_2026(dt.date(2026,9,10)),
        forward_period='2026H2-2027H1',forward_revenue_bn=q3+q4+next_h1,
        forward_parent_net_bn=forward_parent,forward_eps_post_gdr=eps,
        forward_eps_plus_cb_employee_no_interest_addback=eps_potential,
        pe=a['pe'],fair_price_post_gdr=target,price_return_pct=(target/stock['close']-1)*100,
        fair_price_plus_potential_shares=target_potential,
        price_return_plus_potential_shares_pct=(target_potential/stock['close']-1)*100,
        no_gdr_counterfactual_price=forward_parent/ACTUAL['pre_gdr_issued_shares_bn']*a['pe'])

results = {name: forecast(a) for name,a in ASSUMPTIONS.items()}
base = results['base']
sens = []
for op_delta in [-0.005,0,0.005]:
    for multiple in [10,12,15,17]:
        a = dict(ASSUMPTIONS['base'])
        a['gross_margins'] = [x+op_delta for x in a['gross_margins']]
        a['pe'] = multiple
        r = forecast(a)
        sens.append(dict(op_margin_delta_pp=op_delta*100,pe=multiple,
                         eps=r['forward_eps_post_gdr'],price=r['fair_price_post_gdr'],return_pct=r['price_return_pct']))

actual_ratios = {}
for period,vals in [('2026Q1',q1),('2026H1',{
    'Revenue': ACTUAL['h1_revenue_bn'],'GrossProfit':ACTUAL['h1_gross_profit_bn'],
    'OperatingIncome':ACTUAL['h1_operating_profit_bn'],
    'TotalNonoperatingIncomeAndExpense':ACTUAL['h1_nonoperating_bn'],
    'TAX':ACTUAL['h1_tax_bn'],'PreTaxIncome':ACTUAL['h1_pretax_bn'],
    'IncomeAfterTaxes':ACTUAL['h1_net_profit_bn'],
    'EquityAttributableToOwnersOfParent':ACTUAL['h1_parent_profit_bn']})]:
    actual_ratios[period] = {'gross_margin': vals['GrossProfit']/vals['Revenue'],
        'operating_margin': vals['OperatingIncome']/vals['Revenue'],
        'nonoperating_ratio':vals['TotalNonoperatingIncomeAndExpense']/vals['Revenue'],
        'effective_tax_rate':vals['TAX']/vals['PreTaxIncome'],
        'parent_fraction':vals['EquityAttributableToOwnersOfParent']/vals['IncomeAfterTaxes']}
h1vals = {'Revenue':ACTUAL['h1_revenue_bn'],'GrossProfit':ACTUAL['h1_gross_profit_bn'],'OperatingIncome':ACTUAL['h1_operating_profit_bn'],'TotalNonoperatingIncomeAndExpense':ACTUAL['h1_nonoperating_bn'],'TAX':ACTUAL['h1_tax_bn'],'PreTaxIncome':ACTUAL['h1_pretax_bn'],'IncomeAfterTaxes':ACTUAL['h1_net_profit_bn'],'EquityAttributableToOwnersOfParent':ACTUAL['h1_parent_profit_bn']}
q2={k:v-q1[k] for k,v in h1vals.items()}
actual_ratios['2026Q2']={'gross_margin':q2['GrossProfit']/q2['Revenue'],'operating_margin':q2['OperatingIncome']/q2['Revenue'],'nonoperating_ratio':q2['TotalNonoperatingIncomeAndExpense']/q2['Revenue'],'effective_tax_rate':q2['TAX']/q2['PreTaxIncome'],'parent_fraction':q2['EquityAttributableToOwnersOfParent']/q2['IncomeAfterTaxes']}
peers = [r for r in read_gzip('raw/official-listed-multiples.json.gz') if r['Code'] in ['3231','2382','6669','2317','2356','2376','3443']]

out = dict(research_date='2026-09-17(Thu)',price_date='2026-09-15(Tue)',price=stock['close'],
    role='Independent scenario model; not a replication of BofA research and not a probability forecast',
    units={'money':'TWD billion','shares':'billion shares','eps_and_price':'TWD/share','ratios':'fraction'},
    actual_inputs=ACTUAL,actual_ratios=actual_ratios,assumptions=ASSUMPTIONS,results=results,
    sensitivity=sens,peer_ttm_pe_snapshot=peers,
    simplified_fy2026_weighted_shares_sept16_bn=weighted_shares_for_2026(dt.date(2026,9,16)),
    dilution_notes=['Sep14 issuer announcement specifies 250m new subscription certificates and 3,430,052,250 resulting shares; not merely the Aug4 authorization ceiling.',
      'Valuation uses full post-GDR issued shares throughout, not forecast GAAP weighted EPS.',
      'Potential share stress adds H1 204.239m CB shares and 43.570m remuneration shares; excludes 22.148m restricted-share increment because issued-share proxy already includes restricted shares.',
      'Potential share stress does not add back convertible interest or fair-value adjustments; therefore it is a conservative denominator sensitivity, not IAS33 diluted EPS.',
      '2026 accounting EPS is an estimate using actual H1 weighted shares and H2 issued-share proxy; vesting, conversion and issue entitlement dates can change it.'],
    formula='parent_profit = revenue * (gross_margin - opex_ratio + nonoperating_ratio) * (1-tax_rate) * parent_share_of_group_net; forward_price = sum(parent_profit_2026Q3_2026Q4_2027H1)/post_GDR_shares * PE',
    sources={
      'h1_financial_pdf':{'url':'https://www.wistron.com/file/ac89527f-3611-4aa9-b0a7-b922d25ef08b/274415_115Q2_%E5%90%88%E4%BD%B5_%E8%8B%B1%E6%96%87%E5%AE%8C%E7%A8%BF%E8%B2%A1%E5%A0%B1_IMSv5.pdf.pdf','type':'issuer filing','pages_pdf_zero_index':[4,41,42],'period':'2026H1 and 2026Q2','accessed':'2026-09-17(Thu)'},
      'gdr_issuer_announcement':{'url':'https://www.moneydj.com/KMDJ/News/NewsViewer.aspx?a=ec907e83-6c5e-4147-8991-103d46788844','type':'issuer filing reprint','published':'2026-09-14(Mon)','scope':'250m new shares; resulting 3,430,052,250 shares; planned subscription-certificate listing 2026-09-16(Wed)'},
      'august_and_q4_outlook':{'url':'https://www.moneydj.com/kmdj/news/newsviewer.aspx?a=11213422-bb4c-48bf-82dd-b8c9731639cc','type':'media issuer interview','published':'2026-09-09(Wed)'},
      'bofa_summary':{'url':'https://technews.tw/2026/09/10/wistron-ai-server-2/','type':'media broker summary, original not obtained','published':'2026-09-10(Thu)','scope':'September 370bn forecast and 15x 2026H2-2027H1; own model does not reverse engineer 265 target'},
      'historical_forward_pe_reference':{'url':'https://wealth.firstbank.com.tw/investment-tips/trend-insight/news/news-detail?id=%7B5397D0B9-33D8-4611-827C-3B26C62D64A0%7D','type':'MoneyDJ reprint, single point not statistical range','published':'2026-04-20(Mon)'},
      'issuer_margin_outlook':{'url':'https://www.ttv.com.tw/finance/view/default.asp?from=587&i=08202605090098AEEAC0022B4C6AA1726577EFB56DA2DA3D','type':'MoneyDJ issuer interview reprint','published':'2026-08-05(Wed)'},
      'official_pe_snapshot':{'url':'https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL','type':'TWSE TTM PE','asof':'2026-09-15(Tue)','local':'../raw/official-listed-multiples.json.gz'}},
    input_manifest=[{'path':'../'+f,'sha256':hashlib.sha256((ROOT/f).read_bytes()).hexdigest()} for f in ['derived/stocks.json','raw/revenue-listed.json.gz','raw-new/twse-income.json','raw/income-all-q1.json.gz','raw/official-listed-multiples.json.gz']],
    code_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest())
(HERE/'wistron-forward-model.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
for n,r in results.items():
    print(n,json.dumps({k:r[k] for k in ['fy2026_eps_weighted_estimate','fy2026_eps_post_gdr_proforma','forward_eps_post_gdr','fair_price_post_gdr','price_return_pct','forward_eps_plus_cb_employee_no_interest_addback','fair_price_plus_potential_shares','price_return_plus_potential_shares_pct']},ensure_ascii=False))
print('base_quarters',json.dumps(base['quarters'],ensure_ascii=False))
print('ratios',json.dumps(actual_ratios,ensure_ascii=False))
