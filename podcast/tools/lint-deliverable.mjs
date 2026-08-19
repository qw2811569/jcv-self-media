#!/usr/bin/env node
// 交付物共用 linter（2026-07-22 立·backlog 兌現）：禁句/全名/日期星期/免責次數/比喻禁用表/LLM 字樣，fail-closed。
// 用法：node tools/lint-deliverable.mjs <file...> [--profile podcast|card|report] [--allow 詞1,詞2]
// 任一 BLOCK finding exit 1；明列為 report-only 的 WARN 不改 exit。
// --allow 只放行「比喻禁用表」類（其餘 BLOCK 規則不可放行）。

import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { episodeRootFor, extractHtmlTextNodes, scanHtml } from './scan-entity-first.mjs';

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

// 非口播段落標題表：動態讀 voice-profile §8.6（單一權威源，同 loadBannedMetaphors 的形狀）。
// 未選中的標題候選／短影音候選不會被連播，跟正文串成同一個 200 字窗就是假紅
// （EP35：draft.md:11 是標題候選 #2、:20 才是正文首句，normalized 距 59）。
// 表上沒有的標題一律當正文——不給任意 heading 當逃生門。
function loadNonBroadcastHeadings() {
  const text = readFileSync(voiceProfilePath, 'utf8');
  const line = text.split('\n').find((l) => l.includes('非口播標題:'));
  if (!line) throw new Error('voice-profile 找不到「非口播標題:」行——§8.6 被改動，linter 需同步');
  return line
    .split('非口播標題:')[1]
    .split('·')
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

// FAN-STACK 的翻案族錨點。省字版同時收全形與 ASCII comma（EP31 全文用 ASCII 標點，
// 只收全形會讓 :53→:55 那對整個消失）；X/Y thesis 的終止詞要收「盤面」，
// 否則 ep41/draft.md:32「表面上大家都在等聯準會，盤面演的是…」不命中。
const FAN_RE =
  /不是[^。！？]{1,30}而是|不是[^。！？]{1,20}[，,]是|並非[^。！？]{1,30}而是|與其說|(?:表面|看似|你以為)[^。！？]{1,40}(?:其實|實際(?:上)?|實則|盤面)/g;
const FAN_WINDOW = 200; // inclusive：相距剛好 200 仍 fail（EP31:53→55 是壓線真例）
const SINCE_FAN_STACK = 47; // 落地後第一集；不得沿用 SINCE_NEW_VOICE_RULES = 40

// ---- 2026-08-17 human-writing 整合輪（Brief B；三方八輪對抗後定案）-----------------
// 裁決表與校準證據：podcast/gates/NO-DIRECTIVE-closure.md ＋ .tmp impl-B 報告。
// 同批提議的四條詞形禁令裡，#2 三項排比／#4 名詞化／#8 洞察路標經 ep31-46 全語料
// 校準後**不做**（#2 三種形狀的命中全是合法內容枚舉；#4/#8 寬形狀命中為零）。
// 進 runner 的只有兩條：§13.5B 句首「說白了／說穿了」與 NO-DIRECTIVE (a) 勸導族。
const SINCE_HUMAN_WRITING_RULES = 47; // 落地後第一集；不得沿用 SINCE_NEW_VOICE_RULES = 40
// NO-DIRECTIVE (a) 勸導族：exact phrase，**永不豁免**（不套任何 retro／引述邏輯——
// R8 定案：(b)(c) 分支退役走 VOICE-05，(a) 是唯一留下的 hard gate）。
const DIRECTIVE_A_RE = /不建議大家|不建議你們|希望大家不要|希望大家少|希望大家別|勸大家不要|勸大家別|建議大家不要|建議大家別|建議你們不要|建議你們別/;
// 逐字稿／SRT＝忠實紀錄面：語氣／標點／防衛詞等風格規則不適用（對忠實紀錄套風格
// 規則只會產生修不掉的紅燈，或逼人改寫紀錄）。它們只跑 NO-DIRECTIVE——
// 命令句是 speech-act 禁令，任何載體都禁，而 EP42 的四處事故句全在逐字稿不在 draft。
const isTranscriptSurface = (file) =>
  /\.srt$/i.test(file) || (/逐字稿/.test(path.basename(file)) && /\.(?:md|txt)$/.test(file));

// 距離口徑：normalized visible text。所有 Unicode 空白與 Markdown syntax 在計數前移除。
// EP31:53→55 是壓線案——兩個 match 之間有 12 個 `*`（6 組 `**` bold delimiter），
// 保留 marker 距離會變 212 而錯翻 PASS。這個 fixture 進測試就是為了釘住這條。
function normalizeForDistance(text) {
  return text
    .replace(/`{1,3}[^`]*`{1,3}/g, '') // inline code
    .replace(/\*{1,3}|_{1,3}|~~|>{1,}|#{1,6}\s|\[|\]|\(|\)/g, '')
    .replace(/\s+/gu, '');
}

// 把稿切成 delivery unit：正文是一個連續 unit（`##` 換段不 reset——EP42:157→161 隔兩個
// Markdown paragraph 仍算同一 unit），非口播段落各自獨立且不與正文配對，
// 其中編號清單的每一項再各自成 unit（兩個標題候選不得互相配對）。
function splitDeliveryUnits(rawLines, nonBroadcast) {
  const units = [];
  let body = [];
  let inNonBroadcast = false;
  let candidate = null;
  const pushCandidate = () => {
    if (candidate && candidate.trim()) units.push(candidate);
    candidate = null;
  };
  for (const line of rawLines) {
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      pushCandidate();
      inNonBroadcast = nonBroadcast.some((h) => heading[1].includes(h));
      continue;
    }
    if (!inNonBroadcast) {
      body.push(line);
      continue;
    }
    // 非口播區：編號／項目符號起一個新 unit，其餘行接到目前 unit
    if (/^\s*(?:\d+[.)]|[-*])\s/.test(line)) {
      pushCandidate();
      candidate = line;
    } else if (candidate !== null) {
      candidate += '\n' + line;
    }
  }
  pushCandidate();
  units.unshift(body.join('\n'));
  return units;
}

const nonBroadcastHeadings = loadNonBroadcastHeadings();
const banned = loadBannedMetaphors().filter((e) => !allow.has(e.term));
const findings = [];
let disclaimerTotal = 0;
// 有沒有任何「錄前交付面」（draft／title／卡／報）被掃。逐字稿單獨送進來時
//（check-all 的逐字稿 lint 就是單獨送），免責次數規則不該適用——
// 逐字稿是 ASR 紀錄，「非投資建議」有沒有被念出來不是這份檔的責任。
let primarySurfaceSeen = false;

for (const file of files) {
  // 忠實紀錄面（逐字稿／SRT）不走逐行風格規則；NO-DIRECTIVE 在專屬段落用
  // utterance 重建掃它（見 9.6）。
  if (isTranscriptSurface(file)) continue;
  primarySurfaceSeen = true;
  // 從路徑推集號（ep39/draft.md → 39）。推不出來就當最新集，所有規則都跑。
  const epMatch = file.match(/\bep(\d+)\b/i);
  const episodeNo = epMatch ? Number(epMatch[1]) : null;
  const lines = readFileSync(file, 'utf8').split('\n');
  let ignoring = false;
  // Markdown 稿的 HTML 註解區塊＝內部 metadata（資料底、gate 指令、裁定摘要），
  // 不會被念出來也不會被渲染。對它套語氣規則是誤報，而誤報跟漏報一樣會讓人學會
  // 忽略 gate（2026-07-30 EP42 圖卡踩過一次）。卡片 HTML 不套此邏輯——
  // 卡的 <!-- --> 是版面註解，本來就不該有口播文案。
  const skipHtmlComments = profile !== 'card';
  let inComment = false;
  lines.forEach((line, idx) => {
    // 內部註記區（不進口播/不渲染的 header）：<!-- lint-ignore-start --> ... <!-- lint-ignore-end -->
    if (line.includes('lint-ignore-start')) { ignoring = true; return; }
    if (line.includes('lint-ignore-end')) { ignoring = false; return; }
    if (ignoring) return;
    if (skipHtmlComments) {
      const opened = line.includes('<!--');
      const closed = line.includes('-->');
      if (inComment) { if (closed) inComment = false; return; }
      if (opened && !closed) { inComment = true; return; }
      if (opened && closed) return;            // 單行註解整行跳過
    }
    const at = (rule, detail) => findings.push(`${file}:${idx + 1}: [${rule}] ${detail}`);

    // 1. LLM 痕跡（公開成品零容忍；內部底稿不該用本 linter）
    // 「第三方」是正常財經用詞（第三方報價／第三方數列），裸 /三方/ 會誤報。
    // 誤報跟漏報一樣會讓人學會忽略 gate（2026-07-30 EP42 圖卡踩到）。
    const llm = line.match(/Codex|Qwen|GLM|LLM|(?<!第)三方|雙簽|sign-off|對抗審查/);
    if (llm) at('LLM痕跡', llm[0]);

    // 2. 尺量詞禁令
    //
    // 2026-08-18 用戶：「尺這個詞就是 ai 會創的詞」「估值三把尺保留，往後不要再用就好，
    // 已發布的就不用管了」。
    //
    // 所以 IP 例外從「永久放行」收成「只給舊集」：EP47 起連「估值三把尺」本身也擋。
    // 已出貨的 61 處（EP42 圖卡、EP45 逐字稿與 Notion 上架文案…）不追改——
    // 他已經念出去了，改名等於讓聽眾對不上。
    const rulerExempt = episodeNo !== null && episodeNo < SINCE_HUMAN_WRITING_RULES;
    const chi = rulerExempt ? line.replace(/估值三把尺/g, '') : line;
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

    // 9.9 過程宣告（voice §13.5H · 2026-08-18 用戶點名「開獎的精神就一條，這就很 ai 啊」）
    //
    // 這類句子宣告「我接下來要用什麼態度／方法講」，而不是講內容。
    // 跟規則 10 的框架開場詞同族但更廣：10 抓的是開場的「我要講了」，
    // 這條抓的是段中任何位置的「我要用什麼方法／精神講」。
    //
    // 校準（ep31-46 全稿面）：命中 7 處／5 集；**逐字稿命中 0**。
    // 這些句子只存在於我們寫的稿裡，他一次都沒念過——零誤報是結構性的，
    // 他不講的東西不可能誤傷他的語氣。
    //
    // 實例驅動、不做通用偵測器（同 KNOWN_UNREADABLE 的形狀，lint:302-305 已裁）。
    // 七處出處：ep31:33 我先把口徑講清楚 · ep36:31 開獎的精神就一條 ·
    // ep36:81 我先把核心結論用四個數字擺出來 · ep37:17 我先把這三天發生的事講清楚 ·
    // ep38 口播稿:14 我先把話講清楚＋免得大家傳錯 · ep38:82 口徑先講
    if (ruleActive(SINCE_HUMAN_WRITING_RULES)) {
      const meta = line.match(
        /的精神就[一二三四五六七八九十\d]|精神就一條|我先把[^。\n]{0,12}(?:擺出來|講清楚|列出來)|免得(?:大家)?傳錯|口徑先講|先把話講清楚/,
      );
      if (meta) at('過程宣告', `${meta[0]} — 態度用結果句講，不宣告要怎麼講（voice §13.5H）`);
    }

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
      const meta = line.match(/以圖卡為準[：:]|本頁只(?:報|講)|這頁是我怎麼看|前一頁是|翻下一頁|以下(?:逐一|逐條)|怎麼讀[？?]|這張(?:卡)?(?:要|在)看|先看這裡/);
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

    // 14b. §13.5A 說教收束句（上帝視角宣告「我要幫你整理」）
    // 原本只擋「誠實地圖」一個實例，族譜本體沒接。2026-08-04 補齊。
    const sermon = line.match(/把[^，。]{0,14}(?:拆|織|收|串)成一(?:張|份|條)[^，。]{0,6}(?:地圖|圖|表)|一次(?:講清楚|看懂|說完|搞懂|弄懂)|帶你(?:看懂|走一遍|拆解)/);
    if (sermon) at('§13.5A說教收束', sermon[0]);

    // 15. §13.5G 方法論解釋（2026-08-01 用戶當場退回 EP42 卡面）
    // 用戶原話：「這個不用寫，沒人在意，大家只在意結果，別老是解釋過程！」
    // 規則的**結論**可以講（「中＝說對」），規則的**推導**不行。
    // 這些東西的家是 research.md 與 scoring-population.json 的 _rulings。
    const howItWorks = line.match(
      /那格的尺|尺量錯|量錯了東西|這次改法|改判法|判法[:：]|警語就算應驗|平手帶|勸退尺|outperform\s*尺|兩段尺|判定次序|契約原子|invalidation|@\d+\s*尺|沿用來的/
    );
    if (howItWorks) at('§13.5G方法論解釋', howItWorks[0]);

    // 16. §4.1 人稱：講自己的判斷／成績／認錯時一律「我」（2026-08-01 用戶收窄）
    // 「我們來看下一張」這種共同推演引導語仍可用，所以只抓「我們 ＋ 判斷動詞」。
    const weJudge = line.match(/我們(?:卻|才|就|都|本來|當初|上次|上週|這週|一直)?(?:說|判|看成|以為|漏看|點名|叫大家|認為|抓到|錯過)/);
    if (weJudge) at('§4.1人稱', `${weJudge[0]} — 判斷是誰下的就是誰扛，改「我」`);

    // ---- 2026-08-17 human-writing 整合輪新增（sinceEp=47）--------------------
    if (ruleActive(SINCE_HUMAN_WRITING_RULES)) {
      // 17. NO-DIRECTIVE (a) 勸導族（voice §9 不命令 · R8 定案唯一的 hard 分支）
      // 錄前交付面（draft／title／卡／報）逐行掃；逐字稿／SRT 在 9.6 用 utterance 重建掃。
      // **永不豁免**：不接任何 retro／引述邏輯——「我說建議大家不要買」也紅（R6 fixture R-7）。
      const directive = line.match(DIRECTIVE_A_RE);
      if (directive) at('NO-DIRECTIVE', `「${directive[0]}」— (a) 勸導族：對聽眾的指令句任何載體都禁，永不豁免（voice §9）`);

      // 18. §13.5B 句首「說白了／說穿了」框架開場詞（規則 10 同族補齊）
      // 只抓**句首**（行首或 。！？ 之後）：句中「這禮拜的盤說穿了，就是…」是
      // 材料後的口語轉譯，合法——ep32/draft.md:45/:57 是 Codex R2 點名的反例，
      // 測試釘住它不得紅。「先說結論」規則 10 已涵蓋，不重複收。
      const spoken = line.match(/(?:^|[。！？!?])[\s*_>：-]*?(?:說白了|說穿了)/);
      if (spoken) at('§13.5B框架開場', spoken[0].match(/說白了|說穿了/)[0]);
    }
    }  // ← ruleActive(SINCE_NEW_VOICE_RULES) 區塊結束

    disclaimerTotal += (line.match(/非投資建議/g) || []).length;
  });
}

// 9. 免責次數（profile 級規則）
//
// 2026-08-18 用戶親自澄清：「免責 是因為我會放在上架 podcast 的敘述裡。」
// 所以口播稿**不強制**念免責——十集實測他就是 0-1 次，強制只會讓 gate 每次紅。
// 免責的家在上架文案（title-and-description.md），gate 改成驗那裡。
//
// 這推翻了 ep42/delivery-vs-script.md §三 的「收尾免責位置正確，保留一次」與
// production-guideline 的 DISCLAIMER-ONCE 口播版：那兩處是從稿推的，沒問過他放哪。
//
// primarySurfaceSeen：只送逐字稿／SRT 進來時不驗（見宣告處說明）。
if (profile === 'podcast' && primarySurfaceSeen) {
  const uploadCopy = files.filter((f) => /title-and-description\.md$/.test(f));
  if (uploadCopy.length) {
    // 上架文案是免責的家：缺了才紅。
    const inUpload = uploadCopy.some((f) => /非投資建議/.test(readFileSync(f, 'utf8')));
    if (!inUpload) findings.push(`(全檔): [免責] 上架文案缺「非投資建議」——它的家在這裡，不在口播稿（用戶 2026-08-18 定）`);
  }
  // 口播稿零次是正常的，不判。重複才判：講兩次以上＝防衛堆疊（voice §13B）。
  if (disclaimerTotal > 1) findings.push(`(全檔): [免責] 「非投資建議」出現 ${disclaimerTotal} 次——一次就夠（voice §13B 少防衛）`);
} else if (profile === 'card') {
  if (disclaimerTotal === 0) findings.push(`(全檔): [免責] 圖卡缺「非投資建議」標示`);
}

// 9.5 FAN-STACK：同一 delivery unit 內翻案句連用（voice §8.6 · sinceEp=47）
//
// 它只判**連用**，不判「這句有沒有材料托底」。後者三方 2026-08-17 定案為語意判斷，
// 立成 gate 會變成可 fake 的幾何 proxy（塞個數字就過），與 card-format-system.md:380
// 的 density gate 同型——那條同日立同日拆。
//
// 校準（38 檔歷史語料，診斷用；實際 sinceEp=47 不回溯）：紅 7 檔 10 對，逐對人工判過皆真陽性、
// 零誤報；ep44/45/46 全綠。分布健康——不是全紅（會訓練操作者忽略），不是全綠（無牙）。
if (profile === 'podcast') {
  for (const file of files) {
    if (!/(?:draft|title-and-description)\.md$/.test(file)) continue;
    const epMatch = file.match(/\bep(\d+)\b/i);
    const episodeNo = epMatch ? Number(epMatch[1]) : null;
    if (episodeNo !== null && episodeNo < SINCE_FAN_STACK) continue;

    // 與逐行規則同一套排除：lint-ignore 區塊與 HTML 註解是內部 metadata，不會被念出來。
    let ignoring = false;
    const visible = readFileSync(file, 'utf8')
      .split('\n')
      .map((l) => {
        if (l.includes('lint-ignore-start')) { ignoring = true; return ''; }
        if (l.includes('lint-ignore-end')) { ignoring = false; return ''; }
        if (ignoring) return '';
        if (l.includes('<!--') && l.includes('-->')) return '';
        return l;
      });

    for (const unit of splitDeliveryUnits(visible, nonBroadcastHeadings)) {
      const text = normalizeForDistance(unit);
      FAN_RE.lastIndex = 0;
      const starts = [...text.matchAll(FAN_RE)].map((m) => ({ at: m.index, hit: m[0] }));
      for (let i = 0; i + 1 < starts.length; i += 1) {
        const gap = starts[i + 1].at - starts[i].at;
        if (gap <= FAN_WINDOW) {
          findings.push(
            `${file}: [FAN-STACK] 翻案句連用，相距 ${gap} 字（上限 ${FAN_WINDOW}）：` +
              `「${starts[i].hit}」→「${starts[i + 1].hit}」——同段只留一句，第二處改成正面陳述（voice §8.6）`,
          );
        }
      }
    }
  }
}

// 9.6 NO-DIRECTIVE (a)：逐字稿／SRT 的 utterance 重建掃描（voice §9 · sinceEp=47）
//
// 為什麼不能逐行掃：四處事故句裡 ep42:49 的口語是「…但是我一個限制就是希望大家
// 不要選超過五十檔股票」，ASR 把「希望大家」與「不要選…」切在相鄰 cue——
// 逐行掃是綠的。所以先把 cue 重建成 utterance stream 再 match（R7 probe 的
// stream 層移植；corpus 上無跨 cue 實例，能力由 fixture 證明）。
//
// 兩種格式（ep31-46 實測）：
//  - `[02:41] text`／`[17:43] 奎叔：text`：一行一 cue，可帶講者標記（ep31 有來賓）。
//  - 無時間戳的裸文字行（同音檔 .txt duplicate）：每行當一個 cue。
// 講者標記不同時在 stream 插入「。」分隔——來賓與主持人的話不得跨講者接成
// 一句（否則「來賓：…建議大家」＋「奎叔：不要慌」會被誤接成指令）。
// 〔…〕括號註解是編者加的，不是語音，重建前剔除（ep38/ep39 格式）。
function parseTranscriptUtterances(rawText) {
  const lines = rawText.split('\n');
  // 與逐行規則同一套排除：lint-ignore、HTML 註解、code fence、heading（舞台指示）。
  let ignoring = false;
  let inComment = false;
  let fenced = false;
  const blanked = lines.map((line) => {
    if (line.includes('lint-ignore-start')) { ignoring = true; return ''; }
    if (line.includes('lint-ignore-end')) { ignoring = false; return ''; }
    if (ignoring) return '';
    if (/^\s*```/.test(line)) { fenced = !fenced; return ''; }
    if (fenced) return '';
    const opened = line.includes('<!--');
    const closed = line.includes('-->');
    if (inComment) { if (closed) inComment = false; return ''; }
    if (opened && !closed) { inComment = true; return ''; }
    if (opened && closed) return '';
    if (/^#{1,6}\s/.test(line)) return '';
    return line;
  });
  const cues = [];
  // 有 [ts] cue 行的檔：非 cue 行是 metadata（標題候選、引言區塊），跳過。
  // 整檔都沒有 cue 行（同音檔 .txt duplicate）：每個非空行當一個 cue。
  const hasCueLines = blanked.some((l) => /^\[\d{1,2}:\d{2}/.test(l));
  blanked.forEach((line, i) => {
    const m = line.match(/^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.*)$/);
    if (!m && hasCueLines) return;
    if (!m && !line.trim()) return;
    const ts = m ? m[1] : null;
    let rest = m ? m[2] : line;
    let speaker = '';
    const sp = rest.match(/^([^：:\n[\]]{1,8})[：:]\s*/);
    if (sp) { speaker = sp[1].trim(); rest = rest.slice(sp[0].length); }
    rest = rest.replace(/〔[^〕]*〕/g, '').trim();
    if (rest) cues.push({ lineNo: i + 1, ts, speaker, text: rest });
  });
  return cues;
}

function parseSrtUtterances(rawText) {
  const cues = [];
  let cur = null;
  rawText.split('\n').forEach((line, i) => {
    const l = line.trim();
    if (l === '') { if (cur && cur.text) cues.push(cur); cur = null; return; }
    if (/^\d+$/.test(l)) { if (cur && cur.text) cues.push(cur); cur = { lineNo: i + 1, ts: null, speaker: '', text: '' }; return; }
    if (/-->/.test(l)) return;
    if (cur) cur.text += l;
    else cur = { lineNo: i + 1, ts: null, speaker: '', text: l };
  });
  if (cur && cur.text) cues.push(cur);
  return cues;
}

if (profile === 'podcast') {
  const DIRECTIVE_A_GLOBAL = new RegExp(DIRECTIVE_A_RE.source, 'g');
  for (const file of files) {
    if (!isTranscriptSurface(file)) continue;
    const epMatch = file.match(/\bep(\d+)\b/i);
    const episodeNo = epMatch ? Number(epMatch[1]) : null;
    if (episodeNo !== null && episodeNo < SINCE_HUMAN_WRITING_RULES) continue;

    const cues = /\.srt$/i.test(file)
      ? parseSrtUtterances(readFileSync(file, 'utf8'))
      : parseTranscriptUtterances(readFileSync(file, 'utf8'));
    // utterance 重建：cue 串接成 stream；換講者插「。」防跨講者誤接。
    let stream = '';
    const starts = [];
    let prevSpeaker = null;
    for (const c of cues) {
      if (prevSpeaker && c.speaker && c.speaker !== prevSpeaker) stream += '。';
      starts.push({ at: stream.length, lineNo: c.lineNo, ts: c.ts });
      stream += c.text;
      if (c.speaker) prevSpeaker = c.speaker;
    }
    for (const m of stream.matchAll(DIRECTIVE_A_GLOBAL)) {
      let cue = starts[0];
      for (let i = starts.length - 1; i >= 0; i -= 1) {
        if (starts[i].at <= m.index) { cue = starts[i]; break; }
      }
      const at = cue.ts ? ` @${cue.ts}` : '';
      findings.push(
        `${file}:${cue.lineNo}: [NO-DIRECTIVE]${at} 「${m[0]}」— (a) 勸導族：對聽眾的指令句任何載體都禁，永不豁免（voice §9）。逐字稿是既成事實，紅燈＝記進 recording-corrections，不是改紀錄`,
      );
    }
  }
}

// 10. 已知的「台灣人看不懂」句式（regression guard·非偵測器）
//
// 用戶 2026-08-01：「什麼叫給『錢』看，台灣人看不懂」「70X 是什麼意思」。
// 病灶＝英文式壓縮：動賓短語硬當主語（給錢看／擔保看）、倍數只寫 × 不寫「倍」、
// 抽象名詞硬接及物動詞（責任標價）。
//
// ⚠ 這是**白名單阻擋**，不是通用偵測器。三方確認：中文自然度屬語意層
// （這個詞能不能自主做那個動作），詞性 regex 抓不到，硬寫通用規則會亂殺。
// 寧可零誤判、覆蓋率低，也不要再造一條像 density gate 那樣獎勵錯東西的假 gate。
// 每被用戶抓到一次同類病，就把那個實例加進來，讓它不會第二次出現。
const KNOWN_UNREADABLE = [
  [/給錢看/, '「給錢」是動賓短語，不能當主語接「看」。改「借錢給你，看的是…」'],
  [/擔保看(?!得|不)/, '「擔保」不能自主「看」。改「替你擔保，看的是…」'],
  [/責任標價|風險標價/, '責任／風險不會自己標價。改「把…算進價格」'],
  [/\d+\s*[×xX](?![\d年月])/, '倍數只寫 × 讀者看不懂單位。寫「N 倍」'],
  [/保費往上跳/, '「往上跳」不是台灣口語慣用。改「保費變貴」'],
  [/(大盤|加權|櫃買|指數|股價)自己(跌|漲|收|走)/, '台灣不會說大盤「自己」跌。去掉「自己」'],

];

// 11. 封面大標必須點名個股（profile=card · fail-closed）
//
// 用戶抓第三次了：技嘉、三集瑞、EP42 財報開獎——股名都只縮在 32px 的 kicker，
// 大標寫「兩家都創紀錄兩家都輸大盤」，IG 滑過去不知道在講誰，點擊率就沒了。
// memory 跟 card-format-system 都寫過「個股名要當標題主角」，寫了還是再犯 → 上 gate。
//
// ⚠ 觸發條件必須是 **HTML 自己宣告 `data-subject="stocks"`**，不能只看同目錄有沒有
// card-data.json：一個目錄可以放好幾套主題不同的卡（EP42 財報開獎／訊號對帳／外面在算的帳
// 共用一份 card-data，但「外面在算的帳」講的是聯準會不是個股）。第一版用目錄推斷，
// 立刻誤判了「外面在算的帳」——那就是一條會懲罰做對的人的 gate，跟 density gate 同一型。
// 代價：忘了掛 opt-in 就沒有保護。這個交換是刻意的，寧可漏也不要亂殺。
import { existsSync } from 'fs';
import { dirname, join } from 'path';
for (const file of files) {
  if (profile !== 'card') break;
  const html = readFileSync(file, 'utf8');
  // fail-closed：有 stocks[] 就預設要驗，除非明文宣告 data-subject="macro"。
  // 舊版是 opt-in（要記得掛 data-subject="stocks"），忘了掛就完全沒保護——
  // 那正是這條規範被漏掉三次（技嘉／三集瑞／EP42）之後還能再漏第四次的原因。
  // Qwen 2026-08-02：「fail-open 的 gate 被跳過的代價是 0，所以一定會被錯過。」
  if (/data-subject="macro"/.test(html)) continue;
  const dataPath = join(dirname(file), 'card-data.json');
  if (!existsSync(dataPath)) continue;
  let stocks = [];
  try { stocks = (JSON.parse(readFileSync(dataPath, 'utf8')).stocks ?? []).map((x) => x?.name).filter(Boolean); } catch { continue }
  if (!stocks.length) continue;
  const covers = [...html.matchAll(/class="(?:cover-title|h1)"[^>]*>([\s\S]*?)<\/(?:h1|h2)>/g)]
    .map((m) => m[1].replace(/<[^>]*>/g, '').replace(/\s+/g, ''));
  if (!covers.length) continue;
  const cover = covers[0];
  // 觀念題（data-subject="concept"）：主角是題目本身，個股是舉例。
  // 這類大標可以不放股名，但**股名必須出現在封面上**（kicker／sub／數據條都算）——
  // 這條擋的是「股名整個從封面消失」，不是「股名不在大標」。
  // 不開成無條件豁免的理由：macro 那個逃生口的教訓是 fail-open 的 gate 一定會被錯過，
  // 所以 concept 仍然要驗，只是驗的範圍從大標放寬到整張封面。
  if (/data-subject="concept"/.test(html)) {
    const coverSection = html.match(/<section[^>]*data-role="cover"[\s\S]*?<\/section>/)?.[0] ?? '';
    const coverText = coverSection
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, '');
    if (!stocks.some((n) => coverText.includes(n))) {
      findings.push(`${file}: [封面·觀念題] 整張封面都沒出現 ${stocks.slice(0, 4).join('／')} — card-data 宣告了個股，觀念題可以不放進大標，但封面上要找得到`);
    }
    continue;
  }
  if (!stocks.some((n) => cover.includes(n))) {
    findings.push(`${file}: [封面] 大標「${cover.slice(0, 24)}」沒點名任何個股 — card-data 宣告了 ${stocks.slice(0, 4).join('／')}。股名要當標題主角，別只縮在 kicker`);
  }
}

// 已發布並進 append-only 鎖的卡：HTML 指紋被 published-calls.json 釘住，改它會破壞發行快照。
// 規則對它報紅只會製造永遠修不掉的紅燈，而紅燈修不掉就會訓練大家忽略紅燈（Codex 2026-08-02）。
// 這類檔一律豁免，並在 PASS 訊息裡標明豁免了幾份，不靜默跳過。
const lockedCards = (() => {
  const out = new Set();
  for (const file of files) {
    let dir = dirname(file);
    for (let up = 0; up < 3; up += 1) {
      const pc = join(dir, 'published-calls.json');
      if (existsSync(pc)) {
        try {
          const snap = JSON.parse(readFileSync(pc, 'utf8'));
          if (snap.published_at && snap.card_source && file.endsWith(snap.card_source.split('/').pop())) out.add(file);
        } catch { /* 壞檔不豁免 */ }
      }
      dir = dirname(dir);
    }
  }
  return out;
})();

// 11b. ENTITY-FIRST 未辨識信源例外（profile=card · evidence contract）
//
// 這裡不判「新聞裡的主體究竟能不能查到」——那是語意與研究判斷，regex 做不到。
// 只判一個可重現的窄契約：同一張卡已經用了未具名機構型報告信源，
// 同一集 research 就必須留下對應主體、規則 ID、來源未具名事實與例外類型。
//
// 2026-08-18 校準：ep28-46 可取得的 30 份 card HTML，機構型 prototype 命中 EP38
// 「亞系券商目標價」與 EP46「另一家亞系外資」，語料內 TP=2、FP=0；但合法反例
// 「麥格理是美系券商，這次調升目標價」證明裸 `region+role` 仍會誤殺具名機構，
// 因此裸區域機構只能 report-only；「某家券商的目標價不一定會到」也證明某家／另一家
// 通用詞會誤殺觀念泛稱。BLOCK 只留明文「未具名／匿名」與 EP46 exact known instance
// 「另一家亞系外資」（1 TP、0 FP regression guard）。寬抓「一家／這家公司」則
// 5 候選中有 3 個合法泛稱，FP=60%，同樣不 hard fail。
const ENTITY_FIRST_SINCE_EP = 46;
const EXPLICIT_UNNAMED_INSTITUTION_RE =
  /(?:未具名|匿名)(?:的)?(?:亞系|美系|歐系|日系|港系)?(?:外資|券商|投行|研究機構|金融機構)/gu;
const REPORT_PREDICATE_RE = /目標價|投資評等|券商報告|獲利預估|上調|下修|調升|調降/;

// Generated cards in the corpus use both `<section class="card">` and
// `<div class="card">`. A single non-greedy regex cannot safely match nested divs, so use a
// tiny balanced-tag scanner. It is intentionally not a general HTML parser; malformed markup
// remains the responsibility of card QA, while this function only returns well-closed card blocks.
function cardBlocksFromHtml(html) {
  const clean = html
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const blocks = [];
  const stack = [];
  const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const tagRe = /<\/?([A-Za-z][\w:-]*)\b[^>]*>/g;
  let m;
  while ((m = tagRe.exec(clean)) !== null) {
    const raw = m[0];
    const name = m[1].toLowerCase();
    if (raw.startsWith('</')) {
      let openAt = stack.length - 1;
      while (openAt >= 0 && stack[openAt].name !== name) openAt -= 1;
      if (openAt < 0) continue;
      const [opened] = stack.splice(openAt);
      if (opened.isCard) blocks.push(clean.slice(opened.start, tagRe.lastIndex));
      continue;
    }
    if (raw.endsWith('/>') || voidTags.has(name)) continue;
    const classAttr = raw.match(/\bclass\s*=\s*(["'])(.*?)\1/is);
    const classes = classAttr ? classAttr[2].split(/\s+/).filter(Boolean) : [];
    stack.push({ name, start: m.index, isCard: classes.includes('card') });
  }
  return blocks;
}

if (profile === 'card') {
  for (const file of files) {
    if (lockedCards.has(file)) continue;
    const episodeRoot = episodeRootFor(file);
    const epMatch = episodeRoot ? path.basename(episodeRoot).match(/^ep(\d+)$/i) : null;
    const episodeNo = epMatch ? Number(epMatch[1]) : null;
    // EP38 有合法 prose 例外但沒有新契約；新 gate 不回溯已完成集數。
    // 推不出 episode root 時也不猜，留給 report-only／人工檢查。
    if (episodeNo === null || episodeNo < ENTITY_FIRST_SINCE_EP) continue;
    const html = readFileSync(file, 'utf8');
    // 只在 `.card` block 內做同卡配對；跨整份 HTML 的 proximity 會把別張卡的
    // 「外資」與「目標價」錯接。找不到可靠 block 就不假裝能判。
    const cardBlocks = cardBlocksFromHtml(html);
    const candidates = new Set();
    for (const block of cardBlocks) {
      // 與 report-only scanner 共用同一個 text-node mouth：inline tag 對 rendered
      // 文字透明，hidden／script／template 等 subtree 不算卡面主體；`.card` block
      // 邊界仍由上層 scanner 保證，避免跨卡錯接。
      const visible = extractHtmlTextNodes(block).text;
      if (!REPORT_PREDICATE_RE.test(visible)) continue;
      const explicit = visible.match(EXPLICIT_UNNAMED_INSTITUTION_RE) ?? [];
      explicit.forEach((hit) => candidates.add(hit));
      // 「另一家亞系外資」本身仍可能出現在一般舉例；只把已人工裁定的 EP46
      // 實例做 regression guard，不把 exact phrase 永久升格成通用語意規則。
      if (episodeNo === 46 && visible.includes('另一家亞系外資')) {
        candidates.add('另一家亞系外資');
      }
    }
    if (candidates.size === 0) continue;

    const researchPath = episodeRoot ? join(episodeRoot, 'research.md') : null;
    const researchLines = researchPath && existsSync(researchPath)
      ? readFileSync(researchPath, 'utf8').split('\n')
      : [];

    for (const candidate of candidates) {
      const hasException = researchLines.some((line) => {
        if (!line.includes(candidate) || !line.includes('ENTITY-FIRST')) return false;
        const unidentifiedSource =
          line.includes('未辨識信源例外') &&
          /(?:來源|報導).{0,24}未(?:列出|揭露|寫出).{0,10}(?:機構|主體|公司|券商)?名稱/.test(line);
        // `法律匿名例外` 本身不能兼當理由；先移除 marker，再要求法律依據如何導致匿名。
        const legalWhy = line.replace('法律匿名例外', '');
        const legalAnonymity =
          line.includes('法律匿名例外') &&
          /(?:依法|法律|法規).{0,24}(?:(?:要求|規定|保護).{0,6}匿名|(?:禁止|不得).{0,10}(?:公開|揭露|列出).{0,8}(?:名稱|身分))/.test(legalWhy);
        return unidentifiedSource || legalAnonymity;
      });
      if (!hasException) {
        const where = researchPath ?? 'epNN/research.md';
        findings.push(
          `${file}: [ENTITY-FIRST] 未具名主體「${candidate}」缺 research 對應例外 — ` +
            `${where} 同一行須含主體原句、ENTITY-FIRST，並寫明「未辨識信源」或「法律匿名」的可核對原因`,
        );
      }
    }
  }
}

// 11c. ENTITY-FIRST 寬候選詞形 → WARN（profile=card · report-only，exit 不變）
//
// Codex 第二輪退修（2026-08-18）：scan-entity-first.mjs 不能是孤兒 CLI——
// 它的 scanHtml 直接接進本標準 lint 路徑：寬候選詞形（一家…公司／這家公司／
// 某家／另一家…外資）命中就印 file:line WARN，交人工判斷是真未具名事件主體
// 還是合法泛稱。EP28–46 的早期 broader prototype 曾命中 5 處，其中 3 處是合法
// 泛稱（FP 60%）；current `scanHtml` selector 在同範圍命中 1 處（EP46）。兩種 detector
// mouth 不混報 precision，也不據此 hard fail：WARN 不進 findings、不改 exit code；
// 窄契約（11b）照樣 BLOCK。
// scanner 的 IO／程式錯誤（讀檔失敗等）照 fail-closed 非 0。已鎖卡豁免（同 11b）。
const entityWarns = [];
if (profile === 'card') {
  for (const file of files) {
    if (lockedCards.has(file)) continue;
    const html = readFileSync(file, 'utf8');
    for (const h of scanHtml(html)) {
      entityWarns.push(
        `${file}:${h.line}:${h.col}: [ENTITY-FIRST-WARN] 寬候選詞形「${h.match}」（${h.pattern}）— ` +
          'report-only：人工判斷是否未具名事件主體；若是，research 記例外原因並在卡面揭露（不影響 exit）',
      );
    }
  }
}

// 13.5E 否定式開頭（2026-08-04 接上 runner）
// 只看**文案區塊的第一個字**，句中對比否定不在此限（族譜原文明列例外）。
// 用 DOM 級的 class 錨定，不用整行 regex——否則「不」出現在句中就會誤殺。
// 17. audience-and-tone §8「不要做」— 否定式防衛連用（2026-08-19 用戶抓「願意給幾倍，不是看好不看好」）
//
// canonical 明文：「連續使用『不是…而是…』、『不等於』、『不代表』防衛」列在不要做。
// 這條之前只活在 audience-and-tone.md 裡，沒有任何 gate 讀它——所以每次都要用戶自己抓。
//
// 只掃卡面可見文案（標題／內文／punch／pill），不掃 class、data-* 與註解。
// 校準：EP46 兩組卡實跑，改前命中 1（該句），改後 0。
if (profile === 'card') {
  // 校準：14 支 fixture（6 紅 8 綠）逐句過。
  // 用戶 2026-08-19 連抓兩次，兩次都是同一個修辭動作、不同語序：
  //   正向  「願意給幾倍，不是看好不看好」
  //   反向  「比較準的是長期追同一個產業的團隊，不是哪一塊招牌」
  // 第一版只抓「不是…而是」那個方向，反向整個漏——所以四個分支都要在。
  const COMPLIANCE_SCOPE = new RegExp(
    JSON.parse(readFileSync(new URL('./lib/humanizer-patterns.json', import.meta.url), 'utf8')).compliance_scope.re,
    'g',
  );
  const DEFENSE = /不是[^。！？<]{0,14}(?:而是|才是)|不是[^。！？<]{0,10}不[^。！？<]{0,6}|[^，。！？<]{4,24}[，,]\s*不是[^。！？<]{2,16}|不等於|不代表/;
  for (const file of files) {
    if (lockedCards.has(file)) continue;
    const visible = readFileSync(file, 'utf8')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
      .replace(/<[^>]+>/g, ' ');
    // 合規範圍限定句先挖掉，判準與 check-humanizer 共用同一份 patterns，
    // 兩支 gate 對同一句話不能給相反答案。詳見 lib/humanizer-patterns.json 的 compliance_scope._why。
    const hit = visible.replace(COMPLIANCE_SCOPE, ' ').match(DEFENSE);
    if (hit) {
      findings.push(`${file}: [否定式防衛] 「${hit[0].trim()}」 — audience-and-tone §8 不要做：連續使用「不是…而是…」防衛。改成正面直述`);
    }
  }
}

if (profile === 'card') {
  const BLOCKS = /class="(?:cover-title|inner-title|h1|cover-sub|sub|inner-note|closing|q|panel-title|punch)"[^>]*>\s*(?:<[^>]+>\s*)*([不別沒沒])/g;
  for (const file of files) {
    if (lockedCards.has(file)) continue;
    const html = readFileSync(file, 'utf8');
    let m;
    while ((m = BLOCKS.exec(html))) {
      // 從匹配結束處往後取，才拿得到真正的文案；從 m.index 取會把 class 屬性一起抓進來
      const excerpt = html.slice(m.index + m[0].length - 1, m.index + m[0].length + 60)
        .replace(/<[^>]*>/g, '').replace(/\s+/g, '').trim();
      findings.push(`${file}: [§13.5E否定開頭] 「${excerpt.slice(0, 18)}」 — 文案區塊禁用否定句起手，改正面直給。句中對比否定不在此限`);
    }
  }
}

// 10b. 「窗」字族只擋卡面（2026-08-03）
// 為什麼不放進 KNOWN_UNREADABLE：那份會掃所有 profile。
// draft.md 綁著已完成的錄音，改字會跟音檔對不上；title-and-description 檔尾是內部方法論區塊。
// 這條要擋的是「內部口徑術語滲進對外圖卡」，卡面才是它的作用域。
if (profile === 'card') {
  for (const file of files) {
    if (lockedCards.has(file)) continue;
    const m = readFileSync(file, 'utf8').match(/市場窗|窗內|同窗|開獎窗/);
    if (m) findings.push(`${file}: [看不懂] 「${m[0]}」 — 「窗」是內部口徑術語，台灣人不這樣講。改「計算期間」「這 N 天」`);
  }
}

for (const file of files) {
  if (isTranscriptSurface(file)) continue; // 忠實紀錄面不套風格規則（同逐行迴圈）
  const text = readFileSync(file, 'utf8');
  for (const [re, why] of KNOWN_UNREADABLE) {
    const m = text.match(re);
    if (m) findings.push(`${file}: [看不懂] 「${m[0]}」 — ${why}`);
  }
}
// report profile：頁尾逐頁免責屬版型，不計次。

// ENTITY-FIRST 寬候選 WARN（11c）：report-only，印在 verdict 前，不計入 FAIL、不改 exit。
if (entityWarns.length) {
  console.log(entityWarns.join('\n'));
  console.log(`\nENTITY-FIRST-WARN：${entityWarns.length} 處寬候選詞形（report-only，不計入 FAIL、不影響 exit）`);
}

if (findings.length) {
  console.error(findings.join('\n'));
  console.error(`\nFAIL：${findings.length} 項（profile=${profile}·比喻表 ${banned.length} 詞動態載入）`);
  process.exit(1);
}
console.log(`PASS：0 項（profile=${profile}·檔數 ${files.length}${lockedCards.size ? `·豁免已鎖卡 ${lockedCards.size}` : ''}·比喻表 ${banned.length} 詞）`);
