"""Bounded descriptive cohort; deliberately not a strategy/probability backtest."""
import datetime as dt
import gzip
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
M = HERE.parent.parent
manifest = []


def read(path):
    b = path.read_bytes()
    manifest.append({'path': str(path.relative_to(M)), 'sha256_file': hashlib.sha256(b).hexdigest()})
    return json.loads(gzip.decompress(b) if path.suffix == '.gz' else b)


def label(day):
    return dt.date.fromisoformat(day).strftime('%Y-%m-%d(%a)')


bench = read(M / 'raw/benchmark-taiex-price.json.gz')['data']
days = sorted({r['date'] for r in bench if r['date'] <= '2026-09-15'})
assert len(days) == 61, (len(days), 'Must be one exact 60-trading-interval window')
universe = [r for r in read(M / 'raw/universe.json') if r['in_asof_universe']]
assert len(universe) == 1975
ids = {r['code'] for r in universe}
delist = read(M / 'raw/delistings.json.gz')['data']
ids |= {r['stock_id'] for r in delist}
adj, raw = {}, {}
for day in days:
    for prefix, dest in [('adj', adj), ('price', raw)]:
        rows = read(M / f'raw/{prefix}-{day}.json.gz')['data']
        assert all(r['date'] == day for r in rows)
        rows = [r for r in rows if r['stock_id'] in ids]
        assert len(rows) == len({r['stock_id'] for r in rows})
        dest[day] = {r['stock_id']: r for r in rows}


def valid(code, day):
    a, p = adj[day].get(code, {}), raw[day].get(code, {})
    return a.get('close', 0) > 0 and p.get('close', 0) > 0 and p.get('Trading_Volume', 0) > 0


def summarize(code, name):
    start_ok = valid(code, days[0])
    result = {'code': code, 'name': name, 'start_valid': start_ok,
              'endpoint_valid': valid(code, days[-1]),
              'missing_or_nontraded_dates': [label(d) for d in days if not valid(code, d)]}
    if not start_ok:
        result.update(endpoint_return_pct=None, peak_close_return_pct=None, endpoint_ge40=None, observed_close_hit40=None)
        return result
    a0 = adj[days[0]][code]['close']
    observed = [(day, adj[day][code]['close'] / a0 - 1) for day in days[1:] if valid(code, day)]
    highs = []
    for day in days[1:]:
        if not valid(code, day):
            continue
        a, p = adj[day][code], raw[day][code]
        if a.get('max', 0) > 0 and p.get('max', 0) > 0:
            factor = a['close'] / p['close']
            assert abs(a['max'] / p['max'] / factor - 1) < 1e-5, (code, day, 'high adjustment inconsistent')
            highs.append((day, a['max'] / a0 - 1))
    peak = max(observed, key=lambda r: r[1]) if observed else (None, None)
    end = adj[days[-1]][code]['close'] / a0 - 1 if result['endpoint_valid'] else None
    result.update(endpoint_return_pct=None if end is None else end * 100,
                  peak_close_return_pct=None if peak[1] is None else peak[1] * 100,
                  peak_close_date=None if peak[0] is None else label(peak[0]),
                  endpoint_ge40=None if end is None else end >= .4,
                  observed_close_hit40=None if peak[1] is None else peak[1] >= .4,
                  raw_endpoint_return_pct=(raw[days[-1]][code]['close'] / raw[days[0]][code]['close'] - 1) * 100 if end is not None else None)
    result['observed_intraday_high_hit40'] = any(v >= .4 for _, v in highs) if highs else None
    result['peak_intraday_high_return_pct'] = max(v for _, v in highs) * 100 if highs else None
    result['high_observation_count'] = len(highs)
    # Provider-adjusted daily high touch does not prove an executable sale.
    return result


rows, exclusions = [], []
for u in universe:
    if u['listing_date'] > days[0]:
        exclusions.append({'code': u['code'], 'listing_date': u['listing_date'], 'reason': 'current-market listing after cohort start; historical transfer not certified'})
        continue
    r = summarize(u['code'], u['name'])
    r.update(market=u['market'], industry=u['industry_name'])
    rows.append(r)

eligible = [r for r in rows if r['start_valid']]
endpoint = [r for r in eligible if r['endpoint_valid']]
complete = [r for r in eligible if not r['missing_or_nontraded_dates']]
endpoint_hit = sum(r['endpoint_ge40'] is True for r in endpoint)
observed_hit = sum(r['observed_close_hit40'] is True for r in eligible)
unknown_no_hit = sum(bool(r['missing_or_nontraded_dates']) and r['observed_close_hit40'] is not True for r in eligible)
result = {
    'research_date': '2026-09-17(Thu)', 'start': label(days[0]), 'end': label(days[-1]),
    'trading_intervals': len(days)-1, 'nonoverlapping_cohorts_available': 1,
    'metric': 'FinMind provider-back-adjusted close return and high touch; not independently reconstructed total return or executable profit',
    'universe_status': 'latest official ordinary shares, filtered to current-market listing at start; survivorship not eliminated',
    'latest_universe_count': len(universe), 'listing_boundary_excluded': len(exclusions),
    'start_market_eligible_count': len(rows), 'start_traded_valid_count': len(eligible),
    'endpoint_valid_count': len(endpoint), 'endpoint_ge40_count': endpoint_hit,
    'endpoint_ge40_complete_endpoint_frequency_pct': 100*endpoint_hit/len(endpoint),
    'endpoint_unknown_count': len(eligible)-len(endpoint),
    'endpoint_ge40_identification_bounds_latest_start_sample_pct': [100*endpoint_hit/len(eligible),100*(endpoint_hit+len(eligible)-len(endpoint))/len(eligible)],
    'full_path_valid_count': len(complete),
    'full_path_close_hit40_count': sum(r['observed_close_hit40'] is True for r in complete),
    'full_path_close_hit40_frequency_pct': 100*sum(r['observed_close_hit40'] is True for r in complete)/len(complete),
    'observed_close_hit40_count_all_start_valid': observed_hit,
    'unknown_no_observed_hit_count': unknown_no_hit,
    'close_hit40_identification_bounds_latest_start_sample_pct': [100*observed_hit/len(eligible),100*(observed_hit+unknown_no_hit)/len(eligible)],
    'same_endpoint_sample_close_hit40_count': sum(r['observed_close_hit40'] is True for r in endpoint),
    'complete_path_hit40_but_endpoint_below40_count': sum(r['observed_close_hit40'] is True and r['endpoint_ge40'] is False for r in complete),
    'full_path_high_observation_count': sum(r.get('high_observation_count') == 60 for r in complete),
    'full_path_intraday_high_hit40_count': sum(r.get('observed_intraday_high_hit40') is True for r in complete),
    'full_path_intraday_high_hit40_frequency_pct': 100*sum(r.get('observed_intraday_high_hit40') is True for r in complete)/len(complete),
    'full_path_endpoint_ge40_count': sum(r['endpoint_ge40'] is True for r in complete),
    'market_price_index_return_pct': (bench[-1]['close']/bench[0]['close']-1)*100,
    'same_sample_raw_endpoint_ge40_count': sum(r['raw_endpoint_return_pct'] >= 40 for r in endpoint),
    'endpoint_adj_raw_threshold_disagreements': [r for r in endpoint if r['endpoint_ge40'] != (r['raw_endpoint_return_pct'] >= 40)],
    'delisting_event_diagnostics': [dict(event=r, in_latest_universe=r['stock_id'] in {u['code'] for u in universe}, observations=summarize(r['stock_id'], r['stock_name'])) for r in delist],
    'excluded_listing_boundaries': exclusions, 'rows': rows,
    'future_probability_estimate': None,
    'limitations': ['one realized market regime only; stocks correlated', 'latest universe omits historical deletions', 'delisting transaction proceeds and old-to-new security bridges not reconstructed', 'no historical candidate-selection inputs frozen at start', 'no sector/model success probability', 'zero-volume/provider carryforward bars not treated as executed trades'],
    'input_manifest': manifest,
}
out = HERE / 'method-base-rate.json'
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:v for k,v in result.items() if k not in ['rows','input_manifest','endpoint_adj_raw_threshold_disagreements','excluded_listing_boundaries']},ensure_ascii=False,indent=2))
