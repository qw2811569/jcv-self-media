# r96 最終複審（Claude）：3491 昇達科 observer 估值處置

審查日：2026-09-20(Sun)。資料截止：2026-09-18(Fri)。兩方輪（Claude ↔ root），非三方。
只讀本目錄 `review.md`（我的原審）、`root-response.md`、`proposal.json`、`3491-change-ledger.json`、`conditional-crosscheck.json`、`fairness-audit.md`（含 root 修正段）、`apply-current-valuations.mjs`，以及 `../r95-primary-outlook/3491-profit-sensitivity.json`、`../r18-unmodeled-directions-20260918.json#/models/9`、`../r91-q4-audit/observer-score-inputs.json#/directions/19`、`../r94-operating-inputs/3491/inputs.json`、`../../../pipeline/score-engine.mjs`。本檔只新增 `final-review.md`；未改任何其他檔案，未 commit、未 push、未部署、未動講稿與簡報。

審查時各檔 sha256（後續任何改動以此為比對基準）：

```
7426efaf1665b38bc0d23ef77cffce8244cddc9b64571f03e480599090ab95d9  proposal.json
a006d2896c7a62becd29cb0d793ce59df6a4147d31d39fed64cff74c0bb59b35  3491-change-ledger.json
b2a19dcf38a3245cb83a5733495241d8c5dbb6ea6a0085984bbbd20ad0233c2a  conditional-crosscheck.json
3c191998e4180a2aafd12940610c9f6281fbe80d0e346127428268bf4ca1ecd5  fairness-audit.md
3145b9942d363329a7c1b88e187bd6bf14693e2e8e7e57b9eb80337ee4ebe7f0  root-response.md
eb419ce3b2902f47bb2b2f40807f5570eb411c6a9d1e3c411a4cfa4b8960764a  apply-current-valuations.mjs
e9a788dec4d2b8bb6a55d519dcfaefde2436ea65ec4a949f0c29b51de5510d4f  review.md
617658be3d5ae164ab700c6e455d924cf9afd5c0e768597ac1051cc454afedc1  ../r95-primary-outlook/3491-profit-sensitivity.json
be45a84ec06f6860d18841db21852ac2e40c39d285a98cb747887325d00f0b47  ../r18-unmodeled-directions-20260918.json
```

## 總判斷：GO

C1／C2／C3 三條全部已滿足（§三逐條附證據）。**對修正後 proposal 明文 GO**，綁定範圍見 §六；GO 只涵蓋「observer consumer 對 3491 的估值處置」，不認證整套課程、不認證任何「市場最強」之類的選股結論，不要求重做任何已凍結教材。

## 一、計算爭點：我原 552–641 錯，root 568.464–624.402 對；concede

### 兩邊公式

共同部分（root 與我都一樣）：Q3 稅後 ＝ (Q3 營收 × Q3 毛利率 − Q3 營收 × H1 費用率 0.27986) × (1 − Q1 稅率 0.20499)；Q4 稅後直接取 R95 敏感度各列 `q4_consolidated_net_income_twd_thousand`；H2 合計 ÷ 已發行股數 68,805,125；加舊 2027H1 假設 8.32；×35。

差別在**Q3 毛利率跟哪一列配對**：

- **root**：每一列的 Q3 毛利率就用該列自己的 `q3_gross_margin_assumption`。12 列 → 6 個相異值（568.464 / 573.478 / 578.585 / 612.668 / 618.482 / 624.402），因為 R95 的 `h2_gross_margin_assumption` 是**下半年合計**的約束，Q4 隱含毛利率是「H2 毛利 − Q3 毛利」推回來的；Q3 毛利率高一點，Q4 就低一點，H2 總毛利不變。所以 Q3 毛利率只在兩季之間搬獲利，不改 H2 合計。
- **我原審**：把 Q3 毛利率當成**獨立的軸**（Q2 實績 55.6% 或 60%），對 12 列 Q4 各配兩種 Q3，取 24 組的 min／max。這樣會把「Q4 列已經假設 Q3＝60%、H2＝55.6%（所以 Q4 隱含只有 53.0%）」再配上「Q3＝55.6%」——H2 隱含毛利率變成 53.95%，低於 R95 兩個情境的任一個；另一端把「Q3＝55.6%、H2＝60%（Q4 隱含 62.5%）」配上「Q3＝60%」，H2 隱含 61.6%，高於公司 60% 目標。這兩個極端就是 551.96 與 641.02，**都在 R95 敏感度的包絡之外**，是我用不一致的配對憑空造出來的；24 組裡 6 組落在包絡外。

重算收據（`node` 從 `3491-profit-sensitivity.json` 原件重跑，非手算）：

```
i  g    q3gm   h2gm   q3ni    q4ni    h2/share  ×35      crosscheck
0  0.17 0.556  0.556  203513  341550  7.9218    568.464  568.464
1  0.17 0.556  0.6    203513  428449  9.1848    612.668  612.668
2  0.17 0.6    0.556  235959  309104  7.9218    568.464  568.464
3  0.17 0.6    0.6    235959  396003  9.1848    612.668  612.668
4  0.18 0.556  0.556  204218  350702  8.0651    573.478  573.478
5  0.18 0.556  0.6    204218  439172  9.3509    618.482  618.482
6  0.18 0.6    0.556  236776  318144  8.0651    573.478  573.478
7  0.18 0.6    0.6    236776  406614  9.3509    618.482  618.482
8  0.19 0.556  0.556  204923  360036  8.2110    578.585  578.585
9  0.19 0.556  0.6    204923  450107  9.5201    624.402  624.402
10 0.19 0.6    0.556  237594  327365  8.2110    578.585  578.585
11 0.19 0.6    0.6    237594  417436  9.5201    624.402  624.402
root range 568.464–624.402 == conditional-crosscheck.json range（12/12 列到小數第 3 位一致）
phantom min: g=0.17, 列假設 Q3=0.6/H2=0.556, 我配 Q3=0.556 → H2 隱含 53.95% → 7.450 → 551.96
phantom max: g=0.19, 列假設 Q3=0.556/H2=0.6, 我配 Q3=0.6  → H2 隱含 61.60% → 9.995 → 641.02
```

### 名稱：concede，「H2 EPS（未扣 NCI）」是錯的標籤

我原審表格寫「H2 EPS（元，未扣 NCI）」與「同窗 EPS」。EPS 的定義是**歸母淨利 ÷ 加權平均股數**；這裡算的是**合併稅後淨利 ÷ 已發行股數**，NCI 沒扣、股數不是加權、稀釋沒算。root 的欄位名 `h2_consolidated_income_per_issued_share_not_parent_eps` 才是誠實的。以下全部改用「合併稅後 ÷ 已發行股數」。

### 修正後的表（取代原審 §一第一張表；`review.md` 不回改，以本檔為準）

| 項目 | R18 現行 | R95 代入（root 12 組，6 個相異值） |
|---|---:|---:|
| Q3 營收（億） | 10.57 | 9.27–9.34（−12.3～−11.7%） |
| Q4 營收（億） | 11.00 | 15.56–16.40（+41.4～+49.1%） |
| H2 合併稅後 ÷ 已發行股數（元） | 7.78 | 7.92–9.52 |
| 加舊 2027H1 假設 8.32（元） | 16.09 | 16.24–17.84 |
| ×35 倍（元） | 563.32（−64.0%） | 568.46–624.40（−63.7～−60.1%） |

原審的「×61 倍」那一列撤回不作 operative 陳述：61 倍是 2027 曆年、12 個月到期的二手轉述，跟 2026H2–2027H1 視窗不同，ledger 第 5 列已經寫明不可直接替換；我把它放進同一張表是自己違反了同一條規則。

## 二、其他爭點逐條

### 2.1 「任何合理更新都不翻、只有倍數能翻」：concede 全稱句；保留有界版本

root 對：2027H1 獲利與股數都未定，「任何合理」是不可反證的全稱。撤回。

可反證的有界陳述（不要求寫進 basis，只是把我原本要講的東西講對）：在 R95 包絡內（H2 合併稅後 ÷ 已發行股數 7.92–9.52），35 倍要打平 1,565 元，2027H1 需要 ≥ 35.19–36.79 元／股，等於 2027H1 兩季要做到 H2 兩季的 3.7–4.6 倍。未建模的兩項——NCI 扣除、CB 轉換稀釋——**方向都只會往下**（NCI 是從合併淨利減掉；轉換是股數變多）。所以能把符號翻正的未定變數只有兩個：2027H1 獲利、倍數。這是條件句，不是全稱。root 在 `after.valuation.basis` 用的「沿用舊 2027H1 假設與 35 倍時，敏感度仍低於…」正是正確的條件寫法。

### 2.2 TTM EPS 12.71／123 倍：concede 出處聲明過度

我原審寫「由官方實績支撐」。實際來源是 R18 `official_actuals.TTM_EPS_to_2026Q2: 12.71`，R18 自己的 source 是 FinMind 轉載 URL，corpus 內沒有像 r94 那種帶 sha 的 MOPS 抽取；r94 只有 2026H1 基本 EPS 8.15，2025Q3＋Q4 的 4.56 不在 corpus。root「未獨立重核所以不採」正確。C2 的要求是「headline 不得中性化」，root 的 headline 已保留價格關係，TTM 不是 C2 的必要條件；撤回作為條件，留作日後可補的 receipt。

### 2.3 容差規則（作者標「我的數字」＝容差零；未標則營收 ≥20%）：接受不採為普遍規則

這是我對 rubric 的**提案**，不是本案的採用條件。root 以「本案的收入差異與併購歸母缺口具體列出、供逐案反駁」處理，足夠。原審 §七已寫「本輪不改 rubric」；規則要不要進 `rubric-decision.md` 是另案，本檔不再追。

### 2.4 公平性判準：root 修正段滿足 C3 第三點

`fairness-audit.md` 末段「Root correction after Claude cross-review」原文：「3491與1519的差別是同期間季度收入假設是否直接受到新資料影響，以及併購歸母缺口是否已具體化；不是研究投入多少。1519與3037外部2026曆年EPS不可直接比較內部2026H2–2027H1。其餘15列在R92–R95 corpus沒有完整更新，不代表沒有新市場證據。」三句分別對應我原審 §二的 T1／視窗不符／「本輪未查到≠沒有新證據」。接受。原始稽核段保留在上、修正段 append 在下，符合 round-based append，不刪改前 round。

### 2.5 稅與收購日（原審 §三、§四）

雙方無新爭點；root 的 `tax_rate_basis`「historical scenario, not proof that the Q2 disposal gain was tax-exempt」與 `acquisition`「no exact control date or full-month contribution」寫法維持，crosscheck 的 assumptions 欄同口徑。不重開。

## 三、C1／C2／C3 逐條驗收

| 條件 | 原審要求 | 現況（原文 quote） | 判定 |
|---|---|---|---|
| C1 basis 保留殘餘事實 | 舊價退歷史情境、Q3/Q4 輸入已換、代入同倍數仍低於現價、待裁決是倍數與歸母 | `after.valuation.basis`：「同窗估值重估中。舊563.32元保留為歷史情境；Q3、Q4收入假設已更新。沿用舊2027H1假設與35倍時，敏感度仍低於2026-09-18(Fri)收盤1,565元；併購後歸母獲利、稀釋股數及2027H1尚待重建。」 | **滿足**。「仍低於」有 crosscheck 568.46–624.40 vs 1,565 撐；四個要素齊。 |
| C2 headline 不中性化 | 價格關係不能整句拿掉 | `after.headline`：「低軌衛星新單重啟；現價仍高於35倍研究情境，歸母估值待補。」 | **滿足**。不用 TTM 說法（§2.2 concede）。 |
| C3-a 欄位一致 | `multipleQuality`／`multipleSourceTier` 隨 1303、6782 先例 | after：`missing`／`無可比倍數`；r91 現行 1303、6782 兩列實查同為 `missing`／`無可比倍數`／`comparable:false`／`null` | **滿足** |
| C3-b ledger 補 Q3 | 1,057.1 → 927–934 百萬 | ledger 第 1 列 `2026Q3 revenue` old 1057.1、new [927.0996, 933.5232]，與 R95 敏感度 Q3 min/max **逐位元相同**；Q4 列 [1555.924…, 1640.137…] 亦逐位元相同 | **滿足** |
| C3-c fairness 改判準 | 不能用研究投入多寡；15 列改「本輪未查到」 | §2.4 quote | **滿足** |
| C3-d adoption.json 時序 | 改完才生 hash | `adoption.json` 目前不存在（`ls` 確認）；`apply-current-valuations.mjs` 讀它且要求 `proposal.status==='APPROVED'` | **滿足**（生成時序見 §六） |

## 四、三維度評估（限本次 observer disposition）

### 4.1 資料完整性：10/10

- `conditional-crosscheck.json.source_sha256` ＝ R95 敏感度檔實際 sha（617658be…）；`3491-change-ledger.json.old_source_sha256` ＝ R18 檔實際 sha（be45a84e…）。兩條綁定都對得上。
- crosscheck 12 列全部從 R95 原件獨立重算到小數第 3 位一致（§一收據）；列序與 R95 `rows` 一一對應（i=0…11）。
- `after.valuation.sources` 三個路徑都存在（`existsSync` 逐一 OK）。
- 弱點（不阻擋，因為已由重算補證）：crosscheck 各列沒帶 `monthly_growth`／`q3_gross_margin`／`h2_gross_margin` 標籤，讀者不重算無法對回 R95 哪一列；`after.valuation.sources` 沒列 `conditional-crosscheck.json`，basis 的「仍低於」直接出處是它。處置見 §六的 GO 綁定邊界。

### 4.2 回歸安全：10/10

`pipeline/score-engine.mjs` 實跑，`proposal.after` 套進 r91 inputs 第 20 列：

```
proposal.before === r91 directions[19]：true（JSON 逐位元）
before/after 去掉 valuation+headline 後：identical（factors／catalyst／evidence_depth 全同）
valuation 變動 key：baseUpsidePct, basis, comparable, multipleQuality, multipleSourceTier, sources（6 個；priceDate／originalBasis／source 不動）
3491：total 24 → 24，rank 14 → 14，valuation 分 0 → 0
majorGaps：['基準估值低於現價'] → ['缺同窗估值']（僅顯示文字，預期內）
20 列 total／rank 變動：0/20
eligible（majorGaps 空）priority topWithTies：['6213','3231','6442'] → ['6213','3231','6442']
```

`valuationScore` 對 `comparable!==true`／`null`／`multipleQuality` 不在 `anchored|research` 三者任一都回 0（`score-engine.mjs` 第 24 行），所以 `missing` 不會意外開出分數。`apply-current-valuations.mjs` 的守門（status 必 APPROVED、20 列、before 身份、非估值欄位不變、`comparable===false && baseUpsidePct===null`、其他列不變、files hash）我原審已驗，本輪未改該檔（sha 同上表）。

### 4.3 覆蓋：10/10（僅對本 disposition 的 scope）

涵蓋：3491 這一列估值欄與 headline 的文字處置；帳本五列；公平性判準修正；引擎零變動。
**明文不涵蓋**：其他 19 列的估值重估（fairness 只做「要不要同處置」的裁決，1519／3037 標待重估但未動）；3491 的倍數裁決；歸母 EPS 重建；任何講稿、簡報、凍結教材；「市場最強」或整體選股結論。原審 §六列的五項剩餘查核（2026 年報稅務調節表、Q3 財報企業合併附註、CB 轉換條件、倍數、10 月公布的 9 月營收是否落在 9.27–9.34 億）全部維持，皆非本輪 GO 的前提。

## 五、我方 concede 清單（本輪新增）

1. 552–641 範圍錯，成因是 Q3 毛利率當獨立軸與 R95 的 H2 合計約束重複計算；正確為 568.464–624.402（§一）。
2. 「H2 EPS」標籤錯，應為「合併稅後 ÷ 已發行股數」（§一）。
3. 「任何合理更新都不翻」全稱句撤回，改有界版本（§2.1）。
4. TTM 12.71「官方實績支撐」出處聲明過度；corpus 無 2025Q3/Q4 receipt（§2.2）。
5. ×61 倍那一列違反自己的視窗規則，撤回（§一）。
6. 容差規則不作為本案條件（§2.3）。

原審 §三（稅）、§四（收購日）的 concede 維持。

## 六、簽字與 GO 綁定範圍

**GO。** 對 `proposal.json`（sha 7426efaf…）的 `after` 內容明文同意採用為 observer consumer 對 3491 的估值處置。

GO 之後 root 允許、且**不需回頭重審**的改動只有三項，做完再生成 `adoption.json` 的 files hash：

1. `proposal.json` 的 `status`：`PENDING_FINAL_CROSS_REVIEW` → `APPROVED`（`apply-current-valuations.mjs` 的守門要求）。
2. `proposal.json` 的 `after.valuation.sources` **可**追加一個字串：`docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r96-valuation-adoption/conditional-crosscheck.json`（把「仍低於」的直接出處接上；不做也不阻擋 GO）。
3. `3491-change-ledger.json` 的 `status`：`PROPOSED_REVIEW_PENDING` → 對應已審狀態。

以上三項以外的任何位元變動（含 basis、headline、factors、catalyst、ledger 各列、fairness 正文）＝ 本 GO 失效，需重審。`adoption.json` 必須在上述改動**之後**才計算 hash，不得先寫（原審 C3 第四點）。

不簽的事：整套課程、市場最強、其他 19 列的估值、倍數、歸母 EPS、講稿與簡報。這些不在本輪授權內，本檔對它們不作任何背書。
