# EP50 Q4 5%／10% 裁定：R2 delta 敵意複核（Claude）

- 複核時間：2026-08-29(Sat) 12:30–13:0x（Asia/Taipei）
- 複核對象：**current working-tree bytes**（repo `docs/self-media`，HEAD `84f00ab` "fix(podcast): complete EP50 post-recording assets"，2026-08-29 11:22:32）
- R1 報告：`.tmp/ep50-q4-rule-review/claude-review.md`
- 本輪限制遵守：唯讀；**沒有** `cp -l`／`cp -Rl`／hardlink／mutation test；沒有還原或整理他人變更
- 進場與離場都量過 dirty worktree：`git status --porcelain | wc -l` ＝ **180 → 180**

---

## VERDICT: PASS（有條件）

R1 的兩個 P0 都真的關掉了，不是換句話說：

1. **P0-2（事後改尺沒對外揭露）已修**。卡②現在直接印出原尺、新尺、興勤失準→平手、42.9%→50.0%，而且明寫「對主持人有利」；show notes 同一句也上了。
2. **P0-1（④ 揭露數字與 gate 紅）已修**，但**修法跟 R1 主張的方向相反** —— 不是把數字改成 14 筆，而是把語意用 `beforeEpisode` 釘死成「只算本集之前發過的 ④」。我複核後**撤回 R1 的「應為 14 筆」**，理由見 §5.1；但我**不接受 Codex 給的理由**，那個理由是壞的，見 §5.2。

沒有 P0。條件只有一條：

> **`check-card-source-alignment.mjs ep50` 現在是 exit 1**，原因是這台機器沒有 ffmpeg，13 張 PNG 的像素 hash 無法跟 receipt（`ffmpeg_rgba_pixels`）比對。**這不是畫面變了**，但也代表「PNG ↔ 資料源」這條綁定**在我的環境裡沒有被驗證過**。我對圖的簽字只到「肉眼看過 1080／240，內容與 HTML 相符」，不到「二進位綁定成立」。發布前要嘛在有 ffmpeg 的環境重跑，要嘛依鐵律 18 附上驗證者環境 manifest。**不要用 `--record` 蓋掉**（工具自己也這樣寫）。

---

## §1 逐項必驗（brief 7 項）

### 1. `q4ReturnBandProblems()` 缺 `large_hit_policy=none` 會不會 BLOCK — ✅ 會

- `tools/lib/q4-return-band.mjs:11-13` — `if (profile?.large_hit_policy !== 'none') problems.push(...)`，而且放在 `threshold` typed 檢查**之前**，所以 profile 連 threshold 都沒有時也會先報這一條。
- `tools/lib/q4-return-band.mjs:34-35` — `evaluateQ4ReturnBand` 開頭就 `q4ReturnBandProblems()`，非空即 `throw new TypeError`。
- `tools/compute-verdicts.mjs:692-700` — Q4 band 分支把 `evaluateQ4ReturnBand` 包在 try/catch 裡，catch 是 `console.error(...)` + `process.exit(1)`。**不是吞掉，不是降級成 data_pending。**
- reveal 側 profile 真的會走這條路：`tools/compute-verdicts.mjs:812-813` 的 `evaluateProfile(prof, ...)`，`prof` 來自 `:762` 的 `adjudicationSnaps[profileId] || revealSnaps[profileId]`，也就是 `ep50/reveal-adjudication.json` 的 `profile_snapshots`（`ep50/reveal-adjudication.json:37` 有 `"large_hit_policy": "none"`）。
- live witness：`node tools/compute-verdicts.mjs ep50 --verify` 的 trace 印出 `effective quadrants-v2.q4-divergence-avoid@3: individual_total_return_adjusted_pct=5.680473% → 平手`，這行在 `compute-verdicts.mjs:700`，只有 `evaluateQ4ReturnBand` 沒 throw 才印得出來。所以那份 reveal-side profile **確實**穿過了 `q4ReturnBandProblems`。
- 測試：`tools/lib/q4-return-band.test.mjs:36-37` —— `delete missingLargeHitPolicy.large_hit_policy` 之後 `assert.match(..., /large_hit_policy=.*none/)`。

R1 的 P1-1 關掉。**殘留見 §2 的 P2-1**（只有 unit 層的證據，沒有「reveal-side 缺旗標 → `compute-verdicts` exit 1」的端到端 witness；本輪禁 mutation，我不自己造）。

### 2. 卡②是否明確公開四件事 — ✅ 全在

`ep50/下週族群風向/EP50-下週族群風向.html:72`：

```
錄後改尺（對主持人有利）｜原尺：贏大盤逾 2 個百分點＝失準；新尺：個股總報酬 5%–10%＝平手。興勤失準→平手，命中率 42.9%→50.0%。
```

四項逐一對照：EP48 原尺 ✅、錄後新尺 ✅、興勤失準→平手 ✅、42.9%→50.0% ✅、「對主持人有利」✅。
show notes 同步：`ep50/title-and-description.md:11`「…這是對我有利的事後改判，我直接講明。」

我獨立重算過這兩個百分比（§3.1）：**42.9 與 50.0 都是對的**。

**但這句話沒有牙**，見 §2 的 P1-1。

### 3. `deriveQ4Disclosure(..., {beforeEpisode:'EP50'})` 的三個性質 — ✅ 全成立

- **嚴格只納 `< EP50` issuance**：`tools/lib/biaotai-disclosure.mjs:161-166` 的 `eligiblePublishedFile` ＝ `issued_at <= effectiveAsOf && episodeNumber(dir) < beforeEpisodeNumber`。`ep50/published-calls.json` 因為 `50 < 50` 為偽而被排除。
- **仍容許 EP50 verdict 替 EP48 開獎**：`:175-179` 的 `verdictCutoffNumber = beforeEpisodeNumber(50)`，`relevantVerdictFiles` 收 `episode <= 50`，所以 `ep50/verdicts.computed.json` 進得來。我用第一手資料獨立驗過：EP48-2316／EP48-2428 的 verdict provenance 就是 ep50（§3.2 表最後兩列）。
- **future verdict 不污染**：同一條 filter 把 `> 50` 的 verdict 檔擋在外；而且 `:208` 的 `if (!includedCallIds.has(callId)) continue` 讓 EP50 自己的 ④ call（EP50-6515 穎崴、EP50-5274 信驊）即使有 verdict 也進不了母體。
- 測試對應：`tools/lib/biaotai-disclosure.test.mjs`「beforeEpisode 排除本集與未來 issuance，但保留本集替前集開出的 verdict」「asOf 納入 cutoff 當日 ledger，排除 cutoff 後 ledger 與尚不可見 verdict provenance」，兩支都綠。

### 4. consumer gate 的 authority 綁定與 canonical 驗證 — ✅ 全做到

`tools/check-biaotai-card-disclosure.mjs`：

| 要求 | 錨點 | 結果 |
| --- | --- | --- |
| authority ＝ prior ledger | `:63-64` `deriveQ4Disclosure(podcastDir, { asOf: scan.metadata.selection_week_end, beforeEpisode: 'EP50' })` | ✅ |
| canonical card-data 唯一 | `:93-97` `q4CardDataFiles(epDir)` 必須 `length === 1` 且等於 `card_source` 的 sibling | ✅ |
| episode 相符 | `:98-100` | ✅ |
| pin current scan SHA | `:101-103` `cardData.generated_from['biaotai-scan.json'] !== sha256(scanPath)` → throw | ✅ |
| 不得回寫／fallback 到 selection-time scan | `:104-106` 明文 `不得 fallback 到 selection-time scan`；`:107` 才把 carrier 換成 card-data | ✅ |
| canonical HTML | `:69-85` 從 `published-calls.json.card_source` 取，檢查在 `ep50/` 內、是 HTML、realpath 沒被 symlink 帶走；`:109` `htmlFiles = [cardHtml]`（**不是**掃整個 epDir）；`:124-126` 文字覆蓋檢查 | ✅ |
| 過期即紅 | `:113-120` `isDeepStrictEqual(carrier, authoritative)` 不成立就 throw，訊息帶 `as_of` 與 `before_episode` | ✅ |

我另外驗了兩件 brief 沒問的：

- `ep50/published-calls.json.card_html_sha256 = 239c6a75…` 與 current HTML 我自己 `shasum -a 256` 出來的值**逐字相符**。
- `card_source` 空掉會走 legacy fallback（`:65-66`）—— 但 `tools/verify-published-calls.mjs:32-33` 會先擋（`card_source 不存在` → error）。也就是這個 fallback 是被**另一支** gate 關上的，不是被自己關上的。今天沒事，記為低度耦合風險。

測試對應：「卡面即使與 stale scan 一致，consumer gate 仍須對第一手發布帳 fail closed」「canonical card-data 可承接 current ruling，但必須唯一並 pin current scan」，兩支都綠。

### 5. global policy checker 的 selection-time scope 與 baseline 重算 — ✅ 成立，而且有 live 反證

`tools/check-biaotai-disclosure.mjs`：

- `:30` `pinnedScope = policy.q4_disclosure_payload.record_source`；`:36` 非 `--write` 時 `publishedCallScope = pinnedScope.published_calls` → **canonical policy 自己宣告的 selection-time scope**。
- 完整前綴驗證在 `tools/lib/biaotai-disclosure.mjs:77-82`：`requested` 必須逐項等於 `available.slice(0, n)`，跳檔／重排／未知路徑一律 throw。
- scope 最大 `window.end` 當 asOf：`tools/lib/biaotai-disclosure.mjs:150-159`。canonical policy 的 `record_source` **沒有** `as_of`／`before_episode` 欄，所以 `asOf` 是 undefined，走的正是這條 max-window.end 分支。
- `verdictBasis: 'baseline'`：`tools/check-biaotai-disclosure.mjs:41`；語意在 `tools/lib/biaotai-disclosure.mjs:293-298` —— **只有 scope 邊界那一集（EP50）退回 baseline**，更早集數的 owner ruling 已經在 freeze 時被吸收。`:86-97` 的 `verdictForBasis` 還加了 fail-closed：有 `post_result_ruling` 卻缺合法 `baseline_verdict` → throw。測試「frozen scope 遇到事後裁定卻缺 baseline_verdict 時 fail closed」綠。
- **policy／scan bytes 沒有為事後裁定回寫**，這一條我用 git 反證，不是讀宣告：
  - `podcast/data/biaotai-policy-q34-r6-2026-08-09.json` 最後一次 commit ＝ `41cbf69`（**2026-08-28 23:43:19**，早於 2026-08-29 的 owner ruling），`git diff` 對 HEAD **空**。
  - `git show 41cbf69:…` 取出的 `q4_disclosure_payload.historical_record` ＝ `{12,12,0,tie 0,denom 12,hit 8,miss 4}`，與 current bytes **逐欄相同**。
  - `podcast/ep50/biaotai-scan.json`、`podcast/ep50/selection-first-pass.json` 對 HEAD 都 clean。
  - 也就是說：**owner ruling 發生前後，這份 frozen policy 重算出來一個字都沒變。** 這是真的 witness，不是宣稱。
- 本集 current card 用 effective：card-data／HTML 印 `8 中、1 平手、3 失準`（effective），policy 印 `8 中、0 平手、4 失準`（baseline）。兩者**應該**不同，而且不同的地方正好只有興勤那一筆。
- EP50 自己的新 ④ calls 不算自己的 prior history：見 §1.3。

### 6. 公開表面舊尺殘留 — ✅ 活文件已清乾淨，歷史原話正確保留

| 檔案 | current 內容 | 判定 |
| --- | --- | --- |
| `ep50/research.md:12` | 同時列 baseline 42.9% 與 effective 50.0%，明寫「對主持人有利的事後改判」 | ✅ 已修 |
| `ep50/research.md:22` | 興勤「平手（原尺失準）」 | ✅ |
| `ep50/rundown.md:27,30` | 「原尺是四檔失準、42.9%；錄後新尺…這是對主持人有利的改判」 | ✅ 已修 |
| `ep50/title-and-description.md:11` | 公開描述本體含完整揭露 | ✅ |
| `ep50/title-and-description.md:33` | 依據段改成「effective … ；baseline 原尺是…四檔失準」 | ✅ 已修（R1 指的是這一行） |
| `ep50/recording-corrections.md:12,13,14` | 三列都改成「錄後新尺」敘述，明講原音保留、短影音刪整句 | ✅ |
| `ep50/shorts.json` clip #1 | cuts ＝ 108／104／114／119／120／**111／112**，成品 62s | ✅ R1 的 P2-4 已修（111／112 是舊尺理由，現在整句刪） |
| `ep50/draft.md:33,37` | 仍「四檔失準」 | ✅ **正確保留**（錄前預寫稿，brief 明列為歷史文件） |
| `ep50/EP50.srt`／`ep50-逐字稿.md:121`／`transcript-timing.json:927` | 「那四檔失準是哪裡?」 | ✅ **正確保留**（原音） |
| `ep50/ep50-逐字稿-標註版.md:115,125,127,128` | 已 `~~刪除線~~`，字卡已是新 strip | ✅ |
| `ep50/biaotai-scan.json:162,1800`、`selection-first-pass.json:162` | 「8 中、0 平手、4 失準」 | ✅ **現在是正確的**（selection-time bytes，依新模型不得回寫；且沒有任何 renderer 讀它的 `card_copy` —— `ep50/biaotai-scan.md` 內零命中） |

R1 的 P1-3、P2-3、P2-4 全數關閉。`recording-corrections.md:10,11` 的 cue 號也修成 `transcript-timing.i=108`／`i=187`（R1 指出的 111→108、190→187）。

### 7. 1080 卡②與 240px 縮圖目視 — ⚠ 沒有溢出／跑版，但有兩個資訊層級問題

我實際開圖看了 `EP50-下週族群風向-02-上週開獎.png`（2160×2160 母檔）與我用 `sips -Z 240` 產在 `/tmp` 的縮圖，另外也看了卡④。

**沒有的問題**：沒有文字溢出容器、沒有裁切、沒有與「開獎」浮水印互相蓋住（`.ruling-disclosure` 有 `z-index:2`，`EP50-下週族群風向.html:25`）、表格七列高度一致、除息還原註記兩列都在。

**有的問題**（都是 P2，見 §2）：

- 1080 下 `.ruling-disclosure` 換行把「命中率」拆成「命中」／「率」。三字詞跨行斷開。
- 240px 下這句話實質不可讀（`font-size:16px` ÷ 4.5 ≈ 3.6px），而「1 大中 2 中 3 失準 1 平手 3 中／7 檔」還看得清楚。**縮圖尺度下，變好看的數字讀得到，說明它為什麼變好看的那句讀不到。**
- 卡②下緣約 25% 是空白＋浮水印，揭露句其實有空間可以放大。

---

## §2 Findings

### 🟠 P1-1 · 卡②那句誠實揭露是手打字串，唯一的檢查是拿它跟自己比

**錨點：**

- `ep50/下週族群風向/shot.mjs:955` — `const postResultRulingDisclosureCopy = '錄後改尺（對主持人有利）｜…興勤失準→平手，命中率 42.9%→50.0%。'`
- `ep50/下週族群風向/shot.mjs:1126` — `<div class="ruling-disclosure">${escapeHtml(postResultRulingDisclosureCopy)}</div>`
- `ep50/下週族群風向/shot.mjs:1266` — QA 從 DOM 取回 `rulingDisclosure`
- `ep50/下週族群風向/shot.mjs:1315` — `for (const phrase of ['對主持人有利', '原尺：贏大盤逾 2 個百分點＝失準', '新尺：個股總報酬 5%–10%＝平手', '興勤失準→平手', '命中率 42.9%→50.0%']) if (!customQa.rulingDisclosure.includes(phrase)) customErrors.push(...)`

`:1315` 檢查的字串，來源就是 `:955` 那個常數經 `escapeHtml` 之後渲染出來的 DOM 文字。**被檢查的值和期望值出自同一行**，所以這個斷言只在「DOM 查不到」或「CSS 把它藏起來」時會紅；**數字寫錯它永遠不會紅**。expected 從 actual 的來源取，正是鐵律 16 點名的形狀。

**這句話印的是可機械推導的量：**

- `50.0` 有機器對應物：`ep50/verdicts.computed.json` 的 `hit_rate_pct: 50`。
- `42.9` **沒有任何機器對應物**。我 grep 過 `verdicts.computed.json` 與 `scoring-population.json` 的 top-level 鍵，沒有 `baseline_strip`／`baseline_hit_rate`。它只能從 `results[].baseline_verdict` 現算（我算了：大中 1 ＋ 中 2 ＝ 3，分母 3+4 ＝ 7，3/7 ＝ 42.857% → 42.9 ✅）。
- 「興勤失準→平手」同樣可從 `results[].baseline_verdict` vs `verdict` 機械推導 —— `compute-verdicts.mjs:816-826` 已經在做 `expected_effects` 的機械對帳，卻沒有把結果餵給卡面。

**今天不擋 ship**（三個數字我都獨立算過，是對的），但這是「對外最重要的一句誠實聲明，掛在一個零鑑別力的檢查上」。EP52 沿用這個 pattern、strip 一變，卡面會靜默說謊而 QA 全綠。

**最小修補：** `compute-verdicts.mjs` 把 baseline strip 與 baseline hit rate 寫進 `verdicts.computed.json`（它已經逐檔算過 `baselineVerdict`）；`shot.mjs` 的揭露句改成從那兩個欄位插值，`:1315` 改成拿 `verdicts.computed.json` 的值去比對 DOM 文字，而不是比對自己的常數。

### 🟠 P1-2 · PNG ↔ 資料源綁定在本環境無法驗證，而這正是「視覺簽字」要靠的那條線

```
$ node tools/check-card-source-alignment.mjs ep50   → exit 1
❌ 13 張的像素 hash 無法比對（解碼方式不同，不是畫面變了）
   …record 用 ffmpeg_rgba_pixels／這台是 rgba_pixels
$ which ffmpeg → ffmpeg not found
```

`ep50/card-render-receipt.json` 的 `recorded_at = 2026-08-29 12:13:49`，13 張全部記成 `ffmpeg_rgba_pixels`。我這台沒有 ffmpeg，`tools/check-card-source-alignment.mjs:194 vs :210` 兩條解碼路徑不同，所以像素比對整組跳過。

**沒有被這件事影響的部分**（工具自己分開報，我照抄）：`資料源 7 份 ✅ 與出圖時一致`、`卡 HTML 3 份 ✅ 與出圖時一致`、`renderer 指紋 ✅ 未變`。

**我另外做了不依賴 ffmpeg 的旁證**：`git diff -U0 -- podcast/ep50/card-render-receipt.json` 只動了 7 行 —— `recorded_at`、`published-calls.json`、`下週族群風向/card-data.json`、`下週族群風向/EP50-下週族群風向.html` 四個 sha，`shot.mjs` 指紋，以及**兩張** PNG hash。也就是這次重錄**不是**全域 `--record` 洗白，只換了真的被改動的卡②與卡④。這降低疑慮，但**不等於驗過**。

依鐵律 18：驗證在 repo 外能力（ffmpeg）上跑，交付應附該環境 freeze；目前沒有。我把這條列 P1 而不是 P2，因為 brief 第 7 項要的就是視覺結論，而我只能給到肉眼那一層。

### 🟡 P2-1 · `large_hit_policy` 的證據只到 unit 層，沒有端到端 witness

`tools/lib/q4-return-band.test.mjs:36-37` 證明 `q4ReturnBandProblems` 會抓；`tools/compute-verdicts.test.mjs` 我 grep 過，沒有任何一支測試斷言「reveal-side profile 缺 `large_hit_policy` → `compute-verdicts.mjs` exit 1」。

程式路徑是直的（`:695` throw → `:697-698` exit 1），我讀得完；而且 live trace 證明 reveal profile 真的流進 `q4ReturnBandProblems`。所以我判**成立**，但依鐵律 16「動態 claim 要從被測程序外觀察」，這條的證據型態還沒對上 claim 型態。

本輪禁 mutation，我不自己造。**建議由非實作方補一支 fixture 測試**（用 `compute-verdicts.test.mjs` 既有的 `ep49` fixture 機制，不動 production 檔），斷言 stderr 含 `Q4 入場誘因尺不合格` 且 `status === 1`。

### 🟡 P2-2 · `friday_carousel` 沒有壞斷行 gate，新增的揭露句就斷在「命中／率」

`ep50/card-qa.config.json:5-24` 的 `friday_carousel` scope **沒有** `prose_line_breaks` 區塊；`weekly_taiwan_watch`（`:31`）與 `weekly_event_review`（`:43`）都有。這在 `check-card-qa.mjs` 的輸出裡看得到 —— 另外兩份 HTML 印「壞斷行 gate 實測 prose N 塊」，`下週族群風向` 那份沒有這一行（`tools/check-card-qa.mjs:294-295,357-358`：`fileCfg.prose_line_breaks === undefined` 就整段跳過）。

後果：這次新增的 `.ruling-disclosure` 是這張輪播卡上唯一一段長 prose，而它**正好**落在唯一沒有斷行檢查的 scope 裡。1080 母檔目視結果是「命中」在行末、「率 42.9%→50.0%。」在下一行。

這是 R1 那條教訓的同一個形狀：**新增一個表面，沒有把既有 gate 的涵蓋範圍跟著搬過去。**

**最小修補：** 把 `prose_line_breaks` 加進 `friday_carousel`，`selectors` 至少含 `.ruling-disclosure`，`protected_phrases` 加「命中率」。

### 🟡 P2-3 · 240px 縮圖下，改尺揭露實質不可讀，而被改好的數字讀得到

`ep50/下週族群風向/EP50-下週族群風向.html:25` 給 `.ruling-disclosure` 的是 `font-size:16px`（1080 座標）。縮到 240px ＝ 3.6px 等效字高。我把 1080 縮到 240 實際看過：計分列「1 大中 2 中 3 失準 1 平手 3 中／7 檔」還辨認得出，底下那句只剩一條灰帶。

IG 動態的第一觸點就是縮圖。點進去才看得到揭露，這在形式上仍然誠實，但揭露與被揭露的東西不同尺度可見。卡②下緣約 25% 是空白，有空間把這句放大到 20-22px。

不是必擋項，屬產品判斷（主持人決）。

### 🟡 P2-4 · 「④ 歷史發布 12 筆，其中 0 筆尚未開獎」就印在本集兩檔未開獎 ④ 的正下方

`ep50/下週族群風向/EP50-下週族群風向.html:119-124`：穎崴 6515、信驊 5274 兩檔新 ④ call，緊接著就是「其中 0 筆尚未開獎」。

依新語意這句話是對的（「歷史」＝本集之前）。卡上也有 `:112` 的「2026-09-04(Fri)（EP52）逐檔開獎」，讀者不至於誤以為那兩檔已開。但「歷史」兩個字是唯一承載 scope 的詞，而它離那個數字有一整段距離。

**最小修補（文案級）：** 改成「④ **前幾集**已發布 12 筆…；本集兩檔於 2026-09-04(Fri) 開獎。」把 scope 講白，不靠讀者自己補。

### 🟡 P2-5 · `podcast/.tmp-ep50-render.RJAvA4/` 是未追蹤也未 gitignore 的 ep50 影子目錄，裡面躺著舊版 ④ 揭露

```
$ git status --porcelain podcast/.tmp-ep50-render.RJAvA4
?? podcast/.tmp-ep50-render.RJAvA4/
$ git check-ignore -v podcast/.tmp-ep50-render.RJAvA4   → （無輸出，沒被 ignore）
```

43 個項目，含 `下週族群風向/card-data.json`，其內容是**舊的**：

- `card_copy` ＝「…8 中、**0 平手、4 失準**。」
- `post_result_ruling_disclosure` ＝ `None`（那時還沒有揭露句）
- `episode` ＝ `EP50`

`.gitignore:3` 只有 `*.tmp`，match 不到 `.tmp-ep50-render.*`；`podcast/.gitignore:33` 只 ignore `/.tmp-fixtures/`。同層還有 `podcast/.tmp-runslot-ep41.log` 同樣未 ignore。

**目前無法到達**（我逐條查過）：`deriveQ4Disclosure` 的 `artifactPaths` 只收 `/^ep\d+$/i` 目錄名（`tools/lib/biaotai-disclosure.mjs:59-63`）；`q4CardDataFiles` 只走 `epDir`（`tools/check-biaotai-card-disclosure.mjs:47`）；`findEpisodeHtmlFiles` 同。所以今天沒有 renderer 或 gate 會讀到它。

**風險是一個 `git add -A` 的距離**：一旦進版控，repo 裡就有兩份 `episode: EP50` 的 ④ 揭露 carrier，而「carrier 必須唯一」那條檢查只掃 `ep50/`，看不到它。

**最小修補：** `podcast/.gitignore` 加 `/.tmp-*`，或直接刪掉這個目錄。（我沒刪 —— 共享 dirty worktree，不整理他人變更。）

### 🟡 P2-6 · 短影音 #1 字卡宣告「1 平手」，但成品裡興勤完全沒出現

`ep50/shorts.json` clip #1 cuts ＝ 104／108／111／112／114／119／120。對照 `ep50/ep50-逐字稿-標註版.md:106-135`，被刪掉的正好包含唯一提到興勤的兩句（`[08:27.66] 然後興勤放在看戲那邊。` / `[08:29.66] 結果它大贏。`）。

成品保留的計數口白是「只有一檔是大中，然後兩檔是…我覺得就是中等這樣」→ 直接跳到「所以七檔只有中三檔」。**片子從頭到尾沒有講出「平手」，也沒有講出誰是平手**，前 3 秒字卡卻寫「1 大中 2 中 1 平手 3 失準」。

verdict 沒有錯，`check-shorts.mjs ep50` exit 0（它是拿引號原話比對逐字稿，不驗字卡與內容的語意一致）。這是 R1 P2-4 的殘留部分，刪 111／112 之後反而更明顯。

**兩個選項：** 字卡改成「1 大中 2 中 3 失準」＋「另 1 檔平手（詳見節目）」，或把 119／120 換成保留＋加註而不是整刪。**片長 62s，還有 2s 餘裕**（下限 60s），所以復原一句是可行的。屬內容判斷，不是我該決的。

### 🟡 P2-7 · `recording-corrections.md` §0 表格內兩種 cue 標法混用

`:10,11` 已改成 `transcript-timing.i=108`／`i=187`（R1 提的兩筆修好了），但同表 `:12,13,14` 仍寫「cue 104」「cue 114」「cue 119／120」，沒有欄位名。這三個數字我核過是對的（是 `transcript-timing.i`），但同一張表兩種標法，下一個人照著查還是會賭。統一成 `transcript-timing.i=` 即可。

---

## §3 我自己重算的數字

### 3.1 EP48 七檔 strip（不採信 brief，也不採信 `expected_strip`）

從 `ep50/reveal-scan-contract.json` 的 `adj_pct` 與 `excess_pp_vs_taiex_total_return` 出發：

| call | adj_pct | excess pp | issuance profile | baseline | effective | effect |
| --- | --- | --- | --- | --- | --- | --- |
| EP48-9910 豐泰 | −3.125000 | −5.6003 | q1-latent@1 | 失準 | 失準 | — |
| EP48-1815 富喬 | +12.053571 | +9.5783 | q2-no-chase@2 | 失準 | 失準 | — |
| EP48-2615 萬海 | −10.441767 | −12.9171 | q2-no-chase@2 | 大中 | 大中 | — |
| EP48-3702 大聯大 | −6.627715 | −9.1030 | q3-flow-out@1 | 中 | 中 | — |
| EP48-2481 強茂 | +15.789474 | +13.3142 | q3-flow-out@1 | 失準 | 失準 | — |
| EP48-2316 楠梓電 | +3.470032 | +0.9947 | q4-divergence-avoid@2→@3 | 中 | 中 | unchanged |
| EP48-2428 興勤 | **+5.680473** | +3.2052 | q4-divergence-avoid@2→@3 | **失準** | **平手** | **favorable** |

- **effective strip：1 大中／2 中／3 失準／1 平手** ＝ 7 檔
- effective 命中率：(1+2) ÷ (1+2+3) ＝ 3/6 ＝ **50.0%**
- **baseline strip：1 大中／2 中／4 失準／0 平手**，命中率 3/7 ＝ 42.857% → **42.9%**
- 興勤 5.680473 落在 `5 <= x <= 10` 閉區間 → 平手；`tools/lib/q4-return-band.mjs:42` 的 `value >= tie_gte && value <= tie_lte` 兩端都含，與決策文件一致

卡②印的 42.9%→50.0% ✅ 正確。

### 3.2 Q4 prior history（我用 python 直接讀第一手帳本重算，沒有呼叫 `deriveQ4Disclosure`，避免同源自證）

`< EP50` issuance 的 ④ published call 共 **12 筆**：

| 集 | call | 名稱 | window.end | effective | baseline | verdict 來源集 |
| --- | --- | --- | --- | --- | --- | --- |
| EP38 | EP38-1303 | 南亞 | 2026-07-24 | 大中 | — | ep38 |
| EP38 | EP38-2618 | 長榮航 | 2026-07-24 | 中 | — | ep38 |
| EP40 | EP40-2880 | 華南金 | 2026-07-31 | 失準 | — | ep42 |
| EP40 | EP40-2892 | 第一金 | 2026-07-31 | 失準 | — | ep42 |
| EP42 | EP42-2330 | 台積電 | 2026-08-07 | 中 | — | ep44 |
| EP42 | EP42-1303 | 南亞 | 2026-08-07 | 失準 | — | ep44 |
| EP44 | EP44-5434 | 崇越 | 2026-08-14 | 中 | **平手** | ep46 |
| EP44 | EP44-4551 | 智伸科 | 2026-08-14 | 中 | 中 | ep46 |
| EP46 | EP46-3583 | 辛耘 | 2026-08-21 | 中 | 中 | ep48 |
| EP46 | EP46-6515 | 穎崴 | 2026-08-21 | 中 | 中 | ep48 |
| EP48 | EP48-2316 | 楠梓電 | 2026-08-28 | 中 | 中 | **ep50** |
| EP48 | EP48-2428 | 興勤 | 2026-08-28 | **平手** | **失準** | **ep50** |

- **effective：12 發布／12 開獎／0 未開獎／8 中／1 平手／3 失準** → 與卡④ `HTML:124` 逐字相符 ✅
- **frozen policy（EP50 那一集退回 baseline，更早集維持 effective）：8 中／0 平手／4 失準** → 與 `data/biaotai-policy-q34-r6-2026-08-09.json` 逐欄相符 ✅

順帶一個 brief 沒問、但值得記的事實：**EP44-5434 崇越也有過事後改判**（baseline 平手 → effective 中，同樣對主持人有利），發生在 EP46。它沒有出現在任何一張卡的揭露句裡。今天不影響數字（frozen policy 對 <EP50 的集數用 effective，符合「freeze 時已吸收」的設計），但「事後改判要在卡面揭露」這條規則如果是通則，EP46 當時沒做。列為歷史債。

- EP50 自己的兩檔 ④（EP50-6515 穎崴、EP50-5274 信驊）**不在**這 12 筆裡 ✅，`ep50/published-calls.json.published_at = null`

---

## §4 gate 全部 exit code（我自己跑的，cwd ＝ `docs/self-media/podcast`）

| 指令 | exit | 說明 |
| --- | --- | --- |
| `node --test tools/lib/q4-return-band.test.mjs tools/compute-verdicts.test.mjs tools/lib/biaotai-disclosure.test.mjs` | **0** | `tests 51 / pass 51 / fail 0` |
| `node tools/compute-verdicts.mjs ep50 --verify` | **0** | 7 筆逐檔 verdict/excess ＋ expected_strip ＋ hit_rate 全一致 |
| `node tools/check-forecast-contracts.mjs ep50` | **0** | 7 檔＝母體 7 檔；q4 兩檔在 `@3` |
| `node tools/check-biaotai-card-disclosure.mjs ep50` | **0** | card-data 與 canonical HTML 都符合 prior-ledger authority（R1 時是 1） |
| `node tools/check-biaotai-disclosure.mjs` | **0** | ④ 發布 12／開獎 12／未開獎 0／中 8／平手 0／失準 4（baseline 口徑）（R1 時是 1） |
| `node tools/check-shorts.mjs ep50` | **0** | 2 支合規；#1 刪 7 處、成品 62s |
| `node tools/render-shorts.mjs ep50 --check` | **0** | 本機短影音標註版 current |
| `node tools/verify-published-calls.mjs ep50` | **0** | 計分 7／回顧 7／PNG 4 張指紋相符；`published_at=尚未公開` |
| **`node tools/check-card-source-alignment.mjs ep50`** | **1** | **P1-2**：13 張像素 hash 因缺 ffmpeg 無法比對；資料源／HTML／renderer 指紋皆 ✅ |
| `node tools/check-card-qa.mjs ep50` | **0** | 3 份 HTML 全過（但 friday scope 無壞斷行檢查，見 P2-2） |
| （額外）`node tools/check-card-process.mjs ep50` | **0** | R1 的 P1-2 已修 |
| （額外）`node tools/check-scoring-population.mjs ep50/scoring-population.json` | **0** | 7 items（1 大中／2 中／3 失準／1 平手）；⚠ EP48 `published_versions` 空 |

---

## §5 我仍反駁 Codex 的地方

### 5.1 我先撤回自己的 R1 P0-1：「應為 14 筆」不成立

R1 我主張卡④應印 14 筆／2 未開獎，主要依據是「EP46 出的卡實印 10 筆／2 未開獎且含自己兩檔，所以慣例是 include-self」。

**這個依據是錯的，而且我可以說出它錯在哪。** 我把四張已出的卡拿去對：

| 卡 | 實印 | 與 `beforeEpisode`(exclude-self) 一致？ | 與 `asOf`(include-self) 一致？ |
| --- | --- | --- | --- |
| EP44 | 6 筆／2 未開獎／4 開獎 1 中 3 失準 | ✗ | ✗（EP38 當時不在池裡） |
| EP46 | 10 筆／2 未開獎／8 開獎 | ✗（應 8 筆） | ✅ |
| EP48 | 10 筆／2 未開獎／8 開獎 | ✅ | ✗（應 12 筆／4 未開獎） |
| EP50 | 12 筆／0 未開獎／12 開獎 | ✅ | ✗（應 14 筆／2 未開獎） |

再看它們的產出方式：

- `ep44/下週族群風向/shot.mjs:287` —— 整句 `<div class="q-empty">…</div>` 是**手打常數**，不是推導的。
- `ep46/下週族群風向/shot.mjs:533`、`ep48/下週族群風向/shot.mjs:538` —— 兩集都是 `String(scan.q4_disclosure?.card_copy ?? '')`，**照抄自己那集 `biaotai-scan.json` 的快照**。

而 scan 的 `q4_disclosure` 在沒有 `beforeEpisode` 時走的是 `asOf` 濾網（`tools/lib/biaotai-disclosure.mjs:164`）。所以 EP46 與 EP48 的差別**不是語意決定，是 `biaotai-scan.json` 跟自己那集 `published-calls.json` 誰先被寫出來的競態**：EP46 的 scan 跑在自家 ledger 之後（掃得到自己 → 10），EP48 的 scan 跑在自家 ledger 之前（掃不到自己 → 10 但語意是 exclude-self）。

**結論：所謂「慣例」兩邊都沒有。** 我在 R1 拿 EP46 當先例是錯的；同樣地，拿 EP48 當先例也一樣站不住。這次改成顯式 `beforeEpisode` 把結果從「檔案產出順序」手上拿回來，**這個修法我支持**，而且它是三張卡裡唯一不依賴競態的做法。

（延伸債：EP46 那張已出的卡，用今天的 canonical 語意重算是 8 筆，卡上印 10 筆。依鐵律 2 不該夾進本集，但要另立一條。）

### 5.2 但我反駁 Codex 給的**理由**——那個理由是壞的，而且它就寫在卡面上

brief 的表述是「尚未公開的 EP50 新 calls 不該冒充已發布歷史」，也就是拿**publication 語意**當根據。這個根據撐不住：

- 那 12 筆裡，`published_at` 有值的只有 **6 筆**（ep40、ep42、ep44）。ep38、ep46、ep48 三集全是 `published_at = null`、`published_versions = []` —— 跟 EP50 自己一模一樣。
- 如果真的按「蓋章才算已發布」，母體是 6 筆不是 12 筆。**12 這個數字不是 publication 語意算出來的。**
- 真正在起作用的是 `episodeNumber(dir) < 50`（`tools/lib/biaotai-disclosure.mjs:165`），也就是 **issuance 順序**，跟有沒有公開無關。

所以卡面那個詞 **「歷史發布」是錯的名字**。它宣稱的是 publication，執行的是 issuance-before-this-episode。這正是 brief 自己要我列的「歷史發布」命名債，我列在這裡並且指出它不只是命名 —— 它是**唯一一個會讓 Codex 的理由聽起來成立的詞**。名字對了，理由就自己垮了。

**修法建議（文案級，不動語意）：** 「④ **前幾集已點名** 12 筆…」。同時把 `published_at=null` 的既有語意債另立一條（不是本集問題：EP38/46/48 都沒蓋章，而卡早就把它們算進去了）。

### 5.3 `shot.mjs:1315` 不是 gate，我不接受「卡②揭露已被檢查」這個說法

理由見 §2 P1-1。它拿 `:955` 的常數渲染出來的 DOM 文字，去比對同一份常數的子字串。**刪掉數字會紅，寫錯數字不會紅。** 這不是「有 gate」，是「有一行看起來像 gate 的程式」。

### 5.4 `check-card-source-alignment.mjs` 紅了就是紅了，我不簽 PNG 綁定

工具自己把「像素比不了」和「畫面變了」分得很清楚，我照抄。但**分得清楚 ≠ 可以當綠的用**。我這台沒有 ffmpeg，這條線在我這裡沒有證據。鐵律 8 講的 environment-faithful 反證，跟鐵律 18 講的驗證者環境 manifest，都指向同一件事：**沒有 live evidence 的 10/10 ＝ 8/10-static。** 我對卡圖的簽字只到肉眼。

### 5.5 新表面沒有把既有 gate 帶過去（P2-2）

`weekly_taiwan_watch` 與 `weekly_event_review` 都有 `prose_line_breaks`，這次唯一新增的長 prose 卻落在沒有這個設定的 `friday_carousel`。結果就是 1080 母檔上「命中率」斷成「命中／率」，而 `check-card-qa.mjs ep50` 印綠。這是**偵測視窗沒跟著表面走**，不是誤報。

### 5.6 brief 前六項我確認為真的部分

必驗 1、2、3、4、5 我逐項獨立驗過，**全部成立**（§1）；第 6 項的活文件清理**全部成立**，歷史原話（`draft.md`、逐字稿、SRT、`EP50.mp3`）**正確保留**。第 7 項只有肉眼那一層成立，見 5.4。

---

## §6 current 公開表面 stale 掃描結論

**仍可發布的舊尺主張：無。**

- 三個對外表面（卡②／卡④ HTML＋PNG、`title-and-description.md` 公開描述、短影音 #1 字卡與 cuts）全部是 current 尺。
- 兩份 selection-time 快照（`biaotai-scan.json:162,1800`、`selection-first-pass.json:162`）持有 baseline 文案，**依新模型這是正確的**，而且沒有任何 renderer 讀它們的 `card_copy`（`ep50/biaotai-scan.md` 內零命中）。
- 歷史文件（`draft.md`、`ep50-逐字稿.md`、`EP50.srt`、`transcript-timing.json`、`ep50/reviews/*`）保留原話，**沒有被倒改**。
- 唯一一份「舊揭露＋`episode: EP50`」的活體副本在 `podcast/.tmp-ep50-render.RJAvA4/下週族群風向/card-data.json`，未追蹤、未 gitignore、目前不可到達（P2-5）。

---

## §7 交接

**changed files：本檔（`podcast/ep50/reviews/claude-q4-return-band-r2-2026-08-29.md`）only。**
`git status --porcelain | wc -l` 進場 180、離場 180。沒有 commit、沒有 push、沒有發布、沒有動 Notion、沒有 `--record`、沒有 hardlink、沒有 mutation。過程產物只有 `/tmp/ep50-c2-240.png`、`/tmp/ep50-c4-240.png`、`/tmp/g.out`（repo 外）。

**risks：**

1. **PNG 綁定未驗**（P1-2）。沒有 ffmpeg 的環境無法重現 receipt 的像素 hash，也沒有驗證者環境 manifest。發布前要在有 ffmpeg 的機器重跑 `check-card-source-alignment.mjs ep50`。
2. **卡②那句誠實揭露沒有牙**（P1-1）。今天的三個數字是對的（我算過），但 EP52 沿用同一個 pattern 時，數字寫錯不會有任何東西變紅。
3. **「歷史發布」是錯的名字**（§5.2）。12 筆裡有 6 筆的 `published_at` 是 null；卡面宣稱 publication、程式執行 issuance。今天不影響數字，但它讓一個站不住的理由聽起來站得住。
4. **`friday_carousel` 沒有壞斷行 gate**（P2-2），而這次新增的 prose 正好只在這個 scope 裡。
5. **`podcast/.tmp-ep50-render.RJAvA4/` 未 gitignore**（P2-5），裡面有舊版 ④ 揭露的 `card-data.json`。一個 `git add -A` 就會在 repo 裡多一份 `episode: EP50` 的 carrier，而唯一性檢查只掃 `ep50/`，看不到它。
6. **EP46 卡的 10 筆與今天的 canonical 語意不一致**（重算是 8 筆），EP44 的揭露句是手打常數。兩條都是歷史債，依鐵律 2 不該夾進本集。
7. **EP44-5434 崇越也發生過對主持人有利的事後改判**（baseline 平手 → effective 中，EP46 開），當時沒有任何卡面揭露。如果「事後改判必揭露」是通則，那是一條沒補的舊帳。
8. 共享 dirty worktree 有其他 actor 在寫檔（`card-render-receipt.json` 12:13、`card-process-receipt.json` 12:15）。任何修補動手前先重讀 current bytes。

**next best step（依序）：**

1. 在有 ffmpeg 的環境重跑 `node tools/check-card-source-alignment.mjs ep50`，取得 exit 0；同時依鐵律 18 把該環境的 freeze 附進交付。**不要 `--record`。**
2. 修 P1-1：`compute-verdicts.mjs` 把 baseline strip 與 baseline hit rate 寫進 `verdicts.computed.json`；`shot.mjs:955` 的揭露句改成插值，`:1315` 改成對 `verdicts.computed.json` 的值做斷言。由**非實作方**驗這條的牙。
3. 修 P2-2：`ep50/card-qa.config.json` 的 `friday_carousel` 補 `prose_line_breaks`（`selectors` 含 `.ruling-disclosure`，`protected_phrases` 含「命中率」），重跑 `check-card-qa.mjs ep50` 應該先變紅、修完文案再變綠。
4. 修 P2-5：`podcast/.gitignore` 加 `/.tmp-*`（或刪目錄）。
5. 文案兩件（主持人決，不是 code 問題）：卡④「歷史發布」→「前幾集已點名」；短影音 #1 的字卡與「1 平手」如何處理（P2-6，片長有 2s 餘裕可以復原一句）。
6. 另立兩條，不夾本集：EP46 卡的 10 筆／EP44 手打常數；`published_at=null` 的 publication 語意債（含 EP44-5434 未揭露的事後改判）。
