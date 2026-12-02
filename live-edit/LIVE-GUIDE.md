# 韭菜之聲自媒體｜正式內容地圖（LIVE-GUIDE）

這裡是本人的自媒體正式內容（個股、族群報告與圖卡）。**全部私有，不公開、沒有網址**；`publish`、`qr` 一律拒絕。可以直接改、新增、刪除、改名，每次修改由連接器自動留版，`history`／`undo` 可退回。不需要開 PR。

開工先看這頁，不要掃整個資料夾。路徑都相對於這個內容根。

## 有什麼、放哪裡

| 資料夾 | 內容 | 能重出嗎 |
|---|---|---|
| `stock-reports/2026-07-19-wafer-silicon-sector/` | 矽晶圓四雄（族群），報告＋5 張社群圖卡 | `wafer-report`、`wafer-social` |
| `stock-reports/2026-07-20-ase-3711/` | 日月光投控 3711（個股） | `ase-3711-report` |
| `stock-reports/2026-07-22-innolux-3481/` | 群創 3481（個股） | `innolux-3481-report` |
| `stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/` | 三集瑞-KY 6862（個股） | `sanjirui-6862-report` |
| `stock-reports/2026-08-10-6862-3357-power-inductor/` | 高功率電感（族群） | `power-inductor-sector-report` |
| `stock-reports/2026-09-15-wave-candidates/` | 9/15 波段候選研究筆記、估值實驗頁 | 只存檔 |
| `stock-reports/feigu/` | 神達×泰谷 PDF 與 7 張 JPG | 只存檔（沒有來源稿） |
| `stock-reports/legacy/` | 2026-04 舊稿 | 只存檔 |
| `drafts/`（自己建） | 私人備稿、還沒定案的文字 | 不重出 |

每個案子裡：

- **來源（改這裡）**：`report.html` 是報告全文；`social/post.html` 是圖卡全文。`assets/` 是報告用的圖與字型。
- **成品（build 產生，不要手改）**：`exports/page-*.png`、`exports/*.pdf`、`social/post-*.png`。
- **研究底稿**：`corpus/*.md`（產業、公司、籌碼、審查紀錄）、`corpus/dcf/*.xlsx` 或 `dcf/*.xlsx`。改底稿**不會**自動改報告，要把結論同步改進 `report.html`。
- 只存檔的 PDF／JPG 也能改名、搬移、刪除，只是沒有 build 可重出。

## 最短範例

改報告標題後重出 PDF 與逐頁圖：

1. `search` 找 `stock-reports/2026-07-20-ase-3711/report.html` 裡的舊標題。
2. `replace` 換成新標題（原文要唯一）。
3. `build` target `ase-3711-report`，回傳 12 張 `exports/page-01.png`…`page-12.png` 和 `exports/日月光投控-3711-個股完整研究.pdf`。

改圖卡文案後重出：`replace` 改 `stock-reports/2026-07-19-wafer-silicon-sector/social/post.html` 的字，`build` target `wafer-social`，回傳 `social/post-01.png`…`post-05.png`。

## build 規則

| target | 來源 | 成品 |
|---|---|---|
| `wafer-report` | 7/19 `report.html` | `exports/page-01.png`…`page-09.png`、`page-010.png`…`page-012.png`（沿用原檔名）＋`exports/矽晶圓四雄-族群完整研究.pdf` |
| `wafer-social` | 7/19 `social/post.html` | `social/post-01.png`…`post-05.png` |
| `ase-3711-report` | 7/20 `report.html` | `exports/page-01.png`…`page-12.png`＋`exports/日月光投控-3711-個股完整研究.pdf` |
| `innolux-3481-report` | 7/22 `report.html` | 同上格式＋`exports/群創-3481-個股完整研究.pdf` |
| `sanjirui-6862-report` | 8/09 `report.html` | 同上格式＋`exports/三集瑞-KY-6862-高功率電感族群完整研究.pdf` |
| `power-inductor-sector-report` | 8/10 `report.html` | 同上格式＋`exports/高功率電感-AI伺服器供電-族群完整研究.pdf` |

- **build 完開 PDF 看一眼**：向量 PDF（`wafer-report`、`sanjirui-6862-report`、`power-inductor-sector-report`）沒有逐頁比對內容，可能出現空白頁而 build 仍回成功。
- 頁數固定：報告 12 頁（`.page`），圖卡 5 張（`.card`）。增刪頁會回 `page_count_mismatch`，要請開發端改產生器。
- 失敗只回短碼。檢查沒過時舊成品不會被動到；少數在換檔途中出錯的情況，會盡量還原並回 `install_failed`／`install_rollback_failed`（後者表示沒能全部還原，請 `history` 看或找開發端）。碼：`missing_input`（來源檔不見）、`resource_missing`（圖片或字型檔找不到、壞掉，或引用了外部網址、別的資料夾）、`font_missing`、`qa_failed`（圖卡日期星期不符或文字超框；7/20、7/22、8/09、8/10 報告內文超出頁面）、`page_count_mismatch`、`page_mapping_mismatch`（PDF 的頁和稿件的頁對不上）、`render_failed`。
- 報告與圖卡只能引用同案資料夾內的圖與字型；外部網址和其他資料夾的檔一律不載入，引用了就 build 失敗。
- 案資料夾、`exports/`、`social/` 不要換成捷徑（symlink），會回 `path_outside_root`。
- 8/09、8/10 的 `report.html` 原本由開發端模板產生；正式環境直接以 `report.html` 為準，不會被模板蓋回。

## 寫法慣例

- 日期寫 `YYYY-MM-DD（星期）`，西元年寫全。圖卡 build 會檢查星期。
- 改數字前先查 `corpus/` 的出處；底稿沒有的新數字，請在 `corpus/reviews.md` 記來源。
- 報告是韭菜之聲品牌：cream／橘／墨色，1080×1527 一頁。

## 邊界

- `podcast/`、`lecture/` 不在這裡。現行 podcast 歸 P3（`jcv-podcast`），課程歸 P4（courses 內容根），不要在這裡新增節目稿或講義。
- 開發用的程式、模板、原始資料（`corpus/pipeline/`、DCF 產生器）不在正式內容裡；需要重算數字時交開發端。
- 這裡全部私有：不要把檔案路徑當網址分享，也不要把內容貼去公開站。
