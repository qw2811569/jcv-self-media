# 交接完給 Assistant 的抽查收據

每個新聊天一筆。沿用核件程式輸出的 JSON，再留四項原生紀錄：本人訊息、工具或模型顯示、寫前原文指紋與寫後同一文件的讀回。本人的操作時間、檔案搬運、確認次數沒有紀錄就寫 `unknown`。以下全部是欄位占位，未使用任何帳號或實際文件。

```json
{
  "candidate": "rs57-web-inbox-0.1.0-candidate",
  "run_id": "<程式輸出>",
  "step": "<1、2、3、4>",
  "website": "<claude.ai 或 ChatGPT>",
  "model_display": "unknown",
  "used_route": "<google_doc 或 manual_file>",
  "result": "<read_back、reused、manual_file、blocked>",
  "blocked_reason": null,
  "started_at": "unknown",
  "finished_at": "unknown",
  "human_active_minutes": "unknown",
  "file_transfers": "unknown",
  "write_confirmations": "unknown",
  "candidate_attachment_sha256": "<解包前重算>",
  "projection": "<程式輸出的 id/version/sha256/source_commit_sha>",
  "pilot_sha256": "<程式輸出>",
  "package_sha256": "<程式輸出>",
  "release_receipt_sha256": "<程式輸出>",
  "parent_native_ref": null,
  "output_native_ref": "<實際文件 ID／連結，手搬時記檔名>",
  "read_ids": [],
  "unread_ids": [],
  "parent": "<程式輸出的 parent，停點是 null>",
  "output": "<程式輸出的 output，沒出件是 null>",
  "readback_delivery_sha256": null,
  "native_evidence_ref": "<訊息、工具呼叫及附件原件的私密定位>",
  "research_adoption": false
}
```

`parent` 和 `output` 都包含 checkpoint ID、checkpoint canonical JSON 指紋、整份交接件的內容指紋，以及 `checkpoint.json`、`state-receipt.json` 兩個附件各自的原始 bytes 指紋。只有官方連接器讀回同一文件並跑 `--expect` 成功，才填 `readback_delivery_sha256`。手搬可保留接手端核父件的輸出，寫入欄留空。曾中斷的回件連同原因留存，別用下一次成功覆蓋。

Assistant **事後**才抽查。拿到同版候選、接手原始輸入、父件和文件讀回原文，再按操作指示用 `prepare --prior`、`--parent` 與 `--expect` 重算，對照實際工具回傳與父三筆內容。抽查才發現錯誤時另記修正並停用該候選件。任何原件或原生操作紀錄缺失，保留 `unknown`。若要送進研究正本，另外走 [INTAKE](../../portable/INTAKE.md) 與 [RS-40 原件核實](../../portable/VERIFICATION.md)，沿用原版審查與採用權。
