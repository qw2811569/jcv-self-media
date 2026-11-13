---
method_id: offline-source-extraction-comparison
method_version: 0.1.0-blocked
status: candidate
domain: research/source-extraction
validation_result: BLOCKED
purpose: 公平比較原件取證方法並保留失敗，不自行改研究規則
applies_when: 已有獲准原件、固定題目、可驗收的隔離與獨立保管及評分角色
not_applicable: 原件或路徑不可用、圖片不可讀、答案邊界不明、需新行情或未授權服務
source_ref:
  repo: qw2811569/jcv-self-media
  commit: c3b1ec463ea37a309ac06faffe9ae85691d1039e
  paths: [research/docs/harness-evolution/final-design.md, research/docs/harness-evolution/portable-design.md]
  sections: [final-design-4, portable-design-3]
evidence_ref: [../failure-receipt.json, ../packet-discoverability.json, ../hidden-freeze.json, ../scorecard.json, ../cost-ledger.json]
approval_ref: ../owner-rulings.json
required_tools: [可讀原件與圖片的工具, 可驗收的角色隔離, 可保留完整軌跡的輸出, 獨立保管與評分]
inputs: [固定題目, 原件白名單及指紋, 同版H0附件, 各角色可讀逐檔路徑, 凍結判準, 預算]
preconditions: [原件實際位元組相符, 實際角色能定位並開啟必需檔案, 工具與答案邊界通過, 暗考題先封存]
required_outputs: [各次答案及指紋, 完整私密軌跡及摘要, 方法採否, 分母及未評項, 成本總帳, 停止與未證明清單]
stop_when: 任一必需原件或入口不可用、隔離或圖片未證、成本超限、完整軌跡缺失
revalidate_when: 模型或CLI或設定或工具或封包製作者或可讀路徑變動
---

本卡記錄既有凍結流程與本輪停止點。H1／H2 原稿只是未評候選，Hc 未產生；沒有研究取證教訓被晉級，也沒有授權改 PLAYBOOK、skill 或 rubric（評分規則）。 H1／H2 候選建立在失格 H0 軌跡上，不可直接重用為下一輪方法臂；須另案授權後，用有效 H0 軌跡重新提案。

## steps

1. 由保管者核實原件位元組與歷史指紋，按白名單分包；將該角色可讀的每件檔案與定位方式交清楚。不能只把檔案放在目錄就當成做題者已能找到。
2. 審核現行護欄，凍結同一份 H0 附件給所有臂，既有規則標 `preexisting`。作者、保管者與評分者分離。
3. 先驗實際角色的原件與圖片正件、答案／歷史／包外負件，並封存暗考題與覆蓋表；任一前置不合格就停止。
4. 依原計畫做原版、兩個限定家族候選與組合。每次全新 session；組合者只看授權軌跡與方法差異，不看計分。executor（實際做題者）回原件重做，不能拼答案。
5. 四份開發輸出及組合規則先凍結，再匿名交獨立評分者回原件核實。可追證、合理未知與未作答分開；共同錯因去重，歧見保留未決。
6. 只有開發門通過才按事先封存的順序跑留出題。不得用追加執行、換題或改判準追求勝出；全部候選、失敗、等待、評分與複審入帳。
7. 按凍結門檻報告 BLOCKED／完成比較／有希望／未證改善或有害。只有有希望才提一條限域候選；正式採用仍由研究 owner 裁示。

## checks

- 原件存在、指紋相符、角色實際能定位及讀取，三者分開驗證。
- 每臂輸入、H0、模型、CLI、工具與權限一致；差異只在獲准方法。
- 暗考答案未進作者或 executor 封包；完整軌跡保留但不進 Git。
- 十五分鐘是每次 executor 硬限；本輪總硬限三百 agent 分鐘，舊建考場時間只因 owner 明文裁定排除。
- 沒有輸出或題目失格就填未評／unknown，不能填零分或宣稱改善。

## example_input／example_output

格式示例，不是測試答案：輸入為「獲准原件 A、必答項 R、固定附件、角色可讀清單」。若角色無法從清單定位必需檔案，交回「BLOCKED；原件雖存在，入口未通過；未評分；保留軌跡指紋」。不能自行補跑到可交付。

## environment_boundary

本輪 Claude Code 考場只驗列明的 Read／Write 工具層案例，沒有 OS 外網全稱隔離證明。角色建置、SHA 核對、CLI 啟動、匿名封存、Git／PR 與完整機械帳目前仍由開發環境完成。

本卡不依賴 Herdr 才能讀懂，但本輪的實體隔離與收據不能由聊天自述代替。claude.ai／ChatGPT 尚未實測載入、工具權限、完整軌跡、同模型對照或品質；跨平台分送、同源發布產生器、L3 與持續自我進化均未證明。
