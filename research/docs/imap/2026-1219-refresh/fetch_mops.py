#!/usr/bin/env python3
"""12/19 課堂版的 MOPS 取件器：一次呼叫只打一個 GET，只認核准清單的四項。

規則（HA 12/10 轉本人核准）：只打 mopsov.twse.com.tw、合計最多 10 次、兩次至少隔 10 秒；
非 200、轉址、403／429、驗證頁、查詢過於頻繁、空頁就寫 STOP 檔，之後一律拒絕再打。
"""
import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
import time

TAIPEI = timezone(timedelta(hours=8))
LIMIT = 10
MIN_GAP_SECONDS = 10
BASE = 'https://mopsov.twse.com.tw'
ITEM_LIMITS = {'B-3017': 2, 'C-3017': 4, 'E-3017': 2, 'E-6213': 2}
NEWS = BASE + '/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3017&year=115&month={}'
FILING = BASE + '/server-java/t164sb01?step=1&CO_ID={}&SYEAR={}&SSEASON={}&REPORT_ID=C'
FIXED = {
    'E-6213-2025Q4': ('E-6213', FILING.format(6213, 2025, 4)),
    'E-3017-2025Q4': ('E-3017', FILING.format(3017, 2025, 4)),
    'E-6213-2026Q1': ('E-6213', FILING.format(6213, 2026, 1)),
    'E-3017-2026Q1': ('E-3017', FILING.format(3017, 2026, 1)),
    'B-3017-calendar-115-12': ('B-3017', BASE + '/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=3017&year=115&month=12'),
    'C-3017-list-115-11': ('C-3017', NEWS.format(11)),
    'C-3017-list-115-12': ('C-3017', NEWS.format(12)),
}
# 這兩類要看過清單才知道網址，所以只限格式；條數由 ITEM_LIMITS 卡住。
DYNAMIC = {
    'B-3017': re.compile(re.escape(BASE) + r'/nas/STR/3017\d{8}M\d{3}\.pdf'),
    'C-3017': re.compile(re.escape(BASE) + r'/mops/web/ajax_t05st01\?encodeURIComponent=1&firstin=true&step=2&off=1'
                         r'&year=115&month=1[12]&seq_no=\d+&spoke_time=\d+&spoke_date=2026\d{4}&co_id=3017&TYPEK=(?:sii|otc)'),
}
BLOCKED = ('過於頻繁', '驗證碼', 'captcha', '安全性考量', 'access denied', 'forbidden', 'for security reasons', 'too many requests')


def resolve(request_id, url=None):
    if request_id in FIXED:
        item, fixed = FIXED[request_id]
        if url not in (None, fixed):
            raise ValueError('固定項目不可換網址')
        return item, fixed
    item = request_id[:6]
    if item not in DYNAMIC or not url or not DYNAMIC[item].fullmatch(url):
        raise ValueError('不在核准清單')
    return item, url


def blocked_reason(status, body):
    """回傳要停的理由；None 代表回應可用。"""
    if status != 200:
        return f'HTTP {status}'
    if len(body) < 200:
        return 'empty-or-too-short'
    if body[:5] == b'%PDF-':
        return None
    text = (body.decode('utf-8', 'ignore') + body.decode('big5', 'ignore')).lower()
    # 財報全文很長，裡面的字不當成擋頁；擋頁都是短頁。
    if len(body) < 20000:
        for word in BLOCKED:
            if word in text:
                return 'blocked-page:' + word
    return None


def load_ledger(root):
    path = root / 'get-ledger.json'
    return json.loads(path.read_text('utf-8')) if path.exists() else {
        'schema': 'imap-1219-get-ledger/v1', 'limit': LIMIT, 'host': 'mopsov.twse.com.tw', 'count': 0, 'gets': []}


def admit(ledger, stopped, item, url, now):
    """發出請求前的所有檢查；不過就丟例外，不打網路。回傳還要等幾秒。"""
    if stopped:
        raise RuntimeError('已停：STOP 檔存在，不再請求')
    if ledger['count'] != len(ledger['gets']) or ledger['count'] >= LIMIT:
        raise RuntimeError('GET 已到上限或帳本不一致')
    if any(row['url'] == url for row in ledger['gets']):
        raise RuntimeError('同一網址不重試')
    if sum(row['item'] == item for row in ledger['gets']) >= ITEM_LIMITS[item]:
        raise RuntimeError(item + ' 已到該項上限')
    if not ledger['gets']:
        return 0
    last = datetime.fromisoformat(ledger['gets'][-1]['finishedAt'])
    return max(0, MIN_GAP_SECONDS + 1 - (now - last).total_seconds())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, required=True)
    parser.add_argument('--id', required=True)
    parser.add_argument('--url')
    args = parser.parse_args()
    item, url = resolve(args.id, args.url)
    if not re.fullmatch(r'[A-Za-z0-9-]+', args.id):
        raise ValueError('unsafe id')
    ledger = load_ledger(args.root)
    time.sleep(admit(ledger, (args.root / 'STOP').exists(), item, url, datetime.now(TAIPEI)))
    body_path, head_path = args.root / f'{args.id}.body', args.root / f'{args.id}.headers'
    if body_path.exists():
        raise RuntimeError('原始回應已存在，不覆寫')
    row = dict(n=ledger['count'] + 1, id=args.id, item=item, url=url, startedAt=datetime.now(TAIPEI).isoformat())
    result = subprocess.run(['curl', '-q', '-sS', '--proto', '=https', '--max-redirs', '0', '--max-time', '90',
                             '--dump-header', str(head_path), '--output', str(body_path), '--write-out', '%{http_code}', url],
                            capture_output=True, text=True, check=False)
    body = body_path.read_bytes() if body_path.exists() else b''
    status = int(result.stdout) if result.stdout.isdigit() else 0
    reason = f'curl exit {result.returncode}' if result.returncode else blocked_reason(status, body)
    row.update(finishedAt=datetime.now(TAIPEI).isoformat(), httpStatus=status, curlExit=result.returncode,
               bytes=len(body), sha256=hashlib.sha256(body).hexdigest(), bodyPath=body_path.name, stopReason=reason)
    ledger['gets'].append(row)
    ledger['count'] += 1
    (args.root / 'get-ledger.json').write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    (args.root / 'GET-COUNT').write_text(f"{ledger['count']}/{LIMIT}\n", 'utf-8')
    if reason:
        (args.root / 'STOP').write_text(json.dumps(row, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    print(json.dumps(row, ensure_ascii=False))
    return 3 if reason else 0


if __name__ == '__main__':
    raise SystemExit(main())
