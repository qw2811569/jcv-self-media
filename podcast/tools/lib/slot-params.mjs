// 集號與集型推導（純函式，不碰檔案、不碰網路、不看今天日期）
//
// 為什麼獨立成模組：這是 runner 的第一段。原本靠 agent 讀 EPISODE-PLAYBOOK 的散文
// 自己算——輸出被輸入完全決定，卻每跑一集付一次判斷錢，而且會算錯（EP39 事故連
// reviewer 都把星期算錯）。鐵律 15。
//
// 權威來源是 `ep-planning-checklist.md §3 主題 Ledger` 的尾列，不是 `ls -d ep*`：
// 目錄／卡／對帳單存在只代表進入製作，不代表已播（§-1(a)）。

export function deriveParams(ledgerTailLine) {
  const match = String(ledgerTailLine).match(/\|\s*EP(\d+)\s*\|/)
  if (!match) {
    throw new Error(`Ledger 尾列解析不出集號：${String(ledgerTailLine).slice(0, 60)}`)
  }
  const episode = Number(match[1]) + 1
  return { episode, slotType: episode % 2 === 1 ? 'wed' : 'fri' }
}
