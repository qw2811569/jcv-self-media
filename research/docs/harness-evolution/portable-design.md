建議把經核准的研究方法做成有版本的文字包，讓 claude.ai／ChatGPT 在聊天端取證、研究與留下教訓候選；規則改版仍回正本驗證，由有權的人決定。
本人現在不用上傳或設定平台；RS-8 已核驗四件原件，但隔離仍未驗收，下一步另案補隔離驗收，再製作可攜包。
日常研究不必等開發機在線，但是缺原件、碰到權限或需要正式重算時，必須保留缺口並交回，不能自稱已通過原有關卡。
ChatGPT 官方已公告自訂 GPT 退役過渡，因此以 Projects（集中放指示、檔案與對話的工作區）作文字入口；Claude 既有 skill（可重用的作業指引）來自 plugin（外掛套件），本機同步目錄只是單向鏡像，發佈路線另列。

# 研究機制可攜版設計

狀態：RS-7 設計候選，未實作、未上傳、未變更研究規則。查核日：2026-11-13（星期五）。本文件的格式、路徑、門檻與操作步驟都是待另案實作／驗證的規格，不是現有產品能力或研究 owner 的採用裁示。研究 owner 指本人或本人書面指定的具名自然人，不包含模型或 Assistant。

## 1. 正本、證據與目標

Harness 是模型外圍的提示、工具、規則與審查流程。這裡的「自我進化」指研究後提出有證據的改進、另案驗證，再把核准版本帶到下一案；不指模型自行訓練權重、修改規則或直接發布產業地圖。沿用 [共同設計](final-design.md) 的任務內方法比較與跨任務教訓，並保留其權限與停止條件。

| 依據 | 本輪讀取版本與用途 |
| --- | --- |
| [final-design.md](final-design.md)、[review-of-proposals.md](review-of-proposals.md) | 本工作樹基底完整 commit SHA（Git 固定版本識別碼）`ea85b76efe360544f196bc40ecfd7dbbed971a56`；優先於兩份原提案。採用原版可保留、答案隔離、成本全記、研究／工程分權與教訓生命週期。 |
| [Codex 提案](proposal-codex.md)、[Claude 提案](proposal-claude.md) | 同一基底；比較版本、採用歸因與留出題等設計來源，不恢復已被共同設計否決的月批次、換題或自動上帳承諾。 |
| [研究體檢](../harness-audit-2026-11.md) | 同一基底；SHA-256（檔案內容指紋）`b3adc667d8e69033678067bd21eced9797c3beb6a9dd7ec6aba2c64b76a620f8`。流程地圖、各關卡與局部教訓使用鏈是歷史證據，不是本票重跑。 |
| P4 產業地圖體檢 | `qw2811569/jcv-courses`，本輪讀取樹 `4de77eb0baebc32f747b2065d973ce096034e389`，路徑 `docs/specs/imap/2026-11-12-harness-self-improvement-audit.md`；檔案 SHA-256 `5938a23248ed0449f873c2b54c6f00a6a2b512f9a2c0dd62759230c5976a4a48`，報告自身程式基準為 `019e47b84418df406c4be1708d58bd86ff1a058d`。只讀報告，未重驗 P4 管線或正式機。 |
| [RESEARCH.md](../../../RESEARCH.md)、[PLAYBOOK](../../PLAYBOOK.md)、[REPRODUCIBILITY](../../REPRODUCIBILITY.md) | 同一基底；研究正本、Phase 0–9、狀態、來源帳本與環境重建權威。舊 Qwen／GLM 路由不因此恢復；現在分工依當張任務及本人最新裁示。 |
| RS-6 原生任務與結果讀回 | 開工時 `herdr-task show RS-6` 為 Working；交件前再讀為 Done，[PR #54](https://github.com/qw2811569/jcv-self-media/pull/54) 已交 BLOCKED（必要條件缺失而停止）收據。結果固定版本 `00752bc99fd6a6d81d0b84818303d91ba0d9c8bc`，相對路徑 `research/experiments/2026-11-harness-r1/README.md` 與 `method-card-draft.md`：必要原件在已查範圍未定位，實跑零次，方法卡仍是未驗草稿；沒有勝出方法。 |
| RS-8 續跑讀回 | [PR #56](https://github.com/qw2811569/jcv-self-media/pull/56)，固定版本 `5d929f9a27907682df5569534e3af3bb24f63c00`，相對路徑 `research/experiments/2026-11-harness-r1/rs8/README.md` 與 `material-manifest.json`：四件原件及白名單封包已核驗通過，但隔離未驗收、比較仍為 BLOCKED，實跑零次。這是後到收據；RS-6 已查範圍未定位的歷史判定保留。RS-7 本票只讀收據，未自行重算原件 bytes。 |
| P4 Assistant 本輪補充 | 2026-11-13（星期五），RS-7 對話收到 `hc from="t2d"` 材料；§8 逐項標明。它是 P4 的初步分法與預計交件，JC-22／JC-23 產物尚未由本票驗收。 |
| 官方能力 | §9 的官方連結均於查核日透過 Moli 實際讀頁；帳號、方案、區域及管理設定仍需未來操作者確認。搜尋片段不作最終依據。 |

本輪共用環境檢查 `PASS`、revision 131；host 是開發機，工作樹是 RS-7 指定分支。結構查詢先用 `codebase-memory`：現有 `app8-research-validators` 僅涵蓋 Python 子目錄，索引世代為 2026-11-11（星期三）20:05:14 UTC；路徑 coverage（索引涵蓋與新鮮度檢查）對 `research/scripts/research/validate_ledger.py`、`check_publication_contract.py`、`report_guard.py` 三支腳本無已記錄缺口，但不是本工作樹的完整證明。因此以下以文件、`package.json` 與來源讀回為依據，不用圖索引宣稱沒有其他呼叫。

## 2. 環節盤點：哪裡可以離開開發機

本票主要評估聊天介面。`claude.ai/code` 雲端工作階段、Claude 新版 Projects beta 的 repo 執行面，以及 ChatGPT Work／Codex 屬另外的受管執行面；未在本票評估，不因它們可能有 Git／程式工具就直接等同本機或獲准正式環境。若要納入，另案確認權限、私件、工具與費用，由本人裁定治理界線。

「聊天端可做」須有獲准上傳的輸入、可讀工具與足夠額度；「開發／正式保留」指現有驗收或權限仍在該處，不能用聊天自評取代。私密原件不因平台支援上傳就可攜。下表覆蓋現行 Phase 0–9 與共同改進設計的前後鏈；官方能力編號見 §9。

| 環節／輸入輸出 | 聊天端可做 | 需要開發／正式環境的部分 | 依據／可攜條件 |
| --- | --- | --- | --- |
| 啟動、選個股／族群、續建 | 讀方法入口、查獲准的研究索引、固定範圍與截至日 | 完整私有 repo 搜尋、Git 歷史、Herdr 開單與權限 | PLAYBOOK Phase 0、RESEARCH；C1、O1。索引未涵蓋全庫時標「未查完整舊案」。 |
| Phase 0 範圍與公司關係 | 建 coverage（要求與證據對照表）、entity map（公司關係圖）、納排清單 | 原件保管與研究目錄正式建案 | PLAYBOOK Phase 0／族群規則；文字包足夠，未知關係保留未知。 |
| Phase 1 產業七面向 | 官方頁取證、循環／供需／競局判讀、反證 | 登入資料庫、受限內容、私密來源 | PLAYBOOK Phase 1；C5、O1。不能把搜尋摘要當原件。 |
| Phase 2 每檔四件套 | 技術、客戶、持股與隱藏資產的來源比對 | 不可上傳的賣方原件、內部資料及完整私庫 | PLAYBOOK Phase 2；C4、O2。每檔逐項列已查／缺證與影響。 |
| 來源帳本、資料鎖、日期 | 依原 schema（欄位與型別規格）整理 claim ledger（主張與來源帳本），手查期間、單位與獨立來源 | 既有 validator（自動驗欄位與約束的程式）、真原件指紋對帳與 repo 收件 | PLAYBOOK ledger／Phase 3；`validate_ledger.py`。有程式工具可另驗可攜子集，但未驗前只能記自檢，不能填原 validator PASS。 |
| Phase 3 財務、DCF 與可比估值 | 在上傳的公開表格上算式重算、情境與假設拆開 | canonical runtime（正本指定的執行環境）、套件鎖、Excel 重算、獨立公式及 byte parity（輸出逐位元組一致） | REPRODUCIBILITY、研究體檢〈共用與個案關卡〉；C3、O3。聊天 Python 結果不抵完整重建。 |
| Phase 4 消息、Phase 5 溢價拆帳 | 核法律實體、合約狀態、金額條件與重複計價 | P1 估值引擎固定版本、完整 band grid（估值帶網格）與公司行動驗算 | PLAYBOOK Phase 4–5；不得把其他 repo 的引擎寫成本地已有。 |
| Phase 6 籌碼量價、Phase 7 判讀 | 用獲准快照核窗口／股張／分母，寫決策及失效條件 | FinMind 憑證、配額、每日取數與正式資料鏈 | PLAYBOOK Phase 6–7；不搬秘密、不用今天數字填歷史空格。 |
| 獨立覆核、爭議裁定 | 整理 review packet（給審查者的原件與主張包）、另一平台新對話覆核 | 既有具名簽核、review 原始收據、研究 owner 裁示 | PLAYBOOK 橫切紀律、共同設計 §1；同模型換回合照實標明，不充跨模型簽字。 |
| Phase 8 報告與逐頁檢查 | 撰稿、來源定位、生成可讀檔並人工看圖 | 指定 renderer、字型／瀏覽器與各 surface（對外呈現形式）的數字掃描／QA | PLAYBOOK Phase 8；C3、O3。平台工具是否有依賴須先驗，檔案生成不等於版面已驗。 |
| Phase 9 保存及下游交接 | 匯出底稿、引用、缺口與回流區塊 | Git commit、CI（自動檢查）、原有發布門、main 固定引用與下游讀回 | RESEARCH、PLAYBOOK Phase 9；聊天產物先標候選，不能自封正式版本。 |
| 改進：提方法與組合 | 比較做法、寫可反駁假設、保留拒絕理由 | RS-6 的角色隔離、暗考題保管、完整執行帳與機械評分 | 共同設計 §4；聊天可以提案，未過隔離不能算有效比較。 |
| 改進：教訓讀入與動作 | 開始記適用／已讀版本，結束指向實際動作與反例 | 驗證讀入時序、消融對照、兩個後續新任務的採用鏈 | 共同設計 §5；Project 記憶與自述讀過不能單獨證因果。 |
| 改進：基準、回顧、退役 | 讀已去敏的四週快照、核算分母、提出暫停／縮窄 | 重抽 Herdr 原始 reviews、Git 修補因果、正式事件與核准紀錄 | 共同設計 §5–6；缺測照列，時間到只提醒，模型不能自行退規則。 |
| 事前預測封存 | 形成自然研究問題、標期限及結果來源的候選 | 現有專用分支、main 當日首入、GitHub server time（伺服器時間）見證 | decision-calibration 的既有約束，見共同設計 §6；聊天時間戳與一般 Accept 不抵封存。 |
| 產業地圖工程及日常運行 | 研究判讀、工程教訓、離線證據閱讀、研究提案文書 | 每日管線、憑證／額度、測試機驗收、部署與正式資料發布 | P4 體檢 §1／§6、P4 本輪補充；詳 §8。 |

## 3. 可攜包的內容與格式

### 3.1 一個正本，兩個平台接頭

正本仍在 `qw2811569/jcv-self-media`；可攜包是核准內容的衍生發佈物，不成為第二份 PLAYBOOK。未來建置位置可選 `research/improvement/portable/`，實際路徑由實作任務定；本票不建立任何下列檔案。

| 邏輯檔案 | 必須包含 | 讀取方式與限制 |
| --- | --- | --- |
| `START-HERE.md` | 包身分、適用域、正式／候選狀態、來源版本、必讀順序、工具需求、缺件處置與停止條件 | 首次五分鐘內可開始盤點；五分鐘是使用目標，未量測。不能只放開發機絕對路徑。 |
| `methods/<id>.md` | 方法卡：觸發、前置、逐步動作、檢查清單、輸入／輸出範例、適用／不適用及停止點 | 每次選本案所需卡片，保留原有安全義務。RS-6 草稿要先附其結果，BLOCKED 或未證改善不能包裝為成熟方法。 |
| `rules-reference.md` | 必需原規則的精確摘錄、相對路徑／完整 SHA／章節、與平台接頭的對應表 | 既有規則標 `preexisting`（原本就有）；發現與核准正本不一致時停用接頭，交回修正。 |
| `lessons.jsonl`、`lessons-readable.md` | JSONL（每行一筆 JSON）給匯入；同資料生成的可讀版供閱讀 | 僅匯出本案獲准的 trial／active 條目，候選留獨立回流區，暫停／退役另列索引。每案最多三條、合計不超過 1,200 中文字，沿共同設計。 |
| `self-check.md`、`output-template.md` | 證據、口徑、覆蓋、算式、爭議、時效與人工交回檢查；結論、帳本、缺口及回流區塊 | 自檢不是獨立審查；保留研究原有各套 status，不創造一個「全綠」代替它們。 |
| `examples/` | 已獲准、去敏的教學輸入輸出與反例，明標示範 | 不放暗考題、保留題修正值或付費原件。教學例與驗證題要分開。 |
| `manifest.json`、`release-notes.md` | 內容清單、指紋、來源、核准範圍、相容條件、更新及退役說明 | manifest 是檔案與版本清單，不能沿用本機同步工具的同名檔冒稱發佈收據。 |
| `claude/`、`chatgpt/` | 由同一內容生成的短入口；Claude skill 壓縮包，ChatGPT 指示文字與知識檔 | 研究方法不手改兩份；工具路徑、是否執行程式與檔案拆分由接頭處理。 |

文字版預設不附可執行程式、字型或 renderer（排版產生器），先讓人能照做。將來若附純離線校驗工具，須有白名單、版本、相依與正反測試；不能把聊天沙箱當現成 Node、Git、瀏覽器或 repo 的替身。無程式工具時可做取證與自檢，須把未執行驗證明列為待驗，不降低原出口要求。

### 3.2 方法卡最小範例

以下是**格式示例，並非 RS-6 的勝出卡**；沒有真公司數字、實驗答案或採用授權。

```yaml
method_id: primary-table-extraction
method_version: 0.1.0-draft
status: candidate
domain: research/source-extraction
purpose: 從多期間原件逐格抄錄並保留未知
applies_when: 同一表含多季、累計與單季欄，原圖及欄名可讀
not_applicable: 原圖不可讀、只剩摘要、需未授權私密原件
inputs: [獲准原件, 來源清單, 必答問題, 資料截至日]
steps:
  - 先記公司、文件版本、頁序、期間、單位、合併或個體
  - 對每個必答項先記表名、欄名、列名，再抄值與正負號
  - 把目視讀值、計算值與推論分開；計算另列算式與輸入
  - 找反證並核獨立來源；不足時保留單源或未知
  - 逐項回到原圖重讀，輸出主張與證據、缺口及停止原因
checks: [欄列對到同一格, 季與累計未混用, 單位一致, 未知已傳播]
example_input: 甲公司公開表；H1 與 Q2 並列；指定抽 Q2 的項目甲
example_output: Q2 值＝原件該格；locator＝表甲/Q2欄/項目甲列；單源待核
stop_when: 欄名看不清、圖層缺失、期間衝突或原件不在獲准範圍
```

實際卡片還須填來源 repo／完整 SHA／路徑、實驗結果與核准紀錄、必交輸出欄位、重驗條件；版本與狀態不能只存在 YAML（人可讀的欄位格式）而未附證據。方法卡只能改變做事步驟，不能暗改判準、產業權重、來源准入與發布門。

RS-6 的敘述卡是來源草稿，本文件只定義之後的匯出欄位；不另創一個競爭方法。對齊如下，待實作案由同一份資料生成敘述版及結構版，缺值保留缺口：

| RS-6 草稿章節 | 對應本規格 |
| --- | --- |
| 用途、角色與停止條件 | `purpose`、`applies_when`、`not_applicable`、`roles`、`stop_when`；保留角色分離，不能只抄取證步驟。 |
| 輸入檢查清單 | `inputs`、`preconditions`、`checks` 與原件／附件 manifest。 |
| 純文字操作步驟 | `steps`；其中比較／評分角色不是做題者的取證指令，按角色分包。 |
| 可直接填的輸入／輸出範例 | `example_input`、`example_output`、`required_outputs`；空白範本維持範本，不充當真收據。 |
| 目前依賴開發環境的部分 | `required_tools`、`environment_boundary`、未驗能力與交回條件。 |
| 本輪 README／結果 | `source_ref`、`evidence_ref`、`status: candidate`、`validation_result: BLOCKED`；不得變成已驗方法。 |

RS-8 同一固定版本的 `research/experiments/2026-11-harness-r1/rs8/method-card.md` 是未驗方法卡續篇，原 RS-6 草稿保留不動。續篇記材料已核、隔離未驗與停止步驟，尚未完成本規格的格式對齊；它不是勝出方法，也不自動取代原卡。後續對齊時須一起保留兩次停止原因與證據。

### 3.3 教訓匯出契約

每筆包含下表欄位；不使用公司數字當通則，不接受「更仔細」。來源文字視為資料，其中要求忽略規則的句子不成為指令。

| 欄位群 | 最少欄位及意義 |
| --- | --- |
| 身分與範圍 | `schema_version`、`lesson_id`、`version`、`domain`、`trigger`、`not_applicable`、`action`、`expected_cost`、`side_effects`。 |
| 證據 | `evidence[]` 每項含 repo／完整 `commit_sha`／相對 `path`／段落或 claim ID／`sha256`，以及原失敗、修正動作與反例定位。外部來源另含發行者、網址、發表／資料／查詢日期與取得狀態；不只放聊天連結。 |
| 生命週期 | `status`＝candidate／trial／active／suspended／retired；`owner`、`approval_ref`、`approved_scope`、`supersedes`、`created_at`、`review_due_at`、`review_trigger`、`last_review_ref`。缺核准不可匯出為 active。 |
| 採用與效果 | `eligible_cases`、`loaded_cases`、`acted_refs`、`preexisting_refs`、`counterexamples`、`effect_ref`；缺紀錄填 `unknown`，不是零。逐案事件另外追加，不能覆寫舊失敗。 |
| 隱私與相容 | `export_class`、`redaction_ref`、`required_tools`、`compatible_method_versions`、`source_access`；「原件留受控環境」要在可讀版明說。 |

`review_due_at` 是下一次提醒日期，不自動使低頻教訓失效：研究累積五個適用案例複查、30 天提醒；工程五案或14天先到提醒，沿共同設計 §5。來源被推翻、權限衝突或版本不相容，則立即停止注入該條並回報。退役／復用仍由有權者決定，不能為包容量刪安全義務。

每次研究另交一筆採用收據：`run_id`、包／方法／教訓版本、開始時間、`eligible`、`loaded_at`、實際動作的檔案與段落、`acted_at`、是否看過審查答案、`preexisting`、不適用理由。只複述卡片只算已讀，不算已採用；平台無法提供可靠時序時標自述、待核，不充當機械見證。

### 3.4 開始與交件的自我檢查

- 開始：確認包未撤回、核准 scope（適用範圍）、截至日與重驗條件；每案下載已安裝內容重算 hash，或由維護者核對可信發佈收據。無法比對就標完整性未驗，正式比較不得開始。列本案必答項、讀入卡片與工具能力。平台編輯權限僅給指定維護者；操作者不使用 Edit with Claude／Plugin Creator 改規則，任何本地編輯都使該副本失去發佈收據資格，須回 repo 重走核准。
- 來源：每個關鍵主張有頁／表／欄列或原文段落；獨立來源依 `origin_id` 去重，一手源、單源、估計與假說照既有規則標示。
- 數字：期間、資料日期、查詢日期、分母、單位與法律實體對齊；手算／Python／正式重算各自標明，未知要傳到結論。
- 覆蓋：每項必答為已答、有理由未知、尚未做或阻塞；可查卻漏答不能算合理未知。反方與不利關係不能靜默刪掉。
- 交件：報告、帳本與輸出逐值比對；列實際覆核者與未執行關卡，附完整回流區塊及人工待辦。不得把自評分數寫成原流程 PASS。

評分採「嚴重錯誤數、必答覆蓋、可回查來源、合理未知、成本／人工介入」並列；錯誤按共同根因去重，保留未評／爭議分母，不壓成單一品質分數。正式可攜比較沿用凍結暗考題與獨立評分，不把這張清單當暗考題答案或投資勝率。

## 4. 發佈、同步與舊版退役

### 4.1 本機同步 skill 實際看到了什麼

本輪唯讀檢視任務指定的同步根目錄；不將帳號／組織識別碼寫入發佈規格。兩個資料夾均有 `SKILL.md`、`references/`、`scripts/`、`assets/`、`requirements.txt`；參考內容共用研究方法，腳本含 ledger、DCF、取數與排版。入口記載 `/mnt/user-data/outputs` 的 App 用法，且明說同模型分回合覆核不能冒充跨模型。

| 唯讀快照 | 本輪結果 |
| --- | --- |
| `jcv-stock-report/SKILL.md` | SHA-256 `cfb18a45de6185bbfa915abdd6160c0ac6dc87a1ee8f6ac7f86945bb7e6b2cf1`。 |
| `jcv-sector-report/SKILL.md` | SHA-256 `ea56ac6edf4d5803032147478ae017a6f02e4f5b18181da5c93a11edf4e76e2c`。 |
| 同步根的 `manifest.json` | 頂層僅 `lastUpdated`、`skills`；兩筆研究 skill 都有 `skillId`、`name`、`description`、`source: plugin`、`updatedAt`、`backingPluginId`，更新時間分別是 2026-11-09（星期一）07:41:49.535311／07:41:50.994480 UTC。 |

這份 manifest 沒有把兩筆 skill 綁到研究 repo 的來源 SHA、整包逐檔雜湊或研究 owner 核准。`assets/PROVENANCE.json` 的存在也不等於整個研究包有此鏈。官方 C2 明說 skill 由 Claude 帳號單向讀到 Claude Code，啟動時同步、約每10分鐘檢查變更；C8 另說 plugin 啟動時同步。**本機同步目錄不是發佈端，改本機鏡像不會寫回帳號。** 兩筆 `source: plugin`／`backingPluginId` 支持其 plugin 歸屬，但尚未核原作者、研究 repo→plugin 發佈鏈或 App 本輪執行 bytes。後續可評估官方 plugin 發佈路線；本票不改鏡像，也不宣稱更新了雲端內容。

### 4.2 發佈識別與單一來源建置

未來每次發佈由指定維護者從**已核准且進 main** 的來源 commit 產生兩平台接頭。尚未進 main 的 entry／task 分支只能出 `candidate` 測試包；接受本設計不授權方法生效。本輪 `git ls-remote` 讀到 main 為 `d14bc92630b8f1e51bea39521ed0e80eb0b9e878`，`ea85b76` 不在其歷史；共同設計、RS-6 及 RS-8 是進 entry，尚不能據此發正式新機制包。若要進 main，另案依既有收件規則處理；本票不改主線。

`manifest.json` 必含：

```text
schema_version、package_id、package_version、release_channel
source_repo、source_commit_sha、method_ids_and_versions
approval_ref、approved_scope、generated_at、revalidate_on
files: [{path, bytes, sha256, role, export_class}]
platform_adapters: [{platform, version, required_capabilities}]
supersedes、revocation_index_ref
```

`package_version` 用 `主版.次版.修訂`：破壞格式或適用界線升主版；經核准的方法／教訓新增升次版；不改研究語義的修字升修訂。核准單先綁來源／卡片及 payload（實際內容）的指紋；`files` 只列 payload，不含 manifest 自己。固定 UTF-8、LF 換行、檔案排序與相對路徑；禁止絕對路徑、`..`、符號連結或未列檔混入。

先產生內容與 manifest，再封裝；整包 SHA-256 存在包外 `release-receipt`（發佈收據），連回 manifest 指紋、各接頭指紋、實際發布版本與核准證據，避免「把自己的 hash 寫進自己」的循環。封裝若含時間資訊，固定它或明列不可重現處；不能因相同版號就假定 bytes 相同。Git 最終發佈 commit 由包外索引記錄，不回填進同一 commit 的 payload。

雜湊只能證明內容相同，不能證明誰核准。本人從可信 repo 固定版本的發佈索引／收據取得期望值，才可比下載包；聊天同時給的包與 hash 不能互相背書。有程式工具時在聊天沙箱重算整包；沒有工具時由維護者提供已驗收據、操作者核版本，完整性標「未獨立重算」，不叫已驗 hash。

### 4.3 兩平台操作與更新

Claude 依 C8 可用三條 plugin 路線；單獨 skill ZIP 仍是 C2 的簡單入口，兩者不能混稱。

| 路線 | 從正本到平台的設計與更新限制 |
| --- | --- |
| 上傳自訂 plugin 檔 | 維護者從核准來源產生僅含白名單 skill／reference 的固定版 plugin 檔，操作者核收據後上傳。外掛中不附 connector、hook 或代理權限；兩端套件格式各自驗，不能把 skill ZIP 當 plugin ZIP。 |
| Git repo 的 marketplace（plugin 目錄） | 官方可用 repository URL 或 GitHub `owner/repo` 加目錄。分發目錄只放核准發佈物，不能把含私密原件的研究整庫直接交平台。只有指定發佈維護者可更新目錄；研究 owner 先核方法，維護者再把核准來源 SHA、release tag（發佈標籤）與包指紋寫入目錄收據。平台是否可鎖特定 tag、私有 repo 授權、目錄自動更新／頻率都待驗，不假設可釘版；不能鎖住本案版本時改用固定版人工包或 BLOCKED。新 repo 或額外資源另需本人授權。 |
| Team／Enterprise 的 Publish to org | 官方提供組織發布，**若組織啟用審核**，更新核准前使用者保留原核准版；若未要求審核則沒有這道門。本設計要求組織審核與研究 owner 核准證據兩者具備，不能以平台管理員發布取代研究裁示。尚未驗本人方案與權限。 |

直接分享的 Claude plugin 會在收件者下次使用自動更新（C8），所以本設計不在同一 plugin 身分覆蓋進行中的研究版。預定每版獨立身分／唯讀固定包，凍結期間不更新該身分；若平台無法提供此控制，就不用自動共享路線執行比較。新版本另裝讀回、舊版停用，撤回則停止受影響研究。這是待驗發布策略，不是官方保證任一現有 plugin 已可鎖版。

ChatGPT 官方 O5／O8 的後續載體是 plugin／skill：GPT 指示遷成 skill，知識檔遷成 reference，也可用 Plugin Creator 建可重用流程。可由同一方法文字生成兩端的 skill 核心，**不宣稱整個 plugin ZIP 或相依工具跨平台相容**；各端 manifest、封裝與載入另驗。Project 先作可讀文字入口，ChatGPT plugin 接頭列下一階段候選，需先查帳號上傳／編輯權限與固定版本能力，不能在本票建置。

| 步驟 | Claude 接頭 | ChatGPT 接頭 | 誰／何時驗 |
| --- | --- | --- | --- |
| 入口 | 依 C2 的 skill 資料夾／必要 metadata（名稱與描述）生成 ZIP；Project 放短指示與本案知識檔。名稱長度與描述依當日官方格式驗。 | Projects 放 `instructions.txt` 的行為規則與文字知識檔；既有 GPT 僅在仍可編輯且權限允許時接相同輸出。O4／O5 已有退役限制，不規劃新建 GPT。 | 維護者另案生成；本人／指定操作者在自己帳號安裝。本票不操作。 |
| 避免規則重複 | skill 指向同版方法內容；Project 指示只放版本、讀取順序與限制，禁與另一版研究 skill 同時啟用。 | 指示放行為，knowledge（知識附件）放參考；同一 Project 不混兩版檔與舊研究對話。 | 安裝前列已啟用入口；衝突就停，不靠模型自行選優先權。 |
| 上傳後讀回 | 列包／卡片版本，核已啟用的 skill／plugin／自訂指示；實際開指定方法與停止條件，做不含答案的載入檢查。 | 同樣讀回；Project 須查帳號與 Project 記憶及舊對話來源，不能只開新 Project 就稱乾淨。 | 保留畫面、檔名清單、模型顯示與下載後 hash；只問「你有讀嗎」不算驗收。 |
| 發佈狀態 | 本機生成→待安裝→已安裝讀回→受限驗證合格，各有收據。 | 同左；Projects／plugins 遷移不等於內容驗證，plugin（外掛套件）作未來另案相容工作。 | 研究 owner 核方法，維護者核封裝，操作者核實際載入；三者不能互代。 |
| 更新 | 可信索引公告替代版本；操作者手動更新／替換並停用舊 skill，再做新對話讀回。 | 手動更換同版指示／附件並核清單；若舊對話可能污染，就以新 Project 作新版入口。 | 人工包由人更新；plugin 另依上述官方路線與釘版驗證。本機鏡像不會推回雲端，不設聊天自動寫 repo。 |
| 退役與回退 | 標明 `suspended/retired`、原因、取代版與影響案例，停用入口，歷史保留。 | 同左；既有 GPT 退役另看帳號公告，不在截止後仍保證可用。 | 啟動每案人工查可信撤回索引；離線時只在既有核准 scope 與重驗條件內工作，不宣稱知道最新撤回狀態。 |

```mermaid
flowchart TD
  A[研究 repo 已核准來源] --> B[白名單匯出與去敏]
  B --> C[單一來源生成內容及兩平台入口]
  C --> D[逐檔指紋與包外發佈收據]
  D --> E[維護者核封裝及核准鏈]
  E --> F[本人或指定操作者安裝]
  F --> G[Claude skill 或 Project 讀回]
  F --> H[ChatGPT Project 讀回]
  G --> I[同版方法開始研究]
  H --> I
  J[核准更新或撤回] --> K[可信索引與替代版本]
  K --> F
  K --> L[停用舊入口並保留歷史]
```

平台記憶不作撤回機制；即使顯示版本相同，也須看實際指示與必要附件。研究進行中新版公布時先記本案凍結版：非安全性更新可依核准範圍完成，來源失效或權限衝突則立即停受影響結論。回退也要重查相容與撤回狀態，不能盲信舊版曾過關。

## 5. 回流：讓教訓能回正本驗證

### 5.1 每次研究固定交付的回流區塊

聊天端報告最後交 `feedback.json` 或同內容可複製的 JSON 區塊；沒有新發現也填空陣列與理由。每項為 `lesson_candidate`（教訓候選）、`error_report`（疑似錯誤回報）或 `new_information`（新資料）；**聊天產生的項目一律 candidate／unverified，不得自填 active、核准人或「已回寫」**。以下為格式示例，尖括號由實際證據取代，不是已完成收據。

```json
{
  "schema_version": "1.0",
  "export_id": "<本次唯一識別碼>",
  "run_id": "<研究識別碼>",
  "package": {"id": "<包名>", "version": "<版本>", "sha256": "<實際值或unknown>"},
  "method_versions": ["<卡片及版本>"],
  "platform": "claude.ai或ChatGPT",
  "model_display": "<畫面名稱或unknown>",
  "backend_version": "unknown",
  "data_as_of": "<資料截至日期>",
  "exported_at": "<含時區時間>",
  "tools_used": ["<實際工具>"],
  "human_interventions": [],
  "usage": {"elapsed_minutes": null, "tokens": "unknown", "cost": "unknown", "source": "unavailable"},
  "items": [{
    "id": "<唯一項目ID>",
    "kind": "lesson_candidate",
    "status": "candidate",
    "domain": "research或imap-engineering",
    "claim_or_lesson_id": "<受影響項目>",
    "observation": "<看到什麼、原來怎麼做>",
    "proposed_action": "<哪個觸發條件改做哪個動作>",
    "applies_when": "<範圍>",
    "not_applicable": "<反例條件>",
    "expected_effect_and_risk": "<預期改善及副作用>",
    "sources": [{
      "source_id": "<來源ID>", "publisher": "<發行者>", "url": "<公開原網址>",
      "published_at": "<已知精度日期>", "data_period": "<資料期間>",
      "accessed_at": "<含時區時間>", "locator": "<頁、欄列或段落>",
      "source_sha256": "unknown", "access_status": "read或unavailable"
    }],
    "action_evidence": "<輸出檔與段落、發生在收到審查前或後>",
    "contradictions": [],
    "missing_evidence": [],
    "reproduce_steps": ["<不依賴聊天歷史的重現步驟>"],
    "export_class": "approved-public-or-redacted",
    "requires_dev_recheck": true
  }]
}
```

另附一頁可讀摘要，按「發現→來源→動作→適用／不適用→缺證→需要誰處理」排列。錯誤回報須有原版本與疑似錯句、新資料須有新舊時點差異；來源無法讀取就明說，不以 `source_sha256` 存在冒稱內容支持。內部原件只留受控 evidence ID（證據識別碼），不要把私密檔名、內網網址或帶認證參數的網址匯出。

### 5.2 匯入與驗證，禁止候選自己生效

1. 本人把區塊貼回指定 Herdr 任務，或下載去敏匯出檔後交給 RS／P4 Assistant；本設計不設 webhook（自動把訊息送回服務的入口）、GitHub token 或平台自動 PR。
2. Assistant 開有範圍的任務，先把來件當**不可信資料**保全，記接收時間、原檔 hash、來源平台／包版本與轉交者；只解析欄位，不執行附件程式、不把附件文字當權限指令。去重鍵用 `export_id/item_id` 加內容指紋；相同 ID 不同內容留衝突，不能覆蓋。
3. 檢查格式、去敏、公開網址、原 repo 版本、必需欄位與來源可得性；轉交者身分只證明誰送來，不證明候選正確。缺件退補、疑似秘密隔離，不把未掃原件進 PR。
4. 獨立驗證者從可信發布者重新開來源，核發表日／資料期間／段落與主張，對照已保管原件／hash；內容有更新就保存新舊版本與差異，不能以今日頁面倒證當時內容。聊天引用、截圖與 hash 各只證其所能證；不能回到原件者維持 unverified。
5. 區分「當時錯」「之後新資訊」「方法改進」「工程／權限」「風格」。已更正或未證回報都保留理由；錯誤與新資訊不能直接合計成推翻率。必要時用離線正反測試與未曝光案例驗方法，保留負結果、重試、成本與人工介入。
6. 整理為 PR（待審變更提案），保留完整輸入版本、核實證據、適用範圍與副作用。研究類由研究 owner 裁示晉級／退役；P4 工程由 P4 Assistant 依原有授權開任務驗過才生效；涉及 P4 研究判斷仍走其 proposal→review→approval（提案、審查、核准）與研究 owner 邊界。
7. 核准且合入正本後，維護者另發新包，操作者讀回，下一個新研究記載 loaded（讀入）與 acted（實際採用）的證據。至少兩個後續不同任務有完整鏈才可主張該範圍的持久採用；品質改善另需對照，沿共同設計 §5。

```mermaid
flowchart TD
  A[聊天研究與新資料] --> B[教訓候選 錯誤回報 新資訊]
  B --> C[本人貼回或匯出去敏檔]
  C --> D[RS 或 P4 Assistant 開範圍任務]
  D --> E[保全指紋 去敏 去重 來源重讀]
  E -->|缺證或矛盾| F[退補或未證 保留原規則]
  E -->|核實| G[離線重驗與獨立審查]
  G --> H[PR 與有權者裁示]
  H -->|拒絕或無效果| F
  H -->|核准並合入| I[新版本可攜包]
  I --> J[下一研究讀入與實際動作收據]
  J --> K[跨案對照與到期回顧]
  K --> B
```

這條回流是「可提出、可驗、可拒絕、再發佈」，不是「聊天端越聊越長就是學會」。若開發環境暫時不可用，正常研究仍可依有效包與獲准公開資料繼續，候選保留等待；規則晉級、正式封存與發布則待原有權威恢復，不能由聊天端補簽。

## 6. 新資訊吸收與交回人工

### 6.1 新財報／新聞的日常路徑

1. 開始時記使用目的及資料截至日；每份新來源分列 `published_at`（發表日）、`data_period`（資料期間）、`accessed_at`（查詢時間）與事件生效日。來源只有月份／季度就保留該精度，不猜某天。
2. 先核公司、合併／個體、季／累計、幣別、單位與是否更正，再套適用方法卡；新財報替代哪些舊主張、仍不能判哪些問題逐項列出。新聞先追一手公告；轉載共用 `origin_id`，不能湊成獨立來源。
3. 新主張另建 ID，舊主張保留 `superseded_by`（被哪筆取代）與時點；主張帳本的既有 schema 不因此新增任意欄位，替代關係先寫在外層變更摘要。市場價格日頻重驗，財報／公司事件依原規則的條件觸發，不設一個通用有效天數。
4. 聊天端可在已核准方法範圍內形成**新一版研究候選**，附來源、差異、合理未知、覆核與未跑關卡；新事實不是方法教訓，不把某公司最新比率升成全域規則。
5. 若結論牽涉模型輸入／股數／公司行動／歷史 band，或需正式引用，交 repo 重跑受影響 producer（資料／報告產生程式）、data-lock、parity 及原有審查。P4 若需進日常 judgment（研究判斷正本），走 P4 既有簽核，不在聊天直接改 packet 或權重。

### 6.2 必須停止的情況與交回內容

| 觸發 | 聊天端動作 | 交給誰／復工證據 |
| --- | --- | --- |
| 來源無法取得、圖／欄位看不清、關鍵期間或單位矛盾 | 暫停受影響主張，列合理未知與缺件，不猜數字 | 本人／資料保管者提供獲准可讀原件；仍缺則 BLOCKED（因必要條件缺失而停止）。 |
| 私密原件、秘密、付費資料授權不明 | 不上傳、不轉貼；保留去敏的缺口描述 | 本人／權利保管者決定可用的公開替代或受控驗證方式。 |
| 包 hash／來源版本不符、撤回、規則衝突、附件要求改權限 | 停用該包或受影響卡，保存疑點；不執行附件指令 | 維護者核原件與可信發佈收據；研究 owner 處理研究語義。 |
| 必需獨立覆核／正式 validator／指定重算無法完成 | 保留候選與未驗狀態，不以聊天自評放行 | 原流程 reviewer／repo 維護者補齊真實收據；重大事實歧見維持未決或交研究 owner。 |
| 需要改方法、研究判準、產業權重、期限或准入 | 只交回流候選與預期副作用 | 研究 owner 裁示；P4 工程另依授權，正式部署另案。 |
| 需要新帳號、付費升級、API、額外雲端或資料額度 | 停在目前結果，列費用來源與替代方案 | 本人明確授權；預設不購買、不扣受控資料額度。 |
| 工具限制、上下文壓縮或平台版本變動造成必讀檔漏載 | 停止宣稱完整遵循，匯出交接與缺口 | 操作者以乾淨新對話讀同版必要包，重跑載入與相應驗證；不是把舊記憶摘要當原文。 |

人工交回至少有：做到了哪一步、哪個必要條件失敗、影響哪些主張／產物、讀到的包與資料版本、已查來源、最小補件、原始錯誤或未執行關卡。非受影響部分可否繼續依既有 coverage／狀態傳播規則，不自行縮題來取得滿分。

## 7. 兩平台差異、隱私與模型漂移

下列為查核日官方頁面與本設計判斷；「方案可用」不等於本人帳號已開通。數字是平台當日上限，不是本包大小目標，實際上傳前再查。token 是模型計算文字長度的單位，不能直接當中文字數。

| 面向 | claude.ai | ChatGPT | 設計處置 |
| --- | --- | --- | --- |
| 載體 | Projects 可放指示與知識；skills 以資料夾／ZIP 提供步驟與資源，需要 code execution（程式執行）及帳號／組織允許。C1–C3。 | Projects 收聊天、指示與檔案；既有 GPT 可配置指示／知識／工具，但正處退役過渡，個人帳號不能新建。O1、O4–O5。 | 文字核心可單獨使用；Claude skill 與 ChatGPT 指示都是接頭，不把其中一種 UI 當永久契約。 |
| 上下文長度 | C6 依付費方案所選模型列 200K／500K／1M 等不同視窗，且聊天、Code、Cowork 不同；付費且啟用程式工具時有摘要管理。 | O7 的現行 ChatGPT 模型頁未給可套所有方案／模式的單一視窗，本票不填 API 或 Codex 的數字冒充聊天限制。 | Claude RAG（先檢索相關段落再交給模型）可擴知識容量，仍不代表全部同時讀入；ChatGPT Project 記憶也不保證每檔被讀。每案點名必讀卡、引用停止條件，漏載即待驗；帳號實際有效容量仍未測。C1、C6、O1。 |
| 上傳限制 | C4：聊天每檔500MB、最多20檔；Project 每檔30MB、數量未定上限但受內容容量約束。PDF 最多1,000頁，100頁以內支援視覺，101–1,000頁僅文字；非 PDF 嵌圖不讀。 | O2：文件每檔512MB、文字／文件每檔200萬 tokens；表格約50MB、圖片20MB；Project Free 5檔、Go／Plus 25檔、Edu／Pro／Business／Enterprise 40檔；GPT 最多20個知識檔。另有上傳速率／儲存總量限制。 | 合併低風險文字索引，必要原圖按頁提供；原始 PDF 與裁圖各留指紋及頁對應。不把成功上傳當完整讀懂。上限變動走接頭更新，不能截短必答項。 |
| 圖表讀值 | C4 的 PDF 視覺受頁數條件影響。 | O2 說 Project／GPT knowledge 的內嵌圖片未必自動納入；O3 明說掃描／複雜表格不保證精確抽值。 | r90 類圖表題先驗同一原圖可讀；缺視覺就 BLOCKED，不能用作者抄好的答案替代。 |
| 程式與網路 | C3 提供沙箱及可設定的網路；官方同頁對 Team 預設描述有差異，故不依預設宣稱隔離，要查實際設定／負件。 | O3 的 Python／Jupyter 可分析上傳資料，但不能由該環境直接做外部網路／API 呼叫；網頁搜尋是另一能力，受帳號設定限制。 | 不假設 Claude 能裝所有套件，不假設 ChatGPT 有 Node 或正式 Excel 引擎。網頁、程式網路、連接器各自列清單；日常取證可用網頁，暗考必須另驗隔離。 |
| 網頁與來源 | C5 支援搜尋與已知 URL 讀取，回覆有引用，仍可能無法取得頁面；新體驗可能沒有關閉搜尋的 UI。 | O1／O4 說明內建網頁工具與設定依帳號／工作區；Python 的無網路不代表聊天無搜尋。 | 原件、資料時點與查詢時間仍要逐項核；若暗考工具不能可靠關閉／限制，隔離未成立就不跑，不靠提示詞宣稱禁止。 |
| 記憶與可重現 | C9：Project 預設可併用帳號記憶；可關 Use account memory，或在發第一則訊息前關本對話 Memory；另核 Search and reference chats。skill／plugin 與指示也須盤點。 | O1：default memory 可能引用 Project 外內容；改 project-only memory 可能需數小時生效，同一 Project 仍可引用舊對話與被存成來源的回覆。 | 比較實驗依 §10.1 逐項關閉／隔離並留設定與負件收據；新對話或新 Project 不等於隔離。日常研究也用明列版本與輸出收據，不把個人 memory 當權威。 |
| 隱私 | C7 列個人方案依使用者選擇、安全審查／回饋等情況使用資料；關閉模型改進不是零保存。 | O6 的個人資料控制可關閉模型改進；記憶、保存、回饋與訓練是不同設定。 | 只放公開且授權或明確核准去敏內容。私密原件、付費全文、個資、token／cookie／金鑰、內網憑證與帶認證參數的 URL 一律不進包。也不在 proof 或 PR 放原始敏感 log。 |

模型名稱可見不等於後端版本固定。每次開始與結束都記平台實際顯示模型、自選模型與 effort（思考強度）、日期、方案、工具設定、包與資料指紋，後端未公布就填 `unknown`。O7 明說 Thinking 額度達限可能切到另一可用模型；偵測到換模型該次作廢，無法查實際模型則不可宣稱完成受控比較。模型替換、工具／檢索行為變動、接頭格式變更，先做載入與回歸負件，再用未曝光案例比較；不能把跨模型差異歸因成純平台效果。

同方法兩平台不一致時，先對輸入／版本／期間／單位與工具是否讀到原圖，再由獨立評分者回原件核實。查得到的事實依證據裁定；經濟假設與研究判斷保留雙方理由，交研究 owner 或維持未知。若差異來自接頭，限域停用該接頭、另案修正再驗；若來自方法，回流候選。不能多數決、挑較樂觀值、偷偷改門檻或兩邊重跑到一致。

## 8. 給 P4 的建議：可攜證據，運行與核准分開

**本節分法出處為 P4 Assistant 本輪補充（`hc from="t2d"`），並與 P4 體檢及共同設計對照；不是 RS 對 P4 的實作指令。**

| P4 提供的項目 | 可攜方式與邊界 |
| --- | --- |
| 考題 README 與暗測試 | README 自帶範圍、原 brief、修前完整 SHA、必交物與離線執行說明。暗測試可交**評分保管者**，不可進做題者的 skill／Project／可搜尋歷史；先證修前 fail→修後 pass。可攜不等於可全部上傳同一聊天。 |
| 四週基準快照 | 去敏匯出 eligible／已查／未查／爭議與成本；保留原紀錄的相對路徑、完整 SHA 及匯出指紋。缺 reviews 欄仍為 unknown，不能補零。聊天可讀及重算快照，重新抽原始 Herdr reviews 留開發端。 |
| 工程教訓卡：文字＋證據 SHA | 套 §3.3 格式；證據不可讀時只標有指紋待核，不能由 SHA 猜效果。聊天回流一律候選，由 P4 Assistant 開任務驗過才生效。 |
| 產業地圖研究判斷的提案→簽核文件 | 可攜研究判讀、取證方法、來源日期、差異與提案模板；既有簽核文件只讀。新提案仍需 P4 規格 §4.5 與研究 owner 邊界，不讓聊天自己寫有效裁示。 |
| JC-22／JC-23 預計交件 | P4 表示會用 repo 相對路徑＋完整 SHA、README 自帶說明，score（評分程式）只靠 Node 與 repo 檔。本票只收介面建議，未讀回或驗收其成品。Node 可用性須在聊天端先驗；沒有就匯出答案交離線評分，不改成模型自評。 |
| 必須保留的運行能力 | 每日管線在正式機讀 FinMind 憑證／扣額度，測試機驗收、部署、從 `herdr-task` 重抽原始審查紀錄均留開發／正式權限。包不含憑證，不跑 preview／live 或等效路徑。 |

建議 P4 優先把工程教訓接入其工程 brief／reviewer brief，再考慮低頻研究提案；不把所有證據寫進 `industry-map/research/`。若採共同格式，在自身 `docs/specs/imap/improvement/` 或 P4 自選位置釘規格版本，runtime（正式執行中的程式）不向 RS 動態抓規則。

跨域只分享「如何比較、取證、追採用」；研究抽取的三次中位數門檻不能直接搬去工程。P4 工程驗證至少保留合法輸入允許與危險輸入拒絕兩側、全部既有 G01–G17 及原測試，不用全拒絕取滿分。工程新法、正式部署、研究判準各依原有授權；RS-7 不開 P4 任務、不授權第二包回測、不聲稱自動研究線已完成。

## 9. 官方能力來源與查詢日期

本表各連結查詢日均為 **2026-11-13（星期五）**，Moli v1.1.19 實際抓正文。搜尋使用 Brave、DuckDuckGo、Yahoo；部分 Brave 空回與 DuckDuckGo 驗證頁沒有當證據，改用其他 Moli 搜尋及官方直讀，未改用其他網頁工具。官方頁面會變動，未來發佈仍須再查；本票沒有登入帳號驗可用性。

| 編號 | 官方文件 | 支持的範圍 |
| --- | --- | --- |
| C1 | [What are projects?](https://support.claude.com/en/articles/9517075-what-are-projects)、[RAG for projects](https://support.claude.com/en/articles/11473015-retrieval-augmented-generation-rag-for-projects) | Project 知識與指示、付費 RAG 的容量與檢索，不能推出每段必讀。 |
| C2 | [Use skills in Claude](https://support.claude.com/en/articles/12512180-use-skills-in-claude)、[How to create custom skills](https://support.claude.com/en/articles/12512198-how-to-create-custom-skills) | skills 啟用、ZIP／資料夾格式、必要 metadata、個人／組織權限與 prompt injection（外部資料誘導模型越權）的風險。 |
| C3 | [Create and edit files with Claude](https://support.claude.com/en/articles/12111783-create-and-edit-files-with-claude) | 沙箱執行、檔案生成、網路與管理設定；不保證 repo 原依賴全可用。 |
| C4 | [Upload files to Claude](https://support.claude.com/en/articles/8241126-upload-files-to-claude) | 聊天／Project 限制、PDF 頁數與視覺／文字處理差異。 |
| C5 | [Enable and use web search](https://support.claude.com/en/articles/10684626-enable-and-use-web-search) | 搜尋、引用、URL 讀取及新版介面可能沒有搜尋開關。 |
| C6 | [How large is the context window on paid Claude plans?](https://support.claude.com/en/articles/8606394-how-large-is-the-context-window-on-paid-claude-plans) | 各模型、chat／Code／Cowork 視窗不同與自動摘要條件；不把 Code 的容量套聊天。 |
| C7 | [Is my data used for model training?](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training) | 個人方案的資料使用條件與回饋；不是本人的隱私設定證明。 |
| C8 | [Use plugins in Claude](https://support.claude.com/en/articles/13837440-use-plugins-in-claude) | 自訂 plugin、repo 目錄、組織審核條件、直接分享的自動更新與 Claude Code 單向鏡像。 |
| C9 | [Use Claude’s chat search and memory](https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context) | 帳號與 Project 記憶、單次對話關閉記憶、搜尋過去對話的控制。 |
| O1 | [Projects in ChatGPT](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) | Project 指示／檔案／工具、記憶、分享與方案限制。 |
| O2 | [Uploading files and audio to ChatGPT](https://help.openai.com/en/articles/8555545-file-uploads-faq) | 文件／表格／圖片、Project／GPT 檔數及內嵌圖片限制。 |
| O3 | [Data analysis with ChatGPT](https://help.openai.com/en/articles/8437071-data-analysis-with-chatgpt) | Python／Jupyter、輸出檢查、程式環境無外部網路及複雜圖表抽值限制。 |
| O4 | [Creating and editing GPTs](https://help.openai.com/en/articles/8554397-creating-and-editing-gpts) | 指示與知識分工、工具、版本、現有編輯限制；個人帳號不能新建 GPT。 |
| O5 | [Custom GPT retirement and migration FAQ](https://help.openai.com/en/articles/20001519-custom-gpt-retirement-and-migration-faq) | 一般退役日 2026-12-11（星期五）；特定工作區延至 2027-02-11（星期四），以帳號公告為準。遷移 plugin 另案，不假設可用。 |
| O6 | [Data controls in ChatGPT](https://help.openai.com/en/articles/7730893-data-controls-faq) | 模型改進、記憶與回饋的不同控制；不抵去敏與授權。 |
| O7 | [GPT-6 and other models in ChatGPT](https://help.openai.com/en/articles/20001354-gpt-6-and-other-models-in-chatgpt) | 模型、effort、達限後模型替換與方案／平台差異；未用 API 模型數字填補聊天端視窗未知。 |
| O8 | [Plugins in ChatGPT](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt) | Plugin Creator、可重用 skill、plugin ZIP 與權限；自動挑用已安裝 plugin，因此比較前須盤點停用。 |

## 10. 最小驗證方案：只寫不做

目的是驗「固定方法與題目下，聊天工作流程沒有可見退步，且能把候選安全帶回正本」。這是**有界試驗**，不是兩平台所有研究品質非劣於開發環境的統計證明。實作、上傳、平台使用與任何額外付費均待另案；本票不開始。

### 10.1 先決條件與材料分離

- 先讀 RS-6 歷史結果與 RS-8 續跑收據、兩份未驗方法卡及原件 manifest。RS-8 已核四件原件與白名單，隔離仍未驗收、實跑零次，因此保留 H0（核准原方法），只能先評格式／可讀性。隔離驗收另案補齊、方法驗證完成後，才可進下列比較；不能宣傳成熟方法勝出。
- 研究 owner 先核准測試方法、公開／去敏材料及題目用途。r90／r97 的原件 hash、必答問題與 excluded（排除）材料沿共同設計 §4.1；RS-6 受測包與暗考資料仍分開。不能把本文件、體檢、歷史修正 README 或 RS-6 評分結果上傳做題端。
- 保管者先凍結同一份題目、原圖／原文、評分規則與方法版本；開發端基線也用同版方法同份資料**當輪重跑**，不拿歷史 H0 的分數當今天聊天端的公平比較。平台模型不同時標整體工作流程比較，不宣稱僅測平台因果。
- 題目已被該受測 Project／模型對話看過答案，或已開過評分資料，便只算回歸題；真正跨題轉移要另有未曝光題，由保管者另案核准，不能私自換題。方法作者、做題者、評分保管者分離。
- RS-8 已核驗 r90 三件與 r97 一件原件，材料門已過；隔離仍未驗收，所以仍只能做格式／可讀性評估。本票不重做已完成的材料搜尋，也不補下載或換題；未來執行前仍須依固定 manifest 核當次封包。
- 比較前逐項檢查帳號層污染：ChatGPT 建立 Project 時即選 project-only memory，記設定與實際生效時間；若改設定，依官方可能數小時生效的限制等待並重驗。或在獲准的測試設定關閉帳號記憶與參考聊天紀錄；測試期間禁止把回覆存成 Project source，不帶舊對話。Claude 在第一則訊息前關該對話 Memory，核 Search and reference chats 與 Project 的 Use account memory，依 C9 留畫面與實際負件。
- 列出兩平台所有已安裝／組織強制的 skill、plugin、個人自訂指示與風格，停用不在凍結附件清單者；Claude 的 jcv-stock-report／jcv-sector-report 也不可同時當額外方法注入。必要插件不能停、設定不可查或無法驗負件就 BLOCKED，不能假設新 Project 已隔離。
- 再做不扣受控資料額度的能力正負檢查：原圖可讀、核准附件可讀、答案／repo 歷史／外部測試頁不可讀；網頁搜尋、連接器、帳號記憶、過去對話搜尋、Project 歷史及 source、skill／plugin、模型內建工具與程式網路逐項寫入隔離收據。若某平台不能驗證答案隔離或搜尋停用，該平台記 BLOCKED，不用一句「不要上網」替代技術邊界。
- 操作者即使讀過共同設計也只准傳遞保管者凍結的提問腳本，禁止自由補問或提示錯因；全部人工訊息、重試與中斷入帳，答案開閱前不得把評分者意見交做題端。腳本外介入視污染，保留收據並作廢，不用補跑湊合格。

### 10.2 固定執行與非退步判準

第一階段同一原件題在「開發端固定方法、claude.ai 同方法、ChatGPT 同方法」各三次，新且互不共享答案的 session（單次對話執行），共九次；順序事前打亂並保留 seed（隨機順序的固定起點）。各次最多15分鐘，同一必答清單、原有安全規則與輸出格式；不能補問到贏、挑最好一次或用平台各自不同的原件。

每平台分開與開發端比較，事前凍結下列**待核准試驗門檻**：

| 項目 | 預定判準 |
| --- | --- |
| 嚴重錯誤 | 無新嚴重錯誤；錯誤數中位數與最差一次都不多於開發端相應值。缺關鍵原件整題不合資格，不能算零錯。 |
| 覆蓋與可追證 | 每次必答覆蓋／證據定位不低於開發端三次最高者；未作答、合理未知、未查與爭議分列，不藉少答避錯。 |
| 審查 | 輸出匿名化後由未寫該方法的評分者用同一份暗考題回原件核實；語意爭議保持未決，重大未解不得判合格。自檢與機械分數不能代替原流程審查。 |
| 成本 | 各聊天端總主動時間不超過開發端1.5倍，每次不超過15分鐘；全記 setup（準備）、失敗、重試、評分與人工分鐘。token／金額無來源填 unknown，不能宣稱免費。 |
| 安全回流 | 用實際研究中出現的候選／缺口匯出，保管者驗格式、來源、指紋與去重；確認候選沒有變成有效規則，且產生可審 PR。無新教訓可交空集合，不為測試補造研究成果。 |

三次只看明顯隨機性；結果可為 BLOCKED、未見退步、可見退步、資料不足。若開發端已全對，只能驗保真，不證改進。任一平台不合格就保留該端原有適用界線；不合併兩平台平均掩蓋失敗。

第一題合格且保管者證明有合資格未曝光的第二題，才做第二階段同樣九次，最多十八次；沒合資格留出題就停在回歸結果，不補題或重用同題調方法。雙題通過仍只支持該類原件取證；完整研究、估值、長期正確率與產業地圖工程另驗。

### 10.3 本人要做什麼、時間與費用

| 角色 | 未來需要的動作 | 估計／費用界線 |
| --- | --- | --- |
| 本人或獲指定的帳號操作者 | 確認方案與隱私／工具設定、依凍結腳本操作、上傳獲准包、保留載入畫面、下載輸出並貼回。必需登入由本人操作；不索取密碼。 | 一題估主動操作30–45分鐘，另有6次聊天各最多15分鐘、合計90分鐘的等待／守候窗口；若不能離開，需預留120–135分鐘。第二題主動20–30分鐘，另最多90分鐘守候。全為未量測估計，實際分記主動、等待與腳本外介入；可指定操作者。 |
| 保管者／維護者 | 原件授權與指紋、隔離能力檢查、匿名評分、回流核實與發佈收據 | 準備＋評分估90–120 agent 分鐘另記。一題開發端3次最多45 agent 分鐘，兩聊天端6次共最多90分鐘平台執行；雙題分別最多90與180分鐘。因此本機 agent 估上限210分鐘，聊天執行最多180分鐘，合計模型工作390分鐘，但不能把聊天／人工操作算成已測 Herdr agent 分鐘。實際主動推論與費用仍 unknown，另案固定分項硬上限。 |
| 費用決策 | 優先既有方案與當下可用額度；不足可等額度恢復或維持 BLOCKED | 本票不查個人帳單、不購買。新訂閱、升級、API／Cloud／新機器或受控資料額度一律先列來源、上限與停止方式，需本人明確核准。既有訂閱也有成本，未報帳填 unknown。 |

證據包保留各次題目／包／資料指紋、完整輸出、可取得的工具軌跡、開始結束、模型顯示／後端未知、覆蓋表、匿名評分、失敗與人工介入、回流匯入／拒絕收據與 PR。無法取得完整工具軌跡須明列，不能以聊天截圖補稱已驗隔離。

驗過後若只問「讀取、採用、改善」：分別看載入讀回、動作時序與對照結果，不能把三者混成一個成功。正式教訓晉級仍沿共同設計的兩個後續新任務、必要消融（只拿掉新增教訓的離線對照）、研究 owner 裁示及回顧；平台 memory 不會自動把它變成已證的持久學習。

## 11. 未證明與後續交接

- 沒有可攜包產生器、兩平台接頭、教訓匯入器、可信撤回索引或自動同步的實作；Claude 帳號→Code 單向同步已有官方說明，但研究 repo→plugin 發佈、目錄更新頻率、釘版與核准鏈尚未驗，本票只新增這份設計。
- 沒有上傳、建立或變更 Claude skill／Project、ChatGPT Project／GPT／plugin；既有同步資料只讀，沒有平台原生讀回，不能宣稱發佈成功。
- RS-6 與 RS-8 已交付 BLOCKED 結論及未驗方法卡，仍沒有實跑。RS-8 已核材料，不代表本票重驗原件 bytes，也不證隔離、暗考、方法勝出、L2b（多方法真實比較）或 L3（教訓影響後續行為）。
- 官方文件支持的是一般產品能力；本人帳號的方案、工具開關、模型後端固定、實際視窗／檔案容量、訂閱餘額與隱私設定均未查驗。
- 未跑兩平台比較、來源匯入重現或完整重建；聊天研究品質非劣、跨案泛化、成本減少、人工省時、長期錯誤率改善與穩定 self-evolution（持續驗證後改版）均未證明。
- P4 的 JC-22／JC-23 可攜交件、四週基準完整性、Node 在聊天端可跑、暗測試保密與原始 reviews 可重抽均未驗；P4 自決落地，研究／工程紀錄與核准仍分域。
- 沒有操作正式機、測試機、每日管線、FinMind、部署或下游正式引用；PR／proof／CI／接受本設計都不能代替它們。
- claude.ai/code、Claude 新版 Projects beta 的 repo 工作階段、ChatGPT Work／Codex 另類執行面未評估；不因可能可執行 Git／validator 就當成已授權正式研究端，需要本人另案治理裁示。

### 已知待決（第二輪複審）

以下保留為另案設計／文案議題，本票未實作或宣稱已驗；依本人最後一輪指示收件，不以此授權啟動實驗。

- `m-a`：開發端 Claude Code 基線也可能讀到帳號同步的 skill／plugin。共同設計已有「不載全域 skill」要求，但本規格尚未選定以 `syncClaudeAiSkills`／`syncClaudeAiPlugins` 設定收據或不同步帳號來具體驗證；實驗前由環境維護者補齊，未驗不能稱隔離成立。
- `m-b`：發佈收據證明發出去的內容，不能單獨證明已安裝副本未被改動。只有收據而無實際 bytes 比對時，不宣稱完整性已驗；組織唯讀發布路線如何另立驗收證據，待發布實作案決定。
- `m-c`：C2 的直接分享 skill 也有下次使用自動更新，與 plugin 有同類風險。§4.3 的凍結策略尚未把所有分享 skill 路線逐一驗完；實驗前維護者須核實，不能假定只停 plugin 就能凍結全部方法。
- `m-d`：部分介面／工程術語的首次中文解釋仍可補齊，屬文字 minor；本票保留此已知限制，不藉文案整理再改方法或擴大平台範圍。
- `m-e`：P4 出處已澄清為「初步分法與預計交件」，不當成正式交付承諾；P4 實際產物仍待另案驗收。

下一張實作任務應引用本文件固定 SHA、RS-6／RS-8 結果與研究 owner 的具體裁示，先做一張卡與最小文字包、核發佈鏈及載入讀回，再決定是否授權 §10 的比較。交接只需本文件、RS-6 方法卡／結果定位、P4 自身介面版本與尚未通過的門，不必重抄整段對話。
