# EP50「下週族群表態」卡：公開前敵意複核（Claude · R1）

- 複核時間：2026-08-29（星期六）
- 複核對象：working tree current bytes（**非** git HEAD；HEAD `c6f05b1` 仍是舊的 ①0／6 檔版本）
- 立場：獨立 reviewer。未讀既有 review 結論作前提；未修改任何卡片、資料或口播稿。
- 外部查證：TDCC opendata `getOD.ashx?id=1-5`（官方，2026-08-29 實抓）＋ `twsthr.info` 歷史表（第二源）。

## DECISION: BLOCK

七檔 roster 本身同源同序、卡面白話合格、四象限語意與非投資建議邊界都守住；**但產線收據沒有跟著重畫更新，而且卡④印了一個資料反對的價格位階宣稱**。這兩項在公開前必須修。

repo 自己的 gate 現在就是紅的：

```
node tools/check-card-source-alignment.mjs ep50   → exit 1
node tools/check-card-process.mjs ep50            → exit 1
```

---

## 1. 反駁「神達應列唯一埋伏股」— 逐條查

先講結論：**以 2026-08-28 收盤的 frozen 資料，神達通過卡面印出來的三條門檻，而且三條我都獨立驗過是真的。但「它是唯一埋伏股」這件事，有一半是本輪改了篩選程式才成立的，而這件事沒有出現在任何公開收據裡。**

### 1.1 三條公開門檻逐項查（都成立）

| 項目 | 卡面印的門檻 | 神達實值 | 我的查證 |
|---|---|---|---|
| 外資 | ≥ 500 張 | +2,763.564 張 | `biaotai-scan.json` `$.evidence[?(@.stock_id=="3706")].metrics.foreign_lots`；逐日官方列齊 5 天 |
| 投信 | ≥ 500 張 | +2,129 張 | 同上 `.trust_lots` |
| 週報酬 | ≤ +3% | +2.333333%（90 → 92.1，無公司行動） | 同上 `.price`；`corporate_action_verified=true` |
| TDCC >400 張大戶比 | 未下降 | 56.91% → 57.00% | **雙源實查通過**（見下） |

TDCC 我沒有採信檔案裡的手寫值，是自己去抓的：

- 官方 `opendata.tdcc.com.tw/getOD.ashx?id=1-5`，資料日期 `20260828`，3706 的持股分級 12–15 相加＝**57.00%**（level 15 單獨＝53.88%）。
- 2026-08-21 官方 opendata 只留最新一週，改用 `twsthr.info` 第二源：3706 於 `20260821` 的 12–15 相加＝1.24＋0.71＋1.22＋53.74＝**56.91%**。
- 兩個日期都對上 `biaotai-editorial-override.json:26-31`。往前再看兩週是 55.69 → 56.32 → 56.91 → 57.00，**「大戶續增」這四個字是有據的**。

同樣方法驗 5347 世界：`20260828` 12–15 相加＝83.29%、`20260821`＝1.49＋1.20＋0.98＋79.83＝83.50%。**下降屬實**。

→ 所以「神達通過、世界因大戶比下降降級」這組數字本身**沒有造假，也沒有算錯**。

### 1.2 但「A3 失敗證據」被整段拿掉了 — 這是 BLOCK-1 的根

比對 `.tmp/ep50-ambush-fix/pre-repair-production/biaotai-scan.json`（23:58 產出）與 current `biaotai-scan.json`：

| 欄位 | 修復前 | 修復後 |
|---|---|---|
| `selection_policy.policy_version` | `a3-sector-first-r1-2026-08-23`（`prospective_candidate`） | `a2-provisional-r1-2026-08-15`（`provisional_live`） |
| 3706 `gates.regime_price_gate` | **false**，detail `raw R<=+2% or excess>+5pp` | **true**，detail `raw event-aware R<=+3% or excess>+5pp` |
| 3706 `gates.base_trigger` | false，`status.label` 未觸發 | true，`status.label` 新訊號 |
| `main_ranking` | `[]` | `["3706","6670"]` |

也就是說，**本輪動了 `tools/scan_biaotai.py` 的 `normal_week_price_gate()`（該檔在 self-media repo 顯示為 ` M` 未提交），把正常週的價格預閘從 +2% 放寬到 +3%**。神達的週報酬是 +2.333%，**正好落在這次新開的 2%–3% 區間裡**。沒有這個改動，神達不進 Q1。

我不打算把它說成造假，因為：

- 該函式的 docstring 寫了理由：「The former +2% pre-gate silently rejected stocks that still satisfied the canonical Q1 price stage (<= +3%)」。
- canonical A2 policy JSON（`data/biaotai-selection-policy-a2-r1-2026-08-15.json`，sha `3bfec947…`）確實寫 `abs(event_aware_return_pct) <= 3.0`。舊的 +2% 預閘和它自己的 canonical 規則互相矛盾，本來就是 bug。
- A3 自己標 `prospective_candidate`、`superiority_claim=false`；讓一個未驗證的 shadow policy 決定公開 roster，本來才是 EP48 的異常。

**但「理由成立」不等於「可以不說」。** 目前的狀況是：上一集（EP48）公開卡印的 Q1 規則是「每個交易日至少一方買超 · 全週外資投信都買 · 週漲跌在 ±3% 內 · 產業確認」（`ep48/下週族群風向/EP48-下週族群風向.html`），這一集改印成「外資、投信各買超 500 張 · 週漲幅不超過 3% · 大戶比未下降」（`EP50-下週族群風向.html:105`）。對觀眾來說是規則換了；而換掉的那兩條（逐日買超、產業確認）**正是神達會被擋下來的兩條**：

- 逐日：2026-08-25（星期二）外資 −3,537 張、投信 −1 張，**當天雙賣**。
- 產業：`.tmp/ep50-ambush-fix/logic-audit-result.md` 用 canonical `build_q1_sector_context()` 反算，「電腦及週邊設備」28 檔 peers 的 leave-candidate-out excess median ＝ −0.2486315pp，不到 `>0`。

`.tmp/ep50-ambush-fix/candidate-screen-result.md` 自己寫得很清楚：「**反證不能藏**」、「推薦做法是由 owner 簽一張明示 receipt：`編輯人工覆寫；…保留反證＝單日雙賣＋廣義產業未共振`」。這兩個反證**一個都沒有進到卡面，也沒有進到 `biaotai-editorial-override.json`**。

**誠實與否的判定：目前不誠實 — 不是因為數字錯，是因為「使神達成立的那個改動」與「反對神達的那兩項證據」同時缺席。** 補上就誠實。

---

## 2. 世界、復盛應用是否被合理排除？有沒有只挑有利標的？

### 2.1 6670 復盛應用 — 排除合理、記錄正確

- scanner A2 確實把它排進 `main_ranking` 第 2 名（`biaotai-scan.json` `$.main_ranking[1]`）。
- 但 `gates.foreign_at_least_500=false`、`gates.trust_at_least_500=false`（外資 +267.325、投信 +56.393）。它是靠 A2 的 `q_at_least_0_02` ＋ share／NTD scale 進榜的，**不是靠 500 張**。
- 卡面印的門檻是 500 張。**照卡面印的規則，它本來就該被擋掉。** 排除合理，且 `forecast-contracts.json` 的 `editorial_override.excluded_scanner_q1_stock_ids:["6670"]` 記得精準。
- 順帶一提：這暴露 scanner 的 Q1 eligibility 與卡面印的 500/500 尺**根本不是同一套**。這一集靠人工覆寫補了，但下一集若沒人覆寫，一檔 267 張／56 張的股票會直接掛著「外資、投信各買超 500 張」的規則字樣印出去。這是真的破口，不是這一輪的錯，但要記進 backlog。

### 2.2 5347 世界 — 結果對，理由寫錯，位置也放錯

實際情況：

- `biaotai-scan.json` `$.evidence[?(@.stock_id=="5347")]`：`gates.recent2_both_positive=false`、`gates.quadrant_1_2.trigger=false`、`status.label="未觸發"`。
- 原因是**投信最近兩個交易日合計 −2,638.901 張、且連三日賣超**（8/26 −6.212、8/27 −2,260.901、8/28 −378）。
- 它**從來沒有進過 scanner 的 Q1**。

但三份收據這樣寫：

- `biaotai-editorial-override.json:44-48` / `frozen-calls.json:163-167` / `card-data.json:490-494`：把 5347 放進 `excluded_or_downgraded` / `excluded_by_editorial_override`，理由只寫「外資、投信與價格初篩通過，但…大戶比…降至 83.29%，依 TDCC 驗證規則降級」。
- `forecast-contracts.json` 的 `editorial_override.excluded_scanner_q1_stock_ids` 只列 `["6670"]` — **這份是對的，另外兩份不對**。

問題在哪：把 5347 掛在「editorial override 排除」底下，讀起來像「我們連一檔合格的都主動剔掉了」，聽起來比實際更嚴格；真正把它擋掉的是機器 gate，TDCC 只是第二層。**這是把機器的功勞算到編輯身上，方向剛好是有利於自己的。**

### 2.3 「只挑有利標的」的嫌疑：部分成立，但不是選股層面

- 選股層面**不成立**。全市場 1,938 檔（上市 1,073＋上櫃 865，`market_summary.evidence_count`）逐檔掃過，Q1 母體只有 3706 與 6670 兩檔，其中 6670 照白紙黑字的 500 張規則失格。沒有可挑的空間，也沒有「跳過某檔不利標的」的痕跡 — 我把 `overflow`、`q1_a1_shadow_*`、`provisional_rankings` 都翻過了。
- **規則層面成立**。修復當下同時做了兩件事：換 policy（A3→A2）＋放寬預閘（+2%→+3%），而這兩件事合起來的淨效果，就是讓「唯一那一檔可用的埋伏股」出現。改動本身有正當理由，但**改動時機在看到結果之後**，這一點必須自己講，不能等別人查出來。

---

## 3. 新觀眾視角：1080 與 240px

我把四張 current PNG（2160×2160，mtime 10:12:20）與 `.tmp/ep50-ambush-fix/contact-new-1080.png`、`contact-new-240.png` 都開來看過。

### 3.1 封面有沒有一眼交付？— 有

`EP50-下週族群風向.html:42`：「埋伏先看神達。／精材、玉晶光已噴，／另外四檔只看風險。」

三行剛好對上三個角色，七檔全部被交代（1＋2＋4），沒有留白讓人自己猜。240px 縮圖下主標「下週 誰先表態？」與橘色的「埋伏先看神達。」還讀得出來；第二、三行在 240px 會糊，但那兩行是補充不是答案，**掃讀不會誤讀**。主持人抱怨的「①0、②2、③2、④2」內部分桶數字已經完全清掉（現在只剩 `card-process-receipt.json` 還留著，見 §5）。

### 3.2 卡③④有沒有把七檔包成推薦名單？— 沒有

- 卡③（`:79`）標題「1 檔可埋伏，2 檔已噴」＋ inner-note「另外 4 檔是雙賣或法人分歧」＋ 專屬「訊號角色」欄印可埋伏／已發動／雙賣風險／法人分歧 ＋ footer「埋伏 1 · 已發動 2 · 風險 4」。四層都在拆。
- 卡④（`:125`）quad-take：「埋伏只留神達；精材、玉晶光已噴不追；另外四檔只看風險。」
- 兩張 footer 都掛「觀念分享 · 非投資建議」，封面另有「看籌碼方向，不是買進排序」。

**這一項是這次做得最好的部分，比 EP48 的「①1、②2、③2、④2」進步很多。**

### 3.3 但有兩個掃讀瑕疵（SHOULD-FIX，不擋公開）

- **卡④標題漏了兩檔**（`:100`）：「一檔可埋伏，四檔看風險」＝1＋4＝5，可是卡上有 7 檔。卡③標題是 1＋2、note 補 4；卡④標題是 1＋4、要滑到最底的 quad-take 才補到 2。同一張輪播用兩種拆法，新觀眾會數不齊。建議卡④標題改成與卡③同口徑。
- **① 格視覺過空**：`.quad{height:300px}` 固定高，② 放兩檔剛好，① 只放神達一檔，下面空掉約三分之二（1080 圖上目視約 190px 空白）。不是壞版，但「唯一的埋伏股」佔的視覺份量反而比「已發動別追」小。

---

## 4. 公開文案查核

逐條掃 current HTML 可見文字（不含 class 名與 script）：

| 檢查項 | 結果 |
|---|---|
| 「手」比喻（§4.1:156 · shot.mjs `forbiddenMetaphor` gate） | **PASS**。全檔只有「平手」三處，gate 的 `(?<!平)手` 也擋得住 |
| 「pp」縮寫（§4.1:152） | **PASS**，全部寫「個百分點」 |
| 四象限公開顯示名 | **PASS**。③ 印「外資投信雙賣＋股價貼近大盤」，沒有沿用 frozen source 裡的舊稱「股價還撐著」 |
| 內部流程術語（scanner／preflight／hash／receipt／policy／override／A2／A3） | **PASS**，卡面一個都沒有 |
| 「登記日／register 窗」外洩 | **PASS**（`register-note` 只是 class 名，不是可見文字） |
| 自保話術／自我表態句 | **PASS**。沒有「我們已盡力」「僅供參考不負責」這類；免責只有 footer 固定一句 |
| 誤導買進語意 | **PASS（低空）**。「可埋伏／埋伏先看」比 EP48 的「偷偷埋伏 · 最值錢」更收斂，且每格都配「非投資建議」與「不是買進排序」 |
| 具名 | **PASS**，七檔都有中文名＋代號 |

**但有兩處文案與資料對不上：**

### BLOCK-2 ·「低檔雙買」沒有資料支持（`EP50-下週族群風向.html:105`）

卡④ ① 格的 h3 印「低檔雙買 · 大戶續增」。「大戶續增」我驗過成立（§1.1）。**「低檔」不成立**：

- 神達 2026-08-28 收 92.1。近 60 個交易日收盤區間 83.5–93.9 →**收在區間的 82.7% 位置**（`selection-preflight.json` 內 `finmind:TaiwanStockPrice:3706` raw_body，243 筆，2025-08-28～2026-08-28）。
- 52 週區間 73.8（2026-03-31）～107.0（2025-11-03）→ 55.1% 位置。
- 同一份 evidence 的 `price.below_ma20=false`，收盤 92.1 站在還原 MA20 91.45 之上。

**收在近三個月高檔區、站上月線，印「低檔」是把一個沒查的形容詞放到具名個股旁邊。** 這是卡面唯一一個純敘事、無資料背書的宣稱，而且它剛好加強了「可以進場」的暗示。EP48 同一格用的是「偷偷埋伏 · 最值錢」，沒有價格位階宣稱。

最小修法：`:105` 的 `<h3>` 改成不含價格位階的說法，例如 `<h3>雙買未反映 · 大戶續增</h3>`，兩個字都能被同一份資料證明（excess −0.115pp 沒跑贏大盤；TDCC 56.91→57.00）。

### SHOULD-FIX ·「相對大盤差在 ±5 個百分點內」對上櫃股是錯的（`:114`）

卡③ ③ 格印「相對大盤差在 ±5 個百分點內」，但該格兩檔（大中 6435、沛亨 6291）**都是上櫃**，selection 用的基準是櫃買價指數 tradingIndex（+4.018%），不是加權：

```
6435 大中 | 上櫃 | bench 櫃買價指數 4.018% | adj +3.586% | excess −0.432pp
6291 沛亨 | 上櫃 | bench 櫃買價指數 4.018% | adj +3.089% | excess −0.929pp
```

若照卡面字面用「大盤」（加權 +2.448%）算，會變成 +1.14pp 與 +0.64pp — 數字不同、正負號也翻。兩種算法都在 ±5 內，所以**這一集不影響入選結果**，但印出來的規則不是實際跑的規則。建議 `:114` 改「相對所屬市場指數差在 ±5 個百分點內」。（④ 格印「贏大盤超過 2 個百分點＝失準」是對的 — 開獎基準確實是加權報酬指數，`frozen-calls.json` 每筆 `benchmark` 欄一致。）

### SHOULD-FIX · 卡②缺 §4.1:152／:166 要求的兩樣東西（沿襲 EP48，非本輪造成）

- §4.1:152 要求「inner-note 用聽眾語言解釋四詞」。卡②（`:52-58`）從標題直接跳到 score strip，**沒有 inner-note**。新觀眾看到「大中／中／失準／平手」四個 pill，沒有任何地方告訴他「大中」是說對而且差距拉到雙位數。
- §4.1:166 要求「開獎頁 m-note 寫『M/D（EP.NN）發的表，用本週 M/D–M/D 驗證』＋欄頭帶窗」。卡②欄頭只有「上週 call／本週實際／判定」，發卡日期只在 footer 出現實際窗、沒有「M/D（EP.NN）發的表」。**「上週」「本週」這兩個相對詞第一次出現時沒掛絕對日期。**

（EP48 同樣缺這兩項，所以不是本輪回歸；但既然這一輪整張重畫，順手補掉成本最低。）

---

## 5. 七檔 roster 同源同序 ＋ override 留痕

### 5.1 同源同序 — PASS

我用程式對六個位置逐一取序列比對：

```
card-data.ranking : 3706,3374,3406,6435,6291,6515,5274
card-data.matrix  : 3706,3374,3406,6435,6291,6515,5274
HTML 卡③ matrix   : 3706,3374,3406,6435,6291,6515,5274
HTML 卡④ quadrant : 3706,3374,3406,6435,6291,6515,5274
frozen-calls.calls: 3706,3374,3406,6435,6291,6515,5274
forecast.contracts: 3706,3374,3406,6435,6291,6515,5274
```

七個一模一樣，順序也一致。`frozen-calls.groups` 的中文名同序。`card-data.generated_from` 的九個來源 hash 我逐一對過磁碟實檔：`biaotai-scan.json` `5bded0e6…`、`frozen-calls.json` `a7e472e8…`、`forecast-contracts.json` `f1d5ab35…`、`selection-preflight.json` `2163d542…`、`selection-finalization.json` `2ac0dc9c…`、`biaotai-editorial-override.json` `47126af5…` **全部相符**。

卡②的 EP48 七檔開獎我也重算過：1 大中／2 中／4 失準／0 平手，hit 3、分母 7、42.9%；④ 歷史 12 筆逐集加總 8 中 4 失準也對得上。除息還原兩列（大聯大、興勤）都有標「含除息還原（盤面原始…）」。

### 5.2 有沒有寫成 A3 PASS？— 沒有，這點守住了

- `biaotai-editorial-override.json:50` 明寫 A3 仍是 `prospective candidate`、`paired outcome n=0`、`superiority_claim=false`。
- `frozen-calls.json:4` status 明寫「Q1 在 pre-publication 依書面人工覆寫留神達」。
- `forecast-contracts.json` note 明寫「Q1 依 pre-publication 書面覆寫回到主持人已定的各 500 張、週漲幅不超過 3% 與 TDCC 大戶未下降規則」。
- 卡面沒有出現任何 PASS／掃描器字樣。

**沒有冒充 A3 PASS。這一條 PASS。**

### 5.3 但 override 的留痕有三個洞

**BLOCK-3 · `owner_signoff: null`（`biaotai-editorial-override.json:7`）**

`editorial_decision_by: "Codex"`，主持人簽名欄是空的。這是**對外具名的個股點名**，而且首次公開後照 §4.1 就進 append-only、不能刪輸家。`candidate-screen-result.md` 自己的建議是「由 owner 簽一張明示 receipt」。欄位存在卻留 null＝自己知道要簽而沒簽。公開前補簽。

**BLOCK-4 · override 檔沒進版控**

`docs/self-media` 是巢狀 repo。`git status --porcelain` 顯示 `?? podcast/ep50/biaotai-editorial-override.json` — **untracked**。而 `card-data.json`、`frozen-calls.json`、`forecast-contracts.json` 三份都用 path＋sha256 指著它。一旦在乾淨 checkout 重生，這三份的 hash 綁定會指到不存在的檔，整條覆寫的可稽核性歸零。`git add` 進去。

**SHOULD-FIX · `tdcc_source` 標錯來源（`:32`）**

寫「TDCC 股權分散表 via FinMind TaiwanStockHoldingSharesPer」。`TaiwanStockHoldingSharesPer` 需要 Sponsor/Backer 級，而該帳號 2026-08-22 已掉回 Free；同時 `candidate-screen-result.md` §5 引的是 TDCC 官方 CSV 與 twsthr.info，兩份文件對同一組數字宣稱不同來源。數字我已雙源驗過是對的，所以**不擋公開**，但 provenance 標錯會讓下一個人重跑不出來。改成實際用的來源。

**SHOULD-FIX · TDCC gate 在驗自己寫的數字（`下週族群風向/shot.mjs:446`）**

```js
const tdcc = (editorialOverride.selected_evidence ?? []).find(...)?.tdcc_large_holder_pct
ensure(tdcc && Number(tdcc['2026-08-28']) >= Number(tdcc['2026-08-21']), `Q1 ... 未通過 TDCC 大戶未下降驗證`)
```

它讀的是 `biaotai-editorial-override.json` 裡手打的兩個數字，再拿這兩個數字互相比大小 — **手打錯或直接寫成有利的值，這個 gate 一樣全綠**，鑑別力是零。日期還是 hardcode 的字串，下一集會直接 undefined（好在是 fail-closed）。真的要有牙就得去打 TDCC opendata 重算 levels 12–15，而我剛剛證明那件事 25 秒就能做完。

---

## 6. BLOCK-1（最嚴重）：收據沒跟著重畫，兩個 gate 現在是紅的

§4.1:144 白紙黑字：「**公開前**：卡可以重畫，但重畫後**必須重新 seal／freeze**，讓 `card_html_sha256` 與 PNG 指紋跟著更新。EP44 就是漏了這一步」。

**EP50 現在正在犯 EP44 同一個錯，而且更嚴重 — EP44 只是 hash 沒更新，EP50 的製程收據內容本身描述的是另一個產品。**

### 6.1 hash 全面漂移

| 綁定 | 收據記錄 | 磁碟現值 |
|---|---|---|
| `下週族群風向/EP50-下週族群風向.html` | `ca02ad65…` | `661ffed4…` |
| `下週族群風向/card-data.json` | `7f1f7146…` | `700f0f62…` |
| `biaotai-scan.json` | `29db988c…` | `5bded0e6…` |
| `audience-brief.json` | `74d79fec…` | `cb7e648a…` |
| `下週族群風向/shot.mjs` 指紋 | `771d6149…` | `cb9b08c8…` |
| 四張 PNG 像素 hash | `recorded_at 2026-08-29 00:34:38` | 檔案 mtime `10:12:20` |

`card-render-receipt.json` 綁的 `biaotai-scan.json` 是 `29db988c…`，那份**已經不在磁碟上了**（現在是 A2 重跑後的 `5bded0e6…`，也是 `card-data.generated_from` 指的那份）。收據綁著一個不存在的資料源。

### 6.2 收據的文字內容描述的是舊卡

`card-process-receipt.json` §「下週族群風向」（`reviewed_at 2026-08-29 00:37:11`）：

- `CARD-COVER-02`：「具體錨點：**埋伏榜掛零；下週正式 6 檔，①0／②2／③2／④2**」← 主持人打回的就是這個
- `CARD-AUD-01`：「卡 3 與卡 4 固定同一份**精材、玉晶光、大中、沛亨、穎崴、信驊六檔**」← 沒有神達
- `audience.current_conflict`：「**新一輪沒有任何股票通過埋伏格**」

也就是說，這份「我們審過了」的收據，審的是一張已經不存在的卡。它同時是 §Z 矩陣「只能靠人」那幾條的唯一憑證。帶著它公開，等於用舊卡的簽名替新卡背書。

`audience-brief.json` 本體**已經更新**（`carousel_scopes[0]` 已寫「神達…七檔」），只有收據裡的 snapshot 沒跟上 — 更能說明是漏跑 seal，不是刻意。

### 6.3 gate 實跑證據

```
$ node tools/check-card-source-alignment.mjs ep50 ; echo $?
❌ 2 份資料源在出圖後變過：biaotai-scan.json、下週族群風向/card-data.json
❌ 卡 HTML 1 項與出圖時不一致
❌ renderer 指紋變了
FAIL: 4 項 — 卡圖與資料源不同步
1

$ node tools/check-card-process.mjs ep50 ; echo $?
❌ 下週族群風向
   1 張卡在收據之後改過：下週族群風向/EP50-下週族群風向.html
   CARD-AUD-01 audience snapshot 與 current brief／canonical 指紋不一致
FAIL: 製程收據不完整
1
```

（`check-biaotai-scan-capability.mjs ep50` 是 exit 0 / PASS，回報「① 2」— 掃描器認為 Q1 有兩席，卡上是一席，差額就是覆寫。這與覆寫敘述一致，沒有矛盾。）

順帶一個環境問題：source-alignment 對 13 張 PNG 全數回報「解碼方式不同，record 用 `ffmpeg_rgba_pixels`／這台是 `rgba_pixels`」— 這台**沒有裝 ffmpeg**。gate 自己已經警告「不要用 `--record` 蓋掉」。重 seal 時請在有 ffmpeg 的環境跑，否則 PNG 那一層等於沒驗（鐵律 18：驗證者環境要能重現）。

---

## 7. 最小 blocking set

按「改完就能公開」排序，四項全部是收據／單一字串層，不用動 roster、不用重選股、不用碰口播稿。

| # | 檔案:行 | 問題 | 最小修法 |
|---|---|---|---|
| **B1** | `card-render-receipt.json` ＋ `card-process-receipt.json`（兩份都在 self-media repo HEAD 未修改） | 綁定與敘述都停在 pre-repair 的 ①0／6 檔版本；兩個 gate exit 1 | 在**有 ffmpeg 的環境**重跑 render＋`--record` 重新 seal；`card-process-receipt` 的 `CARD-COVER-02`／`CARD-AUD-01`／`audience.*` 三處重寫成 7 檔／神達版並重新 review。**不得只跑 `--record` 蓋 hash 而不重審文字** |
| **B2** | `下週族群風向/EP50-下週族群風向.html:105` | `<h3>低檔雙買 · 大戶續增</h3>` 的「低檔」與同集 frozen 價格資料相反（收在 60 日區間 82.7%、站上 MA20） | 改為 `<h3>雙買未反映 · 大戶續增</h3>`（或其他不含價格位階的說法），重出 PNG 後併入 B1 的重 seal |
| **B3** | `biaotai-editorial-override.json:7` | `owner_signoff: null`；對外具名的人工覆寫沒有主持人簽字 | 主持人簽字後填入；同時補 `cross_model_review` 欄（鐵律 17：作為排除依據的裁定要跨模型複審，6670／5347 兩筆都算） |
| **B4** | `biaotai-editorial-override.json`（self-media repo `??` untracked） | 三份收據用 sha256 指著一個沒進版控的檔 | `git add` 進 self-media repo，與 B1 同一次提交 |

**另外強烈建議在 B3 那次簽字時，把兩項反證一起寫進 override receipt**（不必上卡面，但要在收據裡可稽核）：

1. `regime gate 由 +2% 放寬到 +3%（scan_biaotai.py normal_week_price_gate），神達 +2.333% 因此才進 Q1；理由＝舊預閘與 canonical A2 的 <=3.0 矛盾`
2. `已知反證：2026-08-25 外資 −3,537 張、投信 −1 張當日雙賣；「電腦及週邊設備」28 檔 peers leave-one-out excess median −0.2486pp，廣義產業未共振`

沒有這兩行，這份 override 就只寫了對神達有利的那一半。

### SHOULD-FIX 清單（不擋公開，但這一輪順手做成本最低）

| # | 檔案:行 | 問題 |
|---|---|---|
| S1 | `card-data.json:490-494`、`frozen-calls.json:163-167`、`biaotai-editorial-override.json:44-48` | 5347 掛在「editorial override 排除」下，但它 `status.label=未觸發`、從未進 scanner Q1；理由只寫 TDCC，漏了決定性的「投信近兩日 −2,638.901 張、連三日賣超」。`forecast-contracts.json` 寫對了，三份對不上 |
| S2 | `EP50-下週族群風向.html:114` | 「相對大盤差在 ±5 個百分點內」對兩檔上櫃股不成立（實際基準是櫃買價指數）；建議改「相對所屬市場指數」 |
| S3 | `EP50-下週族群風向.html:100` | 卡④標題 1＋4＝5，與卡③的 1＋2＋4＝7 不同口徑 |
| S4 | `biaotai-editorial-override.json:32` | `tdcc_source` 標 FinMind `TaiwanStockHoldingSharesPer`（Sponsor 級 endpoint，帳號已掉回 Free），與 `candidate-screen-result.md` 引的 TDCC 官方 CSV 互相矛盾 |
| S5 | `下週族群風向/shot.mjs:446` | TDCC gate 讀 override 自己手打的數字互比大小＋hardcode 日期＝零鑑別力；改成打 TDCC opendata 重算 levels 12–15 |
| S6 | `EP50-下週族群風向.html:52-58` | 卡②缺 §4.1:152 的四詞白話 inner-note、缺 §4.1:166 的「M/D（EP.NN）發的表」m-note 與欄頭帶窗（EP48 同缺，非本輪回歸） |
| S7 | scanner | Q1 eligibility（`q_at_least_0_02` ＋ share/NTD scale）與卡面印的 500/500 尺不是同一套 — 6670 就是活證據。這一集靠人工覆寫補住；沒有覆寫的那一集會直接印錯規則。進 backlog |

---

## 誠實邊界

- 我驗過的：TDCC 兩檔兩日期（官方 opendata ＋ twsthr 雙源）、神達 52 週／60 日價格位階（用 `selection-preflight.json` 內的 243 筆 frozen price raw_body）、七檔 roster 六處序列、九個 `generated_from` hash 對磁碟實檔、EP48 七檔判定與 ④ 歷史 12 筆加總、上市 1,073＋上櫃 865、四張 PNG 尺寸與 mtime、`normal_week_price_gate` 前後 diff、兩個 card gate 的實際 exit code。
- 我**沒有**驗的：EP38–EP46 各集 `published-calls.json` 是否與 ④ 揭露的 12 筆完全一一對應（只加總核對了筆數與勝負數）；`selection-first-pass.json` 全 1,938 檔的逐檔重算（只抽驗 3706／5347／6670 與四格入選檔）；四張 PNG 的像素 hash（本機無 ffmpeg，無法用與 record 相同的解碼路徑比對 — 這正是 §6.3 的環境缺口）。
- 我**沒有**做的：未 commit、未 push、未發布、未動 Notion、未修改任何卡片／資料／口播稿。唯一寫入是本檔。
