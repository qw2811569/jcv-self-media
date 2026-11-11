# R94 研究地圖新區塊 · Claude 複審（窄範圍接續）

審查日：2026-09-20(Sun)。審查者：Claude（獨立於產出 R94 的模型）。
範圍：`claude-review.md` 兩個 P1 的修正確認，以及 `coverage-view.mjs` 呈現的兩家公司財報差異是否算對、說對、有沒有把已實現當未來或直接加分。未重做全市場研究，未改其他檔，未部署，未 commit／push。
被審版本（SHA-256 前 12 碼）：`coverage-view.mjs` `4bbb8db2bc02`、`8046/extract.py` `eecf3140f585`、`8046/inputs.json` `ba056d658099`、`3491/inputs.json` `2ca6382bee3f`；其餘與 `verification.json` 逐檔比對相符。

## 0. 結論

**可採用為 observer 研究區塊，前提是先補一份像 R93 `coverage-approval.json` 的核准收據並把下列 P2 處理掉。** 數字全部算對；文案沒有把已實現當未來，也沒有直接加分。缺陷在三處：8046 卡片引用評分維度「財」而 3491 沒有對稱處理；`verification.json` 沒登記 `coverage-view.mjs`，view 也不看收據 status；圖表對負數業外沒有防呆。

## 1. 前輪兩個 P1 · 確認已修

| 前輪缺陷 | 修正證據 | 判定 |
|---|---|---|
| P1 · 8046 `extract.py` 忽略 `sign` | 改為 `HTMLParser`，`get()` 逐筆 assert `unitref`／`scale`，`sign="-"` 取負（`8046/extract.py:54-68`）。2025Q2 回歸五個負數欄位（業外 −592,659、稅前 −226,580、所得稅 −39,151、淨利 −187,429、EPS −0.29）我用自寫 parser 從 raw 獨立重現，`sign` 屬性確實在這五筆上。**mutation**：暫存副本刪掉 `if attrs.get("sign") == "-"` 兩行後重跑，`assert regression["nonoperating"] == -592659` 紅；還原後綠。 | ✓ 修好且有牙 |
| P1 · 8046 EPS 寫死常數、README 過度宣稱 | `eps` 改由 `ifrs-full:BasicEarningsLossPerShare` 抽取（`8046/extract.py:51`），raw 值 H1 5.53／Q2 3.50 與抽出一致；`8046/README.md:21` 改寫成程式實際做的事。 | ✓ |

順帶確認前輪 P2／P3 的處理：8046 補抽營業費用與業外並加毛利率／營益率；面額與推算股數已移除、`issued_shares: null`；改 big5 解碼；補 `provenance`；3491 補基本／稀釋 EPS（raw 8.15／8.11、4.47／4.45 相符）、H1 發債現金 1,733,648（raw `tifrs-SCF:ProceedsFromIssuingBonds` 相符）、巨頻併購定位。root-response 不採納「稀釋差＝可轉債」因果與「EPS 反推＝已發行股數」兩點，我接受：前者要稀釋工具明細，後者只是四捨五入一致性。

複跑：兩支 `extract.py` 複製到暫存目錄執行，產出 `inputs.json` 與版本內檔案 **byte-identical**。

## 2. coverage-view 數字核對

render 出來的每個數字對回 `inputs.json`（千元 ÷ 100,000 = 億元）：

| 卡片 | view 印出 | 底稿 | 判定 |
|---|---|---|---|
| 8046 毛利率 15.85% → 24.75% | `gross_margin_pct.toFixed(2)` | 15.8487 / 24.7476 | ✓ |
| 8046 本業季增 114.4% | (2,899,368 ÷ 1,352,237 − 1) | 114.41% | ✓ |
| 8046 本業 13.52 → 28.99；業外 2.46 → 0.76；歸母 13.09 → 22.62；稅前 15.98 → 29.76 | 千元底稿 | ✓ |
| 8046 EPS 約 2.03 → 3.50 | 5.53 − 3.50 算術差；Q1 標「約」 | ✓ |
| 3491 本業季減 23.0% | (241,443 ÷ 313,644 − 1) | −23.02% | ✓ |
| 3491 處分投資利益 1.09 億 | 108,602 | ✓ |
| 3491 本業 3.14 → 2.41；業外 0.05 → 1.14；歸母 2.53 → 3.08；稅前 3.18 → 3.56 | 千元底稿 | ✓ |
| 3491 EPS 約 3.68 → 4.47 | 8.15 − 4.47 算術差 | ✓ |
| 長條寬度 | core = 本業 ÷ max(稅前)、other = 業外 ÷ max；兩段相加 = 稅前 ÷ max，Q2 3491 = 67.9% + 32.1% = 100% | ✓ |

橋接守門（`coverage-view.mjs:13,16,20`）：inputs.json hash 對 `verification.json`、raw hash 對 `inputs.json`、本業＋業外＝稅前、稅前−稅＝淨利，都在 render 前檢查，錯就 throw。

**用眼睛看過**：把 view 塞進 r90 observer 的 CSS 用 playwright 截 1280px 與 375px 兩張，卡片、長條、表格、details 都正常，長條 8 段 rect 寬度 2–384px 全 > 0。

## 3. 說對了嗎：已實現 vs 未來、有沒有加分

- **8046「本業多賺，業外反而減少…主要靠生意本身改善」**：本業 +15.47 億、業外 −1.70 億、稅前 +13.77 億，本業增幅大於稅前增幅，「主要靠生意本身」成立。全是 Q1→Q2 已實現數字，沒有往前推。✓
- **3491「本業季減 23.0%，基本 EPS 卻升到 4.47…處分投資利益 1.09 億是業外增加的重要來源」**：業外 Q1→Q2 增 1.10 億，處分利益 1.09 億，成立。前輪已交叉現金流量表確認是處分權益法投資。✓ 補一句沒說錯但可補的：Q2 有效稅率 13.5%（47,928 ÷ 355,767）低於 Q1 20.5%，EPS 上升有一部分是這筆利益稅負低；view 沒講，但 details 已聲明「業外為稅前數字，不能直接由稅後 EPS 扣除」，沒有誤導。
- **區塊導言「這裡補的是已實現獲利，未來四季估值與排名沿用前面的研究狀態」**：明文不動排名。✓
- **3491 checkpoint「衛星成長故事要靠後續交貨接棒…再加入可轉債的股數影響」**：寫成下一步要看的東西，不是結論。✓「可轉債」一詞在 raw 有據（`tifrs-es:DueToRecognitionOfEquityComponentOfConvertibleBondsPreferenceShareIssued` H1 2026 = 649,074，資本公積），但 `3491/inputs.json` 只記了泛稱的 `ProceedsFromIssuingBonds`，view 的「可轉債」從自家底稿追不到（見 P3-1）。
- **8046 checkpoint「『財』已有本業改善的數字」**：這是本輪唯一碰到評分語言的地方。「財」是地圖四因子之一（`tuc-forward-model.md:29`「『財』有已實現毛利與營益改善」），這句等於替 8046 在一個評分維度下了「有」的判定，卻放在自稱「不動排名」的 observer 區塊裡；3491 那張卡沒有對稱寫「『財』本業是減的」。判定：不是直接加分，但是評分維度的單邊背書（見 P2-1）。

## 4. 缺陷清單（依嚴重度）

1. **P2-1 · 8046 卡片單邊引用評分維度「財」**（`coverage-view.mjs:28`）。二選一：刪掉「財」字樣改成「本業改善已是財報數字」；或兩家對稱寫（3491：「『財』這格本業是季減，EPS 增加來自業外」）。不改就等於 observer 區塊替一家在四因子表上打勾。
2. **P2-2 · `verification.json` 沒登記 `coverage-view.mjs`，view 也不檢查收據 `status`**。`verification.json`（18:07）早於 `coverage-view.mjs`（18:09），`files` 裡沒有它；`renderOperatingComparison()` 只用 `receipt.files[...]` 對 inputs.json，`status` 換成任何字串照樣 render。R93 的做法是 `coverage-approval.json` 登記 view 自身 hash 並檢查 `status === 'APPROVED_FOR_OBSERVER_COMPARISON'`（`r93-external-target-refresh/coverage-view.mjs:19-24`）。要採用前先補同款收據，把本檔與 root 回應一起登記。
3. **P2-3 · 長條圖對負數業外無防呆**（`coverage-view.mjs:30-31`）。`max = Math.max(first.pretax, second.pretax)`、寬度 = 值 ÷ max。同一份 8046 raw 的 2025Q2（本業 366,079、業外 −592,659、稅前 −226,580）代入：core 寬 22.9%、other 寬 −37.1%，CSS 負寬度靜默變 0，圖會畫成「只有本業」。這一季兩家都是正數所以沒炸，跟前輪 sign bug 是同一種「剛好全正」的運氣。修法：render 前 `if (p.nonoperating < 0 || p.operating_profit < 0 || p.pretax <= 0) throw` fail closed，或改成有負向刻度。
4. **P3-1 · 3491 `acquisition_source_locator.raw_text_search` 不唯一**（`3491/inputs.json:98`）。`截至115年8月12日` 在 raw 命中 2 次，第一筆是「Universal Microwave Technology USA Inc.…截至115年8月12日止尚未注資」，不是巨頻段落。改用 `41.66%`／`1,489,650`／`51.32%`（各命中 1 次）。
5. **P3-2 · 「可轉債」字樣在 `3491/inputs.json` 追不到**。`capital_structure` 只有 `ProceedsFromIssuingBonds`，建議加 `tifrs-es:DueToRecognitionOfEquityComponentOfConvertibleBondsPreferenceShareIssued` = 649,074 當「這是可轉債」的官方錨點；不牽涉稀釋歸因。
6. **P3-3 · 區塊沒有資料截點字樣**。R93 導言寫「統一用2026-09-18(Fri)收盤比較」，R94 只有「2026 年 Q1 → Q2」。財報期間本身已定日，不算錯，但 observer 頁其他區塊都有截點，建議 caption 加「2026Q2 合併財報，資料截點 2026-09-18(Fri)」。
7. **P3-4 · 圖例「■ 本業■ 業外」兩個 span 之間沒空隙**（截圖可見），加 margin 即可。

## 5. 我沒做的事

- 未重做全市場研究、未改任何 `inputs.json`／`extract.py`／view／README；本檔是資料夾內唯一新增。
- 未推翻任何數字：本輪零筆數值更正。
- 未評分、未排名、未動教材凍結；`verification.json` 列的三個凍結檔本輪未碰。
