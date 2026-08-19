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
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
if (!epArg) { console.error('用法：node tools/check-card-source-alignment.mjs ep42 [--record]'); process.exit(2) }
const epDir = path.join(podcastDir, epArg)
if (!fs.existsSync(epDir)) { console.error(`找不到 ${epArg}/`); process.exit(2) }
const record = process.argv.includes('--record')
const receiptPath = path.join(epDir, 'card-render-receipt.json')
const hasWeeklyTaiwanWatch = fs.existsSync(path.join(epDir, '每週台股大小事'))

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

// 資料源：這集有哪些 canonical artifact
const SOURCES = [
  'sector-board.json',
  'market-pack.json',
  'published-calls.json',
  'biaotai-scan.json',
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
// 「每週台股大小事」另有 machine-owned calendar 與 human-owned editorial 兩個 seam，
// 兩份都必須進 receipt；只綁 merge 後的 card-data 會讓上游漂移晚一關才被看見。
{
  const walk = (d, prefix = '') => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) walk(path.join(d, e.name), rel)
      else if (
        prefix && (
          e.name === 'card-data.json' ||
          (prefix.split('/').includes('每週台股大小事') && ['calendar-feed.json', 'calendar.json', 'editorial.json'].includes(e.name))
        )
      ) sources[rel] = sha(fs.readFileSync(path.join(d, e.name)))
    }
  }
  walk(epDir)
}

// 卡 HTML 是 render 的輸入。只驗像素的話，改 HTML 沒重 render 時卡圖與原始檔不同步、gate 照樣過。
// 舊 receipt 沒有這個欄位就跳過比對（新增鍵不該讓既有 receipt 失效 — ep40 的 shared 指紋
// 從 2 項擴到 6 項就是這樣變成誤報的）。
const collectTemplates = () => {
  const out = {}
  const walk = (d, prefix = '') => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name))) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) walk(path.join(d, e.name), rel)
      else if (/\.html$/i.test(e.name)) out[rel] = sha(fs.readFileSync(path.join(d, e.name)))
    }
  }
  walk(epDir)
  return out
}

// render fingerprint：同一份資料換 renderer／字型會出不同圖，那不是 drift 是版本
const renderFingerprint = () => {
  // **只收會影響 render 出來的畫面的東西。**
  // QA checker 不影響畫面——把它算進指紋的話，改檢查程式就會讓所有卡的綁定失效，
  // 那是誤報（實測踩過：新增 card-qa-base.mjs 後 EP40 的 receipt 立刻失效）。
  const sharedFiles = [
    'tools/render-card.mjs',
    'tools/lib/card-render.mjs',
    'tools/gen-sector-card.mjs',
    'tools/gen-weekly-scorecard.mjs',
    'tools/lib/episode-artifacts.mjs',
    'tools/lib/scorecard-render.mjs',
  ]
  // 系列 renderer 只會影響含該系列的集數。若無條件加入 shared 指紋，
  // 新系列上線會把所有歷史集的 receipt 打紅，製造與畫面無關的假警報。
  if (hasWeeklyTaiwanWatch) {
    sharedFiles.push(
      'tools/render-weekly-taiwan-watch.mjs',
      'tools/lib/weekly-taiwan-watch.mjs',
      'tools/lib/weekly-taiwan-watch-render.mjs',
    )
  }
  const parts = []
  for (const f of sharedFiles) {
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
const decodeWithFfmpeg = (file) => {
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
  return { hash: sha(rgba), size, method: 'ffmpeg_rgba_pixels', pixel_format: 'rgba8-v1' }
}

const decodeWithPillow = (file) => {
  const py = `
from PIL import Image
import hashlib,sys
im=Image.open(sys.argv[1]).convert('RGBA')
print(hashlib.sha256(im.tobytes()).hexdigest())
print(f'{im.size[0]}x{im.size[1]}')
`
  const out = execFileSync(
    'python3',
    ['-c', py, file],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  ).trim().split('\n')
  return { hash: out[0], size: out[1], method: 'rgba_pixels', pixel_format: 'rgba8-v1' }
}

const decoders = new Map([
  ['ffmpeg_rgba_pixels', decodeWithFfmpeg],
  ['rgba_pixels', decodeWithPillow],
])

const decodedHash = (file, preferredMethod = null) => {
  if (preferredMethod === 'file_bytes_fallback') {
    throw new Error('舊 receipt 使用 file_bytes_fallback，不能當作解碼後像素證明')
  }
  if (preferredMethod) {
    const decode = decoders.get(preferredMethod)
    if (!decode) throw new Error(`receipt decoder 不支援：${preferredMethod}`)
    try { return decode(file) } catch {
      throw new Error(`receipt 指定的 decoder ${preferredMethod} 目前不可用`)
    }
  }
  const failures = []
  for (const [method, decode] of decoders) {
    try { return decode(file) } catch { failures.push(method) }
  }
  throw new Error(`找不到可用的 RGBA decoder：${failures.join('、')}`)
}

const collectCards = () => {
  const out = []
  const walk = (d, prefix = '') => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(d, e.name)
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) walk(abs, rel)
      else if (/\.(?:png|jpe?g)$/i.test(e.name)) out.push({ rel, abs })
    }
  }
  walk(epDir)
  return out
}

const cards = collectCards()
if (!cards.length) { console.log(`${epArg} 沒有卡圖 — 資料綁定不適用`); process.exit(0) }

if (record) {
  const fp = renderFingerprint()
  let decodedCards
  try {
    decodedCards = cards.map((c) => ({ rel: c.rel, ...decodedHash(c.abs) }))
  } catch (error) {
    console.error(`RECORD 中止：${error.message}`)
    console.error('  receipt 必須綁解碼後 RGBA 像素，不能退化成檔案 bytes。')
    process.exit(1)
  }
  const receipt = {
    _purpose: '卡圖 ↔ 資料源的綁定。只 hash PNG／JPEG 檔案的話，用錯資料 render 的圖只要沒人動它就永遠通過。',
    _decoded_note: 'output hash 用解碼後的像素，不是檔案 bytes——PNG 重壓縮或 JPEG metadata 改寫會換 bytes但畫面可能不變，用檔案 hash 會製造假警報。',
    episode: epArg.toUpperCase(),
    recorded_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
    source_hashes: sources,
    template_hashes: collectTemplates(),
    render_fingerprint: fp,
    cards: decodedCards,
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
const r = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
let fail = 0

// 1. 資料源有沒有變（卡是不是用舊資料做的）
const srcChanged = Object.entries(sources).filter(([f, h]) => r.source_hashes?.[f] && r.source_hashes[f] !== h)
const srcAdded = Object.keys(sources).filter((f) => !(f in (r.source_hashes ?? {})))
// receipt 記過的資料源被刪掉 ＝ 卡圖再也對不回任何版本，比「內容變了」更嚴重，不能只 warn
const srcGone = Object.keys(r.source_hashes ?? {}).filter((f) => !(f in sources))
console.log(`資料源 ${Object.keys(sources).length} 份`)
if (srcChanged.length) {
  console.error(`❌ ${srcChanged.length} 份資料源在出圖後變過：${srcChanged.map(([f]) => f).join('、')}`)
  console.error('   卡上的數字來自舊資料。重跑 render 後重新 --record。')
  fail += 1
} else console.log('   ✅ 與出圖時一致')
if (srcGone.length) {
  console.error(`❌ ${srcGone.length} 份 receipt 記過的資料源已不存在：${srcGone.join('、')}`)
  console.error('   卡圖對不回任何資料版本了。')
  fail += 1
}
if (srcAdded.length) {
  console.error(`❌ 新增了 ${srcAdded.join('、')}，沒被這份 receipt 涵蓋`)
  console.error('   新資料源進來就該重跑 --record，否則它對卡圖的影響沒被綁住。')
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
    console.error(`❌ 卡 HTML ${bad.length} 項與出圖時不一致（改了原始檔卻沒重跑 render，卡圖會是舊的）`)
    for (const b of bad) console.error(`   ${b}`)
    fail += 1
  } else console.log(`卡 HTML ${Object.keys(now).length} 份\n   ✅ 與出圖時一致`)
} else {
  console.log('卡 HTML：舊 receipt 沒有這個欄位，跳過（重跑 --record 後就會納入）')
}

const fpNow = JSON.stringify(renderFingerprint())
if (fpNow !== JSON.stringify(r.render_fingerprint)) {
  console.error('❌ renderer 指紋變了（共用 renderer 或 episode-local shot.mjs 被改過）')
  console.error('   同一份資料換 renderer 會出不同圖 — 重 render 後重新 --record')
  fail += 1
} else console.log('renderer 指紋：✅ 未變')

// 3. 像素有沒有變
const recorded = new Map((r.cards ?? []).map((c) => [c.rel, c]))
const now = new Map()
const decoderErrors = []
for (const card of cards) {
  const prior = recorded.get(card.rel)
  try {
    now.set(card.rel, decodedHash(card.abs, prior?.method ?? null))
  } catch (error) {
    decoderErrors.push(`${card.rel}：${error.message}`)
  }
}
if (decoderErrors.length) {
  console.error(`❌ ${decoderErrors.length} 張卡無法用 receipt 的像素方法驗證`)
  for (const error of decoderErrors) console.error(`   ${error}`)
  fail += 1
}
const pxChanged = [...now].filter(([rel, v]) => recorded.has(rel) && recorded.get(rel).hash !== v.hash)
const pxMetadataChanged = [...now].filter(([rel, value]) => {
  const prior = recorded.get(rel)
  if (!prior) return false
  const priorFormat = prior.pixel_format ?? (prior.method === 'file_bytes_fallback' ? 'file-bytes' : 'rgba8-v1')
  return priorFormat !== value.pixel_format || (prior.size && prior.size !== value.size)
})
const currentCardPaths = new Set(cards.map((card) => card.rel))
const pxMissing = [...recorded.keys()].filter((rel) => !currentCardPaths.has(rel))
const pxNew = [...now.keys()].filter((rel) => !recorded.has(rel))
const methods = [...new Set([...now.values()].map((value) => value.method))]
console.log(`卡圖 ${cards.length} 張（${methods.join('、') || '無可用 decoder'}）`)
if (pxChanged.length) { console.error(`❌ ${pxChanged.length} 張畫面變了：${pxChanged.map(([r_]) => r_).join('、')}`); fail += 1 }
if (pxMetadataChanged.length) { console.error(`❌ ${pxMetadataChanged.length} 張像素格式或尺寸與 receipt 不一致：${pxMetadataChanged.map(([r_]) => r_).join('、')}`); fail += 1 }
if (pxNew.length) { console.error(`❌ ${pxNew.length} 張沒被 receipt 涵蓋：${pxNew.join('、')}`); fail += 1 }
if (pxMissing.length) {
  console.error(`❌ receipt 裡有 ${pxMissing.length} 張卡圖已不存在：${pxMissing.join('、')}`)
  console.error('   公開過的卡圖被刪＝那份綁定失效，要嘛把圖找回來，要嘛重跑 --record 並說明為什麼刪。')
  fail += 1
}
if (!decoderErrors.length && !pxChanged.length && !pxMetadataChanged.length && !pxNew.length && !pxMissing.length) {
  console.log('   ✅ 與出圖時一致')
}

if (fail) { console.error(`\nFAIL: ${fail} 項 — 卡圖與資料源不同步`); process.exit(1) }
console.log('\nPASS: 卡圖綁定的資料源、renderer、像素三者皆與出圖時一致')
