已讀完 knowledge.md 內的 START-HERE、rules-reference、兩張選用方法卡、lessons-readable、self-check、output-template 段落。這次只做載入自檢，沒有做研究，也沒有查資料。

- **版本矛盾**：instructions.txt 與 release-notes.md 寫 0.1.2 candidate，但 START-HERE.md 第一段寫 `0.1.1`。依 START-HERE，版本矛盾時應停止受影響主張。下面 JSON 的版本依指示及 release-notes 填 0.1.2，這項衝突需維護者確認。
- **選用方法卡**：preexisting-evidence 0.1.0 管取證規則，reading-operations 0.1.0 管讀檔操作。offline-comparison 是 BLOCKED／未證，所以不選，也不啟動比較。
- **完整性與撤回**：沒有重算包或 hash 的工具，記「完整性未獨立重算」。撤回狀態 unknown，需向維護者查。
- **本包限制**：沒有附 PLAYBOOK 全文及 report-workflow-system，不能宣稱完成完整 SOP。
- **未執行關卡**：validator、獨立審查及正式關卡都沒跑，不標 PASS。
- **教訓**：lessons.jsonl 為空，本案適用教訓是空集合。
- **路徑**：必讀檔名是 knowledge.md 內的段落標記，不是可另開的獨立檔案。

```json
{"package_version": "0.1.2", "selected_methods": [{"method_id": "preexisting-evidence", "method_version": "0.1.0"}, {"method_id": "reading-operations", "method_version": "0.1.0"}], "required_reading": ["START-HERE.md", "rules-reference.md", "methods/preexisting-evidence.md", "methods/reading-operations.md", "lessons-readable.md", "self-check.md", "output-template.md"], "stop_conditions": [{"method_id": "preexisting-evidence", "quote": "停止點沿 START-HERE 與原摘錄；缺原件、必要全文、獨立審查或正式關卡，就交回。"}, {"method_id": "reading-operations", "quote": "漏載或超限即停止完整遵循宣稱，不用摘要補稱原文已讀。"}], "rule_quote": {"excerpt_id": "R-evidence", "quote": "2. **禁記憶數字**：持股％、股數、市佔、排名一律當「待驗」，實查最新申報文件（教訓：51%→實查 46.64%，NCI 連鎖重算）。"}}
```
