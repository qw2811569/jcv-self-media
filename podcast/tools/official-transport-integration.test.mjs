// 真實 fetchOfficial → fetchViaOfficialRelay → raw/cache 消費路徑。
// 外部 HTTP/SSH 故障注入；不是實際行情、網路可用性或自然排程驗收。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'

function replay(t, mode) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'official-consumer-replay-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools/lib'), { recursive: true })
  for (const name of ['market-fetch.mjs', 'official-vm-transport.mjs']) fs.copyFileSync(path.join(import.meta.dirname, 'lib', name), path.join(root, 'tools/lib', name))
  const script = `
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {promisify} from 'node:util';
let direct=0, relay=0;
const url='https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O';
const data=[{fixture:'transport-only',CompanyCode:'8086'}];
const server=http.createServer((req,res)=>{ res.writeHead(200,{'Content-Type':'application/json'}); res.write('[{"partial":'); });
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const actualFetch=globalThis.fetch;
globalThis.fetch=async()=>{ direct++; if (${JSON.stringify(mode)}==='unavailable' && direct>1) return new Response(JSON.stringify(data)); return actualFetch('http://127.0.0.1:'+server.address().port,{signal:AbortSignal.timeout(100)}); };
cp.execFile=(file,args,options,callback)=>{
  relay++; assert.equal(file,'/usr/bin/ssh'); assert.ok(args.includes('BatchMode=yes')); assert.ok(args.includes('jcv-dev'));
  assert.ok(!args.some(a=>a.includes('StrictHostKeyChecking=no')));
  if (${JSON.stringify(mode)}==='unavailable') return callback(new Error('Permission denied (publickey)'), '', '');
  callback(null, JSON.stringify({url,body:JSON.stringify(data),fetched_at:'2026-09-11T07:30:00Z'}),'');
};
cp.execFile[promisify.custom]=(file,args,options)=>new Promise((resolve,reject)=>cp.execFile(file,args,options,(err,stdout,stderr)=>err?reject(err):resolve({stdout,stderr})));
syncBuiltinESMExports();
const {fetchOfficial,sha256}=await import('./tools/lib/market-fetch.mjs');
try {
 const result=await fetchOfficial(url,'integration_master',{forceRefresh:true});
 assert.deepEqual(result.json,data); assert.equal(relay,1);
 assert.equal(result.transport.transport,${JSON.stringify(mode === 'unavailable' ? 'direct' : 'ssh:jcv-dev')});
 const bytes=fs.readFileSync('data/raw/'+result.raw_sha256+'.json');
 assert.equal(sha256(bytes),result.raw_sha256); assert.deepEqual(JSON.parse(bytes),data);
 assert.deepEqual(JSON.parse(fs.readFileSync('.cache/official/integration_master.json')),data);
 if (${JSON.stringify(mode)}==='success') {
   assert.equal(direct,1);
   await fetchOfficial(url,'integration_next',{forceRefresh:true});
   assert.equal(direct,1); assert.equal(relay,2);
 } else { assert.equal(direct,2); }
 console.log('CONSUMER_REPLAY_PASS '+${JSON.stringify(mode)});
} finally {server.closeAllConnections(); await new Promise(r=>server.close(r));}
`
  fs.writeFileSync(path.join(root, 'replay.mjs'), script)
  return spawnSync(process.execPath, [path.join(root, 'replay.mjs')], { cwd: root, encoding: 'utf8', timeout: 20000, env: { ...process.env, PODCAST_OFFICIAL_TRANSPORT: 'direct' } })
}
test('真串接：HTTP200半截 body timeout → SSH同官方URL成功 → cache/raw SHA完整；下一支直接重用成功transport', t => {
  const child = replay(t, 'success')
  assert.equal(child.status, 0, child.stdout + child.stderr)
  assert.match(child.stdout, /CONSUMER_REPLAY_PASS success/)
})
test('反證：SSH auth不可用不繞hostkey，回到direct有界重試；所有檔案在隔離root', t => {
  const child = replay(t, 'unavailable')
  assert.equal(child.status, 0, child.stdout + child.stderr)
  assert.match(child.stdout, /CONSUMER_REPLAY_PASS unavailable/)
})
