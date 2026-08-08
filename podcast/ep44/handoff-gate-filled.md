# EP44 出貨前 Handoff Gate（填表 · 2026-08-08）

> 填表人：Claude（EP44 製作 session）。三方參與紀錄見 `ep44/card-process-receipt.json`。
> ⚠ 這份表涵蓋**製作**階段。錄音、IG 發布、`mark-published` 蓋章、Ledger append 尚未完成，見文末「未完成」。

## A. 讀過參考才動手

- [x] **集數驗算過 §-1**：四項全過，驗算行在 `ep44/rundown.md` 第一行。
  集號＝Ledger 尾列 EP43 ＋1（**不是**用 `ls -d ep*` 推）；`slot_type=fri` 沿用被取代的 8/7(五) 時段，未因實際是週六換型；exception 五欄在 `deliverables.json`；工作歸屬 `formal_reveal`、`reveal_episode`=EP44=本集號。星期一律 `date -j` 算。
- [x] **讀了上一集同型（EP42）並 quote 原文**：
  - slot 用字取自 `ep42/published-calls.json`：`"slot": "偷偷埋伏 · 最值錢"`／`"已發動 · 追高別上"`／`"流出要避"`／`"看戲別當佈局"`。
    我第一版自己編了四個名字（把 ③ 寫成「看戲」、④ 寫成「退場」），與契約 profile note 語意錯位，已全部改回上面這四個。
  - 契約寫法取自 `ep42/frozen-calls.json` 的 `_why_sustained`：「突破型不能用 any_window……若窗內只有一天穿刺週高、隨即反轉下殺，那天追高的人正好被傷＝警語應驗＝我們說對，any_window 卻會在那天判失準。」EP44 兩筆 ② 格照此用 `sustained_n_of_window`。
- [x] **讀了 LOCK / spec 段落並 quote**：
  - `card-format-system.md` 卡④排版 LOCK：「空格就讓它空……空格的視覺尷尬本身就是誠實的一部分，修飾它等於在替『本週沒訊號』化妝。」→ EP44 ③④ 留空，未從退場榜湊檔。
  - `voice-profile-奎叔.md §8`「尺」特別條款：「『尺』作為一般條列量詞從此全禁」→ draft 原本寫「這把尺是上禮拜就定好的」，已改成「這個判法」。
- [ ] **Notion / 貼文敘述對照**：**本集尚未貼 Notion**（未錄音、未發布）。此項待發布時補做，不是已通過。

## B. 機器檢查綠（實際 console）

```
$ node tools/check-ep-deliverables.mjs ep44/ --slot fri
PASS：交付物硬結構齊（EP44·slot=fri·mode=manifest-v1·artifacts=11）

$ node tools/lint-deliverable.mjs ep44/draft.md
PASS：0 項（profile=podcast·檔數 1·比喻表 38 詞）

$ node tools/lint-deliverable.mjs ep44/title-and-description.md
PASS：0 項（profile=podcast·檔數 1·比喻表 38 詞）

$ node tools/lint-deliverable.mjs ep44/下週族群風向/EP44-下週族群風向.html --profile card
PASS：0 項（profile=card·檔數 1·比喻表 38 詞）

$ node tools/check-card-qa.mjs ep44
卡 4 張｜尺寸 1080x1080｜星期戳 19 個
PASS: 所有卡面通過視覺 QA

$ node tools/check-card-source-alignment.mjs ep44
PASS: 卡圖綁定的資料源、renderer、像素三者皆與出圖時一致

$ node tools/check-ep-return-basis.mjs --scan ep44/reveal-scan-contract.json --footer "TWSE STOCK_DAY,TWSE TWT49U,TWSE exchangeReport/TWTAWU,TWSE announcement/punish,TWSE MI_INDEX"
✅ PASS — 個股報酬 basis、footer、候選源皆合規，可定案。

$ node tools/check-scoring-population.mjs ep44/scoring-population.json
PASS: 8 items verified（0 大中／1 中／7 失準／0 平手）

$ node tools/verify-published-calls.mjs ep44
PASS: EP44 snapshot 完整（計分 4 檔／回顧 4 筆／PNG 4 張指紋相符）

$ node tools/check-forecast-contracts.mjs ep44
PASS: EP44 契約覆蓋完整（4 檔 === 計分母體 4 檔）

$ node tools/ep-deliverables.check-all.mjs ep44 --slot fri
FAIL: 1/21 關未過 — 大盤 pack（尚未接上）
```

⚠ 唯一未過的那關，gate 自己的訊息是：「ep44 還沒有 market-pack.json。大盤數字目前仍是人工抄進 research.md——gate 已就緒，等 `collect-market-pack.mjs` 產出後即生效。」**這是缺 producer 的結構缺口，不是本集漏做**。

## C. 判斷類自審（逐項結論）

- [x] **講到原因不只現象**：第一段的機制是「產業報價重估壓過籌碼流出訊號」——記憶體兩檔漲，但那五天外資合計賣超四萬多張，所以不是法人買上去的。這句是本集最重要的因果，不是描述漲跌。
- [x] **個股一律全名**：稿內用富邦金、華航、華碩、東和鋼鐵、旺宏、華邦電、台積電、南亞、長榮、奇鋐、聯亞，無「台積」「鴻家軍」類簡稱。
- [x] **封面吸睛**：主標「下週誰先表態？」，kicker「退場 20 檔之後」——放的是數字與衝突，不是抽象口號。
- [x] **口氣不 AI**：lint 抓出 5 個破折號已全部拆掉；無「不主動喊」類八股；沒有替聽眾讀心（講的是「有人會問，那我叫大家別追，明明沒有害到人，為什麼算我說錯」——這是設問不是讀心）。
- [x] **口徑正確**：本週＝完整交易週 8/3(一)–8/7(五) 五個交易日；報酬＝除權息還原總報酬；基準＝TWSE MI_INDEX 發行量加權**報酬**指數（不是價格指數）；footer 五個源全部實際餵進計算（`check-ep-return-basis` 驗過，不是假背書）。
- [x] **族群榜不偷換座標**：第二段講的是全市場實掃 1,076＋855 檔的結果，沒有拿四檔名單描述全市場；退場 20 檔逐檔具名於卡③，不是「一批金融股」這種模糊講法。
- [x] **台灣用語逐詞過**：「裂縫」「力道收斂」「翻成賣」「噴」「別追」——盤後直播會這樣講。無大陸用語，無自造壓縮詞。
- [x] **比喻近親人工複核**：**本集無主比喻**。全篇直述數字與籌碼，「裂縫」是描述價格從週高回落＋外資翻賣的用詞，沒有建立比喻世界（同 EP39／EP42 的判定方式）。
  ⚠ 依 §8 的硬順序，**錄完才回寫** `voice-profile §8`——現在寫進去會讓本集自己的稿被 lint 判成「舊比喻」。錄後由 `check-metaphor-writeback.mjs` 以 `recording-binding.json` 當訊號強制回寫。

## D. 親眼驗收

- [x] **四張 PNG 全部 Read 過**，逐張結論（完整版在 `ep44/visual-signoff.json`）：
  - 01 封面：OK。kicker 接得上卡③，副標明寫下週日期範圍，底部「③④ 沒訊號就留白」把空格當宣告不是缺陷。
  - 02 上週開獎：OK。0/1/7/0 與 12.5% 在同一視線高度，八列逐檔給判定理由，台積電那筆「中」是全卡唯一的橘。這張卡對外承認說錯七檔。
  - 03 籌碼矩陣：OK。左中右三塊比例平衡，退場 20 檔逐檔具名、金控 10 檔一個不漏。
  - 04 四象限：OK。③④ 空著且沒縮版或合併；每檔的裂縫事實與 preflight REVIEW 都在卡上；footer 寫死自判條件。
- [x] **每段稿實際讀過**：三段逐段讀過。第一段的紅線（不能把七檔講成同一件事、不能說法人一起搶）已寫進 `rundown.md` 供錄音時對照。

---

## 未完成（**這份表不涵蓋，不得當成已通過**）

1. **奎叔本人尚未看過這四張卡**——`visual-signoff.json` 明記簽核人是 Claude，不是他。
2. **尚未錄音**：`bind-recording.mjs`、逐字稿、`shorts.json` 短影音挑段都要錄後才做。
3. **尚未發布**：`published-calls.json` 目前是 `local_seal`（無公開網址）。`check-scoring-population` 已警告：**月底不得列入「公開承諾命中率」**，補法是貼出後跑 `mark-published.mjs --url`。
4. **Ledger 尚未 append EP44 列**——依 §-1 規定，發布後才補，未補列不得交接 EP45。
5. **`voice-profile §8` 比喻回寫**：本集判無主比喻，錄後補 `（EP44 無主比喻）`。
