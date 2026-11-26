# 韭菜之聲 · 研究與歷史自媒體內容入口

> **研究從 `main` 的 [RESEARCH.md](RESEARCH.md) 開始。** `qw2811569/jcv-self-media` 是個股／族群研究的唯一正本，新研究沿用 [PLAYBOOK](research/PLAYBOOK.md) 與既有驗證器。`research/entry-20261112` 保留供來源驗證，不再作為新任務的基底。
> `podcast/`、`lecture/` 是搬到 P3／P4 前的歷史內容，停止更新；新節目與課程分別在 `jcv-podcast`、`jcv-courses` 維護。下方自媒體製作規範與路徑保留供歷史追溯，現行研究與引用邊界以 [RESEARCH.md](RESEARCH.md) 為準。本次只寫說明，不搬、不刪資料。

換機或跑檢查見[維護頁](docs/maintenance.md)；不在 Git 裡的開發設定與收件備份見[資料封存索引](docs/data-archive/2026-11-22.md)。

## git/VM 三層邊界（鐵則）

| 層                  | 進哪個 git？                       | 例子                                                        |
| ------------------- | ---------------------------------- | ----------------------------------------------------------- |
| 內容生產 capability | ✅ 本 private repo                  | `research/PLAYBOOK.md`、research gates、podcast tools        |
| 內容 content        | ✅ 本 private repo；❌ 持倉看板 repo | podcast 圖卡、逐字稿、個股研究 corpus、報告 PDF/JPG          |
| 暫存 scratch        | ❌ 不進 git                         | 多輪 log、render debug                                       |

## 內容 tracks

| track                     | 入口 / 規範                                                        | trigger                                      | 產出                                                            |
| ------------------------- | ------------------------------------------------------------------ | -------------------------------------------- | --------------------------------------------------------------- |
| **歷史 Podcast / 圖卡（停止更新）** | [`podcast/INDEX.md`](podcast/INDEX.md)                     | 僅供追溯；新製作改到 P3 `jcv-podcast`      | 舊逐字稿、圖卡與 ledger                                       |
| **產業／個股完整研究**    | [`research/PLAYBOOK.md`](research/PLAYBOOK.md)                      | 「完整了解 X / 分析 XX 族群或個股 / 深度研究 X」 | `stock-reports/<report-id>/corpus/`＋可稽核 gate evidence        |
| **個股深度報告**          | `stock-reports/report-workflow-system.md`                           | 「做一份個股深度報告 / 做成神達那種報告」    | 多頁 PDF/JPG → Notion DB「韭菜之聲·個股深度報告」               |
| 未來 track                | 另定 `<track>/INDEX.md`                                             | 先定 trigger/folder/archive                   | —                                                               |

## 已完成的個股／族群完整研究

| 報告 | 標的 | 狀態 |
| --- | --- | --- |
| [`stock-reports/2026-07-19-wafer-silicon-sector/`](stock-reports/2026-07-19-wafer-silicon-sector/) | 矽晶圓四檔 | 首戰，v1.2 schema 之前 |
| [`stock-reports/2026-07-20-ase-3711/`](stock-reports/2026-07-20-ase-3711/) | 日月光投控 3711 | 已歸檔 |
| [`stock-reports/2026-07-22-innolux-3481/`](stock-reports/2026-07-22-innolux-3481/) | 群創 3481 | 已歸檔 |
| [`stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/`](stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/corpus/INDEX.md) | 三集瑞-KY 6862 · 高功率電感／AI 伺服器供電族群 | 已歸檔 · **ACCEPTED-PARTIAL**（兩位獨立 reviewer 到齊、open P0/P1＝0；8 格資料缺口為公司未揭露或申報期未到） |
| [`stock-reports/2026-08-10-6862-3357-power-inductor/`](stock-reports/2026-08-10-6862-3357-power-inductor/report.html) | 高功率電感／AI 伺服器供電 · **族群／主題 Sector**（核心 4 檔＋代理 1） | 已歸檔 · 12 頁 · 四檔各一本 DCF、各一個籌碼判定、四件套 11/12 格（[peer-deep-dive.md](stock-reports/2026-08-10-6862-3357-power-inductor/peer-deep-dive.md)）；估值與 ledger 與上一列共用，不另建 corpus |
| [`stock-reports/2026-09-15-wave-candidates/`](stock-reports/2026-09-15-wave-candidates/corpus/INDEX.md) | 波段候選、全市場篩選與追加模型 | 已收錄於 `main` 的歷史研究；資料待重驗，不新增全案 PASS。[來源盤點與恢復方式](stock-reports/2026-09-15-wave-candidates/corpus/admission/README.md)、[收錄驗證範圍](stock-reports/2026-09-15-wave-candidates/corpus/admission/validation.md) |

## 導流漏斗（QA）

頂端流量（Shorts/Threads/圖卡）→ 中端信任（Podcast）→ 底端變現黏著（深度報告 + 月考對帳 + 社群）。共用韭菜之聲視覺/語氣 DNA，資訊密度由上到下遞增。

## 資料引擎（跨 repo 相依）

- [`portfolio-dashboard:docs/podcast/tracking-universe.md`](https://github.com/qw2811569/portfolio-dashboard/blob/main/docs/podcast/tracking-universe.md) — 唯一權威追蹤池（PR 才能改）
- [`portfolio-dashboard:docs/podcast/stock-tracking-and-strategy-validation-spec.md`](https://github.com/qw2811569/portfolio-dashboard/blob/main/docs/podcast/stock-tracking-and-strategy-validation-spec.md) — 追蹤／驗證資料系統
- [`podcast/production-guideline.md`](podcast/production-guideline.md) — 本 repo 的逐字稿三段規範 canonical
- cron（VM）、FinMind/TWSE adapters 留在 `portfolio-dashboard`；本 repo 只消費其產出

## legacy paths（`portfolio-dashboard` 已 gitignore，新內容不再放這）

`docs/feigu-report/`（神達報告）· `docs/ep28-圖卡/` · `docs/ep29-圖卡/` · `docs/ep30-podcast/`

## 待整理 / 待拍板

見 `stock-reports/report-workflow-system.md §11`（小市值門檻、復盤公開、分級鎖法、renderer 進 git、umbrella 命名）。

## 備份 remote（異地備份）

- **私人 repo**：`https://github.com/qw2811569/jcv-self-media`（PRIVATE，branch `main`）。
- 這是**獨立 repo**；持倉看板 root `.gitignore` 排除它的巢狀 checkout，兩邊互不混 stage。
- **內容更新後要備份**：逐檔 `git add <path>`、commit、push；禁止在任何 repo root 跑 `git add -A`／`git add .`。
- 用途：版控 + 異地備份 + 未來韭菜之聲 RAG/微調訓練集。
