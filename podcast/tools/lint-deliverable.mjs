#!/usr/bin/env node
// 交付物共用 linter（2026-07-22 立·backlog 兌現）：禁句/全名/日期星期/免責次數/比喻禁用表/LLM 字樣，fail-closed。
// 用法：node tools/lint-deliverable.mjs <file...> [--profile podcast|card|report] [--allow 詞1,詞2]
// 任一命中 exit 1；--allow 只放行「比喻禁用表」類（其餘規則不可放行）。

import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const voiceProfilePath = path.join(toolsDir, '..', 'voice-profile-奎叔.md');

const args = process.argv.slice(2);
const files = [];
let profile = 'podcast';
const allow = new Set();
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--profile') profile = args[++i];
  else if (args[i] === '--allow') args[++i].split(',').forEach((t) => allow.add(t.trim()));
  else files.push(args[i]);
}
if (!files.length) {
  console.error('用法：node tools/lint-deliverable.mjs <file...> [--profile podcast|card|report] [--allow 詞,詞]');
  process.exit(2);
}

// 比喻禁用表：動態讀 voice-profile §8（單一權威源，不在本檔硬編）
//
// 為什麼要保留 ownerEp（2026-07-30）：PLAYBOOK §7.5 規定本集主比喻「錄完才回寫」進 §8。
// 但回寫之後，本集自己的稿就永遠會被判「舊比喻」——EP41 回寫「整條街跳電」後
// check-all 由 18/18 掉成 17/18，而那兩行正是它自己首用的地方。
// 結果是「照規矩回寫」與「gate 全綠」互斥，操作者只能二選一，
// 而先前的處置是「延後回寫」——延到最後就是忘記（EP39／EP40 的主比喻至今沒進表）。
// 修法：記住每個詞是哪一集首用，lint 該集自己的檔時跳過自己的詞。
// 對「下一集不准重用」的效力零影響，那才是這張表的目的。
function loadBannedMetaphors() {
  const text = readFileSync(voiceProfilePath, 'utf8');
  const line = text.split('\n').find((l) => l.includes('已用過禁用表'));
  if (!line) throw new Error('voice-profile 找不到「已用過禁用表」行——§8 被改動，linter 需同步');
  const list = line.split(':').slice(1).join(':');
  return list
    .split('·')
    .flatMap((item) => {
      // (EP38 用) 這種標記可能掛在該項最後一個子詞上，先抽出來再清括號。
      const owner = item.match(/\(EP(\d+)[^)]*\)/i);
      const ownerEp = owner ? Number(owner[1]) : null;
      return item
        .replace(/\([^)]*\)/g, '')
        .trim()
        .split('/')
        .map((t) => ({ term: t.trim(), ownerEp }));
    })
    .filter((e) => e.term.length >= 2);
}

// 中英兩種星期都是合法輸出。依據 card-format-system.md §E.1（2026-07-17 LOCK）：
// `(Thu)`／`(Fri)`／`星期四` 三種都列為合法，LOCK 管的是「程式算出來 vs 手打」，不是語系。
//
// 2026-07-30 三方定案（Claude/Codex/Qwen 獨立同意）：這支收雙格式，不改測試去遷就
// 一度只收 ASCII 的實作——那等於用測試合法化 regression，後果是所有歷史中文星期卡永久判紅，
// 操作者很快就學會忽略這關。
//
// EPISODE-PLAYBOOK.md §8.1 目前記的是「兩支 gate 互斥」的舊狀態（`verify-weekly-scorecard`
// 要中文、`card-qa-base` 只認英文），真修法列為待排。本次先把 lint 這側收成雙格式；
// §8.1 與 card-qa-base 那側不在本次範圍。
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];
// 回傳星期序號；日期本身不存在（2026-02-31）回 null。
// Date.UTC 會把 2/31 正規化成 3/3，正規化後的星期還可能剛好對——那就變成
// 「假日期配對的星期」靜默通過。必須 round-trip 比對年月日。
const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
// 「看起來想寫星期、但格式不合法」的後綴。
// 為什麼要另外抓：合法後綴串用 `*` 只吃得下**連續的合法後綴**，
// `2026-07-28(Tue)(Tu)` 這種「前面對、後面壞」的第二個會被整個忽略而 exit 0。
// 一般註記（`（更新）`、`(draft)`）不算——把所有括號都當錯會製造誤報，誤報跟漏報一樣殺 gate。
function malformedWeekdayTag(rest) {
  // 中文：字首是 星期／週／禮拜，**而且**緊接著是星期字（或什麼都沒有＝`（星期）`）。
  // 只看字首會誤殺 `（週報）`、`（週期）`；不收「禮拜」則抓不到 `（禮拜二）`
  //（ep32/research.md 真的有 `2026-06-26（禮拜五…）`）。
  const zh = rest.match(/^（(?:星期|週|禮拜)(?:[日一二三四五六][^）]*)?）/);
  if (zh) return zh[0];
  // 英文：內容必須是某個星期全名的前綴（≥2 字母）。
  // 不能用「以三字母縮寫開頭」——那會把 `(Satellite)`、`(Monthly)` 判成星期。
  const en = rest.match(/^\(([A-Za-z]{2,})\)/);
  if (en) {
    const w = en[1].toLowerCase();
    if (WEEKDAY_NAMES.some((n) => n.startsWith(w))) return en[0];
  }
  return null;
}

function weekdayIndex(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.getUTCDay();
}

const banned = loadBannedMetaphors().filter((e) => !allow.has(e.term));
const findings = [];
let disclaimerTotal = 0;

for (const file of files) {
  // 從路徑推集號（ep39/draft.md → 39）。推不出來就當最新集，所有規則都跑。
  const epMatch = file.match(/\bep(\d+)\b/i);
  const episodeNo = epMatch ? Number(epMatch[1]) : null;
  const lines = readFileSync(file, 'utf8').split('\n');
  let ignoring = false;
  lines.forEach((line, idx) => {
    // 內部註記區（不進口播/不渲染的 header）：<!-- lint-ignore-start --> ... <!-- lint-ignore-end -->
    if (line.includes('lint-ignore-start')) { ignoring = true; return; }
    if (line.includes('lint-ignore-end')) { ignoring = false; return; }
    if (ignoring) return;
    const at = (rule, detail) => findings.push(`${file}:${idx + 1}: [${rule}] ${detail}`);

    // 1. LLM 痕跡（公開成品零容忍；內部底稿不該用本 linter）
    // 「第三方」是正常財經用詞（第三方報價／第三方數列），裸 /三方/ 會誤報。
    // 誤報跟漏報一樣會讓人學會忽略 gate（2026-07-30 EP42 圖卡踩到）。
    const llm = line.match(/Codex|Qwen|GLM|LLM|(?<!第)三方|雙簽|sign-off|對抗審查/);
    if (llm) at('LLM痕跡', llm[0]);

    // 2. 尺量詞禁令（「估值三把尺」IP 專名放行）
    const chi = line.replace(/估值三把尺/g, '');
    const ruler = chi.match(/[一二三四五六七八九十兩\d]+把尺|檢查尺|這把尺/);
    if (ruler) at('尺量詞', ruler[0]);

    // 3. 說教/讀心/舊禁句
    const preach = line.match(/誠實地圖|先講結論|四種賭法|我知道你.{0,6}想/);
    if (preach) at('禁句', preach[0]);

    // 4. 破折號（奎叔 voice 禁 ——）
    if (line.includes('——')) at('破折號', '——');

    // 5. 個股全名（台積→台積電；代號同列除外）
    const tsmc = line.match(/台積(?![電體])/);
    if (tsmc) at('全名', '「台積」須作「台積電」（voice §9.1）');

    // 6. 完整日期必帶星期，且星期要算對
    // 只掃顯示文字：HTML 標籤內的屬性（data-source="…-2026-07-28-data.json" 這類檔名）
    // 不是給人看的日期標籤，掃了每張圖卡都會誤報，gate 很快就會被繞過。
    const shown = line.replace(/<[^>]*>/g, ' ');
    // 中文的「星期」前綴可有可無——舊卡有 `（二）`，新卡是 `（星期二）`，兩種都合法。
    // 後綴用 `*` 吃完整串：只驗第一個的話，`2026-07-28（星期二）(Wed)` 這種
    // 「前面對、後面再掛一個錯的」會靜默通過。
    // 英文只認七個真正的縮寫。用 `[A-Za-z]{3}` 的話，台股文案常見的
    // `(ADR)`、`(ETF)`、`(YoY)`、`(QoQ)`、`(UTC)` 全會被吃成星期後綴而誤報。
    const SUFFIX = String.raw`\((?:${WEEKDAYS_EN.join('|')})\)|（(?:星期)?[日一二三四五六]）`;
    const dateRe = new RegExp(String.raw`(\d{4}-\d{2}-\d{2})((?:${SUFFIX})*)`, 'gi');
    let m;
    while ((m = dateRe.exec(shown)) !== null) {
      const inUrl = /https?:\/\/\S*$/.test(shown.slice(0, m.index));
      if (inUrl) continue;
      const idx = weekdayIndex(m[1]);
      if (idx === null) {
        at('日期', `${m[1]} 不是有效日期`);
        continue;
      }
      const tags = m[2].match(new RegExp(SUFFIX, 'gi')) || [];
      // 先看緊接在後面的是不是「壞掉的星期後綴」。它可能出現在完全沒有合法後綴時
      // （`2026-07-28(Tu)`），也可能出現在合法後綴之後（`2026-07-28(Tue)(Tu)`）。
      // 報「格式錯」不報「缺星期」——後者會叫操作者去「加」一個他其實已經寫了的東西。
      const malformed = malformedWeekdayTag(shown.slice(dateRe.lastIndex));
      if (malformed) {
        at('日期', `${m[1]} 星期後綴格式錯（${malformed}）`);
        continue;
      }
      if (tags.length === 0) {
        at('日期', `${m[1]} 缺星期（(Ddd) 或（星期X）都可以）`);
        continue;
      }
      if (tags.length > 1) {
        at('日期', `${m[1]} 掛了 ${tags.length} 個星期後綴（${tags.join('')}）`);
        continue;
      }
      const tag = tags[0];
      if (tag.startsWith('(')) {
        // 大小寫不拘：§E.1 的教訓就是同一份卡出現 `(Wed)` 與 `(WED)` 兩套
        const en = tag.slice(1, -1);
        if (en.toLowerCase() !== WEEKDAYS_EN[idx].toLowerCase()) {
          at('日期', `${m[1]} 標(${en})實為(${WEEKDAYS_EN[idx]})`);
        }
      } else {
        const zh = tag.replace(/[（）]|星期/g, '');
        if (zh !== WEEKDAYS_ZH[idx]) {
          at('日期', `${m[1]} 標（${zh}）實為（${WEEKDAYS_ZH[idx]}）`);
        }
      }
    }

    // 7. 命令句速檢（voice §9 不命令）
    const cmd = line.match(/你該[買賣進出]|你們該|你必須|請大家[買賣]/);
    if (cmd) at('命令句', cmd[0]);

    // 8. 比喻禁用表（動態自 voice-profile §8；--allow 可個案放行）
    for (const { term, ownerEp } of banned) {
      // 首用集不判自己（見 loadBannedMetaphors 的說明）；推不出集號時一律照判。
      if (ownerEp !== null && episodeNo === ownerEp) continue;
      if (line.includes(term)) at('舊比喻', term);
    }


    // ---- 以下規則有生效集數（sinceEp）------------------------------------
    // 為什麼要 sinceEp：規則 10-14 是 2026-07-26 依用戶回饋新增的（防衛性 AI 文案、造作詞）。
    // 回頭判 EP39 之前的稿子紅，等於用今天的規則罰昨天的人——而且會讓 gate 每次都紅，
    // 訓練操作者忽略它。歷史集數的違規是紀錄不是待修項。
    // 新增規則時：標上你加規則那一集的集號，不要讓它回溯。
    const SINCE_NEW_VOICE_RULES = 40;
    const ruleActive = (sinceEp) => episodeNo === null || episodeNo >= sinceEp;

    // 10. §13.5B 框架開場詞（先宣告「我要講了」再講內容）
    if (ruleActive(SINCE_NEW_VOICE_RULES)) {
    const frame = line.match(/醜話講在前面|先講清楚|講在前面|一句話版本|坦白講|老實說|說實話|先說結論/);
    if (frame) at('§13.5B框架開場', frame[0]);

    // 11. §13.5F 自我表態句（宣告自己誠實／客觀／不遮）
    // 「全部攤開來對」是口語動作不是自我表態；「照實講 X」後面接具體內容也是敘事
    const selfPraise = line.match(/沒有我的意見|數字自己講話|不硬湊|說對說錯都照講|失準.{0,3}不遮|誠實計分|我很誠實|絕不(?:遮|藏)/);
    if (selfPraise) at('§13.5F自我表態', selfPraise[0]);

    // 12. §13.5F 解釋性導語（告訴讀者這張卡／這段在幹嘛）
    if (profile === 'card') {
      const meta = line.match(/以圖卡為準[：:]|本頁只(?:報|講)|這頁是我怎麼看|前一頁是|翻下一頁|以下(?:逐一|逐條)/);
      if (meta) at('§13.5F解釋導語', meta[0]);
    }

    // 13. 顏色當名詞（EP40 用戶連抓兩次）
    // 卡面禁；口播稿允許（口語有停頓，讀起來不彆扭）
    if (profile === 'card') {
      const colorNoun = line.match(/[週日月]線?的紅|指數的紅|收紅的背後|紅的背後|的紅是/);
      if (colorNoun) at('顏色當名詞', colorNoun[0]);
    }

    // 14. 造作動詞／文青詞（EP40 實例）
    const fancy = line.match(/換位|退溫|升溫(?!器)|發酵中|醞釀中|蓄勢待發/);
    if (fancy) at('造作詞', fancy[0]);
    }  // ← ruleActive(SINCE_NEW_VOICE_RULES) 區塊結束

    disclaimerTotal += (line.match(/非投資建議/g) || []).length;
  });
}

// 9. 免責次數（profile 級規則）
if (profile === 'podcast') {
  if (disclaimerTotal === 0) findings.push(`(全檔): [免責] 口播稿缺「非投資建議」收尾`);
  if (disclaimerTotal > 1) findings.push(`(全檔): [免責] 「非投資建議」出現 ${disclaimerTotal} 次——收尾一次即可（voice §13 少防衛）`);
} else if (profile === 'card') {
  if (disclaimerTotal === 0) findings.push(`(全檔): [免責] 圖卡缺「非投資建議」標示`);
}
// report profile：頁尾逐頁免責屬版型，不計次。

if (findings.length) {
  console.error(findings.join('\n'));
  console.error(`\nFAIL：${findings.length} 項（profile=${profile}·比喻表 ${banned.length} 詞動態載入）`);
  process.exit(1);
}
console.log(`PASS：0 項（profile=${profile}·檔數 ${files.length}·比喻表 ${banned.length} 詞）`);
