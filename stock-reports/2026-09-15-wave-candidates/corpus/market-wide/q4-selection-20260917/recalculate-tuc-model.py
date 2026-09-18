"""Recalculate the frozen operating assumptions; preserve source annotations."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
assumption_file = ROOT / 'tuc-model-assumptions.json'
output_file = ROOT / 'tuc-forward-model.json'
a = json.loads(assumption_file.read_text())
out = json.loads(output_file.read_text())
shares = (a['current_issued_shares_million']
          + a['cb_assumed_principal_billion'] * 1000 / a['cb_assumed_conversion_price'])
out['proforma_shares_million'] = shares
out['assumptions_sha256'] = hashlib.sha256(assumption_file.read_bytes()).hexdigest()
out['case_results'] = {}
for name, c in a['cases'].items():
    revenue = [a['july_revenue'] + a['august_revenue'] + c['september_revenue'],
               c['q4_revenue'], c['q1_revenue'], c['q2_revenue']]
    quarters = []
    for i, r in enumerate(revenue):
        gross = r * c['gross_margin'][i]
        expense = r * c['opex_ratio'][i]
        operating = gross - expense
        pretax = operating + c['net_nonoperating_billion'][i]
        parent = pretax * (1 - c['tax_rate']) * (1 - c['minority_profit_share'])
        quarters.append({'quarter': a['quarters'][i], 'revenue_billion': r,
                         'gross_profit_billion': gross, 'opex_billion': expense,
                         'operating_profit_billion': operating, 'pretax_profit_billion': pretax,
                         'parent_profit_billion': parent, 'proforma_eps': parent * 1000 / shares})
    total = sum(q['parent_profit_billion'] for q in quarters)
    eps = total * 1000 / shares
    value = eps * c['pe']
    out['case_results'][name] = {
        'quarters': quarters, 'revenue_billion': sum(revenue),
        'parent_profit_billion': total, 'proforma_eps': eps, 'pe': c['pe'],
        'conditional_value_twd': value, 'price_gap_pct': (value / out['price_twd'] - 1) * 100,
        'q3_profit_less_july_reported_billion': quarters[0]['parent_profit_billion'] - 1.306,
        'fy2026_proforma_eps': (3.601714 + sum(q['parent_profit_billion'] for q in quarters[:2])) * 1000 / shares,
        'same_pe25_value_twd': eps * 25}
base = out['case_results']['base']
tax = a['cases']['base']['tax_rate']
out['base_sensitivity'] = {
    'conversion_prices': [],
    'margin_minus_1pp_effect_per_share': base['revenue_billion'] * .01 * (1-tax) * 1000 / shares,
    'margin_minus_1pp_value_effect_at25': base['revenue_billion'] * .01 * (1-tax) * 1000 / shares * 25,
    'tax_up_2pp_value_effect_at25': sum(q['pretax_profit_billion'] for q in base['quarters']) * .02 * 1000 / shares * 25,
    'pe25_to20_value_change': base['proforma_eps'] * -5,
    'unconverted_cb_2pct_effective_interest_aftertax_billion': a['cb_assumed_principal_billion'] * .02 * (1-tax)}
for conversion in [1000, 1500, 2000]:
    denominator = a['current_issued_shares_million'] + a['cb_assumed_principal_billion'] * 1000 / conversion
    eps = base['parent_profit_billion'] * 1000 / denominator
    out['base_sensitivity']['conversion_prices'].append(
        {'assumed_conversion_price': conversion, 'proforma_shares_million': denominator,
         'eps': eps, 'value_pe25': eps * 25})
out['base_arithmetic_gap_ge40'] = base['price_gap_pct'] >= 40
# Arithmetic cannot grant a reviewed 2-3 month investment qualification.
out['qualified_base_40pct'] = False
output_file.write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({name: {'value': round(c['conditional_value_twd'], 2),
                         'gap_pct': round(c['price_gap_pct'], 2)}
                  for name, c in out['case_results'].items()}, ensure_ascii=False))
