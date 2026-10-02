import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const SHA256 = /^[0-9a-f]{64}$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function readRaw(rawDir, sha, label) {
  if (!SHA256.test(sha ?? '')) throw new Error(`${label} 缺合法 raw SHA-256`)
  const rawPath = path.join(rawDir, `${sha}.json`)
  if (!fs.existsSync(rawPath)) throw new Error(`${label} 找不到凍結 raw ${sha}.json`)
  const bytes = fs.readFileSync(rawPath)
  const actual = crypto.createHash('sha256').update(bytes).digest('hex')
  if (actual !== sha) throw new Error(`${label} 凍結 raw SHA-256 不符：${actual}`)
  try { return JSON.parse(bytes.toString('utf8')) }
  catch { throw new Error(`${label} 凍結 raw 不是合法 JSON`) }
}

/**
 * 從已通過 market-pack checker 的同集 pack 讀回 TPEx 逐檔行情。
 * 缺 flow_cross 表示這個 pack 沒有綁行情原檔，回傳 null 讓 caller 自行抓官方；
 * 已宣告的 evidence 若壞掉則拋錯，不能把來源損壞當成普通缺件。
 * 這支只讀；EP60 起的週三 sector-board collector 會使用，producer 本身不寫這裡。
 */
export function readTpexQuoteRawFromMarketPack({ pack, episode, date, rawDir }) {
  if (!ISO_DATE.test(date ?? '')) throw new Error('TPEx 行情日期必須是 YYYY-MM-DD')
  if (!pack || !Array.isArray(pack.source_evidence)) throw new Error('market-pack 缺 source_evidence')
  if (pack.episode !== episode) throw new Error(`market-pack 集號 ${pack.episode} ≠ ep${episode}`)
  const matches = pack.source_evidence.filter((item) =>
    item.market === 'tpex' && item.role === 'flow_cross' && item.returned_date === date)
  if (matches.length === 0) return null
  if (matches.length !== 1) throw new Error(`${date} TPEx flow_cross evidence 不唯一`)

  const evidence = matches[0]
  if (evidence.source_id !== `tpex_flow_cross_${date}` ||
      evidence.selector?.method !== 'detail_shares_x_daily_security_vwap') {
    throw new Error(`${date} TPEx flow_cross evidence 身分或方法不符`)
  }
  const quoteSha = evidence.selector?.input_raw_sha256?.quotes
  const witness = readRaw(rawDir, evidence.raw_sha256, `${date} TPEx flow_cross`)
  if (witness.date !== date || witness.market !== 'tpex' ||
      witness.method !== evidence.selector.method ||
      witness.input_raw_sha256?.quotes !== quoteSha) {
    throw new Error(`${date} TPEx flow_cross 見證與 pack 不符`)
  }

  const json = readRaw(rawDir, quoteSha, `${date} TPEx dailyQuotes`)
  const compact = date.replaceAll('-', '')
  if (String(json.date ?? '') !== compact || String(json.stat ?? '').trim() !== 'ok') {
    throw new Error(`${date} TPEx dailyQuotes 回傳日期或狀態不符`)
  }
  const table = json.tables?.[0]
  if (!table?.data?.length ||
      !table.fields?.includes('代號') ||
      !table.fields?.includes('收盤') ||
      !table.fields?.includes('成交金額(元)')) {
    throw new Error(`${date} TPEx dailyQuotes 缺逐檔行情欄位或資料`)
  }
  return { json, raw_sha256: quoteSha }
}

/** 只有完全沒有同日見證時才回退官方；見證存在但壞掉必須直接報錯。 */
export async function resolveTpexQuote({ pack, episode, date, rawDir, fetchOfficialQuote }) {
  const frozen = readTpexQuoteRawFromMarketPack({ pack, episode, date, rawDir })
  return frozen ?? await fetchOfficialQuote()
}
