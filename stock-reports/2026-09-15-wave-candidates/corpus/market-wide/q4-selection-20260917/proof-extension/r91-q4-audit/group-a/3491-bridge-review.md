# 3491 昇達科：Q4 事件、輸入與獲利橋覆核

查核截點：`2026-09-20(Sun)`。本文件只補 Q4 catalyst 證據，不修改正式 score、map、課程或 VM。

## 原文與保存

- 中央社 CNA，2026-08-06(Thu)：[昇達科：第4季今年營運高峰　2028、2029年大成長](https://www.cna.com.tw/news/afe/202608060341.aspx)。封存原文：`raw/3491-cna-20260806.html`，SHA-256 `1850677799dfb2f5ca5820309a33a7180132dc1773d6902592a4f951649a92f8`；文字抽取：`raw/3491-cna-20260806.txt`，SHA-256 `fd357da6e16b027810069e049bf3289cd92c55e4bcb8d8f7cc2a4a69ffafed36`。
- 這是中央社對 2026-08-06(Thu) 公司法說的現場報導，屬二手報導；3491 官方法說 PDF 直鏈 `https://mopsov.twse.com.tw/nas/STR/349120260806M001.pdf` 在既有 `extra-source-receipts.json` 記錄為 HTTP 404，故不能把 CNA 文字冒充公司 PDF 原文。

## Event → input → earnings

### Event（成立）

CNA 原文摘要明載：客戶改版使 Q2 受影響、Q3 訂單重啟、Q4 是今年高峰；並提到 8 月改版影響改善、下半年營收優於上半年。這足以支持 `event=true`，事件名稱是「客戶改版後出貨／訂單重啟，Q4 年內高峰」，日期精度為季度，不能補精確日。

### Input（有定性與一個量化目標，但口徑不完整）

CNA 原文另載：上半年低軌衛星占營收 77%；Q3 改款影響訂單重啟；Q4 為高點；下半年毛利率可望達 60%；巨頻 8 月併表，合併營收增加預估僅 15%–20%。這些可作為定性／半量化輸入，但沒有 Q4 單季出貨量、ASP、費用率、稅率、少數股權或認列時點。

### Earnings bridge（不足以給 profitLink）

既有 `proof-extension/r18-unmodeled-directions-20260918.json#/models/9` 的 Q4 bridge 是：

- `rev_m=1100.0`、`EPS=3.97`；basis 寫「公司：Q4全年高峰、超過10.2億；11.0億是我的數字」。因此 11 億不是公司量化指引，而是研究者自行選定的收入假設。
- 同一模型的 Q4 EPS 3.97 不是由 CNA 的「下半年毛利率約60%」直接推導。模型說明採 Q1 淨利率 24.81% 作為淨利假設；`1100.0 × 24.81% ÷ 68.805125 百萬股 ≈ 3.97`，沒有列 Q4 毛利、營業費用、業外、稅與少數股權的逐項橋。
- 若只把 CNA 的 60% 毛利率套到 11 億，最多得到約 6.6 億元毛利，仍無法單獨重算 EPS 3.97；毛利率目標與模型淨利率假設之間缺少費用／稅／業外轉換。

所以綜合判定為：`event=true`、`dated=true`、`profitLink=false`。這與「有 Q4 高峰定性展望，不等於已有量化獲利橋」的標準一致。3491 不應只因官方 PDF 查不到 Q4 文字就維持全三格 false，也不應因研究者自訂 11 億收入而把 profitLink 升 true。

## 結論回填邊界

`remaining-13-catalyst-audit.json` 對 3491 的 `combined_reassessment` 已改為 `event=true / dated=true / profitLink=false`，並保留 `secondary_source_plus_existing_model` 證據層級。正式 score 輸入仍不修改；Q4 profitLink 後續需公司可稽核的單季量價、費用與獲利認列資料才能升級。
