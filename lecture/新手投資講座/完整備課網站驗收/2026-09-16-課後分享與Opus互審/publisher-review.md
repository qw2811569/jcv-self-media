# 公開課程教材發布腳本・獨立靜態審查

審查者：Codex classroom_deck 子任務；方法：**static-diff / local bash syntax**。沒有登入 VM、沒有執行 replay、沒有發布。本審查不代表 live-readiness 通過。

## 結論

本次由舊發布器改成八檔公開教材的差異，未發現會擴大寫入範圍、錯用舊站點或削弱既有回復機制的阻擋缺陷。可以交主責執行**同 VM、同腳本 SHA、同 bundle SHA**的 replay；正式發布仍以前述 replay 成功與發布後 HTTP／瀏覽器讀回為依據，不能引用本文件代替。

- 審查腳本：`.tmp/course-share-20260916/publish-student-materials.sh`
- 腳本 SHA-256：`d5a66b8d15258d86fd04df1bdbd94e692ee83a715ab709881fd4bd34272855b6`
- 對照原件：`.tmp/coach-sync-20260913/publish-course-static.sh`
- `bash -n`：exit 0。

## 檢查結果

| 問題 | 實際控制 | 本次判斷 |
|---|---|---|
| 寫到錯站點 | 第 12–16 行唯一 live pointer 是 `/var/www/invest-class-public/current`；新 release 仍在同站 `releases/<64位SHA>` | 不改原私人產業地圖站、不改 nginx/auth/service |
| 檔案遺漏或多帶私人檔 | 第 17、26–41 行要求 archive 與 manifest 皆精確八個檔名，總數與排序全等 | 不接受額外 MD、秘密卡、任意 assets 或私教案 |
| 路徑穿越、絕對路徑 | 第 31–35 行 case 精確比對八個相對路徑，再比排序全等 | `../`、絕對路徑、額外前綴均無法符合；不是只用可被穿越的字元正則判斷 |
| 同名 symlink／hardlink／裝置／目錄 | 第 41 行 tar verbose 的型態欄必須是 `-` regular file；另第 64 行拒絕 baseline 樹內 symlink | archive 不能把允許檔名換成連結；baseline 的目的資料夾也不能透過 symlink 把解壓／chmod 導出站外 |
| 重複同名與缺檔 | 第 29、39 行數量加排序全等；replay 用首七檔＋重複 index 與首七檔實驗 | 八檔切片已正確由舊十檔改為七檔，沒有保留錯誤數量 |
| 錯 baseline | 第 19–24 行要求 pointer 是 symlink、實際 target 等於凍結 release、index SHA 等於凍結 SHA；第 145 行切換前再驗 | 換站、換 release 或 index 改動會停止；不是檢查「目錄存在」就當同一版 |
| archive 被更換 | 第 58–61 行先驗 tar SHA、manifest 格式與行數；解壓後再逐檔 SHA | 不能只換內容而沿用 bundle 名稱；解壓錯誤／內容不一致在 live switch 前停止 |
| 切換後讀回失敗 | 第 149–151 行 ERR trap 呼叫相同 rollback 函式；函式用新 symlink＋`mv -Tf` 回到 expected | replay 第 110–125 行在私有 pointer 上真的觸發錯 hash，再驗戻原 baseline；仍須看 VM 實際結果 |
| rollback pending 名稱衝突 | 第 44–49 行拒絕 pending 既有檔／link；publish 第 138 行先檢查 next 未存在 | 不覆蓋不明 pending 路徑；live 正常 switch 後 next 已被 rename 消耗，可用於 rollback |
| 誤動其他站點或舊版本 | 從 expected 複製至新 release，僅替換八檔，再原子替換 pointer | 舊 release 保留；沒有 `rm -rf`、服務重啟或更改舊版資產內容 |

## 需精確區分的邊界

1. `assert_baseline` 凍結的是**目標 release 路徑＋index SHA**，不是每一個被沿用資產的 SHA。主責仍應保存 live baseline 清單／實際對外資產檢查；不得把本 gate 說成「整棵 baseline 未變」證明。
2. replay receipt 本身只綁 **bundle SHA**，沒有把腳本 SHA 寫入。因此主責必須以本次已審 SHA 的同一腳本做 replay 和 publish，不能 replay 後再改腳本沿用舊 receipt。
3. 在 switch 前失敗可能留下未啟用的新 release；下一次相同 SHA 會因 release 已存在而停止。這是停止而非自動清理，舊站仍在；若發生須判斷並處理該精確 staging 路徑，不能盲刪 active release。
4. 腳本讀回是檔案 SHA，不是 HTTP route、相對連結或畫面驗收。三個新教材都只需同資料夾相對連結；仍須發布後實點課程入口 → 投影 → 遊戲 → 課後頁與來源。

本文件僅報具體控制與限制，沒有自行打 live 10/10，也沒有把舊版 replay 成功沿用成新版證明。

## 最終版追加複核：整樹 baseline 與七個導航入口

- 最終腳本 SHA：`1b1c45068352fed65ae95e8a4cda95247ec2da3cd00d391acc68b05ecc56e829`。`bash -n` exit 0；本節取代前版「未凍結沿用檔案」限制。
- `assert_baseline` 新增由 target 內相對路徑列出全部 regular files、NUL 分隔／C locale 排序、逐檔 SHA 後再雜湊。`public-baseline.sha256` 的實際檔案雜湊為 `4d5e03fc082c9c6dfbae915ee6dfc39e6223f277b9dd65f6ceb07d9abcaee2d0`，與硬編碼 baseline_tree 相符。
- 絕對位置沒有混入樹雜湊，因此 `baseline-copy` 在另一個目錄仍可重現同樣結果；cp 後的新檔 mutation 會改變清單與樹雜湊。此測試不會污染下一步 `stage/new`，後者另外從未變動 expected 複製。
- 管線是在 `cd target && find...|sort...|xargs...|sha256sum...` 的 command substitution 裡；輸出用明確固定 hash 比對。所有使用的旗標符合 GNU/Linux 工具。環境真實可行性仍由同 VM replay 證明，我沒有執行 VM。
- 這是 regular file 內容／路徑樹，不是 mode、mtime 或空目錄的雜湊；既有 symlink 拒絕另行執行。
- replay receipt 仍只綁 bundle SHA，所以仍須同一最終腳本跑 replay 與 publish，不可修改腳本後沿用舊 receipt。

### 五頁導航變更範圍驗證

已逐頁查看新增 link 並在記憶體移除這些精確新增字串，重算 SHA 對照上一輪 receipt，**五頁全部回到前次內容 SHA**：

| 檔案 | 移除本次導航後 SHA | 對照來源 |
|---|---|---|
| 對外招生版 | c26cac445291e9695cc77bca754c002049da8ac51f047717321306ab6b3b87f7 | public-update-manifest.json |
| 課程內容 | bf159b9c754bf412a0a931e129976b440a15fd0f039b3f5502034a57a67cd436 | public-update-manifest.json |
| 講師介紹 | ea7b77257afa806abba245c9fd0c2ab66327d634e41fc0f69eb710ff82e581f3 | folder-coverage.json current_sha256 |
| 報名資訊 | 1b3a13a28a4e3660e65e2e1867410d070ac46765b04e768465df28350429155d | public-update-manifest.json |
| 持倉看板 | ee799a01af0626c2caafaf9e8ecb549433df57dda133626cd23a5633102e5aa3 | public-baseline.sha256 dashboard |

五頁各加頁尾「課後完整教材」；課程頁 hero-outcome 後再加「課堂投影」「課後完整教材」兩個連結，header未增加。href均指向本次八檔allowlist內的兩個教材頁。沒有編輯任一公開頁或publisher腳本。

已讀上一輪 public-visual-review.md；其PNG/PDF視覺證據維持原範圍，不能用來假稱新增網站导航已在瀏覽器看過。本次導航是靜態審查，主責另做上線畫面與點擊讀回。
