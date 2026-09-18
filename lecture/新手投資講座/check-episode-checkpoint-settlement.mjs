#!/usr/bin/env node
// 公開課程頁的「公開判斷對帳」區塊必須跟 Podcast 的結算 receipt 同步。
//
// 為什麼要有這支：課程公開頁把節目的撤回條件印給招生對象看，但十二支既有 gate
// 沒有任何一支讀過 docs/self-media/podcast/。結果是 ep52/event-review-verdicts.json
// 在 2026-09-04 已經把 ep50 的兩個 checkpoint 結算掉（Broadcom 需求關過、ABF 傳導關
// 沒過 → 撤回），公開首頁卻到 2026-09-17 還印「待驗收」，而 12/12 全綠。
//
// 期望值全部從 receipt 推導，不寫死：
//   * 結算與否 → 下一集 event-review-verdicts.json 有沒有這個 source_event_id
//   * 發行檔沒被動過 → verdicts.source_register.sha256 對 forward register 實檔
//   * 數字 → observed_result 裡的「(負)百分之X點Y」逐個轉成帶號小數
// receipt 改了，期望值自己跟著動。
//
// 兩側都驗：有 receipt 就禁止 pending 文案、必須寫出結論與數字；
//           沒有 receipt 就必須保留 pending 文案（不准提前宣告結果）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST = path.join(HERE, 'checkpoint-settlement-manifest.json');

const failures = [];
let checks = 0;
const matched = { settled: 0, unsettled: 0, numbers: 0, mechanism: 0 };

const fail = (rule, detail) => failures.push(`${rule}: ${detail}`);
const check = (rule, ok, detail) => { checks += 1; if (!ok) fail(rule, detail); return ok; };

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

// ---- 中文數字 → 帶號小數 -------------------------------------------------
const DIGIT = { 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function chineseToNumber(text) {
  const [intPart, fracPart = ''] = text.split('點');
  let whole = 0;
  if (intPart.includes('十')) {
    const [tens, ones = ''] = intPart.split('十');
    whole = (tens === '' ? 1 : DIGIT[tens]) * 10 + (ones === '' ? 0 : DIGIT[ones]);
    if (tens !== '' && DIGIT[tens] === undefined) return null;
    if (ones !== '' && DIGIT[ones] === undefined) return null;
  } else {
    for (const ch of intPart) {
      if (DIGIT[ch] === undefined) return null;
      whole = whole * 10 + DIGIT[ch];
    }
  }
  let frac = '';
  for (const ch of fracPart) {
    if (DIGIT[ch] === undefined) return null;
    frac += String(DIGIT[ch]);
  }
  return Number(frac ? `${whole}.${frac}` : String(whole));
}

// receipt 的敘述體是口播中文，這裡把它轉回可比對的帶號百分比。
function observedPercents(sentence) {
  const out = [];
  const re = /(負|正)?百分之([零一二三四五六七八九十點]+)/g;
  let m;
  while ((m = re.exec(sentence)) !== null) {
    const magnitude = chineseToNumber(m[2]);
    if (magnitude === null) return null;
    out.push({ raw: m[0], value: m[1] === '負' ? -magnitude : magnitude });
  }
  return out;
}

// 顯示形式允許 −8.7% / -8.7% / +7.2% / 7.2%，但正負號不能反。
function pageStatesPercent(text, value) {
  const abs = Math.abs(value).toFixed(1).replace(/\.0$/, '.0');
  const body = abs.replace('.', '\\.');
  const sign = value < 0 ? '[−\\-]' : '[+＋]?';
  return new RegExp(`${sign}\\s*${body}\\s*%`).test(text);
}

// ---- 主流程 --------------------------------------------------------------
if (!fs.existsSync(MANIFEST)) {
  fail('M0', `manifest 不存在：${MANIFEST}`);
} else {
  const manifest = readJson(MANIFEST);
  const podcastRoot = path.resolve(HERE, manifest.podcast_root);
  const pendingPhrases = manifest.pending_phrases ?? [];
  const mechanismPhrases = manifest.mechanism_phrases ?? [];

  check('M0', Array.isArray(manifest.bindings) && manifest.bindings.length > 0, 'manifest 沒有任何 binding，這支 gate 會變成永遠綠');

  for (const binding of manifest.bindings ?? []) {
    const forwardPath = path.join(podcastRoot, binding.forward_register);
    const verdictsPath = path.join(podcastRoot, binding.settled_by);

    if (!check('B1', fs.existsSync(forwardPath), `發行檔不存在：${binding.forward_register}`)) continue;

    const forward = readJson(forwardPath);
    const forwardIds = new Set((forward.events ?? []).map(e => e.event_id));

    const verdictsExist = fs.existsSync(verdictsPath);
    let verdictById = new Map();

    if (verdictsExist) {
      const verdicts = readJson(verdictsPath);
      // 結算檔必須自稱結算的就是這份發行檔，而且 hash 對得上實檔。
      check('B2', verdicts.source_register?.path === binding.forward_register,
        `${binding.settled_by} 的 source_register.path 是 ${verdicts.source_register?.path}，不是 ${binding.forward_register}`);
      const actual = sha256(forwardPath);
      check('B3', verdicts.source_register?.sha256 === actual,
        `發行檔 hash 漂了：receipt 釘 ${verdicts.source_register?.sha256}，實檔 ${actual}`);
      verdictById = new Map((verdicts.events ?? []).map(e => [e.source_event_id ?? e.event_id, e]));
    }

    for (const surface of binding.surfaces ?? []) {
      const file = path.join(HERE, surface.file);
      if (!check('S1', fs.existsSync(file), `公開頁不存在：${surface.file}`)) continue;
      const html = fs.readFileSync(file, 'utf8');

      // --- 宣告過的機制必須真的接上電 -----------------------------------
      // 頁面用散文承諾「到期只會顯示 X」，就必須有到期會被改寫的那個元素。
      for (const phrase of mechanismPhrases) {
        if (!html.includes(phrase)) continue;
        checks += 1;
        matched.mechanism += 1;
        if (!/data-checkpoint-at=/.test(html)) {
          fail('S2', `${surface.file} 用散文承諾「${phrase}」，但整頁沒有任何 data-checkpoint-at 元素——這個機制沒有接上電`);
        }
      }

      // --- manifest 宣告的 checkpoint 元素必須真的在頁面上 ---------------
      // 錨點用 data-checkpoint-event，不用 data-checkpoint-at：
      // data-checkpoint-at 在已結算的列上必須消失（見下方 S9），拿它當錨點會自相矛盾。
      const declaredAnchors = new Set();
      for (const cp of surface.checkpoints ?? []) {
        declaredAnchors.add(cp.anchor);
        check('S3', forwardIds.has(cp.event_id),
          `${surface.file} 綁的 event_id「${cp.event_id}」不在 ${binding.forward_register} 裡`);
        const anchor = `data-checkpoint-event="${cp.anchor}"`;
        const hits = html.split(anchor).length - 1;
        check('S4', hits === 1,
          `${surface.file} 的 ${anchor} 命中 ${hits} 次（應為 1）——manifest 與頁面已經脫鉤`);
        if (hits !== 1) continue;

        const idx = html.indexOf(anchor);
        const open = html.indexOf('>', idx);
        const close = html.indexOf('</span>', idx);
        // 視窗要蓋住整個開標籤，不是只蓋錨點之後那一段——
        // 屬性寫在錨點前面的話，從錨點起算的切片看不到它（X2 就是這樣活下來的）。
        const tagStart = html.lastIndexOf('<', idx);
        const tag = html.slice(tagStart, open);
        const rendered = close === -1 ? '' : html.slice(open + 1, close);
        const verdict = verdictById.get(cp.event_id);

        if (verdict) {
          matched.settled += 1;
          const stale = pendingPhrases.filter(p => rendered.includes(p));
          check('S5', stale.length === 0,
            `${surface.file}「${cp.label}」仍顯示「${stale.join('／')}」，但 ${binding.settled_by} 已於 ${verdict.date} 結算為 outcome=${verdict.outcome}／stance=${verdict.stance}`);
          check('S6', rendered.includes(verdict.outcome) || rendered.includes(verdict.stance),
            `${surface.file}「${cp.label}」印的是「${rendered}」，沒有帶到 receipt 的 outcome「${verdict.outcome}」或 stance「${verdict.stance}」`);
          // 共用腳本會把過期的 data-checkpoint-at 元素覆寫成 pending 文案。
          // 已結算的列還留著這個屬性，等於結論只活在原始碼裡，瀏覽器看到的仍是未結。
          check('S9', !/data-checkpoint-at=/.test(tag),
            `${surface.file}「${cp.label}」已結算卻還留著 data-checkpoint-at——assets/invest-class-v2.mjs 會在瀏覽器把它蓋回「已到期，待人工核對」`);
        } else {
          matched.unsettled += 1;
          // 沒有 receipt 就不准提前宣告結果，而且到期要自己翻成 pending。
          check('S7', pendingPhrases.some(p => rendered.includes(p)),
            `${surface.file}「${cp.label}」印的是「${rendered}」，但 ${binding.settled_by} 沒有這個 event 的結算——沒有 receipt 不得宣告結果`);
          check('S9', /data-checkpoint-at=/.test(tag),
            `${surface.file}「${cp.label}」還沒結算，卻沒有 data-checkpoint-at——到期不會翻成待核對`);
        }
      }

      // 頁面上出現、manifest 沒登記的 checkpoint 元素一律紅（fail closed）。
      for (const m of html.matchAll(/data-checkpoint-event="([^"]+)"/g)) {
        check('S8', declaredAnchors.has(m[1]),
          `${surface.file} 有未登記的 checkpoint 元素 data-checkpoint-event="${m[1]}"——manifest 要補，否則它零覆蓋`);
      }
      // 殘留的 data-checkpoint-at 必須屬於某一列已登記的未結算 checkpoint。
      for (const m of html.matchAll(/<[^>]*data-checkpoint-at="[^"]*"[^>]*>/g)) {
        check('S8', /data-checkpoint-event="/.test(m[0]),
          `${surface.file} 有沒掛 data-checkpoint-event 的到期元素：${m[0].slice(0, 120)}`);
      }

      // --- 結算數字：期望值從 receipt 的 observed_result 推導 -------------
      const numberSource = surface.require_observed_numbers_from;
      if (!numberSource) continue;
      const verdict = verdictById.get(numberSource);
      if (!verdict) continue;
      const percents = observedPercents(verdict.observed_result ?? '');
      if (!check('S10', percents && percents.length > 0,
        `${binding.settled_by} 的 ${numberSource}.observed_result 解不出任何百分比，期望值無法推導`)) continue;

      for (const p of percents) {
        matched.numbers += 1;
        check('S11', pageStatesPercent(html, p.value),
          `${surface.file} 沒有寫出 receipt 的「${p.raw}」（＝${p.value > 0 ? '+' : ''}${p.value}%）`);
      }

      // 整頁不得殘留 pending 文案（散文也算，否則招生對象讀到的仍是未結）。
      const leftovers = pendingPhrases.filter(p => html.includes(p));
      check('S12', leftovers.length === 0,
        `${surface.file} 全頁仍殘留「${leftovers.join('／')}」，但這個 checkpoint 已結算`);
    }
  }
}

const report = {
  result: failures.length ? 'FAIL' : 'PASS',
  checks,
  matched,
  failures,
  claim: '公開頁的 checkpoint 狀態與數字對得上 podcast 的結算 receipt；不驗那集節目的判斷對不對，也不驗公網已發布版本',
};
console.log(JSON.stringify(report, null, 1));
process.exit(failures.length ? 1 : 0);
