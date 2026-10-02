#!/usr/bin/env node
/**
 * 出貨頁上不得出現「被跳脫的 HTML 標籤」。
 *
 * R46 實測：`分享教材/classroom.html` 有 36 處 `&lt;b&gt;` / `&lt;/b&gt;`，也就是
 * 投影機上真的印出 `<b>落到生活：</b>` 這七個字元給全場看。after-class 28 處、
 * 私人講稿 28 處。根因是 build-course-materials.mjs 對 figure.caption 走的是
 * `esc()`（整串跳脫），而主稿 21 個 caption 裡有 18 個寫了 `<b>`。
 *
 * 為什麼既有 gate 全綠：`check-shipped-materials.mjs` 驗的是「每張圖的說明有沒有
 * 『落到生活』這四個字」。字在，所以綠。它量的是子字串存在，不是**畫面上長什麼
 * 樣**——而這一類缺陷的傷害正好只發生在畫面上。
 *
 * 這支換一個 oracle：掃 rendered surface 的文字，任何 `&lt;tag&gt;` 形狀一律紅。
 * 它同時自帶牙齒——先在乾淨的 bytes 上確認偵測器安靜，再把一段被跳脫的標籤寫進
 * 真的出貨檔，確認偵測器翻紅，然後逐 byte 還原（withTemporaryEdits）。沒有這段
 * 注入，這支 gate 只能證明「今天沒有」，不能證明「它看得見」。
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {withTemporaryEdits} from './temp-mutation.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(C, '../../../..');

// 每一個真的有人會盯著看的成品：投影、課後包、私人講稿、遊戲投影、總入口、交通頁。
const SURFACES = [
  '分享教材/classroom.html',
  '分享教材/after-class.html',
  '分享教材/market-observer.html',
  '分享教材/course-hub.html',
  '分享教材/arrival.html',
  '奎叔完整備課-2026-09-15.html',
  '一支筆市場遊戲-投影版.html',
];

// 只認「看起來就是一個標籤」的形狀：`&lt;` + 可選斜線 + 標籤名 + 可選屬性 + `&gt;`。
// 不抓單獨的 `&lt;`（「營益率 &lt; 5%」這種數學比較是合法文字）。
const LEAK = /&lt;\/?([a-zA-Z][a-zA-Z0-9]{0,14})(\s[^&<>]{0,200})?\s*\/?&gt;/g;

const scan = (rel) => {
  const html = fs.readFileSync(path.join(C, rel), 'utf8');
  const hits = [];
  for (const m of html.matchAll(LEAK)) hits.push({tag: m[1].toLowerCase(), text: m[0]});
  return hits;
};

const report = (label, findings) => {
  const lines = [`${label}：${findings.reduce((n, f) => n + f.hits.length, 0)} 處被跳脫的標籤出現在出貨頁上`];
  for (const f of findings) {
    const byTag = {};
    for (const h of f.hits) byTag[h.tag] = (byTag[h.tag] || 0) + 1;
    lines.push(`  ${f.rel}: ${Object.entries(byTag).map(([t, n]) => `${t}×${n}`).join(', ')}  例：${f.hits[0].text}`);
  }
  return lines.join('\n');
};

const collect = () => SURFACES
  .filter((rel) => fs.existsSync(path.join(C, rel)))
  .map((rel) => ({rel, hits: scan(rel)}))
  .filter((f) => f.hits.length);

// 空掃描防呆：檔案讀不到或 SURFACES 被清空，等於這支 gate 對任何東西都說 PASS。
const present = SURFACES.filter((rel) => fs.existsSync(path.join(C, rel)));
if (present.length < SURFACES.length) {
  throw new Error(`出貨頁缺檔，無法宣稱掃過：缺 ${SURFACES.filter((r) => !present.includes(r)).join(', ')}`);
}

const baseline = collect();
if (baseline.length) {
  console.error(report('FAIL', baseline));
  console.error('修法：不要在成品上打補丁。caption／文字欄位若需要 <b>，讓 build-course-materials.mjs 的 clean() 處理它，再重建。');
  process.exit(1);
}

// ---- 牙齒：偵測器必須看得見它宣稱看得見的東西 --------------------------------
const probe = path.join(C, '分享教材/classroom.html');
const marker = '&lt;b&gt;R46 leak probe&lt;/b&gt;';
const mutantHits = withTemporaryEdits({
  backupDir: path.join(root, '.tmp', 'rendered-tag-leak-probe'),
  files: [probe],
  apply: () => {
    const html = fs.readFileSync(probe, 'utf8');
    const at = html.indexOf('</figcaption>');
    if (at < 0) throw new Error('classroom.html 沒有 figcaption，注入點的前提已經不成立');
    fs.writeFileSync(probe, html.slice(0, at) + marker + html.slice(at));
  },
  run: () => collect(),
});
if (!mutantHits.some((f) => f.rel === '分享教材/classroom.html' && f.hits.some((h) => h.text === '&lt;b&gt;'))) {
  throw new Error('注入了一段被跳脫的 <b>，偵測器卻沒有翻紅；這支 gate 沒有牙齒');
}
const afterRestore = collect();
if (afterRestore.length) throw new Error(`還原後仍偵測到洩漏，工作樹可能沒還原乾淨：\n${report('POST-RESTORE', afterRestore)}`);

console.log(JSON.stringify({
  result: 'PASS',
  surfaces: SURFACES.length,
  escaped_tags_found: 0,
  tooth: 'injected &lt;b&gt; into 分享教材/classroom.html and the detector flagged it; bytes restored and re-verified',
  claim: '出貨頁的文字層沒有被跳脫的 HTML 標籤；不驗排版、不驗內容正確性',
}));
