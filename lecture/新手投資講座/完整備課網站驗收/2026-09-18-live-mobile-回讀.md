# 2026-09-19 R46 公開教材手機尺寸回讀

現行對照版本：R81（VM release `7a8ac8827deeb57ec6ec77548b631fe70821ee49ac5264326cc9820600cff725`）；下方本次執行證據仍是歷史 R46 模擬回讀，不能代替 R80 真機驗收。

執行時間：2026-09-19（六）｜本次回讀證據來源為歷史 R46 VM HTTPS 公開頁｜工具：本機 Playwright Chromium headless，要求 viewport `390×844`、`isMobile=true`、deviceScaleFactor 2。逐頁原始回讀與 SHA 收據見 [`course-mobile-20260919-r46/live-mobile-r46-reread.json`](./receipts/course-mobile-20260919-r46/live-mobile-r46-reread.json)。這是瀏覽器模擬，不是 iPhone Safari 真機，也不等於駁二 D 教室投影、跨帳號 Artifact viewer 或真人四桌彩排。

六頁均 HTTP 200，body SHA 均與 R46 manifest 相同，圖片錯誤數均為 0。`course-hub`、`arrival`、`classroom`、`after-class`、`market-observer` 的 `scrollWidth` 等於 390；`pen-market-game` 仍保留 435px 的投影版最小寬度，手機瀏覽器會需要橫向空間，故保留 WARN，不能把六頁都寫成手機完全通過。

| 公開頁 | HTTP | 要求 viewport | `scrollWidth`／`clientWidth` | 圖片／錯誤 | 結果 |
|---|---:|---:|---:|---|---|
| `course-hub.html` | 200 | 390×844 | 390／390 | 0／0 | PASS |
| `arrival.html` | 200 | 390×844 | 390／390 | 0／0 | PASS |
| `classroom.html` | 200 | 390×844 | 390／390 | 10／0 | PASS |
| `after-class.html` | 200 | 390×844 | 390／390 | 8／0 | PASS |
| `market-observer.html` | 200 | 390×844 | 390／390 | 0／0 | PASS |
| `pen-market-game.html` | 200 | 390×844 | 435／390 | 0／0 | WARN：遊戲投影版保留 435px 最小寬度 |

## 歷史回讀

本檔先前曾記錄 R32 與 R35 的手機模擬；那些版本的收據保留在 `receipts/course-mobile-20260919-r35/`，不再當作 R46 現況。iPhone Safari 真機、投影機與現場四桌彩排仍須依 [`2026-09-20 現場驗收記錄表`](./2026-09-20-現場驗收記錄表.md)填寫。
