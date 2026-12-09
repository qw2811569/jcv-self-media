#!/usr/bin/env python3
"""RS-33 候選包：以 RS-32 pass1 為底，只併入 repo 內已固定的 RS-52／RS-54／RS-55 原件。

不上網、不改 P4、不改輸入檔；輸出目錄必須不存在。沒有原件的轉／缺／漲寫成 P4 的未知寫法
（level 0＋gapStatus pending，2026-12-09 離線盤點後）。觀測日與效期只在本人裁示涵蓋的格才寫：
2026-12-09 本人 D1（已取得、原件未載期限的非財來源視同 R）、D2（52 格未知寫查核日與重查點）、
D3a（兩欄本期不估的重查點），日期與範圍都讀 evidence/2026-12-09-rs33-owner-rulings.json。
同日本人另有方向（HA 轉，12/11 12:00 前沒改方向才生效）：D3b、D5、D6 只當格式佔位，等真資料覆蓋；
文字、日期與範圍都讀 evidence/2026-12-09-rs33-owner-placeholder-direction.json。
其餘照實留空讓 RS-42 gate 拒收；不用 0／false／假日期湊格式。
"""
import argparse
import collections
import copy
import hashlib
import json
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
PASS1 = HERE / 'bytes/2026-11-16-financial-pass1'
IMAP_DOCS = ROOT / 'research/docs/imap'
RS52 = IMAP_DOCS / 'expired-evidence/rs52/disposition.json'
RS54 = IMAP_DOCS / 'rotation/rs54/v2/field-evidence.json'
RS55 = IMAP_DOCS / 'rotation/rs55/field-review.json'
R2 = HERE / 'evidence/2026-12-01-rs33-r2-readings.json'
R3 = HERE / 'evidence/2026-12-01-rs33-r3-readings.json'
FIN_READBACK = HERE / 'evidence/2026-12-06-rs33-financial-originals-readback.json'
OFFLINE_INV = HERE / 'evidence/2026-12-09-rs33-offline-inventory.json'
OWNER_1209 = HERE / 'evidence/2026-12-09-rs33-owner-rulings.json'
OWNER_DIR_1209 = HERE / 'evidence/2026-12-09-rs33-owner-placeholder-direction.json'
REVIEW_R2 = '/Volumes/JCV-Projects/tools/briefs/reviews/jcv-self-media-RS-33-r2.txt'
PASS1_READ = ('judgment-skeleton.json', 'field-evidence.json', 'financial-inputs.json', 'rubric.json', 'rubric-diff.json')
P4_COMMIT = '40628ac954ebaa8eb59998205f5b9aa6d8d666a8'
C_PATH = 'lecture/新手投資講座/industry-map/research/judgment/2026-10-09-c.json'
C_SHA = '52f78cfe2105177691e7e1c4b1fed60dd1893e2ed7bcca95fd253ca0ef6c4c9c'
BUNDLE = '2026-12-01-rs33-2027q1-renewal-01'
AS_OF = '2026-12-01'
OFFLINE_AS_OF = '2026-12-09'
OFFLINE_BASE = 'ba2f4e6e69c4a8e5ccfe5ecb449033adaf69dee6'
FACTORS = ('轉', '缺', '漲', '財')
COPY_AS_IS = ('rubric.json', 'rubric-diff.json')
FIN_RECHECK = {'6781', '2327'}
R2_OBSERVED = '2026-12-01'
WITHDRAWN_BASIS = ('RS-52 撤回南亞舊持平情境：Q3 合併營收輸入 917.75 億元與核閱報表 955.97 億元不符，舊 EPS、倍數與合理價'
                   '不再作為候選估值；歷史原文只留在 directions-diff.json 的 from。')
# 本人 O6 南亞估值選項裁示（#116 第 1 題選 B）。原件是 HA 代問後回傳的選項，只到「22:1x」，
# 沒有準確分鐘、秒或裁決 ID，不自造。只裁南亞估值方法，不是全包 ownerRuling／adopted、R9、Q7-B exact 綁定。
NANYA_O6_RULING = dict(
    item='O6 南亞（1303）估值選項', choice='1B', ruling='南亞（1303）本期不估（none）',
    decidedAtTaipei='2026-12-03（星期四）22:1x', precision='只到十分鐘位；沒有準確分鐘、秒或裁決 ID',
    channel='HA 在本人對話代問，回傳原選項「1B、2A」',
    source=dict(path='/Volumes/JCV-Projects/tools/prod-requests/jcv-self-media-open-pr-20261203.md',
                heading='## 本人裁示｜#116 兩題（12/3 22:1x，HA 代問）', lines='25-27',
                sha256AtRead='6e1986360a754fc3462c3c889c398442db4f5691f2106cae4010d290d991df6d',
                note='repo 外檔案，HA 之後可能再追加；SHA 是 RS-33 本次讀取時的值'),
    notCovered=['全包 rubric.ownerRuling／adopted', 'R9', 'Q7-B exact 綁定', '#116 合併、交 P4、啟用續期'])
NANYA_NONE_REASON = ('本期不估：本人 2026-12-03（星期四）22:1x（台北，HA 代問）就 O6 選 1B。RS-52 已撤回舊持平情境'
                     '（Q3 合併營收輸入與核閱報表不符），本輪也沒有重建完成的 EPS 窗口、歸母獲利、股數與可比倍數，'
                     '所以不提供合理價；這不是零元估值。之後有新證據，可再提新估值。')

# 本人 2026-12-06 03:5x（台北）三項裁示，HA 對話選項、本人親選；原件是 HA 卡轉述，不是本人逐字原話。
HA_CARD = dict(path='/Volumes/JCV-Projects/tools/prod-requests/jcv-self-media-RS-33-HA-message.md',
               heading='## 本人裁示（2026-12-06 03:5x 台北，HA 對話選項，本人親選）', lines='56-72',
               sha256AtRead='f837954a0929eca8795885b4e9a0d3cfb655c14d8ed54e7b23c508de1ad15137',
               note='repo 外檔案，HA 之後可能再追加；SHA 是 RS-33 本次讀取時的值')
OPTION_DRAFTS = dict(path='/Volumes/JCV-Projects/tools/briefs/receipts/jcv-self-media-RS33-A-validity-20261206/',
                     files=['01-wistron-turn.md', '02-original20-financial.md'],
                     sha256sumsSha256='afa77823e50e3962d74392d47eaff06ad187bfeaefe04ff3d8d1e197ee6409fc')
OWNER_DECISIONS = 'research/docs/imap/2027-renewal/rs32/decisions/2026-12-06-owner-rulings.jsonl'
OWNER_R = '2027-03-31'
RULING_W_A = dict(id='RS33-OR-20261206-1', item='3231 緯創 /factors/轉', choice='W-A', decidedAtTaipei='2026-12-06（星期日）03:5x',
                  source=HA_CARD, record=OWNER_DECISIONS)
RULING_F_A = dict(id='RS33-OR-20261206-2', item='原 20 方向 /factors/財', choice='F-A', earliestRecheck=OWNER_R,
                  inclusive=True, decidedAtTaipei='2026-12-06（星期日）03:5x', source=HA_CARD, record=OWNER_DECISIONS)
RULING_NO_TERM = dict(id='RS33-OR-20261206-3', item='已取原件本身沒寫期限的來源', choice='准：來源到期日視同最早重驗點 R',
                      decidedAtTaipei='2026-12-06（星期日）03:5x', source=HA_CARD, record=OWNER_DECISIONS,
                      appliedHere='只用在原 20 方向 /factors/財 的必要來源；不外推到其他欄位')
# 已知、未解的財報更正（code, period）→ 說明。repo 內目前沒有任何一筆；有就不能用 R 代替。
KNOWN_CORRECTIONS_UNRESOLVED = {}
S1_3231_SHA = 'e5b57e6cdfd1d48a7a833005572844b8708180df29e94bb1fa883b6426c1f51d'

OFFLINE_STATUS = {'NO_LOCAL_ORIGINAL': 'UNKNOWN_NO_OFFLINE_ORIGINAL_AS_OF_2026-12-09',
                  'LOCAL_CANDIDATE_BLOCKED': 'UNKNOWN_OFFLINE_ORIGINAL_INSUFFICIENT_AS_OF_2026-12-09'}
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
               locator=locator or src['locator'], rawRef=src['rawRef'],
               availableAt=src.get('availableAt'), fetchedAt=src['fetchedAt'], firstObservedAt=src.get('firstObservedAt'))
    if src.get('publishedAt'):
        out['publishedAt'] = src['publishedAt']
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


def read_pass1(pass1):
    """每個 pass1 檔只讀一次；SHA 與 byte length 對上 pass1 manifest 才回傳那份 bytes，之後只用這份緩衝區。"""
    manifest_raw = (pass1 / 'manifest.json').read_bytes()
    listed = {f['path']: f for f in json.loads(manifest_raw)['files']}
    buffers = {}
    for name in PASS1_READ:
        raw = (pass1 / name).read_bytes()
        want = listed.get(name)
        if want is None or sha(raw) != want['sha256'] or len(raw) != want['bytes']:
            raise SystemExit(f'pass1 drift: {name} does not match pass1 manifest')
        buffers[name] = raw
    return manifest_raw, buffers


NANYA_TURN_REASON = ('公司 Q3 簡報：電子材料營收占比由 52.6% 升至 58.1%，電子材料營業利益季增；權益法投資收益另列。'
                     '增加金額兩份公司簡報不同：2026-10-27 簡報標自結數 84.2 億元，2026-11-18 簡報 84.0 億元，兩個讀數都已各自獨立讀回，'
                     '差異成因仍待對帳。兩份都支持結構已改變的轉因子 1，本包不選定金額。')


def nanya_amount_readings(src52, r54, r2):
    npc = r2['npc-20261027091430748']
    s54 = r54['sources'][0]
    return [
        dict(value='84.2 億元', url=src52['url'], sha256=src52['sha256'], locator='PDF p.10「電子材料增加84.2*億元」',
             retrievedAt=src52['retrievedAt'], refetchedAt=npc['startedAt'], refetchSha256Match=npc['matchesRs52Sha256'],
             executorReading=npc['executorReading']['lines'],
             reviewStatus='independently-read-back-cause-of-difference-unreconciled',
             independentReadBack=dict(by='RS-33 第 2 輪唯讀複審', file=REVIEW_R2,
                                      finding='10/27 PDF 第 10 頁 84.2 億元，同頁星號註明自結數尚未經會計師查核'),
             note='RS-52 原讀數；RS-33 r2 重抓 SHA 相同。'),
        dict(value='84.0 億元', url=s54['url'], sha256=s54['originalSha256'], locator=s54['locator'],
             fetchedAt=s54['fetchedAt'], availableAt=s54.get('availableAt'),
             reviewStatus='independently-verified-by-RS-55', reviewedAt='2026-11-21T06:47:07.099+08:00',
             note='RS-54 讀數；RS-55 重抓 SHA 相同並逐欄覆核相符。'),
        dict(kind='reconciliation-observation', status='cause-unconfirmed',
             page10Of1027=npc['executorReading']['lines'], page10Of1118=npc['compare1118'].get('lines'),
             observed=('兩份簡報第 10 頁版面相同。10/27 版數字帶星號並註「自結數，尚未經會計師查核」；11/18 版沒有這個註記。'
                       '營業利益增額 69.5→69.3、電子材料 84.2→84.0、前三季營業利益增額 310.4→310.2、前三季電子材料 278.8→278.7（億元），'
                       '權益法投資收益等其餘數字相同。'),
             notProven='11/18 原件沒有寫明數字改為核閱數或說明修正原因；「自結數改為核閱數」只是推測，不當成已證實的成因。'),
    ]


def apply_2883(node, entry, financial, r2):
    rec = r2['mops-2883-2026Q3']
    if not rec['usable']:
        raise SystemExit('2883 r2 record unusable')
    ledger = {f['metric'] + '/' + f['period']: f for c in financial['companies'] if c['code'] == '2883' for f in c['fields']}
    q2r, q2p = ledger['netRevenue/2026Q2']['value'], ledger['netProfit/2026Q2']['value']
    q3r, q3p = rec['facts']['netRevenue']['value'], rec['facts']['netProfit']['value']
    improved = int(q3r) > int(q2r) and int(q3p) > int(q2p)
    q2src = ledger['netRevenue/2026Q2']['sources'][0]
    ev_q2 = {k: q2src[k] for k in ('label', 'url', 'wrapperSha256', 'renderedHtmlSha256', 'capturedAt', 'observedAt', 'validUntil')}
    ev_q3 = dict(label='MOPS 2883 2026Q3 合併財報單季欄', url=rec['url'], sha256=rec['bodySha256'],
                 capturedAt=rec['startedAt'], observedAt=R2_OBSERVED, validUntil=None,
                 readingStatus=rec['status'], reportTitle=rec['reportTitle'])
    node.clear()
    node.update(level=1 if improved else 0)
    if not improved:
        node['gapStatus'] = 'opposing'
    node.update(reason=(f'金融業雙條件：2026Q2 淨收益 {q2r} 元、本期淨利 {q2p} 元；2026Q3 淨收益 {q3r} 元、本期淨利 {q3p} 元；'
                        + ('兩者皆增加。' if improved else '兩者均未增加，不符獲利改善。') + FIN_TAIL),
                sources=[dict(label=ev_q2['label'], url=ev_q2['url']), dict(label=ev_q3['label'], url=ev_q3['url'])],
                observedAt=R2_OBSERVED, validUntil=None)
    entry.update(status='RS33_Q3_REPORT_OBTAINED_REVIEW_NOT_DONE_NO_VALIDITY_DATE', sources=[ev_q2, ev_q3], observedAt=R2_OBSERVED,
                 validUntil=None, validUntilReason='本輪沒有核定的來源效期或最早重驗點；不以 rubric 季底自動展延。',
                 r2Reading=dict(file=ref(R2), id=rec['id']))
    entry.pop('collectionSeedIds', None)


def update_financial(financial, r2, r3):
    for company in financial['companies']:
        code = company['code']
        rec = r2.get(f'mops-{code}-2026Q3')
        if rec is None:
            continue
        for field in company['fields']:
            if field['period'] != '2026Q3':
                continue
            check = dict(url=rec['url'], startedAt=rec['startedAt'], curlExit=rec['curlExit'], httpStatus=rec['httpStatus'],
                         bodySha256=rec['bodySha256'], bytes=rec['bytes'], readingStatus=rec['status'], problems=rec['problems'])
            fact = rec['facts'].get(field['metric'])
            if code in ('2883', '2882') and fact and rec['usable']:
                field.update(value=fact['value'], unit=fact['unit'],
                             denominator='basic weighted-average share; as-reported vintage' if field['metric'] == 'eps' else 'absolute amount',
                             methodology='直接讀取合併財報單季 context，不以累計相減，不混同比較欄',
                             sources=[dict(label=f'MOPS {code} 2026Q3 合併財報單季欄', url=rec['url'], sha256=rec['bodySha256'],
                                           capturedAt=rec['startedAt'], observedAt=R2_OBSERVED, validUntil=None,
                                           readingStatus=rec['status'], reportTitle=rec['reportTitle'], value=fact['value'],
                                           unit=fact['unit'], locator=fact['locator'], context=fact['context'],
                                           unitDefinition=fact['unitDefinition'])],
                             observedAt=R2_OBSERVED, validUntil=None,
                             validUntilReason='本輪沒有核定的來源效期或最早重驗點；不預填季底',
                             status='EXTRACTED_R2_2026-12-01_VALIDITY_AND_REVIEW_NOT_DONE')
                field.pop('sourceAttempts', None)
                field.pop('collectionSeedIds', None)
            elif code in ('6781', '2327'):
                if fact is not None:
                    check['sameAsPass1'] = fact['value'] == field.get('value')
                attempts = [dict(round='r2', **check)]
                later = r3.get(f'mops-{code}-2026Q3')
                if later is not None:
                    attempts.append(dict(round='r3', url=later['url'], startedAt=later['startedAt'], curlExit=later['curlExit'],
                                         httpStatus=later['httpStatus'], bodySha256=later['bodySha256'], bytes=later['bytes'],
                                         readingStatus=later['status'], problems=later['problems']))
                field['post1130Recheck'] = attempts
            elif field['metric'] == 'bvps':
                field['status'] = 'Q3_REPORT_OBTAINED_BVPS_NOT_DERIVED'
                field['bvpsNotDerivedReason'] = (
                    '2026Q3 合併財報已取得（見 sources 外的 bvpsComponents）。原件有期末歸屬母公司權益、股本、特別股股本與庫藏股數，'
                    '但沒有期末普通股流通股數的直接 fact；換算要假設每股面額，特別股權益是否只含股本也沒拆，'
                    '且跟歷史 Q2「參考淨值」的口徑沒驗明。BVPS 保持 null。')
                field['bvpsComponents'] = dict(source=dict(url=rec['url'], sha256=rec['bodySha256'], capturedAt=rec['startedAt']),
                                               instant='2026-09-30', facts=rec.get('bvpsComponents'))
                field['validUntilReason'] = '沒有 BVPS 值就沒有效期'
                field.pop('r2Note', None)
    financial['status'] = 'RS33_CANDIDATE_R2_FINANCIAL_PARTIAL'
    return financial


def await_status(code, field):
    """RS-52 原處置不改；只寫本輪狀態。RS-52 的財因子 await 要的是舊規則 Q1／Q2 重查。"""
    if field != 'factors.財':
        return 'NO_NEW_ORIGINAL_AS_OF_2026-12-01'
    if code == '2883':
        return 'RS33_Q3_REPORT_OBTAINED_2026-12-01_MERGED_REVIEW_AND_RS52_Q1Q2_RECHECK_NOT_DONE'
    if code == '6781':
        return 'RS33_Q3_THREE_FIELDS_UNCHANGED_2026-12-01_RS52_Q1Q2_RECHECK_NOT_DONE'
    if code == '2327':
        return 'RS33_Q3_REFETCH_TIMED_OUT_TWICE_RS52_Q1Q2_RECHECK_NOT_DONE'
    return 'RS32_Q2_Q3_EXTRACTED_2026-11-16_RS52_Q1Q2_RECHECK_NOT_DONE'


def fin_metrics(code):
    return ('netRevenue', 'netProfit') if code == '2883' else ('operatingProfit',)


def source_period(src):
    m = re.search(r'SSEASON=(\d)', src.get('url', ''))
    return f'2026Q{m.group(1)}' if m else None


def source_fingerprint(src):
    return src.get('renderedHtmlSha256') or src.get('sha256')


def fin_validity(code, entry, readback, recheck=OWNER_R, known=None):
    """F-A＋無期限例外：回 (validUntil 或 None, 各期原件到期日 dict, 推導紀錄)。

    逐季判：該季必要事實全部讀回通過、指紋相同、沒有已知未解更正，才給該季原件到期日；
    原件明載期限（讀回 stated，或候選來源已記）優先，讀回「已核未載」才視同 R，「無法確認」停用。
    任一季沒給到期日，欄位停用；欄位效期取兩季與 R 的最早一天，含當日；早於觀測日不倒填。
    """
    known = KNOWN_CORRECTIONS_UNRESOLVED if known is None else known
    rows = {(r['code'], r['metric'], r['period']): r for r in readback['facts']}
    sources = {source_period(s): s for s in entry.get('sources') or []}
    facts, problems, documents = [], [], {}
    for period in ('2026Q2', '2026Q3'):
        src = sources.get(period)
        mine = []
        if src is None:
            mine.append(f'{period} 沒有來源')
        else:
            if (code, period) in known:
                mine.append(f'{period} 有已知未解更正：{known[(code, period)]}')
            stated, statuses = set(), set()
            if src.get('validUntil'):
                stated.add((src['validUntil'], '候選來源記錄的期限'))
            for metric in fin_metrics(code):
                r = rows.get((code, metric, period))
                if r is None or not r.get('verified'):
                    mine.append(f'{metric}/{period} 原件讀回缺或未通過')
                    continue
                if r.get('readSha256') != source_fingerprint(src):
                    mine.append(f'{metric}/{period} 讀回原件與候選來源指紋不同')
                    continue
                statuses.add(r.get('validityStatus'))
                if r.get('validityStatus') == 'stated':
                    stated.add((r['statedValidUntil'], f"原件明載（SHA {r['readSha256'][:12]}…，{r['statedValidUntilLocator']['text'][:40]}）"))
                facts.append(dict(metric=metric, period=period, sha256=r['readSha256'], locator=r.get('locator'),
                                  value=r.get('extractedValue'), localPath=r.get('localPath'),
                                  validityStatus=r.get('validityStatus'), validityBasis=r.get('statedValidUntilBasis')))
            if not mine:
                if 'unconfirmed' in statuses or None in statuses:
                    mine.append(f'{period} 原件期限無法確認')
                elif len({d for d, _ in stated}) > 1:
                    mine.append(f'{period} 原件期限互相矛盾：' + '、'.join(sorted(d for d, _ in stated)))
        if mine:
            documents[period] = dict(validUntil=None, basis='未核：該季不給來源效期', problems=mine)
            problems += mine
        elif stated:
            d, why = sorted(stated)[0]
            documents[period] = dict(validUntil=d, basis='stated', detail=why)
        else:
            documents[period] = dict(validUntil=recheck, basis='confirmed-absent→R（RS33-OR-20261206-3）',
                                     detail='讀回已核原件未載本件期限')
    observed = [s.get('observedAt') for s in sources.values() if s.get('observedAt')]
    until = None
    if not problems:
        until = min([d['validUntil'] for d in documents.values()] + [recheck])
        if observed and until < max(observed):
            problems.append(f'結果 {until} 早於觀測日 {max(observed)}，不倒填')
            until = None
    derivation = dict(rule='min(各季必要原件到期日, R)，含當日', earliestRecheck=recheck,
                      ownerRulings=[RULING_F_A['id'], RULING_NO_TERM['id']],
                      requiredFacts=facts, documentUntil=documents,
                      result=until, problems=problems, readback=ref(FIN_READBACK) if FIN_READBACK.exists() else None)
    return until, {p: d['validUntil'] for p, d in documents.items()}, derivation


def validity_words(until, derivation):
    """理由與效期出自同一份推導。"""
    docs = derivation['documentUntil']
    parts = []
    for p, d in docs.items():
        if d['basis'] == 'stated':
            parts.append(f'{p} 原件明載期限 {d["validUntil"]}')
        else:
            parts.append(f'{p} 原件已核未載期限，依無期限例外視同 R')
    pick = '取最早者 ' + until + ('（即 R）' if until == OWNER_R else '（早於 R）')
    return f'本人 2026-12-06 F-A：R={OWNER_R}（20 欄共用，含當日）；' + '；'.join(parts) + '；' + pick + '。R 之前讀到更正即停用，不倒填。'


def apply_fin_validity(node, entry, code, readback):
    until, docs, derivation = fin_validity(code, entry, readback)
    entry['validityDerivation'] = derivation
    if until is None:
        entry['validUntilReason'] = '依本人 2026-12-06 F-A 停用：' + '；'.join(derivation['problems'])
        return False
    for src in entry['sources']:
        src['validUntil'] = docs[source_period(src)]
    for src in node['sources']:
        src['validUntil'] = docs[source_period(src)]
    node['validUntil'] = entry['validUntil'] = until
    words = validity_words(until, derivation)
    node['reason'] = node['reason'].replace(FIN_TAIL, '會計政策、重編與合併範圍變動及獨立研究審查尚未完成；來源效期：' + words)
    entry['status'] = entry['status'].replace('_NO_VALIDITY_DATE', '') + '_OWNER_FA_VALIDITY_R'
    entry['validUntilReason'] = words
    return True


def apply_w_a(entry):
    """3231 轉：W-A 要 S1、S2、S3；只有 S1，維持停用，0.5 不改寫、validUntil null。"""
    s1 = entry['sources'][0]
    if s1.get('sha256') != S1_3231_SHA:
        raise SystemExit('3231 S1 fingerprint drifted')
    entry['status'] = 'RS54_VALUE_KEPT_OWNER_W_A_DISABLED_S2_S3_MISSING'
    entry['ownerRuling'] = dict(ruling=RULING_W_A, requiredSources=[
        dict(id='S1', what='同期法說簡報（2026Q3）', present=True, sha256=s1['sha256'], locator=s1.get('locator'),
             rawRef=s1.get('rawRef'), availableAt=s1.get('availableAt'), statedValidUntil=None),
        dict(id='S2', what='同期伺服器出貨（公司定義的出貨量或指標、單位、期間）', present=False,
             note='尚未取得；集團 AI 營收占比不算'),
        dict(id='S3', what='同期可分離的伺服器營業利益', present=False,
             note='尚未取得；部門收入或集團營益率不能代替'),
    ], result='disabled', note='未來的法說公告不是 S2 或 S3；取得原件只供下一步查核，不自動改級或恢復。')
    entry['validUntilReason'] = ('本人 2026-12-06 W-A：S1、S2、S3 缺一份就停用；目前只有 S1，維持停用，'
                                 '既有 0.5 與 gapStatus 原樣不改寫，validUntil null。')


def load_owner_1209(inventory_raw):
    """本人 2026-12-09 D1、D2、D3a 裁示紀錄。日期、範圍都從紀錄讀，不在程式寫死；紀錄跟盤點或彼此對不上就不產出。"""
    rec = json.loads(OWNER_1209.read_bytes())
    rulings = {r['id'].rsplit('-', 1)[1]: r for r in rec['rulings']}
    if len(rec['rulings']) != 3 or sorted(rulings) != ['D1', 'D2', 'D3a'] or any(r['choice'] != 'B' for r in rulings.values()):
        raise SystemExit('12/09 裁示紀錄只能有 D1、D2、D3a 各一筆，且都選 B')
    check, recheck = rec['checkDate'], rec['earliestRecheck']
    for key, r in rulings.items():
        # D1 只給效期（觀測日沿用原件）；D2、D3a 要同時給查核日與重查點。
        if r.get('validUntil') != recheck or (key == 'D1') != ('observedAt' not in r) or r.get('observedAt', check) != check:
            raise SystemExit(f"{r['id']} 的日期跟紀錄的查核日／重查點不一致")
    if not check <= recheck:
        raise SystemExit('12/09 裁示紀錄的重查點早於查核日')
    d2 = rulings['D2']['scope']
    if d2['inventorySha256'] != sha(inventory_raw) or d2['count'] != len(json.loads(inventory_raw)['sentinelPointers']):
        raise SystemExit('D2 範圍不是這份離線盤點的未知格名單')
    return rec, rulings


def owner_1209_ref(rec, ruling):
    return dict(id=ruling['id'], item=ruling['item'], choice=ruling['choice'], decidedAtTaipei=rec['decidedAtTaipei'],
                record=ref(OWNER_1209))


def apply_d1(node, entry, r54, rec, ruling):
    """D1：已取得、原件未載期限的非財來源，來源到期日視同 R；只及已取得原件，不替代缺件、不推算發布日。"""
    recheck, day = ruling['validUntil'], rec['date']
    pointer = entry['pointer']
    if not entry['sources'] or r54['validityBounds'] or any(s.get('validUntil') for s in entry['sources'] + node['sources']):
        raise SystemExit(f'{pointer} 不是「已取得、原件未載期限」的來源，D1 不適用')
    if any(recheck < s['observedAt'] for s in entry['sources']) or recheck < node['observedAt']:
        raise SystemExit(f'{pointer} 的 R 早於觀測日，不倒填')
    for src in entry['sources'] + node['sources']:
        src['validUntil'] = recheck
    node['validUntil'] = entry['validUntil'] = recheck
    node['reason'] += (f'來源效期：原件未載期限，依本人 {day} D1 裁示視同最早重驗點 R={recheck}（含當日）；'
                       '只及已取得原件，不替代缺件、不推算發布日。')
    entry['status'] += '_OWNER_1209_D1_VALIDITY_R'
    entry['validUntilReason'] = (f"本人 {day} D1（{ruling['id']}）：已取得、原件未載期限的非財來源，來源到期日視同 R={recheck}"
                                 '（含當日）。RS-54 原件沒有給效期，本輪沒有重查原件；只及已取得原件，不替代缺件、不推算發布日。')
    entry['ownerRuling'] = owner_1209_ref(rec, ruling)


def offline_unknown_reason(cell, rec, ruling):
    if cell['conclusion'] == 'LOCAL_CANDIDATE_BLOCKED':
        found = f"本機有相關原件，但內容不足以判級（{cell['contentSplit']['rule']}），原件也沒寫本件期限"
    else:
        found = '查過的本機原件沒有可判本欄的內容'
    return (f'{OFFLINE_AS_OF} 離線盤點：{found}。沒有可回溯到原件的值，所以寫成未知（level 0 加 gapStatus 未知標記），'
            f"不是判定為零；不沿用 2026-10-09-c 的舊等級。本人 {rec['date']} D2 裁示：觀測日 {ruling['observedAt']} 是查無原件的查核日，"
            f"效期 {ruling['validUntil']} 是重查點，不是原件效期。逐件定位見 {OFFLINE_INV.name} 的 {cell['cell']}。")


def apply_d2(node, entry, rec, ruling):
    observed, recheck = ruling['observedAt'], ruling['validUntil']
    node['observedAt'] = entry['observedAt'] = observed
    node['validUntil'] = entry['validUntil'] = recheck
    entry['status'] += '_OWNER_1209_D2_RECHECK_R'
    entry['validUntilReason'] = (f"本人 {rec['date']} D2（{ruling['id']}）：觀測日 {observed} 是離線盤點查無可用原件的查核日，"
                                 f'效期 {recheck} 是重查點，不是原件效期；沒有可用原件，所以來源仍是空陣列。')
    entry['ownerRuling'] = owner_1209_ref(rec, ruling)


def apply_d3a(valuation, entry, code, rec, ruling):
    """D3a：method 已是 none 的兩欄，效期寫本期不估的重查點；方法、comparable、quality、sources 都不動。"""
    cell = next((c for c in ruling['scope']['cells'] if c['code'] == code), None)
    if cell is None or valuation['method'] != 'none' or cell['pointer'] != entry['pointer']:
        raise SystemExit(f'{entry["pointer"]} 不在 D3a 範圍，或 method 不是 none')
    observed, recheck, day = ruling['observedAt'], ruling['validUntil'], rec['date']
    valuation['validUntil'] = recheck
    tail = f'效期 {recheck} 依本人 {day} D3a 裁示，是本期不估的重查點，不是估值主張'
    valuation['reason'] += tail + ('。' if code == '1303' else '；比照 1B 原文，之後有新證據可再提估值。')
    entry.update(observedAt=observed, validUntil=recheck)
    entry['status'] += '_OWNER_1209_D3A_RECHECK_R'
    entry['validUntilReason'] = (f"本人 {day} D3a（{ruling['id']}）：method 已是 none（{cell['basis']}），效期 {recheck} 是本期不估的重查點，"
                                 f'不是估值主張；觀測日 {observed} 是離線盤點確認本輪沒有重建估值原件的查核日。')
    entry['ownerRuling'] = owner_1209_ref(rec, ruling)


def load_owner_direction_1209(o1209):
    """本人 2026-12-09 方向（HA 轉，條件生效）：D3b、D5、D6 只當格式佔位。文字、日期、範圍都從紀錄讀；
    紀錄的題目必須是 12/09 裁示紀錄列為未裁的題，D4、D7、D8、R1–R3 必須列為不套。"""
    rec = json.loads(OWNER_DIR_1209.read_bytes())
    dirs = {r['id'].rsplit('-', 1)[1]: r for r in rec['directions']}
    if len(rec['directions']) != 3 or sorted(dirs) != ['D3b', 'D5', 'D6'] or any(r['choice'] != 'B' for r in dirs.values()):
        raise SystemExit('12/09 方向紀錄只能有 D3b、D5、D6 各一筆，且都選 B')
    not_ruled = {x['item'] for x in o1209['notRuled']['items']}
    if not set(dirs) <= not_ruled:
        raise SystemExit('12/09 方向紀錄的題目不在 12/09 裁示紀錄的未裁清單')
    if sorted(x['item'] for x in rec['notApplied']) != sorted(not_ruled - set(dirs)):
        raise SystemExit('12/09 方向紀錄的不套清單要剛好是其餘未裁題（D4、D7、D8、R1–R3）')
    cond = rec.get('condition') or {}
    if not cond.get('text') or not cond.get('deadlineTaipei', '').endswith('+08:00'):
        raise SystemExit('12/09 方向紀錄缺生效條件（期限要寫台北時間）')
    check, recheck = rec['checkDate'], rec['earliestRecheck']
    if not check <= recheck:
        raise SystemExit('12/09 方向紀錄的重查點早於查核日')
    d3b, d6 = dirs['D3b'], dirs['D6']
    if d3b.get('observedAt') != check or d3b.get('validUntil') != recheck or d6.get('recheck') != recheck:
        raise SystemExit('12/09 方向紀錄的日期跟紀錄的查核日／重查點不一致')
    if 'validUntil' not in d6 or d6['validUntil'] is not None:
        raise SystemExit('D6 只改說明文字，紀錄的 validUntil 必須是 null')
    cells = d3b['scope']['cells']
    if d3b['scope']['count'] != len(cells) or d3b['scope']['byMethod'] != dict(sorted(collections.Counter(c['fromMethod'] for c in cells).items())):
        raise SystemExit('D3b 紀錄的筆數或方法分布跟格清單對不上')
    if rec['date'] not in d3b['reason'] or '格式佔位' not in d3b['reason']:
        raise SystemExit('D3b 理由要寫明格式佔位與方向日期')
    if rec['date'].replace('-', '') not in d6['statusTag']:
        raise SystemExit('D6 狀態標記要帶方向日期')
    return rec, dirs


def owner_dir_ref(rec, direction):
    return dict(id=direction['id'], item=direction['item'], choice=direction['choice'], relayedAtTaipei=rec['relayedAtTaipei'],
                condition=rec['condition']['text'], role=rec['role'], record=ref(OWNER_DIR_1209))


def apply_d3b(d, entry, code, rec, direction):
    """D3b：method 不是 none 的估值整欄換成 P4 none 分支的格式佔位；舊 EPS、倍數、BVPS、legacyBasis 只留在 from。"""
    pointer = entry['pointer']
    cell = next((c for c in direction['scope']['cells'] if c['pointer'] == pointer), None)
    old = d['valuation']
    if cell is None or cell['code'] != code or old['method'] == 'none' or cell['fromMethod'] != old['method']:
        raise SystemExit(f'{pointer} 不在 D3b 範圍，或代表股／原 method 跟紀錄不符')
    observed, recheck = direction['observedAt'], direction['validUntil']
    d['valuation'] = dict(method='none', comparable=False, quality=None, sources=[], validUntil=recheck, reason=direction['reason'])
    entry.update(observedAt=observed, validUntil=recheck)
    entry['status'] += '_OWNER_DIRECTION_' + rec['date'].replace('-', '') + '_D3B_NONE_FORMAT_ONLY'
    entry['validUntilReason'] = (f"本人 {rec['date']} 方向 D3b（{direction['id']}；{rec['condition']['text']}）：本期不估，"
                                 f"method 由 {old['method']} 改 none；觀測日 {observed} 是離線盤點確認本輪沒有"
                                 f'重建估值原件的查核日，效期 {recheck} 是重查點，不是估值主張；{rec["role"]}。')
    entry['methodChange'] = dict(fromMethod=old['method'], toMethod='none', ownerDirection=owner_dir_ref(rec, direction),
                                 note=direction['keep'])
    entry['ownerDirection'] = owner_dir_ref(rec, direction)


def apply_d5(d, direction):
    """D5：標題模板只刪紀錄寫的那段佔位字，其他字不動。"""
    remove, text = direction['remove'], d['headlineTemplate']
    if text.count(remove) != 1:
        raise SystemExit(f"{d['representative']['code']} 標題模板不是剛好一處「{remove}」")
    d['headlineTemplate'] = text.replace(remove, '')


READING_WORDS = {'identity-and-single-quarter-facts-checked': '身分與單季事實已核'}


def d6_facts(field):
    src = field['sources'][0]
    if src.get('sourceFact'):
        f = src['sourceFact']
        return f"中的事實 {f['attributes']['name']}（顯示值 {f['displayValue']}）"
    if src.get('inputFacts'):
        return '中的 ' + '、'.join(f"{k}（{v['sourceFact']['attributes']['name']}）" for k, v in src['inputFacts'].items()) + '，本欄由這些事實計算'
    raise SystemExit(f"{field['entity']} {field['metric']} {field['period']} 的來源沒有可陳述的事實")


def d6_refetch(field, post1130):
    """11/30 法定補正期限後的重抓：從 post1130Recheck 的紀錄陳述，回 (狀態片段, 文字)。"""
    attempts = field.get('post1130Recheck') or []
    if not post1130:
        if attempts:
            raise SystemExit(f"{field['entity']} {field['metric']} {field['period']} 有 11/30 後重抓紀錄，狀態卻不是 11/30 後重查")
        return None, ''
    if not attempts:
        return 'POST1130_REFETCH_NOT_DONE', '11/30 法定補正期限後尚未重抓本期原件；'
    ok = [a for a in attempts if a['curlExit'] == 0 and not a['problems']]
    if ok:
        a = ok[-1]
        same = a.get('sameAsPass1')
        tag, words = {True: ('SAME', f"本欄值與 {field['observedAt']} 抽數相同"), None: ('NOT_COMPARED', '本欄沒有逐值比對')}.get(
            same, ('DIFFERENT', f"本欄值與 {field['observedAt']} 抽數不同"))
        return (f'POST1130_REFETCH_{tag}', f"{a['round']} 於 {a['startedAt']} 重抓本期原件（HTTP {a['httpStatus']}，"
                                           f"SHA {a['bodySha256'][:12]}…），{words}；")
    rounds = '、'.join(a['round'] for a in attempts)
    return 'POST1130_REFETCH_INCOMPLETE', f"{rounds} 重抓本期原件都未收全（{attempts[-1]['problems'][0]}），沒有併入；"


D6_GROUPS = {'EXTRACTED_PENDING_VALIDITY_AND_REVIEW': False, 'EXTRACTED_PENDING_POST1130_RECHECK': True}


def apply_d6(financial, rec, direction):
    """D6：status 與 validUntilReason 改寫成具體陳述；數值、口徑、來源、觀測日、效期都不動。回改寫的欄位清單。"""
    match, recheck = direction['match'], direction['recheck']
    done = []
    for company in financial['companies']:
        for field in company['fields']:
            hit_s = match['statusContains'] in str(field.get('status'))
            hit_v = match['validUntilReasonContains'] in str(field.get('validUntilReason'))
            if not (hit_s or hit_v):
                continue
            where = f"{company['code']} {field['metric']} {field['period']}"
            if not (hit_s and hit_v) or field['status'] not in D6_GROUPS:
                raise SystemExit(f'{where} 只中一半或狀態不在已知兩組，D6 不猜')
            if field['validUntil'] is not None or len(field['sources']) != 1:
                raise SystemExit(f'{where} 已有效期或來源不是一份，不是 D6 的形狀')
            src = field['sources'][0]
            reading = READING_WORDS.get(src.get('readingStatus'))
            if reading is None:
                raise SystemExit(f"{where} 的讀取狀態 {src.get('readingStatus')} 沒有對應陳述")
            tag, refetch = d6_refetch(field, D6_GROUPS[field['status']])
            field['status'] = '_'.join(x for x in (f"EXTRACTED_{field['observedAt']}", tag or 'SINGLE_QUARTER_CHECKED',
                                                   'VALIDITY_NOT_SET_REVIEW_NOT_DONE', f'RECHECK_{recheck}', direction['statusTag']))
            field['validUntilReason'] = (f"本人 {rec['date']} 方向 D6（{direction['id']}；{rec['condition']['text']}）："
                                         f"讀到 {src['label']}（觀測日 {field['observedAt']}，{reading}）{d6_facts(field)}，"
                                         f"本欄 {field.get('label') or field['metric']} {field['period']} 值 {field['value']}（{field['unit']}）；"
                                         f"{refetch}{direction['notDone']}；最早重驗點 {recheck}。{direction['placeholderWords']}")
            done.append(dict(code=company['code'], metric=field['metric'], period=field['period'], status=field['status']))
    if len(done) != direction['count']:
        raise SystemExit(f"D6 改寫 {len(done)} 欄，紀錄寫 {direction['count']} 欄")
    return done


def offline_ref(cell):
    """field-evidence 只放盤點格號、結論與相關候選的路徑、SHA、定位；摘錄與判讀在盤點檔。"""
    cands = [dict(id=c.get('id'), path=c.get('path'), sha256=c.get('sha256'), locator=c.get('locator'))
             for c in cell.get('candidates', []) if c.get('relevant')]
    return dict(file=ref(OFFLINE_INV), cell=cell['cell'], conclusion=cell['conclusion'],
                contentSplit=(cell.get('contentSplit') or {}).get('group'), relevantCandidates=cands)


def r2_records():
    data, raw = load(R2)
    return {r['id']: r for r in data['records']}, raw


def build(p4_repo, output, pass1=PASS1):
    pass1_manifest_raw, pass1_bytes = read_pass1(pass1)
    pass1_manifest = json.loads(pass1_manifest_raw)
    skeleton = json.loads(pass1_bytes['judgment-skeleton.json'])
    evidence = json.loads(pass1_bytes['field-evidence.json'])
    financial = json.loads(pass1_bytes['financial-inputs.json'])
    r2, _ = r2_records()
    r3 = {r['id']: r for r in load(R3)[0]['records']}
    fin_readback, _ = load(FIN_READBACK)
    fin_applied = []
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
    inv_raw = OFFLINE_INV.read_bytes()
    inv = json.loads(inv_raw)
    if inv['base']['commit'] != OFFLINE_BASE:
        raise SystemExit('離線盤點不是對固定候選做的')
    offline = {c['pointer']: c for c in inv['cells'] if c['pointer'] in set(inv['sentinelPointers'])}
    offline_log = []
    o1209, r1209 = load_owner_1209(inv_raw)
    d1_cells = {c['pointer']: c['code'] for c in r1209['D1']['scope']['cells']}
    d3a_cells = {c['pointer']: c['code'] for c in r1209['D3a']['scope']['cells']}
    d1_done, d3a_done = [], []
    odir, dirs1209 = load_owner_direction_1209(o1209)
    d3b_cells = {c['pointer']: c['code'] for c in dirs1209['D3b']['scope']['cells']}
    d3b_done, d5_done = [], []

    for i, d in enumerate(judgment['directions']):
        code = d['representative']['code']
        apply_d5(d, dirs1209['D5'])
        d5_done.append(f'/directions/{i}/headlineTemplate')
        for f in FACTORS:
            node = d['factors'][f]
            pointer = f'/directions/{i}/factors/{f}'
            entry = copy.deepcopy(ev_by_ptr[pointer])
            if f == '財':
                if code == '2883':
                    apply_2883(node, entry, financial, r2)
                    merge_log.append(dict(pointer=pointer, code=code, source='RS-33 r2 MOPS 2026Q3（2026-12-01 取得）'))
                elif node['level'] is None:
                    node['reason'] = ('2026Q3 合併財報在 RS-32 查詢時 MOPS 回「檔案不存在」，淨收益與淨利雙條件無法比較；'
                                      '不從舊期平移，2026-11-30 法定補正期限後重查。')
                    entry['status'] = 'FINANCIAL_Q3_NOT_OBTAINED'
                else:
                    base = node['reason'].split('會計政策')[0]
                    tail = FIN_TAIL
                    if code == '6781':
                        tail = '本次比對三欄未變：2026-12-01 重抓 2026Q3 合併財報，營益、營收、EPS 與 11/16 抽數相同；其他欄位與來源效期沒有比對；' + FIN_TAIL
                    elif code == '2327':
                        tail = '2026-12-01 兩次重抓 2026Q3 合併財報都逾時未收全，補正狀態未核；' + FIN_TAIL
                    node['reason'] = base + tail
                    entry['status'] = 'FINANCIAL_VALUES_EXTRACTED_NO_VALIDITY_DATE'
                entry['validUntilReason'] = '本輪沒有核定的來源效期或最早重驗點；不以 rubric 季底自動展延。'
                if node['level'] is not None:
                    ok = apply_fin_validity(node, entry, code, fin_readback)
                    fin_applied.append(dict(pointer=pointer, code=code, validUntil=node['validUntil'] if ok else None,
                                            problems=entry['validityDerivation']['problems']))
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
                same_bytes = bool(r54) and r54['sources'][0]['originalSha256'] == src['sha256']
                rs55_for_this = v55.get((code, f'/factors/{f}')) if same_bytes else 'not-reviewed-rs55-checked-a-different-original'
                entry['rs55'] = dict(conclusion=rs55_for_this, appliesToSha256=src['sha256'] if same_bytes else None)
                if r54:
                    entry['crossCheck'] = dict(kind='rs54-field-evidence', file=ref(RS54), field=r54['field'],
                                               rs54Value=r54['value'], rs54OriginalSha256=r54['sources'][0]['originalSha256'],
                                               rs55Conclusion=v55.get((code, r54['field'])), rs55Note=fix.get('note'))
                if (code, f) == ('1303', '轉'):
                    node['reason'] = NANYA_TURN_REASON
                    entry['status'] = 'RS52_UPDATE_MERGED_AMOUNT_RECONCILIATION_REQUIRED'
                    entry['amountReadings'] = nanya_amount_readings(src, r54, r2)
                merge_log.append(dict(pointer=pointer, code=code, source='RS-52 update', rs55=rs55_for_this))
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
                             availableAt=r54['availableAt'], validFrom=r54.get('validFrom'),
                             validUntilReason=('RS-54 validityBounds：' + '；'.join(b['basis'] for b in r54['validityBounds']))
                             if r54['validityBounds'] else 'RS-54 原件沒有給效期；本輪沒有重查，維持 null。',
                             provenance=dict(kind='rs54-field-evidence', file=ref(RS54), field=r54['field']),
                             rs55=dict(file=ref(RS55), conclusion=v55.get((code, r54['field'])), note=fix.get('note')))
                if gap:
                    entry['gapStatusProposal'] = dict(gapStatus=gap, basis=gap_basis, by='RS-33', review='需獨立研究審查')
                entry.pop('collectionSeedIds', None)
                if (code, f) == ('3231', '轉'):
                    if pointer in d1_cells:
                        raise SystemExit('3231 轉有 W-A 停用裁示，D1 不蓋過它')
                    apply_w_a(entry)
                if pointer in d1_cells:
                    if d1_cells[pointer] != code:
                        raise SystemExit(f'{pointer} 的代表股是 {code}，D1 紀錄寫 {d1_cells[pointer]}')
                    apply_d1(node, entry, r54, o1209, r1209['D1'])
                    d1_done.append(pointer)
                merge_log.append(dict(pointer=pointer, code=code, source='RS-54 v2', rs55=v55.get((code, r54['field'])),
                                      gapStatusProposal=gap))
            else:
                cell = offline.pop(pointer, None)
                if cell is None:
                    raise SystemExit(f'{pointer} 沒有原件，也不在離線盤點的未知格名單；先補盤點再重建')
                if node['level'] is not None or node.get('gapStatus') != 'pending' or node['sources']:
                    raise SystemExit(f'{pointer} 不是空白的未知格，不能套離線盤點的未知寫法')
                node['level'] = 0
                node['reason'] = offline_unknown_reason(cell, o1209, r1209['D2'])
                entry.update(status=OFFLINE_STATUS[cell['conclusion']], offlineInventory=offline_ref(cell))
                apply_d2(node, entry, o1209, r1209['D2'])
                offline_log.append(dict(pointer=pointer, code=code, cell=cell['cell'], conclusion=cell['conclusion']))
            new_entries.append(entry)

        # valuation
        pointer = f'/directions/{i}/valuation'
        entry = copy.deepcopy(ev_by_ptr[pointer])
        v = d['valuation']
        w = u52.get((code, 'valuation'))
        if v['method'] == 'none':
            v['reason'] = ('沿用原 method=none；本輪沒有重建 EPS／BVPS 或同窗倍數的原件，'
                           '不臨造估值。')
            if v.get('comparable') is None:
                # P4 none 分支的 comparable 是固定值 false（未知估值的合法寫法）；null 是以 null 冒充未知。method 不動。
                v['comparable'] = False
                entry['comparableFix'] = dict(fromValue=None, toValue=False, asOf=OFFLINE_AS_OF,
                                              basis='P4 judgment-v2 valuation none 分支 comparable const false；method 沿用 none，未改')
        if w:
            if code != '1303':
                raise SystemExit(f'unexpected RS-52 valuation withdraw for {code}')
            # 1B：照 P4 none 分支（method、comparable=false、quality=null、reason、sources、validUntil、legacyBasis），
            # 拿掉 eps／multiple／scenario 待補殼。1B 本身沒給效期；效期另由 12/09 D3a 寫重查點（見下方 apply_d3a）。
            d['valuation'] = dict(method='none', comparable=False, quality=None, sources=[], validUntil=None,
                                  legacyBasis=WITHDRAWN_BASIS, reason=NANYA_NONE_REASON)
            src = w['sources'][0]
            entry.update(status='OWNER_O6_1B_NONE_THIS_PERIOD_RS52_OLD_SCENARIO_WITHDRAWN',
                         withdraw=dict(file=ref(RS52), rows=[r['field'] for r in rs52['rows']
                                                             if r['code'] == code and r['disposition'] == 'withdraw'],
                                       source=dict(url=src['url'], sha256=src['sha256'], observedAt=src['observedAt'],
                                                   locator=src['location']),
                                       note=w['notes']),
                         methodChange=dict(
                             fromMethod=v['method'], toMethod='none', ownerRuling=NANYA_O6_RULING,
                             note=('依本人 O6 裁示 1B 改 none。comparable 照 P4 none 分支固定值 false；沒有 EPS、倍數、合理價。'
                                   '1B 本身沒有給效期（12/03 至 12/09 的候選 validUntil 是 null），效期依據見 validUntilReason。'
                                   '舊情境數字只在 directions-diff.json 的 from。'),
                             supersedes='2026-12-01 r2／r3 候選寫的「沒有改 method、維持 conditional」'))
            merge_log.append(dict(pointer=pointer, code=code, source='RS-52 withdraw ×2（valuation、valuation.eps）＋本人 O6 1B'))
        else:
            entry['status'] = 'NO_NEW_VALUATION_SOURCE_AS_OF_2026-12-01'
        entry['validUntilReason'] = '估值原件與同窗模型本輪未重建；不以 rubric 季底自動展延。'
        if pointer in d3a_cells or d['valuation']['method'] == 'none':
            apply_d3a(d['valuation'], entry, code, o1209, r1209['D3a'])
            d3a_done.append(pointer)
        else:
            apply_d3b(d, entry, code, odir, dirs1209['D3b'])
            d3b_done.append(pointer)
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
                         availableAt=r54['availableAt'], validFrom=r54.get('validFrom'),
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

    if offline:
        raise SystemExit(f'離線盤點列了未知格，候選卻沒有對應的空白格：{sorted(offline)}')
    if sorted(d1_done) != sorted(d1_cells) or sorted(d3a_done) != sorted(d3a_cells):
        raise SystemExit('12/09 D1／D3a 紀錄的格跟候選實際套用的格不一致')
    if sorted(d3b_done) != sorted(d3b_cells) or len(d5_done) != dirs1209['D5']['count']:
        raise SystemExit('12/09 方向 D3b／D5 紀錄的格跟候選實際套用的格不一致')
    financial = update_financial(financial, r2, r3)
    d6_done = apply_d6(financial, odir, dirs1209['D6'])
    field_evidence = dict(status='RS33_CANDIDATE_NOT_ADOPTABLE', bundleId=BUNDLE, entries=new_entries)
    diffs = []
    for i, (old, new) in enumerate(zip(c['directions'], judgment['directions'])):
        diffs.append({'pointer': f'/directions/{i}', 'from': old, 'to': new})

    await_rows = [dict(directionId=r['directionId'], code=r['code'], field=r['field'],
                       disposition='await_source', rs33Status=await_status(r['code'], r['field']))
                  for r in rs52['rows'] if r['disposition'] == 'await_source']
    merge = dict(schema='rs.rs33-merge-log/v1', bundleId=BUNDLE, asOf=AS_OF,
                 inputs=dict(offlineInventory=ref(OFFLINE_INV), ownerRulings1209=ref(OWNER_1209),
                             ownerDirection1209=ref(OWNER_DIR_1209), pass1Manifest=dict(path=str((PASS1 / 'manifest.json').relative_to(ROOT)), sha256=sha(pass1_manifest_raw), bytes=len(pass1_manifest_raw)), r2Readings=ref(R2), r3Readings=ref(R3), finOriginalsReadback=ref(FIN_READBACK), rs52=ref(RS52), rs54=ref(RS54), rs55=ref(RS55),
                             p4BasedOn=dict(commit=P4_COMMIT, path=C_PATH, sha256=C_SHA, bytes=len(c_raw))),
                 merged=merge_log,
                 ownerRulingsApplied=[dict(pointer='/directions/18/valuation', code='1303', **NANYA_O6_RULING),
                                      dict(pointer='/directions/0/factors/轉', code='3231', result='disabled-kept-0.5-validUntil-null',
                                           **RULING_W_A),
                                      dict(pointers='/directions/0..19/factors/財', result=fin_applied, **RULING_F_A),
                                      RULING_NO_TERM,
                                      dict(pointers=sorted(d1_done), validUntil=r1209['D1']['validUntil'],
                                           excluded=r1209['D1']['scope']['excluded'], **owner_1209_ref(o1209, r1209['D1'])),
                                      dict(pointers='offlineUnknown.cells', count=len(offline_log),
                                           observedAt=r1209['D2']['observedAt'], validUntil=r1209['D2']['validUntil'],
                                           **owner_1209_ref(o1209, r1209['D2'])),
                                      dict(pointers=sorted(d3a_done), observedAt=r1209['D3a']['observedAt'],
                                           validUntil=r1209['D3a']['validUntil'], **owner_1209_ref(o1209, r1209['D3a']))],
                 ownerDirection1209=dict(
                     relayedAtTaipei=odir['relayedAtTaipei'], condition=odir['condition'], role=odir['role'],
                     record=ref(OWNER_DIR_1209),
                     applied=[dict(pointers=sorted(d3b_done), observedAt=dirs1209['D3b']['observedAt'],
                                   validUntil=dirs1209['D3b']['validUntil'], **owner_dir_ref(odir, dirs1209['D3b'])),
                              dict(pointers=sorted(d5_done), **owner_dir_ref(odir, dirs1209['D5'])),
                              dict(fields=len(d6_done), validUntil=dirs1209['D6']['validUntil'], recheck=dirs1209['D6']['recheck'],
                                   statusCounts=dict(sorted(collections.Counter(x['status'] for x in d6_done).items())),
                                   **owner_dir_ref(odir, dirs1209['D6']))],
                     notApplied=odir['notApplied']),
                 ownerNotRuled1209=dict(items=[x['item'] for x in o1209['notRuled']['items'] if x['item'] not in dirs1209],
                                        handling=o1209['notRuled']['handling'], record=ref(OWNER_1209),
                                        note='D3b、D5、D6 改由 ownerDirection1209（條件生效的格式佔位）處理；其餘照 12/09 裁示紀錄'),
                 rs52Counts=dict(update=sum(r['disposition'] == 'update' for r in rs52['rows']),
                                 withdraw=sum(r['disposition'] == 'withdraw' for r in rs52['rows']),
                                 awaitSource=len(await_rows)),
                 rs52AwaitSource=await_rows,
                 offlineUnknown=dict(asOf=OFFLINE_AS_OF, inventory=ref(OFFLINE_INV), count=len(offline_log),
                                     rule=(f"level 0＋gapStatus pending；本人 {o1209['date']} D2：observedAt {r1209['D2']['observedAt']} "
                                           f"是查核日、validUntil {r1209['D2']['validUntil']} 是重查點，不是原件效期"),
                                     cells=offline_log),
                 rs55CorrectionsApplied=[dict(code=k[0], field=k[1], **{x: y for x, y in v.items() if x != 'reason'})
                                         for k, v in RS55_FIX.items()],
                 notApplied=['RS-55 對 3711／3443 的更正：這兩股不是 20 方向代表股，本包不收',
                             'RS-54 valuation-context.json：同窗基準、EPS 重建、可比性未做，不能填 judgment 估值'])

    output.mkdir(parents=True, exist_ok=False)
    blobs = {'judgment.json': dump(judgment), 'field-evidence.json': dump(field_evidence),
             'directions-diff.json': dump(diffs), 'rs33-merge-log.json': dump(merge),
             'financial-inputs.json': dump(financial)}
    for name in COPY_AS_IS:
        blobs[name] = pass1_bytes[name]
    for name, raw in blobs.items():
        (output / name).write_bytes(raw)
    manifest = dict(status='RS33_CANDIDATE_NOT_ADOPTABLE', bundleId=BUNDLE, asOf=AS_OF,
                    previousCandidateManifestSha256=sha(pass1_manifest_raw),
                    sources=pass1_manifest['sources'], rs29Sources=pass1_manifest['rs29Sources'],
                    rs33Inputs=merge['inputs'],
                    copiedUnchangedFromPass1=list(COPY_AS_IS),
                    offlineInventoryAsOf=OFFLINE_AS_OF,
                    notProven=['judgment 仍有 null 與空效期，P4 原 schema 與 RS-42 gate 都拒收',
                               '轉 14、缺 19、漲 19 欄依 2026-12-09 離線盤點寫成未知（level 0＋gapStatus pending），'
                               '本機原件沒有一格內容足以判級；觀測日與效期依本人 2026-12-09 D2 寫查核日與重查點，不是原件效期；'
                               '催化 19 欄仍無值；估值 ' + str(dirs1209['D3b']['scope']['count']) + ' 欄（'
                               + '、'.join(f'{k} {v}' for k, v in dirs1209['D3b']['scope']['byMethod'].items())
                               + f"）依本人 {odir['date']} 方向 D3b 改成 none 的格式佔位（{odir['condition']['text']}），"
                               '不是研究結論、沒有合理價，效期是重查點；'
                               '2 欄 none（3491 沿用、1303 本人 O6 裁 1B 本期不估）效期依本人 2026-12-09 D3a 寫重查點；'
                               '2344、3661、6446 轉的效期依本人 2026-12-09 D1 視同重查點，不是原件效期；'
                               '有值欄位中另有 5 組效期早於 2027-01-04',
                               '2882／2883 BVPS 無法從原件驗明同口徑；2327 的 11/30 後兩次重抓都逾時；1303 轉 84.2／84.0 億元差異成因待對帳',
                               '財因子 20 欄效期只依本人 2026-12-06 F-A 與無期限例外取 R=2027-03-31；未核最新版本或更正，'
                               f"financial-inputs 166 欄效期仍是 null（其中 {len(d6_done)} 欄的狀態與效期理由依本人 {odir['date']} "
                               '方向 D6 改寫成具體陳述，只是格式佔位）；獨立逐欄審尚未做',
                               f"標題模板依本人 {odir['date']} 方向 D5 刪掉佔位字；D3b 改 none 後合理價與空間沒有值，P4 對空值的呈現未確認",
                               '3231 轉依 W-A 停用（缺 S2 伺服器出貨、S3 伺服器營益），validUntil null',
                               '本人 2026-12-03（星期四）22:1x 只裁了 O6 的南亞估值選項（1B）；2026-12-06（星期日）03:5x 只裁了 3231 轉 W-A、'
                               '原 20 方向財 F-A（R=2027-03-31）與無期限例外；2026-12-09（星期三）裁了 D1、D2、D3a，'
                               + f"同日另有 D3b、D5、D6 只當格式佔位的方向（{odir['condition']['text']}），"
                               + '、'.join(x['item'] for x in odir['notApplied']) + ' 本包沒套；全包 ownerRuling／adopted、R9、'
                               'Q7-B exact 綁定未裁，也沒有獨立研究審查、P4 採用或發布'],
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
