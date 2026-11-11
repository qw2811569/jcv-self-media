# R91 Q4 primary audit / Group A

查核截點：2026-09-18（星期五）。本檔只研究 6213 聯茂、3017 奇鋐；把官方原件判斷與既有二手公司發言分開，未修改 score、adoption、地圖、課程或 VM。

## 判斷

- **6213 聯茂**：官方 2026Q2 簡報 26/26 頁支持 Q2 營收 115.30 億元、營益 18.48 億元、營益率 16.03%、歸母淨利 12.79 億元、EPS 3.52 元，以及泰國／新廠擴產規劃，但沒有 2026Q4 具名日期。2026-08-10（星期一）二手報導仍寫泰國廠 Q4 增加每月 30 萬張；綜合判斷保留 event、dated，profitLink 維持 false。
- **3017 奇鋐**：官方 2026Q2 法說簡報 20/20 頁支持 Q2 營收 491.21 億元、營益率 27.44%、H1 EPS 44.54 元，但沒有 Q4 量產日期。2026-08-12（星期三）鉅亨報導引述公司稱 ASIC 水冷 Q4 大批量生產並顯著貢獻營收；綜合判斷保留 event／dated，profitLink **維持 false**，因報導沒有量、價、毛利率、營益率、EPS 或可重算獲利橋。

## 原件與覆蓋

6213 官方 PDF URL 已保存兩檔 web extraction，聯集實測 P0–P25、L0–L513 無缺行，SHA 列在 `research.json`；這是文字抽取覆蓋，不等於逐頁視覺檢查。PDF P10（印刷第11頁）是擴產規劃，P16（印刷第17頁）是 Q2 損益，P18（印刷第19頁）是營收與毛利率，P19（印刷第20頁）是產品組合與產品成長率，P20（印刷第21頁）是配息政策。`6213-official-fetch-blocked.txt` 只有本機 Cloudflare 阻擋訊息，未當作 PDF 或全文，原始 PDF SHA 保留 `null`。3017 官方 MOPS PDF 與全文文字均保存，逐頁讀取 20/20 頁。兩家公司 Q2 MOPS HTML、二手報導 HTML 與 SHA 均列於 `research.json`。

`official` 與 `combined` 分開記錄：官方簡報未提 Q4 不等於二手公司發言失效；二手資料保留原日期、原敘述與證據層級，不升格成官方原件。Q4 窗口只有月份／季度時不捏造日；H2、2027 與例行財報不充 Q4 催化。

## Claude G1–G5 回應

- **G1**：6213 `sources[].sha256` 已改為 `null`；阻擋頁雜湊移至 `coverage.notes_file_sha256`，web extraction 另有自己的 `fulltext_sha256`。
- **G2**：移除三個誤導性的 `fulltext`／重複阻擋檔，只保留 `6213-official-web-extraction.txt` 與明名的 `6213-official-fetch-blocked.txt`。
- **G3**：接入 root 保存的兩檔官方 web extraction，聯集實測 L0–L513 連續無缺行，coverage 明載 P0–P25／26頁；並明確標示這是文字抽取，不等於視覺檢查，不再把 CAPTCHA notes 當全文。
- **G4**：3017 外層 conclusion 已與 combined 欄位一致：`event=true / dated=true / profitLink=false`。
- **G5**：3017 的 profitLink 是原本就為 false，README 與 JSON 改寫為「維持 false」，並明列缺少量價到獲利橋；R90 flags 不變。
