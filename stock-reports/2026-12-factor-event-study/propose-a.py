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


def fact_timing(facts, known):
    """Each fact takes its earliest provable alternative; the event waits for the last fact.

    An alternative is a set of documents that together prove one required fact, so it is
    available only when every document in it has a verified publication minute.
    """
    if not isinstance(facts, list) or not facts:
        raise ValueError('required_facts must be a non-empty list')
    basis, latest = [], None
    for fact in facts:
        label, alternatives = fact.get('fact'), fact.get('alternatives')
        if not label or not isinstance(alternatives, list) or not alternatives:
            raise ValueError(f'invalid required fact: {fact!r}')
        best = None
        for option in alternatives:
            if not isinstance(option, list) or not option or len(option) != len(set(option)):
                raise ValueError(f'invalid fact alternative: {option!r}')
            if any(key not in known for key in option):
                raise ValueError(f'fact source outside evidence: {option!r}')
            stamps = [known[key].get('published_at') for key in option]
            if any(stamp is None for stamp in stamps):
                continue
            ready = max(stamps, key=minute)
            if best is None or minute(ready) < minute(best[0]):
                best = (ready, option)
        if best is None:
            return None, []
        basis.append({'fact': label, 'published_at': best[0], 'sources': [
            {'announcement_id': key, 'published_at': known[key]['published_at'],
             'source_type': known[key]['source_type'], 'url': known[key]['url'],
             'basis': known[key]['publication_basis']} for key in best[1]]})
        if latest is None or minute(best[0]) > minute(latest):
            latest = best[0]
    return latest, basis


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
        if 'time_evidence_ids' in row:
            raise ValueError(f'legacy timing field; use required_facts: {item["id"]}')
        known = {ref['announcement_id']: ref for ref in refs}
        earliest, basis = fact_timing(row.get('required_facts'), known)
        if earliest is not None and minute(earliest).date().isoformat() != item['news_date']:
            raise ValueError(f'facts complete on another day: {item["id"]}')
        item['info_available_at'] = earliest
        item['info_basis'] = basis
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


def check_ir_reconciliation(batches, log, recon, checked):
    """Batch rows = scan-log rows + documented duplicates + unresolved, per MOPS IR batch."""
    receipts = {row['batch']: row for row in batches if row['source_type'] == '法說'
                and row['batch'].startswith('ir-')}
    by_batch = defaultdict(set)
    for row in log:
        form = row.get('form') or {}
        if row.get('source_type') == '法說' and row['kind'] == 'index' and 'source_group' in row:
            by_batch[f"ir-{form['TYPEK']}-{form['month']}"].add(row['announcement_id'])
    seen, total = set(), 0
    for item in recon:
        name = item['batch']
        if name not in receipts or name in seen:
            raise ValueError(f'unknown or repeated IR batch: {name}')
        seen.add(name)
        if item['original_rows'] != receipts[name]['index_rows']:
            raise ValueError(f'batch row count differs from receipt: {name}')
        if item['scan_log_rows'] != len(by_batch[name]):
            raise ValueError(f'scan-log row count differs: {name}')
        rows = set()
        for dup in item['duplicates']:
            kept, home = dup.get('kept_scan_id'), dup.get('kept_batch')
            if dup.get('requery_row') in rows or not dup.get('evidence'):
                raise ValueError(f'duplicate without evidence or counted twice: {name}')
            rows.add(dup['requery_row'])
            if dup['status'] == 'same_batch_duplicate':
                expected = name
            elif dup['status'] == 'cross_batch_duplicate' and home != name:
                expected = home
            else:
                raise ValueError(f'invalid duplicate status: {name} {dup!r}')
            if expected not in receipts or kept not in by_batch[expected]:
                raise ValueError(f'kept scan row not in claimed batch: {name} {kept}')
        if item['original_rows'] != item['scan_log_rows'] + len(item['duplicates']) + item['unresolved']:
            raise ValueError(f'IR batch does not reconcile: {name}')
        requery = item['requery']
        verify_source(requery, checked)
        total += item['original_rows'] - item['scan_log_rows']
    if seen != set(receipts):
        raise ValueError(f'IR batches missing from reconciliation: {sorted(set(receipts) - seen)}')
    return total


def check_media_links(batches, log, links):
    """Every media scan row has either an evidenced query batch or an explicit gap."""
    receipts = {row['batch'] for row in batches if row['source_type'] == '媒體'}
    media = {row['announcement_id'] for row in log if row.get('source_type') == '媒體'}
    seen, gaps = set(), 0
    for link in links:
        key = link['announcement_id']
        if key not in media or key in seen:
            raise ValueError(f'unknown or repeated media row: {key}')
        seen.add(key)
        if any(name not in receipts for name in link.get('candidate_batches', [])):
            raise ValueError(f'candidate batch not in receipts: {key}')
        if link['batch'] is None:
            if link['status'] != '缺口' or not link.get('reason'):
                raise ValueError(f'media gap needs a reason: {key}')
            gaps += 1
        elif link['batch'] not in receipts or not link.get('evidence'):
            raise ValueError(f'media batch link without evidence: {key}')
    if seen != media:
        raise ValueError(f'media rows without link record: {sorted(media - seen)}')
    return gaps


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
    batches = load('scan-v2-batches.jsonl')
    ir_gap = check_ir_reconciliation(batches, log, load('scan-v2-ir-reconcile.jsonl'), checked)
    media_gaps = check_media_links(batches, log, load('scan-v2-media-links.jsonl'))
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
    print(f'法說批次差額已對帳：{ir_gap} 列；媒體缺口：{media_gaps} 筆')
    print(f'原件 SHA-256 通過：{len(checked)} 件')


if __name__ == '__main__':
    main()
