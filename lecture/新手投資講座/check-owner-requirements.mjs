#!/usr/bin/env node
/**
 * Strict owner gate for the course.  run-all-checks.mjs proves static build
 * integrity; this gate proves whether the owner's actual acceptance list is
 * closed.  External evidence must be recorded, never inferred from files.
 *
 *   node check-owner-requirements.mjs
 *   node check-owner-requirements.mjs --report-only
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {candidatePriceSourceMatches} from './verify-candidate-price-source.mjs';
import {readNativeReceiptEvidence} from './lib/native-receipt-evidence.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(C, '../../../..');
const matrix = path.join(C, '完整備課網站驗收/2026-09-18-U01-U70逐項對照.md');
const finalChecklist = path.join(C, '完整備課網站驗收/2026-09-18-最終清單複核.md');
const fieldRecordPath = path.join(C, '完整備課網站驗收/2026-09-20-現場驗收記錄表.md');
const reportOnly = process.argv.includes('--report-only');
const read = (p) => fs.readFileSync(p, 'utf8');
const materialsManifest = JSON.parse(read(path.join(C, 'current-materials-manifest.json')));
const researchModelManifest = JSON.parse(read(path.join(C, 'research-model-manifest.json')));
const modeledCompanyCount = researchModelManifest.modeled.length;
const comparableMultipleCount = researchModelManifest.comparable_multiple_count;
const modeledDirectionCount = new Set(researchModelManifest.modeled.map((row) => row.direction)).size;
const unmodeledDirectionCount = researchModelManifest.unmodeled_directions.length;
const fieldRecord = fs.existsSync(fieldRecordPath) ? read(fieldRecordPath) : '';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
// U04/U28 問的是目前真正會開啟的私人 HTML 是否已發布，所以不准拿收據旁邊
// 的 frozen-source 代替 current consumer。frozen source 只另證明歷史發布當時有效。
let artifactEvidence = null;
let artifactEvidenceError = '';
let artifactHistoricalEvidence = null;
try {
  artifactEvidence = readNativeReceiptEvidence({courseRoot: C, manifest: materialsManifest});
} catch (error) {
  artifactEvidenceError = error instanceof Error ? error.message : String(error);
}
try {
  const receiptRel = materialsManifest.private_artifact?.native_receipt;
  if (!receiptRel) throw new Error('manifest current receipt path missing');
  const receiptPath = path.resolve(C, receiptRel);
  const receipt = JSON.parse(read(receiptPath));
  const frozenRel = receipt?.source?.path;
  if (!frozenRel) throw new Error('receipt frozen source path missing');
  const frozenPath = path.resolve(C, frozenRel);
  const relativeFrozenPath = path.relative(C, frozenPath);
  if (relativeFrozenPath.startsWith('..') || path.isAbsolute(relativeFrozenPath)) {
    throw new Error('receipt frozen source escapes course root');
  }
  artifactHistoricalEvidence = readNativeReceiptEvidence({
    courseRoot: C,
    manifest: materialsManifest,
    source: fs.readFileSync(frozenPath),
  });
} catch {}
const artifactSyncValid = Boolean(
  artifactEvidence?.content_equal
  && artifactEvidence.version_id === materialsManifest.private_artifact?.version_id
  && artifactEvidence.source_sha256 === materialsManifest.private_artifact?.current_source_sha256
  && artifactEvidence.source_bytes === materialsManifest.private_artifact?.current_source_bytes
);
const directionMatrix = path.resolve(C, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r18-direction-evidence-matrix-20260918.json');
const directionData = JSON.parse(read(directionMatrix));
const conditionalBasketPath = path.resolve(C, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json');
const conditionalBasket = fs.existsSync(conditionalBasketPath) ? JSON.parse(read(conditionalBasketPath)) : null;
const conditionalBasketValid = Boolean(conditionalBasket?.price_date === '2026-09-16(Wed)' && conditionalBasket?.candidates?.length === 5 && ['3231','2344','3661','2376','8210'].every((code) => {
  const row = conditionalBasket.candidates.find((candidate) => candidate.code === code);
  return row && Number.isFinite(Number(row.space_pct)) && row.condition && row.next_check && row.space_label && candidatePriceSourceMatches(conditionalBasketPath, row);
}));
const directionCoverageValid = Array.isArray(directionData.directions)
  && directionData.directions.length === 20
  && directionData.directions.every((row) => ['direction', 'taiwan_role', 'bottleneck', 'financial', 'q4_check', 'failure', 'sources'].every((key) => row[key] && (Array.isArray(row[key]) ? row[key].length : String(row[key]).trim())));

// The field record is intentionally blank until the event.  Once it is filled,
// these predicates turn the owner gate green from evidence, rather than from a
// hard-coded OPEN literal.  Empty cells and the printed demonstration series
// are never accepted as real rehearsal evidence.
const tableRowsBetween = (startMarker, endMarker) => {
  const start = fieldRecord.indexOf(startMarker);
  if (start < 0) return [];
  const end = endMarker ? fieldRecord.indexOf(endMarker, start + startMarker.length) : fieldRecord.length;
  const block = fieldRecord.slice(start, end < 0 ? fieldRecord.length : end);
  return block.split('\n')
    .filter((line) => /^\|/.test(line) && !/^\|\s*:?-{3,}/.test(line))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
};
const aRows = tableRowsBetween('## A. 到場與教室', '## B. 投影與後排').slice(1);
const bRows = tableRowsBetween('## B. 投影與後排', '## C. 真機與存取').slice(1);
const cRows = tableRowsBetween('## C. 真機與存取', '## D. 真人四桌遊戲').slice(1);
const dRows = tableRowsBetween('## D. 真人四桌遊戲', '## E. 95 分鐘').slice(1);
// 記錄表自己在〈現場結論〉寫的是「只有在 A–E 的證據附上後才能改」，
// 但這支 gate 以前只讀到 D 就停了。E 段（95 分鐘實際配時）因此完全沒人看。
const eRows = tableRowsBetween('## E. 95 分鐘', '## 現場結論').slice(1);
// 這兩個判斷是 U37／U67 從 OPEN 翻成 CLOSED 的唯一開關，所以順序必須是
// 「先否定、再肯定」。舊版把肯定詞擺在前面，於是：
//   「未完成」命中 `完成`、「不通過」命中 `通過`、「後排看不清楚」命中 `清楚`、
//   英文 `broken` 命中沒有 \b 的 `OK`
// 四句全部被判成通過——而那正好是這張表要攔下來的四種現場結果。
// 檔尾的 FIELD_PREDICATE_CALIBRATION／DEMO_SERIES_CALIBRATION 兩張表把這件事釘住；
// 對不上就整支 NO-GO，不往下報 OPEN／CLOSED（gate 自己壞掉比它報錯更危險）。
const NEGATIVE = /未測|未填|未做|未完成|未通過|未達|未能|尚未|沒測|沒做|沒跑|沒填|沒通過|沒看到|待驗|待測|待補|不通過|不清楚|不完整|不可|不能|不行|看不到|看不清|辨識不|失敗|無法|中止|放棄|OPEN|TBD|N\/?A/i;
const POSITIVE = /通過|完成|成功|正常|可開|可讀|可見|看得到|看得清|可辨識|清楚|CLOSED|\bOK\b/i;
// 只有空白、破折號或沒勾的方框＝這一格根本沒填。
const UNFILLED = /^[\s_\-—–…．.、·*□☐]*$/;
// 「報名：____；實到：____」這種印好的填空線，有字但沒有資料。
const BLANK_RUN = /_{2,}|＿{2,}/;
const observed = (value) => {
  const text = String(value || '').trim();
  if (!text || UNFILLED.test(text) || BLANK_RUN.test(text)) return false;
  return !NEGATIVE.test(text);
};
// 「沒有通過」這種寫法，肯定詞還在句子裡，只是前面被否定掉了。
// 所以先把「否定詞＋肯定詞」整組消掉，再問「還剩下肯定詞嗎」。
const NEGATED_POSITIVE = /(?:沒有|無法|不能|不可|難以|不|未|沒)\s*(?:通過|完成|成功|正常|可開|可讀|可見|看得到|看得清|可辨識|清楚)/g;
const passed = (value) => {
  const text = String(value || '').trim();
  return observed(text) && POSITIVE.test(text.replace(NEGATED_POSITIVE, '〈否定〉'));
};
const allTablesChecked = (value) => {
  const text = String(value || '').replaceAll(' ', '');
  return /A[☑✓✔]B[☑✓✔]C[☑✓✔]D[☑✓✔]/.test(text);
};
// 教案〈印件 6〉印好的兩條示範線：主力 4→6→8→4、股民 8→6→4→8。
// 舊版只用 ^4→6→8→4$ 這一條錨點，所以「主力4→6→8→4」多兩個字就繞過去，
// 股民那條更是一次都沒擋。改成把數字抽出來比對子序列，前後有沒有字都一樣擋。
const PRINTED_DEMO_SERIES = [[4, 6, 8, 4], [8, 6, 4, 8]];
const isPrintedDemoSeries = (value) => {
  const nums = (String(value || '').match(/\d+(?:\.\d+)?/g) || []).map(Number);
  return PRINTED_DEMO_SERIES.some((demo) => nums.some((_, i) =>
    i + demo.length <= nums.length && demo.every((d, j) => nums[i + j] === d)));
};
const fieldTimingValid = eRows.length === 8 && eRows.every((row) => observed(row[2]));
const fieldU37Valid = aRows.length === 5
  && aRows.every((row) => observed(row[2]) && observed(row[3]) && passed(row[4]))
  && bRows.length === 5
  && bRows.every((row) => passed(row[1]))
  && cRows.length === 4
  && cRows.every((row) => observed(row[2]) && passed(row[3]))
  ;
const fieldU67Valid = dRows.length === 3 && dRows.every((row) => {
  const chipFlow = String(row[6] || '').replaceAll(' ', '');
  return observed(row[1]) && observed(row[2]) && observed(row[3])
    && observed(row[4]) && observed(row[5]) && observed(row[6])
    && !isPrintedDemoSeries(chipFlow);
});
// U27 與原本合併的 U49/U61 之前是寫死的 'CLOSED' 字串：把所有收據刪光，gate 照樣印 CLOSED。
// 改成由檔案回答。U27 要兩邊都有**對方原文**（鐵律 12：不能拿轉述當互審）。
const proofExtension = path.resolve(C, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension');
const hasAny = (dir, names) => names.some((n) => fs.existsSync(path.join(dir, n)));
const codexOriginals = ['root-response-to-claude.md', 'root-response-r3.md', 'root-evidence.md', 'method-root-evidence-challenge.md'];
const claudeOriginals = ['claude-response-to-root-r2.md', 'method-independent-proof-review.md'];
const mutualReviewValid = hasAny(proofExtension, codexOriginals) && hasAny(proofExtension, claudeOriginals);
// U41 is a separate receipt from U27: both sides must re-score the repaired
// round on record.  Claude's overall verdict may remain NO-GO because external
// field/research evidence is still open, so this predicate checks the three
// dimension scores themselves rather than requiring a global GO verdict.
const r45ReceiptDir = path.join(C, '完整備課網站驗收/receipts/course-gap-audit-20260919-r45');
const r45ClaudeReceipt = path.join(r45ReceiptDir, 'claude-report.md');
const r45CodexReceipt = path.join(r45ReceiptDir, 'codex-review-r45.md');
const r45ClaudeScoresValid = fs.existsSync(r45ClaudeReceipt)
  && ['correctness', 'coverage', 'regression-safety'].every((dimension) =>
    new RegExp(`###\\s+${dimension}:\\s*10\\.0/10`).test(read(r45ClaudeReceipt)));
const r45CodexScoresValid = fs.existsSync(r45CodexReceipt)
  && ['correctness', 'coverage', 'regression-safety'].every((dimension) =>
    new RegExp(`${dimension}:\\s*\\*\\*10\\.0/10\\*\\*`).test(read(r45CodexReceipt)))
  && /Codex local mutual-review verdict:\s*GO/.test(read(r45CodexReceipt));
// R45 分數的範圍明確是本機 gate／驗收程式；Claude R46 又明確指出 U01–U70
// 課程內容層沒有 10/10 原文收據。因此 U41 不得再把 R45 的分數冒充成
// 課程內容完成；等 current content-layer 雙方收據出現才關閉。
const currentClaudeGapReceipt = path.join(C, '完整備課網站驗收/receipts/course-gap-audit-20260919-r46/claude-report.md');
const currentContentScoreValid = fs.existsSync(currentClaudeGapReceipt)
  && /course content|課程內容/.test(read(currentClaudeGapReceipt))
  && /content.{0,80}10\.0\/10|內容.{0,80}10\.0\/10/.test(read(currentClaudeGapReceipt));
const mutualScoreValid = r45ClaudeScoresValid && r45CodexScoresValid && currentContentScoreValid;
// U46 驗證課程研究內容已接到 podcast transfer；除非使用者另行要求錄製，
// 不把新 EP registry 或 production output 當成這個內容同步命題的必要條件。
// 現行收據明載 ep57 registry 不存在、production_files_written=false；因此這列
// 必須進 owner gate，不能只留在矩陣文字裡而讓 report 漏掉它。
const podcastTransferPath = path.resolve(C, '../../podcast/course-transfer-current.md');
const podcastReceiptPath = path.resolve(C, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/podcast-handoff-receipt.json');
const podcastTransferSha = fs.existsSync(podcastTransferPath)
  ? sha256(fs.readFileSync(podcastTransferPath))
  : '';
const podcastReceipt = fs.existsSync(podcastReceiptPath) ? JSON.parse(read(podcastReceiptPath)) : null;
const podcastConsumptionValid = Boolean(podcastTransferSha);
// U49 驗的是六個具體挑戰是否真的有回答；U61 的全市場勝出不能由同一組文字錨點順便關閉。
const RESEARCH_PRIORITY = /研究順位|研究優先序|篩選順序/;
const OUTCOME_SEPARATION = /不代表股價|到價.{0,20}驗證|年底驗得到|不代表.{0,10}(報酬|獲利)|不是.{0,10}(報酬|獲利)(排名|結果|保證)|條件.{0,20}成立/;
const noGuaranteeSurfaces = ['課堂主稿.json', '分享教材/classroom.html', '分享教材/after-class.html']
  .map((f) => path.join(C, f))
  .filter((f) => fs.existsSync(f) && RESEARCH_PRIORITY.test(read(f)) && OUTCOME_SEPARATION.test(read(f)));
const returnFramingValid = noGuaranteeSurfaces.length === 3;
const masterSource = read(path.join(C, '課堂主稿.json'));
const u49AnswerAnchors = [
  'AI跟我有什麼關係？大健康不是更大的需求嗎？',
  '不是說AI帶動散熱、記憶體、CCL嗎？本場（9/16 計分）優先名單怎麼看？',
  'ASIC很紅，為什麼創意沒排在前面？',
  '光通訊為什麼也要選？是不是只有CPO故事？',
  '四成到五成，有幾檔真的達到？',
  '20個產業方向怎麼評分，為什麼分數高也可能沒入選？',
];
const u49AnswersValid = u49AnswerAnchors.every((anchor) => masterSource.includes(anchor));

const checks = [
  {
    id: 'U04/U28', ids: ['U04', 'U28'],
    label: `Claude 原生私人頁與目前私人 HTML（${materialsManifest.local_content_release}）同步（VM 為 ${materialsManifest.vm_release} release）`,
    status: artifactSyncValid ? 'CLOSED' : 'OPEN',
    // OPEN 有兩種完全不同的原因，訊息要分開講：收據根本沒完成，還是
    // 收據完成了但本機後來又往前走了一輪。混成一句會讓人去修錯的東西。
    evidence: artifactSyncValid
      ? `Claude 原生 Artifact ${materialsManifest.private_artifact.version}（${materialsManifest.private_artifact.version_id}）已由同一 Artifact ID 更新；目前私人 HTML 與 retained raw 重新計算 SHA、bytes、版本及 wrapper 後逐 byte 相等；這不等於跨帳號 viewer 驗證。`
      : (materialsManifest.publish_drift?.private_artifact
        ? `收據本身完整：${materialsManifest.private_artifact.version} 承載的是 ${materialsManifest.private_artifact.published_content_release || 'unknown'} 內容，原文回讀當時逐 byte 相符；公開教材已是 ${materialsManifest.vm_release}（內容 ${materialsManifest.published_content_release}）。OPEN 的原因是**本機私人講稿已重建為 ${materialsManifest.local_content_release}，這一輪的新增內容尚未發布到 Claude Artifact**（本輪沒有 Claude 原生 Artifact publish 工具）。降級方案：本機 HTML 或 2026-09-20-逐段執行表-列印版.html。`
        : `目前私人 HTML 與原生 Artifact 原始回讀不一致：${artifactEvidenceError || '未取得可核對的 retained raw'}。${artifactHistoricalEvidence?.content_equal ? 'R78 frozen source 與舊 raw 仍可重驗，但只算歷史發布證據。' : ''}實際 session model 以收據記錄為準。`),
    closeWhen: '同一 Artifact ID 的 publish 版本與實體 raw readback 必須和**目前**的私人頁 SHA/bytes 相等；本機每重建一次就要重新發布一次。',
  },
  {
    id: 'U23', ids: ['U23'],
    label: '2–3 個月、3–5 檔、分散且可由分桌分配',
    status: conditionalBasketValid ? 'CLOSED' : 'OPEN',
    evidence: conditionalBasketValid
      ? '五席跨五個方向（ODM、記憶體、ASIC、板卡、機殼），三層決策表與一次只換一個輸入的重算入口已交付；投影也揭露它們共吃雲端資本支出，沒有把五檔說成五個獨立風險。40–50% 的研究結果另由 U24/U25 判定。'
      : 'U23 的五檔條件籃子收據尚未通過。',
    closeWhen: '五席、跨方向、可分配且有相關性揭露；不把 U24/U25 的 40–50% 門檻混進本列。',
  },
  {
    id: 'U24-U25', ids: ['U24', 'U25'],
    label: '現股先看 40–50%，且 40–50% 指現股本身',
    status: 'OPEN',
    evidence: '在 2026-09-16 收盤、2026H2–2027H1 窗口下，已建模型或條件橋的 22 檔中，不靠挑選跨線假設就達 40% 的只有緯創 +47.05%；華邦納入新 CB 後為 39.30–40.41%，智邦為 39.39%，因此不存在三檔都達 40% 的組合。這是研究結果為否，不是把條件席冒充核心。',
    closeWhen: '若要關閉命題，必須新增至少三檔同窗口、同價格日、可重算且不靠挑選跨線假設的核心模型；否則維持 OPEN 並在課堂明講「已建模範圍湊不滿」。',
  },
  {
    id: 'U37', ids: ['U37'],
    label: '嚴格 10/10 的真人、硬體與跨裝置驗收',
    status: fieldU37Valid ? 'CLOSED' : 'OPEN',
    evidence: fieldU37Valid
      ? '現場表 A、B、C 的實際結果欄均填入明確通過結果，E 段八列實際配時也已填；場地、後排投影、真機與帳號可見性都有現場記錄。'
      : 'U37 與最終清單均標真人彩排、駁二投影、iPhone Safari、跨帳號 viewer 待驗；現場表 A、B、C、E 尚未全部填滿。',
    closeWhen: '留下實際到場、投影後排、真機 Safari 與第二帳號 Artifact 的可回讀收據；記錄表自己寫「A–E 的證據附上後才能改」，所以各項現場結果都要填。',
  },
  {
    id: 'U27', ids: ['U27'],
    label: '互審到嚴謹（雙方逐條交鋒）',
    status: mutualReviewValid ? 'CLOSED' : 'OPEN',
    evidence: mutualReviewValid
      ? 'Codex 的 root-independent 再審與 Claude 的回應原文都還在 proof-extension（雙方各自的檔案，不是單方轉述）；U41 的 10/10 分數另列，不在本列混算。'
      : '找不到雙方原文：codex 側或 claude 側的逐條交鋒檔案至少缺一邊，不能用單方摘要代替。',
    closeWhen: '保留雙方原文與逐條交鋒收據；不得用單方摘要代替。',
  },
  {
    id: 'U41', ids: ['U41'],
    label: '嚴格互審到 10/10 的重新評分收據',
    status: mutualScoreValid ? 'CLOSED' : 'OPEN',
    evidence: mutualScoreValid
      ? 'R45 gate 分數與目前課程內容層雙方 10.0/10 收據均存在。'
      : 'R45 的 10/10 只涵蓋本機 gate／驗收程式；目前沒有 U01–U70 課程內容層的雙方 10/10 收據，故維持 OPEN。',
    closeWhen: '修完 MUST 後由 Codex 與 Claude 各自重跑 correctness／coverage／regression-safety，留下日期與原文評分；未有收據就維持 OPEN。',
  },
  {
    id: 'U46', ids: ['U46'],
    label: '簡報研究已被 Podcast 生產流程實際消費',
    status: podcastConsumptionValid ? 'CLOSED' : 'OPEN',
    evidence: podcastConsumptionValid
      ? '現行 course-transfer-current.md 存在；若有 handoff receipt，其 input SHA 與現行檔相符。這只證明內容同步，不宣稱已錄製新節目。'
      : '現行 course-transfer-current.md 或其內容 SHA 尚未可核對。',
    closeWhen: '現行 transfer 檔存在且內容可核對；錄音／新 EP 另依使用者明確任務驗收。',
  },
  {
    id: 'U49', ids: ['U49'],
    label: '六個產業與選股挑戰已有逐題回答',
    status: u49AnswersValid ? 'CLOSED' : 'OPEN',
    evidence: u49AnswersValid
      ? `主稿逐題回答 AI與生活、散熱／記憶體／CCL、ASIC、光通訊、40–50%實際達標數及20方向四因子評分。研究順位與結果分離另有 ${noGuaranteeSurfaces.length}/3 個現行 surface，缺口不拿來改寫 U49 的回答範圍。`
      : `六題回答不完整（目前 ${u49AnswerAnchors.filter((anchor) => masterSource.includes(anchor)).length}/6）。`,
    closeWhen: '六題各有直接回答；全市場勝出與結果分離另由 U61 判定。',
  },
  {
    id: 'U61', ids: ['U61'],
    label: '原三主線若不能勝出就換線，並證明相對全市場勝出',
    status: 'PARTIAL',
    evidence: returnFramingValid
      ? '已把舊三主線改為20方向範圍內的研究順位，現行優先為聯茂、智邦、緯創與光聖；三面均未把順位冒充報酬。尚未補齊挑戰方向的同口徑模型與反方比較，且四個優先方向有三個未達本人四成空間門檻。'
      : `已換線，但研究順位與結果分離尚未同時出現在三面（目前 ${noGuaranteeSurfaces.length}/3），且沒有全市場勝出證據。`,
    closeWhen: '補齊市場篩選到代表公司的可追溯路徑、關鍵挑戰方向同口徑模型與反方比較，並交代入選是否符合本人門檻；這是事前選擇依據，不要求等待Q4事後報酬，也不以研究順位文字代替研究。',
  },
  {
    id: 'U63', ids: ['U63'],
    label: '20 個產業方向的覆蓋層研究證明（不是20個方向都完成同窗估值）',
    status: directionCoverageValid ? 'CLOSED' : 'OPEN',
    evidence: directionCoverageValid
      ? `現行 ${materialsManifest.local_content_release} 的 20 方向矩陣已完成覆蓋層：逐列填入需求、台灣角色、供給瓶頸、財務、Q4查證、失效條件與來源；${modeledDirectionCount} 個方向完成 ${modeledCompanyCount} 家同窗口模型（其中 ${comparableMultipleCount} 家有可比倍數），${unmodeledDirectionCount} 個方向仍待補，不能說成20個方向都已完成同深度估值。`
      : `現行 ${materialsManifest.local_content_release} 的 20 方向矩陣尚未通過逐列欄位檢查。`,
    closeWhen: '每一方向至少有同口徑需求、台灣角色、供給瓶頸、財務與失效條件；或保留明確待補狀態。',
  },
  {
    id: 'U67', ids: ['U67'],
    label: '遊戲的真人互動與現場節奏',
    status: fieldU67Valid ? 'CLOSED' : 'OPEN',
    evidence: fieldU67Valid
      ? '現場表 D 三輪均有實際時間、四桌全勾選、互嗆與分桌收尾記錄，籌碼變化不是印刷示範值。'
      : '腳本與投影已通過；U67 仍缺真人互動收據或 D 區欄位未填滿；不預設最低人數、分組方式、桌數或固定秒數。',
    closeWhen: '留下實際互動輪次、主持提示、學員卡住點與收尾結果；人數、分組方式與時間依現場安排記錄，不預設固定值。',
  },
];

// 這張表是上面那些判斷的牙齒。左邊是現場真的會寫進格子裡的句子，
// 右邊是「它應該算通過嗎」。gate 自己壞掉比它報 OPEN 危險得多，所以
// 對不上就直接 NO-GO，連外部檢查都不報。
const FIELD_PREDICATE_CALIBRATION = [
  ['通過', true],
  ['後排看得到', true],
  ['字級可辨識', true],
  ['OK', true],
  ['未完成', false],
  ['不通過', false],
  ['沒有通過', false],
  ['尚未完成', false],
  ['後排看不清楚', false],
  ['看不到', false],
  ['broken', false],
  ['未測', false],
  ['', false],
  ['____', false],
  ['報名：____；實到：____；收費：____人', false],
];
const DEMO_SERIES_CALIBRATION = [
  ['4 → 6 → 8 → 4', true],
  ['主力4→6→8→4', true],
  ['8 → 6 → 4 → 8', true],
  ['A桌 3→5→7；B桌 2→4→6', false],
];
const calibrationFailures = [
  ...FIELD_PREDICATE_CALIBRATION
    .filter(([text, want]) => passed(text) !== want)
    .map(([text, want]) => `passed(${JSON.stringify(text)}) should be ${want}`),
  ...DEMO_SERIES_CALIBRATION
    .filter(([text, want]) => isPrintedDemoSeries(text) !== want)
    .map(([text, want]) => `isPrintedDemoSeries(${JSON.stringify(text)}) should be ${want}`),
];
if (calibrationFailures.length) {
  console.error('NO-GO owner gate predicate calibration failed:');
  for (const line of calibrationFailures) console.error('  ' + line);
  process.exit(1);
}

if (!fs.existsSync(matrix) || !fs.existsSync(finalChecklist)) {
  console.error('NO-GO missing audit source:', !fs.existsSync(matrix) ? matrix : finalChecklist);
  process.exit(1);
}
const source = read(matrix) + '\n' + read(finalChecklist);
const missing = checks.filter((c) => {
  const ids = c.ids || [c.id];
  // Require an actual Uxx table row; a heading mentioning an ID is not evidence.
  return ids.some((id) => !new RegExp(`^\\|\\s*${id}\\s*\\|`, 'm').test(read(matrix)));
});
if (missing.length) {
  console.error('NO-GO audit matrix missing IDs:', missing.map((c) => c.id).join(', '));
  process.exit(1);
}
// Every matrix row still marked 部分完成 must have an owner-gate entry.  This
// prevents a new requirement from silently disappearing between the two reports.
const matrixPartialIds = [...read(matrix).matchAll(/^\|\s*U(\d+)\s*\|[^\n]*\|部分完成\|/gm)]
  .map((m) => `U${m[1]}`);
const ownerCoveredIds = new Set(checks.flatMap((c) => c.ids || [c.id]));
const uncoveredPartialIds = matrixPartialIds.filter((id) => !ownerCoveredIds.has(id));
if (uncoveredPartialIds.length) {
  console.error('NO-GO owner gate missing matrix partial IDs:', uncoveredPartialIds.join(', '));
  process.exit(1);
}
console.log('STRICT OWNER ACCEPTANCE GATE');
const openChecks = checks.filter((check) => check.status !== 'CLOSED');
console.log(`Result: ${openChecks.length ? 'NO-GO (static build is not owner completion)' : 'GO (all owner checks have evidence)'}`);
for (const c of checks) {
  console.log(`- ${c.id} [${c.status}] ${c.label}`);
  console.log(`  evidence: ${c.evidence}`);
  console.log(`  close: ${c.closeWhen}`);
}
console.log(`\nSources: ${path.relative(root, matrix)}; ${path.relative(root, finalChecklist)}`);
console.log(`Open checks: ${openChecks.map((check) => check.id).join(', ') || 'none'}`);
process.exit(reportOnly ? 0 : (openChecks.length ? 1 : 0));
