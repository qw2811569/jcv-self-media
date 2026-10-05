import test from 'node:test'
import { validateHybridQuadrantSelection } from './lib/hybrid-quadrant-selection.mjs'
import { DRAFT_MARKER, releaseMarker } from './lib/friday-release-markers.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { prepareResearchMainlineCalendar } from './prepare-research-mainline-calendar.mjs'
import { validateScanTradingSessions } from './selection-validation.mjs'
import { computeQ1Kpi } from './lib/strategy-governance.mjs'
import { evaluateQ1TrialPublicCopy } from './lib/q1-rule-trial.mjs'
import { createHash } from 'node:crypto'
const source = path.resolve(import.meta.dirname,'..')
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const read = file => JSON.parse(fs.readFileSync(file))
const write = (file,obj) => fs.writeFileSync(file,JSON.stringify(obj,null,2)+'\n')
const cardName = '下週族群風向'
function syncAuthority(f) {
  const card=read(path.join(f.dir,'card-data.json'))
  const projection=read(path.join(f.dir,'draft-roster-projection.json'))
  projection.draft_roster.hybrid_selection_authority=card.hybrid_selection_authority
  projection.draft_contracts.selection_policy.hybrid_selection_authority=card.hybrid_selection_authority
  write(path.join(f.dir,'draft-roster-projection.json'),projection)
}
function repinScan(f) {
  const scanFile=path.join(f.ep,'biaotai-scan.json')
  const finalFile=path.join(f.ep,'selection-finalization.json')
  const final=read(finalFile);final.scan_sha256=sha(scanFile);write(finalFile,final)
  const cardFile=path.join(f.dir,'card-data.json');const card=read(cardFile)
  card.generated_from['biaotai-scan.json']=sha(scanFile)
  card.generated_from['selection-finalization.json']=sha(finalFile)
  card.hybrid_selection_authority.q2_q4.finalization_ref.sha256=sha(finalFile)
  write(cardFile,card)
  const projectionFile=path.join(f.dir,'draft-roster-projection.json');const projection=read(projectionFile)
  projection.draft_roster.roster_source.sha256=sha(scanFile);write(projectionFile,projection)
  syncAuthority(f)
}
function fixture(t,count=2,withQ2=false) {
  const outer=fs.mkdtempSync(path.join(os.tmpdir(),'q1-trial-chain-'))
  const root=path.join(outer,'workspace/podcast');fs.mkdirSync(root,{recursive:true})
  t.after(()=>fs.rmSync(outer,{recursive:true,force:true}))
  const file=path.join(root,'case.json')
  write(file,{guarded_history:true,stocks:[...Array.from({length:count},(_,i)=>({code:`999${i+1}`})),
    ...(withQ2?[{code:'9981',return_pct:21,foreign:1000,trust:1000},{code:'9982',return_pct:22,foreign:1000,trust:1000}]:[])]})
  const run=spawnSync('python3',[path.join(source,'tools/testlib/q1-trial-fixture.py'),'--root',root,'--case',file],{encoding:'utf8'})
  assert.equal(run.status,0,run.stderr)
  fs.cpSync(path.join(source,'tools'),path.join(root,'tools'),{recursive:true})
  for(const name of ['prepare-q1-rule-trial-draft.mjs','prepare-friday-release.mjs','check-research-mainline-strategy.mjs','freeze-published-calls.mjs','check-forecast-contracts.mjs']) fs.copyFileSync(path.join(source,'tools',name),path.join(root,'tools',name))
  const ep=path.join(root,'ep62');const dir=path.join(ep,cardName);fs.mkdirSync(dir)
  const scan=read(path.join(ep,'biaotai-scan.json'))
  write(path.join(ep,'selection-finalization.json'),{episode:'ep62',scan_sha256:sha(path.join(ep,'biaotai-scan.json'))})
  write(path.join(ep,'market-pack.json'),{schema_version:'market-pack/v1',episode:62,as_of:'2026-10-08',session_dates:['2026-10-05','2026-10-06','2026-10-07','2026-10-08'],rows:['twse','tpex'].map(market=>({date:'2026-10-08',market,breadth:{scope:'ordinary_share',advancing:10,universe_count:100}}))})
  const calendar='research-mainline-trading-calendar-2026-10-09.json'
  fs.copyFileSync(path.join(source,'ep58',cardName,'twse-holiday-schedule.json'),path.join(ep,calendar))
  const base=read(path.join(source,'ep58',cardName,'card-data.json'))
  base.draft=true;base.canonical_frozen_calls_sha256=null;
  base.episode='EP62';base.q4_disclosure=null;base.ranking=[];base.matrix=[];base.empty_quadrants=[1,2,3,4]
  base.generated_from={[calendar]:sha(path.join(ep,calendar))}
  Object.assign(base.dates,{as_of:'2026-10-08',selection_slot_date:'2026-10-09',actual_start:'2026-10-05',price_start:'2026-10-02',prediction_start:'2026-10-12',prediction_end:'2026-10-16',prediction_sessions:['2026-10-12','2026-10-13','2026-10-14','2026-10-15','2026-10-16'],prediction_calendar_note:'',drafted_at:'2026-10-09T12:00:00Z'})
  const projection=read(path.join(source,'ep58',cardName,'draft-roster-projection.json'))
  const q2Template=projection.draft_roster.calls.find(row=>row.quadrant===2)
  const q2Contract=projection.draft_contracts.contracts.find(row=>row.call_id===q2Template.call_id)
  projection.schema_version='friday-draft-roster-projection-v1';projection.episode='EP62';projection.drafted_at=base.dates.drafted_at
  Object.assign(projection.draft_roster,{episode:'EP62',drafted_at:base.dates.drafted_at,calls:[],canonical_frozen_calls:null})
  Object.assign(projection.draft_contracts,{episode:'EP62',drafted_at:base.dates.drafted_at,contracts:[],window:{start:'2026-10-12',end:'2026-10-16'}})
  if(withQ2)for(const code of ['9981','9982']) {
    const call={...q2Template,code,call_id:`EP62-${code}`,window:projection.draft_contracts.window}
    projection.draft_roster.calls.push(call)
    projection.draft_contracts.contracts.push({...q2Contract,call_id:call.call_id})
  }
  write(path.join(dir,'card-data.json'),base);write(path.join(dir,'draft-roster-projection.json'),projection)
  write(path.join(dir,'render-options.json'),{revealWindows:{evaluation:{start:'2026-10-05',end:'2026-10-08'},price:{start:'2026-10-02',end:'2026-10-08'}},closedDayNames:{},revealCorrection:null})
  const tool=path.join(root,'tools/prepare-q1-rule-trial-draft.mjs')
  const cli=(extra=[])=>spawnSync(process.execPath,[tool,'--episode','ep62','--root',root,...extra],{encoding:'utf8'})
  const assemble=cli();assert.equal(assemble.status,0,assemble.stderr)
  return {root,ep,dir,cli,scan}
}

test('Q1 trial 真鏈：0／1／2 檔 card-data／projection 同源同序，研究主線缺件／損壞均不擋',t=>{
  for(const count of [0,1,2]) {
    const f=fixture(t,count)
    for(const status of ['missing','malformed','MISSED_ISSUANCE']) {
      if(status!=='missing')fs.writeFileSync(path.join(f.root,'data/strategy-evaluation/research-mainline-shadow-index.json'),status==='malformed'?'broken':JSON.stringify({status}))
      const check=f.cli(['--check']);assert.equal(check.status,0,check.stderr)
    }
    const card=read(path.join(f.dir,'card-data.json'));const projection=read(path.join(f.dir,'draft-roster-projection.json'))
    assert.deepEqual(card.ranking.map(row=>row.code),projection.draft_roster.calls.map(row=>row.code))
    assert.equal(card.ranking.length,count)
    if(count)assert.deepEqual(projection.draft_contracts.profile_snapshots['quadrants-v2.q1-rule-trial@1'].threshold,
      {metric:'excess_return_vs_taiex_total_return_pp',hit:'excess > +2',partial:'-2 <= excess <= +2',miss:'excess < -2'})
    assert.ok(!Object.hasOwn(card,'q1_research_issuance'))
    const html=fs.readFileSync(path.join(f.dir,'EP62-下週族群風向.html'),'utf8')
    assert.match(html, /data-quadrant="1"><div class="quad-label"><span class="dot"><\/span>① 埋伏股（試行）<\/div>/);assert.ok(html.includes('以選股週最後交易日收盤計，實際進場價可能不同'))
    if(!count)assert.ok(html.includes('本週無符合'))
  }
})

test('Q1 trial 真鏈：名單、來源、profile、projection、hash gate 逐一拒收漂移',t=>{
  const mutations=[
    ['legacy contract',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.hybrid_selection_authority.contract_version='research-q1-scanner-q234-v2';write(file,value);syncAuthority(f)}],
    ['state',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.q1_rule_trial.state='NO_MATCH';write(file,value)}],
    ['session tail',f=>{const file=path.join(f.ep,'market-pack.json');const value=read(file);value.session_dates.pop();write(file,value);const c=path.join(f.dir,'card-data.json');const card=read(c);card.generated_from['market-pack.json']=sha(file);write(c,card)}],
    ['card roster',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.ranking[0].code='8888';write(file,value)}],
    ['authority roster',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.hybrid_selection_authority.q1.stock_ids=['8888'];write(file,value);syncAuthority(f)}],
    ['research source',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.hybrid_selection_authority.q1.lane='research_mainline';write(file,value);syncAuthority(f)}],
    ['snapshot identity',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.hybrid_selection_authority.q1.snapshot_ref.sha256='0'.repeat(64);write(file,value);syncAuthority(f)}],
    ['policy identity',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.hybrid_selection_authority.q1.policy_ref.sha256='0'.repeat(64);write(file,value);syncAuthority(f)}],
    ['projection order',f=>{const file=path.join(f.dir,'draft-roster-projection.json');const value=read(file);value.draft_roster.calls.splice(2,2,...value.draft_roster.calls.slice(2).reverse());value.draft_contracts.contracts.splice(2,2,...value.draft_contracts.contracts.slice(2).reverse());write(file,value)}],
    ['capacity',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.hybrid_selection_authority.q1.capacity=3;write(file,value);syncAuthority(f)}],
    ['research ref',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.hybrid_selection_authority.q1.issuance_ref={path:'shadow.json',sha256:'0'.repeat(64)};write(file,value);syncAuthority(f)}],
    ['Q234 roster',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.hybrid_selection_authority.q2_q4.stock_ids_by_quadrant.q2=['8888'];write(file,value);syncAuthority(f)}],
    ['matrix',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.matrix.reverse();write(file,value)}],
    ['empty quadrants',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.empty_quadrants=[];write(file,value)}],
    ['market date',f=>{const file=path.join(f.ep,'market-pack.json');const value=read(file);value.as_of='2026-10-07';write(file,value);const cardFile=path.join(f.dir,'card-data.json');const card=read(cardFile);card.generated_from['market-pack.json']=sha(file);write(cardFile,card)}],
    ['breadth',f=>{const file=path.join(f.ep,'market-pack.json');const value=read(file);value.rows[0].breadth.scope='ETF';write(file,value);const cardFile=path.join(f.dir,'card-data.json');const card=read(cardFile);card.generated_from['market-pack.json']=sha(file);write(cardFile,card)}],
    ['copy bindings',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.hybrid_selection_authority.copy_bindings.cover_kicker.value=99;write(file,value);syncAuthority(f)}],
    ['source hash',f=>{const file=path.join(f.dir,'card-data.json');const value=read(file);value.generated_from['market-pack.json']='0'.repeat(64);write(file,value)}],
    ['profile snapshot',f=>{const file=path.join(f.dir,'draft-roster-projection.json');const value=read(file);value.draft_contracts.profile_snapshots['quadrants-v2.q1-rule-trial@1'].threshold.hit='excess >= +2';write(file,value)}],
    ['projection',f=>{const file=path.join(f.dir,'draft-roster-projection.json');const value=read(file);value.draft_roster.calls[0].code='8888';write(file,value)}],
    ['raw bytes',f=>{const ref=f.scan.q1_rule_trial.snapshot.sources[0];const file=path.join(f.ep,'q1-revenue',ref.path);fs.appendFileSync(file,' ')}],
    ['finalization',f=>fs.appendFileSync(path.join(f.ep,'selection-finalization.json'),' ')],
    ['input hashes',f=>{const file=path.join(f.ep,'biaotai-scan.json');const value=read(file);delete value.input_hashes[Object.keys(value.input_hashes).find(key=>key.startsWith('q1_revenue_raw:'))];write(file,value);repinScan(f)}],
  ]
  for(const [name,mutate]of mutations){const f=fixture(t,2,name==='projection order');mutate(f);const result=f.cli(['--check']);assert.notEqual(result.status,0,name+' must BLOCK');assert.match(result.stderr,/BLOCK: (q1 rule trial:|trial |draft |hybrid |缺|projection|finalization)/,name+' must fail in the domain gate')}
})

test('Q1 trial forecast 真 CLI：新 profile 與公開母體同序；研究 issuance 不擋，尺漂移必擋',t=>{
  const f=fixture(t)
  const projection=read(path.join(f.dir,'draft-roster-projection.json'))
  write(path.join(f.ep,'forecast-contracts.json'),projection.draft_contracts)
  write(path.join(f.ep,'frozen-calls.json'),projection.draft_roster)
  write(path.join(f.ep,'published-calls.json'),{episode:'EP62',window:projection.draft_contracts.window,calls:projection.draft_roster.calls})
  fs.writeFileSync(path.join(f.ep,'research-mainline-shadow-issuance.json'),'malformed shadow only')
  const run=()=>spawnSync(process.execPath,[path.join(f.root,'tools/check-forecast-contracts.mjs'),'ep62'],{encoding:'utf8'})
  const good=run();assert.equal(good.status,0,good.stderr)
  const contracts=read(path.join(f.ep,'forecast-contracts.json'))
  contracts.profile_snapshots['quadrants-v2.q1-rule-trial@1'].threshold.hit='excess >= +2'
  write(path.join(f.ep,'forecast-contracts.json'),contracts)
  const rejected=run();assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/trial profile snapshot 漂移/)
})

test('Q1 shadow settlement 真 CLI：主線照常嘗試結算，失敗留收據並不阻公開鏈',t=>{
  const outer=fs.mkdtempSync(path.join(os.tmpdir(),'q1-shadow-settle-'));t.after(()=>fs.rmSync(outer,{recursive:true,force:true}))
  const root=path.join(outer,'podcast');fs.mkdirSync(path.join(root,'tools'),{recursive:true})
  fs.copyFileSync(path.join(source,'tools/settle-research-shadow-nonblocking.mjs'),path.join(root,'tools/settle-research-shadow-nonblocking.mjs'))
  for(const code of [0,9]) {
    fs.writeFileSync(path.join(root,'tools/settle-research-mainline.mjs'),`process.exit(${code})`)
    const run=spawnSync(process.execPath,[path.join(root,'tools/settle-research-shadow-nonblocking.mjs'),'ep63'],{encoding:'utf8'})
    assert.equal(run.status,0,run.stderr)
    const receipt=read(path.join(root,'ep63/research-mainline-shadow-settlement-attempt.json'))
    assert.equal(receipt.exit_code,code);assert.equal(receipt.public_release_blocker,false)
    assert.equal(receipt.status,code===0?'SHADOW_SETTLEMENT_COMPLETED':'SHADOW_SETTLEMENT_FAILED')
  }
})

test('Q1 trial calendar producer bypasses broken research index/journal; release blocks a missing official calendar cleanly',async t=>{
  const f=fixture(t,1)
  const calendar=path.join(f.ep,'research-mainline-trading-calendar-2026-10-09.json')
  const bytes=fs.readFileSync(calendar);fs.unlinkSync(calendar)
  fs.writeFileSync(path.join(f.root,'data/strategy-evaluation/research-mainline-shadow-index.json'),'broken')
  fs.writeFileSync(path.join(f.root,'data/strategy-evaluation/research-mainline-shadow-journal.json'),'broken')
  const missing=f.cli(['--check']);assert.equal(missing.status,2);assert.match(missing.stderr,/缺當集官方日曆/)
  let fetched=0
  const result=await prepareResearchMainlineCalendar({podcastDir:f.root,episode:'ep62',now:new Date('2026-10-08T20:00:00+08:00'),write:true,
    request:async ()=>{fetched++;return {ok:true,headers:new Headers({'content-type':'application/json'}),arrayBuffer:async()=>bytes}}})
  assert.equal(result.status,'WRITTEN',JSON.stringify(result));assert.equal(fetched,1)
  assert.equal(fs.readFileSync(calendar).equals(bytes),true)
  const check=f.cli(['--check']);assert.equal(check.status,0,check.stderr)
})

test('Q1 trial public copy exact DOM slots reject trial tags elsewhere and misplaced empty/disclosure text',()=>{
  const publicCopy={label:'① 埋伏股（試行）',empty:'本週無符合',disclosure:'以選股週最後交易日收盤計，實際進場價可能不同'}
  const good={label:publicCopy.label,empty:publicCopy.empty,registerNote:publicCopy.disclosure,count:0,publicCopy}
  assert.deepEqual(evaluateQ1TrialPublicCopy(good),[])
  for(const mutate of [{label:'① 埋伏股'},{empty:''},{registerNote:'格內百分比為本週已發生報酬'}])assert.ok(evaluateQ1TrialPublicCopy({...good,...mutate}).length)
  assert.ok(evaluateQ1TrialPublicCopy({...good,count:1}).length)
})

test('Q1 trial freeze real CLI writes typed published-calls for 0/1/2 picks, even with legacy decay status',async t=>{
  // The browser reads real DOM; only the transport fixture and local font
  // configuration are synthetic. No selection/freeze module is stubbed.
  let playwrightPath
  try {playwrightPath=createRequire(import.meta.url).resolve('playwright/package.json')}
  catch {if(process.env.Q1_TRIAL_REQUIRE_BROWSER==='1')assert.fail('playwright required by CI');t.skip('playwright unavailable; run in the declared browser verifier environment');return}
  const {chromium}=await import(pathToFileURL(path.join(path.dirname(playwrightPath),'index.mjs')).href)
  const {installCardFontResourceTracker,readCardFontIntegrity}=await import('./lib/card-font-integrity.mjs')
  for(const [count,withQ2] of [[0,false],[0,true],[1,true],[2,true]]) {
    const f=fixture(t,count,withQ2)
    fs.cpSync(path.join(source,'data/strategy-evaluation'),path.join(f.root,'data/strategy-evaluation'),{recursive:true})
    fs.symlinkSync(path.dirname(path.dirname(playwrightPath)),path.join(f.root,'node_modules'),'dir')
    // Legacy scanner status is irrelevant to typed trial issuance.
    const scanFile=path.join(f.ep,'biaotai-scan.json');const scan=read(scanFile)
    for(const row of [...scan.evidence,...scan.q1_rule_trial.ranking].filter(row=>scan.q1_rule_trial.ranking.some(q=>q.stock_id===row.stock_id)))row.status={...row.status,label:'續訊號・衰退'}
    write(scanFile,scan);repinScan(f)
    const assembled=f.cli();assert.equal(assembled.status,0,assembled.stderr)
    const projection=read(path.join(f.dir,'draft-roster-projection.json'))
    write(path.join(f.ep,'frozen-calls.json'),projection.draft_roster)
    write(path.join(f.ep,'forecast-contracts.json'),projection.draft_contracts)
    const card=read(path.join(f.dir,'card-data.json'));card.draft=false;write(path.join(f.dir,'card-data.json'),card)
    const htmlFile=path.join(f.dir,'EP62-下週族群風向.html')
    // Platform fonts are outside this VM's production contract. Use a real
    // system-font DOM fixture rather than pretending Mac fonts were verified.
    const html=fs.readFileSync(htmlFile,'utf8').replace(/<style>[\s\S]*?<\/style>/u,'<style>body{font-family:sans-serif}</style>')
      .replace(DRAFT_MARKER,releaseMarker('2026-10-09'))
    fs.writeFileSync(htmlFile,html)
    let browser
    try { browser=await chromium.launch({headless:true}) }
    catch { browser=await chromium.launch({headless:true,channel:'chrome'}) }
    let integrity
    try {const page=await browser.newPage();const tracker=await installCardFontResourceTracker(page);await page.goto(pathToFileURL(htmlFile).href);integrity=await readCardFontIntegrity(page,tracker);tracker.dispose()
      const publicCopy=card.q1_rule_trial.public_copy
      const extract=()=>page.evaluate(()=>({label:document.querySelector('[data-quadrant="1"] .quad-label').innerText.trim(),empty:document.querySelector('[data-quadrant="1"] .q-disclosure')?.innerText.trim()??'',registerNote:document.querySelector('[data-role="quadrants"] .register-note').innerText}))
      assert.deepEqual(evaluateQ1TrialPublicCopy({...await extract(),count,publicCopy}),[])
      await page.locator('[data-quadrant="1"] .quad-label').evaluate(el=>el.textContent='① 埋伏股')
      assert.match(evaluateQ1TrialPublicCopy({...await extract(),count,publicCopy}).join(' '),/quad-label/)
      // Reload the unmodified file before the real freeze subprocess.
    }
    finally {await browser.close()}
    write(path.join(f.ep,'card-qa.config.json'),{scopes:{friday_carousel:{font_integrity:{...integrity.hashes,systemFontFiles:[]}}}})
    const run=spawnSync(process.execPath,[path.join(f.root,'tools/freeze-published-calls.mjs'),'ep62'],{encoding:'utf8',timeout:30000})
    assert.equal(run.status,0,run.stdout+run.stderr)
    const published=read(path.join(f.ep,'published-calls.json'))
    assert.equal(published.issued_at,'2026-10-09')
    assert.deepEqual(published.calls.filter(row=>row.quadrant===1).map(row=>row.code),Array.from({length:count},(_,i)=>`999${i+1}`))
    assert.ok(published.calls.filter(row=>row.quadrant===1).every(row=>row.source_status_code==='q1_rule_trial'))
    if(count===0 && !withQ2) {
      const qa=()=>spawnSync(process.execPath,[path.join(f.root,'tools/check-card-qa.mjs'),'ep62'],{encoding:'utf8',timeout:60000})
      const original=fs.readFileSync(htmlFile,'utf8')
      let checked=qa();assert.doesNotMatch(checked.stdout+checked.stderr,/Q1 trial/)
      for(const [from,to,reason] of [
        ['① 埋伏股（試行）','① 埋伏股','quad-label'],
        [card.q1_rule_trial.public_copy.disclosure,'','register-note'],
        [card.q1_rule_trial.public_copy.empty,'','空格']]) {
        fs.writeFileSync(htmlFile,original.replace(from,to));checked=qa()
        assert.notEqual(checked.status,0)
        assert.match(checked.stdout+checked.stderr,new RegExp(`Q1 trial.*${reason}`))
      }
      fs.writeFileSync(htmlFile,original)
    }
    if(withQ2) {
      // Q2 cannot claim a trial Q1 exemption by altering its own frozen/published fields.
      const publishedFile=path.join(f.ep,'published-calls.json');const saved=fs.readFileSync(publishedFile)
      const forged=read(publishedFile);const q2=forged.calls.find(row=>row.quadrant===2)
      q2.quadrant=1;q2.source_status_code='q1_rule_trial';write(publishedFile,forged)
      const changed=read(scanFile);changed.evidence.find(row=>row.stock_id===q2.code).status.label='續訊號・衰退';write(scanFile,changed);repinScan(f)
      const denied=spawnSync(process.execPath,[path.join(f.root,'tools/check-forecast-contracts.mjs'),'ep62'],{encoding:'utf8'})
      assert.notEqual(denied.status,0);assert.match(denied.stderr,/scan status=.*衰退/)
      fs.writeFileSync(publishedFile,saved)
      changed.evidence.find(row=>row.stock_id===q2.code).status.label='新訊號';write(scanFile,changed);repinScan(f)
    }
    const forecast=spawnSync(process.execPath,[path.join(f.root,'tools/check-forecast-contracts.mjs'),'ep62'],{encoding:'utf8'})
    assert.equal(forecast.status,0,forecast.stderr)
    const kpi=computeQ1Kpi({publishedCalls:published,verdicts:{results:published.calls.map(row=>({call_id:row.call_id,verdict:'中',excess_pct_points:10}))}})
    assert.equal(kpi.issued_q1_count,0,JSON.stringify(kpi))
  }
})


test('Thursday trial calendar advance proof is independently checked by selection-validation consumer',t=>{
  const f=fixture(t,1);const scan=read(path.join(f.ep,'biaotai-scan.json'))
  assert.deepEqual(validateScanTradingSessions(scan,62),['2026-10-05','2026-10-06','2026-10-07','2026-10-08'])
  for(const patch of [{proof:'guessed'},{last_complete_session:'2026-10-07'}]){
    const changed=structuredClone(scan);Object.assign(changed.market_calendar.observations.find(row=>row.status==='VERIFIED_CLOSED_ADVANCE'),patch)
    const payload={...changed.market_calendar};delete payload.snapshot_sha256
    const stable=value=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):Array.isArray(value)?value.map(stable):value
    changed.market_calendar.snapshot_sha256=createHash('sha256').update(JSON.stringify(stable(payload))).digest('hex')
    if(changed.selection_preflight?.source_hashes?.market_calendar)changed.selection_preflight.source_hashes.market_calendar=changed.market_calendar.snapshot_sha256
    assert.throws(()=>validateScanTradingSessions(changed,62),/scan advance closure authority/)
  }
})


test('calendar malformed registry stays INPUT_BLOCKED and trial weekday is independently checked',async t=>{
  const f=fixture(t,0);const file=path.join(f.root,'episode-registry.json');const saved=fs.readFileSync(file)
  fs.writeFileSync(file,'broken')
  const legacy=await prepareResearchMainlineCalendar({podcastDir:f.root,episode:'ep60',now:new Date('2026-10-09T18:00:00+08:00')})
  assert.equal(legacy.status,'INPUT_BLOCKED')
  fs.writeFileSync(file,saved);const registry=read(file);registry.episodes.ep62.air_date='2026-10-08';write(file,registry)
  const trial=await prepareResearchMainlineCalendar({podcastDir:f.root,episode:'ep62',now:new Date('2026-10-09T18:00:00+08:00')})
  assert.equal(trial.status,'INPUT_BLOCKED');assert.match(trial.errors[0].message,/Friday/)
})


test('EP62 rejects actual legacy research contract at authority boundary before reading research refs',t=>{
  const f=fixture(t,0)
  const legacy=read(path.join(source,'ep58',cardName,'card-data.json'))
  assert.equal(legacy.hybrid_selection_authority.contract_version,'research-q1-scanner-q234-v2')
  assert.throws(()=>validateHybridQuadrantSelection({podcastDir:f.root,episodeDir:f.ep,cardData:legacy,scan:f.scan,finalization:{}}),
    /EP62 trial 必須使用規則 scanner authority/)
})
