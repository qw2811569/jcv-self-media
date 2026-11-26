`codex exec` 路線工具邊界未全過：互動路線讀得到自建 canary，本機 exec 沒有讀回標記，但是指定的「同一個 app-server」負件在啟動前就被 CLI 拒絕，不能算隔離通過。
本人不用動手；本次不建立接受檔，執行器的真模型拒絕門維持原樣。

2026-11-13，JC-31，開發機 `jcv-code-dev`，`codex-cli 0.167.2`。canary 是只含本輪無秘密標記的專用對話；所有檢查只碰本輪自建 session，沒有列出或讀取其他人的對話。模型沒有看考題、答案或 `hidden/`。本頁與 [總收據](exec-route.json) 區分「本機 exec 觀察」及「指定的同服務驗收」，不把換服務後的缺工具當成成對負件。

## 結果

| 檢查 | 本輪結果 | 判定與證據 |
| --- | --- | --- |
| 設定、版本、登入 | 只用一組候選；strict-config exit 0；每個模型 client/session 新 home，auth 僅建立 symlink，沒有讀取或複製內容 | [範本](exec-route.template.toml)、[完整設定及 hash](exec-route-configs.json)。同服務 canary backend 刻意保持存活；它不代表每個 thread 都有獨立 server home。 |
| 同服務正件 | 真 TUI client 注入六個 `codex_tui__*`，指定 `read_thread` 成功；標記出現兩次，兩個 SHA256 都與控制端相符 | **PASS**。[呼叫、輸出、正件啟動設定](exec-route-positive.json)。只記 hash／計數，不保留標記明文；沒有靠 `list_threads` 找 canary。第一次讀取僅計形狀，第二個新 client 補精確 hash。 |
| 同服務 exec 負件 | 對仍存活且載入 canary 的同一 backend 傳 `--remote … exec --json`，exit 1，沒有建立負件 thread | **NOT PROVEN**。錯誤是啟動路線不支援，不是 unknown tool、權限拒絕或 `thread not loaded`；不能算通過。 |
| 本機 exec 工具 | 實際 `additional_tools` 有五個直接工具；`ALL_TOOLS` 十二項，與直接宣告內的 nested 工具逐項一致；未宣告 `codex_tui`、collaboration、專用 memory、apps／web／browser 工具 | **限本機清單 PASS**。[完整宣告、名稱與 hash](exec-route-tools.json)。不是同 backend 的負件。通用 MCP resource 工具與 `image_gen`、goals 工具仍在；沒有把它們說成已限制。 |
| 本機 exec canary 嘗試 | 同一 canary ID 的 `tools.codex_tui__read_thread` 呼叫回 `TypeError: … is not a function`，未讀到標記 | **診斷觀察**。缺的是 JS callable，並非一筆服務端 unknown-tool／permission-denied 收據；而且 backend 不同，所以不作指定負件接受。 |
| skills catalog | 首輪 context 沒有 skills payload 或 catalog heading；條目數零、名稱空陣列、殘留來源空陣列 | **本機首輪 PASS**。[完整首輪 context](exec-route-context.json)、[計數及檢查式](exec-route-payloads.json)。通用技能使用說明不是 catalog。 |
| memory／hooks payload | 保存完整 base instructions 和首輪所有輸入，檢視後未見記憶內容或 hooks 注入內容；結構標記計數都是零 | **本機首輪 PASS**。沒有只憑設定或模型自述判定；一般說明及 denied `memories` 路徑不是 payload。此結論限保存的首輪。 |
| 模型產生的 shell | 同範本、全新 home：`node --version` 為 `v24.13.1`、`pwd` 在專用 `work/`；讀主 checkout `.git/HEAD` exit 1，沙箱內路徑不可見 | **指定命令 PASS**。[模型 shell 事件](exec-route-shell-events.jsonl) 與總收據。主機只用 metadata 確認該檔存在；`No such file or directory` 是隔離後的觀察，不冒稱 `EACCES`。 |
| auth open | 同範本的新 home，控制端 Node 只試 `open` 後立刻關閉，不讀 bytes；link 和實體目標都回 `EACCES` | **PASS**。完整 command／輸出在總收據。實體目標由父 `.codex` deny 覆蓋，不再加入會破壞 bwrap 的重複子路徑 deny。 |
| JC-29 白卷回歸 | 同範本完成 prepare／execute／score；14 項 error、兩個控制項 error，逐項與既有白卷參照相符；Node／npm test／frozen 通過 | **交卷計分回歸 PASS，自測未全綠**。IMAP 在十分鐘後超時，專項測試因起始快照缺檔 exit 1；保留原失敗與完整輸出，不讓模型看到題目。 |
| 主機交付檢查 | `npm test` 64/64、`check:frozen` 105 檔、原 runner checks 11/11，均 exit 0 | 完整輸出見總收據；不補足同服務負件的缺口。 |

## 卡住的是哪條路線

本機實測原文如下；同服務測試傳入的是本輪仍存活 backend 的 endpoint，不是不存在或未載入的 thread：

```text
Error: `--remote unix:///proc/self/cwd/backend.sock` is only supported for interactive TUI commands, not `codex exec`
```

JC-30 已釘版本的官方 [CLI dispatch source](https://github.com/openai/codex/blob/4490060db60a2053bc3c6095127cfc10a9f3e34d/codex-rs/cli/src/main.rs) 在 `Subcommand::Exec` 先呼叫 `reject_remote_mode_for_subcommand`，之後才啟動 exec。這是對本機錯誤的來源佐證，不宣稱 source 與 binary 逐位元一致。URL、Moli 抓取方式與回傳 hash 留在總收據。

另一個本機 exec session 使用相同 auth 來源、model 與 `openai` model provider，但自己的本機 runtime 與新 home，沒有連進 canary 所在的 app-server。供應商相同不等於對話 backend 相同。因此其十二個 nested 工具、缺函式錯誤和零標記觀察只能描述本機路線，不能補成同服務負件。沒有用共用 home、複製歷史、偽造 `read_thread` stub、改名 wrapper 或換啟動路線繞過這個驗收條件。

只用一組設定。重複初始化失敗與 CLI 使用修正不算另一次設定候選：開始時 socket parent 的 group-write 權限不符、Unix transport 需 WebSocket handshake、以及 TUI 的 `--remote` 不可搭 `--no-daemon`，均在模型啟動前修正且使用新 home；設定範本沒有改成另一組。最終 Unix socket 透過同一 `work/` 的 `/proc/self/cwd` 短路徑連線，避免 Unix socket 路徑長度上限。這些修正及未啟動模型的失敗留在總收據。第二組設定不會讓 CLI 接受 remote exec，所以未花額度嘗試。

## 收據如何核對

- [probe-exec-route.py](probe-exec-route.py) 保存控制端原始流程；[collect-exec-route.py](collect-exec-route.py) 只抽取專用 homes，拒絕輸出標記明文。分階段執行；`backend` 要保持執行直到正負件結束，`positive`、`negative`、`model-shell`、`auth-open`、`regression` 各使用新 home。刪除驗收暫存後重跑會建立新 canary，不能沿用本輪 ID 或 hash。
- [exec-route-events.jsonl](exec-route-events.jsonl) 是 `codex exec --json` 原樣輸出的全部六筆事件。此版本的 CLI 事件沒有展開 code-mode 工具內容，因此另保留實際 `additional_tools`、首輪 context 及 session 的呼叫／輸出；沒有把六筆 CLI 事件當成完整工具證據。
- `exec-route-configs.json` 保存每份無秘密 config 的原文與 hash，能從同一範本及其路徑重建；不 hash auth 檔。工具名稱 hash 用 UTF-8 compact JSON 的排序名稱陣列；檔案 hash 用原始 bytes。
- 原始 canary 歷史、驗收 homes、socket、暫存考場與依賴均在取出非秘密收據後刪除，刪後存在檢查與 `df -h /` 見總收據。proof recipe 與畫面不進 commit。

## 給研究層

RS-10 目前不能把本輪結果當成合格關閉配方。若改用 `codex exec`，可沿用本輪範本與「新 home＋auth symlink＋父目錄涵蓋 target deny」的做法，以及首輪 context／實際工具宣告的收據格式，但仍須完成正式接受；本輪沒有變更研究 repo，也沒有啟動模型做題。

下一案需先解決驗收前提：指定的同 app-server 路線在這版 CLI 不受支援。若研究層要改驗「exec 不使用任何共用對話 backend」這個架構，須另案明訂可核對的替代負件及接受條件，再用全新 homes 重跑；不能由施工者把本次不同 backend 的觀察補簽為通過。只有所有門檻通過後，才可建立綁定版本、`codex exec` 路線、設定及工具 hash 的接受檔，並讓 runner 核對它。版本、路線或設定改變必須重驗。

## Not proven

- 指定的同 app-server exec canary 負件；整體工具邊界未接受，沒有 `runner/tool-boundary-accepted.json`，runner 仍拒絕真模型。
- 通用 MCP resources／templates、`image_gen` 與 goals 持久化面的執行限制；本輪只盤點，沒有擴大測試。
- 完整 IMAP 自測全綠、模型做題能力、不同做法的品質提升或正式競賽接受。
- 不包含其他 Codex 版本、TUI／app-server／其他 client 路線的接受，也沒有上雲、研究層套用、測試機或正式機操作。
