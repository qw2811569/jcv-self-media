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

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function weekdayOf(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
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
    const llm = line.match(/Codex|Qwen|GLM|LLM|三方|雙簽|sign-off|對抗審查/);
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
    const dateRe = /(\d{4}-\d{2}-\d{2})(?:\(([A-Za-z]{3})\))?/g;
    let m;
    while ((m = dateRe.exec(shown)) !== null) {
      const inUrl = /https?:\/\/\S*$/.test(shown.slice(0, m.index));
      if (inUrl) continue;
      if (!m[2]) at('日期', `${m[1]} 缺(Ddd)`);
      else if (m[2] !== weekdayOf(m[1])) at('日期', `${m[1]} 標(${m[2]})實為(${weekdayOf(m[1])})`);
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
