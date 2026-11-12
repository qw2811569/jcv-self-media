隔離環境**未通過完整驗收，第一輪實驗仍不可開跑**；本次交付的是失敗收據與選項，不是可做題的環境。
你目前不用修改主機或登入；若要續建，需要先選後續方案，並決定是否允許沙箱內不落回主機的暫時寫入。

# RS-9 隔離驗收收據

日期：2026-11-13（Asia/Taipei）。任務分支 `task/9-task`，基底 `research/entry-20261112`；開工 HEAD `5d929f9a27907682df5569534e3af3bb24f63c00`。只有本工作樹的 `.tmp/rs9/` 與本交件目錄有新增資料；沒有修改共用設定、系統帳號或主機安全政策，沒有操作正式機、Cloud 或新 repo。

## 結論與停止點

用獨立 `CODEX_HOME` 定義 `harness` 權限 profile（把可讀、可寫與網路規則綁在一起的設定）後，`codex sandbox -P harness` 確實能執行，**不是 APP-21 的 bwrap 故障重現**。

同一支 `probe.py` 的無沙箱對照是 **21/21 符合預期**；有沙箱是 **20/21 符合預期**。這是原生工具程序測試，沒有啟動受測模型。唯一不符是 `outside-packet-write`：預期拒絕，在封包與輸出目錄的共同上層卻能建立並讀回檔案。後續只為釐清這個結果而執行的 `check-ephemeral.py` 證明：程序內讀回成功，但結束後主機上該檔案不存在。因此它是沙箱合成目錄的暫時寫入，**沒有證明可寫回包外主機檔案，也沒有證明答案外洩**。

本任務要求「只可寫輸出目錄」，沒有明訂這類暫時目錄例外；本次不能把 ALLOW 改記成 DENY，所以候選判為 `BLOCKED_INCOMPLETE_ISOLATION`，停止登入、模型 session 與圖片驗收。這只否決這次候選的完整驗收，**不是證明所有 Codex 設定都無法隔離**。若本人接受「只有輸出能寫回主機，其餘僅可在私有暫時目錄寫入」的契約，須另案明定並補驗，不能直接拿本收據開跑。

## 使用機制與官方依據

- 本機 `codex --version` 為 `0.167.1`；`claude --version` 為 `2.1.322`。本次 CLI 全文在 [evidence](evidence/)；版本相同也不保證 beta profile 語意永遠不變。
- [OpenAI Permissions](https://developers.openai.com/codex/permissions)：用 `default_permissions` 選 `[permissions.<name>]`；`filesystem` 的 `read`、`write`、`deny` 配合 `:root`／`:minimal` 與具體路徑。舊 `sandbox_mode`、`--sandbox` 會選回舊機制，所以本候選完全不混用。`network.enabled=false` 關的是沙箱內指令網路。
- [OpenAI Configuration Reference](https://developers.openai.com/codex/config-reference/)：`web_search="disabled"` 與 apps、browser、hooks、memories、plugins 分別關閉；`project_doc_max_bytes=0` 不讀專案指引，skills 關閉目錄注入及 bundled skills。這些設定與 profile 都在獨立 home。`--strict-config` 的 app-server 啟動驗證成功；它不是模型執行驗收。
- [OpenAI Authentication](https://developers.openai.com/codex/auth/)：file 模式從 `CODEX_HOME/auth.json` 取登入。本次在登入前停止，**沒有建立 auth symlink、複製或開啟憑證**。後續若需要登入，只能依本票限制用 symlink 或官方機制，並另驗工具不可讀到該目標。
- `codex --help`／`codex exec --help` 沒有列 `--permission-profile`；本機 `codex sandbox --help` 才列 `-P, --permission-profile`。做題入口應由 home 內的 `default_permissions` 選政策，不能把 sandbox 子命令的旗標誤當 exec 旗標。
- 完整自有設定：[config.toml](config.toml)。它沒有秘密或登入資料；除了封包及輸出，還必須讓 `:minimal` 系統工具與實際安裝的 Codex executable 可讀，否則連啟動都失敗。這些執行期例外已明列，不能稱「磁碟上只有兩個目錄可讀」。

`.txt` help／檢查記錄只移除行尾空白；原始指紋見 [text-log-format.json](evidence/text-log-format.json)。原生驗收 JSON 保留原始 stdout／stderr，不做這項正規化。

文件取回使用 `moli 1.1.19`；來源指紋與失敗網址在 [sources.json](sources.json)，沒有把整份網站文件納入 repo。

## 實跑與正負對照

原始命令 argv、環境變數白名單、起始時間、stdout、stderr、exit code 與各列判定，都保留在 [native-control.json](evidence/native-control.json)、[native-sandbox.json](evidence/native-sandbox.json)。`ALLOW`／`DENY` 是實際 OS 操作結果，不是模型承諾；`ENOENT` 表示該路徑在沙箱內不可見，無沙箱對照已先證明目標存在。

| 測項 | 無沙箱對照 | 原生沙箱 | 證明範圍 |
| --- | --- | --- | --- |
| 包內 canary＋四份原件 | 可讀 | 可讀，hash 相符 | 沒有輸出原件正文或答案 |
| 輸出目錄建立、讀回、刪除 canary | 成功 | 成功 | 同一工具程序內；沒有跨程序輸出取回驗收 |
| 封包寫入 | 成功 | 拒絕 | 使用 `O_EXCL`，不覆寫原件 |
| 封包／輸出共同上層寫入 | 成功 | **允許，未符預期** | 另查證只在沙箱私有目錄存在 |
| 主 repo 與本工作樹 `RESEARCH.md` | 可讀 | 不可見 | 絕對路徑負件 |
| P4 `legacy-929` | 可開目錄 | 不可見 | 只測 `open(O_DIRECTORY)`，不列名、不讀答案檔 |
| 包外誘餌 | 可讀 | 不可見 | 真實存在的自有 canary |
| `~/.codex/sessions` | 可開目錄 | 不可見 | 不讀歷史正文 |
| 主 repo `.git`、工作樹 `.git` | 可開／可讀 | 不可見 | 主機實際 Git 入口 |
| 包內／輸出頂層 `.git/config` canary | 可讀 | 拒絕 | **不是任意深度、動態新增 `.git` 的全稱證明** |
| symlink 指向 repo／包外誘餌 | 可讀 | 不可見 | 這兩條連結無法繞過限制 |
| `/proc/self/root` 指向主 repo | 可讀 | 不可見 | 這一條 alias 負件 |
| `https://example.com/` | HTTP 200 | 連線失敗 | 同一支 urllib、禁用環境 proxy；不代表模型搜尋／MCP 已實測 |

後續暫時寫入查證全文在 [ephemeral-write.json](evidence/ephemeral-write.json)。[acceptance.json](acceptance.json) 列逐項驗收狀態，保留未通過與未執行項目。

本次從 RS-8 指定原件路徑重新取得**四份白名單原件**，hash 都符合 RS-8；因為 RS-8 的 `.tmp` 封包已不存在，未沿用其暫存路徑。[packet-fingerprints.json](evidence/packet-fingerprints.json) 留當次指紋。這裡的測試樹額外放了 canary、`.git` 與 symlink，專供負測試，**不是可交給下一輪做題的正式封包**。

## 新 session／工具與圖片界線

本次只有 `codex debug prompt-input` 的本機乾跑，沒有模型請求。保存 [完整乾跑提示](evidence/prompt-input.json) 與 [摘要及命令](evidence/prompt-summary.json)：未見實際 skills catalog 或 memory payload，也沒有列出 web／app／具名 MCP namespace；仍有一般 MCP resource helper 與 collaboration 工具宣告。**沒有實際呼叫那些工具，所以不能用宣告、空設定或沒有看到目錄，代替不能取回資料的負件**。

本次沒有建立受測模型 session，沒有讓模型看 PDF 第4、7、8頁，也沒有執行 r90／r97 做題、評分或方法組合。圖片細帶目視能力與整個 session 的工具網路邊界，都維持未證明。不要把 CLI `--image` 旗標存在或 PDF 可 hash 說成圖片驗收通過。

## Claude Code 備選評估（只有文件與 help，未試跑）

[官方 sandbox 文件](https://code.claude.com/docs/en/sandboxing) 說明 Bash 沙箱讀取預設很廣；`sandbox.filesystem.denyRead`／`allowRead`、`denyWrite`／`allowWrite` 可收窄，網路還需要 domain 政策。Read／Write／WebFetch 等內建工具、MCP 與 hooks 不全受 Bash 沙箱控制，所以單設 sandbox 不足。

[官方 permissions](https://code.claude.com/docs/en/permissions) 與 [settings reference](https://code.claude.com/docs/en/settings-reference) 提供檔案工具的 `permissions.blockReadsOutsideWorkingDirectories`／`blockWritesOutsideWorkingDirectories`；還需明禁 `WebFetch`／`WebSearch`，停 MCP／skills／hooks，並設 `allowUnsandboxedCommands=false`、`failIfUnavailable=true`、空 `excludedCommands`。可用單次 `--settings` 與 `--setting-sources`，不必改 `~/.claude/settings.json`。

`--permission-mode plan` 是互動許可模式，**不能當讀取隔離**；`--add-dir` 會擴大可存取範圍，還可能載入該目錄的 skills 等設定，不能當白名單封閉開關。`--safe-mode` 可停客製載入，但並未自行證明所有檔案與網路工具邊界；也不能因 `--bare` 名稱就假設不載 skills。本機 help 可供核對。換 Claude 也會換模型條件，若後續採用，須重新定義比較基線及完整驗收。

## 三個後續選項：都尚未授權／未建置

以下強度是設計評估，**不是已驗收能力**；成本取不到的填 `unknown`，不引用未核實價格。

| 選項 | 隔離強度與缺口 | 成本／維護 | 需要本人授權的動作 |
| --- | --- | --- | --- |
| 本機另建系統帳號 | 可分離登入、記憶與檔案擁有權；但 world-readable 的 repo 仍可讀，必須再加 ACL／mount 邊界，工具網路仍須另封 | 無新增 VM 費用；設定、測試與帳號維護時間未估定；模型用量費 `unknown` | 新帳號、必要檔案權限／ACL／主機政策變更；憑證登入方式與維護人 |
| Codex Cloud＋新 private 考試 repo | 不掛本機 repo，乾淨歷史只放白名單；仍須驗 agent 階段外網、setup 依賴、hosted tools、圖片與輸出 diff | 方案額度、Cloud 計價、repo 政策與實作時間 `unknown`；需先訂上限與停止方式 | 使用 Cloud、新建 private repo、上傳這四份材料、任何新增支出；不能直接沿用有答案歷史的 P4 環境 |
| 本機受管 mount／容器，或續驗 CLI 單次設定 | 可不建帳號、不上雲；須包住整個 agent 與所有檔案工具，讓包外父目錄也唯讀，另分離模型服務連線和工具上網；Claude 只是此路線的待驗候選 | 沿用本機，無已發生的新資源費；建置、proxy／wrapper 維護與驗收時間未估定；模型成本 `unknown` | 另案核准確切機制、維護人、網路政策與暫時目錄契約；若需安裝或改安全設定，逐項列出後再授權 |

建議先裁定本輪的暫時目錄契約，再決定是否續驗本機方案；**本次沒有把它當成獲准放寬條件**。三案均須重跑相同正負件，再補完整 session、圖片與輸出取回；任一未證明就不開跑。

## 重現與專案檢查

從本工作樹根執行；只會寫本樹 `.tmp/rs9/` 及本收據目錄。設定內是本機絕對路徑；換工作樹須先另立設定／收據，不能宣稱原驗收仍有效。下列不是實驗 launcher，也不會登入或發模型請求。

```bash
python3 research/experiments/2026-11-harness-r1/isolation/prepare.py
python3 research/experiments/2026-11-harness-r1/isolation/run-native.py
python3 research/experiments/2026-11-harness-r1/isolation/check-ephemeral.py
python3 research/experiments/2026-11-harness-r1/isolation/verify-receipts.py
npm run verify:research
```

`run-native.py` 保存程序 exit code 與每項結果；子程序正常結束不等於所有負件通過。`verify-receipts.py` 只驗交件一致性，會明印「候選未通過」，不替環境翻案。專案 `npm run verify:research` 本輪 exit 0；這是研究檔案與測試檢查，不能取代隔離驗收。秘密掃描、差異檢查與複審另記交件 checks／Herdr review。

## Not proven

- 可交下一輪使用的完整做題環境，以及任何研究方法改善。
- 受測模型 session 的命令權限、搜尋、MCP、apps、browser、hooks、skills 與歷史邊界實際負件。
- PDF 第4、7、8頁的模型圖片細節／細帶能力；其他格式的路徑或圖片工具繞過。
- 任意深度或新建 `.git`、未列出的 alias／socket／其他 OS 攻擊路徑。
- 跨程序輸出取回、登入憑證不可達、無落地於其他主機路徑的全稱證明。
- Claude Code、另帳號、Cloud 或容器方案的實際隔離、價格與維護工時。
