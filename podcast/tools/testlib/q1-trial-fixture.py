#!/usr/bin/env python3
"""Synthetic transport only; calls actual scanner main and reads its output file.
Never use these invented rows as live-market evidence.
"""
import argparse
import contextlib
from datetime import date, datetime, timedelta
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import shutil
import sys
from unittest import mock

SOURCE = Path(__file__).resolve().parents[2]
p = argparse.ArgumentParser()
p.add_argument('--root', type=Path, required=True)
p.add_argument('--case', type=Path, required=True)
args = p.parse_args()
case = json.loads(args.case.read_text())
root = args.root
(root/'tools').mkdir(parents=True,exist_ok=True)
(root/'data/strategy-evaluation').mkdir(parents=True,exist_ok=True)
for f in ['sector-taxonomy.json','ordinary-share-rule.json','biaotai-policy-q34-r6-2026-08-09.json','biaotai-selection-policy-a2-r1-2026-08-15.json','biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json','biaotai-q34-cooldown-unproven-fallback-r1-2026-10-06.json']:
 shutil.copyfile(SOURCE/'data'/f,root/'data'/f)
for f in ['scan_biaotai.py','q1_rule_trial.py','episode-types.json']:
 shutil.copyfile(SOURCE/'tools'/f,root/'tools'/f)
for f in ['q1-rule-trial-policy-v1.json','q1-rule-trial-owner-rulings-2026-10-06.md','q1-rule-trial-preregistration-2026-10-06.md']:
 shutil.copyfile(SOURCE/'data/strategy-evaluation'/f,root/'data/strategy-evaluation'/f)
shutil.copyfile(SOURCE/'data/strategy-evaluation/q1-live-strategy-freeze.json',root/'data/strategy-evaluation/q1-live-strategy-freeze.json')
registry=json.loads((SOURCE/'episode-registry.json').read_text())
registry['episodes']['ep62']={**registry['episodes']['ep60'],'episode':62,'air_date':'2026-10-09','status':'in_production'}
registry['active_episode']='ep62'
(root/'episode-registry.json').write_text(json.dumps(registry))
spec=importlib.util.spec_from_file_location('scan_fixture_main',root/'tools/scan_biaotai.py')
scan=importlib.util.module_from_spec(spec);spec.loader.exec_module(scan)
selection=date.fromisoformat(case.get('selection_date','2026-10-08'))
slot=selection+timedelta(days=4-selection.weekday())
# Keep fixture registry consistent for 14th-day boundary cases.
registry['episodes']['ep62']['air_date']=slot.isoformat();(root/'episode-registry.json').write_text(json.dumps(registry))
week_start=selection-timedelta(days=selection.weekday())
price_start=week_start-timedelta(days=3)
end=selection
prior=[]; d=selection
while len(prior)<20:
 if d.weekday()<5: prior.append(d)
 d-=timedelta(days=1)
days=sorted(set(prior+[price_start]))
rows=case.get('stocks',[])
prices={d:{'上市':{},'上櫃':{}} for d in days}
companies={'上市':{},'上櫃':{}}
flows={'上市':{},'上櫃':{}}
for row in rows:
 sid=row['code'];market=row.get('market','上市')
 if market not in companies: continue
 close=row.get('close',100)
 baseline=close/(1+row.get('return_pct',0)/100)
 for d in days:
  if row.get('no_price_start') and d==price_start: continue
  prices[d][market][sid]={'close':baseline if d==price_start else close,'high':close,'shares':4_000_000,'turnover':row.get('turnover',100_000_000)}
 companies[market][sid]={'name':'synthetic-'+sid,'industry_code':row.get('industry_code','24'),'issued_common_shares':100_000_000}
 flows[market][sid]={'foreign_lots':row.get('foreign',100),'trust_lots':row.get('trust',100)}
ep=root/'ep62';ep.mkdir(exist_ok=True)
cache=root/'cache';(cache/'raw').mkdir(parents=True,exist_ok=True)
latest=scan.q1_rule_trial.latest_available_month(selection)
rawrows=[]
for row in rows:
 revs=row.get('revenues')
 if revs is None:
  yoy=row.get('yoy',0.3);prior_yoy=row.get('prior_yoy',[0.1,0.1,0.1])
  revs={}
  for i,r in enumerate([yoy]+prior_yoy):
   m=scan.q1_rule_trial.month_shift(latest,-i)
   revs[m]=100*(1+r);revs[scan.q1_rule_trial.month_shift(m,-12)]=100
 row['fixture_official_revenues']=dict(revs)
 revs={**revs,**row.get('finmind_revenues',{})}
 for month,value in revs.items():
  year,m=map(int,month.split('-'))
  rawrows.append({'stock_id':row['code'],'revenue_year':year,'revenue_month':m,'revenue':value,'create_time':selection.isoformat()})
# Optional official CSV transport with the real published unit (NT$ thousand).
# One raw body per stock: the real fallback parser rejects a cross-stock response.
refs=[]
for row in rows:
 raw=json.dumps({'status':200,'data':[v for v in rawrows if v['stock_id']==row['code']]}).encode()
 digest=hashlib.sha256(raw).hexdigest();(cache/'raw'/f'{digest}.json').write_bytes(raw)
 refs.append({'path':f'raw/{digest}.json','sha256':digest,'format':'finmind_json','source':'synthetic-transport','stock_id':row['code'],'observed_at':case.get('raw_at',selection.isoformat()+'T18:00:00+08:00')})
official_raw = {}
months=[scan.q1_rule_trial.month_shift(latest,-i) for i in range(4)]
months += [scan.q1_rule_trial.month_shift(m,-12) for m in months]
if case.get('official_snapshot') or case.get('collect_snapshot'):
 import csv
 for month in months:
  for market in ['sii','otc']:
   if market in case.get('failed_markets',[]): continue
   buf=io.StringIO();writer=csv.writer(buf);writer.writerow(['資料年月','公司代號','營業收入-當月營收'])
   y,m=map(int,month.split('-'))
   # unrelated finite row ensures an actual table rather than an empty/error body
   # Synthetic full-sized, disjoint tables; never lower production floors.
   floor={'sii':800,'otc':600}[market]
   for i in range(case.get('official_row_count',floor)):
    writer.writerow([f'{y-1911}/{m}',str((10000 if market=='sii' else 20000)+i),1])
   for r in rawrows:
    stock=next(row for row in rows if row['code']==r['stock_id'])
    stockmarket='otc' if stock.get('market')=='上櫃' else 'sii'
    if f"{r['revenue_year']:04d}-{r['revenue_month']:02d}"==month and month in stock['fixture_official_revenues'] and market==stockmarket:
     writer.writerow([f"{r['revenue_year']-1911}/{r['revenue_month']}",r['stock_id'],'' if r['revenue'] is None else str(stock['fixture_official_revenues'][month]/1000)])
   raw=buf.getvalue().encode();official_raw[scan.q1_rule_trial.official_source(month,market)]=raw
   digest=hashlib.sha256(raw).hexdigest();(cache/'raw'/f'{digest}.json').write_bytes(raw)
   refs.append({'path':f'raw/{digest}.json','sha256':digest,'format':'mops_csv','source':scan.q1_rule_trial.official_source(month,market),'month':month,'market':market,'observed_at':selection.isoformat()+'T18:00:00+08:00'})
 if case.get('official_only'):
  refs=[r for r in refs if r['format']=='mops_csv']
  for row in rows:
   if any(month not in row['fixture_official_revenues'] for month in months):
    raw=json.dumps({'status':200,'data':[]}).encode();digest=hashlib.sha256(raw).hexdigest();(cache/'raw'/f'{digest}.json').write_bytes(raw)
    refs.append({'path':f'raw/{digest}.json','sha256':digest,'format':'finmind_json','source':'synthetic-transport','stock_id':row['code'],'observed_at':selection.isoformat()+'T18:00:00+08:00'})
snapshot={'schema_version':'q1-rule-trial-snapshot-v1','selection_date':selection.isoformat(),'selection_slot':case.get('snapshot_slot',slot.isoformat()),'observed_at':case.get('snapshot_at',selection.isoformat()+case.get('snapshot_clock','T18:00:00+08:00')),'latest_month':latest,'sources':refs}
raw=json.dumps(snapshot).encode();snapshot_sha=hashlib.sha256(raw).hexdigest()
file=cache/f'q1-revenue-{snapshot_sha}.json';file.write_bytes(raw)
av=['scan_biaotai.py','--episode','ep62','--week-start',week_start.isoformat(),'--week-end',slot.isoformat(),'--price-start',price_start.isoformat(),'--output-dir',str(ep),'--cache-dir',str(cache),'--history',str(root/'history.json'),'--policy-ledger',str(root/'ledger.jsonl'),'--no-history-write','--no-policy-ledger-write','--q1-revenue-snapshot',str(file),'--q1-revenue-snapshot-sha256',snapshot_sha]
if case.get('live_policy'):av += ['--selection-policy',str(root/'data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json')]
def unpin(argv):
 return [value for i,value in enumerate(argv) if value not in ['--q1-revenue-snapshot','--q1-revenue-snapshot-sha256'] and (i==0 or argv[i-1] not in ['--q1-revenue-snapshot','--q1-revenue-snapshot-sha256'])]
clock_date=selection
real_history=scan.fetch_price_history
if case.get('guarded_history'):
 av += ['--verified-closure-last-session',selection.isoformat()]
 def price_day(fetcher,d,**kw):
  assert d<=selection or (clock_date==slot and d==slot),'future quote requested'
  for stem in ['mi','tpexq']:
   name=f'{stem}_{d.strftime("%Y%m%d")}.json'
   fetcher.sources[name]={'cache':name,'sha256':'a'*64}
  return prices.get(d,{})
 def guarded_history(fetcher,end,required_dates,**kw):
  return real_history(fetcher,end,required_dates,now_taipei=datetime.fromisoformat(clock_date.isoformat()+'T18:00:00+08:00'),**kw)
patches={'fetch_price_history':lambda *a,**k:(prices,{'market_as_of_date':end.isoformat(),'snapshot_sha256':'a'*64}),
 'fetch_flow_day':lambda *a,**k:flows,'load_history':lambda *a,**k:{'weeks':[],'called_in':{}},
 'fetch_benchmarks':lambda *a,**k:{m:{'start':100,'end':100,'return_pct':0} for m in ['上市','上櫃']},
 'fetch_company_maps':lambda *a,**k:companies,'fetch_corporate_actions':lambda *a,**k:({}, {}, {'tpex_covers_window':True})}
if case.get('guarded_history'):
 patches['fetch_price_history']=guarded_history
 patches['fetch_price_day']=price_day
def revenue_request(fetcher,url,finmind=False):
 if 'user_info' in url: return b'{"status":200,"level":3}'
 if finmind:
  import urllib.parse
  fetcher.calls+=1
  params=urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
  assert params['start_date'][0] == min(months)+'-01', 'fallback skipped earliest month'
  code=params['data_id'][0]
  if case.get('finmind_failure'): raise scan.q1_rule_trial.TrialAbort('synthetic FinMind unavailable')
  return json.dumps({'status':200,'data':[r for r in rawrows if r['stock_id']==code] if case.get('finmind_backfill') else []}).encode()
 if url not in official_raw: raise scan.q1_rule_trial.TrialAbort('synthetic official fetch failed')
 return official_raw[url]
class FrozenClock(datetime):
 @classmethod
 def now(cls,tz=None): return datetime.fromisoformat(clock_date.isoformat()+'T18:00:00+08:00')
with contextlib.ExitStack() as stack:
 stack.enter_context(mock.patch.multiple(scan,**patches))
 stack.enter_context(mock.patch.object(sys,'argv',av))
 stack.enter_context(mock.patch.object(scan.urllib.request,'urlopen',side_effect=AssertionError('network forbidden')))
 stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
 if case.get('collect_snapshot'):
  av=unpin(av)
  stack.enter_context(mock.patch.object(sys,'argv',av))
  stack.enter_context(mock.patch.object(scan.q1_rule_trial.RevenueFetcher,'request',revenue_request))
  stack.enter_context(mock.patch.object(scan.q1_rule_trial,'datetime',FrozenClock))
 status=scan.main()
 if case.get('missing_friday_pin'):
  clock_date=slot
  (ep/'q1-revenue/snapshot-ref.json').unlink()
  (ep/'biaotai-scan.json').unlink()
  (ep/'biaotai-scan.md').unlink()
  with mock.patch.object(sys,'argv',unpin(av)): status=scan.main()
 if case.get('replay_pin') or case.get('holiday_pipeline'):
  before=json.loads((ep/'biaotai-scan.json').read_text())['q1_rule_trial']
  assert not (root/'history.json').exists() and not (root/'ledger.jsonl').exists()
  assert not (ep/'selection-first-pass.json').exists() and not (ep/'selection-preflight.json').exists()
  (ep/'thursday-first-pass.json').write_bytes((ep/'biaotai-scan.json').read_bytes())
  replay=unpin(av)
  if case.get('holiday_pipeline'):
   clock_date=slot
   # Friday may replay but must never invoke the revenue request/collector.
   stack.enter_context(mock.patch.object(scan.q1_rule_trial.RevenueFetcher,'snapshot',side_effect=AssertionError('Friday collection forbidden')))
  with mock.patch.object(sys,'argv',replay): status=scan.main()
  after=json.loads((ep/'biaotai-scan.json').read_text())['q1_rule_trial']
  assert before==after, 'offline holiday pin changed'
  if case.get('holiday_pipeline'):
   shutil.copyfile(ep/'biaotai-scan.json',ep/'selection-first-pass.json')
   first=json.loads((ep/'selection-first-pass.json').read_text())
   # A2 receipt for synthetic empty legacy Q1/Q234 prefix; the real loader,
   # frozen episode contract and q1 snapshot binding still execute.
   assert all(not first['provisional_rankings'][q] for q in ['q1','q2','q3','q4'])
   shutil.copytree(SOURCE/'tools',root/'tools',dirs_exist_ok=True,ignore=shutil.ignore_patterns('__pycache__'))
   import subprocess
   code = """import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {buildSelectionPreflightReceipt, SOURCE_EVIDENCE_CONTRACT_VERSION} from './podcast/tools/preflight-new-call.mjs';
const file=process.argv[2];const raw=fs.readFileSync(file,'utf8');const scan=JSON.parse(raw);
const key='finmind:TaiwanStockPrice:0050';
const descriptor={dataset:'TaiwanStockPrice',data_id:'0050',start_date:'2025-10-08',end_date:'2026-10-09'};
const record={kind:'http_response',http_status:200,ok:true,raw_body:'{\"status\":200,\"data\":[]}'};
const hash=value=>createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(value).sort()))).digest('hex');
const receipt=await buildSelectionPreflightReceipt({scan,scanRaw:raw,asOfDate:'2026-10-08',endDateExclusive:'2026-10-09',
 firstPassSnapshotPath:'selection-first-pass.json',evaluateStock:async()=>{throw Error('empty prefix must not request prices')},
 sourceHashes:{[key]:hash(record)},requestHashes:{[key]:hash(descriptor)},
 sourceEvidence:{contract_version:SOURCE_EVIDENCE_CONTRACT_VERSION,external_keys:[key],request_descriptors:{[key]:descriptor},response_records:{[key]:record}}});
fs.writeFileSync(process.argv[3],JSON.stringify(receipt));"""
   script=root.parent/'make-receipt.mjs'
   script.write_text(code.replace("'./podcast/tools/preflight-new-call.mjs'",repr((root/'tools/preflight-new-call.mjs').as_uri())))
   preflight_run=subprocess.run(['node',str(script),str(ep/'selection-first-pass.json'),str(ep/'selection-preflight.json')],capture_output=True,text=True)
   assert preflight_run.returncode==0, preflight_run.stderr
   with mock.patch.object(sys,'argv',replay+['--selection-preflight',str(ep/'selection-preflight.json')]): status=scan.main()
   final=json.loads((ep/'biaotai-scan.json').read_text())
   assert final['q1_rule_trial']==before, 'final pass switched vintage'
   assert final['selection_preflight']['gate']=='PASS'
   assert not (root/'history.json').exists() and not (root/'ledger.jsonl').exists()
assert status==0
print(json.dumps({'status':'SYNTHETIC_MAIN_OUTPUT','file':str(ep/'biaotai-scan.json')},ensure_ascii=False))
