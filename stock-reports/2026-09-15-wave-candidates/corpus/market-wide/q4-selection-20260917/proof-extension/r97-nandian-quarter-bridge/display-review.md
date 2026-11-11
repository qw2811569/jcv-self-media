# r97 南電 observer display review

審查範圍：只讀 `coverage-view.mjs`、`model.json`、`root-primary/inputs-crosscheck.json`、公司 PDF／簡報與 `root-review.md`。未修改模組、consumer、評分或部署。

## 裁決：NO-GO（目前不可公開採用）

observer 模組的三個情境數字大致能對回 `model.json`，但目前 render 會 fail closed：`coverage-view.mjs` 第 9 行讀取同目錄 `coverage-approval.json`，該檔目前不存在；第 11–13 行也要求其檔案雜湊收據。實跑 `renderNandianBridge()` 的結果為 `ENOENT .../r97-nandian-quarter-bridge/coverage-approval.json`。因此這是未接入、未形成可交付 display 的模組，不能給 GO。

## 三個情境核對

| display key | 模組文案（`coverage-view.mjs` lines 17–20） | `model.json` 對應 | 數字核對（model `price_table_vs_1100.named`） | 判定 |
|---|---|---|---|---|
| `mid/plateau` | Q4 營收季增 10%、GM 31%；2027H1 維持 Q4 水準 | `mid.axes`: `q4_qoq=plus10`、`q4_gm=31.0`；`plateau` 是兩季營收／GM 持平 | window EPS 22.8586；30x 價 685.76（−37.7%）；38x 價 868.63（−21.0%） | 數字與鍵一致 |
| `high/continued_ramp` | Q4 營收季增 20%、GM 33%；之後每季營收增 8%、GM 增 1pp | `high.axes`: `q4_qoq=plus20`、`q4_gm=relay_33.0`；`continued_ramp` 為每季 1.08、GM +1pp | window EPS 29.1081；30x 價 873.24（−20.6%）；38x 價 1,106.11（+0.6%） | 數字與鍵一致 |
| `stress_q4_plus30/continued_ramp` | Q4 營收季增 30%、GM 33%；之後同樣每季增 8%、GM 增 1pp | `stress_q4_plus30.axes`: `q4_qoq=plus30_stress`、`q4_gm=relay_33.0`；`continued_ramp` 同上 | window EPS 31.0566；30x 價 931.70（−15.3%）；38x 價 1,180.15（+7.3%） | 數字與鍵一致，但它是壓力測試，不是公司指引 |

`model.json` 第 300–310 行定義 Q4 0／10／20／30% 軸與 31／33% GM；第 327–356 行定義 2027H1 五種形狀；第 121226–121367 行可直接核對 high，stress 對應始於第 121446 行。三列顯示的 EPS 單位是元／股，價格與收盤比較是新台幣；模型全檔 units（第 10 行）則是「TWD thousand unless ratio, share or per-share」，故 observer 第 27 行的 `四季EPS ...元` 與價格文案單位沒有數值單位錯置。

## 證據與文案邊界

- 第 32–38 行的已公布實績使用 `official_history`，營業利益除以 100,000 顯示「億元」；model 的 Q1／Q2 營業利益是 1,352,237／2,899,368（TWD thousand），換算 13.52／28.99 億元正確。Q1／Q2 營益率 12.1%／21.4% 也可由 model 第 188–217 行重算。
- 「南電已量產 1.6T 交換器載板」與第二季營益改善連到產品組合，與公司 2026-08-27（星期四） 簡報及 root-primary findings 相符；但不能從公司資料延伸成各產品線的營收比重、ASP 或獲利率。root-primary/root-findings.md lines 3–9 明確保留此限制。
- 第 40 行的 2026-09-18（星期五） 收盤 1,100 有 model `price_basis` lines 6–8 及官方 close input lines 51–54 支持。這是既存輸入核對，不是本審查抓新行情。
- 第 46 行兩個公開連結可對回 `root-primary/receipt.json` lines 8–18：簡報 URL 的檔名仍是 `NYPCBCH20260506.pdf`，但原件封面為 2026-08-27（星期四）；財報 URL 為 `115Q2.pdf`。模組把前者標成 2026-08-27（星期四） 是正確的，不能依 URL 檔名改成 5/6。
- 第 42 行雖說 38x 是 2027 FY、12 個月且「未證明適用這四季」，但卡片第 27 行只顯示「選38倍」，容易讓讀者把 38x 當成同窗倍數。公開前應在卡片本身加上「38x：2027 FY/12m，非同窗研究敏感度」；否則文案邊界不足。
- 三張卡的 assumptions 只寫 Q4 與 2027H1，卻在第 27 行把 `window_parent_eps` 顯示為「四季EPS」；Q3 EPS 已包含在 `h2_eps`。因此每張卡至少要揭露 Q3 的營收／GM 假設：`mid` 是 Q3 營收 16,145,151（千元）、GM 27.1%；`high` 與 `stress_q4_plus30` 都是 Q3 營收 16,290,570（千元）、GM 29.6%。這些軸可由 `model.json` 的 `named_scenarios`（mid/high/stress 的 `axes` 與 2026Q3）核對；省略它會讓「四季EPS」的分子無法由卡片重建，屬 display evidence gap。
- 38x 的展開區目前只有公司簡報／財報兩個連結（第 46 行），沒有直接連到 38x 所依據的轉述來源。應至少附上 `model.json` lines 89–103 所列的 2026-09-16（星期三） Yahoo／FTNN 原文連結，並標示「未具名投顧轉述、2027 FY／12m、非同窗」；不能讓讀者以公司 PDF 連結誤以為 38x 來自公司。

## 不可擴張的結論

model 與 README 都把 2,700 視為 540 個 H2 rows × 5 種形狀 × 4 個研究倍數的自選網格，並明示不是機率、不是市場排除。故 observer 不得把「三張卡／網格內 38x 最高 +7.3%」說成市場範圍、機率或全市場上限；也不得把 2027H1 的研究形狀說成公司預測。

## GO 前必要條件

1. 由整合者補齊並 hash-lock `coverage-approval.json`，讓 render 實際通過；再驗證 approval 內列出的檔案與目前檔案一致。
2. 將 38x 的非同窗限制移到每張 card 或其緊鄰標籤，避免只靠段落說明。
3. 在每張卡補 Q3 營收／GM 假設，因為卡片的四季 EPS 已含 Q3。
4. 在展開區附 38x 轉述來源的直接連結與未具名／非同窗限制。
5. 保留三個情境的「研究設定／壓力測試」身分，並保留 2,700 網格不是市場範圍或機率的限制。
