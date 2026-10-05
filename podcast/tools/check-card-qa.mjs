#!/usr/bin/env node
import { q1TrialEpisode, isQ1TrialCard, evaluateQ1TrialPublicCopy } from './lib/q1-rule-trial.mjs'
// check-card-qa.mjs — 視覺 QA gate（P0-4 §B／C1／C2 · R33 三方簽字）
//
// **不依賴 episode-local shot.mjs 存在。** 這是重點：
// 每集自己寫一支的結果是 EP40 有 15 類斷言、另一支只有 22 行純截圖零 QA，
// 而且 EP40 修出來的東西 EP42 從零寫就全沒了。
//
// 通用斷言在 tools/lib/card-qa-base.mjs；該集特有的走
// `<ep>/card-qa.config.json` 走資料不走程式碼（否則又變成每集複製貼上）。
//
// 用法：node tools/check-card-qa.mjs ep42 [--html <path>]
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import {
  FONT_SIZE_QA_FN,
  GENERIC_QA_FN,
  PROSE_LINE_BREAK_QA_FN,
  evaluateColorRhythm,
  evaluateGeneric,
} from './lib/card-qa-base.mjs'
import { evaluateSectorCardDayTitle } from './lib/sector-card-window.mjs'
import { isCarouselArtifactRel } from './lib/audience-tone-contract.mjs'
import { extractForecastRoleStockCodes } from './lib/forecast-role-stock-codes.mjs'
import {
  loadVerifiedProcessTerminal,
  requireFridayResearchAuthority,
  resolveResearchMainlineEntry,
} from './lib/friday-selection-authority.mjs'
import {
  installCardFontResourceTracker,
  readCardFontIntegrity,
  validateCardFontIntegrity,
} from './lib/card-font-integrity.mjs'
import {
  evaluateHybridCarouselCopy,
  HYBRID_QUADRANT_SELECTION_CONTRACT,
  validateHybridQuadrantSelection,
} from './lib/hybrid-quadrant-selection.mjs'
import {
  installForecastRoleAsyncTracker,
  readCardRoleRenderedText,
  readCardRoleRenderedTextDetails,
  readForecastRoleRenderedText,
  waitForForecastRoleReady,
} from './lib/forecast-role-rendered-text.mjs'

const epArg = process.argv[2]
const readArg = (name) => {
  const index = process.argv.indexOf(name)
  return index === -1 ? null : process.argv[index + 1]
}
const podcastDir = path.resolve(readArg('--podcast-dir') ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'))
if (!epArg) { console.error('用法：node tools/check-card-qa.mjs ep42 [--html <path>] [--podcast-dir <path>]'); process.exit(2) }
const epDir = path.join(podcastDir, epArg)
if (!fs.existsSync(epDir)) { console.error(`找不到 ${epArg}/`); process.exit(2) }
const episode = Number(String(epArg).replace(/\D/g, '')) || 0
const inside = (root, target) => {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))
}
const realPodcastDir = fs.realpathSync(podcastDir)
const realEpDir = fs.realpathSync(epDir)
if (!inside(realPodcastDir, realEpDir)) {
  console.error(`${epArg} 經 symlink 解析到 podcast/ 外，拒絕執行`)
  process.exit(2)
}

const htmlArg = readArg('--html')
const findHtml = () => {
  const out = []
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (
        /\.html?$/i.test(e.name)
        && isCarouselArtifactRel(path.relative(epDir, p))
      ) out.push(p)
    }
  }
  walk(epDir)
  return out
}
const htmls = (htmlArg ? [path.resolve(htmlArg)] : findHtml()).sort()
for (const html of htmls) {
  if (!fs.existsSync(html) || !fs.statSync(html).isFile()) {
    console.error(`HTML 找不到或不是檔案：${html}`)
    process.exit(2)
  }
  const realHtml = fs.realpathSync(html)
  if (!inside(realEpDir, realHtml)) {
    console.error(`HTML 不在 ${epArg}/ 內或經 symlink 逃出：${html}`)
    process.exit(2)
  }
}

// 該集特有的斷言走 config（必列全名、禁詞、必含句）
const cfgPath = path.join(epDir, 'card-qa.config.json')
const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {}
const scopedMode = cfg.scopes && typeof cfg.scopes === 'object' && !Array.isArray(cfg.scopes)
const toPosix = (value) => value.split(path.sep).join('/')
const singletonMembership = new Map()
const singletonStandalone = new Set()
const rhythmConfigErrors = []
const rhythmGroups = new Map()
if (episode >= 46) {
  const groups = cfg.rhythm_groups ?? []
  const standalone = cfg.standalone_html ?? []
  if (!Array.isArray(groups)) rhythmConfigErrors.push('rhythm_groups 必須是陣列')
  if (!Array.isArray(standalone)) rhythmConfigErrors.push('standalone_html 必須是陣列')
  for (const [index, group] of (Array.isArray(groups) ? groups : []).entries()) {
    const keys = group && typeof group === 'object' && !Array.isArray(group) ? Object.keys(group).sort() : []
    if (JSON.stringify(keys) !== JSON.stringify(['htmls', 'id'])) {
      rhythmConfigErrors.push(`rhythm_groups[${index}] 欄位必須精確為 id/htmls`)
      continue
    }
    if (typeof group.id !== 'string' || !group.id.trim() || rhythmGroups.has(group.id)) {
      rhythmConfigErrors.push(`rhythm_groups[${index}].id 空白或重複`)
      continue
    }
    if (!Array.isArray(group.htmls) || group.htmls.length < 2) {
      rhythmConfigErrors.push(`rhythm_groups[${index}].htmls 至少兩份 HTML`)
      continue
    }
    const normalized = []
    for (const [order, rel] of group.htmls.entries()) {
      if (typeof rel !== 'string' || path.isAbsolute(rel)) {
        rhythmConfigErrors.push(`rhythm_groups[${index}].htmls[${order}] 必須是本集相對路徑`)
        continue
      }
      const abs = path.resolve(epDir, rel)
      if (!inside(epDir, abs) || !fs.existsSync(abs) || !fs.statSync(abs).isFile() || !/\.html$/i.test(abs)) {
        rhythmConfigErrors.push(`rhythm_groups[${index}].htmls[${order}] 找不到 HTML：${rel}`)
        continue
      }
      const real = fs.realpathSync(abs)
      if (!inside(realEpDir, real)) {
        rhythmConfigErrors.push(`rhythm_groups[${index}].htmls[${order}] 經 symlink 逃出本集：${rel}`)
        continue
      }
      const normalizedRel = toPosix(path.relative(epDir, abs))
      if (singletonMembership.has(normalizedRel) || singletonStandalone.has(normalizedRel)) {
        rhythmConfigErrors.push(`單卡 HTML 被重複宣告：${normalizedRel}`)
        continue
      }
      singletonMembership.set(normalizedRel, { id: group.id, order })
      normalized.push(normalizedRel)
    }
    rhythmGroups.set(group.id, normalized)
  }
  for (const [index, rel] of (Array.isArray(standalone) ? standalone : []).entries()) {
    if (typeof rel !== 'string' || path.isAbsolute(rel)) {
      rhythmConfigErrors.push(`standalone_html[${index}] 必須是本集相對路徑`)
      continue
    }
    const abs = path.resolve(epDir, rel)
    const normalizedRel = toPosix(path.relative(epDir, abs))
    if (!inside(epDir, abs) || !fs.existsSync(abs) || !fs.statSync(abs).isFile() || !/\.html$/i.test(abs)) {
      rhythmConfigErrors.push(`standalone_html[${index}] 找不到 HTML：${rel}`)
    } else if (!inside(realEpDir, fs.realpathSync(abs))) {
      rhythmConfigErrors.push(`standalone_html[${index}] 經 symlink 逃出本集：${rel}`)
    } else if (singletonMembership.has(normalizedRel) || singletonStandalone.has(normalizedRel)) {
      rhythmConfigErrors.push(`單卡 HTML 被重複宣告：${normalizedRel}`)
    } else {
      singletonStandalone.add(normalizedRel)
    }
  }
}

const artifactHtmlPaths = (value) => {
  if (typeof value === 'string') {
    const target = path.resolve(epDir, value)
    if (/\.html$/i.test(target)) return [target]
    if (/\.(?:png|jpe?g)$/i.test(target)) return [target.replace(/\.(?:png|jpe?g)$/i, '.html')]
    return []
  }
  if (value && typeof value === 'object') return Object.values(value).flatMap(artifactHtmlPaths)
  return []
}

let deliverableArtifacts = {}
let scopeSetupError = null
const deliverablesPath = path.join(epDir, 'deliverables.json')
if (scopedMode) {
  try {
    const manifest = JSON.parse(fs.readFileSync(deliverablesPath, 'utf8'))
    deliverableArtifacts = manifest.artifacts ?? {}
  } catch (error) {
    scopeSetupError = `scopes 模式讀不了 deliverables.json：${error.message}`
  }
}
// Discovery must work in both directions: a source page moved under /sources/
// is not a card, but a declared card HTML that disappears from the population
// must not turn the episode-wide QA green by silently checking fewer cards.
if (!htmlArg && scopedMode && !scopeSetupError) {
  const found = new Set(htmls)
  const missing = Object.keys(cfg.scopes).flatMap((role) => {
    const artifact = deliverableArtifacts[role]
    const declared = artifact && typeof artifact === 'object'
      ? [artifact.source_html, artifact.html].filter((value) => typeof value === 'string' && /\.html?$/iu.test(value))
      : []
    return declared.filter((rel) => !found.has(path.resolve(epDir, rel))).map((rel) => `${role}: ${rel}`)
  })
  if (missing.length) {
    console.error(`宣告的卡 HTML 未進入視覺 QA 母體：${missing.join('、')}`)
    process.exit(1)
  }
}
if (!htmls.length) { console.log(`${epArg} 沒有卡 HTML — 視覺 QA 不適用`); process.exit(0) }

const scopeForHtml = (html) => {
  if (!scopedMode) return { role: 'legacy_episode_wide', config: cfg, errors: [] }
  if (scopeSetupError) return { role: null, config: {}, errors: [scopeSetupError] }
  const normalizedHtml = path.resolve(html)
  const roles = Object.keys(cfg.scopes).filter((role) => (
    artifactHtmlPaths(deliverableArtifacts[role]).includes(normalizedHtml)
  ))
  if (roles.length === 0) {
    return {
      role: null,
      config: {},
      errors: [`${path.relative(epDir, html)} 未被任何 scope 涵蓋；scopes 必須綁 deliverables.json 的角色`],
    }
  }
  if (roles.length > 1) {
    return {
      role: null,
      config: {},
      errors: [`同一 HTML 被多個角色 scope 涵蓋：${roles.join('、')}`],
    }
  }
  const role = roles[0]
  return {
    role,
    config: { ...(cfg.common ?? {}), ...(cfg.scopes[role] ?? {}) },
    errors: [],
  }
}

// 「下週族群表態」不是任意內容都能套用的四頁 skin。EP48 起的固定語法是：
// 卡③列出完整 formal roster 與四象限歸屬，卡④再把同一批股票放進固定的
// 法人買賣 × 價格四象限。研究用 comparison 另開 evidence 卡，不能塞進四格。
const FRIDAY_LEGACY_QUADRANT_LABELS = [
  '① 法人買＋價沒動',
  '② 法人買＋價已噴',
  '③ 外資投信雙賣＋股價貼近大盤',
  '④ 外資投信對做／背離',
]
const FRIDAY_LEGACY_Q1_RULE = '每個交易日至少一方買超 · 全週外資投信都買 · 週漲跌在 ±3% 內 · 產業確認'
const FRIDAY_HYBRID_QUADRANT_LABELS = [
  '① 埋伏股',
  ...FRIDAY_LEGACY_QUADRANT_LABELS.slice(1),
]
const FRIDAY_HYBRID_PUBLIC_FORBIDDEN_PHRASES = [
  '最多兩檔',
  '第二席留現金',
  '本週兩席都留現金',
  '只留一席',
  '只發一席',
  '新埋伏策略',
  '研究選股',
  '供應鏈位置',
  '獲利品質',
  '預期差',
  '下週催化',
  '同層比較',
  '籌碼只能扣分或否決',
  '不能提名',
  '週一開盤→週五收盤',
  '對大盤尺',
  '個股報酬尺',
  '錄後新尺',
  '錄後改尺',
  '原尺',
  '新尺',
  '對主持人有利',
  '深挖',
]
const FRIDAY_HYBRID_QUADRANT_FORBIDDEN_PHRASES = [
  '新進要週漲逾 20%',
  '外資投信各買超 500 張',
  '±5 個百分點內',
  '總報酬低於 5%',
]
const normalizeInlineText = (value) => String(value ?? '').replace(/\s+/gu, ' ').trim()
const fmtSignedLots = (value) => `${Number(value) >= 0 ? '+' : '−'}${Math.round(Math.abs(Number(value))).toLocaleString('en-US')}`
const fmtSignedPct = (value) => `${Number(value) >= 0 ? '+' : '−'}${Math.abs(Number(value)).toFixed(1)}%`
const fmtReturnPct = (value) => `${Number(value) >= 0 ? '漲' : '跌'} ${Math.abs(Number(value)).toFixed(1)}%`
const fmtExcess = (value) => `${Number(value) >= 0 ? '領先' : '落後'}大盤 ${Math.abs(Number(value)).toFixed(1)} 個百分點`
const MONDAY_OPEN_RETURN_BASIS = 'monday_open_to_friday_close_total_return'
const FIRST_TRADING_DAY_RETURN_BASIS = 'first_trading_day_open_to_friday_close_total_return'
const LAST_TRADING_DAY_RETURN_BASIS = 'first_trading_day_open_to_last_trading_day_close_total_return'
const PREVIOUS_CLOSE_RETURN_BASIS = 'previous_close_to_friday_close_total_return'
const MONDAY_OPEN_CLOCK_LABEL = '週一開盤至週五收盤'
const FIRST_TRADING_DAY_CLOCK_LABEL = '當週首個交易日開盤至週五收盤'
const LAST_TRADING_DAY_CLOCK_LABEL = '當週首個交易日開盤至最後交易日收盤'
const stockCodesFromFrozenCalls = (frozen) => {
  const codes = []
  for (const [index, call] of (frozen?.calls ?? []).entries()) {
    const constituents = Array.isArray(call?.named_constituents) ? call.named_constituents : []
    const constituentCodes = constituents
      .map((value) => String(value).match(/^(\d{4,6}[A-Z]?)\b/u)?.[1] ?? null)
      .filter(Boolean)
    const directCode = String(call?.code ?? '').match(/^(\d{4,6}[A-Z]?)$/u)?.[1] ?? null
    const callIdCode = String(call?.call_id ?? '').match(/-(\d{4,6}[A-Z]?)$/u)?.[1] ?? null
    const resolved = constituentCodes.length ? constituentCodes : [directCode ?? callIdCode].filter(Boolean)
    if (resolved.length !== 1) {
      throw new Error(`frozen-calls.calls[${index}] 必須解析成一檔正式個股，實際 ${resolved.join(',') || '(none)'}`)
    }
    codes.push(resolved[0])
  }
  return codes
}
const duplicateValues = (values) => [...new Set(values.filter((value, index) => values.indexOf(value) !== index))]
const exactArray = (left, right) => JSON.stringify(left) === JSON.stringify(right)
const evaluateFridayCarouselContract = ({ structure, frozenCodes, hybridSelection = false }) => {
  const errors = []
  const {
    matrixCodes,
    quadrantStockCodes,
    quadrantPeerCount,
    quadrantLabels,
    quadrantCounts,
    q1Rule,
    quadrantRuleCount,
    q1CashCount,
    quadrantSignalCount,
    quadrantTakeCount,
    openingRulingDisclosureCount,
    coverText,
    coverKicker,
    coverSub,
    matrixTitle,
    matrixNote,
    matrixFootCountsText,
    matrixVisibleText,
    rankingTitle,
    rankingVisibleText,
    hybridPublicRenderedText,
    hybridQuadrantRenderedText,
    hybridGeneratedText,
    hybridOutOfRoleText,
    hybridUnsupportedPaintSurfaces = [],
    unexpectedPublicCopyTextNodes,
    matrixRows,
    matrixExpectedRows,
    openingRows,
    openingExpectedRows,
    coverWeek,
    coverSubHighlightTexts,
    forecastRoleFourDigitTokens,
  } = structure
  for (const [label, values] of [['卡③', matrixCodes], ['卡④ q-stock', quadrantStockCodes], ['frozen formal calls', frozenCodes]]) {
    const duplicates = duplicateValues(values)
    if (duplicates.length) errors.push(`固定系列 ${label} 有重複代號：${duplicates.join(',')}`)
  }
  if (!exactArray(matrixCodes, quadrantStockCodes)) {
    errors.push(`固定系列卡③ codes 必須 exact 等於卡④ q-stock codes：卡③=${matrixCodes.join(',') || '(empty)'}；卡④=${quadrantStockCodes.join(',') || '(empty)'}`)
  }
  if (!exactArray(quadrantStockCodes, frozenCodes)) {
    errors.push(`固定系列卡④ q-stock codes 必須 exact 等於 frozen formal calls：卡④=${quadrantStockCodes.join(',') || '(empty)'}；frozen=${frozenCodes.join(',') || '(empty)'}`)
  }
  if (quadrantPeerCount !== 0) {
    errors.push(`固定系列卡④ q-peer 必須為 0，實際 ${quadrantPeerCount}；comparison 不得填四象限`)
  }
  const trialCopy = hybridSelection?.q1_authority === 'rule_trial' ? hybridSelection.policy.public_copy : null
  const expectedLabels = trialCopy ? [trialCopy.label, ...FRIDAY_HYBRID_QUADRANT_LABELS.slice(1)]
    : hybridSelection ? FRIDAY_HYBRID_QUADRANT_LABELS : FRIDAY_LEGACY_QUADRANT_LABELS
  if (trialCopy) errors.push(...evaluateQ1TrialPublicCopy({
    label: quadrantLabels[0], empty: structure.q1EmptyCopy ?? '',
    registerNote: structure.registerNote ?? '', count: hybridSelection.q1_stock_ids.length, publicCopy: trialCopy,
  }))
  if (!exactArray(quadrantLabels, expectedLabels)) {
    errors.push(`固定系列四象限標籤漂移：實際=${quadrantLabels.join('｜') || '(empty)'}；預期=${expectedLabels.join('｜')}`)
  }
  if (!hybridSelection && q1Rule !== FRIDAY_LEGACY_Q1_RULE) {
    errors.push(`固定系列第一象限規則漂移：實際=${q1Rule || '(empty)'}；預期=${FRIDAY_LEGACY_Q1_RULE}`)
  }
  const orphanForecastCodes = forecastRoleFourDigitTokens.filter((code) => !frozenCodes.includes(code))
  if (orphanForecastCodes.length) {
    errors.push(`固定系列 forecast role 出現不在 frozen formal calls 的四碼代號：${orphanForecastCodes.join(',')}`)
  }
  if (quadrantCounts.length !== 4) {
    errors.push(`固定系列卡④必須有四格，實際 ${quadrantCounts.length}`)
  }
  const quadrantTotal = quadrantCounts.reduce((sum, value) => sum + value, 0)
  const coverTotalMatch = normalizeInlineText(coverText).match(/下週\s*(\d+)\s*檔/u)
  if (!coverTotalMatch) {
    errors.push('固定系列封面必須明寫「下週 N 檔」，不得只列題材或 comparison')
  } else if (Number(coverTotalMatch[1]) !== quadrantTotal) {
    errors.push(`固定系列封面檔數 ${coverTotalMatch[1]} 與四格 q-stock 總數 ${quadrantTotal} 不一致`)
  }
  const kickerGlyphs = [...String(coverKicker ?? '').replace(/\s+/gu, '')]
  if (!String(coverKicker ?? '').trim().endsWith('之後') || !/\d/u.test(String(coverKicker ?? '')) || kickerGlyphs.length > 14) {
    errors.push(`固定系列 kicker 必須句尾「之後」＋含數字＋不超過 14 字：實際=${coverKicker || '(empty)'}`)
  }
  if (hybridSelection) {
    if (normalizeInlineText(hybridGeneratedText)) {
      errors.push(`hybrid 公開卡不得用 CSS generated text 承載文案：${normalizeInlineText(hybridGeneratedText)}`)
    }
    if (normalizeInlineText(hybridOutOfRoleText)) {
      errors.push(`hybrid 公開卡不得從 data-role 卡片外疊入可見 DOM 文案：${normalizeInlineText(hybridOutOfRoleText)}`)
    }
    if (hybridUnsupportedPaintSurfaces.length) {
      errors.push(`hybrid 公開卡不得使用無法文字稽核的繪製表面：${hybridUnsupportedPaintSurfaces.join(',')}`)
    }
    if (unexpectedPublicCopyTextNodes.length) {
      errors.push(`hybrid 公開卡出現未授權文案容器：${unexpectedPublicCopyTextNodes.map((item) => `${item.role}:${item.parent}=${item.text}`).join('｜')}`)
    }
    if (!exactArray(matrixRows, matrixExpectedRows)) {
      errors.push(`hybrid 卡③可見位置／籌碼必須 exact 投影 current scan：actual=${JSON.stringify(matrixRows)} expected=${JSON.stringify(matrixExpectedRows)}`)
    }
    if (!exactArray(openingRows, openingExpectedRows)) {
      errors.push(`hybrid 卡②可見逐檔結果必須 exact 投影 card-data.score.items：actual=${JSON.stringify(openingRows)} expected=${JSON.stringify(openingExpectedRows)}`)
    }
    if (quadrantRuleCount !== 0) {
      errors.push(`hybrid 卡④四格 .rule 必須全數移除，實際 ${quadrantRuleCount} 處`)
    }
    if (q1CashCount !== 0) {
      errors.push(`hybrid 卡④ Q1 .q-cash 必須移除，實際 ${q1CashCount} 處`)
    }
    if (quadrantSignalCount !== 0) {
      errors.push(`hybrid 卡④全部 .q-sig 必須移除，實際 ${quadrantSignalCount} 處`)
    }
    if (quadrantTakeCount !== 0) {
      errors.push(`hybrid 卡④ .quad-take 必須移除，實際 ${quadrantTakeCount} 處`)
    }
    if (openingRulingDisclosureCount !== 0) {
      errors.push(`hybrid 卡② .ruling-disclosure 必須移除，實際 ${openingRulingDisclosureCount} 處`)
    }
    const publicSurfaces = normalizeInlineText(hybridPublicRenderedText)
    if (!publicSurfaces) errors.push('hybrid 公開卡 rendered text 讀取為空')
    for (const phrase of FRIDAY_HYBRID_PUBLIC_FORBIDDEN_PHRASES) {
      if (publicSurfaces.includes(phrase)) errors.push(`hybrid 公開卡洩漏策略資產：「${phrase}」`)
    }
    const normalizedRanking = normalizeInlineText(hybridQuadrantRenderedText)
    if (!normalizedRanking) errors.push('hybrid 卡④ rendered text 讀取為空')
    for (const phrase of FRIDAY_HYBRID_QUADRANT_FORBIDDEN_PHRASES) {
      if (normalizedRanking.includes(phrase)) errors.push(`hybrid 卡④洩漏四格精確門檻：「${phrase}」`)
    }
    errors.push(...evaluateHybridCarouselCopy({
      coverKicker,
      coverSub,
      matrixTitle,
      matrixNote,
      matrixFootCountsText,
      matrixVisibleText,
      rankingTitle,
      rankingVisibleText,
      forwardRenderedText: structure.forecastRoleVisibleText,
      q1QuadrantText: structure.q1QuadrantText,
      quadrantCounts,
      quadrantTotal,
      copyBindings: hybridSelection.copy_bindings,
      q1ProcessState: hybridSelection.process_settlement?.status ?? null,
    }))
  }
  if (!normalizeInlineText(coverWeek).startsWith('下週＝')) {
    errors.push(`固定系列週期行必須以「下週＝」開頭：實際=${normalizeInlineText(coverWeek) || '(empty)'}`)
  }
  if (coverSubHighlightTexts.length !== 1) {
    errors.push(`固定系列封面副標橘色只能標一個關鍵短語：實際 ${coverSubHighlightTexts.length} 段`)
  } else {
    const highlighted = normalizeInlineText(coverSubHighlightTexts[0])
    const core = highlighted.replace(/[，。；;：:！？!?]+$/gu, '').trim()
    if (!core || /[。；;！？!?，、]/u.test(core)) {
      errors.push(`固定系列封面副標橘色只能標一個關鍵短語：實際=${highlighted || '(empty)'}`)
    }
  }
  return errors
}

console.log(`=== 卡面視覺 QA（${epArg.toUpperCase()}）===\n`)
const configLabel = !fs.existsSync(cfgPath)
  ? '無該集 config（只跑通用斷言）'
  : scopedMode ? '角色 scopes（未涵蓋 HTML 會 FAIL）' : 'legacy 整集共用 config'
console.log(`卡 HTML ${htmls.length} 份｜${configLabel}`)

// 依序試可用的瀏覽器：playwright 內建 binary 版本會跟模組版本脫鉤
// （實測 ms-playwright 有 chromium-1217 但模組要別的版本），系統 Chrome 是可靠退路。
// EP40 那支 shot.mjs 用裸 chromium.launch()，現在其實跑不起來——
// 共用 base 的價值之一就是這種環境問題修一次全部受惠。
const launchBrowser = async () => {
  const attempts = [{}, { channel: 'chromium' }, { channel: 'chrome' }]
  const errs = []
  for (const opt of attempts) {
    try { return await chromium.launch(opt) } catch (e) { errs.push(`${JSON.stringify(opt)}: ${String(e.message).split('\n')[0].slice(0, 70)}`) }
  }
  console.error('❌ 找不到可用的瀏覽器：')
  for (const e of errs) console.error(`   ${e}`)
  console.error('   裝一個：npx playwright install chromium')
  process.exit(2)
}
const browser = await launchBrowser()
let fail = 0
const singletonRhythmGroups = new Map()
const singletonSeen = new Set()
const aggregateFontRows = (rows) => {
  const grouped = new Map()
  for (const row of rows) {
    const key = [row.card, row.role, row.tier, row.minimum, row.actual, row.element, row.reason ?? ''].join('|')
    if (!grouped.has(key)) grouped.set(key, { ...row, count: 0, examples: [] })
    const group = grouped.get(key)
    group.count += 1
    if (group.examples.length < 2) group.examples.push(row.text)
  }
  return [...grouped.values()]
}
try {
for (const html of htmls) {
  const rel = path.relative(podcastDir, html)
  const scoped = scopeForHtml(html)
  const fileCfg = scoped.config
  if (episode >= 50 && !scopedMode) {
    scoped.errors.push('EP50+ 只要有公開卡 HTML 就必須使用 scopes 綁定唯一角色，不得降級成 legacy episode-wide config')
  }
  const fontIntegrityConfigured = (
    fileCfg.font_integrity
    && typeof fileCfg.font_integrity === 'object'
    && !Array.isArray(fileCfg.font_integrity)
  )
  if (episode >= 50 && scopedMode && scoped.role && !fontIntegrityConfigured) {
    scoped.errors.push(`EP50+ 公開 card scope「${scoped.role}」必須明列 font_integrity`)
  }
  const sourceText = fs.readFileSync(html, 'utf8')
  const forecastRoleCandidate = episode >= 48 && (
    scoped.role === 'friday_carousel'
    || /下週族群風向|表態/u.test(rel)
    || (
      /data-role=["']cover["']/u.test(sourceText)
      && /data-role=["']opening["']/u.test(sourceText)
      && /data-role=["']matrix["']/u.test(sourceText)
      && /data-role=["'](?:quadrants|ranking)["']/u.test(sourceText)
    )
  )
  let page = null
  let fontResourceTracker = null
  let disposeAsyncSurfaceTracker = null
  const asyncSurfaceTrackerRequired = forecastRoleCandidate || (episode >= 50 && fontIntegrityConfigured)
  try {
    page = await browser.newPage({ viewport: { width: 1200, height: 1400 }, deviceScaleFactor: 1 })
    fontResourceTracker = fontIntegrityConfigured
      ? await installCardFontResourceTracker(page)
      : null
    if (asyncSurfaceTrackerRequired) disposeAsyncSurfaceTracker = await installForecastRoleAsyncTracker(page)
    await page.goto(`file://${html}`, { waitUntil: 'networkidle' })
    // 字型沒載完就量測會得到 fallback 字的尺寸，溢出判定全錯
    await page.evaluate(() => document.fonts?.ready)
    if (asyncSurfaceTrackerRequired) await waitForForecastRoleReady(page)
    const qa = await page.evaluate(GENERIC_QA_FN)
    if (episode >= 46 && qa.cardCount === 1) {
      const singletonRel = toPosix(path.relative(epDir, html))
      singletonSeen.add(singletonRel)
      const membership = singletonMembership.get(singletonRel)
      if (membership) {
        ;(singletonRhythmGroups.get(membership.id) ?? singletonRhythmGroups.set(membership.id, []).get(membership.id)).push({
          rel: singletonRel,
          order: membership.order,
          color: qa.colors[0],
          cornerColors: qa.cornerColors?.[0] ?? [],
        })
      } else if (!singletonStandalone.has(singletonRel)) {
        rhythmConfigErrors.push(`${singletonRel} 是單卡 HTML；EP46 起必須列入 rhythm_groups 或 standalone_html`)
      }
    } else if (episode >= 46) {
      const rel = toPosix(path.relative(epDir, html))
      if (singletonMembership.has(rel) || singletonStandalone.has(rel)) {
        rhythmConfigErrors.push(`${rel} 宣告為單卡，但實際含 ${qa.cardCount} 張 .card`)
      }
    }
    // 畫布尺寸不是只有 1080 一種：每週對帳單是 1080x1654 的直式版型，那是刻意的。
    // 寫死 1080 會把合法版型判成缺陷——誤報跟漏報一樣讓人忽略 gate。
    // 允許的尺寸由 config 宣告，沒宣告就用 1:1 與常見直式。
    const allowed = fileCfg.allowed_canvas ?? [[1080, 1080], [1080, 1350], [1080, 1654], [1080, 1920]]
    const sizeErrors = qa.sizes
      .map((sz, i) => (allowed.some(([w, h]) => sz.width === w && sz.height === h)
        ? null : `card ${i + 1} 尺寸 ${sz.width}x${sz.height} 不在允許清單（${allowed.map(([w, h]) => `${w}x${h}`).join('、')}）`))
      .filter(Boolean)
    const errors = [...scoped.errors, ...sizeErrors, ...evaluateGeneric(qa, {
      expectSize: null,
      // 教學型輪播才吃 §I 垂直重心。舊卡與非教學型不吃——回溯判紅會讓人忽略 gate。
      checkBalance: fileCfg.check_balance === true,
      // EP46 起共用 gate 接手 §4.1；不再依賴每集自己記得寫 assertColorRhythm。
      checkColorRhythm: episode >= 46,
    })]
    if (fontIntegrityConfigured) {
      try {
        const fontIntegrity = await readCardFontIntegrity(page, fontResourceTracker)
        errors.push(...validateCardFontIntegrity(fontIntegrity, fileCfg.font_integrity))
      } catch (error) {
        errors.push(`字型完整性 gate 跑不起來：${error.message}`)
      }
    }
    let fontQa = null
    if (fileCfg.font_size) {
      fontQa = await page.evaluate(FONT_SIZE_QA_FN, fileCfg.font_size)
      errors.push(...fontQa.configErrors.map((error) => `字級 gate 設定：${error}`))
      for (const row of aggregateFontRows(fontQa.violations)) {
        const tier = row.tier === 'annotation' ? '註記' : '正文'
        errors.push(
          `字級過小：card ${row.card} ${row.role} ${row.element} ${row.actual}px < ${tier}下限 ${row.minimum}px` +
          `（${row.count} 處；例「${row.examples.join('」「')}」）`
        )
      }
    }
    let proseLineBreakQa = null
    if (fileCfg.prose_line_breaks !== undefined) {
      if (episode < 50) {
        errors.push('prose_line_breaks 只允許 EP50+ 明文 opt-in；舊集不得回溯套用')
      } else {
        proseLineBreakQa = await page.evaluate(PROSE_LINE_BREAK_QA_FN, fileCfg.prose_line_breaks)
        errors.push(...proseLineBreakQa.configErrors.map((error) => `壞斷行 gate 設定：${error}`))
        for (const row of proseLineBreakQa.violations) {
          const label = row.kind === 'quantity_unit'
            ? '數詞量詞拆行'
            : row.kind === 'single_glyph_line'
              ? '單字孤兒'
              : '不可拆短語換行'
          errors.push(
            `${label}：card ${row.card} ${row.role} ${row.element}「${row.rendered}」` +
            `（原詞「${row.token}」；段落「${row.text}」）`,
          )
        }
      }
    }

    // 該集特有：必列全名／禁詞／必含句
    const body = await page.evaluate(() => document.body.innerText)
    if (episode >= 50 && scopedMode && scoped.role) {
      const forbiddenActiveSurfaces = await page.evaluate(() => (
        [...document.querySelectorAll('iframe,frame')].map((node) => node.tagName.toLowerCase())
      ))
      if (forbiddenActiveSurfaces.length) {
        errors.push(`EP50+ 公開 card scope 禁止 iframe／frame：${forbiddenActiveSurfaces.join(',')}`)
      }
      const publicRoleNames = await page.evaluate(() => (
        [...new Set([...document.querySelectorAll('[data-role]')]
          .map((node) => node.getAttribute('data-role')).filter(Boolean))]
      ))
      const publicRendered = await readCardRoleRenderedTextDetails(page, publicRoleNames, {
        documentSurface: true,
        surfaceRoles: publicRoleNames,
      })
      if (publicRendered.unsupportedPaintSurfaces.length) {
        errors.push(`EP50+ 公開 card scope 不得含不透明繪製表面：${publicRendered.unsupportedPaintSurfaces.join(',')}`)
      }
      if (normalizeInlineText(publicRendered.generatedText)) {
        errors.push(`EP50+ 公開 card scope 不得用 CSS generated text 承載文案：${normalizeInlineText(publicRendered.generatedText)}`)
      }
      if (normalizeInlineText(publicRendered.outOfRoleText)) {
        errors.push(`EP50+ 公開 card scope 不得從 data-role 卡片外疊入可見 DOM 文案：${normalizeInlineText(publicRendered.outOfRoleText)}`)
      }
      const adoptedStyleSheets = await page.evaluate(() => {
        const adoptedStyleSheets = []
        if (document.adoptedStyleSheets?.length) {
          adoptedStyleSheets.push(`document:${document.adoptedStyleSheets.length}`)
        }
        for (const node of document.querySelectorAll('*')) {
          if (!node.shadowRoot) continue
          const role = node.closest('[data-role]')?.getAttribute('data-role') ?? '(outside-role)'
          if (node.shadowRoot.adoptedStyleSheets?.length) {
            adoptedStyleSheets.push(`${role}:shadow-root:${node.shadowRoot.adoptedStyleSheets.length}`)
          }
        }
        return adoptedStyleSheets
      })
      if (adoptedStyleSheets.length) {
        errors.push(`EP50+ 公開 card scope 不得使用 adoptedStyleSheets：${adoptedStyleSheets.join(',')}`)
      }
    }
    for (const name of fileCfg.required_full_names ?? []) {
      if (!body.includes(name)) errors.push(`必列全名缺「${name}」`)
    }
    for (const word of fileCfg.forbidden_words ?? []) {
      const n = (body.match(new RegExp(word, 'g')) ?? []).length
      if (n) errors.push(`禁詞「${word}」出現 ${n} 次`)
    }
    for (const phrase of fileCfg.required_phrases ?? []) {
      if (!body.includes(phrase)) errors.push(`必含句缺「${phrase}」`)
    }
    const hasFridayCarouselShape = await page.evaluate(() => Boolean(
      document.querySelector('[data-role="cover"]')
      && document.querySelector('[data-role="opening"]')
      && document.querySelector('[data-role="matrix"]')
      && document.querySelector('[data-role="quadrants"],[data-role="ranking"]'),
    ))
    if (episode >= 48 && (scoped.role === 'friday_carousel' || hasFridayCarouselShape)) {
      if (scoped.role !== 'friday_carousel') {
        errors.push(`固定系列結構必須綁 friday_carousel scope，不得用 ${scoped.role ?? '(none)'} 靜默略過契約`)
      }
      const frozenPath = path.join(epDir, 'frozen-calls.json')
      try {
        const frozen = JSON.parse(fs.readFileSync(frozenPath, 'utf8'))
        const cardDataPath = path.join(path.dirname(html), 'card-data.json')
        const cardData = fs.existsSync(cardDataPath)
          ? JSON.parse(fs.readFileSync(cardDataPath, 'utf8'))
          : null
        if (episode >= 58) {
          const delivery = await page.evaluate(() => ({
            draft: document.documentElement.dataset.draft,
            releaseReady: document.documentElement.dataset.releaseReady,
          }))
          if (cardData?.draft === true || delivery.draft === 'true' || delivery.releaseReady === 'false') {
            throw new Error(`${epArg} 圖卡仍是草稿，不能因四張 PNG 已存在就當公開版`)
          }
        }
        const trial = q1TrialEpisode(epArg)
        const researchIndexPath = path.join(podcastDir, 'data', 'strategy-evaluation', 'research-mainline-shadow-index.json')
        const researchIndex = !trial && fs.existsSync(researchIndexPath)
          ? JSON.parse(fs.readFileSync(researchIndexPath, 'utf8'))
          : null
        const researchEntry = trial ? null : resolveResearchMainlineEntry({ episode: epArg, index: researchIndex })
        const activeResearchEntry = researchEntry?.issuance_ref ? researchEntry : null
        // 無 issuance 的 entry：gate 自己從 index 登記的路徑回讀 settlement、驗 bytes／schema／episode／sequence。
        // card-data 只是聲明，這裡不讀它決定分支。
        const verifiedProcessSettlement = researchEntry && researchEntry.issuance_ref === null
          ? loadVerifiedProcessTerminal({ podcastDir, episode: epArg, entry: researchEntry })
          : null
        const researchPolicyPath = path.join(podcastDir, 'data', 'strategy-evaluation', 'research-mainline-shadow-policy-v1.json')
        const researchPolicy = !trial && fs.existsSync(researchPolicyPath)
          ? JSON.parse(fs.readFileSync(researchPolicyPath, 'utf8')) : null
        const researchAuthority = trial ? { mode: 'rule_trial' } : requireFridayResearchAuthority({
          episode: epArg,
          policy: researchPolicy,
          activeResearchEntry: activeResearchEntry ?? researchEntry,
          verifiedProcessSettlement,
        })
        let hybridSelection = null
        let hybridExpectedMatrixRows = []
        if (trial || researchAuthority.mode === 'issuance' || researchAuthority.mode === 'process_settlement') {
          if (!trial && cardData?.hybrid_selection_authority?.contract_version !== HYBRID_QUADRANT_SELECTION_CONTRACT) {
            throw new Error(`${epArg} 已登記 research-mainline ${researchAuthority.mode === 'issuance' ? 'issuance' : `process settlement（${researchAuthority.status}）`}，card-data 卻沒有對應 hybrid authority`)
          }
          if (researchAuthority.mode === 'issuance') {
            if (JSON.stringify(cardData.hybrid_selection_authority.q1?.issuance_ref) !== JSON.stringify(activeResearchEntry.issuance_ref)) {
              throw new Error('card-data Q1 issuance_ref 不是 research-mainline index 當集 active ref')
            }
          } else if (!trial) {
            const q1 = cardData.hybrid_selection_authority.q1 ?? {}
            if (q1.issuance_ref !== null) {
              throw new Error(`${epArg} index 登記 ${researchAuthority.status}，card-data Q1 卻宣告 issuance_ref；漏發週沒有 issuance`)
            }
            if (JSON.stringify(q1.process_settlement_ref) !== JSON.stringify(verifiedProcessSettlement.ref)) {
              throw new Error(`card-data Q1 process_settlement_ref 不是 research-mainline index 當集登記的 exact settlement_ref`)
            }
            if (!Array.isArray(q1.stock_ids) || q1.stock_ids.length !== 0) {
              throw new Error(`${epArg} ${researchAuthority.status} 週 Q1 必須為空，card-data 卻列 ${JSON.stringify(q1.stock_ids)}`)
            }
          }
          const scan = JSON.parse(fs.readFileSync(path.join(epDir, 'biaotai-scan.json'), 'utf8'))
          const finalization = JSON.parse(fs.readFileSync(path.join(epDir, 'selection-finalization.json'), 'utf8'))
          hybridSelection = validateHybridQuadrantSelection({ podcastDir, episodeDir: epDir, cardData, scan, finalization })
          const evidenceByCode = new Map((scan.evidence ?? []).map((row) => [String(row.stock_id), row]))
          const quadrantByCode = new Map(Object.entries(hybridSelection.roster).flatMap(([quadrant, codes]) => (
            codes.map((code) => [String(code), Number(quadrant.slice(1))])
          )))
          const positionByQuadrant = {
            1: '① 埋伏股',
            2: '② 已發動',
            3: '③ 雙賣風險',
            4: '④ 法人分歧',
          }
          hybridExpectedMatrixRows = hybridSelection.ranking_codes.map((code) => {
            const evidence = evidenceByCode.get(String(code))
            if (!evidence) throw new Error(`scan.evidence 缺 ${code}`)
            const metrics = evidence.metrics ?? {}
            return {
              code: String(code),
              stock: `${evidence.name} ${code}`,
              context: `${evidence.industry}・${evidence.market}`,
              foreign: fmtSignedLots(metrics.foreign_lots),
              trust: fmtSignedLots(metrics.trust_lots),
              returnPct: fmtSignedPct(metrics.adjusted_return_pct),
              position: positionByQuadrant[quadrantByCode.get(String(code))],
            }
          })
        } else if (cardData?.hybrid_selection_authority) {
          throw new Error(`${epArg} 沒有 active research-mainline issuance，card-data 不得自行宣告 hybrid authority`)
        }
        const frozenCodes = stockCodesFromFrozenCalls(frozen)
        const structure = await page.evaluate(() => {
          const normalize = (value) => String(value ?? '').replace(/\s+/gu, ' ').trim()
          const matrix = document.querySelector('[data-role="matrix"]')
          const quadrants = document.querySelector('[data-role="quadrants"]')
          const articles = [...(quadrants?.querySelectorAll('[data-quadrant]') ?? [])]
          return {
            coverText: document.querySelector('[data-role="cover"]')?.innerText ?? '',
            coverKicker: document.querySelector('[data-role="cover"] .cover-kicker')?.innerText.trim() ?? '',
            coverSub: document.querySelector('[data-role="cover"] .cover-sub')?.innerText.trim() ?? '',
            matrixTitle: document.querySelector('[data-role="matrix"] .inner-title')?.innerText.trim() ?? '',
            matrixNote: document.querySelector('[data-role="matrix"] .inner-note')?.innerText.trim() ?? '',
            matrixFootCountsText: document.querySelector('[data-role="matrix"] .foot span:last-child')?.innerText.trim() ?? '',
            matrixVisibleText: matrix?.innerText ?? '',
            rankingTitle: document.querySelector('[data-role="quadrants"] .inner-title')?.innerText.trim() ?? '',
            rankingVisibleText: quadrants?.innerText ?? '',
            registerNote: normalize(document.querySelector('[data-role="quadrants"] .register-note')?.innerText),
            q1EmptyCopy: normalize(articles.find(article => article.getAttribute('data-quadrant') === '1')?.querySelector('.q-disclosure')?.innerText),
            q1QuadrantText: articles.find((article) => article.getAttribute('data-quadrant') === '1')?.innerText ?? '',
            openingRulingDisclosureCount: document.querySelectorAll('[data-role="opening"] .ruling-disclosure').length,
            coverWeek: document.querySelector('[data-role="cover"] .cover-week')?.innerText.trim() ?? '',
            coverSubHighlightTexts: [...document.querySelectorAll('[data-role="cover"] .cover-sub .o')]
              .map((node) => node.innerText.trim()),
            matrixCodes: [...(matrix?.querySelectorAll('[data-stock-code]') ?? [])]
              .map((node) => node.getAttribute('data-stock-code')),
            matrixRows: [...(matrix?.querySelectorAll('tbody tr[data-stock-code]') ?? [])].map((row) => {
              const cells = [...row.querySelectorAll(':scope > td')]
              const stockLines = String(cells[0]?.innerText ?? '').split(/\n/u).map(normalize).filter(Boolean)
              return {
                code: row.getAttribute('data-stock-code'),
                stock: stockLines[0] ?? '',
                context: stockLines[1] ?? '',
                foreign: normalize(cells[1]?.innerText),
                trust: normalize(cells[2]?.innerText),
                returnPct: normalize(cells[3]?.innerText),
                position: normalize(cells[4]?.innerText),
              }
            }),
            openingRows: [...document.querySelectorAll('[data-role="opening"] tbody tr[data-call-count]')].map((row) => {
              const cells = [...row.querySelectorAll(':scope > td')]
              const stockText = normalize(cells[0]?.childNodes[0]?.textContent)
              const code = stockText.match(/\b(\d{4,6}[A-Z]?)\b/u)?.[1] ?? ''
              const actualLines = String(cells[1]?.innerText ?? '').split(/\n/u).map(normalize).filter(Boolean)
              return {
                code,
                slot: normalize(cells[0]?.querySelector('.mini')?.innerText),
                returnPct: actualLines[0] ?? '',
                excess: actualLines[1] ?? '',
                verdict: normalize(cells[2]?.querySelector('.pill')?.innerText),
                verdictKey: row.getAttribute('data-verdict') ?? '',
              }
            }),
            quadrantStockCodes: [...(quadrants?.querySelectorAll('.q-stock[data-stock-code]') ?? [])]
              .map((node) => node.getAttribute('data-stock-code')),
            quadrantPeerCount: quadrants?.querySelectorAll('.q-peer').length ?? 0,
            quadrantLabels: articles.map((article) => normalize(article.querySelector('.quad-label')?.innerText)),
            quadrantCounts: articles.map((article) => article.querySelectorAll('.q-stock[data-stock-code]').length),
            quadrantRuleCount: quadrants?.querySelectorAll('[data-quadrant] .rule').length ?? 0,
            q1CashCount: articles.find((article) => article.getAttribute('data-quadrant') === '1')
              ?.querySelectorAll('.q-cash').length ?? 0,
            quadrantSignalCount: quadrants?.querySelectorAll('.q-sig').length ?? 0,
            quadrantTakeCount: quadrants?.querySelectorAll('.quad-take').length ?? 0,
            q1Rule: normalize(articles.find((article) => article.getAttribute('data-quadrant') === '1')
              ?.querySelector('.rule')?.innerText),
            unexpectedPublicCopyTextNodes: (() => {
              const allowed = {
                cover: ['.top', '.cover-kicker', '.cover-title', '.cover-week', '.cover-sub', '.wm', '.foot'],
                opening: ['.top', '.inner-title', '.score-item', '.strip-note', '.open-table', '.wm', '.foot'],
                matrix: ['.top', '.inner-title', '.inner-note', '.matrix', '.wm', '.foot'],
                quadrants: ['.top', '.inner-title', '.register-note', '.quad-label', 'h3', '.q-head', '.q-disclosure', '.wm', '.foot'],
              }
              const unexpected = []
              for (const [role, selectors] of Object.entries(allowed)) {
                const root = document.querySelector(`[data-role="${role}"]`)
                if (!root) continue
                const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
                while (walker.nextNode()) {
                  const text = normalize(walker.currentNode.textContent)
                  if (!text) continue
                  const parent = walker.currentNode.parentElement
                  const container = parent?.closest(selectors.join(','))
                  if (!container || !root.contains(container)) {
                    unexpected.push({ role, parent: parent?.tagName?.toLowerCase() ?? '(none)', text })
                  }
                }
              }
              return unexpected
            })(),
          }
        })
        structure.matrixExpectedRows = hybridExpectedMatrixRows
        const verdictKeyByLabel = { 大中: 'big', 中: 'hit', 失準: 'miss', 平手: 'tbd' }
        // Q1 用當集 policy 的進場開盤日→出場收盤日絕對報酬（v1 週一、
        // v2 首個交易日至週五、v3 首個交易日至最後交易日）；
        // 其他象限仍可能用前週五收盤→本週五收盤超額，兩種 clock 不能套同一顯示式。
        // 時計判定只信 verdicts.computed.json 的 canonical return_basis，
        // 不讀 card-data 任何自宣欄位（防繞過）。schema 沒有 return_basis 欄位（EP52 之前的舊集數）
        // 時維持既有 fmtExcess 行為，不回溯判紅。
        const verdictsComputedPath = path.join(epDir, 'verdicts.computed.json')
        const returnBasisByCode = new Map()
        let verdictsSchemaHasReturnBasis = false
        if ((cardData?.score?.items ?? []).length && fs.existsSync(verdictsComputedPath)) {
          const verdictsComputed = JSON.parse(fs.readFileSync(verdictsComputedPath, 'utf8'))
          for (const row of verdictsComputed.results ?? []) {
            if (row && Object.prototype.hasOwnProperty.call(row, 'return_basis')) verdictsSchemaHasReturnBasis = true
            if (row?.code) returnBasisByCode.set(String(row.code), row.return_basis)
          }
        }
        structure.openingExpectedRows = (cardData?.score?.items ?? []).map((item) => {
          const stock = String(item.stock ?? '')
          const code = stock.match(/^(\d{4,6}[A-Z]?)\b/u)?.[1] ?? ''
          let excess
          if (!verdictsSchemaHasReturnBasis) {
            excess = fmtExcess(item.excess_pp)
          } else {
            const canonicalBasis = returnBasisByCode.get(code)
            if (canonicalBasis === MONDAY_OPEN_RETURN_BASIS) {
              excess = MONDAY_OPEN_CLOCK_LABEL
            } else if (canonicalBasis === FIRST_TRADING_DAY_RETURN_BASIS) {
              excess = FIRST_TRADING_DAY_CLOCK_LABEL
            } else if (canonicalBasis === LAST_TRADING_DAY_RETURN_BASIS) {
              excess = LAST_TRADING_DAY_CLOCK_LABEL
            } else if (canonicalBasis === PREVIOUS_CLOSE_RETURN_BASIS) {
              excess = fmtExcess(item.excess_pp)
            } else {
              errors.push(`卡②「${code || stock}」canonical return_basis（verdicts.computed.json）缺失或非白名單值：實際=${canonicalBasis ?? '(missing)'}，不得沿用 card-data 自宣顯示時計`)
              excess = '(unresolved-return-basis)'
            }
          }
          return {
            code,
            slot: String(item.slot ?? ''),
            returnPct: fmtReturnPct(item.published_return_pct),
            excess,
            verdict: String(item.verdict ?? ''),
            verdictKey: verdictKeyByLabel[item.verdict] ?? '',
          }
        })
        if (hybridSelection) {
          const publicRendered = await readCardRoleRenderedTextDetails(page, [
            'opening', 'cover', 'matrix', 'quadrants', 'ranking',
          ], { documentSurface: true })
          structure.hybridPublicRenderedText = publicRendered.renderedText
          structure.hybridGeneratedText = publicRendered.generatedText
          structure.hybridOutOfRoleText = publicRendered.outOfRoleText
          structure.hybridUnsupportedPaintSurfaces = publicRendered.unsupportedPaintSurfaces
          structure.hybridQuadrantRenderedText = await readCardRoleRenderedText(page, ['quadrants', 'ranking'])
          structure.forecastRoleVisibleText = (await readCardRoleRenderedTextDetails(page, [
            'cover', 'matrix', 'quadrants', 'ranking',
          ], {
            documentSurface: true,
            surfaceRoles: ['opening', 'cover', 'matrix', 'quadrants', 'ranking'],
          })).renderedText
        } else {
          structure.forecastRoleVisibleText = await readForecastRoleRenderedText(page)
        }
        structure.forecastRoleFourDigitTokens = extractForecastRoleStockCodes(structure.forecastRoleVisibleText)
        errors.push(...evaluateFridayCarouselContract({ structure, frozenCodes, hybridSelection }))
      } catch (error) {
        errors.push(`固定系列 formal roster gate 跑不起來：${error.message}`)
      }
    }
    if (fileCfg.trading_day_title) {
      const source = typeof fileCfg.trading_day_title === 'string'
        ? fileCfg.trading_day_title
        : fileCfg.trading_day_title.scan
      if (!source) {
        errors.push('trading_day_title 缺 scan 路徑')
      } else {
        const scanPath = path.resolve(epDir, source)
        try {
          const scan = JSON.parse(fs.readFileSync(scanPath, 'utf8'))
          errors.push(...evaluateSectorCardDayTitle(body, scan.window))
        } catch (error) {
          errors.push(`交易日天數資料讀取失敗：${error.message}`)
        }
      }
    }

    console.log(`\n${rel}`)
    console.log(`   scope ${scoped.role ?? '未涵蓋'}`)
    console.log(`   卡 ${qa.cardCount} 張｜尺寸 ${[...new Set(qa.sizes.map((s) => `${s.width}x${s.height}`))].join('、')}｜星期戳 ${qa.weekdayMatches.length} 個`)
    if (fontQa) {
      console.log(`   字級 floor 正文 ${fontQa.bodyMin}px｜註記 ${fontQa.annotationMin}px`)
      for (const row of aggregateFontRows(fontQa.locked)) {
        const tier = row.tier === 'annotation' ? '註記' : '正文'
        console.warn(
          `   ⚠ LOCK 保留：card ${row.card} ${row.role} ${row.element} ${row.actual}px < ${tier} ${row.minimum}px` +
          `（${row.count} 處；${row.reason}）`
        )
      }
    }
    if (proseLineBreakQa) {
      console.log(`   壞斷行 gate 實測 prose ${proseLineBreakQa.inspected} 塊`)
    }
    if (errors.length) {
      for (const e of errors) console.error(`   ❌ ${e}`)
      fail += errors.length
    } else console.log('   ✅ 通用斷言與該集斷言全過')
    for (const n of qa.scrollNoCut ?? []) console.log(`   ℹ ${n}`)
  } catch (e) {
    console.error(`\n${rel}\n   ❌ 跑不起來：${String(e.message).slice(0, 160)}`)
    fail += 1
  } finally {
    disposeAsyncSurfaceTracker?.()
    if (page) await page.close()
  }
}
} finally {
  await browser.close()
}

for (const [id, expected] of rhythmGroups) {
  const actual = (singletonRhythmGroups.get(id) ?? []).map((entry) => entry.rel)
  if (JSON.stringify(actual.sort()) !== JSON.stringify([...expected].sort())) {
    rhythmConfigErrors.push(`rhythm_groups.${id} 必須整組執行；宣告 ${expected.length} 份，實際單卡 ${actual.length} 份`)
  }
}
for (const rel of singletonStandalone) {
  if (!singletonSeen.has(rel) && !htmlArg) rhythmConfigErrors.push(`standalone_html 宣告但未執行：${rel}`)
}
if (rhythmConfigErrors.length) {
  console.error('\nCARD-RHYTHM-01 設定')
  for (const error of [...new Set(rhythmConfigErrors)]) console.error(`   ❌ ${error}`)
  fail += new Set(rhythmConfigErrors).size
}

for (const [scope, entries] of singletonRhythmGroups) {
  const ordered = [...entries].sort((a, b) => a.order - b.order)
  const errors = evaluateColorRhythm(
    ordered.map((entry) => entry.color),
    ordered.map((entry) => entry.cornerColors),
  )
  if (errors.length) {
    console.error(`\n跨 HTML 色彩節奏 · ${scope}`)
    for (const error of errors) console.error(`   ❌ ${error}`)
    fail += errors.length
  } else {
    console.log(`\n跨 HTML 色彩節奏 · ${scope} · ${ordered.length} 張 ✅`)
  }
}

if (fail) {
  console.error(`\nFAIL: ${fail} 項視覺 QA 不合格`)
  process.exit(1)
}
console.log('\nPASS: 所有卡面通過視覺 QA')
