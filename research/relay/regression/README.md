# 公開回歸錯題（RS-55、RS-52）

> **重要限制：**這裡收錄的題目與答案都已在本公開庫出現過，AI 模型可能已經看過這些內容。
> **這些題目只能用來做「別再犯」的回歸檢查，絕對不能拿來宣稱方法或模型變準。**
> 要評估真正的漏找率與表現，必須使用由 t10 另存於 mac-mini 獨立帳號的新法說未公開考題。

## 來源與轉檔方式

本目錄的四份 JSON 由 [build_regression.py](build_regression.py) 直接從以下公開紀錄檔程式化轉出，**不手抄**，並於檔內 `source_provenance.source_sha256` 記錄來源檔 SHA-256：

1. **RS-55（16 格）** — 來自 [field-review.json](../../docs/imap/rotation/rs55/field-review.json)：
   - 5 格有更正（`4/2344/factors/缺`、`10/3711/factors/轉`、`9/1560/factors/轉`、`7/3443/factors/轉`、`10/3711/catalyst`）一律採用覆核更正後的定位（例如 `2344 缺` 用 `p.21, 29, 30` 而非 `p.24`；`1560 轉` 用 `p.9, 12` 而非 `p.13`）。
   - 非法說簡報來源（新聞稿、MOPS 重大訊息、季度財報新聞）照實標記 `source_type` 與 `retrieval_status: "source_not_on_hand"`，在檢索漏找率計算時排除於分母之外（標「原件不在手上」），不灌水或拉低檢索分母。其中 `6472 轉`/`缺` 雖屬季度財報新聞 PDF（`press_release`、`source_not_on_hand`），但原件紀錄具 PDF 頁碼（`[1, 3]`、`[2, 3]`），故仍留於作答漏找分母（只收法說簡報的流程在這兩題會算漏找，除非另供該份 PDF）。
2. **RS-52（5 筆）** — 來自 [disposition.json](../../docs/imap/expired-evidence/rs52/disposition.json)：
   - 僅取明確有答案的 5 筆（3 筆 `update` 對應 `supports`、2 筆 `withdraw` 對應 `weakens`）；其餘 113 筆 `await_source` 不列為本批已定答案題。
   - **與 RS-55 重疊題對齊：** `2344 缺` 依 RS-55 覆核剔除誤植之 p.24、改用 `[21, 29, 30]`；`2344 漲` 採用 RS-55 覆核精準頁 `[21]`（RS-52 原註記全欄位參考頁清單為 `19, 21, 22, 24, 30`）；`1303 轉` 並納兩份公開版簡報（`ea74c4d9…` 與 `14de2446…` p.10–12）為等價頁組，使同一題單一作答可同時通過兩批回歸測試。
   - **1303 估值／估值.EPS 撤回說明：** 該兩筆依 `disposition.json` 嚴格引用 10/27 自結簡報（`14de2446…` p.10–12）；`withdraw` 對應 `weakens`，代表新財報／簡報削弱舊估值情境；實務執行評測時，呼叫端需把舊估值主張上下文給受測流程，否則受測 AI 看不出「被削弱的對象」時答 `unknown` 屬合理反應。

## 重算與一致性檢查

```bash
python3 research/relay/regression/build_regression.py --check
```
