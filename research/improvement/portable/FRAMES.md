# 研究主張分 frame 驗證與整批掃描

聊天端回件與本機研究報告都能跑分項驗證。交報告前，指定正文和必答項清單，程式會一起核對帳本、事件、缺口與正文。來源原件與研究結論仍須依現行流程核實。

日期：2026-11-19（星期四）。來源提案：[RS-39 pattern-language-fit §3.1](../../docs/harness-evolution/pattern-language-fit.md)。工具：`frames.py`（標準庫、離線、只讀）；測試：`test_frames.py`；矛盾批次：`frames-fixtures/contradiction-batch.json`。

## 1. 它接在哪裡

```
聊天端回件 → intake.py → frames.py intake → verification.py 回原件核實（RS-40）
研究報告 → frames.py report → 修正有明確證據的問題、核對有疑義的原文 → 重跑
```

- frames 只在 intake／pilot **已收下**的東西上跑，所以**不會比既有 gate 寬**：既有 gate 退件的東西 frames 不會讓它變成收件。
- frames 只多擋，不改 intake／pilot／verification 的收據、規則或 `pr_eligible`（仍是 false），也不寫任何檔案。
- `intake`、`pilot`、`check` 的掃描結果只列 ID、固定代碼與重算數字。`report` 另外列指定本機正文的行號與短片段，命中 `intake.scan` 敏感樣式的片段只留行號與提示。

## 2. 收件後怎麼跑（Assistant 操作卡）

從 repo 根目錄執行。

| 情境 | 指令 |
| --- | --- |
| 剛收件的 checkpoint 或 feedback（用收據 ID） | `python3 research/improvement/portable/frames.py --summary intake --receipt-id r-… [--intake-root 收件所在工作樹]` |
| RS-24 六契約＋所有已提交 checkpoint 全跑一次，附與既有 gate 的逐筆對照 | `python3 research/improvement/portable/frames.py --summary pilot`（`npm run check:research-frames` 同義） |
| 自己組好的 frame 批次（`rs.frame-batch/v1`） | `python3 research/improvement/portable/frames.py --summary check --input 批次.json` |
| 某份研究的 claim ledger | `python3 research/improvement/portable/frames.py --summary ledger stock-reports/<report-id>/corpus` |
| 研究報告交件前 | `npm run verify:research -- report stock-reports/<report-id>/corpus --body 報告.md --scope 本案對照.json` |

`intake` 子指令沿用 `verification.load_receipt`：收據不是 `received`／`duplicate`、原件指紋不符、有敏感樣式就拒絕（exit 1），不跑、不顯示內容。

### 結果怎麼看

| 欄位 | 意思與下一步 |
| --- | --- |
| exit 0、`summary.clean=true` | 每筆 frame 都過、整批掃描沒抓到東西。只代表格式與內部一致，照常進 RS-40 回原件核實。 |
| exit 2、`failed_items` | 單筆 frame 不過，看 `codes`（下表）。請本人／來件端補件重交；不要手改來件。 |
| exit 2、`scan` 有東西 | 整批或報告檢查有待處理事項。看 `code`、`ids` 和 `ref`。正文問題另附 `file`、`line` 和 `excerpt`。 |
| `labels: ["deadline_missing"]` | forecast 缺到期／結算時間：照收、但**不能計分**（RS-24 A-05／A-06 就是這樣）。 |
| `labels: ["value_unknown"]` | 值留 null 並寫了缺什麼；這是誠實的未知，不是錯。 |
| `consistency[].agree=false`（只有 `pilot`） | 既有 gate 收下、frames 卻退件，表示 frames 本身有問題，先停下來查 frames。既有 gate 退件的列標 `frame: "not_run"`、`agree: null`，不參與判定。 |
| exit 1 | 沒跑完（讀檔、收據、格式）；stderr 只有類別代碼。 |

## 3. frame 契約

批次格式為 `{"schema": "rs.frame-batch/v1", "batch_id": "…", "external_ids": ["S08", …], "items": [...]}`。每個 item 必有 `frame` 與唯一 `id`（`intake.ID` 字元集）。選填欄位為 `resolves`、`correction_ref`、`depends_on`、`downgrade`。`external_ids` 是批次外已知存在的 ID，例如 pilot 來源 S04–S12。主張的 `depends_on` 指向上游 ID，`downgrade` 收 `unverified`、`ACCEPTED-PARTIAL` 或 `BLOCKED`。

### F1 事實

欄位：`claim_id statement entity metric unit denominator period methodology as_of value missing status sources`。`sources[]`：`origin_id source_tier locator sha256 path published_at upstream_origin access_status`。

| 代碼 | 擋什麼 |
| --- | --- |
| `F1.six_tuple_missing` | 六元組（entity／metric／unit／denominator／period／methodology，PLAYBOOK 紀律 #5）缺或是「未知、TBD、待補」等佔位詞；分母不適用要明寫（例如 `n/a`、`不適用（絕對值）`）。 |
| `F1.period_format`、`F1.date_format`、`F1.period_as_of_mismatch` | 期間標籤要是 `YYYY`／`YYYYQn`／`YYYYHn`／`YYYY-MM`／完整日；`as_of` 要完整日（可帶（星期X），星期要對，沿用 `validate_ledger.DATE_RE`）且等於期間末。來源 `published_at` 另可只寫年／月或「精確日未公告」（PLAYBOOK 紀律 #4），但不能是說明句。 |
| `F1.value_format`、`F1.unknown_without_reason`、`F1.value_without_readable_source`、`F1.unknown_filled` | 值只收十進位字面值；未知留 null 並在 `missing` 寫缺什麼；有值就要有 `access_status=read` 的來源；沒讀到原件卻填指紋＝未知被填成值。 |
| `F1.source_tier`、`F1.locator_format`、`F1.locator_missing`、`F1.locator_unresolved`、`F1.source_missing`、`F1.source_hash_mismatch` | tier 只收 `validate_ledger.TIERS` 或 null（null 永遠不算一手）。F1 與 F4 的 `confirmed` 來源，凡標 `read` 都須有不帶帳密的 http(s) 網址、指向 repo 內檔案的 `repo://`，或可在 repo 內重算並核對 hash 的 `path`。 |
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
| `G3.dangling_ref`、`G3.dangling_gap_ref`、`G3.gap_not_covering_claim`、`G3.cites_closed_gap`、`G3.gap_filled_not_closed`、`G3.duplicate_id` | 引用不存在的 claim／缺口、checkpoint finding 掛錯缺口代號，或引用已關閉的缺口。通過 frame 檢查、沒有標明待核或有矛盾的 `confirmed` 補件已用 `resolves` 指向 F5，或覆蓋表已把該必答項各對象都標成 `done`，缺口仍開著就要求結案或說明。 |

## 4. 既有格式怎麼轉成 frame（adapter）

| 來源 | 轉法 |
| --- | --- |
| RS-24 六契約（`rs.pilot/v1`） | 六個凍結 rule id 各有固定對照：兩筆事實拆成每期一筆 F1（`RS24-A-01:2026H1` 等），兩筆算式各一筆 F2，兩筆 forecast 各一筆 F3。輸入單位、期間與 metric 名是凍結規則的語意（例如 rs-h1-yoy 的輸入是前後年 H1 合併月營收累計，單位 TWD 仟元），不是新判斷。來源取自 `sources.json` 的路徑與 hash；契約沒有 tier，所以 tier 為 null。 |
| pilot 盲點 | 對應 F5，盲點 ID 作為 `requirement_id`，以 `expected_sources` 和 `next_action` 說明何時補查。訂正只是部分補件，缺口依原狀態保持 open。 |
| checkpoint（`rs.pilot-checkpoint/v1`） | finding 是自由文字：只抽 claim_id 與文中的缺口代號（`B-…`）給 G3，**不從文字猜數字**；它引用的契約照上列跑 F1～F3。 |
| intake feedback | 主張是自由文字（VERIFICATION.md：只能人工核對），只驗來源層（日期、定位、未知被填成值）與 G2。 |
| claim ledger | 原樣執行 `validate_ledger.check_ledger`。`type=event` 轉 F4，其他主張轉 F1。自由文字裡的值交 G5，結構化 `value` 收十進位字面值。 |

## 5. RS-44 實跑紀錄（2026-11-19（星期四））

- **RS-24 六契約、RS-26 四份樣本、11/19 兩平台試用三份真回件**（`ckpt-jcv-pilot-a-c2g-20261119T0514-01`、`-02`、`06e80dd0-…`），加上 RS-41 三份 CLI 代跑，共 6 契約＋10 份 checkpoint：frame 結論與 `pilot.validate`／`pilot_projection.checkpoint_errors` **逐筆一致**，全部通過，整批掃描 0 筆。「不比既有 gate 寬」靠的是流程設計（frames 只跑在已收件的東西上）；真資料裡沒有可重跑的退件內容（pilot 退件事件的 `record` 是 null），所以這一邊不是實測出來的。三份真回件引用的缺口代號都存在、也都涵蓋所引的 claim。也就是說，**這三份真回件沒抓到問題**；ChatGPT 反向停點一個缺口代號都沒帶，frames 不把「沒帶」當錯。
- **矛盾批次 7 案**（每筆 frame 單獨全綠，G 全抓到）：同公司同期兩筆不同營收、forecast 基準與另一筆事實不同、兩筆宣稱獨立其實同一份新聞稿、兩個網址其實同內容、算式引用不存在的 claim、待補項已補但沒關、缺口代號掛錯 claim。拿掉這 7 案後 RS-24 正本零誤報。
- **順手掃現有 4 份研究帳本**：ASE、群創全綠；矽晶圓舊帳本本來就不過 `validate_ledger`（舊 schema，未改）。6862 帳本第一次掃到 6 筆，其中 5 筆是 frames 自己誤擋（`repo://` 內部定位、經濟部網址的 `code=` 參數），已修；剩下 **C084**（順絡電子資料中心營收占比，`confirmed`）的兩個來源（投資者關係紀錄、2025 年報）列的是同一個巨潮資訊網入口頁，機械上分不出是兩份文件。第一版 F1 沒擋、G2 才抓到，依 RS-39 原則**先修 gate**：F1 加「confirmed 的來源不能同定位／同指紋」，並把這筆存成負件。這不是說 C084 錯了，是定位不夠細、無法機械證明兩源獨立；要不要補精確定位由該案研究 owner 決定，本票不改研究資料。

## 6. 原則：全綠後掃描仍抓到漏網

先修 gate（讓該屬的 frame 自己擋得到），再把真漏網存成負件（`test_frames.py` 的 `NEGATIVES`，必須寫真實出處）。不為湊覆蓋率寫沒有真實失敗來源的測試。G 掃描的發現不改單筆 frame 判定，另列在 `scan`。

RS-44 原有 17 筆歷史漏網，留在 `NEGATIVES`。當時另有 17 筆規格守門測試，留在 `SPEC_GUARDS`。RS-47 的 F4 負件取 `test_validate_ledger.py` E002 及 6862 C020。F5 零值屬 RS-39 規格守門，RS-32 原件是 `null`。G4 用 RS-40 演練及 6862 真正文，另有 reviewer 用 6862 與群創原件重現的漏判。G5 重播 PLAYBOOK 紀律 #9 的 51% 舊值、RS-40 括號負數，以及 reviewer 在 6862 原表重現的幣別尺度錯判。G6 重跑 `ledger_count` 跨行漏網與 6862 真矩陣，多 Phase 和缺口附表也以原件回驗。

RS-50 的三項負件取自 RS-47 第五輪 proof（`frame-f4-f5-g4-g5-g6-pro-65f3` v7）。`test_frames.py` 從原帳讀取 6862 C072、群創 C012 與 6862 覆蓋表，只在測試用的資料副本清除定位、替換筆數或加上補件對照。

## 7. RS-47 報告交件檢查

| 檢查 | 怎麼判 |
| --- | --- |
| F4 事件 | F1 欄位加 `instrument / amount / conditions / stage / recognition`。欄位與 `intent / proposed / definitive / approved / closed / recognized` 沿用 `validate_ledger.py`。金額須填實值、揭露情況或適用性，單寫幣別或資料型別會報 `F4.amount_unit_only`。 |
| F5 缺口 | `frame / id / requirement_id / affected_claims / reason / trigger / status / resolved_by / value`。未補齊用 `open` 配 `value: null` 和 `resolved_by: null`。結案用 `closed`，`resolved_by` 指向同批通過來源檢查的 `confirmed` 事實或事件，補件的 `resolves` 要明列該缺口 ID。回原件核實後，在補件的 F1／F4 或帳本列填 `verification_status: "verified"`。補件缺定位、缺核實狀態、有待核依賴，或覆蓋表仍標不可得時，`F5.verified_resolution_required` 會要求人工核對，`open_gaps` 保留缺口，下游仍須降級。`affected_claims` 列受影響的主張，來源效期等未掛主張的缺口須明寫 `scope: "non-claim"` 才可留空。第一批的 `gap` 可供 G3 重跑舊批次。 |
| G4 未知傳播 | `depends_on`、算式的輸入、預測的基準與 F5 的 `affected_claims` 都可把未知傳到下一筆。明列 `verification_status: "unverified"` 或 `"contradicted"`、依賴缺件、已降級的中間項，都會讓依賴它的結論繼續降級。F5 結案沿整條依賴鏈檢查，僅宣告在批次外存在的 ID 不能補結案缺件。補件沒過單筆檢查、被推翻、沒核實或靠批次外缺件撐著時，引用它的結論和它一路依賴的那幾筆都要降級；補件本身站得住、只是沒指回缺口的不算。正文或 `claim:<id>` 對照引用 `unverified` 主張或未補齊的要求時，把 `〔單源〕`、`〔待確認〕` 等標記放在該次引用旁。`coverage.md` 的不可得格也要有對應的 F5，並將所屬 Phase 標為 `ACCEPTED-PARTIAL` 或 `BLOCKED`。舊矩陣的 `Phase / 終態` 表頭也可讀。 |
| G5 敘事對表 | 以原句定位綁定數字、單位與一筆對照來源，才用精確數值比對。來源可用 `lock:<key>`、`claim:<id>` 的結構化值，或 Markdown 表指定格。表格單位讀欄名括號或格值，兩者矛盾時交人核對。確定不符報 `G5.narrative_value_mismatch`。沒有對照、其餘數字未對上、單位不能比，或命中複雜寫法，均報 `G5.manual_check_required`（需人工核對），同樣擋交件。 |
| G6 覆蓋對帳 | `--scope` 裡的必答項逐一對 `coverage.md` 的 `req_id` 和對象。每格須有處置及證據或理由。讀 `sources.md` 的 `ledger_count` 對帳本筆數，也會報矩陣中的明列帳本筆數不符。缺獨立必答清單會報 `G6.requirement_inventory_missing`，因為只有矩陣無從知道哪一整列漏抄。 |

數字與前後的負號、括號或複合單位一起判讀。宣告值附近若有可能改變數值或單位的符號，或單位後仍接著無法判讀的文字，列「需人工核對」。工具以空白行為段落邊界。同段跨行時，即使有對照也交人核對，輸出會附鄰接原文。同一段內多次引用同一未核主張，要在每次引用的數值旁標明狀態。

正文的中文數字金額或數量（如「兩億」、「一萬七」）一律列「需人工核對」，附原文與行號。一筆有阿拉伯數字和 `億元` 等單位的對照照常比對，仍須用完整的字面值和明確來源。

證據欄明寫 `ledger_count:` 時，冒號後只收一串 ASCII 數字 `0–9`。舊矩陣的「筆 ledger 過 validator」也會核對同一分句的筆數，放在證據欄中段時請以分號、中文句號，或英文句點加空格分開；英文句點前面有數字，或是縮寫、範圍用語（像「53 vs. 57」「approx. 57」「至多. 57」），就不當分句，整段交人工。筆數前若有標籤，只認「起建驗收」加冒號。遇到其他前綴、範圍、多個數字、上標、下標或全形數字就交人工。G5 的正文、表格和鎖定值也會保留數字原形，上標等非 ASCII 數字交人工處理。

`--body` 可重複。把本次要交的 Markdown 正文及 HTML／PDF 的實際純文字匯出都列入。路徑以 repo 根為準。正文每段若含數字就納入，日期、代號、範圍或中文數字仍可能需要人核，工具不會從別處出現相同數字就推成一致。

`--scope` 是本案整理的 JSON。`required` 從開案要求抄 `requirement_id` 和 `subject`，例如 `{"requirement_id":"R4b","subject":"6862"}`。`gaps` 放 F5。`traces` 是正文對照，每筆填 repo 相對 `file`、從 1 起算的 `line`、該行原文片段 `fragment`、字面數值及單位 `literal` 和 `source`。如果用了表格，`source` 填 `{"table":"repo 相對路徑","line":表格行號,"column":欄序}`，欄序也從 1 起算。句尾句號不屬於片段。每個數字各填一筆，有多個來源時按本案口徑選擇明確的對照。

有確定差異或需人工核對時都會回傳 exit 2。人員依報告原件處置過後再交付，程式的 PASS 只涵蓋已指定的項目與可精確比對的內容。F6 的交 P4 判斷包與 F7 的 checkpoint 仍走各自的 `check_p4_handoff.py` 與 `pilot_projection.checkpoint_errors`。

## 8. 已知缺口（不修，記在這裡）

- G1 只認寫死的單位尺度；`TWD 仟元` 與 `千元` 視為同尺度，但其他寫法（例如「新臺幣千元」）不認得就當單位衝突。metric 名稱要逐字相同才會被放在一起比，「Revenue」與「營收」不會互比。
- entity 有一個股票代號就用代號，沒有代號用正規化名稱；名稱寫法不同（簡稱、英文名）不會被當成同一家。
- G2 只認得同 origin_id、同網址、同指紋或明確宣告的上游；publisher 欄寫「轉載…」這種文字不解析（例如 6862 C001 的 FinMind 轉載交易所資料，被記成 official 第三源；即使拿掉仍有兩個獨立官方源，所以不影響該筆）。入口頁網址（同一網址掛多份文件）會讓不同文件被併成同源，這是故意保守。
- F2 只有四種 operation；A-06 那種「兩家年增率相減」只在 F3 檢查欄位，未來結果出來時的重算要另加 operation。
- 契約 adapter 依賴六個凍結 rule id；新 rule 不會被猜，會被標成 `frame_unknown`。
- checkpoint finding 的自由文字只抽缺口代號；文字內容對不對（例如公司家數寫錯）frames 看不到，仍交人工與 RS-40 核實。
- F5 能檢查本機定位與指紋、網址格式和明列的 `verification_status`。網址目前能否開到同一份原件、原件有沒有完整滿足補齊條件，以及誰實際完成核實，須回原件與 RS-40 的核實紀錄確認。
- G3 依 `resolves` 與覆蓋表明列的處置判斷。若補件只有寫在正文、或同一必答項各對象的覆蓋狀態不同，請人工核對哪個對象的缺口已補齊。pilot 盲點對應 `missing_inputs`、`independently_verified_missing` 兩種未補齊狀態，其他狀態報 `F5.fields`。
- `check` 子指令吃的是 Assistant 自組批次，`received_at`、`external_ids` 都是自填；它證格式與內部一致，不證時序或外部 ID 真的存在。
- G5 跨行的人工核對通知會保留命中行的片段。鄰接原文顯示最多 240 字，前一行太長時可能截掉後續單位，請按通知的行號回原文看整段（第四輪 minor）。

## 9. 不證明

- 研究內容正確、官方原件、同口徑：frames 只核格式與內部一致。
- 聊天端真的照 frame 格式交件：目前回件是 checkpoint／feedback，frame 批次由 Assistant 用 adapter 產生；聊天端直接交 `rs.frame-batch/v1` 還沒試。
- 任何候選可以入正本或採用：仍走 RS-40 核實與另案裁示。
- 既有歷史研究全面驗收。預設 `npm run verify:research` 驗程式、真資料回歸與 pilot；指定 `report` 才對本次報告判准入。
- G4 只沿明列關係核對。正文漏寫引用或語意上有未明列的依賴，研究審查仍須查原件。

## 10. 檢查

```bash
python3 -m unittest discover -s research/improvement/portable -p 'test_*.py' -v
npm run verify:research   # 已含 test_frames.py 與 check:research-frames
```

RS-50 的沙箱無法跑共用環境檢查，請 Assistant 在沙箱外代跑下列指令並回填結果。RS-47 的代跑紀錄為 revision 139 PASS。

```bash
python3 /home/chenkuichen/.config/jcv-development/shared-context.py check
```
