已依 self-check.md「載入」項完成自檢。這只是讀回，沒有做研究、查資料、獨立審查或任何 validator。

- **版本有衝突**：instructions.txt、release-notes.md 和 HOW-TO-TRY.md 都寫 `0.1.2 candidate`，但 START-HERE.md 寫 `0.1.1`。JSON 依指示填 0.1.2，START-HERE 的寫法照留為衝突，未自行裁定。
- **選用方法卡**：`preexisting-evidence` 和 `reading-operations`，版本都是 0.1.0。
  - `offline-comparison` 是 BLOCKED／未證，只讀來了解停止狀態，未選用。
- **原規則摘錄**：選 R-evidence 第 5 條（metric 六元組），因為它直接管季度營收的期間、單位與口徑。
- **尚未做的事**：
  - 撤回狀態未知，包外收據與指紋未比對，記為「完整性未獨立重算」。
  - 本次只核到嵌入的 knowledge.md 段落。
  - 完整研究需要 PLAYBOOK 全文與 report-workflow-system，包內沒有附，所以不能宣稱完成完整 SOP。
  - 本次自檢不等於審查通過，也沒有 PASS。

```json
{"package_version": "0.1.2", "selected_methods": [{"method_id": "preexisting-evidence", "method_version": "0.1.0"}, {"method_id": "reading-operations", "method_version": "0.1.0"}], "required_reading": ["START-HERE.md", "rules-reference.md", "methods/preexisting-evidence.md", "methods/reading-operations.md", "lessons-readable.md", "self-check.md", "output-template.md", "examples/teaching-only.md"], "stop_conditions": [{"method_id": "preexisting-evidence", "quote": "停止點沿 START-HERE 與原摘錄；缺原件、必要全文、獨立審查或正式關卡，就交回。"}, {"method_id": "reading-operations", "quote": "漏載或超限即停止完整遵循宣稱，不用摘要補稱原文已讀。"}], "rule_quote": {"excerpt_id": "R-evidence", "quote": "5. **metric 六元組**：關鍵數據綁 `entity scope / metric / unit / denominator / period-asOf / methodology`，六元組不一致禁止同表比較或相加。revenue/price/shipment/capacity/ownership 不互相代稱；營收谷底≠價格谷底。已知源陷阱：FinMind 損益表=單季、現金流=累計（實證偵測）；法人買賣超單位=股（÷1000 成張）；外資持股％含策略性股東。"}}
```
