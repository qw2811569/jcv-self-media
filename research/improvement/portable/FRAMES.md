# 研究主張分 frame 驗證＋收尾全域掃描（RS-44 第一批）

**白話：** claude.ai／ChatGPT 交回的研究主張，現在收件後會照「事實／算式／預測」各用一套固定規則檢查，最後再把整批放在一起掃一次，找出「每筆單獨看都對、合起來卻互相打架」的地方。檢查的是格式與內部一致，**不是研究對不對；全綠不等於採用**。

日期：2026-11-19（星期四）。來源提案：[RS-39 pattern-language-fit §3.1](../../docs/harness-evolution/pattern-language-fit.md)。工具：`frames.py`（標準庫、離線、只讀）；測試：`test_frames.py`；矛盾批次：`frames-fixtures/contradiction-batch.json`。

## 1. 它接在哪裡

```
聊天端回件 → intake.py 收件（格式、敏感樣式、包指紋）→ frames.py（F1～F3＋G1～G3）→ verification.py 回原件核實（RS-40）→ 另案採用
```

- frames 只在 intake／pilot **已收下**的東西上跑，所以**不會比既有 gate 寬**：既有 gate 退件的東西 frames 不會讓它變成收件。
- frames 只多擋，不改 intake／pilot／verification 的收據、規則或 `pr_eligible`（仍是 false），也不寫任何檔案。
- 輸出只有 ID、frame、固定代碼與重算數字；來件自由文字不回顯（掃描結果裡不合 ID 格式的 id／ref 換成 `(invalid-id)`／null）。

## 2. 收件後怎麼跑（Assistant 操作卡）

從 repo 根目錄執行。

| 情境 | 指令 |
| --- | --- |
| 剛收件的 checkpoint 或 feedback（用收據 ID） | `python3 research/improvement/portable/frames.py --summary intake --receipt-id r-… [--intake-root 收件所在工作樹]` |
| RS-24 六契約＋所有已提交 checkpoint 全跑一次，附與既有 gate 的逐筆對照 | `python3 research/improvement/portable/frames.py --summary pilot`（`npm run check:research-frames` 同義） |
| 自己組好的 frame 批次（`rs.frame-batch/v1`） | `python3 research/improvement/portable/frames.py --summary check --input 批次.json` |
| 某份研究的 claim ledger | `python3 research/improvement/portable/frames.py --summary ledger stock-reports/<report-id>/corpus` |

`intake` 子指令沿用 `verification.load_receipt`：收據不是 `received`／`duplicate`、原件指紋不符、有敏感樣式就拒絕（exit 1），不跑、不顯示內容。

### 結果怎麼看

| 欄位 | 意思與下一步 |
| --- | --- |
| exit 0、`summary.clean=true` | 每筆 frame 都過、整批掃描沒抓到東西。只代表格式與內部一致，照常進 RS-40 回原件核實。 |
| exit 2、`failed_items` | 單筆 frame 不過，看 `codes`（下表）。請本人／來件端補件重交；不要手改來件。 |
| exit 2、`scan` 有東西 | 單筆都過但整批矛盾。`ids` 是牽涉的項目，`ref` 是懸空的參照。照 §5 原則處理。 |
| `labels: ["deadline_missing"]` | forecast 缺到期／結算時間：照收、但**不能計分**（RS-24 A-05／A-06 就是這樣）。 |
| `labels: ["value_unknown"]` | 值留 null 並寫了缺什麼；這是誠實的未知，不是錯。 |
| `consistency[].agree=false`（只有 `pilot`） | 既有 gate 收下、frames 卻退件，表示 frames 本身有問題，先停下來查 frames。既有 gate 退件的列標 `frame: "not_run"`、`agree: null`，不參與判定。 |
| exit 1 | 沒跑完（讀檔、收據、格式）；stderr 只有類別代碼。 |

## 3. frame 契約

批次格式：`{"schema": "rs.frame-batch/v1", "batch_id": "…", "external_ids": ["S08", …], "items": [...]}`。每個 item 必有 `frame` 與唯一 `id`（`intake.ID` 字元集），欄位一個不能多、一個不能少（除了選填的 `resolves`、`correction_ref`）。`external_ids` 是批次外已知存在的 ID（例如 pilot 來源 S04–S12）。

### F1 事實

欄位：`claim_id statement entity metric unit denominator period methodology as_of value missing status sources`。`sources[]`：`origin_id source_tier locator sha256 path published_at upstream_origin access_status`。

| 代碼 | 擋什麼 |
| --- | --- |
| `F1.six_tuple_missing` | 六元組（entity／metric／unit／denominator／period／methodology，PLAYBOOK 紀律 #5）缺或是「未知、TBD、待補」等佔位詞；分母不適用要明寫（例如 `n/a`、`不適用（絕對值）`）。 |
| `F1.period_format`、`F1.date_format`、`F1.period_as_of_mismatch` | 期間標籤要是 `YYYY`／`YYYYQn`／`YYYYHn`／`YYYY-MM`／完整日；`as_of` 要完整日（可帶（星期X），星期要對，沿用 `validate_ledger.DATE_RE`）且等於期間末。來源 `published_at` 另可只寫年／月或「精確日未公告」（PLAYBOOK 紀律 #4），但不能是說明句。 |
| `F1.value_format`、`F1.unknown_without_reason`、`F1.value_without_readable_source`、`F1.unknown_filled` | 值只收十進位字面值；未知留 null 並在 `missing` 寫缺什麼；有值就要有 `access_status=read` 的來源；沒讀到原件卻填指紋＝未知被填成值。 |
| `F1.source_tier`、`F1.locator_format`、`F1.locator_unresolved`、`F1.source_missing`、`F1.source_hash_mismatch` | tier 只收 `validate_ledger.TIERS` 或 null（null 永遠不算一手）；定位要是不帶帳密的 http(s)，或 `repo://` 指向 repo 內真實存在的路徑；有 `path` 就用 `pilot.source_status` 重算 hash。 |
| `F1.single_source_confirmed`、`F1.confirmed_without_primary`、`F1.confirmed_sources_not_distinct` | `confirmed` 要 ≥2 個 strip 後不同的有效 origin、≥1 一手 tier（同 validate_ledger），而且這幾個來源不能同定位、同內容指紋，或只差全半形／大小寫（`TPEx-6182` 與 `tpex-6182` 算同一個；這點比 validate_ledger 只做 strip 嚴）。 |

### F2 算式

欄位：`claim_id statement operation inputs rounding claimed tolerance`。`inputs[]`：`name value unit refs entity metric period`。`operation` 只有 `yoy_pct`（current, base）、`ratio_pct`（part, whole）、`difference`（left, right）、`sum`（兩個以上）。`rounding` 是 null（精確比）或 `{"mode": "ROUND_HALF_UP", "places": n}`。

| 代碼 | 擋什麼 |
| --- | --- |
| `F2.expression_not_allowed`、`F2.operation_not_allowed` | 任何層級出現 expression／formula／eval／sql 等欄名，或輸入值寫成算式；算式只能是固定 operation。 |
| `F2.inputs_incomplete`、`F2.input_provenance` | 輸入名要剛好是該 operation 要的（NFKC、去空白後比，重複就擋）；每個輸入要有單位、引用與 entity／metric／period。 |
| `F2.unit_mismatch`、`F2.result_unit_mismatch` | 輸入單位要相同；結果單位固定（年增率、占比是 `%`；百分比相減是 `percentage-point`）。 |
| `F2.recompute_mismatch`、`F2.division_by_zero` | 用 Python 有理數（`Fraction`）獨立重算、照宣告精度四捨五入（與 `p4_diagnostic.fixed` 同法），差距大於 `tolerance` 就擋，`labels` 附重算值。 |

### F3 forecast

欄位：`claim_id statement entities metric operator threshold unit window baseline invalidation due_at settle_by deadline_missing probability registry_ref received_at`。`baseline[]`：`entity metric period value unit refs`。

| 代碼 | 擋什麼 |
| --- | --- |
| `F3.operator`、`F3.threshold_format`、`F3.expression_not_allowed` | operator 只收 `> >= < <=`；門檻是字面值；不能夾帶算式欄。 |
| `F3.window`、`F3.baseline_missing`、`F3.invalidation_missing`、`F3.subject_missing` | 窗口兩端都是含時區時間且先後正確；基準要有數字、單位、期間、引用；失效條件要寫。 |
| `deadline_missing`（標籤）、`F3.deadline_missing_unexplained`、`F3.deadline_incomplete`、`F3.deadline_order`、`F3.deadline_conflict` | `due_at`、`settle_by` 都缺 → 標 `deadline_missing`、不能計分，且要寫明缺什麼；只給一個、結算早於到期、到期早於窗口結束都擋。 |
| `F3.probability_without_registry` | 機率與 `registry_ref` 預設 null，任一非 null 就擋（同 pilot `unsupported_registry_or_confidence`；正式登錄只從原 registry 投影）。 |
| `F3.late` | 收件（登錄）時間不能晚於窗口開始。pilot／intake 路徑用的是 pilot 事件的伺服器收件時間；`check` 子指令的 `received_at` 是批次自填，**不證時序**。 |

### 收尾全域掃描

| 代碼 | 抓什麼 |
| --- | --- |
| `G1.value_conflict`、`G1.unit_conflict`、`G1.denominator_conflict`、`G1.methodology_conflict` | 同一（entity、metric、period）在 F1 事實、F2 輸入、F3 基準之間出現不同值、不能換算的單位、不同分母或不同方法。entity 有股票代號就用代號對；已知尺度（元／仟元／百萬元、股／張）先換算再比。 |
| `G2.confirmed_shared_origin`、`G2.duplicate_sources` | 跨整批把 origin 併成等價類（同 origin_id、同正規化網址〔去 www、fragment、utm 參數〕、同內容指紋、別筆宣告的上游 origin）；`confirmed` 併完不足兩類就報。單筆 F1 看得到的同定位已由 F1 擋，這裡只報整批才看得出的。 |
| `G3.dangling_ref`、`G3.dangling_gap_ref`、`G3.gap_not_covering_claim`、`G3.cites_closed_gap`、`G3.gap_filled_not_closed`、`G3.duplicate_id` | 引用不存在的 claim／缺口；checkpoint finding 把缺口代號掛到該缺口沒涵蓋的 claim；引用已關閉的缺口；有項目 `resolves` 某缺口但缺口還開著（前向參照沒清掉）。 |

## 4. 既有格式怎麼轉成 frame（adapter）

| 來源 | 轉法 |
| --- | --- |
| RS-24 六契約（`rs.pilot/v1`） | 六個凍結 rule id 各有固定對照：兩筆事實拆成每期一筆 F1（`RS24-A-01:2026H1` 等），兩筆算式各一筆 F2，兩筆 forecast 各一筆 F3。輸入單位、期間與 metric 名是凍結規則的語意（例如 rs-h1-yoy 的輸入是前後年 H1 合併月營收累計，單位 TWD 仟元），不是新判斷。來源取自 `sources.json` 的路徑與 hash；契約沒有 tier，所以 tier 為 null。 |
| pilot 盲點 | gap，狀態都是 open（pilot 盲點沒有一個已補齊）；訂正只是部分補件說明，不當關閉。 |
| checkpoint（`rs.pilot-checkpoint/v1`） | finding 是自由文字：只抽 claim_id 與文中的缺口代號（`B-…`）給 G3，**不從文字猜數字**；它引用的契約照上列跑 F1～F3。 |
| intake feedback | 主張是自由文字（VERIFICATION.md：只能人工核對），只驗來源層（日期、定位、未知被填成值）與 G2。 |
| claim ledger | `validate_ledger.check_ledger` 原樣跑；每列轉 F1（ledger 沒有值欄，value=null 並註明），加驗日期格式與 G1／G2。 |

## 5. 這次的結果（2026-11-19（星期四）實跑）

- **RS-24 六契約、RS-26 四份樣本、11/19 兩平台試用三份真回件**（`ckpt-jcv-pilot-a-c2g-20261119T0514-01`、`-02`、`06e80dd0-…`），加上 RS-41 三份 CLI 代跑，共 6 契約＋10 份 checkpoint：frame 結論與 `pilot.validate`／`pilot_projection.checkpoint_errors` **逐筆一致**，全部通過，整批掃描 0 筆。「不比既有 gate 寬」靠的是流程設計（frames 只跑在已收件的東西上）；真資料裡沒有可重跑的退件內容（pilot 退件事件的 `record` 是 null），所以這一邊不是實測出來的。三份真回件引用的缺口代號都存在、也都涵蓋所引的 claim。也就是說，**這三份真回件沒抓到問題**；ChatGPT 反向停點一個缺口代號都沒帶，frames 不把「沒帶」當錯。
- **矛盾批次 7 案**（每筆 frame 單獨全綠，G 全抓到）：同公司同期兩筆不同營收、forecast 基準與另一筆事實不同、兩筆宣稱獨立其實同一份新聞稿、兩個網址其實同內容、算式引用不存在的 claim、待補項已補但沒關、缺口代號掛錯 claim。拿掉這 7 案後 RS-24 正本零誤報。
- **順手掃現有 4 份研究帳本**：ASE、群創全綠；矽晶圓舊帳本本來就不過 `validate_ledger`（舊 schema，未改）。6862 帳本第一次掃到 6 筆，其中 5 筆是 frames 自己誤擋（`repo://` 內部定位、經濟部網址的 `code=` 參數），已修；剩下 **C084**（順絡電子資料中心營收占比，`confirmed`）的兩個來源（投資者關係紀錄、2025 年報）列的是同一個巨潮資訊網入口頁，機械上分不出是兩份文件。第一版 F1 沒擋、G2 才抓到，依 RS-39 原則**先修 gate**：F1 加「confirmed 的來源不能同定位／同指紋」，並把這筆存成負件。這不是說 C084 錯了，是定位不夠細、無法機械證明兩源獨立；要不要補精確定位由該案研究 owner 決定，本票不改研究資料。

## 6. 原則：全綠後掃描仍抓到漏網

先修 gate（讓該屬的 frame 自己擋得到），再把真漏網存成負件（`test_frames.py` 的 `NEGATIVES`，必須寫真實出處）。不為湊覆蓋率寫沒有真實失敗來源的測試。G 掃描的發現不改單筆 frame 判定，另列在 `scan`。

目前 `NEGATIVES` 17 筆是真實歷史漏網（validate_ledger 歷輪對抗案例、RS-17 退補、RS-24 期限缺件與分母待核、RS-32 拒收、RS-40 已知缺口、PLAYBOOK 記載的事故、本票抓到的 C084）。brief 第 1 點列名、但找不到實際發生過的失敗的規則（例如 F3 不可含 expression、窗口顛倒），另列 `SPEC_GUARDS` 17 筆，出處寫規格原文，**不算歷史漏網**；日後真的漏了，就改列進 `NEGATIVES`。

## 7. 第二批介面（本票不做）

| 項目 | 預留 |
| --- | --- |
| F4 事件 | `frame: "F4"`；欄位沿用 validate_ledger event extension（instrument／amount／conditions／stage／recognition），stage 列舉 `validate_ledger.STAGES`。 |
| F5 缺口 | 目前的 `gap` 只有 G3 需要的最小欄位（`affected_claims status resolved_by`）；F5 要補 requirement_id、補齊觸發條件與「未知不得填成 false／0」的內容檢查，`check_gap` 是擴充點。 |
| F6 判斷包提案 | 交 P4 前的 rubric／judgment；接 RS-42 的 `check_p4_handoff.py`，不另抄 P4 schema。 |
| F7 checkpoint | 已由 `pilot_projection.checkpoint_errors` 負責；frames 只用它的 finding 做 G3。 |
| G4 未知傳播、G5 敘事對表、G6 覆蓋對帳 | 掃描函式照 `scan_g1(items)` 的形狀新增 `scan_g4…g6`，在 `check_batch` 串接；G5 需要 ledger 值欄或正文數字抽取，現在的 ledger adapter 已把 value 標成「交 G5」。 |

### F5 缺口報告項

RS-49 起，Assistant 在接手結果報告核對 `limitation` 開頭的代碼。逐筆用同版附件的 `blindspots[].id` 和 `affected_claims` 核對陳述 ID。報告列出合規筆數／總筆數，並以 checkpoint ID、claim ID 記下缺碼、開頭格式不符或代碼無法對應的筆。父存檔若原本缺碼，另外引用接手收件原文的更正紀錄，保留舊筆本身的缺碼記錄。

F5 暫由 Assistant 在報告核對；現行 G3 會檢查已引用的缺口代碼，缺碼筆可照常收件。這樣已提交的舊父 findings 能原樣接續，本人也不用為了補代碼回網頁重交。歷史對照可用 `1119b` 的反向停點 `93e58c8`，三筆都缺碼。代碼對應只確認能追到附件中的缺件，原件核實仍走 RS-40。

## 8. 已知缺口（不修，記在這裡）

- G1 只認寫死的單位尺度；`TWD 仟元` 與 `千元` 視為同尺度，但其他寫法（例如「新臺幣千元」）不認得就當單位衝突。metric 名稱要逐字相同才會被放在一起比，「Revenue」與「營收」不會互比。
- entity 有一個股票代號就用代號，沒有代號用正規化名稱；名稱寫法不同（簡稱、英文名）不會被當成同一家。
- G2 只認得同 origin_id、同網址、同指紋或明確宣告的上游；publisher 欄寫「轉載…」這種文字不解析（例如 6862 C001 的 FinMind 轉載交易所資料，被記成 official 第三源；即使拿掉仍有兩個獨立官方源，所以不影響該筆）。入口頁網址（同一網址掛多份文件）會讓不同文件被併成同源，這是故意保守。
- F2 只有四種 operation；A-06 那種「兩家年增率相減」只在 F3 檢查欄位，未來結果出來時的重算要另加 operation。
- 契約 adapter 依賴六個凍結 rule id；新 rule 不會被猜，會被標成 `frame_unknown`。
- checkpoint finding 的自由文字只抽缺口代號；文字內容對不對（例如公司家數寫錯）frames 看不到，仍交人工與 RS-40 核實。
- `G3.gap_filled_not_closed`、`G3.cites_closed_gap` 目前只在手組批次上有作用：pilot 盲點沒有一個已補齊，adapter 也不產生 `resolves`。盲點狀態只認 `missing_inputs`、`independently_verified_missing` 兩種未補齊狀態；出現看不懂的狀態不猜成 open，會以 `GAP.fields` 擋下給人看。
- `check` 子指令吃的是 Assistant 自組批次，`received_at`、`external_ids` 都是自填；它證格式與內部一致，不證時序或外部 ID 真的存在。

## 9. 不證明

- 研究內容正確、官方原件、同口徑：frames 只核格式與內部一致。
- 聊天端真的照 frame 格式交件：目前回件是 checkpoint／feedback，frame 批次由 Assistant 用 adapter 產生；聊天端直接交 `rs.frame-batch/v1` 還沒試。
- 任何候選可以入正本或採用：仍走 RS-40 核實與另案裁示。
- 現有研究帳本全面掃描：只在本機順手跑了 4 份，沒有接進 CI（矽晶圓舊帳本會讓它永遠紅）。

## 10. 檢查

```bash
python3 -m unittest discover -s research/improvement/portable -p 'test_*.py' -v
npm run verify:research   # 已含 test_frames.py 與 check:research-frames
```

環境入口給 Assistant 外層代跑（本票在開發機 jcv-code-dev 本機跑過一次：PASS，revision 139，state SHA256 bf7e7fff…daaba）：

```bash
python3 /home/chenkuichen/.config/jcv-development/shared-context.py check
```
