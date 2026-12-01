#!/usr/bin/env python3
"""RS-33 第 2 輪：讀助理核准的 5 個公開 HTTPS 回件，寫成可提交的讀取紀錄。

不上網、不重抓；只讀 .tmp/rs33/r2-public-evidence/ 的 curl 原件與 fetch-log。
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
NPC_RS52_SHA = '14de2446906f8f86ccc0683bbbcebd4edaabd342fe7390b4cb7f618269b693c2'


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
    out['problems'] = problems
    out['usable'] = not problems
    out['status'] = 'identity-and-single-quarter-facts-checked' if not problems else 'recheck-required-not-merged'
    return out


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
        page_text = [line for line in doc[9].get_text().splitlines() if '84.2' in line]
    except ImportError:
        problems.append('本機 Python 沒有 PyMuPDF，未讀頁面')
    out['executorReading'] = dict(page=10, lines=page_text,
                                  note='施工者自己讀到的 PDF 第 10 頁文字；不是獨立覆核，RS-55 沒有覆核這份 PDF')
    out['problems'] = problems
    out['usable'] = not problems
    out['reviewStatus'] = 'reconciliation-required-not-independently-reviewed'
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--evidence', type=Path, default=ROOT / '.tmp/rs33/r2-public-evidence')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    base = args.evidence.resolve()
    log = parse_log(base / 'fetch-log.txt')
    urls = (base / 'urls.txt').read_text(encoding='utf-8').split()
    if len(urls) != 5 or urls[-1] != NPC_URL or set(log) != {
            'mops-6781-2026Q3', 'mops-2327-2026Q3', 'mops-2883-2026Q3', 'mops-2882-2026Q3', 'npc-20261027091430748'}:
        raise SystemExit('fetch set differs from the five approved GETs')
    records = [read_financial(base, n, log[n]) for n in sorted(log) if n.startswith('mops-')]
    records.append(read_npc(base, 'npc-20261027091430748', log['npc-20261027091430748']))
    out = dict(schema='rs.rs33-r2-public-readings/v1', approvedBy='RS-33-r2 round message（助理核准 5 個 GET）',
               fetchTool='curl -q --proto =https --fail-with-body --max-time 60 --connect-timeout 20（不跟轉址、不帶憑證）',
               interpreter=f'{sys.executable} {sys.version.split()[0]}',
               urlsSha256=sha((base / 'urls.txt').read_bytes()), fetchLogSha256=sha((base / 'fetch-log.txt').read_bytes()),
               rawLocation='工作樹 .tmp/rs33/r2-public-evidence/（不進 Git）', records=records)
    args.output.write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({r['id']: r['usable'] for r in records}, ensure_ascii=False))


if __name__ == '__main__':
    main()
