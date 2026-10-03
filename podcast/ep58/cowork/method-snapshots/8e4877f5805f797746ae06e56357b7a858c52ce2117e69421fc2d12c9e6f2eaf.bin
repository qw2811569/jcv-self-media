# 出貨前 Handoff Gate（2026-07-18 立 · 用戶「每一步都要我告訴你哪邊不對，不是都有規範了？」）

> **為什麼有這檔**：規範很完整卻散在各檔（`ep-planning-checklist` / `card-format-system §F/§H/§I` / `voice-profile §9.1/§13` / `production-guideline §2.2`），且**沒有一關是「把成品交給奎叔之前，一次跑完 + 把結果貼給他」**。結果奎叔被迫當整合 QA，同一集連抓 7 個錯（星期、台積電全名、Notion 對齊 EP37、圖卡拆法、只講現象沒講原因、AI 腔、封面沒放關鍵字）。
>
> **核心行為改變**：這張表只管錄後 `HANDOFF READY`／發布成品。錄前口播稿以 `check-recording-ready.mjs` 的 `DRAFT READY` 交奎叔錄音，不必先等圖卡、標題、逐字稿或本表全綠；錄後任何完整 EP 交付（音檔／逐字稿／標題敘述／圖卡／對帳單／Notion 最終頁面）在說「好了」之前，才逐項填本表並貼證據。這是結構性 gate，不是「下次更小心」——紀律靠人專注一定會漂（見 design-fidelity gate 教訓）。

## 用法鐵律

- 有任一 ❌ → **不交付**，先修再跑。
- **判斷類（C 區）不能只打勾**：要寫「我對照了什麼、結論是什麼」（一句話），空勾＝沒做。
- 機器類（B 區）**要貼實際 console 輸出**，不是寫「應該過」。
- 「你們/三個」級的交付（新格式、推翻結論、定案發布）→ 這張表由三方各自填一次，不 solo（CLAUDE.md 鐵律 7）。

---

## A. 讀過參考才動手（防「憑記憶做上一頁的樣子」）

- [ ] **本集 audience brief 已建立且沿用到成品**：讀 `audience-and-tone.md`、`voice-profile-奎叔.md` 與 `ep<N>/audience-brief.json` 原文；quote 主角、衝突、一句答案、股票／財務 payoff 與 next checkpoint。錄前有效 object／順序由 `check-recording-ready.mjs` 驗，完整公開 surface 與 reviewer 綁定統一在 B 區 `--phase handoff` 驗，不另跑會被錄後圖卡污染的 brief phase。
- [ ] **集數驗算過 `ep-planning-checklist §-1`**（尾列＋1、slot_type、配件綁定、工作歸屬四項，貼驗算輸出；發布後已 append §3 Ledger 本集列——未補列不得交接下一集）
- [ ] 讀了**上一集同型**逐字稿 / 圖卡，quote 出我要對齊的那句或那個版型（貼原文，不 paraphrase）
- [ ] 讀了對應 **LOCK / spec 段落**並 quote（`card-format §G/§H/§I`、`voice §9.1/§13`、`§2.2` 數據口徑）
- [ ] **Notion / 貼文敘述**：打開上一集（如 EP37）實際頁面對照過，欄位與敘述格式一致

## B. 機器檢查綠（能自動驗就別靠眼睛）

- [ ] **Audience／Tone receipt `node tools/check-audience-tone.mjs ep<N> --phase handoff` PASS**（EP46 起；綁 brief＋公開稿＋最終逐字稿／SRT＋caption／shorts／卡 HTML，也解析 `recording-binding.json` 重算本集音檔與 draft／title SHA。至少兩名 reviewer 各留同一 `REVIEW_SUBJECT_SHA256` 的 frozen initial 原文，互讀後各寫實質 `Concede`／`Refute` 與具名 sign-off；只填兩個名字或沿用舊 review 不算。逐項 anchors 除 entry state／量測外必須落在 current 成品，VOICE／READ 必須落最終逐字稿／SRT。這只證收據完整，不是機器判斷文案自然）
- [ ] **交付物齊 `node tools/check-ep-deliverables.mjs ep<N>/ --slot wed|fri` PASS**（每集交付前必跑，不再靠「EP40 起誰記得」。EP39 以前走 legacy；**EP40 起 checker 依目錄集號自動強制 `ep<N>/deliverables.json`，缺 manifest 不會退回猜檔名**。週三角色＝稿／標題敘述／研究／rundown／對帳單／族群榜；週五 `core4`＝稿／標題敘述／研究／rundown／biaotai／frozen calls／封面・上週開獎・矩陣・排行；`core4_plus_evidence` 另精確要求第 4 張逐檔證據、排行移第 5 張。manifest 範本：[`fri`](./tools/ep-deliverables.fri.template.json)／[`wed`](./tools/ep-deliverables.wed.template.json)）
- [ ] 圖卡 `node shot.mjs` QA 全 PASS：溢出 / 裁切 / 破折號 / 字型 / **星期 datetime 一致** / **台積電全名**
- [ ] 交付文案 `node tools/lint-deliverable.mjs <稿/卡> --profile podcast|card|report` **PASS**（禁句/尺量詞/全名/日期星期/舊比喻/免責/LLM 痕跡 fail-closed；內部註記用 lint-ignore 區塊）
- [ ] 數據 / 開獎 `check-ep-return-basis.mjs`（含 `--frozen-calls`）綠，或寫明為何 N/A
- [ ] **貼出實際 console 結果**

## C. 判斷類自審（機器擋不了 · 逐項寫結論不是打勾）

- [ ] **受眾契約有落到成品**：第一次內梗前已有最低背景；主角／衝突早到；技術或新聞最後接回具名公司、營收、獲利或價格；末尾留下公開可驗證的 checkpoint。逐項貼 current artifact quote，不得只引用 brief 自己
- [ ] **講到原因、不只現象**：每張因果 / 深度卡問「這頁講了 why / 機制，還是只描述 what」→ 寫出它的機制一句
- [ ] **個股一律全名**：台積電（不是台積）、聯電、南亞…（`voice §9.1`）
- [ ] **封面吸睛**：大標有沒有放會讓人點的關鍵字（個股名 / 數字 / 衝突），不是抽象口號
- [ ] **口氣不 AI**：無「不主動喊」這類八股填充、無破折號、不替讀者讀心（`voice §13/§4`）
- [ ] **口徑正確**：本週＝完整交易週、報酬＝除權息還原、漲跌家數用對欄、footer 不假背書（`§2.2`）
- [ ] **族群榜不偷換座標**：第一段逐句掃過，沒有「池子裡／名單外」等以十檔名單描述全市場，也沒有替榜上族群預留週五席位（`ep-planning-checklist §1`）
- [ ] **台灣用語逐詞過**：條列詞/問句/標籤逐個唸出來問「奎叔盤後直播會這樣講嗎」——大陸用語與 AI 自造壓縮詞（場子/價衝/量擠 類）全換日常白話（voice §8.5）
- [ ] **比喻近親人工複核**：寫出本集主比喻，逐項對 `voice-profile §8` 的「已用過＋近親」世界觀；exact 詞由 linter 擋，換同義字／同場景規避仍算 FAIL

## D. 親眼驗收（撞現實 · code-truth 擋不到 intent 錯）

- [ ] 每張圖**實際 Read PNG 看過**，逐張寫一句「OK / 哪裡怪」（不是只看 QA 綠）
- [ ] 每段稿**實際讀過一遍**（不是只看有沒有產出檔）

---

## 落地與擴散

- `card-format-system.md §F` 末、`ep-planning-checklist.md §2` 末各加一行「交付前必跑 handoff-gate.md」指標。
- `INDEX.md` 收本檔。
- 跨 LLM：派 Codex / Qwen 做錄後圖卡、逐字稿或 final 文案的 brief，final 交付段一律要求「回填 handoff-gate.md 的 B/C/D 並貼結果」，不收「done」不附表；錄前研究／口播稿走 recording-ready，不套本表。
- **複驗 brief 反窄化條款（2026-07-23 立·EP39 教訓）**：錄後 final 簽核／複驗輪 brief 必含一行「先跑 `check-ep-deliverables` ＋對照該集型規範全表（checklist §1 集型表＋§1.5＋voice §8/§15＋card-format 對應 LOCK）掃缺漏，再進指定 diff」。只驗「這幾項修了沒」的窄 brief＝rubber stamp，缺件會連過 N 輪 10/10。
- **全表／delta 邊界**：首次簽核必回填本檔 B／C／D **每一列** `PASS/FAIL/N/A＋證據`，且 B 區貼實際 console；任一 FAIL 立即 block，不得先簽 diff。首次完整 PASS 後，後續輪可只人工複核 delta，但 B 區機器 gate 每輪重跑；若集型、manifest、稿／卡角色或引用的 canonical 規範有變，視為新首次簽核，重跑全表。
