# TrendForce NOR 原文分歧裁決

核查日：2026-09-15（Tue）。原文發布：2026-09-14（Mon）。

## 結果

**英文原文實際瀏覽成功，HTTP 200；GigaDevice與MXIC兩段沒有歧義。Claude摘要如將GigaDevice譯成旺宏、把MXIC譯成兆易創新，即為名稱對調，應修正。**

[原文](https://www.trendforce.com/presscenter/news/20260914-13235.html)使用Playwright Chromium開啟，讀取可見DOM全文，不經LLM摘要；實際標題為「NOR Flash Price Trends Diverge in 2H26, with High-Capacity Products Poised for 90–110% Increases, Says TrendForce」。同路徑`.com.tw`回HTTP404，這不能推翻成功讀取的英文原文。

## 名稱與產能配置

| 原文公司 | 正確中文對應 | 原文結論（白話轉述） |
|---|---|---|
| Winbond | 華邦電 | 稱市場領先者；45nm放量與25/20nm製程轉進提高每片晶圓NOR位元產出，2026位元增幅預期最強。晶圓投入僅溫和增加，不能等同沒有供給成長。 |
| GigaDevice | 兆易創新 | 原文明寫 **“Second-ranked GigaDevice”**；產品512Kb到2Gb，2026升級32Mb以上製程；部分NOR代工轉往海外晶圓廠的過渡使H1有效產出受限，H2逐步恢復。 |
| MXIC（Macronix） | 旺宏 | 新增12吋產能優先給更缺的NAND及eMMC，因此NOR晶圓投入受限，NOR位元增幅低於公司總產能增幅。**不是旺宏整體不擴產，也不是兆易創新把新增12吋產能給NAND。** |

MXIC原句短摘錄：**“MXIC, meanwhile, is prioritizing its additional 12-inch capacity in 2026 for NAND and eMMC”**。

公司名稱映射另可由[旺宏官方商標說明](https://www.macronix.com/zh-tw/Others/Pages/term-of-use.aspx)確認Macronix/MXIC均屬旺宏；[兆易創新公司頁](https://www.gigadevice.com.cn/about/company-profile)核對GigaDevice。排名應限定為「TrendForce此篇NOR報告的描述」，勿推廣為所有記憶體市場排名。

## 價格數字與時間窗

| 分類 | 原文容量口徑 | 預測幅度 | **原文時間窗** |
|---|---|---:|---|
| 高容量NOR | **256Mb及以上** | 平均價格再漲90–110% | **2026年下半年（2H26）** |
| 中低容量NOR | **128Mb及以下** | 漲10–20% | **2026年第4季（4Q26）** |

**兩個百分比的時間窗不同，不能併寫「下半年高容量90–110%、低容量10–20%」而不說明後者是Q4。** 原文也未在此兩段完整交代環比基期，不擅自補成QoQ或YoY。它們是TrendForce價格預測，並非公司EPS增幅、已實現漲價或股票上漲空間。

高容量理由是AI伺服器/車用需求與有限新增位元供給；中低容量因中國供應商新增產能逐漸開出，預估漲勢放慢。

## 實際證據

全部位於`.tmp/course-wave-threshold-20260915/`：

- `trendforce-en.txt`：英文頁可見DOM全文，5,690字元。
- `trendforce-en.png`：Winbond、GigaDevice與MXIC三段同屏，已人工看圖核對。
- `trendforce-price-forecast.png`：價格預測兩段可見截圖。
- `trendforce-tw.txt/.png`：中文同路徑404證據。
- `trendforce-resolution-browser.json`：HTTP狀態、標題、最終URL與關鍵段落。
- `verify-trendforce-resolution.mjs`：可重現唯讀瀏覽程式。

原文已足以裁決本次名稱/數值/時段分歧，無須再等其他AI摘要。未更改教材，交由主責統一修正文案。
