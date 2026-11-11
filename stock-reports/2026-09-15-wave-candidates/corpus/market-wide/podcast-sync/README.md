# Podcast 課程來源同步驗收

## 當前：EP57 起已接新版完整研究供料（2026-09-17（星期四） Thu）

新版完整採用正文位於 `podcast/course-transfer-current.md`，8,189 bytes，SHA-256 `a1c1acd0a756c3bc3c961df69194e7230904942720aab1b727c75e3c5f207251`。EP57 起週三 research／writing 的正式 builder 已綁 `course_transfer_update`；新政策明確覆蓋舊課程固定三線，保留當集ABF承諾與市場截點更新責任。

當版正文已重跑 **builder → 寫出 brief → checker → 從來源路徑讀回**，兩階段皆通過；隔離 research brief 49份來源、writing brief 50份來源。缺檔、來源篡改、刪除政策、綁定後刪來源皆被拒，還原後通過。這是正式程式與真實正文在隔離行情／課表fixture的消費驗證；**未建立正式EP57，未錄音、未發布，也不宣稱Cowork已採用**。

EP55全部71檔與原roadmap的SHA／bytes再次對照baseline，完全未變。EP55兩階段正式checker仍只有本輪開始前既存的 `cowork_workflow` 漂移，輸出逐字相同；本輪沒有新增漂移、重綁或覆寫。當日handoff只讀查詢為SKIPPED。

證據：[前向接線說明](forward-wiring-review.md)｜[當版兩階段消費與反證](forward-consumer-witness.json)｜[EP55保留與既存漂移核對](forward-version-preservation.json)｜[235項接線回歸](forward-regression.json)。下方9/16紀錄保留當時狀態，不代表今日仍等待EP55研究。


## 正式交接已恢復（2026-09-16（星期三） 17:21）

EP55 正式研究 brief 已產生，114份來源由正式checker全部通過；課程新版roadmap的實際SHA已綁入，並保留本集載板主題。補齊當日市場資料與本集持倉事實來源後，以本機builder完成交接，再由既有trigger的delivered分支唯讀重驗，exit 0。凍結postclose delta與witness未被改寫。

目前consumer狀態為 `RESEARCH_REQUIRED`、errors空陣列：等待Cowork研究，不是尚缺原料，也不是新集逐字稿、錄音或發布已完成。writing brief應等待實際research-pack，不搶造。原producer失敗回執保留歷史，不直接篡改成READY；以本次正式checker與consumer結果判讀當前狀態。

補跑第一輪內建的shared-research同步確已發布遠端研究投影，依專案9/13授權檔；這不是音檔或稿件發布，且 `vm_consumer_verified=false`。再次補跑的遠端動作遭自動審批拒絕後，改採本機建置與唯讀重驗，未再上傳。

證據：[正式恢復收據](./production-recovery.json)｜[114份來源brief快照](./ep55-research-brief.snapshot.json)。

## 較早的入口與隔離驗證（保留當時結果）

2026-09-16（星期三）。本輪更新`podcast/industry-map-roadmap.md#course-transfer`及真正消費者`tools/build-cowork-brief.mjs`，保留25週與EP53載板承諾。課程素材改為1,975股／60個官方分組、散熱／ASIC／CCL示範、樣本外挑戰者，以及PE/PB/PS先算價格再比現價。未製作新EP稿。

- 課綱檢查25週PASS；builder、checker、curriculum三個測試檔183／183通過，無跳過。
- `podcast-builder-witness.json`綁本輪實際roadmap與章節SHA；research／writing兩個brief快照使用真章節bytes，但行情及課表在隔離fixture。移除章節造成SHA漂移、刪除政策均被拒，還原後通過。
- `verification.json`留實際來源指紋及非fixture EP55唯讀build結果。兩階段都在postclose witness狀態門擋下；當時witness run `20260916T080005Z-42851`、phase `market-pack-collect`、exit1，訊息「market pack 收集失敗」。未繞過或偽造READY，也未覆寫凍結來源。
- 本輪只證明來源入口及消費契約已同步；不證明正式EP55完成交接（當時尚未完成，現況見上方恢復收據）、Cowork已採用、課後頁／market-observer新版已發布或原生Artifact已更新。原課後網址與market-observer延伸入口均保留，公開版本須另讀回當版驗收。
