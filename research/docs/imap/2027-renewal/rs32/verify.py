#!/usr/bin/env python3
"""只讀核對 RS-32 初始包；明確區分候選格式／未知值／正式批准。"""
import argparse
import json
from pathlib import Path

from jsonschema import Draft202012Validator

from build_initial import HERE, ROOT, IDENTITY, IMAP, JUDGMENT_PATH, RUBRIC_PATH, P4_COMMIT, read_p4, sha


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load(directory, name):
    return json.loads((directory / name).read_text(encoding='utf-8'))


def local_validator(schema):
    # P4 的 $id 是相對識別；本機 jsonschema 舊版會誤拼接兩次而企圖上網。
    # 全部 $ref 均為本檔 fragment；只移除識別 metadata，驗證約束不變。
    return Draft202012Validator({k: v for k, v in schema.items() if k != '$id'})


def verify(repo, directory):
    manifest = load(directory, 'manifest.json')
    require(manifest['status'] == 'DRAFT_PENDING_EXTERNAL_COLLECTION_NOT_P4_INPUT', 'draft boundary changed')
    for record in manifest['sources']:
        require(record['commit'] == P4_COMMIT, 'P4 source commit mismatch')
        raw = read_p4(repo, record['path'])
        require(sha(raw) == record['sha256'] and len(raw) == record['bytes'], 'P4 pinned source drift')
    for record in manifest['rs29Sources']:
        raw = (ROOT / record['path']).read_bytes()
        require(sha(raw) == record['sha256'] and len(raw) == record['bytes'], 'RS-29 source drift')
    for record in manifest['files']:
        raw = (directory / record['path']).read_bytes()
        require(sha(raw) == record['sha256'] and len(raw) == record['bytes'], 'candidate bytes drift: ' + record['path'])
    sums = dict(line.split('  ', 1)[::-1] for line in (directory / 'SHA256SUMS').read_text().splitlines())
    require(set(sums) == {p.name for p in directory.glob('*.json')}, 'SHA list must cover all JSON')
    for name, expected in sums.items():
        require(sha((directory / name).read_bytes()) == expected, 'SHA list drift: ' + name)
    rubric = load(directory, 'rubric.json')
    judgment = load(directory, 'judgment-skeleton.json')
    original_r = json.loads(read_p4(repo, RUBRIC_PATH))
    original_j = json.loads(read_p4(repo, JUDGMENT_PATH))
    r_schema = json.loads(read_p4(repo, IMAP + 'schema/rubric-2027-q1.schema.json'))
    j_schema = json.loads(read_p4(repo, IMAP + 'schema/judgment-v2.schema.json'))
    errors_r = list(local_validator(r_schema).iter_errors(rubric))
    require(not errors_r, 'rubric fails P4 40628ac schema')
    require(rubric['ownerRuling'] == 'PENDING_OWNER_RULING', 'must not invent owner ruling')
    require(rubric['basedOn'] == original_r['basedOn'], 'historical provenance changed')
    require(rubric['derivedFrom'] == dict(version=original_r['version'], path=RUBRIC_PATH,
                                        sha256=sha(read_p4(repo, RUBRIC_PATH))), 'wrong rubric ancestor')
    for key in ('factorWeights', 'levels', 'catalyst', 'precision', 'seatRule', 'ties',
                'valuationBands', 'negativeValuationBands', 'totalRange', 'turnLevels'):
        require(rubric[key] == original_r[key], 'preserved rule changed: ' + key)
    r_diff = [dict(field=k, **{'from': original_r[k], 'to': rubric[k]})
              for k in original_r if original_r[k] != rubric[k]]
    require(load(directory, 'rubric-diff.json') == r_diff, 'rubric full from/to mismatch')
    require(judgment['bundleId'] != original_j['bundleId'] and judgment['bundleId'] == manifest['bundleId'], 'bundle id')
    require(judgment['rubricVersion'] == rubric['version'], 'rubric binding')
    require(judgment['basedOn'] == dict(kind='judgment-v2', path=JUDGMENT_PATH,
                                       sha256=sha(read_p4(repo, JUDGMENT_PATH))), 'wrong judgment ancestor')
    require(len(judgment['directions']) == len(original_j['directions']) == 20, 'direction count')
    codes = set()
    expected_diff = []
    for i, (old, new) in enumerate(zip(original_j['directions'], judgment['directions'])):
        codes.add(new['representative']['code'])
        require(all(old[k] == new[k] for k in IDENTITY), 'owner-only identity changed')
        require(new.get('legacy') == old.get('legacy'), 'legacy rewritten')
        require(new['valuation']['legacyBasis'] == old['valuation'].get('legacyBasis', ''), 'valuation history rewritten')
        require(new['valuation']['method'] == old['valuation']['method'], 'model routing branch changed')
        require(new['valuation']['validUntil'] is None and new['valuation']['comparable'] is None, 'unknown valuation fabricated')
        for factor in new['factors'].values():
            require(factor['level'] is None and factor['observedAt'] is None and factor['validUntil'] is None
                    and factor['gapStatus'] == 'pending' and factor['sources'] == [], 'old factor rolled forward')
        require(all(new['catalyst'][k] is None for k in ('event', 'dated', 'profitLink', 'validUntil'))
                and new['catalyst']['sources'] == [], 'Q4 flags rolled forward')
        require(new['headlineTemplate'] == '待補研究；收盤{close}，合理價{fairValue}，空間{upsidePct}', 'unapproved headline')
        expected_diff.append(dict(pointer=f'/directions/{i}', **{'from': old, 'to': new}))
    require(load(directory, 'directions-diff.json') == expected_diff, 'directions full from/to mismatch')
    sidecar = load(directory, 'field-evidence.json')
    expected_pointers = {f'/directions/{i}/{field}' for i in range(20)
                         for field in ('factors/轉', 'factors/缺', 'factors/漲', 'factors/財', 'valuation', 'catalyst')}
    require(len(sidecar['entries']) == 120 and {x['pointer'] for x in sidecar['entries']} == expected_pointers, 'field coverage')
    require(all(x['status'] == '待補' and x['observedAt'] is None and x['validUntil'] is None
                and x['sources'] == [] for x in sidecar['entries']), 'pending evidence fabricated')
    companies = load(directory, 'financial-inputs.json')['companies']
    require(len(companies) == 21 and {c['code'] for c in companies} == codes | {'2882'}, 'financial company coverage')
    financial_count = 0
    for company in companies:
        fields = company['fields']
        expected_metrics = {'netRevenue', 'netProfit', 'eps'} if company['code'] in ('2883', '2882') else {'operatingProfit', 'revenue', 'operatingMargin', 'eps'}
        for quarter in ('2026Q2', '2026Q3'):
            require({x['metric'] for x in fields if x['period'] == quarter and x['metric'] != 'bvps'} == expected_metrics, 'financial metric gap')
        if company['code'] in ('2883', '2882'):
            require(sum(x['metric'] == 'bvps' for x in fields) == 1, 'PB dependency gap')
        for field in fields:
            require(field['value'] is None and field['sources'] == [] and field['observedAt'] is None
                    and field['validUntil'] is None and field['status'] == '待補', 'financial number fabricated')
            financial_count += 1
    owner = load(directory, 'owner-only.json')
    require(owner['identityChanges'] == [] and {x['id'] for x in owner['items']} == {f'O{i}' for i in range(1, 7)}, 'owner-only scope')
    # 負件直接使用 P4 原 schema；不另寫寬鬆版讓骨架看起來可匯入。
    require(not list(local_validator(j_schema).iter_errors(original_j)), 'P4 historical positive schema control failed')
    errors_j = list(local_validator(j_schema).iter_errors(judgment))
    require(errors_j, 'unknown skeleton unexpectedly accepted as P4 input')
    # 正式批准欄不能混入 candidate，ownerRuling 只允許上述待件標記。
    for file in ('rubric.json', 'judgment-skeleton.json', 'owner-only.json'):
        value = load(directory, file)
        def walk(node):
            if isinstance(node, dict):
                require(not {'decidedAt', 'adopted', 'owner_words'} & node.keys(), 'approval field invented')
                for child in node.values():
                    walk(child)
            elif isinstance(node, list):
                for child in node:
                    walk(child)
        walk(value)
    print(json.dumps(dict(localIntegrity='PASS', rubricSchema='PASS_WITH_PENDING_OWNER_MARKER',
                          judgmentSchema='REJECTED_AS_EXPECTED_UNKNOWN_VALUES', judgmentSchemaErrors=len(errors_j),
                          directions=20, fieldEvidencePending=120, financialFieldsPending=financial_count,
                          financialCompanies=21, identityChanges=0, adoption='NOT_PROVEN',
                          externalEvidence='NOT_INCORPORATED_IN_INITIAL_PACKAGE'), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--p4-repo', type=Path, required=True)
    parser.add_argument('--directory', type=Path, default=HERE / 'bytes/2026-11-16-initial')
    args = parser.parse_args()
    verify(args.p4_repo, args.directory)
