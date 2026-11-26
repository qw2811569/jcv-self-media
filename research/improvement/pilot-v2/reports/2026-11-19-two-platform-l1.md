# 2026-11-19 兩平台試用（L1）結果入帳

本人 11/19 做了一次兩平台人工試用：claude.ai 網頁做前半、ChatGPT 網頁接手並做完（正向），ChatGPT 網頁再從頭開始做另一條前半（反向）。這三步都收件、核過、提交進 Git，原件與父的三筆觀察都原樣保留。反向的後半本人沒有再去 claude.ai 網頁手貼，而是選「改自動跑」，由 Assistant 用 Claude Code CLI 代跑，所以那一步**不是**網頁 claude.ai 的結果，收件時明標為 CLI 代跑。結論：網頁上「claude.ai 做前半、ChatGPT 接手」和「ChatGPT 能從頭開始」這兩件事有工程證據；「claude.ai 網頁接手 ChatGPT 的進度」、平台真載入身分、本人實際操作分鐘都還沒證明。這份只是試用紀錄，不是研究採用，也沒有改任何方法或規則。

時間都是台北時間 2026-11-19；「貼回」是本人貼回的時間（Assistant 提供），「收件」是收據的本機時鐘。

| 步 | 平台 | 做什麼 | 貼回／產出 | 收件結果 | 收件時間 | commit（提交時間） | 觀察 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | claude.ai 網頁 | 正向停點（paused） | 05:15:58 | `r-066bf31be9944235b3b4023ccec654a1` received；另以 `r-21c4140f382b40dfad0a37cf74e59b49` duplicate 重收並由它匯出 | 05:17:17／05:17:39 | `6251e16`（05:18:28） | 三筆 findings 都帶帳本狀態碼與 B- 缺口代碼 |
| 2 | ChatGPT 網頁 | 正向接手（complete） | 05:43:55 | `r-7b155f3125894d7396cae1bede348484` received | 05:44:33 | `a2c0db8`（05:44:52） | 父三筆原樣保留、六筆齊；六筆都帶缺口代碼 |
| 3 | ChatGPT 網頁 | 反向停點（paused） | 05:49:27 | `r-097cc4d3a12840be964763f2b1bf964a` received | 05:49:52 | `350db0c`（05:50:04） | 三筆 findings 沒帶帳本狀態碼與 B- 缺口代碼，可追溯性比第 1 步弱 |
| 4 | **Claude Code CLI 代跑**（不是網頁） | 反向接手（complete） | 約 05:54（原文檔時間；用時約 1.5 分鐘，Assistant 估） | 見下方「退補」；最終 `r-d5ebfae3c91149169ba71c4a10d5fe80` received、`r-68b8971b85aa4aecbb6bb545ac5abd4d` duplicate（匯出用） | 06:03:17／06:03:27 | `80e4132`（06:03:58） | 父三筆原樣保留、六筆齊；新增三筆帶缺口代碼；狀態檔 `platform_identity=cli-proxy-run`、`platform=claude-code-cli` |

## 退補

- 第 1 步第一次整段貼回含本人前言，收件工具拒收（`r-88c39d6879d14165a413b6034b709a3b`，`invalid_json_or_structure`）；改只抽出唯一 JSON 後收件。原件與收據都保留。
- 第 4 步第一次收件 `r-ef62e374de0a416088996e408fdc4e62`（05:54）停在 `needs_supplement`（`platform_unknown_without_supplement`）：收件工具當時只認 claude.ai／ChatGPT，CLI 代跑不能誠實標成 claude.ai，所以沒提交。本票擴充收件補述，新增 `claude-code-cli`／`codex-cli` 兩個值，重收後才提交（見上表）。重收的 `received_at` 是 06:03，不是 CLI 產出時間。
- 全域設定限制：第 4 步當時的 CLI 呼叫是 `--tools "" --strict-mcp-config` 加乾淨暫存目錄，沒加 `--setting-sources ""`，全域 CLAUDE.md 可能有載入。本票後來實測加了 `--setting-sources ""` 才看不到 CLAUDE.md／output style，所以第 4 步的結果要帶這個但書。

## 本人操作分鐘：unknown

沒有本人主動操作時間的紀錄。只有上界：本人說試用在 05:14–05:53，整段 39 分鐘，裡面包含等 Assistant 收件與提交、開新聊天、貼回的等待，不是主動分鐘。貼回時間差：第 1 步到第 2 步 27 分 57 秒（含等第 1 步提交與換到 ChatGPT）、第 2 步到第 3 步 5 分 32 秒。操作卡的 75 分鐘是估計，不是這次實測。

## L1 已證明什麼

- 網頁 claude.ai 做完前半停點，Assistant 收件、提交狀態後，網頁 ChatGPT 只拿同版 `pilot.md` 加兩個狀態檔就接手做完，沒有補背景：收件工具核過同版、同 run、同方向、父三筆 findings 原樣保留、六筆齊、下一步為 null；兩次回答的 `human_interventions` 都是空陣列（這是模型自述，不是獨立紀錄）。
- 網頁 ChatGPT 能從頭開始，交出合規的反向停點 checkpoint。
- 同版附件、四段原文 prompt、收件／匯出／提交流程在真平台回件上跑通；收件拒收與退補的路徑也真實出現過兩次（第 1、4 步）。

## 未證明什麼

- 網頁 claude.ai 接手 ChatGPT 的進度：反向接手只有 CLI 代跑，沒有網頁實測。
- 平台真載入身分：四份 checkpoint 的 `platform`、`model_display` 全是 `unknown`，平台身分只靠本人告知；模型回報讀了附件仍是自述。
- 本人實際操作分鐘、搬運成本、閱讀量減半、token／費用節省：都沒有紀錄。
- 研究內容品質與正式採用：`candidate_count=0`、`research_adoption=false`；缺官方原件與正式預測登錄的限制原樣保留。
- 兩個平台之間缺口代碼帶得不一致（第 3 步沒帶）是單次觀察，不能推論成平台差異。

## 自動重跑工具（本票新增）

之後 Assistant 一條命令重跑四步，不再找本人手貼，用法與限制見 [AUTORUN.md](../AUTORUN.md)。本票實跑與乾跑的範圍：

| 項目 | 結果 |
| --- | --- |
| Claude 側步驟 1（正向停點）真跑 | `claude -p`，16.3 秒，收件 received（`r-3d4bbb1ae61449408bc83bd6bea7ac95`），3/3 帶缺口代碼；commit `17560e0`，checkpoint `ckpt-RS41A-claude-to-chatgpt-a01-a03` |
| Claude 側步驟 4（反向接手）真跑，父＝第 3 步 `06e80dd0-099a-495c-949e-f3baa99668f3` | 29.9 秒，收件 received（`r-52292f48f1924e04a1561755c04851b5`），父三筆原樣保留、六筆齊，0/6 帶缺口代碼（同一個父，11/19 手動 CLI 那次是 3/6，所以缺口代碼數單次不穩）；commit `eb16e51`，checkpoint `rs41b-jcv-pilot-a-claude-complete-01` |
| Codex 側（步驟 2、3） | 只乾跑（印出將執行的命令），**沒有真跑**；本週額度剩約 6%，預計 11/24 03:12 重置後再真跑 |
| 四步一次跑完 | 沒有做：Codex 側沒真跑，所以只分兩段各跑 Claude 側一步（共 2 次真跑）；四步串接與父狀態傳遞由假 CLI 的工程測試驗過，不是真模型 |

這兩段 CLI 代跑的狀態檔提交在本分支，全部標 `platform_identity=cli-proxy-run`，是工程流程證據，不是網頁版結果，也不是研究採用。
