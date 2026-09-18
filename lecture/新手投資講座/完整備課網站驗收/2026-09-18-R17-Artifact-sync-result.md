# R17 原生 Artifact 同步 · 最終回覆（2026-09-18 20:58 台北）

## 結果：發布沒做，因為這個 session 沒有 Artifact 工具

`ToolSearch("select:Artifact,ArtifactCheck,ArtifactComments,ArtifactData")` 回 `No matching deferred tools found`。
publish 與四路 readback 全部**未嘗試**（不是「發了讀不回」）。receipt.json 對應欄位全 `null`，readbacks/ 目錄零檔。

## 本機來源（已量測）

- 路徑：`docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html`
- bytes 2,121,630 · SHA256 `19036035ab3d5bb2d51ccb61661609594214a9dab34ebc9477ba80666cf302ea` · mtime 20:41
- 對上一輪發布體（Version 37，r12 receipt）：**不相等**，多 1,168 bytes。差異兩處：header meta 縮短；課後段新增 h3「9/16 價格補件：外部目標只能當條件情境」（技嘉／勤誠 9/16 官方收盤條件橋接）。
- 所以線上 Version 37 目前比本機舊，缺那段補件。

## 四項內容檢查（對本機來源正文，去 base64／script／style）全過

1. 三層候選桌與 9/16 同窗比較：有；技嘉／勤誠標「外部情境」「不能假裝已完成」「這兩檔不是已經有四成」。「已達成」0 hit。
2. AI 與生活緒論、散熱／記憶體／CCL／ASIC／光通訊、漲缺轉財、三把尺、20方向、七檔長版卡：h2/h3 全在。
3. 前 40＋後 35＋兩次 10 分鐘休息、14:00 開始、15:35 交接、遊戲 15 分鐘、「真人計時彩排尚未執行」：全在。
4. 公開頁分流：VM 三頁（course-hub／classroom／after-class）curl 200，`speaker-cue` 0 hit，hub 標 R17，三頁 bytes 與本機 分享教材/ 相同。VM 未動。

備註：R17／R16 字串在 HTML 的命中全部在 base64 圖片內，正文 0 hit；課程版本 R17 的權威是資料使用索引與 check-current-course-sync.mjs。

## 未驗證邊界

發布本身、四路 readback、live version id 是否仍為 V37、visibility/owner 現況、手機真機、投影機、跨帳號 viewer、真人彩排。

## 下一步（需要有 Artifact 工具的 session）

在有工具的 session 重跑同一 brief：先 `read` 取 live version id，再帶 `url` publish 本機來源（不帶 title/favicon），四路回讀切 wrapper（預期前 355／後 15 bytes）比 SHA `19036035…f302ea`。發完記得六份文件的版本 pin 要同步（check-final-checklist.mjs）。

production 檔案：零修改。
