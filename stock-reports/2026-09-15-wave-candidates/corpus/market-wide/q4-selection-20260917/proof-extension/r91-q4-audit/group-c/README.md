# R91 Q4 audit — group-c

資訊截點：`2026-09-18（星期五）`。本目錄只處理 1560 中砂、6446 藥華藥的 2026 Q4 具名事件、日期窗口與獲利傳導；沒有改現行 map、score、課程或 VM。

## 覆蓋與原件

- 1560：完整讀取官方 2026-08-11（星期二） 法說 36/36 頁、2026H1 財報 59/59 頁；法說 p13 另以 `raw/1560/page-13.png` render 核對。官方法說 URL 為 `https://mopsov.twse.com.tw/nas/STR/156020260811M001.pdf`。
- 6446：完整讀取官方 2026-08-25（星期二） 法說 30/30 頁、2026-08-12（星期三） 法說 26/26 頁、2026H1 財報 69/69 頁；2026-08-25（星期二） 法說 p16 以 `raw/6446/page-16.png` render 核對。兩場簡報 URL 分別為 `https://mopsov.twse.com.tw/nas/STR/644620260825M001.pdf`、`https://mopsov.twse.com.tw/nas/STR/644620260812M001.pdf`。
- 官方財報與 MOPS HTML 快照也保存於 `raw/`，每份 bytes SHA-256 與 provenance 在 `research.json.source_manifest`。封存檔沒有保留可重現直鏈／查詢參數者，`url` 明列 `null`；MOPS 查詢入口未冒充原件 URL。PDF 同步保存全文文字抽取檔，供 coverage 重驗；抽取檔不是原件替代品。

## 判斷

- **1560 中砂**：`event=true`、`dated=true`、`profitLink=true`（綜合證據）。官方 p13 是「2026年第四季產能目標7萬顆以上」及「12吋產能將滿載至年底」，並寫高階產品組合提高以提升營收及毛利率；舊 `challengers-research.md:94-98` 與 `challengers-models.json` base Q4 列已把容量／組合假設接到總營收、營益、歸母與 EPS，可重算但屬研究模型，不是公司逐部門 guidance。滿載是公司展望，不等於客戶買不到。
- **6446 藥華藥**：`event=true`、`dated=true`、`profitLink=false`。兩場官方法說均列「中國–2026.11、韓國–2026.12，預計取證時間（申請日期）」；月份級日期保留月份，不補日。取證後醫保／醫院准入、價格、出貨及收入認列均未在查核原件中取得，故不把監管事件推成 Q4 獲利。

## 原件重驗

執行 `sha256sum raw/**/*`（以 Python 遞迴計算）可對上 `research.json.source_manifest`；PDF page count 與完整閱讀範圍也列在各公司的 `coverage`。`page-13.png`、`page-16.png` 是相關原文的視覺核對副本，不另作新證據。

「未找到」只限本 README 與 JSON 寫明的官方查核範圍，不寫成不存在；2027、H2、例行財報與股利均未充作 Q4 營運催化。
