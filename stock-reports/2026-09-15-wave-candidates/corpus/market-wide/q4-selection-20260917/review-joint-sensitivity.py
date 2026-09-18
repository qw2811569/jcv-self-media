import json
from pathlib import Path
q=Path(__file__).resolve().parent
w=json.loads((q/'wistron-forward-model.json').read_text())['results']['base']
b=json.loads((q/'winbond-forward-model.json').read_text())['scenarios']['base']
r=w['forward_revenue_bn']
ni=r*(.052-.019-.0045)*.76*.534
wpost=ni/3.43005225*15
wdil=ni/3.67786125*15
loss=(b['fy2027_cms_revenue_bn']+b['fy2027_flash_revenue_bn'])*.12
# Same bit volumes, 12% ASP decline in both memory groups. Two distinct cost responses.
newr=b['fy2027_revenue_bn']-loss
fixed_margin=(newr*.6-b['operating_expenses_bn'])*.8/4.72*8
fixed_cost=(b['operating_profit_bn']-loss)*.8/4.72*8
out={
'research_date':'2026-09-17(Thu)',
'wistron_joint':{'assumptions':'base revenue; GM5.2%; opex1.9%; nonop-0.45%; tax24%; parent53.4%; PE15', 'post_gdr_price':wpost,'post_gdr_gap_pct':(wpost/182.5-1)*100,'plus_potential_shares_price':wdil,'plus_potential_gap_pct':(wdil/182.5-1)*100},
'winbond_asp_down12':{'assumptions':'base bit volumes; CMS and Flash ASP down12%; other business unchanged; PE8; tax20%; no probabilities', 'revenue_bn':newr,'hold60pct_gross_margin_and_fixed_opex_price':fixed_margin,'hold60pct_gross_margin_and_fixed_opex_gap_pct':(fixed_margin/159.5-1)*100,'hold_absolute_cogs_and_opex_price':fixed_cost,'hold_absolute_cogs_and_opex_gap_pct':(fixed_cost/159.5-1)*100,'interpretation':'Same bit output does not prove all costs fixed; unchanged60%GM implicitly allows COGS to fall with ASP. Show both sensitivities; neither is a forecast.'}}
(q/'review-joint-sensitivity.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(out,ensure_ascii=False,indent=2))
