"""Run from workspace root; frozen 2026-09-15 refresh, never logs credentials.
Usage: python3 <this file>; then python3 <same directory>/build-market.py
"""
import concurrent.futures, datetime as dt, json, shutil, urllib.parse, urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parent
RAW=ROOT/'raw'; RAW.mkdir(exist_ok=True)
BASE=ROOT.parent/'evidence-closure'
END='2026-09-15'
CHIPS=['2344','6274','6213','2472','2408','6442','3017','3324','3653']
universe=json.loads((BASE/'fixed-universe.json').read_text())['universe']
(ROOT/'fixed-universe.json').write_text(json.dumps({'as_of':END,'fixed_from':'2026-09-14','universe':universe},ensure_ascii=False,indent=2))
(ROOT/'heat-method.json').write_text(json.dumps({'declared_before_refresh_calculation':True,'cross_window_strong':'20 and 60 interval relative return pp both strictly > 0','sample_group_heat':'at least 2 members 20 interval relative return pp > 0 and group median > 0','boundary':'Fixed 30 representative cases, not whole-market sector ranking. Mixed supply-chain roles cannot imply same-layer industry strength. No return target inference.'},indent=2))
token=''
for line in Path('.env.local').read_text().splitlines():
    if line.startswith('FINMIND_TOKEN='): token=line.split('=',1)[1].strip().strip('"').strip("'")
assert token,'missing token'
def get(url,auth=False):
    headers={'User-Agent':'Mozilla/5.0'}
    if auth:headers['Authorization']='Bearer '+token
    with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=40) as r:return r.read()
quota=json.loads(get('https://api.web.finmindtrade.com/v2/user_info',True))
safe={k:quota[k] for k in ['status','user_count','api_request_limit']}
(ROOT/'quota-fetch-start.json').write_text(json.dumps(safe));print(safe,flush=True)
assert safe['status']==200 and safe['api_request_limit']-safe['user_count']>120
ids=sorted({i for a in universe.values() for i in a})
# Static historical holdings/dividends are explicitly inherited; endpoint prices and
# the complete adjusted series are refreshed (new corporate actions can alter history).
for name in [f'{i}-dividend.json' for i in ids]+[f'{i}-holding.json' for i in CHIPS]+[f'{i}-official-tdcc-history.json' for i in CHIPS]+['official-tdcc.csv','official-twse-monthrev.json','official-tpex-monthrev.json']:
    p=BASE/'raw'/name
    if p.exists():shutil.copy2(p,RAW/name)
specs=[]
for i in ids+['TAIEX','TPEx']:specs.append((i+'-price','TaiwanStockPrice',i,'2026-06-01'))
for i in ids:specs.append((i+'-adjusted','TaiwanStockPriceAdj',i,'2026-06-01'))
for i in ['TAIEX','TPEx']:specs.append((i+'-totalreturn','TaiwanStockTotalReturnIndex',i,'2026-06-01'))
for i in CHIPS:specs.append((i+'-flow','TaiwanStockInstitutionalInvestorsBuySell',i,'2026-08-01'))
def fetch(spec):
    name,dataset,i,start=spec;p=RAW/(name+'.json')
    if p.exists():
        d=json.loads(p.read_text())
        if d.get('status')==200 and d.get('data') and max(x['date'] for x in d['data'])==END:return name,'cached'
    u='https://api.finmindtrade.com/api/v4/data?'+urllib.parse.urlencode({'dataset':dataset,'data_id':i,'start_date':start,'end_date':END})
    try:
        d=json.loads(get(u,True));assert d.get('status')==200 and d.get('data')
        assert max(x['date'] for x in d['data'])==END,(name,'stale endpoint')
        p.write_text(json.dumps(d,ensure_ascii=False));return name,len(d['data'])
    except Exception as e:return name,'FAIL',type(e).__name__
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    results=list(pool.map(fetch,specs))
for x in results:print(x,flush=True)
assert not any('FAIL' in r for r in results),'API refresh incomplete'
calendar=sorted({r['date'] for r in json.loads((RAW/'TAIEX-price.json').read_text())['data']})
assert calendar[-1]==END and len(calendar)>60
dates={'end':END,'start20':calendar[-21],'start60':calendar[-61]}
urls={}
for suffix,date in dates.items():
    urls['official-twse-'+suffix]='https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?'+urllib.parse.urlencode({'date':date.replace('-',''),'type':'ALLBUT0999','response':'json'})
    urls['official-tpex-'+suffix]='https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?'+urllib.parse.urlencode({'date':date.replace('-','/'),'id':'','response':'json'})
urls['official-twse-institution-end']='https://www.twse.com.tw/rwd/zh/fund/T86?date=20260915&selectType=ALLBUT0999&response=json'
urls['official-tpex-institution-end']='https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=2026%2F09%2F15&type=Daily&response=json'
urls['official-tdcc-latest']='https://opendata.tdcc.com.tw/getOD.ashx?id=1-5'
def official(pair):
    name,url=pair
    try:
        b=get(url);suffix='.csv' if 'tdcc' in name else '.json'
        if suffix=='.json':json.loads(b)
        (RAW/(name+suffix)).write_bytes(b);return name,len(b)
    except Exception as e:return name,'FAIL',type(e).__name__
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    results=list(pool.map(official,urls.items()))
for x in results:print(x,flush=True)
assert not any('FAIL' in r for r in results),'official refresh incomplete'
(ROOT/'refresh-sources.json').write_text(json.dumps({'as_of':END,'window_endpoints':dates,'official_urls':urls,'finmind_specs':specs,'static_source':str(BASE.relative_to(ROOT.parent)),'quota_source':'https://finmind.github.io/api_usage_count/'},ensure_ascii=False,indent=2))
