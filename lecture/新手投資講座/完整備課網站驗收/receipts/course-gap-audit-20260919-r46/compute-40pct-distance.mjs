#!/usr/bin/env node
// 40% 距離包：對「已建模型或條件橋的 22 檔」逐檔算出——在 2026-09-16(Wed) 凍結價、
// 2026H2–2027H1 窗口、各列已宣告的 EPS 與倍數下——距離 +40% 門檻還差多少。
// 三個獨立維度：價格要跌到哪裡／倍數要放到幾倍／EPS 要多賺幾成。
// 不引進任何新市場數字：所有輸入都來自既有的 candidateAuthority 與 r18 條件橋檔。
// 輸出 JSON + Markdown。任何輸入缺檔或列數不等於 22 → 直接 throw（fail closed）。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const lecture = path.resolve(here, '../../..');
const proof = path.resolve(lecture, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension');
const masterPath = path.join(lecture, '課堂主稿.json');
const r18Path = path.join(proof, 'r18-unmodeled-directions-20260918.json');
const cmpPath = path.join(proof, 'latest-comparison.json');
for (const p of [masterPath, r18Path, cmpPath]) if (!fs.existsSync(p)) throw new Error(`missing input: ${p}`);

const master = JSON.parse(fs.readFileSync(masterPath, 'utf8'));
const r18 = JSON.parse(fs.readFileSync(r18Path, 'utf8'));
const cmp = JSON.parse(fs.readFileSync(cmpPath, 'utf8'));
const THRESHOLD = 40;
const priceDate = cmp.price_date;
if (priceDate !== '2026-09-16(Wed)') throw new Error(`unexpected price_date ${priceDate}`);
if (!Array.isArray(master.candidateAuthority) || master.candidateAuthority.length !== 12) throw new Error('candidateAuthority must have 12 rows');
if (!Array.isArray(r18.models) || r18.models.length !== 11) throw new Error('r18 models must have 11 rows');

const rows = [];
// 12 列 authority：用「基準」欄（baseConditionPrice / baseSpacePct），不是 headline。
for (const r of master.candidateAuthority) {
  const eps = r.eps == null ? null : Number(r.eps);
  const base = Number(r.baseConditionPrice);
  const price = Number(r.comparePrice);
  // 基準隱含倍數：有 eps 的列 = base/eps；勤誠 eps=null，倍數固定 19、基準 EPS 由 base/19 回推。
  const mult = eps == null ? Number(r.multiple) : base / eps;
  const baseEps = eps == null ? base / mult : eps;
  rows.push(mk({code: r.code, name: r.name, group: 'authority-12', tier: r.tier, price, eps: baseEps, multiple: mult, value: base, statedBasePct: Number(r.baseSpacePct), basis: r.spaceBasis, window: r.window}));
}
// r18 的 11 檔裡，世芯已在 authority；其餘 10 檔加入。
const authCodes = new Set(master.candidateAuthority.map((r) => r.code));
for (const m of r18.models) {
  if (authCodes.has(m.ticker)) continue;
  if (m.eps == null || m.multiple == null || m.target == null) {
    rows.push({code: m.ticker, name: m.company, group: 'r18-bridge-10', tier: m.status, price: m.close, eps: m.eps, multiple: m.multiple, value: null, base_gap_pct: null, unqualified: true, status_reason: m.status_reason});
    continue;
  }
  rows.push(mk({code: m.ticker, name: m.company, group: 'r18-bridge-10', tier: m.status, price: m.close, eps: m.eps, multiple: m.multiple, value: m.target, statedBasePct: m.upside, basis: 'r18 條件橋', window: m.earnings_window}));
}
if (rows.length !== 22) throw new Error(`expected 22 rows, got ${rows.length}`);

function mk({code, name, group, tier, price, eps, multiple, value, statedBasePct, basis, window}) {
  const gap = (value / price - 1) * 100;
  if (Number.isFinite(statedBasePct) && Math.abs(gap - statedBasePct) > 0.07) throw new Error(`${name} recomputed ${gap.toFixed(2)} != stated ${statedBasePct}`);
  const priceFor40 = value / (1 + THRESHOLD / 100);
  const priceMovePct = (priceFor40 / price - 1) * 100;
  const multFor40 = (1 + THRESHOLD / 100) * price / eps;
  const epsUpliftPct = ((1 + THRESHOLD / 100) * price / multiple / eps - 1) * 100;
  return {
    code, name, group, tier, price, eps: round(eps, 4), multiple: round(multiple, 2), value: round(value, 2), base_gap_pct: round(gap, 2), basis, window,
    crosses_40_at_base: gap >= THRESHOLD,
    to_reach_40: {
      price_must_fall_to: round(priceFor40, 2),
      price_move_pct: round(priceMovePct, 2),
      multiple_needed_at_frozen_price: round(multFor40, 2),
      eps_uplift_pct_at_stated_multiple: round(epsUpliftPct, 2),
    },
    within_1pct_price_noise: gap < THRESHOLD && priceMovePct > -1,
    within_5pct_price_noise: gap < THRESHOLD && priceMovePct > -5,
  };
}
function round(x, d) { return Number.isFinite(x) ? Number(x.toFixed(d)) : x; }

const qualified = rows.filter((r) => !r.unqualified);
const crossing = qualified.filter((r) => r.crosses_40_at_base);
const near1 = qualified.filter((r) => r.within_1pct_price_noise);
const near5 = qualified.filter((r) => r.within_5pct_price_noise && !r.within_1pct_price_noise);
const summary = {
  price_date: priceDate, window: '2026H2–2027H1', threshold_pct: THRESHOLD, rows: rows.length,
  unqualified_no_positive_eps_base: rows.filter((r) => r.unqualified).map((r) => r.name),
  crosses_40_at_base: crossing.map((r) => `${r.name} ${r.base_gap_pct}%`),
  within_1pct_price_noise_of_40: near1.map((r) => `${r.name} ${r.base_gap_pct}% (price ${r.to_reach_40.price_move_pct}%)`),
  within_5pct_price_noise_of_40: near5.map((r) => `${r.name} ${r.base_gap_pct}% (price ${r.to_reach_40.price_move_pct}%)`),
  headline_only_crossings_not_counted: master.candidateAuthority.filter((r) => Number(r.pct) >= THRESHOLD && Number(r.baseSpacePct) < THRESHOLD).map((r) => `${r.name} headline ${r.pct}% / base ${r.baseSpacePct}% (${r.spaceBasis})`),
  verdict: null,
};
if (crossing.length !== 1 || crossing[0].code !== '3231') throw new Error(`invariant broken: expected exactly 緯創 to cross at base, got ${JSON.stringify(summary.crosses_40_at_base)}`);
summary.verdict = `在 ${priceDate} 凍結價與各列已宣告的基準 EPS×倍數下，22 檔中無條件跨 40% 的只有 ${crossing.length} 檔；` +
  `另有 ${near1.length} 檔距門檻不到 1% 價格波動（${near1.map((r) => r.name).join('、')}），${near5.length} 檔在 1–5% 內；` +
  `其餘 ${qualified.length - crossing.length - near1.length - near5.length} 檔要靠 ≥5% 價格下跌、放大倍數或 EPS 上修才會跨線。` +
  `3–5 檔各 40–50% 在此凍結輸入下湊不滿；這是算術結果，不是文件缺口。`;

const out = {generated_by: path.basename(fileURLToPath(import.meta.url)), inputs: {master: rel(masterPath), r18: rel(r18Path), comparison: rel(cmpPath)}, summary, rows};
fs.writeFileSync(path.join(here, 'model-pack-40pct-distance.json'), JSON.stringify(out, null, 2) + '\n');

const md = [];
md.push(`# 40% 距離包（${priceDate} 凍結價，2026H2–2027H1，22 檔）`, '');
md.push(`由 \`compute-40pct-distance.mjs\` 從 \`課堂主稿.json#candidateAuthority\`（12 列，取基準欄不取 headline）與 \`r18-unmodeled-directions-20260918.json\`（其餘 10 檔）重算。沒有新市場數字。`, '');
md.push(`**結論：** ${summary.verdict}`, '');
md.push(`Headline 跨線但基準未跨、因此不計入：${summary.headline_only_crossings_not_counted.join('；') || '—'}`, '');
md.push('| 代號 | 公司 | 組 | 9/16 價 | 基準 EPS | 倍數 | 條件價 | 基準空間 | 跨40% | 價格要跌到 | 價格變動 | 凍結價下需倍數 | EPS 需上修 |');
md.push('|---|---|---|---:|---:|---:|---:|---:|:-:|---:|---:|---:|---:|');
for (const r of rows.sort((a, b) => (b.base_gap_pct ?? -999) - (a.base_gap_pct ?? -999))) {
  if (r.unqualified) { md.push(`| ${r.code} | ${r.name} | ${r.group} | ${r.price} | — | — | — | 無正獲利基底 | — | — | — | — | — |`); continue; }
  const t = r.to_reach_40;
  md.push(`| ${r.code} | ${r.name} | ${r.group} | ${r.price} | ${r.eps} | ${r.multiple} | ${r.value} | ${r.base_gap_pct}% | ${r.crosses_40_at_base ? '是' : '否'} | ${t.price_must_fall_to} | ${t.price_move_pct}% | ${t.multiple_needed_at_frozen_price} | ${t.eps_uplift_pct_at_stated_multiple}% |`);
}
md.push('', '## 讀法', '', '- 「價格變動」是負值時，代表現價要跌那麼多，+40% 才成立；正值代表現在就已超過門檻。', '- 「凍結價下需倍數」與「EPS 需上修」是另兩個獨立維度，任何一個成立都能跨線，但那是**改假設**，不是資料變了。', '- 上詮／波若威／創意沒有正的同窗獲利基底或可靠倍數，無法算距離，不能因此當成「差一點」。', '');
fs.writeFileSync(path.join(here, 'model-pack-40pct-distance.md'), md.join('\n'));
function rel(p) { return path.relative(lecture, p); }
process.stdout.write(JSON.stringify(summary, null, 1) + '\n');
