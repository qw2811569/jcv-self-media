"""Reconcile disclosed 1303 earnings before making forward assumptions."""
from pathlib import Path
import hashlib
import json

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / 'r89-nanya' / 'research.json'
data = json.loads(SOURCE.read_text())
actuals = {k: dict(v) for k, v in data['financials'].items() if isinstance(v, dict)}
actuals['2026Q1'] = {
    k: actuals['2026H1'][k] - actuals['2026Q2'][k]
    for k in actuals['2026H1'] if k != 'eps'
}
shares_thousand = 7_930_822  # official financial PDF p32, printed p30
for period, row in actuals.items():
    row['other_nonoperating_ex_equity'] = row['nonoperating_income'] - row['equity_method_income']
    assert row['operating_profit'] + row['nonoperating_income'] == row['pretax']
    assert row['pretax'] - row['tax'] == row['net_income']
    assert row['net_income'] - row['noncontrolling'] == row['parent_net']
    row['eps_unrounded'] = row['parent_net'] / shares_thousand
    if 'eps' in row:
        assert round(row['eps_unrounded'], 2) == row['eps']
    row['operating_margin'] = row['operating_profit'] / row['revenue']
    row['reported_effective_tax_rate'] = row['tax'] / row['pretax']
    ex_equity_pretax = row['pretax'] - row['equity_method_income']
    row['tax_over_pretax_ex_equity_proxy'] = row['tax'] / ex_equity_pretax if ex_equity_pretax > 0 else None
    if ex_equity_pretax <= 0:
        row['tax_proxy_unavailable_reason'] = 'Nonpositive pretax income excluding equity-method income.'

h1 = actuals['2026H1']
nanya_tech = data['associates']['nanya_technology']['h1_recognized_investment_income']
fpcc = data['associates']['formosa_petrochemical']['h1_recognized_investment_income']
residual = h1['equity_method_income'] - nanya_tech - fpcc
assert residual == 417_607
waterfall = [h1['operating_profit'], nanya_tech, fpcc, residual,
             h1['other_nonoperating_ex_equity'], -h1['tax'], -h1['noncontrolling']]
assert sum(waterfall) == h1['parent_net']
result = {
    'status': 'HISTORICAL_RECONCILIATION_ONLY',
    'units': 'TWD thousand; shares thousand; EPS TWD/share',
    'source_sha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
    'source_locations': {'income_statement': '2026h1.pdf p6', 'shares': '2026h1.pdf p32', 'associates': '2026h1.pdf p68'},
    'shares_thousand': shares_thousand,
    'actuals': actuals,
    'h1_equity_income_split': {'2408': nanya_tech, '6505': fpcc, 'other_associates_and_adjustments': residual},
    'h1_parent_profit_waterfall': dict(zip(
        ['operating_profit', '2408_recognized_income', '6505_recognized_income',
         'other_equity_income', 'non_equity_nonoperating', 'tax', 'noncontrolling'], waterfall)),
    'model_constraints': [
        'Do not use segment pretax profit as operating profit.',
        'Do not add subsidiary 8046 equity-method income to consolidated operating profit: it is already consolidated.',
        'Tax-over-pretax-ex-equity is a modelling proxy, not an official tax rate or jurisdiction tax rule.',
        'Disclosed H1 recognized income is authoritative; period-end holdings do not reconstruct weighted H1 recognition.',
        'Do not add listed associate market value to an earnings valuation that already capitalizes the same associate income.'
    ]
}
(HERE / 'historical-bridge.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'reconciled_periods': list(actuals), 'h1_parent_profit': sum(waterfall), 'h1_eps': h1['eps_unrounded'], 'other_equity_income': residual}))
