#!/usr/bin/env node
// promote-draft.mjs — draft 通過 checker 才升格成 canonical（R31 §B1）
//
// 為什麼要這一步：collector 直接寫 market-pack.json 的話，FAIL 的產出也會留在那裡，
// 下游（render、卡、口播）分不出「這份驗過了」還是「這份只是跑過了」。
// 所以 collector 只寫 .draft.json，通過 checker 才 rename——
// **任何 FAIL/DATA_CONFLICT 都不留下可被下游誤吃的 canonical artifact。**
//
// 用法：node tools/promote-draft.mjs ep42 market-pack
//       node tools/promote-draft.mjs ep42 recording-market-pack
//       node tools/promote-draft.mjs ep42 sector-board
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const [epArg, kind] = process.argv.slice(2)
if (!epArg || !['market-pack', 'recording-market-pack', 'sector-board'].includes(kind)) {
  console.error('用法：node tools/promote-draft.mjs ep42 market-pack｜recording-market-pack｜sector-board')
  process.exit(2)
}
const draft = path.join(podcastDir, epArg, `${kind}.draft.json`)
const final = path.join(podcastDir, epArg, `${kind}.json`)
if (!fs.existsSync(draft)) { console.error(`找不到 ${path.relative(podcastDir, draft)}`); process.exit(2) }

const isMarketPack = ['market-pack', 'recording-market-pack'].includes(kind)
const checker = isMarketPack ? 'check-market-pack.mjs' : 'check-sector-board.mjs'
const flag = isMarketPack ? '--pack' : '--scan'
const extra = kind === 'sector-board' && fs.existsSync(path.join(podcastDir, epArg, 'market-pack.json'))
  ? ['--market-pack', path.join(podcastDir, epArg, 'market-pack.json')] : []
if (kind === 'recording-market-pack') extra.push('--profile', 'recording')

try {
  const out = execFileSync(process.execPath, [path.join(podcastDir, 'tools', checker), flag, draft, ...extra],
    { cwd: podcastDir, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  console.log(out.trim().split('\n').slice(-1)[0])
} catch (e) {
  console.error(`${e.stdout ?? ''}${e.stderr ?? ''}`.trim().split('\n').slice(-6).join('\n'))
  console.error(`\nBLOCK: ${kind} 沒通過 checker，不升格。canonical 位置維持原狀（或保持不存在）。`)
  process.exit(1)
}

// same-filesystem rename＝atomic，不會出現半寫入的 canonical
fs.renameSync(draft, final)
console.log(`PROMOTED: ${path.relative(podcastDir, final)}`)
