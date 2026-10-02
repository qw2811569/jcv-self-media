# R35 VM 公開發布收據

這一輪把本機 R35 之後真正變動的公開內容發布到 VM：

- `分享教材/course-hub.html`
- `分享教材/after-class.html`
- `新手投資講座-招生簡章-2026-09-20.pdf`
- 課程、報名、講師、持倉看板四個公開服務頁

發布方式是複製現行 release、替換宣告檔案、逐檔 SHA-256 驗證，再原子切換 `current`。舊版 release 保留，回復只需把 `current` 指回 `baseline_release`。

`remote-publish.json` 是 SSH 發布後的實際回執；`https-readback.json` 是發布後從公開 HTTPS 路由逐頁回讀的結果。這些收據只證明 VM 公開包，不代表 Claude 私人 Artifact 或駁二現場驗收。
