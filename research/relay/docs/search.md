# 法說會簡報離線檢索（第 2 項）

> **重要界線**：檢索排名只反映字詞匹配程度，**排得前面不代表支持結論**；頁內數字與語義仍須由後續研究與獨立引文核對（第 1 項 `citations.py`）確認。

## 定位與邊界

- 程式位置：`research/relay/relaylib/search.py`、指令入口 `research/relay/search_decks.py`。
- 只使用 Python 標準函式庫（含 `sqlite3` FTS5）與既有 `relaylib` 共用模組，不呼叫 AI、不連網。
- 若執行的 `sqlite3` 缺少 `ENABLE_FTS5`，一律明確回傳 `fts5_unavailable` 錯誤，絕不靜默切換演算法。
- 本階段（搭配第 1 項 `deck.ingest_dir`）從本機 markdown 簡報收件建索引，未持有原始 PDF 時一律標註 `original: "not_on_hand"` 與 `eligible: false`。預設可搜尋供離線測試，正式候選須加 `--eligible-only` 過濾。

## 索引設計與完整性保護

- **檢索單位**：整頁（不切段），保留 `doc_id`、`stock_code`、公司名、`doc_date`、`page_number`、`page_title`、`page_text_sha256`、`original`、`eligible`、`text_source`。
- **索引位置**：預設寫在 `.tmp/relay/deck-search.sqlite3`（不進 Git），可用 `--index-dir` 指定；刪除後可由原檔重建，重建出的 `index_sha256` 與查詢結果完全相同（指紋依內容與分詞結果計算，不算 SQLite 檔案位元組，不含任何本機路徑）。
- **原子寫入**：先建暫存檔並 `fsync`，成功後才 `os.replace` 取代目標檔；建索引中途失敗會清掉暫存檔，不留半份索引，也不破壞既有索引。
- **語料一致性檢查**：索引記下語料資料夾內全部檔案的指紋（`corpus_manifest`）；每次查詢或讀頁前都會重新掃描語料資料夾核對，只要發現任何檔案被修改（`index_corpus_changed`）、刪除（`index_corpus_missing`）或多出新檔（`index_corpus_extra`），立即停止並拒絕給出舊結果。

## 截止日隔離與分詞排名

- **必填截止日（`cutoff`）**：格式 `YYYY-MM-DD`，沒有預設值；缺漏、空字串、`2026-02-30`、`20261212` 一律拒收。
- **在取資料層隔離未來文件**：SQL 查詢於資料取出階段即以 `stock_code = ? AND doc_date <= ?` 篩選（可再加 `AND eligible = 1`），並僅將篩出的頁面送入記憶體 FTS5 虛擬表計算 BM25 分數；`index` 區塊的指紋與件數亦只依 `doc_date <= cutoff` 計算，`superseded_by` 依截止日當時該公司全部 `doc_date <= cutoff` 文件判定（不因 `--eligible-only` 而漏掉較新的不合格簡報，也絕不指向截止日之後的版本）。被排除的文件不影響分數、件數、順序或任何輸出欄位，且輸出絕不記載截止日後還有幾份文件。
- **BM25 計分特性**：為保證被排除公司與未來文件完全不影響詞頻與分數，BM25 只在該公司截止日前的頁面集合內計算；依 SQLite FTS5 `bm25()` 規則，出現於半數以上頁面的高頻詞其 IDF 權重會被壓低至接近 `1e-6`，稀有命中詞權重較高。
- **中文二字切詞＋英數整詞（`cjk-bigram-alnum/v1`）**：文字先經 `NFKC` 與 `casefold` 正規化；連續中文切為重疊二字詞（單字詞則改查單字索引欄），連續英數字保持整詞（例如 `2330` 不會誤中 `23301`、`ASP` 不分大小寫）。查詢詞一律經同規則掃描後以雙引號包成 FTS5 片語條件，避免引號、`*`、`OR`、`NEAR` 等符號成為 FTS 語法。
- **欄位查詢詞表（`TERMS_VERSION = "field-terms/v1"`）**：支援 `轉`、`缺`、`漲`、`財`、`催化` 五個欄位（其他拒收），各配一般化領域關鍵詞表，並可透過 `--terms` 附加自訂詞。
- **固定同分排序**：依 `(-score, doc_date DESC, doc_id ASC, page_number ASC)` 決定順序。

## 輸出契約

### 1. 檢索結果 `relay-search/v1`

- `query` 含 `stock_code`、`field`、`cutoff`、`terms`、`limit`、`eligible_only`。
- `status` 區分三種狀態：
  - `ok`：截止日前有該公司文件且至少一頁命中。
  - `no_match`：截止日前有該公司文件，但無頁面命中（含僅有 `eligible: false` 文件卻指定 `--eligible-only` 的情況）。
  - `no_document`：截止日前沒有該公司任何文件（與 `no_match` 嚴格區分）。
- 每筆 `results[]` 含：`rank`、`doc_id`、`stock_code`、`doc_date`、`page_number`、`page_title`、`page_text_sha256`、`score`、`matched_terms`、`original`、`eligible`、`text_source`、`superseded_by`。

### 2. 整頁讀取 `relay-search-page/v1`

- `search.read_page` 依 `doc_id`、`page_number` 與 `cutoff` 再驗一次 `doc_date <= cutoff`，並同時核對 SQLite 內 `page_text_sha256` 與重新解析原檔後的頁面原文／指紋是否相符。
- 指令 `search_decks.py page` 預設**不輸出**整頁原文（回傳 `page_text_omitted: true` 與字數），須明確加上 `--include-text` 才會輸出 `page_text`。

## 指令範例

從 repo 根目錄執行：

```bash
python3 research/relay/search_decks.py build --dir <簡報資料夾>
python3 research/relay/search_decks.py query --dir <簡報資料夾> --stock-code 9901 --field 轉 --cutoff 2026-12-01 --limit 10
python3 research/relay/search_decks.py query --dir <簡報資料夾> --stock-code 9901 --field 轉 --cutoff 2026-12-01 --eligible-only
python3 research/relay/search_decks.py page --dir <簡報資料夾> --doc-id <doc_id> --page 2 --cutoff 2026-12-01
python3 research/relay/search_decks.py page --dir <簡報資料夾> --doc-id <doc_id> --page 2 --cutoff 2026-12-01 --include-text
npm run test:research-relay
```
