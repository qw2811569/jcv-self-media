// 官方公司行動 resolver（可重跑）
//
// 事實分兩層，兩層都要，缺一律 fail closed：
//
//   1) **事件層**——「那天到底有沒有事件」以及當天的官方前收盤／參考價／權值／息值。
//      上市走 TWSE `TWT49U` 除權除息計算結果表，上櫃走 TPEx `exDailyQ`。
//      兩支都吃日期區間，整個累計視窗一次抓得完。
//      ⚠ 不要換成 `TWT48U` 除權息預告表：實測 `startDate=endDate=20260902` 回來的 83 筆
//      全是 09-07 之後的未來事件，**它整組忽略日期參數**，拿去查歷史只會拿到空集合然後假綠。
//
//   2) **比率層**——配股率。上市只能從 `t187ap45_L` 的「配股(元/股)」÷ 面額取得，
//      因為 TWT49U 只印「權值+息值」合計；拿前後價差回推比率＝用結論證明前提，本檔禁止。
//      上櫃 `exDailyQ` 直接給「每仟股無償配股」，不必外接第二支。
//
//   3) **面額層**——配股(元/股) ÷ 面額 才是股數比率，所以面額是比率的分母，不是背景常識。
//      來源 `t187ap03_L` 公司基本資料的「普通股每股面額」欄（原文長這樣：
//      `新台幣                 10.0000元`）。**沒有預設值**：查不到、幣別不是新台幣、
//      或同一代號查到兩個不同面額，一律 fail closed。
//      舊版 `DEFAULT_PAR_VALUE = 10` 靠「猜錯就重建不出官方權值」擋，但那只擋得住
//      「面額錯且比率因此錯」；面額與申報配股同時偏移（例：面額 5 配 9.913973）
//      重建照樣過。分母不能用猜的。
//
// 綁定方式：把比率層的**宣告值**代進官方公式重建參考價，重建不出官方權值就 fail closed。
// 價差在這裡只當 verifier，不當來源。
//
// 現金金額**一律取官方事件層的息值，不取 `t187ap45_L` 的申報現金**。
// 2026-09-08 實測九檔九事件：3189（申報 1.75／官方息值 1.517564）、3711（6.6／6.584838）、
// 3037（2.0／1.980153）、3231（5.5／5.500622）四檔對不上，最大差 13.3%。
// 申報值是決議金額，實際除息採用的是基準日換算後的每股金額，兩者不是同一個東西。

import { createHash } from 'node:crypto'
import { gzipSync, gunzipSync } from 'node:zlib'

export const TWSE_EX_RIGHTS_DATASET = 'TWSE TWT49U 除權除息計算結果表官方抽核'
export const TPEX_EX_RIGHTS_DATASET = 'TPEx exDailyQ 除權除息計算結果官方抽核'
export const TWSE_COMPANY_PROFILE_DATASET = 'TWSE t187ap03_L 普通股面額官方抽核'
export const TWSE_COMPANY_PROFILE_URL = 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L'

// 官方參考價只印到小數第二位（實測 6669 2026-09-02：精確 2614.997359 → 官方 2614.99），
// 所以「前收盤 − 參考價」跟官方權值天生會差到 0.01。內部一致性檢查用這個容差，
// 比率重建則另外用更緊的容差（見 RATIO_TOLERANCE）。
const REFERENCE_PRICE_TOLERANCE = 0.011

// 比率重建容差。實測 6669 用官方申報配股 19.827946 元/股 重建權值＝5185.002641，
// 官方 5185.002642，差 1e-6。放 0.01 仍等於要求比率精確到 ~1e-5，牙齒夠。
const RATIO_TOLERANCE = 0.01

function numberOrNull(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const raw = String(value).replaceAll(',', '').trim()
  if (raw === '') return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : null
}

function requireNumber(value, label) {
  const parsed = numberOrNull(value)
  if (parsed == null) throw new Error(`${label} 無法解析為數字：${JSON.stringify(value)}`)
  return parsed
}

/** `115年09月02日` → `2026-09-02`。年份不省略，非法日曆日回 null。 */
export function rocLabelToIso(value) {
  const match = String(value ?? '').trim().match(/^(\d{2,3})年(\d{1,2})月(\d{1,2})日$/u)
  if (!match) return null
  return buildIso(Number(match[1]) + 1911, Number(match[2]), Number(match[3]))
}

/** `115/09/02` → `2026-09-02`。 */
export function rocSlashToIso(value) {
  const match = String(value ?? '').trim().match(/^(\d{1,3})\/(\d{1,2})\/(\d{1,2})$/u)
  if (!match) return null
  return buildIso(Number(match[1]) + 1911, Number(match[2]), Number(match[3]))
}

function buildIso(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) return null
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** `1150907`（出表日期）→ `2026-09-07`。 */
export function rocCompactToIso(value) {
  const match = String(value ?? '').trim().match(/^(\d{7})$/u)
  if (!match) return null
  const digits = match[1]
  return buildIso(Number(digits.slice(0, 3)) + 1911, Number(digits.slice(3, 5)), Number(digits.slice(5, 7)))
}

function compact(isoDate) {
  const match = String(isoDate ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/u)
  if (!match) throw new Error(`日期格式錯誤（需 YYYY-MM-DD）：${isoDate}`)
  return `${match[1]}${match[2]}${match[3]}`
}

export function twseExRightsUrl(startDate, endDate) {
  const params = new URLSearchParams({
    startDate: compact(startDate),
    endDate: compact(endDate),
    response: 'json',
  })
  return `https://www.twse.com.tw/rwd/zh/exRight/TWT49U?${params}`
}

export function tpexExRightsUrl(startDate, endDate) {
  const slash = (value) => {
    compact(value)
    return String(value).replaceAll('-', '/')
  }
  const params = new URLSearchParams({
    startDate: slash(startDate),
    endDate: slash(endDate),
    response: 'json',
  })
  return `https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?${params}`
}

/**
 * `t187ap03_L` 公司基本資料 → 代號對普通股面額。
 *
 * 「普通股每股面額」原文是 `新台幣                 10.0000元`（中間是不定長度空白）。
 * 解不出來、幣別不是新台幣、或同一代號出現兩個不同面額，都**不放進 map**——
 * 缺席會在 resolver 那裡 throw，比放一個猜的值安全。
 */
export function parseCompanyParValues(rows, { sourceUrl = null } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('TWSE t187ap03_L 不是非空陣列，面額來源不得當成「查無資料」略過')
  }
  const map = new Map()
  const conflicts = new Set()
  for (const row of rows) {
    const code = String(row?.['公司代號'] ?? '').trim()
    if (!/^\d{4}$/u.test(code)) continue
    const raw = String(row?.['普通股每股面額'] ?? '').trim()
    const match = raw.match(/^新[臺台]幣\s*([\d,]+(?:\.\d+)?)\s*元$/u)
    const parValue = match ? numberOrNull(match[1]) : null
    const entry = {
      code,
      par_value: parValue != null && parValue > 0 ? parValue : null,
      currency: match ? 'TWD' : null,
      raw,
      as_of: rocCompactToIso(row?.['出表日期']),
      dataset: TWSE_COMPANY_PROFILE_DATASET,
      source_url: sourceUrl,
      reason: match
        ? (parValue != null && parValue > 0 ? null : `面額數值不是正數：${raw}`)
        : `「普通股每股面額」不是新台幣計價或格式不認得：${JSON.stringify(raw)}`,
    }
    const existing = map.get(code)
    if (existing && existing.par_value !== entry.par_value) {
      conflicts.add(code)
      map.set(code, { ...entry, par_value: null, reason: `同一代號在 t187ap03_L 有兩個不同面額（${existing.raw} / ${entry.raw}）` })
      continue
    }
    if (!conflicts.has(code)) map.set(code, entry)
  }
  if (map.size === 0) throw new Error('TWSE t187ap03_L 解不出任何一檔的普通股面額')
  return map
}

/** 官方「權/息」欄位轉成兩個 boolean。TWSE 印「權」「息」「權息」，TPEx 印「除權」「除息」「除權息」。 */
export function kindFlags(kind) {
  const raw = String(kind ?? '').trim()
  if (!raw) throw new Error('官方「權/息」欄位是空的')
  const hasStock = raw.includes('權')
  const hasCash = raw.includes('息')
  if (!hasStock && !hasCash) throw new Error(`無法辨識的官方「權/息」欄位：${raw}`)
  return { hasStock, hasCash }
}

export function parseTwseExRights(body, { sourceUrl = null } = {}) {
  const fields = body?.fields
  const data = body?.data
  if (!Array.isArray(fields) || !Array.isArray(data)) throw new Error('TWSE TWT49U 缺 fields／data')
  const required = ['資料日期', '股票代號', '除權息前收盤價', '除權息參考價', '權值+息值', '權/息']
  for (const field of required) {
    if (!fields.includes(field)) throw new Error(`TWSE TWT49U 缺欄位：${field}`)
  }
  const at = Object.fromEntries(fields.map((field, index) => [field, index]))
  return data.flatMap((row) => {
    const code = String(row[at['股票代號']] ?? '').trim()
    if (!/^\d{4}$/u.test(code)) return []
    const eventDate = rocLabelToIso(row[at['資料日期']])
    if (!eventDate) throw new Error(`TWSE TWT49U 資料日期無法解析：${row[at['資料日期']]}`)
    return [{
      code,
      name: String(row[at['股票名稱']] ?? '').trim(),
      event_date: eventDate,
      kind: String(row[at['權/息']] ?? '').trim(),
      prior_close: requireNumber(row[at['除權息前收盤價']], `${code} ${eventDate} 除權息前收盤價`),
      reference_price: requireNumber(row[at['除權息參考價']], `${code} ${eventDate} 除權息參考價`),
      rights_and_dividend_value: requireNumber(row[at['權值+息值']], `${code} ${eventDate} 權值+息值`),
      // TWT49U 只給合計，沒有拆開的權值／息值。null 是「這支表沒有」，不是 0。
      rights_value: null,
      dividend_value: null,
      stock_ratio_official: null,
      cash_official: null,
      // TWT49U 沒有現增欄位。真有現增時，下面的參考價重建（現增率當 0）會對不上官方權值
      // 而 fail closed；null 是「這支表沒說」，不能當成「確定沒有」。
      subscription_shares_official: null,
      market: 'TWSE',
      dataset: TWSE_EX_RIGHTS_DATASET,
      source_url: sourceUrl,
    }]
  })
}

export function parseTpexExRights(body, { sourceUrl = null } = {}) {
  const table = body?.tables?.find((candidate) => {
    const fields = candidate?.fields ?? []
    return ['除權息日期', '代號', '權/息', '現金股利', '每仟股無償配股'].every((field) => fields.includes(field))
  })
  if (!table || !Array.isArray(table.data)) throw new Error('TPEx exDailyQ 缺必要表格或欄位')
  const at = Object.fromEntries(table.fields.map((field, index) => [field, index]))
  const pick = (row, field) => (at[field] === undefined ? null : row[at[field]])
  return table.data.flatMap((row) => {
    const code = String(row[at['代號']] ?? '').trim()
    if (!/^\d{4}$/u.test(code)) return []
    const eventDate = rocSlashToIso(row[at['除權息日期']])
    if (!eventDate) throw new Error(`TPEx exDailyQ 除權息日期無法解析：${row[at['除權息日期']]}`)
    const perThousand = requireNumber(pick(row, '每仟股無償配股'), `${code} ${eventDate} 每仟股無償配股`)
    return [{
      code,
      name: String(row[at['名稱']] ?? '').trim(),
      event_date: eventDate,
      kind: String(row[at['權/息']] ?? '').trim(),
      prior_close: requireNumber(pick(row, '除權息前收盤價'), `${code} ${eventDate} 除權息前收盤價`),
      reference_price: requireNumber(pick(row, '除權息參考價'), `${code} ${eventDate} 除權息參考價`),
      rights_and_dividend_value: requireNumber(pick(row, '權值+息值'), `${code} ${eventDate} 權值+息值`),
      rights_value: numberOrNull(pick(row, '權值')),
      dividend_value: numberOrNull(pick(row, '息值')),
      stock_ratio_official: perThousand / 1000,
      cash_official: requireNumber(pick(row, '現金股利'), `${code} ${eventDate} 現金股利`),
      subscription_shares_official: requireNumber(pick(row, '現金增資股數'), `${code} ${eventDate} 現金增資股數`),
      market: 'TPEX',
      dataset: TPEX_EX_RIGHTS_DATASET,
      source_url: sourceUrl,
    }]
  })
}

const POLICY_CASH_FIELDS = [
  '股東配發-盈餘分配之現金股利(元/股)',
  '股東配發-法定盈餘公積發放之現金(元/股)',
  '股東配發-資本公積發放之現金(元/股)',
]
const POLICY_STOCK_FIELDS = [
  '股東配發-盈餘轉增資配股(元/股)',
  '股東配發-法定盈餘公積轉增資配股(元/股)',
  '股東配發-資本公積轉增資配股(元/股)',
]

/**
 * `t187ap45_L` 一列 → 正規化申報值。
 *
 * **欄位「缺」與官方寫 `'0.0'` 不是同一件事**，所以這裡不再把缺值折成 0：
 * 缺欄記進 `missing_fields`、非有限數或負數記進 `invalid_fields`，由 resolver 拒收。
 * 舊版靜默當 0，於是欄名改版（或某一項配股沒回傳）會讓比率算小而全鏈無感；
 * 負數更糟——實測把「法定盈餘公積轉增資配股」設 -1、「盈餘轉增資配股」設 20.827946，
 * 加總仍是 19.827946，重建照樣過，錯的申報值完全隱形。
 */
export function normalizeDividendPolicy(policy) {
  const missing = []
  const invalid = []
  const sum = (fields) => fields.reduce((total, field) => {
    if (!Object.hasOwn(policy ?? {}, field)) {
      missing.push(field)
      return total
    }
    const value = numberOrNull(policy[field])
    if (value == null || !Number.isFinite(value) || value < 0) {
      invalid.push(`${field}=${JSON.stringify(policy[field])}`)
      return total
    }
    return total + value
  }, 0)
  const declaredCash = sum(POLICY_CASH_FIELDS)
  const declaredStock = sum(POLICY_STOCK_FIELDS)
  return {
    code: String(policy?.['公司代號'] ?? '').trim(),
    year_roc: String(policy?.['股利年度'] ?? '').trim() || null,
    progress: String(policy?.['決議（擬議）進度'] ?? '').trim() || null,
    declared_cash_per_share: declaredCash,
    declared_stock_per_share: declaredStock,
    missing_fields: missing,
    invalid_fields: invalid,
  }
}

/**
 * 股利年度（民國）必須配得上事件日期。2026-09-02 的除權事件對應 115 年，
 * 而股利通常是分派前一個會計年度的盈餘，所以合法集合是 `{事件民國年, 事件民國年 - 1}`。
 * CA-04 實測：舊版把 `股利年度=100` 的申報列照收，等於「有一列配股 > 0 就好」。
 */
export function dividendYearMatchesEvent(yearRoc, eventDate) {
  const eventYear = Number(String(eventDate ?? '').slice(0, 4))
  const declared = numberOrNull(yearRoc)
  if (!Number.isInteger(eventYear) || declared == null || !Number.isInteger(declared)) return false
  const eventRoc = eventYear - 1911
  return declared === eventRoc || declared === eventRoc - 1
}

/**
 * TWSE 官方公式（`TWT49U` 回應的 `formula` 欄原文）：
 *   除權息參考價 = (除權息前收盤價 − 息值 + 現金增資認購價×現金增資配股率) / (1 + 無償配股率 + 現金增資配股率)
 *   權值+息值 = 除權息前收盤價 − 除權息參考價
 */
export function reconstructRightsValue({
  priorClose,
  cash,
  stockRatio,
  subscriptionRatio = 0,
  subscriptionPrice = 0,
}) {
  const denominator = 1 + stockRatio + subscriptionRatio
  if (!(denominator > 0)) throw new Error(`配股率讓分母變成 ${denominator}，不可能`)
  const reference = (priorClose - cash + subscriptionPrice * subscriptionRatio) / denominator
  return { reference_price: reference, rights_and_dividend_value: priorClose - reference }
}

/**
 * 把一筆官方事件解析成 collector 要的 (現金, 配股率)。
 * 解不出來一律 throw——這裡沒有「猜一個」的分支。
 */
export function resolveOfficialCapitalEvent({ official, policies = [], parValues = null }) {
  const label = `${official.code} ${official.event_date}`
  const { hasStock, hasCash } = kindFlags(official.kind)
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(String(official.event_date ?? '')) ||
      buildIso(...String(official.event_date).split('-').map(Number)) !== official.event_date) {
    throw new Error(`${label} 事件日期不是實際存在的日曆日：${JSON.stringify(official.event_date)}`)
  }

  // 官方那一列自己要先自洽：前收盤 − 參考價 必須等於權值+息值（差只能來自參考價的兩位小數截斷）。
  // 這條擋的是欄位錯位／解析對錯欄，不是擋交易所。
  const internalDelta = Math.abs((official.prior_close - official.reference_price) - official.rights_and_dividend_value)
  if (internalDelta > REFERENCE_PRICE_TOLERANCE) {
    throw new Error(
      `${label} 官方列自己對不上：前收盤 ${official.prior_close} − 參考價 ${official.reference_price} = ` +
      `${(official.prior_close - official.reference_price).toFixed(6)}，但權值+息值 = ${official.rights_and_dividend_value}`
    )
  }

  if (Number(official.subscription_shares_official) > 0) {
    throw new Error(
      `${label} 官方列有現金增資（現金增資股數 ${official.subscription_shares_official}），` +
      '本管線不模型化現增，需人工處理'
    )
  }

  let cash
  let stockRatio
  let ratioSource
  let cashSource
  let parEvidence = null
  let matchedPolicy = null

  if (official.cash_official != null && official.stock_ratio_official != null) {
    // 上櫃：現金與配股率官方都直接給，不必外接申報表。
    cash = official.cash_official
    stockRatio = official.stock_ratio_official
    cashSource = `${official.dataset}／現金股利`
    ratioSource = `${official.dataset}／每仟股無償配股`
  } else if (hasCash && !hasStock) {
    // 上市純除息：權值 = 0，所以權值+息值 就是官方採用的每股現金。
    cash = official.rights_and_dividend_value
    stockRatio = 0
    cashSource = `${official.dataset}／權值+息值（純息）`
    ratioSource = `${official.dataset}／官方標示「${official.kind}」＝無配股`
  } else if (hasStock && !hasCash) {
    // 上市純除權：現金成分為 0（官方「權/息」欄就是這麼標的），配股率只能取申報值 ÷ 官方面額。
    parEvidence = resolveParValue(parValues, official.code, label)
    const sameCode = policies.filter((policy) => policy.code === official.code)
    // 缺欄／負數的申報列直接出局，不是「當 0 再看看能不能重建」——
    // 兩個欄位一正一負能湊出同一個總和，重建對得上但申報值是壞的。
    const broken = sameCode.filter((policy) => policy.missing_fields?.length || policy.invalid_fields?.length)
    if (broken.length) {
      const detail = broken
        .map((policy) => `${policy.year_roc}年 缺=[${(policy.missing_fields ?? []).join(',') || '無'}] 壞=[${(policy.invalid_fields ?? []).join(',') || '無'}]`)
        .join('；')
      throw new Error(
        `${label} t187ap45_L 申報列有缺欄或非法值，不得當成 0 吞掉：${detail}` +
        '——欄名改版或單欄負值都會讓配股率靜默算錯'
      )
    }
    // 年度要配得上事件；`股利年度=100` 那種十五年前的申報列不准拿來當本次比率來源。
    const yearMatched = sameCode.filter((policy) => dividendYearMatchesEvent(policy.year_roc, official.event_date))
    const candidates = yearMatched.filter((policy) => policy.declared_stock_per_share > 0)
    if (candidates.length === 0) {
      const seen = sameCode.map((policy) => `${policy.year_roc}年 配股 ${policy.declared_stock_per_share}`).join('；') || '無任何申報列'
      throw new Error(
        `${label} 官方標示「${official.kind}」，但 t187ap45_L 沒有「年度配得上這次事件（${eventRocLabel(official.event_date)}）` +
        `且配股 > 0」的申報列，無法取得官方比率（看到的是：${seen}）`
      )
    }
    const verified = candidates
      .map((policy) => {
        const ratio = policy.declared_stock_per_share / parEvidence.par_value
        const rebuilt = reconstructRightsValue({ priorClose: official.prior_close, cash: 0, stockRatio: ratio })
        return { policy, ratio, delta: Math.abs(rebuilt.rights_and_dividend_value - official.rights_and_dividend_value) }
      })
      .filter((item) => item.delta <= RATIO_TOLERANCE)
    if (verified.length === 0) {
      const tried = candidates
        .map((policy) => `${policy.year_roc}年 配股 ${policy.declared_stock_per_share} 元/股`)
        .join('；')
      throw new Error(
        `${label} 申報配股率重建不出官方權值 ${official.rights_and_dividend_value}` +
        `（官方面額 ${parEvidence.par_value} 元，來源 ${parEvidence.dataset}；試過：${tried}）` +
        '——比率或事件型態至少錯一個，不得猜'
      )
    }
    if (new Set(verified.map((item) => item.ratio)).size > 1) {
      throw new Error(`${label} 有多個不同配股率都能重建出官方權值，無法唯一決定`)
    }
    cash = 0
    stockRatio = verified[0].ratio
    matchedPolicy = verified[0].policy
    cashSource = `${official.dataset}／官方標示「${official.kind}」＝無現金`
    ratioSource = `TWSE t187ap45_L 配股(元/股) ÷ ${parEvidence.dataset} 面額 ${parEvidence.par_value}（已用官方參考價公式重建驗證）`
  } else {
    throw new Error(
      `${label} 官方標示「${official.kind}」（權息同日）。TWSE TWT49U 只印權值+息值合計，` +
      '在不倒推的前提下拆不開現金與配股，本管線 fail closed，需人工處理或補官方拆分來源'
    )
  }

  const rebuilt = reconstructRightsValue({ priorClose: official.prior_close, cash, stockRatio })
  const rebuildDelta = Math.abs(rebuilt.rights_and_dividend_value - official.rights_and_dividend_value)
  if (rebuildDelta > RATIO_TOLERANCE) {
    throw new Error(
      `${label} 解出的現金 ${cash}／配股率 ${stockRatio} 重建權值 ${rebuilt.rights_and_dividend_value.toFixed(6)}，` +
      `與官方 ${official.rights_and_dividend_value} 差 ${rebuildDelta.toFixed(6)}`
    )
  }

  const declared = matchedPolicy ?? (() => {
    const sameCode = policies.filter((policy) => policy.code === official.code)
    return sameCode.length === 1 ? sameCode[0] : null
  })()
  return {
    cash_dividend_per_share: cash,
    stock_dividend_ratio: stockRatio,
    official_kind: official.kind,
    official_prior_close: official.prior_close,
    official_reference_price: official.reference_price,
    official_rights_and_dividend_value: official.rights_and_dividend_value,
    rebuilt_rights_and_dividend_value: rebuilt.rights_and_dividend_value,
    rebuild_delta: rebuildDelta,
    cash_source: cashSource,
    ratio_source: ratioSource,
    // 面額不再是假設值。有用到面額的事件（上市配股）一定帶得出官方原文與出表日期；
    // 沒用到的（純除息、上櫃）是 null，代表「這條路徑不需要面額」，不是「面額未知」。
    par_value: parEvidence?.par_value ?? null,
    par_value_source: parEvidence
      ? `${parEvidence.dataset}／普通股每股面額「${parEvidence.raw}」（出表日期 ${parEvidence.as_of ?? '未標'}）`
      : null,
    // 申報值只當旁證留檔，不當金額來源——實測九件裡四件與官方採用值對不上。
    declared_cash_per_share: declared ? declared.declared_cash_per_share : null,
    declared_stock_per_share: declared ? declared.declared_stock_per_share : null,
    declared_dividend_year_roc: declared ? declared.year_roc : null,
    declared_dividend_progress: declared ? declared.progress : null,
  }
}

function eventRocLabel(eventDate) {
  const year = Number(String(eventDate ?? '').slice(0, 4))
  return Number.isInteger(year) ? `民國 ${year - 1911} 年` : '未知年度'
}

/** 面額只准從 `t187ap03_L` 拿。查不到／解不出來／幣別不對，全部 throw，沒有預設值分支。 */
function resolveParValue(parValues, code, label) {
  if (!(parValues instanceof Map)) {
    throw new Error(`${label} 需要官方面額才能把配股(元/股)換成股數比率，但沒有給 t187ap03_L 面額來源`)
  }
  const entry = parValues.get(code)
  if (!entry) {
    throw new Error(`${label} 在 ${TWSE_COMPANY_PROFILE_DATASET} 查不到普通股面額，不得假設 10 元`)
  }
  if (!(Number(entry.par_value) > 0)) {
    throw new Error(`${label} 官方面額不可用：${entry.reason ?? `原文 ${JSON.stringify(entry.raw)}`}`)
  }
  return entry
}

export function officialEventKey(code, date) {
  return `${code}@${date}`
}

/** 事件日期必須是真的日曆日，而且落在 `(windowStart, windowEnd]`。 */
export function assertEventDateInWindow({ label, date, windowStart, windowEnd }) {
  const iso = String(date ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(iso) || buildIso(...iso.split('-').map(Number)) !== iso) {
    throw new Error(`${label} 事件日期不是實際存在的日曆日：${JSON.stringify(date)}`)
  }
  if (!(iso > windowStart && iso <= windowEnd)) {
    throw new Error(
      `${label} 事件日期 ${iso} 不在視窗 (${windowStart}, ${windowEnd}] 內` +
      '——越界事件會把不屬於這段期間的配股／現金算進報酬'
    )
  }
  return iso
}

/** 官方事件清單裡屬於某檔、某窗的日期（含重複，重複由呼叫端判定）。 */
export function officialEventDatesInWindow({ officialEvents, code, windowStart, windowEnd }) {
  return officialEvents
    .filter((event) => event.code === code)
    .filter((event) => event.event_date > windowStart && event.event_date <= windowEnd)
    .map((event) => event.event_date)
    .sort()
}

/**
 * 兩份清單必須**逐筆**相等（不是「包含」也不是去重後相等）。
 * CA-02：同一天的事件放兩次，去重後的集合仍然相等，但報酬會被複利兩次
 * （實測 6669 本週從 −10.52% 變成 +166.91%）。所以先擋重複，再比 multiset。
 */
export function assertExactEventDateSet({ label, expected, actual }) {
  const duplicates = actual.filter((date, index) => actual.indexOf(date) !== index)
  if (duplicates.length) {
    throw new Error(
      `${label} 有同一天的重複事件：${[...new Set(duplicates)].join('、')}` +
      '——同一筆官方事件被算兩次會讓股數複利，必須合併或拆分成有官方依據的多筆'
    )
  }
  const expectedSorted = [...expected].sort()
  const actualSorted = [...actual].sort()
  const missing = expectedSorted.filter((date) => !actualSorted.includes(date))
  const extra = actualSorted.filter((date) => !expectedSorted.includes(date))
  if (missing.length || extra.length) {
    throw new Error(
      `${label} 事件集合與官方原件不一致：官方有而這裡缺=[${missing.join('、') || '無'}]／` +
      `這裡有而官方沒有=[${extra.join('、') || '無'}]（官方=[${expectedSorted.join('、') || '空'}]，` +
      `實際=[${actualSorted.join('、') || '空'}]）`
    )
  }
  return expectedSorted
}

/** 官方事件清單 vs 廠商事件清單逐日對帳。官方有、payload 沒有＝缺事件，最危險，必紅。 */
export function reconcileEventCoverage({ code, officialDates, vendorDates, windowStart, windowEnd }) {
  const inWindow = (date) => date > windowStart && date <= windowEnd
  const officialRaw = officialDates.filter(inWindow)
  const vendorRaw = vendorDates.filter(inWindow)
  // 去重之前先抓重複。舊版一進來就 `new Set()`，於是 vendor 回同一天兩筆時
  // 對帳照樣通過，而 collector 是逐筆處理 dividends 的——股數乘兩次。
  for (const [source, dates] of [['官方除權息表', officialRaw], ['FinMind', vendorRaw]]) {
    const duplicates = dates.filter((date, index) => dates.indexOf(date) !== index)
    if (duplicates.length) {
      throw new Error(
        `${code} ${source} 在 ${[...new Set(duplicates)].join('、')} 回了同一天多筆除權息事件——` +
        '同一筆事件被處理兩次會讓配股複利，不得去重後假裝沒發生'
      )
    }
  }
  const official = [...new Set(officialRaw)].sort()
  const vendor = [...new Set(vendorRaw)].sort()
  const missing = official.filter((date) => !vendor.includes(date))
  const extra = vendor.filter((date) => !official.includes(date))
  if (missing.length) {
    throw new Error(
      `${code} 官方除權息表列出 ${missing.join('、')}，但 FinMind 事件清單沒有——` +
      '缺事件會讓報酬被算成假蒸發，不得靜默略過'
    )
  }
  if (extra.length) {
    throw new Error(`${code} FinMind 有 ${extra.join('、')} 的除權息事件，官方除權息表沒有這幾天`)
  }
  return { official, vendor }
}

/**
 * 沒有官方事件卻跳過漲跌幅上限的那一天＝有人做了公司行動而兩張除權息表都沒登記
 * （減資／面額變更／股票分割都不進 TWT49U）。這條擋的是「事件層本身有洞」。
 */
export function assertNoUnexplainedPriceJump({ code, prices, officialDates, windowStart, windowEnd, limitPct = 10.5 }) {
  const inWindow = prices
    .filter((price) => price.date >= windowStart && price.date <= windowEnd)
    .sort((left, right) => left.date.localeCompare(right.date))
  const known = new Set(officialDates)
  const jumps = []
  for (let index = 1; index < inWindow.length; index += 1) {
    const previous = numberOrNull(inWindow[index - 1].close)
    const current = numberOrNull(inWindow[index].close)
    const date = inWindow[index].date
    if (previous == null || current == null || !(previous > 0)) continue
    const movePct = ((current / previous) - 1) * 100
    if (Math.abs(movePct) > limitPct && !known.has(date)) {
      jumps.push(`${date} ${movePct.toFixed(2)}%（前收 ${previous} → ${current}）`)
    }
  }
  if (jumps.length) {
    throw new Error(
      `${code} 這幾天的收盤跳動超過漲跌幅上限但官方除權息表沒有對應事件：${jumps.join('；')}` +
      '——減資／面額變更／分割不進除權息表，需人工確認後才准發布'
    )
  }
  return inWindow.length
}

/**
 * 把官方回應的**精確 bytes** 包成可內嵌 data JSON 的封存物件。
 *
 * 為什麼要內嵌而不是另存旁檔：runner 的正式產出物是七個固定檔名，多一個旁檔會在
 * staging 清理時被掃掉，verifier 就缺驗證輸入。內嵌後 7 檔介面不變。
 * 為什麼 gzip：t187ap45_L 單支就 2.4 MB，四份原文明碼會讓每週對帳單 JSON 破 4 MB。
 * gzip+base64 之後仍是**同一組 bytes**——`sha256` 與 `bytes` 都記原文的，
 * 還原時兩個都要對得上，所以壓縮沒有削弱「exact bytes」這個性質，反而多一道毀損檢查。
 */
export function archiveOfficialDocument({ id, url, body, fetchedAt, query = null, dataset = null }) {
  if (typeof body !== 'string' || body === '') throw new Error(`${id} 官方原件是空的，不得封存`)
  const buffer = Buffer.from(body, 'utf8')
  return {
    id,
    dataset,
    url,
    query,
    fetched_at_asia_taipei: fetchedAt,
    encoding: 'utf8+gzip+base64',
    bytes: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    body_gzip_base64: gzipSync(buffer, { level: 9 }).toString('base64'),
  }
}

/** 還原封存原件並核 SHA／長度。任何一項對不上就 throw——verifier 不對來路不明的 bytes 重新解析。 */
export function restoreOfficialDocument(doc) {
  const required = ['id', 'url', 'fetched_at_asia_taipei', 'encoding', 'bytes', 'sha256', 'body_gzip_base64']
  for (const field of required) {
    if (doc?.[field] === undefined || doc?.[field] === null || doc?.[field] === '') {
      throw new Error(`官方原件封存缺欄位 ${field}：${JSON.stringify(doc?.id ?? doc)}`)
    }
  }
  if (doc.encoding !== 'utf8+gzip+base64') {
    throw new Error(`${doc.id} 封存 encoding=${doc.encoding} 不認得，不對未知編碼放行`)
  }
  const buffer = gunzipSync(Buffer.from(doc.body_gzip_base64, 'base64'))
  if (buffer.length !== Number(doc.bytes)) {
    throw new Error(`${doc.id} 還原後 ${buffer.length} bytes，與封存宣告的 ${doc.bytes} 不符`)
  }
  const sha = createHash('sha256').update(buffer).digest('hex')
  if (sha !== doc.sha256) {
    throw new Error(`${doc.id} 還原後 SHA-256=${sha}，與封存宣告的 ${doc.sha256} 不符`)
  }
  return buffer.toString('utf8')
}
