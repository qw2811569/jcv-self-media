"""All selection assertions read the real scanner main's output JSON externally."""
from datetime import date
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

PODCAST=Path(__file__).resolve().parents[1]
FIXTURE=PODCAST/'tools/testlib/q1-trial-fixture.py'

class TrialMainTests(unittest.TestCase):
 def run_case(self, stocks, selection_date='2026-10-08', **options):
  temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup)
  root=Path(temp.name)/'podcast';file=Path(temp.name)/'case.json'
  file.write_text(json.dumps({'stocks':stocks,'selection_date':selection_date,**options}))
  result=subprocess.run([sys.executable,str(FIXTURE),'--root',str(root),'--case',str(file)],capture_output=True,text=True)
  self.assertEqual(result.returncode,0,result.stderr)
  return json.loads((root/'ep62/biaotai-scan.json').read_text()),root
 def codes(self,result): return [r['stock_id'] for r in result['q1_rule_trial']['ranking']]
 def test_official_absence_is_excluded_and_replayed_not_missing(self):
  rev={'2026-08':130,'2026-07':110,'2026-06':110,'2026-05':110}
  for options in [{'official_snapshot':True,'official_only':True},{'collect_snapshot':True}]:
   with self.subTest(options=options):
    result,root=self.run_case([{'code':'9991','revenues':rev}],replay_pin=True,**options)
    lane=result['q1_rule_trial'];self.assertEqual(self.codes(result),[])
    self.assertIsNone(lane['revenue_audit'][0]['yoy']);self.assertIsNone(lane['revenue_audit'][0]['acc'])
    proof=lane['revenue_coverage'];self.assertTrue(proof['complete']);self.assertEqual(proof['coverage_pct'],100)
    self.assertEqual(proof['observed_cell_count'],4);self.assertEqual(proof['official_absent_cell_count'],4)
    self.assertEqual({c['status'] for c in proof['cells']},{'OBSERVED','ABSENT_FROM_COMPLETE_OFFICIAL_TABLES'})
    cmd=[sys.executable,str(PODCAST/'tools/q1_rule_trial.py'),'--verify-scan',str(root/'ep62/biaotai-scan.json'),'--podcast-dir',str(root)]
    self.assertEqual(subprocess.run(cmd,capture_output=True).returncode,0)
 def test_official_absence_replay_rejects_duplicate_market_source_and_unparsed_row(self):
  for mutation in ['duplicate market','source','market','invalid row','blank month']:
   with self.subTest(mutation=mutation):
    result,root=self.run_case([{'code':'9991','revenues':{}}],official_snapshot=True,official_only=True)
    lane=result['q1_rule_trial'];snap=lane['snapshot'];old=root/lane['snapshot_ref']['path'];ref=snap['sources'][0]
    if mutation=='duplicate market':snap['sources'].append(dict(ref))
    elif mutation=='source':ref['source']=ref['source'].replace('mopsov.twse.com.tw','untrusted.invalid')
    elif mutation=='market':ref['market']='otc'
    else:
     raw=old.parent/ref['path'];body=raw.read_bytes()
     y,m=map(int,ref['month'].split('-'));report=f'{y-1911}/{m}'.encode()
     if mutation=='invalid row':body+=report+b',9991,not-a-number\n'
     else:body=body.replace(report,b'')
     digest=hashlib.sha256(body).hexdigest();(old.parent/'raw'/f'{digest}.json').write_bytes(body)
     ref['sha256']=digest;ref['path']=f'raw/{digest}.json'
    payload=json.dumps(snap).encode();digest=hashlib.sha256(payload).hexdigest();dest=old.parent/f'q1-revenue-{digest}.json';dest.write_bytes(payload)
    lane['snapshot_ref']={'path':str(dest.relative_to(root)),'sha256':digest}
    for hashes in [lane['input_hashes'],result['input_hashes']]:
     for key in list(hashes):
      if key.startswith(('q1_revenue_snapshot:','q1_revenue_raw:')):del hashes[key]
     hashes['q1_revenue_snapshot:'+dest.name]=digest
     for source in snap['sources']:hashes['q1_revenue_raw:'+source['sha256']]=source['sha256']
    file=root/'ep62/biaotai-scan.json';file.write_text(json.dumps(result))
    run=subprocess.run([sys.executable,str(PODCAST/'tools/q1_rule_trial.py'),'--verify-scan',str(file),'--podcast-dir',str(root)],capture_output=True,text=True)
    self.assertNotEqual(run.returncode,0);self.assertRegex(run.stderr,'MOPS (duplicate|source|revenue month|invalid)')
 def test_transferred_emerging_stock_uses_finmind_prior_year_and_official_current(self):
  current={'2026-08':130,'2026-07':110,'2026-06':110,'2026-05':110}
  vendor={'2025-08':100,'2025-07':100,'2025-06':100,'2025-05':100,'2026-08':999}
  result,root=self.run_case([{'code':'9991','revenues':current,'finmind_revenues':vendor}],collect_snapshot=True,finmind_backfill=True,live_policy=True,replay_pin=True)
  lane=result['q1_rule_trial'];self.assertEqual(self.codes(result),['9991'])
  self.assertAlmostEqual(lane['revenue_audit'][0]['yoy'],0.3)
  self.assertAlmostEqual(lane['revenue_audit'][0]['acc'],0.2)
  self.assertEqual(lane['snapshot']['finmind_calls'],1)
  cells=lane['revenue_coverage']['cells']
  self.assertEqual({c['source'] for c in cells if c['month'].startswith('2025')},{'finmind'})
  self.assertEqual({c['source'] for c in cells if c['month'].startswith('2026')},{'official'})
  self.assertTrue(all(c['status']=='OBSERVED' for c in cells))
  self.assertEqual(len([r for r in lane['snapshot']['sources'] if r['format']=='finmind_json']),1)
  self.assertTrue(lane['snapshot_ref']['path'].startswith('ep62/q1-revenue/'))
 def test_absent_requires_successful_finmind_probe_and_failed_probe_blocks(self):
  with tempfile.TemporaryDirectory() as temp:
   file=Path(temp)/'case.json';file.write_text(json.dumps({'stocks':[{'code':'9991','revenues':{}}],'collect_snapshot':True,'finmind_failure':True}))
   run=subprocess.run([sys.executable,str(FIXTURE),'--root',str(Path(temp)/'podcast'),'--case',str(file)],capture_output=True,text=True)
   self.assertNotEqual(run.returncode,0);self.assertIn('revenue coverage incomplete',run.stderr)
   self.assertFalse((Path(temp)/'podcast/ep62/biaotai-scan.json').exists())
  result,root=self.run_case([{'code':'9991','revenues':{}}],collect_snapshot=True)
  self.assertEqual(result['q1_rule_trial']['snapshot']['finmind_calls'],1)
  self.assertEqual(result['q1_rule_trial']['revenue_coverage']['official_absent_cell_count'],8)
  lane=result['q1_rule_trial'];snap=lane['snapshot'];snap['sources']=[r for r in snap['sources'] if r['format']!='finmind_json']
  run=self.repin_and_verify(result,root)
  self.assertNotEqual(run.returncode,0);self.assertIn('revenue coverage incomplete',run.stderr)
 def repin_and_verify(self,result,root):
  lane=result['q1_rule_trial'];snap=lane['snapshot'];old=root/lane['snapshot_ref']['path']
  payload=json.dumps(snap).encode();digest=hashlib.sha256(payload).hexdigest();dest=old.parent/f'q1-revenue-{digest}.json';dest.write_bytes(payload)
  lane['snapshot_ref']={'path':str(dest.relative_to(root)),'sha256':digest}
  for hashes in [lane['input_hashes'],result['input_hashes']]:
   for key in list(hashes):
    if key.startswith(('q1_revenue_snapshot:','q1_revenue_raw:')):del hashes[key]
   hashes['q1_revenue_snapshot:'+dest.name]=digest
   for ref in snap['sources']:hashes['q1_revenue_raw:'+ref['sha256']]=ref['sha256']
  file=root/'ep62/biaotai-scan.json';file.write_text(json.dumps(result))
  return subprocess.run([sys.executable,str(PODCAST/'tools/q1_rule_trial.py'),'--verify-scan',str(file),'--podcast-dir',str(root)],capture_output=True,text=True)
 def test_replay_disjoint_markets_row_floor_duplicates_and_evidence_market(self):
  for mutation in ['overlap','truncated sii','truncated otc','duplicate code','evidence market']:
   with self.subTest(mutation=mutation):
    result,root=self.run_case([{'code':'9991'}],official_snapshot=True,official_only=True)
    lane=result['q1_rule_trial'];snap=lane['snapshot'];old=root/lane['snapshot_ref']['path']
    if mutation=='evidence market':result['evidence'][0]['market']='上櫃'
    else:
     ref=next(r for r in snap['sources'] if r['market']==('otc' if mutation=='truncated otc' else 'sii'))
     body=(old.parent/ref['path']).read_bytes();lines=body.splitlines(keepends=True)
     if mutation=='overlap':
      other=next(r for r in snap['sources'] if r['market']=='otc' and r['month']==ref['month'])
      # Relabel same sii raw as otc, fixing source and hashes to bypass superficial checks.
      other['sha256']=ref['sha256'];other['path']=ref['path']
     else:
      body=b''.join(lines[:(800 if mutation=='truncated sii' else 600)]) if mutation.startswith('truncated') else body+lines[1]
      digest=hashlib.sha256(body).hexdigest();(old.parent/'raw'/f'{digest}.json').write_bytes(body)
      ref['sha256']=digest;ref['path']=f'raw/{digest}.json'
    run=self.repin_and_verify(result,root)
    self.assertNotEqual(run.returncode,0)
    self.assertIn({'overlap':'overlapping','truncated sii':'minimum rows','truncated otc':'minimum rows','duplicate code':'duplicate revenue row','evidence market':'market/table mismatch'}[mutation],run.stderr)
 def test_market_label_outside_eligible_base_does_not_stop_the_scan(self):
  # 9992 漲 10% 不在合格母體；它的市場標籤和官方表不一致，不應讓整週（含②③④）中止。
  result,root=self.run_case([{'code':'9991'},{'code':'9992','return_pct':10}],official_snapshot=True,official_only=True)
  row=next(r for r in result['evidence'] if r['stock_id']=='9992');row['market']='上櫃'
  run=self.repin_and_verify(result,root)
  self.assertEqual(run.returncode,0,run.stderr)
 def test_truncated_collection_does_not_certify_official_absence(self):
  with tempfile.TemporaryDirectory() as temp:
   file=Path(temp)/'case.json';file.write_text(json.dumps({'stocks':[{'code':'9991','revenues':{}}],'collect_snapshot':True,'official_row_count':599}))
   run=subprocess.run([sys.executable,str(FIXTURE),'--root',str(Path(temp)/'podcast'),'--case',str(file)],capture_output=True,text=True)
   self.assertNotEqual(run.returncode,0);self.assertIn('revenue coverage incomplete',run.stderr)
 def test_failed_or_single_market_cannot_certify_absence(self):
  for markets in [['sii'],['otc'],['sii','otc']]:
   with self.subTest(markets=markets),tempfile.TemporaryDirectory() as temp:
    file=Path(temp)/'case.json';file.write_text(json.dumps({'stocks':[{'code':'9991','revenues':{}}],
       'collect_snapshot':True,'failed_markets':markets}))
    run=subprocess.run([sys.executable,str(FIXTURE),'--root',str(Path(temp)/'podcast'),'--case',str(file)],capture_output=True,text=True)
    self.assertNotEqual(run.returncode,0);self.assertIn('revenue coverage incomplete',run.stderr)
    self.assertFalse((Path(temp)/'podcast/ep62/biaotai-scan.json').exists())
 def test_failed_official_tables_can_use_finite_finmind_backfill(self):
  result,_=self.run_case([{'code':'9991'}],collect_snapshot=True,failed_markets=['sii','otc'],finmind_backfill=True)
  self.assertEqual(self.codes(result),['9991']);self.assertEqual(result['q1_rule_trial']['revenue_coverage']['observed_cell_count'],8)
 def test_friday_missing_pin_scanner_aborts_before_new_revenue_fetch(self):
  with tempfile.TemporaryDirectory() as temp:
   file=Path(temp)/'case.json';file.write_text(json.dumps({'stocks':[{'code':'9991'}],'collect_snapshot':True,
       'guarded_history':True,'missing_friday_pin':True}))
   run=subprocess.run([sys.executable,str(FIXTURE),'--root',str(Path(temp)/'podcast'),'--case',str(file)],capture_output=True,text=True)
   self.assertNotEqual(run.returncode,0);self.assertIn('use pinned replay',run.stderr)
   self.assertFalse((Path(temp)/'podcast/ep62/biaotai-scan.json').exists())
 def test_holiday_thursday_first_friday_first_and_final_share_pin_without_polluting_prefix(self):
  result,root=self.run_case([{'code':'9991','foreign':1,'trust':1}],guarded_history=True,collect_snapshot=True,holiday_pipeline=True)
  first=json.loads((root/'ep62/thursday-first-pass.json').read_text())
  self.assertEqual(first['q1_rule_trial'],result['q1_rule_trial'])
  self.assertEqual(first['selection_preflight']['gate'],'PENDING')
  self.assertEqual(result['selection_preflight']['gate'],'PASS')
  self.assertFalse((root/'history.json').exists());self.assertFalse((root/'ledger.jsonl').exists())
  self.assertFalse((root/'ep62/frozen-calls.json').exists());self.assertFalse((root/'ep62/published-calls.json').exists())
 def test_universe_and_quiet_boundaries(self):
  stocks=[{'code':'9991','return_pct':3,'turnover':50_000_000,'close':5},
          {'code':'9992','return_pct':-3}, {'code':'9993','return_pct':3.000001},
          {'code':'9994','return_pct':-3.000001}, {'code':'9995','turnover':49_999_999.9},
          {'code':'9996','close':4.999999}, {'code':'9101'}, {'code':'0999'},
          {'code':'99999'}, {'code':'9997','market':'興櫃'}, {'code':'9998','industry_code':'91'}]
  result,_=self.run_case(stocks)
  self.assertEqual(self.codes(result),['9992','9991'])
  self.assertEqual({r['stock_id'] for r in result['q1_rule_trial']['revenue_audit']},{'9991','9992'})
 def test_tpex_is_included(self):
  result,_=self.run_case([{'code':'9991','market':'上櫃'}])
  self.assertEqual(self.codes(result),['9991'])
 def test_r3_and_c1_boundaries(self):
  stocks=[{'code':'9991','yoy':0.2}, {'code':'9992','yoy':0.199999},
          {'code':'9993','yoy':0.2,'prior_yoy':[0.2,0.2,0.2]},
          {'code':'9994','prior_yoy':[0.5,0.5,0.5]}, {'code':'9995','foreign':0},
          {'code':'9996','trust':0}, {'code':'9997','foreign':-1}, {'code':'9998','trust':-1}]
  result,_=self.run_case(stocks)
  self.assertEqual(self.codes(result),['9991'])
  audit={r['stock_id']:r for r in result['q1_rule_trial']['revenue_audit']}
  self.assertFalse(audit['9993']['passed']);self.assertEqual(audit['9993']['acc'],0)
 def test_revenue_nonpositive_and_missing(self):
  good={'2026-08':130,'2025-08':100,'2026-07':110,'2025-07':100,'2026-06':110,'2025-06':100,'2026-05':110,'2025-05':100}
  stocks=[]
  for i,(month,value) in enumerate([('2026-08',0),('2025-08',-1),('2026-07',0),('2025-06',0),('2026-05',0)]):
   rev={**good};rev[month]=value;stocks.append({'code':f'999{i}','revenues':rev})
  result,_=self.run_case(stocks);self.assertEqual(self.codes(result),[])
  self.assertTrue(all(not r['passed'] for r in result['q1_rule_trial']['revenue_audit']))
 def test_ranking_tie_and_two_cap(self):
  result,_=self.run_case([{'code':'9991','yoy':0.4,'turnover':200_000_000},
                          {'code':'9992','yoy':0.6,'turnover':50_000_000},
                          {'code':'9993','yoy':0.4,'turnover':300_000_000},
                          {'code':'9994','yoy':0.2}])
  self.assertEqual(self.codes(result),['9992','9993'])
 def test_turnover_tie_uses_unrounded_average(self):
  result,_=self.run_case([{'code':'9991','turnover':50_000_000.1},{'code':'9992','turnover':50_000_000.2},{'code':'9993','turnover':50_000_000}])
  self.assertEqual(self.codes(result),['9992','9991'])
 def test_zero_one_two_counts_without_future_prices(self):
  for count in [0,1,2]:
   with self.subTest(count=count):
    result,_=self.run_case([{'code':f'999{i+1}'} for i in range(count)])
    self.assertEqual(len(self.codes(result)),count)
    self.assertEqual(result['q1_rule_trial']['selection_date_label'],'2026-10-08(Thu)')
 def test_pinned_replay_uses_same_bytes_without_network(self):
  result,root=self.run_case([{'code':'9991'}],replay_pin=True)
  self.assertEqual(json.loads((root/'ep62/q1-revenue/snapshot-ref.json').read_text()),result['q1_rule_trial']['snapshot_ref'])
 def test_thursday_closed_friday_witness_no_future_quotes(self):
  result,_=self.run_case([{'code':'9991'}],guarded_history=True)
  self.assertEqual(result['metadata']['selection_slot_date'],'2026-10-09')
  self.assertEqual(result['metadata']['market_as_of_date'],'2026-10-08')
  self.assertEqual(self.codes(result),['9991'])
 def test_official_csv_snapshot_units_and_raw_hashes(self):
  result,root=self.run_case([{'code':'9991'}],official_snapshot=True,official_only=True)
  lane=result['q1_rule_trial'];proof=lane['ranking'][0]['q1_rule_evidence']
  self.assertEqual(proof['months'][0]['revenue_ntd'],130)
  self.assertEqual(proof['months'][0]['prior_year_revenue_ntd'],100)
  self.assertEqual(self.codes(result),['9991'])
  self.assertEqual(len(lane['snapshot']['sources']),16)
  for ref in lane['snapshot']['sources']:
   self.assertEqual(ref['format'],'mops_csv')
   self.assertEqual(result['input_hashes']['q1_revenue_raw:'+ref['sha256']],ref['sha256'])
 def test_holiday_slot_replays_last_session_bytes_without_network(self):
  result,_=self.run_case([{'code':'9991'}],replay_pin=True)
  self.assertEqual(self.codes(result),['9991'])
  self.assertEqual(result['q1_rule_trial']['snapshot']['selection_slot'],'2026-10-09')
  self.assertTrue(result['q1_rule_trial']['snapshot']['observed_at'].startswith('2026-10-08'))
 def test_missing_revenue_cannot_issue_no_match(self):
  for revs in [{}, {'2026-08':130}]:
   with self.subTest(revs=revs),tempfile.TemporaryDirectory() as temp:
    file=Path(temp)/'case.json';file.write_text(json.dumps({'stocks':[{'code':'9991','revenues':revs}]}))
    result=subprocess.run([sys.executable,str(FIXTURE),'--root',str(Path(temp)/'podcast'),'--case',str(file)],capture_output=True,text=True)
    self.assertNotEqual(result.returncode,0)
    self.assertIn('revenue coverage incomplete',result.stderr)
    self.assertFalse((Path(temp)/'podcast/ep62/biaotai-scan.json').exists())
 def test_complete_no_match_records_eligible_population_and_eight_month_coverage(self):
  result,root=self.run_case([{'code':'9991','yoy':0.19},{'code':'9992','yoy':0.18}])
  lane=result['q1_rule_trial'];self.assertEqual(lane['ranking'],[])
  self.assertEqual(lane['eligible_base_count'],2)
  self.assertEqual(lane['revenue_coverage']['required_cell_count'],16)
  self.assertEqual(lane['revenue_coverage']['observed_cell_count'],16)
  self.assertEqual(lane['revenue_coverage']['coverage_pct'],100)
  cmd=[sys.executable,str(PODCAST/'tools/q1_rule_trial.py'),'--verify-scan',str(root/'ep62/biaotai-scan.json'),'--podcast-dir',str(root)]
  self.assertEqual(subprocess.run(cmd,capture_output=True).returncode,0)
  for mutation in ['coverage','schema']:
   value=json.loads(json.dumps(result))
   if mutation=='coverage':value['q1_rule_trial']['eligible_base_count']=0
   else:del value['evidence'][0]['metrics']['foreign_lots']
   (root/'ep62/biaotai-scan.json').write_text(json.dumps(value))
   rejected=subprocess.run(cmd,capture_output=True,text=True)
   self.assertNotEqual(rejected.returncode,0)
   self.assertIn('coverage witness mismatch' if mutation=='coverage' else 'evidence schema incomplete',rejected.stderr)

 def test_token_comes_from_environment_or_workspace_env_not_a_fixed_home(self):
  import importlib.util,os
  from unittest import mock
  spec=importlib.util.spec_from_file_location('q1_token_case',PODCAST/'tools/q1_rule_trial.py')
  mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
  with mock.patch.dict(os.environ,{'FINMIND_TOKEN':'env-token'}):
   self.assertEqual(mod.token_from_authorized_env(),'env-token')
  source=(PODCAST/'tools/q1_rule_trial.py').read_text()
  self.assertNotIn('/home/chenkuichen',source)
  with tempfile.TemporaryDirectory() as temp:
   tool=Path(temp)/'a/b/c/d/q1_rule_trial.py';tool.parent.mkdir(parents=True)
   tool.write_text(source);(Path(temp)/'.env').write_text('OTHER=1\nFINMIND_TOKEN="file-token"\n')
   spec=importlib.util.spec_from_file_location('q1_token_file',tool)
   mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
   with mock.patch.dict(os.environ,{},clear=True):
    self.assertEqual(mod.token_from_authorized_env(),'file-token')
    explicit=Path(temp)/'worktree/.env';explicit.parent.mkdir();explicit.write_text('FINMIND_TOKEN=explicit-token\n')
    self.assertEqual(mod.token_from_authorized_env(explicit),'explicit-token')
    (Path(temp)/'.env').unlink()
    with self.assertRaises(mod.TrialAbort):mod.token_from_authorized_env()
 def test_policy_provenance_files_are_checked(self):
  result,root=self.run_case([{'code':'9991'}])
  cmd=[sys.executable,str(PODCAST/'tools/q1_rule_trial.py'),'--verify-scan',str(root/'ep62/biaotai-scan.json'),'--podcast-dir',str(root)]
  self.assertEqual(subprocess.run(cmd,capture_output=True).returncode,0)
  for name in ['q1-rule-trial-owner-rulings-2026-10-06.md','q1-rule-trial-preregistration-2026-10-06.md']:
   with self.subTest(name=name):
    file=root/'data/strategy-evaluation'/name;original=file.read_bytes()
    file.write_bytes(original+b' ')
    self.assertNotEqual(subprocess.run(cmd,capture_output=True).returncode,0)
    file.unlink()
    self.assertNotEqual(subprocess.run(cmd,capture_output=True).returncode,0)
    file.write_bytes(original)
 def test_trial_duration_and_snapshot_vintage_main_rejects(self):
  # 10/16 是正常週五（選股最後交易日＝出卡日），23:01 已過截止；10/8 選股時 10/9 23:01 也過截止。
  for case in [{'selection_date':'2027-04-08'},{'selection_date':'2026-10-16','snapshot_clock':'T23:01:00+08:00'},
               {'selection_date':'2026-10-08','snapshot_at':'2026-10-09T23:01:00+08:00'},
               {'selection_date':'2026-10-08','snapshot_at':'2026-10-09T17:00:00+08:00','raw_at':'2026-10-09T16:59:00+08:00'},
               {'selection_date':'2026-10-08','snapshot_clock':'T23:01:00+08:00'},
               {'selection_date':'2026-10-08','snapshot_clock':'T13:29:00+08:00'},
               {'selection_date':'2026-10-08','snapshot_slot':'2026-10-08'}]:
   with self.subTest(case=case),tempfile.TemporaryDirectory() as temp:
    file=Path(temp)/'case.json';file.write_text(json.dumps({'stocks':[{'code':'9991'}],**case}))
    run=subprocess.run([sys.executable,str(FIXTURE),'--root',str(Path(temp)/'podcast'),'--case',str(file)],capture_output=True,text=True)
    self.assertNotEqual(run.returncode,0)
    self.assertFalse((Path(temp)/'podcast/ep62/biaotai-scan.json').exists())
 def test_fourteenth_day_availability(self):
  for day,expected in [('2026-10-13','2026-08'),('2026-10-14','2026-09')]:
   with self.subTest(day=day):
    result,_=self.run_case([{'code':'9991'}],day)
    self.assertEqual(result['q1_rule_trial']['revenue_audit'][0]['latest_month'],expected)
 def test_raw_and_policy_hash_bindings_and_tamper_gate(self):
  result,root=self.run_case([{'code':'9991'}]);lane=result['q1_rule_trial']
  snapshot=root/lane['snapshot_ref']['path']
  self.assertEqual(hashlib.sha256(snapshot.read_bytes()).hexdigest(),lane['snapshot_ref']['sha256'])
  for ref in lane['snapshot']['sources']:
   raw=snapshot.parent/ref['path']
   self.assertEqual(hashlib.sha256(raw.read_bytes()).hexdigest(),ref['sha256'])
   self.assertEqual(result['input_hashes']['q1_revenue_raw:'+ref['sha256']],ref['sha256'])
  cmd=[sys.executable,str(PODCAST/'tools/q1_rule_trial.py'),'--verify-scan',str(root/'ep62/biaotai-scan.json'),'--podcast-dir',str(root)]
  self.assertEqual(subprocess.run(cmd,capture_output=True).returncode,0)
  raw=snapshot.parent/lane['snapshot']['sources'][0]['path'];raw.write_bytes(raw.read_bytes()+b' ')
  self.assertNotEqual(subprocess.run(cmd,capture_output=True).returncode,0)
 def test_snapshot_source_identity_vintage_and_csv_month_gates(self):
  cases=['manifest month','manifest date','CAS path','raw vintage','FinMind stock','FinMind created','FinMind duplicates','official month']
  for name in cases:
   with self.subTest(name=name):
    result,root=self.run_case([{'code':'9991'}],official_snapshot=name=='official month',official_only=name=='official month')
    lane=result['q1_rule_trial'];snap=lane['snapshot'];oldfile=root/lane['snapshot_ref']['path']
    ref=snap['sources'][0];raw=oldfile.parent/ref['path']
    if name=='manifest month':snap['latest_month']='2026-09'
    elif name=='manifest date':snap['selection_date']='2026-10-07'
    elif name=='CAS path':
     dest=oldfile.parent/raw.name;dest.write_bytes(raw.read_bytes());ref['path']=raw.name
    elif name=='raw vintage':ref['observed_at']='2026-10-08T18:01:00+08:00'
    elif name=='FinMind stock':ref['stock_id']='8888'
    else:
     body=raw.read_bytes()
     if name=='official month':
      y,m=map(int,ref['month'].split('-'));body=body.replace(f'{y-1911}/{m}'.encode(),b'100/1')
     else:
      data=json.loads(body)
      if name=='FinMind created':data['data'][0]['create_time']='2026-10-09'
      else:data['data'].insert(0,{**data['data'][0],'revenue':131})
      body=json.dumps(data).encode()
     digest=hashlib.sha256(body).hexdigest();dest=oldfile.parent/'raw'/f'{digest}.json';dest.write_bytes(body)
     oldkey='q1_revenue_raw:'+ref['sha256'];newkey='q1_revenue_raw:'+digest
     ref['sha256']=digest;ref['path']='raw/'+dest.name
     for hashes in [lane['input_hashes'],result['input_hashes']]:hashes.pop(oldkey);hashes[newkey]=digest
    payload=json.dumps(snap).encode();digest=hashlib.sha256(payload).hexdigest()
    dest=oldfile.parent/f'q1-revenue-{digest}.json';dest.write_bytes(payload)
    lane['snapshot_ref']={'path':str(dest.relative_to(root)),'sha256':digest}
    oldkey='q1_revenue_snapshot:'+oldfile.name;newkey='q1_revenue_snapshot:'+dest.name
    for hashes in [lane['input_hashes'],result['input_hashes']]:hashes.pop(oldkey);hashes[newkey]=digest
    scanfile=root/'ep62/biaotai-scan.json';scanfile.write_text(json.dumps(result))
    run=subprocess.run([sys.executable,str(PODCAST/'tools/q1_rule_trial.py'),'--verify-scan',str(scanfile),'--podcast-dir',str(root)],capture_output=True,text=True)
    self.assertNotEqual(run.returncode,0,name)
 def test_snapshot_hash_and_policy_tamper(self):
  result,root=self.run_case([{'code':'9991'}]);snapshot=root/result['q1_rule_trial']['snapshot_ref']['path']
  cmd=[sys.executable,str(PODCAST/'tools/q1_rule_trial.py'),'--verify-scan',str(root/'ep62/biaotai-scan.json'),'--podcast-dir',str(root)]
  original=snapshot.read_bytes();snapshot.write_bytes(original+b' ')
  self.assertNotEqual(subprocess.run(cmd,capture_output=True).returncode,0);snapshot.write_bytes(original)
  policy=root/'data/strategy-evaluation/q1-rule-trial-policy-v1.json';policy.write_bytes(policy.read_bytes()+b' ')
  # Repin every public reference: only the approved-policy byte lock can reject.
  scanfile=root/'ep62/biaotai-scan.json';scan=json.loads(scanfile.read_text())
  digest=hashlib.sha256(policy.read_bytes()).hexdigest()
  scan['q1_rule_trial']['policy_ref']['sha256']=digest
  key='q1_trial_policy:data/strategy-evaluation/q1-rule-trial-policy-v1.json'
  scan['q1_rule_trial']['input_hashes'][key]=digest;scan['input_hashes'][key]=digest
  scanfile.write_text(json.dumps(scan))
  self.assertNotEqual(subprocess.run(cmd,capture_output=True).returncode,0)

if __name__=='__main__':unittest.main()
