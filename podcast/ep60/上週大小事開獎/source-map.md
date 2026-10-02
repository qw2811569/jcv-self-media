# EP60 大小事後來呢 · 來源對照

承接 EP58《每週台股大小事》三格預告：`ep58/每週台股大小事/editorial.json` 的 preview-1、preview-2、preview-3。
原件存在 `raw/`，完整 sha256 也記在 `calendar-feed.json`；股價原件在 data/raw，以 sha 命名。

| 卡上數字 | 原件（raw/ 檔名 · sha256 前 16 碼） | 核對方式 |
|---|---|---|
| 外資 9/29 賣超 625.8 億；9/30、10/1、10/2 買超 308.6、219.4、26.2 億；四天合計 −71.7 億 | `twse-bfi82u-20260929.json` · 1cfaa42cae185dca<br>`twse-bfi82u-20260930.json` · 40c2244365defbb8<br>`twse-bfi82u-20261001.json` · d45e541a57b2915f<br>`twse-bfi82u-20261002.json` · 3f6c770c7baa138e | 「外資及陸資(不含外資自營商)」列的買賣差額，四天相加。中央社 9/30 當晚報 296.36 億（`cna-insti-20260930.html`）；證交所後來修訂，現行官方檔為 308.57 億 |
| 外資 9/29–10/2 買超南電 4,093 張、欣興 5,404 張、景碩 4,229 張 | `twse-t86-20260929.json` · fcfcd1f853bedbd3<br>`twse-t86-20260930.json` · 7a94cb198fb6e9c9<br>`twse-t86-20261001.json` · 39e2144a64532728<br>`twse-t86-20261002.json` · da1eae9c9bce9f5c | T86 欄「外陸資買賣超股數(不含外資自營商)」四天加總後 ÷1000 |
| 南電 1240→1460（+17.7%）、欣興 1185→1305（+10.1%）、景碩 962→1050（+9.1%）、台達電 1910→1885（−1.3%） | — | 上市收盤：data/raw/c31b468c3d4a8ef404ba8332d5c3a9bf649ae5278269a2db9f1331fd8c8d73f2.json（10/2）、data/raw/e8dafc437317a5a456c7ddf9e19dd63f3075f00d0dd17db5536e041784d4ff30.json（9/24 基準）。直接由收盤價計算，取一位小數 |
| 雙鴻 1710→1505（−12.0%） | — | 上櫃收盤：data/raw/70dfef8049b855093a61b3e114f7277e25b34bc94ae50579e79f5b28f7c682d6.json（10/2）、data/raw/cdc77506d601b67f6b167b57e9182373d4460523a077750f81319d52c150deae.json（9/24 基準） |
| 9 月營收檢查線：欣興 170 億、南電 54 億、景碩 47 億（檢查線，不是 9 月實績） | `twse-t187ap05-L.json` · 83480ff80b337e93<br>`finmind-monthrevenue-abf-2026.json` · f56157a92c125be2 | 證交所彙總表資料年月 11508：當月＝8 月、上月＝7 月。欣興 177.46＋162.54→平均 170.00；南電 53.53＋54.40→53.96；景碩 48.10＋45.49→46.79。FinMind 交叉核對相同。原主張是 ep58/event-forward-register.json 的 september-revenue-abf-episil-20261010，checkpoint 2026-10-12 |
| 10 年期公債殖利率：9/25 5.17%、9/29 5.26%、9/30 5.29%、10/1 5.24% | `treasury-par-yield-2026.csv` · 468310f51dd15d0b | 取欄名「10 Yr」，不用欄位位置 |
| PCE 8 月月增 0.3%（7 月修正後 0.1%）、核心 0.2%（7 月 0.1%）、年增 3.4%／3.0% | `bea-pio-aug-2026.html` · eac032c9ee852a59<br>`wichita-pce-aug-2026.html` · 1f706934363d0fc5 | BEA 表「Percent change from preceding month」與內文 |
| 聯準會 2% 目標（以 PCE 年增率衡量） | `fed-2pct-target-faq.html` · 32ba045abaf236f8 | 聯準會 FAQ 原文 |
| 10/1 加權指數漲 413.36 點、收 48,353.49 點 | `twse-fmtqik-20261001.json` · f6a7a174a8a3a9e3 | 115/10/01 那一列 |
| ISM 新訂單 53.7→55.3、賣價 71.1→77.9、總指數 54.6→54.5 | `ism-pmi-sep-2026-ismworld.html` · 9a580768a3b24683<br>`ism-pmi-sep-2026.html` · 2faee8b6473b40a4<br>`fxstreet-ism-sep-2026.html` · 9edbb92974a3f78d | ISM 官網以 Playwright 渲染抓取；PR Newswire 官方新聞稿與 FXStreet 交叉核對 |
| 9 月非農 +29k、失業率 4.2%（8 月 4.1%） | `bls-api-ces-lns-2026.json` · 7204495885d4ba9b | CES0000000001：9 月 159,044 減 8 月 159,015。LNS14000000 直接讀。bls.gov 網頁擋自動抓取，所以改用官方 API |
| 預期 8.4 萬；7、8 月合計下修 6 萬；報告後殖利率回落 | `cnbc-jobs-sep-2026.html` · 50b3e9fefe3d79b8 | CNBC 原文。下修 6 萬是 BLS 新舊版本相比的結果，不能只用本次 API 的相鄰月份算出，所以直接引 CNBC 這句 |
| 聯準會 9 月 15–16 日會議；會議紀錄 2026-10-08(Thu) 台北凌晨 | `fed-fomc-calendar-2026.html` · 069a931c10c165d9 | 日程頁確認會議日期。紀錄公布日依「會後三週」慣例推算：美東 2026-10-07(Wed) 14:00，日程頁尚未列出 |
| 美國 9 月 CPI 2026-10-14(Wed) | — | BLS 10 月發布表 https://www.bls.gov/schedule/2026/10_sched.htm（網頁擋自動抓取，未封存原件）。Codex R3 以 WebFetch 讀回 08:30 ET |
