# EP50「下週族群風向」caption — R2 delta review

REVIEWER: Claude
REVIEWED_AT: 2026-08-31
TARGET: `docs/self-media/podcast/ep50/下週族群風向/caption.md`（413 bytes，7 行／4 段）
PRIOR: `docs/self-media/podcast/ep50/reviews/claude-caption-review.md`（判 BLOCK）
SCOPE: 唯讀複審。只讀 brief 指定的 4 個檔案。未改 caption／卡／card-data／前一輪 review／任何 tool。本檔為本輪唯一新增檔。

## 受審 caption 全文（逐行編號）

```
L1  節目裡的 ABF 是產業主線；這張四象限榜是另一份名單，兩邊分開驗收、各算各的成績。
L2  （空行）
L3  值得埋伏：旺矽 6223。已發動・追高別上：精材 3374、玉晶光 3406。雙賣，流出要避：大中 6435、沛亨 6291。看戲別當佈局：穎崴 6515、信驊 5274。
L4  （空行）
L5  觀察週是 2026-08-31(Mon)–2026-09-04(Fri)，EP52 逐檔開獎。
L6  （空行）
L7  觀念分享，非投資建議。
```

檔案結構：無 markdown heading、無 HTML 註解、無 fenced block、無 `TODO`／`draft`。整份 7 行皆為貼文本體，尾端 1 個 newline。

---

## 前一輪三個 BLOCK 的關閉驗證

| 前輪編號 | 待修內容 | 本輪實測 | 判定 |
| --- | --- | --- | --- |
| B-1 | L1 內部 heading「# EP50 下週族群風向｜貼文文案」含內部 slug + 流程詞 | `下週族群風向` 在 caption 出現 **0** 次、`貼文文案` **0** 次、`#` **0** 次。整份無標題行。 | **CLOSED** |
| 1c | `已發動、別追高` 在 html／card-data 皆 0 命中，且四個標籤混三種來源 | 四個標籤全部改取卡四 `<h3>` slot 標題，來源統一。內容見下方項目 2。 | **CLOSED（語意層）**，殘一個 glyph 級 nit |
| B-2 | 七檔無代號，`大中` 與卡二判定等級「大中」同形歧義 | 七檔全數補上代號，`大中 6435` 代號緊貼名字。caption 內 4 位數 token = `{3374,3406,5274,6223,6291,6435,6515}`，與 `card-data.matrix` 完全相同，無多無缺。 | **CLOSED** |

三項都真的修了，不是文案上宣稱修了。

---

## 項目 1 · 七檔姓名＋代號 exact → **PASS**

對 `card-data.json` 的 `matrix[]`（權威）與 `EP50-下週族群風向.html` 卡三 `<td>`／卡四 `q-name`+`q-code` 三邊比對。程式化比對：把 `f"{name} {code}"` 逐筆丟進 caption 做子字串命中。

```
旺矽 6223      in caption: True
精材 3374      in caption: True
玉晶光 3406    in caption: True
大中 6435      in caption: True
沛亨 6291      in caption: True
穎崴 6515      in caption: True
信驊 5274      in caption: True
all pairs exact: True
```

- **姓名格式**：caption 用「名 + 半形空格 + 代號」，與卡三 `<td>旺矽 6223<span class="sub">…` 及卡四 `<span class="q-name">旺矽</span> <span class="q-code">6223</span>` 的視覺呈現一致（皆為名、空格、代號）。
- **無多餘標的**：caption 的 4 位數 token 集合（排除 `2026`）減去 matrix 代號集合 = 空集合。
- **象限歸屬與排序**：caption 的四組分別是 q1=[6223]、q2=[3374,3406]、q3=[6435,6291]、q4=[6515,5274]，逐一對上 `matrix[].quadrant`、`hybrid_selection_authority.q2_q4.stock_ids_by_quadrant`、以及卡四 DOM 的 `data-stock-code` 出現順序。組內順序也一致（精材在玉晶光前、大中在沛亨前、穎崴在信驊前）。

---

## 項目 2 · 四種 public role exact → **PASS（附 1 個 glyph 級 nit）**

卡四四個 `<h3>` 逐字取出，直接對 caption 做 verbatim 命中測試：

```
'值得埋伏'          in caption: True
'已發動 · 追高別上'  in caption: False   ← 唯一不 exact
'雙賣，流出要避'     in caption: True
'看戲別當佈局'       in caption: True
```

四個標籤**來源已統一**（全部取卡四 `<h3>`），前一輪「①取卡四／②取改寫／③④取卡三 `nature` 欄」的混源問題消失。前一輪 0 命中的 `別追高` 已不存在。

### 殘留 nit — N-1｜②的連接符號不是卡面那顆點

caption 寫 `已發動・追高別上`：`・`＝U+30FB（片假名中點），**且左右無空格**。
卡四 `:107` 寫 `已發動 · 追高別上`：`·`＝U+00B7（middle dot），**左右各一個半形空格**。

可反證計數：

```
grep -c '已發動・追高別上'   html=0  card-data=0
grep -c '已發動 · 追高別上'  html=3  card-data=2
```

**我判這一項不 BLOCK，理由要寫清楚，因為它跟上一輪的 `別追高` 看起來像同一類，實際不是：**

1. **用詞本身是 exact 的**。`已發動`（html=5）與 `追高別上`（html=3）兩個詞都在卡上 verbatim 存在。上一輪 BLOCK 的 `別追高` 是**改寫過的詞**，卡上與資料層都不存在這三個字的組合，那是語意層缺陷；這一輪剩下的只是把兩個 verbatim 的詞接起來的那顆點。
2. **這顆點在 source 本身就沒有 canonical 值**。同一份 `EP50-下週族群風向.html` 內 U+00B7 出現 21 次、U+30FB 出現 10 次（例：卡三 `半導體・上櫃`、`① 1 檔・② 2 檔` 用的是 U+30FB）。卡面自己混用兩種點，所以不存在「唯一正確的連接符」可以 exact 對。card-data.json 則只有 U+00B7（5 次）。
3. **對讀者零後果**。字面意思、詞序、標的歸屬完全相同，不產生誤讀，也不改變任何 claim。

**建議（非 BLOCK，一個字元的事）**：把 `已發動・追高別上` 換成 `已發動 · 追高別上`，四個標籤就全部 byte-exact 可 grep。若要反過來統一成 U+30FB，則要連卡四 `<h3>` 一起改，那是動卡，超出本輪授權。

**這條的已知覆蓋洞**：我沒有授權讀 repo 內的 `check:*` gate 腳本，因此**無法確認是否存在一支 caption↔卡面 exact 字串比對的 gate**。若存在，這顆 U+30FB 會讓它變紅。這是「我判不 BLOCK」的唯一風險敞口，明講在此。

---

## 項目 3 · 日期 → **PASS**

caption L5 的日期字串與卡面 render 結果**逐字元相同**，包含分隔線的碼位：

- caption：`2026-08-31(Mon)–2026-09-04(Fri)`，分隔線為 `–` U+2013。
- 卡面 `:79` / `:40` 的 `data-period-start="2026-08-31" data-period-end="2026-09-04"`，經 `:132` 的 `stamp(start) + '–' + stamp(end)` render，`stamp = dateStr + '(' + weekday + ')'`，分隔線同樣是 U+2013（`:132` 字面）。字串同型同值。
- `card-data.json` 的 `dates.prediction_start` / `prediction_end` = `2026-08-31` / `2026-09-04`，第三方一致。
- **星期戳記獨立驗算，不採信卡上 JS 的 render 輸出、也未手算 epoch**：`python3 -c "datetime.date.fromisoformat('2026-08-31').strftime('%a')"` → `Mon`；`2026-09-04` → `Fri`。與 caption 印的 `(Mon)` `(Fri)` 相符。
- `EP52 逐檔開獎` 對上卡四 `:100` 的 `｜EP52 逐檔開獎。`，exact。

caption 沒有印任何其他日期（`issued_at` 2026-08-28、`price_start` 2026-08-21、`actual_start` 2026-08-24 皆未出現），沒有把回顧窗誤植成預測窗。

---

## 項目 4 · 兩本帳是否真的拆開 → **PASS（附 2 條殘留風險）**

前一輪的 `不互相背書` 改成正面說法：`兩邊分開驗收、各算各的成績`。

### 4a. 拆帳在資料層仍站得住（本輪可查證的部分）

本輪只授權讀 4 個檔案，`public-issuance.json` 不在內，所以我**改用卡側的零交集當本輪的獨立證據**，而不是引用上一輪的結論當已知：

```
token     html  card-data  caption
3037         0          0        0
欣興         0          0        0
8046         0          0        0
南電         0          0        0
3189         0          0        0
景碩         0          0        0
3081         0          0        0
聯亞         0          0        0
ABF          0          0        1
載板         0          0        0
matrix codes ∩ ABF peer set = set()
```

也就是：四張卡與 card-data **完全不含 ABF 這條線的任何標的與任何字樣**，七檔代號與 ABF peer set 交集為空。caption 是唯一提到 ABF 的地方，而它提 ABF 的那一句正是用來劃界的。這與 caption L1 的說法一致。

`card-data.q4_disclosure.historical_record` 顯示這條卡線有自己的成績單（published 12、opened 12、hit 8、miss 3、tie 1、pending 0，join_key = `call_id`，來源是 ep38/40/42/44/46/48 的 `published-calls.json` + `verdicts.computed.json`）。所以 L1 的「各算各的成績」不是修辭，是這條 lane 真的有獨立帳本。

### 4b. 「各算各的成績」有沒有超賣

我特別查了一個看起來像矛盾的地方：`matrix[]` 七檔全部 `scored: false`，但 caption 說會「開獎」「算成績」。**不是矛盾**——`card-data.score` 那一整塊是 EP48 舊 call 的**回顧計分**（`population_count` 7、`scored_denominator` 6、EP48 的 9910／1815 等），`scored:false` 指的是這七檔不屬於本集回顧的計分母體，因為它們是**下週的新 call**，依卡四 `:100` 在 EP52 才開。caption 的「EP52 逐檔開獎」與卡四同字，沒有超前宣稱。

### 4c. 有沒有再暗示 ABF 是七檔來源

- L1 用分號把兩件事切開，`另一份名單` 是明文的「不同來源」宣告。
- L3 七檔一律只有「象限名：股名 代號」，沒有任何理由欄，沒有把 ABF 的 thesis 拿來當七檔的敘事支撐。
- 卡面本身 `ABF` 0 次，讀者不會從卡上生出連結。

判定 PASS。

### 殘留風險

**R-1｜正面說法比原句弱，但仍足夠（carry-forward，嚴重度未升）。**
原句 `不互相背書` 是**明文否定**；新句 `另一份名單` + `各算各的成績` 是**對比式肯定**。對比式肯定要靠讀者把「另一份」讀出排他性。敵意讀法：`節目裡的 ABF 是產業主線` 的謂語沒有作用域標記，硬要讀成「ABF 是（連這份名單在內的）產業主線」在語法上讀得通。擋住這個讀法的是後半句的 `另一份`＋`兩邊`，我判斷足夠，但它比原句少一層保險。

實務含意跟上一輪一樣：**L1 必須留在第一行**（現況已是）。EP50 對外會同時存在兩個「埋伏位」——ABF 線的欣興與這張卡的旺矽 6223——L1 是唯一的區隔線索。IG 描述被摺疊時第一行是唯一必然可見的行，所以位置不能動。

**R-2｜內部命名撞名，本輪變得更刺眼（不影響對外，寫給下一位 reviewer）。**
`card-data.hybrid_selection_authority.q1.lane` 的字面值是 `research_mainline`（「主線」），而 caption L1 把 **ABF 那條**叫「產業主線」。上一輪就記過這條；這一輪 caption 直接把「主線」二字寫進公開文案，內部審查者更容易把 `research_mainline`（旺矽 6223 所在的 lane）誤讀成「ABF 主線」，進而誤判 L1 說謊。
澄清一次，省下次重查：`research_mainline` 是這張卡 q1 的 lane 名，`issuance_ref` 指 `ep50/research-mainline-shadow-issuance.json`，成員只有 6223；ABF 那條不在 card-data 裡，卡側零字樣。兩者只是中文譯名撞車。lane 名不對外，讀者看不到，**不構成對外風險**。

---

## 項目 5 · 是否洩漏策略資產 → **PASS**

逐項對「card-data 有、caption 有沒有印」做字面命中測試，全部 clean：

| 內部資產（card-data 路徑） | 值 | caption |
| --- | --- | --- |
| `hybrid_selection_authority.q1.capacity` | 2 | 未出現 |
| `hybrid_selection_authority.q1.cash_slots` | 1 | 未出現 |
| `contract_version` | `research-q1-scanner-q234-v2` | 未出現 |
| `q1.policy_ref.version` | `research-mainline-shadow-v1` | 未出現 |
| lane 名 | `research_mainline` / `formal_scanner` | 未出現 |
| policy 路徑 | `data/strategy-evaluation/…` | 未出現 |
| issuance／finalization 檔名 | `research-mainline-shadow-issuance` / `selection-finalization` | 未出現 |
| `generated_from` 的 sha256 | 11 組 | 11 組逐一比對，**皆未出現** |
| `score.hit_rate_pct` / `baseline_hit_rate_pct` | 50 / 42.9 | 未出現 |
| `score.population_count` / `scored_denominator` | 7 / 6 | 未出現 |
| `post_result_ruling_disclosure`（錄後改尺全文，含「贏大盤逾 2 個百分點」「5%–10% 平手」「42.9%→50.0%」） | — | 未出現 |
| `q4_disclosure.historical_record`（12 筆／8 中／3 失準） | — | 未出現（卡四 `:118` 有印，caption 未複述） |
| `copy_bindings.cover_kicker` | 36.1 | 未出現 |
| 個股外資／投信張數、週報酬 % | 卡三有印 | 未出現 |

caption 出現的數字只有：七個股票代號、`2026-08-31`、`2026-09-04`、`EP52`。零門檻、零評分、零席次、零現金席、零 hash、零路徑。

**唯一需要判斷的一項**（沿用上一輪判準，本輪結論不變）：L1 揭露「存在兩條分開結算的線」屬**結構性口徑**，不是門檻或評分機制。caption 沒有講尺怎麼算、哪版契約覆蓋哪版、母體怎麼取——講的是結論不是機制。不算洩漏。

---

## 項目 6 · 自保話術與 disclaimer 次數 → **PASS**

- **disclaimer**：`觀念分享，非投資建議` 出現 **1 次**（L7，收尾）；`非投資建議` 全檔也只有 **1 次**，沒有第二處變體。
- **自保話術**：全檔無「我不知道／查不到／公開資料沒有答案／怕被誤解／不是叫你買／不是叫你跟／做參考就好／打個折看」。L1 的 `分開驗收、各算各的成績` 陳述的是兩條線的結算關係（有 `q4_disclosure` 的獨立帳本背書），不是作者對自己判斷力的免責。
- **標點與 AI 文案病**：破折號 `——` **0** 次、單 `—` **0** 次、驚嘆號 **0**、問號 **0**。全檔非中文字元只有 `\n`、半形空格、括號、連字號、數字、`ABF`／`EP`／`Mon`／`Fri` 的拉丁字母，以及 `–`(U+2013)、`、`、`。`、`・`、`，`、`：`、`；`。
- **否定式開頭**：四段開頭分別為「節目裡的…」「值得埋伏…」「觀察週是…」「觀念分享…」，無否定句起手。
- **說教收束／框架開場／疊格言／自我表態句**：皆無。
- **個股全名**：七檔皆用慣用全名＋代號，無自創縮寫。

---

## 項目 7 · 整份是否可直接複製發布 → **PASS**

- 前輪 B-1 的內部 heading 已整行移除，`下週族群風向`（內部 slug）與 `下週族群表態`（公開系列名）在 caption 皆為 0 次——caption 現在**不提系列名**，所以不會與卡面頂列的「韭菜之聲 EP.50 · 下週族群表態」互相打架。
- 無 markdown 語法（`#`／` ``` ` 皆 0）、無 HTML 註解、無流程標籤。
- 全檔 7 行皆為貼文本體，操作者整份 select-all 貼出即為成品，不需要人工判斷哪幾行不發。
- 前輪 B-2 的 `大中` 歧義：卡二確實仍在同一次滑動裡印判定等級「大中」（`:53` 計分格、`:64` 萬海的 pill），但 caption 現在寫 `大中 6435`，代號緊貼名字，讀者不會把它讀成計分等級。

### 新增 nit — N-2｜同一則貼文用了兩個詞指同一件事

L1 用 `分開驗收`、L5 用 `逐檔開獎`。`驗收` 在 `EP50-下週族群風向.html` 出現 **0** 次，`開獎` 出現 **5** 次。卡面通篇的用詞是「開獎」。讀者拿 caption 對卡面時，`驗收` 是一個卡上不存在的新詞，可能被讀成與「開獎」不同的另一道程序。

**建議（非 BLOCK）**：L1 的 `兩邊分開驗收` → `兩邊分開開獎`，與 L5 及卡面統一。

---

## 逐項結論

| # | 項目 | 判定 |
| --- | --- | --- |
| 1 | 七檔姓名＋代號與 current 卡 exact | **PASS**（7/7 name+code 命中，無多無缺，象限與組內順序皆一致） |
| 2 | 四種 public role exact | **PASS**（來源統一取卡四 `<h3>`；3/4 byte-exact，②差一顆連接點 → N-1） |
| 3 | 日期 | **PASS**（字串逐字元同，含 U+2013；星期由 python datetime 獨立驗算） |
| 4 | 兩本帳真的拆開 | **PASS**（卡側 ABF 與 peer set 零字樣、代號零交集；附 R-1、R-2） |
| 5 | 未洩漏門檻／評分／席次／現金席／hash／策略資產 | **PASS**（逐項字面命中測試全 clean） |
| 6 | 自保話術／disclaimer 一次 | **PASS**（disclaimer 1 次，破折號 0，無禁語族） |
| 7 | 整份可直接複製發布 | **PASS**（B-1 關閉，無 heading／slug／流程詞／markdown；附 N-2） |

## DECISION: PASS

前一輪三個 BLOCK（B-1 內部 heading、1c 角色改寫、B-2 缺代號）全部實質關閉，且沒有引入新的發布級缺陷。可以發布。

## 建議清單（皆非發布阻擋項，皆不由本 reviewer 執行）

1. **N-1**（一個字元）L3 的 `已發動・追高別上` → `已發動 · 追高別上`（U+00B7 + 前後空格），四個角色標籤即全部 byte-exact 可 grep。**若 repo 內存在 caption↔卡面 exact 字串 gate，這條就從建議升為必修**——我無授權讀 gate 腳本，未能確認。
2. **N-2**（用詞統一）L1 的 `分開驗收` → `分開開獎`，對齊 L5 與卡面（卡面 `驗收` 0 次、`開獎` 5 次）。
3. **R-1**（版位，維持現況即可）L1 必須留在第一行。它是 ABF 線的埋伏位與旺矽 6223 之間唯一的區隔線索，IG 描述摺疊時只有第一行必然可見。

## 誠實邊界

- 本輪只讀 brief 指定的 4 個檔案：`caption.md`、`EP50-下週族群風向.html`、`card-data.json`、`claude-caption-review.md`。
- **`public-issuance.json`、`recording-binding.json`、`research-mainline-shadow-issuance.json`、`selection-finalization.json`、`voice-profile-奎叔.md`、`card-format-system.md`、逐字稿、音檔本輪皆未讀。** 因此：
  - 項目 4 的拆帳證據是**卡側證據**（卡與 card-data 完全不含 ABF 字樣與 peer set 代號），**不是 issuance-level 逐筆核對**。ABF 那條線的成員名單本輪未直接讀取，上一輪記錄的 `peer_set = [3037, 8046, 3189, 3081]` 我是**當作待驗前提用來做零交集測試**，不是本輪重新證實的事實。要 issuance-level 證明需另一輪授權。
  - 項目 6 的禁語族與標點規則沿用上一輪 review 已記錄的 `voice-profile` 條目，**本輪未重讀 voice-profile 原文**；若該檔在兩輪之間有更動，本輪的項目 6 結論不涵蓋。
  - 項目 7 的「公開系列名」問題本輪是靠 caption 內 `下週族群風向`／`下週族群表態` 皆 0 次來關閉的，**未重讀 `card-format-system.md:122`**。caption 現在完全不提系列名，所以無論該規則怎麼寫都不會踩到。
- **未開四張 PNG 用眼睛看。** 所有卡面比對都是對 `EP50-下週族群風向.html`（原始碼）與 `card-data.json` 做的。若 render 結果與 HTML 有漂移，本結論不涵蓋。與上一輪同一個已知覆蓋洞。
- 星期戳記（Mon／Fri）由 `python3 datetime` 從 `YYYY-MM-DD` 獨立算出，未採信卡面 JS 的 render 結果，未手算 epoch。
- 未確認 repo 內是否有 caption↔卡面的自動 gate（讀 gate 腳本超出本輪授權）。N-1 的嚴重度判定建立在「無此 gate」之上，若有則需升級。
- 未修改任何既有檔案。本檔為本輪唯一新增檔。
