# 兩平台試用自動重跑操作卡（RS-41）

> RS-57 的網站交接候選見 [Google Drive 收件匣操作卡](web-inbox/README.md)。本頁供歷史 CLI 工程回放。

之後重複測試不再找本人手貼：Assistant 一條命令，用本機官方 CLI 把[四步試用](TWO-PLATFORM.md)重跑一遍，每步收件、匯出、提交到一條新的本機分支。CLI 代跑不是網頁版，結果全部標 `cli-proxy-run`，只能當工程與流程證據，不能當 claude.ai／ChatGPT 平台真載入或本人操作的證據。不用程式操作 claude.ai／chatgpt.com 網頁（兩家條款不允許），只用官方 CLI。

## 一條命令

在含研究層的 `main` checkout 根目錄執行，`claude`、`codex` 須已登入。已發布的 `jcv-pilot-a 0.1.0` 仍用舊研究分支驗證來源；只抓 `main` 和 tag 不夠，CLI 重跑與 checkpoint 收件都需要下列舊 ref。新 pilot 製包則用 `origin/main`。

```bash
if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
  git fetch --unshallow origin
fi
git fetch --no-tags origin refs/heads/research/entry-20261112:refs/remotes/origin/research/entry-20261112
git fetch --no-tags origin refs/tags/portable-src/pilot-a-0.1.0-candidate:refs/tags/portable-src/pilot-a-0.1.0-candidate
python3 research/improvement/portable/pilot_projection.py verify --output research/improvement/pilot-v2/releases/0.1.0-candidate
```

```bash
python3 research/improvement/portable/pilot_autorun.py --dry-run     # 先看將執行的命令，不呼叫任何 CLI、不寫檔
python3 research/improvement/portable/pilot_autorun.py --tag 重跑代號  # 真跑四步
```

| 參數 | 用途 |
| --- | --- |
| `--steps 1,2` | 只跑指定步驟。步驟 2、4 要前一步已提交的狀態檔當附件 |
| `--parent ID --base 分支` | 跑第 2／4 步而對應的第 1／3 步未在本次執行時，指定已提交的父 checkpoint_id，並以含它的分支或 commit 當基準 |
| `--branch 名稱` | 結果分支，必須是新的；預設 `pilot-autorun/<代號>` |
| `--claude-model`／`--codex-model` | 預設 `opus`／codex 預設 |
| `--timeout 秒` | 每步 CLI 上限，預設 900 |

## 每步做什麼

1. 在拋棄式 git worktree（`.tmp/autorun/<代號>`，新分支）內工作，主 checkout 的分支與工作樹不動，也不 push。
2. 附件與網頁版相同：步驟 1、3 只附 `releases/0.1.0-candidate/payload/pilot.md`；步驟 2、4 另加前一步已提交的 `checkpoint.json`、`state-receipt.json`。CLI 沒有上傳功能，所以逐檔內嵌在 prompt 裡。
3. 程式從重跑分支的基準 commit 逐字讀取 [TWO-PLATFORM.md](TWO-PLATFORM.md) 四段「整段貼」原文。後面的「自動重跑附註（非原文）」標示重跑代號和當步要交的方向、狀態。停點用新的 run_id 和 checkpoint_id。接手沿用父存檔的 run_id，另建 checkpoint_id，並確認唯一的 JSON 區塊交的是讀完六筆的 `complete` 存檔。
4. Claude 側：`claude -p --model opus --tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands --no-session-persistence`，空的暫存工作目錄，固定 system prompt（唯讀、不上網、只輸出一個 JSON 區塊）。OpenAI 側：`codex exec --sandbox read-only --ephemeral --ignore-user-config --ignore-rules --skip-git-repo-check -c web_search="disabled"`，一樣空暫存目錄，固定指示放在 prompt 開頭（codex 沒有 system prompt 參數）。
5. 回答原樣交 [`intake.py` 的收件流程](../portable/INTAKE.md)。自動重跑只收 checkpoint，若回件是一般研究回饋，留 `checkpoint_schema_required` 收據及私密原件，候選筆數為零。方向檢查把 `claude-code-cli` 算在 Claude 側，`codex-cli` 算在 OpenAI 側。收據和匯出的狀態檔保留 CLI 平台值，並標 `platform_identity=cli-proxy-run`。例如回件的方向是 `claude-to-chatgpt`，Claude 側交 `complete` 或 OpenAI 側交 `paused` 都會拒收為 `conflict`。
6. 收到才 `export-state`，只提交該步的 `handoffs/<checkpoint_id>/` 兩個檔；下一步用這份已提交狀態當父。

## 結果怎麼看

結尾印一張表，再印一行 JSON。

```
步驟 | 平台 | 秒數 | 收件 | 結果 | 缺口代碼 | commit
1 正向停點 | claude-code-cli | 16.3 | received | committed | 3/3 | ff7c344e
```

- 結束碼 0 代表所選步驟全數收件並提交。CLI 執行失敗、收件被拒或回件不符當步要求時回 2，原因見結果表最後一列。命令列無法解析（例如 `--timeout` 填文字）也回 2，這時 stderr 有錯誤，沒有結果表。基準、工作樹或本機讀寫錯誤（例如 Git 提交失敗）造成流程中止時回 1，原因記在 stderr。
- 「收件」欄是 `received`／`duplicate`、且「結果」欄是 `committed` 才算這一步過。`step_contract_mismatch:…` 是回件合規也收下了，但不是這一步該交的（例如第 2 步該交正向 complete 卻交了反向 paused、接手引用的父不是附件指定的那一份、全新停點重用了前面步驟的 run_id）：不匯出、不提交，原件留在私密收件區。`engine_error:…` 是 CLI 沒跑成功（額度、登入、逾時，只記結束碼，不貼輸出）；收件欄顯示 `needs_supplement`／`conflict`／`quarantined` 時，下一行「檢查代碼」就是原因，常見的 `invalid_json_or_structure` 是回答沒有唯一一個可解析 JSON、`checkpoint_parent_findings_changed` 是接手時改了父的觀察、`checkpoint_direction_platform_conflict` 是平台與方向不符。
- 「缺口代碼」是 findings 中 `limitation` 含 `B-…` 的筆數／總筆數。要驗收代碼格式，還要回讀提交的 `checkpoint.json`，確認每筆新缺件開頭的代碼來自同版附件，且 `affected_claims` 包含該筆陳述 ID。承接舊存檔的更正保存在整段收件原文，表內只計 JSON 的 findings。
- 收據在 worktree 的 `.tmp/feedback-intake/<收據>/`（私密，不開原件、不貼 PR）。被拒或隔離時原件仍保留。
- 要留結果：照一般流程 push／開 PR 該分支；不要：`git worktree remove --force <工作樹路徑>` 加 `git branch -D <分支>`。還沒有任何來件就失敗時，程式自己拆掉空 worktree 與分支；已有收據或提交就保留工作樹並印出路徑，原件與失敗證據不會被清掉。

## 提示詞版本

2026-11-19（星期四）的 RS-49 把操作卡升到 v2.1。四段原文都要求新寫的 `limitation` 以 `pilot.md` 的缺口代碼開頭。若父存檔有缺碼，接手在有起訖標記的唯一 checkpoint JSON 區塊前另記更正，原 findings 照原樣帶下去。真跑時用包含 v2.1 操作卡的 commit 當基準。乾跑的指紋取自目前工作樹，用 `--base` 指向其他版本時，要核對該基準的操作卡。附件仍用 `jcv-pilot-a 0.1.0-candidate`。

## RS-44 frames 的 F5 報告項

RS-49 起，Assistant 在接手結果報告核對 `limitation` 開頭的代碼。逐筆用同版附件的 `blindspots[].id` 和 `affected_claims` 核對陳述 ID。報告列出合規筆數／總筆數，並以 checkpoint ID、claim ID 記下缺碼、開頭格式不符或代碼無法對應的筆。父存檔若原本缺碼，另外引用接手收件原文的更正紀錄，保留舊筆本身的缺碼記錄。

F5 暫由 Assistant 在報告核對。[現行 G3](../portable/FRAMES.md) 會檢查已引用的缺口代碼，缺碼筆可照常收件。如果收件把同一條規則套在子存檔的所有 findings，舊父缺碼會連帶擋住接手。保留原文與更正，讓舊存檔能原樣接續，也省去本人回網頁重貼一輪。歷史對照可用 `1119b` 的反向停點 `93e58c8`，三筆都缺碼。代碼對應只確認能追到附件中的缺件，原件核實仍走 RS-40。

## 什麼時候才需要本人回網頁版人工測

CLI 代跑證明的是「收件 gate、父狀態保留、方向檢查、同一份附件與 prompt 在官方 CLI 下能跑完」，下面這些它證明不了，要請本人照 [TWO-PLATFORM.md](TWO-PLATFORM.md) 開網頁測：

- 要證平台真的載入附件、真的是 claude.ai／ChatGPT 與哪個模型（`platform`、`model_display` 到目前都只有 `unknown` 自述）。
- claude.ai 網頁接手 ChatGPT 網頁的進度（反向接手目前只有 CLI 代跑，沒有網頁實測）。
- 平台改版：附件規則、記憶／搜尋開關、額度或上限變了；或換包版本（`pilot.md` 指紋變）後第一次。
- 要量本人真實操作分鐘與搬運成本（CLI 的秒數不是本人時間）。
- 任何要對外宣稱「兩平台可用」之前。

## 限制（誠實清單）

- 隔離是實測過的最低限度：探針回報 `--setting-sources ""` 後看不到 CLAUDE.md、caveman、output style；但 Claude Code 仍把帳號的 `userEmail` 區塊放進 context（只送給同一個 Anthropic 帳號，不是外部服務）。11/19 手動第 4 步當時沒加 `--setting-sources ""`，全域 CLAUDE.md 可能有載入，那份結果要帶這個但書。
- CLI 側多了一份固定 system prompt（要求唯一 JSON 區塊），網頁版沒有；不能說條件完全相同。
- `1119a` 真跑時，Codex 第 2 步回傳了 `claude-to-chatgpt` 的 `paused`，且重用了第 1 步的 checkpoint_id，所以收件依正向停點規則拒絕了 OpenAI 側。遇到 `checkpoint_direction_platform_conflict` 時，平台、方向和狀態要一起核對。
- 時間：收據的 `received_at` 是本機收件時鐘，不是 CLI 產出時間。
- `candidate_count=0`、`research_adoption=false`、`pr_eligible=false` 全部不變；不改 PLAYBOOK、方法卡、rubric、skill 或已發布包。

## 為什麼改了收件程式也不會讓舊包驗不過

`pilot_projection.py` 原本要求工作樹的 builder 與發包時的來源 commit 逐 byte 相同，才能重建驗證。收件端新增 CLI 平台值後兩者必然不同，驗證會變成 `builder_source_version_mismatch`，所有收件都停擺。現在：新建包的 gate 不放寬；驗證已發佈的包時，若工作樹 builder 已前進，改從來源 commit 取固定版 builder 重建（`build.verify_delivery` 載入歷史 builder 的同一作法，只讀 Git 普通檔案並先過來源 tag／主線 gate），仍逐檔比對。
