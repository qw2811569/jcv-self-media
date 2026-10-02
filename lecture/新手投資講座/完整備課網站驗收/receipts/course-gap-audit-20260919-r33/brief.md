# Claude R33：9/20 課程 U01–U70 開放邊界反駁審查

## 背景
這是 2026-09-20 台股波段實戰課程的第 33 輪現況審查。Codex 已將公開教材 R20 用 R32 原子發布到 VM，六條 HTTPS 路由逐 byte 回讀一致；Claude 原生 Artifact Version 49 仍承載 R19 私人講稿。使用者要求「完整問題清單一一做完」，不能用靜態字串檢查代替研究、真機、真人與跨帳號證據。

請直接讀目前工作樹，不要相信既有回報摘要。優先讀：
- `docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-18-U01-U70逐項對照.md`
- `docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-18-最終清單複核.md`
- `docs/self-media/lecture/新手投資講座/current-materials-manifest.json`
- `docs/self-media/lecture/新手投資講座/完整備課原生網站-驗收紀錄.md`
- `docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-現場驗收記錄表.md`
- `docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json`
- `docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/selection-comparison.json`
- `docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/challengers-models.json`

## Codex 的初步判斷（請反駁）
1. 文件與公開 VM 內容大致已收口；R32 的六頁收據可信，但「Claude Artifact R20 尚未更新」仍是 U04/U28 的真缺口。
2. 研究門檻不是文字問題：現有五檔籃子只有緯創是同窗口核心，華邦受 CB 敏感度影響，世芯受 25 倍倍數影響，技嘉／勤誠是外部或 H2 條件橋；不能把五檔寫成五檔同等核心。
3. 三條產業主線是因果教學順序，不等於三條線已證明會在兩三個月勝出；候選比較與主線順位必須分開。
4. 30/30、35/35、17/17 只能證明生成、算術、字串與回讀，不能關閉真人、D 教室投影、iPhone、跨帳號或市場報酬。

## 必須逐點反駁的問題
- 從 U01–U70 找出任何「狀態已落地」但目前證據其實只支持部分完成的列，指出檔案與行號。
- 檢查公開入口、索引、課程主稿、課堂投影、課後包、Podcast handoff 是否仍有 R31/R19 作為現況的舊說法，區分歷史段與目前段。
- 檢查 R32 VM 回讀收據的 release id、rollback id、六頁 hash 是否與 manifest 和文字驗收互相一致。
- 檢查 Artifact Version 49 的文字是否誤稱承載 R20，或把「四路回讀一致」誤寫成「與目前 R20 一致」。
- 重新評估 3–5 檔、兩三個月、現股 40–50% 的門檻：哪些是同窗口核心、哪些只是條件橋？不要為了湊數改倍數或改 tier。
- 檢查主線（散熱／記憶體／CCL）與候選（緯創／華邦／世芯等）是否在投影與課後包中清楚區分。
- 檢查遊戲是否仍缺真人證據，以及現場驗收表是否真的能讓 35 人四桌留下可回讀紀錄。

## 交付標準
1. 寫出完整報告到 `.tmp/claude-open-boundary-review-r33/claude-report.md`，不要只輸出摘要。
2. 報告用表格列出：finding id、U 編號、目前文件聲明、證據是否足夠、需改檔或需外部動作、具體 file:line。
3. 把「真正需要改檔的問題」與「只能現場／原生工具完成的外部邊界」分開。
4. 至少提出一個反駁 Codex 初步判斷的具體例子；若完全同意，也要說明你查過哪些原件才同意。
5. 不修改課程成品、manifest 或收據；只新增報告檔。
6. 回報格式最後必須包含：`done:`、`changed files:`、`risks:`、`next best step:`、`我反駁 Codex 的地方：`。
