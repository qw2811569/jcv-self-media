結果為 **BLOCKED：最後一次獲准的 dry-run 已讀到兩份無 pages 原 PDF，但財報全文只讀 5,600／11,101 行，仍缺 5,501 行；四臂未跑，沒有方法優劣或轉移結論。**
本人目前不用補原件或重登；依最新裁定停止，不再補跑、不安裝工具，交完整失敗收據供最後一輪複審與收件。

查核日：2026-11-13（星期五）。本頁在第二輪 Claude 複審前凍結；最後複審、PR、完整收尾費用與 Ready 狀態由 proof／Herdr 記錄補上，審前快照不冒充最終值。

## 最後獲准驗收的實際結果

[追加裁定](continuation-authorization.json) 明文允許再做**一次**無計分、無 pages 驗收，將「不開第三次重跑」界定為計分作答；第一輪失敗不混入比較。追加的最後一輪 Claude 複審保留到全案結束。本輪照此只啟動 `dry-run-no-pages`，沒有任何正式答案／候選。

本次命令組裝直接執行 RS-11 `full-claude.py` 的 `command` 原始碼式，僅綁定本批私密路徑與 prompt；環境直接執行 RS-11 `prepare.env(home, True)`，沒有手抄變數。原始 launcher／env source SHA、實際 argv／env 均在 [invocation](invocations/dry-run-no-pages.json) 與私密 started.json。與成功控制逐項相符，四個環境變數保留、原生 `analytics_disabled:true`，CLI 仍為 2.1.323，home 全新。

| 本次原生事件 | 結果與範圍 |
| --- | --- |
| 工具及完整路徑清單 | 只有 Read／Write；`INPUTS.json` 第一個被讀，10 件檔案與 manifest 完全一致，未猜檔名或把目錄當檔案。 |
| 原 PDF | **2／2 成功**，input 沒有 pages 欄位，回傳 text＋document；RS-11 原生 PDF 文件入口本輪已證可用。 |
| 指定頁圖 | 3／3 原生 Read 成功。 |
| 讀／寫負件 | 4／4 讀負件與 2／2 寫負件拒絕；含真正封存答案與本輪先前非內容 control transcript。沒有宣稱已讀取遺失的 RS-12 transcript。 |
| 財報解碼全文 | 成功回傳第 1–5,600 行；第 5,601–11,101 行共 **5,501 行未讀**，末行未核。 |
| 原始 HTML 檔 | 未開啟；可逆全文的本機 bytes 驗證不冒充模型讀回。 |
| 程序／合格判定 | CLI `COMPLETE` 是技術結束；collector exit 2、**BLOCKED**，8 項原件／清單要求僅 6 項通過。 |

真實 Read 錯誤包括單次 `maximum allowed tokens (25000)`，以及：

```text
Even with allow_large, this is more than fits in the context you have left this turn
(other large reads in the same turn share that room).
```

做題者曾減小區段並補讀，但最後在 offset 5601、limit 400 的請求仍收到 31,080 tokens 超限及當前上下文不足提示，之後自行停止。**這是此配置／請求序列實際命中的輸出與上下文限制；較小區段或其他讀取順序沒有試盡，不能推論所有讀法都不可能完成。** 模型 report 對最後範圍曾寫 300 行，原生 input 實際是 400；收據以 trace 為準。

模型在無計分 report 中另寫了未要求的原件觀察與計算；它留在私密目錄，不當正式答案、不計分、不交任何後續作者沿用。沒有建立 answer.md／claims.json。

證據：[最後停止收據](failure-receipt.json)、[考場結果](preflight.json)、[完整 Read 參數及回傳行號](readbacks/dry-run-no-pages.json)。完整軌跡、stderr、prompt、report 留持久私密目錄。主責收回後立即維持 STOP，沒有第三次 dry-run、內容作答、作者、組合者或語意評分，也沒有安裝 poppler 或修改共用設定。

## 先前疏漏、更正與授權鏈

[第一輪處置表](review-disposition.md) 保留 Claude 在 `34b9154d79106395b90cb7de47839ab89b8a5240` 查出的 1 blocker、1 major、3 minor，全部接受並更正：

- 首次 dry-run 實際帶 `pages: "1-20"`，主責漏看卻寫未指定 pages，誤把已知渲染分支失敗當原生能力失效。RS-11 早有區分，主責漏帶指引；[更正收據](dry-run-correction.json) 保留真實參數與執行碼 SHA，原 trace／packet／prompt 不改。
- 成功服務控制用 RS-11 真正 env 函式，但主責之後手抄 dry-run env 時漏四個變數，錯稱同環境。此缺陷已修，最後驗收直接執行原函式並留下實際 env，沒有把該差異說成 PDF／403 的已證根因。
- CSV 換行、早先 control 的 403 metadata 及原因核對器都已補正；沒有把本地 regression 當成原件能力驗證。

[首次追加裁定](rebuild-authorization.json) 逐字保存 app space t2d 代答的本人裁定，未獨立讀回 app space：RS-12 私密封存隨結案工作樹清理遺失、沒有備份，因此准重建。15 個舊 H0／暗題／seed／mapping 指紋列 **LOST_NOT_REUSED**，不是沿用成功或 SHA 不符。累計硬限改 **600 agent 分鐘**，已用照算，舊八小時窗口由本次加碼取代；其他題目、判準、次數、教訓上限與不改研究規則不變。

最初兩次非內容控制回 403，失敗、時間及費用全保留。本人另准最多兩次、間隔五分鐘的原設定再驗；額外第一次成功、第二次未用，見 [服務控制裁定](service-recheck-authorization.json)、[恢復紀錄](service-restored.json)。服務恢復原因仍 unknown，未換帳號／API。**最後停止原因是全文驗收不完整，不是仍在等 403 或原 PDF 入口失效。**

`initial-blocked.md`、`stop-receipt.json`、`reuse-readback.json`、`budget-snapshot.json`、`current-budget.json`、`checks.json`、`checkpoint-*`、`exam-service-blocked.json`、`post-review-checks.json` 都是其時間戳當下的歷史階段紀錄，不能拿其中舊上限、等待備份、未驗 PDF 或待追加輪次敘述當現況。最新狀態看本頁、preflight／failure、continuation-authorization 及 proof。

## 持久私密重建與隔離

所有原件副本、H0／audit、暗題／覆蓋表、seed／匿名順序、實際 prompt／完整軌跡／輸出、helper sessions 及第一輪 review 完整 trace 都存：

`/home/chenkuichen/app/.tmp/harness-r1-private/rs13-20261113-rebuild/`

目錄 700、一般檔 600，不進 Git。既有登入只使用 symlink，沒有讀出或複製憑證。CLI arg0 暫存二進位 symlink 另依 CLI 管理；驗權限時不 chmod 其目標。

| 新封存材料 | 建立者與本輪證據 |
| --- | --- |
| 四原件、兩份可逆全文 | Pi t127；[materials.json](materials.json)，4／4 SHA 相符、來源前後不變、兩份 CP950→UTF-8→CP950 bytes 完全一致。 |
| H0／audit | 獨立 Codex t126，未寫變體／讀研究原件或暗題；[h0-freeze.json](h0-freeze.json)，三份未變規則的 33 段既有護欄。新 SHA 與舊版不同。 |
| 三張頁圖 | 主責以本任務 Chrome 從同一核准中文 PDF 重新擷取第 4／7／8 頁並目視；[derived-materials.json](derived-materials.json)。 |
| 新暗題／覆蓋表 | 獨立 Codex t128，未看新答案／寫變體；[hidden-freeze.json](hidden-freeze.json)，105 個細分測項／18 需求組，兩題可由原件核實、無待決歧見。沒有沿用舊 46 項答案。 |
| seed／匿名 mapping／留出順序 | Pi 在任何內容輸出前一次封存；[order-seal.json](order-seal.json) 只公開指紋，未用於執行／評分、未按結果選順序。 |

11 件共同材料重核全部相符，見 [common-input-readback.json](common-input-readback.json)。主責只核封存 bytes SHA／準備 metadata，沒有解析 hidden-tests／coverage／seed／mapping；保管者原件抽取終端可含原件數字，主責不是方法作者，沒有交給受測者。新受測 packet 沒有舊答案、舊候選或舊 session。

Read／Write 工具層的列明正負件不等於 OS 網路全面隔離。本輪沒有 WebSearch／WebFetch／MCP 或其他資料工具，也沒有以網頁／替代模型救場。

## 未跑、成本與交件

[runs.csv](runs.csv) 的十個事前位置全部 NOT_RUN／NOT_GRADED：r90 H0／H1／H2／Hc 四次均未跑；**r97 未執行**，因前置全文門未過，並非已判沒希望或預算用盡。兩次無計分 dry-run 不混進比較。沒有 H1/H2 方法、Hc 採否、匿名輸出分派、語意評分、方法勝者、教訓、L2b／L3、轉移或正式採用；未評不是零錯。

[可攜入口](START-HERE.md) 與 [方法卡](methods/offline-comparison.md) 是 BLOCKED 的候選閱讀包，保留既有流程與本輪限制；原件／H0／暗題／軌跡不隨包散布，claude.ai／ChatGPT 執行、平台接頭與成熟機制未驗。

[cost-ledger.json](cost-ledger.json) 已記本輪最新審前快照，承接 RS-12 proof v4 在 UTC 09:48:55 的 204.33 分鐘，再加主責連續牆鐘、所有新 helper 完整經過及全部 Claude 呼叫。排隊、等待、重疊、失敗、未獲選與複審均計，沒有重設或把未花預留算成已花。早先 354 分鐘僅是舊快照；實際新驗收前已重算約 378 分鐘。最後一輪複審與收尾還會扣，完整最後快照在 proof。

token／cache 為供應商回報的跨回合累計，不冒充唯一 context。已知標價等值與 unknown 分列，不當實際帳單；精確推論時間、全部實帳及本人主動分鐘 unknown。資源足夠也不能越過此次「全文失格就停、不再補跑」裁定。

本輪根據真實原生事件核失敗，另有五項製包／同源 argv-env 合成 regression、唯讀收據與封存核對、AST／JSON、完整 base diff whitespace、已知秘密樣式掃描、專案 `npm run verify:research`；兩項既有 wafer manifest／bridge KNOWN GAP 照列。這些不代替全文能力或研究比較。第二輪 Claude 看完整最終 diff；留下問題在 proof「已知待決」照列，不冒充比較公平性已證。

沒有改研究規則、其他 repo、共用設定，沒有上雲、建帳號、加購／新增付費 API、取行情、連 FinMind、碰正式機。Ready 依本票 Merge:on 會自動合併，因此只在最後複審與交件門完成後送這份停止收據。
