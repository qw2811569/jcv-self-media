from pathlib import Path
import json, hashlib, math
base = Path(__file__).resolve().parent
source = base.parent / 'r95-primary-outlook/3491-profit-sensitivity.json'
data = json.loads(source.read_text())
receipt = json.loads((base / 'conditional-crosscheck.json').read_text())
assert hashlib.sha256(source.read_bytes()).hexdigest() == receipt['source_sha256']
a = data['assumptions']
assert len(data['rows']) == len(receipt['rows']) == 12
values = []
for row, expected in zip(data['rows'], receipt['rows']):
    q3net = row['q3_revenue_twd_thousand'] * (row['q3_gross_margin_assumption'] - a['q4_expense_ratio']) * (1 - a['tax_rate'])
    per_share = (q3net + row['q4_consolidated_net_income_twd_thousand']) * 1000 / a['issued_shares_reference']
    value = (per_share + 8.32) * 35
    assert math.isclose(value, expected['conditional_value_at_35'], rel_tol=1e-12)
    assert row['parent_eps'] is None
    values.append(value)
assert all(math.isclose(x, y, rel_tol=1e-12) for x, y in zip([min(values), max(values)], receipt['range']))
print('12 conditional cases reproduced:', min(values), max(values))
