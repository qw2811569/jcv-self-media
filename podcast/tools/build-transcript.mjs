#!/usr/bin/env node
// SRT → 帶時間碼逐字稿 ＋ 每句秒數表。
//
// 為什麼是工具不是手動：短影音挑段的硬規則是「原窗 − 刪除線秒數 ≥ 60 秒」
// （short-video-tagging.md），沒有每句秒數就只能用眼睛猜，EP41 就是這樣標出
// 45 秒的成品。輸出完全由 SRT ＋ asr-fixes.json 決定，會再跑，所以進 runner。
//
// 用法：
//   node tools/build-transcript.mjs ep42 --srt ep42/42最終版.srt
//   node tools/build-transcript.mjs ep42 --srt ... --check   # 只驗不寫
//
// 產出：
//   ep<N>/ep<N>-逐字稿.md        給人看／貼 Notion（每行 [MM:SS]）
//   ep<N>/ep<N>-逐字稿.srt       與逐字稿使用同一批修正後 cue 的字幕
//   ep<N>/transcript-timing.json 給工具算預算（cue 級 start/end/dur/text）

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const ep = argv.find((a) => /^ep\d+$/.test(a))
const arg = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null }
const checkOnly = argv.includes('--check')

if (!ep) {
  console.error('用法：node tools/build-transcript.mjs ep42 --srt <srt 路徑> [--check]')
  process.exit(2)
}
const srtRel = arg('--srt')
if (!srtRel) { console.error('缺 --srt <路徑>'); process.exit(2) }
const srtPath = path.resolve(podcastDir, srtRel)
if (!fs.existsSync(srtPath)) { console.error(`找不到 SRT：${srtPath}`); process.exit(2) }
const correctedSrtPath = path.join(podcastDir, ep, `${ep}-逐字稿.srt`)
if (srtPath === correctedSrtPath) {
  console.error(`輸入 SRT 不得是生成物：${srtRel}；請改用原始 ASR SRT，避免把修正後字幕當 raw evidence。`)
  process.exit(2)
}

// ── SRT 解析 ────────────────────────────────────────────────
const toSec = (stamp) => {
  const m = stamp.trim().match(/^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/)
  if (!m) throw new Error(`時間碼壞掉：${stamp}`)
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000
}

const parseSrt = (raw) => {
  const cues = []
  for (const block of raw.replace(/\r/g, '').trim().split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim() !== '')
    if (lines.length < 2) continue
    const timeIdx = lines.findIndex((l) => l.includes('-->'))
    if (timeIdx < 0) continue
    const [from, to] = lines[timeIdx].split('-->')
    const text = lines.slice(timeIdx + 1).join(' ').trim()
    if (!text) continue
    cues.push({ start: toSec(from), end: toSec(to), text })
  }
  return cues
}

// ── ASR 修正 ────────────────────────────────────────────────
const fixesPath = path.join(podcastDir, 'tools/asr-fixes.json')
const fixTable = JSON.parse(fs.readFileSync(fixesPath, 'utf8'))
// 分兩階段：global 先全部套完，再套集別。
// 不能合併排序——集別修正常常是「global 換完之後才長成那樣」的字串
// （例：global 把 遠東瀛→遠東銀，集別才要把第 40 集那句改回 遠東新），
// 合成一鍋按長度排會讓後者永遠不命中。
const stage = (key) => (fixTable[key] || [])
  .filter(([from, to]) => from !== to)
  .sort((a, b) => b[0].length - a[0].length)   // 同階段內長字串優先，避免短的切斷長的
const STAGES = [['global', stage('global')], [ep, stage(ep)]]
const fixes = STAGES.flatMap(([, list]) => list)

// 連鎖撞車偵測：A 的產物若含 B 的來源字串，B 會再吃一次，結果不是任何人要的。
// （EP42 實例：租群表態→族群表態，再被 族群表→族群風向 吃成「族群風向態」。）
const collisions = []
for (const [, list] of STAGES) {
  for (const [fromA, toA] of list) {
    for (const [fromB, toB] of fixes) {
      if (fromA === fromB) continue
      if (toA.includes(fromB)) collisions.push(`「${fromA}」→「${toA}」 會再被 「${fromB}」→「${toB}」 吃到`)
    }
  }
}

const applied = new Map()
const applyFixes = (s) => {
  let out = s
  for (const [, list] of STAGES) {
    for (const [from, to] of list) {
      if (!out.includes(from)) continue
      const n = out.split(from).length - 1
      applied.set(from, (applied.get(from) || 0) + n)
      out = out.split(from).join(to)
    }
  }
  return out
}

// ── 講者（訪談集才有）─────────────────────────────────────
// 為什麼進 runner 而不是手改成稿：這支檔案每次重跑都從 SRT 重生，手加的「奎叔：」
// 下次會被洗掉。訪談集剪短影音要知道誰在講（EP43 用戶要求），所以講者歸屬得是輸入，
// 不是產物。ep<N>/speakers.json 缺席時行為與以前完全相同。
// 切點用 cue 索引不用時間碼：同一個 mm:ss 秒內可以有兩句不同人講的話
// （EP43 [15:57] 就是「對」跟「喔 那現在還會彈嗎」擠在同一秒），用秒當界切不開。
// `at` 欄位是人可讀的備註，跟 cue 對不上就 fail——防的是有人手改 at 卻忘了改 from_cue。
const speakersPath = path.join(podcastDir, ep, 'speakers.json')
let speakerConf = null
if (fs.existsSync(speakersPath)) {
  speakerConf = JSON.parse(fs.readFileSync(speakersPath, 'utf8'))
}
const validateSpeakers = (cueList) => {
  if (!speakerConf) return
  const names = speakerConf.speakers || {}
  const segs = speakerConf.segments || []
  if (!segs.length) { console.error(`❌ ${ep}/speakers.json 沒有 segments`); process.exit(1) }
  if (segs[0].from_cue !== 0) { console.error(`❌ speakers.json 第一段的 from_cue 必須是 0（現在是 ${segs[0].from_cue}）`); process.exit(1) }
  let prev = -1
  for (const s of segs) {
    if (!names[s.speaker]) { console.error(`❌ speakers.json 用了沒定義的講者：${s.speaker}`); process.exit(1) }
    if (!Number.isInteger(s.from_cue) || s.from_cue <= prev) {
      console.error(`❌ speakers.json 的 from_cue 必須是嚴格遞增的整數，卡在 ${s.from_cue}`); process.exit(1)
    }
    if (s.from_cue >= cueList.length) {
      console.error(`❌ speakers.json 的 from_cue ${s.from_cue} 超出 cue 數（${cueList.length}）——SRT 換過了就要重判講者`); process.exit(1)
    }
    const actual = mmss(cueList[s.from_cue].start)
    if (s.at && s.at !== actual) {
      console.error(`❌ speakers.json cue ${s.from_cue} 的 at 寫 ${s.at}，實際是 ${actual}`); process.exit(1)
    }
    prev = s.from_cue
  }
}
const speakerAtIndex = (i) => {
  if (!speakerConf) return null
  let cur = speakerConf.segments[0]
  for (const s of speakerConf.segments) { if (s.from_cue <= i) cur = s; else break }
  return { key: cur.speaker, name: speakerConf.speakers[cur.speaker] }
}

// ── 主流程 ──────────────────────────────────────────────────
const raw = fs.readFileSync(srtPath, 'utf8')
let cues = parseSrt(raw).map((c) => ({ ...c, text: applyFixes(c.text) }))

// large-v3 偶爾把同一句連吐 N 次。連續完全相同才收斂。
//
// 但「連續完全相同＝ASR bug」是假設不是事實——講者真的會重複自己。EP43 [11:34]
// 「自相不在這裡」就是奎叔真的講了兩次（small 與 large-v3 兩個模型的隔離重轉錄都聽到
// 兩次），被這條規則靜默刪掉。所以：收斂處全部寫進 collapsed-cues.json 供回頭稽核，
// 並讓 ep<N>/keep-repeats.json 可以指名保留。
// large-v3 的另一種故障：把前面十幾秒的整段話重新吐一次，塞進一個 0.14–0.50 秒的 cue。
// 那不是重複（前後文字不完全相同，exact-dedupe 抓不到），是幻覺——0.50 秒講不完 61 個字。
// 刪掉哪些由 ep<N>/drop-cues.json 指名，每筆都要寫依據；指名而沒命中就 fail-closed。
const dropPath = path.join(podcastDir, ep, 'drop-cues.json')
const dropList = fs.existsSync(dropPath) ? JSON.parse(fs.readFileSync(dropPath, 'utf8')).drop || [] : []
const dropHit = new Set()

const keepPath = path.join(podcastDir, ep, 'keep-repeats.json')
const keepList = fs.existsSync(keepPath) ? JSON.parse(fs.readFileSync(keepPath, 'utf8')).keep || [] : []
const keepHit = new Set()
const mmssRaw = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const dropped = []
cues = cues.filter((c) => {
  const at = mmssRaw(c.start)
  const hit = dropList.find((d) => d.at === at && d.text === c.text)
  if (!hit) return true
  dropHit.add(`${at}|${c.text}`)
  dropped.push({ at, dur: Number((c.end - c.start).toFixed(2)), text: c.text, why: hit.why })
  return false
})
const dropMissed = dropList.filter((d) => !dropHit.has(`${d.at}|${d.text}`))
if (dropMissed.length) {
  console.error(`❌ ${ep}/drop-cues.json 有 ${dropMissed.length} 筆沒對上任何 cue：`)
  dropMissed.forEach((d) => console.error(`   [${d.at}] ${d.text}`))
  console.error('   SRT 換過或字串沒跟著 asr-fixes 更新——留著等於以為刪掉了其實沒有。')
  process.exit(1)
}

const collapsedLog = []
cues = cues.filter((c, i) => {
  if (i === 0 || cues[i - 1].text !== c.text) return true
  const at = mmssRaw(c.start)
  const kept = keepList.find((k) => k.at === at && k.text === c.text)
  if (kept) { keepHit.add(`${at}|${c.text}`); return true }
  collapsedLog.push({ at, start: Number(c.start.toFixed(2)), text: c.text })
  return false
})
const collapsed = collapsedLog.length
const keepMissed = keepList.filter((k) => !keepHit.has(`${k.at}|${k.text}`))
if (keepMissed.length) {
  console.error(`❌ ${ep}/keep-repeats.json 有 ${keepMissed.length} 筆沒對上任何被收斂的句子：`)
  keepMissed.forEach((k) => console.error(`   [${k.at}] ${k.text}`))
  console.error('   SRT 換過或時間碼寫錯——留著等於以為保住了其實沒有。')
  process.exit(1)
}

const total = cues.length ? cues[cues.length - 1].end : 0
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const srtStamp = (s) => {
  const totalMs = Math.round(s * 1000)
  const hours = Math.floor(totalMs / 3_600_000)
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000)
  const seconds = Math.floor((totalMs % 60_000) / 1000)
  const millis = totalMs % 1000
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`
}

// 收斂重複句之後才驗：from_cue 指的是最終稿的 cue 序號，不是 SRT 原始序號。
validateSpeakers(cues)

const timing = {
  episode: ep,
  source_srt: path.relative(podcastDir, srtPath),
  corrected_srt: path.relative(podcastDir, correctedSrtPath),
  total_seconds: Math.round(total),
  cue_count: cues.length,
  collapsed_duplicate_cues: collapsed,
  _note: '刪除線預算＝窗內 cue 的 dur 加總；short-video-tagging.md 要求「原窗 − 刪除 ≥ 60 秒」。',
  cues: cues.map((c, i) => ({
    i,
    at: mmss(c.start),
    start: Number(c.start.toFixed(2)),
    end: Number(c.end.toFixed(2)),
    dur: Number((c.end - c.start).toFixed(2)),
    // 每個 cue 都帶講者（md 只在切換時印，但剪短影音是逐 cue 挑的，工具端不能靠往上找）
    ...(speakerConf ? { speaker: speakerAtIndex(i).name } : {}),
    text: c.text,
  })),
}

// md 只在講者切換時印前綴：每行都印會把 476 行洗成雜訊，切換點才是讀者要的資訊。
let lastSpeaker = null
const lines = cues.map((c, i) => {
  const at = `[${mmss(c.start)}]`
  if (!speakerConf) return `${at} ${c.text}`
  const s = speakerAtIndex(i)
  if (s.key === lastSpeaker) return `${at} ${c.text}`
  lastSpeaker = s.key
  return `${at} **${s.name}**：${c.text}`
})

const md = [
  `# ${ep.toUpperCase()} 逐字稿（真集錄音 · large-v3 · 全長 ${mmss(total)}）`,
  '',
  `> 由 \`tools/build-transcript.mjs\` 從 \`${timing.source_srt}\` 產生，**不要手改**——改了下次重跑會被蓋掉。`,
  '> 修正判準是「主持人實際講的 vs 機器辨識的」：ASR 誤聽（含數字）依 `tools/asr-fixes.json` 修正；主持人確實說錯或臨場偏離才保留原話，差異列在 `recording-corrections.md`。',
  `> 同一批修正後 cue 也寫入 \`${timing.corrected_srt}\`；原始 ASR SRT 保留不覆寫。`,
  `> 連續完全相同的句子已收斂 ${collapsed} 句、重疊幻覺 cue 已刪 ${dropped.length} 句` +
    `（逐句證據見 \`collapsed-cues.json\`；講者真的重複的寫進 \`${ep}/keep-repeats.json\` 保留）。`,
  ...(speakerConf
    ? [`> 講者標記來自 \`${ep}/speakers.json\`（訪談集），只在**換人講**時印；每句的講者在 \`transcript-timing.json\`。`]
    : []),
  '',
  ...lines,
  '',
].join('\n')

const correctedSrt = `${cues.map((c, i) => [
  i + 1,
  `${srtStamp(c.start)} --> ${srtStamp(c.end)}`,
  c.text,
].join('\n')).join('\n\n')}\n`

const mdPath = path.join(podcastDir, ep, `${ep}-逐字稿.md`)
const timingPath = path.join(podcastDir, ep, 'transcript-timing.json')
const collapsedPath = path.join(podcastDir, ep, 'collapsed-cues.json')

console.log(`=== ${ep.toUpperCase()} 逐字稿 ===`)
console.log(`全長 ${mmss(total)}（${Math.round(total)} 秒）· ${cues.length} 句 · 收斂重複 ${collapsed} 句`)
if (speakerConf) {
  const tally = new Map()
  cues.forEach((_, i) => { const n = speakerAtIndex(i).name; tally.set(n, (tally.get(n) || 0) + 1) })
  const switches = lines.filter((l) => l.includes('**：')).length
  console.log(`講者：${[...tally].map(([n, k]) => `${n} ${k} 句`).join(' · ')} · 換人 ${switches} 次`)
}
const unused = fixes.filter(([from]) => !applied.has(from))
console.log(`ASR 修正命中 ${applied.size}/${fixes.length} 條`)
if (unused.length) console.log(`  ⚠ 沒命中（本集用不到，或該從表裡拿掉）：${unused.map(([f]) => f).join('、')}`)
if (collisions.length) {
  console.error(`\n❌ 修正表有 ${collisions.length} 組連鎖撞車：`)
  collisions.forEach((c) => console.error(`   ${c}`))
  console.error('   拆開或刪掉其中一條——否則產出的是兩次替換的疊加，不是任何人寫的規則。')
  process.exit(1)
}

if (checkOnly) { console.log('\n--check：只驗不寫'); process.exit(0) }
fs.writeFileSync(mdPath, md)
fs.writeFileSync(correctedSrtPath, correctedSrt)
fs.writeFileSync(timingPath, `${JSON.stringify(timing, null, 2)}\n`)
fs.writeFileSync(collapsedPath, `${JSON.stringify({
  episode: ep,
  _why: '被當成 ASR 重複吐句刪掉的行。刪錯了就把該筆抄進 keep-repeats.json。',
  collapsed: collapsedLog,
  kept_by_keep_repeats: keepList,
  dropped_by_drop_cues: dropped,
}, null, 2)}\n`)
console.log(`\n寫出 ${path.relative(podcastDir, mdPath)}`)
console.log(`寫出 ${path.relative(podcastDir, correctedSrtPath)}`)
console.log(`寫出 ${path.relative(podcastDir, timingPath)}`)
console.log(`寫出 ${path.relative(podcastDir, collapsedPath)}`)
