#!/usr/bin/env python3
"""Rebuild the RS-52 research working table from fixed inputs."""

import argparse
import collections
import hashlib
import json
from pathlib import Path
import subprocess
import sys


HERE = Path(__file__).resolve().parent
IMAP = HERE.parents[1]
PORTABLE = HERE.parents[3] / 'improvement/portable'
sys.path.insert(0, str(PORTABLE))
from verification import classify_independence

RS32 = IMAP / '2027-renewal/rs32/bytes/2026-11-16-financial-pass1'
P4_COMMIT = 'f511e1cf84dcb1360edba8a1e38c10b6d1b5ae89'
P4_INPUTS = 'lecture/新手投資講座/industry-map/research'
OLD_FINANCIAL_DIR = 'lecture/新手投資講座/完整備課網站驗收/2026-09-20-R76/research/raw'
VALUATION_PROVENANCE = 'migration/industry-map/p2-value-provenance.json'
VALUATION_PROVENANCE_SHA = '791941a76c1e95e2f6dc1f5de5dfb9c700a325fbbc1fc8852e7a3bf4a23d2766'
JUDGMENT_PATH = f'{P4_INPUTS}/judgment/2026-10-09-c.json'
JUDGMENT_SHA = '52f78cfe2105177691e7e1c4b1fed60dd1893e2ed7bcca95fd253ca0ef6c4c9c'
RUBRIC_PATH = f'{P4_INPUTS}/rubric/2026-10-09-negval.json'
RUBRIC_SHA = 'a8dedafa389b69bcbd1ef42ac447cb53c6d47ad6c929b8d7f28a77dddd78e633'
FACTORS = {'轉', '缺', '漲'}
PE_FIELDS = {'valuation', 'valuation.eps'}
NANYA_MODEL = ('lecture/新手投資講座/industry-map/archive/legacy-929/'
               'q4-selection-20260917/proof-extension/r92-nanya-forward/scenario-results.json')
NANYA_MODEL_SHA = '4006ba67ee9d2dd90fba09160b7aa580e732c254d8c9fcb56c9b05db33a63b8c'


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def fixed(raw, sha, label):
    if digest(raw) != sha:
        raise ValueError(f'SHA-256 mismatch: {label}')
    return json.loads(raw)


def p4_file(repo, path):
    return subprocess.check_output(['git', '-C', str(repo), 'show', f'{P4_COMMIT}:{path}'])


def historical_sources(repo, codes):
    tree = set(subprocess.check_output([
        'git', '-C', str(repo), 'ls-tree', '-r', '--name-only', '-z', P4_COMMIT, '--', OLD_FINANCIAL_DIR,
    ]).decode().split('\0'))
    books = {}
    for code in codes:
        reports = []
        for quarter, period_end in ((1, '2026-03-31'), (2, '2026-06-30')):
            period = f'2026Q{quarter}'
            basename = f'mops-{code}-{period}.big5.html'
            paths = sorted(p for p in tree if p.endswith(f'/{basename}'))
            if not paths:
                raise ValueError(f'No historical report for {code} {period}')
            for path in paths:
                raw = p4_file(repo, path)
                rendered = raw.decode('big5', errors='replace')
                if (f'{code} {period} Financial report' not in rendered
                        or f'{period} Consolidated Financial Report' not in rendered):
                    raise ValueError(f'Historical file is not the matching consolidated report: {path}')
                reports.append({'path': path, 'sha256': digest(raw), 'period': period, 'periodEnd': period_end})
        books[code] = reports

    valuation = fixed(p4_file(repo, VALUATION_PROVENANCE), VALUATION_PROVENANCE_SHA, VALUATION_PROVENANCE)
    for path, sha in {(r['sourceFile'], r['sourceSha256']) for r in valuation['values']}:
        fixed(p4_file(repo, path), sha, path)
    return books, valuation['values']


def emit(data):
    return (json.dumps(data, ensure_ascii=False, indent=2) + '\n').encode()


def key(row):
    return row['directionId'], row['code'], row['field']


def replay_daily(population, batch):
    source = population['source']
    manifest_raw = (batch / 'manifest.json').read_bytes()
    manifest = fixed(manifest_raw, source['manifestSha256'], 'daily manifest')
    receipt = json.loads((batch / 'receipt.json').read_bytes())
    if receipt['manifestSha256'] != digest(manifest_raw):
        raise ValueError('Inbox receipt does not bind the daily manifest')
    canonical = {}
    daily_shas = []
    for entry in manifest['files']:
        if not entry['path'].startswith('daily/'):
            continue
        raw = (batch / 'events' / entry['path']).read_bytes()
        report = fixed(raw, entry['sha256'], entry['path'])
        if len(raw) != entry['bytes'] or report['asOfDate'] != source['asOfDate']:
            raise ValueError('Daily report length or date differs')
        rows = {}
        for index, issue in enumerate(report['issues']):
            if issue['code'] != 'expired_evidence':
                continue
            subject = issue['subject']
            item_key = subject['directionId'], subject['code'], issue['path']
            if item_key in rows:
                raise ValueError(f'Duplicate daily key: {item_key}')
            rows[item_key] = issue['validUntil'], issue['daysExpired'], f'/issues/{index}'
        if entry['sha256'] == source['sha256']:
            canonical = rows
            if f"events/{entry['path']}" != source['path']:
                raise ValueError('Original daily report locator differs')
        expected = {key(r): (r['oldValidUntil'], r['daysExpired']) for r in population['rows']}
        if {k: v[:2] for k, v in rows.items()} != expected:
            raise ValueError(f'Daily keys or validity differ: {entry["path"]}')
        daily_shas.append(entry['sha256'])
    expected = {
        key(r): (r['oldValidUntil'], r['daysExpired'], r['dailyPointer'])
        for r in population['rows']
    }
    counts = dict(collections.Counter(r['field'] for r in population['rows']))
    if (canonical != expected or sorted(daily_shas) != source['samePopulationDailySha256']
            or len(expected) != len(population['rows']) or len(expected) != population['candidateCount']
            or counts != population['countsByField']):
        raise ValueError('Candidate population does not reproduce the fixed report')

    intent_shas = []
    for entry in manifest['files']:
        if not entry['path'].startswith('adoption-intent/'):
            continue
        raw = (batch / 'events' / entry['path']).read_bytes()
        intent = fixed(raw, entry['sha256'], entry['path'])['input']
        old = fixed(intent['judgmentBytes'].encode(), JUDGMENT_SHA, 'intent judgment')
        fixed(intent['rubricBytes'].encode(), RUBRIC_SHA, 'intent rubric')
        if intent['runDate'] != source['asOfDate'] or intent['judgment'] != old:
            raise ValueError('Adoption intent is for a different judgment or run date')
        intent_shas.append(entry['sha256'])
    if len(intent_shas) != 4:
        raise ValueError('Expected four same-batch adoption intents')
    return sorted(intent_shas)


def financial_inputs(archive):
    inputs_path = RS32 / 'financial-inputs.json'
    inputs_sha = '9c8927ccc79119aeb066b1640241bcbaa1d78064d3afb75e4a6d1db233b5a224'
    book = fixed(inputs_path.read_bytes(), inputs_sha, inputs_path.name)
    receipt_path = archive / 'receipt.json'
    receipt_sha = '223aaa2ed4e8194a0801e817d5d8f3a3ae75d782ed770776922a5b40adb7d91c'
    receipt = fixed(receipt_path.read_bytes(), receipt_sha, receipt_path.name)
    captured = {item['id']: item for item in receipt['entries']}
    sources = {}
    facts = {}
    for company_no, company in enumerate(book['companies']):
        for field_no, field in enumerate(company['fields']):
            # A computed margin is not a new piece of publisher evidence.
            if field['metric'] == 'operatingMargin' or field['value'] is None:
                continue
            source, = field['sources']
            source_id, = field['collectionSeedIds']
            row = captured[source_id]
            if source_id not in sources:
                path = archive / row['renderedHtmlPath']
                wrapper = archive / row['bodyPath']
                if (digest(path.read_bytes()) != row['renderedHtmlSha256']
                        or digest(wrapper.read_bytes()) != row['wrapperSha256']):
                    raise ValueError(f'RS-32 archived original bytes differ: {source_id}')
                sources[source_id] = {
                    'publisher': '公開資訊觀測站',
                    'url': row['url'],
                    'archiveFile': row['renderedHtmlPath'],
                    'sha256': row['renderedHtmlSha256'],
                    'wrapperFile': row['bodyPath'],
                    'wrapperSha256': row['wrapperSha256'],
                    'period': row['period'],
                    'observedAt': source['observedAt'],
                    'publicationDate': source['publicationDate'],
                    'capturedAt': row['capturedAt'],
                    'validUntil': source['validUntil'],
                }
            if (source['url'] != row['url'] or source['renderedHtmlSha256'] != row['renderedHtmlSha256']
                    or source['wrapperSha256'] != row['wrapperSha256'] or field['entity'] != row['code']
                    or field['period'] != row['period']):
                raise ValueError(f'RS-32 financial input does not bind to capture: {source_id}')
            fact = {
                'sourceId': source_id,
                'fieldPointer': f'/companies/{company_no}/fields/{field_no}',
                'locator': source['locator'],
                'periodEnd': source['context']['end'],
                'period': field['period'],
                'metric': field['metric'],
                'value': field['value'],
                'unit': field['unit'],
            }
            facts.setdefault(company['code'], []).append(fact)
    return sources, facts, inputs_sha, receipt_sha


def old_field(direction, field):
    field_parts = field.split('.')
    value = direction
    for part in field_parts:
        value = value[part]
    parent = direction['valuation'] if field in PE_FIELDS else value
    claim = {k: v for k, v in value.items() if k != 'sources'}
    return claim, parent.get('sources', []), parent['validUntil']


def requirements(direction, row, requests, facts):
    code, field = row['code'], row['field']
    if field.startswith('factors.') and field.split('.')[1] in FACTORS:
        name = field.split('.')[1]
        requirement = requests[code][name]
        impact = {
            '轉': '舊資料不足以支撐現行轉型級別或相應分數。',
            '缺': '舊資料不足以支撐現行供給缺口級別或相應分數。',
            '漲': '舊資料不足以支撐現行漲價級別或相應分數。',
        }[name]
        return requirement, '查下一份公司公告或具名一手資料，依同規格、同期間及相同口徑核對。', impact, []
    if field == 'factors.財':
        if code == '2883':
            metric_names = {'netRevenue', 'netProfit'}
            requirement = '凱基金 2883 合併口徑 Q1／Q2 單季淨收益及本期淨利的重新查核、適用效期及有無更正。Q3 另等金控集團原表。'
        else:
            metric_names = {'operatingProfit'}
            requirement = '該公司 Q1／Q2 合併單季營業利益的重新查核、同期間財報更正及適用效期。'
        impact = '缺核實或效期時，現有財因子級別不能延用，新季度的級別要按適用規則另計。'
        step = '由獨立驗證者回讀已定位的 Q1／Q2 官方報表，核對重編、合併範圍和效期。Q3 只供各自適用的規則使用。'
        return requirement, step, impact, [f for f in facts if f['metric'] in metric_names]

    valuation = direction['valuation']
    if valuation['method'] == 'pb':
        requirement = '凱基金及國泰金同一期間財報的每股淨值，以及兩股同一交易日的收盤價和可比理由。'
        related = []
    elif valuation['method'] == 'none':
        requirement = '昇達科併購後歸母獲利、稀釋股數和 2027H1 假設的同窗估值底稿。'
        related = [f for f in facts if f['metric'] == 'eps']
    else:
        window = valuation['eps']['window']
        requirement = f'能重建 {window} 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。'
        if field == 'valuation':
            requirement += f' 倍數需重驗原依據「{valuation["multiple"]["sourceTier"]}」及窗口可比性。'
        related = [f for f in facts if f['metric'] == 'eps']
    step = '取得完整模型和官方財報，核對期間、股數及最新申報，再確認來源效期。'
    impact = '舊估值未能支撐現行目標價或上檔空間。'
    if field == 'valuation.eps':
        impact = '父估值的 EPS 分母未能支撐現行估值，不能用單季 EPS 直接代入。'
    return requirement, step, impact, related


def nanya_valuation_review(repo, record, facts):
    model = fixed(p4_file(repo, NANYA_MODEL), NANYA_MODEL_SHA, NANYA_MODEL)
    scenario_index, = [index for index, item in enumerate(model['scenarios']) if item['id'] == 'flat']
    assumption = model['scenarios'][scenario_index]['quarters'][0]
    revenue, = [f for f in facts if f['period'] == '2026Q3' and f['metric'] == 'revenue']
    if (assumption['quarter'] != '2026Q3' or model['unit'] != 'TWD thousand; shares thousand; ratios decimal'
            or assumption['consolidated_revenue'] != 91774905 or revenue['unit'] != 'TWD'
            or revenue['value'] != '95597010000'):
        raise ValueError('Nanya model/financial comparison does not reproduce the current finding')
    return {
        'disposition': 'withdraw',
        'latestOriginal': record['id'],
        'independentVerifier': record['independentVerification']['handle'],
        'dispositionReason': '舊持平情境的 Q3 合併營收輸入為 917.75 億元，Q3 核閱報表為 955.97 億元，官網簡報自結為 956.0 億元。當期引用應先撤出舊情境的數字，保留歷史試算供回查。',
        'comparison': {
            'priorSource': {'commit': P4_COMMIT, 'path': NANYA_MODEL, 'sha256': NANYA_MODEL_SHA,
                            'pointer': f'/scenarios/{scenario_index}/quarters/0/consolidated_revenue',
                            'value': '91774905000', 'unit': 'TWD'},
            'financialSourceFact': revenue,
            'independentScope': '官方簡報的自結營收及原件指紋；研究端回讀核閱報表與舊情境輸入。',
        },
    }


def verified_source(record, acquirer):
    verifier = record['independentVerification']
    if verifier['sha256'] != record['sha256']:
        raise ValueError('Independent retrieval receipt does not bind the original')
    independence, code = classify_independence(verifier, acquirer)
    if verifier['kind'] != 'agent' or independence != 'independent':
        raise ValueError(f'Source was not independently verified: {code}')
    return record


def source_update(record, level, reason, recheck, proposed_expiry):
    # The research recheck is this row's proposal. An earlier source limit wins.
    source_expiry = record['validUntil'] or proposed_expiry
    valid_until = min(proposed_expiry, source_expiry)
    if valid_until < record['observedAt']:
        raise ValueError('Source ended before observation')
    availability = f'原件已讀。逐筆提議 {proposed_expiry} 週二重驗，候選效期待簽核，遇更正或新具名原件提早重驗。'
    if source_expiry < proposed_expiry:
        availability += f' 來源先到期，須於 {source_expiry} 重驗。'
    value = {'level': level, 'reason': reason, 'observedAt': record['observedAt']}
    if level == 0.5:
        value['gapStatus'] = 'outlook'
    return {
        'disposition': 'update',
        'latestOriginal': record['id'],
        'independentVerifier': record['independentVerification']['handle'],
        'newValue': value,
        'validUntil': valid_until,
        'dispositionReason': reason,
        'requiredOriginal': None,
        'nextAction': recheck,
        'expectedAvailability': availability,
    }


def build(p4_repo, batch, archive, population_raw):
    population = json.loads(population_raw)
    intents = replay_daily(population, batch)
    judgment = fixed(p4_file(p4_repo, JUDGMENT_PATH), JUDGMENT_SHA, JUDGMENT_PATH)
    rubric = fixed(p4_file(p4_repo, RUBRIC_PATH), RUBRIC_SHA, RUBRIC_PATH)
    sources, facts, input_sha, archive_sha = financial_inputs(archive)
    requests = json.loads((HERE / 'factor-source-requests.json').read_bytes())
    fresh = json.loads((HERE / 'fresh-source-checks.json').read_bytes())
    fresh_records = {r['id']: r for r in fresh['records']}
    fresh_by_key = collections.defaultdict(list)
    for record in fresh['records']:
        for field in record['fields']:
            fresh_by_key[record['code'], field].append(record['id'])
    directions = {d['id']: (index, d) for index, d in enumerate(judgment['directions'])}
    old_financial, old_valuation = historical_sources(p4_repo, {r['code'] for r in population['rows']})
    nanya = verified_source(fresh_records['nanya-q3-operations'], fresh['acquirer'])
    nanya_withdrawal = nanya_valuation_review(p4_repo, nanya, facts['1303'])
    winbond = verified_source(fresh_records['winbond-q3-investor-conference'], fresh['acquirer'])
    source_updates = {
        ('1303', 'factors.轉'): source_update(
            nanya, 1,
            '公司 Q3 自結：電子材料營收占比由 52.6% 升至 58.1%，單季營業利益增加 84.2 億元；權益法投資收益另列。兩項已實現的結構變化支持轉因子 1。',
            '簡報為未經會計師查核自結，效期只到下一個擬排的週二研究重驗，回對正式財報可取得的相同分部口徑、公司補正及新揭露。',
            '2026-11-24',
        ),
        ('2344', 'factors.缺'): source_update(
            winbond, 0.5,
            '公司 Q3 法說稱高容量 NOR Flash 供給維持吃緊，營收與出貨占比創新高。具名客戶未交量或具體缺口仍缺，維持展望 0.5。',
            '市場與營運展望只用到擬排的下一個週二重驗，遇新的同容量交付量、訂單或交期就提前回查。',
            '2026-11-24',
        ),
        ('2344', 'factors.漲'): source_update(
            winbond, 0.5,
            '公司 Q3 法說預期高容量 NOR Flash 價格上行。原引用的 256Mb 以上漲幅 90–110% 不帶入，沒有同規格成交價幅度，維持展望 0.5。',
            '市場與營運展望只用到擬排的下一個週二重驗，遇同容量合約或公司更正，提前核實實際成交價。',
            '2026-11-24',
        ),
    }

    rows = []
    for row in population['rows']:
        index, direction = directions[row['directionId']]
        if direction['representative']['code'] != row['code']:
            raise ValueError(f'Old judgment representative mismatch: {key(row)}')
        claim, old_sources, validity = old_field(direction, row['field'])
        if validity != row['oldValidUntil']:
            raise ValueError(f'Old judgment validity mismatch: {key(row)}')
        required, action, effect, related = requirements(direction, row, requests, facts[row['code']])
        if row['code'] in ('2883', '6781', '2327') and row['field'] in {'factors.財', *PE_FIELDS}:
            next_check = '2026-11-24 先重查當期資料，2026-11-30 後回查 Q3 申報或補正，實際公告日未確認。'
        elif row['field'] == 'factors.財':
            next_check = 'Q1／Q2 原件可回查；擬在 2026-11-24 核其有無更正及新效期。RS-33 另走 Q2→Q3。'
        else:
            next_check = '原件公開日未定；排 2026-11-24 首次重查，並追下一份具名公告或法說。'
        field_pointer = row['field'].replace('.', '/')
        historical = []
        if row['field'] == 'factors.財':
            historical = old_financial[row['code']]
        if row['field'] in PE_FIELDS:
            historical = [
                item for item in old_valuation
                if item['code'] == row['code'] and item['field'].startswith(row['field'] + '.')
            ]
        assessment = {
            **row,
            'direction': direction['direction'],
            'company': direction['representative']['name'],
            'oldPointer': f'/directions/{index}/{field_pointer}',
            'oldClaim': claim,
            'oldSources': old_sources,
            'oldSourcesScope': 'parent_valuation' if row['field'] == 'valuation.eps' else 'field',
            'historicalSourceLocators': historical,
            'relatedSourceFacts': related,
            'freshCheckIds': fresh_by_key[row['code'], row['field']],
            'latestOriginal': None,
            'independentVerifier': None,
            'disposition': 'await_source',
            'dispositionReason': '等待該欄所缺原件或必要查核。',
            'requiredOriginal': required,
            'nextAction': action,
            'expectedAvailability': next_check,
            'impact': effect,
        }
        if row['code'] == '1303' and row['field'] in PE_FIELDS:
            assessment.update(nanya_withdrawal)
            assessment['impact'] = (
                '停止把舊情境分母當成目前可引用的 EPS。' if row['field'] == 'valuation.eps'
                else '停止引用舊情境推得的目標價或空間，等待重建模型。'
            )
        if (row['code'], row['field']) in source_updates:
            assessment.update(source_updates[row['code'], row['field']])
            assessment['impact'] = f"可供 P4 逐欄審查 {assessment['company']} 的當期因子。"
        rows.append(assessment)
    counts = collections.Counter(r['disposition'] for r in rows)
    return {
        'task': 'RS-52',
        'status': 'research_review_current_references',
        'candidateSha256': digest(population_raw),
        'sameBatchAdoptionIntentSha256': intents,
        'oldJudgment': {'commit': P4_COMMIT, 'path': JUDGMENT_PATH, 'sha256': JUDGMENT_SHA,
                        'bundleId': judgment['bundleId']},
        'oldRubric': {'commit': P4_COMMIT, 'path': RUBRIC_PATH, 'sha256': RUBRIC_SHA,
                      'version': rubric['version'], 'financialPeriods': rubric['financialFactor']['periods']},
        'historicalValuationProvenance': {'commit': P4_COMMIT, 'path': VALUATION_PROVENANCE,
                                          'sha256': VALUATION_PROVENANCE_SHA},
        'researchSources': {
            'rs32InputPath': str(RS32.relative_to(IMAP) / 'financial-inputs.json'),
            'rs32InputSha256': input_sha,
            'archiveReceiptSha256': archive_sha,
            'catalog': sources,
            'freshChecksPath': 'fresh-source-checks.json',
            'freshChecksSha256': digest((HERE / 'fresh-source-checks.json').read_bytes()),
            'freshAcquirer': fresh['acquirer'],
            'freshChecks': fresh_records,
        },
        'dispositionCounts': {disposition: counts[disposition] for disposition in ('update', 'withdraw', 'await_source')},
        'rows': rows,
    }


def disposition_table(review):
    rows = []
    for assessment in review['rows']:
        direction, code, field = key(assessment)
        row = {'directionId': direction, 'code': code, 'field': field,
               'disposition': assessment['disposition'], 'sources': []}
        followup = f"{assessment['nextAction']} {assessment['expectedAvailability']}"
        if assessment['requiredOriginal']:
            followup = f"RS 補 {assessment['requiredOriginal']} {followup}"
        row['notes'] = f"{assessment['dispositionReason']} {followup}"
        if assessment['latestOriginal']:
            evidence = review['researchSources']['freshChecks'][assessment['latestOriginal']]
            source = {
                'url': evidence['url'], 'sha256': evidence['sha256'],
                'retrievedAt': evidence['independentVerification']['retrievedAt'],
                'location': evidence['locator'], 'observedAt': evidence['observedAt'],
            }
            row['sources'].append(source)
        if row['disposition'] == 'update':
            row.update({'newValue': assessment['newValue'], 'validUntil': assessment['validUntil']})
            source['validUntil'] = evidence['validUntil'] or assessment['validUntil']
        rows.append(row)
    return {'schema': 'imap.expired-evidence-disposition/v1', 'dataClass': 'RS_REVIEW',
            'populationSha256': review['candidateSha256'], 'rows': rows}


def frame_facts(row, claim_id, original, capture_root):
    if row['code'] == '1303':
        measurements = [
            ('revenue-share', '電子材料單季營收占比', '%', '全公司合併營收', '58.1', []),
            ('operating-profit-delta', '電子材料單季營業利益較 Q2 變化', 'TWD 億元', 'n/a', '84.2', []),
        ]
    elif row['field'] == 'factors.漲':
        measurements = [('outlook-price', '高容量 NOR 同規格成交價漲幅', '%', '同規格上期成交價', None,
                         ['公司說明價格展望，沒有揭露 256Mb 同規格成交價幅度。'])]
    else:
        measurements = [('outlook-supply', '高容量 NOR 具名客戶未交量', '顆', 'n/a', None,
                         ['公司說明供給偏緊，沒有揭露具名客戶未交量。'])]
    source = {
        'origin_id': original['id'], 'source_tier': 'company', 'locator': original['url'],
        'sha256': original['sha256'], 'path': f"{capture_root}/{original['path']}",
        'published_at': original['publishedAt'], 'upstream_origin': None, 'access_status': 'read',
    }
    for suffix, metric, unit, denominator, value, missing in measurements:
        fact_id = f'{claim_id}-{suffix}'
        yield {
            'frame': 'F1', 'id': fact_id, 'claim_id': fact_id, 'statement': row['dispositionReason'],
            'entity': row['code'], 'metric': metric, 'unit': unit, 'denominator': denominator,
            'period': '2026Q3', 'as_of': '2026-09-30',
            'methodology': '公司 Q3 簡報直接披露；保留自結或展望的原口徑',
            'value': value, 'missing': missing, 'status': 'not-adopted', 'sources': [source],
        }


def frames(result):
    items = []
    ids = []
    for row in result['rows']:
        direction, code, field = key(row)
        field_id = {
            'factors.轉': 'turn',
            'factors.缺': 'shortage',
            'factors.漲': 'pricing',
            'factors.財': 'financial',
            'valuation': 'valuation',
            'valuation.eps': 'valuation-eps',
        }[field]
        claim_id = f'RS52-{direction}-{code}-{field_id}'
        if row['disposition'] == 'update':
            original = result['researchSources']['freshChecks'][row['latestOriginal']]
            items.extend(frame_facts(row, claim_id, original, '.tmp/rs52/sources'))
            continue
        ids.append(claim_id)
        items.append({
            'frame': 'F5',
            'id': f'B-{claim_id}',
            'requirement_id': claim_id,
            'affected_claims': [claim_id],
            'status': 'open',
            'resolved_by': None,
            'reason': row['requiredOriginal'],
            'trigger': row['nextAction'],
            'value': None,
        })
    return {'schema': 'rs.frame-batch/v1', 'batch_id': 'RS52-draft-gaps',
            'external_ids': ids, 'items': items}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--p4-repo', required=True, type=Path)
    parser.add_argument('--batch', required=True, type=Path)
    parser.add_argument('--financial-archive', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--frames-output', type=Path)
    parser.add_argument('--result-output', type=Path)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    result = build(args.p4_repo, args.batch, args.financial_archive,
                   (HERE / 'candidate-population.json').read_bytes())
    raw = emit(result)
    if args.check:
        if args.output.read_bytes() != raw:
            raise SystemExit('Working table differs from fixed source inputs')
    else:
        args.output.write_bytes(raw)
    if args.frames_output:
        frame_raw = emit(frames(result))
        if args.check:
            if args.frames_output.read_bytes() != frame_raw:
                raise SystemExit('Frames differ from the working table')
        else:
            args.frames_output.write_bytes(frame_raw)
    if args.result_output:
        result_raw = emit(disposition_table(result))
        if args.check:
            if args.result_output.read_bytes() != result_raw:
                raise SystemExit('Disposition file differs from the working table')
        else:
            args.result_output.write_bytes(result_raw)
    print(json.dumps({'sha256': digest(raw), 'rows': len(result['rows']),
                      'dispositions': result['dispositionCounts']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
