# 韭菜之聲 Podcast · 統一入口 INDEX

> podcast **內容側**入口（圖卡 / 逐字稿 / 各集成品 / voice）。tracked 的 spec 與決議入口見 [docs/podcast/INDEX.md](../../podcast/INDEX.md)；兩份互指、各管領域，不是全域唯一地圖。
> 最後更新：2026-07-15

> ✅ **內容製作 canonical（2026-07-09 整合）**：凡是逐字稿、口播、圖卡、標題敘述、短影音、EP 企劃，一律以本資料夾為入口。`docs/podcast/` 只保留 code / cron 真的讀的 ENGINE spec 與 cron 產物；舊 `docs/podcast/podcast-production-guideline.md` 只保留 redirect stub，避免舊連結 404，但不得放完整創作規範。

## AI 讀檔優先序（避免讀錯規範）

> 🚦 **錄音與發布分兩條完成線**：口播稿說「可錄」前跑 `check-recording-ready.mjs`；圖卡、對帳單、Notion 最終頁面、逐字稿與發布成品說「可交付」前才跑 [`handoff-gate.md`](./handoff-gate.md)。release 紅燈不得倒灌成錄音 blocker。總覽見 [`episode-workflow.md`](./episode-workflow.md)。

1. 做完整單集先看 [`episode-workflow.md`](./episode-workflow.md)，確認共同流程、週三／週五差異與真正需要等收盤的項目。
2. 新 EP 的選題與研究讀 [`editorial-method.md`](./editorial-method.md)；先獨立研究、選主張，不用 audience form 預先限定答案。
3. 主張選完後，公開內容才讀 [`audience-and-tone.md`](./audience-and-tone.md)，建 `ep<N>/audience-brief.json`，處理 entry state、主角、衝突與下一個驗證點。
4. 執行完整單集再讀 [`EPISODE-PLAYBOOK.md`](./EPISODE-PLAYBOOK.md) 與 [`ep-planning-checklist.md`](./ep-planning-checklist.md)，對帳上集與上個同型集。
5. 寫逐字稿 / podcast copy：讀 [`production-guideline.md`](./production-guideline.md) + [`voice-profile-奎叔.md`](./voice-profile-奎叔.md)。
6. 做 IG 圖卡：讀 [`card-format-system.md`](./card-format-system.md)，再看同系列最近兩張成品。
7. 做短影音：讀 [`short-video-tagging.md`](./short-video-tagging.md)。
8. 需要追蹤股池 / cron / signal_score 才回到 `docs/podcast/` 的 ENGINE spec。

日常只需兩句：「現在開始做 Podcast」走錄前 lane，做到可直接錄音；「錄完了，該收尾」走錄後 lane，做到可簽核發佈。空格與標點不影響，使用者不用補 EP、星期別或模型名稱；完整邊界見 [`EPISODE-PLAYBOOK.md §1`](./EPISODE-PLAYBOOK.md#1-觸發詞)。

> ⚠️ **Notion 直連 LOCK（2026-07-15）**：這台 Mac 是使用者遠端操作的主機，這是正常環境，不是 Notion 斷線證據。讀寫 Notion 集數一律用 Codex 已設定的 `notion` MCP（token-backed stdio）；不得繞道 Claude 消耗額度，不得把本機 `draft.md` 或 Notion SQLite 快取當成即時頁面。修改前先 fetch 核對頁名，修改後再 fetch 驗證區塊順序與數量；連線診斷見 [`docs/runbooks/notion-mcp-remote-host.md`](../../runbooks/notion-mcp-remote-host.md)。

> ⚠️ **本週族群榜雙市場 BLOCK gate（2026-07-15）**：不論口播或圖卡，都必須先掃 TWSE 上市＋TPEx 上櫃四碼普通股，並在 research 留下兩邊候選檔數、指數／廣度與強弱代表股。TPEx `dailyQuotes` 的 10,000 多筆原始資料含 ETF／權證，不能因總筆數大就誤判無效。若櫃買與加權明顯分化、上櫃廣度偏單邊，或上櫃股進入全市場流動性 Top／Bottom 10，成品不得完全省略上櫃；詳見 [`production-guideline.md`](./production-guideline.md)「上市／上櫃雙市場 coverage LOCK」與 [`card-format-system.md`](./card-format-system.md)「全市場籌碼掃描鐵律」。

> ⚠️ **git/VM 邊界（用戶 2026-06-20）**：podcast **內容**（圖卡輸出 `ep*`、各集草稿、`card-format-system.md`、本 INDEX）＝**從主專案 repo gitignore（不進本專案 git、不上 VM）**；自媒體內容自己版控在獨立 repo `jcv-self-media`（github.com/qw2811569/jcv-self-media）。只有**資料引擎 spec**（`tracking-universe.md` / `stock-tracking-and-strategy-validation-spec.md` / cron）仍 tracked＝這是「運用專案的能力」那塊。產內容用專案能力，但不污染專案進度。

> 🚧 **ENGINE vs 創作 分界鐵律（2026-07-04 · 三方定案）**：`docs/podcast/`（tracked，會進主 repo）只放 **code/cron 真的讀或實作的 ENGINE 檔**（tracking-universe / validation-spec / mvp-cron-plan / 2026-05-06 那批）；**任何純創作、人看的規範（tone／逐字稿標記／短影音挑段／選股論述）一律寫進本 gitignored 的 `docs/self-media/`**。唯一例外是 `docs/podcast/podcast-production-guideline.md` 可以保留極短 redirect stub，用來兜住舊連結；不得放完整規範內容。只要 `git status` 在 `docs/podcast/` 冒出完整創作內容的 `M` ＝ 走錯門：先 `git restore` 還原、再改到 self-media。（2026-07-04 教訓：短影音標示慣例一度誤加進 tracked 的 production-guideline，已 revert 改放 [`short-video-tagging.md`](./short-video-tagging.md)。）

## 🔑 規範與權威文件（canonical specs）

> 標「local-only」的住本 self-media（gitignored）；其餘（tracking-universe / validation-spec / mvp-cron-plan）是 code/cron 讀的 ENGINE 檔，住 tracked 的 `docs/podcast/`，tracked 側登錄處 = [docs/podcast/INDEX.md](../../podcast/INDEX.md)。本表給內容創作者用（管什麼/觸發）。

| 文件 | 管什麼 | 觸發 |
|---|---|---|
| [`episode-workflow.md`](./episode-workflow.md)（local-only · 2026-08-27 立） | **單集總流程 canonical**：共同 critical path、真正收盤等待、週三／週五分流、錄前／錄後完成線 | 開任何新 EP、判斷何時可錄或何時可 final handoff |
| [`editorial-method.md`](./editorial-method.md)（local-only · 2026-08-27 立） | **節目價值與研究 canonical**：獨立研究、上下游傳導、同層比較、資金替代、可反駁預判、第一段市場劇本 | 新 EP 選題、研究、寫稿前的編輯收旂 |
| [`audience-and-tone.md`](./audience-and-tone.md)（local-only · 2026-08-14 立） | **受眾與內容適配 canonical**：證據等級、新客／熟客 entry state、內容任務、Tone & Manner、生成 gate、量測假說；EP46 起以 `audience-brief.json`＋`audience-tone-signoff.json` 綁到每集 | 任何公開文案、圖卡、Podcast 或短影音開工前 |
| [`production-guideline.md`](./production-guideline.md)（local-only · 2026-07-04 搬入） | **節目逐字稿/音檔**製作規範：固定三段（①大盤週報 ②追蹤池深度 ③持倉動作；檔數現讀 `tracking-universe.md`）、tone、工作流、去 AI 規則 | 說「做最新一集 podcast / 寫本週 podcast」 |
| [`tracking-universe.md`](../../podcast/tracking-universe.md) | **唯一權威追蹤池**（label/估值法/status/下車訊號；**檔數現讀該檔，不在任何規範寫死**）。cron/dashboard/對帳單圖卡全讀此檔。**改動須 PR** | 增減追蹤股、做對帳單 |
| [`stock-tracking-and-strategy-validation-spec.md`](../../podcast/stock-tracking-and-strategy-validation-spec.md) | 個股追蹤/驗證資料系統：週一/三/五資料交付、signal_score、回測命中率≥48% | 跑 cron / 驗策略 |
| [`stock-selection-strategy-framework.md`](../../podcast/stock-selection-strategy-framework.md) | 選股邏輯框架（三策略面：產業輪動/籌碼/估值） | 選股、定 label |
| [`2026-05-29-mvp-cron-plan.md`](../../podcast/2026-05-29-mvp-cron-plan.md) | **計畫文件（operational plan，非 capability spec）**：cron 自動化 MVP（資料→trade-decision→draft） | 動 cron |
| [`card-format-system.md`](./card-format-system.md)（local-only，非 decision） | **圖卡（社群輪播）格式系統**：3家族+2附屬、封面規範、族群預測→開獎 loop、render pipeline | 說「做這集圖卡」 |
| [`ep-planning-checklist.md`](./ep-planning-checklist.md)（local-only · 2026-07-03 立） | **⚠️ EP 企劃前必過 gate**：必讀上一集＋上個同型集逐字稿、集型鎖定（週五§2=上週趨勢一一驗證+下週趨勢；週三§2=追蹤池股池，檔數現讀 `tracking-universe.md`）、主題 Ledger 防重講、企劃 brief 必附路徑 | **企劃任何新 EP 的第一步**（違規案例：EP34 v1 重講南亞＋排錯週五格式，用戶抓兩次） |
| [`short-video-tagging.md`](./short-video-tagging.md)（local-only · 2026-07-04 立） | **短影音（Reels／Shorts）逐字稿標記慣例**：🎬 短影片 #N 標記格式、一集 2–4 支且寧缺勿濫、挑段五型、明牌紅線、口徑鐵律 | 錄完／寫稿時要標「哪些段落可切短影音」 |

**層次關係**：逐字稿規範（內容）→ tracking-universe（標的池）+ validation-spec（數據）→ 圖卡格式決議（呈現）。詳見圖卡決議 §0。

## 📅 各集產出（episode outputs）

> 各集成品（逐字稿 / 草稿 / 圖卡 JPG）已統一收在 `docs/self-media/podcast/ep<NN>/`（本 repo 內，一集一夾）。cron 原始研究（research-notes / CSV）另在 tracked-ignore 的 `docs/podcast/YYYY-MM-DD/`。

| 集 | 成品位置（逐字稿 / 圖卡，本 repo 內） | 主題 |
|---|---|---|
| EP28 | `docs/self-media/podcast/ep28/` | 每週對帳單 + SpaceX + 金句 |
| EP29 | `docs/self-media/podcast/ep29/` | 技嘉個股解析 + 本週族群榜 + 停利SOP + 金句 |
| EP30 | `docs/self-media/podcast/ep30/`（含 draft / research / title-and-description） | 三集瑞個股解析 + 可轉債 |
| EP31 | `docs/self-media/podcast/ep31/`：完整版 mp3 / 逐字稿 / 短影音；圖卡**按系列分夾** `主力做局/`(6)、`投資vs投機/`(3) + 族群榜(單張留 root) | 主力做局 + 投資vs投機 + 族群榜 |
| EP32 | `docs/self-media/podcast/ep32/`：逐字稿 draft + research（資料底·多輪互評 R1-R4） | 週五下週預測：①大盤週報（節後創高→外資高檔倒貨3300億/換手·跨年煙火）②下週族群與關鍵個股（載板🔴最貴 vs AI server🟢便宜·全觀望）③本週對帳開獎 |
| EP33 | `docs/self-media/podcast/ep33/`：逐字稿 draft + research + title-and-description | 週三輪動開獎：外資手翻了但市場在轉線；南電九百多買 1200 賣復盤、南亞從 110 抱到漲停與台塑集團帳本重估、未補坑清單 |

## 📚 獨立教學系列（不綁單集 · 常青內容）

> 通用觀念輪播，**不掛 EP 編號**、各自一個資料夾。

| 系列 | 位置 | 主題 |
|---|---|---|
| 投信買盤 | `docs/self-media/podcast/投信買盤/`（6 卡 + HTML） | 3 種買盤(趨勢/月底績效/轉向) · 怎麼判斷投信慣性 |
| 估值三把尺 | `docs/self-media/podcast/估值三把尺/part1-基礎-2026-06-02/`（9 卡） | P/E·P/S·P/B 自己算估值 |

## 🎨 圖卡 HTML 原始檔與 render 腳本

- ⚠️ 目前在 **`.tmp/threads-output/`**（ephemeral、不進 git，有遺失風險）：各格式 HTML（`tech-v2.html` 個股解析、`duizhang.html` 對帳單、`extras-v2.html` 族群榜/金句…）+ `render-*.mjs`。
- 圖卡格式決議的 pipeline 規劃把模板拆成 `templates/*.html` + 通用 `render-template.mjs`（**待建**，建議移出 .tmp 進 git）。

## 🗂️ 相關 decisions（git-tracked＝資料引擎/cron 那塊才進決策日誌）

- [`2026-06-05-podcast-cron-dashboard-honesty.md`](../../decisions/2026-06-05-podcast-cron-dashboard-honesty.md) — cron dashboard 反粉飾（資料引擎，tracked）
- 圖卡格式系統 → 移到 `card-format-system.md`（local-only，**不進決策日誌**，避免污染專案進度）

## ⚠️ 待整理（findability backlog）

1. ✅ **已解決（2026-06-25）**：各集成品（圖卡 / 逐字稿 / 草稿）已統一收進 `docs/self-media/podcast/ep<NN>/`（見上「各集產出」表）；舊的 `docs/ep28-圖卡`、`docs/ep30-podcast` 等散落位置已不再使用。
2. 圖卡 HTML 原始檔在 `.tmp/`（ephemeral）→ 建議移進 git（`docs/podcast/templates/` 或 `assets/`）。

- [奎叔口吻規範 voice-profile](voice-profile-奎叔.md) — 寫逐字稿前必讀:人設/誠實三段/比喻禁用表/每週節奏
