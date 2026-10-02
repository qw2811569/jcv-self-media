#!/usr/bin/env node
// collect-window-exdiv.mjs — 把「觀察窗內會除權息的 scored call」自動撈出來，發卡當下就登記。
//
// 為什麼要有這支（2026-08-22 事前實例）：
//   EP48 卡④第③格「流出要避」點名大聯大 3702，命中條件是 `excess < -2` pp。
//   3702 在觀察窗 2026-08-24～08-28 裡的 08-27 除息 3.643236 元，
//   以 8/21 收盤 111.0 計＝除息當天自動扣 3.28%。
//   **不還原的話，光是配息就送它 3.28 pp 的假跌幅，一步跨過 −2 門檻，
//   製造一個主持人沒預測到的假「中」。**
//
//   `check-ep-return-basis.mjs --twt48u` 早就有正確的斷言（那些股 published 必 ≠ raw、
//   corporate_action_flag 必 true、return_basis 必 total_return_adjusted），
//   但那份清單一直靠人記得手填。散文 SOP ＝ 延後的決策，每跑一次付一次（鐵律 15）。
//   這支負責把清單變成輸入完全決定輸出的產出物。
//
// 端點分工（踩過，別搞混）：
//   TWSE  TWT48U                       ＝ 除權息**預告**表，未來日期查得到 → 發卡當下就該打
//   TWSE  TWT49U                       ＝ 除權息**計算結果**表，只有已發生的日期才有列
//   TPEx  openapi/v1/tpex_exright_prepost ＝ 上櫃的滾動預告視窗（約 4-6 週）
//
// 用法：
//   node tools/collect-window-exdiv.mjs --episode ep48            # 寫 ep48/window-exdiv.json
//   node tools/collect-window-exdiv.mjs --episode ep48 --check    # 只驗，不寫
//
// 取數失敗一律 fail-closed（exit 2）。「查不到」不等於「窗內沒有除息」——
// 後者會讓下游把 raw 當 total return 放行，正是這支要擋的事。

import fs from 'node:fs'
import path from 'node:path'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const args = process.argv.slice(2)
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null }
const episode = opt('--episode')
const checkOnly = args.includes('--check')

if (!episode || !/^ep\d+$/i.test(episode)) {
  console.error('用法：node tools/collect-window-exdiv.mjs --episode ep48 [--check]')
  process.exit(2)
}
const epDir = path.join(podcastDir, episode)
if (!fs.existsSync(epDir)) { console.error(`找不到 ${episode}/`); process.exit(2) }

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const fail = (msg) => { console.error(`❌ ${msg}`); process.exit(2) }

// ── 觀察窗與 scored calls，來自本集自己的契約，不重新推導 ──────────────
const contractsPath = path.join(epDir, 'forecast-contracts.json')
if (!fs.existsSync(contractsPath)) fail(`缺 ${episode}/forecast-contracts.json，無法得知觀察窗與 scored calls`)
const contracts = readJson(contractsPath)
const win = contracts.window
if (!win?.start || !win?.end) fail('forecast-contracts.json 缺 window.start/window.end')
const calls = Array.isArray(contracts.contracts) ? contracts.contracts : []
if (!calls.length) fail('forecast-contracts.json 的 contracts[] 是空的，沒有 scored call 可檢查')

// call_id 形如 EP48-3702
const scored = calls.map((c) => {
  const m = String(c.call_id ?? '').match(/-(\d{4})$/)
  if (!m) fail(`call_id「${c.call_id}」抽不出四碼代號，contract 命名約定變了就不能靜默略過`)
  return { call_id: c.call_id, code: m[1], profile: c.contract_profile ?? null }
})

// ── 官方預告表 ────────────────────────────────────────────────────
const UA = { 'User-Agent': 'Mozilla/5.0 (podcast-tools collect-window-exdiv)' }

// 逾時與重試：2026-08-19 盤後事故的同一個 semantic class。官方站偶發在 HTTP 200 下
// 把 body 送到一半就斷（read ECONNRESET），或整條連線卡著不放而 undici 預設要等 300 秒。
// 這支的 fail-closed 語意保留不動（查不到就拒絕繼續），只是在放棄之前多試兩次。
const EXDIV_TIMEOUT_MS = 90_000
const EXDIV_ATTEMPTS = 3
const EXDIV_BACKOFF_MS = [1_000, 3_000]

// 單次嘗試只 throw，不 fail——fail 會 process.exit，喊下去就沒有重試的機會了。
// opt-in：只有顯式標記 retriable 的錯誤才重試，程式錯誤不換來真實的官方站重抓。
async function getJsonOnce(url, label) {
  let res
  try {
    res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(EXDIV_TIMEOUT_MS) })
  } catch (cause) {
    const error = new Error(`${label} 取數失敗（${cause?.message ?? 'fetch error'}）`)
    error.retriable = true
    throw error
  }
  if (!res.ok) {
    const error = new Error(`${label} HTTP ${res.status}`)
    // 4xx 是真的錯（日期沒資料、參數打錯），重試只是白跑並打擾官方站。
    error.retriable = res.status >= 500 || [408, 425, 429].includes(res.status)
    throw error
  }
  // 先 text() 再自己 parse：官方站對壞參數會回 200＋text/html，用 res.json() 的話
  // 它跟真的半截 body 拋同一種錯，事後從 log 分不出是哪一種。
  // body 也要包在 try 裡。AbortSignal.timeout 同時管 headers 與 body：
  // headers 回來了、body 讀到一半才逾時的話，會從這一行拋 TimeoutError，
  // 而不是從上面的 fetch()。2026-09-11 實跑就是這樣讓 TimeoutError 穿過 retry
  // 直接打到頂層、進程崩掉（5:01 後 DOMException，未被捕捉）。
  let text
  try {
    text = await res.text()
  } catch (cause) {
    const message = String(cause?.message ?? cause)
    const error = new Error(`${label} 讀取回應內容失敗：${message}`)
    // 跟 tools/lib/market-fetch.mjs 同一套判準：只有連線層症狀才重試。
    // 無條件 true 會讓程式錯誤（例如 res.text is not a function）也換來三次真實重抓。
    error.retriable = /terminated|ECONNRESET|ETIMEDOUT|fetch failed|timeout|aborted/i.test(message)
    error.cause = cause
    throw error
  }
  try {
    return JSON.parse(text)
  } catch (cause) {
    const contentType = res.headers?.get?.('content-type') ?? '未知'
    const error = new Error(
      `${label} 回應不是合法 JSON（${Buffer.byteLength(text)} bytes｜content-type ${contentType}｜${cause?.message}）`,
    )
    error.retriable = true
    throw error
  }
}

async function getJson(url, label) {
  let lastError
  for (let attempt = 1; attempt <= EXDIV_ATTEMPTS; attempt += 1) {
    try {
      return await getJsonOnce(url, label)
    } catch (error) {
      lastError = error
      if (error?.retriable !== true) break
      if (attempt < EXDIV_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, EXDIV_BACKOFF_MS[attempt - 1] ?? 3_000))
      }
    }
  }
  fail(`${lastError?.message ?? `${label} 取數失敗`} — 查不到不等於窗內沒有除息，拒絕繼續`)
}

/** 民國 `115年08月27日` / `1150827` → `2026-08-27`；認不得就 throw，不猜。 */
function rocToIso(value, label) {
  const text = String(value ?? '').trim()
  let y, m, d
  const zh = text.match(/^(\d{2,3})年(\d{2})月(\d{2})日$/)
  const compact = text.match(/^(\d{3})(\d{2})(\d{2})$/)
  if (zh) [, y, m, d] = zh
  else if (compact) [, y, m, d] = compact
  else fail(`${label} 認不得的民國日期格式「${text}」— 格式變了要停下來看，不得猜`)
  return `${Number(y) + 1911}-${m}-${d}`
}

const inWindow = (iso) => iso >= win.start && iso <= win.end

async function collectTwse() {
  const body = await getJson('https://www.twse.com.tw/exchangeReport/TWT48U?response=json', 'TWSE TWT48U')
  if (body?.stat !== 'OK') fail(`TWSE TWT48U stat=${body?.stat}`)
  const rows = Array.isArray(body.data) ? body.data : fail('TWSE TWT48U 沒有 data 陣列')
  return rows.map((r) => ({
    market: '上市',
    date: rocToIso(r[0], 'TWSE TWT48U'),
    code: String(r[1]).trim(),
    name: String(r[2]).trim(),
    kind: String(r[3]).trim(),
    cash_dividend: Number(r[7]),
    stock_dividend_ratio: Number(r[4]),
    source: 'TWSE TWT48U',
  }))
}

async function collectTpex() {
  const body = await getJson('https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost', 'TPEx tpex_exright_prepost')
  if (!Array.isArray(body)) fail('TPEx tpex_exright_prepost root 必須是 array')
  return body.map((r) => ({
    market: '上櫃',
    date: rocToIso(r.ExRrightsExDividendDate, 'TPEx tpex_exright_prepost'),
    code: String(r.SecuritiesCompanyCode).trim(),
    name: String(r.CompanyName).trim(),
    kind: String(r.ExRrightsExDividend).trim(),
    cash_dividend: Number(r.CashDividend),
    stock_dividend_ratio: Number(r.StockDividendRatio),
    source: 'TPEx tpex_exright_prepost',
  }))
}

const twse = await collectTwse()
const tpex = await collectTpex()
const all = [...twse, ...tpex]

// 兩邊的滾動視窗都要真的蓋到觀察窗，否則「窗內查無」是無意義的
const covers = (rows, label) => {
  const dates = rows.map((r) => r.date).sort()
  if (!dates.length) fail(`${label} 回了 0 列`)
  if (dates[dates.length - 1] < win.end) {
    fail(`${label} 只覆蓋到 ${dates[dates.length - 1]}，蓋不到觀察窗結束日 ${win.end}` +
      '（滾動視窗還沒延伸到那裡）— 這時候「窗內查無除息」是無效結論，改日重跑')
  }
}
covers(twse, 'TWSE TWT48U')
covers(tpex, 'TPEx tpex_exright_prepost')

const scoredByCode = new Map(scored.map((s) => [s.code, s]))
const hits = all
  .filter((r) => inWindow(r.date) && scoredByCode.has(r.code))
  .map((r) => ({ ...r, ...scoredByCode.get(r.code) }))
  .sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code))

const out = {
  _purpose: '觀察窗內會除權息的 scored call。這些股開獎時 published 報酬必須 ≠ raw，' +
    '否則除息扣點會被當成真跌幅，替勸退格製造假命中。',
  _endpoints: {
    twse: 'https://www.twse.com.tw/exchangeReport/TWT48U?response=json（除權息預告表）',
    tpex: 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost（上櫃滾動預告視窗）',
  },
  episode: episode.toUpperCase(),
  observation_window: { start: win.start, end: win.end },
  scored_calls: scored.map((s) => s.code),
  source_row_counts: { twse: twse.length, tpex: tpex.length },
  hits,
  twt48u: hits.map((h) => h.code),
}

const outPath = path.join(epDir, 'window-exdiv.json')
if (checkOnly) {
  if (!fs.existsSync(outPath)) fail(`缺 ${episode}/window-exdiv.json — 先不帶 --check 跑一次`)
  const prev = readJson(outPath)
  if (JSON.stringify(prev.twt48u) !== JSON.stringify(out.twt48u)) {
    fail(`已登記的 twt48u=[${prev.twt48u}] 與現在官方預告表算出的 [${out.twt48u}] 不一致 — ` +
      '公司可能改了除權息日，要重跑並重新審視開獎口徑')
  }
  console.log(`CHECK PASS ${episode} 窗內除權息 scored call：${out.twt48u.join('、') || '（無）'}`)
  process.exit(0)
}

fs.writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`)
console.log(`COLLECTED: ${episode}/window-exdiv.json`)
console.log(`  觀察窗 ${win.start} → ${win.end}｜scored ${scored.length} 檔`)
console.log(`  官方預告表 上市 ${twse.length} 列／上櫃 ${tpex.length} 列`)
if (!hits.length) {
  console.log('  窗內沒有 scored call 除權息（兩邊滾動視窗都已覆蓋到窗尾，此結論有效）')
} else {
  for (const h of hits) {
    console.log(`  ⚠ ${h.code} ${h.name}（${h.market}）${h.date} ${h.kind} 現金股利 ${h.cash_dividend}` +
      `　→ ${h.call_id} / ${h.profile}`)
  }
  console.log(`  請把 twt48u=[${out.twt48u.join(',')}] 帶進 ${episode}/return-basis.config.json 的 reveal_scan 那筆`)
}
