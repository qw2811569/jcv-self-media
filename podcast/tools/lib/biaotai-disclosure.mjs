import fs from 'node:fs'
import path from 'node:path'

const HIT_VERDICTS = new Set(['大中', '中'])
const TIE_VERDICTS = new Set(['平手'])
const MISS_VERDICTS = new Set(['失準'])
const OPENED_VERDICTS = new Set([
  ...HIT_VERDICTS,
  ...TIE_VERDICTS,
  ...MISS_VERDICTS,
])
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const EPISODE_ID = /^EP([1-9]\d*)$/i
const VERDICT_BASES = new Set(['effective', 'baseline'])
const TAIPEI_TIME_ZONE = 'Asia/Taipei'

const episodeNumber = (value) => Number(String(value).match(/\d+/)?.[0] ?? 0)
const episodeSort = (a, b) => episodeNumber(a) - episodeNumber(b) || String(a).localeCompare(String(b))

const strictEpisodeId = (value, field) => {
  const match = String(value ?? '').match(EPISODE_ID)
  if (!match) throw new Error(`${field} 不是 EP<正整數>：${String(value ?? '') || '(空值)'}`)
  return `EP${Number(match[1])}`
}

const dateLabel = (value, field) => {
  const date = String(value ?? '')
  if (!ISO_DATE.test(date)) throw new Error(`${field} 不是 YYYY-MM-DD：${date || '(空值)'}`)
  const instant = new Date(`${date}T12:00:00+08:00`)
  if (Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== date) {
    throw new Error(`${field} 不是有效日期：${date}`)
  }
  const weekday = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: TAIPEI_TIME_ZONE,
  }).format(instant)
  return `${date}(${weekday})`
}

const taipeiToday = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: TAIPEI_TIME_ZONE,
  }).formatToParts(new Date())
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${byType.year}-${byType.month}-${byType.day}`
}

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`無法讀取 JSON ${file}：${error.message}`)
  }
}

const artifactPaths = (podcastDir, basename) => fs.readdirSync(podcastDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && /^ep\d+$/i.test(entry.name))
  .sort((a, b) => episodeSort(a.name, b.name))
  .map((entry) => path.join(podcastDir, entry.name, basename))
  .filter((file) => fs.existsSync(file))

const repoRelative = (podcastDir, file) => path.relative(path.dirname(podcastDir), file).split(path.sep).join('/')

const publishedFilesFromScope = (podcastDir, allPublishedFiles, publishedCallScope) => {
  if (publishedCallScope == null) return null
  if (!Array.isArray(publishedCallScope) || !publishedCallScope.length) {
    throw new Error('publishedCallScope 必須是非空陣列')
  }
  const requested = publishedCallScope.map((file) => String(file ?? '').trim())
  if (requested.some((file) => !file)) throw new Error('publishedCallScope 不可含空路徑')
  if (new Set(requested).size !== requested.length) throw new Error('publishedCallScope 不可含重複路徑')

  const available = allPublishedFiles.map((file) => repoRelative(podcastDir, file))
  const expectedPrefix = available.slice(0, requested.length)
  if (requested.length > available.length || requested.some((file, index) => file !== expectedPrefix[index])) {
    throw new Error(
      'publishedCallScope 必須是 published-calls artifacts 的完整前綴，不能跳檔、重排或引用未知路徑',
    )
  }
  return allPublishedFiles.slice(0, requested.length)
}

const verdictForBasis = (result, verdictBasis, callId, useBaseline) => {
  if (verdictBasis === 'effective' || !useBaseline) return result.verdict
  const hasBaseline = result.baseline_verdict != null
  const hasPostResultRuling = String(result.post_result_ruling ?? '').trim() !== ''
  if (hasBaseline && !OPENED_VERDICTS.has(result.baseline_verdict)) {
    throw new Error(`${callId} baseline_verdict「${result.baseline_verdict}」不在 大中／中／平手／失準`)
  }
  if (hasPostResultRuling && !hasBaseline) {
    throw new Error(`${callId} 有 post_result_ruling 但缺合法 baseline_verdict，拒絕回填 frozen policy`)
  }
  return hasBaseline ? result.baseline_verdict : result.verdict
}

export const q4DisclosureCardCopy = (historical) =>
  `④ 歷史發布 ${historical.published_count} 筆，其中 ${historical.pending_count} 筆尚未開獎；` +
  `已開獎 ${historical.opened_count} 筆為 ${historical.hit_count} 中、` +
  `${historical.tie_count} 平手、${historical.miss_count} 失準。`

/**
 * 從唯一第一手紀錄推導 ④ 對外揭露。
 *
 * F-3：只讀 git 內的 published-calls／verdicts snapshot。官方 T86 會事後修訂；
 * EP40 歷史週重掃 ④ 池會由 38 變 39（華邦電週總量 -3,147 → -19,200 張），
 * 因此歷史週不可用 --refresh 重掃來取代這些 issuance records。
 * F-4：selection_week_end 應由 freeze 顯式寫入；本 gate 不從 issued_at 猜選股週。
 */
export function deriveQ4Disclosure(podcastDir, {
  asOf = null,
  beforeEpisode = null,
  publishedCallScope = null,
  verdictBasis = 'effective',
} = {}) {
  if (!VERDICT_BASES.has(verdictBasis)) {
    throw new Error(`verdictBasis 只接受 effective／baseline：${String(verdictBasis)}`)
  }
  const beforeEpisodeId = beforeEpisode == null
    ? null
    : strictEpisodeId(beforeEpisode, 'beforeEpisode')
  const beforeEpisodeNumber = beforeEpisodeId == null ? null : episodeNumber(beforeEpisodeId)
  const allPublishedFiles = artifactPaths(podcastDir, 'published-calls.json')
  const verdictFiles = artifactPaths(podcastDir, 'verdicts.computed.json')
  if (!allPublishedFiles.length) throw new Error('找不到 ep*/published-calls.json，拒絕產生空揭露')

  const scopedPublishedFiles = publishedFilesFromScope(podcastDir, allPublishedFiles, publishedCallScope)
  const scopeBoundaryFile = scopedPublishedFiles == null
    ? null
    : allPublishedFiles[scopedPublishedFiles.length] ?? null
  const scopeBoundaryNumber = scopeBoundaryFile == null
    ? null
    : episodeNumber(path.basename(path.dirname(scopeBoundaryFile)))

  const publishedPayloadByFile = new Map()
  for (const file of allPublishedFiles) {
    const payload = readJson(file)
    const directoryEpisode = strictEpisodeId(path.basename(path.dirname(file)), `${repoRelative(podcastDir, file)} directory`)
    const payloadEpisode = strictEpisodeId(payload?.episode, `${repoRelative(podcastDir, file)} episode`)
    if (payloadEpisode !== directoryEpisode) {
      throw new Error(`${repoRelative(podcastDir, file)} episode 與目錄不符：${payloadEpisode} != ${directoryEpisode}`)
    }
    const issuedAt = String(payload?.issued_at ?? '')
    dateLabel(issuedAt, `${repoRelative(podcastDir, file)} issued_at`)
    publishedPayloadByFile.set(file, payload)
  }

  const effectiveAsOf = asOf ?? (scopedPublishedFiles == null
    ? taipeiToday()
    : scopedPublishedFiles
      .map((file) => {
        const windowEnd = String(publishedPayloadByFile.get(file)?.window?.end ?? '')
        dateLabel(windowEnd, `${repoRelative(podcastDir, file)} window.end`)
        return windowEnd
      })
      .sort()
      .at(-1))
  const asOfLabel = dateLabel(effectiveAsOf, 'asOf')
  const eligiblePublishedFile = (file) => {
    const payload = publishedPayloadByFile.get(file)
    const directoryEpisode = strictEpisodeId(path.basename(path.dirname(file)), `${repoRelative(podcastDir, file)} directory`)
    return String(payload.issued_at) <= effectiveAsOf &&
      (beforeEpisodeNumber == null || episodeNumber(directoryEpisode) < beforeEpisodeNumber)
  }
  if (scopedPublishedFiles?.some((file) => !eligiblePublishedFile(file))) {
    throw new Error(`publishedCallScope 含 issued_at > ${asOfLabel} 或不在 beforeEpisode 之前的 artifact`)
  }
  const publishedFiles = scopedPublishedFiles ?? allPublishedFiles.filter(eligiblePublishedFile)
  if (!publishedFiles.length) {
    throw new Error(`找不到 issued_at <= ${asOfLabel} 的 ep*/published-calls.json，拒絕產生空揭露`)
  }

  const verdictCutoffNumber = beforeEpisodeNumber ?? scopeBoundaryNumber
  const relevantVerdictFiles = verdictFiles.filter((file) => {
    const directoryEpisode = strictEpisodeId(path.basename(path.dirname(file)), `${repoRelative(podcastDir, file)} directory`)
    return verdictCutoffNumber == null || episodeNumber(directoryEpisode) <= verdictCutoffNumber
  })

  const includedCallIds = new Set()
  for (const file of publishedFiles) {
    const payload = publishedPayloadByFile.get(file)
    if (!Array.isArray(payload.calls)) throw new Error(`${repoRelative(podcastDir, file)} 缺 calls[]`)
    for (const call of payload.calls) {
      const callId = String(call?.call_id ?? '').trim()
      if (!callId) throw new Error(`${repoRelative(podcastDir, file)} 的 published call 缺 call_id`)
      if (includedCallIds.has(callId)) throw new Error(`published call_id 重複：${callId}`)
      includedCallIds.add(callId)
    }
  }

  const verdictByCallId = new Map()
  const exclusionByCallId = new Map()
  for (const file of relevantVerdictFiles) {
    const payload = readJson(file)
    const directoryEpisode = strictEpisodeId(path.basename(path.dirname(file)), `${repoRelative(podcastDir, file)} directory`)
    if (payload?.episode != null) {
      const payloadEpisode = strictEpisodeId(payload.episode, `${repoRelative(podcastDir, file)} episode`)
      if (payloadEpisode !== directoryEpisode) {
        throw new Error(`${repoRelative(podcastDir, file)} episode 與目錄不符：${payloadEpisode} != ${directoryEpisode}`)
      }
    }
    if (!Array.isArray(payload.results)) throw new Error(`${repoRelative(podcastDir, file)} 缺 results[]`)
    for (const result of payload.results) {
      const callId = String(result?.call_id ?? '').trim()
      if (!callId) throw new Error(`${repoRelative(podcastDir, file)} 有 result 缺 call_id`)
      if (!includedCallIds.has(callId)) continue
      if (verdictByCallId.has(callId)) throw new Error(`verdict call_id 重複：${callId}`)
      verdictByCallId.set(callId, {
        ...result,
        _source: repoRelative(podcastDir, file),
        _source_episode: directoryEpisode,
      })
    }
    if (payload.excluded_records != null && !Array.isArray(payload.excluded_records)) {
      throw new Error(`${repoRelative(podcastDir, file)} 的 excluded_records 不是陣列`)
    }
    for (const exclusion of payload.excluded_records ?? []) {
      const callId = String(exclusion?.call_id ?? '').trim()
      if (!callId) throw new Error(`${repoRelative(podcastDir, file)} 有 exclusion 缺 call_id`)
      if (!includedCallIds.has(callId)) continue
      const stockId = String(exclusion?.code ?? '').trim()
      const name = String(exclusion?.name ?? '').trim()
      const reason = String(exclusion?.reason ?? '').trim()
      if (!stockId || !name || !reason) {
        throw new Error(`${repoRelative(podcastDir, file)} 有 exclusion 缺 code／name／reason`)
      }
      if (verdictByCallId.has(callId) || exclusionByCallId.has(callId)) {
        throw new Error(`verdict／exclusion call_id 重複：${callId}`)
      }
      exclusionByCallId.set(callId, { ...exclusion, _source: repoRelative(podcastDir, file) })
    }
  }

  const q4Calls = []
  const seenCallIds = new Set()
  const overdueMissing = []
  const visibleVerdictSources = new Set()
  for (const file of publishedFiles) {
    const payload = publishedPayloadByFile.get(file)
    if (!Array.isArray(payload.calls)) throw new Error(`${repoRelative(podcastDir, file)} 缺 calls[]`)
    const episode = String(payload.episode ?? path.basename(path.dirname(file)).toUpperCase())
    for (const call of payload.calls) {
      const callId = String(call?.call_id ?? '').trim()
      const stockId = String(call?.code ?? '').trim()
      const name = String(call?.name ?? '').trim()
      if (!callId || !stockId || !name) {
        throw new Error(`${repoRelative(podcastDir, file)} 的 published call 缺 call_id／code／name`)
      }
      if (seenCallIds.has(callId)) throw new Error(`published call_id 重複：${callId}`)
      seenCallIds.add(callId)

      const result = verdictByCallId.get(callId)
      const exclusion = exclusionByCallId.get(callId)
      if (result && (String(result.code ?? '') !== stockId || String(result.name ?? '') !== name)) {
        throw new Error(`${callId} 的 verdict code／name 與 published call 不符（${result._source}）`)
      }
      if (exclusion && (String(exclusion.code ?? '') !== stockId || String(exclusion.name ?? '') !== name)) {
        throw new Error(`${callId} 的 exclusion code／name 與 published call 不符（${exclusion._source}）`)
      }

      const scored = call?.scored !== false
      const windowEnd = String(payload?.window?.end ?? '')
      const resultVisibleAsOf = result && windowEnd <= effectiveAsOf
      if (scored && !resultVisibleAsOf && !exclusion) {
        const windowEndLabel = dateLabel(
          windowEnd,
          `${repoRelative(podcastDir, file)} window.end（${callId} 尚未開獎）`,
        )
        if (windowEnd < effectiveAsOf) {
          overdueMissing.push({
            call_id: callId,
            code: stockId,
            name,
            window_end: windowEndLabel,
            source: repoRelative(podcastDir, file),
          })
        }
      }

      if (Number(call?.quadrant) !== 4) continue
      if (exclusion) {
        throw new Error(`${callId} 是 ④ published call，不能用 exclusion 跳過（${exclusion._source}）`)
      }
      if (!resultVisibleAsOf) {
        q4Calls.push({ episode, call_id: callId, stock_id: stockId, name, state: 'pending' })
        continue
      }
      if (Number(result.quadrant) !== 4) {
        throw new Error(`${callId} 的 verdict code／quadrant 與 published call 不符（${result._source}）`)
      }
      // 較早集數的 owner ruling 已經被 selection-time policy 吸收；只有揭曉集
      // （scope 後第一集，或顯式 beforeEpisode）在 frozen check 退回 baseline。
      const baselineBoundaryNumber = scopeBoundaryNumber ?? beforeEpisodeNumber
      const useBaseline = baselineBoundaryNumber == null ||
        episodeNumber(result._source_episode) >= baselineBoundaryNumber
      const verdict = verdictForBasis(result, verdictBasis, callId, useBaseline)
      if (!OPENED_VERDICTS.has(verdict)) {
        throw new Error(`${callId} verdict「${verdict}」不在 大中／中／平手／失準`)
      }
      if (typeof result.excess_pp !== 'number' || !Number.isFinite(result.excess_pp)) {
        throw new Error(`${callId} 已開獎但 excess_pp 不是有限數字`)
      }
      visibleVerdictSources.add(result._source)
      q4Calls.push({
        episode,
        call_id: callId,
        stock_id: stockId,
        name,
        state: 'opened',
        verdict,
        excess_pp: result.excess_pp,
      })
    }
  }
  if (overdueMissing.length) {
    const rows = overdueMissing.map((call) =>
      `${call.call_id} ${call.code} ${call.name}｜window_end=${call.window_end}｜source=${call.source}`,
    )
    throw new Error(
      `OVERDUE_VERDICT_GAP: ${overdueMissing.length} 筆 published call 已過觀察窗仍無 verdict` +
      `（as_of=${asOfLabel}）\n${rows.join('\n')}`,
    )
  }
  q4Calls.sort((a, b) => episodeSort(a.episode, b.episode) || a.call_id.localeCompare(b.call_id))

  const opened = q4Calls.filter((call) => call.state === 'opened')
  const historical = {
    published_count: q4Calls.length,
    opened_count: opened.length,
    pending_count: q4Calls.length - opened.length,
    tie_count: opened.filter((call) => TIE_VERDICTS.has(call.verdict)).length,
    effective_denominator: opened.filter((call) => !TIE_VERDICTS.has(call.verdict)).length,
    hit_count: opened.filter((call) => HIT_VERDICTS.has(call.verdict)).length,
    miss_count: opened.filter((call) => MISS_VERDICTS.has(call.verdict)).length,
  }

  const openedByEpisode = new Map()
  for (const call of opened) {
    if (!openedByEpisode.has(call.episode)) openedByEpisode.set(call.episode, [])
    openedByEpisode.get(call.episode).push({
      call_id: call.call_id,
      stock_id: call.stock_id,
      name: call.name,
      excess_pp: call.excess_pp,
      verdict: call.verdict,
    })
  }
  const openedPairs = [...openedByEpisode]
    .sort(([a], [b]) => episodeSort(a, b))
    .map(([episode, calls]) => ({ episode, calls }))

  // 2360／3653 是有效的回測機制觀察，但兩檔從未在 ④ 發布；對外 payload
  // 只放 publication-grounded facts，避免讀者把 backtest 誤認成發布史。
  return {
    requirement: 'required',
    record_source: {
      quadrant: 4,
      join_key: 'call_id',
      ...(beforeEpisodeId == null ? {} : { as_of: effectiveAsOf, before_episode: beforeEpisodeId }),
      published_calls: publishedFiles.map((file) => repoRelative(podcastDir, file)),
      verdicts: relevantVerdictFiles
        .map((file) => repoRelative(podcastDir, file))
        .filter((file) => visibleVerdictSources.has(file)),
    },
    historical_record: historical,
    opened_pairs: openedPairs,
    card_copy: q4DisclosureCardCopy(historical),
  }
}

export const q4HasPublicSeats = (scan) =>
  Array.isArray(scan?.divergence_ranking) && scan.divergence_ranking.length > 0

const normalizedText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()

export function q4DisclosureCoverageError(scan, cardTexts) {
  if (!q4HasPublicSeats(scan)) return null
  const copy = scan?.q4_disclosure?.card_copy
  if (typeof copy !== 'string' || !copy.trim()) {
    return '④ 有入席，但 scan.q4_disclosure.card_copy 缺失'
  }
  const expected = normalizedText(copy)
  if (!(cardTexts ?? []).some((text) => normalizedText(text).includes(expected))) {
    return `④ 有入席，但卡面缺 disclosure 段：「${copy}」`
  }
  return null
}

export function htmlDisclosureText(html) {
  return normalizedText(String(html)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>'))
}

export function findEpisodeHtmlFiles(epDir) {
  const files = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (entry.name.endsWith('.html')) files.push(file)
    }
  }
  walk(epDir)
  return files.sort()
}
