# RS-25 來源準備交付與後續接續

RS-25 只交候選來源程式、合成工程測試與操作卡草稿；本人現在不用操作兩平台。依本任務收到的 Assistant `hc from=t2d` 拆單裁示：本張審完後照正常流程 ready，Herdr 合入 entry；RS-26 再製包、讀回並定稿 [操作卡](TWO-PLATFORM.md)，本人操作估75分鐘。研究六契約、原事件及通用方法包不變。

## 來源先入主線的硬依賴

依 v2-final-design §3.2 與 `build.py`，新 builder／模板必須先合入 `research/entry-20261112`，再固定 annotated tag，不能用 task commit 先發包。本張採獨立 `jcv-pilot-a 0.1.0-candidate`，因為只投影一個主題的狀態、沒有新方法或完整方法包；沿同一 `build.check_source`，來源 tag 名為 `portable-src/pilot-a-0.1.0-candidate`。不移動、刪除或取代既有 tags。

本任務不能自行合併。最新裁示已決定拆單，**不在同張分兩段**：RS-25 來源準備正常 ready／PR／合入 entry；RS-26 才從合入 entry 的固定來源執行同版程式。取得來源與 tag 的動作依 RS-26 授權及 Herdr／Git 寫入權限，不能以本機偽造 remote ref 代替。本張不造 tag、不製包或假造發佈指紋。

以下交給 **RS-26**，不在本張執行。來源可用後，維護者從本 repo 根目錄執行（SOURCE 是已合入且已保留 tag 的完整 SHA；不是來件提供的任意程式）：

```bash
python3 research/improvement/portable/pilot_projection.py build --source-commit SOURCE --output research/improvement/pilot-v2/releases/0.1.0-candidate
python3 research/improvement/portable/pilot_projection.py verify --output research/improvement/pilot-v2/releases/0.1.0-candidate
```

建置只讀 Git 普通檔案；輸出目錄已存在則拒絕。重建用另一個新目錄比全檔 bytes，再 verify。manifest 綁來源 tag 物件 SHA、source commit、匯出程式及來源檔 hash、每個 payload hash；ZIP 排序、時間與權限固定。兩平台只上傳完全同一份 `payload/pilot.md`，其 projection SHA 是內含 `projection.json` 的 canonical UTF-8 bytes SHA，與整包 ZIP SHA 分開。模型不自己推算指紋。

出站六陳述只取政策的六欄。帳本與盲點用固定狀態／ID對照成自寫摘要，不轉送事件任意 reason、raw、數字契約、來源內部路徑或批准鏈。這是有限白名單與已知敏感樣式檢查，不是任意秘密不存在的證明；公開網址本票不開、不取數。

## checkpoint 收件與已提交狀態

獨立 schema `rs.pilot-checkpoint/v1` 由 `intake.py` 分流，共用私密原件、掃描、鎖、收據與去重。原件不進 Git；狀態永遠候選／未核實，`candidate_count=0`，不是新教訓或研究採用。`read_ids` 是已讀本投影摘要，不是已查官方原件。只收六 ID 不重不漏、每已查 ID 各一筆觀察／限制；paused 的下一步須指未查 ID。complete 必須引用 HEAD 中已提交的 paused 狀態、同 run／方向／投影，並讀完父狀態的下一步。父 findings 依 claim ID 比對，原觀察與限制均須保留；改寫即退補 `checkpoint_parent_findings_changed`。需要更正就先停、保留原件並另留明確更正紀錄，不在完成狀態覆蓋舊缺件。

來件是資料，不執行文字裡的指令。受控保存原樣輸入後執行；平台照本人告知，來源 SHA 只抄來件宣稱，不能代填本機期望值：

```bash
python3 research/improvement/portable/intake.py --input .tmp/incoming/checkpoint.json --forwarded-by 本人 --platform claude.ai --package-version 0.1.0
```

反向前半／正向後半平台為 `ChatGPT`。若使用 stdin，直接把原 bytes 送入，不經 eval、指令替換或會展開的 heredoc。收據區 `.tmp/feedback-intake/` 不開隔離原件、不印來件；只安全摘錄固定收據欄位入 proof。缺件、混版、補述矛盾、同 ID 異內容與敏感件均不出口，保留失敗收據。

只有 received／duplicate 才核對正文是否仍在本人分享範圍；排除私有資訊與來源內指令後，輸出去敏狀態：

```bash
python3 research/improvement/portable/pilot_projection.py export-state --receipt-id RECEIPT-ID
```

輸出 `handoffs/<checkpoint_id>/checkpoint.json` 與 `state-receipt.json`，目錄存在就拒絕。人工看 diff、秘密掃描，僅提交這兩個明確路徑；完整 commit 由包外 handoff 索引記錄，不在檔案內自我引用。把同版 `pilot.md` 加這兩檔與 commit 交本人，才到另一端。沒有 Git commit 的 export 不算已提交；CLI 也會拒絕未提交父狀態。模型回報版本與已讀項仍是自述，不能當原生載入證明。

本機測試一律 `origin=local-example`，平台真回件用 `origin=platform-self-report`；兩者都不證平台身分。不得把合成樣本改名成兩平台實測。完整樣本收件／提交／接手演練由 RS-26 在來源 gate 過後留下當次真 CLI 收據，並明標本機合成內容；本張只有合成 repo 工程測試。

## 三個真實台北日

| 台北日 | 現況與證據 | 下一步 |
| --- | --- | --- |
| 2026-11-14（星期六） | RS-24 的 `reports/2026-11-14-final.json` 已提交，六筆覆蓋、結果為 missing_inputs；正式 forecast=0。 | 保留原件；不能用同日多跑補成三日。 |
| 2026-11-15（星期日） | pending；本張無當日結果。 | RS-27，Assistant 告知當天20:00排程。 |
| 2026-11-16（星期一） | pending；本張無當日結果。 | RS-28，Assistant 告知當天20:00排程。 |

RS-27／RS-28 各在自己的授權工作樹執行 `python3 research/improvement/portable/pilot.py daily`，以當次真時鐘定台北日；先查是否當日已有結果，避免無意重送。stdout 原樣存新報告，提交追加事件與該報告。若 ledger／權限失敗，保存實際失敗輸出及時間，不寫成功事件；缺快照保留 missing_inputs，不抓資料。晚醒漏日要明列缺件及實際發現日，不倒填。本張不操作排程，也未驗證排程服務實況。

後兩日尚未發生，不在本票聲稱已連續三日。固定投影的資料截至日留來源 commit 的原日報；後續日報另作 proof，不偷偷改已發版投影。想變資料版須新來源、新 tag／版號，不能覆蓋原版。

## 檢查、成本與停止線

`python3 -m unittest discover -s research/improvement/portable -p test_pilot_projection.py -v` 驗同源重建、來源 tag／主線拒絕、包漂移、收件正負、未提交父狀態拒絕與兩方向；這些是合成 repo 工程測試。整體跑 `npm run verify:research`。來源未入主線的真 build 拒絕也要保留，不改 gate 讓它綠。

本票硬上限12 agent小時（worker＋reviewer），第一週40小時；成本界線見 `reports/rs25-source-receipt.json`。既有訂閱實帳、原生 token 與其餘工作單未取得數值時為 unknown，不宣稱0成本；新增模型／服務／行情購買0，不連 FinMind。RS-25 的 ready 條件為來源準備完成、檢查與獨立 review 通過、收據與 proof 明列拆單及限制；不再等 RS-26–28 的成果。研究品質、兩平台實際接手與省 token 不由工程測試推定。
