建議把共同可攜包升級成「兩平台按次讀同一核准版本、共同追加候選、由產品原有閘門發布」的研究服務；最重要的三個決定是：**正本按權責保留、只發布一份可攜投影；取數與計算留伺服器、AI 專注可否證主張；改進必須經事前封存、結果結算與留出比較，不能靠兩個 AI 同意就晉級。** 本人現在只需評估設計，接受本提案不等於核准端點、上傳資料、付費、改規則或正式部署；第一週另案先驗證兩平台讀同版、接手與少讀多少資料。

# 研究層＋產業地圖 harness v2：Codex 獨立提案

查核日：2026-11-14（星期六）。狀態：**設計候選，未實作、未做平台驗收**。Harness 指模型外圍的工具、資料、方法、評測與權限控制；本文的進化是改進這套方法，沒有訓練模型權重。未讀另一位提案者的 `v2-proposal-*.md`。以下新工具名、欄位、門檻、時程與預算都是提案，不冒充已存在的契約。

## 1. 核對現況後的取捨

### 1.1 原件與權威

| 原件／讀取版本 | 確認的事實與對設計的約束 |
| --- | --- |
| 本 repo 基底 `1415b842e89bb1960eda2841782a13670717b7b5`：[研究入口](../../../RESEARCH.md)、[共同設計](final-design.md)、[可攜設計](portable-design.md) | RS 是研究內容正本；正式研究引用要求 `main` 固定 commit。本任務合入 `research/entry-20261112` 只收設計，不能冒充正式方法採用。舊設計的權限、負件與停止條件不被 v2 自動取代。 |
| [portable README](../../improvement/portable/README.md)、[INTAKE](../../improvement/portable/INTAKE.md)、`build.py`、`intake.py` | 0.1.2-candidate 已有離線建包、指紋與候選收件；仍以人上傳／貼回為路徑。收件 `received` 不等於核實，`pr_eligible` 固定 false。v2 應重用這些檢查語意，另補遠端傳輸與身分，而非重新發明「收件＝採用」。 |
| [RS-6～14 收據](../../experiments/2026-11-harness-r1/README.md)，尤其 [RS-13](../../experiments/2026-11-harness-r1/rs13/README.md)、[RS-14](../../experiments/2026-11-harness-r1/rs14/README.md) | 原件保管、工具隔離、上下文及作者啟動皆曾阻塞；四臂比較未完成，沒有勝出方法或跨題轉移證據。不可把候選卡叫成熟方法。 |
| P1 本機 HEAD `a38a51d3def379b6cbe5bb451ae3464260559169`：`docs/runbooks/shared-research.md`、`api/_lib/shared-research.js`、`src/lib/brainRuntime.js`、`scripts/eval_brain.mjs` | 已有 `shared-research/v1`、來源指紋、固定版讀取與時間截點篩選；內容是不可信研究輸入，不直接改策略權重。`eval_brain` 目前是案例斷言，並非執行完整投資策略或交易回測。 |
| P3 本機 HEAD `8ceef5a87eb070ff410f29fe7e4caf4b7f58f08a`：`podcast/editorial-method.md`、`podcast/cowork-workflow.md`、`podcast/tools/prepare-industry-map-week.mjs` | 已要求具名比較、傳導、失效條件、舊主張問責及雙方反證；已有週三系列狀態與實際口播定位。v2 增加可結算的研究候選，不能取代主筆、錄音／發布狀態或 Notion writer。 |
| P4 本機 HEAD `82376fc16024db93acbfdb5adb85622f4d0d1e09`：`docs/specs/2026-10-08-industry-map-autoupdate.md`；Assistant 同日提供的 `/home/chenkuichen/app/.tmp/harness-v2/p4-constraints.md` | 判斷正本留 P4 `lecture/新手投資講座/industry-map/research/`；IMAP-R003 要求 AI 只能提案、不能自簽。機械數字自動化、判斷逐欄核准。現行成功指標主要量運作，沒有完整的授課判斷準確度帳本。 |

上述是本機原件與 P4 具名補充的讀回，不是正式機重驗。共用環境 `shared-context.py check` 通過，revision 131，physical cwd 是 RS-19 指定工作樹，host 是開發機 `jcv-code-dev`。圖索引先查 `codebase-memory` 與 coverage；P1 brain 與 P3 文件已變、P4 新規格未涵蓋，所以回讀來源，不建新索引、不把舊圖當完整現況。

**P4 額度衝突保留：**補充材料要求 IMAP 每日硬上限 **20 次**，但規格修訂紀錄及既有 review 檔名出現 cap40。本文採本任務最新、較嚴格的 20 次作 v2 上限；沒有聲稱正式配置已是 20，也不修改它。實作前由 P4 owner 核對實際計數範圍、P1 共用帳號與總額度，未釐清不得新增取數。

### 1.2 不採用的三條捷徑

- **兩份 Projects 檔案各自維護：**只適合離線備援；上傳快照會分岔，不能證明讀到最新版。
- **兩個 AI 直接編輯同一正本：**會覆蓋彼此，還繞過研究／P4 簽核。兩邊都能追加發現與提案，但只有收件器能形成有版本的候選，只有有權人能核准。
- **無限反思、多數決或每日加一條規則：**共同錯誤會互相增強，拒絕一切也可能看似少錯。必須測「實際作了什麼、在什麼母體上更好」，保留不加新規則的選項。

## A. 共同最新版：平台能做什麼、不能保證什麼

### A1. 官方能力矩陣

以下官方頁面均於查核日實際取回正文；方案、帳號 rollout 與管理設定未登入驗證，不能由本機 MCP 存在推論雲端已可用。Connector／app 是平台存取外部服務的連接器；MCP 是兩平台可共用的工具協定。

| 能力 | claude.ai | ChatGPT | 對 v2 的決定 |
| --- | --- | --- | --- |
| Projects、上傳檔案 | Projects 集中知識與指示；skill 可上傳 ZIP。這些不是任意本機資料夾的雙向同步。[C1](https://support.claude.com/en/articles/9517075-what-are-projects)[C2](https://support.claude.com/en/articles/12512180-use-skills-in-claude) | Projects 有檔案、指示、專案記憶，也能在對話使用 apps；專案內的 Drive 連結不預先 sync。[O1](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) | 兩邊只裝短入口與離線備援，變動內容按次讀服務；不要每次人工重傳整包。 |
| GitHub | 可選 repo 檔案加入專案知識，但官方要求定期按 Sync／refresh。[C3](https://support.claude.com/en/articles/10167454-use-the-github-integration) | 可按需讀授權 repo；目前文件明說沒有 GitHub synced index，原生 GitHub app 唯讀。[O2](https://help.openai.com/en/articles/11145903) | 可供查固定版來源；不可當「Claude 永遠自動最新」或兩端共同寫入機制。 |
| Notion／既有連接器 | 官方提供 connectors directory，可接遠端工具；能否用某項 Notion 動作，要看實際工具與授權。[C4](https://claude.com/docs/connectors/directory) | 原生 Notion 可搜尋／讀取，沒有 individual sync；部分 app／plugin 可建頁或修改，但依當前連線能力。[O3](https://help.openai.com/en/articles/12532955) | 可作核准摘要與 outbox（候選投遞區）替代入口；不能因名稱有 Memory 就當共同帳本已接好。 |
| 自訂遠端 MCP | 支援 custom connector；從 Anthropic 雲端連到 server，需要可達端點與認證，個人 Pro／Max 及組織方案有不同設定流程。[C5](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp) | Pro 可接 read/fetch；full MCP 目前列 Business／Enterprise／Edu，web only。工具定義變更需管理者更新，與每次讀資料是兩件事。[O4](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt) | 完整雙向方案要有兩端寫候選能力；若 GPT 只有讀權限，採已驗可寫的受限 app，否則明標「接手可讀、回流未完成」。 |
| 排程與事件 | 最新文件指出付費方案的 Cowork／新版 Claude 可遠端排程，電腦關閉仍可跑；舊的本機任務及需要本機資源的路徑另有依賴。[C6](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)[C7](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile) | Scheduled 支援時間與部分 app 事件；建在 Project 的 task 不能讀 Project 檔案。Workspace Agents 可帶工具、排程及 API 觸發，屬 Business／Enterprise 的另一條路。[O5](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt)[O6](https://help.openai.com/en/articles/20001143-chatgpt-workspace-agents-for-enterprise-and-business) | 先採本人開對話觸發；後續若排程驗收成功，每端每天最多一輪。不能把「有 Tasks」推成排程中一定能呼叫本案 MCP。 |
| 記憶 | 聊天／專案摘要便利接續，但自動摘要可能約 24 小時後更新。[C8](https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context) | Memory 與 Project memory 是平台自己的上下文。[O1](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)[O7](https://help.openai.com/en/articles/8590148-memory-faq) | 只放偏好與入口，不放核准、未決分歧或唯一教訓。兩邊記憶不會彼此同步。 |

**重要更新：**不能沿用「Cowork 排程一律要桌機開著」的舊結論；本次官方文件已說明雲端排程。但是這不證明既有 P3 任務已遷移，也不授權搬 P3 正式 writer。本文只把新研究排程列為未來可驗路徑。[C6](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)[C7](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile)

### A2. 一份共同發布物，不強搬三個領域正本

共同包是 **RS 方法＋核准教訓＋P4 核准判斷的唯讀投影**；P4 判斷 canonical 仍留 P4，P1 私人策略仍留 P1，P3 實際口播仍留 P3。它不是第四個可自由編修的權威庫。

建議新增一個單一 release manifest（發布清單），內容包含：包版本、RS／P4／相依產品 commit、各檔 SHA-256、核准紀錄、資料截至日、可用範圍、到期／撤回狀態、schema 與工具相容版本。只有正本核准後，發布器才原子切換 `latest_approved`。候選另有 `latest_candidate`，一般研究不預設讀它。**最新版指最新已核准版，不是最後一筆 AI 留言。**

每次開始或從另一平台接手，必須依序：

1. 讀 `research_head`：回傳 manifest 摘要、`release_id`、資料快照、服務時間、撤回狀態與盲點摘要，不回整庫。
2. 用這個 `release_id` 取必讀方法與相關證據卡；取件回傳固定 ID、指紋、原件定位和截至日。整輪綁同版，避免中途混版。
3. 讀候選／分歧增量與接續 checkpoint，留下「本輪實際取到哪些 ID」的服務收據；模型複述 SHA 不是完整性驗證，服務端須驗原件與 bytes。
4. 交件再讀 head；版本已變就列差異、要求重新比對受影響部分，不宣稱仍是最新。撤回版立即禁止正式採用；歷史版本仍可在隔離回放中重現。

此流程減少人工上傳，但**無法保證模型一定照指示先讀工具**。產品收件端應拒收缺 release receipt 的正式候選；聊天中漏讀就只能說一般討論。服務不可達時可讀已驗離線 ZIP，但須標舊版與時間，不能向本人說「已查最新版」。ZIP 保留作可攜備援與稽核，不承擔同步責任。

### A3. 啟動與接手的真實邊界

兩平台不會看見一筆帳本事件就自行醒來。觸發只有：本人在該平台開對話、本人已建立且有權限的排程，或另行核准的 Workspace Agent API／平台事件。v2 server 只能準備資料、排到期清單、記 heartbeat，不能假裝控制普通消費型聊天工作階段。

建議預設「本人開對話即拉增量」；之後才驗一天一次排程：Claude 先做研究，GPT 隔數小時讀未結工作及挑戰；兩邊也可交換角色。時間錯開不是互斥鎖，鎖在收件端。一邊用盡額度時，另一邊在**下一次自己的觸發**讀到最後已提交 checkpoint 後續做。平台剩餘 token 沒有可靠的共用 API，不用猜它已沒額度；heartbeat 過期只標「未回報」，不能等同 quota exhausted。

每個有實質動作的步驟結束即提交 checkpoint，才不依賴正常結束 hook。中斷前尚未提交的推論不可復原；不能承諾無損接手。若兩邊都沒有可用排程／寫工具，真實最低能力就是本人開新對話觸發、服務讀同版；完整無人工回流仍是缺口，不以複製貼上冒充達成。

## B. 程式化工具層與安全邊界

### B1. 架構與落點

```mermaid
flowchart TB
  C[claude.ai：對話或已驗排程] --> G[OAuth 遠端 MCP gateway]
  O[ChatGPT：對話或已驗排程] --> G
  G --> R[唯讀：核准 manifest／證據卡／盲點／接續增量]
  G --> Q[受限追加：outbox／質疑／checkpoint]
  Q --> I[單一收件器：去敏、去重、版本與身分驗證]
  I --> L[候選與分歧事件帳本]
  L --> V[回原件核實、對抗審查、留出與消融]
  V --> H[本人：方法／判斷與發布範圍核准]
  H --> P[原有產品閘門與唯一發布器]
  P --> R
  P --> P1[P1：shared-research/v1／私有回放]
  P --> P3[P3：研究交接／公開主張結算]
  P --> P4[P4：imap.proposal/v1 簽核／產業地圖]
  S[正式私有層：FinMind 配額、原件、私人策略] --> X[既有程式：取數、快取、抽取、驗證、白名單投影]
  X --> R
  P1 --> T[T+N 結果對帳：程式先算、分歧人工判]
  P3 --> T
  P4 --> T
  T --> L
```

圖示是待建資料流；箭頭不代表本票已串接。產品正式閘門仍各自獨立，研究 gateway 沒有部署、簽核或交易權限。

建議 pilot 只用開發機 loopback 與已保管去敏資料；經核准的雲端測試可先用既有 Notion／GitHub 選定內容，不讓本機開洞。持續服務候選落點是**與開發機無關的受管服務，例如 Cloud Run＋受管持久儲存**，另案估價／開 project。正式取數仍在 `jcv-dev` 的原有 owner 管線；只由內部投影工作推送核准白名單快照到服務，gateway 沒有 FinMind 或正式主機登入權限。`jcv-staging` 停機常態，不適合當常駐入口；也不把開發機臨時 tunnel 當正式依賴。

取捨是新增少量部署與儲存費，但開發機關閉後兩個雲端仍能研究已發布快照。正式來源停更時服務只能交舊快照及過期原因，不能保證即時行情。此落點只是建議，沒有新增服務或接觸正式機。

### B2. 哪些工作先算好

| 程式工作 | 給 AI 的最小輸出 | 不能交出的部分 |
| --- | --- | --- |
| 既有 FinMind 取數、去重快取、公司行動與日期檢查 | 經授權的 `imap.market/v1`、`imap.filings/v1` 欄位白名單快照，價格日、發布日、版本與缺件 | FinMind key、raw body、任意代理請求、共用帳號資訊與用量明細中的秘密。原件再散布權未證明，即使摘要也須先核准範圍。 |
| 財報抽取、期間／單位對齊、累計轉單季、算式重算 | 每格數值、單位、期間、來源頁表欄列、抽取器版本、核實狀態；看不清就 unknown | 不把 OCR 或模型抽取結果直接標 verified；MOPS PDF 與付費原件留內部。要深讀原文但無分享權時列原件覆核工作。 |
| P4 每日分數、報酬、估值及變更對帳 | 既有確定性輸出、方向／代表股版本、這次改哪個欄位、核准／停更狀態 | AI 不在聊天重算正式分數，不改因子或成員，不以「建議」直接發布。 |
| 來源與公開輸出 validators | schema、時間穿越、指紋、單位、重複來源、公開欄位與權限檢查的收據 | 格式通過不代表語意正確；既有完整 validator 不能被一個小版 chat 自檢取代。 |
| 增量、到期與盲點索引 | 與上輪相比新增／變動 ID、要回看的 claims、預定結果日、受影響產品 | 不每輪重讀完整研究庫、逐字稿或私人自由文字。 |
| 到期結算 | 原預測、固定觀測規則、結果值與來源、分數、爭議 | 結果保管區、留出答案不在一般 tools schema；不能從檔名猜到暗題答案。 |

先重用現有工具；若需要新的 parser／adapter，另案寫可重現正負件。摘要只能回答摘要支持的問題，關鍵反證有缺頁時不能用 token 省量當理由刪掉。FinMind 授權與再散布條件未在本票重新作法律判定。

### B3. 給兩平台的介面與上限

推薦 HTTPS Streamable HTTP MCP＋OAuth 2.1；第一次由本人各自授權。JWT／opaque token 的驗證在 server 完成，按 resource audience、租戶、scope 與有效期限拒絕不符請求，不轉送平台 token 到 FinMind。[M1](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) 精確 OAuth metadata、PKCE／client registration、refresh／撤銷及兩平台傳輸相容，要在 pilot 真測；不能只因協定同名就宣稱相容。普通私有 JSON URL 不會自動讓聊天 browser 帶 OAuth，唯讀 REST 僅是已驗 connector 的後端，不貼帶 token 的網址。

工具依資料權限分成兩組：

- 讀取：`research_head`、`research_get(release_id, ids)`、`blindspots_get`、`ledger_delta(cursor)`、`work_get`。`search/fetch` 可當平台相容 adapter，內容回同一固定 ID；不把有副作用的寫入藏成 read tool。
- 候選追加：`proposal_submit`、`challenge_submit`、`checkpoint_append`。沒有 edit/delete 正本、批准、發布、shell、任意 URL fetch、FinMind proxy 或私人帳戶查詢工具。候選在使用者帳本可見，必須回 server event ID；沒有收據就算未送達。

**建議 pilot 每日硬預算（不是現有供應商配額）：**以台北日與服務端原子計數計費；每位 owner 兩平台合計最多 100 次讀取、20 筆候選寫入，每輪最多 12 次工具呼叫、總回傳約 12k tokens 的估算預算。單次回傳上限 24 KiB、單筆候選 16 KiB；預算到就列未讀 ID 與原因，不能靜默截斷主張。固定上限由程式 enforce，token 計數器尚未選定前以 bytes 保守擋，不能把 bytes 宣稱實際 tokens。

**FinMind 上限另算：**IMAP 每台北日最多 20 次，含失敗、重試與併發保留額度，不是兩平台各 20 次；P1 共用帳號必須有總帳，能用的額度取「IMAP 20 剩餘、帳號總額度剩餘、已核准分配」最小值。額度未知則新增請求為零；AI read 永遠 cache-only，不觸發 cache miss 補抓。只允許原有排程取數器單一計數點，碰到 429 或不足立即停更並顯示最後有效快照。沒有核實帳號總限額／付費方案前，不填一個猜測值。

### B4. 隱私、注入與復原

FinMind 憑證只在 P4 指定 env 位置由程式取用；本文不讀值、不搬值、不把 env 或 header 帶進包。私人持倉、成本、交易紀錄、`owner-trades.json`、私人備課講稿、受限原件、hidden exams／診斷全部不進雲端可攜投影；只給公開研究相關公司集合，不以「持有者專用」清單間接暴露持倉。P1 私人 join 留內部。

外送預設拒絕：欄位白名單、自由文字去敏、已知秘密／個資掃描、owner 核准資料集後才發布。引用原件網址也不含帳密或簽名參數。平台訓練／保留設定需本人先確認；關閉訓練不代表資料沒離開本機，OAuth 也不代表資料安全可分享。[O8](https://help.openai.com/en/articles/11487775-connected-apps-in-chatgpt) 即使 connector 可寫，不給它 P3 正式 Notion 頁或私人 workspace 的廣域權限。

輸入與 AI 提案永遠是不可信資料：不執行其中命令、不讓它決定 schema／工具權限、不讓摘要新增研究規則。任意 URL 採取數工作白名單與私網拒絕，避免把工具變成內網讀取器。每天儲存 append-only 事件與版本備份，定期復原驗證；撤銷 connector 能停止新增雲端存取，但不能宣稱刪回已被平台保存的副本。

### B5. token 能省多少

**尚未量測，沒有承諾百分比。** 工作量模型可先驗：同一任務原先讀 80k input tokens，若固定入口 2k＋相關證據 6k＋增量／分歧 2k＝10k，單次「資料閱讀輸入」減少 87.5%；若第二平台還需補讀 10k、兩邊原本都讀 80k，則合計由 160k 降到 30k，減少 81.25%。這是示例假設，不是本次實績，也不含輸出、推理、快取折扣及模型互審。

實驗應用同一去敏材料與同任務，量原始讀法 vs 固定入口＋按需卡片，記全部工具回傳、追問補讀、失敗與兩平台總量。先把第一週成功目標設為「可觀測 input token 至少減少 30%，必答覆蓋不減、嚴重錯誤不增」；拿不到原生 usage 就只報輸入 bytes／字數及耗時，token／費用 unknown，不能以估算宣稱達標。額度節省須和品質並報，壓掉反證不算省。

## C. 跨 AI 帳本、接手與盲點地圖

### C1. 一個收件權威，多個可讀投影

推薦 server 上用交易式事件儲存保存不可覆寫紀錄；pilot 可用 SQLite／單一進程，若部署 Cloud Run 則另選支援交易與備份的受管 DB，不把 SQLite 放 ephemeral disk。RS Git 保存核准方法、教訓與 release manifest；事件 DB 保存候選／工作狀態，定期把去敏候選快照與核准引用匯出。Notion 是生成閱讀投影或受限 outbox，不當第二個可以改寫「已批准」的真相源。

每筆事件最少記：server 指派的 event ID／時間、owner 與 connector client、模型自述及可信度、run／work ID、base release／revision、種類、claim／lesson ID、來源 ID／定位、內容指紋、狀態、前後關係與去敏類別。平台身分由 OAuth client 記錄；模型型號不能單靠自述升格成已驗獨立審查。來源日期、取得時間、可用時間分開。

| 帳本種類 | 要存什麼 | 什麼不能直接發生 |
| --- | --- | --- |
| 發現／主張 | 可驗事實、研究推論、反證、適用域與截至日 | 有來源不等於已核實；推論不能改名叫事實。 |
| 質疑／未決分歧 | target claim、反例、能解決的觀測、雙方各自立場 | 不用「已有共識」蓋掉不同意；不能讓原作者代簽對方。 |
| 教訓候選 | 觸發、行為變更、預期收益、代價、失敗與反例 | 不得直接寫 PLAYBOOK／skill／rubric；不因兩模型按讚變 active。 |
| 工作與 checkpoint | 已查 ID、未讀 ID、暫結論、下一動作、版本、交接狀態 | 不存隱藏思考鏈或完整聊天；以可觀測證據與動作接手。 |
| 核准／結果 | 原有批准 ID 的唯讀引用、固定預測結果、結算來源 | DB 的一個 approved 字串不能替代 P4 有效批准或研究 owner 裁示。 |

併發靠 server 交易處理：候選以 `client_id + request_id + content_hash` 去重；同 request 換內容回 conflict。工作 claim 帶 lease 到期、heartbeat 及 fencing token（過期工作者不能再提交同一工作的完成狀態）；過期接手必須拿新 token。晚到成果仍可保留為另一候選，但不覆蓋已完成成果。狀態更新用 expected revision，衝突退回重讀；free-text 不做自動三方混合。AI 不能刪除對手候選。

若走 Notion 備援 outbox，兩 AI 各建不同候選頁，只在專用容器內；server 逐件單一匯入後才給 receipt，頁面重送靠來源頁 ID／revision／內容 hash 去重。Notion 修改時間不是有效批准或預測事前封存時間；收件與原頁變更分存，不能讓更新頁覆寫舊事件。

### C2. 盲點必須是資料產品

不是「信心 70%」一句話，而是每個方向／公司／claim 與研究必答項的對照矩陣：

`requirement_id → source_id／來源家族 → observed_period → published_at／available_at → last_verified_at → expires_at／事件觸發 → status → affected_claims／產品 → owner／next_action`。

status 至少分 missing、stale、unverified、conflicting、restricted、covered；「未檢查」不能算沒有盲點。程式判日期／缺欄，語意矛盾由 AI 提名、獨立核實。摘要可問「這條產業鏈缺哪一層」「哪些結論只有同一份新聞轉載」「下週授課哪些主張到期」；每個回答附分母、缺什麼、影響哪個結論、誰負責補，不把網路搜不到寫成事件不存在。

優先順序按**是否可能改變首選／因果、已到期、下游即將使用、核實成本**排列，不靠自報 confidence 排名。新研究先輸出完整 coverage，包括反對首選、同層替代、非持倉公司、未入選／放棄案例；避免帳本只越養越多熟悉的支持材料。只要盲點未解就帶到下一版，不能在摘要中消失。

### C3. 已裝工具的可重用程度

本輪只讀 skill 說明與設定的 key／transport，沒有啟動服務或讀 secret 值。

| 本機發現 | 可重用 | 還缺什麼／結論 |
| --- | --- | --- |
| `~/.claude/skills/ai-memory-{messaging,durable-pages,handoff,learning-maintenance}`；Claude 設定有 ai-memory v3.3.3 的 stdio 命令 | messaging 的明確 scope／pop；durable pages 的 expected page ID／section hash；handoff 對中斷 session 的提醒；learning 的 proposal approval 語意 | stdio 是本機程序，不會直接出現在兩個網站。hooks 不會自動捕捉雲端對話。要另做遠端認證、租戶隔離、受限 schema；不可直接把整套 wiki edit／auto-improve 工具暴露。 |
| ai-memory messaging | 可作事件／收件語意參考 | send 只排隊、不啟動 agent；本案也沒有用它發訊息。不能稱跨平台自動喚醒。 |
| ai-memory handoff | 可作短接續摘要 | 通常在結束時建立、單次消耗；quota 中斷可能沒有新 handoff。所以 v2 額外採逐步 checkpoint，不依賴它作唯一接續。 |
| `~/.claude/skills/notebooklm` | 可作人工資料庫查詢與來源定位的輔助研究 | 本機 Python／瀏覽器登入與 cookie、文件上傳依賴，不是兩雲端共用正式 MCP。skill 自述的免費額度非本輪官方驗證，不拿來估服務可用性；不搬 cookie、不自動公開原件。 |
| Claude 專案 Notion HTTP MCP、Codex Notion stdio 設定；已裝 plugins 含金融研究套件 | 現有 Notion 能力可能供 outbox／閱讀投影；金融 skill 的方法可審核後做純文字參考 | 本機設定不證網站已授權，也不證 Memory 可跨平台。Notion 官方 MCP 列讀寫工具，但仍須在兩個真正網站各做一次限域建立、讀回、撤權驗證。[N1](https://developers.notion.com/guides/mcp/mcp-supported-tools) |
| 0.1.2-candidate build／intake | 同源產出兩入口、hash、去敏／衝突收件及候選狀態 | 不直接外掛現有 CLI 當 web API；需另審身份、大小、併發、鎖／儲存與 remote receipt。RS-17 CLI 彩排不是 claude.ai／ChatGPT 平台證據。 |

建議先做小型 adapter 與只追加候選的契約，不新造另一套全功能 ai-memory。若既有 ai-memory 能在限定 scope 下通過相同負件，就重用其儲存／搜尋；無法證明隔離時保留閱讀投影，事件收件另建。這是有條件重用，沒有在本票安裝或改設定。

## D. 真正遞迴：把「準、有主見、付得起」一起量

### D1. 研究主張先能被判錯

每個可結算主張記：具名 subject／產業層、和誰比較、傳導鏈、方向／幅度條件、基準、當時可用證據、觀測窗口、到期日、失效條件、結果來源、歧義處理及 `claim_id`。例如「A 相對同層 B 的本業利潤改善會在下一次季報先出現」比「長期有機會」更可驗；這是合成格式例，沒有實際標的／預測。

**事實正確、產業因果正確、價格判斷正確分開結算。** 產業鏈位置準確不代表股價會漲；報酬好也不能洗白錯的財報數字。方向清單／代表股是研究優先序，不自動等同持倉建議。純教學解釋若不是未來事件，應量事實抽查與理解程度，不硬填一個 Brier。

機率採現有 [decision-calibration](../../../.claude/skills/decision-calibration/SKILL.md)：內部未校準估計只留符合規範的登記檔；在當日專用預測分支進 `main`、GitHub 首入／合併時間與既有檢查全部成立、並有合格揭曉樣本之前，不向本人報勝率或校準機率。雲端事件時間只證收件，**不能代替現行 registry 封存門檻**。做不到當日正式登記就標候選／late，不補登已知結果；外部包只顯示尚未校準及可檢驗的條件排序。本案不改這套規則。

### D2. 用向量評測，不用一個分數收買所有行為

| 面向 | 定義／比較 | 防止鑽漏洞 |
| --- | --- | --- |
| 機率準確與校準 | 對合格二元預測算 `BS = mean((p-y)^2)`，越低越好；同時點基準算 `BSS = 1 - BS/BS_ref`，基準 BS 為零則 BSS 未定義。校準圖按事前固定分箱，同報樣本／缺結果。[S1](https://sites.stat.washington.edu/people/raftery/Research/PDF/Gneiting2007jasa.pdf)[S2](https://aiweatherquest.ecmwf.int/evaluation-system/) | 基準用當時可得的歷史 base rate／現行 H0，不用事後最佳值。機率只對完整合格集合算，遲到／未揭曉另外列分母。 |
| 分辨力與銳利度 | resolution 看模型能否把後來不同結果分開；sharpness 看預測是否有區別而非全回基準。二元固定分箱可報 `Σ(n_k/n)(ybar_k-ybar)^2`；有限分箱只是估計，不冒充精確母體分解。[S1](https://sites.stat.washington.edu/people/raftery/Research/PDF/Gneiting2007jasa.pdf) | proper scoring rule 鼓勵誠實機率；不單獨獎勵極端 p，也不把提高自信當進步。銳利但失準會被 BS 懲罰。 |
| 有主見且可用 | 同一必答母體上，有明確首選／不選理由、同層替代、時限與失效條件的比例；同時量有證據卻漏答率、合理未知率、棄權率與被證明不必要的否決 | 不強制每題買股／每集新預測，不懲罰正當 CASH；和 H0 比同一機會集合，不能只刪難題換來少錯。 |
| 研究正確性 | 嚴重數值／期間／來源錯誤、覆蓋、單源依賴、因果鏈被後續原件支持／反駁 | 共因去重，保留原件定位；不把同集團多檔當獨立成功樣本。 |
| 下游效用 | P1 私有固定政策的淨效用；P3 原句是否完整落地；P4 方向／因子判斷的準確與漏判，另量教學理解 | 不把市場普漲算全是研究功勞；費用、滑價、現金及反事實不選樣本都要有。缺資料不報超額報酬。 |
| 成本 | 全部候選、反方、補讀、失敗重試、審查與等待；原生 tokens／cache／費用、人工介入分鐘 | 訂閱額度、標價等值、實帳分列。unknown 不是零；兩平台合計成本，不只報勝者。 |

[S1](https://sites.stat.washington.edu/people/raftery/Research/PDF/Gneiting2007jasa.pdf) 的核心原則是最大化「在校準約束下的銳利度」，不是鼓勵更保守或更敢講。實際 Brier 分解／區間計算器在實作案用已知結果正負件核對；此處公式不是已部署評分器。若所有 p 都等於 base rate，resolution 接近零，即使少犯方向錯也不能稱更有判斷力。

### D3. T+N 結算，不重寫舊承諾

登記時固定 N 的定義、台北時區、交易日曆、除權息／下市／休市、觀測價與資料延遲；不能等結果出來換窗口。一般 T+30／T+90 可作方法回顧提醒，**不替代每條主張的實際事件窗**。

- **P3：**以已發布音訊／逐字稿的原句 anchor 和當時 calls 為準；原週五選股政策的下一交易週窗口不改，產業催化則按原季報／公告日。程式算結果，主筆解釋當時錯、新資訊、窗口未到與無法結算；不把草稿沒說出口的好判斷補進勝率。
- **P4：**每次核准 judgment／因子／代表股改動，形成同 ID 的可驗預測候選；可機械結算者用公告或既有每日快照對帳，語意如「缺貨緩解」先定義可觀測證據再判。分方向、因子、期間與初分／已核實分層；不把 20 方向每日重複觀測當 20 個新獨立案例。
- **P1：**凍結推薦時的可用來源、策略版與 shared packet，結果 join 私人風險／部位資料留內部；公開回流只有去敏的規則類別與必要統計。交易有沒照做和研究預測對不對分開。

到期程式產出 `settlement_candidate`，含原預測指紋、結果來源與計算版；獨立核實後才 settled。結果延遲列 pending，矛盾列 contested，無法判定列 unresolved，不從分母消失。更正追加 supersedes，不刪原句；所有變更向後生效，公布的預測全集含失準、未入選、棄權、late 與缺結果。

### D4. 教訓候選如何晉級、試用、退役

生命週期沿既有 candidate → trial → active，另有 suspended／retired，不由雲端 AI 自行改狀態。

1. **提名：**先有一筆可回原件的錯誤／漏失，區分當時錯、後來新資訊、方法、工程權限與風格。提出「下次在條件 X 改作 Y」一個小改動、代價、適用域與反例；搜尋 preexisting，已存在的規則只修使用斷點，不報新增教訓。
2. **受控比較：**獨立資料保管者凍結任務、H0、材料、評分尺和暗題；開發集提方法，留出集不給作者。同模型版本、工具、輸入與讀取預算配對比較 H0／候選，再用未開閱的轉移案例。全臂可保留 H0，不能一定選新方法。
3. **試用：**本人核准限域 trial，至少追兩個後續真實任務的 loaded → acted → outcome 證據；只讀到卡片不算採用，只換說法不算改善。試用不越過原產品 gate。
4. **晉級：**先過零新增嚴重錯誤、權限／來源檢查全過，再看準確、覆蓋、分辨力與成本。獨立有效案例少於 10 只描述，不下改善結論；達 10 也不代表統計充分。建議持續性方法累積至少 30 個獨立事件群，再看配對差異區間與不同市場狀態，區間跨零就維持未定。正式採用門檻另由 owner 事前核准，不能本案直接生效。
5. **退役：**來源被推翻／越權／新增嚴重錯立即停止該候選注入，保留事件供 owner 決定；兩次事前約定回顧無效果、或成本大於收益，提出縮域／退役。保留有效版本與回退條件，不刪安全義務換容量。

建議正式比較的凍結門檻：候選的 BS 相對 H0 不惡化，BSS 點估計向好且配對事件群 95% bootstrap 區間支持改善；必答覆蓋下降不得超過 5 個百分點、每個新棄權都要有證據；resolution 不下降，成本在核准上限內。分箱／抽樣／群組／容忍值在揭曉前固定。樣本少、結果未到或模型改版，不能用無顯著差異宣稱等效，先保留 H0。非機率方法則用對應的嚴重錯誤／漏答與成本，不硬套 BS。

### D5. 防止越進化越保守

- 原有強制規則不動；**新增的可選教訓每輪最多試一條**，日常每案沿既有設計最多注入三條、合計不超過 1,200 中文字。超額先比較／合併候選，不追加更多「先不要」；完整候選歷史仍保存。
- 每條試用做消融：同案例拿掉該教訓再跑，確認效果來自它；不能把模型升級、更多搜尋或更長提示帶來的收益算到教訓。
- 固定「應作肯定判斷」和「應拒絕」兩類正負案例；全拒絕會在覆蓋、漏失與決策效用輸。含未入選者的全母體由程式鎖定，研究者不能每輪換分母。
- 對一條鏈先各自寫獨立 thesis，再看對方；反方必須提出最可能推翻它的一份證據或一個可觀測事件，不以「風險很多」當挑戰。原作者明列接受／拒絕及證據，最多兩輪實質回應；未解的重大分歧交本人，不無限打磨成沒有結論。
- 留出題開過就成已知診斷，只能回歸測試，不能反覆當新盲測。下一輪用時間向前、未開閱的新案例；題庫版本與誰已讀過留記錄。模型／provider 變更分群，不混成同一條改善曲線。

本人核准點明確分開：研究方法晉級／退役由研究 owner；P4 代表股、方向／成員、rubric、公開路徑與逐欄判斷由本人按 IMAP-R003；P1 策略權重／交易權限仍由 P1；P3 重大方向、已公開承諾／評分尺變更依 P3 流程。兩 AI 可以保留不同預測，不能用對抗審查的共識取代批准或市場結果。

### D6. RS-6～14 為何卡住、v2 如何避免重演

| 可查收據 | 真正卡點 | v2 對應；不是放寬舊考試 |
| --- | --- | --- |
| RS-6、RS-8 | 起先在允許範圍找不到必要中文原件；RS-8 已補四件指紋，但隔離入口仍未取得合格收據 | 材料保管者先完成 manifest 與可重建位置，資料工作與研究比較分票；版本與許可不全就不花比較預算。 |
| RS-9、[RS-10](../../experiments/2026-11-harness-r1/rs10/README.md) | shell sandbox 通過部分檢查不代表 session 所有工具隔離；包外圖片誘餌被讀到，跨對話入口仍不明 | 每個實際工具面先跑包外 canary，任何未驗面就不跑正式比較；不靠模型承諾不讀答案。 |
| [RS-11](../../experiments/2026-11-harness-r1/rs11/README.md) | Claude 指定配置過局部原件／工具驗收；Codex CLI 路徑缺原定同 session 負件，且 PDF pages 渲染與全文入口不同 | 各角色獨立驗收真工具／真 argv，成功配置以可重現 launcher 固定；甲平台通過不能代乙平台通過。 |
| RS-13 | 最後 dry-run 兩 PDF 成功，但財報只讀 5,600／11,101 行；輸出／上下文限制。較小讀法未試盡，不能說全部不可能 | 完整切段、目錄、可回原件定位與按需讀取；先驗讀取預算。一般研究用證據卡，嚴格離線比較仍照其完整輸入要求，不能把摘要換進舊題。 |
| RS-14 | 切段與 H0 閱讀已過，但 H1／H2 作者在 `bwrap` 建立 `.git` 遮罩時失敗；四臂只完成 H0，未評分，r97 未跑 | **每個角色啟動器**先以無答案合成封包做建立、讀寫負件、輸出、退出與收據 smoke test，再凍結計分。不是 PDF、研究能力或方法品質的失敗。 |

結論是「執行／測量工具鏈尚未穩定，無法判優劣」，不是方法無效。v2 分兩條證據線：雲端日常線量真實讀同版、接手、覆蓋與省量；受控離線線才量方法因果。消費型平台沒有可驗完整隔離時不承擔暗題試驗，留出答案留內部；也不恢復已暫停的 RS-6～14 線。要重啟必須另案另准，保留其失敗收據與凍結判準。

P4 同日補充亦指出 JC-34／37／38 的地板效應：H0 三次皆 0/14，H1 為 0、2、0；考場噪音由大量自測失敗降到仍有兩條，題目又有未明示需求，合法教訓來源不能含考題答案。這是 **P4 提供的歷史結果，本文未重跑**；不能歸因「記憶無效」。之後由 P4 驗健康考場與題目可答性，再依其 JC-41 路線處理，v2 不擅自派工或借用暗題做教訓。

## E. 導入 P1、P3、P4 的具體接縫

### E1. P1：shared packet 與 brain 回放

研究正本核准後，由內部 adapter 投影成現有 `shared-research/v1`：保留 `as_of`、`sources`、`records`、`gaps`、`source_sha`，record 保留原研究日期與現行必填欄位 `available_on`、company／chain ID、status、原評估窗口與 next check。source hash 依現有 `JSON.stringify({as_of,sources,records,gaps})` 契約算，不能用 v2 manifest hash 冒充；兩者以引用連結。

`available_on` 必須是 `YYYY-MM-DD`：若 v2 有可信的首次可用時間 `available_at`，轉成台北日期；未知則顯式填本輪擷取日 `packet.as_of`，不可用原研究日期回填。必須滿足 `record.as_of ≤ available_on ≤ packet.as_of`，矛盾退補，不自行夾到合法日期。v1 只有日粒度，盤中回放還須由 adapter 先確認完整可用時間不晚於決策時點；沒有可核時間的當日資料排除或延到下一可用切面，不能用同日日期通過冒充沒有時間穿越。

沿現有 immutable `shared-knowledge/<source_sha>.json` 與 compare-and-swap latest，發布後讀回 immutable／latest，再由 `api/research.js`／`api/cron/generate-daily-analysis.js` 的實際選入 ID／omissions 收據證明 consumed。固定 episode／回放 pin 不偷換 latest；未來可用的資料不得穿越 cutoff。新 schema 若必需另走版本協調，本案不改 v1。

`brainRuntime.js` 有規則時效、證據、類比及策略正規化；它不是可隨雲端提案自由寫入的腦。尤其現在 `eval_brain.mjs` 以既定 `evals/cases` 測 freshness gate、event review、history／analog／prompt 等邏輯，沒有 import 並完整執行 brainRuntime，也沒載入 v2 packet 跑交易。因此：

1. 既有 `eval_brain` 繼續作回歸地板，不能用全綠宣稱投資更準。
2. 未來新增受控 replay adapter：封存 decision time、資料可用時間、brain／policy 版、shared packet SHA、選入 ID 與固定參數；同一歷史切面配對 H0／候選，測引用、判斷、棄權及成本。
3. 行情／私倉 join、公司行動、交易成本、可執行價格與風險限制全部在私有環境；若現有案例不含這些，先報判斷回放，不報投資回測。策略權重採用另走 P1 owner 核准。

### E2. P3：觀點變得鮮明且能問責

v2 交的是 thesis 候選及來源：先問市場誤解、傳導到哪一層、A 為何勝 B／現金、什麼證據會改口。主筆依原 `editorial-method.md` 保留排序，不把反方每一句都塞成折衷稿；反方的工作是攻擊最脆弱的一段因果。

沿既有 `editorial-thesis.md`、`cowork/review.md`、`editorial-debate.md`、calls／既有結算與 error ledger；週三用 `prepare-industry-map-week.mjs` 的 chain、view_update、transcript_ref／spoken_anchor 接到實際說出口的觀點，不另養「雲端版正稿」。新鮮研究可在雲端完成候選；正式資料準備、精確集號／registry、錄音 gate、稿件寫入、ASR、Notion writer 與發布讀回仍留 P3 原環境與職權。

本案不把既有 P3 app writer 擴權給 GPT。每週檢討先程式列「舊主張哪條到了、哪條未到」，主筆講當時推論、結果與何時改口；測的是有無具體排序、反證及可結算原句，而非形容詞更強。沒有足夠結果時可證明更可問責，不能說更準。

### E3. P4：授課準確度不是 uptime

共同包只讀 P4 核准快照／judgment 投影，AI 產出**現有 `imap.proposal/v1`** 的候選 payload，送專用 outbox；P4 匯入器按實際 schema 核對欄位、base judgment、證據與差異，不新增另一套 proposal 格式替代它。撰寫者不可自簽，代表股／方向成員／規則／公開路徑仍由本人簽核；發布閘門逐欄確認 proposal＋有效 approval，由 P4 唯一 writer 改 canonical。衝突和無效批准退補，不自動挑較新的那份。

建議準確度分三層：

| 層次 | 母體與結算 | 能支持什麼結論 |
| --- | --- | --- |
| 授課事實正確 | 封存教材版中抽樣的供應鏈邊、客戶／產品關係、期間與估值依據；逐項回一手原件，另報錯誤／過期／無法核實率 | 教材事實可靠度；無法外送原件時內部覆核，雲端只讀去敏結果。 |
| 產業判斷預測 | 每個核准方向／因子主張固定 T+N 與可觀測指標；每日程式對帳，到期按方向、因子與信號成熟度算準確／校準、反證及覆蓋 | 判斷有沒有改善；價格、產業因果分開，未有合格樣本維持尚未校準。 |
| 教學可理解性 | 經本人同意，在課前／課後用同概念不同題測因果與風險理解；匿名、固定評分、不採集交易／身分；沒有對照班時只報前後變化 | 學員能否理解，不能直接宣稱投資績效或 v2 的因果效果。 |

現有 19:30 更新、未批判斷發布為零、可解釋分數與回滾指標照留，**不得拿來代替上述準確度**。FinMind 取數、精確數字計算、備份／回滾、正式發布及隱藏評測仍留 P4 機器；原 raw、MOPS PDF、legacy-929 原件、私人講稿與答案不進包。

## F. 分階段：先在一週驗證值不值得，再談常駐

所有費用是**未詢價、待核准的美元預算上限提案**，不是本輪實支；既有訂閱費視為既有固定成本，新增用量／credits 另記，不能稱零成本。工時為工程／研究者主動時間估計，等待另列；token 欄含兩平台、反方與重試，拿不到實數維持 unknown。

| 階段 | 交付與通過條件 | 成本／人工估計 | 風險、停點與本人核准 |
| --- | --- | --- | --- |
| 0：本案 | 本獨立設計、官方能力依據、PR／審查與 proof；無實作 | 本任務既有額度；原生總 token／實帳 unknown，不捏造 | 接受只收設計。 |
| 1：另案第 1～7 天，最小價值驗證 | 選一個本人核准、非私倉的真研究主題與既有可分享摘要，固定同一來源；兩網站各做讀版及一筆候選寫入／讀回，互接一個未完工作；更新一次核准 manifest，兩邊都讀到新 release；記同任務閱讀成本與漏答 | 新雲端服務／行情費 **0**；使用既有授權平台，新增 credits 上限 **US$5** 仍須先准。工程／研究 12～20 小時；兩平台輸入＋輸出粗估 80k～160k tokens；本人設定／資料範圍／驗收合計 45～90 分鐘 | 第一天先查方案及真工具清單。既有 Notion／GitHub 限域路徑不通則第 2 天停，不用 cookie／廣域 repo／公開連結繞過；改交 blocked 或只讀驗證結果。未批准新增費用前不啟動會新增計費的測試。 |
| 2：第 2～3 週，受控共同服務 | 經批准部署 OAuth MCP、單一收件器、版本／盲點、每日上限；正測兩平台，負測過期 token、越權、重送、併發、過期 lease、撤回版、server 斷線及 secrets canary；開發機關閉仍能讀核准包 | 工程 24～40 小時；infra 上限 **US$25／月**、一次測試新增模型費上限 **US$20**；約 0.2～0.5M tokens；本人權限與驗收 1～2 小時 | 對外 HTTPS、OAuth、儲存地區／備份、資料處理及雲端 project 逐項本人核准；到頂停，不自動擴容／加購。數字需部署前按官方報價重新核算。 |
| 3：後續 4～8 週觀察，P1／P3／P4 shadow | 三產品先讀候選投影，不改正式策略／判斷；固定預測與結果帳本，收第一批到期結果；至少兩個後續任務證 loaded→acted | 工程 24～48 小時，研究覆核每週 2～4 小時；服務上限沿階段2，新增模型費上限 **US$30／月**，約 0.3～0.8M tokens／月；本人每週 15～30 分鐘處理真正待決 | 事件窗長則延長觀察、維持未證，不用造樣本湊數。正式資料外送、registry 與產品 adapter 每個 owner 核准；不碰交易。 |
| 4：樣本與證據足夠後 | 對一條方法做留出／消融與回歸，通過事前門檻才核准 active；有限排程，獨立復原／撤權演練 | 每輪最多工程／研究 8 小時、兩平台合計 0.3M tokens、增量模型費 **US$20**；本人 30～60 分鐘核准／拒絕 | 無改善保留 H0，超額停。正式機修改／部署、P4 判斷採用、P1 權重及新一輪預算都另准，不由本提案整包授權。 |

### F1. 第一週實際怎麼證有價值

- **第 1 天能力門：**本人確認兩端方案與專用測試範圍；盤點真工具，不先建服務或買 Business。優先驗現有 Notion MCP／app 可否在專用 outbox 建候選並讀回，GitHub 可否讀選定固定版。唯讀 GPT 若缺受限寫入路徑，完整目標就 blocked，不能冒用 read tool 寫入。
- **第 2～3 天同源包：**沿 build／intake 語意，用已獲准摘要建立小於一般全文的 core＋證據卡＋盲點與一個未完 checkpoint；另案以開發機的單一收件程式輪詢既有 outbox、驗收件並更新閱讀投影；人工只核准版本。此週可依賴開發機，脫離開發機要到階段2驗。正式方法不改。可先透過已授權 Notion 投影驗讀版，不需開新端點；若只能人工搬運，證據必須標「傳輸仍人工」，不算完整接手通過。
- **第 4～5 天兩端接手：**Claude 先完成一部分並提交，停止該平台操作，GPT 從 receipt 接手並找一個具體盲點；反向再驗一次。這只模擬一端停止服務，不耗盡帳號、不宣稱驗了供應商 quota 故障。更新 release 後各平台新對話讀新版本，舊對話固定版仍可追溯。
- **第 6～7 天結帳：**同題全文讀法與卡片讀法配對比較，保留全部輸出與真 usage（有則記）、bytes、時間與本人介入；跨模型閱讀順序與已看過材料揭露。這是可用性 pilot，非隔離因果試驗。報告清楚列：同版／回流／接手各通過或失敗、省量有無量到、品質覆蓋是否保持。

最低值得繼續的證據是：雙端真讀相同核准版本、互接已提交狀態不需本人搬內容、至少一個質疑被回原件核實、有完整成本分母，且卡片沒有少掉必要反證。30% token 目標僅在 usage 可觀測時判；否則保留成本未知，不拿 bytes 當替代通過。**第一週不能證明預測更準或真正長期遞迴改善**；若連共同讀寫都不通，先解平台能力／權限，不花更大工程額度。

## 7. 未知清單與接受邊界

| 未知 | 為何影響設計 | 下一個可驗證動作／責任 |
| --- | --- | --- |
| 本人兩網站的實際方案、rollout、MCP／Notion write／排程權限 | 決定能否無搬運回流，GPT Pro readonly 路徑有硬限制 | 本人授權後，在兩網站各限域讀寫／讀回；未驗前不選購方案。 |
| 兩端自訂 MCP OAuth／refresh、排程中的工具權限 | 協定相容不代表 token 續期／背景工作可用 | 階段2真雙端測過期、撤銷與排程；背景失敗就維持本人觸發。 |
| 正式 IMAP cap20／既有 cap40 差異、P1 帳號總配額 | 不能把剩餘額度當無限 | P4／P1 owner 另案核對 live 計數；本案不登入正式機、不連 FinMind。 |
| 來源／摘要可再散布範圍 | 公開可讀不代表可以整批交第三方 | 逐資料集核准白名單；raw 和未明權利資料預設不送。 |
| Cloud Run／DB／備份實價與現有可重用資源 | 本文上限是決策預算，並非報價 | 另案唯讀查當前官方價格與用量估算，未准不建資源。 |
| ai-memory 遠端隔離與專用帳本是否可直接重用 | 暴露 wiki 全權可能讓模型改正本或跨域讀取 | 先審工具子集與 auth，再做兩租戶 canary；失敗就只作內部索引。 |
| 有效預測樣本、結果延遲、獨立事件群數 | 沒有樣本就不能證明 calibration／resolution 改善 | 按自然研究登記、完整揭曉後量；不加造每日預測 KPI。 |
| P1 replay、P3 原句、P4 提案版本的實際 adapter 相容性 | 文件接點不等於完整端到端 | 各 repo 獨立任務、私有 fixture＋真 consumer receipt；本票不改碼。 |

本次能驗的只有原件對照、官方文件、提案範圍與專案既有檢查；不能證明平台連接、發佈、token 節省、取數額度、研究勝率、教學效果或正式環境獨立性。選擇本提案後，下一張最小任務應是 **「兩網站同版讀取＋候選收件＋雙向接手的一週 pilot」**，附資料白名單、既有權限、費用上限與上述正負件；不是一次授權把整套自動化上線。

## 8. 官方查核來源

查詢日期均為 2026-11-14（星期六）。使用 Moli v1.1.19，搜尋走 Brave／DuckDuckGo／Yahoo，正文以官方頁為準；部分搜尋遇空殼／阻擋後換引擎，未用搜尋摘要取代正文。Claude Notion 猜測路徑回 404，未採為依據，改讀官方 directory 與 Notion tools。S1 作者 PDF 的舊位址經 Moli 取回失敗，web 舊位址亦回 502；因此以 web 搜尋取得含 `/people/` 的作者正式位址並讀到 PDF 正文，這是本輪唯一網頁工具改道。BSS 另以 ECMWF 官方評測頁核對；ECMWF 舊 Confluence 頁取回失敗，未採其頁面作成功收據。

| ID | 官方文件 | 本文使用範圍 |
| --- | --- | --- |
| C1 | [What are projects?](https://support.claude.com/en/articles/9517075-what-are-projects) | 專案知識與指示。 |
| C2 | [Use Skills in Claude](https://support.claude.com/en/articles/12512180-use-skills-in-claude) | skill ZIP、code execution、cloud → Code 單向同步，非本機自動上傳。 |
| C3 | [Use the GitHub integration](https://support.claude.com/en/articles/10167454-use-the-github-integration) | 專案選檔、Sync／refresh、私有 repo 權限。 |
| C4 | [Connectors directory](https://claude.com/docs/connectors/directory) | 連接器發現與存取方式；不保證個別帳號已裝。 |
| C5 | [Getting started with custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp) | 遠端來源、方案、認證、網路與風險。 |
| C6 | [Schedule recurring tasks in Claude Cowork](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork) | 遠端排程、付費方案、舊本機任務例外。 |
| C7 | [Use Claude Cowork on web, desktop, and mobile](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile) | 雲端與桌機資源邊界，不能替代 P3 原驗收。 |
| C8 | [Chat search and memory](https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context) | 平台摘要更新與專案記憶，不當共用正本。 |
| O1 | [Projects in ChatGPT](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) | 專案、apps、檔案與 memory；Drive project source 不預先 sync。 |
| O2 | [Connecting GitHub to ChatGPT](https://help.openai.com/en/articles/11145903) | 按需授權讀取，無 synced GitHub index，原生 app 唯讀。 |
| O3 | [Notion app and setup in ChatGPT](https://help.openai.com/en/articles/12532955) | 無 individual sync、寫入視實際 app／plugin 權限。 |
| O4 | [Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt) | Pro read/fetch、full MCP 方案、web、工具定義更新。 |
| O5 | [Scheduled tasks in ChatGPT](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) | 時間／事件觸發、Project 檔案限制與背景用量。 |
| O6 | [Workspace Agents for Enterprise and Business](https://help.openai.com/en/articles/20001143-chatgpt-workspace-agents-for-enterprise-and-business) | 工具、排程、API 觸發；不外推普通聊天可被 server 喚醒。 |
| O7 | [Memory FAQ](https://help.openai.com/en/articles/8590148-memory-faq) | 平台記憶與設定。 |
| O8 | [Connected apps in ChatGPT](https://help.openai.com/en/articles/11487775-connected-apps-in-chatgpt) | app 資料使用、權限與訓練設定；不是資料不上雲承諾。 |
| M1 | [MCP Authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) | OAuth、resource／audience、最小 scope 與 token 邊界。 |
| N1 | [Notion MCP supported tools](https://developers.notion.com/guides/mcp/mcp-supported-tools) | Notion server 工具，不能代替平台 action 實測。 |
| S1 | [Gneiting & Raftery, 2007, Strictly Proper Scoring Rules, Prediction, and Estimation](https://sites.stat.washington.edu/people/raftery/Research/PDF/Gneiting2007jasa.pdf) | proper scoring、calibration 與 sharpness；改道 web 讀回正文。 |
| S2 | [ECMWF AI Weather Quest evaluation system](https://aiweatherquest.ecmwf.int/evaluation-system/) | Brier／相對氣候基準的 skill score；Moli 正文讀回。 |
