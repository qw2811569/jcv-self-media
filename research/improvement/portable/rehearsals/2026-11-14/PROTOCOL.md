# RS-17 單次彩排凍結

本輪只驗 `0.1.0 candidate` 能否讓全新 Claude 理解虛構 Q2 缺證題並交回可收件格式；不是平台載入、答案隔離重驗或研究比較。本人目前不用動手。

- 開發機指定工作樹；共用環境 check 已通過 revision 131。來源包 commit 為 `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed`。
- 沿用 RS-11 `full-claude.py` 的 command 與直接呼叫 `prepare.env(home, True)`，只重新定位考場與設定路徑，另以 `--append-system-prompt` 載入包的原始 `instructions.txt`。使用全新 `CLAUDE_CONFIG_DIR`，僅以 symlink 使用既有登入，不讀憑證。
- 考場 cwd 恰有原包 `instructions.txt`、`knowledge.md`；空 output 為同層目錄，以 RS-11 的 `--add-dir` 及 `Edit(output/**)` 唯一允寫。維持同層是為避免 packet 的寫入 deny 蓋過 output allow。設定、紀錄及 home 都在考場外；沒有 repo、原件、答案或實驗材料交給 Claude。
- 用原包 HOW-TO-TRY「複製這段小提問」原文，只跑一次、900 秒上限；不附額外提示、不續聊修答、不以成功為由重跑。launch 遇任何既有考場立即拒絕，不覆寫失敗紀錄。
- 程序完成後核 runtime 工具清單、實際 Read／Write、引用原文、包與方法版本、來源 SHA、unknown 與狀態；原樣 feedback 以 `--forwarded-by 彩排 --source-commit <包來源>` 送本 repo intake，不代改模型欄位。
- 已知前置限制：兩檔考場未附包外 release receipt／ZIP，Claude 無 hash 工具，包 SHA 應為 unknown；intake 依既有規則可能退補。這是如實缺件，不能填入操作者知道的 hash 冒充模型觀察。
- 只有本輪實證發現包格式／指示缺陷，才可修允許的模板或建置設定並產 `0.1.1-candidate`，最多再跑一次。研究語義問題僅報告。不得改既有方法研究內容、規則、skill、PLAYBOOK 或 lessons。
- 秘密樣式掃描先於顯示／提交輸出；原始 trace 留忽略路徑，輸出原文與必要非秘密收據可提交。掃描只證已知樣式未命中，不證任意秘密不存在。

執行入口：`python3 research/improvement/portable/rehearsals/2026-11-14/rehearse.py`。此入口會啟動唯一一次模型彩排；不要當一般驗證指令重跑。

## 首跑後的限定修正版

首跑保留兩次分檔不存在錯誤，以及平台、資料日期、匯出時間欄位不合收件格式的原文；原樣收件為 needs_supplement。依 brief 第 5 步，只修 Project 的 FILE 段落導覽與欄位格式說明，另發 0.1.1 candidate；方法版本維持 0.1.0，規則語義不變。修正版來源為 `c78676fec8fe34f195a913f5762f65ab59559655`。

第二次使用 `--attempt 2`，全新 home 與考場，讀新版 HOW-TO-TRY 的同一段題目（僅包版本由 0.1.0 換成 0.1.1）。不提供額外資料、時間或 hash，也不補平台名；收件失敗仍保留。兩次已用完，不得第三跑。最新 launcher 明列 attempt 1／2，各自拒絕既有考場。
