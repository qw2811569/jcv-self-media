from pathlib import Path
import json,hashlib,datetime,re
from html import unescape
p=Path(__file__).resolve().parent
x=json.loads((p/'external-earnings.json').read_text());price=x['price']['close'];out=[]
for r in x['estimates']:
 assert hashlib.sha256((p/r['source_file']).read_bytes()).hexdigest()==r['source_sha256']
 assert datetime.date.fromisoformat(r['published'][:10]).strftime('%Y-%m-%d(%a)')==r['published']
 text=(p/r['source_file']).read_text()
 plain=unescape(re.sub(r'<[^>]+>', ' ', text))
 for n in ['eps_2026','eps_2027']:assert str(r[n]) in plain
 assert re.search(r'目標價[^。；\n]{0,35}?(?<![0-9])'+re.escape(str(r['target']))+r'\s*元', plain), 'target context missing'
 out.append(dict(id=r['id'],broker=r['broker'],eps_2026=r['eps_2026'],eps_2027=r['eps_2027'],target=r['target'],price_gap_pct=(r['target']/price-1)*100,target_divided_by_2027_eps=r['target']/r['eps_2027'],ratio_is_broker_method=False,deadline=r['target_deadline']))
result=dict(price_date=x['price']['date'],price=price,external_annual_scenarios=out,eps_2027_spread_pct=(out[0]['eps_2027']/out[1]['eps_2027']-1)*100,ranking_effect='none',same_window_eligibility='not established')
(p/'comparison.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n');print(json.dumps(result,ensure_ascii=False,indent=2))
