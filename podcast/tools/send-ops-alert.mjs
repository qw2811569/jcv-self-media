#!/usr/bin/env node
// shell 層的通用警示（研究預檢出錯、production tick 崩潰或殘鎖、node 載入失敗）鏡像到 Telegram。
// 只依賴 lib/telegram-transport.mjs：主程式模組壞掉時也送得出去；送不出去不影響 shell 的桌面警示與結束碼。
// 啟用規則與 production-notify 共用 lib/telegram-channel-config.mjs：旗標不存在或 enabled:false＝不送；旗標存在卻壞掉＝不送，
// 但回 config_invalid、CLI 在 stderr 留種類。PODCAST_DISABLE_TELEGRAM_ALERT=1 停用。
// 同一則（標題＋內文）送成功後一小時內不重送，問題持續就每小時提醒一次；送失敗就讓下一輪 trigger 再試。
// 跨程序：每則一個狀態檔＋一把 OS 鎖（與 podcast-card-trigger.sh 同法：把 FD 交給 lockf／flock 上鎖，鎖跟著這個
// open file description）。不同則互不覆蓋；同一則同時只有一個程序在送，另一個回 claimed_elsewhere。持有者結束（包括
// 當掉、被 kill -9）時核心就放掉鎖，所以沒有「過期認領」要判斷，也沒有兩個程序同時判定過期、互相搶的空窗。
// 所有失敗都在 stderr 留一行安全的錯誤種類（trigger 讓 stderr 進 launchd 錯誤日誌），不印內文、網址或憑證。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readTelegramCredentials, telegramTransport } from './lib/telegram-transport.mjs'
import { readTelegramChannelConfig, safeErrorKind } from './lib/telegram-channel-config.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
export const OPS_RESEND_MS = 60 * 60_000
export const OPS_STATE_REL = path.join('data', 'production-notify', 'ops-alert')
const SAFE_ERRORS = /^(?:TELEGRAM_CREDENTIALS_MISSING|TIMEOUT|NETWORK_ERROR|HTTP_\d{3}_OK_(?:true|false)|TRANSPORT_THREW)$/u

// 拿到鎖回傳持有的 FD；別人正持有回 null。只有「忙碌」（lockf 75／flock 1）算別人持有：其他失敗一律丟出，
// 讓 CLI 在 stderr 留錯誤種類——不能當成別人在送而默默吞掉這則警示。
const LOCK_CMD = process.platform === 'darwin' ? ['/usr/bin/lockf', ['-s', '-t', '0', '9'], 75] : ['/usr/bin/flock', ['-n', '9'], 1]
function claim(dir, key, run) {
  const fd = fs.openSync(path.join(dir, `${key}.lock`), 'a')
  const [cmd, args, busy] = LOCK_CMD
  const r = run(cmd, args, { stdio: ['ignore', 'ignore', 'ignore', 'ignore', 'ignore', 'ignore', 'ignore', 'ignore', 'ignore', fd] })
  if (r.status === 0) return fd
  fs.closeSync(fd)
  if (r.status === busy) return null
  throw Object.assign(Error('OPS_ALERT_LOCK_FAILED'), { code: r.error?.code ?? `EXIT_${r.status}` })
}

export async function sendOpsAlert({ podcastDir, title, body, env = process.env, now = new Date(), transport = null, lockRun = spawnSync }) {
  if (env.PODCAST_DISABLE_TELEGRAM_ALERT === '1') return { action: 'disabled' }
  const notifyDir = path.join(podcastDir, 'data', 'production-notify')
  const config = readTelegramChannelConfig(podcastDir)
  if (config.state === 'invalid') return { action: 'config_invalid', reason: config.reason }
  if (config.state !== 'enabled') return { action: 'no_channel' }
  const key = crypto.createHash('sha256').update(`${title}\n${body}`).digest('hex').slice(0, 16)
  const dir = path.join(podcastDir, OPS_STATE_REL)
  fs.mkdirSync(dir, { recursive: true })
  const claimed = claim(dir, key, lockRun)
  if (claimed === null) return { action: 'claimed_elsewhere', key }
  try {
    const stateFile = path.join(dir, `${key}.json`)
    // 狀態檔讀不到或壞掉就當沒送過：寧可多提醒一次，也不要漏掉停擺警示。
    let prior = null
    try { prior = JSON.parse(fs.readFileSync(stateFile, 'utf8')) } catch { prior = null }
    const lastSent = prior?.outcome === 'sent' ? Date.parse(prior.at) : NaN
    const sinceLast = now.getTime() - lastSent
    if (Number.isFinite(sinceLast) && sinceLast >= 0 && sinceLast < OPS_RESEND_MS) return { action: 'deduped', key }
    const send = transport ?? telegramTransport({ credentials: readTelegramCredentials({ env, envFile: config.envFile }) })
    let sent
    try { sent = await send({ title, body }) } catch { sent = { outcome: 'failed', error: 'TRANSPORT_THREW' } }
    const outcome = sent?.outcome === 'sent' ? 'sent' : 'failed'
    const error = outcome === 'failed' ? (typeof sent?.error === 'string' && SAFE_ERRORS.test(sent.error) ? sent.error : 'TRANSPORT_ERROR_UNLISTED') : null
    const record = { key: `ops-alert:${key}`, channel: 'telegram', title, outcome, error, semantics: 'transport_accepted_not_read', at: now.toISOString() }
    fs.appendFileSync(path.join(notifyDir, 'log.jsonl'), JSON.stringify(record) + '\n')
    const temp = `${stateFile}.${process.pid}.tmp`
    fs.writeFileSync(temp, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 })
    fs.renameSync(temp, stateFile)
    return { action: outcome === 'sent' ? 'notified' : 'send_failed', key, error }
  } finally {
    fs.closeSync(claimed)
  }
}

// 「是否被直接執行」用 realpath 比：經 symlink 路徑呼叫時（例如 macOS 的 /var），只比字面路徑會不相等而整段靜默略過。
const invokedDirectly = (() => { try { return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === THIS_FILE } catch { return false } })()
if (invokedDirectly) {
  const [title = '', body = ''] = process.argv.slice(2)
  try {
    const result = await sendOpsAlert({ podcastDir: path.resolve(path.dirname(THIS_FILE), '..'), title, body })
    console.log(JSON.stringify(result))
    if (result.action === 'send_failed') console.error(`OPS_ALERT_SEND_FAILED ${result.error}`)
    if (result.action === 'config_invalid') console.error(`OPS_ALERT_CONFIG_INVALID ${result.reason}`)
  } catch (error) {
    // 永不讓 shell 失敗；只印錯誤種類（名稱＋系統代碼），不印訊息內容（可能含路徑或憑證線索）。
    console.error(`OPS_ALERT_FAILED ${safeErrorKind(error)}`)
  }
}
