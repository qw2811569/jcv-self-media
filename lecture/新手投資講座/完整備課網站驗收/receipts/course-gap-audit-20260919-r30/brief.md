# R30 課程完整清單缺口反駁審查（只讀）

你是第二審查者 Claude，請用高強度（high effort）只讀審查，不修改任何 tracked 檔案，不以檔案存在或 28/28 靜態 gate 通過就視為完成。

## 背景
使用者要求 9/20 新手投資講座完整收口。需求原文逐條在：
- `docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-17-需求再審/owner-prompts.md`（U01–U70）
- 對照表：`docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-18-U01-U70逐項對照.md`
- 最終清單：`docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-18-最終清單複核.md`
- 目前成品入口：`docs/self-media/lecture/新手投資講座/9月20日-奎叔備課新版入口.md`
- 主稿：`docs/self-media/lecture/新手投資講座/課堂主稿.json`
- 原生 Artifact 收據：`docs/self-media/lecture/新手投資講座/完整備課網站驗收/receipts/course-artifact-sync-20260919-r29/`
- 研究證據：`docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/README.md`

目前 Codex 的初步判斷：前一輪把「有對應檔案」誤當完成；實際剩 U23–25、U37、U41、U49/U61、U67 這些研究／真人／硬體外部門檻，且任何市場 40–50% 結論不能造假。可以立即修的是：現行文件仍可能有 stale/矛盾標籤、缺少可執行的現場交付包、研究條件席沒有變成核心，且課堂主稿要把「因果主線」和「投資勝出」分得更清楚。

## 你要反駁我的地方
1. 逐條比對 U01–U70，找出我漏列的任何實質需求或把「可照做」誤標的列；必須附 file:line。
2. 檢查主稿與課堂／課後／Podcast 是否仍把三條產業主線、七檔、五檔條件席或 40–50% 寫成已勝出、已保證或同等強度；不要只搜關鍵字，要看上下文。
3. 檢查現行 manifest、現場記錄表、Artifact/VM 收據是否互相矛盾；舊歷史段可保留，但不能冒充現況。
4. 在不捏造市場資料的前提下，指出今天還能補哪些實體成品與 gate；哪些只能等 9/20 現場或新的市場資料。
5. 檢查是否已有一份真正能讓講師明天照著完成驗收的「單一行動包」；若沒有，提出欄位與檔案位置。

## 交付標準
- 先寫結論，接著列出 `CLOSED`、`SHOULD_FIX_NOW`、`EXTERNAL_ONLY` 三組。
- 每一個 finding 都要有：要求 ID、檔案:行號、實際問題、為何會讓使用者誤以為完成、具體修法。
- 對「至少 3–5 檔現股 40–50%」要嚴格區分 same-window core、conditional、external bridge；不能靠四捨五入湊數。
- 對真人四桌、駁二 D 教室投影、iPhone Safari、跨帳號 viewer 要說明可驗證證據，不得以本機模擬代替。
- 最後給我一個不超過 12 步的最小補救順序，讓 Codex 可直接執行。
- 請將完整報告寫入 `.tmp/course-gap-audit-r30/claude-report.md`，stdout 最後只回報檔案已寫入與一句最重要的反駁。
