# 本次收錄驗證紀錄

驗證日期：2026-11-12（星期四）。環境為指定 Herdr 工作樹，CPython 3.12.3、Node.js v24.13.1；共用環境檢查 PASS，revision 129。這是歷史收錄與可恢復性驗證，未重新採納投資結論。

## 已完成

|指令或核對|本輪結果|證明範圍|
|---|---|---|
|`python3 research/scripts/research/validate_ledger.py stock-reports/2026-09-15-wave-candidates/corpus`|PASS，23 筆|原案帳本格式、必填欄位與來源狀態|
|同一指令對 `corpus/evidence-closure`|PASS，626 筆|證據閉環帳本格式，不升級原 claim 狀態|
|`validate_ledger.py --datalock` 對上述兩份 `pipeline/data-lock.json`|均 PASS|資料鎖 schema 與 override 規則|
|`validate_ledger.py --dates` 對本次 Markdown 與兩份根入口；歷史 `reviews.md` 依 PLAYBOOK 豁免|PASS|完整日期／星期核對，包含匯入文件|
|`python3 research/scripts/research/test_validate_ledger.py`，包含在下列 research 檢查中|PASS|既有 validator 的正反例自測|
|`npm run verify:research`|PASS；匯入前 main 基線亦 PASS|原 repo 的研究檢查；本次沒有改 gate 或增豁免。舊 wafer 等既有 KNOWN GAP 照原檢查揭露|
|`node --test stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/score-engine.test.mjs stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r91-q4-audit/catalyst-evidence.test.mjs`|18／18 PASS|本案既有計分與證據契約測試，不代表今日估值成立|
|`python3 stock-reports/2026-09-15-wave-candidates/corpus/admission/archive.py`|PASS；687 個收錄來源檔、25 個 HTML 共 40 處遮罩|收錄版指紋、兩套帳本／資料鎖與本次回條|
|同程式 `--restore-to .tmp/rs1/restored`|PASS；完整 1,832 檔、418,765,085 bytes，逐檔 Git blob 與 SHA-256 一致|不接觸退役資料的精確恢復|
|同一恢復命令再跑|如預期拒絕，exit 1，`恢復目的地已存在`|防止覆寫現有恢復目錄|
|恢復後執行 `pipeline/build-market.py --root <恢復的 market-wide> --output <該目錄>/rebuilt`|exit 0；1,975 檔、60 組|使用固定輸入重算歷史全市場描述統計|
|`pipeline/verify-market.py --root <同上> --derived <同上>/rebuilt --receipt .tmp/rs1/market-verification.json`|PASS，144,122 checks、failure_count 0|既有獨立 Decimal 算式及來源驗證，`economic_assumptions_verified: false`|
|本機瀏覽器開啟 `exports/valuation-lab.html`|桌面 1280×800、手機 390×844；輸入與重設正常，無整頁橫向溢出|本輪有限的報告呈現與互動抽查；預設 72.27×30＝2,168.10，修改 EPS 為 80 時顯示 2,400.00|
|瀏覽器擷取互動報告的 rendered text，再跑 `validate_ledger.py --dates`|原頁首日期少星期而 FAIL；報告及模板補齊後重跑 PASS|實際畫面日期格式，另與 Markdown 檢查分列；不變更研究數字|

實際指令輸出、截圖、來源比較與提交前秘密掃描／容量檢查放在本任務的 Proof artifact；這些暫存證據不進 Git。

提交前對全部 staged 檔案內容執行 12 類秘密樣式掃描，命中數為 0；容量與修改範圍檢查通過。另做的 `git diff --cached --check` 因 50 份匯入來源原有的行尾空白等格式回 exit 2；為保留遮罩 HTML 與原始擷取文字，未清洗這些歷史 bytes。新寫的收錄工具、說明與根入口通過相同空白檢查；這項格式結果不冒稱全綠。

## 重建差異，保留而不掩飾

完整備份恢復逐位元組一致；重新執行程式產生的輸出則不能全部宣稱位元組一致。`stocks.json`、`stocks.csv`、`research-queue.json`、`all-industries.md` 這 4 份與歷史備份完全相同。

其餘 3 份：`industries.json` 與 `industries.csv` 有浮點尾數差異，例如總成交額的 `1079169489.0499997` 與 `1079169489.05`；`manifest.json` 新增當前 raw 內既有 `source-manifest-supplement.json` 的 hash。獨立驗證器通過不代表這 3 份的所有 bytes 相同。本次沒有改寫舊輸出、改容差或把差異刪掉；精確歷史版本仍從固定備份恢復。

## 尚未證明

- 沒有刷新外部行情、籌碼、財報或券商原始假設；全部研究結論仍待重驗。
- 沒有重跑全部追加輪次的模型、跨 repo producer、P3 節目或 P4 課程流程，也沒有更新其正式引用。
- 沒有證明歷史網站／Notion／Artifact 現在的交付狀態；當年 PASS 只留作歷史證據。
- 沒有使用本機 Python 版本冒充 `research/REPRODUCIBILITY.md` 所釘的 CPython 3.9.6 模型建置環境；本次僅執行明列的標準函式庫流程與既有測試。
- 沒有觸碰退役工作樹或重新讀取未遮罩原檔；原檔位置以 APP-8 的前置 brief 為依據。
- PR 合併前不宣稱已進 main；正式引用仍需本人接受合併後的完整 commit SHA。

## RS-71 現行收錄驗證（2026-11-27）

歷史清單在 PR #113 的 head 有 26 筆 `keep` 指紋不符；`origin/main` 為 0 筆。本輪新增固定版本的覆蓋清單 `current-rs71-v1.json`，逐筆核准這 26 筆，並納入凱基遮罩版與重簽收據；歷史清單、固定備份與 restore 程式都沒有改。舊回條綁定舊版驗證器，會被 `check-research-artifact-consistency` 判為過期，因此逐位元組移存為 `admission-verify-report-20261112.json`；`verify_report.json` 改放現行回條。

|指令|結果|
|---|---|
|`python3 …/admission/archive.py`|PASS：687 筆保留、26 筆核准替換、2 筆現行新增、1,145 筆在備份、40 處歷史遮罩、凱基 1 處遮罩；兩套帳本、data-lock 與新版回條全部通過|
|`python3 …/admission/test_archive.py`|38 項通過，涵蓋竄改、缺檔、symlink／目錄、回退成舊版、清單異常、凱基 gate、回條與 restore 契約|

沒有執行真實 restore，因為固定備份含凱基遮罩前的舊 blob；restore 契約只用靜態比對與合成測例驗證。

### 第 2 輪修正（同日）

- 預設驗證不再讀 PR commit `a100776` 的 tree，改由清單釘定的 SHA-256／大小／blob 逐檔核對；祖先與 blob 稽核改為選用的 `--audit-provenance`。從成品提交以 `git archive` 匯出、沒有 `.git` 的副本，預設驗證通過。
- 凱基 `verify.mjs` 先由 Python 對收據的 `verifier_sha256`，不符時不呼叫 subprocess。
- `--write-receipts` 先備妥兩份回條再寫；第二份前置輸入無效時兩份都不寫。
- `test_archive.py` 48 項通過。
