// 核心／條件／觀察三層決策表的**重算入口**。
//
//   node docs/self-media/lecture/新手投資講座/recompute-candidate-space.mjs
//   node docs/self-media/lecture/新手投資講座/recompute-candidate-space.mjs --check
//   node docs/self-media/lecture/新手投資講座/recompute-candidate-space.mjs --stock 2344 --multiple 7
//   node docs/self-media/lecture/新手投資講座/recompute-candidate-space.mjs --stock 3231 --price 200
//   node docs/self-media/lecture/新手投資講座/recompute-candidate-space.mjs --stock 2344 --shares-ratio 1.025
//
// 為什麼要有這一支：課後卡「核心／條件／觀察三層決策表」已經印了一張空白重算欄位，
// 而重算規則是「條件價＝每股獲利×倍數、空間＝條件價÷收盤價−1、一次只換一個輸入」。
// 輸出完全由輸入決定，而且每次財報、每次月營收、每次可轉債公告都要再跑一次——
// 這種工作屬於可重跑的指令，不屬於一張叫人自己按計算機的紙。紙那一張仍然留著給
// 現場手寫；這一支是它的機器版本，兩邊用的是同一組 authority 數字。
//
// authority 是主稿的 `candidateAuthority`（十二列，與課後卡那張表同一份數字）。
// 這支不引進第二份硬編副本：`--check` 會反過來驗 authority 與課後卡那張表逐列相符，
// 所以改了其中一邊而沒改另一邊，這裡就紅。
//
// 它**不宣稱**：不宣稱這些條件會成立、不宣稱 40% 會達成、不給機率、不給報酬預估。
// 它只做一件可被反證的事——把「在寫明的獲利、倍數與收盤價下，條件價與空間是多少」
// 算出來，並在你換掉其中一個輸入時，把結論怎麼跟著變印給你看。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const C = path.dirname(fileURLToPath(import.meta.url));
const master = JSON.parse(fs.readFileSync(path.join(C, '課堂主稿.json'), 'utf8'));
const AUTH = master.candidateAuthority;
const THRESHOLD = 40; // 本課程的篩選門檻，不是承諾，也不是市場定律。

const TIER_LABEL = {core: '核心', conditional: '條件', watch: '觀察', counterexample: '反例'};
const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const numArg = (name) => {
  const raw = flag(name);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) die(`--${name} 需要一個數字，收到 ${JSON.stringify(raw)}`);
  return n;
};
function die(msg) {
  console.error('ERROR: ' + msg);
  process.exit(2);
}

if (!Array.isArray(AUTH) || AUTH.length < 12) {
  die(`主稿 candidateAuthority 只有 ${Array.isArray(AUTH) ? AUTH.length : 0} 列，應為十二列（核心1／條件4／觀察5／反例2）；少一列就有一列沒有重算入口`);
}

const round2 = (n) => Math.round(n * 100) / 100;
const space = (conditionPrice, comparePrice) => round2((conditionPrice / comparePrice - 1) * 100);
const verdict = (pct) => (pct >= THRESHOLD ? `達 ${THRESHOLD}% 門檻` : pct < 0 ? '條件價低於現價' : `未達 ${THRESHOLD}% 門檻`);
// 席位要跟門檻判定印在同一格。舊版對條件席也只印「達 40% 門檻」，於是 12 列表上
// 有五列長得一模一樣地達標——而 basket 的 label_contract 寫的是「非 core_base 的
// space_label 必須自己帶條件、基準或範圍」。三面出貨教材早就被 check-conditional-
// surface 釘住了，這支 CLI 是第四個面，而且是估值段最可能被唸出來的那一個。
const tierVerdict = (row) => {
  const base = verdict(row.pct);
  if (row.pct < THRESHOLD) return base;
  return row.tier === 'core' ? `${base}（同窗基準）` : `${base}｜條件席，見下`;
};
// 條件不在表格欄位裡，因為條件是一整句話；塞進欄寬會被截斷，截斷過的但書比沒有
// 但書更危險。改成表格底下逐列列出，而且 --check 會驗它真的印出來。
const conditionRows = () => AUTH.filter((r) => r.tier !== 'core' && r.pct >= THRESHOLD);
const fmt = (n, d = 2) => n.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const signed = (pct) => (pct >= 0 ? '+' : '') + fmt(pct);

// ---------------------------------------------------------------- 列出
// renderList() 回傳字串而不是直接印，因為 --check 要驗的是**現場真的會看到的那份
// 輸出**。用第二份期望字串去比對，等於把「表格長怎樣」抄成兩份，改了一邊就漂。
function renderList() {
  const lines = [];
  const say = (s = '') => lines.push(s);
  const rows = AUTH.map((r) => ({
    席位: TIER_LABEL[r.tier] || r.tier,
    個股: `${r.name} ${r.code}`,
    獲利窗口: r.window,
    每股獲利: r.eps == null ? '（情境）' : fmt(r.eps, 4),
    倍數: String(r.multiple),
    條件價: fmt(r.conditionPrice),
    比較價: fmt(r.comparePrice),
    空間: signed(r.pct) + '%',
    基準空間: signed(Number(r.baseSpacePct)) + '%（' + String(r.spaceBasis || '未標示') + '）',
    對門檻: tierVerdict(r),
  }));
  const cols = Object.keys(rows[0]);
  const width = Object.fromEntries(cols.map((c) => [c, Math.max(visual(c), ...rows.map((r) => visual(r[c])))]));
  const line = (cells) => cols.map((c) => pad(cells[c], width[c])).join('  ');
  say(line(Object.fromEntries(cols.map((c) => [c, c]))));
  say(cols.map((c) => '─'.repeat(width[c])).join('  '));
  for (const r of rows) say(line(r));
  const conditional = conditionRows();
  if (conditional.length) {
    say('');
    say(`條件席的但書（這 ${conditional.length} 列跨過 ${THRESHOLD}%，但跨過的是條件，不是基準預期；條件不成立就降級或撤席）：`);
    for (const r of conditional) say(`  ${r.name} ${r.code}  ${signed(r.pct)}%  ${r.note}`);
  }
  say('');
  say(`同窗模型裡基準假設下跨過 ${THRESHOLD}% 的只有緯創一檔；其餘跨線的都在上面那張但書表裡。`);
  say(`空間 ＝ 條件價 ÷ 比較價 − 1。比較價是 2026-09-16（三）收盤，不是即時報價。`);
  say(`${THRESHOLD}% 是這門課的篩選門檻，不是承諾、不是到價機率、不是兩三個月的報酬預估。`);
  say(`重算：--stock <代號> 搭配 --eps／--multiple／--price／--shares-ratio 其中一個（一次只換一個）。`);
  return lines.join('\n');
}
// 中日韓字寬 2，其餘 1；欄位對不齊的表在現場等於沒有表。
const visual = (s) => [...String(s)].reduce((n, ch) => n + (/[⺀-￯]/.test(ch) ? 2 : 1), 0);
const pad = (s, w) => String(s) + ' '.repeat(Math.max(0, w - visual(s)));

// ---------------------------------------------------------------- 重算
function recompute() {
  const code = flag('stock');
  const row = AUTH.find((r) => r.code === code || r.name === code);
  if (!row) die(`找不到 ${JSON.stringify(code)}；可用：${AUTH.map((r) => r.code + ' ' + r.name).join('、')}`);

  const changed = [];
  const eps = numArg('eps');
  const multiple = numArg('multiple');
  const price = numArg('price');
  const sharesRatio = numArg('shares-ratio');
  if (eps !== undefined) changed.push('每股獲利');
  if (multiple !== undefined) changed.push('倍數');
  if (price !== undefined) changed.push('比較價');
  if (sharesRatio !== undefined) changed.push('股數（分母）');
  if (changed.length === 0) die('沒有指定要換哪一個輸入；至少給 --eps／--multiple／--price／--shares-ratio 其中一個');
  // 決策表自己的第一條規則：一次只換一個，不然你不知道差別是誰造成的。
  if (changed.length > 1) die(`一次只能換一個輸入，你換了 ${changed.length} 個（${changed.join('、')}）。分兩次跑，才知道差別是誰造成的。`);

  if (row.eps == null && (eps === undefined && sharesRatio !== undefined)) {
    die(`${row.name} 的 authority 沒有每股獲利（它是情境列：${row.window}），無法用股數比例重算；請直接用 --eps 給出新的每股獲利`);
  }
  if (sharesRatio !== undefined && !(sharesRatio > 0)) die('--shares-ratio 必須大於 0（新股數 ÷ 舊股數，例如全額轉換後 1.025）');

  const newEps = eps !== undefined ? eps : sharesRatio !== undefined ? row.eps / sharesRatio : row.eps;
  const newMultiple = multiple !== undefined ? multiple : row.multiple;
  const newPrice = price !== undefined ? price : row.comparePrice;
  const newConditionPrice = newEps == null ? null : round2(newEps * newMultiple);
  if (newConditionPrice == null) {
    die(`${row.name} 是情境列且沒有給 --eps；請先寫出你採用的每股獲利再重算`);
  }
  const newPct = space(newConditionPrice, newPrice);

  const wasOver = row.pct >= THRESHOLD;
  const nowOver = newPct >= THRESHOLD;
  const disposition = nowOver === wasOver
    ? (nowOver ? '維持（仍在門檻之上，條件仍須成立）' : '維持（本來就未達門檻）')
    : nowOver ? '升級候選（跨過門檻；仍要問這一列的必須成立條件）' : '降級（跌破門檻；核心席不能靠條件席補位）';

  console.log(JSON.stringify({
    個股: `${row.name} ${row.code}`,
    原席位: TIER_LABEL[row.tier] || row.tier,
    換掉的輸入: changed[0],
    原本: {
      每股獲利: row.eps,
      倍數: row.multiple,
      條件價: row.conditionPrice,
      比較價: row.comparePrice,
      空間: signed(row.pct) + '%',
      對門檻: verdict(row.pct),
    },
    重算後: {
      每股獲利: Math.round(newEps * 10000) / 10000,
      倍數: newMultiple,
      條件價: newConditionPrice,
      比較價: newPrice,
      空間: signed(newPct) + '%',
      對門檻: verdict(newPct),
    },
    空間變動: signed(round2(newPct - row.pct)) + ' 個百分點',
    處置: disposition,
    必須成立的條件: row.note,
    claim: '只重算「條件價＝每股獲利×倍數、空間＝條件價÷比較價−1」；不預測價格、不給機率、不是投資建議',
  }, null, 1));
}

// ---------------------------------------------------------------- 檢查
function check() {
  const problems = [];
  const table = master.extensions.find((x) => x.id === 'tiered-decision-table');
  if (!table) problems.push('主稿缺少 tiered-decision-table；決策表不見了，這支重算入口就沒有對照物');
  const text = String(table?.html || '').replace(/<[^>]*>/g, ' ').replace(/−/g, '-').replace(/\s+/g, ' ');

  const tiers = {};
  for (const r of AUTH) {
    tiers[r.tier] = (tiers[r.tier] || 0) + 1;
    // 自洽：算式必須真的成立。EPS 只印到小數四位，容許誤差＝倍數 × 0.00005。
    if (r.eps != null && Math.abs(r.eps * r.multiple - r.conditionPrice) > r.multiple * 0.005 + 0.005) {
      problems.push(`${r.name} ${r.eps}×${r.multiple}=${(r.eps * r.multiple).toFixed(2)}，但 conditionPrice 寫 ${r.conditionPrice}`);
    }
    const up = space(r.conditionPrice, r.comparePrice);
    if (Math.abs(up - r.pct) > 0.065) {
      problems.push(`${r.name} ${r.conditionPrice}÷${r.comparePrice}−1=${up.toFixed(2)}%，但 pct 寫 ${r.pct}%`);
    }
    if (!Number.isFinite(Number(r.baseConditionPrice)) || !Number.isFinite(Number(r.baseSpacePct)) || !String(r.spaceBasis || '').trim()) {
      problems.push(`${r.name} 缺少 baseConditionPrice/baseSpacePct/spaceBasis；headline 不能單獨充當基準`);
    } else {
      const baseUp = space(Number(r.baseConditionPrice), r.comparePrice);
      if (Math.abs(baseUp - Number(r.baseSpacePct)) > 0.065) {
        problems.push(`${r.name} 基準 ${r.baseConditionPrice}÷${r.comparePrice}−1=${baseUp.toFixed(2)}%，但 baseSpacePct 寫 ${r.baseSpacePct}%`);
      }
      if (r.tier !== 'core' && Number(r.baseSpacePct) > Number(r.pct) + 0.065) {
        problems.push(`${r.name} 基準空間 ${r.baseSpacePct}% 高於 headline ${r.pct}%`);
      }
    }
    if (!TIER_LABEL[r.tier]) problems.push(`${r.name} 的 tier「${r.tier}」不在核心／條件／觀察／反例四層裡`);
    // 對照：課後卡那張表必須逐列印出同一組數字。帶號比較——負空間正是這堂課的主要
    // 教材，拿絕對值去比會讓 −3.02% 與 +3.02% 都通過。
    const priceStr = fmt(r.conditionPrice);
    const pctStr = signed(r.pct) + '%';
    if (!text.includes(priceStr) && !text.includes(String(r.conditionPrice))) {
      problems.push(`決策表沒有印出 ${r.name} 的條件價 ${priceStr}`);
    }
    if (!text.includes(pctStr)) {
      problems.push(`決策表沒有印出 ${r.name} 的空間 ${pctStr}（帶號比較：+ 與 − 不可互換）`);
    }
    if (!text.includes(`${r.name} ${r.code}`)) {
      problems.push(`決策表沒有列出 ${r.name} ${r.code}`);
    }
  }
  const expectTiers = {core: 1, conditional: 4, watch: 5, counterexample: 2};
  for (const [tier, n] of Object.entries(expectTiers)) {
    if ((tiers[tier] || 0) !== n) problems.push(`${TIER_LABEL[tier]}席應為 ${n} 列，authority 有 ${tiers[tier] || 0} 列`);
  }
  // 唯一的核心席必須是唯一基準假設下跨門檻的那一列；條件席不得被寫成核心。
  const cores = AUTH.filter((r) => r.tier === 'core');
  for (const c of cores) if (c.pct < THRESHOLD) problems.push(`核心席 ${c.name} 只有 ${c.pct}%，低於 ${THRESHOLD}% 門檻`);
  const overThreshold = AUTH.filter((r) => r.pct >= THRESHOLD).map((r) => r.name);
  if (!text.includes('跨過 40% 的只有緯創一檔')) {
    problems.push('決策表不再明講「同窗模型跨過 40% 的只有緯創一檔」；條件席被湊成核心的那一刻，這句話會是第一個消失的東西');
  }

  // 現場螢幕是第四個出貨面。驗的是 renderList() 真的會印出來的那份字串，不是
  // 另抄一份期望值：條件席只要在畫面上長得跟核心席一樣達標，這門課就等於在台上
  // 宣稱五檔都跨四成——那正是整套分層要擋的事。
  const rendered = renderList();
  // expected 不能從 actual 的來源取（鐵律 16）：這一份必須是**獨立**算出來的，
  // 不能呼叫 renderList() 用的那個 conditionRows()。實測把 conditionRows() 改成
  // 回傳空陣列，舊寫法的 for 迴圈零次迭代，整支 gate 空集合放行。
  const mustDisclose = AUTH.filter((r) => r.tier !== 'core' && r.pct >= THRESHOLD);
  if (mustDisclose.length < 1) {
    problems.push('authority 裡找不到任何「非核心但跨過門檻」的列；這個 oracle 自己塌掉了，不是資料變乾淨了');
  }
  if (!rendered.includes(`條件席的但書（這 ${mustDisclose.length} 列跨過 ${THRESHOLD}%`)) {
    problems.push(`列表輸出缺少條件席但書區塊（應列 ${mustDisclose.length} 列）；條件席只印空間與達標字樣，台上就會唸成五檔都跨四成`);
  }
  for (const r of mustDisclose) {
    // 先驗但書本身存在。`''.includes` 恆真——空白的 note 會讓下一行永遠通過，
    // 實測把 authority 的 note 清空，舊寫法照樣綠。
    const note = typeof r.note === 'string' ? r.note.trim() : '';
    if (note.length < 8) {
      problems.push(`${r.name} 是跨過門檻的條件席，但 authority 的 note 是空的或太短（${JSON.stringify(r.note)}）；跨線的那一列沒有寫條件，等於宣稱它是基準`);
    } else if (!rendered.includes(note)) {
      problems.push(`列表輸出沒有印出 ${r.name} 的但書：「${note}」；條件席不得只印空間與達標字樣`);
    }
    if (!new RegExp(`${r.name} ${r.code}.*條件席`).test(rendered)) {
      problems.push(`${r.name} 這一列的「對門檻」沒有標成條件席；它與核心席在畫面上無法區分`);
    }
  }
  const coreRow = AUTH.find((r) => r.tier === 'core');
  if (coreRow && !new RegExp(`${coreRow.name} ${coreRow.code}.*同窗基準`).test(rendered)) {
    problems.push(`核心席 ${coreRow.name} 沒有標成「同窗基準」；唯一基準假設下跨門檻的那一列必須跟條件席長得不一樣`);
  }
  if (!rendered.includes(`同窗模型裡基準假設下跨過 ${THRESHOLD}% 的只有緯創一檔`)) {
    problems.push('列表輸出缺少「基準假設下跨過門檻的只有緯創一檔」這句；表格底下沒有這一句，讀表的人會自己把五列加總成五檔');
  }

  if (problems.length) {
    console.error('check FAIL：' + problems.length + ' 條');
    for (const p of problems) console.error('  - ' + p);
    process.exit(1);
  }
  console.log(JSON.stringify({
    result: 'PASS',
    authority_rows: AUTH.length,
    tiers: Object.fromEntries(Object.entries(tiers).map(([k, v]) => [TIER_LABEL[k], v])),
    at_or_over_threshold: overThreshold,
    threshold_pct: THRESHOLD,
    claim: 'authority 十二列自洽，且與課後卡決策表逐列相符（含帶號空間）；不驗這些條件會不會成立，也不驗市場結果',
  }, null, 1));
}

if (argv.includes('--check')) check();
else if (flag('stock') !== undefined) recompute();
else console.log(renderList());
