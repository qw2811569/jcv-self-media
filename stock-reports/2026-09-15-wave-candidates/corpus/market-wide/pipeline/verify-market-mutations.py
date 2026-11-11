#!/usr/bin/env python3
"""Run the real producer against isolated, deliberately corrupted real inputs."""
import copy
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'raw'
BUILDER = ROOT / 'pipeline/build-market.py'
VERIFIER = ROOT / 'pipeline/verify-market.py'

def read(p):
    with (gzip.open(p, 'rt') if p.suffix == '.gz' else p.open()) as f:
        return json.load(f)

def put(p, v):
    if p.is_symlink(): p.unlink()
    with (gzip.open(p, 'wt') if p.suffix == '.gz' else p.open('w')) as f:
        json.dump(v, f, ensure_ascii=False)

def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()

def main():
    base = {x['code']: x for x in read(ROOT / 'derived/stocks.json')}
    dates = read(RAW / 'window-plan.json')['dates']
    start, end = dates[-21], dates[-1]
    frozen_builder_sha = sha(BUILDER)
    outputs = []
    cases = ['missing_raw_start', 'missing_adj_start', 'zero_raw_with_adj_price',
             'duplicate_stock', 'wrong_snapshot_date', 'wrong_market_mapping',
             'wrong_revenue_month', 'relative_resilience_is_not_rising']
    with tempfile.TemporaryDirectory(prefix='market-review-', dir='/private/tmp') as td:
        temp = Path(td)
        for case in cases:
            root = temp / case
            raw = root / 'raw'
            raw.mkdir(parents=True)
            for p in RAW.iterdir():
                if p.is_file(): (raw / p.name).symlink_to(p.resolve())
            (root / 'coverage-data.json').symlink_to((ROOT / 'coverage-data.json').resolve())
            (root / 'pipeline').mkdir()
            (root / 'pipeline/build-market.py').symlink_to(BUILDER.resolve())
            if case in ['missing_raw_start', 'missing_adj_start', 'zero_raw_with_adj_price', 'duplicate_stock', 'wrong_snapshot_date']:
                p = raw / f'{"adj" if case == "missing_adj_start" else "price"}-{start}.json.gz'
                doc = read(p)
                if case.startswith('missing_'):
                    doc['data'] = [x for x in doc['data'] if x['stock_id'] != '2330']
                else:
                    row = next(x for x in doc['data'] if x['stock_id'] == '2330')
                    if case == 'zero_raw_with_adj_price': row['close'] = 0
                    if case == 'duplicate_stock': doc['data'].append(copy.deepcopy(row))
                    if case == 'wrong_snapshot_date': row['date'] = end
                put(p, doc)
            elif case in ['wrong_market_mapping', 'wrong_revenue_month']:
                p = root / 'coverage-data.json'
                doc = read(p)
                row = next(x for x in doc['rows'] if x['code'] == ('3324' if case == 'wrong_market_mapping' else '2330'))
                if case == 'wrong_market_mapping': row['market'] = 'TWSE'
                else: row['revenue']['資料年月'] = '11507'
                put(p, doc)
            else:
                for kind in ['price', 'adj']:
                    for day, close in [(start, 100), (end, 95)]:
                        p = raw / f'{kind}-{day}.json.gz'
                        doc = read(p)
                        next(x for x in doc['data'] if x['stock_id'] == '2330')['close'] = close
                        put(p, doc)
                for file, field in [('benchmark-taiex-price.json.gz', 'close'), ('calendar.json.gz', 'price')]:
                    p = raw / file
                    doc = read(p)
                    for row in doc['data']:
                        if row['date'] == start: row[field] = 100
                        if row['date'] == end: row[field] = 85
                    put(p, doc)
            result = subprocess.run([sys.executable, str(BUILDER), '--root', str(root)], capture_output=True, text=True, timeout=60)
            record = {'case': case, 'producer_exit': result.returncode}
            if case in ['duplicate_stock', 'wrong_snapshot_date', 'wrong_revenue_month']:
                expected_text = {'duplicate_stock': 'duplicate:', 'wrong_snapshot_date': 'wrong date:', 'wrong_revenue_month': 'wrong revenue month:'}[case]
                record['passed'] = result.returncode != 0 and expected_text in result.stderr
                record['observed'] = next((x for x in result.stderr.splitlines() if x.startswith('AssertionError:')), '')
            elif result.returncode != 0:
                record['passed'] = False
                record['observed'] = result.stderr[-500:]
            else:
                stocks = {x['code']: x for x in read(root / 'derived/stocks.json')}
                if case == 'wrong_market_mapping':
                    v = subprocess.run([sys.executable, str(VERIFIER), '--root', str(root)], capture_output=True, text=True, timeout=60)
                    receipt = read(root / 'independent-formula-receipt.json')
                    record['verifier_exit'] = v.returncode
                    record['observed'] = receipt['failures'][:5]
                    record['passed'] = v.returncode == 1 and '3324 market matches official ISIN' in receipt['failures']
                elif case == 'relative_resilience_is_not_rising':
                    s = stocks['2330']; w = s['windows']['20']
                    record['observed'] = {'absolute': w['provider_adjusted_change_pct'], 'relative': w['adjusted_minus_own_total_return_pp_sensitivity'], 'signals': s['research_signals']}
                    record['passed'] = abs(w['provider_adjusted_change_pct'] + 5) < 1e-9 and abs(w['adjusted_minus_own_total_return_pp_sensitivity'] - 10) < 1e-9 and '20d_rising_outperforming' not in s['research_signals']
                else:
                    reason = {'missing_raw_start': 'no_actual_start_close', 'missing_adj_start': 'no_adjusted_start_close', 'zero_raw_with_adj_price': 'no_actual_start_close'}[case]
                    s = stocks['2330']; w = s['windows']['20']
                    unchanged = all(s['windows'][k]['provider_adjusted_change_pct'] == base['2330']['windows'][k]['provider_adjusted_change_pct'] for k in ['5', '60'])
                    before_n = sum(x['windows']['20']['provider_adjusted_change_pct'] is not None for x in base.values())
                    after_n = sum(x['windows']['20']['provider_adjusted_change_pct'] is not None for x in stocks.values())
                    record['observed'] = {'primary': w['provider_adjusted_change_pct'], 'reasons': w['missing_reasons'], 'unchanged_other_windows': unchanged, 'valid_n_change': after_n - before_n}
                    record['passed'] = w['provider_adjusted_change_pct'] is None and reason in w['missing_reasons'] and unchanged and after_n == before_n - 1 and len(stocks) == len(base)
            outputs.append(record)
            print(json.dumps({'case': case, 'passed': record['passed']}, ensure_ascii=False), flush=True)
    unchanged = frozen_builder_sha == sha(BUILDER)
    receipt = {'status': 'PASS' if unchanged and all(x['passed'] for x in outputs) else 'FAIL',
               'source_unchanged_during_run': unchanged, 'producer_sha256': frozen_builder_sha,
               'verifier_sha256': sha(VERIFIER), 'mutation_runner_sha256': sha(Path(__file__)),
               'cases': outputs, 'scope': 'isolated copies/symlinks of real inputs, real producer runs, originals never edited'}
    (ROOT / 'independent-mutation-receipt.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n')
    return 0 if receipt['status'] == 'PASS' else 1

if __name__ == '__main__': sys.exit(main())
