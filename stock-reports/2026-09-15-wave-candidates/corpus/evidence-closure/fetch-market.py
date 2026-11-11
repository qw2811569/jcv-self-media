import json,urllib.request,urllib.parse,concurrent.futures,datetime,time
from pathlib import Path
ROOT=Path(__file__).resolve().parent
RAW=ROOT/'raw';RAW.mkdir(exist_ok=True)
token=''
for line in Path('.env.local').read_text().splitlines():
 if line.startswith('FINMIND_TOKEN='):token=line.split('=',1)[1].strip().strip('"').strip("'")
END='2026-09-14'
universe={'ODM':['2382','3231','6669'],'先進封裝':['2330','3711','3583'],'CCL':['2383','6274','6213'],'ABF':['3037','8046','3189'],'光通訊':['6442','3163','3081'],'重電':['1519','1513','1514'],'2nm廠務':['2404','6196','5536'],'散熱':['3017','3324','3653'],'被動元件電容':['2472','2327','2492'],'NOR與DRAM比較':['2344','2337','2408']}
(ROOT/'fixed-universe.json').write_text(json.dumps({'declared_before_return_calculation':True,'as_of':END,'universe':universe,'hbm':'Foreign manufacturers; not proxied by Taiwan NOR or DRAM stocks'},ensure_ascii=False,indent=2))
ids=sorted({x for a in universe.values() for x in a})
def fetch(spec):
 name,params=spec;p=RAW/(name+'.json')
 if p.exists():
  d=json.loads(p.read_text())
  if d.get('status')==200 and d.get('data'):return name,'cached',len(d['data'])
 url='https://api.finmindtrade.com/api/v4/data?'+urllib.parse.urlencode(params)
 try:
  req=urllib.request.Request(url,headers={'Authorization':'Bearer '+token,'User-Agent':'Mozilla/5.0'})
  with urllib.request.urlopen(req,timeout=40) as r:d=json.load(r)
  # Data payload never contains authentication headers.
  p.write_text(json.dumps(d,ensure_ascii=False))
  return name,d.get('status'),len(d.get('data',[])),d.get('msg','')[:120]
 except Exception as e:return name,type(e).__name__
def spec(label,dataset,id,start):return label,{'dataset':dataset,'data_id':id,'start_date':start,'end_date':END}
specs=[]
for id in ids+['TAIEX','TPEx']:
 specs.append(spec(id+'-price','TaiwanStockPrice',id,'2026-06-01'))
for id in ids:
 specs.append(spec(id+'-dividend','TaiwanStockDividend',id,'2026-01-01'))
for id in ['2344','6274','6213','2472','2408','6442','3017']:
 for label,ds,start in [('flow','TaiwanStockInstitutionalInvestorsBuySell','2026-08-01'),('holding','TaiwanStockHoldingSharesPer','2026-08-01'),('per','TaiwanStockPER','2026-09-14'),('revenue','TaiwanStockMonthRevenue','2025-07-01')]:
  specs.append(spec(id+'-'+label,ds,id,start))
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
 for result in pool.map(fetch,specs):print(json.dumps(result,ensure_ascii=False),flush=True)
