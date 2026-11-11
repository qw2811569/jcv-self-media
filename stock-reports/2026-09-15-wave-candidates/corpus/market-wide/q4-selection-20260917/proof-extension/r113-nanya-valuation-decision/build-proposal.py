from pathlib import Path
import hashlib
import json

here = Path(__file__).resolve().parent
base = here.parent
paths = [base / 'r92-nanya-forward/scenario-results.json',
         base / 'r105-nanya-forward-window/external-earnings.json',
         base / 'r92-nanya-forward/historical-bridge.json']
model, external, historical = [json.loads(p.read_text()) for p in paths]
assert external['company']['code'] == '1303'
assert external['price']['date'] == '2026-09-18(Fri)'
assert model['window'] == ['2026-07-01(Wed)', '2027-06-30(Wed)']
price = external['price']['close']
assert price == 238
rows = []
for scenario in model['scenarios']:
    assert [q['quarter'] for q in scenario['quarters']] == ['2026Q3', '2026Q4', '2027Q1', '2027Q2']
    eps = scenario['four_quarter_eps']
    assert abs(sum(q['eps'] for q in scenario['quarters']) - eps) < 1e-8
    value = eps * 15
    rows.append(dict(id=scenario['id'], label=scenario['label'], eps=eps,
                     fy2026_eps_with_reported_h1=historical['actuals']['2026H1']['eps'] + sum(q['eps'] for q in scenario['quarters'][:2]),
                     price_at_research_15x=value, gap_at_238_pct=(value / price - 1) * 100,
                     memory_income_share_of_eps_before_extra_tax=scenario['memory_contribution_eps'] / eps))
result = dict(status='RESEARCH_PROPOSAL_NOT_ADOPTED', price_date=external['price']['date'],
              price=price, window=model['window'], proposed_reference_scenario='flat',
              proposed_research_multiple=15, multiple_is_broker_method=False,
              rationale='Neutral carry-forward case, not most-likely forecast; proposed 15x needs method review; target/EPS ratios are arithmetic context only',
              external_implied_ratios=[dict(id=x['id'], ratio=x['target']/x['eps_2027'], not_reported_pe=True) for x in external['estimates']],
              historical_operating_margin=historical['actuals']['2026Q2']['operating_margin'],
              scenarios=rows,
              sources=[dict(file=str(p.relative_to(base)), sha256=hashlib.sha256(p.read_bytes()).hexdigest()) for p in paths])
(here/'proposal.json').write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n')
print('PASS: four scenarios recalculated; no ranking adoption')
