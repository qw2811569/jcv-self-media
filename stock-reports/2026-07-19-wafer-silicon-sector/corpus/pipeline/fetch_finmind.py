#!/usr/bin/env python3
"""FinMind data fetcher for 矽晶圓四檔 model-builder run (2026-07-19).
Never prints the token or full request URL."""

# Legacy fixture：預設拒絕執行；這段必須在任何 import-time I/O 前。
import os as _os  # noqa: E402
import sys as _sys  # noqa: E402

_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
import _archived  # noqa: E402

_archived.refuse_unless_opted_in(_os.path.basename(__file__))
import json, os, time, urllib.request, urllib.parse

BASE = 'https://api.finmindtrade.com/api/v4/data'
ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ROOT, 'data')
os.makedirs(DATA, exist_ok=True)

STOCKS = ['6488', '5483', '3532', '6182']


def load_token():
    env_path = os.environ.get('FINMIND_ENV_FILE')
    if not env_path:
        raise SystemExit('legacy fixture：需設 FINMIND_ENV_FILE 指向含 FINMIND_TOKEN 的 env 檔')
    with open(env_path) as f:
        for line in f:
            line = line.strip()
            if line.startswith('FINMIND_TOKEN'):
                v = line.split('=', 1)[1].strip()
                return v.strip("'").strip('"')
    raise SystemExit('FINMIND_TOKEN not found in FINMIND_ENV_FILE')


TOKEN = load_token()


def fetch(dataset, data_id=None, start=None, end=None, tag=None):
    params = {'dataset': dataset, 'token': TOKEN}
    if data_id:
        params['data_id'] = data_id
    if start:
        params['start_date'] = start
    if end:
        params['end_date'] = end
    url = BASE + '?' + urllib.parse.urlencode(params)
    name = tag or f"{data_id}_{dataset}"
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=90) as r:
                payload = json.loads(r.read().decode())
            if payload.get('msg') == 'success' or payload.get('status') == 200:
                rows = payload.get('data', [])
                with open(os.path.join(DATA, name + '.json'), 'w') as f:
                    json.dump(rows, f, ensure_ascii=False)
                print(f"{name}: {len(rows)} rows")
                return rows
            print(f"WARN {name}: status={payload.get('status')} msg={payload.get('msg')}")
        except Exception as e:
            print(f"ERR {name}: {type(e).__name__}: {e}")
        time.sleep(8)
    return []


for sid in STOCKS:
    fetch('TaiwanStockInfo', sid, tag=f'{sid}_info')
    fetch('TaiwanStockFinancialStatements', sid, '2020-01-01', tag=f'{sid}_income')
    fetch('TaiwanStockBalanceSheet', sid, '2020-01-01', tag=f'{sid}_balance')
    fetch('TaiwanStockCashFlowsStatement', sid, '2020-01-01', tag=f'{sid}_cashflow')
    fetch('TaiwanStockPrice', sid, '2023-07-01', '2026-07-18', tag=f'{sid}_price')
    fetch('TaiwanStockPER', sid, '2026-07-01', '2026-07-18', tag=f'{sid}_per')
    fetch('TaiwanStockMonthRevenue', sid, '2020-01-01', tag=f'{sid}_monthrev')

# market index for beta: try FinMind TAIEX price, then total-return index
idx = fetch('TaiwanStockPrice', 'TAIEX', '2023-07-01', '2026-07-18', tag='TAIEX_price')
if not idx:
    fetch('TaiwanStockTotalReturnIndex', 'TAIEX', '2023-07-01', '2026-07-18', tag='TAIEX_tri')

# quick shape inspection for mapping design (first stock)
for tag in ['6488_income', '6488_balance', '6488_cashflow']:
    p = os.path.join(DATA, tag + '.json')
    if os.path.exists(p):
        rows = json.load(open(p))
        types = sorted({r.get('type', '') for r in rows})
        dates = sorted({r.get('date', '') for r in rows})
        print(f"--- {tag}: {len(types)} types, dates {dates[0]}..{dates[-1]}")
        print(json.dumps(types, ensure_ascii=False))
print('DONE')
