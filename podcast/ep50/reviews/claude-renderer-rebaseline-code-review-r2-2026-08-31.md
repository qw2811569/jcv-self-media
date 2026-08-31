# EP50 renderer rebaseline code review R2

REVIEWER: Claude CLI
MODEL: opus
REVIEWED_AT: 2026-08-31
SCOPE: R2 delta review；唯讀 repo，另在 `/tmp` 沙箱副本做 mutation probes；未修改 repo、未執行 production `--record`。

## DECISION: PASS

R1 的 blocker 已關閉，不是只靠 test suite 綠。Claude 在 `/tmp` 沙箱副本逐條移除 production guard，再跑對應測試；下列 mutation 均由綠轉紅：

- 移除 visual-signoff／card-process gate 呼叫。
- 讓 `DECISION: BLOCK` 通過。
- 移除 review subject SHA 綁定。
- 移除 Codex／Claude provider-family 配對。
- 移除 no-op guard。
- 移除 visible reason guard。
- 移除 shared `present ↔ absent` 防線。
- 同時移除兩處 episode-local fingerprint guard。
- 移除恰好兩份 review evidence 的要求。
- 同時移除兩處 role-remap guard。

`node --test podcast/tools/check-card-source-alignment.test.mjs` 實跑 **75 pass / 0 fail**。現有 hostile tests 另覆蓋 shared dependency path 新增、同檔重複與 font drift，且所有失敗分支都斷言 receipt bytes 不變。

Claude 額外在沙箱測了三個 repo 外 probe：episode-local renderer 新增／刪除在 rebaseline 下均 exit 1 且 receipt bytes 不變；review 簽完後更換 card PNG 也 exit 1。因此 production 只放行同 path set、同 present/absent 狀態的 renderer hash drift。

Legacy 未外溢：episode-local strict guard 只進 EP50+ schema2 路徑，EP44／EP49 既有測試全綠；兩支 approval gate 也確實存在並接線。

## 非 blocker 邊界

1. 不同 rel／inode／SHA 的 evidence 檢查與 provider-family 檢查有部分功能重疊；是冗餘，不是洞。
2. 已寫入 audit 的 before/after、path set 與 subject SHA 仍由 validator 與 git HEAD prefix oracle 保護；可再補一支 renderer audit subject tamper regression，讓這層有直接 witness。
3. verify 對 renderer drift 另有直接檢查，不依賴 `allowRendererHashDrift` 的預設值；目前保護有效，但該預設本身沒有獨立 mutation witness。
4. approval gate 的 `execFileSync` 沒有 timeout；真實 gate 都是本機腳本，目前風險低。
5. rebaseline 不自證重 render、font／renderer 共用 reason、未 commit 前淨零 fingerprint 會 fail-closed、reviewer family 不是密碼學身份等 R1 邊界仍成立。

SIGN-OFF: Claude CLI | PASS | R1 blockers closed by hostile tests and sandbox mutations
