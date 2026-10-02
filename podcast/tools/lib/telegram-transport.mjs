// 錄音日狀態推播的 Telegram 次要通道（本人裁示 R054「用telegram bot推播」）。
// 只負責「送出一則」：成功＝HTTP 200 且回應 JSON ok:true；其他一律 failed。
// 憑證不印、不寫進任何紀錄；錯誤訊息只留狀態碼與錯誤種類，因為 API 網址本身帶 token。
import fs from 'node:fs'
import https from 'node:https'

export const TELEGRAM_CHANNEL = 'telegram'
const KEYS = Object.freeze(['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'])

// 先讀 env；缺的才從明確指定的 env 檔補（不猜路徑）。兩個都齊才回傳。
export function readTelegramCredentials({ env = process.env, envFile = null } = {}) {
  const found = { TELEGRAM_BOT_TOKEN: env.TELEGRAM_BOT_TOKEN || '', TELEGRAM_CHAT_ID: env.TELEGRAM_CHAT_ID || '' }
  if ((!found.TELEGRAM_BOT_TOKEN || !found.TELEGRAM_CHAT_ID) && envFile && fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
      const match = /^\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*?)\s*$/u.exec(line)
      if (!match || !KEYS.includes(match[1]) || found[match[1]]) continue
      let value = match[2]
      if (value.length >= 2 && value[0] === value.at(-1) && (value[0] === '"' || value[0] === "'")) value = value.slice(1, -1)
      found[match[1]] = value
    }
  }
  return found.TELEGRAM_BOT_TOKEN && found.TELEGRAM_CHAT_ID
    ? { token: found.TELEGRAM_BOT_TOKEN, chat: found.TELEGRAM_CHAT_ID }
    : null
}

// 每次請求自己帶連線選項，不動 process 的全域預設值。Node 的 happy eyeballs 預設每個位址只等 250ms 就換下一個；
// 台灣到 Telegram 的往返常超過這個值，同時送幾則就大量 ETIMEDOUT。2026-10-01 實測（同時 5 次 getMe，env -i、node v24.13.1）：
// 不帶選項 3/5、1/5，這裡的做法 15/15，跑完全域預設仍是 250。當天啟用後第一輪 5 則有 4 則因此 NETWORK_ERROR。
// fetch 無法逐次設定這個值，所以改用 https.request。透過 https 模組物件呼叫，測試才能攔截。
export const CONNECT_ATTEMPT_TIMEOUT_MS = 2_000
// 回應大小上限：sendMessage 的回應約 1 KB。超過就中斷連線並當網路錯誤；通知層的 12 秒上限只停止等待，管不到這裡的記憶體。
export const MAX_RESPONSE_BYTES = 64 * 1024
// 失敗出口只接 req 與 res 的 error。2026-10-01 在 node v24.13.1 量測（各 50 次，scratchpad tgfix/probe-events.mjs）：
// 回應開始後 destroy 時，一律先 req error（帶我們的錯誤），再 res error（ECONNRESET）與 close；逾時中止時一律先
// req error（AbortError）。所以第一個 reject 就是正確分類，不需要另接 close 或把錯誤改寫成 AbortError。
export function httpsPostJson(url, { headers, body, signal } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'POST', headers, signal, autoSelectFamily: true,
      autoSelectFamilyAttemptTimeout: CONNECT_ATTEMPT_TIMEOUT_MS }, res => {
      const chunks = []
      let size = 0
      res.on('data', chunk => {
        size += chunk.length
        if (size > MAX_RESPONSE_BYTES) {
          req.destroy(Object.assign(new Error('RESPONSE_TOO_LARGE'), { code: 'RESPONSE_TOO_LARGE' }))
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve({ status: res.statusCode, json: async () => JSON.parse(text) })
      })
      res.on('error', reject)
    })
    req.on('error', reject)
    req.end(body)
  })
}

export function telegramTransport({ credentials, fetchImpl = httpsPostJson, timeoutMs = 10_000 } = {}) {
  return async ({ title, body }) => {
    if (!credentials) return { outcome: 'failed', channel: TELEGRAM_CHANNEL, error: 'TELEGRAM_CREDENTIALS_MISSING' }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchImpl(`https://api.telegram.org/bot${credentials.token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: credentials.chat, text: `${title}\n${body}`.slice(0, 3900), disable_web_page_preview: true }),
        signal: controller.signal,
      })
      let json = null
      try { json = await response.json() } catch { json = null }
      if (response.status === 200 && json?.ok === true) return { outcome: 'sent', channel: TELEGRAM_CHANNEL }
      return { outcome: 'failed', channel: TELEGRAM_CHANNEL, error: `HTTP_${response.status}_OK_${json?.ok === true}` }
    } catch (error) {
      return { outcome: 'failed', channel: TELEGRAM_CHANNEL, error: error?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR' }
    } finally {
      clearTimeout(timer)
    }
  }
}
