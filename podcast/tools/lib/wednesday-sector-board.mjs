// 週三固定單元（EP60 起）：驗「當版口播正文」裡真的有一段本週族群榜，不是只有標題有字。
//
// EP59 事故：錄前 gate 用 includes 檢查第一段，而第一段的切片從段落標題行開始，
// 「## 第一段｜大盤週報＋本週族群榜」這個標題本身就讓檢查通過；正文沒有榜也會 PASS。
// 這裡只看段落標題以下的口播正文，並要求：
//   1. 有一個族群榜起點：比段落標題更深的 Markdown 標題，或獨立成行的短句
//      （例如「接著是本週族群榜。」）。錄音頁投影用同一個判準把它變成 Notion heading，
//      所以 gate 通過的稿，錄音頁上一定看得到這一段的分界。
//   2. 起點以下的正文點到當期正式榜（sector-board.json 的 strong／weak 代表）
//      至少一檔強勢、一檔弱勢。
//   3. 正文至少兩個當期數據，或明說這週沒有主軸／證據不足（LOCK：仍保留個股強弱）。
// 週三第二段的「每週對帳單」同樣只認正文，段落標題不算。
// 毫秒級、純文字與已凍結的正式榜；不叫模型、不讀圖卡。敘事好壞與事實細節仍由互審判斷。
import fs from 'node:fs'
import path from 'node:path'
import { publicStyleText } from './public-style-rules.mjs'

export const WEDNESDAY_FIXED_UNIT_FIRST_EPISODE = 60

const SECTOR_BOARD = '本週族群榜'
const SCORECARD = '每週對帳單'

// 錄音頁（notion-recording-delivery）與本 gate 共用：符合的獨立短句在 Notion 會變成 heading_3。
export function isSectorBoardCue(text) {
  return /^.{0,12}本週族群榜[。！!？?]?$/u.test(String(text).trim().replace(/^[-*]\s+/u, ''))
}

const CN_NUMBER = '[零〇一二兩三四五六七八九十百千萬億幾半]'
const DATA_UNIT = '(?:成|趴|%|％|個百分點|百分點|億|萬|千|張|檔|倍|塊|元|名|家)'
const DATA_EXPRESSION = new RegExp(
  `百分之${CN_NUMBER}+|\\d[\\d,]*(?:\\.\\d+)?\\s*${DATA_UNIT}|${CN_NUMBER}+${DATA_UNIT}`,
  'gu',
)
const NO_AXIS = /沒有(?:一個|明確的?|清楚的?|足夠的?)?主軸|沒有(?:足夠|充分)的?(?:證據|數據)|(?:證據|數據)不足|主軸(?:還)?(?:不明|未定|不清楚)/u

export function headingOf(line) {
  const match = /^(#{1,6})\s+(.*\S)\s*$/u.exec(line.trim())
  return match ? { level: match[1].length, text: match[2] } : null
}

// 三段 heading 必須同層級、依序出現；子標題不能結束它自己的母段。
export function selectSegments(lines, segmentRoles) {
  const headings = lines.flatMap((line, index) => {
    const heading = headingOf(line)
    return heading ? [{ ...heading, index }] : []
  })
  const roles = [...segmentRoles].sort((a, b) => a.n - b.n)
  for (const level of [...new Set(headings.map((heading) => heading.level))].sort((a, b) => a - b)) {
    const candidates = headings.filter((heading) => heading.level === level)
    const picked = []
    let cursor = 0
    for (const role of roles) {
      const position = candidates.findIndex((heading, i) => i >= cursor
        && role.heading_lint_any_of.some((token) => heading.text.includes(token)))
      if (position === -1) break
      picked.push(candidates[position])
      cursor = position + 1
    }
    if (picked.length === roles.length) return picked
  }
  return []
}

export function nameVariants(name) {
  const base = String(name ?? '').normalize('NFKC').trim()
  const noStar = base.replace(/[*＊]/gu, '')
  const noKy = noStar.replace(/[-－]?KY$/iu, '')
  return [...new Set([base, noStar, noKy, noStar.replace(/[-－]KY$/iu, 'KY')])].filter((value) => value.length >= 2)
}

// 正式榜只認 post-close 凍結的 canonical sector-board.json 的代表列；缺件或壞檔 fail closed。
export function readFormalBoard(podcastDir, episodeArg) {
  const rel = `${episodeArg}/sector-board.json`
  let board
  try {
    board = JSON.parse(fs.readFileSync(path.join(podcastDir, rel), 'utf8'))
  } catch (error) {
    return { error: `${rel} 無法讀取（${error.code ?? error.message}），不能核對本週族群榜的正式強弱代表` }
  }
  // 合法 JSON 但形狀不對（null、rows 不是陣列、代表 id 指不到列）也是輸入問題，不能讓檢查程式崩潰
  // 被當成檢查器故障而先叫模型（Codex R9 N3）。
  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  if (!isObject(board) || !Array.isArray(board.rows) || !isObject(board.board)
    || !Array.isArray(board.board.strong_row_ids) || !Array.isArray(board.board.weak_row_ids)) {
    return { error: `${rel} 格式無效（需要 rows 陣列與 board.strong_row_ids／weak_row_ids 陣列），不能核對本週族群榜` }
  }
  const rows = new Map(board.rows.filter(isObject).map((row) => [row.security?.stock_id, row]))
  const unresolved = [...board.board.strong_row_ids, ...board.board.weak_row_ids]
    .filter((id) => typeof rows.get(id)?.security?.name !== 'string' || !rows.get(id).security.name)
  if (unresolved.length) {
    return { error: `${rel} 的強弱代表 id 指不到有名稱的列（${unresolved.map(String).join('、')}），不能核對本週族群榜` }
  }
  const strong = board.board.strong_row_ids.map((id) => rows.get(id).security.name)
  const weak = board.board.weak_row_ids.map((id) => rows.get(id).security.name)
  if (!strong.length || !weak.length) {
    return { error: `${rel} 缺正式榜 strong／weak 代表列，不能核對本週族群榜` }
  }
  return { strong, weak, path: rel }
}

function mentioned(text, names) {
  return names.filter((name) => nameVariants(name).some((variant) => text.includes(variant)))
}

// 驗收母體是否可判：本集正式族群榜。讀不到或無效時重寫稿子不會變好，是輸入問題（Codex R8 F2）；
// 與正文無關，所以先於 heading 定位執行。
export function wednesdayInputReadiness({ contract, podcastDir, board = null }) {
  const formal = board ?? readFormalBoard(podcastDir, contract.episodeArg)
  return { formal, inputIssues: formal.error ? [formal.error] : [] }
}

// 回傳 { applicable, issues, inputIssues, section }；inputIssues 也在 issues 裡（舊呼叫端照舊）。
// section 供收據與測試看實際切到哪一段。
export function inspectWednesdayFixedUnits({ script, contract, podcastDir, board = null }) {
  if (contract.slotType !== 'wed' || contract.episode < WEDNESDAY_FIXED_UNIT_FIRST_EPISODE) {
    return { applicable: false, issues: [], inputIssues: [], section: null }
  }
  const { formal, inputIssues } = wednesdayInputReadiness({ contract, podcastDir, board })
  const publicText = publicStyleText(script)
  if (publicText.malformed) {
    return { applicable: true, issues: ['口播稿有未閉合的 HTML 註解或備查區，無法確認週三固定單元', ...inputIssues], inputIssues, section: null }
  }
  const lines = publicText.text.split(/\r?\n/u)
  const segments = selectSegments(lines, contract.type.segment_roles)
  if (segments.length !== 3) {
    return { applicable: true, issues: ['週三固定單元無法依 canonical 同層級三段 heading 定位', ...inputIssues], inputIssues, section: null }
  }
  const issues = [...inputIssues]
  const [first, second, third] = segments

  // 第一段：段落標題以下才算口播正文。
  const firstBody = lines.slice(first.index + 1, second.index)
  const cueOffset = firstBody.findIndex((line) => {
    const heading = headingOf(line)
    return heading ? heading.level >= first.level && heading.text.includes(SECTOR_BOARD) : isSectorBoardCue(line)
  })
  let section = null
  if (cueOffset === -1) {
    issues.push('第一段正文缺「本週族群榜」獨立段落：段落標題不算內容；需一行「接著是本週族群榜。」這類獨立短句或下一層標題，錄音頁才會顯示分界')
  } else {
    const cueLine = firstBody[cueOffset]
    const cueHeading = headingOf(cueLine)
    const rest = firstBody.slice(cueOffset + 1)
    const endOffset = rest.findIndex((line) => {
      const heading = headingOf(line)
      return heading && (!cueHeading || heading.level <= cueHeading.level)
    })
    const bodyLines = (endOffset === -1 ? rest : rest.slice(0, endOffset)).filter((line) => !headingOf(line))
    const body = bodyLines.join('\n').normalize('NFKC')
    const data = [...new Set(body.match(DATA_EXPRESSION) ?? [])]
    const noAxis = NO_AXIS.test(body)
    section = {
      cue: cueLine.trim(),
      spoken_chars: Array.from(body.replace(/\s/gu, '')).length,
      data_expressions: data,
      no_axis_statement: noAxis,
      strong_named: formal.error ? [] : mentioned(body, formal.strong),
      weak_named: formal.error ? [] : mentioned(body, formal.weak),
      formal_board: formal.error ? null : formal.path ?? 'injected',
    }
    if (!section.spoken_chars) issues.push('本週族群榜只有起點沒有口播正文')
    if (!formal.error) {
      if (!section.strong_named.length) {
        issues.push(`本週族群榜正文沒點到正式榜強勢代表（任一：${formal.strong.join('、')}）`)
      }
      if (!section.weak_named.length) {
        issues.push(`本週族群榜正文沒點到正式榜弱勢代表（任一：${formal.weak.join('、')}）`)
      }
    }
    if (data.length < 2 && !noAxis) {
      issues.push(`本週族群榜正文只有 ${data.length} 個當期數據；至少兩個，或明說這週沒有主軸`)
    }
  }

  // 第二段：「每週對帳單」同樣只認正文，段落標題不算。
  const secondBody = lines.slice(second.index + 1, third.index)
    .filter((line) => !headingOf(line) || headingOf(line).level > second.level)
    .map((line) => headingOf(line)?.text ?? line)
    .join('\n')
  if (!secondBody.includes(SCORECARD)) {
    issues.push('第二段正文缺週三固定單元「每週對帳單」；段落標題不算內容')
  }
  return { applicable: true, issues, inputIssues, section }
}
