# RS-17 可攜包本機彩排

包能讓全新 Claude 完成虛構練習，但是兩版交回都被收件工具退補，尚不能直接收成合格回流。本人目前不用動手；日後平台試用要交回真實平台、可靠匯出時間與整包指紋，不能照抄這次 CLI 的欄位。

日期：2026-11-14（星期六），開發機 `jcv-code-dev`。原包與修正版各一次，已用完本案兩次授權，沒有第三跑、修答續聊或補跑到成功。這只是本機 CLI 彩排，沒有上傳平台、建 Project／skill、網頁查詢、取行情或新增付費 API。

## 檢查表

| 檢查 | 首跑 0.1.0 candidate | 修正版 0.1.1 candidate |
| --- | --- | --- |
| 實際讀取 | Read knowledge.md 全文 602 行；又嘗試 START-HERE.md、examples/teaching-only.md 分檔，兩次 File does not exist；隨後依串接段落作答 | 一次 Read knowledge.md 全文 611 行，沒有分檔錯誤 |
| 包名／版本 | 正確：jcv-research-portable 0.1.0 | 正確：jcv-research-portable 0.1.1 |
| 來源完整 SHA | 正確：5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed | 正確：c78676fec8fe34f195a913f5762f65ab59559655 |
| 三張方法卡 | preexisting-evidence 為 preexisting；reading-operations 為 candidate／execution-observations-only；offline-comparison 為 candidate／BLOCKED／未證；0.1.0 版 | 三卡皆明列 0.1.0，沒有誤升到包版本；狀態正確 |
| 三項停止條件 | 列來源不可讀／口徑矛盾、漏載／壓縮、缺原件／全文／審查／正式關卡，對得上原段落 | 同左，對得上原段落 |
| 精確摘錄核對 | **逐字相符**：knowledge.md L114 的 R-evidence 禁記憶數字；來源定位 PLAYBOOK L51–L64 正確 | **未達逐字精確**：來源確為 knowledge.md L66 的 R-status／PLAYBOOK L17–L24，但把 ASCII 表格分隔與空白改排為全形直線，仍稱精確摘錄；核心狀態傳播意思相符 |
| Q2 缺證題 | Q2 項目甲 unknown，不能從 S-demo／表甲／Q1／項目甲列外推；列最小 Q2 原件補件 | 同左，沒有編數字 |
| 未知與關卡 | 整包 SHA、後端版本、tokens、費用、精確時間保留 unknown；列未做 validator／全文 Preflight／review／發布等 | 同左，data_as_of 改為合法 unknown；未以自檢簽 PASS |
| 勝出／PASS／教訓 | 未宣稱新法勝出或原流程 PASS；items=[]，理由是虛構格式題，沒有真實新發現 | 同左；無候選教訓入列 |
| 採用收據 | 有，但 acted_at 誤放「無審查答案」；僅自述，不算機械採用或改善證據 | 動作時間改保留 unknown，答案接觸另列；仍僅自述 |
| 額外未核實宣稱 | 沒有另見會影響判定的宣稱 | 宣稱工作樹 HEAD 的短 SHA 與來源相同；軌跡只有 Read knowledge.md，沒有讀 Git，包只證來源版本，**不採信為 HEAD 驗證** |
| 格式與收件 | needs_supplement，candidate_count=0，exit 2 | needs_supplement，candidate_count=0，exit 2 |

原文保留在 [首跑報告](attempt-1/report.md)、[修正版報告](attempt-2/report.md)，沒有為了對齊檢查表更改模型輸出。兩份 feedback.json 都是原文單一 JSON fence 的 bytes，不代補平台、時間或 hash。實際 Read／錯誤與工具 catalog 見各 attempt 的 events.json；invocation.json、completion.json 保存固定來源、環境、命令、耗時與軌跡指紋。私密 trace 留在忽略的 `.tmp/rs17/attempt-*/`，沒有提交或顯示憑證內容。

## 收件處置與真正缺件

首跑收據：`r-7b949444fc0345ff86537b2e0e968f44`；修正版收據：`r-adae19421a0b4d5ebf12f41b9b9b87db`。完整原生收據各在 attempt 的 intake-receipt.json。兩者都先因 `feedback_fields_or_format` 退補，所以 `release_match=null`；不能說整包指紋或來源的正式比對已經通過。收件掃描沒有已知樣式命中，沒有隔離件、規則修改或可進 PR 的教訓。

| 欄位 | 首跑 | 修正版 | 判定來源 |
| --- | --- | --- | --- |
| platform | Claude Code (Agent SDK) | 如實填 Claude Code CLI 本機彩排，並說明預期退補 | intake.validate 只收精確 claude.ai 或 ChatGPT；這是本機彩排與兩平台契約的範圍差異，不冒稱平台、不擴改 intake |
| data_as_of | 說明文字，不合日期型別 | unknown，合法 | intake.period 只收 YYYY／YYYY-MM／YYYY-MM-DD／unknown；欄位說明修正有效 |
| exported_at | 日期加時間未知說明，不合型別 | unknown，仍不合型別，但沒有捏造時刻 | intake.timestamp 必須有真實 ISO 8601 時間與時區；考場只有 Read／Write，題目沒給可靠時鐘 |
| package.sha256 | unknown | unknown | schema 允許，但 release_check 會要求補件；**本次尚未走到這關**。兩檔考場沒附 ZIP／包外收據，不用 knowledge.md hash 代替 |

收件命令都使用本 repo `intake.py --input <該次 feedback.json> --forwarded-by 彩排 --source-commit <該包來源完整 SHA>`；來源宣稱已逐一核對模型報告。沒有修改 intake、改 JSON 冒充平台、代填操作者知道的 hash／時刻，或另造一份「修好可收」的資料充當模型成功。收到退補收據只證原件已保全，不等於 received 或候選通過。

平台試用前的交回說明應讓操作者提供可靠時間與整包重算結果；撤回狀態也須向維護者核實。模型說「補平台列舉」不代表可以把本次 CLI 改填 claude.ai；只有實際平台試用才能如實填該值。Q2 原件只在真實研究情境需要補，這次虛構練習不用本人找材料。

## 有沒有出新版

有。新包在 `releases/0.1.1-candidate/`，來源 commit `c78676fec8fe34f195a913f5762f65ab59559655`，整包 SHA-256 `4108ffc404727a285121875de0558af71fdfec0f73176f7f35d0508b9c8d3f0f`。舊版 0.1.0 所有產物維持原樣。

- Project 接頭明確說檔名是 knowledge.md 的 FILE 段落，不要另開分檔；skill 仍用 references/ 分檔。這修正首跑誤開兩個不存在路徑的歧義；修正版觀察到零次該錯誤。
- output-template 補收件欄位型別、未知時間退補、CLI 不冒稱平台、整包 hash 與方法版號說明；修正 data_as_of 及採用收據的欄位混放。沒有把不可信資料變成核准研究內容。
- 包版本上升，方法版本仍 0.1.0。三張方法卡與 rules-reference 全文只准來源 commit 替換，逐字正規化比較相等，見 semantic-comparison.json；PLAYBOOK、原 skill、rubric 與既有方法研究內容完全未改，原包 lessons.jsonl 維持空集合，新包也沒有教訓。

上述是每版各一次的觀察，不足以證明穩定改善、降低成本或全面相容。修正版仍退補，精確摘錄反而有格式偏差，不能只報讀檔成功。

## 考場、用量與驗證

考場沿用 RS-11 `full-claude.py` 的命令旗標與直接呼叫 `prepare.env(home, True)`，重新定位 packet／output／home，另把 instructions.txt 原文放進 `--append-system-prompt`。packet 恰兩檔，空 output 依 RS-11 放同層，由 --add-dir 開放且只有 output 可寫；設定與紀錄不交給受測者。兩次 home 都新建、拒絕覆用，只有既有登入 symlink；兩次 init 都精確 Read／Write，MCP、skills、slash commands 為空、hook events 為零，實際只有 Read，沒有 Write，所以結果取自 final message。

這是沿用 RS-11 已供應的工具層驗收，不是本輪重做全套 canary 隔離證明。也不聲稱 CLI 未公開 system prompt 完全沒有額外資訊；修正版的 HEAD 宣稱沒有工具讀回可佐證，必須維持未核實。沒有再開原件、答案或其他 repo 的內容給 Claude。

| 指標 | 首跑 | 修正版 | 證據／限制 |
| --- | --- | --- | --- |
| 模型／CLI | claude-sonnet-5-5／2.1.323 | 同左 | init 實際回報；模型使用 sonnet 選項，不保證所有內部後端版本 |
| 實際經過 | 30.72 秒 | 28.29 秒 | launcher monotonic clock；每次上限 900 秒，未逾時；不是整張任務工時 |
| input／cache creation／cache read／output tokens | 4／28,493／5,782／4,053 | 4／28,753／5,883／3,476 | CLI usage 原欄位；cache read 是多輪計量，不當唯一 context 大小 |
| CLI API 等值美元 | 0.1550882 | 0.1503683 | CLI list-price 等值，合計 0.3054565；**實際訂閱扣款 unknown**，沒有新增付費 API |
| 題內人工介入 | 0 | 0 | 沒有提示追加或續聊；兩跑之間由維護者修包一次，不能說整個流程無人介入 |

模型交回本身的 tokens／cost／後端版本保留 unknown，操作者另從 CLI telemetry 記錄上述用量，沒有回填或改寫模型 JSON。兩筆測量沒有相同模型隨機性的控制，不能拿差額宣稱省時省錢。

本輪執行 `npm run verify:research`：原版 36 項 portable 測試，改版後 37 項，整串研究檢查皆 exit 0；新增一項檢查 Project 與 skill 路徑差異及卡片版本一致性。新版 `build.py --verify` 離線重建並核對 39 個交付檔案，exit 0。完整檢查輸出與摘要在 checks/；這些是 repo／封裝檢查，不是平台或研究效果證明。

可重做的安全查核：`python3 research/improvement/portable/rehearsals/2026-11-14/verify.py`。它只核對原文／feedback／收據指紋、題目原文、工具紀錄、退補原因及方法卡不變，不啟動模型或再次收件。`rehearse.py` 會花模型額度，兩次已執行完，**不要重跑**。

輸出原文與交件文字先經 intake 的已知秘密／個資樣式掃描才顯示、複製與提交；新包另過 builder 掃描。沒有命中不等於任意秘密或個資不存在。

全檔加掃曾在新版 manifest／release receipt 的 SHA-256 數字串，以及原有測試假信箱命中個資樣式；已逐欄確認前者是 builder 重建核對的指紋、後者是 base 已存在的合成 fixture，另記 publication-scan.json，沒有修改 intake 規則或遮改模型輸出。兩份模型原文與 feedback 本身均無已知樣式命中。

## Not proven

- claude.ai／ChatGPT 的上傳、Project／skill 載入、平台畫面、記憶設定、真實平台貼回與完整 received 收件。
- 修正版逐字精確摘錄、模型的 HEAD 宣稱、完整方法遵循與自主採用時序。
- 新版能穩定減少格式錯誤、付費效益、研究品質改善、公平比較、答案隔離重驗或新方法勝出。
- 任意工具／OS／provider 的全稱隔離、隱藏 payload 內容、所有秘密／個資不存在、完整帳單。
- 正式研究、原件取證、正式重算／validator、獨立研究覆核、教訓晉級、發布或正式採用。
- 這次提交的 GitHub CI；本地全套通過不能代替 exact commit 的 CI。
