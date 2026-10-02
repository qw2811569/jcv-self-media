// launchd tick 與人工 `run-podcast-delivery-job.mjs --repair` 共用同一把 OS lock。
// EP57（2026-09-23）人工 repair 沒拿這把鎖，排程 tick 同時跑，兩份付費互審重疊、
// 共用同一份 latest.json 的 attempts。不按年齡或 PID 搶占：殘鎖由 Code 確認持有程序已停再清。
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

export function productionLockPath(podcastDir) {
  return path.join(path.resolve(podcastDir), 'data', '.production-tick.lock')
}

// 撞鎖時判斷持有者是否還在，三個條件都要成立：
// 1. 鎖檔內容是 PID；2. ps 找得到它，而且是 node 正在執行會拿這把鎖的腳本（排程 tick、人工 delivery，
//    或換正式檔的上線工具 deploy-staged.mjs：它在換檔期間持有這把鎖）——只看命令列「提到」檔名的程序（shell 包裝、grep）不算；
// 3. 它比鎖檔早啟動。正當的持有者一定先啟動、後拿鎖；PID 被重用的新程序（包括同名的另一個實例）
//    一定在原持有者死後才啟動，也就晚於鎖檔時間。啟動時刻用 ps 的 lstart（核心記下的啟動時間，LC_ALL=C 固定格式），
//    不必用「現在減 etime」回推；lstart 只到秒，所以容差 1 秒。鎖檔 mtime 只代表最後一次寫入，被 touch 會變晚，
//    那只會讓真正的持有者仍判活（不會誤殺），反向不成立。讀不到鎖檔時間時退回只比對程式。
// 只用來警示，不據此搶鎖或清鎖。
export function isHolderCommand(command) {
  const tokens = String(command ?? '').trim().split(/\s+/u)
  if (path.basename(tokens[0] ?? '') !== 'node') return false
  return tokens.slice(1).some(token => /(?:^|\/)(?:run-podcast-(?:production-tick|delivery-job)|deploy-staged)\.mjs$/u.test(token))
}
const LSTART = /^\s*([A-Z][a-z]{2} [A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2} \d{4})\s+(.*)$/su
export function lockHolderAlive(holder, { lockMtimeMs = null, run = spawnSync } = {}) {
  if (!/^\d+$/u.test(String(holder ?? ''))) return false
  const result = run('/bin/ps', ['-p', String(holder), '-o', 'lstart=,command='], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } })
  if (result?.status !== 0) return false
  const match = LSTART.exec(String(result.stdout ?? ''))
  const startedMs = match ? Date.parse(match[1]) : NaN
  if (!Number.isFinite(startedMs) || !isHolderCommand(match[2])) return false
  if (lockMtimeMs === null) return true
  return startedMs <= lockMtimeMs + 1000
}

// 拿到鎖才執行 fn；鎖被持有時不執行，回傳 { busy: true, lock, holder }。
export async function withProductionLock(podcastDir, fn) {
  const lock = productionLockPath(podcastDir)
  fs.mkdirSync(path.dirname(lock), { recursive: true })
  let fd
  try {
    fd = fs.openSync(lock, 'wx', 0o600)
    fs.writeFileSync(fd, `${process.pid}\n`)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    let holder = null
    try { holder = fs.readFileSync(lock, 'utf8').trim() || null } catch {}
    return { busy: true, lock, holder }
  }
  try {
    return { busy: false, lock, value: await fn() }
  } finally {
    try { fs.closeSync(fd) } catch {}
    try { fs.unlinkSync(lock) } catch {}
  }
}
