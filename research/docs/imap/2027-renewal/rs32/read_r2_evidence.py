#!/usr/bin/env python3
"""RS-33 第 2／3 輪：讀助理核准的公開 HTTPS 回件，寫成可提交的讀取紀錄。

不上網、不重抓；只讀 .tmp/rs33/<round>-public-evidence/ 的 curl 原件與 fetch-log。
每筆按固定記錄 ID 核對核准清單、urls.txt、fetch-log.txt 的完整 URL；一筆對不上就不納入。
回件逾時、錯公司／季別、重導或無法唯一抽出單季 fact 的，一律標 recheck-required，不併入候選。
南亞 PDF 只記施工者讀到的頁面文字；施工者不是獨立覆核者。
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from verify_probe import Report  # noqa: E402
from extract_financial import extract_fact  # noqa: E402

ROOT = HERE.parents[4]
FIN_METRICS = {'2883': ('netRevenue', 'netProfit', 'eps'), '2882': ('netRevenue', 'netProfit', 'eps'),
               '6781': ('operatingProfit', 'revenue', 'eps'), '2327': ('operatingProfit', 'revenue', 'eps')}
NPC_URL = 'https://www.npc.com.tw/npcfile/public/report/premat/20261027091430748.pdf'
MOPS = 'https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID={}&SYEAR=2026&SSEASON=3&REPORT_ID=C'
APPROVED = {
    'r2': {'mops-6781-2026Q3': MOPS.format('6781'), 'mops-2327-2026Q3': MOPS.format('2327'),
           'mops-2883-2026Q3': MOPS.format('2883'), 'mops-2882-2026Q3': MOPS.format('2882'),
           'npc-20261027091430748': NPC_URL},
    'r3': {'mops-2327-2026Q3': MOPS.format('2327')},
}
NPC_RS52_SHA = '14de2446906f8f86ccc0683bbbcebd4edaabd342fe7390b4cb7f618269b693c2'
NPC_1118 = ROOT / 'research/docs/imap/rotation/rs54/originals/1303-nanya-expansion.pdf'
NPC_1118_SHA = 'ea74c4d95b399c0b987873807f0775cf481ed4112b1ec1f8e6e83b6b38d8f428'
BVPS_PARTS = ('ifrs-full:EquityAttributableToOwnersOfParent', 'ifrs-full:IssuedCapital', 'tifrs-bsci-fh:PreferredStock',
              'ifrs-full:TreasuryShares', 'tifrs-bsci-fh:ShareCapitalAwaitingRetirement',
              'tifrs-bsci-fh:NumberOfTreasuryStockAcquiredByTheCompanyAndSubsidiariesUnitShare',
              'tifrs-bsci-fh:NumberOfShareCapitalAwaitingRetirement',
              'tifrs-bsci-fh:EquivalentIssuedSharesOfAdvanceReceiptsForCommonStockUnitShare')


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def parse_log(path):
    rows = {}
    for line in path.read_text(encoding='utf-8').splitlines():
        name, url, rc, code, ctype, redirect, size, started, ended = line.split('|')
        rows[name] = dict(url=url, curlExit=int(rc.split('=')[1]), httpStatus=int(code), contentType=ctype,
                          redirectUrl=redirect or None, bytesReported=int(size), startedAt=started, endedAt=ended)
    return rows


def headers_have_location(raw):
    return any(line.lower().startswith(b'location:') for line in raw.splitlines())


def read_financial(base, name, log):
    code = name.split('-')[1]
    body = (base / f'{name}.body').read_bytes()
    headers = (base / f'{name}.headers').read_bytes()
    out = dict(id=name, code=code, period='2026Q3', **log, bodySha256=sha(body), bytes=len(body),
               headersSha256=sha(headers), stderr=(base / f'{name}.stderr').read_text(encoding='utf-8').strip() or None)
    problems = []
    if log['curlExit'] != 0:
        problems.append(f'curl exit {log["curlExit"]}：傳輸未完成')
    if log['httpStatus'] != 200 or log['redirectUrl'] or headers_have_location(headers):
        problems.append('非 200 或有轉址')
    html = body.decode('big5', errors='replace')
    out['undecodableBytesReplaced'] = html.count('\ufffd')
    title = re.search(r'<title>(.*?)</title>', html, re.S)
    out['reportTitle'] = title.group(1).strip() if title else None
    if out['reportTitle'] != f'{code} 2026Q3 Financial report':
        problems.append('報表公司或季別不符')
    if '2026Q3 Consolidated Financial Report' not in html:
        problems.append('不是合併財報')
    facts = {}
    if not problems:
        parser = Report()
        parser.feed(html)
        for metric in FIN_METRICS[code]:
            try:
                fact = extract_fact(parser, code, '2026Q3', metric)
            except Exception as exc:  # noqa: BLE001 - 原因要寫進紀錄
                problems.append(f'{metric}: {exc}')
                continue
            facts[metric] = dict(value=fact['value'], unit=fact['unit'], locator=fact['locator'],
                                 context=fact['context'], unitDefinition=fact['unitDefinition'])
    out['facts'] = facts
    if not problems and code in ('2882', '2883'):
        out['bvpsComponents'] = bvps_components(parser, code)
    out['problems'] = problems
    out['usable'] = not problems
    out['status'] = 'identity-and-single-quarter-facts-checked' if not problems else 'recheck-required-not-merged'
    return out


def bvps_components(parser, code):
    """期末 2026-09-30、無 dimension 的資產負債表 fact；只列原件數字，不推 BVPS。"""
    contexts = {k for k, v in parser.contexts.items() if v == [code, '2026-09-30']}
    out = {}
    for name in BVPS_PARTS:
        hits = [f for f in parser.facts if f['attributes'].get('name') == name and f['attributes'].get('contextref') in contexts]
        if len(hits) != 1:
            out[name] = dict(status=f'{len(hits)} facts', value=None)
            continue
        a = hits[0]['attributes']
        raw = hits[0]['displayValue'].replace(',', '')
        scale = int(a.get('scale', '0'))
        value = int(raw) * 10 ** scale if raw.lstrip('-').isdigit() else None
        out[name] = dict(value=None if value is None else str(value), unit=a.get('unitref'), displayValue=hits[0]['displayValue'],
                         scale=scale, contextref=a.get('contextref'))
    return out


def pdf_page10(raw):
    import fitz
    doc = fitz.open(stream=raw, filetype='pdf')
    lines = doc[9].get_text().splitlines()
    return [line for line in lines if '增加' in line or '自結數' in line]


def nanya_reconciliation():
    raw = NPC_1118.read_bytes()
    if sha(raw) != NPC_1118_SHA:
        return dict(status='11/18 原件 SHA 不符，未讀')
    try:
        lines = pdf_page10(raw)
    except ImportError:
        return dict(status='本機 Python 沒有 PyMuPDF，未讀')
    return dict(path=str(NPC_1118.relative_to(ROOT)), sha256=NPC_1118_SHA, page=10, lines=lines)


def read_npc(base, name, log):
    body = (base / f'{name}.body').read_bytes()
    out = dict(id=name, code='1303', **log, bodySha256=sha(body), bytes=len(body),
               headersSha256=sha((base / f'{name}.headers').read_bytes()),
               matchesRs52Sha256=sha(body) == NPC_RS52_SHA)
    problems = []
    if log['curlExit'] != 0 or log['httpStatus'] != 200 or log['redirectUrl']:
        problems.append('傳輸失敗或轉址')
    if not out['matchesRs52Sha256']:
        problems.append('回件 SHA 與 RS-52 原件不同')
    page_text = None
    try:
        import fitz  # PyMuPDF；只有 /usr/bin/python3 有
        doc = fitz.open(stream=body, filetype='pdf')
        out['pageCount'] = doc.page_count
        page_text = pdf_page10(body)
    except ImportError:
        problems.append('本機 Python 沒有 PyMuPDF，未讀頁面')
    out['executorReading'] = dict(page=10, lines=page_text,
                                  note='施工者自己讀到的 PDF 第 10 頁文字；不是獨立覆核，RS-55 沒有覆核這份 PDF')
    out['compare1118'] = nanya_reconciliation()
    out['problems'] = problems
    out['usable'] = not problems
    out['reviewStatus'] = 'reconciliation-required-not-independently-reviewed'
    return out


def check_urls(approved, urls, log):
    """回傳 (納入的記錄 ID, 不納入的原因)。只認核准清單的固定 ID 與完整 URL。"""
    excluded = {}
    url_set = set(urls)
    for rid, want in approved.items():
        reasons = []
        if rid not in log:
            reasons.append('fetch-log 沒有這筆')
        elif log[rid]['url'] != want:
            reasons.append(f'fetch-log URL 與核准不符：{log[rid]["url"]}')
        if want not in url_set:
            reasons.append('urls.txt 沒有核准 URL')
        if reasons:
            excluded[rid] = reasons
    for rid in set(log) - set(approved):
        excluded[rid] = ['不在核准清單']
    for url in url_set - set(approved.values()):
        excluded[f'urls.txt:{url}'] = ['urls.txt 有不在核准清單的 URL']
    if len(urls) != len(url_set):
        excluded['urls.txt'] = ['urls.txt 有重複 URL']
    included = [rid for rid in approved if rid not in excluded]
    return included, excluded


def read(round_name, base):
    approved = APPROVED[round_name]
    log = parse_log(base / 'fetch-log.txt')
    urls = (base / 'urls.txt').read_text(encoding='utf-8').split()
    included, excluded = check_urls(approved, urls, log)
    records = []
    for rid in sorted(included):
        rec = read_npc(base, rid, log[rid]) if rid.startswith('npc-') else read_financial(base, rid, log[rid])
        rec['approvedUrl'] = approved[rid]
        records.append(rec)
    return dict(schema='rs.rs33-public-readings/v2', round=round_name,
                approvedBy=f'RS-33-{round_name} round message（助理核准 {len(approved)} 個 GET）',
                approvedIds=sorted(approved),
                fetchTool='curl -q --proto =https --fail-with-body（不跟轉址、不帶憑證、不自動重試）',
                interpreter=f'{sys.executable} {sys.version.split()[0]}',
                urlsSha256=sha((base / 'urls.txt').read_bytes()), fetchLogSha256=sha((base / 'fetch-log.txt').read_bytes()),
                rawLocation=f'工作樹 .tmp/rs33/{round_name}-public-evidence/（不進 Git）',
                excluded={k: v for k, v in sorted(excluded.items())}, records=records)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--round', choices=sorted(APPROVED), required=True)
    parser.add_argument('--evidence', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    base = (args.evidence or ROOT / f'.tmp/rs33/{args.round}-public-evidence').resolve()
    out = read(args.round, base)
    args.output.write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(usable={r['id']: r['usable'] for r in out['records']}, excluded=out['excluded']), ensure_ascii=False))


if __name__ == '__main__':
    main()
