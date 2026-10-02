#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const C = path.dirname(fileURLToPath(import.meta.url));
const masterPath = path.join(C, '課堂主稿.json');
const masterRaw = fs.readFileSync(masterPath, 'utf8');
const basketPath = path.resolve(C, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conditional-appendix-mutant-'));
const decisive = (output) => (output.split('\n').find((line) => /Error:|AssertionError/.test(line)) || output.trim().split('\n').at(-1) || '').trim();
const cases = [
  {
    name: 'bare-conditional-cell',
    oldText: '<tr><td><b>條件</b><br><span class="note">情境敏感</span></td><td>勤誠 8210</td><td>2026H2 EPS 為 H1（21.83 元）的 1.25 倍（基準）／1.5 倍（上行）</td><td>（19 倍情境）</td><td>基準 1,142.52 元／上行 1,246.21 元</td><td>883 元</td><td><b>基準 +29.39%／上行 +41.13%</b></td><td>基準未跨線，只有 1.5 倍的上行情境才跨線</td><td>7、8月月均營收為H1月均的0.99倍；1.25倍基準也需要後續加速支持；需驗證 H2 EPS 是否達 H1 的 1.5 倍</td><td>1.00 倍情境只有 +17.65%</td><td>九月底拉貨；CSP ASIC 與水冷機櫃認列</td></tr>',
    newText: '<tr><td>條件</td><td>勤誠 8210</td><td>+41.13%</td></tr>',
  },
  {
    name: 'bare-sensitivity-cell',
    oldText: '<tr><td><b>條件</b><br><span class="note">倍數敏感</span></td><td>世芯-KY 3661</td><td>2026H2–2027H1</td><td>191.36 元 × 25 倍</td><td>4,784.00 元</td><td>3,345 元</td><td><b>+43.02%</b></td><td>達標，<b>但只在 25 倍成立</b></td><td>25 倍研究定價要贏過倍數對決</td><td>退到 20 倍只剩 +14.4%；單一專案 tape-out 遞延（1Q26 曾因此營收年減 58.5%）</td><td>10/05 九月營收；Q3 毛利是否守住 21–27%</td></tr>',
    newText: '<tr><td>條件</td><td>世芯-KY 3661</td><td>+43.02%</td></tr>',
  },
];
const results = [];
// R43：出貨面那兩份 HTML 以前一支 checked-in mutation 都沒有。harness 只設
// LESSON_MASTER_PATH，而 gate 在那個模式下整段跳過出貨面——三個 surface 裡只有
// 主稿被證明過有牙。現在把兩份 HTML 複製到暫存目錄再 mutate，工作樹裡的出貨檔
// 一個 byte 都不動。
const shippedNames = ['奎叔完整備課-2026-09-15.html', '分享教材/after-class.html'];
const shippedRow = {
  old: '<tr><td><b>勤誠8210</b><br>條件敏感</td><td>883</td><td>基準 1,142.52／<b>+29.39%</b>；上行 1,246.21／<b>+41.13%</b></td><td>19倍下：基準為2026H2 EPS達H1的1.25倍（7、8月月均營收僅為H1的0.99倍，基準也待後續加速支持）；+41.13%須達1.5倍，現有資料不支持把它當基準；1.0倍只有+17.65%</td><td>9月底拉貨、CSP ASIC／水冷認列</td></tr>',
  new: '<tr><td><b>勤誠8210</b><br>條件敏感</td><td>883</td><td><b>+41.13%</b></td><td>19倍敏感度</td><td>9月底拉貨</td></tr>',
};
const shippedWinbondFixedRow = '<tr><td>華邦電 2344<br>169.00</td><td>29.43 × 8</td><td>235.42<br><b>+39.30%</b></td><td>8.04倍</td><td>8倍研究定價；現行 base 採新國內CB低緣全轉（150元）39.30%，未稀釋歷史值另列</td></tr>';
const runShippedMutation = (name, targetName) => {
  const surfaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conditional-appendix-surface-'));
  try {
    for (const relative of shippedNames) {
      const source = path.join(C, relative);
      const destination = path.join(surfaceDir, relative);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      const raw = fs.readFileSync(source, 'utf8');
      if (relative !== targetName) { fs.writeFileSync(destination, raw); continue; }
      const hits = raw.split(shippedRow.old).length - 1;
      if (hits !== 1) throw new Error(`${name}: mutation anchor hit ${hits} times in ${relative}, expected 1`);
      fs.writeFileSync(destination, raw.split(shippedRow.old).join(shippedRow.new));
    }
    const result = spawnSync(process.execPath, [path.join(C, 'check-conditional-appendix.mjs')], {
      cwd: C,
      env: { ...process.env, SHIPPED_HTML_DIR: surfaceDir },
      encoding: 'utf8',
    });
    const output = `${result.stdout}\n${result.stderr}`;
    if (result.status === 0) throw new Error(`shipped-surface mutation survived: ${name}`);
    if (!new RegExp(`${targetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: 8210 prints`).test(output)) {
      throw new Error(`${name} failed for an unrelated reason: ${output}`);
    }
    return { name, exit_code: result.status, error: decisive(output) };
  } finally {
    fs.rmSync(surfaceDir, { recursive: true, force: true });
  }
};
const runWinbondFixedMutation = (name, mutate, targetName) => {
  const surfaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conditional-appendix-winbond-'));
  try {
    for (const relative of shippedNames) {
      const source = path.join(C, relative);
      const destination = path.join(surfaceDir, relative);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      const raw = fs.readFileSync(source, 'utf8');
      if (relative !== targetName) { fs.writeFileSync(destination, raw); continue; }
      const hits = raw.split(shippedWinbondFixedRow).length - 1;
      if (hits !== 1) throw new Error(`${name}: Winbond mutation anchor hit ${hits} times in ${relative}, expected 1`);
      fs.writeFileSync(destination, raw.replace(shippedWinbondFixedRow, mutate(shippedWinbondFixedRow)));
    }
    const result = spawnSync(process.execPath, [path.join(C, 'check-conditional-appendix.mjs')], {
      cwd: C,
      env: { ...process.env, SHIPPED_HTML_DIR: surfaceDir },
      encoding: 'utf8',
    });
    const output = `${result.stdout}\n${result.stderr}`;
    if (result.status === 0) throw new Error(`Winbond fixed-scenario mutation survived: ${name}`);
    if (!/奎叔完整備課-2026-09-15\.html: 2344 prints/.test(output)) {
      throw new Error(`${name} failed for an unrelated reason: ${output}`);
    }
    return { name, exit_code: result.status, error: decisive(output) };
  } finally {
    fs.rmSync(surfaceDir, { recursive: true, force: true });
  }
};
// canonical 宣告必須可反證：宣告 headline 自己當 qualifier_term，在 R43 修法前
// 會讓整條規則對這一列失效（實測 bare row + terms=["41.13"] 兩支 gate 都 PASS）。
const runBasketMutation = (name, mutate, pattern) => {
  const basketDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conditional-appendix-basket-'));
  try {
    const copy = JSON.parse(fs.readFileSync(basketPath, 'utf8'));
    mutate(copy);
    const mutantPath = path.join(basketDir, `${name}.json`);
    fs.writeFileSync(mutantPath, JSON.stringify(copy, null, 2));
    const result = spawnSync(process.execPath, [path.join(C, 'check-conditional-appendix.mjs')], {
      cwd: C,
      env: { ...process.env, CANDIDATE_BASKET_PATH: mutantPath },
      encoding: 'utf8',
    });
    const output = `${result.stdout}\n${result.stderr}`;
    if (result.status === 0) throw new Error(`basket mutation survived: ${name}`);
    if (!pattern.test(output)) throw new Error(`${name} failed for an unrelated reason: ${output}`);
    return { name, exit_code: result.status, error: decisive(output) };
  } finally {
    fs.rmSync(basketDir, { recursive: true, force: true });
  }
};
try {
  for (const item of cases) {
    const mutant = JSON.parse(masterRaw);
    const extension = mutant.extensions?.find((entry) => entry.id === 'tiered-decision-table');
    if (!extension) throw new Error(`${item.name}: tiered-decision-table extension is missing`);
    if (extension.html.split(item.oldText).length - 1 !== 1) throw new Error(`${item.name}: mutation anchor is not unique in tiered-decision-table`);
    extension.html = extension.html.replace(item.oldText, item.newText);
    const mutantPath = path.join(dir, `${item.name}.json`);
    fs.writeFileSync(mutantPath, JSON.stringify(mutant));
    const result = spawnSync(process.execPath, [path.join(C, 'check-conditional-appendix.mjs')], {
      cwd: C,
      env: { ...process.env, LESSON_MASTER_PATH: mutantPath },
      encoding: 'utf8',
    });
    const output = `${result.stdout}\n${result.stderr}`;
    if (result.status === 0) throw new Error(`conditional-appendix mutation survived: ${item.name}`);
    if (!/canonical anchor|qualifier_terms|conditional appendix/.test(output)) throw new Error(`${item.name} failed for an unrelated reason: ${output}`);
    results.push({ name: item.name, exit_code: result.status, error: decisive(output) });
  }
  {
    const mutant = JSON.parse(masterRaw);
    const extension = mutant.extensions?.find((entry) => entry.id === 'tiered-decision-table');
    const rangeNeedle = '+39.30%～+40.41%';
    const rangeRow = extension?.html.match(/<tr>[\s\S]*?<\/tr>/g)?.find((row) => row.includes('2344') && row.includes(rangeNeedle));
    if (!rangeRow) throw new Error('range-anchor-removal: expected one canonical 2344 range row');
    extension.html = extension.html.replace(rangeRow, rangeRow.replaceAll('40.41', '40.00'));
    const mutantPath = path.join(dir, 'range-anchor-removal.json');
    fs.writeFileSync(mutantPath, JSON.stringify(mutant));
    const result = spawnSync(process.execPath, [path.join(C, 'check-conditional-appendix.mjs')], {
      cwd: C,
      env: { ...process.env, LESSON_MASTER_PATH: mutantPath },
      encoding: 'utf8',
    });
    const output = `${result.stdout}\n${result.stderr}`;
    if (result.status === 0) throw new Error('range-anchor mutation survived');
    if (!/2344 prints/.test(output)) throw new Error(`range-anchor-removal failed for an unrelated reason: ${output}`);
    results.push({ name: 'range-anchor-removal', exit_code: result.status, error: decisive(output) });
  }
  results.push(runShippedMutation('bare-row-private-coach', '奎叔完整備課-2026-09-15.html'));
  results.push(runShippedMutation('bare-row-after-class', '分享教材/after-class.html'));
  for (const [name, mutate] of [
    ['remove-conversion-price', (row) => row.replace('（150元）', '（轉換價未定）')],
    ['remove-low-end-full-conversion', (row) => row.replace('低緣全轉', 'CB敏感度')],
    ['change-conversion-price', (row) => row.replace('150元', '180元')],
    ['change-eps', (row) => row.replace('29.43', '29.00')],
    ['change-value', (row) => row.replace('235.42', '236.42')],
    ['change-base-price', (row) => row.replace('169.00', '170.00')],
    ['bare-headline-only', () => '<tr><td>華邦電 2344</td><td><b>+39.30%</b></td></tr>'],
  ]) {
    results.push(runWinbondFixedMutation(`winbond-${name}`, mutate, '奎叔完整備課-2026-09-15.html'));
  }
  results.push(runBasketMutation('toothless-qualifier-term',
    (copy) => { copy.candidates.find((row) => row.code === '8210').qualifier_terms = ['41.13']; },
    /already satisfied by a bare/));
  results.push(runBasketMutation('free-text-only-label',
    (copy) => {
      const row = copy.candidates.find((entry) => entry.code === '8210');
      row.space_label = '條件+41.13%';
      row.qualifier_terms = ['條件'];
    },
    /yields no numeric or multiple anchor/));
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(JSON.stringify({ result: 'PASS', mutations: results, contract: 'bare conditional appendix rows fail before publication on all three surfaces, and a canonical declaration cannot disarm the rule' }));
