載入自檢已完成，未做研究、未查資料。結果如下：

- **包與來源**：jcv-research-portable 0.2.0 candidate，來源 commit d997b90f8664582853eebb9d157d277db300ce9d。
- **完整性**：未獨立重算。撤回狀態 unknown。
- **工具**：只有文字閱讀，沒有上網、讀圖、shell 或 validator。
- **所選方法卡**：preexisting-evidence 與 reading-operations。offline-comparison 是 BLOCKED／未證，本案不選，也不啟動比較。
- **教訓**：lessons-readable.md 顯示本版教訓為空集合。
- **已讀段落**：START-HERE.md、rules-reference.md、兩張所選卡、self-check.md、output-template.md 都已在 knowledge.md 內實際讀到，沒有漏載或截斷。
- **停止條件**：兩張卡各有其停止條件，下方 JSON 各逐字引一條。
- **未執行的關卡**：取證、claim ledger、獨立審查、日期／ledger validator、正式重算與發布都沒有做，不宣稱 PASS。三套 status 都尚未產生。
- **其他交件項目**：本輪只交載入自檢 JSON。依你指定的固定欄位，未附採用收據與 feedback JSON。

```json
{"package_version": "0.2.0", "selected_methods": [{"method_id": "preexisting-evidence", "method_version": "0.2.0-candidate"}, {"method_id": "reading-operations", "method_version": "0.2.0-candidate"}], "required_reading": ["START-HERE.md", "rules-reference.md", "methods/preexisting-evidence.md", "methods/reading-operations.md", "lessons-readable.md", "self-check.md", "output-template.md"], "stop_conditions": [{"method_id": "preexisting-evidence", "quote": "原件打不開、看不清，或只有轉載、沒有原件定位。"}, {"method_id": "reading-operations", "quote": "必讀檔或必要段落找不到、打不開，或只看到目錄沒看到內容。"}], "rule_quote": {"excerpt_id": "R-evidence", "quote": "2. **禁記憶數字**：持股％、股數、市佔、排名一律當「待驗」，實查最新申報文件（教訓：51%→實查 46.64%，NCI 連鎖重算）。"}}
```
