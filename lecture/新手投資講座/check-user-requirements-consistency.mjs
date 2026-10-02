#!/usr/bin/env node
/**
 * Cross-check the owner's U01-U70 matrix against the actual current release.
 * This is deliberately narrower than run-all's content gates: it catches a
 * status contradiction where a conditional research basket is labelled closed.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {candidatePriceSourceMatches} from './verify-candidate-price-source.mjs';
import {STEPS as RUN_ALL_STEPS} from './run-all-checks.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(C, '../../../..');
const auditDir = path.join(C, '完整備課網站驗收');
const matrixPath = path.join(auditDir, '2026-09-18-U01-U70逐項對照.md');
const finalPath = path.join(auditDir, '2026-09-18-最終清單複核.md');
const fieldRecordPath = path.join(auditDir, '2026-09-20-現場驗收記錄表.md');
const actionPackagePath = path.join(auditDir, '2026-09-20-現場與外部驗收行動包.md');
const latestDeliveryMatrixPath = path.join(auditDir, '2026-09-20-最新更正與交付矩陣.md');
const localRehearsalReceiptPath = path.join(auditDir, '2026-09-21-本機排練驗收/README.md');
const entryPath = path.join(C, '9月20日-奎叔備課新版入口.md');
const manifestPath = path.join(C, 'current-materials-manifest.json');
const ownerGatePath = path.join(C, 'check-owner-requirements.mjs');
const currentManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const currentArtifactRound = currentManifest.private_artifact.receipt_round;
const artifactTmpDir = path.join(root, '.tmp', currentArtifactRound);
const artifactArchiveDir = path.join(C, currentManifest.private_artifact.native_receipt_archive || '');
const artifactReceiptDir = fs.existsSync(path.join(artifactArchiveDir, 'native-receipt.json')) ? artifactArchiveDir : artifactTmpDir;
const receiptPath = path.join(artifactReceiptDir, 'native-receipt.json');
const laneVerifyPath = path.join(artifactReceiptDir, 'lane-verify.json');
const basketPath = path.resolve(C, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json');
const podcastTransferPath = path.resolve(C, '../../podcast/course-transfer-current.md');
const read = (p) => fs.readFileSync(p, 'utf8');
const fail = (message) => { throw new Error(message); };
const check = (condition, message) => { if (!condition) fail(message); };

const matrix = read(matrixPath);
const finalChecklist = read(finalPath);
const fieldRecord = read(fieldRecordPath);
const actionPackage = read(actionPackagePath);
const latestDeliveryMatrix = read(latestDeliveryMatrixPath);
const entry = read(entryPath);
const manifest = JSON.parse(read(manifestPath));
const receipt = JSON.parse(read(receiptPath));
// R74 native receipts retain the raw Artifact readback in native/readback.html;
// older rounds also carried a derived lane-verify.json. Prefer the retained raw
// bytes and keep the derived file as a backward-compatible fallback.
const laneVerify = fs.existsSync(laneVerifyPath) ? JSON.parse(read(laneVerifyPath)) : null;
const basket = JSON.parse(read(basketPath));
const ids = [...matrix.matchAll(/^\| U(\d+)\|/gm)].map((m) => Number(m[1]));
const expected = Array.from({length: 70}, (_, i) => i + 1);
const partialIds = [...matrix.matchAll(/^\| U(\d+)\|[^\n]*\|部分完成\|/gm)].map((m) => Number(m[1]));
check(ids.length === 70, `U01-U70 matrix rows=${ids.length}, expected 70`);
check(ids.every((id, i) => id === expected[i]), 'U01-U70 IDs are not unique and sequential');
// U04／U28 的目前私人來源必須與 Artifact 同版；R20 的 Version 50 四路回讀不能當成 R35 已同步。只要 private Artifact 漂移，兩列都維持部分完成。
const driftOpen = Boolean(manifest.publish_drift);
const privateArtifactDriftOpen = manifest.private_artifact?.sync_status === 'SOURCE_AHEAD_OF_PUBLISHED';
// U46 的 owner 命題是「簡報研究內容已同步到 podcast transfer」；不要求另建
// EP、錄音或 production receipt。這裡直接讀現行 transfer 的 bytes 與內容錨點，
// 避免把歷史 podcast-handoff receipt 的 blocked-before-EP57 狀態誤當成這個命題的門檻。
// 缺檔、空檔或任一現行內容錨點消失時，仍 fail closed，U46 會回到部分完成。
const podcastTransfer = fs.existsSync(podcastTransferPath) ? read(podcastTransferPath) : '';
const podcastTransferSha = podcastTransfer ? crypto.createHash('sha256').update(podcastTransfer).digest('hex') : '';
const u46Anchors = [
  '聯茂', '智邦', '光聖', '四因子', '2026-09-16(Wed)',
  'direction-score-inputs.json', '研究優先序',
];
const u46ContentSyncValid = Boolean(podcastTransferSha) && u46Anchors.every((anchor) => podcastTransfer.includes(anchor));
const expectedPartialIds = [
  ...(privateArtifactDriftOpen ? [4, 24, 25, 28] : []),
  ...(driftOpen && !privateArtifactDriftOpen ? [24, 25, 28] : (!driftOpen ? [24, 25] : [])),
  37, 41,
  ...(!u46ContentSyncValid ? [46] : []),
  61,
  67,
];
const expectedPartial = expectedPartialIds.join(',');
// 這一行以前硬編 9，而它下面兩行才從 driftOpen 推導預期清單——所以一旦本機重建
// 出現漂移、U28 正確地退回「部分完成」，先紅的會是這個硬編數字，而錯誤訊息會說
// 「多了一列」，把「文件誠實地更新了」講成缺陷。期望值改成跟清單同一個來源。
check(partialIds.length === expectedPartial.split(',').length, `U01-U70 partial rows=${partialIds.length}, expected ${expectedPartial.split(',').length}（publish_drift=${driftOpen}）`);
check(partialIds.join(',') === expectedPartial, `unexpected partial rows: ${partialIds.join(',')}（publish_drift=${driftOpen}，應為 ${expectedPartial}）`);
check(partialIds.length === expectedPartial.split(',').length, `partial row count disagrees with the drift state`);
check(/\| U24\|[^\n]*\|部分完成\|/.test(matrix), 'U24 must remain PARTIAL until core models close');
check(/\| U25\|[^\n]*\|部分完成\|/.test(matrix), 'U25 must remain PARTIAL until core models close');
check(/\| U41\|[^\n]*\|部分完成\|/.test(matrix), 'U41 content-layer score must remain PARTIAL until current two-party content receipts exist');
check(fs.existsSync(localRehearsalReceiptPath), 'U37/U41/U67 local rehearsal receipt is missing');
for (const id of ['U37', 'U41', 'U67']) {
  const row = matrix.split('\n').find((line) => line.startsWith(`| ${id}|`)) || '';
  check(row.includes('2026-09-21-本機排練驗收/README.md') && row.includes('|部分完成|'), `${id} must link local evidence while preserving the external PARTIAL boundary`);
}
check(actionPackage.includes('Version 96') && !actionPackage.includes('結算價依 `game-live/rounds.json` 固定揭曉'), 'field action package must use the current Artifact and staff-entered price rule');
check(
  u46ContentSyncValid
    ? /\| U46\|[^\n]*\|已落地（內容同步）\|/.test(matrix)
    : /\| U46\|[^\n]*\|部分完成\|/.test(matrix),
  `U46 matrix status must match current transfer content sync (sha=${podcastTransferSha || 'missing'}, anchors=${u46Anchors.filter((anchor) => podcastTransfer.includes(anchor)).length}/${u46Anchors.length})`,
);
// `read` resolves relative to the process cwd; run-all invokes this checker
// from the repository root, so the manifest must be anchored to this checker.
const researchModelManifest = JSON.parse(read(path.join(C, 'research-model-manifest.json')));
const modeledDirectionCount = new Set(researchModelManifest.modeled.map((row) => row.direction)).size;
const unmodeledDirectionCount = researchModelManifest.unmodeled_directions.length;
const comparableCount = researchModelManifest.comparable_multiple_count;
check(new RegExp(`20方向中${unmodeledDirectionCount}個沒有同窗模型`).test(matrix), 'U25 must use the current same-window unmodeled-direction count');
const u25Row = matrix.split('\n').find((line) => line.startsWith('| U25|')) || '';
check(['R121', '9/16', '9/18', '不可混算'].every((term) => u25Row.includes(term)), 'U25 must distinguish the frozen 9/16 classroom basket from the R121 9/18 observer snapshot');
const u24Row = matrix.split('\n').find((line) => line.startsWith('| U24|')) || '';
check(['R118', '2026-09-16(Wed)', 'R121', '2026-09-18(Fri)', '不將兩日數字混成'].every((term) => u24Row.includes(term)), 'U24 must keep the frozen candidate basket and current observer on separate price dates');
// 這份 manifest 的正式研究盤點是 14 家公司、13 家有可比倍數、13 個方向；
// 不再用舊版 12/11/11 的數字把現行研究誤判成漂移。方向總數仍須能和未建模清單相加回 20，
// 讓 U25 的「全市場掃描」有可追溯的分母。
check(researchModelManifest.modeled.length === 14 && comparableCount === 13 && modeledDirectionCount === 13, 'research model manifest counts must match current 14 companies, 13 comparable, 13 modeled directions');
check(modeledDirectionCount + unmodeledDirectionCount === 20, `research direction coverage must sum to 20, got ${modeledDirectionCount}+${unmodeledDirectionCount}`);
const cliReceiptPath = path.join(C, '完整備課網站驗收/receipts/course-gap-audit-20260919-r46/cli-update-20260919.json');
check(fs.existsSync(cliReceiptPath), 'U31 current claude update receipt is missing');
const cliReceipt = JSON.parse(read(cliReceiptPath));
check(cliReceipt.command === 'claude update' && cliReceipt.status === 0 && cliReceipt.before_version.includes('2.1.278') && cliReceipt.after_version.includes('2.1.278'), 'U31 CLI update receipt is not a successful current check');
const currentOutreach = ['新手投資講座-講師介紹.html','新手投資講座-雙海報.html','LINE講座海報-直式.html'].map((name) => read(path.join(C, name)));
check(currentOutreach.every((body) => body.includes('投資規模曾達起點約 11 倍') && !body.includes('9.2') && !body.includes('820%')), 'U11 current outreach claim drifted from the owner-approved scale wording');
check(/主稿籌碼方法段、課後 .*stock-reasoning.*三大法人凍結代理/.test(matrix) && /全市場觀察器不冒充分點資料/.test(matrix), 'U18 must state that the observer does not contain concentration data');
check(/\| U23\|[^\n]*\|已落地\|/.test(matrix), 'U23 seat/distribution requirement should be closed separately from the 40% threshold');
check(/\| U27\|[^\n]*\|已落地\|/.test(matrix), 'U27 bilateral review requirement should be closed separately from the 10/10 score');
check(/\| U49\|[^\n]*\|已落地\|/.test(matrix), 'U49 direct-answer requirement should be closed separately from U61');
check(/\| U61\|[^\n]*\|部分完成\|/.test(matrix), 'U61 must remain PARTIAL until full-market outperformance evidence exists');
check(/id: 'U23'/.test(read(ownerGatePath)) && /id: 'U24-U25'/.test(read(ownerGatePath)), 'owner gate must split U23 from U24-U25');
check(/id: 'U27'/.test(read(ownerGatePath)) && /id: 'U41'/.test(read(ownerGatePath)), 'owner gate must distinguish U27 from U41');
// 本來這裡找的是字面的 status: 'CLOSED'——也就是「owner gate 裡要有一個寫死的
// CLOSED」。那正好把它該防的事寫成通過條件：寫死的狀態不會因為證據消失而變。
// R41 把原本合併的 U49/U61 改成由檔案算出來之後，這條斷言反而變紅；現行再拆成 U49 回答與 U61 勝出證據。

// ── U01–U70 落點宣告 ──────────────────────────────────────────────
// 矩陣 70 列裡只有 6 列的落點欄出現檔名，所以「抽檔名 existsSync」會有 64 列
// 零覆蓋、而且全綠。改成宣告模型：每一列先說自己是哪一種落點，再驗那個宣告。
const landingPath = path.join(C, 'u01-u70-landing-manifest.json');
const landingReviewPath = path.join(auditDir, 'u01-u70-process-rows-codex-review.md');
const landing = JSON.parse(fs.readFileSync(landingPath, 'utf8'));
const landingReview = read(landingReviewPath);
// R42：舊版是 runAllSource.includes(`'<gate>'`)。把 run-all 裡那一行註解掉，
// 這條斷言照樣綠——gate 不再執行，manifest 仍然說它接著。實測 mutation 存活。
// 改成直接讀 runner 匯出的 STEPS 陣列：被檢查的清單就是被執行的清單。
const wiredGates = new Set(RUN_ALL_STEPS.map(([script]) => script));
check(wiredGates.size >= 25, `run-all STEPS parsed as ${wiredGates.size} entries; the wiring oracle itself is broken`);
// R43：下面那條 wiredGates.has(gate) 只看「manifest 具名的 gate」，而本輪新增的
// check-owner-status-behavior / check-conditional-appendix / 兩支 mutation gate
// 一列都沒具名 —— 實測把四支各自從 STEPS 註解掉，run-all 真的掉到 33 步，這支
// gate 仍然 exit 0。列舉「哪些有被綁」＝未列到的預設放行。改成 normalize：磁碟上
// 所有驗證入口（check-* 與 verify-*）都必須在 STEPS 裡，故意不接的要在
// manifest 寫理由。不能只看 check- 前綴：verify-private-coach.mjs 與
// verify-candidate-price-source.mjs 同樣會改變驗收結論。
const gateFilesOnDisk = fs.readdirSync(C)
  .filter((name) => /^(?:check|verify)-.*\.mjs$/.test(name))
  .sort();
const exemptGates = landing._gates_not_in_run_all || {};
for (const gate of gateFilesOnDisk) {
  if (wiredGates.has(gate)) {
    check(!Object.prototype.hasOwnProperty.call(exemptGates, gate),
      `${gate} is wired into run-all STEPS but is also pinned in _gates_not_in_run_all; the pin is stale`);
    continue;
  }
  const reason = exemptGates[gate];
  check(typeof reason === 'string' && reason.trim().length >= 10,
    `${gate} exists on disk but is not in run-all-checks.mjs STEPS and has no reason in u01-u70-landing-manifest.json _gates_not_in_run_all; a gate that is not wired does not run`);
}
for (const gate of Object.keys(exemptGates)) {
  check(gateFilesOnDisk.includes(gate), `_gates_not_in_run_all pins ${gate}, which is not a check-*.mjs file on disk`);
}
// R43：導覽／驗收文件寫死「34/34」，而 STEPS 是另一個來源。R42 的文件說 31，加了
// 三步之後要靠人手改五處——沒有 gate 讀那個數字就是遲早會漂。這裡只比對、不改寫
// （自動改寫等於讓它永遠相符，那就廢掉了這個 pin）。
const stepCount = RUN_ALL_STEPS.length;
// Count declarations must not require claiming PASS before the runner has run.
const countClaims = [
  ['完整備課原生網站-驗收紀錄.md', path.join(C, '完整備課原生網站-驗收紀錄.md'), [`本輪檢查項數：**${stepCount}**`]],
  ['2026-09-18-最終清單複核.md', finalPath, [`本輪檢查項數：**${stepCount}**`]],
  ['完整問題清單逐項落地.md', path.join(auditDir, '完整問題清單逐項落地.md'), [`本輪檢查項數：**${stepCount}**`]],
];
for (const [name, file, needles] of countClaims) {
  const body = read(file);
  for (const needle of needles) {
    check(body.includes(needle),
      `${name} does not state the current run-all step count: expected to find "${needle}" (run-all-checks.mjs STEPS has ${stepCount} entries)`);
  }
}
const matrixIds = [...matrix.matchAll(/^\|\s*(U\d+)\s*\|/gm)].map((m) => m[1]);
const declaredIds = Object.keys(landing.rows);
check(matrixIds.length === 70, `matrix should still have 70 rows, got ${matrixIds.length}`);
check(JSON.stringify(declaredIds) === JSON.stringify(matrixIds),
  'landing manifest rows must be exactly the matrix rows, in order');
const ownerGateIds = new Set([...read(ownerGatePath).matchAll(/ids: \[([^\]]*)\]/g)]
  .flatMap((m) => [...m[1].matchAll(/'(U\d+)'/g)].map((x) => x[1])));
let processCount = 0;
const processIds = [];
for (const [id, row] of Object.entries(landing.rows)) {
  const kinds = ['artifact', 'gate', 'receipt', 'owner-gate', 'process'];
  check(kinds.includes(row.kind), `${id} has an unknown landing kind ${row.kind}`);
  for (const rel of row.paths || []) {
    check(fs.existsSync(path.resolve(C, rel)), `${id} landing path does not exist: ${rel}`);
  }
  for (const gate of row.gates || []) {
    check(fs.existsSync(path.join(C, gate)), `${id} names a gate that does not exist: ${gate}`);
    // 存在但沒接在 runner 裡＝不會跑。工具存在不等於工具會跑。
    check(wiredGates.has(gate), `${id} names a gate that is not wired into run-all-checks.mjs STEPS: ${gate}`);
  }
  if (row.kind === 'gate') check((row.gates || []).length > 0, `${id} is kind=gate but names no gate`);
  if (row.kind === 'artifact' || row.kind === 'receipt') check((row.paths || []).length > 0, `${id} is kind=${row.kind} but names no path`);
  if (row.kind === 'owner-gate') check(ownerGateIds.has(id), `${id} is kind=owner-gate but the owner gate has no check covering it`);
  if (row.expected_status) {
    check(['CLOSED', 'PARTIAL', 'OPEN'].includes(row.expected_status), `${id} has invalid expected_status ${row.expected_status}`);
    const matrixRow = matrix.split('\n').find((line) => new RegExp(`^\\|\\s*${id}\\s*\\|`).test(line));
    const matrixStatus = matrixRow?.split('|')[4]?.trim();
    const expectedMatrixStatus = row.expected_status === 'CLOSED' ? '已落地' : '部分完成';
    check(matrixStatus === expectedMatrixStatus, `${id} manifest expects ${row.expected_status} but matrix says ${matrixStatus || 'missing'}`);
  }
  if (row.kind === 'process') {
    processCount += 1;
    processIds.push(id);
    check(typeof row.reason === 'string' && row.reason.trim().length >= 10, `${id} is kind=process but gives no reason`);
  }
}
check(processCount <= landing._process_cap,
  `process-only rows grew to ${processCount}, cap is ${landing._process_cap}; raising the cap must be a visible edit`);
check(processIds.join(',') === 'U51,U52,U53,U54,U55,U62,U70',
  `process rows changed without a second-party review: ${processIds.join(',')}`);
// R42：舊 anchor 用 `[\\s\\S]*?` 跨行懶惰比對，會從 U51 那一格一路吃到後面
// 任何一列的「保留」。實測把 U51 改成「移除」，這條斷言照樣綠。改成逐列綁在
// 同一行上，並要求該列自己的分類欄與判定欄都對得上、理由欄不得空白。
for (const id of processIds) {
  const rowMatch = landingReview.match(new RegExp(`^\\|\\s*${id}\\s*\\|([^|\\n]*)\\|([^|\\n]*)\\|([^|\\n]*)\\|\\s*$`, 'm'));
  check(Boolean(rowMatch), `${id} has no single-line row in the Codex second-party review`);
  const [, kindCell, verdictCell, reasonCell] = rowMatch;
  check(kindCell.trim() === 'process', `${id} second-party review classifies it as ${kindCell.trim()}, not process`);
  check(verdictCell.trim() === '保留', `${id} second-party review verdict is ${verdictCell.trim()}, not 保留`);
  check(reasonCell.trim().length >= 10, `${id} second-party review gives no reason`);
}
check(/核對者：Codex（第二方/.test(landingReview), 'process landing review is not identified as a second-party Codex review');
// R42：第二方核對表的「承接證據」欄原本只是散文，沒有任何 gate 讀。process 是
// manifest 唯一不必指向東西的類別，所以「它的結果由別的列承接」這句話本身必須
// 可反證：承接列要存在、要不是 process，而且 manifest 與核對表要講同一組列。
const carrierless=new Set(landing._process_without_carrier || []);
check(carrierless.size > 0, 'landing manifest must pin which process rows legitimately have no carrier row');
for (const id of processIds) {
  const carriedBy = landing.rows[id].carried_by || [];
  if (carriedBy.length === 0) {
    check(carrierless.has(id), `${id} is kind=process with no carried_by and is not pinned in _process_without_carrier`);
    continue;
  }
  check(!carrierless.has(id), `${id} declares carried_by but is also pinned as carrier-less`);
  const reviewRow = landingReview.match(new RegExp(`^\\|\\s*${id}\\s*\\|[^\\n]*$`, 'm'))[0];
  for (const carrier of carriedBy) {
    check(Boolean(landing.rows[carrier]), `${id} says it is carried by ${carrier}, which is not a matrix row`);
    check(landing.rows[carrier].kind !== 'process', `${id} says it is carried by ${carrier}, but ${carrier} is itself kind=process`);
    check(reviewRow.includes(carrier), `${id} declares carrier ${carrier} that the Codex second-party review row does not name`);
  }
}

const ownerGateSource = read(ownerGatePath);
check(/id: 'U49'/.test(ownerGateSource) && /id: 'U61'/.test(ownerGateSource), 'owner gate must evaluate U49 answers separately from U61 outperformance evidence');
// 狀態不能靠搜尋 owner gate 原始碼的字面句子驗證；那會被註解或死變數繞過。
// runner 裡的 check-owner-status-behavior.mjs 會實際移除證據、重跑 owner gate，
// 並在 finally 還原檔案，驗證 U27 與 U49 真的會翻回 OPEN；U61 固定依證據維持 PARTIAL。
// 本機輪次與已發布輪次分成兩個欄位之後，這裡就不能再把兩者都釘死成 R19：
// 那會逼人在「改標籤說謊」和「gate 永遠紅」之間二選一。改成從 manifest 取，
// 並額外要求本機往前走時一定要有 publish_drift（見 check-current-course-sync）。
check(entry.includes(`本輪 **${manifest.local_content_release}** 重建`), 'entry rebuild label does not match the manifest local content release');
check(manifest.version === manifest.local_content_release && manifest.public_release === manifest.published_content_release, 'manifest release labels are not self-consistent');
const observerRevision = manifest.asset_revisions?.market_observer?.revision;
const observerReceipt = manifest.asset_revisions?.market_observer?.receipt;
check(typeof observerRevision === 'string' && /^R\d+-map(?:-sync)?$/.test(observerRevision), 'manifest must name the current market-observer revision');
check(typeof observerReceipt === 'string' && entry.includes(`**${observerRevision}**`) && entry.includes(observerReceipt), 'course entry does not name the current market-observer revision and HTTP receipt');
const observerReceiptRelativeToAudit = observerReceipt.split('/').slice(-2).join('/');
check(latestDeliveryMatrix.includes(`**${observerRevision}**`) && latestDeliveryMatrix.includes(observerReceiptRelativeToAudit), 'latest delivery matrix does not name the current market-observer revision and HTTP receipt');
check(!latestDeliveryMatrix.includes('R97地圖') && !latestDeliveryMatrix.includes('R97邊界收據'), 'latest delivery matrix still presents R97 as the current observer revision');
check(
  ['自行選用的研究倍數再扣4分', '具名事件8', '時點6', '獲利傳導6'].every((term) => latestDeliveryMatrix.includes(term)),
  'latest delivery matrix must state the exact valuation penalty and Q4 scoring mechanics',
);
check(typeof manifest.local_content_release === 'string' && typeof manifest.published_content_release === 'string', 'manifest must state both the local and the published content release');
check(manifest.private_artifact?.version === manifest.private_artifact?.published_version && manifest.private_artifact?.version_id === manifest.private_artifact?.published_version_id, 'manifest does not pin the current Artifact version');
check(manifest.private_artifact?.same_artifact_both_urls === true && manifest.private_artifact?.long_url?.includes('/code/artifact/'), 'manifest does not expose both URLs for the same Artifact');
const receiptPublished = receipt.verdict === 'PUBLISHED_AND_FOUR_LANE_BYTE_EQUAL' || receipt.outcome === 'PUBLISHED_AND_VERIFIED' || receipt.status === 'PUBLISHED_AND_VERIFIED' || receipt.artifact?.version_id === manifest.private_artifact.version_id;
const receiptModel = typeof receipt.session_model === 'string'
  ? receipt.session_model
  : (receipt.session_model?.model_id || receipt.operator_model || receipt.model);
const retainedRawEqualsSource = (() => {
  const row = Array.isArray(receipt.readback) ? receipt.readback.find((x) => x?.saved_as) : null;
  const prefix = receipt.byte_verification?.wrapper_prefix_bytes ?? receipt.byte_verification?.measured_prefix_bytes;
  const suffix = receipt.byte_verification?.wrapper_suffix_bytes ?? receipt.byte_verification?.measured_suffix_bytes;
  if (!row || !Number.isInteger(prefix) || !Number.isInteger(suffix)) return false;
  // native-receipt.json 位於 .../R88/native/，而 saved_as 保留了從該輪
  // 根目錄算起的 native/post/index.html；先試收據所在層，再試上一層，
  // 避免把有效回讀誤組成 .../native/native/post/index.html。
  const rawPathCandidates = [
    path.join(artifactReceiptDir, row.saved_as),
    path.join(artifactReceiptDir, '..', row.saved_as),
  ];
  const rawPath = rawPathCandidates.find((candidate) => fs.existsSync(candidate));
  if (!rawPath || !fs.existsSync(rawPath)) return false;
  const raw = fs.readFileSync(rawPath);
  const core = raw.subarray(prefix, raw.length - suffix);
  const source = fs.readFileSync(path.join(C, '奎叔完整備課-2026-09-15.html'));
  const coreEqual = receipt.byte_verification.core_equals_source ?? receipt.byte_verification.core_equals_source_bytewise;
  return core.equals(source) && coreEqual === true;
})();
const receiptReadbackEqual = receipt.readback?.all_four_body_equal_source_bytewise === true
  || laneVerify?.all_lanes_byte_equal === true
  || retainedRawEqualsSource
  || (receipt.byte_verification?.lane_a_equals_lane_b_bytewise === true && receipt.byte_verification?.core_equals_source === true);
check(receiptPublished && (receipt.publish?.new_version_id === manifest.private_artifact.version_id || receipt.artifact?.version_id === manifest.private_artifact.version_id), 'Artifact receipt is not the current published version');
check(receiptModel === 'claude-opus-5' || String(receiptModel).startsWith('claude-fable-5-1'), 'Artifact receipt model is neither the recorded Opus nor current Opus-class session');
check(receiptReadbackEqual, 'Artifact four-way body readback is not source-equal');
check(basket.candidates?.length === 5, 'conditional basket does not have five rows');
check(basket.candidates.filter((row) => row.tier === 'core_base').length === 1, 'candidate basket must have exactly one core_base row');
check(basket.candidates.filter((row) => row.tier !== 'core_base').length === 4, 'candidate basket must have four conditional rows');
check(basket.candidates.every((row) => candidatePriceSourceMatches(basketPath, row)), 'candidate basket rows must identify a real price source row');
check(
  ['研究門檻', '手機真機', '跨帳號 viewer', '真人彩排', '駁二現場投影'].every((term) => finalChecklist.includes(term))
    && /仍未完成|尚未完成|尚未實點|維持 OPEN/.test(finalChecklist),
  'final checklist hides the external open boundaries',
);
check(finalChecklist.includes('只有緯創是同窗口核心'), 'final checklist no longer states the core research boundary');
check(fieldRecord.includes('沒有測到就寫「未測」'), 'field record must keep untested items open');
check(
  fieldRecord.includes('不分組') && (fieldRecord.includes('不限人數') || fieldRecord.includes('不限定人數')) && /買／賣／(?:觀望|先看)/.test(fieldRecord) && fieldRecord.includes('五輪') && fieldRecord.includes('四次動作') && fieldRecord.includes('紙卡'),
  'field record must cover the current flexible individual game contract'
);
check(manifest.field_action_package === '完整備課網站驗收/2026-09-20-現場與外部驗收行動包.md' && actionPackage.includes('## 當天動作') && actionPackage.includes('不分組') && actionPackage.includes('規則限兩頁') && actionPackage.includes('五輪') && actionPackage.includes('四次動作'), 'single field action package is not current or complete');
check(manifest.vm_routes_latest_reread_receipt === manifest.vm_routes_latest_reread_receipt_archive + `live-http-${manifest.vm_routes_latest_reread_receipt_round.toLowerCase()}-reread.json` && fs.existsSync(path.join(C,manifest.vm_routes_latest_reread_receipt)), 'manifest primary VM receipt must point to the retained deployment-round archive');
console.log('PASS check-user-requirements-consistency');
console.log(JSON.stringify({
  matrix_rows: ids.length,
  landed_rows: ids.filter((id) => new RegExp(`^\\|\\s*U${String(id).padStart(2, '0')}\\s*\\|[^\\n]*\\|已落地`, 'm').test(matrix)).length,
  partial_rows: partialIds.map((id) => `U${String(id).padStart(2, '0')}`),
  current_release: manifest.version,
  vm_release: manifest.public_release,
  artifact: manifest.private_artifact.version,
  artifact_model: receiptModel,
  candidate_rows: basket.candidates.length,
  core_rows: basket.candidates.filter((row) => row.tier === 'core_base').length,
  source_sha256: crypto.createHash('sha256').update(read(path.join(C, '奎叔完整備課-2026-09-15.html'))).digest('hex'),
}, null, 2));
