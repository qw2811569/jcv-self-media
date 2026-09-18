# 舊私人教練歸檔與依賴修正

完成：`台股下半年實戰-奎叔私人備課教練.html` 已由課程根目錄移到 `archive/舊教案/`。目前主 HTML 未修改；歷史回執內原 path／hash 未改寫。

## 為何保留而不刪

解析現行主頁 `archive-raw-html` 與獨立舊coach全部DOM文本，教材正文一致；獨立舊頁仍有三項差異：頁名、2026-09-15新版入口提示、後來更新過的遊戲原件SHA。因此保留完整獨立檔作歷史原件，不據此刪除。

歸檔只加強頂部歷史標籤及調整入口相對路徑，正文／樣式／互動／舊表格完整保留。對移前與移後去掉最上方aside再比較，HTML逐位元相同（`body_equal_excluding_entry_banner=true`）。新標籤直達現行完整備課，原新版MD與估值實驗室也都可解析到存在的檔案。

移前SHA：4390bafdf01e81eb86b32cda4427226201923de504f799fea8d41d17f1f533b7。
移後SHA：b90e8061d58833de99028601f5908dcc4e2057588e50f57d1e68a151bad286ba。
新版內嵌archive字串SHA：fac4460b5bc832b65242ed429412bb353945f1cdee874562929d71e021b046cb。

## 現在各命令實際做什麼

- `check-prep-sync.mjs`：讀archive舊coach，對原90分鐘產業地圖課綱；輸出明示historical，不稱9/20最新版已驗收。
- `verify-private-coach.mjs`：預設讀archive舊coach；仍檢查舊九段內容／互動，只允許頂部三個現行入口相對連結且驗檔案存在。
- `sync-pen-coach-appendix.mjs`：成為相容命令，轉接現有 `sync-current-prep-game.mjs`，不再保留第二套renderer或覆寫archive。標準無參數仍check，`--write`由真正现行同步器处理。本輪只check，未寫主頁。
- `podcast/產業地圖/verify-course-timing-sync.mjs`：合併為歷史coach驗證相容入口，轉接上述verify。原來它把150分鐘當錯誤、要求六份public頁都90分鐘，早已不適合本場；移除這個錯誤現行契約，沒有把矛盾測試偷偷改為假PASS。輸出明示不涵蓋現行public／新版備課。舊 `--private-only` 可繼續用，未知參數報錯。

## 引用範圍

完整前後命中在 `old-coach-references-before.json`／`old-coach-references-after.json`。

可執行直接依賴現只剩check-prep-sync與verify-private-coach，均新archive路徑；timing runner用import間接承接。課程使用索引由主責更新，本次掃描已無舊根入口。其他引用都在歷史驗收、產業地圖sync-review歷史記錄、或sep-dec-outlook/game-integration研究過程原件；保留其當時指涉，不改歷史證據為新路徑。

## 驗證結果

1. 移前/後正文不變、舊根檔不存在、新檔存在及三入口存在：通過。
2. `node check-prep-sync.mjs`：通過歷史90分鐘九段同步（含原兩個negative controls）。
3. `node sync-pen-coach-appendix.mjs`：成功轉接新版同步器，check通過，archive／主稿均未寫。
4. 两個調整後驗證腳本 `node --check`：通過。
5. 經相容timing入口執行原browser驗證：1440與375px無水平外溢、錨點正常、卡片/清單存檔與讀回正常、跨分頁導覽及答案展開正常、零JS錯誤。stdout `archived-coach-browser-check.json`、stderr `.log`。

本輪無部署、無commit/push。詳細source/diff/hash：`coach-archive-manifest.json`、`coach-archive.diff`；移前來源保存在 `coach-archive-baseline/`供本輪核對。
