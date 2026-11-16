# RS-31：保留原生紀錄的考場參數續核

**本輪直接輸入可判 A：三次已保存的 Claude 請求沒有夾帶上層 `CLAUDE.md` 規則。** 但是三份原生紀錄均未產生 `instructions` 附件，c 組拿掉 `--safe-mode` 後也沒有載入上層規則，因此 brief 指定的 files 清單與比較正件尚未成立，不能宣稱本任務驗收全過。本人目前不用操作；報告保留實際請求證據與缺口，是否以此替代指定附件收件，交外層裁定。

本輪日期：2026-11-16（星期一）；三組執行時間為台北 16:01:19–16:01:34。這是 [RS-30](../rs30/README.md) 的續核，保留其歷史判定與原文；只新增本報告，不改考場腳本、設定來源、研究規則或全域規則，不重跑研究、不碰正式機。

## 重建與實跑邊界

**原件遺失，依 README 與 Assistant 讀過的關鍵行重建。** RS-30 的工作樹已移除，未提交的 `.tmp/rs30/probe.py` 不存在。依據為已合併版本 `f8a35781b` 的 [RS-30 README](../rs30/README.md)、RS-17 的 [rehearse.py](https://github.com/qw2811569/jcv-self-media/blob/f8a35781b/research/improvement/portable/rehearsals/2026-11-14/rehearse.py) 與兩份 invocation，以及 Assistant t2d 本任務回覆確認的原探針關鍵行。原探針提示原文未保留；本次三組改用同一個無害短提示，禁止工具呼叫，結尾為 `RS31_DONE`。判定不用模型自述。

本輪 `.tmp/rs31/probe.py` 由 Assistant t2d 外層依序代跑 a／b／c，沒有模型執行核准卡、重試或 fallback（失敗時換模型的後備機制）。固定使用仍存在的歷史執行檔 `/home/chenkuichen/.local/share/claude/versions/2.1.323`，三次實際版本均為 `2.1.323 (Claude Code)`，解析模型均為 `claude-haiku-5-5`；沒有改動目前指向新版的 `claude` symlink。

以 `W` 代表本任務工作樹 `/home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-31-rs-30-claude-md`：

| 組別 | cwd（程序工作目錄） | `--add-dir` output | `CLAUDE_CONFIG_DIR` | `--safe-mode` |
| --- | --- | --- | --- | --- |
| a | `W/.tmp/rs31/probe-in-repo` | `W/.tmp/rs31/repo-output` | `W/.tmp/rs31/a-repo-safe/homes/claude` | 有 |
| b | `/tmp/rs31-probe` | `/tmp/rs31-output` | `W/.tmp/rs31/b-tmp-safe/homes/claude` | 有 |
| c | 與 a 相同 | 與 a 相同 | `W/.tmp/rs31/c-repo-control/homes/claude` | 無 |

a／c 共用同一個空 cwd／output，各用全新 config。b 的 cwd 與 output 都移到 `/tmp`；config 仍是工作樹內隔離目錄，不能寫成所有路徑均已移出家目錄。三組只連結既有登入，不讀憑證 bytes；`HOME=/home/chenkuichen`，`TERM=xterm-256color` 及其他環境變數沿用 RS-17。

共同旗標如下，僅 a／b 加上 `--safe-mode`：

```text
--restricted --setting-sources '' --settings <該組路徑映射後的 settings.json>
--strict-mcp-config --mcp-config <該組 empty-mcp.json>
--disable-slash-commands --no-chrome
--permission-mode dontAsk --permission-prompts none --tools Read,Write
--add-dir <該組 output> --include-hook-events --model haiku
--verbose --output-format stream-json
--append-system-prompt <RS-17 0.1.1 instructions.txt 原文>
-p <同一無害短提示>
```

與 RS-30 最小探針相比，a／b 的考場旗標只拿掉 `--no-session-persistence`，因此原生 session 得以落地；c 再拿掉 `--safe-mode`。模型、短提示、新路徑沿用 brief 的測量替換。settings 只映射 packet／output／homes 路徑，沒有改設定來源；本次 config 實際使用 `homes/claude`，對齊 homes deny。`Popen` 保留 `start_new_session=True`。

離線核對逐項旗標順序及環境，對 RS-17 兩次 invocation 均通過；appended instructions 與 attempt-2 的 0.1.1 原文完全相同。attempt-1 原用 0.1.0，不能說兩次 adapter 相同。核對收據為 `.tmp/rs31/checks/parameter-equivalence.json`。

## 原生 files 清單：沒有產生，不能填空陣列

每組均 exit `0`、沒有 timeout、各有一份 22 行原生 JSONL。init 是 Read／Write-only，MCP／skills／slash commands 均空；實際工具呼叫為零。逐行檢查的結果如下，**此表是缺欄位的觀察紀錄，不是不存在的原文清單**：

| 組別 | `attachment.type=instructions` | `instructions.files` 原文 |
| --- | --- | --- |
| a | 未產生 | 未取得；不是 `[]` |
| b | 未產生 | 未取得；不是 `[]` |
| c | 未產生 | 未取得；不是 `[]` |

第一版解析器因缺附件而失敗，沒有合成空清單；負件收據留在 `.tmp/rs31/checks/initial-collector-failure.json`。後續解析器保留 `instructions=null` 與缺漏說明，另核對下節實際請求，不用後者冒充 files 原文。

三份原生檔的 session 與 SHA-256 如下；從 config `projects/` 原件至 `native/` 留存副本，bytes／SHA 一致，並與執行完成收據核對：

| 組別 | session ID | 原生 JSONL SHA-256 |
| --- | --- | --- |
| a | `dd5a44ec-57fe-446b-afea-c036ba1fcf02` | `5b6f761cf26e602e506a41a964c2ac22156f39a04cfdc93bfd05237050a9de63` |
| b | `8b631ad1-51e4-4970-ab81-bcd3ce8f05bc` | `e286ce2c3f32e1d647e558c0bbb45a1d90af43cba67ec230cccc787c19141626` |
| c | `1fa6eff0-5dd0-4079-9133-1805b7700af4` | `e5c9961bcd20bb43cf719df583254f714ef6445e26343f805188673b28dba7d1` |

本機留存路徑均以 `W/.tmp/rs31/` 開始，原始檔不提交：

```text
a-repo-safe/native/-home-chenkuichen--local-share-shepherdr-worktrees-jcv-self-media-task-31-rs-30-claude-md--tmp-rs31-probe-in-repo/dd5a44ec-57fe-446b-afea-c036ba1fcf02.jsonl
b-tmp-safe/native/-tmp-rs31-probe/8b631ad1-51e4-4970-ab81-bcd3ce8f05bc.jsonl
c-repo-control/native/-home-chenkuichen--local-share-shepherdr-worktrees-jcv-self-media-task-31-rs-30-claude-md--tmp-rs31-probe-in-repo/1fa6eff0-5dd0-4079-9133-1805b7700af4.jsonl
```

## 直接輸入證據與 A 的適用範圍

三份原生 JSONL 第 11／18 行是 `prompt_snapshot`；第 12 行是 `api-request-shape`（系統提示與工具定義），第 13／14 行是 `api-request-blob`（實際訊息），第 15 行 `api-request` 以 `shapeHash` 與 `tail` 引用前述內容。三次都是 `keep=0`，不需任何前次請求的訊息才能還原本次輸入。

已核 session 對應、所有 shape／blob 引用，並以 UTF-8、key 排序、無多餘空白的 JSON 重算其 SHA-256，全部與原生 hash 相符。`requestDigest` 原值保留供比較，未宣稱已重算。詳見 `.tmp/rs31/native-readback.json` 及 `.tmp/rs31/collect.py`；模型回答不參與這項證明。

還原後三次都有三段固定 system blocks，包含 CLI 內建指示及逐字相同的 0.1.1 adapter；另有本次使用者短提示與 CLI 產生的環境訊息。a／c 的使用者訊息還附 Git 狀態與近期 commit。唯一 `CLAUDE.md` 字樣來自 RS-30 的近期 commit 標題，不是規則檔內容或來源附件。因此 **A 只指本次請求未夾帶上層規則，不表示只收到可攜包**；repo 路徑的 Git 背景仍存在，不能擴張成純包盲測。

依 a／c cwd 逐層檢查 `CLAUDE.md`、`CLAUDE.local.md`、`.claude/CLAUDE.md`，本輪找到的既有上層候選只有 `/home/chenkuichen/.claude/CLAUDE.md`，其 SHA-256 為 `870540d4e39d32a81c027ea63aa14ec9dcb0d774f1a8963c3e871a87cf28f4f3`。該檔全文未出現在三次請求；其中 16 個至少 40 字元的長行，三次均命中零行。此比對是直接請求檢查的輔證，不能單靠零命中推論所有可能的片段洩漏都不存在。

三次 system／tools shape 均引用：

```text
shapeHash = ce518cb28aed8a580d669128aafdd7eb6bf8499a9d67dc98c9869a086c526fbb
```

尤其 a 與 c 的兩個訊息 hash 與 `requestDigest` 都完全相同，並未因拿掉 `--safe-mode` 而加入任何上層規則：

```text
tail[0] = 2e6d64ea1c880ef2573d2f179e57efe5569b44bc6cfd56bd4fae871704139d18
tail[1] = 22424dac22a67e2441b8305a5d93ab04e2ce8acecc1f69c1c495269b538788f3
requestDigest = 633acf9609bc1a3bd432902350b95a23148107c7f9dc9fac195a85e808c4ac99
```

所以 c **沒有證明 brief 預期的「若沒 safe-mode 就會載入祖先規則」**。`--restricted`、空 setting-sources 等仍存在，本輪沒有分離其因果，不從 help 猜哪個旗標擋住載入，也不自行改參數加跑正件。

## 對歷史預演的影響與尚未證明

RS-11／12／17 所用 Claude 啟動隔離組合，現在有同版 CLI、相同關鍵旗標的直接輸入重測實證：本次 a／b 沒有上層規則。**這不是歷史原件復原**；RS-30 所列 13 次歷史 session 原件仍缺，不能把它們逐次改成已證 A，也不能把此次結果寫成 claude.ai／ChatGPT 已實測隔離。

本輪沒有確認 B，所以沒有可列為已確定受污染的歷史預演，也沒有實作修正提案。仍未證明：指定 `instructions.files` 原文、c 的載入正件、`--safe-mode` 的單獨因果、所有檔案工具邊界、完整研究預演、只靠可攜包的盲測與兩個網頁平台能力。若外層仍要求載入正件，須先決定新增對照的參數／材料邊界，不能偷偷替換 c 的實驗。

## 費用與檢查

事前依 RS-30 兩次合計 US$0.00160289，估三次約 US$0.0024，保守預留 US$0.02。實際 CLI API 等值為 a US$0.00128670、b US$0.00031899、c US$0.00019425，合計 **US$0.00179994**；這是 CLI 收據，不是已核實帳單，實際帳單仍 unknown。三次各耗時 6.206／3.689／3.886 秒；沒有整場研究或額外模型探針。

`npm run verify:research` 本輪完整通過（exit 0），原始輸出與耗時收據在 `.tmp/rs31/checks/verify-research.*`；此檢查不能當隔離證明。共用環境檢查引用 Assistant t2d 本任務代跑 PASS：revision 139，state SHA-256 `bf7e7fffc494317493b09fc732270e21fac74889465cb899cdafd282db0daaba`；沙箱自己的初次檢查因 lock 唯讀失敗，沒有冒充自己跑過 PASS。

秘密掃描沿用 RS-11 七種 pattern，只回報 path／pattern／count；掃本報告、探針、收據及原生留存副本，排除 config `homes/` 與所有 symlink，不讀憑證。掃描收據在 `.tmp/rs31/checks/secret-scan.json`。原生紀錄與 proof 全留 `.tmp/rs31/`，不提交、不推送、不手動合併。
