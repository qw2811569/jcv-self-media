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
// gate-critical 校準輸入：flow-tolerance 的十個 per-actor-leg floor 決定 check-market-pack
// 紅綠，而它們的 exact inputs 只活在 .cache/twse、從沒進過 freezeRaw（實測 179/180 不在 data/raw）。
// 只備 data/raw 等於備了次要的、讓最關鍵的裸奔（Qwen 敵意審查 blocking #1）。
// calib_raw.json（320 MB）是同一批資料的重複 aggregate，不上傳。
const CALIB_DIR = path.join(ROOT, '.cache/twse')
const CALIB_FILTER = ['--include', '/bfi_*.json', '--include', '/t86_*.json', '--include', '/mi_*.json', '--max-depth', '1']
const CALIB_REMOTE_SUFFIX = '/calibration-inputs'

// rclone 裝在 homebrew，sandbox PATH 吃不到（CLAUDE.md 對 gh 記過同一件事）
const RCLONE = ['/opt/homebrew/bin/rclone', '/usr/local/bin/rclone', 'rclone']
  .find((p) => { try { execFileSync(p, ['version'], { stdio: 'ignore' }); return true } catch { return false } })

const REMOTE = process.env.PODCAST_RAW_REMOTE || 'gdrive:韭菜之聲-raw-備份'  // remote 名撞名風險見 checkRemote()

const checkOnly = process.argv.includes('--check')
const dryRun = process.argv.includes('--dry-run')

const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const RAW_NAME = /^[a-f0-9]{64}\.(?:json|html|pdf|txt)$/u

function localRaw() {
  if (!fs.existsSync(RAW_DIR)) return []
  return fs.readdirSync(RAW_DIR)
    .filter((f) => RAW_NAME.test(f))
    .map((f) => {
      const full = path.join(RAW_DIR, f)
      return { name: f, sha: f.slice(0, 64), actual: sha256File(full), bytes: fs.statSync(full).size }
    })
}

const files = localRaw()
const corrupt = files.filter((f) => f.sha !== f.actual)
const unknown = fs.existsSync(RAW_DIR)
  ? fs.readdirSync(RAW_DIR).filter((name) => {
    if (name === '.gitignore' || RAW_NAME.test(name)) return false
    return fs.statSync(path.join(RAW_DIR, name)).isFile()
  })
  : []

// ── --check：純本機，掛 gate 用 ────────────────────────────────────────
if (checkOnly) {
  // 第一行必須是結論：aggregator（check-all.mjs:27）只取 out.split('\n')[0]，
  // 第一行放裝飾標題等於把 PASS/FAIL 原因與誠實警告全部餵給 /dev/null。
  if (!fs.existsSync(RAW_DIR)) {
    if (fs.existsSync(RECEIPT)) {
      console.error('FAIL：已有 raw 備份收據，但 data/raw 整個不見；拒絕當成非生產者機器放行')
      process.exit(1)
    }
    console.log('不適用：本機沒有 data/raw（非生產者機器）— 備份是生產者機器的本機狀態，不擋出卡')
    console.log('  ⚠ 這代表本環境無法重驗任何一集的數字。要重驗得先從備份還原 raw。')
    console.log('  有 data/raw 卻沒有收據時，本關仍然會紅——這裡不是逃生口。')
    process.exit(0)
  }
  if (corrupt.length) {
    for (const c of corrupt) console.error(`  ✗ ${c.name} 內容與檔名雜湊不符（實際 ${c.actual.slice(0, 12)}…）`)
    console.error(`FAIL：${corrupt.length} 份 raw 已損壞（檔名與內容 sha 不符）— 備份它們只會複製壞檔`)
    process.exit(1)
  }
  if (unknown.length) {
    console.error(`FAIL：data/raw 有 ${unknown.length} 份不認得的一般檔，可能是未納入備份的新格式`)
    for (const name of unknown.slice(0, 10)) console.error(`    ${name}`)
    process.exit(1)
  }
  if (!fs.existsSync(RECEIPT)) {
    console.error(`  找不到備份收據 ${path.relative(ROOT, RECEIPT)}`)
    console.error(`FAIL：${files.length} 份 raw 還沒備份過 — 跑 node tools/backup-raw.mjs`)
    process.exit(1)
  }
  const r = JSON.parse(fs.readFileSync(RECEIPT, 'utf8'))
  // 舊版收據只涵蓋 JSON，不能把同 SHA 的 PDF/TXT 誤認成已備份。
  const backed = new Set((r.files ?? []).map((f) => f.name || `${f.sha}.json`))
  const missing = files.filter((f) => !backed.has(f.name))
  const localNames = new Set(files.map((f) => f.name))
  const absent = [...backed].filter((name) => !localNames.has(name))
  if (absent.length) {
    console.error(`FAIL：收據內 ${absent.length} 份 raw 已不在本機；不能把縮水的目錄判成完整備份`)
    for (const name of absent.slice(0, 10)) console.error(`    ${name}`)
    process.exit(1)
  }
  if (missing.length) {
    console.error(`\n  以下 ${missing.length} 份還沒備份：`)
    for (const m of missing.slice(0, 10)) console.error(`    ${m.name.slice(0, 16)}…  ${m.bytes.toLocaleString()}B`)
    if (missing.length > 10) console.error(`    …另外 ${missing.length - 10} 份`)
    console.error(`FAIL：${missing.length} 份 raw 不在收據裡 — 跑 node tools/backup-raw.mjs 補上`)
    process.exit(1)
  }
  console.log(`PASS（僅 data/raw ${files.length} 份）：收據涵蓋所有本機 raw；⚠ 不證明遠端此刻還在，也不含 .cache 校準輸入`)
  console.log(`  收據 ${r.backed_up_at}｜遠端 ${r.remote}｜涵蓋 ${backed.size}/${files.length}`)
  console.log('  ⚠ 本檢查只證明「收據宣稱備份過」，不證明遠端此刻真的還在。')
  console.log('  ⚠ 備份範圍只有 data/raw。決定 gate 紅綠的 flow-tolerance 校準輸入在 .cache/twse，')
  console.log('    目前無備份——所以「過去每一集都救得回」這句話現在不成立。')
  process.exit(0)
}

// ── 真的備份 ──────────────────────────────────────────────────────────
if (!RCLONE) {
  console.error('找不到 rclone。裝：/opt/homebrew/bin/brew install rclone')
  process.exit(2)
}
if (!fs.existsSync(RAW_DIR) || files.length === 0) {
  console.error('FAIL：data/raw 不存在或沒有可備份原檔；拒絕覆寫既有收據為空清單')
  process.exit(1)
}
if (unknown.length) {
  console.error(`FAIL：data/raw 有 ${unknown.length} 份不認得的一般檔，拒絕產生不完整備份收據`)
  for (const name of unknown.slice(0, 10)) console.error(`    ${name}`)
  process.exit(1)
}
if (corrupt.length) {
  for (const c of corrupt) console.error(`  ✗ ${c.name} 內容與檔名雜湊不符`)
  console.error('\nFAIL: 先修好損壞的 raw，不要把壞檔備份上去')
  process.exit(1)
}

const rclone = (args, options = {}) => execFileSync(RCLONE, args, {
  encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options,
})

// 只傳 content-addressed 的 <sha>.<json|html|pdf|txt>，其餘一律不上去。
// 實測踩到：`data/raw/.blameprompt/`（BlamePrompt 的 staging，10:10 冒出來的）
// 會被 `rclone copy data/raw` 一起傳走——76 個 json 卻報 79 個 transfer。
// 備份的東西必須跟收據列的東西**是同一組**，否則收據就在說謊。
// --files-from 的精確清單同時用於 copy 與 check；副檔名 filter 會讓非 hash
// 命名的暫存檔被上傳，卻不在收據裡。
const ONLY_RAW = ['--files-from', '-']
const rawFileList = `${files.map((f) => f.name).join('\n')}\n`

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
  console.log(rclone(['copy', RAW_DIR, REMOTE, ...ONLY_RAW, '--dry-run', '-v'], { input: rawFileList }))
  process.exit(0)
}

console.log('\n上傳中（rclone copy·已存在的會跳過）…')
console.log(rclone(['copy', RAW_DIR, REMOTE, ...ONLY_RAW, '--stats-one-line'], { input: rawFileList }))

// 驗證：rclone check 逐檔比對，不是「傳完就當成功」
console.log('驗證中（rclone check 逐檔比對）…')
let checkOut
try {
  checkOut = rclone(['check', RAW_DIR, REMOTE, ...ONLY_RAW, '--one-way'], { input: rawFileList })
} catch (e) {
  console.error(String(e.stdout ?? '') + String(e.stderr ?? ''))
  console.error('\nFAIL: rclone check 沒過——遠端與本機不一致，不寫收據')
  process.exit(1)
}
console.log(checkOut || '  （rclone check 無差異）')

// 校準輸入（gate-critical）——與 raw 分開傳、分開記，因為它們的 provenance 等級不同：
// raw 是 content-addressed（檔名即 sha，改了就換名）；校準輸入是 mutable cache 檔名，
// 同名可能被覆寫。收據要能分辨這兩種，不能混成一堆。
let calib = { skipped: '目錄不存在' }
if (fs.existsSync(CALIB_DIR)) {
  const names = fs.readdirSync(CALIB_DIR).filter((f) => /^(bfi_|t86_|mi_).*\.json$/.test(f))
  const bytes = names.reduce((n, f) => n + fs.statSync(path.join(CALIB_DIR, f)).size, 0)
  console.log(`\n校準輸入 ${names.length} 份 / ${(bytes / 1e6).toFixed(1)} MB → ${REMOTE}${CALIB_REMOTE_SUFFIX}`)
  console.log(rclone(['copy', CALIB_DIR, `${REMOTE}${CALIB_REMOTE_SUFFIX}`, ...CALIB_FILTER, '--stats-one-line']))
  try {
    rclone(['check', CALIB_DIR, `${REMOTE}${CALIB_REMOTE_SUFFIX}`, ...CALIB_FILTER, '--one-way'])
  } catch (e) {
    console.error(String(e.stdout ?? '') + String(e.stderr ?? ''))
    console.error('FAIL：校準輸入的 rclone check 沒過，不寫收據')
    process.exit(1)
  }
  calib = {
    count: names.length,
    bytes,
    remote: `${REMOTE}${CALIB_REMOTE_SUFFIX}`,
    note: 'mutable cache 檔名（非 content-addressed）。同名被覆寫時舊版不會留下——這是本 backend 的已知缺口。',
    excluded: 'calib_raw.json（同批資料的重複 aggregate，約 320 MB）',
  }
}

const receipt = {
  backed_up_at: new Date().toISOString(),
  remote: REMOTE,
  rclone_version: rclone(['version']).split('\n')[0].trim(),
  verified_by: 'rclone check --one-way（逐檔比對，非「傳完就算」）',
  honest_limits: [
    '本收據證明寫入當下遠端與本機一致；不證明之後沒有人去 Drive 刪掉它們。',
    '這是私人雲端備份，不是可公開重驗的存證——別人沒有你的 Google 帳號就拿不到。',
    'Drive 沒有 WORM／retention-lock，rclone copy 也不是 create-only。三方 CAS 契約的「遠端一律不刪」與「已存在只能讀驗不能覆寫」在這個 backend 上給不了，只能靠人不刪。',
'校準輸入（.cache/twse 的 bfi_/t86_/mi_*）已納入備份，但它們是 mutable cache 檔名不是 content-addressed——同名被官方修訂後覆寫，舊版不會留下。真正的修法是讓 calibrate 走 freezeRaw（見 decision 契約第 7 條），備份只是止血。',
  ],
  coverage_note: 'data/raw content-addressed JSON/HTML/PDF/TXT only — 見 honest_limits 第 4 條',
  count: files.length,
  bytes: total,
  calibration_inputs: calib,
  files: files.map((f) => ({ name: f.name, sha: f.sha, bytes: f.bytes })),
}
fs.writeFileSync(RECEIPT, `${JSON.stringify(receipt, null, 2)}\n`)
console.log(`\n收據已寫入 ${path.relative(ROOT, RECEIPT)}`)
console.log(`PASS: ${files.length} 份 / ${(total / 1e6).toFixed(1)} MB 已備份並逐檔驗過`)
