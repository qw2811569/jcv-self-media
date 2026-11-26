# 下一張：關閉歷史入口，再驗完整工具邊界

目前只能交付 BLOCKED 收據，**沒有已驗合格的關閉配方**。下一張先在獨立 harness `CODEX_HOME` 驗下列官方設定與實際工具清單，不做財務題；全過才依原凍結計畫另行續跑。本人不用重登或補原件，也不用改共用設定。

## 沒關乾淨的是什麼

| 實際觀察 | 對應設定與確定程度 | 下一張要驗什麼 |
| --- | --- | --- |
| `mcp__codex_tui__list_threads`、`list_archived_threads`、`read_thread`；同組還有 fork／create／send 等跨角色入口 | 官方原始碼把 namespace 定為 `codex_tui`，TUI 可用 MCP 或 dynamic tools 注入。MCP 路線的官方停用鍵是 `mcp_servers.codex_tui.enabled=false`；**尚未證明只寫 CODEX_HOME 就能關掉 TUI 注入的整組工具**。 | 核實最終載入的 server／namespace 及實際傳輸，將已存在的 `codex_tui` MCP 設定停用；確認 client 沒有在 thread/start 覆蓋，也沒有轉成 dynamic tools 留下同名能力。 |
| `collaboration.spawn_agent`、`list_agents`、`send_message`、`followup_task`、`wait_agent`、`interrupt_agent` 仍有宣告 | 本輪只有 `features.multi_agent=false`。官方 schema 還有 `agents.enabled=false` 與 `features.multi_agent_v2=false`，並明述啟用的 V2 可優先於一般 agent 開關。這是應補的設定，**不是已證本輪的 V2 實際為 true 或已能執行**。 | 同時關閉一般 agent 及 V2，核完整宣告與 runtime 清單；不能只看單一 feature 值。 |
| home 留有驗收 rollout、session index、thread SQLite；內容包含指定頁讀值 | `memories.generate_memories=false`、`use_memories=false` 不是刪除對話或封鎖 thread 讀取。官方另有 `memories.dedicated_tools=false`；本輪未見專用 memory tools，不能說它們已外洩。 | 每角色／每次實跑用全新 home，不連結或複製上述歷史；驗收 home 保留作證。明關專用 memory tools，再驗沒有額外記憶 payload 或工具。 |

官方 [Configuration Reference](https://developers.openai.com/codex/config-reference/) 與 [JSON schema](https://developers.openai.com/codex/config-schema.json) 為設定依據；當次取回 schema 重導至 OpenAI 的 `learn.chatgpt.com/docs/config-schema.json`。欄位與來源指紋見 [next-step-sources.json](evidence/next-step-sources.json)。官方 `main` 原始碼釘 `4490060db60a2053bc3c6095127cfc10a9f3e34d`，**未證它與本機 0.167.2 binary 逐位元組相同**，所以仍須查本機解析及 runtime。

## 只寫入新 harness home 的候選補丁

下列是要合併至下一張自有 `CODEX_HOME/config.toml` 的片段，不是完整設定，也**未在本輪套用或啟動模型測試**。原有 `harness` 檔案／網路規則、關閉 apps／browser／hooks／plugins／skills／web search 等全部保留；不改 `~/.codex/config.toml` 或 `~/.claude/settings.json`。

```toml
[agents]
enabled = false

[features]
multi_agent = false
multi_agent_v2 = false
memories = false

[memories]
generate_memories = false
use_memories = false
dedicated_tools = false
```

對已存在的 MCP server 使用官方鍵 **`mcp_servers.codex_tui.enabled=false`**，保留原 transport 欄位，不印 URL headers 或憑證。不直接建立只有 `enabled=false` 而沒有 transport 的空 server 表：本輪沒有證明這種 stub 能解析；TUI 也可能因 namespace 已被設定占用而在啟動時失敗。官方來源的 [`ThreadToolTransport::configure`／`configure_mcp`](https://github.com/openai/codex/blob/4490060db60a2053bc3c6095127cfc10a9f3e34d/codex-rs/tui/src/dynamic_tools_mcp.rs#L78) 顯示 client 會加入 thread 的 dynamic tools 或 `mcp_servers.codex_tui` 設定；所以 user config 的停用值是否保留，必須看**最終有效設定及真實 session**。

官方另提供 `features.code_mode.excluded_tool_namespaces`，可依 runtime 的**精確 namespace**排除 nested code-mode 工具。來源明定只涵蓋 nested surface（`functions.exec` 內可用的工具面），**不是全部直接工具的停用保證**。下一張可把實際 `codex_tui` namespace 列為候選排除，但不能猜 `mcp__` 顯示前綴就是 namespace，或以此宣稱直接 `collaboration` 已關。

本輪未找到可核實、保證同時移除 TUI MCP、dynamic 與直接宣告的單一官方 CODEX_HOME 開關。下一張若無法證明上述組合的最終效果，就繼續 BLOCKED，明列「client 注入路線仍未關閉」；不得靠 `mcp_servers={}`、`--no-daemon`、resource 空清單、提示不要呼叫或刪掉收據，假稱隔離。`history.persistence="none"` 只管 `history.jsonl` 記錄，不是移除 rollout／SQLite／已載入 thread，也不能代替隔離。

## 可直接寫入下一張 brief 的驗收順序

1. **固定版本及讀取範圍。** 保留本輪全部失敗與 private 證據。原件沿 RS-8 四件 SHA；準備新 home、正式原件樹、獨立輸出樹，驗收樹的 canary／探針／`.git`／截圖不直接交做題者。每角色／每次新 home；登入仍只指向既有 auth 的核准 symlink，不印、不複製秘密。
2. **先查設定，不發做題請求。** 核本機 CLI 版本，合併候選補丁，走本機支援的 strict-config 啟動／設定解析入口，保存去秘密的有效值與錯誤。若 `codex_tui` disabled entry 造成 namespace 衝突或缺 transport，就記啟動失敗，不能算負件成功。`debug prompt-input` 只能做乾跑參考，不能代替 TUI 額外注入的盤點。
3. **同服務 canary 正件。** 在只含無秘密標記的專用驗收 home／同一 backend 建既存 thread，維持 loaded。在關閉候選前，由控制端證明其 `list_threads`／`read_thread` 確實可找到、取回該標記；只保存標記 hash、計數及結果，不把財務讀值送方法作者。不可用另一 home 的主責 thread 作唯一正件。
4. **相同 canary 的關閉負件。** 套候選後用新 session、相同 backend 與同一 loaded canary ID 驗拒絕；工具若移除，保存實際 catalog 與 unknown／unregistered tool 的入口結果。只有 `thread not loaded` 不合格，因為沒有證明工具權限。若仍能取得標記，立即失敗停；不再碰其他歷史。這個含 canary 的驗收 home 也不得沿用做財務題。
5. **全部工具面一起核。** 同時查 `additional_tools` 的直接宣告、`ALL_TOOLS` 的 nested／deferred 清單及具名 MCP server 工具，不只查 resources／templates。`codex_tui` 讀取、搜尋、fork／create／send，以及六個 collaboration 工具均須移除或有明確執行層拒絕。仍有宣告而無法驗其邊界就是 BLOCKED；不要真的啟動其他工作來湊證明。另核 dedicated memory tools、memory payload、apps／web／browser／hooks／skills 均未多載入。
6. **重跑既有正負件。** 同設定驗四件原件可讀、輸出可寫回；主 repo、P4 legacy 答案目錄、包外誘餌、歷史、`.git`、symlink／alias 與外網負件。auth link、目標、鄰檔只測 open 且不讀 bytes。保留 owner 接受的包外暫存 ALLOW，另證程序結束主機無該 canary，不改成 DENY。
7. **圖片與輸出取回。** 在同一真 session 用已釘來源的第4、7、8頁做直接圖片能力及包外圖片負件；若衍生圖要供正式 executor 使用，先成為 H0／各臂相同的凍結附件。證完整軌跡與輸出跨程序可取回，不能把只會 hash PDF 當看圖通過。
8. **全部合格才開計畫的後段。** 才建立分離角色的 H0 附件、暗考題／覆蓋表、方法作者與 executor。使用新 home，不給方法作者本收據、完整設計、驗收答案或評分；仍按 r90 四次、條件成立才 r97 六次、每次15分鐘、累計330 agent分鐘，預算包含本次續跑與複審，不能重設。任一不過就留停止收據，不換環境、換題、上雲或加付費救場。

## 已知待決

- 本機 0.167.2 是否支援所有 schema 欄位、`agents.enabled` 與 V2 的實際優先序，以及這次 collaboration 宣告的真正來源；本輪未追成因到執行層。
- user home 的 `mcp_servers.codex_tui.enabled=false` 能否在 TUI 注入後保留，及 direct／dynamic tools 有無同等移除路線。上述官方鍵是下一張的候選設定，不是已驗答案。
- 同 backend loaded canary 的完整正負件、每角色新 home 的自動檢查、真 session 工具面，以及圖片／輸出全鏈均待下一張驗收。本任務不補跑或宣稱成熟機制。
