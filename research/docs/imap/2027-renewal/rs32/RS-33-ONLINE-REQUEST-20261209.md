# RS-33 上網請示清單（2026-12-09（星期三）產生，未執行）

由 `make_online_request.py` 從離線盤點表產生；機器版 `evidence/2026-12-09-rs33-online-request.json`。本清單產生時零網路請求；網址都取自 repo 已記錄的官方入口。

**排序**：每次 GET 上限格數（上限＝內容到位且效期可寫；不是預期值），同分再看預期命中。

**效期前提**：補回來的值仍要有效期：公司簡報、重大訊息、財報都不寫本件期限。轉／缺／漲／估值要本人同時准 D1（把「原件沒寫期限，來源到期日視同 R=2027-03-31」放寬到非財因子），否則補到值也會被效期擋；催化若原件寫明 2027Q1 日期，效期寫法另裁（D4）。

**共同停點（每項都適用，表內只列各項自己的停點）**：HTTP 非 200、有轉址、要登入或 POST、出現查詢過於頻繁或驗證頁、空頁或「查無資料」、公司或月份不符：該項立刻停，留失敗收據，不重試、不換網址。

**回存**：寫入 .tmp/rs33/online-<取件日>/<項目>/ 全新子目錄：原始回應 bytes、HTTP 狀態、台北取得時間、bytes、SHA-256、表頭或頁碼定位；失敗另存收據；SHA256SUMS。原件全文不進 Git，只提交 SHA 與定位。

**取法**：`curl -q --proto '=https' --fail-with-body --max-redirs 0 --output <新檔> '<核准網址>'（不帶 cookie、不帶憑證）`；同一主機兩次請求至少間隔 3 秒；連續 3 次失敗整批停。

## 建議分批

- **第一批**（29 次 GET）：D1 不花 GET；本機完全沒有簡報的 7 家，一份 Q3 簡報最有機會補轉。
- **第二批**（35 次 GET）：估值輸入；只有本人也要在續期前處理估值（倍數依據、口徑）才值得抓。
- **最後**（105 次 GET）：預期命中低：11 月會後場次都沿用舊簡報；重大訊息標題多不足以補欄。

全表上限 169 次 GET。

## 逐項

| # | 項目 | 方向／代表股 | 補哪幾格 | GET 上限 | 每 GET 上限格數 | 預期命中 | 官方入口 | 停點 |
| ---: | --- | --- | --- | ---: | ---: | --- | --- | --- |
| 1 | D1-0GET：不用上網：本人裁 D1（無期限例外放寬到非財因子） | — | D04-轉、D07-轉、D15-轉 | 0 | — | 高：值與 observedAt 已在，只缺效期 | — | — |
| 2 | B-2327：國巨：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 14／2327 國巨 | D14-轉、D14-缺、D14-漲、D14-催化 | 2 | 2.0 | 低：本機已有該公司 Q3 簡報；11/21 之後的 11 月場次（115/11/24）都沿用同一份；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=2327&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 3 | B-2330：台積電：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 10／2330 台積電 | D10-轉、D10-缺、D10-漲、D10-催化 | 2 | 2.0 | 低：本機已有該公司 Q3 簡報；11 月場次的附件都已在本機；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=2330&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 4 | B-3017：奇鋐：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 3／3017 奇鋐 | D03-轉、D03-缺、D03-漲、D03-催化 | 2 | 2.0 | 低：本機已有該公司 Q3 簡報；11/21 之後的 11 月場次（115/11/26）都沿用同一份；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=3017&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 5 | B-3037：欣興：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 11／3037 欣興 | D11-轉、D11-缺、D11-漲、D11-催化 | 2 | 2.0 | 低：本機已有該公司 Q3 簡報；11/21 之後的 11 月場次（115/11/24、115/11/25）都沿用同一份；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=3037&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 6 | B-6213：聯茂：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 5／6213 聯茂 | D05-轉、D05-缺、D05-漲、D05-催化 | 2 | 2.0 | 低：本機已有該公司 Q3 簡報；11/21 之後的 11 月場次（115/11/23、115/11/24）都沿用同一份；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=6213&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 7 | B-6781：AES-KY：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 8／6781 AES-KY | D08-轉、D08-缺、D08-漲、D08-催化 | 2 | 2.0 | 低：本機已有該公司 Q3 簡報；11 月場次的附件都已在本機；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=6781&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 8 | B-6782：視陽：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 18／6782 視陽 | D18-轉、D18-缺、D18-漲、D18-催化 | 2 | 2.0 | 低：本機已有該公司 Q3 簡報；11 月場次的附件都已在本機；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=6782&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 9 | B-1560：中砂：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 9／1560 中砂 | D09-缺、D09-漲、D09-催化 | 2 | 1.5 | 低：本機已有該公司 Q3 簡報；11/21 之後的 11 月場次（115/11/25）都沿用同一份；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=1560&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 10 | B-3231：緯創：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 1／3231 緯創 | D01-缺、D01-漲、D01-催化 | 2 | 1.5 | 低：本機已有該公司 Q3 簡報；11/21 之後的 11 月場次（115/11/24）都沿用同一份；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=3231&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 11 | B-3661：世芯-KY：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 7／3661 世芯-KY | D07-缺、D07-漲、D07-催化 | 2 | 1.5 | 低：本機已有該公司 Q3 簡報；11 月場次的附件都已在本機；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=3661&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 12 | B-6446：藥華藥：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 15／6446 藥華藥 | D15-缺、D15-漲、D15-催化 | 2 | 1.5 | 低：本機已有該公司 Q3 簡報；11 月場次的附件都已在本機；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=6446&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 13 | A-1519：本機沒有任何 華城 法說簡報：重抓 115/10、12 法說日曆，取最多 2 份新附件 | 12／1519 華城 | D12-轉、D12-缺、D12-漲、D12-催化 | 4 | 1.0 | 中：Q3 法說簡報通常揭露產品或應用別營收，對轉有機會；同規格價格、未交訂單很少揭露，缺／漲預期少 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=1519&year=115&month=10`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=1519&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<日曆列出的附件檔名>` | 日曆該月查無場次就停該月；有場次但沒附件就停；附件檔名已在本機就不抓；最多 2 份 PDF |
| 14 | A-2345：本機沒有任何 智邦 法說簡報：重抓 115/10、12 法說日曆，取最多 2 份新附件 | 2／2345 智邦 | D02-轉、D02-缺、D02-漲、D02-催化 | 4 | 1.0 | 中：Q3 法說簡報通常揭露產品或應用別營收，對轉有機會；同規格價格、未交訂單很少揭露，缺／漲預期少 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=2345&year=115&month=10`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=2345&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<日曆列出的附件檔名>` | 日曆該月查無場次就停該月；有場次但沒附件就停；附件檔名已在本機就不抓；最多 2 份 PDF |
| 15 | A-2404：本機沒有任何 漢唐 法說簡報：重抓 115/10、12 法說日曆，取最多 2 份新附件 | 13／2404 漢唐 | D13-轉、D13-缺、D13-漲、D13-催化 | 4 | 1.0 | 中：Q3 法說簡報通常揭露產品或應用別營收，對轉有機會；同規格價格、未交訂單很少揭露，缺／漲預期少 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=2404&year=115&month=10`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=2404&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<日曆列出的附件檔名>` | 日曆該月查無場次就停該月；有場次但沒附件就停；附件檔名已在本機就不抓；最多 2 份 PDF |
| 16 | A-3029：本機沒有任何 零壹 法說簡報：重抓 115/10、12 法說日曆，取最多 2 份新附件 | 17／3029 零壹 | D17-轉、D17-缺、D17-漲、D17-催化 | 4 | 1.0 | 中：Q3 法說簡報通常揭露產品或應用別營收，對轉有機會；同規格價格、未交訂單很少揭露，缺／漲預期少 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=3029&year=115&month=10`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=3029&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<日曆列出的附件檔名>` | 日曆該月查無場次就停該月；有場次但沒附件就停；附件檔名已在本機就不抓；最多 2 份 PDF |
| 17 | A-3491：本機沒有任何 昇達科 法說簡報：重抓 115/10、12 法說日曆，取最多 2 份新附件 | 20／3491 昇達科 | D20-轉、D20-缺、D20-漲、D20-催化 | 4 | 1.0 | 中：Q3 法說簡報通常揭露產品或應用別營收，對轉有機會；同規格價格、未交訂單很少揭露，缺／漲預期少 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=3491&year=115&month=10`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=3491&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<日曆列出的附件檔名>` | 日曆該月查無場次就停該月；有場次但沒附件就停；附件檔名已在本機就不抓；最多 2 份 PDF |
| 18 | B-1303：南亞：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 19／1303 南亞 | D19-缺、D19-漲 | 2 | 1.0 | 低：本機已有該公司 Q3 簡報；11 月場次的附件都已在本機；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=1303&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 19 | C-1519：華城：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 12／1519 華城 | D12-轉、D12-缺、D12-漲、D12-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=1519&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=1519&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=1519&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 20 | C-2327：國巨：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 14／2327 國巨 | D14-轉、D14-缺、D14-漲、D14-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=2327&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=2327&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=2327&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 21 | C-2330：台積電：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 10／2330 台積電 | D10-轉、D10-缺、D10-漲、D10-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=2330&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=2330&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=2330&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 22 | C-2345：智邦：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 2／2345 智邦 | D02-轉、D02-缺、D02-漲、D02-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=2345&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=2345&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=2345&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 23 | C-2404：漢唐：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 13／2404 漢唐 | D13-轉、D13-缺、D13-漲、D13-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=2404&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=2404&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=2404&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 24 | C-2883：凱基金：重大訊息列表 115/12（11 月全月已在 12/04 取得），標題相關才抓逐件正文，最多 2 件 | 16／2883 凱基金 | D16-轉、D16-漲、D16-催化 | 3 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=2883&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=2883&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 25 | C-3017：奇鋐：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 3／3017 奇鋐 | D03-轉、D03-缺、D03-漲、D03-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3017&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3017&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=3017&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 26 | C-3029：零壹：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 17／3029 零壹 | D17-轉、D17-缺、D17-漲、D17-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3029&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3029&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=3029&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 27 | C-3037：欣興：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 11／3037 欣興 | D11-轉、D11-缺、D11-漲、D11-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3037&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3037&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=3037&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 28 | C-3491：昇達科：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 20／3491 昇達科 | D20-轉、D20-缺、D20-漲、D20-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3491&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3491&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=3491&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 29 | C-6213：聯茂：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 5／6213 聯茂 | D05-轉、D05-缺、D05-漲、D05-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=6213&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=6213&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=6213&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 30 | C-6442：光聖：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 6／6442 光聖 | D06-轉、D06-缺、D06-漲、D06-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=6442&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=6442&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=6442&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 31 | C-6781：AES-KY：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 8／6781 AES-KY | D08-轉、D08-缺、D08-漲、D08-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=6781&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=6781&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=6781&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 32 | C-6782：視陽：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 18／6782 視陽 | D18-轉、D18-缺、D18-漲、D18-催化 | 4 | 1.0 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=6782&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=6782&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=6782&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 33 | A-6442：本機沒有任何 光聖 法說簡報：重抓 115/10、11、12 法說日曆，取最多 2 份新附件 | 6／6442 光聖 | D06-轉、D06-缺、D06-漲、D06-催化 | 5 | 0.8 | 中：Q3 法說簡報通常揭露產品或應用別營收，對轉有機會；同規格價格、未交訂單很少揭露，缺／漲預期少 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=6442&year=115&month=10`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=6442&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=6442&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<日曆列出的附件檔名>` | 日曆該月查無場次就停該月；有場次但沒附件就停；附件檔名已在本機就不抓；最多 2 份 PDF |
| 34 | A-2883：本機沒有任何 凱基金 法說簡報：重抓 115/10、12 法說日曆，取最多 2 份新附件 | 16／2883 凱基金 | D16-轉、D16-漲、D16-催化 | 4 | 0.75 | 低：金控法說多為財務數字，轉／漲要分部淨收益與費率 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=2883&year=115&month=10`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=2883&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<日曆列出的附件檔名>` | 日曆該月查無場次就停該月；有場次但沒附件就停；附件檔名已在本機就不抓；最多 2 份 PDF |
| 35 | C-1560：中砂：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 9／1560 中砂 | D09-缺、D09-漲、D09-催化 | 4 | 0.75 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=1560&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=1560&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=1560&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 36 | C-3231：緯創：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 1／3231 緯創 | D01-缺、D01-漲、D01-催化 | 4 | 0.75 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3231&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3231&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=3231&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 37 | C-3661：世芯-KY：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 7／3661 世芯-KY | D07-缺、D07-漲、D07-催化 | 4 | 0.75 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3661&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=3661&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=3661&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 38 | C-6446：藥華藥：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 15／6446 藥華藥 | D15-缺、D15-漲、D15-催化 | 4 | 0.75 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=6446&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=6446&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=6446&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 39 | B-2344：華邦電：抓 115/12 法說日曆，只有出現本機沒有的新附件檔名才抓 1 份 | 4／2344 華邦電 | D04-催化 | 2 | 0.5 | 低：本機已有該公司 Q3 簡報；11 月場次的附件都已在本機；下一份新財報簡報通常在 2027 年第一季法說 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=2344&year=115&month=12`<br>`https://mopsov.twse.com.tw/nas/STR/<新附件檔名>` | 日曆查無場次、或附件檔名已在本機就停；最多 1 份 PDF |
| 40 | C-1303：南亞：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 19／1303 南亞 | D19-缺、D19-漲 | 4 | 0.5 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=1303&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=1303&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=1303&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 41 | C-2344：華邦電：重大訊息列表 115/11 全月與 115/12，標題相關才抓逐件正文，最多 2 件 | 4／2344 華邦電 | D04-催化 | 4 | 0.25 | 低：12/04 的 2882／2883 共 51 列沒有一列單憑標題足以補欄；逐件正文多為例行公告 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=2344&year=115&month=11`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&step=1&firstin=1&off=1&TYPEK=all&co_id=2344&year=115&month=12`<br>`https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month={m}&seq_no={seq}&spoke_time={time}&spoke_date={date}&co_id=2344&TYPEK=<sii|otc>` | 列表沒有與該格直接相關的標題就停，不抓正文；正文最多 2 件 |
| 42 | E-1519：華城：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 12／1519 華城 | 輸入：D12-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=1519&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=1519&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 43 | E-1560：中砂：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 9／1560 中砂 | 輸入：D09-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=1560&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=1560&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 44 | E-2327：國巨：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 14／2327 國巨 | 輸入：D14-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2327&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2327&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 45 | E-2330：台積電：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 10／2330 台積電 | 輸入：D10-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2330&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2330&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 46 | E-2344：華邦電：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 4／2344 華邦電 | 輸入：D04-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2344&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2344&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 47 | E-2345：智邦：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 2／2345 智邦 | 輸入：D02-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2345&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2345&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 48 | E-2404：漢唐：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 13／2404 漢唐 | 輸入：D13-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2404&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2404&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 49 | E-3017：奇鋐：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 3／3017 奇鋐 | 輸入：D03-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3017&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3017&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 50 | E-3029：零壹：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 17／3029 零壹 | 輸入：D17-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3029&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3029&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 51 | E-3037：欣興：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 11／3037 欣興 | 輸入：D11-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3037&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3037&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 52 | E-3231：緯創：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 1／3231 緯創 | 輸入：D01-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3231&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3231&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 53 | E-3661：世芯-KY：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 7／3661 世芯-KY | 輸入：D07-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3661&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3661&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 54 | E-6213：聯茂：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 5／6213 聯茂 | 輸入：D05-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=6213&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=6213&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 55 | E-6442：光聖：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 6／6442 光聖 | 輸入：D06-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=6442&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=6442&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 56 | E-6446：藥華藥：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 15／6446 藥華藥 | 輸入：D15-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=6446&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=6446&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 57 | E-6781：AES-KY：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 8／6781 AES-KY | 輸入：D08-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=6781&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=6781&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 58 | E-6782：視陽：2025Q4（全年）與 2026Q1 合併財報，湊四季 EPS 輸入 | 18／6782 視陽 | 輸入：D18-估值 | 2 | 0.0 | 輸入高、整格 0：只補 EPS 輸入；倍數依據、單季 Q4 口徑（全年減前三季）與效期都還要另裁或研究 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=6782&SYEAR=2025&SSEASON=4&REPORT_ID=C`<br>`https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=6782&SYEAR=2026&SSEASON=1&REPORT_ID=C` | 回應不是該公司該季 iXBRL 就停；RS-54 有回應 SHA 的，回應不同要記差異，不覆寫舊紀錄 |
| 59 | H-BWIBBU：估值日 TWSE 上市個股本益比、淨值比、收盤價（一次全市場） | — | 輸入：D01-估值、D02-估值、D03-估值、D04-估值、D05-估值、D06-估值、D07-估值、D08-估值、D09-估值、D10-估值、D11-估值、D12-估值、D13-估值、D14-估值、D15-估值、D16-估值、D17-估值、D18-估值 | 1 | 0.0 | 輸入高、整格 0：只給同日價格與市場倍數，可比倍數仍是研究選擇 | `https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=<估值日 YYYYMMDD>&selectType=ALL&response=html` | 估值日要先由助理指定；非交易日或回空表就停 |

## 各格要的原件

轉／缺／漲／估值取 RS-52 await_source 原註，不另編。

- D01-估值：能重建 four-quarter 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「美銀同窗15倍，2026-09-10媒體轉述」及窗口可比性。
- D01-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D01-漲：緯創相同規格整櫃伺服器的前後成交價，以及排除配置、用料和服務變更後的機櫃毛利影響
- D01-缺：緯創或具名客戶最新相同規格整櫃伺服器的未交訂單、供貨缺口或交期變動
- D01-轉：緯創官方同期間整櫃新平台交付量、營收占比與可與既有業務分開的新平台營業利益
- D02-估值：能重建 four-quarter 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「內部凍結研究情境倍數」及窗口可比性。
- D02-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D02-漲：智邦同速率、同配置交換器實際成交價的前後對照，以及毛利變動的拆解
- D02-缺：智邦或具名客戶按規格公布的高速交換器供貨、未交訂單或交期
- D02-轉：智邦 800G 交換器及系統整合的新業務收入、占比、營業利益和既有交換器業務的對照
- D03-估值：能重建 four-quarter 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「內部凍結研究情境倍數」及窗口可比性。
- D03-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D03-漲：奇鋐同規格散熱件的實際售價、客戶採購降價或議價原件及毛利影響
- D03-缺：奇鋐同規格散熱件或液冷件的未交訂單、供貨與交期原表
- D03-轉：奇鋐新液冷產品的量產出貨、營收占比及液冷營業利益或毛利貢獻
- D04-估值：能重建 four-quarter 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「內部凍結研究情境倍數」及窗口可比性。
- D04-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D04-轉：華邦電新事業營收及營業利益拆分，能辨別既有 NOR 或一般 DRAM 的供需循環與產品結構改善
- D05-估值：能重建 four-quarter 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「內部凍結研究情境倍數」及窗口可比性。
- D05-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D05-漲：聯茂同等級 CCL 成交價，另拆產品組合、銅箔等原料成本與轉嫁後的毛利
- D05-缺：聯茂成品 CCL 的供需、未交訂單或交期原件，並列原料供應的影響
- D05-轉：聯茂低損耗材料的量產、產品別營收占比及獲利資料
- D06-估值：能重建 four-quarter 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「內部凍結研究情境倍數」及窗口可比性。
- D06-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D06-漲：光聖同頻寬、同規格產品的實際售價及毛利，排除產品規格升級
- D06-缺：光聖成品交期與未交訂單，並列原料短缺造成的交付損失
- D06-轉：光聖新光通訊業務與既有光被動產品各自的量產、營收和持續獲利
- D07-估值：能重建 four-quarter 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「內部凍結研究情境倍數」及窗口可比性。
- D07-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D07-漲：世芯-KY 同製程同範圍 ASIC 服務的實際單價與成本，排除專案組合改變
- D07-缺：世芯-KY 具名客戶的服務供給、未滿足訂單與交期，並列投片供應風險
- D07-轉：世芯-KY 先進製程量產統包持續獲利與一次性 NRE 的分項資料
- D08-估值：能重建 four-quarter 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「內部凍結研究情境倍數」及窗口可比性。
- D08-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D08-漲：AES-KY 相同容量與配置 BBU 的實際售價、成本和毛利
- D08-缺：AES-KY 同規格 BBU 的具名出貨缺口和交期，另列認證限制
- D08-轉：AES-KY 新 BBU 業務營收占比、同規格出貨及單組獲利
- D09-估值：能重建 four-quarter 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「內部凍結研究情境倍數」及窗口可比性。
- D09-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D09-漲：中砂或具名客戶同規格 ABU 的調價生效文件與成交價
- D09-缺：中砂或具名客戶的耗材未交訂單、實際交期與可交付產能
- D09-轉：中砂 ABU 或其他升級產品的量產收入及同口徑獲利拆分
- D10-估值：能重建 normalized 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「內部凍結研究情境倍數」及窗口可比性。
- D10-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D10-漲：台積電同製程、同封裝內容及同交易條件的實際售價與毛利變動
- D10-缺：台積電或具名客戶當期先進封裝實際未滿足需求、可分配產能或交期
- D10-轉：台積電先進封裝和既有業務各自的實際營收、營業利益及占比
- D11-估值：能重建 core-same-window 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「內部凍結研究情境倍數」及窗口可比性。
- D11-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D11-漲：欣興或具名客戶同層數與同規格 ABF 載板的實際成交價及毛利變動
- D11-缺：欣興 ABF 成品供貨、交期與未交訂單，另列原料壓力對交付的影響
- D11-轉：欣興高階 AI 載板的本業營收與獲利橋，另列業外或一次性收益
- D12-估值：能重建 four-quarter 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「內部凍結研究情境倍數」及窗口可比性。
- D12-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D12-漲：華城同規格設備的前後標案或成交價，並表列成本與條款變更
- D12-缺：華城或具名客戶同類重電設備的實際排單、供貨缺口和交期
- D12-轉：華城具名新電網業務的營收與營業利益，能和既有重電接單交付分開
- D13-估值：能重建 2026H2-2027H1-scenario 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「2026-09-16(Wed)官方PE；同業集合與中位數為研究選擇」及窗口可比性。
- D13-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D13-漲：漢唐同工項、同工程範圍與同契約條件的成交價及毛利
- D13-缺：漢唐或具名業主的廠務服務未滿足需求、投標產能或交付期
- D13-轉：漢唐在手廠務訂單以外的新業務收入、獲利占比與實際交付
- D14-估值：能重建 2026H2-2027H1-scenario 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「9/15凱美TTM 28.25倍取約8%研究折讓為26倍；國巨自身TTM 36.16倍只作交叉參考」及窗口可比性。
- D14-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D14-漲：國巨同規格被動元件調價與實際成交價，另拆產品組合、投入成本與轉嫁
- D14-缺：國巨或具名客戶同規格被動元件的未交訂單、供貨量或交期
- D14-轉：國巨升級品項或新業務的收入占比、量產與本業獲利拆分
- D15-估值：能重建 2026H2-2027H1-scenario 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「具名2027FY倍數，跨窗口研究採用」及窗口可比性。
- D15-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D15-漲：藥華藥同國家、劑型、給付條件的公司淨售價或官方支付價原件
- D15-缺：藥華藥、主管機關或具名通路的供給短缺、訂單未交或交付資料
- D15-轉：藥華藥 ET 新適應症的實際銷售、獲利貢獻及核准或給付涵蓋的地區
- D16-估值：凱基金及國泰金同一期間財報的每股淨值，以及兩股同一交易日的收盤價和可比理由。
- D16-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D16-漲：凱基金具名同類金融服務、相同條件與同口徑的費率或淨利差變化
- D16-缺：P4 該版金融業缺因子適用規則，以及凱基金業務分類與實際營運範圍
- D16-轉：凱基金具名新業務的分部淨收益與獲利占比，對照原有金控業務
- D17-估值：能重建 2026H2-2027H1-scenario 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「9/15零壹自身TTM 16.90倍套同窗EPS；獲利窗口不同，屬研究假設」及窗口可比性。
- D17-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D17-漲：零壹同範圍資訊服務的成交價與成本，排除授權和維運內容變更
- D17-缺：零壹或具名客戶同類資訊服務的未滿足訂單與可交付工期
- D17-轉：零壹新產品及新客戶獲利可持續性的公司分部收入與毛利
- D18-估值：能重建 2026H2-2027H1-scenario 窗口的完整 EPS 底稿、歸母獲利與股數／稀釋及重編口徑。 倍數需重驗原依據「永豐2027年度12.5倍移用至四季研究窗口」及窗口可比性。
- D18-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D18-漲：視陽同材質、度數區間及同通路條件的實際成交價與成本
- D18-缺：視陽或具名客戶按規格公布的隱形眼鏡未交量、交期與可交付產能
- D18-轉：視陽新產品與新客戶收入、量產和利潤貢獻的公司拆分
- D19-漲：南亞同規格電子材料成交價與毛利的前後對照，另拆銅價、利用率、產品組合與化工報價
- D19-缺：南亞電子材料未交訂單、客戶交期或成品供需資料及公司利用率
- D20-估值：昇達科併購後歸母獲利、稀釋股數和 2027H1 假設的同窗估值底稿。
- D20-催化：2027Q1 具名事件、日期與獲利連結的公司原件（法說、重大訊息或監管公告）；空頁不能判 false
- D20-漲：昇達科同規格低軌衛星射頻產品的成交價及成本，排除併表與產品組合變化
- D20-缺：昇達科或具名客戶低軌衛星射頻產品的未交訂單、成品供應缺口或交期
- D20-轉：昇達科併購後 AI RF 事業的分部收入與持續營業利益，另列併表及一次性項目

## 上網也補不到的

- headline：D01-標題、D02-標題、D03-標題、D04-標題、D05-標題、D06-標題、D07-標題、D08-標題、D09-標題、D10-標題、D11-標題、D12-標題、D13-標題、D14-標題、D15-標題、D16-標題、D17-標題、D18-標題、D19-標題、D20-標題（標題是研究結論，前四項有據後才寫；不是抓得到的原件）
- financialGap：D16-缺（要先有 P4 該版金融業缺因子適用規則（RS-52 原註））
- disabled：D01-轉（本人 W-A 停用：S2 伺服器出貨在緯創 IR（12/06 回 403），S3 季報 PDF 要 POST 下載；要另請示，不在本表）
- valuationMultiple：—（可比倍數是研究選擇，抓不到「正確倍數」；E／H 只給輸入）
