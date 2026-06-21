# 個股深度報告 · 工作流規範（self-media）

> ⚠️ **local-only · 不進 git / 不上 VM**（用戶 2026-06-20）。本檔是自媒體**內容規劃**，已 gitignore、不寫進 `docs/decisions/`。用專案能力（FinMind / tracking / render / 三方 LLM）產出，內容留本機。入口：`docs/self-media/INDEX.md`。
> 三方收斂（Codex 結構/流程 + Qwen 自媒體/受眾 + Claude 仲裁）2026-06-20。提案彙整：`.tmp/stock-report-system/proposals.md`。範例＝神達×泰谷報告。

## 0. git/VM 三層邊界（Codex 覆核 Claude solo 邊界後修正）

| 層 | 進 git / 上 VM？ | 例子 | 判準 |
|---|---|---|---|
| **能力 capability** | ✅ tracked | FinMind/TWSE adapters、generic `render-template.mjs`+slot schema、cron、tracking-universe/validation-spec | 不含單篇內容，可重複生產 |
| **內容 content** | ❌ local-only（gitignore） | 個股報告 research/JPG/PDF/Notion 紀錄、podcast 草稿圖卡、內容規範本身 | 奎叔自媒體成品與編輯規劃 |
| **暫存 scratch** | ❌ .tmp（可丟） | `.tmp/stock-report-system/`、三方 log、一次性 render debug | 不當 canonical |

- 舊 memory「repo 留 `docs/<topic>-report/`」**重新解釋**＝「留在 working tree 的 local-only 路徑方便引用」，**不是 tracked into GitHub**。新邊界優先。
- ignore 規則放 **tracked root `.gitignore`**（guardrail 不是內容；untracked `docs/.gitignore` 會被 webhook `git stash -u` 掃走 → 不穩）。
- ⚠️ **未解的資產風險（待用戶拍板）**：純 local-only 若硬碟壞/Notion 鎖＝內容歸零（Qwen 指出）。解法候選：另開**獨立私人備份 repo / 雲端備份**（非本專案 repo，不污染進度）。見 §11。

## 1. Trigger 與三方 Round

| 觸發語 | 行為 |
|---|---|
| `做一份個股深度報告` / `幫我做 <股票> 深度報告` | 啟動三方研究 + 多頁 PDF |
| `做成神達那種報告` | 套 7 頁 slot + 神達視覺 DNA |
| `把這檔存到 Notion 個股深度報告` | 產 Notion row + page body（不重研究除非要求） |
| `三方驗圖表/估值/跑版` | post-render gate，不可單一模型代打 |

| Round | Owner | 必交付 | 不能省的 gate |
|---|---|---|---|
| R1 | Claude | `research.md`：資料基準、FinMind/官方數據、催化來源、初步分級、待驗清單、報告骨架 | 每個核心數字要有 source/dataset/as_of |
| R2a | Codex | append：獨立重撈、差異表、**催化逐條附 URL**、估值三情境、口徑 challenge、圖表資料建議 | 不可只評論 Claude，要**重抓**核心數字 |
| R2b | Qwen | append：hostile thesis、競品定位、A–D 分級、誤導風險、盲點、降級理由 | 目標＝找會害讀者誤判的地方 |
| R3 | Claude | append：**canonical 分級 + canonical 估值**、頁面 slot data、風險與追蹤條件 | **必須處理 Codex/Qwen 分歧**（神達教訓：A−/B+ 與目標帶版本漂移要在此鎖定，估值只能一個 canonical，sensitivity 留附錄） |
| Render gate | 三方 | Codex `chart-audit` + Qwen `mislead-audit` + Claude `visual-audit` | 數字正確 + 視覺不誘多 + 表格不撞字才可 export |

## 2. 報告類型（Qwen：必分類，否則產能卡 + 受眾疲乏）

- **單一個股 Deep Dive**：7 頁標準版，重估值模型 + 籌碼結構。限 A/B 級或重大轉機催化。
- **雙股/多股對照 Versus**（神達 vs 泰谷）：重相對價值 + 資金排擠。**嚴禁兩邊都誇**，必須給勝出者 + 資金切換條件。
- **族群/主題 Sector**：≤5 檔，重產業鏈地圖 + 資金輪動順序，點「龍頭(穩)」+「轉機(爆)」+ 族群作帳時間節點（展會/法說）。

## 3. 七頁 slot 表（對照神達 01–07）

| 頁 | 固定 slot | 每篇換 |
|---|---|---|
| 1 封面 | 韭菜之聲 lockup、報告類型、資料基準、頁碼、非投資建議、cream/橘/ink DNA、封面圖/浮水印 | 報告名、代號、主題句、1–2 KPI、分級 chips |
| 2 結論分級 | A–D 尺、`為什麼看/為什麼不追/失效條件` 三欄、風險提醒 | 各檔分級、結論、可觀察價位/條件、該避開的誤解 |
| 3 估值方法 | 賺錢 vs 虧錢兩種尺、三情境表、目標帶「非保證」、assumption 區 | EPS/BVPS/PSR/PBR、倍數、殖利率底、里程碑假設 |
| 4 個股細看 | 營收/EPS/毛利/籌碼 KPI、催化與右側訊號 | 主標的財務數字、催化、風險、圖表資料 |
| 5 籌碼×競品 | 法人/融資券/量、同業矩陣、source tier 標示 | 競品名單、折溢價、法人方向、籌碼乾淨/擁擠 |
| 6 投機觀察 | 只給題材/虧損/轉機股；風險優先；里程碑 gate；**禁把投機帶包成價值目標** | 投機標的、PBR/PSR 帶、暴衝路徑、量產/PO/損平里程碑 |
| 7 追蹤表 | 下次檢查欄、觸發/失效條件、資料來源、Notion archive checklist、免責 | 每檔追蹤日、應重抓 dataset、watch owner、Notion 狀態 |

單一獲利股：Page 6 不硬塞投機，改 `風險與反證`；但頁碼/資料基準/追蹤表位置固定。

## 4. 估值與圖表紀律

- **估值分流**：賺錢→forward PER + TTM PER sanity + 殖利率底（forward EPS 只放基本情境，單一券商標 `單一券商假設` 不可寫成法人共識）；虧錢/題材→**禁 PER**，用 PBR/PSR + 硬里程碑（月營收/毛利/實質 PO/單月損平），目標區叫 `投機帶/題材帶`不叫合理價。兩檔不同性質→分級與估值尺視覺分開。
- **對外分級（Qwen）**：避免被當報明牌——分級配「失效條件」，免責寫成「跌破 X / 營收未達 Y → 本報告邏輯作廢」讓免責＝紀律。受眾本質是散戶非主力→**機構邏輯、散戶語言**（複雜模型轉「每賺 1 元對應多少股價」）。
- **圖表**：漲橘跌灰、**虧損 EPS 一律灰/暗不用橘**、目標帶標「需條件兌現·非保證」且不可用視覺厚度暗示到價、表格 `table-layout:fixed`+`colgroup`+窄欄 nowrap、圖內字不壓線/柱/點、股價取樣口徑寫清楚（日收/週收/週初取樣/最新收盤不混）、每圖 `chart_id` 對 `data-snapshot/`，Codex 逐點驗。
- **小市值防火牆（Qwen）**：市值 < 門檻（待拍板，建議 50 億）禁最高評級 + 強制「流動性 + 籌碼集中度」警告，避免自我實現割韭菜 + 監管風險。

## 5. 命名 / 版本 / 欄位

- `report_id = YYYY-MM-DD-<code>-<code>-<slug>`（例 `2026-06-19-3706-3339-feigu`）。
- 報告開頭固定欄位：`report_id`、`version`、`as_of_close`、`data_refreshed_at`、`source_tier`、`valuation_version`、`render_template_version`、`notion_page_id`。
- 版本：`v0 research` → `v1 triad-canonical` → `v1.1 chart-fix` → `v1.2 notion-archive`。

## 6. Notion 存檔流程

DB `韭菜之聲·個股深度報告`，data_source `c6a4fc11-727a-4577-b6b4-6aec13f33bbe`（parent 韭菜之聲IP）。
1. R3 後 freeze `research.md`/`report-slots.json`/`data-snapshot/`，鎖 `as_of_close`。
2. Render + 三方 gate 過 → export JPG/PDF 到 local `exports/`。
3. 建 row：報告名稱/標的/分級/報告類型/主題/資料基準/製作狀態/重點 + `report_id`/`version`。
4. Page body：結論/估值表/風險/追蹤表/來源摘要；API 不能可靠上傳本機圖→callout 標 local export path。
5. notion page id 回寫 `notion.md`。**Notion=發布/索引，不是數字 source of truth。**

## 7. 報告當「內容母體」+ 事後閉環（Qwen）

- **拆解矩陣**（報告不是終點）：P1 結論 → IG/Threads 3 頁輪播；P5 籌碼×競品 → podcast 15 分腳本大綱；P7 追蹤表 → 社群定時推播。
- **T+30 / T+90 回測閉環**：到期自動撈價/籌碼 → 生「個股月考對帳」，**串 podcast `stock_monthly_review`（個股月考）**。命中強化邏輯、沒命中寫復盤（誠實復盤黏著 > 神準明牌）。

## 8. 已知失誤（別再犯）

多欄表沒 fixed+colgroup 相撞 · 圖內字壓圖 · 虧損用橘色誤導 · solo 沒走三方 · Codex 脫稿/不 append（派完驗進檔）· 來源誇大（單一券商→法人）· zsh 陣列 1-indexed · **自驗看到醜版面卻合理化放過**（render 後逐頁逐表用眼睛看，醜就是醜）。

## 9. 檔案結構（新報告照這放，別再散成 docs/feigu-report/）

```
docs/self-media/stock-reports/
  INDEX.md
  report-workflow-system.md            ← 本檔
  <report_id>/                         例 2026-06-19-3706-3339-feigu/
    STATE.md  research.md  report-slots.json
    data-snapshot/  report.html
    exports/ (page-01.jpg … report.pdf)
    audits/ (chart-audit.md mislead-audit.md visual-audit.md)
    notion.md
```
- **能力**（建議 tracked，待拍板）：`scripts/content-render/render-template.mjs` + `schemas/*.json`（generic renderer，抽自 `.tmp/threads-output|feigu` 的可複用部分）。
- **local-only**：上面整個 `docs/self-media/**`、品牌私圖 `docs/self-media/assets/brand/`（slide-10/11 從 `.tmp/feigu/assets/` 移來保存）。
- **legacy path**（已 gitignore，新報告不再用）：`docs/feigu-report/`、`docs/ep28-圖卡/`、`docs/ep29-圖卡/`、`docs/ep30-podcast/`。

## 11. 待奎叔拍板

1. **資產備份（最關鍵·與「不放 git/vm」有張力）**：純 local-only 接受資產歸零風險？還是要**獨立私人備份 repo / 雲端**（非本專案 repo）保命？
2. 小市值防火牆門檻：30 億 / 50 億 / 其他？
3. 「未命中復盤」公開嗎？（公開短期掉粉、長期養鐵粉信任）。
4. 分級詞彙鎖 `A/B/C/D` 還是允許 `A−/B+`？（神達已用 A−/B+；不鎖會結論漂移，但鎖太硬少彈性）。
5. generic renderer + slot schema 進 git（能力）嗎？建議是。
6. umbrella 名 `docs/self-media/` vs `docs/creator/`？
