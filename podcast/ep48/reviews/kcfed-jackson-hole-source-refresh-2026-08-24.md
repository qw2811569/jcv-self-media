# EP48《每週台股大小事》Kansas City Fed 來源補抓

時間：2026-08-24T11:53:31+08:00

## 原因

`每週台股大小事/calendar-feed.json` 原先把 `kcfed-jackson-hole-2026` 記為 `fetch_failed`，使 feed coverage 維持 `partial`。本次只補抓同一個已登記的官方 URL，不改事件日期、主題或 editorial 判斷。

## 官方來源與原始 bytes

- publisher：Federal Reserve Bank of Kansas City
- URL：`https://www.kansascityfed.org/pdf/general/generalpage/15592/`
- HTTP：`200`
- Content-Type：`application/pdf`
- bytes：`94911`
- SHA-256：`03e297c1fa1c58b043eeec5b127a8cadef667e45619f80e4fad518d72a3b6a98`

同一 URL 連續抓取兩次，兩次原始 response bytes 的 SHA-256 都是上述值；沒有用網頁摘要或二手文章代替 raw hash。

官方 PDF 明載：2026 年活動日期為 `2026-08-27(Thu)` 至 `2026-08-29(Sat)`，主題為 `Financial Innovation: Implications for Payments and Policy.`。這兩項與 current feed 既有事件內容一致。

同日另核對 Kansas City Fed 的 2026 symposium landing page與 FAQ；官方目前呈現日期與主題，尚未呈現 2026 個別講者時程。因此 current uncertainty 更新為：`截至 2026-08-24(Mon)，官方頁只公布日期與主題；個別講者時間表尚未公開`。

## 變更邊界

- `calendar-feed.json` 只把該 source 的 `retrieval_status` 改為 `fetched`、填入 raw SHA／retrieved_at，並將 export coverage 改為 `configured`。
- canonical `calendar.json` 必須由 collector 重生，不手改。
- 圖卡 copy、editorial review、HTML／PNG 與 release 狀態由後續 current render／雙 reviewer 另行決定；本檔不等於發布核准。
