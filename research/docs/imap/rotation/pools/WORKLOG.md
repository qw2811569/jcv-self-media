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

待研究與實跑後追加；不得以此計畫冒稱完成或已核准。
