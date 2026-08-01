#!/usr/bin/env node
// verify-publication.mjs — 把發布證明從 url_claimed 升到 url_verified
//
// 三級 proof（R26 D-2 · R27 三方簽字）：
//   local_seal   本機 SHA-256。證明卡面完整，**不證明貼文存在**
//   url_claimed  有網址，但沒回頭確認過內容還在
//   url_verified 網址 readback 得到，且回應裡找得到卡的識別特徵
//
// 為什麼兩件事都要：用戶 R24 說「不該用一個 IG 連結當唯一證明」——對，連結會被刪、
// 格式會變，所以 SHA 是完整性主體。Codex R25 latent P0-5 說「本機 seal 不等於公開承諾」
// ——也對，`published_at` 只證明某人跑過一支 script。兩者解的不是同一個問題，分開記。
//
// 用法：
//   node tools/verify-publication.mjs ep40            # 驗最新版本
//   node tools/verify-publication.mjs ep40 --version 2
//   node tools/verify-publication.mjs ep40 --status   # 只看目前等級不連線
import fs from 'node:fs'
import path from 'node:path'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
if (!epArg) {
  console.error('用法：node tools/verify-publication.mjs ep40 [--version N] [--status]')
  process.exit(2)
}
const snapPath = path.join(podcastDir, epArg, 'published-calls.json')
if (!fs.existsSync(snapPath)) {
  console.error(`找不到 ${epArg}/published-calls.json`)
  process.exit(2)
}
const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'))
const versions = snap.published_versions ?? []
if (!versions.length) {
  console.error(`${epArg.toUpperCase()} 還沒蓋章（published_versions 是空的）— 先跑 mark-published.mjs`)
  process.exit(1)
}
const vIdx = process.argv.indexOf('--version')
const target = vIdx !== -1 ? versions.find((v) => v.version === Number(process.argv[vIdx + 1])) : versions[versions.length - 1]
if (!target) { console.error('找不到指定版本'); process.exit(2) }

// 舊版本沒有 proof 欄（mark-published 加 proof 之前蓋的章），補成 local_seal／url_claimed
if (!target.proof) {
  target.proof = {
    type: target.url ? 'url_claimed' : 'local_seal',
    note: '此版本蓋章時 proof 分級尚未上線，依有無網址回溯判定',
    verified_at: null,
  }
}

console.log(`=== ${epArg.toUpperCase()} 發布證明（v${target.version} @ ${target.published_at}）===\n`)
console.log(`目前等級：${target.proof.type}`)
console.log(`網址：${target.url ?? '（無）'}`)
console.log(`卡面 SHA-256：${String(target.card_html_sha256).slice(0, 16)}…`)
console.log(`計分母體 ${target.calls?.length ?? 0} 檔\n`)

if (process.argv.includes('--status')) process.exit(0)

if (!target.url) {
  console.error('BLOCK: 這個版本沒有網址，無法升到 url_verified。')
  console.error('  local_seal 的意思是「我們有一份完整的卡」，不是「這張卡公開過」。')
  console.error('  開獎時 check-scoring-population 會對 local_seal 母體標警示。')
  console.error('  補法：node tools/mark-published.mjs ' + epArg + ' --url <網址> --correction "補公開網址"')
  process.exit(1)
}

// readback：抓得到 + 回應裡有卡的識別特徵才算數。
// 只驗 HTTP 200 不夠——IG 對已刪貼文也可能回 200 導向登入頁。
const marker = `${epArg.toUpperCase()}`
let res
try {
  res = await fetch(target.url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (podcast-publication-verify)' } })
} catch (e) {
  console.error(`FAIL: 連不上 ${target.url}`)
  console.error(`  ${String(e.message).slice(0, 160)}`)
  console.error('  維持 url_claimed。網路問題請重跑；若貼文真的不存在，母體不得當公開承諾計分。')
  process.exit(1)
}
if (!res.ok) {
  console.error(`FAIL: HTTP ${res.status} — 貼文可能已刪除或轉為私密`)
  console.error('  維持 url_claimed。')
  process.exit(1)
}
const body = await res.text()
const hasMarker = body.includes(marker) || body.includes('韭菜之聲')
if (!hasMarker) {
  console.error(`FAIL: HTTP 200 但回應內容找不到識別特徵（「${marker}」或「韭菜之聲」）`)
  console.error('  已刪貼文常導向登入頁／首頁，那也會回 200——只驗狀態碼會誤判為已驗證。')
  console.error('  維持 url_claimed。')
  process.exit(1)
}

target.proof = {
  type: 'url_verified',
  note: `readback 成功，回應含識別特徵。HTTP ${res.status}，${body.length} bytes。`,
  verified_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
}
fs.writeFileSync(snapPath, `${JSON.stringify(snap, null, 2)}\n`)
console.log(`PASS: v${target.version} 升為 url_verified（${target.proof.verified_at}）`)
console.log('  這個版本的母體現在可以當「公開承諾命中率」計分。')
