# 公開資訊觀測站（MOPS）原件抓取器（RAG 第 4a 項）

程式位於 [fetch.py](../relaylib/fetch.py) 與 [fetch_originals.py](../fetch_originals.py)，專責從公開資訊觀測站抓取三類官方原件（對應四個規範端點：法說列表＋中文簡報 PDF、合併財報、重大訊息全文）並留下可核對的 `relay-fetch/v1` 收據。只使用 Python 標準函式庫，不呼叫 AI、不依賴 Obsidian 或外部瀏覽器，也不寫死本機路徑（MacBook 與 mac-mini 皆可直接執行）。

## 範圍與明確不做

- **會抓**：MOPS 法說會列表與中文簡報 PDF（只抓 `M` 檔）、MOPS 合併財報（`REPORT_ID=C`）、MOPS 重大訊息全文。
- **不做**：
  - 公司自己官網連結：遇到時只列在收據 `company_websites`（標示 `not_fetched_company_site`），本版不連外抓取。
  - 簡報 PDF 取字與 OCR：交由第 4b 項接手。
  - 財報抽數與 EPS 計算：交由第 4c 項接手。
  - 不安裝排程、不改既有中繼流程設定。

## 網址白名單與傳輸限制

所有網址皆由程式依固定參數組裝，不收任意網址，連線前一律經過 `validate_mops_url` 檢核：

| 類別 | 規範網址 |
| --- | --- |
| 法說會列表 | `https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=<代號>&year=<民國年>&month=<月>` |
| 中文簡報 PDF | `https://mopsov.twse.com.tw/nas/STR/<代號><YYYYMMDD>M<三位數>.pdf` |
| 合併財報 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=<代號>&SYEAR=<西元年>&SSEASON=<季>&REPORT_ID=C` |
| 重大訊息全文 | `https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=<民國年>&month=<月>&seq_no=<n>&spoke_time=<時分秒>&spoke_date=<日期>&co_id=<代號>&TYPEK=<市場>` |

安全規則：
- 主機固定 `mopsov.twse.com.tw`、協定固定 `https`、埠號固定 `443`、禁止帳密與 fragment。
- **不跟隨轉址**：任何 `3xx` 立即中止並記為 `redirect_disallowed`。
- **法說列表檔名與檔案格再檢核**：必須嚴格符合 `^[0-9]{4,6}[A-Z]?(19|20)[0-9]{6}M[0-9]{3}\.pdf$` 且公司代號相符；包含 `../`、英文版 `E` 檔、別家代號、無法辨識的連結或文字（`deck_cell_text_unrecognized`）與非法字元者直接記在 `invalid_deck_filenames`（其中英文版 `E` 檔屬刻意略過項目：代碼 `deck_filename_english_skipped`，單獨出現時不觸發結束碼 `3`），而 `.pptx`／`.docx` 等非 PDF 簡報格式另記在 `unsupported_deck_filenames`（代碼 `deck_format_unsupported`），均絕不組進網址。
- **法說簡報日期語意**：檔名中的 `YYYYMMDD` 是**法說會召開日期**，不是檔案上傳日期。收據另記 `captured_at`，並明標 `upload_date: null`、`upload_date_status: "unknown"`，不可當成「當時已看得到」的證明。

## 禮貌、跨程序帳本與熔斷

- **跨工作樹帳本與間隔**：透過本機使用者共用目錄（`~/.local/state/jcv-self-media/mops-fetch-ledger/`）的檔案鎖（`.lock-mops-fetch`）確保同台機器所有 worktree 與程序同一時間只有一條連線，每次請求至少間隔 **5 秒**（`pacing.json` 跨午夜仍保留間隔；`--min-interval` 不得低於 `5.0`，正式連線 API 亦強制不得低於 `5.0`），不隨 `--state` 歸零。
- **每日上限**：預設並上限為 `120`（`--daily-limit` 允許 `1..120`），記在共用帳本 `<YYYY-MM-DD>.json`，**先記帳再連線**，跨程序共享；帳本毀損則 fail-closed 拒絕連線（`fetch_ledger_corrupt`）。
- **擋頁與限流熔斷（403 / 429 / 安全性擋頁）**：無論 HTTP 200 或非 200 回應命中擋頁／403／429，**立刻停止整輪**，寫入收據、在當日帳本標記冷卻並回傳結束碼 **`42`**，當天不再嘗試。
- **存檔異常熔斷**：`url_index_corrupt`、磁碟寫入失敗或符號連結異常時**立刻停止整輪**（結束碼 `2`），不繼續耗用當日額度。
- **有限重試**：僅非擋頁的 `502`、`503`、`504` 與連線逾時最多重試 **1 次**（回應結束後重設節流時間並先記帳，確保逾時後仍隔至少 5 秒）。TLS 憑證失敗獨立記為 `tls_cert_error`／`tls_error`（合併後首次連線應於 MacBook 與 mac-mini 實測確認 MOPS 憑證）。固定使用一般工具 `User-Agent: python-http-client/1.0`，絕不輪替標頭或繞過限制。

## 存檔與內容核對

- **不可覆寫倉庫**：原始位元組以 `blobs/<sha256>.pdf` 或 `blobs/<sha256>.html` 存檔，先寫暫存檔再原子硬連結，永不覆寫既有檔。
- **內容變更**：同一網址再次抓取若指紋不同，會保留舊檔、另存新檔，並標記 `content_changed: true`（結果代碼 `ok_content_changed`）。
- **核對項目**：
  - 通用：HTTP 200、大小上限（PDF 預設 50 MiB、HTML 預設 20 MiB）、`Content-Length` 與實際長度一致。
  - PDF：開頭須為 `%PDF-1.x` 或 `%PDF-2.x`，尾端 1024 bytes 須含 `%%EOF`；HTTP 200 卻收到 HTML 擋頁或「檔案不存在」會分別回報。
  - 合併財報：相容 MOPS 外層 `big5`（CP950）與內層 `utf-8` 混合標頭，核對公司代號、期別（`YYYYQ1..4`）與合併範圍（`Consolidated Financial Report`／`合併財務報告`）。
  - 重大訊息：逐欄核對公司代號、序號、發言日期、發言時間與公告結構欄位（主旨等）。
  - 法說列表：
    - 列表結果代碼區分：`list_ok_with_files`（有合格中文 PDF 且無未抓項目）、`list_ok_partial_files`（有抓到中文 PDF，但同列表尚有未抓項目如 `.pptx`／英文版 `E` 檔／外部網址／無效檔名／無法辨識文字）、`list_ok_unsupported_only`（僅有 `.pptx`／`.docx` 等不支援格式或英文版 `E` 檔）、`list_ok_external_only`（僅有公司官網連結，未連線抓取）、`list_ok_no_files`（僅當所有場次皆真的空白含 `無`／`無。`，或符合允許清單的單一「尚未上傳／會後或會前公告」句型時才給；混雜公司網站與會後公告的雙重語意文字會被判為 `deck_cell_text_unrecognized`）、`list_no_sessions`（查無場次）、`list_company_mismatch`（回傳列全屬別家公司）、`list_all_filenames_invalid`（有檔名或無法辨識文字但全被拒收），以及抓取失敗（`http_error`／`network_error` 等）。
    - 單一場次另記 `file_status`（`files_available`／`files_partial`／`unsupported_format`／`external_link_only`／`not_uploaded_yet`／`invalid_filename`／`none`）、`file_notices`（無連結且非檔名的允許清單內「會後／會前公告」類單一句型）與 `external_file_urls`。只有 `none` 與 `not_uploaded_yet` 代表真的沒有簡報，其餘皆明確保留未取得來源的訊號。

## 狀態目錄結構

預設位於工作區 `.tmp/relay/fetch`（可用 `--state` 或環境變數 `RELAY_FETCH_STATE_DIR` 覆寫）；每日限額與單連線鎖另集中於使用者目錄 `~/.local/state/jcv-self-media/mops-fetch-ledger/`：

```text
~/.local/state/jcv-self-media/mops-fetch-ledger/
  <YYYY-MM-DD>.json           # 跨工作樹與程序共用之每日請求計數與擋頁冷卻
  pacing.json                 # 跨午夜保留之上次請求單調時鐘基準

<state_dir>/
  blobs/<sha256>.(pdf|html)   # 原始 bytes（不可覆寫）
  url_index.json              # 網址對應最新 SHA-256、可見文字 SHA-256 與歷史
  checkpoints/<job_id>.json   # 單次故障續跑紀錄（當月未結束時請勿跨日沿用同一 job-id，以免略過新場次）
  receipts/<run_id>.json      # relay-fetch/v1 收據（每請求一列，失敗亦留）
```

## 重核模式（`recheck`）

輸入一份包含 `url` 與 `expected_sha256`（HTML 可選填 `expected_visible_text_sha256`，若省略會嘗試從本機舊 blob 補算）的 JSON 清單，重抓後分為：

| 結果狀態（`recheck_status`） | 說明 |
| --- | --- |
| `same` | 原始檔案 SHA-256 完全相同 |
| `bytes_changed_text_same` | 僅 HTML：位元組不同，但去掉 `script`/`style`/`noscript` 與屬性後的可見文字 SHA-256 相同 |
| `pending_text_compare` | 僅 PDF：檔案 SHA-256 不同，不直接判文字，標記 `handoff: "4b_pdf_extract"` 交由 4b 取字比對 |
| `content_changed` | 僅 HTML：可見文字 SHA-256 不同，或無法進行純淨文字比對（詳見 `text_compare_status`：`visible_text_changed`／`old_visible_text_unavailable`／`decode_lossy`） |
| `fetch_failed` | 無法取得或未通過驗證（列於 `unverified_urls`） |

## 常用指令與結束碼

```bash
# 抓法說列表與中文簡報 PDF（支援跨年區間與單次故障 --job-id 續跑；當月未結束請勿跨日沿用同一 job-id）
python3 research/relay/fetch_originals.py decks --codes-file research/relay/pins/p4-map.json --start 2026-10 --end 2026-12 --job-id map-20261212-01

# 抓合併財報
python3 research/relay/fetch_originals.py financials --codes 2330 3231 --periods 2026Q2 2026Q3

# 重核已存原件
python3 research/relay/fetch_originals.py recheck --items .tmp/recheck-items.json

# 檢視今日帳本與冷卻狀態（不連線）
python3 research/relay/fetch_originals.py status
```

結束碼：`0` 成功；`2` 參數、網址、帳本驗證錯誤或存檔異常熔斷（`halted_storage_error`）；`3` 部分或全部非擋頁失敗（含壞日期列、非英文版 `E` 檔之無效簡報檔名或無法辨識儲存格文字 `deck_cell_text_unrecognized`，或重核發現變動／待比文字／抓不到；僅含英文版 `E` 檔與可跳過格式者維持 `0`）；`42` 遭 403／429／擋頁熔斷或當日冷卻中；`43` 達每日請求上限。

## 離線測試

```bash
npm run test:research-relay
```
