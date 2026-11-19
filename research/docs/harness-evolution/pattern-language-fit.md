# Pattern Language（知識導引的自動修正迴圈）怎麼融入研究層，以及 claude.ai／ChatGPT 何時能正式作業

**白話三句：**

1. **Pattern Language 一句話**：把「這類問題該怎麼做」寫成 AI 讀得懂的固定格式（模式），再配一組不靠 AI 判斷、跑了就有明確對錯的檢查腳本；AI 做完被腳本打回來，就照回饋自己修，修到全過或停下。
2. **最值得融入的前三項**：①依主張類型分「frame」（事實、算式、forecast、事件、缺口、交 P4 的判斷包），每類一支固定驗證腳本，放在開發機收件端；全部過了還要再跑一次跨主張的總掃描（口徑衝突、來源重複、懸空的待補項）。②把「交 P4 前會被拒收的格式檢查」提前成研究端的 gate，用 P4 自己固定版本的 schema，不另抄一份。③方法卡補上「作用力、失敗樣態、驗證方式」三個欄位，另出候選版號，不動現有 0.1.0。
3. **claude.ai／ChatGPT 最早何時能正式作業**：第一級「人在迴路的正式試用」只差你本人的 75 分鐘兩平台操作（外加 Assistant 每個方向各一次收件提交），你排定後 1～2 個日曆日內可完成，不卡工程。但「收件能進正本」還差一張核實流程票加你的裁示，我估要等到 2026-12 以後；「證明這個方法比原方法好」按現有設計，市場類結果要以年計，沒有可誠實給的日期。

日期：2026-11-19（星期四）。性質：研究報告與提案，**只寫文件**。沒有改 PLAYBOOK、方法卡、rubric、skill、portable 包或試點事件，沒有上傳兩平台、沒有碰正式機、沒有跑模型實驗。下面所有「建議下一張票」都只是建議，不自己開票。

## 0. 先講三個誠實的界線

| 界線 | 說明 |
| --- | --- |
| 公開資料證明的是「Teddy 怎麼做」，不是「做了有多好」 | 我讀到他公開的 repo、課程頁、臉書社團貼文，能證實**機制長什麼樣**。「連跑 8 小時 40 分、25 個 Problem Frames」這類成果數字，是你轉述的貼文內容；那篇貼文我沒在公開網路上找到（臉書要登入，搜尋引擎只回他其他貼文），所以**這些數字我沒獨立核到**。而且那是作者自述、單一專案、沒有對照組。 |
| 程式碼有「裁判」，研究沒有 | ezScrum 是 Java 專案，編譯器、測試、正規表示式規則給出明確對錯；研究主張「這個數字是不是真的」要回原件才知道，腳本只能擋「格式錯、口徑不一、來源其實是同一個、算式重算不符」。所以**全綠只代表形式與內部一致，不代表研究正確**——PLAYBOOK 本來就這樣寫（只有格式通過不能寫成研究正確），這份提案不改這條。 |
| 本人原話三題要分開答 | ①Pattern Language 怎麼融入（第 1～4 節）；②「他們到底還有多久才完成」（第 5 節時程，只列有依據的）；③「我什麼時候才能讓 claude.ai 與 ChatGPT 正式作業」（第 5 節分四級）。 |

## 1. Pattern Language AI Coding 是什麼

來源標記：**〔公開〕**＝我這次讀到的公開頁面直接寫的；**〔轉述〕**＝你貼給我的貼文內容，我沒在公開處核到；**〔推論〕**＝我從公開資料推出來的，沒有人明說。

讀到的公開來源（2026-11-19（星期四）用 Moli 讀取）：

- Teddy Chen（陳建村，泰迪軟體）課程頁〈馴服 AI 寫出可維護的系統：模式語言驅動開發工作坊〉（teddysoft.tw/courses/ai-coding-pl/，最新梯次 2027-01-23（星期六）、2027-01-24（星期日））。
- 公開 repo `chenannchi/AI-coding`（ezScrum AI Coding 專案）：`CLAUDE.md`、`.claude/skills/ezddd-java/`（含 `AUTHORITY-REGISTRY.yaml`、`gate25/deterministic-review-rules.yaml`、`code-reviewer/must-fail-conditions.md`、`patterns/`）、`.dev/lessons/`、`.dev/adr/`、`.dev/specs/`。
- 臉書社團「搞笑談軟工」兩篇公開貼文：2025-12-13（星期六）、2025-12-24（星期三）（談 Problem Frames 格式）。
- 補充背景：Wikipedia 的 Pattern language 與 Problem frames approach 條目；LangChain〈The Art of Loop Engineering〉（2026-06-16（星期二））。
- 沒讀到：你貼的那篇貼文本身；另一篇「北科上課」貼文被登入牆擋住；`ezkanban/ezspec`、`teddy-chen-tw/ezScrum` 兩個 GitHub 頁面回來是空殼，ezSpec 只能從課程頁與貼文得知是「Gherkin 語法的驗收測試」。

### 1.1 核心機制逐點

| # | 機制 | 內容 | 標記 | 依據 |
| --- | --- | --- | --- | --- |
| 1 | 模式語言的概念來源 | 來自建築師 Christopher Alexander：一組互相連結的模式，每個模式描述一個反覆出現的問題與解法核心；每個模式要寫「適用情境」，並說明它與其他模式的關係。Teddy 自己寫明課程「受 Alexander 啟發」。 | 〔公開〕 | Wikipedia Pattern language；課程頁 |
| 2 | 模式的格式 | Alexander 的原格式是情境（context）、問題、作用力（forces，互相拉扯的條件）、解法；Wikipedia 條目講到作用力與情境。**Teddy 的 repo 裡的 pattern 檔不是這個格式**：我讀到的 `aggregate.md` 是「前置檢查清單（PRE-FLIGHT，失敗就 STOP）→ 規則 → 範本程式碼 → 常見錯誤」，沒有「作用力」欄。所以「情境／問題／作用力／解法／驗證」五段式是**我的推論式整理**，不是 Teddy 的公開格式。他的實作更像「可執行的規範」。 | 〔公開〕＋〔推論〕 | `patterns/domain/aggregate.md` 前半 |
| 3 | 多尺度約束 | 需求（Event Storming／Problem Frames＋ezSpec 驗收測試）→大尺度架構（Clean Architecture＋DDD＋CQRS）→中尺度 sub-agent 職責（讓 AI 活在合適的 context）→小尺度 coding standard→微尺度 Design by Contract（前置條件、後置條件、不變量）；他說「每一層約束都在縮小 AI 產生幻覺的解題空間」。 | 〔公開〕 | 課程頁 |
| 4 | Problem Frame 當工作單位 | Jackson 的 Problem Frames 有五種基本框架；Teddy 把需求改寫成 Problem Frames 格式，只要判定這份規格屬於哪一種框架就放到對應目錄，好處是分類一眼可見，壞處是要多學一套非主流方法。他一個框架（Commanded Behavior）就改了十幾版。他特別處理「跨框架需求」：把授權（權限管理）抽成另一個子領域的規格，讓 AI 知道這個 frame 裡**不需要**驗證它，才產生「剛剛好的程式碼」。 | 〔公開〕 | 2025-12-13（星期六）、2025-12-24（星期三）貼文 |
| 5 | 「每個 frame 一個 full-stack agent、orchestrator 保持精簡、constructor 用 3 個分層 sub-agent、依相依順序分 phase」 | 公開 repo 看得到 sub-agent 分工與工作流（`uc-executor`、`rules/`、`multi-model/`），`CLAUDE.md` 裡還有「平行層級模式」。但「每個 frame 一個 full-stack agent」這個具體配置我沒在公開資料看到。 | 〔轉述〕＋部分〔公開〕 | 你的貼文摘要；repo 目錄 |
| 6 | frame 級（或單元級）固定驗證 | 公開 repo 有明確的**固定規則閘門**：`gate25/deterministic-review-rules.yaml` 自稱「100% pattern matching, 0% LLM judgment」，v1.2 共 55 條（30 條禁止、15 條必須、5 條 S、1 條 X、4 條 TS）；每條有 `id`、說明、正規表示式 `pattern`、檢查對象檔案 `target`、嚴重度、權威出處 `authority_ref`；只有 `critical` 擋關，`warn` 不擋。另有 `must-fail-conditions.md`（出現就判不通過的清單）。「frame-scoped」這個詞是你貼文的用語；公開 repo 的單位是 use case、aggregate、層（entity／use case／adapter／test），不是 problem frame。 | 〔公開〕（閘門本身）；〔轉述〕（以 frame 為單位） | `deterministic-review-rules.yaml`、`must-fail-conditions.md` |
| 7 | 確定層＋語意層分工 | `SKILL.md` 的 IntelliJ 模式：L0 確定性層（編譯錯誤等，零幻覺）先擋，ERROR 就停；L1 才是 Claude 的語意審查；最終評分取 `min(L0, L1)`。 | 〔公開〕 | `SKILL.md` Code Reviewer 節 |
| 8 | 契約與契約測試 | Design by Contract（前置／後置條件、不變量）；`CLAUDE.md` 規定 Class Invariant 只在 aggregate 層級測一次、後置事件要完整驗證、`mutation test` 用 PIT 檢查測試是否真的抓得到錯（門檻 75%／85%）。 | 〔公開〕 | `CLAUDE.md`、`SKILL.md` |
| 9 | 單一權威來源（SSOA） | `AUTHORITY-REGISTRY.yaml`（v3.6）：每個規則只在一處完整定義（authority），其他檔案是引用者（consumers）；改規則前先查登記表、只改 authority、再同步 consumers；有 PostToolUse hook `check-authority-consumers.py`（雙向）與 6 階段一致性腳本 `check-pattern-consistency.sh`，每個 topic 有 `canonical_pattern`／`anti_pattern` 正規式。 | 〔公開〕 | `AUTHORITY-REGISTRY.yaml` |
| 10 | 跨單元的全域收尾掃描 | 公開 repo 裡最接近的是 SSOA 的一致性腳本（掃整個 skill 目錄有沒有 authority 與 consumers 對不上）和 `multi-model` 多模型審查。「收尾必跑 aggregate-wide 掃描，因為每個 frame 各自全綠不代表整體 gate 真綠」這句話與「掃出 5 類跨 frame 漏網」我沒在公開處讀到。**但**：Jackson 的 Problem Frames 本來就有「組合顧慮」（composition concerns：一致性、優先順序、互相干擾、描述可通約），Wikipedia 條目有列；所以「各 frame 各自對、合起來可能不對」是這套方法論已知的問題，貼文做法合乎它。 | 〔轉述〕；相關概念〔公開〕 | 你的貼文摘要；Wikipedia Problem frames |
| 11 | 迴圈自動修正的機制 | 公開 repo 的做法是「**根因落到規則**」：`PREVENT-CODING-STANDARD-VIOLATIONS.md` 記一次真實事件（sub-agent 產生違規寫法），結論是根本原因＝sub-agent 的提示檔缺少那條規範，修法是補進 pattern／prompt；`FAILURE-CASES.md`、`CRITICAL-LESSONS.md` 累積這類案例；`CLAUDE.md` 要求「先查文件再分析」，違反則結果作廢重做。課程大綱也明列「從錯誤到智慧：模式語言的演化」。LangChain 的 Loop Engineering 把這類迴圈分層：agent loop、**verification loop（grader 驗輸出、不過就把回饋送回去）**、event loop、**hill-climbing loop（分析執行軌跡、改寫 harness）**。 | 〔公開〕 | `.dev/lessons/`、課程頁、LangChain 2026-06-16（星期二） |
| 12 | 修 gate 本身的盲點、不加假測試 | 這是貼文的做法；公開 repo 沒有明寫。我在 `deterministic-review-rules.yaml` 與 hook 設計裡看到「規則集可以被修訂（v1.2）」，但沒看到明講這個原則。 | 〔轉述〕 | 你的貼文摘要 |
| 13 | 迴圈停止條件 | 我讀到的公開檔案**沒有找到**「最多重試幾次」「同一錯誤重複 N 次就停」這類明確數字。能看到的是：`critical` 嚴重度才擋關；`CLAUDE.md` 要求 task 完成後必須更新 results 欄位；`--dangerously-skip-permissions` 讓 Claude Code 不用逐步同意。貼文說「連跑 8 小時 40 分不需人介入」，代表停止條件至少包含「全部 gate 綠」，其餘我不知道。 | 〔轉述〕＋〔推論〕 | 見左；我只讀了部分檔案 |
| 14 | 成果證據 | 「25 個 frames、production code＋ezSpec 測試＋contract＋contract test」的產出與耗時，來自貼文。公開 repo 有程式與規格，但我沒有重跑它，也沒有對照組（例如沒有 pattern 的同任務結果）。 | 〔轉述〕，作者自述 | — |

**一句話整理機制**：Pattern Language AI Coding ＝（用知識寫成的約束，一層層縮小 AI 能亂寫的空間，〔公開〕）＋（用固定腳本當裁判，不用 AI 判斷 AI，〔公開〕）＋（出錯就把根因補進 pattern 和腳本，不只修這一次，〔公開〕根因落到規則；「修 gate 本身」〔轉述〕）＋（每個小單位各自過關，最後再整體掃一次，〔轉述〕，公開 repo 只看到 SSOA 一致性腳本這個近似物）。前三項有公開檔案支持，第四項目前只有你貼的貼文。

## 2. 對照研究層：已有什麼、缺什麼

研究層指本 repo（`research/`）的 PLAYBOOK、validators、portable 包、v2 設計、pilot-v2。判斷依據是我這次讀到的檔案；沒有逐行審所有程式。

| Teddy 的機制 | 研究層現況 | 判斷 |
| --- | --- | --- |
| 固定驗證腳本（#6） | 很多：`validate_ledger.py`（claim ledger 格式、`confirmed` 需 ≥2 個獨立 origin 且含一手源、`ledger_count` 對帳、日期格式、data-lock）、`check_recompute_parity.py`、`check_input_freshness.py`、`check_publication_contract.py`、`check-research-reviews.mjs`；portable 的 `build.py`（來源漂移、秘密樣式）與 `intake.py`（格式、掃描、去重、衝突、退補碼）；`pilot.py`（六契約白名單、事件雜湊鏈、daily／probe）；`p4_diagnostic.py`（有理數獨立重算 F 欄位）。設計原則已寫「無 WARN 級，會被忽略的警告不是 gate」，與 Teddy 的 `critical` 才擋關不同（他留了 warn 層）。 | **已有，且比 Teddy 的更嚴**；缺的是「依主張類型分」與「放在聊天端回流的收件口」。 |
| 以 frame 為單位 | pilot-v2 的契約已分用途：事實、算式、forecast（v2 §6 也寫三種各算各的）；checkpoint 有獨立 schema 與檢查（已查／未查恰好覆蓋六 ID、next_step 指向未查項）；PLAYBOOK 有事件（event extension）。但這些是**散落在不同檔案的零件**，沒有「frame 目錄＋每 frame 一支驗證」的統一結構。 | **有雛形，缺統一**。 |
| 全域收尾掃描（#10） | PLAYBOOK Phase 9「canonical parity gate」（寫完重抓重比 INDEX／報告／analysis.json／模型／PDF／ledger 的值，被更正舊值全庫 grep＝0）與紀律 #9（敘事句數字重算）、new-claim diff＝0，**就是全域掃描**。`validate_ledger.py` 逐筆檢查，跨筆只有 `claim_id` 唯一；我讀函式清單與關鍵字，**沒看到**「同 entity、metric、期間的主張值或口徑互相矛盾」「多個主張宣稱獨立多源但其實同一 origin」「待補項指向不存在的 claim」這類跨筆檢查。 | **完整報告有、聊天端回流候選沒有**；程式層缺跨筆掃描。 |
| 單一權威來源（#9） | 有同樣精神：PLAYBOOK 是 canonical；portable `catalog.json` 是「來源白名單與精確摘錄位置」，builder 檢查來源 tag、指紋、漂移；`official-sources.json` 固定官方文件指紋。 | **已有**；但沒有「規則→consumers」的雙向登記表。 |
| 錯誤→根因→補規則（#11） | v2 §7.3 有教訓試用（候選必須有「條件 X 改做 Y」、來源錯因、反例、副作用）、`intake.py` 把回流收成 `candidate／unverified`；PLAYBOOK 有大量「某次教訓→新增紀律」的實例（reviews.md 規則、1b、日期豁免…）。`test_validate_ledger.py` 保留歷輪 false-pass／bypass 的對抗案例。 | **有，且有負件重現的好習慣**；缺的是把它**寫成固定程序**（一條教訓如何同時變成 pattern 文字＋固定檢查＋負件）。 |
| 修 gate 盲點、不加假測試（#12） | `test_validate_ledger.py` 的做法已是「拿真漏網案例當負件」（R4-N1～R7-N1 這類編號）；PLAYBOOK「規則沒有 gate 就會被違反，包括被寫規則的人」。 | **已有做法，沒寫成原則**。 |
| 確定層＋語意層（#7） | 「不 solo」＋獨立 reviewer＋錨值＝語意層；validators＝確定層；但沒有「確定層先擋、不過不送語意審查」的明文順序，也沒有 `min(L0, L1)` 這種合併規則。 | **部分有**。 |
| pattern 格式（#2） | 三張方法卡有欄位：觸發／目的、前置／輸入、適用、不適用、工具、輸出、重驗，另有 `stop_when`、`checks`、`required_outputs`、`revalidate_when`（見 RS-10 的 method-card 草稿與 portable `methods/*.md`）。對應到 Alexander：情境≈適用／前置，解法≈步驟，驗證≈checks。**缺**：作用力（為什麼這步會跟別的需求拉扯）、典型失敗樣態與反例、與其他卡的關係。portable 的卡是「按原文章節做，不另寫第二套規則」，所以它們是**索引卡，不是獨立模式**。 | **半套**。 |
| 停止條件（#13） | 有：PLAYBOOK 1b④（替代路徑試滿兩條就停、升級人工）、v2 §5（最多兩輪實質回應）、§8.2 每輪讀寫上限、START-HERE「缺件就交回」。 | **已有，比 Teddy 公開的更明確**。 |
| 平台限制（Teddy 沒有的問題） | Teddy 在自己的 Claude Code 環境跑腳本；研究層的聊天端**不能假定能跑腳本**（v2 §3、portable START-HERE 已寫）。 | 研究層特有約束，見第 4 節。 |

**小結**：研究層**已有 Pattern Language 的大半骨架**（固定驗證、單一權威、教訓閉環、停止條件），真正缺的是三塊：（a）以主張類型為單位的統一驗證結構；（b）跨筆的收尾掃描程式；（c）把「教訓→模式→固定檢查」寫成程序。pattern 格式化的方法卡是第四塊，優先級較低，因為沒有證據顯示格式本身會讓聊天端更能照做（見 3.2）。

## 3. 融入提案

每項寫：改哪裡、為什麼、怎麼驗收、成本。成本是**我的容量估計**（沒有歷史工時依據），以工程工作日計，不含等待本人裁示的時間。優先序由我排，你可改。

### 3.1 【最值得①】分 frame 的固定驗證＋收尾全域掃描（放開發機收件端）

**改哪裡**：新增（不改現有）一個研究端 frame 契約目錄與驗證器，放 `research/improvement/portable/` 旁（與 `intake.py`、`pilot.py` 同層，沿用它們的標準庫風格與鎖檔）；接進 `npm run verify:research`。現有 `validate_ledger.py`、`intake.py`、`pilot.py` 不改，frame 驗證器以呼叫、包裝的方式重用它們。

**frame 分類（我的提案，借用概念，不是套用 Jackson 的五框架）**：

| frame | 內容 | 固定驗證（確定層） | 現有零件 |
| --- | --- | --- | --- |
| F1 事實 | 已發生事實的主張 | 六元組欄位必填（entity／metric／unit／denominator／period／methodology，PLAYBOOK 紀律 #5）；一手源 tier；來源 hash／定位對得上；單源不得標 `confirmed`；日期完整格式 | `validate_ledger.py`、`check_input_freshness.py` |
| F2 算式 | 由輸入算出的值 | 輸入全列、單位一致、用有理數或固定精度**獨立重算**，值與宣稱一致 | `check_recompute_parity.py`、`p4_diagnostic.py` 的做法 |
| F3 forecast | 事前契約 | metric／operator／threshold／window／基準／失效條件齊全；`due_at`、`settle_by` 缺就標 `deadline_missing`；機率欄預設 null；不可含 expression | `pilot.py` 六契約白名單 |
| F4 事件 | 重大交易、公告 | stage 列舉（intent…recognized）、工具、金額、條件 | `validate_ledger.py` event extension |
| F5 缺口 | 未知、待補、被降級的結論 | 有 requirement_id、影響哪些 claim、補齊觸發條件；未知不得填成 false 或 0 | `pilot.py` 盲點、PLAYBOOK `ACCEPTED-PARTIAL` 傳播規則 |
| F6 判斷包提案 | 交 P4 的 rubric、judgment、因子級別提案 | 見 3.3 | RS-32 的 `bytes/` 與 P4 candidate schema |
| F7 checkpoint | 交接狀態 | 已有（RS-25 U6） | `intake.py` |

**收尾全域掃描（跨 frame，確定層）**：

| 檢查 | 抓什麼 | 對應 Teddy／PLAYBOOK |
| --- | --- | --- |
| G1 口徑衝突 | 同一（entity、metric、period）出現不同值、不同單位或不同合併範圍 | 紀律 #5、Problem Frames 的「一致性」 |
| G2 來源重複 | 多筆主張宣稱「多源」，其實 origin 相同（轉載、同新聞稿） | 紀律 #3 的 confirmed 准入，但跨筆 |
| G3 懸空參照 | F5 或其他欄位引用的 claim_id 不存在；已補齊的待補項沒有關閉（Teddy：前向參照在擁有它的 frame 建好時自動清除）。RS-32 的「PENDING_OWNER_RULING」「待 2026-11-30（星期一）後補查」就是這類前向參照 | 貼文做法 |
| G4 未知傳播 | `unverified`、`ACCEPTED-PARTIAL` 的主張，下游結論沒有降級標記 | PLAYBOOK 狀態詞彙傳播規則 |
| G5 敘事對表 | 正文含數字的句子與表格／ledger 不符 | 紀律 #9 |
| G6 覆蓋對帳 | 每個必答項都有 disposition（已答／理由未知／阻塞）；`ledger_count`、筆數對帳 | `coverage.md`、`sources.md` |

**關鍵原則（取自 Teddy 的貼文與 repo，也是研究層已有的實踐）**：frame 全綠後掃描若仍抓到漏網，**先修 gate、並把這個真漏網案例存成負件**，不為湊覆蓋率另寫沒有真實失敗來源的測試。

**為什麼**：研究層的檢查現在散在多個檔案，聊天端回流的候選目前只驗「格式像不像一筆候選」（`kind`、`status`、`export_class` 等），不驗裡面的**主張內容**；這是聊天端最容易出錯（口徑、重複來源、未知被填成值）的地方。

**怎麼驗收**：
1. 每個 frame 有正件與負件 fixture，負件取自**真實歷史漏網**（`test_validate_ledger.py` 的歷輪案例、RS-17 彩排的退補原因、RS-24 試點的 `deadline_missing`、RS-32 的拒收原因），不用合成的假失敗。
2. 用 RS-24 六筆契約與 RS-26 本機樣本跑過：與現有 `pilot.py`／`intake.py` 的結論逐筆一致（不能比它們寬，也不能無故更嚴）。
3. 故意製造「每個 frame 單獨全綠、合起來矛盾」的批次（例如同一公司同一季兩筆不同營收），G1～G3 必須抓到。
4. 接進 `npm run verify:research` 後，既有測試全數照過。
5. 不改任何既有收據、事件、tag。

**成本**：6～9 個工程日（F1～F5 的包裝約 3～4 日，G1～G6 約 2～3 日，fixture 與接 CI 約 1～2 日）。純標準庫，沒有新服務、沒有模型呼叫、新增購買 0 元。

**風險**：frame 分類若切太細會變成新的維護負擔；Teddy 一個框架改了十幾版，研究 frame 的欄位也不要預期一次到位，所以先做 F1～F3＋G1～G3，其餘第二批。

### 3.2 【最值得③】方法卡改寫成 pattern 格式——先出候選，不先宣稱有效

**改哪裡**：新增候選版本（例如 `0.2.0-candidate`），放獨立目錄，**不動現有三張 0.1.0 卡**（portable README 已規定舊版號、包與 receipt 不重用不覆寫，包版號也不能代替方法版本）。每張卡加三個欄位：**作用力**（這步為什麼會跟別的要求拉扯，例如「要快 vs. 要回原件」）、**失敗樣態與反例**（取自真實退補與審查發現）、**驗證**（對應 3.1 的哪個 frame 檢查，哪些只能人工）；再加「與其他卡的關係」。

**為什麼、以及我不確定的地方**：這項**沒有證據支持它會讓 claude.ai／ChatGPT 更能照做**。公開資料裡 Teddy 的 pattern 檔多半是「檢查清單＋範本＋常見錯誤」，是給 Claude Code 在有檔案系統、有腳本、能反覆迭代的環境用；聊天端是單次對話、一個附件、無腳本。聊天端更可能的失敗是漏讀必讀檔、上下文壓縮、不照 stop_when 停——這些靠**短而硬的停止條件與必答清單**，比靠更完整的 pattern 敘述更可能有效。所以我建議把它排在第三，而且驗收只驗「能否被讀回」，不驗「更好」。

**怎麼驗收**：①離線重建 bytes 一致、來源指紋與摘錄位置不漂移（沿用 builder）；②讀回測試：在新對話只給附件，要求列出必讀清單、引用所選卡的停止條件與一段原規則（這是 `self-check.md` 現有要求），看漏載率；③**不宣稱改善**：是否比 0.1.0 好，要等第 5 節 L4 的配對比較（同題 H0／候選、獨立評分），在那之前一律標「未證」。

**成本**：2～3 個工程日改寫與重建；讀回測試要本人再操作（我估約 30～45 分鐘，與 L1 的 75 分鐘分開）。

### 3.3 【最值得②】交 P4 的判斷包／rubric：提早在研究端擋

**現況**：RS-32 README 寫得很清楚：rubric 已通過 P4 的候選 schema，但判斷包「尚有未知值與待補效期，原 schema 仍拒收」；格式依 P4 固定 commit `40628ac954ebaa8eb59998205f5b9aa6d8d666a8` 的 `docs/specs/imap/2026-11-22-2027-adoption-chain.md`，schema 與來源各檔 SHA 在 manifest。這其實**已經是一個研究端的 frame gate 雛形**（U1 固定候選、「原件變更拒收」）。

**改哪裡**：把 RS-32 的做法固定成 F6 frame 的驗證：①用 `git show` 唯讀取得 P4 固定 commit 的 schema，**不複製、不 fork**（schema 的權威仍是 P4）；②本機對自己的 bytes 跑該 schema；③未知值只能用 schema 允許的哨兵值，不得填 false 或 0（RS-32 已守）；④每個欄位值回溯到 ledger 的 claim_id（F1～F4）；⑤效期欄位非空；⑥P4 commit 或 schema SHA 變了就拒用、不更新 pin。

**為什麼**：這樣「P4 收件拒收」在 RS 交件前就先看見，不用等 P4 回件才知道；而且每個欄位都有 claim_id，G1～G3 能一起檢查。

**怎麼驗收**：用 RS-32 現有的中間交件當負件（判斷包有未知值，必須被拒）與一個合成的完整件當正件（必須過）；P4 schema SHA 被改的負件必須拒用；RS-33（排定 2026-12-01（星期二））是第一個真實使用者。

**成本**：2～3 個工程日（大部分在 RS-32 已有的收集與核對腳本上整理成固定 gate）。P4 那邊的程式與流程**我沒有也不應動**；若 P4 想要同一套 gate 的反向檢查，由 P4 Assistant 另開。

**重要界線**：frame gate 擋的是**格式與內部一致**，不是研究內容對不對；P4 的採用仍是本人逐欄批准、作者不能自簽（v2 §2）。通過 gate 不等於可採用。

### 3.4 【第四】教訓→模式→固定檢查的閉環程序

**改哪裡**：寫一份程序文件（候選，放 `research/docs/harness-evolution/` 或 portable 的維護文件），把現有零件串起來：回流候選（`intake.py` 收到的 `lesson_candidate`／`error_report`）→獨立核實→本人裁示→三處同步：①pattern 文字（方法卡或 PLAYBOOK 紀律）②對應 frame 的固定檢查 ③負件 fixture；並且規定「同步的是 authority 一處，其他是引用」（借 SSOA）。

**為什麼**：v2 §7.3 的教訓試用管得到「這條教訓有沒有效」，但沒規定「採用後怎麼落到固定檢查」；Teddy 的 `PREVENT-CODING-STANDARD-VIOLATIONS.md` 就是這個動作的實例（根因＝prompt 缺規則→補規則）。**注意**：v2 規定教訓每領域有效可選教訓最多 10 條、每案最多 3 條，這個上限要照守；轉成固定檢查的教訓不算「可選教訓」，因為它變成強制檢查，所以需要本人明確裁示它從「可選」升級為「強制」。

**怎麼驗收**：拿一個真實案例走完一次（建議用 PLAYBOOK 1b④ 那次「reviewer 失敗≠能力不可得」或 RS-17 彩排的退補原因）：能從教訓條文一路追到哪支檢查、哪個負件。

**成本**：1～2 個工程日（文件為主）；第一次實際走完要等有被採用的教訓，時間未知。

### 3.5 其他評估項目

**聊天端能不能自驗（要求評估的第三項）**：結論是**可選、不能當正式判定**。
- ChatGPT：官方說明寫資料分析時會在有狀態的 Jupyter 環境執行 Python，並要求使用者檢視產生的程式與假設；**環境不能對外發網路請求**（OpenAI Help「Data analysis with ChatGPT」，2026-11-19（星期四）讀取）。這代表它能做 F2 重算與格式檢查，**不能**自己回原件核對來源。
- claude.ai：官方說明寫 Skills 功能需要開啟「程式碼執行與檔案建立」（Claude Help「Use skills in Claude」，2026-11-19（星期四）讀取）；我也嘗試讀「analysis tool」說明頁，但回來的是空殼頁面，所以**分析工具本身的細節我沒讀到，列為未知**。repo 的 `platform-limits.json` 另記 chat skill ZIP 的數值上限官方未列。
- 共通：模型自己會不會真的執行附上的腳本、用哪個 Python 版本與套件，**每次對話都不保證**；repo 的 portable 預算是每個平台只放 1 個檔案（`package_file_budget: 1`），若要附腳本得塞進同一檔或另開預算，需要另案決定。
- 所以建議：自驗結果只當「自述」放進回流報告（跟現有自檢清單同等級，`self-check.md` 已寫「自檢不能冒充獨立審查或正式 validator PASS」），**正式判定只在開發機收件端**。

**停止條件（自動修正迴圈要不要設）**：研究層已有 PLAYBOOK 1b④、v2 §5。若將來在聊天端要求「驗證失敗就自己修」，我建議明寫：最多兩輪自修；同一錯誤碼連兩次就停、標 `needs_supplement` 交回；**模型不得修改驗證規則本身**（只有 owner 能改 gate）。這是我的推論，不是 Teddy 的公開做法。

## 4. 平台限制的來源與狀態

| 項目 | 狀態 | 來源 |
| --- | --- | --- |
| ChatGPT 檔案上傳：單檔 512 MB、文字約 200 萬 token、Free 每日 3 個上傳、Free 每次對話 5 檔 | repo 已記，檢查日 2026-11-13（星期五） | `portable/platform-limits.json`（OpenAI Help File uploads FAQ） |
| Claude 檔案單檔 30 MB、檔數無固定上限但受 context 容量約束 | 同上 | 同上（Claude Help Upload files） |
| ChatGPT 資料分析：Python、有狀態 Jupyter、**無對外網路** | 本輪新讀 | OpenAI Help「Data analysis with ChatGPT」，2026-11-19（星期四） |
| claude.ai Skills 需開「程式碼執行與檔案建立」；Team／Enterprise 需組織管理員在政策頁開啟 | 本輪新讀 | Claude Help「Use skills in Claude」，2026-11-19（星期四） |
| 你的方案實際有哪些工具、記憶、搜尋是否能關 | **未知**，本票沒登入兩平台 | 本人 75 分鐘試用的第 1 步就會暴露 |
| ChatGPT 自訂 MCP 完整寫入限 Business／Enterprise／Edu，Pro 只列讀取／搜尋 | v2 在 2026-11-14（星期六）重讀官方文件；本輪**沒有重驗** | v2-final-design §3.1 |

## 5. 時程與「正式作業」的定義

先講我對「他們到底還有多久才完成」的理解：你說的「他們」我當成「研究層與產業地圖那兩半」。產業地圖由 P4 Assistant 另開票研究，所以這節只對**研究層**給時程，產業地圖只列研究層交給它的已知排程：RS-33 排 2026-12-01（星期二）；RS-32 README 寫 8 個金控 Q3／BVPS 數字待 2026-11-30（星期一）後補查；RS-32 的 commit 標題寫「12/15 前」，我讀成 2026-12-15（星期二）是交 P4 的期限。這幾個日期是 repo 內文件寫的，我沒有向 P4 側核對。

### 5.1 「正式作業」分四級

現有設計沒有一個叫「正式作業」的單一門檻；我把它拆成四級，**每一級的前提都是前一級完成**。

| 級 | 意思 | 還差什麼 | 卡在誰 | 誠實的日期範圍與理由 |
| --- | --- | --- | --- | --- |
| **L1 正式試用**（人在迴路） | 你用 claude.ai／ChatGPT 讀同版包、做研究、整段貼回；repo 收件成 `candidate／unverified`；兩方向接手各驗一次 | **你的 75 分鐘兩平台操作**（`TWO-PLATFORM.md`：四個新聊天，約 75 分鐘，含搬運與緩衝；這是估計，沒有實測）。包 `jcv-pilot-a 0.1.0-candidate` 已在 RS-26 製好、本機合成樣本已收件；你操作前要確認下載連結可用（包檔 `payload/pilot.md` 在 entry 分支上存在，我沒有驗遠端連結）。中間每個方向要 Assistant 收件並提交狀態各一次，所以不是連續 75 分鐘 | **你本人排時間＋Assistant 收件**；不卡工程、不卡時間 | 你排定後 **1～2 個日曆日**內可做完；若平台不能附檔、額度不足，照 `TWO-PLATFORM.md` 回報限制、不加購，那就停在這級。**日期取決於你什麼時候開始，我不替你定** |
| **L2 收件可入正本** | 聊天端回流的教訓或候選，經獨立核實與你裁示後，進研究正本（main 固定 commit） | ①L1 拿到真平台回件。②「回流候選獨立回原件核實」這張票：`INTAKE.md` 與 `v2-pilot-d1-prep.md` 都把它列為下一張，我在 repo 內**沒找到它已做完的證據**。③你對每筆候選的裁示。④涉及預測的，還要走 decision-calibration 原 registry 的專用分支；`intake.py` 的 `pr_eligible` 目前**永遠為 false**，這是刻意設計 | **工程（核實流程票）＋你（裁示）**；市場結果不在這級 | L1 完成後 + 工程約 3～5 個工作日（我的估計）。若 L1 在 2026-11 底前完成，L2 的**流程**最早 2026-12 上旬可就緒；但「第一筆真實候選真的進正本」要等有候選、核實完、你裁示，**這一步沒法預先給日期** |
| **L3 日常作業，唯讀版**（不靠開發機即時在線） | 聊天端不用你搬檔，直接讀同一份核准的版本（v2 的 R2 遠端閘道，**只含唯讀**）；回流候選仍由你貼回，因為 ChatGPT 缺寫權時 v2 §3.1 規定用貼回、不能偽裝成寫入 | v2 階段 2（各 repo 內部接線，9～15 個工程日）加階段 3（獨立服務、OAuth、兩平台真讀回、過期／越權／撤回／限額負件、備份復原，約 5～8 個工程日）；你另要批准對外 HTTPS、費用（v2 建議上限服務＋儲存 US$25／月、一次測試模型費 US$20，部署前按當時報價重估）、落點。**「候選自動寫入、自動接手」不在這級**：那是 v2 階段 4（接線約 3～5 個工程日，新增模型費建議上限 US$30／月，另案批准；兩網站寫入未通仍標人工），本文件不把它算進 L3 | **你（批准費用與對外服務）＋工程＋兩平台方案能力（未驗）** | 以 v2 §11 的週數換算：階段 2 其後 2～3 週、階段 3 再 2～3 週，合計 **4～6 週**，不含你批准與等待。**舉例（假設 L1 在 2026-11-30（星期一）完成，這只是算式示範，不是預測）**：最早 2026-12-28（星期一）～2027-01-11（星期一）。階段 4 要在其後另加並另批。這是容量估計不是承諾；寫權只影響階段 4，不影響這級；這級的未驗前提是你的 ChatGPT 方案能否使用自訂 MCP（v2 §3.1 讀到的文件列 Pro 只有讀取／搜尋，完整 MCP 列 Business／Enterprise／Edu，本輪沒有重驗） |
| **L4 方法晉級**（被證明比原方法好） | 例如 pattern 化方法卡、本提案的 frame gate，被量到比原方法好，才可提請你採用為正式規則 | v2 §7.2：**市場結果類目前只觀測、正式方法晉級凍結**；每個單一比較至少 30 個合格配對群組，晉級要開發與獨立留出各至少 30 群，固定留出 20% 時整個計畫至少 150 群；n<10 只列件數、10～29 只能描述不能宣告改善。非機率的取證方法可先走「獨立新案例、同資料 H0／候選配對」，但群組產量未知 | **時間（等結算與樣本）＋你（批准量測與裁示）** | **市場類：不確定，以年計**。v2 的算法：P4 十個非重疊 20 日群組最快需 209 個後續交易日，30 群需 629 個（約 2.5 年，我以每年約 245 個交易日換算）。目前兩筆 forecast 的窗口是 2027Q1：RS24-A-05（三集瑞單季營收是否超過 2026Q1）與 RS24-A-06（臺慶科對千如的營收年增率差）；兩筆的 `due_at`／`settle_by` 都是 null，要你先封存各公司正式公布期限 T（A-06 取兩家較晚者）再 +7 日曆日。契約規定結算用**單季營收**，不可用單月替代。若 T 取 Q1 財報期限 2027-05-15（星期六）順延至 2027-05-17（星期一），+7 日最早約 2027-05-24（星期一）；**這是我的推論，期限尚未封存**。兩筆共用同一個 `cluster_key`（`2027Q1-direct-revenue-common-window`），所以只算同一個共同窗口群組，不能當兩個獨立樣本，離 10 群還差很遠。**非機率取證類：不確定**，要先有可達的樣本量規畫 |

**這四級的順序有一個實務推論（我的判斷）**：frame gate（3.1、3.3）屬於 L2 的準備工作，因為 L2 的瓶頸就是「怎麼快速、可重複地驗證回流候選」；方法卡 pattern 化（3.2）只有在 L4 的配對比較裡才有意義。所以如果你只想盡快讓兩平台開始正式試用，**什麼都不用先做，先做 L1**。

### 5.2 「第一步一定是你的 75 分鐘」——為什麼

L1 之前，兩平台能不能附檔、記憶能不能關、同版包能不能完整讀、接手要不要重講背景，**全都是未驗**。這些是後面所有級別的共同前提，而且只有你能登入操作。frame gate、pattern 化、遠端閘道全部是在這些答案出來之前蓋的房子，所以順序不能反過來。

### 5.3 這份提案怎麼接進時程

| 接點 | 說明 |
| --- | --- |
| 與 L1 的關係 | 不阻擋。L1 用的包已製好；3.1～3.4 都不改該包。 |
| 與 RS-33（2026-12-01（星期二）） | 3.3 的 P4 判斷包 gate 可以在 RS-33 實戰；這需要 3.3 在 12-01 前做完，屬於我的建議排程，是否做由你決定。 |
| 與每日核對 | 現有的 `pilot.py daily` 不動。 |

## 6. 建議下一張票

只列建議，不自己開票。每張一句目標＋驗收。

| 序 | 票名（建議） | 目標 | 驗收 | 估計 |
| --- | --- | --- | --- | --- |
| 0 | （非新票）本人 75 分鐘兩平台試用 | 讓 L1 真的發生，取得兩平台真實限制與回件 | 四次完整回答貼回；兩方向接手是否免重講背景；人工搬運次數完整列 | 你排；75 分鐘（估） |
| 1 | frame 契約與固定驗證器（F1～F3＋G1～G3 第一批） | 聊天端回流候選的**主張內容**在收件時被機械判定，且跨筆矛盾被抓到 | 負件取自真實歷史漏網；與現有 `pilot.py`／`intake.py` 結論逐筆一致；G1～G3 抓到「各 frame 全綠、合起來矛盾」的批次；進 `verify:research` 後既有測試照過 | 6～9 工程日 |
| 2 | 交 P4 判斷包的研究端前置 gate（F6） | 「P4 收件拒收」提早在研究端看見，欄位可回溯到 claim_id | RS-32 中間交件被正確拒收、合成完整件通過、P4 schema SHA 變更時拒用；RS-33 實際使用一次 | 2～3 工程日 |
| 3 | 回流候選獨立回原件核實流程（`INTAKE.md` 已列） | 候選能被**沒有寫來件的人**回原件核實並記差異 | 一筆真實或彩排候選走完：新舊日期／段落／指紋差異留收據；原件不可得維持 `unverified` | 3～5 工程日（L2 的實際門） |
| 4 | 方法卡 pattern 格式候選版（`0.2.0-candidate`） | 方法卡補作用力、失敗樣態、驗證欄位，另號候選 | 離線重建一致、舊 0.1.0 不動、新對話讀回測試漏載率；**不宣稱更好** | 2～3 工程日＋你 30～45 分鐘 |
| 5 | 教訓→模式→固定檢查的閉環程序 | 一條被採用的教訓同時落到 pattern 文字、固定檢查與負件，且 authority 只有一處 | 用一個真實教訓走完一次可追溯；可選教訓配額（每領域 10 條）規則照守 | 1～2 工程日 |
| 6 | 兩平台自驗附件預算決策 | 決定自驗腳本要不要附、塞哪裡 | 本人裁示；若附，標明「自述不算正式」且腳本只用標準庫、純離線 | 0.5 日＋你的裁示 |

## 7. 未證明與沒做

- 沒有重跑 Teddy 的專案，沒有對照組；「Pattern Language 讓 AI 連跑 8 小時 40 分」與「25 個 frames」是你轉述的貼文，我沒在公開處核到原文。
- 我讀了 Teddy 公開 repo 的部分檔案（`CLAUDE.md`、`SKILL.md`、`AUTHORITY-REGISTRY.yaml`、`deterministic-review-rules.yaml` 前段、`aggregate.md` 前段、`must-fail-conditions.md`、`FAILURE-CASES.md` 與 `PREVENT-CODING-STANDARD-VIOLATIONS.md` 前段），不是全部；沒有搜到的機制（停止條件的數字、aggregate-wide 掃描）不等於不存在。
- 研究層對照只靠讀檔：我沒有逐行審 `validate_ledger.py` 等程式，「沒看到跨筆檢查」是依函式清單與關鍵字搜尋，建議第 1 張票開工時第一步先實際讀完再確認。
- 成本與工時全是容量估計，沒有歷史工時依據；日期範圍都標了前提，不是承諾。
- L1～L4 是我為了回答你的問題拆的，不是現有設計的正式術語；是否採用這個分級由你決定。
- 兩平台方案能力、記憶／插件污染、是否真能執行腳本：全未驗，本票沒登入兩網站。
- 本票沒改任何規則、方法卡、rubric、skill、portable 包、試點事件；沒有上傳、沒有碰正式機、沒有用任何秘密；本票所有網頁讀取都沒有上傳任何圖片或私人資料（搜尋詞只含公開人名與技術詞）。
- 共用環境檢查 `python3 /home/chenkuichen/.config/jcv-development/shared-context.py check` 在沙箱裡跑不了，**請 Assistant 外層代跑**；我沒有執行，也沒有據此做任何環境操作。

## 8. 給 Assistant 外層代跑的一條指令

```bash
python3 /home/chenkuichen/.config/jcv-development/shared-context.py check
```

預期輸出與 revision 以 AI_CONTEXT 頁首（revision 139）為準；若 revision 或 state SHA 不一致，不得依本文件做任何 VM／project 判斷（本文件沒有做環境操作，所以不受影響）。
