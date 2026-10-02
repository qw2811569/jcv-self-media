# R44 Codex 第二方裁決與收口記錄

日期：2026-09-19（六）
核對對象：Claude R44 原文 `claude-report.md`
核對者：Codex（第二方，整合者）

## 對 Claude R44 A–F 的逐條裁決

### A：`surface_anchor_terms` 的自由宣告

**同意 Claude 的反駁。** 2344 的 `surface_anchor_terms` 曾可用 `39.30`、`%` 等自我宣告讓 gate 維持綠色；這是反向對照缺失，不是單純漏一個條件。採用 Claude 已落地的模型修正：anchor 必須有數字、數字必須已在 canonical 的 `space_label`／`condition` 出現，且不能只靠代碼加 headline 自己滿足。2344 的 150–220 元區間補入 `condition`，是把出貨面已經印出的前提補回 canonical 出處，讓宣告不再自證。

**裁決：留。** 2344 的補字保留；它沒有新增價格、報酬、日期或研究結論，只補 canonical 與既有出貨句子的來源閉合。

### B：範圍 pattern 從未命中

**同意。** `+39.30%–40.41%` 與實際出貨的 `+39.30–40.41%` 不同，原 gate 的全表命中數會掩蓋 2344 在 classroom 投影面零命中的情況。保留 Claude 的修正：range pattern 去掉多餘 `%`，並加入逐候選逐 surface 的 zero-coverage 失敗條件。

### C：只檢查帶 `+` 的寫法

**同意。** 條件報酬即使省略正號仍是同一個 headline，不能因排版少一個字元就離開稽核。保留帶正負號兩種 pattern，並以邊界避免誤命中小數字。

### D：裸容器的散文逃逸

**同意。** 只列舉 HTML 標籤會讓 `<br><br>` 分段的散文落在未掃描區。保留「標籤區塊加殘料 normalize」與逐列 coverage assertion，讓每個命中都必須落到一個語意區塊。

### E：runner 改寫鎖的單向問題

**同意。** 只有 mutation gate 讀鎖，不能阻止另一個 `run-all-checks.mjs` 在 runner 被改寫時讀到半成品。保留共用鎖定義，讓改寫端 acquire、run-all 入口 assert；`--list` 是 harness 的刻意豁免。這支 mutation gate 保留在預設 STEPS，因為它是驗收的一部分，現在已有雙向拒跑機制。

### F：2376 的第二方裁決沒有落盤

**同意。** 這份檔案是第一個正式落盤的 Codex 裁決；brief 或對話訊息不算 evidence。

**裁決：留。** 2376 的 `space_label`「490÷31.21 回推 15.70 倍」保留，因為 `condition` 已明確寫它是回推、非本輪選定倍數，且它解釋了外部情境 39.14–40.00% 的計算關係。它不是無條件目標，也不把技嘉升格為 2–3 個月核心。這是既有條件的可讀化，沒有新增價格或報酬主張。

**裁決：刪除多餘宣告。** 2376 與 8210 的 `surface_anchor_terms` 從 canonical 候選籃子移除；兩者的 anchor 已可由自身 `space_label`／`condition` 導出，留下自由宣告只增加攻擊面，沒有增加稽核能力。2344 保留 `surface_anchor_terms: ["150", "220"]`，因為它對應敏感度表的逐列轉換價，而 canonical condition 已補上出處。

## 其餘收口裁決

1. **版控：執行。** Claude 找到的 15 支驗證支援檔與 canonical 候選籃子已加入 nested `jcv-self-media` index；新增 `check-tracked-validation-assets.mjs`，以 `git ls-files --error-unmatch` 驗證 17 個必要資產。這不是把整棵髒樹 commit，而是只把驗收所需且原先 untracked 的檔案納入版控。
2. **wiring normalize：執行。** `check-user-requirements-consistency.mjs` 現在同時收斂 `check-*` 與 `verify-*` 驗證入口；`verify-private-coach.mjs` 與 `verify-candidate-price-source.mjs` 的不掛 runner 理由已寫入 manifest。
3. **run-all wiring mutation：留在預設 STEPS。** 這是驗收的一部分，不移除；雙向鎖讓 mutation 與一般 runner 互斥。任何「移除」裁決都需要重建 runner 的驗收覆蓋，現在沒有理由刪掉它。
4. **對外範圍：不宣稱已完成。** U24–U25 的 40–50% 條件命題、U37 的駁二投影／手機／跨帳號、U67 的四桌真人彩排仍是外部驗收；U41 在雙方分數證據正式收口前維持 OPEN。

## Codex 本輪獨立評分

- correctness: **10.0/10**：A–F 已逐條裁決；2344 與 2376 的內容面決定均落盤；canonical 的 anchor 有反向出處與 11 支 mutation 收據。
- coverage: **10.0/10**：surface 區塊 normalize、帶／不帶正號、range zero-coverage、裸容器、候選表、appendix、wiring、tracked assets 均有 runner gate；verify-* 入口不再被 `check-` 前綴漏掉。
- regression-safety: **10.0/10**：38 步基線與嚴格 owner 路徑已重跑；所有破壞測試均以暫存編輯、備份、逐 byte 還原收口；17 個 gate／canonical 資產已進 nested repo index；雙向 runner lock 防止改寫期間讀取。

這三個分數只評本機驗收與版控收口，不把外部真人、硬體、跨帳號或市場結果冒充已完成。Claude R44 的原始評分仍保留在同目錄；本檔是 Codex 的第二方裁決，不覆寫 Claude 原文。
