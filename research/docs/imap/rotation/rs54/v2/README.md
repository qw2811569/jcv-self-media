# RS-54 第二版代表公司輪替補件

累計補了 16 個非金融研究明細，原有 535 個明細缺件剩 519 個。P4 用 JC-98 讀回兩個催化組，160 組缺證剩 158 組。40 股都還缺完整研究、獨立覆核或本人採用。

| 對帳項目 | RS-53 | RS-54 中途版 | RS-54 第二版 |
| --- | ---: | ---: | ---: |
| 研究明細證據 | 427 | 436 | 443 |
| 研究明細缺件 | 535 | 526 | 519 |
| JC-98 證據組已取證 | 0 | 1 | 2 |
| JC-98 缺證 | 160 | 159 | 158 |
| 可輪替 | 0／40 | 0／40 | 0／40 |

JC-98 一股四組。四因子組要轉、缺、漲、財及各自證據和效期，估值組要同窗分母、可比倍數與期限，催化組要核實事件、日期粒度及獲利連結，標題組等完整研究結論。158 組含 8 組金融、112 組非金融因子／估值／催化及 38 組待研究結論的非金融標題。家數與個別缺口見 [38 股對帳](coverage.md)。

## 這一版多補了什麼

| 公司 | 新證據與限制 |
| --- | --- |
| 緯創 | 法說列 AI 伺服器與運算設備為成長事業，前三季 AI 營收貢獻約八成。AI 類別大於伺服器，轉提 0.5，個別產品的營益待確認。 [MOPS 簡報 p.4–6](https://mopsov.twse.com.tw/nas/STR/323120261111M003.pdf) |
| 旺宏 | 公司說資料中心高容量 NOR 的需求影響供應其他用途。缺提 0.5，待查同規格實際未交量或交期。 [MOPS 簡報 p.14–15](https://mopsov.twse.com.tw/nas/STR/233720261027M001.pdf) |
| 中砂 | 2 奈米用鑽石碟和先進封裝的營收增加，轉提 0.5。晶圓事業部稱 Q3 部分產品平均售價調漲約一成，Q4 展望也提部分產品調價。兩段的同規格品項與生效期未定，漲欄留缺，11 月 25 日 15:15 公司法說後重查。轉欄提案有效到法說前一日。再生晶圓滿載仍需補實際未交量。 [中砂法說索引](https://www.kinik.com.tw/zh-tw/Investor/Conference.html) |
| 世芯-KY | 公司把第三季營收增加主因歸於 N3 加速器量產。量產業務占比提高也壓低整體毛利率，未拆 N3 營益，轉提 0.5。 [MOPS 簡報 p.8–9](https://mopsov.twse.com.tw/nas/STR/366120261106M001.pdf) |
| 創意 | 2 奈米 HBM4E 介面及控制器 IP 已完成設計並由客戶 AI ASIC 採用。未給出貨、收入認列或獲利，轉提 0.5。 [創意公告](https://www.guc-asic.com/tw/news/all/PR_20260922) |
| 昇陽半導體 | 公司已啟動 37.5 μm 晶圓薄化研發，預計 2027 年完成，轉提 0.5。薄化是公司個別業務，與方向內共同的再生晶圓業務分開。財因子仍等合併範圍與兩期口徑覆核。 [MOPS 簡報 p.22](https://mopsov.twse.com.tw/nas/STR/802820261118M001.pdf) |
| 日月光投控 | 五月英文稿寫同一條 310 mm 自動化面板級封裝線預計 2027 上半年投入生產，八月技術文的目標用語是「by the first quarter of 2027」。本版取兩項規劃的交集為第一季，獨立覆核須核兩份文件是否同一生產階段並查有無新公告。確切日、商業交付和獲利皆待核，日期與獲利旗標不加分。年底前重查。 [五月公告](https://www.aseglobal.com/press-room/310x310/)、[八月技術文](https://ase.aseglobal.com/blog/technology/panel-level-packaging-and-the-next-phase-of-scaling/) |

兩個催化組都只交公司投產計畫，效期到 2026-12-31（星期四）。到期需再取證，Q1 規則生效後才能用經重新確認的版本。16 欄中，13 欄尚無可確定效期，留 `null`。已有截止的 3 欄為兩個催化及中砂的轉因子。

## 逐股卡點與交接

- [兩張明細表](field-evidence.json) 與 [逐欄缺件](missing-evidence.json) 可用方向、代碼及欄位鍵互查。兩表互斥，合計仍是 962 欄。[逐股讀回及下一次擷取點](coverage.md) 列非金融的逐股卡點，並以 [Moli 收據](collection.json) 固定來源及觀測時間。 152 筆 MOPS 月查詢及 34 筆簡報取件都有 `captureRef` 可重開，重複內容共用原檔。其他抓取紀錄可作找件線索。
- [估值輸入](valuation-context.json) 提供 38 股同一期實際報表 EPS 和兩個市場的同日觀測倍數。上詮市場本益比欄為 `N/A`。38 個估值組仍待選定同窗基準、重建 EPS 並核可比性，發行者數字和市場本益比不自動填成新模型。
- [官方揭露的欄位上限](disclosure-limits.md) 列已讀文件的產品成交價、供需、可比定價與獲利認列粒度，以及影響股數和證據組。網站轉址與尚未公告的公司日程仍在各股缺件。
- [待獨立覆核清單](independent-review.json) 列 16 欄及原件 URL、SHA、定位和時間。覆核者須依 RS-40 自行回發行者原件。南亞／日月光特別核投產階段、期限粒度及效期。差異審查與 P4 收件只核這一版如何固定、傳遞和讀取。
- [中途版](../README.md) 和 [原收據](../receipts/p4-v1.json) 仍可重開。RS-53 的 R1 名單、政策與初始代表沿用。2882、2883 的 Q3 八個明細待 11 月 30 日後查原件。
- 第二版初次固定包另存於 `intake/`，讀回兩次均為 exit 1、`RETURN`、158 組缺證、265 項待補、漏列 0。審查修訂退回中砂漲因子，未完成的四因子組仍是缺件。定稿以 `intake-final/` 固定修訂後的研究數據。 [第二版初次原收據](../receipts/p4-v2.json)、[讀回紀錄](../receipts/p4-v2-readback.json)
- 定稿由 P4 用同版 JC-98 程式讀兩次，原收據逐位元組相同，並與本機讀回相符。兩次皆 exit 1、`RETURN`，單一原因是 158 組缺證，265 欄列待補、漏列 0。 [定稿原收據](../receipts/p4-final.json)、[定稿讀回紀錄](../receipts/p4-final-readback.json)
- 揭露上限已交 P4。新口徑待 JC-100 本人簽核後研究端再補。RS-33 可沿用本版已封存的原件和兩張逐欄表。

驗證由 repo 根目錄執行。

```sh
python3 -B research/docs/imap/rotation/rs54/v2/build.py
python3 -B research/docs/imap/rotation/rs54/v2/valuation_context.py
python3 -B research/docs/imap/rotation/rs54/v2/build.py --intake <研究提交>
python3 -B research/improvement/portable/frames.py --summary check --input research/docs/imap/rotation/rs54/v2/frame-batch.json
npm run verify:research
```
