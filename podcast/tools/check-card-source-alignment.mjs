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
//   node tools/check-card-source-alignment.mjs ep52 --record --scope-extend \
//     --reason <原因> --review-evidence reviews/<codex>.md --review-evidence reviews/<claude>.md
//     # 同一集新增一整組（新系列子夾）卡圖；prior 的卡／role／來源／renderer／字型全部逐項比對未變
//   node tools/check-card-source-alignment.mjs ep52 --record --scope-extend --refresh-scope <既有系列子夾> \
//     --reason <原因> --review-evidence reviews/<codex>.md --review-evidence reviews/<claude>.md
//     # 同一次原子 transition 內，允許具名既有 scope 的 source／卡 HTML／像素內容更新；
//     # role／路徑集合／renderer／字型仍 exact，未具名的既有 scope 漂移一律照舊擋下
//   node tools/check-card-source-alignment.mjs ep60 --record --scope-extend --refresh-scope <系列子夾> --reason <原因> --subject-preview
//     # 唯讀：只印這次 transition 的 SCOPE_EXTENSION_SUBJECT_SHA256 給兩位復核者簽，不跑 gate、不驗證據、不寫 receipt（exit 3）
//   node tools/check-card-source-alignment.mjs ep42 --reconcile-published \
//     --url <公開網址> --reviewed-by <複核者> --confirmed-by <版本確認者> --reason <原因>
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { inspectCardOutputApplicability, isCardHtmlRel, isCardImageRel } from './lib/card-output-applicability.mjs'
import {
  artifactPaths,
  cardRoleProjectionFromArtifacts,
  normalizeArtifactRel,
} from './lib/card-role-projection.mjs'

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
// `--scope-extend`：同一集**新增一個完整系列 scope** 的唯一合法入口。
// 為什麼要新增而不是放寬 --record：一份 4 張的合法 receipt 加上第二、三組卡之後，
// strictReceiptErrors／strictPriorControlPlaneErrors 會把「prior 只記 4 張」判成 prior drift，
// 於是唯一能過的做法全是造假（刪 receipt、手填 prior.cards、把新圖藏起來）。
// 把那些 exact 檢查改成寬鬆比對會同時廢掉刪圖、role remap、renderer 漂移的保護，
// 所以這裡走另一條 append-only 路：prior 的卡、role、來源、renderer、像素全部逐項比對未變，
// 只接受 current deliverables 具名的**全新 scope 子夾**的 exact outputs 與該 role 算得出的新依賴。
const scopeExtend = process.argv.includes('--scope-extend')
// `--refresh-scope <既有系列子夾>`：跟 --scope-extend 綁在同一次原子 transition，
// 但做的是相反的事——不是新增 scope，是允許對一個**具名既有 scope** 的
// source／卡 HTML／像素做內容更新（例如既有系列這集多補一段驗證亮點）。
// 只有被具名點到的那個子夾放寬「prior 內容必須逐項比對未變」；role、路徑集合、
// renderer、字型 bytes 完全不放寬——跟沒開這個旗標時的 fail-closed 規則一樣嚴。
const refreshScopeDirs = args('--refresh-scope')
// `--subject-preview`：週五發行升格後，製程收據的當版復核原文必須同時簽這次
// scope transition 的 subject，而正式 --record 要先看到製程收據 PASS 才算 subject——
// 兩者互為前提。預覽只把同一個 subject 算出來印給復核者，不跑 visual／card-process
// gate、不驗 --review-evidence、不寫 receipt，並以 exit 3 結束；正式 --record 的每一道
// 檢查（含重算 subject 必須等於復核者簽的那個）完全不變。
const subjectPreview = process.argv.includes('--subject-preview')
if (subjectPreview && !(scopeExtend && process.argv.includes('--record'))) {
  console.error('❌ --subject-preview 只能搭配 --record --scope-extend 使用')
  process.exit(2)
}
if (subjectPreview && args('--review-evidence').length) {
  console.error('❌ --subject-preview 不驗證據，不得同時帶 --review-evidence')
  process.exit(2)
}
if (refreshScopeDirs.length && !scopeExtend) {
  console.error('❌ --refresh-scope 只能搭配 --scope-extend 使用')
  process.exit(2)
}
if (new Set(refreshScopeDirs).size !== refreshScopeDirs.length) {
  console.error('❌ --refresh-scope 不得重複指定同一個 scope')
  process.exit(2)
}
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
if (scopeExtend && (!record || reconcilePublished)) {
  console.error('❌ --scope-extend 只能搭配 --record 使用；不得用於 retrospective reconciliation')
  process.exit(2)
}
if (scopeExtend && rendererRebaseline) {
  console.error('❌ --scope-extend 與 --renderer-rebaseline 不得同時使用；既有 renderer 漂移要另案 rebaseline')
  process.exit(2)
}
if (args('--review-evidence').length && !rendererRebaseline && !scopeExtend) {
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
const scopeExtendReason = canonicalVisibleAuditText(arg('--reason'))
if (scopeExtend && !hasVisibleAuditIdentity(scopeExtendReason)) {
  console.error('❌ --scope-extend 缺必要參數：--reason')
  process.exit(2)
}
const receiptPath = path.join(epDir, 'card-render-receipt.json')
// EP60+ 週五發行：prepare-friday-release 一寫下 release 收據，HTML／card-data 就可能已升格、
// published-calls.json 已凍結。那些 bytes 不是 render 出來的；普通 --record 把它們綁成新基準，
// 等於把「沒人對升格版簽過」洗成「驗過了」。升格後唯一入口是具名
// --scope-extend --refresh-scope <friday 子夾> 加兩份當版復核證據。
const FRIDAY_RELEASE_SINCE_EPISODE = 60
const fridayReleaseReceiptRel = `data/card-jobs/${epArg}/friday-release.jsonl`
const fridayReleaseStarted = () => {
  try { return fs.statSync(path.join(podcastDir, fridayReleaseReceiptRel)).size > 0 } catch { return false }
}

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
  let manifest
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(epDir, 'deliverables.json'), 'utf8'))
  } catch (error) {
    return { mapping: {}, errors: [`deliverables.json 無法建立 card→role mapping：${error.message}`] }
  }
  return cardRoleProjectionFromArtifacts(cardRels, manifest.artifacts)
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

// scope-extend 允許「新增的 root 級資料源」只限這張表——不是任何新 root json 都能過
// （Codex review：`biaotai-scan.json` 這類集內資料在 scope-extend 之前才第一次出現於
// root 是真實情境，不是 SOURCES 固定清單的漏洞）。只收有 grep 證據支持、且該 role
// 的 renderer 真的會讀它的檔案：
//   friday_carousel  → biaotai-scan.json（check-biaotai-card-disclosure.mjs 把它 pin 進 card-data 的 generated_from）
//   friday_carousel  → market-pack.json（EP52 `下週族群風向/shot.mjs:27` sourceNames 直接讀這份、sourceHashes 綁進成品）
//   sector_board     → sector-board.json（gen-sector-card.mjs 直接 --scan 預設讀這份）
//   weekly_scorecard → correction-display-decisions.json（gen-weekly-scorecard.mjs import 這份）
// 沒被這張表點名的 role，新增 root 來源一律照舊被擋——不留 free wildcard、不允任意 root json。
// 註：`published-calls.json` 故意不在這張表——它是 freeze-published-calls.mjs 在卡圖
// render 完之後才寫出的成品快照（card_source／assets 指向已存在的 png），不是 shot.mjs
// 會讀來產生像素的輸入，跟上面幾筆「renderer 真的會讀」的證據標準不符。若真 EP52 的
// freeze 搶在 scope-extend 之前跑（既存快照、prior 從沒錄過），不放寬這張表換
// declaredRootArtifactValues() 放行，而是走下面 DERIVED_SNAPSHOT_SOURCE_KEYS 那條獨立、
// 具名、逐項驗證 snapshot 身分的 derived-snapshot 路徑——它不是 render 輸入，不進這張表。
const ROOT_SOURCE_KEYS_BY_ROLE = Object.freeze({
  friday_carousel: Object.freeze(['biaotai-scan.json', 'market-pack.json']),
  sector_board: Object.freeze(['sector-board.json']),
  weekly_scorecard: Object.freeze(['correction-display-decisions.json']),
})

// 具名 derived-snapshot 例外：只認這一個 key。放行條件全部 exact 綁定，不是任何
// root JSON 只要湊巧叫這個名字就過——見下面 derivedSnapshotDescriptor。
const DERIVED_SNAPSHOT_SOURCE_KEYS = Object.freeze(['published-calls.json'])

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
const RENDERER_REVIEW_MARKER = 'RENDERER_REBASELINE_REVIEW'
const SCOPE_REVIEW_MARKER = 'SCOPE_EXTENSION_REVIEW'
const rendererReviewMarkers = (text, label, markerName = RENDERER_REVIEW_MARKER) => {
  const marker = (name) => {
    const matches = [...String(text).matchAll(new RegExp(`^${name}:\\s*(.+?)\\s*$`, 'gmu'))]
    if (matches.length !== 1) throw new Error(`${label} 的 ${name} 必須恰好一筆`)
    return matches[0][1]
  }
  const schema = marker(markerName)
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
const rendererReviewEvidence = (rel, expectedSubjectSha256, label = '--review-evidence', markerName = RENDERER_REVIEW_MARKER) => {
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
  const markers = rendererReviewMarkers(bytes.toString('utf8'), label, markerName)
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
  errors.push(...reviewEvidencePairErrors(entry, expectedSubjectSha, label))
  return errors
}

// 兩份 review 證據是「兩個模型真的各自看過**這一次的 subject**」的收據。
// 只填兩個名字不算：檔案要真的在 episode 內、要 exact bind 本次 subject sha、
// 兩份必須是不同 inode／內容，且分屬 Codex 與 Claude 兩個 provider family。
const reviewEvidencePairErrors = (entry, expectedSubjectSha, label, markerName = RENDERER_REVIEW_MARKER) => {
  const errors = []
  if (!Array.isArray(entry?.review_evidence) || entry.review_evidence.length !== 2) {
    errors.push(`${label}.review_evidence 必須恰好兩份`)
    return errors
  }
  const validated = []
  for (const [index, evidence] of entry.review_evidence.entries()) {
    const evidenceLabel = `${label}.review_evidence[${index}]`
    if (!exactKeys(evidence, ['family', 'rel', 'reviewer', 'sha256'])) {
      errors.push(`${evidenceLabel} 欄位不是 closed schema`)
      continue
    }
    try {
      const current = rendererReviewEvidence(evidence.rel, expectedSubjectSha, evidenceLabel, markerName)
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
  return errors
}

// scope_extension 的 before／after 同時帶卡集合、role mapping 與 renderer projection：
// 只記 renderer 的話，手動把 prior.cards 補上新圖再宣稱「這是同一次 transition」不會被抓到。
const scopeStateErrors = (state, label) => {
  const errors = []
  if (!exactKeys(state, ['card_roles', 'cards', 'renderer'])) return [`${label} 欄位不是 closed schema`]
  const cards = state.cards
  if (!Array.isArray(cards) || !cards.length || cards.some((rel) => typeof rel !== 'string' || !rel) ||
      canonicalJson(cards) !== canonicalJson([...new Set(cards)].sort())) {
    errors.push(`${label}.cards 必須非空、唯一且 canonical sort`)
  }
  const roles = state.card_roles
  if (!roles || typeof roles !== 'object' || Array.isArray(roles)) errors.push(`${label}.card_roles 必須是 object`)
  else {
    if (Array.isArray(cards) && canonicalJson(Object.keys(roles).sort()) !== canonicalJson([...new Set(cards)].sort())) {
      errors.push(`${label}.card_roles 必須與 ${label}.cards exact 一對一`)
    }
    if (Object.values(roles).some((role) => typeof role !== 'string' || !role)) errors.push(`${label}.card_roles 值必須是非空 role 名稱`)
  }
  errors.push(...rendererProjectionErrors(state.renderer, `${label}.renderer`))
  return errors
}

// scope_extension audit 的 refreshed_scopes：具名既有 scope 的真實內容變動列表。
// 空陣列是合法的（純新增 scope，沒有內容更新）；非空時每一筆都要能獨立驗證
// before≠after 的真實 hash，且 key 必須屬於它宣告的那個 scope——不然「具名擴充」
// 會退化成「宣告一個名字，附任何路徑都算數」。
const scopeRefreshedErrors = (subject, label) => {
  const errors = []
  const value = subject?.refreshed_scopes
  if (!Array.isArray(value)) return [`${label}.refreshed_scopes 必須是 array`]
  const beforeCards = Array.isArray(subject.before?.cards) ? subject.before.cards : []
  const beforeDirs = new Set(beforeCards.map((rel) => scopeDirOf(rel)))
  const scopeNames = value.map((item) => item?.scope)
  if (new Set(scopeNames).size !== scopeNames.length) errors.push(`${label}.refreshed_scopes 的 scope 不得重複`)
  for (const [index, item] of value.entries()) {
    const itemLabel = `${label}.refreshed_scopes[${index}]`
    if (!exactKeys(item, ['changed_cards', 'changed_sources', 'changed_templates', 'scope'])) {
      errors.push(`${itemLabel} 欄位不是 closed schema`)
      continue
    }
    if (typeof item.scope !== 'string' || !item.scope) { errors.push(`${itemLabel}.scope 必須是非空字串`); continue }
    if (!beforeDirs.has(item.scope)) errors.push(`${itemLabel}.scope 必須是 before 已存在的 scope 子夾：${item.scope}`)
    let anyChange = false
    for (const mapKey of ['changed_cards', 'changed_sources', 'changed_templates']) {
      const map = item[mapKey]
      if (!map || typeof map !== 'object' || Array.isArray(map)) { errors.push(`${itemLabel}.${mapKey} 必須是 object`); continue }
      for (const [rel, changeEntry] of Object.entries(map)) {
        if (!rel.startsWith(`${item.scope}/`)) errors.push(`${itemLabel}.${mapKey} 的 key 必須屬於 ${item.scope}：${rel}`)
        if (!exactKeys(changeEntry, ['after_sha256', 'before_sha256'])) { errors.push(`${itemLabel}.${mapKey}.${rel} 欄位不是 closed schema`); continue }
        const shaFormat = /^[a-f0-9]{64}$/u
        if (!shaFormat.test(String(changeEntry.before_sha256)) || !shaFormat.test(String(changeEntry.after_sha256))) {
          errors.push(`${itemLabel}.${mapKey}.${rel} hash 格式錯誤`)
        } else if (changeEntry.before_sha256 === changeEntry.after_sha256) {
          errors.push(`${itemLabel}.${mapKey}.${rel} before/after 相同，不是真實變動`)
        } else {
          anyChange = true
        }
      }
    }
    if (!anyChange) errors.push(`${itemLabel} 沒有任何實際變動`)
  }
  return errors
}

const scopeAuditSubjectErrors = (entry, label) => {
  const errors = []
  const subject = entry?.subject
  const subjectKeys = ['added_cards', 'added_roles', 'added_root_sources', 'after', 'before', 'current_state', 'derived_snapshots', 'episode', 'gate_receipts', 'refreshed_scopes', 'schema']
  if (!exactKeys(subject, subjectKeys)) return [`${label}.subject 欄位不是 closed schema`]
  if (subject.schema !== 'scope-extension-subject/v1') errors.push(`${label}.subject.schema 錯誤`)
  if (subject.episode !== epArg.toUpperCase()) errors.push(`${label}.subject.episode 必須是 ${epArg.toUpperCase()}`)
  errors.push(...scopeStateErrors(subject.before, `${label}.subject.before`))
  errors.push(...scopeStateErrors(subject.after, `${label}.subject.after`))
  errors.push(...scopeRefreshedErrors(subject, label))
  const hasRefresh = Array.isArray(subject.refreshed_scopes) && subject.refreshed_scopes.length > 0
  for (const [key, expected] of [['added_cards', 'cards'], ['added_roles', 'roles']]) {
    const value = subject[key]
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !item) ||
        canonicalJson(value) !== canonicalJson([...new Set(value)].sort())) {
      errors.push(`${label}.subject.${key} 必須是唯一且 canonical sort 的字串陣列（${expected}）`)
    } else if (!value.length && !hasRefresh) {
      errors.push(`${label}.subject.${key} 必須非空（沒有 refreshed_scopes 時，scope 擴充不能兩者都是空的）`)
    }
  }
  // 這次帶進來的 root 級資料源（Codex F1）：允許空（大多數 scope-extend 不碰 root
  // source），但非空時每一項都要是 ROOT_SOURCE_KEYS_BY_ROLE 已知的具名檔案——
  // 不是任何字串都能塞進來冒充「已審過」。
  {
    const knownRootSources = new Set(Object.values(ROOT_SOURCE_KEYS_BY_ROLE).flat())
    const value = subject.added_root_sources
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !item) ||
        canonicalJson(value) !== canonicalJson([...new Set(value)].sort())) {
      errors.push(`${label}.subject.added_root_sources 必須是唯一且 canonical sort 的字串陣列`)
    } else if (value.some((item) => !knownRootSources.has(item))) {
      errors.push(`${label}.subject.added_root_sources 含未登記於 ROOT_SOURCE_KEYS_BY_ROLE 的來源`)
    }
  }
  // derived-snapshot（目前只有 published-calls.json）：允許空陣列，非空時每一項要是
  // closed schema、source_key 是已知具名清單、role 必須屬於這次記錄的 added_roles——
  // 不重新讀當下磁碟去驗 snapshot 內容本身，那是 record 當下才做的事；這裡只驗
  // 「這筆歷史紀錄自己內部有沒有自洽、有沒有被塞進未登記的東西」。
  {
    const knownDerivedKeys = new Set(DERIVED_SNAPSHOT_SOURCE_KEYS)
    const addedRolesForSnapshots = new Set(Array.isArray(subject.added_roles) ? subject.added_roles : [])
    // 具名 refresh 的既有 scope 也可承接 derived snapshot（見 scopeExtensionErrors 的升格例外）；
    // role 由 subject.before 裡落在 refreshed scope 的卡決定，不是任意字串。
    const refreshedScopeNames = new Set((Array.isArray(subject.refreshed_scopes) ? subject.refreshed_scopes : [])
      .map((item) => item?.scope))
    for (const [rel, role] of Object.entries(subject.before?.card_roles ?? {})) {
      if (refreshedScopeNames.has(scopeDirOf(rel))) addedRolesForSnapshots.add(role)
    }
    const value = subject.derived_snapshots
    if (!Array.isArray(value)) {
      errors.push(`${label}.subject.derived_snapshots 必須是陣列`)
    } else {
      const seenSourceKeys = new Set()
      for (const [index, item] of value.entries()) {
        const itemLabel = `${label}.subject.derived_snapshots[${index}]`
        const itemKeys = ['assets', 'card_html_sha256', 'card_source', 'role', 'snapshot_sha256', 'source_key']
        if (!exactKeys(item, itemKeys)) { errors.push(`${itemLabel} 欄位不是 closed schema`); continue }
        if (!knownDerivedKeys.has(item.source_key)) errors.push(`${itemLabel}.source_key 不是已知的 derived-snapshot 來源`)
        if (seenSourceKeys.has(item.source_key)) errors.push(`${itemLabel}.source_key 重複`)
        seenSourceKeys.add(item.source_key)
        if (!addedRolesForSnapshots.has(item.role)) errors.push(`${itemLabel}.role 必須屬於本次 added_roles 或具名 refreshed scope`)
        if (!/^[a-f0-9]{64}$/u.test(String(item.snapshot_sha256 ?? ''))) errors.push(`${itemLabel}.snapshot_sha256 格式錯誤`)
        if (!/^[a-f0-9]{64}$/u.test(String(item.card_html_sha256 ?? ''))) errors.push(`${itemLabel}.card_html_sha256 格式錯誤`)
        if (typeof item.card_source !== 'string' || !item.card_source) errors.push(`${itemLabel}.card_source 必須是非空字串`)
        if (!Array.isArray(item.assets) || !item.assets.length ||
            item.assets.some((asset) => !exactKeys(asset, ['bytes', 'file', 'sha256']) ||
              typeof asset.file !== 'string' || !asset.file ||
              !/^[a-f0-9]{64}$/u.test(String(asset.sha256 ?? '')) ||
              !Number.isInteger(asset.bytes) || asset.bytes <= 0)) {
          errors.push(`${itemLabel}.assets 必須是非空且每項 exact 帶 file/sha256/bytes 的陣列`)
        } else if (new Set(item.assets.map((asset) => asset.file)).size !== item.assets.length) {
          errors.push(`${itemLabel}.assets 檔名重複`)
        }
      }
    }
  }
  const beforeCards = Array.isArray(subject.before?.cards) ? subject.before.cards : []
  const afterCards = Array.isArray(subject.after?.cards) ? subject.after.cards : []
  const beforeSet = new Set(beforeCards)
  if (beforeCards.some((rel) => !afterCards.includes(rel))) errors.push(`${label}.subject after 必須完整保留 before 的每一張卡`)
  if (canonicalJson(afterCards.filter((rel) => !beforeSet.has(rel))) !== canonicalJson(subject.added_cards ?? null)) {
    errors.push(`${label}.subject.added_cards 必須 exact 等於 after 減 before`)
  }
  const beforeRoles = new Set(Object.values(subject.before?.card_roles ?? {}))
  const afterRoles = subject.after?.card_roles ?? {}
  const addedRoles = [...new Set((subject.added_cards ?? []).map((rel) => afterRoles[rel]))].sort()
  if (canonicalJson(addedRoles) !== canonicalJson(subject.added_roles ?? null)) {
    errors.push(`${label}.subject.added_roles 必須 exact 等於新增卡的 role 集合`)
  }
  if (addedRoles.some((role) => beforeRoles.has(role))) errors.push(`${label}.subject.added_roles 不得包含 before 已存在的 role`)
  for (const rel of beforeCards) {
    if (subject.before?.card_roles?.[rel] !== afterRoles[rel]) errors.push(`${label}.subject 既有卡的 role 不得改變：${rel}`)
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
  errors.push(...reviewEvidencePairErrors(entry, expectedSubjectSha, label, SCOPE_REVIEW_MARKER))
  return errors
}

// renderer projection 的 audit chain 現在有兩種 entry：純 renderer rebaseline，
// 以及帶著 renderer before/after 的 scope extension。兩者都要接得上，否則新增一組卡
// 就會因為「renderer 變了卻沒有 renderer audit」被誤擋。
const auditRendererProjectionPair = (entry) => {
  if (entry?.action === 'renderer_fingerprint_rebaseline') return { before: entry.subject?.before, after: entry.subject?.after }
  if (entry?.action === 'scope_extension') return { before: entry.subject?.before?.renderer, after: entry.subject?.after?.renderer }
  return null
}
const auditScopeProjectionPair = (entry) => (
  entry?.action === 'scope_extension'
    ? {
        before: { cards: entry.subject?.before?.cards, card_roles: entry.subject?.before?.card_roles },
        after: { cards: entry.subject?.after?.cards, card_roles: entry.subject?.after?.card_roles },
      }
    : null
)
const canonicalScopeProjection = (value) => ({
  cards: [...(value?.cards ?? [])].map(String).sort(),
  card_roles: canonicalJsonValue(value?.card_roles ?? {}),
})
const sameScopeProjection = (left, right) => (
  canonicalJson(canonicalScopeProjection(left)) === canonicalJson(canonicalScopeProjection(right))
)
const receiptScopeProjection = (receipt) => ({
  cards: (Array.isArray(receipt?.cards) ? receipt.cards : []).map((card) => String(card?.rel)),
  card_roles: receipt?.card_roles ?? {},
})

const auditHistoryErrors = (receipt, { required = false } = {}) => {
  if (!Object.hasOwn(receipt ?? {}, 'audit_history')) {
    return required ? ['receipt 缺明列 audit_history'] : []
  }
  const history = receipt.audit_history
  if (!Array.isArray(history)) return ['audit_history 必須是 array']
  const errors = []
  let previousFontAfter = null
  let previousRendererAfter = null
  let previousScopeAfter = null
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
    } else if (entry.action === 'scope_extension') {
      const expectedKeys = ['action', 'reason', 'recorded_at', 'review_evidence', 'subject', 'subject_sha256']
      if (canonicalJson(Object.keys(entry).sort()) !== canonicalJson(expectedKeys)) errors.push(`${label} 欄位不是 closed schema`)
      errors.push(...scopeAuditSubjectErrors(entry, label))
      const rendererPair = auditRendererProjectionPair(entry)
      if (previousRendererAfter && !sameRendererProjection(previousRendererAfter, rendererPair?.before)) {
        errors.push(`${label}.subject.before.renderer 沒接上前一筆 renderer after`)
      }
      if (rendererPair?.after) previousRendererAfter = rendererPair.after
      const scopePair = auditScopeProjectionPair(entry)
      if (previousScopeAfter && !sameScopeProjection(previousScopeAfter, scopePair?.before)) {
        errors.push(`${label}.subject.before 沒接上前一筆 scope after`)
      }
      if (scopePair?.after) previousScopeAfter = scopePair.after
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
  if (previousScopeAfter && !sameScopeProjection(previousScopeAfter, receiptScopeProjection(receipt))) {
    errors.push('audit_history 最後一筆 scope after 沒接到 current cards／card_roles')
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
  const appendedRenderer = appended
    .map((entry) => ({ entry, pair: auditRendererProjectionPair(entry) }))
    .filter((item) => item.pair)
  if (!sameRendererProjection(priorRenderer, currentRenderer)) {
    if (!appendedRenderer.length) errors.push(`${label} renderer fingerprint 改變但沒有 append renderer audit`)
  } else if (appendedRenderer.some(({ entry }) => entry.action === 'renderer_fingerprint_rebaseline')) {
    errors.push(`${label} renderer fingerprint 未改變但 append 了 renderer audit`)
  }
  if (appendedRenderer.length) {
    if (!sameRendererProjection(appendedRenderer[0].pair.before, priorRenderer)) {
      errors.push(`${label} 第一筆新增 renderer audit.before 沒接到 prior render_fingerprint`)
    }
    if (!sameRendererProjection(appendedRenderer.at(-1).pair.after, currentRenderer)) {
      errors.push(`${label} 最後一筆新增 renderer audit.after 沒接到 current render_fingerprint`)
    }
  }
  // 卡集合／role mapping 的 transition 也必須是明列的 append，否則「prior 只記 4 張」
  // 這件事就可以靠直接改檔洗掉，scope 擴充與偷刪圖在收據上看起來會一模一樣。
  // card_roles 是 schema2 才有的欄位。prior 還是 legacy 時它沒有 role baseline 可比，
  // 拿「欄位從無到有」當 scope 變動會把合法的 legacy→schema2 bootstrap 誤判成擴組。
  const roleComparable = prior?.schema_version === 2
  const scopeProjectionOf = (value) => (
    roleComparable ? receiptScopeProjection(value) : { ...receiptScopeProjection(value), card_roles: {} }
  )
  const priorScope = scopeProjectionOf(prior)
  const currentScope = scopeProjectionOf(receipt)
  const appendedScope = appended.filter((entry) => entry?.action === 'scope_extension')
  if (!sameScopeProjection(priorScope, currentScope)) {
    if (!appendedScope.length) errors.push(`${label} cards／card_roles 改變但沒有 append scope_extension audit`)
    else {
      if (!sameScopeProjection(auditScopeProjectionPair(appendedScope[0])?.before, priorScope)) {
        errors.push(`${label} 第一筆新增 scope audit.before 沒接到 prior cards／card_roles`)
      }
      if (!sameScopeProjection(auditScopeProjectionPair(appendedScope.at(-1))?.after, currentScope)) {
        errors.push(`${label} 最後一筆新增 scope audit.after 沒接到 current cards／card_roles`)
      }
    }
  } else {
    // 純 --refresh-scope 的 transition 卡集合／role 本來就不變（只有內容更新），
    // 所以「未改變」不等於「這筆 audit 是假的」——只要每一筆都有非空 refreshed_scopes
    // 佐證就合法；一筆都沒有 refreshed_scopes 卻出現在這裡，才是真正的 no-op audit。
    const unjustified = appendedScope.some((entry) => (
      !(Array.isArray(entry?.subject?.refreshed_scopes) && entry.subject.refreshed_scopes.length)
    ))
    if (unjustified) errors.push(`${label} cards／card_roles 未改變但 append 了未帶 refreshed_scopes 的 scope_extension audit`)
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

// ── append-only scope 擴充 ─────────────────────────────────────────────
// §4.4 輸出歸檔鐵則：一個系列＝一個 `ep<NN>/<系列名>/` 子夾。所以「新 scope」
// 在檔案層有 exact 定義：一個 prior 完全沒用過的子夾。用子夾當邊界，才有辦法
// 機械地區分「合法新增一整組卡」與「往既有 scope 塞雜圖」。
const scopeDirOf = (rel) => {
  const text = String(rel)
  const index = text.indexOf('/')
  return index > 0 ? text.slice(0, index) : null
}

const priorScopeBaselineErrors = (prior) => {
  if (prior?.schema_version !== 2) return ['--scope-extend 需要既有 schema2 prior baseline']
  const errors = [...auditHistoryErrors(prior, { required: true })]
  const priorRels = Array.isArray(prior.cards) ? prior.cards.map((card) => card?.rel) : []
  if (!priorRels.length || new Set(priorRels).size !== priorRels.length ||
      priorRels.some((rel) => typeof rel !== 'string' || !rel)) {
    errors.push('prior.cards 必須是非空且不重複的 rel 清單')
  }
  if (canonicalJson(Object.keys(prior.card_roles ?? {}).sort()) !== canonicalJson([...priorRels].sort())) {
    errors.push('prior.card_roles 必須與 prior.cards exact 一對一')
  }
  // receipt 裡的 render_fingerprint.shared 是依 renderer 檔案清單順序寫的，本來就不是 sorted；
  // 這裡只驗 entry 格式與 path 不重複，排序交給 canonical projection。
  errors.push(...rendererProjectionErrors(canonicalRendererProjection(prior.render_fingerprint), 'prior render_fingerprint'))
  if (canonicalJson(prior.render_fingerprint?.shared_dependency_paths) !== canonicalJson(sharedDependencyPaths(prior.render_fingerprint))) {
    errors.push('prior render_fingerprint.shared_dependency_paths 與 prior shared 衍生 paths 不一致')
  }
  errors.push(...canonicalFontArrayErrors(prior.render_fingerprint?.font_files ?? [], 'prior render_fingerprint.font_files'))
  return errors
}

const declaredRoleArtifacts = (role) => {
  let manifest
  try { manifest = JSON.parse(fs.readFileSync(path.join(epDir, 'deliverables.json'), 'utf8')) }
  catch { return null }
  const rels = [...new Set(artifactPaths(manifest.artifacts?.[role]).map((rel) => normalizeArtifactRel(rel)))]
  if (rels.some((rel) => !rel)) return null
  return {
    images: rels.filter((rel) => isCardImageRel(rel)).sort(),
    htmls: rels.filter((rel) => isCardHtmlRel(rel)).sort(),
  }
}

// prior 的每一項（卡、role、資料源、卡 HTML、renderer、字型）都要獨立比對 current 成品，
// 而不是「因為這次宣稱是擴充所以放行」。放行的只有：全新 scope 子夾的 exact outputs、
// 這些新 role 依 RENDER_FILES_BY_ROLE 算得出的新 shared 依賴、以及新子夾內的 episode-local renderer。
const declaredRootArtifactValues = () => {
  let manifest
  try { manifest = JSON.parse(fs.readFileSync(path.join(epDir, 'deliverables.json'), 'utf8')) }
  catch { return new Set() }
  return new Set(Object.values(manifest.artifacts ?? {}).filter((value) => typeof value === 'string'))
}

// 給 published-calls.json 這個具名 derived-snapshot 一次性的身分驗證：只認它是
// role 唯一 canonical HTML 與該 role 全部卡圖的公開快照，且是「尚未發布」的狀態
// （freeze 之後、真的 IG／頻道發布之前）。role 必須是本次新增的 friday_carousel，且
// 內容逐項 exact 綁定 declaredRoleArtifacts(role)——不是「檔案存在就信」。
// 回傳 { ok:true, descriptor } 表示可收進 derived_snapshots；{ ok:false, reason }
// 的 reason 非 null 時是「這個 key 有資格但這次內容不合法」，呼叫端要當成
// scope-extend 錯誤擋下，不是靜默落回一般 root-source 拒絕訊息。
const derivedSnapshotDescriptor = (key, role) => {
  if (!DERIVED_SNAPSHOT_SOURCE_KEYS.includes(key)) return { ok: false, reason: null }
  if (key !== 'published-calls.json') return { ok: false, reason: null }
  let snap
  try { snap = JSON.parse(fs.readFileSync(path.join(epDir, key), 'utf8')) }
  catch (error) { return { ok: false, reason: `published-calls.json 無法讀取（${error.message}）` } }
  if (snap?.episode !== epArg.toUpperCase()) {
    return { ok: false, reason: `published-calls.episode 必須 exact 為 ${epArg.toUpperCase()}` }
  }
  const publishedUrls = Array.isArray(snap.published_urls) ? snap.published_urls : null
  const publishedVersions = Array.isArray(snap.published_versions) ? snap.published_versions : null
  if (!publishedUrls || !publishedVersions) {
    return { ok: false, reason: 'published-calls.json 缺 published_urls／published_versions 陣列，無法判定是否已發布' }
  }
  if (snap.published_at !== null || publishedUrls.length !== 0 || publishedVersions.length !== 0) {
    return { ok: false, reason: 'published-calls.json 已發布（published_at／published_urls／published_versions 非空），不是未發布快照，不得當 derived-snapshot 收' }
  }
  const declared = declaredRoleArtifacts(role)
  if (!declared || declared.htmls.length !== 1) {
    return { ok: false, reason: `--scope-extend 無法從 deliverables.json 為 ${role} 判定唯一 canonical HTML，published-calls.json 無法綁定` }
  }
  const expectedCardSource = `${epArg}/${declared.htmls[0]}`
  if (String(snap.card_source ?? '') !== expectedCardSource) {
    return { ok: false, reason: `published-calls.card_source 必須 exact 指向 ${role} 的 canonical HTML（期望 ${expectedCardSource}，實際 ${String(snap.card_source ?? '')}）` }
  }
  let htmlHash
  try { htmlHash = sha(fs.readFileSync(path.join(podcastDir, expectedCardSource))) }
  catch { return { ok: false, reason: `published-calls.card_source 指向的 HTML 不存在：${expectedCardSource}` } }
  if (htmlHash !== snap.card_html_sha256) {
    return { ok: false, reason: 'published-calls.card_html_sha256 與 current HTML 不一致' }
  }
  const expectedImages = declared.images
  const assets = Array.isArray(snap.assets) ? snap.assets : []
  if (assets.length !== expectedImages.length) {
    return { ok: false, reason: `published-calls.assets=${assets.length}，${role} 應有 ${expectedImages.length} 張` }
  }
  const assetsByName = new Map()
  for (const asset of assets) {
    const file = asset?.file
    if (!file || assetsByName.has(file)) return { ok: false, reason: `published-calls.assets 檔名缺漏或重複：${String(file)}` }
    assetsByName.set(file, asset)
  }
  const matchedAssets = []
  for (const rel of expectedImages) {
    const name = path.basename(rel)
    const asset = assetsByName.get(name)
    if (!asset) return { ok: false, reason: `published-calls.assets 缺 ${role} 的 ${name}` }
    assetsByName.delete(name)
    const card = cards.find((item) => item.rel === rel)
    if (!card) return { ok: false, reason: `找不到 ${role} 的實際卡圖：${rel}` }
    let bytes
    let fileHash
    try {
      const buf = fs.readFileSync(card.abs)
      bytes = buf.length
      fileHash = sha(buf)
    } catch { return { ok: false, reason: `無法讀取實際卡圖：${rel}` } }
    if (fileHash !== asset.sha256 || bytes !== asset.bytes) {
      return { ok: false, reason: `${name} 與 published-calls.assets 的 sha256／bytes 不一致` }
    }
    matchedAssets.push({ file: name, sha256: asset.sha256, bytes: asset.bytes })
  }
  if (assetsByName.size) {
    return { ok: false, reason: `published-calls.assets 含 ${role} 以外的卡圖：${[...assetsByName.keys()].sort().join('、')}` }
  }
  return {
    ok: true,
    descriptor: {
      source_key: key,
      role,
      snapshot_sha256: sha(fs.readFileSync(path.join(epDir, key))),
      card_source: snap.card_source,
      card_html_sha256: snap.card_html_sha256,
      assets: matchedAssets.sort((left, right) => left.file.localeCompare(right.file)),
    },
  }
}

const scopeExtensionErrors = (prior, {
  currentCardRels,
  currentRoleMapping,
  currentFingerprint,
  currentSources,
  currentTemplates,
  refreshScopeDirs = new Set(),
}) => {
  const errors = []
  const priorRels = (Array.isArray(prior.cards) ? prior.cards : []).map((card) => String(card?.rel))
  const priorSet = new Set(priorRels)
  const currentSet = new Set(currentCardRels)
  const addedCards = currentCardRels.filter((rel) => !priorSet.has(rel)).sort()
  const removed = priorRels.filter((rel) => !currentSet.has(rel))
  if (removed.length) errors.push(`--scope-extend 不得刪除 prior 卡圖：${removed.join('、')}`)
  for (const rel of priorRels) {
    if (currentRoleMapping[rel] !== prior.card_roles?.[rel]) {
      errors.push(`--scope-extend 不得改變既有卡的 role：${rel}（prior ${String(prior.card_roles?.[rel])}／current ${String(currentRoleMapping[rel])}）`)
    }
  }
  const priorRoles = new Set(Object.values(prior.card_roles ?? {}))
  const priorDirs = new Set(priorRels.map((rel) => scopeDirOf(rel)))
  for (const dir of refreshScopeDirs) {
    if (!priorDirs.has(dir)) errors.push(`--refresh-scope 指定的 scope 不存在於 prior：${dir}`)
  }
  const addedScopeDirs = new Set()
  const addedRoles = new Set()
  // role ↔ 子夾必須一對一（Codex F4）：一個新 role 橫跨兩個新子夾，或一個新子夾被
  // 兩個不同新 role 瓜分，都是把「新增一整組」跟「混系列」混在一起——§4.4 是一個
  // 系列一個子夾，role 也要跟著唯一，兩個方向都要查，只查一邊會漏另一邊。
  const roleDirs = new Map()
  const dirRoles = new Map()
  for (const rel of addedCards) {
    const dir = scopeDirOf(rel)
    if (!dir) { errors.push(`--scope-extend 新增卡圖必須放進 ep<NN>/<系列名>/ 子夾（§4.4 輸出歸檔鐵則）：${rel}`); continue }
    if (priorDirs.has(dir)) { errors.push(`--scope-extend 只接受全新系列子夾；${rel} 落在既有 scope ${dir}`); continue }
    const role = currentRoleMapping[rel]
    if (!role) { errors.push(`--scope-extend 新增卡圖沒有 exact deliverables role：${rel}`); continue }
    if (priorRoles.has(role)) { errors.push(`--scope-extend 不得往既有 role ${role} 追加卡圖：${rel}`); continue }
    addedScopeDirs.add(dir)
    addedRoles.add(role)
    if (!roleDirs.has(role)) roleDirs.set(role, new Set())
    roleDirs.get(role).add(dir)
    if (!dirRoles.has(dir)) dirRoles.set(dir, new Set())
    dirRoles.get(dir).add(role)
  }
  for (const [role, dirs] of roleDirs) {
    if (dirs.size > 1) {
      errors.push(`--scope-extend 新 role ${role} 的卡圖橫跨超過一個系列子夾：${[...dirs].sort().join('、')}`)
    }
  }
  for (const [dir, roles] of dirRoles) {
    if (roles.size > 1) {
      errors.push(`--scope-extend 新系列子夾 ${dir} 被超過一個新 role 認領：${[...roles].sort().join('、')}`)
    }
  }
  const inAddedScope = (rel) => addedScopeDirs.has(scopeDirOf(rel))
  for (const role of [...addedRoles].sort()) {
    if (!Object.hasOwn(RENDER_FILES_BY_ROLE, role)) {
      errors.push(`--scope-extend 新 scope role ${role} 沒有登記 renderer 依賴，無法 exact 歸因`)
    }
    const declared = declaredRoleArtifacts(role)
    if (!declared) { errors.push(`--scope-extend 無法從 deliverables.json 讀出 ${role} 的 exact artifact 清單`); continue }
    const actual = addedCards.filter((rel) => currentRoleMapping[rel] === role).sort()
    if (canonicalJson(declared.images) !== canonicalJson(actual)) {
      errors.push(`--scope-extend 新 scope ${role} 宣告的卡圖輸出與 current 成品不 exact 相等`)
    }
    const missingHtml = declared.htmls.filter((rel) => !Object.hasOwn(currentTemplates, rel))
    if (missingHtml.length) errors.push(`--scope-extend 新 scope ${role} 宣告的卡 HTML 不存在：${missingHtml.join('、')}`)
  }
  // 上面逐 role 只驗「宣告的 HTML 有沒有存在」，沒驗反方向：新子夾裡多出一份沒被
  // 任何新 role 宣告的 HTML，一樣要紅——不然雜圖擋得住、雜 HTML 卻能悄悄溜進新 scope。
  {
    const declaredHtmlAll = new Set([...addedRoles].flatMap((role) => declaredRoleArtifacts(role)?.htmls ?? []))
    const undeclaredHtml = Object.keys(currentTemplates).filter((rel) => inAddedScope(rel) && !declaredHtmlAll.has(rel)).sort()
    if (undeclaredHtml.length) errors.push(`--scope-extend 新 scope 出現未被任何 role 宣告的卡 HTML：${undeclaredHtml.join('、')}`)
  }

  const priorSources = prior.source_hashes ?? {}
  for (const [key, hash] of Object.entries(priorSources)) {
    if (!Object.hasOwn(currentSources, key)) errors.push(`--scope-extend 不得刪除既有資料源：${key}`)
    // deliverables.json 是宣告新 scope 的那份 manifest，它本來就會變；它的變動由上面
    // 「prior 每張卡的 role 未變 + 新 role 的 exact outputs」逐項驗，不靠 hash 相等。
    // 具名 --refresh-scope 子夾內的資料源也放行 hash 漂移，變動內容另由 record 流程
    // 逐項記進 audit（scopeRefreshSummary），不是悄悄放行不留痕跡。
    else if (currentSources[key] !== hash && key !== 'deliverables.json' && !refreshScopeDirs.has(scopeDirOf(key))) {
      errors.push(`--scope-extend 不得夾帶既有資料源漂移：${key}`)
    }
  }
  // 新增的 root 級資料源預設一律擋（不是任何新 root json 都能過）；只有 ROOT_SOURCE_KEYS_BY_ROLE
  // 具名點到、而且 deliverables.json 自己也具名引用該檔的，才放行——雙重約束避免 free wildcard。
  // 放行的 key 一併記進 addedRootSources，讓「這次多帶了哪些 root 資料源」綁進 reviewed
  // subject（Codex F1：不能只憑 stdout 交代，兩模型 review 要看得到這件事本身被審過）。
  const allowedNewRootSources = new Set([...addedRoles].flatMap((role) => ROOT_SOURCE_KEYS_BY_ROLE[role] ?? []))
  const declaredRoots = declaredRootArtifactValues()
  const addedRootSources = new Set()
  // 只綁本次新增的 Friday；同批另一個新系列不改 snapshot 的 exact 歸屬。
  // 例外只有一種：EP60 起週五卡草稿時就錄進 prior，published-calls.json 要等雙方接受
  // 草稿、prepare-friday-release 升格後才第一次出現。那時 Friday 已在 prior，必須由
  // 具名 --refresh-scope 點到 friday_carousel 自己的子夾，才走同一條 derived-snapshot
  // 驗證（未發布、exact 綁 current HTML 與四張圖）。其餘情況仍照一般 root-source 規則拒絕。
  const refreshedPriorRoles = new Set(priorRels
    .filter((rel) => refreshScopeDirs.has(scopeDirOf(rel)))
    .map((rel) => prior.card_roles?.[rel]))
  const derivedSnapshotRole = addedRoles.has('friday_carousel') || refreshedPriorRoles.has('friday_carousel')
    ? 'friday_carousel' : null
  const derivedSnapshots = []
  for (const key of Object.keys(currentSources)) {
    if (Object.hasOwn(priorSources, key) || inAddedScope(key)) continue
    if (allowedNewRootSources.has(key) && declaredRoots.has(key)) { addedRootSources.add(key); continue }
    if (derivedSnapshotRole) {
      const derived = derivedSnapshotDescriptor(key, derivedSnapshotRole)
      if (derived.ok) { derivedSnapshots.push(derived.descriptor); continue }
      if (derived.reason) { errors.push(`--scope-extend ${derived.reason}`); continue }
    }
    errors.push(`--scope-extend 新增資料源必須位於新 scope 子夾：${key}`)
  }
  const priorTemplates = prior.template_hashes ?? {}
  for (const [key, hash] of Object.entries(priorTemplates)) {
    if (!Object.hasOwn(currentTemplates, key)) errors.push(`--scope-extend 不得刪除既有卡 HTML：${key}`)
    else if (currentTemplates[key] !== hash && !refreshScopeDirs.has(scopeDirOf(key))) errors.push(`--scope-extend 不得夾帶既有卡 HTML 漂移：${key}`)
  }
  for (const key of Object.keys(currentTemplates)) {
    if (Object.hasOwn(priorTemplates, key) || inAddedScope(key)) continue
    errors.push(`--scope-extend 新增卡 HTML 必須位於新 scope 子夾：${key}`)
  }

  const allowedNewShared = new Set([...addedRoles].flatMap((role) => RENDER_FILES_BY_ROLE[role] ?? []))
  const priorShared = fingerprintEntryMap(prior.render_fingerprint?.shared)
  const currentShared = fingerprintEntryMap(currentFingerprint.shared)
  for (const [dependencyPath, entry] of priorShared) {
    if (!currentShared.has(dependencyPath)) errors.push(`--scope-extend 不得移除既有 shared renderer dependency：${dependencyPath}`)
    else if (currentShared.get(dependencyPath) !== entry) errors.push(`--scope-extend 不得夾帶既有 shared renderer 漂移：${dependencyPath}`)
  }
  for (const dependencyPath of currentShared.keys()) {
    if (priorShared.has(dependencyPath) || allowedNewShared.has(dependencyPath)) continue
    errors.push(`--scope-extend 新增的 shared renderer dependency 不是新 role 算得出來的：${dependencyPath}`)
  }
  const priorLocal = fingerprintEntryMap(prior.render_fingerprint?.episode_local)
  const currentLocal = fingerprintEntryMap(currentFingerprint.episode_local)
  for (const [dependencyPath, entry] of priorLocal) {
    if (!currentLocal.has(dependencyPath)) errors.push(`--scope-extend 不得移除既有 episode-local renderer：${dependencyPath}`)
    else if (currentLocal.get(dependencyPath) !== entry) errors.push(`--scope-extend 不得夾帶既有 episode-local renderer 漂移：${dependencyPath}`)
  }
  for (const dependencyPath of currentLocal.keys()) {
    if (priorLocal.has(dependencyPath) || inAddedScope(dependencyPath)) continue
    errors.push(`--scope-extend 新增的 episode-local renderer 必須位於新 scope 子夾：${dependencyPath}`)
  }

  // 字型：唯一允許的差異是「新 scope 的 HTML 也宣告了同一支字型」。
  // path／binary sha 仍逐項比對 current 磁碟上的實體檔（collectLocalFontFiles 現算），
  // 所以「宣告來源變多」不會順帶把換過的字型檔洗成新基準。
  const priorFonts = new Map(canonicalFontFileSet(prior.render_fingerprint?.font_files ?? []).map((font) => [font.url, font]))
  const currentFonts = new Map(canonicalFontFileSet(currentFingerprint.font_files).map((font) => [font.url, font]))
  for (const [url, before] of priorFonts) {
    const after = currentFonts.get(url)
    if (!after) { errors.push(`--scope-extend 不得移除既有 @font-face：${url}`); continue }
    if (after.path !== before.path || after.sha256 !== before.sha256) {
      errors.push(`--scope-extend 不得夾帶既有字型 path／binary 漂移：${url}`)
    }
    const lost = before.declared_in.filter((rel) => !after.declared_in.includes(rel))
    if (lost.length) errors.push(`--scope-extend 不得移除既有字型宣告來源：${url}（少了 ${lost.join('、')}）`)
    const gained = after.declared_in.filter((rel) => !before.declared_in.includes(rel) && !inAddedScope(rel))
    if (gained.length) errors.push(`--scope-extend 新增的字型宣告來源必須位於新 scope：${url}（${gained.join('、')}）`)
  }
  for (const [url, after] of currentFonts) {
    if (priorFonts.has(url)) continue
    const outside = after.declared_in.filter((rel) => !inAddedScope(rel))
    if (outside.length) errors.push(`--scope-extend 新字型只能由新 scope HTML 宣告：${url}（${outside.join('、')}）`)
  }

  return {
    errors,
    addedCards,
    addedRoles: [...addedRoles].sort(),
    addedScopeDirs: [...addedScopeDirs].sort(),
    addedRootSources: [...addedRootSources].sort(),
    derivedSnapshots: [...derivedSnapshots].sort((left, right) => left.source_key.localeCompare(right.source_key)),
  }
}

// prior 圖像必須用 current 成品獨立重算像素比對，不是相信 receipt 自己說沒變。
// refreshScopeDirs 內的卡片是唯一例外——它們的內容更新由 scopeRefreshSummary 另外
// 逐項記真實 before/after，這裡只保留「不得刪除」，不強制像素/尺寸/解碼方式不變。
const scopeExtensionPixelErrors = (prior, currentCards, refreshScopeDirs = new Set()) => {
  const errors = []
  const byRel = new Map(currentCards.map((card) => [card.rel, card]))
  for (const priorCard of Array.isArray(prior.cards) ? prior.cards : []) {
    const now = byRel.get(priorCard?.rel)
    if (!now) { errors.push(`--scope-extend prior 卡圖已不存在：${String(priorCard?.rel)}`); continue }
    if (refreshScopeDirs.has(scopeDirOf(priorCard?.rel))) continue
    if (now.method !== priorCard.method) {
      errors.push(`--scope-extend prior 卡圖 ${priorCard.rel} 的解碼方式與 receipt 不同（${priorCard.method}／${now.method}），無法證明未變`)
    } else if (now.hash !== priorCard.hash) {
      errors.push(`--scope-extend prior 卡圖 ${priorCard.rel} 的像素已改變`)
    }
    if (priorCard.size && now.size && priorCard.size !== now.size) {
      errors.push(`--scope-extend prior 卡圖 ${priorCard.rel} 的尺寸已改變`)
    }
  }
  return errors
}

// --refresh-scope 具名子夾的真實變動列表：只收「真的不同」的 before/after sha256，
// 不是相信旗標自己說有改——沒有任何一項真的變、或指定的子夾根本沒東西可比，都是
// no-op scope 操作，跟其他 no-op 擴充一樣要 fail closed。
const scopeRefreshSummary = (prior, refreshScopeDirs, { currentSources, currentTemplates, currentCards }) => {
  const errors = []
  const refreshed = []
  const priorSources = prior.source_hashes ?? {}
  const priorTemplates = prior.template_hashes ?? {}
  const priorCardsByRel = new Map((Array.isArray(prior.cards) ? prior.cards : []).map((card) => [String(card?.rel), card]))
  const currentCardsByRel = new Map(currentCards.map((card) => [card.rel, card]))
  for (const dir of [...refreshScopeDirs].sort()) {
    const changed_sources = {}
    for (const [key, hash] of Object.entries(priorSources)) {
      if (scopeDirOf(key) !== dir) continue
      const after = currentSources[key]
      if (after === undefined || after === hash) continue
      changed_sources[key] = { before_sha256: hash, after_sha256: after }
    }
    const changed_templates = {}
    for (const [key, hash] of Object.entries(priorTemplates)) {
      if (scopeDirOf(key) !== dir) continue
      const after = currentTemplates[key]
      if (after === undefined || after === hash) continue
      changed_templates[key] = { before_sha256: hash, after_sha256: after }
    }
    const changed_cards = {}
    for (const [rel, card] of priorCardsByRel) {
      if (scopeDirOf(rel) !== dir) continue
      const now = currentCardsByRel.get(rel)
      if (!now || now.hash === card.hash) continue
      changed_cards[rel] = { before_sha256: card.hash, after_sha256: now.hash }
    }
    const total = Object.keys(changed_sources).length + Object.keys(changed_templates).length + Object.keys(changed_cards).length
    if (!total) errors.push(`--refresh-scope ${dir} 沒有偵測到任何實際內容變動`)
    refreshed.push({ scope: dir, changed_cards, changed_sources, changed_templates })
  }
  return { errors, refreshed }
}

const buildScopeExtensionSubject = ({
  priorCardRels,
  priorCardRoles,
  priorRenderer,
  currentCardRels,
  currentCardRoles,
  currentRenderer,
  addedCards,
  addedRoles,
  addedRootSources = [],
  derivedSnapshots = [],
  currentSources,
  currentTemplates,
  currentCards,
  visualSignoffSha256,
  cardProcessReceiptSha256,
  refreshedScopes = [],
}) => ({
  schema: 'scope-extension-subject/v1',
  episode: epArg.toUpperCase(),
  before: {
    cards: [...priorCardRels].sort(),
    card_roles: canonicalJsonValue(priorCardRoles),
    renderer: priorRenderer,
  },
  after: {
    cards: [...currentCardRels].sort(),
    card_roles: canonicalJsonValue(currentCardRoles),
    renderer: currentRenderer,
  },
  added_cards: [...addedCards].sort(),
  added_roles: [...addedRoles].sort(),
  added_root_sources: [...new Set(addedRootSources)].sort(),
  derived_snapshots: [...derivedSnapshots]
    .map((item) => canonicalJsonValue(item))
    .sort((left, right) => left.source_key.localeCompare(right.source_key)),
  refreshed_scopes: [...refreshedScopes].sort((left, right) => left.scope.localeCompare(right.scope)),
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
  if (scopeExtend && (!strictReceiptSchema || prior?.schema_version !== 2)) {
    console.error('RECORD 中止：--scope-extend 只接受 EP50+ 且必須已有 schema2 prior baseline。')
    process.exit(2)
  }
  if (scopeExtend && prior !== receiptState.current) {
    console.error('RECORD 中止：working 與 git HEAD receipt 不一致時不得做 scope 擴充；先讓兩者同步。')
    process.exit(1)
  }
  if (!scopeExtend && !rendererRebaseline && episodeNumber >= FRIDAY_RELEASE_SINCE_EPISODE && fridayReleaseStarted()) {
    console.error(`RECORD 中止：${fridayReleaseReceiptRel} 已存在，週五卡已進入升格；普通 --record 不得把升格後的 HTML／card-data／published-calls 洗成新基準。`)
    console.error('  改走 --record --scope-extend --refresh-scope <friday 子夾> --reason <原因> 並附 Codex、Claude 各一份當版復核 --review-evidence。')
    process.exit(1)
  }
  let scopeExtension = null
  if (scopeExtend) {
    // prior 只跟**它自己原本綁定的**卡／role／依賴集合對帳；再由 scopeExtensionErrors
    // 用 current 成品逐項證明那些東西沒動。這兩步取代（而不是放寬）普通 record 的
    // prior-vs-current exact 比對。
    const baselineErrors = priorScopeBaselineErrors(prior)
    if (baselineErrors.length) {
      for (const error of baselineErrors) console.error(`❌ ${error}`)
      console.error('RECORD 中止：prior scope baseline 未通過 schema2 self-validation。')
      process.exit(1)
    }
    const scopeRoleProjection = cardRoleProjection(cards.map((card) => card.rel))
    if (scopeRoleProjection.errors.length) {
      for (const error of scopeRoleProjection.errors) console.error(`❌ ${error}`)
      console.error('RECORD 中止：無法建立 exact current card_roles。')
      process.exit(1)
    }
    scopeExtension = scopeExtensionErrors(prior, {
      currentCardRels: cards.map((card) => card.rel),
      currentRoleMapping: scopeRoleProjection.mapping,
      currentFingerprint: fp,
      currentSources: sources,
      currentTemplates: collectTemplates(),
      refreshScopeDirs: new Set(refreshScopeDirs),
    })
    if (!scopeExtension.addedCards.length && !refreshScopeDirs.length) {
      console.error('RECORD 中止：--scope-extend 沒有新增任何卡圖，也沒有指定 --refresh-scope，無 scope 可擴充。')
      process.exit(2)
    }
    if (scopeExtension.errors.length) {
      for (const error of scopeExtension.errors) console.error(`❌ ${error}`)
      console.error('RECORD 中止：這不是合法的 append-only scope 擴充。')
      process.exit(1)
    }
  } else {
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
  let scopeAudit = null
  if (scopeExtend) {
    const refreshScopeDirSet = new Set(refreshScopeDirs)
    const pixelErrors = scopeExtensionPixelErrors(prior, currentCards, refreshScopeDirSet)
    if (pixelErrors.length) {
      for (const error of pixelErrors) console.error(`❌ ${error}`)
      console.error('RECORD 中止：prior 卡圖未經 current 成品逐張證明未變。')
      process.exit(1)
    }
    let refreshSummary = { errors: [], refreshed: [] }
    if (refreshScopeDirs.length) {
      refreshSummary = scopeRefreshSummary(prior, refreshScopeDirSet, { currentSources: sources, currentTemplates, currentCards })
      if (refreshSummary.errors.length) {
        for (const error of refreshSummary.errors) console.error(`❌ ${error}`)
        console.error('RECORD 中止：--refresh-scope 沒有找到真實內容變動。')
        process.exit(1)
      }
    }
    if (!subjectPreview) try {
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
      visualSignoffSha256 = rendererGateReceipt('visual-signoff.json', 'scope extension')
      cardProcessReceiptSha256 = rendererGateReceipt('card-process-receipt.json', 'scope extension')
    } catch (error) {
      console.error(`RECORD 中止：${error.message}`)
      process.exit(1)
    }
    const subject = buildScopeExtensionSubject({
      priorCardRels: prior.cards.map((card) => card.rel),
      priorCardRoles: prior.card_roles,
      priorRenderer: rendererBefore,
      currentCardRels: cards.map((card) => card.rel),
      currentCardRoles: currentRoleProjection.mapping,
      currentRenderer: rendererAfter,
      addedCards: scopeExtension.addedCards,
      addedRoles: scopeExtension.addedRoles,
      addedRootSources: scopeExtension.addedRootSources,
      derivedSnapshots: scopeExtension.derivedSnapshots,
      currentSources: sources,
      currentTemplates,
      currentCards,
      visualSignoffSha256,
      cardProcessReceiptSha256,
      refreshedScopes: refreshSummary.refreshed,
    })
    const subjectSha256 = canonicalValueSha(subject)
    console.log(`SCOPE_EXTENSION_SUBJECT_SHA256=${subjectSha256}`)
    if (subjectPreview) {
      console.log('PREVIEW_ONLY：未跑 visual-signoff／card-process gate、未驗 review evidence、未寫 receipt；正式 --record 仍全部要過')
      process.exit(3)
    }
    if (rendererReviewEvidenceRels.length !== 2) {
      console.error('RECORD 中止：--scope-extend 必須提供恰好兩份 --review-evidence（Codex 與 Claude 各一份）。')
      process.exit(2)
    }
    try {
      const reviewEvidence = rendererReviewEvidenceRels.map((rel, index) => (
        rendererReviewEvidence(rel, subjectSha256, `--review-evidence[${index}]`, SCOPE_REVIEW_MARKER)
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
      scopeAudit = {
        action: 'scope_extension',
        recorded_at: nowStamp(),
        reason: scopeExtendReason,
        subject,
        subject_sha256: subjectSha256,
        review_evidence: reviewEvidence.map(({ _inode, ...descriptor }) => descriptor)
          .sort((left, right) => left.family.localeCompare(right.family)),
      }
    } catch (error) {
      console.error(`RECORD 中止：scope extension review evidence 無效：${error.message}`)
      process.exit(1)
    }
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
  if (scopeAudit) auditHistory.push({ ...scopeAudit, recorded_at: recordedAt })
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
  if (scopeAudit) {
    if (scopeAudit.subject.added_roles.length) {
      console.log(`  scope 擴充：新增 role ${scopeAudit.subject.added_roles.join('、')}，新增 ${scopeAudit.subject.added_cards.length} 張卡`)
    }
    if (scopeAudit.subject.refreshed_scopes.length) {
      console.log(`  scope 內容更新：${scopeAudit.subject.refreshed_scopes.map((item) => item.scope).join('、')}`)
    }
    console.log(`  prior ${scopeAudit.subject.before.cards.length} 張卡的像素、role、來源、renderer 與字型均逐項比對未變（--refresh-scope 具名範圍除外）`)
  }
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
// EP60+：published-calls.json 只能經由兩方復核過的 derived-snapshot transition 進入 receipt
// （新增 Friday 或具名 refresh Friday）。直接出現在 source_hashes 卻沒有對應 audit，
// 就是被普通 record 或手改帶進來的，沒有人對那一版簽過。
if (!reconciliationMode && episodeNumber >= FRIDAY_RELEASE_SINCE_EPISODE && Object.hasOwn(r.source_hashes ?? {}, 'published-calls.json')) {
  const bound = r.source_hashes['published-calls.json']
  const reviewed = (Array.isArray(r.audit_history) ? r.audit_history : []).some((entry) => entry?.action === 'scope_extension' &&
    (entry.subject?.derived_snapshots ?? []).some((item) => item?.source_key === 'published-calls.json' && item.snapshot_sha256 === bound))
  if (!reviewed) {
    console.error('❌ published-calls.json 在 receipt 裡，但沒有任何兩方復核的 scope_extension derived snapshot 綁這個 sha')
    fail += 1
  }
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
