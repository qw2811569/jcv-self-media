"""Refresh a bounded institutional-flow comparison on one common window."""
import concurrent.futures
import datetime
import hashlib
import json
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / 'raw-flow'
RAW.mkdir(exist_ok=True)
token = ''
for line in Path('.env.local').read_text().splitlines():
    if line.startswith('FINMIND_TOKEN='):
        token = line.split('=', 1)[1].strip().strip('"').strip("'")
CODES = ['3231', '2376', '8210', '6274', '2344', '3017', '3443', '6442']

def fetch(code):
    params = {'dataset': 'TaiwanStockInstitutionalInvestorsBuySell', 'data_id': code,
              'start_date': '2026-08-19', 'end_date': '2026-09-15'}
    url = 'https://api.finmindtrade.com/api/v4/data?' + urllib.parse.urlencode(params)
    headers = {'User-Agent': 'Mozilla/5.0'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=35) as response:
            raw = response.read()
        data = json.loads(raw)
        assert data.get('status') == 200 and data.get('data'), 'empty data'
        assert all(r['stock_id'] == code and '2026-08-19' <= r['date'] <= '2026-09-15' for r in data['data'])
        (RAW / f'{code}.json').write_bytes(raw)
        return {'code': code, 'url': url, 'rows': len(data['data']),
                'first': min(r['date'] for r in data['data']), 'last': max(r['date'] for r in data['data']),
                'sha256': hashlib.sha256(raw).hexdigest(), 'status': 'saved'}
    except Exception as error:
        return {'code': code, 'status': 'failed', 'error_type': type(error).__name__}

with concurrent.futures.ThreadPoolExecutor(max_workers=3) as executor:
    receipts = list(executor.map(fetch, CODES))
(ROOT / 'flow-source-receipts.json').write_text(json.dumps(receipts, ensure_ascii=False, indent=2)+'\n')
for receipt in receipts:
    print(json.dumps(receipt, ensure_ascii=False))
