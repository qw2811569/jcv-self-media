# EP60 大小事後來呢 · 來源對照

承接 EP58《每週台股大小事》三格預告：`ep58/每週台股大小事/editorial.json` 的 preview-1、preview-2、preview-3。
原件存在 `raw/`，這裡列完整 sha256，與 `calendar-feed.json` 裡的值一致；股價原件在 data/raw，檔名就是 sha256。

| 卡上數字 | 原件（raw/ 檔名 · sha256） | 核對方式 |
|---|---|---|
| 外資 9/29 賣超 625.8 億；9/30、10/1、10/2 買超 308.6、219.4、26.2 億；四天合計 −71.7 億 | `twse-bfi82u-20260929.json` · 1cfaa42cae185dca1e1910ba3b43e6c3101dd11b41a24456973625b382f2a571<br>`twse-bfi82u-20260930.json` · 40c2244365defbb84d390a2464ad54b0eb6b8aa2e43b3fb81d8ccdc4fe480ec9<br>`twse-bfi82u-20261001.json` · d45e541a57b2915fca669db8c4c6dfbeba06512f034d3405957028fb1fda73b2<br>`twse-bfi82u-20261002.json` · 3f6c770c7baa138e00b0fcfb47de0877b2e1759f9da0a55f59aa6dfd79bd7ad2 | 「外資及陸資(不含外資自營商)」列的買賣差額，四天相加。中央社 9/30 當晚報 296.36 億（`cna-insti-20260930.html`）；證交所後來修訂，現行官方檔為 308.57 億 |
| 外資 9/30 當晚數字、10/2 三大法人（中央社交叉稿） | `cna-insti-20260930.html` · a67340853c5d78b66dee0140f97100deb0a0bee9c104401a3505cd8054ef5f31<br>`cna-insti-20261002.html` · a4627ff7cbc3e359fd79a9f354456cf0d253e5b1ff69aaed88b3c1665bb48b1e | 中央社 9/30 報外資買超 296.36 億（證交所後來修訂成 308.57 億）；10/2 報三大法人買超 95.57 億 |
| 外資 9/29–10/2 買超南電 4,093 張、欣興 5,404 張、景碩 4,229 張 | `twse-t86-20260929.json` · fcfcd1f853bedbd36c7a18201f4959aac31087c5341fdd720db8444713a23dbf<br>`twse-t86-20260930.json` · 7a94cb198fb6e9c909d3c8a181ee8799924188abe359c100fcb64e810df6c1cd<br>`twse-t86-20261001.json` · 39e2144a6453272815a48fabd32d1956d59de920feeb0744408dd087b57d6872<br>`twse-t86-20261002.json` · da1eae9c9bce9f5c60b40bcef756a9736982a1a8fde8defa06fa52abdb8696f3 | T86 欄「外陸資買賣超股數(不含外資自營商)」四天加總後 ÷1000 |
| 南電 1240→1460（+17.7%）、欣興 1185→1305（+10.1%）、景碩 962→1050（+9.1%）、台達電 1910→1885（−1.3%） | — | 上市收盤：data/raw/c31b468c3d4a8ef404ba8332d5c3a9bf649ae5278269a2db9f1331fd8c8d73f2.json（10/2）、data/raw/e8dafc437317a5a456c7ddf9e19dd63f3075f00d0dd17db5536e041784d4ff30.json（9/24 基準）。直接由收盤價計算，取一位小數 |
| 雙鴻 1710→1505（−12.0%） | — | 上櫃收盤：data/raw/70dfef8049b855093a61b3e114f7277e25b34bc94ae50579e79f5b28f7c682d6.json（10/2）、data/raw/cdc77506d601b67f6b167b57e9182373d4460523a077750f81319d52c150deae.json（9/24 基準） |
| 9 月營收檢查線：欣興 170 億、南電 54 億、景碩 47 億（檢查線，不是 9 月實績） | `twse-t187ap05-L.json` · 83480ff80b337e936821b45e2cef1c2a48ba92f112fb3e31027501810e8bccf5<br>`finmind-monthrevenue-abf-2026.json` · f56157a92c125be207c3dbd356a9f3be2adf83a133ed25b536257121de4d6bbb | 證交所彙總表資料年月 11508：當月＝8 月、上月＝7 月。欣興 177.46＋162.54→平均 170.00；南電 53.53＋54.40→53.96；景碩 48.10＋45.49→46.79。FinMind 交叉核對相同。原主張是 ep58/event-forward-register.json 的 september-revenue-abf-episil-20261010，checkpoint 2026-10-12 |
| 10 年期公債殖利率：9/25 5.17%、9/29 5.26%、9/30 5.29%、10/1 5.24% | `treasury-par-yield-2026.csv` · 468310f51dd15d0be0acdebf0137e6a6e9a32e008ca804e62f7d1b950042530a | 取欄名「10 Yr」，不用欄位位置 |
| PCE 8 月月增 0.3%（7 月修正後 0.1%）、核心 0.2%（7 月 0.1%）、年增 3.4%／3.0% | `bea-pio-aug-2026.html` · eac032c9ee852a591e54f19ce3bca92e4760b6768604adf64d020e230a47123b<br>`wichita-pce-aug-2026.html` · 1f706934363d0fc519313fd2b184c22e4f9242ab9f9990a96464beb94b80665a | BEA 表「Percent change from preceding month」與內文 |
| 聯準會 2% 目標（以 PCE 年增率衡量） | `fed-2pct-target-faq.html` · 32ba045abaf236f8716c33ba2db69d15efb0f2d659a32bcd2dade5d8860b3add | 聯準會 FAQ 原文 |
| 10/1 加權指數漲 413.36 點、收 48,353.49 點 | `twse-fmtqik-20261001.json` · f6a7a174a8a3a9e342548b98215def4c0eb7d9ec1b6d0e8517557099e5028b7e | 115/10/01 那一列 |
| ISM 新訂單 53.7→55.3、賣價 71.1→77.9、總指數 54.6→54.5 | `ism-pmi-sep-2026-ismworld.html` · 9a580768a3b24683a56066e951da7dfa62459db8b290dfdf7a64d4a406d924d3<br>`ism-pmi-sep-2026.html` · 2faee8b6473b40a437e5590d3d6b47b69e35688e171f7e9e536d4d46f1ef71b4<br>`fxstreet-ism-sep-2026.html` · 9edbb92974a3f78d954608a32724be1d262e18568f0704d091a15ae09afa8227 | ISM 官網以 Playwright 渲染抓取；PR Newswire 官方新聞稿與 FXStreet 交叉核對 |
| 9 月非農 +29k、失業率 4.2%（8 月 4.1%） | `bls-api-ces-lns-2026.json` · 7204495885d4ba9b233397d48ae8d49af161ab8498266fd5e3672ce237e24740 | CES0000000001：9 月 159,044 減 8 月 159,015。LNS14000000 直接讀。bls.gov 網頁擋自動抓取，所以改用官方 API |
| 預期 8.4 萬；7、8 月合計下修 6 萬；報告後殖利率回落 | `cnbc-jobs-sep-2026.html` · 50b3e9fefe3d79b8935b7a4eee6e710040552ff489b234c1f31792f904288140 | CNBC 原文。下修 6 萬是 BLS 新舊版本相比的結果，不能只用本次 API 的相鄰月份算出，所以直接引 CNBC 這句 |
| 聯準會 9 月 15–16 日會議；會議紀錄 2026-10-08(Thu) 台北凌晨 | `fed-fomc-calendar-2026.html` · 069a931c10c165d97ab3070471fc282d403a1fcd5d5934c177e823db8c17fa65 | 日程頁確認會議日期。紀錄公布日依「會後三週」慣例推算：美東 2026-10-07(Wed) 14:00，日程頁尚未列出 |
| （不上卡）美國 9 月 CPI 的精確日期 | — | BLS 發布表網頁與 .ics 對自動抓取一律回 403，無法封存原件；所以卡面與 caption 只寫「9 月 CPI 公布後」，不寫日期 |

## 承接的 EP58 原件（凍結 SHA）

| 檔案 | sha256 |
|---|---|
| `ep58/每週台股大小事/editorial.json`（三格預告原文） | 6a97dffee974525eb3411cd4b5e246749cdf5aaf3912bf24ad589c10099ede5e |
| `ep58/event-forward-register.json`（9 月營收檢查線原主張，checkpoint 2026-10-12） | ded8a90ca5d9342eed150ced693cf99e0cf4ea355f299d99b9fe7932e453bb45 |
| `ep58/published-calls.json` | 5c38d4ba8a71a287739e8588fe65d9c4b4f3e2afcb58e383ccbbcd617dd9c053 |
