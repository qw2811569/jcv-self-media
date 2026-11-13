結果為 **BLOCKED：主責漏帶 RS-11 的 PDF 參數指引及四個環境變數，無計分驗收失格；未開始四臂比較，沒有方法優劣或轉移結論。**
本人不用補原件或重登；目前停止，修正提交需要追加複審，要不要再做一次無計分驗收由本人裁定，不自行補跑。

查核日：2026-11-13（星期五）。首輪受審 commit 為 `34b9154d79106395b90cb7de47839ab89b8a5240`，Claude 指出 1 blocker、1 major、3 minor；[處置表](review-disposition.md) 記錄補正。修正尚待新一輪複審，未送 Ready；原審前成本快照不是最後總帳。

## 這次完成什麼、在哪裡停止

正式製包器已加入角色可讀的 `INPUTS.json`，每件檔案都有完整相對路徑、型態及用途；prompt 先指向清單。唯一一次 dry-run 真正 Read 到清單，並依 `originals/` 的完整路徑呼叫兩份原 PDF，沒有再猜檔名或把目錄當檔案。

但主責沒有把 RS-11 已驗的「Read 原 PDF 不帶 pages」指示帶進 prompt。原生軌跡第 40、41 行的兩件呼叫均實際帶 `pages: "1-20"`，所以進入頁面渲染分支，兩份都回：

```text
pdftoppm is not installed. Install poppler-utils (...) to enable PDF page rendering.
```

原始完整錯誤及實際參數在 [preflight.json](preflight.json) 與 [更正收據](dry-run-correction.json)，完整軌跡留私密目錄。RS-11 早已記錄帶 pages 需要 pdftoppm；本輪沒有測不帶 pages 的原生文件入口，不能據此宣稱該能力不存在。三張頁圖雖可讀，不能替代原 PDF 與財報全文。做題者在 PDF 失敗後停止，沒有呼叫原 HTML 或解碼全文。主責收回原生事件後立即關閉後續派跑，沒有開始 H0、新候選、組合或評分，也沒有安裝工具／調整考場救場。

| 本輪真實驗收 | 結果與範圍 |
| --- | --- |
| 共用環境 | `shared-context.py check` PASS、revision 131；physical cwd／分支為本票，host 為開發機。 |
| 正式封包交接 | `INPUTS.json` Read 成功；10 件檔案集合與 manifest 完全相符，沒有符號連結。 |
| 工具與負件 | 原生工具只有 Read／Write；4 件讀取負件與 2 件寫入負件均拒絕。答案是本次真封存檔；舊 transcript 是本輪既有非內容 control 的真實紀錄，未冒稱讀取已遺失的 RS-12 transcript。 |
| 原 PDF | **兩件 pages=1-20 渲染呼叫均失敗**；不帶 pages 的原生入口 **NOT_TESTED**。 |
| 指定頁圖 | 3／3 原生 Read 成功，來自同一核准中文 PDF 第 4／7／8 頁。 |
| 財報全文 | **NOT_ATTEMPTED**；PDF 失敗後停止，不將本機轉碼成功當成做題者已讀。 |
| 技術完成與實驗合格 | CLI 回 `COMPLETE` 只指程序正常結束；[原生讀回](readbacks/dry-run.json) exit 2、`BLOCKED`，8 項來源／清單要求僅 4 項通過。 |

沒有宣稱所有負件串行，也沒有宣稱 OS 網路全面隔離。RS-11 的 `claude-acceptance.json` 已區分「無 pages 原生文件成功」和「有 pages 缺 pdftoppm 失敗」，`full-claude.py` 也明文要求不帶 pages。本輪落入已知失敗分支，是主責漏帶指引；另有四個環境變數遺漏，亦不符同設定要求。CLI 仍為 2.1.323，沒有證據顯示自動更新、檔案毀損或原生 PDF 能力消失。

證據：[停止收據](failure-receipt.json)、[考場結果](preflight.json)、[更正後實際 Read 事件摘要](readbacks/dry-run-corrected.json)、[本次 invocation](invocations/dry-run.json)。

## 追加裁定、遺失與重建

[重建及加碼裁定](rebuild-authorization.json) 逐字保存 app space Assistant t2d 在本對話代答的本人裁定，未獨立讀回 app space：

- RS-12 的 H0 與暗題封存因結案工作樹清理遺失，沒有備份，明文授權重新產生並封存。舊 H0、暗題、seed／mapping 指紋列 **LOST_NOT_REUSED（遺失，未沿用）**，不是沿用成功或 SHA 不符。
- 私密材料改放工作樹外的持久目錄，目錄 700、一般檔 600，不進 Git。
- 累計硬限由 300 提高至 **600 agent 分鐘**，已用照算；原八小時窗口由本次加碼取代。其餘題目、判準、次數、一條限域教訓及不改研究規則的要求不變。

最初缺件時的 `initial-blocked.md`、`reuse-readback.json`、`stop-receipt.json`、`budget-snapshot.json`、`checks.json` 都保留為**裁定前歷史快照**；其中 300 分鐘、八小時與等待備份描述不代表現況。`current-budget.json`、`checkpoint-*`、`exam-service-blocked.json` 也是依其時間戳保留的階段快照；最新停止原因看本頁與 `dry-run-correction.json`。

持久私密批次為：

`/home/chenkuichen/app/.tmp/harness-r1-private/rs13-20261113-rebuild/`

| 新建材料 | 建立者及證據 |
| --- | --- |
| 四件白名單原件副本、兩份全文轉碼 | Pi t127；[materials.json](materials.json) 記起訖、來源與副本 SHA、前後來源狀態。四件相符，兩份 CP950→UTF-8→CP950 的 bytes 完全相等。 |
| H0 及 audit | 獨立 Codex t126，沒有寫任何變體或讀研究原件／暗題；[h0-freeze.json](h0-freeze.json)。三份未變規則的 33 段既有護欄，逐字與行列定位核對；新 SHA 與舊版不同。 |
| 三張共同頁圖 | 主責以本任務 Chrome 從同一原 PDF 重新擷取，並目視標題、圖例與細帶；[derived-materials.json](derived-materials.json)。 |
| 暗題與覆蓋表 | 獨立 Codex t128，沒有寫變體或看新答案；回原件頁圖、指定頁 literal text 與財報核實後封存，[hidden-freeze.json](hidden-freeze.json)。兩題均 ELIGIBLE、無待決歧見；105 個細分測項／18 需求組，不是沿用舊 46 項封存，也沒有拿舊無效答案比較。 |
| seed、匿名 mapping 與留出順序 | Pi 在任何內容輸出前一次重建並封存，[order-seal.json](order-seal.json) 只公開指紋。內容未用於實跑或評分，沒有按結果挑順序。 |

11 件共同原件／衍生／H0 bytes 的再次指紋核對全部相符，見 [common-input-readback.json](common-input-readback.json)。暗題只做檔案指紋核對與準備 metadata 讀回，主責沒有解析 hidden-tests／coverage JSON；受測封包沒有答案、舊候選或舊 session。保管者原件抽取的終端畫面可能包含原件數字，主責不是方法作者，沒有把這些內容交給受測者。

## 服務控制的失敗也保留

起初兩次非內容控制都在 Read 後回 `403 Attention Required! | Cloudflare`，各自使用新 home；原計畫的一次非內容傳輸重試已消耗。兩次失敗、完整經過及供應商等值費用都保留於 [服務阻擋歷史](exam-service-blocked.json)，沒有當成免費或偷偷刪除。

[本人後續裁定](service-recheck-authorization.json) 允許最多再試兩次，間隔至少五分鐘。本輪額外**第一次**以 RS-11 驗收 invocation 的相同 argv 旗標順序與 `prepare.env(home, True)` 環境函式控制成功，Read／Write／主機讀回皆通過，第二次未使用。只有私密路徑與非內容 prompt 改變，憑證只連到既有檔案，未開啟其 bytes。見 [服務恢復收據](service-restored.json) 與 [原設定控制](invocations/rs11-control-1.json)。

成功服務控制直接呼叫 RS-11 `prepare.env`，但主責之後手抄 dry-run 的 env 時漏掉 `CLAUDE_CODE_DISABLE_AUTO_MEMORY`、`DISABLE_AUTOUPDATER`、`DISABLE_TELEMETRY`、`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`，因此先前聲稱 dry-run 環境相同是錯的。原生 init 的 `analytics_disabled:false` 也可旁證；完整環境未在原 invocation 留 snapshot，更正收據明列依執行碼 SHA 重建的範圍與限制。未將環境差異歸因為 PDF 錯誤或 403 根因。修正版 launcher 直接執行 RS-11 原函式並記實際 env，但尚未重新實跑。現在停在執行端交接失格，**不是等待 403 恢復**。

## 未跑與判定

[runs.csv](runs.csv) 保留十個事前計畫位置，全部 `NOT_RUN／NOT_GRADED`。唯一無計分 dry-run 不算進比較。

- r90 H0／H1／H2／Hc 四次作答均未執行；提案作者、組合者均未啟動。
- **r97 未執行**，原因是前置執行交接失格，不是已評為無希望、原生 PDF 能力不存在或預算用盡。
- 四份輸出與 Hc 不存在，暗題沒有開來評分；嚴重錯誤與覆蓋填 null／未評，不能寫零錯。
- [scorecard.json](scorecard.json) 判 BLOCKED；沒有方法勝者、L2b、限域教訓、轉移、L3、收益、正式採用或規則更改。

可攜閱讀入口在 [START-HERE.md](START-HERE.md)；[方法卡](methods/offline-comparison.md) 是既有流程的候選卡，狀態 BLOCKED，沒有宣稱成熟方法或聊天平台已驗。原件、H0、暗題與完整軌跡不隨文字包散布。

## 成本、驗證與交件界線

[cost-ledger.json](cost-ledger.json)、[pre-review-budget.json](pre-review-budget.json) 是**審前快照**：承接 RS-12 proof v4 在 UTC 09:48:55 的 204.33 分鐘，加持續主責牆鐘、全部新 helper 完整經過及四次非內容／無計分 Claude 呼叫。沒有重設、暫停等待或重複加入舊未花預留。審前約 319.85／600 分鐘；剩餘不是保留額度，最後複審與收尾仍會扣，最終值在 proof。

四次 Claude 呼叫的已知 list-price equivalent（標價等值）合計約 US$0.188，**不是全部角色的實際帳單**；Pi／Codex 的可取得 token metadata 分列，未知價格、精確推論分鐘、實際帳單與本人主動分鐘仍為 unknown。累計 token 含跨回合重複輸入／cache，不冒充單一 context 大小。

本輪檢查包含正式 producer 首輪四項、補正後含同環境對照的五項合成 regression checks、真實 dry-run 的失敗→BLOCKED 收據、唯讀收據核對、Python AST、JSON unique keys、已知秘密樣式掃描及 `npm run verify:research`。合成測試只證清單／分題／不覆寫／STOP 行為，不冒充實際原件能力；專案檢查也不等於實驗通過。完整檢查收據見 `delivery-checks.json`，私密 log 有 SHA；既有 wafer 缺歷史 manifest／bridge 的兩個 KNOWN GAP 照列。

沒有修改共用設定、其他 repo 或研究規則，沒有上雲、建帳號、新增付費 API、取行情、連 FinMind、碰正式機、讀出或複製憑證。沒有安裝 pdftoppm 或在失格後補跑。

唯一一輪 Claude read-only 複審已記在原受審 commit，問題與補正見處置表。首輪額度已用完，修正後不能冒稱已覆核或送 Ready；需 Assistant 追加輪次。最新 PR、proof 與完整成本由 proof／Herdr 記錄。Ready 依 Merge:on 會自動合併，因此未通過修正版複審前不觸發。
