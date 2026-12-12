# 官方財報取數、「財」因子與已公布季 EPS（RAG 第 4c 項）

本模組將 RS-32 一次性財報抽取腳本改寫為可重複執行的決定性程式，僅使用 Python 標準函式庫與既有的 `research/relay/relaylib` 共用工具，**不呼叫 AI、不連外網、不寫入或修改任何既有判斷包**。

- 核心程式：[financials.py](../relaylib/financials.py)
- 獨立指令入口：[extract_financials.py](../extract_financials.py)
- 測試套件：[test_financials.py](../tests/test_financials.py)

---

## 1. 輸入契約與編碼驗證

### 1.1 收據與 HTML 輸入
每次抽取需同時傳入官方財報 HTML 原始位元組（或路徑）與收據物件（支援單一列物件或 `fetch_originals.py` 產出的 `relay-fetch/v1` 整份收據，後者以原始位元組 SHA-256 對應 `rows` 內之唯一紀錄）：
- `url`：必須為 MOPS 網域（`mopsov.twse.com.tw` 或 `mops.twse.com.tw`）的 `https://` 網址（非數字或異常埠號回 `financial_url_invalid`）；若為 `t164sb01` 端點，必含 `CO_ID`、`SYEAR`、`SSEASON`、`REPORT_ID=C` 查詢參數並與呼叫端指定的公司代號、年份、季度及合併報告代碼一致。
- `sha256`：必須與傳入 HTML 原始位元組的 SHA-256 完全相符；傳入 `relay-fetch/v1` 整份收據時，找不到對應列回 `financial_receipt_row_not_found`，多列內容不一致回 `financial_receipt_ambiguous_rows`，對應列為抓取失敗列回 `financial_receipt_row_failed`，不支援的收據版次回 `financial_receipt_schema_unsupported`。
- `captured_at`（或 `capturedAt`）：必須為帶時區的 ISO 8601 時間字串。
- `company_code`：必須為無前後空白的合法台股公司代號，含空白或缺漏一律以 `financial_invalid_company_code` 拒收。

### 1.2 實際編碼判斷與驗證
MOPS 官方 HTML 檔頭常同時宣告 `<META ... charset=big5>` 與 `<?xml version="1.0" encoding="UTF-8"?>`，實際位元組卻可能包含 CP950 延伸字元（例如 3231 2026Q3 樣本中的「碁」`0xf9 0xd6`，嚴格 `utf-8` 與 `big5` 皆會解碼失敗，只有 `cp950`／`big5hkscs` 能完整還原）。

`decode_html_bytes` 不輕信檔頭宣告：
1. 拒絕 NUL 位元組、UTF-16/UTF-32 BOM 與非法控制字元。
2. 先測試 `utf-8`（含 BOM 時僅測 `utf-8-sig`）；Big5 家族內部依 `cp950`／`big5`／`big5hkscs` 擇優代表（純 Big5 與 CP950 完全同字時標 `big5`，含 `～`/`•`/`碁` 等延伸字時標 `cp950`，其餘才退回 `big5hkscs`），避免家族內部因單一標點碼位差異產生誤報歧義。
3. 驗證每個候選結果不含置換字元 `\ufffd`、含有效 HTML/iXBRL 結構或「檔案不存在」字樣，且非 ASCII 字元達合理中文／符號比例。
4. 只有跨編碼家族（如 UTF-8 與 CP950）解出不同字串時，才以 MOPS 財報中文關鍵詞消歧；判不出來一律以 `financial_encoding_unrecognized` 或 `financial_encoding_ambiguous` 拒收。
5. 同時輸出 `raw_sha256`、`decoded_utf8_sha256` 與去除 `<script>`／`<style>` 及標籤後的 `visible_text_sha256`，並標明 `encoding_mismatch`。

---

## 2. 單季取數與口徑防呆

1. **公司、期別、合併範圍核對**：核對 `<title>`（`<代號> <期別> Financial report`）、內文合併標題（`<期別> Consolidated Financial Report`，拒收個別／個體財報）與 XBRL `xbrli:identifier`。
2. **「檔案不存在」頁**：若頁面短小且含 `檔案不存在`（無 XBRL context），回傳 `status: "file_not_found"`（`檔案不存在頁不代表未公告`），不當成 0 分。
3. **只取單季 `context`、不准累計相減**：
   - `parse_period` 支援任意 `YYYYQ[1-4]`（不寫死 2026Q2／Q3）。
   - 只接受實體為指定公司、無 `segment`／`scenario`／`dimension`、起訖日完全吻合單季起迄日的 `xbrli:context`。
   - **沒有單季欄時**（例如 Q4 年報只有全年 `YYYY-01-01..YYYY-12-31` 或僅有累計欄），回傳 `status: "no_single_quarter_data"`（`無單季數字`），**嚴禁以累計相減湊單季**。
4. **抽取欄位**：
   - 一般公司（`general`）：營業利益（`operating_profit`）、營收（`revenue`）、基本 EPS（`basic_eps`）、歸屬母公司淨利（`net_profit_parent`），並以 `Fraction` 精算單季營業利益率（`operating_margin`）。
   - 金控（`financial_holding`）：淨收益（`net_revenue`）、本期淨利（`net_profit`）、基本 EPS（`basic_eps`）、歸屬母公司淨利（`net_profit_parent`）。
5. **十進位精確計算與完整追溯**：
   - 全程使用 `Decimal` 與 `Fraction`，明確拒絕 `float`。
   - 嚴格核對 `format="ixt:numdotdecimal"`、`unitRef` 實際單位定義（台幣金額或台幣／股）、`sign`（僅允許空字串或 `-`，`-0` 正規化為 `0`）、千分號格式與 `scale` 倍數。
   - 每個數字必附：`raw_field_name`、`period`、`period_start`、`period_end`、`basis`（`consolidated_single_quarter`）、`unit`、`raw_unit_label`（仟元／元／元/股）、`locator`（含 tag selector 與行列位置）與 `source` 指紋。

---

## 3. 照規則檔計算「財」因子

`evaluate_financial_factor` 直接讀取規則檔（如 `rubric.json`）的 `financialFactor.periods`（`from`、`to`）與 `levels`：
- **一般公司**：比較 `to` 期與 `from` 期單季同口徑 `operating_profit`（嚴格依規則 `to_val > from_val` 為 `1`，否則 `0`）。
- **金控公司**：比較單季同口徑 `net_revenue` 與 `net_profit`，兩者皆嚴格大於前期（`to > from`）才建議 `1`，僅一項增加或兩者未增加建議 `0`（標記 `outcome: "partial_increase"` 等）。
- **邊界情形**：
  - 兩季剛好相等：`suggested_level: 0`（`outcome: "unchanged"`）。
  - 虧轉盈：`suggested_level: 1`（`outcome: "loss_to_profit"`）。
  - 虧損縮小（仍為負數）：`suggested_level: 1`（`outcome: "loss_narrowed"`，並於比較列標記 `still_negative: true`）。
- **未知情形（一律回 `status: "unknown"`、`suggested_level: null`，不給 `0`）**：
  - 缺任一期資料（`missing_period_data`）、檔案不存在（`file_not_found`）、無單季數字（`no_single_quarter_data`）、缺必要指標（`missing_required_metric`）、同公司同期重編衝突（`restated_conflict`）、版本或狀態衝突（`report_conflict`）、報告或指標身分不符（`report_identity_mismatch`、`metric_identity_mismatch`）、數值格式無效（`invalid_metric_value`）、單份抽取失敗（`extraction_error`）、口徑／幣別不一致（`incomparable_basis`／`currency_or_unit_mismatch`）。
  - 規則檔未定義、句型／期別與 `financialFactor.periods` 不符或含未知欄位（`rubric_incomplete`、`rubric_periods_unsupported`、`rubric_category_rule_missing`、`rubric_rule_unsupported`、`rubric_level_undefined`、`unsupported_company_type`），不自行補規則。

---

## 4. 已公布季 EPS

`compute_published_eps` 分開列出兩個口徑，且所有輸入（含單份／彙整之無數值／重編物件及 `basic_eps`／`net_profit_parent` 指標）之 `company_code`、`period`、`basis` 皆必填：
1. `reported_basic_eps`：照錄官方財報公告的基本 EPS（`Decimal` 原值、單位、定位與原件指紋）。
2. `computed_eps`：若呼叫端提供 `share_count`（拒絕 `float`、須正數）與必填 `share_source`，精算 `歸屬母公司淨利 ÷ 股數`（保留 `exact_fraction`、`value_4dp`、`value_2dp` 與 `share_source`）。
3. `difference`：只照實列出數值差（`exact_fraction`、`computed_minus_reported_4dp`、`computed_minus_reported_2dp`、`matches_at_2dp`），**不寫原因推測**。
4. `summarize_published_eps_quarters`：彙整多季時每筆皆須有明確 `period`，預設不輸出合計；即使指定 `include_sum=True`，合計物件必帶完整 `periods` 清單，絕不輸出沒有期間的四季合計。

---

## 5. 重編處理（`restated`）

`consolidate_reports` 依 `(company_code, period)` 彙整多份已抽取財報：
- 若多份原件單季數字完全一致（以 `Decimal` 比較，例如僅編碼、擷取時間或 `2.5` vs `2.50` 寫法不同），合併為 `status: "ok"`、`restated: false`。
- 若同公司同期出現兩份以上**數值不同**的財報，**兩份皆保留**於 `versions`，標記 `status: "restated"`、`restated: true`、`selected: null` 與 `differing_metrics`，**絕不自動挑選任一版**；「財」因子與 EPS 也會保留衝突狀態並回傳 `unknown`／待核。
- 若同公司同期混雜有單季欄與無單季欄／缺欄位版本（`partial`），或混雜無單季欄（`no_single_quarter_data`）與壞檔（`extraction_error`），兩筆紀錄皆保留於 `versions` 並標記 `status: "report_conflict"`，不誤標為 `restated` 也不遺漏壞檔紀錄。

---

## 6. CLI 用法、Manifest 格式與 RS-32 回歸結果

- `extract`：預設嚴格模式，缺任一必要欄位即 exit `2`；加上 `--allow-partial` 可保留已抽取欄位並標 `status: "partial"`。`--receipt` 同時接受單一列收據 JSON 或 `relay-fetch/v1` 整份收據 JSON。
- `evaluate`：`--manifest` 傳入 `{"reports": [{"html_path", "receipt", "company_code", "period", "company_type"}], "share_counts": {"<code[:period]>": {"share_count", "share_source"}}}`；單一公司資料壞掉（缺 `receipt`、網址埠號非數字、代號前後空白、`partial`／`extraction_error`）僅使該筆或該公司記成失敗並回傳 `unknown`，不會中斷其餘公司。全數無 `extraction_error` 時 exit `0`，若任一公司或紀錄出現 `extraction_error`（含無法歸入公司時段之 `entry_errors`）時 exit `3`；`share_counts` 鍵名或欄位無效、manifest 格式錯誤等致命錯誤會直接拒收（exit `2`）。

```bash
# 1. 抽取單份官方財報 HTML（可選填計算季 EPS）
python3 research/relay/extract_financials.py extract \
  --html /path/to/report.html \
  --code 3231 --period 2026Q3 --company-type general \
  --receipt /path/to/receipt.json \
  --shares 3200000000 --share-source "caller:model"

# 2. 批次整合多份財報（偵測 restated）、依規則檔算「財」與已公布季 EPS
python3 research/relay/extract_financials.py evaluate \
  --manifest /path/to/manifest.json \
  --rubric research/docs/imap/2027-renewal/rs32/bytes/2026-11-16-financial-pass1/rubric.json

# 3. 執行 RS-32 19 家回歸＋3231 Q3 樣本重算（須附真實收據，比對不符時 exit 非零）
python3 research/relay/extract_financials.py regress-rs32 \
  --sample-html /Volumes/JCV-Projects/tools/briefs/jcv-self-media-RAG-4-samples-20261212/3231-2026Q3-t164sb01.html \
  --sample-url "https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3231&SYEAR=2026&SSEASON=3&REPORT_ID=C" \
  --sample-sha256 "410b9a0031d85f1c1b61d9e80556e9ca9095538b682b7519e0d7ac4ba61d1730" \
  --sample-captured-at "2026-12-11T23:33:00+08:00"
```

RS-32 回歸核對摘要：
- 19 家可比公司「財」重算與 `rs32/README.md` 完全一致：`6781`（AES-KY）、`6446`（藥華藥）、`3491`（昇達科）為 `0`，其餘 16 家為 `1`；`2883`（凱基金）與 `2882`（國泰金）Q3 皆為 `檔案不存在` 故維持 `unknown`。
- `3231` 2026Q3 樣本原件以 `cp950` 成功解碼，重算營業利益 `48671931000` 元、營收 `1149090429000` 元、營益率 `4.24%`（精確分數 `1622397700/383030143`）、基本 EPS `5.74` 元與 RS-32 紀錄完全一致，並補抽 `net_profit_parent` `18401661000` 元；樣本原始檔（`cp950`）與 RS-32 收據之瀏覽器渲染 HTML（UTF-8）SHA-256 指紋不同，已於輸出欄位明確比對列出。其餘公司／期別因原件不在手上，均標記為「未重算」。
