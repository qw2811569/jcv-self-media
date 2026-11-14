# RS-26 固定包與讀回交付索引

共同附件已製好；本張合入研究主線、下載連結可用後，本人就能照[一頁操作腳本](TWO-PLATFORM.md)開始兩平台人工接手。本人只下載附件、開四個新聊天，將每次整段回答貼回並說平台與包版本，目標75分鐘。兩網站的真實載入與接手仍待本人操作。

## 固定 candidate 包

| 項目 | 本次交付 |
| --- | --- |
| 包 | `jcv-pilot-a 0.1.0-candidate`；獨立主題 A 投影，沒有新方法核准 |
| 來源 commit | `a5ecb2a327ee882eac588ad30da29fea9db61c80`；RS-25 已合入 entry 的來源 |
| Annotated tag | `portable-src/pilot-a-0.1.0-candidate` |
| Tag 物件 SHA | `b94ec2d9297ed49ad995a9bb792f8576e5538916` |
| 兩平台共用附件 | [pilot.md](releases/0.1.0-candidate/payload/pilot.md)，8,370 bytes；只上傳它，接手時另加該次已提交的兩個狀態檔 |
| 附件 SHA256 | `ae92701fc9d85e8875ac417fa4e41f3c624c393ad120a8076e2461b70481bf20` |
| Projection SHA256 | `3d0d2e90a943e7f98b8f876cb6dc86198fda9d295f243b3e4dc71cef8b06aaf5`；JSON 本身的 canonical bytes，與 Markdown／ZIP 指紋分開 |
| ZIP SHA256 | `82f0454dd3e24b022b3ee888db29637bf20f85078d3a6b8fcb93cb79172b6f1c` |
| Manifest SHA256 | `0cbbbf7238dde66ab88c2834878e4894d8bec0a50ab3bd4c268bba147ca1fc11` |
| 發包收據 | [release-receipt.json](releases/0.1.0-candidate/release-receipt.json) |
| 重建與拒絕收據 | [rs26-release-verification.json](reports/rs26-release-verification.json) |

版本目錄的資料截至台北2026-11-14，兩筆 forecast 仍是不能正式登錄的候選；沒有今日正式 F/G、官方原件或新行情。六陳述恰取六欄分享白名單，帳本與盲點用固定狀態摘要，不把原件、數值契約或任意事件文字放進附件。

另目錄重建6檔逐 byte 相同；原 CLI 驗證成功。篡改附件、額外檔、缺 template 各用新副本跑原 CLI，均 exit1 拒絕。秘密掃描涵蓋原 bytes 及 ZIP 每個 member；補充個資掃描有兩個 manifest 來源 SHA 撞到數字樣式，已逐一與 Git 原 bytes 重算核實，僅於個資掃描視圖替換這些 metadata hash，交付 bytes 完全不變。原 bytes 的秘密樣式掃描仍完整執行，第一次失敗也保留於 proof。

來源 tag 建立／推送及 GitHub 主線／tag 讀回由本人在外層執行，Assistant t2d 交回非秘密輸出；worker 本機核對 tag 類型、物件與 peeled commit，再由未修改的 builder 通過來源 gate。[來源收據](reports/rs26-source-receipt.json)分開記這兩種證據。worker 的 `git fetch --tags` 因 `FETCH_HEAD` 唯讀失敗，提權未取得結果；外層在同 repo 建立的 tag 已可直接讀取。共用環境 check 因 `.shared-context.lock` 唯讀 exit3，未宣稱 PASS；沒有環境操作。

## 本機合成 checkpoint 樣本

下列 `rs26-local-*` 全為 worker 自造格式樣本，`origin=local-example`，沒有平台登入／上傳／回件。CLI 補述的平台只測方向驗證；不能把它當實際平台身分。**本人操作時須等 Assistant 回傳該次真回件的兩個狀態檔，不能上傳下列樣本代替。**

| 方向 | 暫停樣本 | 完成樣本 |
| --- | --- | --- |
| claude-to-chatgpt | [checkpoint](handoffs/rs26-local-forward-paused/checkpoint.json)／[state-receipt](handoffs/rs26-local-forward-paused/state-receipt.json) | [checkpoint](handoffs/rs26-local-forward-complete/checkpoint.json)／[state-receipt](handoffs/rs26-local-forward-complete/state-receipt.json) |
| chatgpt-to-claude | [checkpoint](handoffs/rs26-local-reverse-paused/checkpoint.json)／[state-receipt](handoffs/rs26-local-reverse-paused/state-receipt.json) | [checkpoint](handoffs/rs26-local-reverse-complete/checkpoint.json)／[state-receipt](handoffs/rs26-local-reverse-complete/state-receipt.json) |

暫停狀態先收件／匯出，於 `b91f3694e8695c053de096e05e92dfd2dad6ed25` 提交，再收完成狀態；完成狀態與彙整收據於 `44726cbca4d02a87d0e74b0addc82814b4ca7829` 提交。接手後六筆各一個 finding，父三筆觀察與限制原樣保留，下一步為 null；canonical hash 與 Git bytes 讀回另留 proof。原 bytes 在忽略的私密收件區，Git 只留核過的合成去敏狀態。

[樣本收據](reports/rs26-sample-receipts.json)列14次真 `intake.py` CLI：兩方向各有暫停、重送、完成、錯指紋、同 ID 異內容、未提交父狀態及改寫父 finding。正件 received、重送 duplicate；衝突／缺件均按原因拒絕。所有 candidate_count=0、pr_eligible=false，沒有研究採用。

真回件的後續收件沿 [RS25-OPERATIONS.md](RS25-OPERATIONS.md)：原樣保全整段貼回、只抽取其唯一 JSON、以本人告知平台及0.1.0版收件；不代填模型宣稱的 hash 或來源。received／duplicate 後先核分享內容，才 export-state、看 diff、秘密掃描、提交明確兩檔，再交固定 commit 的 GitHub 連結。下一端只拿同版 `pilot.md` 加這兩檔；漏檔、不同版、未提交或父內容需更正均停止。

## 成本與未證明

[成本 checkpoint](reports/rs26-cost-checkpoint.json)用本機時鐘加前段1小時保守上界，含工具／授權等待；最終 worker＋reviewer 時間續記 proof。本張硬上限8 agent小時，第一週40小時；新增服務／行情／模型購買均0，不取行情、不連 FinMind。原生 token、既有訂閱費、本人主動操作分鐘與全週實際合計是 unknown，不能當0。先前兩張上限合計保守保留32小時；其他任務最終成本待第一週收尾核對。

尚未證明：兩網站真載入與雙向接手、本人分鐘與搬運實數、閱讀量減半、token／費用節省、官方原件、正式 forecast／今日完整 F/G、研究品質及整體 pilot 成功。11/15與11/16日報由 RS-27／28 當日另跑，本張未執行、未預填。PR、review、Herdr ready／merge 與本人採用各自分開，以其原生收據為準。
