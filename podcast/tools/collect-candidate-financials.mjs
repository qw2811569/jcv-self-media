#!/usr/bin/env node
// collect-candidate-financials.mjs — 候選個股的財務原料 producer（EP52 cowork Round 3 派工）
//
// 為什麼要這一支：`editorial-method.md:46` 要求「候選的當期財務 receipt 必須帶去年同期，
// 至少比較營收、毛利率與營益率」，但既有 collector 沒有一支產營收或利潤率——
// `collect-editorial-intake.mjs:25-26` 只抓法說會場次表，`lib/market-fetch.mjs:370-378`
// 只抓公司基本資料／除權息／新上市。所以候選池的量化欄位一路寫 `PENDING`，
// 那不是研究者偷懶，是原料不存在。這支只做 producer，不做 gate。
//
// 三個踩過的坑，寫進結構而不是註解：
//
//   1. **開放 API 的季損益是累計（YTD），不是單季。** TWSE `t187ap06_L_ci` 115Q2 的
//      3026 營業收入 7,715,738 仟元＝1–6 月累計；由它算出的毛利率 25.27%／營益率 14.38%
//      是半年度口徑。把它標成「Q2」會直接產生錯誤的預期差。單季要另外拿
//      MOPS `ajax_t164sb04`——那支同一個 request 就給四欄：
//      本期單季、去年同期單季、本期累計、去年累計（實測 3026 單季 Q2＝26.18%／15.29%）。
//      所以每一組數字都帶 `period_basis`，且 YoY 只在**兩邊 basis 相同**時才算。
//
//   2. **跨市場欄名不對稱，會靜默丟掉整個上櫃。** 月營收兩市場都是中文欄名，
//      但季損益 TWSE 是 `年度`／`季別`／`公司代號`，TPEx 是 `Year`／`Season`／
//      `SecuritiesCompanyCode`。用同一組 key 讀會讓 TPEx 882 列全部變 None，
//      而 `6223` 旺矽正好在 TPEx。所以欄名對照表是 **per dataset**，不是 per market，
//      而且每一檔候選缺列都要顯式進 `gaps`，不是靜默丟掉。
//
//   3. **rolling endpoint 不 freeze 就等於沒綁。** `t187ap05`／`t187ap06` 是同一支 URL
//      下週回不同期。所以每一份回應都 content-address 進既有 `data/raw/<sha>.json`，
//      receipt 記 sha256／bytes／來源 URL／fetched_at／period_basis／unit。
//      補抓的日期一律寫實際 `retrieved_at`，`retro_collected` 自己算，
//      **不得把今天回填寫成事前凍結日**。`retro_collected` 只是日期比較，
//      同一天不代表「事前已知」——本檔沒有任何欄位宣稱抓取時刻早於任何盤中／盤後截點。
//
//   4. **候選池會在同一天內變（收盤後事件、法說增量），指紋不能只認 episode／
//      as-of／stockIds。** 呼叫端（`prepare-cowork-materials.mjs`）傳入的
//      `selectionContext.source_refs` 是它據以選出候選的證據（universe／postclose
//      delta 等）；這批 sha 要併進 `request_fingerprint`，同一天但證據變了就必須
//      重抓，不能沿用 10:00 抓的舊值。這批 ref 一律驗過 lstat／symlink／realpath
//      圍籬與實體 sha／bytes 才採信，不接受宣稱。呼叫端也可以用 `refresh: true`
//      明示略過 cache。
//
// 這支不改 `collect-editorial-intake.mjs`、不改 `lib/market-fetch.mjs`、不做 gate、
// 不動 builder／runner／schema／稿／卡／預測／成績。

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

import { sha256 } from './lib/market-fetch.mjs'
import { fetchViaOfficialRelay, supportsOfficialRelay } from './lib/official-vm-transport.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
const DEFAULT_PODCAST_ROOT = path.resolve(path.dirname(THIS_FILE), '..')

export const MANIFEST_VERSION = 'candidate-financials/1'

// 單一入口的來源表。每一支的 `dataset` 是 receipt 上的名字，不從 URL 反推。
export const SOURCES = {
  monthly_revenue_twse: {
    dataset: 'twse_opendata_t187ap05_L',
    url: 'https://openapi.twse.com.tw/v1/opendata/t187ap05_L',
    market: 'TWSE',
    kind: 'monthly_revenue',
    period_basis: 'monthly',
    unit: 'TWD_thousand',
  },
  monthly_revenue_tpex: {
    dataset: 'tpex_openapi_mopsfin_t187ap05_O',
    url: 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O',
    market: 'TPEx',
    kind: 'monthly_revenue',
    period_basis: 'monthly',
    unit: 'TWD_thousand',
  },
  quarterly_income_twse: {
    dataset: 'twse_opendata_t187ap06_L_ci',
    url: 'https://openapi.twse.com.tw/v1/opendata/t187ap06_L_ci',
    market: 'TWSE',
    kind: 'quarterly_income',
    period_basis: 'cumulative_ytd',
    unit: 'TWD_thousand',
  },
  quarterly_income_tpex: {
    dataset: 'tpex_openapi_mopsfin_t187ap06_O_ci',
    url: 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap06_O_ci',
    market: 'TPEx',
    kind: 'quarterly_income',
    period_basis: 'cumulative_ytd',
    unit: 'TWD_thousand',
  },
  mops_income_statement: {
    dataset: 'mops_ajax_t164sb04',
    url: 'https://mopsov.twse.com.tw/mops/web/ajax_t164sb04',
    referer: 'https://mopsov.twse.com.tw/mops/web/t164sb04',
    kind: 'mops_income_statement',
    period_basis: 'single_quarter_and_cumulative_ytd',
    unit: 'declared_in_document',
  },
}

// 欄名對照 **per dataset**（見檔頭坑 2）。找不到欄名一律失敗，禁位置 fallback。
const OPEN_API_FIELDS = {
  twse_opendata_t187ap05_L: { code: '公司代號', name: '公司名稱', period: '資料年月', issued: '出表日期' },
  tpex_openapi_mopsfin_t187ap05_O: { code: '公司代號', name: '公司名稱', period: '資料年月', issued: '出表日期' },
  twse_opendata_t187ap06_L_ci: { code: '公司代號', name: '公司名稱', year: '年度', season: '季別', issued: '出表日期' },
  tpex_openapi_mopsfin_t187ap06_O_ci: { code: 'SecuritiesCompanyCode', name: 'CompanyName', year: 'Year', season: 'Season', issued: 'Date' },
}

const MONTHLY_FIELDS = {
  revenue: '營業收入-當月營收',
  revenue_prior_month: '營業收入-上月營收',
  revenue_prior_year_same_month: '營業收入-去年當月營收',
  revenue_yoy_pct_reported: '營業收入-去年同月增減(%)',
  cumulative_revenue: '累計營業收入-當月累計營收',
  cumulative_revenue_prior_year: '累計營業收入-去年累計營收',
  cumulative_yoy_pct_reported: '累計營業收入-前期比較增減(%)',
  note: '備註',
}

const QUARTERLY_FIELDS = {
  revenue: '營業收入',
  cost: '營業成本',
  gross_profit: '營業毛利（毛損）淨額',
  gross_profit_fallback: '營業毛利（毛損）',
  operating_income: '營業利益（損失）',
  net_income: '本期淨利（淨損）',
  eps: '基本每股盈餘（元）',
}

// MOPS 合併綜合損益表的列名。**有序候選清單**，命中第一個就停；全不中就記 gap，不猜。
const MOPS_ROW_LABELS = {
  revenue: ['營業收入合計', '收入合計', '淨收益', '銷貨收入淨額', '營業收入'],
  gross_profit: ['營業毛利（毛損）淨額', '營業毛利（毛損）'],
  operating_income: ['營業利益（損失）', '營業利益'],
  net_income: ['本期淨利（淨損）'],
}

export class CollectorError extends Error {}

function ensure(condition, message) {
  if (!condition) throw new CollectorError(message)
}

/** 千分位、全形空白、括號負數都要吃掉；空字串是「沒有這個欄位值」而不是 0。 */
export function parseAmount(raw) {
  if (raw === null || raw === undefined) return null
  const text = String(raw).replace(/[\s　,]/gu, '')
  if (text === '' || text === '-' || text === '--') return null
  const negativeParen = /^\((.+)\)$/u.exec(text)
  const body = negativeParen ? `-${negativeParen[1]}` : text
  if (!/^-?\d+(?:\.\d+)?$/u.test(body)) return null
  const value = Number(body)
  return Number.isFinite(value) ? value : null
}

/** 民國年月 `11507` → `2026-07`。長度不對就是 null，不硬切。 */
export function rocPeriodToIso(raw) {
  const text = String(raw ?? '').trim()
  const match = /^(\d{3,4})(\d{2})$/u.exec(text)
  if (!match) return null
  const month = Number(match[2])
  if (month < 1 || month > 12) return null
  return `${Number(match[1]) + 1911}-${match[2]}`
}

export function rocDateToIso(raw) {
  const text = String(raw ?? '').trim()
  const match = /^(\d{3,4})(\d{2})(\d{2})$/u.exec(text)
  if (!match) return null
  return `${Number(match[1]) + 1911}-${match[2]}-${match[3]}`
}

/** 台北時區的 `YYYY-MM-DD`。禁手算 epoch。 */
export function taipeiDate(instant) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(instant)
}

export function taipeiTimestamp(instant) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]))
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}+08:00`
}

const canonicalJsonValue = (value) => {
  if (Array.isArray(value)) return value.map(canonicalJsonValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalJsonValue(value[key])]))
  }
  return value
}

// 為什麼不直接用 `lib/market-fetch.mjs` 的 `freezeRaw`：那支的 RAW_DIR 綁在
// 模組自己的 `podcastDir`，測試沒有辦法把它導到 temp root，跑一次測試就會往
// 真的 `data/raw/` 寫檔。本輪派工範圍明文「不改 market-fetch.mjs」，所以這裡
// 收一個 root 參數自己寫，canonical 與原子語意刻意逐字對齊那一支。
//
// `write=false` 時這支**只算 receipt，不碰磁碟**——不 mkdir、不 existsSync、
// 不 writeFileSync、不 renameSync、不 unlinkSync。sha256／bytes 是從 payload
// 在記憶體裡算出來的，不需要先落地才能知道。之前的版本不管 `write` 一律先
// mkdir 再寫檔，等於「未寫檔」的宣稱是假的——dry run 也會真的把 raw 塞進
// `data/raw/`。
export function freezeRawUnder(podcastRoot, payload, { write } = {}) {
  const canonical = JSON.stringify(canonicalJsonValue(payload))
  const digest = sha256(canonical)
  const bytes = Buffer.byteLength(canonical)
  const relative = `data/raw/${digest}.json`
  if (!write) return { sha256: digest, path: relative, bytes, written: false }

  const rawDir = path.join(podcastRoot, 'data/raw')
  fs.mkdirSync(rawDir, { recursive: true })
  const dest = path.join(rawDir, `${digest}.json`)
  if (fs.existsSync(dest) && sha256(fs.readFileSync(dest)) === digest) {
    return { sha256: digest, path: relative, bytes, written: false }
  }
  const temporary = `${dest}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`
  try {
    fs.writeFileSync(temporary, canonical, { flag: 'wx', mode: 0o600 })
    fs.renameSync(temporary, dest)
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
  }
  if (sha256(fs.readFileSync(dest)) !== digest) throw new CollectorError(`raw freeze SHA 重驗失敗：${digest}`)
  return { sha256: digest, path: relative, bytes, written: true }
}

export function writeJsonAtomic(file, payload) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const body = `${JSON.stringify(payload, null, 2)}\n`
  const temporary = path.join(
    path.dirname(file),
    `.${path.basename(file)}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`,
  )
  try {
    fs.writeFileSync(temporary, body, { flag: 'wx', mode: 0o600 })
    fs.renameSync(temporary, file)
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
  }
  return Buffer.byteLength(body)
}

// ── 解析 ────────────────────────────────────────────────────────────────────

/**
 * 開放 API 回傳的是 array of object。用 dataset 專屬欄名索引，欄名不在就丟——
 * 靜默回空 map 會讓「整個上櫃不見」長得像「這幾檔沒資料」。
 */
export function indexOpenApiRows(rows, dataset) {
  const fields = OPEN_API_FIELDS[dataset]
  ensure(fields, `未知 dataset：${dataset}`)
  ensure(Array.isArray(rows), `${dataset} 回傳不是 array`)
  ensure(rows.length > 0, `${dataset} 回傳 0 列`)
  const sample = rows[0]
  for (const [role, key] of Object.entries(fields)) {
    ensure(Object.hasOwn(sample, key), `${dataset} 缺欄名 ${key}（role=${role}）— 官方改欄名了，禁位置 fallback`)
  }
  const byCode = new Map()
  for (const row of rows) {
    const code = String(row[fields.code] ?? '').trim()
    if (code) byCode.set(code, row)
  }
  return { fields, byCode, rowCount: rows.length }
}

export function normalizeMonthlyRevenueRow(row, { dataset, market }) {
  const fields = OPEN_API_FIELDS[dataset]
  const period = String(row[fields.period] ?? '').trim()
  const revenue = parseAmount(row[MONTHLY_FIELDS.revenue])
  const priorYear = parseAmount(row[MONTHLY_FIELDS.revenue_prior_year_same_month])
  return {
    market,
    dataset,
    period_roc: period,
    period_iso: rocPeriodToIso(period),
    period_basis: 'monthly',
    unit: 'TWD_thousand',
    issued_date_iso: rocDateToIso(row[fields.issued]),
    company_name: String(row[fields.name] ?? '').trim() || null,
    revenue,
    revenue_prior_month: parseAmount(row[MONTHLY_FIELDS.revenue_prior_month]),
    revenue_prior_year_same_month: priorYear,
    revenue_yoy_pct_reported: parseAmount(row[MONTHLY_FIELDS.revenue_yoy_pct_reported]),
    revenue_yoy_pct_computed: ratioChangePct(revenue, priorYear),
    cumulative_revenue: parseAmount(row[MONTHLY_FIELDS.cumulative_revenue]),
    cumulative_revenue_prior_year: parseAmount(row[MONTHLY_FIELDS.cumulative_revenue_prior_year]),
    cumulative_yoy_pct_reported: parseAmount(row[MONTHLY_FIELDS.cumulative_yoy_pct_reported]),
    note: String(row[MONTHLY_FIELDS.note] ?? '').trim() || null,
  }
}

export function normalizeQuarterlyIncomeRow(row, { dataset, market }) {
  const fields = OPEN_API_FIELDS[dataset]
  const revenue = parseAmount(row[QUARTERLY_FIELDS.revenue])
  const gross = parseAmount(row[QUARTERLY_FIELDS.gross_profit]) ?? parseAmount(row[QUARTERLY_FIELDS.gross_profit_fallback])
  const operating = parseAmount(row[QUARTERLY_FIELDS.operating_income])
  const rocYear = String(row[fields.year] ?? '').trim()
  const season = String(row[fields.season] ?? '').trim()
  return {
    market,
    dataset,
    roc_year: rocYear,
    calendar_year: rocYear ? String(Number(rocYear) + 1911) : null,
    season,
    // 開放 API 這支是**累計**（見檔頭坑 1）。這個標籤不是猜的：3026 115Q2 的
    // 7,715,738 仟元對得上 MOPS 的「115年01月01日至115年06月30日」欄，
    // 對不上「115年第2季」欄的 4,097,287。
    period_basis: 'cumulative_ytd',
    period_label: rocYear && season ? `民國${rocYear}年第${season}季累計` : null,
    unit: 'TWD_thousand',
    issued_date_iso: rocDateToIso(row[fields.issued]),
    company_name: String(row[fields.name] ?? '').trim() || null,
    revenue,
    cost: parseAmount(row[QUARTERLY_FIELDS.cost]),
    gross_profit: gross,
    operating_income: operating,
    net_income: parseAmount(row[QUARTERLY_FIELDS.net_income]),
    eps: parseAmount(row[QUARTERLY_FIELDS.eps]),
    gross_margin_pct: marginPct(gross, revenue),
    operating_margin_pct: marginPct(operating, revenue),
  }
}

function stripTags(html) {
  return html
    .replace(/<[^>]+>/gu, '')
    .replace(/&nbsp;/gu, ' ')
    .replace(/&amp;/gu, '&')
    .replace(/[\s　]+/gu, ' ')
    .trim()
}

function tableRows(html) {
  return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gu)].map((match) => (
    [...match[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gu)].map((cell) => stripTags(cell[1]))
  ))
}

/**
 * MOPS 表頭決定每一欄的口徑。兩種標籤實測都會出現：
 *   `115年第2季`                        → 單季
 *   `115年01月01日至115年06月30日`        → 起日是 01/01 才是累計，否則是區間單季
 * 每個表頭 colspan=2（金額 ／ %），所以資料列的第 n 欄對應 header[n] 的 (2n-1, 2n)。
 */
export function parseMopsPeriodLabel(label) {
  const quarter = /^(\d{2,4})年第(\d{1,2})季$/u.exec(label)
  if (quarter) {
    return {
      basis: 'single_quarter', roc_year: quarter[1], season: String(Number(quarter[2])),
      period_end_month: null, period_end_day: null, label,
    }
  }
  const range = /^(\d{2,4})年(\d{1,2})月(\d{1,2})日至(\d{2,4})年(\d{1,2})月(\d{1,2})日$/u.exec(label)
  if (range) {
    const startsAtYearHead = Number(range[2]) === 1 && Number(range[3]) === 1
    return {
      basis: startsAtYearHead ? 'cumulative_ytd' : 'single_quarter',
      roc_year: range[4],
      season: null,
      // 期間邊界（結束月／日）。同季 YoY 要驗兩邊邊界一致，不能只認 roc_year——
      // 這是 Round 對抗抓到的那個坑：表頭把去年欄印成別的季別，年份卻沒變。
      period_end_month: Number(range[5]),
      period_end_day: Number(range[6]),
      period_start_month: Number(range[2]),
      period_start_day: Number(range[3]),
      label,
    }
  }
  return null
}

export function parseMopsIncomeStatement(html, { stockId }) {
  ensure(typeof html === 'string' && html.length > 0, `${stockId} MOPS 回應是空的`)
  const visibleText = stripTags(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, ''))
  const scopeLabels = new Set([...visibleText.matchAll(/(合併|個別|個體)(?:綜合)?損益表/gu)].map((match) => match[1] === '合併' ? 'consolidated' : 'individual'))
  const statementScope = scopeLabels.size === 1 ? [...scopeLabels][0] : null
  const rows = tableRows(html)
  const headerIndex = rows.findIndex((cells) => cells[0] === '會計項目')
  if (headerIndex < 0) {
    // 查無資料頁、金融業另表、非曆年制都會走到這裡。回 null 讓上層記 gap，不亂猜。
    return { ok: false, reason: 'NO_INCOME_STATEMENT_TABLE', columns: [], unit_declared: null, statement_scope: statementScope, lines: {} }
  }
  // 頁首「註:各會計項目...」會早於真正表頭，不能以首次出現該詞截斷單位列。
  const unitDeclared = /單位[：:]\s*([^<\s]+)/u.exec(html)?.[1] ?? null
  const columns = rows[headerIndex].slice(1).map((label) => parseMopsPeriodLabel(label)
    ?? { basis: null, roc_year: null, season: null, period_end_month: null, period_end_day: null, label })
  const lines = {}
  for (const [role, candidates] of Object.entries(MOPS_ROW_LABELS)) {
    let picked = null
    for (const label of candidates) {
      const row = rows.find((cells) => cells.length >= 1 + columns.length * 2 && cells[0] === label)
      if (!row) continue
      const values = columns.map((_, index) => ({
        amount: parseAmount(row[1 + index * 2]),
        pct_reported: parseAmount(row[2 + index * 2]),
      }))
      if (values.every((value) => value.amount === null)) continue
      picked = { matched_label: label, values }
      break
    }
    lines[role] = picked
  }
  return { ok: true, reason: null, columns, unit_declared: unitDeclared, statement_scope: statementScope, lines }
}

// ── 指標 ────────────────────────────────────────────────────────────────────

function round(value, digits = 6) {
  if (value === null || !Number.isFinite(value)) return null
  return Number(value.toFixed(digits))
}

/** 分母是 0、null 或非有限值一律回 null。**缺值不是 0。** */
export function marginPct(numerator, denominator) {
  if (numerator === null || denominator === null) return null
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return null
  return round((numerator / denominator) * 100)
}

export function ratioChangePct(current, prior) {
  if (current === null || prior === null) return null
  if (!Number.isFinite(current) || !Number.isFinite(prior) || prior === 0) return null
  return round((current / prior - 1) * 100)
}

export function ppDiff(current, prior) {
  if (current === null || prior === null) return null
  return round(current - prior)
}

/**
 * 只在兩欄 `basis` 相同、**且同季／同期間邊界**時才比。跨 basis（單季 vs 累計）
 * 回 null 並帶 reason——這正是 Round 3 抓到的那個錯：把 H1 累計的 25.27%／
 * 14.38% 當成單季 Q2。同 basis 但表頭季別或期間邊界對不上（去年欄被印成
 * 別的季／別的區間，年份卻沒變）也一律拒絕，不能只驗 basis——那是後來
 * 反例抓到的第二個坑：114Q2 的欄位被錯印成 114Q1，年份對得上就被當成同季比。
 */
export function compareSamePeriodBasis(current, prior) {
  if (!current || !prior) return { comparable: false, reason: 'MISSING_SIDE', yoy: null }
  if (current.period_basis !== prior.period_basis) {
    return { comparable: false, reason: `PERIOD_BASIS_MISMATCH:${current.period_basis}!=${prior.period_basis}`, yoy: null }
  }
  if (current.period_basis === 'single_quarter' && current.season !== prior.season) {
    return { comparable: false, reason: `SEASON_MISMATCH:${current.season ?? 'null'}!=${prior.season ?? 'null'}`, yoy: null }
  }
  if (['period_start_month', 'period_start_day', 'period_end_month', 'period_end_day']
    .some((key) => current[key] !== prior[key])) {
    return {
      comparable: false,
      reason: `PERIOD_BOUNDARY_MISMATCH:${current.period_end_month ?? 'null'}/${current.period_end_day ?? 'null'}`
        + `!=${prior.period_end_month ?? 'null'}/${prior.period_end_day ?? 'null'}`,
      yoy: null,
    }
  }
  if (current.roc_year && prior.roc_year && Number(current.roc_year) !== Number(prior.roc_year) + 1) {
    return { comparable: false, reason: 'PRIOR_YEAR_MISMATCH', yoy: null }
  }
  for (const key of ['revenue', 'gross_margin_pct', 'operating_margin_pct']) {
    if (![current[key], prior[key]].every((value) => typeof value === 'number' && Number.isFinite(value))
      || (key === 'revenue' && (current[key] === 0 || prior[key] === 0))) {
      return { comparable: false, reason: `METRIC_NOT_COMPUTABLE:${key}`, yoy: null }
    }
  }
  return {
    comparable: true,
    reason: null,
    yoy: {
      period_basis: current.period_basis,
      revenue_yoy_pct: ratioChangePct(current.revenue, prior.revenue),
      gross_margin_pp_diff: ppDiff(current.gross_margin_pct, prior.gross_margin_pct),
      operating_margin_pp_diff: ppDiff(current.operating_margin_pct, prior.operating_margin_pct),
    },
  }
}

function mopsSlice(parsed, columnIndex) {
  const column = parsed.columns[columnIndex]
  const amountAt = (role) => parsed.lines[role]?.values?.[columnIndex]?.amount ?? null
  const revenue = amountAt('revenue')
  const gross = amountAt('gross_profit')
  const operating = amountAt('operating_income')
  return {
    period_basis: column.basis,
    period_label: column.label,
    roc_year: column.roc_year,
    calendar_year: column.roc_year ? String(Number(column.roc_year) + 1911) : null,
    season: column.season,
    period_end_month: column.period_end_month ?? null,
    period_end_day: column.period_end_day ?? null,
    period_start_month: column.period_start_month ?? null,
    period_start_day: column.period_start_day ?? null,
    revenue,
    gross_profit: gross,
    operating_income: operating,
    net_income: amountAt('net_income'),
    gross_margin_pct: marginPct(gross, revenue),
    operating_margin_pct: marginPct(operating, revenue),
    gross_margin_pct_reported: parsed.lines.gross_profit?.values?.[columnIndex]?.pct_reported ?? null,
    operating_margin_pct_reported: parsed.lines.operating_income?.values?.[columnIndex]?.pct_reported ?? null,
  }
}

/**
 * 把 MOPS 四欄折成 {單季本期／單季去年／累計本期／累計去年}。缺欄就是 null。
 *
 * 去年欄不是「同一個 basis + roc_year 隨便挑一欄」——**季別／期間邊界要跟本期
 * 欄一致**才准當作 prior。單季用 `season` 對；累計用期間結束月／日對（兩邊都
 * 該是同一個季末，例如都到 06/30）。對不上就當成這一欄沒找到（回 null），
 * 讓下游走 `MISSING_SIDE`，不要選一個季別不同的欄硬當去年同期。
 */
export function foldMopsColumns(parsed, { rocYear }) {
  if (!parsed.ok) return { single_quarter: null, cumulative_ytd: null }
  const priorRocYear = String(Number(rocYear) - 1)
  const findIndex = (predicate) => parsed.columns.findIndex(predicate)
  const pickSliced = (index) => (index < 0 ? null : mopsSlice(parsed, index))

  const singleCurrentIndex = findIndex((column) => column.basis === 'single_quarter' && column.roc_year === String(rocYear))
  const singleCurrent = pickSliced(singleCurrentIndex)
  const singlePriorIndex = findIndex((column) => column.basis === 'single_quarter' && column.roc_year === priorRocYear
    && (singleCurrent === null || column.season === singleCurrent.season))
  const singlePrior = pickSliced(singlePriorIndex)

  const cumulativeCurrentIndex = findIndex((column) => column.basis === 'cumulative_ytd' && column.roc_year === String(rocYear))
  const cumulativeCurrent = pickSliced(cumulativeCurrentIndex)
  const cumulativePriorIndex = findIndex((column) => column.basis === 'cumulative_ytd' && column.roc_year === priorRocYear
    && (cumulativeCurrent === null
      || (column.period_end_month === cumulativeCurrent.period_end_month && column.period_end_day === cumulativeCurrent.period_end_day)))
  const cumulativePrior = pickSliced(cumulativePriorIndex)
  return {
    single_quarter: singleCurrent || singlePrior
      ? { current: singleCurrent, prior_year: singlePrior, ...compareSamePeriodBasis(singleCurrent, singlePrior) }
      : null,
    cumulative_ytd: cumulativeCurrent || cumulativePrior
      ? { current: cumulativeCurrent, prior_year: cumulativePrior, ...compareSamePeriodBasis(cumulativeCurrent, cumulativePrior) }
      : null,
  }
}

/**
 * 單位一致性的可反證 witness：月營收的「當月累計」減掉季報的「累計」，
 * 差額應該等於季末之後那幾個月的月營收。只在剛好差一個月時能用單月比對，
 * 其餘情況回 `INAPPLICABLE`——不能因為算不了就當成通過。
 */
export function unitCrossCheck({ monthly, quarterCumulativeRevenue, season }) {
  if (!monthly || monthly.cumulative_revenue === null || monthly.revenue === null) {
    return { status: 'INAPPLICABLE', reason: 'MISSING_MONTHLY' }
  }
  if (quarterCumulativeRevenue === null) return { status: 'INAPPLICABLE', reason: 'MISSING_QUARTER' }
  const monthNumber = Number(String(monthly.period_roc).slice(-2))
  const quarterEndMonth = Number(season) * 3
  if (!Number.isFinite(monthNumber) || !Number.isFinite(quarterEndMonth)) {
    return { status: 'INAPPLICABLE', reason: 'UNPARSEABLE_PERIOD' }
  }
  const monthsAfterQuarter = monthNumber - quarterEndMonth
  if (monthsAfterQuarter !== 1) {
    return { status: 'INAPPLICABLE', reason: `MONTHS_AFTER_QUARTER_END=${monthsAfterQuarter}` }
  }
  const implied = monthly.cumulative_revenue - quarterCumulativeRevenue
  const deviationPct = monthly.revenue === 0 ? null : round(Math.abs(implied - monthly.revenue) / Math.abs(monthly.revenue) * 100)
  return {
    status: deviationPct !== null && deviationPct <= 1 ? 'CONSISTENT' : 'DEVIATION',
    reason: null,
    implied_month_revenue: implied,
    reported_month_revenue: monthly.revenue,
    deviation_pct: deviationPct,
    unit: 'TWD_thousand',
  }
}

// ── 抓取 ────────────────────────────────────────────────────────────────────

export async function fetchJson(fetchImpl, url, {
  timeoutMs = 30_000, attempts = 2,
  relay = fetchImpl === globalThis.fetch ? fetchViaOfficialRelay : null,
} = {}) {
  ensure(Number.isFinite(timeoutMs) && timeoutMs > 0, 'JSON timeoutMs 必須是正數')
  ensure(Number.isInteger(attempts) && attempts >= 1 && attempts <= 3, 'JSON attempts 必須是 1..3')
  let lastError
  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController()
    let timer
    try {
      return await Promise.race([
        (async () => {
          const response = await fetchImpl(url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'Mozilla/5.0 (podcast-candidate-financials; official-data)', Accept: 'application/json' },
          })
          ensure(response.ok, `${url} HTTP ${response.status}`)
          const text = await response.text()
          return { json: JSON.parse(text), bytes: Buffer.byteLength(text) }
        })(),
        new Promise((_, reject) => { timer = setTimeout(() => {
          controller.abort(); reject(new CollectorError(`${url} response body timeout (${timeoutMs}ms)`))
        }, timeoutMs) }),
      ])
    } catch (error) { lastError = error } finally { clearTimeout(timer) }
  }
  // 同一官方 URL 的備援，不改日期、不換資料商、不寫入 cache 或 raw。
  if (relay && supportsOfficialRelay(url)) {
    try {
      const result = await relay(url)
      return { json: result.json, bytes: result.provenance.bytes, transport: result.provenance }
    } catch (error) { lastError = new CollectorError(`${lastError.message}; official relay failed: ${error.message}`) }
  }
  throw new CollectorError(`${url} JSON transport exhausted: ${lastError.message}`)
}

export async function fetchMopsIncome(fetchImpl, {
  stockId, rocYear, season,
  timeoutMs = 30_000,
  attempts = 3,
  backoffMs = [1_000, 3_000],
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onAttempt = (diagnostic) => console.warn(`[mops-income] ${JSON.stringify(diagnostic)}`),
}) {
  ensure(Number.isInteger(attempts) && attempts >= 1 && attempts <= 5, 'MOPS attempts 必須是 1..5')
  ensure(Number.isFinite(timeoutMs) && timeoutMs > 0, 'MOPS timeoutMs 必須是正數')
  ensure(Array.isArray(backoffMs) && backoffMs.length && backoffMs.every((ms) => Number.isFinite(ms) && ms >= 0), 'MOPS backoffMs 不合法')
  const source = SOURCES.mops_income_statement
  const form = {
    encodeURIComponent: '1',
    step: '1',
    firstin: '1',
    off: '1',
    queryName: 'co_id',
    inpuType: 'co_id',
    TYPEK: 'all',
    isnew: 'false',
    co_id: String(stockId),
    year: String(rocYear),
    season: String(season).padStart(2, '0'),
  }
  const transientStatuses = new Set([307, 408, 425, 429, 500, 502, 503, 504])
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const controller = new AbortController()
    let timer
    let status = null
    let location = null
    let stage = 'headers'
    const deadlineError = new CollectorError(`MOPS whole-body timeout ${timeoutMs}ms`)
    deadlineError.retriable = true
    try {
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(deadlineError); reject(deadlineError) }, timeoutMs)
      })
      const request = (async () => {
        const response = await fetchImpl(source.url, {
          method: 'POST',
          // Never POST to an arbitrary redirect destination. Transient 307 is
          // retried at this exact official endpoint, retaining the same form.
          redirect: 'manual',
          headers: {
            'User-Agent': 'Mozilla/5.0 (podcast-candidate-financials; official-data)',
            Referer: source.referer,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams(form).toString(),
          signal: controller.signal,
        })
        status = response.status
        const rawLocation = response.headers?.get?.('location')
        if (rawLocation) {
          try {
            const redirect = new URL(rawLocation, source.url)
            // Diagnostic only; omit query strings/userinfo rather than log tokens.
            location = `${redirect.protocol}//${redirect.host}${redirect.pathname}`
          } catch { location = 'INVALID_LOCATION' }
        }
        if (!response.ok) {
          const error = new CollectorError(`HTTP ${status} location=${location ?? 'none'}`)
          error.retriable = transientStatuses.has(status)
          controller.abort(error)
          throw error
        }
        stage = 'body'
        const html = await response.text()
        // Keep ordinary no-data pages on the existing parser/gaps path. An
        // explicit access challenge is not a successful financial response.
        if (!/<t[dh][^>]*>\s*會計項目\s*<\/t[dh]>/u.test(html)
          && /captcha|access denied|request rejected|verify (?:that )?you are human|cloudflare|存取過於頻繁|查詢過於頻繁/iu.test(html)) {
          const error = new CollectorError('MOPS_ACCESS_CHALLENGE: 回應為存取驗證頁，非財報')
          error.retriable = false
          throw error
        }
        return { html, form, bytes: Buffer.byteLength(html) }
      })()
      return await Promise.race([request, deadline])
    } catch (cause) {
      const retriable = typeof cause?.retriable === 'boolean'
        ? cause.retriable
        : controller.signal.aborted || ['TypeError', 'AbortError', 'TimeoutError'].includes(cause?.name)
      const error = new CollectorError(`${source.url} co_id=${stockId} attempt=${attempt}/${attempts} stage=${stage} ${cause.message}`)
      Object.assign(error, { cause, status, location, retriable, attempt })
      onAttempt?.({ stock_id: String(stockId), attempt, attempts, stage, status, location, retriable, error: cause.message })
      if (!retriable || attempt === attempts) throw error
    } finally {
      clearTimeout(timer)
    }
    await sleep(backoffMs[Math.min(attempt - 1, backoffMs.length - 1)])
  }
}

// ── 主流程 ──────────────────────────────────────────────────────────────────

export function manifestRelativePath(episodeArg) {
  return `${episodeArg}/editorial-intake-sources/research/candidate-financials.json`
}

/**
 * 把 `relative` 走到底，逐段擋 symlink，再用 realpath 確認解出來的路徑真的還在
 * `podcastRoot` 底下——lexical 檢查（禁 `..`／絕對路徑）擋得住寫死的跳脫，
 * 擋不住「中間某一段本身是 symlink，指到 root 外面」。任一段不存在、是
 * symlink，或 realpath 逃出 root，一律回 null（不是丟例外——呼叫端決定要
 * 拒絕還是當成 cache miss）。
 */
function resolveContainedPath(podcastRoot, relative) {
  if (typeof relative !== 'string' || relative === '' || path.isAbsolute(relative) || relative.includes('\\')
    || relative.split('/').some((part) => !part || part === '.' || part === '..')) {
    return null
  }
  let current = podcastRoot
  for (const part of relative.split('/')) {
    current = path.join(current, part)
    if (!fs.existsSync(current)) return null
    if (fs.lstatSync(current).isSymbolicLink()) return null
  }
  let realRoot
  let realTarget
  try {
    realRoot = fs.realpathSync(podcastRoot)
    realTarget = fs.realpathSync(current)
  } catch {
    return null
  }
  if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) return null
  return current
}

/** 規範相對路徑 + lstat/symlink/realpath 圍籬 + 實體 bytes／sha 全部驗過才算數。 */
function verifyPinnedFile(podcastRoot, relative, expectedSha256, expectedBytes) {
  const resolved = resolveContainedPath(podcastRoot, relative)
  if (!resolved) return false
  const bytes = fs.readFileSync(resolved)
  if (typeof expectedBytes === 'number' && bytes.length !== expectedBytes) return false
  return sha256(bytes) === expectedSha256
}

/**
 * `selectionContext` 是呼叫端（`prepare-cowork-materials.mjs`）據以選出候選的
 * 證據：universe／postclose delta 等 receipt。這裡**不接受宣稱**——每一筆
 * `source_refs` 都要驗過路徑圍籬與實體 sha／bytes，驗不過直接丟例外（fail
 * closed，不降級成「當作沒給」）。空陣列一律拒絕：那等於讓 selectionContext
 * 形同虛設，永遠不會讓 cache 失效。
 */
function validateSelectionContext(podcastRoot, selectionContext) {
  ensure(selectionContext && typeof selectionContext === 'object' && !Array.isArray(selectionContext),
    'selectionContext 要是物件')
  ensure(typeof selectionContext.coverage === 'string' && selectionContext.coverage.length > 0,
    'selectionContext.coverage 要是非空字串')
  ensure(selectionContext.membership && typeof selectionContext.membership === 'object',
    'selectionContext.membership 要是物件')
  ensure(Array.isArray(selectionContext.source_refs) && selectionContext.source_refs.length > 0,
    'selectionContext.source_refs 要是非空陣列（空陣列會讓 cache 永遠驗不出變化）')
  for (const ref of selectionContext.source_refs) {
    ensure(ref && typeof ref.path === 'string' && /^[0-9a-f]{64}$/u.test(ref.sha256 ?? '')
      && Number.isInteger(ref.bytes) && ref.bytes >= 0,
      `selectionContext.source_refs 欄位不合法：${JSON.stringify(ref)}`)
    ensure(verifyPinnedFile(podcastRoot, ref.path, ref.sha256, ref.bytes),
      `selectionContext.source_refs 宣稱的 sha／bytes 與實體不符或路徑不安全：${ref.path}`)
  }
}

export function requestFingerprint({ episodeArg, asOfDate, stockIds, selectionContext }) {
  return sha256(JSON.stringify(canonicalJsonValue({
    version: MANIFEST_VERSION,
    normalization_revision: 'statement-scope-transport-gap-v1',
    episode: episodeArg,
    as_of_date: asOfDate,
    stock_ids: [...stockIds].sort(),
    sources: Object.fromEntries(Object.entries(SOURCES).map(([key, value]) => [key, value.url])),
    // 候選代碼與截點沒變，選股證據（universe／postclose delta）可能在同一天內
    // 更新——這批 sha 沒有併進來的話，10:00 抓的結果會在 16:30 證據更新後
    // 繼續被當成 cache hit 沿用。沒有 selectionContext 時這個 key 是
    // undefined，JSON.stringify 會整個省略，指紋跟舊版逐位元組相同。
    selection_context_refs: selectionContext
      ? [...selectionContext.source_refs].map((ref) => ({ path: ref.path, sha256: ref.sha256 })).sort((a, b) => a.path.localeCompare(b.path))
      : undefined,
  })))
}

/**
 * 已有同參數輸出就重用，**但 cache key 是參數指紋 + 每一份 raw 的實體 sha**，
 * 不是「今天已經跑過了」。日期型 cache 會在資料截點改變時靜默沿用舊值。
 * 每一份 receipt 都走 `verifyPinnedFile`（路徑圍籬 + 實體 sha／bytes），不是
 * 只驗 `existsSync` 加 sha——那對「檔案被覆寫成別的內容」全瞎。
 */
export function readCachedManifest(podcastRoot, manifestFile, fingerprint) {
  if (!fs.existsSync(manifestFile)) return null
  let cached
  try {
    cached = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
  } catch {
    return null
  }
  if (cached?.request_fingerprint !== fingerprint) return null
  if (!Array.isArray(cached.source_receipts) || cached.source_receipts.length < 4) return null
  for (const key of ['monthly_revenue_twse', 'monthly_revenue_tpex', 'quarterly_income_twse', 'quarterly_income_tpex']) {
    if (!cached.source_receipts.some((receipt) => receipt.dataset === SOURCES[key].dataset)) return null
  }
  for (const receipt of cached.source_receipts) {
    if (!verifyPinnedFile(podcastRoot, receipt.path, receipt.sha256, receipt.bytes)) return null
  }
  return cached
}

export async function collectCandidateFinancials({
  podcastRoot = DEFAULT_PODCAST_ROOT,
  episodeArg,
  asOfDate,
  stockIds,
  fetchedAt,
  fetchImpl,
  write = false,
  refresh = false,
  selectionContext,
  politeDelayMs = 1200,
  mopsFetchOptions = {},
  allowSystemicGap = false,
} = {}) {
  ensure(typeof episodeArg === 'string' && /^ep\d+$/u.test(episodeArg), `--episode 要是 ep<N>，收到 ${episodeArg}`)
  ensure(/^\d{4}-\d{2}-\d{2}$/u.test(String(asOfDate ?? '')), `--as-of 要是 YYYY-MM-DD，收到 ${asOfDate}`)
  ensure(Array.isArray(stockIds) && stockIds.length > 0, '缺 stockIds（候選由呼叫端注入，不硬編任何一集）')
  const ids = stockIds.map((id) => String(id).trim())
  ensure(ids.every((id) => /^\d{4,6}[A-Z]?$/u.test(id)), `stockIds 有不合法代號：${ids.join(',')}`)
  ensure(new Set(ids).size === ids.length, 'stockIds 有重複')
  if (selectionContext !== undefined) validateSelectionContext(podcastRoot, selectionContext)

  const resolvedFetch = fetchImpl ?? globalThis.fetch
  ensure(typeof resolvedFetch === 'function', '環境缺 fetch，且沒有注入 fetchImpl')
  const retrievedInstant = fetchedAt ? new Date(fetchedAt) : new Date()
  ensure(Number.isFinite(retrievedInstant.getTime()), `fetchedAt 不合法：${fetchedAt}`)

  const manifestRelative = manifestRelativePath(episodeArg)
  const manifestPath = path.join(podcastRoot, manifestRelative)
  const fingerprint = requestFingerprint({ episodeArg, asOfDate, stockIds: ids, selectionContext })

  // refresh=true 是呼叫端的明示旗標：不管指紋跟 raw 有沒有變，都當成 cache miss。
  const cached = refresh ? null : readCachedManifest(podcastRoot, manifestPath, fingerprint)
  if (cached) {
    return {
      manifest: {
        ...cached,
        cache: { hit: true, checked_at: taipeiTimestamp(retrievedInstant), reused_retrieved_at: cached.retrieved_at },
      },
      manifestPath,
    }
  }

  const retrievedAt = taipeiTimestamp(retrievedInstant)
  const retrievedDate = taipeiDate(retrievedInstant)
  // 補抓的界線由日期比較決定，不由呼叫端宣告。retrieved_at 永遠是真的抓取時刻。
  const retroCollected = retrievedDate > asOfDate

  const warnings = []
  const warn = (code, message, extra = {}) => { warnings.push({ code, message, ...extra }) }
  if (retroCollected) {
    warn('RETRO_BACKFILL',
      `本批於 ${retrievedDate} 抓取，晚於資料截點 ${asOfDate}；只能當事後回填證據，`
      + '不得當成截點當日的事前可交易資訊。')
  }

  const receipts = []
  const datasets = {}
  for (const key of ['monthly_revenue_twse', 'monthly_revenue_tpex', 'quarterly_income_twse', 'quarterly_income_tpex']) {
    const source = SOURCES[key]
    const { json, bytes, transport } = await fetchJson(resolvedFetch, source.url)
    const indexed = indexOpenApiRows(json, source.dataset)
    datasets[key] = { source, indexed }
    const frozen = freezeRawUnder(podcastRoot, json, { write })
    receipts.push({
      dataset: source.dataset,
      source_url: source.url,
      market: source.market,
      kind: source.kind,
      period_basis: source.period_basis,
      unit: source.unit,
      path: frozen.path,
      sha256: frozen.sha256,
      bytes: frozen.bytes,
      response_bytes: bytes,
      ...(transport ? { transport } : {}),
      row_count: indexed.rowCount,
      fetched_at: retrievedAt,
    })
  }

  const plannedMops = ids.filter((stockId) => {
    for (const key of ['quarterly_income_twse', 'quarterly_income_tpex']) {
      const row = datasets[key].indexed.byCode.get(stockId)
      if (!row) continue
      const quarter = normalizeQuarterlyIncomeRow(row, { dataset: datasets[key].source.dataset, market: datasets[key].source.market })
      return Boolean(quarter.roc_year && quarter.season)
    }
    return false
  }).length
  const transportSummary = {
    planned: plannedMops, count: 0, stock_ids: [], threshold: Math.max(3, Math.ceil(plannedMops * 0.2)),
    transport_success_count: 0, transport_success_ratio: null,
    engineering_policy: 'MOPS暫時傳輸錯誤耗盡達max(3,ceil(本批有季度錨點候選數*20%))即熔斷。分母在逐檔請求前固定；這是工程可用性政策，不是財務完整率或資料準確率。',
  }
  let systemicMopsUnavailable = false
  const candidates = []
  for (const stockId of ids) {
    const gaps = []
    let market = null
    let monthly = null
    for (const key of ['monthly_revenue_twse', 'monthly_revenue_tpex']) {
      const row = datasets[key].indexed.byCode.get(stockId)
      if (!row) continue
      market = datasets[key].source.market
      monthly = normalizeMonthlyRevenueRow(row, { dataset: datasets[key].source.dataset, market })
      break
    }
    if (!monthly) {
      gaps.push({ field: 'monthly_revenue', reason: 'NOT_IN_EITHER_MARKET_DATASET' })
      warn('CANDIDATE_MISSING_MONTHLY', `${stockId} 在 TWSE 與 TPEx 月營收兩份資料集都查無此列`, { stock_id: stockId })
    } else {
      for (const key of ['revenue', 'revenue_prior_year_same_month', 'revenue_yoy_pct_computed']) {
        if (typeof monthly[key] !== 'number' || !Number.isFinite(monthly[key])) {
          gaps.push({ field: `monthly_${key}`, reason: 'METRIC_NOT_COMPUTABLE' })
        }
      }
    }

    let quarterly = null
    for (const key of ['quarterly_income_twse', 'quarterly_income_tpex']) {
      const row = datasets[key].indexed.byCode.get(stockId)
      if (!row) continue
      const rowMarket = datasets[key].source.market
      if (market && market !== rowMarket) {
        warn('MARKET_MISMATCH', `${stockId} 月營收在 ${market} 但季報在 ${rowMarket}`, { stock_id: stockId })
      }
      market = market ?? rowMarket
      quarterly = normalizeQuarterlyIncomeRow(row, { dataset: datasets[key].source.dataset, market: rowMarket })
      break
    }
    if (!quarterly) {
      gaps.push({ field: 'quarterly_income_cumulative', reason: 'NOT_IN_EITHER_MARKET_DATASET' })
      warn('CANDIDATE_MISSING_QUARTER', `${stockId} 在兩市當期季報資料集都查無此列（可能未申報或非本期）`, { stock_id: stockId })
    }

    let mops = null
    if (quarterly?.roc_year && quarterly?.season && systemicMopsUnavailable) {
      gaps.push({ field: 'mops_income_statement', reason: 'MOPS_SYSTEMIC_UNAVAILABLE' })
      warn('MOPS_SKIPPED_AFTER_SYSTEMIC_UNAVAILABLE', `${stockId} 官方單季損益端點整批不可用；不取單季值、不以累計冒充`, { stock_id: stockId })
    } else if (quarterly?.roc_year && quarterly?.season) {
      try {
      // MOPS 是逐檔 POST，11 檔就是 11 次。官方站禮貌間隔跟 `lib/market-fetch.mjs:166`
      // 同一個量級；測試注入 fetch 時由呼叫端設 0，不讓禮貌成本落在單元測試上。
      if (politeDelayMs > 0 && receipts.some((receipt) => receipt.stock_id)) {
        await new Promise((resolve) => { setTimeout(resolve, politeDelayMs) })
      }
      const { html, form, bytes } = await fetchMopsIncome(resolvedFetch, {
        ...mopsFetchOptions,
        stockId, rocYear: quarterly.roc_year, season: quarterly.season,
      })
      transportSummary.transport_success_count++
      const frozen = freezeRawUnder(podcastRoot, { source: SOURCES.mops_income_statement.dataset, request: form, html }, { write })
      const parsed = parseMopsIncomeStatement(html, { stockId })
      receipts.push({
        dataset: SOURCES.mops_income_statement.dataset,
        source_url: SOURCES.mops_income_statement.url,
        stock_id: stockId,
        market,
        kind: SOURCES.mops_income_statement.kind,
        request: form,
        period_basis: SOURCES.mops_income_statement.period_basis,
        statement_scope: parsed.statement_scope,
        unit: SOURCES.mops_income_statement.unit,
        path: frozen.path,
        sha256: frozen.sha256,
        bytes: frozen.bytes,
        response_bytes: bytes,
        fetched_at: retrievedAt,
      })
      if (parsed.statement_scope === null) {
        gaps.push({ field: 'mops_statement_scope', reason: 'SCOPE_UNDECLARED' })
        warn('MOPS_SCOPE_UNDECLARED', `${stockId} 表題無法唯一確認合併／個別口徑；不可直接跨公司排名`, { stock_id: stockId })
      }
      if (!parsed.ok) {
        gaps.push({ field: 'mops_income_statement', reason: parsed.reason })
        warn('MOPS_UNPARSED', `${stockId} MOPS 綜合損益表解析不出表頭（${parsed.reason}）— 未產生單季口徑`, { stock_id: stockId })
      } else {
        // unit_declared 是 null（表頭根本沒印單位）也要當成「不知道是不是仟元」，
        // 不能只在「印了但不是仟元」時才警告——沒宣告的沉默一樣不完整。
        const mopsUnitKnown = /仟元|千元/u.test(parsed.unit_declared ?? '')
        if (!mopsUnitKnown) {
          warn('MOPS_UNIT_UNEXPECTED',
            `${stockId} MOPS 宣告單位「${parsed.unit_declared ?? '(未宣告)'}」無法確認是仟元，數字不可與月營收同尺度並列`,
            { stock_id: stockId })
          gaps.push({ field: 'mops_unit', reason: 'UNIT_UNKNOWN' })
        }
        const folded = foldMopsColumns(parsed, { rocYear: quarterly.roc_year })
        mops = {
          roc_year: quarterly.roc_year,
          season: quarterly.season,
          unit_declared: parsed.unit_declared,
          unit: mopsUnitKnown ? 'TWD_thousand' : 'UNKNOWN',
          statement_scope: parsed.statement_scope,
          columns: parsed.columns.map((column) => ({ label: column.label, period_basis: column.basis, roc_year: column.roc_year })),
          matched_labels: Object.fromEntries(Object.entries(parsed.lines).map(([role, line]) => [role, line?.matched_label ?? null])),
          ...folded,
        }
        for (const [basis, block] of Object.entries(folded)) {
          if (!block) {
            gaps.push({ field: `mops_${basis}`, reason: 'COLUMN_ABSENT' })
            continue
          }
          if (!block.comparable) {
            gaps.push({ field: `mops_${basis}_yoy`, reason: block.reason })
            warn('YOY_NOT_COMPARABLE', `${stockId} ${basis} 無法算 YoY：${block.reason}`, { stock_id: stockId })
          }
          // 期別對齊了不代表每個值都在——逐值驗 Revenue／GrossProfit／
          // OperatingIncome，任一邊 null／非數值就明名 gap。不這樣做的話
          // 「comparable=true 但其中一邊是空字串」會讓 YoY 全部悄悄變 null，
          // 而 complete 卻還是 true。
          for (const metric of ['revenue', 'gross_profit', 'operating_income']) {
            const currentValue = block.current?.[metric]
            const priorValue = block.prior_year?.[metric]
            const currentBad = !(typeof currentValue === 'number' && Number.isFinite(currentValue))
            const priorBad = !(typeof priorValue === 'number' && Number.isFinite(priorValue))
            if (currentBad || priorBad) {
              const reason = currentBad && priorBad ? 'BOTH_SIDES_MISSING' : currentBad ? 'CURRENT_MISSING' : 'PRIOR_MISSING'
              gaps.push({ field: `mops_${basis}_${metric}`, reason })
              warn('MOPS_METRIC_INCOMPLETE', `${stockId} ${basis} ${metric} 缺值（${reason}），YoY 不完整`, { stock_id: stockId })
            }
          }
        }
        for (const role of ['revenue', 'gross_profit', 'operating_income']) {
          if (!parsed.lines[role]) {
            gaps.push({ field: `mops_line_${role}`, reason: 'ROW_LABEL_NOT_MATCHED' })
            warn('MOPS_ROW_MISSING', `${stockId} MOPS 表沒有命中 ${role} 的任何候選列名`, { stock_id: stockId })
          }
        }
        // 我們自算的比率 vs MOPS 自己印的 %。差超過 0.05pp 代表其中一邊的
        // 分母不是我們以為的那一個——寧可紅，不要印一張看起來漂亮的比較表。
        for (const block of [folded.single_quarter, folded.cumulative_ytd]) {
          for (const side of [block?.current, block?.prior_year]) {
            if (!side) continue
            for (const [computedKey, reportedKey] of [
              ['gross_margin_pct', 'gross_margin_pct_reported'],
              ['operating_margin_pct', 'operating_margin_pct_reported'],
            ]) {
              const computed = side[computedKey]
              const reported = side[reportedKey]
              if (computed === null || reported === null) continue
              if (Math.abs(computed - reported) > 0.05) {
                warn('MARGIN_PCT_DISAGREEMENT',
                  `${stockId} ${side.period_label} 的 ${computedKey} 自算 ${computed} vs 官方印 ${reported}，差 > 0.05pp`,
                  { stock_id: stockId })
              }
            }
          }
        }
      }
      } catch (error) {
        if (error.retriable !== true) throw error
        const gap = {
          field: 'mops_income_statement', reason: 'MOPS_TRANSPORT_EXHAUSTED',
          status: error.status ?? null, attempts: error.attempt ?? null, location: error.location ?? null,
          source_url: SOURCES.mops_income_statement.url, last_error: error.message,
        }
        gaps.push(gap)
        warn('MOPS_TRANSPORT_EXHAUSTED', `${stockId} MOPS暫時傳輸失敗重試耗盡；單季財務未知，不得用累計或其他公司補值`, { stock_id: stockId, ...gap })
        transportSummary.count++
        transportSummary.stock_ids.push(stockId)
        if (transportSummary.count >= transportSummary.threshold) {
          if (allowSystemicGap) {
            systemicMopsUnavailable = true
            warn('MOPS_SYSTEMIC_UNAVAILABLE', `MOPS 單季損益 ${transportSummary.count}/${plannedMops} 檔傳輸耗盡；後續候選明列缺口，禁止引用單季口徑`)
          } else {
          const systemic = new CollectorError(`MOPS_SYSTEMIC_UNAVAILABLE exhausted=${transportSummary.count} planned=${plannedMops} threshold=${transportSummary.threshold} stock_ids=${transportSummary.stock_ids.join(',')}`)
          systemic.mops_transport_summary = { ...transportSummary }
          throw systemic
          }
        }
      }
    } else if (!quarterly) {
      gaps.push({ field: 'mops_income_statement', reason: 'NO_QUARTER_ANCHOR' })
    }

    const crossCheck = unitCrossCheck({
      monthly,
      quarterCumulativeRevenue: quarterly?.revenue ?? null,
      season: quarterly?.season ?? null,
    })
    if (crossCheck.status === 'DEVIATION') {
      warn('UNIT_CROSS_CHECK_DEVIATION',
        `${stockId} 月營收累計減季報累計＝${crossCheck.implied_month_revenue}，與當月營收 ${crossCheck.reported_month_revenue} 差 ${crossCheck.deviation_pct}%`,
        { stock_id: stockId })
    }

    // 開放 API 的累計口徑 vs MOPS 的累計欄，應該是同一份財報的同一個數字。
    // 對不上就是兩邊的期別或口徑理解錯了，必須顯式，不能靜默取其一。
    const mopsCumulativeRevenue = mops?.cumulative_ytd?.current?.revenue ?? null
    if (quarterly?.revenue !== null && quarterly?.revenue !== undefined && mopsCumulativeRevenue !== null
      && quarterly.revenue !== mopsCumulativeRevenue) {
      warn('CUMULATIVE_SOURCE_DISAGREEMENT',
        `${stockId} 開放 API 累計營收 ${quarterly.revenue} ≠ MOPS 累計欄 ${mopsCumulativeRevenue}`,
        { stock_id: stockId })
      gaps.push({ field: 'quarterly_income_cumulative', reason: 'CUMULATIVE_SOURCE_DISAGREEMENT' })
    }

    candidates.push({
      stock_id: stockId,
      company_name: monthly?.company_name ?? quarterly?.company_name ?? null,
      market,
      monthly_revenue: monthly,
      quarterly_income_cumulative: quarterly,
      quarterly_income_mops: mops,
      unit_cross_check: crossCheck,
      gaps,
      // 有東西才算 complete。空 gaps 不是「沒問題」的同義詞，是「每個欄位都拿到了」。
      complete: gaps.length === 0,
    })
    if (write && (candidates.length % 25 === 0 || candidates.length === ids.length)) {
      console.error(`[candidate-financials] completed=${candidates.length}/${ids.length} latest_stock=${stockId} mops_transport_exhausted=${transportSummary.count}/${transportSummary.threshold}`)
    }
  }

  transportSummary.transport_success_ratio = plannedMops > 0 ? transportSummary.transport_success_count / plannedMops : null
  const manifest = {
    version: MANIFEST_VERSION,
    episode: episodeArg,
    as_of_date: asOfDate,
    retrieved_at: retrievedAt,
    retro_collected: retroCollected,
    request_fingerprint: fingerprint,
    requested_stock_ids: ids,
    unit_policy: {
      monthly_revenue: 'TWD_thousand',
      quarterly_income: 'TWD_thousand',
      note: '公開 TWSE／TPEx 與 MOPS 都以新台幣仟元申報；不與 FinMind 的元（amountNTD）混用。',
    },
    period_basis_policy: {
      monthly_revenue: 'monthly',
      quarterly_income_cumulative: 'cumulative_ytd',
      quarterly_income_mops: 'single_quarter_and_cumulative_ytd',
      statement_scope: 'MOPS表題明標 consolidated／individual；缺失或衝突為null。個別與合併口徑不得直接跨公司排名；單檔同文件的同期比較仍保留原值，跨來源累計分歧須先釐清。',
      note: '開放 API 的季損益是年初至季末累計；單季只從 MOPS 的單季欄取，禁止用累計冒充單季。',
    },
    timing_policy: {
      note: 'retro_collected 只比較 retrieved_at 的西曆日期與 as_of_date，是否同一天不代表也不證明'
        + '抓取當下的實際時刻早於或晚於任何盤中／盤後截點；同日不等於「事前已知」。公告可用時間未知時'
        + '本檔不猜，manifest 只記官方出表日／抓取時刻。',
    },
    selection_context: selectionContext
      ? { coverage: selectionContext.coverage, membership: selectionContext.membership, source_refs: selectionContext.source_refs }
      : null,
    candidates,
    mops_transport_summary: transportSummary,
    source_receipts: receipts,
    warnings,
    cache: { hit: false },
  }

  if (write) {
    manifest.output = { path: manifestRelative, bytes: null }
    const bytes = writeJsonAtomic(manifestPath, manifest)
    manifest.output.bytes = bytes
  }
  return { manifest, manifestPath }
}

// ── CLI ─────────────────────────────────────────────────────────────────────

export function usage() {
  return [
    '用法：node tools/collect-candidate-financials.mjs --episode ep<N> --as-of YYYY-MM-DD',
    '      --stocks 3026,2327,... [--podcast-dir path] [--write] [--refresh]',
    '',
    '候選清單由呼叫端注入（--stocks 或 collectCandidateFinancials({ stockIds })），不硬編任何一集。',
    '--refresh 略過 cache 強制重抓。沒有 --fetched-at：live CLI 一律用真正的現在時刻，',
    '不接受任何人為回填抓取時刻（測試注入走 collectCandidateFinancials({ fetchedAt }) 直接呼叫）。',
    '輸出：<episode>/editorial-intake-sources/research/candidate-financials.json',
  ].join('\n')
}

export function parseArgs(argv) {
  const options = { podcastRoot: DEFAULT_PODCAST_ROOT, write: false }
  const valueFlags = new Set(['--episode', '--as-of', '--stocks', '--podcast-dir', '--polite-delay-ms'])
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--write') { options.write = true; continue }
    if (flag === '--refresh') { options.refresh = true; continue }
    if (flag === '--help' || flag === '-h') { options.help = true; continue }
    if (!valueFlags.has(flag) || argv[index + 1] === undefined) throw new CollectorError(usage())
    const value = argv[++index]
    if (flag === '--episode') options.episodeArg = value
    if (flag === '--as-of') options.asOfDate = value
    if (flag === '--stocks') options.stockIds = value.split(',').map((id) => id.trim()).filter(Boolean)
    if (flag === '--podcast-dir') options.podcastRoot = path.resolve(value)
    if (flag === '--polite-delay-ms') options.politeDelayMs = Number(value)
  }
  return options
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    process.stdout.write(`${usage()}\n`)
    return
  }
  const { manifest, manifestPath } = await collectCandidateFinancials(options)
  const complete = manifest.candidates.filter((candidate) => candidate.complete).length
  process.stdout.write(
    `${manifest.warnings.length === 0 ? 'PASS' : 'PASS-WITH-WARNINGS'} ${manifest.episode}：`
    + `候選 ${complete}/${manifest.candidates.length} 檔欄位齊全、`
    + `raw receipt ${manifest.source_receipts.length} 份、warnings ${manifest.warnings.length} 筆；`
    + `as_of ${manifest.as_of_date} / retrieved ${manifest.retrieved_at}`
    + `${manifest.retro_collected ? '（retro_collected）' : ''}\n`
    + `${options.write ? `已寫 ${manifestPath}` : '（未加 --write，未寫檔）'}\n`,
  )
  for (const warning of manifest.warnings) process.stdout.write(`  ⚠ ${warning.code} ${warning.message}\n`)
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(THIS_FILE)
if (isMain) {
  main().catch((error) => {
    process.stderr.write(`FAIL ${error.message}\n`)
    process.exitCode = 1
  })
}
