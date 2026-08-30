# 飆股前一週籌碼 × 埋伏股策略互審

日期：2026-08-30(Sun)

狀態：**APPROVE（研究封版）；不得自動改動 live 名單。**

## Codex 初始結論

- 五週完整母體為 3,138 個股票－週，次週漲超過 10% 共 498 筆。
- 排行榜 35 筆代表案例沒有單一前兆：外資與投信同週買超為 0 筆；價格分成反轉 12、安靜 3、動能 20。
- 把既有四句條件做成可重算 surrogate 後，2,520 個 taxonomy-clean 股票－週只選出 16 筆，超過 10% 僅 1 筆；precision 6.25%、lift 0.32。這不是 exact A3 replay，也不支持把四句當唯一提名器。
- FinMind current-view 補充層使用法人、融資券、外資持股、持股分級與還原股價；嚴格榜單配對中，千張大戶變化為 14 高、8 低，探索性 sign-test p=0.2863。
- 排除全部 31 檔榜單股票的榜外 holdout 共 82 對，千張大戶變化為 38 高、40 低、4 平，中位差 0，p=0.9099；不升格為 gate 或排序權重。

## Claude hostile review 與修正

Claude R1 要求修正三項 major 與五項 minor：配對表分母、daily Q1 的同 taxonomy 雙胞胎、API cache／live provenance、控制股全域排除、正向語意測試、holdout 鎖定、缺值揭露與 taxonomy 樣本流失。Codex 全部修正並重跑。

Claude R2 再抓到唯一 blocker：報告只列 daily＋same-taxonomy 的波動 p=0.007，漏列同一批跌逾 5% 的 p=0.392，會讓讀者誤以為防守效果已成立。Codex 已把兩個終點放在同一句，補上 27 筆／22 檔與正向 regression test。

修後共同裁決：daily＋same-taxonomy 只證明候選的報酬較集中；沒有證明較不會跌，也不是 exact A3。八項檢定若用 Bonferroni 校正，0.0067 約為 0.0536，因此只能留在 defensive shadow。

## 策略裁決

1. 真正的埋伏股改由研究主線提名：供應鏈位置、尚未反映的預期差、可驗證催化劑與失效條件。
2. 法人、融資、TDCC、Q1 與 price lane 只做風險、排序或診斷欄位，不能單獨提名。
3. 每週只新增一組最多兩檔的 `research-mainline-shadow`；反轉／安靜／動能是 diagnostic tag，不各自配席次。
4. `defensive-q1-shadow` 獨立驗證低波動假說，不占埋伏股席次，不稱為埋伏飆股。
5. 任何 shadow 升格都要先累積前瞻 out-of-time cohort，再由 owner 明確裁決；本次回溯不得自動改 live。

## 可重現證據

- runner SHA-256：`90646c9ad74e9d18f95d59be4cbea5677a3ab97cd9793a6ff792f3bd67ed6625`
- JSON SHA-256：`57c27fd3e03c8509abca2627078096e299e9bf6dd7ef9621524f1965b45bdfeb`
- report SHA-256：`60a109ef142fe9a9c718047e9ec41ee5745a5a152176893e74bc37d49b3025bb`
- test SHA-256：`186d6949c955bd6f1e334913cbd8281c7516c78863387cc82c5a5b98cee27fbb`
- EP49 source SHA-256：`b6cfc366e596047df21060c61fd4addb2ca8b4ef00e702cd20e524a954b47511`
- API provenance：matched layer 205 cache／0 live；holdout layer 146 cache／0 live；兩層 status 皆為 `complete`，每筆 receipt 含 snapshot mtime。
- 驗證：`python3 -m unittest podcast.tests.test_pre_spike_chip_study -v`，8/8 PASS；獨立 Codex audit FINAL PASS；Claude R2 指定 blocker 修正後符合 APPROVE 條件。

## Owner decision

唯一需要主持人決定的是：從 EP51 起，公開欄位是否把 Q1 的「埋伏飆股」承諾改成「防守 shadow」。不等決策也可先照新規格跑 shadow；不改公開名單與圖卡。
