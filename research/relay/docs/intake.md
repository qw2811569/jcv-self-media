# 法說會簡報收件規格（RAG 第 4d 項）

本文件說明 `research/relay/relaylib/deck.py` 的加嚴收件規則，以及「未持原件（`legacy`）」與「已驗過原件（`verified`）」兩條分開的收件路徑。實作只使用 Python 標準函式庫，不呼叫模型、不連網。

## 1. 兩種收件來源嚴格分開

| 屬性 | `legacy`（`parse_deck_text`／`ingest_dir`） | `verified`（`ingest_verified`） |
| --- | --- | --- |
| 輸入來源 | 本機既有 markdown 文字資料夾 | 原始 PDF 檔案路徑＋`relay-pdftext/v1`＋`relay-fetch/v1` |
| `intake_source` | `"legacy"` | `"verified"` |
| `original` | 固定 `"not_on_hand"` | 三邊驗證全過才設 `"verified"` |
| `eligible` | 固定 `False`（**永遠不可升格**） | 僅在全部檢查通過後由程式設 `True` |
| `text_source` | 每頁固定 `"unknown"` | 逐頁由 `relay-pdftext/v1` 帶入 `"text_layer"` 或 `"image_ocr"` |
| 重複比對隔離 | 僅與同批 `legacy` 比對 | 僅對 `intake_source == "verified"` 擋重複；舊批僅附註不拒收 |
| 呼叫端自填控制 | 檔頭寫 `eligible`／`original` 一律拒收 | 函式不接受 `eligible`／`original` 參數，忽略輸入檔自稱值 |

## 2. 舊批檔頭白名單與逐行比對

檔頭指第一個 `---` 分隔線之前的非空白行。

- **第 1 行（標題）**：必須完全符合 `# <股票代號> <公司名> 法說會簡報文字（YYYY-MM-DD）`（僅接受半形 ASCII 數字）。
- **其餘各行**：逐行比對白名單，不靠全文搜尋略過未知列：
  - 若出現第二行標題（`#`、`##` 或全形 `＃` 開頭，例如夾帶另一家公司代號），回 `deck_duplicate_title`。
  - 若出現未列於白名單的行、空白縮排、符號變形（如 `+ **來源網址**`）、無效 `下載時間` 格式，或於欄位值後方以分號夾帶其他白名單欄位（如 `- 總表：[[x]]；公司名稱：別家`），回 `deck_unknown_header_line` 或 `deck_duplicate_header_field`。
  - 沿用第 8 輪 NFKC／去符號正規化辨識變形欄位名：若任一白名單欄位重複出現，或於欄位值內偷渡必備欄位關鍵字，回 `deck_duplicate_header_field`。

| 欄位鍵 | 顯示標籤 | 必填 | 格式說明 |
| --- | --- | --- | --- |
| `source_url` | `來源網址` | 是 | 僅收單一 MOPS 公開資訊觀測站完整 HTTPS PDF 網址（`https://mopsov.twse.com.tw/nas/STR/<代號><YYYYMMDD>M<三位數>.pdf`） |
| `sha256` | `檔案大小`／`SHA-256` | 是 | `- 檔案大小：…；SHA-256：<64 位小寫 hex>` 或 `- SHA-256：<64 位小寫 hex>` |
| `page_count` | `頁數` | 是 | `- 頁數：<半形正整數>`（可附 `；抽字工具：…`） |
| `company_name` | `公司名稱`／`公司名`／`公司` | 否 | 若存在則納入檔名／標題／檔頭三處公司名比對 |
| `schedule` | `本週法說登記` | 否 | 僅允許純欄位值（不作整段 `公司` 字串比對以免場地名稱誤判；允許場地分隔分號） |
| `downloaded_at` | `下載時間` | 否 | 須為含時區之 ISO 時間格式（如 `2026-12-09 18:59:48 +08:00`） |
| `char_count` | `原文字數` | 否 | 僅接受半形數字與逗號 |
| `index_ref` | `總表` | 否 | Obsidian 總表連結 |

## 3. 公司名等價表與三處一致比對

`parse_deck_text` 會比對**檔名**、**標題**、**檔頭（若有寫）**的公司名；`ingest_verified` 則比對所有帶入的公司名來源（呼叫端 `company_name` 參數、命名 PDF 檔名、`pdftext.source.filename`）。`normalize_company_name` 僅允許以下固定差異（`COMPANY_NAME_EQUIVALENCE_TABLE`）：

| 規則 | 允許差異 | 範例（可收） | 不可收反例（`deck_company_name_mismatch`） |
| --- | --- | --- | --- |
| `nfkc_and_strip` | Unicode NFKC 全半形與前後空白 | `ＡＢＣ科` ↔ `ABC科` | `測試科` ↔ `測 試科`（保留內部空白） |
| `hyphen_whitespace` | Unicode 連字號統一為 `-` 並去緊鄰空白 | `亞德客－ＫＹ` ↔ `亞德客 - KY` | — |
| `ascii_casefold_upper` | 僅 ASCII 字母不分大小寫 | `亞德客-ky` ↔ `亞德客-KY` | — |
| `trailing_ky_dr_innovation` | 尾端 `-KY`／`KY`／`-DR`／`DR`／`-創`（及緊鄰 `-KY`/`-DR` 後之 `創`） | `亞德客-KY` ↔ `亞德客`、`範例-DR` ↔ `範例` | `南亞` ↔ `南亞科`、`緯創` ↔ `緯`、`測試科` ↔ `測試科股份有限公司` |
| `trailing_flexible_par_asterisk` | 尾端單一彈性面額標記 `*`（檔名系統不收 `*`） | `國巨*` ↔ `國巨`、`矽力*-KY` ↔ `矽力-KY` | `國*巨` ↔ `國巨`、`國巨**` ↔ `國巨` |

## 4. 重複偵測（原件 SHA-256 與全文指紋）

- `compute_content_sha256(pages)` 以所有頁的 `[page_number, page_text]` 依決定性 JSON 計算 SHA-256。
- `check_duplicate(deck_obj, existing_decks)` 對已收件清單**各自獨立**檢查：
  1. `original_sha256` 相同 → 一律回 `deck_duplicate_original_sha256`。
  2. `content_sha256` 相同 → 回 `deck_duplicate_content`，但以下兩種情形**不判全文重複**：
     - **同公司不同日期新舊版**：`stock_code` 相同且 `doc_date` 不同（只要 `original_sha256` 不同，即使文字相同兩份皆收）。
     - **全空白簡報**：所有頁皆無非空白文字時略過全文指紋比對，避免兩份空檔誤互擋。
- 拒收項目同時附上 `duplicate_of`（最早相符的既有檔名）與 `duplicate_matches`（分別記錄 `original_sha256` 與 `content_sha256` 的相符 `filename`、`doc_id`、`sha256`）。
- 已被拒收的檔案不會進入比對集合，不污染後續正常檔案的收件。
- `ingest_dir` 依文件日期由早到晚（同日再依檔名）執行去重比對，避免較晚日期但股票代號較小的檔案擠掉既有較早日期簡報。
- `ingest_verified` 僅對 `intake_source == "verified"` 的已收簡報擋重複；若與舊批 `legacy` 撞到指紋，只記錄於 `verification.legacy_duplicate_matches`，不阻擋正式原件收件。

## 5. 全形數字限制

- 檔名（股票代號、日期）、標題（股票代號、日期）、檔頭頁數（`- 頁數：…`）、原文字數（`- 原文字數：…`）與頁碼標記（`--- 第 N 頁 ---`）一律只收半形 ASCII 數字 `[0-9]`；出現全形數字 `０`–`９`（包含只宣告 1 頁但後文夾帶 `--- 第 ２ 頁 ---`）一律拒收。
- 簡報正文內的數字（例如投影片中的全形數字）允許正常保留。

## 6. 已驗過原件正式收件（`ingest_verified`）與防竄改契約

`ingest_verified(pdf_path, pdftext, fetch_receipt, *, company_name=None, stock_code=None, doc_date=None, existing_decks=(), _after_read_hook=None)` 對接第 4a 項（`relay-fetch/v1`）與第 4b 項（`relay-pdftext/v1`）實際輸出，必須同時通過以下全部條件，任一項缺漏或不符即拒收且 `eligible: false`：

1. **檔案系統、FIFO 與 TOCTOU 防護**：
   - PDF、`pdftext`、抓取收據皆以 `O_NOFOLLOW | O_NONBLOCK` 開啟，拒絕 symlink（`deck_symlink`）、FIFO 與其他非常規檔。
   - 讀取後立即複核 `fstat(fd)` 與 `lstat(path)` 的 `dev`、`ino`、`size`、`mtime_ns`；若讀取期間檔案被換檔或改寫，回 `deck_file_changed_during_check`。
2. **PDF 檔名白名單**：
   - 磁碟 PDF 與 `pdftext.source.filename` 僅收三種格式，其餘（如 `-v2`、全形數字）回 `deck_invalid_filename`：
     1. 命名格式 `<代號>-<公司名>-<YYYYMMDD>.pdf`
     2. MOPS 原名 `<代號><YYYYMMDD>M<三位數>.pdf`
     3. 4a 儲存檔名 `<64位小寫hex>.pdf`（須等於實算 PDF SHA-256；同一天兩個檔內容相同時用 `<sha256>.pdf` 送件會被拒，須改用官方原檔名）
3. **重算 PDF SHA-256 與結構頁數檢查**：
   - 收件端親自重算 PDF 位元組的 SHA-256（小寫 64 字元 hex），不使用外部傳入值。
   - 純標準函式庫 `inspect_pdf_bytes` 檢查 `%PDF-` 檔頭、`%%EOF` 檔尾、`/Encrypt`（加密即拒 `deck_pdf_encrypted`），並展開傳統及 PDF 1.5+ `/ObjStm` 物件樹（單段與全檔累積解壓上限分別為 16 MB／64 MB），從 `/Root -> /Pages -> /Kids` 實際計數且核對 `/Count`，防範循環或虛報頁數。
4. **4a 抓取收據（`relay-fetch/v1`）與 4b 逐頁文字（`relay-pdftext/v1`）三邊核對**：
   - 4a 收據：`schema == "relay-fetch/v1"`，從 `rows` 中挑選 `kind == "deck_pdf"` 之請求列，檢查 `http_status == 200`（嚴格型別 `int`）、`result_code in ("ok", "ok_content_changed")`、`captured_at`（含時區 ISO 8601）、`bytes == len(pdf_bytes)`、`sha256 == actual_pdf_sha256`（嚴格小寫 `HEX64`）、`url` 通過 MOPS 單一白名單、`co_id` 符合 `TW_CODE`、`filename` 等於 URL 尾檔名、`filename_date` 為合法 ISO 日期。
   - 4b 輸出：`schema == "relay-pdftext/v1"`，檢查 `source.sha256 == actual_pdf_sha256`、`source.bytes == len(pdf_bytes)`、`source.filename` 通過檔名白名單、`environment.tool_version` 非空、`page_count == len(pages) == actual_pdf_pages`、頁碼為 `1..N` 連續整數、每頁 `page_text_sha256 == sha256(page_text)`、且全份不得為全空白頁（`deck_all_pages_blank`）。
   - `page_kind` 與 `text_source`：`page_kind` 必填且限 `"text_layer"`／`"image_ocr"`／`"mixed"`／`"blank"`；`text_source` 只許 `"text_layer"` 或 `"image_ocr"`（禁止 `"unknown"`、`"mixed"`）；`mixed` 與 `image_ocr` 頁的 `text_source` 必須為 `"image_ocr"`，`text_layer` 頁必須為 `"text_layer"`，`blank` 頁正文必須為空白，否則拒收（`deck_verified_text_source_invalid`）。
5. **使用前原件與內容複查（`verify_deck_original`）**：
   - 針對已收件之 `verified` 簡報，在使用前重新檢查 `verification` 全部必要欄位、`stock_code`／`doc_date`／`doc_id`／`source_url` 一致性、每頁頁碼與 `page_text_sha256`、`content_sha256` 以及磁碟 PDF 的檔型／SHA-256／位元組數／結構頁數；回傳 `original_intact: True/False`（不再重發 `eligible`）。
6. **信任邊界說明**：
   - `relay-fetch/v1`、`relay-pdftext/v1` 與 `relay-deck/v2` 目前皆為無密碼學簽章之本機 JSON；若呼叫端或有寫檔權限者偽造整套一致的假 PDF＋假收據＋假抽字 JSON，或將已收簡報的頁面文字與各頁／全文指紋一併重算改寫，僅憑雜湊核對無法偵測此類整套一致偽造——線上真實原件的可信度仰賴 4a 從 `mopsov.twse.com.tw` 直接抓取與 4b 雙機獨立複算（`pdftext.py` 比對模式）。
   - 4a 收據與 4b 輸出均不含中文公司名稱，因此當 PDF 以 `<sha256>.pdf` 或 MOPS 原名送件時，公司名稱來源為呼叫端傳入之 `company_name` 參數（若另有命名 PDF 檔名則與之互核）。

## 7. `relay-deck/v2` 輸出相容方式與 `search.py` 行為說明

- `SCHEMA` 維持 `"relay-deck/v2"`（`MEASURE_SCHEMA` 維持 `"relay-deck-measure/v2"`），未升版；既有欄位（`schema`、`doc_id`、`filename`、`stock_code`、`company_name`、`doc_date`、`source_url`、`original_sha256`、`file_sha256`、`declared_pages`、`page_count`、`original`、`eligible`、`pages` 與逐頁 `text_source`）**全部不改名、不刪除**，既有檢索（`search.py` / `search_decks.py`）與引文核對（`citations.py`）可無痛續用。
- 僅採**向後相容新增欄位**：
  - `intake_source`：`"legacy"` 或 `"verified"`
  - `content_sha256`：整份逐頁全文決定性指紋
  - `verification`（僅 `verified` 文件附帶）：`{fetch_schema, pdftext_schema, captured_at, pdf_bytes, tool_version}`（若撞到舊批 `legacy` 指紋另附 `legacy_duplicate_matches`）
- `search.py` 對舊／新（`legacy`／`verified`）收件行為：
  - **建索引**：`search.build_index` 預設呼叫 `deck.ingest_dir` 讀入舊批（維持 `12/9` 舊語料 `corpus_sha256` 與 `index_sha256` 與 `origin/main` 完全一致），若帶入 `--verified-manifest` 則逐筆重跑 `deck.ingest_verified` 讓已驗過原件進入索引並可被 `--eligible-only` 檢索（不接受外部自填 `eligible: true`，亦不降級為舊批）。
  - **查詢與讀頁**：`search` 與 `read_page` 會把 `original`、`eligible`、`text_source` 原樣帶入索引與回傳結果；未帶 `--eligible-only` 時，舊批（`original="not_on_hand"`、`eligible=False`、`text_source="unknown"`）與新版正式收件（`original="verified"`、`eligible=True`、`text_source="text_layer"`／`"image_ocr"`）皆可檢索；帶 `--eligible-only` 時僅回傳 `eligible=True` 頁面，且 `_superseded_map` 仍依截止日前該公司全部收件版本（含新舊日期）判定最新／已過期，不會誤把過期正式版當成最新。

## 8. 固定錯誤代碼表

| 代碼 | 意義 |
| --- | --- |
| `deck_duplicate_title` | 檔頭出現第二行標題或 `#` 開頭列 |
| `deck_invalid_title` | 標題行格式不符規定 |
| `deck_unknown_header_line` | 檔頭出現未列於白名單的欄位、無效時間、後方夾帶或格式變形 |
| `deck_duplicate_header_field` | 檔頭欄位重複或夾帶偷渡 |
| `deck_invalid_page_marker` | 正文出現全形或格式錯誤的頁碼標記 |
| `deck_invalid_filename` | 正式收件 PDF 檔名不在三種許可白名單格式內 |
| `deck_missing_company_name` | 缺少或正規化後為空的公司名稱 |
| `deck_company_name_mismatch` | 檔名、標題、檔頭或來源之公司名稱不一致 |
| `deck_duplicate_original_sha256` | 原件 SHA-256 與既有收件重複 |
| `deck_duplicate_content` | 全文指紋 `content_sha256` 與既有收件重複（不同日期同公司除外） |
| `deck_pdf_invalid` | 非合法 PDF、檔尾截斷、無效頁面樹、頁數樹不一致或非常規檔 |
| `deck_pdf_encrypted` | PDF 含 `/Encrypt` 加密字典 |
| `deck_fetch_receipt_invalid` | 抓取收據結構、欄位或時區時間無效 |
| `deck_fetch_receipt_not_ok` | 抓取收據非 HTTP 200 或 `result_code` 非成功狀態 |
| `deck_fetch_bytes_mismatch` | 收據位元組數與實際 PDF 不符 |
| `deck_pdftext_invalid` | `relay-pdftext/v1` 結構、`source` 或 `environment.tool_version` 無效 |
| `deck_pdftext_bytes_mismatch` | `pdftext.source.bytes` 與實際 PDF 位元組數不符 |
| `deck_verified_text_source_invalid` | `verified` 頁面的 `text_source`／`page_kind` 無效或 `mixed` 頁未取 `image_ocr` |
| `deck_all_pages_blank` | 正式收件全份所有頁皆為空白 |
| `deck_sha256_mismatch` | 實算 PDF SHA-256 與收據、`pdftext` 或 SHA 檔名不符 |
| `deck_content_sha256_mismatch` | `verify_deck_original` 複查發現 `content_sha256` 與逐頁文字不符 |
| `deck_file_changed_during_check` | 讀檔檢查期間偵測到磁碟檔案遭換檔或改寫（TOCTOU） |
| `deck_not_regular_file` | 目標非一般常規檔案 |

## 9. 12/9 唯讀語料複驗結果（`法說會簡報-20261130-1202`）

以加嚴後規則重跑 `/Volumes/JCV-Projects/tools/handoff/法說會簡報-20261130-1202`（唯讀，僅記錄計數、檔名、代碼與指紋）：

- 總項目：`128`（略過索引檔 `1` 份：`00-本週1207-1211簡報全文索引.md`）
- 受檢簡報：`127` 份
- 收件數：`126` 份（全數 `intake_source: "legacy"`、`original: "not_on_hand"`、`eligible: false`；含 4 份彈性面額 `*` 寫法差異公司名與 2 份同公司不同日期版本 `1303-南亞-20261202.md`、`1303-南亞-20261209.md`）
- 拒收數：`1` 份
  - `2356-英業達-20261110.md`：`["deck_missing_sha256"]`
- 整頁／逐行核對：`2,917` 頁（分母 `2,780` 頁）、`31,324 / 31,324` 行通過（`1.0`）
- `corpus_fingerprint`：`f94d7f88200583558694174af53af03728417fa3773b01dd91787c418804d76a`
