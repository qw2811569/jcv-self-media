---
method_id: offline-primary-source-comparison
method_version: 0.1.0-rs14-candidate
status: candidate
domain: research/source-extraction
purpose: 以固定原件、護欄與獨立評分檢查候選取證動作
applies_when: 題目與原件已獲准、資料角色分離、工具入口與剩餘預算已驗
not_applicable: 原件不可讀、無法隔離暗題或歷史答案、僅有摘要、已觸發本輪停止裁定
inputs: [獲准原件與結構目錄, 固定必答問題, 核准現行護欄, 候選方法, 截至日與資料指紋]
roles: [材料保管者, 方法作者, 做題者, 獨立評分者, 跨模型複審者, 核准者]
preconditions: [角色可見材料明列, 相同共同原件, 原件指紋相符, 工具正負件通過, 次數與預算已凍結]
required_tools: [可讀獲准原文與原圖的工具, 可留完整讀取軌跡及輸出的工具]
steps:
  - 保管者固定題目、原件、現行護欄、次數、預算與暗題，分開材料
  - 做題者先讀輸入清單與結構目錄，按必答問題定位所需原文及原圖
  - 記公司、法律實體、文件版本、期間、單位、欄列與正負號，分開目視、計算與推論
  - 按每個必答項保留已答、有理由未知、未做或阻塞，附來源定位與必要算式
  - 候選作者只改動作，不改判準、不帶正確值，與現行護欄重疊者標 preexisting
  - 全部比較輸出與組合方法先凍結，再匿名交未寫變體者回原件評分
  - 依事前門檻判定，缺證或執行失格就停止，保持候選狀態並交核准者
checks: [共同輸入相同, 欄列期間單位一致, 原件實際讀到, 必答覆蓋未降低, 沒有新增嚴重錯誤, 所有成本及失敗入帳]
required_outputs: [回答, 逐條主張與來源定位, 已答及未知及未做清單, 完整軌跡, 版本與指紋, 成本及人工介入, 停止或交回原因]
example_input: 甲公司同一份公開原件；題目要求抽指定期間的項目甲；附原文目錄
example_output: 項目甲＝原件該格或有理由未知；定位＝文件／章節／原始行號／欄列；類型＝目視或計算或推論；未做項另列
stop_when: 原件或圖不可讀、口徑衝突無法解、答案污染、權限不明、工具啟動失敗、次數或預算上限觸發
environment_boundary: 本卡只供文字閱讀；原件權限、工具隔離、暗題封存、匿名化及獨立評分須由執行環境另證
validation_result: BLOCKED
approval_ref: RS-14 brief 只核准最後一次實驗與這條執行面注意事項，未核准研究方法晉級
revalidate_on: 每次實驗前核工具入口、包與護欄版本；平台或模型設定變動須重驗
source_ref:
  repo: qw2811569/jcv-self-media
  commit_sha: 393c4ae86420ead8815e28ec6ebed48ed6fdee5e
  path: research/docs/harness-evolution/final-design.md
  locator: 第4.2至4.3節；原預算及 executor 裁定以 RS-13 收據與 RS-14 brief 覆蓋
format_ref:
  commit_sha: c8cadf5e664e3c4e4c0a9e44ff29af535b4735a6
  path: research/docs/harness-evolution/portable-design.md
  locator: 第3.2節
evidence_ref:
  - commit_sha: 393c4ae86420ead8815e28ec6ebed48ed6fdee5e
    path: research/experiments/2026-11-harness-r1/rs13/failure-receipt.json
    locator: financial_fulltext_read_incomplete_after_last_authorized_dry_run
  - path: ../readbacks/dry-run.json
    locator: 本輪目錄及三個指定段缺漏行數為零；本輪最終 Git 版本由包外 proof 記錄
  - path: ../failure-receipt.json
    locator: 作者 shell 啟動失敗，未完成四臂
---

本卡是既有流程的候選閱讀版，**沒有方法勝出、轉移、正式採用或長期改善證據**。RS-14 沒有產生 H1／H2／Hc 方法；上述動作不是新候選的效果宣稱。

執行面注意事項只有一條：**大檔先按原章節無損切段，附檔名、原始行號與標題的目錄，做題者先讀目錄、再按需要讀段。** 來源是 **RS-13 實測**：原全文 11,101 行只讀到 5,600 行，之後碰到單次 token 與剩餘上下文限制。切段不得改寫數字、刪掉難讀段或把目錄當已讀內容；每段須在工具單次上限內，串接 bytes 與原全文相同，原圖保留。

RS-14 的無計分 dry-run 已讀到兩份原 PDF、目錄及三個事前指定段；它只支持這條材料入口可用，不能保證所有研究所需段都足夠，更不能證方法較好。工具不支援目錄／原圖、單行仍超限或必要段無法讀到時，交回保管者，不自行摘要代替原件。這條注意事項不修改來源准入、研究判準、必答覆蓋或獨立審查要求。
