# 每週三產業規劃網頁｜2026-09-25(Fri) 現行發布收據

- 網址：<https://34-80-207-76.sslip.io/podcast-cron/industry-map/weekly-plan.html>，沿用產業地圖既有 Basic auth。
- 現行內容：主持人備課提案；9/18 全市場評分的優先研究席為 CCL／聯茂、ODM／緯創、光通訊／光聖，條件席另列南亞與華邦電，ABF 為資金轉強但未入席。W04–W17 是以 CCL 為暫定主線的逐週問題，不是已採用的買進結論；2027 Q1 尚待年底重選。
- W04 閘門：`data/q4-2026-opportunities.json` 仍為 `provisional` 且 `recheck.result_path=null`。2026-09-29(Tue) 盤後先重算；2026-09-30(Wed) 盤後錄音前補當日行情與上市外資。解除封鎖須有當週日期、主線順位與獨立審稿 PASS；EP57 實錄未核對時，brief 明禁引用草稿數字。`build-cowork-brief.mjs` 現在會阻止未重算的 W04 凍結。
- Claude 三輪審稿：[第一輪](./weekly-plan-claude-round1-20260925.md)、[第二輪](./weekly-plan-claude-round2-20260925.md)、[第三輪](./weekly-plan-claude-round3-20260925.md)保留原文；第三輪提出的 B1（週三盤後錄音）與 B2（緯創轉機仍屬展望）已修回季度 JSON、roadmap 與生成頁。後續 F1／F2／F3／F5／F6／F7／F8 已補；EP58 staged 稿未修改。
- VM release：`/var/www/podcast-dashboard/industry-map-73addfefd5fde07d98030c7af92f390bbf336a901d4b39877a811c3330adeebb`。本機與 VM 的 `weekly-plan.html` SHA-256 同為 `73addfefd5fde07d98030c7af92f390bbf336a901d4b39877a811c3330adeebb`，symlink 已原子切換。無憑證 HTTPS 讀取為 HTTP 401，符合既有登入保護；尚未以登入憑證實看遠端畫面。
- 本機驗證：`build-weekly-plan.mjs --check`、`check-industry-map-curriculum.mjs`、季度 brief 測試 5/5、既有 brief 測試 161/161、`check:industry-map` 通過。Playwright 390 與 1440 寬無橫向溢出，頁面有 3 優先席與 14 週。
- 前版 V0 release `industry-map-2a87a8ca51afd1fe3a1f5a5571d20bcd80a81357eabd9c1997bcea4238dc9cc2` 保留作回退，不再是 live。
