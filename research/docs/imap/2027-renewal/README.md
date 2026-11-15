# 產業地圖 2027 跨年重審回覆（RS-29）

本文件整理本人可與 JC-54 一次簽核的候選清單；研究續期、規則採用與正式發布尚未批准。外部來源收集、逐欄位判定與獨立審查完成後，才填入最終結論。

## 任務範圍與執行單位

沿用 RS-29 brief，不新增平行研究計畫。研究方法以本 repo `RESEARCH.md`、`research/PLAYBOOK.md` 及 `research/docs/harness-evolution/final-design.md` 為準；IMAP 的歷史裁示、判斷與規則按 IMAP-R003 例外在 P4 唯讀查核，不把 frozen-inputs 當研究正本。研究 owner 是本人或本人書面指定的自然人，模型不能自行採用本提案。

| 單位 | 本任務檔案與前提 | 正件／負件及復原 |
| --- | --- | --- |
| U1 來源盤點 | 本目錄的回覆、欄位盤點與查核工具；P4 JC-55、JC-54 只讀 | 兩份 rubric 每項有指紋與判定；四包各 120 項效期完整。來源漂移即停止引用；撤回本目錄即可復原，原件不變。 |
| U2 逐家重審 | 本目錄的 20 家處置表；公開資料由 Assistant t2d 代跑，原檔只在 `.tmp/rs29/` | 每家公司分清財報實際申報、法說預定、模型窗口與催化；未知不得推估，已過期不得展延。 |
| U3 簽核清單 | 本文件的逐欄位候選、owner-only 清單與工程依賴 | 本人可看到精確選項、先決條件與未批准日期；不生成 adopted approval，不套 SYNTHETIC 閉包，不改 P4。 |
| U4 驗證交付 | 本目錄、忽略的 `.tmp/rs29/` proof | 跑專案 `npm run verify:research`、來源／覆蓋核對、秘密掃描、至多兩輪指定獨立 reviewer；recipe proof 手機與桌面預覽。Herdr ready 僅交候選文件，由外層依設定合併，agent 不 push／merge。 |

開工時 physical cwd 是本任務工作樹，分支 `task/29-2027-rubric`，HEAD `ff3ce6f`，工作樹乾淨；host 為 `jcv-code-dev`。共用環境 revision 139 已讀，但 `shared-context.py check` 因唯讀 `.shared-context.lock` 失敗，沒有 PASS；本案不做 VM／服務操作。圖索引指向 P4 主工作樹的舊版本，相關路徑 freshness=not_tracked，因此直接讀本次 P4 工作樹來源，不改共享索引。
