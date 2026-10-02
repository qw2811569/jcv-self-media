import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {verifyNativeReceiptEvidence, readNativeReceiptEvidence} from './lib/native-receipt-evidence.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const clone = x => structuredClone(x);
const source = Buffer.from('<!doctype html><title>fixture only</title><p>研究教材</p>');
const raw = Buffer.concat([Buffer.from('HEAD'), source, Buffer.from('TAIL')]);
const id = '145917dc-6c65-412d-a76b-b6b77d9a988a';
const versionId = 'fixture-current';
const manifest = {private_artifact: {long_url: `https://claude.ai/code/artifact/${id}`, version: 'Version 68', version_id: versionId,
  published_version: 'Version 68', published_version_id: versionId, current_source_sha256: sha(source), published_source_sha256: sha(source), source_bytes: source.length}};
const row = {version_id: versionId, version_label: 'Version 68', source: {sha256: sha(source), bytes: source.length},
  byte_equality: {core_equals_source: true, core_sha256: sha(source), source_bytes: source.length, published_bytes: raw.length, delta: 8, wrapper: 'prefix 4 + suffix 4 = 8'},
  readback: [
    {lane: 'A', mode: 'long path', file_kept: true, sha256: sha(raw), bytes: raw.length},
    {lane: 'B', mode: 'short path', file_kept: false, sha256: sha(raw), bytes: raw.length},
    {lane: 'C/D', mode: 'no-path', executed: false},
  ]};
const receipt = {model: 'claude-opus-5', artifact: {id}, appended_syncs: [row]};
// R75 的現行收據是 top-level artifact + byte_verification schema；保留上面的
// append/byte_equality fixture 做相容性覆蓋，另外用這份 modern fixture 驗真正消費格式。
const modernReceipt = {model: 'claude-opus-5', artifact: {id, version_id: versionId, version_label: 'Version 68'},
  source: row.source,
  readback: row.readback.map(x => ({...x, ...(x.executed === false ? {} : {served_version: versionId})})),
  byte_verification: {method: 'fixture raw core', wrapper_prefix_bytes: 4, wrapper_suffix_bytes: 4,
    delta_bytes: 8, core_bytes: source.length, core_sha256: sha(source), core_equals_source: true,
    verdict: 'PASS'}};
const fresh = () => ({manifest: clone(manifest), source: Buffer.from(source), receipt: clone(receipt), rawByLane: {A: Buffer.from(raw)}});
const freshModern = () => ({manifest: clone(manifest), source: Buffer.from(source), receipt: clone(modernReceipt), rawByLane: {A: Buffer.from(raw)}});
const checks = [];
function pass(name, fn) { fn(); checks.push({name, pass: true}); }
function rejects(name, mutate, regex) { pass(name, () => {const fixture = fresh(); mutate(fixture); assert.throws(() => verifyNativeReceiptEvidence(fixture), regex);}); }
pass('Two recorded path reads, one retained raw; never claims B reverified or C/D executed', () => {
  const out = verifyNativeReceiptEvidence(fresh());
  assert.equal(out.content_equal, true); assert.equal(out.executed_body_reads, 2); assert.equal(out.retained_raw_reverified, 1);
  assert.equal(out.all_recorded_body_reads_reverified, false);
  assert.deepEqual(out.lanes.map(x => [x.lane,x.executed,x.retained,x.reverified]), [['A',true,true,true],['B',true,false,false],['C/D',false,false,false]]);
  assert.equal(out.viewer_interactions_verified, false);
});
rejects('Tampered raw', x => {x.rawByLane.A[8] ^= 1;}, /raw SHA\/bytes mismatch/);
rejects('Truncated raw', x => {x.rawByLane.A = x.rawByLane.A.subarray(0,-1);}, /raw SHA\/bytes mismatch/);
rejects('Wrong version ID', x => {x.manifest.private_artifact.version_id = 'wrong';}, /exactly one receipt row/);
rejects('Wrong Artifact ID', x => {x.receipt.artifact.id = 'wrong';}, /artifact ID mismatch/);
rejects('Wrong manifest source hash', x => {x.manifest.private_artifact.current_source_sha256 = '0'.repeat(64);}, /current_source_sha256 mismatch/);
rejects('Wrong actual source', x => {x.source = Buffer.from('other source');}, /receipt source SHA mismatch/);
rejects('Old R57 receipt cannot verify current version', x => {x.receipt.appended_syncs[0].version_id = 'r57-old';}, /exactly one receipt row/);
rejects('Duplicate matching version rows', x => {x.receipt.appended_syncs.push(clone(x.receipt.appended_syncs[0]));}, /exactly one receipt row/);
rejects('Raw contains two complete sources even with updated raw hash and length pins', x => {
  const d = x.receipt.appended_syncs[0];
  x.rawByLane.A = Buffer.concat([Buffer.from('HEAD'), x.source, x.source, Buffer.from('TAIL')]);
  d.readback.forEach(l => {if(l.executed!==false){l.bytes=x.rawByLane.A.length;l.sha256=sha(x.rawByLane.A);}});
  d.byte_equality.published_bytes = x.rawByLane.A.length;
  d.byte_equality.delta = 8+x.source.length;
  d.byte_equality.wrapper = `prefix 4 + suffix ${4+x.source.length} = ${8+x.source.length}`;
}, /exactly once/);
rejects('Wrapper offsets changed while sum stays constant', x => {x.receipt.appended_syncs[0].byte_equality.wrapper='prefix 3 + suffix 5 = 8';}, /wrapper offsets mismatch/);
rejects('Missing retained raw cannot be replaced by booleans', x => {x.rawByLane={};}, /claimed retained raw is missing/);
rejects('No retained raw is not enough even if all receipt hashes agree', x => {x.rawByLane={};x.receipt.appended_syncs[0].readback[0].file_kept=false;}, /no retained raw independently/);
rejects('Raw assigned to an explicitly unexecuted lane fails', x => {x.rawByLane['C/D']=Buffer.from(raw);}, /raw supplied for unexecuted lane/);
pass('Modern top-level byte_verification schema verifies retained raw independently', () => {
  const out = verifyNativeReceiptEvidence(freshModern());
  assert.equal(out.content_equal, true);
  assert.equal(out.retained_raw_reverified, 1);
  assert.equal(out.lanes[0].reverified, true);
});
pass('Measured wrapper schema verifies raw and rejects false equality or wrong offsets', () => {
  const fixture = freshModern();
  const eq = fixture.receipt.byte_verification;
  eq.core_equals_source_bytewise = eq.core_equals_source; delete eq.core_equals_source;
  eq.measured_prefix_bytes = eq.wrapper_prefix_bytes; delete eq.wrapper_prefix_bytes;
  eq.measured_suffix_bytes = eq.wrapper_suffix_bytes; delete eq.wrapper_suffix_bytes;
  assert.equal(verifyNativeReceiptEvidence(fixture).content_equal, true);
  eq.core_equals_source_bytewise = false;
  assert.throws(() => verifyNativeReceiptEvidence(fixture), /core equality/);
  eq.core_equals_source_bytewise = true; eq.measured_prefix_bytes++;
  assert.throws(() => verifyNativeReceiptEvidence(fixture), /wrapper/);
});
pass('Modern receipt missing core field is rejected', () => {
  const fixture = freshModern(); delete fixture.receipt.byte_verification.core_sha256;
  assert.throws(() => verifyNativeReceiptEvidence(fixture), /core equality receipt mismatch/);
});
pass('Modern receipt with wrong served_version is rejected', () => {
  const fixture = freshModern(); fixture.receipt.readback[0].served_version = 'wrong-version';
  assert.throws(() => verifyNativeReceiptEvidence(fixture), /served version mismatch/);
});

// Exercise the real filesystem consumer, not just the pure normalizer.
for (const format of ['append', 'top-level', 'modern']) pass(`Filesystem loader ${format}: exact current receipt beats stale archive`, () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'native-receipt-fixture-'));
  try {
    const f=fresh();
    const native=path.join(dir,'current');fs.mkdirSync(native);
    const data=format==='append'?f.receipt:(format==='modern'?f.receipt:{model:f.receipt.model,
      artifact:{id,version_id:versionId,version_label:'Version 68'},
      source:row.source,readback:row.readback,byte_equality:row.byte_equality});
    fs.writeFileSync(path.join(native,'native-receipt.json'),JSON.stringify(data));
    fs.writeFileSync(path.join(native,'readback.html'),f.rawByLane.A);
    fs.writeFileSync(path.join(dir,'奎叔完整備課-2026-09-15.html'),f.source);
    f.manifest.private_artifact.native_receipt='current/native-receipt.json';
    f.manifest.private_artifact.native_receipt_archive='stale';
    const result=readNativeReceiptEvidence({courseRoot:dir,manifest:f.manifest});
    assert.equal(result.content_equal,true);assert.equal(result.retained_raw_reverified,1);
    assert.equal(result.lanes[1].reverified,false);
    fs.writeFileSync(path.join(native,'readback.html'),Buffer.from('tampered actual file'));
    assert.throws(()=>readNativeReceiptEvidence({courseRoot:dir,manifest:f.manifest}),/raw SHA\/bytes mismatch/);
    // Existing old archive cannot mask the missing explicit current receipt.
    fs.mkdirSync(path.join(dir,'stale'));
    fs.writeFileSync(path.join(dir,'stale/native-receipt.json'),JSON.stringify(data));
    fs.unlinkSync(path.join(native,'native-receipt.json'));
    assert.throws(()=>readNativeReceiptEvidence({courseRoot:dir,manifest:f.manifest}),/ENOENT/);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

pass('Copied R78 receipt binds to current consumer; changing copied current HTML fails', () => {
  const liveManifest = JSON.parse(fs.readFileSync(path.join(C, 'current-materials-manifest.json'),'utf8'));
  const liveReceiptPath = path.resolve(C, liveManifest.private_artifact.native_receipt);
  const liveReceipt = JSON.parse(fs.readFileSync(liveReceiptPath, 'utf8'));
  const liveRawRows = liveReceipt.readback.filter(x => x.executed !== false && (x.file_kept === true || (x.file_kept === undefined && typeof x.saved_as === 'string')));
  assert.ok(liveRawRows.length, 'current receipt has no retained raw lane');
  const liveRawFiles = liveRawRows.map(row => {
    const name = row.file || row.path || row.saved_as;
    const candidates = [path.resolve(path.dirname(liveReceiptPath), name), path.resolve(path.dirname(liveReceiptPath), '..', name)];
    const source = candidates.find(candidate => fs.existsSync(candidate));
    assert.ok(source, `current retained raw missing for ${row.lane}: ${candidates.join(' / ')}`);
    return {name, source};
  });
  const liveFrozen = fs.readFileSync(path.resolve(C, liveReceipt.source.path));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'native-current-consumer-r78-'));
  try {
    const native=path.join(dir,'native'); fs.mkdirSync(native);
    fs.copyFileSync(liveReceiptPath,path.join(native,'native-receipt.json'));
    // 現代收據可能同時保留多個已執行 lane。fixture 必須逐一保留相對結構；
    // 只複製第一個會讓第二個真實 lane 被誤判為遺失。
    for (const {name, source} of liveRawFiles) {
      const copiedRawPath = path.join(dir, name);
      fs.mkdirSync(path.dirname(copiedRawPath), {recursive:true});
      fs.copyFileSync(source, copiedRawPath);
    }
    fs.writeFileSync(path.join(dir,'奎叔完整備課-2026-09-15.html'),liveFrozen);
    const copiedManifest=clone(liveManifest);
    copiedManifest.private_artifact.native_receipt='native/native-receipt.json';
    assert.equal(readNativeReceiptEvidence({courseRoot:dir,manifest:copiedManifest}).content_equal,true);
    fs.appendFileSync(path.join(dir,'奎叔完整備課-2026-09-15.html'),'\nCURRENT_CONSUMER_MUTATION');
    assert.throws(()=>readNativeReceiptEvidence({courseRoot:dir,manifest:copiedManifest}),/receipt source SHA mismatch/);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

let currentEvidence = {status:'NOT_RUN', reason:'--fixtures-only'};
let publishedHistoricalEvidence = {status:'NOT_RUN', reason:'--fixtures-only'};
if (!process.argv.includes('--fixtures-only')) {
  const currentManifest = JSON.parse(fs.readFileSync(path.join(C, 'current-materials-manifest.json'),'utf8'));
  try {
    currentEvidence = {status:'PASS', ...readNativeReceiptEvidence({courseRoot:C, manifest:currentManifest})};
  } catch (error) {
    currentEvidence = {status:'FAIL', error:error.message};
    process.exitCode = 1;
  }
  try {
    const receiptPath = path.resolve(C, currentManifest.private_artifact.native_receipt);
    const currentReceipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    const frozenPath = path.resolve(C, currentReceipt.source.path);
    const relativeFrozenPath = path.relative(C, frozenPath);
    assert.ok(!relativeFrozenPath.startsWith('..') && !path.isAbsolute(relativeFrozenPath), 'receipt frozen source escapes course root');
    publishedHistoricalEvidence = {status:'PASS', ...readNativeReceiptEvidence({
      courseRoot:C,
      manifest:currentManifest,
      source:fs.readFileSync(frozenPath),
    })};
  } catch (error) {
    publishedHistoricalEvidence = {status:'FAIL', error:error.message};
  }
}
console.log(JSON.stringify({fixture_status:'PASS', checks:checks.length, mutation_checks:14, filesystem_format_checks:4, checks_detail:checks, current_evidence:currentEvidence, published_historical_evidence:publishedHistoricalEvidence},null,2));
