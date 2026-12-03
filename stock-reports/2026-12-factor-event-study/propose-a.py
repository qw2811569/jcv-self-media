"""Replay both RS-72 pools and the A proposal without network or price inputs."""
import argparse
import calendar
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
import hashlib
import html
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
# 每個主因子必須由 required_facts 的 covers 全部涵蓋，才算必要事實齊全。
# 財組兩項是資料本身（本季實績、前季同口徑基期），其他因子沿用判準代碼。
REQUIRED_ROLES = {'轉': {'T1', 'T2', 'T3'}, '缺': {'S1', 'S2'}, '漲': {'P1', 'P2'},
                  '財': {'本季實績', '前季同口徑基期'}}
# 第五輪同類自結主旨規則：只用索引主旨，同一份 scan-log 重跑必得同一清單。
SWEEP_SUBJECT = re.compile(r'自結|自行結算|營運成績|業績資料')
SWEEP_SCOPE = re.compile(r'第[二2]季|Q2|上半年|半年|1[-~～至]6月|累計|截至|損益|獲利|盈餘|淨利|'
                         r'營業利益|合併報表|財務報告|財報|業績|營運成績')
SWEEP_EXCLUDE = re.compile(r'比率|應收|關係人|更正|差異|召開|現金餘額|上市前業績發表會')
REVIEW_KEYS = ('r3_financial_review', 'r4_financial_review', 'r5_financial_review')
IR_FIELDS = ('公司代號', '公司名稱', '會議日期', '會議時間', '地點', '擇要訊息', '中文簡報', '英文簡報',
             '公司網站', '影音連結', '其他應敘明事項')
IR_CORE = IR_FIELDS[:8]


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


# 2026-12-04 本人裁示 3A–9A（rulings-20261204.md）。2f52e251 的 provisional_baseline／
# provisional_start_date／baseline_note 是舊草稿口徑，已由下列欄位取代，不再輸出。
CUTOFF = date(2026, 12, 11)
OPEN, CLOSE = (9, 0), (13, 30)
NO_EVIDENCE = {'closures': frozenset(), 'valid_closes': frozenset(), 'halted': frozenset()}
DATE_FIELDS = ('baseline_rule', 'baseline_calendar_trial', 'baseline_close', 'nominal_end_date',
               'end_calendar_trial', 'end_close', 'date_gaps', 'in_complete_stats')


def closed(day, holidays, closures=()):
    return day.weekday() >= 5 or day.isoformat() in holidays or day.isoformat() in closures


def step_back(day, holidays, closures=(), first=False):
    """Last day on or before `day` (strictly before when `first`) that is not a known closure."""
    if first:
        day -= timedelta(days=1)
    while closed(day, holidays, closures):
        day -= timedelta(days=1)
    return day


def baseline_rule(stamp, holidays, order=None):
    """Pick the 3A/4A/5A rule from a Taipei publication minute.

    Returns (rule, start_day, before): the close is the last open day on/before start_day,
    or strictly before it when `before`. A 13:30 minute without proven order returns
    start_day None (4A). `order` is '盤中' or '盤後' only when a source proves it.
    """
    when = minute(stamp)
    day, clock = when.date(), (when.hour, when.minute)
    if closed(day, holidays):
        return '休市期間公開：取休市前最後有效收盤', day, False
    if clock == CLOSE and order not in ('盤中', '盤後'):
        return '13:30 整分、收盤先後未證：基準留空', None, False
    if clock < OPEN:
        return '盤前公開：取前收', day, True
    if clock < CLOSE or order == '盤中':
        return '盤中公開：取當日收', day, False
    return '盤後公開：取當日收', day, False


def settle(symbol, day, holidays, evidence, before=False):
    """A close is proven only by a valid-close record; return (date, None) or (None, gap).

    Steps back only over weekends, the given calendar closures (pass the general calendar
    only for the exchange it belongs to) and officially verified full-market closures of the
    row's own market (5A/8A). A halt, conflicting halt and close records, or an unproven day
    leaves this end blank (9A): no move to the resumption day, no zero, no carried value.
    """
    day = step_back(day, holidays, evidence['closures'], before)
    key = (symbol, day.isoformat())
    if key in evidence['valid_closes'] and key in evidence['halted']:
        return None, f'{day.isoformat()} 停牌與有效收盤紀錄衝突，待釐清'
    if key in evidence['valid_closes']:
        return day.isoformat(), None
    if key in evidence['halted']:
        return None, f'{day.isoformat()} 個股停牌'
    return None, f'{day.isoformat()} 有效收盤未證'


def date_plan(symbol, market, stamp, holidays, evidence=NO_EVIDENCE, order=None,
              window_verified=False, cutoff_passed=False):
    """Offline date fields under rulings 3A–9A. Calendar trials are never verified closes."""
    plan = dict.fromkeys(DATE_FIELDS)
    plan.update(date_gaps=[], in_complete_stats=False)
    gaps = plan['date_gaps']
    if stamp is None:
        gaps.append('無齊備分鐘：基準與終點留空')
        return plan
    # 官方已證的全日臨時休市（evidence['closures'] 只放本列掛牌市場的收據）視同休市；
    # 沒有收據的疑似休市不列入，由 settle 留空。TWSE 一般日曆只用於試推，
    # 對 TPEx 列不拿來跨日核實（未核 TPEx 日曆前，跨過的日子不算已證休市）。
    known = set(holidays) | set(evidence['closures'])
    # 實際規則與實際收盤只用本市場的休市：上市列用 TWSE 日曆加收據，其他市場只用收據。
    own = (set(holidays) if market == 'TWSE' else set()) | set(evidence['closures'])
    rule, start, before = baseline_rule(stamp, own, order)
    trial_rule, trial_start, trial_before = baseline_rule(stamp, known, order)
    plan['baseline_rule'] = rule
    if trial_start is not None:
        plan['baseline_calendar_trial'] = step_back(trial_start, known, (), trial_before).isoformat()
    if trial_rule != rule:
        gaps.append(f'基準試推依 TWSE 日曆套「{trial_rule}」，與本市場實際規則不同，只是試推')
    if start is None:
        gaps.append('基準：13:30 整分先後未證，不從秒數推定')
    else:
        plan['baseline_close'], gap = settle(symbol, start, own, evidence, before)
        if gap:
            gaps.append('基準：' + gap)
    nominal = add_three(minute(stamp).date())
    plan['nominal_end_date'] = nominal.isoformat()
    if nominal > CUTOFF:
        gaps.append(f'終點：名義終點晚於共同截止 {CUTOFF.isoformat()} 收盤，觀察中')
    end_trial = step_back(nominal, known)
    if end_trial <= CUTOFF:
        plan['end_calendar_trial'] = end_trial.isoformat()
    # 8A 只用本市場休市回推，再直接檢查該實際日期是否在截止內；與試推欄互不影響。
    end_day = step_back(nominal, own)
    if end_day > CUTOFF:
        gaps.append(f'終點：本市場回推日 {end_day.isoformat()} 晚於共同截止 {CUTOFF.isoformat()}，實際期末留空')
    else:
        plan['end_close'], gap = settle(symbol, nominal, own, evidence)
        if gap:
            gaps.append('終點：' + gap)
        elif nominal > CUTOFF:
            gaps.append(f"終點：回推後的收盤日 {plan['end_close']} 落在截止內，另註，不算滿期")
    if not (plan['baseline_close'] and plan['end_close']):
        gaps.append('日曆試推只用 TWSE 一般日曆' + ('與已入檔臨時休市收據' if evidence['closures']
                                               else '，未核臨時異動') + '，暫定')
    if not window_verified:
        if market != 'TWSE':
            gaps.append(f'{market} 開休市日曆未核')
        gaps.append('兩所、原價、還原價與指數共窗未證')
    if not cutoff_passed:
        gaps.append(f'共同截止 {CUTOFF.isoformat()} 收盤後的收據未入檔')
    plan['in_complete_stats'] = bool(plan['baseline_close'] and plan['end_close'] and nominal <= CUTOFF
                                     and window_verified and cutoff_passed)
    return plan


def fact_timing(facts, known, factor=None):
    """Each fact takes its earliest provable alternative; the event waits for the last fact.

    An alternative is a set of documents that together prove one required fact, so it is
    available only when every document in it has a verified publication minute. Returns
    (minute, basis, missing): any missing item, including a required role that no fact
    covers at all, leaves the minute blank.
    """
    if not isinstance(facts, list):
        raise ValueError('required_facts must be a list')
    if not facts and not factor:
        raise ValueError('required_facts must be non-empty without a factor')
    required = REQUIRED_ROLES[factor] if factor else set()
    covered, missing = set(), []
    for fact in facts:
        covers = fact.get('covers')
        if factor and (not isinstance(covers, list) or not set(covers) <= required):
            raise ValueError(f'required fact must declare covers within {sorted(required)}: {fact!r}')
        covered |= set(covers or [])
    missing += [f'必要事實未列：{role}' for role in sorted(required - covered)]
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
            missing.append(f'無可核發布分鐘：{label}')
            continue
        basis.append({'fact': label, 'published_at': best[0], 'sources': [
            {'announcement_id': key, 'published_at': known[key]['published_at'],
             'source_type': known[key]['source_type'], 'url': known[key]['url'],
             'basis': known[key]['publication_basis']} for key in best[1]]})
        if latest is None or minute(best[0]) > minute(latest):
            latest = best[0]
    if missing:
        return None, [], missing
    return latest, basis, []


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
        marks = item['criteria_met']
        if not marks or any(key not in FACTORS or not set(value) <= FACTORS[key]
                            for key, value in marks.items()):
            raise ValueError(f'invalid factor evidence: {item["id"]}')
        complete = [f for f, fields in FACTORS.items() if set(marks.get(f, [])) == fields]
        if (row['verdict'] == '合格') != bool(complete):
            raise ValueError(f'inconsistent verdict: {item["id"]}')
        item['factor'] = (complete or [f for f in FACTORS if f in marks])[0]
        declared = row.get('missing_evidence') or []
        if not isinstance(declared, list) or not all(isinstance(x, str) and x for x in declared):
            raise ValueError(f'missing_evidence must list strings: {item["id"]}')
        if row['verdict'] == '待查' and not declared:
            raise ValueError(f'pending event must list missing evidence: {item["id"]}')
        if row['verdict'] != '待查' and declared:
            raise ValueError(f'only pending events may declare missing evidence: {item["id"]}')
        known = {ref['announcement_id']: ref for ref in refs}
        # 欄位缺漏視同空清單：所有必要角色都列為缺項，本案留空，其餘候選照常重建。
        earliest, basis, missing = fact_timing(row.get('required_facts', []), known, item['factor'])
        missing = declared + missing
        if missing:
            earliest, basis = None, []
        if earliest is not None and minute(earliest).date().isoformat() != item['news_date']:
            raise ValueError(f'facts complete on another day: {item["id"]}')
        item['info_available_at'] = earliest
        item['info_basis'] = basis
        item.update(date_plan(item['symbol'], item['market'], earliest, holidays))
        if missing:
            item['missing_facts'] = missing
        if row['verdict'] == '待查':
            item['screening_blocker'] = row['reason']
        if earliest is None:
            limit = row.get('timing_limit') or '缺必要事實：' + '；'.join(missing)
            item['timing_limit'] = limit
            item.setdefault('screening_blocker', limit)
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
        elif 'info_available_at' in row and row['info_available_at'] is None:
            reason = '缺必要事實或可核分鐘'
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
            proposed[-1].update({key: row[key] for key in ('info_available_at', 'info_basis', *DATE_FIELDS)})
        if row.get('missing_facts'):
            proposed[-1]['missing_facts'] = row['missing_facts']
    return sorted(proposed, key=lambda x: (list(FACTORS).index(x['factor']),
                                           x['news_date'], x['symbol']))


def ir_rows(path):
    """Data rows of an archived MOPS IR response, numbered from 1 in document order."""
    text = (BASE / path).read_text(encoding='utf-8', errors='replace')
    found = []
    for body in re.findall(r"<tr class='(?:even|odd)' data-type='body'[^>]*>(.*?)</tr>", text, flags=re.S):
        cells = re.findall(r'<td[^>]*>(.*?)</td>', body, flags=re.S)[:len(IR_FIELDS)]
        found.append(tuple(re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', c))).strip()
                           for c in cells))
    return found


def ir_row(rows, number, claim, where):
    """Return requery row `number`; reject numbers that do not exist or point to another meeting."""
    if not isinstance(number, int) or isinstance(number, bool) or not 1 <= number <= len(rows):
        raise ValueError(f'requery row does not exist: {where} {number!r}')
    row = rows[number - 1]
    if (row[0], row[2], row[3]) != (claim.get('symbol'), claim.get('meeting'), claim.get('time')):
        raise ValueError(f'requery row points to another meeting: {where} {number}')
    return row


def meeting_key(row):
    return row['symbol'], row.get('meeting_date'), row.get('meeting_time')


def roc_day(text):
    year, month, day = text.split(' ')[0].split('/')
    return f'{int(year) + 1911:04d}-{month}-{day}'


def check_ir_reconciliation(batches, log, recon, checked):
    """Original IR batches cannot be audited; only explain row gaps from the archived requery.

    Returns (batches, unverifiable, explained). Every requery row number is checked against the
    archived HTML so a missing row or a row of another meeting is rejected.
    """
    receipts = {row['batch']: row for row in batches if row['source_type'] == '法說'
                and row['batch'].startswith('ir-')}
    by_batch, scan = defaultdict(set), {}
    for row in log:
        form = row.get('form') or {}
        if row.get('source_type') == '法說' and row['kind'] == 'index' and 'source_group' in row:
            by_batch[f"ir-{form['TYPEK']}-{form['month']}"].add(row['announcement_id'])
            scan[row['announcement_id']] = row
    meetings = {meeting_key(row) for row in scan.values()}
    requeries = {}
    for item in recon:
        requery = item.get('requery') or {}
        verify_source(requery, checked)
        rows = ir_rows(requery['path'])
        if len(rows) != requery.get('rows'):
            raise ValueError(f'requery row count differs from archived HTML: {item.get("batch")}')
        requeries[item.get('batch')] = rows
    seen, explained, unverifiable = set(), 0, 0
    for item in recon:
        name = item['batch']
        if name not in receipts or name in seen:
            raise ValueError(f'unknown or repeated IR batch: {name}')
        seen.add(name)
        if item.get('original_batch_status') != '原批次不可核對' or not item.get('original_batch_note'):
            raise ValueError(f'original batch must be marked unverifiable: {name}')
        unverifiable += 1
        if item['original_rows'] != receipts[name]['index_rows']:
            raise ValueError(f'batch row count differs from receipt: {name}')
        if item['scan_log_rows'] != len(by_batch[name]):
            raise ValueError(f'scan-log row count differs: {name}')
        rows, used = requeries[name], set()
        for dup in item['requery_explanations']:
            number = dup.get('requery_row')
            if number in used or not dup.get('evidence'):
                raise ValueError(f'explanation without evidence or counted twice: {name}')
            used.add(number)
            row = ir_row(rows, number, dup, name)
            kept, home = dup.get('kept_scan_id'), dup.get('kept_batch')
            if dup['status'] == 'same_batch_same_meeting':
                pair = ir_row(rows, dup.get('paired_row'), dup, name)
                if dup['paired_row'] == number or home != name:
                    raise ValueError(f'same-meeting pair must be two rows of one batch: {name}')
                if pair[:len(IR_CORE)] != row[:len(IR_CORE)]:
                    raise ValueError(f'paired rows are different meetings: {name} {number}')
                diff = [field for field, a, b in zip(IR_FIELDS, row, pair) if a != b]
                if diff != dup.get('differing_fields'):
                    raise ValueError(f'differing fields not recorded as found: {name} {number}')
            elif dup['status'] == 'cross_batch_repeat' and home != name and home in requeries:
                if ir_row(requeries[home], dup.get('kept_row'), dup, home) != row:
                    raise ValueError(f'cross-batch rows differ: {name} {number}')
            else:
                raise ValueError(f'invalid explanation status: {name} {dup!r}')
            if home not in receipts or kept not in by_batch[home]:
                raise ValueError(f'kept scan row not in claimed batch: {name} {kept}')
            if meeting_key(scan[kept]) != (row[0], roc_day(row[2]), row[3]):
                raise ValueError(f'kept scan row is another meeting: {name} {kept}')
        for extra in item['requery'].get('absent_from_scan_log', []):
            row = ir_row(rows, extra.get('requery_row'), extra, name)
            if (row[0], roc_day(row[2]), row[3]) in meetings:
                raise ValueError(f'absent requery row already has a scan-log record: {name} {extra!r}')
        for change in item['requery'].get('scan_log_changed_in_requery', []):
            row = ir_row(rows, change.get('requery_row'), change, name)
            kept = scan.get(change.get('scan_id'))
            if (change.get('scan_id') not in by_batch[name] or kept['symbol'] != row[0]
                    or kept['meeting_date'] != roc_day(row[2]) or kept['meeting_time'] != row[3]):
                raise ValueError(f'changed scan row is another meeting: {name} {change!r}')
            if not change.get('changed_fields') or list(kept['attachment_names']) == list(row[6:8]):
                raise ValueError(f'attachment change not evidenced: {name} {change!r}')
        if (item['original_rows'] != item['scan_log_rows'] + len(item['requery_explanations'])
                + item['unexplained_by_requery']):
            raise ValueError(f'requery explanation does not add up: {name}')
        explained += len(item['requery_explanations'])
    if seen != set(receipts):
        raise ValueError(f'IR batches missing from reconciliation: {sorted(set(receipts) - seen)}')
    return len(seen), unverifiable, explained


def financial_sweep(log, first=A_FIRST, last=A_LAST):
    """Self-settled result notices in window by subject rule; return (matched ids, unreviewed ids)."""
    matched, unreviewed = [], []
    for row in log:
        title, day = row.get('title') or '', row.get('date')
        if (row.get('source_type') != '公告' or row['kind'] == 'event' or not day
                or not first.isoformat() <= day <= last.isoformat()):
            continue
        if (SWEEP_SUBJECT.search(title) and SWEEP_SCOPE.search(title)
                and not SWEEP_EXCLUDE.search(title)):
            matched.append(row['announcement_id'])
            if not row.get('path') and not any(key in row for key in REVIEW_KEYS):
                unreviewed.append(row['announcement_id'])
    return matched, unreviewed


def sweep_coverage(log, matched):
    """Actual coverage of the self-settled sweep: originals, pending without original, subject-only 未達."""
    rows = {row['announcement_id']: row for row in log}
    hit = [rows[key] for key in matched]
    pending = sorted(r['date'] for r in hit if not r.get('path') and r['verdict'] == '待查')
    other = [r['announcement_id'] for r in hit if not r.get('path') and r['verdict'] not in ('待查', '未達')]
    if other:
        raise ValueError(f'sweep row without original must be pending or rejected by subject: {other}')
    return {'original': sum(bool(r.get('path')) for r in hit), 'pending_no_original': len(pending),
            'subject_rejected': sum(not r.get('path') and r['verdict'] == '未達' for r in hit),
            'earliest_pending': pending[0] if pending else None}


def unopened_q2_reports(log, first=A_FIRST, last=A_LAST):
    """Coverage limit: formal Q2 report notices left 未達 by subject without opening the original."""
    return sorted(row['date'] for row in log
                  if row.get('source_type') == '公告' and row['kind'] != 'event' and row['verdict'] == '未達'
                  and row.get('date') and first.isoformat() <= row['date'] <= last.isoformat()
                  and not row.get('path') and not any(key in row for key in REVIEW_KEYS)
                  and re.search(r'第[二2]季|上半年', row.get('title') or '')
                  and re.search(r'財務報表|財報|財務報告|合併報表', row.get('title') or '')
                  and not re.search(r'召開|預計|更正|差異|114年', row.get('title') or ''))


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
    ir_batches, ir_unverifiable, ir_explained = check_ir_reconciliation(
        batches, log, load('scan-v2-ir-reconcile.jsonl'), checked)
    media_gaps = check_media_links(batches, log, load('scan-v2-media-links.jsonl'))
    for receipt in load('scan-r5-batches.jsonl'):
        verify_source(receipt, checked)
    swept, unreviewed = financial_sweep(log)
    if unreviewed:
        raise ValueError(f'self-settled notices without original review: {unreviewed}')
    r5 = [row['announcement_id'] for row in log if 'r5_financial_review' in row]
    if not set(r5) <= set(swept):
        raise ValueError(f'round-5 review outside the sweep rule: {sorted(set(r5) - set(swept))}')
    unopened = unopened_q2_reports(log)
    coverage = sweep_coverage(log, swept)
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
    print(f"財組同類自結主旨：{len(swept)} 列；有原件 {coverage['original']}、缺原件待查 "
          f"{coverage['pending_no_original']}（最早 {coverage['earliest_pending']}）、依主旨判未達 "
          f"{coverage['subject_rejected']}；第五輪取件 {len(r5)} 列")
    print(f'覆蓋限制：未開原件的 Q2 正式財報主旨 {len(unopened)} 列，最早 {unopened[0] if unopened else "無"}')
    print(f'法說原批次不可核對：{ir_unverifiable}/{ir_batches} 批；重查推算的列差解釋 {ir_explained} 列（非原批次對帳）')
    print(f'媒體缺口：{media_gaps} 筆')
    print(f'原件 SHA-256 通過：{len(checked)} 件')


if __name__ == '__main__':
    main()
