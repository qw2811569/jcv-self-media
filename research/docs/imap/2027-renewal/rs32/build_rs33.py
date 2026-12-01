#!/usr/bin/env python3
"""RS-33 候選包：以 RS-32 pass1 為底，只併入 repo 內已固定的 RS-52／RS-54／RS-55 原件。

不上網、不改 P4、不改輸入檔；輸出目錄必須不存在。沒有新原件的欄位保持 null，
讓 RS-42 gate 照實拒收，不用 0／false／假日期湊格式。
"""
import argparse
import copy
import hashlib
import json
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
PASS1 = HERE / 'bytes/2026-11-16-financial-pass1'
IMAP_DOCS = ROOT / 'research/docs/imap'
RS52 = IMAP_DOCS / 'expired-evidence/rs52/disposition.json'
RS54 = IMAP_DOCS / 'rotation/rs54/v2/field-evidence.json'
RS55 = IMAP_DOCS / 'rotation/rs55/field-review.json'
P4_COMMIT = '40628ac954ebaa8eb59998205f5b9aa6d8d666a8'
C_PATH = 'lecture/新手投資講座/industry-map/research/judgment/2026-10-09-c.json'
C_SHA = '52f78cfe2105177691e7e1c4b1fed60dd1893e2ed7bcca95fd253ca0ef6c4c9c'
BUNDLE = '2026-12-01-rs33-2027q1-renewal-01'
AS_OF = '2026-12-01'
FACTORS = ('轉', '缺', '漲', '財')
COPY_AS_IS = ('rubric.json', 'rubric-diff.json', 'financial-inputs.json')
FIN_RECHECK = {'6781', '2327'}

NO_SOURCE_REASON = ('截至 2026-12-01 本輪沒有取得 2027 續期可用的新原件；不沿用 2026-10-09-c 的舊等級，'
                    '重查入口與命令列在 RS-33-HANDOFF.md 取證清單。')
NO_CATALYST_REASON = ('截至 2026-12-01 本輪沒有 2027Q1 具名事件、日期或獲利連結的查核原件；'
                      '旗標不能用空頁判 false，取證清單見 RS-33-HANDOFF.md。')
FIN_TAIL = '會計政策、重編與合併範圍變動、來源效期及獨立研究審查尚未完成。'

# RS-55 field-review.json 的更正（只取影響本包 20 代表股的欄位）。
RS55_FIX = {
    ('2344', '缺'): dict(locator='PDF p.21（高容量 NOR Flash 供給吃緊）、p.29–30（華邦內部蒐集與估計的需求預測圖）',
                        note='RS-55 判 contradicted：原定位 p.24 是 Flash 產品組合，需求圖在 p.29–30；主張本身屬實。'),
    ('2344', '漲'): dict(locator='PDF p.21（Code Storage Flash 展望：高容量 NOR 價格上行延續至 2027 年）',
                        note='RS-55 判 verified（p.21）。RS-52 原列 p.19、21、22、24、30，本包縮到 RS-55 核到的頁。'),
    ('1560', '轉'): dict(locator='PDF p.9（DIAMOND 事業部，資料對象為單一最大客戶）、p.12（11/10 董事會購地擴鑽石碟產能與開發先進封裝鑽石砂輪）',
                        reason=('單一最大客戶的 2nm 鑽石碟營收 +13.5%、先進封裝營收 +57.3%（p.9 註明資料對象為單一最大客戶）；'
                                '同頁全事業部 DBU 營收 8.7 億元、季增 11.3%。11/10 董事會通過購買新北市土地廠房，'
                                '用於擴增鑽石碟產能與開發先進封裝鑽石砂輪新產品（p.12）。事業部未拆這些產品的營業利益。'),
                        note='RS-55 判 contradicted：原文把單一最大客戶的成長寫成公司整體，且砂輪定位應為 p.12。'),
}

# RS-33 對 RS-54 0.5 欄位提出的 gapStatus（RS-54 原件沒有給）；待獨立研究審查。
GAP_PROPOSAL = {
    ('3231', '轉'): ('pending', 'AI 營收占比已發生，伺服器營益無法分離；比照 2026-10-09-c 中 2345、3661 轉因子「已見交付但利潤橋未拆」的同類寫法。'),
    ('2344', '轉'): ('outlook', 'CUBE 只有「預計 2027 年進入量產」的展望，沒有出貨或營收。'),
    ('3661', '轉'): ('pending', 'N3 量產已發生，新產品營益未拆；與 2026-10-09-c 同欄的 gapStatus 一致。'),
    ('6446', '轉'): ('outlook', '加拿大、巴西 ET 新適應症只是送件，尚未核准或銷售。'),
    ('1560', '轉'): ('pending', '單一最大客戶的產品營收已增加，產品別營益未拆。'),
}


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def load(path):
    raw = Path(path).read_bytes()
    return json.loads(raw), raw


def dump(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf-8')


def taipei_date(ts):
    if ts is None:
        return None
    if ts.endswith('+08:00'):
        return ts[:10]
    raise ValueError(f'unexpected non-Taipei timestamp {ts}')


def ref(path):
    raw = path.read_bytes()
    return dict(path=str(path.relative_to(ROOT)), sha256=sha(raw), bytes=len(raw))


def rs52_rows(data):
    out = {}
    for row in data['rows']:
        if row['disposition'] in ('update', 'withdraw'):
            out[(row['code'], row['field'])] = row
    return out


def rs54_rows(data):
    out = {}
    for row in data['entries']:
        field = row['field']
        if field.startswith('/factors/') and field != '/factors/財/level':
            out[(row['candidateCode'], field.split('/')[2])] = row
        elif field == '/catalyst':
            out[(row['candidateCode'], 'catalyst')] = row
    return out


def rs55_verdicts(data):
    return {(r['target']['candidateCode'], r['target']['field']): r['conclusion'] for r in data['records']}


def ev_source_from_rs54(src, until, locator=None):
    out = dict(label=f"{src.get('publisher', '')} {src['id']}".strip(), url=src['url'],
               sha256=src['originalSha256'], observedAt=taipei_date(src['fetchedAt']), validUntil=until,
               locator=locator or src['locator'], rawRef=src['rawRef'])
    if src.get('publishedDate'):
        out['publishedDate'] = src['publishedDate']
    return out


def bundle_source(ev):
    out = dict(label=ev['label'], url=ev['url'])
    if ev.get('publishedDate'):
        out['date'] = ev['publishedDate']
    if ev.get('validUntil'):
        out['validUntil'] = ev['validUntil']
    return out


def build(p4_repo, output):
    skeleton, _ = load(PASS1 / 'judgment-skeleton.json')
    evidence, _ = load(PASS1 / 'field-evidence.json')
    pass1_manifest, pass1_manifest_raw = load(PASS1 / 'manifest.json')
    rs52, _ = load(RS52)
    rs54, _ = load(RS54)
    rs55, _ = load(RS55)
    c_raw = subprocess.check_output(['git', '-C', str(p4_repo), 'show', f'{P4_COMMIT}:{C_PATH}'])
    if sha(c_raw) != C_SHA:
        raise SystemExit('P4 basedOn bytes drifted from pinned SHA')
    c = json.loads(c_raw)
    u52, u54, v55 = rs52_rows(rs52), rs54_rows(rs54), rs55_verdicts(rs55)

    judgment = copy.deepcopy(skeleton)
    judgment['bundleId'] = BUNDLE
    ev_by_ptr = {e['pointer']: e for e in evidence['entries']}
    new_entries = []
    merge_log = []

    for i, d in enumerate(judgment['directions']):
        code = d['representative']['code']
        for f in FACTORS:
            node = d['factors'][f]
            pointer = f'/directions/{i}/factors/{f}'
            entry = copy.deepcopy(ev_by_ptr[pointer])
            if f == '財':
                if node['level'] is None:
                    node['reason'] = ('2026Q3 合併財報在 RS-32 查詢時 MOPS 回「檔案不存在」，淨收益與淨利雙條件無法比較；'
                                      '不從舊期平移，2026-11-30 法定補正期限後重查。')
                    entry['status'] = 'FINANCIAL_Q3_NOT_OBTAINED'
                else:
                    base = node['reason'].split('會計政策')[0]
                    tail = FIN_TAIL
                    if code in FIN_RECHECK:
                        tail = '2026-11-30 補正期限後尚未重查；' + FIN_TAIL
                    node['reason'] = base + tail
                    entry['status'] = 'FINANCIAL_VALUES_EXTRACTED_NO_VALIDITY_DATE'
                entry['validUntilReason'] = '本輪沒有核定的來源效期或最早重驗點；不以 rubric 季底自動展延。'
                new_entries.append(entry)
                continue
            r52 = u52.get((code, f'factors.{f}'))
            r54 = u54.get((code, f))
            fix = RS55_FIX.get((code, f), {})
            if r52 and r52['disposition'] == 'update':
                src = r52['sources'][0]
                ev_src = dict(label=f'RS-52 原件 {code} {f}', url=src['url'], sha256=src['sha256'],
                              observedAt=src['observedAt'], validUntil=src['validUntil'],
                              locator=fix.get('locator', src['location']), retrievedAt=src['retrievedAt'])
                nv = r52['newValue']
                node.clear()
                node.update(level=nv['level'])
                if 'gapStatus' in nv:
                    node['gapStatus'] = nv['gapStatus']
                node.update(reason=nv['reason'], sources=[bundle_source(ev_src)],
                            observedAt=nv['observedAt'], validUntil=r52['validUntil'])
                entry.update(status='RS52_UPDATE_MERGED_VALIDITY_ENDED_2026-11-24', sources=[ev_src],
                             observedAt=nv['observedAt'], validUntil=r52['validUntil'],
                             validUntilReason='沿用 RS-52 逐筆提議的 2026-11-24 週二重驗點；已早於 rubric 起日 2027-01-04，使用前必須重驗。',
                             provenance=dict(kind='rs52-disposition', file=ref(RS52), code=code, field=f'factors.{f}'))
                entry.pop('collectionSeedIds', None)
                if r54:
                    entry['crossCheck'] = dict(kind='rs54-field-evidence', file=ref(RS54), field=r54['field'],
                                               rs54Value=r54['value'], rs55Conclusion=v55.get((code, r54['field'])),
                                               rs55Note=fix.get('note'))
                merge_log.append(dict(pointer=pointer, code=code, source='RS-52 update', rs55=v55.get((code, f'/factors/{f}'))))
            elif r54:
                until = r54['validUntil']
                srcs = [ev_source_from_rs54(s, until, fix.get('locator') if k == 0 else None)
                        for k, s in enumerate(r54['sources'])]
                observed = taipei_date(r54['availableAt'])
                gap, gap_basis = GAP_PROPOSAL.get((code, f), (None, None))
                node.clear()
                node.update(level=r54['value']['level'])
                if gap and r54['value']['level'] != 1:
                    node['gapStatus'] = gap
                reason = fix.get('reason') or f"{r54['value']['observation']}{r54['reason']}"
                node.update(reason=reason, sources=[bundle_source(s) for s in srcs],
                            observedAt=observed, validUntil=until)
                entry.update(status='RS54_VALUE_' + ('RS55_CORRECTED' if fix else 'RS55_' + str(v55.get((code, r54['field']))).upper()),
                             sources=srcs, observedAt=observed, validUntil=until,
                             validUntilReason=('RS-54 validityBounds：' + '；'.join(b['basis'] for b in r54['validityBounds']))
                             if r54['validityBounds'] else 'RS-54 原件沒有給效期；本輪沒有重查，維持 null。',
                             provenance=dict(kind='rs54-field-evidence', file=ref(RS54), field=r54['field']),
                             rs55=dict(file=ref(RS55), conclusion=v55.get((code, r54['field'])), note=fix.get('note')))
                if gap:
                    entry['gapStatusProposal'] = dict(gapStatus=gap, basis=gap_basis, by='RS-33', review='需獨立研究審查')
                entry.pop('collectionSeedIds', None)
                merge_log.append(dict(pointer=pointer, code=code, source='RS-54 v2', rs55=v55.get((code, r54['field'])),
                                      gapStatusProposal=gap))
            else:
                node['reason'] = NO_SOURCE_REASON
                entry['status'] = 'NO_NEW_SOURCE_AS_OF_2026-12-01'
                entry['validUntilReason'] = '沒有原件就沒有效期；不以 rubric 季底自動展延。'
            new_entries.append(entry)

        # valuation
        pointer = f'/directions/{i}/valuation'
        entry = copy.deepcopy(ev_by_ptr[pointer])
        v = d['valuation']
        w = u52.get((code, 'valuation'))
        if v['method'] == 'none':
            v['reason'] = ('沿用原 method=none；本輪沒有重建 EPS／BVPS 或同窗倍數的原件，'
                           '不臨造估值。')
        if w:
            src = w['sources'][0]
            entry.update(status='RS52_WITHDRAW_OLD_SCENARIO_NUMBERS',
                         withdraw=dict(file=ref(RS52), rows=[r['field'] for r in rs52['rows']
                                                             if r['code'] == code and r['disposition'] == 'withdraw'],
                                       source=dict(url=src['url'], sha256=src['sha256'], observedAt=src['observedAt'],
                                                   locator=src['location']),
                                       note=w['notes']),
                         methodChange='沒有改 method：南亞的特殊估值選項屬本人專屬決策（RS-29 O6）。')
            merge_log.append(dict(pointer=pointer, code=code, source='RS-52 withdraw ×2（valuation、valuation.eps）'))
        else:
            entry['status'] = 'NO_NEW_VALUATION_SOURCE_AS_OF_2026-12-01'
        entry['validUntilReason'] = '估值原件與同窗模型本輪未重建；不以 rubric 季底自動展延。'
        new_entries.append(entry)

        # catalyst
        pointer = f'/directions/{i}/catalyst'
        entry = copy.deepcopy(ev_by_ptr[pointer])
        r54 = u54.get((code, 'catalyst'))
        if r54:
            jv = r54['value']['judgment']
            until = r54['validUntil']
            srcs = [ev_source_from_rs54(s, until) for s in r54['sources']]
            d['catalyst'] = dict(event=jv['event'], dated=jv['dated'], profitLink=jv['profitLink'],
                                 window=jv['window'], reason=jv['reason'],
                                 sources=[bundle_source(srcs[0])], validUntil=until)
            entry.update(status='RS54_VALUE_RS55_' + str(v55.get((code, '/catalyst'))).upper(),
                         sources=srcs[:1], observedAt=taipei_date(r54['availableAt']), validUntil=until,
                         validUntilReason='RS-54 validityBounds：' + '；'.join(b['basis'] for b in r54['validityBounds'])
                         + ' 2026-12-31 早於 rubric 起日 2027-01-04，使用前必須重驗。',
                         supportingSources=srcs[1:],
                         provenance=dict(kind='rs54-field-evidence', file=ref(RS54), field='/catalyst'),
                         rs55=dict(file=ref(RS55), conclusion=v55.get((code, '/catalyst'))))
            entry.pop('collectionSeedIds', None)
            merge_log.append(dict(pointer=pointer, code=code, source='RS-54 v2', rs55=v55.get((code, '/catalyst'))))
        else:
            d['catalyst']['reason'] = NO_CATALYST_REASON
            entry['status'] = 'NO_2027Q1_CHECK_AS_OF_2026-12-01'
            entry['validUntilReason'] = '沒有本輪查核原件；旗標與效期都不填。'
        new_entries.append(entry)

    field_evidence = dict(status='RS33_CANDIDATE_NOT_ADOPTABLE', bundleId=BUNDLE, entries=new_entries)
    diffs = []
    for i, (old, new) in enumerate(zip(c['directions'], judgment['directions'])):
        diffs.append({'pointer': f'/directions/{i}', 'from': old, 'to': new})

    await_rows = [dict(directionId=r['directionId'], code=r['code'], field=r['field'],
                       disposition='await_source', rs33Status='NO_NEW_ORIGINAL_AS_OF_2026-12-01')
                  for r in rs52['rows'] if r['disposition'] == 'await_source']
    merge = dict(schema='rs.rs33-merge-log/v1', bundleId=BUNDLE, asOf=AS_OF,
                 inputs=dict(pass1Manifest=ref(PASS1 / 'manifest.json'), rs52=ref(RS52), rs54=ref(RS54), rs55=ref(RS55),
                             p4BasedOn=dict(commit=P4_COMMIT, path=C_PATH, sha256=C_SHA, bytes=len(c_raw))),
                 merged=merge_log,
                 rs52Counts=dict(update=sum(r['disposition'] == 'update' for r in rs52['rows']),
                                 withdraw=sum(r['disposition'] == 'withdraw' for r in rs52['rows']),
                                 awaitSource=len(await_rows)),
                 rs52AwaitSource=await_rows,
                 rs55CorrectionsApplied=[dict(code=k[0], field=k[1], **{x: y for x, y in v.items() if x != 'reason'})
                                         for k, v in RS55_FIX.items()],
                 notApplied=['RS-55 對 3711／3443 的更正：這兩股不是 20 方向代表股，本包不收',
                             'RS-54 valuation-context.json：同窗基準、EPS 重建、可比性未做，不能填 judgment 估值'])

    output.mkdir(parents=True, exist_ok=False)
    blobs = {'judgment.json': dump(judgment), 'field-evidence.json': dump(field_evidence),
             'directions-diff.json': dump(diffs), 'rs33-merge-log.json': dump(merge)}
    for name in COPY_AS_IS:
        blobs[name] = (PASS1 / name).read_bytes()
    for name, raw in blobs.items():
        (output / name).write_bytes(raw)
    manifest = dict(status='RS33_CANDIDATE_NOT_ADOPTABLE', bundleId=BUNDLE, asOf=AS_OF,
                    previousCandidateManifestSha256=sha(pass1_manifest_raw),
                    sources=pass1_manifest['sources'], rs29Sources=pass1_manifest['rs29Sources'],
                    rs33Inputs=merge['inputs'],
                    copiedUnchangedFromPass1=list(COPY_AS_IS),
                    notProven=['judgment 仍有 null 與空效期，P4 原 schema 與 RS-42 gate 都拒收',
                               '轉 14、缺 19、漲 19、財 1、估值 20、催化 19 欄仍無值；有值欄位中只有 5 組有效期且都早於 2027-01-04',
                               '金控 2882／2883 Q3 八欄、6781／2327 11/30 後補正尚未取證',
                               '沒有本人新裁示、獨立研究審查、P4 採用或發布'],
                    files=[dict(path=n, sha256=sha(blobs[n]), bytes=len(blobs[n])) for n in sorted(blobs)])
    mraw = dump(manifest)
    (output / 'manifest.json').write_bytes(mraw)
    sums = ''.join(f'{sha(raw)}  {name}\n' for name, raw in sorted({**blobs, 'manifest.json': mraw}.items()))
    (output / 'SHA256SUMS').write_text(sums, encoding='utf-8')
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--p4-repo', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    m = build(args.p4_repo, args.output.resolve())
    print(json.dumps(dict(bundleId=m['bundleId'], files=len(m['files'])), ensure_ascii=False))


if __name__ == '__main__':
    main()
