# RS-24 執行計畫

目標：沿 RS-23 六筆草稿鎖定主題 A，在研究 repo 留可精確查詢、可重建的離線事件及今日核對。權威依序為本人本票裁定、v2-final-design（432ab03）§4／6／7／11.1、RS-23 與既有 portable 收件語意。

## 已定案與停止線

- 2 事實、2 算式、2 forecast 候選；不改問題、不造到期結果。試點鎖定時間用實際本機時鐘；正式 `registered_at` 僅能由 decision-calibration 原 registry 投影。缺 registry／公布期限列不能正式登錄，不能用 entry 合併代替 main 見證。
- 僅公司名、公開問題、公開來源定位、自寫最小摘要可分享；來源 S04–S12 hash 固定，raw 不複製入新帳本或對外材料。
- 不改其他 repo／PLAYBOOK／skill／rubric，不取行情、不連 FinMind、不開端點、不上傳兩平台；新增購買 0 元。20 agent 小時上限，含 reviewer；原生 token／實帳不可得為 unknown。

## 工作單位與驗收

| 單位 | 檔案邊界與前提 | 正件、負件及復原 |
| --- | --- | --- |
| U1 契約與來源 | 本目錄政策、六陳述與來源清單；只讀 S04–S12 | 六筆必填或具體缺件、來源重算符合 RS-23；未知欄位拒絕。鎖定後僅追加 correction，原件不覆寫。 |
| U2 收件與查詢 | `portable/pilot.py`、`portable/test_pilot.py`；沿 intake 的 parse／scan／原件保全／鎖定 | 正常事件、ID 查 claim/source/reconciliation/blindspot；重建一致；缺快照、過時、重送、同 ID 異內容、污染／秘密及索引損壞皆拒絕並留安全收據。SQLite 只在 .tmp，Git 事件為正本。 |
| U3 真輸入與今日核對 | 本目錄 events／reports；核對 producer 只產資料並經唯一 receive writer | RS 真歷史算式診斷與未到期候選分流；真 P4 F/G 另需完整批准／快照鏈，由 Assistant 轉 P4 限量支援。缺件寫明，不拿 RS 算式替代 P4。今日台北日報告，後兩日交 RS-25；不改排程。 |
| U4 交件 | 本目錄 README／成本／收據，`.tmp/rs24` proof 不進 commit | `npm run verify:research`、秘密樣式掃描、指定獨立 reviewer ≤2輪；branch＋PR、recipe 手機／桌面檢查、ready。接受與合併由 Herdr，非研究正式採用。 |

原 portable build/tag/release 不變。檔案圖索引沒有 portable 範圍，已讀實際 intake/build，未用圖的空結果宣稱完整。復原是停止執行本 CLI、移除可重建 .tmp 索引；已提交事件及失敗收據保留，錯誤只追加訂正。
