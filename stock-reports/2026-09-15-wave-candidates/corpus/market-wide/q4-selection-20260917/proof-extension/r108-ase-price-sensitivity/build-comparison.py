from pathlib import Path
import json, hashlib, datetime

root = Path.cwd()
base = root / 'docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension'
out = base / 'r108-ase-price-sensitivity'
out.mkdir(exist_ok=True)
model_path = root / 'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R82/research/ase/ase-model-output.json'
price_path = base / 'r89-observer/raw/twse-20260918.json'
model = json.loads(model_path.read_text())
raw = json.loads(price_path.read_text())
assert raw['date'] == '20260918' and raw['stat'] == 'OK'
matches = [(t['fields'], r) for t in raw['tables'] for r in t.get('data', []) if r and r[0] == '3711']
assert len(matches) == 1
fields, row = matches[0]
price = float(row[fields.index('\u6536\u76e4\u50f9')].replace(',', ''))
assert price == 638 and model['forecast_window'] == '2026Q3\u20132027Q2'
grid = []
for key in ['guide-low', 'guide-mid', 'guide-high']:
    eps = model['scenarios'][key]['four_quarter_eps_diluted_q2_share_basis']
    for multiple in [20, 25, 30]:
        value = eps * multiple
        grid.append(dict(scenario=key, eps=eps, assumed_pe=multiple, price=value,
                         gap_pct=(value / price - 1) * 100))
result = dict(code='3711', price_date=datetime.date(2026,9,18).strftime('%Y-%m-%d(%a)'),
              price=price, forecast_window=model['forecast_window'],
              kind='research_sensitivity_no_selected_fair_multiple', selected_pe=None,
              rank_effect='none', grid=grid,
              sources=[dict(path=str(p.relative_to(root)), sha256=hashlib.sha256(p.read_bytes()).hexdigest()) for p in [model_path, price_path]])
external_path = out / 'external-estimate.json'
external = json.loads(external_path.read_text())
assert hashlib.sha256((out / external['file']).read_bytes()).hexdigest() == external['sha256']
assert external['earnings_period'] == '2027 calendar year'
assert external['reported_pe'] == 25 and external['eps_2027'] == 26.91
result['external_annual_comparison'] = dict(
    published=external['published'], source_url=external['url'],
    source_identity=external['source_identity'], earnings_period=external['earnings_period'],
    reported_eps=external['eps_2027'], reported_pe=external['reported_pe'],
    reported_target=external['reported_target'],
    exact_eps_times_pe=external['eps_2027'] * external['reported_pe'],
    target_gap_pct=(external['reported_target'] / price - 1) * 100,
    target_horizon=external['target_horizon'], same_window=False)
result['multiple_provenance'] = {
    '25': 'Media-reported FY2027 multiple; application to our NTM model is a research cross-sensitivity, not the broker model',
    '20_and_30': 'Research sensitivities; not sourced fair-value endpoints'}
result['sources'].append(dict(path=str(external_path.relative_to(root)), sha256=hashlib.sha256(external_path.read_bytes()).hexdigest()))
(out / 'comparison.json').write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n')
print(json.dumps(result, ensure_ascii=False, indent=2))
