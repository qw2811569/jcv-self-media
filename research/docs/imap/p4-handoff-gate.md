# RS→P4 交件前置 gate（F6）操作卡

RS 交給 P4 的 rubric／判斷包，交件前先用 P4 固定規格檢查一次；P4 收件時會拒收的問題，在 RS 這邊就先擋下，並逐類列出缺什麼。第一個實際使用者是 RS-33（2027 續期最終版，2026-12-01（星期二）開工，2026-12-15（星期二）前交 P4 確定 bytes）。

來源：RS-39 [`pattern-language-fit.md`](../harness-evolution/pattern-language-fit.md) §3.3 與 §6 第 2 張；RS-42 brief。程式在 `research/scripts/research/check_p4_handoff.py`，P4 規格的 pin 在同目錄 `p4_handoff_pin.json`。

**通過 gate 只代表格式與包內一致**，不代表研究內容正確，也不代表可採用。P4 採用仍要本人逐欄批准；普通研究 Claude 審、規則綁定 Codex 審，照 P4 規格 v2 §2 不變。

## RS-33 交件前怎麼跑

在本 repo 根目錄、mac-mini 或開發機執行。交件目錄就是要交給 P4 的那一版 `bytes/<日期>-<名稱>/`。

```bash
python3 research/scripts/research/check_p4_handoff.py \
  --package research/docs/imap/2027-renewal/rs32/bytes/<最終版目錄>
```

1. 每次固定 bytes、更新 `manifest.json` 的 SHA 之後跑一次；結果不是 exit 0 就不交。
2. ready 前再用 `RS_P4_GATE_REQUIRE_REAL=1 npm run test:p4-handoff-gate` 跑一次 gate 自己的測試。設了這個變數，找不到 P4 repo 就直接失敗，不會因為 skip 而變綠。
3. 把 gate 輸出的第一行與 exit code 記進交件 README 的驗證紀錄。
4. 要給程式讀的完整結果，加 `--json`。

P4 repo 預設依序讀 `RS_P4_REPO`、`/Volumes/JCV-Projects/app/jcv-courses` 或相鄰 `jcv-courses` checkout。別台機器可用 `RS_P4_REPO=<路徑>` 指定，pin 不會跟著換。gate 只執行 `git rev-parse` 與 `git show <pin commit>:<path>`，不改 P4、不 fetch、不跑 P4 的 pipeline。

P4 收件時實際做兩層檢查：先用 Ajv 跑 schema，再由 `lib/judgment-validation.mjs` 做 schema 之外的硬拒收。gate 兩層都比照：schema 用內建的標準庫子集跑，硬拒收照該檔在 pin commit 的內容逐條補上（輸出歸在 P4RULE 類別）。

## 交件目錄要有什麼

| 檔案 | 必要性 | gate 怎麼用 |
| --- | --- | --- |
| `manifest.json` | 必要 | `files` 逐檔核 sha256／bytes；`sources` 要宣告依據的 P4 規格與 schema，commit／SHA 必須等於 pin |
| `rubric.json` | 交 rubric 時 | 跑 P4 `rubric-2027-q1.schema.json` |
| `judgment.json`（或 `judgment-skeleton.json`，或用 `--judgment` 指定） | 交判斷包時 | 跑 P4 `judgment-v2.schema.json`，再做下面的哨兵、效期、回溯與收尾掃描 |
| `field-evidence.json` | 有判斷包就必要 | 每個方向 6 個欄位（轉／缺／漲／財、valuation、catalyst）各一筆 `pointer` 定位，格式沿用 RS-32 |
| `financial-inputs.json` | 有就檢查 | 同一（公司、指標、季）不能兩個值；財因子級別要符合同包 rubric 的比較規則 |
| `SHA256SUMS` | 選用 | 有就逐行核 |

`field-evidence.json` 每筆至少要有 `code`、`pointer`、`status`、`sources`、`observedAt`、`validUntil`，`claimIds` 選填。每份來源要有 https `url` 或本 repo 內存在的 `internalRef`，再加 `observedAt`、`validUntil`；網址來源還要附原件指紋，也就是 `sha256`、`renderedHtmlSha256`、`wrapperSha256` 擇一。判斷包裡列的每份來源，都要在這裡找得到同一個網址或 internalRef。

## 未知值怎麼寫才合法

P4 schema 不收 null。下面的寫法依 P4 規格（`2026-11-22-2027-adoption-chain.md`「給研究層的確定交件格式」）與 P4 歷史判斷包 `2026-10-09-c.json` 的實際寫法，除此之外的未知寫法都會被擋。

| 欄位 | 未知的合法寫法 | 會被當成冒充而擋下的寫法 |
| --- | --- | --- |
| 因子（轉／缺／漲／財） | `level: 0` 加上 `gapStatus: "pending"`，reason 寫已查到什麼，observedAt、validUntil 填真實日期（validUntil 就是重查到期日） | `level: null`；`level: 0` 或 `0.5` 沒帶 gapStatus；`opposing`／`not_applicable`／`outlook` 的 0 沒附來源。`0.5` 加 `pending` 是合法的判定寫法（歷史判斷包有 8 筆），不算未知 |
| valuation | `method: "none"`、`comparable: false`、`quality: null`、reason | 數字留 null、EPS 填 `"0"`、`comparable: null`、非 none 分支的 `comparable: false` 卻沒有任何來源 |
| catalyst | **沒有未知哨兵**：event／dated／profitLink 必須查證後填 true／false | 填 null；填 false 卻沒有本輪查核來源（P4 會讀成「查過，確定沒有」） |
| 任何文字欄 | 寫已知事實，例如「截至觀測日查無 2027Q1 具名原件」 | 空字串、只有空白；「待補」「待查」「待核」「PENDING」「TBD」「後補查」這類前向標記 |

「待補」這類標記一律擋，這條比 P4 規格嚴：P4 規格「catalyst 與來源」那列寫「未知日期寫待補」，但 P4 schema 的日期欄只收 `YYYY-MM-DD`，寫不進「待補」。所以 gate 要求未知日期就不填該欄（來源的 `date` 是選填），把查核狀態寫進 reason。這一句是否要 P4 釐清，交 Assistant 轉 P4。

唯一的例外是 `rubric.ownerRuling`，以及 `changesFromPrevious` 中 `field` 為 `ownerRuling` 的那一筆 `to`。P4 規格寫明這欄由本人真實裁示填入，候選可以留待件標記，所以 gate 只在輸出最後加一行註記，不擋。`legacy`、`legacyBasis` 是 9/29 歷史原文，P4 規格說不參與計算，gate 不掃。

## 結果怎麼看

| exit | 第一行 | 意思與下一步 |
| --- | --- | --- |
| 0 | 通過 | 格式與包內一致性過了，可以進入交件的審查流程；這不是採用 |
| 1 | 擋下 | P4 會拒收，或者包內自相矛盾。照下面的類別修 bytes，重新固定 SHA 後再跑 |
| 2 | 拒用 | gate 沒有檢查交件內容。原因是 P4 端與 pin 不符、P4 repo 讀不到，或 schema 用了 gate 不認得的寫法。**不要為了讓它過而改 pin** |
| 64 | （argparse 用法說明） | 參數錯誤 |

擋下時，輸出會依類別分組。每組底下每一種問題各列一行：問題代碼、出現次數、檔案與欄位樣式（`/directions/*/...` 表示每個方向都有），再附一個實際例子與修法。

| 類別 | 常見代碼 | 怎麼修 |
| --- | --- | --- |
| INTEGRITY 完整性 | `BYTES_DRIFT`、`UNLISTED_FILE`、`UNCHECKED_DELIVERABLE`、`MANIFEST_P4_SOURCE_MISMATCH` | 改過內容要重算 manifest SHA；要交的檔都列進 `files`；判斷包檔名不是預設就用 `--judgment` 指定；manifest 宣告的 P4 規格要是 pin 那一份 |
| SCHEMA | `SCHEMA_TYPE`、`SCHEMA_ENUM`、`SCHEMA_ONEOF`… | 照訊息補 P4 必填欄或改型別。oneOf 會依最接近的估值分支列出缺口 |
| P4RULE P4 收件硬拒收 | `P4_DUPLICATE_DIRECTION_ID`、`P4_REPRESENTATIVE_NOT_MEMBER`、`P4_PARENT_EXCEEDS_SOURCE`、`P4_DATE_ORDER`、`P4_INVALID_CALENDAR_DATE` | direction id 不重複；代表股要在 members；欄位效期不能晚於判斷包裡任何一份來源自己的 validUntil；observedAt 不晚於 validUntil |
| SENTINEL 冒充 | `UNKNOWN_AS_NULL`、`ZERO_WITHOUT_GAPSTATUS`、`FALSY_WITHOUT_CHECK`、`ZERO_AS_UNKNOWN`、`EMPTY_STRING` | 改用上表的合法未知寫法；判定為 false／0 就附本輪查核來源 |
| VALIDITY 效期 | `EMPTY_VALIDITY`、`SOURCE_VALIDITY_EMPTY`、`INVALID_DATE`、`VALIDITY_BEFORE_OBSERVED` | 欄位與每份來源都填真實日期；validUntil 不能早於觀測日 |
| TRACE 回溯 | `NO_EVIDENCE_ENTRY`、`EVIDENCE_STATUS_MISSING`、`DETERMINED_WITHOUT_SOURCE`、`BUNDLE_SOURCE_UNTRACED`、`SOURCE_WITHOUT_FINGERPRINT`、`BASED_ON_MISSING` | 補 field-evidence 定位與原件指紋；basedOn 要指 P4 固定 commit 裡真的有的檔案 |
| G1 口徑衝突 | `VALIDITY_MISMATCH`、`VALIDITY_EXCEEDS_SOURCE`、`FINANCIAL_FACTOR_CONFLICT`、`METRIC_CONFLICT`、`RUBRIC_VERSION_MISMATCH`、`EVIDENCE_CODE_MISMATCH` | 判斷包與定位檔的日期要一致；欄位效期不能比最早到期的來源長；財因子級別要符合同包財務輸入 |
| G2 來源重複 | `DUPLICATE_SOURCE`、`SAME_BYTES_TWO_SOURCES` | 同一份原件只能算一次，換網址或轉載都不算第二個證據 |
| G3 懸空 | `DANGLING_MARKER`、`DANGLING_INTERNAL_REF`、`ORPHAN_EVIDENCE`、`DANGLING_CLAIM_ID` | 把「待補」改成哨兵＋已知事實＋重查日；修掉找不到的 internalRef 與多出來的定位 |

### 實例：RS-32 中間件（2026-11-19（星期四）實跑）

`bytes/2026-11-16-financial-pass1/` 會被擋下，exit 1，共 1830 處、11 種問題：SCHEMA 399、SENTINEL 138、VALIDITY 439、TRACE 99、G3 755。主要缺口如下：

- 轉／缺／漲三因子的 level 都是 null，要改成 `level 0＋gapStatus pending`。
- 全部 validUntil 都是 null，觀測日也大多是 null。
- 估值的 EPS、倍數還是 null，所以應該改走 `method none`。
- catalyst 三個旗標是 null，2027Q1 的事件要逐家查證。
- 判斷包與 field-evidence、financial-inputs 裡還有「待補／待核／PENDING」標記。
- 凱基金（2883）財因子缺 Q3 輸入。

rubric 本身通過 P4 schema，gate 沒有比 P4 更嚴。這和 RS-32 README「rubric 過了、判斷包被原 schema 拒收」的結論一致。

## pin 與 P4 的界線

- pin：P4 commit `40628ac954ebaa8eb59998205f5b9aa6d8d666a8`，規格 `docs/specs/imap/2026-11-22-2027-adoption-chain.md` 與兩份 schema 的 sha256／bytes，數值與 RS-32 manifest 相同；另 pin 收件程式 `lib/judgment-validation.mjs`，它一變 gate 也拒用，因為 P4RULE 的規則就是照它寫的。
- P4 之後就算換了 schema，gate 仍然只讀 pin 的那個 commit，不會自動跟到 P4 HEAD。指定別的 commit（`--p4-commit`），或 P4 端讀出來的 SHA 與 pin 不同，gate 都會拒用，而且從不寫回 pin。
- 換 pin 要另開 RS 任務：附 P4 新 commit 的交件格式說明，重新檢查 gate 的哨兵規則是否還適用，再走審查。不能為了讓某一包通過而換 pin。
- schema 驗證是 gate 內建的標準庫子集，只實作 P4 這兩份 schema 用到的關鍵字。遇到不認得的關鍵字、非本檔 `$ref` 或巢狀 `$id`，gate 會拒用，不會略過。P4 用的是 Ajv，regex 是 JS 語意：`$` 只認真正結尾。gate 已把 pattern 的 `$` 換成同語意，所以結尾多一個換行（例如 `"3231\n"`）也會被擋。本機有 Python jsonschema 時，測試會拿 RS-32 兩版與合成件做差分；但 jsonschema 也是 Python regex，所以差分一致不等於與 Ajv 一致，換行這類差異另有負件。
- P4 JC-89 的「候選包出貨前總掃描」管的是部署包，這張卡只管 RS 交給 P4 的研究內容。gate 不改 P4 程式。建議 P4 端收件時也用同一份 schema 對 RS 交件的 manifest 做反向比對（宣告的 schema SHA 等於 P4 當下 pin）。這是建議，由 Assistant 轉 P4 決定。

## claim_id（先留開關，預設關）

RS-39 的 frame 帳本（F1～F4）還不存在，所以這裡不發明帳本。`field-evidence.json` 每筆可以選填 `claimIds: ["..."]`：

- 預設只檢查格式：有填的話必須是非空字串清單。
- 帳本出現後加 `--require-claim-ids`：已判定的欄位必須有 claimIds。
- 加 `--claim-ledger <sources.jsonl>`（PLAYBOOK 的 claim ledger 格式）：逐個 claim_id 必須存在。空帳本會被拒用，不能拿來宣稱可回溯。

## gate 不檢查的東西

以下照舊由審查與本人把關：

- 研究內容對不對：數字是否真的來自原件、級別判斷是否合理。
- directions 身分（代表股、members、方向）有沒有偏離 basedOn。P4 的 prepare 與 owner-only 流程管這件事。
- 證據在 rubric 起日（2027-01-04（星期一））前就到期的情況。P4 會標 `expiredEvidence`，不會拒收格式，所以這屬於內容判斷。
- 本人裁示、Claude／Codex 審查、P4 採用、發布與部署。

## 驗證

`npm run test:p4-handoff-gate`（已接進 `npm run verify:research`）共 42 項：

- schema 子集 5 項：false 不等於 0；不認得的寫法拒用；`\d` 只認 ASCII 數字；`$` 不放過結尾換行；oneOf 列出最接近分支的缺口。
- 假 P4 repo 31 項，CI 也會跑，用的是測試自己寫的極小 schema，沒有複製 P4。內容是五種拒用情況（pin SHA 被改、指定未 pin 的 commit、commit 不存在、P4 repo 讀不到或沒權限、schema 寫法不認得）、P4 HEAD 換了但 gate 仍讀 pin commit、RS-32 兩版中間件不靠 schema 也會被擋，以及哨兵（含 0.5＋pending 不誤擋）、P4 收件硬拒收、效期、G1～G3、完整性（含判斷包改檔名不被略過）、型別錯誤不當掉、claim_id 開關與 CLI 退出碼。
- 真 P4 6 項，只在本機有 P4 時跑：RS-32 中間件被真 schema 拒收；合成完整件通過；P4 schema 允許的「0 不帶 gapStatus」被 gate 擋下；bundleId 結尾換行被擋；改 SHA 的 pin 與未 pin 的 commit 被拒用；與 jsonschema 的差分一致。

合成完整件是測試從 RS-32 中間件機械補出來的合規寫法，日期與查核來源都是合成值，不是研究結論。
