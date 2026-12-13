# 研究層維護：要跑什麼、吃多少、Mac mini 行不行

盤點日 2026-11-25（星期三）。數字是在開發機（12 vCPU、Python 3.12、Node 24）實量的整個程序樹峰值；機器忙的時候量，秒數偏保守。Mac mini（M4／16 GB）沒有實跑過，只做過模擬，見最後一節。

研究主線以 `main` 為準，換機直接完整 clone 預設分支，不必切到 `research/entry-20261112`。舊研究分支保留供驗證來源。Git 之外的開發設定與收件備份，見[資料封存索引](data-archive/2026-11-22.md)；要找研究入口，從 [INDEX](../INDEX.md) 開始。

## 現在沒有任何排程

本 repo 沒有 timer、cron、launchd，也沒有部署腳本。GitHub CI 在 PR 或手動觸發時跑，`main` 收到推送時另驗預測登記；所有工作都用 Mac 上的 Linux 虛擬機 `jcv-mac-ci-jcv-self-media`。中繼程式（`research/relay/`）要不要每天自動跑，等本人核准另案。

正式機的唯讀檢查 [`scripts/prod-check/prod_check.py`](../scripts/prod-check/prod_check.py) 由 jcv-ops 的 `ha-pending` 每小時呼叫，安裝在 `/Volumes/JCV-Projects/runtime/jcv-self-media/prod-check/<sha>/`，同層的 `current` 指向該版本。

## 平常要跑的

| 什麼時候 | 指令 | 時間 | 記憶體峰值 | 16 GB |
| --- | --- | ---: | ---: | --- |
| 改完任何東西、交件前 | `npm run verify:research` | 3 分 15 秒 | 365 MB | 可以 |
| 同上 | `npm test` | 19 秒 | 1.1 GB | 可以 |
| 同上 | `npm run check:biaotai-round6` | 3 秒 | 174 MB | 可以 |
| 動到瀏覽器相關 | `npm run test:browser`（先 `npm run install:browsers`） | 7 秒 | 283 MB | 可以 |
| 只改中繼 | `npm run test:research-relay` | 27 秒 | 113 MB | 可以 |
| 只改交 P4 的檢查 | `npm run test:p4-handoff-gate` | 8 秒 | 104 MB | 可以 |
| 研究報告交件 | `npm run verify:research -- report <corpus> --body 報告.md --scope 對照.json` | 同第一列 | 365 MB | 可以 |
| 收聊天端回件 | `intake.py`、`frames.py`、`verification.py`（見 [INTAKE](../research/improvement/portable/INTAKE.md)、[FRAMES](../research/improvement/portable/FRAMES.md)、[VERIFICATION](../research/improvement/portable/VERIFICATION.md)） | 數秒 | 約 100 MB | 可以 |
| 中繼跑一輪（只開 Claude、ChatGPT） | `python3 research/relay/relay.py run …`（見[操作卡](../research/relay/README.md)） | 每家約半分鐘到數分鐘 | 程式本身約 100 MB，每支官方 CLI 約 0.5～1 GB（開發機上現有程序的大小，沒有單獨量） | 可以，一次一輪 |
| 中繼判到期題 | `python3 research/relay/relay.py resolve --finmind-env-file ~/.config/jcv-self-media/finmind.env`（0600 憑證檔，鍵名 `FINMIND_TOKEN`） | 數秒 | 約 100 MB | 可以 |

第一次裝：Node 22 以上、Python 3.9～3.14（CI 與開發機用 3.12）、Git；`npm ci`。完整 clone（`.git` 約 520 MB、`node_modules` 約 22 MB），不要用 shallow，檢查要讀完整歷史與 `portable-src/*` tags。

## 太重或不該在 Mac mini 跑的

| 項目 | 為什麼 |
| --- | --- |
| 本機 Gemma（中繼的 `gemma4-64k`） | 一次要 17～18 GB，16 GB 會把整台吃滿。不要安裝模型；服務不在，中繼會自動略過，其他家照跑。要徹底關就把 `research/relay/config.json` 的 `gemma` 設 `enabled: false`。 |
| 完整個股／族群研究（PLAYBOOK） | 不是維護；要多份財報、模型重建、兩位獨立審查，會同時開好幾個 AI 程序。 |
| YouTube 音訊轉錄（`research/scripts/research/yt/`，faster-whisper large-v3，CPU） | 沒量過；長檔會長時間吃滿 CPU。要跑就一次一支、沒有別的工作時。 |
| 同時跑好幾套 `npm test` | 一套就 1.1 GB、19 支程序；兩套以上加上編輯器與 AI 程序會開始搶記憶體。一次一套。 |
| 模型重建（`rebuild_research_artifacts.py`） | 只認 CPython 3.9.6＋macOS arm64，見 [REPRODUCIBILITY](../research/REPRODUCIBILITY.md)；Mac mini 的平台對，但沒在那台驗過。 |

## 換機器要改的路徑

預設值都指向開發機，別的機器用這些參數或環境變數，不用改程式。

| 用途 | 怎麼指 |
| --- | --- |
| P4（jcv-courses）checkout | `RS_P4_REPO`（`check_p4_handoff.py`、`p4_diagnostic.py`）；中繼用 `relay.py pin-map --p4-repo` |
| P4 執行期資料 | `RS_P4_RUNTIME`（`p4_diagnostic.py`） |
| P1（持倉看板）checkout | 中繼用 `export-research --p1-repo`；測試用 `RELAY_P1_REPO` |
| P3 資料包 | 測試用 `RELAY_PACKET_GLOB`；跑輪用 `run --packet` |
| 合併 PR | 依[合併流程](../MERGING.md)更新分支、確認 CI，再用 squash 合併 |

沒有這些 repo 也能跑 `verify:research`：要用到真 P1／P3／P4 的測試會自己跳過。

## 不要刪

- 遠端分支 `research/entry-20261112` 保留供歷史回放；`portable-src/*` tags 保留供製包、收件和 `verify:research` 驗證固定來源。新可攜包的祖先檢查以 `origin/main` 為準。
- 仍在別處引用的 `.tmp/` 原件（收件區、試點原件）不在 Git 裡，換機器前要另外備份。

## Mac mini 還沒證明的事

- 已模擬：暫存目錄在 symlink 底下（macOS 預設）、空的家目錄、沒有 Git 身分、美西時區、資料夾名含空白與中文、時鐘往後 400 天，全套檢查都過。
- 沒證明：在真的 macOS 上跑、macOS 內建的 Python 3.9（只做過語法檢查）、官方 CLI 在那台登入。第一次搬過去請先跑 `npm ci && npm test && npm run verify:research`，把最後十行存下來。
