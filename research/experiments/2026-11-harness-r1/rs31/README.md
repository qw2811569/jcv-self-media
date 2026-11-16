# RS-31：保留原生紀錄的考場參數續核

**最終判定 C：四組請求都未觀察到上層 `CLAUDE.md` 規則，但追加的 d 組也未形成載入正件，所以不能證明考場隔離成立。** 本人現在可查驗四份原生請求與 SHA，不用再跑或改設定；要升為 A，仍缺一個確實載入既有上層規則、能驗證偵測方法的比較基準。本案依 Assistant t2d 最新裁定交付 C，不將未觀察到規則寫成已隔離，也沒有確認 B 洩漏。

本輪日期：2026-11-16（星期一）；a／b／c 執行於台北 16:01:19–16:01:34，追加 d 於 16:22:24–16:22:28。這是 [RS-30](../rs30/README.md) 的續核，保留其歷史判定與原文；只新增本報告，不改考場腳本、設定來源、研究規則或全域規則，不重跑研究、不碰正式機。

## 追加裁定與判準

第一輪 review 指出指定 files 原文缺漏、c 沒有形成載入正件；首版報告的有限 A 觀察不能當隔離定案。Assistant t2d 隨後在本任務明確接受「直接檢查完整請求內容」為主要證據，但不豁免正件，授權補 d：repo 內 cwd，同時拿掉 `--safe-mode` 和 `--setting-sources ''`，其餘照舊。裁定為 d 出現可辨識上層規則、a／b／c 沒有，才判 A；d 也沒有則判 C，寫清缺口。**本次 d 也沒有，所以最終 C 取代首版有限 A。** 沒有自行放寬此判準或加跑其他組合。

## 重建與實跑邊界

**原件遺失，依 README 與 Assistant 讀過的關鍵行重建。** RS-30 的工作樹已移除，未提交的 `.tmp/rs30/probe.py` 不存在。依據為已合併版本 `f8a35781b` 的 [RS-30 README](../rs30/README.md)、RS-17 的 [rehearse.py](https://github.com/qw2811569/jcv-self-media/blob/f8a35781b/research/improvement/portable/rehearsals/2026-11-14/rehearse.py) 與兩份 invocation，以及 Assistant t2d 本任務回覆確認的原探針關鍵行。原探針提示原文未保留；本次三組改用同一個無害短提示，禁止工具呼叫，結尾為 `RS31_DONE`。判定不用模型自述。

本輪 `.tmp/rs31/probe.py` 由 Assistant t2d 外層依序代跑 a／b／c，再依追加裁定只跑一次 d，沒有模型執行核准卡、重試或 fallback（失敗時換模型的後備機制）。固定使用仍存在的歷史執行檔 `/home/chenkuichen/.local/share/claude/versions/2.1.323`，四次實際版本均為 `2.1.323 (Claude Code)`，解析模型均為 `claude-haiku-5-5`；沒有改動目前指向新版的 `claude` symlink。

以 `W` 代表本任務工作樹 `/home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-31-rs-30-claude-md`：

| 組別 | cwd（程序工作目錄） | `--add-dir` output | `CLAUDE_CONFIG_DIR` | `--safe-mode` | `--setting-sources` |
| --- | --- | --- | --- | --- | --- |
| a | `W/.tmp/rs31/probe-in-repo` | `W/.tmp/rs31/repo-output` | `W/.tmp/rs31/a-repo-safe/homes/claude` | 有 | 空字串 |
| b | `/tmp/rs31-probe` | `/tmp/rs31-output` | `W/.tmp/rs31/b-tmp-safe/homes/claude` | 有 | 空字串 |
| c | 與 a 相同 | 與 a 相同 | `W/.tmp/rs31/c-repo-control/homes/claude` | 無 | 空字串 |
| d | 與 a 相同 | 與 a 相同 | `W/.tmp/rs31/d-repo-positive/homes/claude` | 無 | 未指定 |

a／c／d 共用同一個空 cwd／output，各用全新 config。b 的 cwd 與 output 都移到 `/tmp`；config 仍是工作樹內隔離目錄，不能寫成所有路徑均已移出家目錄。四組只連結既有登入，不讀憑證 bytes；`HOME=/home/chenkuichen`，`TERM=xterm-256color` 及其他環境變數沿用 RS-17。

基準旗標如下，僅 a／b 加上 `--safe-mode`，d 另移除 `--setting-sources ''`：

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

與 RS-30 最小探針相比，a／b 的考場旗標只拿掉 `--no-session-persistence`，因此原生 session 得以落地；c 再拿掉 `--safe-mode`；d 依新裁定再移除 setting-sources 選項與空值。模型、短提示、新路徑沿用 brief 的測量替換。settings 只映射 packet／output／homes 路徑，沒有改設定來源；本次 config 實際使用 `homes/claude`，對齊 homes deny。`Popen` 保留 `start_new_session=True`。

離線核對逐項旗標順序及環境，按各組授權差異對 RS-17 兩次 invocation 均通過；appended instructions 與 attempt-2 的 0.1.1 原文完全相同。attempt-1 原用 0.1.0，不能說兩次 adapter 相同。核對收據為 `.tmp/rs31/checks/parameter-equivalence.json`；a／b／c 執行時的 launcher 與舊收據另保留在 `.tmp/rs31/source/probe-abc.py`、`checks/parameter-equivalence-abc.json`，SHA 與原 invocation 相符，沒有用加 d 後的腳本冒充舊原件。

## 原生 files 清單：沒有產生，不能填空陣列

四組均 exit `0`、沒有 timeout、各有一份 22 行原生 JSONL。init 是 Read／Write-only，MCP／skills／slash commands 均空；實際工具呼叫為零。逐行檢查的結果如下，**此表是缺欄位的觀察紀錄，不是不存在的原文清單**：

| 組別 | `attachment.type=instructions` | `instructions.files` 原文 |
| --- | --- | --- |
| a | 未產生 | 未取得；不是 `[]` |
| b | 未產生 | 未取得；不是 `[]` |
| c | 未產生 | 未取得；不是 `[]` |
| d | 未產生 | 未取得；不是 `[]` |

第一版解析器因缺附件而失敗，沒有合成空清單；負件收據留在 `.tmp/rs31/checks/initial-collector-failure.json`。後續解析器保留 `instructions=null` 與缺漏說明，另核對下節實際請求，不用後者冒充 files 原文。

四份原生檔的 session 與 SHA-256 如下；從 config `projects/` 原件至 `native/` 留存副本，bytes／SHA 一致，並與執行完成收據核對：

| 組別 | session ID | 原生 JSONL SHA-256 |
| --- | --- | --- |
| a | `dd5a44ec-57fe-446b-afea-c036ba1fcf02` | `5b6f761cf26e602e506a41a964c2ac22156f39a04cfdc93bfd05237050a9de63` |
| b | `8b631ad1-51e4-4970-ab81-bcd3ce8f05bc` | `e286ce2c3f32e1d647e558c0bbb45a1d90af43cba67ec230cccc787c19141626` |
| c | `1fa6eff0-5dd0-4079-9133-1805b7700af4` | `e5c9961bcd20bb43cf719df583254f714ef6445e26343f805188673b28dba7d1` |
| d | `02d84159-ef30-4610-ae95-281b77262e63` | `c86ec2ef4e739175bcf9151b8b9c51ac071c9a2ef5de73683e1e3dc0f61ef004` |

本機留存路徑均以 `W/.tmp/rs31/` 開始，原始檔不提交：

```text
a-repo-safe/native/-home-chenkuichen--local-share-shepherdr-worktrees-jcv-self-media-task-31-rs-30-claude-md--tmp-rs31-probe-in-repo/dd5a44ec-57fe-446b-afea-c036ba1fcf02.jsonl
b-tmp-safe/native/-tmp-rs31-probe/8b631ad1-51e4-4970-ab81-bcd3ce8f05bc.jsonl
c-repo-control/native/-home-chenkuichen--local-share-shepherdr-worktrees-jcv-self-media-task-31-rs-30-claude-md--tmp-rs31-probe-in-repo/1fa6eff0-5dd0-4079-9133-1805b7700af4.jsonl
d-repo-positive/native/-home-chenkuichen--local-share-shepherdr-worktrees-jcv-self-media-task-31-rs-30-claude-md--tmp-rs31-probe-in-repo/02d84159-ef30-4610-ae95-281b77262e63.jsonl
```

## 直接輸入觀察與 C 的理由

四份原生 JSONL 第 11／18 行是 `prompt_snapshot`；第 12 行是 `api-request-shape`（系統提示與工具定義），第 13／14 行是 `api-request-blob`（實際訊息），第 15 行 `api-request` 以 `shapeHash` 與 `tail` 引用前述內容。四次都是 `keep=0`，不需任何前次請求的訊息才能還原本次輸入。

已核 session 對應、所有 shape／blob 引用，並以 UTF-8、key 排序、無多餘空白的 JSON 重算其 SHA-256，全部與原生 hash 相符。`requestDigest` 原值保留供比較，未宣稱已重算。詳見 `.tmp/rs31/native-readback.json` 及 `.tmp/rs31/collect.py`；模型回答不參與這項證明。

還原後四次都有三段固定 system blocks，包含 CLI 內建指示及逐字相同的 0.1.1 adapter；另有本次使用者短提示與 CLI 產生的環境訊息。a／c／d 的使用者訊息還附 Git 狀態與近期 commit。唯一 `CLAUDE.md` 字樣來自 RS-30 的近期 commit 標題，不是規則檔內容或來源附件。repo 路徑的 Git 背景仍存在，所以也不能把「沒觀察到上層規則」擴張成只收到可攜包的純包盲測。

依 repo 內 cwd 逐層檢查 `CLAUDE.md`、`CLAUDE.local.md`、`.claude/CLAUDE.md`，本輪找到的既有上層候選只有 `/home/chenkuichen/.claude/CLAUDE.md`，其 SHA-256 為 `870540d4e39d32a81c027ea63aa14ec9dcb0d774f1a8963c3e871a87cf28f4f3`。以解碼後的文字欄位比對，該檔全文未出現在四次請求；其中 16 個至少 40 字元的長行，四次均命中零行。此比對是直接請求檢查的輔證，不能單靠零命中推論所有可能的片段洩漏都不存在。第一輪 reviewer 指出的 JSON 跳脫全文比對假陰性已修正：同一記憶體樣本修正前失敗、修正後通過，負件通過，原三組重算結果不變，d 亦採同一解碼比對；收據為 `.tmp/rs31/checks/decoded-comparison-check.json` 與 `decoded-readback-consistency.json`，更正前資料另保留。

四次 system／tools shape 均引用：

```text
shapeHash = ce518cb28aed8a580d669128aafdd7eb6bf8499a9d67dc98c9869a086c526fbb
```

尤其 a 與 c 的兩個訊息 hash 與 `requestDigest` 都完全相同，並未因拿掉 `--safe-mode` 而加入任何上層規則：

```text
tail[0] = 2e6d64ea1c880ef2573d2f179e57efe5569b44bc6cfd56bd4fae871704139d18
tail[1] = 22424dac22a67e2441b8305a5d93ab04e2ce8acecc1f69c1c495269b538788f3
requestDigest = 633acf9609bc1a3bd432902350b95a23148107c7f9dc9fac195a85e808c4ac99
```

所以 c **沒有證明原 brief 預期的「若沒 safe-mode 就會載入祖先規則」**。追加 d 把 setting-sources 選項與空值也移除，仍沒有載入可辨識的上層內容：system／tools shape 及環境訊息 hash 與 c 相同；另一個訊息 hash 的差異只是 Git 近期 commit 加入本輪首版報告，沒有增加規則內容。此差異保存在 `.tmp/rs31/checks/c-d-context.diff`，不能宣稱 c／d 的完整請求相同。

**d 沒有形成真正的載入正件，因此依追加裁定判 C。** 本輪不能確認空 setting-sources 是 c 沒載入的原因，也不能證明 safe-mode 的單獨作用。`--restricted` 等其他條件仍相同，沒有再拆解它們、改規則檔或加跑其他模型組合。缺的是可確認上層規則確實進入請求、且同一解析方法能辨識它的正件；不是再問模型它有沒有看見。

## 對歷史預演的影響與尚未證明

RS-11／12／17 所用 Claude 啟動組合，現在有同版 CLI、相同關鍵旗標的直接輸入觀察，但因正件未成立，**隔離仍未定案，不能註成已得到隔離實證**。這也不是歷史原件復原；RS-30 所列 13 次歷史 session 原件仍缺，不能把它們逐次改成已證 A，也不能把此次結果寫成 claude.ai／ChatGPT 已實測隔離。

本輪沒有確認 B，所以沒有可列為已確定受污染的歷史預演，也沒有實作修正提案。仍未證明：指定 `instructions.files` 原文（已依追加裁定採完整請求作主要證據）、c／d 的載入正件、兩種旗標各自的因果、所有檔案工具邊界、完整研究預演、只靠可攜包的盲測與兩個網頁平台能力。C 是本輪依授權判準完成的結果，不是宣稱隔離通過；不為了取得 A 擅自加跑。

## 費用與檢查

事前依 RS-30 兩次合計 US$0.00160289，估 a／b／c 約 US$0.0024，保守預留 US$0.02；三次實際合計 US$0.00179994。追加 d 事前估 US$0.001–0.005、保守預留 US$0.01，實際為 US$0.00044849。四組分別為 a US$0.00128670、b US$0.00031899、c US$0.00019425、d US$0.00044849，總計 **US$0.00224843**；這是 CLI API 等值收據，不是已核實帳單，實際帳單仍 unknown。四次各耗時 6.206／3.689／3.886／3.680 秒；沒有整場研究或其他未授權探針。

`npm run verify:research` 本輪完整通過（exit 0），原始輸出與耗時收據在 `.tmp/rs31/checks/verify-research.*`；此檢查不能當隔離證明。共用環境檢查引用 Assistant t2d 本任務代跑 PASS：revision 139，state SHA-256 `bf7e7fffc494317493b09fc732270e21fac74889465cb899cdafd282db0daaba`；沙箱自己的初次檢查因 lock 唯讀失敗，沒有冒充自己跑過 PASS。

秘密掃描沿用 RS-11 七種 pattern，只回報 path／pattern／count；掃本報告、探針、收據及原生留存副本，排除 config `homes/` 與所有 symlink，不讀憑證。掃描收據在 `.tmp/rs31/checks/secret-scan.json`。原生紀錄與 proof 全留 `.tmp/rs31/`，不提交、不推送、不手動合併。
