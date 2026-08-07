# 日月光投控 3711 · coverage matrix（PLAYBOOK v1.7 Phase 0）

**建立**：2026-07-20（星期一）· 觸發語「完整了解日月光」· 個股版（Phase 1 縮為封測 OSAT 產業段）
**規則**：`coverage_status ∈ done / explicitly-unavailable / out-of-scope-approved`，禁空白；`explicitly-unavailable` ⇒ 該 phase exit 至多 ACCEPTED-PARTIAL。

| req_id | 要求（用戶原話→拆解） | 對象 | phase_id | coverage_status | evidence | 產物頁 | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R1 | 完整了解＝走 PLAYBOOK 全 pipeline | 3711 | P0-P9 | done（P0-P6 雙簽；P8 PDF 待用戶決定時點） | reviews.md 全軌跡 | INDEX.md | codex+qwen |
| R2 | 產業層：OSAT 封測 7 lens（循環/供給/需求/價格/競局/估值脈絡/催化） | OSAT | P1 | done | sector-overview.md Draft R3·雙簽（Codex R5+Qwen R3，reviews.md）·ledger 16 條 PASS·dates PASS（數字以當次 gate 輸出為準，不寫死） | sector-overview.md | codex+qwen |
| R3a | 公司層·技術/專利 | 3711+SPIL | P2 | done | company-deep-dive.md §1·雙審（Codex P2-R1+Qwen P2-R2） | company-deep-dive.md | codex+qwen |
| R3b | 公司層·客戶具名+占比 | 3711 | P2 | explicitly-unavailable（客戶名稱與占比公司不揭露；申報比例+Apple hypothesis 已極限） | §2·Phase 2 exit=ACCEPTED-PARTIAL | company-deep-dive.md | codex+qwen |
| R3c | 公司層·集團持股實查 | SPIL/USI | P2 | done | §3 三口徑裁定（轉股公告重建） | company-deep-dive.md | codex+qwen |
| R3d | 公司層·隱藏資產/負債 | 3711 | P2 | done | §4-5（appraisal uplift 150.7 億等） | company-deep-dive.md | codex+qwen |
| R4a | data-lock＋DCF 模型（本輪明定交付） | 3711 | P3 | done | `pipeline/{prep_data.py,build_models.py,verify_models.py,verify_report.json}`＋`dcf/3711-日月光投控-DCF.xlsx`；四層 PASS、`--datalock` PASS；官方 model-builder 未掛入本 Codex，依同 contract 人工 fallback | dcf/＋pipeline/ | codex |
| R4b | 族群 comps | OSAT peers | P3 | out-of-scope-approved | 本輪標題與交付明定「日月光 3711 DCF」，未要求 comps | — | user scope |
| R5 | 消息面合約經濟學（先進封裝擴產/大客戶協議） | 3711+SPIL+Amkor | P4 | explicitly-unavailable（SPIL 正式訂單／CoW-only ASP／ASE LTA 條款／FOPLP 獨立投資額查無） | `news-contract-economics.md`：event C025-C029＋6–8 萬片 Bear/Base/Bull→營收→歸母 EPS＋A/B/C 三來源防重複＋stack map；Phase 4 exit=ACCEPTED-PARTIAL | news-contract-economics.md | codex |
| R6 | 估值天地板＋溢價拆帳 | 3711 | P5 | done | 雙簽（Codex R2 自簽+Qwen 終驗） | premium-decomposition.md | codex+qwen |
| R7 | 籌碼＋量價（法人/大戶/分點/window contract） | 3711 | P6 | explicitly-unavailable（指定四套 FinMind＋量價已完成；分點跨日庫存不在指定資料內，Phase 6 exit=ACCEPTED-PARTIAL） | `chips-momentum.md`＋`.tmp/ase-3711-data/data/3711_{inst,margin,shareholding,sharesper,price}.json`；TWSE／TDCC 對帳＋window contract | chips-momentum.md | codex |
| R8 | 三層接力賽判讀 | 3711 | P7 | done（誠實版：持股聽籌碼警報/加碼聽 7-30 四開獎/部位規劃用情境區間非單點） | premium-decomposition.md §4+chips §附註 | 同左 | codex+qwen |
| R9 | PDF 成稿 | 3711 | P8 | done（用戶指示即刻建；2026-07-20（星期一）交付） | stock-reports/2026-07-20-ase-3711/ 12 頁·禁詞 grep=0·dates PASS·三頁抽驗 | 桌面/日月光3711/ | codex+claude |

註：pending 是排程狀態，交付前必須全部收斂為三個合法終態之一。
