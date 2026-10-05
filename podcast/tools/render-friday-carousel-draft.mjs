#!/usr/bin/env node
// EP60+ 週五「下週族群表態」core4 草稿渲染 CLI（card-format-system §4.1、§4.5）。
//
//   node tools/render-friday-carousel-draft.mjs --episode ep60 [--review-dir <dir>] [--root <podcast dir>]
//
// 只做「已寫好的本集 card-data → 四張 1080 PNG＋HTML＋240 review 縮圖＋render 收據」這一段：
// 不選股、不組 card-data／draft-roster-projection、不寫 frozen／forecast／published canonical，
// 也不升格（升格只由 prepare-friday-release 換根節點 marker）。卡面文字全由
// friday-carousel-presentation 依 card-data 產生；本檔另外只收 render-options.json 的純顯示值。
//
// 寫入邊界：卡資料夾內只寫 episode contract 宣告的 HTML／四張 PNG 與 render-qa.json；縮圖與失敗現場
// 寫到 review dir（預設在 workspace .tmp，不在集資料夾內）。暫存放系統 tmp——check-card-qa 會遞迴掃
// 整個集資料夾的 HTML，暫存若留在卡資料夾，中斷一次就多出一份來路不明的卡面。
// 先渲染、QA、驗 PNG，全數通過才覆寫；任何一步失敗，卡資料夾與 canonical 一個 byte 都不動。
//
// render-qa PASS 只是 draft_visual_qa：證明「這份 card-data 畫得出來、沒溢出／裁字／字型退回，PNG 是
// 對應那張卡的真圖」。卡面數字與日曆是否正確（check-card-qa、prepare-friday-release 重算）、
// 雙方獨立審核、升格、公開發布都不在本檔證明範圍，收據逐項標 NOT_PROVEN。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { chromium } from 'playwright'
import { buildManifest, loadEpisodeContract } from './lib/episode-contract.mjs'
import { GENERIC_QA_FN, evaluateGeneric } from './lib/card-qa-base.mjs'
import { renderFridayCarouselHtml } from './lib/friday-carousel-presentation.mjs'
import { DRAFT_MARKER, FIRST_GENERIC_RELEASE_EPISODE, RELEASE_RECEIPT } from './lib/friday-release-markers.mjs'
import { parseResearchMainlineTradingCalendar, researchMainlineWeekMonday } from './lib/research-mainline-strategy.mjs'
import { DRAFT_PROJECTION_SCHEMA } from './prepare-friday-release.mjs'

export const RENDER_OPTIONS_SCHEMA = 'friday-carousel-render-options-v1'
export const RENDER_RECEIPT_SCHEMA = 'friday-carousel-draft-render-v1'
export const RENDER_RECEIPT = 'render-qa.json'
const TOOL_FILE = fileURLToPath(import.meta.url)
const DEFAULT_ROOT = path.resolve(path.dirname(TOOL_FILE), '..')
// 卡面檔名一律來自 episode contract（與 prepare-friday-release、run-podcast-card-job 同一份），依頁序排。
const CAROUSEL_PAGES = [['cover', 'cover'], ['reveal', 'opening'], ['matrix', 'matrix'], ['ranking', 'quadrants']]
const CANONICAL = ['frozen-calls.json', 'forecast-contracts.json', 'published-calls.json']
const OPTION_KEYS = ['schema_version', 'episode', 'revealWindows', 'closedDayNames', 'revealCorrection']
const REQUIRED_FONTS = ['Noto Serif TC', 'Noto Sans TC', 'Gloock', 'PlexMono', 'PlexMonoB']
const FONT_PROBES = ['900 140px "Noto Serif TC"', '700 43px "Noto Serif TC"', '900 34px "Noto Sans TC"', '500 20px "Noto Sans TC"',
  '48px Gloock', '20px PlexMonoB', '18px PlexMono']
// 真圖的最低門檻：純色／幾乎全空的截圖（卡沒畫出來、截到背景）色數與主色占比都會掉出這個範圍。
const PNG_FLOOR = { 1080: { minColors: 64, maxDominantShare: 0.97 }, 240: { minColors: 32, maxDominantShare: 0.97 } }

class RenderBlocked extends Error {}
const insist = (condition, message) => { if (!condition) throw new RenderBlocked(message) }
const shaBytes = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const jsonBytes = (value) => `${JSON.stringify(value, null, 2)}\n`
function regularFile(file) {
  try { const stat = fs.lstatSync(file); return stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 }
  catch { return false }
}
const exists = (file) => { try { fs.lstatSync(file); return true } catch { return false } }
function readInput(file, label, inputs, root) {
  insist(regularFile(file), `缺 ${label}（${path.relative(root, file)}）；上游沒寫就不渲染，不補預設值`)
  const bytes = fs.readFileSync(file)
  inputs[path.relative(root, file)] = shaBytes(bytes)
  return bytes
}
function readJsonInput(file, label, inputs, root) {
  const bytes = readInput(file, label, inputs, root)
  try { return JSON.parse(bytes.toString('utf8')) }
  catch (error) { throw new RenderBlocked(`${label} 無法解析：${error.message}`) }
}
const plainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
function closedKeys(value, keys, label) {
  insist(plainObject(value), `${label} 必須是物件`)
  const extra = Object.keys(value).filter((key) => !keys.includes(key))
  const missing = keys.filter((key) => !Object.hasOwn(value, key))
  insist(!extra.length, `${label} 有不收的欄位 ${extra.join('、')}；只放純顯示值，名單、價格、預測窗一律讀 card-data`)
  insist(!missing.length, `${label} 缺 ${missing.join('、')}；沒有就明寫（例：revealCorrection: null），不靠預設`)
}
const addDays = (iso, days) => {
  const date = new Date(`${iso}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

// card-data.generated_from 的 key 與 EP58 renderer 相同慣例：ep<N>/ 開頭相對 podcast 根，
// 研究主線 policy 住 data/strategy-evaluation，其餘相對本集資料夾。
function sourceFile(root, epDir, key) {
  insist(typeof key === 'string' && key.length > 0 && !path.isAbsolute(key) && !key.includes('\\')
    && !key.split('/').some((part) => part === '' || part === '.' || part === '..'),
  `card-data.generated_from 路徑不合法：${key}`)
  if (key === 'data/strategy-evaluation/q1-rule-trial-policy-v1.json') return path.join(root, key)
  if (/^ep\d+\//u.test(key)) return path.join(root, key)
  if (/^research-mainline-shadow-policy-v\d+\.json$/u.test(key)) return path.join(root, 'data/strategy-evaluation', key)
  return path.join(epDir, key)
}
// 稽核邊界：只驗 card-data 宣稱的來源 bytes 在渲染前後都沒換版；來源內容對不對是 producer／check-card-qa 的事。
function verifySources(root, epDir, card) {
  const bound = card.generated_from
  insist(plainObject(bound) && Object.keys(bound).length, 'card-data.generated_from 必須列出本集來源與 SHA')
  const verified = {}
  for (const [key, expected] of Object.entries(bound)) {
    insist(!CANONICAL.includes(key), `草稿 card-data.generated_from 不得綁 ${key}（canonical 只在升格後出現）`)
    const file = sourceFile(root, epDir, key)
    insist(regularFile(file), `card-data.generated_from 綁的 ${key} 找不到（${path.relative(root, file)}）`)
    const actual = shaBytes(fs.readFileSync(file))
    insist(actual === expected, `${key} 與 card-data 綁的 SHA 不同；來源在出卡後換版，先重跑上游 card-data 再渲染`)
    verified[key] = actual
  }
  return verified
}

// projection 與 card-data 是同一次出卡的兩份輸出（prepare-friday-release.validateDraftProjection 的身份子集）。
// 這裡只擋「不同版混用」；名單是否等於 hybrid authority、日曆是否正確，由 producer 讀原始來源重算。
function verifyProjection({ root, episodeArg, EP, card, projection }) {
  insist(projection.schema_version === DRAFT_PROJECTION_SCHEMA || projection.schema_version === `${episodeArg}-draft-roster-projection-v1`,
    `draft-roster-projection schema=${projection.schema_version ?? '(none)'}；須為 ${DRAFT_PROJECTION_SCHEMA}`)
  insist(projection.episode === EP, `draft-roster-projection episode=${projection.episode}，不是 ${EP}`)
  const roster = projection.draft_roster
  const contracts = projection.draft_contracts
  insist(plainObject(roster) && plainObject(contracts), 'draft-roster-projection 缺 draft_roster／draft_contracts')
  insist(roster.episode === EP && contracts.episode === EP, 'draft roster／contracts episode 不符')
  insist(roster.canonical_frozen_calls === null, 'draft roster 宣稱已有 canonical frozen calls')
  insist(typeof contracts.note === 'string' && contracts.note.startsWith('DRAFT'), 'draft contracts note 必須以 DRAFT 開頭標明草稿')
  const drafted = card.dates?.drafted_at
  insist(projection.drafted_at === drafted && roster.drafted_at === drafted && contracts.drafted_at === drafted,
    `projection／roster／contracts／card-data 的 drafted_at 不是同一次出卡（card-data=${drafted}、projection=${projection.drafted_at}）`)
  const ranking = Array.isArray(card.ranking) ? card.ranking : []
  const calls = Array.isArray(roster.calls) ? roster.calls : null
  insist(calls && isDeepStrictEqual(calls.map((row) => String(row.code)), ranking.map((row) => String(row.code))),
    'draft roster 名單／順序與 card-data.ranking 不同')
  for (const [index, row] of calls.entries()) {
    insist(row.call_id === `${EP}-${row.code}`, `${row.code} call_id=${row.call_id}，須為 ${EP}-${row.code}`)
    insist(row.quadrant === ranking[index].quadrant, `${row.call_id} quadrant 在 roster／card-data 不同`)
  }
  insist(Array.isArray(contracts.contracts) && isDeepStrictEqual(contracts.contracts.map((row) => row.call_id), calls.map((row) => row.call_id)),
    'draft contracts 與 roster 不是同一母體同一順序')
  const window = { start: card.dates?.prediction_start, end: card.dates?.prediction_end }
  insist(contracts.window?.start === window.start && contracts.window?.end === window.end, 'draft contracts window 與 card-data 預測窗不同')
  for (const row of calls) insist(row.window?.start === window.start && row.window?.end === window.end, `${row.call_id} window 與 card-data 預測窗不同`)
  insist(roster.q1_research_issuance?.state === card.q1_research_issuance?.state, 'Q1 狀態在 projection／card-data 不同')
  insist(isDeepStrictEqual(roster.hybrid_selection_authority, card.hybrid_selection_authority), 'hybrid authority 在 projection／card-data 不同')
  const scanRel = `${episodeArg}/biaotai-scan.json`
  const scanFile = path.join(root, scanRel)
  insist(roster.roster_source?.path === scanRel && regularFile(scanFile) && roster.roster_source?.sha256 === shaBytes(fs.readFileSync(scanFile)),
    `draft roster 綁的 scanner bytes 不是本集當版 ${scanRel}`)
}

// render-options 只收純顯示值，而且每一項都對回已存在的權威檔：開獎窗＝definition-lock，
// 休市名稱＝card-data 綁定的官方 TWSE 日曆原檔。兩處不一致就停，不讓 options 成為第二份真相。
function verifyOptions({ EP, card, options, lock, calendarBytes, calendarRel }) {
  closedKeys(options, OPTION_KEYS, 'render-options.json')
  insist(options.schema_version === RENDER_OPTIONS_SCHEMA, `render-options schema_version 須為 ${RENDER_OPTIONS_SCHEMA}`)
  insist(options.episode === EP, `render-options episode=${options.episode}，不是 ${EP}`)
  closedKeys(options.revealWindows, ['evaluation', 'price'], 'render-options.revealWindows')
  closedKeys(options.revealWindows.evaluation, ['start', 'end'], 'render-options.revealWindows.evaluation')
  closedKeys(options.revealWindows.price, ['start', 'end'], 'render-options.revealWindows.price')
  insist(options.revealCorrection === null || typeof options.revealCorrection === 'string', 'render-options.revealCorrection 必須是字串或 null')
  insist(plainObject(options.closedDayNames), 'render-options.closedDayNames 必須是物件（沒有休市就寫 {}）')

  insist(lock.episode === EP, `definition-lock episode=${lock.episode}，不是 ${EP}`)
  insist(lock.scoring_population?.source_episode === card.score?.source_episode,
    `卡② 開獎集 ${card.score?.source_episode} 與 definition-lock.scoring_population.source_episode=${lock.scoring_population?.source_episode} 不同`)
  const expected = { evaluation: { start: lock.evaluation_window?.start, end: lock.evaluation_window?.end },
    price: { start: lock.price_window?.start_expected, end: lock.price_window?.end } }
  insist(isDeepStrictEqual(options.revealWindows, expected),
    `render-options.revealWindows ${JSON.stringify(options.revealWindows)} 與 definition-lock 的觀察窗／計價窗 ${JSON.stringify(expected)} 不同`)

  // 名稱查表，不重算預測窗：週內哪幾天不在 sessions 由 card-data 決定，這裡只問官方原檔「那天休市嗎、叫什麼」。
  const calendar = parseResearchMainlineTradingCalendar(calendarBytes)
  const rows = JSON.parse(calendarBytes.toString('utf8'))
  const namesOn = (iso) => rows.filter((row) => `${Number(String(row.Date).slice(0, 3)) + 1911}-${String(row.Date).slice(3, 5)}-${String(row.Date).slice(5, 7)}` === iso)
    .flatMap((row) => [String(row.Name).trim(), ...String(row.Name).split('/').map((part) => part.trim())]).filter(Boolean)
  const sessions = card.dates?.prediction_sessions
  insist(Array.isArray(sessions) && sessions.length && typeof card.dates?.prediction_start === 'string', 'card-data 缺 prediction_sessions／prediction_start')
  const monday = researchMainlineWeekMonday(card.dates.prediction_start)
  const week = [0, 1, 2, 3, 4].map((offset) => addDays(monday, offset))
  for (const day of week) insist(Number(day.slice(0, 4)) === calendar.year, `預測週 ${day} 超出官方日曆 ${calendarRel} 的年度 ${calendar.year}`)
  for (const day of sessions) insist(!calendar.closed_dates.includes(day), `${day} 在 prediction_sessions，但官方日曆 ${calendarRel} 標為休市`)
  const skipped = week.filter((day) => !sessions.includes(day))
  const named = Object.keys(options.closedDayNames).sort()
  insist(isDeepStrictEqual(named, skipped), `closedDayNames 的日期 ${named.join('、') || '(無)'} 必須恰好是預測週不開市的 ${skipped.join('、') || '(無)'}`)
  for (const day of skipped) {
    insist(calendar.closed_dates.includes(day), `${day} 不在 prediction_sessions，但官方日曆 ${calendarRel} 沒有標休市`)
    const name = options.closedDayNames[day]
    insist(typeof name === 'string' && namesOn(day).includes(name.trim()),
      `closedDayNames[${day}]「${name}」不是官方日曆的名稱（${[...new Set(namesOn(day))].join('／')}）`)
  }
  return { revealWindows: options.revealWindows, closedDayNames: options.closedDayNames, revealCorrection: options.revealCorrection }
}

function resolveTargets({ root, episodeArg }) {
  const contract = loadEpisodeContract({ podcastDir: root, episodeArg })
  insist(contract.slotType === 'fri', `${episodeArg} 不是週五集（slot_type=${contract.slotType}）`)
  insist(contract.episode >= FIRST_GENERIC_RELEASE_EPISODE,
    `${episodeArg} 早於 EP${FIRST_GENERIC_RELEASE_EPISODE}；舊集用各自已發行的 renderer，不回頭重畫`)
  const carousel = buildManifest(contract).artifacts.friday_carousel
  insist(plainObject(carousel) && typeof carousel.source_html === 'string', 'episode contract 缺 friday_carousel')
  const epDir = path.join(root, episodeArg)
  const cardDir = path.dirname(path.join(epDir, carousel.source_html))
  const pages = CAROUSEL_PAGES.map(([key, role]) => {
    insist(typeof carousel[key] === 'string' && carousel[key].endsWith('.png'), `episode contract friday_carousel.${key} 不是 PNG 路徑`)
    return { key, role, rel: carousel[key], file: path.join(epDir, carousel[key]) }
  })
  for (const file of [carousel.source_html, ...pages.map((page) => page.rel)]) {
    insist(path.dirname(path.join(epDir, file)) === cardDir, `${file} 不在卡資料夾 ${path.relative(root, cardDir)}；本 CLI 只寫單一卡資料夾`)
  }
  return { contract, epDir, cardDir, htmlRel: carousel.source_html, html: path.join(epDir, carousel.source_html), pages }
}

function releaseState({ root, episodeArg, epDir, html }) {
  const present = CANONICAL.filter((name) => exists(path.join(epDir, name))).map((name) => `${episodeArg}/${name}`)
  const receipt = path.join(root, 'data/card-jobs', episodeArg, RELEASE_RECEIPT)
  if (exists(receipt)) present.push(path.relative(root, receipt))
  insist(!present.length, `${present.join('、')} 已存在；本集已進入升格／凍結，草稿 CLI 不重畫`)
  if (exists(html)) {
    insist(regularFile(html), `${path.relative(root, html)} 不是一般檔案（symlink 或空檔）；不覆寫`)
    insist(fs.readFileSync(html, 'utf8').split(DRAFT_MARKER).length === 2,
      `${path.relative(root, html)} 沒有恰好一個草稿 marker（已升格或來路不明）；不覆寫`)
  }
}

// 在頁面內解 PNG：寬高、色數、主色占比。縮圖由同一張 1080 PNG 以高品質縮放產生，看到的就是發出去的那張圖。
const PNG_PROBE_FN = async ({ base64, thumbnail }) => {
  const image = new Image()
  image.src = `data:image/png;base64,${base64}`
  await image.decode()
  const stats = (canvas) => {
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    const counts = new Map()
    for (let i = 0; i < data.length; i += 4) {
      const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return { width: canvas.width, height: canvas.height, colors: counts.size, dominantShare: Math.max(...counts.values()) / (data.length / 4) }
  }
  const full = document.createElement('canvas')
  full.width = image.naturalWidth
  full.height = image.naturalHeight
  full.getContext('2d').drawImage(image, 0, 0)
  const result = { full: stats(full) }
  if (thumbnail) {
    const small = document.createElement('canvas')
    small.width = thumbnail
    small.height = thumbnail
    const context = small.getContext('2d')
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, thumbnail, thumbnail)
    result.thumbnail = { ...stats(small), base64: small.toDataURL('image/png').split(',')[1] }
  }
  return result
}
function pngIssues(label, stat, size) {
  const floor = PNG_FLOOR[size]
  const issues = []
  if (stat.width !== size || stat.height !== size) issues.push(`${label} 尺寸 ${stat.width}x${stat.height} ≠ ${size}x${size}`)
  if (stat.colors < floor.minColors) issues.push(`${label} 只有 ${stat.colors} 色（下限 ${floor.minColors}），像是空白或單色截圖`)
  if (stat.dominantShare > floor.maxDominantShare) issues.push(`${label} 主色占 ${(stat.dominantShare * 100).toFixed(1)}%（上限 ${floor.maxDominantShare * 100}%），卡面近乎空白`)
  return issues
}

async function defaultLaunch() {
  const errors = []
  // 與 check-card-qa 相同的退路順序：playwright 內建 binary 可能與模組版本脫鉤，系統 Chrome 是最後退路。
  for (const option of [{}, { channel: 'chromium' }, { channel: 'chrome' }]) {
    try { return await chromium.launch(option) } catch (error) { errors.push(`${JSON.stringify(option)}: ${String(error.message).split('\n')[0]}`) }
  }
  throw new Error(`找不到可用的瀏覽器（${errors.join('；')}）；npx playwright install chromium`)
}

// 渲染＋QA 全在 stage 內完成；回傳 stage 內檔案與 QA 紀錄，不碰卡資料夾。
async function renderInStage({ stage, targets, card, html, launch }) {
  const htmlStage = path.join(stage, path.basename(targets.html))
  fs.writeFileSync(htmlStage, html)
  const browser = await launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1400 }, deviceScaleFactor: 1 })
    await page.goto(`file://${htmlStage}`, { waitUntil: 'networkidle' })
    const fonts = await page.evaluate(async ({ probes, families }) => {
      const text = document.body.innerText
      for (const font of probes) await document.fonts.load(font, text)
      await document.fonts.ready
      const faces = [...document.fonts].map((face) => ({ family: face.family.replace(/["']/g, ''), status: face.status }))
      return Object.fromEntries(families.map((family) => [family, faces.some((face) => face.family === family && face.status === 'loaded')]))
    }, { probes: FONT_PROBES, families: REQUIRED_FONTS })
    const generic = await page.evaluate(GENERIC_QA_FN)
    const errors = evaluateGeneric(generic, { expectSize: 1080, checkBalance: false, checkColorRhythm: true })
    // 字型要「宣告了而且真的載入」：CSS 沒抓到時 document.fonts 裡根本沒有那個 family，通用 QA 看不出來。
    for (const [family, loaded] of Object.entries(fonts)) if (!loaded) errors.push(`字型未載入：${family}（會退回系統字）`)
    const dom = await page.evaluate(() => ({
      roles: [...document.querySelectorAll('.card')].map((card) => card.dataset.role),
      draft: document.documentElement.dataset.draft, releaseReady: document.documentElement.dataset.releaseReady,
      opening: [...document.querySelectorAll('[data-role="opening"] tr[data-stock-code]')].map((row) => row.dataset.stockCode),
      matrix: [...document.querySelectorAll('[data-role="matrix"] tr[data-stock-code]')].map((row) => row.dataset.stockCode),
      quadrants: [...document.querySelectorAll('[data-role="quadrants"] .q-stock')].map((row) => row.dataset.stockCode),
    }))
    const roster = card.ranking.map((row) => String(row.code))
    const revealCodes = card.score.items.map((item) => String(item.stock).split(/\s+/u)[0])
    if (!isDeepStrictEqual(dom.roles, targets.pages.map((page) => page.role))) errors.push(`頁序 ${dom.roles.join('→')} 不是 core4`)
    if (dom.draft !== 'true' || dom.releaseReady !== 'false') errors.push('根節點不是草稿 marker')
    if (!isDeepStrictEqual(dom.opening, revealCodes)) errors.push(`卡② 畫出 ${dom.opening.join('、')}，card-data 開獎 ${revealCodes.join('、')}`)
    if (!isDeepStrictEqual(dom.matrix, roster)) errors.push(`卡③ 畫出 ${dom.matrix.join('、')}，card-data 名單 ${roster.join('、')}`)
    if (!isDeepStrictEqual(dom.quadrants, roster)) errors.push(`卡④ 畫出 ${dom.quadrants.join('、')}，card-data 名單 ${roster.join('、')}`)
    const qa = { generic_errors: errors, fonts, dom, cards: generic.cardCount }
    if (errors.length) return { ok: false, qa }

    const shots = []
    for (const [index, target] of targets.pages.entries()) {
      const box = await page.evaluate((active) => {
        document.body.style.padding = '0'
        document.body.style.display = 'block'
        const cards = [...document.querySelectorAll('.card')]
        cards.forEach((card, i) => { card.style.display = i === active ? 'block' : 'none' })
        window.scrollTo(0, 0)
        const rect = cards[active].getBoundingClientRect()
        return { role: cards[active].dataset.role, x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      }, index)
      // 截的一定是該頁那張卡、剛好貼齊 (0,0) 1080×1080；否則檔名與內容會對錯頁。
      if (box.role !== target.role || box.x !== 0 || box.y !== 0 || box.width !== 1080 || box.height !== 1080) {
        errors.push(`${path.basename(target.rel)} 截圖框 ${JSON.stringify(box)} 不是 ${target.role} 的 (0,0) 1080×1080`)
        continue
      }
      const file = path.join(stage, path.basename(target.rel))
      await page.screenshot({ path: file, clip: { x: 0, y: 0, width: 1080, height: 1080 } })
      shots.push({ target, file })
    }
    const probe = await browser.newPage()
    await probe.goto('about:blank')
    const pngs = []
    for (const { target, file } of shots) {
      const measured = await probe.evaluate(PNG_PROBE_FN, { base64: fs.readFileSync(file).toString('base64'), thumbnail: 240 })
      const thumbFile = path.join(stage, path.basename(target.rel).replace(/\.png$/u, '-240.png'))
      fs.writeFileSync(thumbFile, Buffer.from(measured.thumbnail.base64, 'base64'))
      const reread = await probe.evaluate(PNG_PROBE_FN, { base64: fs.readFileSync(thumbFile).toString('base64'), thumbnail: 0 })
      errors.push(...pngIssues(path.basename(target.rel), measured.full, 1080), ...pngIssues(path.basename(thumbFile), reread.full, 240))
      pngs.push({ file: path.basename(target.rel), role: target.role, sha256: shaBytes(fs.readFileSync(file)), ...measured.full,
        thumbnail: { file: path.basename(thumbFile), sha256: shaBytes(fs.readFileSync(thumbFile)), ...reread.full } })
    }
    if (new Set(pngs.map((png) => png.sha256)).size !== pngs.length) errors.push('四張 PNG 有重複 bytes（截到同一張卡）')
    return { ok: errors.length === 0, qa: { ...qa, generic_errors: errors, pngs, browser: browser.version() } }
  } finally {
    await browser.close()
  }
}

// 先備份舊成品並寫好所有暫存檔；rename 中途失敗時還原已換的檔案。
// 這不是跨多檔的真正原子交易；程序被強制終止時以收據為完成標記，下輪重跑即可修復草稿。
export function promoteDraftFiles(files, { rename = fs.renameSync } = {}) {
  const staged = []
  try {
    for (const { target, bytes } of files) {
      insist(!exists(target) || regularFile(target), `${target} 不是一般檔案（symlink 或空檔）；不覆寫`)
      const temporary = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
      fs.writeFileSync(temporary, bytes, { flag: 'wx' })
      const backup = exists(target) ? `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.bak` : null
      staged.push({ temporary, target, backup })
      if (backup) fs.copyFileSync(target, backup, fs.constants.COPYFILE_EXCL)
    }
  } catch (error) {
    for (const { temporary, backup } of staged) {
      fs.rmSync(temporary, { force: true })
      if (backup) fs.rmSync(backup, { force: true })
    }
    throw error
  }
  const committed = []
  let preserveBackups = false
  const receipt = staged.find(({ target }) => path.basename(target) === RENDER_RECEIPT)
  let receiptInvalidated = false
  try {
    // 重跑先撤下舊 PASS；若程序在多檔 rename 途中被強制終止，不能留下指向混版圖檔的舊收據。
    if (receipt?.backup) {
      fs.rmSync(receipt.target)
      receiptInvalidated = true
    }
    for (const entry of staged) {
      rename(entry.temporary, entry.target)
      committed.push(entry)
    }
  } catch (error) {
    const restoreErrors = []
    for (const { target, backup } of committed.reverse()) {
      try {
        if (backup) rename(backup, target)
        else fs.rmSync(target, { force: true })
      } catch (restoreError) { restoreErrors.push(`${target}: ${restoreError.message}`) }
    }
    // 任一卡面還原失敗就不能恢復舊 PASS：舊收據只驗舊整組 bytes。
    if (receiptInvalidated && !committed.includes(receipt) && restoreErrors.length === 0) {
      try { rename(receipt.backup, receipt.target) }
      catch (restoreError) { restoreErrors.push(`${receipt.target}: ${restoreError.message}`) }
    }
    if (restoreErrors.length) {
      preserveBackups = true
      throw new Error(`草稿寫入失敗且還原不完整：${restoreErrors.join(' | ')}；備份保留於同資料夾；原錯誤：${error.message}`)
    }
    throw error
  } finally {
    for (const { temporary, backup } of staged) {
      fs.rmSync(temporary, { force: true })
      if (backup && !preserveBackups) fs.rmSync(backup, { force: true })
    }
  }
}

export async function renderFridayCarouselDraft({ root = DEFAULT_ROOT, episodeArg, reviewDir = null, launch = defaultLaunch, clock = () => new Date() } = {}) {
  insist(/^ep\d+$/u.test(episodeArg ?? ''), `集號要寫成 ep<N>，收到「${episodeArg ?? ''}」`)
  const EP = episodeArg.toUpperCase()
  root = path.resolve(root)
  const review = path.resolve(reviewDir ?? path.join(root, '../../../.tmp/friday-carousel-review', episodeArg))
  let targets
  try { targets = resolveTargets({ root, episodeArg }) }
  catch (error) { if (error instanceof RenderBlocked) throw error; throw new RenderBlocked(error.message) }
  const { epDir, cardDir } = targets
  const reviewInEpisode = path.relative(epDir, review)
  insist(reviewInEpisode.startsWith('..') || path.isAbsolute(reviewInEpisode),
    `review dir 不可放在集資料夾內（${path.relative(root, review)}）；縮圖不是交付物`)
  releaseState({ root, episodeArg, epDir, html: targets.html })

  const inputs = {}
  const card = readJsonInput(path.join(cardDir, 'card-data.json'), 'card-data.json', inputs, root)
  const projection = readJsonInput(path.join(cardDir, 'draft-roster-projection.json'), 'draft-roster-projection.json', inputs, root)
  const options = readJsonInput(path.join(cardDir, 'render-options.json'), 'render-options.json', inputs, root)
  const lock = readJsonInput(path.join(epDir, 'definition-lock.json'), 'definition-lock.json', inputs, root)
  insist(card.episode === EP, `card-data episode=${card.episode}，不是 ${EP}`)
  insist(card.draft === true && card.canonical_frozen_calls_sha256 === null, 'card-data 不是未升格草稿（draft=true、canonical_frozen_calls_sha256=null）')
  insist(card.friday_carousel_variant === 'core4', `card-data friday_carousel_variant=${card.friday_carousel_variant}，本 CLI 只畫 core4`)
  const calendarKey = `research-mainline-trading-calendar-${targets.contract.registry.air_date}.json`
  insist(typeof card.generated_from?.[calendarKey] === 'string', `card-data.generated_from 缺當集官方日曆 ${calendarKey}`)
  const calendarBytes = readInput(sourceFile(root, epDir, calendarKey), calendarKey, inputs, root)
  verifyProjection({ root, episodeArg, EP, card, projection })
  const renderOptions = verifyOptions({ EP, card, options, lock, calendarBytes, calendarRel: `${episodeArg}/${calendarKey}` })
  const sources = verifySources(root, epDir, card)

  let html
  try { html = renderFridayCarouselHtml(card, renderOptions) }
  catch (error) { throw new RenderBlocked(error.message) }

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), `friday-carousel-${episodeArg}-`))
  try {
    const rendered = await renderInStage({ stage, targets, card, html, launch })
    // 渲染期間輸入或來源若被改寫，這批圖不代表任何一版資料。
    const after = {}
    for (const rel of Object.keys(inputs)) after[rel] = regularFile(path.join(root, rel)) ? shaBytes(fs.readFileSync(path.join(root, rel))) : null
    if (!isDeepStrictEqual(after, inputs)) rendered.qa.generic_errors.push(`渲染期間輸入換版：${Object.keys(inputs).filter((rel) => after[rel] !== inputs[rel]).join('、')}`)
    try { verifySources(root, epDir, card) } catch (error) { rendered.qa.generic_errors.push(`渲染期間來源換版：${error.message}`) }
    try { releaseState({ root, episodeArg, epDir, html: targets.html }) } catch (error) { rendered.qa.generic_errors.push(error.message) }
    if (rendered.qa.generic_errors.length) {
      const kept = path.join(review, `failed-attempt-${clock().toISOString().replace(/[^0-9A-Za-z]/gu, '')}-${crypto.randomBytes(4).toString('hex')}`)
      fs.mkdirSync(review, { recursive: true })
      fs.cpSync(stage, kept, { recursive: true })
      fs.writeFileSync(path.join(kept, 'failure.json'), jsonBytes({ episode: EP, at: clock().toISOString(), inputs, qa: rendered.qa }))
      throw new RenderBlocked(`草稿視覺 QA 未過，既有卡面未動；現場留在 ${kept}：${rendered.qa.generic_errors.join(' | ')}`)
    }

    const rel = (file) => path.relative(root, file)
    const outputs = { [rel(targets.html)]: shaBytes(html) }
    for (const png of rendered.qa.pngs) outputs[rel(path.join(cardDir, png.file))] = png.sha256
    const toolSha = (file) => ({ path: rel(file), sha256: shaBytes(fs.readFileSync(file)) })
    // 每輪用獨立縮圖目錄；先寫入且驗 hash，最後才把 PASS 收據升格。
    // 舊收據仍指向舊目錄，重跑失敗也不會被新縮圖覆蓋。
    const reviewedAt = clock().toISOString()
    const reviewRunDir = path.join(review, `rendered-${reviewedAt.replace(/[^0-9A-Za-z]/gu, '')}-${crypto.randomBytes(4).toString('hex')}`)
    fs.mkdirSync(reviewRunDir, { recursive: true })
    for (const png of rendered.qa.pngs) {
      const thumbnail = path.join(reviewRunDir, png.thumbnail.file)
      fs.copyFileSync(path.join(stage, png.thumbnail.file), thumbnail)
      insist(shaBytes(fs.readFileSync(thumbnail)) === png.thumbnail.sha256, `${png.thumbnail.file} 縮圖複製後 hash 不符`)
    }
    const receipt = {
      schema_version: RENDER_RECEIPT_SCHEMA, episode: EP, status: 'DRAFT_VISUAL_QA_PASS', rendered_at: reviewedAt,
      drafted_at: card.dates.drafted_at,
      renderer: { cli: toolSha(TOOL_FILE), presentation: toolSha(path.join(path.dirname(TOOL_FILE), 'lib/friday-carousel-presentation.mjs')),
        qa_base: toolSha(path.join(path.dirname(TOOL_FILE), 'lib/card-qa-base.mjs')), browser: rendered.qa.browser },
      inputs, generated_from_verified: sources, outputs,
      review_thumbnails_240: { dir: rel(reviewRunDir), files: Object.fromEntries(rendered.qa.pngs.map((png) => [png.thumbnail.file, png.thumbnail.sha256])) },
      canonical_absent: [...CANONICAL.map((name) => `${episodeArg}/${name}`), `data/card-jobs/${episodeArg}/${RELEASE_RECEIPT}`],
      draft_visual_qa: {
        status: 'PASS',
        proves: '這份 card-data 經共用 presentation 畫成 core4：通用 1080 QA（溢出／裁字／安全區／星期／破折號／底色節奏）零錯、五個字型實際載入、'
          + '卡②③④列出的代號與 card-data 同序、四張 PNG 是對應頁的真圖且各不相同、240 縮圖由同一張 PNG 縮放。',
        fonts: rendered.qa.fonts, dom: rendered.qa.dom, pngs: rendered.qa.pngs,
      },
      unproven: {
        card_facts: { status: 'NOT_PROVEN', by: 'check-card-qa（卡②③逐列對 verdicts／scan）與 prepare-friday-release（官方日曆重算預測窗、hybrid authority exact 名單）' },
        independent_review: { status: 'NOT_PROVEN', by: 'run-podcast-card-job：Codex 與 Claude 各自實看 1080／240 後對同一 subject 簽 ACCEPT' },
        release: { status: 'NOT_PROVEN', by: 'prepare-friday-release（唯一 canonical writer；雙方接受草稿後才升格）' },
        publication: { status: 'NOT_PROVEN', by: '本人發布確認；本 CLI 不發布、不寫 published_at' },
      },
    }
    const files = [{ target: targets.html, bytes: html },
      ...rendered.qa.pngs.map((png) => ({ target: path.join(cardDir, png.file), bytes: fs.readFileSync(path.join(stage, png.file)) })),
      { target: path.join(cardDir, RENDER_RECEIPT), bytes: jsonBytes(receipt) }]
    promoteDraftFiles(files)
    return { receipt, receiptPath: rel(path.join(cardDir, RENDER_RECEIPT)) }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}

function parseArgs(argv) {
  const args = { episodeArg: null, reviewDir: null, root: DEFAULT_ROOT }
  for (let i = 0; i < argv.length; i += 1) {
    const [flag, value] = [argv[i], argv[i + 1]]
    if (flag === '--episode' && value) args.episodeArg = value
    else if (flag === '--review-dir' && value) args.reviewDir = value
    else if (flag === '--root' && value) args.root = value
    else throw new Error(`不認得的參數 ${flag}`)
    i += 1
  }
  if (!args.episodeArg) throw new Error('缺 --episode ep<N>')
  return args
}

if (process.argv[1] && path.resolve(process.argv[1]) === TOOL_FILE) {
  const usage = '用法：node tools/render-friday-carousel-draft.mjs --episode ep<N> [--review-dir <dir>] [--root <podcast dir>]'
  let args
  try { args = parseArgs(process.argv.slice(2)) } catch (error) { console.error(`${error.message}\n${usage}`); process.exit(2) }
  try {
    const { receipt, receiptPath } = await renderFridayCarouselDraft(args)
    console.log(JSON.stringify({ status: receipt.status, episode: receipt.episode, outputs: receipt.outputs, receipt: receiptPath,
      review_thumbnails_240: receipt.review_thumbnails_240,
      unproven: Object.fromEntries(Object.entries(receipt.unproven).map(([key, value]) => [key, value.status])),
      next_action: '1080 與 240 都要用眼睛看；再跑 check-card-qa 與雙方審核。render-qa PASS 不是卡面事實、審核、升格或發布的 PASS。' }, null, 2))
  } catch (error) {
    if (error instanceof RenderBlocked) { console.error(`FRIDAY_DRAFT_RENDER_BLOCKED ${error.message}`); process.exit(1) }
    console.error(`FRIDAY_DRAFT_RENDER_ERROR ${error.stack ?? error.message}`)
    process.exit(2)
  }
}
