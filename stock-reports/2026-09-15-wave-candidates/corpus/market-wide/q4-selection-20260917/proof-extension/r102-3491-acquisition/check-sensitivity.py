"""Recompute input sensitivities; never generate a forecast or model price."""
from pathlib import Path
from decimal import Decimal as D
import json, hashlib, datetime
p=Path(__file__).resolve().parent
r=json.loads((p/'sensitivity.json').read_text())
a=json.loads((p/'acquisition-facts.json').read_text())
assert hashlib.sha256((p/a['source']).read_bytes()).hexdigest()==a['sha256']
for row in json.loads((p/'additional-sources.json').read_text()):
    assert hashlib.sha256((p/row['file']).read_bytes()).hexdigest()==row['sha256']
share_receipt=json.loads((p.parent/'r95-primary-outlook/3491-shares-receipt.json').read_text())
s=D(str(share_receipt['issued_shares']))
assert s==D(r['issued_share_reference'])
assert D(str(a['before_pct']))+D(str(a['acquired_pct']))==D(str(a['after_pct']))
extra=D(str(r['third_cb_original_face_twd']))/D(str(r['conversion_price_relay']))
values={
'additional_shares_if_entire_original_face_converts_at_this_price':extra,
'additional_pct_of_reference':extra/s*100,
'fixed_numerator_eps_reduction_pct':extra/(s+extra)*100,
'parent_eps_change_per_100m_twd_giopin_profit_at_reference_shares':D('100000000')*D(str(a['after_pct']))/100/s,
'nci_profit_twd_per_100m_twd_giopin_profit':D('100000000')*(100-D(str(a['after_pct'])))/100,
}
for key,value in values.items(): assert abs(D(str(r[key]))-value)<D('0.00000001'),key
for key in ['board_decision','ownership_confirmation_by']:
    value=a[key];assert datetime.date.fromisoformat(value[:10]).strftime('%Y-%m-%d(%a)')==value
assert r['status']=='INPUT_SENSITIVITY_NOT_EPS_FORECAST'
print('PASS source hashes, ownership arithmetic, fixed-share sensitivities and date weekdays; no forecast adopted')
