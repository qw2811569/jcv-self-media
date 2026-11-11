# R91 Q4 primary audit：Group B

資訊截點：**2026-09-18(Fri)**；本輪實際抓取與整理：**2026-09-20(Sun)**。本包只研究 2345 智邦、6442 光聖、3231 緯創在 **2026-10-01(Thu) 至 2026-12-31(Thu)** 的具名事件、Q4 時間窗口與獲利傳導。

| 代號 | 官方判斷 | 綜合判斷 | 需要修正的舊說法 |
|---|---|---|---|
| 2345 | event/dated/profitLink 全 false | 全 false | CNA與自由財經只到 Q3；不能把龜山 Q3 放量延成 Q4 |
| 6442 | 全 false | event/dated true、profitLink **PENDING** | 保留 2026-09-12(Sat) 公司受訪的「年底訂單大致在手」及 2026-09-14(Mon) 毛利率說法；正式評分尚待與既有模型、1560 同口徑交叉審查 |
| 3231 | 全 false | event/dated true、profitLink false | 2026-09-09(Wed) MoneyDJ 可讀全文明載 Q4 優於 Q3、基板與系統出貨向上；正文支持 Q4 營運窗口，但沒有量價獲利橋 |

2345 的官方 2026-05-28(Thu) 簡報 13/13 頁及 Q2 合併財報 60/60 頁已保存並逐頁閱讀。6442 的最新官方 2026-09-10(Thu) 法說簡報 21/21 頁及較早的 2026-03-13(Fri) 背景簡報均已保存並逐頁閱讀；最新簡報沒有 Q4 數量或日期。3231 的官方 Q2 財報 PDF 下載於本輪回傳 403，沒有冒充完成 PDF 閱讀；MOPS 官方 HTML 不是空殼，而是以 Big5/CP950 相容內容保存的 inline XBRL，已正確編碼讀取。MoneyDJ 直接抓到的 UTF8 HTML 是 shell，排除不用；Root 保存的 web extraction 全文 L21–L22 明載 Q4 優於 Q3、基板與系統出貨向上，已納入證據。所有 PDF、文字副本、URL 與 SHA-256 都在 `raw/` 及 `research.json`。

判斷把官方原件與舊二手公司引述分開。H2、全年、2027、Q3、例行財報、月營收、股利不挪進 Q4；查不到只表示本輪沒有取得證據，不宣稱事件不存在。6442 的 `profitLink` 目前是 **PENDING**，尚未作正式降級裁決。3231 則保留可讀二手全文的 event/dated，因原文確實明載 Q4 出貨展望；只有 HTML shell 才排除。既有 corpus 複製檔均在 `research.json` 以 `original_provenance` 標明，不把 2026-09-20(Sun) 複製日杜撰成原始查核日。

本包只供研究稽核；未修改現行 score、adoption、地圖、課程、VM 或部署，未 commit/push。
