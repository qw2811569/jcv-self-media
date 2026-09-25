# EP58 掃描版本事故｜Codex × Claude 定點互審

狀態：更正接線已實作並通過定點／完整回歸；《下週族群風向》只有 Q1 未發行草稿，未達公開 release。Claude 本輪唯讀；Codex 未覆寫 append-once cohort/index 原件。

## Claude 反證

1. `tools/lib/strategy-evaluation-loop.mjs` 的 A3 discovery 將 finalization、scan、receipt、first-pass 的路徑與 SHA 進 cohort；append-only 比對會拒絕改同名原件。單改 `selection-finalization.json` 不能修復，因其他三份已是新 bytes。
2. index 以 `selection_week_end` 作鍵，同週不能在舊 entry 上重簽。需要另設可追溯更正與舊版作廢機制，並讓 discovery、圖卡 renderer 與後續評估讀到同一個有效版本。舊版不能當作事前真實選股成績。
3. 即使本期選「未發行」，A3 舊 entry 與原路徑 SHA 失配仍會影響下週 discovery；不能只在卡片上寫未發行。

## Codex 定點覆核與採用範圍

- 實讀索引：`a3-a2-issuance-cache.json` 有 `ep58`／`2026-09-25` 一筆，`a3-a2-issuance-index.json` 有同週一筆；`issuance-cache.json`／`issuance-index.json` 沒有 `ep58`。Claude 對 A2「大概沒有 EP58」的推定，這裡已證實；A3 結論成立。
- `node ep58/下週族群風向/shot.mjs` 實測 exit 1：`finalization 未 exact pin sources`。保留 fail-closed，不以修卡名義更動原索引。
- 採用「必須版本化且保留舊事故」的方向；具體 schema、原始舊 bytes 是否可找回、舊資料如何標 `VOID_SOURCE` 與後續開獎分母，尚未實作或驗收。Claude 曾推測三個檔可一起重簽而繞過 gate，未實測，不作已確認漏洞宣稱。

## 必測負例（實作更正時）

- 新 scan 與舊 finalization 混用必紅；只有更正標記但無官方 MA20 完整覆蓋必紅。
- 更正建立於下一個觀察窗開盤後，不得冒稱事前發行；舊 A3 cohort 不得轉成新版績效。
- 本期不發行時，下週 strategy discovery 不得因舊 EP58 原路徑失配而整段中斷，且回顧分母必須把漏發／來源作廢與真實選股分開。

## 第二讀與本輪裁定（2026-09-25 22 時後）

Claude 唯讀審查原文在工作區 `.tmp/ep58-correction-review/claude.md`，追問答覆在同目錄 `claude-followup.md`。Codex 採用「舊 A3 cohort 不改寫，另建可追溯更正」；也採用 scanner 一旦已登記就不得再覆寫同名 scan／receipt／first-pass 的預防修復，已接入 `run-slot.mjs` 並以負例驗證。

Claude 第一輪主張當下可直接記 `MISSED_ISSUANCE`，這點不成立：9/25 台北時間 23:59:59.999 截止前，缺研究主線 issuance 只能叫 `PENDING`。追問後 Claude 已撤回該主張；只有截止後仍無合法 issuance，才可依既有工具登記漏發。不能用既有 A3 空名單冒充研究主線 `CASH`。

舊 `selection-finalization.json` 的 SHA 與 A3 cache 所綁的 `finalization.sha256` 相同，這是版本更正可引用的最低錨點；舊 receipt 與 first-pass 的 SHA 相符備份在 `.tmp/ep58-preflight-before-ledger-repair-20260925/`，但舊 scan bytes 已找不到。故不得宣稱能重放舊 scan。若實作 `VOID_SOURCE`，必須明列舊 scan 只有 SHA、無原 bytes，並證明舊 cohort 分母不被新掃描偷換。更正發生於首次公開及觀察窗之前，也不等於當週研究主線曾準時發行。

更正 overlay 已採用較窄版本：`ep58/selection-source-correction.json` 錨定舊 finalization、receipt、first-pass 的 archive 和遺失的舊 scan SHA；當前 finalization exact pin 新三件；`strategy-evaluation-loop.mjs` 僅在舊與新都無可計分 A3 部位、兩臂實際選取未變、舊 index/cache 與 archive 相符、觀察窗未開始時，返回舊 append-once entry，不回寫它。`shot.mjs` 在畫卡前跑唯讀登記核對，不讓新 marker 單獨放行。完整 runtime 668/668 PASS，EP58 真實登記核對 PASS。這不是 Q1 發行或公開卡 release；Q1 仍待正式 research issuance 或截止後的漏發處置。Claude 對此實作的第二輪獨立反證仍在進行，不先簽 ACCEPT。
