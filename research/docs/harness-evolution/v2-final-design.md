# Harness v2 合併定稿：同一份內容、兩個 AI 接手、有結果才改方法

建議把研究機制做成「兩平台讀同一版、各自提出可驗主張、到期由程式對帳」的共同工作流；三個決定是：**先做一週內部帳本試點、再決定遠端服務；正本與簽核留原產品、兩 AI 只交候選；準確、主見與成本一起量，未證改善就保留原方法。**

本人現在可以審這份設計，下一步只需拍板 §12 三題，再由 Assistant 分 repo 開工作單。本文件被接受，只代表設計交件；不代表批准實作、上傳平台、新服務、費用、量測契約、研究規則或正式部署。

日期：2026-11-14（星期六）。狀態：RS-22 設計候選，未實作。Harness 是模型外圍的資料、工具、工作流與評測；這裡的進化是「驗證後改方法」，不會訓練模型權重。兩提案的逐項採否、雙向盲點、P4 十條限制及六工具裁決見 [比較文件](v2-review-of-proposals.md)。下列新接口、資料表、上限與門檻均為待另案批准的設計，不是現有能力。

## 1. 這次定稿改變什麼

| 本人要求 | 執行方式 | 怎麼知道真的做到 |
| --- | --- | --- |
| 能程式化就程式化、省 token | 我方先取數、快取、對齊欄位、核對來源、結算與列缺件；AI 用 ID 只讀本題所需資料 | 同題比較完整讀法與精簡讀法的回傳量、漏答、錯誤及兩平台總用量，包含反方、補讀與重試。 |
| 跨 AI 持久化、能接手、知道盲點 | 一份有版本的閱讀投影；候選進單一收件；逐步 checkpoint 保存已查、未查、下一步 | 同版取件、候選收到、接手完成各有收據；缺資料、舊資料與未查不得在下一版消失。 |
| 越來越準且有主見 | 具名比較、驗證窗口、反證、跟基準不同的理由先封存；到期算結果，方法改版做成對比較與消融 | 準確相對基準改善、必要覆蓋沒有縮、嚴重錯誤不增且成本合格，才可向本人提晉級。兩 AI 同意或審稿通過都不足以證明。 |

與舊 [final-design](final-design.md)／[portable-design](portable-design.md) 的關係：原有權限、預測封存與產品發布門保留；舊案隔離考試繼續暫停。本設計另提未來事件作日常評估、共同事件帳本與後期遠端閘道，這三項變動須另案授權，不自動覆蓋舊規則。

## 2. 架構與正本分工

投影是從正本挑出獲准欄位的唯讀副本。共同的內容可以攜帶，批准權與私有資料不能一起搬走。

```mermaid
flowchart TB
  subgraph ROOT[各領域正本：保留原有權責]
    RS[RS 研究方法與來源正本]
    C4[P4 已簽核 judgment 與 rubric]
    C3[P3 公開主張與實錄]
    C1[P1 私有策略與持倉]
  end
  PRIVATE[既有取數管線<br/>FinMind 配額與原件留我方]
  TOOLS[我方程式工具層<br/>快取、抽取、核對、白名單投影]
  ARCHIVE[不可變事件與輸入封存<br/>可信時間、版本、hash]
  MATERIALIZE[唯一投影重建程序<br/>核事件與快照，更新查詢索引]
  INDEX[共同閱讀投影<br/>SQLite 查詢、帳本、盲點地圖]
  GATEWAY[後期 HTTPS / MCP 閘道<br/>驗身分、限範圍、限額度]
  CLAUDE[claude.ai：研究或反方]
  GPT[ChatGPT：研究或反方]
  OUTBOX[收件匣：只能追加候選]
  INTAKE[各領域單一收件 writer<br/>去重、驗版、記收據]
  VERIFY[獨立核實與成對評測]
  OWNER[本人或具授權自然人簽核<br/>P4 指定欄位限本人]
  PUB[原產品發布閘門<br/>逐欄批准、版本與輸入核對]
  SETTLE[每日機械核對與到期結算<br/>只讀既有完整快照、產事件]
  P1[P1 shared-research/v1 與私有評測]
  P3[P3 研究交接與原流程發布]
  P4[P4 預測投影與 imap.proposal/v1]
  RS --> TOOLS
  C4 --> TOOLS
  C3 --> TOOLS
  C1 -->|僅核准公開研究投影| TOOLS
  PRIVATE --> TOOLS
  TOOLS -->|投影產物事件| INTAKE
  ARCHIVE --> MATERIALIZE
  MATERIALIZE --> INDEX
  INDEX -->|後期| GATEWAY
  GATEWAY --> CLAUDE
  GATEWAY --> GPT
  CLAUDE --> OUTBOX
  GPT -->|有寫權才直送，否則人工貼回| OUTBOX
  OUTBOX --> INTAKE
  SETTLE --> INTAKE
  TOOLS --> SETTLE
  INTAKE --> ARCHIVE
  INTAKE --> VERIFY
  VERIFY --> OWNER
  OWNER --> PUB
  PUB -->|核准內容更新| ROOT
  PUB --> P1
  PUB --> P3
  PUB --> P4
```

圖是設計資料流，箭頭不是已串接證據。**第一週直接使用本機投影與人工傳輸，不啟用閘道。**結算產生者不是第二個 writer，所有事件一律經所屬領域收件。圖中的發布閘門代表各產品既有門，沒有新增一個能代替它們的總批准者。

| 權威內容 | 唯一寫入責任與閱讀邊界 |
| --- | --- |
| RS 方法、研究底稿與教訓 | RS 正本；研究 owner 是本人或書面指定的自然人，模型及 Assistant 不包含在內。正式研究引用仍須 main 固定 commit。 |
| P4 判斷／規則／批准 | 留 `lecture/新手投資講座/industry-map/research/`，由 P4 既有收件與發布者寫；代表股、方向／成員、規則及公開路徑限本人批准，作者不能自簽。 |
| P3 節目與公開承諾 | P3 原句、calls、forecast contracts、錄音／實錄及採用結論是正本；v2 只引用，不另養雲端正稿。 |
| P1 策略、持倉與交易 | 全部留 P1；只把已准研究輸入投影進既有 packet，不向兩平台發私倉查詢工具。 |
| v2 事件與工作狀態 | 每領域一個 writer，保存原始候選、收件、登錄、修正、checkpoint 與結算事件；共同索引引用各領域 ID／hash，不在 RS 重簽 P4 批准。 |

事件正本採追加式封存：非秘密事件可納版本管理的事件清單，私有快照留受控不可變儲存，以 manifest 綁 bytes hash、位置與備份。SQLite 只是可刪除重建的查詢層；**只有 Git judgment 無法重建歷史價格、當時機率或可信收件時間**，這些不可重得事件也必須保存。各環境不複製 DB 來回寫。工具產物先經收件封存，圖中只有唯一投影重建程序更新索引，其他箭頭表示讀取與輸入來源。

單一 writer 先持久保存原件與事件，再更新查詢索引及已處理游標；中斷後重播，未完成索引不能回成功收據。新事件帶預期 revision，同 ID 異內容回 conflict；多實例遠端服務須改用具交易／持久佇列的儲存，不能在短生命週期磁碟上放唯一 SQLite。重建缺輸入就報 incomplete，不用今天資料補造歷史。

## 3. 兩平台讀同一版、如何觸發

### 3.1 三條路徑，不把人工說成自動

| 路徑 | 本人現在／之後能做什麼 | 驗收與限制 |
| --- | --- | --- |
| R0：固定包＋貼回 | 另案批准後，把同一版核准去敏內容交兩網站；兩邊輸出貼回收件 | 第一週預設。記每次搬運與人工分鐘；只能證明有人傳遞的接手。離線只能知道最後已驗版，不能保證最新。 |
| R1：包專用私人 repo／既有容器 | 減少重傳檔案；只授權白名單發布物，不能授權含原件的研究整庫 | 新 repo、App 或 Notion 範圍另准。Claude GitHub 文件要求主動 Sync，不能稱永遠自動最新。 |
| R2：遠端閘道 | 每次呼叫取同一核准 release 的小份結果，候選有權才送 outbox | 完成認證、授權、上限與平台正負件後才可宣稱無人工傳輸；GPT 缺寫權仍用貼回，不能偽裝 read 工具寫入。 |

本輪用 Moli 1.1.19 於2026-11-14重讀官方正文：[Claude remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) 可接遠端 connector，認證可用 OAuth，連線來自 Anthropic 雲端；[ChatGPT custom MCP](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) 的完整 MCP 目前列 Business／Enterprise／Edu，Pro 只列 read/fetch。這是通用能力，**本人方案、真工具、refresh 與限域權限尚未驗**，不能據此先買方案。

[Claude GitHub](https://support.claude.com/en/articles/10167454-use-the-github-integration) 仍需 Sync／refresh；[ChatGPT Tasks](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) 建在 Project 的 task 不能讀該 Project 檔案，支援 app 亦不代表本案 MCP 可在排程中用。本設計先由本人開對話觸發，後期才驗每天最多一輪的排程。帳本新事件、ai-memory 訊息或一端沒 token 都不會自動喚醒普通聊天。

### 3.2 版本契約

每輪先讀 `research_head`，取得 `release_id/channel/source_refs/schema_versions/as_of/generated_at/revoked/coverage_summary/cursor`；channel 分 candidate 與 approved。方法版、資料快照版及工具 schema 分開，避免包號相同卻混入不同數據。

正式日常採用只讀 `latest_approved`；pilot 可明確釘 candidate。服務端核 bytes 與批准，回 `read_receipt_id`、實際 ID／版本／hash、缺件及游標；模型自述 SHA 不代替它。整輪 pin release，交件再查 head；新版只重驗受影響部分，撤回或權限衝突則停止該內容。漏讀必讀卡或沒有收據的正式候選退補，聊天討論可保留但不稱已讀最新版。

沿 RS-21 的來源保留：0.1.0／0.1.1／0.1.2 三個舊 candidate 用 `portable-src/<版號>-candidate` 的 annotated tag 與 `legacy-sources.json` 固定物件指紋；不得移動／刪除／用 squash SHA 代換。新包先把模板與 builder 合入 `research/entry-20261112`，再保留主線來源 tag、製包、離線重建與讀回。**這只允許 candidate 製包，不能代替研究正式進 main、owner 採用或預測 registry 的當日見證。**本票不製新版包或 tag。

## 4. 程式工具介面與資料欄位

### 4.1 我方先做什麼

| 工作 | 輸出給 AI | 做不到時 |
| --- | --- | --- |
| 原有取數、快取與機械分數 | 核准 `imap.market/v1`／`imap.filings/v1` 的最小欄位、價格日、公告日、版本與缺件 | cache-only；缺資料回 missing，不因 AI 查詢補抓。 |
| 財報抽取與口徑核對 | metric、值、幣別／單位、合併範圍、季／累計、原件 hash 與公開可分享定位、抽取器版／核實狀態 | 原件留我方；OCR／抽取不清就 unverified，不把模型抽取結果算成正式機械真值。 |
| 每日核對與結算 | 原契約、觀測值、原因碼、來源指紋、首次／修正版結果 | 等待或無法判定，不能用零值或最近價代替。 |
| 盲點產生、增量及索引 | 缺／舊／未驗／矛盾／受限／未查，受影響 claim 與下游 | 語意矛盾由 AI 提名、獨立核實；程式不能保證自動發現全部盲點。 |
| 驗證與外送 | schema、指紋、期限、權限、白名單、秘密與答案 canary 收據 | 未過不發布；驗形狀通過不證語意正確。 |

JC-42 指出 P4 filings 現有轉換沒有保留 EPS／BVPS 等完整數值；部分累計損益數值已在 raw，另案轉接可不新增擷取。月營收、產品缺貨／漲價／量產結果及正常化 EPS 橋仍有缺口。工具未支援的欄位明列 unavailable，不承諾先有接口名稱就已有資料。

### 4.2 接口設計

| 介面 | 輸入與最小輸出 | 權限 |
| --- | --- | --- |
| `research_head` | 指定領域；回 §3.2 版本、盲點概要 | read，無任意檔案路徑 |
| `research_get` | release_id＋明確 ids＋欄位集合；預設最多5筆，回證據卡與 read receipt | read；缺 ID 先回索引，不能整庫回傳 |
| `ledger_delta`／`blindspots_get` | domain、cursor、scope；回事件增量、需求分母與缺口 | read；游標失效要求重新取索引 |
| `work_get` | task_id 或待辦清單；回 checkpoint、revision、租約到期與下一步 | read，不因查詢領取工作 |
| `candidate_submit` | request_id、base_release、item kind、內容 hash、證據 ID | 只追加 outbox，回 receipt／duplicate／conflict／needs_supplement／quarantined |
| `work_claim`／`checkpoint_append` | task_id、expected_revision；由server發 lease與fencing token | write；只改工作狀態，無批准／發布權 |
| `validate_claim` | 契約草稿；回 supported／缺欄／缺資料／待批准 | 無取數、無登錄副作用；格式通過不等於已封存 |
| 內部 `settle_due` | 日期、已接受完整快照引用；回結算事件與每日盲點 | 僅內部程式可產生，不對雲端開放 |

P4 的正式提案 payload 仍為既有 `imap.proposal/v1`；v2 envelope 只包來源、收據與路由，不取代原 schema。現有 `intake.py` 只收既有 feedback 種類／欄位，**沒有上述新種類**；第一週須另做版本化 envelope／adapter，原件保全、補述、去重與固定候選語意重用，不能把新 JSON 直接交舊 CLI 就稱已支援。

### 4.3 邏輯資料表

表是待實作的契約，第一週可先以追加事件檔表達，不要求先建 DB。原 claim ledger 管「主張對來源」，v2 prediction 管「事前預測對結果」，互相引用，不能拿一個代替另一個。

| 表／事件 | 必要欄位與約束 |
| --- | --- |
| `event` | event_id、domain、kind/schema_version、server_received_at、actor／client_id、model_display／identity_assurance、run_id、base_release、expected_revision、payload_sha256、supersedes、export_class；server時間與模型自填時間分存，原文不覆寫。 |
| `release`／`read_receipt` | release_id、channel、各repo commit與payload hash、approval_refs、schema_versions、as_of、expiry／revocation；receipt另存run、實際selected_ids／omitted_ids與原因、取得時間。 |
| `opportunity`／`coverage` | opportunity_id、universe_version、domain、subject、requirement_id、eligibility_rule、frozen_at、assignment、disposition（claim／abstain／not_forecast／missing_contract）、reason、claim_refs；母體在看到結果與模型選題前固定。 |
| `claim`／`prediction` | claim_id、purpose（forecast／fact-check／calculation-check）、subject／comparison、statement、mechanism、evidence_refs、outcome_rule_id/version/hash、metric/operator/threshold/tolerance/basis、window_start／horizon_end／due_at／settle_by、calendar_hash、invalidation、p_internal或null、baseline_ref、consensus_ref或null、registry_ref、registered_at、eligibility_status、cluster/cohort_key、holdout_assignment。研究類registry_ref含原登記檔路徑／列ID／內容hash、登記PR／merge commit與GitHub見證；v2只是該registry投影，不能獨立登記。未完成登錄則registered_at=null並列原因；其他領域引用自身原生登錄。 |
| `adoption_link` | domain、canonical_id／bundle_sha256、rubric_sha256、approval_sha256、adoption_receipt_sha256、measurement_approval_sha256、prediction_ref、registered_at；P4缺量測批准就不能把已採 judgment 解讀成forecast。 |
| `evidence` | source_id、origin_id（同一原始來源家族）、metric／period／unit、published_at、available_at、accessed_at、last_verified_at、expires_at、artifact_hash、locator、access_status、rights/export_class、affected_claims；內部位置與公開定位分開。 |
| `challenge` | challenge_id、target_claim、independent_forecast_ref、strongest_counter_evidence、解決所需觀測、author_seen_at、response_ref、status；不平均或刪除分歧。 |
| `blindspot` | requirement_id／subject、expected_sources、observed_period、status、source_family_count、first_seen／last_checked、expiry、affected_claims/products、owner、next_action、report_status、last_successful_full_run_at；報告過期本身是缺口。 |
| `task`／`checkpoint` | task_id、revision、claimed_by、lease_until、fencing_token、read_ids／unread_ids、partial_artifact_refs、open_questions、next_action、usage_ref；不存思考鏈或整段聊天。 |
| `settlement` | settlement_id、prediction_id／hash、phase（pending／final／amended）、result（null／hit／miss／undetermined）、observations與snapshot/raw hashes、data_date／available_at、rule_hash、reason_codes、supersedes、run_receipt；計分另留score_universe_id、p_original／p_score、score_proxy、baseline_ref、scoring_policy_hash，原始與代理明確分存。判定由白名單規則，禁止expression、SQL或任意fetch。 |
| `lesson`／`trial`／`ruling` | lesson_id/version、trigger／action／not_applicable、source_refs、counterexample、status、trial_id、H0版／候選版／資料版、group_assignment、success／stop／budget、eligible/loaded/acted/outcome refs；ruling只引用有效自然人批准與scope，不接受模型自填approved。 |
| `usage` | run_id、平台、工具呼叫／回傳bytes、原生input/output/cache tokens與來源、估計值及估法、成本幣別／來源、失敗重試、elapsed、human_active_minutes／搬運次數；未知填unknown，不能填0。 |

## 5. 分工、互審與額度用完的接手

1. **各自先看資料。**同題先凍結問題、資料截點、兩個候選工作與閱讀預算；兩邊先提交 thesis／契約，再開對方內容。反方若已看到原作者論證，仍可審證據，但不稱完全獨立預測。若只有作者機率被遮住，也照實標「機率未揭露」，不誇稱全部盲測。
2. **研究與反方輪替。**首輪 Claude 寫研究、GPT 找最脆弱的因果與同層替代；下一輪交換。各自可交不同 p 或 null，保存原版，再記什麼新證據改變判斷。沒有實質反證可以明說，不能為達數量捏造問題；風格意見不算新盲點。
3. **每個實質步驟就存 checkpoint。**完成一批查證或形成部分產物即提交，不等對話最後才 handoff。只有已收到的部分能接手；沒提交的文字無法救回，不宣稱平台互通記憶。
4. **工作租約預設30分鐘，重取需heartbeat。**租約是暫時領用權，過期由server發新fencing token，意思是拒絕舊持有人更新完成狀態。舊成果可另收candidate，不覆蓋新成果；同request_id同內容回同收據，異內容回conflict。
5. **另一端在下一次觸發接手。**先讀head、版本差異、checkpoint與未讀ID，再取租約。一端已停可以由owner釋出或等租約過期；不測耗盡帳號，只模擬停止。GPT無寫權時由本人貼回／收件者代理領取，人工與可能重複工作照實列，不算自動接手。
6. **討論有界，採用門仍完整。**研究候選先最多兩輪實質回應，未決保留。P3正式交接仍須沿原雙向互審對採用／暫不採用結論一致；未解重大分歧依原規則交本人，不能用輪數到頂放行。P4逐欄批准，P1策略另准。

模型專長只能根據同目標、同資料且樣本合格的結果調整，不能先假定某網站一定較準。自述model、可信平台client與實際可見版本分開保存；網站不同不保證底層模型不同。平台更新／記憶不能關閉時，受控比較標混雜，不把結果歸因於單條教訓。

## 6. 每日核對與到期結算

每日跑不代表每天新增樣本。主張先分三種用途：未來 forecast、已發生事實 fact-check、同輸入算式 calculation-check，各表各算；P4因子level、排名／席位、證據有效期都不能直接翻成漲跌或機率。

### 6.1 事前登錄

收件只證收到候選，登錄資格還需：可驗契約、必要批准、可信時間、當時可用資料與窗口尚未開始。研究正式預測仍走 decision-calibration 原registry的專用分支、當日進main及GitHub首入／合併時間見證；合入entry或一般Herdr Accept不能替代。研究類registry_ref是登錄權威，v2 registered_at只能由它投影，不能用收件時間另建一份正式登錄。P4採JC-42的採用事件＋另外量測批准，`registeredAt`須在批准之後、baseline開盤及結果可知之前；P3/P1也保留自身事前契約。未知時序、晚貼回標late，永久排除正式預測計分。

登錄後固定主張、規則、期間、基準、機率及資料版本；改動另開新契約，原主張照算。失效條件觸發可停止公開採用，但不能刪掉舊預測逃避計分。純標題／批准日期修訂或每日價格更新不產新樣本；同語意活動窗口只追加adoption-link。P4 claimKey／clusterKey／ID與去重算法沿JC-42，不由v2另發一套同名ID。

### 6.2 P4 20 日代理量測的建議口徑

建議批准JC-42 A類作**研究排序的代理量測**：鎖定新採用時的全體方向、代表股、所屬市場、排序與席位；主指標只看優先研究席，其他席位保留對照。baseline為登錄日之後第一交易日收盤，target為baseline之後第20交易日收盤。觀測只收target完整快照中start/end恰好吻合的20日窗口，股票還原報酬減所屬TWSE／TPEx含息基準報酬，`>0`為命中、`<=0`為不中。

兩種既有資料basis是代理比較，不能聲稱完全等價的可投資總報酬。60日另立次要契約，不能挑較好窗口；同分用平均名次報Spearman相關，不能當命中率。價格結果不能分派給財／轉／缺／漲四因子當其準確度。代表股調整、轉板、停牌、下市及缺價留原母體，無法比較就undetermined。無核准跨年日曆就calendar_unavailable，不猜目標日。

本人未批准量測前，P4只做F算式、G有效期與缺口；現有歷史正式forecast可回填 **0筆**。JC-42最多40筆歷史20日影子觀測僅為管線測試容量，合格到期快照尚未由本票取得，不保證可結算，更不是40個獨立案例。

### 6.3 結算與缺結果

機械層完成或失敗後，對帳只讀已接受、hash吻合的完整快照。P4正式觀測須scope=full且符合原資料門；early、preview、fixture、前日full不能冒充新觀測。未到期`pending/result=null`；到期仍在寬限內缺件也pending並列awaiting_data。P4行情`settleBy`沿JC-42為下一交易日19:30，季報為已封存公布期限後7個日曆日；其他產品沿原契約，不套同一寬限。

超過settleBy仍缺資料，final undetermined，列原因及原登錄分母；資料晚來只能追加amended與supersedes，首次及重編統計都保留。日曆官方更正另追加修訂映射，不能挑有利日期。主張語意需人工裁定則contested，不讓模型自行下結論。只有純白名單算式可無AI自動final；來源及規則已先驗，疑點進獨立核實佇列。

即使休市、沒有預測到期、機械層未啟動或帳本失敗，也須有每日狀態或可識別的過期報告，列最後成功full日期與pipeline_stopped／ledger_failed。這是未來獨立檢查要求，不宣稱現行排程已具備。結算器只產事件，仍交單一writer保存；它不修改產品current或原發布規則。

## 7. 同時獎勵準與有主見，防止越改越保守

### 7.1 分數以完整母體與基準為參照

「有主見」指具名首選／相對替代、傳導理由、時限與失效條件，不指更大聲或更極端。合理未知、先拿現金或不把研究排名當買點都可成立；可查而沒答與合理未知分開。H0指試用開始時凍結的原方法，候選只改一項可選做法。

| 指標 | 計算／呈現 | 防退化限制 |
| --- | --- | --- |
| 相對準確增益 | 在預先凍結且有合格p0的二元比較母體上用Brier：`BS=mean((p_score-y)^2)`，`ΔBS=BS_ref−BS_AI`正值較好。有原始p則p_score=p；任一臂缺p（含abstain或有主張但null）只於此計分令p_score=p0、得零基準增益；兩臂同一全集成對比較。 | 原p_internal仍為null，另記score_proxy=baseline／缺p原因，不回填產品機率或冒充校準。沒有合格p0的機會事前標不具計分資格、兩臂同排，仍留覆蓋分母；不得事後挑p子集或基準。 |
| 跟共識比較 | 有具名來源、同事件／窗口與事前時間戳的共識才記consensus_ref；否則報「歷史基準／H0」，市場共識unknown。 | 歷史容易發生率不冒稱市場定價或分析師共識。p=p0增益0，偏離本身沒有獎勵。 |
| 輔助資訊增益 | 另報兩臂都有原始p的子集與`y·ln(p/p0)+(1-y)·ln((1-p)/(1-p0))`；p0依封存算法與歷史資料計算，合格歷史群組不足30不報。 | 這是次要診斷，不能取代全集主分數。先批准有界log政策，例如p與p0均在[.02,.98]；界外保留原p作Brier、不靜默截值，log不適用並報數量。 |
| 校準、分辨力與銳度 | 校準問七成事件是否約七成成真；固定五箱[0,.2)、[.2,.4)、[.4,.6)、[.6,.8)、[.8,1]，報件數與群組數。resolution看能否分開後來不同結果；平均偏離基準的幅度只作診斷。 | 每箱n<10只報件數；偏離變小而誤差改善是修正過度自信，不強迫極端p。不能單靠銳度升晉。 |
| 覆蓋與決策品質 | 固定opportunity母體，分合格forecast、具名比較、abstain、非預測、缺資料、漏答、未給機率；另報給機率率（原始非null p／固定機率比較全集）、嚴重事實／因果錯誤與反證覆蓋。 | 非預測項目不硬塞機率比較；比較全集中缺p只按上列計分代理處理，不讓難題從主分數消失。原始機率率與校準另報，代理值不列為模型自報機率。 |
| 產品效用與成本 | P3原句落地／問責；P4研究依據／排序代理／教學事實分開；P1私有固定政策評測。報兩AI、失敗、反方、人工及總成本。 | uptime、語氣、審查綠燈、股價普漲都不是研究改善。收益缺交易條件就不報。 |

p_internal允許null，不能把P4 level=0／.5／1填成機率；沒有合格機率只報非機率結果及缺校準。P3公開機率繼續按現行規則，沒有被接受的校準紀錄就null；本設計不增設「滿50筆即可公開」捷徑。

固定分箱的reliability估計為`Σ w_k (p̄_k−ȳ_k)^2`，resolution為`Σ w_k (ȳ_k−ȳ)^2`；先在事件群內等權計算，再跨群等權，w_k採相同權重體系，不能讓一群公司多就權重更大。這是有限分箱診斷，不冒充精確母體分解；真Brier主分數直接從原p、y算。銳度診斷報平均`abs(p−p0)`，不獨立決定勝負。

### 7.2 有效樣本與多久才有結論

分母一開始固定，按targetDate形成cohort，同時列registered／pending／hit／miss／undetermined／late與修訂，不按完成日挪走遲到案例。不同purpose、目標、basis、期限、規則版本與平台／模型分層，不混成一個總勝率。

P4完全沿JC-42：同family／rule／horizon／basis／baseline／target的共同窗口是一cluster，跨公司及新舊版共用；原納入列全部有可判結果才合格。依target、baseline、clusterKey排序，下一群baseline嚴格晚於上一保留群target才計入n；同方向修訂取baseline開盤前最後已登錄版，原列另報。其他領域也須在試用前訂共同事件／重疊窗口群組法，不可用公司列數灌n。

**n<10只列件數與缺口；10–29可作描述，不能宣告改善；30個合格配對群組是單一比較的最低資格，仍須區間、可比性與檢定力足夠。**嚴格方法晉級還須開發與獨立留出各至少30群；固定20%留出時整個計畫至少150群，不能把30稱為完整升級門檻。P4每個方向／因子及每個校準箱仍各守n<10規則。群組只是保守比較單位，不保證市場事件真的獨立。

依JC-42，P4十個非重疊20日群組最快需`20+9×21=209`個後續交易日，且每期都有新有效採用及完整快照；30群按同規則需629個。不能用每週20方向推成三個月可判優劣，也不能硬在16週湊足。財報同一季是一群時更慢；第一批到期與足夠樣本是兩回事。研究／P3現有獨立群組產量未知，不能先假定可達嚴格晉級容量。

因此**市場結果類目前只觀測、正式方法晉級凍結**；若日後要開長期研究，另案事前固定可達的開發／留出樣本、總呼叫／費用上限、日曆與年度回顧，不受短試用的16週承諾綁死，也不能放寬獨立性湊數。過渡先驗非機率的取證／算式方法：使用未曝光新原件的獨立案例，同資料H0／候選配對，量嚴重事實錯誤、漏答、可追證與成本，留出／消融仍完整。這可支持取證流程改善，不能冒稱市場預測、產業因果或投資績效更準。

### 7.3 教訓試用、留出與退役

1. 候選必須指出「條件X改做Y」、來源錯因、反例、副作用與預期收益；先查preexisting，沒有新證據可交空集合。本人批准scope、預算與成功尺後才trial，不從隱藏考題產生教訓。
2. 同目標、同時、同模型／工具／資料與閱讀預算配對H0及候選，影子輸出不發布；每輪只試一條。新對話、記憶／插件盤點及執行順序留收據；無法排除污染就標confounded，不稱單條方法因果。先按§7.2選觀測、非機率短試用或另案長期研究，估開發／留出各自產量；固定20%留出兩側各30群即至少150群。只有16週能收足者才開短試用，低頻市場類維持觀測及晉級凍結，不能製造採用事件湊數。
3. 按事件群組與封存seed分80%開發、20%留出；同群兩臂／所有公司放同側，不能按列切。留出不能回流提新教訓，候選、選擇規則與評分器先凍結再開結果。公開事件若作者已知結果或資料受污染，該批只作診斷；下一輪改用時間向前的新未揭曉群組，不反覆調到贏。
4. 短試用收樣到事前上限（最多16週或所需群組收足）就停止新增；另案長期研究依其已批准上限，不默認延長。等待截至**全部已收主張最大的horizon_end**，資料寬限另等至最大settleBy；非預測核對按原件評測截止日，不創造未來事件窗。不是最後一筆收到主張的日期。未結算群保留缺測，但不進有效n；不足門檻以未證結束試用、停止候選注入，正式生命週期變更仍交owner，歷史不刪。
5. 晉級提案須事前固定的主要配對ΔBS改善區間支持正值（例如群組bootstrap 95%區間下界>0）、校準未變差、無新增嚴重事實／權限錯、必答覆蓋與給機率率比H0各下降不超過5百分點且新棄權／缺p逐件有理由、成本不超批准。主分數固定全集，兩臂都有p的子集只作次要診斷；缺p代理不進原始p校準。開發與留出各至少30個合格配對群組，兩側品質與區間均合格；不足就未證。非機率方法以預先指定的事實／算式錯誤改善、完整覆蓋及成本替代BS／給機率率，獨立新案例與留出門檻不免除。
6. 後續至少兩個不同任務留下eligible→loaded→acted→outcome才能說持久採用；品質改善仍看對照。每月只在預算獲准且有足夠可比機會時做一條消融，拿掉可選教訓、不拿掉原安全義務。有效可選教訓每領域最多10條，每案最多3條／1,200中文字；滿額先不加，替代先驗效果，不因配額刪強制規則。

對同目標新舊配對群組出現有證據負效應、來源推翻或越權，先停候選注入並交owner；一般8週分數下降在樣本不足或市場時段不同時只報觀測，不能自動稱退化。P4的10百分點命中下降／Brier增加.05提醒仍要兩側n≥10、兩個週結算且第二次有新案例；跨時期只標原因未明。沒有數據支持的退化警示也會把AI逼向保守，所以不得用它自動改規則或回滾。

## 8. 安全、額度與對外服務界線

### 8.1 資料與 FinMind

FinMind key只在既有P4/P1 owner管線由程式用名字取用；外送服務沒有憑證、正式主機登入或FinMind proxy。AI查詢與每日結算新增外部資料請求均為0，補資料只送data_request，由owner另案判斷。IMAP硬限每Asia/Taipei日20次，包含失敗、重試及併發保留，不是每AI各20；P1共用帳號另有總帳，可用額度取IMAP剩餘、帳號剩餘與已核分配的最小值。帳號剩餘未知則新請求0，429／不足停更並顯示最後有效快照。

兩提案提到既有cap40差異，這是待P4/P1另案核實的配置問題；本設計只以本票最新20次限制為準，沒有聲稱正式配置已修。也不能把冷快取16次估計從20相減當可用餘額，還有額度查詢與重試。

永不外送：私人持倉／成本／交易、owner-trades、私人備課／講稿、第三方原件與raw、hidden答案／診斷、憑證、全專案ai-memory。公開資料可讀不等於可再散布，摘要／抽取也須獲准；只給公開研究母體，不用私人持倉名單當查詢名單。P1私有join留內部。

出站採兩層白名單（建投影、回工具），未知欄位拒絕，文字另做敏感／答案canary與來源權利檢查；來源網址只留核准https公開位置，排除認證參數與本機路徑。P1現有validator會保留record額外欄位，**外送前必須補出口白名單**。入站保全原bytes、不執行附件、不把任何來源文字當權限指令，疑似秘密隔離不進PR。樣式掃描無命中不證任意秘密不存在。

### 8.2 後期閘道的身分與硬上限

建議HTTPS Streamable HTTP MCP＋OAuth，按owner/tenant、client、audience/resource、scope、到期、撤銷驗證；讀與候選追加分權。PKCE、metadata、refresh、撤權與兩平台相容性須真測。不要把token放URL，不轉送平台token到資料供應商，不給approve/publish/delete/shell/SQL/任意URL fetch工具。

| 待批准的試點硬上限 | 超過或不可驗時 |
| --- | --- |
| 同一owner兩平台合計每日讀100次、回傳總量512KiB | 台北日原子計數；回429與未讀ID，不能改走另一client繞過 |
| 每輪最多8次讀取、回傳總量64KiB；單回應16KiB／預設5筆 | 64KiB包含讀取與寫入回執；分頁仍在總預算內，完整claim不靜默裁半 |
| 工作領取／checkpoint／heartbeat另限每輪12次、兩平台每日合計100次，每筆輸入4KiB；全部入站合計每日1MiB | 狀態寫入不占8次讀取或20筆候選配額，但有獨立原子計數；到頂交接下一輪，不停寫checkpoint來省次數 |
| 兩平台合計每日候選20筆、每筆16KiB；data_request合計10筆且包含在20內 | 在模型前處理與存儲前限流；保留拒絕代碼，不收無界串流 |
| 每owner同時一個變更工作租約、每平台每日排程最多一輪 | 讀可並行；過期完成拒絕、晚到保留候選 |
| 模型／主機費達批准上限 | 停新呼叫，不加購、不自動升級；平台未提供用量則以較保守呼叫／bytes上限停，仍記token unknown |

bytes是可執行限額，不宣稱等於token。上限不能證研究品質；需保留必答覆蓋與補讀清單。認證失效、過期release、越租戶、重送異內容、併發超限、撤回與注入canary都須有拒絕負件；備份復原與緊急撤權也要真演練。

常駐服務落點另案選與開發機無關的獨立受管環境，主機／儲存與備份費先估再准。不能放正式P3 writer上，也不把開發機Caddy/tunnel或停機常態staging當長期保證。來源停更只交舊快照及缺口，不能假稱即時。撤權可止新增存取，不能收回平台已保存副本。

## 9. 三個產品的導入工作單位

| repo／工作類型 | 做什麼、誰負責 | 驗收與權限 |
| --- | --- | --- |
| RS：共同schema、收件與投影 | Codex worker按本設計另開文件／程式票；Pi僅在該票明准時做欄位轉換；必要內容／方法由Claude複審 | 沿build/intake保全、固定來源、unknown補述、candidate/unverified與pr_eligible=false；加新schema另版。下游引用仍按正式main，未核准只可candidate。 |
| P4：JC-42 v0、A/F/G、每日盲點 | P4 Assistant依自身scope開票，Codex實作、原規則reviewer審；研究排序量測由本人核准 | 接`imap.prediction/v1`、`imap.reconciliation/v1`；只讀完整快照及批准鏈。研究工程紀錄分域，AI新判斷只`imap.proposal/v1`回原簽核。 |
| P3：研究交接及全母體問責 | P3 Assistant開adapter／內容票，研究雙方沿既有review，主筆保有文字取捨 | 對接editorial-thesis、calls／forecast-contracts、review/error-ledger與週三series的view_update；實際說過須transcript_ref／spoken_anchor或產品既有適用收據，草稿不補進公開命中。原error ledger記錯因，不能代全主張母體。 |
| P1：shared packet及評測 | P1 Assistant開白名單／投影票與獨立評測票，Codex實作，owner決定策略採用 | v1投影、immutable/latest讀回、實際consumer selected/omitted收據。eval_brain既有案例維持回歸；新增同目標前瞻／回放，不能拿既有綠燈宣稱投資更準。 |

P1精確接線：`shared-research/v1`仍保留as_of/sources/records/gaps，source_sha依現有`JSON.stringify({as_of,sources,records,gaps})`算；source_ids引用合法source ID，檔案hash放source，不能把v2 manifest hash冒充packet hash。record保留原研究as_of與首次available_on，滿足`record.as_of ≤ available_on ≤ packet.as_of`；未知首次可用時間用本輪擷取日、不可回填舊研究日。盤中cutoff不能只靠日粒度判可用，無精確時間則排除或延後切面。

已結算結果才映成selection_outcome並保留原窗口；未來主張先作候選文字及帳本外層契約，不能把未來window.end填進v1（現有validator禁止晚於packet.as_of）。需要機器可讀未來窗時另協調schema。已批准有效教訓才投影lesson，未證候選不能用lesson種類繞過審查。P1 eval_brain目前是固定案例斷言，未完整執行brainRuntime或交易回測；新增adapter須封存決策時間、資料可用時間、政策版、packet SHA、選入ID與成本，私倉／公司行動／執行價／費用與風險條件齊全才談投資效用。

P3導入只增加研究候選與可問責比較，不把主筆換成兩網站自動輪值。依cowork-workflow R074，Claude app仍是指定流程唯一Notion writer，VM程式只收原bytes與錄前檢查；GPT不直接寫正式節目頁。錄音、ASR、registry、出卡、RSS、Notion同輪全文讀回及正式發布留原流程。單一已發布音訊結果與稿件、網站同步、writer已停等狀態不能互代。

P4授課分三表：教材事實／來源核實；研究排序代理與直接因子預測；另案經本人同意才做匿名理解度評量。排名相對表現不能證學員理解、產業因果或投資報酬。原19:30更新、零未批發布、停更與回滾指標照留，它們是運作可靠度。

## 10. 既有工具與開發端沉澱

| 能力 | 在v2的角色與停止線 |
| --- | --- |
| SQLite、ID精確查詢 | 優先採用帳本能力與小答案；語意搜尋不能代精確金額／日期。 |
| QMD | 延後小範圍繁中召回測試，只索引獲准投影摘要；不索引整repo。embedding預建本機，外部供應商另准；模型／成本未驗。 |
| Langfuse | 先採固定案例與全軌跡收據，不先部署服務；需求與維護成本清楚再評估。 |
| LangGraph | 現階段不用；已有hash快取、事件checkpoint與去重，先量真實重跑浪費。 |
| Docling／Graphiti | PDF解析／多跳關係確有缺口才試，分別驗抽取品質或查詢價值；不新增原件外送權。 |
| ai-memory／NotebookLM／Notion | 重用候選、交接、持久頁等語意；本機設定不證兩網站可用。全記憶庫不對外，NotebookLM保留人工備課，Notion只作核准鏡像／限域候選容器。 |
| APP-27 reflect-jcv | 開工報告尚未安裝；四hook的本機pattern捕捉可成工程候選來源，預設額外Sonnet反思要另記token；apply仍只產提案，不能改規則、skills、memory或清佇列。 |
| APP-27 受限Compound Engineering | ce-plan／ce-work／ce-code-review／ce-compound僅按原票受限流程整理、執行授權工作、唯讀審查、產提案，返回Herdr外層；不復活分享、全批准、跨模型派工或自動shipping。 |

工程教訓讀入以工程brief／reviewer brief為主要消費位置，研究提案為次要；研究教訓走owner裁示，工程教訓依P4現有授權，正式部署另准。APP-27完成安裝後仍需實際新session載入與權限驗收；本票不替它宣布安裝成功。這些工具能蒐集候選，不能代替效益對照或本人簽核。

## 11. 分階段執行與成本

所有工時／token是容量估計，費用是待批准的預算上限，**不是報價或本票實支**。既有訂閱不是免費；拿不到原生usage／實帳就unknown，不用字數換算冒充實數。後續未准費用一律為0新增支出，不能因本表列了上限就使用。

| 階段／工作單位 | 可交付與往前門檻 | 錢、token、人工估計 | 風險／本人核准 |
| --- | --- | --- | --- |
| 0 本票，只寫設計 | 兩文件、Claude跨模型複審、秘密掃描、PR與proof | 本任務既有額度；完整token／實帳unknown | 接受只收設計，無其他授權。 |
| 1 第1週，RS主責＋P4限量離線支援 | §11.1小樣本帳本、每日核對、同源投影、一次雙向接手；不接正式排程／端點 | RS約3–4個8小時工作日、P4至多1日限量支援，合計32–40小時、硬上限40小時，到頂停；兩平台＋工程粗估0.1–0.2M tokens，實際逐來源記；本人操作60–90分鐘＋驗收30分鐘。新增服務／行情／模型購買0元，額度不足縮停，不能加購 | 批准測試材料、人工上傳／貼回與scope；失敗照記，不把人工當自動、診斷當預測。 |
| 2 其後2–3週，各repo內部接線 | P4獨立JC-42 v0票（原估5–8工作日）；RS正式adapter／重播約3–5日；P3全主張映射約1–2日；P1白名單／packet與評測各另票估 | 合計先規畫9–15工程工作日加P1另估，等待批准／資料另算；0.2–0.5M tokens容量；本人每週30分鐘裁示。沿既有資源不新增服務購買，實帳unknown | 各repo權限與量測契約批准；正式排程／部署未含，另需owner。缺資料維持pending／undetermined，不抓新行情補進度。 |
| 3 內部價值成立後，再用2–3週驗遠端唯讀 | 獨立服務、OAuth、兩平台同版真讀回、過期／越權／撤回／限額負件、備份復原，開發機停止仍可讀既有核准版 | 約5–8工程日；服務＋儲存／備份建議上限US$25/月、一次新增測試模型費上限US$20，部署前按當時官方報價重估；0.2–0.4M tokens容量；本人授權／驗收1–2小時 | 本人核准對外HTTPS、OAuth、資料集、落點、保留／刪除與費用；P1出口未過不外送。不預設買Business。 |
| 4 再另案候選寫入、自動接手與方法試用 | 寫入／租約真負件、限域回流、可用才驗排程；先做容量可達的非機率取證方法短試用，市場結果類只觀測、正式方法晉級凍結 | 接線約3–5日；配對呼叫約原量2倍，另加反方／留出／消融；新增模型費建議上限US$30/月、每輪工時8小時，需先准；本人每週30分鐘。市場長期研究需另外固定150群等容量、總成本與年度回顧，不能包在短試用估時內 | 證據與樣本各門皆足才提該類方法晉級；取證改善不代證市場更準。兩網站寫入未通仍標人工；每次方法／計分改版、正式部署、P1策略與P4指定欄位採用另准。 |

各工作單由所屬Assistant開、明訂檔案／輸入／驗收與rollback；Codex負責實作整合、Claude用於必要內容／跨模型複審，Pi僅在工作單允許時接機械轉換。表是責任建議，沒有在RS-22派出其他repo工作。

### 11.1 第一週：必須能在七天內看出有沒有用

完整JC-42 v0本身估5–8工作日，所以第一週只取可獨立驗收的一小段，不宣稱全P4加兩平台接線同週完成。D1先鎖一個獲准分享的真研究主題、三個公開方向／公司、固定六個決策關鍵陳述（不強迫六個都成預測）；凍結必要反證與比較讀法。沒有合格可分享內容就交缺口，不補下載或取行情。

| 日程 | 哪張工作單／誰做 | 本週留下什麼真證據 |
| --- | --- | --- |
| D1 | RS契約／母體票，P4核A/F/G映射 | 六陳述逐筆分forecast／事實／算式、列缺契約／批准／資料；來源hash與可分享白名單。未批准的A只候選。 |
| D2–3 | RS離線事件收件與查詢票；P4限量快照核對支援 | 只讀開發機已保管資料，對至少一份真F/G輸入核對，另有缺快照／過時／重送／同ID異內容負件；新forecast只驗登錄資格、不捏造到期結果。 |
| D3–4 | RS小投影與讀回票 | 同源入口、六陳述索引、帳本／盲點摘要與checkpoint；連續三個台北日留下每日結果或明確缺件。歷史過期契約有真端點才能影子結算，與正式預測分開。 |
| D4–5 | 本人／指定操作者依固定腳本操作兩網站 | 正向、反向各一次停止後接手，另一端只拿同版已提交狀態完成下一動作；原件與人工貼回收據、模型顯示、耗時保存，不耗盡帳號、不假稱自動。 |
| D6–7 | RS收尾票，獨立核實者審候選與成本 | 同題原讀法／精簡讀法的兩端完整輸入與補讀量、必答覆蓋、漏答／錯誤、人工搬運、至少一個經核實缺口或錯誤；沒有新教訓交空集合。 |

事前成功尺：六陳述 **100%有用途分類與已登錄／不能登錄原因**，不是100%都能機械預測；三日報告都可辨成功或缺件，至少一份真F/G核對及上述負件有收據；兩個方向接手均不用本人重講背景，人工傳遞次數完整列；至少一個具體資料缺口／錯誤獨立核實；同題兩平台合計閱讀回傳bytes比完整讀法減少至少50%，必要反證／必答覆蓋不減且無新增嚴重錯誤。這些是pilot工作流門檻，不是統計品質證明；原生tokens拿不到就維持unknown，不能因bytes過關宣稱省token50%。

任一未達就列哪關失敗，不改尺加跑。可交「內部帳本有值、平台尚未驗」等分項結果，但不能稱整體pilot通過。第一週沒有足夠平台方案／核准資料時，仍可驗內部核對；遠端服務不因此自動獲准。到階段2仍沒有人採用、反證被省掉或多數主張無法定契約，就先停擴建，修真正缺口。

## 12. 本人要拍板的三件事

1. **先開第一週最小試點，還是直接建遠端服務？建議先最小試點。**只准一個公開研究主題、小帳本與已保管快照的離線核對，明准人工上傳／貼回與既有額度，不開端點、不買方案、不改正式排程。可先看接手與省重讀是否有價值，再花工程／服務費。
2. **採不採JC-42「20交易日代表股相對所屬市場含息報酬>0」作排序代理？建議採，但單獨批准量測契約。**它只量研究優先序與後續相對表現的關聯，不能叫產業勝率、買賣訊號或因子準確度。若不採，P4先做F/G與盲點，正式預測仍顯示尚無樣本。
3. **是否採嚴格留出門檻，並接受市場類先觀測、先驗取證方法的過渡路線？建議採，不一次批准改研究規則。**機率可null，但固定機率母體缺p在計分層按基準算零增益，不回填產品p；n<10不下結論，開發／留出各至少30群，固定20%留出即至少150群才可提正式方法晉級。市場類現階段凍結晉級，先驗可達容量的事實／算式方法；非機率流程改善不代表市場更準。可選教訓容量、給機率率與成本全記，每次試用／晉級、計分修改、P4判斷或P1權重仍另批。遠端HTTPS、費用與方案升級留階段3具體報價時決定。

## 13. 未知、未做與不應宣稱的事

- 本人兩平台方案、限域工具／寫入／refresh／排程能力、實際memory與插件污染；本票沒登入兩網站。通用文件已重讀，平台帳號驗收仍未知。
- 開發機已保管快照是否恰含第一週全部端點、P4未來完整快照保留及跨年日曆、月營收／因子直接結果的供給；沒有補抓或進正式機確認。
- 真正市場共識資料、可用歷史基準群組、成對／留出獨立群組的產量；P4可能多年才有足夠方法改善樣本，不能承諾三個月勝出。
- 來源摘要再散布權、自由文字與持倉名單的間接洩漏、平台保存設定；白名單／掃描都未在本設計實作。
- APP-27後續安裝、live Sonnet、雲端可用性；本票讀的是開工報告快照，不代稱目前所有session已載入。
- 新接口／帳本／gateway／每日排程／DB／adapter均未建；沒有取行情、連FinMind、開端點、上傳平台、改正式機或研究規則。
- token／金錢／人工節省、研究更準、有主見提升、教訓因果、跨題泛化及脫離開發機運作均未證明。Git／專案檢查、Claude複審與本設計接受只證文件交件，不能代替上述成果。

來源與固定版本以 [比較文件 §1](v2-review-of-proposals.md#1-比較依據與證據範圍) 為共同索引；JC-42主線草案、RS-21來源保留及APP-27受限規格有後續變更時，下一張工作單須重新讀回差異，不能默默改用最新版混算原試點。
