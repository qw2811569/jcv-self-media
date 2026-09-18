from pathlib import Path
import json,hashlib,datetime,subprocess
r=Path('docs/self-media');p=r/'podcast';out=r/'stock-reports/2026-09-15-wave-candidates/corpus/market-wide/podcast-sync'
paths=['ep55/cowork/brief.research.json','ep55/holdings-source.md','ep55/market-pack.json','ep55/sector-board.json','ep55/editorial-intake.postclose-delta.json','.tmp/post-close/latest.json','industry-map-roadmap.md']
receipts=[]
for s in paths:
 b=(p/s).read_bytes();receipts.append({'path':'podcast/'+s,'bytes':len(b),'sha256':hashlib.sha256(b).hexdigest()})
check=subprocess.run(['node',str(p/'tools/check-cowork-brief.mjs'),'--episode','ep55','--phase','research','--check'],capture_output=True,text=True);assert check.returncode==0,check.stderr
status=subprocess.run(['node',str(p/'tools/run-cowork-handoff.mjs'),'--episode','ep55','--phase','writing','--mode','status'],capture_output=True,text=True);assert status.returncode==0,status.stderr
brief=json.loads((p/'ep55/cowork/brief.research.json').read_text());raw=json.loads((p/'.tmp/post-close/latest.json').read_text())
assert len(brief['required_inputs'])==114
assert any(i['role']=='industry_map_roadmap' and i['sha256']=='333439715a14a16fbfe7c631c81808a9b2ab205effc675ac85ff8a8228479100' for i in brief['required_inputs'])
assert '1,975' in json.dumps(brief,ensure_ascii=False)
x={'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'scope':'actual EP55 local research input handoff, not Cowork execution or recording/publication','sources':receipts,'brief_check':{'exit_code':check.returncode,'stdout':check.stdout},'consumer_status':json.loads(status.stdout),'witness':raw,'recovery':{'initial_producer_exit':1,'initial_block':'holdings-source.md missing after successful official market collection','local_builder_exit':0,'local_checker_exit':0,'existing_trigger_read_only_retry_exit':0,'raw_and_witness_preserved':True},'remote_shared_research':{'initial_run':'PUBLISHED_REMOTE','source_sha':'08a8ad288aa7292c027e3f40f19f553f85e397e596ac2f007008add63a8250a7','scope':'shared research projection, not an episode','vm_consumer_verified':False,'retry_auto_review_rejected':True,'safe_alternative':'local build/check then delivered-branch read-only recheck; no second upload'},'limits':['No Cowork staged research-pack or new transcript yet','Writing brief awaits actual staged research; not bypassed','Historical handoff receipt retains initial prepare failure; fresh source check and consumer status above are current']}
(out/'production-recovery.json').write_text(json.dumps(x,ensure_ascii=False,indent=2)+'\n')
(out/'ep55-research-brief.snapshot.json').write_bytes((p/'ep55/cowork/brief.research.json').read_bytes())
print(check.stdout,status.stdout)
