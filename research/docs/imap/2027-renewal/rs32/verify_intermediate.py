#!/usr/bin/env python3
"""核對中間版 bytes；完整 P4 輸入檢查另以 --require-p4-input fail closed。"""
import argparse
from decimal import Decimal
import json
from pathlib import Path

from build_initial import HERE, ROOT, IDENTITY, IMAP, JUDGMENT_PATH, read_p4, sha
from extract_financial import INITIAL, BUNDLE_ID, build, load
from verify import local_validator
from verify_probe import require


def verify(repo, directory, roots=None):
    manifest = load(directory / 'manifest.json')
    require(manifest['status'] == 'INTERMEDIATE_CANDIDATE_NOT_ADOPTABLE', 'intermediate boundary changed')
    for row in manifest['sources']:
        raw = read_p4(repo, row['path'])
        require(sha(raw) == row['sha256'] and len(raw) == row['bytes'], 'P4 source drift')
    for row in manifest['rs29Sources']:
        require(sha((ROOT / row['path']).read_bytes()) == row['sha256'], 'RS-29 source drift')
    require(manifest['previousCandidateManifestSha256'] == sha((INITIAL / 'manifest.json').read_bytes()), 'initial package drift')
    sums = dict(line.split('  ', 1)[::-1] for line in (directory / 'SHA256SUMS').read_text().splitlines())
    require(set(sums) == {p.name for p in directory.glob('*.json')}, 'all JSON hashes required')
    for name, expected in sums.items():
        require(sha((directory / name).read_bytes()) == expected, 'SHA list drift: ' + name)
    require({x['path'] for x in manifest['files']} == set(sums) - {'manifest.json'}, 'manifest file coverage')
    for row in manifest['files']:
        raw = (directory / row['path']).read_bytes()
        require(sha(raw) == row['sha256'] and len(raw) == row['bytes'], 'manifest bytes drift')
    require((directory / 'rubric.json').read_bytes() == (INITIAL / 'rubric.json').read_bytes(), 'rubric bytes changed')
    rubric = load(directory / 'rubric.json')
    r_schema = json.loads(read_p4(repo, IMAP + 'schema/rubric-2027-q1.schema.json'))
    require(not list(local_validator(r_schema).iter_errors(rubric)), 'P4 rubric contract failure')
    require(rubric['ownerRuling'] == 'PENDING_OWNER_RULING', 'owner ruling invented')
    judgment = load(directory / 'judgment-skeleton.json')
    original = json.loads(read_p4(repo, JUDGMENT_PATH))
    initial_j = load(INITIAL / 'judgment-skeleton.json')
    require(judgment['bundleId'] == BUNDLE_ID == manifest['bundleId'], 'new bundle identity')
    require(judgment['basedOn'] == initial_j['basedOn'] and judgment['rubricVersion'] == rubric['version'], 'judgment binding')
    require(len(judgment['directions']) == len(original['directions']) == 20, 'direction count')
    companies = load(directory / 'financial-inputs.json')['companies']
    require(len(companies) == 21 and len({c['code'] for c in companies}) == 21, 'financial company count')
    fields = [f for c in companies for f in c['fields']]
    require(len(fields) == len({(f['entity'], f['period'], f['metric']) for f in fields}) == 166, 'financial field coverage')
    extracted, pending = [], []
    for field in fields:
        if field['value'] is None:
            pending.append((field['entity'], field['period'], field['metric']))
            require(field['sources'] == [] and field['observedAt'] is None, 'missing source fabricated')
        else:
            extracted.append(field)
            require(field['sources'] and field['observedAt'] == manifest['observedAt'], 'value lacks source/observation')
            for source in field['sources']:
                require(source['url'].startswith('https://mopsov.twse.com.tw/') and source['observedAt'] == field['observedAt']
                        and len(source['wrapperSha256']) == len(source['renderedHtmlSha256']) == 64, 'numeric source binding')
        require(field['validUntil'] is None, 'source expiry must remain pending')
    expected_pending = {(code, '2026Q3', metric) for code in ('2883', '2882') for metric in ('netRevenue', 'netProfit', 'eps', 'bvps')}
    require(set(pending) == expected_pending and len(extracted) == 158, 'unexpected missing inputs')
    proposed = 0
    for i, (old, initial, new) in enumerate(zip(original['directions'], initial_j['directions'], judgment['directions'])):
        require(all(new[k] == old[k] for k in IDENTITY), 'owner-only identity changed')
        require(new['legacy'] == initial['legacy'] and new['valuation'] == initial['valuation']
                and new['catalyst'] == initial['catalyst'], 'legacy/valuation/catalyst was rolled forward')
        require(all(new['factors'][k] == initial['factors'][k] for k in ('轉', '缺', '漲')), 'other factors rolled forward')
        code = new['representative']['code']
        factor = new['factors']['財']
        if code == '2883':
            require(factor['level'] is None and factor['gapStatus'] == 'pending', 'missing financial Q3 scored')
        else:
            amounts = {f['period']: Decimal(f['value']) for f in fields if f['entity'] == code and f['metric'] == 'operatingProfit'}
            expected_level = int(amounts['2026Q3'] > amounts['2026Q2'])
            require(factor['level'] == expected_level and factor['observedAt'] == manifest['observedAt'] and len(factor['sources']) == 2, 'financial comparison/source mismatch')
            require(('gapStatus' not in factor) if expected_level == 1 else factor.get('gapStatus') == 'opposing', 'gapStatus contract')
            proposed += 1
        require(factor['validUntil'] is None, 'unproven factor validity')
    expected_diff = [dict(pointer=f'/directions/{i}', **{'from': old, 'to': new}) for i, (old, new) in enumerate(zip(original['directions'], judgment['directions']))]
    require(load(directory / 'directions-diff.json') == expected_diff, 'full directions from/to mismatch')
    readings = load(directory / 'collection-readings.json')
    require(len(readings['pages']) == 71 and readings['counts'] == manifest['counts'], 'collection coverage/count drift')
    missing_pages = {r['code'] for r in readings['pages'] if r['readingStatus'] == 'file-not-found-response-not-proof-of-nonpublication'}
    require(missing_pages == {'2883', '2882'}, 'missing-page disposition')
    require(load(directory / 'owner-only.json') == load(INITIAL / 'owner-only.json'), 'owner-only decisions changed')
    rebuilt = 'NOT_RUN'
    if roots:
        payload, expected_metadata = build(*roots, manifest['observedAt'])
        require(all(load(directory / name) == value for name, value in payload.items()), 'rebuild differs from captured originals')
        require({k: v for k, v in manifest.items() if k != 'files'} == expected_metadata, 'rebuild manifest differs')
        rebuilt = 'MATCH_REAL_CAPTURES'
    j_schema = json.loads(read_p4(repo, IMAP + 'schema/judgment-v2.schema.json'))
    schema_errors = list(local_validator(j_schema).iter_errors(judgment))
    print(json.dumps(dict(intermediateIntegrity='PASS', sourceRebuild=rebuilt, rubricSchema='PASS_PENDING_OWNER',
        p4JudgmentInput='REJECTED_PENDING_FIELDS' if schema_errors else 'SCHEMA_ONLY_PASS',
        p4JudgmentSchemaErrors=len(schema_errors), financialReportsChecked=40, numericFieldsExtracted=len(extracted),
        numericFieldsPending=len(pending), proposedFinancialFactors=proposed, financialFactorsPending=1,
        allValidityDates='PENDING', adoption='NOT_PROVEN'), ensure_ascii=False, indent=2))
    return len(schema_errors)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--p4-repo', type=Path, required=True)
    parser.add_argument('--directory', type=Path, default=HERE / 'bytes/2026-11-16-financial-pass1')
    parser.add_argument('--financial-root', type=Path)
    parser.add_argument('--company-root', type=Path)
    parser.add_argument('--ir-root', type=Path)
    parser.add_argument('--require-p4-input', action='store_true')
    args = parser.parse_args()
    roots = (args.financial_root, args.company_root, args.ir_root)
    if any(roots) and not all(roots):
        parser.error('all three collection roots required for source rebuild')
    errors = verify(args.p4_repo, args.directory, roots if all(roots) else None)
    if args.require_p4_input and errors:
        raise SystemExit(2)
