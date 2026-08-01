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

// ── 主流程 ──────────────────────────────────────────────────
const raw = fs.readFileSync(srtPath, 'utf8')
let cues = parseSrt(raw).map((c) => ({ ...c, text: applyFixes(c.text) }))

// large-v3 偶爾把同一句連吐 N 次（ASR bug，不是主持人重複）。連續完全相同才收斂。
let collapsed = 0
cues = cues.filter((c, i) => {
  if (i > 0 && cues[i - 1].text === c.text) { collapsed++; return false }
  return true
})

const total = cues.length ? cues[cues.length - 1].end : 0
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

const timing = {
  episode: ep,
  source_srt: path.relative(podcastDir, srtPath),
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
    text: c.text,
  })),
}

const md = [
  `# ${ep.toUpperCase()} 逐字稿（真集錄音 · large-v3 · 全長 ${mmss(total)}）`,
  '',
  `> 由 \`tools/build-transcript.mjs\` 從 \`${timing.source_srt}\` 產生，**不要手改**——改了下次重跑會被蓋掉。`,
  '> 專有名詞修正表在 `tools/asr-fixes.json`；**口誤與數字一律保留原樣**，差異列在 `recording-corrections.md`。',
  `> 連續重複的同一句（ASR bug）已收斂 ${collapsed} 句。`,
  '',
  ...cues.map((c) => `[${mmss(c.start)}] ${c.text}`),
  '',
].join('\n')

const mdPath = path.join(podcastDir, ep, `${ep}-逐字稿.md`)
const timingPath = path.join(podcastDir, ep, 'transcript-timing.json')

console.log(`=== ${ep.toUpperCase()} 逐字稿 ===`)
console.log(`全長 ${mmss(total)}（${Math.round(total)} 秒）· ${cues.length} 句 · 收斂重複 ${collapsed} 句`)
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
fs.writeFileSync(timingPath, `${JSON.stringify(timing, null, 2)}\n`)
console.log(`\n寫出 ${path.relative(podcastDir, mdPath)}`)
console.log(`寫出 ${path.relative(podcastDir, timingPath)}`)
