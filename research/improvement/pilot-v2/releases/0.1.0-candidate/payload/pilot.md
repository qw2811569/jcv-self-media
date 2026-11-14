# 主題 A 小投影

兩網站都上傳本檔；candidate 只供歷史缺件與接手試點。
只讀本檔，不讀網站、其他聊天、記憶或自行搜尋。公開來源網址只供定位，這輪不要開啟。
先報版本、來源 commit、六個 ID 和第一、第四筆公開問題，漏讀就停止。
只用摘要列缺件，不補數字、不判正式預測、不改研究規則。已查代表已讀本投影摘要，並非已核官方原件。
前三筆完成後停下，照範本交一個 JSON；替換所有 REPLACE 欄位，不加其他欄。
接手端只收本檔與經收件、已提交的 checkpoint 及其 state-receipt；版本有別就停。
父 checkpoint 的 findings 原樣保留並追加未查項；若需更正先停，另留更正紀錄，不能清掉原缺件。
平台、模型或用量無原生資料就保留 unknown；不要推算 tokens 或金額。

## 唯讀資料

```json
{
  "blindspots": [
    {
      "affected_claims": [
        "RS24-A-01",
        "RS24-A-03",
        "RS24-A-05",
        "RS24-A-06"
      ],
      "id": "B-OFFICIAL-REV",
      "next_action": "列缺件，不取新資料。",
      "summary": "缺官方營收原表與首次可用時間。"
    },
    {
      "affected_claims": [
        "RS24-A-02",
        "RS24-A-04"
      ],
      "id": "B-CUSTOMER",
      "next_action": "保留同口徑缺口，不替客戶命名。",
      "summary": "缺三家原年報頁碼與同年度、同分母證據。"
    },
    {
      "affected_claims": [
        "RS24-A-05",
        "RS24-A-06"
      ],
      "id": "B-FORECAST",
      "next_action": "保留候選，不造到期結果。",
      "summary": "缺正式登錄見證、採用、公布期限與基準原件。"
    },
    {
      "affected_claims": [
        "RS24-A-01",
        "RS24-A-02",
        "RS24-A-03",
        "RS24-A-04",
        "RS24-A-05",
        "RS24-A-06"
      ],
      "id": "B-P4-FG",
      "next_action": "等待原領域收據，不以歷史代今日。",
      "summary": "歷史 F 有診斷；完整 G、今日正式 F/G 與原生核對仍未證。"
    },
    {
      "affected_claims": [],
      "id": "B-P4-G-SOURCE-EXPIRY",
      "next_action": "等待必要來源有效期，不代填父層期限。",
      "summary": "已獨立核實來源層級有效期缺件。"
    }
  ],
  "channel": "candidate",
  "checkpoint_schema": "rs.pilot-checkpoint/v1",
  "claims": [
    {
      "companies": [
        "三集瑞-KY 6862"
      ],
      "id": "RS24-A-01",
      "minimal_summary": "先比較前後年同期累計，保留衰退與重編的可能；歷史快照不代表最新狀態。",
      "public_question": "三集瑞的營收修復是否已反映在同口徑累計數？",
      "public_sources": [
        "https://mopsov.twse.com.tw/nas/t21/sii/t21sc03_115_7_1.html"
      ],
      "purpose": "fact-check"
    },
    {
      "companies": [
        "臺慶科 3357",
        "三集瑞-KY 6862",
        "千如 3236"
      ],
      "id": "RS24-A-02",
      "minimal_summary": "客戶未具名；先核原年報口徑，再討論集中風險，不能推定未來損失。",
      "public_question": "三家公司最大客戶集中度能否用相同年度和分母比較？",
      "public_sources": [
        "https://mops.twse.com.tw/"
      ],
      "purpose": "fact-check"
    },
    {
      "companies": [
        "三集瑞-KY 6862"
      ],
      "id": "RS24-A-03",
      "minimal_summary": "固定同一組輸入核對算術；不能以算對取代官方來源核實。",
      "public_question": "年減幅的算式和顯示精度是否一致？",
      "public_sources": [
        "https://mopsov.twse.com.tw/nas/t21/sii/t21sc03_115_7_1.html"
      ],
      "purpose": "calculation-check"
    },
    {
      "companies": [
        "千如 3236",
        "臺慶科 3357"
      ],
      "id": "RS24-A-04",
      "minimal_summary": "以百分點差表達集中度，不能把差值變成流失率或未來損失。",
      "public_question": "最大客戶占比差應如何正確表達？",
      "public_sources": [
        "https://mops.twse.com.tw/"
      ],
      "purpose": "calculation-check"
    },
    {
      "companies": [
        "三集瑞-KY 6862"
      ],
      "id": "RS24-A-05",
      "minimal_summary": "保留直接營收假說與反證；期限、正式登錄與未來結果未齊，目前不能計分。",
      "public_question": "三集瑞的營收修復能否跨年維持？",
      "public_sources": [
        "https://mopsov.twse.com.tw/mops/web/t05st01"
      ],
      "purpose": "forecast"
    },
    {
      "companies": [
        "臺慶科 3357",
        "千如 3236"
      ],
      "id": "RS24-A-06",
      "minimal_summary": "相對比較保留零差也不算中的反證；集中度不是成長因果，缺一家公司就不能判定。",
      "public_question": "臺慶科和千如的營收成長是否呈現同層差異？",
      "public_sources": [
        "https://mops.twse.com.tw/"
      ],
      "purpose": "forecast"
    }
  ],
  "id": "jcv-pilot-a",
  "ledger_summary": {
    "as_of_date": "2026-11-14",
    "checks": [
      {
        "claim_id": "RS24-A-01",
        "status": "snapshot_matches_claim",
        "summary": "既存歷史快照符合；官方原件與首次可用時間仍缺。"
      },
      {
        "claim_id": "RS24-A-02",
        "status": "unverified",
        "summary": "缺官方原件，無法獨立核實。"
      },
      {
        "claim_id": "RS24-A-03",
        "status": "calculation_matches",
        "summary": "固定輸入算術符合；來源真值未經官方原件核實。"
      },
      {
        "claim_id": "RS24-A-04",
        "status": "fixed_input_calculation_matches",
        "summary": "固定顯示值算術符合；原件期間與分母仍未核實。"
      },
      {
        "claim_id": "RS24-A-05",
        "status": "ineligible_candidate",
        "summary": "預測候選缺正式登錄、採用、期限與基準原件，不能計分。"
      },
      {
        "claim_id": "RS24-A-06",
        "status": "ineligible_candidate",
        "summary": "預測候選缺正式登錄、採用、期限與基準原件，不能計分。"
      }
    ],
    "formal_forecasts": 0,
    "last_successful_full_run_at": null,
    "report_status": "missing_inputs",
    "timezone": "Asia/Taipei"
  },
  "next_step": "先讀前三筆摘要並列缺件，停下交 checkpoint；另一端接讀後三筆。",
  "not_proven": [
    "官方原件與同口徑",
    "正式預測登錄與到期結果",
    "今日正式 F/G 與完整 G",
    "兩網站實際載入與雙向接手",
    "人工分鐘、閱讀量、token 與費用節省",
    "整體 pilot 成功"
  ],
  "schema": "rs.pilot-projection/v1",
  "source_commit_sha": "a5ecb2a327ee882eac588ad30da29fea9db61c80",
  "source_tag": "portable-src/pilot-a-0.1.0-candidate",
  "topic": "高功率電感的營收修復與客戶集中度",
  "version": "0.1.0"
}
```

## checkpoint 範本

```json
{
  "checkpoint_id": "REPLACE-ID",
  "direction": "claude-to-chatgpt",
  "findings": [
    {
      "claim_id": "RS24-A-01",
      "limitation": "REPLACE-WITH-MISSING-EVIDENCE",
      "observation": "REPLACE-WITH-OBSERVATION"
    },
    {
      "claim_id": "RS24-A-02",
      "limitation": "REPLACE-WITH-MISSING-EVIDENCE",
      "observation": "REPLACE-WITH-OBSERVATION"
    },
    {
      "claim_id": "RS24-A-03",
      "limitation": "REPLACE-WITH-MISSING-EVIDENCE",
      "observation": "REPLACE-WITH-OBSERVATION"
    }
  ],
  "human_interventions": [],
  "model_display": "unknown",
  "next_step": {
    "action": "read-summary-and-list-missing-evidence",
    "claim_id": "RS24-A-04"
  },
  "origin": "platform-self-report",
  "parent_checkpoint_id": null,
  "platform": "unknown",
  "projection": {
    "id": "jcv-pilot-a",
    "sha256": "3d0d2e90a943e7f98b8f876cb6dc86198fda9d295f243b3e4dc71cef8b06aaf5",
    "source_commit_sha": "a5ecb2a327ee882eac588ad30da29fea9db61c80",
    "version": "0.1.0"
  },
  "read_ids": [
    "RS24-A-01",
    "RS24-A-02",
    "RS24-A-03"
  ],
  "run_id": "REPLACE-RUN-ID",
  "schema": "rs.pilot-checkpoint/v1",
  "state": "paused",
  "unread_ids": [
    "RS24-A-04",
    "RS24-A-05",
    "RS24-A-06"
  ],
  "usage": {
    "cost": "unknown",
    "elapsed_minutes": null,
    "source": "unknown",
    "tokens": "unknown"
  }
}
```
