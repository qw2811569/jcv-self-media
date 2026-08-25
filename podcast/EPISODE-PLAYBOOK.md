# 韭菜之聲 · 單集製作 PLAYBOOK（canonical）

**這份檔是什麼**：把「做今天的 podcast」變成可執行工序的唯一權威。受眾、企劃、口播、voice、圖卡與短影音規範各自管一個面向且互相 pointer，但**沒有一份寫出「六件／七件交付物誰產、讀哪節、抓什麼、過哪關、卡在誰後面」**。本檔補的就是這一層。

**紀律（違反 = 本檔失效）**：
- 本檔**不複述規範內容**，只給 `file:§anchor` 指過去。規則全文以 pointer 指向的 canonical 為準；本檔與 canonical 衝突時 **canonical 贏**。
- 引用一律用 semantic anchor（`ep-planning-checklist.md §2.1`、`production-guideline.md §族群榜口播輸出格式 LOCK`），**禁 `檔名:行號`**（行號會漂）。
- 標【本檔新增】的段落＝規範裡沒有、由本檔決定的事（三方分工、工序相依、時間軸、缺件補救）。這些是本檔自己的 canonical；其餘一律轉指。
- 所有指令的 cwd 一律 = `docs/self-media/podcast/`。

**三層 authority**：本檔（工序＋分工＋相依）→ `audience-and-tone.md`／企劃／口播／voice／圖卡／短影音各自 canonical（規則全文）→ tools/ 各 gate（機械判準；規則與程式碼衝突時以程式碼行為為準，並回頭修文件）。

最後更新：2026-08-25（星期二；recording fast path＋insight spine）

---

## 0. 開工前現在就會撞到的牆（2026-07-28 實測，**每次開工先重跑確認是否已解**）

這一節是**現況快照不是規則**。每條都附當下的實跑輸出；解掉了就把該條刪掉，不要留著當背景噪音。

**① 十檔股池的 event horizon 走完了 — 週三卡的上游是紅的**

```
$ node tools/check-tracking-universe.mjs
❌ 1 項：檔內 13 個日期全部已過期（最新 2026-07-27）— event horizon 走完了，該重新設定觀察視野
FAIL: 十檔股池不新鮮，不得當本週對帳單的權威來源
```

這是**內容決策不是工程問題**：每檔的觀察視野要重設成什麼，只有奎叔能定。
在它被重設之前，週三對帳單雖然三支 gate 都會綠（`check-tracking-universe` 不在對帳單自己的 gate 鏈上，只在 `check-all` 裡），但池子的新鮮度聲明是假的。**開工第一件事跑這支，紅的就先問。**

**② `## 推薦標題` 這個硬性要求沒有 canonical 來源**

`tools/check-ep-deliverables.mjs` 硬驗 `title-and-description.md` 要有恰 1 節 `## 推薦標題`（節下 ≥10 字）與恰 1 行 `用散戶視角，與大戶座談。`，但這兩個字串 grep 四本規範**全部 0 命中**。
現況：**checker 就是 de facto canonical**。要改格式必須同時改 checker，不能只改文件（因為文件裡根本沒有）。

**③ `ep<N>/card-qa.config.json` 缺席時 checker 靜默降級**

`check-card-qa.mjs` 沒有該集 config 時只印一行「無該集 config（只跑通用斷言）」然後照樣綠。
EP40 實物就沒有這檔 = **現況已經在靜默降級**。該集特有的全名／禁詞／必含句斷言等於沒跑。
每集要嘛補這檔，要嘛在 handoff-gate C 區明寫「本集無特有斷言」——不要讓它默默不存在。

**④ 全市場週漲幅掃描沒有可執行入口**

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
  2. 今天早於 target air date＝T−1 lane：完成 audience brief PASS、prior debt、research、2–3 個 thesis 候選；Friday 另完成 reveal adjudication 骨架。兩模型都在這一段讀前 1–2 集與上一個同型集原文。
  3. 今天等於 target air date＝§4.1 錄音 lane：錄音前只以 recording lane 阻擋；release best effort，紅了不倒灌。內容 gate 通過就能錄，18:00 是最晚保證開錄，不是等待目標。
  4. 互審依 §4 的錄音 seam 例外：另一模型在 `.tmp/ep<N>-spine/discussion.md` append 一個 strongest objection＋PASS／REVISE；20 分鐘逾時換手，不跑 final 10/10 全套。`insight-spine.review.strongest_objection` 必須逐字引用該原文，交付附 `grep -nF` 命中。
- 「**錄完了，該收尾**」（`錄完了該收尾` 同義）＝自行用 registry 與 current recording artifact 鎖定本集。第一個 production check 先處理 recording binding：`ep<N>/recording-binding.json` 不存在時，才可跑 `bind-recording.mjs ep<N> --audio <current錄音> --by <模型>` 建立；已存在時**只准跑 `bind-recording.mjs ep<N> --verify`**，紅了就 `BLOCKED`，不得重綁、不得先改稿。接著透過 `dispatch-agents` 啟動另一模型，release lane 做到 §9 步驟 4 handoff-gate 全表：最終逐字稿、圖卡、shorts、雙 reviewer audience/tone 互審、visual signoff 與 final handoff。再補 §9 步驟 7 的 Ledger 與 §7.5 回寫，才算本地收尾。使用者不必補 `EP<N>`；只有多集錄音互相衝突或找不到實際錄音時才回 `BLOCKED`。貼 IG、改 Notion、`mark-published` 仍須使用者當次明示授權。本地收尾不會冒充已上架；現行 `mark-published.mjs` 只更新 `published-calls.json`。日後再收到第一句時，由第一句查公開證據並做受限的 status 對帳，不要求第三句口令，也不得無公開證據改狀態。
- 空格、逗號與句號不影響上述兩句的意圖判定；舊的帶 EP 技術口令仍可辨識，但不再要求使用者記憶。
- **不觸發**：沿用下列既有三項；只問單一數字、只改一張已出貨卡、只補逐字稿，不跑完整 preflight。

**只准回三類狀態，不准寫「差不多完成」：**

- `T−1 READY | BLOCKED`：附 brief gate stdout 與 prior-debt／research／thesis 實檔。
- `RECORDING READY | REVIEW_REQUIRED | BLOCKED`：附下面整塊 stdout，以及 objection 的 `grep -nF` 命中行。
- `FINAL PASS | BLOCKED`：附 audience/tone handoff、deliverables aggregate、數字／卡片／visual gate 的實際輸出。

```bash
date "+%Y-%m-%d(%a) %H:%M:%S %Z"
node tools/check-recording-ready.mjs ep<N>
printf 'exit=%s\n' "$?"
shasum -a 256 ep<N>/insight-spine.json ep<N>/rundown.md ep<N>/draft.md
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
node tools/check-audience-tone.mjs ep<N> --init-brief
```
改 `episode` / `slot` / 各角色路徑（卡片檔名要填真實日期）。EP40 起缺 manifest checker 不退回猜檔名，直接 FAIL。
**【本檔新增】中途才發現漏建 manifest（EP41 現況）**：立刻補建，填**已產出物的真實檔名**，不重跑已通過 verify 的產物；manifest 不是 append-only 物件，補建不算違規，漏建才算。

EP46 起，`audience-brief.json` 也是開工必要物；`--init-brief` 拒絕覆寫既有檔。它不是 manifest 角色替代品，而是把受眾、Tone 與各載體任務綁到本集的 durable input。

### P5 · 開工前必讀（brief 要貼路徑，可 `ls` 到）
清單全文在 `ep-planning-checklist.md §0 開工前必讀`。本檔只補一條**跨檔對照表**（規範刻意不複述，導致只讀一本無法交稿）：

| 這一步 | 開哪本的哪一節 |
| --- | --- |
| 選受眾 entry state／內容 job／主角／衝突 | `audience-and-tone.md §1–§12` |
| 算集號／集型／工作歸屬 | `ep-planning-checklist.md §-1`、`§3` |
| 排三段骨架 | `ep-planning-checklist.md §1`、`production-guideline.md §固定三段架構` |
| 週三第一段／族群榜 | `production-guideline.md §週三大盤 / 本週族群榜深度 gate`、`§族群榜口播輸出格式 LOCK`、`§上市／上櫃雙市場 coverage LOCK`、`ep-planning-checklist.md §2.1` |
| 任何數字 | `ep-planning-checklist.md §2.2` 及 `§2.2.1`–`§2.2.3` |
| 週五開獎／母體 | `ep-planning-checklist.md §2.2.4`、`§2.2.5`、`§2.2.6`、`§4 週五型集 SOP` |
| 寫稿口吻 | `voice-profile-奎叔.md §6 §7 §8 §8.5 §9.1 §10 §13 §13.5 §15B` |
| 卡（週三） | `card-format-system.md §4.6`、`§4.5 A–F`、`§H` |
| 卡（週五） | `card-format-system.md §4.1`、`§4.5 A–G`、`§H` |
| 交付 | `handoff-gate.md` 全表 |

### P6 · 三方 kickoff（【本檔新增】）
先填完 `ep<N>/audience-brief.json`，並取得：

```bash
node tools/check-audience-tone.mjs ep<N> --phase brief
```

再產出 `.tmp/ep<N>/brief.md`（實體檔，禁 process substitution），內含：P1–P3 驗算輸出、slot_type、`audience-brief.json` 路徑與 PASS 輸出、§5/§6 的分工表、本集 exception（如有）、至少一個反駁 prompt。所有 reviewer 必讀同一份 audience brief 原文；派工規則走 `dispatch-agents` skill。

---

## 3. 帶狀化：每集固定 vs 每集要重新判斷

**每集固定（照抄上一同型集即可，改動要走推翻決議）**

| 面向 | 固定的東西 |
| --- | --- |
| 稿 | 開場句、收尾句、三段 heading、免責次數與位置。**本檔不抄實際字串**——那些同時是 `voice-profile-奎叔.md §10` 的規範與 `tools/check-ep-deliverables.mjs` 的字串斷言，抄進來等於三份要同步。要知道確切字串就讀那兩處，checker 是最終判準 |
| 三段骨架 | 週三＝大盤週報／十檔追蹤／持倉；週五＝大盤＋前瞻／開獎＋下週趨勢／持倉（`ep-planning-checklist.md §1`） |
| 卡角色 | wed 兩張（weekly_scorecard／sector_board）；fri 預設 `core4` 四張且頁序鎖死 cover→reveal→matrix→ranking；只有 `card-format-system.md §4.1` 可讀性條件成立且 manifest 明填 `core4_plus_evidence` 時，精確改為 cover→reveal→matrix→evidence→ranking（manifest ＋ checker 共同 fail-closed） |
| 卡 DNA | 色票六色、字型分工、字距、浮水印字串、封面主標「下週<br>誰先表態？」、footer 口徑（`card-format-system.md §4.5 A–C`、`§4.1`、`§4.6`） |
| 口徑 | 「本週」＝完整交易週；報酬＝除權息還原總報酬；判定四詞（中／大中／失準／平手；2026-07-31 起第四詞由「未定」改「平手」，歷史卡不追改） |
| gate 鏈 | 本檔 §5.3／§6.3 的指令序列 |

**每集重新判斷（不准照抄，照抄＝事故來源）**

| 面向 | 為什麼要重判 |
| --- | --- |
| 集號／集型／exception | Ledger 推導，目錄名不算數 |
| 窗（week_start／end／as_of） | 對帳單接前一份釘住的 window.end；族群榜是本集交易週；兩者不同窗 |
| 追蹤池成員與檔數 | 現讀 `docs/podcast/tracking-universe.md`（主 repo）。**本檔不記檔數**——`card-format-system.md:416` 明令「成員與檔數一律現讀該檔，本文不複述」，理由就是上次抄了「10 檔」，在 3693 營邦 2026-07-27 退出後過期。記憶裡的名單一律不可信 |
| 選題 | `§3 Ledger` 前兩集講過的不得重講 |
| 主比喻 | `voice §8` 禁用表＋近親判斷；用完要回寫進 §8 |
| 族群收斂與一字定調 | 每週資料不同（`production-guideline.md §族群榜口播輸出格式 LOCK`） |
| 上櫃代表是否必須點名 | 觸發條件每週重算（`§2.1`、`production-guideline.md §上市／上櫃雙市場 coverage LOCK`） |
| 週五 kicker、母體、新標的 | kicker 半鎖公式每集重寫；母體來自 N−2 snapshot；新標的先跑 `preflight-new-call.mjs` |
| 🎬 短影音選句 | 每集重挑，2–4 支 |

---

## 4. 三方分工原則（【本檔新增】·分工判準沿用 `production-guideline.md §Codex / Qwen 互評 gate`）

| 角色 | 固定職責 | 交付形式 |
| --- | --- | --- |
| **Claude** | 集號／集型驗算、manifest、definition-lock、rundown 骨架、族群收斂與一字定調、母體與判定的裁決、Ledger append、handoff-gate 彙整、跨檔 pointer 維護 | 決策與骨架檔；不自產數字 |
| **Codex** | 所有 collect/check/gen 指令、全市場掃描、報酬還原重算、卡 render 與 Playwright 量測、逐字稿對帳、標來源與 as-of | `research.md` 資料節、各 JSON canonical、PNG、console 輸出 |
| **Qwen（必要時 GLM-5.2 出文案候選）** | hostile QA、禁句與近親比喻掃描、華人語感、IG 縮圖可讀性、negative fixture、research-depth-audit 的 PASS/PARTIAL/FAIL | audit 檔＋逐條 finding（file:§ 或 file:L 證據） |

**互評紀律**：三方各自真的做（CLAUDE.md 鐵律 7）；review 讀對方**原文**不讀轉述（鐵律 12）；三維度全 10.0 才 LGTM（鐵律 6）。GLM 只出文案候選、不改資料、不算 reviewer。

**錄音 seam 的明示例外**：下面 §4.1 只用 author＋另一模型的一個 strongest objection、20 分鐘 SLA；它取代錄音前的三方 10.0／concede-refute 全套，但不取代錄後 final handoff 的完整互審。

### 4.1 錄音前快速路徑（EP49 起）

錄音前與 final handoff 是兩個 seam。前者只求「資料誠實、觀點夠深、稿能錄」；圖卡、shorts、逐字稿、音檔綁定與 final audience receipt 留到錄音後。不得為了追求整集全綠，把 release 工作倒灌回錄音關鍵路徑。

```bash
# 資料：只跑錄音 lane；排程也會在 Wed／Fri 15:01 先跑這條
node tools/run-slot.mjs --episode auto --lane recording \
  --week <本集交易週任一日> --baseline <上週五 ISO> --end <本集交易日 ISO>

# audience brief 與 research 已齊後建立 spine；先填完並由另一模型 review
node tools/check-insight-spine.mjs ep<N> --init
# reviewer 寫 strongest objection＋PASS/REVISE；PASS 後才寫／重產 rundown、draft，must_say 必須入稿
# 若 reviewer 在 draft 後改 spine，必須再產 draft R2，讓稿件 mtime 晚於 final spine
node tools/check-insight-spine.mjs ep<N>

# 唯一錄前出口：0=READY、3=REVIEW_REQUIRED、1=BLOCKED
node tools/check-recording-ready.mjs ep<N>
```

這個唯一出口會連帶驗 `audience-brief` schema、`draft`／title lint、集型固定三段的 heading 順序、錄音 producer canonical 與各自 checker、分層 as-of 與 insight spine；不是只看檔案存在或非空。壞掉的圖卡、shorts 與 release lane artifact 不會倒灌成錄音 blocker。

`insight-spine.json` 不是第二份 audience brief：衝突、答案、股票 payoff 與 checkpoint 只能用 JSON pointer 引用 current `audience-brief.json`；它只新增因果鏈、市場已反映什麼、最佳反方、falsifier 與 1–2 句 `must_say`。`authored_from` 與所有 evidence anchors 都不得指向本集逐字稿／SRT／音檔／錄後修正，mtime 必須早於 rundown／draft，author 與 reviewer 不得同人。錄前 gate 只證觀點已進稿；錄後再跑 `node tools/check-insight-spine.mjs ep<N> --transcript ep<N>/<final逐字稿>` 驗是否活進實際錄音。

互審 SLA 是 20 分鐘；逾時直接換另一個模型，不等第三輪。正常順序是「spine R1 → strongest objection → spine lock → rundown／draft R1 → gate」；不得把 reviewer 排在 draft 後又沿用舊稿。錄音日禁止新增 runner、schema、migration 或重寫 producer；當日故障走上一個已驗證 fallback，技術債錄後再修。

### 4.2 三帶編輯骨架（不等於固定頁數）

節目與再製圖卡優先服務三件事：下一個完整交易週的大事、前次事件公布後對關鍵個股／族群的價格影響與主觀判斷、下一週族群方向與 checkpoint。三帶都要回到同一個可反駁主張；只是背景的項目標成 context，不擴寫成流水帳。`每週台股大小事` 等非 role-locked companion carousel 是 0–N 頁，沒有新見解就少做；Friday `core4`／Wednesday 固定角色仍照 manifest。Podcast 口語可用第一人稱；圖卡用品牌判斷語氣，不寫「我現在怎麼看」。

**誰在什麼時候拿到什麼**（wed 為例，fri 見 §6.2）：
1. Preflight 後 → Codex 拿 brief＋窗定義 → 交 canonical JSON 三份（對帳單 data／market-pack／sector-board）＋全市場 TOP N 名冊。
2. JSON 齊 → Codex 續交 `research.md` 資料節；同時 Qwen 拿同一批 JSON 做 hostile 反查（上櫃有沒有漏、領軍斷言撐不撐得住）→ 交 research-depth-audit。
3. audit 判「可寫稿」→ Claude 拿 research 寫 rundown → draft。
4. draft 定版 → Qwen hostile 讀稿 ＋ Codex 逐數字對 research → 兩份 finding 直接交鋒（不經 Claude 轉述）。
5. 卡 render 後 → Codex 交 QA console；Qwen 交縮圖人眼結論；Claude 收 handoff-gate 全表。

---

## 5. 週三型（wed）· 六件交付物

### 5.1 交付物矩陣（每件五欄）

---

#### W1 · `ep<N>/draft.md`（口播稿）

- **誰產**：Claude 起稿 → Qwen hostile 讀稿 → Codex 數字對帳。理由：稿是四本規範密度最高的交會點（集型鐵則×口吻×口徑），錯了整集重寫，由持有規範層的 Claude 起稿最省；語感與禁句是 Qwen 強項；數字回查是 Codex 強項。
- **讀哪節**：`ep-planning-checklist.md §1`（週三第一段／第二段鐵則）、`§1.5`、`§4.1 寫稿前 checklist`；`production-guideline.md §① 大盤週報`、`§② 10 檔個股深度追蹤`、`§③ 持倉壓縮 + 本週動作`、`§去 AI 敘事規則`、`§初稿修稿規則`；`voice-profile-奎叔.md §6 §7 §8 §8.5 §9.1 §10 §12A`（必放內容·週三版＝本週輪動，含族群榜四件套與法人累計口徑）`§12B`（補坑紀律：上集預告／下車門檻／主角 callback／確認今天是週三還週五）`§13 §13.5 §15B`；`short-video-tagging.md`。
- **抓什麼資料**：**不自行抓**。所有數字引 `ep<N>/research.md` 的編號節，一個字都不新造。開工前跑 `node tools/voice-feedback.mjs --brief` 取上幾集被改掉的 top-3 模式。
- **過哪個 gate**：
  ```bash
  node tools/check-ep-deliverables.mjs ep<N>/ --slot wed   # 開場/免責位置/收尾詞星期/三段 heading/🎬 起訖成對
  node tools/lint-deliverable.mjs ep<N>/draft.md           # 單檔跑，PASS 0 項
  ```
  人眼（`handoff-gate.md` C 區逐列寫結論）：族群榜段沒有池子座標、沒有替族群預留週五席位；十檔段沒有平均報酬／持股暗示；第三段只買未賣一句帶過。
- **前置相依**：`research.md` 定版（W3）。

---

#### W2 · `ep<N>/title-and-description.md`（上架文案）

- **誰產**：Claude 起稿 → GLM-5.2 出候選（`card-format-system.md §5.1` 的呼叫規範與等待紀律）→ Qwen 複核語感 → Codex 對數字。理由：標題是 IP 語感，GLM 只做候選發散不改資料。
- **讀哪節**：`voice-profile-奎叔.md §9.1 §13 §13.5 §14`；`ep-planning-checklist.md §1.5`（禁句掃描）；`card-format-system.md §G 封面文案規則`（關鍵字唯一橘的同一套判準）。
- **抓什麼資料**：無新資料；每個數字逐項對 `research.md`。
- **過哪個 gate**：
  ```bash
  node tools/check-ep-deliverables.mjs ep<N>/ --slot wed   # 推薦標題恰1／「用散戶視角，與大戶座談。」恰1／「非投資建議」恰1
  node tools/lint-deliverable.mjs ep<N>/title-and-description.md   # 必須單檔跑
  ```
  ⚠ **禁與 draft.md 同時餵**：免責計數跨檔累加，一次餵兩檔會假紅「出現 2 次」。
- **前置相依**：`draft.md` 定版（標題只能抓稿裡真的講過的鉤子）。

---

#### W3 · `ep<N>/research.md`（研究底稿／唯一數字錨）

- **誰產**：Codex 主辦（`production-guideline.md §Codex / Qwen 互評 gate` 明定 Codex 拉資料／重算／寫證據表／標來源與 as-of）；Qwen 出 `research-depth-audit-YYYY-MM-DD.md`（PASS/PARTIAL/FAIL ＋ 明寫能不能寫稿，禁「大致可以」）；Claude 定節序。
- **讀哪節**：`ep-planning-checklist.md §2`、`§2.1`、`§2.2`、`§2.2.1`、`§2.2.2`、`§2.2.3`；`production-guideline.md §最低資料組合`、`§上市／上櫃雙市場 coverage LOCK`、`§數據日期防呆 gate`、`§Step 4 外部資料搜集`、`§自我評分規則`。
- **抓什麼資料**：
  ```bash
  # 錄音用：價格與法人分層 as-of；T86 尚未發布時仍保留當日價格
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
  #   四個參數全部 required（fetch-us-market.py:46-48）
  python3 tools/fetch-us-market.py --start <ISO> --end <ISO> --expect <目標交易日> --symbols <代碼清單>
  ```
  `recording-market-pack.json` 的 `price_as_of` 與 `institutional_as_of` 不同時，稿內法人累計只能算到後者，且 `check-recording-ready` 會回 `REVIEW_REQUIRED` 讓主持人確認。不得把上一日法人貼成當日資料。全市場週漲幅掃描（TWSE MI_INDEX ＋ TPEx dailyQuotes 四碼普通股）為任何「領軍／最強」斷言的前提，TOP N 名冊＋族群歸類要留在 research 供反查。第三段持倉數字**沒有機器來源**，向奎叔要（見 §7.3）。
- **過哪個 gate**：
  ```bash
  node tools/ep-deliverables.check-all.mjs ep<N> --slot wed   # 看「大盤 pack」「族群榜」「普通股判定 parity」三關
  ```
  `check-ep-deliverables` 對 research 只驗 ≥100 字元＋含 `EP<N>` token，**結構零機器 gate**。人眼必驗：`§2.1` 五問表每列有證據不是空欄；`twse_ordinary_count` 與 `tpex_ordinary_count` 皆 >0；TOP N 名冊在檔內；每個數字有 source＋as-of。
- **前置相依**：錄音版 research 只需 `recording-market-pack.json` canonical；release 的族群榜／圖卡才要求 `market-pack.json` 與 `sector-board.json` canonical。`check-tracking-universe.mjs` 仍須 PASS。

---

#### W4 · `ep<N>/rundown.md`（作戰表）

- **誰產**：Claude（三段骨架、工作歸屬標籤、死線都是協調產物）。
- **讀哪節**：`ep-planning-checklist.md §-1(d)`（每個工作項標 `midweek_update` 或 `formal_reveal`）、`§1`、`§2`、`§0`；`production-guideline.md §錄音長度控制`。
- **抓什麼資料**：無新抓；一律引 `research §N`。時間軸照本檔 §7.1。
- **過哪個 gate**：`check-ep-deliverables`（≥100 字元＋EP token）。人眼必驗：
  - 第一行含 `§-1` 驗算輸出（`grep -n '尾列' ep<N>/rundown.md` 命中）；
  - 三段各標分鐘數；
  - 每個工作項有 `midweek_update` / `formal_reveal` 前綴，且**週三集不得出現 `formal_reveal`**；
  - **交付物欄的 🎬 支數與標題必須等於 draft 實際內容**（EP39 兩邊不一致且雙雙過 gate）。
- **前置相依**：`research.md` 已編號（rundown 才有 §N 可引）。

---

#### W5 · `ep<N>/EP<N>-每週對帳單-YYYY-MM-DD.jpg`

- **誰產**：Codex（跑三支指令＋render＋Playwright 量 overflow）→ Qwen 複核卡面文案與 IG 縮圖可讀性 → Claude／奎叔視覺簽核。
- **讀哪節**：`card-format-system.md §4.6 每週對帳單格式 LOCK`（十條鐵則）、`§4.5 A–F`、`§H`；`ep-planning-checklist.md §0.5 週三型`；`production-guideline.md §10 檔追蹤清單不是持股績效`；`card-format-system.md §6`（成員一律現讀 tracking-universe）。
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

- **誰產**：Codex（collect→check→gen 三步＋全市場掃描＋render）→ Qwen hostile（禁池子框架、上櫃代表觸發條件、領軍斷言反查）→ Claude 裁定族群收斂與一字定調。
- **讀哪節**：`card-format-system.md §2`（代表股榜那段）、`§4.1 全市場籌碼掃描鐵律`、`§4.5 A–F`、`§H`；`production-guideline.md §口播順序 LOCK`、`§族群榜口播輸出格式 LOCK`、`§上市／上櫃雙市場 coverage LOCK`；`ep-planning-checklist.md §1`（禁池子座標）、`§2.1`。
- **抓什麼資料**：`sector-board.json`（W3 已 collect/check/promote）＋ `market-pack.json`。render：
  ```bash
  node tools/gen-sector-card.mjs --episode ep<N>   # 只讀 sector-board.json；schema/episode 不符直接 throw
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
| `deliverables.json` | Claude | `§-1(e)` | 無（cp template） | `check-ep-deliverables --slot wed` | 無 |
| `recording-market-pack.json` | Codex／機器 | `§2.1`、`§2.2` | `collect-market-pack.mjs --recording` | `check-market-pack --profile recording` → `promote-draft.mjs ep<N> recording-market-pack` | 無 |
| `market-pack.json` | Codex | `§2.1`、`§2.2` | `collect-market-pack.mjs` | `check-market-pack.mjs` → `promote-draft.mjs ep<N> market-pack` | 無 |
| `sector-board.json` | Codex | `§2.1`、`card-format §4.1` | `collect-sector-board.mjs` | `check-sector-board.mjs` → `promote-draft.mjs ep<N> sector-board` | market-pack |
| `return-basis.config.json` | Codex | `§2.2.2`、`§2.2.3` | 無（同集只有一窗可沿用 legacy `scan/footer`；同時有對帳單窗與族群榜窗時用 `checks[]`，每項以 role 分開宣告 scan/footer） | 週三集缺檔、`checks[]` 空陣列或任一項缺 scan/footer，`check-all` 直接判 FAIL | 各窗 scan 輸出 |
| `card-render-receipt.json` | Codex | `card-format §4.5 E` | 無 | `check-card-source-alignment.mjs ep<N> --record` 產、不帶 `--record` 驗 | 卡 PNG/JPG 已 render |
| `visual-signoff.json` | 奎叔／Claude | `handoff-gate.md D 區` | 無 | `check-visual-signoff.mjs ep<N> --sign <人>` | receipt 已產（重 render 會失效要重簽） |
| `recording-binding.json` | Codex | 無 | 音檔 | `node tools/bind-recording.mjs ep<N> --audio <mp3> --by <人>`，之後 `--verify` | 錄音完成 |

### 5.3 週三工序（相依鏈；同層可並行）

> **⚡ 資料層已經是一支指令，不要再照下面的圖一條一條打。**
>
> ```bash
> node tools/run-slot.mjs --episode auto --lane recording --dry-run --week <本集交易週任一日> --baseline <上週五 ISO> --end <本集交易日 ISO>
> node tools/run-slot.mjs --episode auto --lane recording           --week <…> --baseline <…> --end <…>   # 錄前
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
        ├─[recording] collect recording-market-pack ─► check(profile=recording) ─► promote
        │                    └─► W3 research ─► insight-spine ─► W4 rundown ─► W1 draft ─► W2 title
        │                    └─► check-recording-ready ─► 錄音 ─► bind-recording
        │
        └─[release·不擋錄音] check-tracking-universe ─► 每週對帳單卡
                         └─► collect market-pack ─► sector-board ─► 全市場週漲幅掃描 ─► 族群榜卡
                         └─► 卡 QA／visual signoff／最終逐字稿與雙 reviewer receipt
                         └─► check-all --audience-phase handoff ─► handoff-gate ─► §3 Ledger append
```

**可並行**：recording 與 release producer 可並行，但 scheduler／人力都先保 recording；release 紅只留 release witness。
**必須序列**：collect→check→promote；audience brief＋research→insight spine→rundown→draft→title→recording-ready；卡 render→receipt→signoff（重 render 會讓簽核自動失效）。

---

## 6. 週五型（fri）· 七件交付物

**週五型另有一份逐步 SOP**：`ep-planning-checklist.md §4 週五型集 SOP`（11 步，含 Gate 與 Fail 處置）。本節不複述那 11 步，只補「每件交付物的五欄」與分工。兩者衝突時 **SOP 贏**。
⚠ `ep-planning-checklist.md` 有兩個 `## 4.`（`§4 違規案例` 與 `§4 週五型集 SOP`），引用一律寫全標題。

### 6.1 交付物矩陣（每件五欄）

---

#### F1 · `ep<N>/draft.md`

- **誰產**：Claude 起稿 → Qwen hostile → Codex 逐條開獎數字對帳。
- **讀哪節**：`ep-planning-checklist.md §1`（週五三段＋行事曆前瞻鐵則）、`§1.5`、`§2.2.6`、`§4.1 寫稿前 checklist`；`voice-profile-奎叔.md §12A`（週五第一段必放清單）、`§6 §7 §8 §9.1 §10 §13 §13.5 §15B`；`production-guideline.md §去 AI 敘事規則`。
- **抓什麼資料**：不自行抓；引 `research §N` ＋ `scoring-population.json` 的逐檔 verdict。撤帳／勘誤句依 `§2.2.6`。
- **過哪個 gate**：
  ```bash
  node tools/check-ep-deliverables.mjs ep<N>/ --slot fri   # 收尾詞必須說「星期三見」
  node tools/lint-deliverable.mjs ep<N>/draft.md
  ```
  人眼：每一條 frozen call 都開獎（失準也講）；判定只用四詞。
- **前置相依**：`scoring-population.json` 已 PASS（F 支撐產物）＋ `research.md`。

---

#### F2 · `ep<N>/title-and-description.md`

- **誰產**：Claude ＋ GLM 候選 ＋ Qwen 複核（同 W2）。
- **讀哪節**：同 W2；另加 `ep-planning-checklist.md §2.2.6`（不得在文案改寫已公開承諾）。
- **抓什麼資料**：無新資料；開獎結果逐條對 `scoring-population.json`。
- **過哪個 gate**：`check-ep-deliverables --slot fri` 三條件 ＋ `lint-deliverable`（單檔）。
- **前置相依**：`draft.md` 定版。

---

#### F3 · `ep<N>/research.md`

- **誰產**：Codex 主辦；Qwen 出 depth audit；Claude 定節序。
- **讀哪節**：`ep-planning-checklist.md §2`、`§2.2`、`§2.2.1`、`§2.2.3`、`§2.2.4`；`production-guideline.md §Step 4 外部資料搜集`、`§自我評分規則`。
- **抓什麼資料**：開獎那一週的全市場報酬還原資料（`reveal-scan-contract.json` 形態，每列含 `published_return_pct`／`return_basis`／`corporate_action_types`／`return_status`／`source_trace`／`requested_end`／`resolved_end`／`trading_days_used`）；下週行事曆前瞻（法說會、除權息、營收公告、國際大事）一律用 API 拉，禁憑記憶編日期；大盤數字錄前讀 `recording-market-pack.json`，錄後圖卡讀完整 `market-pack.json`，見 §8.4。
- **過哪個 gate**：`check-ep-deliverables`（≥100 字元＋EP token）＋
  ```bash
  node tools/check-ep-return-basis.mjs --scan <reveal-scan> --footer "<實餵來源>" \
    [--frozen-calls ep<N-2>/frozen-calls.json --cards ep<N>/<開獎卡目錄>] [--twt48u ...] [--capital-events ...]
  ```
- **前置相依**：`published-calls.json`（N−2）已讀出母體。

---

#### F4 · `ep<N>/rundown.md`

- **誰產**：Claude。
- **讀哪節**：`ep-planning-checklist.md §4 週五型集 SOP`（11 步逐步對照）、`§-1(d)`、`§1`、`§2`。
- **抓什麼資料**：不新抓；引 `research §N`。人工覆寫榜單必須在此寫書面理由並標「人工覆寫」。
- **過哪個 gate**：`check-ep-deliverables`（≥100 字元＋EP token）。人眼：第一行 `§-1` 驗算行；11 步逐步貼 gate stdout；`formal_reveal` 標籤只出現在本集；`reveal_episode` 等於本集號。
- **前置相依**：`research.md` 已編號。

---

#### F5 · `ep<N>/biaotai-scan.json`

- **誰產**：Codex（跑腳本＋驗 official_date_gate）→ Qwen 反查退場四條與續週標籤 → Claude 裁定不記分名單（不得從榜上刪檔）。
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

- **誰產**：Claude（register 是承諾層，裁決權在主持人側）；Codex 填量化欄位；Qwen 驗 invalidation 真值表可判定性。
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

- **誰產**：Codex（HTML 改寫＋`shot.mjs` render＋Playwright 斷言）→ Qwen（卡面文案 hostile ＋ 縮圖可讀性）→ Claude（四象限歸格裁決）→ 奎叔視覺簽核。`core4_plus_evidence` 仍只由 ranking 形成 forecast register；evidence 不得擴張母體。
- **讀哪節**：`card-format-system.md §4.1`（整節必讀：鎖死項／每集變／kicker 公式／卡④四象限 LOCK／開獎頁 LOCK／排行頁組織原則／絕對日期規則）、`§4.5 A–G`、`§H`；`ep-planning-checklist.md §2.2.6`（卡③④分工、v2 禁詞、pp 禁令、footer 反洩）。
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
| `deliverables.json` | Claude | `§-1(e)` | cp `tools/ep-deliverables.fri.template.json` | `check-ep-deliverables --slot fri` | 無 |
| `definition-lock.json` | Claude（三方具名 locked_by） | `§2.2.6`、SOP step 1 | cp `tools/definition-lock.template.json`；codes[] 逐檔列代號 | `node tools/check-definition-lock.mjs ep<N>` | Preflight 完成 |
| `recording-market-pack.json` | Codex／機器 | `§2.1`、`§2.2` | `collect-market-pack.mjs --recording` | `check-market-pack --profile recording` → `promote-draft.mjs ep<N> recording-market-pack` | 無 |
| `scoring-population.json` | Codex 填（逐檔 evidence）／Claude 裁 verdict | `§2.2.6` | `ep<N-2>/published-calls.json` ＋ N−2 逐字稿（ASR 原檔優先，諧音變體要人工通讀並記時間碼） | `node tools/check-scoring-population.mjs ep<N>/scoring-population.json` | definition-lock PASS |
| `reveal-adjudication.json` | Claude（owner ruling）／Codex（來源 hash） | `§2.2.6` | `node tools/init-reveal-adjudication.mjs ep<N>`；只裝前次開獎所需 profile、evaluation order 與事後裁決 | `node tools/compute-verdicts.mjs ep<N> --verify`；EP49 起缺檔即 BLOCK | definition-lock／source snapshots 齊 |
| `forecast-contracts.json` | Claude（判準）／Codex（欄位） | `§2.2.6` | **只屬 release 的本集新 calls**；profile 選 `q2-high-hold@1` / `q3-flow-out@1` / `q4-divergence-avoid@1` | `node tools/check-forecast-contracts.mjs ep<N>` | published-calls 已 freeze |
| `published-calls.json` | Codex 跑 freeze | `§2.2.6` | 卡 HTML/PNG | `node tools/freeze-published-calls.mjs ep<N>` → `node tools/verify-published-calls.mjs ep<N>` | 輪播卡 render 定版 |
| `card-render-receipt.json` / `visual-signoff.json` | Codex / 奎叔 | `card-format §4.5 E`、`handoff-gate D` | 無 | `check-card-source-alignment --record` / `check-visual-signoff --sign` | 卡 PNG 已 render |
| `review/error-ledger.jsonl` | 三方各記（非主持人單方） | `§2.2.5` | 失準／翻轉 call 的 primary_type | `node tools/review-error-ledger.mjs`（report-only、恆 exit 0） | 開獎判定完成 |
| `recording-binding.json` | Codex | 無 | 音檔 | `bind-recording.mjs ep<N> --audio <mp3>` → `--verify` | 錄音完成 |

### 6.3 週五工序

> **⚡ 2026-08-01 改版：關鍵路徑是「收盤 → 拿到錄音稿」，圖卡不在上面。**
> EP42 的稿 21:30 才好（收盤後 8 小時），其中 3h20m 是人工判定開獎、1h37m 是等人發下一輪 brief。
> 判定已機械化（`compute-verdicts.mjs`，實測 0.03s 且與三輪人工判定完全一致），
> 週五線也進了 `run-slot` DAG（`lib/slot-steps.mjs`），15:01 由 launchd 自動觸發。
>
> **新榜最終個股線（`scan_biaotai.py`，EP42 實測 2h42m）不在關鍵路徑上**。
> 但「下週族群方向」必須進口播：錄前只鎖族群 thesis、原因、具名股票 payoff 與 checkpoint；
> 18:00 後才 finalize 個股排行與卡片母體。口播若引用上一完整法人日，必須明示 as-of，且不得稱為最終 selection。

```
T−1：Preflight ─► deliverables.json ─► definition-lock.json ─► check-definition-lock
     ─► node tools/init-reveal-adjudication.mjs ep<N> ─► owner 補 post_result_adjudication
     ＋ 預寫不依賴收盤的段（持倉／下週行事曆／法說／聯準會／收尾＝約 44% 的稿）

T 日 15:01 自動觸發 run-slot（recording 先、release best effort）
        │
        ├─[recording] recording-market-pack（price／institutional 分層 as-of）
        │        ─► collect-reveal-daily ─► reveal-adjudication ─► compute-verdicts ─► check-scoring-population
        │        （逐日 OHLC 是 ②格 stage_a 紅天數的唯一輸入；①③④ 只吃期末超額）
        │        ─► check-ep-return-basis(--frozen-calls --cards)
        │
        └─[release·不擋錄音] full market-pack ＋ scan_biaotai.py ─► check-ma20-coverage ─► preflight-new-call
                 ─► frozen-calls.json
        │
        ─► research.md ─► insight-spine.json ─► rundown.md ─► draft.md ─► title ─► lint
        ─► check-recording-ready.mjs ep<N> ─► **READY／REVIEW_REQUIRED 可見後再錄**
        │
        ─► 錄音 ─► bind-recording
        │
        ─► 輪播卡 HTML（core4／evidence variant）─► shot.mjs render ─► lint --profile card ─► check-card-qa
                     ─► freeze-published-calls ─► verify-published-calls
                     ─► forecast-contracts.json ─► check-forecast-contracts
                     ─► check-card-source-alignment --record ─► check-visual-signoff --sign
        │
        ─► 最終逐字稿／SRT＋雙 reviewer receipt
        ─► node tools/ep-deliverables.check-all.mjs ep<N> --slot fri --audience-phase handoff   （錄後總 gate）
        ─► handoff-gate 全表
        ─► 卡貼上 IG 後 mark-published.mjs --url ─► error-ledger 記帳 ─► review-error-ledger
                ─► §3 Ledger append
```

**可並行**：recording 與 release producer 資料源／資料窗不同；release issuance registration 失敗只能紅 release witness，不得再把 recording steps 變成 `ran: []`。
**必須序列**：definition-lock → reveal-adjudication → scoring-population／verdict；audience brief＋research → insight spine → rundown／draft；render → freeze → forecast-contracts → mark-published。EP49 起 `compute-verdicts` 不得讀本集 `forecast-contracts.json`。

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

以下是 EP49 起的錄音 SLA。它明文取代舊版 20:30 修正窗／21:00 錄音；例外要在 T−1 寫進 rundown，不能到錄音日才把 deadline 往後挪。

> ⚠ **15:00 是硬地板，不是 14:30。** `collect-market-pack.mjs:454` code 硬擋：未到 15:00（Asia/Taipei）
> 只能加 `--provisional`，而「provisional 不進 canonical」。本表原本寫 14:30 是過時的——
> **規範與 code 打架時以 code 為準**（2026-08-01 修）。
>
> ⚠ **價格與法人不是同一個 as-of。** 開獎判定只吃價格（①③④ 期末超額、② 窗內路徑），
> 但 T86 可能到 17:00 後才發布。錄音包分開保存 `price_as_of` 與 `institutional_as_of`；
> 17:15 仍缺 T86 時，當日價格照用、法人退上一完整交易日並回 `REVIEW_REQUIRED`。
> 禁止等到晚上，也禁止把上一日法人偽裝成當日資料。

| 時點 | 動作 | 卡在誰 |
| --- | --- | --- |
| T−1 | prior-debt、audience brief、行事曆、不依賴收盤段、2–3 個 thesis 候選完成 | Claude／Codex |
| **T 日 15:01** | **Wed／Fri 自動觸發**：`run-slot --lane recording` 先跑，release best effort | 機器 |
| T 日 15:20 | 當日 price／reveal 與不依賴 T86 的 research ready | Codex |
| T 日 15:40 | `insight-spine.json` R1 | 稿件 author |
| T 日 16:00 | 另一模型交一個 strongest objection；20 分鐘逾時換手 | reviewer |
| T 日 16:10 | final spine lock | 稿件 author／reviewer |
| T 日 16:40 | rundown／draft R1，逐字放入 `must_say` | 稿件 author |
| T 日 17:15 | 第二次自動 refresh T86；仍缺就保留明示的分層 as-of fallback | 機器 |
| T 日 17:30 | `check-recording-ready` 回 `READY`，或主持人看得到 fallback 的 `REVIEW_REQUIRED` | Claude／Codex |
| **T 日 18:00** | **錄音** → `bind-recording` | 奎叔／Codex |
| T 日 18:00 後 | release lane：當日 T86、最終個股 selection、圖卡、shorts、逐字稿與 final handoff | 三方 |

17:15 由 `com.jiucai.podcast.recording-refresh.plist` 直接呼叫 `refresh-recording-market-pack.mjs --episode auto`；它不吃 15:01 的 canonical skip。只有當日 price 與 T86 都通過 recording profile 才原子替換，失敗或仍 fallback 就保留原 pack 並寫 witness。repo 與 installed desired state 用 `node tools/check-recording-refresh-scheduler.mjs --installed ~/Library/LaunchAgents/com.jiucai.podcast.recording-refresh.plist` 核對。

**硬邊界**：錄音日不做 runner／schema／migration。口播錄完之後只准依新資料更新 release artifact 並明示「盤後資料更新」，不得偷改已錄主張。稿的 deadline 是 17:30 recording seam，不是 final handoff。

**VOICE-05 的兩階段 seam**：aggregate 不明示 Audience phase 時，一律安全預設 final
`handoff`；錄音前只驗 brief 必須明示 `--audience-phase brief`，不得從可刪除的
`recording-binding.json` 推導或自動降級。EP47 起，brief child 有可掃 surface 時首行印
`VOICE-05=REPORT candidates=<n> surfaces=<n>`，沒有 surface 時印
`VOICE-05=DEFERRED(no-scannable-artifact)`；兩者都是可見性訊號，不是語意 PASS 或零 candidate
結論。`node tools/audit-script-progression.mjs ep<N>` 只是 report-only 手動診斷 CLI，沒有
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
| 交易週窗 | 族群榜、全市場週漲幅、任何「本週」口播 | 上週五收盤 → 本集錄製日收盤（週三集即「上週五→本週三」，**不得標成完整週**，子窗要寫明日期範圍） |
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

### 8.4 週五 market pack 已拆 recording／release
EP49 起週五先產 `recording-market-pack.json`；T86 未發布時仍保留當日價格／廣度，當日法人欄明示 `not_published`，並以 `institutional_as_of` 指向上一完整日。`check-recording-ready` 因此回 `REVIEW_REQUIRED`，不是假綠。T86 齊後再由 release lane 產 `market-pack.json`，供最終個股 selection 與圖卡。任何舊輸出若仍印「週五不產／尚未接上」只能視為過時診斷，不得當 PASS。

### 8.5 `shot.mjs` 位置與 §0.5 紀律 1 打架
`§0.5 紀律1` 說「看到 `ep<N>/*.mjs` 就是走錯路」，但 `shot.mjs` 實務上每個卡目錄各一份。→ **本檔裁定**：`<卡目錄>/shot.mjs` 是唯一例外（render 腳本綁版面），資料腳本（collect/gen/verify）一律不得進 `ep<N>/`。共用斷言走 `tools/lib/card-qa-base.mjs` 與 `ep<N>/card-qa.config.json`（資料不走程式碼）。

### 8.6 `collect-*` 參數不一致
`collect-weekly-scorecard` / `gen-weekly-scorecard` / `verify-weekly-scorecard` / `gen-sector-card` 吃 `--episode ep41`；`collect-market-pack` / `collect-sector-board` 吃 `--episode 42`（純數字）＋窗參數。→ 照本檔 §5.1 的指令原文貼，不要類推。

### 8.7 dry-run 產物混在正式集目錄
`ep41/market-pack.json`、`ep41/sector-board.json` 是 2026-07-26 的管線試跑（`extensions.pipeline_dryrun`，as_of 2026-07-24、單日窗），兩支 checker 都判 PASS，**沒有 gate 檢查 as_of 是否落在本集交易週**。→ 開工第一件事 `grep -l pipeline_dryrun ep<N>/*.json`，命中就是還沒做完，必須用本集窗重跑覆蓋。

### 8.8 十檔股池
`docs/podcast/tracking-universe.md`（主 repo）目前 event horizon 走完＝週三主 gate 紅，且成員在 2026-07-27 變動過（3693 營邦出場）。**檔數現讀該檔，本檔不記**。→ 週三開工前先修新鮮度；稿與卡一律講「追蹤名單」，禁寫「十檔」。維護 owner 未定，屬產品方向，需問奎叔。

### 8.9 `tools/ep-number-check.mjs` 不存在
`§-1` 說的集數驗算 teeth 尚未實作，集號／集型驗算目前 100% 靠人記得跑。→ Preflight P1–P3 的輸出必須貼進 rundown 第一行，讓它至少可被 grep 稽核。

### 8.10 全市場掃描樣板腳本已消失
`§2.1` 指的 `.tmp/ep39-overnight-dump/fullmarket-weekly-scan.mjs` 不在 git。→ 「領軍／最強」斷言的掃描目前每集重寫。**待收進 `tools/`**；在那之前，掃描腳本與 TOP N 名冊一律落檔在 `ep<N>/` 供反查。

### 8.11 卡 QA 逐角色 scope 與族群榜交易日標題
EP43 起 `card-qa.config.json` 可用 `scopes.<deliverable-role>` 逐 HTML 套斷言；角色一律從 `deliverables.json` 解析 companion HTML，不靠檔名關鍵字。進入 scopes 模式後，未涵蓋 HTML 是 FAIL。舊集沒有 scopes 時保留整集共用語意並明印 legacy。族群榜標題的「N 天」由 `sector-board.window.session_dates` 推導；collector 先綁同集 `market-pack.json` 的 session_dates，renderer 寫中文天數，card QA 再獨立反查。

---

## 9. 收尾（兩型共用）

1. **Audience／Tone handoff**：公開稿、最終逐字稿／SRT 與卡都定版，且 `recording-binding.json` 已真正綁住本集現存音檔與 current draft／title 後，跑 `node tools/check-audience-tone.mjs ep<N> --init-signoff` 建 current review subject。兩名 reviewer 依 `tools/audience-tone-review.template.md` 各自留下帶同一 `REVIEW_SUBJECT_SHA256` 的 frozen initial 原文，再互讀對方原文、各寫實質 `Concede`／`Refute` 與具名 sign-off；EP47 起還要各自逐項覆蓋 current VOICE-05 candidate。最後跑 `node tools/check-audience-tone.mjs ep<N> --phase handoff`。只填兩個名字或沿用舊 review 不算「不要 solo」；任一 public artifact、final transcript 或音檔改動都要重建、重審。機器 PASS 只證 receipt integrity，不代替文案判斷。
2. **錄前 recording seam＋錄後總 gate**：錄前先跑 `node tools/check-audience-tone.mjs ep<N> --phase brief`，再跑 `node tools/check-insight-spine.mjs ep<N>` 與唯一出口 `node tools/check-recording-ready.mjs ep<N>`。只有 `READY` 可直接錄；`REVIEW_REQUIRED` 必須把分層 as-of 或 strongest objection 原文交主持人看過，不能口頭省略；`BLOCKED` 不錄。不要在這時跑 full aggregate 追圖卡全綠。錄後一律跑 `node tools/ep-deliverables.check-all.mjs ep<N> --slot wed|fri --audience-phase handoff`；省略 phase 的安全預設也是 handoff。宣稱 final handoff 前不得只拿 recording exit 0 充數。
   - 一集只有一種集型，**不要為了全綠同時跑兩型**。
   - 逐行讀輸出：印「（不適用）」的關**沒有驗過**（fri-only 五關對週三集、EP40 起才生效的卡 QA／綁定／簽核、EP42 起的持倉簽核、lint 規則 10–14 的 sinceEp=40）。
   - 「尚未接上＝綠」的兩個逃生口（market-pack、sector-board）＝檔案不存在，不是通過。
3. **negative fixture**（新增或改動任何 gate 時必跑）：`node tools/run-negative-fixtures.mjs` — 全綠不是驗收標準，擋得住已知錯輸入才是。
4. **handoff-gate 全表回填**：照 `handoff-gate.md` 的用法鐵律 — B 區貼實際 console（不是「應該過」）、C 區逐列寫結論（空勾＝沒做）、D 區每張圖實際 Read PNG 並寫一句、每段稿實際讀過。首次簽核回填每一列，之後可只複核 delta，但 B 區機器 gate 每輪重跑；集型／manifest／角色／引用的 canonical 規範有變＝視為新首次簽核，重跑全表。
5. **錄音後**：`node tools/bind-recording.mjs ep<N> --audio <檔> --by <人>`；之後任一邊改動用 `--verify` 指出漂移。
   - 最終逐字稿完成後必跑 `node tools/check-insight-spine.mjs ep<N> --transcript ep<N>/<final逐字稿>`；任一 `must_say` 只在 draft、沒活進 transcript＝final handoff BLOCK。
6. **週五加跑**：卡貼上 IG 後 `node tools/mark-published.mjs ep<N> --url <貼文網址>`；開獎失準記帳 `review/error-ledger.jsonl` → `node tools/review-error-ledger.mjs`。
7. **Ledger append**：`ep-planning-checklist.md §3` 補本集一行（EP／日期(星期)／已講主題＋下集鉤子）。**未補列不得交接下一集**——下一集的集號就是從這張表的尾列推的。
8. **回寫**：本檔 §7.5（主比喻進 voice §8 禁用表、改稿回饋進 voice-feedback）。

---

## 10. 停點與升級

**真停點（照 CLAUDE.md 鐵律 9 的判準）**：CI／gate 連 3 次同一關失敗、review 超過 3 輪不收斂、超出授權的不可逆外部 mutation（貼 IG、mark-published）、產品方向問題（追蹤池成員、節目定位、對外具名）。
**不是停點**：「這批做完了」「想回報」「想確認一下」——A/B level 的程式與流程決策三方定案即可（CLAUDE.md 鐵律 14）。

**升級 ratchet**：本檔的規則被違反 ≥1 次 → 判斷它屬 L1（字串級，同批加進 `tools/lint-deliverable.mjs`）／L2（結構級，加 checker）／L3（語意級，明標靠人工審）。**L1 沒同步加 lint ＝ 該條視為未生效**（`ep-planning-checklist.md §4.2`）。
同一類爭議重複 ≥2 次 → 先問「這個判斷需要的資料，當下為什麼沒存下來」去建資料層，不要再加第 N 條規則文字（`§2.2.6 元教訓`）。
