#!/usr/bin/env node
// bind-recording.mjs — 把錄音綁到它實際錄的那一版稿與卡（P0-9）
//
// 為什麼要這支（Codex R25 latent P0-6 · 三方簽字）：
//   最終 manifest 沒有 audio hash、錄音當下的 draft hash、時長或主持人 sign-off。
//   **錄了 vN-1 後又改 vN → 卡／Notion 是 vN、聲音還是 vN-1 → 聽眾聽到不同代號、日期或立場。**
//   目前唯一防線是主持人最後人工聽過，那是紀律不是機制。
//
// 綁定的意思：錄音當下，把「這段聲音」＋「當時的稿」＋「當時的卡」三者的指紋一起蓋章。
// 之後任何一邊被改動，`--verify` 就會指出是哪一邊漂了。
//
// 用法：
//   node tools/bind-recording.mjs ep40 --audio ep40/EP40.mp3 [--by 奎叔]
//   node tools/bind-recording.mjs ep40 --verify
//   node tools/bind-recording.mjs ep42 --exclude 財報開獎 --exclude 循環融資 --reason "錄音沒講到這兩組"
//
// ⚠ --exclude 是 2026-08-02 補的。原本假設「ep<N>/ 底下所有卡都是這支錄音講過的」，
// 但 EP42 有三組卡，其中兩組是錄完之後才額外做的 IG 素材——錄音裡一個字都沒提到力成、台達電。
// 舊模型下只有兩條路：重綁（＝謊稱錄音背書了這些卡）或退回改動（＝不能做額外素材）。
// 兩條都錯。額外素材要能明文標成 out-of-scope，並記下理由，讓 verify 不再假裝它被背書過。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
if (!epArg) {
  console.error('用法：node tools/bind-recording.mjs ep40 --audio <mp3> [--by <人>]｜--verify')
  process.exit(2)
}
const epDir = path.join(podcastDir, epArg)
const bindPath = path.join(epDir, 'recording-binding.json')
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const arg = (name) => { const i = process.argv.indexOf(name); return i !== -1 ? process.argv[i + 1] : null }

// 綁定對象：稿 + 上架文案 + 所有卡（HTML 與圖）。少綁任何一項，那一項就能無聲漂走。
//
// 卡的擺法兩種都有：EP40 放子目錄（下週族群風向/*.png）、EP39 放頂層（EP39-本週族群榜-*.jpg）。
// 只掃子目錄或只認 .png 會靜默漏掉整批卡——那正是這支要堵的洞，不能自己犯。
const CARD_EXT = /\.(png|jpe?g|webp|html)$/i
const kindOf = (f) => (/\.html$/i.test(f) ? 'card_html' : 'card_image')
const collectTargets = () => {
  const out = []
  for (const rel of ['draft.md', 'title-and-description.md', 'rundown.md', 'research.md']) {
    const p = path.join(epDir, rel)
    if (fs.existsSync(p)) out.push({ kind: 'text', rel, sha256: sha(p), bytes: fs.statSync(p).size })
  }
  const walk = (dir, prefix) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(dir, d.name)
      const rel = prefix ? `${prefix}/${d.name}` : d.name
      if (d.isDirectory()) { walk(abs, rel); continue }
      if (!CARD_EXT.test(d.name)) continue
      out.push({ kind: kindOf(d.name), rel, sha256: sha(abs), bytes: fs.statSync(abs).size })
    }
  }
  walk(epDir, '')
  return out
}

// 時長：有 ffprobe 就用，沒有就誠實留 null。不要用檔案大小猜——bitrate 會變。
// ffprobe 常裝在 homebrew 但不在 sandbox PATH 裡（EP42 前每一集都因此留 null，
// 害「稿長 vs 實錄」沒有基準線）。所以自己找，不靠呼叫端的 PATH。
const FFPROBE_CANDIDATES = ['ffprobe', '/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe']
const probeDuration = (audioPath) => {
  for (const bin of FFPROBE_CANDIDATES) {
    try {
      const out = execFileSync(bin, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', audioPath], { encoding: 'utf8' })
      const secs = Number(out.trim())
      if (Number.isFinite(secs)) return Math.round(secs)
    } catch { /* 換下一個候選 */ }
  }
  return null
}

if (process.argv.includes('--verify')) {
  if (!fs.existsSync(bindPath)) {
    console.error(`BLOCK: ${epArg} 沒有 recording-binding.json — 錄音沒有綁到任何一版稿與卡。`)
    console.error('  這代表「聲音講的」與「卡上寫的」之間沒有任何機械關聯。錄完先跑：')
    console.error(`  node tools/bind-recording.mjs ${epArg} --audio <mp3>`)
    process.exit(1)
  }
  const b = JSON.parse(fs.readFileSync(bindPath, 'utf8'))
  console.log(`=== ${epArg.toUpperCase()} 錄音綁定驗證（綁定於 ${b.bound_at}）===\n`)
  const audioPath = path.join(podcastDir, b.audio.rel)
  let fail = 0
  if (!fs.existsSync(audioPath)) {
    console.error(`❌ 音檔不見了：${b.audio.rel}`)
    fail += 1
  } else if (sha(audioPath) !== b.audio.sha256) {
    console.error(`❌ 音檔被換過：${b.audio.rel}`)
    console.error('   綁定時的指紋與現在不符 — 重錄過就要重跑綁定，不能沿用舊綁定')
    fail += 1
  } else {
    console.log(`✅ 音檔一致 ${b.audio.rel}（${b.audio.duration_seconds ? `${Math.floor(b.audio.duration_seconds / 60)} 分 ${b.audio.duration_seconds % 60} 秒` : '時長未知'}）`)
  }
  const skip = b.out_of_scope?.paths ?? []
  const covered = (rel) => !skip.some((x) => rel === x || rel.startsWith(`${x}/`))
  const now = new Map(collectTargets().filter((t) => covered(t.rel)).map((t) => [t.rel, t.sha256]))
  if (skip.length) console.log(`（不在錄音範圍：${skip.join('、')} — ${b.out_of_scope.reason}）\n`)
  const drifted = []
  for (const t of b.targets) {
    const cur = now.get(t.rel)
    if (cur === undefined) drifted.push([t.rel, '檔案已刪除'])
    else if (cur !== t.sha256) drifted.push([t.rel, '內容改過'])
  }
  const added = [...now.keys()].filter((rel) => !b.targets.some((t) => t.rel === rel))
  if (drifted.length) {
    console.error(`\n❌ 錄音後有 ${drifted.length} 項漂走了：`)
    for (const [rel, why] of drifted) console.error(`   ${rel} — ${why}`)
    console.error('   聲音還是舊的，卡／稿已經是新的 → 聽眾會聽到跟卡上不一樣的東西。')
    console.error('   要嘛重錄後重綁，要嘛把改動退回。')
    fail += 1
  } else {
    console.log(`✅ ${b.targets.length} 項稿與卡全部與錄音當下一致`)
  }
  if (added.length) {
    console.warn(`\n⚠ 綁定後新增了 ${added.length} 個檔（沒進綁定範圍）：`)
    for (const rel of added.slice(0, 6)) console.warn(`   ${rel}`)
    console.warn('   新增本身不代表錯，但這些檔的內容沒有被錄音背書。')
  }
  if (!b.signed_off_by) {
    console.warn('\n⚠ 沒有主持人 sign-off — 機械指紋只能證明檔沒被動過，證明不了「聽起來對」。')
  }
  if (fail) { console.error('\nFAIL: 錄音與稿／卡不同步'); process.exit(1) }
  console.log('\nPASS: 錄音與當下的稿、卡完全綁定')
  process.exit(0)
}

const audioRel = arg('--audio')
if (!audioRel) { console.error('缺 --audio <mp3 路徑>'); process.exit(2) }
const audioAbs = path.resolve(podcastDir, audioRel.startsWith(epArg) ? audioRel : path.join(epArg, audioRel))
if (!fs.existsSync(audioAbs)) { console.error(`找不到音檔 ${audioAbs}`); process.exit(2) }

const excludes = process.argv.reduce((acc, a, i) => (a === '--exclude' && process.argv[i + 1] ? [...acc, process.argv[i + 1]] : acc), [])
const excludeReason = (() => { const i = process.argv.indexOf('--reason'); return i !== -1 ? process.argv[i + 1] : null })()
const inScope = (rel) => !excludes.some((x) => rel === x || rel.startsWith(`${x}/`))
if (excludes.length && !excludeReason) { console.error('❌ --exclude 必須同時給 --reason，說明為什麼這組沒被錄音涵蓋'); process.exit(2) }
const targets = collectTargets().filter((t) => inScope(t.rel))
const duration = probeDuration(audioAbs)
const binding = {
  _purpose: '錄音 × 稿 × 卡 的三方指紋綁定。錄完立刻跑，之後任一邊改動 --verify 會指出是哪一邊漂了。',
  episode: epArg.toUpperCase(),
  bound_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
  audio: {
    rel: path.relative(podcastDir, audioAbs),
    sha256: sha(audioAbs),
    bytes: fs.statSync(audioAbs).size,
    duration_seconds: duration,
    duration_source: duration === null ? '（ffprobe 不可用，時長未知——不用檔案大小猜，bitrate 會變）' : 'ffprobe',
  },
  targets,
  out_of_scope: excludes.length ? { paths: excludes, reason: excludeReason } : null,
  signed_off_by: arg('--by'),
  signed_off_note: arg('--by') ? '主持人已聽過成品' : null,
}
fs.writeFileSync(bindPath, `${JSON.stringify(binding, null, 2)}\n`)
console.log(`BOUND: ${epArg.toUpperCase()} 錄音已綁定 ${targets.length} 項稿與卡`)
console.log(`  音檔 ${binding.audio.rel}（${duration ? `${Math.floor(duration / 60)} 分 ${duration % 60} 秒` : '時長未知'}）`)
console.log(`  指紋 ${binding.audio.sha256.slice(0, 16)}…`)
if (!binding.signed_off_by) console.log('  ⚠ 未帶 --by：機械綁定完成，但沒有人聽過的紀錄')
