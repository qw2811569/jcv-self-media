# 韭菜之聲 Podcast · 統一入口 INDEX

> 找不到 podcast 相關東西時，**先看這份**。所有規範、權威清單、各集產出、圖卡資產的單一地圖。
> 最後更新：2026-06-20

> ⚠️ **git/VM 邊界（用戶 2026-06-20）**：podcast **內容**（圖卡輸出 `ep*`、各集草稿、`card-format-system.md`、本 INDEX）＝**local-only，已 gitignore，不進 github、不上 VM**。只有**資料引擎 spec**（`tracking-universe.md` / `stock-tracking-and-strategy-validation-spec.md` / `podcast-production-guideline.md` / cron）仍 tracked＝這是「運用專案的能力」那塊。產內容用專案能力，但不污染專案進度。

## 🔑 規範與權威文件（canonical specs）

| 文件 | 管什麼 | 觸發 |
|---|---|---|
| [`podcast-production-guideline.md`](./podcast-production-guideline.md) | **節目逐字稿/音檔**製作規範：固定三段（①大盤週報 ②10檔追蹤 ③持倉動作）、tone、工作流、去 AI 規則 | 說「做最新一集 podcast / 寫本週 podcast」 |
| [`tracking-universe.md`](./tracking-universe.md) | **唯一權威 10 檔追蹤池**（label/估值法/status/下車訊號）。cron/dashboard/對帳單圖卡全讀此檔。**改動須 PR** | 增減追蹤股、做對帳單 |
| [`stock-tracking-and-strategy-validation-spec.md`](./stock-tracking-and-strategy-validation-spec.md) | 個股追蹤/驗證資料系統：週一/三/五資料交付、signal_score、回測命中率≥48% | 跑 cron / 驗策略 |
| [`stock-selection-strategy-framework.md`](./stock-selection-strategy-framework.md) | 選股邏輯框架（三策略面：產業輪動/籌碼/估值） | 選股、定 label |
| [`2026-05-29-mvp-cron-plan.md`](./2026-05-29-mvp-cron-plan.md) | cron 自動化 MVP 計畫（資料→trade-decision→draft 自動產） | 動 cron |
| [`card-format-system.md`](./card-format-system.md)（local-only，非 decision） | **圖卡（社群輪播）格式系統**：3家族+2附屬、封面規範、族群預測→開獎 loop、render pipeline | 說「做這集圖卡」 |

**層次關係**：逐字稿規範（內容）→ tracking-universe（標的池）+ validation-spec（數據）→ 圖卡格式決議（呈現）。詳見圖卡決議 §0。

## 📅 各集產出（episode outputs）

> ⚠️ **命名目前不一致**（歷史遺留，待整理）：
> - cron/逐字稿產出走 `docs/podcast/YYYY-MM-DD/`（research-notes.md / draft.md / trade-decision.md）— 見此目錄下日期資料夾。
> - 圖卡 JPG 產出散在 **docs 根**：`docs/ep28-圖卡/`、`docs/ep29-圖卡/`、`docs/ep30-podcast/`（命名混用「圖卡/podcast」）。

| 集 | 逐字稿/研究 | 圖卡輸出 | 主題 |
|---|---|---|---|
| EP28 | `docs/podcast/2026-06-*/`（對應日） | `docs/ep28-圖卡/` | 每週對帳單 + SpaceX + 金句 |
| EP29 | 同上 | `docs/ep29-圖卡/` | 技嘉個股解析 + 本週族群榜 + 停利SOP + 金句 |
| EP30 | `docs/ep30-podcast/`（draft.md/research.md/title-and-description.md） | `docs/ep30-podcast/`（圖卡 JPG 也在此） | 三集瑞個股解析 + 可轉債 |

## 🎨 圖卡 HTML 原始檔與 render 腳本

- ⚠️ 目前在 **`.tmp/threads-output/`**（ephemeral、不進 git，有遺失風險）：各格式 HTML（`tech-v2.html` 個股解析、`duizhang.html` 對帳單、`extras-v2.html` 族群榜/金句…）+ `render-*.mjs`。
- 圖卡格式決議的 pipeline 規劃把模板拆成 `templates/*.html` + 通用 `render-template.mjs`（**待建**，建議移出 .tmp 進 git）。

## 🗂️ 相關 decisions（git-tracked＝資料引擎/cron 那塊才進決策日誌）

- [`2026-06-05-podcast-cron-dashboard-honesty.md`](../decisions/2026-06-05-podcast-cron-dashboard-honesty.md) — cron dashboard 反粉飾（資料引擎，tracked）
- 圖卡格式系統 → 移到 `card-format-system.md`（local-only，**不進決策日誌**，避免污染專案進度）

## ⚠️ 待整理（findability backlog）

1. 各集圖卡輸出命名/位置不一致（`docs/ep28-圖卡` vs `docs/ep30-podcast`）→ 是否統一成 `docs/podcast/epNN-<topic>/` 或 `docs/podcast/YYYY-MM-DD/cards/`（**需用戶定，會動 git-tracked 目錄**）。
2. 圖卡 HTML 原始檔在 `.tmp/`（ephemeral）→ 建議移進 git（`docs/podcast/templates/` 或 `assets/`）。

- [奎叔口吻規範 voice-profile](voice-profile-奎叔.md) — 寫逐字稿前必讀:人設/誠實三段/比喻禁用表/每週節奏
