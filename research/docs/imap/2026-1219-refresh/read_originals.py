#!/usr/bin/env python3
"""從已核 SHA 的原件抽財報數字、核對簡報短引；不上網。輸出 evidence/financial-facts.json。"""
import argparse
from decimal import Decimal
import gzip
import hashlib
import json
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
RS53 = 'research/docs/imap/rotation/rs53/originals/'
RAW = 'lecture/新手投資講座/完整備課網站驗收/2026-09-20-R76/research/raw/'
FILING = 'https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID={}&SYEAR={}&SSEASON={}&REPORT_ID=C'
CONCEPTS = {'operatingProfit': 'ProfitLossFromOperatingActivities', 'revenue': 'Revenue',
            'basicEps': 'BasicEarningsLossPerShare', 'dilutedEps': 'DilutedEarningsLossPerShare',
            'ownersProfit': 'ProfitLossAttributableToOwnersOfParent'}
# root：repo＝本 repo；courses＝jcv-courses 10/9 舊私有 clone；online＝12/10 取件收據。後兩者的原件不進 Git。
ORIGINALS = [
    ('3231-2026Q1', 'courses', RAW + 'mops-3231-2026Q1.big5.html', '8bea16bbd8946111434abda044404df7dca8212a8cf6012ed78355beccbe4225'),
    ('3231-2026Q2', 'repo', RS53 + 'financial-3231-2026Q2-c513fc0bcd7d8d12.html.gz', None),
    ('3231-2026Q3', 'repo', RS53 + 'financial-3231-2026Q3-0d0fb44a4a1a01ce.html.gz', 'c52d7461630105379954ec2c339eca78eadb1ea8b54a0e196c993b55d65deb46'),
    ('3017-2025Q4', 'online', 'E-3017-2025Q4.body', '7d13b8b237bee2b59e465f8c1dcaa2ec37f5b8863c592e2a687ed757f197b9a1'),
    ('3017-2026Q1', 'online', 'E-3017-2026Q1.body', '687aeefd776bb23ec3f214fae707b7b9e2b0d669650bec3383c4dcd12117546e'),
    ('3017-2026Q2', 'repo', RS53 + 'financial-3017-2026Q2-d8c0068b9ec25bc8.html.gz', None),
    ('3017-2026Q3', 'repo', RS53 + 'financial-3017-2026Q3-48e94c5277161fb5.html.gz', 'e6dffabe11365a2df0d6e4cb780a202482cb6563ff118eaafd9302bfc46a06c4'),
    ('6213-2025Q4', 'online', 'E-6213-2025Q4.body', 'aa2bd5e4afa36318657969aa3a9ca0cd853ff7fd8bd1794a2b32d874711dc2cf'),
    ('6213-2026Q1', 'online', 'E-6213-2026Q1.body', 'bd779ab0dd6245f25c1939294750474761da2a78bd9d98d0c158750b85923939'),
    ('6213-2026Q2', 'repo', RS53 + 'financial-6213-2026Q2-69c85e8452ec8711.html.gz', None),
    ('6213-2026Q3', 'repo', RS53 + 'financial-6213-2026Q3-65413f43c45d6ba0.html.gz', '99736f68589a1739c8e5908e82f50d21f6aaffaca695a3b4ba4135a1928213be'),
]
# 檔名尾碼就是解壓後內容 SHA 的前 16 碼（RS-53 的命名），Q2 三份用它核。
NAME_SHA = re.compile(r'-([0-9a-f]{16})\.html\.gz$')


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def decode(raw):
    for encoding in ('utf-8', 'big5', 'cp950'):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    return raw.decode('cp950', 'replace')


def extract(text, code, year, season):
    """只收該公司、合併、無維度的 context；同一期間同一科目必須唯一。"""
    require(re.search(rf'<title[^>]*>\s*{code} {year}Q{season} Financial report\s*</title>', text, re.I), f'wrong report {code} {year}Q{season}')
    require(f'{year}Q{season} Consolidated Financial Report' in text, 'not the consolidated report')
    contexts = {}
    for cid, body in re.findall(r'<xbrli:context id="([^"]+)"[^>]*>(.*?)</xbrli:context>', text, re.S | re.I):
        start, end = (re.search(rf'<xbrli:{tag}>([\d-]+)<', body, re.I) for tag in ('startDate', 'endDate'))
        entity = re.search(r'<xbrli:identifier[^>]*>\s*(\w+)\s*<', body, re.I)
        if start and end and entity and entity[1] == code and not re.search('segment|scenario', body, re.I):
            contexts[cid] = (start[1], end[1])
    facts = {}
    for attrs, shown in re.findall(r'<ix:nonfraction([^>]*)>(.*?)</ix:nonfraction>', text, re.S | re.I):
        get = lambda key: (re.search(rf'{key}="([^"]*)"', attrs, re.I) or [None, ''])[1]
        metric = next((m for m, c in CONCEPTS.items() if get('name') == 'ifrs-full:' + c), None)
        if not metric or get('contextref') not in contexts:
            continue
        require(get('format') == 'ixt:numdotdecimal', 'unexpected number format')
        require(get('unitref') == ('EarningsPerShare' if metric.endswith('Eps') else 'TWD'), 'unexpected unit')
        value = Decimal(re.sub(r'<[^>]+>|[,\s]', '', shown)) * Decimal(10) ** int(get('scale') or 0)
        value = format(-value if get('sign') == '-' else value, 'f')
        key = metric + '/' + '..'.join(contexts[get('contextref')])
        require(facts.get(key, value) == value, 'ambiguous fact ' + key)
        facts[key] = value
    return dict(sorted(facts.items()))


def check_decks(decks, texts):
    """短引必須逐字出現在指定頁（忽略空白）；看圖才讀得出的版面關係另標 visual。"""
    squeeze = lambda value: re.sub(r'\s+', '', value)
    for deck in decks:
        pages = dict((int(n), body) for n, body in re.findall(r'--- (?:第 |p)(\d+)(?: 頁)? ---\n(.*?)(?=\n--- |\Z)', texts[deck['code']], re.S))
        require(len(pages) == deck['pages'], 'deck page count ' + deck['code'])
        for quote in deck['quotes']:
            require(squeeze(quote['text']) in squeeze(pages[quote['page']]), f"quote not on page: {deck['code']} p.{quote['page']} {quote['text']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--courses', type=Path, required=True)
    parser.add_argument('--online', type=Path, required=True)
    parser.add_argument('--handoff', type=Path, required=True, help='法說簡報全文資料夾')
    parser.add_argument('--deck-3017-text', type=Path, required=True)
    args = parser.parse_args()
    roots = {'repo': ROOT, 'courses': args.courses, 'online': args.online}
    rows = []
    for ident, where, path, expected in ORIGINALS:
        raw = (roots[where] / path).read_bytes()
        content = gzip.decompress(raw) if path.endswith('.gz') else raw
        if expected:
            require(sha(raw) == expected, 'original drift ' + ident)
        tail = NAME_SHA.search(path)
        if tail:
            require(sha(content).startswith(tail[1]), 'content drift ' + ident)
        code, period = ident.split('-')
        rows.append(dict(id=ident, url=FILING.format(code, period[:4], period[5]), root=where, path=path,
                         sha256=sha(raw), contentSha256=sha(content), statedTerm=None,
                         facts=extract(decode(content), code, int(period[:4]), int(period[5]))))
    decks = json.loads((HERE / 'evidence/deck-readings.json').read_text('utf-8'))['decks']
    for deck in decks:
        require(sha((ROOT / deck['path']).read_bytes()) == deck['sha256'], 'deck drift ' + deck['code'])
    check_decks(decks, {'3231': (args.handoff / '3231-緯創-20261111.md').read_text('utf-8'),
                        '6213': (args.handoff / '6213-聯茂-20261117.md').read_text('utf-8'),
                        '3017': args.deck_3017_text.read_text('utf-8')})
    out = dict(schema='imap-1219-financial-facts/v1', unit='TWD；EPS 為 TWD/share', note='合併財報原值，未重算；期間鍵是 起日..訖日', originals=rows)
    (HERE / 'evidence/financial-facts.json').write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    print(json.dumps({'originals': len(rows), 'facts': sum(len(r['facts']) for r in rows), 'quotes': sum(len(d['quotes']) for d in decks)}))


if __name__ == '__main__':
    main()
