import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync, spawn } from 'node:child_process'
import { checkQ1TrialPin, inspectQ1TrialPin } from './check-q1-trial-pin.mjs'
import { classifyLaneResult } from './lib/production-notify.mjs'
function fixture(t) {
  const outer=fs.mkdtempSync(path.join(os.tmpdir(),'q1-pin-audit-'));t.after(()=>fs.rmSync(outer,{recursive:true,force:true}))
  const root=path.join(outer,'podcast');const file=path.join(outer,'case.json')
  fs.writeFileSync(file,JSON.stringify({stocks:[{code:'9991'}],live_policy:true}))
  const result=spawnSync('python3',[path.join(import.meta.dirname,'testlib/q1-trial-fixture.py'),'--root',root,'--case',file],{encoding:'utf8'})
  assert.equal(result.status,0,result.stderr);return root
}
test('pin audit independently replays raw and binds pointer; missing or changed pin cannot be READY',t=>{
  const root=fixture(t)
  assert.equal(inspectQ1TrialPin({podcastDir:root}).status,'READY')
  const pointer=path.join(root,'ep62/q1-revenue/snapshot-ref.json');const saved=fs.readFileSync(pointer)
  fs.writeFileSync(pointer,JSON.stringify({path:'ep62/q1-revenue/wrong.json',sha256:'0'.repeat(64)}))
  assert.match(inspectQ1TrialPin({podcastDir:root}).error,/pointer/)
  fs.writeFileSync(pointer,saved)
  const ref=JSON.parse(saved);fs.appendFileSync(path.join(root,ref.path),' ')
  assert.match(inspectQ1TrialPin({podcastDir:root}).error,/SHA drift/)
  fs.unlinkSync(pointer)
  assert.equal(inspectQ1TrialPin({podcastDir:root}).status,'RELEASE_BLOCKED')
})
test('manual watcher warns at 22:30 before cutoff when Thursday pin missing; no model or secondary credential path',async t=>{
  const root=fixture(t);fs.unlinkSync(path.join(root,'ep62/q1-revenue/snapshot-ref.json'))
  let clock=new Date('2026-10-08T22:29:00+08:00');let notified
  const result=await checkQ1TrialPin({podcastDir:root,watch:true,notify:true,now:()=>clock,
    wait:async ms=>{clock=new Date(clock.getTime()+ms)},notifier:async args=>{notified=args;return {action:'notified'}}})
  assert.equal(clock.toISOString(),new Date('2026-10-08T22:30:00+08:00').toISOString())
  assert.equal(result.status,'RELEASE_BLOCKED');assert.deepEqual(notified.secondaries,[])
  assert.equal(classifyLaneResult('cards',notified.result).kind,'blocked')
  assert.match(classifyLaneResult('cards',notified.result).missing.join(' '),/營收 pin/)
  await assert.rejects(checkQ1TrialPin({podcastDir:root,watch:true,now:()=>new Date('2026-10-09T18:00:00+08:00')}),/selection day/)
  assert.equal(inspectQ1TrialPin({podcastDir:root}).status,'RELEASE_BLOCKED') // Friday without pin remains blocked
})
test('pin audit blocks A2, altered selection hash and frozen policy drift before READY',t=>{
  const root=fixture(t);const file=path.join(root,'ep62/biaotai-scan.json');const scan=JSON.parse(fs.readFileSync(file))
  for (const altered of [
    {...scan,metadata:{...scan.metadata,selection_policy_version:'a2-provisional-r1-2026-08-15'}},
    {...scan,selection_preflight:{...scan.selection_preflight,source_hashes:{...scan.selection_preflight.source_hashes,selection_policy:'0'.repeat(64)}}},
    {...scan,selection_policy:{...scan.selection_policy,capacity:999}},
  ]) {
    fs.writeFileSync(file,JSON.stringify(altered))
    assert.equal(inspectQ1TrialPin({podcastDir:root}).status,'RELEASE_BLOCKED')
    assert.match(inspectQ1TrialPin({podcastDir:root}).error,/selection policy/)
  }
  fs.writeFileSync(file,JSON.stringify(scan))
  const policy=path.join(root,'data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json')
  fs.appendFileSync(policy,' ')
  assert.match(inspectQ1TrialPin({podcastDir:root}).error,/frozen bytes/)
})
test('EP62 handoff command matches actual frozen live policy and keeps cache/log outside episode',()=>{
  const root=path.resolve(import.meta.dirname,'..')
  const handoff=fs.readFileSync(path.join(root,'docs/q1-rule-trial-ep62-handoff.md'),'utf8')
  const freeze=JSON.parse(fs.readFileSync(path.join(root,'data/strategy-evaluation/q1-live-strategy-freeze.json')))
  const scanner=handoff.split('python3 podcast/tools/scan_biaotai.py')[1].split('node podcast/tools/check-q1-trial-pin.mjs ep62')[0]
  assert.ok(scanner.includes('--selection-policy podcast/'+freeze.live_policy.path))
  assert.ok(!scanner.includes('--cache-dir'))
  assert.ok(scanner.includes('--no-policy-ledger-write'));assert.ok(scanner.includes('--no-history-write'))
  assert.match(handoff,/18:30 之後越早跑越好，23:00 前必須完成/)
  assert.match(handoff,/nohup caffeinate -i node .*--watch --notify > \/Users\/chenkuichen\/app\/test\/\.tmp\/.* & disown/)
  const pattern=handoff.match(/pgrep -fl '([^']+)'/)[1]
  assert.ok(pattern.startsWith('^node '),'pgrep pattern must be anchored to the node process')
  // Run it the way an agent runs commands (bash -c): with no watcher alive it must not match its own shell.
  // Probe a never-used episode id so a real watcher running on this machine cannot make the test flaky.
  const probe=spawnSync('bash',['-c',`pgrep -fl '${pattern.replace('ep62','ep99999')}'`],{encoding:'utf8'})
  assert.equal(probe.status,1,probe.stdout)
  assert.doesNotMatch(handoff,/LaunchAgent 範本（本輪不安裝）/)
})

test('actual watch CLI survives SIGHUP after launcher exits, without notifications',async t=>{
  const root=fixture(t);fs.cpSync(import.meta.dirname,path.join(root,'tools'),{recursive:true})
  const ready=path.join(root,'watch-ready');const clock=path.join(root,'watch-clock.mjs')
  fs.writeFileSync(clock,`import fs from 'node:fs';const RealDate=Date;globalThis.Date=class extends RealDate {constructor(...args){super(...(args.length?args:['2026-10-08T22:29:00+08:00']))}};process.on('newListener',event=>{if(event==='SIGHUP')fs.writeFileSync(${JSON.stringify(ready)},'ready')});`)
  const child=spawn('node',['--import',clock,path.join(root,'tools/check-q1-trial-pin.mjs'),'ep62','--watch'],{stdio:'ignore',detached:true})
  t.after(()=>{if(child.exitCode===null && child.signalCode===null)child.kill('SIGTERM')})
  for(let i=0;i<100 && !fs.existsSync(ready);i++)await new Promise(resolve=>setTimeout(resolve,25))
  assert.ok(fs.existsSync(ready),'watcher must register its SIGHUP handler')
  child.kill('SIGHUP');await new Promise(resolve=>setTimeout(resolve,150))
  assert.equal(child.exitCode,null);assert.equal(child.signalCode,null)
  assert.doesNotThrow(()=>process.kill(child.pid,0))
})
