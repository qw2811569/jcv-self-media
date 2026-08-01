# EP41 Handoff Gate 回填（2026-07-29 · Claude 這一份）

> 依 `handoff-gate.md` 用法鐵律：B 區貼實際 console、C 區逐列寫結論、D 區每張圖實際 Read PNG 後寫一句。
> **這是三方裡 Claude 的那一份**（鐵律 7）。Codex R2 交鋒尚在跑，回來後補它那份；Qwen 那份見 `research-depth-audit-2026-07-29.md`（R1＋R2）。

## A. 讀過參考才動手

- [x] **集數驗算** — `grep -n '^| EP' ep-planning-checklist.md | tail -1` 取 §3 Ledger 尾列 = **EP40（7/24 五）** → 本集 EP41；`date -j -f %Y-%m-%d 2026-07-29 +%A` → **Wednesday**；`slot_type=wed`（奇數、節奏正常、無 exception）；`previous_published_episode=EP40`（`ep40/published-calls.json` `published_at=2026-07-26 01:32:30`）。`ep41/` 目錄先於開工存在，依 §-1(a) 只作衝突報告、不當集數來源。Ledger 本集列**已 append**。
  - ⚠ **踩到的坑**：Ledger 我在製作中途就 append，導致 `run-slot.mjs`（自己從 Ledger 尾列＋1 推集號）把後續重跑推成 **EP42／fri**，誤產一批 ep42 產物。已全數刪除（`find ep42 -type f -exec rm -f {} \;`，刪後 `find ep42 -type f | wc -l` = 0，目錄已移除）。**教訓：Ledger append 是收尾步驟，提早做會改變 runner 的集號推導。**
- [x] **讀上一集同型** — 上一集 EP40（`ep40/draft.md`，週五型）與上一個週三型 EP39（`ep39/draft.md`）全文讀過。對齊的原文 quote：
  - EP40 第一段行事曆：「重點全部擠在禮拜四，7 月 30 號那一天，六件事疊在一起」「日月光投控跟台達電同時開法說」→ 本集第二段 callback 日月光投控明天法說。
  - EP40 收尾：「我是奎叔，星期三見。」→ 本集開場承接。
  - EP39 週三型第二段格式：「先報池子。十檔名單先講清楚：是追蹤名單，不是持股，我沒有每檔都買。」→ 本集沿用該定位句，但**檔數改 9 檔**。
- [x] **讀 LOCK / spec 並 quote** —
  - `ep-planning-checklist.md §1`：「**本週＝完整交易週（上週五收盤 → 本週五收盤）**…子窗…**必須明確標日期範圍，禁止標成「本週」**」→ 本集是 3 日子窗，稿中一律講「七月二十四號禮拜五收盤，到七月二十九號禮拜三收盤，三個交易日」。
  - `ep-planning-checklist.md §-1(d)`：「週三型只准一句中場更新：可報新事實，但不得計分、下命中／失準結論」→ EP40 七筆 frozen calls 只報中場數字。
  - `voice-profile §13B`：「合規 disclaimer 整集講一次就夠（放收尾）」→ 全稿免責 1 次。
- [ ] **Notion / 貼文敘述** — 未做（本集尚未上架，錄完再對）。

## B. 機器檢查（實際 console）

```
$ node tools/ep-deliverables.check-all.mjs ep41 --slot wed
✅ 定義鎖定（不適用）              ← fri-only，未驗
✅ 計分母體（含反向集合驗）（不適用） ← fri-only，未驗
✅ issuance snapshot 指紋（不適用）  ← fri-only，未驗
✅ 契約覆蓋 exact equality（不適用） ← fri-only，未驗
✅ MA20 除權息還原 runtime 對帳（不適用） ← fri-only，未驗
✅ 交付物結構
✅ 名冊 × 卡面最後一頁雙向覆蓋
✅ 口播稿 lint
✅ 上架文案 lint
✅ 報酬口徑（除權息還原＋footer 實餵驗證）
✅ 普通股判定 parity（規則檔／兩邊等價／canary）
✅ 大盤 pack（廣度對帳／法人 identity／交叉驗）
✅ 持倉段簽核（不適用）             ← 機制 EP42 起生效，未驗
✅ 十檔股池新鮮度（30 天門檻／content_hash／event horizon）
✅ 族群榜（候選源／母體 code-set／領軍證據／斷言 parity）
✅ 卡面視覺 QA（尺寸／溢出／裁字／安全區／星期／字型）
✅ 視覺簽核（人眼 receipt 綁 PNG 指紋）
✅ 錄音綁定（不適用）               ← 尚無音檔，未驗
PASS: 18/18 關全過
```

⚠ **逐行讀的結論**：18 關裡 **6 關印「（不適用）」＝沒有驗過**（fri-only 五關＋持倉簽核）、1 關（錄音綁定）要錄完才驗。真正驗過的是 11 關。

```
$ node tools/lint-deliverable.mjs ep41/draft.md
PASS：0 項（profile=podcast·檔數 1·比喻表 33 詞）

$ node tools/lint-deliverable.mjs ep41/title-and-description.md      # 單檔跑
PASS：0 項（profile=podcast·檔數 1·比喻表 33 詞）

$ node tools/check-ep-return-basis.mjs --scan ep41/weekly-scorecard-2026-07-28-weekly-scan.json --footer "..."
✅ PASS — 個股報酬 basis、footer、候選源皆合規，可定案。

$ node tools/check-sector-board.mjs ep41 --market-pack ep41/market-pack.json
EP41｜窗 2026-07-29（single_day）｜候選源 official_full_market｜rows 1970 檔｜族群 47 個｜領軍 3 個
PASS: 候選源官方、母體雙層錨定、領軍證據充分、斷言與重算一致

$ node tools/check-tracking-universe.mjs
roster 9 檔，逐檔讀 event_horizon
⚠ reviewed_by 無簽章驗證：本 PASS 只證明「有人填了檢視紀錄且 hash 對得上」，不證明人類真的重新看過名單。
PASS: 十檔股池在門檻內且有版本身分

$ node tools/run-negative-fixtures.mjs
=== 33 通過｜0 失敗｜0 待建 gate ===
```

## C. 判斷類自審（逐列寫結論）

- [x] **講到原因不只現象** — 第一段的機制句：「殺權值通常是系統性的事，跌得快也止得快；殺中游二線通常是部位在拆，那個過程會拖比較久。這次是後者。」證據是同窗 台積電 −6.4 / 鴻海 −6.1 vs 南電 −20.8 / 創意 −19.0 / 景碩 −19.0。
- [x] **個股全名** — 全稿逐個唸過：台積電、日月光投控、聯一光電、緯創、緯穎、英業達、宏捷科、中美晶、環球晶、華南金、第一金、台灣虎航、和泰車。無「台積」「日月光」單獨出現（第三段權證處寫「日月光投控」）。
- [x] **封面吸睛** — 推薦標題把最狠的數字對比放前面：「台積電只跌 6.4%，指數跌 8.3%，多出來的誰在扛？」有個股名＋數字＋衝突。
- [x] **口氣不 AI** — 破折號 0；無讀心句（改用「打開看盤那一刻」式共同處境）；`§13.5B` 框架開場詞已被 lint 抓到一次（「先講清楚這份名單是什麼」）並改成「這份名單是什麼」。
- [x] **口徑正確** — 三個窗全稿分開標：交易週子窗 7/24→7/29（禁稱完整本週，稿中每次都唸完整日期）、對帳單窗 7/21→7/28（稿中明講「這張卡不含今天」）、開獎窗 7/27–7/31（不在本集）。報酬全部除權息還原。漲跌家數用 `ordinary_share`「股票」欄，方向占比分母 = 漲+跌+平。
- [x] **族群榜不偷換座標** — 第一段逐句掃過，無「池子裡／名單外」；無替任何族群預留週五席位。第二段末的光學線段落明寫「名單裡沒有這條」是描述事實、不是以名單當座標評價全市場，且未預告週五。
- [x] **台灣用語逐詞過** — 「跳電」「還有幾盞燈亮著」「電路先燒」「杯水車薪」「躲」逐個唸過，盤後直播講得出口。無大陸用語、無自造壓縮詞。
- [x] **比喻近親複核** — 本集主比喻＝**整條街跳電／還有幾盞燈亮著／電路先燒**。對 `voice §8` 已用過表逐項比：雨傘、和牛鐵板燒、米其林、夜市烤肉攤、陷阱卡、老師黑板、便當、颱風季、魚尾、牛肉麵、辦桌、班級平均、AI 街大地主、退潮、棒球牛棚、跨年煙火、捷運轉乘、拔河、止血測試、體溫計、速限表、慢指針、搶頭香、歌仔戲——**無 exact、無同場景近親**（最近的是「颱風季」但那是天氣世界觀，跳電是市電世界觀，且用途不同）。延伸僅 3 拍，未混世界。
  - ⚠ **回寫時機**：主比喻**尚未**寫進 §8 禁用表。實測寫進去會讓 `lint-deliverable` 立刻把本集自己的稿判成「舊比喻」（FAIL 2 項）。已在 §8 加註「錄完再回寫」。**待辦：錄音後補進禁用表。**

## D. 圖卡人眼（實際 Read PNG 後寫）

**`EP41-每週對帳單-2026-07-28.jpg`（已用眼睛看過原圖）**
9 檔逐列有代號／標籤／累計＋本週雙欄；頁首同時有「本週 07/21–07/28」與「截至 2026-07-28(Tue)」，窗不會被誤讀成含今天。營邦 3693 獨立一格、−18.30%、標「2026-07-27(Mon) 結算」且明寫「不混入 active 9 檔分母」。legend 寫「active 9 檔」，**全卡無「十檔」字樣**。footer 兩行未被裁切。
⚠ **要奎叔裁定**：緯創標「已下車」、技嘉／宏捷科／英業達標「持倉」，但今天第三段揭露的是**日月光投控的空方權證**，而日月光投控那列沒有任何標籤。卡上的「持倉／已下車依最新揭露狀態」若要涵蓋空方部位，標籤語彙不夠用（現有標籤預設是多方）。今天先不動卡，等你決定要不要加空方揭露標。

**`EP41-本週族群榜-2026-07-29.jpg`（已用眼睛看過原圖）**
11 列每列都有股名＋族群 tag，上櫃股有「櫃」標記（聯一光、先進光、寶雅、慶騰），橘／灰強弱分明。footer 標「收盤價 2026-07-24(Fri)→2026-07-29(Wed) · 資料 TWSE／TPEx」，窗誠實、上櫃真的在榜內。
⚠ **兩個要奎叔裁定的問題**：
1. 主標寫「**三個頭領軍**」，但這是加權 −8.3%、兩市 1,510 檔下跌、115 檔跌停的三天。「領軍」在 EP39 是用在補漲週，語意是「帶頭往上」；用在崩盤週會讓縮頭避險看起來像攻勢。稿裡我已改口徑講「三個大類還站得住」，但**卡面標題與稿不同調**。
2. footer 的「領軍主題：建材營造、通信網路、光電」列了**建材營造**，但卡上 11 列**沒有任何一檔建材營造代表股**（鼎固-KY、愛山林、櫻花建都不在榜列裡）。看卡的人查不到那個主題的證據。

## 尚未完成（誠實標示，不假裝已解）

- **Codex R2 交鋒未回**：Qwen R1 的 F3（指數交叉驗兩源同 hash＝拿同一份比自己）、F4（法人 6 列共用 1 個 raw_sha256）兩條 P1 **未修、未驗**，Qwen R2 明講「不背書」。本集大盤數字的 identity 全過、且已對官方源 live 重驗，但「雙源交叉驗」這層目前是裝飾。
- **F7**（`check-card-qa` 全形中文星期誤報）、**F8**（`market-pack.validation.overall` 自報 PASS 但 4 維 pending）未處理。
- **持倉段簽核機制** EP42 才生效；本集第三段數字來自奎叔口述，無機器來源。
- **Qwen R2 反駁 1**：`computeContentHash` 排除 `event_horizon` 之後，`exit_signals`（下車訊號）也在 hash 外 → 偷改下車訊號 gate 看不見。**未修**，建議下次把 `exit_signals` 加進 hash。
- **Qwen N3(2)**：規範檔（`voice-profile:69`、`ep-planning-checklist:76`、`production-guideline:147`、`card-format-system` 多處）仍寫死「10 檔／十檔」，任何 agent 讀規範都會漂回去。本集稿與卡靠人眼擋住，**規範未改**。

## 本集三方簽字狀態

| 方 | 狀態 |
| --- | --- |
| Qwen | R1 PARTIAL ＋ R2 PARTIAL（`research-depth-audit-2026-07-29.md`）。R2 主發現「投信官方修訂」已由 Claude live 重驗確認並重凍，稿與 research 已更新。 |
| Codex | R1 已交（7689 根因＋taxonomy 修法＋research §1–§8）。**R2 交鋒進行中，未簽字。** |
| Claude | 本表。**不代簽另外兩方**（鐵律 12）。 |

---

## 補記（2026-07-29 晚 · 用戶看卡後追問 → 又抓出三個錯）

用戶問了兩件事：卡上的 `canonical rows` 看不懂；領軍的族群跟榜上前三名有沒有關係。兩題都是真問題，追下去又挖出我稿裡三個錯。

### 已修

1. **`canonical rows` 內部術語漏到卡面** → 改白話「排名只看全市場普通股，先扣掉成交量太小的，再依這段期間的漲跌排。」（`gen-sector-card.mjs`）
2. **卡上看不到建材營造代表股**（原 D 區標的問題 2）→ footer 改成每個大類都附它最前面那一檔＋名次：`還站得住的大類：建材營造（愛山林 第 13）、通信網路（東典光電 第 8）、光電（聯一光 第 1）`。
3. **卡主標「三個頭領軍」語意超過證據**（原 D 區問題 1，Codex R2 risk 也點名）→ 用戶定「還站得住比較好」。claim 用詞改成「本週全市場三個大類還站得住」（`collect-sector-board.mjs`），同批把 `check-sector-board.mjs` 的數量詞 regex 從 `個頭` 擴成 `個(?:頭|大類)`，**換講法沒有把 parity 這條關掉**。
4. **鼎固-KY 被我誤當定調證據** → 它 +23.49% 是全市場第 3，但成交值 4,300 萬**沒過 5,000 萬流動性門檻**，不在正式榜也不算進建材營造的領軍證據。根因是我引了 `research §5.2` 的 TOP40（未過門檻榜），與卡面口徑不同源。draft 第一段、短影音 #1、上架文案、Ledger 四處已換成過門檻的愛山林／櫻花建／華建。
5. **憑股名猜業務** → 我原稿寫「聯一光電做的是發光二極體、光鼎是網通儀器」；Codex R2 反駁說反了。我去抓 `t187ap03_L` 與 TPEx 對應表，**「主要經營業務」欄是空的**，兩邊都無法從官方資料證實。處置：**全部業務斷言移除**，改成「七檔同一個官方產業代號，官方分類是抽屜不是產業鏈證據，驗法是 8/10 月營收有幾檔一起跳」。這比我跟 Codex 任一版都誠實。
6. **「錢躲進資產營建」是把相對強弱講成資金流向**（Codex R2 risk 3）→ 收斂成「跌最重的都在 AI 鏈上，還站著的都不在。相對強弱看得到，資金流向沒有資料證明，不講。」短影音 #1 標題同步改成「一天一百一十五檔跌停，還站著的是誰」。

### 重跑結果

```
$ node tools/check-sector-board.mjs ep41/sector-board.draft.json --market-pack ep41/market-pack.json
PASS: 候選源官方、母體雙層錨定、領軍證據充分、斷言與重算一致
$ node tools/promote-draft.mjs ep41 sector-board   → PROMOTED
$ node tools/gen-sector-card.mjs --episode ep41    → 重 render
$ node tools/lint-deliverable.mjs ep41/EP41-本週族群榜-2026-07-29.html --profile card
PASS：0 項
$ node tools/check-card-qa.mjs ep41                → PASS: 所有卡面通過視覺 QA
$ node tools/check-card-source-alignment.mjs ep41 --record  → RECORDED（重 render 讓舊 receipt 失效，已重錄）
$ node tools/check-visual-signoff.mjs ep41 --sign Claude    → SIGNED（重簽，note 寫了新卡看到什麼）
$ node tools/lint-deliverable.mjs ep41/draft.md             → PASS：0 項
$ node tools/ep-deliverables.check-all.mjs ep41 --slot wed  → PASS: 18/18 關全過
$ node tools/run-negative-fixtures.mjs                      → 34 通過｜0 失敗｜0 待建 gate
```

### 這一輪的教訓（值得升級）

**同一份資料有兩張榜、口徑不同，我引錯了那張。** `research §5.2 TOP40` 是**未過流動性門檻**的全市場榜，卡面與領軍判定用的是**過門檻後的 735 檔**。兩張榜前幾名不一樣（鼎固-KY、隆銘綠能、博晟生醫都在前者不在後者）。稿引 research 時沒有標明是哪一張，就會把低量小股講成定調證據。
→ 建議 research 的 TOP40 表加一欄 `eligible`，或直接分成兩張表並各自標題註明門檻，否則下一集還會犯。

**Codex R2 反駁我的三點，兩點我接受、一點兩邊都沒證據。** 接受：hash 重錨的判準、「資金流向」超出資料。兩邊都沒證據：聯一光／光鼎的業務，官方欄位是空的，所以誰都不該斷言 —— 這種時候正確答案是**兩邊的版本都不寫**，不是採信比較有把握的那個。
