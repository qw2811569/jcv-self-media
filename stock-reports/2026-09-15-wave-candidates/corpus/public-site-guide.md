# 公開看盤網站實測教學路徑

驗證時間：2026-09-15（星期二）台北凌晨。瀏覽器：Playwright Chromium、1440×1100、未登入帳號。唯讀操作，沒有解驗證碼或繞過登入。

## 可直接採用的入口

**Yahoo股市已實際顯示EPS、每股淨值、營收與已發行股數；EPS與營收期別按鈕已真的點過。歷史PE/PB河流圖本輪沒有通過未登入驗證，不能說整套估值資料都能免登入取得。**

| 要查什麼 | 網址與畫面操作 | 本輪讀值（示範原值，不是財測） | 證據 |
|---|---|---|---|
| 單季EPS | [台燿EPS](https://tw.stock.yahoo.com/quote/6274.TWO/eps) →「單季」 | 2026Q2：8.02元 | `ui-eps-quarter.png/.txt` |
| 過去一年EPS | 同頁→「近四季」 | 截至2026Q2：19.81元 | `ui-eps-ttm.png/.txt` |
| 完整年度EPS | 同頁→「年度」 | 2025：12.13元；2024：9.56元 | `ui-eps-annual.png/.txt` |
| 每股淨值 | [基本資料](https://tw.stock.yahoo.com/quote/6274.TWO/profile) →往下「財務資訊」 | 2026Q2：80.69元 | `ui-profile-bvps.png/.txt` |
| 普通股股數 | 同基本資料頁→「已發行普通股數」 | 頁面資料日期2026-09-14（星期一）：299,460,093股 | `ui-profile-shares.png/.txt` |
| 月營收 | [營收表](https://tw.stock.yahoo.com/quote/6274.TWO/revenue) →「月營收」 | 2026/08：5,914,540仟元；2026年前八月累計36,178,244仟元 | `ui-revenue-month.png/.txt` |
| 年營收 | 同營收表→「年營收」 | 2025：30,340,235仟元 | `ui-revenue-annual.png/.txt` |

讀值只證明網站畫面呈現這些數字。價格基準仍用研究主檔的2026-09-14（星期一）官方收盤，不從畫面混抓不同更新時間的市值或本益比。

### 可以照著說的操作順序

1. 直接打開EPS連結，先看「單季」：這是三個月已經賺到的錢，不是未來一年。
2. 點「近四季」，看最近四季合計；再點「年度」，看完整曆年。年度與TTM期間不同，不能互換。
3. 打開基本資料，找到「每股淨值」與「已發行普通股數」，分别記下季別和資料日期。
4. 打開營收表，選「年營收」。先看表頭的「仟元」；原值需乘1,000才變成元。
5. 查完歷史資料，**另外拿出有日期、預估年度、原始來源的預測資料與倍數依據**，才開始估未來合理價格。

EPS入口可從頁面上方「財務」選單找到；本輪有一次成功展開並點入，但重跑時固定頁首遮住下拉選單造成timeout，因此正式教學宜直接使用上列連結，進頁後的「單季／近四季／年度」切換才是已穩定驗證的路徑。營收頁按鈕叫「年營收」，不是「年度」。

## 三把尺如何接成價格

- PE：**有依據的預估EPS × 有依據的PE範圍 = 股價區間**。Yahoo此次驗證頁提供的是歷史EPS，不會自動產生可信forward EPS。拿8.02×4只能叫單季年化假設，不能標券商預估或公司財測。
- PB：**選定季別或預估期的每股淨值 × 有依據的PB範圍 = 股價區間**。80.69是歷史帳面值，並非資產變現價或保證底價；股數/增資變化可能改變未來淨值。
- PS：**選定年度營收 ÷ 同一估值情境的股數 × 有依據的PS範圍 = 股價區間**。網站「仟元」要先轉「元」，不能拿股本金額當股數。歷史年度營收除目前股數只是按目前股數換算的歷史每股營收；若估未來價，需用未來營收與含稀釋假設的股數。PS不含成本與獲利能力，不能看到營收成長就指定高倍數。

這份實測不提供PE/PB/PS「合理倍數」。倍數要從可查原始研究、可比公司的成長/風險與歷史區間判斷，不能把網站河流圖最高線當合理價，也不能為湊40–50%拉高倍數。

## 歷史倍數的實測邊界

| 網站／URL | 實際瀏覽結果 | 可用範圍 |
|---|---|---|
| [Yahoo PE河流圖](https://tw.stock.yahoo.com/quote/6274.TWO/streamgraph) | 顯示「尚未登入Yahoo帳號」 | 入口存在；未驗證登入後數據、年份切換與免費權限 |
| [Yahoo PB河流圖](https://tw.stock.yahoo.com/quote/6274.TWO/pbr-streamgraph) | 同樣要求登入 | 同上 |
| [玩股PE](https://www.wantgoo.com/stock/6274/enterprise-value/price-to-earning-ratio) | 頁面開啟，但歷史表只有表頭、沒有数值行 | 本輪不作現場教學備援 |
| [玩股PB](https://www.wantgoo.com/stock/6274/enterprise-value/price-book-ratio) | 同樣未呈現歷史數值行 | 搜尋引擎摘錄雖有數值，不算UI驗證成功 |
| [財報狗EPS](https://statementdog.com/analysis/6274/eps) | 403 Forbidden | 本輪未通過 |
| Goodinfo | 主責先前遇Cloudflare；本研究未繞過 | 不宣稱已可現場操作 |

未登入河流圖證據：[finish-yahoo-pe.png](pipeline/ui-evidence/finish-yahoo-pe.png)、[finish-yahoo-pb.png](pipeline/ui-evidence/finish-yahoo-pb.png)；玩股：`alt-wantgoo-pe.png/.txt`、`finish-wantgoo-pb.png/.txt`；財報狗：`alt-statementdog.png/.txt`。

## 數據差異提醒（給備課整合者，不宜整段塞進口播）

- Yahoo台燿TTM頁為19.81；歷史公司公告曾為19.72。本輪未確認重編/股數调整的原因，禁止自行補原因。
- Yahoo首頁報價1,410與顯示PE69.32，與1,410÷19.81不完全一致。**不要用頁首PE當作本輪已驗TTM的精確相除結果。**
- Yahoo2025年營收頁30,340,235仟元；月營收2025/12累計30,344,327仟元不同。歷史月自結與年度財報可能有調整，但本輪未完成根因驗證；用年度資料時直接取年營收頁，不把月累計當完全相同。
- 網站EPS說明文字寫「稅後淨利／加權平均股本」，教學應使用「歸屬普通股股東的盈餘／加權平均流通在外普通股股數」的正確量綱，不照抄股本金額寫法。

## 可重現驗證檔

- `verify-public-sites-alt.mjs` → [public-site-alt-verification.json](pipeline/ui-evidence/public-site-alt-verification.json)：初次四站結果。
- `verify-public-sites-finish.mjs` → [public-site-finish-verification.json](pipeline/ui-evidence/public-site-finish-verification.json)：Yahoo營收/河流圖、玩股PB。
- **`verify-yahoo-public-tabs.mjs` → [yahoo-public-tabs-verification.json](pipeline/ui-evidence/yahoo-public-tabs-verification.json)：最終成功流程，5項期別切換與表格截圖。**
- `verify-yahoo-journey.mjs` 是失敗診斷紀錄，選單受固定頁首遮擋，不能作最終通過腳本。
- 最終截圖與原始讀值已複製至[UI證據目錄](pipeline/ui-evidence/)。重跑腳本保留在工作區`.tmp/course-wave-threshold-20260915/`，不依賴登入。
