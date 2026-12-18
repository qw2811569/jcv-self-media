# 公開回歸錯題（RS-55、RS-52）

> **重要限制：**這裡收錄的題目與答案都已在本公開庫出現過，AI 模型可能已經看過這些內容。
> **這些題目只能用來做「別再犯」的回歸檢查，絕對不能拿來宣稱方法或模型變準。**
> 要評估真正的漏找率與表現，必須使用由 t10 另存於 mac-mini 獨立帳號的新法說未公開考題。

## 來源與轉檔方式

本目錄的四份 JSON 由 [build_regression.py](build_regression.py) 直接從以下公開紀錄檔程式化轉出，**不手抄**，並於檔內 `source_provenance.source_sha256` 記錄來源檔 SHA-256：

1. **RS-55（16 格）** — 來自 [field-review.json](../../docs/imap/rotation/rs55/field-review.json)：
   - 5 格有更正（`4/2344/factors/缺`、`10/3711/factors/轉`、`9/1560/factors/轉`、`7/3443/factors/轉`、`10/3711/catalyst`）一律採用覆核更正後的定位（例如 `2344 缺` 用 `p.21, 29, 30` 而非 `p.24`；`1560 轉` 用 `p.9, 12` 而非 `p.13`）。
   - 題庫**不寫死**「原件是否在手上」，僅保留不變的 `source_type`（例如 `deck`、`press_release`、`mops_announcement`）；評分時一律依外部傳入的 `--doc-manifest`（`original_sha256`）動態判定該題任一組等價答案的原件是否在手上。不在對照表內的題目不計入檢索／作答漏找分母，並於 `corpus_coverage` 與 `exclusion_warnings` 明顯另列「原件不在手上」件數（例如只帶 12/9 簡報複本對照表時，RS-55 僅 4 題在手上、12 題列為原件不在手上；帶齊 10 份簡報時為 10 題在手上、6 題非簡報排除）。
   - 其中 `6472 轉`/`缺` 屬季度財報新聞 PDF（`source_type: "press_release"`），固定不進簡報檢索分母；若未將其 PDF SHA 納入 `--doc-manifest`，作答漏找亦自動排除為「原件不在手上」（若納入則會要求引到對應頁碼）。
2. **RS-52（5 筆）** — 來自 [disposition.json](../../docs/imap/expired-evidence/rs52/disposition.json)：
   - 僅取明確有答案的 5 筆（3 筆 `update` 對應 `supports`、2 筆 `withdraw` 對應 `weakens`）；其餘 113 筆 `await_source` 不列為本批已定答案題。
   - **與 RS-55 重疊題對齊：** `2344 缺` 依 RS-55 覆核剔除誤植之 p.24、改用 `[21, 29, 30]`；`2344 漲` 採用 RS-55 覆核精準頁 `[21]`（RS-52 原註記全欄位參考頁清單為 `19, 21, 22, 24, 30`）；`1303 轉` 並納兩份公開版簡報（`ea74c4d9…` 與 `14de2446…` p.10–12）為等價頁組，使同一題單一作答可同時通過兩批回歸測試。
   - **1303 估值／估值.EPS 欄位與撤回說明：** `search.py` 僅支援「轉、缺、漲、財、催化」五欄，因此這兩題於檢索漏找自動排除為 `excluded_unsupported_search_field`（作答檔這兩題允許 `search_output_sha256: null`）。該兩筆依 `disposition.json` 嚴格引用 10/27 自結簡報（`14de2446…` p.10–12）；`withdraw` 對應 `weakens`，代表新財報／簡報削弱舊估值情境；實務執行評測時，呼叫端需把舊估值主張上下文給受測流程，否則受測 AI 看不出「被削弱的對象」時答 `unknown` 屬合理反應。

## 重算與一致性檢查

```bash
python3 research/relay/regression/build_regression.py --check
```

## 離線卡片回歸的缺件比對

`card_regression.py record` 會收下 `rk card --offline` 回傳結束碼 0 或 3 且通過驗證的 `rk-card/v1` 卡。
`rk-card-regression/v1` 的每張卡用 `card_exit` 記錄原結束碼，`missing` 取自 `body.missing`，
只保留 `dataset`、`reason`，依這兩欄去重並按字典序排列。沒有缺件就記 `[]`。收據也只列基準卡的缺件名稱與原因，不帶筆數或數值。

`verify` 逐張比對。缺件相同且其餘欄位一致時回 0。缺件或結束碼改變時回 3，並在該代號的 `changed[].fields` 列出 `missing` 或 `card_exit`。
舊版 manifest 缺少這兩欄時，分別按 `[]` 和 `0` 比對，原檔不變。
若結束碼為 3 且 stdout 沒有合法卡，`record` 不建立基準，`verify` 則列出 `"missing": "card"`。

每張基準卡的 `industry_basis` 以波段指標（`swing`）實際引用的資料為準。若 `inputs` 沒有任何 `industry_index` 日列，就記為 `none`（沒有可用的產業指數），不論缺件原因或是否已有分類。若有引用，`as_of` 表示分類在截止時已公布，`later_snapshot` 表示回用截止後最早的快照。只有回用快照時，卡片才會標出快照日期，產業指數日資料仍受原截止時間限制。`record` 和 `verify` 用 `by_industry_basis` 分別統計本次成功產生的卡片，包含有缺件的卡片。舊基準缺少此欄時，`verify` 略過該欄比對，保留其餘檢查與原檔。
