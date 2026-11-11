# 課程供料往後更新，保留 EP55

2026-09-17(Thu)。本輪僅改 `podcast/tools/build-cowork-brief.mjs`、相應測試，新增 `podcast/course-transfer-current.md` 的前向接線；未改原 roadmap、EP55、排程或模型。主責已完成新來源全文，本次以8,189 bytes、SHA-256 `a1c1acd0a756c3bc3c961df69194e7230904942720aab1b727c75e3c5f207251` 重跑當版消費驗證。

## 查到的真正消費路徑

`run-cowork-handoff.mjs` research prepare → `build-cowork-brief.mjs` → `slotInputPaths` 的週三 required inputs → `brief.research.json`，writing prepare 同樣從 builder 綁定，再由 `check-cowork-brief.mjs` 重建 expected、逐一比較路徑／SHA／bytes與整個政策。Cowork 依 brief 的來源與讀序取文，不是只讀課程資料夾任意新增的 handoff。

EP55 已有本人錄完聲明；兩階段 brief 都綁原 roadmap SHA `333439715a14a16fbfe7c631c81808a9b2ab205effc675ac85ff8a8228479100`。原 checker 沒有任意 roadmap 歷史版本解析，直接修改原檔或舊政策會造成新的漂移。tracking universe 雖有 bound snapshot，不能推論 roadmap 也有。

## 最小實作與版本邊界

- EP57 起週三兩階段新增 `course_transfer_update`，真實路徑為 `course-transfer-current.md`；缺檔就依既有來源規則拒絕，沒有新審批流程。
- 新政策以該來源覆蓋原 roadmap 課程章節的排序、入選理由和候選狀態；不硬寫產業／股名／研究截點。不用難易度與課堂配時替投資排序加分。
- 當集已交接 ABF 載板承諾及25週課表維持；課程研究截點仍要用當集市場原料重新驗證。新增来源不授权 Cowork 自行換題。
- EP55及舊政策逐字保留；週五不綁此新增来源。尚未創建任何正式 EP57，也未重抓EP55或呼叫模型。
- **之後更新請寫 `course-transfer-current.md`，不要再直接改 EP55 已綁的 `industry-map-roadmap.md#course-transfer`。** 這次不做既有來源遷移、不改歷史 brief。新來源在未來研究 brief 建立時固定其當時SHA；某集一旦綁定，途中篡改仍會被拒，這是既有鎖定契約，不是自动历史版本库。

## 消費證據，不只檔案存在

`forward-consumer-witness.json` 與兩份 `forward-brief.*.fixture.json`：使用主責整合完成的真實8,189 bytes正文，透過正式 builder 建立research（49份來源）／writing（50份來源）brief、寫檔、正式checker驗證、再從 receipt.path讀回同bytes。兩階段receipt都綁當版SHA `a1c1acd0a756c3bc3c961df69194e7230904942720aab1b727c75e3c5f207251`。行情／課表為隔離fixture；這證明供料接線與內容綁定，不宣稱未來EP57已排程實跑或Cowork已讀。

反證逐項完成：缺來源時build拒絕；來源已綁後篡改造成指定role的SHA漂移；刪政策被拒；刪來源被拒；還原通過。另以EP55隔離payload證明新增／修改前向檔案不改其brief，週五不誤入。相關5個測試檔 **235/235 通過，零跳過**，完整輸出在 `forward-regression.log`。

真實工作樹另留 `forward-version-baseline.json` 與 `forward-version-preservation.json`：**EP55全部71檔SHA/bytes相同，原roadmap相同**。兩階段正式checker輸出與修前逐字相同，只存在修前就有的 `cowork_workflow` 漂移（current `0ed5fa…`／57533 bytes；brief `11aade…`／55805 bytes）。本輪不修這個其他工作造成的漂移，也不假稱EP55正式check全綠。真正handoff status在非錄音日回SKIPPED／只讀，未觸發寫稿。

## 完整正文重驗已完成

本輪以主責已填完的新版全文重跑下列測試，1個整合案例通過、0失敗、0跳過；案例涵蓋兩階段與上述四種負向情況。235項接線回歸是同一版程式先前的驗證，本次只更新來源正文，因此針對實際消費路徑重驗。以後正文更新可用同指令重留當版SHA：

```sh
COURSE_FORWARD_WITNESS_DIR=/Users/chenkuichen/app/test/docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/podcast-sync node --test --test-name-pattern='前向課程原件' docs/self-media/podcast/tools/build-cowork-brief.test.mjs
```

檢查通過只代表主責填入的當版來源實際進入供料契約；當期研究是否足夠、敘事是否可錄、Cowork是否採用與原生Artifact是否更新，仍須各自的實際證據。
