# 自動結算

`python3 research/brain/settle.py --data-dir <私有目錄> --input <請求.json>`

支援 Python 3.9，使用既有 relay 的 FinMind 取用方式。合成資料可傳 `--price-file`，比對舊帳可傳 `--receipt-only`。需要重播同一次執行時，傳帶時區的 `--as-of`。CLI 從工作樹的 Git HEAD 取得程式版本，要求結算程式及 relay 函式庫已提交。

## 請求

`--input` 接一個 JSON 物件或一組物件。每個請求包含：

- `claim` 含 `ep`、`call_id`、`stock_code`、`direction`、`strategy_id`、`strategy_version`、`window: {start, end}`、`published_at: {value, proof}`，更正可附 `supersedes`。版號使用當時的字串；缺版號用 `null`。發布日期需帶時區和證據，缺發布證明時 `value` 和 `proof` 都填 `null`。
- `strategy` 可傳入 `brain-strategy/v1`。省略時讀 `--data-dir/strategies/<id>.json`。
- `sources` 含 `strategies.jsonl`、`strategies.md` 和 `forecast-contracts.json` 的逐筆證據。每筆有 `kind`、`ref`（如原檔、版本、指紋）、`rule`、`window`。`strategies.jsonl` 須附 `contract_sha256`，取所選版本原文的 `settle_rule`、`window` 鍵，以 `settle.fingerprint` 計算。散文由資料準備方據原文轉為下述欄位。各來源只填有證據的欄位，凍結契約須有完整尺；重疊欄位有出入時，程式保留雙方證據並回 `unknown`。
- `source_refs` 可附其他來源，`conflicts` 可附資料準備時發現的矛盾。缺策略版號或遇到衝突時，可設 `diagnose_prices: true`，以有完整日期的凍結契約查詢價格端點，收據的判定仍為 `unknown`。
- `podcast` 可直接指定 `published_calls` 與 `forecast_contracts`，格式為 `{file, ref}`，`ref.sha256` 必須符合檔案。程式核對母體中的計分主張，編譯逐筆凍結尺。此時 `sources` 只附兩份策略文件的證據，交易日可放 `podcast.window_evidence`。正式機副本的來源另須 `kind: "runtime_copy"`、`path` 和原件的 `mtime`。RSS 音檔時間只能記在證據中，不能當成卡片發布時間。

`rule` 的欄位：

- `metric` 為 `excess_pp` 或 `stock_return_pct`；`price_basis` 為 `adjusted_prior_close` 或 `adjusted_first_open`。超額報酬需指定 `benchmark`，可為 `taiex_total`、`taiex_price`、`tpex_total`、`tpex_price`。
- `bands` 每組有 `verdict` 和 `when`。例如 `{"verdict":"hit","when":[[">",2]]}`。同一組條件須都成立。平手對應 `void`。可在命中區間加 `big: true`，或用 `large_hit_min_abs` 設絕對門檻。有指定小數口徑時填 `precision`。
- 凍結契約有大中升級步驟但缺門檻時，`large_hit_min_abs` 記為 `null`。落在命中帶的列保留價格和超額，判定為 `unknown`，衝突記在收據。失準和平手依原區間判定。
- `invalidation` 和 `confirmation` 可附 `connector` 與 `atoms`。原子有 `metric`、`reducer`、`op`、`value`，用 `sustained_n_of_window` 時須附 `min_days`。法人的資料單位是張。舊式紅天數規則可用 `red_days: {"min_fraction":"0.6"}`。
- 凍結 `window` 有 `start`、`end`。前收尺另需 `base_date`。依週內逐日資料判斷時另需提供官方交易日的 `sessions`。所有端點用原日期，休市與停牌不以其他日期遞補。

本地價格檔有 `series` 陣列，每筆含 `kind`、`code`、`source` 和按日期索引的 `rows`。種類為 `adjusted`、`raw`、`index_total`、`index_price` 或 `flows`。價格列用 `open`、`close`，法人列用 `foreign_lots`、`trust_lots`。

## 本人裁定

沿用 `claim`，在 `podcast.owner_ruled` 下放 `published_calls` 和 `result`，各用 `{file, ref}` 指向點名檔和本人裁定結果檔。兩筆 `runtime_copy` 都要帶 `sha256`、`path`、`mtime`。省略 `forecast_contracts`、`strategy` 和 `sources`。程式核對兩檔、計分席次和結案狀態，直接記錄判定、價格、報酬、超額和基準，不查價。大中記 `hit` 並標 `big`，中、失準、平手依序記 `hit`、`miss`、`void`。

點名檔的 `episode` 和結果檔的 `result.call_episode` 都要符合點名集 `claim.ep`，點名檔的 `reveal_episode` 和結果檔的 `result.episode` 也必須填寫且指向同一開獎集。
結果檔的 `items[].stock` 必須與點名檔同一 `call_id` 的 `name` 和 `code` 完全相符，兩者以一個半形空格分隔，缺名稱或格式不符就拒寫。

帳列的 `origin`、`population` 都是 `owner_ruled`，不列入正式模型成績。版號為「EP<集> owner-ruled <結果檔 SHA-256 前 12 碼>」。收據保留兩檔指紋、`owner_ruling_id` 和 `recorded_evidence`。
開獎卡版本由已發布的內文推定時，結算列會標示 `reveal_card_grade: "inferred"`。

## 收據與開獎帳

觀察窗到期前只記 `pending` 收據。缺價時記 `unknown`，包括 FinMind 台北週日 00:00–07:00 維護。確定的結算才加到 `settlements.jsonl`，收據含這次使用的策略版號、程式提交、價格來源、日期和資料指紋。帳列以 `EP<集>-<call_id>-c1` 起算，重算有變動才加新列，並以 `supersedes` 指向上一版。試算與舊帳重播使用 `--receipt-only`。

資料目錄需在 Git 工作樹之外，目錄權限為 0700，寫入的檔案權限為 0600。請將真實請求、收據與比對結果留在私有資料目錄。

## 正式帳寫入順序

1. 取正式資料目錄的完整複本，在複本用 `settle.py` 執行本次請求。寫入前會用與 `check` 共用的函式驗證單列的格式、最終編號、發布時間與證明、規則欄位。拒寫時依 stderr 的原因代碼處理。
2. 對同一複本執行 `python3 research/brain/brain.py check --data-dir <複本>`。這一步會核對策略是否存在、版本歸屬、保護清單、更正鏈與歷史完整性。複本檢查成功才繼續。
3. 備份正式帳及其收據，確認正式資料仍與製作複本時一致。有其他寫入時，重新從第一步開始。
4. 對正式資料目錄執行第一步已驗過的請求，使用相同程式、輸入及 `--as-of`。更正用新列追加，保留原列。
5. 在正式資料目錄執行 `brain.py check`，核對收據的 `superseded` 與策略計數。

`superseded` 計算有效更正取代的開獎列數。每個策略的 `reconciliation.actual` 與 `effective` 都是有效計數。Step1 的有效計數採更正後的匯入列，`frozen_step1` 則保留原始匯入列與 Step1 凍結數字的核對。收據的完整性指紋仍包含歷次帳列。

## 每日結算 settle-daily

```sh
python3 -I -B research/brain/brain.py settle-daily \
  --data-dir "$DATA" --podcast-root "$PODCAST" --work-dir "$WORK" \
  --quadrant-map "$PRIVATE_MAP" \
  --status-file "$STATUS" --alert-file "$ALERTS" --min-free-gib 13
```

每次只處理一集本人裁定。先檢查正式資料目錄所在磁碟的可用空間，預設至少 13 GiB。
從 Podcast 根目錄按集數由小到大找同時有 `published-calls.json` 和 `owner-ruled-result.json` 的子目錄。
結果檔的 SHA-256 只要出現在任一開獎列的 `inputs.source_refs` 就跳過該集。
只取 `scored: true`，支援第 2、3、4 象限。碰到其他象限就整集停下，回報 `unmapped_quadrant`，不自動略過該筆或改結下一集。

`--quadrant-map` 必填，指向 Git 外的私有 JSON。以下是合成範例。

```json
{
  "2": {"strategy_id": "synthetic-q2", "direction": "no_chase"},
  "3": {"strategy_id": "synthetic-q3", "direction": "underperform"},
  "4": {"strategy_id": "synthetic-q4", "direction": "watch"}
}
```

對照表只能用上述三種鍵。檔案缺失、空表或格式錯誤回報 `quadrant_map_invalid`。
計分項目的象限未列在表內回報 `unmapped_quadrant`，點名集數與目錄不符回報 `episode_mismatch`。三者都停在第 0 步。

正式資料與工作目錄都放在 Git 以外，工作目錄放在正式資料目錄外。
每次在 `--work-dir/<台北日期時間>-epNN/` 保留 `copy/` 和 `backup/` 供人工清理。
依上面五步執行，兩次結算共用同一份請求、同一個程式版本與同一個時間。
`--as-of` 可指定帶時區的 ISO 時間，預設取啟動當下。
第 3 步逐檔比對製作複本前的正式資料、現在的正式資料和備份。任何差異都停在寫入前。
第 4 步持有帳本鎖，重算的帳本須與通過檢查的複本相同才整批寫入。第 5 步失敗會保留已寫入的列並報出筆數。

在 Git 工作樹沿用 `settle.py` 的提交檢查。無 Git 的版本目錄使用實際路徑
`<完整提交 SHA>/research/brain/brain.py`，需含 `research/brain/`（含 schema）和 `research/relay/relaylib/`。
版本取自目錄名，安裝端負責確認內容與該提交一致。

狀態檔與告警檔用不同路徑，放在資料與 Podcast 目錄外。`--status-file` 每次覆寫 JSON，
含 `schema`（`brain-settle-daily/v1`）、`ran_at`、`as_of`、`program`、`result`、`episode`、
`rows_added`、`failed_step`、`error_code`。尚未取得的值為 `null`。磁碟、選集與產請求等前置失敗記第 0 步，其餘沿用上面第 1 到 5 步。

| result | 結束碼 | `--alert-file` |
|---|---|---|
| `ok` | 0 | 追加一行成功通知 |
| `nothing_new` | 0 | 不寫入 |
| `skipped_low_disk` | 3 | 追加一行，第 0 步、`low_disk` |
| `failed` | 1 | 追加一行，列出步驟、代碼和已寫筆數 |

告警用台北時間，尚未選集時填「未選集」。狀態檔寫入失敗仍會嘗試告警，代碼為 `status_write_failed`，請勿沿用舊狀態。

```text
- YYYY-MM-DD HH:MM｜brain-settle（自動）｜<狀態檔路徑>｜<集數>寫入 N 筆，check ok｜不用回
- YYYY-MM-DD HH:MM｜brain-settle（自動）｜<狀態檔路徑>｜<集數>在第 N 步停下：<error_code>；正式帳寫入 <筆數>｜要 HA 做：看狀態檔，決定是否人工處理
```

## 發行當時的程式與契約

EP64 起請透過 `podcast` 提供具 SHA-256 與原件 mtime 的正式發行副本。結算器核對檔案位元組、集數與計分席次，版本寫為「EP<集> 發行契約 <契約 SHA-256 前 12 碼>」。點名檔另載策略識別碼時會比對；未載時沿用請求的策略歸屬。這一版只用該集契約，可以省略 `strategy`，`sources` 可傳空陣列。沒有契約就保留 `unknown`。

每集的私有請求可帶 `release_program`。資料準備方依當時正式發布的歷史提供以下欄位。

| 欄位 | 內容 |
|---|---|
| `episode` | 與點名檔相同的 `EP<集>` |
| `repo` | 本機 podcast Git 庫 |
| `history_commit` | 保存該集點名檔的正式歷史錨點，與點名檔 git_object 的完整 commit ID 相同 |
| `podcast_commit` | 正式歷史第一父系上，發行時間以前最後改過該程式的完整提交 |
| `path`、`blob_sha` | `podcast/tools/compute-verdicts.mjs` 與該檔完整 Git blob ID |

先核對 `podcast_commit:path` 指向的物件。發行時刻取已驗 SHA 的 `published-calls.json` 中帶時區的 `issued_at`。程式提交必須嚴格早於發行時刻，保存點名檔的提交不得早於發行時刻。程式重讀該提交中本集點名檔的 Git blob 並比對副本 SHA-256。只有日期或缺發行時刻時記 `release_time_unproven`。資料準備方須查明該錨點屬於當時正式發布的歷史。Git 物件可以重驗內容與提交先後，實際部署時間仍依發布紀錄。正式歷史無法證明時留缺。只有 runtime_copy 而無可驗 Git 發行歷史時，程式預設值維持未證。Git 原文的預設值、升級條件與兩處呼叫都須符合支援的固定樣式，結算列記下各段行號、提交、Git blob ID 與內容 SHA-256。固定樣式核對指定片段，更換程式內容後，其餘控制流程的適用性仍需依該版原文確認。契約明訂的門檻優先，明訂 `large_hit_policy: "none"` 時不升級。基本判定為命中且需要預設值、卻缺少依據時，保留查得的價格與超額，判為 `unknown`。

`window_end_calendar` 可指定官方日曆副本 `{file, ref, supporting_refs?}`，其中 `ref` 含 `kind: "official_calendar"`、原件路徑與 SHA-256。讀取 TWSE 年度日曆副本的 `year`、`source_endpoint`、`non_trading_dates`。EP64 需要這項證據。窗尾遇休市時保留契約原日期，在收據列 `window_end_non_trading`、日期與日曆出處。`WINDOW_END_NON_TRADING_POLICY` 目前只支援 `unknown`。
