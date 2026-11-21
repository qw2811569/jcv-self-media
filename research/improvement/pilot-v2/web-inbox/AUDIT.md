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
  "result": "<read_back、reused、resent、manual_file、blocked>",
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
  "parent_expected_delivery_sha256": null,
  "output_native_ref": "<實際文件 ID／連結，手搬時記檔名>",
  "read_ids": [],
  "unread_ids": [],
  "parent": "<程式輸出的 parent，停點是 null>",
  "output": "<程式輸出的 output，沒出件是 null>",
  "prewrite_delivery_sha256": null,
  "readback_delivery_sha256": null,
  "native_evidence_ref": "<訊息、工具呼叫及附件原件的私密定位>",
  "research_adoption": false
}
```

`parent` 和 `output` 都包含 checkpoint ID、checkpoint canonical JSON 指紋、解出的交接內容指紋，以及 `checkpoint.json`、`state-receipt.json` 兩個附件各自的原始 bytes 指紋。`parent_expected_delivery_sha256` 從送出端原聊天取得。`prewrite_delivery_sha256` 從原寫前工具回傳取得。只有官方連接器讀回同一文件並跑 `--expect` 成功，才填 `readback_delivery_sha256`。重送另外保留 `resend_verified` 和原檔定位。手搬保留接手端核父件的輸出和原生失敗原因，寫入欄留空。曾中斷的回件連同原因留存，別用下一次成功覆蓋。

Assistant **事後**才抽查。拿到同版候選、接手原始輸入、父件和文件讀回原文，再按操作指示用 `prepare --prior` 與 `--expect` 重算。接手另加 `--parent`、`--parent-expect`，用原聊天獨立保留的指紋對照實際工具回傳與父三筆內容。抽查才發現錯誤時另記修正並停用該候選件。任何原件或原生操作紀錄缺失，保留 `unknown`。若要送進研究正本，另外走 [INTAKE](../../portable/INTAKE.md) 與 [RS-40 原件核實](../../portable/VERIFICATION.md)，沿用原版審查與採用權。

## 本機回放怎麼讀

RS-49 四件及 RS-56 合格反向接手一件，五件都通過歷史收件的結構、方向、父筆與指紋核對。A-03 的內容另核。RS-49 正向兩件當時收件成功，卻把顯示精度也歸給投影帳本，新門檻拒收。另三件只說固定輸入算術符合，通過 A-03 核對。RS-56 反向舊網頁停點雖有正確指紋，仍因同樣超出附件支持範圍而拒收。歷史檔保持原樣，網站新出件的 A-03 採用同版帳本原句。 [歷史固定樣本](fixtures/rs49-rs56.json) · [RS-56 收尾](../reports/rs56-closeout.md)
