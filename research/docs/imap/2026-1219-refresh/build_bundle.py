#!/usr/bin/env python3
"""12/19 課堂版判斷包生成器（離線、決定性）。

只改 10/9-c 的三個方向（3231、3017、6213）的轉／缺／漲／財／估值；其他位元組原樣。
build：產判斷包、逐欄提案、核准檔草稿（status open，待本人簽）。
adopt：本人簽完後，用同一份內容把草稿轉成 adopted；沒有簽核文件與裁示編號就不產。
"""
import argparse
import copy
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
import hashlib
import json
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
BASE_SHA = '52f78cfe2105177691e7e1c4b1fed60dd1893e2ed7bcca95fd253ca0ef6c4c9c'
RUBRIC_SHA = 'a8dedafa389b69bcbd1ef42ac447cb53c6d47ad6c929b8d7f28a77dddd78e633'
RESEARCH = 'lecture/新手投資講座/industry-map/research/'
BASE_PATH = RESEARCH + 'judgment/2026-10-09-c.json'
RULING_ID = 'IMAP-R032'
RULING_SCOPE = 'evidence-refresh-20261219'
NAMES = {'3231': '緯創', '3017': '奇鋐', '6213': '聯茂'}
PENDING_DATE = '2026-12-12'


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load(name):
    return json.loads((HERE / name).read_text('utf-8'))


def dump(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf-8')


def fact(facts, ident, metric, start, end):
    return Decimal(facts[ident]['facts'][f'{metric}/{start}..{end}'])


def hundred_million(value):
    return format((value / Decimal(10**8)).quantize(Decimal('0.01'), ROUND_HALF_UP), 'f')


def percent(top, bottom):
    return format((top / bottom * 100).quantize(Decimal('0.01'), ROUND_HALF_UP), 'f')


def financial_factor(code, facts):
    """2026 rubric 的財：2026Q1 → 2026Q2 單季合併營業利益，Q2 較高才給 1。"""
    quarters = [(f'{code}-2026Q1', '2026-01-01', '2026-03-31'), (f'{code}-2026Q2', '2026-04-01', '2026-06-30')]
    profit, revenue = ([fact(facts, i, metric, s, e) for i, s, e in quarters] for metric in ('operatingProfit', 'revenue'))
    improved = profit[1] > profit[0]
    factor = {'level': 1 if improved else 0}
    if not improved:
        factor['gapStatus'] = 'opposing'
    factor['reason'] = (f'單季營業利益2026Q1 {hundred_million(profit[0])}億元、2026Q2 {hundred_million(profit[1])}億元；'
                        f'營益率{percent(profit[0], revenue[0])}%、{percent(profit[1], revenue[1])}%')
    factor['sources'] = [filing_source(code, '2026Q1', facts), filing_source(code, '2026Q2', facts)]
    return factor


def filing_source(code, period, facts):
    kind = '年度' if period.endswith('Q4') else period
    label = f'{NAMES[code]}{period[:4]}年度合併財報（MOPS）' if kind == '年度' else f'{NAMES[code]}{period}合併財報（MOPS）'
    return {'label': label, 'url': facts[f'{code}-{period}']['url']}


def deck_source(deck):
    return {'label': deck['label'], 'url': deck['url'], 'date': deck['meetingDate']}


def trailing_eps(code, facts, decks, spec):
    """2025Q4 單季（全年減前三季）＋2026 前三季累計；都是公司原申報的基本 EPS。"""
    q3 = f'{code}-2026Q3'
    prior, current = (fact(facts, q3, 'basicEps', f'{y}-01-01', f'{y}-09-30') for y in (2025, 2026))
    if spec['fullYearEpsFrom'] == 'deck':
        quote = next(q for q in decks[code]['quotes'] if q['page'] == 13 and q['text'].startswith('每股盈餘'))
        full = Decimal(quote['text'].split()[1])
    else:
        full = fact(facts, f'{code}-2025Q4', 'basicEps', '2025-01-01', '2025-12-31')
    fourth = full - prior
    singles = [fact(facts, f'{code}-2026Q{n}', 'basicEps', s, e) for n, s, e in
               ((1, '2026-01-01', '2026-03-31'), (2, '2026-04-01', '2026-06-30'), (3, '2026-07-01', '2026-09-30'))]
    return dict(total=fourth + current, fullYear=full, priorNine=prior, fourth=fourth, nine=current, singles=singles)


def valuation(old, code, facts, decks, spec, inputs):
    eps = trailing_eps(code, facts, decks, spec)
    new = copy.deepcopy(old)
    new['quality'] = spec['quality']
    new['validUntil'] = inputs['recheck']
    new['sources'] = ([deck_source(decks[code])] if spec['fullYearEpsFrom'] == 'deck' else [filing_source(code, '2025Q4', facts)]) + [
        filing_source(code, '2026Q3', facts),
        {'label': '2026-10-09-c判斷包的倍數', 'internalRef': BASE_PATH}]
    new['eps'] = {
        'value': format(eps['total'], 'f'), 'window': inputs['eps']['window'],
        'note': (f"已公布四季基本EPS：2025Q4 {eps['fourth']}（2025全年{eps['fullYear']}－前三季{eps['priorNine']}）＋2026前三季{eps['nine']}＝{eps['total']}元。"
                 f"各期以公司當期加權平均股數計，沒有換算成同一股數，也不是稀釋口徑；2026三個單季相加為{sum(eps['singles'])}元。"
                 '10/9原為2026下半年至2027上半年的模型預估，這次改為已公布實績，兩者不可直接相比。效期是重查點，不是原件寫的期限。'),
        'periodEnd': inputs['eps']['periodEnd'], 'dilution': 'basic'}
    new['multiple'] = {'value': spec['multiple'], 'sourceTier': spec['sourceTier']}
    return new


def build_judgment(base_raw, inputs, facts, decks):
    require(sha(base_raw) == BASE_SHA, 'base is not the adopted 2026-10-09-c')
    old = json.loads(base_raw)
    require(dump(old) == base_raw, 'base serialization is not reproducible')
    new = copy.deepcopy(old)
    new['bundleId'] = inputs['bundleId']
    new['basedOn'] = {'kind': 'judgment-v2', 'path': BASE_PATH, 'sha256': BASE_SHA}
    for row in new['directions']:
        code = row['representative']['code']
        spec = inputs['directions'].get(code)
        if not spec:
            continue
        cells = {'deck': deck_source(decks[code]), **inputs['news'][code]}
        for key in ('轉', '缺', '漲'):
            row['factors'][key] = {**{k: spec[key][k] for k in ('level', 'gapStatus', 'reason')},
                                   'sources': [copy.deepcopy(cells[s]) for s in spec[key]['sources']]}
        row['factors']['財'] = financial_factor(code, facts)
        for factor in row['factors'].values():
            factor.update(observedAt=inputs['observedAt'], validUntil=inputs['recheck'])
        row['valuation'] = valuation(row['valuation'], code, facts, decks, spec['估值'], inputs)
    return old, new


def changed_fields(before, after, prefix=''):
    """與正式機 approval-gate.mjs changedFields 同義：物件逐鍵、陣列整段比。"""
    if before == after:
        return []
    if not isinstance(before, dict) or not isinstance(after, dict):
        return [(prefix, before, after)]
    rows = []
    for key in sorted(set(before) | set(after)):
        path = f'{prefix}.{key}' if prefix else key
        rows += changed_fields(before[key], after[key], path) if key in before and key in after else [(path, before.get(key), after.get(key))]
    return rows


def build_proposals(old, new, status='open'):
    changes = []
    for before, after in zip(old['directions'], new['directions']):
        code = after['representative']['code']
        for field, source, target in changed_fields(before, after, f'directions[code={code}]'):
            changes.append({'schema': 'imap.proposal/v1', 'id': 'REFRESH1219-' + code + '-' + field.split('].', 1)[1],
                            'author': 'claude', 'requiredRole': 'owner', 'field': field, 'from': source, 'to': target,
                            'kind': 'evidence-refresh', 'status': status})
    return {'schema': 'imap.proposal/v1', 'id': 'REFRESH1219-' + new['bundleId'], 'author': 'claude', 'requiredRole': 'owner', 'changes': changes}


def build_approval(bundle_raw, proposals_raw, proposals, bundle_id, status='open', decided=PENDING_DATE, reviews=(), ruling=RULING_ID):
    return {
        'schema': 'imap.approval/v1', 'bundleSha256': sha(bundle_raw), 'role': 'owner',
        'scope': [c['field'] for c in proposals['changes']], 'proposalIds': [c['id'] for c in proposals['changes']],
        'status': status, 'validFrom': '2026-12-10', 'validUntil': '2026-12-31', 'decidedAt': decided,
        'ownerRulings': [{'id': ruling, 'scope': RULING_SCOPE}], 'reviews': list(reviews),
        'proposals': [{'path': RESEARCH + f'proposals/{bundle_id}.json', 'sha256': sha(proposals_raw)}], 'rubricSha256': RUBRIC_SHA}


def build_all(base_raw):
    inputs = load('judgment-inputs.json')
    facts = {row['id']: row for row in load('evidence/financial-facts.json')['originals']}
    decks = {row['code']: row for row in load('evidence/deck-readings.json')['decks']}
    old, new = build_judgment(base_raw, inputs, facts, decks)
    ident = inputs['bundleId']
    bundle_raw = dump(new)
    proposals = build_proposals(old, new)
    proposals_raw = dump(proposals)
    files = {f'judgment/{ident}.json': bundle_raw, f'proposals/{ident}.open.json': proposals_raw,
             f'approvals/{ident}.PENDING.json': dump(build_approval(bundle_raw, proposals_raw, proposals, ident))}
    files['SHA256SUMS'] = ''.join(f'{sha(raw)}  {name}\n' for name, raw in sorted(files.items())).encode('utf-8')
    return files


def write_files(root, files):
    for name, raw in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_bytes(raw)


def adopt(candidate, owner_review, migration_review, decided, ruling):
    """簽核後的正式檔。兩份審查文件都要寫明「結論：PASS」；本函式不代寫、不代簽。"""
    ident = load('judgment-inputs.json')['bundleId']
    require('2026-12-10' <= date.fromisoformat(decided).isoformat() <= '2026-12-31', 'decidedAt must be a signing day inside the approval window')
    for path, raw in (owner_review, migration_review):
        require(not path.startswith('/') and '..' not in path.split('/'), 'review path must stay inside the repo: ' + path)
        text = raw.decode('utf-8')
        require(re.search(r'結論[：:]\s*\*{0,2}PASS\b', text) and not re.search(r'結論[：:]\s*\*{0,2}FAIL\b', text), 'review not PASS: ' + path)
    bundle_raw = (candidate / f'judgment/{ident}.json').read_bytes()
    proposals = json.loads((candidate / f'proposals/{ident}.open.json').read_bytes())
    for change in proposals['changes']:
        change['status'] = 'adopted'
    proposals_raw = dump(proposals)
    reviews = [{'path': migration_review[0], 'sha256': sha(migration_review[1]), 'role': 'claude', 'scope': 'mechanical-migration', 'baseBundleSha256': BASE_SHA},
               {'path': owner_review[0], 'sha256': sha(owner_review[1]), 'role': 'owner', 'scope': [c['field'] for c in proposals['changes']]}]
    approval = build_approval(bundle_raw, proposals_raw, proposals, ident, 'adopted', decided, reviews, ruling)
    return {f'judgment/{ident}.json': bundle_raw, f'proposals/{ident}.json': proposals_raw, f'approvals/{ident}.json': dump(approval)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    make = commands.add_parser('build')
    make.add_argument('--base', type=Path, required=True, help='10/9-c 判斷包（SHA 固定）')
    make.add_argument('--output', type=Path, required=True)
    sign = commands.add_parser('adopt')
    sign.add_argument('--candidate', type=Path, default=HERE / 'bytes')
    sign.add_argument('--root', type=Path, required=True, help='P4 repo 根目錄，用來讀兩份審查文件')
    sign.add_argument('--owner-review', required=True)
    sign.add_argument('--migration-review', required=True)
    sign.add_argument('--decided-at', required=True)
    sign.add_argument('--ruling-id', required=True)
    sign.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.command == 'build':
        files = build_all(args.base.read_bytes())
    else:
        reviews = [(p, (args.root / p).read_bytes()) for p in (args.owner_review, args.migration_review)]
        files = adopt(args.candidate, *reviews, args.decided_at, args.ruling_id)
    write_files(args.output, files)
    print(json.dumps({name: sha(raw) for name, raw in files.items()}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
