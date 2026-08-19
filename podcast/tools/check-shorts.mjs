#!/usr/bin/env node
// 短影音挑段 gate。驗 `ep<N>/shorts.json` 對得上 `ep<N>/transcript-timing.json`。
//
// 為什麼要這支：short-video-tagging.md 的一般規則是「原窗 − 刪除線 ≥ 60 秒」，
// EP41 沒算預算標完剩 45 秒。這種「輸出由輸入完全決定又會再跑」的檢查
// 不該靠人每次重算（CLAUDE.md 鐵律 15）。
// 使用者明確指定的超短版必須另標 ultrashort:true，不能默默放寬所有片。
//
// 為什麼標記不寫進逐字稿：逐字稿由 build-transcript.mjs 生成，手標會在重跑時被蓋掉。
// 所以段落規格住 shorts.json，要給 Notion 的標註版由 render-shorts.mjs 產生。
//
// 用法：node tools/check-shorts.mjs ep42

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ep = process.argv[2]
if (!ep || !/^ep\d+$/.test(ep)) { console.error('用法：node tools/check-shorts.mjs ep42'); process.exit(2) }

const read = (rel) => {
  const p = path.join(podcastDir, ep, rel)
  if (!fs.existsSync(p)) { console.error(`❌ 缺 ${ep}/${rel}`); process.exit(1) }
  return JSON.parse(fs.readFileSync(p, 'utf8'))
}

const timing = read('transcript-timing.json')
const shorts = read('shorts.json')
const byIdx = new Map(timing.cues.map((c) => [c.i, c]))

const errors = []
const warns = []
const push = (m) => errors.push(m)

// ── 規範常數（改這裡＝改規範，要同步改 short-video-tagging.md）──
const MIN_SEC = 60
const ULTRASHORT_MIN_SEC = 20
const MAX_SEC = 90
const MIN_CLIPS = 3
const MAX_CLIPS = 4
const HOOK_SEC = 8            // 鉤子必須落在前 8 秒內
const TITLE_MAX = 20

// 標題禁用：破折號、買賣指令詞
const TITLE_BANNED = [/—/, /──/, /--/, /買進/, /賣出/, /進場/, /出場/, /加碼/, /減碼/, /可以買/, /別買/, /該買/, /該賣/]

const clips = shorts.clips || []
if (clips.length < MIN_CLIPS || clips.length > MAX_CLIPS) {
  push(`支數 ${clips.length}，規範要求 ${MIN_CLIPS}-${MAX_CLIPS} 支（寧缺勿濫）`)
}

// 含錯誤數字的句子不得入片
const correctionsPath = path.join(podcastDir, ep, 'recording-corrections.md')
const badNumberCues = new Set()
if (fs.existsSync(correctionsPath)) {
  const corr = fs.readFileSync(correctionsPath, 'utf8')
  // §0 表格裡被標 ⚠ 的列，抓第一格引號內的原話去比對逐字稿。
  // 格式是 `| ⚠ 「他實際講的話」 | 正確值 | 說明 |`——⚠ 跟引號在同一格，
  // 且引號內可能有 markdown 粗體與空白，比對前一律正規化掉。
  const norm = (s) => s.replace(/[*\s,，]/g, '')
  for (const line of corr.split('\n')) {
    if (!line.startsWith('|') || !line.includes('⚠')) continue
    const m = line.match(/[「『]([^」』]+)[」』]/)
    if (!m) continue
    const spoken = norm(m[1])
    if (spoken.length < 4) continue      // 太短會誤傷
    for (const c of timing.cues) {
      if (norm(c.text).includes(spoken)) badNumberCues.add(c.i)
    }
  }
}

const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

clips.forEach((clip, n) => {
  const tag = `#${clip.n ?? n + 1}`
  const { from_cue: from, to_cue: to } = clip
  if (typeof from !== 'number' || typeof to !== 'number') { push(`${tag} 缺 from_cue/to_cue`); return }
  if (!byIdx.has(from) || !byIdx.has(to)) { push(`${tag} cue 索引超出範圍（${from}-${to}）`); return }
  if (to < from) { push(`${tag} to_cue < from_cue`); return }

  const window = timing.cues.filter((c) => c.i >= from && c.i <= to)
  const rawSec = Number((byIdx.get(to).end - byIdx.get(from).start).toFixed(2))

  // 刪除預算：整句刪＝扣整句 dur；部分刪＝按字數比例折算
  const cuts = clip.cuts || []
  let cutSec = 0
  for (const cut of cuts) {
    const c = byIdx.get(cut.cue)
    if (!c) { push(`${tag} 刪除清單指到不存在的 cue ${cut.cue}`); continue }
    if (c.i < from || c.i > to) { push(`${tag} 刪除清單的 cue ${cut.cue} 不在窗內`); continue }
    if (cut.whole) { cutSec += c.dur; continue }
    if (!cut.text) { push(`${tag} cue ${cut.cue} 非整句刪但沒寫 text`); continue }
    if (!c.text.includes(cut.text)) { push(`${tag} cue ${cut.cue} 找不到要刪的字串「${cut.text}」`); continue }
    cutSec += c.dur * (cut.text.length / c.text.length)
  }
  cutSec = Number(cutSec.toFixed(2))
  const finalSec = Number((rawSec - cutSec).toFixed(2))

  // ① 成品長度。超短版是明示例外，兩個長度帶不重疊。
  const hasUltrashortKey = Object.prototype.hasOwnProperty.call(clip, 'ultrashort')
  if (hasUltrashortKey && clip.ultrashort !== true) {
    push(`${tag} ultrashort 必須是 boolean true；不用超短版請移除欄位`)
  }
  if (clip.ultrashort === true) {
    if (finalSec < ULTRASHORT_MIN_SEC) {
      push(`${tag} 超短版成品 ${finalSec}s < ${ULTRASHORT_MIN_SEC}s（原窗 ${rawSec}s − 刪 ${cutSec}s）`)
    } else if (finalSec >= MIN_SEC) {
      push(`${tag} ultrashort 旗標與秒數不符：成品 ${finalSec}s ≥ ${MIN_SEC}s，請移除旗標`)
    }
  } else if (finalSec < MIN_SEC) {
    push(`${tag} 成品 ${finalSec}s < ${MIN_SEC}s（原窗 ${rawSec}s − 刪 ${cutSec}s）。刪太多、窗太短，或缺 ultrashort:true`)
  } else if (finalSec > MAX_SEC) {
    push(`${tag} 成品 ${finalSec}s > ${MAX_SEC}s（原窗 ${rawSec}s − 刪 ${cutSec}s）。要再挑掉贅字或縮窗`)
  }

  // ② 宣稱秒數要對得上實算
  if (typeof clip.final_seconds === 'number' && Math.abs(clip.final_seconds - finalSec) > 3) {
    push(`${tag} 宣稱 ${clip.final_seconds}s 但實算 ${finalSec}s（差 ${Math.abs(clip.final_seconds - finalSec).toFixed(1)}s）`)
  }

  // ③ 標題
  const title = clip.title || ''
  if (!title) push(`${tag} 缺標題`)
  if (title.length > TITLE_MAX) push(`${tag} 標題 ${title.length} 字，上限 ${TITLE_MAX}`)
  for (const re of TITLE_BANNED) {
    if (re.test(title)) push(`${tag} 標題命中禁用樣式 ${re}：「${title}」`)
  }

  // ④ 鉤子必須在前 HOOK_SEC 秒內，而且不能是被刪掉的句子
  if (typeof clip.hook_cue !== 'number') {
    push(`${tag} 缺 hook_cue（前 5-8 秒的鉤子是哪一句）`)
  } else {
    const h = byIdx.get(clip.hook_cue)
    if (!h) push(`${tag} hook_cue ${clip.hook_cue} 不存在`)
    else {
      const offset = h.start - byIdx.get(from).start
      if (offset > HOOK_SEC) push(`${tag} 鉤子在第 ${offset.toFixed(1)}s，超過前 ${HOOK_SEC}s`)
      if (cuts.some((c) => c.cue === clip.hook_cue && c.whole)) push(`${tag} 鉤子那句被整句刪掉了`)
    }
  }

  // ⑤ 兩層證據
  if (!Array.isArray(clip.evidence) || clip.evidence.length < 2) {
    push(`${tag} evidence 少於兩層（只報一個數字加一句結論＝摘要，不是短影音）`)
  }

  // ⑥ 型別
  const TYPES = ['比喻', '認錯', '白話教學', '預言兌現', '族群反差', '操作紀律']
  if (!TYPES.includes(clip.type)) push(`${tag} type「${clip.type}」不在五型內：${TYPES.join('／')}`)

  // ⑦ 錯誤數字不得入片（被整句刪掉的不算）
  const deletedWhole = new Set(cuts.filter((c) => c.whole).map((c) => c.cue))
  const badInside = window.filter((c) => badNumberCues.has(c.i) && !deletedWhole.has(c.i))
  if (badInside.length) {
    push(`${tag} 窗內含 recording-corrections 標 ⚠ 的錯誤數字，且沒刪掉：cue ${badInside.map((c) => c.i).join(', ')}`)
  }

  console.log(`${tag} ${fmt(byIdx.get(from).start)}–${fmt(byIdx.get(to).end)}｜${title}`)
  console.log(`   原窗 ${rawSec}s − 刪 ${cutSec}s = 成品 ${finalSec}s｜型：${clip.type}｜刪 ${cuts.length} 處`)
})

// 段落重疊檢查
for (let a = 0; a < clips.length; a++) {
  for (let b = a + 1; b < clips.length; b++) {
    const A = clips[a]; const B = clips[b]
    if (A.from_cue <= B.to_cue && B.from_cue <= A.to_cue) {
      push(`#${A.n ?? a + 1} 與 #${B.n ?? b + 1} 窗重疊，同一段素材不能剪兩支`)
    }
  }
}

console.log('')
if (warns.length) warns.forEach((w) => console.log(`⚠ ${w}`))
if (errors.length) {
  console.error(`❌ ${errors.length} 項不合規：`)
  errors.forEach((e) => console.error(`   ${e}`))
  process.exit(1)
}
console.log(`PASS: ${clips.length} 支全部合規（一般 60-90s／明示超短版 20-59.99s、鉤子、兩層證據、標題、無錯誤數字）`)
