# 課堂投影驗收（Codex 實作者）

## 交付與來源

- 交付：`docs/self-media/lecture/新手投資講座/分享教材/classroom.html`，25 頁，單檔無 CDN、字體或 JavaScript 網路依賴。
- SHA-256：`5d7eb83a6d5838ea985c123b1a7033cbaa36c8cb9389a1a258b07eb25579447b`。
- 已讀 V13 主 HTML 的完整可見文字；主講內容對照 `corpus/sep-dec-outlook/README.md`、`intro-evidence.md`、`catalyst-calendar.md` 原件。沒有新增當期行情或個股目標價。
- 精確個股與產業來源由同目錄 `after-class.html` 提供。Yahoo 欄位沿 V13 的 2026-09-14（一）查核記錄，不冒稱此次重驗即時網站。

## 課程與配時

- 首頁直接進遊戲；僅手動另開 `pen-market-game.html`，課堂頁不含秘密卡或遊戲結局。
- 15 分遊戲、7 分 AI／四因素、13 分年底觀察、5 分本人籌碼 = 前 40 分鐘。
- 休息 10、估值 35、交接休息 10 = 授課 75／經過 95 分鐘。
- 畫面用相對分鐘；公共上半場 90 分鐘與私人 95 分鐘仍差 5 分鐘，尚需講師採用已記載的縮短休息或交接方案；未宣稱公版已改成 95 分鐘。
- 35 分估值：欄位 5、PE 12、PB/PS 7、倍數與工作表 7、回扣問答 4。
- 真人講授／互動彩排未執行；算術配時不證明現場能準時。

## 實點與畫面

`node .tmp/course-share-20260916/verify-classroom.mjs` 已完成，結果 `deck-verification.json`。

- Playwright 1.62.1，repo 內 `docs/self-media/node_modules/playwright`；Chromium headless_shell-1217，瀏覽器 context offline=true。
- 實點上一頁／下一頁、左右鍵、Home／End、目錄選頁、頁尾 disabled 邊界、hash 深連結與重載。
- 全 25 頁逐頁檢查桌機 1440×900、手機 375×812，無水平溢出；桌機全部內容在頁尾上方。
- 手機長頁另捲到底，Yahoo 資料期別／離線註記完整在固定页尾上方可讀。
- 本機全部 JavaScript 無 runtime error。來源／課後外連需另依各網站可達性，不算離線資料。
- 已人工看過桌機散熱頁、手機 Yahoo 欄位頁與捲動尾部截圖；14 張代表頁截圖已輸出。

## 內容邊界與待對抗審查

- 五股是觀察名單；沒有宣稱已符合兩三個月 40–50% 空間。
- 三檔散熱明示共同風險；五個名字不冒充多產業分散。
- 本輪固定 30 股與 2026-09-15（二）資料邊界明列，不稱全市場最佳或未來不會被超越。
- 漲價／缺貨／轉機／財報保留原口訣；量、規格升級、同品漲價與毛利不同。
- CCL 法人與集保窗口明確分開；未把它們冒稱 CMoney 集中度。
- PE、PB、PS 全用明示虛構假設。正向算到股價與空間，數字可自行重算；不以營收成長直推 EPS。
- 已要求 Opus5 high 對抗審查，實作者不代其簽字。不部署、不 commit/push。

## EPS 定義修訂後複驗

主責將 EPS 說明改為「每一股對應的年度獲利，不等於現金股利」後，原 verify-classroom.mjs 全套重新跑過 PASS；desktop 1440×900 與 mobile 375×812 全25頁、翻頁／目錄／深連結／長頁捲动皆已複驗。最終SHA：`5d7eb83a6d5838ea985c123b1a7033cbaa36c8cb9389a1a258b07eb25579447b`。沒有重新執行 build-classroom.py，也沒有改動成品其他內容。
