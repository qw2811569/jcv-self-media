# EP50「下週族群風向」caption hostile review

REVIEWER: Claude
REVIEWED_AT: 2026-08-31
TARGET: `docs/self-media/podcast/ep50/下週族群風向/caption.md`（363 bytes，4 段）
SCOPE: 唯讀複審。未改 caption／卡／音檔／其他 review／Notion／任何 tool。本檔為唯一新增檔。

## 受審 caption 全文（逐行編號，供下文引用）

```
L1  # EP50 下週族群風向｜貼文文案
L2  （空行）
L3  這張四象限榜和節目裡的 ABF 主線分開開獎，不互相背書。
L4  （空行）
L5  值得埋伏：旺矽。已發動、別追高：精材、玉晶光。雙賣風險：大中、沛亨。法人分歧：穎崴、信驊。
L6  （空行）
L7  觀察週是 2026-08-31(Mon)–2026-09-04(Fri)，EP52 逐檔開獎。
L8  （空行）
L9  觀念分享，非投資建議。
```

---

## 項目 1 · 七檔姓名、角色、日期與 current 卡 exact 一致 → **BLOCK**

### 1a. 七檔姓名 — PASS

caption L5 的七個名字與卡三／卡四逐一比對，全中、無錯字、無多餘、無遺漏：

| caption | 卡三（籌碼表 `nature` 欄） | 卡四（`q-name`） | card-data.json |
| --- | --- | --- | --- |
| 旺矽 | `EP50-下週族群風向.html:85` 旺矽 6223 | ✅ | `matrix[0]` 6223 |
| 精材 | `:86` 附近 精材 3374 | ✅ | `matrix[1]` 3374 |
| 玉晶光 | 玉晶光 3406 | ✅ | `matrix[2]` 3406 |
| 大中 | `:86` 大中 6435 | ✅ | `matrix[3]` 6435 |
| 沛亨 | `:87` 沛亨 6291 | ✅ | `matrix[4]` 6291 |
| 穎崴 | `:88` 穎崴 6515 | ✅ | `matrix[5]` 6515 |
| 信驊 | `:89` 信驊 5274 | ✅ | `matrix[6]` 5274 |

象限分配也一致：① 1 檔 · ② 2 檔 · ③ 2 檔 · ④ 2 檔，對上卡三小字 `:79`「① 1 檔・② 2 檔・③ 2 檔・④ 2 檔」與 card-data `hybrid_selection_authority`（q1=[6223]、q2=[3374,3406]、q3=[6435,6291]、q4=[6515,5274]）。

### 1b. 日期 — PASS

- caption L7「2026-08-31(Mon)–2026-09-04(Fri)」對上卡面 `:40` 與 `:79` 的 `data-period-start="2026-08-31" data-period-end="2026-09-04"`，**字串完全相同**。
- 星期戳記獨立驗過，不採信卡上 render 結果：`python3 -c "datetime.date.fromisoformat('2026-08-31').strftime('%a')"` → `Mon`；`2026-09-04` → `Fri`。與卡面 `stamp()` 產生的格式（`YYYY-MM-DD(Ddd)`）同型。
- caption L7「EP52 逐檔開獎」對上卡四 `EP52 逐檔開獎`，exact。
- card-data `dates.prediction_start/prediction_end` = 2026-08-31 / 2026-09-04，三方一致。

### 1c. 角色標籤 — **BLOCK**

caption 用了兩套不同的卡面詞彙，其中一個詞**整份輪播上不存在**。

grep 實測（`EP50-下週族群風向.html` 與 `card-data.json` 各自計數）：

```
值得埋伏     html=1 data=0     ← 卡四 :103 <h3>值得埋伏</h3>
已發動      html=5 data=4
追高別上     html=3 data=2     ← 卡四 :107 <h3>已發動 · 追高別上</h3>
別追高      html=0 data=0     ← ❌ 卡上與資料層都不存在
雙賣風險     html=2 data=2     ← 卡三 :86,:87 <td class="nature">③ 雙賣風險
法人分歧     html=2 data=2     ← 卡三 :88,:89 <td class="nature">④ 法人分歧
```

問題有兩層：

1. **`別追高` 不是卡面上的任何字串**。卡四寫的是「已發動 · 追高別上」。語意等價，但這一項的驗收標準是 exact 一致，`別追高` 是改寫，不是引用。0 命中是可反證事實，不是判斷。
2. **取詞來源不一致**：① 取卡四 slot 標題（`值得埋伏`）、② 取卡四 slot 標題的改寫、③④ 取卡三 `nature` 欄（`雙賣風險`／`法人分歧`，這兩個詞在卡四是「雙賣，流出要避」「看戲別當佈局」）。同一句話裡混三種來源，讀者拿 caption 去對卡會對不起來。

**修法（最小改動，仍不由我執行）**：L5 的 `已發動、別追高` → `已發動 · 追高別上`。改完四個標籤全部在輪播上找得到 verbatim（①④ 來源仍混，但不再有 0 命中的字）。若要來源也統一，另一個選項是四格全用卡三 `nature` 欄：`埋伏股／已發動／雙賣風險／法人分歧`。

---

## 項目 2 · 兩本帳是否真的拆開、沒有再暗示 ABF 是七檔來源 → **PASS**

### 拆帳事實核對

兩條 lane 在資料層是分開的，不是文案上的說法：

| | 節目 ABF 主線 | 這張四象限榜 |
| --- | --- | --- |
| 權威檔 | `public-issuance.json` | `card-data.json` |
| lane | `policy.lane = thesis_led_editorial` | `hybrid_selection_authority.q1.lane = research_mainline`、`q2_q4.lane = formal_scanner` |
| policy 版本 | `thesis-led-public-issuance / v1-2026-08-29` | `research-mainline-shadow-v1` + `selection-finalization.json` |
| 標的 | 欣興 3037（唯一 `is_recommendation:true`）＋比較尺 8046／3189／3081 | 6223／3374／3406／6435／6291／6515／5274 |
| 交集 | **零**。`peer_set` = [3037, 8046, 3189, 3081]，七檔一檔都不在裡面；反之七檔清單也不含 3037/8046/3189/3081。 |

`recording-binding.json` 的 `out_of_scope` 明寫 `下週族群風向` 加 reason「錄後追加素材，音檔未逐檔背書」。caption L3 講的「不互相背書」與這份綁定紀錄一致，是可查證的口徑陳述，不是文案修辭。

### 有沒有再暗示 ABF 是七檔來源

- 卡面 grep `ABF` → **0 次**。四張卡完全沒提 ABF，所以卡本身不會造成誤連。
- caption L3 是**明文否定**連結（「分開開獎，不互相背書」），沒有任何「延伸／同一批／從 ABF 挑出來」之類的措辭。
- L5 七檔的理由欄位一律空白，沒有把 ABF 的 thesis 拿來當七檔的敘事支撐。

判定 PASS。

### 殘留風險（不構成 BLOCK，但要記錄）

**R-1｜兩本帳都長成「四象限」，象限 1 都是埋伏位。** `public-issuance.json` 的 `card_projection` 給 ABF 那條線也配了 `display_quadrant` 1–4（欣興=1「接棒候選」、南電=2、景碩=3、聯亞=4）。也就是說 EP50 對外會出現兩個「象限 1 的埋伏標的」：欣興（ABF 線、`scored:true`、`is_recommendation:true`）與旺矽（這張卡、`scored:false`）。caption L3 是目前唯一擋住這個混淆的句子，它一旦在轉貼中被截掉（IG 描述常被摺疊），兩個埋伏位就沒有任何區隔線索了。建議把 L3 保持在第一行（現況已是），不要移到文末。

**R-2｜內部命名撞名。** card-data 把 Q1 的 lane 叫 `research_mainline`，而 caption 把 ABF 那條叫「主線」。對外沒差（讀者看不到 lane 名），但**內部審查者**很容易把 `research_mainline` 讀成「ABF 主線」，進而誤判 L3 說謊。上面的表已經用 policy 版本與標的交集證明兩者不同。這條記在這裡，讓下一輪 reviewer 不用再重查一次。

---

## 項目 3 · 是否洩漏內部選股門檻、評分、最多席次、現金席或策略資產 → **PASS**

逐項比對「資料層有、caption 有沒有印」：

| 內部資產（來源） | 值 | caption 是否出現 |
| --- | --- | --- |
| Q1 席次上限 `q1.capacity` | 2 | ❌ 未出現 |
| 現金席 `q1.cash_slots` | 1 | ❌ 未出現 |
| Q2 進場規則 ID `q2_entry_rule_id` | `q2_new_raw_weekly_return_gt_20` | ❌ 未出現（+20% 這個門檻數字也沒出現） |
| contract 版本 | `research-q1-scanner-q234-v2` | ❌ 未出現 |
| policy 版本／路徑 | `research-mainline-shadow-v1`、`data/strategy-evaluation/...` | ❌ 未出現 |
| 命中率／基準命中率 | 50.0% / 42.9% | ❌ 未出現 |
| 錄後改尺揭露 | `post_result_ruling_disclosure` | ❌ 未出現 |
| 全部 sha256 / `generated_from` | 11 組 hash | ❌ 未出現 |
| 母體數 `population_count` / `scored_denominator` | 7 / 6 | ❌ 未出現 |
| 個股外資投信張數 | 卡三有印 | ❌ caption 未複述 |

caption 只印了：象限名、七個股名、觀察窗、開獎集數、disclaimer。無一是內部門檻或策略資產。

**唯一需要判斷的一項**：L3 揭露了「存在兩條分開開獎的線」。這是結構性揭露，不是門檻或評分，且是 `recording-binding.json` 的 `out_of_scope` 所要求的誠實交代（音檔沒背書就必須說）。依 `voice-profile-奎叔.md` §13B，口徑屬於「可驗事實」而非作者保險句，可留。判定不算洩漏。

另外注意：`voice-profile` §13.5G 禁止在卡面／稿裡解釋**判定機制本身**（用戶原話「大家只在意結果，別老是解釋過程」）。L3 講的是「分成兩本帳」這個**結論**，沒有講尺怎麼算、哪版契約覆蓋哪版，落在 §13.5G 的「規則的結論可以講」那一側。踩線但不越線。

---

## 項目 4 · 口語、可直接貼文、無自保話術、disclaimer 只留一次 → **BLOCK**

### 4a. disclaimer 次數 — PASS

`觀念分享，非投資建議` 出現 **1 次**（L9，收尾）。符合 `voice-profile` §13B「合規 disclaimer 整集只在收尾一次」。與卡面 footer「觀念分享 · 非投資建議」同義，caption 用逗號是散文格式，正確。

### 4b. 自保話術 — PASS

逐條掃 §13B 禁語族：無「我不知道／查不到／公開資料沒有答案／沒有公開資料可以核對／怕被誤解／不是叫你買／不是叫你跟／做參考就好」。無「打個折看」「別跟」類防衛句。

`不互相背書` 曾一度可疑，判定**不是**自保話術：它陳述的是兩條 issuance lane 的事實關係（有 `recording-binding.json:out_of_scope` 背書），不是作者對自己判斷力的免責。§13B 明文保留「對判斷必要的日期／期間／口徑」。

### 4c. 標點與 AI 文案病 — PASS

- 破折號 `——`：0 次（§13A ✅）。
- 否定式開頭（§13.5E）：四段開頭分別為「這張…」「值得埋伏…」「觀察週是…」「觀念分享…」，無否定句起手 ✅。
- 說教收束句（§13.5A）：無「一次看懂／拆成一張地圖」類 ✅。
- 框架開場詞（§13.5B）：無「醜話講在前面／先講清楚／一句話版本」✅。
- 疊格言（§13.5C）：無連排 aphorism ✅。
- 自我表態句（§13.5F）：無「失準直接認，不遮」類宣告誠實的句子 ✅。
- 個股全名（§9.1）：七檔皆用慣用全名，無自行縮寫 ✅。

L5 的四段冒號並列在形式上接近 §13.5D「工整對仗」，但那條針對的是 AI 偏好的雙句格言式對仗（「量看大不大，短看當沖率」），四象限清單是資料結構不是修辭，判定不誤殺。

### 4d. 「可直接貼文」— **BLOCK**

兩個問題讓這份檔案不能整份複製貼出：

**B-1｜L1 標題含內部 slug，且與公開系列名衝突。**
`card-format-system.md:122` 定：「公開系列名自 EP48 起統一為『下週族群表態』；歷史與內部 artifact slug 仍用『下週族群風向』」。卡面頂列 `:38` 印的是「韭菜之聲 EP.50 · 下週族群表態」。caption L1 卻寫「EP50 下週族群風向｜貼文文案」——**公開文案裡用了被規定只留給內部 artifact 的 slug**，等於卡面說「表態」、貼文標題說「風向」，同一則貼文兩個系列名。

同一行的「貼文文案」是製作流程標籤，屬 `CARD-COPY-06`（禁內部 token）要防的那一類詞。

這份檔案沒有任何分隔線或註記標出「L1 是檔名不是貼文內容」，操作者整份 copy 就會把兩個內部詞一起發出去。

**修法**：L1 改為 `# EP50 下週族群表態｜貼文文案`（系列名對齊卡面），並在 L1 下方加一行 `<!-- 以下為貼文本體，L1 不發布 -->` 之類的邊界標記；或把本體移進 fenced block。我不執行，交還 caption owner。

**B-2｜`大中` 在同一輪播裡是兩個東西，caption 沒有代號可以消歧。**

grep `EP50-下週族群風向.html` 的 `大中` → 4 次，兩種語意各半：

```
:53  <span class="n big" data-score="big">1</span><span class="t">大中</span>   ← 判定等級「大中」（開獎計分格）
:64  <td>萬海 2615 ...</td>... <span class="pill p-big">大中</span>              ← 萬海的判定＝大中
:86  <td>大中 6435<span class="sub">半導體・上櫃</span></td>                     ← 個股 大中(6435)
     <span class="q-name">大中</span>                                          ← 卡四 個股 大中(6435)
```

卡上不會誤讀，因為個股那兩處都貼著代號 6435，判定那兩處在計分區。但 **caption L5 一個代號都沒印**，而且 L3 才剛出現「開獎」兩個字。讀者在「…分開開獎…／…雙賣風險：大中…」的語境下，把「大中」讀成判定等級是合理誤讀。

這不是理論風險：這張輪播的卡二就在同一次滑動裡印了「1 大中」的計分格。

**修法建議**：L5 給大中補代號 `大中 6435`，或七檔全部補代號（與卡三卡四一致，且順帶解 1c 的對照困難）。

---

## 逐項結論

| # | 項目 | 判定 |
| --- | --- | --- |
| 1 | 七檔姓名／角色／日期與 current 卡 exact 一致 | **BLOCK**（姓名 PASS、日期 PASS、角色 `別追高` 卡上 0 命中） |
| 2 | ABF 主線與四象限榜拆成兩本帳、未暗示同源 | PASS（附風險 R-1、R-2） |
| 3 | 未洩漏門檻／評分／席次／現金席／策略資產 | PASS |
| 4 | 口語、可直接貼文、無自保話術、disclaimer 一次 | **BLOCK**（4a/4b/4c PASS；4d 的 B-1 內部 slug、B-2 大中歧義） |

## 待修清單（依嚴重度排序，皆不由本 reviewer 執行）

1. **B-1**（發布事故級）L1「下週族群風向｜貼文文案」→ 公開系列名「下週族群表態」，並標出貼文本體邊界。整份複製即外洩內部 slug 與流程詞。
2. **1c**（gate 級）L5「已發動、別追高」→「已發動 · 追高別上」。現況該詞在 HTML 與 card-data 皆 0 命中。
3. **B-2**（讀者誤讀級）L5 七檔補代號，至少「大中 6435」必補。同一輪播卡二印著判定等級「大中」。
4. R-1（版位）L3 維持在第一行，勿下移；它是兩個「象限 1 埋伏位」之間唯一的區隔線索。

## 誠實邊界

- 本次只讀 brief 指定的七個檔案。`research-mainline-shadow-issuance.json`、`selection-finalization.json`、ep50 的 decision 檔、逐字稿與音檔**未讀**，因此項目 2 的拆帳結論是**從 `public-issuance.json` 與 `card-data.json` 兩份權威檔的 lane 名、policy 版本與標的交集推出**的，不是從 issuance 原始檔逐筆核對；若要 issuance-level 的證明，需要另一輪授權讀 `research-mainline-shadow-issuance.json`。
- 「七檔姓名／日期」的比對是對 `EP50-下週族群風向.html`（current 卡的 HTML 源）與 `card-data.json` 做的，**未開四張 PNG 用眼睛看**。若 render 與 HTML 有漂移，本結論不涵蓋。這是本輪的已知覆蓋洞。
- 星期戳記（Mon/Fri）由 `python3 datetime` 獨立算出，未採信卡面 JS 的 render 結果，也未手算 epoch。
- 未修改任何檔案。本檔為本輪唯一新增檔。
