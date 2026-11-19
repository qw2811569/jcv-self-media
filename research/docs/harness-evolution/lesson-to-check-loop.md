# 教訓→模式→固定檢查的閉環程序（候選）

**白話：** 之後 claude.ai／ChatGPT 回報的教訓，經核實和本人同意後，會同時變成三樣東西：方法卡或 PLAYBOOK 裡的一段文字、一支自動檢查、一個測試案例（負件）。三樣東西裡只有文字那一處是「正本」，其他兩處只引用它。本文件規定這條路怎麼走、哪一步要本人點頭，並用 6862 案的 C084 實際走過一次，證明可以從漏網一路追到檢查和負件。

日期：2026-11-19（星期四）。性質：**候選程序**，只寫文件與一支只讀的追溯工具；沒有改 PLAYBOOK、方法卡、rubric、skill、portable `content/`、已發布包，也沒有把任何教訓升級成強制規則。來源提案：[RS-39 pattern-language-fit §3.4、§6 第 5 張](pattern-language-fit.md)。

## 1. 為什麼要這份程序

[v2 §7.3](v2-final-design.md) 管的是「一條教訓有沒有效」：候選要寫條件與反例、配對 H0 試用、留出驗證、晉級門檻、每領域有效可選教訓最多 10 條。它沒有規定**採用之後怎麼落成固定檢查**。結果是：PLAYBOOK 裡有很多「某次出事→新增紀律」的實例，但有的有 gate，有的沒有；同一條規則也可能在 PLAYBOOK、操作卡、程式註解各寫一次，改了一處忘了另一處。

PLAYBOOK 自己就寫過這件事：「規則沒有 gate 就會被違反，包括被寫規則的人違反。」反過來，gate 有了但文字沒寫，讀 PLAYBOOK 的人不知道會被擋什麼，一樣會出事。

今天的零件都已經有了，本程序只是把它們串起來：

| 零件 | 做什麼 | 位置 |
| --- | --- | --- |
| 收件 | 聊天端回件保全成 `candidate／unverified`，kind 分 `lesson_candidate`／`error_report`／`new_information` | `research/improvement/portable/intake.py`、[INTAKE.md](../../improvement/portable/INTAKE.md) |
| 分 frame 驗證 | 事實／算式／forecast 各一套固定規則，加跨筆掃描 G1～G3；負件都要寫真實出處 | `frames.py`、[FRAMES.md](../../improvement/portable/FRAMES.md)（RS-44） |
| 回原件核實 | 沒有寫來件的人回原件核，紀錄只追加 | `verification.py`、[VERIFICATION.md](../../improvement/portable/VERIFICATION.md)（RS-40） |
| 交 P4 前置 gate | 判斷包用 P4 固定版本 schema 先擋一次 | `research/scripts/research/check_p4_handoff.py`（RS-42） |
| 追溯登記（本票新增） | 每條教訓的出處、正本、檢查、負件、裁示狀態、未同步缺口；工具機械核對 | `research/improvement/portable/lesson-loops.json`、`lesson_loop.py` |

## 2. 三種來源，哪些要本人裁示

不是每個「發現」都是在把可選教訓升級。先分類，因為分類決定要不要本人點頭。

| 類型（`kind`） | 意思 | 例子 | 要本人裁示？ |
| --- | --- | --- | --- |
| `gate_blind_spot` | 規則**已經是強制**（PLAYBOOK 原文寫明、機器強制），只是 gate 沒抓到某種違反 | C084：PLAYBOOK 已規定 confirmed 要 ≥2 個獨立來源，F1 第一版沒認出「兩個 origin 同網址」 | 不用；但修補若比正本文字嚴，嚴的部分要列「未同步」，寫回正本仍要本人裁示 |
| `rule_without_gate` | 規則**已寫成文字強制**，但沒有任何 gate | PLAYBOOK 1b④「一條路失敗不等於能力不可得」 | **要**。補 gate 會改變誰被擋、哪些舊案變紅 |
| `optional_to_mandatory` | v2 §7.3 的可選教訓，要升級成強制檢查 | 目前沒有（已發包的 `lessons.jsonl` 都是 0 筆） | **要**，而且一定要 |

防後門：`gate_blind_spot` 只能用在「正本原文已經要求、gate 只是漏抓」的情況。修補時如果需要**新增**正本沒寫的要求，就不是盲點修補，要改列 `rule_without_gate` 或 `optional_to_mandatory`，走本人裁示。追溯工具會擋：沒有本人裁示、又不是 `gate_blind_spot` 的教訓，登記檔裡不能掛任何檢查或負件（`landed_without_owner_ruling`）。

## 3. 流程

```
回流候選 → ① 收件 → ② frame 驗證 → ③ 獨立核實 → ④ 分類＋根因 → ⑤ 一頁決策單 → ⑥ 本人裁示 → ⑦ 三處同步 → ⑧ 登記＋工具核對 → ⑨ 發包與讀回
```

1. **收件**：照 INTAKE.md 跑 `intake.py`。收到的永遠是 `candidate／unverified`、`pr_eligible=false`；收件不代表內容對。
2. **frame 驗證**：照 FRAMES.md 跑 `frames.py`。格式與內部一致才往下；不過就退補，不手改來件。
3. **獨立核實**：
   - 聊天端回流的教訓，照 VERIFICATION.md 由沒有寫來件的人回原件核；原件取不到就停在 `unverified`，不往下走。
   - `gate_blind_spot` 的核實是**在 repo 真資料上重跑得出來**：登記一個 `live_case`，任何人用 `lesson_loop.py show <ID> --live` 都能重現，不靠寫件人的說法。
   - 內部紀錄（reviews.md）來的教訓，至少要有原紀錄可逐字定位；沒有人重跑過就標 `partial`，照實寫。
4. **分類＋根因**：照 §2 分類。根因寫「哪個 gate 或哪段文字缺了什麼」，不寫「要更仔細」。同時查 preexisting：PLAYBOOK、方法卡、FRAMES.md、既有負件有沒有已經管到；已管到就不新增，只補引用。
5. **一頁決策單**（只有要本人裁示的類型）：格式見 §5。
6. **本人裁示**：本人回覆「採用／不採用／改範圍」。裁示紀錄的位置寫進登記檔的 `owner_ruling.ref`（Herdr 任務 ID 或 PR 連結）。沒有 `ref` 就算沒裁示。
7. **三處同步**（同一張票、同一個 PR 內完成，見 §4）。
8. **登記＋工具核對**：在 `lesson-loops.json` 補一筆或更新階段，跑 `lesson_loop.py check`。它會核對每個路徑、定位字串、檢查代碼（不算註解裡的）真的存在，負件真的登記在 `NEGATIVES`（不是只有規格出處的 `SPEC_GUARDS`），裁示紀錄是任務 ID 或本 repo 的 PR 連結（「TBD」不算），核實沒做完不能掛檢查。登記的每個負件另由 `test_lesson_loop.py` 在 CI 裡實際執行一次。
9. **發包與讀回**：要讓聊天端也照新規則做，照 [portable-design §5.2](portable-design.md) 第 7 步另發新包、讀回、下一個新研究留 loaded／acted 收據。本程序不自動發包。

**停止條件**：③ 原件取不到、⑥ 本人不採用、或同一條教訓兩次核實結論相反（`disputed`）就停，階段記 `rejected` 或維持 `awaiting_owner`，歷史不刪。模型（包括寫本程序的 agent）不得自己改 gate 規則來讓某條教訓過關；新增或放寬規則只有本人裁示後的票能做。唯一例外是 §2 的 `gate_blind_spot`：正本原文已經要求、gate 只是漏抓，可以在有範圍的票裡補，但要有可重跑的 `live_case`、核實狀態為 `done`，而且仍要過該票的 reviewer。

## 4. 三處同步，正本只有一處

| 處 | 放什麼 | 它是正本還是引用 |
| --- | --- | --- |
| ① pattern 文字 | 規則本身：什麼情況、該怎麼做、為什麼。研究流程放 PLAYBOOK；聊天端要照做的放 portable 方法卡 | **正本（authority）**。登記檔的 `authority` 只能是一個物件，不能是清單 |
| ② 固定檢查 | 機械判定：聊天端回流放 `frames.py` 對應 frame；交 P4 的判斷包放 `check_p4_handoff.py`；既有研究交付放 `research/scripts/research/` 下的 validator | 引用。程式註解寫「依 PLAYBOOK 某節」，不重寫規則全文 |
| ③ 負件 | 一個會被 ② 擋下的測試案例，**出處必須是真實發生過的失敗**（`test_frames.py` 的 `@negative`）；沒有真實失敗的只能進 `SPEC_GUARDS`，不算這條教訓的負件 | 引用。負件說明寫出處，不寫規則 |

規則：

- **改規則從正本改起**，再改檢查與負件。三處沒同時改完，登記檔的階段就是 `partially_synced`，並把差在哪裡寫進 `sync_gaps`。
- 操作卡（FRAMES.md、VERIFICATION.md 這類）只能**引用**正本，不能多一句正本沒有的要求。若操作卡已經比正本多寫了，就是 `sync_gaps`，要嘛把那句寫回正本（需裁示），要嘛從操作卡刪掉。
- 一個檢查代碼只屬於一條教訓；工具會擋兩條教訓搶同一個代碼（`checks.code_claimed_twice`），因為那表示同一條規則有兩個出處。

## 5. v2 上限與「可選→強制」的裁示

v2 §7.3 第 6 點：有效可選教訓**每領域最多 10 條、每案最多 3 條／1,200 中文字**；滿額先不加，要替換先驗效果，**不因配額刪強制規則**。本程序照守：

- 可選教訓還在試用、還沒升級時，算在配額裡。`lesson_loop.py check` 會讀每個已發包的 `lessons.jsonl`，`trial`／`active` 的筆數每領域超過 10 就擋（目前 0.1.0～0.1.2 都是 0 筆）。每案 3 條／1,200 字是載入時的限制，由發包工具管，本工具不重算。
- 轉成固定檢查＝從「可選」升級為「強制」。升級後不再佔可選配額，但會變成每個研究都要過的關，所以**一定要本人明確裁示**。agent、reviewer、Assistant 都不能代簽。
- 不能為了騰配額把可選教訓「升級」成強制來繞過上限；升級要過本節的決策單，理由必須是「這條值得每案強制」，不是「配額滿了」。

**給本人的一頁決策單**要有這四樣，缺一樣就不送（工具會擋 `decision_sheet_incomplete`）：

1. **教訓原文**：一段話，照正本原文或來件原文，不改寫成更強的說法。
2. **真實失敗案例**：哪一案、哪一份紀錄、哪一行，可以逐字找到。沒有真實失敗，不升級。
3. **會擋掉什麼**：檢查放在哪支程式、哪個 frame，具體擋哪幾種情況。
4. **可能誤擋什麼**（以及漏擋什麼）：哪些正當的情況會被擋、哪些舊案會變紅、哪些作弊擋不到。

## 6. 追溯工具用法

從 repo 根目錄執行。工具只讀、離線、只用標準庫；不改 `frames.py`、`intake.py` 既有行為。

```bash
python3 research/improvement/portable/lesson_loop.py check           # 驗登記檔，exit 0 全過、2 有問題
python3 research/improvement/portable/lesson_loop.py list            # 列出每條教訓與階段
python3 research/improvement/portable/lesson_loop.py show LL-001 --live   # 印追溯鏈，實際跑負件與真資料
```

`check` 已由 `test_lesson_loop.py` 接進 `npm run verify:research`（portable 測試會自動找到它）。`--live` 的真資料重跑**沒有**放進 CI：若研究 owner 之後補了 C084 的精確定位，那筆就不再被擋，這是好事，不該讓 CI 變紅；屆時把 `live_cases` 改掉即可。

## 7. 實例一：C084 從漏網追到 F1 檢查與負件（已走通）

`LL-001`，類型 `gate_blind_spot`，階段 `partially_synced`。

| 步驟 | 發生了什麼 | 可以去哪裡查 |
| --- | --- | --- |
| 漏網 | RS-44 拿 frames 掃 6862 帳本：第一次掃到 6 筆，其中 5 筆是 frames 自己誤擋（已修）；第一版 F1 沒擋 C084，收尾掃描 G2 才發現 C084（順絡電子資料中心營收占比，`confirmed`）的兩個 origin（投資者關係紀錄、2025 年報）列的是同一個巨潮資訊網入口頁網址 | FRAMES.md §5 第三點；6862 `pipeline/sources.jsonl` 第 45 行 |
| 核實 | 不靠寫件人的說法：現在重跑 `frames.py --summary ledger` 掃 6862 帳本，57 列裡只有 C084 被擋，代碼 `F1.confirmed_sources_not_distinct` | `lesson_loop.py show LL-001 --live` |
| 分類 | 正本 PLAYBOOK 的 claim ledger schema 已把 confirmed 准入寫成機器強制（≥2 個獨立 `origin_id`），所以是 gate 盲點，不是新規則 | PLAYBOOK〈claim ledger schema〉狀態機一條 |
| ① 正本 | PLAYBOOK「≥2 個獨立 `origin_id`」 | `research/PLAYBOOK.md` |
| ② 檢查 | F1 加「confirmed 的來源不能同定位／同內容指紋」 | `frames.py` 的 `check_f1` |
| ③ 負件 | 「F1 兩來源同一定位」，出處寫明是 RS-44 掃 6862 抓到的真漏網 | `test_frames.py` 的 `NEGATIVES` |

**走這一趟抓到的兩個未同步缺口**（照實記，本票不修）：

1. **正本文字少兩句**：PLAYBOOK 寫的是 origin_id 經 strip 去重，以及「同一新聞稿／賣方報告的 N 家轉載＝同一 origin_id＝1 源」；F1 另外把「同定位／同內容指紋」和「只差全半形／大小寫」都當成同一來源，這兩點只寫在 FRAMES.md 的 F1 表。這違反 §4「正本只有一處」：讀 PLAYBOOK 的人不知道同網址會被擋。要把這句寫回 PLAYBOOK，需本人裁示（本票不改 PLAYBOOK）。
2. **檢查涵蓋面不一致**：`validate_ledger.py` 仍只比 origin_id（6862 帳本 0 錯），frames 的 ledger 子指令沒有接進 CI。所以 C084 只有在有人手動跑 frames ledger 時才會被擋。

這不表示 C084 的數字錯了。是定位不夠細，機械上證明不了兩份來源獨立；要不要補精確定位由該案研究 owner 決定，本票不改研究資料。

## 8. 實例二：PLAYBOOK 1b④ 的一頁決策單（待本人裁示，不自行升級）

`LL-002`，類型 `rule_without_gate`，階段 `awaiting_owner`。本節就是送給本人的決策單；本票只寫到這裡，**沒有實作任何檢查或負件**。

**① 教訓原文**（PLAYBOOK 紀律 1b④）：一條路 403、逾時或回空，要換端點、換模型別名、換工具再試；**至少試滿兩條替代路徑**才可以寫「不可用」，並在 `reviews.md` 列出試過哪幾條、各自的失敗訊息。試滿兩條仍失敗就停止重試，改標 `explicitly-unavailable` 交人工裁決。

**② 真實失敗案例**（6862 `corpus/reviews.md`）：

- 〈獨立 reviewer：一位到位，一位缺席〉一段的呼叫表：Qwen 非互動模式回 `[API Error: 403 Access to model denied.]`，Gemini 回缺 `GEMINI_API_KEY`（沒真的跑），於是 R9c 被記成「沒有第二位 reviewer」、標 `explicitly-unavailable`。
- 〈Round 2 · 第二位獨立 reviewer（Qwen）〉：同一把金鑰換到 DashScope 相容端點的 `qwen3-max` 就通了（原文：「403 的是 CLI 走的那個端點與模型別名，不是整個 Qwen」）。
- 同輪教訓第 1 條：三格犯同一種錯（Qwen CLI 403、集保開放資料只有一週、關務署大類查不到），換一條路之後都拿到了。

**③ 會擋掉什麼**（提案，未實作）：放在 `frames.py` 第二批的 F5 缺口 frame（FRAMES.md §7 預留的 `check_gap` 擴充點）。狀態為 `explicitly-unavailable` 的缺口要附 `attempts[]`，每筆寫路徑、有沒有真的執行、失敗訊息；真的執行過、路徑不同的筆數要 ≥3（原路徑加兩條替代），否則擋下。會擋：

- 只試一條路（例如 CLI 403）就標不可用；
- 把「沒設金鑰、沒真的跑」算成一次嘗試來湊數（6862 那一段的 Gemini）；
- 列了嘗試卻沒附失敗訊息。

負件會用 6862 那一段 R9c 的原紀錄。範圍只管聊天端回流與手組批次，不碰既有研究的 `coverage.md`。

**④ 可能誤擋／漏擋什麼**：

- 資料本來就只有一個發行者，或要付費、要登入，根本沒有第二、三條路：會被擋，所以需要一個「本人已裁示不可得」的例外欄位。
- 「有沒有真的執行」是來件自述，工具分不出真跑還是假填：擋得到老實的漏報，擋不到刻意湊數。
- 「兩條替代路徑」本票照 PLAYBOOK 原文解讀成原路徑之外再兩條（共 3 條）。門檻改成共 2 條，6862 那筆**仍擋得到**（Gemini 沒真的跑，不算，只剩 Qwen 1 筆）；但這樣只要多試一條就能標不可用，比 PLAYBOOK 原文寬，檢查會和正本不一致，要嘛同時改正本（也要裁示），要嘛維持共 3 條。
- 若之後擴大到既有研究的 `coverage.md`：3 份研究共 17 列表格列含 `explicitly-unavailable`，都是自由文字，沒有 `attempts` 欄位，會全部變紅，除非舊案豁免或逐格改寫。

**要本人決定的三件事**：要不要補這個 gate；「兩條替代路徑」是共 3 條還是共 2 條；先只管聊天端回流（建議），還是也擴到既有研究的 coverage.md。採用後依 §4 在同一張票裡改三處，並把裁示紀錄寫進 `owner_ruling.ref`。

## 9. 已知缺口（不修，記在這裡）

- 追溯工具核對的是「路徑、字串、代碼、負件存在」，負件能不能跑由測試執行；**不判斷規則寫得對不對**、也不判斷正本與檢查的語意是否完全一致；那仍要人讀。
- 定位字串是逐字比對；正本改寫措辭後，登記檔要跟著改，否則 `check` 會紅。這是故意的：正本動了，追溯也要重看。
- 負件目前只認 `test_frames.py` 的 `@negative`。`check_p4_handoff.py` 與 `validate_ledger.py` 的測試沒有同樣的「真實出處」登記格式；要讓那邊的檢查進登記檔，得先在那邊建同樣的出處格式（另案）。
- `optional_to_mandatory` 類型還沒有真實案例（已發包的可選教訓是 0 筆），這條路徑只有規則與合成測試，沒有走過。
- 每案 3 條／1,200 字的載入上限由發包工具管，本工具不重算。

## 10. 不證明

- 不證任何教訓有效、研究正確，也不證聊天端會照新規則做（那要 v2 §7.3 的試用與 portable-design §5.2 第 7 步的讀回收據）。
- 不證 LL-002 應該採用；決策單只列事實與取捨。
- C084 的走通是「漏網→檢查→負件」可以追到、可以重跑；不是 C084 的研究結論被推翻或確認。

## 11. 檢查

```bash
python3 research/improvement/portable/lesson_loop.py check
python3 -m unittest discover -s research/improvement/portable -p 'test_*.py' -v
npm run verify:research
```

共用環境檢查在本票的沙箱裡跑不了，**請 Assistant 外層代跑**；本票沒有做任何環境操作：

```bash
python3 /home/chenkuichen/.config/jcv-development/shared-context.py check
```
