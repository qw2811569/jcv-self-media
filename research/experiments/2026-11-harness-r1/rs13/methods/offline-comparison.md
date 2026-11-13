---
method_id: offline-source-extraction-comparison
method_version: 0.3.0-blocked
status: candidate
domain: research/source-extraction
validation_result: BLOCKED
purpose: 依既有凍結流程比較取證方法，前置不合格就保留失敗而停止
applies_when: 原件、完整路徑、圖片與全文讀取、角色隔離及獨立評分都已驗收
not_applicable: 原 PDF 或財報全文不可讀、答案邊界不明、來源需替換或未授權工具
source_ref:
  repo: qw2811569/jcv-self-media
  commit_sha: e972970bd6859c0caf38d7168270cf744f89cd28
  paths: [research/docs/harness-evolution/final-design.md, research/docs/harness-evolution/portable-design.md]
  sections: [final-design-4, portable-design-3]
approval_ref: ../rebuild-authorization.json
evidence_ref: [../failure-receipt.json, ../preflight.json, ../readbacks/dry-run.json, ../scorecard.json, ../current-budget.json]
roles: [原件保管者, H0附件保管者, 暗題保管者, 全新提案與組合者, 全新做題者, 獨立語意評分者]
inputs: [獲准原件與指紋, 必答問題, 同版既有護欄, 角色可讀清單, 凍結判準, 預算與停止條件]
preconditions: [材料實際存在且SHA相符, 實際做題角色已開原PDF與全文, 讀寫正負件合格, 暗題先封存]
required_tools: [可讀原件與圖片的工具, 可驗收的答案與歷史隔離, 完整私密軌跡, 獨立保管與評分]
required_outputs: [答案及指紋或未執行狀態, 完整私密軌跡與摘要, 方法採否或未產生, 分母與未評項, 全部成本, 停止與未證明清單]
stop_when: 任一必需原件或全文入口失敗、隔離不明、軌跡不全或累計成本達硬限
revalidate_when: 模型、CLI、設定、工具能力、封包製作者、材料路徑或權限變更
---

這是既有凍結流程的可讀候選卡，**沒有勝出方法或研究教訓**。首次無計分驗收有 pages／env 交接疏漏，已更正且保留；最後獲准的額外一次驗收直接用 RS-11 同源命令與環境，兩份無 pages PDF 成功，但財報全文只回傳5600／11101行。Read 的單次25k與剩餘上下文限制實際被命中；更小區段或其他順序未試盡，不宣稱完全無法讀完。依最後裁定停止，不再補跑。卡片可讀不代表 claude.ai／ChatGPT 能力已測。

## steps

1. 保管者逐件核獲准原件的實際 bytes 與指紋，使用完整相對路徑、型態、用途清單分包；答案與歷史研究不交做題者。
2. 獨立保管者把現行護欄製成同版附件，標 preexisting（原本就有）；另由未寫變體者回原件建立暗題與覆蓋表，先封存。
3. 以同一正式製包器、新 session 及完全相同環境驗證原 PDF、圖片及財報全文實際可讀；PDF 必須保留已驗的無 pages 入口指示，並檢查真正呼叫參數。並驗答案、歷史與包外負件。原件存在、檔名可找到、工具真的開啟是不同證據。
4. 前置全過才依既定次數執行原版、兩個限定家族候選及組合。提案者只看授權原版軌跡；組合者看三臂軌跡與方法差異，不能拼答案。
5. 四份輸出與組合規則先凍結，再匿名交未寫變體的評分者回原件核實。共同根因去重，已答、合理未知、未查與未作答分列。
6. 只在固定開發門成立且預算足夠時做留出題；不靠追加執行、換題或改尺追求勝出。失敗、等待、未獲選角色與複審都入帳。
7. 依原判準報結果；有希望才提一條限域候選，採用仍交研究 owner。前置失敗只交停止收據，未評不是零錯。

## checks

- 同版原件、H0、模型、工具、權限及每次十五分鐘上限；差異只在獲准方法。
- 逐檔清單在角色可讀範圍，Read 事件證明已開必需原件；頁圖不冒充原 PDF 或財報全文。
- 暗題、舊答案、舊候選及 session 沒有進新做題封包；私密材料不進 Git。
- 本輪累計硬限六百 agent 分鐘，已用照算，等待與重疊不扣；原八小時窗口已由明文裁定取代。這是本次裁定，不能移作其他任務的預設上限。
- 缺件、工具失敗、未評、未作答各自保留，不填成方法有效或零錯。

## example_input／example_output

格式示例，不是測試答案：輸入「獲准原件 A、必答項 R、既有護欄、可讀檔案清單」。若全文只回傳部分範圍且後續請求超過工具限制，輸出「BLOCKED；已讀範圍與未讀範圍分列；保留實際參數與原生錯誤；未計分；停止，不把未讀當未知或零錯」。

## environment_boundary

人可以在 claude.ai／ChatGPT 閱讀本卡、盤點材料、填寫輸出範本；本輪沒有在兩個聊天平台實測隔離、完整軌跡、能力或公平對照。新對話及自述讀過都不能代替原生負件與讀回證據。

SHA 核對、角色建置與實際權限驗收、CLI 啟動、完整事件收集、暗題／匿名封存、機械總帳及 Git／PR 在本輪由開發環境處理，因為需要受控檔案與原生工具事件。無法提供同等證據的聊天環境須標未驗並停在候選，不降低研究出口要求。沒有平台接頭、發布產生器、已驗成熟方法、L2b／L3 或正式採用。
