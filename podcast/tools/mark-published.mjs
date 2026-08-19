#!/usr/bin/env node
// mark-published.mjs — 卡實際發佈後蓋章，啟動 append-only 保護
//
// 為什麼要這支：freeze 只是「凍住當下」，真正的公開承諾要等卡貼上 IG 才成立。
// 蓋章後 published-calls.json 進入 append-only：freeze 連 --force 都不能覆寫，
// 後續更正只能 append 新版本，母體＝所有已公開版本的聯集（不得刪輸家）。
//
// 用法：
//   node tools/mark-published.mjs ep40 --url https://www.instagram.com/p/XXXX/
//   node tools/mark-published.mjs ep40 --url <新版網址> --correction "修正中美晶除息還原數字"
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const epArg = args[0]
const urlIdx = args.indexOf('--url')
const corrIdx = args.indexOf('--correction')
const url = urlIdx !== -1 ? args[urlIdx + 1] : null
const correction = corrIdx !== -1 ? args[corrIdx + 1] : null
if (!epArg) {
  console.error('用法：node tools/mark-published.mjs ep40 [--url <貼文網址>] [--correction "更正說明"]')
  process.exit(2)
}
// URL 是選填：真相是本機 snapshot＋SHA-256，IG 網址只是額外的對外指標。
// 沒有網址照樣可以蓋章鎖定母體（R24 用戶指正：不該用一個連結當唯一證明）。
const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const snapPath = path.join(podcastDir, epArg, 'published-calls.json')
if (!fs.existsSync(snapPath)) {
  console.error(`找不到 ${epArg}/published-calls.json`)
  process.exit(2)
}

// 發布蓋章是不可逆的 append-only 邊界。先跑 aggregate；EP44 起 aggregate 也會
// 驗 production-run-receipt 的 runner/contract/artifact 指紋。任何紅燈都不得改 snapshot。
const preflight = spawnSync(
  process.execPath,
  [path.join(podcastDir, 'tools', 'ep-deliverables.check-all.mjs'), epArg, '--release-preflight'],
  { cwd: podcastDir, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
)
if (preflight.stdout) process.stdout.write(preflight.stdout)
if (preflight.stderr) process.stderr.write(preflight.stderr)
if (preflight.error || preflight.status !== 0) {
  console.error(
    `BLOCK: release preflight 未過（exit ${preflight.status ?? 'spawn-error'}）— published-calls.json 未修改`,
  )
  process.exit(1)
}
const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'))
const stamp = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei',
  dateStyle: 'short',
  timeStyle: 'medium',
}).format(new Date())

const cardPath = path.join(podcastDir, snap.card_source)
const cardSha = crypto.createHash('sha256').update(fs.readFileSync(cardPath)).digest('hex')
if (cardSha !== snap.card_html_sha256) {
  console.error('BLOCK: 卡 HTML 指紋與 snapshot 不符 — 先重跑 freeze 再蓋章，否則蓋的是舊母體')
  process.exit(1)
}

const versions = snap.published_versions ?? []
const isFirst = versions.length === 0
if (!isFirst && !correction) {
  console.error('BLOCK: 已有公開版本，追加版本必須帶 --correction 說明（append-only：更正要留紀錄）')
  process.exit(1)
}

// 發布證明分三級（R26 D-2 · R27 三方簽字）：
//   local_seal   本機 SHA-256 只能證明卡面完整，**不能證明貼文真的存在**
//   url_claimed  有網址但沒回頭驗證內容
//   url_verified 有網址且 readback 確認得到
// 用戶 R24 指正「不該用一個 IG 連結當唯一證明」是對的（連結會被刪、格式會變），
// Codex R25 latent P0-5「本機 seal 不等於公開承諾」也是對的——兩者解的不是同一個問題。
// SHA 是完整性主體，proof.type 是公開狀態，分開記就不衝突。
versions.push({
  version: versions.length + 1,
  published_at: stamp,
  url: url ?? null,
  card_html_sha256: snap.card_html_sha256,
  calls: (snap.calls ?? []).map((c) => c.code),
  correction: correction ?? null,
  proof: {
    type: url ? 'url_claimed' : 'local_seal',
    note: url
      ? '有網址但尚未 readback 驗證。跑 tools/verify-publication.mjs 才會升為 url_verified。'
      : '只有本機 SHA-256。可驗卡面完整性，不能證明公開承諾存在。開獎母體會標警示。',
    verified_at: null,
  },
})

// 母體＝所有公開版本的聯集（已公開的不得因刪文／重發消失）
const union = [...new Set(versions.flatMap((v) => v.calls))]
snap.published_versions = versions
snap.published_at = versions[0].published_at
snap.published_urls = versions.map((v) => v.url).filter(Boolean)
snap.scored_population_union = union

fs.writeFileSync(snapPath, `${JSON.stringify(snap, null, 2)}\n`)
console.log(`PUBLISHED: ${epArg.toUpperCase()} v${versions.length} @ ${stamp}`)
if (url) console.log(`  ${url}`)
if (correction) console.log(`  更正：${correction}`)
console.log(`  計分母體聯集 ${union.length} 檔：${union.join('、')}`)
const proofType = versions[versions.length - 1].proof.type
console.log(`  發布證明等級：${proofType}`)
if (proofType === 'local_seal') {
  console.log('  ⚠ 只有本機封存——這證明卡面完整，不證明貼文存在。')
  console.log('    帶 --url 再跑 verify-publication.mjs 才算有公開證明。')
}
console.log('  ⚠ 已進入 append-only：freeze 連 --force 都不能再覆寫，更正只能 append')
