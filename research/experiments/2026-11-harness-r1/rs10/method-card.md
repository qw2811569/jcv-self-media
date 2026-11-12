---
method_id: primary-evidence-comparison
method_version: 0.3.0-draft
status: candidate
domain: research/source-extraction
purpose: 沿用 RS-6 與 RS-8 草稿，準備並記錄原件取證方法的受控比較
validation_result: BLOCKED_TOOL_BOUNDARY
approval_record: 僅核准本任務及暫存契約；沒有方法採用授權
source_ref:
  repo: qw2811569/jcv-self-media
  commit: 01222f8ddf8046fb01cd8f10f42106d345804b32
  paths:
    - research/experiments/2026-11-harness-r1/method-card-draft.md
    - research/experiments/2026-11-harness-r1/rs8/method-card.md
    - research/docs/harness-evolution/final-design.md
    - research/docs/harness-evolution/portable-design.md
evidence_ref: README.md、owner-ruling.json、evidence/session.json
applies_when: 可信歷史原件齊全，核准同批材料作離線取證比較，原圖可讀
not_applicable: 即時研究、交易、估值、新資料補件、工具邊界未知或角色無法分離
roles: [資料保管者, H0附件保管者, 答案保管者, 方法作者, 做題者, 獨立評分者, 研究owner]
inputs: [獲准原件, 白名單與指紋, 必交問題, 資料期間, 固定H0附件, 凍結計畫]
preconditions: 全部隔離及圖片驗收、附件與暗考題封存均合格才可開始比較
required_tools: [可信指紋計算, 原圖檢視, 可驗邊界, 完整軌跡匯出, 計時]
environment_boundary: 文字可攜；隔離不能靠提示代替；聊天端工具與發布未驗
stop_when: 缺件、指紋不符、圖表不清、任一工具或角色邊界未知、時間或成本到限
revalidate_when: 原件、方法、CLI或平台版本、工具、登入方式、記憶或權限設定變更
required_outputs: [結果與停止原因, 必交覆蓋, 來源定位與讀法, 證據與未知, 全部成本, 回流區塊]
checks: [材料無答案, 各臂原有護欄相同, 原件與推算分開, 未答與未知分開, 角色分離, 未改判準]
steps:
  - "保管者只按逐檔白名單核實原件、可信來源及實際指紋，複製後重核；原件與答案分開交付。不要整個上傳含答案的資料夾。"
  - "盤點原圖、工具、帳號記憶、搜尋、歷史、collaboration 及插件，用同一設定跑成對正負件；每角色與每次實跑建全新 home，不帶驗收歷史。控制端先證同服務既存 thread 可讀，再驗受限端拒絕；任何未知就停止交回。"
  - "全部前置合格後，由分離角色固定 H0 現行附件、必交問題、嚴重度、覆蓋與成本；原有規則標 `preexisting`（原本就有）。答案保管者不可兼任方法作者，不能讓一個對話假扮獨立角色。"
  - "新做題者只用原件與 H0 做開發題，保留讀取定位、動作、輸出與起訖；兩個新作者分別只提一項定位／逐格核對或支持／反證／未知處置修改，不帶正確值、不改判準。"
  - "新做題者各跑 H1、H2；新組合者只看三臂軌跡與方法差異，逐項採否後固定 Hc，再由新做題者重做。不得拼接答案，也可以保留 H0。"
  - "四份輸出與 Hc 規則凍結後才開暗考題，匿名處理並由未寫方法的評分者回原件裁定；同根因去重，爭議不消失。H0 已全對、無差異或 Hc 未改善就停，不追加。"
  - "只有達原計畫進入門才做留出，預先封存 seed（決定順序的固定亂數）打亂六次，各新 session。看嚴重錯誤、中位數、最差結果、每次覆蓋／定位與成本，不能靠少答避錯。"
  - "全部候選、失敗、等待、評分、人工與複審都記帳，無來源的 token／帳單填 unknown。一次 Claude 公平性複審後，只有符合原門檻才提一條限域教訓，仍須 owner 另案裁示；反思不直接進 PLAYBOOK／skill／rubric。"
example_input: 甲公司已核指紋的原圖，指定季度與列名；此為格式示例，非本輪題目
example_output: 原件該格；定位為檔名／頁／欄／列；讀法為目視；查不到則記未知與原因
---

這張卡只整理既有草稿，不是新取證候選或勝出方法。RS-6 因缺件停止，RS-8 材料合格後因隔離未驗停止，RS-10 補驗登入與圖片後因完整工具邊界未證停止；方法比較仍為零次。核准與版本不能只靠上方欄位，須一起讀結果與收據。


操作步驟只以上方 `steps` 為單一文字來源；自檢詳見 `self-check.md`，未建平台發布產生器。

本輪的精確次數、成功與成本條件見 `rules-reference.md`。上列不是給做題者的整份提示；保管者按角色裁出核准材料，做題端不能收到此收據、評分資料或比較後結論。

自檢：逐項確認來源期間／單位／正負號、原圖與文字層／計算／推論分開、必交覆蓋完整、反證保留、未知傳播、到限即停。這些是自檢，不能代替獨立審查或正式出口。
