#!/usr/bin/env python3
"""從已收集原件建立中間候選；不上網、不填效期或本人批准、不覆寫舊版。"""
import argparse
import copy
from datetime import date
from decimal import Decimal, ROUND_HALF_UP, localcontext
from fractions import Fraction
import json
from pathlib import Path

from build_initial import HERE, ROOT, write_json, sha
from verify_probe import Report, require

INITIAL = HERE / 'bytes/2026-11-16-initial'
BUNDLE_ID = '2026-11-16-rs32-2027q1-financial-01'
MISSING = '檔案不存在'
NAMES = dict(operatingProfit='ifrs-full:ProfitLossFromOperatingActivities', revenue='ifrs-full:Revenue',
             eps='ifrs-full:BasicEarningsLossPerShare', netRevenue='tifrs-bsci-fh:NetIncomeLoss',
             netProfit='ifrs-full:ProfitLoss')


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def read_collection(root):
    receipt_raw = (root / 'receipt.json').read_bytes()
    receipt = json.loads(receipt_raw)
    entries = []
    for row in receipt['entries']:
        raw = (root / row['bodyPath']).read_bytes()
        require(sha(raw) == row['wrapperSha256'], 'collection wrapper drift')
        wrapper = json.loads(raw)
        if row.get('renderedHtmlPath'):
            html_raw = (root / row['renderedHtmlPath']).read_bytes()
            require(sha(html_raw) == row['renderedHtmlSha256'], 'collection HTML drift')
            require(wrapper.get('html', '').encode('utf-8') == html_raw, 'wrapper/HTML mismatch')
        entries.append((row, wrapper))
    require(len({(r['id'], r['attempt']) for r, _ in entries}) == len(entries), 'duplicate seed/attempt')
    final = {}
    for row, wrapper in entries:
        if row['id'] not in final or row['attempt'] > final[row['id']][0]['attempt']:
            final[row['id']] = (row, wrapper)
    return dict(receiptSha256=sha(receipt_raw), entries=list(final.values()),
                selection='last-recorded-attempt-per-seed; all attempts remain bound by receipt SHA')


def report_identity(row, wrapper):
    expected = f'{row["code"]} {row["period"]} Financial report'
    require(wrapper['status'] == 200 and wrapper.get('title', '').strip() == expected, 'wrong report company/quarter')
    require(f'{row["period"]} Consolidated Financial Report' in wrapper['html'], 'wrong consolidation scope')
    require(wrapper['final_url'] == row['url'], 'unexpected report redirect')


def extract_fact(parser, code, period, metric):
    quarter = int(period[-1])
    require(quarter in (2, 3) and period.startswith('2026Q'), 'unsupported financial period')
    start, end = ('2026-04-01', '2026-06-30') if quarter == 2 else ('2026-07-01', '2026-09-30')
    contexts = {k for k, v in parser.contexts.items() if v == [code, start, end]}
    # 比對完整 context：額外 segment／dimension、不同公司或累計期間均不接受。
    facts = [f for f in parser.facts if f['attributes'].get('name') == NAMES[metric]
             and f['attributes'].get('contextref') in contexts]
    require(len(facts) == 1, 'missing or ambiguous single-quarter fact: ' + code + '/' + period + '/' + metric)
    fact = facts[0]
    attributes = fact['attributes']
    require(attributes.get('format') == 'ixt:numdotdecimal', 'unsupported numeric format')
    require(attributes.get('unitref') == ('EarningsPerShare' if metric == 'eps' else 'TWD'), 'unverified currency/unit')
    definition = parser.units.get(attributes['unitref'])
    expected_unit = dict(measures=[], numerator=['iso4217:TWD'], denominator=['xbrli:shares']) if metric == 'eps' else dict(measures=['iso4217:TWD'], numerator=[], denominator=[])
    require(definition == expected_unit, 'unverified actual unit definition')
    require(attributes.get('sign', '') in ('', '-'), 'unsupported sign')
    value = Decimal(fact['displayValue'].replace(',', '')) * Decimal(10) ** int(attributes.get('scale', '0'))
    value *= -1 if attributes.get('sign') == '-' else 1
    return dict(value=format(value, 'f'), unit='TWD/share' if metric == 'eps' else 'TWD',
                sourceFact=copy.deepcopy(fact), unitDefinition=definition,
                context=dict(entity=code, start=start, end=end, dimensions=[]),
                locator=f'ix:nonfraction[name="{NAMES[metric]}"][contextref="{attributes["contextref"]}"]')


def source(row, report, observed):
    return dict(label=f'MOPS {row["code"]} {row["period"]} 合併財報單季欄', url=row['url'],
                wrapperSha256=row['wrapperSha256'], renderedHtmlSha256=row['renderedHtmlSha256'],
                capturedAt=row['capturedAt'], observedAt=observed, publicationDate=None,
                validUntil=None, readingStatus='identity-and-single-quarter-facts-checked', reportTitle=report['title'])


def build(financial_root, company_root, ir_root, observed):
    date.fromisoformat(observed)
    original_manifest = load(INITIAL / 'manifest.json')
    payload = {name: load(INITIAL / name) for name in ('rubric.json', 'judgment-skeleton.json', 'financial-inputs.json',
               'field-evidence.json', 'owner-only.json', 'collection-seeds.json', 'rubric-diff.json')}
    judgment = payload['judgment-skeleton.json']
    judgment['bundleId'] = BUNDLE_ID
    financial = payload['financial-inputs.json']
    financial['status'] = 'CANDIDATE_EXTRACTED_VALUES_VALIDITY_AND_REVIEW_PENDING'
    payload['field-evidence.json']['bundleId'] = BUNDLE_ID
    readings = dict(schema='rs32-source-readings/v1', observedAt=observed, collections=[], pages=[])
    reports = {}
    for group, root in (('financial', financial_root), ('company', company_root), ('ir', ir_root)):
        collection = read_collection(root)
        readings['collections'].append(dict(group=group, receiptSha256=collection['receiptSha256'], selection=collection['selection']))
        for row, wrapper in collection['entries']:
            page = dict(id=row['id'], code=row['code'], period=row.get('period'), group=group, url=row['url'], title=wrapper.get('title', ''),
                        httpStatus=wrapper.get('status'), wrapperSha256=row['wrapperSha256'],
                        renderedHtmlSha256=row.get('renderedHtmlSha256'), observedAt=observed,
                        validUntil=None, capturedAt=row['capturedAt'])
            html = wrapper.get('html') or ''
            if group != 'financial':
                page['readingStatus'] = 'no-verified-company-event-in-entry-page' if group == 'company' else 'entry-read-no-catalyst-conclusion'
                if not html.strip() or len(html) < 100:
                    page['readingStatus'] = 'empty-shell-not-evidence'
                readings['pages'].append(page)
                continue
            if MISSING in html and len(html) < 1000:
                page.update(readingStatus='file-not-found-response-not-proof-of-nonpublication', evidenceText=MISSING + '!')
                readings['pages'].append(page)
                continue
            report_identity(row, wrapper)
            parser = Report()
            parser.feed(html)
            metrics = ('netRevenue', 'netProfit', 'eps') if row['code'] in ('2883', '2882') else ('operatingProfit', 'revenue', 'eps')
            facts = {metric: extract_fact(parser, row['code'], row['period'], metric) for metric in metrics}
            src = source(row, wrapper, observed)
            reports[(row['code'], row['period'])] = dict(source=src, facts=facts)
            page.update(readingStatus='identity-and-single-quarter-facts-checked', facts=facts)
            readings['pages'].append(page)
    for company in financial['companies']:
        code = company['code']
        for field in company['fields']:
            report = reports.get((code, field['period']))
            metric = field['metric']
            if not report or metric == 'bvps':
                field['status'] = '待補：未取得指定財報／BVPS，不從舊期平移'
                field['sourceAttempts'] = [dict(url=page['url'], wrapperSha256=page['wrapperSha256'],
                    readingStatus=page['readingStatus'], observedAt=observed)
                    for page in readings['pages'] if page['group'] == 'financial' and page['code'] == code and page['period'] == field['period']]
                continue
            src = copy.deepcopy(report['source'])
            if metric == 'operatingMargin':
                profit, revenue = (report['facts'][key] for key in ('operatingProfit', 'revenue'))
                require(Decimal(revenue['value']) != 0, 'zero revenue cannot form margin')
                exact = Fraction(Decimal(profit['value'])) / Fraction(Decimal(revenue['value'])) * 100
                with localcontext() as context:
                    context.prec = 80
                    field['value'] = format((Decimal(exact.numerator) / Decimal(exact.denominator)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP), 'f')
                field.update(unit='%', denominator='same-quarter consolidated revenue',
                             exactFraction=dict(numerator=str(exact.numerator), denominator=str(exact.denominator)),
                             methodology='同季營業利益／營收×100；exactFraction 為計算值，value 僅為四捨五入至小數二位的揭露值',
                             sources=[dict(src, inputFacts=dict(operatingProfit=profit, revenue=revenue))])
            else:
                fact = report['facts'][metric]
                field.update(value=fact['value'], unit=fact['unit'],
                             denominator='basic weighted-average share; as-reported vintage' if metric == 'eps' else 'absolute amount',
                             methodology='直接讀取合併財報單季 context，不以累計相減，不混同比較欄',
                             sources=[dict(src, **fact)])
            field.update(observedAt=observed, validUntil=None,
                         status='EXTRACTED_PENDING_POST1130_RECHECK' if code in ('6781', '2327', '2883', '2882') else 'EXTRACTED_PENDING_VALIDITY_AND_REVIEW')
            if metric == 'eps':
                field['comparabilityNote'] = '各期原申報版本；股數／分割／稀釋與重編可比性未核，不把單季 EPS 直接相加成新估值模型'
    comparisons = []
    for index, direction in enumerate(judgment['directions']):
        code = direction['representative']['code']
        q2, q3 = (reports.get((code, period)) for period in ('2026Q2', '2026Q3'))
        factor = direction['factors']['財']
        ledger = next(x for x in financial['companies'] if x['code'] == code)
        if q2 and q3:
            metric = 'netRevenue' if code == '2883' else 'operatingProfit'
            improved = Decimal(q3['facts'][metric]['value']) > Decimal(q2['facts'][metric]['value'])
            if code == '2883':
                improved = improved and Decimal(q3['facts']['netProfit']['value']) > Decimal(q2['facts']['netProfit']['value'])
            factor.update(level=int(improved), reason=f'2026Q2 {metric}={q2["facts"][metric]["value"]} 元；2026Q3={q3["facts"][metric]["value"]} 元；' + ('增加' if improved else '未增加') + '，按合併單季報值暫提此級別。營益率／EPS 逐欄見 financial-inputs.json；會計政策、重編與合併範圍變動、來源效期及獨立審查仍待核。',
                          observedAt=observed, validUntil=None)
            if improved:
                factor.pop('gapStatus', None)
            else:
                factor['gapStatus'] = 'opposing'
            comparisons.append(dict(code=code, proposedLevel=int(improved), status='PENDING_VALIDITY_AND_REVIEW',
                                    metrics=[metric] + (['netProfit'] if code == '2883' else [])))
        else:
            factor['reason'] = '待補：Q3 指定查詢回檔案不存在；不能據此判定未公告，不填金融雙條件分數'
        available = [report for report in (q2, q3) if report]
        factor['sources'] = [dict(label=r['source']['label'], url=r['source']['url']) for r in available]
        if available:
            factor['observedAt'] = observed
        sidecar = next(x for x in payload['field-evidence.json']['entries'] if x['pointer'] == f'/directions/{index}/factors/財')
        sidecar.update(sources=[r['source'] for r in available], observedAt=observed if available else None,
                       status='SOURCE_VALUES_EXTRACTED_VALIDITY_AND_REVIEW_PENDING' if q2 and q3 else 'Q3待補，Q2原件已核')
        if code in ('6781', '2327'):
            factor['reason'] += ' 依 brief，11/30 後須再查補正；本版不是最終交件。'
            sidecar['status'] = 'POST1130_RECHECK_REQUIRED'
    readings['financialComparisons'] = comparisons
    # 具名已公告日期只記其事件類型；例行月營收不自動變成新獲利催化。
    calendar = next((wrapper for row, wrapper in read_collection(ir_root)['entries'] if row['id'] == '2330-calendar'), None)
    if calendar and '2027-01-08 13:30:00' in calendar['html'] and 'TSMC Monthly Sales - December 2026' in calendar['html']:
        readings['calendarObservations'] = [dict(code='2330', event='TSMC Monthly Sales - December 2026',
            announcedDate='2027-01-08', sourceId='2330-calendar', status='official-routine-release-date-read',
            catalystFlags='未判定；例行資料發布日期不自動構成獲利催化', observedAt=observed, validUntil=None)]
    original_directions = [row['from'] for row in load(INITIAL / 'directions-diff.json')]
    payload['directions-diff.json'] = [dict(pointer=f'/directions/{i}', **{'from': old, 'to': new})
                                      for i, (old, new) in enumerate(zip(original_directions, judgment['directions']))]
    payload['collection-readings.json'] = readings
    scalar = sum(field['value'] is not None for company in financial['companies'] for field in company['fields'])
    readings['counts'] = dict(financialReportsChecked=len(reports), financialQueryMissing=42-len(reports),
                             numericFieldsExtracted=scalar, numericFieldsPending=166-scalar,
                             proposedFinancialFactors=len(comparisons), financialFactorsPending=20-len(comparisons))
    metadata = dict(status='INTERMEDIATE_CANDIDATE_NOT_ADOPTABLE', bundleId=BUNDLE_ID,
                    previousCandidateManifestSha256=sha((INITIAL / 'manifest.json').read_bytes()),
                    sources=original_manifest['sources'], rs29Sources=original_manifest['rs29Sources'],
                    observedAt=observed, counts=readings['counts'],
                    notProven=['judgment 尚有未知值，P4 原 schema 仍不接受', '全部來源效期與獨立研究審查待補',
                               '金控 Q3／BVPS、AES-KY／國巨補正、全部 2027Q1 催化與其他因子／估值模型待補',
                               '沒有本人新批准、P4 baseline 採用或正式發布'])
    return payload, metadata


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--financial-root', type=Path, required=True)
    parser.add_argument('--company-root', type=Path, required=True)
    parser.add_argument('--ir-root', type=Path, required=True)
    parser.add_argument('--observed-at', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    output = args.output.resolve()
    require(output.is_relative_to(HERE / 'bytes') or output.is_relative_to(ROOT / '.tmp' / 'rs32'), 'output outside task scope')
    payload, metadata = build(args.financial_root, args.company_root, args.ir_root, args.observed_at)
    output.mkdir(parents=True, exist_ok=False)
    for name, value in payload.items():
        write_json(output / name, value)
    # 同一份 rubric 原 bytes 保全，避免 JSON 序列化變化被誤當規則改動。
    (output / 'rubric.json').write_bytes((INITIAL / 'rubric.json').read_bytes())
    metadata['files'] = [dict(path=p.name, sha256=sha(p.read_bytes()), bytes=p.stat().st_size) for p in sorted(output.glob('*.json'))]
    write_json(output / 'manifest.json', metadata)
    (output / 'SHA256SUMS').write_text(''.join(f'{sha(p.read_bytes())}  {p.name}\n' for p in sorted(output.glob('*.json'))), encoding='utf-8')
    print(json.dumps(dict(output=str(output.relative_to(ROOT)), status=metadata['status'], **metadata['counts']), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
