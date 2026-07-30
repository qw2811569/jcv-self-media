#!/usr/bin/env node
// backup-raw.mjs — 把 data/raw 的原始證據備份到用戶自己的 Google Drive（2026-07-30 立）
//
// 為什麼不是走 Google Drive MCP（實測後放棄）：
//   MCP 的 create_file / download_file_content 都要求檔案以 base64 穿過模型 context。
//   實測最大一份 raw 是 4.10 MB → base64 5.46 MB，一集引用集就 30.1 MB。傳不動。
//   而且 get_file_metadata **不回 md5Checksum**，所以連「傳過去有沒有壞」都得整份下載重算——
//   同樣穿 context。也就是說：走 MCP 不但傳不了，連驗都驗不了。
//   實測紀錄：1.4 KB 那份真的傳成功（fileSize 1467 相符），但下載回來要靠人手搬 base64，
//   當場就搬錯了一次。過程需要人手工搬 bytes 的方案，本質上不可靠。
//
// 所以走 rclone：硬碟直推 Drive，不經 context，自帶 checksum 比對，可續傳。
//
// 兩個模式，刻意分開（沿用 CAS 設計已定案的形狀）：
//   --check   純本機、零網路。只驗「備份收據涵蓋了現在所有 raw」。掛進 gate 用這個。
//   （預設）   真的跑 rclone 上傳 + 驗證 + 寫收據。要網路，不掛 gate。
// 為什麼分開：gate 裡藏網路 I/O，斷網那天會變成看不懂的紅（或更糟，變成假綠）。
//
// 用法：
//   node tools/backup-raw.mjs --check
//   node tools/backup-raw.mjs            # 真的備份
//   node tools/backup-raw.mjs --dry-run  # 只印會傳什麼，不動遠端

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const ROOT = path.resolve(HERE, '..')
const RAW_DIR = path.join(ROOT, 'data/raw')
const RECEIPT = path.join(ROOT, 'data/raw-backup-receipt.json')

// rclone 裝在 homebrew，sandbox PATH 吃不到（CLAUDE.md 對 gh 記過同一件事）
const RCLONE = ['/opt/homebrew/bin/rclone', '/usr/local/bin/rclone', 'rclone']
  .find((p) => { try { execFileSync(p, ['version'], { stdio: 'ignore' }); return true } catch { return false } })

const REMOTE = process.env.PODCAST_RAW_REMOTE || 'gdrive:韭菜之聲-raw-備份'

const checkOnly = process.argv.includes('--check')
const dryRun = process.argv.includes('--dry-run')

const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')

function localRaw() {
  if (!fs.existsSync(RAW_DIR)) return []
  return fs.readdirSync(RAW_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const full = path.join(RAW_DIR, f)
      return { name: f, sha: f.slice(0, -5), actual: sha256File(full), bytes: fs.statSync(full).size }
    })
}

const files = localRaw()
const corrupt = files.filter((f) => f.sha !== f.actual)

// ── --check：純本機，掛 gate 用 ────────────────────────────────────────
if (checkOnly) {
  console.log('=== raw 備份收據檢查（純本機·不碰網路）===\n')
  if (corrupt.length) {
    for (const c of corrupt) console.error(`  ✗ ${c.name} 內容與檔名雜湊不符（實際 ${c.actual.slice(0, 12)}…）`)
    console.error(`\nFAIL: ${corrupt.length} 份 raw 已損壞——備份它們只會把壞檔複製一份`)
    process.exit(1)
  }
  if (!fs.existsSync(RECEIPT)) {
    console.error(`  找不到備份收據 ${path.relative(ROOT, RECEIPT)}`)
    console.error(`\nFAIL: 這 ${files.length} 份原始證據還沒備份過。跑：node tools/backup-raw.mjs`)
    process.exit(1)
  }
  const r = JSON.parse(fs.readFileSync(RECEIPT, 'utf8'))
  const backed = new Set((r.files ?? []).map((f) => f.sha))
  const missing = files.filter((f) => !backed.has(f.sha))
  console.log(`  收據時間 ${r.backed_up_at}`)
  console.log(`  遠端     ${r.remote}`)
  console.log(`  收據涵蓋 ${backed.size} 份／本機現有 ${files.length} 份`)
  if (missing.length) {
    console.error(`\n  以下 ${missing.length} 份還沒備份：`)
    for (const m of missing.slice(0, 10)) console.error(`    ${m.sha.slice(0, 12)}…  ${m.bytes.toLocaleString()}B`)
    if (missing.length > 10) console.error(`    …另外 ${missing.length - 10} 份`)
    console.error(`\nFAIL: 跑 node tools/backup-raw.mjs 補上`)
    process.exit(1)
  }
  console.log('\nPASS: 每一份本機 raw 都在備份收據裡')
  console.log('⚠ 本檢查只證明「收據宣稱備份過」，不證明遠端此刻真的還在。')
  console.log('  遠端實況要跑不帶 --check 的完整模式（會 rclone check 逐檔比對）。')
  process.exit(0)
}

// ── 真的備份 ──────────────────────────────────────────────────────────
if (!RCLONE) {
  console.error('找不到 rclone。裝：/opt/homebrew/bin/brew install rclone')
  process.exit(2)
}
if (corrupt.length) {
  for (const c of corrupt) console.error(`  ✗ ${c.name} 內容與檔名雜湊不符`)
  console.error('\nFAIL: 先修好損壞的 raw，不要把壞檔備份上去')
  process.exit(1)
}

const rclone = (args) => execFileSync(RCLONE, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

// 遠端沒設定好就明確講怎麼設，不要丟原始錯誤讓人猜
const remoteName = REMOTE.split(':')[0]
let configured = false
try { configured = rclone(['listremotes']).split('\n').some((l) => l.trim() === `${remoteName}:`) } catch { /* below */ }
if (!configured) {
  console.error(`rclone 還沒設定 "${remoteName}" 這個遠端。跑一次（會開瀏覽器要你授權 Google 帳號）：`)
  console.error(`\n  /opt/homebrew/bin/rclone config\n`)
  console.error(`  n（新增）→ 名稱打 ${remoteName} → 選 Google Drive → scope 選 1（完整存取）`)
  console.error('  → 其餘一路 Enter → 瀏覽器授權 → y 確認 → q 離開')
  process.exit(2)
}

const total = files.reduce((s, f) => s + f.bytes, 0)
console.log(`本機 ${files.length} 份 / ${(total / 1e6).toFixed(1)} MB → ${REMOTE}`)

if (dryRun) {
  console.log(rclone(['copy', RAW_DIR, REMOTE, '--dry-run', '-v']))
  process.exit(0)
}

console.log('\n上傳中（rclone copy·已存在的會跳過）…')
console.log(rclone(['copy', RAW_DIR, REMOTE, '--progress', '--stats-one-line']))

// 驗證：rclone check 逐檔比對，不是「傳完就當成功」
console.log('驗證中（rclone check 逐檔比對）…')
let checkOut
try {
  checkOut = rclone(['check', RAW_DIR, REMOTE, '--one-way'])
} catch (e) {
  console.error(String(e.stdout ?? '') + String(e.stderr ?? ''))
  console.error('\nFAIL: rclone check 沒過——遠端與本機不一致，不寫收據')
  process.exit(1)
}
console.log(checkOut || '  （rclone check 無差異）')

const receipt = {
  backed_up_at: new Date().toISOString(),
  remote: REMOTE,
  rclone_version: rclone(['version']).split('\n')[0].trim(),
  verified_by: 'rclone check --one-way（逐檔比對，非「傳完就算」）',
  honest_limits: [
    '本收據證明寫入當下遠端與本機一致；不證明之後沒有人去 Drive 刪掉它們。',
    '這是私人雲端備份，不是可公開重驗的存證——別人沒有你的 Google 帳號就拿不到。',
  ],
  count: files.length,
  bytes: total,
  files: files.map((f) => ({ sha: f.sha, bytes: f.bytes })),
}
fs.writeFileSync(RECEIPT, `${JSON.stringify(receipt, null, 2)}\n`)
console.log(`\n收據已寫入 ${path.relative(ROOT, RECEIPT)}`)
console.log(`PASS: ${files.length} 份 / ${(total / 1e6).toFixed(1)} MB 已備份並逐檔驗過`)
