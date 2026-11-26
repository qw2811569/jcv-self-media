#!/usr/bin/env python3
"""建立 RS-32 未取證骨架；只讀 P4 固定 commit，不覆寫任何既有輸出。"""
import argparse
import copy
import hashlib
import json
from pathlib import Path
import subprocess
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
P4_COMMIT = '40628ac954ebaa8eb59998205f5b9aa6d8d666a8'
IMAP = 'lecture/新手投資講座/industry-map/'
RUBRIC_PATH = IMAP + 'research/rubric/2026-10-09-negval.json'
JUDGMENT_PATH = IMAP + 'research/judgment/2026-10-09-c.json'
VERSION = '2027-01-04-negval-q1-candidate'
BUNDLE = '2026-11-16-rs32-2027q1-draft-01'
IDENTITY = ('id', 'direction', 'status', 'representative', 'members')


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def read_p4(repo, path):
    return subprocess.check_output(['git', '-C', str(repo), 'show', P4_COMMIT + ':' + path])


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def pending_value(entity, metric, unit, period, source_ids):
    return dict(entity=entity, metric=metric, unit=unit, denominator='見原件口徑，待補',
                period=period, methodology='待補：先讀原件單季欄；累計須列原值及還原式',
                value=None, sources=[], observedAt=None, validUntil=None,
                validUntilReason='待核來源效期／具名事件／最早重驗點，不預填季底',
                status='待補', collectionSeedIds=source_ids)


def make_seeds(companies, old_seeds):
    seeds = []
    for company in companies:
        code = company['code']
        for quarter in (1, 2, 3):
            # 公開財報查詢入口候選；回件仍須核公司、年度、季度、合併範圍及表頭。
            url = 'https://mopsov.twse.com.tw/server-java/t164sb01?' + urlencode(
                dict(step=1, CO_ID=code, SYEAR=2026, SSEASON=quarter, REPORT_ID='C'))
            seeds.append(dict(id=f'financial-{code}-2026Q{quarter}', group='financial',
                              code=code, period=f'2026Q{quarter}', url=url, dump='json',
                              status='unverified-query-entry-not-evidence'))
        seeds.append(dict(id=f'company-{code}', group='company', code=code, dump='json',
                          url=f'https://wwwc.twse.com.tw/IIH2/zh/company/information.html?code={code}',
                          status='lookup-only-not-evidence'))
        # 舊表單只作入口候選；未知日期不推估，0 bytes／空殼不等於未公告。
        for month in ('01', '02', '03'):
            seeds.append(dict(id=f'calendar-{code}-116{month}', group='calendar', code=code,
                              dump='json', status='unverified-query-entry-not-evidence',
                              url='https://mops.twse.com.tw/mops/web/t100sb02_1?' + urlencode(
                                  dict(firstin='true', step=1, TYPEK='all', co_id=code, year=116, month=month))))
    for seed in old_seeds:
        if seed['group'] == 'companies' and not seed['id'].startswith('company-'):
            seeds.append(dict(seed, group='ir', dump='json', status='lookup-only-not-evidence'))
    return seeds


def build(repo, output):
    original_r = read_p4(repo, RUBRIC_PATH)
    original_j = read_p4(repo, JUDGMENT_PATH)
    if sha(original_r) != 'a8dedafa389b69bcbd1ef42ac447cb53c6d47ad6c929b8d7f28a77dddd78e633':
        raise ValueError('original negval bytes mismatch')
    if sha(original_j) != '52f78cfe2105177691e7e1c4b1fed60dd1893e2ed7bcca95fd253ca0ef6c4c9c':
        raise ValueError('historical judgment bytes mismatch')
    old_r, old_j = json.loads(original_r), json.loads(original_j)
    inventory = json.loads((HERE.parent / 'inventory.json').read_text(encoding='utf-8'))
    old_seeds = json.loads((HERE.parent / 'collection-seeds.json').read_text(encoding='utf-8'))
    r = copy.deepcopy(old_r)
    replacements = {
        'version': VERSION,
        'valuation.basis': '每日以評估日之當日收盤計算；EPS、BVPS、倍數與可比狀態只取有效且已採用的新判斷包。歷史重現仍讀原規則與原 bytes。',
        'financialFactor.nonFinancial': '一般公司比較2026Q2與2026Q3單季同口徑營業利益：2026Q3金額高於2026Q2即為本業改善；營益率與EPS須另行揭露，不作為得分必要條件。',
        'financialFactor.financial': '金融業比較2026Q2與2026Q3單季同口徑淨收益與本期淨利；兩者2026Q3均高於2026Q2才算獲利改善，不套用一般公司的營業利益口徑。',
        'financialFactor.periods.from': '2026Q2',
        'financialFactor.periods.to': '2026Q3',
        'catalystQuarter': '2027Q1',
        'majorGaps': ['缺同窗估值', '缺2027Q1事件', '基準估值低於現價', '估值空間不足10%'],
        'effectiveFrom': '2027-01-04', 'effectiveTo': '2027-03-31',
        'derivedFrom': dict(version=old_r['version'], path=RUBRIC_PATH, sha256=sha(original_r)),
        'ownerRuling': 'PENDING_OWNER_RULING',
    }
    changes = []
    for index, (field, value) in enumerate(replacements.items(), 1):
        target = r
        for part in field.split('.')[:-1]:
            target = target[part]
        key = field.split('.')[-1]
        changes.append(dict(proposal=f'N{index:02d}', field=field,
                            **{'from': copy.deepcopy(target[key]), 'to': value},
                            reason='RS-29 候選；未批准，須本人新裁示'))
        target[key] = value
    changes.append(dict(proposal='N13', field='changesFromPrevious',
                        reason='本清單取代舊歷史清單；自身 from/to 見 rubric-diff.json，避免自我遞迴'))
    r['changesFromPrevious'] = changes
    j = dict(schema='imap.judgment/v2', bundleId=BUNDLE, rubricVersion=VERSION,
             basedOn=dict(kind='judgment-v2', path=JUDGMENT_PATH, sha256=sha(original_j)), directions=[])
    provenance = []
    for i, old in enumerate(old_j['directions']):
        direction = {key: copy.deepcopy(old[key]) for key in IDENTITY}
        code = old['representative']['code']
        factors = {key: dict(level=None, gapStatus='pending', reason='待補：須新原件，不沿用舊等級',
                            sources=[], observedAt=None, validUntil=None) for key in ('轉', '缺', '漲', '財')}
        v = dict(method=old['valuation']['method'], comparable=None, quality=None, sources=[],
                 validUntil=None, legacyBasis=old['valuation'].get('legacyBasis', ''))
        if v['method'] in ('pe', 'conditional'):
            v.update(eps=dict(value=None, window='待補', periodEnd=None),
                     multiple=dict(value=None, sourceTier='待補'))
            if v['method'] == 'conditional':
                v['scenario'] = dict(name='待補：不平移舊情境', assumptions=['待補'])
        elif v['method'] == 'pb':
            v.update(bvps=dict(value=None, periodEnd=None),
                     pb=dict(mode='peer-same-day', peer=copy.deepcopy(old['valuation']['pb']['peer']),
                             peerBvps=dict(value=None, periodEnd=None)))
        else:
            v['reason'] = '待補：沿原 method=none 留空，不臨造 EPS／BVPS'
        direction.update(factors=factors, valuation=v,
                         catalyst=dict(event=None, dated=None, profitLink=None,
                                       reason='待補：2027Q1 具名事件／日期／獲利連結各自查證', sources=[], validUntil=None),
                         headlineTemplate='待補研究；收盤{close}，合理價{fairValue}，空間{upsidePct}')
        if 'legacy' in old:
            direction['legacy'] = copy.deepcopy(old['legacy'])
        j['directions'].append(direction)
        for scope in ('factors/轉', 'factors/缺', 'factors/漲', 'factors/財', 'valuation', 'catalyst'):
            provenance.append(dict(code=code, pointer=f'/directions/{i}/{scope}', status='待補',
                                   sources=[], observedAt=None, validUntil=None,
                                   validUntilReason='待取原件與最早重驗點；非 rubric 季底自動展延',
                                   collectionSeedIds=[f'financial-{code}-2026Q2', f'financial-{code}-2026Q3']
                                   if scope == 'factors/財' else [f'company-{code}']))
    financial = []
    companies = inventory['companies'] + [dict(code='2882', name='國泰金', role='PB依賴；不新增方向')]
    for company in companies:
        code = company['code']
        metrics = [('netRevenue', '淨收益'), ('netProfit', '本期淨利')] if code in ('2883', '2882') else [('operatingProfit', '營業利益'), ('revenue', '營業收入'), ('operatingMargin', '營業利益率')]
        metrics += [('eps', '基本每股盈餘')]
        fields = []
        for period in ('2026Q2', '2026Q3'):
            for metric, label in metrics:
                fields.append(dict(pending_value(code, metric, 'TWD/share' if metric == 'eps' else '%' if metric == 'operatingMargin' else '待核原件幣別及單位',
                                                 period, [f'financial-{code}-{period}']), label=label))
        if code in ('2883', '2882'):
            fields.append(pending_value(code, 'bvps', 'TWD/share', '2026Q3', [f'financial-{code}-2026Q3']))
        financial.append(dict(code=code, name=company['name'], role=company.get('role', '代表股'),
                              collectionStage='11/30 後優先補查' if code in ('2883', '2882', '6781', '2327') else '現在收集已公布原件',
                              fields=fields))
    # 每個方向的完整舊／新物件均列入；沒有省略未變欄位。
    d_diff = [dict(pointer=f'/directions/{i}', **{'from': old, 'to': new})
              for i, (old, new) in enumerate(zip(old_j['directions'], j['directions']))]
    r_diff = [dict(field=field, **{'from': old_r[field], 'to': r[field]})
              for field in old_r if old_r[field] != r[field]]
    owner = dict(status='open-candidates-not-approved',
                 items=[dict(id=f'O{i}', reference='research/docs/imap/2027-renewal/README.md', status='待本人簽核') for i in range(1, 7)],
                 identityChanges=[],
                 specialDecisions=[dict(code=c, status='未提變更，保留待決', reason=reason) for c, reason in (
                     ('2344', '分支／口徑若改須本人'), ('2883', 'PB／peer 分支若改須本人'),
                     ('6782', 'conditional 情境若改須本人'), ('1303', 'conditional 情境若改須本人'))],
                 calendar=dict(proposalPath='docs/specs/imap/proposals/2027-calendar/2027.json',
                               sha256='96e176cbfe07092069095ff845366b6264f9d617ede03733ccc4bc0522228522', status='待本人另簽'),
                 notProven=['沒有本人新裁示、決定日、採用或發布', '未取得當前 exact baseline，須 P4 工程確認歷史鏈',
                            '尚未取得普通研究 Claude 審查；本任務 Codex review 不能替代'])
    payload = {'rubric.json': r, 'judgment-skeleton.json': j,
               'field-evidence.json': dict(status='pending-not-evidence', bundleId=BUNDLE, entries=provenance),
               'financial-inputs.json': dict(status='pending-not-evidence', companies=financial),
               'directions-diff.json': d_diff, 'rubric-diff.json': r_diff, 'owner-only.json': owner,
               'collection-seeds.json': make_seeds(companies, old_seeds)}
    inputs = []
    for path in (RUBRIC_PATH, JUDGMENT_PATH, 'docs/specs/imap/2026-11-22-2027-adoption-chain.md',
                 IMAP + 'schema/rubric-2027-q1.schema.json', IMAP + 'schema/judgment-v2.schema.json'):
        raw = read_p4(repo, path)
        inputs.append(dict(commit=P4_COMMIT, path=path, sha256=sha(raw), bytes=len(raw)))
    rs29_inputs = [dict(path=str(path.relative_to(ROOT)), sha256=sha(path.read_bytes()), bytes=path.stat().st_size)
                   for path in (HERE.parent / 'README.md', HERE.parent / 'inventory.json', HERE.parent / 'collection-seeds.json')]
    # 先收齊並核對所有來源，才建立全新輸出；既有版本不覆寫。
    output.mkdir(parents=True, exist_ok=False)
    for name, value in payload.items():
        write_json(output / name, value)
    manifest = dict(status='DRAFT_PENDING_EXTERNAL_COLLECTION_NOT_P4_INPUT', bundleId=BUNDLE,
                    sources=inputs, rs29Sources=rs29_inputs,
                    files=[dict(path=p.name, sha256=sha(p.read_bytes()), bytes=p.stat().st_size)
                                          for p in sorted(output.iterdir())],
                    judgmentSchemaExpected='FAIL_UNTIL_UNKNOWN_FIELDS_ARE_RESOLVED',
                    historicalBaseStatus='pinned-c-for-skeleton; P4 must confirm actual adoption base')
    write_json(output / 'manifest.json', manifest)
    (output / 'SHA256SUMS').write_text(''.join(f'{sha(p.read_bytes())}  {p.name}\n'
                                              for p in sorted(output.glob('*.json'))), encoding='utf-8')
    print(json.dumps(dict(output=str(output.relative_to(ROOT)), files=len(payload),
                          directions=len(j['directions']), financialCompanies=len(financial),
                          status=manifest['status']), ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--p4-repo', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    output = args.output.resolve()
    if not (output.is_relative_to(HERE / 'bytes') or output.is_relative_to(ROOT / '.tmp' / 'rs32')):
        parser.error('output must stay in rs32/bytes or this worktree .tmp/rs32')
    build(args.p4_repo, output)
