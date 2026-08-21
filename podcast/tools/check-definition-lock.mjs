#!/usr/bin/env node
// check-definition-lock.mjs — 開工前的「定義鎖定」gate（Qwen R22 反駁一）
//
// 為什麼要這支：EP40 母體被用戶連抓四輪，每輪吵的都是**定義**（口播算不算？卡③算不算？
// 續用案算不算？），不是資料存哪。`published-calls.json` 凍的是「卡上有什麼」，
// 不凍「我們同意什麼算 call」。定義沒鎖，資料層再完整也會再吵。
//
// 用法：node tools/check-definition-lock.mjs ep42
// 要求 ep<N>/definition-lock.json 五項全填，且與上集 snapshot 交叉驗一致。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { loadEpisodeContract } from './lib/episode-contract.mjs'

const epArg = process.argv[2]
if (!epArg) {
  console.error('用法：node tools/check-definition-lock.mjs ep42')
  process.exit(2)
}
const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const lockPath = path.join(podcastDir, epArg, 'definition-lock.json')
if (!fs.existsSync(lockPath)) {
  console.error(`BLOCK: 找不到 ${epArg}/definition-lock.json`)
  console.error('  開工前必須先鎖定義。範本：tools/definition-lock.template.json')
  process.exit(1)
}
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
const errors = []
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const isIsoDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value
}
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dateLabel = (value) => {
  const parsed = new Date(`${value}T00:00:00Z`)
  return `${value}(${WEEKDAYS[parsed.getUTCDay()]})`
}
let episodeContract = null
try {
  episodeContract = loadEpisodeContract({ podcastDir, episodeArg: epArg })
} catch (error) {
  errors.push(`episode registry contract 不合法：${error.message}`)
}

const REQUIRED = {
  scoring_population: '本集計分母體是誰（要指到上集哪張卡的哪個 role）',
  broadcast_addition_policy: '口播加點怎麼處理（計分／揭露不計分）',
  card03_is_forecast_role: '卡③算不算 forecast role（true/false）',
  carryover_policy: '續用案規則（必上預測卡佔位？否則收案？）',
  evaluation_window: '觀察窗起訖（由 datetime 計算，禁手算）',
}
for (const [k, desc] of Object.entries(REQUIRED)) {
  if (lock[k] === undefined || lock[k] === null || lock[k] === '') {
    errors.push(`缺 ${k} — ${desc}`)
  }
}

// EP48 起的 Friday reveal producer 必須有 typed price window。適用性來自
// canonical registry/slot，不能掛在 price_window 本身：否則刪掉宣告就會
// 讓 scan/daily checker 靜默降級成 legacy。
// scan/daily hard wall 自 EP48 起也綁不可刪的 argv 集號；這裡保持同一適用性，
// 不能靠改 registry slot 再補 exception 把 typed price_window 關掉。
const requiresPriceWindow = episodeContract?.episode >= 48
if (requiresPriceWindow) {
  const price = lock.price_window
  if (!price || typeof price !== 'object' || Array.isArray(price)) {
    errors.push('price_window 缺 — EP48+ Friday 不得刪宣告降級為 legacy')
  } else {
    if (price.start_rule !== 'previous_trading_session(evaluation_window.start)') {
      errors.push('price_window.start_rule 必須是 previous_trading_session(evaluation_window.start)')
    }
    if (!isIsoDate(price.start_expected)) errors.push('price_window.start_expected 必須是有效 YYYY-MM-DD')
    if (price.end !== lock.evaluation_window?.end) errors.push('price_window.end 必須等於 evaluation_window.end')
  }
}

// 交叉驗：計分母體要能對到上集 snapshot
//
// `source_episode` 必填。舊版只有 `if (src)`——欄位一消失，底下整段交叉驗（snapshot 存在、
// codes 逐檔相等、issuance sha pin）全部跳過，`check-definition-lock` 仍印 PASS、EXIT 0。
// 而 `ep-deliverables.check-all` 在 2026-08-21 之後把「本集要不要開獎」掛在這個欄位上，
// 於是刪掉它會讓「報酬口徑」與「開獎判定機械對帳」兩關一起變「不適用＝通過」
// （Qwen R3 Q-R3-2 實跑：FAIL 13/23 → 12/23，定義鎖定自己還是綠的）。
// 適用性改掛宣告之後，宣告本身就成了可刪的 surface——守宣告的 gate 必須驗它在不在。
const src = lock.scoring_population?.source_episode
if (!src) {
  errors.push(
    'scoring_population.source_episode 缺 — 這個欄位決定本集要不要正式開獎；' +
    '缺它會讓計分母體交叉驗與開獎相關的關卡全部靜默跳過（不是「不適用」，是沒驗）'
  )
}
if (src) {
  const snapPath = path.join(podcastDir, String(src).toLowerCase(), 'published-calls.json')
  if (!fs.existsSync(snapPath)) {
    errors.push(`scoring_population.source_episode=${src}，但找不到 ${src.toLowerCase()}/published-calls.json`)
  } else {
    const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'))
    const actual = (snap.calls ?? []).filter((c) => c.scored !== false).map((c) => c.code).sort()
    const declared = [...(lock.scoring_population.codes ?? [])].map(String).sort()
    if (!declared.length) {
      errors.push('scoring_population.codes 未填 — 定義鎖定要逐檔列出代號，不能只寫「上集卡④」')
    } else {
      const missing = actual.filter((c) => !declared.includes(c))
      const extra = declared.filter((c) => !actual.includes(c))
      for (const c of missing) errors.push(`母體缺漏：${c} 在 ${src} snapshot 的 scored calls 內，definition-lock 沒列`)
      for (const c of extra) errors.push(`母體灌水：${c} 不在 ${src} snapshot 的 scored calls 內`)
    }
    if (lock.card03_is_forecast_role === true && snap.forecast_role_policy === 'quadrants-v2') {
      errors.push('card03_is_forecast_role=true 與上集 policy=quadrants-v2 衝突（v2 明定卡③不計分）')
    }

    const targetEpisode = Number(String(lock.episode ?? epArg).match(/\d+/)?.[0] ?? 0)
    if (targetEpisode >= 46) {
      const expectedSources = [
        ['source_contract_snapshot', `${String(src).toLowerCase()}/forecast-contracts.json`],
        ['source_published_snapshot', `${String(src).toLowerCase()}/published-calls.json`],
      ]
      for (const [field, expectedPath] of expectedSources) {
        const ref = lock.scoring_population?.[field]
        if (!ref || ref.path !== expectedPath || !/^[0-9a-f]{64}$/.test(String(ref.sha256 ?? ''))) {
          errors.push(`scoring_population.${field} 必須鎖 ${expectedPath} 的 sha256`)
          continue
        }
        const sourcePath = path.join(podcastDir, ref.path)
        if (!fs.existsSync(sourcePath)) {
          errors.push(`scoring_population.${field}.path 不存在：${ref.path}`)
          continue
        }
        const actualSha = sha256(sourcePath)
        if (actualSha !== ref.sha256) {
          errors.push(`${ref.path} SHA 漂移：lock=${ref.sha256}、actual=${actualSha}`)
        }
      }
    }
  }
}

if (lock.evaluation_window) {
  const { start, end } = lock.evaluation_window
  if (!start || !end) errors.push('evaluation_window 需同時有 start 與 end')
  else if (!isIsoDate(start) || !isIsoDate(end)) errors.push('evaluation_window start/end 必須是有效 YYYY-MM-DD')
  else if (start >= end) errors.push(`evaluation_window 起訖顛倒：${start} → ${end}`)
}

if (errors.length) {
  console.error(`BLOCK: ${errors.length} 項定義未鎖`)
  for (const e of errors) console.error(`  - ${e}`)
  console.error('\n  定義沒鎖就動手＝EP40 母體吵四輪的重演。三方對齊後重填。')
  process.exit(1)
}
console.log(`PASS: ${epArg.toUpperCase()} 定義已鎖`)
console.log(`  母體＝${lock.scoring_population.source_episode} ${lock.scoring_population.codes.length} 檔：${lock.scoring_population.codes.join('、')}`)
console.log(`  口播加點：${lock.broadcast_addition_policy}｜卡③計分：${lock.card03_is_forecast_role}`)
console.log(`  觀察窗：${dateLabel(lock.evaluation_window.start)} → ${dateLabel(lock.evaluation_window.end)}`)
