# 自動結算

`python3 research/brain/settle.py --data-dir <私有目錄> --input <請求.json>`

支援 Python 3.9，使用既有 relay 的 FinMind 取用方式。合成資料可傳 `--price-file`，比對舊帳可傳 `--receipt-only`。需要重播同一次執行時，傳帶時區的 `--as-of`。CLI 從工作樹的 Git HEAD 取得程式版本，要求結算程式及 relay 函式庫已提交。

## 請求

`--input` 接一個 JSON 物件或一組物件。每個請求包含：

- `claim` 含 `ep`、`call_id`、`stock_code`、`direction`、`strategy_id`、`strategy_version`、`window: {start, end}`、`published_at: {value, proof}`，更正可附 `supersedes`。版號使用當時的字串；缺版號用 `null`。發布日期需帶時區和證據，缺發布證明時 `value` 用 `null`。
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

## 收據與開獎帳

觀察窗到期前只記 `pending` 收據。缺價時記 `unknown`，包括 FinMind 台北週日 00:00–07:00 維護。確定的結算才加到 `settlements.jsonl`，收據含這次使用的策略版號、程式提交、價格來源、日期和資料指紋。帳列以 `EP<集>-<call_id>-c1` 起算，重算有變動才加新列，並以 `supersedes` 指向上一版。試算與舊帳重播使用 `--receipt-only`。

資料目錄需在 Git 工作樹之外，目錄權限為 0700，寫入的檔案權限為 0600。請將真實請求、收據與比對結果留在私有資料目錄。
