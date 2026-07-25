# 韭菜之聲 · 自媒體內容總入口（self-media）

> ⚠️ **local-only · 不進 git / 不上 VM**（用戶 2026-06-20）。本目錄＝奎叔自媒體**內容 + 內容規範**，用專案能力產出但不污染專案進度。找自媒體任何東西，先看這份。
> 最後更新：2026-07-09

## git/VM 三層邊界（鐵則）

| 層 | 進 git？ | 例子 |
|---|---|---|
| 能力 capability | ✅ tracked | FinMind adapters、generic renderer、cron、`docs/podcast/` 資料引擎 spec（tracking-universe/validation-spec/cron-plan） |
| 內容 content | ❌ local-only（root `.gitignore`） | 本目錄全部、podcast 圖卡、個股報告 PDF/JPG |
| 暫存 scratch | ❌ `.tmp/` | 多輪 log、render debug |

## 內容 tracks

| track | 入口 / 規範 | trigger | 產出 |
|---|---|---|---|
| **Podcast / 圖卡** | `docs/self-media/podcast/INDEX.md` + `docs/self-media/podcast/card-format-system.md`（local-only） | 「做這集圖卡 / 做最新一集 podcast」 | 逐字稿、個股解析/對帳單/族群榜圖卡、預測→開獎 ledger |
| **個股深度報告** | `docs/self-media/stock-reports/report-workflow-system.md`（local-only） | 「做一份個股深度報告 / 做成神達那種報告」 | 多頁 PDF/JPG → Notion DB「韭菜之聲·個股深度報告」 |
| 未來 track | 另定 `docs/self-media/<track>/INDEX.md` | 先定 trigger/folder/archive | — |

## 導流漏斗（QA）

頂端流量（Shorts/Threads/圖卡）→ 中端信任（Podcast）→ 底端變現黏著（深度報告 + 月考對帳 + 社群）。共用韭菜之聲視覺/語氣 DNA，資訊密度由上到下遞增。

## 資料引擎（tracked＝能力，不在本目錄但相依）

- `docs/podcast/tracking-universe.md` — 唯一權威 10 檔追蹤池（PR 才能改）
- `docs/podcast/stock-tracking-and-strategy-validation-spec.md` — 追蹤/驗證資料系統
- `docs/podcast/podcast-production-guideline.md` — redirect stub；逐字稿三段規範 canonical 在 `docs/self-media/podcast/production-guideline.md`
- cron（VM）、FinMind/TWSE adapters

## legacy paths（已 gitignore，新內容不再放這）

`docs/feigu-report/`（神達報告）· `docs/ep28-圖卡/` · `docs/ep29-圖卡/` · `docs/ep30-podcast/`

## 待整理 / 待拍板

見 `stock-reports/report-workflow-system.md §11`（資產備份、小市值門檻、復盤公開、分級鎖法、renderer 進 git、umbrella 命名）。

## 備份 remote（異地備份）

- **私人 repo**：`https://github.com/qw2811569/jcv-self-media`（PRIVATE，branch `main`）。
- 這是**獨立 repo**，與持倉看板專案完全無關；本專案 root `.gitignore` 排除 `docs/self-media/`，兩邊互不干擾。
- **內容更新後要備份**：`git -C docs/self-media add -A && git -C docs/self-media commit -m "..." && git -C docs/self-media push`。
- 用途：版控 + 異地備份 + 未來韭菜之聲 RAG/微調訓練集。
