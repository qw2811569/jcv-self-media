#!/usr/bin/env python3
"""RS-33 12/09 上網請示清單：從離線盤點表算出每項 GET 最多能補哪幾格，依「每次 GET 上限格數」排序。

只產生清單，不連網、不執行任何請求。網址一律取自 repo 已記錄的官方入口（RS-54 collection／sources、
RS-33 HANDOFF 公開取證清單、12/04 G 批取證表），不為找網址發請求。重跑逐 byte 相同。
"""
import argparse
import gzip
import hashlib
import html
import json
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
INV = HERE / 'evidence/2026-12-09-rs33-offline-inventory.json'
COLL = ROOT / 'research/docs/imap/rotation/rs54/v2/collection.json'
OUT = HERE / 'evidence/2026-12-09-rs33-online-request.json'
MD = HERE / 'RS-33-ONLINE-REQUEST-20261209.md'
RS52 = ROOT / 'research/docs/imap/expired-evidence/rs52/disposition.json'
AS_OF_ROC = '115/11/21'  # RS-54 取件日；之後的場次才可能有新附件

CAL = 'https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id={code}&year={y}&month={m}'
DECK = 'https://mopsov.twse.com.tw/nas/STR/{name}'
NEWS = 'https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id={code}&year=115&month={m}'
NEWS_BODY = ('https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}'
             '&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id={code}&TYPEK=<sii|otc>')
FIN = 'https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID={code}&SYEAR={y}&SSEASON={q}&REPORT_ID=C'
BWIBBU = 'https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=<估值日 YYYYMMDD>&selectType=ALL&response=html'

ENTRY_SOURCES = {
    'calendar': 'RS-54 v2 collection.json calendarReadbacks[*].url',
    'deck': 'RS-54 v2 collection.json otherReadbacks[*].url（nas/STR 附件）',
    'news': 'RS-54 sources.json <code>-mops-nov；12/04 G 批取證表 proposed_public_url_not_authorized',
    'newsBody': 'RS-54 sources.json <code>-mops-<日期>-<序號> 的逐件網址格式',
    'financial': 'RS-33 HANDOFF 公開取證清單 E／F 批；RS-54 v2 otherReadbacks <code>-filing-2025q4／2026q1',
    'bwibbu': 'RS-54 v2 otherReadbacks market-twse-pe；RS-33 HANDOFF H 批',
}
COMMON_STOP = ('HTTP 非 200、有轉址、要登入或 POST、出現查詢過於頻繁或驗證頁、空頁或「查無資料」、公司或月份不符：'
               '該項立刻停，留失敗收據，不重試、不換網址')
SAVE = ('寫入 .tmp/rs33/online-<取件日>/<項目>/ 全新子目錄：原始回應 bytes、HTTP 狀態、台北取得時間、bytes、SHA-256、表頭或頁碼定位；'
        '失敗另存收據；SHA256SUMS。原件全文不進 Git，只提交 SHA 與定位')
CURL = "curl -q --proto '=https' --fail-with-body --max-redirs 0 --output <新檔> '<核准網址>'（不帶 cookie、不帶憑證）"
VALIDITY_NOTE = ('補回來的值仍要有效期：公司簡報、重大訊息、財報都不寫本件期限。轉／缺／漲／估值要本人同時准 D1'
                 '（把「原件沒寫期限，來源到期日視同 R=2027-03-31」放寬到非財因子），否則補到值也會被效期擋；'
                 '催化若原件寫明 2027Q1 日期，效期寫法另裁（D4）')


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def late_meetings(coll):
    """RS-54 11/21 讀到的 115/11 日曆：11/21 之後的場次與附件，以及附件是否已在本機。"""
    stored = {r['url'].rsplit('/', 1)[-1] for r in coll['otherReadbacks'] if r['url'].endswith('.pdf') and r.get('captureRef')}
    out = {}
    for r in coll['calendarReadbacks']:
        if '-115-11' not in r['id'] or not r.get('meetingCount'):
            continue
        code = r['id'][:4]
        raw = gzip.decompress((ROOT / r['captureRef']['path']).read_bytes()).decode('utf-8', 'replace')
        for row in re.findall(r'<tr[^>]*>(.*?)</tr>', raw, re.S):
            cells = [re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', x))).strip()
                     for x in re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', row, re.S)]
            if len(cells) >= 7 and cells[0] == code and cells[2].split(' 至 ')[0] > AS_OF_ROC:
                att = [a for a in cells[6:] if re.fullmatch(r'\d{4}\d{8}M\d{3}\.pdf', a)]
                out.setdefault(code, []).append(dict(date=cells[2], attachments=att,
                                                     alreadyLocal=bool(att) and all(a in stored for a in att)))
    return out


def company_cells(inv):
    by = {}
    for c in inv['cells']:
        b = by.setdefault(c['code'], dict(code=c['code'], name=c['name'], direction=c['direction'], factor=[], catalyst=[], valuation=[]))
        if c['field'] in ('轉', '缺', '漲') and c['conclusion'] != 'HAS_VALUE':
            b['factor'].append(c['cell'])
        elif c['field'] == '催化' and c['conclusion'] != 'HAS_VALUE':
            b['catalyst'].append(c['cell'])
        elif c['field'] == '估值' and c['conclusion'] != 'HAS_VALUE':
            b['valuation'].append(dict(cell=c['cell'], method=c['before']['method']))
    return by


def wanted(inv):
    """各空格要的原件：取 RS-52 await_source 原註的第一句（RS-52 已逐欄寫好，不另編）。"""
    rows = json.loads(RS52.read_bytes())['rows']
    cell_of = {(c['code'], c['field']): c['cell'] for c in inv['cells']}
    out = {}
    for r in rows:
        if r['disposition'] != 'await_source':
            continue
        f = {'factors.轉': '轉', 'factors.缺': '缺', 'factors.漲': '漲', 'valuation': '估值'}.get(r['field'])
        if not f or (r['code'], f) not in cell_of:
            continue
        n = r['notes'].replace('等待該欄所缺原件或必要查核。', '').strip()
        n = n.split(' 查下一份')[0].split(' 取得完整模型')[0].replace('RS 補 ', '').strip()
        out[cell_of[(r['code'], f)]] = n
    for c in inv['cells']:
        if c['field'] == '催化' and c['conclusion'] != 'HAS_VALUE':
            out[c['cell']] = '2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false'
    return out


def build():
    inv_raw = INV.read_bytes()
    inv = json.loads(inv_raw)
    coll_raw = COLL.read_bytes()
    coll = json.loads(coll_raw)
    late = late_meetings(coll)
    have_deck = {r['id'][:4] for r in coll['otherReadbacks'] if r['url'].endswith('.pdf') and r.get('captureRef')}
    hash_only = {r['id']: r['attempts'][-1]['responseSha256'] for r in coll['otherReadbacks'] if not r.get('captureRef') and r.get('usable')}
    by = company_cells(inv)
    ext = inv['blockedSplit']['ifNoTermExceptionExtended']
    items = [dict(id='D1-0GET', kind='decision', gets=0, cells=ext['directlyAffected']['cells'],
                  what='不用上網：本人裁 D1（無期限例外放寬到非財因子）',
                  entry=None, stop=None, hit='高：值與 observedAt 已在，只缺效期',
                  note=ext['directlyAffected']['why'])]
    for code, b in sorted(by.items(), key=lambda kv: kv[1]['direction']):
        fac = [x for x in b['factor'] if x != 'D16-缺']  # 2883 缺：要先有 P4 金融業缺因子規則，上網補不到
        targets = fac + b['catalyst']
        if code not in have_deck:
            months = ['10', '12'] + (['11'] if code in late else [])
            items.append(dict(
                id=f'A-{code}', kind='deck-missing', code=code, name=b['name'], direction=b['direction'],
                cells=targets, gets=len(months) + 2,
                what=f"本機沒有任何 {b['name']} 法說簡報：重抓 115/{'、'.join(sorted(months))} 法說日曆，取最多 2 份新附件",
                entry=[CAL.format(code=code, y=115, m=m) for m in sorted(months)] + [DECK.format(name='<日曆列出的附件檔名>')],
                entrySource=[ENTRY_SOURCES['calendar'], ENTRY_SOURCES['deck']],
                stop='日曆該月查無場次就停該月；有場次但沒附件就停；附件檔名已在本機就不抓；最多 2 份 PDF',
                hit=('中：Q3 法說簡報通常揭露產品或應用別營收，對轉有機會；同規格價格、未交訂單很少揭露，缺／漲預期少'
                     if code != '2883' else '低：金控法說多為財務數字，轉／漲要分部淨收益與費率'),
                note=('11/26 場次在 11/21 時還沒附件' if code == '6442' else None)))
        else:
            reuse = late.get(code, [])
            items.append(dict(
                id=f'B-{code}', kind='deck-update', code=code, name=b['name'], direction=b['direction'],
                cells=targets, gets=2,
                what=f"{b['name']}：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份",
                entry=[CAL.format(code=code, y=115, m='12'), DECK.format(name='<新附件檔名>')],
                entrySource=[ENTRY_SOURCES['calendar'], ENTRY_SOURCES['deck']],
                stop='日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF',
                hit=('低：本機已有該公司 Q3 簡報；' + (f"11/21 之後的 11 月場次（{'、'.join(m['date'] for m in reuse)}）都沿用同一份" if reuse
                                                    else '11 月場次的附件都已在本機') + '；下一份新財報簡報通常在 2027 年第一季法說'),
                lateNovemberMeetings=reuse))
        items.append(dict(
            id=f'C-{code}', kind='news', code=code, name=b['name'], direction=b['direction'],
            cells=targets, gets=(3 if code == '2883' else 4),
            what=(f"{b['name']}：重大訊息列表 " + ('115/12（11 月全月已在 12/04 取得）' if code == '2883' else '115/11 全月與 115/12')
                  + '，標題相關才抓逐件正文，最多 2 件'),
            entry=([] if code == '2883' else [NEWS.format(code=code, m='11')]) + [NEWS.format(code=code, m='12'), NEWS_BODY.replace('{code}', code)],
            entrySource=[ENTRY_SOURCES['news'], ENTRY_SOURCES['newsBody']],
            stop='列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件',
            hit='低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告'))
        if b['valuation'] and b['valuation'][0]['method'] in ('pe', 'conditional'):
            v = b['valuation'][0]
            items.append(dict(
                id=f'E-{code}', kind='financial', code=code, name=b['name'], direction=b['direction'],
                cells=[], inputsFor=[v['cell']], gets=2,
                what=f"{b['name']}：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入",
                entry=[FIN.format(code=code, y=2025, q=4), FIN.format(code=code, y=2026, q=1)],
                entrySource=[ENTRY_SOURCES['financial']],
                stop='回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄',
                hit='輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究',
                rs54ResponseSha256={q: hash_only.get(f'{code}-filing-{q}') for q in ('2025q4', '2026q1') if hash_only.get(f'{code}-filing-{q}')} or None))
    items.append(dict(id='H-BWIBBU', kind='market', cells=[], gets=1,
                      inputsFor=[c['cell'] for c in inv['cells'] if c['field'] == '估值' and c['conclusion'] != 'HAS_VALUE'],
                      what='估值日 TWSE 上市個股本益比、淨值比、收盤價（一次全市場）',
                      entry=[BWIBBU], entrySource=[ENTRY_SOURCES['bwibbu']],
                      stop='估值日要先由助理指定；非交易日或回空表就停',
                      hit='輸入高、整格 0：只給同日價格與市場倍數，可比倍數仍是研究選擇'))
    for it in items:
        it['upperCellsPerGet'] = (None if it['gets'] == 0 else round(len(it['cells']) / it['gets'], 2))
    hit_rank = {'高': 0, '中': 1, '低': 2, '輸': 3}
    items.sort(key=lambda it: (it['gets'] != 0, -(it['upperCellsPerGet'] or 0), hit_rank[it['hit'][0]], it['id']))
    waves = dict(
        first=dict(ids=[it['id'] for it in items if it['kind'] in ('decision', 'deck-missing')],
                   why='D1 不花 GET；本機完全沒有簡報的 7 家，一份 Q3 簡報最有機會補轉'),
        second=dict(ids=[it['id'] for it in items if it['kind'] in ('financial', 'market')],
                    why='估值輸入；只有本人也要在續期前處理估值（倍數依據、口徑）才值得抓'),
        last=dict(ids=[it['id'] for it in items if it['kind'] in ('deck-update', 'news')],
                  why='預期命中低：11 月會後場次都沿用舊簡報；重大訊息標題多不足以補欄'))
    gets = {k: sum(it['gets'] for it in items if it['id'] in w['ids']) for k, w in waves.items()}
    no_get = dict(
        headline=dict(cells=[c['cell'] for c in inv['cells'] if c['field'] == '標題'],
                      why='標題是研究結論，前四項有據後才寫；不是抓得到的原件'),
        financialGap=dict(cells=['D16-缺'], why='要先有 P4 該版金融業缺因子適用規則（RS-52 原註）'),
        disabled=dict(cells=['D01-轉'], why='本人 W-A 停用：S2 伺服器出貨在緯創 IR（12/06 回 403），S3 季報 PDF 要 POST 下載；要另請示，不在本表'),
        valuationMultiple=dict(why='可比倍數是研究選擇，抓不到「正確倍數」；E／H 只給輸入'))
    want = wanted(inv)
    for it in items:
        it['wanted'] = {c: want.get(c) for c in it['cells']} or None
    return dict(schema='rs33-online-request/v1', wantedPerCell=want, rs52=dict(path=str(RS52.relative_to(ROOT)), sha256=sha(RS52.read_bytes())), asOf='2026-12-09', executed=False, network='本清單產生時零網路請求',
                inputs=dict(inventory=dict(path=str(INV.relative_to(ROOT)), sha256=sha(inv_raw)),
                            rs54Collection=dict(path=str(COLL.relative_to(ROOT)), sha256=sha(coll_raw))),
                ordering='每次 GET 上限格數（上限＝內容到位且效期可寫；不是預期值），同分再看預期命中',
                validity=VALIDITY_NOTE, commonStop=COMMON_STOP, save=SAVE, curl=CURL,
                pacing='同一主機兩次請求至少間隔 3 秒；連續 3 次失敗整批停',
                waves=waves, waveGets=gets, totalGets=sum(it['gets'] for it in items), items=items, notByGet=no_get)


def render_md(req):
    out = ['# RS-33 上網請示清單（2026-12-09（星期三）產生，未執行）', '',
           f"由 `make_online_request.py` 從離線盤點表產生；機器版 `evidence/2026-12-09-rs33-online-request.json`。{req['network']}；網址都取自 repo 已記錄的官方入口。", '',
           f"**排序**：{req['ordering']}。", '', f"**效期前提**：{req['validity']}。", '',
           f"**共同停點（每項都適用，表內只列各項自己的停點）**：{req['commonStop']}。", '', f"**回存**：{req['save']}。", '',
           f"**取法**：`{req['curl']}`；{req['pacing']}。", '',
           '## 建議分批', '']
    for k, label in (('first', '第一批'), ('second', '第二批'), ('last', '最後')):
        w = req['waves'][k]
        out.append(f"- **{label}**（{req['waveGets'][k]} 次 GET）：{w['why']}。")
    out += ['', f"全表上限 {req['totalGets']} 次 GET。", '',
            '## 逐項', '', '| # | 項目 | 方向／代表股 | 補哪幾格 | GET 上限 | 每 GET 上限格數 | 預期命中 | 官方入口 | 停點 |',
            '| ---: | --- | --- | --- | ---: | ---: | --- | --- | --- |']
    for n, it in enumerate(req['items'], 1):
        who = f"{it.get('direction', '—')}／{it.get('code', '—')} {it.get('name', '')}".strip() if it.get('code') else '—'
        cells = '、'.join(it['cells']) or ('輸入：' + '、'.join(it.get('inputsFor', [])) if it.get('inputsFor') else '—')
        entry = '<br>'.join(f'`{u}`' for u in (it['entry'] or [])) or '—'
        ratio = '—' if it['upperCellsPerGet'] is None else it['upperCellsPerGet']
        out.append(f"| {n} | {it['id']}：{it['what']} | {who} | {cells} | {it['gets']} | {ratio} | {it['hit']} | {entry} | {it['stop'] or '—'} |")
    out += ['', '## 各格要的原件', '', '轉／缺／漲／估值取 RS-52 await_source 原註，不另編。', '']
    out += [f"- {k}：{v}" for k, v in sorted(req['wantedPerCell'].items())]
    out += ['', '## 上網也補不到的', '']
    for k, v in req['notByGet'].items():
        out.append(f"- {k}：{'、'.join(v.get('cells', [])) or '—'}（{v['why']}）")
    return ('\n'.join(out) + '\n').encode('utf-8')


def dump(v):
    return (json.dumps(v, ensure_ascii=False, indent=1) + '\n').encode('utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=OUT)
    parser.add_argument('--md', type=Path, default=MD)
    args = parser.parse_args()
    req = build()
    for path, raw in ((args.output, dump(req)), (args.md, render_md(req))):
        path.write_bytes(raw)
        print(path.name, sha(raw), len(raw))


if __name__ == '__main__':
    main()
