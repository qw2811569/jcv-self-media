# 第一輪 Claude 複審處理

第一輪受審版本：`ff4b904898fe9e5c5bd65c96c8b92f08029b9929`，已記錄於 Herdr；原報告與最終時間在 proof。2026-11-13（星期五）Assistant 已追加最後一輪（共兩輪），並指示維持 BLOCKED 也照常收件；新增疑慮只修確定事實錯誤，其餘列已知待決。本稿已補 [具體下一步](next-steps.md)，最後一輪結果與最終受審 commit 另記 Herdr／proof，不預填通過，也不把舊 review 套到新 commit。

| Finding | 處理與限度 |
| --- | --- |
| major 1：漏列 collaboration | 已核私密軌跡第3行 `additional_tools`，補全部六個工具至 `evidence/tool-boundary.json` 與 README。接受漏列是必修；但 reviewer 所說「設定關閉沒有生效」只證到**宣告未移除**，因為未呼叫，不能推論執行層允許開 agent。本輪沒有補呼叫或改設定。 |
| major 2：跨 home 負件不足及同 home 歷史污染 | 已明禁驗收 home 沿用，要求每角色／每次實跑全新 home，保留舊證據、不清理。補交接同服務／同 home 既存 thread 的控制端正件與受限新 home 同目標負件；本輪未做該成對測試，不把修正文案當隔離通過。 |
| minor 3：可攜格式缺欄位／檔案 | 步驟集中到方法卡 `steps`，補 `self-check.md`、`release-notes.md` 及邏輯 `manifest.json`，重算指紋。收窄 README 為文字卡格式，明列同源發布產生器與平台接頭未建，不聲稱完整發布包。 |
| minor 4：驗收樹截圖非正式白名單 | README、入口及自檢明分原件白名單樹與驗收樹；後者不可給正式 executor。未來截圖須核為 H0／各臂相同附件，否則移除，再核完整白名單。本輪不改原封包或加跑。 |
| minor 5：diff check 記錄口徑 | 檢查清單分列 `...HEAD` 已提交差異及含修正工作樹差異；最終 commit 的實際檢查另附 proof。 |
| minor 6：成本是快照 | 保留快照與 `complete:false`，不改寫成最終。最終終端時間與收尾預留續放 proof，與 Git 版本並列，不冒稱精確推論或帳單。 |

Claude 確認 BLOCKED 合理，重跑收據、完整研究及提交差異檢查皆 exit 0，並逐張檢視三張 PNG；未獨立從原 PDF 重新驗衍生圖。這些是舊受審版本的核實，不能代替本修正版複審，也不能代替方法實驗。
