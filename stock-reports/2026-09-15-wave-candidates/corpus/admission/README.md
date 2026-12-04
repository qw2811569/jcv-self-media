# 本次收錄的來源、取捨與恢復方式

收錄日期：2026-11-12（星期四）。這是歷史資料歸檔，不是新的研究結論或時效驗收。MB 一律為 1,000,000 bytes，容量是檔案未壓縮總量，不以 Git 壓縮率掩飾大小。

## 固定來源

- 起點 `origin/main`：`9b29e079db864dd293d53ce5ff115a6a7159c349`。
- 已提交分支 `feat/ep50-editorial-workflow`：`3479166a3c14278f4f6669a89040543e186bc0f9`。
- 完整遮罩備份 `backup/self-media-stock-reports-20261111`：`0a2b256beb67b519a8c05fd369912b2da8ebef20`。

備份完整包含已提交分支的 290 個檔案，另增加 1,542 個，並更新 18 個同路徑檔案；沒有僅存在已提交分支的檔案。本次以完整備份為收錄來源，避免回退修正或放回未遮罩的來源版本。逐檔來源、分類、取捨、Git blob（檔案內容的固定識別碼）、SHA-256（檔案指紋）與容量見 [source-files.json](source-files.json)。

## 波段案的分類與容量

|來源|分類|檔數|bytes|MB|
|---|---|---:|---:|---:|
|已提交分支|研究文件、帳本與報告|124|3,532,697|3.533|
|已提交分支|程式與模板|27|366,794|0.367|
|已提交分支|原始資料|138|51,993,372|51.993|
|已提交分支|輸出成品與畫面證據|1|32,342|0.032|
|完整遮罩備份|研究文件、帳本與報告|558|18,938,102|18.938|
|完整遮罩備份|程式與模板|103|901,416|0.901|
|完整遮罩備份|原始資料|1,101|362,199,224|362.199|
|完整遮罩備份|輸出成品與畫面證據|70|36,726,343|36.726|

分類按用途：Markdown、ledger 與研究模型／判讀 JSON 屬研究文件；Python、JavaScript、Swift 與 HTML 模板屬程式；API 回應、原件 PDF、來源 HTML、擷取文字與壓縮快照屬原始資料；圖像、瀏覽器畫面、預覽 HTML、derived 表與執行 log 屬輸出。每個來源檔只計一次；原始發行人的 PDF 不是本案自行撰寫的報告。

## 本次收什麼

|分類|收錄檔數|來源 bytes|說明|
|---|---:|---:|---|
|研究文件、帳本與報告|558|18,938,102|全部收錄。|
|程式與模板|103|901,416|全部收錄。|
|原始資料|25|7,908,465|保留指定遮罩版 HTML。|
|輸出成品與畫面證據|1|24,842|保留小型研究互動報告；其他大型輸出留在固定備份。|

共收錄 687 個來源檔，另附本次索引、逐檔清單、恢復程式與收錄回條；1,145 個原始資料／輸出檔不再複製進 main，固定備份內仍完整保留。所有研究文件、ledger、程式、來源 manifest 及本案互動報告都收錄。備份中沒有超過 50 MB 的檔案；本次新增檔案總量須以實際 diff 再驗，門檻是總量小於 150 MB、單檔不超過 50 MB。

省略檔案的共同理由是另有固定、可逐位元組恢復的遮罩備份，不是假定今天重新下載外部網站就會得到相同內容。新聞、申報與 API 來源也保留在原有來源帳本、各輪 source manifest 及 README；原來源日後可能修訂或失效，恢復歷史必須用固定 commit。不能確定重新產生的輸出，一樣從備份恢復，不虛稱可重建。

## 遮罩與原檔位置

**密鑰已遮罩**：25 個 HTML 共 40 處 `[REDACTED-…]`，全部保留備份的遮罩版，沒有改回原值；逐檔清單中的 `redaction_markers` 記錄各檔遮罩數量。

未遮罩原檔的保存位置是 `/home/chenkuichen/app/.retired/20261008/self-media/stock-reports/2026-09-15-wave-candidates/` 下的同名相對路徑。這個位置來自前置 Herdr 任務 APP-8 的 brief；本案沒有進入、讀取或修改退役資料夾，沒有重新驗證其實體內容。正式取用與恢復一律使用遮罩備份，不使用退役原檔。

## 歷史文件與檢查回條

研究數字、模型參數、ledger 狀態與原有結論不因本次收錄而升級。原有 `corpus/reviews.md` 原樣保留；其他 Markdown 只整理日期／星期格式，共 1,661 處，另將 2 處故意非法日期測例改成中文描述，避免把測例當成真實日曆日期。互動報告與模板也各補一處頁首日期的星期，不改模型數字或 25 個遮罩 HTML。完整原文仍可從備份恢復；逐檔清單同時保存來源與收錄版的指紋，修改過的檔案不宣稱位元組相同。

兩份舊 `pipeline/verify_report.json` 原樣保存為各自的 `historical-verify-report.json`。現行 `verify_report.json` 由 `archive.py --write-receipts` 產生，只證明本次收錄檔案、遮罩與帳本格式；歷史網站、模型及 native delivery 的舊 PASS 不能冒充本輪重跑成功。未更動共用 gate 或加入豁免。

## 如何核對與恢復

從 repo 根目錄執行；不需秘密，也不需進入退役目錄。先下載固定備份的 tree：

```bash
git fetch --filter=blob:none origin backup/self-media-stock-reports-20261111
python3 stock-reports/2026-09-15-wave-candidates/corpus/admission/archive.py
python3 stock-reports/2026-09-15-wave-candidates/corpus/admission/archive.py --restore-to .tmp/wave-source-snapshot
```

### 現行收錄驗證（RS-71，`rs71-v1`）

預設的 `archive.py` 不再只比對歷史 `source-files.json`。它讀固定版本的薄覆蓋清單 [current-rs71-v1.json](current-rs71-v1.json)，驗證器內釘有該清單與歷史清單的 SHA-256；版本、指紋或結構不符時，在開任何收錄檔之前就失敗。

- 歷史 687 筆 `keep` 中，26 筆改驗核准的新指紋，其餘 661 筆照歷史 `admitted_sha256`。每筆替換列出歷史 SHA、新 SHA、大小、Git blob、依據 commit 與納入理由。預設驗證不讀 Git：PR 依 `MERGING.md` squash 後，`pinned_commit`（`a100776`）與依據 commit 可能不在 main 的歷史裡，所以預設只用清單釘定的 SHA-256、大小與 blob 逐檔核對成品。仍有 PR 歷史物件時，可加 `--audit-provenance` 另查新 blob 是否等於 `pinned_commit` 同路徑 blob、依據 commit 是否為其祖先。
- 26 筆中，18 筆是 `restored_backup_bytes`：新指紋必須等於歷史清單同列的 `source_sha256`／`source_blob`，也就是固定遮罩備份的原位元組（撤回收錄時的星期格式改寫，供 929 SHA 閘門核對）。另 8 筆是 `reviewed_update`，即 PR #113 的程式或資料更新，逐筆寫明依據。歷史遮罩檔不得列入替換；25 個 HTML 的 40 處 `[REDACTED-` 照原規則計數。
- 新增 2 筆：凱基遮罩版 `market-wide/raw-new/kgi-h1-results.html` 和重簽收據 `pipeline/kgi-h1-resign/receipt.json`。驗證會比對收據與歷史 `backup` 列的舊 SHA／blob／大小，要求成品恰有一處 `[MASKED-CSRF]`。收據本身須等於現行清單釘定的 SHA，`verify.mjs` 須先在 Python 對上收據的 `verifier_sha256`，不符就不啟動 Node；通過後才用 Node 執行 `verify.mjs`；Node 缺失或驗證失敗都會擋下。歷史 `backup` 列仍指向舊 blob，不能冒充新遮罩版。
- 兩套帳本與 data-lock 照舊執行。2026-11-12 收錄時的兩份 `pipeline/verify_report.json` 綁的是舊版驗證器，已逐位元組保存為各自的 `pipeline/admission-verify-report-20261112.json`，驗證器釘有其 SHA-256。現行回條沿用慣例路徑 `pipeline/verify_report.json`，綁定驗證器、兩份清單、凱基收據、帳本輸入、`historical-verify-report.json` 與上述舊回條；狀態為 `PASS_ARCHIVE_CUSTODY_CURRENT`，`historical_result_rerun` 仍為 `false`。預設只比對，不寫檔；只有 `--write-receipts` 會改寫現行回條：要先通過全部驗證，並在記憶體備妥兩份回條（含兩份舊回條指紋與全部輸入）後才開始寫；任一份前置輸入無效時兩份都不寫。
- 負例測試：`python3 stock-reports/2026-09-15-wave-candidates/corpus/admission/test_archive.py`。測試在暫存目錄複製本案後逐項竄改；其中一項在沒有 `.git` 的隔離副本跑預設驗證。restore 契約、回退與 `--audit-provenance` 的測例需要本機有 `origin/main`、`5b5144b`、`a100776` 與固定備份 tree。

**歷史 restore 照舊重播固定備份當時的 bytes**，只讀歷史清單，不讀現行覆蓋清單。固定備份裡的凱基 `kgi-h1-results.html`（blob `341aedc9`）是遮罩前版本，含匿名防偽欄位原值，歷史標記 `exact-masked-snapshot-in-backup` 與實況不符。restore 產出的副本不得交付或提交。歷史 refs、備份與快取的處置另案處理。

恢復程式只允許寫入本 repo 的 `.tmp` 新目錄，既有目錄會拒絕覆寫。它先核對固定 commit 的完整 tree，再逐檔驗 Git blob、byte length 與 SHA-256；完整快照有 1,832 個檔案、418,765,085 bytes。部分下載的 clone 會由 Git 按需抓取檔案；首次恢復需要網路與約 419 MB 空間，另需 Git 物件儲存空間。後續全部從固定快照重算，不取用即時行情。

已查明可從固定輸入重算的全市場描述統計：

```bash
python3 .tmp/wave-source-snapshot/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/build-market.py --root .tmp/wave-source-snapshot/stock-reports/2026-09-15-wave-candidates/corpus/market-wide --output .tmp/wave-source-snapshot/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/rebuilt
python3 .tmp/wave-source-snapshot/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/verify-market.py --root .tmp/wave-source-snapshot/stock-reports/2026-09-15-wave-candidates/corpus/market-wide --derived .tmp/wave-source-snapshot/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/rebuilt --receipt .tmp/wave-market-verification.json
```

這兩支僅使用 Python 標準函式庫；實際重建結果與限制見 [本次驗證紀錄](validation.md)。其他歷史程式可能使用舊課程路徑、跨 repo 相依或套件，不宣稱全部可直接執行；先恢復快照、看各子案 README 與程式參數，輸出仍放 `.tmp`。不得為了重跑去改 `podcast/`、`lecture/` 或退役資料。

## 同期 6862 案盤點，不在本次修改範圍

|研究案／來源|研究文件 檔／bytes|程式 檔／bytes|原始資料 檔／bytes|輸出 檔／bytes|總量 MB|
|---|---:|---:|---:|---:|---:|
|6862 個股／main|28／766,317|14／321,735|70／5,461,396|15／16,867,639|23.417|
|6862 個股／已提交分支|28／766,317|14／321,735|70／5,461,396|15／16,867,639|23.417|
|6862 個股／完整遮罩備份|48／824,273|15／322,359|70／5,461,396|15／16,867,639|23.476|
|6862／3357 族群／main|10／389,946|5／84,914|0／0|15／15,325,601|15.800|
|6862／3357 族群／已提交分支|10／389,946|5／84,914|0／0|15／15,325,601|15.800|
|6862／3357 族群／完整遮罩備份|10／389,946|5／84,914|0／0|15／15,325,601|15.800|

個股案的備份比已提交分支多 21 個檔案、58,580 bytes（研究文件 20 個、程式 1 個），都在 `verification-archive-2026-08-10/`，沒有覆寫原分支的檔案；main 與已提交分支的既有檔案相同。族群案兩來源及 main 完全相同。依本任務「不改其他研究案」，這 21 個備份檔只留原備份，不另匯入或改寫 6862 的索引。

## P3／P4 引用

PR 尚未合併前，這份只是待收錄候選。本人接受合併後，才以 main 的完整 commit SHA 加上本案檔案路徑與 claim_id 引用；P3／P4 在自己的 repo 製作，不再沿用下方歷史索引的舊課程入口或網站交付聲明。資料截至日仍逐項以原始 ledger、data-lock 與各輪模型為準，使用前須重驗。

## FinMind 週日維護窗：五支抓取程式只經守門腳本執行（RS-74，2026-12-04（星期五）裁定）

FinMind 每週日 00:00 至 07:00（Asia/Taipei）維護；窗內的失敗算維護，不算程式錯誤。下列五支程式逐位元組收錄（`source-files.json` 的 `required-program`，指紋不變），原檔不加時間檢查：

- `stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/collect-market.py`
- `stock-reports/2026-09-15-wave-candidates/corpus/evidence-closure/fetch-market.py`
- `stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/fetch-comparison-flow.py`
- `stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/fetch-prices.py`
- `stock-reports/2026-09-15-wave-candidates/corpus/sep-dec-outlook/refresh-market.py`

不論是否在維護窗、不論何時，重跑一律從 repo 根目錄經守門腳本執行，路徑照上列整段複製，參數照原本：

```bash
python3 research/scripts/research/run_finmind_guarded.py <上列程式路徑> [原本的參數]
```

守門腳本在每次 FinMind 請求前（含重試與自動轉址）以台北時間檢查；窗內不送出，送出後才進窗的失敗也改報「維護中」，以 exit 75 停下並說最早可再跑的時間（當天 07:00）。其他來源不受影響。這是文件規定，沒有技術強制：直接執行原檔不會經過檢查，所以不支援直接執行（07:00 後也一樣經守門腳本）。本節不改收錄清單、覆蓋清單、指紋或歷史回條。
