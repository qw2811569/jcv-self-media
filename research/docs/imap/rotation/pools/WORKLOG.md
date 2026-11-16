# RS-35 執行與驗收紀錄

本案交付 R1 待簽名單與業務原件，不是批准候選、完整研究切片或輪替啟用。範圍只在 `research/docs/imap/rotation/pools/`；不改 P4、正式資料、設定或原 RS-32 bytes。

## 依據與工作單位

權威依序為本次 Herdr brief、RS-34 README §2 與 P4-HANDOFF、研究 repo 入口。沿用 20 個既有 id／direction／原代表；業務原件先於提名，交易所分類只核身分。無法證明第二家合格就保留單一，不為湊數擴方向。所有簽核欄位保持 pending／null。

| 單位 | 產物與驗收 | 前提、負件與復原 |
| --- | --- | --- |
| U1 方向與來源 | 固定 RS-32 原方向及原代表，逐家查官方業務證據、上市櫃身分，保留 URL／原件 SHA256／資料日／抓取時間 | 官網未標日期就明記未知，不以抓取日冒充資料日；無業務證據不得入建議池。刪除此案文件即可撤回，原件不動 |
| U2 候選與 R1 | candidates.json、README、20 列 R1 表；各股列主要產品／占比證據、研究切片狀態、風險與重複曝險 | 來源只證明產品時不猜營收占比；異質公司明列可比限制。本人拒簽則不擴池 |
| U3 行情核對 | 依 P4 market-ingest 五端點、還原價與同市場報酬指數口徑做唯讀小樣本可得性查核；逐家保留結果 | simulate.py 本身沒有行情或網路，不能假稱它驗過價格。缺值／存取限制分開記，不填零、不改 P4 |
| U4 驗證與交付 | 本案驗證、日期檢查、專案研究檢查；限定路徑 commit；Herdr fresh read-only review（最多兩輪）、recipe proof 及兩種寬度實看，最後 ready | SHA 變動／少方向／假批准／缺原件須拒收；major 以上修正後再審。proof 不 commit，接受與合併交 Herdr |

## 開工查核

- 開工日：2026-11-17（星期二）。physical cwd、branch 與 brief 一致，git status 乾淨。
- 已讀 AI_CONTEXT revision 139；sandbox check 因鎖檔唯讀 exit 3。Assistant t1h0 代跑提供 PASS，state SHA256 `bf7e7fffc494317493b09fc732270e21fac74889465cb899cdafd282db0daaba`，並指示不用補跑；此為外層收據，不冒稱本機通過。
- 已讀 RS-34 README §2、P4-HANDOFF、simulate.py、研究入口及 PLAYBOOK。本次不做完整估值研究，依 brief 交第一段候選證據。
- 使用本機受限 ce-plan／ce-work(mode:return-to-caller)；不啟動研究 helper，只有 brief 指定的外層 reviewer。
- memory registry 關鍵字查無本案命中，未採用歷史記憶事實。codebase-memory list_projects 未在有界等待內回傳，已終止等待；本案只直接讀指定 source，不依空圖推斷。

## 執行結果

- 外層 Assistant 已確認 Moli 本身可用，卡住的是 Codex 擴權呼叫；依其指示停止直接 moli／curl，改將公開網址寫入 `.tmp/rs35/fetch-queue.tsv` 代抓。首批 75 個網址：40 公司入口、20 搜尋、1 份上櫃身分及14行情請求；不是 40 家已合格候選。
- 外層已提供上市公司 Moli 封包，解析出 1,099 家身分；只作代碼、上市別及公司官網定位，未用產業分類當業務資格。
- 本輪 P4 HEAD 為 `22c282119efe35981dafadc407ddc4b42430f659`；`source-provenance.json` 三檔指紋已留存。直接 git diff 確認行情程式、日曆程式及本年日曆與 RS-34 固定版本相同。
- P4 模組直接匯入因 `ERR_MODULE_NOT_FOUND: ajv` 失敗；未安裝相依、未改 P4。依既有五端點算法及含額外休市日的日曆轉寫唯讀請求，以 2026-11-16（星期一）完整收盤日為核對日；此前 20／60 交易日起點分別為 2026-10-15（星期四）及 2026-08-17（星期一）。這不是 P4 ingestion 已實跑的證據。
- `inspect_sources.py` 只讀保存的 Moli 封包與連結，無網路／寫入操作；搜尋結果只供發現來源，不作公司入池的業務證據。後續仍須讀公司原件再提名。

- 首批代抓收據為 `.tmp/rs35/fetch-receipt.json`。已實讀公司頁與身分資料；403、空殼、連線失敗及搜尋結果不當業務合格證據。第二批 `.tmp/rs35/fetch-queue-2.tsv` 補31個產品／申報頁、12個單公司搜尋及80個逐股價格／還原價查詢，等外層代抓。
- 已查明 FinMind 首批10個全市場價格／還原價請求回400，原文為 `Your level is free. Please update your user level.`；兩市場價格及總報酬指數4個請求成功。不是公司沒有行情。`herdr-secret list` 顯示沒有可用秘密，未要求或讀取任何秘密值。
- 已從 P4 既存 `runs/market.json` 唯讀取回歷史快照與14份原始價格／還原價／指數回應，保留於本案 `evidence/`；原件及壓縮檔雙SHA在 `historical-market-sources.json`。資料日為2026-10-08（星期四），不冒稱最新行情。
- `market_readback.py` 對40個查核代碼逐一從原始回應重算20／60日個股報酬及同市場指數報酬，核對端點、正價、還原口徑、唯一列及原快照值，實跑PASS；缺件不填零。結果在 `.tmp/rs35/market-historical-verification.json`。此為歷史可得性與原件讀回，不是今日P4完整採用或輪替證明。
- `npm run verify:research` 已完成 exit0；portable80項通過，原有legacy預期失敗與既有缺口依原契約保留，詳 `.tmp/rs35/verify-research.log`。本案最終檔案仍須另跑覆蓋及SHA驗證。

- 第二批逐股查詢已確認40家公司皆有本輪五個價格端點，兩市場指數先前4件成功；44件來源已保存原擷取內容及雙SHA於 `current-market-sources.json`／`evidence/`。`market-availability.json` 此階段仍明列還原價待查，沒有宣稱窗口全齊。
- 逐股價格回應實際有61個交易日資料，因此另以同一連續20交易日的真實 `Trading_money` 計算日均成交額，供候選流動性風險揭露；不是由五端點推估，也沒有新設自動門檻或修改P4第一版契約。40家均有完整20日，已逐家重算及核SHA；另驗SHA被改會拒收。
- 本人後續確認FinMind為付費帳號；前述400是匿名請求未帶token而被視為免費，不能據此判斷本人帳號權限。已依指示用遮罩索取名稱 `FINMIND_TOKEN`，不讀P1的`.env`。`fetch_adjusted.py` 僅讀該環境變數並放Authorization標頭，只補40股既定期間還原價、成功檔核收據後重用、不重抓價格／指數；輸出限本工作樹`.tmp/rs35/`，每請求25秒上限、失敗即停，token及provider的token_tail不落檔。腳本syntax、真價格回應驗證正件與三個負件已通過；網路執行由外層Assistant代跑。
- 第三批公開原件清單 `.tmp/rs35/fetch-queue-3.tsv` 共28條，補原代表業務原件、公司PDF及官方日行情；沒有再次排匿名還原價。

- 外層以秘密名稱代跑還原價腳本 exit0，40家全部取得，收據 `.tmp/rs35/fetch-paid-receipt.json`；只抓了還原價，未重抓已成功的價格與指數。40份均為完整原始HTTP回應，未出現需要刪除的auth metadata，原件已保存並綁SHA。
- `python3 -B research/docs/imap/rotation/pools/verify.py --market-only --negative-checks` exit0：本輪40家公司、84份價格／還原價／指數原件、20／60日同市場窗口均齊；歷史40家亦讀回通過，800筆日成交額重算一致；改原件SHA與錯市場指數兩個負件均被拒收。仍沒有執行P4正式ingestion／官方critical抽樣／發布或輪替。
- 業務原件已完成36家與2份身分原件保存；尚未定稿的PDF與剩餘來源不以常識補結論。智邦／欣興官網受阻，另依既有來源帳本定位到MOPS原始PDF，後續交件只使用實際讀到的原件。第四批 `.tmp/rs35/fetch-queue-4.tsv` 已增至10條，包含官方PDF解析工具與確定的原件URL，請外層依現版代抓。

## 本段交件與最終驗證

- 20個方向各提出2家公司，共40家、相較原20個代表新增20家；沒有方向需以缺證據的公司湊數。所有方向id／direction／原代表保留，本人裁示／批准欄位全為null，autoCompetitionEnabled全為false。方向定義與異質限制一併交R1審，沒有代簽、估值、目標價、買賣建議或P4變更。
- 40份業務原件與2份官方身分原件均完成，URL、資料日／未知說明、抓取UTC時間、原件SHA及保存檔SHA在evidence-manifest與SOURCES。多數官網未標產品資料日就明記未知；占比未公布則留空。HTML是Moli序列化DOM，PDF／下載JSON另標，沒有冒稱HTTP wire bytes。
- 4份PDF已實際定位：緯創2025關係企業業務報告第2頁；智邦2024年報第71頁現有高速交換器產品（不是第72頁開發計畫）；欣興2026Q2法說第7頁ABF產品平台占該季營收52%；啟碁2025年報第100頁LEO終端及第5頁營運說明。智邦年報由MOPS step9下載頁給出的動態連結取得，Assistant回報抓取時間為2026-11-16（星期一）23:08 UTC分鐘精度，未推填實際秒數。
- Moli曾把binary/octet-stream的pypdf wheel當HTML，不能當原始ZIP使用。外層按已授權curl替代下載，SHA與PyPI原件宣告一致；工具只留.tmp。pypdf7.1的ARC4 import路徑與主機cryptography41不同，本輪只在暫存解析程序中將同一ARC4類別接到新namespace，AES演算法及密碼檢查未變，未修改套件／環境／P4。公開年報以空白user password可開啟；原PDF bytes未改。原件與逐頁抽取文字各有SHA綁定，解析方法在manifest記明。
- `verify.py --negative-checks` exit0：20方向／40候選／20新公司、42份業務與身分原件、84份最新行情原件、40個歷史行情讀回、800筆日成交額均核對通過；4負件（假本人批准、少方向、原件SHA改動、錯市場指數）均拒收。原件定位與SHA驗證不等於自動證明所有業務語意或未來可成交量。
- `render.py --check`驗README／R1-SIGNOFF／SOURCES與JSON一致；本次Markdown日期lint驗56個完整日期通過；git diff --check通過。`npm run verify:research`最終再跑exit0，portable80項通過；原有wafer legacy預期失敗及既有KNOWN GAP依專案原契約保留。log與JSON結果在本任務.tmp/rs35，不進commit。
- R1簽核表引用確定candidates.json SHA，逐方向列定義、待簽名單、不簽後果；40家公司仍沒有可直接用於本次輪替的完整已審切片。pharma/CDMO、再生晶圓／研磨耗材、foundry／OSAT等差異未被省略，也沒有因行情齊就開競賽。

本段內容與本機驗證已備妥，接外層Herdr指定的最多2輪fresh read-only review、原生recipe proof與手機／桌面實看，最後由Herdr ready交本人接受。review／proof／ready的最終收據以Herdr為準；R1本人簽核、完整切片、P4工程與正式啟用仍未完成。本案沒有需要另寫持久規則的新增領域教訓，未修改memory／AGENTS／skills。
