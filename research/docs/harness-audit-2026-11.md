# 研究層 harness 體檢（2026 年 11 月）

**總結判定：混合，以程式過濾與人工單線修正為主；有局部跨任務沿用教訓的證據，但沒有證明已形成 Harness² 式的持續優化。** 本人目前不用修改系統；這份報告供下一階段與產業地圖體檢一起討論，未提出解法或設計。

Harness 是模型外圍的規則、工具與執行流程。這裡把「擋下壞結果」「把意見交回修改」「改進規則並在下一個任務真正使用」分開判定，不以審查輪數或綠燈數量代替學習證據。

## 查核基準與證據界線

- 查核日：2026-11-12（星期四）。工作樹為 `task/2-harness`；基底 `research/entry-20261112`，完整 SHA（Git 固定版本識別碼）為 `e19beee99efcd5a7dbd5ddfa7696e56481a9fb1e`。本報告是本任務唯一的版控新增檔案。
- 共用環境檢查本輪回 `PASS`，revision 131；physical cwd 是指定 Herdr 工作樹，host 是開發機 `jcv-code-dev`。沒有操作測試機或正式機。
- 尺規完整讀自 `/home/chenkuichen/app/.tmp/harness-audit/rubric.md` 與同目錄 `harness2-README.md`。SHA-256 分別為 `239b571c18be68c92b6e051b46ec410e4b64e4c844ba3e75137f29ab31d713c9`、`17639ac4194bb5c042cbf645430a772ae9be81baee95ab41eaea73cafa138f23`。只採它們的比較框架，未驗證或援引 benchmark 成效數字，未執行模型批次。
- 研究正本與現在的路由以 `RESEARCH.md:3-7,40-54` 為準。`PLAYBOOK.md` 裡的 Qwen／GLM 分工是歷史流程描述，不能據此重新啟用；`RESEARCH.md:54` 已明文要求依目前 Herdr 與本人最新裁示。
- 九月波段資料從 [PR #49](https://github.com/qw2811569/jcv-self-media/pull/49) 的固定 head `bffac700dd117060362a6b12e748b5fec018428c` 以 `git show` 讀取，沒有切換或改寫工作樹。本輪 `gh pr view` 回報它已 `MERGED`，其 `test`、`forecast-registry` checks 為 `SUCCESS`；這只證明收件檢查，不是今天的研究結論重驗。
- 先查 `codebase-memory` 索引；現存 `app8-research-validators` 只覆蓋研究 Python 子目錄，generation（索引世代）為 2026-11-11（星期三）20:05:14 UTC。已查 17 個引用路徑的 coverage；索引不能涵蓋整個工作樹、全域 skills 或 PR #49。所有實質判定另讀原始檔；沒有把「圖上沒有 caller」當成沒人呼叫。
- 本工作樹沒有 repo 內 `AGENTS.md`／`CLAUDE.md`；已查隱藏目錄。全域兩份同名規則沒有直接的研究關鍵字命中，任務提供的 Global AGENTS.md 則適用。本報告不把目前缺少文件推論成歷史上從未存在。

下文路徑縮寫只是方便查證，不是新的權威：

| 縮寫 | 完整路徑／版本 |
| --- | --- |
| P | `research/PLAYBOOK.md`，上述基底版本 |
| R | `research/scripts/research/`，上述基底版本 |
| W | `stock-reports/2026-09-15-wave-candidates/`，[固定 PR #49 版本目錄](https://github.com/qw2811569/jcv-self-media/tree/bffac700dd117060362a6b12e748b5fec018428c/stock-reports/2026-09-15-wave-candidates) |
| E | `W/corpus/market-wide/q4-selection-20260917/proof-extension/`，[同一固定版本目錄](https://github.com/qw2811569/jcv-self-media/tree/bffac700dd117060362a6b12e748b5fec018428c/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension) |
| G | `~/.claude/skills/synced/34cab20b-eeaf-4f9a-827d-699a2f3ab817_20202fbd-c72c-4f6b-b90c-26f76c95f4ea/`，本輪唯讀快照 |

## 一、流程地圖

```mermaid
flowchart TD
  A[本人需求與既有研究] --> B[入口 skill：分類個股或族群、讀 PLAYBOOK]
  B --> C[Phase 0：範圍、coverage、entity map]
  C --> D[Phase 1–2：產業原件與公司四件套]
  D --> F[Phase 3–7：資料鎖、模型、消息、估值、籌碼、判讀]
  F --> G[Phase 8：報告、文案與逐頁 QA]
  G --> H[Phase 9：逐值一致、審查終簽與歸檔]
  H --> I[P3／P4 取得固定版本與限制]
  D --> J[獨立審查與 findings]
  F --> J
  G --> J
  J -->|具體意見與裁定，人工回交| D
  J -->|具體意見與裁定，人工回交| F
  F --> K[程式 gates：格式、來源指紋、算式、寫出邊界]
  K -->|失敗則退出，未自動改 harness| X[停止交付／待人工處理]
  H -.-> L[少數教訓寫入規則、skill、測試]
  L -.->|只有部分查得到下一任務真的使用| B
```

圖中的回交箭頭是規範與案例可見的人工動作，不代表已有自動調度器。輸出到 P3／P4 的邊界只查研究交接契約，沒有進入它們的流程。

| 階段 | 輸入 → 產出 | 對應的 harness 元件與實際位置 |
| --- | --- | --- |
| 啟動 | 需求、既有 INDEX → 選定個股／族群與續建範圍 | **system prompt**：入口與 brief 提供指令；**skills**：`.claude/skills/sector-deep-dive/SKILL.md:8-25`；**memory**：P:79 要求查舊案與 memory，但未見統一的自動讀取收據。 |
| 範圍與取證 | 公司、原始資料、逐項要求 → coverage、entity map、claim ledger（逐項主張與來源帳本） | **guardrails**：P:21-74 的狀態、來源、日期與口徑約束；**tool guidance**：P:89-97,167-169,187-191 的來源與工具用法；**scripts**：`validate_ledger.py`。 |
| 研究與模型 | 原件、資料鎖 → 產業／公司分析、DCF、估值與籌碼判讀 | **plugins**：P:230-239 對應 market-researcher、model-builder、equity-research、earnings-reviewer；本輪只確認入口與 vendored validator，不宣稱曾成功呼叫每個 plugin。**scripts**：個案 producer、共用 guard 與算式 core。 |
| 對抗與裁定 | 草案、獨立錨值 → findings、回應、修正版與簽核 | **subagents**：歷史 Codex／Qwen／Claude 分工；P:27-49,159-163 要求角色分離、保留異議、替代路徑上限。PR #49 波段紀錄另有 Claude ↔ root 的兩方輪，不能冒稱三方。 |
| 製作與檢查 | 已鎖定研究 → HTML／PDF／摘要及 QA 證據 | **guardrails／scripts**：P:203-218 的 coverage、facts frozen、new-claim diff、逐頁目視與截圖檢查；個案 parity／new-claim 腳本。 |
| 保存與下游引用 | 終簽版本 → 固定 SHA、INDEX、限制、重驗條件 | **memory／skills**：P:222,226-228 寫新型教訓與回歸舊 finding；`RESEARCH.md` 要求同一份研究、固定版本與時效標記。持久保存本身不等於 L3。 |

### 全域與 repo skills 的入口差異

全域 skill 是額外的 App 工作流，不能從「裝在機器上」推論為本 repo 實際採用過。

| 入口 | 查到的流程與關卡 | 與 repo 路線的差異／證據限制 |
| --- | --- | --- |
| `sector-deep-dive` | 完整讀 P；研究與報告形狀兩條 track；交付前再查 Phase 8／9。 | repo canonical。`stock-reports/report-workflow-system.md:3-16` 仍留舊 local-only 文字，P 與 `RESEARCH.md` 已有較新歸屬裁定；不能把舊文字當目前禁止收研究進 Git。 |
| `.agents/skills/decision-calibration/SKILL.md:8` | 讀 `.claude/skills/decision-calibration/SKILL.md`，不維護第二套判準。 | 這是 Codex 的發現入口；canonical skill 是研究判定與事前預測登記的補充，不取代 P。 |
| `G/jcv-stock-report/SKILL.md:10-97` | 讀四份 references、env check、ledger／DCF／QA、逐頁看圖；A/B 分回合覆核。 | 輸出預設 `/mnt/user-data/outputs`；明說單模型三回合不等於跨模型。與 repo 歷史雙 reviewer 要求不同，未見兩條路的實際接合收據。 |
| `G/jcv-sector-report/SKILL.md:10-103` | 2–5 檔平權；事前納排、共同 rules、逐檔 DCF、七項族群出口；同一模型分回合覆核。 | `scripts/dcf.py:141-157` 擋未登記的逐股規則；`qa_report.py:114-161` 檢分級與小市值警語；只讀源碼，沒有新跑研究或 render。 |
| `G/deep-research/SKILL.md`〈Process〉 | 分解題目、平行研究者、至多一輪追加、報告 writer、交付。 | 是一般研究協調流程，沒有在入口定義本 repo 的 ledger、獨立簽核或 Harness² 版本對照；本輪只列為可能入口，未採用它派工。 |

也盤點了 `~/.codex/skills` 與 `~/.codex/plugins/cache` 名稱含 `stock-report`、`sector-report`、`research` 的 `SKILL.md`：前者未找到這三類自訂入口；後者有 account/contact/customer/user research、research-synthesis、synthesize-research、engineering/research、Notion research-documentation 等通用技能，沒有找到同名 JCV stock／sector skill。它們的名稱存在不構成本研究的呼叫鏈證據；金融 plugin 路由另由 P 的對應表列明。

全域入口快照 SHA-256：stock `cfb18a45de6185bbfa915abdd6160c0ac6dc87a1ee8f6ac7f86945bb7e6b2cf1`；sector `ea56ac6edf4d5803032147478ae017a6f02e4f5b18181da5c93a11edf4e76e2c`；deep-research `46ae8d5a0b95efad0329ac287ea5248c19fbbe195d8270231c4a78ba6217c024`。這是本輪機器上的版本，不證明 App 中執行過相同 bytes。

## 二、關卡表

分級依共用尺規：**L0** 擋下／待人處理；**L1** 同一套流程重試；**L2a** 把失敗原因交回、單一版本修正；**L2b** 多個 harness 版本實跑比較後組合；**L3** 證明持久教訓在之後任務被讀取並改變行為。表內先判每關自身的失敗動作，再另列人工回交與跨任務證據；印出錯誤訊息不等於已自動交回產生者。

### 流程與人工關卡

| 關卡 | 誰定「好」、失敗後動作 | 分級 | 檔案與行號 |
| --- | --- | --- | --- |
| 個股／族群、舊案與範圍 | 本人需求＋明文分類；不明時詢問，禁止選省工版。 | L0；分類錯後回交重做可至 L2a，不能由入口文字直接升級。 | P:6,79-85,99-144；skill:12-17 |
| Phase 0 coverage／entity | 要求與公司／phase 的對照表不得空白；缺項卡在出口。 | L0 | P:83-85 |
| reviewer 可用性 | 403／空回／逾時換路，至少兩條替代路徑後停止並升級人工缺口。 | L1，這是通道重試，未改研究 harness。 | P:47 |
| 實質判準定案前覆核 | 方法、成員、分級、參數、判定詞、自我設限先送審；主筆錨值可被要求補抽。 | L2a（規範）；案例見下表。 | P:31-49 |
| Phase 1 七面向與雙簽 | 一手來源＋reviewer 解讀；未解重大 finding 不簽，意見回交再修。 | L2a | P:89-91,23 |
| Phase 2 公司四件套 | 每檔四格 done 或有查詢證據的 unavailable；後者降級 Phase。 | L0；實質補證依覆核流程至 L2a。 | P:95-97 |
| 族群納排與共同方法 | 可否證納排、官方存續狀態、排除理由、共通 rules／窗口；爭議保留雙方證據與裁定。 | L2a，兩人討論不等於多 harness 試跑。 | P:115-163 |
| 族群七項出口 | 產業邊界、價值鏈、供需、共同因子、KPI、跨檔解釋、族群總結缺一不可。 | L0 | P:121-133 |
| Phase 3 四層模型驗證 | 輸入／算式／經濟假設／呈現分報，資料鎖另驗；公式一致不能代替假設成立。 | 單關 L0；研究意見回交 L2a。 | P:167-170 |
| Phase 4 合約事件 | 實體、工具、金額條件、stage 落 ledger；缺欄或不成立卡關。 | L0＋人工覆核 L2a | P:174-175 |
| Phase 5 方法忠實度、溢價與雙簽 | 引擎對照、窗口、公司行動、band 抽格、圖表 geometry、避免重複計價；重大 finding 全解才簽。 | L2a | P:179-183 |
| Phase 6 窗口、單位、對帳、判定詞 | 行為證據與固定窗口；不同口徑只列對帳缺口，不能硬湊。缺項退回。 | L0＋人工覆核 L2a | P:187-193 |
| Phase 7 決策框架 | 報告須解釋各工具管哪個決策；缺頁不過出口。 | L0 | P:197-199 |
| Phase 8 entry／8a inventory | coverage 無空白且完成頁面對照才 build；漏頁回 build。 | L0／L2a（指明漏頁後修改） | P:203-207 |
| Phase 8b facts frozen／文風／模型痕跡 | 禁改數字、事實、語義；抽出每種 surface 再掃；逐項 accept/reject、factual diff、重渲染。 | L2a（歷史 GLM 角色目前不能直接啟用） | P:209-218 |
| Phase 8c 逐頁及單頁流傳 QA | 人看裁字、尺度與限定詞；不過便回修與重渲染。 | L2a；不是自動評分。 | P:216-218 |
| Phase 9 parity、終評與終簽 | 跨產物逐值一致、舊值清除或歷史註記；先回歸舊 finding，再查新增句。 | L2a | P:224-228 |
| 下游收件與時效 | 正式引用要 main 固定 SHA；未重驗舊資料只供歷史參考；失敗停止交付。 | L0／人工補查 L2a | `RESEARCH.md`〈交給 P3 節目與 P4 課程〉、〈資料何時要重驗〉 |

### 可執行的共用與個案關卡

以下腳本失敗均未見自動修改 prompt／skill／memory 的呼叫。除另列的歷史學習鏈外，其本次執行動作判 **L0**，不因腳本曾被人工改善就把每次執行稱為 L3。

| 關卡／實際檢查 | 判準與失敗後動作 | 分級 | 檔案與行號 |
| --- | --- | --- | --- |
| ledger | 必填、enum、獨立 origin、一手源、verdict_ref、筆數；列錯誤、exit 1。這不驗 URL 內容是否真的支持主張。 | L0 | R/`validate_ledger.py:88-180,315-318` |
| data-lock | 欄位、型別、override 與 rerun_evidence；空值／不完整記錄拒絕。非空的 rerun_evidence 字串不等於重跑已驗真。 | L0 | R/`validate_ledger.py:183-288` |
| 日期 | 日期、星期、零命中拒絕；exit 1，無參數為 usage error。 | L0 | R/`validate_ledger.py:51-81,291-313` |
| review 檔衛生 | tracked reviews 的路徑、秘密樣式、大小；印檔行與 pattern 不印疑似值。零 review 可 exit 0，CI 另擋零集合；不驗雙簽是否存在。 | L0 | `research/scripts/check-research-reviews.mjs:80-108,124-173` |
| artifact consistency | report 的 manifest 與 bridge 引用 hash；不符 exit 1。部分無法驗證列 KNOWN GAP，全部零比對才整體拒絕。 | L0 | `research/scripts/check-research-artifact-consistency.mjs:100-190,246-290` |
| Python module names | 靜態分析模組層名稱、掃描集合不能縮掉，失敗 exit 1；不是所有動態執行的正確性證明。 | L0 | R/`check_module_names.py:320-334,531-627` |
| 容差來源 contract | AST（語法樹）檢查比較容差不是被檢查資料自訂；違規 exit 1。 | L0 | R/`check_publication_contract.py:171-243,246-332` |
| report guard | 四層 status、provenance（來源指紋）、finite、重算值與固定容差上限；丟 `ReportRejected`。 | L0 | R/`report_guard.py:27-48,77-306`；ASE bridge:155-157；Innolux bridge:146-147 |
| DCF validator／結果分類 | 找公式錯與部分經濟警告；warnings 不會使 status FAIL。returncode 非零不能被 stdout PASS 掩蓋。 | L0 | R/`validate_dcf.py:37-54,112-229,255-272`；`validator_result.py:24-65` |
| 寫出邊界與 receipt | 輸出與內部算式比對、source closure、payload hash；seam 不符拒寫；靜態 checker 檢查 producer 自寫、重複 key、目的地與呼叫可達性。 | L0 | R/`output_sink.py:299-354`；`check_publication_seam.py:216-346` |
| input freshness | 對指定 ASE 輸入、workbook、validator inputs 與 report／bridge chain 重算 hash；不符 exit 1。「新鮮」指與鎖定輸入一致，非今天市場資料。 | L0 | R/`check_input_freshness.py:65-81,124-266` |
| recompute parity | 對指定 ASE core、cell mapping 與 data-lock 重算；手改 artifact 或錯 mapping 即拒絕。不是全市場所有模型。 | L0 | R/`check_recompute_parity.py:52-65,111-246` |
| raw snapshots | 三份指定 manifest 的 path、hash、bytes、consumer、source metadata；不符 exit 1。 | L0 | R/`check_raw_input_manifests.py:16-78`；`package.json:25` |
| canonical runtime／rebuild | Python 3.9.6、鎖定套件與環境目的地；不符 REFUSE；`--check` 重建 bytes 漂移拒絕。不在一般 verify chain 內完成整套 producer 重建。 | L0 | R/`check_research_runtime.py:32-65`；`research/scripts/bootstrap_research_env.py:16-49`；`rebuild_research_artifacts.py:70-112` |
| wafer legacy expected-fail | 舊 ledger 保持預期失敗、封存 producer 拒跑、缺相依不假綠。這是保存負件，不是修好舊研究。 | L0 | R/`test_wafer_legacy_fixture.py:108-123,154-413` |
| 6862 逐值 parity／新增數字 | 比 data-lock／輸出／版本及撤回舊值；新版面數字在 corpus 找不到即 FAIL。數字出現過不代表推論成立。 | L0 | `stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/corpus/pipeline/check_parity_6862.py:54-162`、`check_new_claims_6862.py:95-136` |
| 個案模型 verifier／bridge 負件 | workbook×獨立算式與 guard；用壞 report 驗拒發。producer 失敗等待人工修。 | L0 | ASE `corpus/pipeline/verify_models.py:425`；6862 `corpus/pipeline/verify_models_6862.py:161-185,437`；Innolux `corpus/pipeline/test_bridge_fail_closed.py:28-53` |
| 共用回歸／differential tests | 舊反例、mutation、Python runtime oracle；反例結果不符便紅。允許的五種已知漏報有明列，PASS 並非零漏報。 | L0；人工歷史硬化屬 L2a | R/`test_module_names_differential.py:8-29,149-208`；`package.json:19` |
| CI 接線與掃描 witness | verify chain 強制執行，review／report 集合至少一份，否則 exit 1；只數檔不保證每案完整。 | L0 | `.github/workflows/ci.yml:98-116`；`package.json:27` |
| 事前預測與 Git 歷史 | 欄位／事件時間、首登與 main 日期、原稿不可改刪、late 作廢；INVALID exit 2；外部 PR server 時間仍另驗。 | L0 | `.claude/skills/decision-calibration/scripts/validate_forecasts.py` 的 `validate()`；`check_registry_commits.py:56-141`；skill:19-25 |
| YT 庫存、下載、逐字與數字熱區 | 庫存自檢／抓取失敗退出；enrich 中斷可同指令續跑；數字熱區只列候選，不證明數字正確。未執行外部下載或 ASR。 | L0；enrich 續跑 L1 | R/`yt/yt_inventory.py:502-565`、`yt_fetch_audio.sh:93-95`、`transcribe.py:130-133`、`transcribe_batch.sh:86-87`、`number_hotspots.py:84-100` |

### PR #49 波段案內的額外檢查

這些是個案的計算／呈現契約，沒有在本基底 `verify:research` 自動逐支執行。沒有把模型的多種營運情境誤算成多種 harness。

| 關卡 | 判準／失敗後動作 | 分級 | 固定版本檔案與行號 |
| --- | --- | --- | --- |
| direction score（含 929 版） | 四因子／分數與展示對照，errors 非空 exit 1。 | L0 | W/`corpus/market-wide/pipeline/check-direction-scores.mjs:1-92`、`check-direction-scores-929.mjs:1-117` |
| score engine／catalyst tests | 計分、催化來源與時間契約；assert 失敗。 | L0 | W/`corpus/market-wide/pipeline/score-engine.test.mjs`；E/`r91-q4-audit/catalyst-evidence.test.mjs`；W/`corpus/admission/validation.md:15` 的歷史 18 tests 收據 |
| 全市場 verifier／mutation | Decimal 獨立算式、來源、coverage 與刻意破壞負件；失敗回非零並留 receipt。 | L0 | W/`corpus/market-wide/pipeline/verify-market.py:288-292`、`verify-market-mutations.py:28-119` |
| 研究 coverage 與 consumer | 分類、來源 hash／value、引用鏈與不能誤升分數；失敗 `SystemExit`。依賴上層 `CLAUDE.md` 尋根，本工作樹沒有該檔，未宣稱此腳本可直接重播。 | L0 | E/`check-research-coverage-status.py:17,27-28,59-91,191-231` |
| observer preview | 手機／桌面寬度、卡片數、內容與 runtime errors；不符 throw。 | L0 | E/`r90-observer/check-preview.mjs:13-25` |
| 南亞情境 | 稅、NCI、下行情境、合併重複計價及股數敏感度；assert 失敗。 | L0 | E/`r92-nanya-forward/check-scenarios.py:17-48` |
| 外部目標價 timeline | 來源不晚於 cutoff、最新版本與視窗資格；assert 失敗。 | L0 | E/`r92-nanya-forward/valuation-reference/verify-reference-timeline.py:17-31` |
| 昇達科條件交叉算 | 12 列、source hash、條件值與 `parent_eps=null`；assert 失敗。 | L0 | E/`r96-valuation-adoption/check-conditional-sensitivity.py:7-18` |
| 南電季度橋 | 文件值、540×5 路徑、來源與舊值清除；失敗拒絕。 | L0 | E/`r97-nandian-quarter-bridge/check.py:78-99` |
| 昇達科收購敏感度 | 收購／來源 hash、持股變動、分母與「不是 EPS 預測」標籤；assert 失敗。 | L0 | E/`r102-3491-acquisition/check-sensitivity.py:8-26` |
| 衍生比較／交付 | 比較建置程式的內嵌檢查，以及互動報告資料、連結、receipt 的 assert；失敗停建置／交付。 | L0 | E/`build-latest-comparison.py`；W/`exports/verify-delivery.py:12-60` |

全域 App 包的 `env_check.py:40-95`、`dcf.py:141-157,177-246`、`qa_report.py:114-197`、`render.py:237-335` 也都是 **L0** 的執行關卡；skill 要求把錯誤交回修完、重跑，是 **L2a** 的人工工作流。多模型／多回合、兩套 DCF 算式與多個財務情境，都不自動構成 L2b。

## 三、真實失敗後案例抽查

### 時間窗口的不足

共用 rubric 的近三十天窗口取 2026-10-13（星期二）至 2026-11-12（星期四）。本輪用 `git log --all` 搭配上述起日篩選研究範圍：主要是 11 月備份與 PR #49 收錄，沒有足夠五個可核實的近期研究失敗鏈。又查 PR #49 中排除 `podcast-sync/` 的 244 份 Markdown；近期日期主要是收錄說明，其他多為未來事件日，不能當執行日。這不是已證明三十天沒有活動，而是可取得紀錄不足。

因此下面明分 **1 個窗口內收件失敗案例**與 **6 個窗口外、9/15 波段案延續研究的歷史案例**。後六案都以紀錄自載的 9 月執行日為準，不能因 11 月合併而改算近期。已滿足至少五個真實「失敗後發生什麼」的抽查，但**未滿足五個均在近三十天的取樣條件**；這項缺口保留為未證明，不以測試 fixture 或預期拒絕補數。

| 案例／執行日期 | 失敗 → 實際處置與可見結果 | 與設計分級的對照／限制 |
| --- | --- | --- |
| A：PR #49 互動報告日期，2026-11-12（星期四） | `W/corpus/admission/validation.md:22` 記錄抽實際畫面文字後日期 FAIL；commit `bffac70` 同時修 `exports/valuation-lab.html:8` 與 template。此輪從父版 `996ed57`／修正版各抽 HTML 正文，對同一 validator 重驗：前版 exit 1（裸日期），後版 exit 0（含星期）。 | validator 自身 L0，人工回交 L2a；持久日期規則確實進入下一個獨立收件任務，構成**局部 L3 使用鏈**。只能證明格式修正，不能證明研究推論改善。 |
| B：南亞同一把尺，2026-09-20（星期日） | `E/r89-nanya/claude-review.md:113-153` 指出漲=0.5 與先前判例不一致，且 JSON 用 EPS 講本業、md 卻用營收與利益率。`root-response.md:3-9` 接受兩點；現存 `factor-evidence-review.json:45-79` 漲=1、小計52，`research.json` 亦改成本業證據。 | L2a，確有意見→修正版；不是重跑挑答案。但改善直接對齊既有 rubric，也顯示「一致過關」與「研究品質」不能混成一件事。 |
| C：欣興欄位錯置、reviewer 也看錯，2026-09-20（星期日） | `E/r90-abf/claude-review.md:308-361` 記錄研究漏 Other、PCB 抓鄰欄，reviewer 又交換 FPC／Other；三種版本都合計100%。root 重新看圖、三欄逐列重核，`root-review-response.md:3-7` 交代處理；`research.json:58-96` 留 PCB9／FPC2／Other1 與三季度資料。review:384-448 明文閉環。 | L2a，改了取證與對帳方式，不是只重寫結論；合計 gate 不能識別錯列。未證明此抽取教訓在另一研究任務持久使用。 |
| D：南亞前瞻情境，2026-09-20（星期日） | `E/r92-nanya-forward/scenario-review.md`〈錯誤／偏差〉與 `scenario-review-response.md:3-10` 對照：補深度回落、NCI代理12.5%、稅率敏感度、存貨損益分欄；同時反駁把稅前損失全加回歸母與用平均股數硬回推期末持股。現存 `check-scenarios.py:17-48` 固定下行、稅與重複計價反例。 | L2a，包括拒絕錯誤審查意見；留下個案回歸腳本，但沒有跨任務成效證據。財務情境比較不是 harness 版本對照。 |
| E：昇達科稅率與情境覆蓋，2026-09-20（星期日） | `E/r95-primary-outlook/claude-review.md:11-34` 挑出H2毛利全鎖60%、稅率適切性；`root-response.md:3-9` 補低毛利、六組改十二組、以Q1有效稅率作明示情境，同時不採「處分利益已證明免稅」的推論。現存 sensitivity:52-53 明載情境稅率及未證界線。 | L2a，有改模型輸入與範圍，也有保留異議。不能將原審的「高估4.5%」當本輪已驗定論；root 已具體反駁。 |
| F：負面價格關係被中性化，2026-09-20（星期日） | `E/r96-valuation-adoption/review.md:8,79-95` 反對把低於現價的訊息一併刪成「待補」。`root-response.md:3-9` 接受保留負面關係、補12種條件交叉算，拒絕無證全稱與任意容差規則。`proposal.json:128-153` 保留35倍條件下低於現價，但 comparable=false；`final-review.md:20-22,24-86` GO 並承認 reviewer 自己的配對、EPS命名與來源問題。 | L2a；是直接反對「不喜歡負面結果就拿掉」的實例，不能以本案推論全流程從不挑答案。GO 限此估值處置，不代表普遍方法或其他15列都驗過。 |
| G：南電 parser 與採用 HOLD，2026-09-20（星期日） | `E/r97-nandian-quarter-bridge/root-review.md:3-9` 指出文字共存冒充同一 XBRL 節點、稀釋四捨五入誤判、情境上限與路徑旗標。`claude-response-to-root-review.md:5-38` 逐項回改；現存 `model.py:57-105` 改 HTMLParser 驗同節點與負號，`check.py:78` 固定540×5路徑。root複驗:11-22 接受五項已修，仍保留推論問題與公開採用 HOLD。 | L2a＋L0的發布阻擋：修完部分問題後仍可以不過關，沒有用強制 GO 抹平未解項。此輪未重跑2700情境；數量與複驗依歷史收據及當前源碼核對。 |

以上版本鏈以 Git bytes、互審原文、回應與現存程式／JSON 交叉看，不以一份「全部完成」自評替代。E、F 也顯示審查者可能錯，root 有保留有證據的反駁；不能把 reviewer 同意率當唯一品質。

### 持久教訓與 L3 的逐項檢視

| 教訓鏈 | 有無證據、後續是否真正使用 | 過時淘汰與前後品質證據 | 本輪判定 |
| --- | --- | --- | --- |
| 日期格式／日期 validator | P:53-59 記歷輪反例與規則；validator:51-81 固化；不同任務 PR #49 的收件紀錄明確失敗→修改，本輪重驗 Git 前後版也一致。 | 有格式的前後對照；沒有整體研究準確率或耗時改善對照。保留 reviews 歷史豁免有明確邊界，但未見普遍教訓老化／淘汰機制。 | **局部 L3**，人工形成且被下一任務沿用；不是自動學習迴圈。 |
| fail-open → shared guards／mutation tests | `report_guard.py:4-17,29-46`、`check_publication_seam.py:4-49`、`test_module_names_differential.py:8-29` 都記真實打穿形狀與後續改法；現存兩個 topic import guard，本輪回歸實跑。 | 有負件拒絕與回復正常的測試；未把每條失敗連到另一個新研究任務的實際產出效果。註解仍保留某PR當時「尚未抽core」的描述，不能當現在尚未實作。 | **L2a，有持久化與可執行回歸**；不足以把整條方法評 L3。 |
| 族群版／非 solo／共同窗口 | `stock-reports/2026-08-10-6862-3357-power-inductor/reviews.md:30-72` 與 P:31-49,99-163 有來由；全域 stock／sector references 也保留了部分教訓。 | 有原案修前修後（四檔中三檔判定翻轉）的歷史紀錄；規則被複製不等於下一新任務已使用。未見不同入口的同一版規則消費證明或整體長期改善量測。 | **L2a，L3未證明**。 |
| 事前校準與長期回饋 | decision-calibration skill:19-25 與 registry 檢查器有明確封存規則；本輪輸出 `0 forecast(s)`。 | 沒有已封存、揭曉且留出評估的樣本，不能計 Brier（機率與真實結果偏差的分數）或勝率。 | 是 **L0防污染＋方法規範**，沒有L3成效證據。 |

## 四、「好」由誰定，以及過關風險

1. **客觀檢查有實質效力，但範圍有限。** hash、必填、固定容差與獨立重算能抓漂移和算式錯；它們不直接判定來源是否有實質支持、經濟假設是否合理。`validate_ledger.py:153-168` 依填入的 origin／tier 算獨立來源，沒有自行讀兩個 URL 證明來源獨立。DCF validator 也會帶 warnings 回 PASS。把這些綠燈說成「投資結論正確」會超出證據。
2. **rubric 與主觀判讀同時存在。** 四因子計分是人訂尺度；來源範圍、模型方法與投資判讀要靠 reviewer 的原件覆核。B案證明同一尺度會被套出兩種嚴格度，C、E、F案證明 reviewer 也會誤讀。全域App包預設是同一模型分回合，雖有照實揭露，也不能當跨模型獨立性。
3. **存在 Goodhart 風險，也有反制的真實紀錄。** Goodhart 指「把過關分數當目標後，分數與原本品質脫鉤」。只湊來源欄、100%合計、格式零錯、文案不再出現負面數字，都可能看似變好；C案實證合計100%仍錯，F案則有人攔下過度中性化。P:65 明說模型遠離現價不刪頁，是相反方向的約束，不能一概說它只會踢掉不喜歡的答案。
4. **長期指標的規範與落地有距離。** `report-workflow-system.md:77-80` 寫T+30／T+90閉環，decision-calibration 也列準確率、Brier、成本及人工覆核量。但在本輪範圍與讀到的收據中，未找到依研究／規則版本連續彙整的讀者推翻率、修訂次數、錯誤類型趨勢或教訓採用效益；registry 實際為零筆。不能用七個刻意選的失敗案例估全流程失敗率。

## 五、跟 Harness² 相比最大的三個缺口

### 缺口一：缺少同任務的 harness 行為對照

Harness² 的 Propose–Probe–Compose 是「提出多套外圍規則、各實跑同一任務、從行為差異組合」。這裡有多位 reviewer、財務敏感度、獨立算法與測試 mutation，卻沒有在已查流程和案例中看到「同一任務、不同harness版本、各自執行軌跡、對照採用理由」成套證據。P:90,226 與B至G案主要是同一研究版本接意見後往前修；分級至多L2a，沒有L2b的實證。

### 缺口二：持久規則很多，跨任務採用與淘汰證據稀少

P、全域skills、shared guards、fixtures 都保存了教訓，日期鏈還有局部L3。但多數尚缺「這條教訓在哪個後續新任務被讀到、因此改變哪個行為」的完整鏈；也沒有查到普遍的過時教訓淘汰與成效比較。repo與App包的覆核獨立性、輸出根目錄與舊內容歸屬文字並存，顯示保存更多文字不能直接視為同一個持久 improvement harness；後者是能帶著證據更新、供後續任務實際使用的改進規則集合。

### 缺口三：通關證據遠多於獨立、長期的品質成效

目前強證據集中在格式、hash、算式、個案review與拒絕壞輸入。本輪主檢查通過仍同時列出兩項無法驗證與五種已知漏報；有效事前預測為零筆。近期研究失敗鏈又不足五案。因為沒有可比的跨期品質與成本／人工介入資料，不能判定一輪輪變更究竟提高真實研究品質、只提高通關率，或兩者各改善多少。

## 六、本輪實際驗證與未證明事項

| 本輪真的執行 | 結果與可證明範圍 |
| --- | --- |
| `shared-context.py check` | PASS，revision131；驗共用環境文件一致，不代表任何正式服務已驗。 |
| `npm run verify:research` | exit0。基底有3份review、4份report／41項比對；另2項KNOWN GAP。freshness驗16份輸入，recompute驗1份指定產物，raw inputs驗3份manifest／86檔；legacy負件與Python回歸通過，module differential仍容許5種明列漏報；registry為0筆。這些數量是本基底集合，非PR #49整案新跑。 |
| 兩份研究JS測試的額外執行嘗試 | `node --test research/tests/scripts/check-research-reviews.test.mjs research/tests/scripts/check-research-artifact-consistency.test.mjs` exit1，`ERR_MODULE_NOT_FOUND: vitest`，未載入測試。兩檔本來import Vitest；`package.json`未列該依賴或把這兩份接進verify。未安裝、未修檔，也沒有把這次嘗試當成產品回歸已證明。 |
| 日期歷史版本重驗 | 從真實Git兩版抽HTML正文，再跑相同`validate_ledger.py --dates`：`996ed57`為exit1，`bffac70`為exit0。這是本輪重驗，不是新跑當年的完整瀏覽器工作流。 |
| 來源／歷史核對 | 讀固定SHA的原審、回應、JSON與程式；PR狀態由`gh`讀回。GitHub connector對此private repo回404，所以用本機已登入的`gh`，未讀取或輸出憑證。 |

**Not proven／未證明：**

- 五個「執行發生在近三十天內」的真實研究失敗案例；現有較完整實質樣本在九月，十一月收錄不等於重跑。
- 已運作的L2b比較迴圈，或除明列日期鏈以外的普遍L3跨任務學習；也未證明自動產生、採用或淘汰harness教訓。
- 同輸入、不同harness版本的研究品質提升、成本節省、耗時改善或人工介入減少；未跑model-backed benchmark。
- 今日投資結論、價格、財報與籌碼仍然成立；未重新讀全部外部一手源或重跑所有波段模型。
- CPython3.9.6／macOS arm64完整producer重建與byte-idempotence（相同輸入重跑仍得到相同bytes）；本機一般檢查通過不能替代該驗收。
- 兩份Vitest測試在其正確runner下通過；現有verify綠燈不涵蓋它們。
- App真正使用了本輪看到的全域skill bytes、單模型覆核等同跨模型獨立、每案都做到雙簽或所有prose gate均有機械強制。
- 舊研究宣稱的網站、Notion、Artifact與P3／P4正式採用現況；沒有進入`podcast/`或其他repo執行製作與部署。
- 跨兩個體檢對象的最後設計與採用裁決；本報告只有診斷。

本輪命令原始輸出、日期前後重驗、最終diff範圍、秘密樣式掃描與獨立審查紀錄隨Herdr Proof提供；它們是本任務的交件證據，不回灌成研究正確性的證明。
