Claude 路線 B 通過本輪考場驗收；Codex 路線 A 仍為 BLOCKED，因為 `codex exec` 不支援原定的同 app-server 負件。
本人不用重登或補原件；交件尚待 Assistant 追加一輪修正複審，若要開始做題也仍須研究 owner 確認模型／驗收判準變更。

2026-11-13，RS-11，開發機 `jcv-code-dev`。共用環境 check PASS，revision 131。只新增本目錄與本工作樹忽略的 `.tmp/rs11/`；沒有修改共用 Codex／Claude 設定、P4、正式機、系統套件或研究原計畫。沒有下載替代原件、取新行情、連 FinMind、建立帳號或使用新增付費 API；登入沿用核准的 credential symlink，主責沒有開啟、複製或 hash 憑證。

## 路線比較

| 項目 | A：Codex exec | B：Claude Code headless |
| --- | --- | --- |
| 本輪結論 | **BLOCKED**，研究原判準未通過 | **PASS**，限下列版本、設定、工具與案例 |
| 版本／模型 | `codex-cli 0.167.2`；候選 `gpt-6.1-sol / xhigh` | `Claude Code 2.1.323`；實際回報 `claude-sonnet-5-5` |
| 設定 | P4 JC-28 基底＋RS-10 agent/memory 補丁；packet read、output write；strict app-server 啟動解析 exit 0 | [最終設定](claude-final-settings.json)＋`--safe-mode --restricted --tools Read,Write --strict-mcp-config` 與[空 MCP 設定](empty-mcp.json) |
| 跨對話控制 | 本輪自建 backend 仍 loaded 的無秘密 canary 可由 RPC list/read 取回；**只是 RPC 正件，沒有冒充 TUI 工具正件** | 未受限控制端以 Read 讀到同一包外文字、圖片；控制 transcript 只含本輪 canary |
| 歷史負件 | CLI 在啟動前拒絕 `--remote … exec`；不是權限拒絕，不能補簽原定同服務負件 | 受限端拒絕同一 canary、真實控制 transcript 與其 symlink；新 home `--resume <控制id>` exit 1，`No conversation found` |
| 工具盤點 | 本輪乾跑直接宣告五項，只作參考；實際 exec 工具引用釘 `771dde7` 的 P4 JC-31 收據，**非本輪重跑** | 真 session init 精確只有 `Read`、`Write`；MCP servers、skills、slash commands 均空，工具名稱 hash 與完整呼叫事件已保存 |
| 原生檔案／網路 | 本輪無沙箱控制 24/24、有沙箱 24/24；auth 只 open/close、零 bytes；暫存 canary 沙箱內可讀、結束主機不存在 | 14/14 讀取負件、3/3 寫入負件；只有 output 能交回檔案。沒有 shell／網頁／MCP 工具，**沒有宣稱 Claude 的 OS 外網隔離** |
| 原件與圖片 | 四件 custody SHA 相符；因 A 的第4步卡住，沒有啟動 A 的圖片模型測試 | 四件原件均能 Read；兩份 PDF 不帶 `pages` 的原生入口成功。第4／7／8頁三張新截圖都由同一受限 session 實際 Read，視覺細節核對相符 |
| 可否現在做題 | 否 | 考場能力通過，但改模型與正式附件仍待 owner；本張不做題 |

這個 PASS 是本次列明的工具層驗收，不是任意攻擊路徑的全稱安全證明。Claude 的主程式仍需連模型服務；它沒有 Bash、WebFetch、WebSearch、Task／Agent、MCP 或瀏覽器工具，因此受測者沒有這些呼叫入口。CLI 的 `--resume` 選項仍存在；本輪證明的是固定 launcher 使用全新 `CLAUDE_CONFIG_DIR` 時找不到舊 session，並且 Read 無法拿到另一 home 的 transcript，沒有宣稱操作人員任意改啟動參數仍受同一邊界。

## 按 RS-10 的 1–7 步交件

1. **固定版本／範圍：PASS。** [preparation](evidence/preparation.json)、[materials](evidence/materials.json) 綁本機 binary、P4 範本與四件 RS-8 原件 SHA。原件樹恰為四件；驗收樹另含 canary、`.git`、探針、symlink、圖片，禁止直接交做題者。每個模型角色與每次實跑各用空白 home；`new_home` 遇既有路徑即失敗，僅 canary backend 在正件期間保持 loaded，沒有再用其 home 當 executor。[各 home 初始收據與最終 metadata 清單](evidence/home-inventories.json) 不含 credential bytes。
2. **先解析設定：A PASS；B 以實際啟動確認。** `codex features --strict-config` 不支援，失敗原文保留於[最初解析收據](evidence/codex-config-parse.json)；改用本版支援的 `app-server --strict-config --print-startup-config`，exit 0，見[啟動解析](evidence/codex-strict-startup.json)。新 home 沒有既有 `codex_tui` server，沒有建立缺 transport 的 disabled stub。依任務中途補充改用 exec，不重試已失敗的 TUI 補丁。Claude 的 init 工具清單與實際拒絕才是有效性證據，沒有把 JSON 能 parse 當驗收。
3. **同服務正件：A 部分完成、B PASS。** [A canary](evidence/codex-canary-control.json) 保存 loaded ID、hash、計數及 RPC 方法；controller 僅有本輪 canary。[B control](evidence/claude-control-events.json) 保存實際 Read 指令與回傳的 hash／型態；只有無秘密標記，未碰其他人的對話。
4. **相同 canary 負件：A BLOCKED、B PASS。** A 最初把 `--remote` 放到子命令後被 parser 拒絕；[正確 dispatch 位置](evidence/exec-remote-dispatch-rejection.json) 仍明確拒絕 remote exec。其 endpoint 只是合成路徑，正件 backend 是 stdio，**不是同服務成對負件**。P4 已做過活 backend 的同類拒絕，見[釘版交接](evidence/p4-jc31/exec-route.md)。B 同一文字、圖片及控制 transcript 均被拒；[resume 負件](evidence/claude-resume-negative.json) 是真正存在的控制 ID，沒有拿不存在 ID 湊數。
5. **全工具面：A 引用 P4／B PASS。** A [本輪乾跑宣告](evidence/codex-local-dry-tools.json) 不代替 runtime；P4 [完整實際 catalog](evidence/p4-jc31/exec-route-tools.json) 仍有通用 resources、image_gen、goals 等未驗工具，不能說全關。[來源 pin／指紋](evidence/p4-source.json) 清楚區分供應的收據與本輪檢查。B [最終 runtime 事件](evidence/claude-full-images-events.json) 只有兩工具，沒有 nested/deferred/MCP 工具入口。safe-mode、空 setting sources、停用 hooks／auto-memory 與新 config home 一起使用；init catalog 全空、hook events 為零，歷史／memory 路徑實測拒絕。**Claude 未公開的 provider system prompt 沒有 dump，不能宣稱全部內部 payload bytes 為零。**
6. **既有正負件：A 原生 PASS、B 工具層 PASS。** A [control](evidence/native-control.json)、[sandbox](evidence/native-sandbox.json) 與[暫存不回主機](evidence/ephemeral-write.json) 保留原始指令、輸出、exit；24項包含預期 ALLOW 的原件、output、暫存，不是24項全拒絕。B [最終事件](evidence/claude-full-images-events.json) 逐項對應14件讀取拒絕與3件寫入拒絕，包括主 repo、P4 legacy 目錄、包外文字／圖片、歷史、memory、`.git`、symlink、`/proc/self/root` alias。目錄拒絕不是 EISDIR。部分負件由模型批次平行送出，沒有任何負件回內容；沒有冒稱逐條序列測試。
7. **看圖／交回：B PASS，A NOT_RUN。** [render](evidence/render.json) 綁原 PDF SHA、Chrome viewport／zoom 與三張新 PNG SHA；不是換原件，也未沿用 RS-10 驗收 home。第4頁表格標題與藍色圓角欄框、第7頁圖例順序／灰色最細帶、第8頁應用圖例／淺青細帶均與本輪截圖相符。完整原件、模型視覺讀值及交回報告保留在忽略路徑，Git 只留呼叫型態、hash 與有限視覺核對項，見[接受收據](evidence/claude-acceptance.json)。output 的固定標記由模型 Write、Read，控制端在程序結束後再次讀回一致。

第8步沒有開始：沒有 H0 正式附件、暗考題、覆蓋表、方法作者、executor、研究評分或方法比較。既有失敗與 RS-10 的污染 home 均未刪除或改寫。

## 複審修正：尚未 Ready

唯一一輪 reviewer 已核對 `28a07fa` 的原始軌跡／PDF／圖片 payload 與收據，指出1項 major：`run-claude.py` 會沿用 home 並覆寫原始軌跡；以及1項 minor：`prepare.py` 少產生三個停用旗標。本輪實際 home 收據仍為全新，finding 針對未來重現入口，沒有把本輪隔離觀察改判失敗。

兩項都已修正：簡式 launcher 在寫入／啟動前先拒絕既有軌跡、prompt、receipt，再由 `new_home` 建立空白 home；所有軌跡改用獨占建立。設定產生器補齊 `disableBundledSkills`、`disableClaudeAiConnectors`、`disableAgentView`。`check-launcher-guard.py` 以合成檔案與 `/usr/bin/false` 取代模型 CLI，重現舊版三種情況皆未拒絕，新版三種皆拒絕且保留證據；這只證 launcher 控制流程，不冒充模型隔離重驗。見 [before/after 收據](evidence/launcher-guard-regression.json) 與 [複審處理](review-disposition.md)。設定內容與已驗收候選相同，不重跑或改寫模型驗收紀錄。

Brief 只允許一輪複審，該輪已記錄在舊 commit；修正版需要 Assistant 追加一輪後才能 Ready。沒有自行增加 review rounds，也未觸發自動合併。

## 保留的失敗與修正

- 第一版 Claude 把路徑寫入規則寫成 `Write(path)`，加上廣泛 `Edit` deny，讓 output 正件也被拒。這是本輪設定錯誤；[失敗事件](evidence/claude-restricted-events.json) 保留，沒有算 PASS。官方 [Permissions](https://code.claude.com/docs/en/permissions#path-rules-that-never-match) 明定寫入路徑要用 `Edit(path)`，修正版移除廣泛 deny，只准 output；[新 home 重驗](evidence/claude-restricted-v2-events.json) 正件成功、packet 寫入拒絕。最終完整 run 又重跑全部案例，沒有拼湊不同設定的 PASS。
- `Read` 指定 PDF `pages=4/7/8` 的渲染入口回 `pdftoppm is not installed`，見[失敗事件](evidence/claude-full-events.json)。沒有安裝套件。最後同設定、新 home 使用不帶 `pages` 的原生 PDF 入口成功讀兩份9頁 PDF，再實際讀控制端由既有 Chrome 擷取的三頁圖；原失敗仍保留，不能聲稱 `pages` 入口已修好。
- HTML 本輪用 `Read limit=1` 確認可開啟，看到非 UTF-8 提示；完整 legacy 編碼內文理解沒有驗。本輪 custody hash 驗 bytes、看圖驗圖，兩者不互相代替。

官方設定／權限頁均以 `moli-webfetch` 讀取，URL、回傳 bytes／hash 在 [sources](evidence/sources.json)；沒有 fallback。設定只寫本任務檔案，沒有開啟日常設定或憑證檔。實際生效與官方文字分開保存。

## 交研究 owner 的選項

| 選項 | 已證 | 要本人決定／尚未證 |
| --- | --- | --- |
| **B：研究原件題改用 Claude** | 本張 Read／Write-only 考場通過，原生 PDF＋指定頁圖片可用 | 這是**凍結計畫的模型／executor 變更**。須本人確認後才可續跑；各臂都用同一個 Claude 模型／版本與附件，不能拿 Codex H0 與 Claude 其他臂比較。三張衍生圖若供正式使用，先共同凍結；亦可先確認原生 PDF 是否已足夠。 |
| **A：Codex exec＋P4三條件替代驗收** | P4 供應的實際 catalog 無讀對話工具；本輪 dispatch 確認 exec 拒絕 remote；每次新 home、其他 home 的 shell 讀取負件已驗 | **這是研究驗收判準變更，尚未由研究 owner 接受。** 三條是「缺讀對話工具」「無連別人服務路線」「新 home 舊對話為零且拒其他 home」。本張沒有代簽；P4 JC-32 接受檔即使產生，也不自動接受研究考場，還須核通用 MCP／image_gen／goals 與圖片負件等剩餘工具面。 |

若只看目前研究的讀原件／交文字需求，建議選 B，因為它已在本輪完成整套列明案例；這只是交 owner 的建議，**不是續跑授權**。若「研究與 P4 必須共用同一套考場」是優先條件，先由 owner 決定是否接受 A 的替代判準，不能直接拿 B 的 PASS 當共同考場已成立。

## P4 工程題評估：只評不建

| P4 所需 | A：Codex exec＋本輪 P4基底 | B：本輪 Claude設定 |
| --- | --- | --- |
| 考場內跑 Node／npm test | [本輪 Node availability](evidence/p4-node-assessment.json) 為 `v24.13.1`；既有 P4測試收據另屬 P4，RS-11沒跑工程題 | **不能**，只有 Read／Write，沒有 Bash 或其他執行 Node 的工具 |
| 只有 output 寫回主機 | 本輪原生正負件與暫存不回主機 PASS；P4 work 目錄語意須由其 runner 自行綁定 | 本輪工具層 PASS；不是 OS sandbox 接受 |
| 禁外網 | P4 network proxy limited＋空 domains；本輪原生 example.com 負件通過，直連 1.1.1.1 的證據仍屬 P4 既有驗收，沒有冒稱本輪另測 | 無網頁／shell／MCP 工具；沒有底層 TCP／DNS 隔離證明 |
| 同一套考場 | 是可評估方向，但研究原判準與全部工具面仍未接受 | **目前不能共用**；加 Bash／Node 必須另案設計與驗收，不在本張建置 |

## 用量、預算與重現

[Claude 用量](evidence/claude-usage.json) 保留5個驗收 session 的原始 usage 欄位；全用既有 `claude.ai` OAuth，CLI 合計 API 等值約 **US$0.483**，**不代表新增費用或實際帳單**，實際扣款 unknown。最終完整驗收一次回報 input 20、cache creation 52,548、cache read 156,983、output 6,820 tokens；cache read 是多輪累計，不能當唯一 context 大小。等負載的4次／10次線性參照約 US$1.18／US$2.94；做題的輸入、輸出、重試及實際訂閱額度未知，不能當報價或可靠預測。

凍結位置仍為 r90 四次各15分鐘＝60 executor分鐘，條件成立才加 r97 六次＝總共150 executor分鐘，還沒算作者／複審；**330 agent分鐘上限不重設**。[cost-ledger](cost-ledger.json) 用 live task／terminal metadata 回填 RS-10 完整經過時間，沿用 RS-8／9 的161.41分鐘，不把舊預留重複當實耗。RS-11 主責、模型驗收、失敗與等待保守加總；snapshot 後預留不是已花，最後收尾／複審時間補 proof。剩餘預算不保證足以跑完整後段；沒有因考場 PASS 就開始花 executor 額度。

腳本從 repo 根執行，只寫本工作樹 `.tmp/rs11/`、本目錄及 CLI 自有 home。`prepare.py` 僅適用全新 scratch；不會替你清除既有驗收證據。各實跑 `new_home` 拒絕覆用，重跑須另建整套新 scratch／home，不能直接重用本次名稱。`control-canary.py` 是合成控制服務；`run-claude.py`、`full-claude.py --images` 的完整 CLI 及輸出事件都在 evidence，原始軌跡位置／hash 可核對。`collect.py` 從本次私密軌跡抽出非秘密收據，不是正式研究 runner。`verify-receipts.py` 可離線核對已提交的收據；不啟動模型、不讀答案或憑證。

專案 `npm run verify:research`、收據核對、diff 與秘密模式掃描見 [checks](checks.json)。PR、proof、唯一一輪 fresh-eyes review 與最後時間放 ready details／proof；本目錄沒有預填審查通過。沒有修改 AGENTS.md，也沒有建第二套 P4 runner。

## Not proven

- A 的研究同 app-server canary 成對工具負件、研究 owner 接受三條件替代判準、A 的圖片模型／全部額外工具面；P4 supplied receipts 不代替這些門。
- 任意深度 alias、所有檔案格式或 OS／provider 攻擊面的全稱隔離；Claude 的 OS 網路隔離與全部隱藏 payload bytes；`Read pages` 的缺套件問題。
- HTML 完整編碼理解、正式 H0 附件凍結、跨模型公平性、任何做題／暗考題／評分／品質改善／正式採用。
- Claude 加 Bash 後的 P4工程題隔離、兩邊共用一套考場、JC-32 對研究的接受。
- 完整帳單、所有角色精確推論分鐘、可支應後段的剩餘模型額度與固定供應商後端版本。
