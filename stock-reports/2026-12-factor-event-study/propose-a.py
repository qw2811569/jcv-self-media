"""Replay both RS-72 pools and the A proposal without network or price inputs."""
import argparse
import calendar
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urlparse

BASE = Path(__file__).resolve().parent / 'candidates'
FACTORS = {'轉': {'T1', 'T2', 'T3'}, '缺': {'S1', 'S2'},
           '漲': {'P1', 'P2'}, '財': {'F1', 'F2'}}
A_FIRST, A_LAST = date(2026, 6, 1), date(2026, 9, 11)
B_FIRST, B_LAST = date(2026, 9, 12), date(2026, 11, 27)
CAP = 5
COUNTEREXAMPLES = {'2317', '2382'}


def load(name):
    return [json.loads(line) for line in (BASE / name).read_text().splitlines()]


def add_three(day):
    year, month = divmod(day.year * 12 + day.month + 2, 12)
    return date(year, month + 1, min(day.day, calendar.monthrange(year, month + 1)[1]))


def iso_day(value):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', value):
        raise ValueError(f'date must be YYYY-MM-DD: {value!r}')
    return date.fromisoformat(value)


def validate_pool(pool, first=A_FIRST, last=A_LAST):
    ids, events = set(), set()
    for row in pool:
        day = iso_day(row['news_date'])
        eligibility = row['eligibility']
        listing = eligibility.get('listing_date')
        if not isinstance(listing, str) or not re.fullmatch(r'[0-9]{8}', listing):
            raise ValueError(f'invalid listing date: {row["id"]}')
        listed = iso_day(f'{listing[:4]}-{listing[4:6]}-{listing[6:]}')
        if listed > day or eligibility.get('instrument') != 'ordinary_share':
            raise ValueError(f'not an ordinary share listed on event day: {row["id"]}')
        event = (row['symbol'], day)
        if not first <= day <= last or event in events or row['id'] in ids:
            raise ValueError(f'invalid or duplicate event: {event}')
        events.add(event)
        ids.add(row['id'])


def minute(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\+08:00', value):
        raise ValueError(f'invalid Asia/Taipei publication minute: {value!r}')
    return datetime.fromisoformat(value)


def provisional_baseline(stamp, holidays):
    when = minute(stamp)
    day = when.date()
    clock = (when.hour, when.minute)
    note = None
    if day.weekday() >= 5 or day.isoformat() in holidays:
        note = '非交易日發布：12/02 待定'
    elif clock > (13, 30):
        return day.isoformat(), note
    elif clock == (13, 30):
        note = '13:30 整分：12/02 待定'
    day -= timedelta(days=1)
    while day.weekday() >= 5 or day.isoformat() in holidays:
        day -= timedelta(days=1)
    return day.isoformat(), note


def build_pool(log, checked, group='A', holidays=()):
    windows = {'A': (A_FIRST, A_LAST), 'B': (B_FIRST, B_LAST)}
    first, last = windows[group]
    announcements = {}
    for row in log:
        key = row['announcement_id']
        if not key or key in announcements or row['verdict'] not in ('合格', '未達', '待查'):
            raise ValueError(f'invalid or duplicate scan entry: {key}')
        if not row['reason'] or not row['company'] or not row['symbol']:
            raise ValueError(f'incomplete scan entry: {key}')
        if row.get('source_type') not in ('公告', '法說', '媒體'):
            raise ValueError(f'invalid source type: {key}')
        if row['date'] is not None:
            iso_day(row['date'])
        if row.get('published_at') is not None:
            if (minute(row['published_at']).date().isoformat() != row['date']
                    or not row.get('publication_basis') or not row.get('path')):
                raise ValueError(f'invalid publication evidence: {key}')
        if row.get('path'):
            verify_source(row, checked)
        elif (row['sha256'] is not None or urlparse(row['url']).scheme != 'https'
              or datetime.fromisoformat(row['retrieved_at']).utcoffset() is None):
            raise ValueError(f'invalid scan provenance: {key}')
        announcements[key] = row

    pool = []
    for row in announcements.values():
        if row['kind'] != 'event' or row.get('group', 'A') != group:
            continue
        refs = [announcements[key] for key in row['evidence_ids']]
        if (not refs or any(not ref.get('path') or ref['kind'] not in ('document', 'notice')
                            or ref['symbol'] != row['symbol'] or ref['date'] is None
                            or ref['date'] > row['date'] for ref in refs)
                or not any(ref['date'] == row['date'] for ref in refs)):
            raise ValueError(f'unverified or later event source: {row["announcement_id"]}')
        item = {
            'id': row['announcement_id'], 'symbol': row['symbol'], 'name': row['company'],
            'news_date': row['date'], 'market': row['market'],
            'criteria_met': row['criteria_met'], 'evidence_note': row['reason'],
            'eligibility': row['eligibility'],
            'sources': [{k: ref[k] for k in ('url', 'retrieved_at', 'path', 'sha256', 'method', 'form')
                         if k in ref} | {'document_date': ref['date']} for ref in refs],
            'evidence_ids': row['evidence_ids'], 'scan_verdict': row['verdict'],
        }
        timing = row['time_evidence_ids']
        known = {ref['announcement_id']: ref for ref in refs}
        if len(timing) != len(set(timing)) or any(
            key not in known or known[key].get('published_at') is None for key in timing
        ):
            raise ValueError(f'invalid timing references: {item["id"]}')
        earliest = min((known[key]['published_at'] for key in timing), default=None)
        if earliest is not None and minute(earliest).date().isoformat() != item['news_date']:
            raise ValueError(f'earliest publication does not match event day: {item["id"]}')
        item['info_available_at'] = earliest
        item['info_basis'] = [{'announcement_id': key, 'published_at': known[key]['published_at'],
                               'source_type': known[key]['source_type'], 'url': known[key]['url'],
                               'basis': known[key]['publication_basis']} for key in timing]
        base_date, base_note = provisional_baseline(earliest, holidays) if earliest else (None, None)
        item['provisional_start_date'] = base_date
        item['baseline_note'] = base_note
        marks = item['criteria_met']
        if not marks or any(key not in FACTORS or not set(value) <= FACTORS[key]
                            for key, value in marks.items()):
            raise ValueError(f'invalid factor evidence: {item["id"]}')
        complete = [f for f, fields in FACTORS.items() if set(marks.get(f, [])) == fields]
        if (row['verdict'] == '合格') != bool(complete):
            raise ValueError(f'inconsistent verdict: {item["id"]}')
        item['factor'] = (complete or [f for f in FACTORS if f in marks])[0]
        if row['verdict'] == '待查':
            item['screening_blocker'] = row['reason']
        if earliest is None:
            item['timing_limit'] = row['timing_limit']
            item.setdefault('screening_blocker', row['timing_limit'])
        if 'financial' in row:
            item['financial'] = row['financial']
        pool.append(item)
    validate_pool(pool, first, last)
    return sorted(pool, key=lambda x: (x['news_date'], x['symbol']))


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
    validate_pool(pool)
    windows = defaultdict(list)
    for row in legacy:
        start = iso_day(row['date'])
        windows[row['symbol']].append((start, add_three(start), row['id']))
    counts, proposed = Counter(), []
    for row in sorted(pool, key=lambda x: (x['news_date'], x['symbol'])):
        symbol, day = row['symbol'], iso_day(row['news_date'])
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
        elif 'info_available_at' not in row and (day.weekday() >= 5 or day.isoformat() in holidays):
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
        if 'info_available_at' in row:
            proposed[-1].update({key: row[key] for key in (
                'info_available_at', 'info_basis', 'provisional_start_date', 'baseline_note')})
    return sorted(proposed, key=lambda x: (list(FACTORS).index(x['factor']),
                                           x['news_date'], x['symbol']))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='compare against committed JSONL')
    args = parser.parse_args()
    checked = {}
    support = json.loads((BASE / 'screening-inputs.json').read_text())
    for item in support['sources']:
        verify_source(item, checked)
    log = load('scan-log.jsonl')
    schedule = json.loads((BASE / 'raw' / 'calendar-2026.json').read_text())
    holidays = {row[0] for row in schedule['data']
                if '2026-06-01' <= row[0] <= '2026-12-11'}
    pool = build_pool(log, checked, 'A', holidays)
    b_pool = build_pool(log, checked, 'B', holidays)
    if not pool:
        raise ValueError('empty pool')
    result = propose(pool, load('exclusions-929.jsonl'), holidays)
    for name, rows in (('a-pool.jsonl', pool), ('a-proposed.jsonl', result), ('b-pool.jsonl', b_pool)):
        rendered = ''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in rows).encode()
        output = BASE / name
        if args.check:
            if output.read_bytes() != rendered:
                raise SystemExit(f'{name} differs from scan log; do not freeze')
        else:
            output.write_bytes(rendered)
    print(f'掃描紀錄：{len(log)} 列')
    for factor in FACTORS:
        rows = [row for row in result if row['factor'] == factor]
        print(f"{factor}: 池 {len(rows)}／入選 {sum(row['selected'] for row in rows)}")
    print('B 組候選：' + '／'.join(f'{f} {sum(r["factor"] == f for r in b_pool)}' for f in FACTORS))
    print(f'原件 SHA-256 通過：{len(checked)} 件')


if __name__ == '__main__':
    main()
