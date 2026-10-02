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

import { publicStyleText } from './public-style-rules.mjs'
import { headingOf, nameVariants, selectSegments } from './wednesday-sector-board.mjs'

export const FRIDAY_FIXED_UNIT_FIRST_EPISODE = 61

const WEEKDAY_LINE = /^(?:[-*]\s*)?(?:週|禮拜|星期)([一二三四五])/u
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

function mentionedNames(text, names) {
  return names.filter((name) => nameVariants(name).some((variant) => text.includes(variant)))
}

// 回傳 { applicable, issues, details }。inputs 可注入（測試／手寫稿 CLI）；沒注入就讀正式檔。
export function inspectFridayFixedUnits({ script, contract, podcastDir, inputs = null }) {
  if (contract.slotType !== 'fri' || contract.episode < FRIDAY_FIXED_UNIT_FIRST_EPISODE) {
    return { applicable: false, issues: [], details: null }
  }
  const publicText = publicStyleText(script)
  if (publicText.malformed) {
    return { applicable: true, issues: ['口播稿有未閉合的 HTML 註解或備查區，無法確認週五固定單元'], details: null }
  }
  const lines = publicText.text.split(/\r?\n/u)
  const segments = selectSegments(lines, contract.type.segment_roles)
  if (segments.length !== 3) {
    return { applicable: true, issues: ['週五固定單元無法依 canonical 同層級三段 heading（大盤週報／開獎／持倉）定位'], details: null }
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
  const missingKinds = CALENDAR_KINDS.filter(([, pattern]) => !pattern.test(firstBody)).map(([label]) => label)
  if (!/下週|下禮拜|下個禮拜/u.test(firstBody) || missingKinds.length) {
    issues.push(`第一段下週行事曆沒交代：${missingKinds.join('、') || '「下週」'}（四類逐類講，沒有事件就明說沒有）`)
  }

  const priorFriday = inputs?.priorFriday ?? previousFridayEpisode(podcastDir, contract)
  const calls = inputs?.calls
    ?? (priorFriday ? readJson(path.join(podcastDir, priorFriday, 'published-calls.json'))?.calls : null)
    ?? []
  const events = inputs?.events
    ?? (priorFriday ? readJson(path.join(podcastDir, priorFriday, 'event-forward-register.json'))?.events : null)
    ?? []
  const previews = inputs?.previews
    ?? (priorFriday ? readJson(path.join(podcastDir, priorFriday, '每週台股大小事', 'editorial.json'))?.slots : null)
    ?? []
  const scan = inputs?.biaotai ?? readJson(path.join(podcastDir, contract.episodeArg, 'biaotai-scan.json'))

  // 3. 上週公開主張逐條開獎：每一檔名字都要出現在第二段。
  const callNames = calls.map((call) => call?.name).filter(Boolean)
  const missingCalls = callNames.filter((name) => !mentionedNames(secondBody, [name]).length)
  if (missingCalls.length) issues.push(`第二段漏開獎：${missingCalls.join('、')}（上週每一條 call 都要開，失準更要講）`)

  // 4. 上週預告事件、上週大小事預告：每件要有 marker（含還沒到期的，講「還沒到開獎日」也算）。
  // marker 必須在第二段裡，且後面（連續 marker 共用同一塊）真的有口播，不能只放註解。
  const rawLines = script.split(/\r?\n/u)
  const markerSpoken = (marker) => {
    const at = rawLines.findIndex((line) => line.trim() === marker)
    if (at === -1) return 'missing'
    const before = rawLines.slice(0, at).join('\n')
    if (!publicStyleText(before).text.split(/\r?\n/u).some((line) => headingOf(line) && contract.type.segment_roles
      .find((role) => role.n === 2).heading_lint_any_of.some((token) => headingOf(line).text.includes(token)))) return 'outside'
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
  if (!secondBody.includes('誰先表態')) {
    issues.push('第二段缺週五固定單元「誰先表態」')
  } else if (scan) {
    const names = JSON.stringify(scan).match(/"name":\s*"([^"]+)"/gu)?.map((pair) => pair.replace(/^"name":\s*"|"$/gu, '')) ?? []
    const listed = [...new Set(names)]
    if (listed.length && !mentionedNames(secondBody, listed).length) {
      issues.push('「誰先表態」正文沒點到 biaotai-scan.json 榜上任何一檔')
    }
  }
  return {
    applicable: true,
    issues,
    details: { prior_friday: priorFriday, calendar_kinds: kinds, weekday_lines: weekdayLines, calls: callNames.length },
  }
}
