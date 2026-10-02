import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {deriveFigureOrders} from './lib/figure-integrity.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const checklist=read('完整備課網站驗收/2026-09-18-最終清單複核.md');
const audit=read('完整備課原生網站-驗收紀錄.md');
const entry=read('9月20日-奎叔備課新版入口.md');
const index=read('9月20日資料使用索引.md');
const materialsManifest=JSON.parse(read('current-materials-manifest.json'));
const transfer=fs.readFileSync(path.resolve(root,'../../podcast/course-transfer-current.md'),'utf8');
const roadmap=fs.readFileSync(path.resolve(root,'../../podcast/industry-map-roadmap.md'),'utf8');
const wednesday=fs.readFileSync(path.resolve(root,'../../podcast/wednesday-artifact.md'),'utf8');
const tmp=path.resolve(root,'../../../../.tmp');
// `.tmp/` is a working cache and may be cleaned. Prefer the retained receipt
// pinned by the manifest so this gate cannot silently validate an old round.
const retainedLiveHttpPath=path.resolve(root, materialsManifest.vm_routes_latest_reread_receipt);
const liveHttpPath=fs.existsSync(retainedLiveHttpPath)
  ? retainedLiveHttpPath
  : path.join(tmp, materialsManifest.vm_routes_latest_reread_receipt_round, `live-http-${materialsManifest.vm_release.toLowerCase()}-reread.json`);
const liveHttp=JSON.parse(fs.readFileSync(liveHttpPath,'utf8'));
const numericRound=(prefix,n)=>Number((new RegExp(`^${prefix}\\d{8}-r(\\d+)$`).exec(n)||[])[1]||-1);
const rounds=fs.readdirSync(tmp).filter(n=>/^course-hub-\d{8}-r\d+$/.test(n)).sort((a,b)=>numericRound('course-hub-',b)-numericRound('course-hub-',a));
const round=path.basename(path.dirname(liveHttpPath));
const currentRelease=liveHttp.release_id;
const rollbackRelease=liveHttp.rollback_id;
if(liveHttp.release!==materialsManifest.vm_release || !currentRelease || !rollbackRelease)throw new Error(`cannot parse current VM release from ${materialsManifest.vm_release} HTTPS readback`);
const artifactRound=materialsManifest.private_artifact?.receipt_round;
if(!artifactRound || !/^R\d+(?:[A-Za-z][\w-]*)?$/.test(artifactRound) || !materialsManifest.private_artifact.native_receipt_archive)
  throw new Error('manifest does not pin the current native Artifact receipt and explicit archive');
// `receipt_round` 是給既有 gate 與交接索引使用的正規化輪次；原生 Claude
// 收據可保留 `-native` 後綴，實際歸檔位置以 manifest 明確釘住的 archive 為準。
// 不要把兩者字串硬接在一起，否則 native publish 成功後只會因命名差異被誤判遺失。
const artifactArchiveDir=path.resolve(root, materialsManifest.private_artifact.native_receipt_archive || path.join('完整備課網站驗收/receipts',artifactRound));
const retainedArtifactReceiptPath=path.join(artifactArchiveDir, 'native-receipt.json');
const receiptPath=fs.existsSync(retainedArtifactReceiptPath)
  ? retainedArtifactReceiptPath
  : path.join(tmp,artifactRound,'native-receipt.json');
const artifactReceipt=JSON.parse(fs.readFileSync(receiptPath,'utf8'));
if(String(artifactReceipt.outcome||'').startsWith('BLOCKED') || artifactReceipt.published===false || artifactReceipt.publish?.attempted===false) throw new Error('Claude Artifact sync OPEN: current session has no Artifact publish/read tool; do not reuse an older receipt');
const artifactVersion=materialsManifest.private_artifact.version_id;
const artifactLabel=materialsManifest.private_artifact.version;
const sourcePath=path.join(root,'奎叔完整備課-2026-09-15.html');
const sourceHash=sha(sourcePath);
const sourceBytes=fs.statSync(sourcePath).size;
if(!artifactLabel||!artifactVersion)throw new Error('native Artifact receipt has no version label/version id');
const artifactSource=artifactReceipt.source || artifactReceipt.source_of_truth || artifactReceipt.step_2_source_verified_before_publish || {};
if (artifactReceipt.body_equality_method?.all_four_lanes_body_byte_equal !== undefined && artifactReceipt.body_equality_method.all_four_lanes_body_byte_equal !== true) throw new Error('Artifact four-way readback is not source-equal');
if (artifactReceipt.step_5_comparison?.body_byte_for_byte_vs_source && ['A','B','C','D'].some(k => artifactReceipt.step_5_comparison.body_byte_for_byte_vs_source[k] !== 'IDENTICAL')) throw new Error('Artifact four-way readback is not source-equal');
// 收據記的是「發布當下的 bytes」，本機檔是「現在的 bytes」。兩者相等是常態，
// 但本機往前走一輪之後就不再相等——這時候把收據拿去跟本機檔比，等於要求
// 一份歷史證據去符合一個它產生時還不存在的狀態。
// 正確的比對對象由 manifest 的 publish_drift 決定：
//   · 沒有 drift → 收據必須等於本機檔（跟以前一樣嚴）；
//   · 有 drift → 收據必須等於 manifest 記的 published_source_sha256，而且 drift 區塊
//     裡的 local_sha256 必須等於本機檔。兩個錨點都要中，改哪一邊都會紅。
const drift=materialsManifest.publish_drift||null;
const artifactDrift=drift&&drift.private_artifact?drift.private_artifact:null;
const expectedReceiptHash=artifactDrift?materialsManifest.private_artifact.published_source_sha256:sourceHash;
const expectedReceiptBytes=artifactDrift?materialsManifest.private_artifact.published_source_bytes:sourceBytes;
if(artifactDrift){
 if(artifactDrift.local_sha256!==sourceHash)throw new Error(`publish_drift.private_artifact.local_sha256 is stale: ${artifactDrift.local_sha256} vs current ${sourceHash}`);
 if(artifactDrift.published_sha256!==materialsManifest.private_artifact.published_source_sha256)throw new Error('publish_drift.private_artifact.published_sha256 disagrees with private_artifact.published_source_sha256');
 if(materialsManifest.private_artifact.sync_status!=='SOURCE_AHEAD_OF_PUBLISHED')throw new Error('private source moved ahead of the published Artifact but sync_status still claims it is published');
}
if(artifactSource.sha256_after_publish && artifactSource.sha256_after_publish!==expectedReceiptHash)throw new Error(`Artifact source receipt does not match the published bytes: ${artifactSource.sha256_after_publish}/${artifactSource.bytes} vs ${expectedReceiptHash}/${expectedReceiptBytes}`);
if(artifactSource.sha256 && artifactSource.sha256!==expectedReceiptHash)throw new Error(`Artifact source receipt does not match the published bytes: ${artifactSource.sha256}/${artifactSource.bytes} vs ${expectedReceiptHash}/${expectedReceiptBytes}`);
if(artifactSource.bytes && artifactSource.bytes!==expectedReceiptBytes)throw new Error(`Artifact source bytes do not match the published bytes: ${artifactSource.bytes} vs ${expectedReceiptBytes}`);
const nativeBytes=artifactReceipt.byte_verification;
const nativeCoreEquals=nativeBytes?.core_equals_source ?? nativeBytes?.core_equals_source_bytewise;
const nativeCoreBytes=nativeBytes?.core_bytes;
const nativeCoreHash=nativeBytes?.core_sha256;
if(!nativeBytes || (nativeBytes.verdict ?? nativeBytes.result)!=='PASS' || nativeCoreEquals!==true || nativeCoreHash!==expectedReceiptHash || nativeCoreBytes!==expectedReceiptBytes)
  throw new Error('native Artifact raw-wrapper byte_verification is missing or does not match the published source');
const nativeReadbackRow=(artifactReceipt.readback||[]).find(row=>row.executed!==false && (row.file_kept===true || (row.file_kept===undefined && typeof row.saved_as==='string')));
const nativeReadbackName=nativeReadbackRow?.file ?? nativeReadbackRow?.path ?? nativeReadbackRow?.saved_as ?? 'readback.html';
const nativeReadbackCandidates=[path.join(artifactArchiveDir,nativeReadbackName),path.join(artifactArchiveDir,'..',nativeReadbackName)];
const nativeReadbackPath=nativeReadbackCandidates.find(candidate=>fs.existsSync(candidate));
const measuredPrefix=nativeBytes.measured_prefix_bytes ?? nativeBytes.wrapper_prefix_bytes;
const measuredSuffix=nativeBytes.measured_suffix_bytes ?? nativeBytes.wrapper_suffix_bytes;
if(!nativeReadbackPath || !Number.isInteger(measuredPrefix) || !Number.isInteger(measuredSuffix))
  throw new Error('native Artifact independent raw readback or measured wrapper offsets are missing');
const nativeRaw=fs.readFileSync(nativeReadbackPath);
const nativeCore=nativeRaw.subarray(measuredPrefix,nativeRaw.length-measuredSuffix);
if(nativeCore.length!==expectedReceiptBytes || crypto.createHash('sha256').update(nativeCore).digest('hex')!==expectedReceiptHash)
  throw new Error('native Artifact independent raw core does not match the published source');
const runAll=read('run-all-checks.mjs');
const expectedSteps=(runAll.match(/^ \['/gm)||[]).length;
if(!expectedSteps)throw new Error('cannot derive run-all step count');
const localRouteFiles={
 'course-hub.html':'分享教材/course-hub.html',
 'course-hub':'分享教材/course-hub.html',
 'classroom.html':'分享教材/classroom.html',
 'classroom':'分享教材/classroom.html',
 'after-class.html':'分享教材/after-class.html',
 'after-class':'分享教材/after-class.html',
 'arrival.html':'分享教材/arrival.html',
 'arrival':'分享教材/arrival.html',
 'market-observer.html':'分享教材/market-observer.html',
 'market-observer':'分享教材/market-observer.html',
 'valuation-ai-ccl.html':'分享教材/valuation-ai-ccl.html',
 'pen-market-game.html':'一支筆市場遊戲-投影版.html',
 'pen-market-game':'一支筆市場遊戲-投影版.html',
};
const driftedRouteAssets=new Map((drift?.public_routes||[]).map(r=>[r.asset,r]));
const coreRouteNames=['course-hub.html','classroom.html','after-class.html','arrival.html','market-observer.html','pen-market-game.html','valuation-ai-ccl.html'];
for(const route of liveHttp.routes||[]) {
 const local=localRouteFiles[route.name];
 if(!local)throw new Error(`HTTPS receipt route not mapped to a local asset: ${route.name}`);
 const localPath=path.join(root,local);
 const actualHash=sha(localPath);
 const actualBytes=fs.statSync(localPath).size;
 const d=driftedRouteAssets.get(local);
 if(d){
  // 這條路由已經宣告漂移：收據必須等於它記的 published_sha256，
  // 而 drift 自己記的 local_sha256 必須等於現在的本機檔。
  if(route.sha256!==d.published_sha256)throw new Error(`HTTPS receipt for ${route.name} does not match the declared published hash`);
  if(d.local_sha256!==actualHash || d.local_bytes!==actualBytes)throw new Error(`publish_drift entry for ${route.name} is stale: ${d.local_sha256} vs current ${actualHash}`);
 } else if(route.local_sha256!==actualHash || route.sha256!==actualHash || route.local_bytes!==actualBytes || route.bytes!==actualBytes) {
  throw new Error(`HTTPS receipt does not match recomputed local asset: ${route.name}（若這是刻意重建，要在 manifest 的 publish_drift 裡宣告，不能只改收據）`);
 }
 const liveBase=path.join(path.dirname(liveHttpPath), `live-${route.name}`);
 const livePath=fs.existsSync(`${liveBase}.gz`) ? `${liveBase}.gz` : liveBase;
 if(!fs.existsSync(livePath)) throw new Error(`HTTPS raw readback file missing: ${livePath}`);
 const served=livePath.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(livePath)) : fs.readFileSync(livePath);
 const liveHash=crypto.createHash('sha256').update(served).digest('hex');
 const liveBytes=served.length;
 if(liveHash!==route.sha256 || liveBytes!==route.bytes) throw new Error(`HTTPS raw readback file does not match receipt: ${route.name}`);
}
const figureClaims=[...checklist.matchAll(/私人\s*(\d+)\s*張、課後\s*(\d+)\s*張、投影\s*(\d+)\s*張/g)];
const figureMaster=JSON.parse(read('課堂主稿.json'));
const figureOrders=deriveFigureOrders(figureMaster);
const expectedFigures=[figureOrders.prosePrivate.length,figureOrders.prosePublic.length,figureOrders.slide.length].join('/');
const required=[
 ['single field action package is present and manifest-pinned',materialsManifest.field_action_package==='完整備課網站驗收/2026-09-20-現場與外部驗收行動包.md'&&fs.existsSync(path.join(root,materialsManifest.field_action_package))],
 ['checklist has 20 rows',(checklist.match(/^\| /gm)||[]).length>=21],
 ['checklist current gate matches run-all step count',checklist.includes(`本輪檢查項數：**${expectedSteps}**`)],
 // Every declaration follows the master; image bytes/order are verified by check-figures-render.
 ['all checklist figure counts match master',figureClaims.length>0&&figureClaims.every(m=>m.slice(1).map(Number).join('/')===expectedFigures)],
 ['checklist records research threshold open',checklist.includes('40–50%')&&checklist.includes('未完成（研究門檻未達）')],
 ['checklist records physical checks and mobile emulation boundary',checklist.includes('現場、手機、跨帳號驗收')&&checklist.includes('**部分完成**')&&checklist.includes('390×844')&&checklist.includes('iPhone Safari')],
 ['VM current release parsed from current HTTPS readback',audit.includes(currentRelease)&&audit.includes(materialsManifest.vm_routes_latest_reread_receipt)],
 ['Artifact current version is latest receipt',artifactReceipt.artifact?.version_label===artifactLabel&&artifactReceipt.artifact?.version_id===artifactVersion&&audit.includes(artifactLabel)&&audit.includes(artifactVersion)],
 ['candidate board includes English row',audit.includes('英業達2356')],
 ['entry and index point to current Artifact',entry.includes(artifactLabel)&&index.includes(artifactLabel)&&entry.includes(artifactVersion)],
 // 卡數期望值從主稿推導，不再硬編。硬編那版每加一張卡就要人手改一次，
 // 而忘記改的那次會紅在文件上，看起來像文件錯，其實是「交接文件沒跟上教材」。
 // 有發布漂移時，交接文件另外必須把「線上是舊的」講出來——podcast 引用的是線上頁。
 ['Podcast handoff points to the current Artifact and states the current card count',
  transfer.includes(artifactLabel)&&transfer.includes(`${JSON.parse(read('課堂主稿.json')).extensions.length}張課後卡`)],
 ['Podcast handoff warns about publish drift when the local build is ahead',
  !materialsManifest.publish_drift || (transfer.includes('發布漂移')&&transfer.includes('尚未發布'))],
 ['Podcast handoff names valuation triad',transfer.includes('三把尺')&&transfer.includes('PB')&&transfer.includes('PS')],
 ['conditional basket records downside contract',transfer.includes('條件價') && fs.readFileSync(path.resolve(root,'../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json'),'utf8').includes('downside_contract')],
 ['industry map and Wednesday handoff point to current Artifact',roadmap.includes(artifactLabel)&&wednesday.includes(artifactLabel)],
 ['latest HTTPS readback receipt has all current course routes with recomputed local SHA',liveHttp.release===materialsManifest.vm_release&&liveHttp.all_http_200===true&&liveHttp.all_body_equal_local===true&&Array.isArray(liveHttp.routes)&&liveHttp.routes.length===coreRouteNames.length&&coreRouteNames.every(name=>liveHttp.routes.some(r=>r.name===name&&r.status===200&&r.body_equal_local===true&&localRouteFiles[r.name]))],
 ['acceptance archive preserves current VM and Artifact receipts',fs.existsSync(path.join(root,'完整備課網站驗收/receipts/README.md'))&&fs.existsSync(path.join(root, materialsManifest.vm_routes_latest_reread_receipt_archive, path.basename(materialsManifest.vm_routes_latest_reread_receipt)))&&fs.existsSync(path.join(artifactArchiveDir,'native-receipt.json'))&&Boolean(nativeBytes)],
];
const failed=required.filter(([,ok])=>!ok).map(([name])=>name);
if(failed.length){console.error(JSON.stringify({result:'FAIL',failed,publish_drift:drift?.status||null,current_vm_release:currentRelease,rollback_release:rollbackRelease,vm_round:round,artifact:artifactLabel,artifact_round:artifactRound}));process.exit(1);}
console.log(JSON.stringify({result:'PASS',checks:required.length,rows:(checklist.match(/^\| /gm)||[]).length-1,publish_drift:drift?.status||null,current_vm_release:currentRelease,rollback_release:rollbackRelease,vm_round:round,artifact:artifactLabel,artifact_version:artifactVersion,artifact_round:artifactRound,source:{bytes:sourceBytes,sha256:sourceHash},open_boundaries:['research-40-50','human-rehearsal','projector','mobile','cross-account-viewer']},null,1));
