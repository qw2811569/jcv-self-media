# 法說會簡報離線檢索（第 2 項／T2）

> **重要界線**：檢索排名只反映字詞匹配程度，**排得前面不代表支持結論**；頁內數字與語義仍須由後續研究與獨立引文核對（第 1 項 `citations.py`）確認。

## 定位與邊界

- 程式位置：`research/relay/relaylib/search.py`、指令入口 `research/relay/search_decks.py`。
- 只使用 Python 標準函式庫（含 `sqlite3` FTS5）與既有 `relaylib` 共用模組，不呼叫 AI、不連網。
- 若執行的 `sqlite3` 缺少 `ENABLE_FTS5`，一律明確回傳 `fts5_unavailable` 錯誤，絕不靜默切換演算法。
- `build` 同時支援兩種來源：
  - 舊批資料夾（`deck.ingest_dir`）：手上無原始 PDF，固定標註 `original: "not_on_hand"` 與 `eligible: false`。
  - 驗過原件清單（`--verified-manifest`，格式為 `relay-verified-manifest/v1` 或項目陣列）：每筆帶 PDF、4b 取字輸出（`relay-pdftext/v1`）、4a 抓取收據（`relay-fetch/v1`）三個路徑，加上 `stock_code`、`company_name`（必須由呼叫端提供，4a 收據不含公司名，缺漏回 `deck_missing_company_name`，絕不從內文猜測）、`doc_date`。建索引時逐筆重跑 `deck.ingest_verified`，忽略外部自填的 `eligible: true`／`original: "verified"`；任一筆驗不過即列進 `verified_intake.rejected`，**不降級為舊批收下**。
- 同一份原件若同時存在舊批資料夾與驗過原件清單：兩筆皆保留於索引，並以 `verified:<doc_id>` 與舊批 `doc_id` 區分；同日同分排序時驗過原件優先於舊批，不會因舊批存在而讓驗過原件消失。
- `text_source` 逐頁照 4b 輸出帶入（例如 `image_ocr` 或 `text_layer`），不整份寫死同一種。

## 索引設計與完整性保護

- **檢索單位**：整頁（不切段），保留 `doc_id`、`stock_code`、公司名、`doc_date`、`page_number`、`page_title`、`page_text_sha256`、`original`、`eligible`、`text_source`。
- **索引位置**：預設寫在 `.tmp/relay/deck-search.sqlite3`（不進 Git），可用 `--index-dir` 指定；刪除後可由原檔重建，重建出的 `index_sha256` 與查詢結果完全相同（指紋依內容與分詞結果計算，不算 SQLite 檔案位元組，不含任何本機路徑）。
- **原子寫入**：先建暫存檔並 `fsync`，成功後才 `os.replace` 取代目標檔；建索引中途失敗會清掉暫存檔，不留半份索引，也不破壞既有索引。
- **語料與已驗原件新鮮度檢查**：
  - 索引記下語料資料夾全部檔案指紋（`corpus_manifest`，**略過 macOS 中繼檔 `.DS_Store` 與 `._*`**），以及驗過原件清單本體與每筆 PDF、4b 取字檔、4a 收據三個路徑的指紋（`verified_files`）。
  - 每次查詢、跨公司搜尋或讀頁前都會重新掃描核對，只要任何檔案被修改（`index_corpus_changed`）、刪除（`index_corpus_missing`）或多出新檔（`index_corpus_extra`），立即停止。
- **防改索引核對（`index_tampered` 與 `index_corrupted`）**：
  - 建索引時把每頁的 `doc_id`、`stock_code`、`company_name`、`doc_date`、`page_number`、`page_title`、`page_text_sha256`、`original`、`eligible`、`text_source` 與分詞指紋算進 `doc_index_sha256`／`index_sha256`，並寫入持久化 `pages_fts` 表及其 shadow table 指紋（`fts_shadow_sha256`）與 `verified_entries`／`verified_page_layers` 指紋。
  - 每次 `search`、`find`、`read_page` 開索引時都會重算全部 `documents`、`pages`（**包含截止日之後的列**）、`pages_fts` 與 shadow tables，對不起來一律拒停並回 `index_tampered`（防止靠直接改 SQLite 把 `doc_date` 改早或把 `eligible` 改真）。指紋不含密碼學密鑰（與 `intake.md` 信任邊界一致），可偵測直接改表，而 `read_page` 會對已驗原件重跑 `deck.ingest_verified` 複查原件。
  - 開索引與後續查詢／讀頁期間發生的任何 SQLite 錯誤一律轉為 `index_corrupted`，不外洩原始資料庫錯誤訊息；`meta` 內的 `schema`、`db_format_version`、`deck_schema`、`tokenizer_version`、`terms_version`、`ranking_version` 不符時回 `index_schema_invalid`。

## 截止日隔離與分詞排名

- **必填截止日（`cutoff`）**：格式 `YYYY-MM-DD`，沒有預設值；缺漏、空字串、`2026-02-30`、`20261212` 一律拒收。
- **在取資料層隔離未來文件**：SQL 查詢於資料取出階段即以 `doc_date <= ?`（單一公司另加 `stock_code = ?`，加 `--eligible-only` 時再加 `AND eligible = 1`）篩選，並僅將篩出的頁面送入記憶體 FTS5 虛擬表計算 BM25 分數；`index` 區塊指紋與件數亦只依 `doc_date <= cutoff` 計算，`superseded_by` 依截止日當時該公司全部 `doc_date <= cutoff` 文件判定（同日優先指向 `eligible=true`，但不因 `--eligible-only` 而漏掉較新的不合格簡報，也絕不指向截止日之後的版本）。被排除的文件不影響分數、件數、順序或任何輸出欄位，且輸出絕不記載截止日後還有幾份文件。
- **中文二字切詞＋英數整詞（`cjk-bigram-alnum/v1`）**：文字先經 `NFKC` 與 `casefold` 正規化；連續中文切為重疊二字詞（單字詞則改查單字索引欄），連續英數字保持整詞（例如 `2330` 不會誤中 `23301`、`ASP` 不分大小寫）。查詢詞一律經同規則掃描後以雙引號包成 FTS5 片語條件，避免引號、`*`、`OR`、`NEAR` 等符號成為 FTS 語法。
- **欄位查詢詞表（`TERMS_VERSION = "field-terms/v1"`）**：支援 `轉`、`缺`、`漲`、`財`、`催化` 五個欄位（其他拒收），各配一般化領域關鍵詞表，並可透過 `--terms` 附加自訂詞。
- **v2 三層排序規則（`RANKING_VERSION = "keyword-neighbor-none/v1"`）**：
  1. `keyword`：命中查詢詞，依 `(-score, doc_date DESC, eligible DESC, doc_id ASC, page_number ASC)` 排序；`neighbor_of` 為 `null`。
  2. `neighbor`：緊接在每個命中頁之後，依序帶入**同一份 `doc_id` 文件內**的前一頁（`page_number - 1`）與後一頁（`page_number + 1`），標註 `match_type: "neighbor"`、`neighbor_of: <命中頁碼>`、`score: null`、`matched_terms: []`。若該頁本身已屬 `keyword` 層或已由較高分命中頁帶入，不重複出現；**絕不跨文件帶入鄰頁**。
  3. `none`：該公司截止日前其餘未涵蓋頁，依 `(doc_date DESC, eligible DESC, doc_id ASC, page_number ASC)` 排在最後，標註 `match_type: "none"`、`neighbor_of: null`、`score: null`、`matched_terms: []`。

## 輸出契約

### 1. 單一公司檢索 `relay-search/v1`（預設）與 `relay-search/v2`

- `search_decks.py query` 預設 `--schema v1`（維持與 `scoring.py` 逐位元組相容），加上 `--schema v2` 輸出 `relay-search/v2`。
- `status` 區分三種狀態：
  - `ok`：截止日前有該公司文件且至少一頁命中。
  - `no_match`：截止日前有該公司文件，但無頁面命中（含僅有 `eligible: false` 文件卻指定 `--eligible-only` 的情況）。**v2 行為**：若截止日前仍有可見頁（未加 `--eligible-only`），仍於 `results` 依序列出 `none` 層（`score: null`），`status` 仍為 `"no_match"`，供呼叫端區分；v1 維持 `results: []`。
  - `no_document`：截止日前沒有該公司任何文件（v1 與 v2 皆回 `results: []`）。
- `relay-search/v2` 另附：`ranking_version`（`keyword-neighbor-none/v1`）、`total_visible_pages`（只計 `doc_date <= cutoff` 且符合 `eligible_only` 的總頁數，不洩漏未來頁數）、`truncated`（`true|false`）；每筆 `results[]` 另含 `match_type`（`keyword`/`neighbor`/`none`）與 `neighbor_of`。

### 2. 跨公司檢索 `relay-find/v1`

- 指令：`search_decks.py find --dir <語料> --terms <詞...> --cutoff <YYYY-MM-DD> [--per-doc-limit 2] [--limit 50] [--eligible-only]`。
- 不指定公司代號，以一個以上查詢詞橫跨截止日前全部文件搜尋；每份文件最多取分數最高的 `--per-doc-limit` 頁（預設 2），再依全球分數與同分規則排前 `--limit` 頁（預設 50），附 `total_matched_pages` 與 `truncated`。
- 每筆 `results[]` 含 `company_name` 與 `matched_lines[]`（記錄 `line_number`、`line_end`、`start`、`end`、`matched_terms` 位置資訊，不印出簡報原文）。

### 3. 整頁讀取 `relay-search-page/v1`

- `search.read_page` 依 `doc_id`、`page_number` 與 `cutoff` 再驗一次 `doc_date <= cutoff`、SQLite 指紋與原始檔重新解析／`deck.ingest_verified` 核對。
- 已驗過原件在讀頁時會額外附帶 `pdf_text_layer`（`available`、`text`、`sha256`、`char_count`、`usage_note`），**僅供核對數字用，不可單獨當成引文依據**（正文仍以 `page_text` 與 `text_source` 為準）。
- 指令 `search_decks.py page` 預設**不輸出**整頁原文（`page_text_omitted: true`；`pdf_text_layer` 亦設 `text_omitted: true` 且不印 `text`），須明確加上 `--include-text` 才會輸出原文。

## 指令範例

從 repo 根目錄執行：

```bash
python3 research/relay/search_decks.py build --dir <簡報資料夾>
python3 research/relay/search_decks.py build --dir <簡報資料夾> --verified-manifest <verified-manifest.json>
python3 research/relay/search_decks.py query --dir <簡報資料夾> --stock-code 9901 --field 轉 --cutoff 2026-12-01 --limit 10
python3 research/relay/search_decks.py query --dir <簡報資料夾> --stock-code 9901 --field 轉 --cutoff 2026-12-01 --schema v2 --limit 20
python3 research/relay/search_decks.py query --dir <簡報資料夾> --stock-code 9901 --field 轉 --cutoff 2026-12-01 --schema v2 --eligible-only
python3 research/relay/search_decks.py find --dir <簡報資料夾> --terms 漲價 缺貨 --cutoff 2026-12-01 --per-doc-limit 2
python3 research/relay/search_decks.py page --dir <簡報資料夾> --doc-id <doc_id> --page 2 --cutoff 2026-12-01
python3 research/relay/search_decks.py page --dir <簡報資料夾> --doc-id <doc_id> --page 2 --cutoff 2026-12-01 --include-text
npm run test:research-relay
```
