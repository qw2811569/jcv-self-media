# EP60 每週台股大小事 · 來源與算式

窗口 2026-10-05(Mon) 至 2026-10-08(Thu)。內容照 EP60 已錄第一段「下週要盯什麼」與第二段台星科判讀；卡面去掉第一人稱。產線：`build-inputs.mjs` → `tools/build-weekly-taiwan-watch.mjs --stage review` → `tools/render-weekly-taiwan-watch.mjs`。

## 卡②　載板九月營收檢查線

| 公司 | 2026-07／08 營收（億元） | 平均（億元） | 卡面 |
|---|---:|---:|---:|
| 欣興 3037 | 162.54／177.46 | 170.00 | 170 億 |
| 南電 8046 | 54.40／53.53 | 53.96 | 54 億 |
| 景碩 3189 | 45.49／48.10 | 46.79 | 47 億 |

- 營收：`raw/twse-t187ap05-L.json`（證交所 OpenData t187ap05_L，資料年月 11508），FinMind `raw/finmind-monthrevenue-abf-2026.json` 交叉核對。
- 9/24→10/2 收盤：南電 1240→1460（+17.7%）、欣興 1185→1305（+10.1%）、景碩 962→1050（+9.1%）。上市收盤 `data/raw/e8dafc437317a5a456c7ddf9e19dd63f3075f00d0dd17db5536e041784d4ff30.json`（9/24）、`data/raw/c31b468c3d4a8ef404ba8332d5c3a9bf649ae5278269a2db9f1331fd8c8d73f2.json`（10/2）。
- 卡面判讀：錄音說「站上檢查線又往上跳一階，代表漲價還在加速」。總營收高也可能來自量、產品組合或匯率，原件不足以判定漲價，卡面改寫成「營收才接得上這段漲幅」（Codex R6 REVISE）。
- 申報期限：《上市公司資訊申報作業辦法》第 3 條第 5 款「每月十日前申報上月份營業額資料」（`raw/twse-reg-FL007250-art3.html`，修正日期 115-01-15）；投保中心文章交叉（`raw/sfipc-monthly-revenue.html`）。條文沒有遇假日順延的寫法，所以卡面**不寫**「最晚 10/12 出齊」，只寫可驗證的休市事實。
- 休市：`raw/twse-holiday-schedule-2026.json`：10/9「國慶日為10月10日適逢星期六，於10月9日（星期五）補假」、10/10 國慶日。

## 卡③　三場法說

- 公開資訊觀測站法說會一覽（2026-10-01 18:32 擷取）：`raw/mops-conferences-sii-202610.html`（矽格 6257 10/06 14:30 凱基證券聯合法說；大立光 3008 10/08 14:30 線上，115年第三季營運報告及第四季展望）、`raw/mops-conferences-otc-202610.html`（台星科 3265 10/06 14:30 凱基證券法說）。
- 矽格：9/24 243 → 10/2 257.5（+6.0%）；8 月營收年增 28.58%（t187ap05_L）。
- 台星科：FinMind `raw/finmind-monthrevenue-3265-6257-3008.json`。2026 年 4–8 月 490、484、434、421、402 百萬元（連四個月下滑）；8 月 401.9 vs 去年 388.8 百萬元，年增 3.36%，卡面 3.4%；第二季 1,407.6 vs 1,170.6 百萬元，年增 20.25%，卡面「約兩成」。（錄音口播「8 月只比去年多 3%」為取整，卡面用 3.4%。）
- 大立光：8 月營收 50.12 億，去年同月 59.83 億，年減 16.23%（t187ap05_L）。
- 時間差：台股 13:30 收盤；10/8 法說後 10/9、10/10 休市、10/11 週日，最早 10/12 反應。

## 卡④　聯準會九月會議紀錄

- 9/16 決議：`raw/fed-fomc-statement-20260916.html`「raise the target range … by 1/4 percentage point to 3-3/4 to 4 percent」，12–0；CNBC 交叉 `raw/cnbc-fed-decision-20260916.html`。
- 公布時刻：`raw/fed-fomc-calendar-2026.html`「minutes … are released three weeks after the date of the policy decision」→ 9/16 + 21 天 = 美東 10/7；`raw/fed-minutes-release-20260819.html` 前一次紀錄「For release at 2:00 p.m. EDT」→ 台北 10/8 02:00。這是依官方規則與前例推算，聯準會行事曆尚未列出本次紀錄的發布日。卡面因此用 `time_precision: unannounced` 並寫「預計」，不印確定時刻（Codex R6 REVISE）。
- 十年期：`raw/treasury-par-yield-2026.csv` 欄 `10 Yr`：9/29 5.26、9/30 5.29、10/1 5.24；9/16 起最高為 9/30 的 5.29。
- 就業：`raw/bls-api-ces-lns-2026.json`（CES0000000001、LNS14000000）9 月非農 +2.9 萬、失業率 4.2%；CNBC `raw/cnbc-jobs-sep-2026.html`。

## 原件雜湊

| 檔案 | bytes | SHA-256 |
|---|---:|---|
| `raw/bls-api-ces-lns-2026.json` | 1,954 | `7204495885d4ba9b233397d48ae8d49af161ab8498266fd5e3672ce237e24740` |
| `raw/cnbc-fed-decision-20260916.html` | 806,427 | `2908b63b1502e8e7ecb5e84d923c679cf7ba1adf8b4cd7728d1cdfa48c8caa3a` |
| `raw/cnbc-jobs-sep-2026.html` | 776,454 | `50b3e9fefe3d79b8935b7a4eee6e710040552ff489b234c1f31792f904288140` |
| `raw/fed-fomc-calendar-2026.html` | 165,460 | `069a931c10c165d97ab3070471fc282d403a1fcd5d5934c177e823db8c17fa65` |
| `raw/fed-fomc-statement-20260916.html` | 82,636 | `b1f34b9224297b003ab79d8eda6b5cd3452306f595ca34383f887020baa62bcd` |
| `raw/fed-minutes-release-20260819.html` | 82,387 | `ee4d954625d329d38e2d2021d8760015ff3dec9b9c5df25258022c82773f05f6` |
| `raw/finmind-monthrevenue-3265-6257-3008.json` | 13,453 | `6abb9b4a4d1ca9e52ae521e7fb09fb8a203e41eba7b71bc7ce11b8ab5bd7572a` |
| `raw/finmind-monthrevenue-abf-2026.json` | 1,450 | `f56157a92c125be207c3dbd356a9f3be2adf83a133ed25b536257121de4d6bbb` |
| `raw/mops-conferences-otc-202610.html` | 14,563 | `0589fe7a01841be708d3361e27f544882251d073973a223b75332d9fac1aebb3` |
| `raw/mops-conferences-sii-202610.html` | 29,335 | `4ce41554d90ea447c73371741843b0ff6eaa07f5d7da8af81ef207ba8adb0227` |
| `raw/sfipc-monthly-revenue.html` | 102,063 | `a2652b3fda025ff6f23b54d6af88065cfa70fb4c4713fef7095f218f5577e51b` |
| `raw/treasury-par-yield-2026.csv` | 15,419 | `468310f51dd15d0be0acdebf0137e6a6e9a32e008ca804e62f7d1b950042530a` |
| `raw/twse-holiday-schedule-2026.json` | 2,783 | `7fefe785ea7155a5004a2eb74486ad865ea5c4b5f02ee0cffbbdacb1ca2ea390` |
| `raw/twse-reg-FL007250-art3.html` | 56,533 | `db3b27f70b63b6ec782b24b2fb8526b125074321ccff226b1cccf1d76eea6a31` |
| `raw/twse-t187ap05-L.json` | 606,355 | `83480ff80b337e936821b45e2cef1c2a48ba92f112fb3e31027501810e8bccf5` |
