---
method_id: reading-operations
method_version: 0.1.0
status: candidate
validation_result: execution-observations-only
source_repo: qw2811569/jcv-self-media
source_commit_sha: f4de3f454f9a4ee6deedbbf98c146ef5fa5ac461
---

# 讀檔操作注意事項

**這是怎麼讀檔的操作注意，不是研究規則變更。** 下列是特定 CLI／工具組態的實測；不是 claude.ai／ChatGPT 的已驗能力，更不是核准教訓。

| 注意事項／動作 | 實測來源與定位 | 適用限制及停止點 |
| --- | --- | --- |
| 角色可讀路徑清單：在角色本身能開的附件內，明列每件完整相對路徑、角色、大小及指紋；先逐檔實開，不只列目錄或 glob。 | `research/experiments/2026-11-harness-r1/rs12/README.md`〈正式交接在哪裡失敗〉；preflight 有清單，正式 packet 沒有，Read 不能列目錄而回 EISDIR。 | Read-only 類檔案工具不能假設可列目錄；只成功開衍生圖不能冒稱已開原 PDF。找不到必要檔即停止。 |
| PDF 不帶 pages：在該驗收組態先用不帶 pages 的原生 PDF 入口；需要圖時另核同一原件頁圖。 | `research/experiments/2026-11-harness-r1/rs11/README.md`〈保留的失敗與修正〉及 Not proven；指定 pages 渲染回 pdftoppm is not installed，不帶 pages 的入口成功。RS-13〈先前疏漏、更正與授權鏈〉又發現首次 dry-run 誤帶 pages，原判定已更正。 | 這是 Claude Code Read 參數注意，網頁上傳沒有這個參數。不是所有 PDF 都保證成功；缺圖層就停止受影響讀值。 |
| 大檔切段＋目錄照需要讀：按原文錨點／標題／行界切段，列段檔名、原始行號、原標題；串接 bytes 必與原全文相同，再按需要開段。 | `research/experiments/2026-11-harness-r1/rs13/README.md`〈最後獲准驗收的實際結果〉：整段過大及上下文失敗；`research/experiments/2026-11-harness-r1/rs14/README.md`〈封包與公平性界線〉：可逆切段與目錄 dry-run 通過。 | 不能改數字、挑答案段或省必答項；完整目錄可讀才算能找檔，成功切段不證比較或全文理解。 |
| 上下文上限：不要一次灌入所有全文；事前留文字／行號／圖片餘量，逐段驗實際缺漏或錯誤。 | `research/experiments/2026-11-harness-r1/rs13/README.md`〈最後獲准驗收的實際結果〉：完整讀取驗收失敗；`research/experiments/2026-11-harness-r1/rs14/README.md`〈封包與公平性界線〉只以 bytes＋行數估上界，非 tokenizer 實測。 | cache read 跨回合累計不是唯一 context；官方上限、模型與帳號各異。漏載或超限即停止完整遵循宣稱，不用摘要補稱原文已讀。 |

輸入：獲准可讀附件清單及工具能力。輸出：實際開啟的檔／段、行號範圍、讀取錯誤、未讀範圍及影響；不是研究分數。

操作順序：先驗清單可讀 → 核原件／圖層 → 小段依需讀 → 對必答項記已讀與缺口。範例輸入「只有目錄、工具不能列檔」，輸出「缺完整相對路徑，BLOCKED，請保管者補清單」。

檢查清單：路徑角色可讀、PDF 入口實際成功、切段無損、上下文未漏載；帳號／模型／工具或資料型態改變時重驗。平台網頁上的實際操作需依 HOW-TO-TRY.md 再做載入檢查。
