// 用正式機 release 的程式離線驗新判斷包：格式、12/9 席位實算、核准關卡。只讀 release 與正式資料。
// 用法：node simulate_release.mjs --release <codeRoot> --inputs <inputs.json> --candidate <bytes/> --base <10/9-c.json> 
//   --sim-root／--sim-pending-root／--sim-1209-root <make_sim_roots.py 產的三個根目錄> --out <結果.json> [--page-out <學員頁預覽.html>]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((rows, item, i, all) => (item.startsWith('--') ? [...rows, [item.slice(2), all[i + 1]]] : rows), []));
const imap = resolve(args.release, 'lecture/新手投資講座/industry-map');
const load = path => import(pathToFileURL(resolve(imap, path)).href);
const { validateJudgment } = await load('lib/judgment-validation.mjs');
const { canonicalJson, sha256 } = await load('lib/core-data.mjs');
const { assemble, calculateDirections, expiredPaths } = await load('pipeline/assemble.mjs');
const { checkApproval } = await load('pipeline/approval-gate.mjs');
const { publicFiles } = await load('pipeline/publish.mjs');
const { scanPageV2Bytes, PAGE_V2_RELEASE_FILES } = await load('render/output-gates-v2.mjs');

const CODES = ['3231', '3017', '6213'];
const ID = '2026-12-12-a';
const inputs = JSON.parse(readFileSync(args.inputs, 'utf8'));
const bytes = readFileSync(resolve(args.candidate, `judgment/${ID}.json`), 'utf8');
const bundle = JSON.parse(bytes);
const baseBytes = readFileSync(args.base, 'utf8');
const base = JSON.parse(baseBytes);
const { rubric, rubricBytes, market, filings } = inputs;
const result = { release: inputs.root.split('/').filter(Boolean).at(-1), marketTradeDate: market.tradeDate,
  bundleSha256: sha256(bytes), validateJudgment: validateJudgment(bundle) === bundle ? 'PASS' : 'FAIL' };

const pick = row => ({ rank: row.scores.rank, total: row.scores.total, breakdown: row.scores.breakdown, seat: row.seat, seatExclusions: row.seatExclusions,
  close: row.close.value, fairValue: row.valuation.fairValue?.display ?? null, upsidePct: row.valuation.upsidePct?.display ?? null,
  quality: row.valuation.quality, majorGaps: row.majorGaps, expired: row.expiry.expired });
const run = (judgment, evaluationDate) => calculateDirections({ judgment, rubric, market, filings, evaluationDate });
const before = run(base, '2026-12-09');
const after = run(bundle, '2026-12-09');
// 修前必須重現正式機 12/9 的結果，不然後面的比較沒有意義。
result.beforeMatchesProduction = before.every(row => {
  const live = inputs.assembled.directions.find(item => item.directionId === row.directionId);
  return live.scores.total === row.scores.total && live.seat === row.seat && live.scores.rank === row.scores.rank;
});
result.directions = Object.fromEntries(after.map(row => [row.representative.code, { direction: row.direction,
  before: pick(before.find(item => item.directionId === row.directionId)), after: pick(row) }]));
const counts = rows => rows.reduce((all, row) => ({ ...all, [row.seat]: (all[row.seat] ?? 0) + 1 }), {});
result.seats = { before: counts(before), after: counts(after) };
result.rankingAfter = [...after].sort((a, b) => a.scores.rank - b.scores.rank).map(row => `${row.scores.rank} ${row.direction} ${row.scores.total} ${row.seat}`);
result.other17Unchanged = after.filter(row => !CODES.includes(row.representative.code)).every(row => {
  const old = before.find(item => item.directionId === row.directionId);
  return old.scores.total === row.scores.total && old.seat === row.seat;
});
result.expiredOnDates = Object.fromEntries(['2026-12-18', '2026-12-31'].map(date => [date, Object.fromEntries(CODES.map(code => [code, expiredPaths(bundle.directions.find(row => row.representative.code === code), date)]))]));

// 敏感度：都只改記憶體裡的副本，不進判斷包。
const seatAt = (code, edit = () => {}, close = null) => {
  const changed = structuredClone(market); const stock = changed.stocks.find(row => row.code === code);
  if (close !== null) stock.close = close;
  const judged = structuredClone(bundle); edit(judged.directions.find(row => row.representative.code === code));
  const row = calculateDirections({ judgment: judged, rubric, market: changed, filings, evaluationDate: '2026-12-09' }).find(item => item.representative.code === code);
  return { close: stock.close, total: row.scores.total, seat: row.seat, valuationPoints: row.scores.breakdown.valuation, fairValue: row.valuation.fairValue?.display, upsidePct: row.valuation.upsidePct?.display };
};
const level = (key, value, gapStatus) => row => Object.assign(row.factors[key], { level: value, gapStatus });
const eps = value => row => { row.valuation.eps.value = value; };
const models = JSON.parse(readFileSync(new URL('./evidence/eps-model.json', import.meta.url), 'utf8')).companies;
// 收盤要漲到多少才換席：以 0.5 元為一格往上找第一個席位改變的價位。
const seatChangeAbove = code => {
  const start = seatAt(code); let close = Math.ceil(Number(start.close) * 2) / 2;
  for (const limit = close * 2; close <= limit; close += 0.5) { const now = seatAt(code, undefined, close); if (now.seat !== start.seat) return now; }
  return null;
};
result.epsVersions = Object.fromEntries(CODES.map(code => [code, {
  adopted: seatAt(code), frozenForecastOnly: seatAt(code, eps(models[code].reproducedEps)),
  supersededTrailing: { eps: models[code].supersededTrailingEps, ...seatAt(code, eps(models[code].supersededTrailingEps)) },
  rebasedOnQ3: { eps: models[code].rebasedEps, ...seatAt(code, eps(models[code].rebasedEps)) } }]));
result.sensitivity = {
  firstSeatChangeAbove: Object.fromEntries(CODES.map(code => [code, seatChangeAbove(code)])),
  wistronTurnZero: seatAt('3231', level('轉', 0, 'pending')),
  avcTurnHalf: seatAt('3017', level('轉', 0.5, 'outlook')),
  iteqTurnZero: seatAt('6213', level('轉', 0, 'pending')),
  iteqPriceHalf: seatAt('6213', level('漲', 0.5, 'pending')),
};

const attempt = fn => { try { const value = fn(); return value?.status ?? 'PASS'; } catch (error) { return `REJECT ${error.message}`; } };
const gate = (root, evaluationDate) => attempt(() => checkApproval({ bundle, bundleBytes: bytes, rubricBytes, root, evaluationDate, runDate: '2026-12-12' }));
result.gate = {
  note: '模擬根目錄放的是假的簽核文件，只證明格式走得通；不是本人核准',
  pendingDraftOnly: gate(args['sim-pending-root'], '2026-12-11'),
  simulatedSigned_20261210: gate(args['sim-root'], '2026-12-10'),
  simulatedSigned_20261218: gate(args['sim-root'], '2026-12-18'),
  simulatedSigned_20261209: gate(args['sim-root'], '2026-12-09'),
};
// 這一版預計掛到 2027-03-19 左右，但規則檔、核准檔與催化都只寫到 2026-12-31；這裡量出過年後會怎樣。
const late = '2027-03-19';
result.afterYearEnd = { date: late, rubricEffectiveTo: rubric.effectiveTo, gate: gate(args['sim-root'], late),
  directions: Object.fromEntries(run(bundle, late).filter(row => CODES.includes(row.representative.code)).map(row => [row.representative.code,
    { total: row.scores.total, seat: row.seat, seatExclusions: row.seatExclusions, expired: row.expiry.expired }])) };
// 12/9 早於核准起日，完整組版另用只改 validFrom 的模擬根目錄；baseline 用正式機同一晚的輸入，驗日差歸因也走得過。
const full = baseline => attempt(() => {
  const built = assemble({ ...inputs, judgment: bundle, judgmentBytes: bytes, runDate: '2026-12-12', root: args['sim-1209-root'], baseline, releaseId: undefined });
  const same = built.assembled.directions.every(row => canonicalJson(pick(row)) === canonicalJson(result.directions[row.representative.code].after));
  // 學員頁：用正式機的產頁與掃描程式，確認新理由文字上得了頁面（財拿滿分時頁面本來就不印理由）。
  const files = publicFiles(built, market, { rubric, rubricBytes });
  const scanned = scanPageV2Bytes(files, { allowedFiles: PAGE_V2_RELEASE_FILES });
  const shown = CODES.every(code => ['轉', '缺', '漲'].every(key => String(files['index.html']).includes(bundle.directions.find(row => row.representative.code === code).factors[key].reason)));
  // 標題：新句子（空間已代入）要在頁面上，10/9 的舊標題不能再出現。
  const page = String(files['index.html']);
  result.headlinesOnPage = Object.fromEntries(CODES.map(code => {
    const text = built.assembled.directions.find(row => row.representative.code === code).headline;
    const old = base.directions.find(row => row.representative.code === code);
    const oldText = old.headlineTemplate.split('{')[0];
    return [code, { text, shown: page.includes(text), oldShown: page.includes(oldText) || page.includes(old.legacy.headline) }];
  }));
  if (args['page-out']) writeFileSync(args['page-out'], files['index.html']);
  return { status: `PASS gates=${built.gates.length} sameAsCalculate=${same} pageScan=${scanned.length} reasonsOnPage=${shown}` };
});
result.fullAssemble = { withoutBaseline: full(null), withProductionBaseline: full({ ...inputs, scope: inputs.scope }) };
writeFileSync(args.out, JSON.stringify(result, null, 2) + '\n');
for (const code of CODES) {
  const row = result.directions[code];
  for (const when of ['before', 'after']) console.log(code, row.direction, when, row[when].total, row[when].seat, row[when].upsidePct + '%', JSON.stringify(row[when].breakdown), JSON.stringify(row[when].seatExclusions), row[when].majorGaps.join('／') || '-');
}
console.log(JSON.stringify({ ...result, directions: undefined }, null, 2));
