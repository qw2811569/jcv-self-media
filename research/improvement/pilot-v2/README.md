# 主題 A 離線帳本

本人已否決日常使用開發機代跑。網站接手的新版試用入口見 [RS-57 Google Drive 收件匣操作卡](web-inbox/README.md)。v2 歷史試點結果見 [RS-56 收尾報告](reports/rs56-closeout.md)，需要回放歷史對照時可查 [官方 CLI 操作卡](AUTORUN.md)。

六筆契約可用 ID 查詢：兩筆事實、兩筆算式、兩筆 forecast 候選；正式預測登錄尚未成立。一組真 P4 歷史 F 已獨立重算通過，完整 G 缺件已核實。RS-26 已製作固定來源的 `jcv-pilot-a 0.1.0-candidate`，完成兩方向本機樣本收件與提交讀回。包、指紋、樣本及限制見 [RS-26 交付索引](RS26-DELIVERY.md)；來源準備歷程見 [RS-25 接續說明](RS25-OPERATIONS.md)。

## 固定內容與時間

`contracts.json` 是 RS-23 六筆草稿的本票定稿，`policy.json` 是本人本票裁定的範圍，`sources.json` 鎖 S04–S12 的 bytes hash。舊來源僅供歷史診斷，不代表 2026-11-14 最新財務狀態。來源 `confirmed`、hash 相符或 reviewer 無重大 finding 都不能代替官方原件核實。

| ID | 用途與問題 | 不能正式登錄／核實完成的原因 |
| --- | --- | --- |
| RS24-A-01 | 事實：三集瑞 2026H1／2025H1 月營收累計 | 非預測；官方原表與首次可用時間缺件 |
| RS24-A-02 | 事實：三家最大客戶占比 | 非預測；三家原年報 bytes／頁碼與同口徑未證 |
| RS24-A-03 | 算式：H1 年減幅 | 非預測；固定輸入可重算，來源真值仍未證 |
| RS24-A-04 | 算式：千如與臺慶科客戶占比差 | 非預測；固定顯示值可相減，原件同口徑未證 |
| RS24-A-05 | forecast：三集瑞 2027Q1 營收超過 2026Q1 | 直接營收規則／採用、公布期限、基準原件與 registry main／GitHub 見證缺件 |
| RS24-A-06 | forecast：臺慶科 2027Q1 營收年增率減千如 >0 | 同上，且須兩家原件與各自公布期限；不能拆成兩個獨立樣本 |

本票「事前登錄」分兩個欄位：`pilot_registered_at` 是事件 writer 實際收到並鎖定試點契約的 UTC 時間，可換算台北時區；**正式 `registered_at` 全為 null**，因為 v2 §6.1 要它從 decision-calibration 原 registry 投影。沒有原 registry 專用分支、當日 main 及 GitHub 首入／合併見證，不能把本票時間冒充正式預測登錄。收件與試點批准也不等於 owner 採用兩筆直接營收預測。

兩筆 forecast 的窗口固定為 2027Q1；`due_at/settle_by=null` 並附 `deadline_missing`：須先由 owner 封存各公司正式公布期限 T，再以 T+7 日曆日為寬限。本票沒有猜法律期限或捏造未來結果。補齊仍須原 registry 程序及新契約引用；不得改寫已鎖事件。日曆不適用於目前季營收假說，沒有20交易日樣本。JC-42 A 代理雖獲本人同意，這六筆沒有 P4 新採用／代表股／完整市場窗口，所以沒有 A 觀測。

## 一個寫入口，查詢可重建

從 repo 根目錄執行。Python 標準庫即可，不連網、不載模型、不依賴 DB 服務。

```bash
python3 research/improvement/portable/pilot.py list
python3 research/improvement/portable/pilot.py get RS24-A-05
python3 research/improvement/portable/pilot.py get S08
python3 research/improvement/portable/pilot.py get B-P4-FG
python3 research/improvement/portable/pilot.py rebuild
python3 research/improvement/portable/pilot.py daily
python3 research/improvement/portable/pilot.py probe --snapshot NO-SNAPSHOT --evaluation-date 2026-11-14
python3 research/improvement/portable/pilot.py probe --snapshot S08 --evaluation-date 2026-11-14
python3 research/improvement/portable/pilot.py projection
python3 research/improvement/portable/pilot.py p4-f
```

`get` 須給精確 ID；回一筆及它的核對／盲點／更正。`list` 只列 ID／種類，不倒整庫。`rebuild` 從事件重建記憶體 SQLite（結構化查詢索引），程序結束即刪；查詢每次都驗事件 SHA 鏈後重建，所以沒有第二份可回寫 DB。SQLite 不是可信時間來源，時間在 Git 事件中保留。

新增來源／契約／盲點／訂正使用同一 `receive --input <本機普通JSON檔>` 或 `--input -`。envelope 為 `schema=rs.pilot/v1`、`kind`、`id`、`payload` 四欄。來源與六契約只接受固定白名單；其他欄位拒絕，不能自填 registry、機率、結果或執行 expression。盲點用固定欄位；訂正用新 ID、`target_id/target_sha256/reason/replacement_ref`，原契約保留，查詢會帶訂正。修改契約需另案批准與新版，不在本票 CLI 偷換原值。

writer 重用 `intake.py` 的解析、已知敏感樣式掃描、私密原件檔案權限與全域鎖；多程序也只有一條寫入序列。原件及原始收據位於被忽略的 `.tmp/pilot-v2-intake/<receipt_id>/`（目錄0700、檔案0600），不進 PR／proof。去敏事件在 `events/`：每次收到、重送、衝突、退補、隔離均留下真實時間／原件 hash／固定原因碼；只接受的物件進查詢層。每份事件 fsync 後原子發布；半份檔案或 SHA 鏈損壞會停止，殘留 `.pending-*` 不自動採用。

S12 公開 repo 路徑的「日期＋兩個股票代號」會撞既有16位卡號樣式；只在**整個純 JSON 物件精確等於來源白名單**時，個資掃描排除該一個已核准路徑。原文 secret 掃描仍保留，任何額外文字、路徑改動與 fenced 原件都不適用。這不是任意自由文字去敏保證。

`daily`／`probe` 只由固定 producer 產資料，再經同一事件 writer；任意 receive 不得送 `reconciliation/daily/cost/request` 冒充機械結果。日報逐筆列核對／pending／缺件、來源 hash、盲點、最後成功 P4 full 時間（未知為 null）。歷史快照當今日 full 請求一律 `stale_snapshot`；沒有的快照 ID 為 `missing_snapshot`，都留 request 事件。這是失敗收據，不是補抓入口。

## 白名單與分享界線

`projection` 只輸出 `id/purpose/companies/public_question/public_sources/minimal_summary` 六欄；不輸出數值契約、來源 raw、內部路徑、批准鏈或任意來件文字。公開定位來自既有研究，僅做離線語法檢查，沒有本票網頁讀回證明。客戶身分、付費原件、私人持倉、考題答案與未播稿都未製包。此命令只有本機輸出，不上傳兩網站，也不更動 portable releases／tag。

## 檢查與接續

```bash
python3 -m unittest discover -s research/improvement/portable -p test_pilot.py -v
npm run verify:research
```

`verify:research` 已透過現有 `test:research-portable` 自動包含新測試，不改專案 gate。單元測試使用暫存副本與真 RS 已保管快照，只證工程邏輯；P4、平台或正式採用須另有真收據。

依 Assistant 拆單裁示，RS-27／RS-28 讀取已合入 entry 的同一事件正本，於後兩個台北日各執行一次 `daily`，保存實際命令輸出並提交新增事件；不修改今天報告、不事先填未來兩日。本張不操作排程；Assistant 告知兩張已安排當天20:00。收不到 P4 full 時，保留 `last_successful_full_run_at=null` 與缺件。收到 JC-46／JC-44 後先核 hash、來源身分與批准鏈，不能用 preview／fixture 或影子歷史補成今日 full。

`p4-f` 固定讀 JC-46 C6 的歷史真 full（2026-10-08），逐檔核 `p4-f-input.json` 中19個hash及批准／祖先引用，核對後重驗可變latest；漂移拒用、不更新pin。用Python有理數獨立核對選中 directionId=1 的24項F欄位，只把布林與值的hash存入相同writer，不輸出價格、估值、名單或原件。其餘19方向分數僅作frozen比較輸入。CI只跑合成規則／拒絕測試；真輸入本機收據在`reports/p4-f-diagnostic.json`，不把fixture當真證據。沒有資料時仍留needs_supplement事件。

G缺口`B-P4-G-SOURCE-EXPIRY`已由RS直接核實：353件來源物件中，`sources[].validUntil`為0欄。舊B-P4-FG追加訂正，日報帶訂正與真F診斷ID；不能把父層有效期、歷史F或舊版本資料寫成今日正式F/G。外部原件依舊留P4；Git可重建已封存的結果與查詢，重新執行p4-f仍須P4保管原件與相同hash。

RS-27／28 已留下後兩天報告，三日都明列缺件。完整 G、今日正式 F/G、JC-44 原生核對、正式預測登錄與到期結果、閱讀量或費用節省、研究效果及留出改善仍缺證。平台接手、原件與成本的核對結果見 [RS-56 裁示表](reports/rs56-closeout.md)。
