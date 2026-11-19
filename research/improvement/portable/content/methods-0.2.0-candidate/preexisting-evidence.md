---
method_id: preexisting-evidence
method_version: 0.2.0-candidate
status: candidate
validation_result: readback-comparison-only；未證改善
based_on: preexisting-evidence 0.1.0（規則摘錄仍為 preexisting）
source_repo: qw2811569/jcv-self-media
source_commit_sha: {{SOURCE_COMMIT}}
---

# 既有取證規則卡（pattern 格式候選）

## 先做這段：必讀、停止、必答

**必讀（缺一份就停）：** START-HERE.md → rules-reference.md 的 `R-preflight`、`R-scope`、`R-evidence`、`R-company`、`R-ledger`、`R-review`、`R-status`、`R-current-routing` → 本卡 → methods/reading-operations.md → self-check.md → output-template.md。

**停止條件（任一成立：停止受影響主張，交回，不往下做）：**

1. 原件打不開、看不清，或只有轉載、沒有原件定位。
2. entity、期間、單位、分母或口徑互相矛盾，自己無法排除。
3. 想用記憶、推估或別期數字補空格。
4. 必要全文、獨立審查或正式關卡沒有做，卻要寫成通過。

**必答（交件前逐項打勾）：** 每個主張的原件定位；ledger 狀態碼；缺口代碼（`B-…` 或 output-template 的缺口欄）；三套 status 分開；未做的關卡清單。

## 這張卡是什麼

只是既有規則的索引與讀取順序，研究語義不變；規則本身在 rules-reference.md 的精確摘錄，那些摘錄仍是 `preexisting`。本版新增的「作用力、失敗樣態、驗證、關係」是候選說明，**沒有證據證明它讓研究變好**，只做過讀回比較。

| 欄位 | 內容 |
| --- | --- |
| 觸發／目的 | 在既有研究規則內盤點範圍、回原件取證、保留可追查的主張與缺口。 |
| 前置／輸入 | 明確題目、必答項、資料截至日、公開／獲准原件及可讀來源；先盤點既有研究。 |
| 不適用 | 原件不可讀、授權不明、要求正式估值／完整族群報告而未補全文及原出口。 |
| 輸出 | coverage、entity map、claim ledger、原文定位、缺口、實際覆核、三套 status 與回流。 |
| 重驗 | 來源更正、新資訊時點、版本衝突、資料到期或工具／模型變更。 |

## 步驟（照原文章節，不另寫第二套規則）

1. 盤點與範圍：讀 `R-preflight`、`R-scope`；這次沒查完整舊案就寫「未查完整舊案」。
2. 取證與資料：讀 `R-evidence`、`R-company`；entity、期間、單位、分母、方法與日期一起記，讀值／計算／推論分開。
3. 主張入帳：逐欄遵循 `R-ledger`；單源保持 unverified，多家轉載不增加獨立 origin。
4. 審查與出口：讀 `R-review`、`R-status`、`R-current-routing`；聊天自檢不能代替原出口。
5. 交件：照 output-template.md；原有規則的行為記 preexisting，不歸因為新教訓。

## 作用力（為什麼會拉扯）

| 拉扯 | 這張卡選哪邊 |
| --- | --- |
| 要快交件 vs. 每個數字都回原件 | 回原件。來不及就把該主張標未驗並列補件，不用轉載或記憶頂上。 |
| 把必答填滿 vs. 誠實寫未知 | 寫未知並寫缺什麼；可查卻沒查不能叫合理未知。 |
| 多個來源看起來比較可信 vs. 來源其實是同一份 | 先併同源再數；同一入口頁、同一新聞稿的轉載只算一個 origin。 |
| 回答好讀 vs. 交回可追溯 | 可追溯優先：狀態碼與缺口代碼不能為了好讀省掉。 |

## 失敗樣態與反例（只取真實紀錄）

| 真實失敗 | 出處 | 這張卡怎麼防 |
| --- | --- | --- |
| 回件的三筆 finding 沒帶 ledger 狀態碼與 `B-` 缺口代碼，可追溯性比同包另一平台弱。 | 2026-11-19 兩平台試用第 3 步（ChatGPT 網頁反向停點），`research/improvement/pilot-v2/reports/2026-11-19-two-platform-l1.md` 主表。 | 必答清單明列狀態碼與缺口代碼。 |
| 同一個父狀態，CLI 接手一次 3/6 帶缺口代碼、另一次 0/6。 | 同上報告〈自動重跑工具〉。 | 同上；這是單次觀察，不是平台差異結論。 |
| `confirmed` 主張的兩個來源列的是同一個入口頁網址，機械上分不出是兩份文件。 | `research/improvement/portable/FRAMES.md` §5 的 C084。 | 「先併同源再數」；定位要細到能區分文件。不是說該主張錯了。 |
| 自稱「精確摘錄」，卻把表格分隔與空白改排成全形。 | `research/improvement/portable/rehearsals/2026-11-14/README.md` 檢查表（修正版）。 | 引原文就逐字貼；改了格式就不能叫精確摘錄。 |
| `data_as_of` 填了一段說明文字，不是日期或 unknown。 | 同上〈收件處置與真正缺件〉。 | 未知就寫 `unknown`，理由另寫。 |
| 外部事實只有已保管快照，官方原表、年報頁碼都沒取得，只能維持 `unverified`。 | `research/improvement/portable/VERIFICATION.md`〈本人兩平台試用第 1 步的演練〉。 | 原件不可得就停在 unverified，不升級。 |

反例：「拿記憶中的數字補 Q2，標 confirmed，因為模型很有把握」——違反禁記憶數字、期間口徑與 confirmed 准入（見 examples/teaching-only.md）。

## 驗證（交回後怎麼查）

| 要查的事 | 開發機收件端的固定檢查 | 只能人工 |
| --- | --- | --- |
| 六元組齊、未知沒被填成值、有值就有讀過的來源 | F1：`F1.six_tuple_missing`、`F1.unknown_filled`、`F1.value_without_readable_source` | 原件裡的數字是否真的是這個值 |
| confirmed 至少兩個獨立 origin 且含一手 | F1：`F1.single_source_confirmed`、`F1.confirmed_sources_not_distinct`；整批 G2：`G2.confirmed_shared_origin` | 兩份文件內容上是否真的獨立 |
| 同 entity／期間的數字、單位、分母、方法互不矛盾 | G1：`G1.value_conflict` 等 | 口徑實質是否相同（寫法不同時 G1 認不出） |
| 缺口代碼掛對 claim、沒有懸空參照 | G3：`G3.dangling_gap_ref`、`G3.gap_not_covering_claim` | finding 自由文字內容對不對 |
| 算式重算 | F2（只有 `yoy_pct`、`ratio_pct`、`difference`、`sum`） | 其他算法 |

聊天端不能跑這些檢查；它們在收件後由開發機跑（說明在 repo 的 FRAMES.md，不在本包內）。全綠只代表格式與內部一致，不代表研究正確。

## 與其他卡的關係

- **reading-operations（先做）**：讀不到原件就沒有取證；先依它確認檔案真的開得到。
- **offline-comparison（不要混用）**：這張卡的成果不能拿來宣稱哪個方法比較好；比較仍是 BLOCKED。
- **output-template.md（交件格式）**：必答清單的欄位在那裡；ledger 照 `R-ledger`，回流格式不能取代 ledger。
