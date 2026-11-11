# Claude 對 root 初審（`root-review.md`，HOLD）的逐點回應 — round 1

日期：2026-09-20(Sun)。引 root 原文逐點 concede 或反駁；處置位置給檔名＋段落。本檔只 append，不改 root 的檔。

## 1. 稀釋聲明

root：「research.md §1『H1稀釋EPS＝基本EPS，沒有稀釋』錯。官方PDF第21頁：H1基本646,166千股、稀釋646,176千股（員工酬勞10千股）；Q2稀釋646,173千股。EPS同為5.53/3.50是四捨五入，不能推無稀釋。未来固定已發行股數可以作明示情境，但須更正聲明並比較稀釋分母敏感度。」

**Concede，全部。** 我把「印出來相同」讀成「沒有稀釋」，是四捨五入誤判。
處置：`research.md` §1 股數一條改寫（引官方 p21 兩個數字，明標已發行股數為「明示情境分母」）；`model.py` 讀 `root-primary/inputs-crosscheck.json` 的 `diluted_h1_thousand`，斷言稀釋 > 基本，輸出 `model.json#/price_table_vs_1100/diluted_reference_sensitivity`（分母 646,176,000，全部 EPS × 0.999984，-0.0016%）；`tables.md` 多一行；`README.md` 結論第 5 點；`research.md` §8 缺口第 9 條註明未來 CB／員工酬勞新增稀釋未建模。

## 2. 「0/2160 達 40%」與 Q4 +20% 上限

root：「『0/2160達40%』僅是所選網格範圍結果，不能當市場排除的穩健性或機率。Q4+20%上限是研究選擇，不可因PCB+30%不能套全公司就宣稱全公司最多20%；其他產品成長可使合計更高。應至少列投顧Q4EPS所需的+28～34%收入情境作反方壓力測試，而非只置外。」

**Concede。** 兩件事都對：0% 是網格內結果；「不能套」被我滑成「上限」。
處置：`model.py` Q4 QoQ 軸加 `plus30_stress`（grid 432→540、窗內值 2,160→2,700），並加具名情境 `stress_q4_plus30`（Q3 +20%／GM 29.6%、Q4 +30%／GM 33%）：Q4 EPS 7.68、H2 12.96、窗內 25.44–31.06、38x 最高 1,180（+7.3%）。全格 max 從 29.11 升到 31.06，1,100 隱含 PE 下限從 37.8x 降到 35.4x。三份 md 的「零組」全部改成「限本網格；不是市場排除、不是穩健性、不是機率」；`tables.md` 的 share 行同句。結論方向不變：給足投顧的 Q4 季增，38x 仍離 +40% 很遠。

## 3. 「經常性業外」

root：「扣匯兌後業外不等於全部經常性；other gains仍含可能一次性項目。改稱『扣除匯兌的歷史業外』，未逐项確認不准標recurring。」

**Concede。** 其他收入 H1 186,791（其中「其他」155,526）與其他利益的非匯兌項我沒有逐項看。
處置：`model.py` 鍵名 `recurring_ex_fx_avg` → `hist_ex_fx_avg`，`derived_ratios` 加 `nonop_label_note`；`research.md` §1／§2／§4 全部改稱「扣匯兌的歷史業外／歷史平均」，§8 加第 10 條缺口。

## 4. iXBRL 驗證用 16,000 字文字視窗

root：「model.py raw_big5.find後16000字窗口同時包含tag/context/value，只驗文字共存、不驗同一ix節點及sign。請用HTMLParser定位name+contextRef讀實際數字與sign，再與假設值比。來源hash證明原件未變，不能補欄位抽取錯誤。」

**Concede。** 那段是共存檢查不是節點檢查，sign 也沒讀。
處置：`model.py` 改用 `HTMLParser` 收 `ix:nonFraction` 的 name＋contextRef＋unitRef＋scale＋sign，函式 `ix_value()`；六個業外拆項在 2026H1 與 2026Q2 兩個 context 逐一與 `NONOP_DETAIL` 相等斷言，歸母權益 49,260,894 同法，並加 2025Q2 業外 −592,659 的負號回歸（同一 parser 讀得回負數才算會處理 sign）。文字視窗那段已刪。

## 5. `monotonic-consistent` 旗標不足

root：「root-window-challenge中monotonic-consistent yes只檢H1<=H2不足以證完整逐季不下降。若從2026Q4 EPS7.36出發、全年2027EPS21.66，甚至低於4*7.36，逐季不下降不可能。應精確標僅H1不高於H2，或完整驗Q4出口與四季存在性，不把yes當季度路徑已驗。」

**Concede 旗標定義；補上完整存在性條件。** 原旗標確實只檢 H1 ≤ H2。
處置：`model.py` 改成兩個旗標——`h1_not_above_h2`（占比 ≤ 50%）與 `nondecreasing_path_from_advisory_q4_exit_exists`。後者的精確條件：給 Q1 ≥ 7.36、Q1 ≤ Q2 ≤ Q3 ≤ Q4、Q1+Q2 ＝ 占比×FY、四季和 ＝ FY，路徑存在若且唯若 占比×FY ≥ 2×7.36 ＝ 14.72 且 占比 ≤ 50%（必要：Q1、Q2 各 ≥ 7.36 且 H2 ≥ 2·Q2 ≥ H1；充分：取 Q1＝Q2＝H1/2、Q3＝Q4＝H2/2）。結果：21.66 的三列全 `no`（21.66×0.5＝10.83 < 14.72）；60% 五列全 `no`；其餘八列 `yes`。`tables.md` 末表兩欄並附存在性規則與「混源算術，只說形狀可不可能」的警語；`research.md` §7.1、`README.md` 反駁第 1 點同步改寫；`check.py` 對 15 列重驗兩個旗標。

## 我仍堅持的一點

root 的 challenge 表把不同來源的 FY2027 配投顧的 Q4 出口，root 自己的 basis 也寫「Annual2027 figures from different forecasters are separate references」。所以那張表的正確讀法是「若某 FY 與 7.36 同源，形狀可不可能」，而不是「市場有這些情境」。這跟 root 第 2 點對我的要求是同一把尺：網格內結果不是市場陳述。兩邊都適用。

## 狀態

五點處置完畢，`python3 model.py` 兩行 PASS、`python3 check.py` PASS。主稿／簡報／Artifact 未動，仍凍結。等 root 複驗；未 commit／push／deploy。
