from pathlib import Path
import hashlib, json, datetime, re
from html import unescape

p = Path(__file__).resolve().parent
price = json.loads((p/'price.json').read_text())
assert hashlib.sha256((p/price['source']).read_bytes()).hexdigest() == price['source_sha256']
assert price['date'] == '2026-09-18(Fri)' and price['price'] == 1565
official = json.loads((p/price['source']).read_text())
assert official['date'] == '20260918'
official_rows = [r for t in official['tables'] for r in t.get('data',[]) if r[0] == '3491']
assert len(official_rows) == 1 and official_rows[0] == price['official_row']
assert float(official_rows[0][2].replace(',','')) == price['price']
sources = json.loads((p/'sources.json').read_text())
texts = {}
for s in sources:
    b = (p/s['file']).read_bytes()
    assert hashlib.sha256(b).hexdigest() == s['sha256']
    assert datetime.date.fromisoformat(s['published'][:10]).strftime('%Y-%m-%d(%a)') == s['published']
    text = unescape(re.sub('<[^>]+>', ' ', b.decode('utf-8')))
    texts[s['file']] = text
    (p/s['file'].replace('.html','.txt')).write_text(text)
assert re.search(r'35\.6.{0,150}50.{0,150}1780',texts['mirror-20260809.html'])
assert re.search(r'38\.76.{0,100}50.{0,100}1940',texts['mirror-20260809.html'])
assert re.search(r'12個月.{0,80}2,557.{0,80}2027.{0,80}61',texts['ctimes-20260914.html'])
base = price['price']
history = json.loads((p/'historical-prices.json').read_text())
for h in history:
    raw = (p/h['file']).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == h['sha256']
    data = json.loads(raw)
    day = datetime.datetime.strptime(data['date'], '%Y%m%d').strftime('%Y-%m-%d(%a)')
    assert day == h['date']
    rows = [r for t in data['tables'] for r in t.get('data',[]) if r[0] == '3491']
    assert len(rows) == 1 and rows[0] == h['row'] and float(rows[0][2].replace(',','')) == h['price']
scenarios = [
    dict(id='aug-lower',published='2026-08-09(Sun)',broker='未具名本土法人甲',reported_eps_2027=35.6,reported_pe=50,reported_target=1780,horizon_months=None,source='mirror-20260809.html'),
    dict(id='aug-higher',published='2026-08-09(Sun)',broker='未具名本土法人乙',reported_eps_2027=38.76,reported_pe=50,reported_target=1940,horizon_months=None,source='mirror-20260809.html'),
    dict(id='sep-us',published='2026-09-14(Mon)',broker='未具名美系外資',reported_eps_2027=None,reported_pe=61,reported_target=2557,horizon_months=12,source='ctimes-20260914.html')
]
for row in scenarios:
    row['target_gap_pct'] = (row['reported_target']/base-1)*100
    h = history[1 if row['id'] == 'sep-us' else 0]
    row['publication_reference_date'] = h['date']
    row['publication_reference_close'] = h['price']
    row['gap_at_publication_reference_pct'] = (row['reported_target']/h['price']-1)*100
    if row['reported_eps_2027'] is not None:
        row['eps_times_pe'] = row['reported_eps_2027']*row['reported_pe']
    else:
        row['arithmetic_implied_eps'] = row['reported_target']/row['reported_pe']
        row['implied_eps_is_reported'] = False
# Hold each reported annual EPS fixed; use the two published multiples only as
# an analyst sensitivity. Cross-combinations are not any broker's target.
sensitivity = [dict(eps_2027=eps,pe=pe,price=eps*pe,
                    kind='research_cross_sensitivity_not_broker_target')
               for eps in [35.6,38.76] for pe in [50,61]]
out = dict(status='EXTERNAL_ANNUAL_COMPARISON_NO_RANK_ADOPTION',price=price,scenarios=scenarios,
           sensitivity=sensitivity,source_identity='media relays; no original broker reports',
           forward_window='2027 calendar year, distinct from 2026Q3–2027Q2',
           target_gap_is_q4_forecast=False,
           reported_us_revision=dict(previous_target=2513,current_target=2557,target_revision_pct=(2557/2513-1)*100,
                                     profit_revision_approx_pct=1,reported_historical_mean_plus_one_sd_pe=42,
                                     historical_pe_method_not_disclosed=True,margin_revision='down'),
           historical_price_change_pct=(base/history[0]['price']-1)*100)
(p/'comparison.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(out,ensure_ascii=False,indent=2))
