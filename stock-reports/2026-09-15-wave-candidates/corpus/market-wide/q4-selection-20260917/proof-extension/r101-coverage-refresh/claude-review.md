# R101 全市場地圖「這七個方向，研究做到哪一步？」摘要核對（Claude）

日期：2026-09-20(Sun)。只讀 brief 指定的依賴鏈與 r92／r96／r97／r98；沒有遞迴 grep 歷史 HTML。只新增本檔；未改任何其他檔、未跑 `build-course-materials.mjs`、未 commit／push／deploy。**本檔是核對意見，不是簽字。**

## 0. 結論（先講）

1. **三張卡確實落後，且不是「口徑不同」可以擋掉的**：ABF載板（南電）、塑化（南亞）、低軌衛星（昇達科）。三張的落後型態不一樣，處置也不該一樣（§2）。
2. **另外四張沒有落後**（先進封裝、重電／電網、金融、醫材）。r98 華城複核反而證明現行卡文「按增資後股數計算」是對的，不必動。
3. **observer-only 新 renderer 覆寫是可實作的，而且鏈式做法已有兩個先例（r91 → r92）**。但有三個前提，任一沒滿足就不該接進 `build-observer.mjs`（§4）：(a) 要有新的 approval receipt（南亞四情境「存在」這件事，r92 當時**刻意沒發布**）；(b) `.tmp/r101-coverage/preview-fragment.html` 這份草稿的 ABF 卡**把 r91 已審核的數字文案丟掉了**，是 regression，不能照抄；(c) 既有 gate `check-research-coverage-status.py` **從 R92 接線後就已經是紅的**，這輪要決定它的去留，不能又加一層讓它更紅。
4. 頁內另有一處同類矛盾在 brief 範圍外（r90 `nanya-view.mjs` 的「估值重缺：尚缺四季盈利」），改了卡卻不改它，同一頁會自相矛盾（§3.4）。

## 1. Ground truth：現在線上到底顯示什麼

**方法**：`node` 直接 import `r92-nanya-forward/coverage-refresh.mjs` 呼叫 `renderR92ResearchCoverage()`（純讀、approval sha 全過），再與 R97-map 封存的線上頁 `完整備課網站驗收/2026-09-20-R97-map/live-market-observer.html.gz` 的 `<section id="research-coverage">` 逐 byte 比對：**2073 bytes，IDENTICAL**。所以下面引的文案就是線上現況，不是舊底稿。

呼叫鏈（`pipeline/build-observer.mjs` L10）：
`research-coverage-view.mjs`（底稿：label 表 + notes 表）→ `r91-q4-audit/coverage-refresh.mjs`（錨點替換 ABF、塑化兩句）→ `r92-nanya-forward/coverage-refresh.mjs`（再把塑化那句換成兩段＋四個連結）→ observer。
Frozen consumer `lecture/新手投資講座/factor-status-view.mjs` L6 直接 import 底稿 `renderResearchCoverage`，不經 r91／r92。

| 卡 | 線上 eyebrow（來自底稿 `labels[category]`） | 線上文案（節錄） | 文案來源 |
|---|---|---|---|
| 先進封裝｜台積電 | 條件試算 | 台積電已有條件試算；日月光另有四季盈利模型… | 底稿 notes |
| ABF載板｜欣興 | 條件試算 | 欣興第二季業外收益約89.25億元，占稅前獲利57.3%。…**南電、景碩另查。** | r91 替換句 |
| 重電／電網｜華城 | 條件試算 | 華城按增資後股數計算；訂單何時出貨、驗收，決定何時變成獲利。 | 底稿 notes |
| 金融｜凱基金 | 淨值估價 | 凱基金以淨值、ROE與獲利品質比較… | 底稿 notes |
| 醫材｜視陽 | 年度預估換算 | 視陽將兩家券商年度預估各自換成同一期間… | 底稿 notes |
| 塑化｜南亞 | **待建盈利模型** | 看南亞獲利，先看電子材料與塑化本業…／南亞列入待驗候選：…永豐…350元…47.06%… | r92 `coverage-copy.json` |
| 低軌衛星｜昇達科 | 條件試算 | **昇達科已有試算**，併購收入、少數股權與一次性補償需要分開確認。 | 底稿 notes |

eyebrow 全部來自 `research-coverage-status.json` 的 `category` 欄經底稿 `labels` 對照；r91／r92 都只換 `<p>` 內文，**沒動過 eyebrow**。這點決定了南亞那張的問題型態（§2.2）。

## 2. 逐項核對

每項固定五欄：現行文案 → 落後了什麼（來源檔）→ 對「只是口徑不同」的裁決 → 可採用短文案 → 不可升格的結論。

### 2.1 ABF載板｜欣興（南電段）— 落後：同一頁下方已有南電三組情境

**現行**：「…南電、景碩另查。」（r91 替換句）
**已發生的事**：
- `r97-nandian-quarter-bridge/model.json`：`code 8046`，window `2026Q3+2026Q4+2027Q1+2027Q2`，`price_basis.close 1100`，`status RESEARCH_SENSITIVITY_NOT_ADOPTED_FOR_RANKING`。三組展示情境（`price_table_vs_1100.named`）：`mid/plateau` 四季 EPS 22.86、30x 686 元（−37.7%）；`high/continued_ramp` 29.11、873 元（−20.6%）；`stress_q4_plus30/continued_ramp` 31.06、932 元（−15.3%）。
- `r97-nandian-quarter-bridge/coverage-approval.json`：`APPROVED_RESEARCH_DISPLAY_ONLY`，scope「scenario display; no scoring or teaching changes」。
- `r97-nandian-quarter-bridge/publication-receipt.json`：`PUBLISHED_RESEARCH_DISPLAY_ONLY`，URL `…/market-observer.html#nandian-quarter-bridge`。線上頁封存檔內確認有 `id="nandian-quarter-bridge"`。
- `build-observer.mjs` L7／L102：`renderNandianBridge()` 就排在 `renderResearchCoverage()` 之後幾個區塊。

**「只是口徑不同」成立嗎？不成立。** 「另查」在 r91 語境是「尚未研究」（`coverage-refresh-evidence.json` 的 1303 條目寫法同型），不是「看別處」。同一份 HTML 上面說「另查」、下面給三組四季 EPS 與價格，這是**同一 surface 內的事實矛盾**，不是研究段落各自口徑。而且 `research-coverage-status.json` 該卡 `coverage_claim` 寫「南電 8046 and 景碩 3189 remain unmodeled」，對照同檔 `category_definitions.conditional_bridge`（「A same-window EPS bridge exists, but … remains incomplete」），r97 之後 8046 已符合 conditional_bridge 的定義，「unmodeled」照該檔自己的字典已經不對。

**可採用短文案**（只換「南電、景碩另查。」這一句，前面 r91 的 89.25億／57.3%／3億元**必須保留**）：
> 南電已另做三組四季成長情境（見下方「南電：產品升級已到獲利，價格還要算」），只供研究展示，不進評分；景碩仍待補。

**狀態標籤**：eyebrow 維持「條件試算」（那是欣興的 category，r97 沒改欣興任何東西）。如果要在 eyebrow 帶南電，建議「條件試算・南電另有三組情境」，不要用「南電三組情境」單獨當標籤——eyebrow 是代表股的分類，不是方向內全部公司的分類。

**不可升格**：不得寫「南電已建模型」「可比」「達 40%」；r97 README 明寫「本網格內達 +40% 的比例 0%（不是市場排除、不是機率）」、「任何一格的同窗模型價進 observer 或評分」屬「建議不採用」。三組情境的數字本身不該搬進這張卡（下方區塊已有，重複印是第二個出處）。

### 2.2 塑化｜南亞 — 落後：eyebrow「待建盈利模型」與 r92 四情境不符；但 r92 當時是刻意不發布

**現行**：eyebrow「待建盈利模型」（`category: unmodeled`）＋ r92 兩段事實文案（八月營收結構、350 元外部目標）。
**已發生的事**：
- `r92-nanya-forward/scenario-results.json`：`status RESEARCH_SENSITIVITY_NOT_APPROVED_FORECAST`，window 2026-07-01(Wed)–2027-06-30(Wed)，四情境 `four_quarter_eps`：景氣深度回落 8.50／景氣回落 10.77／Q3營收水準持平 16.02／持續成長 19.66；`build-scenarios.py` 可重跑，`check-scenarios.py` 驗會計平衡。
- `r92-nanya-forward/STATUS.md`：「可作內部敏感度；尚非正式估值。待完成：合理倍數比較及敏感度模型的正式採用審核」、「內部敏感度草稿（非已發布的事實補正）：coverage-draft.mjs，尚未接進正式builder」。
- `r92-nanya-forward/coverage-approval.json`：scope `FACTUAL_COVERAGE_ONLY`，`does_not_approve`：forward PE selection／40%-50% core candidate qualification／teaching changes。
- `r92-nanya-forward/coverage-draft.mjs` 檔頭：「Draft consumer only. Not imported by the live observer builder.」
- `r91-q4-audit/coverage-refresh-evidence.json` 1303 條目：`forward_operating_model: not_established`, `category: unmodeled`——這是 r91 時點的判定，r92 之後沒人回頭改。

**「只是口徑不同」成立嗎？一半成立、一半不成立。**
- 成立的那半：如果「待建盈利模型」讀成「尚未有**正式採用**的模型」，那 r92 自己也說「尚非正式估值」，標籤沒錯。
- 不成立的那半：`research-coverage-status.json` 對 `unmodeled` 的定義是「**No reproducible same-window earnings numerator exists** in the cited corpus」。r92 有可重跑的同窗四季 EPS，這個定義已經不成立。照該檔自己的字典，南亞現在是 `conditional_bridge`（「bridge exists, but … accounting decomposition remains incomplete」——2408 餘差未對帳、NCI 12.5% 代理、稅率區間，全在 STATUS.md）。**標籤與它自己的定義打架，這不是口徑，是過期。**
- 但要注意：r92 那輪是**知道有四情境、也做了 draft renderer、仍決定不接進 builder**。所以「補這句」不是修漏，是**推翻 r92 的一個顯性決定**，要有新的 approval receipt，不能沿用 r92 的 `coverage-approval.json`（它綁的是 FACTUAL_COVERAGE_ONLY 的 copy sha）。

**可採用短文案**（在 r92 兩段與連結**之後**追加一段，r92 原文一字不動——因為 r92 renderer 用 `split(old).length !== 2` 錨點守著，且 approval 綁 copy sha）：
> 研究側已另算四種營運條件下的四季每股盈餘（8.50、10.77、16.02、19.66 元），只是敏感度，沒有分配機率、沒有選倍數；350 元外部目標和這套試算分開看，正式估值仍待核定。

四個數字要不要印，是 root 的判斷；印的話來源綁 `scenario-results.json` sha＋`/scenarios/N/four_quarter_eps` pointer，不要手抄。

**狀態標籤**：兩個選項，二選一，我傾向 A：
- A. eyebrow 改「條件試算（內部敏感度）」——沿用底稿字典的既有詞，讀者跟其他卡對得上。
- B. 草稿寫的「南亞：敏感度已算・估值待補」——白話但脫離字典，七張卡只有它一張用自由文字。
**不建議**：改 `research-coverage-status.json` 的 `category`。那會動 `summary.by_category` 計數，而且 frozen consumer（課程 factor-status）直接讀底稿，等於改了凍結教材面。

**不可升格**：不得寫「已建盈利模型」（那是 `operating_model` 的 label）、不得出現倍數或目標價、不得把 350 元跟 16.02 併在一句算價差（`claude-review-correction.md`：「不得用舊 15 倍反推排除，也不得反推合格」）、不得寫「候選合格」或任何 40–50% 字眼。

### 2.3 低軌衛星｜昇達科 — 落後：「已有試算」指的橋已被 R96 降為歷史情境

**現行**：eyebrow「條件試算」＋「昇達科已有試算，併購收入、少數股權與一次性補償需要分開確認。」（底稿 notes，R18 時寫的）
**已發生的事**：
- `r96-valuation-adoption/proposal.json` `after.valuation`：`baseUpsidePct: null`、`comparable: false`、`multipleQuality: "missing"`、`multipleSourceTier: "無可比倍數"`、basis「同窗估值重估中。舊563.32元保留為歷史情境；Q3、Q4收入假設已更新。沿用舊2027H1假設與35倍時，敏感度仍低於2026-09-18(Fri)收盤1,565元；併購後歸母獲利、稀釋股數及2027H1尚待重建。」headline「低軌衛星新單重啟；現價仍高於35倍研究情境，歸母估值待補。」
- `apply-current-valuations.mjs` L22：`if (newValue.comparable !== false || newValue.baseUpsidePct !== null) throw`——R96 在程式層就禁止引進新估值。
- `3491-change-ledger.json` Profit bridge 列：「Neither old nor new should be described as a completed acquisition-adjusted parent EPS forecast.」
- `publication-receipt.json`：`PUBLISHED_OBSERVER_ONLY`。線上封存頁的評分區已顯示「同窗估值重估中。舊563.32元保留為歷史情境…」。

**「只是口徑不同」成立嗎？不成立，但落後程度最輕。** 「已有試算」字面上仍是真的（R18 `models/9` 還在：16.09 × 35 = 563.32，`CONDITIONAL_MODEL_BELOW_40`）。問題是同一頁評分區說「重估中／無可比倍數」，這張卡卻用現在式「已有試算」＋eyebrow「條件試算」，讀者會以為現在有一條可用的橋。R96 `decision_basis` 明寫舊算術「should not stand as a current strong exclusion claim」——這張卡把它當現況陳述，正是 R96 要撤的那種用法。

**可採用短文案**（整句替換底稿那句）：
> 昇達科的舊四季試算保留為歷史情境，已撤出現行可比估值；新的營收情境已補入研究，但併購後歸母獲利、少數股權與2027上半年還沒接完整。

草稿 `preview-fragment.html` 的這張與上面幾乎相同，**可採用**。

**狀態標籤**：eyebrow「條件試算」保留會誤導（它對應的 R18 橋已不可比）。建議「條件試算（歷史）・同窗估值待重建」——保留字典詞再加狀態。草稿的「重缺：同期間估值待重建」也可以，「重缺」與 r90 nanya-view、r93 卡的用詞一致。

**不可升格**：不得把 61x／2,557 元那篇未具名美系外資搬進來（`3491-change-ledger.json forbidden_shortcuts`：「Do not swap 61x 2027 into the older NTM EPS.」）、不得寫新營收情境「證明」40–50%、不得改四因子／催化（apply-current-valuations.mjs 在程式層鎖死）。

### 2.4 重電／電網｜華城 — 沒有落後，r98 反而是這張卡的證據

**現行**：「華城按增資後股數計算；訂單何時出貨、驗收，決定何時變成獲利。」
**r98 核對**：`r98-huacheng-eps-review.md` §1「r18 的 2026H2–2027H1 橋（14.27）與目標價 427.98 沒有算錯分母。`r18-unmodeled-directions-20260918.py` line 439 `sh = 347468929`」；`r98-huacheng-primary/root-findings.md`「這輪尚無證據要求改動該公開估值算式」；`review-receipt.json` `status RESEARCH_RECONCILIATION_COMPLETED_NOT_PUBLISHED`。
**裁決**：卡文正確、r98 未發布，**不改**。若 root 想加一句「上半年官方 EPS 6.52 是配股前股數，比較時要對齊」，那是新增資訊，要走 r98 自己的 display approval，不該夾在本輪。`r97-huacheng-window-audit.md` 只影響 r93 外部目標卡的可比性，不影響這張。

### 2.5 先進封裝、金融、醫材 — 沒有落後

r92／r96／r97／r98 都沒碰這三個方向。線上文案與 `research-coverage-status.json` 的 `coverage_claim`／`limitations` 一致（3711「不加到台積電評分」、2883 PB 不算 EPS 模型、6782 兩券商各自換算）。不動。

## 3. 對 `.tmp/r101-coverage/preview-fragment.html` 草稿的審查

用 node 把草稿與線上 render 逐 `<article>` 比對：先進封裝／重電／金融／醫材 SAME；ABF載板／塑化／低軌衛星 CHANGED；七張都在。三張 CHANGED 的判定：

### 3.1 ABF 卡：regression，不能照抄

草稿把整段換成「欣興先拆本業與業外；南電已另完成未來四季的三組成長情境…景碩仍待補盈利模型。」——**r91 已審核的三個數字（第二季業外約89.25億元、占稅前獲利57.3%、未來每季業外設3億元）全被拿掉**，退回比 r91 更模糊的版本。r91 那句是綁 `coverage-refresh-evidence.json` 的 `r90-abf/research.json` sha 的。正確做法是只換「南電、景碩另查。」這一句（§2.1）。
另外草稿 eyebrow「欣興條件試算・南電三組情境」把方向內第二家公司寫進代表股的分類標籤，見 §2.1 的保留意見。

### 3.2 塑化卡：文案可以，但需要新 approval，不能沿用 r92 的

草稿保留 r92 兩段與連結、末尾追加「已另完成四種內部盈利敏感度；合理倍數與正式採用仍待核對，外部350元目標和這套試算分開看。」——內容與 §2.2 邊界一致，**可採用**。但這句的存在本身推翻 r92「不接進 builder」的決定，需要獨立 approval receipt（copy sha＋renderer sha＋scenario-results.json sha），並在 receipt 的 `does_not_approve` 重抄 r92 那三條。eyebrow 見 §2.2 A／B。

### 3.3 昇達科卡：可採用

見 §2.3。唯一建議：eyebrow 若用「重缺：…」，其他六張仍是字典詞，讀者要能分辨「重缺」是狀態不是分類；或用「條件試算（歷史）・同窗估值待重建」。

### 3.4 草稿沒處理、但改了會露出來的頁內矛盾

線上頁 `#nanya-research`（r90 `nanya-view.mjs`）寫「**估值重缺：尚缺四季盈利與同窗口倍數**，維持未進優先名單」。塑化卡若改成「已另算四種四季 EPS」，同一頁上面一個區塊說「尚缺四季盈利」、下面一張卡說「已算」。r90 在 brief 範圍外、有自己的 sha 守衛（`r89-nanya/research.json`），本輪不該動它；但 root 要決定：要嘛同輪把 nanya-view 那半句改成「尚缺同窗口倍數」（要另一個 approval），要嘛塑化卡的文案明寫「敏感度」而非「盈利」以避開字面衝突。我傾向後者，本輪範圍不擴。

## 4. 可否實作「observer-only 新 renderer 覆寫」

**可以，前提三條。** 設計本身沒問題：

- **鏈式接法有兩個先例**：`r91-q4-audit/coverage-refresh.mjs`（import 底稿、錨點替換、evidence sha）與 `r92-nanya-forward/coverage-refresh.mjs`（import r91、approval sha 綁 copy＋renderer＋review、`split(old).length !== 2` 錨點守衛、`preview` 旗標）。R101 照 r92 的殼寫，import `renderR92ResearchCoverage`，三個錨點：`南電、景碩另查。`／r92 第二段末尾的 `</p>`＋連結段（追加用）／底稿昇達科整句。任何錨點不是恰好一次就 throw。
- **接線只改一行**：`build-observer.mjs` L10 的 import 來源從 r92 換成 r101，`as renderResearchCoverage` 別名要保留（見下一條）。
- **frozen consumer 結構性不受影響**：`lecture/新手投資講座/factor-status-view.mjs` L6 直接 import 底稿，r91／r92／r101 對它都不存在。課程頁會繼續顯示「待建盈利模型」與「已有試算」——兩個 surface 從此分歧，這是用戶凍結決定的必然結果，receipt 要明寫。
- **評分與模型入選不會被碰**：`research-coverage-status.json` 不改（`summary.by_category`、`score_effect: none` 原封）；`applyCurrentValuationPolicy`、`buildReviewedScores`、`scoreDirections` 都不在這條鏈上。

**前提 1 — 新 approval receipt**：仿 r92 `coverage-approval.json`：`status`、`scope: FACTUAL_COVERAGE_ONLY`、`copy_sha256`、`renderer_sha256`、`review_sha256`（綁本檔或 root 的複核檔）、`sources`（r97 `model.json`／`coverage-approval.json`、r92 `scenario-results.json`、r96 `proposal.json` 各綁 sha）、`does_not_approve`（forward PE selection／40–50% qualification／teaching changes／score or ranking changes／category change in status JSON）。沒有這份，renderer 應該 throw，跟 r92 一樣 fail closed。

**前提 2 — 別用草稿的 ABF 段**：§3.1。

**前提 3 — 既有 gate 已紅，要決定去留**：`proof-extension/check-research-coverage-status.py` 我實跑，python exit 1：
```
FAIL: consumer import missing: docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/build-observer.mjs
```
原因：`research-coverage-status.json` 的 `consumer_wiring.consumers[1].import_literal` 是 `./research-coverage-view.mjs`，但 `build-observer.mjs` 從 R92 起就 import r92 的 refresh（`grep -c "./research-coverage-view.mjs"` 回 0）。**這個 gate 從 R92 接線那天就是紅的，沒人注意，因為它沒接在任何 CI／timer 上**（工具存在≠工具會跑）。R101 再往上疊一層不會讓它更紅，但也不該假裝它還在守。兩個選項：(a) 同輪把 `import_literal` 改成 r101 的路徑並保留 `call_literal` 計數（gate 恢復有牙，但改了 status JSON 一個非分類欄位，要在 receipt 標明）；(b) 不動，receipt 明寫「此 gate 自 R92 起紅、本輪未修」。**不可以做的是**：把 gate 的 `import_literal` 檢查拿掉。

**實作時要驗的四件事**（不是我做，寫給 root 對照）：七張 `data-coverage-direction` 仍為 7 且順序不變；r92 approval 仍過（R101 不得改 r92 任何檔）；1280／390px 無溢出（r92 STATUS 的既有驗法）；render 結果不含「已建」「可比」「40%」「合格」四個 token（一行 grep 就能當 tooth）。

## 5. 一句話對 brief 初判的裁決

- 「ABF摘要仍南電另查，但已三情境」——**成立**，同頁矛盾，改一句即可。
- 「南亞有前瞻情境但標籤待建盈利模型」——**成立但要分兩層**：照 status JSON 自己的定義標籤已過期；但 r92 是刻意不發布，補上去要新 approval，不是修漏。
- 「昇達科舊條件橋已於 R96 撤出現行可比卻摘要仍說已有試算」——**成立**，落後最輕，草稿文案可用。
- 「observer-only 新 renderer 覆寫、保留 frozen consumer、不改評分」——**可實作**，條件見 §4；草稿 ABF 段要退回重寫；既有 gate 已紅要處置。

本檔不代任何人簽字；GO／NO-GO 由 root 在 receipt 上寫。

## 6. 補記：root 已在同時段做出 `proof-extension/r101-coverage-refresh/`，逐檔對照

寫完 §0–§5 後發現 root 已建 `r101-coverage-refresh/`（`copy.json`、`coverage-view.mjs`、`root-review.md`、`verification.json` `LOCAL_PREVIEW_PENDING_CLAUDE`、`next-research-gap.md`），`build-observer.mjs` 尚未 import 它（grep `r101` 零筆），未發布。我用 node 純讀呼叫 `renderCurrentResearchCoverage()`：六個來源 sha 全過、輸出與 `.tmp/r101-coverage/preview-fragment.html` **逐 byte 相同**（2183 bytes），七張卡齊；兩張截圖（1280／390）我用眼睛看過，排版沒溢出、南電連結在。**所以 §3 對草稿的三條裁決，就是對這個 renderer 的裁決**。接進 builder 前要處理：

| # | 嚴重度 | 位置 | 問題 | 處置 |
|---|---|---|---|---|
| 1 | **BLOCK** | `copy.json` ABF 條目沒有 `append: true` | 整張卡被換掉，r91 已審的「第二季業外收益約89.25億元、占稅前獲利57.3%、每季業外設3億元」三個數字消失（render 後 `includes('89.25')` 為 false，截圖亦確認）。這是把已審核事實退回成模糊句，跟本輪「補落後」方向相反。 | `coverage-view.mjs` 加一種 `replace_sentence` 操作（`from`／`to`，`split(from).length !== 2` 守衛），ABF 只把「南電、景碩另查。」換成 §2.1 那句；不要整卡重寫。 |
| 2 | **BLOCK** | 無 approval receipt | renderer 只綁六個**上游**來源 sha，沒有綁 `copy.json` 與 `coverage-view.mjs` 自己的 sha；任何人改 `copy.json` 文案，線上就跟著變，沒有收據。r92 的殼有 `coverage-approval.json`（copy_sha256／renderer_sha256／review_sha256，不符就 throw）；r101 沒沿用。`verification.json` 的 `LOCAL_PREVIEW_PENDING_CLAUDE` 也不被 renderer 讀，等於裝飾。 | 補 `coverage-approval.json`，照 r92 三個 sha＋`does_not_approve`，renderer 非 preview 模式不符就 throw。 |
| 3 | 應修 | `copy.json.sources` 綁錯層 | 南亞綁 `STATUS.md`／`scenario-review-round2.md`（散文），沒綁 `scenario-results.json`（四情境的機器可讀原件）；昇達科綁 `adoption.json`／`3491-change-ledger.json`，沒綁 `proposal.json`（`comparable:false`、`baseUpsidePct:null` 真正住的地方）。散文變了 sha 會擋，但 sha 擋的是「散文」不是「事實」。 | 加 `scenario-results.json`（`RESEARCH_SENSITIVITY_NOT_APPROVED_FORECAST`）與 `r96/proposal.json` 兩個 sha。 |
| 4 | 應修 | 既有 gate 紅 | 同 §4 前提 3：`check-research-coverage-status.py` 已 `FAIL: consumer import missing`，`root-review.md` 沒提。 | 接線那一輪一併決定 (a)／(b)，receipt 明寫。 |
| 5 | 應記 | 頁內矛盾 | 同 §3.4：r90 `nanya-view.mjs`「估值重缺：尚缺四季盈利與同窗口倍數」與塑化卡新句「已另完成四種內部盈利敏感度」同頁對打。root 的文案用「敏感度」而非「盈利模型」，字面上避開了一半；「尚缺四季盈利」那半仍在。 | receipt 記為已知殘留，或另案改 r90（要它自己的 approval）。 |
| 6 | 可接受 | eyebrow 自由文字 | 三張卡的 eyebrow 改成自由文字（「欣興條件試算・南電三組情境」「南亞：敏感度已算・估值待補」「重缺：同期間估值待重建」），其他四張仍是底稿字典詞。截圖看起來沒有違和，「重缺」與 r90／r93 用詞一致。接受；但 §2.1 的保留意見仍在：ABF eyebrow 把第二家公司寫進代表股標籤。 | root 判斷。 |
| 7 | 備註 | 禁詞 tooth | 我提議的四 token grep 對「已撤出現行**可比**估值」誤中（否定句）。tooth 要改成片語：`已建模型`／`可比估值。`（句尾）／`40%`／`合格`，或用「句中不含撤出」條件。 | 寫 tooth 時注意。 |

`root-review.md` 的三段方向判斷（ABF「南電另查」過時／南亞不披露 EPS 情境數字、不指定倍數／昇達科區分舊試算與現行缺口）與我 §2 一致，**分歧只在 #1 的實作方式與 #2 的收據**。`next-research-gap.md` 把昇達科三段缺口（巨頻合併期間與 NCI／CB 與稀釋股數／2027H1 分季）列為下一個影響選股的缺口，與 `3491-change-ledger.json` 一致，沒有升格用語。

**我的裁決（不是簽字）**：#1、#2 修完再接 `build-observer.mjs`；#3、#4 同輪處理；#5 至少記進 receipt。修完後我可以再對 render 結果與 receipt 做一次核對。
