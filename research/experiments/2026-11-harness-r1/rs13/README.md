結果為 **BLOCKED（Claude 考場服務回傳 403）**；尚未進入做題，沒有方法優劣或跨案轉移結論。
本人需要恢復既有 Claude 考場存取並裁定是否再驗一次非內容連線，或指定以此停止收據結案；已在對話提出選項，目前未送 Ready。

## 本人追加裁定與歷史處置

[重建及加碼裁定](rebuild-authorization.json) 逐字保存 app space Assistant t2d 在本對話代答的本人裁定，未獨立讀回 app space：舊 H0 與暗考題封存因工作樹合併後清理而遺失，沒有備份，因此明文授權重建；舊指紋列為 **LOST_NOT_REUSED（遺失，未沿用）**。做題階段累計硬上限由 300 提高到 **600 agent 分鐘**，已用照算；原八小時窗口由此次加碼取代。其他研究判準、題目、次數、一條限域教訓及不改規則的要求不變。

最初缺件停止的紀錄保留於 [initial-blocked.md](initial-blocked.md)、`reuse-readback.json`、`stop-receipt.json`、`budget-snapshot.json`、`checks.json`，均為此次追加裁定之前的歷史快照，不能拿來當現在的上限或狀態。

## 已完成的重建

所有私密材料改放工作樹外的持久目錄：

`/home/chenkuichen/app/.tmp/harness-r1-private/rs13-20261113-rebuild/`

目錄 700、一般檔案 600。原件副本、H0/audit、seed／匿名順序、兩次非內容控制的完整軌跡、helper sessions 均留此處，不進 Git。既有登入僅使用 symlink，沒有開啟或複製憑證 bytes。

- **原件**：[materials.json](materials.json) 記 Pi 保管者 t127 的起訖、身分、四件白名單來源與副本 SHA、來源前後狀態。四件全相符；兩份財報以 CP950 嚴格解碼成 UTF-8 全文，反編碼回原 bytes 完全一致。
- **H0**：[h0-freeze.json](h0-freeze.json) 記獨立 Codex 保管者 t126 的新附件及 audit 指紋。從三份未變動規則摘錄 33 段既有護欄，核逐字、行列定位及前後來源 SHA；保管者沒有寫變體、讀研究原件或暗考答案。新 H0 SHA 與舊版不同，不能稱原封存沿用。
- **共同頁圖**：[derived-materials.json](derived-materials.json) 固定兩份全文與本輪 task Chrome 原 PDF 第 4／7／8 頁截圖。主責已目視三張完整頁圖；這不等於做題者的原生 Read 驗收。
- **匿名順序**：[order-seal.json](order-seal.json) 記 Pi 一次產生的新 seed、r90 匿名 mapping 與 r97 六次順序指紋。內容仍封存，沒有按結果挑順序，尚未用於作答或評分。

**暗考題／覆蓋表尚未重建**：考場服務受阻後沒有再啟動評分保管者，避免繼續消耗額度；不得把新 seed 的封存誤稱暗考題完成。

## 這次為何又停

[exam-service-blocked.json](exam-service-blocked.json) 與兩份 `invocations/` 保存真實程序／供應商回報。首次 `control` 為非研究內容正件，Read 合成文字後程序 exit 1，回 `Failed to authenticate. API Error: 403 Attention Required! | Cloudflare`。原計畫允許的一次非內容傳輸重試以全新 home `control-retry` 執行，同樣 Read 後回傳 403、exit 1。兩次完整經過時間及 API 等值已入帳，沒有當成免費或成功。

這是服務傳輸拒絕，不是已證考場隔離失效，也不是一份研究作答作廢。兩次只公開合成材料與安全 metadata；完整軌跡在私密目錄，沒有印憑證。STOP 已保留兩次失敗，禁止繼續派跑；沒有第三次連線嘗試。原件與 H0 保管者只完成已開始的有界工作後結束。

## 製包器修正的驗證範圍

`prepare-role.py` 已加入包內 `INPUTS.json`，列角色所有可讀檔案的相對路徑、型態、用途、SHA；清單自身由外部 manifest 固定 SHA，避免自我雜湊循環。prompt 先明確指向此檔，再要求按清單 Read。`runner.py` 沿 RS-11 同版本／設定與 Read／Write 工具限制，承接累計時間及持久路徑，拒絕重用角色／home、封包漂移與 STOP 後派跑。

[checkpoint-checks.json](checkpoint-checks.json) 記四項合成 regression checks：每件可讀檔都能由包內清單找到、不同題材料不混入、不覆寫既有角色、STOP 前拒絕建角色。這些測試通過，**但修正版正式製包器尚未以原生 Claude dry-run 驗收**，不能以 fixture 或 AST 通過替代。

`npm run verify:research` 本次 exit 0，仍有兩項既有 wafer 歷史 manifest／bridge 收據缺口。它是 repo 檢查，不是比較實驗證據。

## 時間、後續門與未證明

[current-budget.json](current-budget.json) 承接 RS-12 proof v4 在 UTC 09:48:55 的 204.33 分鐘，加持續主責牆鐘、兩位 helper 的完整經過及兩次控制失敗。沒有重設已用時間，等待與重疊不扣。即時餘額會繼續下降，恢復前須重算；精確推論分鐘、實際帳單 unknown。前版五分鐘未花預留沒有重複加為已花。

恢復後仍須：獨立保管者重建暗考題／覆蓋表並先封存 → 同一正式製包器及新 home 的無計分 dry-run，核原 PDF 與財報全文的 Read 事件及答案／舊 transcript 負件 → r90 H0、新 H1/H2 作者及各臂、新 Hc 組合與實跑 → 四輸出及方法凍結 → 匿名 Codex 回原件評分 → 只有條件成立且預算足夠才 r97。每次十五分鐘、累計六百分鐘、不因輸入／隔離作廢再開第三輪的限制仍有效。

- dry-run、研究作答、方法作者、組合者、語意評分均 **NOT_RUN**。
- **r97 未執行**。
- 沒有方法勝者、教訓、方法卡實證、聊天平台可用性或跨案轉移證據。
- 尚未執行唯一一輪 Claude 公平性複審，尚無 PR／proof／Ready；不以 Ready 觸發自動合併未完成實驗。
