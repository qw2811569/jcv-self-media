import importlib.util,json,re,urllib.request,http.cookiejar,html,concurrent.futures
from pathlib import Path
ROOT=Path(__file__).resolve().parent;RAW=ROOT/'raw'
p=Path('docs/self-media/stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/corpus/pipeline/fetch_finmind_6862.py')
s=importlib.util.spec_from_file_location('existing',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
# Reuse the proven form fields but fetch only two exact dates; no full-year loop.
def fetch(id):
 try:
  opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
  with opener.open(urllib.request.Request(m.TDCC_WEEKLY_ENDPOINT,headers={'User-Agent':m.TDCC_WEEKLY_UA}),timeout=35) as r:landing=r.read().decode('utf8','replace')
  dates=re.findall(r'<option value="(\d{8})"',landing)
  token=re.search(r'name="SYNCHRONIZER_TOKEN"[^>]*value="([^"]+)"',landing).group(1)
  uri=re.search(r'name="SYNCHRONIZER_URI"[^>]*value="([^"]+)"',landing).group(1)
  rows=[]
  for day in ['20260821','20260911']:
   assert day in dates, 'requested date unavailable'
   body=__import__('urllib.parse',fromlist=['urlencode']).urlencode({'SYNCHRONIZER_TOKEN':token,'SYNCHRONIZER_URI':uri,'method':'submit','firDate':dates[0],'scaDate':day,'sqlMethod':'StockNo','stockNo':id,'stockName':'','REQ_OPR':'SELECT'}).encode()
   with opener.open(urllib.request.Request(m.TDCC_WEEKLY_ENDPOINT,data=body,headers={'Content-Type':'application/x-www-form-urlencoded','User-Agent':m.TDCC_WEEKLY_UA}),timeout=35) as r:page=r.read().decode('utf8','replace')
   refreshed=re.search(r'name="SYNCHRONIZER_TOKEN"[^>]*value="([^"]+)"',page)
   if refreshed:token=refreshed.group(1)
   returned=re.search(r'證券代號：\s*(\w+)',page)
   assert returned and returned.group(1)==id, 'wrong stock identity'
   table=page[page.find('securities-overview'):];table=table[:table.find('</table>')+8]
   cells=[html.unescape(re.sub(r'<[^>]+>','',c)).strip() for c in re.findall(r'<td[^>]*>(.*?)</td>',table,re.S)]
   dayrows=[]
   for i in range(0,len(cells)-4,5):
    c=cells[i:i+5]
    if not c[0].isdigit():continue
    try:dayrows.append({'date':day,'stock_id':id,'level':int(c[0]),'label':c[1],'holders':int(c[2].replace(',','')),'shares':int(c[3].replace(',','')),'percent':float(c[4])})
    except ValueError:continue
   assert len(dayrows)>=15, 'incomplete tiers'
   rows+=dayrows
  (RAW/(id+'-official-tdcc-history.json')).write_text(json.dumps({'status':200,'data':rows},ensure_ascii=False))
  return id,len(rows),'ok'
 except Exception as e:return id,type(e).__name__,str(e)[:100]
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
 for result in ex.map(fetch,['2344','6274','6213','2472','2408','6442','3017']):print(result,flush=True)
