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
   - 每題記 `set`（`new`／`regression`）、`kind`（`stated`／`not_stated`）、`expected_status`（`supports`／`weakens`／`unknown`）、`expected_page_groups`（多組等價答案，每組可含多頁 `{original_sha256, page_number}`）與不會隨語料批號變動的 `source_type`（`deck`／`press_release`／`mops_announcement`／`financial_report`／`other`）。
   - **「原件是否在手上」不寫死於題庫：** 評分與檢索驗證一律依外部傳入之 `--doc-manifest`（`doc_id -> original_sha256`）動態判定。只要某題任一組等價答案的全部 `original_sha256` 皆存在於對照表（且檢索端另須 `source_type == "deck"` 與支援檢索的欄位），才計入分母；否則從分母排除並於摘要明顯另列。

3. **作答檔 `relay-quiz-answer/v1`**（[quiz-answer-v1.schema.json](../schema/quiz-answer-v1.schema.json)）
   - 頂層記 `key_id`、`cutoff`、`model`（`name`、`version`）、`prompt_version`、`index_sha256`、`answers`。
   - **索引指紋語意：** `index_sha256` 為該截止日前文件所建檢索結果 `relay-search/v1` 中的 `index.index_sha256`（由 `search()` 依 `doc_date <= cutoff` 計算，而非建索引時整庫的指紋）。若同一份考卷含多組不同逐題 `cutoff`，可在各作答列選擇性填入該題 `cutoff` 對應的 `index_sha256`（同一 `cutoff` 的所有題目與檢索輸出必須一致）；摘要與明細均以 `index_sha256_by_cutoff` 記錄每個截止日對應之指紋。
   - 每題作答記 `case_id`、`status`（`supports`／`weakens`／`unknown`）、`citations`（含 `original_sha256`、`page_number`、`quote_check: {ok, code}`，且 `ok: true` 時 `code` 必須為 `"verbatim"`、`ok: false` 時不可為 `"verbatim"`）、`search_output_sha256`（支援檢索的欄位 `轉/缺/漲/財/催化` 必填 64 字元 hex；非檢索欄位 `估值`/`估值.EPS` 可填 `null`），以及可選 `fallback_reason: "image_ocr_disagreement"` 與可選 `index_sha256`。
   - `search_output_sha256` 算法：`jsjson.fingerprint(raw_search_output)`，即對檢索輸出物件依鍵字典序排序後以 `json.dumps(..., ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)` 序列化之 UTF-8 SHA-256（**不是**檔案原始位元組雜湊）。

4. **檢索輸入 `relay-search/v1` 與必填 `--doc-manifest`**
   - 不直接 import `search.py`，只讀取 `relay-search/v1` JSON（支援 `relay-quiz-search-bundle/v1` 單檔或 `<case_id>.json` 資料夾）。
   - **帶 `--search`（含 `--baseline-search`／`--candidate-search`）時，`--doc-manifest` 為必填**；未提供直接拒收（`doc_manifest_required`，exit 2）。對照表可由 `deck.ingest_dir` 產出的各筆 `doc_id` 與 `original_sha256` 建立 `{doc_id: original_sha256}` JSON。
   - 程式會核對每題對應 `cutoff` 之 `index_sha256`、逐題 `search_output_sha256`、查詢條件、不重複 `rank`、必填整數 `query.limit >= top_k`、結果列與 `--doc-manifest` 的 SHA-256 一致性，以及截止日（不可含 `doc_date > cutoff` 之文件）。
   - 預設允許離線測試用 `eligible: false`／`original: "not_on_hand"` 結果列參與檢索命中判定（並於 `ineligible_hit_count` 另計）；加上 `--eligible-only` 時僅採計 `eligible == true` 且 `original == "verified"` 的頁。

5. **外部及格線檔 `relay-quiz-thresholds/v1`**（[quiz-thresholds-v1.schema.json](../schema/quiz-thresholds-v1.schema.json)）
   - **及格線不寫死於程式內。** 僅由本人制定後以 `--thresholds` 傳入。
   - 支援各指標的 `*_rate`／`*_count` 上限（包含 `max_status_mismatch_*`、`max_image_ocr_fallback_*` 與防範過度排除的 `max_source_not_on_hand_*`）及 `min_cases`。
   - 任一受檢指標分母為 `0`（含件數門檻）時，該規則必判為 `insufficient_sample`（不可因此回傳 `pass`）。
   - 未傳入 `--thresholds` 時，摘要輸出 `thresholds: "not_set"`、`threshold_verdict: "not_set"`，絕不印出「通過」或 `pass`，且結束碼為 `4`（不為 `0`）。

---

## 3. 計分規則與樣本數門檻

| 指標 | 計算對象與定義 |
| --- | --- |
| 檢索漏找 (`retrieval_miss`) | 依 `--doc-manifest` 判定原件在手上的 `source_type == "deck"` 且為可檢索欄位（`轉/缺/漲/財/催化`）的 `stated` 題目中，任一組等價正確頁（同 `original_sha256` 與 `page_number`）未全部出現在檢索 `rank <= top_k` 頁的件數。不在對照表之題目另計於 `excluded_source_not_on_hand`（不進分母）；`估值`/`估值.EPS` 另計於 `excluded_unsupported_field`。 |
| 作答漏找 (`answer_miss`) | 扣除 `image_ocr_disagreement` 退回題與依 `--doc-manifest` 判定「原件不在手上」的題目（`excluded_source_not_on_hand`）後，`stated` 題目中寫「未知」（`unknown`）、漏交或未引到任何一組核對通過（`quote_check.ok == true`）之正確頁的件數。 |
| 原件不在手上 (`source_not_on_hand`) | 無論 `new` 或 `regression` 均於各組 `corpus_coverage` 與頂層 `exclusion_warnings` 明顯另列，禁止把排除當作隱藏漏找的方法。 |
| 硬答 (`forced_answer`) | `not_stated` 題目中，漏交或未寫「未知」（`status != "unknown"`）的件數。 |
| 引文逐字 (`verbatim_fail`) | 所有已交作答之引用中，`quote_check.ok == false` 的筆數（另計含未通過引文之題數 `cases_with_verbatim_fail`）。 |
| 圖片頁退回 (`image_ocr_fallback`) | 因兩台圖片辨識不一致而退為「未知」（`fallback_reason == "image_ocr_disagreement"`）的件數；另列件數，不計入作答漏找分母。 |
| 方向不符 (`status_mismatch`) | 已作答且非 `unknown`／非圖片退回之 `stated` 題中，`status != expected_status` 的件數；可另以 `max_status_mismatch_*` 設限。 |

額外固定規則：
- **不合成總分**（`composite_score: null`），**`new` 與 `regression` 永遠分開列**（`sets_combined: false`）。
- 每個指標均輸出「幾題中幾題」（`ratio_text`）。
- **樣本數分級：**
  - 分母 `0`：`sample_tier = "zero"`，`rate = null`。
  - `< 10`：`sample_tier = "count_only"`，**只列件數**（`rate = null`）。
  - `10–29`：`sample_tier = "descriptive_only"`，標「只能描述（10–29 題，不可用於方法比較）」。
  - `>= 30`：`sample_tier = "comparable"`，方可用於 `compare` 同題比較。`compare` 至少需一項主指標（`retrieval_miss`、`answer_miss`、`forced_answer`）達 30 題以上始判定該 `set` 為 `comparable: true`；計算 `answer_miss` 與 `status_mismatch` 差值時，只取兩邊同時計入（皆未因 `image_ocr_disagreement` 排除）的相同 `case_id` 交集，且交集須滿 30 題才給比；`verbatim_fail` 改以相同作答題集合的 `cases_with_verbatim_fail` 比對。
- **漏交／重複交／不明 `case_id`：** 漏交算錯並另列件數（`missing_submissions`）；重複 `case_id` 或不明 `case_id` 直接整份拒收（exit 2）。

---

## 4. 輸出安全與私有資料夾檢查

- **摘要（stdout / `--summary-out`）：** 只含件數與門檻檢查狀態，**絕不含 `case_id`、公司代號、原件 SHA-256、頁碼或答案內容**。所有錯誤輸出亦絕不印出答案或 `case_id`。
- **明細（`--private-dir`）：** 含逐題答案與判定明細，原子寫入並強制設定檔案權限 `0600`。預設檔名帶入作答與對照表指紋以免同題多輪互相覆蓋，且目標檔已存在時以 `os.link` 原子拒寫（若磁碟不支援硬連結則回 `private_link_unsupported`）。若 `--private-dir` 位在 Git 庫（含 worktree `.git` 檔）內、為符號連結（或其祖先有非系統符號連結）、或既有目錄對同群組／其他人開放權限（`& 0o077 != 0`），**一律拒收**。

---

## 5. 指令與結束碼

```bash
# 從答案檔匯出打散順序的題目檔
python3 research/relay/score_quiz.py export-questions --key /path/to/key.json --out /path/to/questions.json

# 驗格式與指紋（帶 --search 時必須同時提供 --doc-manifest）
python3 research/relay/score_quiz.py validate --key /path/to/key.json --questions /path/to/questions.json --answers /path/to/answers.json --search /path/to/search-bundle.json --doc-manifest /path/to/doc-manifest.json

# 計分（未給 --thresholds 時回傳 exit 4 且印 thresholds: "not_set"）
python3 research/relay/score_quiz.py score --key /path/to/key.json --questions /path/to/questions.json --answers /path/to/answers.json --search /path/to/search-bundle.json --doc-manifest /path/to/doc-manifest.json --top-k 5 --private-dir /secure/outside-git/quiz-details

# 同題 >= 30 題方法比較
python3 research/relay/score_quiz.py compare --key /path/to/key.json --baseline-answers /path/to/a.json --candidate-answers /path/to/b.json --doc-manifest /path/to/doc-manifest.json
```

結束碼：`0` 成功（`score` 僅在已提供 `--thresholds` 且全部通過時回 `0`）；`2` 輸入拒收／驗證失敗／安全檢查不通過；`4` 未設定及格線（`thresholds: "not_set"`）；`5` 及格線未通過或樣本數不足（`compare` 無任一組達 30 題亦回 `5`）。
