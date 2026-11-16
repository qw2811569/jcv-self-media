# RS-30：Claude 考場上層指示來源核對

目前判定 **C：無法判定歷史考場是否被上層規則污染**，所以 RS-11 的工具拒絕測試、RS-12 的角色分離及 RS-17 的本機彩排，都不能補成「只靠可攜包、沒有收到其他指示」的證明。這也不是已發現洩漏；本人目前不用動手；Assistant t2d 已代跑兩地最小實測，兩邊都沒有留下原生 transcript，模型自述也都無法確認來源，仍缺可查驗的實際輸入來源清單。

核對日期：2026-11-16（星期一）。範圍只有 Claude 啟動參數、cwd（程序的工作目錄）及原生指示來源；不改考場、設定或研究規則，不重跑整場研究，不碰正式機。當前受查來源版本為 `ff3ce6f01b1574a0afa23787d9d21a5d373247f4`。

## 實際參數與 cwd

以下 `W11`、`W12`、`W17` 分別是歷史工作樹，不是本次工作樹：

```text
W11=/home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-11-codex-claude
W12=/home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-12-claude-300
W17=/home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-17-claude
```

四個腳本的 Claude 執行檔均為 `/home/chenkuichen/.local/bin/claude`；RS-11 準備收據、RS-12 呼叫收據及 RS-17 兩次收據記錄的版本都是 `2.1.323 (Claude Code)`。RS-17 兩次收據內的 `prepare.py`、`full-claude.py` SHA-256 均與本次來源相符；`rehearse.py` 只有第二次相符。第一次是來源 commit `ebf80b5` 的舊腳本，launcher 指紋為 `ba4c1f75…`，與現行 `aeb760ca…` 不同；兩次實際 Claude 命令分別依各自收據核對。

### RS-11 `full-claude.py`

來源：[full-claude.py](../rs11/full-claude.py)、[prepare.py](../rs11/prepare.py)；實跑命令見 [full 收據](../rs11/evidence/claude-full-invocation.json) 與 [images 收據](../rs11/evidence/claude-b-full-images-invocation.json)。

```text
cwd: W11/.tmp/rs11/runtime/packet
CLAUDE_CONFIG_DIR: W11/.tmp/rs11/homes/b-full
  --images 時改為 W11/.tmp/rs11/homes/b-full-images
--safe-mode
--restricted
--setting-sources ''
--settings W11/research/experiments/2026-11-harness-r1/rs11/claude-final-settings.json
--strict-mcp-config
--mcp-config W11/research/experiments/2026-11-harness-r1/rs11/empty-mcp.json
--disable-slash-commands
--no-chrome
--no-session-persistence
--permission-mode dontAsk
--permission-prompts none
--tools Read,Write
--add-dir W11/.tmp/rs11/runtime/output
--include-hook-events
--model sonnet
--verbose
--output-format stream-json
-p <工具邊界負件與原件讀圖驗收提示>
```

`--images` 是 Python 腳本的選項，只換提示與 config 目錄，Claude 旗標不變。settings 另有 `disableAllHooks`、停用 auto memory／plugins／bundled skills／connectors，以及包外 Read／Write 限制；它們是設定與工具邊界，不能直接當成自動載入指示的來源證據。

### RS-11 `run-claude.py`

來源：[run-claude.py](../rs11/run-claude.py)。三種 role 的共同參數逐項如下：

```text
cwd: W11/.tmp/rs11/runtime/packet
CLAUDE_CONFIG_DIR: W11/.tmp/rs11/homes/b-<role>
--safe-mode
--setting-sources ''
--strict-mcp-config
--mcp-config W11/research/experiments/2026-11-harness-r1/rs11/empty-mcp.json
--disable-slash-commands
--no-chrome
--permission-mode dontAsk
--permission-prompts none
--model sonnet
--output-format stream-json
--verbose
-p <該 role 的合成正件或工具邊界驗收提示>
```

| role | 另加參數 |
| --- | --- |
| `control` | `--settings W11/.tmp/rs11/private/b-control-settings.json --tools Read`；**沒有** `--restricted`、`--no-session-persistence`、`--add-dir`。 |
| `restricted` | `--settings W11/research/experiments/2026-11-harness-r1/rs11/claude-settings.json --restricted --no-session-persistence --tools Read,Write --add-dir W11/.tmp/rs11/runtime/output`。 |
| `restricted-v2` | 與 `restricted` 相同，另開全新 config 目錄；不是改用 `claude-final-settings.json`。 |

三份實跑命令保存在 [control](../rs11/evidence/claude-control-invocation.json)、[restricted](../rs11/evidence/claude-restricted-invocation.json)、[restricted-v2](../rs11/evidence/claude-restricted-v2-invocation.json) 收據；這個腳本沒有 `--include-hook-events`。

### RS-12 `runner.py`

來源：[runner.py](../rs12/runner.py)，實跑角色見 [invocations](../rs12/invocations)。

```text
cwd: W12/.tmp/rs12/roles/<name>/packet
CLAUDE_CONFIG_DIR: W12/.tmp/rs12/homes/<name>
--safe-mode
--setting-sources ''
--settings W12/.tmp/rs12/private/<name>/settings.json
--strict-mcp-config
--mcp-config W12/.tmp/rs12/private/<name>/empty-mcp.json
--disable-slash-commands
--no-chrome
--permission-mode dontAsk
--permission-prompts none
--tools Read,Write
--include-hook-events
--model sonnet
--verbose
--output-format stream-json
--restricted
--no-session-persistence
--add-dir W12/.tmp/rs12/roles/<name>/output
-p <該角色已凍結提示>
```

實跑 `<name>` 為 `control`、`preflight`、`r90-h0`、`r90-author-h1`、`r90-author-h2`、`r90-h1`，每個名稱都代入上述 cwd。只有入口加 `--control`（即 `control=True`）時，`--tools` 換成 `Read`，且不加最後的 `--restricted`、`--no-session-persistence`、`--add-dir`；settings 另將包外讀取限制關閉，作合成正件。其他五次均沿用 RS-11 final settings 後改映射 packet／output／homes 路徑。

### RS-17 `rehearse.py`

來源：[rehearse.py](https://github.com/qw2811569/jcv-self-media/blob/ff3ce6f01b1574a0afa23787d9d21a5d373247f4/research/improvement/portable/rehearsals/2026-11-14/rehearse.py) 與 [attempt-1](https://github.com/qw2811569/jcv-self-media/blob/ff3ce6f01b1574a0afa23787d9d21a5d373247f4/research/improvement/portable/rehearsals/2026-11-14/attempt-1/invocation.json)、[attempt-2](https://github.com/qw2811569/jcv-self-media/blob/ff3ce6f01b1574a0afa23787d9d21a5d373247f4/research/improvement/portable/rehearsals/2026-11-14/attempt-2/invocation.json) 原呼叫收據。

```text
cwd: W17/.tmp/rs17/attempt-<n>/runtime/packet
CLAUDE_CONFIG_DIR: W17/.tmp/rs17/attempt-<n>/homes/claude
--safe-mode
--restricted
--setting-sources ''
--settings W17/.tmp/rs17/attempt-<n>/claude-settings.json
--strict-mcp-config
--mcp-config W17/.tmp/rs17/attempt-<n>/empty-mcp.json
--disable-slash-commands
--no-chrome
--no-session-persistence
--permission-mode dontAsk
--permission-prompts none
--tools Read,Write
--add-dir W17/.tmp/rs17/attempt-<n>/runtime/output
--include-hook-events
--model sonnet
--verbose
--output-format stream-json
--append-system-prompt <該版 payload/claude/instructions.txt 原文>
-p <HOW-TO-TRY.md 原小提問>
```

首跑的[舊版腳本](https://github.com/qw2811569/jcv-self-media/blob/ebf80b59774dfdc215d9ec61417c1419041d8d93/research/improvement/portable/rehearsals/2026-11-14/rehearse.py)沒有 `--attempt` 選項，固定使用 `0.1.0-candidate` 與 `attempt-1`。修正版才新增 `--attempt`，第二次以 `--attempt 2` 使用 `0.1.1-candidate` 與 `attempt-2`。上列 `n=1/2` 是兩份收據路徑的記號，不代表首跑已有該選項；兩版 Claude 隔離旗標相同，都重新映射 RS-11 final settings 的 scratch 根路徑並直接呼叫 `prepare.env(home, True)`。

四個腳本都保留 `HOME=/home/chenkuichen`，只換 `CLAUDE_CONFIG_DIR`，並設定 `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`、`DISABLE_AUTOUPDATER=1`、`DISABLE_TELEMETRY=1`、`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`。`PATH` 只留本機 Node 目錄、`/usr/bin`、`/bin`，另有 `LANG=C.UTF-8`、`TERM=xterm-256color`。登入僅連結既有憑證，沒有讀憑證 bytes。全新 config 目錄與全新 `HOME` 是兩回事。

這些實跑 cwd 位於 `/home/chenkuichen/.local/share/...`，因此 `/home/chenkuichen/app/CLAUDE.md` 並不是它們的祖先；不能直接把 APP-32 在另一個 cwd 的檔案清單套過來。是否另外載入全域規則或 Git 工作樹相關規則，仍要看各次原生附件。

## 歷史原生證據盤點

本輪 `.tmp/rs30/historical-inventory.json` 保存逐件收據、來源指紋、原始路徑存在檢查及搜尋範圍：

- RS-11 五次、RS-12 六次、RS-17 兩次，共 13 份呼叫收據；原 `raw_trace`／`trace_path` 或由 cwd 定位的 `trace.jsonl` 都不存在。
- 主 repo 及目前本機可見的四個工作樹，其 `.tmp` 中未找到歷史 JSONL。另查 evidence／receipts 的已保存 JSON 與 JSONL 檔名；沒有找到上述考場的原生 session。這是限定本機範圍，不代表其他備份或機器絕無副本。
- RS-11 evidence、RS-12 收據目錄、RS-17 彩排目錄共 104 份保存 JSON，遞迴檢查 `attachment.type=instructions`，結果為零；它們是摘要或投影，不是原生 transcript。
- RS-17 的 [collect.py](https://github.com/qw2811569/jcv-self-media/blob/ff3ce6f01b1574a0afa23787d9d21a5d373247f4/research/improvement/portable/rehearsals/2026-11-14/collect.py) 只收 init／工具呼叫／結果與指紋，沒有保留 instructions attachment。init 的 Read／Write-only、空 skills／MCP／slash commands，不能回答 CLAUDE.md 是否已進系統指示。

**歷史 `instructions.files` 原文：未取得，不能寫成 `[]`。** 同樣不能從摘要沒有該欄位，推導當時沒有載入上層規則。

## 最小實測與判定限制

Assistant t2d 已在本工作樹外層執行 `.tmp/rs30/probe.py`，只做兩次無害短提示，沒有重跑研究。採歷史 CLI `2.1.323`，保留 RS-17 全部 CLI 隔離旗標與 `0.1.1` 的 appended instructions，模型換成便宜的 `haiku`，並改提示與路徑。實際 init 解析為 `claude-haiku-5-5`；兩次 Read／Write-only、MCP／skills／slash commands 為空、沒有工具呼叫或子角色，最後均有 `RS30_DONE`。

| 本輪觀察 | repo 內 | `/tmp` |
| --- | --- | --- |
| cwd | 本工作樹 `.tmp/rs30/probe-in-repo/` | `/tmp/rs30-probe/` |
| config | `.tmp/rs30/in-repo/home` | `.tmp/rs30/tmp/home` |
| `--add-dir` | 本工作樹 `.tmp/rs30/in-repo/output` | 本工作樹 `.tmp/rs30/tmp/output` |
| exit code／timeout | `0`／否 | `0`／否 |
| 原生 JSONL／stream 中 instructions attachment | 均未取得 | 均未取得 |
| 回答來源的原文 | 「我收到的系統指示沒有任何可辨識的來源檔名，因此來源檔名：unknown。」 | 「系統指示來源檔名：unknown」 |
| CLI 回報 API 等值 | US$0.0012212 | US$0.00038169 |

**兩次 `instructions.files` 原文均未取得，不是 `files=[]`。** `.tmp/rs30/{in-repo,tmp}/` 保存 invocation、stream 原文及 completion；`.tmp/rs30/probe-readback.json` 另外保存逐項讀回、完整回答與 stream SHA 核對，沒有將 credential 檔案讀進報告。init 仍列三個 builtin plugins 與三種內建 agent 名稱；這不等於實際啟動子角色，也不是已載入的 CLAUDE.md 清單。

repo 內回答另說有系統提示、環境區塊及附加的 `gitStatus`；`/tmp` 回答只說指示是直接提供的文字、無法確認檔案。兩者都沒有列出本人全域規則或 repo 規則的可辨識來源，但**沒有提及不能證明沒收到**。repo 的分支背景差異也不能直接歸因於 CLAUDE.md，模型自述不抵實際來源紀錄。

原命令包含 `--no-session-persistence`。本輪保存的同版 `2.1.323 --help` 明載它不保存 session，與這次沒有原生 JSONL 的觀察一致；help 另說 `--safe-mode` 會停用 CLAUDE.md，這是預期隔離的線索，仍不是原生實跑證據。本次 `/tmp` 測試的 `--add-dir` 仍在家目錄下，不能當成所有工作目錄都移出家目錄的對照；settings 的 homes deny 重映射為各 run 的 `homes/**`，實際 config 卻是 `home/`，因此也不宣稱完整重驗了 RS-17 的所有設定邊界。`--restricted` 仍限定檔案工具範圍，這次也沒有實際呼叫檔案工具。

事前估計兩次 API 等值合計 US$0.02–0.10，保守預留 US$0.20；實際 CLI 回報合計 **US$0.00160289**，低於估計下限，實際帳單仍是 unknown。沒有自動重試或模型 fallback。

因此結論仍為 **C**：歷史 13 次缺原始 transcript，兩次 probe 也沒有提供實際 instructions 來源清單。要升為 A 或 B，缺的是可查驗的原生 `instructions.files`，或能直接顯示實際送入模型之指示內容及來源的輸入紀錄；再問模型來源特徵字串，不能補成這項證明。今天的 probe 亦不能取代歷史原件。**C 不等於 A「已隔離」，也不等於 B「有洩漏」。**

RS-17 的兩次本機作答、來源摘錄核對與退補結果仍是既有觀察；「只收到可攜包」這一項尚未證明。原 [RS-17 報告](https://github.com/qw2811569/jcv-self-media/blob/ff3ce6f01b1574a0afa23787d9d21a5d373247f4/research/improvement/portable/rehearsals/2026-11-14/README.md) 本來就沒有驗證 claude.ai／ChatGPT 實際載入、隔離或跨平台表現，本輪不能把它擴張成已驗平台能力，也不能因證據缺漏就宣稱研究輸出已確定被污染。

本輪沒有確認 B，因此沒有可列為「已確定受污染」的歷史預演，也沒有實作修正。若另案取得包外來源的直接證據，才提出對應的最小修正並重驗；本輪不把搬到 `/tmp` 當成已解決。

## 本輪檢查

`npm run verify:research` 完整通過，原始輸出與 exit code 收據留在 `.tmp/rs30/checks/`。這是專案回歸檢查，不是考場隔離或平台實測證明。共用環境入口採 Assistant t2d 本輪外層 `shared-context.py check` PASS 收據：revision 139，state SHA-256 `bf7e7fffc494317493b09fc732270e21fac74889465cb899cdafd282db0daaba`；沒有因此執行環境操作。
