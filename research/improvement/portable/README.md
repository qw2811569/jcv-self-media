# 研究與產業地圖共同可攜包

本目錄可離線產生供 claude.ai／ChatGPT 試用的文字包；只是候選，沒有上傳、正式採用或方法改善證據。

RS-51 工作樹候選 `0.2.2` 加入 P4 審過的產業地圖方法卡，兩平台共用同一份文字。附件與第一份工作見 [Q7-B 工作單](q7b/README.md)。已發布包仍列在 `releases/`，最新為 `0.1.2-candidate`。
本人要試才需依產物的 HOW-TO-TRY.md 手動上傳；日常使用不需要開發機在線，正式收件與規則晉級仍回原流程。

## 維護者建置

完成下方來源保留步驟後，從 repo 根目錄執行，Python 3.9 以上及本機 Git 即可。builder 本身離線，不呼叫行情或模型：

```bash
python3 research/improvement/portable/build.py --source-commit <主線來源完整SHA> --output .tmp/portable-new
python3 -m unittest discover -s research/improvement/portable -p 'test_*.py' -v
npm run verify:research
```

來源版本必須已提交、由研究主線可達，且有同版 annotated tag（帶獨立物件與說明的 Git 標記），`catalog.json` 的固定來源指紋必須相符；來源漂移就停止，不能只更新 SHA 掩蓋語義變更。建置只從該 commit 的 Git blob 明列讀取，忽略工作樹未提交修改與包外資料。`generated_at` 使用來源 commit 時間；ZIP 固定時間／排序／權限，使用 STORE 避免壓縮器差異。同一來源 commit 的所有 bytes 相同。

RS-51 可用 `--worktree-candidate` 從確定的任務 commit 離線製作試作附件。收據明標 `committed-worktree-candidate`，同一旗標才能驗證；預設的主線和 tag 來源檢查照常。試作收件只在該次重跑的私有區擺入包，日常收件仍查 `releases/`。

`content/` 是唯一文字模板，`catalog.json` 是 repo 來源白名單及精確摘錄位置；不整檔複製收據、設計、PLAYBOOK 或舊研究。`official-sources.json` 保留當輪官方文件正文指紋與用途，`platform-limits.json` 保留官方上限。工具只在 repo 外接頭生成導覽與複本，不修改原規則或 skill。

輸出拒絕既有目錄及 symlink，避免覆寫歷史。產物包括：

- `package.zip`：全部文字 payload 與 manifest。
- `payload/`：供檢視與 Project 上傳的解壓內容。
- `claude-skill.zip`：單一 skill 根資料夾、metadata 及 references。
- `release-receipt.json`：包外收據，保存整包／manifest／接頭／skill ZIP 指紋、大小、檢查及未證明項目。最終發佈 commit 由 PR／Herdr 記錄，不回填包本身。

最新交回格式修正版見 `releases/0.1.2-candidate/release-receipt.json`；`0.1.0-candidate`、`0.1.1-candidate` 保持原樣。收件端補述的操作見 `INTAKE.md`，收件後依事實／算式／預測分 frame 檢查與整批掃描見 `FRAMES.md`（RS-44），獨立回原件核實見 `VERIFICATION.md`；本人只需貼整段回答並說平台與包版號。RS-17 兩次本機彩排、原文與收件退補原因見 `rehearsals/2026-11-14/README.md`，不是平台實測或正式採用。

驗證舊包使用目前 builder 的 `--verify`，例如：

```bash
python3 research/improvement/portable/build.py --verify --output research/improvement/portable/releases/0.1.2-candidate
```

它先核對來源 tag 與 `legacy-sources.json` 的固定物件指紋，再從該來源 Git blob 載入當年 builder 到暫存目錄重建，逐檔比對（包括 receipt），最後移除暫存。只允許索引中三個固定舊版載入歷史 builder，不執行 feedback 或任意交付物提供的程式。不能用今天 HEAD 期待不同來源版本仍有相同 bytes。已發布的 0.1.x 包內三張方法卡仍為 0.1.0，不能用包版號代替方法版本。

## 來源保留與下次發佈

RS-21 保留既有 commit／tree／包 bytes／receipt，另用下列 tags 保存 squash 前的原始來源；不將來源 SHA 換成內容或時間不同的 squash commit。只記 tree SHA 不能保留當年 builder 與 commit 時間，也無法維持原 receipt 的來源承諾，所以不採用。

| 既有版本 | 固定來源 tag | 原始來源 commit |
| --- | --- | --- |
| 0.1.0 | `portable-src/0.1.0-candidate` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` |
| 0.1.1 | `portable-src/0.1.1-candidate` | `c78676fec8fe34f195a913f5762f65ab59559655` |
| 0.1.2 | `portable-src/0.1.2-candidate` | `e97575910a9db7c15bf55226ff0060248b5d63c9` |

`legacy-sources.json` 在包外固定 tag 物件 SHA 與來源 SHA；只對這三個舊版的驗證豁免主線祖先檢查，新建包沒有豁免。tags 已推到 origin，所以刪除 task 分支不會使來源成為無引用物件。禁止移動、覆寫或刪除這些 tags；抓取不帶 `+` 或 `--force`，本機已有異指紋 tag 就停止。annotated tag 本身不是伺服器端防刪鎖；本 repo 目前 GitHub 方案不支援私人 repo ruleset（查詢回 HTTP 403），因此這裡提供固定引用與替換偵測，不能宣稱管理員無法刪除。

正式發佈的新包（包含 candidate）先將模板與 builder 合併進 `main`，再從合併後的主線 commit 製包，保留確定來源 tag。RS-45 做到三張 `0.2.0-candidate` 研究卡與本機重建，見 `PATTERN-CARDS.md`。RS-51 的工作樹候選保留原件指紋，無 tag 重建可用固定來源 commit 或工作單附的 Git 物件包。正式發包時另用主線來源及可保留的版本。

1. 更新版號及 `content/release-notes.md`，審核來源後合併。既有版號、包與 receipt 不重用、不覆寫。
2. 抓取完整的 `main` 歷史並確認來源 commit 是其祖先。builder 固定檢查 `refs/remotes/origin/main`；缺少歷史或只有 task commit 都拒絕。
3. 為該主線來源建立 annotated tag，再明確推送這一個 tag，從 origin 讀回來源 SHA。衝突就停止並查明，絕不 force。
4. 在該來源版本的 checkout 執行原版 builder，輸出到新目錄，完成 `--verify` 及研究檢查；發佈產物另走 PR，不回填舊 receipt。

以另案核准的下一版為例，以下 `<主線來源完整SHA>` 必須替換為步驟一的實際來源：

```bash
if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
  git fetch --unshallow origin
fi
git fetch --no-tags origin refs/heads/main:refs/remotes/origin/main
git merge-base --is-ancestor <主線來源完整SHA> refs/remotes/origin/main
git tag -a portable-src/0.2.0-candidate <主線來源完整SHA> -m '固定 0.2.0 candidate 來源，禁止移動或刪除'
git push origin refs/tags/portable-src/0.2.0-candidate
git ls-remote origin 'refs/tags/portable-src/0.2.0-candidate*'
```

builder 不自行連網或推 tag；維護者必須先完成推送與讀回。離線檢查只能證明本機保存的主線與 tag，不能證明遠端最新狀態。

## 驗證界線

測試會驗兩次建置相同、manifest 完整閉合、精確摘錄、接頭同源、空教訓、固定 ZIP metadata，以及漂移／路徑穿越／symlink／秘密樣式／額外檔案拒絕。兩端 Project 各一檔符合已查官方限制；Claude chat skill ZIP 的數值上限官方未列，保持 unknown。

製包測試已接入 `npm run verify:research`，因此既有 CI 也會執行；CI 的 checkout 設定 `fetch-depth: 0`，並明確抓 `refs/tags/portable-src/*`，才能取得主線之外的舊來源；不能只用主線全歷史推論它包含 task commit。

從 shallow clone 模擬 CI 時，若 `git rev-parse --is-shallow-repository` 為 `true`，先跑 `git fetch --unshallow origin`。接著明抓 `git fetch --no-tags origin refs/heads/main:refs/remotes/origin/main`，因為單分支 clone 補完歷史也不一定會取得 `origin/main`。完整 `verify:research` 的 forecast registry gate 需要完整歷史，製包測試也會從固定的 RS-57 commit 重建已交付的網站附件。再跑 `git fetch --no-tags origin 'refs/tags/portable-src/*:refs/tags/portable-src/*'`，並依 [CLI 重跑操作卡](../pilot-v2/AUTORUN.md)明抓舊研究分支，供已發布的 `jcv-pilot-a 0.1.0` 驗證。接頭收據直接列已交付檔案的 SHA，操作者不用重建未交付的中間 ZIP。

去敏靠明列來源與精確摘錄，加已知秘密／絕對路徑樣式掃描；不碰私密原件作反向比對，所以不把掃描說成任意秘密不存在的全稱證明。包內沒有開發執行程式、研究原件或暗考內容。正式隔離、平台原生載入、完整研究、教訓採用及改善均未證。
