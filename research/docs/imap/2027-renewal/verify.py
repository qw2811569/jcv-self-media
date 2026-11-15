#!/usr/bin/env python3
"""唯讀核對 RS-29 盤點；不執行 P4 pipeline、不寫來源或共用索引。"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path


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
    parser.add_argument('--p4-root', type=Path, required=True)
    parser.add_argument('--calendar-root', type=Path, required=True)
    args = parser.parse_args()
    here = Path(__file__).resolve().parent
    data = json.loads((here / 'inventory.json').read_text())
    roots = {'JC-55': args.p4_root.resolve(), 'JC-54': args.calendar_root.resolve()}
    sources = {}
    for record in data['sourceFiles']:
        root = roots[record['rootLabel']]
        path = (root / record['path']).resolve()
        assert path.is_relative_to(root), 'reference outside source root'
        raw = path.read_bytes()
        assert len(raw) == record['bytes'] and digest(raw) == record['sha256'], 'source drift: ' + record['path']
        sources[record['path']] = raw
    rules = data['rules']
    assert len(rules) == len({(r['rubric'], r['pointer']) for r in rules}) == 107
    for version in {r['rubric'] for r in rules}:
        path = 'lecture/新手投資講座/industry-map/research/rubric/' + version + '.json'
        original = json.loads(sources[path])
        rows = [r for r in rules if r['rubric'] == version]
        assert set(rule_paths(original)) == {r['pointer'] for r in rows}, 'rule coverage gap'
        for row in rows:
            assert pointer(original, row['pointer']) == row['original'], 'rule value changed'
            assert row['decision'] in ['保留', '更新'] and row['reason'] and row['role']
    evidence = data['evidence']
    assert len(evidence) == len({(r['path'], r['pointer']) for r in evidence}) == 480
    counts = Counter()
    companies = set()
    for row in evidence:
        bundle = json.loads(sources[row['path']])
        obj = pointer(bundle, row['pointer'])
        raw = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
        assert digest(raw) == row['objectCanonicalSha256'], 'evidence object changed'
        assert obj['validUntil'] == row['validUntil'] == ('2026-12-31' if row['kind'] == 'catalyst' else '2026-11-14')
        direction = next(d for d in bundle['directions'] if d['id'] == row['directionId'])
        assert direction['representative'] == {'code': row['code'], 'name': row['name']}
        counts[(row['bundle'], row['code'])] += 1
        companies.add(row['code'])
    assert len(counts) == 80 and set(counts.values()) == {6} and len(companies) == 20
    document = (here / 'README.md').read_text()
    for row in rules:
        assert '`' + row['pointer'] + '`' in document
    for bundle, code in counts:
        tag = 'legacy' if bundle.endswith('legacy929') else bundle[-1]
        assert '`' + tag + '/' + code + '`' in document, 'company/version table gap'
    print('PASS: 107 rule items, 480 expiry records, 80 company/version rows, 20 companies')
    print('PASS: ' + str(len(data['sourceFiles'])) + ' source files retain their recorded exact byte hashes')
    print('NOT PROVEN: new filings/events, owner approval, 2027 engineering adoption or production publishing')


if __name__ == '__main__':
    main()
