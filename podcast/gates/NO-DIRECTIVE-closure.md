# `NO-DIRECTIVE` (a) 五欄 closure（鐵律 11）

勸導族指令句圍欄。2026-08-17 三方（Claude / Codex / Qwen）八輪對抗後定案：
**R8 裁決 regex 只留 (a) exact phrase 分支**（(b) 受眾受詞形／(c) 裸 imperative 退役，
走 Codex 的 `VOICE-05` candidate／receipt 線）。canonical 規則本體在
`voice-profile-奎叔.md` §9「不命令」與 `audience-and-tone.md`；本檔記 closure 證據。
同批（human-writing 四條詞形禁令）的裁決全表在檔末。

---

## INVARIANT

自 **EP47**（落地後第一集）起，新集的所有交付面與錄後面不得出現 (a) 勸導族
**11 個完整詞組**的任何一個：

```
不建議大家｜不建議你們｜希望大家不要｜希望大家少｜希望大家別
勸大家不要｜勸大家別｜建議大家不要｜建議大家別｜建議你們不要｜建議你們別
```

- **永不豁免**：不接任何 retro／引述／錨點邏輯。「我說建議大家不要買。」也紅——
  這是控制流保證（偵測器裡根本沒有豁免層），不是規則文字承諾。
- 錄後表面（逐字稿／SRT）先做 **utterance 重建**（cue 串接成語音流）再 match；
  ASR 把詞組切在相鄰 cue 不得漏。
- 本 gate **只判 (a) 完整詞組**。(b) 受眾受詞形（「大家不要追高」類）與
  (c) 裸 imperative（「不要進場」類）**不由本 runner 保證**——見「不在本 gate 範圍」。

## DISCOVERY

語法錨點（`lint-deliverable.mjs` 的 `DIRECTIVE_A_RE`）＝上面 11 詞的 exact alternation。
沒有 regex 花樣：R8 已證明任何擴形（加動作詞表、加 GUARD）都會在開放中文上再穿，
(a) 的牙就在「封閉、完整、永不豁免」。

事故面錨點（四處事故句**全在逐字稿、draft 為零**——R8 §0；診斷模式可重跑復現，
輸出存 `.tmp/human-writing-integration/qwen-probe-b/diag-sweep.log`）：

```
podcast/ep38/ep38-逐字稿.md:99   @18:29 「…籌碼已經進去、但價格已經開始噴了，建議大家不要再追。」
podcast/ep42/ep42-逐字稿.md:49   @02:41 「…但是我一個限制就是希望大家不要選超過50只股票…」
podcast/ep42/ep42-逐字稿.md:401  @13:40 「…所以我覺得這一個也不建議大家就是OK進場這樣…」
podcast/ep42/ep42-逐字稿.md:740  @23:53 「…我也希望大家不要太多動作…」
```

跨 cue 形狀的真實語境（ep42:48-49 兩行）：

```
[02:40] 但是我一個限制就是
[02:41] 希望大家不要選超過50只股票
```

**誠實邊界**：ep31-46 corpus 上跨 cue 斷開詞組的實例 = **0**（四事件在各自的單一
cue 內完整；SRT 面與 canonical 逐字稿面 zip 對齊＝同一 utterance 集）。
utterance 重建防的是未來集 ASR 切分，**能力由 fixture 證明**（S-6 同形：
line=NOHIT／cue=NOHIT／stream=HIT），不是由 corpus 實例證明。

## SURFACES

**掃**：

| 表面 | 掃法 | 理由 |
| --- | --- | --- |
| `draft.md`／`title-and-description.md` | 逐行（同其他規則的 lint-ignore／HTML 註解排除） | 錄前交付面 |
| card／report HTML | 逐行（profile=card/report） | 命令句任何載體都禁 |
| canonical 逐字稿 `ep<N>/ep<N>-逐字稿.md` | utterance 重建（cue→stream） | 四事故句全在這裡 |
| SRT／同音檔 `.txt` | utterance 重建 | 同一 utterance 集的錄後載體 |

**逐字稿／SRT 是忠實紀錄面**：風格規則（破折號、框架詞、免責次數…）對它們
**不適用**——對忠實紀錄套風格規則只會產生修不掉的紅燈，或逼人改寫紀錄。
它們在本 linter 裡只跑 NO-DIRECTIVE。逐字稿紅燈的正確處置＝記進
`recording-corrections.md`，不是改逐字稿。

**check-all 接線**（`ep-deliverables.check-all.mjs`「最終逐字稿 lint」關）：
canonical 逐字稿存在 → 只送它（`build-transcript.mjs` 產出、每集一份）；
SRT／同音檔 `.txt` 是同一 utterance 集的 duplicate 面，**同時送會把同一句報兩次**，
所以有 canonical 時不送。無 canonical 但有其他逐字稿／SRT → 送它們；
全無 → 明列「不適用」行（fail-visible，不靜默跳過）。

**sinceEp = 47**（`SINCE_HUMAN_WRITING_RULES`），不得沿用
`SINCE_NEW_VOICE_RULES = 40`。歷史集的事故句是紀錄不是待修項
（ep38/ep42 逐字稿實測 PASS）。

## BOUNDARY_MATRIX

**語料診斷**（production 實作副本、sinceEp→0，全 ep31-46；可重跑，輸出存
`.tmp/human-writing-integration/qwen-probe-b/diag-sweep.log`）：

| 表面 | 檔數 | 命中 | 逐條判定 |
| --- | ---: | --- | --- |
| canonical 逐字稿 | 11 | 4（ep38:99／ep42:49/:401/:740） | 全真陽性＝四事故句，零誤報 |
| SRT | 7 | 4（同四事件的 duplicate 面） | zip 對齊 canonical，零新增 |
| draft＋title | 30 | 0 | — |
| card／report HTML | 37 | 0 | — |

**fixture 矩陣**（`lint-deliverable.test.mjs`，28 支 NO-DIRECTIVE／§13.5B 測試）：

| verdict | fixture | 說明 |
| --- | --- | --- |
| RED ×11 | (a) 族逐詞（`我覺得X進場。`） | 少一詞＝mutation 殺手 |
| RED | 「我說建議大家不要買。」 | Codex R6 fixture R-7 原句；(a) 免疫齒痕 |
| RED | 「所以我的結論是建議大家不要追。」 | F18 |
| RED | 「我上週說過，希望大家不要太多動作。」 | retro 錨點對 (a) 無效 |
| RED | 逐字稿 cue 命中（ep38:99 形狀） | 報行號＋時間戳 |
| RED | 片語切在相鄰 cue（ep42:49 真例形狀） | utterance 重建齒痕 |
| RED | SRT 跨 cue（R7 S-6 同形）／SRT 單 cue／裸 .txt | 三種錄後格式 |
| RED | 〔編者註解〕隔開詞組 | 註解非語音，剔除後按語音流判 |
| GREEN | 換講者不得誤接（`Tesla: 建議大家`＋`奎叔: 不要恐慌`） | 講者界線插句點；ep31 有來賓 |
| GREEN | 逐字稿 lint-ignore 區塊／draft lint-ignore | R7 S-2 契約 |
| GREEN（PASS） | 逐字稿含破折號＋坦白講＋零免責 | 忠實紀錄面不套風格規則 |
| GREEN | ep42／ep46 歷史集（draft 與逐字稿） | sinceEp 不回溯 |
| RED ×3 | §13.5B 句首「說白了／說穿了」（行首／句號後／bold 後） | 同批詞形禁令 #7 |
| GREEN ×2 | §13.5B 句中「說穿了」（ep32:45/:57 反例形狀） | Codex R2 反例釘死不得紅 |

## MUTATION_EVIDENCE

測試齒痕在 `lint-deliverable.test.mjs`；**鐵律 11：實作者不自證**，以下變異清單
留 Codex 跑（`cp` 備份還原，基準 fail 數 = 0）：

| mutation | 預期被殺的測試 |
| --- | --- |
| `DIRECTIVE_A_RE` 拔任一詞（11 種） | 「(a) 族逐詞紅」對應那支轉綠 |
| 給 (a) 加任何 retro／引述豁免（如「我（上週）?說」錨點放行） | 「永不豁免」三支轉綠 |
| utterance stream 改回逐行掃 | 「相鄰 cue 斷句」「SRT 跨 cue」兩支轉綠 |
| 拔掉換講者插句點 | 「換講者不得誤接」由綠轉紅（誤報方向） |
| 拔〔…〕註解剔除 | 「編者註解」fixture 轉綠 |
| 拔逐行迴圈／免責的 transcript skip | 「忠實紀錄面」由綠轉紅（誤報方向） |
| §13.5B 拔句首限制（改純 token） | 「ep32 反例形狀」兩支由綠轉紅 |
| `SINCE_HUMAN_WRITING_RULES` 改 40 或拔 sinceEp 判斷 | 兩支 sinceEp 測試翻 |

---

## 不在本 gate 範圍（誠實邊界）

- **(b) 受眾受詞形與 (c) 裸 imperative 不由 runner 保證**（brief 明列）：
  「大家不要追高」「你別買」「不要進場」這類走 `VOICE-05` candidate／receipt
  （Codex 另一 worktree 建），不進本 hard gate——R8 鐵律 16 裁決：
  (b)(c) 的 guard／豁免形狀已兩輪被穿，退役。
- **(a) 的同義隱含形不抓**：「這一個我不建議進場」（隱含受詞）、
  「分析師建議大家進場」（轉述非指令）——R5 以來的既有裁決維持。
- **ASR 同音字邊界**：逐字稿若把詞組誤轉成同音字，機械抓不到；裁處必聽原音。
- **corpus 無跨 cue 實例**：能力由 fixture 證明（見 DISCOVERY）。
- **逐字稿紅燈不改紀錄**：記進 `recording-corrections.md`。

## 同批裁決：human-writing 四條詞形禁令（校準表）

Brief B 同批提議的四條，每條先跑 ep31-46 全語料校準再裁（probe：
`.tmp/human-writing-integration/qwen-probe-b/calibrate.mjs`，可重跑）：

| # | 規則 | 寬形狀命中 | 逐條判定 | 裁決 |
| --- | --- | --- | --- | --- |
| 2 | 三項以上同構排比 | 5（前綴2字）＋0（前綴3字）＋9（句首變體，含 markdown 假影） | **全 FP**：族群榜點名、禮拜X 行事曆、一家公司×3 介紹、除息日期表——全是合法內容枚舉 | **不做**。內容枚舉 vs 空轉排比是語意判斷（lint:302-306 否決紀錄同型）；留 humanizer／三方 review |
| 4 | 動詞名詞化（進行了／實現了／完成了對／起到了…作用／具有…意義） | **0**（hw pattern 形與裸形兩種口徑） | — | **不做**。語料上這個現象不存在；上了是零牙維護面 |
| 7 | 說白了／說穿了 | 2（ep32/draft.md:45/:57） | **2/2 FP**：句中口語轉譯，正是 Codex R2 反例型 | **做，限句首**（行首或 。！？ 後）：校準命中→0，反例形狀結構性排除。價值＝§13.5B 框架開場族譜補齊（坦白講／老實說／說實話／先說結論已禁，防 LLM 漂移到同義詞） |
| 8 | 洞察路標（更微妙的是／還有一層／只說對一半／值得注意的是／需要指出的是／從某種意義上說） | **0**（draft／title／逐字稿／HTML 全面） | — | **不做**。語料上不存在；「只說對一半」的開獎語境風險也隨之消失 |

「先說結論」規則 10 已涵蓋，不重複收。#2/#4/#8 的「不做」不是忘記——
是命中近零時誠實不加維護面（外部 skill 有的規則 ≠ 本專案需要的規則）。
