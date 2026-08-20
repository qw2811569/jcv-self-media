#!/usr/bin/env node
// check-humanizer.mjs — 交付前的 AI 味掃描（humanizer-zh-tw 的機械層）
//
// 為什麼有這支：humanizer-zh-tw 是 skill（散文指示），gate 讀不了它，
// 所以整合完之後它從來沒跑在任何一批卡上——用戶連續三次自己當偵測器
// （「換月訊號」自造詞、「願意給幾倍，不是看好不看好」、「不是哪一塊招牌」）。
// 這支把 skill 裡**可機械檢查**的清單抽進 repo 掃卡面可見文案。
//
// 誠實邊界（寫在這裡，不寫在報告裡）：
//   這支抓的是「已知形狀」。humanizer 真正的價值是語意判斷
//   （這段讀起來像不像 LLM 寫的），那需要 LLM pass，不是 regex。
//   新造的詞、沒見過的句型，它抓不到。它降低靠人當偵測器的頻率，不取代人。
//
// 用法：node tools/check-humanizer.mjs <html...> [--sync]
//   --sync 另外驗 repo 內清單與 ~/.claude/skills/humanizer-zh-tw/SKILL.md 是否漂移
//          （skill 不在本機時 skip 並明說，CI 上不會假紅）

import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const P = JSON.parse(readFileSync(path.join(toolsDir, 'lib/humanizer-patterns.json'), 'utf8'))

const args = process.argv.slice(2)
const doSync = args.includes('--sync')
const files = args.filter((a) => !a.startsWith('--'))

if (!files.length && !doSync) {
  console.error('用法：node tools/check-humanizer.mjs <html...> [--sync]')
  process.exit(2)
}

// 只看渲染後看得到的字。class 名、data-*、註解、script/style 都不是文案。
const visibleText = (html) =>
  html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')

const findings = []

// 合規範圍限定句先挖掉再比對。判準寫在 patterns 檔的 compliance_scope._why：
// 「看籌碼方向，不是買進排序」講的是這份東西能拿來做什麼，刪掉卡面就變明牌；
// 「願意給幾倍，不是看好不看好」是純修辭，刪掉句子更強。形狀一樣、功能相反，所以分兩類。
const scopeRe = P.compliance_scope?.re ? new RegExp(P.compliance_scope.re, 'g') : null

for (const file of files) {
  let text = visibleText(readFileSync(file, 'utf8'))
  if (scopeRe) text = text.replace(scopeRe, ' ')

  for (const form of P.pivot_forms) {
    const m = text.match(new RegExp(form.re))
    if (m) findings.push(`${file}: [翻案腔·${form.name}] 「${m[0].trim().slice(0, 40)}」 — 從正面直接下判斷（humanizer §9.1）`)
  }
  for (const w of P.insight_signposts) {
    if (text.includes(w)) findings.push(`${file}: [洞察路標] 「${w}」 — 刪掉路標，看後面那句有沒有新東西（humanizer §22.1）`)
  }
  for (const w of P.jargon_hard) {
    if (text.includes(w)) findings.push(`${file}: [黑話] 「${w}」 — 改成人、動作、錢、時間與後果（humanizer §22.2）`)
  }
  for (const w of P.lyric_words) {
    if (text.includes(w)) findings.push(`${file}: [抒情詞] 「${w}」 — 寫具體事物可以，給抽象概念穿衣服要刪（humanizer §22.2）`)
  }
}

if (doSync) {
  const skill = path.join(os.homedir(), '.claude/skills/humanizer-zh-tw/SKILL.md')
  if (!existsSync(skill)) {
    console.log('SYNC SKIP：本機沒有 humanizer skill（CI 正常現象）。repo 清單自成 canonical，本輪不驗漂移。')
  } else {
    const s = readFileSync(skill, 'utf8')
    const missing = [...P.insight_signposts, ...P.jargon_hard, ...P.lyric_words].filter((w) => !s.includes(w))
    if (missing.length) {
      findings.push(`(sync): [清單漂移] skill 裡找不到：${missing.join('、')} — repo 清單與 humanizer SKILL.md 對不上`)
    } else {
      console.log(`SYNC OK：${P.insight_signposts.length + P.jargon_hard.length + P.lyric_words.length} 個詞都還在 skill 裡`)
    }
  }
}

if (findings.length) {
  findings.forEach((f) => console.log(f))
  console.log(`\nFAIL：${findings.length} 項 AI 味（掃 ${files.length} 檔）`)
  process.exit(1)
}
console.log(`PASS：0 項（掃 ${files.length} 檔·翻案形 ${P.pivot_forms.length}·路標 ${P.insight_signposts.length}·黑話 ${P.jargon_hard.length}·抒情詞 ${P.lyric_words.length}）`)
