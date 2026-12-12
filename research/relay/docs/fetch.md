# 公開資訊觀測站（MOPS）原件抓取器（RAG 第 4a 項）

程式位於 [fetch.py](../relaylib/fetch.py) 與 [fetch_originals.py](../fetch_originals.py)，專責從公開資訊觀測站抓取三類官方原件（對應四個規範端點：法說列表＋中文簡報 PDF、合併財報、重大訊息全文）並留下可核對的 `relay-fetch/v1` 收據。只使用 Python 標準函式庫，不呼叫 AI、不依賴 Obsidian 或外部瀏覽器，也不寫死本機路徑（MacBook 與 mac-mini 皆可直接執行）。

## 範圍與明確不做

- **會抓**：MOPS 法說會列表與中文簡報 PDF（只抓 `M` 檔）、MOPS 合併財報（`REPORT_ID=C`）、MOPS 重大訊息全文。
- **不做**：
  - 法說列表頁面結構解析：程式不再解析列表表格、場次、日期或公司官網欄；所有法說列表一律交人工核對。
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
- **法說列表中文簡報 PDF 擷取規則（只比對固定連結寫法，列表永遠待人核對）**：程式不使用 HTML 表格解析器，只在解碼後的原始 HTML 找完全符合 `<a href='#' onclick='document.fm_fileDownload.fileName.value="X";document.fm_fileDownload.submit();'><font color='blue'><u>X</u></font></a>`（僅標籤之間允許空白）的片段，且兩個 `X` 必須完全相同、通過 `^[0-9]{4,6}[A-Z]?(19|20)[0-9]{6}M[0-9]{3}\.pdf$`（中文版 `M` 檔、公司代號與日期合法）。重複檔名僅抓一次。列表**永遠沒有完成狀態**：任何抓列表的執行皆不回 `complete` 也不回結束碼 `0`（無失敗／熔斷時為 `status: "pending_human"`、結束碼 `3`，若列表失敗、熔斷或異常中止則依原因為 `completed_with_failures`／`halted_blocked`／`halted_daily_cap`／`halted_storage_error`／`halted_error`／`crashed`——任何非 `pending_human` 的頂層狀態皆代表未全部成功），且不寫入續跑完成點；**呼叫端判斷是否需要人審必須檢查 `needs_human`（非空即須人審），不可只看頂層 `status == "pending_human"`**。僅有直接指定已核定 PDF 網址的 `pdfs` 子命令在全數成功時會回結束碼 `0`。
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
    - 列表成功取得時一律回 `list_pending_human`（即使只見 `0` 筆或全部合格 PDF 皆抓成功，也不宣稱「沒有場次」「沒有簡報」或「抓齊」）；若列表抓取失敗或中途停掉，頂層 `status` 會是 `completed_with_failures`／`halted_*`，呼叫端應檢查 `needs_human` 與各筆 `fetch_error_code`。
    - 收據 `needs_human` 每筆列表產生一筆待人核對紀錄：`co_id`（公司代號）、`year_month`（查詢年月）、`list_url`（列表網址）、`blob_sha256`（存檔 SHA-256）、`receipt_id`（收據編號）、`picked_pdfs`（已找到之合格 PDF 清單，是否下載看 `rows`；中途停掉時未下載的 PDF 會在 `rows` 記為 `result_code: "not_attempted"`、`attempted: false`；財報與重大訊息在熔斷點即停止，不另補 `not_attempted` 列），以及僅供人對照的原始碼參考計數：`filename_like_count`（像檔名的字串種類數）、`unpicked_filenames`（未被收進來的檔名樣式清單）、`tr_count`（`<tr` 次數）、`table_count`（`<table` 次數）。程式不得拿這些計數決定成敗。`summary.lists_fetched_count` 只計算實際成功抓回之列表數（不含失敗或 `not_attempted`）。
    - 續跑點只記錄單一 PDF／財報／重訊檔案，**永不記錄列表**，每次執行皆會重抓列表；帶 `--no-resume` 時會在連線前立刻清除同 `job-id` 的舊續跑點，且每次執行結束皆依本次結果重算頂層 `status`（不沿用舊 `complete`）。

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

輸入一份包含 `url`（僅支援簡報 PDF、合併財報與重大訊息全文，**拒絕法說列表** `recheck_conference_list_not_supported`）與 `expected_sha256`（HTML 可選填 `expected_visible_text_sha256`，若省略會嘗試從本機舊 blob 補算）的 JSON 清單，重抓後分為：

| 結果狀態（`recheck_status`） | 說明 |
| --- | --- |
| `same` | 原始檔案 SHA-256 完全相同 |
| `bytes_changed_text_same` | 僅 HTML：位元組不同，但去掉 `script`/`style`/`noscript` 與屬性後的可見文字 SHA-256 相同 |
| `pending_text_compare` | 僅 PDF：檔案 SHA-256 不同，不直接判文字，標記 `handoff: "4b_pdf_extract"` 交由 4b 取字比對 |
| `content_changed` | 僅 HTML：可見文字 SHA-256 不同，或無法進行純淨文字比對（詳見 `text_compare_status`：`visible_text_changed`／`old_visible_text_unavailable`／`decode_lossy`） |
| `fetch_failed` | 無法取得或未通過驗證（列於 `unverified_urls`） |

## 常用指令與結束碼

```bash
# 抓法說列表並下載符合固定連結樣式的中文 PDF（永遠待人核對、不回 exit 0 且每次重抓列表；無失敗時為 pending_human / exit 3）
python3 research/relay/fetch_originals.py decks --codes-file research/relay/pins/p4-map.json --start 2026-10 --end 2026-12 --job-id map-20261212-01

# 直接抓取已核定之中文簡報 PDF 網址（唯一可回 exit 0 之簡報模式）
python3 research/relay/fetch_originals.py pdfs --urls https://mopsov.twse.com.tw/nas/STR/233020261015M001.pdf

# 抓合併財報
python3 research/relay/fetch_originals.py financials --codes 2330 3231 --periods 2026Q2 2026Q3

# 重核已存原件
python3 research/relay/fetch_originals.py recheck --items .tmp/recheck-items.json

# 檢視今日帳本與冷卻狀態（不連線）
python3 research/relay/fetch_originals.py status
```

結束碼：`0` 成功（僅限不抓列表的 `pdfs`、`financials`、`material`、`recheck`、`status` 全數成功時）；`2` 參數、網址、帳本驗證錯誤（含對列表呼叫 `recheck`）或存檔異常熔斷（`halted_storage_error`）；`3` 抓過法說列表且無更嚴重熔斷（無失敗時 `status` 為 `pending_human`，有失敗時為 `completed_with_failures`，皆於 stderr 印出 `needs_human: <N>`）或部分／全部非擋頁失敗（重核發現變動／待比文字／抓不到）；`42` 遭 403／429／擋頁熔斷或當日冷卻中（跨午夜收到擋頁會同時在當天與前一天帳本標記冷卻）；`43` 達每日請求上限。執行中若因帳本損毀或寫檔錯誤中止，收據狀態會轉為 `crashed`（不會停留在 `in_progress`）。

## 離線測試

```bash
npm run test:research-relay
```
