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

import { inspectCardOutputApplicability } from './lib/card-output-applicability.mjs'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
if (!epArg) { console.error('用法：node tools/check-card-source-alignment.mjs ep42 [--record]'); process.exit(2) }
const epDir = path.join(podcastDir, epArg)
if (!fs.existsSync(epDir)) { console.error(`找不到 ${epArg}/`); process.exit(2) }
const record = process.argv.includes('--record')
const reconcilePublished = process.argv.includes('--reconcile-published')
const arg = (name) => {
  const index = process.argv.indexOf(name)
  return index === -1 ? null : process.argv[index + 1]
}
if (record && reconcilePublished) {
  console.error('❌ --record 與 --reconcile-published 不得同時使用')
  process.exit(2)
}
const receiptPath = path.join(epDir, 'card-render-receipt.json')

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

// 資料源：這集有哪些 canonical artifact
const SOURCES = [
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

const WEEKLY_TAIWAN_WATCH_RENDER_FILES = Object.freeze([
  'tools/collect-weekly-taiwan-watch-calendar.mjs',
  'tools/build-weekly-taiwan-watch.mjs',
  'tools/render-weekly-taiwan-watch.mjs',
  'tools/lib/weekly-taiwan-watch.mjs',
  'tools/lib/weekly-taiwan-watch-render.mjs',
])

const renderFingerprint = (activeRoles = []) => {
  // **只收會影響 render 出來的畫面的東西。**
  // QA checker 不影響畫面——把它算進指紋的話，改檢查程式就會讓所有卡的綁定失效，
  // 那是誤報（實測踩過：新增 card-qa-base.mjs 後 EP40 的 receipt 立刻失效）。
  const common = [
    'tools/render-card.mjs',
    'tools/lib/card-render.mjs',
    'tools/lib/episode-artifacts.mjs',
  ]
  const byRole = {
    friday_carousel: [
      // EP48 friday carousel 的主要 renderer 仍在 episode-local shot.mjs；
      // displayStockName 會改公開股票名稱，必須跟著像素 provenance 綁定。
      'tools/lib/stock-display-name.mjs',
    ],
    weekly_taiwan_watch: WEEKLY_TAIWAN_WATCH_RENDER_FILES,
    weekly_event_review: WEEKLY_TAIWAN_WATCH_RENDER_FILES,
    weekly_scorecard: [
      'tools/gen-weekly-scorecard.mjs',
      'tools/lib/scorecard-render.mjs',
      'tools/lib/scorecard-sources.mjs',
      'tools/lib/correction-display-decisions.mjs',
    ],
    sector_board: [
      'tools/gen-sector-card.mjs',
      'tools/lib/sector-card-window.mjs',
    ],
  }
  // 沒有 manifest／角色對不上時 fail-safe：維持舊版把所有共用 renderer 都綁住。
  const roleFiles = activeRoles.length
    ? activeRoles.flatMap((role) => byRole[role] ?? Object.values(byRole).flat())
    : Object.values(byRole).flat()
  const parts = []
  for (const f of [...new Set([...common, ...roleFiles])]) {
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
  return { shared: parts, episode_local: local.sort() }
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
  const url = arg('--url')
  const reviewedBy = arg('--reviewed-by')
  const confirmedBy = arg('--confirmed-by')
  const reason = arg('--reason')
  const missing = [
    ['--url', url],
    ['--reviewed-by', reviewedBy],
    ['--confirmed-by', confirmedBy],
    ['--reason', reason],
  ].filter(([, value]) => !String(value ?? '').trim()).map(([flag]) => flag)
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

  const prior = fs.existsSync(receiptPath) ? JSON.parse(fs.readFileSync(receiptPath, 'utf8')) : null
  const priorHistory = prior?.superseded_receipts ?? []
  const priorBody = prior ? Object.fromEntries(Object.entries(prior).filter(([key]) => key !== 'superseded_receipts')) : null
  const recordedAt = nowStamp()
  const fp = renderFingerprint(rolesForCards(cards.map((card) => card.rel)))
  const receipt = {
    _purpose: '已公開 artifact 的追認綁定：以 issuance snapshot exact 綁 current HTML／PNG，再記錄 current source state 供後續 drift 檢查；不冒充 source→PNG 出圖 provenance。',
    _decoded_note: 'output hash 用解碼後的像素，不是檔案 bytes；另以 published-calls.assets 的檔案 sha256／bytes 鎖定公開 artifact identity。',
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
    render_fingerprint: fp,
    cards: cards.map((card) => ({ rel: card.rel, ...decodedHash(card.abs) })),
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
  const receipt = {
    _purpose: '卡圖 ↔ 資料源的綁定。只 hash PNG／JPEG 檔案的話，用錯資料 render 的圖只要沒人動它就永遠通過。',
    _decoded_note: 'output hash 用解碼後的像素，不是檔案 bytes——PNG 重壓縮或 JPEG metadata 改寫會換 bytes但畫面可能不變，用檔案 hash 會製造假警報。',
    episode: epArg.toUpperCase(),
    recorded_at: nowStamp(),
    source_hashes: sources,
    template_hashes: collectTemplates(),
    render_fingerprint: fp,
    cards: cards.map((c) => ({ rel: c.rel, ...decodedHash(c.abs) })),
  }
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
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  console.log(`RECORDED: ${epArg.toUpperCase()} ${cards.length} 張卡`)
  console.log(`  資料源 ${Object.keys(sources).length} 份：${Object.keys(sources).join('、')}`)
  console.log(`  像素 hash 方式：${receipt.cards[0]?.method}`)
  process.exit(0)
}

console.log(`=== 卡圖 ↔ 資料源綁定（${epArg.toUpperCase()}）===\n`)
if (!fs.existsSync(receiptPath)) {
  console.error(`❌ 沒有 card-render-receipt.json — ${cards.length} 張卡圖沒有綁到任何資料版本`)
  console.error('   這正是 Codex R25 點名的真 P0：未綁資料版本的公開 PNG 仍可 release。')
  console.error(`   產生：node tools/check-card-source-alignment.mjs ${epArg} --record`)
  process.exit(1)
}
let r
try {
  r = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
} catch (error) {
  console.error(`❌ card-render-receipt.json 不是合法 JSON：${error.message}`)
  process.exit(1)
}
if (!r || typeof r !== 'object' || Array.isArray(r)) {
  console.error('❌ card-render-receipt.json 必須是 JSON object')
  process.exit(1)
}
let fail = 0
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
      !String(meta.publication_url ?? '').trim() || !String(meta.confirmed_by ?? '').trim() ||
      !String(meta.reviewed_by ?? '').trim() || !String(meta.reason ?? '').trim()) {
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
if (srcAdded.length) {
  console.error(`❌ 新增了 ${srcAdded.join('、')}，沒被這份 receipt 涵蓋`)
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
const sharedDrift = fpNow.shared.some((item) => expectedShared.get(item.split(':')[0]) !== item)
const localDrift = JSON.stringify(fpNow.episode_local) !== JSON.stringify(r.render_fingerprint?.episode_local ?? [])
if (sharedDrift || localDrift) {
  console.error('❌ renderer 指紋變了（共用 renderer 或 episode-local shot.mjs 被改過）')
  console.error(`   ${driftInstruction}`)
  fail += 1
} else console.log('renderer 指紋：✅ 未變')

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
