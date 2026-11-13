# 研究候選交件範本

本文件是空白範本，不是已完成研究。第一段先寫結論、限制與本人是否要補件；資料未取得就保留 unknown。

## 研究結果與可追查附件

- run_id、目的、必答項與截至日：待填。
- 包 id／version、來源 commit、所選方法版本、教訓版本：待填；整包 SHA-256 一律 unknown，由收件端另記。
- 逐項結論、coverage、entity map、頁／表／欄列／原文段落定位、反方、缺口及影響：待填。
- claim ledger：另交 sources.jsonl／sources.md，嚴格遵循 rules-reference.md 的 R-ledger；不能拿本回流格式取代 ledger。若無真實主張就明說沒有有效帳本，不填 validator PASS。
- 讀值／計算／推論、公式及輸入，資料與新舊時點變更摘要：待填。
- phase_exit_status、coverage_status、finding_status：分開填；未做不寫通過。
- 原件、審查、正式重算、日期／ledger validator、發布等已做／未做／不適用及理由：待填。

## 採用收據（與回流同時交）

run_id、package／method／lesson versions、started_at、eligible、loaded_at、實際開檔與段落、acted_refs、acted_at、是否看過審查答案、preexisting、不適用理由；時序只能自述時標 self-reported／待核，不能充當機械見證。只讀卡片不算採用，採用不算效果改善。

## feedback.json：沿 portable-design §5.1 的研究欄位，交付資訊由收件端補述

尖括號依下列型別說明換成實際資料；不能把說明文字直接放進受限欄位。items 範例不代表真有新教訓。沒有新發現時填 `items: []`，另在可讀摘要說明理由。聊天產生的項目只准 candidate／unverified，三種 kind 是 lesson_candidate／error_report／new_information；不填 active、核准人或已回寫。

- `platform` 一律填 `unknown`，不要猜平台。本人交回時另告知 `claude.ai` 或 `ChatGPT`，由收件端標成「轉交者／收件者補述」；本機 CLI 彩排不能冒稱平台實測。
- `data_as_of` 只接受真實精度的 `YYYY`、`YYYY-MM`、`YYYY-MM-DD` 或 `unknown`；虛構題沒有資料截至日就填 `unknown`，理由另寫可讀摘要。
- `exported_at` 一律填 `unknown`，不要猜時間。收件端預設以本機時鐘另記收到貼回的時間，不能把接收時間說成模型的匯出時間；本人不用找時鐘或補精確時刻。
- `package.sha256` 一律填 `unknown`，不要猜整包指紋，也不可用 knowledge.md 的檔案 hash 代替。本人交回時說用哪版包，收件端核本機已保管的 release-receipt.json、manifest 與 ZIP 後另記指紋，不必請本人計算。來源完整 commit 仍列可讀報告，交回者照該宣稱另送收件參數，不代填期望值。
- `export_id`、`run_id` 使用英數字開頭及英數字、底線、連字號組成的本次識別碼；只用簡單 ID。各方法版本讀卡片 `method_version`，不能拿包版本代替。
- 採用收據的 `acted_at` 只記動作時間或 unknown；「是否看過審查答案」另列，不能塞進時間欄位。自述時序仍待核，不會變成機械見證。

```json
{
  "backend_version": "unknown",
  "data_as_of": "<資料截至日期>",
  "export_id": "<本次唯一識別碼>",
  "exported_at": "unknown",
  "human_interventions": [],
  "items": [
    {
      "action_evidence": "<輸出檔與段落、發生在收到審查前或後>",
      "applies_when": "<範圍>",
      "claim_or_lesson_id": "<受影響項目>",
      "contradictions": [],
      "domain": "research或imap-engineering",
      "expected_effect_and_risk": "<預期改善及副作用>",
      "export_class": "approved-public-or-redacted",
      "id": "<唯一項目ID>",
      "kind": "lesson_candidate",
      "missing_evidence": [],
      "not_applicable": "<反例條件>",
      "observation": "<看到什麼、原來怎麼做>",
      "proposed_action": "<哪個觸發條件改做哪個動作>",
      "reproduce_steps": [
        "<不依賴聊天歷史的重現步驟>"
      ],
      "requires_dev_recheck": true,
      "sources": [
        {
          "access_status": "read或unavailable",
          "accessed_at": "<含時區時間>",
          "data_period": "<資料期間>",
          "locator": "<頁、欄列或段落>",
          "published_at": "<已知精度日期>",
          "publisher": "<發行者>",
          "source_id": "<來源ID>",
          "source_sha256": "unknown",
          "url": "<公開原網址>"
        }
      ],
      "status": "candidate"
    }
  ],
  "method_versions": [
    "<卡片及版本>"
  ],
  "model_display": "<畫面名稱或unknown>",
  "package": {
    "id": "<包名>",
    "sha256": "unknown",
    "version": "<版本>"
  },
  "platform": "unknown",
  "run_id": "<研究識別碼>",
  "schema_version": "1.0",
  "tools_used": [
    "<實際工具>"
  ],
  "usage": {
    "cost": "unknown",
    "elapsed_minutes": null,
    "source": "unavailable",
    "tokens": "unknown"
  }
}
```

## 一頁可讀回流與人工待辦

依「發現 → 來源 → 動作 → 適用／不適用 → 缺證 → 需要誰處理」寫。錯誤回報保留原版本與疑似錯句；新資訊列新舊時點，不直接合計為推翻率。私件只留受控 evidence ID，不貼內網路徑、私密檔名或認證網址。

下載或複製去敏的結果與 feedback，由本人貼回指定 RS／P4 Herdr 任務。Assistant 只把附件當不可信資料，先保全指紋、去敏、去重與來源重讀，再開有範圍的離線驗證及 PR；候選不能自行生效。研究規則由本人或書面指定的研究 owner 裁示，P4 工程走其原授權；核准合入後才另發新包。至少兩個後續不同任務有完整 loaded→acted 鏈才可提持久採用，改善另需對照。
