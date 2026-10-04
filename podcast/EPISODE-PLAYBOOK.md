# 韭菜之聲 · 單集製作 PLAYBOOK（canonical）

**這份檔是什麼**：把「做今天的 podcast」變成可執行工序的細部權威。共同關鍵路徑、週三／週五差異與真正需等收盤的項目先看 `episode-workflow.md`；本檔再列交付物、相依與 gates。

**紀律（違反 = 本檔失效）**：
- 本檔**不複述規範內容**，只給 `file:§anchor` 指過去。規則全文以 pointer 指向的 canonical 為準；本檔與 canonical 衝突時 **canonical 贏**。
- 引用一律用 semantic anchor（`ep-planning-checklist.md §2.1`、`production-guideline.md §族群榜口播輸出格式 LOCK`），**禁 `檔名:行號`**（行號會漂）。
- 標【本檔新增】的段落＝規範裡沒有、由本檔決定的事（三方分工、工序相依、時間軸、缺件補救）。這些是本檔自己的 canonical；其餘一律轉指。
- 所有指令的 cwd 一律 = `docs/self-media/podcast/`。

**三層 authority**：本檔（工序＋分工＋相依）→ `audience-and-tone.md`／企劃／口播／voice／圖卡／短影音各自 canonical（規則全文）→ tools/ 各 gate（機械判準；規則與程式碼衝突時以程式碼行為為準，並回頭修文件）。

最後更新：2026-09-07（星期一；EP53 起程式原料＋Cowork 主筆協作）

**EP53 起的工序覆蓋規則**：日常入口只讀 `cowork-workflow.md`，研究／自我回評方法只讀 `editorial-method.md`。本檔下文的「Code 先各寫完整 memo／主寫者輪替／11:00 選題、12:30 完稿／錄後才做標題」保留為 EP50–52 legacy，不適用新集。新集由程式交原料，主筆研究與三段稿、標題敘述（主筆身分依 `cowork-workflow.md` 開頭：2026-09-18(Fri) 起週五、2026-09-23(Wed) 起週三為本機 Claude Code CLI，Cowork 雲端排程只讀回報）；Code 雙方各自讀原件反證，沿既有 memo→debate→thesis→audience→canonical 稿的同輪錄音驗收，不另開選題。圖卡平行，音檔後才產最終逐字稿及 shorts。欄位、口播責任、資料／發布／視覺 gate 仍按下文；正式 research-mainline 選股的獨立 issuance 審查不受此主筆分工變更影響。

---

## 0. 開工前現在就會撞到的牆（2026-07-28 實測，**每次開工先重跑確認是否已解**）

這一節是**現況快照不是規則**。每條都附當下的實跑輸出；解掉了就把該條刪掉，不要留著當背景噪音。

**① `## 推薦標題` 這個硬性要求沒有 canonical 來源**

`tools/check-ep-deliverables.mjs` 硬驗 `title-and-description.md` 要有恰 1 節 `## 推薦標題`（節下 ≥10 字）與恰 1 行 `用散戶視角，與大戶座談。`，但這兩個字串 grep 四本規範**全部 0 命中**。
現況：**checker 就是 de facto canonical**。要改格式必須同時改 checker，不能只改文件（因為文件裡根本沒有）。

**② `ep<N>/card-qa.config.json` 缺席時 checker 靜默降級**

`check-card-qa.mjs` 沒有該集 config 時只印一行「無該集 config（只跑通用斷言）」然後照樣綠。
EP40 實物就沒有這檔 = **現況已經在靜默降級**。該集特有的全名／禁詞／必含句斷言等於沒跑。
每集要嘛補這檔，要嘛在 handoff-gate C 區明寫「本集無特有斷言」——不要讓它默默不存在。

**③ 全市場週漲幅掃描沒有可執行入口**

任何「領軍／最強」斷言的前提是全市場掃描（TWSE MI_INDEX ＋ TPEx dailyQuotes），
但樣板腳本原本在 `.tmp/ep39-overnight-dump/`，該目錄已被磁碟清理刪除，現在**每集重寫**。
在它被收進 `tools/` 之前，這一步是本 PLAYBOOK 唯一沒有指令的環節。

---

## 1. 觸發詞

以下任一句 = 啟動本 PLAYBOOK（`.claude/skills/podcast-episode/SKILL.md` 為薄入口）：

- 「做今天的 podcast」／「做這週的 podcast」／「幫我做這週韭菜之聲」
- 「做 EP42」／「開 EP42」／「EP42 開工」
- 「寫本週 podcast」／「整理成節目稿」（`production-guideline.md §觸發方式` 原有四句）
- 「做週三集」／「做週五集」／「做族群榜」／「做誰先表態」

### 日常雙模型口令（EP49 起；使用者只要兩句）

- 「**現在開始做 Podcast**」（`現在開始做Podcast` 同義）＝收到的模型必須自行判定集號、日期與集型，自己做並透過 `dispatch-agents` 真的啟動另一模型；使用者不必補 `EP<N>`、「你們一起」或「錄音優先」，也不得以「我替對方想過了」充數。
  1. 先讀 `episode-registry.json`。active 為 `in_production`，且該集沒有 `ep<N>/recording-binding.json` 或可唯一辨認的 current 錄音檔，才以 active 為 target。若已有 binding／錄音，先唯讀查 [Firstory 官方 RSS](https://open.firstory.me/rss/user/cmmlxzdca1gpj01y9fau407u4)：必須在**同一個 `<item>`**精確命中標題前綴 `EP.<N>｜`、非空 `guid`、`pubDate` 與 `enclosure`，才算該集已上架；不得用網頁的 episode count、RSS item 數量、最新日期或「大約是這集」推定。證據成立時，「現在開始做 Podcast」本身即授權**本機 bookkeeping**，只把該集 `status` 從 `in_production` 改為 `published`，其餘欄位逐字保留；修改前後各讀 current SHA 與 `active_episode`／`status`／`air_date`，任一 concurrent drift 就停止，readback 正確後才依 P1–P4 推導下一集並 dry-run→真 rollover。這不含任何對外發佈動作。RSS 未命中、身分對不上或仍未上架時，一律 `BLOCKED` 並只回「上一集尚未確認上架，先完成收尾或上架後再開下一集」，不得改 registry、draft 或 rundown，也不得用 `--exception-file` 代替公開證據。active 原已 `published` 則直接依 P1–P4 推導合法下一集。接著對撞 target 與 registry。active 已是 target：**T−1 只讀 registry 的 `active_episode`／`air_date`／`slot_type` 三欄，不跑 `check-active-episode-date.mjs`**；該 gate 只在 target air date 當天、錄音 lane 開場跑一次，也不得為了讓它綠而把 air date 冒充 `--today`。其他 mismatch（跳號、日期／slot 不明或 current artifacts 指向另一集）一律 `BLOCKED`，不得先建目錄。
  2. 今天早於 target air date＝T−1 lane：完成 prior debt、事件／上下游廣搜，並讓 Codex 與 Claude 各自交一份獨立研究 memo；Friday 另完成 reveal adjudication 骨架。這一段不先用 audience brief 選答案。
  3. 今天等於 target air date＝§4.1 錄音 lane：先交換 memo，各一次 concede／refute，選 `editorial-thesis.md`，才建 audience brief、rundown 與 draft。最新完整交易日已足夠就能錄；當日 T86、17:15 refresh、圖卡與 release artifact 不是錄音門。
  4. 錄前辯論只做一輪：每個模型具名寫一項接受與一項反駁，然後編輯必須選，不把兩份 memo 全部合併成沒有優先順序的稿。
- 「**錄完了，該收尾**」（`錄完了該收尾` 同義）＝自行用 registry 與 current recording artifact 鎖定本集。第一個 production check 先處理 recording binding：`ep<N>/recording-binding.json` 不存在時，才可跑 `bind-recording.mjs ep<N> --audio <current錄音> --by <模型>` 建立；已存在時**只准跑 `bind-recording.mjs ep<N> --verify`**，紅了就 `BLOCKED`，不得重綁、不得先改稿。接著透過 `dispatch-agents` 啟動另一模型，release lane 做到 §9 步驟 4 handoff-gate 全表：最終逐字稿、圖卡、shorts、雙 reviewer audience/tone 互審、visual signoff 與 final handoff。再補 §9 步驟 7 的 Ledger 與 §7.5 回寫，才算本地收尾。使用者不必補 `EP<N>`；只有多集錄音互相衝突或找不到實際錄音時才回 `BLOCKED`。貼 IG、改 Notion、`mark-published` 仍須使用者當次明示授權。本地收尾不會冒充已上架；現行 `mark-published.mjs` 只更新 `published-calls.json`。日後再收到第一句時，由第一句查公開證據並做受限的 status 對帳，不要求第三句口令，也不得無公開證據改狀態。
- 空格、逗號與句號不影響上述兩句的意圖判定；舊的帶 EP 技術口令仍可辨識，但不再要求使用者記憶。
- **不觸發**：沿用下列既有三項；只問單一數字、只改一張已出貨卡、只補逐字稿，不跑完整 preflight。

**只准回三類狀態，不准寫「差不多完成」：**

- `T−1 READY | BLOCKED`：附 prior-debt、兩份獨立 memo 與原始來源範圍。
- `RECORDING READY | REVIEW_REQUIRED | BLOCKED`：附下面整塊 stdout、`editorial-thesis.md` 與兩邊 concede／refute 原文。
- `FINAL PASS | BLOCKED`：附 audience/tone handoff、deliverables aggregate、數字／卡片／visual gate 的實際輸出。

```bash
date "+%Y-%m-%d(%a) %H:%M:%S %Z"
node tools/check-recording-ready.mjs ep<N>
printf 'exit=%s\n' "$?"
shasum -a 256 ep<N>/editorial-thesis.md ep<N>/rundown.md ep<N>/draft.md
```

判斷收據是否過期時，讀的人要拿收據裡三行 SHA 對 current 檔重跑最後一行；任一不同就退回重跑，不得當 ready。Linux 沒有 `shasum` 時用 `sha256sum`。這是人工可核收據；現行 gate 自己沒有 hash／時間 binding。兩句口令也不能保證流量、預測正確或以程式證明文字由哪個模型輸入；它們能 fail closed 的是 target、current artifact、實際 gate 與可反查的雙模型原文。缺證據不得宣稱 ready／pass。

**不觸發**：只問單一數字、只改一張已出貨的卡、只補逐字稿。那些走各自的工具，不必跑整條 preflight。

---

## 2. Preflight（開工前，只驗算不產內容）

順序不可調換。任一項不一致＝停，先修再開工（`ep-planning-checklist.md §-1` 四項全過才准開工）。

### P1 · 集號驗算
- canonical 唯一來源＝`ep-planning-checklist.md §3 主題 Ledger` 尾列 EP ＋1。
- `grep -n '^| EP' ep-planning-checklist.md | tail -1`
- **`ls -d ep*` 推集號＝違規**。ep 目錄／檔名／卡／對帳單存在只能報衝突，不得當「已播」證據或 fallback 集數來源（`§-1(a)`）。
- 尾列與最近一集正式發布紀錄不一致／尾列漏補 → 停，先補 Ledger。

### P2 · 集型分流（決定走 §5 還是 §6）
判斷依據是**排定時段**，不是今天星期（`§-1(b)`）：

| 條件 | 結論 |
| --- | --- |
| 本集號為奇數且節奏正常 | `slot_type=wed` → 走 §5 週三型 |
| 本集號為偶數且節奏正常 | `slot_type=fri` → 走 §6 週五型 |
| 特輯／停播／連假改期／補播 | `slot_type` 沿用**被取代時段**；manifest 必填 exception 五欄（reason／original_slot／replaces／counts_as_episode／next_normal_slot），缺任一欄 checker FAIL |

奇偶只作異常警報（checker 的 paritySuspect），不是判準。**只改 `--slot` 或 manifest 的 slot 欄不能降級另一集型的 gate。**

### P3 · 四欄鎖定寫進 brief 與 rundown 第一行
`target_episode` / `air_date=YYYY-MM-DD(週X)` / `slot_type` / `previous_published_episode`。
星期一律用工具算：`date -j -f %Y-%m-%d <air_date> +%A`，**禁心算**（`§-1 前言`；EP39 事故連 reviewer 都算錯）。

### P4 · rollover registry，再建目錄與 manifest

`--episode auto` 只讀 `episode-registry.json.active_episode`；它不會從日期、目錄或 Ledger 猜下一集。T−1 先用四個已鎖定欄位完整 dry-run，確認 readback 後才真正 rollover：

```bash
node tools/rollover-episode-registry.mjs \
  --target ep<N> --air-date YYYY-MM-DD --slot wed|fri \
  --previous-published ep<M> --dry-run
# dry-run 輸出完全正確後，原指令移除 --dry-run 再跑一次
# 真 rollover 後唯讀核對 registry 的 active_episode／air_date／slot_type
```

T−1 不跑 `check-active-episode-date.mjs`，也不得把 air date 冒充 `--today`；該 gate 只在 target air date 當天由 15:01 scheduler／錄音 lane 執行。不得把「上一個有目錄／有錄音的 episode」猜成 `previous-published`；以 registry 的正式 `published` 狀態為準。若真有補播或尚未上架例外，先落一份具體 exception JSON，再明示 `--exception-file`。工具拒絕覆寫、跳號、重複日期與錯誤 slot，寫入後會用 canonical loader 重新 readback。

確認 active episode 正確後才建立檔案：

```bash
mkdir -p ep<N>
cp tools/ep-deliverables.wed.template.json ep<N>/deliverables.json   # 或 .fri.
```
改 `episode` / `slot` / 各角色路徑（卡片檔名要填真實日期）。EP40 起缺 manifest checker 不退回猜檔名，直接 FAIL。
**【本檔新增】中途才發現漏建 manifest（EP41 現況）**：立刻補建，填**已產出物的真實檔名**，不重跑已通過 verify 的產物；manifest 不是 append-only 物件，補建不算違規，漏建才算。

EP50 起，此時先不建 audience brief。研究室完成兩份獨立 memo、一輪辯論與 `editorial-thesis.md` 後，才跑 `node tools/check-audience-tone.mjs ep<N> --init-brief`。`--init-brief` 拒絕覆寫；brief 是公開表達的 durable input，不是預先限制研究結論的表單。

### P5 · 開工前必讀（brief 要貼路徑，可 `ls` 到）
清單全文在 `ep-planning-checklist.md §0 開工前必讀`。本檔只補一條**跨檔對照表**（規範刻意不複述，導致只讀一本無法交稿）：

| 這一步 | 開哪本的哪一節 |
| --- | --- |
| 研究發散／產業傳導／同層比較／資金替代 | `editorial-method.md §研究次序` |
| 主張選完後的受眾 entry state／內容 job／主角／衝突 | `audience-and-tone.md §1–§12` |
| 算集號／集型／工作歸屬 | `ep-planning-checklist.md §-1`、`§3` |
| 排三段骨架 | `ep-planning-checklist.md §1`、`production-guideline.md §固定三段架構` |
| 週三第一段／族群榜 | `production-guideline.md §週三大盤 / 本週族群榜深度 gate`、`§族群榜口播輸出格式 LOCK`、`§上市／上櫃雙市場 coverage LOCK`、`ep-planning-checklist.md §2.1` |
| 任何數字 | `ep-planning-checklist.md §2.2` 及 `§2.2.1`–`§2.2.3` |
| 週五開獎／母體 | `ep-planning-checklist.md §2.2.4`、`§2.2.5`、`§2.2.6`、`§4 週五型集 SOP` |
| 寫稿口吻 | `voice-profile-奎叔.md §6 §7 §8 §8.5 §9.1 §10 §13 §13.5 §15B` |
| 卡（週三） | `card-format-system.md §4.6`、`§4.5 A–F`、`§H` |
| 卡（週五） | `card-format-system.md §4.1`、`§4.5 A–G`、`§H` |
| 交付 | `handoff-gate.md` 全表 |

### P6 · 雙模型獨立 kickoff（【本檔新增】）

產出 Codex 與 Claude 各自的實體 brief，兩份都含 P1–P3、slot_type、`editorial-method.md`、前 1–2 集與上個同型集、原始來源範圍與本集 exception。不附另一模型的 memo、不附預選答案、不把排名 JSON 當研究結論。

兩份 memo 齊後才交換，每邊各一次 concede／refute，編輯選出 `ep<N>/editorial-thesis.md`。然後以 `node tools/check-audience-tone.mjs ep<N> --init-brief` 建 audience brief、填妥受眾與條件題，再開始 research／rundown／draft。錄前唯一出口 `check-recording-ready.mjs` 驗 brief 是有效 object 且順序正確；會掃圖卡／shorts 的完整 audience checker 留到 release handoff。派工規則走 `dispatch-agents` skill。

---

## 3. 帶狀化：每集固定 vs 每集要重新判斷

**每集固定（照抄上一同型集即可，改動要走推翻決議）**

| 面向 | 固定的東西 |
| --- | --- |
| 稿 | 開場句、收尾句、三段 heading、免責次數與位置。**本檔不抄實際字串**——那些同時是 `voice-profile-奎叔.md §10` 的規範與 `tools/check-ep-deliverables.mjs` 的字串斷言，抄進來等於三份要同步。要知道確切字串就讀那兩處，checker 是最終判準 |
| 三段骨架 | 週三＝市場劇本／追蹤清單對帳＋本集主張／持倉；週五＝市場劇本／舊主張開獎＋下週預判／持倉（`ep-planning-checklist.md §1`） |
| 卡角色 | wed 兩張（weekly_scorecard／sector_board）；fri 預設 `core4` 四張且頁序鎖死 cover→reveal→matrix→ranking；只有 `card-format-system.md §4.1` 可讀性條件成立且 manifest 明填 `core4_plus_evidence` 時，精確改為 cover→reveal→matrix→evidence→ranking（manifest ＋ checker 共同 fail-closed） |
| 卡 DNA | 色票六色、字型分工、字距、浮水印字串、封面主標「下週<br>誰先表態？」、footer 口徑（`card-format-system.md §4.5 A–C`、`§4.1`、`§4.6`） |
| 口徑 | 完整「本週」＝上週五收盤到本週五收盤；週三系列卡須另標實際日期範圍。報酬＝除權息還原總報酬；判定四詞（中／大中／失準／平手；歷史卡不追改） |
| gate 鏈 | 本檔 §5.3／§6.3 的指令序列 |

**每集重新判斷（不准照抄，照抄＝事故來源）**

| 面向 | 為什麼要重判 |
| --- | --- |
| 集號／集型／exception | Ledger 推導，目錄名不算數 |
| 窗（week_start／end／as_of） | 對帳單接前一份釘住的 window.end；族群榜是本集交易週；兩者不同窗 |
| 追蹤池成員與檔數 | 現讀 `docs/podcast/tracking-universe.md`（主 repo）。**本檔不記檔數**——`card-format-system.md:416` 明令「成員與檔數一律現讀該檔，本文不複述」，理由就是上次抄了「10 檔」，在 3693 營邦 2026-07-27 退出後過期。記憶裡的名單一律不可信 |
| 選題 | `§3 Ledger` 前兩集講過的不得重講 |
| 主比喻 | `voice §8` 禁用表＋近親判斷；用完要回寫進 §8 |
| 族群收斂、代表股與反證 | 每週資料不同（`production-guideline.md §族群榜口播輸出格式 LOCK`）；不硬造一字定調 |
| 上櫃代表是否必須點名 | 觸發條件每週重算（`§2.1`、`production-guideline.md §上市／上櫃雙市場 coverage LOCK`） |
| 週五 kicker、母體、新標的 | kicker 半鎖公式每集重寫；母體來自 N−2 snapshot；新標的先跑 `preflight-new-call.mjs` |
| 🎬 短影音選句 | 每集重挑，2–4 支 |

---

## 4. 研究與生產分工（【本檔新增】）

| 階段 | Codex | Claude | 程式／其他 reviewer |
| --- | --- | --- | --- |
| 研究前 | 背景跑廣搜、保存原始來源與 as-of；這不代表 Codex 只能管數據 | 核對集號、舊主張與原始來源範圍；這不代表 Claude 不能查數字 | 收集器只產原料、排名與 delta，不產編輯結論 |
| 獨立研究 | 親自讀 primary sources，給完整傳導、同層比較、資金替代與預判 | 親自讀 primary sources，給完整傳導、同層比較、資金替代與預判 | 兩邊交第一份 memo 前不讀對方結論 |
| 辯論與選擇 | 一項 concede＋一項 refute | 一項 concede＋一項 refute | 編輯必須選一個 `editorial-thesis.md`，不 merge-all |
| 公開稿 | 一人主寫、另一人對主張與數據；每集可換主寫 | 一人主寫、另一人對主張與數據；每集可換主寫 | Qwen／GLM 可做語感候選或 hostile QA，不取代兩份獨立研究 |
| release | 執行數據驗證、render、綁定與對帳 | 來源邊界、編輯一致性與 handoff | 依各 artifact canonical 完成圖卡、縮圖與 final review |

本節取代 2026-07-29 的「Claude 只做決策骨架、不產數字／Codex 只做 collect-check-gen」切割。後面 W/F 交付表保留生產 owner 時，不得用來限制錄前研究與推論。

### 4.1 錄音前研究路徑（EP50 起）

錄音前與 final handoff 是兩個 seam。前者只求「資料誠實、觀點夠深、稿能錄」；圖卡、shorts、逐字稿、音檔綁定與 final audience receipt 留到錄音後。不得為了追求整集全綠，把 release 工作倒灌回錄音關鍵路徑。

```bash
# 正常路徑：收盤前凍結事前候選底；週五 15:01 後另補 delta
node tools/collect-editorial-intake.mjs --episode ep<N> --phase preclose \
  --week <本週一 ISO> --baseline <上週五 ISO>
node tools/check-editorial-intake.mjs ep<N> --phase preclose
node tools/collect-editorial-intake.mjs --episode ep<N> --phase postclose \
  --week <本週一 ISO> --baseline <上週五 ISO>   # Friday only

# 錯過 preclose 窗：只能在 air date 15:01 後走 late-start，禁止回填
node tools/collect-editorial-intake.mjs --episode ep<N> --phase late-start \
  --week <本週一 ISO> --baseline <上週五 ISO>
node tools/check-editorial-intake.mjs ep<N> --phase late-start

# 週五收盤後只跑舊主張開獎所需 recording producer；週三不需此 lane
node tools/run-slot.mjs --episode auto --lane recording \
  --week <本集交易週任一日> --baseline <上週五 ISO> --end <本集交易日 ISO>

# 唯一錄前出口：0=READY、3=REVIEW_REQUIRED、1=BLOCKED
node tools/check-recording-ready.mjs ep<N>
```

這個出口只機械驗 current intake provenance、兩份 memo、辯論與 `editorial-thesis.md` 的檔案存在、memo 篇幅範圍與 mtime 先後，並確認 thesis 早於 audience brief、research、rundown 與 draft；另驗週五開獎所需的錄音 producer。週五的標準 preclose 路徑必須再有 postclose delta；已錯過窗時可用 late-start 取代整組，兩者互斥。它不證明兩份研究真的獨立，也不判斷傳導或預判是否正確；分開派工、交換前不讀答案與敵意互審仍由兩模型／主寫者負責。一般情況不要求 `title-and-description.md`、`recording-market-pack.json`，也不跑 `insight-spine` 當語意上游；但第一段若明示採用 air-date 收盤廣度，`recording-market-pack.json` 就成為該句的必要證據，必須通過 recording profile。標題敘述、圖卡、shorts、當日完整排名、T86 與 release artifact 均不倒灌成錄音 blocker。

正常順序是「兩份獨立 memo → 一輪 concede／refute → editorial thesis → audience brief → research／rundown／draft → gate」。錄音日不新增 runner、schema 或 migration；數據不足時誠實講邊界，不為了等全部數據關掉模型的推理。

### 4.2 三帶編輯骨架（不等於固定頁數）

節目與再製圖卡優先服務三件事：下一個完整交易週的大事、前次事件公布後對關鍵個股／族群的價格影響與主觀判斷、下一週族群方向與 checkpoint。三帶都要回到同一個可反駁主張；只是背景的項目標成 context，不擴寫成流水帳。`每週台股大小事` 等非 role-locked companion carousel 是 0–N 頁，沒有新見解就少做；Friday `core4`／Wednesday 固定角色仍照 manifest。Podcast 口語可用第一人稱；圖卡用品牌判斷語氣，不寫「我現在怎麼看」。

**誰在什麼時候拿到什麼**（wed 為例，fri 見 §6.2）：
1. 程式背景廣搜市場、事件、法說、追蹤清單與舊 calls；數據可持續更新。
2. Codex 與 Claude 各自用原始來源寫 memo；不用對方 research 當起點。
3. 兩邊只交鋒一輪，編輯選 thesis；主寫者據此寫 audience brief、rundown 與 draft，另一模型對主張是否被講軟。
4. 錄後才由生產 owner 完成圖卡、shorts、逐字稿、QA 與 handoff。

---

## 5. 週三型（wed）· 六件交付物

### 5.1 交付物矩陣（每件五欄）

---

#### W1 · `ep<N>/draft.md`（口播稿）

- **誰產**：Codex／Claude 依本集主寫者輪替，另一模型對 `editorial-thesis.md` 是否被講軟與數字是否正確；Qwen 可另做語感 hostile review。
- **讀哪節**：`ep-planning-checklist.md §1`（週三第一段／第二段鐵則）、`§1.5`、`§4.1 寫稿前 checklist`；`production-guideline.md §① 大盤週報｜市場劇本`、`§② 追蹤清單深度對帳`、`§③ 持倉動作`、`§去 AI 敘事規則`、`§初稿修稿規則`；`voice-profile-奎叔.md §6 §7 §8 §8.5 §9.1 §10 §12A`（第一段自檢：依內容估時，無秒數預設、最多三個必要數字，具名代表股按 thesis 需要）`§12B`（補坑紀律：上集預告／下車門檻／主角 callback／確認今天是週三還週五）`§13 §13.5 §15B`；`short-video-tagging.md`。
- **抓什麼資料**：**不自行抓**。所有數字引 `ep<N>/research.md` 的編號節，一個字都不新造。開工前跑 `node tools/voice-feedback.mjs --brief` 取上幾集被改掉的 top-3 模式。
- **過哪個 gate**：
  ```bash
  node tools/lint-deliverable.mjs ep<N>/draft.md           # 單檔跑，PASS 0 項
  node tools/check-recording-ready.mjs ep<N>               # 唯一錄前出口
  ```
  人眼（`handoff-gate.md` C 區逐列寫結論）：族群榜段沒有池子座標、沒有替族群預留週五席位；十檔段沒有平均報酬／持股暗示；第三段只買未賣一句帶過。
- **前置相依**：`research.md` 定版（W3）。

---

#### W2 · `ep<N>/title-and-description.md`（上架文案）

- **誰產**：本集主寫者起稿；GLM／Qwen 可出語感候選，另一研究模型對數字與 thesis 一致性。
- **讀哪節**：`voice-profile-奎叔.md §9.1 §13 §13.5 §14`；`ep-planning-checklist.md §1.5`（禁句掃描）；`card-format-system.md §G 封面文案規則`（關鍵字唯一橘的同一套判準）。
- **抓什麼資料**：無新資料；每個數字逐項對 `research.md`。
- **過哪個 gate**：
  ```bash
  node tools/check-ep-deliverables.mjs ep<N>/ --slot wed   # 推薦標題恰1／「用散戶視角，與大戶座談。」恰1／「非投資建議」恰1：這三項驗 title-and-description.md，口播不放免責
  node tools/lint-deliverable.mjs ep<N>/title-and-description.md   # 必須單檔跑
  ```
  ⚠ **禁與 draft.md 同時餵**：每次只驗一份實際交付版本。EP55起口播不放免責，免責保留於節目描述，不把描述當口播稿檢查。
- **前置相依**：錄音完成且 `draft.md` 已反映實際錄音內容；本檔屬錄後 release，不擋錄音。

---

#### W3 · `ep<N>/research.md`（研究底稿／唯一數字錨）

- **誰產**：Codex 與 Claude 各自產完整研究 memo、交鋒後選 thesis；本集主寫者整合已驗證證據與 as-of，另一模型核對差異與被否決結論。兩邊都不能被降成只管數據或只管文案；Qwen／GLM 可另做 hostile audit。
- **讀哪節**：`ep-planning-checklist.md §2`、`§2.1`、`§2.2`、`§2.2.1`、`§2.2.2`、`§2.2.3`；`production-guideline.md §最低資料組合`、`§上市／上櫃雙市場 coverage LOCK`、`§數據日期防呆 gate`、`§Step 4 外部資料搜集`、`§自我評分規則`。
- **抓什麼資料**：
  ```bash
  # 背景研究用：有就更新，不是錄音 blocker
  node tools/collect-market-pack.mjs --recording --episode ep<N> --week <本集交易週任一日>
  node tools/check-market-pack.mjs --pack ep<N>/recording-market-pack.draft.json --profile recording
  node tools/promote-draft.mjs ep<N> recording-market-pack
  # 發佈用：T86 齊後才產全日 canonical，供族群榜與圖卡
  node tools/collect-market-pack.mjs --episode ep<N> --week <本集交易週任一日>
  node tools/check-market-pack.mjs ep<N>
  node tools/promote-draft.mjs ep<N> market-pack
  # 族群榜 canonical
  #   ⚠ collector 寫出的是 sector-board.draft.json（collect-sector-board.mjs:221），
  #     checker 吃 draft、過了才 promote 成 canonical。中間少一步下游會吃到未審資料。
  node tools/collect-sector-board.mjs --episode ep<N> --baseline <上週五 ISO> --end <本集交易日 ISO>
  node tools/check-sector-board.mjs ep<N>/sector-board.draft.json --market-pack ep<N>/market-pack.json
  node tools/promote-draft.mjs ep<N> sector-board
  # 時間序列／美股一律走這支，禁手算 epoch（曾把 epoch 手算成 2025 年而產出假象）
  #   四個參數全部 required；任一檔沒涵蓋目標交易日（錯年份、代碼錯、該市場休市）或收盤價不合法（NaN、無限大、非數字、≤0）就整次中止、不印任何行情數值
  python3 tools/fetch-us-market.py --start <ISO> --end <ISO> --expect <目標交易日> --symbols <代碼清單>
  ```
  `recording-market-pack.json` 如已存在，`price_as_of` 與 `institutional_as_of` 不同時，稿內法人累計只能算到後者。它不存在時就用最新已完整驗證交易日，明說 as-of；不得把上一日法人貼成當日資料。全市場掃描與 TOP N 名冊留在 research 反查，口播不照表念。第三段持倉數字**沒有機器來源**，向奎叔要（見 §7.3）。
- **過哪個 gate**：錄前由 `check-recording-ready.mjs` 驗研究檔存在與順序；兩模型人眼互驗主張、資金替代、反證，以及每個上嘴數字的 source＋as-of。`ep-deliverables.check-all --slot wed` 的大盤 pack、族群榜與 parity 只在錄後 release lane 執行，不得用來擋錄音。
- **前置相依**：錄音 research 只需最新完整交易日與主張所需證據；release 的族群榜／圖卡才要求 `market-pack.json` 與 `sector-board.json` canonical。追蹤清單用於舊主張對帳時，`check-tracking-universe.mjs` 仍須 PASS。

---

#### W4 · `ep<N>/rundown.md`（作戰表）

- **誰產**：本集主寫者；必須直接對齊 `editorial-thesis.md`。
- **讀哪節**：`ep-planning-checklist.md §-1(d)`（每個工作項標 `midweek_update` 或 `formal_reveal`）、`§1`、`§2`、`§0`；`production-guideline.md §錄音長度控制`。
- **抓什麼資料**：無新抓；一律引 `research §N`。時間軸照本檔 §7.1。
- **過哪個 gate**：錄前由 `check-recording-ready.mjs` 驗非空與 thesis 後順序；full `check-ep-deliverables` 只在錄後 final handoff 驗完整交付。人眼必驗：
  - 第一行含 `§-1` 驗算輸出（`grep -n '尾列' ep<N>/rundown.md` 命中）；
  - 三段各標分鐘數；
  - 每個工作項有 `midweek_update` / `formal_reveal` 前綴，且**週三集不得出現 `formal_reveal`**；
  - 錄前不凍結 shorts 支數或標題；若 rundown 留暫定候選，必標「錄後再選」，不得變成錄音 blocker。錄後 final rundown／shorts 才做 exact parity（EP39 兩邊不一致教訓）。
- **前置相依**：`research.md` 已編號（rundown 才有 §N 可引）。

---

#### W5 · `ep<N>/EP<N>-每週對帳單-YYYY-MM-DD.jpg`

- **誰產**：release 生產者跑收集、render 與 overflow；另一位模型複核資料口徑、卡面文案及 1080／240px 可讀性；奎叔或指定視覺 reviewer 簽核。角色可輪替。
- **讀哪節**：`card-format-system.md §4.6 每週對帳單格式 LOCK`（十條鐵則）、`§4.5 A–F`、`§H`；`ep-planning-checklist.md §0.5 週三型`；`production-guideline.md §追蹤清單不是持股績效或新機會池`；`card-format-system.md §6`（成員一律現讀 tracking-universe）。
- **抓什麼資料**：
  ```bash
  node tools/collect-weekly-scorecard.mjs --episode ep<N>   # 窗自動接前一份釘住的 window.end，⚠ 打官方源
  node tools/gen-weekly-scorecard.mjs --episode ep<N>
  ```
  權威池：`../../podcast/tracking-universe.md`（**主 repo，跨 repo**）。
- **過哪個 gate**：
  ```bash
  node tools/check-tracking-universe.mjs                 # 上游：30 天門檻／content_hash／event horizon
  node tools/verify-weekly-scorecard.mjs --episode ep<N>
  node tools/check-card-qa.mjs ep<N>                     # 見 §8.1 已知誤報
  node tools/check-card-source-alignment.mjs ep<N> --record
  node tools/check-visual-signoff.mjs ep<N> --sign <人> --note "<看到什麼>"
  ```
  人眼：`window.completeness` 必須是 `full`（`partial` 卡面與 verify 都不會警告）；crop 原圖底部確認 footer 沒被切、留 ≥25px。
- **前置相依**：`check-tracking-universe.mjs` PASS（池子過期＝對帳單成員不可信，不得當本週權威）。

---

#### W6 · `ep<N>/EP<N>-本週族群榜-YYYY-MM-DD.jpg`

- **誰產**：release 生產者執行 collect→check→gen、全市場掃描與 render；另一位模型 hostile review 池子框架、上櫃代表與最高級斷言；編輯裁定族群收斂與反證。角色可輪替，不硬造一字定調。
- **讀哪節**：`card-format-system.md §2`（代表股榜那段）、`§4.1 全市場籌碼掃描鐵律`、`§4.5 A–F`、`§H`；`production-guideline.md §口播順序 LOCK`、`§族群榜口播輸出格式 LOCK`、`§上市／上櫃雙市場 coverage LOCK`；`ep-planning-checklist.md §1`（禁池子座標）、`§2.1`。
- **抓什麼資料**：`sector-board.json`（W3 已 collect/check/promote）＋ `market-pack.json`。若本集要在卡上顯示逐檔產品細標，另給 episode-local `card-data.json`；排名、報酬與 bar 仍只認 `sector-board.json`。render：
  ```bash
  node tools/gen-sector-card.mjs --episode ep<N>
  node tools/gen-sector-card.mjs --episode ep<N> --editorial ep<N>/<卡目錄>/card-data.json --out-dir ep<N>/<卡目錄>
  ```
  **禁在 renderer 寫字面陣列**、禁 `cp -r ep<N-1>/ ep<N>/`、禁把腳本放進 `ep<N>/`。
- **過哪個 gate**：
  ```bash
  node tools/check-sector-board.mjs ep<N> --market-pack ep<N>/market-pack.json
  node tools/check-predicate-parity.mjs
  node tools/check-card-qa.mjs ep<N>
  node tools/check-card-source-alignment.mjs ep<N> --record
  node tools/check-visual-signoff.mjs ep<N> --sign <人>
  node tools/check-ep-return-basis.mjs --scan <cfg.scan> --footer "<cfg.footer>" [--candidate-source ...]
  ```
  人眼：每列有股名（只有大分類＝IG 縮圖第一眼看不到具體股票＝FAIL）；footer 有 TPEx 就必須榜內真有上櫃股。
- **前置相依**：`market-pack.json` canonical 就緒（`check-sector-board` 要吃它做斷言 parity）。

---

### 5.2 週三支撐產物（不在 manifest，但沒有它 gate 會紅）

| 檔 | 誰產 | 讀哪節 | 抓什麼 | 過哪個 gate | 前置 |
| --- | --- | --- | --- | --- | --- |
| `deliverables.json` | 生產 owner | `§-1(e)` | 無（cp template） | 錄後 final：`check-ep-deliverables --slot wed` | 無 |
| `recording-market-pack.json`（預設為背景資料；稿件採用 air-date 廣度時才成為該句 blocker） | 自動化／當班資料 owner | `§2.1`、`§2.2` | `collect-market-pack.mjs --recording` | `check-market-pack --profile recording` → `promote-draft.mjs ep<N> recording-market-pack` | 無 |
| `market-pack.json` | release 資料 owner | `§2.1`、`§2.2` | `collect-market-pack.mjs` | `check-market-pack.mjs` → `promote-draft.mjs ep<N> market-pack` | 無 |
| `sector-board.json` | release 資料 owner＋另一模型複核 | `§2.1`、`card-format §4.1` | `collect-sector-board.mjs` | `check-sector-board.mjs` → `promote-draft.mjs ep<N> sector-board` | market-pack |
| `return-basis.config.json` | release 資料 owner＋另一模型複核 | `§2.2.2`、`§2.2.3` | 無（同集只有一窗可沿用 legacy `scan/footer`；同時有對帳單窗與族群榜窗時用 `checks[]`，每項以 role 分開宣告 scan/footer） | 週三集缺檔、`checks[]` 空陣列或任一項缺 scan/footer，`check-all` 直接判 FAIL | 各窗 scan 輸出 |
| `card-render-receipt.json` | release 生產者 | `card-format §4.5 E` | 無 | `check-card-source-alignment.mjs ep<N> --record` 產、不帶 `--record` 驗；驗證前先確認 `command -v ffmpeg`，Homebrew Mac 缺 PATH 時用 `PATH="/opt/homebrew/bin:$PATH"` 重驗，禁止拿 `--record` 洗掉解碼方式不一致的假紅 | 卡 PNG/JPG 已 render |
| `visual-signoff.json` | 指定視覺 reviewer／奎叔 | `handoff-gate.md D 區` | 無 | `check-visual-signoff.mjs ep<N> --sign <人>` | receipt 已產（重 render 會失效要重簽） |
| `recording-binding.json` | 錄後生產者 | 無 | 音檔 | `node tools/bind-recording.mjs ep<N> --audio <mp3> --by <人>`，之後 `--verify` | 錄音完成 |

### 5.3 週三工序（相依鏈；同層可並行）

> **⚡ 週三錄音沒有盤後 producer，不需先跑 recording lane。** 背景廣搜與快速 pack 可在
> 研究旁邊另跑，但成敗不進 recording Gate；完整 producer 統一在錄後 release：
>
> ```bash
> node tools/run-slot.mjs --episode auto --lane release             --week <…> --baseline <…> --end <…>   # 錄後／不擋錄音
> ```
>
> 它只從 `episode-registry.json.active_episode` 取得集號與集型；T−1 必須先完成本檔 P4 的 registry rollover 與 readback，Ledger 只用來驗算下一個集號。
> 照下圖的相依順序 spawn，每步後重讀 artifact；某支 gate 紅就只卡那條線，獨立線繼續跑。
> selected producer 齊後回 `REVIEW_REQUIRED`／exit 3（表示等 research／稿，不是 producer 失敗）；release lane 的紅不能覆蓋 recording lane 的狀態。
>
> **下面的圖留作對照與除錯用**——要知道它「為什麼跑這個順序」再讀，不是拿來手動執行。
> 相依關係的 canonical 是 `tools/lib/slot-steps.mjs` 的 DAG，不是這張圖；兩者不一致以程式為準。
>
> ⚠ `run-slot` 只跑 **producer** 那一半。release 判定要另外重跑
> `node tools/ep-deliverables.check-all.mjs ep<N> --slot wed`——
> produce 與 verify 是兩個 seam，不合併（`2026-07-27-wed-fri-production-capability.md` §D1）。

```
Preflight(P1-P6) ─► deliverables.json
        │
        ├─[背景資料] collect recording-market-pack（可與研究並行，不擋錄音）
        │
        ├─ Codex memo ─┐
        │               ├─► 一輪辯論 ─► editorial-thesis ─► audience brief ─► research ─► rundown ─► draft
        ├─ Claude memo─┘                                      └─► check-recording-ready ─► 錄音 ─► bind-recording
        │
        └─[release·不擋錄音] check-tracking-universe ─► 每週對帳單卡
                         └─► collect market-pack ─► sector-board ─► 全市場週漲幅掃描 ─► 族群榜卡
                         └─► 卡 QA／visual signoff／最終逐字稿與雙 reviewer receipt
                         └─► check-all --audience-phase handoff ─► handoff-gate ─► §3 Ledger append
```

**可並行**：兩份獨立 memo、背景收集與 release producer 可並行；release 紅只留 release witness。
**必須序列**：獨立 memo→一輪辯論→editorial thesis→audience brief→research→rundown→draft→recording-ready；錄音後才補 title、卡 render→receipt→signoff（重 render 會讓簽核自動失效）。

---

## 6. 週五型（fri）· 七件交付物

**週五型另有一份逐步 SOP**：`ep-planning-checklist.md §4 週五型集 SOP`（11 步，含 Gate 與 Fail 處置）。本節不複述那 11 步，只補「每件交付物的五欄」與分工。兩者衝突時 **SOP 贏**。
⚠ `ep-planning-checklist.md` 有兩個 `## 4.`（`§4 違規案例` 與 `§4 週五型集 SOP`），引用一律寫全標題。

### 6.1 交付物矩陣（每件五欄）

---

#### F1 · `ep<N>/draft.md`

- **誰產**：Codex／Claude 依本集主寫者輪替，另一模型對 thesis 與逐條開獎；Qwen 可做 hostile review。
- **讀哪節**：`ep-planning-checklist.md §1`（週五三段＋行事曆前瞻鐵則）、`§1.5`、`§2.2.6`、`§4.1 寫稿前 checklist`；`voice-profile-奎叔.md §12A`（第一段自檢：依內容估時，無秒數預設、最多三個必要數字；行事曆只留會改變 thesis 者）、`§6 §7 §8 §9.1 §10 §13 §13.5 §15B`；`production-guideline.md §去 AI 敘事規則`。
- **抓什麼資料**：不自行抓；引 `research §N` ＋ `scoring-population.json` 的逐檔 verdict。撤帳／勘誤句依 `§2.2.6`。
- **過哪個 gate**：
  ```bash
  node tools/lint-deliverable.mjs ep<N>/draft.md
  node tools/check-recording-ready.mjs ep<N>               # 唯一錄前出口
  ```
  人眼：每一條 frozen call 都開獎（失準也講）；判定只用四詞。
- **前置相依**：`scoring-population.json` 已 PASS（F 支撐產物）＋ `research.md`。

---

#### F2 · `ep<N>/title-and-description.md`

- **誰產**：同 W2，由本集主寫者主辦。
- **讀哪節**：同 W2；另加 `ep-planning-checklist.md §2.2.6`（不得在文案改寫已公開承諾）。
- **抓什麼資料**：無新資料；開獎結果逐條對 `scoring-population.json`。
- **過哪個 gate**：`check-ep-deliverables --slot fri` 三條件 ＋ `lint-deliverable`（單檔）。
- **前置相依**：錄音完成且 `draft.md` 已反映實際錄音；本檔屬錄後 release，不擋錄音。

---

#### F3 · `ep<N>/research.md`

- **誰產**：同 W3；Codex 與 Claude 各自研究，主寫者整合證據，另一模型保留反證。
- **讀哪節**：`ep-planning-checklist.md §2`、`§2.2`、`§2.2.1`、`§2.2.3`、`§2.2.4`；`production-guideline.md §Step 4 外部資料搜集`、`§自我評分規則`。
- **抓什麼資料**：開獎那一週的全市場報酬還原資料（`reveal-scan-contract.json` 形態，每列含 `published_return_pct`／`return_basis`／`corporate_action_types`／`return_status`／`source_trace`／`requested_end`／`resolved_end`／`trading_days_used`）；下週行事曆前瞻（法說會、除權息、營收公告、國際大事）一律用 API 拉，禁憑記憶編日期。大盤錄前使用最新完整且已驗證來源，明說 as-of；`recording-market-pack.json` 預設只是可引用背景，只有稿件採用 air-date 收盤廣度時才成為必要前置。錄後圖卡才讀完整 `market-pack.json`，見 §8.4。
- **過哪個 gate**：錄前由 `check-recording-ready.mjs` 驗 research 存在、順序與週五開獎 producer；正式報酬另跑不含 cards 的：
  ```bash
  node tools/check-ep-return-basis.mjs --scan <reveal-scan> --footer "<實餵來源>" \
    [--frozen-calls ep<N-2>/frozen-calls.json] [--twt48u ...] [--capital-events ...]
  ```
  `--cards` 與 full `check-ep-deliverables` 只在錄後 release 使用。
- **前置相依**：`published-calls.json`（N−2）已讀出母體。

---

#### F3.1 · `event-review-verdicts.json` ＋ `event-forward-register.json`（EP50 起）

- **前次事件驗收**：母體讀上一個 Friday 公開 register 的 `events[]`，不得讀圖卡 `editorial.slots[]`。`source_register.path` 與 SHA 必須 frozen，review 的 `source_event_id` 要與母體 exact set equality；每件沿用同一 `event_id`，固定寫 outcome／stance／linked call／date／current 雙證／checkpoint／broadcast，並逐件依序填、依序口播 `prior_view` → `observed_result` → `taiwan_market_implication` → `updated_view`。四欄都要是可直接口播的具體句子，不接受欄名式空話；`stance` 留在 JSON，公開 `updated_view` 禁止用「維持：／修正：／撤回：／待公布：」等審核標籤開頭，必須改成自然句。EP48 是 legacy calendar，EP50 必須結算其四件事件，且 `legacy_stance_basis=reconstructed_from_published_episode`；只可從實際公開稿／卡重建原條件，不得倒填當時不存在的方向。
- **本次下週 register**：`event-forward-register.json` 只放 0–3 件。每件先凍結事前 stance、資金替代／linked call、事件日、current 雙證、checkpoint 與 `broadcast=true`；未來 outcome 不得預填。
- **口播接線**：`draft.md` 用 `<!-- event-review:<event_id> -->` 與 `<!-- event-forward:<event_id> -->` 綁定實際口播。每個 review marker 自己的可見口播區塊，必須 exact 包含上述四欄；只填 JSON、搬到別件、藏在 code fence／HTML comment，或用「結果與立場已交代」等空泛總結都不算。程式驗接線與 carry-forward；研究者仍須對傳導與觀點品質負責。
- **Gate**：`node tools/check-friday-events.mjs ep<N>` 已接進 Friday `check-recording-ready`；少結一件舊事件、另取 review slug、四層觀點缺一、nonlegacy 原立場 drift、延後卻沒有 future checkpoint、forward 超過三件或稿內漏 marker 都是 `BLOCKED`。

---

#### F4 · `ep<N>/rundown.md`

- **誰產**：本集主寫者，必須直接對齊 `editorial-thesis.md`。
- **讀哪節**：`ep-planning-checklist.md §4 週五型集 SOP`（11 步逐步對照）、`§-1(d)`、`§1`、`§2`。
- **抓什麼資料**：不新抓；引 `research §N`。人工覆寫榜單必須在此寫書面理由並標「人工覆寫」。
- **過哪個 gate**：錄前由 `check-recording-ready.mjs` 驗非空與 thesis 後順序；full `check-ep-deliverables` 只在錄後 final handoff。人眼：第一行 `§-1` 驗算行；只貼錄前實際需要的開獎 gate stdout，不為湊 11 步倒灌 release；`formal_reveal` 標籤只出現在本集；`reveal_episode` 等於本集號。
- **前置相依**：`research.md` 已編號。

---

#### F5 · `ep<N>/biaotai-scan.json`

- **誰產**：release 資料 owner 跑腳本與 official date gate；另一研究模型反查退場、續週與排除理由；任何不記分裁定都要有書面證據，不得從榜上靜默刪檔。
- **讀哪節**：`tools/scan_biaotai.py` 檔頭 docstring（**v2 規則的唯一權威，規則即代碼**）；`ep-planning-checklist.md §1 週五誰先表態鐵則`；`card-format-system.md §4.1 榜單來源 v2`。
- **抓什麼資料**：
  ```bash
  python3 tools/scan_biaotai.py --episode ep<N> \
    --week-start <法人窗週一> --week-end <週五> --price-start <前一個週五>
  ```
  ⚠ 會打官方源，四個參數全必填。
- **過哪個 gate**：
  ```bash
  node tools/check-ep-deliverables.mjs ep<N>/ --slot fri     # biaotai-scan 存在性
  node tools/check-ma20-coverage.mjs ep<N>                   # MA20 除權息還原 runtime 對帳
  ```
  人眼：`metadata.rule_version` 與 `validation.official_date_gate=PASS`；榜單零人工增刪（不同意就進 `observation_only[]` 或 `excluded_by_editorial[]`）。
- **前置相依**：無（可與開獎線並行）。

---

#### F6 · `ep<N>/frozen-calls.json`

- **誰產**：兩位研究模型先共同把已錄公開主張轉成 register；一人填量化欄位，另一人驗真值表與語意，角色可輪替。公開裁決權仍在主持人，模型不得代簽。
- **讀哪節**：`ep-planning-checklist.md §2.2.4`、`§2.2.5`（call 週 R0/R1）；範本 `tools/frozen-calls.template.json`。
- **抓什麼資料**：來源＝`biaotai-scan.json` 的入榜檔；每個 call 必填八欄（call_id／group／unit／direction／window／threshold／benchmark／signals）。**`invalidation` 自 2026-08-21 起是選填**——主持人的判斷基準是「跟大盤走勢對比」，也就是 `threshold` 的期末超額報酬；舊版把它列必填，結果是 agent 每週替四格各編一條主持人沒寫過的個股價格線（EP46 八條即是）。要寫就必須帶 `authored_by`（owner／agent_draft），agent 起草的還要 `owner_signoff{by,at,reviewed_text}`，並寫 `verdict_if_fired`（四詞之一）與 connector（OR/AND）＋ atoms[]；缺任一項開獎時 BLOCK。新標的先跑：
  ```bash
  node tools/preflight-new-call.mjs <代號> [代號...]
  ```
- **過哪個 gate**：
  ```bash
  node tools/check-ep-deliverables.mjs ep<N>/ --slot fri   # frozen-calls JSON 有效且 register 非空、dedup(calls[].group)===groups[]
  node tools/check-ep-return-basis.mjs ... --frozen-calls ep<N>/frozen-calls.json --cards <卡目錄>
  ```
- **前置相依**：`biaotai-scan.json` 定版；新標的 preflight 通過。

---

#### F7 · `ep<N>/下週族群風向/` 輪播卡（預設四張；受限 evidence variant 五張）

manifest 一件。預設四個角色；若 ranking 的必要證據在 LOCK 下實測不可讀，依 `card-format-system.md §4.1` 明填 `core4_plus_evidence`，則精確使用五個角色。兩種 variant 都是**角色不可消失、未知角色不可混入、頁序鎖死**。

| 角色 | 檔名樣式 | 內容分界 |
| --- | --- | --- |
| `cover` | `EP<N>-下週族群風向-01-封面.png` | 主標鎖死、kicker 半鎖公式 |
| `reveal` | `...-02-上週開獎.png` | 一列一檔、`data-call-count`＝1 |
| `matrix` | `...-03-籌碼矩陣.png` | 純回顧（policy=quadrants-v2 起），禁個股級前瞻語 |
| `evidence` | `...-04-逐檔證據.png` | 僅 `core4_plus_evidence`；supporting-only／non-scoring；24px 正文、20px 註記；代號集合須與 ranking ①②完全相等 |
| `ranking` | `core4: ...-04-排行.png`；`core4_plus_evidence: ...-05-排行.png` | 四象限，**唯一計分母體**；深色收尾 |

- **誰產**：release 生產者改 HTML、render 並跑斷言；另一模型 hostile review 卡面文案與縮圖可讀性；兩位研究模型交叉核對四象限歸格，奎叔做最終視覺／公開 call 簽核。角色可輪替。`core4_plus_evidence` 仍只由 ranking 形成 forecast register；evidence 不得擴張母體。
- **讀哪節**：`card-format-system.md §4.1`（整節必讀：鎖死項／每集變／kicker 公式／卡④四象限 LOCK／開獎頁 LOCK／排行頁組織原則／絕對日期規則）、`§4.5 A–G`、`§H`；`ep-planning-checklist.md §2.2.6`（卡③④分工、v2 禁詞、pp 禁令、footer 反洩）。
- **EP50 待還文案債**：下次改動四象限版型或判定詞前，先讀 `ep50/decision-2026-08-30-q1-research-mainline-projection-supersedes-empty-state.md`；N6 仍為未還系列債，N7 已因 Q1 語意取代而過時。
- **抓什麼資料**：`biaotai-scan.json`（榜單與 pill status）＋ `verdicts.computed.json`（開獎 verdict／strip）＋ `scoring-population.json`（其餘開獎 metadata）。卡面數字必由 `shot.mjs` 從 canonical artifact 生成，不得手抄；evidence 與 ranking summary 必共用同一份 source array。
- **過哪個 gate**：
  ```bash
  node ep<N>/下週族群風向/shot.mjs                      # render＋episode-local 斷言（浮水印/角色/分數/總數/禁「手」比喻/全名/footer 反洩）
  node tools/lint-deliverable.mjs ep<N>/下週族群風向/*.html --profile card
  node tools/check-card-qa.mjs ep<N>
  node tools/check-card-source-alignment.mjs ep<N> --record
  node tools/check-visual-signoff.mjs ep<N> --sign <人>
  node tools/check-roster-coverage.mjs
  grep -c 'pp' ep<N>/下週族群風向/*.html                # 必須 0（無 gate，只能 grep）
  ```
- **前置相依**：`biaotai-scan.json` ＋ `scoring-population.json` 都已 PASS；出卡後立刻 `freeze-published-calls.mjs`。

---

### 6.2 週五支撐產物

| 檔 | 誰產 | 讀哪節 | 抓什麼 | 過哪個 gate | 前置 |
| --- | --- | --- | --- | --- | --- |
| `deliverables.json` | 生產 owner | `§-1(e)` | cp `tools/ep-deliverables.fri.template.json` | 錄後 final：`check-ep-deliverables --slot fri` | 無 |
| `definition-lock.json` | 兩模型交叉核對 | `§2.2.6`、SOP step 1 | cp `tools/definition-lock.template.json`；codes[] 逐檔列代號 | `node tools/check-definition-lock.mjs ep<N>` | Preflight 完成 |
| `recording-market-pack.json`（預設為背景資料；稿件採用 air-date 廣度時才成為該句 blocker） | 自動化／當班資料 owner | `§2.1`、`§2.2` | `collect-market-pack.mjs --recording` | `check-market-pack --profile recording` → `promote-draft.mjs ep<N> recording-market-pack` | 無 |
| `scoring-population.json` | 兩模型逐檔互驗 evidence 與 verdict | `§2.2.6` | `ep<N-2>/published-calls.json` ＋ N−2 逐字稿（ASR 原檔優先，諧音變體要人工通讀並記時間碼） | `node tools/check-scoring-population.mjs ep<N>/scoring-population.json` | definition-lock PASS |
| `reveal-adjudication.json` | 生產者初始化；兩模型驗來源與裁定邊界 | `§2.2.6` | `node tools/init-reveal-adjudication.mjs ep<N>`；只裝前次開獎所需 profile、evaluation order 與事後裁決 | `node tools/compute-verdicts.mjs ep<N> --verify`；EP49 起缺檔即 BLOCK | definition-lock／source snapshots 齊 |
| `forecast-contracts.json` | 兩模型互驗，主持人簽公開判準 | `§2.2.6` | **只屬 release 的本集新 calls**；沿用本集事前 versioned profile，不由 quadrant 猜尺 | `node tools/check-forecast-contracts.mjs ep<N>` | EP54 起先依最終卡面名單建立；published-calls freeze 後再驗 exact equality |
| `published-calls.json` | release 生產者跑 freeze；另一模型 verify | `§2.2.6` | 卡 HTML/PNG | `node tools/freeze-published-calls.mjs ep<N>` → `node tools/verify-published-calls.mjs ep<N>` | 輪播卡 render 定版 |
| `card-render-receipt.json` / `visual-signoff.json` | release 生產者／指定視覺 reviewer | `card-format §4.5 E`、`handoff-gate D` | 無 | `check-card-source-alignment --record` / `check-visual-signoff --sign` | 卡 PNG 已 render |
| `review/error-ledger.jsonl` | 兩模型互審（非主持人單方） | `§2.2.5` | 失準／翻轉 call 的 primary_type | `node tools/review-error-ledger.mjs`（report-only、恆 exit 0） | 開獎判定完成 |
| `recording-binding.json` | 錄後生產者 | 無 | 音檔 | `bind-recording.mjs ep<N> --audio <mp3>` → `--verify` | 錄音完成 |

### 6.3 週五工序

> **⚡ 2026-08-01 改版：關鍵路徑是「收盤 → 拿到錄音稿」，圖卡不在上面。**
> EP42 的稿 21:30 才好（收盤後 8 小時），其中 3h20m 是人工判定開獎、1h37m 是等人發下一輪 brief。
> 判定已機械化（`compute-verdicts.mjs`，實測 0.03s 且與三輪人工判定完全一致），
> 週五線也進了 `run-slot` DAG（`lib/slot-steps.mjs`），15:01 由 launchd 自動觸發。
>
> **新榜最終個股線（`scan_biaotai.py`，EP42 實測 2h42m）不在關鍵路徑上**。
> 但「下週族群方向」必須進口播：錄前只鎖族群 thesis、原因、具名股票 payoff 與 checkpoint；
> 完整個股排行與卡片母體在錄音後 finalize。口播若引用上一完整法人日，必須明示 as-of，且不得稱為最終 selection。

```
T−1：Preflight ─► deliverables.json ─► definition-lock.json ─► check-definition-lock
     ─► node tools/init-reveal-adjudication.mjs ep<N> ─► owner 補 post_result_adjudication
     ＋ 預寫不依賴收盤的段（持倉／下週行事曆／法說／聯準會／收尾＝約 44% 的稿）

T 日 15:01 自動觸發 run-slot（recording 先、release best effort）
        │
        ├─[recording] collect-reveal-daily ─► reveal-adjudication ─► compute-verdicts ─► check-scoring-population
        │        （逐日 OHLC 是 ②格 stage_a 紅天數的唯一輸入；①③④ 只吃期末超額）
        │        ─► check-ep-return-basis(--frozen-calls；錄前不帶 --cards)
        │
        └─[release·不擋錄音] full market-pack ＋ scan_biaotai.py ─► check-ma20-coverage ─► preflight-new-call
                 ─► frozen-calls.json
        │
        ─► Codex／Claude 獨立 memo ─► 一輪辯論 ─► editorial-thesis.md
        ─► audience-brief.json ─► research.md ─► rundown.md ─► draft.md ─► lint
        ─► check-recording-ready.mjs ep<N> ─► **READY**
        │
        ─► 錄音 ─► bind-recording
        ─► title-and-description
        │
        ─► 輪播卡 HTML（core4／evidence variant）─► shot.mjs render ─► lint --profile card ─► check-card-qa
                     ─► forecast-contracts.json（EP54 起先建立；checker 仍在 snapshot 後）
                     ─► freeze-published-calls（含 warning shadow 預驗／凍結）─► verify-published-calls
                     ─► check-forecast-contracts
                     ─► check-card-source-alignment --record ─► check-visual-signoff --sign
        │
        ─► 最終逐字稿／SRT＋雙 reviewer receipt
        ─► node tools/ep-deliverables.check-all.mjs ep<N> --slot fri --audience-phase handoff   （錄後總 gate）
        ─► handoff-gate 全表
        ─► 卡貼上 IG 後 mark-published.mjs --url ─► error-ledger 記帳 ─► review-error-ledger
                ─► §3 Ledger append
```

**可並行**：recording 與 release producer 資料源／資料窗不同；release issuance registration 失敗只能紅 release witness，不得再把 recording steps 變成 `ran: []`。
**必須序列**：definition-lock → reveal-adjudication → scoring-population／verdict；獨立 memo → 一輪辯論 → editorial thesis → audience brief → research → rundown／draft。EP54 起 release：render → 建立 forecast-contracts → freeze → check-forecast-contracts → mark-published；較早集數保留舊順序。freeze 缺契約或 shadow 決策漂移時，寫公開 snapshot 前就 BLOCK。若公開檔已寫入、shadow 階段才發生 I/O 錯誤，只跑 `node tools/selection-validation.mjs --episode ep<N> --freeze` 補該階段，不用 `--force` 重凍公開檔；晚於觀察窗即記 MISSED_ISSUANCE。EP49 起 `compute-verdicts` 不得讀本集 `forecast-contracts.json`。

### 6.4 四週「本週台股大事」pilot（獨立 companion，不改週五 core4）

這條線不屬於 F1–F7，也不進《下週誰先表態》的 manifest、四象限或計分母體。它只在週五資料與 Podcast 定版後準備，pilot 固定規劃週日 12:00（Asia/Taipei）；**目前只落流程契約，沒有安裝 launchd／cron／任何外部排程**。

唯一 artifact 名稱是 `weekly-market-events.*`；禁止使用 `weekly-events.*`，避免撞到 `collect-weekly-scorecard.mjs` 已存在的 `weekly-scorecard-<date>-weekly-events.json` 公司行動輸出。

```bash
cp tools/weekly-market-events.template.json ep<N>/weekly-market-events.draft.json
# 填完事件窗、來源 manifest、0–3 件入選與排除原因；本工具不抓資料
node tools/check-weekly-market-events.mjs ep<N>/weekly-market-events.draft.json --expect-stage draft \
  --history weekly-market-events-history.jsonl

# draft PASS 後才複製，將 artifact_stage 改成 canonical，再驗一次
cp ep<N>/weekly-market-events.draft.json ep<N>/weekly-market-events.json
node tools/check-weekly-market-events.mjs ep<N>/weekly-market-events.json --expect-stage canonical \
  --history weekly-market-events-history.jsonl
```

Pilot 第 1 週尚無 history 時可省略 `--history`；第 2–4 週缺該參數會直接 FAIL。

- 0 件時 `release_action=skip`，不 render、不發「本週無大事」空卡；1–3 件才進後續卡片製作與主持人視覺確認。
- checker 以 `tools/weekly-market-events.schema.json` fail-closed 驗 confirmed-only、primary＋獨立 second source、完整日期與星期、scope／payoff／novelty、同 issuer／category 容量、週三 actual／週五 forward 的 hash-bound role boundary。
- Podcast 同源再製只可用 `mode=podcast_companion`，卡面 badge 固定「本集重點」；`claim/date/primary_number/source_set` 與 current Podcast artifact hash 必須逐值一致，不得加新因果、預測或推薦。
- `weekly-market-events-history.jsonl` 只在實際發布後 append `schema.$defs.history_row`；同一 `event_id＋state_version` 不得再次入選。四週只評估供給、overlap 淘汰率、製作工時、首輪視覺通過率、收藏與分享，不用點閱率回頭放寬 selection gates。

---

## 7. 跨集型共用

### 7.1 時間軸（【本檔新增】·錄音日 T 日）

以下是 EP50 起的錄音 SLA。目標不是把「當日盤後資料」做齊，而是在收盤前選完主張與不依賴當日盤後的稿。

> `collect-market-pack.mjs` 若要產當日 canonical，仍受 15:00 以後的 code 限制；但這只是該資料產品的地板，不是錄音地板。節目默認使用最新已完整驗證交易日並明說 as-of。

| 時點 | 動作 | 卡在誰 |
| --- | --- | --- |
| T−1 | prior debt、舊主張待開獎清單、事件／上下游廣搜、Codex 與 Claude 獨立 memo | Codex／Claude／背景程式 |
| T 日 11:00 前 | 交換 memo，各一次 concede／refute，選 `editorial-thesis.md` | Codex／Claude |
| T 日 12:30 前 | audience brief、rundown 與不依賴當日收盤的 draft | 本集主寫者 |
| T 日收盤前 | 週三若最新完整交易日已足夠，可直接 gate 與錄音 | 奎叔／Codex／Claude |
| T 日 15:01 後 | 背景資料 delta；週五另補開獎所需的期末價格 | 機器／Codex |
| T 日 15:30 前 | 只在 delta 改變 thesis、標的排序或失效條件時改稿；週五完成開獎數字 | 兩模型 |
| T 日 16:00 前 | `check-recording-ready` 後錄音 | 奎叔／Codex |
| 錄音後 | release lane：當日 T86、完整排名、圖卡、shorts、逐字稿與 final handoff | 生產 owner |

17:15 的 `refresh-recording-market-pack.mjs` 可繼續更新 release 資料，但不得因成功、失敗或 fallback 改變錄音 gate。需核對 scheduler 時仍用 `node tools/check-recording-refresh-scheduler.mjs --installed ~/Library/LaunchAgents/com.jiucai.podcast.recording-refresh.plist`。

若 T−1／T 日收盤前沒有建 preclose，當集在 15:01 改走 `late-start`；它會明列 `preclose_window_missed`、`no_preclose_to_postclose_delta`、`hindsight_contaminated_selection` 與 `air_date_market_session_intentionally_excluded`。late-start 的候選底、產業籃子與事前主張固定用 air date 之前、本週最新已完整的兩市 session，不得用當日結果回填成盤前選股能力。第一段預設仍須可見口播 frozen exact as-of 並明說不含 air date；只在 JSON／comment 標記不算。

收盤後若當日 `recording-market-pack.json` 已通過 recording profile，可另外只把「大盤廣度」更新到 air date 收盤。稿內必須在同一句直接講 air-date 收盤與廣度比例，並交代產業／族群籃子仍截至哪個 frozen 日期；不必向聽眾解說資料處理過程。上漲家數比例須由 pack 的 TWSE＋TPEx 普通股母體重算。不得擴張成「全部市場資料截至今天」，也不得用當日廣度證明 late-start 候選事前正確。稿一旦採用這個 opt-in，pack 缺檔、集數／日期不符、廣度算術不符或 checker 紅都會阻擋錄音。使用 late-start 寫 memo／thesis 時，反證條件仍必須指向未來交易日，不得拿 air date 已知資訊證明自己事前就會選中。

EP53 起 `post-close-trigger.sh` 的 T−1 preclose、當日 raw-first 與時刻，以 `cowork-workflow.md` 及已讀回的 plist 為準。上表午前完稿是舊版 SLA；若已有可用 current 研究仍可提早錄，日常自動交接不承諾午前完成。

**硬邊界**：錄音日不做 runner／schema／migration。口播錄完之後只准依新資料更新 release artifact 並明示「盤後資料更新」，不得偷改已錄主張。稿的 deadline 是主張與必要開獎數字齊全，不是當日 T86 或 final handoff。

**VOICE-05 的錄前／錄後 seam**：aggregate 不明示 Audience phase 時，一律安全預設 final
`handoff`。EP50 起錄前不跑 aggregate，也不掃尚未產生的圖卡、shorts 或逐字稿；
`check-recording-ready.mjs` 只驗 `audience-brief.json` 是有效 object、檔案順序與稿件本身。
既有 `--audience-phase brief` 只保留給 EP46–49 legacy 診斷，不是新集錄音 gate，
也不得從可刪除的 `recording-binding.json` 推導或自動降級。
`node tools/audit-script-progression.mjs ep<N>` 只是 report-only 手動診斷 CLI，沒有
aggregate／CI 自動 caller。

錄後 final seam 必須先有 current 最終逐字稿／SRT、`recording-binding.json`、candidate manifest
與兩名 reviewer 的逐 candidate structured receipts，再跑 handoff。任一 public artifact 漂移後，
刪除 current `audience-tone-signoff.json` 與 `voice05-candidates.json`，重新
`--init-signoff` 並依新 subject 重審；不得沿用舊 receipt。這個 seam 能阻擋 final 交付，不能倒轉
已經發生的錄音：**它是 final-only control，不是錄音前 hard block**。完整 receipt、typed evidence
anchor、anti-copy canary 與 reserved namespace 規則以 `audience-and-tone.md §11` 為準。

### 7.2 「本週」窗（【本檔新增】·規範對週三集未定義）

同一集會同時存在三個窗，不是 bug，但必須各自標明：

| 窗 | 用在哪 | 怎麼定 |
| --- | --- | --- |
| 市場觀察窗 | 族群榜、全市場漲幅、口播市場結構 | 使用最新完整且已驗證的起訖日；週三可停在前一交易日，卡面與口播寫完整日期，**不得冒稱完整週或等待尚未發生的收盤** |
| 對帳單窗 | 每週對帳單 | 週二 → 週二，由 `collect-weekly-scorecard` 自動接前一份釘住的 `window.end`，**不手填** |
| 開獎窗 | 週五開獎 | 上上集發卡日 → 本集，寫在 `definition-lock.json` 的 `evaluation_window` |

三個窗都要在 research 與卡面各自標 as-of；跨集比較前確認兩集同口徑（休市會讓 4 天 vs 5 天不可直接比）。

### 7.3 第三段持倉資料（【本檔新增】·無機器來源）

`check-holdings-signoff.mjs` 生效集數是 EP42；在那之前持倉數字只能向奎叔要。固定問法：
1. 本週有無賣出？有 → 逐筆要「標的／賣出理由／賺賠％／觸發哪條規則」；
2. 只買未賣的 → 只要標的名與一句理由；
3. 數字落成 `research.md` 的持倉節（如 EP39 的 §12），並在該節寫明口徑（分母是什麼）；
4. draft 只引用該節，**不得做「若不停損會如何」的反事實推算**。

### 7.4 交付物 → lint profile 對照（【本檔新增】·規範沒有這張表）

| 交付物 | profile | 誰跑 | 備註 |
| --- | --- | --- | --- |
| `draft.md` | 預設（podcast） | Codex（check-all 內建） | 單檔跑 |
| `title-and-description.md` | 預設（podcast） | Codex（check-all 內建） | **單檔跑**，與 draft 同時餵會假紅 |
| 卡 HTML（wed／fri） | `--profile card` | Codex，手動 | check-all **不會**自動跑；不跑＝§13.5F 與顏色當名詞兩條規則等於沒生效 |
| PDF／報告 | `--profile report` | Codex，手動 | 只放寬免責計數 |
| `research.md` / `rundown.md` / 各 JSON | 不跑 | — | 內部底稿含「三方」等字樣，跑了會假紅 |

### 7.5 交付後回寫（【本檔新增】·規範要求但沒綁 gate）

- 本集主比喻回寫 `voice-profile-奎叔.md §8` 禁用表（格式 `短語(EPn 用)`，`·` 分隔）。回寫後跑任一 lint，PASS 行印的「比喻表 N 詞」要 +1。**不回寫＝下集 linter 對本集比喻完全沒牙**（表目前最新只到 EP38）。
- 改稿回饋回收：`node tools/voice-feedback.mjs --add <ep> <card|draft|desc> "原句" "改後句" "病型" "為什麼"`。

---

## 8. 已知落差與 workaround（【本檔新增】·不修就會每集重撞）

### 8.1 卡面日期格式：中文／英文都機械驗
`verify-weekly-scorecard` 與 `tools/lib/card-qa-base.mjs` 都同時驗中文全形 `YYYY-MM-DD（星期X）` 與英文 `YYYY-MM-DD(Www)`，並依日期各自重算星期（`lint-deliverable` 規則 6 同）。任何一支報日期錯都是真紅，不再用 handoff 註解放行。

### 8.2 `check-card-qa` 的靜默逃生口
只在「該集目錄下找得到 `.html`」且集號 ≥40 才跑；卡在別處 render、只把 PNG 搬進 `ep<N>/`，整條視覺 QA 靜默跳過卻報綠。→ **卡的 HTML 一律留在 `ep<N>/` 內**。

### 8.3 週五輪播卡沒有通用 generator
`gen-sector-card` / `gen-weekly-scorecard` 只服務週三。週五輪播 HTML 由 episode-local renderer 產，`check-card-source-alignment` 只綁 hash 不比對數值，**抄錯數字沒有任何 gate 會抓**。→ 逐格對數字是 F7 的明確工作項；`core4_plus_evidence` 另由 renderer 與 freeze gate 驗 evidence／ranking 代號 exact parity。

### 8.4 週五快速 pack 與完整 release pack
`recording-market-pack.json` 可保存價格／法人分層 as-of，EP50 起預設不是 `check-recording-ready` 的必要 producer；唯一例外是第一段明示採用 air-date 收盤廣度，此時它成為該句必要證據並須通過 recording profile。週五開獎仍要等所需的期末價格與路徑資料，卻不等 T86；T86 齊後由 release lane 產 `market-pack.json`，供最終個股 selection 與圖卡。引用上一完整法人日時必須明示 as-of，不得偽裝成當日。

### 8.5 `shot.mjs` 位置與 §0.5 紀律 1 打架
`§0.5 紀律1` 說「看到 `ep<N>/*.mjs` 就是走錯路」，但 `shot.mjs` 實務上每個卡目錄各一份。→ **本檔裁定**：`<卡目錄>/shot.mjs` 是唯一例外（render 腳本綁版面），資料腳本（collect/gen/verify）一律不得進 `ep<N>/`。共用斷言走 `tools/lib/card-qa-base.mjs` 與 `ep<N>/card-qa.config.json`（資料不走程式碼）。

### 8.6 `collect-*` 集號一律用 `ep<N>`，其餘參數仍各自不同
`collect-weekly-scorecard`、`gen-weekly-scorecard`、`verify-weekly-scorecard`、`gen-sector-card`、`collect-market-pack` 與 `collect-sector-board` 的 `--episode` 都必須寫 `ep<N>`；裸數字會 fail closed。窗參數仍依各 CLI 不同，照本檔指令原文貼，不要類推。

### 8.7 dry-run 產物混在正式集目錄
`ep41/market-pack.json`、`ep41/sector-board.json` 是 2026-07-26 的管線試跑（`extensions.pipeline_dryrun`，as_of 2026-07-24、單日窗），兩支 checker 都判 PASS，**沒有 gate 檢查 as_of 是否落在本集交易週**。→ 開工第一件事 `grep -l pipeline_dryrun ep<N>/*.json`，命中就是還沒做完，必須用本集窗重跑覆蓋。

### 8.9 `tools/ep-number-check.mjs` 不存在
`§-1` 說的集數驗算 teeth 尚未實作，集號／集型驗算目前 100% 靠人記得跑。→ Preflight P1–P3 的輸出必須貼進 rundown 第一行，讓它至少可被 grep 稽核。

### 8.10 全市場掃描樣板腳本已消失
`§2.1` 指的 `.tmp/ep39-overnight-dump/fullmarket-weekly-scan.mjs` 不在 git。→ 「領軍／最強」斷言的掃描目前每集重寫。**待收進 `tools/`**；在那之前，掃描腳本與 TOP N 名冊一律落檔在 `ep<N>/` 供反查。

### 8.11 卡 QA 逐角色 scope 與族群榜交易日標題
EP43 起 `card-qa.config.json` 可用 `scopes.<deliverable-role>` 逐 HTML 套斷言；角色一律從 `deliverables.json` 解析 companion HTML，不靠檔名關鍵字。進入 scopes 模式後，未涵蓋 HTML 是 FAIL。舊集沒有 scopes 時保留整集共用語意並明印 legacy。族群榜標題的「N 天」由 `sector-board.window.session_dates` 推導；collector 先綁同集 `market-pack.json` 的 session_dates，renderer 寫中文天數，card QA 再獨立反查。

---

## 9. 收尾（兩型共用）

1. **Audience／Tone handoff**：公開稿、最終逐字稿／SRT 與卡都定版，且 `recording-binding.json` 已真正綁住本集現存音檔與 current draft／title 後，跑 `node tools/check-audience-tone.mjs ep<N> --init-signoff` 建 current review subject。兩名 reviewer 依 `tools/audience-tone-review.template.md` 各自留下帶同一 `REVIEW_SUBJECT_SHA256` 的 frozen initial 原文，再互讀對方原文、各寫實質 `Concede`／`Refute` 與具名 sign-off；EP47 起還要各自逐項覆蓋 current VOICE-05 candidate。最後跑 `node tools/check-audience-tone.mjs ep<N> --phase handoff`。只填兩個名字或沿用舊 review 不算「不要 solo」；任一 public artifact、final transcript 或音檔改動都要重建、重審。機器 PASS 只證 receipt integrity，不代替文案判斷。
2. **錄前 recording seam＋錄後總 gate**：主張選定後先以 `--init-brief` 建立並填妥 `audience-brief.json`，錄前只跑唯一出口 `node tools/check-recording-ready.mjs ep<N>`。EP50 起 gate 驗兩份 memo 與辯論的最低實質內容、`editorial-thesis.md` 早於 audience brief／research／rundown／draft，以及第一段長度；不用 `insight-spine` 或會掃圖卡／shorts 的 audience handoff checker 當錄前上游。只有 `READY` 可錄；`BLOCKED` 不錄。不要在這時跑 full aggregate 追圖卡全綠。錄後一律跑 `node tools/ep-deliverables.check-all.mjs ep<N> --slot wed|fri --audience-phase handoff`；省略 phase 的安全預設也是 handoff。宣稱 final handoff 前不得只拿 recording exit 0 充數。
   - 一集只有一種集型，**不要為了全綠同時跑兩型**。
   - 逐行讀輸出：印「（不適用）」的關**沒有驗過**（fri-only 五關對週三集、EP40 起才生效的卡 QA／綁定／簽核、EP42 起的持倉簽核、lint 規則 10–14 的 sinceEp=40）。
   - 「尚未接上＝綠」的兩個逃生口（market-pack、sector-board）＝檔案不存在，不是通過。
3. **negative fixture**（新增或改動任何 gate 時必跑）：`node tools/run-negative-fixtures.mjs` — 全綠不是驗收標準，擋得住已知錯輸入才是。
4. **handoff-gate 全表回填**：照 `handoff-gate.md` 的用法鐵律 — B 區貼實際 console（不是「應該過」）、C 區逐列寫結論（空勾＝沒做）、D 區每張圖實際 Read PNG 並寫一句、每段稿實際讀過。首次簽核回填每一列，之後可只複核 delta，但 B 區機器 gate 每輪重跑；集型／manifest／角色／引用的 canonical 規範有變＝視為新首次簽核，重跑全表。
5. **錄音後**：`node tools/bind-recording.mjs ep<N> --audio <檔> --by <人>`；之後任一邊改動用 `--verify` 指出漂移。
   - EP46–49 的 legacy 單集仍依當時規則跑 `check-insight-spine --transcript`。EP50 起若 final aggregate 尚需 insight spine，它只能在實際逐字稿完成後產成可追溯收據，不得回頭當作研究或改寫主張的上游。
6. **週五加跑**：卡貼上 IG 後 `node tools/mark-published.mjs ep<N> --url <貼文網址>`；開獎失準記帳 `review/error-ledger.jsonl` → `node tools/review-error-ledger.mjs`。
7. **Ledger append**：`ep-planning-checklist.md §3` 補本集一行（EP／日期(星期)／已講主題＋下集鉤子）。**未補列不得交接下一集**——下一集的集號就是從這張表的尾列推的。
8. **回寫**：本檔 §7.5（主比喻進 voice §8 禁用表、改稿回饋進 voice-feedback）。

---

## 10. 停點與升級

**真停點（照 CLAUDE.md 鐵律 9 的判準）**：CI／gate 連 3 次同一關失敗、review 超過 3 輪不收斂、超出授權的不可逆外部 mutation（貼 IG、mark-published）、產品方向問題（追蹤池成員、節目定位、對外具名）。
**不是停點**：「這批做完了」「想回報」「想確認一下」——A/B level 的程式與流程決策三方定案即可（CLAUDE.md 鐵律 14）。

**升級 ratchet**：本檔的規則被違反 ≥1 次 → 判斷它屬 L1（字串級，同批加進 `tools/lint-deliverable.mjs`）／L2（結構級，加 checker）／L3（語意級，明標靠人工審）。**L1 沒同步加 lint ＝ 該條視為未生效**（`ep-planning-checklist.md §4.2`）。
同一類爭議重複 ≥2 次 → 先問「這個判斷需要的資料，當下為什麼沒存下來」去建資料層，不要再加第 N 條規則文字（`§2.2.6 元教訓`）。
