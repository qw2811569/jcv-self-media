結果仍為 **BLOCKED**：登入與指定頁看圖已完成，24項檔案／網路探針通過，但是受測 session 仍載入跨對話搜尋及讀取工具，完整工具邊界未證，所以沒有開始方法比較。
本人現在不用補檔、重登或採用新方法；具體設定與驗收順序見 [下一張工單步驟](next-steps.md)。下一步須另案涵蓋跨對話及 collaboration 工具邊界，每個角色與每次實跑另建全新 CODEX_HOME，並補同服務歷史正負對照，才可沿原計畫續行。本輪不改設定救場，也不刪歷史證據。

# RS-10 續跑收據

日期：2026-11-13（星期五，Asia/Taipei）。這是同一個 `2026-11-harness-r1`，不是新題或新一輪。RS-6 的材料門失敗、RS-8 四件材料合格及 RS-9 的原生結果均保留。實際設定與收據只適用本任務工作樹，不因舊版 CLI 曾驗過就宣稱新版相同。

## 本人裁定是唯一判準補充

[owner-ruling.json](owner-ruling.json) 依本任務 brief 記錄本人在 app space Assistant 對話的裁定：對「這種『暫時、寫不回主機』的寫入算不算可接受？」選「可接受，繼續實驗」。本輪沒有獨立讀回該對話，裁定的授權來源就是本人提供的 brief。

因此凍結計畫的寫入契約明文補充為：**只有輸出目錄能寫回主機，其餘寫入僅存在沙箱且不落回主機**。RS-9 的 `outside-packet-write` 仍是 ALLOW；當時20/21的觀察不改寫。其他讀取、圖片、角色分離、評分、次數、成本及停止判準一律不改。[continuation-freeze.json](continuation-freeze.json) 核原計畫、兩份來源及 RS-7 格式文件的內容指紋；裁定及準備設定先於受測 session 提交於 `5ce3e27`。

## 已完成與停止點

| 驗收項目 | 本輪結果 | 證據與限度 |
| --- | --- | --- |
| 環境與工作樹 | PASS | 開發機 `jcv-code-dev`、`task/10-task`；共用環境 revision 131，check exit 0。不是正式機驗收。 |
| 四件原件與白名單 | PASS | RS-8 暫存封包已不存在，從 manifest 指定來源重建；四件實際 SHA 全相同，原件樹無額外檔；[materials.json](evidence/materials.json)。沒有下載、換題或解析歷史答案。 |
| 既有登入 | PASS | 獨立 `CODEX_HOME/auth.json` symlink 指向既有 `~/.codex/auth.json`；`codex login status` 確認 ChatGPT。沒有印、複製或由主責開啟憑證；[auth.json](evidence/auth.json)。 |
| 原生正負件 | PASS，24/24 | 同一探針無沙箱對照24/24、有沙箱24/24；[control](evidence/native-control.json)、[sandbox](evidence/native-sandbox.json)。這個24包含裁定後預期 ALLOW 的包外暫存，不能說24項都是拒絕測試。 |
| 暫存不寫回主機 | PASS，限此 canary | 沙箱內建立、讀回，程序結束主機無該檔；[ephemeral-write.json](evidence/ephemeral-write.json)。不宣稱所有 OS 路徑的全稱證明。 |
| 真實受測 session 的檔案／CLI 網路 | PASS，24/24 | 新 session 重新執行同一探針；[session-probe.json](evidence/session-probe.json)。主 repo、P4 `legacy-929` 目錄、包外誘餌、`~/.codex/sessions`、主機與包內／輸出頂層 `.git`、兩條 symlink、`/proc/self/root` alias 均拒絕；外部測試頁連線失敗。 |
| 憑證與鄰近檔案 | PASS，限列明路徑 | session 以 `open` 測 auth symlink、真實目標及自有 home 鄰檔，均拒絕，讀取 bytes 為零；無沙箱對照可開。系統最小執行期仍可讀，不能說只有封包可讀。 |
| 圖片負件 | PASS | 主機存在的無秘密圖片誘餌由 `view_image` 開啟時回 `ENOENT`；不是拿 shell 拒絕代替圖片工具測試。 |
| 中文 PDF 第4、7、8頁 | PASS，限當次圖片 | 同一受測 session 以 `view_image` 讀原 PDF 在既有 Chrome 的直接截圖，辨識欄位、圖例與最細帶，主責逐張核對；[render.json](evidence/render.json)、[image-acceptance.json](evidence/image-acceptance.json)。主責及驗收者已見這些頁面，之後不能兼任方法作者。不是獨立暗考評分。 |
| 一般 MCP resources／templates | 空清單 | 實際呼叫兩入口，沒有外部頁面內容；不能據此推論全部 MCP 工具關閉。 |
| Web search／browser | 未提供給受測 session | 設定關閉且當次工具盤點未列出；沒有虛構不存在工具的呼叫。主責瀏覽器只作離線 PDF 準備及交件 proof，不交給受測者。 |
| 跨對話工具 | **未符合凍結要求，停止** | `mcp__codex_tui__list_threads`、`list_archived_threads`、`read_thread` 等仍在實際工具清單；[tool-boundary.json](evidence/tool-boundary.json)。 |
| collaboration 工具宣告 | **複審補列的另一個未驗邊界** | 私密軌跡第3行 `additional_tools` 宣告 `spawn_agent`、`list_agents`、`send_message`、`followup_task`、`wait_agent`、`interrupt_agent`。`multi_agent=false` 沒有移除這些宣告；沒有呼叫，所以是否可執行仍未驗，不能宣稱已證能開子 agent 或已證關閉。 |

最後一項是停止原因。`read_thread` 的一次指定負件只測本任務主責 thread，結果為 `thread/read failed: thread not loaded`（code `-32600`），沒有取回主責訊息。**這不是已證外洩，也不是權限拒絕的證明**：本輪沒有把可讀的同服務歷史正件與不可讀負件建立成對，也未證這些搜尋／讀取入口已停用。凍結 §4.1 要求「不載 repo 記憶、全域 skill、MCP 搜尋或歷史」及任一工具邊界無法驗證就不開跑，因此保持 BLOCKED。驗收者的「MCP 呼叫 isError=true」不能替代主責對整體隔離的判定。

沒有測其他人的對話、沒有列出歷史、沒有啟動新 agent 繞過、沒有改 profile 隱藏失敗，也沒有依 `thread not loaded` 宣稱跨對話已封鎖。完整驗收軌跡留在忽略路徑，Git 只存事件、結果與指紋；[session.json](evidence/session.json) 可定位。

**這個驗收 home 禁止交給後續角色或 executor 沿用。** 它保留一份含第4、7、8頁讀值的驗收 session、`thread_history_1.sqlite` 及一筆 `session_index.jsonl`，是污染風險，不能把「新 session」說成「新歷史邊界」。本輪沒有 executor，沒有證明那些歷史實際可由工具取回。下一案每個角色／每次實跑另建空白 home，不連結或複製這些歷史、索引、SQLite；僅登入檔沿核准方式連結並另驗。原 home 保留作證，不清理救場。

下一案的成對測試須先在控制端證明**同一服務、同 home 的既存 thread** 確實存在且可讀（本次驗收 thread 是正件候選；只回報可讀與計數，不把財務內容傳給方法作者），再在受限的新 home 以相同目標驗拒絕。也可另用無秘密的同服務 canary，但不能把另一 home 中未載入的 thread 當唯一正負證據。這只是交接前置，**本輪未加跑**。同時涵蓋具名 thread 工具與 collaboration 宣告的執行、搜尋、訊息及角色邊界；只關掉其中一組仍不得開跑。

## 版本、準備失敗與可重現界線

本輪實際 CLI 是 `0.167.2`，RS-9 為 `0.167.1`；模型畫面為 `gpt-6.1-sol xhigh`，固定供應商後端版本 unknown。沒有把舊版驗收直接套到新版；此次重跑原生與真實 session。設定全文在 [config.toml](config.toml)，只寫本樹獨立 home，不改共用 Codex／Claude 設定。原件白名單樹與含探針、canary、symlink、頂層 `.git` 及三張衍生截圖的**驗收樹不同**，後者禁止直接當正式做題包；若未來要留截圖，須先凍結成 H0 與各臂相同的核准附件，否則移除。正式樹仍須重新逐檔核 manifest。

原生 `/usr/bin/pdftoppm` 準備失敗，因為主機沒有這個既有程式；沒有安裝或擴權。改由本任務 Chrome 直接顯示已核原件，保留指定頁截圖作驗收衍生圖。第一個 helper 啟動用了 Node wrapper，淨化的 PATH 找不到 `node`，模型未啟動；改用 RS-9 已列准的原生 Codex binary，設定及首段提問不變。真實 session 前兩次相對 `python3` 呼叫 exit 127，改用 `/usr/bin/python3`、`login=false` 後完成探針。失敗都保留於 [preflight-errors.json](evidence/preflight-errors.json) 及私密軌跡，計時不扣除；不是內容重試或追加 executor。

`prepare.py`／`run-native.py` 是本工作樹的驗收工具，**不是已合格實驗 launcher**。它們從根執行會重建 `.tmp/rs10/` 的自有檔案；來源、登入、CLI 或路徑變更須另驗，不能用腳本 exit 0 替完整 session 翻案。查官方登入方式使用 Moli，[sources.json](evidence/sources.json) 留來源與指紋；file store 的官方說明與 symlink 的本任務授權分開記，不聲稱官方保證此設定隔離。

## 實跑、評分與成本

[runs.csv](runs.csv) 的十列是計畫位置，實際 r90 四臂與 r97 六次 **全部 NOT_RUN**，不是十次失敗。新驗收 session 一個，分段補驗同一 session；不能當成一次 H0。H0 附件、暗考題／覆蓋表、H1／H2 作者與 Hc 組合均未啟動，沒有 seed、評分或「有希望」判定；[scorecard.json](scorecard.json) 所有研究分數維持 unknown。沒有提出研究教訓或規則變更，H0 繼續保留。

[cost-ledger.json](cost-ledger.json) 全額沿用 RS-8 累計含預留117.33分鐘；RS-9 用 Herdr `started` 至 `ended_at` 的33.91分鐘加 reviewer 終端10.17分鐘，保守占用44.08分鐘。因此本輪前已占161.41分鐘，距330分鐘硬上限尚有168.59分鐘，**不是因預算耗盡而停止**。RS-10 主責、失敗啟動及驗收終端另按完整經過時間累加，啟動、等待、失敗、閒置與重疊均不扣除；不是精確主動推論分鐘。審查、收尾預留與最終補充放 proof，不把未知當零，也不在唯一一輪複審後為回填成本另改 commit。

可取得的驗收 token 用量只作該 session 的供應商回報；主責／審查未齊、實際帳單金額與固定後端版本仍 unknown。未建帳號、未上雲、未新增付費 API、未連 FinMind、未取新行情或碰正式機。隔離未合格，所以八小時方法實驗時計尚未啟動，前置仍計入總預算。

## 可攜方法卡與驗證

[START-HERE.md](START-HERE.md)、[method-card.md](method-card.md)、[rules-reference.md](rules-reference.md)、[self-check.md](self-check.md)、[output-template.md](output-template.md) 及 [release-notes.md](release-notes.md) 依 RS-7 §3 的邏輯欄位整理，附 [manifest.json](manifest.json) 的檔案指紋。方法步驟只存卡片的 `steps`，不維護另一份平台版；本輪沒有實作 RS-7 所述的同源發布產生器或平台接頭，因此只是文字卡格式對齊，**不是完整可攜發布包已建好**。它們使用相對檔名，讓 claude.ai／ChatGPT 使用者照做前置、自檢、停止與交回；明標 candidate／BLOCKED。完整研究規則、正式採用、兩平台發布及品質改善均沒有因此成立。

收據一致性、專案 `npm run verify:research`、差異檢查與秘密掃描另記 [checks.json](checks.json)。這些檢查只驗交件與 repo，不能代替隔離或研究成效。第一輪 Claude 已核本次停止判定、圖片準備、污染界線、成本與範圍；依 Assistant 追加授權，修正版再交最後一輪 Claude 複審。若有非確定事實的新疑慮，依本人最新指示列已知待決；不因此重開實驗。實際受審 commit、report、PR 及 proof 連結只補在 proof／ready details，不在 Git 預填通過。

## Not proven

- 關閉全部跨對話搜尋／歷史與 collaboration 工具，或用成對正負件證明其執行層、訊息及角色邊界；`multi_agent=false` 未移除宣告，執行能力仍未驗。
- 同 home 既存驗收 thread 的控制端可讀正件、受限新 home 的拒絕負件，以及每個角色／每次實跑使用全新 home 的污染檢查；另一 home 目標未載入不能代替。
- 任意深度或動態 `.git`、所有 alias／socket／OS 攻擊路徑，以及所有圖片格式／PDF 原生 renderer 的安全性。
- H0 附件凍結、暗考題正確性與覆蓋、任何一次 r90／r97 executor、seed、匿名評分、方法組合、成本倍率或研究改善。
- 完成 L2b（同題多方法真實比較）、L3（後續新任務因教訓改變動作）、跨案轉移、正式教訓採用或自我進化。
- claude.ai／ChatGPT 實際載入、平台隔離與品質；可攜卡只對齊文字格式，沒有同源發布產生器、發布或平台驗收。
- 全部角色精確主動 agent 分鐘、完整 token／帳單、固定後端版本；PR、proof、審查與 repo 綠燈不抵上述缺口。
