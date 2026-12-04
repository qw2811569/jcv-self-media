#!/usr/bin/env python3
"""Read-only market-wide capture. No theme universe; credentials stay in headers."""
import json, gzip, hashlib, urllib.request, urllib.parse, pathlib, datetime, time, sys, os
ROOT=pathlib.Path(__file__).resolve().parents[1]
RAW=ROOT/'raw'; RAW.mkdir(parents=True,exist_ok=True)
TOKEN=os.environ.get('FINMIND_TOKEN','')
if not TOKEN and '--derive' not in sys.argv and pathlib.Path('.env.local').exists():
    TOKEN=next((l.split('=',1)[1].strip().strip("\"'") for l in pathlib.Path('.env.local').read_text().splitlines() if l.startswith('FINMIND_TOKEN=')),'')
# FinMind 每週日 00:00 至 07:00（Asia/Taipei，1979 年後無日光節約＝固定 UTC+8）維護。
# 只攔要出網的 FinMind 請求（fm 與 probe 的 user_info）；快取命中與非 FinMind 來源不受影響。
# 窗內不送、不寫 .error.json、不回 None 冒充空資料，整支停下並說何時可再跑。
TAIPEI=datetime.timezone(datetime.timedelta(hours=8),'Asia/Taipei')
FINMIND_MAINTENANCE_EXIT=75  # EX_TEMPFAIL：維護中，不是成功也不是資料錯誤
def taipei_now():return datetime.datetime.now(TAIPEI)
def finmind_maintenance_until(now):
    if now.tzinfo is None:raise ValueError('finmind_maintenance_until 需要帶時區的時間')
    local=now.astimezone(TAIPEI)
    return local.replace(hour=7,minute=0,second=0,microsecond=0) if local.weekday()==6 and local.hour<7 else None
class FinMindMaintenance(Exception):
    def __init__(self,until,what):
        self.until=until
        super().__init__(f'FinMind 維護中（每週日 00:00–07:00 台北）：{what} 未送出請求；最早 {until:%Y-%m-%d %H:%M}（台北）後再手動重跑')
def finmind_gate(what):
    until=finmind_maintenance_until(taipei_now())
    if until is not None:raise FinMindMaintenance(until,what)
def fetch(name,url,auth=False):
    dest=RAW/(name+'.json.gz'); meta=RAW/(name+'.meta.json')
    if dest.exists():
      b=gzip.decompress(dest.read_bytes());receipt=json.loads(meta.read_text())
      if receipt['url']!=url or hashlib.sha256(b).hexdigest()!=receipt['sha256_stored_json']:raise ValueError('CACHE_IDENTITY_MISMATCH')
      return json.loads(b)
    if auth:finmind_gate(name)  # auth=True 只有 fm() 這條 FinMind API；放在 try 外，不會被寫成 .error.json
    h={'User-Agent':'Mozilla/5.0','Accept':'application/json'}
    if auth:
      if not TOKEN:raise ValueError('FINMIND_TOKEN_REQUIRED')
      h['Authorization']='Bearer '+TOKEN
    try:
      r=urllib.request.urlopen(urllib.request.Request(url,headers=h),timeout=35); b=r.read()
      if TOKEN and TOKEN.encode() in b:raise ValueError('SECRET_IN_RESPONSE')
      try:d=json.loads(b)
      except ValueError:d={'text':b.decode('cp950' if 'isin.twse.com.tw' in url else 'utf-8',errors='strict')}
      (RAW/(name+'.original.bin.gz')).write_bytes(gzip.compress(b,mtime=0))
      raw=json.dumps(d,ensure_ascii=False).encode();dest.write_bytes(gzip.compress(raw,mtime=0))
      meta.write_text(json.dumps({'url':url,'retrieved_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sha256_received':hashlib.sha256(b).hexdigest(),'sha256_stored_json':hashlib.sha256(raw).hexdigest(),'received_bytes':len(b)},indent=2))
      print(name, 'rows='+str(len(d.get('data',[]))) if isinstance(d,dict) else 'rows='+str(len(d)),flush=True)
      return d
    except Exception as e:
      (RAW/(name+'.error.json')).write_text(json.dumps({'url':url,'error':type(e).__name__,'status':getattr(e,'code',None),'retrieved_at':datetime.datetime.now(datetime.timezone.utc).isoformat()}));print(name,type(e).__name__,getattr(e,'code',None),flush=True);return None

def fm(name,dataset,**kw):return fetch(name,'https://api.finmindtrade.com/api/v4/data?'+urllib.parse.urlencode({'dataset':dataset,**kw}),True)
def probe():
    finmind_gate('user_info')
    q=urllib.request.urlopen(urllib.request.Request('https://api.web.finmindtrade.com/v2/user_info',headers={'Authorization':'Bearer '+TOKEN}),timeout=25)
    d=json.load(q); safe={k:d.get(k) for k in ['level','level_title','user_count','api_request_limit','api_request_limit_hour','api_request_limit_day']};safe['retrieved_at']=datetime.datetime.now(datetime.timezone.utc).isoformat();(RAW/'quota.json').write_text(json.dumps(safe,indent=2));print(safe)
    jobs=[('isin-listed','https://isin.twse.com.tw/isin/C_public.jsp?strMode=2',False),('isin-otc','https://isin.twse.com.tw/isin/C_public.jsp?strMode=4',False),('companies-listed','https://openapi.twse.com.tw/v1/opendata/t187ap03_L',False),('companies-otc','https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O',False),('revenue-listed','https://openapi.twse.com.tw/v1/opendata/t187ap05_L',False),('revenue-otc','https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O',False),('close-listed','https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL',False),('close-otc','https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes',False)]
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=3) as pool:list(pool.map(lambda x:fetch(*x),jobs))
    fm('calendar','TaiwanStockTotalReturnIndex',data_id='TAIEX',start_date='2026-05-01',end_date='2026-09-16')
    fm('adj-2026-09-16','TaiwanStockPriceAdj',start_date='2026-09-16')
    fm('price-2026-09-16','TaiwanStockPrice',start_date='2026-09-16')
def collect():
    fetch('isin-listed-decoded','https://isin.twse.com.tw/isin/C_public.jsp?strMode=2')
    fetch('isin-otc-decoded','https://isin.twse.com.tw/isin/C_public.jsp?strMode=4')
    if not (RAW/'calendar.json.gz').exists():raise ValueError('RUN_PROBE_FIRST')
    cal=json.loads(gzip.decompress((RAW/'calendar.json.gz').read_bytes()))['data']
    dates=sorted(set(x['date'] for x in cal if x['date']<='2026-09-15'))[-61:]
    (RAW/'window-plan.json').write_text(json.dumps({'as_of':'2026-09-15','dates':dates,'n_sessions':len(dates),'return20_start':dates[-21],'return60_start':dates[-61],'reason':'2026-09-16 adjusted snapshot empty; both official exchanges latest 2026-09-15 at capture'},indent=2))
    for date in dates:
      d=fm('adj-'+date,'TaiwanStockPriceAdj',start_date=date)
      if not d or not d.get('data') or any(x['date']!=date for x in d['data']):raise ValueError('INVALID_DATE_OR_EMPTY '+date)
      if len({x['stock_id'] for x in d['data']})!=len(d['data']):raise ValueError('DUPLICATE_ID '+date)
      time.sleep(.4)
    for date in dates:
      d=fm('price-'+date,'TaiwanStockPrice',start_date=date)
      if not d or not d.get('data') or any(x['date']!=date for x in d['data']):raise ValueError('INVALID_RAW_DATE_OR_EMPTY '+date)
      time.sleep(.3)
    for name,dataset,code in [('benchmark-tpex-return','TaiwanStockTotalReturnIndex','TPEx'),('benchmark-taiex-price','TaiwanStockPrice','TAIEX'),('benchmark-tpex-price','TaiwanStockPrice','TPEx')]:fm(name,dataset,data_id=code,start_date=dates[0],end_date=dates[-1])
    fm('suspensions','TaiwanStockSuspended',start_date=dates[0],end_date=dates[-1])
    fm('delistings','TaiwanStockDelisting',start_date=dates[0],end_date=dates[-1])
    fetch('provider-adjustment-method','https://finmind.github.io/tutor/TaiwanMarket/Technical/')
    fetch('official-anchor-2330-202606','https://www.twse.com.tw/exchangeReport/STOCK_DAY?response=json&date=20260601&stockNo=2330')
    fetch('official-anchor-3324-202606','https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?code=3324&date=2026/06/01&response=json')
    fetch('official-tpex-daily-20260622','https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=2026/06/22&response=json')

def derive():
    from html.parser import HTMLParser
    from collections import Counter
    import math
    class Table(HTMLParser):
      def __init__(self):super().__init__();self.rows=[];self.r=[];self.s='';self.t=False
      def handle_starttag(self,t,a):
        if t=='tr':self.r=[]
        if t in ('td','th'):self.t=True;self.s=''
      def handle_data(self,d):
        if self.t:self.s+=d
      def handle_endtag(self,t):
        if t in ('td','th'):self.r.append(self.s.strip());self.t=False
        if t=='tr' and self.r:self.rows.append(self.r)
    read=lambda n:json.loads(gzip.decompress((RAW/(n+'.json.gz')).read_bytes()))
    dump=lambda n,d:(ROOT/n).write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n')
    plan=json.loads((RAW/'window-plan.json').read_text());dates=plan['dates'];asof=plan['as_of']
    snapshots={d:{x['stock_id']:x for x in read('adj-'+d)['data']} for d in dates}
    universe=[];exclusions=[];profile_only=[];official={};revenues={}
    for kind,market in [('listed','TWSE'),('otc','TPEx')]:
      parser=Table();parser.feed(read('isin-'+kind+'-decoded')['text']);section=''
      profiles=read('companies-'+kind);pm={x.get('公司代號',x.get('SecuritiesCompanyCode')):x for x in profiles}
      rev=read('revenue-'+kind)
      for r in rev:
        key=(market,r['公司代號'])
        if key in revenues:raise ValueError('DUPLICATE_REVENUE')
        revenues[key]=r
      for r in read('close-'+kind):
        code=r.get('Code',r.get('SecuritiesCompanyCode'));key=(market,code)
        if key in official:raise ValueError('DUPLICATE_OFFICIAL_CLOSE')
        official[key]=r
      for r in parser.rows:
        if len(r)==1:section=r[0]
        if len(r)!=7 or len(r[1])!=12:continue
        pair=r[0].split(maxsplit=1)
        if len(pair)!=2:raise ValueError('ISIN_NAME_FORMAT')
        code,name=pair;prof=pm.get(code,{})
        row=dict(code=code,name=name,market=market,industry_code=prof.get('產業別',prof.get('SecuritiesIndustryCode')),industry_name=r[4],isin=r[1],cfi=r[5],listing_date=r[2].replace('/','-'),security_section=section,is_innovation_board=section=='創新板',is_foreign=not r[1].startswith('TW'),official_company_present=bool(prof))
        if r[5].startswith('ES'):
          row['in_asof_universe']=row['listing_date']<=asof;universe.append(row)
        else:exclusions.append({**row,'exclusion_reason':'NOT_ORDINARY_SHARE_CFI'})
      for code,prof in pm.items():
        if code not in {r['code'] for r in universe if r['market']==market}:profile_only.append({'code':code,'market':market,'name':prof.get('公司簡稱',prof.get('CompanyAbbreviation')),'reason':'NO_ORDINARY_SHARE_ISIN_MATCH'})
    if len(universe)!=len({r['code'] for r in universe}):raise ValueError('DUPLICATE_UNIVERSE_CODE')
    raw_snapshots={};raw_counts={};ordinary_codes={r['code'] for r in universe}
    for d in dates:
      packet=read('price-'+d)['data'];raw_counts[d]=len(packet)
      if len(packet)!=len({x['stock_id'] for x in packet}):raise ValueError('RAW_DUPLICATE_CODE '+d)
      if any(x['date']!=d for x in packet):raise ValueError('RAW_WRONG_DATE '+d)
      raw_snapshots[d]={x['stock_id']:x for x in packet if x['stock_id'] in ordinary_codes}
    endraw=raw_snapshots[asof]
    coverage=[];mismatches=[];status_events=read('suspensions')['data']
    def usable(r):return bool(r and isinstance(r.get('close'),(float,int)) and math.isfinite(r['close']) and r['close']>0)
    def num(v):
      try:return float(str(v).replace(',',''))
      except (TypeError,ValueError):return None
    for row in universe:
      code=row['code'];reasons=[];nprice=sum(usable(snapshots[d].get(code)) for d in dates)
      missing=[d for d in dates if code not in snapshots[d]];invalid=[d for d in dates if code in snapshots[d] and not usable(snapshots[d][code])]
      priorlisting=[d for d in missing if d<row['listing_date']];unexplained=[d for d in missing if d>=row['listing_date']]
      if not row['in_asof_universe']:reasons.append('LISTED_AFTER_ASOF')
      if priorlisting:reasons.append('WINDOW_BEFORE_LISTING')
      if unexplained:reasons.append('PROVIDER_MISSING_SESSION_REASON_UNCONFIRMED')
      if invalid:reasons.append('NO_POSITIVE_ANNOUNCED_CLOSE_OR_PROVIDER_INVALID')
      pc={'usable_close_sessions':nprice,'expected_sessions':len(dates),'missing_dates':missing,'pre_listing_dates':priorlisting,'unexplained_missing_dates':unexplained,'nonpositive_or_invalid_close_dates':invalid,'windows':{}}
      for n in (5,20,60):
        ds=dates[-n-1:];pc['windows'][str(n)]={'start':ds[0],'end':ds[-1],'endpoints_valid':usable(snapshots[ds[0]].get(code)) and usable(snapshots[ds[-1]].get(code)),'raw_endpoints_valid':usable(raw_snapshots[ds[0]].get(code)) and usable(raw_snapshots[ds[-1]].get(code)),'usable_sessions':sum(usable(snapshots[d].get(code)) for d in ds),'expected_sessions':len(ds)}
      revenue=revenues.get((row['market'],code));op=official.get((row['market'],code));rp=endraw.get(code)
      if not revenue:reasons.append('OFFICIAL_AUGUST_REVENUE_MISSING')
      if revenue and revenue['資料年月']!='11508':raise ValueError('REVENUE_WRONG_MONTH')
      if not op:reasons.append('OFFICIAL_CURRENT_CLOSE_ROW_MISSING')
      oc=num(op.get('ClosingPrice',op.get('Close'))) if op else None
      if op and oc is None:reasons.append('OFFICIAL_CLOSE_NOT_ANNOUNCED')
      if not usable(rp):reasons.append('RAW_ASOF_PRICE_ABSENT_OR_NONPOSITIVE')
      if op and op.get('Date')!='1150915':raise ValueError('OFFICIAL_CLOSE_WRONG_DATE')
      delta=(rp['close']-oc) if rp and oc is not None and oc>0 and rp.get('close',0)>0 else None
      if delta is not None and abs(delta)>0.00001:mismatches.append({'code':code,'market':row['market'],'provider_close':rp['close'],'official_close':oc,'difference':delta})
      coverage.append({**row,'price_coverage':pc,'missing_reasons':reasons,'revenue_period':'2026-08' if revenue else None,'revenue':revenue,'financial_revenue_not_comparable':row['industry_code']=='17','official_close':oc,'raw_asof_close_usable':usable(rp),'official_close_usable':oc is not None and oc>0,'official_provider_close_difference':delta,'revenue_observed_on':'2026-09-16','revenue_snapshot_output_date_roc':revenue.get('出表日期') if revenue else None,'suspension_announcements_in_window':[x for x in status_events if x['stock_id']==code]})
    active=[r for r in coverage if r['in_asof_universe']]
    summary={'schema_version':1,'as_of':asof,'as_of_label':'2026-09-15(Tue)','universe_observed_on':'2026-09-16(Wed)','ordinary_isin_rows':len(universe),'asof_universe_count':len(active),'by_market':dict(Counter(r['market'] for r in active)),'official_company_only_not_ordinary':profile_only,'listed_after_asof':[r for r in universe if not r['in_asof_universe']],'excluded_security_counts_by_section':dict(Counter(r['security_section'] for r in exclusions)),'window_plan':plan,'snapshot_row_counts':{d:len(snapshots[d]) for d in dates},'coverage':{'full_61_positive_closes':sum(r['price_coverage']['usable_close_sessions']==61 for r in active),'asof_positive_close':sum(usable(snapshots[asof].get(r['code'])) for r in active),'official_august_revenue':sum(r['revenue'] is not None for r in active),'official_price_compared':sum(r['official_provider_close_difference'] is not None for r in active),'official_price_mismatches':mismatches,'raw_endpoints_by_window':{str(n):sum(r['price_coverage']['windows'][str(n)]['raw_endpoints_valid'] for r in active) for n in (5,20,60)},'endpoints_by_window':{str(n):sum(r['price_coverage']['windows'][str(n)]['endpoints_valid'] for r in active) for n in (5,20,60)}},'rows':coverage,'provider_delisting_events_for_review':read('delistings')['data'],'limitations':['Current official identity snapshot observed on 2026-09-16; listing date filtered to 2026-09-15, not historical point-in-time universe.','Provider adjusted prices are retrospective with corporate action adjustments; not an independently reconstructed investor total-return series.','Trading_turnover is transaction count, not share turnover rate.','A suspension announcement is not proof of continuing suspension. Unexplained missing sessions stay explicitly unconfirmed.','Raw FinMind packets are internal research data; do not publish complete raw datasets.']}
    parity={'compared_rows':0,'differences':[],'zero_volume_rows':0,'adj_positive_raw_nonpositive_close':[],'raw_snapshot_rows':raw_counts}
    for d in dates:
      for r in active:
        code=r['code'];a=snapshots[d].get(code);b=raw_snapshots[d].get(code)
        if a is None or b is None:continue
        parity['compared_rows']+=1
        if b.get('Trading_Volume')==0:parity['zero_volume_rows']+=1
        for field in ['Trading_Volume','Trading_money','Trading_turnover']:
          if a.get(field)!=b.get(field):parity['differences'].append({'date':d,'code':code,'field':field,'adjusted_dataset':a.get(field),'raw_dataset':b.get(field)})
        if usable(a) and not usable(b):parity['adj_positive_raw_nonpositive_close'].append({'date':d,'code':code,'adjusted_close':a['close'],'raw_close':b.get('close')})
    summary['volume_money_parity']=parity
    dump('raw/universe.json',universe);dump('raw/excluded-securities.json',exclusions);dump('coverage-data.json',summary)
    print(json.dumps({k:summary[k] for k in ('as_of','asof_universe_count','by_market','coverage')},ensure_ascii=False,indent=2))

if __name__=='__main__':
  try:
    if '--collect' in sys.argv:collect()
    elif '--derive' in sys.argv:derive()
    else:probe()
  except FinMindMaintenance as maintenance:
    print(maintenance,file=sys.stderr,flush=True);sys.exit(FINMIND_MAINTENANCE_EXIT)
