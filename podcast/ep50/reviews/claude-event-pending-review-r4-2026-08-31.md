REVIEWER: Claude

# EP50 事件卡待驗收分類複審（R4）

範圍：只讀，未跑 `npm test`，未跑全庫測試，未改受審檔。Codex 已實跑 `weekly-taiwan-watch.test.mjs`（37/37 PASS）與 `check-card-qa.mjs ep50`（三個 scope 全 PASS），本輪不重跑，改為對 gate 邏輯與 production 資料逐項手算，驗它是否真有牙。

## 1. fail-closed 兩個方向

`semanticEditorial`（`weekly-taiwan-watch.mjs:722-732`）判斷式：`isPendingEvent = EVENT_REVIEW_PENDING_CUE.test(title+fact+headline+chapter+time_label)`，cue 含「待公布」等六詞。

- 手算 production `editorial.json` 四張卡：review-1（輝達）、review-2（PCE/GDP）、review-4-close（除息）標題與 fact 都沒有 cue 詞，`isPendingEvent=false`，程式要求 `section='review'`——三張卡現況都是 `review`，一致。
- review-3（Jackson Hole）：card-data 對應 `title="Jackson Hole 主席演說待公布"` 命中「待公布」，`isPendingEvent=true`，程式要求 `section='preview'`——現況正是 `preview`，一致。
- 反向兩個 throw 分支都有對應 test 覆蓋（`weekly-taiwan-watch.test.mjs:933-949`）：已發生事件偷放 `preview` 會擋（`section=preview 必須...待公布`），待公布事件偷放 `review` 也會擋（`必須 preview，不得混入消息之後`）。這條 gate 是同一段程式碼跑 fixture 和跑 production 資料，不是兩套邏輯，手算結果與 test 斷言方向一致，我判定**真的 fail closed**，不是巧合過關。

## 2. Jackson Hole 標示一致性

- 封面 `box_label`＝「三件回顧＋一件待驗」，`scope`＝「三件消息已發生，一件今晚待驗收」，`footer_right`＝「全球事件 × 3｜其中待驗收 × 1」——三處都明講「一件待驗」。
- 卡 04（review-3）`section=preview`、`box_label=待驗收`；`watch`／`details` 全部是條件句（「有沒有改」「有沒有跟著動，才會改變估值」「若仍把通膨放前面」），`fact` 只寫「年會已開始，真正影響利率定價的是主席 Warsh 的主題演說」，沒有一句寫成演說內容或市場已經反應的結果。
- 頁籤（render 實測，見下）＝「待驗收 1/1」，與封面「一件」對得上。
- 結論：Jackson Hole 在封面、頁籤、box_label、卡內文字四處口徑一致，沒有被寫成已發生結果。

## 3. 其他三頁「已發生」口徑

`renderEventCard` 的 `sectionCards`／`sectionTag` 是**依 section 分別編號**，不是全域頁碼。四張卡的 section 分佈＝review-1/review-2/review-4-close 三張 `review`＋review-3 一張 `preview`：
- review-1 → review 陣列 index0 → 標籤「已發生 1/3」
- review-2 → index1 → 「已發生 2/3」
- review-4-close → index2 → 「已發生 3/3」
- review-3 → preview 陣列僅自己 → 「待驗收 1/1」

與封面「三件消息已發生」逐字對得上（3 張 review = 3 件已發生），不是我用記憶推的，是照 `weekly-taiwan-watch-render.mjs:196-205` 的 `sectionCards.findIndex` 邏輯手算出來，且圖檔（見下）視覺上也確實印著這四個標籤。

## 4. 實圖檢查

看了 contact sheet（5 張縮圖）、封面 PNG（01）、卡 04（Jackson Hole preview）PNG。

- 無跑版、無裁字：封面標題兩行完整顯示，無截斷符號；卡 04 標題單行完整、`time_label`（台灣時間 22:00｜Warsh 主題演說）與日期同列不重疊；detail 三列（驗收條件／目前判斷／下一個檢查點）framing 一致、無文字溢出框線。
- 深底卡（05，除息收尾）依規則恰好一張且在最後一張，contact sheet 上形成「淺淺淺淺→深」的收尾節奏，滑動邏輯清楚：先三張已發生（含一張待驗收插在中間）再收在深底除息卡。
- 小觀察（不構成 blocker）：卡 04 檔名／role 是 `review-3`，但 `section` 已改成 `preview`——role 字串沿用舊命名，純命名殘留，不影響任何 gate 或視覺輸出（gate 只認 `section`／`box_label`，不驗 role 字串是否語意對齊）。

## 5. 是否關閉 claude-cross.md 的 blocker #11

`claude-cross.md` 兩人最小阻擋集合第 11 項：「`大小事後來呢` 卡 04 Jackson Hole 是未發生事件卻放在回顧組（雙方一致）」。

現況：Jackson Hole 卡的 `section=preview`、`box_label=待驗收`，不在回顧組（`review`），封面／頁籤／內文三處同步標示「待驗收」。本輪第 1-4 項手算與看圖都確認這個分組是真實、fail-closed、視覺一致的，不是文件宣稱蓋掉程式行為。**判定：blocker #11 可關閉。**

`claude-cross.md` 列的其餘阻擋項（`VOICE-04`／`VOICE-02`／`AUD-01`／`CHAN-01`／`VAL-01`／`VAL-02`／`PERF-02`／`CARD-AUD-01`／`AUD-04`／`AUD-03`／`下週族群風向` footer）都不在本次審查範圍（本次只讀 `上週大小事開獎` 這組檔案），不隨本輪關閉，仍待各自負責的修法收斂。

## 殘餘風險

- 卡 04 的 role 字串 `review-3` 與 `section=preview` 不對齊，純命名債，建議下次改編輯稿時一併正名（不擋本次 release）。
- 本輪未重跑 `weekly-taiwan-watch.test.mjs` 與 `check-card-qa.mjs`，是對 Codex 已跑結果的邏輯複算，不是獨立執行證據；若之後又改了 editorial.json，需要重新對這份手算表。

DECISION: PASS
