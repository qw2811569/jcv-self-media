// 週五固定單元正文檢查（錄前 gate 與手寫快速稿共用同一支）。
//
// 為什麼要有：週三的「本週族群榜／每週對帳單」在本人抓過之後有正文檢查
// （wednesday-sector-board.mjs），週五一直沒有對應的檢查。EP60 的稿少了
// 「誰先表態」榜單、上週預告事件的開獎、上週「每週台股大小事」的開獎、下週行事曆，
// 第一段還逐日唸流水帳，checker 全部放行；本人在錄前連罵四次才補齊。
// 這支只驗「該講的有沒有講到」，不驗講得好不好；名字比對用 nameVariants，
// 事件與大小事用 HTML 註解 marker（口播看不到、錄音頁不顯示）。
import fs from 'node:fs'
import path from 'node:path'
import { readCompletePreview } from './biaotai-preview-complete.mjs'

import { publicStyleText } from './public-style-rules.mjs'
import { headingOf, nameVariants, selectSegments } from './wednesday-sector-board.mjs'

export const FRIDAY_FIXED_UNIT_FIRST_EPISODE = 61

const WEEKDAY_LINE = /^(?:[-*]\s*)?(?:週|禮拜|星期)([一二三四五])/u
const CALENDAR_ANCHOR = /\d{1,2}\s*月\s*\d{1,2}\s*日|下週|下禮拜|下個禮拜|(?:週|禮拜|星期)[一二三四五]|沒有|無/u
// 只算「星期幾＋漲跌／買賣超＋數字」；「週四下午兩點半法說」「週一到週四」這類行事曆日期不算報盤。
const WEEKDAY_WITH_MOVE = /(?:週|禮拜|星期)([一二三四五])[^。；\n]{0,8}?(?:漲|跌|反彈|賣超|買超)[^。；\n]{0,6}?\d/gu
const CALENDAR_KINDS = [
  ['法說會', /法說/u],
  ['營收／財報', /營收|財報|EPS|每股賺/u],
  ['除權息', /除權|除息/u],
  ['國際大事', /聯準會|FOMC|美國|CPI|PCE|就業報告|非農|美股|財報季/u],
]

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
}

// 決定「上一個週五」的全部候選列（slot_type=fri、air_date 早於本集），依日期、集號排序。驗收身分要綁整組，
// 不只綁勝出那一列：把勝出集的播出日改到未來，勝出者就換成更早一集（Codex R10 H1）。
export function previousFridayCandidates(registryEpisodes, airDate) {
  return Object.entries(registryEpisodes ?? {})
    .filter(([, entry]) => entry?.slot_type === 'fri' && typeof entry.air_date === 'string' && entry.air_date < airDate)
    .map(([episode, entry]) => [episode, entry.air_date])
    .sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]))
}

// 上一個週五集：registry 裡 slot_type=fri、air_date 早於本集的最後一集。
export function previousFridayEpisode(podcastDir, contract) {
  const registry = readJson(path.join(podcastDir, 'episode-registry.json'))
  const airDate = contract.registry?.air_date
  if (!registry?.episodes || !airDate) return null
  const prior = Object.entries(registry.episodes)
    .filter(([, entry]) => entry?.slot_type === 'fri' && typeof entry.air_date === 'string' && entry.air_date < airDate)
    .sort((a, b) => a[1].air_date.localeCompare(b[1].air_date))
  return prior.at(-1)?.[0] ?? null
}

// 有效榜單：綁本集、選股日是本集錄音日、四格欄位都在；`{}` 或別集的檔不能當榜單存在的證明。
const RANKINGS = ['main_ranking', 'expressed_ranking', 'flow_out_ranking', 'divergence_ranking']
const EMPTY_BOARD = /沒有[^。；;\n]{0,10}(?:入榜|上榜|名單)|(?:入榜|上榜|名單)[^。；;\n]{0,8}(?:沒有|從缺|是空的)|空榜|從缺/u
export function scanBoard(scan, contract) {
  if (scan === null || typeof scan !== 'object' || Array.isArray(scan)) return { error: '不是 JSON object' }
  if (scan.episode_contract?.episode !== contract.episodeArg) return { error: `episode_contract.episode 不是 ${contract.episodeArg}` }
  if (scan.market_calendar?.selection_slot_date !== contract.registry?.air_date) {
    return { error: `market_calendar.selection_slot_date 不是本集錄音日 ${contract.registry?.air_date}` }
  }
  if (!RANKINGS.every((key) => Array.isArray(scan[key]))) return { error: `缺四格榜單欄位（${RANKINGS.join('、')}）` }
  // 非空的榜要逐列有代號與名稱；壞列不能被過濾成「空榜」。
  for (const key of RANKINGS) {
    // 與 scan_biaotai 的普通股契約一致：四碼、首碼非 0（stock_id_pattern ^[1-9][0-9]{3}$）。
    const bad = scan[key].findIndex((row) => typeof row?.stock_id !== 'string' || !/^[1-9][0-9]{3}$/u.test(row.stock_id)
      || typeof row?.name !== 'string' || !row.name.trim())
    if (bad !== -1) return { error: `${key} 第 ${bad + 1} 列缺有效 stock_id／name` }
  }
  const names = [...new Set(RANKINGS.flatMap((key) => scan[key].map((row) => row.name.trim())))]
  return { names }
}

function mentionedNames(text, names) {
  return names.filter((name) => nameVariants(name).some((variant) => text.includes(variant)))
}

// 驗收母體是否可判：前集開獎名單、預告事件、大小事預告、本集誰先表態榜。這些讀不到或壞掉時，
// 重寫稿子不會變好——是輸入問題，不是正文問題（Codex R8 F2）。與正文無關，所以先於 heading 定位執行。
export function fridayInputReadiness({ contract, podcastDir, inputs = null }) {
  const inputIssues = []
  const priorFriday = inputs?.priorFriday ?? previousFridayEpisode(podcastDir, contract)
  // 開獎母體缺檔不能當「沒有要開的獎」：上一個週五的公開主張與預告事件是必備輸入，讀不到就擋。
  const required = (rel, pick) => {
    const doc = priorFriday ? readJson(path.join(podcastDir, priorFriday, rel)) : null
    const value = doc ? pick(doc) : null
    if (!Array.isArray(value)) inputIssues.push(`讀不到上一個週五（${priorFriday ?? '未知'}）的 ${rel}，無法核對開獎`)
    return Array.isArray(value) ? value : []
  }
  const calls = inputs?.calls ?? required('published-calls.json', (doc) => doc.calls)
  const events = inputs?.events ?? required('event-forward-register.json', (doc) => doc.events)
  // 每週台股大小事是 companion 系列，前集沒做就沒有預告可開；有檔才要求 marker。
  // 「沒做」和「做了但檔壞了」要分開：存在卻讀不到 slots 就擋，不能靜默當成沒有。
  let previews = inputs?.previews
  if (!previews) {
    const companion = priorFriday ? path.join(podcastDir, priorFriday, '每週台股大小事', 'editorial.json') : null
    if (companion && fs.existsSync(companion)) {
      const doc = readJson(companion)
      if (!Array.isArray(doc?.slots)) inputIssues.push(`${priorFriday}/每週台股大小事/editorial.json 存在但讀不到 slots，無法核對大小事開獎`)
      previews = Array.isArray(doc?.slots) ? doc.slots : []
    } else previews = []
  }
  // 非空母體裡的壞列不能被濾掉當成「沒有義務」：`[{}]` 跟合法的 `[]` 意思不同（Codex R6 新 F2）。
  const malformed = (rows, label, valid) => rows.forEach((row, i) => {
    if (!valid(row)) inputIssues.push(`${label} 第 ${i + 1} 列缺身分欄位，無法核對開獎`)
  })
  const nonEmptyString = (value) => typeof value === 'string' && value.trim() !== ''
  malformed(calls, `${priorFriday ?? '上一個週五'}/published-calls.json`, (row) => nonEmptyString(row?.name))
  malformed(events, `${priorFriday ?? '上一個週五'}/event-forward-register.json`, (row) => nonEmptyString(row?.event_id))
  malformed(previews, `${priorFriday ?? '上一個週五'}/每週台股大小事 slots`,
    (row) => nonEmptyString(row?.section) && (row.section !== 'preview' || nonEmptyString(row.event_id)))
  const scan = inputs?.biaotai
    ?? readJson(path.join(podcastDir, contract.episodeArg, 'biaotai-scan.json'))
    ?? readCompletePreview(podcastDir, contract.episodeArg)?.scan
  const board = scan ? scanBoard(scan, contract) : null
  if (!scan) inputIssues.push('「誰先表態」沒有可核對的掃描檔（ep<N>/biaotai-scan.json，或帶完成標記的 biaotai-preview/）；先跑 podcast-biaotai-preview')
  else if (board.error) inputIssues.push(`「誰先表態」掃描檔無效：${board.error}`)
  return { priorFriday, calls, events, previews, scan, board, inputIssues }
}

// 回傳 { applicable, issues, inputIssues, details }。inputIssues 也在 issues 裡（舊呼叫端照舊），
// 讓 CLI 能分辨「輸入讀不到」與「正文不合格」。inputs 可注入（測試／手寫稿 CLI）；沒注入就讀正式檔。
export function inspectFridayFixedUnits({ script, contract, podcastDir, inputs = null }) {
  if (contract.slotType !== 'fri' || contract.episode < FRIDAY_FIXED_UNIT_FIRST_EPISODE) {
    return { applicable: false, issues: [], inputIssues: [], details: null }
  }
  const ready = fridayInputReadiness({ contract, podcastDir, inputs })
  const inputIssues = ready.inputIssues
  const publicText = publicStyleText(script)
  if (publicText.malformed) {
    return { applicable: true, issues: ['口播稿有未閉合的 HTML 註解或備查區，無法確認週五固定單元', ...inputIssues], inputIssues, details: null }
  }
  const lines = publicText.text.split(/\r?\n/u)
  const segments = selectSegments(lines, contract.type.segment_roles)
  if (segments.length !== 3) {
    return { applicable: true, issues: ['週五固定單元無法依 canonical 同層級三段 heading（大盤週報／開獎／持倉）定位', ...inputIssues], inputIssues, details: null }
  }
  const [first, second, third] = segments
  const body = (from, to) => lines.slice(from.index + 1, to.index)
    .map((line) => headingOf(line)?.text ?? line)
    .join('\n')
    .normalize('NFKC')
  const firstBody = body(first, second)
  const secondBody = body(second, third)
  const issues = []

  // 1. 第一段禁逐日流水帳：三天以上各自起頭一行＝把每日收盤搬上嘴。
  const weekdayLines = [...new Set(lines.slice(first.index + 1, second.index)
    .map((line) => WEEKDAY_LINE.exec(line.trim())?.[1])
    .filter(Boolean))]
  // 同一段裡「週二跌三百、週三漲兩百、週四…」也是流水帳：三天以上各自接數字或漲跌。
  const inlineDays = [...new Set([...firstBody.matchAll(WEEKDAY_WITH_MOVE)].map((match) => match[1]))]
  const dailyDays = weekdayLines.length >= 3 ? weekdayLines : inlineDays
  if (dailyDays.length >= 3) {
    issues.push(`第一段逐日流水帳（週${dailyDays.join('、週')}各報一次）；改累計口徑，只點一個轉折日`)
  }

  // 2. 第一段下週行事曆：至少兩類，且要講「下週」。
  const kinds = CALENDAR_KINDS.filter(([, pattern]) => pattern.test(firstBody)).map(([label]) => label)
  // 四類都要交代：有事件講事件，沒有就明說沒有（例「除權息下週沒有大型權值股」）；不准為湊數編事件。
  // 逐句判斷：同一句裡要同時有這一類的字，和日期／下週／星期幾，或「沒有」——只把四個詞擠進一句回顧不算。
  // firstBody 已 NFKC 正規化：全形「；！？」會變成半形，兩種都要切。
  const sentences = firstBody.split(/[。；;！!？?\n]/u)
  const anchored = (sentence) => CALENDAR_ANCHOR.test(sentence)
  const missingKinds = CALENDAR_KINDS.filter(([, pattern]) => !sentences.some((sentence) => pattern.test(sentence) && anchored(sentence)))
    .map(([label]) => label)
  if (!/下週|下禮拜|下個禮拜/u.test(firstBody) || missingKinds.length) {
    issues.push(`第一段下週行事曆沒交代：${missingKinds.join('、') || '「下週」'}（四類逐類講，沒有事件就明說沒有）`)
  }

  const { priorFriday, calls, events, previews, board } = ready
  issues.push(...inputIssues)

  // 3. 上週公開主張逐條開獎：每一檔名字都要出現在第二段。
  const callNames = calls.map((call) => call?.name).filter(Boolean)
  const missingCalls = callNames.filter((name) => !mentionedNames(secondBody, [name]).length)
  if (missingCalls.length) issues.push(`第二段漏開獎：${missingCalls.join('、')}（上週每一條 call 都要開，失準更要講）`)

  // 4. 上週預告事件、上週大小事預告：每件要有 marker（含還沒到期的，講「還沒到開獎日」也算）。
  // marker 必須在第二段裡，且後面（連續 marker 共用同一塊）真的有口播，不能只放註解。
  const rawLines = script.split(/\r?\n/u)
  const roleTokens = (n) => contract.type.segment_roles.find((role) => role.n === n).heading_lint_any_of
  const secondStart = rawLines.findIndex((line) => headingOf(line) && roleTokens(2).some((token) => headingOf(line).text.includes(token)))
  const secondLevel = secondStart === -1 ? 0 : headingOf(rawLines[secondStart]).level
  const thirdOffset = secondStart === -1 ? -1 : rawLines.slice(secondStart + 1).findIndex((line) => {
    const heading = headingOf(line)
    return heading && heading.level <= secondLevel && roleTokens(3).some((token) => heading.text.includes(token))
  })
  const secondEnd = thirdOffset === -1 ? rawLines.length : secondStart + 1 + thirdOffset
  const markerSpoken = (marker) => {
    const at = rawLines.findIndex((line) => line.trim() === marker)
    if (at === -1) return 'missing'
    if (secondStart === -1 || at <= secondStart || at >= secondEnd) return 'outside'
    let spoken = ''
    for (const line of rawLines.slice(at + 1)) {
      const trimmed = line.trim()
      if (/^<!--.*-->$/u.test(trimmed)) { if (spoken) break; continue }
      if (headingOf(trimmed)) break
      spoken += trimmed
    }
    return Array.from(spoken.replace(/\s/gu, '')).length >= 20 ? 'ok' : 'empty'
  }
  for (const [kind, rows, key] of [['event-review', events, 'event_id'], ['weekly-preview', previews.filter((slot) => slot?.section === 'preview'), 'event_id']]) {
    for (const row of rows) {
      const id = row?.[key]
      if (typeof id !== 'string') continue
      const marker = `<!-- ${kind}:${id} -->`
      const state = markerSpoken(marker)
      const label = row.headline ?? row.stance?.slice(0, 20) ?? id
      if (state === 'missing') issues.push(`第二段缺上週預告的開獎 marker ${marker}（${label}）`)
      else if (state === 'outside') issues.push(`${marker} 不在第二段（開獎）裡`)
      else if (state === 'empty') issues.push(`${marker} 後面沒有實際口播（至少 20 字講結果或哪天開獎）`)
    }
  }

  // 5. 下週誰先表態：要有單元起點，且至少點到榜上一檔。
  // 掃描檔缺或無效已在輸入問題裡；這裡只看正文。
  if (!secondBody.includes('誰先表態')) {
    issues.push('第二段缺週五固定單元「誰先表態」')
  } else if (board && !board.error) {
    if (!board.names.length) {
      // 空榜的交代要落在「誰先表態」單元裡、而且講的是入榜：第二段別處的「沒有新的交易」不算。
      const unit = secondBody.slice(secondBody.indexOf('誰先表態'), secondBody.indexOf('誰先表態') + 160)
      if (!EMPTY_BOARD.test(unit)) issues.push('「誰先表態」掃描結果是空榜，單元裡要明說這週沒有股票入榜')
    } else if (!mentionedNames(secondBody, board.names).length) {
      issues.push(`「誰先表態」正文沒點到榜上任何一檔（${board.names.slice(0, 6).join('、')}）`)
    }
  }
  return {
    applicable: true,
    issues,
    inputIssues,
    details: { prior_friday: priorFriday, calendar_kinds: kinds, weekday_lines: weekdayLines, calls: callNames.length },
  }
}
