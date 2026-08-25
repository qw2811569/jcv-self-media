# EP48「大小事後來呢」個股封面 R7 hostile review（Claude）

current SHA-256（實測，均與 brief 宣告吻合）：

- HTML：`7d18afbfe191d17826d5e921fb4cdbe772276866b5e288d4b122a8f824bba2b0`
- cover PNG：`53b40b25597b8f7dfa8a5a48dcdc272dc1a974f451ca0f2698455804b86d0ef6`
- inner PNG 02/03/04/05：`f0415b84…`／`bac327c9…`／`3573e760…`／`f26aa03b…` 全部與 brief 宣告一致，byte-identical。
- `.tmp/ep48-event-cover-r7/cover-240.png`：`26f00161bf408f1426d6486738e768ec1819c09eeca1c96a8de04c0d80ab6b14`（brief 未附此欄宣告值，本檔補記供下輪核對）。

**VERDICT: PASS**（可以進 release build，但不等於已發布——`editorial.json` 目前 `review.status: pending`，`node tools/build-weekly-taiwan-watch.mjs --stage release` 我實測仍會 fail closed：`editorial review.status 必須 approved 才能 release`，這是正確行為，不是 bug）。

---

## 額外驗證：production 產物是否真的出自 current pipeline（非手改）

跑 `node tools/build-weekly-taiwan-watch.mjs --episode ep48 --stage review --series-dir "ep48/上週大小事開獎" --out .tmp/ep48-event-cover-r7/card-data.verify.json`，重新從 `editorial.json`／`calendar.json`／`calendar-feed.json` 重建，輸出與 production `card-data.json` **byte-identical**（`diff` 零差異）。已刪除該暫存驗證檔，未動任何正式檔。這代表卡上的數字不是誰手改進去的，是照 pipeline 產的。

---

## 逐題

### 1. 大標「奇鋐除息日上漲，一週卻跌 10.79%」四項是否同時達成

- **點名台股個股**：達成。標題直寫「奇鋐」，非族群或系列名充當大標（符合 `card-format-system.md` §4.2「封面主標每期必須換成一個已驗證的具體衝突，禁止拿系列名或「事件回顧」充當大標」）。
- **對散戶有直接利害**：達成。10.79% 週跌幅是具體、可驗證的價格衝擊，非抽象口號。
- **保留真反差**：達成。「上漲」對「卻跌」是同一檔股票兩個時間窗的真實對照，不是誇飾。
- **沒有暗示除息／結算造成跌勢**：達成，且是本題最容易出錯的地方，我specifically查了三層：
  - 大標本身只是並列「除息日漲」與「一週跌」，語法上沒有因果連接詞（沒有「因為」「導致」）。
  - 副文明寫「除息日還原後 +2.66%」——這個數字本身就是用來**反證**除息造成下跌的敘事（除息當天是漲的，不是跌的）。
  - 內頁 review-1 卡（`02-review-1.png`）「目前判斷」欄逐字：「除息不是主因，後續賣壓才值得注意。」——editorial 明文把因果切開，不是留給讀者自行腦補「除息害股票跌」。
  這條線索追下來是自洽的：headline 反差 → 副文用還原後數字拆解 → 內頁判讀正面否證因果 → footer 交代大盤對照口徑。沒有任何一層留下「除息／結算＝跌因」的暗示縫隙。

### 2. 副文與時間窗的 current evidence

- `除息日還原後 +2.66%`：`research.md` 第 60 行逐字：「08-19（名目 +1.98%，**還原後 +2.66%**）」——editorial 數字與 research 原始計算一致，非杜撰。
- `2026-08-14(Fri) 至 2026-08-21(Fri) −10.79%`：`research.md` 第 56 行「還原總報酬 = (2,865 + 20.881604) ÷ 3,235 − 1 = **−10.79%**」，第 39 行對帳表同一列「−10.79%｜−9.53pp」，時間窗與 card-data 一致（3,235 對應 08-14 收盤、2,865 對應 08-21 收盤，見第 60 行逐日表）。
- 時間窗誠實性：週跌幅窗口（08-14→08-21）刻意跨過除息日（08-19）與台指期結算日同一天，卡面內頁清楚交代「先還原股息，再排除結算與機械扣點」，把兩個容易混淆的機械效應（除息填權、期貨結算日效應）都先剔除才報「真正的跌勢」。這是誠實的，不是選了對敘事有利的窗口再回頭找理由。
- 交叉來源：`card-data.json` review-1 卡 `source_labels`＝「官方：TAIFEX／TWSE」＋「交叉：元富期貨／時報資訊／FinMind」，符合雙證鐵律。

### 3. 1080 原圖與 240px 實看

- 1080 原圖（`01-cover.png`）：肉眼看，大標「奇鋐除息日上漲，」「一週卻跌 10.79%」兩行清楚置頂、無孤字、無擠壓；orange kicker 一行完整；副文/question 區塊在灰底框內，兩行收整齊，無溢出。footer 台灣事件×2／全球事件×2 與資料截至日期在底部一行，無碰撞。
- 240px 縮圖：大標仍第一眼可讀出「奇鋐」「除息日上漲」「一週卻跌 10.79%」三個關鍵資訊塊；副文區塊字級小但仍可辨識「+2.66%」「10.79%」兩個數字。第一眼三要素（誰／具體利害／要不要滑）在小圖上都成立。
- 內頁四張（02-05）逐張看：無裁切、無元素重疊、無孤字；深底收尾卡（05）在此系列末頁唯一深底，符合 §4.2／視覺 LOCK 慣例；且底部有「觀念分享・非投資建議」標記。

### 4. `cover.headline_subject` fail-closed 綁定與 mutation 驗證

讀了 `weekly-taiwan-watch.mjs:483-515`（`assertEventReviewHeadlineSubject`），這條 gate 依序擋：

1. `headline_subject` 缺 → throw「封面大標必須綁定本期已選台股個股」。
2. `event_id` 不在本期 selected events → throw。
3. 對應 event 非 `market==='taiwan'` → throw。
4. `stock_name` 不在 `event.entity_names` → throw。
5. `stock_name`＋`stock_code` 沒同時出現在 event `fact` → throw。
6. `headline` 沒點名 `stock_name` → throw「cover.headline 必須點名台股個股」。
7. `evidence_claim_ids` 逐條檢查：必須屬於該 event，且必須已經綁進對應 editorial slot（不能引用 slot 沒寫的 claim）。

跑了 `node --test tools/lib/weekly-taiwan-watch.test.mjs tools/lib/weekly-taiwan-watch-visual-lock.test.mjs`，**42/42 全綠**。其中兩個 mutation 直接對應 brief 點名的攻擊面：

- 「漏 subject」：`missingSubject` fixture 刪掉 `headline_subject` → 斷言 throw `/cover\.headline_subject 必填/u`。實測通過。
- 「只寫平淡候選」：`unnamedStock` fixture 把 headline 換成 `消息公布後，盤面反應值得追`（就是 brief 要我列的那個平淡候選）→ 斷言 throw `/cover\.headline 必須點名台股個股「奇鋐」/u`。實測通過——這條 gate 精準擋下 brief 指名的攻擊向量，不是巧合，是同一個測試檔案裡現成的 fixture。

Production `editorial.json` 的 `headline_subject`：`event_id=tw-settlement-avc-review`、`stock_name=奇鋐`、`stock_code=3017`、`evidence_claim_ids=["avc-ex-dividend-and-return"]`——並用上述 rebuild 驗證（第 0 節）證實這组資料真的通過了 gate 才產出 production `card-data.json`，不是繞過 gate 手改。

### 5. 公開文案禁詞掃描

```
grep -no "開獎\|對答案\|命中\|失準\|勝率\|說對\|說錯\|我們\|>我<\|AI 生成\|AI製作\|大型語言模型" EP48-上週大小事開獎.html
```
零命中。逐卡看圖也沒有「我」承擔判斷的字句（改用「目前判斷」框直接寫結論，符合 §4.2「不重複印我現在怎麼看／我看」）。也沒有博弈框架詞（開獎／命中／勝率等只保留給 §3／§4.1 的 forecast loop，本系列是「後來呢」事件追蹤，非預測兌現，這條分工在 `card-format-system.md` §4.2 第 176 行已經明文界定，卡面文案沒有越界）。

Legacy slug 檢查：`editorial.json` 註記 EP48 內部資料夾/檔名暫留 legacy slug「上週大小事開獎」，規則要求這個 slug 不得出現在**公開 HTML／PNG 文案**（檔名不算文案）。已 grep HTML 內文，無「開獎」字樣命中，過關。

### 6. 測試結果

```
node --test tools/lib/weekly-taiwan-watch.test.mjs tools/lib/weekly-taiwan-watch-visual-lock.test.mjs
```
`tests 42 / pass 42 / fail 0`。

---

## 淘汰候選

- `消息公布後，盤面反應值得追`
- **淘汰理由**：這是題材分類換句話說，不是具體衝突——沒有點名個股、沒有具體數字錨點、沒有真反差。符合 `card-format-system.md` §G「封面不是目錄」條款要擋的那種平淡候選：讀者看了仍然不知道「誰」「多少」「為什麼要滑」。而且這正是 `weekly-taiwan-watch.mjs` gate 裡現成的 mutation fixture，用來驗證「headline 沒點名個股就必須 fail closed」——current headline 换成這句就是我在 §4 實測跑出 throw 的那個案例，不是我自己另外設想的假設情境。

---

## 未過線但值得下一輪留意（非 blocker）

- `.tmp/ep48-event-cover-r7/cover-240.png` 的 SHA-256（`26f00161…`）brief 沒有列出宣告值，本檔第一段已補記；下一輪若有人重新產這張縮圖，请直接比對這個值，不要重新肉眼看一次當作等價驗證。
- `card-data.json` review-1 卡的 `fact` 欄把每股除息寫成「20.88 元」，`research.md` 精確值是 20.881604 元——這是四捨五入到分，非資料錯誤，且卡面「一週反應 −10.79%」用的是精確計算結果，不受此四捨五入影響。標記為觀察項，不構成 BLOCK。
