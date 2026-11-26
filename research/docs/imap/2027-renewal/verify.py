#!/usr/bin/env python3
"""唯讀核對 RS-29 盤點；不執行 P4 pipeline、不寫來源或共用索引。"""
import argparse
import base64
from collections import Counter
from datetime import date, timedelta
import hashlib
import json
from pathlib import Path
import re
import subprocess


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(value):
    return hashlib.sha256(value).hexdigest()


def check_source_anchor(repo, commit):
    refs = subprocess.check_output(['git', '-C', str(repo), 'for-each-ref', '--contains', commit, '--format=%(refname)'], text=True)
    require(refs.strip(), 'source commit has no retained ref: ' + commit)


def pointer(value, path):
    for key in path.lstrip('/').split('/'):
        key = key.replace('~1', '/').replace('~0', '~')
        value = value[int(key)] if isinstance(value, list) else value[key]
    return value


def rule_paths(value, path=''):
    if isinstance(value, dict) and path not in ['/basedOn', '/derivedFrom']:
        for key, child in value.items():
            yield from rule_paths(child, path + '/' + key.replace('~', '~0').replace('/', '~1'))
    else:
        yield path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--p4-repo', type=Path, required=True, help='從sourceHeads固定commit讀取，不需舊工作樹')
    parser.add_argument('--collection-root', type=Path, help='選填：回驗Assistant收集的原Markdown')
    parser.add_argument('--legal-root', type=Path, help='選填：法源搜尋及證交法36收據目錄')
    parser.add_argument('--legal-primary-root', type=Path, help='選填：補充官方條文收據目錄')
    parser.add_argument('--capital-root', type=Path, help='選填：Moli JSON包裝原檔目錄')
    args = parser.parse_args()
    here = Path(__file__).resolve().parent
    data = json.loads((here / 'inventory.json').read_text())
    for commit in set(data['sourceHeads'].values()):
        check_source_anchor(args.p4_repo, commit)
    sources = {}
    for record in data['sourceFiles']:
        label = record['rootLabel']
        raw = subprocess.check_output(['git', '-C', str(args.p4_repo), 'show', data['sourceHeads'][label] + ':' + record['path']])
        require(len(raw) == record['bytes'] and digest(raw) == record['sha256'], 'source drift: ' + record['path'])
        sources[(label, record['path'])] = raw
    rules = data['rules']
    require(len(rules) == len({(r['rubric'], r['pointer']) for r in rules}) == 107, 'rule count/uniqueness')
    for version in {r['rubric'] for r in rules}:
        path = 'lecture/新手投資講座/industry-map/research/rubric/' + version + '.json'
        original = json.loads(sources[('JC-55', path)])
        rows = [r for r in rules if r['rubric'] == version]
        require(set(rule_paths(original)) == {r['pointer'] for r in rows}, 'rule coverage gap')
        for row in rows:
            require(pointer(original, row['pointer']) == row['original'], 'rule value changed')
            require(row['decision'] in ['保留', '更新'] and row['reason'] and row['role'], 'rule disposition missing')
    evidence = data['evidence']
    require(len(evidence) == len({(r['path'], r['pointer']) for r in evidence}) == 480, 'evidence coverage')
    counts = Counter()
    companies = set()
    for row in evidence:
        bundle = json.loads(sources[('JC-55', row['path'])])
        require(bundle['bundleId'] == row['bundle'], 'bundle label mismatch')
        obj = pointer(bundle, row['pointer'])
        raw = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
        require(digest(raw) == row['objectCanonicalSha256'], 'evidence object changed')
        require(obj['validUntil'] == row['validUntil'] == ('2026-12-31' if row['kind'] == 'catalyst' else '2026-11-14'), 'expiry mismatch')
        direction = next(d for d in bundle['directions'] if d['id'] == row['directionId'])
        require(direction['representative'] == {'code': row['code'], 'name': row['name']}, 'company identity mismatch')
        counts[(row['bundle'], row['code'])] += 1
        companies.add(row['code'])
    require(len(counts) == 80 and set(counts.values()) == {6} and len(companies) == 20, 'company/version coverage')
    document = (here / 'README.md').read_text()
    for row in rules:
        require('`' + row['pointer'] + '`' in document, 'rule table gap')
    for bundle, code in counts:
        tag = 'legacy' if bundle.endswith('legacy929') else bundle[-1]
        require('`' + tag + '/' + code + '`' in document, 'company/version table gap')
    dispositions = data['jc55Dispositions']
    require(len(dispositions) == 11 and len({r['proposalId'] for r in dispositions}) == 11, 'JC55 disposition count')
    for row in dispositions:
        require(row['proposalId'] in document and row['sourceSha256'] in document and row['rsDisposition'], 'JC55 table gap')
    require({r['code'] for r in data['companies']} == companies, 'company source/deadline coverage')
    for row in data['companies']:
        require(row['officialSources'] and row['collectionCutoff'] and row['reviewCutoff'] and row['finalUseCutoff'] and row['recheckTrigger'], 'company sources or deadlines missing')
    legal = data['legalSources']
    require({row['id'] for row in legal} == {'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'}, 'official legal basis gap')
    legal_pages = {row['id']: row for group in data['legalCollections'] for row in group['pages']}
    for row in legal:
        page = legal_pages[row['pageId']]
        require(row['url'] == page['url'] and row['renderedSha256'] == page['sha256']
                and page['readingStatus'] == 'official-article-read', 'legal source binding mismatch')
    for group, root in zip(data['legalCollections'], [args.legal_root, args.legal_primary_root]):
        if root:
            for row in group['pages']:
                raw = (root / row['bodyPath']).read_bytes()
                require(digest(raw) == row['sha256'] and len(raw) == row['bytes'], 'legal capture drift')
                terms = {
                    'law-securities-36': ['三個月', '四十五日'],
                    'law-special-cases': ['一百億元', '七十五日', '第二季終了後二個月'],
                    'law-foreign-165-1': ['其股票未在國外證券交易所交易者', '除主管機關另有規定外', '第三十五條至第四十三條之八'],
                    'law-fhc-report': ['證券交易法（以下簡稱本法）', '第三十一條自一百十五會計年度第二季施行'],
                    'law-fhc-act': ['已符合證券交易法第三十六條規定者'],
                    'law-procedure-48': ['星期六', '次星期一上午'],
                    'law-twse-filing': ['年度自結財務資訊電子檔', '七十五日'],
                }.get(row['id'], [])
                normalized = re.sub(r'\s+', '', raw.decode('utf-8'))
                require(all(term in normalized for term in terms), 'legal key clause missing: ' + row['id'])
    require('capitalCollection' in data, 'official paid-capital snapshot missing; company annual deadline not complete')
    capital = {row['code']: row for row in data['capitalCollection']['selectedCompanies']}
    require(set(capital) == companies | {'2882'}, 'company/peer capital coverage gap')
    if args.capital_root:
        read_codes = set()
        for source in data['capitalCollection']['sourceFiles']:
            wrapper_bytes = (args.capital_root / source['wrapperPath']).read_bytes()
            require(digest(wrapper_bytes) == source['wrapperSha256'] and len(wrapper_bytes) == source['wrapperBytes'], 'capital wrapper drift')
            wrapper = json.loads(wrapper_bytes)
            require(wrapper['status'] == 200 and wrapper['final_url'] == source['finalUrl'], 'capital HTTP/source mismatch')
            raw = base64.b64decode(wrapper['body_base64'], validate=True)
            require(digest(raw) == source['rawBodySha256'] and len(raw) == source['rawBodyBytes'], 'capital raw body drift')
            rows = json.loads(raw)
            require(len(rows) == source['datasetRows'], 'capital dataset row count mismatch')
            for record in rows:
                code = str(record[source['codeField']]).strip()
                if code not in capital:
                    continue
                require(code not in read_codes, 'duplicate official company code')
                read_codes.add(code)
                selected = capital[code]
                value = record[source['capitalField']]
                require(selected['sourceId'] == source['id'] and selected['sourceCapitalValue'] == value
                        and selected['paidCapitalTwd'] == int(str(value).replace(',', '').strip())
                        and selected['companyName'] == record[source['nameField']]
                        and selected['sourceDateValue'] == record[source['dateField']], 'capital selected-field mismatch')
        require(read_codes == set(capital), 'official capital coverage incomplete')
    all_companies = data['companies'] + data['peerDependencies']
    require(len(all_companies) == 21, 'company/peer count mismatch')
    annual_75 = (date(2026, 12, 31) + timedelta(days=75)).isoformat()
    q1_base = date(2027, 3, 31) + timedelta(days=45)
    require(q1_base.weekday() == 5, 'Q1 holiday premise changed')
    q1_deadline = (q1_base + timedelta(days=2)).isoformat()
    for row in all_companies:
        amount = capital[row['code']]['paidCapitalTwd']
        require(isinstance(amount, int) and amount > 0 and row['paidCapitalTwd'] == amount, 'paid-capital binding mismatch')
        require(row['annualDeadline'] == (annual_75 if amount >= 10000000000 else '2027-03-31'), 'annual deadline formula mismatch')
        require(row['q1BaseDeadline'] == q1_base.isoformat() and row['q1Deadline'] == q1_deadline
                and '上午' in row['q1DeadlineTime'], 'Q1 deadline formula mismatch')
    lines = document.splitlines()
    start = next(i for i, line in enumerate(lines) if line.startswith('| 公司／適用類別 |'))
    table = {}
    for line in lines[start + 2:]:
        if not line.startswith('|'):
            break
        cells = [cell.strip() for cell in line.strip('|').split('|')]
        code = cells[0].split()[0]
        require(code not in table, 'duplicate company deadline row')
        table[code] = cells
    require(set(table) == set(capital), 'README deadline company coverage mismatch')
    for row in all_companies:
        cells = table[row['code']]
        require(f"{row['paidCapitalTwd']:,}" in cells[1] and row['annualDeadline'] in cells[2]
                and row['q1BaseDeadline'] in cells[3] and row['q1Deadline'] in cells[3]
                and '上午' in cells[3], 'README deadline table differs from inventory: ' + row['code'])
    if args.collection_root:
        for row in data['publicCollection']['pages']:
            raw = (args.collection_root / row['bodyPath']).read_bytes()
            require(digest(raw) == row['sha256'] and len(raw) == row['bytes'], 'public collection drift')
        print('PASS: 28 Assistant captured pages retain recorded rendering hashes; facts are separately qualified')
    print('PASS: 107 rule items, 480 expiry records, 80 company/version rows, 20 companies')
    print('PASS: ' + str(len(data['sourceFiles'])) + ' source files retain their recorded exact byte hashes')
    print('PASS: 11 JC55 dispositions; all company source and collection/review cutoff fields present')
    print('PASS: all source anchors retain refs; README 21-company deadline table matches inventory')
    print('PASS: 7 official legal sources; 21 company/peer annual and Q1 deadline formulas (actual dates remain unknown)')
    if args.capital_root:
        print('PASS: 2 HTTP-200 JSON wrappers and decoded raw bodies; all 21 official company capital fields matched')
    print('NOT PROVEN: new filings/events, owner approval, 2027 engineering adoption or production publishing')


if __name__ == '__main__':
    main()
