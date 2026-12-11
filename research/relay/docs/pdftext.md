# PDF 取字與圖片辨識（RAG 第 4b 項）

使用 macOS 內建 `PDFKit`（取內建文字層 `text_layer`）與 `Vision` `VNRecognizeTextRequest`（繁體中文 `zh-Hant` 與英文 `en-US` 圖片辨識 `image_ocr`），每頁同時保留兩份結果並以固定常數規則決定採用哪一份，輸出 `relay-pdftext/v1`。

> 原件仍是唯一真相。圖片辨識數字、欄位順序與文字未經人工或原件核對前，不可視為已驗證。

## 檔案組成

| 檔案 | 用途 |
| --- | --- |
| `research/relay/pdftext/main.swift` | macOS Swift 工具：PDF 驗檔、原件 SHA-256 計算、頁數／尺寸檢查、PDFKit 取字、CoreGraphics 確定性渲染（依 DPI 縮放全畫布）、Vision OCR、內嵌圖片與非白像素統計 |
| `research/relay/pdftext/make_fixtures.swift` | 測試用合成 PDF 產生器（純文字、整頁圖片、混合、空白、直書、繁中英數混排、加密、超大頁） |
| `research/relay/relaylib/pdftext.py` | Python 標準函式庫模組：Swift 編譯快取、process group 逾時清理、固定規則判定、完整度與指紋檢查、`relay-pdftext/v1` 建構與跨機比對 |
| `research/relay/extract_text.py` | 獨立 CLI：`extract`、`compare`、`info`（預設不印任何 PDF 原文） |
| `research/relay/tests/test_pdftext.py` | Linux CI 離線測試（規則、比對、錯誤碼、逾時清行程群組）與 macOS 實機測試 |

## 固定規則與常數（`pdftext-rule/v1`）

門檻寫成全域常數並隨輸出記錄，**絕不依個別公司調整**。圖片辨識信心分數（`confidence`）只作記錄，**絕不進入規則判定**。

| 常數 | 值 | 意義 |
| --- | --- | --- |
| `MIN_TEXT_LAYER_NON_WS_CHARS` | `20` | 內建文字少於此字數時，檢查 OCR 是否補出更多內容 |
| `MIN_OCR_ADVANTAGE_CHARS` | `10` | 內建文字過短時，OCR 需至少多出此數非空白字元才改採 `image_ocr` |
| `MAX_GARBLED_RATIO` | `0.15` | 非空白字元中亂碼（`U+FFFD` 或控制／未定義／私用／代理字元）比例超過此值，且 OCR 覆蓋率達標時改採 OCR |
| `MIN_CHARS_FOR_GARBLED_CHECK` | `5` | 至少達此字數才套用亂碼比例檢查 |
| `MIXED_IMAGE_OCR_ONLY_CHARS` | `6` | 頁內含內嵌圖片且 OCR 多出至少此字數時標 `mixed` |
| `MIXED_VECTOR_OCR_ONLY_CHARS` | `15` | 無內嵌圖片（例如文字轉曲）時，OCR 多出至少此字數且比例達標即標 `mixed` |
| `MIXED_VECTOR_OCR_ONLY_RATIO` | `0.20` | 無內嵌圖片標 `mixed` 之最小 OCR 多出比例 |
| `MIN_LINES_FOR_FRAGMENTED_CHECK` | `8` | 至少達此行數才檢查直書／拆字單字行比例 |
| `MAX_SINGLE_CHAR_LINE_RATIO` | `0.70` | 單一字元行比例超過此值視為斷行錯序，若 OCR 正常且覆蓋率達標則改採 `image_ocr` |
| `MIN_OCR_COVERAGE_RATIO` | `0.50` | 亂碼或直書斷行替換時，OCR 非空白字元數至少須達 `text_layer` 之此比例 |

### 每頁單次判定原則（無提前 return）

`select_page_source` 先一次算完全部訊號（內建文字量、亂碼比例、直書單字斷行、內嵌圖片數、非白像素、OCR 覆蓋率、OCR 多出字元、OCR 斷行），中間不作任何提前 return：

1. **真正空白頁**：`text_layer`、`image_ocr`、內嵌圖片、`non_white_pixels` 四者皆為空／零 → `page_kind = "blank"`、`text_source = "text_layer"`（`blank_page_both_empty`）。
2. **完全乾淨頁**：僅當全部訊號均通過（內建文字達 `20` 字、無亂碼、無單字斷行、無內嵌圖片、無向量／圖片 OCR 多出、OCR 覆蓋率 `>= 0.50` 且 OCR 本身未單字碎裂）才標為 `page_kind = "text_layer"`、`text_source = "text_layer"`（`text_layer_sufficient`）。
3. **其餘任何疑慮或互相矛盾組合**：一律標為 `page_kind = "mixed"` 或 `"image_ocr"`，對外 `text_source` 一律取較不可信的 `"image_ocr"`，並**同時保留 `text_layer` 與 `image_ocr` 兩份完整文字**；內部的 `adopted_layer` 另記 `page_text` 實際採用哪一份（例如直書斷行或亂碼但 OCR 為空／覆蓋率不足且無多出圖文字時，不拿殘缺 OCR 蓋掉內建文字，但對外 `text_source` 仍標 `"image_ocr"`）。

註：多出字元數（`ocr_surplus`）以 NFKC 正規化後的多重字元集合差集計算，避免雙欄排版順序差異把純文字頁誤判成 `mixed`。

## 輸出格式（`relay-pdftext/v1`）

- 頂層欄位：`schema`、`source`（`filename`、`sha256`、`bytes`）、`page_count`、`document_fingerprint`、`environment`（`tool_version`、`python_module_version`、`macos_version`、`macos_build`、`arch`、`vision_revision`、`vision_languages`、`dpi`）、`rule_version`、`rule_thresholds`、`confidence_note`、`summary`、`pages`。
- 每頁欄位：`page_number`（嚴格 `1..page_count`，缺頁或跳號整份失敗）、`page_kind`、`text_source`、`adopted_layer`、`selection_reason`、`page_text`、`page_text_sha256`、`page_fingerprint`、`text_layer`（含 `text`、`sha256`、`char_count`、`non_ws_char_count`、`garbled_ratio`）、`image_ocr`（含 `text`、`sha256`、`line_count`、`confidence`、`lines`）、`embedded_image_count`、`page_size_pt`、`render_size_px`、`rotation`、`selection_metrics`（含 `signals` 與 `suspect_signals`）。

## 比對模式（`relay-pdftext-compare/v1`）

輸入兩份 `relay-pdftext/v1`（例如 MacBook 與 mac-mini 各跑一次），先核對 `source.sha256`、`page_count` 與 `rule_version` 完全一致：

- 逐頁比較 `page_text` 與 `text_source`（並另統計 `text_layer`、`image_ocr`、`page_kind` 差異頁數及 `environment_mismatches` 執行參數差異），回報：
  - `identical_pages_count`、`different_pages_count`、`different_page_ratio`
  - 若提供引文位置（`--cite PAGE:LINE`、`--cite PAGE:START-END` 或 `--citations`，**行號一律以 `--left` 的 `page_text` 1-based 行號為準**）：以 `SequenceMatcher` 對齊等同行區塊，只把實際變動或被插入破壞的引文歸類為 `cited_lines_different_count`，未變動但僅因前方新增行而順移的引文列在 `shifted_cited_lines` 並歸類為 `other_lines_only_different_count`。
  - 另只針對實際差異行標示是否出現數字（`[0-9０-９]`）或否定／條件詞（`不`、`未`、`非`、`若`、`如`、`除`、`僅`）。
- **只報數字與位置，不做放行決定**：放寬權限屬本人裁定，目前任何一處不同一律退回未知。輸出絕不含原文。

## 固定錯誤代碼與逾時清理

- 前置驗檔與檔案保護：`pdf_not_found`、`pdf_symlink`、`pdf_not_file`、`pdf_empty`、`pdf_too_large`、`pdf_invalid_magic`、`pdf_source_changed`、`pdf_bad_args`、`file_missing`、`file_symlink`、`file_same_path`、`output_dir_missing`、`state_symlink`
- PDF／OCR 解析：`pdf_encrypted`、`pdf_corrupt`、`pdf_zero_pages`、`pdf_too_many_pages`、`pdf_page_too_large`、`pdf_ocr_failed`、`pdf_page_count_mismatch`、`pdf_page_sequence_invalid`、`pdf_raw_invalid`、`pdf_bad_embedded_image_count`、`pdf_text_invalid`、`pdf_json_encode_failed`
- 執行與平台：`pdf_platform_unsupported`、`pdf_swift_source_missing`、`pdf_compiler_missing`、`pdf_compile_failed`、`pdf_extractor_failed`、`pdf_timeout`
- 比對：`compare_schema_invalid`、`compare_source_sha_mismatch`、`compare_page_count_mismatch`、`compare_rule_version_mismatch`、`compare_citation_invalid`

`run_subprocess_with_timeout` 以 `start_new_session=True` 啟動 Swift 子程序；逾時時對整個 process group 發送 `SIGTERM`，等候 `0.5s` 後不論父行程是否已結束一律補送 `SIGKILL`，確保忽略 `SIGTERM` 的孫行程也完全清除。

## 指令用法

```bash
# 擷取單份 PDF（預設只印指紋與統計，不印原文；完整結果以 0600 寫入 --out）
python3 research/relay/extract_text.py extract --pdf sample.pdf --out .tmp/sample.pdftext.json

# 比對兩台機器的輸出（可附引文位置）
python3 research/relay/extract_text.py compare --left macbook.json --right macmini.json --cite 2:3-5

# 查詢環境與 Vision 版本
python3 research/relay/extract_text.py info
```

註：`--timeout` 預設為 `120` 秒（整份 PDF 合計）；長簡報（例如 100 頁以上）請視頁數調高 `--timeout`。

## 測試方式

- `npm run test:research-relay`（包含 `test_pdftext.py`）：
  - Linux CI 必跑所有規則、錯誤碼、比對、CLI 與真實 process-group 逾時測試，並於 `stderr` 明印略過的 macOS 實機測試件數。
  - macOS 環境另外編譯 `make_fixtures.swift` 產生純文字、整頁圖片、混合、空白、直書、繁中英數混排、加密、超大頁等合成 PDF，執行端對端 PDFKit + Vision 測試及連跑 3 次指紋一致性檢查。

## 實測已知限制（macOS 26.6.2 / Vision Revision 3）

- **單機連續 3 次一致性（mac-mini）**：6 頁合成綜合 PDF（純文字、整頁圖片、混合、空白、直書、繁中英數混排）於真實 200 DPI 下連續執行 3 次，三次 `document_fingerprint` 實測完全一致。
- **直書文字（PDFKit 與 Vision）**：`PDFKit` 對直書內建文字可能採「一字一行」且欄序錯亂的方式吐字，因此規則以 `text_layer_fragmented_ocr_empty` 明確標記其斷行異常；同時實測在 macOS 26.6.2 / Vision Revision 3（`zh-Hant, en-US`）下，純直書（正立字元由右向左直排）的頁面與影像頁於 200 DPI 下均回傳 0 行，屬系統框架限制，程式不作偽造或硬轉文字。
- **macOS Sandbox 環境**：`VNRecognizeTextRequest` 依賴 macOS Vision XPC／神經網路服務，若在阻擋該 XPC 服務的 Seatbelt 沙盒內執行會回傳 `pdf_ocr_failed`；於正常終端機與本機執行環境可正常運作。
