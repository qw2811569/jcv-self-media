import fs from 'node:fs'
import path from 'node:path'

export const INSTITUTIONAL_ACTORS = Object.freeze([
  'dealer_proprietary',
  'dealer_hedge',
  'investment_trust',
  'foreign_ex_dealer',
  'foreign_dealer',
  'three_major_total',
])

export function unpublishedInstitutionalFlows() {
  return Object.fromEntries(INSTITUTIONAL_ACTORS.map((actor) => [actor, {
    buy_ntd: 0,
    sell_ntd: 0,
    net_ntd: 0,
    data_status: 'not_published',
  }]))
}

export function t86PublicationState(t86, { recording = false, observed = '' } = {}) {
  const published = t86?.stat === 'OK'
    && Array.isArray(t86?.fields)
    && t86.fields.length > 0
    && Array.isArray(t86?.data)
    && t86.data.length > 0
  if (published) return { published: true, fallback_reason: null }

  const detail = observed || `官方回 stat「${t86?.stat ?? '無 stat'}」、fields ${(t86?.fields ?? []).length} 欄、data ${(t86?.data ?? []).length} 列`
  if (!recording) throw new Error(`TWSE T86 個股法人尚未發布（${detail}）`)
  return {
    published: false,
    fallback_reason: `TWSE T86 個股法人尚未發布（${detail}）；價格層保留，法人層停在最後完整交易日`,
  }
}

export function buildRecordingFreshness(sessionDates, fallbackSessions = []) {
  const sessions = [...sessionDates]
  if (!sessions.length) throw new Error('recording freshness 缺交易日')
  const priceAsOf = sessions.at(-1)
  if (!fallbackSessions.length) {
    return {
      price_as_of: priceAsOf,
      institutional_as_of: priceAsOf,
      is_fallback: false,
      fallback_reason: null,
    }
  }
  if (fallbackSessions.length !== 1 || fallbackSessions[0].date !== priceAsOf) {
    throw new Error('錄音 fallback 只能出現在最新價格交易日；較早 T86 缺漏仍須 fail-closed')
  }
  if (sessions.length < 2) {
    throw new Error('最新 T86 未發布，但 pack 內沒有前一個完整法人交易日可作 institutional_as_of')
  }
  const fallbackReason = String(fallbackSessions[0].reason ?? '').trim()
  if (!fallbackReason) throw new Error('錄音 fallback 必須留下 fallback_reason')
  return {
    price_as_of: priceAsOf,
    institutional_as_of: sessions.at(-2),
    is_fallback: true,
    fallback_reason: fallbackReason,
  }
}

export function writeMarketPackDraft({ outDir, pack, recording = false }) {
  fs.mkdirSync(outDir, { recursive: true })
  const basename = recording ? 'recording-market-pack.draft.json' : 'market-pack.draft.json'
  const draft = path.join(outDir, basename)
  fs.writeFileSync(draft, `${JSON.stringify(pack, null, 1)}\n`)
  return draft
}
