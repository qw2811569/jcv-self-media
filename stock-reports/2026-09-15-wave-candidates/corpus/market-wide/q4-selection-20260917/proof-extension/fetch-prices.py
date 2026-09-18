"""One bounded complete-close refresh; preserve the previous research snapshot."""
from pathlib import Path
import json,urllib.request,urllib.parse,hashlib,datetime,concurrent.futures
OUT=Path(__file__).resolve().parent
RAW=OUT/'raw';RAW.mkdir(exist_ok=True)
token=''
for line in Path('.env.local').read_text().splitlines():
 if line.startswith('FINMIND_TOKEN='):token=line.split('=',1)[1].strip().strip('"').strip("'")
codes=['3231','2344','3017','6213','6442','6274','3443','2345','6781','1560','3211','3491','6446']
def get(url,auth=False):
 headers={'User-Agent':'Mozilla/5.0'}
 if auth and token:headers['Authorization']='Bearer '+token
 with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=35) as r:return r.read()
def save(name,url,auth=False):
 raw=get(url,auth);(RAW/name).write_bytes(raw)
 return json.loads(raw),{'file':str(Path('raw')/name),'url':url,'sha256':hashlib.sha256(raw).hexdigest()}
try:
 u='https://api.web.finmindtrade.com/v2/user_info';info=json.loads(get(u,True));print('FinMind user_info status',info.get('status'),'safe field names',list(info.keys()))
except Exception as e:print('FinMind user_info check',type(e).__name__)
def fetch(code):
 params={'dataset':'TaiwanStockPrice','data_id':code,'start_date':'2026-09-15','end_date':'2026-09-16'}
 url='https://api.finmindtrade.com/api/v4/data?'+urllib.parse.urlencode(params)
 try:
  data,rec=save(code+'-prices.json',url,True);rows=data.get('data',[])
  assert data.get('status')==200 and len(rows)==2
  assert {r['date'] for r in rows}=={'2026-09-15','2026-09-16'}
  assert all(r['stock_id']==code for r in rows)
  return {'code':code,'status':'saved','prices':[{'date':r['date']+'('+datetime.date.fromisoformat(r['date']).strftime('%a')+')','close':r['close'],'volume_shares':r['Trading_Volume']} for r in rows],'receipt':rec}
 except Exception as e:return {'code':code,'status':'failed','error_type':type(e).__name__}
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:rows=list(ex.map(fetch,codes))
(OUT/'price-refresh.json').write_text(json.dumps({'as_of':'2026-09-16(Wed)','rows':rows},ensure_ascii=False,indent=2)+'\n')
for r in rows:print(r['code'],r['status'],r.get('prices'))
for name,url in [('twse-20260916.json','https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=20260916&type=ALLBUT0999'),('tpex-20260916.json','https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=2026%2F09%2F16&id=&response=json')]:
 try:
  data,rec=save(name,url);(OUT/(name.replace('.json','-receipt.json'))).write_text(json.dumps(rec,indent=2));print(name,'saved',list(data.keys()))
 except Exception as e:print(name,'failed',type(e).__name__)
