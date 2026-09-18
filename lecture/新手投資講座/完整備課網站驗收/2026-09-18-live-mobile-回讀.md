# R17 公開教材手機尺寸回讀

執行時間：2026-09-18（五）｜來源：R17 VM HTTPS 公開頁｜工具：本機 Chrome headless，`390×844`、`isMobile=true`。

六頁全部 HTTP 200，逐頁以公開網址讀取；課後頁先展開 `<details>` 並把每張圖帶入視窗，確認 lazy figure 能載入；投影頁只驗證當前可見投影片；遊戲頁以其實際 viewport 寬度驗證。

| 公開頁 | HTTP | 實際 viewport | `scrollWidth` | 圖片／錯誤 | 結果 |
|---|---:|---:|---:|---|---|
| `course-hub.html` | 200 | 390 | 390 | 0／0 | PASS |
| `arrival.html` | 200 | 390 | 390 | 0／0 | PASS |
| `classroom.html` | 200 | 390 | 390 | 11 個資源、當前可見頁 0 張／0 | PASS |
| `after-class.html` | 200 | 390 | 390 | 8／0 | PASS |
| `market-observer.html` | 200 | 390 | 390 | 0／0 | PASS |
| `pen-market-game.html` | 200 | 435 | 435 | 0／0 | PASS |

這份收據證明的是 VM 公開頁在 Chrome 手機尺寸模擬下可開、沒有橫向溢出、課後圖可逐張載入；它不等於 iPhone Safari 真機、駁二 D 教室投影或 Claude 跨帳號 viewer 已驗證。
