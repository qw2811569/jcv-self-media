# 公開回歸錯題（RS-55、RS-52）

> **重要限制：**這裡收錄的題目與答案都已在本公開庫出現過，AI 模型可能已經看過這些內容。
> **這些題目只能用來做「別再犯」的回歸檢查，絕對不能拿來宣稱方法或模型變準。**
> 要評估真正的漏找率與表現，必須使用由 t10 另存於 mac-mini 獨立帳號的新法說未公開考題。

## 來源與轉檔方式

本目錄的四份 JSON 由 [build_regression.py](build_regression.py) 直接從以下公開紀錄檔程式化轉出，**不手抄**，並於檔內 `source_provenance.source_sha256` 記錄來源檔 SHA-256：

1. **RS-55（16 格）** — 來自 [field-review.json](../../docs/imap/rotation/rs55/field-review.json)：
   - 5 格有更正（`4/2344/factors/缺`、`10/3711/factors/轉`、`9/1560/factors/轉`、`7/3443/factors/轉`、`10/3711/catalyst`）一律採用覆核更正後的定位（例如 `2344 缺` 用 `p.21, 29, 30` 而非 `p.24`；`1560 轉` 用 `p.9, 12` 而非 `p.13`）。
   - 非法說簡報來源（新聞稿、MOPS 重大訊息、季度財報新聞）照實標記 `source_type` 與 `retrieval_status: "source_not_on_hand"`，在檢索漏找率計算時排除於分母之外（標「原件不在手上」），不灌水或拉低檢索分母。
2. **RS-52（5 筆）** — 來自 [disposition.json](../../docs/imap/expired-evidence/rs52/disposition.json)：
   - 僅取明確有答案的 5 筆（3 筆 `update` 對應 `supports`、2 筆 `withdraw` 對應 `weakens`）；其餘 113 筆 `await_source` 不列為本批已定答案題。

## 重算與一致性檢查

```bash
python3 research/relay/regression/build_regression.py --check
```
