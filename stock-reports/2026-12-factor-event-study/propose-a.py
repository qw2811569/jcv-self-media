"""Replay the RS-72 A proposal without network or price inputs."""
import argparse
import calendar
from collections import Counter, defaultdict
from datetime import date, datetime
import hashlib
import json
from pathlib import Path
from urllib.parse import urlparse

BASE = Path(__file__).resolve().parent / 'candidates'
FACTORS = {'轉': {'T1', 'T2', 'T3'}, '缺': {'S1', 'S2'},
           '漲': {'P1', 'P2'}, '財': {'F1', 'F2'}}
A_FIRST, A_LAST = date(2026, 6, 1), date(2026, 9, 11)
CAP = 5
COUNTEREXAMPLES = {'2317', '2382'}


def load(name):
    return [json.loads(line) for line in (BASE / name).read_text().splitlines()]


def add_three(day):
    year, month = divmod(day.year * 12 + day.month + 2, 12)
    return date(year, month + 1, min(day.day, calendar.monthrange(year, month + 1)[1]))


def verify_source(source, checked):
    if urlparse(source['url']).scheme != 'https':
        raise ValueError('non-HTTPS source')
    stamp = datetime.fromisoformat(source['retrieved_at'])
    if stamp.utcoffset() is None:
        raise ValueError('missing retrieval timezone')
    path = (BASE / source['path']).resolve()
    if not path.is_relative_to(BASE / 'raw'):
        raise ValueError('source outside raw/')
    if path not in checked:
        checked[path] = hashlib.sha256(path.read_bytes()).hexdigest()
    if checked[path] != source['sha256']:
        raise ValueError(f'raw SHA-256 mismatch: {path.name}')


def propose(pool, legacy, holidays):
    windows = defaultdict(list)
    for row in legacy:
        start = date.fromisoformat(row['date'])
        windows[row['symbol']].append((start, add_three(start), row['id']))
    used, counts, proposed = set(), Counter(), []
    for row in sorted(pool, key=lambda x: (x['news_date'], x['symbol'])):
        symbol, day = row['symbol'], date.fromisoformat(row['news_date'])
        if not A_FIRST <= day <= A_LAST or (symbol, day) in used:
            raise ValueError(f'invalid or duplicate A event: {symbol} {day}')
        used.add((symbol, day))
        evidence = row['criteria_met']
        if not evidence or any(key not in FACTORS
                               or not set(value) <= FACTORS[key]
                               for key, value in evidence.items()):
            raise ValueError(f'invalid factor evidence: {symbol} {day}')
        full = [name for name in FACTORS if set(evidence.get(name, [])) == FACTORS[name]]
        factor = (full or [name for name in FACTORS if name in evidence])[0]
        end = add_three(day)
        overlap = next((name for first, last, name in windows[symbol]
                        if day <= last and first <= end), None)
        rank = None
        if symbol in COUNTEREXAMPLES:
            reason = '9/29 表外反例'
        elif row.get('screening_blocker'):
            reason = row['screening_blocker']
        elif overlap:
            reason = f'與同股 {overlap} 三曆月觀察窗重疊'
        elif day.weekday() >= 5 or day.isoformat() in holidays:
            reason = '休市，無消息日收盤基準'
        elif not full:
            missing = '、'.join(sorted(FACTORS[factor] - set(evidence[factor])))
            reason = f'判準未齊：{missing}'
        else:
            windows[symbol].append((day, end, row['id']))
            counts[factor] += 1
            rank = counts[factor]
            reason = '依固定排序入選' if rank <= CAP else '排序在每因子前五名之後'
        proposed.append({'id': row['id'], 'symbol': symbol, 'news_date': day.isoformat(),
                         'factor': factor, 'eligible_rank': rank, 'status': 'proposed',
                         'selected': rank is not None and rank <= CAP, 'reason': reason})
    return sorted(proposed, key=lambda x: (list(FACTORS).index(x['factor']),
                                           x['news_date'], x['symbol']))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='compare against committed JSONL')
    args = parser.parse_args()
    pool = load('a-pool.jsonl')
    if not pool or len({row['id'] for row in pool}) != len(pool):
        raise ValueError('empty pool or duplicate id')
    checked = {}
    support = json.loads((BASE / 'screening-inputs.json').read_text())
    for item in support['sources']:
        verify_source(item, checked)
    for row in pool:
        if not row['sources']:
            raise ValueError(f"missing candidate source: {row['id']}")
        for item in row['sources']:
            verify_source(item, checked)
    result = propose(pool, load('exclusions-929.jsonl'), support['closed_dates'])
    rendered = ''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in result)
    output = BASE / 'a-proposed.jsonl'
    if args.check:
        if output.read_bytes() != rendered.encode():
            raise SystemExit('proposal differs; do not freeze')
    else:
        output.write_text(rendered, encoding='utf-8')
    for factor in FACTORS:
        rows = [row for row in result if row['factor'] == factor]
        print(f"{factor}: 池 {len(rows)}／入選 {sum(row['selected'] for row in rows)}")
    print(f'原件 SHA-256 通過：{len(checked)} 件')


if __name__ == '__main__':
    main()
