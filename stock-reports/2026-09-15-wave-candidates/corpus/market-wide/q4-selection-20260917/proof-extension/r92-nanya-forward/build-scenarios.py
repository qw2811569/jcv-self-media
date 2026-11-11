"""Conditional earnings sensitivity. No fair-value multiple or adoption to live scores."""
from pathlib import Path
import copy
import hashlib
import json
import math

HERE = Path(__file__).resolve().parent


def read(name):
    return json.loads((HERE / name).read_text())


def revenue_path(known, last_month, september_multiplier, following):
    values = [known + last_month * september_multiplier]
    for multiplier in following:
        values.append(values[-1] * multiplier)
    assert len(values) == 4
    return values


def calculate(assumptions, observed, fpcc):
    assert set(assumptions['holding_assumptions']) == {'2408', '6505'}, 'Consolidated subsidiaries cannot be added as associates'
    assert assumptions['valuation_multiple'] is None, 'This sensitivity does not establish a multiple'
    shares = observed['shares_thousand']
    assert shares > 0
    common = assumptions['common']
    output = []
    for s in assumptions['scenarios']:
        own = revenue_path(observed['revenue_known_q3_first_two_months_twd_thousand'],
                           observed['revenue_twd_thousand']['2026-08'],
                           s['1303_september_vs_august'], s['1303_next_quarter_revenue_multipliers'])
        memory = revenue_path(sum(assumptions['2408_known_revenue'].values()),
                              assumptions['2408_known_revenue']['2026-08'],
                              s['2408_september_vs_august'], s['2408_next_quarter_revenue_multipliers'])
        rows = []
        for i, quarter in enumerate(assumptions['quarters']):
            op = own[i] * s['1303_operating_margins'][i]
            memory_parent = memory[i] * s['2408_parent_net_margins'][i]
            inventory_after_tax_factor = 1 - common['6505_inventory_tax_rate']
            normalized_fpcc = fpcc + common['6505_q2_inventory_loss_pretax'] * inventory_after_tax_factor
            inventory_impact = s['6505_inventory_loss_pretax'][i] * inventory_after_tax_factor
            fpcc_parent = normalized_fpcc * s['6505_normalized_profit_vs_q2'][i] - inventory_impact
            memory_equity = memory_parent * assumptions['holding_assumptions']['2408']
            fpcc_equity = fpcc_parent * assumptions['holding_assumptions']['6505']
            equity = memory_equity + fpcc_equity + common['other_equity_quarter'] + common['equity_recognition_adjustment_quarter']
            own_pretax = op + common['other_nonoperating_quarter']
            own_tax = max(own_pretax, 0) * common['tax_rate_on_positive_non_equity_profit']
            extra_tax = max(equity, 0) * common['additional_tax_on_equity_income_rate']
            nci = (own_pretax - own_tax) * common['nci_share_of_after_tax_non_equity_profit']
            parent = own_pretax + equity - own_tax - extra_tax - nci
            rows.append(dict(quarter=quarter, consolidated_revenue=own[i], operating_profit=op,
                             memory_revenue=memory[i], memory_parent_profit=memory_parent,
                             fpcc_parent_profit=fpcc_parent, fpcc_normalized_q2_parent_profit=normalized_fpcc,
                             fpcc_inventory_loss_after_tax=inventory_impact, memory_equity_income=memory_equity,
                             fpcc_equity_income=fpcc_equity, total_equity_income=equity,
                             other_nonoperating=common['other_nonoperating_quarter'],
                             own_tax=own_tax, additional_equity_tax=extra_tax,
                             noncontrolling=nci, parent_profit=parent, eps=parent / shares))
        parent = sum(x['parent_profit'] for x in rows)
        eps = parent / shares
        assert math.isclose(eps, sum(x['eps'] for x in rows))
        output.append(dict(id=s['id'], label=s['label'], quarters=rows, four_quarter_parent_profit=parent,
                           four_quarter_eps=eps, fair_price=None, upside=None,
                           memory_contribution_eps=sum(x['memory_equity_income'] for x in rows) / shares,
                           fpcc_contribution_eps=sum(x['fpcc_equity_income'] for x in rows) / shares))
    return output


if __name__ == '__main__':
    inputs = ['scenario-assumptions.json', '1303-observed-inputs.json', '6505/research.json',
              '2408/research.json', 'historical-bridge.json']
    a, o, f, memory_research, bridge = [read(x) for x in inputs]
    # The flat ancillary-income assumptions must reconcile to the source bridge.
    h1 = bridge['actuals']['2026H1']
    derived_common = {
        'other_equity_quarter': bridge['h1_equity_income_split']['other_associates_and_adjustments'] / 2,
        'other_nonoperating_quarter': h1['other_nonoperating_ex_equity'] / 2,
    }
    for key, value in derived_common.items():
        assert math.isclose(a['common'][key], value), f'Stale H1 anchor: {key}'
        a['common'][key] = value
    assert o['shares_thousand'] == bridge['shares_thousand']
    memory_q2 = memory_research['actual_financials']['reported']['2026Q2']
    historical_anchors = {
        '2408_q2_parent_net_margin': memory_q2['parent_net_income'] / memory_q2['revenue'],
        '1303_h1_non_equity_tax_proxy': h1['tax_over_pretax_ex_equity_proxy'],
        '1303_h1_nci_non_equity_after_tax_proxy': h1['noncontrolling'] / (
            h1['operating_profit'] + h1['other_nonoperating_ex_equity'] - h1['tax']),
    }
    fpcc = f['official_h1_q2_facts']['2026Q2']['parent_net_income_twd_thousand']
    assert fpcc == 20777897
    results = calculate(a, o, fpcc)
    taxed = copy.deepcopy(a)
    taxed['common']['additional_tax_on_equity_income_rate'] = 0.05
    tax_results = calculate(taxed, o, fpcc)
    for row, tax_row in zip(results, tax_results):
        row['eps_if_additional_equity_tax_5_percent'] = tax_row['four_quarter_eps']
        assert row['four_quarter_eps'] > tax_row['four_quarter_eps']
    for rate in a['own_tax_sensitivity_rates']:
        variant = copy.deepcopy(a)
        variant['common']['tax_rate_on_positive_non_equity_profit'] = rate
        for row, alternative in zip(results, calculate(variant, o, fpcc)):
            row.setdefault('own_tax_sensitivity_eps', {})[str(rate)] = alternative['four_quarter_eps']
    result = dict(status=a['status'], information_cutoff=a['information_cutoff'],
                  window=['2026-07-01(Wed)', '2027-06-30(Wed)'], unit=a['unit'],
                  inputs_sha256={n: hashlib.sha256((HERE / n).read_bytes()).hexdigest() for n in inputs},
                  historical_comparison_anchors=historical_anchors,
                  source_roles={'2408/research.json': 'Historical margin comparison; forward margins are researcher inputs',
                                'historical-bridge.json': 'Derives ancillary income anchors and validates 1303 share count',
                                '6505/research.json': 'Reported Q2 parent-profit base'},
                  scenarios=results, live_adoption=False,
                  interpretation='Conditional arithmetic, not probabilistic earnings forecasts. Multiples and price targets remain unassigned.')
    (HERE / 'scenario-results.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps([dict(scenario=x['label'], eps=round(x['four_quarter_eps'], 2),
                           equity_tax_5pct_eps=round(x['eps_if_additional_equity_tax_5_percent'], 2))
                      for x in results], ensure_ascii=False))
