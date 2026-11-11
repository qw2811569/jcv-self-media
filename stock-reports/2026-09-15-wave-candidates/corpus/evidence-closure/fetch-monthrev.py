import json,urllib.request,concurrent.futures
from pathlib import Path
R=Path(__file__).resolve().parent/'raw'
urls={'official-twse-monthrev':'https://openapi.twse.com.tw/v1/opendata/t187ap05_L','official-tpex-monthrev':'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O'}
def f(pair):
 name,url=pair
 try:
  with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=35) as r:b=r.read()
  (R/(name+'.json')).write_bytes(b);d=json.loads(b);print(name,len(d),list(d[0]) if isinstance(d,list) and d else type(d).__name__,flush=True)
 except Exception as e:print(name,type(e).__name__,flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:list(ex.map(f,urls.items()))
