# 研究可攜包 0.1.2 candidate

本目錄可離線產生供 claude.ai／ChatGPT 試用的文字包；只是候選，沒有上傳、正式採用或方法改善證據。
本人要試才需依產物的 HOW-TO-TRY.md 手動上傳；日常使用不需要開發機在線，正式收件與規則晉級仍回原流程。

## 維護者建置

從 repo 根目錄執行，Python 3.9 以上及本機 Git 即可，無第三方套件、網路、行情或模型呼叫：

```bash
python3 research/improvement/portable/build.py --source-commit HEAD --output .tmp/portable-new
python3 -m unittest discover -s research/improvement/portable -p 'test_*.py' -v
npm run verify:research
```

來源版本必須已提交，`catalog.json` 的固定來源指紋必須相符；來源漂移就停止，不能只更新 SHA 掩蓋語義變更。建置只從該 commit 的 Git blob 明列讀取，忽略工作樹未提交修改與包外資料。`generated_at` 使用來源 commit 時間；ZIP 固定時間／排序／權限，使用 STORE 避免壓縮器差異。同一來源 commit 的所有 bytes 相同。

`content/` 是唯一文字模板，`catalog.json` 是 repo 來源白名單及精確摘錄位置；不整檔複製收據、設計、PLAYBOOK 或舊研究。`official-sources.json` 保留當輪官方文件正文指紋與用途，`platform-limits.json` 保留官方上限。工具只在 repo 外接頭生成導覽與複本，不修改原規則或 skill。

輸出拒絕既有目錄及 symlink，避免覆寫歷史。產物包括：

- `package.zip`：全部文字 payload 與 manifest。
- `payload/`：供檢視與 Project 上傳的解壓內容。
- `claude-skill.zip`：單一 skill 根資料夾、metadata 及 references。
- `release-receipt.json`：包外收據，保存整包／manifest／接頭／skill ZIP 指紋、大小、檢查及未證明項目。最終發佈 commit 由 PR／Herdr 記錄，不回填包本身。

最新交回格式修正版見 `releases/0.1.2-candidate/release-receipt.json`；`0.1.0-candidate`、`0.1.1-candidate` 保持原樣。收件端補述的操作見 `INTAKE.md`；本人只需貼整段回答並說平台與包版號。RS-17 兩次本機彩排、原文與收件退補原因見 `rehearsals/2026-11-14/README.md`，不是平台實測或正式採用。

重建時從該收據讀 `source_commit_sha`，用它取代上述 HEAD，輸出到新目錄，再逐檔比 SHA；不能用今天 HEAD 期待不同來源版本仍有相同 bytes。建置程式也必須來自該固定來源版本；目前的 0.1.2 builder 不能直接重建 0.1.0／0.1.1，須在該舊來源的獨立 checkout 用原版 builder。三張方法卡仍為 0.1.0，不能用包版號代替方法版本。

## 驗證界線

測試會驗兩次建置相同、manifest 完整閉合、精確摘錄、接頭同源、空教訓、固定 ZIP metadata，以及漂移／路徑穿越／symlink／秘密樣式／額外檔案拒絕。兩端 Project 各一檔符合已查官方限制；Claude chat skill ZIP 的數值上限官方未列，保持 unknown。

製包測試已接入 `npm run verify:research`，因此既有 CI 也會執行；CI 的 checkout 已設定 `fetch-depth: 0`，才能讀回 release 收據指定的來源 commit。接頭收據直接列已交付檔案的 SHA，操作者不用重建未交付的中間 ZIP。

去敏靠明列來源與精確摘錄，加已知秘密／絕對路徑樣式掃描；不碰私密原件作反向比對，所以不把掃描說成任意秘密不存在的全稱證明。包內沒有開發執行程式、研究原件或暗考內容。正式隔離、平台原生載入、完整研究、教訓採用及改善均未證。
