# 研究入口

`qw2811569/jcv-self-media` 是個股與族群研究的唯一正本。新研究、更新與研究證據都在這裡維護；P3 節目與 P4 課程引用同一份研究，不另養一份底稿。

本機工作資料夾是 `/home/chenkuichen/app/jcv-self-media`，Herdr 任務前綴為 `RS`，新任務使用獨立工作樹。`main` 是正式分支；研究分支與 PR（待審查的變更提案）尚未合併前，都只是候選版本。2026-11-12（星期四）之後的 `RS` 任務都併進研究主線 `research/entry-20261112`（`main` 另收過 #49 波段研究、#107 資料封存索引、#108 CI 設定），還沒併回 `main`，所以照候選處理；反過來，`stock-reports/2026-09-15-wave-candidates/` 目前只在 `main`，這條分支上的連結要等兩邊合併才打得開；遠端這條分支和 `portable-src/*` tags 不可刪，製包與檢查靠它們驗來源。日常維護要跑什麼見 [維護頁](docs/maintenance.md)。

本入口更新於 2026-11-12（星期四），落實本人於 2026-11-11（星期三）選定的方案 A；原始歸屬決議見 [P1 研究歸屬決議](https://github.com/qw2811569/portfolio-dashboard/blob/main/docs/decisions/2026-08-04-research-corpus-belongs-to-self-media.md)。舊研究區 `test-research` 待另案退役，本次沒有搬移或刪除資料。

## 資料放哪裡

| 位置 | 用途與更新邊界 |
| --- | --- |
| [`research/PLAYBOOK.md`](research/PLAYBOOK.md) | 完整研究流程與資料格式的權威說明；`research/scripts/` 是共用驗證工具，不放個案底稿。 |
| `stock-reports/<report-id>/corpus/` | 個股與族群研究的底稿、來源、數字帳本與審修證據。 |
| `stock-reports/<report-id>/` | 該案的報告與呈現程式；`exports/` 放輸出成品，實際清單記在該案 INDEX。 |
| [`INDEX.md`](INDEX.md) | 既有研究清單與歷史內容索引；開案與收件時同步更新研究清單。 |
| [`podcast/`](podcast/) | 搬到 P3 前的歷史節目內容，停止更新；新節目在 `jcv-podcast` 維護。 |
| [`lecture/`](lecture/) | 搬到 P4 前的歷史課程內容，停止更新；新課程在 `jcv-courses` 維護。 |

`podcast/`、`lecture/` 內的舊入口、工具與路徑只供追溯歷史，不能當成現在的製作入口。這次只標明用途，不搬、不刪，也不修改裡面的內容。

新案命名沿用 `stock-reports/YYYY-MM-DD-<topic>/`，日期是開案日，主題用小寫英文、代號與連字號。個股可用 `2026-11-12-3711-ase-update`，族群可用 `2026-11-12-power-inductor-sector`。這兩個只是命名範例；同主題已存在時先續建，不能為了換日期就另開一份正本。新案在 `corpus/INDEX.md` 明列「個股版」或「族群版」，族群版還要依 PLAYBOOK 記錄成員納入與排除理由。

## 開一份新研究

以下指令都從本 repo 根目錄執行。先讀 [PLAYBOOK](research/PLAYBOOK.md)，並搜尋 [`INDEX.md`](INDEX.md) 與既有 `corpus/INDEX.md`，確認是否已有同主題；續建前先查舊值與資料日期。

```bash
cd /home/chenkuichen/app/jcv-self-media
rg -n --glob 'INDEX.md' '3711|日月光' INDEX.md stock-reports
```

搜尋詞換成當次標的。確定是新案後，在 Herdr 的 `RS` 任務工作樹內建立資料夾；以下只示範命名，不代表已有研究成果：

```bash
report_id=2026-11-12-3711-ase-update
mkdir -p "stock-reports/$report_id/corpus/pipeline"
```

依 PLAYBOOK Phase 0 建立 `corpus/INDEX.md`、`coverage.md`（逐項要求與證據的對照表）與 `entity-map.md`（公司關係圖）。接著依各階段建立 `pipeline/sources.jsonl`、`pipeline/sources.md` 與 `pipeline/data-lock.json`；`sources.md` 必須有一行 `ledger_count: N`，其中 N 要等於實際帳本筆數。`reviews.md` 留在該案 `corpus/`，只追加審修紀錄。不要複製缺少現行 schema 的舊案當模板。

claim ledger 是「每個主張對應哪份來源」的帳本，格式與狀態依 PLAYBOOK，不能用空帳本宣稱通過。填入真實資料後執行：

```bash
python3 research/scripts/research/validate_ledger.py "stock-reports/$report_id/corpus"
python3 research/scripts/research/validate_ledger.py --datalock "stock-reports/$report_id/corpus/pipeline/data-lock.json"
python3 research/scripts/research/validate_ledger.py --dates "stock-reports/$report_id/corpus/INDEX.md" "stock-reports/$report_id/corpus/coverage.md" "stock-reports/$report_id/corpus/entity-map.md"
python3 research/scripts/research/test_validate_ledger.py
npm run verify:research
```

`--dates` 的檔案清單要補上本次所有含日期的交付文件；既有 `reviews.md` 歷史內容依 PLAYBOOK 豁免日期格式，其他檢查照跑。完整日期寫成 `YYYY-MM-DD（星期X）`，只有月份或季度的來源不能猜出某一天。把每次指令、結果與缺口記在該案 INDEX 的驗證紀錄；任一關失敗就停止交付，不能把「只有格式通過」寫成「研究正確」。

模型重建另依 [`research/REPRODUCIBILITY.md`](research/REPRODUCIBILITY.md) 的 Python 版本、相依套件與平台限制執行；上述 ledger 與日期檢查不代表已重算模型。PLAYBOOK 的研究步驟與格式繼續沿用，但舊 Qwen／GLM 派工及 Desktop 路徑不代表現在可以啟用；當次分工與審查以目前 Herdr 任務及本人最新裁示為準。

## 交給 P3 節目與 P4 課程

P3、P4 各自在自己的 repo 製作節目或教材。交接時提供以下資訊，讓接手者能找到同一版研究：

- repo：`qw2811569/jcv-self-media`，正式引用使用已合併進 `main` 的完整 commit SHA，也就是 Git 對該版本的固定識別碼。
- 路徑：`stock-reports/<report-id>/corpus/INDEX.md`，以及實際引用的報告或底稿檔案。
- 定位：原文段落或 `claim_id`，連同資料日期、口徑、限制與研究狀態；`ACCEPTED-PARTIAL` 的缺口必須一起交付。
- 時效：本次資料截至日、必須重驗的日期及事件條件；接手前先確認仍適用。

固定版本的連結格式為 `https://github.com/qw2811569/jcv-self-media/blob/<完整commit-sha>/stock-reports/<report-id>/corpus/INDEX.md`。在 P3 的製作筆記或 P4 的教材來源處記下這組引用；研究更正回到本 repo，以新 commit 更新引用。尚未合併的研究只能附 PR 標示「候選，未正式採用」，不能當正式來源。這份說明不改 P3／P4 的流程，也不把底稿複製到它們的 repo。

## 資料何時要重驗

每案 `corpus/INDEX.md` 在結論旁明列資料截至日、最近驗證日、從哪天起必須重驗，以及會提早觸發重驗的事件。價格、籌碼、財報與公司事件的有效期間不同，逐項記在來源帳本與 data-lock；開案日和 commit 日期都不能代替資料日期。

以下只是人工維護在 INDEX 的範例，不是新增 validator 欄位，也不是既有研究的時效聲明：

```text
資料截至：2026-11-12（星期四）收盤；財報期間另列。
最近驗證：2026-11-12（星期四）。
自 2026-11-13（星期五）起須重驗：價格與籌碼。
提早重驗條件：新財報、重大公告或原引用來源更正。
時效狀態：待重驗；只供歷史參考，重驗完成後才能採用。
```

日期依當次資料與預定使用日填寫，不設一個套用所有研究的有效天數。到期、事件觸發，或未寫重驗日期的舊研究，一律標「待重驗／歷史參考」；保留原稿與舊證據，補查後更新 ledger、data-lock 及受影響產物，重跑相應驗證再解除。時效標記不能取代或改寫 PLAYBOOK 的 `phase_exit_status`；舊案曾經 `PASS` 也不表示今天可直接引用。

## 波段研究的收錄與備份

2026-09-15（星期二）的波段研究收錄入口為 [`corpus/INDEX.md`](stock-reports/2026-09-15-wave-candidates/corpus/INDEX.md)。本次將研究文件、帳本、程式與報告收進研究正本；PR 尚未合併前仍是候選，合併後也不代表歷史投資結論已重驗。資料日期、缺口與重新採用條件見該案 INDEX。

大型原始資料與輸出的固定恢復來源仍為 `backup/self-media-stock-reports-20261111`，完整 commit 為 `0a2b256beb67b519a8c05fd369912b2da8ebef20`。25 個 HTML 保留遮罩版；未遮罩原檔留在退役資料夾，不得改回原值。逐檔取捨、原檔位置、容量與只寫入 `.tmp` 的恢復方式見[收錄說明](stock-reports/2026-09-15-wave-candidates/corpus/admission/README.md)。備份分支保留，不直接合併整支備份。

只讀確認備份與收錄目錄：

```bash
git fetch --filter=blob:none origin
git ls-tree -d origin/backup/self-media-stock-reports-20261111 stock-reports/2026-09-15-wave-candidates
git ls-tree -d origin/main stock-reports/2026-09-15-wave-candidates
```

前一個查詢應列出完整備份目錄；後一個在本收錄 PR 合併 main 後才會列出正式目錄。收錄驗證紀錄不等於全部模型重算、即時資料刷新或 P3／P4 交付驗收。
