#!/usr/bin/env node
// humanizer-zh-tw 的機械回歸層：只掃卡面可見文案與已知形狀。
// 它不判斷受眾、不取代 LLM 語意 review，也不宣稱抓得到所有 AI 味。

import { existsSync, readFileSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const patterns = JSON.parse(readFileSync(path.join(toolsDir, 'lib/humanizer-patterns.json'), 'utf8'))

export function visibleTextFromHtml(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/gu, ' ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/giu, ' ')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&nbsp;/gu, ' ')
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&#0?39;/gu, "'")
    .replace(/&quot;/gu, '"')
    .replace(/\s+/gu, ' ')
}

export function scanHumanizerText(input, { label = '(text)' } = {}) {
  const findings = []
  const scopeRe = patterns.compliance_scope?.re
    ? new RegExp(patterns.compliance_scope.re, 'gu')
    : null
  let text = String(input)
  if (scopeRe) text = text.replace(scopeRe, ' ')

  for (const form of patterns.pivot_forms) {
    const match = text.match(new RegExp(form.re, 'u'))
    if (match) {
      findings.push(`${label}: [翻案腔·${form.name}] 「${match[0].trim().slice(0, 40)}」 — 改成正面直接判斷（humanizer §9.1）`)
    }
  }
  for (const word of patterns.insight_signposts) {
    if (text.includes(word)) findings.push(`${label}: [洞察路標] 「${word}」 — 刪掉路標，直接給新資訊（humanizer §22.1）`)
  }
  for (const word of patterns.jargon_hard) {
    if (text.includes(word)) findings.push(`${label}: [黑話] 「${word}」 — 改成人、動作、錢、時間與後果（humanizer §22.2）`)
  }
  for (const word of patterns.lyric_words) {
    if (text.includes(word)) findings.push(`${label}: [抒情詞] 「${word}」 — 抽象用法改成具體事物（humanizer §22.2）`)
  }
  return findings
}

export function scanHumanizerHtml(html, options = {}) {
  return scanHumanizerText(visibleTextFromHtml(html), options)
}

function syncFindings() {
  const candidates = [
    path.join(os.homedir(), '.agents/skills/humanizer-zh-tw/SKILL.md'),
    path.join(os.homedir(), '.claude/skills/humanizer-zh-tw/SKILL.md'),
  ]
  const skill = candidates.find((candidate) => existsSync(candidate))
  if (!skill) return { message: 'SYNC SKIP：本機沒有 humanizer skill；repo 清單自成 canonical。', findings: [] }
  const source = readFileSync(skill, 'utf8')
  const missing = [
    ...patterns.insight_signposts,
    ...patterns.jargon_hard,
    ...patterns.lyric_words,
  ].filter((word) => !source.includes(word))
  return {
    message: missing.length
      ? null
      : `SYNC OK：repo 清單與 ${skill} 的 ${patterns.insight_signposts.length + patterns.jargon_hard.length + patterns.lyric_words.length} 個詞一致`,
    findings: missing.length
      ? [`(sync): [清單漂移] skill 裡找不到：${missing.join('、')}`]
      : [],
  }
}

const invokedDirectly = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
if (invokedDirectly) {
  const args = process.argv.slice(2)
  const doSync = args.includes('--sync')
  const files = args.filter((arg) => !arg.startsWith('--'))
  if (!files.length && !doSync) {
    console.error('用法：node tools/check-humanizer.mjs <html...> [--sync]')
    process.exit(2)
  }

  const findings = []
  for (const file of files) {
    findings.push(...scanHumanizerHtml(readFileSync(file, 'utf8'), { label: file }))
  }
  if (doSync) {
    const sync = syncFindings()
    if (sync.message) console.log(sync.message)
    findings.push(...sync.findings)
  }
  if (findings.length) {
    findings.forEach((finding) => console.log(finding))
    console.log(`FAIL：${findings.length} 項已知 AI 味（掃 ${files.length} 檔）`)
    process.exit(1)
  }
  console.log(`PASS：0 項（掃 ${files.length} 檔·翻案形 ${patterns.pivot_forms.length}·路標 ${patterns.insight_signposts.length}·黑話 ${patterns.jargon_hard.length}·抒情詞 ${patterns.lyric_words.length}）`)
}
