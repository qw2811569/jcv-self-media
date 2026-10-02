# 9/20 課程 R29：採用 Claude R28 兩條具體修正後同步 Artifact

請用 Claude Opus 5、high effort，直接執行，不要只回計畫。

R28 Claude 已逐段審查 `full-90min-runbook`，指出兩個需修正的內容：
1. 標題不可把 95 分鐘經過（75分鐘講授＋兩次10分鐘休息）叫「完整90分鐘」；目前已改成「完整上半場講師逐字備課：75分鐘講授＋兩次休息」。
2. PB／PS 需要可直接念的公司、日期、算式；目前已補凱基金 2026-09-15（二）25.28×1.59＝40.20 對38.15約+5%，及台燿 H1 營收243.55億元／299,460,093股＝每股營收81.33、PS 5倍條件價約407且明講不是目標價。
AI段也補了 CCL（銅箔基板）與高速訊號損耗的白話橋接。

請讀目前本機來源確認上述修正存在；不要修改任何本機檔案。將目前完整 HTML 原樣發布到同一個既有 Artifact：
- long https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a
- short https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm
- id 145917dc-6c65-412d-a76b-b6b77d9a988a
上一版 Version 47 / 1789765082-e2d5。

不要建立新 Artifact，不要改 sharing、title、icon、capabilities、contract。

必做：
1. 先原生 read 既有 Artifact，確認 private / owned by you 與 Version 47。
2. publish/update 一次本機來源 `/Users/chenkuichen/app/test/docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html`。
3. 四路 readback：長／短 × path=index.html／無 path；無 path 若工具不接受 out_dir，依實際工具限制做純讀並先另存上一個 lane，不能假裝四路是同一份。
4. 去 wrapper 後逐 byte 比對來源；寫：
`.tmp/course-artifact-sync-20260919-r29/native-receipt.json`
`.tmp/course-artifact-sync-20260919-r29/native-final-reply.md`
`.tmp/course-artifact-sync-20260919-r29/lane-verify.json`
並保留四路 body 檔。
5. 回報新版本、version id、來源 bytes/SHA、各路 bytes/SHA、逐 byte equal，以及仍未驗的真人彩排、駁二投影、iPhone Safari、跨帳號 viewer。不要把它們寫成已完成。
