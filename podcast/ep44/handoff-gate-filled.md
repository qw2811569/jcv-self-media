# EP44 出貨前 Handoff Gate（填表 · 2026-08-08）

> 填表人：Codex（EP44 卡④同步與五頁 variant）。三方交鋒與異議見 `.tmp/ep44/DECISION-card4-final.md`，製程收據見 `ep44/card-process-receipt.json`。
> ⚠ 這份表涵蓋**製作**階段。錄音、IG 發布、`mark-published` 蓋章、Ledger append 尚未完成，見文末「未完成」。

## A. 讀過參考才動手

- [x] **集數驗算過 §-1**：四項全過，驗算行在 `ep44/rundown.md` 第一行。
  集號＝Ledger 尾列 EP43 ＋1（**不是**用 `ls -d ep*` 推）；`slot_type=fri` 沿用被取代的 8/7(五) 時段，未因實際是週六換型；exception 五欄在 `deliverables.json`；工作歸屬 `formal_reveal`、`reveal_episode`=EP44=本集號。星期一律 `date -j` 算。
- [x] **讀了上一集同型（EP42）並 quote 原文**：
  - slot 用字取自 `ep42/published-calls.json`：`"slot": "偷偷埋伏 · 最值錢"`／`"已發動 · 追高別上"`／`"流出要避"`／`"看戲別當佈局"`。
    我第一版自己編了四個名字（把 ③ 寫成「看戲」、④ 寫成「退場」），與契約 profile note 語意錯位，已全部改回上面這四個。
  - 契約寫法取自 `ep42/frozen-calls.json` 的 `_why_sustained`：「突破型不能用 any_window……若窗內只有一天穿刺週高、隨即反轉下殺，那天追高的人正好被傷＝警語應驗＝我們說對，any_window 卻會在那天判失準。」EP44 兩筆 ② 格只在 **call-level 突破 invalidation** 沿用 `sustained_n_of_window`；公開 verdict 的 threshold 仍一律只看期末超額，以 0 為界，兩者不得混寫。
- [x] **讀了 LOCK / spec 段落並 quote**：
  - `card-format-system.md` 卡④排版 LOCK：「空格就讓它空……空格的視覺尷尬本身就是誠實的一部分，修飾它等於在替『本週沒訊號』化妝。」→ EP44 ③④ 留空，未從退場榜湊檔。
  - `voice-profile-奎叔.md §8`「尺」特別條款：「『尺』作為一般條列量詞從此全禁」→ draft 原本寫「這把尺是上禮拜就定好的」，已改成「這個判法」。
- [ ] **Notion / 貼文敘述對照**：任務 brief 記載 Notion 已同步新版判定；本輪沒有重新抓 live page，故不冒充本輪驗證。發布前仍要再對一次。

## B. 機器檢查綠（實際 console）

```
$ node tools/check-ep-deliverables.mjs ep44 --assert-slot fri
PASS：交付物硬結構齊（EP44·slot=fri·mode=manifest-v1·artifacts=12）

$ node tools/lint-deliverable.mjs ep44/下週族群風向/*.html --profile card
PASS：0 項（profile=card·檔數 1·比喻表 38 詞）

$ node tools/check-card-qa.mjs ep44
卡 5 張｜尺寸 1080x1080｜星期戳 20 個
PASS: 所有卡面通過視覺 QA
（WARN 只剩第⑤張四象限摘要的具名 LOCK 例外；第④張逐檔證據為 24/20px，無例外。）

$ node tools/check-card-source-alignment.mjs ep44 --record
RECORDED: EP44 5 張卡
$ node tools/check-card-source-alignment.mjs ep44
PASS: 卡圖綁定的資料源、renderer、像素三者皆與出圖時一致

$ node tools/check-scoring-population.mjs ep44/scoring-population.json
PASS: 8 items verified（0 大中／3 中／5 失準／0 平手）

$ node tools/verify-published-calls.mjs ep44
PASS: EP44 snapshot 完整（計分 4 檔／回顧 4 筆／PNG 5 張指紋相符）

$ node tools/check-forecast-contracts.mjs ep44
PASS: EP44 契約覆蓋完整（4 檔 === 計分母體 4 檔）

$ node tools/check-card-process.mjs ep44
PASS: 製程收據有效

$ node tools/ep-deliverables.check-all.mjs ep44 --slot fri
FAIL: 3/22 關未過 — 口播稿 lint、production-run-receipt 缺件、visual-signoff 舊指紋
```

⚠ 三個總 gate 紅項沒有被包成綠：`draft.md` 兩處破折號是既有內容，而本任務明令不改口播稿；`production-run-receipt.json` 屬完整 producer 流程、不是本次卡④同步範圍；`visual-signoff.json` 必須刻意維持失效，留給奎叔看過新圖後重簽。本任務指定的 card lint／card QA／source alignment 均已 PASS。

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

- [x] **最終五張 PNG 全部 Read 過**（這是製作者 QA，不取代奎叔的 `visual-signoff`）：
  - 01 封面：讀得到；日期、1/5、退場 20 檔與 ③④ 留白完整。
  - 02 上週開獎：讀得到；0/3/5/0、37.5% 與八列判定完整，華航／華碩均為「中」。
  - 03 籌碼矩陣：讀得到；四檔矩陣、20 檔退場與雙市場數字完整。
  - 04 逐檔證據：讀得到；正文 24px、註記 20px，四檔所有證據完整。初版華航末行曾被裁，已修版並加入逐框 overflow gate。
  - 05 四象限排行：摘要讀得到；①②四檔與第④張 exact parity，③④保持空白，自判條件為「若跑贏大盤就算我錯」。12／14px 只剩系列 LOCK 的標籤／rule，不再承載逐檔證據。
- [ ] **奎叔視覺簽核**：未簽。`node tools/check-visual-signoff.mjs ep44` 正確 FAIL（3 張舊指紋、2 張未涵蓋、1 張舊檔已不存在）。不准由製作者代簽。
- [x] **判定衍生面複核**：卡面、`card04-draft.md`、`rundown.md`、`research.md`、`title-and-description.md`、`definition-lock.json`、`forecast-contracts.json`、`reveal-scan-contract.json`、`scoring-population.json` 與 `published-calls.json` 均已對齊；`draft.md` 未修改。

---

## 未完成（**這份表不涵蓋，不得當成已通過**）

1. **奎叔本人尚未看過這五張新卡**——`visual-signoff.json` 的舊指紋已失效，本輪沒有重簽。
2. **錄音進行中／錄後流程尚未完成**：`bind-recording.mjs`、逐字稿、`shorts.json` 短影音挑段都要錄後才做。
3. **尚未發布**：`published-calls.json` 目前是 `local_seal`（無公開網址）。`check-scoring-population` 已警告：**月底不得列入「公開承諾命中率」**，補法是貼出後跑 `mark-published.mjs --url`。
4. **Ledger 尚未 append EP44 列**——依 §-1 規定，發布後才補，未補列不得交接 EP45。

## 2026-08-12 最終封存補記

- 奎叔明文確認：目前 `下週族群風向/` 四張 PNG 就是已發布最終版；不重畫、不重 render。
- EP44 已在 `episode-registry.json` 標為 `published`，§3 主題 Ledger 已補列，可交接 EP45。
- `recording-binding.json` 已建立並驗證：17 分 3 秒音檔與當下 9 項稿／卡指紋一致；未冒充主持人聽感簽核。
- `data/raw` 已實際備份至 Google Drive 並由 `rclone check` 驗證 323/323 相符。
- 已發布 PNG 與目前 HTML／資料源的 render provenance 無法回溯成同一次產出；因此不以 `--record` 洗掉差異、不重 render 改寫已發布像素。aggregate gate 的 issuance／card QA／source alignment／visual receipt／process receipt 保留紅燈，作為歷史來源鏈缺口，不再阻塞 EP45 開工。
- `mark-published.mjs` 因上述 fail-closed preflight 不會寫入；本補記只記錄使用者發布事實，不偽稱工具蓋章成功。
5. **`voice-profile §8` 比喻回寫**：本集判無主比喻，錄後補 `（EP44 無主比喻）`。
