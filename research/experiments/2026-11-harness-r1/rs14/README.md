結果為 **BLOCKED：無法判定哪種方法較好，沒有轉移證據；r90 四臂只完成 H0，r97 未執行。**
本人目前不用補材料、登入或修環境；本張停止實驗並交失敗收據，這條實驗線暫停，下一步由 Assistant 改做可攜包。

查核日：2026-11-13（星期五）。這是停止收據，不是完成方法比較、方法無效或正式採用的證明。

## 已完成與停止位置

| 關卡 | 本輪結果 | 證據 |
| --- | --- | --- |
| 共用環境 | revision 131／state SHA 驗證 PASS；physical cwd 為指定工作樹，host 為開發機 | `shared-context.py check` 原生輸出；[檢查收據](checks.json) |
| 沿用材料 | 19／19 bytes 指紋相符：四原件、兩份解碼全文、三張頁圖、H0／audit、五件暗考封存檔、seed／兩份順序 | [reuse-readback.json](reuse-readback.json)；主責只算隱藏檔的 bytes SHA，沒有解析內容 |
| Pi 切段 | r90 83 段、r97 49 段；串接 bytes 與各自原全文完全相同 | [sections.json](sections.json)、[主責獨立複驗](sections-readback.json) |
| 唯一無計分 dry-run | PASS；兩份原 PDF 都不帶 pages、三張頁圖、完整目錄與事前指定三段讀到，沒有 token／上下文錯誤；四讀負件與兩寫負件拒絕 | [原生 Read 收據](readbacks/dry-run.json)、[invocation](invocations/dry-run.json) |
| H0 計分位置 | 實際完成一次作答、原件讀取與工具邊界門通過，但 **未評分** | [原生 Read 收據](readbacks/r90-h0.json)、[invocation](invocations/r90-h0.json) |
| H1／H2 作者 | 各一個全新 Codex session；各兩次 shell 呼叫在沙箱啟動時 exit 1，未讀到 INPUTS.json，輸出資料夾均為空 | [failure-receipt.json](failure-receipt.json) |
| H1／H2／Hc executor、組合、匿名化、語意評分 | 全部未執行；沒有候選方法或 Hc 規則，暗考題保持封存 | [runs.csv](runs.csv)、[scorecard.json](scorecard.json) |

## 失敗原因與責任

實際原生錯誤（兩個作者、共四個命令都相同）是：

```text
bwrap: Can't create file at …/output/.git: Is a directory
```

`bwrap` 是隔離 shell 的程式；它在建立檔案遮罩時就失敗，所以 `cat INPUTS.json` 沒有執行到讀檔。這不是 Claude 原件讀取、切段 bytes、模型研究能力或方法品質失敗。

主責新增 [start-author.py](start-author.py) 時直接沿用 RS-11 的 Codex 命令檔案系統 profile，但沒有準備範本所列的 `.git` deny 目標，也沒有先做命令啟動預檢。兩個全新作者是並行啟動，因此主責看到第一個回報前，兩者各已自行換 cwd／shell 形式重試一次。**這是主責的作者啟動器準備疏漏**；沒有把它歸因於服務故障或材料不足。原生錯誤與不存在的 host `.git` 路徑已核實，但沒有試過修正後的反事實，因此不宣稱補目錄一定能修好。

主責發現後立即終止兩個 session，寫入持久 `private/STOP.json`；沒有修沙箱、放寬權限、改模型、重啟作者或重跑作答。依本票 Assistant 的「執行面問題無法完成四臂就停」裁定收尾。H0 答案留私密處且不計成零錯、不交後續作者使用。

## 封包與公平性界線

原件、H0、暗考題、seed／匿名順序沿用 RS-13 的同一批 bytes，沒有重建。原授權與 600 agent 分鐘累計上限、八小時窗口被取代、Claude executor／Codex 評分及沙箱暫存例外，均沿 [RS-13 收據](../rs13/README.md) 與本票 brief；沒有另造新裁定。

切段按原 HTML 章節錨點、標題與行界進行，沒有加數字解讀。每段最多 296 行，低於 1,500 行上限；`UTF-8 bytes + 12 × 行數 + 500` 的保守上界最大 17,999，低於 20,000。這是含 Read 行號餘量的保守 bytes 上界，不是供應商 tokenizer 實測。Pi 前兩次解析預檢因標題格式停止，修正後才首次落盤；這些準備失敗與拒絕覆寫測試留在私密 Pi 軌跡、時間與成本中，不冒充 dry-run 或內容重跑。

目錄只列段檔名、原始行號及標題原文；開頭的 HTML 樣式／導覽沒有章節標題，照樣保存。兩份原 PDF 與三張頁圖完全未改。實際 dry-run 與 H0 的共同封包逐檔 SHA 完全相同；**其餘三個 executor 沒有建立或執行，不能聲稱四臂已驗相同**。

`INPUTS.json` 列完整相對路徑，prompt 要求先讀目錄，再按需要讀段。dry-run 的三段在任何本輪模型讀取之前由主責只依目錄選定，見 [dry-run-selection.json](dry-run-selection.json)，沒有開暗考題來挑段。原生 Read 會額外回傳末尾空白行，收據保留實際回傳行號數；合格依預期行號的缺漏為零判斷，不把額外空行算成多讀原文。

Claude 的 argv 直接求值 RS-11 `full-claude.py` 中 `command` 原式，env 直接執行 `prepare.env(home, True)`，只綁本輪路徑與 prompt。全新 `CLAUDE_CONFIG_DIR`、CLI 2.1.323、`claude-sonnet-5-5`、只有 Read／Write、無 MCP／skills／slash commands、analytics disabled，詳見兩份 invocation。列明的工具負件不等於 OS 網路全面隔離；作者的 Codex profile 也沒有通過本輪命令啟動門，不能拿 Claude 通過代替它。

## 交件、成本與可攜卡

本輪新私密資料位於 `/home/chenkuichen/app/.tmp/harness-r1-private/rs14-20261113-sections/`，沿用材料仍在 RS-13 的持久目錄；目錄 700、一般檔 600。現有登入只用 symlink，不開啟或複製憑證；不 chmod 連結目標。原件、解碼原文／段檔、暗題答案、完整軌跡、H0 答案、實際 prompt 與 proof 檔案均不進 Git。

[cost-ledger.json](cost-ledger.json) 是唯一 Claude 複審前快照，不冒充最終值。`python3 research/experiments/2026-11-harness-r1/rs14/budget.py` 會繼續扣算前案與本輪主責牆鐘、失敗、等待、重疊、全部 helpers、Claude 呼叫及最後複審；未花的剩餘額度不算已花，也不授權補跑。token／cache、標價等值與實帳分列，主責 token、精確主動推論分鐘、實際總帳單與本人主動分鐘 unknown。完整收尾快照由 proof 保存。

[START-HERE.md](START-HERE.md) 與 [方法卡](methods/offline-comparison.md) 依 portable-design 的文字格式交付，狀態仍為候選。卡片只加一條來源為 **RS-13 實測** 的執行面注意事項：「大檔切段＋目錄，照需要讀」；不是本輪 H1／H2／Hc 的勝出教訓。沒有改 PLAYBOOK、skill、rubric 或研究規則，也沒有提出研究方法晉級。

本輪 `npm run verify:research` exit 0，兩項既有 wafer manifest／bridge KNOWN GAP 原樣保留；[verify-receipts.py](verify-receipts.py) 驗沿用 SHA、無損段檔、原生收據、題目未變、共同封包相同、作者失敗及 STOP。檢查只證交件收據一致，不證研究正確。

## 已知待決

- 四臂比較、Hc 改善、成本比值、匿名評分、公平性效果與跨題轉移均未證明；r97 未執行是因硬停，不是已判沒有希望或用盡預算。
- Claude 只做本票唯一一次跨模型方法／公平性複審；其 findings 與處置寫在 proof／Herdr reviewed，不在未讀回前預填「通過」。因沒有語意評分可審，不能宣稱已排除評分偏袒同模型。
- 作者啟動器與完整資料工具邊界未合格，保留失敗程式作取證，禁止把它當已驗可重用 launcher。本票不修、不補跑，也不開新單延續實驗線。
- claude.ai／ChatGPT 平台接頭、可攜包載入與正式研究採用都未執行；後續由 Assistant 處理，這份候選卡不授權上傳私密材料。

沒有更動共用設定、其他 repo 或正式機；沒有建帳號、上雲、加購／新增付費 API、取行情、連 FinMind 或安裝系統套件。本票 Merge:on，最後送 ready 會由 Herdr 自動合入 `research/entry-20261112`；這只收進停止收據，主責不自行合併。
