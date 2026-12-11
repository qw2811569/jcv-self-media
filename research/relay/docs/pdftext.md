# PDF 取字與圖片辨識（RAG 第 4b 項）

使用 macOS 內建 `PDFKit`（取內建文字層 `text_layer`）與 `Vision` `VNRecognizeTextRequest`（繁體中文 `zh-Hant` 與英文 `en-US` 圖片辨識 `image_ocr`），每頁同時保留兩份結果；依 `pdftext-rule/v3` 規範，**所有頁面一律採 `image_ocr`**，輸出 `relay-pdftext/v1`。

> 原件仍是唯一真相。圖片辨識數字、欄位順序與文字未經人工或原件核對前，不可視為已驗證。`text_layer` 僅作參考留存，**絕不可當作引文依據**；兩台機器讀同一份 PDF 時，內建文字必然相同，唯有全面比對 `image_ocr.text` 才能真正驗證跨機辨識一致性。

## 檔案組成

| 檔案 | 用途 |
| --- | --- |
| `research/relay/pdftext/main.swift` | macOS Swift 工具：PDF 驗檔、原件 SHA-256 計算、頁數／尺寸檢查、PDFKit 取字與註解繪製、CoreGraphics 確定性渲染（依 DPI 縮放全畫布，像素緩衝失敗即報錯）、Vision OCR、註解與非白像素統計 |
| `research/relay/pdftext/make_fixtures.swift` | 測試用合成 PDF 產生器（純文字、整頁圖片、混合、空白、直書、繁中英數混排、純註解、加密、超大頁） |
| `research/relay/relaylib/pdftext.py` | Python 標準函式庫模組：Swift 編譯快取、process group 逾時清理、`pdftext-rule/v3` 固定全頁 OCR 判定、完整度與指紋檢查、`relay-pdftext/v1` 建構與跨機比對 |
| `research/relay/extract_text.py` | 獨立 CLI：`extract`、`compare`、`info`（預設不印任何 PDF 原文） |
| `research/relay/tests/test_pdftext.py` | Linux CI 離線測試（全頁 `image_ocr`、控制字元亂碼計數、比對、錯誤碼、逾時清行程群組、`validate_document` 完整性檢查）與 macOS 實機測試 |

## 固定規則（`pdftext-rule/v3`）

無任何依文字量／亂碼比例／印證率放行 `text_layer` 之啟發式規則。圖片辨識信心分數（`confidence`）只作記錄，**絕不進入任何判定**；`selection_metrics`（含 `text_layer_non_ws_chars`、`text_layer_garbled_chars`、`image_ocr_non_ws_chars`、`image_ocr_garbled_chars`、`non_white_pixels`、`annotation_count`）僅作稽核紀錄，不影響來源或 `page_text` 選擇：

1. **`text_source` 與 `page_text` 不變數**：每一頁 `text_source` **一律為 `"image_ocr"`**，`page_text` **一律等於 `image_ocr.text`**，任何情況絕不會產生 `text_layer`。兩份文字（`text_layer`、`image_ocr`）皆完整保留於輸出。
2. **`page_kind` 分類（只剩 `image_ocr` 與 `blank`）**：
   - **`blank`**：須同時符合 `text_layer` 無非空白或亂碼字元（註：`\x1c`–`\x1f` 與 `\x85` 等控制字元不當作空白略過，會計入亂碼與非空白數）、`image_ocr.text == ""`、`non_white_pixels == 0`、`annotation_count == 0`；此時 `text_source` 仍為 `"image_ocr"`、`page_text` 為 `""`（`blank_page_both_empty`）。
   - **`image_ocr`**：其餘所有非空白頁（包含僅有註解或繪圖之頁面），若圖片辨識讀不到字則加標 `selection_reason = "ocr_empty_on_non_blank"`，絕不誤標 `blank`；有辨識到字則標 `"always_image_ocr"`。

## 輸出格式（`relay-pdftext/v1`）

- 頂層欄位：`schema`、`source`（`filename`、`sha256`、`bytes`）、`page_count`、`document_fingerprint`、`environment`（`tool_version`、`python_module_version`、`macos_version`、`macos_build`、`arch`、`vision_revision`、`vision_languages`、`dpi`）、`rule_version`、`rule_thresholds`（`{"rule_version": "pdftext-rule/v3", "always_image_ocr": true}`）、`confidence_note`、`text_layer_note`、`summary`、`pages`。
- 每頁欄位：`page_number`（嚴格 `1..page_count`，缺頁或跳號整份失敗）、`page_kind`（`image_ocr` 或 `blank`）、`text_source`（固定 `image_ocr`）、`selection_reason`、`page_text`、`page_text_sha256`、`page_fingerprint`（納入全數頁層欄位、`image_ocr.lines` 與 `selection_metrics` 以防竄改）、`text_layer`（含 `text`、`sha256`、`char_count`、`non_ws_char_count`、`garbled_ratio`；僅作參考）、`image_ocr`（含 `text`、`sha256`、`char_count`、`non_ws_char_count`、`garbled_ratio`、`line_count`、`confidence`、`lines`）、`annotation_count`、`page_size_pt`、`render_size_px`、`rotation`、`selection_metrics`。

## 比對模式（`relay-pdftext-compare/v1`）

輸入兩份 `relay-pdftext/v1`（例如 MacBook 與 mac-mini 各跑一次），先透過 `validate_document` 核對每頁不變數與完整指紋，再核對 `source.sha256`、`page_count` 與 `rule_version`／`rule_thresholds` 完全一致：

- 逐頁固定比對 `image_ocr.text`、`text_source` 與 `page_kind`（並另統計 `text_layer`、`image_ocr`、`page_kind` 差異頁數及 `environment_mismatches` 執行參數差異），回報：
  - `identical_pages_count`、`different_pages_count`、`different_page_ratio`
  - 若提供引文位置（`--cite PAGE:LINE`、`--cite PAGE:START-END` 或 `--citations`，**行號一律以 `--left` 的 `image_ocr.text`／`page_text` 1-based 行號為準**）：以 `SequenceMatcher` 對齊等同行區塊，只把實際變動或被插入破壞的引文歸類為 `cited_lines_different_count`，未變動但僅因前方新增行而順移的引文列在 `shifted_cited_lines` 並歸類為 `other_lines_only_different_count`。
  - 另只針對實際差異行標示是否出現數字（`[0-9０-９]`）或否定／條件詞（`不`、`未`、`非`、`若`、`如`、`除`、`僅`）。
- **只報數字與位置，不做放行決定**：放寬權限屬本人裁定，目前任何一處不同一律退回未知。輸出絕不含原文。

## 固定錯誤代碼與逾時清理

- 前置驗檔與檔案保護：`pdf_not_found`、`pdf_symlink`、`pdf_not_file`、`pdf_empty`、`pdf_too_large`、`pdf_invalid_magic`、`pdf_source_changed`、`pdf_bad_args`、`file_missing`、`file_symlink`、`file_same_path`、`output_dir_missing`、`state_symlink`
- PDF／OCR 解析：`pdf_encrypted`、`pdf_corrupt`、`pdf_zero_pages`、`pdf_too_many_pages`、`pdf_page_too_large`、`pdf_ocr_failed`、`pdf_page_count_mismatch`、`pdf_page_sequence_invalid`、`pdf_raw_invalid`、`pdf_text_invalid`、`pdf_json_encode_failed`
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
- **直書文字（PDFKit 與 Vision）**：`PDFKit` 對直書內建文字可能採「一字一行」且欄序錯亂的方式吐字（僅保留於參考用 `text_layer`）；同時實測在 macOS 26.6.2 / Vision Revision 3（`zh-Hant, en-US`）下，純直書（正立字元由右向左直排）的頁面與影像頁於 200 DPI 下均回傳 0 行，規則會標為 `page_kind="image_ocr"`、`selection_reason="ocr_empty_on_non_blank"`，屬系統框架限制，程式不作偽造或硬轉文字。
- **macOS Sandbox 環境**：`VNRecognizeTextRequest` 依賴 macOS Vision XPC／神經網路服務，若在阻擋該 XPC 服務的 Seatbelt 沙盒內執行會回傳 `pdf_ocr_failed`；於正常終端機與本機執行環境可正常運作。
