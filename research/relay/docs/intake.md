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
| 呼叫端自填控制 | 檔頭寫 `eligible`／`original` 一律拒收 | 函式不接受 `eligible`／`original` 參數，忽略輸入檔自稱值 |

## 2. 舊批檔頭白名單與逐行比對

檔頭指第一個 `---` 分隔線之前的非空白行。

- **第 1 行（標題）**：必須完全符合 `# <股票代號> <公司名> 法說會簡報文字（YYYY-MM-DD）`（僅接受半形 ASCII 數字）。
- **其餘各行**：逐行比對白名單，不靠全文搜尋略過未知列：
  - 若出現第二行標題（`#`、`##` 或全形 `＃` 開頭，例如夾帶另一家公司代號），回 `deck_duplicate_title`。
  - 若出現未列於白名單的行、空白縮排或符號變形（如 `+ **來源網址**`），回 `deck_unknown_header_line`。
  - 沿用第 8 輪 NFKC／去符號正規化辨識變形欄位名：若任一白名單欄位重複出現，或於欄位值內偷渡必備欄位關鍵字，回 `deck_duplicate_header_field`。

| 欄位鍵 | 顯示標籤 | 必填 | 格式說明 |
| --- | --- | --- | --- |
| `source_url` | `來源網址` | 是 | 僅收單一 MOPS 公開資訊觀測站完整 HTTPS PDF 網址（`https://mopsov.twse.com.tw/nas/STR/<代號><YYYYMMDD>M<三位數>.pdf`） |
| `sha256` | `檔案大小`／`SHA-256` | 是 | `- 檔案大小：…；SHA-256：<64 位小寫 hex>` 或 `- SHA-256：<64 位小寫 hex>` |
| `page_count` | `頁數` | 是 | `- 頁數：<半形正整數>`（可附 `；抽字工具：…`） |
| `company_name` | `公司名稱`／`公司名`／`公司` | 否 | 若存在則納入檔名／標題／檔頭三處公司名比對 |
| `schedule` | `本週法說登記` | 否 | 僅允許純欄位值（不作整段 `公司` 字串比對以免場地名稱誤判） |
| `downloaded_at` | `下載時間` | 否 | 下載時間紀錄 |
| `char_count` | `原文字數` | 否 | 僅接受半形數字與逗號 |
| `index_ref` | `總表` | 否 | Obsidian 總表連結 |

## 3. 公司名等價表與三處一致比對

`parse_deck_text` 會比對**檔名**、**標題**、**檔頭（若有寫）**的公司名；`ingest_verified` 則比對所有帶入的公司名來源（呼叫參數、抓取收據、`pdftext`、命名 PDF 檔名）。`normalize_company_name` 僅允許以下固定差異（`COMPANY_NAME_EQUIVALENCE_TABLE`）：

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
  1. `original_sha256` 相同 → 回 `deck_duplicate_original_sha256`
  2. `content_sha256` 相同 → 回 `deck_duplicate_content`
- 拒收項目同時附上 `duplicate_of`（最早相符的既有檔名）與 `duplicate_matches`（分別記錄 `original_sha256` 與 `content_sha256` 的相符 `filename`、`doc_id`、`sha256`）。
- **同公司不同日期新舊版**：只要 `original_sha256` 與 `content_sha256` 皆不同，不算重複，兩份皆收。
- 已被拒收的檔案不會進入比對集合，不污染後續正常檔案的收件。

## 5. 全形數字限制

- 檔名（股票代號、日期）、標題（股票代號、日期）、檔頭頁數（`- 頁數：…`）、原文字數（`- 原文字數：…`）與頁碼標記（`--- 第 N 頁 ---`）一律只收半形 ASCII 數字 `[0-9]`；出現全形數字 `０`–`９` 一律拒收。
- 簡報正文內的數字（例如投影片中的全形數字）允許正常保留。

## 6. 已驗過原件正式收件（`ingest_verified`）與防竄改契約

`ingest_verified(pdf_path, pdftext, fetch_receipt, *, company_name=None, stock_code=None, doc_date=None, existing_decks=(), _after_read_hook=None)` 必須同時通過以下全部條件，任一項缺漏或不符即拒收且 `eligible: false`：

1. **檔案系統與 TOCTOU 防護**：
   - PDF、`pdftext`、抓取收據皆以 `O_NOFOLLOW` 開啟並拒絕任何 symlink（`deck_symlink`）與非常規檔。
   - 讀取後立即複核 `fstat(fd)` 與 `lstat(path)` 的 `dev`、`ino`、`size`、`mtime_ns`；若讀取期間檔案被換檔或改寫，回 `deck_file_changed_during_check`。
2. **重算 PDF SHA-256 與結構頁數檢查**：
   - 收件端親自重算 PDF 位元組的 SHA-256（小寫 64 字元 hex），不使用外部傳入值。
   - 純標準函式庫 `inspect_pdf_bytes` 檢查 `%PDF-` 檔頭、`%%EOF` 檔尾、`/Encrypt`（加密即拒 `deck_pdf_encrypted`），並展開傳統及 PDF 1.5+ `/ObjStm` 物件樹，從 `/Root -> /Pages -> /Kids` 實際計數且核對 `/Count`，防範循環或虛報頁數。
3. **三邊指紋與頁數一致**：
   - PDF 實際 SHA-256 == `relay-pdftext/v1` 的 `original_sha256` == `relay-fetch/v1` 對應請求列的 `sha256`（皆須為嚴格小寫 `HEX64`，大寫即拒 `deck_invalid_sha256`）。
   - PDF 實際位元組數 == `relay-fetch/v1` 的 `bytes`；`http_status == 200`（嚴格型別 `int`，排除 `bool`）；`result_code` 只許 `"ok"` 或 `"content_changed"`；`captured_at` 須為含時區之 ISO 8601；`url` 須通過 MOPS 單一白名單檢查。
   - PDF 實際頁數 == `pdftext.page_count` == `len(pdftext.pages)`，且頁碼須為 `1..N` 連續整數、每頁 `page_text_sha256` 與實際 `sha256(page_text)` 相符。
4. **`text_source` 規則**：
   - `verified` 來源的每頁 `text_source` 只許 `"text_layer"` 或 `"image_ocr"`（禁止 `"unknown"`、`"mixed"`）。
   - 若 4b 標記該頁 `page_kind == "mixed"`（或 `extraction_kind == "mixed"`），`text_source` 必須為 `"image_ocr"`，否則拒收（`deck_verified_text_source_invalid`）。
5. **使用前原件複查（`verify_deck_original`）**：
   - 針對已收件之 `verified` 簡報，在使用前重新檢查磁碟 PDF 是否仍為同一非連結常規檔、SHA-256／位元組數／PDF 結構頁數仍與紀錄相符；檢查完才換檔或換成 symlink 時必拒。

## 7. `relay-deck/v2` 輸出相容方式

- `SCHEMA` 維持 `"relay-deck/v2"`（`MEASURE_SCHEMA` 維持 `"relay-deck-measure/v2"`），既有欄位（`schema`、`doc_id`、`filename`、`stock_code`、`company_name`、`doc_date`、`source_url`、`original_sha256`、`file_sha256`、`declared_pages`、`page_count`、`original`、`eligible`、`pages`）**全部不改名、不刪除**，既有檢索（JSM-17）與引文核對（`citations.py`）可無痛續用。
- 僅採**向後相容新增欄位**：
  - `intake_source`：`"legacy"` 或 `"verified"`
  - `content_sha256`：整份逐頁全文決定性指紋
  - `verification`（僅 `verified` 文件附帶）：`{fetch_schema, pdftext_schema, captured_at, pdf_bytes, tool_version}`

## 8. 固定錯誤代碼表

| 代碼 | 意義 |
| --- | --- |
| `deck_duplicate_title` | 檔頭出現第二行標題或 `#` 開頭列 |
| `deck_invalid_title` | 標題行格式不符規定 |
| `deck_unknown_header_line` | 檔頭出現未列於白名單的欄位或格式變形 |
| `deck_duplicate_header_field` | 檔頭欄位重複或夾帶偷渡 |
| `deck_missing_company_name` | 缺少或正規化後為空的公司名稱 |
| `deck_company_name_mismatch` | 檔名、標題、檔頭或來源之公司名稱不一致 |
| `deck_duplicate_original_sha256` | 原件 SHA-256 與既有收件重複 |
| `deck_duplicate_content` | 全文指紋 `content_sha256` 與既有收件重複 |
| `deck_pdf_invalid` | 非合法 PDF、檔尾截斷、無效頁面樹或頁數樹不一致 |
| `deck_pdf_encrypted` | PDF 含 `/Encrypt` 加密字典 |
| `deck_fetch_receipt_invalid` | 抓取收據結構、欄位或時區時間無效 |
| `deck_fetch_receipt_not_ok` | 抓取收據非 HTTP 200 或 `result_code` 非成功狀態 |
| `deck_fetch_bytes_mismatch` | 收據位元組數與實際 PDF 不符 |
| `deck_pdftext_invalid` | `relay-pdftext/v1` 結構或工具版本無效 |
| `deck_verified_text_source_invalid` | `verified` 頁面的 `text_source` 無效或 `mixed` 頁未取 `image_ocr` |
| `deck_sha256_mismatch` | 實算 PDF SHA-256 與收據或 `pdftext` 不符 |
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
