# Public 課綱同步與本地輸出

已完成 2026-09-16 授權範圍：7 份 public HTML（首頁、課程、報名、PDF來源、雙海報、LINE、EDM）及 renderer。看板頁無相衝突現行課綱，未改；講師頁由 root 修 EP50，未碰。

內容順序同步市場遊戲 → AI需求／台灣分工 → 九月底至十二月產業觀察與漲缺轉財 → 籌碼及三把尺正向估值 → 理財好望角分桌看板。未將當期股名硬綁宣傳，既定活動時間、場地、名額、費用、權益、個人績效不改。首頁／EDM 的歷史研究保留並加課後延伸身分。

`render-materials.mjs --all` 現在涵蓋原 square/LINE/PDF，以及 EDM PNG/PDF；EDM改讀既有本地報名QR。這是修正產出入口，避免只修改source而遺漏檔案。PDF契約改驗實際新課綱，不要求舊CCL／重電主案例。

產出：4張海報PNG、2個同內容正式簡章PDF檔名、EDM PNG與PDF，共8檔。完整來源/輸出SHA見public-update-manifest.json；source差異見public-update.diff，修改前備份見public-baseline/。

本地Chromium成功驗尺寸、缺圖、海報與EDM邊界、主要文案契約。sandbox內第一次因macOS Mach port禁止Chromium啟動；改成經auto-review批准的sandbox外本地重製成功。未部署、未提交、未推送。上述僅本地輸出；獨立逐頁視覺驗收已交ccl_optical_candidates，待它回報再確認成品。

獨立視覺初審：4張海報通過；簡章流程卡孤字、EDM節目名斷行已修正並各別重製。EDM時間同時改為完整一行；待覆核最後這兩類輸出。

最終獨立視覺複核已通過：四張海報hash未變，簡章2頁及EDM1頁重新全頁檢視，EDM PNG另看；兩處斷行修正無新裁切。見public-visual-review.md及其manifest。現行public任務已完成，未部署。
