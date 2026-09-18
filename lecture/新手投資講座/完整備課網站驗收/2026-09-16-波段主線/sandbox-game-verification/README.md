# 同頁遊戲投影：真正 iframe sandbox 驗收

結論：4 組通過。主稿未修改。

- 受測 SHA-256：`510879463221213e4f65e8c14b11886261f90519c74b0948d667235b2d9ff62e`
- 環境：Chrome `152.0.7977.83`，離線，真實 `<iframe sandbox="allow-scripts">`，透過 `srcdoc` 載入主稿。
- 未授予 `allow-same-origin`、`allow-popups`、`allow-downloads`；沒有使用 API stub 假冒 sandbox。
- `localStorage` 與 parent DOM 存取均實際拋出 `SecurityError`，但課程與投影繼續運作。
- 實點「開啟遊戲投影」→下一幕→退出→重開，均成功；14 幕保留，初始僅第一幕可見，15:00 未自動開始。
- 其他 body 內容均 inert，畫面四角與中心命中投影遮罩；已人工檢視 `01-sandbox-start.png`，沒有私稿或結局穿透。
- 退出後筆記草稿仍在，焦點回啟動按鈕；重新開啟回第一幕。
- 無未捕捉 JavaScript 錯誤、HTTP 請求或新視窗。Chrome 另記錄 2 筆跨來源子框架 autofocus 被擋訊息；不影響本次點擊、換幕與退出焦點驗收。

本結果證明本機真正 sandbox 下的指定流程，不代表已操作 Claude 原生 viewer，也不代表儲存被拒時仍能跨重新載入保存筆記。完整 timer、14 幕文字/素材與私密原教案的驗收由 `verify-inline-game.mjs` 另行覆蓋。

重跑：`node .tmp/course-sep-dec-20260916/verify-sandbox-game.mjs`。可用 `COURSE_HTML` 指定主稿、`GAME_VERIFY_OUT` 指定結果目錄、`CHROME_BIN` 指定瀏覽器。

原始結果：`result.json`；受測快照：`tested-course.html`。
