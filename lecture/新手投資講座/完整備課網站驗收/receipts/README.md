# 一次性驗收收據封存

目前發布版本以[現行教材清單](../../current-materials-manifest.json)為準；本次已驗證的VM公開與服務回讀在[course-hub-20260919-r51](course-hub-20260919-r51/)，私人Artifact四路原生回讀在[course-artifact-sync-20260919-r51-native](course-artifact-sync-20260919-r51-native/)。內容與封存修正詳見[R52紀錄](course-podcast-transfer-20260919-r52/README.md)。

原始 `native-receipt.raw.json` 與 `lane-verify.raw.json` 保留CLI輸出位元。normalized版本另加衍生狀態、原始擷取路徑與封存相對路徑；`all_lanes_byte_equal`是重算後衍生欄位，不冒稱CLI原始宣告。四路raw檔仍逐byte驗證來源。
## 歷史收據（各輪內容只證明當時版本）

**歷史收據（2026-09-19 R35）：** `course-hub-20260919-r35/` 封存 VM R35 六條核心公開路由的 HTTP 200、bytes、SHA 逐 byte 回讀；同一發布也回讀 course／signup／host／dashboard 服務路由與招生簡章 PDF；服務路由與 PDF 的獨立收據見 [`course-hub-20260919-r35/service-http-r35-reread.json`](./course-hub-20260919-r35/service-http-r35-reread.json)。`course-artifact-sync-20260919-r40/` 是 Claude Artifact Version 54（R35 私人講稿）的四路原生回讀；目前私人稿已與本機同步。下列 R31 以前資料夾只作歷史收據。

這裡封存本輪 VM HTTPS、Claude 原生 Artifact 與逐點缺口互審的實際回讀檔，供日後重新檢查。`course-hub-20260919-r31/` 是歷史六條公開路徑的 HTTP 200、bytes、SHA 回讀；`course-artifact-sync-20260919-r31/` 是歷史 Version 49（`1789767768-3c4b`）的四路 Artifact raw/body 回讀；`course-gap-audit-20260919-r30/` 是歷史 Claude Opus 5 high 的只讀逐點缺口報告；R27／R29 資料夾保留作歷史收據。

`docs/self-media`是獨立Git repository。外層忽略此目錄不代表巢狀repository未追蹤；請在該repository內用`git ls-files`、index blob與`git log`分別核對追蹤、暫存位元及已提交歷史。暫存不等於已commit、push或CI驗證；`.tmp`也不取代這裡的正式封存。
