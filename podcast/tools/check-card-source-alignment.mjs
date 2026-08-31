#!/usr/bin/env node
// check-card-source-alignment.mjs — PNG／JPEG 必須綁到產生它的那一版資料（P0-4 §A）
//
// Codex R25 §P0-3 的判定：真正的 P0 不是「沒有共用 base」，是
// **未綁資料版本的公開卡圖仍可 release**。一支共用 base 若只截圖，一樣是假 gate。
//
// bind-recording 做不到這件事（R33 兩方一致）：它只 hash PNG bytes，
// 不知道那些 bytes 是從 sector-board.json@v1 還是 v2 render 的。
// 用錯資料 render 的 PNG，只要錄完沒人動它，--verify 永遠 PASS。
//
// 三層綁定：
//   source canonical hash   ← 資料源（sector-board.json／market-pack.json）
//   render fingerprint      ← renderer 版本、字型、profile（同資料不同 renderer 會出不同圖）
//   decoded output hash     ← **解碼後的像素**，不是 PNG／JPEG 檔案 bytes
//
// 為什麼用 decoded 而不是檔案 bytes（Codex R33 §A）：PNG 重壓縮會換 bytes 但畫面沒變。
// 用檔案 hash 會製造假警報，而誤擋跟漏擋一樣會讓人學會忽略 gate。
//
// 用法：
//   node tools/check-card-source-alignment.mjs ep42
//   node tools/check-card-source-alignment.mjs ep42 --record   # 產生／更新 receipt
//   node tools/check-card-source-alignment.mjs ep42 --reconcile-published \
//     --url <公開網址> --reviewed-by <複核者> --confirmed-by <版本確認者> --reason <原因>
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { inspectCardOutputApplicability } from './lib/card-output-applicability.mjs'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
if (!epArg) { console.error('用法：node tools/check-card-source-alignment.mjs ep42 [--record]'); process.exit(2) }
if (!/^ep[1-9]\d*$/u.test(epArg)) {
  console.error('episode 必須是 canonical lowercase basename（例如 ep50）；拒絕路徑、uppercase、leading zero 與 dot alias')
  process.exit(2)
}
const episodeNumber = Number.parseInt(epArg.slice(2), 10)
const strictReceiptSchema = Number.isInteger(episodeNumber) && episodeNumber >= 50
const epDir = path.join(podcastDir, epArg)
if (!fs.existsSync(epDir)) { console.error(`找不到 ${epArg}/`); process.exit(2) }
const canonicalPodcastDir = fs.realpathSync(podcastDir)
const canonicalEpDir = fs.realpathSync(epDir)
if (path.dirname(canonicalEpDir) !== canonicalPodcastDir || path.basename(canonicalEpDir) !== epArg) {
  console.error('episode 目錄必須是 podcastDir 的 direct canonical child，拒絕 symlink／alias')
  process.exit(2)
}
const record = process.argv.includes('--record')
const reconcilePublished = process.argv.includes('--reconcile-published')
const arg = (name) => {
  const index = process.argv.indexOf(name)
  const value = index === -1 ? null : process.argv[index + 1]
  return value && !value.startsWith('--') ? value : null
}
const args = (name) => process.argv.flatMap((value, index, values) => (
  value === name && values[index + 1] && !values[index + 1].startsWith('--')
    ? [values[index + 1]]
    : []
))
const fontRebaseline = process.argv.includes('--font-rebaseline')
const rendererRebaseline = process.argv.includes('--renderer-rebaseline')
if (process.argv.includes('--recover-legacy-font-bootstrap')) {
  console.error('❌ --recover-legacy-font-bootstrap 已永久停用；不得繞過 malformed receipt guard')
  process.exit(2)
}
if (record && reconcilePublished) {
  console.error('❌ --record 與 --reconcile-published 不得同時使用')
  process.exit(2)
}
if (rendererRebaseline && (!record || reconcilePublished)) {
  console.error('❌ --renderer-rebaseline 只能搭配 --record 使用；不得用於 retrospective reconciliation')
  process.exit(2)
}
if (args('--review-evidence').length && !rendererRebaseline) {
  console.error('❌ --review-evidence 只能搭配 --record --renderer-rebaseline 使用')
  process.exit(2)
}
if (fontRebaseline && !record && !reconcilePublished) {
  console.error('❌ --font-rebaseline 只能搭配 --record 或 --reconcile-published 使用')
  process.exit(2)
}
// Audit 欄位要能被人眼辨識。Unicode White_Space、format/control characters 都不能
// 單獨冒充 reason／reviewer；寫入前也用同一 canonical form，避免 receipt 留下隱形身份。
const canonicalVisibleAuditText = (value) => String(value ?? '')
  .normalize('NFKC')
  .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
  .replace(/[\p{Cf}\p{Cc}\u115F\u1160\u3164\uFFA0]/gu, '')
  .replace(/\p{White_Space}+/gu, ' ')
  .trim()
const hasVisibleAuditIdentity = (value) => /[\p{L}\p{N}]/u.test(canonicalVisibleAuditText(value))
const isCanonicalVisibleAuditText = (value) => (
  typeof value === 'string' &&
  value === canonicalVisibleAuditText(value) &&
  hasVisibleAuditIdentity(value)
)
const fontRebaselineReason = canonicalVisibleAuditText(arg('--reason'))
const fontRebaselineReviewer = canonicalVisibleAuditText(arg('--reviewed-by'))
const rendererRebaselineReason = canonicalVisibleAuditText(arg('--reason'))
const rendererReviewEvidenceRels = args('--review-evidence')
if (fontRebaseline) {
  const missing = [
    ['--reason', fontRebaselineReason],
    ['--reviewed-by', fontRebaselineReviewer],
  ].filter(([, value]) => !hasVisibleAuditIdentity(value)).map(([flag]) => flag)
  if (missing.length) {
    console.error(`❌ --font-rebaseline 缺必要參數：${missing.join('、')}`)
    process.exit(2)
  }
}
if (rendererRebaseline && !hasVisibleAuditIdentity(rendererRebaselineReason)) {
  console.error('❌ --renderer-rebaseline 缺必要參數：--reason')
  process.exit(2)
}
const receiptPath = path.join(epDir, 'card-render-receipt.json')

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const canonicalJsonValue = (value) => {
  if (Array.isArray(value)) return value.map(canonicalJsonValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalJsonValue(value[key])]))
  }
  return value
}
const canonicalJson = (value) => JSON.stringify(canonicalJsonValue(value))
const canonicalValueSha = (value) => sha(Buffer.from(canonicalJson(value)))

// 資料源：這集有哪些 canonical artifact
const SOURCES = [
  'deliverables.json',
  'sector-board.json',
  'market-pack.json',
  'published-calls.json',
  'biaotai-scan.json',
  'tdcc-large-holder-evidence.json',
  'correction-display-decisions.json',
  ...fs.readdirSync(epDir).filter((name) => /^weekly-scorecard-\d{4}-\d{2}-\d{2}-data\.json$/.test(name)),
]
const sources = {}
for (const s of SOURCES) {
  const p = path.join(epDir, s)
  if (fs.existsSync(p)) sources[s] = sha(fs.readFileSync(p))
}
// 系列型卡（一系列一子夾）的資料源放在子夾裡，root 固定清單掃不到。
// 掃不到的後果不是少一行 metadata，是 receipt 記成「資料源 0 份」——
// 那就退化回只 hash 像素，正是本檔開頭說的那個 P0（用錯資料 render 的圖照樣 release）。
// 所以遞迴收子夾的 card-data.json，key 用相對路徑避免多系列撞名。
{
  const walk = (d, prefix = '') => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) walk(path.join(d, e.name), rel)
      else if (e.name === 'card-data.json' && prefix) sources[rel] = sha(fs.readFileSync(path.join(d, e.name)))
    }
  }
  walk(epDir)
}

let population
try {
  population = inspectCardOutputApplicability(epDir, { receiptNames: ['card-render-receipt.json'] })
} catch (error) {
  console.error(`REFUSE: card artifact discovery 失敗：${error.message}`)
  process.exit(2)
}
if (population.errors.length) {
  for (const error of population.errors) console.error(`❌ ${error}`)
  console.error('FAIL: 無法判定卡圖資料綁定是否適用')
  process.exit(1)
}

// 卡 HTML 是 render 的輸入。只驗像素的話，改 HTML 沒重 render 時卡圖與原始檔不同步、gate 照樣過。
// 舊 receipt 沒有這個欄位就跳過比對（新增鍵不該讓既有 receipt 失效 — ep40 的 shared 指紋
// 從 2 項擴到 6 項就是這樣變成誤報的）。
const collectTemplates = () => {
  return Object.fromEntries(population.htmlFiles.map(({ rel, abs }) => [rel, sha(fs.readFileSync(abs))]))
}

// render fingerprint：同一份資料換 renderer／字型會出不同圖，那不是 drift 是版本
const artifactPaths = (value) => {
  if (typeof value === 'string') return [value]
  if (value && typeof value === 'object') return Object.values(value).flatMap(artifactPaths)
  return []
}
const rolesForCards = (cardRels) => {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(epDir, 'deliverables.json'), 'utf8'))
    const wanted = new Set(cardRels)
    return Object.entries(manifest.artifacts ?? {})
      .filter(([, value]) => artifactPaths(value).some((rel) => wanted.has(rel)))
      .map(([role]) => role)
  } catch { return [] }
}

const cardRoleProjection = (cardRels) => {
  const wanted = new Set(cardRels)
  const assignments = new Map(cardRels.map((rel) => [rel, new Set()]))
  const errors = []
  let manifest
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(epDir, 'deliverables.json'), 'utf8'))
  } catch (error) {
    return { mapping: {}, errors: [`deliverables.json 無法建立 card→role mapping：${error.message}`] }
  }
  for (const [role, value] of Object.entries(manifest.artifacts ?? {})) {
    for (const rel of artifactPaths(value)) {
      if (wanted.has(rel)) assignments.get(rel).add(role)
    }
  }
  const mapping = {}
  for (const rel of [...assignments.keys()].sort()) {
    const roles = [...assignments.get(rel)].sort()
    if (roles.length !== 1) {
      errors.push(`${rel} 必須恰好對應一個 deliverables role，實際 ${roles.length} 個${roles.length ? `：${roles.join('、')}` : ''}`)
    } else mapping[rel] = roles[0]
  }
  return { mapping, errors }
}

const sharedDependencyPaths = (fingerprint) => [...new Set(
  (fingerprint?.shared ?? []).map((item) => String(item).split(':')[0]),
)].sort()

const WEEKLY_TAIWAN_WATCH_RENDER_FILES = Object.freeze([
  'tools/collect-weekly-taiwan-watch-calendar.mjs',
  'tools/build-weekly-taiwan-watch.mjs',
  'tools/render-weekly-taiwan-watch.mjs',
  'tools/lib/weekly-taiwan-watch.mjs',
  'tools/lib/weekly-taiwan-watch-render.mjs',
])
const COMMON_RENDER_FILES = Object.freeze([
  'tools/render-card.mjs',
  'tools/lib/card-render.mjs',
  'tools/lib/episode-artifacts.mjs',
])
const RENDER_FILES_BY_ROLE = Object.freeze({
  friday_carousel: Object.freeze([
    // EP48 friday carousel 的主要 renderer 仍在 episode-local shot.mjs；
    // displayStockName 會改公開股票名稱，必須跟著像素 provenance 綁定。
    'tools/lib/stock-display-name.mjs',
  ]),
  weekly_taiwan_watch: WEEKLY_TAIWAN_WATCH_RENDER_FILES,
  weekly_event_review: WEEKLY_TAIWAN_WATCH_RENDER_FILES,
  weekly_scorecard: Object.freeze([
    'tools/gen-weekly-scorecard.mjs',
    'tools/lib/scorecard-render.mjs',
    'tools/lib/scorecard-sources.mjs',
    'tools/lib/correction-display-decisions.mjs',
  ]),
  sector_board: Object.freeze([
    'tools/gen-sector-card.mjs',
    'tools/lib/sector-card-window.mjs',
  ]),
})

const cssUnescape = (value) => value.replace(/\\(?:([0-9a-f]{1,6})[\t\n\f\r ]?|([^\n\r\f0-9a-f]))/giu, (_, hex, escaped) => (
  hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : escaped
))

const collectLocalFontFiles = () => {
  const fontFiles = new Map()
  const stylePattern = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/giu
  const fontFacePattern = /@font-face\s*\{([\s\S]*?)\}/giu
  const urlPattern = /url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^)]*?))\s*\)/giu

  for (const { rel, abs } of population.htmlFiles) {
    const html = fs.readFileSync(abs, 'utf8')
    for (const styleMatch of html.matchAll(stylePattern)) {
      // CSS comments are not declarations. Remove them before looking for @font-face,
      // otherwise a commented-out local font would become a fake render dependency.
      const css = styleMatch[1].replace(/\/\*[\s\S]*?\*\//gu, '')
      for (const faceMatch of css.matchAll(fontFacePattern)) {
        for (const urlMatch of faceMatch[1].matchAll(urlPattern)) {
          const raw = cssUnescape(String(urlMatch[1] ?? urlMatch[2] ?? urlMatch[3] ?? '').trim())
          if (!/^file:/iu.test(raw)) continue
          let url
          let fontPath
          try {
            url = new URL(raw).href
            fontPath = path.resolve(fileURLToPath(url))
            try { fontPath = fs.realpathSync(fontPath) } catch { /* resolved path remains fail-closed below */ }
          } catch (error) {
            throw new Error(`${rel} 的 @font-face file URL 無法解析：${raw}（${error.message}）`)
          }
          if (!fs.existsSync(fontPath) || !fs.statSync(fontPath).isFile()) {
            throw new Error(`${rel} 的 @font-face 字型檔不存在或不是檔案：${fontPath}`)
          }
          const prior = fontFiles.get(url) ?? {
            url,
            path: fontPath,
            sha256: sha(fs.readFileSync(fontPath)),
            declared_in: [],
          }
          prior.declared_in.push(rel)
          fontFiles.set(url, prior)
        }
      }
    }
  }

  return [...fontFiles.values()]
    .map((entry) => ({ ...entry, declared_in: [...new Set(entry.declared_in)].sort() }))
    .sort((a, b) => a.url.localeCompare(b.url))
}

const renderFingerprint = (activeRoles = []) => {
  // **只收會影響 render 出來的畫面的東西。**
  // QA checker 不影響畫面——把它算進指紋的話，改檢查程式就會讓所有卡的綁定失效，
  // 那是誤報（實測踩過：新增 card-qa-base.mjs 後 EP40 的 receipt 立刻失效）。
  // 沒有 manifest／角色對不上時 fail-safe：維持舊版把所有共用 renderer 都綁住。
  const roleFiles = activeRoles.length
    ? activeRoles.flatMap((role) => RENDER_FILES_BY_ROLE[role] ?? Object.values(RENDER_FILES_BY_ROLE).flat())
    : Object.values(RENDER_FILES_BY_ROLE).flat()
  const parts = []
  for (const f of [...new Set([...COMMON_RENDER_FILES, ...roleFiles])]) {
    const p = path.join(podcastDir, f)
    parts.push(`${f}:${fs.existsSync(p) ? sha(fs.readFileSync(p)).slice(0, 16) : 'absent'}`)
  }
  // episode-local renderer（現況每集一支，收斂後應消失）
  const local = []
  const walk = (d, prefix = '') => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name), prefix ? `${prefix}/${e.name}` : e.name)
      // render.mjs 也要收：系列型卡的 renderer 叫 render.mjs 不叫 shot.mjs，
      // 漏收等於改 renderer 不會讓綁定失效，那是指紋的漏洞不是省事。
      else if (/^(shot|render|gen-.*card)\.mjs$/.test(e.name)) local.push(`${prefix ? `${prefix}/` : ''}${e.name}:${sha(fs.readFileSync(path.join(d, e.name))).slice(0, 16)}`)
    }
  }
  walk(epDir)
  return { shared: parts, episode_local: local.sort(), font_files: collectLocalFontFiles() }
}

const fingerprintEntryMap = (entries) => new Map((Array.isArray(entries) ? entries : []).map((entry) => {
  const text = String(entry)
  const split = text.lastIndexOf(':')
  return [split > 0 ? text.slice(0, split) : '', text]
}))
const canonicalRendererProjection = (fingerprint) => ({
  shared: [...(fingerprint?.shared ?? [])].map(String).sort(),
  episode_local: [...(fingerprint?.episode_local ?? [])].map(String).sort(),
})
const sameRendererProjection = (left, right) => (
  canonicalJson(canonicalRendererProjection(left)) === canonicalJson(canonicalRendererProjection(right))
)
const rendererPathSetsEqual = (before, after) => {
  for (const key of ['shared', 'episode_local']) {
    const beforeMap = fingerprintEntryMap(before?.[key])
    const afterMap = fingerprintEntryMap(after?.[key])
    const beforePaths = [...beforeMap.keys()].sort()
    const afterPaths = [...afterMap.keys()].sort()
    if (canonicalJson(beforePaths) !== canonicalJson(afterPaths)) return false
    if (beforePaths.some((dependencyPath) => (
      beforeMap.get(dependencyPath)?.endsWith(':absent') !== afterMap.get(dependencyPath)?.endsWith(':absent')
    ))) return false
  }
  return true
}
const rendererProjectionErrors = (projection, label) => {
  const errors = []
  const expectedKeys = ['episode_local', 'shared']
  if (!projection || typeof projection !== 'object' || Array.isArray(projection)) return [`${label} 必須是 object`]
  if (canonicalJson(Object.keys(projection).sort()) !== canonicalJson(expectedKeys)) {
    errors.push(`${label} 欄位不是 closed schema`)
  }
  for (const key of expectedKeys) {
    const entries = projection[key]
    if (!Array.isArray(entries)) {
      errors.push(`${label}.${key} 必須是 array`)
      continue
    }
    const paths = new Set()
    for (const [index, entry] of entries.entries()) {
      const match = String(entry).match(/^(.+):(?:[a-f0-9]{16}|absent)$/u)
      if (!match) {
        errors.push(`${label}.${key}[${index}] 必須是 path:16hex 或 path:absent`)
        continue
      }
      if (paths.has(match[1])) errors.push(`${label}.${key} dependency path 不得重複：${match[1]}`)
      paths.add(match[1])
    }
    if (canonicalJson(entries) !== canonicalJson([...entries].sort())) errors.push(`${label}.${key} 必須 canonical sort`)
  }
  return errors
}
const changedRendererPaths = (beforeEntries, afterEntries) => {
  const before = fingerprintEntryMap(beforeEntries)
  const after = fingerprintEntryMap(afterEntries)
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((dependencyPath) => before.get(dependencyPath) !== after.get(dependencyPath))
    .sort()
}
const affectedRendererRoles = (before, after, cardRoles) => {
  const activeRoles = [...new Set(Object.values(cardRoles))].sort()
  const affected = new Set()
  const errors = []
  for (const dependencyPath of changedRendererPaths(before.shared, after.shared)) {
    const roles = COMMON_RENDER_FILES.includes(dependencyPath)
      ? activeRoles
      : activeRoles.filter((role) => (RENDER_FILES_BY_ROLE[role] ?? []).includes(dependencyPath))
    if (!roles.length) errors.push(`shared renderer ${dependencyPath} 無法 exact 對應 affected role`)
    for (const role of roles) affected.add(role)
  }
  for (const dependencyPath of changedRendererPaths(before.episode_local, after.episode_local)) {
    const scopeDir = path.posix.dirname(dependencyPath)
    const roles = [...new Set(Object.entries(cardRoles)
      .filter(([cardRel]) => path.posix.dirname(cardRel) === scopeDir)
      .map(([, role]) => role))]
    if (!roles.length) errors.push(`episode-local renderer ${dependencyPath} 無法 exact 對應 affected role`)
    for (const role of roles) affected.add(role)
  }
  return { affectedRoles: [...affected].sort(), errors }
}

const insidePath = (root, target) => {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))
}
const exactKeys = (value, keys) => (
  value && typeof value === 'object' && !Array.isArray(value) &&
  canonicalJson(Object.keys(value).sort()) === canonicalJson([...keys].sort())
)
const rendererReviewerFamily = (reviewer) => {
  const normalized = canonicalVisibleAuditText(reviewer).toLowerCase()
  const hits = [
    ['openai/codex', /(?:^|[^a-z0-9])codex(?:$|[^a-z0-9])/u],
    ['anthropic/claude', /(?:^|[^a-z0-9])claude(?:$|[^a-z0-9])/u],
  ].filter(([, pattern]) => pattern.test(normalized))
  return hits.length === 1 ? hits[0][0] : null
}
const rendererReviewMarkers = (text, label) => {
  const marker = (name) => {
    const matches = [...String(text).matchAll(new RegExp(`^${name}:\\s*(.+?)\\s*$`, 'gmu'))]
    if (matches.length !== 1) throw new Error(`${label} 的 ${name} 必須恰好一筆`)
    return matches[0][1]
  }
  const schema = marker('RENDERER_REBASELINE_REVIEW')
  const reviewer = canonicalVisibleAuditText(marker('REVIEWER'))
  const subjectSha256 = marker('REVIEW_SUBJECT_SHA256')
  const decision = marker('DECISION')
  if (schema !== 'v1') throw new Error(`${label} review schema 必須是 v1`)
  if (!isCanonicalVisibleAuditText(reviewer)) throw new Error(`${label} REVIEWER 必須是 canonical visible identity`)
  const family = rendererReviewerFamily(reviewer)
  if (!family) throw new Error(`${label} REVIEWER 必須唯一對應 Codex 或 Claude provider family`)
  if (!/^[a-f0-9]{64}$/u.test(subjectSha256)) throw new Error(`${label} REVIEW_SUBJECT_SHA256 格式錯誤`)
  if (decision !== 'PASS') throw new Error(`${label} DECISION 必須是 PASS`)
  return { reviewer, family, subjectSha256 }
}
const rendererReviewEvidence = (rel, expectedSubjectSha256, label = '--review-evidence') => {
  if (typeof rel !== 'string' || !/^reviews\/[A-Za-z0-9._-]+\.md$/u.test(rel) || path.posix.normalize(rel) !== rel) {
    throw new Error(`${label} 必須是 episode-local reviews/<file>.md canonical path`)
  }
  const abs = path.join(epDir, ...rel.split('/'))
  const stat = fs.lstatSync(abs)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${label} 不得是 symlink 或非一般檔案：${rel}`)
  if (stat.nlink !== 1) throw new Error(`${label} 不得是 hardlink：${rel}`)
  const real = fs.realpathSync(abs)
  if (!insidePath(canonicalEpDir, real)) throw new Error(`${label} 不得逃出 episode 目錄：${rel}`)
  const bytes = fs.readFileSync(real)
  const markers = rendererReviewMarkers(bytes.toString('utf8'), label)
  if (markers.subjectSha256 !== expectedSubjectSha256) {
    throw new Error(`${label} REVIEW_SUBJECT_SHA256 沒有 exact bind current renderer subject`)
  }
  return {
    rel,
    sha256: sha(bytes),
    reviewer: markers.reviewer,
    family: markers.family,
    _inode: `${stat.dev}:${stat.ino}`,
  }
}

// decoded 像素 hash：解到 **RGBA 原始位元組**再 hash。
//
// 第一版用 `sips` 轉 TIFF 再 hash 檔案——那是錯的，因為 TIFF 容器含 metadata
// （色彩描述檔、解析度），無損來回轉之後 hash 照樣變。實測 png→tiff→png：
//   TIFF 檔案 hash：不同 ❌（假警報）
//   PIL RGBA 純像素：相同 ✅
// 名字叫 decoded 但驗的是容器，就是 Codex 警告的那種假警報來源。
const decodedHash = (file) => {
  try {
    const size = execFileSync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', file],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim()
    const rgba = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
      { maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    return { hash: sha(rgba), size, method: 'ffmpeg_rgba_pixels' }
  } catch { /* 沒有 ffmpeg／ffprobe 再試 Pillow */ }

  const py = `
from PIL import Image
import hashlib,sys
im=Image.open(sys.argv[1]).convert('RGBA')
print(hashlib.sha256(im.tobytes()).hexdigest())
print(f'{im.size[0]}x{im.size[1]}')
`
  try {
    const out = execFileSync(
      'python3',
      ['-c', py, file],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim().split('\n')
    return { hash: out[0], size: out[1], method: 'rgba_pixels' }
  } catch (e) {
    // 沒有 PIL 就退回檔案 hash，**並明說退化了**——不得假裝驗的是像素
    return { hash: sha(fs.readFileSync(file)), method: 'file_bytes_fallback' }
  }
}

const cards = population.imageFiles
if (!cards.length) {
  if (population.signals.length) {
    console.error(`❌ ${epArg} 的 rendered card population 是 0，但獨立適用性證據非空：`)
    for (const signal of population.signals) console.error(`   ${signal}`)
    console.error('FAIL: 應存在的卡圖已缺失；空 image 集合不能自行證明「資料綁定不適用」')
    process.exit(1)
  }
  console.log(`${epArg} 沒有卡圖 — 資料綁定不適用`)
  process.exit(0)
}

const nowStamp = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei',
  dateStyle: 'short',
  timeStyle: 'medium',
}).format(new Date())

// `--record` 是把同一批 source／renderer／pixels 寫成 receipt，不是把新的字型集合
// 重新宣布成可信。既有 receipt 之後，path／SHA／URL／宣告來源任一改變都必須留下
// rebaseline audit；只有真正首次 record 沒有 before baseline，才可直接建立。
const canonicalFontPath = (fontPath) => {
  const resolved = path.resolve(String(fontPath ?? ''))
  try { return fs.realpathSync(resolved) } catch { return resolved }
}

const canonicalFontFileSet = (fontFiles) => (Array.isArray(fontFiles) ? fontFiles : [])
  .map((entry) => ({
    url: String(entry?.url ?? ''),
    path: canonicalFontPath(entry?.path),
    sha256: String(entry?.sha256 ?? ''),
    declared_in: Array.isArray(entry?.declared_in)
      ? [...new Set(entry.declared_in.map((value) => String(value)))].sort()
      : [],
  }))
  .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))

const canonicalFontSetChanged = (priorReceipt, after) => {
  if (!priorReceipt) return false
  const before = priorReceipt.render_fingerprint?.font_files ?? []
  return JSON.stringify(canonicalFontFileSet(before)) !== JSON.stringify(canonicalFontFileSet(after))
}

const sameCanonicalFonts = (left, right) => (
  JSON.stringify(canonicalFontFileSet(left)) === JSON.stringify(canonicalFontFileSet(right))
)

const canonicalFontArrayErrors = (value, label) => {
  if (!Array.isArray(value)) return [`${label} 必須是 array`]
  const errors = []
  for (const [index, entry] of value.entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${label}[${index}] 必須是 object`)
      continue
    }
    const keys = Object.keys(entry).sort()
    const expectedKeys = ['declared_in', 'path', 'sha256', 'url']
    if (JSON.stringify(keys) !== JSON.stringify(expectedKeys)) errors.push(`${label}[${index}] 欄位不是 closed schema`)
    if (!/^file:/u.test(String(entry.url ?? ''))) errors.push(`${label}[${index}].url 必須是 file URL`)
    if (!path.isAbsolute(String(entry.path ?? ''))) errors.push(`${label}[${index}].path 必須是 absolute canonical path`)
    if (!/^[a-f0-9]{64}$/u.test(String(entry.sha256 ?? ''))) errors.push(`${label}[${index}].sha256 格式錯誤`)
    if (!Array.isArray(entry.declared_in) || !entry.declared_in.length) errors.push(`${label}[${index}].declared_in 必須非空`)
  }
  if (!errors.length && JSON.stringify(value) !== JSON.stringify(canonicalFontFileSet(value))) {
    errors.push(`${label} 必須使用 canonical path／排序／宣告來源`)
  }
  return errors
}

const rendererAuditSubjectErrors = (entry, label) => {
  const errors = []
  const subject = entry?.subject
  const subjectKeys = ['affected_roles', 'after', 'before', 'current_state', 'episode', 'gate_receipts', 'schema']
  if (!exactKeys(subject, subjectKeys)) return [`${label}.subject 欄位不是 closed schema`]
  if (subject.schema !== 'renderer-rebaseline-subject/v1') errors.push(`${label}.subject.schema 錯誤`)
  if (subject.episode !== epArg.toUpperCase()) errors.push(`${label}.subject.episode 必須是 ${epArg.toUpperCase()}`)
  errors.push(...rendererProjectionErrors(subject.before, `${label}.subject.before`))
  errors.push(...rendererProjectionErrors(subject.after, `${label}.subject.after`))
  if (sameRendererProjection(subject.before, subject.after)) errors.push(`${label}.subject before/after 不得相等`)
  if (!rendererPathSetsEqual(subject.before, subject.after)) {
    errors.push(`${label}.subject renderer dependency path add/remove/rename 不得用 hash rebaseline 豁免`)
  }
  if (!Array.isArray(subject.affected_roles) || !subject.affected_roles.length ||
      canonicalJson(subject.affected_roles) !== canonicalJson([...new Set(subject.affected_roles)].sort()) ||
      subject.affected_roles.some((role) => typeof role !== 'string' || !role)) {
    errors.push(`${label}.subject.affected_roles 必須非空、唯一且 canonical sort`)
  }
  const stateKeys = ['card_roles_sha256', 'cards_sha256', 'source_hashes_sha256', 'template_hashes_sha256']
  if (!exactKeys(subject.current_state, stateKeys)) errors.push(`${label}.subject.current_state 欄位不是 closed schema`)
  else for (const key of stateKeys) {
    if (!/^[a-f0-9]{64}$/u.test(String(subject.current_state[key] ?? ''))) errors.push(`${label}.subject.current_state.${key} 格式錯誤`)
  }
  const gateKeys = ['card_process_receipt_sha256', 'visual_signoff_sha256']
  if (!exactKeys(subject.gate_receipts, gateKeys)) errors.push(`${label}.subject.gate_receipts 欄位不是 closed schema`)
  else for (const key of gateKeys) {
    if (!/^[a-f0-9]{64}$/u.test(String(subject.gate_receipts[key] ?? ''))) errors.push(`${label}.subject.gate_receipts.${key} 格式錯誤`)
  }
  const expectedSubjectSha = canonicalValueSha(subject)
  if (entry.subject_sha256 !== expectedSubjectSha) errors.push(`${label}.subject_sha256 沒有 exact bind subject`)
  if (!Array.isArray(entry.review_evidence) || entry.review_evidence.length !== 2) {
    errors.push(`${label}.review_evidence 必須恰好兩份`)
  } else {
    const validated = []
    for (const [index, evidence] of entry.review_evidence.entries()) {
      const evidenceLabel = `${label}.review_evidence[${index}]`
      if (!exactKeys(evidence, ['family', 'rel', 'reviewer', 'sha256'])) {
        errors.push(`${evidenceLabel} 欄位不是 closed schema`)
        continue
      }
      try {
        const current = rendererReviewEvidence(evidence.rel, expectedSubjectSha, evidenceLabel)
        const { _inode, ...descriptor } = current
        if (canonicalJson(evidence) !== canonicalJson(descriptor)) errors.push(`${evidenceLabel} 沒有 exact bind current review file`)
        validated.push({ ...descriptor, _inode })
      } catch (error) {
        errors.push(error.message)
      }
    }
    if (validated.length === 2) {
      if (new Set(validated.map((item) => item.rel)).size !== 2 ||
          new Set(validated.map((item) => item.sha256)).size !== 2 ||
          new Set(validated.map((item) => item._inode)).size !== 2) {
        errors.push(`${label}.review_evidence 必須是兩份不同檔案、inode 與內容`)
      }
      const families = validated.map((item) => item.family).sort()
      if (canonicalJson(families) !== canonicalJson(['anthropic/claude', 'openai/codex'])) {
        errors.push(`${label}.review_evidence 必須由 Codex 與 Claude 兩個 provider family 各一份`)
      }
    }
  }
  return errors
}

const auditHistoryErrors = (receipt, { required = false } = {}) => {
  if (!Object.hasOwn(receipt ?? {}, 'audit_history')) {
    return required ? ['receipt 缺明列 audit_history'] : []
  }
  const history = receipt.audit_history
  if (!Array.isArray(history)) return ['audit_history 必須是 array']
  const errors = []
  let previousFontAfter = null
  let previousRendererAfter = null
  for (const [index, entry] of history.entries()) {
    const label = `audit_history[${index}]`
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${label} 必須是 object`)
      continue
    }
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/u.test(String(entry.recorded_at ?? ''))) errors.push(`${label}.recorded_at 格式錯誤`)
    if (!isCanonicalVisibleAuditText(entry.reason)) errors.push(`${label}.reason 必須是 canonical visible Letter/Number text`)
    if (entry.action === 'font_files_rebaseline') {
      const expectedKeys = ['action', 'after', 'before', 'reason', 'recorded_at', 'reviewed_by']
      if (canonicalJson(Object.keys(entry).sort()) !== canonicalJson(expectedKeys)) errors.push(`${label} 欄位不是 closed schema`)
      if (!isCanonicalVisibleAuditText(entry.reviewed_by)) errors.push(`${label}.reviewed_by 必須是 canonical visible Letter/Number text`)
      errors.push(...canonicalFontArrayErrors(entry.before, `${label}.before`))
      errors.push(...canonicalFontArrayErrors(entry.after, `${label}.after`))
      if (Array.isArray(entry.before) && Array.isArray(entry.after) && sameCanonicalFonts(entry.before, entry.after)) {
        errors.push(`${label} before/after 不得相等`)
      }
      if (previousFontAfter && Array.isArray(entry.before) && !sameCanonicalFonts(previousFontAfter, entry.before)) {
        errors.push(`${label}.before 沒接上前一筆 after（font）`)
      }
      if (Array.isArray(entry.after)) previousFontAfter = entry.after
    } else if (entry.action === 'renderer_fingerprint_rebaseline') {
      const expectedKeys = ['action', 'reason', 'recorded_at', 'review_evidence', 'subject', 'subject_sha256']
      if (canonicalJson(Object.keys(entry).sort()) !== canonicalJson(expectedKeys)) errors.push(`${label} 欄位不是 closed schema`)
      errors.push(...rendererAuditSubjectErrors(entry, label))
      if (previousRendererAfter && !sameRendererProjection(previousRendererAfter, entry.subject?.before)) {
        errors.push(`${label}.subject.before 沒接上前一筆 renderer after`)
      }
      if (entry.subject?.after) previousRendererAfter = entry.subject.after
    } else {
      errors.push(`${label}.action 不支援：${String(entry.action)}`)
    }
  }
  const currentFonts = receipt?.render_fingerprint?.font_files ?? []
  errors.push(...canonicalFontArrayErrors(currentFonts, 'render_fingerprint.font_files'))
  if (previousFontAfter && !sameCanonicalFonts(previousFontAfter, currentFonts)) {
    errors.push('audit_history 最後一筆 font after 沒接到 current font_files')
  }
  const currentRenderer = canonicalRendererProjection(receipt?.render_fingerprint)
  if (previousRendererAfter && !sameRendererProjection(previousRendererAfter, currentRenderer)) {
    errors.push('audit_history 最後一筆 renderer after 沒接到 current render_fingerprint')
  }
  return errors
}

const historyTransitionErrors = (receipt, prior, label) => {
  if (!prior) return []
  const errors = []
  const currentHistory = Array.isArray(receipt?.audit_history) ? receipt.audit_history : []
  const priorHistory = Array.isArray(prior?.audit_history) ? prior.audit_history : []
  if (currentHistory.length < priorHistory.length ||
      canonicalJson(currentHistory.slice(0, priorHistory.length)) !== canonicalJson(priorHistory)) {
    errors.push(`${label} audit_history 不是 prior history 的完整 prefix 延伸`)
    return errors
  }
  const appended = currentHistory.slice(priorHistory.length)
  const priorFonts = prior?.render_fingerprint?.font_files ?? []
  const currentFonts = receipt?.render_fingerprint?.font_files ?? []
  const appendedFont = appended.filter((entry) => entry?.action === 'font_files_rebaseline')
  if (!sameCanonicalFonts(priorFonts, currentFonts)) {
    if (!appendedFont.length) errors.push(`${label} font set 改變但沒有 append font audit`)
    else {
      if (!sameCanonicalFonts(appendedFont[0].before, priorFonts)) errors.push(`${label} 第一筆新增 font audit.before 沒接到 prior font_files`)
      if (!sameCanonicalFonts(appendedFont.at(-1).after, currentFonts)) errors.push(`${label} 最後一筆新增 font audit.after 沒接到 current font_files`)
    }
  } else if (appendedFont.length) {
    errors.push(`${label} font set 未改變但 append 了 font audit`)
  }
  const priorRenderer = canonicalRendererProjection(prior?.render_fingerprint)
  const currentRenderer = canonicalRendererProjection(receipt?.render_fingerprint)
  const appendedRenderer = appended.filter((entry) => entry?.action === 'renderer_fingerprint_rebaseline')
  if (!sameRendererProjection(priorRenderer, currentRenderer)) {
    if (!appendedRenderer.length) errors.push(`${label} renderer fingerprint 改變但沒有 append renderer audit`)
    else {
      if (!sameRendererProjection(appendedRenderer[0].subject?.before, priorRenderer)) {
        errors.push(`${label} 第一筆新增 renderer audit.before 沒接到 prior render_fingerprint`)
      }
      if (!sameRendererProjection(appendedRenderer.at(-1).subject?.after, currentRenderer)) {
        errors.push(`${label} 最後一筆新增 renderer audit.after 沒接到 current render_fingerprint`)
      }
    }
  } else if (appendedRenderer.length) {
    errors.push(`${label} renderer fingerprint 未改變但 append 了 renderer audit`)
  }
  return errors
}

const sharedFingerprintErrors = (storedFingerprint, currentFingerprint, label = 'render_fingerprint', { allowHashDrift = false } = {}) => {
  const errors = []
  const stored = storedFingerprint?.shared
  const current = currentFingerprint?.shared
  if (!Array.isArray(stored)) return [`${label}.shared 必須是 array`]
  if (!Array.isArray(current)) return [`${label} current shared 必須是 array`]
  const toMap = (entries, side) => {
    const map = new Map()
    for (const item of entries) {
      const text = String(item)
      const split = text.lastIndexOf(':')
      const dependencyPath = split > 0 ? text.slice(0, split) : ''
      if (!dependencyPath || map.has(dependencyPath)) errors.push(`${label}.${side} shared dependency path 不得缺漏或重複：${dependencyPath || text}`)
      map.set(dependencyPath, text)
    }
    return map
  }
  const storedMap = toMap(stored, 'stored')
  const currentMap = toMap(current, 'current')
  const derivedPaths = [...storedMap.keys()].sort()
  if (JSON.stringify(storedFingerprint?.shared_dependency_paths) !== JSON.stringify(derivedPaths)) {
    errors.push(`${label}.shared 衍生 paths 必須 exact 等於 stored shared_dependency_paths`)
  }
  const pathSetChanged = storedMap.size !== currentMap.size || [...storedMap.keys()].some((key) => !currentMap.has(key))
  const hashChanged = [...storedMap].some(([key, value]) => currentMap.get(key) !== value)
  const presenceChanged = [...storedMap].some(([key, value]) => (
    value.endsWith(':absent') !== currentMap.get(key)?.endsWith(':absent')
  ))
  if (pathSetChanged || presenceChanged || (!allowHashDrift && hashChanged)) {
    errors.push(`${label}.shared expected/current map ${allowHashDrift ? 'size、key' : 'size、key、hash'} 必須 exact 相等`)
    if (presenceChanged) errors.push(`${label}.shared renderer 檔案不得在 rebaseline 中新增或刪除（present↔absent）`)
  }
  return errors
}

const episodeLocalFingerprintErrors = (storedFingerprint, currentFingerprint, label = 'render_fingerprint', { allowHashDrift = false } = {}) => {
  const errors = []
  const stored = storedFingerprint?.episode_local
  const current = currentFingerprint?.episode_local
  if (!Array.isArray(stored)) return [`${label}.episode_local 必須是 array`]
  if (!Array.isArray(current)) return [`${label} current episode_local 必須是 array`]
  const toMap = (entries, side) => {
    const map = new Map()
    for (const item of entries) {
      const text = String(item)
      const split = text.lastIndexOf(':')
      const dependencyPath = split > 0 ? text.slice(0, split) : ''
      if (!dependencyPath || map.has(dependencyPath)) {
        errors.push(`${label}.${side} episode_local dependency path 不得缺漏或重複：${dependencyPath || text}`)
      }
      map.set(dependencyPath, text)
    }
    return map
  }
  const storedMap = toMap(stored, 'stored')
  const currentMap = toMap(current, 'current')
  const pathSetChanged = storedMap.size !== currentMap.size || [...storedMap.keys()].some((key) => !currentMap.has(key))
  const hashChanged = [...storedMap].some(([key, value]) => currentMap.get(key) !== value)
  if (pathSetChanged || (!allowHashDrift && hashChanged)) {
    errors.push(`${label}.episode_local expected/current map ${allowHashDrift ? 'size、key' : 'size、key、hash'} 必須 exact 相等`)
  }
  return errors
}

const strictReceiptErrors = (receipt, currentCardRels, currentFingerprint, {
  headPrior = null,
  allowRendererHashDrift = false,
} = {}) => {
  const errors = []
  if (receipt?.schema_version !== 2) errors.push('EP50+ receipt.schema_version 必須是 2')
  errors.push(...auditHistoryErrors(receipt, { required: true }))
  const receiptCardRels = Array.isArray(receipt?.cards) ? receipt.cards.map((card) => card?.rel) : []
  if (new Set(receiptCardRels).size !== receiptCardRels.length ||
      JSON.stringify([...receiptCardRels].sort()) !== JSON.stringify([...currentCardRels].sort())) {
    errors.push('receipt cards 必須與 rendered card population exact 一對一且不得重複')
  }
  const projection = cardRoleProjection(currentCardRels)
  errors.push(...projection.errors)
  if (JSON.stringify(receipt?.card_roles) !== JSON.stringify(projection.mapping)) {
    errors.push('receipt.card_roles 與 current deliverables 的 card→role exact mapping 不一致')
  }
  const expectedPaths = sharedDependencyPaths(currentFingerprint)
  if (JSON.stringify(receipt?.render_fingerprint?.shared_dependency_paths) !== JSON.stringify(expectedPaths)) {
    errors.push('render_fingerprint.shared_dependency_paths 與 current exact shared dependency path set 不一致')
  }
  errors.push(...sharedFingerprintErrors(receipt?.render_fingerprint, currentFingerprint, 'render_fingerprint', {
    allowHashDrift: allowRendererHashDrift,
  }))
  errors.push(...episodeLocalFingerprintErrors(receipt?.render_fingerprint, currentFingerprint, 'render_fingerprint', {
    allowHashDrift: allowRendererHashDrift,
  }))
  if (headPrior && headPrior !== receipt) errors.push(...historyTransitionErrors(receipt, headPrior, 'git HEAD→working'))
  if (receipt?.binding_mode === 'retrospective_public_artifact_reconciliation') {
    if (!Array.isArray(receipt.superseded_receipts)) errors.push('retrospective receipt.superseded_receipts 必須是 array')
    else if (receipt.superseded_receipts.length) {
      const immediate = receipt.superseded_receipts.at(-1)?.receipt
      if (!immediate || typeof immediate !== 'object') errors.push('retrospective receipt 缺 immediate superseded prior receipt')
      else errors.push(...historyTransitionErrors(receipt, immediate, 'superseded immediate prior→current'))
    }
  }
  return errors
}

const strictReceiptFields = (fingerprint, cardRels) => {
  const projection = cardRoleProjection(cardRels)
  if (projection.errors.length) throw new Error(projection.errors.join('；'))
  return {
    schema_version: 2,
    card_roles: projection.mapping,
    render_fingerprint: {
      ...fingerprint,
      shared_dependency_paths: sharedDependencyPaths(fingerprint),
    },
  }
}

const strictPriorControlPlaneErrors = (prior, fingerprint, cardRels, { allowRendererHashDrift = false } = {}) => {
  if (prior?.schema_version !== 2) return []
  const errors = []
  const projection = cardRoleProjection(cardRels)
  errors.push(...projection.errors)
  if (JSON.stringify(prior.card_roles) !== JSON.stringify(projection.mapping)) {
    errors.push('prior card_roles 與 current card→role exact mapping 不一致；不得用 writer 洗掉 role remap')
  }
  const currentPaths = sharedDependencyPaths(fingerprint)
  if (JSON.stringify(prior.render_fingerprint?.shared_dependency_paths) !== JSON.stringify(currentPaths)) {
    errors.push('prior shared_dependency_paths 與 current exact path set 不一致；不得用 writer 洗掉 dependency drift')
  }
  errors.push(...sharedFingerprintErrors(prior.render_fingerprint, fingerprint, 'prior render_fingerprint', {
    allowHashDrift: allowRendererHashDrift,
  }))
  errors.push(...episodeLocalFingerprintErrors(prior.render_fingerprint, fingerprint, 'prior render_fingerprint', {
    allowHashDrift: allowRendererHashDrift,
  }))
  return errors
}

const parseReceiptText = (text, label) => {
  try {
    const receipt = JSON.parse(text)
    if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) throw new Error('必須是 JSON object')
    return receipt
  } catch (error) {
    throw new Error(`${label} 無法讀取（${error.message}）`)
  }
}

const readHeadReceipt = () => {
  let gitRoot
  try {
    gitRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: podcastDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch { return null }
  const rel = path.relative(gitRoot, receiptPath).split(path.sep).join('/')
  if (!rel || rel.startsWith('../')) return null
  let text
  try {
    text = execFileSync('git', ['show', `HEAD:${rel}`], {
      cwd: gitRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch { return null }
  return parseReceiptText(text, `git HEAD:${rel}`)
}

const readReceiptState = (operation) => {
  try {
    const working = fs.existsSync(receiptPath)
      ? parseReceiptText(fs.readFileSync(receiptPath, 'utf8'), 'working card-render-receipt.json')
      : null
    const head = readHeadReceipt()
    return { working, head, current: working ?? head }
  } catch (error) {
    console.error(`${operation} 中止：${error.message}`)
    console.error('  不得覆寫 malformed prior receipt 或用工作樹刪檔洗掉 git HEAD provenance。')
    process.exit(1)
  }
}

const rendererGateReceipt = (filename, label) => {
  const abs = path.join(epDir, filename)
  let stat
  try { stat = fs.lstatSync(abs) } catch { throw new Error(`${label} 缺 ${filename}`) }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${label} 的 ${filename} 必須是 episode-local 一般檔案`)
  const real = fs.realpathSync(abs)
  if (!insidePath(canonicalEpDir, real)) throw new Error(`${label} 的 ${filename} 不得逃出 episode 目錄`)
  return sha(fs.readFileSync(real))
}

const runRendererEvidenceGate = (scriptName, label) => {
  const script = path.join(podcastDir, 'tools', scriptName)
  if (!fs.existsSync(script)) throw new Error(`缺 ${scriptName}，無法證明 current ${label} PASS`)
  const result = execFileSync(process.execPath, [script, epArg], {
    cwd: podcastDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return result
}

const buildRendererRebaselineSubject = ({
  before,
  after,
  affectedRoles,
  currentSources,
  currentTemplates,
  currentCards,
  currentCardRoles,
  visualSignoffSha256,
  cardProcessReceiptSha256,
}) => ({
  schema: 'renderer-rebaseline-subject/v1',
  episode: epArg.toUpperCase(),
  before,
  after,
  affected_roles: affectedRoles,
  current_state: {
    source_hashes_sha256: canonicalValueSha(currentSources),
    template_hashes_sha256: canonicalValueSha(currentTemplates),
    cards_sha256: canonicalValueSha(currentCards),
    card_roles_sha256: canonicalValueSha(currentCardRoles),
  },
  gate_receipts: {
    visual_signoff_sha256: visualSignoffSha256,
    card_process_receipt_sha256: cardProcessReceiptSha256,
  },
})

// 已公開後才發現 source／receipt 落差時，禁止用普通 --record 冒充「這些 source 曾產生 PNG」。
// 這條路只證明：current HTML／PNG 與 issuance snapshot exact 相符，並把 current source state
// 記成後續 drift baseline；它明文不提供 source→PNG render provenance。
const verifyPublishedArtifactIdentity = () => {
  const snapPath = path.join(epDir, 'published-calls.json')
  if (!fs.existsSync(snapPath)) throw new Error('缺 published-calls.json，無法證明 current artifact 就是公開母體')
  const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'))
  const htmlPath = path.resolve(podcastDir, String(snap.card_source ?? ''))
  if (!snap.card_source || !fs.existsSync(htmlPath)) throw new Error('published-calls.card_source 不存在')
  const htmlHash = sha(fs.readFileSync(htmlPath))
  if (htmlHash !== snap.card_html_sha256) throw new Error('current HTML 與 published-calls.card_html_sha256 不一致')

  const assets = Array.isArray(snap.assets) ? snap.assets : []
  if (assets.length !== cards.length) throw new Error(`published-calls.assets=${assets.length}，current cards=${cards.length}`)
  const assetsByName = new Map()
  for (const asset of assets) {
    if (!asset?.file || assetsByName.has(asset.file)) throw new Error(`published-calls.assets 檔名缺漏或重複：${String(asset?.file)}`)
    assetsByName.set(asset.file, asset)
  }
  for (const card of cards) {
    const name = path.basename(card.rel)
    const asset = assetsByName.get(name)
    if (!asset) throw new Error(`published-calls.assets 缺 ${name}`)
    const bytes = fs.statSync(card.abs).size
    const fileHash = sha(fs.readFileSync(card.abs))
    if (fileHash !== asset.sha256 || bytes !== asset.bytes) {
      throw new Error(`${name} 與 published-calls.assets 的 sha256／bytes 不一致`)
    }
  }
  return {
    snapshot: 'ep44/published-calls.json'.replace('ep44', epArg),
    card_source: snap.card_source,
    card_html_sha256: snap.card_html_sha256,
    assets: assets.map((asset) => ({ file: asset.file, sha256: asset.sha256, bytes: asset.bytes })),
  }
}

if (reconcilePublished) {
  const url = String(arg('--url') ?? '').trim()
  const reviewedBy = canonicalVisibleAuditText(arg('--reviewed-by'))
  const confirmedBy = canonicalVisibleAuditText(arg('--confirmed-by'))
  const reason = canonicalVisibleAuditText(arg('--reason'))
  const missing = [
    ['--url', url, false],
    ['--reviewed-by', reviewedBy, true],
    ['--confirmed-by', confirmedBy, true],
    ['--reason', reason, true],
  ].filter(([, value, needsIdentity]) => (
    needsIdentity ? !/[\p{L}\p{N}]/u.test(value) : !value
  )).map(([flag]) => flag)
  if (missing.length) {
    console.error(`❌ --reconcile-published 缺必要參數：${missing.join('、')}`)
    process.exit(2)
  }

  let identity
  try {
    identity = verifyPublishedArtifactIdentity()
  } catch (error) {
    console.error(`RECONCILE 中止：${error.message}`)
    console.error('  current HTML／PNG 未與 issuance snapshot exact 對上，不得寫追認收據。')
    process.exit(1)
  }

  const receiptState = readReceiptState('RECONCILE')
  if (strictReceiptSchema && receiptState.head?.schema_version === 2 && receiptState.working && receiptState.working.schema_version !== 2) {
    console.error('RECONCILE 中止：git HEAD 是 schema2，但 working receipt 被降級；不得覆寫 provenance。')
    process.exit(1)
  }
  const prior = receiptState.current
  const priorAuditErrors = prior ? auditHistoryErrors(prior, { required: strictReceiptSchema && prior.schema_version === 2 }) : []
  if (strictReceiptSchema && receiptState.working?.schema_version === 2 && receiptState.head) {
    priorAuditErrors.push(...historyTransitionErrors(receiptState.working, receiptState.head, 'git HEAD→working prior'))
  }
  if (strictReceiptSchema && prior?.binding_mode === 'retrospective_public_artifact_reconciliation') {
    const immediate = Array.isArray(prior.superseded_receipts) ? prior.superseded_receipts.at(-1)?.receipt : null
    if (immediate) priorAuditErrors.push(...historyTransitionErrors(prior, immediate, 'superseded immediate prior→working prior'))
  }
  if (priorAuditErrors.length) {
    for (const error of priorAuditErrors) console.error(`❌ ${error}`)
    console.error('RECONCILE 中止：malformed prior receipt 不得被追認覆寫。')
    process.exit(1)
  }
  const fontPrior = strictReceiptSchema && receiptState.working?.schema_version !== 2 && receiptState.head
    ? receiptState.head
    : prior
  const fp = renderFingerprint(rolesForCards(cards.map((card) => card.rel)))
  const effectivePriorErrors = strictReceiptSchema && prior?.schema_version === 2
    ? strictReceiptErrors(prior, cards.map((card) => card.rel), fp, {
        headPrior: receiptState.working === prior ? receiptState.head : null,
      })
    : []
  if (effectivePriorErrors.length) {
    for (const error of effectivePriorErrors) console.error(`❌ ${error}`)
    console.error('RECONCILE 中止：effective prior 未通過完整 schema2 validation。')
    process.exit(1)
  }
  const priorControlErrors = strictReceiptSchema ? strictPriorControlPlaneErrors(prior, fp, cards.map((card) => card.rel)) : []
  if (priorControlErrors.length) {
    for (const error of priorControlErrors) console.error(`❌ ${error}`)
    console.error('RECONCILE 中止：prior control-plane drift 不得被新 receipt 覆寫。')
    process.exit(1)
  }
  const fontSetChanged = canonicalFontSetChanged(fontPrior, fp.font_files)
  if (fontSetChanged && !fontRebaseline) {
    console.error('RECONCILE 中止：既有 receipt 的 canonical @font-face file set 已改變。')
    console.error('  追認不能繞過 font provenance；複核後請加 --font-rebaseline 與具名 reason／reviewer。')
    process.exit(1)
  }
  if (fontRebaseline && !fontSetChanged) {
    console.error('RECONCILE 中止：canonical @font-face file set 沒有變更，無項目可供 font rebaseline。')
    process.exit(2)
  }
  const priorHistory = prior?.superseded_receipts ?? []
  const priorBody = prior ? Object.fromEntries(Object.entries(prior).filter(([key]) => key !== 'superseded_receipts')) : null
  const recordedAt = nowStamp()
  const auditHistory = Array.isArray(fontPrior?.audit_history) ? [...fontPrior.audit_history] : []
  if (fontSetChanged) {
    auditHistory.push({
      action: 'font_files_rebaseline',
      recorded_at: recordedAt,
      reason,
      reviewed_by: reviewedBy,
      before: fontPrior?.render_fingerprint?.font_files ?? [],
      after: fp.font_files,
    })
  }
  let strictFields = {}
  if (strictReceiptSchema) {
    try { strictFields = strictReceiptFields(fp, cards.map((card) => card.rel)) }
    catch (error) {
      console.error(`RECONCILE 中止：${error.message}`)
      process.exit(1)
    }
  }
  const receipt = {
    _purpose: '已公開 artifact 的追認綁定：以 issuance snapshot exact 綁 current HTML／PNG，再記錄 current source state 供後續 drift 檢查；不冒充 source→PNG 出圖 provenance。',
    _decoded_note: 'output hash 用解碼後的像素，不是檔案 bytes；另以 published-calls.assets 的檔案 sha256／bytes 鎖定公開 artifact identity。',
    ...strictFields,
    binding_mode: 'retrospective_public_artifact_reconciliation',
    episode: epArg.toUpperCase(),
    recorded_at: recordedAt,
    reconciliation: {
      no_rerender: true,
      provenance_claim: 'current sources and renderer are a post-publication drift baseline; this receipt does not claim they produced the published PNGs',
      publication_url: url,
      publication_url_status: 'user_claimed_no_live_readback',
      confirmed_by: confirmedBy,
      reviewed_by: reviewedBy,
      reason,
      artifact_identity: identity,
    },
    source_hashes: sources,
    template_hashes: collectTemplates(),
    render_fingerprint: strictFields.render_fingerprint ?? fp,
    cards: cards.map((card) => ({ rel: card.rel, ...decodedHash(card.abs) })),
    ...(strictReceiptSchema || auditHistory.length ? { audit_history: auditHistory } : {}),
    superseded_receipts: [
      ...priorHistory,
      ...(priorBody ? [{
        status: 'superseded',
        superseded_at: recordedAt,
        superseded_reason: '改採明列 no-rerender／no-provenance-claim 的已公開 artifact 追認模式。',
        receipt: priorBody,
      }] : []),
    ],
  }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  console.log(`RECONCILED: ${epArg.toUpperCase()} ${cards.length} 張已公開卡（未 rerender）`)
  console.log(`  issuance snapshot：HTML＋${identity.assets.length} 張 PNG byte identity exact`)
  console.log('  ⚠ 本收據不證明 current source／renderer 曾產生這些 PNG；只把它們記為後續 drift baseline。')
  process.exit(0)
}

if (record) {
  const fp = renderFingerprint(rolesForCards(cards.map((card) => card.rel)))
  // 零資料源不得留下 receipt。
  // 舊版是先寫檔、印 warning、再 exit 0——那份 receipt 只綁 renderer 與像素，
  // 綁不回任何資料版本，但它一旦落在磁碟上，後面的 verify 路徑就會把它當成
  // 「資料源已綁定」。用錯資料 render 的卡圖只要沒人動它就一直通過，
  // 正是本檔開頭那個 P0。exit code 擋得住流程，磁碟上的檔擋不住。
  if (!Object.keys(sources).length) {
    console.error(`RECORD 中止：${epArg.toUpperCase()} 找到 ${cards.length} 張卡，但資料源 0 份。`)
    console.error('  只綁 renderer 與像素的 receipt 證明不了「這張卡是用哪一版資料 render 的」，')
    console.error('  寫下去等於發一張假的綁定證明。系列型卡請在該系列子夾放 card-data.json。')
    process.exit(1)
  }

  const receiptState = readReceiptState('RECORD')
  if (strictReceiptSchema && receiptState.head?.schema_version === 2 && receiptState.working && receiptState.working.schema_version !== 2) {
    console.error('RECORD 中止：git HEAD 是 schema2，但 working receipt 被降級；不得覆寫 provenance。')
    process.exit(1)
  }
  if ([receiptState.working, receiptState.head].some((receipt) => receipt?.binding_mode === 'retrospective_public_artifact_reconciliation')) {
    console.error('RECORD 中止：既有 receipt 是 retrospective reconciliation；不得用普通 --record 降級 provenance。')
    console.error('  請沿用 --reconcile-published 路徑。')
    process.exit(1)
  }
  const currentPriorAuditErrors = receiptState.current
    ? auditHistoryErrors(receiptState.current, { required: strictReceiptSchema && receiptState.current.schema_version === 2 })
    : []
  if (strictReceiptSchema && receiptState.working?.schema_version === 2 && receiptState.head) {
    currentPriorAuditErrors.push(...historyTransitionErrors(receiptState.working, receiptState.head, 'git HEAD→working prior'))
  }
  if (currentPriorAuditErrors.length) {
    for (const error of currentPriorAuditErrors) console.error(`❌ ${error}`)
    console.error('RECORD 中止：malformed prior receipt 不得被普通 record 覆寫。')
    process.exit(1)
  }
  const prior = strictReceiptSchema && receiptState.working?.schema_version !== 2 && receiptState.head
    ? receiptState.head
    : receiptState.current
  if (rendererRebaseline && (!strictReceiptSchema || prior?.schema_version !== 2)) {
    console.error('RECORD 中止：--renderer-rebaseline 只接受 EP50+ 且必須已有 schema2 prior baseline。')
    process.exit(2)
  }
  const effectivePriorErrors = strictReceiptSchema && prior?.schema_version === 2
    ? strictReceiptErrors(prior, cards.map((card) => card.rel), fp, {
        headPrior: receiptState.working === prior ? receiptState.head : null,
        allowRendererHashDrift: rendererRebaseline,
      })
    : []
  if (effectivePriorErrors.length) {
    for (const error of effectivePriorErrors) console.error(`❌ ${error}`)
    console.error('RECORD 中止：effective prior 未通過完整 schema2 validation。')
    process.exit(1)
  }
  const priorControlErrors = strictReceiptSchema
    ? strictPriorControlPlaneErrors(receiptState.current, fp, cards.map((card) => card.rel), {
        allowRendererHashDrift: rendererRebaseline,
      })
    : []
  if (priorControlErrors.length) {
    for (const error of priorControlErrors) console.error(`❌ ${error}`)
    console.error('RECORD 中止：prior control-plane drift 不得被普通 record 覆寫。')
    process.exit(1)
  }
  const rendererBefore = canonicalRendererProjection(prior?.render_fingerprint)
  const rendererAfter = canonicalRendererProjection(fp)
  const rendererChanged = !sameRendererProjection(rendererBefore, rendererAfter)
  if (rendererRebaseline && !rendererChanged) {
    console.error('RECORD 中止：renderer fingerprint 沒有變更，無項目可供 renderer rebaseline。')
    process.exit(2)
  }
  const priorFontFiles = prior?.render_fingerprint?.font_files
  const fontSetChanged = canonicalFontSetChanged(prior, fp.font_files)
  if (fontSetChanged && !fontRebaseline) {
    console.error('RECORD 中止：既有 receipt 的 canonical @font-face file set 已改變。')
    console.error('  普通 --record 不得把新增、移除、換路徑、換 URL、換宣告來源或 SHA 漂移洗成新基準。')
    console.error(`  複核後請用：--record --font-rebaseline --reason <原因> --reviewed-by <複核者>`)
    process.exit(1)
  }
  if (fontRebaseline && !fontSetChanged) {
    console.error('RECORD 中止：canonical @font-face file set 沒有變更，無項目可供 font rebaseline。')
    console.error('  首次 record 或相同基準請直接使用 --record，不要留下假的 rebaseline audit。')
    process.exit(2)
  }

  const currentTemplates = collectTemplates()
  const currentCards = cards.map((card) => ({ rel: card.rel, ...decodedHash(card.abs) }))
  const currentRoleProjection = strictReceiptSchema
    ? cardRoleProjection(cards.map((card) => card.rel))
    : { mapping: {}, errors: [] }
  if (strictReceiptSchema && currentRoleProjection.errors.length) {
    for (const error of currentRoleProjection.errors) console.error(`❌ ${error}`)
    console.error('RECORD 中止：無法建立 exact current card_roles。')
    process.exit(1)
  }
  let rendererAudit = null
  if (rendererRebaseline) {
    const affected = affectedRendererRoles(rendererBefore, rendererAfter, currentRoleProjection.mapping)
    if (affected.errors.length || !affected.affectedRoles.length) {
      for (const error of affected.errors) console.error(`❌ ${error}`)
      console.error('RECORD 中止：renderer drift 無法 exact 對應受影響角色。')
      process.exit(1)
    }
    try {
      runRendererEvidenceGate('check-visual-signoff.mjs', 'visual signoff')
      runRendererEvidenceGate('check-card-process.mjs', 'card process')
    } catch (error) {
      const detail = String(error?.stderr ?? error?.message ?? error).trim()
      console.error(`RECORD 中止：current visual-signoff/card-process 未同時 PASS。${detail ? `\n${detail}` : ''}`)
      process.exit(1)
    }
    let visualSignoffSha256
    let cardProcessReceiptSha256
    try {
      visualSignoffSha256 = rendererGateReceipt('visual-signoff.json', 'renderer rebaseline')
      cardProcessReceiptSha256 = rendererGateReceipt('card-process-receipt.json', 'renderer rebaseline')
    } catch (error) {
      console.error(`RECORD 中止：${error.message}`)
      process.exit(1)
    }
    const subject = buildRendererRebaselineSubject({
      before: rendererBefore,
      after: rendererAfter,
      affectedRoles: affected.affectedRoles,
      currentSources: sources,
      currentTemplates,
      currentCards,
      currentCardRoles: currentRoleProjection.mapping,
      visualSignoffSha256,
      cardProcessReceiptSha256,
    })
    const subjectSha256 = canonicalValueSha(subject)
    console.log(`RENDERER_REBASELINE_SUBJECT_SHA256=${subjectSha256}`)
    if (rendererReviewEvidenceRels.length !== 2) {
      console.error('RECORD 中止：--renderer-rebaseline 必須提供恰好兩份 --review-evidence（Codex 與 Claude 各一份）。')
      process.exit(2)
    }
    try {
      const reviewEvidence = rendererReviewEvidenceRels.map((rel, index) => (
        rendererReviewEvidence(rel, subjectSha256, `--review-evidence[${index}]`)
      ))
      if (new Set(reviewEvidence.map((item) => item.rel)).size !== 2 ||
          new Set(reviewEvidence.map((item) => item.sha256)).size !== 2 ||
          new Set(reviewEvidence.map((item) => item._inode)).size !== 2) {
        throw new Error('兩份 --review-evidence 必須是不同檔案、inode 與內容')
      }
      const families = reviewEvidence.map((item) => item.family).sort()
      if (canonicalJson(families) !== canonicalJson(['anthropic/claude', 'openai/codex'])) {
        throw new Error('兩份 --review-evidence 必須由 Codex 與 Claude provider family 各一份')
      }
      rendererAudit = {
        action: 'renderer_fingerprint_rebaseline',
        recorded_at: nowStamp(),
        reason: rendererRebaselineReason,
        subject,
        subject_sha256: subjectSha256,
        review_evidence: reviewEvidence.map(({ _inode, ...descriptor }) => descriptor)
          .sort((left, right) => left.family.localeCompare(right.family)),
      }
    } catch (error) {
      console.error(`RECORD 中止：renderer review evidence 無效：${error.message}`)
      process.exit(1)
    }
  }

  const recordedAt = nowStamp()
  const auditHistory = Array.isArray(prior?.audit_history) ? [...prior.audit_history] : []
  if (fontSetChanged) {
    auditHistory.push({
      action: 'font_files_rebaseline',
      recorded_at: recordedAt,
      reason: fontRebaselineReason,
      reviewed_by: fontRebaselineReviewer,
      before: priorFontFiles ?? [],
      after: fp.font_files,
    })
  }
  if (rendererAudit) auditHistory.push({ ...rendererAudit, recorded_at: recordedAt })
  let strictFields = {}
  if (strictReceiptSchema) {
    try { strictFields = strictReceiptFields(fp, cards.map((card) => card.rel)) }
    catch (error) {
      console.error(`RECORD 中止：${error.message}`)
      process.exit(1)
    }
  }
  const receipt = {
    _purpose: '卡圖 ↔ 資料源的綁定。只 hash PNG／JPEG 檔案的話，用錯資料 render 的圖只要沒人動它就永遠通過。',
    _decoded_note: 'output hash 用解碼後的像素，不是檔案 bytes——PNG 重壓縮或 JPEG metadata 改寫會換 bytes但畫面可能不變，用檔案 hash 會製造假警報。',
    ...strictFields,
    episode: epArg.toUpperCase(),
    recorded_at: recordedAt,
    source_hashes: sources,
    template_hashes: currentTemplates,
    render_fingerprint: strictFields.render_fingerprint ?? fp,
    cards: currentCards,
    ...(strictReceiptSchema || auditHistory.length ? { audit_history: auditHistory } : {}),
  }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  console.log(`RECORDED: ${epArg.toUpperCase()} ${cards.length} 張卡`)
  console.log(`  資料源 ${Object.keys(sources).length} 份：${Object.keys(sources).join('、')}`)
  console.log(`  像素 hash 方式：${receipt.cards[0]?.method}`)
  process.exit(0)
}

console.log(`=== 卡圖 ↔ 資料源綁定（${epArg.toUpperCase()}）===\n`)
const verificationReceiptState = readReceiptState('VERIFY')
if (!verificationReceiptState.current) {
  console.error(`❌ 沒有 card-render-receipt.json — ${cards.length} 張卡圖沒有綁到任何資料版本`)
  console.error('   這正是 Codex R25 點名的真 P0：未綁資料版本的公開 PNG 仍可 release。')
  console.error(`   產生：node tools/check-card-source-alignment.mjs ${epArg} --record`)
  process.exit(1)
}
const r = verificationReceiptState.current
let fail = 0
if (verificationReceiptState.working &&
    verificationReceiptState.head?.binding_mode === 'retrospective_public_artifact_reconciliation' &&
    verificationReceiptState.working.binding_mode !== 'retrospective_public_artifact_reconciliation') {
  console.error('❌ provenance downgrade：git HEAD 是 retrospective reconciliation，但 working receipt 已降級成 plain receipt')
  fail += 1
}
if (!Object.keys(sources).length) {
  console.error(`❌ current 有 ${cards.length} 張卡，但可辨識資料源是 0 份`)
  console.error('   非空 output 不能用空 source population 證明「已綁資料版本」。')
  fail += 1
}
if (!r.source_hashes || typeof r.source_hashes !== 'object' || Array.isArray(r.source_hashes) || !Object.keys(r.source_hashes).length) {
  console.error('❌ receipt.source_hashes 是空的或格式錯誤 — 這份收據沒有綁到任何資料版本')
  fail += 1
}
const reconciliationMode = r.binding_mode === 'retrospective_public_artifact_reconciliation'
if (r.binding_mode && !reconciliationMode) {
  console.error(`❌ 不認得 binding_mode=${r.binding_mode}`)
  fail += 1
}
if (reconciliationMode) {
  const meta = r.reconciliation ?? {}
  const expectedClaim = 'current sources and renderer are a post-publication drift baseline; this receipt does not claim they produced the published PNGs'
  if (meta.no_rerender !== true || meta.provenance_claim !== expectedClaim ||
      !String(meta.publication_url ?? '').trim() || !isCanonicalVisibleAuditText(meta.confirmed_by) ||
      !isCanonicalVisibleAuditText(meta.reviewed_by) || !isCanonicalVisibleAuditText(meta.reason)) {
    console.error('❌ retrospective reconciliation metadata 不完整或 provenance claim 被改寫')
    fail += 1
  }
  try {
    verifyPublishedArtifactIdentity()
    console.log('公開 artifact identity：✅ current HTML／PNG 與 issuance snapshot exact 相符')
  } catch (error) {
    console.error(`❌ 公開 artifact identity 失效：${error.message}`)
    fail += 1
  }
  console.warn('⚠ 本 receipt 是發布後追認、未 rerender；不證明 current source／renderer 產生了公開 PNG。')
}
const unchangedLabel = reconciliationMode ? '與追認時記錄一致' : '與出圖時一致'
const driftInstruction = reconciliationMode
  ? '先確認 current artifact 仍與 issuance snapshot exact 相符；若只是 metadata/source 追認更新，再用 --reconcile-published 留下新紀錄。'
  : '重跑 render 後重新 --record。'

// 1. 資料源有沒有變（卡是不是用舊資料做的）
const srcChanged = Object.entries(sources).filter(([f, h]) => r.source_hashes?.[f] && r.source_hashes[f] !== h)
const srcAdded = Object.keys(sources).filter((f) => !(f in (r.source_hashes ?? {})))
const legacyGateOwnedGaps = r.schema_version !== 2
  ? srcAdded.filter((f) => f === 'deliverables.json')
  : []
const fatalSrcAdded = srcAdded.filter((f) => !legacyGateOwnedGaps.includes(f))
// receipt 記過的資料源被刪掉 ＝ 卡圖再也對不回任何版本，比「內容變了」更嚴重，不能只 warn
const srcGone = Object.keys(r.source_hashes ?? {}).filter((f) => !(f in sources))
console.log(`資料源 ${Object.keys(sources).length} 份`)
if (srcChanged.length) {
  console.error(`❌ ${srcChanged.length} 份資料源在出圖後變過：${srcChanged.map(([f]) => f).join('、')}`)
  console.error(`   ${driftInstruction}`)
  fail += 1
} else console.log(`   ✅ ${unchangedLabel}`)
if (srcGone.length) {
  console.error(`❌ ${srcGone.length} 份 receipt 記過的資料源已不存在：${srcGone.join('、')}`)
  console.error('   卡圖對不回任何資料版本了。')
  fail += 1
}
if (legacyGateOwnedGaps.length) {
  console.log('   ℹ legacy receipt 早於 deliverables.json source gate；此 gate-owned 欄位缺口不倒打舊卡')
}
if (fatalSrcAdded.length) {
  console.error(`❌ 新增了 ${fatalSrcAdded.join('、')}，沒被這份 receipt 涵蓋`)
  console.error(`   ${driftInstruction}`)
  fail += 1
}

// 2. renderer 有沒有換（同資料不同 renderer 會出不同圖）
if (r.template_hashes) {
  const now = collectTemplates()
  const bad = []
  for (const [k, v] of Object.entries(r.template_hashes)) {
    if (!(k in now)) bad.push(`${k}：檔案不見了`)
    else if (now[k] !== v) bad.push(`${k}：內容變了`)
  }
  for (const k of Object.keys(now)) if (!(k in r.template_hashes)) bad.push(`${k}：新增的卡 HTML 還沒 record`)
  if (bad.length) {
    console.error(`❌ 卡 HTML ${bad.length} 項與${reconciliationMode ? '追認時' : '出圖時'}不一致`)
    for (const b of bad) console.error(`   ${b}`)
    fail += 1
  } else console.log(`卡 HTML ${Object.keys(now).length} 份\n   ✅ ${unchangedLabel}`)
} else {
  console.log('卡 HTML：舊 receipt 沒有這個欄位，跳過（重跑 --record 後就會納入）')
}

const receiptCardRels = (r.cards ?? []).map((card) => card.rel)
const fpNow = renderFingerprint(rolesForCards(receiptCardRels))
const expectedShared = new Map((r.render_fingerprint?.shared ?? []).map((item) => [item.split(':')[0], item]))
const currentShared = new Map(fpNow.shared.map((item) => [item.split(':')[0], item]))
// Receipt 已記錄的 renderer dependency 必須每一項仍存在且 hash 相等；current 多出新 dependency
// 可由後續 record 納入，但 recorded expected set 少任何一項都不能被 current.some 漏掉。
const sharedDrift = [...expectedShared].some(([key, expected]) => currentShared.get(key) !== expected)
const localDrift = JSON.stringify(fpNow.episode_local) !== JSON.stringify(r.render_fingerprint?.episode_local ?? [])
// 舊 receipt 沒有 font_files 時維持既有相容性；新 --record 一律會寫入，之後
// 同一個 file:// 路徑只要 binary bytes 被替換，就不能靠 HTML/renderer hash 照舊而通過。
const recordedFontFiles = r.render_fingerprint?.font_files
const fontDrift = Array.isArray(recordedFontFiles) && JSON.stringify(fpNow.font_files) !== JSON.stringify(recordedFontFiles)
if (strictReceiptSchema) {
  const strictErrors = strictReceiptErrors(r, cards.map((card) => card.rel), fpNow, {
    headPrior: verificationReceiptState.working ? verificationReceiptState.head : null,
  })
  if (strictErrors.length) {
    for (const error of strictErrors) console.error(`❌ receipt schema：${error}`)
    fail += strictErrors.length
  }
}
if (sharedDrift || localDrift || fontDrift) {
  console.error('❌ renderer 指紋變了（共用 renderer、episode-local shot.mjs 或 @font-face file:// binary 被改過）')
  console.error(`   ${driftInstruction}`)
  fail += 1
} else console.log('renderer 指紋：✅ 未變')
if (!Array.isArray(recordedFontFiles)) {
  console.log('字型 binary：舊 receipt 沒有 font_files，跳過（重跑 --record 後就會納入）')
}

// 3. 像素有沒有變
const now = new Map(cards.map((c) => [c.rel, decodedHash(c.abs)]))
const recorded = new Map((r.cards ?? []).map((c) => [c.rel, c]))
// 只有「同一種解碼方式」算得出來的 hash 才能互相比較。record 那台有 ffmpeg、驗這台沒有（或反過來），
// 兩邊 hash 必然不同但畫面可能一模一樣 — 把它報成「畫面變了」是假警報，而假警報會訓練大家忽略紅燈。
const pxIncomparable = [...now].filter(([rel, v]) => recorded.has(rel) && recorded.get(rel).method !== v.method)
const pxChanged = [...now].filter(([rel, v]) =>
  recorded.has(rel) && recorded.get(rel).method === v.method && recorded.get(rel).hash !== v.hash)
const pxMissing = [...recorded.keys()].filter((rel) => !now.has(rel))
const pxNew = [...now.keys()].filter((rel) => !recorded.has(rel))
console.log(`卡圖 ${cards.length} 張（${now.values().next().value?.method}）`)
if (pxIncomparable.length) {
  console.error(`❌ ${pxIncomparable.length} 張的像素 hash 無法比對（解碼方式不同，不是畫面變了）`)
  for (const [rel, v] of pxIncomparable) {
    console.error(`   ${rel}：record 用 ${recorded.get(rel).method}／這台是 ${v.method}`)
  }
  console.error('   修法：在跟出圖同一種解碼環境重驗（缺 ffmpeg 就裝，或都退到 Pillow）。')
  console.error('   ⚠ 不要用 --record 蓋掉 — 那是把「沒驗過」洗成「驗過了」，綁定就失去意義。')
  fail += 1
}
if (pxChanged.length) { console.error(`❌ ${pxChanged.length} 張畫面變了：${pxChanged.map(([r_]) => r_).join('、')}`); fail += 1 }
if (pxNew.length) { console.error(`❌ ${pxNew.length} 張沒被 receipt 涵蓋：${pxNew.join('、')}`); fail += 1 }
if (pxMissing.length) {
  console.error(`❌ receipt 裡有 ${pxMissing.length} 張卡圖已不存在：${pxMissing.join('、')}`)
  console.error('   公開過的卡圖被刪＝那份綁定失效，要嘛把圖找回來，要嘛重跑 --record 並說明為什麼刪。')
  fail += 1
}
if (!pxChanged.length && !pxNew.length && !pxIncomparable.length) console.log(`   ✅ ${unchangedLabel}`)

if (r.cards?.[0]?.method === 'file_bytes_fallback') {
  console.warn('\n⚠ 像素 hash 退化成檔案 bytes（PIL 不可用）— PNG 重壓縮會誤報，這是已知退化不是驗過了')
}
if (fail) { console.error(`\nFAIL: ${fail} 項 — 卡圖與資料源不同步`); process.exit(1) }
if (reconciliationMode) {
  console.log('\nPASS: 已公開 artifact identity 與追認 baseline 均未漂移（未 rerender；不提供 source→PNG provenance）')
} else {
  console.log('\nPASS: 卡圖綁定的資料源、renderer、像素三者皆與出圖時一致')
}
