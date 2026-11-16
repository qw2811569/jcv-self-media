#!/usr/bin/env python3
"""唯讀核對 RS-29 盤點；不執行 P4 pipeline、不寫來源或共用索引。"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import subprocess


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(value):
    return hashlib.sha256(value).hexdigest()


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
    args = parser.parse_args()
    here = Path(__file__).resolve().parent
    data = json.loads((here / 'inventory.json').read_text())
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
    if args.collection_root:
        for row in data['publicCollection']['pages']:
            raw = (args.collection_root / row['bodyPath']).read_bytes()
            require(digest(raw) == row['sha256'] and len(raw) == row['bytes'], 'public collection drift')
        print('PASS: 28 Assistant captured pages retain recorded rendering hashes; facts are separately qualified')
    print('PASS: 107 rule items, 480 expiry records, 80 company/version rows, 20 companies')
    print('PASS: ' + str(len(data['sourceFiles'])) + ' source files retain their recorded exact byte hashes')
    print('PASS: 11 JC55 dispositions; all company source and collection/review cutoff fields present')
    print('NOT PROVEN: new filings/events, owner approval, 2027 engineering adoption or production publishing')


if __name__ == '__main__':
    main()
