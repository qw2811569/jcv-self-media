# 事前預測登記格式

研究分類沿用 `research/PLAYBOOK.md` 的 claim ledger。只有要宣稱**機率**的二元預測才另開登記原稿。原稿放在 self-media repo 的 `research/forecasts/registry/<YYYY-MM-DD>-<slug>.jsonl`，每行一題，**必須在 `recorded_at` 當天（Asia/Taipei）提交 Git，並在同一天進入 main**。檔名日期與 `recorded_at` 相同。下列數字純屬格式示意，不是實際預測，也不可提交當作樣本：

```json
{"id":"example-001","entity_id":"0000","forecaster":"human-rubric-v1","rubric_version":"v1","question":"2027-06-30 前新業務營收占比是否過半？","decision_as_of":"2026-09-27","recorded_at":"2026-09-27","event_end":"2027-06-30","probability":0.65,"baseline_probability":null,"evidence_ref":"official://example-report#p4"}
```

- `id` 在全部登記檔唯一。`question` 須明定可判 0／1 的事件和門檻；最後一個完整日期必須等於 `event_end`。`event_end` 是事件截止日，不是結果公開日。登記時題目尚未揭曉；這項語意需要獨立覆核。
- `decision_as_of` 是證據截止日，`recorded_at` 是登記當天；三者按 `decision_as_of <= recorded_at < event_end` 排序，日期皆為完整 `YYYY-MM-DD`。來源公開日不得晚於 `decision_as_of`。
- `probability` 是事前判定題目成立的機率，範圍 0–1。`baseline_probability` 可填同時點預先固定的**另一條**簡單規則機率；預測本身就是該規則、或沒有不同基準時填 `null`，不可用事後樣本率回填。
- `forecaster` 與 `rubric_version` 標記預測者及判準版本；`entity_id` 用於揭露同股或相關事件的相依性。`evidence_ref` 需能追溯原件。
- **原稿不得含結果欄位**：`outcome`、`outcome_at`、`outcome_ref`、事後報酬或評分。結果揭曉後只能另存結果檔，不能回寫原稿；評估器日後只從原稿的 Git commit 讀取凍結欄位。
- 登記列**只增不改，也不可刪**。每個 `id` 以它首次加入的 Git commit 為準；想更新看法就另開新 `id`、新 `recorded_at`。事後主觀撤回或猜錯仍應留在已登記預測母體並依預定口徑計分，不能稱作登記失效而剔除。客觀無法判定的題目另列原因及數量，不能悄悄消失。
- 預測 PR 從 `origin/main` 的**專用分支**建立，完成當日驗證、提交、推送、開 PR，並依[合併流程](../../../../MERGING.md)跑 `gh pr update-branch <N>`、重驗同一 head SHA 上的 `test` 和 `forecast-registry` 都是 `success`，再用 `gh pr merge <N> --squash --match-head-commit <head sha>` **同日合併進 main**。一律用 squash；不能把分支上的舊 commit 日期當作 main 已封存，也不能直接推 main。無法當日合併時，先在**同一支 PR** 追加作廢列並重跑 CI，才合併；不可沿用前一日的綠燈。作廢清單 `research/forecasts/voided.jsonl` 的欄位為 `path`、`reason`（固定 `late`）、`voided_at`，只准增加新列；因未按時封存的作廢筆數不進校準樣本，但須連同後來結果另列於稽核母體。必要時另開當日新 `id` 和新原稿，且事件尚未揭曉。
- 合併後 `git fetch origin main`，跑 `check_registry_commits.py`：核對首次 commit 和 main 首次收錄的台北日期、main 收錄 commit 的 GitHub committer、原稿格式、同 id 跨檔衝突、可見歷史裡的同一路徑跨分支內容衝突，以及任何後續修改或刪除。再跑 `git diff --exit-code <登記 commit> origin/main -- research/forecasts/registry/<檔名>.jsonl`，確認這次原稿沒有被同名分支合併時吞掉；若有差異，不得報出機率，須另開唯一檔名重新登記。**計入校準樣本還必須確認登記 PR 的 GitHub `baseRefName == main`、`mergeCommit.oid` 等於該檔在 main 首次加入的 commit SHA、`mergedAt` 換算台北日期等於 `recorded_at`，並等 main push 的 `Forecast registry on main` 檢查成功**；缺 PR、先併到其他分支、晚合併或只有 Git commit 日期相符都不算。可用 `gh pr view <號碼> --json baseRefName,mergeCommit,mergedAt` 讀 PR，並以 `git log --first-parent --reverse --diff-filter=A --format=%H origin/main -- <登記檔路徑>` 取首次加入 SHA。GitHub 可在登記日先產生 PR 暫時合併 commit，日後才被直接推上 main；純 Git 歷史分辨不出實際進 main 的日期。保留 PR 連結與 GitHub 合併／Actions 的伺服器端時間見證；committer 名稱、本機 Git 日期及歷史都可被偽造／force-push，此 repo 目前不能啟用 branch protection。已關閉但未合併的預測 PR 也應列入外部審計母體。沒有伺服器端見證的舊案不可補登成事前預測。

對尚無二元結果的產業研究，保留現有 corpus 的分類、狀態與來源；不要為跑校準而捏造問題或機率。「轉 20／10／0」是證據成熟度，不是未來漲幅機率。
