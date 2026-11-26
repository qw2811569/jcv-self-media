已讀 knowledge.md 中 START-HERE.md、rules-reference.md、三張方法卡、self-check.md、output-template.md 與 lessons-readable.md 的段落，並依這些段落完成載入自檢。

- **版本**：包版本是 0.2.0（candidate），來源 commit 是 d997b90f8664582853eebb9d157d277db300ce9d。
- **完整性**：本輪沒有包外收據，也沒有重算工具，所以「完整性未獨立重算」。撤回索引狀態是 unknown。
- **選用方法卡**：本案要做某一季營收的公開取證，選用 preexisting-evidence 與 reading-operations。
- **不選的卡**：offline-comparison 仍是 BLOCKED／未證，所以不選，也不啟動比較。
- **工具**：只做了文字閱讀。沒有使用網頁工具、shell 或 validator，也沒有查任何資料。
- **未做的關卡**：營收數字取證、claim ledger、獨立審查、日期／ledger validator、全文 PLAYBOOK 與 report-workflow-system 的 Preflight 都沒有做，不宣稱 PASS。
- **教訓**：本版教訓為空集合。

```json
{"package_version": "0.2.0", "selected_methods": [{"method_id": "preexisting-evidence", "method_version": "0.2.0-candidate"}, {"method_id": "reading-operations", "method_version": "0.2.0-candidate"}], "required_reading": ["START-HERE.md", "rules-reference.md", "methods/preexisting-evidence.md", "methods/reading-operations.md", "lessons-readable.md", "self-check.md", "output-template.md"], "stop_conditions": [{"method_id": "preexisting-evidence", "quote": "原件打不開、看不清，或只有轉載、沒有原件定位。"}, {"method_id": "reading-operations", "quote": "必讀檔或必要段落找不到、打不開，或只看到目錄沒看到內容。"}], "rule_quote": {"excerpt_id": "R-evidence", "quote": "2. **禁記憶數字**：持股％、股數、市佔、排名一律當「待驗」，實查最新申報文件（教訓：51%→實查 46.64%，NCI 連鎖重算）。"}}
```
