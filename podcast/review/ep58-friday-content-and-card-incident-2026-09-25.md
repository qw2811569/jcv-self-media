# EP58 週五內容與圖卡事故｜2026-09-25

## 本人錄後指出的問題

第二段把國巨／奇鋐香港活動沒有新增展望的事實，仍拉成多段「觀察」。原稿末段其實已把現金排第一、嘉晶排在尼克森前面；問題不是完全沒有排序，而是排序太晚出現，前面逐檔重播上週條件，主持人錄完仍覺得冗長、每檔都只剩觀察。原稿保留為實際錄製版本，不追改。

## 可核對的成因與修復

1. `check-friday-events.mjs` 原先等於要求每件事都播，並把研究帳的四欄依序逐字放進口播。這讓「沒有新公告」也佔篇幅。現已允許 `broadcast:false` 並保留完整研究帳；要播的事件先講結果與更新後看法，不再念研究流程。
2. 互審沒有做「真實聽完這段值不值得播」的編輯判斷。`data/delivery-jobs/ep58/claude-review-2.md` 與 `codex-review-2.md` 聚焦六千張出處、奇鋐 3.64% 的邏輯、查核門檻等，沒有指出三段法說的舊條件占去新錢結論前的大量篇幅；末段有現金排序又讓內容看似過關。已把反例同時接進 `editorial-method.md`、主筆 prompt 與跨模型／同模型互審 prompt：即使末段有「現金第一」，逐檔重播上週查核表仍退稿；先講本週改判證據、現金與最強候選的取捨，其他未變標的壓成一句或留在圖卡／研究包。宏觀風險與載板／液冷／AI 電源的判斷分開，依本人 9/25 錄後裁決。
3. 圖卡流程曾把上一期模板或技術 PASS 當成交付。本期明列三組卡；`每週台股大小事` 與 `上週大小事開獎` 已各出四張，但《下週族群風向》未完成前不得宣稱三組完成。
4. 9/25 休市時，上櫃 company profile 即時端改為 9/25 出表，掃描器要求最後交易日 9/24，故中斷。改由已驗 research brief 的 SHA 指向 9/25 當時取得、內嵌 9/24 資料的 frozen intake；輸出明列 replay，不冒充同日 live。其後 MA20 發現官方 TPEx 日曆少 9/8，已從 EP53 歷史 raw 的 SHA `491d76f0…` 補入累積帳，20 日覆蓋驗證 PASS。
5. 更深的工程錯誤：`run-slot.mjs` 在掃描完成就登記 append-once 選股索引，MA20 與研究主線檢查尚未過；缺口修正後的新掃描因索引舊雜湊而被拒絕。已將登記移到三項檢查之後，並新增 MA20 紅燈不得有索引的反例測試。EP58 既有登記保留原樣，不能私自重簽；本期《下週族群風向》release 維持 BLOCKED，等本人裁定可追溯更正或未發行。

## EP58 反例的實際剪法（供下一集主筆／互審學，不追改錄音）

原稿先分別複述奇鋐第三季毛利率門檻、雙鴻兩檔相對報酬門檻、國巨產品組合門檻，再各說一次香港場沒有新資料。應先合併沒有新增展望的兩場，保留真正改判的相對價格證據：「奇鋐、國巨香港場沒有新的第三季指引，不能因活動本身升級；奇鋐相對雙鴻差距拉大，從主線候選降回觀察。這週新錢我先留現金；嘉晶有公司數字，但四天漲三成多後我不追。」原條件留研究包供回查。這只是錄後編輯示例，不冒充本人錄過或批准的新口播。

## 分開驗收

- 口播：EP58 已錄，原稿不追改；修的是 EP59 起每週五寫稿與驗稿入口。
- 事件圖卡：《每週台股大小事》四張已按本人錄後裁決重建、Codex 跨模型複查與 Claude 當版第二讀通過，並以 release 模式出圖。《上週大小事開獎》原版 Claude 審查 `REJECT`（`.tmp/podcast-ep58-repair/event-review-card-content-claude-result.md`）：三張重播同一奇鋐差距，國巨卡只有「沒新簡報＋漲價＋觀察」。已把國巨／奇鋐／雙鴻分成「漲仍不升級／公司面與同業位階分開／贏家也不追」三種判斷；第二讀再抓出卡④「沒有整層一起漲」和三檔全漲互相矛盾，已改為「各漲各的」。Claude 最終定點覆核 `ACCEPT`，Codex 當版跨模型複查見 `ep58/reviews/event-review-final-20260925.md`；兩組共八張 `check-weekly-taiwan-watch --stage release`、當版 `check-card-qa` PASS，已簽並以 release 模式出圖。原版有關 20.25 個百分點與 9/29 的卡面 QA 斷言已改綁本版結論。這是本機圖卡就緒，不等於已發布或與實錄音檔逐字核對。
- 族群風向：更正後 scanner ①0／②1／③2／④2，MA20 官方日曆檢查 PASS；finalization 與索引仍綁舊 scan，renderer 的 exact-SHA gate 正確擋下，零張公開版。
- 排程：程式測試通過不等於下一次自然排程已實測；下次需核對由排程觸發後的完整 receipt。
- 休市週工程：`hybrid-quadrant-selection` 只有在官方已確認兩市休市、且 scan 的 `market_as_of_date` 等於最後完整交易日時才接受早於週五的 market-pack；`run-slot` 將本輪 Node 絕對路徑傳給 Python scanner 的 immutable verifier，避免 launchd 的 PATH 缺 `node`。單元測試通過不等於本輪舊發行索引已修好。

## 2026-09-25 本人補充裁定與後續接線

- 下週事件卡遇到高美債殖利率、上市外資賣超時，不把載板、液冷、AI 電源一起降級；各產業看自己的法人、股價與公司證據再判斷。事件卡《每週台股大小事》已標「錄後更新」，原錄音不改。
- EP58 起，埋伏格從選股週後第一個 TWSE 交易日開盤計算；2026-09-28(Mon) 休市，故本輪入場日是 2026-09-29(Tue)。政策 v2、發行與結算驗證、研究主線 profile、圖卡產生器的 Q1 時鐘已接線；v1 既有 cohort 保留週一尺。相關 20 項測試 PASS。這只是規則接線，不代表 EP58 Q1 已正式發行。
- `node ep58/下週族群風向/shot.mjs` 仍以 `finalization 未 exact pin sources`、exit 1 擋下。舊版已進 append-once 索引，新 scan 不得無痕重簽；是否做可追溯更正版或標為本期未發行，等本人對已送選項回覆。卡片未出，不能宣稱三組圖卡完成。
- Claude 短範圍唯讀反證確認：舊 A3 cohort cache/index 以 2026-09-25 週為不可覆寫鍵，且 discovery 會用原路徑驗舊 finalization 與 scan；單把新 SHA 寫回同名檔不是更正。Codex 定點複核：A3 cache 有 ep58 一筆、A3 index 有 2026-09-25 一筆；A2 issuance cache/index 無 ep58。Claude 提議更正版另開帳與原版本作廢標記，尚未採用或實作；原掃描 bytes 目前未在 EP58 或本輪暫存找到，不能聲稱可還原。更正設計須另外處理舊路徑不可驗與後續週次 discovery，不得直接鬆綁 append-only gate。
- 回歸範圍要分開報：v2 首交易日與研究主線 profile 的 20 項定點測試 PASS；較廣的 `tools/forecast-contract-qualifiers.test.mjs` 仍紅，臨時 fixture 先缺 `hybrid-quadrant-selection.mjs` import，補足後又碰到 EP50+ 卡面 `card-qa.config.json` 缺件。測試 fixture 未補成綠，試修已撤回；不能把 20 項 PASS 說成整套圖卡測試 PASS。

## 同日後續修復（覆蓋上一項測試狀態，不改歷史紀錄）

`tools/forecast-contract-qualifiers.test.mjs` 的合成資料已補齊相依模組、卡面字型設定與 `frozen-calls.json`，不放寬正式 freeze/check gate；`node --test tools/forecast-contract-qualifiers.test.mjs` 現為 21/21 PASS。該測試也已加入 `npm run test:podcast-runtime`，避免未來只跑固定回歸時漏掉。這只修復測試護欄，不解除 EP58 第三組圖卡的 append-once 索引與 finalization 不一致；圖卡仍維持 BLOCKED。

加入後實跑 `npm run test:podcast-runtime`：567/567 PASS、exit 0。`node tools/run-podcast-card-job.mjs --check` 仍是 exit 1／`REPAIR_REQUIRED`，清楚列出《下週族群風向》缺 HTML 與四張 PNG，另外兩組各四張僅為 `PRESENT_UNVERIFIED`；這是整集圖卡不能宣稱完成的當版收據。

再把事故真正經過的 `run-slot.test.mjs`（MA20 未過不能先登記）及 `strategy-evaluation-loop.test.mjs`（append-once 不可重簽）納入固定回歸，重跑 `npm run test:podcast-runtime` 為 663/663 PASS、exit 0。這讓「掃描先登記、來源還沒驗」與「無痕重簽」都列入下次日常測試，不只寫在文件。

圖卡排程原先只確認掃描／定案檔存在，未核定案 SHA 真正對上 scan、receipt、first-pass。`run-podcast-card-job.mjs` 現已加上 EP58 起的前置核對：四檔齊但內容不符時零模型呼叫、零新增輪次；若四檔尚缺，其他獨立圖卡仍能先做。正負例加入 `run-podcast-card-job.test.mjs`，49/49 PASS。當版唯讀 `node tools/run-podcast-card-job.mjs --check` 明確回 `WAITING_CARD_INPUT`，原因是 `finalization scan_sha256 與 biaotai-scan.json 實際 bytes 不同`。舊兩輪花費與舊索引都不被這項修復抹去。

上述接線後固定回歸 `npm run test:podcast-runtime` 再跑為 665/665 PASS、exit 0；前述 663 是加入本項前的實跑紀錄。

後續查到撕裂來源的第二個入口：已登記 append-once 選股 cohort 之後，`run-slot` 仍容許再次跑 scanner，失敗回復只還原 finalization marker，scan／receipt／first-pass 可能留下新 bytes。現已在 `scan-biaotai` 之前檢查 A2/A3 登記 cache；已登記或無法驗證 cache 時直接停，絕不按檔案時間搶佔或覆蓋。反例測試確認舊三份來源 bytes 原樣保留，定點 55/55 PASS；完整 `test:podcast-runtime` 666/666 PASS，`git diff --check` PASS。這防止下一次同類事故，**不**修復 EP58 舊登記。

Codex × Claude 第二輪互審的接受／反駁與待驗 schema 見 `ep58/reviews/append-only-correction-review-20260925.md`。9/25 台北時間 23:59:59.999 前，EP58 Q1 只能列 `PENDING`，不能提前記漏發或把舊 A3 空格說成研究主線 `CASH`；第三組仍未出圖。舊 finalization SHA 在 A3 cache 有錨，舊 receipt／first-pass 有相符暫存，但舊 scan bytes 未找到，版本更正必須揭露此缺口，不能虛構可重放性。

補上 cache 遺失而 index 仍在的反例：scanner 現同時查兩份 cache 與兩份 index；同週任何一份已登記都拒絕重跑。`run-slot.test.mjs` 56/56 PASS。舊 finalization 另以 exact bytes 複存 `ep58/superseded/selection-finalization-g1.json`，與原檔同為 566 bytes、SHA-256 `768a025e0df38211d3ba6f84b75b4cbcf9cfc5029d2d36629853a0f246170c5f`；這只是保存舊錨，不代表更正 overlay 已生效。

四本帳 guard 更新後，完整 `npm run test:podcast-runtime` 再跑 667/667 PASS、exit 0。仍須以真實排程和 EP58 可公開第三組實際出圖分別驗收，不能把測試通過當成成品完成。

## 22 時後：EP58 可追溯來源更正，公開仍受 Q1 擋住

舊 A3 cohort cache/index 原文未回寫。舊 finalization 566 bytes exact 複本、舊 receipt 416143 bytes、舊 first-pass 的 gzip（523586 bytes，解壓後 SHA 與舊索引一致）放在 `ep58/superseded/`；舊 scan bytes 確實遺失，`selection-source-correction.json` 明列 `scan_bytes_available:false`。current finalization 重簽到當前 scan `8cb1ecc5…`、receipt `503425dc…`、first-pass `f1b83ed6…`，但**不**回寫舊 A3 entry。更正 resolver 要求舊 archive SHA、舊 index/cache、當前 marker/source、兩代實際選取與可計分資格一致，且更正時間早於觀察窗；任一不符就停。`node tools/check-strategy-issuance-registration.mjs` 實跑 `PASS ... a3_a2_cohorts=4`。獨立合成反例驗舊檔漂移、新 SHA 漂移、逾期與無更正直接重簽皆紅。完整 runtime 668/668 PASS。

`ep58/下週族群風向/shot.mjs` 現在在畫卡前另跑唯讀策略登記核對，不能只靠新 marker 自稱合法。已實跑四張 1080 草稿，輸出 `DRAFT_RENDERED_Q1_UNISSUED_RELEASE_BLOCKED`；圖像已逐張人工查看，卡二呈現 EP56 六檔開獎，卡三、四呈現 EP58 當期五檔。這仍非公開成品：Q1 研究 issuance/index 缺件、`frozen-calls` 等三份尚未簽收。`check-card-qa` 在草稿階段因 scope/frozen-calls 缺件 exit 1（正確擋住）；`run-podcast-card-job --check` 是 `REPAIR_REQUIRED`，不是完成。9/25 23:59:59.999 台北前不提前記 `MISSED_ISSUANCE`。
