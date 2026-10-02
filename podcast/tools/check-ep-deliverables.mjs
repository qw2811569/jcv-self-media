#!/usr/bin/env node
// EP 交付物完整性 gate（2026-07-23 立·EP39 教訓：缺件連過三輪複驗，因為沒人驗「該有什麼」）
// 用法：node tools/check-ep-deliverables.mjs <epDir> --slot wed|fri
// EP40 起由 deliverables.json 以角色指向檔案，避免靠檔名猜；舊集維持 legacy 相容。
// 本檔只驗存在性與可機械判定的硬結構。語意、數據與視覺仍須跑 handoff-gate 的其餘關卡。
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  assertLegacySegmentProjection,
  assertManifestMatchesContract,
  legacySegmentProjectionForType,
  loadEpisodeContract,
} from './lib/episode-contract.mjs'

const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url))
const PODCAST_DIR = path.dirname(TOOLS_DIR)

const args = process.argv.slice(2)
const epDirArg = args[0]
let slot = null
let argsValid = true
for (let i = 1; i < args.length; i += 1) {
  if (args[i] === '--slot' && i + 1 < args.length) slot = args[++i]
  else argsValid = false
}
if (!argsValid || !epDirArg || !['wed', 'fri'].includes(slot)) {
  console.error('用法：node tools/check-ep-deliverables.mjs <epDir> --slot wed|fri')
  process.exit(2)
}

const fails = []
const ok = (msg) => console.log(`  ✓ ${msg}`)
const bad = (msg) => fails.push(msg)
const epDir = path.resolve(epDirArg)

if (!existsSync(epDir)) {
  console.error(`epDir 不存在：${epDirArg}`)
  process.exit(1)
}

let epStat
try {
  epStat = statSync(epDir)
} catch (error) {
  console.error(`epDir 無法讀取：${error.message}`)
  process.exit(1)
}
if (!epStat.isDirectory()) {
  console.error(`epDir 不是目錄：${epDirArg}`)
  process.exit(1)
}

const epMatch = path.basename(epDir).match(/^ep(\d+)$/i)
if (!epMatch) {
  console.error(`epDir basename 必須是 ep<N>：${path.basename(epDir)}`)
  process.exit(1)
}
const episode = Number(epMatch[1])
const episodeLabel = `EP${episode}`
const manifestRequired = episode >= 40
// 集型權威＝排定時段（§-1b）；奇偶只作異常警報。偏離正常節奏時，manifest 必須留下完整 exception，不能只改 slot 降級 gate。
const expectedSlot = episode % 2 === 0 ? 'fri' : 'wed'
const paritySuspect = manifestRequired && slot !== expectedSlot

let rootReal
try {
  rootReal = realpathSync(epDir)
} catch (error) {
  console.error(`epDir realpath 失敗：${error.message}`)
  process.exit(1)
}

const usedArtifactPaths = new Map()
const usedImageHashes = new Map()
const resolvedArtifacts = new Set()

function insideRoot(targetReal) {
  return targetReal === rootReal || targetReal.startsWith(`${rootReal}${path.sep}`)
}

function resolveArtifact(role, relativePath, { allowDuplicate = false } = {}) {
  if (typeof relativePath !== 'string' || !relativePath.trim()) {
    bad(`${role} 缺路徑（deliverables.json 必須填非空相對路徑）`)
    return null
  }
  if (path.isAbsolute(relativePath)) {
    bad(`${role} 必須是 ep 目錄內的相對路徑，不得用絕對路徑：${relativePath}`)
    return null
  }
  const normalized = path.normalize(relativePath)
  if (/^(?:friday_carousel|weekly_taiwan_watch|weekly_event_review|weekly_scorecard|sector_board)(?:\.|（|$)/u.test(role)
      && normalized.split(path.sep).slice(0, -1).includes('sources')) {
    bad(`${role} 公開圖卡不得放在 sources 原始證據目錄：${relativePath}`)
    return null
  }
  if (normalized === '..' || normalized.startsWith(`..${path.sep}`)) {
    bad(`${role} 路徑逃到 ep 目錄外：${relativePath}`)
    return null
  }
  const target = path.resolve(epDir, normalized)
  if (!target.startsWith(`${epDir}${path.sep}`)) {
    bad(`${role} 路徑逃到 ep 目錄外：${relativePath}`)
    return null
  }
  if (!existsSync(target)) {
    bad(`${role} 指向的檔案不存在：${relativePath}`)
    return null
  }

  let targetReal
  let targetStat
  try {
    targetReal = realpathSync(target)
    targetStat = statSync(target)
  } catch (error) {
    bad(`${role} 無法讀取：${relativePath}（${error.message}）`)
    return null
  }
  if (!insideRoot(targetReal)) {
    bad(`${role} 經 symlink 逃到 ep 目錄外：${relativePath}`)
    return null
  }
  if (!targetStat.isFile()) {
    bad(`${role} 不是一般檔案：${relativePath}`)
    return null
  }
  if (targetStat.size === 0) {
    bad(`${role} 是空檔：${relativePath}`)
    return null
  }
  if (!allowDuplicate && usedArtifactPaths.has(targetReal)) {
    bad(`${role} 與 ${usedArtifactPaths.get(targetReal)} 重複指向同一檔案：${relativePath}`)
    return null
  }
  if (!allowDuplicate) usedArtifactPaths.set(targetReal, role)
  resolvedArtifacts.add(targetReal)
  return { role, relativePath: normalized, target, targetReal, size: targetStat.size }
}

function readText(record) {
  if (!record) return null
  try {
    return readFileSync(record.target, 'utf8')
  } catch (error) {
    bad(`${record.role} 不是可讀 UTF-8 文字：${record.relativePath}（${error.message}）`)
    return null
  }
}

function parseJson(record) {
  const text = readText(record)
  if (text === null) return null
  try {
    const value = JSON.parse(text)
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      bad(`${record.role} JSON 根節點必須是 object：${record.relativePath}`)
      return null
    }
    return value
  } catch (error) {
    bad(`${record.role} JSON 解析失敗：${record.relativePath}（${error.message}）`)
    return null
  }
}

function stripNonPublicMarkdown(text) {
  const withoutFrontmatter = text.replace(
    /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/,
    ''
  )
  const withoutIgnoredBlocks = withoutFrontmatter
    .replace(/<!--\s*lint-ignore-start\s*-->[\s\S]*?<!--\s*lint-ignore-end\s*-->/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
  const kept = []
  let fence = null
  for (const line of withoutIgnoredBlocks.split(/\r?\n/)) {
    const marker = line.match(/^\s*(```+|~~~+)/)?.[1]?.slice(0, 3) ?? null
    if (marker) {
      if (fence === null) fence = marker
      else if (fence === marker) fence = null
      continue
    }
    if (fence === null) kept.push(line)
  }
  return kept.join('\n')
}

function normalizedEpisode(value) {
  if (Number.isInteger(value)) return value
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(?:EP)?(\d+)$/i)
  return match ? Number(match[1]) : null
}

function validIsoDate(value) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(String(value ?? ''))) return false
  const parsed = new Date(`${value}T12:00:00+08:00`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function validateWeeklyScorecardBinding(record) {
  if (!record) return
  const match = path.basename(record.relativePath).match(
    new RegExp(`^${episodeLabel}-每週對帳單-(20\\d{2}-\\d{2}-\\d{2})\\.jpg$`)
  )
  const windowEnd = match?.[1]
  if (!validIsoDate(windowEnd)) {
    bad(`weekly_scorecard 檔名缺合法 window.end：${record.relativePath}`)
    return
  }
  const dataRecord = resolveArtifact(
    'weekly_scorecard canonical data',
    `weekly-scorecard-${windowEnd}-data.json`,
    { allowDuplicate: true },
  )
  const data = parseJson(dataRecord)
  if (!data) return
  if (normalizedEpisode(data.episode) !== episode) {
    bad(`weekly_scorecard data episode 必須是 ${episodeLabel}，實為 ${String(data.episode)}`)
  }
  if (data.window?.end !== windowEnd) {
    bad(
      `weekly_scorecard 檔名日期 ${windowEnd} 必須等於 canonical data window.end，` +
      `實為 ${String(data.window?.end)}`
    )
    return
  }
  ok(`對帳單檔名日期已綁 canonical window.end=${windowEnd}`)
}

function validateSectorBoardBinding(record) {
  if (!record) return
  const match = path.basename(record.relativePath).match(
    new RegExp(`^${episodeLabel}-本週族群榜-(20\\d{2}-\\d{2}-\\d{2})\\.jpg$`)
  )
  const asOf = match?.[1]
  if (!validIsoDate(asOf)) {
    bad(`sector_board 檔名缺合法 window.as_of：${record.relativePath}`)
    return
  }
  const sourceRecord = resolveArtifact('sector_board canonical data', 'sector-board.json', {
    allowDuplicate: true,
  })
  const source = parseJson(sourceRecord)
  if (!source) return
  if (normalizedEpisode(source.episode) !== episode) {
    bad(`sector_board data episode 必須是 ${episodeLabel}，實為 ${String(source.episode)}`)
  }
  if (source.window?.as_of !== asOf) {
    bad(
      `sector_board 檔名日期 ${asOf} 必須等於 canonical data window.as_of，` +
      `實為 ${String(source.window?.as_of)}`
    )
    return
  }
  ok(`本週族群榜檔名日期已綁 canonical window.as_of=${asOf}`)
}

function validateImage(record) {
  if (!record) return false
  const ext = path.extname(record.relativePath).toLowerCase()
  if (!['.png', '.jpg', '.jpeg'].includes(ext)) {
    bad(`${record.role} 必須是 PNG/JPEG 圖片：${record.relativePath}`)
    return false
  }
  if (record.size < 10 * 1024) {
    bad(`${record.role} 圖片小於 10KB，疑似 placeholder：${record.relativePath}`)
    return false
  }
  let bytes
  try {
    bytes = readFileSync(record.target)
  } catch (error) {
    bad(`${record.role} 圖片無法讀取：${record.relativePath}（${error.message}）`)
    return false
  }
  const isPng =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if ((ext === '.png' && !isPng) || (['.jpg', '.jpeg'].includes(ext) && !isJpeg)) {
    bad(`${record.role} 副檔名與圖片 signature 不符：${record.relativePath}`)
    return false
  }
  const hash = createHash('sha256').update(bytes).digest('hex')
  if (usedImageHashes.has(hash)) {
    bad(`${record.role} 與 ${usedImageHashes.get(hash)} 圖片內容完全相同，疑似複製同卡冒充多角色`)
    return false
  }
  usedImageHashes.set(hash, record.role)
  return true
}

function requireEpisodeToken(text, role) {
  if (manifestRequired && text !== null && !new RegExp(`\\bEP\\s*${episode}\\b`, 'i').test(text)) {
    bad(`${role} 內找不到 ${episodeLabel}，疑似搬到錯集`)
  }
}

function validateDraft(text) {
  if (text === null) return
  const publicText = stripNonPublicMarkdown(text)
  if (!publicText.trim()) {
    bad('draft 是空白稿')
    return
  }
  requireEpisodeToken(publicText, 'draft')

  const disclaimers = (publicText.match(/非投資建議|不是投資建議/g) || []).length
  if (episode >= 55) {
    if (/非投資建議|不是投資建議|不構成投資建議/u.test(publicText)) bad('draft 口播不放免責聲明，免責保留於 Podcast 節目描述')
    else ok('draft 口播無免責聲明；title 描述另驗')
  } else if (disclaimers !== 1) bad(`draft 免責（非投資建議/不是投資建議）須恰 1 次，實為 ${disclaimers}`)
  else ok('draft 免責一次')

  const publicLines = publicText.split(/\r?\n/)
  const nonEmptyLines = publicLines.map((line) => line.trim()).filter(Boolean)
  if (episode < 55 && disclaimers === 1 && !nonEmptyLines.at(-2)?.match(/非投資建議|不是投資建議/)) {
    bad('draft 唯一免責須放在固定收尾的前一個公開非空行')
  }
  // EP55 起固定招呼語改「大家好」，「各位好」已被 2026-09-12 本人裁示列為拒用詞
  // （見 cowork-style.mjs COWORK_STYLE_FIRST_EPISODE / owner-rejected-phrase）；
  // EP54 與更早已錄稿仍用「各位好」，不回改。
  const fixedGreeting = episode >= 55
    ? '大家好，歡迎收聽韭菜之聲，我是奎叔。'
    : '各位好，歡迎收聽韭菜之聲，我是奎叔。'
  if (!nonEmptyLines.includes(fixedGreeting)) {
    bad(`draft 缺固定開場詞（須為「${fixedGreeting}」）`)
  } else ok('draft 固定開場詞')

  const nextDay = slot === 'wed' ? '五' : '三'
  // EP55+ follows voice-lexicon-奎叔.md G4's owner-approved fixed outro;
  // nextDay still comes from slot, not a reviewer's alternative phrasing.
  const nextWeek = episode >= 55 ? '(?:下禮拜|(?:下)?星期)' : '(?:下)?星期'
  const outro = new RegExp(
    `^韭菜之聲[，,]\\s*祝大家買進就漲停[，,]\\s*賣出就跌停[。.]?\\s*我是奎叔[，,]\\s*${nextWeek}${nextDay}見[。.]?$`
  )
  if (!nonEmptyLines.length || !outro.test(nonEmptyLines.at(-1))) {
    bad(`draft 固定收尾必須是最後公開行，且 ${slot} 集須說「${episode >= 55 ? '下禮拜' : '星期'}${nextDay}見」`)
  } else ok('draft 固定收尾詞與下集星期正確')

  const segmentPositions = ['第一段', '第二段', '第三段'].map((label) =>
    publicLines.reduce((hits, line, index) => {
      if (/^#{1,3}\s+/.test(line) && line.includes(label)) hits.push(index)
      return hits
    }, [])
  )
  const segmentsValid =
    segmentPositions.every((hits) => hits.length === 1) &&
    segmentPositions[0][0] < segmentPositions[1][0] &&
    segmentPositions[1][0] < segmentPositions[2][0]
  if (!segmentsValid) {
    bad(
      `draft 固定三段 heading 須各恰 1 次且依第一段→第二段→第三段排序（實為 ${segmentPositions
        .map((hits) => hits.length)
        .join('/')}）`
    )
  } else ok('draft 固定三段 heading 齊且有序')

  // 三個標題存在＋有序，不代表那一段裝的是對的東西。EP44 把第一段寫成開獎、
  // 大盤週報整段漏掉，這關照樣綠。EP50+ 直接讀 canonical type；舊集才讀
  // manifest 的 legacy projection，避免新 manifest 再維護 shadow contract。
  const segContract = episode >= 50 ? canonicalSegmentContract : manifest?.segment_contract
  let segViolations = 0
  if (Array.isArray(segContract) && segContract.length && segmentsValid) {
    for (const rule of segContract) {
      const idx = segmentPositions[rule.n - 1]?.[0]
      const headingLine = idx == null ? '' : publicLines[idx]
      const hit = (rule.must_include || []).some((kw) => headingLine.includes(kw))
      if (!hit) {
        segViolations += 1
        bad(
          `draft 第${'一二三'[rule.n - 1]}段主題不符 ${slot} 契約：需含「${(rule.must_include || []).join('／')}」` +
            `（${rule.note}），實為「${headingLine.replace(/^#+\s*/, '').trim() || '（空）'}」`
        )
      }
    }
    // 這行以前是無條件呼叫——同一次 run 會先印「已逐段驗過」再列三段全錯（Codex retro §4 抓到）。
    // 綠燈只能在真的沒有違規時亮。
    if (!segViolations) ok('draft 三段主題已對集型契約逐段驗過')
  } else if (!segContract && manifestRequired) {
    bad('manifest 缺 segment_contract — 段落主題無人把關（從 tools/ep-deliverables.<slot>.template.json 補）')
  }

  const clipStart = /^##\s+🎬\s*短影片\s*#(\d+)｜.+｜\s*$/
  const clipEnd = /^##\s+這裡結束(?:（[^\n]*）)?\s*$/
  const clipNumbers = []
  let openClip = null
  let ends = 0
  let clipOrderBroken = false
  const shortClipNumbers = []
  const closeClip = () => {
    if (openClip === null) return
    const contentLength = openClip.content.join('\n').replace(/[\s#>*_`]/g, '').length
    if (contentLength < 20) shortClipNumbers.push(openClip.number)
    openClip = null
  }
  publicLines.forEach((line) => {
    const start = line.match(clipStart)
    if (start) {
      if (openClip !== null) {
        clipOrderBroken = true
        closeClip()
      }
      const number = Number(start[1])
      openClip = { number, content: [] }
      clipNumbers.push(number)
      return
    }
    if (clipEnd.test(line)) {
      if (openClip === null) clipOrderBroken = true
      else closeClip()
      ends += 1
      return
    }
    if (openClip !== null) openClip.content.push(line)
  })
  if (openClip !== null) {
    clipOrderBroken = true
    closeClip()
  }
  // 2026-07-31 用戶定案：短影音改成**錄完在逐字稿上標**，不在寫稿階段標。
  // 理由是寫稿時挑的段落沒重點——真正能獨立成片的是實際講出來的那一段，
  // 逐字稿有時間碼、剪輯直接照切，寫稿階段標等於憑空猜。
  // 所以 draft 允許 0 支；有標就仍要 2-4 支且編號連續成對（避免標一半）。
  if (clipNumbers.length === 0) {
    ok('🎬 0 支（本階段不標；依 short-video-tagging.md 錄完在逐字稿標）')
  } else if (clipNumbers.length < 2 || clipNumbers.length > 4) {
    bad(`🎬 有標就須 2-4 支，實為 ${clipNumbers.length}`)
  } else ok(`🎬 ${clipNumbers.length} 支`)
  const expectedNumbers = clipNumbers.map((_, index) => index + 1)
  if (!clipNumbers.every((number, index) => number === expectedNumbers[index])) {
    bad(`🎬 編號須由 #1 連續且不得重複，實為 ${clipNumbers.join(',') || '無'}`)
  }
  if (shortClipNumbers.length) {
    bad(`🎬 段落須有至少 20 個非空白內容字元，過短：#${shortClipNumbers.join(', #')}`)
  }
  if (clipOrderBroken || clipNumbers.length !== ends) {
    bad(`🎬 起訖須逐支成對且有序（起點 ${clipNumbers.length}、終點 ${ends}）`)
  } else ok('🎬 起訖逐支成對且有序')
}

function validateTitle(text) {
  if (text === null) return
  const publicText = stripNonPublicMarkdown(text)
  if (!publicText.trim()) {
    bad('title-and-description 是空白檔')
    return
  }
  requireEpisodeToken(publicText, 'title-and-description')
  const lines = publicText.split(/\r?\n/).map((line) => line.trim())
  const titleHeading = lines.filter((line) => /^##\s+推薦標題\s*$/.test(line)).length
  let recommendedTitlePresent = false
  if (titleHeading === 1) {
    const headingIndex = lines.findIndex((line) => /^##\s+推薦標題\s*$/.test(line))
    const nextHeadingOffset = lines
      .slice(headingIndex + 1)
      .findIndex((line) => /^#{1,6}\s+/.test(line))
    const sectionEnd =
      nextHeadingOffset === -1 ? lines.length : headingIndex + 1 + nextHeadingOffset
    recommendedTitlePresent = lines
      .slice(headingIndex + 1, sectionEnd)
      .some((line) => line.replace(/^[>\-*\d.\s]+/, '').length >= 10)
  }
  const tagline = lines.filter((line) => /^用散戶視角[，,]與大戶座談[。.]?$/.test(line)).length
  const disclaimers = (publicText.match(/非投資建議/g) || []).length
  if (titleHeading !== 1) bad(`title 檔「## 推薦標題」節須恰 1 次，實為 ${titleHeading}`)
  else if (!recommendedTitlePresent) bad('title 檔「## 推薦標題」節下缺實際標題文字（≥10 字）')
  if (tagline !== 1) bad(`title 檔固定收尾行須恰 1 次，實為 ${tagline}`)
  if (disclaimers !== 1) bad(`title 檔免責「非投資建議」須恰 1 次，實為 ${disclaimers}`)
  if (titleHeading === 1 && recommendedTitlePresent && tagline === 1 && disclaimers === 1) {
    ok('title-and-description 結構齊')
  }
}

function validateSupportingText(text, role) {
  if (text === null) return
  const publicText = stripNonPublicMarkdown(text)
  const contentLength = publicText.replace(/[\s#>*_`-]/g, '').length
  if (contentLength < 100) bad(`${role} 實質內容不足 100 字元，實為 ${contentLength}`)
  else {
    requireEpisodeToken(publicText, role)
    ok(`${role} 在`)
  }
}

function findLegacyImage(keyword) {
  const candidates = readdirSync(epDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter(
      (name) =>
        name.includes(keyword) &&
        ['.png', '.jpg', '.jpeg'].includes(path.extname(name).toLowerCase())
    )
  if (candidates.length !== 1) {
    bad(`${keyword}卡圖片須恰 1 張，實為 ${candidates.length} 張（legacy root-only）`)
    return null
  }
  return resolveArtifact(`${keyword}卡`, candidates[0])
}

let manifest = null
let artifacts = null
let mode = 'legacy'
let canonicalSegmentContract = null
if (manifestRequired) {
  mode = 'manifest-v1'
  const manifestRecord = resolveArtifact('deliverables.json', 'deliverables.json', {
    allowDuplicate: true,
  })
  if (!manifestRecord) {
    bad(`${episodeLabel} 起強制使用 deliverables.json；缺 manifest 不得退回猜檔名模式`)
  } else {
    manifest = parseJson(manifestRecord)
    if (manifest) {
      if (manifest.schema_version !== 1) {
        bad(`deliverables.json schema_version 必須是 1，實為 ${String(manifest.schema_version)}`)
      }
      if (manifest.episode !== episode) {
        bad(`deliverables.json episode 必須是 ${episode}，實為 ${String(manifest.episode)}`)
      }
      if (manifest.slot !== slot) {
        bad(`deliverables.json slot 必須與 CLI 的 ${slot} 相同，實為 ${String(manifest.slot)}`)
      } else if (paritySuspect) {
        const exception = manifest.exception
        const stringFields = ['reason', 'original_slot', 'replaces', 'next_normal_slot']
        const exceptionValid =
          exception &&
          typeof exception === 'object' &&
          !Array.isArray(exception) &&
          stringFields.every(
            (field) => typeof exception[field] === 'string' && exception[field].trim()
          ) &&
          typeof exception.counts_as_episode === 'boolean'
        if (!exceptionValid) {
          bad(
            `${episodeLabel} 正常奇偶節奏為 ${expectedSlot}；改用 ${slot} 必須在 deliverables.json 填完整 exception（reason/original_slot/replaces/counts_as_episode/next_normal_slot）`
          )
        } else {
          ok(`集號奇偶與 slot 不符，但 manifest exception 完整（${expectedSlot}→${slot}）`)
        }
      }
      try {
        if (episode >= 50) {
          const contract = loadEpisodeContract({
            podcastDir: PODCAST_DIR,
            episodeArg: path.basename(epDir).toLowerCase(),
          })
          assertManifestMatchesContract(manifest, contract)
          assertLegacySegmentProjection(manifest, contract)
          canonicalSegmentContract = contract.legacySegmentProjection
        } else {
          const episodeTypes = JSON.parse(
            readFileSync(path.join(TOOLS_DIR, 'episode-types.json'), 'utf8')
          )
          assertLegacySegmentProjection(manifest, {
            legacySegmentProjection: legacySegmentProjectionForType(episodeTypes.types?.[slot]),
          })
        }
      } catch (error) {
        bad(
          episode >= 50
            ? `deliverables.json 與 canonical episode contract 漂移：${error.message}`
            : `deliverables.json segment_contract 與 canonical episode type 漂移：${error.message}`
        )
      }
      if (
        !manifest.artifacts ||
        typeof manifest.artifacts !== 'object' ||
        Array.isArray(manifest.artifacts)
      ) {
        bad('deliverables.json artifacts 必須是 object')
      } else artifacts = manifest.artifacts
    }
  }
} else {
  artifacts = {
    draft: 'draft.md',
    title_and_description: 'title-and-description.md',
    research: 'research.md',
    rundown: 'rundown.md',
    ...(slot === 'fri'
      ? { biaotai_scan: 'biaotai-scan.json', frozen_calls: 'frozen-calls.json' }
      : {}),
  }
}

if (artifacts) {
  const draftRecord = resolveArtifact('draft', artifacts.draft)
  const titleRecord = resolveArtifact('title-and-description', artifacts.title_and_description)
  const researchRecord = resolveArtifact('research', artifacts.research)
  const rundownRecord = resolveArtifact('rundown', artifacts.rundown)

  validateDraft(readText(draftRecord))
  validateTitle(readText(titleRecord))
  validateSupportingText(readText(researchRecord), 'research')
  validateSupportingText(readText(rundownRecord), 'rundown')

  if (slot === 'wed') {
    const scorecard = manifestRequired
      ? resolveArtifact('weekly_scorecard（每週對帳單）', artifacts.weekly_scorecard)
      : findLegacyImage('每週對帳單')
    const sectorBoard = manifestRequired
      ? resolveArtifact('sector_board（本週族群榜）', artifacts.sector_board)
      : findLegacyImage('本週族群榜')
    if (validateImage(scorecard)) ok('對帳單卡在且為有效圖片')
    if (validateImage(sectorBoard)) ok('族群榜卡在且為有效圖片')
    if (episode >= 50) {
      validateWeeklyScorecardBinding(scorecard)
      validateSectorBoardBinding(sectorBoard)
    }
  }

  if (slot === 'fri') {
    const scanRecord = resolveArtifact('biaotai_scan', artifacts.biaotai_scan)
    const frozenRecord = resolveArtifact('frozen_calls', artifacts.frozen_calls)
    const scan = parseJson(scanRecord)
    const frozen = parseJson(frozenRecord)
    if (scan) {
      const scanEpisode = normalizedEpisode(scan.metadata?.episode ?? scan.episode)
      if (scanEpisode !== episode) {
        bad(
          `biaotai_scan episode 必須是 ${episodeLabel}，實為 ${String(scan.metadata?.episode ?? scan.episode)}`
        )
      } else ok('biaotai-scan JSON 有效且集號一致')
    }
    if (frozen) {
      const frozenEpisode = normalizedEpisode(frozen.episode)
      if (frozenEpisode !== episode) {
        bad(`frozen_calls episode 必須是 ${episodeLabel}，實為 ${String(frozen.episode)}`)
      }
      if (!Array.isArray(frozen.groups) || frozen.groups.length === 0) {
        bad('frozen_calls groups 必須是非空陣列')
      }
      if (!Array.isArray(frozen.calls) || frozen.calls.length === 0) {
        bad('frozen_calls calls 必須是非空陣列')
      }
      if (
        frozenEpisode === episode &&
        Array.isArray(frozen.groups) &&
        frozen.groups.length > 0 &&
        Array.isArray(frozen.calls) &&
        frozen.calls.length > 0
      )
        ok('frozen-calls JSON 有效且 register 非空')
    }

    if (manifestRequired) {
      const carousel = artifacts.friday_carousel
      if (!carousel || typeof carousel !== 'object' || Array.isArray(carousel)) {
        bad('friday_carousel 必須是 object，含 cover/reveal/matrix/ranking 四角色')
      } else {
        const roles = [
          ['cover', '封面'],
          ['reveal', '上週開獎'],
          ['matrix', '籌碼矩陣'],
          ['ranking', '排行'],
        ]
        let validCards = 0
        roles.forEach(([role, zh]) => {
          const record = resolveArtifact(`friday_carousel.${role}（${zh}）`, carousel[role])
          if (validateImage(record)) validCards += 1
        })
        if (validCards === roles.length) ok('週五四卡封面／開獎／矩陣／排行皆為獨立有效圖片')
      }
    }
  }
}

if (fails.length) {
  console.error(fails.map((failure) => `  ✗ ${failure}`).join('\n'))
  console.error(
    `\nFAIL：缺件/硬結構違規 ${fails.length} 項（${episodeLabel}·slot=${slot}·mode=${mode}）——補齊前不得宣稱 final handoff 或發布成品`
  )
  process.exit(1)
}

console.log(
  `\nPASS：交付物硬結構齊（${episodeLabel}·slot=${slot}·mode=${mode}·artifacts=${resolvedArtifacts.size}）`
)
console.log('  NOTE：此 PASS 不涵蓋語意、數據口徑與視覺；仍須完成 handoff-gate B/C/D。')
