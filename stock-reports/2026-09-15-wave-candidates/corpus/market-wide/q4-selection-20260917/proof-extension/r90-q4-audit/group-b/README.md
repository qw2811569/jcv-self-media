# R90 Q4 事件稽核：Group B

查核日：**2026-09-20(Sun)**。本包只回答 1519 華城、2404 漢唐、2327 國巨、3491 昇達科在 **2026-10 至 2026-12** 是否已有具名事件、日期與可核對的獲利傳導。

## 結論

四家公司截至查核日的 `q4_qualifying` 均為 `false`。2404、2327、3491 的 `event`、`dated`、`profitLink` 均已在完整法說原件上逐項查核且為 `false`；1519 因最新2026官方簡報bytes遭攔截，三項均標 `not_assessable`／`checked:false`／`found:unknown`，不把未取得原件解讀成不存在。三項理由分開保存。法說中讀到的產能、H2／全年展望、Q3稼動、在手合約與客戶認證另列為 `operational_background`，不升格為Q4催化。例行月營收、已發生的 Q2 財報／法說、Q3 日期，以及 2027 展望都沒有挪進 Q4。

| 代號 | 公司 | Q4 官方具名事件 | 日期 | 獲利傳導 | 稽核判斷 |
|---|---|---:|---:|---:|---|
| 1519 | 華城 | false | false | false | 長期電網／變壓器需求沒有 Q4 具名日期、增量金額與認列橋 |
| 2404 | 漢唐 | false | false | false | 完整讀25/25頁；1–5月累計及2026全年認列逾50%不是Q4日期或Q4獲利橋 |
| 2327 | 國巨 | false | false | false | 2026-07-29(Wed) Q2 法說及9月活動在 Q4 前；未找到 Q4 量價事件 |
| 3491 | 昇達科 | false | false | false | 完整讀14/14頁；既有客戶關係延續及產能背景未形成Q4新事件 |

`research.json` 保存每家公司搜尋範圍、官方 URL、抓取 hash、頁面／段落短意譯與 2026-10／11／12 回查點。`raw/` 保存三份逐頁讀畢的最新官方法說原件及文字副本：漢唐 2026-06-11(Thu) 25/25頁、國巨 2026-07-29(Wed) 14/14頁、昇達科 2026-08-28(Fri) 14/14頁；文字由 PyMuPDF `fitz` 逐頁產出，保留頁碼，不採不完整 CMap 零命中。另補封存六個原本只有 hash、沒有本機bytes的官方頁面；1519 三個官方來源與國巨 WebPro 頁仍抓不到可重現bytes，已明列 `hash_status: not_archived`／`hash_source`，並標 coverage incomplete 或未取得，不冒充原件。

本包只供研究稽核；沒有改 `pipeline/direction-score-inputs.json`、分數、排名、課程、shared score、manifest、VM 或部署。
