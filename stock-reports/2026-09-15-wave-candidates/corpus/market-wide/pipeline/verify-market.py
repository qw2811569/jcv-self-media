#!/usr/bin/env python3
"""Independent Decimal oracle. Does not import or execute producer functions."""
import argparse
from collections import defaultdict
from decimal import Decimal, InvalidOperation
import gzip
import hashlib
import json
from pathlib import Path
import statistics
import sys

D = Decimal

def load(p):
    with (gzip.open(p, 'rt') if p.suffix == '.gz' else p.open()) as f:
        return json.load(f)

def records(p):
    a = load(p)
    return a['data'] if isinstance(a, dict) else a

def num(v):
    try:
        n = D(str(v).replace(',', ''))
        return n if n.is_finite() else None
    except (InvalidOperation, ValueError):
        return None

def ret(s, e):
    return (e - s) * 100 / s if s is not None and e is not None and s > 0 and e > 0 else None

def subtract(a, b):
    return a - b if a is not None and b is not None else None

def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--derived', type=Path)
    parser.add_argument('--inputs-only', action='store_true')
    parser.add_argument('--receipt', type=Path)
    args = parser.parse_args()
    root = args.root
    raw = root / 'raw'
    derived = args.derived or root / 'derived'
    errors = []
    checks = 0
    def check(ok, message):
        nonlocal checks
        checks += 1
        if not ok:
            errors.append(message)
    def equal(actual, expected, name, tolerance=D('0.00000001')):
        a = num(actual)
        check((a is None and expected is None) or
              (a is not None and expected is not None and abs(a - expected) <= tolerance), name)
    plan = load(raw / 'window-plan.json')
    dates = plan['dates']
    check(len(dates) == 61 and len(set(dates)) == 61 and dates == sorted(dates), 'calendar 61 unique ordered dates')
    coverage = load(root / 'coverage-data.json')
    members = {x['code']: x for x in coverage['rows'] if x['listing_date'] <= plan['as_of']}
    check(len(members) == coverage['asof_universe_count'], 'as-of coverage count')
    isin_members = {}
    for name, market in [('isin-listed-rows.json', 'TWSE'), ('isin-otc-rows.json', 'TPEx')]:
        section = None
        for r in load(raw / name):
            if len(r) == 1:
                section = r[0]
            elif section in {'股票', '創新板'} and len(r) >= 6 and r[5] in {'ESVUFR', 'ESVTFR'}:
                code = r[0].split()[0]
                if r[2].replace('/', '-') <= plan['as_of']:
                    isin_members[code] = market
    check(set(members) == set(isin_members), 'coverage matches official ISIN ordinary shares')
    for code, market in isin_members.items():
        check(members.get(code, {}).get('market') == market, f'{code} market matches official ISIN')
    required = {dates[-1], dates[-6], dates[-21], dates[0]}
    raws, adjs = {}, {}
    used = [raw / 'window-plan.json', root / 'coverage-data.json', raw / 'isin-listed-rows.json', raw / 'isin-otc-rows.json']
    for day in (sorted(required) if args.inputs_only else dates):
        for stem, dest in [('price', raws), ('adj', adjs)]:
            p = raw / f'{stem}-{day}.json.gz'
            if not p.exists():
                check(False, f'missing {p.name}')
                continue
            rows = records(p)
            check(len(rows) == len({x['stock_id'] for x in rows}), f'{p.name} duplicate stock id')
            check(all(x['date'] == day for x in rows), f'{p.name} wrong date')
            dest[day] = {x['stock_id']: x for x in rows}
            used.append(p)
    def value(table, day, code, field='close'):
        return num(table.get(day, {}).get(code, {}).get(field))
    benchmarks = {}
    for market, pf, tf in [('TWSE', 'benchmark-taiex-price.json.gz', 'calendar.json.gz'),
                           ('TPEx', 'benchmark-tpex-price.json.gz', 'benchmark-tpex-return.json.gz')]:
        p = {r['date']: num(r['close']) for r in records(raw / pf)}
        t = {r['date']: num(r['price']) for r in records(raw / tf)}
        benchmarks[market] = {}
        for w in [5, 20, 60]:
            benchmarks[market][str(w)] = {'price': ret(p.get(dates[-w-1]), p.get(dates[-1])),
                                        'total': ret(t.get(dates[-w-1]), t.get(dates[-1]))}
        used.extend([raw / pf, raw / tf])
    # Official anchors are read from actual official documents, not anchor-check.json booleans.
    anchors = []
    for code, market in [('2330', 'TWSE'), ('3324', 'TPEx')]:
        if market == 'TWSE':
            p = raw / 'official-anchor-2330-202606.json.gz'
            doc = load(p)
            r = next(x for x in doc['data'] if x[0] == '115/06/22')
            official = {'close': num(r[6]), 'Trading_Volume': num(r[1]), 'Trading_money': num(r[2])}
        else:
            p = raw / 'official-tpex-daily-20260622.json.gz'
            doc = load(p)
            r = next(x for x in doc['tables'][0]['data'] if x[0] == code)
            official = {'close': num(r[2]), 'Trading_Volume': num(r[8]), 'Trading_money': num(r[9])}
        for f, expected in official.items():
            equal(value(raws, dates[0], code, f), expected, f'official start {code} {f}')
        anchors.append({'code': code, 'date': dates[0], 'official': official, 'source': p.name})
        used.append(p)
        p = raw / ('close-listed.json.gz' if market == 'TWSE' else 'close-otc.json.gz')
        doc = load(p)
        r = next(x for x in doc if x['Code' if market == 'TWSE' else 'SecuritiesCompanyCode'] == code)
        fields = ['ClosingPrice', 'TradeVolume', 'TradeValue'] if market == 'TWSE' else ['Close', 'TradingShares', 'TransactionAmount']
        official = dict(zip(['close', 'Trading_Volume', 'Trading_money'], [num(r[f]) for f in fields]))
        check(r['Date'] == '1150915', f'official end {code} date')
        for f, expected in official.items():
            equal(value(raws, dates[-1], code, f), expected, f'official end {code} {f}')
        anchors.append({'code': code, 'date': dates[-1], 'official': official, 'source': p.name})
        used.append(p)
    expected_stocks = {}
    samples = []
    # These five are reviewer-selected: two official anchors, two splits, one non-AI financial.
    sample_codes = {'2330', '3324', '5904', '4747', '2882'}
    for code, member in members.items():
        windows = {}
        for w in [5, 20, 60]:
            first, last = dates[-w-1], dates[-1]
            a, b = value(raws, first, code), value(raws, last, code)
            aa, ab = value(adjs, first, code), value(adjs, last, code)
            valid = (member['listing_date'] <= first and a is not None and b is not None and a > 0 and b > 0)
            price = ret(a, b) if valid else None
            adjusted = ret(aa, ab) if valid else None
            bm = benchmarks[member['market']][str(w)]
            common = benchmarks['TWSE'][str(w)]
            windows[str(w)] = {
                'start_close': a, 'end_close': b if b is not None and b > 0 else None,
                'price_return_pct': price,
                'own_price_excess_pp': subtract(price, bm['price']),
                'common_taiex_price_excess_pp': subtract(price, common['price']),
                'provider_adjusted_change_pct': adjusted,
                'adjusted_minus_common_total_return_pp': subtract(adjusted, common['total']),
                'adjusted_minus_own_total_return_pp_sensitivity': subtract(adjusted, bm['total']),
                'adjustment_impact_pp': subtract(adjusted, price)}
        expected_stocks[code] = windows
        if code in sample_codes:
            samples.append({'code': code, 'name': member['name'], 'market': member['market'], 'windows': windows,
                            'locked_adjusted_endpoints': {str(w): {'start_date': dates[-w-1], 'end_date': dates[-1],
                                'start': value(adjs, dates[-w-1], code), 'end': value(adjs, dates[-1], code)}
                                for w in [5, 20, 60]}})
    financial_anchor_checks = []
    if not args.inputs_only:
        income = {}
        for quarter, file, period in [('q1', 'income-all-q1.json.gz', '2026-03-31'), ('q2', 'income-all-q2-probe.json.gz', '2026-06-30')]:
            rows = records(raw / file)
            check(all(x['date'] == period for x in rows), quarter + ' quarterly dates')
            check(len(rows) == len({(x['stock_id'], x['type']) for x in rows}), quarter + ' unique quarterly fields')
            table = defaultdict(dict)
            for row in rows:
                if row['type'] == 'EquityAttributableToOwnersOfParent':
                    check(row['origin_name'] in {'淨利（淨損）歸屬於母公司業主', '淨利（損）歸屬於母公司業主'}, quarter + '/' + row['stock_id'] + ' attributable net profit excludes OCI')
                table[row['stock_id']][row['type']] = num(row['value'])
            income[quarter] = table
            used.append(raw / file)
        official_financials = load(root / 'independent-financial-anchors.json')
        used.append(root / 'independent-financial-anchors.json')
        for anchor in official_financials:
            used.append(root / anchor['source'])
            for field, expected in anchor['fields'].items():
                actual = income[anchor['quarter']][anchor['code']].get(field)
                tolerance = D(str(anchor['eps_precision_twd'] if field == 'EPS' else anchor['monetary_precision_twd']))
                equal(actual, D(str(expected)), 'official financial ' + anchor['code'] + '/' + anchor['quarter'] + '/' + field, tolerance)
                financial_anchor_checks.append({'code': anchor['code'], 'quarter': anchor['quarter'], 'field': field,
                    'official_value': expected, 'provider_value': actual, 'tolerance': tolerance, 'source': anchor['source'], 'page': anchor['page']})
        stocks = load(derived / 'stocks.json')
        groups = load(derived / 'industries.json')
        manifest = load(derived / 'manifest.json')
        check(len(stocks) == len(members), 'derived universe count')
        check(len({x['code'] for x in stocks}) == len(stocks), 'derived unique stocks')
        check({x['code'] for x in stocks} == set(members), 'derived exact universe identity')
        check(manifest['script_sha256'] == digest(root / 'pipeline/build-market.py'), 'producer source hash current')
        by_group = defaultdict(list)
        for s in stocks:
            c = s['code']
            check(s['market'] == members[c]['market'], f'{c} market mapping')
            by_group[s['industry_key']].append(s)
            financial_expected = {}
            for q in ['q1', 'q2']:
                inc = income[q].get(c, {})
                amount, op = inc.get('Revenue'), inc.get('OperatingIncome')
                financial_expected[q] = {'revenue_twd': amount, 'gross_profit_twd': inc.get('GrossProfit'),
                    'operating_profit_twd': op,
                    'operating_margin_pct': op * 100 / amount if op is not None and amount is not None and amount > 0 else None,
                    'attributable_profit_twd': inc.get('EquityAttributableToOwnersOfParent'), 'basic_eps': inc.get('EPS')}
                for k, val in financial_expected[q].items():
                    equal(s['quarterly_financials'][q][k], val, c + '/' + q + '/' + k, D('0.00001'))
            for out, metric in [('gross_profit_qoq_delta_twd', 'gross_profit_twd'), ('operating_margin_qoq_delta_pp', 'operating_margin_pct'), ('attributable_profit_qoq_delta_twd', 'attributable_profit_twd')]:
                equal(s[out], subtract(financial_expected['q2'][metric], financial_expected['q1'][metric]), c + '/' + out, D('0.00001'))
            for w, expected in expected_stocks[c].items():
                actual = s['windows'][w]
                check(actual['start'] == dates[-int(w)-1] and actual['end'] == dates[-1], f'{c}/{w} common window')
                check(actual['own_benchmark'] == members[c]['market'], f'{c}/{w} own benchmark')
                raw_ret, adj_ret = expected['price_return_pct'], expected['provider_adjusted_change_pct']
                raw_rel, adj_rel = expected['own_price_excess_pp'], expected['adjusted_minus_own_total_return_pp_sensitivity']
                absolute_flag = raw_ret * adj_ret < 0 if raw_ret is not None and adj_ret is not None else None
                relative_flag = raw_rel * adj_rel < 0 if raw_rel is not None and adj_rel is not None else None
                large_flag = abs(adj_ret - raw_ret) >= 15 if raw_ret is not None and adj_ret is not None else None
                for flag, val in [('absolute_direction_sensitive', absolute_flag), ('relative_direction_sensitive', relative_flag), ('large_adjustment_effect', large_flag)]:
                    check(actual.get(flag) == val, c + '/' + w + '/' + flag)
                for key, val in expected.items():
                    equal(actual.get(key), val, f'{c}/{w}/{key}')
            for label, ds in [('5', dates[-5:]), ('20', dates[-20:]), ('prior20', dates[-40:-20])]:
                vals = [value(raws, d, c, 'Trading_money') for d in ds]
                validvals = [v for v in vals if v is not None and v >= 0]
                expected = sum(validvals) / len(ds) if len(validvals) == len(ds) else None
                equal(s[f'amount_{label}_daily_mean_twd'], expected, f'{c}/{label}/mean_amount', D('0.0001'))
                check(s[f'amount_{label}_observations'] == len(validvals), f'{c}/{label}/amount n')
        expected_queue = set()
        for s in stocks:
            c = s['code']; w5, w20 = expected_stocks[c]['5'], expected_stocks[c]['20']
            expected_signals = set()
            if (w20['provider_adjusted_change_pct'] or 0) > 0 and (w20['adjusted_minus_own_total_return_pp_sensitivity'] or 0) > 0:
                expected_signals.add('20d_rising_outperforming')
            if (w5['provider_adjusted_change_pct'] or 0) > 0 and (w5['adjusted_minus_own_total_return_pp_sensitivity'] or 0) > 0 and w20['adjusted_minus_own_total_return_pp_sensitivity'] is not None and w20['adjusted_minus_own_total_return_pp_sensitivity'] <= 0:
                expected_signals.add('5d_improving_vs_20d')
            revenue = members[c].get('revenue') or {}
            aug = num(revenue.get('營業收入-去年同月增減(%)'))
            ytd = num(revenue.get('累計營業收入-前期比較增減(%)'))
            gap = subtract(aug, ytd)
            equal(s['revenue_aug_yoy_pct'], aug, c + '/aug yoy')
            equal(s['revenue_ytd_yoy_pct'], ytd, c + '/ytd yoy')
            equal(s['revenue_aug_minus_ytd_yoy_pp'], gap, c + '/aug minus ytd')
            if (aug or 0) > 0 and (gap or 0) > 0: expected_signals.add('aug_positive_yoy_above_ytd_yoy')
            iq1, iq2 = income['q1'].get(c, {}), income['q2'].get(c, {})
            gpd = subtract(iq2.get('GrossProfit'), iq1.get('GrossProfit'))
            margins = []
            for inc in [iq1, iq2]:
                r, op = inc.get('Revenue'), inc.get('OperatingIncome')
                margins.append(op * 100 / r if op is not None and r is not None and r > 0 else None)
            md = subtract(margins[1], margins[0])
            if (gpd or 0) > 0 and (md or 0) > 0: expected_signals.add('q2_gross_profit_and_operating_margin_improvement')
            pd = subtract(iq2.get('EquityAttributableToOwnersOfParent'), iq1.get('EquityAttributableToOwnersOfParent'))
            if members[c].get('financial_revenue_not_comparable', False) and (pd or 0) > 0:
                expected_signals.add('financial_q2_attributable_profit_increase_check_oci_separately')
            check(set(s['research_signals']) == expected_signals, c + ' exact research signal set')
            if expected_signals: expected_queue.add(c)
        queue = load(derived / 'research-queue.json')
        check({x['code'] for x in queue} == expected_queue, 'exact full research queue membership')
        used.append(derived / 'research-queue.json')
        check(set(by_group) == {g['industry_key'] for g in groups}, 'all official groups represented')
        for g in groups:
            ms = by_group[g['industry_key']]
            check(g['universe_n'] == len(ms), 'group universe ' + g['industry_key'])
            check(g['signal_n'] == sum(s['code'] in expected_queue for s in ms), 'group research signal count')
            check(g['quarterly_gross_and_margin_valid_n'] == sum(s['gross_profit_qoq_delta_twd'] is not None and s['operating_margin_qoq_delta_pp'] is not None for s in ms), 'group financial coverage')
            check(g['quarterly_gross_and_margin_improving_n'] == sum('q2_gross_profit_and_operating_margin_improvement' in s['research_signals'] for s in ms), 'group financial improvement count')
            for w, metrics in g['windows'].items():
                for metric, out in metrics.items():
                    if metric not in next(iter(expected_stocks.values()))[w]:
                        continue
                    vals = sorted(expected_stocks[s['code']][w][metric] for s in ms
                                  if expected_stocks[s['code']][w][metric] is not None)
                    n = len(vals)
                    check(out['valid_n'] == n, f'group {g["industry_key"]}/{w}/{metric}/n')
                    equal(out['median'], statistics.median(vals) if n else None, 'group median')
                    equal(out['positive_pct'], D(sum(v > 0 for v in vals)) / n * 100 if n else None, 'group breadth')
        used += [derived / 'stocks.json', derived / 'industries.json', derived / 'manifest.json', root / 'pipeline/build-market.py']
    receipt = {'status': 'PASS' if not errors else 'FAIL', 'scope': 'inputs-only' if args.inputs_only else 'full-formula-recomputation',
               'checks': checks, 'failures': errors[:100], 'failure_count': len(errors),
               'official_anchors': anchors, 'official_financial_anchors': financial_anchor_checks, 'reviewer_five_stock_samples': samples,
               'formula': 'Decimal (end - start) * 100 / start; no import from producer',
               'economic_assumptions_verified': False,
               'source_hashes': {str(p.relative_to(root)): digest(p) for p in set(used)},
               'verifier_sha256': digest(Path(__file__))}
    target = args.receipt or root / ('independent-input-receipt.json' if args.inputs_only else 'independent-formula-receipt.json')
    target.write_text(json.dumps(receipt, ensure_ascii=False, indent=2, default=lambda x: float(x) if isinstance(x, D) else str(x)) + '\n')
    print(json.dumps({'status': receipt['status'], 'checks': checks, 'failure_count': len(errors), 'failures': errors[:15]}, ensure_ascii=False))
    return 1 if errors else 0

if __name__ == '__main__':
    sys.exit(main())
