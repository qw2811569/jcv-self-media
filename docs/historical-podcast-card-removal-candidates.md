合計 **8 個，2.81 MB（2,812,091 bytes）**。以下是待本人確認的候選清單，本次未刪任何圖片。

# 韭菜之聲歷史圖卡移除候選

盤點範圍是 RS-58 工作樹內 Git 已追蹤的 `podcast/` 圖片，共 222 個檔案。先找全 repo 內的檔名、相對路徑和舊目錄前綴，再查 HTML、交付清單、出圖程式與各種帳本如何使用這些路徑。整組圖卡若有明確索引，也視為有引用。大小以檔案 bytes 計算，1 MB = 1,000,000 bytes。

已發布的判定採用 repo 內標為「已發佈」的紀錄。此清單以本次工作樹為準，跨 repo 和社群平台的引用未核對。刪除須由本人確認後另開票。

## 完全沒有引用

| 圖片路徑 | 大小（bytes） | 最後一次引用位置 |
| --- | ---: | --- |
| `podcast/ep29/EP29-記憶體接力.jpg` | 298,883 | 本次工作樹未找到引用 |

## 只被已發布紀錄引用

估值三把尺 Part 1 的發布狀態見系列總索引第 9 行（`c762607`）。節目總索引第 63 行也列出同一組成品。

| 圖片路徑 | 大小（bytes） | 最後一次引用位置 |
| --- | ---: | --- |
| `podcast/估值三把尺/part1-基礎-2026-06-02/估值三把尺-01-封面.jpg` | 309,651 | `podcast/估值三把尺/README.md:9` |
| `podcast/估值三把尺/part1-基礎-2026-06-02/估值三把尺-02-估值兩步.jpg` | 397,672 | `podcast/估值三把尺/README.md:9` |
| `podcast/估值三把尺/part1-基礎-2026-06-02/估值三把尺-03-本益比PE.jpg` | 311,356 | `podcast/估值三把尺/README.md:9` |
| `podcast/估值三把尺/part1-基礎-2026-06-02/估值三把尺-04-股價營收比PS.jpg` | 353,148 | `podcast/估值三把尺/README.md:9` |
| `podcast/估值三把尺/part1-基礎-2026-06-02/估值三把尺-05-股價淨值比PB.jpg` | 355,570 | `podcast/估值三把尺/README.md:9` |
| `podcast/估值三把尺/part1-基礎-2026-06-02/估值三把尺-08-驗票.jpg` | 429,130 | `podcast/估值三把尺/README.md:9` |
| `podcast/估值三把尺/part1-基礎-2026-06-02/估值三把尺-09-金句.jpg` | 356,681 | `podcast/估值三把尺/README.md:9` |

## 本次留在清單外的圖卡

- 節目總索引仍指向 EP28 至 EP31 的多組成品，以及獨立教學的「投信買盤」。總索引沒標這些圖卡的發布狀態。 `podcast/INDEX.md:49`、`podcast/INDEX.md:62`
- EP32 的三張「下週族群風向」仍是 EP34 的開獎依據。EP38、EP40、EP42 的「誰先表態」成品仍有發布帳本的檔案指紋。 `podcast/ep34/research.md:3`、`podcast/tools/verify-published-calls.mjs`
- 逐集交付清單、錄音綁定與人眼簽核還會用到各自列出的圖片。EP46「目標價」的縮圖由該系列程式點名產出，也仍在逐集簽核的掃描範圍。 `podcast/tools/check-ep-deliverables.mjs`、`podcast/tools/bind-recording.mjs`、`podcast/tools/check-visual-signoff.mjs`、`podcast/ep46/目標價/render.mjs`
- 估值三把尺 Part 1 的第六張是 EP42 製程稽核的參考圖。第七張和 Threads 原圖是存證。Part 2 的總索引仍標為審查中。 `podcast/ep42/card-process-receipt.json:71`、`podcast/估值三把尺/README.md:10`
- 來源截圖、簡報插圖、跨集仍可使用的教材及研究圖表留在原處。
