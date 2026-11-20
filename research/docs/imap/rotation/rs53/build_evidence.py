#!/usr/bin/env python3
"""Rebuild the RS-53 evidence partition from the fixed R1 list and preserved captures."""

import argparse
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP, localcontext
from fractions import Fraction
import gzip
import hashlib
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
ROTATION = HERE.parent
ROOT = HERE.parents[4]
RS32 = ROTATION.parent / '2027-renewal/rs32'
BASE = RS32 / 'bytes/2026-11-16-financial-pass1'
sys.path.insert(0, str(RS32))
from extract_financial import Report, extract_fact, report_identity  # noqa: E402

PERIOD_END = {'2026Q2': '2026-06-30', '2026Q3': '2026-09-30'}
FINANCIAL = {'2882', '2883'}
COMPANY_GAPS = {
    'business-current': ('/qualification/validUntil', '須複查業務及上市櫃身分，並固定業務來源的有效期。', '影子資料凍結前'),
    'turn': ('/factors/轉', '公司業務資格原件不足以確認新引擎是否改變營收或本業獲利。', '取具名新引擎及財務影響原件'),
    'shortage': ('/factors/缺', '待核該方向產品或服務的實際缺口、供需證據與公司曝險。', '取當期供需與公司原件'),
    'price': ('/factors/漲', '待核具名產品或服務的調價／合約及生效期間。', '取當期公司公告或合約原件'),
    'valuation': ('/valuation', '缺同窗估值、估值分母及可比性審查、倍數原件和必要依賴。', '依原分支核 EPS／BVPS、倍數與同窗價'),
    'catalyst': ('/catalyst', '缺 2027Q1 具名事件及日期與獲利傳導的逐欄判定。', '官方公告、法說或具名交付事證取得後'),
    'headline': ('/headlineTemplate', '缺研究結論及對應的合法顯示欄位。', '四因子、估值及催化完成後'),
    'financial-validity': ('/factors/財/validity', '須確認會計政策、重編、合併範圍、補正與最早重驗點。', '各股財報附註及後續補正核對後'),
    'review': ('/independentReview', '尚缺非取證者從發行者原件核實的同版逐欄審查。', '研究完整後由獨立覆核者留具名原件'),
    'approved': ('/researchApproval/approvedAt', 'RS-38 核准名單與方向，研究切片尚缺確定採用。', '內容審查後依 P4 採用鏈'),
    'effective': ('/researchApproval/effectiveFrom', '尚無逐股確定生效日。', '有效期交集與確定採用備妥後'),
    'available': ('/availableAt', '完整研究版完成、逐欄來源與獨立覆核時間尚未齊。', '取必需來源、研究交件及覆核可用時間最大值'),
    'peer': ('/peerDependencies', '尚未核估值分支是否需要同業，或固定同業依賴。', '同窗估值完成後明列依賴或確認無依賴'),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def load(path):
    return json.loads(path.read_bytes())


def encode(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + '\n').encode()


def path_ref(path):
    return {'path': path.relative_to(ROOT).as_posix(), 'sha256': sha(path.read_bytes())}


def business_source(entry):
    path = ROTATION / 'pools' / entry['path']
    original = path.read_bytes()
    require(sha(original) == entry['archiveSha256'] and sha(gzip.decompress(original)) == entry['sha256'],
            'RS-35 source drift: ' + entry['id'])
    instant = entry['fetchedAtUtc']
    return dict(id=entry['id'], url=entry['url'], rawRef=path_ref(path), originalSha256=entry['sha256'],
                dataPeriod=entry['dataDate'], firstObservedAt=instant, fetchedAt=instant, availableAt=instant,
                publishedAt=None, validUntil=None, representation=entry['kind'])


def finite_timestamp(value):
    require(datetime.fromisoformat(value).utcoffset() is not None, 'missing time zone')
    return value


def receipt_sources(roots, output):
    reports, captures = {}, []
    for root in roots:
        receipt = root / 'receipt.json'
        for row in load(receipt)['entries']:
            if row['group'] != 'financial':
                continue
            key = (row['code'], row['period'])
            stamp = finite_timestamp(row['capturedAt'])
            entry = dict(id=row['id'], code=key[0], period=key[1], attempt=row['attempt'], url=row['url'],
                         fetchedAt=stamp, httpStatus=row['httpStatus'], transportStatus=row['status'],
                         wrapperSha256=row['wrapperSha256'], collectionReceiptSha256=sha(receipt.read_bytes()),
                         status='transport-failed', rawRef=None)
            captures.append(entry)
            payload = (root / row['bodyPath']).read_bytes()
            require(sha(payload) == row['wrapperSha256'], 'capture hash drift: ' + row['id'])
            if row['status'] != 'transport-ok-unreviewed' or not row.get('renderedHtmlPath'):
                continue
            raw = (root / row['renderedHtmlPath']).read_bytes()
            wrapper = json.loads(payload)
            require(sha(raw) == row['renderedHtmlSha256'] and raw == wrapper['html'].encode(), 'HTML hash drift')
            path = output / 'originals' / f"{row['id']}-{sha(raw)[:16]}.html.gz"
            archived = gzip.compress(raw, mtime=0)
            write_exact(path, archived, output == HERE)
            entry.update(rawRef={'path': (HERE / 'originals' / path.name).relative_to(ROOT).as_posix(),
                                 'sha256': sha(archived)}, originalSha256=sha(raw), representation='Moli rendered HTML')
            if '檔案不存在' in wrapper['html'] and len(raw) < 1000:
                entry['status'] = 'file-not-found-response'
                continue
            try:
                individual = (row['code'] == '8028' and row['url'].endswith('REPORT_ID=A')
                              and f"{row['period']} Individual Financial Report" in wrapper['html'])
                if individual:
                    require(wrapper['status'] == 200 and wrapper.get('title', '').strip() == f"8028 {row['period']} Financial report"
                            and wrapper['final_url'] == row['url'], 'wrong individual report identity')
                else:
                    report_identity(row, wrapper)
            except ValueError as error:
                entry.update(status='report-identity-rejected', reason=str(error))
                continue
            entry['status'] = 'individual-report-read' if individual else 'consolidated-report-read'
            parsed = Report()
            parsed.feed(wrapper['html'])
            metrics = ('netRevenue', 'netProfit', 'eps') if key[0] in FINANCIAL else ('operatingProfit', 'revenue', 'eps')
            fields = {}
            for metric in metrics:
                try:
                    fields[metric] = extract_fact(parsed, *key, metric)
                except ValueError as error:
                    entry.setdefault('rejectedFields', {})[metric] = str(error)
            if key not in reports or datetime.fromisoformat(stamp) < datetime.fromisoformat(reports[key][0]['fetchedAt']):
                reports[key] = (entry, fields)
    return reports, captures


def write_exact(path, data, sticky=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        require(path.read_bytes() == data, 'existing bytes would change: ' + path.name)
        return
    if sticky:
        with path.open('xb') as handle:
            handle.write(data)
    else:
        path.write_bytes(data)


def build(roots, output, supplemental):
    require(output == HERE or output.is_relative_to(ROOT / '.tmp'), 'output must be RS-53 or a worktree .tmp directory')
    pool_file = ROTATION / 'pools/candidates.json'
    pool = load(pool_file)
    require(pool['status'] == 'owner-r1-approved-rotation-off', 'R1 source status')
    original_sources = load(ROTATION / 'pools/evidence-manifest.json')['sources']
    sources = {s['id']: business_source(s) for s in original_sources}
    reports, captures = receipt_sources(roots, output)
    supplemental_rows = load(supplemental) if supplemental else []
    for item in supplemental_rows:
        require(sha((ROOT / item['rawRef']['path']).read_bytes()) == item['rawRef']['sha256'], 'supplemental source drift')
    old = {c['code']: c for c in load(BASE / 'financial-inputs.json')['companies']}
    fields, gaps, rows, frames = [], [], [], []
    expected = set()

    for direction in pool['directions']:
        for company in direction['candidates']:
            code, direction_id = company['code'], direction['id']
            require(company['ownerApproval']['approved'] and not company['researchSlice']['usableForRotation'], 'R1 source gate')
            key = dict(directionId=direction_id, candidateCode=code)
            start_fields, start_gaps = len(fields), len(gaps)

            def declare(pointer):
                unique = (direction_id, code, pointer)
                require(unique not in expected, 'duplicate field')
                expected.add(unique)
                return dict(**key, field=pointer)

            def present(pointer, value, evidence, **extra):
                times = [datetime.fromisoformat(s['availableAt']) for s in evidence]
                fields.append(dict(**declare(pointer), value=value, sources=evidence,
                                   availableAt=max(times).isoformat(), validUntil=None, **extra))

            def missing(label, pointer, reason, trigger, claims=()):
                gaps.append(dict(**declare(pointer), value=None, reason=reason, nextEvidence=trigger))
                frames.append(dict(frame='F5', id=f'G-{code}-{label}', requirement_id=f'REQ-{label}',
                                   affected_claims=list(claims), status='open', resolved_by=None,
                                   reason=reason, trigger=trigger, value=None,
                                   **({} if claims else {'scope': 'non-claim'})))

            identity = sources[company['identity']['sourceId']]
            present('/identity', {k: company[k] for k in ('code', 'name', 'market')},
                    [dict(identity, locator=f'公司基本資料代號 {code} 列')])
            present('/qualification', company['business']['reason'],
                    [dict(sources[s['sourceId']], locator=s['locator']) for s in company['business']['evidence']],
                    limitations=[direction['comparisonLimit'], *company['risks']],
                    revenueSharePct=company['business']['revenueSharePct'])
            for label, (pointer, reason, trigger) in COMPANY_GAPS.items():
                missing(label, pointer, reason, trigger)

            claims_by_period = {}
            for period, end in PERIOD_END.items():
                report, values = reports.get((code, period), (None, {}))
                is_financial = code in FINANCIAL
                metrics = ('netRevenue', 'netProfit', 'eps') if is_financial else ('operatingProfit', 'revenue', 'eps', 'operatingMargin')
                if is_financial and period == '2026Q3':
                    metrics += ('bvps',)
                for metric in metrics:
                    pointer = f'/financial/{period}/{metric}'
                    fact = values.get(metric)
                    if metric == 'operatingMargin' and {'operatingProfit', 'revenue'} <= set(values) and Decimal(values['revenue']['value']):
                        profit, revenue = (values[m] for m in ('operatingProfit', 'revenue'))
                        with localcontext() as ctx:
                            ctx.prec = 48
                            margin = Decimal(profit['value']) / Decimal(revenue['value']) * 100
                            value = format(margin.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP), 'f')
                        exact = Fraction(profit['value']) / Fraction(revenue['value']) * 100
                        fact = dict(value=value, locator=profit['locator'] + ' ÷ ' + revenue['locator'],
                                    unit='%', exactFraction=f'{exact.numerator}/{exact.denominator}',
                                    methodology='單季營益除以同季營收 × 100，half-up 至小數兩位')
                    if not fact:
                        reason = ('等 11/30 補正後核同口徑金控 Q3 與 BVPS。' if is_financial
                                  else '尚無可核對公司、期間、合併範圍與單季欄位的原件。')
                        missing(f'{period}-{metric}', pointer, reason, '補可讀官方原件')
                        continue
                    old_field = next((f for f in old.get(code, {}).get('fields', [])
                                      if f['metric'] == metric and f['period'] == period and f['value'] is not None), None)
                    if old_field is not None:
                        require(Decimal(old_field['value']) == Decimal(fact['value']), f'RS-32 value drift {code} {period} {metric}')
                    source = dict(id=report['id'], url=report['url'], rawRef=report['rawRef'], originalSha256=report['originalSha256'],
                                  locator=fact['locator'], dataPeriod=period, firstObservedAt=report['fetchedAt'],
                                  fetchedAt=report['fetchedAt'], availableAt=report['fetchedAt'], publishedAt=None, validUntil=None)
                    scope = 'individual' if report['status'] == 'individual-report-read' else 'consolidated'
                    present(pointer, fact['value'], [source], unit=fact['unit'], reportScope=scope, **{
                        k: fact[k] for k in ('context', 'unitDefinition', 'sourceFact', 'exactFraction') if k in fact})
                    claim = f'F-{code}-{period}-{metric}'
                    claims_by_period[period, metric] = (claim, fact['value'], source)
                    frame_source = dict(origin_id=report['id'], source_tier='filing', locator=source['url'],
                                        sha256=source['rawRef']['sha256'], path=source['rawRef']['path'], published_at=None,
                                        upstream_origin=None, access_status='read')
                    frames.append(dict(frame='F1', id=claim, claim_id=claim, statement=f'{code} {period} {metric}',
                                       entity=code, metric=metric, unit=fact['unit'], denominator='absolute amount' if fact['unit']=='TWD'
                                       else 'share' if fact['unit']=='TWD/share' else 'same-quarter revenue',
                                       period=period, methodology=fact.get('methodology', '直接讀取' +
                                           ('個別' if scope == 'individual' else '合併') + '財報單季 context'),
                                       as_of=end, value=fact['value'], missing=[], status='unverified', sources=[frame_source]))
                    if metric == 'operatingMargin':
                        inputs = [
                            dict(name=name, value=claims_by_period[period, source_metric][1],
                                 unit='TWD', refs=[claims_by_period[period, source_metric][0]],
                                 entity=code, metric=source_metric, period=period)
                            for name, source_metric in (('part', 'operatingProfit'), ('whole', 'revenue'))
                        ]
                        frames.append(dict(frame='F2', id='M-' + claim, claim_id='M-' + claim,
                                           statement=f'{code} {period} 單季營益率', operation='ratio_pct', inputs=inputs,
                                           rounding={'mode': 'ROUND_HALF_UP', 'places': 2},
                                           claimed={'value': fact['value'], 'unit': '%'}, tolerance='0',
                                           downgrade='unverified'))

            metrics = ('netRevenue', 'netProfit') if code in FINANCIAL else ('operatingProfit',)
            pairs = [(claims_by_period.get(('2026Q2', metric)), claims_by_period.get(('2026Q3', metric))) for metric in metrics]
            if code == '8028':
                missing('financial-factor', '/factors/財/level',
                        '已讀 Q2、Q3 個別單季報表，須覆核兩期範圍及個別口徑是否可作此方向財因子。',
                        '獨立覆核後確認個別報表可否代入統一 rubric')
            elif all(before is not None and after is not None for before, after in pairs):
                comparisons = [Decimal(after[1]) > Decimal(before[1]) for before, after in pairs]
                level = int(all(comparisons))
                evidence = [record[2] for pair in pairs for record in pair]
                present('/factors/財/level', level, evidence, status='proposed-from-reported-values',
                        reason='依 RS-32／33 相鄰合併單季報值比較，仍須確定來源效期與同口徑審查。')
            else:
                missing('financial-factor', '/factors/財/level', '缺相鄰兩季同口徑原始數字。', '補原件後依相同 rubric 比較')

            if code in ('6781', '2327', *FINANCIAL):
                missing('post1130', '/financial/post1130Recheck', '保留現已取得的報值，補正後的原件版本尚待核。', '2026-11-30 後重查，缺件繼續拒收')

            notes = [item for item in supplemental_rows if item['candidateCode'] == code]
            rows.append(dict(**key, name=company['name'], market=company['market'], status='pending',
                             usableForRotation=False, r1Approved=company['ownerApproval']['approved'],
                             r1=company['ownerApproval'], researchApproval=dict(status='pending', approvedAt=None, effectiveFrom=None),
                             independentReview=dict(status='pending', reviewRef=None, availableAt=None),
                             producedAt=None, availableAt=None, validUntil=None,
                             fieldPointers=[f['field'] for f in fields[start_fields:]], missingFields=[g['field'] for g in gaps[start_gaps:]],
                             supplementalSourceReadings=notes))

    require(len(rows) == 40 and len({r['directionId'] for r in rows}) == 20, 'R1 denominator drift')
    present_keys = {(f['directionId'], f['candidateCode'], f['field']) for f in fields}
    missing_keys = {(f['directionId'], f['candidateCode'], f['field']) for f in gaps}
    require(not present_keys & missing_keys and present_keys | missing_keys == expected, 'invalid evidence partition')
    outputs = {
        'field-evidence.json': {'entries': fields},
        'missing-evidence.json': {'entries': gaps},
        'research-slices.json': {'rows': rows, 'rubricRef': path_ref(BASE / 'rubric.json'), 'r1Ref': path_ref(pool_file)},
        'financial-captures.json': {'captures': captures},
    }
    for name, data in outputs.items():
        write_exact(output / name, encode(data), output == HERE)
    write_exact(output / 'frame-batch.json', encode(dict(schema='rs.frame-batch/v1', batch_id='RS-53',
                                                         external_ids=[], items=frames)), output == HERE)
    print(json.dumps(dict(candidates=len(rows), usable=0, evidenceFields=len(fields), missingFields=len(gaps),
                          financialReports=len(reports), proposedFinancialFactors=sum(f['field']=='/factors/財/level' for f in fields)),
                     ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--collections', type=Path, nargs='+', required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--supplemental', type=Path)
    args = parser.parse_args()
    build(args.collections, args.output.resolve(), args.supplemental)
