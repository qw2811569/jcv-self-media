# 3491 昇達科產能投影片獨立稽核

查核日：2026-09-20(Sun)。本稽核只補原件判讀，不修改地圖、評分、observer input 或既有 r90／r91 原始檔。

## 原件與目視結果

- 原件：昇達科官方 2026-08-28(Fri) 富邦企業日簡報，PDF page 13，URL：<https://www.umt-tw.com/upload/Investors/%283491%29_2026_0828.pdf>。
- 原件 SHA-256：`d6ad5e322bebc13e10d08e65df084367eb535792f912d3ff6a6ce16faaedd11f`；與 `r90-q4-audit/group-b/raw/3491-umt-20260828.pdf` 相同。R95 目視頁面另見 `3491-primary-receipt.json`。
- PDF page 13 標題為「產能說明」，圖示「台灣＋越南雙基地擴產布局」。越南基地區塊逐字可見：一廠 `2024.12`、二廠 `2026.04`、三廠 `2026.11`；越南新廠（興建中）標示 `2027 Q3`。

## 能證明與不能證明的範圍

`三廠 2026.11` 是公司自己在容量布局投影片列出的月份級、具名廠別里程碑。它足以推翻「官方原件完全沒有 2026Q4 日期」這個過度寬的說法；依既有月份級規則，可作為 2026 年 11 月的 Q4 時間窗口，不能補出日與星期。

投影片沒有寫三廠在 2026-11 的具體動作是完工、開工、量產、認證或出貨，也沒有產能數量、稼動率、客戶、單價、營收認列月份、毛利率或 EPS。因此它不能單獨證明 Q4 已發生收入，也不能建立 `profitLink`。不能把「產能布局」改寫成「Q4 出貨」或「Q4 獲利」。

`越南新廠 2027 Q3` 是 2027 年第三季的長期產能時程，不是 2026Q4 事件；可保留為後續容量背景，不得挪入 2026-10 至 12 的事件日期或獲利橋。它也不能與越南基地三廠 `2026.11` 合併成同一座廠。

## 既有判斷受影響處

`r90-q4-audit/group-b/research.json` 的 3491 列目前把 PDF page 13 寫成「產能可維持至 2028」，並在以下欄位寫成沒有 Q4 日期：

- `operational_background`：漏列越南基地三廠 `2026.11` 與越南新廠 `2027 Q3`。
- `conclusion` 的 `event`、`dated`：把「未明載 2026Q4 新事件／未見 10–12 月日期」寫得過於絕對。正確界線應是：有 2026.11 廠別月份里程碑，但動作性質及獲利傳導未明。
- `q4_event_search.result`、`catalyst_reasons.event`、`catalyst_reasons.dated` 及 `previous_conclusion`：同樣沿用「沒有 Q4 日期」的總結。
- `profitLink` 相關欄位目前仍可維持 false；原件沒有足以連到收入、毛利或 EPS 的數字。

`r90-observer/observer-score-inputs.json` 與 `r89-observer/observer-score-inputs.json` 的 3491 `catalyst.event=false`、`dated=false` 理由只寫「未形成具名 Q4 發動事件／只有追蹤項」，也沒有納入這個官方月份級里程碑。`r91-q4-audit/observer-score-inputs.json` 已有 `event=true`、`dated=true`，但理由採用 2026-08-06(Thu) 二手報導的「第四季為年內高峰」，不是本頁官方產能證據；其 `profitLink=false` 與本頁判讀一致。

因此，受影響的語義欄位是 **event、dated 及其 reason/evidence**；在不改檔的本次稽核中，建議下一輪按一致規則重判為：`event=true`（公司列出的三廠月份級里程碑）、`dated=true`（2026.11，只有月份）、`profitLink=false`。正式 score、排名與估值不因這頁單獨改動。

## 結論

這張官方投影片確實提供一個先前漏讀的 2026 年 11 月公司產能里程碑；「沒有 Q4 日期」應撤回並改成「有月份級產能時程，但未說明事件動作與獲利認列」。2027 Q3 新廠則留在長期背景。除 event／dated 的證據狀態與理由外，不能由本頁推升 Q4 獲利、Q4 EPS、score 或排序。
