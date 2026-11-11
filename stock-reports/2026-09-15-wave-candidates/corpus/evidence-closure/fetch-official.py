import urllib.request,urllib.parse,json,concurrent.futures
from pathlib import Path
ROOT=Path(__file__).resolve().parent; RAW=ROOT/'raw'
urls={
 'official-tdcc':'https://opendata.tdcc.com.tw/getOD.ashx?id=1-5',
 'official-twse-end':'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260914&type=ALLBUT0999&response=json',
 'official-twse-start20':'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260817&type=ALLBUT0999&response=json',
 'official-tpex-end':'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=2026%2F09%2F14&id=&response=json',
 'official-tpex-start20':'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=2026%2F08%2F17&id=&response=json',
 'official-tpex-index':'https://www.tpex.org.tw/www/zh-tw/indices/tpex?date=2026%2F09%2F14&response=json'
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
