import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import {
  buildWeeklyTaiwanWatch,
  CARD_DATA_FILE,
  CALENDAR_FILE,
  EDITORIAL_FILE,
  FEED_FILE,
  loadWeeklyTaiwanWatch,
  serializeJson,
  seriesCardFilename,
  seriesHtmlFilename,
  seriesProfile,
  seriesProfileFromEditorial,
  seriesRolesFromCards,
  SERIES_DIR_NAME,
  assertWeeklyTaiwanWatchEpisode,
} from './weekly-taiwan-watch.mjs'
import { ambiguousPriorFridayMessage, resolvePriorFriday } from './previous-friday.mjs'
import { renderWeeklyTaiwanWatchHtml } from './weekly-taiwan-watch-render.mjs'
import { assertWeeklyTaiwanWatchVisualLock } from './weekly-taiwan-watch-visual-lock.mjs'

const ROLE_NAME = 'weekly_taiwan_watch'

function dynamicManifestConfig(podcastDir, slot, roleName) {
  const file = path.join(podcastDir, 'tools', 'episode-types.json')
  let types
  try {
    types = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`無法讀取 dynamic manifest config：${error.message}`)
  }
  return types?.types?.[slot]?.dynamic_manifest_artifacts?.[roleName] ?? null
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function sameKeys(value, expected) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index])
}

function safeFile(epDir, rel, label, errors) {
  if (typeof rel !== 'string' || !rel) {
    errors.push(`${label} 路徑缺失`)
    return null
  }
  const abs = path.resolve(epDir, rel)
  const prefix = `${path.resolve(epDir)}${path.sep}`
  if (!abs.startsWith(prefix)) {
    errors.push(`${label} 路徑逃出 episode：${rel}`)
    return null
  }
  let stat
  try { stat = fs.lstatSync(abs) } catch {
    errors.push(`${label} 不存在：${rel}`)
    return null
  }
  if (!stat.isFile() || stat.isSymbolicLink()) {
    errors.push(`${label} 必須是 episode 內的普通檔案：${rel}`)
    return null
  }
  if (stat.size === 0) {
    errors.push(`${label} 是空檔：${rel}`)
    return null
  }
  return abs
}

function expectedDescriptor(episodeLabel, roles, profile = seriesProfile()) {
  return {
    feed: `${profile.seriesDirName}/${FEED_FILE}`,
    calendar: `${profile.seriesDirName}/${CALENDAR_FILE}`,
    editorial: `${profile.seriesDirName}/${EDITORIAL_FILE}`,
    card_data: `${profile.seriesDirName}/${CARD_DATA_FILE}`,
    html: `${profile.seriesDirName}/${seriesHtmlFilename(episodeLabel, profile)}`,
    cards: Object.fromEntries(roles.map((role, index) => [
      role,
      `${profile.seriesDirName}/${seriesCardFilename(episodeLabel, index + 1, role, profile)}`,
    ])),
  }
}

export function eventReviewLineageErrors({ priorPreview, priorReview, currentReview }) {
  const errors = []
  const announced = new Set(priorPreview.slots.map((slot) => slot.event_id))
  for (const slot of currentReview.slots) {
    if (!announced.has(slot.event_id)) errors.push(`後來呢事件 ${slot.event_id} 未在前一週五集「每週台股大小事」預告`)
  }
  if (currentReview.window.start <= priorReview.window.end) {
    errors.push(`後來呢事件窗 ${currentReview.window.start} 與前集截至 ${priorReview.window.end} 重疊`)
  }
  const priorHeadlines = new Set(priorReview.slots.map((slot) => slot.headline))
  for (const slot of currentReview.slots) {
    if (priorHeadlines.has(slot.headline)) errors.push(`後來呢重複前集卡標題：${slot.headline}`)
  }
  return errors
}

// checkWeeklyTaiwanWatch 唯一讀 registry 的地方；匯出給上一個週五的行為 witness 直接測（Codex R13 H1）。
export function priorFridayReviewLineage(podcastDir, episode, currentReview) {
  const registry = JSON.parse(fs.readFileSync(path.join(podcastDir, 'episode-registry.json'), 'utf8'))
  const current = registry.episodes?.[`ep${episode}`]
  if (!current?.air_date || current.slot_type !== 'fri') throw new Error('registry 缺本集週五播出日')
  const { prior, ambiguous } = resolvePriorFriday(registry.episodes, { airDate: current.air_date, episode: current.episode })
  if (ambiguous) throw new Error(ambiguousPriorFridayMessage(ambiguous))
  if (!prior) throw new Error('registry 找不到前一週五集')
  const priorDir = path.join(podcastDir, prior.episodeArg)
  const priorPreview = JSON.parse(fs.readFileSync(path.join(priorDir, '每週台股大小事', 'editorial.json'), 'utf8'))
  const priorReview = JSON.parse(fs.readFileSync(path.join(priorDir, '上週大小事開獎', 'editorial.json'), 'utf8'))
  return eventReviewLineageErrors({ priorPreview, priorReview, currentReview })
}

function checkWeeklyTaiwanWatchProfile({ podcastDir, episodeArg, slot, runCardLint, requireApproval = true }, profile) {
  const match = String(episodeArg ?? '').match(/^ep([1-9]\d*)$/i)
  if (!match) return { applicable: true, errors: ['episode 必須是 ep<正整數>'], lines: [] }
  if (!['fri', 'wed'].includes(slot)) return { applicable: true, errors: ['slot 必須 fri 或 wed'], lines: [] }
  const episode = Number(match[1])
  const episodeLabel = `EP${episode}`
  const epDir = path.join(podcastDir, `ep${episode}`)
  const manifestPath = path.join(epDir, 'deliverables.json')
  const roleName = profile.artifactRole
  let roleConfig
  try {
    roleConfig = dynamicManifestConfig(podcastDir, slot, roleName)
  } catch (error) {
    return { applicable: true, errors: [error.message], lines: [] }
  }
  if (slot === 'fri' && !roleConfig) {
    return { applicable: true, errors: [`episode-types fri 缺 dynamic_manifest_artifacts.${roleName}`], lines: [] }
  }
  const requiredSince = roleConfig?.since_episode ?? Number.POSITIVE_INFINITY
  const required = episode >= requiredSince && slot === 'fri'
  const errors = []
  const lines = []
  let manifest = null

  if (fs.existsSync(manifestPath)) {
    try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) } catch (error) {
      return { applicable: true, errors: [`deliverables.json 不是合法 JSON：${error.message}`], lines }
    }
  }
  const declared = Object.hasOwn(manifest?.artifacts ?? {}, roleName)
  if (!required && !declared) {
    return {
      applicable: false,
      errors: [],
      lines: [`不適用：${episodeLabel} ${slot} 未要求且 manifest 未宣告 ${roleName}`],
    }
  }
  if (!manifest) {
    return { applicable: true, errors: [`${episodeLabel} ${slot} 缺 deliverables.json，無法宣告 ${roleName}`], lines }
  }
  if (manifest.schema_version !== 1) errors.push('deliverables.json schema_version 必須是 1')
  if (manifest.episode !== episode) errors.push(`deliverables.json episode 必須是 ${episode}`)
  if (manifest.slot !== slot) errors.push(`deliverables.json slot 必須是 ${slot}`)
  if (!declared) {
    errors.push(`${episodeLabel} 起週五集必須宣告 artifacts.${roleName}，刪 role 不能跳過本關`)
    return { applicable: true, errors, lines }
  }

  const declaredDescriptor = manifest.artifacts[roleName]
  if (declaredDescriptor?.status === 'planned') {
    const expectedPlanned = {
      status: 'planned',
      scope_id: roleName,
      since_episode: requiredSince,
    }
    if (JSON.stringify(declaredDescriptor) !== JSON.stringify(expectedPlanned)) {
      errors.push(`${roleName} planned placeholder 必須 exact ${JSON.stringify(expectedPlanned)}`)
      return { applicable: true, errors, lines }
    }
    if (requireApproval) {
      errors.push(`${roleName} 仍是 planned；錄前合法，但 final release 必須換成完整 descriptor`)
    } else {
      lines.push(`${roleName} planned：錄前合法，release 尚未完成`)
    }
    return { applicable: true, errors, lines }
  }
  let descriptor = declaredDescriptor
  let declaredRoles
  if (sameKeys(declaredDescriptor, ['feed', 'calendar', 'editorial', 'card_data', 'html', 'cards'])) {
    declaredRoles = Object.keys(declaredDescriptor.cards ?? {})
  } else if (
    profile.scopeId === 'weekly_taiwan_watch' && episodeLabel === 'EP46' &&
    sameKeys(declaredDescriptor, ['cover', 'lead_event', 'event_2', 'event_3', 'event_4_close', 'source_html'])
  ) {
    declaredRoles = ['cover', 'lead-event', 'event-2', 'event-3', 'event-4-close']
    const normalized = expectedDescriptor(episodeLabel, declaredRoles, profile)
    const legacyExpected = {
      cover: normalized.cards.cover,
      lead_event: normalized.cards['lead-event'],
      event_2: normalized.cards['event-2'],
      event_3: normalized.cards['event-3'],
      event_4_close: normalized.cards['event-4-close'],
      source_html: normalized.html,
    }
    for (const [key, value] of Object.entries(legacyExpected)) {
      if (declaredDescriptor[key] !== value) errors.push(`${key} 固定路徑必須是 ${value}`)
    }
    if (errors.length) return { applicable: true, errors, lines }
    descriptor = normalized
  } else {
    errors.push(`${roleName} 只能有 feed/calendar/editorial/card_data/html/cards 六個欄位`)
    return { applicable: true, errors, lines }
  }
  if (declaredRoles.length < 4 || declaredRoles.length > 9 || declaredRoles[0] !== 'cover') {
    errors.push('cards role 必須以 cover 開頭，且總數介於 4 至 9')
    return { applicable: true, errors, lines }
  }
  const expected = expectedDescriptor(episodeLabel, declaredRoles, profile)
  for (const key of ['feed', 'calendar', 'editorial', 'card_data', 'html']) {
    if (descriptor[key] !== expected[key]) errors.push(`${key} 固定路徑必須是 ${expected[key]}`)
  }
  for (const role of declaredRoles) {
    if (descriptor.cards[role] !== expected.cards[role]) {
      errors.push(`card role ${role} 固定路徑必須是 ${expected.cards[role]}`)
    }
  }
  if (errors.length) return { applicable: true, errors, lines }

  const files = {
    feed: safeFile(epDir, descriptor.feed, 'calendar-feed', errors),
    calendar: safeFile(epDir, descriptor.calendar, 'calendar', errors),
    editorial: safeFile(epDir, descriptor.editorial, 'editorial', errors),
    cardData: safeFile(epDir, descriptor.card_data, 'card-data', errors),
    html: safeFile(epDir, descriptor.html, 'HTML', errors),
    cards: declaredRoles.map((role) => safeFile(epDir, descriptor.cards[role], `PNG ${role}`, errors)),
  }
  if (errors.length) return { applicable: true, errors, lines }

  const expectedPngNames = files.cards.map((file) => path.basename(file)).sort()
  const actualPngNames = fs.readdirSync(path.dirname(files.html))
    .filter((name) => name.toLowerCase().endsWith('.png'))
    .sort()
  if (
    actualPngNames.length !== expectedPngNames.length ||
    actualPngNames.some((name, index) => name !== expectedPngNames[index])
  ) {
    const missing = expectedPngNames.filter((name) => !actualPngNames.includes(name))
    const extra = actualPngNames.filter((name) => !expectedPngNames.includes(name))
    errors.push(`同系列 PNG 必須 exact equality；缺少=${missing.join('、') || '無'}；額外=${extra.join('、') || '無'}`)
    return { applicable: true, errors, lines }
  }

  let input
  let cardData
  try {
    input = loadWeeklyTaiwanWatch(path.dirname(files.calendar))
    assertWeeklyTaiwanWatchEpisode(input, episodeLabel)
    const inputProfile = seriesProfileFromEditorial(input.editorial)
    if (inputProfile.scopeId !== profile.scopeId) {
      throw new Error(`editorial scope_id 必須 ${profile.scopeId}，目前 ${inputProfile.scopeId}`)
    }
    if (profile.scopeId === 'weekly_event_review' && episode >= 54) {
      const lineageErrors = priorFridayReviewLineage(podcastDir, episode, input.editorial)
      if (lineageErrors.length) throw new Error(lineageErrors.join('；'))
    }
    const rebuilt = buildWeeklyTaiwanWatch(input, { requireApproval })
    const rebuiltRoles = seriesRolesFromCards(rebuilt.cards)
    if (rebuiltRoles.join('|') !== declaredRoles.join('|')) {
      throw new Error(`manifest cards role 與 card-data 不一致：${rebuiltRoles.join('、')}`)
    }
    const raw = fs.readFileSync(files.cardData, 'utf8')
    cardData = JSON.parse(raw)
    assert.deepStrictEqual(cardData, rebuilt, 'card-data 與 feed + calendar + editorial 重算不一致')
    if (raw !== serializeJson(rebuilt)) throw new Error('card-data 不是 canonical 序列化')
    const actualHtml = fs.readFileSync(files.html, 'utf8')
    const watermark = '<div class="cover-watermark" data-decor aria-hidden="true">韭菜之聲</div>'
    const watermarkCount = actualHtml.split(watermark).length - 1
    if (watermarkCount !== 1) {
      throw new Error(`封面必須恰好一個 cover-watermark，目前 ${watermarkCount} 個`)
    }
    const expectedHtml = renderWeeklyTaiwanWatchHtml(rebuilt, { reviewStatus: input.editorial.review.status })
    if (actualHtml !== expectedHtml) {
      throw new Error('HTML 與 card-data 及目前 editorial review 狀態重算不一致')
    }
    assertWeeklyTaiwanWatchVisualLock(actualHtml)
  } catch (error) {
    errors.push(error.message)
    return { applicable: true, errors, lines }
  }

  const pngHashes = files.cards.map((file) => sha256(fs.readFileSync(file)))
  if (new Set(pngHashes).size !== declaredRoles.length) errors.push('各張 PNG bytes 不得重複')
  for (const [index, file] of files.cards.entries()) {
    const buffer = fs.readFileSync(file)
    const pngSignature = buffer.length >= 24 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    const ihdr = buffer.length >= 24 && buffer.subarray(12, 16).toString('ascii') === 'IHDR'
    if (!pngSignature || !ihdr) {
      errors.push(`PNG ${declaredRoles[index]} 不是有效 PNG header`)
      continue
    }
    const width = buffer.readUInt32BE(16)
    const height = buffer.readUInt32BE(20)
    if (width !== 1080 || height !== 1080) {
      errors.push(`PNG ${declaredRoles[index]} 尺寸 ${width}x${height}，必須 1080x1080`)
    }
  }

  const lint = runCardLint(files.html)
  if (!lint.ok) errors.push(`card profile lint 失敗：${lint.message}`)
  if (!errors.length) {
    lines.push(`${profile.seriesName}｜1/${declaredRoles.length} 封面｜${cardData.cover.date_range}｜${cardData.cover.headline}`)
    for (const card of cardData.cards) {
      lines.push(`${profile.seriesName}｜${card.index}/${declaredRoles.length} ${card.date_label}｜${card.time_label ?? card.uncertainty ?? '日期事件'}｜${card.title}`)
    }
  }
  return { applicable: true, errors, lines }
}

export function checkWeeklyTaiwanWatch(args) {
  const profiles = [seriesProfile('weekly_taiwan_watch'), seriesProfile('weekly_event_review')]
  const results = profiles.map((profile) => checkWeeklyTaiwanWatchProfile(args, profile))
  const applicable = results.filter((result) => result.applicable)
  return {
    applicable: applicable.length > 0,
    seriesCount: applicable.length,
    errors: applicable.flatMap((result) => result.errors),
    lines: (applicable.length ? applicable : results).flatMap((result) => result.lines),
  }
}
