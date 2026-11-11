#!/usr/bin/env python3
"""Deterministic forward PE bridge. No network, target-price solving or model fitting."""
from pathlib import Path
import json,hashlib,copy,math
P=Path(__file__).resolve().parent
assumptions=json.loads((P/'challengers-assumptions.json').read_text())
price_check=json.loads((P/'price-verification.json').read_text())
verified={r['code']:r['close'] for r in price_check['rows'] if r['finmind_match']}
def calc(c,s,stress=False):
    qs=[]; rev=c['jul_aug_revenue_bn']+s['september_revenue_bn']
    for i,q in enumerate(assumptions['window']):
        if i:rev*=1+s['subsequent_qoq'][i-1]
        # Stress: volume -10%, selling price -3%, unit COGS +3%; opex fixed at baseline amount.
        revenue=rev*(.90*.97 if stress else 1)
        cogs=rev*(1-s['gross_margin_pct'][i]/100)*(.90*1.03 if stress else 1)
        opex=rev*s['opex_pct'][i]/100
        gp=revenue-cogs;op=gp-opex;nonop=revenue*s['nonop_pct']/100;pbt=op+nonop
        tax=pbt*s['tax_pct']/100;pat=pbt-tax;parent=pat*s['parent_profit_share_pct']/100
        qs.append(dict(quarter=q,revenue_bn=revenue,cogs_bn=cogs,gross_profit_bn=gp,opex_bn=opex,operating_profit_bn=op,nonoperating_bn=nonop,pretax_bn=pbt,tax_bn=tax,consolidated_pat_bn=pat,parent_profit_bn=parent,shares_bn=s['shares_bn'],EPS=parent/s['shares_bn']))
    parent=sum(q['parent_profit_bn'] for q in qs);eps=parent/s['shares_bn'];pe=s['pe']*.8 if stress else s['pe'];value=eps*pe
    fy26parent=c['H1_parent_bn']+sum(q['parent_profit_bn'] for q in qs[:2])
    return {'quarters':qs,'common_window_parent_bn':parent,'common_window_revenue_bn':sum(q['revenue_bn'] for q in qs),'common_window_EPS':eps,'pe':pe,'valuation':value,'return_pct':(value/c['price']-1)*100,'snapshot_return_pct':(value/c['price_snapshot']-1)*100,'FY2026_revenue_bn':c['H1_revenue_bn']+sum(q['revenue_bn'] for q in qs[:2]),'FY2026_parent_bn':fy26parent,'FY2026_proforma_EPS':fy26parent/s['shares_bn'],'FY2026_proforma_note':'全年歸母÷同一前瞻稀釋股數，非宣稱法定加權平均EPS','joint_stress':stress}
results={'research_as_of':'2026-09-17(Thu) 上午','price_as_of':'2026-09-16(Wed)','window':'2026H2–2027H1','horizon':'Q4可能重估的價值區間；不宣稱2026-12-31(Thu)前必達。','companies':{},'input_hashes':{}}
for c,d in assumptions['companies'].items():
    assert verified[c]==d['price'],(c,verified[c],d['price'])
    rr={k:calc(d,v) for k,v in d['scenarios'].items()};rr['joint_stress']=calc(d,d['scenarios']['base'],True)
    base=rr['base'];rr['base_pe_sensitivity']=[{'pe':pe,'valuation':base['common_window_EPS']*pe,'return_pct':(base['common_window_EPS']*pe/d['price']-1)*100} for pe in d['pe_grid']]
    rr['base_dilution_sensitivity']=[{'extra_shares_pct':z,'EPS':base['common_window_EPS']/(1+z/100),'valuation':base['valuation']/(1+z/100),'return_pct':(base['valuation']/(1+z/100)/d['price']-1)*100} for z in [0,2,5]]
    for s in ['bear','base','bull','joint_stress']:
        for r in rr[s]['quarters']:
            assert math.isclose(r['gross_profit_bn']-r['opex_bn'],r['operating_profit_bn'],abs_tol=1e-10)
            assert math.isclose((r['pretax_bn']-r['tax_bn'])*d['scenarios']['base' if s=='joint_stress' else s]['parent_profit_share_pct']/100,r['parent_profit_bn'],abs_tol=1e-10)
    results['companies'][c]={'name':d['name'],'price':d['price'],'price_snapshot':d['price_snapshot'],**rr}
for f in ['challengers-assumptions.json','challengers-frozen-inputs.json','price-verification.json']:
    results['input_hashes'][f]=hashlib.sha256((P/f).read_bytes()).hexdigest()
(P/'challengers-models.json').write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n')
lines=['# 三家挑戰者可重算表','', '研究截至 2026-09-17(Thu) 上午；比較價為 2026-09-16(Wed) 收盤。財務單位十億元NTD，股數十億股。','', '| 公司 | 情境 | 同窗 EPS | 倍數 | 估值 | 相對新價 | 相對舊價 | 全年2026 EPS（同股數） |','|---|---|---:|---:|---:|---:|---:|---:|']
for c,d in results['companies'].items():
    for s in ['bear','base','bull','joint_stress']:
        r=d[s];lines.append(f"| {c} {d['name']} | {s} | {r['common_window_EPS']:.3f} | {r['pe']:.1f} | {r['valuation']:.2f} | {r['return_pct']:+.2f}% | {r['snapshot_return_pct']:+.2f}% | {r['FY2026_proforma_EPS']:.3f} |")
    lines+=['',f"## {c} 基準逐季盈利橋",'', '| 季度 | 營收 | 毛利 | 費用 | 營益 | 業外 | 稅 | 合併稅後 | 歸母 | EPS |','|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
    for q in d['base']['quarters']:
        cols=[q[x] for x in ['revenue_bn','gross_profit_bn','opex_bn','operating_profit_bn','nonoperating_bn','tax_bn','consolidated_pat_bn','parent_profit_bn','EPS']];lines.append('| '+q['quarter']+' | '+' | '.join(f'{x:.4f}' for x in cols)+' |')
    lines+=['','倍數敏感度：'+ '；'.join(f"{x['pe']}倍 → {x['valuation']:.2f}（{x['return_pct']:+.2f}%）" for x in d['base_pe_sensitivity']), '','股數敏感度：'+ '；'.join(f"另增{x['extra_shares_pct']}%股數 → {x['valuation']:.2f}（{x['return_pct']:+.2f}%）" for x in d['base_dilution_sensitivity']),'']
(P/'challengers-model-tables.md').write_text('\n'.join(lines)+'\n')
print(json.dumps({c:{s:{k:r[s][k] for k in ['common_window_EPS','valuation','return_pct','FY2026_proforma_EPS']} for s in ['bear','base','bull','joint_stress']} for c,r in results['companies'].items()},ensure_ascii=False,indent=2))
