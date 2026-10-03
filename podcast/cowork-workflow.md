# Cowork 固定交接入口

## 週三／週五改由本機 Claude Code 主筆（2026-09-17～2026-09-18 架構修復）

自 2026-09-18(Fri) 起週五、2026-09-23(Wed) 起下一個正常週三，研究、整稿、標題敘述與內容自審由 **本機 Claude Code CLI** 主筆。Cowork 的雲端排程保留為唯讀回報，**不取 guard、不寫 staged／review／inbox、不呼叫主筆流程**；VM 即使恢復也不改變這項分工。週三原生 Artifact 仍保留同一份 private Artifact 與讀回契約，但改成獨立後置 lane；Artifact 暫時不可用時只記 `pending native artifact`，不阻擋研究、腳本、圖卡或錄音。

- Code 用本機排程在週三／週五 16:30 啟動、18:30 補跑；原料尚未就緒不消耗主筆輪次，由本機補查。Claude 透過既有 `scripts/launch-claude.sh --local` 的非互動 `--print` 執行，不使用 Cowork VM。週三 Artifact 若要更新，另由可用的原生能力後置處理，不把 TTY 可用性混進主筆 gate。
- 執行器核對當日 exact registry 集號、來源及錄後保護，持有同集 writer guard 涵蓋整輪子程序。Claude 在這把鎖內讀原件、研究與成稿，不另搶鎖或釋放執行器的鎖。只有確認子程序已結束才正常釋鎖；不按 lock 年齡搶占。
- 原料只讀已驗 brief 的 path／SHA／bytes；consumable:false 不開啟，不重抓行情、不跑 research prepare。研究階段同交週五兩份事件檔，由既有 writing prepare 成對驗收及升格；不等整稿完成才發現缺件。
- **自審由實際主筆 Claude 填寫**，Code 不代簽。所有 style、writing、Friday event、recording-ready 檢查保留；變更稿件就重簽真實當版 SHA。SELF_REVIEWED_DRAFT 不等於可錄、Notion 或圖卡完成。
- 本人已確認互審安排：**Codex 做跨模型獨立反證；另一個 Claude session 做第二讀**。同模型的新 session 有第二讀價值，但不標成模型獨立反證。現有互讀、修訂、驗收及輪次限制保留。
- 稿件交付後仍由既有 Code consumer 處理正式可錄與 Notion 讀回；週五三組圖卡另線製作，不靠 Cowork VM，也不阻擋主筆交稿。缺來源或需追加查證時列明缺口，不因換工具而編造資料。
- `tools/lib/podcast-author-policy.mjs` 是程式端主筆路由；guard CLI 的 Cowork actor 在生效週三／週五會被明確擋下。這是同一工作帳號下的協作責任檢查，不冒稱 OS 權限隔離，不能只靠 VM 故障防雙寫。

先前免 VM inbox 方案**未驗收、未啟用**；不要使用 `cowork-inbox-handoff.md` 的草案交正式稿。原生雲端排程不改，已錄 EP55 不追改。本機 Claude CLI、來源、排程是否真的於下一輪完成，依實際回執各自回報。

## 排程責任（2026-09-11 事故修復）

- T-1／錄製日入口以正常週三、週五日期逐集初始化：只建立下一個集號，沿用 registry 最新已發布集作回顧來源；不把已錄或製作中冒稱已發布，不在前一集當天提早切 active。跳週、停播或例外排程仍要明確處理。`ensure-production-episode.mjs --check --today YYYY-MM-DD` 可事前演練，排程在既有 producer lock 內用 `--write`。
- EP53+ 原料唯一 writer 是 post-close raw-first。舊 17:15 recording-refresh 直接回報 `SKIPPED_RAW_FIRST_OWNER`，避免在 Cowork 讀取後覆寫 pack，也避免兩個 collector 同時寫入。
- 研究交接、稿件、圖卡是分開的完成狀態。週三兩組、週五三組都必須列出；有核定資料的出圖可自動執行，缺編輯判讀則明確交 Code 處理。任何缺一組的狀態都不能宣稱全部交付，圖卡也不阻擋研究交接或錄音。
- `com.jiucai.podcast.cards` 每十分鐘檢查，僅 EP55+ 當集錄製日 15:00–23:00 可啟動。同一個既有 `podcast-card-trigger.sh` 透過 `run-podcast-production-tick.mjs` 平行跑圖卡與錄前交付，排程時刻不變；圖卡耗時不拖住已完成稿件，兩線各報各的結果。原料驗證通過才計圖卡付費輪次：Claude Code 產製全部圖卡、Codex 獨立看圖反證與修正；若最後圖卡被改，Claude 再唯讀複核。每次模型呼叫最多20分鐘、每集最多兩輪，每輪至多三次呼叫。來源實際bytes與最後成品都要對上雙方當版ACCEPT；已完成圖卡再次輪詢仍跑來源及四個gate，未變更才免重叫模型。`data/card-jobs/ep<N>/latest.json` 與兩方原文為該線回執，不列入暫存清理。postclose／cards 的 launchd log 放 `/Users/chenkuichen/Library/Logs/jiucai-podcast/`，不依賴可能被清理的 `.tmp` 父目錄。CLI／Desktop 登入、Mac 運作仍是外部條件。
- 系列 `covered` 只代表該主題已有公開逐字稿可證明講過，不代表研究驗收通過。finalize 依實際 published、同集 transcript、口播 anchor 與 SHA 記進度；缺漏的歷史研究欄位照留 pending，不能事後編造通過。錄前 `--check` 與這個已播進度用途分開。

EP53 起採以下分工。EP52 pilot 原交付與驗收保留在 `ep52/cowork/review.md`，已錄稿與績效不追改。集數／日期只認 `episode-registry.json`，產業進度只認 `data/industry-map-series-state.json`。

**2026-09-12(Sat) 本人口吻校準 B＋C（歷史分工）：** 當時由 Code 提供原料、核對主題，Cowork 依根目錄規範寫稿、標題敘述及自審；該分工已由 2026-09-17～18 的本機主筆架構取代。現在新 session 沒有先前對話，一律以綁定檔為準，不得宣稱依原對話口吻。不重新做口吻選單或重寫舊集測口吻。Code 負責圖卡，收到真實音檔再做逐字稿與短影音段落標示。主題核對留在既有 editorial-thesis 或同集 review，不另加作者鎖或新 JSON 審批系統；尚未確認的候選題不當成已核准題。

每階段讀序：research 先本檔 → `editorial-method.md` → 根詞庫及回看規範 → brief列出的研究讀序與原料；writing 先本檔 → 根詞庫、回看規範與 `voice-profile-奎叔.md` → 下方步驟5a稿錄回看 → 已驗研究包與寫稿讀序。詞庫的當集新詞／主題標籤不是選題指令，當次主題仍認已確認交接。回看規範裡「更新詞庫／D區」的舊操作不直接執行：v2候選在E區，D區是歸屬備查；本集候選留 `cowork/review.md`，Cowork在下一輪綁定前維護詞庫與回看規範，不中途改已綁SHA。

稿錄落差是人工核對的候選，不能直接當「拒唸」。曾自發使用足以推翻全面禁語，卻不一定證明「稿子從沒寫過」；歸屬以成對工具列出的集數為證。「老實說／坦白講」依本人裁示可自然使用；C區不整批自動升error。**2026-09-12(Sat) 本人已裁示：口播稿不放免責聲明，免責保留在 Podcast 節目描述。** Cowork 不在開場、正文或收尾補免責套句；Code 不因口播缺免責判紅，描述仍保留原有免責檢查。後續集數適用，EP54 與已錄稿不回改；其餘標語不隨免責一併增刪。

三項明確裁定：第一段無三分鐘／900字硬上限，依完整盤因與下週情境估時；週三固定族群定調，至少兩個不同維度的當期數據支持，不足明講「這週沒有主軸」，週五不套用；正文不必顯示`MUST-SAY`標籤，缺標籤不能判紅。詳細門檻依`production-guideline.md`的族群榜LOCK，程式完整性檢查不代替敘事與事實審核。

EP55 起，口吻檢查接在 writing staged 驗收內，稿件與標題敘述都檢查。明文禁用的雙破折號、「那我就要問了」、框架開場與本人拒用的「各位好／我手上」會列出檔名、行號並擋下；**公開口播稿粗體是error**，標題敘述的粗體只列排版review。每千字粗體／慣用句密度、每萬中文字口吻詞次數與重複句式會自動印出供主筆自審；密度維持review，不設定「湊幾次就自然」的門檻。已標記的內部備查與 HTML 註解不算公開文字。程式不禁止全部否定句，也不要求 MUST-SAY 標籤。現在由本機 Claude Code 在自審前先跑 `node tools/check-cowork-style.mjs ep<N>/cowork/staged/broadcast-script.md ep<N>/cowork/staged/title-and-description.md`，再通讀全稿；正式 writing check 會再驗一次。EP54 以前的已交稿不追溯改寫。

**2026-09-10(Thu) 使用者再裁決：** Codex＋Claude Code 先完成課程、月份安排、每週三主題及研究資料，再交 Cowork 寫稿、自審與回報。月份課表依產業波段機會研究排定，節目照表講深；課表有問題由 Code 修正，不能請 Cowork 代排或由稿件繞過。完整研究標準依 `editorial-method.md`〈週三產業接棒研究〉。25 週現有安排尚待逐月核對催化、相對候補、價格及進退依據，不因有月份表就視為完成布局研究。需調整時由 Code 在新一輪原料凍結前更新未播課綱及供料、驗證一致性；Cowork 回報發現的缺口，不負責重審或重排課表。**本輪更正分工，沒有宣稱逐月課表重審或自動改課表已完成。**

```text
Codex＋Claude Code：產業機會研究 → 月份課程與週三安排 → 研究交接
Mac 定時程式：T−1 原料 → 錄音日差分、計算與來源驗證 → 供應上述交接
完成交接後 ├→ 本機 Claude Code 解讀、廣播稿、標題敘述、自審及回報 → Codex 同步 Notion
           └→ 程式產固定數字圖；Codex＋Claude Code 敘事與互審
真實音檔到位 → Codex 逐字稿／Notion／短影音段落、標題與貼文
```

詞庫讀取包含 G 區的逐條寫稿裁示及 G6 效力邊界，不能只讀 B／C 詞彙。本人最新原始裁示決定口吻與節目取捨；濃縮摘要不擴大原裁示，不覆蓋資料誠實、成對歸屬、來源 SHA 與寫入責任。G 區已將編輯補充與本人原意分開；其餘衝突按 G6 留同集 review 交 Code 處理。

## 程式交原料

同一支 `tools/post-close-trigger.sh` 承接前一日 preclose 與當日盤後；時段見 `tools/com.jiucai.podcast.postclose.plist`。時間到了仍驗 registry、交易日與來源，不把缺件寫成完成。

- EP55 起，週三／週五的 research 與 writing brief 都實際綁定九份方法原件的 path、SHA 與 bytes：本檔、`production-guideline.md`、`ep-planning-checklist.md`、`EPISODE-PLAYBOOK.md`、`card-format-system.md`、`short-video-tagging.md`、`handoff-gate.md`、`voice-lexicon-奎叔.md`、`pre-write-transcript-review.md`。缺檔或版本改變會由現有 brief checker 驗出，不以文字引用代替交付。各階段讀序與舊分工覆蓋關係寫在 brief 的 `source_policy`；下游文件是協作參照，圖卡／逐字稿／短影音仍由 Code 負責。消費中的來源不自動重建；EP54 舊 brief 保留。

- 週二／週四凍結最新完整交易日的 `editorial-intake.preclose.json`；重跑保留原件。錄音日另寫 `editorial-intake.postclose-delta.json`。錯過窗的人工接續走既有 late-start，保留後見性。
- 週二每週對帳單另走[自動出圖](episode-workflow.md#每週對帳單自動出圖)，不等稿件或音檔；[固定入口](每週對帳單.html) 顯示最近交付與本輪狀態。
- 週三 15:01、週五 15:30 啟動研究 raw／checker，兩天均在 16:00、17:30、18:00 補跑未成功交接（2026-09-11 修訂）；自 2026-09-18 起由本機 author runner 承接 16:30／18:30 主筆窗口，Cowork 排程只讀回報。補跑沿用同一支 trigger：沒有合法當日 witness 就重收；合法 witness＋brief 只重驗不重抓、不換 witness；合法 witness 但 brief 與 staged 皆缺才補交接。brief 已存在就只重驗，即使交接收據缺失也不重建。研究不等 renderer。`RECORDING_DATA_READY_RELEASE_BLOCKED` 可表示圖卡刻意未執行，不能宣稱 release 完成；圖卡改由獨立 `podcast-card-trigger.sh` 消費原料，週三兩組、週五三組完整驗收。
- `prepare-cowork-materials.mjs` 重用完整研究候選池；週三承接產業同層、持倉與追蹤，週五尚無研究池用 intake 聯集。補件只擴充研究範圍，不更動正式選股池。
- 週三 brief 另綁三份課程原件：`data/industry-map-curriculum.json`（25 週機械課表）、`industry-map-roadmap.md`（散文課綱）、`產業地圖/data/valuation.json`（估值三把尺原件）。目前程式供應哪一格教材由 **air_date 查課表**決定，不由「下一條沒講過的鏈」推導；`data/industry-map-series-state.json` 只能忠實複述課表那一格，chain 與用途對不上就 fail closed。課表沒有這一週、課表與 roadmap 逐格比對不過、或 `valuation_scope` 用了估值原件沒有的標籤，brief 都不產出。這是現有供料限制；當週實際選題優先權依本檔開頭的當季機會原則，不預選市場結論。
- EP53 起的正式週三，research 與 writing brief 同時綁定 [產業接棒研究](產業地圖/research/sector-relay-top3/README.md) 的五份小型原件：研究入口、60日比較報告、相似背景報告、資料品質修正、驗收收據（`industry_relay_*` roles）。缺件、驗收未通過、報告與驗收 SHA 不符或驗收日晚於播出日，交接就停下；不把舊數字換標成本週行情。歷史 replay 不額外綁這五份報告；它仍讀現行編輯規範，屬流程重播，並非時間盲測。週五保留原 calls／原窗口，不混算產業60日排名。每週沿用封存研究，更新當期市場與產業證據；不為寫稿重跑整份回測。
- 財務、兩週價量法人、原始法說 PDF 與新聞來源清單放在 `ep<N>/editorial-intake-sources/research/`；原件按 SHA 存 `data/raw/` 去重。**2026-09-11(Fri) 本人裁定：程式只收集原件與來源，不做 OCR／逐頁辨識；PDF 由主筆自行閱讀、辨識圖表並研究（舊分工時由 Cowork 閱讀）。** 自動供料不等待文字提取，原件未辨識須如實標示，不能把頁數未知寫成零。缺項明列 gap；保留來源日期、真實取得時間與截點。
- 財務材料交付不代表每檔每個指標齊全。先看 `candidate-financials.json` 的財報傳輸摘要及逐檔 `gaps`：`MOPS_TRANSPORT_EXHAUSTED` 表示單季表未取得，不能用累計值或別期數字代填；已交接版本不為補件擅自換 SHA。凡用來支撐獲利改善／預期差的主角及關鍵同業，仍須滿足 `editorial-method.md` 的同期間營收、毛利率、營益率比較，缺證據就定點補官方原件或移除該主張。比較財報保留個別／合併口徑標示，不同口徑不直接排名。例行錯誤與恢復界線見 [EP54 恢復紀錄](review/ep54-postclose-recovery-2026-09-11.md)。
- 行情覆蓋另外加入截點前已揭露的持倉，避免有研究候選池時漏掉交易段所需個股；ledger 的 SHA／bytes 一併綁定。只擴行情，不改財務候選、正式四象限名單或推定本人後續交易。
- 單季／累計、法人股數／真實金額、未還原 OHLC／權息報酬分開。PDF／RSS 取得時間不能冒充歷史公告；Cowork 引用 PDF 數字須核對原頁、單位與期間。新聞標題與來源摘要是線索，引用完整觀點時再補讀原文。

本機唯一研究準備命令：

```bash
node tools/run-cowork-handoff.mjs --episode auto --phase research --mode prepare
```

prepare 負責抓原始資料與 PDF；正式排程不做 PDFKit／Vision／OCR，原始 PDF 直接交本機 Claude Code 主筆閱讀。**本檔所稱 Cowork VM 是 Claude Desktop 的隔離 Linux sandbox，不是專案的 GCP VM。**自 2026-09-18 起 Podcast 主筆、原料 prepare、圖卡與 check 都不依賴前者；Cowork VM 不跑原料 prepare、不裝套件、不重抓整包。新版本產好才交接，消費中不改已綁 raw／witness／registry。check 是唯讀驗收。跨機發布段落的 `--vm` 只指已授權的 GCP publisher，兩者不可混稱。

週三追蹤池的 producer 在 Mac 驗 canonical 後凍結 `data/cowork/tracking-universe.snapshot.json`；Cowork consumer 只驗掛載內該份 snapshot 的結構、內容 hash／bytes、metadata 及原 brief 的來源 receipt，不再要求 VM 掛載外的父目錄。研究綁定後的新追蹤池變更留給下一輪 prepare，現有 research check／writing prepare／writing check 指令不變，無需新增資料夾授權。

EP53 起的正式週三 research prepare 已接好：當日 witness 通過 → `prepare-industry-map-week.mjs --prepare --write` 讀課表與上集進度 → 當週材料 → research brief。課程進度擋住時，後面的供料就停止；已有 research brief 或 staged 研究稿時，重跑 prepare 會保留原來源並提示改用 check。接續錄音、replay、writing 與週五路徑不自動刷新週三課表。

## Cowork 每次怎麼做

生效週三／週五由本機 Claude Code 依以下內容規範作業；writer guard 由本機執行器持有，主筆不重取。Cowork 兩種 slot 都只讀回報，不執行以下寫入步驟。Artifact 不在主筆 guard 內。

固定工作資料夾：`/Users/chenkuichen/app/test/docs/self-media/podcast`。

**EP54 起採自主整稿（歷史分工，現行執行者已改為本機 Claude Code）。** 每次先讀本檔與 `editorial-method.md` 的〈EP54 起：最後整稿責任〉；舊 Scheduled prompt 中的步驟清單是入口捷徑，不代替此 current 契約。自主權限是已交接主題內的補讀、敘事取捨、章節銜接與整集自審；課程、月份與每週三主題由 Codex＋Claude Code 先做好。自 2026-09-18 起由本機 author runner 執行，不靠 Codex 每次開對話補寫作指令；Cowork 只讀回報，不寫入主流程。

本機 author runner 在 guard 內用 `node tools/run-cowork-handoff.mjs --episode ep<N> --phase writing --mode status` 查目前缺件；由 Claude Code 自主做到 `SELF_REVIEWED_DRAFT` 或明確外部阻礙。Cowork session 只讀回該狀態，不取 guard、不寫 staged／review／inbox。此命令只讀、不叫模型、不重抓原料：缺研究由本機主筆處理、來源錯誤交程式修，不在 VM 改 source。`SELF_REVIEWED_DRAFT` 只代表三份 staged 與當版自審證據已交，**不等於 Code 互審、Notion 或正式可錄**。同版完成才 NOOP；有 Code 新反證由主筆整合後重新審全稿，不拿舊 PASS 提前退出。不要無限輪詢同一外部缺件；留具體缺件供 18:30 補跑續接。

讀 registry 核對錄音日後，鎖定本輪 exact `ep<N>`；guard 與後續寫入都沿用這個集號，不在途中重新用 `auto` 選集。取得 guard 後再次核對 registry，active 或日期若已變動就釋放本輪 guard 並停止，不跨集續寫。任何 review／staged 寫入前，先取得涵蓋整輪 AI 工作的 writer guard（非作者批准）：

```bash
# 2026-09-18 起週五、2026-09-23 起週三 Cowork 不執行此區塊；本機主筆的 parent 已持鎖，child 不重取。
node tools/cowork-session-guard.mjs --episode ep<N> --acquire
# 核對輸出的集號與本輪 exact ep<N> 相同並保存 token；先看 status 與新反證，當版已自審且無新問題才 NOOP。
# 該 NOOP 只涵蓋研究與稿件；週三 Artifact 改走後置 lane，不回頭取得主筆 guard。
# 整輪成功、缺件或錯誤退出時，最後只釋放本輪自己取得的 guard：
node tools/cowork-session-guard.mjs --episode ep<N> --release --token <本輪token>
```

BUSY 或其他 acquire 失敗只在本次 Scheduled session 回報，不寫共用 review。guard 跨 shell 呼叫保留，不能只鎖 handoff CLI 的幾秒；不靠 mtime、45 分鐘或任意超時搶占。正常 release 以 atomic rename 封存至 `.session-lock-released/<token>/owner`，保留該輪原件，不依賴 Cowork 掛載可能拒絕的 unlink；封存不等於內容已驗收。中斷遺留 guard，由 Codex 確認原 session 已停再處理。`cowork/` 若尚未由原料程式建立，先回報缺目錄，不假造 brief。

EP55 起，writing prepare 成功與正常 guard release 後，程式自動對帳 `.tmp/post-close/cowork-handoff-latest.json`；不用 Cowork 手改收據。看現況請讀 `current_delivery_state`／`current_observed_at`，原 `status`／run_id／exit code 只描述研究原料那一輪。對帳比對當版稿件、標題、研究、自審及交付回執；Notion 只列本地同步宣稱是否還綁當版，遠端讀回仍另計。對帳失敗不影響已完成的釋鎖，也不自動重抓或改稿。兩個收據 writer 共用短鎖，舊原始 bytes 與索引保留在 `.tmp/post-close/cowork-handoff-history/`，此處是工作回執，清理暫存時應保留。Code 必要時可用 `node tools/run-cowork-handoff.mjs --episode ep<N> --phase writing --mode reconcile` 補對帳；加 `--dry-run` 只讀，`status`／`check` 也保持只讀。這項對帳不判定可否錄音，不以缺少已錄音檔綁定阻止錄音。

1. 讀 registry 取 exact active episode、air date、slot；只處理 planned／in_production，且今天 Asia/Taipei 日期等於 air date、slot 為週三／週五。其餘只回報跳過，零檔案寫入。尚未到原料排程時間屬等待供料，不能當成未來必定缺件；到約定交接時間才驗是否準時。
2. 讀該集 `cowork/brief.research.json`，跑 `node tools/check-cowork-brief.mjs --episode ep<N> --phase research --check`。缺件只在同集 `cowork/review.md` 留具體缺件與真實時間，等程式補交。
3. 原料只讀 required inputs 與 `consumable:true` 的 optional；同集 review 可讀寫作協作紀錄，EP54 起另可依 brief 明示路徑讀前集編輯回饋。回饋不充當市場原料，新增證據仍須可追溯。人設、外部觀點、已驗教訓用法依 `editorial-method.md`；來源政策與 headings 依 brief。原料個別缺口先縮題，選有證據且可驗的主張。
   週三的研究名單由程式取聯集：當週課綱格的同層席位（reviewed chain 檔）＋該格 `valuation_scope` 的公司＋跨鏈／復盤沿 `revisit_of` 保留的歷來比較對象＋持倉揭露 ledger＋追蹤池＋既有研究候選池。既有候選池**不會**取代課綱同層，兩邊都要在。聯集去重後供應本輪資料，只是研究原料，不改正式選股池、不新增成交。brief將**本週預排比較素材**與**歷來比較備查**分開列；後者不叫本週固定段，不要求全部口播。當週實際主角和同層比較以Code採用的具名主張為準。沒有 reviewed chain 檔的週次仍照樣供料，不借別條鏈的教材身分頂替。

   海外同業（AMKR、MU、000660.KS 這類非四碼代號）留在 `external_peers`，附官方 IR／來源參照與缺口，**不進台股財務 collector、不當台股、也不從持倉推導**；要用海外數字請讀官方原件，或依 `tools/fetch-us-market.py` 的 expect／date gate 另抓。估值停用格在研究包逐家**逐尺**點名，公開口播不逐家宣告缺資料：`company.status=ready` 只代表這家有部分材料，不代表 PE／PB／PS 三把尺都能畫位置（真資料裡 2317／6274 的 PS、3363 的 PE 就是停用的）；缺一把尺不得拿那把尺說話，也不得因此當整家沒資料。

4. 寫 `cowork/staged/research-pack.md`，附傳導、具名同業排序、驗證期間與反證；留下上次教訓、本次採用、下次驗證。跑 research check。
   週三依 `editorial-method.md` 的產業接棒規範解讀已綁研究：先回收原主線，再說當期證據如何影響判斷及觀察條件。研究包保留原分母、樣本範圍與未驗證部分；廣播稿著重當週判斷，不念工程測試數，也不把探索樣本說成全市場勝率。若 Code 安排由伺服器轉向封裝，交接必須已有本月催化、相對理由、同層受惠者、價格期待及進場／失效條件；Cowork 將理由講清楚，不以月份名稱代替理由，也不由十一月財報回看安排推論伺服器只能十一月買。缺上述依據時回報 Code 修訂上游，不自行換題、不偷改已凍結資料。
5. Code 雙方反證與主筆回覆只落同集 `cowork/review.md`。例行 audience 自行沿 canonical，無額外作者鎖；停止點依 `editorial-method.md`。本機 Claude Code 主筆交完整 staged 與全稿自審，Code 反證平行進行；尚未收到時標待互審，不停止成稿，也不宣稱可錄。重大的新反證若改變開場或主角，主筆重排整章，不逐句拼貼。Cowork 不取得 guard、不寫 staged／review／inbox，只讀回報缺件與狀態。
   **5a. 寫稿前先回看實錄，週三與週五都做。** 跑 `python3 tools/script-vs-delivery.py --latest-before ep<N>`，它選本集之前最近一集「已有逐字稿且有可比稿件」的集號；也可確認檔案後跑 `python3 tools/script-vs-delivery.py <實際集號>`。不以N−1代替查找，不拿未錄稿或歷史replay冒充實錄。把實際比對集號、稿與逐字稿路徑及四項結果（生活開場或直接進盤／跳過候選／自己加的候選／數字對不上）濃縮三到五行寫進本集 `cowork/review.md`，再讀研究包寫稿。第一項只入 review 記錄，不用來預測或決定本集開場（見 `pre-write-transcript-review.md` 第一步表格）。開場一律固定招呼語「大家好，歡迎收聽韭菜之聲，我是奎叔。」再直接進主命題，生活開場留本人臨場決定；不虛構本人生活或反應。缺檔、工具失敗或ASR不可靠只記缺件與原因，繼續寫稿，不升格為錄音blocker。
6. 跑 writing prepare，交同一 staged 目錄的 `broadcast-script.md`、`title-and-description.md`；EP54 起再依方法檔通讀全稿並寫當版 `cowork-self-review`，最後跑 writing check。標題檔用 `## 推薦標題`（`EP.<N>｜` 前綴）及 `## 節目描述`，兩段有正文；描述依 voice profile 的 4–6 行鉤子原則。
   **只改口吻的修訂**：修前保留一份本次原稿，交付前跑 `python3 tools/voice-edit-verify.py <原稿> <修訂稿>`。阿拉伯數字、中文數字、標題結構、event marker任一不符，該版不得以「只改口吻」交付；需要改事實或結構就回整稿研究／自審程序，不能偽稱口吻修訂。原始stdout與exit留同集review；唯一 `cowork-self-review` 必須附 `voice_revision: {baseline_path, baseline_sha256}`，指向同集cowork內的原稿，正式writing check會重跑比較，不只採信文字PASS。數字集合通過仍不能證明公司名稱、正負方向或數字所指對象全未變，最後要通讀兩稿核對語意。
   口播交付前用聽眾視角快讀：專有名詞首次出現，先講「做什麼、解決什麼問題」，再用一句白話說原理；海外公司首次出現要交代掛牌市場、與台股同業的比較用途。正文直接講研究判斷、條件與下一個驗證事件，刪去「所以我不填日期」「不是看誰比較大」等編輯旁白。已有量產的公司／平台與待驗的新產品或擴產項目分開，不能把後者的進度套到整家公司。
   週三交稿再逐項核對可直接念的固定單元：第一段有「大盤週報＋本週族群榜」，第二段有「每週對帳單＋當週主題」，第三段有本人確認的「持倉動作」。族群榜須有當期正式榜的具名強弱代表與判讀，不能只在內部表格或研究包出現；當資料只有個股排行／官方分類分布時，照該口徑講，不包裝成整條族群的績效前三。教學案例不能冒充全市場榜。
   **每週三、週五的交付都包含 Notion 稿件、標題與敘述，不等音檔。** 按下方〈Notion 是每集交付入口〉交 Codex 同步；staged check 通過只代表本機檔完成，未有 Notion 讀回證據就回報「稿件已交、Notion 待同步」，不能省略此項。
7. 僅限週三、且在主筆交付之後：直接請具備原生能力的 Claude session 依 [`wednesday-artifact.md`](wednesday-artifact.md) 建立或更新那一份 Artifact，回填實際 ID／連結、版本／更新時間、Only you 與正文讀回結果；不以 Desktop 對話、GUI／AX、解鎖或目視側欄為前置。此項與稿件各記各的完成狀態——研究／寫稿已是 current 版本而 NOOP 時仍可補完這項；失敗只記 `pending native artifact`，不擋錄音也不冒充完成。Artifact 更新不得回頭取得本機主筆 guard；是否可以 NOOP，依契約的三條件（同一集數與播出日＋全部來源識別＋本輪原生身分／分享／正文讀回相符）判定，**不得只看「本週更新狀態＝complete」**。週五不做。

   整季教材依 [`industry-map-roadmap.md`](industry-map-roadmap.md) 的 25 個週三安排（到 2027-02-24(Wed)），機械欄位以 `data/industry-map-curriculum.json` 為準，兩份由 `tools/check-industry-map-curriculum.mjs` 逐格比對；每週更新當週內容並保留所有未來週，不把 Artifact 縮回單集。當週投影要含該格的估值三把尺（`valuation_focus`／`valuation_scope`／`valuation_gap`）；停用格逐家點名，且**不得寫「利多已反映幾成」**——本專案沒有具名未來共識 EPS。25 週裡有四種沒有 reviewed chain 檔的週次（跨鏈回訪、年末復盤、學員動手課、兩條支線），它們有估值資料但沒有教材，要照實講。價格與持倉追蹤延續原計畫，條件到位才調整；已錄進度仍只認實錄——**只有 `covered` 算教完**（要 published actual transcript 與口播 anchor），`deferred` 記的是未完成的原因，它會擋住後面的課綱格，也不會讓整季變成 COMPLETE。整週停播目前會停下並列出缺課，**尚無自動順延機制**；屆時須先處理課次與日期的重排，僅改 `revisit_of` 無法解開，也不可補造已講紀錄。

```bash
node tools/run-cowork-handoff.mjs --episode ep<N> --phase research --mode check
node tools/run-cowork-handoff.mjs --episode ep<N> --phase writing --mode prepare
node tools/run-cowork-handoff.mjs --episode ep<N> --phase writing --mode check
```

writing prepare 不抓市場原料，只驗研究與來源再綁 writing brief。EP55起，週三／週五均自動執行步驟5a的唯讀稿錄比對，印出 `COWORK_TRANSCRIPT_REVIEW_READY` 或 `GAP`；本機主筆讀實際結果、寫三到五行摘要與採用理由，程式不代寫個人反應。來源或 staged 研究改了就重綁；已完成的同一 current 版本重跑只驗，不重寫研究與稿件。兩型都須核對 Notion 交付回執是否對應目前稿件與標題來源；缺件交 Codex 補同步。週三 Artifact 另走步驟7後置 lane，不再與主筆 guard 綁在一起；週五不做 Artifact。例行 writing 無人工 audience 前置，仍不代替實質互審。

**週五事件檔（EP54 起）：研究產出 → Code 升格 → writing。** 自 2026-09-18 起由本機 Claude Code 主筆在 research 階段把事件裁決交成同一 staged 目錄的 `event-review-verdicts.json`（`friday-event-review/v3`）與 `event-forward-register.json`（`friday-event-forward/v1`）；Cowork 不寫這兩檔，只讀回報狀態。內容規則與 `tools/check-friday-events.mjs` 相同（source_register 綁上一個 published Friday 的 register path＋SHA、prior_view／date／linked_call_id exact 沿用、雙證來源與日期），只是這時還沒有口播 marker 可對。writing prepare 會在綁 brief 之前跑 `tools/promote-friday-events.mjs`：兩檔一起通過才整對 exact bytes 升格到 `ep<N>/` canonical；缺件、只交一半、來源 SHA 漂移或內容不過驗都 BLOCK 且不憑空生成；已有合法 canonical（含 root 手寫）直接沿用，內容不同不覆寫、已錄／已發布集不動。同版重跑是 no-op。這不是新的人工關卡：口播對齊仍在原本 recording-ready 的 check-friday-events 驗，主筆不寫 canonical。

## Notion 是每集交付入口

2026-09-09(Wed) 使用者明示：**稿件、標題與敘述都要放 Notion**。EP53 起每週三／週五均適用，取代舊文件「主持人臨時要求才同步錄前稿」的安排；錄後仍依真實音檔校正同集頁面。當輪已綁的 `episode-workflow.md` 等原料保留，不為這項交付規則重綁整包。

- **本機 Claude Code 交內容，Codex 操作 Notion。** 沿用本機 `notion` MCP 直連紀律，Claude／Cowork 不代讀寫 Notion、不取憑證。主筆交付後在同集 review 留同步需求與目前兩份來源，Codex 驗內容後同步；尚無回執時保留「Notion 待同步」。既有同版本 NOOP 也要檢查此項，不能只回本機連結。
- **同一集只用同一頁。** 位置沿用 Notion「主題與內容」資料庫 `2f241c31-5276-80b9-aacb-dec0a438b0a8`。Codex 先讀同集 review 的已驗頁 ID，或 live 搜尋確認；確定沒有才建立。頁名用推薦標題，正文依序放節目描述、分隔線、完整三段口播稿；內部備查另收，不混進上架描述。不另建只有標題的頁面。
- **同步前後都讀回。** 先核對 exact 頁名、集數與現有 blocks，窄改本輪負責的區塊；保留作者手改及未知區塊。更新前比對上次回執的頁名／區塊內容，出現外部改動就保留並列出差異，不能拿剛讀回的現況當成「未被改過」的證明。完成後重新 fetch，核對全文、順序、區塊數與唯一性。
- **2026-09-12(Sat) 本人裁示：Notion 保持閱讀版。** 每集「整理註記」欄不填製作／審核紀錄；ASR 疑點表、稿錄回看、SHA、驗收與同步回執只留本機同集檔案／review，不寫進 Notion 正文或其他摺疊區。錄後逐字稿只加短影音標題、時間起訖及結束標記；不另放「辨識疑點與核對紀錄」「短影音標題與貼文」區，也不附前3秒字卡、主角／答案／收尾評語或內部剪輯刪除線。原話與時間碼保留，辨識不清仍可在該字句最小標示，不把未核對數字冒稱已確認。標題敘述、原稿與作者手改保留；社群貼文、剪輯說明與本機標註版仍可另存供後製使用。同步操作者從本機版本投影閱讀版，不能把內部 renderer 的整份輸出直接貼上；驗收核對全文順序與成對短影音標記，並確認沒有上述整理區塊及欄位內容。此條向後適用所有集數，不代表歷史每頁已批次清理。
- **回執只記同集 `cowork/review.md`。** Codex 寫入實際 Notion URL／page ID、兩份來源 SHA、讀回時間、受管理 block IDs 與內容識別、同步狀態。Cowork 收到回執才回報「Notion 已同步」；來源改版即需再次同步。同一頁保留既有修訂，不重建新頁。
- **可見與可錄分開。** 使用者要求先看時可同步已審 staged 工作稿，Notion 狀態標「草稿」及尚待的錄前驗收；`recording-ready` 通過才可標可錄。Notion 同步本身不更動 canonical、已凍結 raw、registry、持倉或已錄進度，不等於公開發布。

### EP55 起的 Code 錄前交付 consumer

`tools/run-podcast-delivery-job.mjs` 接在上述既有十分鐘觸發器。本機 author runner 必須已驗當版為 `SELF_REVIEWED_DRAFT`，Code 才短暫取得同一個 writer guard 核對版本；BUSY 等下一次，不搶鎖。模型只讀互審期間釋鎖，只寫 Code 工作目錄；不再等待 Cowork 18:30 修稿。採用／回填 review／Notion 前再取鎖並重驗當版。Claude Code 第二讀、Codex 跨模型反證與 Codex 互讀整合只處理當版；需改內容時由本機主筆整合並重簽，不在後面偷偷拼稿。Cowork 只讀回報，不是修稿者。

兩方接受後，程式將staged稿件／標題／研究exact bytes接到canonical，僅補缺少的Code支持檔。既存canonical、已綁原料或本人手改有衝突就保留原件並報待修；不touch檔案假造研究時序。原 `check-recording-ready.mjs` 真正通過後才同步Notion。圖卡不列入這條錄前gate。每集最多兩輪付費互審；同版Notion故障只重驗與續同步，不重做研究或重叫模型。

**2026-09-17 重試與回饋修正：** 任一方明確退稿後，`WRITING_REVIEW_REQUIRED` 加 `awaiting_revision:true`；相同來源與自審指紋後續輪詢只等待，不重叫模型。現在由本機主筆依具體反證整合、重簽後，由既有 checker 核對新版；上限仍是每集兩輪，不隨改版重置。額度用完時 `next_action` 與同集 review 明寫交 Code 檢查，不自動擴大費用。模型／傳輸失敗仍以原本兩輪上限重試。原始反證存 `data/delivery-jobs/ep<N>/latest.json` 的 `error`／`review_issues` 及當輪 reviewer 原件；寫進 review 的 Code 回饋反引號編碼為 HTML entity，避免自審解析器將 self-review 範例當成新的機械契約，每行另加引用前綴供人閱讀。延後釋鎖的回饋也走相同規則。

**本人已錄完、音檔尚未交付：** Code 收到本人直接確認後，可留 `ep<N>/cowork/recording-completed.json`（`host-recording-completed/v1`，集號、播出日、原話與實際觀測時間）。這是可信工作區的停止訊號，不是音檔 binding、身分認證或稿件 SHA 驗收；Cowork 不自行建立、修改或移除。當日 status 回 `RECORDED_PROTECTED`，錄前 delivery 不再採用稿件；聲明壞掉回 `RECORDING_STATE_BLOCKED`，保留原件交 Code 檢查。日期不符仍回 `SKIPPED`／`NOT_DUE`，同樣不執行錄前交付。research／writing prepare 的 writer 入口和各步驟前也會因任一錄音聲明或 binding 存在而停止；唯讀 check 可保留診斷。此保護不禁止工具外的人工編輯、不代稱全檔不可變；收到音檔才接既有錄後流程。已錄 EP55 的歷史退稿／驗收缺件不倒填成功。

這條新流程的實際順序是**本機 Claude Code 研究與成稿 → Codex 跨模型反證＋Claude 第二讀 → Code 錄前交付**。Code 本輪後補支持檔，不冒充寫稿前的研究。EP55+錄前驗收讀交付收據的`post-writing-mutual-review`：核對當版來源／自審內容指紋、完整採用集合、反證與第二讀原文及實際執行順序；搬檔產生的mtime不能代替這些證據。壞收據直接擋下，不能退回舊mtime檢查蒙混；字數、口吻、段落、行情、事件、週三固定單元等原有檢查仍全部執行。沒有新consumer收據的既有編輯路徑保留原規則，EP54及更早不追改。多模型與程式只能證明版本與程序一致；內容好不好仍由實際讀稿反證，不能用兩個名字或自評分數保證品質。

進度與崩潰續接存 `data/delivery-jobs/ep<N>/latest.json`，不是暫存；Notion回執仍在同集review引用該檔的受管理block IDs、來源SHA與讀回時間。Notion操作者是Code程式，直接啟動本機設定的`notion` stdio MCP，不把憑證或Notion工作交給Claude。先查是否已有同集頁、讀exact頁與blocks，成功後再讀回全文及順序；網路中断可按已知前綴續接。已存在但無本機歸屬回執的頁、本人手改、已交版本又改稿，保留原件並交Code核對，不能建立第二頁或自動覆蓋。`--check`只讀工作狀態，不能當Notion現場讀回。程式測試與手動空跑不等於2026-09-16實際無人值守成功；A 裁決檔綁定依 R042 提前接入 EP55 起兩集型兩階段；C 熟研究包仍等那輪證據後才實作。

## Code 雙方接什麼

Codex＋Claude Code 擁有上游規劃責任：研究產業機會、互審課程月份理由、安排每週三主題並完成研究交接；不能只等 Cowork 成稿再反證。沿既有課綱、研究 memo、`editorial-debate.md`／`editorial-thesis.md` 保存安排与採用理由，不新增平行課表。交接後雙方各讀原件做稿件反證，互讀與採用結論集中同集 review；Cowork 回報上游問題時由 Code 接回處理。內容驗收後接 audience、research／rundown／draft，跑原 recording-ready。Cowork 不能直接改 canonical draft、title、calls、持倉或成績；Codex 驗收後接正式檔，主持人錄音決定實際口述。

圖卡數字可先做，共用判斷承接同一採用 thesis；三系列仍按原窗口與固定版型。標題、圖卡待修不擋錄音，音檔與稿不同時再校正文案。持倉只承接已綁 `holdings-source.md` 中本人確認的事實，研究 memo／同業名單不能新增成交。產業地圖只有 published actual transcript 與 anchor 才能 finalize；教材順序不能當買點。

**流程覆核的讀取範圍：** Code 派覆核任務時，要求依本檔「每階段讀序」將 research／writing 兩條完整走完，涵蓋 brief 綁定的方法、口吻校準原件與完整裁決紀錄，以及 `voice-profile-奎叔.md`、`audience-and-tone.md` 等其餘已綁方法來源，並檢查 `tools/build-cowork-brief.mjs` 的實際注入文案。以當版 `required_inputs` 為清單逐份核對，尚無新集 brief 時查 builder 的綁定宣告；不得把固定五份檔名當成完整覆核範圍。索引轉述、原規範、注入文案與 gate 有矛盾時交 Code 修正，不更改原生排程或已凍結 brief。

**Code 核心回歸入口（2026-09-15）：** 修改研究交接、稿件驗收或結算接線後，在 self-media 根目錄跑 `npm run test:podcast-runtime`。固定清單維護於該 repo 的 `package.json`，包含 `compute-verdicts.test.mjs` 與 brief／交接／staged／交付檢查；不再靠每輪手挑163或242項。完整 `npm test` 原本也涵蓋這些測試，核心回歸是較小的固定集合，不能冒稱全套或自然排程成功。fixture 另以 Node ESM parser 檢查全部靜態 import／re-export 的傳遞依賴，漏 transport 或 threshold 會有具名負例；不以 skip 或放寬斷言處理缺件。此為 Code 測試作業，不加進 Cowork 寫稿排程。

**R042 完整裁決讀序：** 2026-09-14 本人裁示 A 先做；EP55 起在原九份補綁原件之外，新增 `decisions/owner-rulings.jsonl` 為 `owner_rulings`。research／writing 都在讀詞庫及其餘方法規範前讀此已驗原件。只有 `owner_words_verbatim: true` 且沒有 `source_type` 才能引用為本人原話；無 `source_type` 的 false 是所選選項，有 `source_type` 的是推定、更正或協作提案，不得引用為本人裁決。沿後續 `supersedes` 查更正，不回寫舊行，也不因舊行仍標 current 而忽略更正。本人裁決在適用範圍內優先於舊規範轉述，但不能放寬資料誠實、來源驗證及未授權寫入；有衝突在同集 review 留裁決 ID 與採用理由。SHA 變動須重建下一輪 brief，不在消費中改原件；C 維持原排期。

## 每週學習怎麼留下

**2026-09-13(Sun) R036 編輯歸屬：** `voice-lexicon-奎叔.md`、`pre-write-transcript-review.md`、`tools/script-vs-delivery.py`、`tools/voice-edit-verify.py` 與 `tools/voice-lexicon-attribution.py` 由 Cowork 維護。Codex／Claude Code 只提反證與修訂工單，不直接編輯這五份檔案；綁定、測試、gate 與錄後接線由 Code 維護。工具缺陷交 Cowork 修正後，由 Code 重跑驗收。

**2026-09-14(Mon) 本人單次例外授權：** 本輪由 Claude Code 窄修 `script-vs-delivery.py` 的 `paras()` 長串與短尾斷句缺陷，Codex 獨立驗收；不擴大到其他口吻工具或詞庫，修畢維護歸屬仍按 R036。工具 SHA 改變後，以同版工具重算累積時序再比较，不把算法造成的段數改變當成寫稿進步。詳見 [本輪互審及修正狀態](review/long-term-memory-2026-09-14.md)。

**最終版本責任適用雙方：** 任何改動使 script SHA 改變，舊自審即失效；最後改稿者須對最後交付版重新審核、重簽，不得沿用舊 SHA 的通過紀錄。已錄 EP54 保留原件與 drift 紀錄，不倒填歷史。

**本人新目標：** 觀察固定 `cover < 0.35` 的「本人自己加的段數／實錄千中文字」是否下降，不再以提高稿件口吻密度作成效目標。比較必須使用同版工具、相同語料篩選與分母；EP55 收到實際音檔並產逐字稿後才回報，不在寫稿完成時代算。

當前待 Cowork 處理的工具反證與裁決歸屬更正見 [`review/voice-memory-cowork-followup-2026-09-14.md`](review/voice-memory-cowork-followup-2026-09-14.md)。候選時序以 `cleaned_metrics` 為比較依據，外層 raw 欄位只供重現舊 CLI；勿混用兩版分母或名次。

**2026-09-14(Mon) 錄後詞彙歸屬：** `tools/build-transcript.mjs` 每次寫出 `ep<N>-逐字稿.md` 後，自動跑 `tools/voice-lexicon-candidates.py ep<N>`，只產 `data/voice-lexicon-candidates/ep<N>.json`。既有逐字稿補跑用同一 Python 命令，不重轉音檔。`--check` 只計算不寫。結果含截至本集的成對語料來源 SHA／bytes、監測詞的稿／錄次數與例句、達標候選、未達標理由，以及累積段數時序。訪談未分講者、上架音檔未分廣告、錄音 binding 顯示稿已變動者不進歸屬；缺稿留 GAP，其他執行錯誤明報，不阻斷已完成逐字稿或錄音。

候選門檻：稿出現至少三個不同集數且實錄零次；或成對語料稿零次且自發至少三集。**只產候選，不自動寫詞庫、不自動新增 error 禁詞。** 本人明定可用的詞不能由統計翻成禁用。Cowork 回看最新已有實錄時，也讀該集候選檔的相關例句與趨勢，在同集 review 留採用／拒絕理由；缺候選只記缺件，不為寫稿重跑原始研究。核可後由 Cowork 維護根詞庫，仍須排除 ASR、漏錄、引用別人與舊稿版本的影響；已有本人裁決者不重開選單。原檔不可靠時不核准。

時序同時保留既有下四分位候選、固定 `cover < 0.35` 的段數、每千中文字比率與平均覆蓋率。下四分位不能當跨集進步 KPI，段数是句讀切分而非語意段；資料不證明因果，也不把本人有價值的臨場補充當錯誤。觀測限監測詞與可比語料，不宣稱自動學會全詞庫；新發現詞可用 `--terms-file` 明示加入觀察，入庫仍人工核可。候選檔是可變編輯回饋，不插入本輪已凍結 brief，不改既有研究 prepare/check。

**2026-10-03(Sat) 前集逐字稿權威（D-v2 第 4 項）：** `build-transcript.mjs` 寫出 `ep<N>/transcript-receipt.json`，`review_status` 一律為 `asr_draft`。逐字稿 lane 的產出方在同一 lane、Notion 同步前跑 `node tools/select-prior-transcript.mjs ep<N> --list`，列出候選 path／SHA／bytes／provenance／review_status，交由非產出方檢視 exact bytes 與來源 receipt，再以 `--path --sha256 --reason --by` 明文選定，`--by` 填實際選擇者，作為下一集的前集實錄。週五集的這份選定同時是下一個週五 brief 的 `parent_friday_transcript`（上週五開獎實錄），所以週五逐字稿有候選卻沒選定，下一個週五的 research 一樣停止；研究凍結後寫稿沿用研究那一筆，不補挑。EP61 起 research brief 沒有選定就停止並印出候選與上述指令；選用 `asr_draft`／`unknown` 合法，不表示已人工聽校；`human_reviewed` 須另附含 `TRANSCRIPT_SHA256=<同一 sha>` 的審閱證據。選定後讀回 authority generation／selected path／SHA／bytes／review_status，核對選擇收據，再讓下一集 research 凍結該份來源；writing 沿凍結 bytes 消費，不隨新 ASR 改換。選擇收據已寫出、pointer 未建立時，以同一指令重跑；僅在原選定來源及審閱證據仍通過 exact-byte 驗證時補完，驗不過保持 pointer 不動並回報。已選定後若要換，rebind 尚未實作，停止並另提 rebind，不手改 pointer、不刪收據。權威選擇失敗須明報，不得把它說成下一集已可消費。

EP55 起，research prepare 在既有入口自動產製 `cowork/shared-research.json`，research／writing 兩階段都實際綁定 `shared_research` 的 path／SHA／bytes；後續 check 只讀該集副本，不回頭讀 latest、不要求 Cowork 取得掛載外的看板原件。這份共用研究由產業地圖的具名公司／主張、看板具核對日與來源的公司分類、投資方法教訓分類及選股結果報告中的所有案例機械投影；各筆有原研究日、可用日、來源與狀態，歷史資料不稱為當期行情。今天重新整理的檔案不能倒填成過去已知；需要回放就讀當時凍結版本。原件不改，EP54 與歷史 replay 不追綁。

研究先按本集公司與問題讀相關記憶，檢查原理由、當期新增證據及反例，再形成新判斷。`source-verified` 只複述原研究標籤，不代表本次重新查證；`open` 教訓與歷史排除案例不能變成正式規則或新勝率。將採用的 record ID／版本 SHA、本集如何使用、未採用理由與下一驗證點，留在既有研究包與同集 review；原 `cowork-self-review.lessons` 照用，不新增作者鎖。Code 檢討確認後仍追加原 error ledger，下一輪 producer 自動收取，不能讓模型自行修改舊主張。看板透過既有私有 research store 讀同版本投影；發布失敗另外記 `data/shared-research/publish-receipt.json`，不拖住已備妥的錄音原料，也不把本機生成稱為線上已讀。

同次 prepare 也重建課程的資料包與備查來源，沿用同一版本；課程原估值日期、教學選股與買賣条件不會因此自動更新。缺失或損毀的研究來源單獨列 gaps，其他可用研究照交；已凍結副本若損毀則停止使用該份，不偷換最新版。私人持倉與原 error ledger 的自由文字不跨產品轉送，不能把報酬輸贏或私人交易塞進通用知識。

跨機發布走既有 SSH 的 `publish-shared-research.mjs --vm`，由 VM 現行 API 的環境載入私有 research store，憑證不搬到 Mac。`data/shared-research/publication-authorization.json` 控制這份研究投影的外送；本人於 2026-09-13 明確核准共用研究投影與程式送至自己的 `34.80.207.76` VM，因此已啟用。授權不涵蓋私人持倉、音檔或憑證。未授權時仍只留 `AWAITING_UPLOAD_AUTHORIZATION`，本集本機原料照常產製；授權與正式發布成功分開判定，後者須有同 SHA 的遠端寫入及讀回回執。

方法只維護在 `editorial-method.md`。原 calls 與窗口不改，程式結算後由本機 Claude Code 主筆解釋、Code 雙方驗反例；正式採用教訓由 Codex 去重追加 `review/error-ledger.jsonl`。EP54 起 brief 明示前一已發布集的 review 位置，主筆讀最近自審與下一驗法，取用身份與原句留本集 review；Cowork 只讀回報缺件，不是內容主筆。這份可變編輯回饋不綁進凍結 raw，避免前集追加交付回執讓下集卡死。普通編輯改善可自主試用，不等人每集轉貼；仍須用本集原句與後續實錄驗證，不能拿前集 review 當行情或交易證據。完整結果／分母看結算與 `selection-validation-report`，錯誤帳不是勝率表。

`review-error-ledger.mjs` 只是提醒工具，沒有補帳／reconcile 功能，跑過不代表新教訓已登錄。流程教訓不計投資失準；Q1 絕對報酬不偽填 `benchmark_adj:true`。Friday EP54 起由同一 prepare 產 selection-validation。策略改動仍守原四週檢討、新 policy 向後生效。

## Scheduled 固定任務指令

保存的舊 prompt 透過「先完整讀 current 本檔」承接週三／週五改由本機 CLI 的裁定。生效兩種 slot 的 Cowork 不啟動寫稿、不取得 guard，改讀本機主筆回執並回報。下列引文是舊設定紀錄，不代表已修改遠端任務。自然排程完成須有下一輪真實收據。

正式任務為 `韭菜之聲｜週三週五研究與寫稿`（`trig_01MdbaS6jd2FfFLD9NXCPvp5`），已綁定上述本機資料夾，使用 Opus 5。台北週三／週五 **16:30 開始、18:30 補跑**，UTC cron 為 `30 8,10 * * 3,5`。維護這一個任務，現有每日盤中／盤後任務不動。每次是全新 session，任務已保存完整指令，核心如下：

> 每次先完整讀 current `cowork-workflow.md` 與 `editorial-method.md`；核對日期與 registry、鎖定本輪 exact 集號。週三／週五由本機 author runner 取得 guard、以已驗 brief 自主研究、整稿、標題敘述與全稿自審，依既有 check 續作到 `SELF_REVIEWED_DRAFT` 或明確外部缺件；Cowork 只讀回報，不取寫入鎖。Code 反證平行，主筆整合結構修訂；當版無新反證才 NOOP。週三 Artifact 是獨立後置 lane，Notion 與學習紀錄仍依 current 契約，個別回報完成範圍。

⚠️ 上面保存指令靠開頭的「先讀 `cowork-workflow.md`」承接週三 Artifact 後置 lane。2026-09-07(Mon) 已依使用者要求，由 Claude 原生 CLI 建立 Artifact 並用原生工具讀回正文；固定身分與回執見 [`wednesday-artifact.md`](wednesday-artifact.md)。Artifact 的排程更新與主筆 runner 分開驗證；Artifact 暫時不可用時只記 pending，不以 HTML 冒充，也不阻擋腳本、圖卡或錄音。

Artifact 需要原生工具時，使用真實 TTY 執行 `bash scripts/launch-claude.sh --local --interactive <brief檔>`（workspace 根目錄），請 Claude 更新契約中的同一原生連結。一般 `--print` 屬 SDK 模式，Artifacts 預設關閉；該模式缺工具不表示 Claude 無法建立。無需把 Artifact 能力當作主筆 runner 的前置條件，也無需 Desktop 對話或 GUI。 [官方 CLI Artifacts 說明](https://code.claude.com/docs/en/artifacts)。

本機讀取能力以 Desktop 建立時的 folder／device 授權與讀回為準；遠端模式不能假設讀到 Mac。建立後須讀回任務與時間／資料夾，再驗真實任務交付，本機 tests PASS 不算 Scheduled 成功。[官方排程說明](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)。

**2026-09-10 實測：** 同一正式任務仍綁本機 podcast 資料夾，原生介面明示 Requires this computer；Mac 與 Desktop 必須可用。原生 API 改 prompt 回 needs_device_approval，改由 Desktop 的 View scheduled task → Edit 僅更新 Instructions，Save 後已全文比對，Cowork 另以原生工具獨立讀回。相同任務的 Run now 冷啟動已讀 current 契約並正確走非錄音日 SKIP；這不是週五完整交稿驗收。各 session 提供的 Projects／Artifacts／memory／connectors 不同，不能由某模式缺工具推論整個帳號做不到，也不能由設定 connected 推論已完成操作。現況、官方來源、保存讀回与真事件待驗項集中 [錄後自主協作稽核](review/cowork-autonomy-2026-09-09.md)。

既有集接續只由操作者明示 `--resume-recording`，保留原 run 與真實驗收時間。EP52 pilot 已於原 review 封存；版本前進後不重跑舊 brief 的 current 驗收、不倒填日期或 receipt。

### 用舊交易日實跑除錯

使用者要求歷史重播時，先在 `.tmp/friday-replay-<id>/docs/self-media/podcast` 放實體 tools 與必要原件；不複製音檔、不改正式 registry／預測／持倉。行情依歷史交易日重抓，`replay-receipt.json` 釘住原 preclose 與真正重抓的 postclose SHA、bytes、真實取得時間。這是流程驗證，不能當成事前選股回測。

只在該隔離 root，用明確 `--episode ep<N>` 加 `--replay` 跑原 handoff 的 research prepare/check、writing prepare/check；guard acquire 同樣加 `--replay`，release 仍只認本輪 exact episode＋token。禁止 `auto` 選錯集、禁止與 `--resume-recording` 混用；正式 root 不能使用 replay，隔離 root 遺漏旗標會擋下。只讀 brief/staged checker 依已驗隔離回執重建模式，不必另加旗標。

研究資料分清交易日、發布日與取得日：滾動 RSS 過濾後零篇會列 gap，由 Cowork 查當時可驗的原文；重抓的法人修訂、後來新增的法說簡報不可偽裝成當時已知。兩週個股原料由 prepare 自動補 cache 再投影，不靠先前人工跑過。實跑產出和雙方反證放同一隔離 root，正式排程與正式交付不受這次重播影響。

## 目前驗收：2026-09-09(Wed)

- 15:01:02 排程啟動（run_id `20260909T070102Z-62412`）：`collect-editorial-intake` 內兩市配對失敗（「2026-09-09 上市有資料但上櫃沒有」，TPEx highlight 回查無資料）→ 15:01:44 BLOCKED，phase=`editorial-intake-postclose-collect`，exit 1；未產 postclose delta、market-pack、brief。
- 16:34–16:37 Cowork Scheduled（名目 16:30）取得 guard、讀回 brief 缺件，只在 `ep53/cowork/review.md` 留缺件，未產 staged、未在 VM 補料。
- 16:57:50 以未修改的已安裝 trigger（同 LaunchAgent label）重跑（run_id `20260909T085750Z-12759`）：分類 `first-delivery reason=witness-checker-exit-1` → 原料齊 → 16:59:32 witness `RECORDING_DATA_READY_RELEASE_BLOCKED`（recording_lane_exit_code=3）→ 17:02:01 `COWORK_BRIEF_PASS ep53 inputs=107`、receipt `RESEARCH_INPUT_READY`。原料 1m43s、交接 2m29s、全程 4m11s，足以落在 16:00→16:30 或 17:30→18:30 的窗內。今天的 18:30 Cowork 直接讀這份 17:02 的 brief。
- 17:46 Codex 讀完 Claude Round2 GO 後安裝同一 LaunchAgent，source／installed plist SHA 完全一致，`npm run check:post-close-scheduler` PASS；`launchctl print` 真讀回八格（包含週三 15:01／16:00／17:30），未動其他 service。17:46:59 人工 kickstart 讀回 `RETRY_NOOP`，research 107 inputs check PASS，未重抓或覆寫原件，service idle、last exit 0。
- 驗收：`tools/post-close-trigger.test.mjs` 新增同一 fixture 連跑三輪的程序測試（15:01 BLOCKED → 16:00 first-delivery 交付 → 17:30 delivered 只重驗：collector／prepare 若被叫到會覆寫 bytes，bytes 不變才算沒被叫到）、15:01 與 16:00 連續 BLOCKED 後 17:30 仍重收、producer lock 被外部持有時 exit 75 且零副作用、plist 以 python plistlib 真解析（八格、每格只有 Weekday/Hour/Minute、補跑格都在對應 Cowork 時段前）。真 `check-post-close-witness.mjs` 對 trigger 實際寫出的 BLOCKED／RDRRB bytes 分別裁決拒絕／通過。`tools/check-post-close-scheduler.test.mjs` 同步改為八格並拒絕舊六格。
- 17:12 真 Cowork 手動執行重現週三掛載外 canonical 缺檔；修正 producer／consumer 界線後，同一 Cowork 對話於 17:39 接續，17:46:47 實際產出 staged research。相關五套 199 tests、排程／trigger／OS lock 三套 68 tests 均由 Codex 獨立通過；原 107 份輸入不變。
- 18:15:28 Cowork 完成最後三處修正及 writing 重綁；Codex 最終獨立讀回 research／writing check 均 PASS。研究包、廣播稿、標題敘述三檔已經 Codex 與真 Claude Code 反證並由 Cowork 採納；持倉依新增的[本人確認](ep53/owner-confirmation-2026-09-09.md)寫成本週零買賣、南電一股觀察，不改原凍結原料。原生 Artifact 同 ID 已更新、25 週保留，來源 SHA 實算吻合；Cowork 最後一輪 guard 正常釋放。此為 staged 交付完成，未把 EP53 標成已錄。
- 待驗／待補：新增週三 16:00／17:30 首次自然定時實跑（最早 2026-09-16(Wed)），以及 Code 正式接稿的驗收入口。現行工具會把直接採用 canonical／刷新 series state 判為凍結來源漂移，錄前 gate 也仍缺正式檔案；尚未宣稱整條錄製發布流程完成。人工 kickstart、手動 Run now、自然 Scheduled 分開記，不以本地測試代替無人值守驗證。詳見 [本次原因與恢復紀錄](review/postclose-cowork-recovery-2026-09-09.md)。

## 前次驗收：2026-09-08(Tue)

- 程式端：Mac LaunchAgent 已安裝並讀回六個時段，新增週二20:30補跑。2026-09-08(Tue) 18:30 原排程已完成 preclose；21:51 手動觸發更新後的系統工作，對帳單重驗與 preclose 重驗皆成功、exit0。今天EP53圖卡已由真CLI產出，也驗過缺圖補件。首次自然定時出卡仍待下個週二觀測；詳見[本次自動出圖驗收](review/weekly-scorecard-automation-2026-09-08.md)。
- 課綱端：25週排程與新支線已接入實際consumer；EP53 pending state已刷新，`--status`為W01先進封裝1/3、prepared。研究名單讀回十檔台股加AMKR海外參照，未新增任何成交。根 agent 獨立跑課綱／供料六組188測試全過；正式錄音日市場、動能、觀點與稿件仍待2026-09-09(Wed)供應，原生Artifact的新課綱投影仍待下次更新。
- 驗證：週五歷史實跑修正後，十個相關測試檔 **293／293** 通過，含 writer guard 26 個與 trigger 56 個；另有先前16個真程序同時搶寫、只有一個取得的證據。涵蓋來源漂移、冷快取補抓、晚揭露持倉排除、歷史 replay 隔離與 symlink 拒絕。RSS 原件連通／快取可驗，歷史窗零合格文章會列 gap，不能冒充 EP53 正式截點資料。112 個受保護的既有交付／數據檔 SHA 全數不變。
- 集數：EP52 已依官方上架證據標為 published，EP53 是 2026-09-09(Wed)，產業地圖下一站為先進封裝。EP52 上架音檔已轉出待校逐字稿；含片頭廣告，與錄音母帶區分，尚不作逐字／持倉事實的完整驗收。
- Cowork 端：EP52 pilot 互審已收尾；正式 Scheduled 已啟用，Desktop 與 Cowork 雙方讀回 `FOLDERS_STATE_PRESENT`、exact podcast 路徑、UTC cron 與本機授權。2026-09-07(Mon) 14:47 從 UI 手動啟動一次，Codex 讀回實際任務對話：成功讀取本機 registry，辨識 EP53 錄音日為 2026-09-09(Wed)，走非錄音日跳過，未取 guard、未產 review／staged。當時EP53只有 `holdings-source.md`；目前另有preclose與對帳單，但未生成錄音日的Cowork研究brief。完整 task／run 讀回集中於 `ep52/cowork/review.md`。
- 歷史實跑：已重抓 2026-09-04(Fri) 原料，交真正的 Desktop Cowork 產出隔離研究包、廣播稿、標題敘述；Codex 與 Claude Code 的內容反證有實際回覆和修稿，research／writing check 已獨立讀回通過。另實驗出掛載拒絕 unlink，修正後已在 Cowork 成功 release→reacquire。修後最後交付／guard 收尾與證據集中 [週五真資料重播驗收](review/friday-replay-2026-09-04.md)。這是人工歷史流程演練，不改 EP52 原交付，不當選股事前回測或可直接錄音的新一集。
- 下次：名目 2026-09-09(Wed) 16:30；平台先前讀回顯示16:33，屬排程偏移。需要本機的任務執行時 Mac 與 Claude Desktop 須可用；**正式排程無人介入的 EP53 完整交付仍待當日驗證**，不把這次手動歷史實跑當成週三已交稿。
