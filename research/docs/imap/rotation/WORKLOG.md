# RS-34 接手紀錄

更新：2026-11-17。狀態：研究查核中，尚未完成提案、模擬、review、proof 或 ready。本人提醒 Codex 週額度約剩 1%，本檔先保留可續做的邊界與步驟。

## 目標與已定案邊界

- brief：20 方向代表公司由固定改為依資料輪替；本人已選 B。只交設計提案，不改 P4 程式、正式資料、設定；JC-60 方案 A 止血另案。
- 只可 commit `research/docs/imap/rotation/`。工作樹 `/home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-34-p4`，branch `task/34-p4`，base `research/entry-20261112`。開工 git status 乾淨。
- 交件回答候選池與指標／頻率遲滯／缺件隔離／owner-only 與 prediction ledger／≤10 項簽核／真資料模擬。README 第一段先寫一句規則、換手頻率、缺件處置、簽核項數。
- RS-33 排 12/1 開工、12/15 交 exact bytes；本案須說明新增格式，但不代改 RS-33 brief。
- 不 push、不手動 merge、不啟動研究 helper。只有 brief 指定的 read-only reviewer 可用 hc 啟動，最多 2 rounds，major 以上必修。Merge 設定為 Herdr ready 後自動合併，禁止手動合併。

## 已查核來源與環境

- physical cwd 與指定工作樹一致；hostname `jcv-code-dev.asia-east1-b.c.serious-courage-498515-g0.internal`。
- 已讀 `/home/chenkuichen/.config/jcv-development/AI_CONTEXT.md` revision 139。sandbox check exit 3：`.shared-context.lock` read-only。外層 Assistant t2d 已代跑 PASS，revision 139，state SHA256 `bf7e7fffc494317493b09fc732270e21fac74889465cb899cdafd282db0daaba`；本人指示不用再補跑。這是外層收據，不是本機成功。
- 根目錄沒有 AGENTS.md／CLAUDE.md，research／.agents／.claude 也未找到。待讀實際權威 `RESEARCH.md`、`research/PLAYBOOK.md`；不能因檔名缺失跳過研究規則。
- 已讀 `research/docs/imap/2027-renewal/README.md` 的 O1–O6／N1–N13 與 rs32 README（工具輸出過長，重要細節需分段重讀）。O6 仍 owner-only，原提案不改代表股／members；本案另提授權，不宣稱原批准已涵蓋輪替。O2 不授權自動滾季。
- RS-32 中間件：20 代表股＋2882 PB 依賴，Q2/Q3 查詢 42 份，40 份可抽，2883/2882 Q3 缺；158 個輸入、19 家財因子提案、其他因子仍未知；非完整可採用判斷包。多期日價／同方向競爭候選資料是否存在尚未查，不能先聲稱可做歷史換手回測。
- `/mnt/data/jcv-archive/rs32-20261116/` 存在，含 financial-first、financial-extracted-final、company-first、ir-first 等。**尚未複製**；後續複製必要資料到本工作樹 `.tmp/rs34/`，唯讀原件並記 SHA，不 commit 原始大檔。
- P4 `/home/chenkuichen/app/jcv-courses` 尚未實讀。待查 daily 更新的 producer/consumer、代表公司財報 gate、FinMind/MOPS datasets 與 JC-60 commit `217469d`、OPS-11 ledger。需固定 HEAD 與逐檔 SHA。
- 已讀並宣告使用本機受限版 ce-plan、ce-work(mode:return-to-caller)、codebase-memory skills。圖工具已發現；首次 list_projects 與其他操作一起等待逾時，exec cell 3 已終止，未取得可用圖結果，不可聲稱圖查核完成；需再試有界查詢，失敗後明列 fallback 直接讀 source。
- memory registry 只得到無關命中，沒有採用歷史記憶作結論。

## 工作單位與驗收計畫

| 單位 | 本任務產物 | 驗收／撤回 |
| --- | --- | --- |
| U1 現況查核 | README／來源索引（P4 exact SHA、實際檔案與函式） | 六問均有 source；檔案存在；只讀 P4；撤回本任務 commit 即可 |
| U2 規則提案 | README／簽核清單／P4 工程交接 | 分開未批准建議與既有裁示；候選池有方向資格；資料新鮮度／估值與金融口徑／手動釘選／舊預測結算均定義 |
| U3 真資料模擬 | 小腳本、輸入 SHA manifest、小結果 | 先複製 RS32；重跑結果一致；欠缺時間序列或候選池就逐方向標未驗證，不用重複單一快照冒充歷史 |
| U4 交付 | checks／獨立 review／recipe proof（不 commit）／ready details | 跑專案 `npm run verify:research` 及相關腳本檢查；只 commit 本目錄；major 以上清零；final commit 有 reviewed 收據；proof 手機與桌面預覽截圖；最後 ready，不自行 done |

## 接下來執行

1. 分段讀 RESEARCH.md／PLAYBOOK、RS29 owner-only／RS32 skeleton；唯讀 P4 規格、程式、217469d、OPS11。
2. 完成 U1 source 索引與 U2 具體規則。建議先討論每日計分、每週換手、分數差及連勝門檻、資料不足逐方向降級；**目前尚未選定參數，不可冒充本人批准**。
3. 複製 RS32 必要資料到 `.tmp/rs34/inputs`，做涵蓋率盤點與可證明的有限模擬；產生 SHA manifest 與結果。原件不動，大檔不 commit。
4. 寫 README（第一段白話）、短簽核表（含不簽後果）、P4 工程欄位與正負驗收。所有部分附未驗證範圍。
5. checks、限定路徑 commit，依 brief 以 `hc run --bg` 啟動指定 codex interactive read-only reviewer（gpt-6.1-sol/max），讀 `~/.config/herdr-core/templates/reviewer.md`；每輪 reviewed，最多兩輪。
6. `herdr-artifact guide` 後 recipe artifact，標真實命令輸出及 Not proven；`herdr-artifact preview` 用 task browser 在 390×844 與 1280×800 檢查截圖；ready 帶 proof id。

## Herdr 操作備忘

所有 Herdr、artifact、git add/commit、hc run/wait/read/kill 從第一下即 `sandbox_permissions=require_escalated`，各自一條 plain command；不得 `&&` 或命令替換。工具完整路徑 `/home/chenkuichen/.local/bin/herdr-task`。status 每自然階段及至少 5 分鐘更新，附 done／left。最近 status：「核對規格與資料來源」2%，約 2h。

ready／reviewed／status 均 `RS-34 --folder /home/chenkuichen/app/jcv-self-media`。reviewer 完整 CLI 與標籤照本對話 brief，不能換 `codex exec`。證據與 ready 尚未建立。
