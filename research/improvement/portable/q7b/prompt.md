請依附上的共同可攜包 `knowledge.md` 中的 `START-HERE.md`、`methods/industry-map.md`、`output-template.md` 及 `attachment.md`，整理 Q7-B 三檔 115 年度財務報告的逐股期限。開實際官方原件，逐股核市場、發行人及業別，再查實收資本額門檻、期別、個別例外及假日處理。搜尋只用來找官方原件，可用 `law.moj.gov.tw`、`twse.com.tw`、`tpex.org.tw` 及這些主機的官方子網域。搜尋摘要只供定位，讀不到正文就記 `unavailable`。如使用程式取已找到的公開原件，限官方 HTTPS 來源，無須登入。不要使用新聞媒體、投資網站或使用者本機其他資料。

請回一個 `feedback.json` JSON 物件，使用資料包 `output-template.md` 的欄位。頂層 `source_commit_sha` 抄包內完整來源版本，`package.id`、`package.version`、`method_versions` 照附件，`platform`、`exported_at`、`package.sha256` 填 `unknown`。`model_display`、`data_as_of` 等不知道就填 `unknown`。本輪 `export_id` 和 `run_id` 都要含自動重跑附註提供的識別碼。

`items` 恰好十二筆，每股對四欄各一筆。每筆 `id` 與 `claim_or_lesson_id` 都用 `Q7B-<code>-<欄位名>`，其中欄位名只許 `companyCategory`、`exception`、`officialRuleRef`、`statutoryDeadlineDate`。`domain` 填 `imap-engineering`，`kind` 填 `new_information`，`status` 填 `candidate`，`export_class` 填 `approved-public-or-redacted`，`requires_dev_recheck` 為 true。

每筆 `observation` 第一行只寫 `value: <該欄的值>`。空值寫 `value: null`，其餘內容另起行。`officialRuleRef` 的值用條項款文字，URL 另放 `sources`。說明中記原件讀出的公司、市場、資本額時點或法規，以及能重算的運算、假日判斷。期末股本、個別展延或假日適用無法確認，候選欄留 `null`、附條件的日期另列在說明即可。`missing_evidence` 指明原件與重查條件。對未確認目的期末的現況類別，明標觀測時點。每筆 `sources` 的每個引文填可直接開啟的官方 HTTPS URL、條項款或定位與實際取得時間（ISO 8601 含時區）。工具未提供精確擷取時刻、原件 bytes 或可信 SHA-256 時，相應值填 `unknown`。已知刊登日、資料期別照原件寫，未知寫 `unknown`，不要把今日時間當發布日。

這份工作單的 `exception` 與 `statutoryDeadlineDate` 都保持 `null`。在 `missing_evidence` 記主管機關或證交所對經查核年度財報門檻基準日的直接依據、對應時點股本及其他缺件。把兩支試算寫在說明。

`action_evidence` 簡列讀到的附件段落、實際網頁工具與未做的驗證。`proposed_action` 只寫給 P4 的候選。交件前核對缺件、來源和期別。不要寫 P4 檔、不自行簽核、不發布。回答只輸出可解析的一個 JSON 物件，無其他段落或程式碼區塊。
