#!/usr/bin/env node
// 把 `ep<N>/shorts.json` 的挑段與刪除標記，套回逐字稿，產出要貼 Notion 的標註版。
//
// 為什麼分兩支：逐字稿由 build-transcript.mjs 生成，手標記會在重跑時被蓋掉。
// 所以規格住 shorts.json（資料），標註版是產物（可重生）。
//
// 用法：node tools/render-shorts.mjs ep42
// 產出：ep<N>/ep<N>-逐字稿-標註版.md

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ep = process.argv[2]
if (!ep || !/^ep\d+$/.test(ep)) { console.error('用法：node tools/render-shorts.mjs ep42'); process.exit(2) }

const jsonAt = (rel) => JSON.parse(fs.readFileSync(path.join(podcastDir, ep, rel), 'utf8'))
const timing = jsonAt('transcript-timing.json')
const shorts = jsonAt('shorts.json')

const starts = new Map()
const ends = new Map()
const cutsByCue = new Map()
for (const [n, clip] of (shorts.clips || []).entries()) {
  const id = clip.n ?? n + 1
  starts.set(clip.from_cue, { id, clip })
  ends.set(clip.to_cue, { id, clip })
  for (const cut of clip.cuts || []) {
    if (!cutsByCue.has(cut.cue)) cutsByCue.set(cut.cue, [])
    cutsByCue.get(cut.cue).push(cut)
  }
}

// 刪除標記用刪除線。整句刪＝整行畫掉；部分刪＝只畫那一段。
const strike = (text, cuts) => {
  if (cuts.some((c) => c.whole)) return `~~${text}~~`
  let out = text
  // 長字串先畫，避免短的先命中把長的切斷
  for (const c of [...cuts].sort((a, b) => (b.text?.length || 0) - (a.text?.length || 0))) {
    if (!c.text || !out.includes(c.text)) continue
    out = out.replace(c.text, `~~${c.text}~~`)
  }
  return out
}

const lines = [
  `# ${ep.toUpperCase()} 逐字稿 · 短影音標註版`,
  '',
  '> 由 `tools/render-shorts.mjs` 從 `ep<N>-逐字稿.md` ＋ `shorts.json` 生成，**不要手改**。',
  '> `~~刪除線~~` ＝ 剪掉的贅字。每支的「原窗 − 刪除 = 成品」秒數由 `tools/check-shorts.mjs` 驗過。',
  '',
]

for (const c of timing.cues) {
  const s = starts.get(c.i)
  if (s) {
    const { id, clip } = s
    const extra = clip.card ? `｜配〈${clip.card}〉圖卡` : ''
    lines.push('', `## 🎬 短影片 #${id}｜標題「${clip.title}」｜約 ${Math.round(clip.final_seconds)} 秒｜${extra}`, '')
    if (clip.opening_card) lines.push(`> 前 3 秒字卡：${clip.opening_card}`, '')
  }
  const cuts = cutsByCue.get(c.i) || []
  const marked = cuts.length ? strike(c.text, cuts) : c.text
  const hook = shorts.clips?.some((cl) => cl.hook_cue === c.i) ? '  ⟵ 鉤子' : ''
  lines.push(`[${c.at}] ${marked}${hook}`)
  const e = ends.get(c.i)
  if (e) {
    const tail = e.clip.outro_card ? `（收尾字卡：${e.clip.outro_card}）` : ''
    lines.push('', `## 這裡結束${tail}`, '')
  }
}

const outPath = path.join(podcastDir, ep, `${ep}-逐字稿-標註版.md`)
fs.writeFileSync(outPath, `${lines.join('\n')}\n`)
console.log(`寫出 ${path.relative(podcastDir, outPath)}（${shorts.clips?.length || 0} 支）`)
