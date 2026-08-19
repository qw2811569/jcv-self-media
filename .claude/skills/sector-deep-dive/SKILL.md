---
name: sector-deep-dive
description: 台股**產業／族群／個股**的完整分析 SOP（含 DCF 與籌碼判定的完整基本面研究）。觸發語：「做產業分析」「做族群分析」「做 XX 族群報告」「分析／盤一下／盤點／研究一下／看一下 XX 族群」「XX 這群股票怎麼看」「比較 XX 產業的幾家龍頭」「XX 產業／族群／類股／板塊現在怎麼樣」「XX 產業鏈／供應鏈／同業比較」「完整了解 X」「深度研究 X」「分析個股 X」。**X 必須可辨識為台股個股、上市櫃代號、產業別、類股／板塊或公認族群名**。**不要用本 skill 的情形**：X 是技術、商品、人物、法律或總經主題（「深度研究 AI 技術」「完整了解碳權」）；或只要單一數字、新聞摘要、純技術線圖、簡短問答——那些不需要完整基本面 SOP。開工前先依 PLAYBOOK 決策表分類個股版或族群版；分不清時先問，不得自行選省工的那版。**不 solo 是硬規則**：分級、估值假設、籌碼判準、族群成員納入排除，一律在**定案前**送兩位獨立 reviewer，不是產出後補審；主筆須自備獨立錨值供交叉驗，且不得兼任研究者或審查者（PLAYBOOK 紀律 #1b）。canonical 在 research/PLAYBOOK.md；對外報告形狀另受 stock-reports/report-workflow-system.md 管。
---

# 產業族群／個股完整分析

**唯一 canonical：讀 `research/PLAYBOOK.md` 全文，照其 Phase 順序走，每 Phase 過 Exit gate 才進下一段。** 本檔只是觸發入口；Phase 數、順序、gate 內容一律以 PLAYBOOK 當下版本為準，本檔不複述。

## Preflight（觸發後、進 Phase 0 前，只做偵察不產檔）

1. 讀 `research/PLAYBOOK.md` 全文（版本、repo 邊界、狀態詞彙、橫切紀律、Phase 清單）。
2. grep `INDEX.md`＋`stock-reports/**/corpus/INDEX.md`＋memory 查同主題既有研究；有既有研究＝續建，先跑 stale-value scan。
3. **先分類交付形狀**：個股版或族群版。判準與五條族群特有紀律見 PLAYBOOK 的〈族群版 vs 個股版〉一節——**族群版＝每檔都建模、每檔都判定、每檔都跑四件套**；一檔深＋其餘各佔一行 comps 是個股報告披族群外皮。個股版則產業層 Phase 縮為該股所處產業段，其餘 Phase 相同。
4. 報告類型另受 `stock-reports/report-workflow-system.md` §2 管（單一個股 Deep Dive／雙股對照 Versus／族群主題 Sector），§3 是七頁 slot、§4 有小市值防火牆與圖表紀律。**這份規範與 PLAYBOOK 是兩條 track：PLAYBOOK 管研究與 gate，report-workflow-system 管對外報告的形狀。開工前兩份都要讀。**

coverage matrix、entity map 等產檔動作屬 Phase 0，照 PLAYBOOK 做，不在 preflight 先建。

## Final exit（交付前對 PLAYBOOK 自檢）

條件全部住在 PLAYBOOK，交付前回頭讀：

- Phase 8 entry gate（coverage matrix 與 `explicitly-unavailable` 的傳播規則）
- 橫切紀律 #3 / #4（validator 與 `--dates` 的當下用法）
- Phase 9（canonical parity、sign-off 條件、reviewer 名單）
