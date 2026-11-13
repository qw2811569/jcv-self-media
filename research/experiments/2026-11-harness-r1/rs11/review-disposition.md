第一輪複審找到1項 major、1項 minor，兩項都接受並修正；修正版尚未複審，所以沒有 Ready 或觸發合併。

- 受審 commit：`28a07fa8b49de1f2d3cee56df213fe36335dbbc1`。reviewer 由 brief 指定的互動 Codex CLI、`gpt-6.1-sol / max / read-only` 啟動；Herdr round 1/1 已記在此 commit。
- **major：** 簡式 launcher 沒有呼叫 `new_home`，同角色重跑會沿用 home、以 `w` 覆寫原始軌跡。已改為啟動前先檢查 trace／stderr／prompt／receipt 不存在，再建立全新 home；軌跡用 `x` 獨占建立。原始驗收 homes 和 raw traces 沒有修改。
- **minor：** prepare 產生設定少了 `disableBundledSkills`、`disableClaudeAiConnectors`、`disableAgentView`。已補齊，靜態執行設定產生片段後與提交候選逐欄相同。
- 修正驗證：`check-launcher-guard.py` 使用合成歷史／軌跡檔案與 `/usr/bin/false`，不啟動真模型、不碰憑證。舊版三種情況均未拒絕，修正版三種均拒絕且證據保持相同；收據是控制流程回歸，不是新的模型／視覺隔離收據。
- reviewer 親跑：離線收據、diff、Python／JSON／TOML 靜態檢查通過；原始軌跡與 PDF／圖片 payload 指紋相符。P4 仍屬供應證據；本輪沒有研究 executor 或評分。
- reviewer 未完成：完整 `verify:research` 在 Python 測試因 `No usable temporary directory found` 中止；共用環境 check 因鎖檔不可寫未完成。主責完整專案檢查與共用環境 check 已通過，修正後再跑的結果另記 checks.json。
- **待決：** brief 最多一輪已用完。只有 Assistant 能追加 round；修正版未經新一輪之前不執行 ready。這不是新的研究／模型授權。
