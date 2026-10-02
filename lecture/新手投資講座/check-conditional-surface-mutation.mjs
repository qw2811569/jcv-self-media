#!/usr/bin/env node
/**
 * 三份出貨面各自做一次 bare-prose mutation。只刪掉世芯條件段落的 25 倍，
 * 其餘文件與候選籃子不動；surface gate 必須從外面把它抓出來。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {withTemporaryEdits} from './temp-mutation.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(C, '../../../..');
const gate = path.join(C, 'check-conditional-surface.mjs');
const sourceFiles = ['奎叔完整備課-2026-09-15.html', '分享教材/after-class.html', '分享教材/classroom.html'];
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'conditional-surface-mutation-'));
const run = () => spawnSync(process.execPath, [gate], {cwd: C, env: {...process.env, SHIPPED_HTML_DIR: temp}, encoding: 'utf8'});
for (const name of sourceFiles) {
  const target = path.join(temp, name);
  fs.mkdirSync(path.dirname(target), {recursive: true});
  fs.copyFileSync(path.join(C, name), target);
}
const baseline = run();
if (baseline.status !== 0) throw new Error(`surface baseline is red: ${baseline.stderr || baseline.stdout}`);

const results = [];
for (const name of sourceFiles) {
  const target = path.join(temp, name);
  const raw = fs.readFileSync(target, 'utf8');
  const blocks = /<(p|tr)\b[^>]*>[\s\S]*?<\/\1>/gi;
  let changed = false;
  const mutated = raw.replace(blocks, (block) => {
    const candidateMarker = /世芯(?:-KY)?(?:\s*3661)?/;
    if (changed || !candidateMarker.test(block) || !/[+＋]43\.02%/.test(block)) return block;
    const next = block.replace(/25\s*倍/g, '倍數');
    if (next === block) return block;
    changed = true;
    return next;
  });
  if (!changed) throw new Error(`could not find the 3661 conditional block in ${name}`);
  fs.writeFileSync(target, mutated);
  const result = run();
  if (result.status === 0) throw new Error(`bare-prose mutation survived on ${name}`);
  if (!/3661.*canonical anchor|3661.*headline/.test(`${result.stdout}\n${result.stderr}`)) {
    throw new Error(`mutation on ${name} failed for an unrelated reason: ${result.stdout}\n${result.stderr}`);
  }
  results.push({name, status: 'KILLED'});
  fs.writeFileSync(target, raw);
}
// ── R44：不帶正號的那一半版面 ──────────────────────────────────────────────
// 舊版只認 renderPct()（帶「+」）的寫法，2344 有 8 個語意區塊、2376 的投影兩處
// 都只印不帶正號的形式，等於作者用排版就能決定要不要被稽核。這支 mutant 專打
// 那條路徑：留下不帶正號的 39.30%、拿掉同區塊裡唯一的 40.41% anchor。
const UNSIGNED_ANCHOR = "39.30%到40.41%之間";
for (const name of ["奎叔完整備課-2026-09-15.html", "分享教材/after-class.html"]) {
  const target = path.join(temp, name);
  const raw = fs.readFileSync(target, "utf8");
  if (raw.split(UNSIGNED_ANCHOR).length - 1 !== 1) throw new Error(`unsigned-prose anchor "${UNSIGNED_ANCHOR}" is not unique in ${name}; this mutant lost its target`);
  fs.writeFileSync(target, raw.replace(UNSIGNED_ANCHOR, () => "39.30%附近"));
  const result = run();
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.status === 0) throw new Error(`unsigned-prose mutation survived on ${name}: a headline printed without a plus sign is not audited`);
  if (!/2344 prints a conditional headline without a canonical anchor/.test(output)) throw new Error(`unsigned-prose mutation on ${name} failed for an unrelated reason: ${output.slice(0, 400)}`);
  results.push({name: `unsigned-prose-headline:${name}`, status: "KILLED"});
  fs.writeFileSync(target, raw);
}

// ── R44：列舉之外的散文，以及一整面靜默消失 ──────────────────────────────
// 前者：奎叔完整備課與課後包各有一段 2376 的條件 headline 長在裸容器裡、用
// <br><br> 分段，不在原本的標籤列舉內（實測 9 次印出只掃到 7 次）。
// 後者：range 形式的 pattern 原本拼成 "+39.30%–40.41%"（renderPct 自己就帶 %），
// 從沒命中過，於是 2344 在投影面是零覆蓋——而零覆蓋長得跟「全部通過」一樣。
const ESCAPED_PROSE = "空間約39.14–40.00%";
for (const name of ["奎叔完整備課-2026-09-15.html", "分享教材/after-class.html"]) {
  const target = path.join(temp, name);
  const raw = fs.readFileSync(target, "utf8");
  if (raw.split(ESCAPED_PROSE).length - 1 !== 1) throw new Error(`escaped-prose anchor is not unique in ${name}; this mutant lost its target`);
  fs.writeFileSync(target, raw.replace(ESCAPED_PROSE, () => "技嘉的外部情境約40.00%"));
  const result = run();
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.status === 0) throw new Error(`escaped-prose mutation survived on ${name}: a headline in a bare container is not audited`);
  if (!/2376 prints a conditional headline without a canonical anchor/.test(output)) throw new Error(`escaped-prose mutation on ${name} failed for an unrelated reason: ${output.slice(0, 400)}`);
  results.push({name: `escaped-container-prose:${name}`, status: "KILLED"});
  fs.writeFileSync(target, raw);
}

{
  const name = "分享教材/classroom.html";
  const target = path.join(temp, name);
  const raw = fs.readFileSync(target, "utf8");
  // 8210 現在同時出現在候選表與假設比較頁；移除整面的 headline，
  // 才能繼續驗證「零覆蓋不得被當成通過」，不能只刪掉其中一份。
  const anchor = "＋41.13%";
  if (!raw.includes(anchor)) throw new Error("vacuous-surface headline is absent in classroom.html; this mutant lost its target");
  fs.writeFileSync(target, raw.replaceAll(anchor, "上行情境待獲利驗證"));
  const result = run();
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.status === 0) throw new Error("vacuous-surface mutation survived: a row that stops appearing on a surface passes the row rule for free");
  if (!/8210 conditional headline .* does not appear on this shipped surface at all/.test(output)) throw new Error(`vacuous-surface mutation failed for an unrelated reason: ${output.slice(0, 400)}`);
  results.push({name: "vacuous-surface-row:分享教材/classroom.html", status: "KILLED"});
  fs.writeFileSync(target, raw);
}

fs.rmSync(temp, {recursive: true, force: true});

// ── R44：surface_anchor_terms 自己的三支牙 ────────────────────────────────
// 這個欄位是 R43 之後新開的，它讓作者可以直接宣告一段自由文字當出貨面 anchor。
// 實測宣告 ["39.30"]（headline 自己）或 ["%"] 會讓整支 gate 全綠——R43 §2 反駁①②
// 關掉的 class 從新的門走回來。下面三支從**真的 canonical**改起（withTemporaryEdits
// 落地備份＋訊號還原＋還原後逐 byte 驗），gate 讀的是它平常讀的那份檔。
const basketPath = path.resolve(C, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json');
const basketRaw = fs.readFileSync(basketPath, 'utf8');
const runReal = () => spawnSync(process.execPath, [gate], {cwd: C, encoding: 'utf8'});
const realBaseline = runReal();
if (realBaseline.status !== 0) throw new Error(`canonical baseline is red, so every mutant would look killed: ${realBaseline.stderr || realBaseline.stdout}`);

const canonicalCases = [
  ['headline-as-surface-anchor', /is already satisfied by a bare/, (json) => {
    json.candidates.find((row) => row.code === '2344').surface_anchor_terms = ['39.30'];
  }],
  ['numberless-surface-anchor', /carries no number/, (json) => {
    json.candidates.find((row) => row.code === '2344').surface_anchor_terms = ['%'];
  }],
  ['unsourced-surface-anchor', /which canonical never records/, (json) => {
    const row = json.candidates.find((candidate) => candidate.code === '2344');
    const before = row.condition;
    row.condition = row.condition.replace('轉換價假設 150–220 元逐列展開', '轉換價尚未公告');
    if (row.condition === before) throw new Error('2344 condition no longer carries the 150–220 provenance clause; this mutant lost its anchor');
  }],
];
for (const [name, signature, mutate] of canonicalCases) {
  const outcome = withTemporaryEdits({
    backupDir: path.join(root, '.tmp', 'conditional-surface-canonical-mutation', name),
    files: [basketPath],
    apply: () => {
      const json = JSON.parse(basketRaw);
      mutate(json);
      fs.writeFileSync(basketPath, `${JSON.stringify(json, null, 2)}\n`);
    },
    run: () => {
      const probe = runReal();
      const output = `${probe.stdout}\n${probe.stderr}`;
      if (probe.status === 0) throw new Error(`surface_anchor_terms mutation survived: ${name}`);
      if (!signature.test(output)) throw new Error(`${name} failed for an unrelated reason: ${output.slice(0, 400)}`);
      return (output.split('\n').find((line) => /Error:/.test(line)) || '').trim();
    },
  });
  results.push({name, status: 'KILLED', error: outcome});
}
if (fs.readFileSync(basketPath, 'utf8') !== basketRaw) throw new Error('canonical basket was not restored byte-for-byte');

console.log(JSON.stringify({result: 'PASS', mutations: results, contract: 'a bare conditional headline in any shipped semantic block is rejected, and a surface anchor term that the canonical row never states cannot stand in for one'}));
