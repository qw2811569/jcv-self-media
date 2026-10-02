#!/usr/bin/env node
// 獨立唯讀檢查，可在寫自審前使用；不改稿、不重抓資料、不需要 MUST-SAY 標籤。
import fs from 'node:fs'
import path from 'node:path'
import { analyzeCoworkStyle } from './lib/cowork-style.mjs'

const files = process.argv.slice(2)
if (!files.length || files.length > 2 || files.some(file => file.startsWith('--'))) {
  console.error('用法：node tools/check-cowork-style.mjs <broadcast-script.md> [title-and-description.md]')
  process.exit(2)
}
try {
  const audits = files.map((file, index) => {
    if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()) throw new Error(`不是 regular file：${file}`)
    // 保留既有 <口播稿> [標題敘述] CLI 契約，第一檔永遠是口播，不能靠檔名繞過。
    const episode = /\bep(\d+)\b/iu.exec(file)
    return analyzeCoworkStyle(fs.readFileSync(file, 'utf8'), {
      label: path.normalize(file), profile: index === 0 ? 'script' : 'metadata',
      forbidSpokenDisclaimer: !episode || Number(episode[1]) >= 55,
    })
  })
  console.log(JSON.stringify({ ok: audits.every(audit => audit.ok), audits }, null, 2))
  process.exitCode = audits.every(audit => audit.ok) ? 0 : 1
} catch (error) {
  console.error(`COWORK_STYLE_BLOCKED ${error.message}`)
  process.exitCode = 2
}
