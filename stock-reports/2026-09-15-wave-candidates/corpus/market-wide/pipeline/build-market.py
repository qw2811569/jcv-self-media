#!/usr/bin/env python3
"""Reproducible descriptive cross-section; no forecasts or trading score."""
import argparse
import csv
import gzip
import hashlib
import json
import math
from collections import defaultdict
from datetime import date
from pathlib import Path
from statistics import median


def read(path):
    with (gzip.open(path, 'rt') if path.suffix == '.gz' else path.open()) as f:
        return json.load(f)


def data(path):
    value = read(path)
    return value['data'] if isinstance(value, dict) else value


def number(value):
    try:
        value = float(str(value).replace(',', ''))
        return value if math.isfinite(value) else None
    except (TypeError, ValueError):
        return None


def change(start, end):
    return (end / start - 1) * 100 if start and end and start > 0 and end > 0 else None


def delta(a, b):
    return a - b if a is not None and b is not None else None


def stats(values):
    values = sorted(v for v in values if v is not None)
    n = len(values)
    return {'valid_n': n, 'median': median(values) if n else None,
            'q1': values[int((n - 1) * .25)] if n else None,
            'q3': values[int((n - 1) * .75)] if n else None,
            'positive_n': sum(v > 0 for v in values),
            'positive_pct': sum(v > 0 for v in values) / n * 100 if n else None}


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + '\n')


def write_csv(path, rows):
    if not rows:
        return
    with path.open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        for row in rows:
            writer.writerow({k: json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v
                             for k, v in row.items()})


def main(root, output):
    raw = root / 'raw'
    plan = read(raw / 'window-plan.json')
    days = plan['dates']
    assert len(days) == 61 and days == sorted(set(days)) and days[-1] == plan['as_of']
    coverage = read(root / 'coverage-data.json')
    universe = [r for r in coverage['rows'] if r['listing_date'] <= days[-1]]
    assert len({r['code'] for r in universe}) == len(universe)
    income = {}
    for quarter, file, period in [('q1', 'income-all-q1.json.gz', '2026-03-31'),
                                   ('q2', 'income-all-q2-probe.json.gz', '2026-06-30')]:
        records = data(raw / file)
        assert all(r['date'] == period for r in records)
        assert len({(r['stock_id'], r['type']) for r in records}) == len(records)
        income[quarter] = defaultdict(dict)
        for record in records:
            income[quarter][record['stock_id']][record['type']] = number(record['value'])
    prices, adjusted = {}, {}
    def snapshot(filename, day):
        rows = data(raw / filename)
        assert all(r['date'] == day for r in rows), f'wrong date: {filename}'
        assert len({r['stock_id'] for r in rows}) == len(rows), f'duplicate: {filename}'
        return {r['stock_id']: r for r in rows}
    for day in days:
        prices[day] = snapshot(f'price-{day}.json.gz', day)
        adjusted[day] = snapshot(f'adj-{day}.json.gz', day)
    benchmarks = {}
    for market, pf, tf in [('TWSE', 'benchmark-taiex-price.json.gz', 'calendar.json.gz'),
                            ('TPEx', 'benchmark-tpex-price.json.gz', 'benchmark-tpex-return.json.gz')]:
        p = {r['date']: number(r['close']) for r in data(raw / pf)}
        t = {r['date']: number(r['price']) for r in data(raw / tf)}
        benchmarks[market] = {str(w): {
            'start': days[-w - 1], 'end': days[-1],
            'price_return_pct': change(p[days[-w - 1]], p[days[-1]]),
            'total_return_pct': change(t[days[-w - 1]], t[days[-1]])}
            for w in [5, 20, 60]}

    stocks = []
    for u in universe:
        code = u['code']
        row = {k: u.get(k) for k in ['code', 'name', 'market', 'industry_code', 'industry_name',
                                      'listing_date', 'is_foreign', 'is_innovation_board']}
        # Keep markets separate until official classifications are reconciled.
        row['industry_key'] = row['market'] + ':' + str(row['industry_code']) + ':' + str(row['industry_name'])
        end = prices[days[-1]].get(code, {})
        row['close'] = number(end.get('close'))
        if not row['close'] or row['close'] <= 0:
            row['close'] = None
        row['official_close'] = u.get('official_close')
        row['flags'] = list(u.get('missing_reasons', []))
        row['windows'] = {}
        for w in [5, 20, 60]:
            start_day = days[-w - 1]
            s = prices[start_day].get(code, {})
            a, b = number(s.get('close')), row['close']
            reasons = []
            if u['listing_date'] > start_day:
                reasons.append('listed_after_window_start')
            if a is None or a <= 0:
                reasons.append('no_actual_start_close')
            if b is None or b <= 0:
                reasons.append('no_actual_end_close')
            ret = change(a, b) if not reasons else None
            adj_a = number(adjusted[start_day].get(code, {}).get('close'))
            adj_b = number(adjusted[days[-1]].get(code, {}).get('close'))
            adj_ret = change(adj_a, adj_b) if not reasons else None
            if not adj_a or adj_a <= 0:
                reasons.append('no_adjusted_start_close')
            if not adj_b or adj_b <= 0:
                reasons.append('no_adjusted_end_close')
            bm = benchmarks[row['market']][str(w)]
            common = benchmarks['TWSE'][str(w)]
            valid_sessions = sum((number(prices[d].get(code, {}).get('close')) or 0) > 0
                                 for d in days[-w - 1:])
            row['windows'][str(w)] = {
                'start': start_day, 'end': days[-1], 'start_close': a, 'end_close': b,
                'actual_close_sessions': valid_sessions, 'expected_sessions': w + 1,
                'price_return_pct': ret, 'own_benchmark': row['market'],
                'own_price_excess_pp': delta(ret, bm['price_return_pct']),
                'common_taiex_price_excess_pp': delta(ret, common['price_return_pct']),
                'adjusted_minus_common_total_return_pp': delta(adj_ret, common['total_return_pct']),
                'provider_adjusted_change_pct': adj_ret,
                'adjusted_minus_own_total_return_pp_sensitivity': delta(adj_ret, bm['total_return_pct']),
                'adjustment_impact_pp': delta(adj_ret, ret), 'missing_reasons': reasons}
        for label, selected in [('5', days[-5:]), ('20', days[-20:]), ('prior20', days[-40:-20])]:
            amounts = [number(prices[d].get(code, {}).get('Trading_money')) for d in selected]
            n = sum(v is not None and v >= 0 for v in amounts)
            # Zero transactions are real observations. Missing is not zero.
            row[f'amount_{label}_observations'] = n
            row[f'amount_{label}_daily_mean_twd'] = sum(amounts) / len(amounts) if n == len(selected) else None
        cur, prev = row['amount_20_daily_mean_twd'], row['amount_prior20_daily_mean_twd']
        row['amount_20_vs_prior20_ratio'] = cur / prev if cur is not None and prev and prev > 0 else None
        rev = u.get('revenue') or {}
        assert not rev or str(rev['資料年月']) == '11508', f'wrong revenue month: {code}'
        row['revenue_period'] = u.get('revenue_period')
        row['revenue_snapshot_output_date_roc'] = rev.get('出表日期')
        row['revenue_aug_yoy_pct'] = number(rev.get('營業收入-去年同月增減(%)'))
        row['revenue_aug_mom_pct'] = number(rev.get('營業收入-上月比較增減(%)'))
        row['revenue_ytd_yoy_pct'] = number(rev.get('累計營業收入-前期比較增減(%)'))
        row['revenue_aug_minus_ytd_yoy_pp'] = delta(row['revenue_aug_yoy_pct'], row['revenue_ytd_yoy_pct'])
        row['financial_revenue_not_comparable'] = u.get('financial_revenue_not_comparable', False)
        row['revenue_note'] = rev.get('備註')
        row['quarterly_financials'] = {}
        for quarter in ['q1', 'q2']:
            inc = income[quarter].get(code, {})
            revenue = inc.get('Revenue')
            op = inc.get('OperatingIncome')
            row['quarterly_financials'][quarter] = {
                'revenue_twd': revenue, 'gross_profit_twd': inc.get('GrossProfit'),
                'operating_profit_twd': op,
                'operating_margin_pct': op / revenue * 100 if op is not None and revenue and revenue > 0 else None,
                # Despite its field name this provider field is attributable PROFIT in this dataset.
                'attributable_profit_twd': inc.get('EquityAttributableToOwnersOfParent'),
                'basic_eps': inc.get('EPS')}
        q1, q2 = row['quarterly_financials']['q1'], row['quarterly_financials']['q2']
        row['gross_profit_qoq_delta_twd'] = delta(q2['gross_profit_twd'], q1['gross_profit_twd'])
        row['operating_margin_qoq_delta_pp'] = delta(q2['operating_margin_pct'], q1['operating_margin_pct'])
        row['attributable_profit_qoq_delta_twd'] = delta(q2['attributable_profit_twd'], q1['attributable_profit_twd'])
        w5, w20 = row['windows']['5'], row['windows']['20']
        for window in row['windows'].values():
            raw_excess = window['own_price_excess_pp']
            adj_excess = window['adjusted_minus_own_total_return_pp_sensitivity']
            window['relative_direction_sensitive'] = (raw_excess * adj_excess < 0) if raw_excess is not None and adj_excess is not None else None
            raw_ret = window['price_return_pct']
            adj_ret = window['provider_adjusted_change_pct']
            window['absolute_direction_sensitive'] = (raw_ret * adj_ret < 0) if raw_ret is not None and adj_ret is not None else None
            window['large_adjustment_effect'] = abs(adj_ret - raw_ret) >= 15 if raw_ret is not None and adj_ret is not None else None
        for w, window in row['windows'].items():
            for flag in ['relative_direction_sensitive', 'absolute_direction_sensitive', 'large_adjustment_effect']:
                if window[flag]:
                    row['flags'].append(f'{w}d_{flag}')
        signals = []
        if (w20['provider_adjusted_change_pct'] or 0) > 0 and (w20['adjusted_minus_own_total_return_pp_sensitivity'] or 0) > 0:
            signals.append('20d_rising_outperforming')
        if ((w5['provider_adjusted_change_pct'] or 0) > 0 and (w5['adjusted_minus_own_total_return_pp_sensitivity'] or 0) > 0
                and w20['adjusted_minus_own_total_return_pp_sensitivity'] is not None and w20['adjusted_minus_own_total_return_pp_sensitivity'] <= 0):
            signals.append('5d_improving_vs_20d')
        if (row['revenue_aug_yoy_pct'] or 0) > 0 and (row['revenue_aug_minus_ytd_yoy_pp'] or 0) > 0:
            signals.append('aug_positive_yoy_above_ytd_yoy')
        if (row['gross_profit_qoq_delta_twd'] or 0) > 0 and (row['operating_margin_qoq_delta_pp'] or 0) > 0:
            signals.append('q2_gross_profit_and_operating_margin_improvement')
        if row['financial_revenue_not_comparable'] and (row['attributable_profit_qoq_delta_twd'] or 0) > 0:
            signals.append('financial_q2_attributable_profit_increase_check_oci_separately')
        row['research_signals'] = signals
        row['research_status'] = '未評估業務及估值'
        stocks.append(row)

    groups = defaultdict(list)
    for row in stocks:
        groups[row['industry_key']].append(row)
    industries = []
    for key, members in sorted(groups.items()):
        group = {k: members[0][k] for k in ['industry_key', 'market', 'industry_code', 'industry_name']}
        group['universe_n'] = len(members)
        group['signal_n'] = sum(bool(r['research_signals']) for r in members)
        group['windows'] = {}
        for w in ['5', '20', '60']:
            group['windows'][w] = {f: stats([r['windows'][w][f] for r in members]) for f in [
                'price_return_pct', 'own_price_excess_pp', 'common_taiex_price_excess_pp',
                'provider_adjusted_change_pct', 'adjusted_minus_own_total_return_pp_sensitivity', 'adjusted_minus_common_total_return_pp']}
        amounts = sorted([r['amount_20_daily_mean_twd'] for r in members if r['amount_20_daily_mean_twd'] is not None], reverse=True)
        total = sum(amounts)
        group['amount_20_valid_n'] = len(amounts)
        group['amount_20_daily_mean_total_twd'] = total
        group['amount_top3_share_pct'] = sum(amounts[:3]) / total * 100 if total else None
        group['revenue_aug_yoy'] = stats([r['revenue_aug_yoy_pct'] for r in members])
        group['quarterly_gross_and_margin_valid_n'] = sum(r['gross_profit_qoq_delta_twd'] is not None and r['operating_margin_qoq_delta_pp'] is not None for r in members)
        group['quarterly_gross_and_margin_improving_n'] = sum('q2_gross_profit_and_operating_margin_improvement' in r['research_signals'] for r in members)
        group['price_leads'] = [r['code'] for r in sorted(
            [r for r in members if r['windows']['20']['adjusted_minus_own_total_return_pp_sensitivity'] is not None],
            key=lambda r: r['windows']['20']['adjusted_minus_own_total_return_pp_sensitivity'], reverse=True)[:3]]
        group['revenue_leads'] = [r['code'] for r in sorted(
            [r for r in members if r['revenue_aug_minus_ytd_yoy_pp'] is not None],
            key=lambda r: r['revenue_aug_minus_ytd_yoy_pp'], reverse=True)[:3]]
        group['business_review_status'] = '線索已列出，未全類逐公司深查'
        industries.append(group)
    assert sum(g['universe_n'] for g in industries) == len(stocks)
    output.mkdir(parents=True, exist_ok=True)
    manifest = {'as_of': days[-1], 'as_of_label': date.fromisoformat(days[-1]).strftime('%Y-%m-%d(%a)'),
                'research_date': coverage['universe_observed_on'], 'universe_n': len(stocks),
                'classification': 'official market and industry code/name, markets kept separate',
                'industry_groups_n': len(industries), 'benchmarks': benchmarks,
                'formula': '(end/start-1)*100; excess in percentage points',
                'primary_measure': 'FinMind adjusted-price change, descriptive; not exact dividend-reinvestment total return',
                'sensitivity': 'provider-adjusted price change vs total-return indices, not exact matched total return',
                'raw_sha256': {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                               for p in sorted(raw.iterdir()) if p.is_file()},
                'script_sha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest()}
    dump(output / 'manifest.json', manifest)
    dump(output / 'stocks.json', stocks)
    dump(output / 'industries.json', industries)
    dump(output / 'research-queue.json', [r for r in stocks if r['research_signals']])
    write_csv(output / 'stocks.csv', [{**{k: v for k, v in r.items() if k != 'windows'},
        **{f'{w}d_{k}': v for w, window in r['windows'].items() for k, v in window.items()}}
        for r in stocks])
    write_csv(output / 'industries.csv', industries)
    lines = ['# 全市場橫斷面：所有官方分類', '',
        f'價格截至 {manifest["as_of_label"]}；普通股 {len(stocks)} 檔，市場分類共 {len(industries)} 組。',
        '下表為供應商還原價格變動，不宣稱精確股利再投資總報酬；對報酬指數差值作參考，另列原始價格敏感度。線索不是未來上漲預測。', '',
        '|市場／分類|母體／20日有效|20日中位數|20日上漲比例|高於自身市場報酬指數參考比例|價格線索|營收差值線索|',
        '|---|---:|---:|---:|---:|---|---|']
    names = {r['code']: r['name'] for r in stocks}
    def fmt(v):
        return '缺' if v is None else f'{v:.2f}%'
    for g in industries:
        a = g['windows']['20']['provider_adjusted_change_pct']
        b = g['windows']['20']['adjusted_minus_own_total_return_pp_sensitivity']
        leads = lambda field: '、'.join(c + names[c] for c in g[field])
        lines.append(f'|{g["market"]} {g["industry_name"]}|{g["universe_n"]}/{a["valid_n"]}|{fmt(a["median"])}|{fmt(a["positive_pct"])}|{fmt(b["positive_pct"])}|{leads("price_leads")}|{leads("revenue_leads")}|')
    (output / 'all-industries.md').write_text('\n'.join(lines) + '\n')
    print(json.dumps({'stocks': len(stocks), 'industry_groups': len(industries),
                      'queue': sum(bool(r['research_signals']) for r in stocks),
                      'valid_windows': {w: sum(r['windows'][w]['price_return_pct'] is not None for r in stocks) for w in ['5', '20', '60']}}, ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    main(args.root, args.output or args.root / 'derived')
