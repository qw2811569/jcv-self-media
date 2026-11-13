---
method_id: preexisting-evidence
method_version: 0.1.0
status: preexisting
validation_result: 原有規則摘錄，未證本包改善
source_repo: qw2811569/jcv-self-media
source_commit_sha: 5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed
---

# 既有取證規則卡

此卡只索引精確摘錄，不改研究語義，也不宣稱與私密 H0 附件 bytes 相同。來源、完整 SHA、原章節及精確段落在 rules-reference.md；核准依據是來源原有規則，RS-15 沒有核准新研究方法。

| 欄位 | 內容 |
| --- | --- |
| 觸發／目的 | 在既有研究規則內盤點範圍、回原件取證、保留可追查的主張與缺口。 |
| 前置／輸入 | 明確題目、必答項、資料截至日、公開／獲准原件及可讀來源；先盤點既有研究。 |
| 適用 | 取證與研究候選；不是全研究 SOP 的替代品。 |
| 不適用 | 原件不可讀、授權不明、要求正式估值／完整族群報告而未補全文及原出口。 |
| 工具 | 文字、必要原圖與公開來源；原 validator／重算環境未附，未跑就列未驗。 |
| 輸出 | coverage、entity map、claim ledger、原文定位、缺口、實際覆核、三套 status 與回流。 |
| 重驗 | 來源更正、新資訊時點、版本衝突、資料到期或工具／模型變更。 |

## 按原文章節做，不另寫第二套規則

1. 盤點與範圍：讀 `R-preflight`、`R-scope`；完整研究仍需所指全文。這次索引缺全庫就列「未查完整舊案」。
2. 取證與資料：讀 `R-evidence`、`R-company`；保留 entity、期間、單位、分母、方法與日期，原件讀值／計算／推論分開。
3. 主張入帳：逐欄遵循 `R-ledger`，單源保持 unverified；多家轉載不增加獨立 origin。修正與未知要傳到產物，不以記憶補數字。
4. 審查與出口：讀 `R-review`、`R-status`、`R-current-routing`，保留獨立錨值、反方及真實審查收據。聊天自檢不能代替原出口。
5. 結束交件：依 output-template.md 列已做／未做／缺證、採用動作及 feedback；原有規則的行為記 preexisting，不歸因為新教訓。

檢查清單：範圍未漏、每個數字有定位、來源獨立性未湊數、未知連帶降級、未執行驗證照列。停止點沿 START-HERE 與原摘錄；缺原件、必要全文、獨立審查或正式關卡，就交回。

輸入／輸出示例：見 examples/teaching-only.md。必交輸出欄位：見 output-template.md；範例不是研究驗收。
