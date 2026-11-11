"""Accounting invariants and sensitivity responses, not forecast validation."""
import copy
import importlib.util
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('model', HERE / 'build-scenarios.py')
model = importlib.util.module_from_spec(spec)
spec.loader.exec_module(model)
a = model.read('scenario-assumptions.json')
o = model.read('1303-observed-inputs.json')
fpcc = model.read('6505/research.json')['official_h1_q2_facts']['2026Q2']['parent_net_income_twd_thousand']
results = model.calculate(a, o, fpcc)
flat = next(x for x in results if x['id'] == 'flat')
for quarter in flat['quarters']:
    assert math.isclose(quarter['fpcc_parent_profit'], fpcc), 'Inventory normalization must round-trip Q2'
    assert math.isclose(quarter['fpcc_inventory_loss_after_tax'], 3230000 * 0.8)
stress = next(x for x in results if x['id'] == 'stress')
h1 = model.read('historical-bridge.json')['actuals']['2026H1']
assert stress['four_quarter_eps'] < 2 * h1['eps_unrounded'], 'Missing below-H1-run-rate stress case'
for scenario in results:
    assert len(scenario['quarters']) == 4
    for q in scenario['quarters']:
        expected = (q['operating_profit'] + q['other_nonoperating'] + q['total_equity_income']
                    - q['own_tax'] - q['additional_equity_tax'] - q['noncontrolling'])
        assert math.isclose(expected, q['parent_profit'])
    assert math.isclose(sum(q['eps'] for q in scenario['quarters']), scenario['four_quarter_eps'])

diluted = copy.deepcopy(o)
diluted['shares_thousand'] *= 2
for before, after in zip(results, model.calculate(a, diluted, fpcc)):
    assert math.isclose(before['four_quarter_eps'] / 2, after['four_quarter_eps'])

taxed = copy.deepcopy(a)
taxed['common']['additional_tax_on_equity_income_rate'] = 0.05
for before, after in zip(results, model.calculate(taxed, o, fpcc)):
    expected_drop = sum(q['total_equity_income'] * 0.05 for q in before['quarters']) / o['shares_thousand']
    assert math.isclose(before['four_quarter_eps'] - after['four_quarter_eps'], expected_drop)

bad = copy.deepcopy(a)
bad['holding_assumptions']['8046'] = 0.6136
try:
    model.calculate(bad, o, fpcc)
except AssertionError:
    pass
else:
    raise AssertionError('Consolidated subsidiary accepted as additional equity income')

print('PASS: accounting, EPS aggregation, dilution, incremental tax, subsidiary guard, inventory round-trip, downside stress')
