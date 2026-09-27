# 事前預測登記格式

研究分類沿用 `research/PLAYBOOK.md` 的 claim ledger。只有要宣稱**機率**的二元預測才另開登記原稿。原稿放在 self-media repo 的 `research/forecasts/registry/<YYYY-MM-DD>-<slug>.jsonl`，每行一題，**必須在 `recorded_at` 當天（Asia/Taipei）提交 Git**。檔名日期與 `recorded_at` 相同。下列數字純屬格式示意，不是實際預測，也不可提交當作樣本：

```json
{"id":"example-001","entity_id":"0000","forecaster":"human-rubric-v1","rubric_version":"v1","question":"2027-06-30 前新業務營收占比是否過半？","decision_as_of":"2026-09-27","recorded_at":"2026-09-27","event_end":"2027-06-30","probability":0.65,"baseline_probability":null,"evidence_ref":"official://example-report#p4"}
```

- `id` 在全部登記檔唯一。`question` 須明定可判 0／1 的事件和門檻；最後一個完整日期必須等於 `event_end`。`event_end` 是事件截止日，不是結果公開日。登記時題目尚未揭曉；這項語意需要獨立覆核。
- `decision_as_of` 是證據截止日，`recorded_at` 是登記當天；三者按 `decision_as_of <= recorded_at < event_end` 排序，日期皆為完整 `YYYY-MM-DD`。來源公開日不得晚於 `decision_as_of`。
- `probability` 是事前判定題目成立的機率，範圍 0–1。`baseline_probability` 可填同時點預先固定的**另一條**簡單規則機率；預測本身就是該規則、或沒有不同基準時填 `null`，不可用事後樣本率回填。
- `forecaster` 與 `rubric_version` 標記預測者及判準版本；`entity_id` 用於揭露同股或相關事件的相依性。`evidence_ref` 需能追溯原件。
- **原稿不得含結果欄位**：`outcome`、`outcome_at`、`outcome_ref`、事後報酬或評分。結果揭曉後只能另存結果檔，不能回寫原稿；評估器日後只從原稿的 Git commit 讀取凍結欄位。
- 登記列**只增不改，也不可刪**。每個 `id` 以它首次加入的 Git commit 為準；想更新看法就另開新 `id`、新 `recorded_at`。錯誤或撤回的預測仍保留原列，在事後結果檔標為作廢與理由，不得從樣本裡消失。
- 含登記檔的 PR **只能用保留原始 commit 的 merge commit 合併**；提交登記後不得 rebase 或 squash。正常內容 PR 可照原流程。若誤用 squash／rebase，原始 commit 不在 main 歷史，該筆登記必須進入 `research/forecasts/voided.jsonl`，欄位為 `path`、`reason`、`voided_at`；作廢清單只准追加，檢查器仍守原稿只增不改，作廢筆數永遠不進校準樣本。
- 提交後跑 `check_registry_commits.py`：核對首次 commit 的台北日期、原稿格式、同 id 跨檔衝突，以及任何後續修改或刪除。保留原始 commit SHA 與 PR 連結；沒有這份見證的舊案不可補登成事前預測。本機 Git 日期與整條歷史都可被偽造或 force-push；此 repo 目前不能啟用 branch protection。對外績效須另核對 GitHub PR／Actions 的伺服器端紀錄。

對尚無二元結果的產業研究，保留現有 corpus 的分類、狀態與來源；不要為跑校準而捏造問題或機率。「轉 20／10／0」是證據成熟度，不是未來漲幅機率。
