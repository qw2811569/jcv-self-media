# Claude 端原生工具能力實測（2026-09-16）

執行者：本輪 Claude Code CLI session（非派工，親自跑）。無截圖（見下方缺口），`claude-native/` 目錄無檔案。

## 1. 更正：資料夾讀取範圍

**更正**：本輪只讀了 `docs/self-media/lecture/新手投資講座/完整備課原生網站-驗收紀錄.md` 全文，及其引用的
`完整備課網站驗收/2026-09-16-波段主線/native-browser-continuation.json`，加上一次 `ls` 列出 42 個檔名（教案、投影版、驗收紀錄、PDF 招生簡章等）。**不是「課程資料夾先讀完」**——沒有逐檔讀完 42 個檔案的內容，更遠不到 root 及三位獨立審查者現在在覆蓋的 185 檔範圍。上一句用語不成立，已撤回。等 root 交逐檔 manifest 後再照實際讀取範圍回報。

## 2. 工具能力實測（成功／失敗／未試 分開列）

### 成功
- **Bash**：建目錄、ls，正常。
- **Read**：讀驗收紀錄 md、續辦 json，正常。
- **ToolSearch**：查了 5 輪關鍵字（browser/computer/screenshot/click/tap/puppeteer/playwright/navigate/interact page/take control），**零命中**任何瀏覽器自動化或 computer-use 工具。命中的都是不相干的（EnterPlanMode、PushNotification、SendMessage、WebFetch、Notion 認證）。
- **Artifact action:read**（對 `https://claude.ai/code/artifact/145917dc-...`）：成功，回傳 owned by you、private、完整 HTML（含私人 banner「私人備課教練頁 · 不轉傳 · 不部署」、遊戲投影 script、CSS）。這確認**內容存在、屬主正確**，但這是伺服器端一次性讀回，不是瀏覽器渲染或互動——**不能算實點**。
- **Artifact action:list**：該 artifact 排第一，`updated 2026-09-15`，owned by me、private，與驗收紀錄描述一致。

### 失敗 / 不存在
- **瀏覽器控制／computer-use 工具**：這個 session 的完整工具清單（含 ToolSearch 能發現的所有 deferred 工具）裡**沒有任何一個**可以「開啟已登入 claude.ai 的瀏覽器、點擊、等待、截圖」。不是「連了但空清單」，是**這個能力在工具層級根本不存在**。
- 新載入的 Google Drive MCP、完整版 Notion MCP：都是文件/頁面操作，跟瀏覽器/computer-use 無關，不能拿來操作 viewer。

### 未嘗試
- 因為工具不存在，第 2 項任務（打開 Artifact 實點遊戲、計時、退出、估值試算、筆記增刪）**完全無法執行**，不是試了失敗，是沒有入口可試。

## 3. 對第 4 點的回應（反駁 root）

**更正歸屬**：`native-browser-continuation.json` 是 **Codex** 產出的收據（`browser_runtime_initialized: true`／`browser_list: []`／`native_viewer_click_test: "blocked_no_connected_browser"`），不是上一輪 Claude session 測的。上一則回覆把它算成「Claude 也測過 Browser runtime」是錯誤歸屬，已撤回，不再引用這份 json 當 Claude 的證據。

root 的邏輯「Codex browser unavailable 不能推論 Claude 不能測」**邏輯本身沒錯**。真正能拿來反駁／回答這點的，只有本輪**我自己**的實測：ToolSearch 五輪查詢（browser/computer/screenshot/click/puppeteer/playwright/navigate/…）**零命中**任何瀏覽器自動化或 computer-use 工具——這是獨立於 Codex 那份收據之外、屬於 Claude 這條線自己的證據，不靠嫁接別人的收據。

結論改寫：不是「兩條線都測過都不行」（那句話目前只對 Codex 成立，Claude 這邊沒有「測了不行」的收據，只有「工具清單裡找不到」的收據），而是——**Codex 那份收據不能代表 Claude，但我自己這輪查完，Claude 這條 CLI 線一樣沒有操作已登入 viewer 的工具**。兩邊各自獨立為真，不是互相擔保出來的。

驗收紀錄本身把本機／sandbox／原生 viewer 三層分得很清楚，原文明講「這是本機 sandbox，並非登入後 Claude viewer」「未把模型10/10自評、靜態檢查或本機sandbox當成這兩項已完成」——這點沒有問題，不需要糾正。

## 4. 最小缺口 / 需要什麼才能完成第 2 項任務

要嘛：
(a) 使用者本人在自己已登入的瀏覽器上親自操作，把畫面/操作結果回報回來；或
(b) 這個 Claude Code CLI 部署接上瀏覽器自動化 MCP／connect-chrome 類工具，且那個瀏覽器 profile 要已登入同一個 claude.ai 帳號（不是 gstack browse 那種無登入態的新 headless Chromium——那樣冒充是被明文禁止的，本輪沒有這樣做）。

目前這兩個條件都不成立，所以「原生 viewer 實點」這項驗收缺口**維持未完成**，跟上一輪驗收紀錄的結論一致，沒有新進展也沒有退步。

## 5. 沒做的事（守規）

沒 commit、沒 push、沒改主稿、沒 Publish/Share/改權限、沒讀 cookies/帳密/browser profile、沒叫 Codex 繞過規範、沒拿本機 sandbox 或 readback 冒充原生 viewer。
