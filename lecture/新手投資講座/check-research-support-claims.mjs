#!/usr/bin/env node
// 20 方向表裡的「已建模型」必須真的有一份同窗營運模型檔在研究 corpus 裡。
//
// 為什麼要有這支：第七輪實測，把 ABF 載板那一列從
//   「有原件比較／未建同窗模型／現價估值待補／—（5維中1項待補）」
// 改成
//   「已建模型／五維皆已評／9-10」
// 之後，十三支 gate 全部保持綠燈（收據：round7/model-claim-probe.json）。
// 這張表印在學員拿回家的課後講義上，宣稱等級卻沒有任何東西綁著它。
//
// 綁法：
//   1. 說「已建模型」→ manifest 要有對應模型檔，檔案要存在、解得開、有價格基準，
//      而且符合該檔**自己那一份** contract（情境容器、必備情境、EPS 欄、倍數欄）。
//      十份模型檔沒有共同 schema（第七輪試了三種共同 shape 規則都對真模型誤報），
//      所以 contract 逐檔宣告、逐檔可反證，不是一條粗暴的共同 shape 規則。
//   1b. 表上印的 ±X.XX% 必須由這份模型檔**自己的 EPS** 在 comparison row 的倍數與價格下
//      重算得出；而且那個 EPS 字面值不得同時出現在另一份登記的模型檔裡。
//      （第七輪的手寫對應有一筆是錯的：華邦電登記 winbond-forward-model.json，
//        但表上的 +42.84% 是 winbond-common-window.json 算的。只驗「檔案存在＋有價格欄」
//        兩個檔都過，14 支 gate 全綠。算術綁定才抓得到。）
//   2. 說「未建同窗模型／僅線索」→ 研究支持度那格必須帶「待補」，而且不得給 N/10 分數。
//   3. 表上出現、manifest 沒登記的方向 → 紅（fail closed，不是預設放行）。
//   4. 敘述句自稱「N家做出同一獲利期間的營運模型」→ N 必須等於 manifest 的模型家數。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MASTER = path.join(HERE, '課堂主稿.json');
const MANIFEST = path.join(HERE, 'research-model-manifest.json');

const failures = [];
let checks = 0;
const matched = { modeled_rows: 0, unmodeled_rows: 0, model_files: 0, contract_rows: 0, arithmetic_bound: 0 };
const fail = (rule, detail) => failures.push(`${rule}: ${detail}`);
const check = (rule, ok, detail) => { checks += 1; if (!ok) fail(rule, detail); return ok; };

const strip = s => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

const master = JSON.parse(fs.readFileSync(MASTER, 'utf8'));
const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const corpus = path.resolve(HERE, manifest.corpus_root);

// 找出那張 20 方向表所在的卡（用表頭欄位認，不用索引，換卡順序不會靜默失效）。
const cards = master.extensions ?? [];
const withTable = cards.filter(c => (c.html ?? '').includes('證據層級') && (c.html ?? '').includes('研究支持度輪廓'));
if (!check('R0', withTable.length === 1, `帶 20 方向表的卡有 ${withTable.length} 張（應為 1）`)) {
  console.log(JSON.stringify({ result: 'FAIL', checks, matched, failures }, null, 1));
  process.exit(1);
}
const html = withTable[0].html;

// --- 逐列解析 ---------------------------------------------------------------
const rows = [];
for (const m of html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
  const cells = [...m[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map(c => c[1]);
  if (cells.length !== 5) continue;
  const bold = /<b>([\s\S]*?)<\/b>/.exec(cells[0]);
  if (!bold) continue;
  // 研究支持度那格是「五個維度的分項 + 結尾的 <b>結論</b>」。
  // 壓成一個字串會讓分項裡的「現價估值待補」替結論擋災：
  // 結論從「—（5維中1項待補）」偷偷換成「8/10（五維皆已評）」時，
  // 整格仍然含有「待補」，任何看整格的規則都攔不住（Y2 就是這樣活下來的）。
  const headlineMatch = /<b>([\s\S]*?)<\/b>\s*$/.exec(cells[4].trim());
  rows.push({
    direction: strip(bold[1]),
    tier: strip(cells[3]),
    support: strip(cells[4]),
    headline: headlineMatch ? strip(headlineMatch[1]) : null,
    dimensions: strip(headlineMatch ? cells[4].replace(headlineMatch[0], '') : cells[4]),
  });
}
check('R1', rows.length === 20, `解析到 ${rows.length} 列方向（應為 20）——表結構變了，這支 gate 的視窗要跟著改`);

const modeledByDirection = new Map();
for (const e of manifest.modeled ?? []) {
  if (!modeledByDirection.has(e.direction)) modeledByDirection.set(e.direction, []);
  modeledByDirection.get(e.direction).push(e);
}
const unmodeled = new Set(manifest.unmodeled_directions ?? []);
const scoredWithoutModel = new Set(manifest.scored_without_model_allowed ?? []);

for (const row of rows) {
  const declaredModeled = modeledByDirection.has(row.direction);
  const declaredUnmodeled = unmodeled.has(row.direction);
  if (!check('R2', declaredModeled !== declaredUnmodeled,
    `方向「${row.direction}」在 manifest 裡 ${declaredModeled && declaredUnmodeled ? '同時登記成有／無模型' : '沒有登記'}——不得預設放行`)) continue;

  const claimsModel = row.tier.includes('已建模型');
  const claimsNoModel = /未建同窗模型|僅線索/.test(row.tier);

  if (declaredModeled) {
    matched.modeled_rows += 1;
    check('R3', claimsModel, `「${row.direction}」manifest 有模型，表上卻寫「${row.tier}」`);
    check('R4', !(row.dimensions.includes('待補') && row.headline !== null && /\d+(?:[–-]\d+)?\s*\/\s*10/.test(row.headline) && !row.headline.includes('待補')),
      `「${row.direction}」分項寫了「待補」，結論欄卻給乾淨的分數「${row.headline}」`);
  } else {
    matched.unmodeled_rows += 1;
    check('R5', !claimsModel,
      `「${row.direction}」在 manifest 裡沒有任何同窗模型檔，表上卻宣稱「${row.tier}」`);
    check('R6', claimsNoModel || scoredWithoutModel.has(row.direction),
      `「${row.direction}」證據層級寫「${row.tier}」，既沒說未建模型，也不在允許無模型計分的清單裡`);
    if (!scoredWithoutModel.has(row.direction)) {
      check('R7', row.headline !== null && row.headline.includes('待補'),
        `「${row.direction}」沒有同窗模型，結論欄卻是「${row.headline ?? '(沒有結論欄)'}」——沒有「待補」`);
      check('R8', row.headline !== null && !/\d+(?:[–-]\d+)?\s*\/\s*10/.test(row.headline),
        `「${row.direction}」沒有同窗模型，結論欄卻給了 N/10 分數：「${row.headline}」`);
    }
  }
}

// --- 模型檔要真的存在、而且真的是模型 ----------------------------------------
const seen = new Set();
for (const e of manifest.modeled ?? []) {
  const file = path.join(corpus, e.model);
  if (!check('R9', fs.existsSync(file), `${e.company} 宣稱的模型檔不存在：${e.model}`)) continue;
  let json;
  try { json = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) { fail('R10', `${e.model} 解不開：${err.message}`); checks += 1; continue; }
  const subject = e.company_key ? json.companies?.[e.company_key] : json;
  if (!check('R10', subject && typeof subject === 'object',
    `${e.model} 裡找不到 ${e.company_key ?? '(整份)'} 這個標的`)) continue;
  const text = JSON.stringify(subject);
  check('R11', /"price"|"price_twd"|"price_asof"|"price_snapshot"|"price_date"/.test(text),
    `${e.company} 的 ${e.model} 沒有任何價格基準欄位——同窗模型一定要釘住比較價`);
  matched.model_files += 1;
  seen.add(`${e.company}@${e.model}`);
}
check('R13', seen.size === (manifest.modeled ?? []).length,
  `manifest 有重複的 company@model 組合：${seen.size} vs ${(manifest.modeled ?? []).length}`);

// --- 敘述句自稱的家數必須等於 manifest 的家數 --------------------------------
const claimed = [...html.matchAll(/([0-9]+)\s*家\s*<\/b>?\s*做出同一獲利期間的營運模型/g)]
  .concat([...html.matchAll(/<b>\s*([0-9]+)家\s*<\/b>\s*做出同一獲利期間的營運模型/g)]);
const inline = /([0-9]+)\s*家[^0-9]{0,12}做出同一獲利期間的營運模型/.exec(strip(html));
check('R14', inline !== null, '課稿裡找不到「N家…做出同一獲利期間的營運模型」這句——這支 gate 的數字錨點不見了');
if (inline) {
  check('R15', Number(inline[1]) === (manifest.modeled ?? []).length,
    `課稿寫「${inline[1]}家做出同一獲利期間的營運模型」，manifest 登記 ${(manifest.modeled ?? []).length} 家`);
}
void claimed;

// --- R16-R23：per-model contract ＋ 把表上的數字綁回模型檔自己的算術 ----------
// 為什麼不用共同 schema：十份檔案的情境容器就叫四種名字（results / scenarios / cases /
// case_results），情境鍵也不同（bear,base,bull ／ base,joint_adverse,upside ／ 多一個
// joint_stress）。共同規則只能退化到最小交集，那個交集沒有鑑別力。逐檔 contract 的
// 每一欄都是從實檔讀出來的，改錯就紅。
const comparisonPath = manifest.comparison_row_source
  ? path.join(corpus, manifest.comparison_row_source) : null;
let comparisonRows = new Map();
if (check('R16', !!comparisonPath && fs.existsSync(comparisonPath),
  `manifest 沒指定 comparison_row_source 或該檔不存在：${manifest.comparison_row_source ?? '(未宣告)'}`)) {
  const cmp = JSON.parse(fs.readFileSync(comparisonPath, 'utf8'));
  for (const r of cmp.comparable_models ?? []) comparisonRows.set(String(r.code), r);
  check('R16b', comparisonRows.size > 0, `${manifest.comparison_row_source} 裡沒有 comparable_models`);
}

const rowByDirection = new Map(rows.map(r => [r.direction, r]));
const epsOwners = new Map();  // eps 字面值 -> [登記的模型檔]
const close = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * 1e-9);

for (const e of manifest.modeled ?? []) {
  const who = `${e.company}（${e.direction}）`;
  const c = e.contract;
  // fail closed：沒有 contract 不是「跳過這幾條」，是紅。
  if (!check('R17', c && typeof c === 'object', `${who} 沒有 contract 欄——不得預設放行`)) continue;
  if (!check('R17b', typeof e.printed_label === 'string' && e.printed_label.length > 0,
    `${who} 沒有 printed_label（表上印的簡稱）`)) continue;

  const file = path.join(corpus, e.model);
  if (!fs.existsSync(file)) continue;              // R9 已經記過
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const subject = e.company_key ? json.companies?.[e.company_key] : json;
  if (!subject || typeof subject !== 'object') continue;   // R10 已經記過

  // 交易代號：challengers 那三家用 companies 的鍵綁身分，鍵必須等於公司代號。
  const code = (e.company.match(/(\d{4})/) ?? [])[1] ?? null;
  check('R18', code !== null, `${who} 的 company 字串裡沒有四位數代號`);
  if (e.company_key) {
    check('R18b', e.company_key === code,
      `${who} 的 company_key「${e.company_key}」不等於公司代號「${code}」`);
  }

  // contract 宣告的欄位要真的在那份檔案裡，型別要對。
  const price = subject[c.price_key];
  check('R19', typeof price === 'number' && Number.isFinite(price) && price > 0,
    `${who} 的 ${e.model} 沒有 contract 宣告的價格欄「${c.price_key}」（讀到 ${JSON.stringify(price)}）`);
  if (c.price_asof_key !== null && c.price_asof_key !== undefined) {
    check('R19b', typeof subject[c.price_asof_key] === 'string',
      `${who} 沒有 contract 宣告的價格日期欄「${c.price_asof_key}」`);
  }
  const container = c.cases_key ? subject[c.cases_key] : subject;
  if (!check('R20', container && typeof container === 'object',
    `${who} 沒有 contract 宣告的情境容器「${c.cases_key ?? '(直接掛在標的上)'}」`)) continue;
  for (const caseName of c.required_cases ?? []) {
    check('R20b', container[caseName] && typeof container[caseName] === 'object',
      `${who} 缺 contract 宣告的情境「${caseName}」——空殼 JSON 不算模型`);
  }
  const quoted = container[c.quoted_case];
  if (!check('R20c', quoted && typeof quoted === 'object',
    `${who} 缺被引用的情境「${c.quoted_case}」`)) continue;

  const eps = quoted[c.eps_key];
  if (!check('R21', typeof eps === 'number' && Number.isFinite(eps),
    `${who} 的情境「${c.quoted_case}」沒有 contract 宣告的 EPS 欄「${c.eps_key}」`)) continue;

  // EPS 字面值的所有權：同一個字面值只能屬於一份登記的模型檔。
  const lit = String(eps);
  if (!epsOwners.has(lit)) epsOwners.set(lit, []);
  epsOwners.get(lit).push(`${e.company}@${e.model}`);

  const row = rowByDirection.get(e.direction);
  const cell = row ? row.tier : '';
  const labelHits = cell.split(e.printed_label).length - 1;
  check('R22', labelHits === 1,
    `「${e.direction}」證據層級欄裡「${e.printed_label}」出現 ${labelHits} 次（應為 1）：「${cell}」`);

  if (c.printed_return === false) {
    // 反向也要 fail closed：宣告不印數字，表上就不准冒出數字。
    const after = labelHits === 1 ? cell.slice(cell.indexOf(e.printed_label)) : cell;
    check('R23', !/[+\u2212-]?\d+\.\d{2}\s*%/.test(after),
      `${who} 宣告不印前瞻報酬，表上卻印了數字：「${after}」`);
    check('R23b', !comparisonRows.has(code),
      `${who} 宣告不印前瞻報酬，卻出現在 ${manifest.comparison_row_source} 裡`);
    matched.contract_rows += 1;
    continue;
  }

  const cmpRow = comparisonRows.get(code);
  if (!check('R24', !!cmpRow,
    `${who} 在 ${manifest.comparison_row_source} 裡找不到代號 ${code} 的列`)) continue;
  check('R24b', typeof cmpRow.name === 'string' && cmpRow.name.startsWith(e.printed_label),
    `${who} 表上簡稱「${e.printed_label}」不是 comparison row 名稱「${cmpRow.name}」的前綴`);

  // 這一條是整支 gate 的牙：表上的數字必須由這份模型檔自己的 EPS 算出來。
  check('R25', close(cmpRow.forward_eps, eps),
    `${who} comparison row 的 forward_eps ${cmpRow.forward_eps} 不等於 ${e.model} 的 ${c.quoted_case}.${c.eps_key} = ${eps}——登記的模型檔不是算出表上那個數字的那一份`);
  const pe = c.pe_key ? quoted[c.pe_key] : null;
  check('R25b', close(cmpRow.pe, pe),
    `${who} comparison row 的倍數 ${cmpRow.pe} 不等於模型情境裡的「${c.pe_key}」= ${pe}`);
  check('R26', close(cmpRow.value, cmpRow.forward_eps * cmpRow.pe),
    `${who} comparison row 自己的算術不成立：value ${cmpRow.value} ≠ eps ${cmpRow.forward_eps} × pe ${cmpRow.pe}`);
  check('R26b', close(cmpRow.gap_pct, (cmpRow.value / cmpRow.price - 1) * 100),
    `${who} comparison row 的 gap_pct ${cmpRow.gap_pct} 不等於 value/price−1 = ${(cmpRow.value / cmpRow.price - 1) * 100}`);

  // 表上印的那兩位小數
  const after = cell.slice(cell.indexOf(e.printed_label) + e.printed_label.length);
  const pm = /([+\u2212-])?\s*(\d+\.\d{2})\s*%/.exec(after);
  if (!check('R27', pm !== null,
    `「${e.direction}」的「${e.printed_label}」後面找不到 ±X.XX% 形式的數字：「${after}」`)) continue;
  const printed = (pm[1] === '\u2212' || pm[1] === '-' ? -1 : 1) * Number(pm[2]);
  const expected = Number(cmpRow.gap_pct.toFixed(2)) + 0;
  check('R28', Object.is(printed, expected) || printed === expected,
    `「${e.direction}」表上印「${e.printed_label} ${pm[1] ?? '+'}${pm[2]}%」，${manifest.comparison_row_source} 的 gap_pct 四捨五入後是 ${expected}%`);
  matched.contract_rows += 1;
  matched.arithmetic_bound += 1;
}
for (const [lit, owners] of epsOwners) {
  check('R29', owners.length === 1,
    `EPS 字面值 ${lit} 同時屬於 ${owners.length} 份登記的模型檔：${owners.join('、')}——對應失去鑑別力`);
}

const report = {
  result: failures.length ? 'FAIL' : 'PASS',
  checks, matched, failures,
  claim: '「已建模型」的宣稱對得上 manifest 登記的模型檔，該檔在 corpus 裡存在、解得開、有價格基準，並符合它自己那一份逐檔 contract（情境容器＋必備情境＋EPS 欄＋倍數欄，十份沒有共同 schema 所以不做共同 shape 規則）；而且表上印的 ±X.XX% 必須等於 comparison row 的 gap_pct 四捨五入，該 row 的 forward_eps／pe 必須等於這份模型檔自己那個情境的值，row 內部 value=eps×pe、gap=value/price−1 也要成立，EPS 字面值不得被兩份登記模型共用。**仍然不驗的**：模型的營運假設對不對、EPS 推導本身對不對、那個方向值不值得買；也不驗 comparison row 的 price 是不是當日真實收盤（價格真確性不在這支 gate 的範圍）。同一隻手同時改主稿＋manifest＋模型檔＋comparison row 仍可造出一致的假宣稱，只是代價從「一個 {price:1} 空殼」升到「四處算術自洽且表上要印出公司名」',
};
console.log(JSON.stringify(report, null, 1));
process.exit(failures.length ? 1 : 0);
