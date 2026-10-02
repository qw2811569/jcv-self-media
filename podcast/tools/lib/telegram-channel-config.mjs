// Telegram 第二通道啟用旗標（data/production-notify/telegram-channel.json）唯一的解讀規則；production-notify 與 send-ops-alert 共用。
// 只依賴 node 內建模組：send-ops-alert 不能因為 production-notify 壞掉而送不出警示。
// 「沒設定」要被證明，不從讀檔錯誤推論（ENOENT 也可能是旗標本身或任何一層父目錄是失效 symlink）：
// 從 podcast 根目錄逐層往下，每一層都必須是讀得到的目錄（symlink 要解得開），直到某一層裡真的沒有下一個名字，才算 absent（安靜）。
// enabled:false＝刻意停用（安靜）。其他一律是設定故障：回 invalid 與 reason，呼叫端要在 stderr 留 reason（只有種類，不含內容）。
// 殘餘風險：讀檔與逐層確認之間路徑被換掉的競態（TOCTOU）不在保證內。
import fs from 'node:fs'
import path from 'node:path'

export const TELEGRAM_CHANNEL_FLAG_REL = path.join('data', 'production-notify', 'telegram-channel.json')

// 這一層必須解得開（stat 跟著 symlink 走；失效 symlink 在這裡失敗）；解得開之後，下一個名字 lstat 回 ENOENT 才算真的沒有。
// 這一層若是檔案，下一個名字的 lstat 回 ENOTDIR，同樣不算沒有。
function provenAbsent(root, rel) {
  let dir = path.resolve(root)
  for (const name of rel.split(path.sep)) {
    try { fs.statSync(dir) } catch { return false }
    try { fs.lstatSync(path.join(dir, name)) } catch (error) { return error.code === 'ENOENT' }
    dir = path.join(dir, name)
  }
  return false
}

export function readTelegramChannelConfig(podcastDir) {
  let text
  try { text = fs.readFileSync(path.join(path.resolve(podcastDir), TELEGRAM_CHANNEL_FLAG_REL), 'utf8') } catch (error) {
    const code = fieldSnapshot(error, 'code')
    if (code === 'ENOENT' && provenAbsent(podcastDir, TELEGRAM_CHANNEL_FLAG_REL)) return { state: 'absent' }
    return { state: 'invalid', reason: code === 'ENOENT' ? 'dangling' : `unreadable:${CODE.test(code) ? code : 'unknown'}` }
  }
  let config
  try { config = JSON.parse(text) } catch { return { state: 'invalid', reason: 'json' } }
  if (config?.enabled === false) return { state: 'disabled' }
  if (config?.enabled !== true) return { state: 'invalid', reason: 'enabled' }
  if (typeof config.env_file !== 'string' || !path.isAbsolute(config.env_file)) return { state: 'invalid', reason: 'env_file' }
  return { state: 'enabled', envFile: config.env_file }
}

// 寫進 stderr 的錯誤種類只放白名單形狀：名稱是 Error 或 XxxError，代碼是全大寫底線；其他一律換成固定字串，不插值任意欄位。
// 每個欄位只讀一次、轉成字串快照，驗證與輸出用同一份：getter 每次回不同值、或讀取／轉字串時丟錯，都不能讓未驗證的內容被印出，
// 也不能讓分類器自己丟錯（它在 catch 裡被呼叫）。讀不到就當空字串，退回固定種類。
const NAME = /^(?:[A-Z][A-Za-z]{0,30})?Error$/u
const CODE = /^[A-Z][A-Z0-9_]{1,31}$/u
function fieldSnapshot(error, key) {
  try { const value = error?.[key]; return value == null ? '' : String(value) } catch { return '' }
}
export function safeErrorKind(error) {
  const nameValue = fieldSnapshot(error, 'name')
  const codeValue = fieldSnapshot(error, 'code')
  const name = NAME.test(nameValue) ? nameValue : 'Error'
  return CODE.test(codeValue) ? `${name}:${codeValue}` : name
}
