# RAG 第 3 項：漏找率測試與評分程式說明

## 1. 定位與公私界線

本模組負責以同一套離線評分程式計算研究流程的**檢索漏找率、作答漏找率、硬答率、引文逐字未通過件數與圖片頁退回件數**。

- **公開庫僅放程式與公開回歸題：** [scoring.py](../relaylib/scoring.py)、[score_quiz.py](../score_quiz.py)、[schema/](../schema/) 與 [regression/](../regression/) 都在公開庫。
- **真考題與真答案不進本庫：** 未公開的保留題由 t10 另存於 mac-mini 獨立帳號；執行與評分時由外部路徑傳入。
- **公開回歸題僅防再犯：** [regression/](../regression/) 收錄 RS-55（16 格）與 RS-52（5 筆）皆為本庫已公開資料，AI 模型可能已經看過，**只能用來確認不再重犯，不能拿來宣稱方法或模型變準**。

---

## 2. 三種核心檔案與格式契約

Schema 定義位於 `research/relay/schema/quiz-*.schema.json`（均設 `additionalProperties: false`）：

1. **題目檔 `relay-quiz-question/v1`**（[quiz-question-v1.schema.json](../schema/quiz-question-v1.schema.json)）
   - 頂層僅允許 `schema`、`key_id`、`cutoff`、`questions`。
   - 每題**嚴格只允許四個欄位**：`case_id`、`stock_code`、`field`、`cutoff`。**多一個欄位就整份拒收**。
   - `case_id` 必須為不透明隨機碼（`^c-[0-9a-f]{16,32}$`），程式會擋掉任何帶有 `new`、`regression`、`not_stated` 等題型字樣或遞增／可推導編號。

2. **答案檔 `relay-quiz-key/v1`**（[quiz-key-v1.schema.json](../schema/quiz-key-v1.schema.json)）
   - 含有至少 32 bytes 隨機 `salt`（64 字元以上小寫 hex）。
   - `key_id` 為整份內容（扣除 `key_id` 自身）的規範化 SHA-256，確保從公開 `key_id` 無法反推答案。
   - 每題記 `set`（`new`／`regression`）、`kind`（`stated`／`not_stated`）、`expected_status`（`supports`／`weakens`／`unknown`）、`expected_page_groups`（多組等價答案，每組可含多頁 `{original_sha256, page_number}`）、`source_type` 與 `retrieval_status`（`in_corpus`／`source_not_on_hand`）。
   - 非簡報來源（如新聞稿、重大訊息、非簡報 PDF）必須標為 `source_not_on_hand`，於檢索漏找分母中排除（標「原件不在手上」）。

3. **作答檔 `relay-quiz-answer/v1`**（[quiz-answer-v1.schema.json](../schema/quiz-answer-v1.schema.json)）
   - 頂層記 `key_id`、`cutoff`、`model`（`name`、`version`）、`prompt_version`、`index_sha256`、`answers`。
   - 每題作答記 `case_id`、`status`（`supports`／`weakens`／`unknown`）、`citations`（含 `original_sha256`、`page_number`、`quote_check: {ok, code}`）、`search_output_sha256`，以及可選 `fallback_reason: "image_ocr_disagreement"`。

4. **檢索輸入 `relay-search/v1`**
   - 不直接 import `search.py`，只讀取 `relay-search/v1` JSON（支援 `relay-quiz-search-bundle/v1` 單檔或 `<case_id>.json` 資料夾）。
   - 若 `relay-search/v1` 結果列未內嵌 `original_sha256`，可另傳 `--doc-manifest` 對照 `doc_id -> original_sha256`。
   - 程式會核對 `index_sha256`、逐題 `search_output_sha256`、查詢條件與截止日（不可含 `doc_date > cutoff` 之文件）。

5. **外部及格線檔 `relay-quiz-thresholds/v1`**（[quiz-thresholds-v1.schema.json](../schema/quiz-thresholds-v1.schema.json)）
   - **及格線不寫死於程式內。** 僅由本人制定後以 `--thresholds` 傳入。
   - 未傳入 `--thresholds` 時，摘要輸出 `thresholds: "not_set"`、`threshold_verdict: "not_set"`，絕不印出「通過」或 `pass`，且結束碼為 `4`（不為 `0`）。

---

## 3. 計分規則與樣本數門檻

| 指標 | 計算對象與定義 |
| --- | --- |
| 檢索漏找 (`retrieval_miss`) | `stated` 且 `retrieval_status == "in_corpus"` 的題目中，任一組等價正確頁（同 `original_sha256` 與 `page_number`）未全部出現在檢索前 `k` 頁的件數。`source_not_on_hand` 另計於 `excluded_source_not_on_hand`，不進分母。 |
| 作答漏找 (`answer_miss`) | 扣除 `image_ocr_disagreement` 退回題後，`stated` 題目中寫「未知」（`unknown`）、漏交或未引到任何一組核對通過（`quote_check.ok == true`）之正確頁的件數。 |
| 硬答 (`forced_answer`) | `not_stated` 題目中，漏交或未寫「未知」（`status != "unknown"`）的件數。 |
| 引文逐字 (`verbatim_fail`) | 所有已交作答之引用中，`quote_check.ok == false` 的筆數。 |
| 圖片頁退回 (`image_ocr_fallback`) | 因兩台圖片辨識不一致而退為「未知」（`fallback_reason == "image_ocr_disagreement"`）的件數；另列件數，不計入作答漏找分母。 |

額外固定規則：
- **不合成總分**（`composite_score: null`），**`new` 與 `regression` 永遠分開列**（`sets_combined: false`）。
- 每個指標均輸出「幾題中幾題」（`ratio_text`）。
- **樣本數分級：**
  - 分母 `0`：`sample_tier = "zero"`，`rate = null`。
  - `< 10`：`sample_tier = "count_only"`，**只列件數**（`rate = null`）。
  - `10–29`：`sample_tier = "descriptive_only"`，標「只能描述（10–29 題，不可用於方法比較）」。
  - `>= 30`：`sample_tier = "comparable"`，方可用於 `compare` 同題比較。
- **漏交／重複交／不明 `case_id`：** 漏交算錯並另列件數（`missing_submissions`）；重複 `case_id` 或不明 `case_id` 直接整份拒收（exit 2）。

---

## 4. 輸出安全與私有資料夾檢查

- **摘要（stdout / `--summary-out`）：** 只含件數與門檻檢查狀態，**絕不含 `case_id`、公司代號、原件 SHA-256、頁碼或答案內容**。所有錯誤輸出亦絕不印出答案或 `case_id`。
- **明細（`--private-dir`）：** 含逐題答案與判定明細，原子寫入並強制設定檔案權限 `0600`。若 `--private-dir` 位在 Git 庫（含 worktree `.git` 檔）內、為符號連結（或其祖先有非系統符號連結）、或既有目錄對同群組／其他人開放權限（`& 0o077 != 0`），**一律拒收**。

---

## 5. 指令與結束碼

```bash
# 從答案檔匯出打散順序的題目檔
python3 research/relay/score_quiz.py export-questions --key /path/to/key.json --out /path/to/questions.json

# 驗格式與指紋
python3 research/relay/score_quiz.py validate --key /path/to/key.json --questions /path/to/questions.json --answers /path/to/answers.json

# 計分（未給 --thresholds 時回傳 exit 4 且印 thresholds: "not_set"）
python3 research/relay/score_quiz.py score --key /path/to/key.json --questions /path/to/questions.json --answers /path/to/answers.json --search /path/to/search-bundle.json --top-k 5 --private-dir /secure/outside-git/quiz-details

# 同題 >= 30 題方法比較
python3 research/relay/score_quiz.py compare --key /path/to/key.json --baseline-answers /path/to/a.json --candidate-answers /path/to/b.json
```

結束碼：`0` 成功（`score` 僅在已提供 `--thresholds` 且全部通過時回 `0`）；`2` 輸入拒收／驗證失敗／安全檢查不通過；`4` 未設定及格線（`thresholds: "not_set"`）；`5` 及格線未通過或樣本數不足（`compare` 無任一組達 30 題亦回 `5`）。
