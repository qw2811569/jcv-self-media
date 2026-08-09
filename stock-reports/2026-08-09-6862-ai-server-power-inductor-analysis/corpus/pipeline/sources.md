# claim ledger summary

ledger_count: 53

本檔由 `build_ledger_6862.py` 生成，不要手改。改 claim 請改該程式的 `CLAIMS` 表後重跑。

## 狀態分佈

| status | 筆數 | 意義 |
| --- | --- | --- |
| confirmed | 26 | ≥2 個獨立 origin 且 ≥1 個一手源 |
| unverified | 26 | 單源，正文一律標〔單源〕 |
| not-adopted | 1 | 查證後不採用（terminal） |

## 來源層級分佈

| source_tier | 筆數 |
| --- | --- |
| filing | 23 |
| company | 4 |
| official | 17 |
| media | 6 |
| estimate | 3 |

## 讀這份 ledger 前要知道的事

本案的 `unverified` 佔比偏高，原因不是查得不夠，而是這家公司的關鍵事實大量只存在於單一份公開說明書。公開說明書是 filing 級的一手源，但一份文件就是一個 origin——第二個獨立源不存在時，狀態就只能是 `unverified`，不能因為它是申報文件就升格。正文引用這些數字時一律標〔單源〕〔申報文件〕。

反過來，`confirmed` 的那些多半是「交易所揭示值 × 公司申報值」或「公司申報值 × 官方統計」兩個真正獨立的系統對得上，例如集保股權分散表與年報主要股東表在 0.03 個百分點內吻合（C012）。
