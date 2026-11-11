"""Keep external targets current without promoting them to same-window forecasts."""
from pathlib import Path
from datetime import date
import hashlib
import json

HERE = Path(__file__).resolve().parent
data = json.loads((HERE / 'comparison.json').read_text())
cutoff = date.fromisoformat(data['information_cutoff'][:10])
close = data['official_market']['close']
records = [dict(data['external_report'], target_price=data['external_report']['target_price_reported'])]
records.extend(data['latest_external_reports'])
records.extend(data.get('additional_external_reports', []))
latest = {}
for record in records:
    published = date.fromisoformat(record['reported_date'][:10])
    assert published <= cutoff
    broker = record['attributed_broker']
    if broker not in latest or published > date.fromisoformat(latest[broker]['reported_date'][:10]):
        latest[broker] = record
assert latest['永豐投顧']['target_price'] == 350, 'Obsolete 300 target selected'
summary = []
for broker, record in latest.items():
    gap = (record['target_price'] / close - 1) * 100
    summary.append(dict(broker=broker, published=record['reported_date'], target=record['target_price'],
                        gap_percent=gap, external_price_gap_pass=gap >= 40,
                        same_window_q4_model_qualified=False,
                        reason='External target only; full EPS/multiple/target-date bridge not established',
                        source=record['source']))
assert sum(x['external_price_gap_pass'] for x in summary) == 2
assert not any(x['same_window_q4_model_qualified'] for x in summary)
result = dict(status='EXTERNAL_TARGET_CANDIDATE_NOT_CORE_VALUATION',
              comparison_sha256=hashlib.sha256((HERE / 'comparison.json').read_bytes()).hexdigest(),
              price_date=data['official_market']['date'], close=close, latest_per_broker=summary)
(HERE / 'external-reference-summary.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(summary, ensure_ascii=False))
