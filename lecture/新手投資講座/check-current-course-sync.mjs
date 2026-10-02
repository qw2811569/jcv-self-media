// Current-version closure check. Historical archive files are intentionally
// excluded; the failure this catches is a current entry saying an older round while
// the release and receipts already moved to R27.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {STEPS as RUN_ALL_STEPS} from './run-all-checks.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const entry = read('9月20日-奎叔備課新版入口.md');
const index = read('9月20日資料使用索引.md');
const checklist = read('完整備課網站驗收/完整問題清單逐項落地.md');
const audit = read('完整備課網站驗收/2026-09-18-最終清單複核.md');
const matrix = read('完整備課網站驗收/2026-09-18-U01-U70逐項對照.md');
const receipt = read('完整備課原生網站-驗收紀錄.md');
const mobile = read('完整備課網站驗收/2026-09-18-live-mobile-回讀.md');
const fieldRecord = read('完整備課網站驗收/2026-09-20-現場驗收記錄表.md');
const fieldAction = read('完整備課網站驗收/2026-09-20-現場與外部驗收行動包.md');
const printableAction = read('完整備課網站驗收/2026-09-20-現場與外部驗收行動包-列印版.html');
const closeout = read('完整備課網站驗收/2026-09-19-完整清單收口回報.md');
const hub = read('分享教材/course-hub.html');
const afterClass = read('分享教材/after-class.html');
const observer = read('分享教材/market-observer.html');
const transfer = read('../../podcast/course-transfer-current.md');
const researchModelManifest = JSON.parse(read('research-model-manifest.json'));
const materialsManifest = JSON.parse(read('current-materials-manifest.json'));
const pa = materialsManifest.private_artifact;
const vmReceipt = JSON.parse(read(materialsManifest.vm_routes_latest_reread_receipt));
const serviceReceipt = JSON.parse(read(materialsManifest.service_routes_latest_reread_receipt));
const outreachReceiptPath = path.resolve(root, '../../../../.tmp/outreach-facts-20260919.json');
const outreachReceipt = JSON.parse(fs.readFileSync(outreachReceiptPath, 'utf8'));
const vmRelease = materialsManifest.vm_release;
const deploymentRound = String(materialsManifest.deployment_revision).split('-')[0];
const vmVerifiedAt = Date.parse(materialsManifest.vm_routes_verified_at || '');
// 本機內容輪次與「線上實際承載的內容輪次」是兩件事。舊版把兩者都寫死成 R19，
// 所以本機一旦往前走，gate 只能在「改掉標籤說謊」與「整支紅」之間二選一。
// 現在兩個標籤都從 manifest 取，差異由 publish_drift 顯式承載。
const localRelease = materialsManifest.local_content_release;
const publishedRelease = materialsManifest.published_content_release;
const drift = materialsManifest.publish_drift || null;
// 步數期望值從 runner 推導，不在這裡再抄一個數字。
// R43：原本是數 run-all 原始碼裡 `^ ['` 的行數——換個縮排或改個寫法就漂，而且
// 那正是 R42 抓到的「拿原始碼文字當執行清單」形狀。改成讀 runner 匯出的 STEPS。
const runAllSteps = RUN_ALL_STEPS.length;
const artifactLabel = materialsManifest.private_artifact.version;
const artifactVersionId = materialsManifest.private_artifact.version_id;
const expected = {
  '分享教材/course-hub.html': materialsManifest.canonical_sha256.course_hub,
  '分享教材/arrival.html': materialsManifest.canonical_sha256.arrival,
  '分享教材/classroom.html': materialsManifest.canonical_sha256.classroom,
  '分享教材/after-class.html': materialsManifest.canonical_sha256.after_class,
  '分享教材/market-observer.html': materialsManifest.canonical_sha256.market_observer,
  '分享教材/valuation-ai-ccl.html': materialsManifest.canonical_sha256.valuation_ai_ccl,
  '一支筆市場遊戲-投影版.html': materialsManifest.canonical_sha256.game_projection,
  '奎叔完整備課-2026-09-15.html': materialsManifest.canonical_sha256.speaker_notes,
  '新手投資講座-招生簡章-2026-09-20.pdf': materialsManifest.canonical_sha256.ad_pdf,
};
const checks = [];
const check = (name, ok) => { checks.push({name, ok}); assert.ok(ok, name); };
check('VM receipt timestamp is real and not in the future', Number.isFinite(vmVerifiedAt) && vmVerifiedAt <= Date.now() + 120000);
const serviceLocalFiles = {course: '新手投資講座-課程內容.html', signup: '新手投資講座-報名資訊.html', host: '新手投資講座-講師介紹.html', dashboard: '新手投資講座-持倉看板.html', 'ad-pdf': '新手投資講座-招生簡章-2026-09-20.pdf'};
check('service routes and ad PDF have an anonymous R125 HTTPS readback', serviceReceipt.release_id === materialsManifest.public_release_id && serviceReceipt.all_http_200 === true && serviceReceipt.all_body_equal_local === true && Object.entries(serviceLocalFiles).every(([name, file]) => { const route = (serviceReceipt.routes || []).find((r) => r.name === name); if (!route) return false; const bytes = fs.readFileSync(path.join(root, file)); return route.status === 200 && route.final_url === route.url && route.www_authenticate === null && route.set_cookie === null && route.anonymous === true && route.request_auth_headers === false && route.request_cookie_headers === false && route.body_equal_local === true && route.bytes === bytes.length && route.sha256 === crypto.createHash('sha256').update(bytes).digest('hex') && materialsManifest.service_routes_sha256?.[name] === route.sha256; }));
const vmLocalFiles = {
  'course-hub.html': ['course_hub', '分享教材/course-hub.html'],
  'classroom.html': ['classroom', '分享教材/classroom.html'],
  'after-class.html': ['after_class', '分享教材/after-class.html'],
  'arrival.html': ['arrival', '分享教材/arrival.html'],
  'market-observer.html': ['market_observer', '分享教材/market-observer.html'],
  'pen-market-game.html': ['game_projection', '分享教材/pen-market-game.html'],
  'valuation-ai-ccl.html': ['valuation_ai_ccl', '分享教材/valuation-ai-ccl.html'],
};
check('seven course-material routes have anonymous R125 HTTPS readback and byte parity', vmReceipt.release_id === materialsManifest.public_release_id && vmReceipt.all_http_200 === true && vmReceipt.all_body_equal_local === true && Object.entries(vmLocalFiles).every(([name, [key, file]]) => { const route = (vmReceipt.routes || []).find((r) => r.name === name); if (!route) return false; const bytes = fs.readFileSync(path.join(root, file)); const digest = crypto.createHash('sha256').update(bytes).digest('hex'); return route.key === key && route.status === 200 && route.final_url === route.url && route.www_authenticate === null && route.set_cookie === null && route.anonymous === true && route.request_auth_headers === false && route.request_cookie_headers === false && route.body_equal_local === true && route.bytes === bytes.length && route.sha256 === digest && materialsManifest.vm_route_sha256?.[key] === digest; }));
check('entry distinguishes published content from VM deployment round', entry.includes(`本機公開教材為 **${localRelease}**`) && entry.includes(`VM 公開教材內容為 **${publishedRelease}**`) && entry.includes(`入口部署版本為 **${deploymentRound}**`));
check('entry links current checklist', entry.includes(`${localRelease}逐項對照`));
check('entry links U01-U70 matrix', entry.includes('2026-09-18-U01-U70逐項對照.md'));
check('entry and index link the current-only closeout', entry.includes('2026-09-19-完整清單收口回報.md') && index.includes('2026-09-19-完整清單收口回報.md'));
check('full requirement list links the current-only closeout', checklist.includes('2026-09-19-完整清單收口回報.md'));
check('index links current checklist and matrix', index.includes(`${localRelease}逐項對照`) && index.includes('2026-09-18-U01-U70逐項對照.md'));
check('current checklist heading identifies content and VM entry rounds', checklist.startsWith(`# 9月20日課程｜完整問題清單逐項落地（${localRelease}內容／${deploymentRound} VM入口）`));
check('matrix has exactly U01-U70', [...matrix.matchAll(/^\| U(\d{2})\|/gm)].map(m=>m[1]).join(',') === Array.from({length:70},(_,i)=>String(i+1).padStart(2,'0')).join(','));
check('matrix records the five open boundaries', ['研究門檻','真人彩排','場地投影','手機／跨帳號','研究覆蓋'].every(s=>matrix.includes(s)));
const partialCountFromMatrix = (matrix.match(/^\| U\d+\|[^\n]*\|部分完成\|/gm) || []).length;
const landedCountFromMatrix = 70 - partialCountFromMatrix;
const partialIdsFromMatrix = [...matrix.matchAll(/^\| (U\d+)\|[^\n]*\|部分完成\|/gm)].map(m => m[1]);
check('current closeout has the same 70-row status as the matrix', closeout.includes(`70 列全部有明確落點；${landedCountFromMatrix} 列已落地、${partialCountFromMatrix} 列部分完成`) && partialIdsFromMatrix.every(id => closeout.includes(id)) && closeout.includes('R47') && closeout.includes(artifactLabel) && closeout.includes(artifactVersionId) && !closeout.includes('66 列'));
check('matrix carries the current content, VM deployment and native Artifact labels', matrix.includes(`${deploymentRound}入口／內容 ${publishedRelease}`) && matrix.includes(artifactLabel) && matrix.includes(artifactVersionId) && !matrix.includes('Version 40') && !matrix.includes('R21 公開包'));
// 舊版要求 matrix 逐字寫 `<release> N/N PASS`，等於把「先宣稱全過」當成通過前提。
// 改成 pin 項數；逐處比對而不是 includes——includes 只證明至少一處對，實測改掉
// 其中一處另一處仍會命中（M1 SURVIVED）。
const matrixStepClaims=[...matrix.matchAll(new RegExp(`${vmRelease} 檢查項數 (\\d+) 項`,'g'))].map((m)=>Number(m[1]));
check(`matrix declares this round's step count at every mention (${runAllSteps})`, matrixStepClaims.length>0 && matrixStepClaims.every((n)=>n===runAllSteps));
check('current docs do not retain stale version labels', ![entry,index,checklist,receipt].some(s=>s.includes('R14逐項對照') || s.includes('VM（R15）') || s.includes('本機 R15 檔案')));
check('current audit docs do not retain superseded Artifact or gate counts', ![checklist,audit,matrix,receipt].some(s=>s.includes('V37 收據') || s.includes('V38 收據') || s.includes('21 項 gate')));
// Exclude only explicitly historical sections, then resume at the next peer heading.
// Cutting the whole file at its first history heading hid later current checklists.
const currentSliceOf = (text) => {
 let historicalDepth = null;
 return text.split('\n').map(line => {
  const heading = /^(#{1,6})\s+(.+)$/.exec(line);
  if (heading) {
   const depth = heading[1].length;
   if (historicalDepth !== null && historicalDepth > 0 && depth <= historicalDepth) historicalDepth = null;
   if (historicalDepth === null && /歷史互審|歷史收據|歷史摘要|^R\d+\s+歷史/.test(heading[2])) historicalDepth = heading[2].includes('以下全文') ? 0 : depth;
  }
  return historicalDepth === null ? line : '';
 }).join('\n');
};
const currentSlices = [entry, index, checklist, audit, matrix, receipt].map(currentSliceOf);
// 舊版是列舉：R21-R24、Version 30-43、V10-V43。列舉式偵測的上界每發一版就自動
// 變成新的漏洞——R4 審查挖到的 Version 44 就落在 4[0-3] 外面。改成從 manifest
// 推導：只要這一行在談 Artifact／講稿，出現的版本號不等於現行標籤就紅。
const currentArtifactNum = artifactLabel.match(/\d+/)[0];
const staleArtifactLabel = (line) => {
  // 兩種寫法分開判，因為裸 V<n> 會跟這個資料夾裡的 gate 規則編號（V9、V12）撞名。
  //   · `Version <n>`：只要這一行在談 Artifact／講稿／原生就算版本標籤。
  //   · 裸 `V<n>`：只有在同一行出現 "Artifact" 這個字時才算（標題寫成「Artifact V49」）。
  // 這不是替某個字串開後門：兩條都仍然 fail-closed，只是把「這個 V 是版本還是規則編號」
  // 這個判斷交給同一行有沒有 Artifact 上下文，而不是交給版本號的大小。
  if (/Artifact|講稿|原生|artifact/i.test(line)) {
    for (const m of line.matchAll(/Version\s+(\d{1,3})\b/g)) if (m[1] !== currentArtifactNum) return true;
  }
  if (/Artifact/.test(line)) {
    for (const m of line.matchAll(/\bV(\d{1,3})\b/g)) if (m[1] !== currentArtifactNum) return true;
  }
  return /\bR(?:2[1-4])\b/.test(line);
};
const staleCurrentLines = currentSlices.flatMap(text => text.split('\n').filter(line => staleArtifactLabel(line) && !/歷史|舊版|archive|快照|當時|取代|已發布|漂移/.test(line)));
check('current sections use only the current release and Artifact labels: ' + staleCurrentLines.join(' | '), staleCurrentLines.length === 0);
// archive/README.md 是導覽檔，不是歷史收據——它的工作就是告訴走錯資料夾的人「現行
// 版本在哪」。R46 查到它用現在式寫著「目前公開包是 R20 release、內容 R18；Artifact
// 是 Version 39」，比線上落後十五輪，而上面那圈過期標籤掃描的檔案清單不含它
// （`archive/` 被整個當成歷史排除）。修法不是把數字改新——那只會在下一輪再漂一次—
// 是禁止這份導覽檔自己抄版本號，一律指回 manifest。
const archiveReadme = read('archive/README.md');
const archiveVersionClaims = archiveReadme
  .split('\n')
  // 談「這裡以前寫錯過什麼」的那一行必須自己帶歷史標記；沒有標記卻寫「目前是
  // Version N」的，就是下一次會漂的那一行。
  .filter((line) => !/原本寫著|歷史收據|已被取代/.test(line))
  .filter((line) => /目前.*(Version\s+\d|R\d{1,2}\s*release)/.test(line));
check('archive navigation note defers to the manifest instead of copying a release label', archiveVersionClaims.length === 0);
check('archive navigation note actually points at the manifest', archiveReadme.includes('current-materials-manifest.json') && archiveReadme.includes('9月20日-奎叔備課新版入口.md'));
check('current receipt carries exact local hashes', Object.entries(expected).every(([file,hash]) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex') === hash && receipt.includes(hash)));
check('final audit links current matrix', audit.includes('U01–U70') || audit.includes('U01-U70'));
check('day-of field record points to current Artifact', fieldRecord.includes(artifactLabel) && fieldRecord.includes(artifactVersionId));
check('day-of action package points to current Artifact', fieldAction.includes(artifactLabel) && fieldAction.includes(artifactVersionId) && !fieldAction.includes('Version 48') && !fieldAction.includes('1789765341-fa65'));
check('printable action package carries current links and flexible attendance/game rules', printableAction.includes('course-hub.html') && printableAction.includes('人數可低於20且浮動') && printableAction.includes('不分組') && printableAction.includes('不設固定秒數') && !printableAction.includes('35人') && !printableAction.includes('四桌') && !printableAction.includes('互嗆'));
check('live mobile receipt records six HTTP 200 routes', mobile.includes('390×844') && (mobile.match(/\| `[^`]+\.html` \| 200 \|/g) || []).length === 6);
// `version` 是早期 manifest 格式留下的來源標籤；現行輪次由三個明確 release 欄位承載。
// 發布後不得為了讓文件 gate 變綠而改寫凍結 manifest。
check('canonical materials manifest closes alias ambiguity', materialsManifest.local_content_release === localRelease && materialsManifest.vm_release === vmRelease && materialsManifest.public_release === vmRelease && materialsManifest.published_content_release === publishedRelease && materialsManifest.public_release_id === vmReceipt.release_id && materialsManifest.canonical_assets.ad_pdf === '新手投資講座-招生簡章-2026-09-20.pdf' && materialsManifest.compatibility_aliases['新手投資講座-招生簡章-150分鐘-2026-09-14.pdf']);
const vmReceiptRound = materialsManifest.vm_routes_latest_reread_receipt_round;
const vmReceiptFilename = `live-http-${String(vmReceiptRound).toLowerCase()}-reread.json`;
check('manifest points to the retained deployment receipt independently of content release and field action package', materialsManifest.vm_routes_latest_reread_receipt === materialsManifest.vm_routes_latest_reread_receipt_archive + vmReceiptFilename && vmReceipt.deployment_revision === materialsManifest.deployment_revision.split('-')[0] && materialsManifest.service_routes_latest_reread_receipt === materialsManifest.service_routes_latest_reread_receipt_archive + `service-http-${String(materialsManifest.service_routes_latest_receipt_round).toLowerCase()}-reread.json` && materialsManifest.service_routes_latest_receipt_round === vmReceiptRound && materialsManifest.service_routes_latest_reread_receipt_round === vmReceiptRound && materialsManifest.field_action_package === '完整備課網站驗收/2026-09-20-現場與外部驗收行動包.md' && materialsManifest.field_printable_pack === '完整備課網站驗收/2026-09-20-現場與外部驗收行動包-列印版.html' && fs.existsSync(path.join(root, materialsManifest.field_action_package)) && fs.existsSync(path.join(root, materialsManifest.field_printable_pack)));
check('outreach facts receipt is the actual 14-file run', materialsManifest.outreach_facts_gate?.script === 'check-outreach-facts.mjs' && materialsManifest.outreach_facts_gate.checked_count === outreachReceipt.checked && outreachReceipt.checked === 14 && JSON.stringify(materialsManifest.outreach_facts_gate.files) === JSON.stringify(outreachReceipt.files));
check('outreach rendered assets are source/hash pinned', JSON.stringify(materialsManifest.rendered_outreach_assets) === JSON.stringify(outreachReceipt.rendered_assets));
check('course hub identifies the teaching content round and links the private Artifact', hub.includes(`當天教材 ${localRelease}`) && hub.includes(pa.long_url) && !/你的私人講稿網址/.test(hub));
const requiredHubLinks = ['classroom.html', 'after-class.html', 'market-observer.html', 'valuation-ai-ccl.html', 'pen-market-game.html', 'pen-game-control.html', 'arrival.html'];
check('course hub exposes every classroom and after-class consumer entry', requiredHubLinks.every((href) => hub.includes(`href="${href}"`)) && hub.includes(`href="${pa.long_url}"`));
const localHubHrefs = [...hub.matchAll(/href="([^"#]+\.html(?:#[^"]+)?)"/g)].map((match) => match[1]).filter((href) => !/^https?:/.test(href));
check('course hub local HTML links and anchors all resolve', localHubHrefs.every((href) => {
  const [file, fragment] = href.split('#');
  const target = path.join(root, '分享教材', file);
  if (!fs.existsSync(target)) return false;
  if (!fragment) return true;
  const body = fs.readFileSync(target, 'utf8');
  return new RegExp(`id=["']${fragment.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`).test(body);
}));
check('after-class package links the current market observer and keeps all hub anchors', afterClass.includes('https://34-80-207-76.sslip.io/invest-class/materials/market-observer.html') && ['extensions', 'friday-reprice', 'ai', 'factor-history', 'all-sector-decisions'].every((id) => new RegExp(`id=["']${id}["']`).test(afterClass)));
const observerCourseNav = [...observer.matchAll(/href=["']([^"']+)["']/g)].map((match) => match[1]).filter((href) => /(?:course-hub|classroom|after-class|valuation-ai-ccl)\.html/.test(href));
check('student market observer contains research sources but no internal course navigation', observerCourseNav.length === 0 && (observer.match(/>外部原文</g) || []).length >= 20);
const modeledDirections = new Set(researchModelManifest.modeled.map((row) => row.direction)).size;
check('podcast course transfer pins the current course, Artifact, observer and model coverage',
  transfer.includes(`**${artifactLabel}**`) && transfer.includes(`\`${artifactVersionId}\``)
  && transfer.includes(pa.current_source_sha256) && transfer.includes(pa.vm_status.release_id)
  && transfer.includes(`**${materialsManifest.asset_revisions.market_observer.revision}**`)
  && transfer.includes('market-observer.html') && transfer.includes(pa.long_url)
  && transfer.includes(`${researchModelManifest.modeled.length}家公司有同窗營運模型`)
  && transfer.includes(`${researchModelManifest.comparable_multiple_count}家有可比倍數`)
  && transfer.includes(`覆蓋${modeledDirections}個方向`)
  && transfer.includes(`${researchModelManifest.unmodeled_directions.length}個方向未建同窗模型`));
check('course entry exposes the same four consumer paths', entry.includes(pa.long_url) && entry.includes('./分享教材/classroom.html') && entry.includes('./分享教材/after-class.html') && entry.includes('./分享教材/market-observer.html'));
// 發布漂移必須是**顯式**的，而且兩個方向都要擋：
//   · 本機 bytes 與已發布 bytes 不同 → 一定要有 publish_drift，而且逐項列到；
//   · 兩者相同 → 一定不能留著 publish_drift（不然舊的警告會永遠掛著，變成裝飾）。
// 這一條要擋的破口很具體：先前 sync_status 寫死 PUBLISHED_AND_VERIFIED，然後拿它跟
// **本機檔**比 SHA。本機一重建，唯一能讓 gate 變綠的方法就是把新 SHA 抄進去——
// 於是「已發布並驗證」這句話會自動變成假的，而且沒有任何東西會紅。
const localHash = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex');
const speakerLocal = localHash('奎叔完整備課-2026-09-15.html');
const artifactAhead = pa.published_source_sha256 !== speakerLocal;
const publicAhead = Object.entries(materialsManifest.vm_route_sha256)
  .filter(([k, live]) => materialsManifest.canonical_sha256[k] !== live)
  .map(([k]) => k);
check('manifest records the local source hash it actually has', pa.current_source_sha256 === speakerLocal);
check('artifact sync status matches whether the source moved ahead', pa.sync_status === (artifactAhead ? 'SOURCE_AHEAD_OF_PUBLISHED' : 'PUBLISHED_AND_VERIFIED'));
check('published artifact label and id are pinned', pa.version === artifactLabel && pa.version_id === artifactVersionId && typeof pa.published_source_sha256 === 'string');
if (artifactAhead || publicAhead.length) {
  check('publish drift is declared, not silent', Boolean(drift) && drift.status === 'LOCAL_AHEAD_OF_PUBLISHED');
  check('publish drift lists exactly the drifted public routes', JSON.stringify((drift?.public_routes || []).map((r) => r.key).sort()) === JSON.stringify(publicAhead.sort()));
  check('publish drift records the drifted private artifact', artifactAhead ? Boolean(drift?.private_artifact) && drift.private_artifact.local_sha256 === speakerLocal && drift.private_artifact.published_sha256 === pa.published_source_sha256 : drift?.private_artifact == null);
  check('publish drift points at a degrade plan that exists', Boolean(drift?.degrade_plan) && fs.existsSync(path.join(root, drift.degrade_plan)));
  check('day-of docs tell the lecturer which copy is current', fieldRecord.includes('發布漂移') && fieldAction.includes('發布漂移'));
} else {
  check('no stale publish-drift block is left behind', drift === null);
  check('artifact source status still claims native presence', /Claude native Artifact|native Artifact/.test(String(pa.current_source_status || '')));
}
// 這支 gate 早就對「驗收紀錄」做了 bytes/SHA 綁定，卻沒有對 owner gate 真正讀的
// 那兩份驗收文件做同樣的事。實際後果（R41 發現）：最終清單與逐項落地在現況段落
// 寫著「現為 Version 51 / 2d9501fc… / 2,211,983 bytes / 收據輪次 r36」，而 manifest
// 早就是 Version 54 / 6a774ee8… / 2,212,646 / r40——三支 gate 全綠。
// 規則：現況段落裡出現的每一個 Artifact 版本標籤與版本 id，要嘛等於 manifest 的現行值，
// 要嘛那一行必須自己寫明它是舊的。沒有標記的舊版本 = 紅。
const SUPERSEDED_MARK = /歷史|取代|當時|舊|superseded/;
const currentVersionLabel = materialsManifest.private_artifact.version;          // "Version 54"
const currentVersionNumber = Number(/(\d+)/.exec(currentVersionLabel)?.[1]);
const currentVersionId = materialsManifest.private_artifact.version_id;
for (const [label, text] of [['最終清單複核', audit], ['完整問題清單逐項落地', checklist], ['U01-U70 矩陣', matrix]]) {
  check(`${label} names the current artifact version label and id`,
    text.includes(currentVersionLabel) && text.includes(currentVersionId));
  const historicalCut = ['## 歷史互審', '## 歷史摘要', '## 歷史收據', '# 歷史收據']
    .map((marker) => text.indexOf(marker)).filter((index) => index >= 0).sort((a, b) => a - b)[0];
  const currentText = historicalCut === undefined ? text : text.slice(0, historicalCut);
  const offenders = currentText.split('\n').flatMap((line) => {
    if (SUPERSEDED_MARK.test(line)) return [];
    const versions = [...line.matchAll(/Version (\d+)/g)]
      .filter((m) => Number(m[1]) !== currentVersionNumber).map((m) => m[0]);
    const ids = [...line.matchAll(/1789\d{6}-[0-9a-f]{4}/g)]
      .filter((m) => m[0] !== currentVersionId).map((m) => m[0]);
    return [...versions, ...ids];
  });
  check(`${label} has no unmarked superseded artifact version (${offenders.slice(0, 3).join(', ') || 'none'})`,
    offenders.length === 0);
}

const auditCurrent = receipt.split('## 歷史互審與發布前收據')[0];
const byteClaims = [
  ['課堂主稿.json', '課堂主稿.json'],
  ['奎叔完整備課-2026-09-15.html', '奎叔完整備課-2026-09-15.html'],
  ['分享教材/classroom.html', '分享教材/classroom.html'],
  ['分享教材/after-class.html', '分享教材/after-class.html'],
].map(([label, file]) => ({label, file}));
for (const {label, file} of byteClaims) {
  const expectedBytes = fs.statSync(path.join(root, file)).size;
  const expectedHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
  const claims = auditCurrent.split('\n').filter((line) => line.includes(label)).map((line) => line.match(/([\d,]+)\s*bytes[^\n]*?SHA-256 `([0-9a-f]{64})`/)).filter(Boolean);
  // 私人講稿有一種合法的第二個值：**已發布到 Artifact 的那一版**。當本機走在
  // 已發布版前面時，驗收紀錄必須同時寫出兩個 bytes/SHA，不然讀的人分不出
  // 「我手上的」和「線上那份」。所以放行條件不是關鍵字（「發布當時」這種字串
  // 誰都能加），而是**它必須等於 manifest 記的 published_source_sha256，
  // 而且 manifest 必須真的宣告了漂移**——兩個錨點都動不了。
  const publishedAllowed = file === '奎叔完整備課-2026-09-15.html' && drift?.private_artifact
    ? {hash: materialsManifest.private_artifact.published_source_sha256, bytes: materialsManifest.private_artifact.published_source_bytes}
    : null;
  const okClaim = (m) => {
    const b = Number(m[1].replaceAll(',', ''));
    if (b === expectedBytes && m[2] === expectedHash) return true;
    return Boolean(publishedAllowed) && b === publishedAllowed.bytes && m[2] === publishedAllowed.hash;
  };
  check(`current audit bytes and SHA match ${label}`, claims.length > 0 && claims.every(okClaim));
  // 有漂移時，「現行本機」那一行不能不見：只寫已發布版等於把新 bytes 藏起來。
  if (publishedAllowed) check(`current audit still states the local ${label} bytes`, claims.some((m) => Number(m[1].replaceAll(',', '')) === expectedBytes && m[2] === expectedHash));
}

// R47 審查（Claude，2026-09-19）：公開包與私人 Artifact 可以是不同輪次，上面每一條都只驗
// 「Artifact 的版本標籤與 id 有沒有寫對」，沒有任何一條驗「這份文件把 Artifact 說成哪一輪
// 的內容」。實測：行動包、現場記錄表、逐項落地都寫著「Artifact Version 55 已承載 R47／
// publish_drift 已清空」，manifest 卻是 published_content_release=R46、
// publish_drift=LOCAL_AHEAD_OF_PUBLISHED，48 條照樣全綠。講師照行動包去開 Artifact，
// 拿到的是 R46（28 處圖說把 <b> 印成字面字元）。規則：manifest 說 Artifact 落後本機時，
// 現行段落裡任何「Artifact／私人講稿 … 內容／承載／是 <本機輪次>」的子句，以及任何
// 「漂移已清空／沒有 publish drift／均已同步」的句子，一律紅。列印版行動包也納入掃描：
// 它沒有 builder，是手維護的第二份副本，之前停在 R35／Version 54 十二輪沒人發現。
{
  const artifactRelease = pa.published_content_release;
  const artifactBehind = typeof artifactRelease === 'string' && artifactRelease !== localRelease;
  const printableText = printableAction.replace(/<[^>]+>/g, ' ');
  const dayOfDocs = [
    ['入口', entry], ['索引', index], ['逐項落地', checklist], ['最終清單複核', audit],
    ['U01-U70 矩陣', matrix], ['驗收紀錄', receipt], ['收口回報', closeout],
    ['現場記錄表', fieldRecord], ['行動包', fieldAction], ['行動包列印版', printableText],
  ];
  // 「本機私人講稿是 R47」是真話，所以 mention 只認 Artifact／原生頁／版本標籤，不認「私人講稿」。
  const ARTIFACT_MENTION = /Artifact|原生私人頁|原生網站|原生頁|Version\s+\d+/;
  const CLAIMS_LOCAL = new RegExp(`(?:內容|承載|都是|也是|已是|同步到|更新到|重發到|是|為)\\s*\\*{0,2}${localRelease}(?![\\d])`);
  const DRIFT_CLEARED = /publish[_ ]drift[^\n。；]{0,6}已清空|漂移[^\n。；]{0,6}已清空|沒有\s*publish\s*drift|Artifact\s*均已同步|均已重發並逐 byte 回讀/;
  const offenders = [];
  for (const [name, text] of dayOfDocs) {
    currentSliceOf(text).split('\n').forEach((line, lineNo) => {
      if (SUPERSEDED_MARK.test(line)) return;
      if (drift && DRIFT_CLEARED.test(line)) offenders.push(`${name}:${lineNo + 1} 宣稱漂移已清空：${line.trim().slice(0, 80)}`);
      if (!artifactBehind) return;
      for (const clause of line.split(/[；。]/)) {
        const at = clause.search(ARTIFACT_MENTION);
        if (at < 0) continue;
        const after = clause.slice(at);
        // 「Artifact … VM（內容 R47）」這種先講 Artifact 再講 VM 的子句不算：
        // 只看 Artifact 之後、下一個 VM／公開 之前那一段。
        const scope = after.split(/VM|公開/)[0];
        if (CLAIMS_LOCAL.test(scope) && !/仍|尚未|尚待|不是|落後|等待|待/.test(scope)) {
          offenders.push(`${name}:${lineNo + 1} 把 Artifact 說成 ${localRelease}：${clause.trim().slice(0, 80)}`);
        }
      }
    });
  }
  check(`day-of docs do not describe the Artifact as the local release or claim the drift is cleared (${offenders.length ? offenders.join(' | ') : 'none'})`, offenders.length === 0);
  // 列印版沒有 builder，所以它也要吃同一條「舊版本標籤不得無標記出現」規則。
  const printableStale = printableText.split('\n').filter((line) => !SUPERSEDED_MARK.test(line) && staleArtifactLabel(line));
  check(`printable action package carries only the current Artifact label (${printableStale.length ? printableStale[0].trim().slice(0, 80) : 'none'})`, printableStale.length === 0);
}
console.log(JSON.stringify({result:'PASS', checks: checks.length, current_release:`${vmRelease} (published content ${publishedRelease}; local content ${localRelease})`, matrix:'U01-U70', open_boundaries:['research-40-50','human-rehearsal','projector','real-mobile-device','cross-account-viewer']}, null, 2));
