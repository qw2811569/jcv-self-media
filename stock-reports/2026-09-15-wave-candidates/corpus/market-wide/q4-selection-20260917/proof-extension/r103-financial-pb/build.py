"""Reproduce financial PB sensitivities from archived official inputs; no ranking mutation."""
from pathlib import Path
from decimal import Decimal as D
import json, hashlib
p=Path(__file__).resolve().parent
market=p.parents[2]
balance=market/'raw-new/twse-financial-holding-balance.json'
price=p/'twse-20260918-live.json'
b=json.loads(balance.read_text());v=json.loads(price.read_text())
assert v['date']=='20260918' and v['stat']=='OK'
bs={r['公司代號']:r for r in b}
vs={r[0]:dict(zip(v['fields'],r)) for r in v['data']}
for code in ['2881','2882','2883','2887']:
 assert bs[code]['年度']=='115' and bs[code]['季別']=='2'
 assert vs[code]['財報年/季']=='115/2'
base=D(bs['2883']['每股參考淨值']);close=D(vs['2883']['收盤價'])
rows=[]
for code in ['2882','2887','2881']:
 peer_bps=D(bs[code]['每股參考淨值']);peer_close=D(vs[code]['收盤價'])
 ratio=peer_close/peer_bps; rounded=D(vs[code]['股價淨值比'])
 assert abs(ratio-rounded)<=D('0.005')
 target=base*ratio
 rows.append(dict(code=code,name=vs[code]['證券名稱'],peer_close=float(peer_close),peer_reference_bps=float(peer_bps),official_rounded_pb=float(rounded),derived_pb=float(ratio),conditional_price=float(target),upside_pct=float((target/close-1)*100),formula='subject_reference_bps * peer_close / peer_reference_bps'))
peer_universe=[]
for code in sorted(bs):
 if code not in vs or code=='2883': continue
 r=bs[code]
 if r.get('年度')!='115' or r.get('季別')!='2' or vs[code].get('財報年/季')!='115/2': continue
 try: pb=D(vs[code]['收盤價'])/D(r['每股參考淨值'])
 except Exception: continue
 peer_universe.append(dict(code=code,name=vs[code]['證券名稱'],reference_bps=float(D(r['每股參考淨值'])),close=float(D(vs[code]['收盤價'])),derived_pb=float(pb),conditional_price=float(base*pb),upside_pct=float((base*pb/close-1)*100),selected_insurance_comparator=code in ['2881','2882','2887']))
required=close*D('1.4')/base
out=dict(status='SAME_DATE_PEER_PB_SENSITIVITY_NOT_TARGET',price_date='2026-09-18(Fri)',balance_period='2026Q2',subject=dict(code='2883',name='凱基金',close=float(close),reference_bps=float(base)),rows=rows,other_holding_comparisons=peer_universe,pb_required_for_40pct=float(required),required_price_for_40pct=float(close*D('1.4')),sources=[dict(path=str(f.relative_to(market)),sha256=hashlib.sha256(f.read_bytes()).hexdigest()) for f in [balance,price]],limitations=['Peer ratios are observed prices, not justified target multiples','Reference BPS is not ordinary-share BPS; do not substitute 26.71','Different insurance and banking business mixes require ROE, capital and OCI comparison','Holding-company universe is from the archived TWSE balance file, not all financial industry stocks','Corporate actions and reference-BPS adjustment reconciliation not established; no dividend adjustment inferred from yield','No Q4 arrival probability inferred','Does not update frozen teaching or market ranks'])
(p/'comparison.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(out,ensure_ascii=False,indent=2))
