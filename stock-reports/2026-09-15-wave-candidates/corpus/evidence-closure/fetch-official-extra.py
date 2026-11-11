import urllib.request,urllib.parse,json,concurrent.futures
from pathlib import Path
ROOT=Path(__file__).resolve().parent; RAW=ROOT/'raw'
urls={
 'official-twse-start60':'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260618&type=ALLBUT0999&response=json',
 'official-tpex-start60':'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=2026%2F06%2F18&id=&response=json',
 'official-twse-institution-end':'https://www.twse.com.tw/rwd/zh/fund/T86?date=20260914&selectType=ALLBUT0999&response=json',
 'official-wiwynn-exrights':'https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=20260902&endDate=20260902&response=json'
}

def get(pair):
 name,url=pair
 try:
  req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'})
  with urllib.request.urlopen(req,timeout=35) as r:b=r.read()
  (RAW/(name+('.csv' if 'tdcc' in name else '.json'))).write_bytes(b)
  return name,len(b)
 except Exception as e:return name,type(e).__name__
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
 for x in pool.map(get,urls.items()):print(x,flush=True)
