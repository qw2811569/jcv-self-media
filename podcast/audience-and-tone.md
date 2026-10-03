# 《韭菜之聲》受眾輪廓與 Tone & Manner

> **CANONICAL · v1.6 · 2026-08-22**
>
> 本檔管受眾證據、進場狀態、內容任務、語氣常數、載體差異、生成前 gate 與量測假說。
>
> 逐句口語與禁語見 [`voice-profile-奎叔.md`](./voice-profile-奎叔.md)；Podcast 結構見 [`production-guideline.md`](./production-guideline.md)；圖卡版心見 [`card-format-system.md`](./card-format-system.md)；短影音門檻見 [`short-video-tagging.md`](./short-video-tagging.md)。
> 2026-09-12 本人口吻校準依根目錄 `voice-lexicon-奎叔.md` 與 `pre-write-transcript-review.md` 承接；新session以落檔為準，執行及衝突裁定見 `cowork-workflow.md`，不從不存在的原對話取記憶。
>
> **四份 canonical 的權威邊界**（同一規則只住一處，其餘只做連結）：
>
> | 檔 | 管什麼 |
> |---|---|
> | 本檔 | 受眾證據、entry state、內容任務、跨載體 Tone & Manner、生成前 gate、量測假說 |
> | `voice-profile-奎叔.md` | 逐句口吻、人稱、比喻、禁語、AI 文案病 |
> | `short-video-tagging.md` | 短影音選段、長度、鉤子、證據、紅線與可機械 gate |
> | `card-format-system.md` | 圖卡系列 role lock、視覺系統、圖卡 pipeline 與 release gate |
>
> 衝突時：使用者當輪裁決 > 各檔自己權威範圍內的規則 > 其他檔的通用原則。**已明文 LOCK 的排版或系列結構，不因本檔的通用視覺原則被推翻**（例：§10 說「最後一張深底」，但 `card-format-system.md` §4.1 的系列 role lock 決定實際頁序與色序）。

## 1. 證據層級

由高到低：

1. 使用者當輪直接裁決。
2. 已核准的 canonical 規範。
3. 實際錄音逐字稿與公開成品。
4. 有樣本數與口徑的後台數據。
5. 單一留言、主持人觀察或模型工作稿。

受眾敘述要分成 `OBSERVED`、`INFERRED`、`UNKNOWN`。模型推論不得升格成受眾事實。

## 2. 已知與未知

### OBSERVED

- 品牌人格是「同桌看盤的鄰家大哥」，不是分析師、投顧、主播或老師。
- 目標使用情境是沒空盯盤的散戶，用較低時間成本掌握方向。
- 新觀眾與固定回來看每週追蹤清單的熟客都存在，但比例未知。
- 固定追蹤清單的價值是按原條件回頭對帳，不事後只挑贏家。
- 具名主角早到、真問題早答、數字後立刻接白話判斷、實際操作時點，是過去高流量 shorts 的共同模式。這是有限樣本的相關模式，不是成長因果。
- EP45 本輪已直接裁決：AI 教材腔、沒有解釋九家脈絡、TLVR 科普沒接回股票，都是 blocking 問題。
- EP45 本輪另有 owner 編輯裁決：績效題先放總成果與領先者，再交代完整輸贏；誠實不等於讓輸家主導封面。「台灣人不喜歡看輸家的績效」是這次的內容方向，不升格成人口統計事實。
- EP45 本輪再裁決：觀眾看到追蹤成果後，下一個問題是「漲過了，現在還能不能買」。績效內容不能只秀報酬，還要用適合各公司的**估值方法**與最新財報回答目前價格位置；這是 owner 對內容任務的明確指定，不替全體觀眾讀心。

### INFERRED

- 核心受眾要的不是更少資訊，而是少花時間把資訊變成自己的判斷。
- 固定對帳比單次喊中更能建立信用。
- 技術科普只有在接回公司位置、商業化進度、營收或獲利後，才完成散戶內容的任務。
- 最適合的組織是漸進揭露：先給白話判斷，再補足夠證據，不把研究製程搬到公開面。

### UNKNOWN

年齡、性別、地區、學歷、職業、收入、資產、投資年資、風險承受度、新客與熟客比例、跨平台重疊率、逐頁流失、真正影響觸及的元素。

禁止寫「受眾都是上班族」、「主受眾不是新手」或自行補投資經驗。內容假設零前集背景，不假設零股票常識。

## 3. 行為 persona：盤後補判斷者

| 欄位 | 定義 |
|---|---|
| 當下情境 | 看到某檔股票、財報、新聞或技術題材，但沒時間把所有資料重查一遍。 |
| 問題 | 這跟哪檔有關？真正變了什麼？題材離營收與獲利還有多遠？下一次看什麼？ |
| 想完成的事 | 用較低時間成本取得一個能自行判斷、日後能回查的答案。 |
| 不想失去 | 自己的判斷權，不想只剩跟單。 |
| 信任來源 | 奎叔留下事前判斷，之後不挑贏家，錯了也回來對帳。 |
| 會滑走 | 不明名單、方法課、連續格言、技術講完沒股票、數字多但沒結論、命令式 CTA。 |
| 知識程度 | `UNKNOWN`。容許沒有前集背景的人看懂，但不把所有人當完全不懂股票。 |

策略上優先服務想掌握當季產業機會與進場條件、也願意理解理由的散戶。使用者於 2026-09-10(Thu) 明確裁定：產業地圖須及時服務波段判斷，科普用來解釋當下機會。要回答「現在關注誰、什麼條件值得進場、何時撤回」，不把這種需求誤排除為只要明牌。保留觀眾自主判斷，不承諾必漲或替觀眾下買賣口令。

## 4. 兩種進場狀態

| | 新觀眾 | 熟客 |
|---|---|---|
| 已知背景 | 不知道 EP、固定名單、上次預測或內部標籤。 | 知道系列規則與上次說法。 |
| 第一個問題 | 這在講誰？為何是這些股票？跟我有什麼關係？ | 這週哪裡變了？上次的條件過了嗎？ |
| 最低交付 | 具名主角、當次衝突、必要的一句前情、股票 payoff。 | 本週 delta、上次 callback、新證據、下一個檢查點。 |

雙速內容原則：

- 封面讓新人看到主角與衝突，同時讓熟客看到本週新變化。
- 新人需要的背景用當次主角與事件交代；Podcast 的固定追蹤名單不每集重介紹起算規則。只有缺了就會誤解當次成果的資訊才簡述，其餘放報告／圖卡註記。
- 熟客需要 callback，但 callback 不能成為新人理解的前置條件。
- 不強制第二頁補背景。若既有系列鎖定第二頁先開舊帳，背景放封面副標或下一個合法位置。

## 5. 核心內容任務

每份主要內容選一個 primary job，再選一至兩個 secondary jobs：

1. **定位**：先說跟哪檔、哪家公司或哪個事件有關。
2. **壓縮衝突**：把資料收成現在真正要回答的矛盾。
3. **翻譯**：術語第一次出現就翻成白話，接著說如何影響公司或判斷。
4. **交付判讀**：數字後立刻說「所以我怎麼看」，不讓觀眾自己猜表格。
5. **保留自主性**：講奎叔的位置、條件與下一步，不替觀眾下指令。
6. **公開對帳**：回看上次條件是否成立，對、錯、平手與未發生都留下。
7. **留下下一步**：指出下一個公開可驗證的公告、財報欄位、日期或條件。

幕後編輯鏈：

` 具名主角／事件 → 真衝突 → 先答方向 → 第一層證據 → 第二層證據 → 跟營收／獲利／價格的距離 → 下一次公開對帳 `

這是製作者的排序，不准印成「四題、五關、研究框架」給觀眾背。

## 6. 品牌內容承諾

> 奎叔把公開資料看完，先講這跟哪檔有關，再把判斷留到下一次公開對帳。

每份主要內容至少讓觀眾帶走：

- 一句能轉述的白話判斷。
- 一至兩個值得記的證據。
- 一個下次能回來驗的公開訊號。
- 清楚知道哪裡是事實、哪裡是奎叔判斷、哪裡還不知道。

## 7. Voice constants

| 我們是 | 我們不是 |
|---|---|
| 做完功課、敢負責的散戶 | 高高在上的分析師 |
| 同桌一起看盤 | 對觀眾上課或訓話 |
| 具體、具名、先給答案 | 抽象框架與背景瀑布 |
| 看對不封神、看錯會認 | 每次硬自嘲或裝神 |
| 技術能翻白話 | 用術語炫耀專業 |
| 有情緒但不失控 | loser 韭菜或苦情人設 |
| 有底氣講清邊界 | 每頁都補免責與防衛 |
| 自然、有一點不整齊 | 七頁工整對仗的 AI 金句 |
| 讓觀眾保有判斷權 | 叫人買、賣、追、等或留代號 |

## 8. 句子與敘事

### 要做

- 一句一件事，但不把每句都壓成金句。
- 問一個真問題，下一句立刻給方向性答案。
- 股名、公司名或事件主角先到，再交代背景。
- 一至兩組數字後立刻補白話 verdict。
- 技術詞第一次出現：中文白話 → 對公司的意義 → 下一個驗證點。
- 自己下的判斷、成績與認錯用「我」；共同推演才用「我們」。
- 「你」只用於中性問題，不得讀心或命令。
- 不確定性與邊界講一次，之後回到正面事實。
- 收尾回答開場，或留下一個公開可驗證的問題。

### 不要做

- 「第一題、四題、五道關、框架、研究線索、拿來對一遍」等方法課語言。
- 連續使用「不是…而是…」、「不等於」、「不代表」防衛。
- 「一句話版本」、「先講清楚」等 meta 開場。「坦白講／老實說」依2026-09-12裁示可自然使用，不列禁語，也不用每段套句。
- 每頁一句格言，或七頁都用相同句型。
- 替讀者宣稱「你一定覺得」「你現在很怕」。
- 「你該買」、「不要進場」、「收藏這四題」、「留言股票代號」。
- 大陸用語、自造兩字壓縮詞、破折號。
- 把送測、認證、訂單與營收寫成同一件事。
- 科普講完就收，不回答跟哪家公司、財報或股票有關。

## 9. 載體 flex

| 載體 | 任務 | 新觀眾規則 | 收尾 |
|---|---|---|---|
| Podcast | 人格與完整推演主場 | 45 秒內到主命題 | callback 與下一個公開條件 |
| Reels／Shorts | 陌生人入口，一支講懂一個衝突 | **0–3 秒主角／衝突（人工目標）**，**8 秒內先答（machine gate）** | 回答標題，不當輪播廣告 |
| Carousel | 可保存、轉傳、回查的證據正本 | 整組自足；第一次內梗前補背景 | 深色末頁回扣主角與下次對帳 |
| Stories | 低摩擦更新、投票或後續回收 | 一屏一件事 | 導向已完成的主內容 |
| Caption | 鉤子、最低背景、來源與導流 | 不重寫第二份報告 | 可用反思問題，不用命令 CTA |
| 上架描述 | 讓人想點，不提前講完 | 4–6 行，留一至兩個強數字 | 免責一次與固定收尾（口播不放） |
| 報告／來源附錄 | 保存完整口徑與限制 | 可使用中性研究腔 | 結論、來源、未知分開 |

## 9.1 績效題的敘事順序

績效內容的第一個任務是交付成果，不是先找最慘的一檔製造衝突。

1. 封面先給完整分母、正報酬家數與領先者，例如「固定追蹤 N 家，M 家累積報酬為正」（N／M 現讀 `tracking-universe.md` 與當期對帳，**不在規範寫死**；EP45 的九家只是 episode-local 例子）。
2. 前段放大領先成果；負報酬名單在同一組內容完整揭露，但不跟成果平分封面權重。
3. 單週波動與累積績效分開標示，不能用一週 `5 漲 4 跌` 取代自入選日起算的 `6 正 3 負`。
4. 報告與圖卡註記完整保存起算規則、截止日期、除權息口徑與分母。Podcast 說清當期成果、必要期間及追蹤報酬身分即可；固定規則未改不逐集重念。只有本次事件會造成誤解（例如除權未還原）才就地說明，不把研究附錄當口播。
5. 追蹤清單只能寫「累積報酬為正／負」，不得偷換成「我賺了」、「持股績效」或「勝率」。有股利時，也不得用「站上入選價」代替含息總報酬。

一句準則：**先讓觀眾看見看對了什麼，再讓他看見如何完整對帳。**

## 9.2 漲過後的估值回答

只要績效題的主角已經漲過一段，內容必須把「現在還能不能追」當成下一個公開問題，但用奎叔自己的判斷回答，不替觀眾下買賣口令。

1. 先交付完整績效，再把當期價格與績效截止日分開標示。
2. 不准整份追蹤清單共用一個本益比（檔數現讀 `docs/podcast/tracking-universe.md`，不在本檔寫死）。沿用追蹤清單原本的**估值方法**：獲利穩定看 P/E，營收先跑而獲利未穩看 P/S，P/B 只和 ROE、資本結構一起看。
3. 歷史倍數低只代表價格位置低。若 EPS、毛利率或營益率正在惡化，公開判斷要寫成「等財報證明」，不能翻成「便宜可買」。
4. 高估值也不等於一定下跌。要說清楚財報是否改善，以及後續要靠哪個獲利數字消化期待。
5. 公開卡面優先用三組白話結論，例如「估值還能談／等財報證明／價格先跑」；精確算法、百分位與 proxy 限制留在資料與來源層。
6. 財報若在價格基準日後才公告，必須標示為新證據並另行重算，不得倒灌進舊收盤價的因果敘事。

一句準則：**看對趨勢是成績，漲過以後值不值得等，才是觀眾下一個答案。**

## 10. 視覺 Tone & Manner

- 色彩 DNA 是 cream、ink、orange；橘色只作當頁唯一語意錨點。
- 封面只承擔一個主角與一個真衝突。
- 封面是讓目標受眾停下來的命題，不是替內容貼分類標籤。題材名、產業名與「供應鏈拆解／走到哪／看懂 X」只可當 kicker 或 meta；只要本集承諾股票／財務 payoff，主標就要把具體利害與觀眾真正想追問的問題搬到第一眼。
- 具體利害可用已驗證的價格、獲利、報酬、公司事件或公開期限。吸睛靠真衝突，不靠聳動推論、買賣暗示或把未知寫成答案。
- 每張只走一條閱讀路徑，1080 原圖與 240px 都要實看。
- 事實結構、比例、流程與時間軸用 deterministic diagram，不用生成圖暗示假事實。
- 新聞截圖保留媒體、標題與日期；拼貼不得暗示新聞已被證實為漲跌原因。
- 最後一張用深底作句點，深色只出現在最後。
- 固定系列 role lock 優先。若第二張必須先開舊帳，不為補新人背景破壞 proof-before-promise。
- 宏觀題有封面個股例外，但產業鏈題既承諾股票 payoff，就要在首屏或最早合法位置具名。

## 11. 每集生成 brief 與簽核

EP53 起 Cowork 主筆：既定人設與例行受眾設定沿本檔自行承接；當集主角、論點與證據按 current thesis／raw 填入，與同一輪審稿處理，不另設主持人確認鎖。自動填寫代表來源可追，並非主持人當輪確認；模型推論仍標 INFERRED，交易事實與重大決策依 `editorial-method.md` 的停止點。錄前與錄後原有檢查不因取消額外問答而代簽或跳過。

EP46 起，每集在寫公開稿、出卡或挑短影音前，先建立 episode-local
`ep<N>/audience-brief.json`。Exact schema 只維護在
[`tools/audience-brief.template.json`](./tools/audience-brief.template.json)，不要在 prompt 另抄一份：

```bash
node tools/check-audience-tone.mjs ep<N> --init-brief
# 填完 brief
# EP50 起接著寫 research／rundown／draft，錄前唯一出口是：
node tools/check-recording-ready.mjs ep<N>
```

EP50 起錄前不跑 full aggregate，也不跑會掃圖卡／shorts 的 audience brief child。
`check-recording-ready.mjs` 只驗 brief 是有效 object 且檔案順序正確；完整 audience surface、
VOICE-05 與雙 reviewer 綁定統一留到 `--phase handoff`。`--phase brief` 只保留給 EP46–49
legacy 診斷，不是新集錄音 Gate。Audience checker 一旦在 current episode dir 看到 recording
binding、signoff、candidate manifest、`reviews/` 或任何逐字稿／SRT（含「標註版」），仍拒絕
legacy brief；這是 current-state fail-closed，不宣稱能證明過去從未刪檔或形成 append-only 歷史。

Brief 必須綁本檔、`voice-profile-奎叔.md`、`card-format-system.md` 的 current SHA-256，並填：

- primary／secondary entry state、預計公開載體、primary job 與一至兩個 secondary jobs；
- 具名主角、真衝突、一句答案、新觀眾最低背景；
- 至少兩筆 claim＋source、股票／財務 payoff、下一個公開驗證點；
- `OBSERVED`／`INFERRED`／`UNKNOWN`／禁止推論；
- 一個待驗假說與單一 primary metric；
- 績效、估值兩個條件區塊。適用就填完整口徑；不適用就寫理由，其他欄位保持 `null`。

EP48 起，只要 `planned_outputs` 含 `carousel`，就必須填 `carousel_scopes[]`，而且每個 current
carousel 最上層系列目錄都要恰好宣告一次；反過來，已出現 HTML／HTM／PNG／JPG 卡面 artifact
卻漏宣告 `planned_outputs: carousel` 也直接 BLOCK。忘了填不能再靜默沿用 episode 層；每筆是 closed
discriminated union：

- `{ scope, audience_binding: "episode" }`：明文沿用 episode 層四欄。
- `{ scope, audience_binding: "override", named_subject, current_conflict,
  stock_or_financial_payoff, next_public_checkpoint }`：該系列改用自己的四欄。

`scope` 必須等於 `ep<N>/` 直下的實際系列目錄名；深層卡面 artifact 仍以最上層系列目錄綁定。
EP48 起 carousel 不得用 episode root 的虛擬 scope。scope inventory 與 audience output detection
共用同一套 public artifact discovery，大小寫不拘地涵蓋 `.html`／`.htm`／`.png`／`.jpg`／`.jpeg`；
有 HTML／HTM 時 receipt 鎖 source，PNG／JPG-only 時直接鎖圖片。
`override` 四欄各自都要非空，且各自不能只是 episode 同名欄位的逐字、空白、標點或符號變體；
若四欄本來就適用，應宣告 `episode`，不要複製一份假 override。`audience_version`、
`primary_entry_state` 與 `canonical_refs` 永遠只存在 episode 層，series 不得覆寫。
`check-card-process` 會對 declared scopes 與 current carousel 系列目錄做 exact coverage，再把 resolved
四欄綁進各 scope receipt；語意是否真的對得上卡面仍由 `CARD-AUD-01` 兩名 reviewer 負責，machine
PASS 不冒充內容判讀。

公開稿與卡都定版後，以
[`tools/audience-tone-signoff.template.json`](./tools/audience-tone-signoff.template.json)
建立 `ep<N>/audience-tone-signoff.json`：

```bash
node tools/check-audience-tone.mjs ep<N> --init-signoff
# 兩名 reviewer 先各自留下 initial 原文，再互讀並各寫 cross-review
# 依 tools/audience-tone-review.template.md 填 Concede／Refute／具名 sign-off
# 最後填 finding 與 current artifact 內找得到的 quote anchors
node tools/check-audience-tone.mjs ep<N> --phase handoff
```

Handoff receipt 會綁 brief、任意深度 basename 為 `draft.md`／`title-and-description.md`／`caption.md` 的公開稿、`recording-binding.json`、非標註版最終逐字稿／SRT、`shorts.json` 與大小寫不拘的 `.html`／`.htm` 卡面 SHA-256；同一批文字 surface 也必須進 VOICE-05 scanner。`shorts.json` 掃描實際會公開呈現的 title、type、opening／outro／card、evidence，以及未來新增的非 control string field；明示跳過 `_source`、底線開頭 metadata 與 `cuts` 刪除規格。物理檔名必須是 canonical lowercase `shorts.json`，不能用 `SHORTS.JSON` 利用 case-insensitive filesystem 讓 consumer 看見、gate 卻漏綁。`reviews/` 明確排除於公開 artifact manifest 與 carousel／shorts output detection，避免 review HTML 把自己的 subject SHA 再納入 subject 造成 fixpoint。只有「標註版」逐字稿不算 final transcript，但它仍是 post-record marker，且 VOICE-05 scanner 會把它納入高召回 universe，不能拿來藏 candidate 或把流程降回 brief。Canonical transcript 命名目前只接受 basename 含「逐字稿」的 `.md`／`.txt`；SRT 接受 `.srt`。只寫 `transcript.md`／`字幕.md` 不算 canonical final，也不進 VOICE-05 transcript surface；交付請用 `ep<N>-逐字稿.md` 或 SRT。

`recording-binding.json` 內的本集音檔、draft／title targets 也會重算 SHA，缺音檔、換檔或稿件漂移直接 BLOCK。Reviewer 至少兩名；每人必須有 initial review、cross-review，以及具名 `PASS | unresolved=none`。Reviewer identity 以 NFKC、移除 Unicode `Default_Ignorable_Code_Point`、收斂空白與不分大小寫比較；肉眼相同、只插 zero-width 字元的名字仍算同一人。Peer payload SHA 只證明兩份 receipt 對彼此 frozen 內容有雙向引用，**不證明產出時序或實際先獨立後互讀**；時序與誠信仍是人類流程責任。Initial 與 cross-review 都要印由 current brief＋artifact manifest＋gate set 算出的 `REVIEW_SUBJECT_SHA256`；production subject 透過 artifact entry 的 file SHA 間接綁住 `voice05-candidates.json`，不是直接重算另一套 VOICE subject。只在同一份 JSON 填兩個名字或沿用舊 review 不算「不要 solo」。§12 當集適用的每個 gate 都要有 `pass`、具體 finding 與 current 公開 artifact 可核 quote；唯一明示例外是 current candidate count 真為 0 時，`VOICE-05` check 可用 `anchors: []`，但仍須兩份 current zero-candidate receipt。除 entry state／量測假說外，不得只引用 brief 自己，VOICE／READ 必須引用最終逐字稿或 SRT。

任意層級名稱精確為 `reviews` 的目錄是 **control-plane namespace**，只放 review `.md`／`.json`，
不得藏公開交付物。Public artifact／output walkers 仍跳過其內容以避免 subject SHA fixpoint；另一道
`findReviewDirectoryViolations(episodeDir)` guard 會遞迴檢查 root 與 nested `reviews`，對 known public
artifact shapes、transcript-like 檔與 file／directory symlink／hardlink 讓 `--init-signoff` 及 direct handoff
fail-closed。Namespace 採 strict `.md`／`.json` extension allowlist；unknown `.csv`／`.pdf`／`.webp`／
`.mp3` 也拒絕，但 `transcript-audit.json` 類 canonical review JSON 可用。這不代表 scanner／output
detector 看見 namespace 內文，也不代表那些副檔名已進全域 public detector。機械錨點是 tests
「reviews 不進 public universe，但藏 review HTML 時 direct handoff fail-closed」與「reviews guard
遞迴拒絕 public artifact 與 file/dir symlink，仍允許 canonical review md/json」。

`.git`／`node_modules` 是另一種、不可存放 episode artifact 的 **reserved namespace**。兩支 walker
共用 `ARTIFACT_DISCOVERY_RESERVED_NAMESPACES` 與 `isArtifactDiscoveryReservedNamespace`；任意層級
只要 entry exact name 命中，不論是 file、directory 或 symlink，都要 operational fail-closed；一般公開
artifact 與 structured receipt 的 hardlink 也拒絕，避免 episode 外 inode 冒充 episode-local control。
`--init-signoff` 必須在寫 candidate manifest／signoff 前 REFUSE，direct handoff 必須回 errors；正常
episode root 的 canonical transcript 仍照常掃描與綁定。這條源自 F-C1 mechanical P0：舊 subject 曾讓
藏在 reserved namespace 的唯一 final transcript 被 Audience 綁定、VOICE 卻掃成零 candidate，兩份
empty receipts 因而通過；handoff 驗 live tree，不得拿「未被 git 追蹤」當安全前提。

其餘 `reviews` 外的 episode public discovery 也不得靜默略過 symlink／hardlink，episode root 本身也
不得是 symlink：VOICE 的
`discoverVoice05Artifacts` 以 `Voice05OperationalError` 拒絕，Audience 的
`detectEpisodeOutputs`／`expectedHandoffArtifacts` 以 `AudienceArtifactOperationalError` 拒絕；
`--init-signoff` 友善 REFUSE，direct validator 回傳 errors。測試錨點是「automatic discovery 拒絕
root/nested artifact 與 public-dir symlink，一般檔案仍可掃描」與「audience public discovery 拒絕
root/nested artifact 與 public-dir symlink，direct validator 回 errors 不 throw」；reserved namespace
另由「reserved namespace 單一不變式：root/nested 的 file/dir/symlink 都是 operational failure」與
「唯一 final transcript 與 candidate 藏在 .git/node_modules 時都 init fail-closed 且不寫檔」見證。

即使同集另有合法 `.srt`，`transcript.md`／`字幕.md` 仍完全在 handoff artifact binding 與
VOICE-05 scan universe 之外；它們只算 brief 期 post-record marker。這不是「已有 SRT 就順便綁入」的
別名機制，公開內容不得放在這些未支援名稱下。

自 EP47 起，`VOICE-05` 另有 report-only candidate scanner：

```bash
node tools/audit-script-progression.mjs ep<N>
```

`audit-script-progression.mjs` 是**手動診斷 CLI**，沒有 aggregate／CI 自動 caller。EP50 起錄前
不自動掃公開 surface；final handoff 才由 audience checker 重掃 current 成品。不得把 inventory
有列檔案誤寫成 audit CLI 會自動執行。

scanner 只列出收窄的反差 thesis 與 `NO-DIRECTIVE` (b)(c) 候選；有候選仍 exit 0，只有 CLI／I/O／surface 解析失敗才 exit 2。Visible-text normalization 會移除 Unicode `Default_Ignorable_Code_Point`；Markdown／HTML／SRT rendered entity、inline styling tag 與 comment 不得把肉眼連續字拆開，HTML 相鄰 block、SRT cue 與純文字逐字稿相鄰實體行也保留中文跨行 discovery。`lint-ignore` comment 不能壓掉 VOICE-05 candidate；「標註版」也照掃。`--init-signoff` 會把 current candidate manifest 綁進 review subject；handoff 則獨立重掃，要求兩名 reviewer **各自**精確覆蓋全部 candidate、引用 current quote，並互相引用對方 structured receipt SHA。少一項、多一項、舊 hash、quote 漂移、兩人裁決不一致或任何 `rewrite` 都 BLOCK。

EP47–49 legacy 跑 `--phase brief` 時，Audience child 本身也會掃 current surface：首行有 surface就印
`VOICE-05=REPORT candidates=<n> surfaces=<n>`，無可掃 surface 則印
`VOICE-05=DEFERRED(no-scannable-artifact)`。`REPORT` 即使命中仍 exit 0；它不是語意 PASS。
`DEFERRED` 也不是「零 candidate」，只代表目前還沒有可掃的公開文字 artifact。EP50 起不把這條
legacy surface scan 接回錄音關鍵路徑。

`callback`／`recap`／`transition`／`listener_orientation` 不能只填 enum：前兩者要指回 current artifact 的另一行／段落，`listener_orientation` 要有不同於 candidate 本身的 target anchor；`transition_from`／`transition_to` 必須在 candidate 的同一 representation 前後，兩側各距 1–2 units。純文字逐字稿以非空 physical line 作 review unit，candidate location 使用 scan-time provenance，不靠 receipt 再搜尋 occurrence；單一 typed anchor 若橫跨多個 unit（尤其同時吃到 candidate）直接不成立。Supported contrast 的 `contrast_x`／`contrast_y` 必須解析到不同 current location，且至少一側落在 candidate current unit；`first_person_self_strategy` 必須另附 candidate 外的 `self_strategy_context` 與第一人稱策略 marker。Reviewer model 必須能唯一解析到已知 provider family；unknown 或同時命中多 family 的含糊字串直接 BLOCK。

Validator 另有 reason anti-copy canary：同一 reviewer 不得把去 reviewer 名、Unicode default-ignorable、空白與標點後完全相同的 reason 複製給不同 candidate；兩位 reviewer 對同一 candidate 也不得交出同樣的 normalized reason。Reviewer 名先用同一 normalization、去重並按長度降序移除，名字互為前綴或空白／連字號變體也不能逃逸。這只擋逐字／格式性複製，**不證明兩人獨立思考、理由語意不同或 anchor 真能支持裁決**。機器只驗 evidence shape、位置與 currentness，`transition` 即使符合鄰近形狀仍可能被人類亂填；reviewer 誠信永遠不是 machine PASS claim。

這個 canary **只檢查 `judgment.reason`，不檢查 `contrast.relation`**；兩位 reviewer 或多個 contrast
candidate 重用同一段 relation 仍可能通過。Relation 的具體性與語意正確性仍由 reviewer 負責。

`performance.applies`／`valuation.applies` 不是人工逃生鈕：brief 或 current 成品一旦出現追蹤績效、正負報酬、估值、便宜／偏貴或「現在能不能買」等命題，checker 會強制打開對應 gate。宣稱不適用但成品實際在講，直接 BLOCK。

機器只能證明 schema、canonical 指紋、artifact hash、gate coverage 與 reviewer receipt 完整；**不能宣稱 AI 味、口吻或受眾適配已由機器判好**。語意裁決仍由 reviewer 讀 current 成品後負責。這是含最終逐字稿／SRT 的 final handoff 控制，不冒充錄音前 script-freeze 防線；brief phase 的 `REPORT` 只讓 candidate 提早可見，不替 handoff 簽 PASS。Artifact 漂移後不得沿用 receipt：刪除 current `audience-tone-signoff.json` 與 `voice05-candidates.json`，重新 `--init-signoff`，再由兩名 reviewer 依新 subject 重做兩份 receipt。

## 12. 生成前 gate

| ID | 問題 | BLOCK 條件 |
|---|---|---|
| `AUD-01` | 受眾敘述有分 OBSERVED／INFERRED／UNKNOWN 嗎？ | 把人口、知識程度或平台行為猜成事實。 |
| `AUD-02` | 這份內容主要服務哪個 entry state？ | 沒選，或同時寫成兩篇。 |
| `AUD-03` | 第一屏／前 8 秒知道主角與衝突嗎？ | 抽象背景、框架或方法先出現。**8 秒是 `check-shorts.mjs` 的 machine gate；0–3 秒是人工編輯目標，不得升格成 BLOCK**（判準與退回理由見 `short-video-tagging.md`）。 |
| `AUD-04` | 第一次名單或內梗前已有最低背景嗎？ | 需補前集才看懂。 |
| `JOB-01` | 交付的是判讀還是研究製程？ | 主文出現四題、五關、框架或 QA 說明。 |
| `JOB-02` | 技術與新聞有接回公司、營收、獲利或下個證據嗎？ | 科普完成就結束。 |
| `VOICE-01` | 問句有立即回答、數字有 verdict 嗎？ | 連問不答或連排數字。 |
| `VOICE-02` | 「我／我們／你」符合 speech act 嗎？ | 稀釋責任、讀心或命令。 |
| `VOICE-03` | 有連續對仗、否定、防衛或格言嗎？ | AI 文案病取代真實股票故事。 |
| `VOICE-04` | 邊界只講一次且誠實嗎？ | 重複免責，或把送測寫成訂單。 |
| `VOICE-05` | 反差 thesis 與疑似受眾指令是否逐項由兩名 reviewer 對 current artifact 裁處？ | candidate coverage 不完整、receipt 不 current、結構性 retain 無跨行 anchor、雙審不一致，或任一項仍須 rewrite。 |
| `CHAN-01` | 符合載體嗎？ | 暖場進 Reel、研究表進 caption、逐字稿塞卡面。 |
| `VIS-01` | 240px 看到主角、衝突與角色嗎？ | 只有放大才能理解。 |
| `VIS-02` | 末頁有回扣開場且深色收尾嗎？ | 換無關金句，或全組色彩節奏錯。 |
| `PERF-01` | 績效題先交付完整成果了嗎？ | 封面由輸家、單週回檔或最差數字主導，累積成果被藏到後段。 |
| `PERF-02` | 績效口徑與身分誠實嗎？ | 隱藏分母／負報酬家數／截止日，或把追蹤報酬寫成持股損益、勝率、站上入選價。 |
| `VAL-01` | 漲過後有回答目前價格位置嗎？ | 只秀績效或只講營收成長，沒回答估值與財報是否撐得住。 |
| `VAL-02` | 每檔用對**估值方法**並標日期嗎？ | 整份清單硬套同一 P/E，或混用績效日、估值日與財報公告日。 |
| `VAL-03` | 低倍數有做財報品質檢查嗎？ | 把歷史低檔直接寫成便宜可買，或把偏貴直接寫成一定會跌。 |
| `MEAS-01` | 聲稱更有流量時有預註冊指標嗎？ | 只靠讚數或主觀感覺下因果結論。 |
| `READ-01` | 全文大聲念過嗎？ | 奎叔不可能自然連續說出這些句子。 |

## 13. 可量測假說

全部是 `LOW CONFIDENCE`，不叫爆款公式。

| ID | 假說 | 主指標 |
|---|---|---|
| H1 | 具名股票＋真衝突的封面，比抽象技術標題更能吸引陌生人。 | non-follower reach／reach、profile visits／reach |
| H2 | 第一次出現固定名單前補一句背景，可降低「為何是這幾檔」的理解成本。 | 每千 reach 相關留言／DM、saves／reach |
| H3 | 技術科普在後兩頁明確接回公司與財報，比純科普更有保存價值。 | saves／reach、shares／reach、profile visits／reach |
| H4 | Reels 在 8 秒內給方向性答案，比延後揭曉提高留存。 | 3 秒留存、平均觀看、50%／95% 完播 |
| H5 | 公開 callback 與對帳提示能提高熟客回訪。 | follower reach、saves／reach、下一則同系列觀看 |
| H6 | 反思問句比命令 CTA 符合品牌，互動未必較差。 | comments／reach、shares／reach |
| H7 | 一個強數字＋白話 verdict，比三組以上數字並排容易被帶走。 | saves／reach、Reels average watch |

量測紀律：每份內容先記題型、主角是否首屏、答案到場時間、payoff 頁、callback 與 CTA 類型。每個假說只設一個 primary metric。不同題材、行情與發布節奏不直接互比。沒有後台資料以前，本檔用於提高內容適配，不用來宣稱已找到爆款公式。

## 14. 信心與資料缺口

| 區塊 | 信心 |
|---|---|
| Voice constants | High：多份 owner-approved 規範與逐字稿互相支持。 |
| 目標使用情境 | Medium：規範明定沒空盯盤，但缺實際受眾調查。 |
| 新客／熟客 entry state | Medium：有實錄與當輪問題，未量化比例。 |
| 人口與投資成熟度 | Unknown。 |
| 成長與爆款因果 | Low：缺 Insights、matched pairs 與預註冊測試。 |

最小資料包：IG 的 reach、non-follower reach、saves、shares、profile visits、follows；Reels 的 3 秒留存、平均觀看、50%／95% 完播與流失點；Podcast 的 starts、平均收聽、完成率與集間回訪；去識別化留言／DM；每則內容的主角首屏、答案到場、payoff 頁、callback 與 CTA 標籤。
