"""Refresh six official TDCC snapshots, preserving signed adjustment rows."""
import hashlib
import html
import http.cookiejar
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DEST = ROOT / 'raw-flow'
URL = 'https://www.tdcc.com.tw/portal/zh/smWeb/qryStock'


def parse_table(source, code, day):
    rows = []
    for tr in re.findall(r'<tr\b[\s\S]*?</tr>', source, re.I):
        cells = [html.unescape(re.sub(r'<[^>]+>', '', c)).strip()
                 for c in re.findall(r'<td[^>]*>([\s\S]*?)</td>', tr, re.I)]
        if len(cells) != 5 or not cells[0].isdigit():
            continue
        level, label, holders, shares, percent = cells
        # Adjustment rows have empty holders and negative shares: both are valid.
        rows.append({'date': day, 'stock_id': code, 'level': int(level),
                     'label': label,
                     'holders': int(holders.replace(',', '')) if holders else None,
                     'shares': int(shares.replace(',', '')),
                     'percent': float(percent) if percent else None,
                     'is_adjustment': '調整' in label})
    assert {r['level'] for r in rows if r['level'] <= 15} == set(range(1, 16))
    total = [r for r in rows if ''.join(r['label'].split()) == '合計']
    assert len(total) == 1
    assert sum(r['shares'] for r in rows if r is not total[0]) == total[0]['shares']
    return rows


def main():
    DEST.mkdir(exist_ok=True)
    receipts = []
    for code in ['2344', '6274', '3017']:
        all_rows = []
        for day in ['20260821', '20260911']:
            opener = urllib.request.build_opener(
                urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
            initial = opener.open(URL, timeout=20).read().decode('utf-8')
            token = re.search(r'name="SYNCHRONIZER_TOKEN" value="([^"]+)"', initial).group(1)
            firdate = re.search(r'name="firDate" value="([^"]+)"', initial).group(1)
            params = {'SYNCHRONIZER_TOKEN': token, 'SYNCHRONIZER_URI': '/portal/zh/smWeb/qryStock',
                      'method': 'submit', 'firDate': firdate, 'scaDate': day,
                      'sqlMethod': 'StockNo', 'stockNo': code, 'stockName': ''}
            body = opener.open(URL, urllib.parse.urlencode(params).encode(), timeout=20).read()
            source = body.decode('utf-8')
            assert re.search(r'<option\b[^>]*value="' + day + r'"[^>]*selected', source), (code, day)
            assert re.search(r'name="stockNo"[^>]*value="' + code + '"', source), (code, day)
            rows = parse_table(source, code, day)
            all_rows.extend(rows)
            # Only ephemeral CSRF form values are redacted; the official table is unchanged.
            saved = re.sub(r'(name="SYNCHRONIZER_TOKEN" value=")[^"]+', r'\1[REDACTED]', source)
            file = DEST / f'{code}-tdcc-{day}.html'
            file.write_text(saved)
            adjustments = [r for r in rows if r['is_adjustment']]
            receipts.append({'code': code, 'date': day, 'url': URL, 'method': 'POST',
                             'rows': len(rows), 'adjustments': adjustments,
                             'html': file.name, 'response_sha256': hashlib.sha256(body).hexdigest(),
                             'saved_redacted_sha256': hashlib.sha256(saved.encode()).hexdigest(),
                             'signed_share_reconciliation': 'PASS'})
        (DEST / f'{code}-official-tdcc-history.json').write_text(
            json.dumps({'status': 200, 'source': URL, 'data': all_rows}, ensure_ascii=False, indent=2) + '\n')
    (ROOT / 'tdcc-adjustment-receipts.json').write_text(json.dumps(receipts, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps([{'code': r['code'], 'date': r['date'],
                      'adjustment_shares': [x['shares'] for x in r['adjustments']],
                      'status': r['signed_share_reconciliation']} for r in receipts], ensure_ascii=False))


if __name__ == '__main__':
    main()
