# EP48 大小事後來呢 散熱族群頁 R8 hostile review（Claude）

VERDICT: PASS

## Current hashes（重算 vs brief 宣稱值）

全數吻合，無 stale-green 疑慮：

| 檔案 | 重算 sha256 | 與 brief 吻合 |
| --- | --- | --- |
| `EP48-上週大小事開獎.html` | `24a2cfefd45a884de5fec2d1d38fc1956a83052b5ea82b4c5b516ba467363f23` | ✅ |
| `01-cover.png` | `bee00040e6bacbaeed5b4d93c72188840a91609670d2ac177afa32d1ea1eba8b` | ✅ |
| `02-review-1.png` | `71f1155900ae3dcee0e823097dd1ea77ad1422b8527f282861ce3a52265c668d` | ✅ |
| `03-review-2.png` | `9a7ac8ec3d73697d0f08f7f23b6cd54bdd73676a8c86e9ad4fef1d414b61e5c6` | ✅ |
| `04-review-3.png` | `9dc21b9aa82d1947260db0dca2ef4527a167ebeb36b871dc550896968b84e0d8` | ✅ |
| `05-review-4-close.png` | `d05f9c9bc7c8d138e2b30b6f2c13402ff06801caf7deee0bb0ed5f65ce2ff29e` | ✅ |
| `cover-240.png` | `018a2cadc510900b9dcda7753e95028ec9bdbc9dc43f0a7f834b8b84297ebd27` | ✅ |
| `page4-240.png` | `11101423da315968b3a2f43f221716e888169a0061d82b33b6a148323ca87a86` | ✅ |

`editorial.json`/`calendar.json`/`calendar-feed.json` 三份 sha256 與 `card-data.json.built_from` 及 HTML `<meta>` 記錄的 hash 鏈完全一致（`editorial-sha256=75d4ff...06e7`、`calendar-sha256=26fce2...846b`、`calendar-feed-sha256=958f3b...527093`）。

備註：讀到 `.tmp/ep48-thermal-page4/claude-brief.md` 內另有一份「recording adaptation r4」receipt（`reviews/claude-codex-event-carrier-adaptation-r4-2026-08-24.md`），其宣稱的 `04-review-3.png` hash（`3573e76...de899`）與目前檔案不同——**這是預期落差**：r4 approve 的是聯準會紀要版第4頁，之後 Codex 依用戶要求把第4頁換成本次的散熱比較版，尚未被任何 receipt 覆核，本檔就是補這個覆核。

## 逐項判斷

### 1. 第4頁是否真的從宏觀縮到散戶可用範圍

部分成立，但發現一個未揭露的事實：**這段散熱族群比較內容從未在錄音中講出來過。**

- `ep48-逐字稿-標註版.md:207-234`（12:00–13:53，卡2/卡3 對應區間）與 `:259-344`（14:17–17:23，原聯準會紀要/外銷訂單區間）逐字讀過一遍，全程無「健策／雙鴻／高力／超眾／散熱」字樣。
- 對 `ep48-逐字稿.md`、`ep48-逐字稿-標註版.md`、`ep48.srt`、`ep48.逐字稿.txt` 四份逐字稿檔案分別 grep「健策|超眾|高力|雙鴻|散熱」，**全部零命中**（已實跑確認，非用猜的）。
- `draft.md:208` 原本寫了這段：「第三，這不是整個散熱族群被殺。同一個窗口，健策漲 11.12%，超眾只跌 1.38%。跌的是奇鋐跟高力這種最近剛噴上去的。」——但對照 `ep48-逐字稿-標註版.md:439-462`（實際母帶 20:06–21:02，同一個「奇鋐/創意」段落），host 講完奇鋐 −10.79%、創意 +2.47% 後直接收尾進下一段，**這段散熱族群評論被剪掉、沒有播出**。
- 卡片選的四檔是「奇鋐、健策、雙鴻、高力」，跟 draft.md 原計畫的「健策、超眾」對照組不同——雙鴻取代了超眾。`research.md:87` 的原句是「同窗健策 +11.12%、超眾 −1.38%、雙鴻 −4.06%、高力 −14.84%」，四檔數字都真實存在，但卡片組合（奇鋐+健策+雙鴻+高力）是這次改版重新挑的，不是逐字稿或 draft 曾經完整講過的那組。

這不是造假數字（下一項會核對每個數字都對得上 research.md 與雙來源證據），但等於是把一段**錄音時被剪掉、換了對照標的**的內容當成本集卡片正文重新生出來。§4.2 已明確 `claim mode = semantic_adaptation_not_verbatim`，卡片本來就不要求逐字對應口播；且這是回應「使用者最新要求：要順便講散熱族群」的直接指示，不是 agent 自己加戲。但鑑於本 repo 已有教訓（`播出witness是音檔不是稿`：draft.md 是預寫稿，逐字稿/SRT/公開卡才是權威），**這件事必須明講給用戶知道再拍板**，不能因為「gate/build PASS」就悄悄放行——這正是 brief 要我獨立判斷的地方。

**這不是 BLOCK 的理由**（因為是回應明確用戶指示、數字有雙證），但**發布前需要用戶一句話確認**：知道這頁內容是本集研究整理出來的延伸內容、不是口播原文，且四檔組合跟 draft 原計畫不同。

### 2. 1080/240px 是否第一眼看得到指定數字

✅ 實看兩張 1080 圖與兩張 240px 縮圖：

- 1080：headline「散熱股走兩邊：健策漲 11.12%、高力跌 14.84%」是全卡最大字，第一眼就看到；fact 行完整列出四檔數字；detail row「其他兩檔」清楚寫雙鴻 −4.06%、奇鋐 −10.79%。
- 240px：headline 與 fact 行在縮圖仍可辨識（健策/高力兩個數字保留在大字級），detail row 字級較小但仍可讀出雙鴻/奇鋐數字，符合「headline 第一眼看到、detail 找得到」的分層要求，非同一優先度。

### 3. 「只有健策上漲」「散熱不是全面轉弱」是否被限制在四檔內 —— ❌ 未通過，需修正

- `watch`（`EP48-上週大小事開獎.html:181`、`card-data.json:156`、`editorial.json:71`）：「同一週，這四檔散熱股只有健策上漲；高力跌幅最大。」——**有正確限定「這四檔」**，通過。
- 但同一張卡的「目前判斷」欄（`EP48-上週大小事開獎.html:189`、`card-data.json:164`、`editorial.json:76`）寫的是：「**散熱不是全面轉弱**，選股比追整個族群重要。」——這句話沒有「這四檔」的限定詞，字面讀起來是對整個散熱產業下健康度判斷。四檔（甚至連 research.md 查過的第五檔超眾都被排除在卡外）不構成對「散熱是否全面轉弱」這種產業級問題的母體，這正是 brief item 3 明確要我核對、禁止發生的外推。
- 這不是邏輯上完全站不住（「找到一檔上漲」確實能反證「全部下跌」），但一般讀者不會做這層反證推理，會直接讀成「這集查過，散熱產業整體沒事」，跟 CLAUDE.md 對族群級判斷要求全市場掃描的精神衝突（雖然 §4.1 全市場鐵律字面上只綁下週族群表態系列，但 brief item 3 已經把同樣的顧慮寫進本次 review 範圍，不能因為 §4.2 沒逐字複製鐵律就放過）。

**最小修正**：把「目前判斷」那句改成有限定詞的版本，例如「**這四檔沒有一起轉弱**，選股比追整個族群重要。」三處都要同步改（HTML、card-data.json、editorial.json），改完需要重新 render PNG（1080＋240px）並重算全部 hash、重新過 `check-weekly-taiwan-watch.mjs` 與兩支 test。

### 4. 數字口徑（還原總報酬、上市/上櫃不可混稱相對報酬）

✅ 通過。

- `research.md:39,56,60-61,87` 逐一核對：奇鋐 −10.79%、健策 +11.12%、雙鴻 −4.06%、高力 −14.84%，四個數字與卡片 `card-data.json:154` 的 fact 欄逐字一致，時間窗同為 `2026-08-14(Fri) 至 2026-08-21(Fri)`。
- footer（`EP48-上週大小事開獎.html:195`）：「期間均為還原總報酬；上市、上櫃只比絕對報酬」——雙鴻（3324）是上櫃股，其餘三檔上市，卡片沒有出現「贏大盤」「超額」這類相對報酬字樣去混稱雙鴻對大盤的表現，只呈現絕對還原報酬，口徑正確。

### 5. 公司分類證據

✅ 有外部佐證，非自證。

`calendar.json`（見 `/tmp/calendar_full.json:706-746`，`thermal-peers-window-review` 事件）`thermal-company-classification` claim 綁定三個 source：健策官方頁（`jentech-thermal-solutions`）、高力官方頁（`kaori-liquid-cooling`）、商業周刊《2026 散熱概念股與液冷供應鏈》產業報導（`businessweekly-thermal-20260611`）。健策、高力有官方自述佐證；奇鋐、雙鴻是台灣散熱／液冷供應鏈公認代表（AVC、Auras），加上商周產業報導涵蓋整體供應鏈分類，不是拿卡片自己的文案回頭證明卡片。

### 6. 封面一致性

✅ 通過。kicker「奇鋐、散熱族群、ADI、外銷訂單」、scope「三件消息公布後，加看散熱族群強弱」、question 提到「散熱同業走勢」，footer「台灣事件 × 3｜全球事件 × 1」與 `card-data.json` cover.events 陣列（台指期結算/奇鋐除息=台灣、ADI財報=全球、散熱股同週分化=台灣、外銷訂單=台灣，3台+1球）算出來一致。封面大標仍是「奇鋐除息日上漲，一週卻跌 10.79%」，個股具名利害保留，沒有被散熱族群話題稀釋。

### 7. 禁詞掃描

✅ 全零命中。對 `EP48-上週大小事開獎.html` 分別 grep「聯準會」「開獎」「命中」「勝率」「我們」「失準」「說對」「說錯」「對答案」「分數」「上週大小事開獎」（legacy slug），**全部零筆**；title 標籤是「EP48 大小事後來呢」，legacy 資料夾名沒有洩進公開文案。§4.2 對「我／我們」的禁令也確認零命中。

### 8. 視覺缺陷（裁切/碰撞/孤字/小字/字級跳動）

✅ 實看 5 張 production PNG 其中 2 張全圖（cover、review-3）與兩張 240px 縮圖：無文字裁切、無元素碰撞、無孤字懸行；橘色 pill 標籤（`series-tag`、`watch-label`、`detail-label`）字級一致；`.detail-text` 統一走 `html[data-series="weekly-event-review"] .event-card .detail-text{font-size:28px;line-height:1.28}`（`EP48-上週大小事開獎.html:61`）套用到所有 detail row，沒有同層字級忽大忽小。`目前判斷` 只用左側橘條（`.detail.stance` box-shadow）標記，沒有額外放大字級，符合 §4.2 對 `stance` 欄位的規定（`card-format-system.md:178`）。

### 9. 測試

✅ 全過，已實跑（非引用舊結果）：

```
node tools/check-weekly-taiwan-watch.mjs ep48 --slot fri --stage review
→ PASS: 每週事件圖卡 2 組／9 張與資料判讀綁定

node --test tools/lib/weekly-taiwan-watch.test.mjs tools/lib/weekly-taiwan-watch-visual-lock.test.mjs
→ tests 42, pass 42, fail 0
```

## BLOCK：最小修正清單

1. `docs/self-media/podcast/ep48/上週大小事開獎/editorial.json:76`、`card-data.json:164`、`EP48-上週大小事開獎.html:189` 三處「目前判斷」文案，把「散熱不是全面轉弱」改成有明確限定詞的版本（例：「這四檔沒有一起轉弱」），不得讓句子在字面上讀成對整個散熱產業的健康度判斷。
2. 改完重新 render `04-review-3.png` 與 `page4-240.png`、重新計算並更新 HTML `<meta>` 與所有 receipt 引用的 hash，重跑 `check-weekly-taiwan-watch.mjs` 與兩支 test 確認仍全綠。
3. 發布前請用戶明確確認：本頁「奇鋐+健策+雙鴻+高力」的散熱族群對比內容是本集研究整理出的延伸內容，**未曾在錄音中口述**（draft.md 原計畫的「健策 vs 超眾」段落錄音時被剪掉，卡片改用雙鴻/高力這組不同標的），確認這個定位可接受再發布。此項不阻擋 render，但需要在發布 checklist 留紀錄，避免後續被回頭問「這集有講這個嗎」。

修完 1、2 兩項技術修正並過 gate，且完成第 3 項的用戶確認後，可再送一輪覆核轉 PASS。

---

## R8.1 targeted recheck（2026-08-24）

範圍：只覆核 R8 唯一 blocker（item 3「目前判斷」未限定詞），不重跑其餘 8 項。

### Current hashes（重算 vs brief 宣稱值，全數吻合）

| 檔案 | 重算 sha256 | 與 brief 吻合 |
| --- | --- | --- |
| `EP48-上週大小事開獎.html` | `2a5c75eace215483b471b45b197546c61e2e7b389a9dc1ab4d7220b6c5e97f32` | ✅ |
| `01-cover.png` | `bee00040e6bacbaeed5b4d93c72188840a91609670d2ac177afa32d1ea1eba8b` | ✅ |
| `02-review-1.png` | `71f1155900ae3dcee0e823097dd1ea77ad1422b8527f282861ce3a52265c668d` | ✅ |
| `03-review-2.png` | `9a7ac8ec3d73697d0f08f7f23b6cd54bdd73676a8c86e9ad4fef1d414b61e5c6` | ✅ |
| `04-review-3.png` | `98288c36b92356d7484f8dedd0194bc97c1d578fe9b3b9ea8ad74d0905324010` | ✅（唯一因修正變動的 production PNG） |
| `05-review-4-close.png` | `d05f9c9bc7c8d138e2b30b6f2c13402ff06801caf7deee0bb0ed5f65ce2ff29e` | ✅ |
| `cover-240.png` | `018a2cadc510900b9dcda7753e95028ec9bdbc9dc43f0a7f834b8b84297ebd27` | ✅ |
| `page4-240.png` | `4a36e437e71781021d95ac607855df2a75cffc378be55e18aa7f829b6b3eab82` | ✅（唯一因修正變動的 240px） |
| `editorial.json` | `1d34da075fef21a5e1d959fd58841234990878827aebfaaafc89779c842dad6e` | ✅ |
| `card-data.json` | `a8c9511d3913ec161cfd45864aaec37d3d93dd3d8f19878ad5ee22ef870a1dc1` | ✅ |

### 修正判斷

三處「目前判斷」文案（`EP48-上週大小事開獎.html:189`、`card-data.json:164`、`editorial.json:74`）都已從「散熱不是全面轉弱，選股比追整個族群重要。」改成「這四檔走勢已分化，不能用奇鋐一檔代表整個族群。」——已對三檔逐一 grep 確認：新句三處完全一致，舊句（「散熱不是全面轉弱」）零殘留。新句主詞明確限定在「這四檔」，字面上不再對整個散熱產業下健康度判斷，R8 item 3 的唯一 blocker 已解除。

### 1080 / 240 結論

- 1080px（`04-review-3.png`）實看：`目前判斷` 欄「這四檔走勢已分化，不能用奇鋐一檔代表整個族群。」清楚可讀，無裁切、無碰撞；其餘四檔數字（健策 +11.12%、高力 −14.84%、雙鴻 −4.06%、奇鋐 −10.79%）與版面同 R8 判斷未變。
- 240px（`page4-240.png`）實看：headline 兩個關鍵數字（健策 11.12%、高力 14.84%）第一眼可辨識；`目前判斷` 行縮圖字級仍可讀出「這四檔走勢已分化，不能用奇鋐一檔代表整個族群」全句，未被裁切或糊字。

### 測試結果（已實跑，非引用舊結果）

```
node podcast/tools/check-weekly-taiwan-watch.mjs ep48 --slot fri --stage review
→ PASS: 每週事件圖卡 2 組／9 張與資料判讀綁定

node --test podcast/tools/lib/weekly-taiwan-watch.test.mjs podcast/tools/lib/weekly-taiwan-watch-visual-lock.test.mjs
→ tests 42, pass 42, fail 0
```

### 錄音邊界（carrier boundary，已揭露非待確認）

原 R8 item 3 之外，item 1 提到的「這段散熱族群比較內容未在錄音口述」的事實仍成立，但**不再視為待確認 blocker**：使用者本輪已明確指示「要順便講散熱族群，第四頁講太宏觀要縮小範圍」，這是本頁作為研究延伸的直接內容授權，不是 agent 自行加戲。release receipt 需依 brief 要求：

- 標記 `claim mode = semantic_adaptation_not_verbatim`（§4.2 既有規定，本頁沿用）。
- 明寫「本頁散熱族群比較內容未在 EP48 口播逐字出現，為使用者指示下的研究延伸」。
- 移除原聯準會紀要版第4頁遺留的 transcript anchor（若 release receipt 草稿仍引用 `ep48-逐字稿-標註版.md:259-344` 一類舊錨點，需在正式 release receipt 換成本頁自己的來源錨點：`research.md:87` 四檔數字 + `calendar.json` thermal-company-classification 分類來源）。
- 不得在任何公開文案或 receipt 宣稱「Podcast 說過這四檔比較」。

### 結論

R8 唯一 blocker 已用最小修正解除，其餘 8 項判斷（口徑、分類證據、封面一致性、禁詞、視覺、測試）在本次 targeted recheck 範圍外，維持 R8 原判斷不變。VERDICT 轉 PASS。發布前仍需按上段落實 release receipt 的 carrier boundary 揭露，非本頁 render 的阻擋條件。
