# EP50 下週族群表態：Claude × Codex 互審收斂紀錄

日期：2026-08-29(Sat)

## 裁決

Claude R6 `SIGN-OFF: PASS`。本輪只代表 EP50「下週族群表態」current artifacts 與新增 gate 通過互審；不代表卡已對外發布，也不涵蓋錄音、逐字稿、短影音或 Notion。

## 收斂過程

- Claude R1 `BLOCK`：current formal scanner 的 pre-gate 與榜單在同一 commit 改動，且沒有 matching policy-ledger row；舊 renderer 又禁止空榜。因此 formal scanner 不得被當成 EP50 公開選股權威或 formal-model alpha。
- Codex R2：停止發布有 provenance 缺口的 formal lane，另立事前凍結的 `thesis_led_editorial` lane。正式預測只留欣興 3037；南電 8046、景碩 3189、聯亞 3081 全為 comparison，不計分、不算推薦。
- Claude R4 `PASS`：對 current 名單、四張卡、issuance/finalization、forecast/frozen/published、TDCC 四檔兩期與 68 個 tests 做 hostile review；另以 mutation 確認增刪、換序、comparison 偷計分、錯 lane、錯 hash 與反證清空都會 BLOCK。
- Claude R5 `BLOCK`：結構化 TDCC evidence 雖已對回官方來源，但真正印上卡的 `card_signal` 百分比仍可能被自由文字改壞。
- Codex 修正：每個 `card_signal` 的 `%/％` 數字必須由 `evidence.card_signal_number_fields` 逐一宣告；數量、順序、finite 值與顯示精度全部 fail closed。只改字面值、對調起訖或插入未宣告百分比，重封 hash 後仍會因語意 BLOCK。
- Claude R6 `PASS`：重做 null calibration 與 13 組隔離 mutation；確認 R5 同一個 mutation 已由綠轉紅，三支 gate/test 檔已進 git index，尚待本輪 path-only commit。

## Current 公開角色

- 正式預測、計分：欣興 3037。
- 比較尺、不計分：南電 8046（產業錨點）、景碩 3189（高彈性）、聯亞 3081（替代路徑）。
- 評估窗：2026-08-31(Mon) 至 2026-09-04(Fri)。
- 需求檢查點：2026-09-03(Thu) Broadcom；族群傳導檢查點：2026-09-04(Fri) 收盤。

## 後續規則債

- 下一集沿用此模板前，應把 `card_signal` 非百分比的數字主張也改成 typed claim（例如「外資逾萬張」對 `foreign_lots` 的 `gte` assertion），不能只靠人工文案。
- 南電作為 comparison 是否仍要揭露 EP36 曾點名，需在雙 lane 規範明文裁決。
- 卡②楠梓電「錄後新尺」措辭可再改成「新舊尺同判」，避免讀者誤會它靠改尺翻案。

完整逐輪原文保存在工作階段的 `.tmp/ep50-selection-evolution/discussion.md`；本檔是可進版控的收斂摘要，不取代原文證據。
