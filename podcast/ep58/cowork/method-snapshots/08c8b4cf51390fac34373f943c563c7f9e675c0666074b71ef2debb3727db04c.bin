# 短影音標示慣例（Notion 逐字稿標記）

> **local-only（docs/self-media/ 整包被主 repo gitignore）· 2026-07-04 立 · 範本 EP29／EP30／EP34**
> 為什麼在這裡不在 `docs/podcast/`：短影音挑段是**純創作規範、無任何 code 讀**，放進 tracked 的 `docs/podcast/` 會污染持倉看板主 repo。所有 tone／逐字稿標記／短影音／選股論述這類人看的規範，一律住 `docs/self-media/`。詳邊界原則見本目錄 [INDEX.md](./INDEX.md)。

> **本檔權威範圍**：短影音的**選段、長度、鉤子、證據、紅線與可機械 gate**。
>
> 不在本檔的（去那邊查，不要在這裡複製一份）：
> - 受眾證據、entry state、內容任務、跨載體 Tone & Manner → [`audience-and-tone.md`](./audience-and-tone.md)
> - 逐句口吻、人稱、禁語、AI 文案病 → [`voice-profile-奎叔.md`](./voice-profile-奎叔.md)
> - 圖卡系列 role lock、視覺系統、圖卡 pipeline 與 release gate → [`card-format-system.md`](./card-format-system.md)
>
> **權威依維度分，不是單一總排名**：`audience-and-tone.md` 管 content job（這支要完成什麼任務、服務哪個 entry state）；`voice-profile-奎叔.md` 管字句（標題與字幕的措辭、禁語）；**本檔管 clip mechanics**（窗、長度、鉤子位置、證據、重疊、可機械 gate）；`card-format-system.md` 管視覺。使用者當輪裁決高於全部。
>
> 所以短影音的**載體任務**（陌生人入口、一支講懂一個衝突）以 `audience-and-tone.md` §9 為準，本檔只管怎麼把它切出來。

## 這是什麼

錄完後把可以獨立切成 Reels／Shorts 的段落標出來，剪輯直接照標記切。

## 流程（2026-08-01 起工具化 · EP42 首用）

**不要再手標逐字稿。** 逐字稿現在是生成物，手標會在重跑時被蓋掉。

```
音檔 ─┬─► tools/transcribe.py ──► ep<N>/<檔名>.srt
      │
      └─► tools/build-transcript.mjs ep<N> --srt <srt>
              │  套 tools/asr-fixes.json（專有名詞；口誤數字一律不動）
              ├─► ep<N>/ep<N>-逐字稿.md          給人看／貼 Notion
              ├─► ep<N>/transcript-timing.json    每句 start/end/dur ← 預算計算唯一依據
              └─► ep<N>/shorts-candidates.json    自動掃出的候選，不等於定案

正式音檔若在轉錄後又剪過空白／贅詞：
母帶 timing ＋ audio-edit-receipt.json（exact keep segments）──► 正式 MP3 時間軸

人工複核候選 ──► ep<N>/shorts.json（窗、主角／答案／收尾 cue、exact evidence、逐句刪除清單）
              │
              ├─► tools/check-shorts.mjs ep<N>    ← 過不了不准定稿
              └─► tools/render-shorts.mjs ep<N>   ← 產本機標註版＋current receipt
```

`shorts-candidates.json` 由 `build-transcript.mjs` 隨逐字稿自動產生；它只代表「候選已掃出」。候選仍要人工判斷能否獨立成立、是否踩明牌紅線，再定成 `shorts.json`。`shorts.json` 必須用 `transcript_timing_sha256` 綁定當下的 `transcript-timing.json`，逐字稿重轉後舊決定不得沿用。

EP48 起使用 `shorts-selection/v3`：**剪輯時間一定要對正式音檔，不准對母帶或剪輯前 SRT。** 最省的路徑是直接拿正式 MP3 轉錄；若正式 MP3 是由母帶 `atrim + concat` 產生，則必須留下 `audio-edit-receipt.json`，內含母帶／正式音檔指紋與 exact keep segments。`shorts.json.audio_edit_receipt` 綁 current receipt SHA；checker 會由 cue 與 keep map 重算正式音檔時間，不接受人工另填一組 offset。正式音檔、SRT、timing、receipt 或 recording binding 的 audio identity 任一漂移都要 FAIL。EP47 保留 v2，不回溯製造假紅。

現行 v3 能證明的是「current 母帶／filter script／receipt／正式 MP3 指紋彼此一致，且時間軸可由 canonical `atrim + asetpts + concat` 重算」；**不能單靠 receipt 證明該 MP3 bytes 真的是執行這份 filter script 產生的**。若要把生成 provenance 升成硬證據，需另有可重放的編碼工具與 generation receipt，或重編碼後做 output hash readback；本輪不假裝已有這一層，也不在 shorts gate 內重編碼。

`tools/shorts-policy.json` 是 clip 支數與 mechanics 的唯一 typed source；`episode-types.json` 只管哪種節目要評估短影音。`check-shorts.mjs` 實際會擋的（不是提醒，是 exit 1）：

| 檢查 | 判準 |
| --- | --- |
| 成品長度 | 一般片 `to.end − from.start − 刪除秒數` 落在 60-90s；使用者明確指定的超短版須在 clip 寫 `ultrashort: true`，允許 20-59.99s。**用牆鐘不用 dur 加總**——你剪掉的是整段時間軸，句間停頓也一起帶走 |
| 宣稱 vs 實算 | `final_seconds` 與實算差 >3s 就擋 |
| 語意錨點 | EP47 起使用 `shorts-selection/v2`：`subject_cue` 與 `answer_cue` 都須落在前 8 秒，`closing_cue` 後不得再拖超過 8 秒；三者都要在窗內且未被整句刪除 |
| 輸入綁定 | `episode` 必須等於目前集數，`transcript_timing_sha256` 必須等於 current timing 檔 |
| 正式音檔時間 | EP48 起為 v3：驗 `audio-edit-receipt.json`、母帶／SRT／timing／正式 MP3 hashes 與 recording binding audio identity，再從 keep map 重算每支正式 MP3 起訖；cue 跨剪輯斷點或落在刪除區直接擋 |
| 決定互斥 | 同一集不得同時存在 `shorts.json` 與 `shorts-skipped.json` |
| 兩層證據 | `evidence` 至少兩筆 `{kind,cue,quote}`；至少兩種 kind，quote 要 exact match current、窗內且未被刪掉的 cue |
| 支數與順序 | 2–4 支；`n` 必須依 `from_cue` 時間順序連續為 `1..N`，不得為湊三支補爛片 |
| 型別 | 必須是七型之一 |
| 標題 | ≤20 字、禁破折號、禁買賣指令詞 |
| 錯誤數字 | 窗內若含 `recording-corrections.md` 標 ⚠ 的句子且沒刪掉 → 擋 |
| 段落重疊 | 同一段素材不能剪兩支 |

> ⚠ **`recording-corrections.md` 的引文必須逐字**（含贅字、含口誤）。gate 是拿引文去 substring 比對逐字稿；引文被順過就比不到，gate 就變裝飾品。EP42 差點因此漏放一句「64 **張**股票」——單位講錯，字幕會放大。

> ⚠ **ASR 沒解出來的專有名詞不進短影音**。不確定就標記待確認、不要猜一個像的填上去。EP42 的「銀幫」曾被順手改成「鴻準」——那是編的，不是聽到的。

## 前 8 秒先答：8 秒是 gate，0–3 秒是人工目標（2026-08-14 立；2026-08-23 升級 v2）

兩件不同的事，過去混在一起講，導致有人想把 3 秒升格成硬 BLOCK：

| | 判準 | 性質 |
| --- | --- | --- |
| **machine gate** | `subject_cue` 與 `answer_cue` 必填、落在窗起點後 **8 秒內**、不能是被整句刪掉的那句 | 驗的是位置與 currentness；答案是否真的回答標題，仍要 Claude＋Codex 語意複核 |
| **人工編輯目標** | **0–3 秒內主角或衝突要到場** | 剪輯時的方向，**不是 checker 判準，不得升成 BLOCK** |

**為什麼 3 秒不能當硬 gate**（本輪實測後退回）：

2026-09-13 修正：前 8 秒與片尾距離按**剪後片段**計算，扣除窗內有精確起訖的整句剪除，並與正式音檔 keep map 合成。partial cut 沒有字級時間，不得用字數估秒讓 anchor 假過；8 秒門檻本身不變。

- **本 repo 目前沒有 organic Reels 的逐秒留存或 matched test** 能支持 3 秒 hard BLOCK。沒有這個證據就把它寫成 BLOCK，是拿通則當實證。
- 只驗 cue 的開始秒數仍是 proxy：機械 gate 能防「答案晚一分鐘」這種明顯假綠，驗不到語意是否真的回答標題。
- 會誤殺：某支的口播 hook 落在第 4 秒，但前三秒已有字卡先交付了衝突——按秒數會被判死。
- 會撞另一條 gate：某支若硬砍前 7 秒，成品會從 60s floor 以上掉到 floor 以下，變成違反長度規範。

`check-shorts.mjs` 自 2026-08-23 起也會驗 `from_cue ≤ hook_cue ≤ to_cue`；窗外 cue 不可能再靠負 offset 假過。整句刪掉 hook 仍會直接 FAIL。

## 成品獨立成立（2026-08-14 立）

每支要在自己裡面把**一個衝突講完**，不是 carousel 或 Podcast 的廣告。片尾不得停在「詳細請聽節目」這種把答案外包出去的收法。

⚠ **這條是人審，不做 title regex。** 用標題關鍵字（完整版／詳見／請聽）擋抓不到真問題——導流可能出現在最後一句口播或收尾字卡而標題全乾淨；反過來，一支已經把答案給完、最後才補一句導流，不該被判不獨立。

## 不強迫每集產出（2026-08-14 主持人裁定）

**不設「每集必出一支開獎短影音」。** 有合格素材才做；沒有安全候選要能誠實記錄「本集無」，不得為了湊數把不夠格的段落送出去，也**不得為了過 gate 另寫或補錄原本沒講過的口播**。

短影音一律**從實際錄音挑段**。

⚠ **兩個不要誤讀的邊界**：

- **開獎素材只有週五型才有。** `episode-types.json` 規定週三禁止 `formal_reveal`、也沒有卡②；週三出現開獎型 clip 應判 FAIL。合理的規則是「週五必評估候選、發布非義務」，無合格音窗時交一筆具名的「無安全候選」記錄。
- **「近零剪輯成本」沒有證據。** `render-shorts.mjs` 只產 Markdown 標註版與綁定 inputs/output hash 的**本機 render receipt**，**不產 MP4、字幕、9:16、音畫合成或發布 receipt**；方形 PNG＋音檔仍要處理直式安全區與聲音。沒有單人工時資料以前，既不能宣稱撐得住、也不能宣稱撐不住。
- **「某幾集完全沒做短影音」的說法要小心。** 只有部分集有 canonical `shorts.json`，但缺正式 artifact ≠ 零投入——例如稿內已有標記、或另有選段裁定檔的集數，那是缺 artifact 不是沒工作。

## 完成層級不得混講（2026-08-23 立）

| 可說的狀態 | 必要證據 | 不代表 |
| --- | --- | --- |
| 候選已掃出 | current `shorts-candidates.json` | 已選段、已標示 |
| 選段已定案 | current `shorts.json` 通過 `check-shorts.mjs` | 本機標註版已產、Notion 已寫入 |
| 本機標註版 current | `render-shorts.mjs ep<N> --check` 通過，且 receipt hashes／marker 數全吻合 | Notion 已標示、MP4 已完成 |
| Notion 已標示 | 寫入**實際逐字稿位置**後重新 fetch live page，起訖 marker 數與 anchor adjacency 均吻合 | 影音剪輯或發布完成 |
| 短影音已完成 | 另有 MP4／字幕／9:16／音畫與發布階段所要求的 receipt | 不能拿 Markdown 或 gate PASS 代稱 |

所以 `render-shorts.mjs` 的成功訊息只能寫「本機短影音標註版 current」；沒有 live Notion readback 時，禁止寫「已進 Notion」或「逐字稿已標示」。

## 定案不得 solo（2026-08-14 立 · 現況 planned）

短影音選段定案要保留：shared-doc 原文互讀、直接 concede／refute、具名 sign-off。

⚠ **現行 runner 沒有驗這份 receipt**，所以這條目前狀態是 `planned`，不是 live BLOCK。在 checker 接上以前，它靠製作紀律執行，不要在報告裡宣稱它已經擋得住。

## 標示格式（固定）

- **旁白不加說話人前綴**（2026-07-30 用戶定）：逐字稿每行就是 `[MM:SS] 內容`，
  **不寫 `奎叔：`**。單人口播沒有第二個說話人，每行掛前綴只是噪音。
  （EP39 那版有前綴是舊做法，不要照抄。）
- **起點**（放段落開頭，**獨立成一行，別黏在別的句子後面**）：
  `## 🎬 短影片 #N｜標題「TITLE」｜約 XX 秒｜正式 MP3 MM:SS–MM:SS｜`
  需要配圖卡再加 `配〈圖卡名〉圖卡`。
- **收尾**（放段落結束，獨立成一行）：`## 這裡結束`；
  要收尾字卡就寫 `## 這裡結束（收尾字卡：一句金句）`。
- 編號 #1 起，一集 **2–4 支**，寧缺勿濫。支數由 `tools/shorts-policy.json` 給 checker 與 renderer 共讀；零支須留下具名 `shorts-skipped.json`，不得用空陣列混過。

## 挑段標準（要全中）

- 不靠前後文就能獨立看懂（沒聽整集也懂）。
- 開頭第一句就是鉤子（決定完播率）。
- 優先七型：**比喻／認錯／白話教學／預言兌現／族群反差／判準反差／操作紀律**
  （EP29 和牛餐車＝比喻、EP30 可轉債是什麼＝白話教學、EP34 金融作帳三天收九成四＝預言兌現、認錯圈粉每集都好用）。
- 一般分析片以 **60-90 秒**剪完；使用者明確指定做超短版時，在 `shorts.json` 該 clip 寫 `ultrashort: true`，只允許 20-59.99 秒，不全域放寬一般片門檻。
  - ⚠ **刪除線要先算預算再標**（2026-07-30 EP41 實測）：刪除線＝剪掉，所以
    「原窗長度 − 標刪總秒數」必須仍 ≥60 秒。EP41 兩段原窗只有 64.6s／63.2s，
    可剪預算只有 4.6s／3.2s——照 EP39 那種大刀標法會把成品打到 45 秒，直接違規。
    正確順序：先用 SRT 算每句秒數 → 按「最沒營養」排序 → 在預算內挑 → 再標。
- 不得靠重複結論或空話撐秒數。一支至少要有：**前 8 秒主角與答案＋兩層 exact evidence＋靠近片尾的完整收尾＋一個可帶回盤面的判讀方法**。
- 兩層證據可從「價格／漲跌幅、法人籌碼、營收獲利、前集事前條件、實際進出」中挑兩種；只報一個數字加一句結論，視為摘要，不是可發的短影音。

## 紅線（絕對不做成短影音，會變明牌）

- 逐項報「我買了什麼」的**買進個股清單**（截圖脫離語境＝報明牌）。
- **forward-looking**：下週布局表／目標價／喊空清單／期貨淨空方向（需整週 context，易被當推薦）。
- **已漲 >20% 的個股配漲幅%當主角**（追高誘餌）；這種只能當比喻裡的「路過例子」，不掛漲幅／雙買框架（EP34 南亞就是只准路過、不准獨立成片）。
- 稿裡還是 placeholder（如【奎叔填】）的內容不可先剪。

## 口徑鐵律

標題禁破折號、不點買賣、用詞新鮮（不回收舊比喻）；數字標單位（張／萬張／家數／累計幾天）、只講已發生不預測；認錯要大方，不自嘲。

## 範本（Notion）

- EP29（4 支）：漲最兇不是權值股／NVIDIA 和牛技嘉餐車／三把尺量技嘉／同一筆錢接力紀律
- EP30（2 支）：可轉債窗打開了（配圖卡）／可轉債是什麼為何噴
- EP34（4 支）：繩子沒動手卻換了一批／我看錯了忘了接刀的手也會鬆／作帳的錢三天收掉九成四／權證買到跟正股同一個漲幅等於白做
