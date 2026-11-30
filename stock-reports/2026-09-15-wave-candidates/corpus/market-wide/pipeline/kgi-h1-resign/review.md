# 凱基金 H1 新聞稿遮罩與重簽（RS-71，比照 R105）

裁決依據：RS-71 施工單（`RS-71-kgi-resign.md`），比照 R105 的 D14 遮罩重簽；本人 2026-11-27 經 MacBook Home Assistant 轉達的裁定。

| 項目 | 依據 |
| --- | --- |
| 檔案 | `corpus/market-wide/raw-new/kgi-h1-results.html`，沿用原引用路徑交付遮罩版 |
| 原始 blob | P5 Git blob `341aedc94c3bc74a0a4545d782f075ef030641c2`（`fd6f2bf` 還原，收錄備份 `0a2b256`） |
| 舊 SHA-256 | `231a1c3e31da403b7d8dbe354f912ece532182068065df3fe7cb50e75d32377e`，80,201 bytes；`raw-new/source-manifest.json:259`、`admission/source-files.json:12954` |
| 新 SHA-256 | `ba3aa6ad472c283316023727eeb7cc9c17af6c2fc7369956299271ded0649427`，80,106 bytes |
| 腳本 | `mask-kgi-csrf.py`，SHA-256 記於 `receipt.json` |
| 遮罩範圍 | 原始行 120，ASP.NET 匿名防偽欄位 `__RequestVerificationToken` 的 `value`，共 1 處，替換為 `[MASKED-CSRF]`。行數不變（951 行）。 |

## 防漏查核

- 先在已知欄位識別原值，再對整份成品逐一搜尋，原值命中 0；HTML 實體解碼後再搜一次，也是 0。
- 原值任一 16 字元片段在成品中命中 0；另以 8 字元片段離線複核，亦為 0。
- R105 同一組八類憑證樣式掃描，命中 0。
- 原始內容只在離線程序記憶體內比對，未落檔、未輸出值、未進入日誌或模型輸入；暫存成品寫入被 `.gitignore` 排除的 `.tmp/` 後才移到原路徑。
- 其他疑似憑證：無。行 39 為公開的 `google-site-verification` meta，行 36、43、52、119 等為頁面元件 ID 與 GUID，行 948 為 SRI integrity 雜湊，皆非憑證，未變更。

## 研究欄位逐項核對

遮罩前後只差行 120；去除 HTML 標籤後的可見文字完全相同。研究採用的欄位，在遮罩版可逐項核對：

| 欄位 | 沿用值 | 遮罩 HTML 行號 |
| --- | --- | --- |
| 公司、期間、刊登日 | 凱基金控（2883），2026 年上半年；「今(31)日」即 2026-08-31(Mon) | 666、694 |
| H1 稅後淨利 | 284.4 億元，與研究輸入 `h1_attributable_profit_twd_thousands` 28,440,126 千元（取自交易所損益表）一致 | 666、694 |
| H1 EPS | 1.64 元（`h1_eps`） | 694 |
| 普通股每股淨值 | 2026-06-30 為 26.71 元（`h1_common_bps_twd`）；1/1 為 18.6 元 | 694 |
| 壽險 CSM | 6 月底餘額 2,436 億元；研究只作警示，不當現金或可分配權益 | 696 |

`new-sector-inputs.json`、`raw-new/source-manifest.json` 與 `admission/source-files.json` 未改，舊 SHA 留作歷史紀錄；9/29 重建改由 `verify.mjs` 依本收據驗證遮罩版。

## 歷史處置

舊 blob 仍存在於 `fd6f2bf`、`5b5144b` 以前的 PR 提交與收錄備份 `0a2b256`。本次未改寫歷史；遠端 PR refs、備份及既有交付副本的處置，需由有權者另行決定。`admission/source-files.json` 對該項標註的 `exact-masked-snapshot-in-backup` 與舊 blob 實況不符，一併待處置。
