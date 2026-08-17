# `FAN-STACK` 五欄 closure（鐵律 11）

翻案句連用圍欄。2026-08-17 三方（Claude / Codex / Qwen）八輪對抗後定案並雙向簽字。
canonical 規則本體在 `voice-profile-奎叔.md` §8.6；本檔只記 closure 證據。

---

## INVARIANT

自 **EP47**（落地後第一集）起，同一個 delivery unit 的 normalized visible public text 中，
任何連續 **200 個 code points** 內，翻案族最多命中一次；第二次命中即 fail。

200 是 **inclusive**（相距剛好 200 仍 fail），且不得靠空白、Markdown syntax 或 heading 拉開距離。

**本 gate 只判「連用」，不判「這句有沒有材料托底」。** 後者是語意判斷，
做成幾何 proxy 會變成塞個數字即可過關的假 gate——與 `card-format-system.md:380` 的
density gate 同型，那條同日立同日拆。托底判斷留三方互評與 copy-edit。

## DISCOVERY

語法錨點（`lint-deliverable.mjs` 的 `FAN_RE`）：

```
不是[^。！？]{1,30}而是|不是[^。！？]{1,20}[，,]是|並非[^。！？]{1,30}而是|與其說|(?:表面|看似|你以為)[^。！？]{1,40}(?:其實|實際(?:上)?|實則|盤面)
```

兩個設計點各有實證來源，不是憑感覺加的：

- **省字版收 ASCII comma**：EP31 全文用 ASCII 標點，只收全形會讓 `:53→:55` 那對整個消失。
- **X/Y thesis 終止詞收「盤面」**：`ep41/draft.md:32`「表面上大家都在等聯準會，**盤面演的是**亞洲科技股先跑」
  用的是「盤面演的是」不是「其實」，只收「其實／實際／實則」會漏。

歷史語料 raw 取樣（`git grep -n`）：

```
podcast/ep33/draft.md:81   表面大家在看外資回來，盤面其實在演資金換線。
podcast/ep33/draft.md:85   重點不是我那十檔誰紅誰綠，而是市場這禮拜到底把錢轉去哪。
podcast/ep36/title-and-description.md:19  但這禮拜真正值錢的，不是匯率預測力，是看懂資金怎麼換位置。
podcast/ep36/title-and-description.md:21  表面看是指數跌三趴，盤面其實在演外資退場、投信接手。
podcast/ep37/draft.md:167  表面上大家在等明天台積法說，盤面其實…搶最兇的不是電子，是塑化。
podcast/ep41/draft.md:32   表面上大家都在等聯準會，盤面演的是…今天不是「聯準會利空」，是…
podcast/ep42/draft.md:157  反對的人主張的不是降息，是升息。
podcast/ep42/draft.md:161  真正該看的不是利率本身，是另外一個數字。
```

## SURFACES

**掃**：`profile=podcast` 的 `draft.md` 與 `title-and-description.md`。

`title-and-description.md` 不是可選——`ep36/title-and-description.md:19→21 @74` 是真陽性，
而且節目描述連用翻案正面撞 `voice §14.5`（描述要丟問題不是答案）。只掃 draft 會漏掉它。

**排除**：`lint-ignore-start/end` 區塊、單行 HTML 註解（沿用 `lint-deliverable.mjs` 既有機制）、
`research.md`／`rundown.md`（內部底稿，不是交付面）。

**delivery unit 切分**：正文是一個連續 unit（`##` 換段**不** reset——`ep42:157→161` 隔兩個
Markdown paragraph 仍算同一 unit）；非口播段落各自獨立且不與正文配對，其中編號／項目清單的
每一項再各自成 unit。

非口播段落標題表**動態讀 `voice-profile-奎叔.md` §8.6 的「非口播標題:」行**（單一權威源，
同 `loadBannedMetaphors` 的形狀），不在 linter 內硬編。表上沒有的標題一律當正文——
不給任意 heading 當逃生門。

**距離口徑**：normalized visible text。inline code、Markdown syntax（`*` `_` `~~` `>` `#` `[]` `()`）
與所有 Unicode 空白在計數前移除。

**sinceEp = 47**，不得沿用 `SINCE_NEW_VOICE_RULES = 40`。歷史集數的違規是紀錄不是待修項。

## BOUNDARY_MATRIX

診斷模式（暫時把 sinceEp 降到 0）掃 27 檔歷史稿，**紅 8 檔 12 對，逐對人工判過皆真陽性、零誤報**：

| verdict | fixture | 距離 | 說明 |
| --- | --- | ---: | --- |
| FAIL（真實） | `ep33/draft.md:81→85` | 71 | 同一正文 unit |
| FAIL（真實） | `ep33/draft.md:85→93` | 93 | 連續第三次堆疊 |
| FAIL（真實） | `ep37/draft.md:167` | 48 | 同一行先「表面…盤面」再「不是電子，是」 |
| FAIL（真實） | `ep41/draft.md:32` | 85 | X/Y thesis 接省字形 |
| FAIL（真實） | `ep41/draft.md:32→34` | 96 | |
| FAIL（真實） | `ep41/draft.md:138→140` | 91 | |
| FAIL（真實） | `ep42/draft.md:157→161` | 128 | 隔兩個 Markdown paragraph 仍同 unit |
| FAIL（真實） | `ep36/title-and-description.md:19→21` | 74 | 證明 title surface 不能漏掃 |
| FAIL（真實） | `ep37/title-and-description.md:19` | 45 | |
| FAIL（真實·壓線） | `ep31/draft.md:53→55` | 198 | 兩 match 間有 6 組 `**`；保留 marker 會灌大距離而錯翻 PASS |
| FAIL（真實） | `ep30/draft.md` | 51 | 「不是不賺錢，是」→「不是錢離開市場，是」 |
| PASS（真實） | `ep35/draft.md` 標題候選 × 正文 | 59 | **跨 delivery unit 不配對**；正文 unit 內最近對距 222 > 200 |
| PASS（真實） | `ep38/ep38-逐字稿.md:73` 單處省字翻案 | — | 只判連用；該句的問題是身份貶抑，歸 `voice §1/§3`，不歸本 gate |
| PASS（真實） | `ep44`／`ep45`／`ep46` draft | — | 最近三集全綠——分布健康，不是全紅也不是全綠 |
| PASS（合成） | 同 unit 兩 match start 相距 201 | 201 | 剛過邊界 |

> ⚠ 距離口徑註記：`ep31:53→55` 在本實作的 normalization 下是 **198**，
> 三方 R4/R5 對帳時報的是 200（他們的 normalization 不移除 `[]()`）。
> **裁決（FAIL）三方一致，絕對值視 strip 約定而定。** 測試釘住的是「marker 不得灌大距離」這條不變式，
> 不是某個特定數字——所以用合成的 exact-200 fixture 驗 inclusive，用 marker fixture 驗 normalization。

## MUTATION_EVIDENCE

測試檔 `podcast/tools/lint-deliverable.test.mjs`，10 支 FAN-STACK 測試。
mutation 用 `cp` 備份還原（不是 `git checkout`）。基準 fail 數 = 0。

| mutation | 被殺的測試 |
| --- | --- |
| `FAN_WINDOW` 200 → 100 | 同段連用即紅 · 200 inclusive · Markdown marker · sinceEp（4 支） |
| regex 拔掉 `盤面` 終止詞 | 「表面…盤面」形要抓得到（ep41:32 漏抓案） |
| 拔掉 Markdown syntax normalization | Markdown marker 不得灌大距離（EP31 壓線案的形狀） |
| 拔掉 delivery-unit 切分（全檔當一個 unit） | 跨 delivery unit 不配對（EP35 假紅消除）· 兩個標題候選之間也不配對 |

**四個變異全被殺，還原後 fail 數回到 0。**

規格層的 mutation 證據由 Qwen 獨立代跑並簽 VERIFIED
（`ep41/draft.md:32 @85` pair 級：拔 `盤面` 分支該 pair RED→GREEN，
ep41 file 級仍 RED 因另有 @96／@91 兩對）。實作層的上表由本 PR 提供，
依鐵律 11 仍應由非實作者複跑。

---

## 不在本 gate 範圍（誠實邊界）

- **「這句有沒有材料托底」** — 語意判斷，留三方互評與 copy-edit。
- **單處翻案句** — 只判連用。`ep38:73`「不是在玩台積電，是不會玩股票」那型是身份貶抑，
  canonical 錨點在 `voice §1`（不對聽眾擺架子）與 `§3`（不全面貶低），不是翻案腔。
- **逐字稿與 SRT** — 本 gate 只掃錄前交付面。錄後面的翻案句是既成事實，
  不是可修的待辦；要管的話屬另一條 gate 的範圍。
