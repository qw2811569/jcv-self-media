---
name: decision-calibration
description: 對大量新聞、法說、產業或個股做重複證據判定，或評估 Jev／Laya／RLCD、模型信心與預測勝率時使用。先留下可查判斷；只有事前封存且結果已揭曉的預測才做校準。單篇短評與一般寫稿不觸發。
---

# 可校準決策

把 Jev／Laya 的「固定選項、記錄機率、用後來結果檢驗」方法用在工作流；本 skill **不會訓練模型，也不表示已安裝或呼叫 Jev／Laya**。先做正確、可回查的判斷，再決定是否有足夠資料談機率。適合高重複量的研究分類與排序；研究原件、當日價格、估值與最終編輯仍由對應領域流程處理。

## 開始判斷

1. 先確認使用者要的輸出與既有權威流程。產業／個股研究仍按 `sector-deep-dive` 和 `research/PLAYBOOK.md`；Podcast、課堂與其他成品由各自流程整合。本 skill 只接其中需要反覆判斷的部分，不擅自更換主稿、發佈或訓練模型。
2. 在看結果之前寫清楚：**判斷問題、互斥答案、證據門檻、觀測時點、可用來源、缺證據時的答案**。能以確定規則判定的數值和日期先由程式算；模型只判斷尚需解讀的原文。避免把「轉、缺、漲、財」當互斥答案：同一事件可分別判四格，但同一證據不能被當作四種獨立原因。
3. 證據紀錄沿用 PLAYBOOK 的 claim ledger，不另立第二份權威；補上這次決策的資料截止日，確認每份來源的 `published_at` 不晚於截止日。獨立覆核爭議筆並保留異議。沒有原件或來源晚於截止日，標為 `unknown`／待查；不得用事後股價補足當時證據。
4. 將**證據成立程度、估值空間、未來報酬**分開。研究分數只是研究順序。模型自報的信心不是校準後的勝率，也不是「股票會漲 40–50%」的機率。

## 何時才算校準

只有當預測在結果揭曉前已封存、問題有可觀測的二元結果、事件窗與判分方式預先固定，且有未拿來修改判準的留出樣本時，才做機率評估。樣本應含失敗、冷門及未入選例，不只挑成功案例；同股、同集團與重疊事件窗要揭露相依性。

使用者要具體機率時，依 [事前預測登記格式](references/decision-ledger.md) 寫入機器可讀原稿。使用從 `origin/main` 建立的**專用預測分支**；從 self-media repo 根目錄執行 `python3 .claude/skills/decision-calibration/scripts/validate_forecasts.py research/forecasts/registry/<YYYY-MM-DD>-<slug>.jsonl`，於 `recorded_at` 台北日期**當天提交、推送、開 PR，並依[合併流程](../../../MERGING.md)跑 `gh pr update-branch <N>`、重驗同一 head SHA 上的 `test` 和 `forecast-registry` 都是 `success`，再用 `gh pr merge <N> --squash --match-head-commit <head sha>` 同日合併進 main**。過了午夜，先在同一支 PR 追加 `reason: "late"` 的作廢列，再合併；不能沿用昨天的綠燈直接合併。合併後 `git fetch origin main`，在完整 main 歷史執行 `python3 .claude/skills/decision-calibration/scripts/check_registry_commits.py`，並以 `git diff --exit-code <登記 commit> origin/main -- <登記檔路徑>` 確認原稿沒有被同名分支吞掉；再等 `Forecast registry on main` 的檢查成功，核對**登記 PR 的 `baseRefName == main`、`mergeCommit.oid` 等於該檔在 main 首次加入的 commit SHA、`mergedAt` 換算台北日期等於 `recorded_at`**。**只有這些條件全成立才可計入校準樣本並對話報出機率**；此前算出的機率只可寫入登記檔，不得出現在進度或受阻更正。若做不到，只給研究順序、缺少的輸入及「尚未校準」。Git 檢查器只能驗 main 歷史中的 GitHub 產生 commit 及其日期，不能單憑 Git 證明何時推進 main；隔日才合併、重寫日期或漏登的原稿要保留並記入作廢清單，不可等結果揭曉後選擇是否併入。現在不計 Brier 或宣稱有勝率：尚無可供事後驗證的事前封存樣本。

## 輸出

交付讀者能懂的結論與例外、逐筆可回查的決策紀錄，以及「已查實／仍待查／尚未校準」三種狀態。使用 Jev、Laya 或其他模型前，以**本地同一批、同一輸入、同一答案**測準確率、Brier、成本與人工覆核量；沒有勝過現行流程就不接管決策。模型變更、判準變更或市場狀態變更後重新量測。

例如「轉 20／10／0」只是產業研究的證據成熟度；2026-09-29 講座的已知漲幅教學案例可檢驗分類理由，不能拿來充當事前機率校準資料。Jev／Laya 的原始方法與比較須在需要選型時重新核對官方文件和本地評測。
