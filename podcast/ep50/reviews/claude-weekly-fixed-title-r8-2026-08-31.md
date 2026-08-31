# Claude R8｜每週台股大小事固定主標 current review

DECISION: PASS
REVIEWER: Claude

- current HTML cover 是 `<section class="card cover-card" data-role="cover">`，`<h1 class="cover-title">每週台股大小事</h1>`；整份 HTML 沒有 `dynamic-headline`。
- `editorial.json`、`card-data.json` 與 rendered h1 三者逐字一致。
- `weekly_taiwan_watch` profile 已由錯誤的 `episode_from_ep50` 恢復為 `series`，producer 不再有 EP50 cutover；schema 描述與程式同向。
- current lib 對 EP50 load → build → render 的結果與磁碟 HTML exact equality，visual lock 回傳空陣列。
- EP50、EP999 都覆蓋固定主標接受、動態主標拒絕、exact h1／無 dynamic class；`weekly_event_review` 的動態主標仍可通過。
- 1080px 封面分成「每週台股大／小事」兩行，沒有溢出或壓到 question；240px 仍可先讀到系列名。三張內頁沒有因本輪修正位移。

Claude 另指出 `.cover-card .cover-title` 仍可能繞過當時的 selector guard。Codex 隨後補上該可達 mutation，以及 event-review exact override 的缺鍵、重複宣告與 cross-scope 專屬分支測試；成品 bytes 未因此改變。
