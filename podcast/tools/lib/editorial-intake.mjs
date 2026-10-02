import crypto from 'node:crypto'
import { confirmedDualMarketClosure, requiredClosureRecheck } from './market-closure.mjs'

const WEEKDAYS = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])

export function sha256Bytes(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => (
      `${JSON.stringify(key)}:${canonicalJson(value[key])}`
    )).join(',')}}`
  }
  return JSON.stringify(value)
}

export function dateLabel(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(String(iso ?? ''))) throw new Error(`日期不是 ISO：${iso}`)
  const date = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw new Error(`日期不存在：${iso}`)
  }
  return `${iso}(${WEEKDAYS[date.getUTCDay()]})`
}

function decodeHtml(value) {
  const named = {
    amp: '&', apos: "'", gt: '>', lt: '<', nbsp: ' ', quot: '"',
  }
  return String(value ?? '')
    .replace(/&#(x[0-9a-f]+|\d+);/giu, (_, token) => {
      const point = token[0].toLowerCase() === 'x'
        ? Number.parseInt(token.slice(1), 16)
        : Number.parseInt(token, 10)
      return Number.isInteger(point) ? String.fromCodePoint(point) : _
    })
    .replace(/&([a-z]+);/giu, (match, name) => named[name.toLowerCase()] ?? match)
}

function cellText(value) {
  return decodeHtml(String(value ?? '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, ' ')
    .replace(/<br\s*\/?\s*>/giu, '\n')
    .replace(/<[^>]+>/gu, ' '))
    .replace(/[\t\r ]+/gu, ' ')
    .replace(/ *\n */gu, '\n')
    .trim()
}

function rocDateToIso(value) {
  const match = String(value ?? '').trim().match(/^(\d{3})\/(\d{2})\/(\d{2})$/u)
  return match ? `${Number(match[1]) + 1911}-${match[2]}-${match[3]}` : null
}

function conferenceDateRange(value) {
  const tokens = String(value ?? '').match(/\d{3}\/\d{2}\/\d{2}/gu) ?? []
  const dates = tokens.map(rocDateToIso).filter(Boolean)
  return dates.length ? { start_date: dates[0], end_date: dates.at(-1) } : null
}

function presentationFiles(value) {
  return [...String(value ?? '').matchAll(/fileName\.value\s*=\s*["']([^"']+)["']/giu)]
    .map((match) => match[1].trim())
    .filter(Boolean)
}

function firstHref(value) {
  const match = String(value ?? '').match(/href\s*=\s*["']([^"'#][^"']*)["']/iu)
  return match ? decodeHtml(match[1]).trim() : null
}

export function parseMopsConferenceHtml(html, { market }) {
  if (!['sii', 'otc'].includes(market)) throw new Error(`MOPS market 只能是 sii/otc：${market}`)
  const rows = []
  const rowPattern = /<tr\b[^>]*data-type\s*=\s*["']body["'][^>]*>([\s\S]*?)<\/tr>/giu
  for (const rowMatch of String(html ?? '').matchAll(rowPattern)) {
    const rawRow = rowMatch[1]
    const cells = [...rawRow.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/giu)].map((match) => match[1])
    if (cells.length < 8) continue
    const stockId = cellText(cells[0])
    const name = cellText(cells[1])
    const dateRange = conferenceDateRange(cellText(cells[2]))
    if (!/^\d{4}$/u.test(stockId) || !name || !dateRange) continue
    const payload = {
      market,
      stock_id: stockId,
      name,
      ...dateRange,
      time: cellText(cells[3]) || null,
      location: cellText(cells[4]) || null,
      summary: cellText(cells[5]) || null,
      presentation_files_zh: presentationFiles(cells[6]),
      presentation_files_en: presentationFiles(cells[7]),
      company_ir_url: cells[8] ? firstHref(cells[8]) : null,
    }
    payload.event_id = [
      market,
      stockId,
      payload.start_date,
      sha256Bytes(canonicalJson({
        end_date: payload.end_date,
        time: payload.time,
        summary: payload.summary,
      })).slice(0, 12),
    ].join(':')
    rows.push(payload)
  }
  return rows.sort((a, b) => (
    a.start_date.localeCompare(b.start_date)
    || a.stock_id.localeCompare(b.stock_id)
    || a.event_id.localeCompare(b.event_id)
  ))
}

export function eventIntersects(event, startDate, endDate) {
  return event.start_date <= endDate && event.end_date >= startDate
}

export function parseTrackingUniverse(markdown) {
  const lines = String(markdown ?? '').split(/\r?\n/u)
  let indexes = null
  const stocks = []
  for (const line of lines) {
    if (!/^\s*\|/u.test(line)) continue
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim())
    if (!indexes && cells.includes('代碼') && cells.includes('名稱')) {
      indexes = { code: cells.indexOf('代碼'), name: cells.indexOf('名稱') }
      continue
    }
    if (!indexes) continue
    const stockId = String(cells[indexes.code] ?? '').replaceAll('`', '').trim()
    const name = String(cells[indexes.name] ?? '').replace(/[*_`]/gu, '').trim()
    if (/^\d{4}$/u.test(stockId) && name) stocks.push({ stock_id: stockId, name })
  }
  return [...new Map(stocks.map((stock) => [stock.stock_id, stock])).values()]
}

function compactBoardRow(row) {
  return {
    stock_id: row.security.stock_id,
    name: row.security.name,
    market: row.security.market,
    return_pct: row.measures.published_return_pct,
    turnover_ntd: row.measures.turnover_ntd,
    product_hint: row.memberships?.leader_topic_label ?? null,
    official_industry: row.security?.official_industry_name ?? null,
  }
}

export function rankSectorBoard(board, { limit = 20 } = {}) {
  const rows = (Array.isArray(board?.rows) ? board.rows : [])
    .filter((row) => (
      row?.measures?.eligible === true
      && Number.isFinite(row?.measures?.published_return_pct)
      && /^\d{4}$/u.test(String(row?.security?.stock_id ?? ''))
    ))
    .sort((a, b) => (
      b.measures.published_return_pct - a.measures.published_return_pct
      || String(a.security.stock_id).localeCompare(String(b.security.stock_id))
    ))
  // 小 fixture／極端休市窗也不得讓同一檔同時標成 top 與 bottom。
  const sideLimit = Math.min(limit, Math.floor(rows.length / 2))
  return {
    top: rows.slice(0, sideLimit).map(compactBoardRow),
    bottom: rows.slice(-sideLimit).reverse().map(compactBoardRow),
    eligible_count: rows.length,
  }
}

function addCandidate(map, stock, origin, extra = {}) {
  const stockId = String(stock?.stock_id ?? '')
  if (!/^\d{4}$/u.test(stockId)) return
  const current = map.get(stockId) ?? {
    stock_id: stockId,
    name: stock.name ?? '',
    market: stock.market ?? null,
    origins: [],
    snapshot: {},
  }
  if (!current.name && stock.name) current.name = stock.name
  if (!current.market && stock.market) current.market = stock.market
  if (!current.origins.includes(origin)) current.origins.push(origin)
  current.snapshot = { ...current.snapshot, ...extra }
  map.set(stockId, current)
}

function requireSourceReceipt(receipt, label) {
  if (!receipt || typeof receipt !== 'object') throw new Error(`${label} 缺 source receipt`)
  if (typeof receipt.path !== 'string' || !receipt.path) throw new Error(`${label}.path 缺值`)
  if (!/^[a-f0-9]{64}$/u.test(String(receipt.sha256 ?? ''))) throw new Error(`${label}.sha256 不合法`)
  return receipt
}

function compareIsoInstant(left, right) {
  const a = new Date(left).getTime()
  const b = new Date(right).getTime()
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error(`時間格式不合法：${left} / ${right}`)
  return a - b
}

// preclose 與 late-start 共用同一份候選母體組裝；差別只在 return 快照要標成哪一個窗，
// 不是兩套排名邏輯。改這裡等於同時改兩條 lane，避免只修一邊。
function assembleCandidates({
  sectorBoard,
  conferenceEvents,
  weekStart,
  airDate,
  trackingStocks,
  returnKey,
}) {
  const ranking = rankSectorBoard(sectorBoard)
  const windowEvents = (Array.isArray(conferenceEvents) ? conferenceEvents : [])
    .filter((event) => eventIntersects(event, weekStart, airDate))
  const candidateMap = new Map()
  ranking.top.forEach((stock) => addCandidate(candidateMap, stock, 'top_mover', {
    [returnKey]: stock.return_pct,
  }))
  ranking.bottom.forEach((stock) => addCandidate(candidateMap, stock, 'bottom_mover', {
    [returnKey]: stock.return_pct,
  }))
  windowEvents.forEach((event) => addCandidate(candidateMap, event, 'investor_conference', {
    conference_event_ids: [
      ...new Set([...(candidateMap.get(event.stock_id)?.snapshot?.conference_event_ids ?? []), event.event_id]),
    ],
  }))
  ;(trackingStocks ?? []).forEach((stock) => addCandidate(candidateMap, stock, 'tracking_universe'))
  return {
    ranking,
    windowEvents,
    candidateCount: candidateMap.size,
    candidateUnion: [...candidateMap.values()]
      .map((candidate) => ({ ...candidate, origins: candidate.origins.sort() }))
      .sort((a, b) => a.stock_id.localeCompare(b.stock_id)),
  }
}

export function buildPrecloseIntake({
  episode,
  airDate,
  slotType,
  capturedAt,
  weekStart,
  marketPack,
  marketPackReceipt,
  sectorBoard,
  sectorBoardReceipt,
  conferenceEvents,
  conferenceReceipts,
  trackingStocks,
  trackingReceipt,
  priorContext = [],
}) {
  if (!/^EP\d+$/u.test(episode)) throw new Error(`episode 不合法：${episode}`)
  if (!['wed', 'fri'].includes(slotType)) throw new Error(`slot_type 不合法：${slotType}`)
  dateLabel(airDate)
  dateLabel(weekStart)
  const marketClose = `${airDate}T13:30:00+08:00`
  if (compareIsoInstant(capturedAt, marketClose) >= 0) {
    throw new Error(`preclose captured_at 必須早於 ${marketClose}`)
  }
  if (!Array.isArray(marketPack?.session_dates) || !marketPack.session_dates.length) {
    throw new Error('preclose market pack 缺 completed session')
  }
  if (marketPack.as_of >= airDate) {
    throw new Error(`preclose market_as_of 必須早於 air_date：${marketPack.as_of} / ${airDate}`)
  }
  requireSourceReceipt(marketPackReceipt, 'market_pack')
  requireSourceReceipt(sectorBoardReceipt, 'sector_board')
  requireSourceReceipt(trackingReceipt, 'tracking_universe')
  if (!Array.isArray(conferenceReceipts) || conferenceReceipts.length < 2) {
    throw new Error('MOPS conference receipts 至少要覆蓋 sii/otc')
  }
  conferenceReceipts.forEach((receipt, index) => requireSourceReceipt(receipt, `mops[${index}]`))

  const assembled = assembleCandidates({
    sectorBoard,
    conferenceEvents,
    weekStart,
    airDate,
    trackingStocks,
    returnKey: 'preclose_return_pct',
  })
  const { ranking, windowEvents } = assembled

  const sourceReceipts = [
    { id: 'provisional_market_pack', role: 'market_context', ...marketPackReceipt },
    { id: 'preclose_sector_board', role: 'full_market_candidate_scan', ...sectorBoardReceipt },
    ...conferenceReceipts.map((receipt, index) => ({
      id: `mops_conferences_${index + 1}`,
      role: 'investor_conference_roster_and_decks',
      ...receipt,
    })),
    { id: 'tracking_universe', role: 'standing_watchlist', ...trackingReceipt },
  ]

  return {
    schema_version: 'editorial-intake/preclose-v1',
    episode,
    phase: 'preclose',
    air_date: dateLabel(airDate),
    slot_type: slotType,
    captured_at: capturedAt,
    market_close_deadline: marketClose,
    data_cutoff: {
      market_as_of: dateLabel(marketPack.as_of),
      completed_sessions: marketPack.session_dates.map(dateLabel),
      close_dependent_fields: [
        `${airDate} closing prices`,
        `${airDate} breadth and turnover`,
        `${airDate} institutional flows`,
        'same-day presentation files published after the preclose capture',
      ],
    },
    source_receipts: sourceReceipts,
    prior_context: priorContext,
    market_candidates: ranking,
    investor_conferences: windowEvents,
    tracking_universe: trackingStocks ?? [],
    candidate_union: assembled.candidateUnion,
    coverage: {
      twse_ordinary_count: sectorBoard?.universe?.twse?.scanned_count ?? null,
      tpex_ordinary_count: sectorBoard?.universe?.tpex?.scanned_count ?? null,
      eligible_market_candidates: ranking.eligible_count,
      ranked_top_count: ranking.top.length,
      ranked_bottom_count: ranking.bottom.length,
      investor_conference_count: windowEvents.length,
      tracking_stock_count: (trackingStocks ?? []).length,
      candidate_union_count: assembled.candidateCount,
      // 沒有法說的市場仍然要留下「已查過」證據；coverage 看 receipt，不能把
      // 「查無事件」誤寫成「沒有查」。
      mops_markets: [...new Set((conferenceReceipts ?? []).map((receipt) => receipt.market))].sort(),
    },
  }
}

function keyedEvents(events) {
  return new Map((events ?? []).map((event) => [event.event_id, event]))
}

function deckFingerprint(event) {
  return canonicalJson({
    zh: event.presentation_files_zh ?? [],
    en: event.presentation_files_en ?? [],
  })
}

function rowById(ranking) {
  return new Map([...ranking.top, ...ranking.bottom].map((row) => [row.stock_id, row]))
}

function membershipDelta(beforeRows, afterRows) {
  const before = new Set(beforeRows.map((row) => row.stock_id))
  const after = new Set(afterRows.map((row) => row.stock_id))
  return {
    entered: afterRows.filter((row) => !before.has(row.stock_id)),
    exited: beforeRows.filter((row) => !after.has(row.stock_id)),
  }
}

const POSTCLOSE_RELEVANCE_BASIS = 'preclose_cross_signal_candidates'
const POSTCLOSE_MANUAL_RECHECK_MARKER = 'MOPS_IR_AFTER_SNAPSHOT_MANUAL_RECHECK'

function postcloseConferenceSnapshot({ preclose, precloseReceipt, currentEvents, presentationAdded, builtAt }) {
  const airDate = preclose.air_date.slice(0, 10)
  const relevantStockIds = (preclose.candidate_union ?? [])
    .filter((candidate) => (
      Array.isArray(candidate.origins)
      && candidate.origins.includes('investor_conference')
      && candidate.origins.some((origin) => origin !== 'investor_conference')
    ))
    .map((candidate) => candidate.stock_id)
    .sort()
  const relevant = new Set(relevantStockIds)
  const decksAdded = new Set(presentationAdded.map((item) => item.event_id))
  const snapshotAt = Date.parse(builtAt)
  const pending = []

  for (const event of currentEvents ?? []) {
    if (!relevant.has(event.stock_id) || event.start_date !== airDate) continue
    const timeMatch = String(event.time ?? '').match(/^([01][0-9]|2[0-3]):([0-5][0-9])$/u)
    const scheduledAt = timeMatch ? `${airDate}T${timeMatch[0]}:00+08:00` : null
    let reason = null
    if (scheduledAt !== null && Date.parse(scheduledAt) > snapshotAt) {
      reason = 'scheduled_after_snapshot'
    } else if (scheduledAt === null) {
      reason = 'scheduled_time_unavailable'
    } else if (!decksAdded.has(event.event_id)) {
      reason = 'no_new_presentation_observed_at_snapshot'
    }
    if (reason === null) continue
    pending.push({
      event_id: event.event_id,
      stock_id: event.stock_id,
      name: event.name,
      scheduled_at: scheduledAt,
      status: 'PENDING_AFTER_SNAPSHOT',
      reason,
      checkpoint: 'manual_recheck_after_event',
    })
  }
  pending.sort((a, b) => (
    String(a.scheduled_at).localeCompare(String(b.scheduled_at))
    || a.stock_id.localeCompare(b.stock_id)
    || a.event_id.localeCompare(b.event_id)
  ))

  return {
    mops_ir_as_of: builtAt,
    mainline_relevance: {
      basis: POSTCLOSE_RELEVANCE_BASIS,
      source: { path: precloseReceipt.path, sha256: precloseReceipt.sha256 },
      stock_ids: relevantStockIds,
    },
    pending_after_snapshot: pending,
  }
}

export function buildPostcloseDelta({
  preclose,
  precloseReceipt,
  builtAt,
  currentMarketPack,
  currentMarketPackReceipt,
  currentSectorBoard,
  currentSectorBoardReceipt,
  currentConferenceEvents,
  currentConferenceReceipts,
}) {
  if (preclose?.schema_version !== 'editorial-intake/preclose-v1') {
    throw new Error('postclose delta 需要 preclose-v1')
  }
  for (const [label, receipt] of [
    ['preclose', precloseReceipt],
    ['current_market_pack', currentMarketPackReceipt],
    ['current_sector_board', currentSectorBoardReceipt],
  ]) requireSourceReceipt(receipt, label)
  if (!Array.isArray(currentConferenceReceipts) || currentConferenceReceipts.length < 2) {
    throw new Error('postclose MOPS receipts 至少要覆蓋 sii/otc')
  }
  const airDate = preclose.air_date.slice(0, 10)
  const closure = confirmedDualMarketClosure(airDate)
  const expectedMarketDate = closure?.last_complete_session ?? airDate
  if (currentMarketPack?.as_of !== expectedMarketDate) {
    throw new Error(`postclose market pack as_of 必須是 air_date ${airDate}，收到 ${currentMarketPack?.as_of}`)
  }
  if (closure && preclose.data_cutoff.market_as_of.slice(0, 10) !== expectedMarketDate) {
    throw new Error(`休市日 preclose 市場截點必須是 ${expectedMarketDate}`)
  }

  const beforeRanking = preclose.market_candidates
  const afterRanking = rankSectorBoard(currentSectorBoard)
  const beforeRows = rowById(beforeRanking)
  const afterRows = rowById(afterRanking)
  const changedReturns = []
  for (const stockId of new Set([...beforeRows.keys(), ...afterRows.keys()])) {
    const before = beforeRows.get(stockId)
    const after = afterRows.get(stockId)
    if (!before || !after || before.return_pct === after.return_pct) continue
    changedReturns.push({
      stock_id: stockId,
      name: after.name || before.name,
      before_return_pct: before.return_pct,
      after_return_pct: after.return_pct,
      delta_pp: Math.round((after.return_pct - before.return_pct) * 100) / 100,
    })
  }

  const beforeEvents = keyedEvents(preclose.investor_conferences)
  const afterEvents = keyedEvents(currentConferenceEvents)
  const addedEvents = [...afterEvents.values()].filter((event) => !beforeEvents.has(event.event_id))
  const removedEvents = [...beforeEvents.values()].filter((event) => !afterEvents.has(event.event_id))
  const presentationAdded = []
  for (const [eventId, after] of afterEvents) {
    const before = beforeEvents.get(eventId)
    if (!before || deckFingerprint(before) === deckFingerprint(after)) continue
    const beforeFiles = new Set([
      ...(before.presentation_files_zh ?? []),
      ...(before.presentation_files_en ?? []),
    ])
    const added = [
      ...(after.presentation_files_zh ?? []),
      ...(after.presentation_files_en ?? []),
    ].filter((file) => !beforeFiles.has(file))
    if (added.length) presentationAdded.push({ event_id: eventId, stock_id: after.stock_id, name: after.name, files: added })
  }

  const topDelta = membershipDelta(beforeRanking.top, afterRanking.top)
  const bottomDelta = membershipDelta(beforeRanking.bottom, afterRanking.bottom)
  const beforeSessions = new Set(preclose.data_cutoff.completed_sessions.map((label) => label.slice(0, 10)))
  const newSessions = (currentMarketPack.session_dates ?? []).filter((date) => !beforeSessions.has(date))
  const marketRows = (currentMarketPack.rows ?? [])
    .filter((row) => newSessions.includes(row.date))
    .map((row) => ({
      date: dateLabel(row.date),
      market: row.market,
      index_close: row.index_close,
      index_change_pts: row.index_change_pts,
      turnover_ntd: row.turnover_ntd,
      advancing: row.breadth?.advancing,
      declining: row.breadth?.declining,
      institutional_net_ntd: row.institutional_flows?.three_major_total?.net_ntd ?? null,
    }))

  const requiredRechecks = []
  if (closure) requiredRechecks.push(requiredClosureRecheck(airDate))
  if (topDelta.entered.length || topDelta.exited.length || bottomDelta.entered.length || bottomDelta.exited.length) {
    requiredRechecks.push('強弱榜成員改變：新進／退出個股要重新拆產品、事件與同業，不沿用盤前分類。')
  }
  if (presentationAdded.length || addedEvents.length) {
    requiredRechecks.push('MOPS 有新增事件或簡報：逐份讀新內容，再比較同日其他法說，不以「有新檔」直接等同值得講。')
  }
  if (changedReturns.length) {
    requiredRechecks.push('價格排序有 delta：只更新市場表現，不得用收盤漲跌倒推原先因果。')
  }
  const conferenceSnapshot = postcloseConferenceSnapshot({
    preclose,
    precloseReceipt,
    currentEvents: currentConferenceEvents,
    presentationAdded,
    builtAt,
  })
  requiredRechecks.push(
    `${POSTCLOSE_MANUAL_RECHECK_MARKER}：canonical frozen as-of ${builtAt}；`
    + `pending_after_snapshot=${conferenceSnapshot.pending_after_snapshot.length}；`
    + '15:30 成功後不由 17:30 補寫；as-of 後的 IR 不在 snapshot，episode research 必須人工重驗。',
  )

  return {
    schema_version: 'editorial-intake/postclose-delta-v1',
    episode: preclose.episode,
    phase: 'postclose_delta',
    air_date: preclose.air_date,
    built_at: builtAt,
    preclose: precloseReceipt,
    current_source_receipts: [
      { id: 'current_market_pack', role: 'closing_market_delta', ...currentMarketPackReceipt },
      { id: 'current_sector_board', role: 'closing_candidate_delta', ...currentSectorBoardReceipt },
      ...currentConferenceReceipts.map((receipt, index) => ({
        id: `mops_conferences_${index + 1}`,
        role: 'closing_conference_and_deck_delta',
        ...receipt,
      })),
    ],
    market_delta: {
      before_as_of: preclose.data_cutoff.market_as_of,
      after_as_of: dateLabel(currentMarketPack.as_of),
      new_sessions: newSessions.map(dateLabel),
      rows: marketRows,
    },
    candidate_delta: {
      top_entered: topDelta.entered,
      top_exited: topDelta.exited,
      bottom_entered: bottomDelta.entered,
      bottom_exited: bottomDelta.exited,
      changed_returns: changedReturns.sort((a, b) => Math.abs(b.delta_pp) - Math.abs(a.delta_pp)),
    },
    conference_delta: {
      ...conferenceSnapshot,
      added_events: addedEvents,
      removed_events: removedEvents,
      presentation_added: presentationAdded,
    },
    required_rechecks: requiredRechecks,
  }
}

// ---------------------------------------------------------------------------
// late-start（錯過 13:30 前窗、15:01 後才建立的 frozen-as-of 錄音候選底）
//
// 它不是 preclose 的替代品，也不是假 preclose。preclose 的價值有兩層：
//   1) 候選母體 correctness — late-start 對已凍結 market as-of 仍掃全市、MOPS 與追蹤清單，
//      但明示排除 air-date market session，不宣稱是當日收盤 superset；
//   2) 事前性（thesis 早於收盤）與由此衍生的 preclose→postclose delta — 這層 late-start
//      永久拿不回來，且沒有任何人工複審能補回。
// 所以 late-start 用自己的 schema 誠實記下第 2 層的損失，而不是掛 exception 假裝是 preclose。
// ---------------------------------------------------------------------------

export const LATE_START_SCHEMA = 'editorial-intake/late-start-v2'
export const LATE_START_LOST_CAPABILITY = 'preclose_to_postclose_delta'

// gap label 是封閉字彙：未知 id 一律擋。開放字彙等於讓人自己發明比較好聽的標籤。
export const LATE_START_GAP_LABEL_IDS = Object.freeze([
  'preclose_window_missed',
  'no_preclose_to_postclose_delta',
  'hindsight_contaminated_selection',
  'same_day_deck_timing_unknown',
  'air_date_market_session_intentionally_excluded',
  'layered_institutional_as_of',
])

// 前四個與資料內容無關，永遠成立；第五個只有在 market pack 真的分層 as-of 時才准出現。
export const LATE_START_REQUIRED_GAP_LABEL_IDS = Object.freeze(
  LATE_START_GAP_LABEL_IDS.slice(0, 4),
)

// market pack 的 validation.overall 走白名單：未知狀態 fail closed。
// provisional pack 會寫 overall=FAIL＋errors 非空，兩道都擋得住。
export const LATE_START_ACCEPTED_PACK_VALIDATION = Object.freeze([
  'PENDING_CHECKER',
  'PASS',
  'ADJUDICATED',
])

export function precloseWindowClose(airDate) {
  dateLabel(airDate)
  return `${airDate}T13:30:00+08:00`
}

export function lateStartOpensAt(airDate) {
  dateLabel(airDate)
  return `${airDate}T15:01:00+08:00`
}

function nextIsoDate(iso) {
  dateLabel(iso)
  const date = new Date(`${iso}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

export function lateStartClosesAt(airDate) {
  return `${nextIsoDate(airDate)}T00:00:00+08:00`
}

function mondayOf(iso) {
  dateLabel(iso)
  const date = new Date(`${iso}T00:00:00Z`)
  const offset = (date.getUTCDay() + 6) % 7
  date.setUTCDate(date.getUTCDate() - offset)
  return date.toISOString().slice(0, 10)
}

// late-start 是錄音優先 lane：15:01 不等尚未齊的當日兩市收盤表。
// 只請求本週 air_date 之前的日曆日，collector 仍會自己排除休市日，
// 因此最後一筆是「本週最新已完整交易日」，不是人工猜上一個交易日。
export function lateStartRecordingSessionCandidates(weekStart, airDate) {
  const monday = mondayOf(weekStart)
  if (mondayOf(airDate) !== monday) {
    throw new Error(`late-start week ${weekStart} 與 air_date ${airDate} 不在同一 ISO 週`)
  }
  const dates = []
  let cursor = monday
  while (cursor < airDate) {
    dates.push(cursor)
    cursor = nextIsoDate(cursor)
  }
  if (!dates.length) throw new Error(`late-start 在 ${airDate} 前沒有本週可請求日期`)
  return dates
}

// 兩端都要卡：早於 15:01 = 倒填成假 preclose；跨到隔天 = 那不是本集播出日的 intake。
export function assertLateStartWindow({ airDate, capturedAt }) {
  const opensAt = lateStartOpensAt(airDate)
  const closesAt = lateStartClosesAt(airDate)
  if (compareIsoInstant(capturedAt, opensAt) < 0) {
    throw new Error(`late-start captured_at 必須不早於 ${opensAt}；錄音優先 lane 尚未開啟，也不得倒填成 preclose`)
  }
  if (compareIsoInstant(capturedAt, closesAt) >= 0) {
    throw new Error(`late-start captured_at 必須早於 ${closesAt}；跨日建立的不是 air_date ${airDate} 的 intake`)
  }
  return { opensAt, closesAt }
}

function requireLateStartMarketPack(marketPack, airDate) {
  if (!marketPack || typeof marketPack !== 'object') throw new Error('late-start 缺 market pack')
  const sessions = Array.isArray(marketPack.session_dates) ? marketPack.session_dates : []
  if (!sessions.length) throw new Error('late-start market pack 缺 completed session')
  dateLabel(marketPack.as_of)
  if (marketPack.as_of >= airDate) {
    throw new Error(`late-start frozen market_as_of 必須早於 air_date ${airDate}，收到 ${marketPack.as_of}`)
  }
  if (sessions.at(-1) !== marketPack.as_of) {
    throw new Error(`late-start market pack 最後一個 session 必須等於 market_as_of ${marketPack.as_of}，收到 ${sessions.at(-1)}`)
  }
  const validation = marketPack.validation
  if (!validation || typeof validation !== 'object') {
    throw new Error('late-start market pack 缺 validation')
  }
  if (!LATE_START_ACCEPTED_PACK_VALIDATION.includes(validation.overall)) {
    throw new Error(`late-start 不吃 validation.overall=${String(validation.overall)} 的 market pack；provisional／盤中 pack 不得當 frozen-as-of 錄音候選底`)
  }
  if (!Array.isArray(validation.errors) || validation.errors.length) {
    throw new Error(`late-start market pack validation.errors 必須為空，收到：${JSON.stringify(validation.errors)}`)
  }
  const freshness = marketPack.extensions?.recording_freshness
  if (!freshness || typeof freshness !== 'object') {
    throw new Error('late-start market pack 必須是 --recording pack（缺 extensions.recording_freshness）')
  }
  if (typeof freshness.is_fallback !== 'boolean') {
    throw new Error('late-start market pack recording_freshness.is_fallback 必須是 boolean')
  }
  dateLabel(freshness.price_as_of)
  dateLabel(freshness.institutional_as_of)
  if (freshness.price_as_of !== marketPack.as_of) {
    throw new Error(`late-start price_as_of 必須等於 market_as_of ${marketPack.as_of}，收到 ${freshness.price_as_of}`)
  }
  if (freshness.institutional_as_of > freshness.price_as_of) {
    throw new Error(`late-start institutional_as_of ${freshness.institutional_as_of} 不得晚於 price_as_of ${freshness.price_as_of}`)
  }
  return { sessions, freshness }
}

function lateStartGapLabels({ airDate, freshness }) {
  const labels = [
    {
      id: 'preclose_window_missed',
      statement: `錯過 ${precloseWindowClose(airDate)} 前的候選底建立窗；本集沒有任何盤前候選母體。`,
    },
    {
      id: 'no_preclose_to_postclose_delta',
      statement: '沒有 preclose 基準，因此永遠不會有 preclose→postclose delta；不得產生或引用任何假 delta。',
    },
    {
      id: 'hindsight_contaminated_selection',
      statement: `研究在 ${airDate} 收盤後才開始；即使市場快照凍結在 ${freshness.price_as_of}，選擇時點仍不是盤前，不得宣稱「收盤前就選定」。`,
    },
    {
      id: 'same_day_deck_timing_unknown',
      statement: `無法分辨 ${airDate} 的法說簡報是收盤前或收盤後公告；不得把當日新增簡報講成盤中已知資訊。`,
    },
    {
      id: 'air_date_market_session_intentionally_excluded',
      statement: `為優先完成錄音，市場 pack 明示排除 ${airDate} session；價格與市場結構 as-of 只到 ${freshness.price_as_of}，口播必須同時說出 as-of 與「不含 ${airDate}」。`,
    },
  ]
  if (freshness.is_fallback === true) {
    labels.push({
      id: 'layered_institutional_as_of',
      statement: `價格 as-of 是 ${freshness.price_as_of}，法人 as-of 只到 ${freshness.institutional_as_of}（${freshness.fallback_reason ?? '未載明原因'}）；法人累計只能算到 institutional_as_of。`,
    })
  }
  return labels
}

export function buildLateStartIntake({
  episode,
  airDate,
  slotType,
  capturedAt,
  weekStart,
  marketPack,
  marketPackReceipt,
  sectorBoard,
  sectorBoardReceipt,
  conferenceEvents,
  conferenceReceipts,
  trackingStocks,
  trackingReceipt,
  priorContext = [],
}) {
  if (!/^EP\d+$/u.test(episode)) throw new Error(`episode 不合法：${episode}`)
  if (!['wed', 'fri'].includes(slotType)) throw new Error(`slot_type 不合法：${slotType}`)
  dateLabel(airDate)
  dateLabel(weekStart)
  if (weekStart > airDate) throw new Error(`week_start ${weekStart} 不得晚於 air_date ${airDate}`)
  const { opensAt } = assertLateStartWindow({ airDate, capturedAt })
  const { sessions, freshness } = requireLateStartMarketPack(marketPack, airDate)

  requireSourceReceipt(marketPackReceipt, 'market_pack')
  requireSourceReceipt(sectorBoardReceipt, 'sector_board')
  requireSourceReceipt(trackingReceipt, 'tracking_universe')
  if (!Array.isArray(conferenceReceipts) || conferenceReceipts.length < 2) {
    throw new Error('MOPS conference receipts 至少要覆蓋 sii/otc')
  }
  conferenceReceipts.forEach((receipt, index) => requireSourceReceipt(receipt, `mops[${index}]`))

  const assembled = assembleCandidates({
    sectorBoard,
    conferenceEvents,
    weekStart,
    airDate,
    trackingStocks,
    // 這個報酬只到 frozen price_as_of，名字不得暗示含 air-date 收盤。
    returnKey: 'frozen_as_of_return_pct',
  })
  const { ranking, windowEvents } = assembled

  return {
    schema_version: LATE_START_SCHEMA,
    episode,
    phase: 'late_start',
    air_date: dateLabel(airDate),
    slot_type: slotType,
    captured_at: capturedAt,
    preclose_window_missed: true,
    preclose_window_close: precloseWindowClose(airDate),
    late_start_opens_at: opensAt,
    lost_capability: LATE_START_LOST_CAPABILITY,
    gap_labels: lateStartGapLabels({ airDate, freshness }),
    data_cutoff: {
      market_as_of: dateLabel(marketPack.as_of),
      completed_sessions: sessions.map(dateLabel),
      price_as_of: dateLabel(freshness.price_as_of),
      institutional_as_of: dateLabel(freshness.institutional_as_of),
      // preclose 記「收盤後才會知道的欄位」；late-start 反過來記「有了 preclose 才會有、
      // 這份永遠補不到的欄位」。兩邊都是誠實邊界，方向相反。
      unavailable_preclose_fields: [
        `${airDate} pre-close candidate ranking`,
        `evidence that the editorial thesis predated the ${airDate} close`,
        `preclose-to-postclose movement of the selected candidates on ${airDate}`,
        `publication time of ${airDate} presentation files relative to the close`,
      ],
    },
    source_receipts: [
      { id: 'late_start_market_pack', role: 'market_context', ...marketPackReceipt },
      { id: 'late_start_sector_board', role: 'full_market_candidate_scan', ...sectorBoardReceipt },
      ...conferenceReceipts.map((receipt, index) => ({
        id: `mops_conferences_${index + 1}`,
        role: 'investor_conference_roster_and_decks',
        ...receipt,
      })),
      { id: 'tracking_universe', role: 'standing_watchlist', ...trackingReceipt },
    ],
    prior_context: priorContext,
    market_candidates: ranking,
    investor_conferences: windowEvents,
    tracking_universe: trackingStocks ?? [],
    candidate_union: assembled.candidateUnion,
    coverage: {
      twse_ordinary_count: sectorBoard?.universe?.twse?.scanned_count ?? null,
      tpex_ordinary_count: sectorBoard?.universe?.tpex?.scanned_count ?? null,
      eligible_market_candidates: ranking.eligible_count,
      ranked_top_count: ranking.top.length,
      ranked_bottom_count: ranking.bottom.length,
      investor_conference_count: windowEvents.length,
      tracking_stock_count: (trackingStocks ?? []).length,
      candidate_union_count: assembled.candidateCount,
      mops_markets: [...new Set((conferenceReceipts ?? []).map((receipt) => receipt.market))].sort(),
    },
  }
}
