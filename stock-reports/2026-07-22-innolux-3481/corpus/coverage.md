# 群創光電 3481 · coverage matrix（PLAYBOOK v1.7 Phase 0 · R3）

**建立**：2026-07-21（星期二）· 觸發語「完整了解群創」· 個股版 · R3＝Codex R4 P1-06/P2-11 處置版（2026-07-22（星期三））
**執行註記**：官方 market-researcher skill 缺席為 execution note（記 sector-overview.md 頭注），非 coverage 狀態、不壓低 P1 exit（Codex R5 裁定，原 R2x 格移除）。
**狀態規則**：`coverage_status` 終態 ∈ `done / explicitly-unavailable / out-of-scope-approved`；`pending`＝排程中間態（非終態），**P8 entry 前必須零 pending**；每 req 單一 phase_id join key。
**本檔為唯一狀態源；INDEX.md 只引用不另立狀態。**

| req_id | 要求 | 對象 | phase_id | coverage_status | evidence | 產物頁 | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R0a | 開案盤點＋coverage＋entity map | 3481 | P0 | done | entity-map.md R3（年報寫回） | 本檔 | codex R4 |
| R0b | 原始資料（FinMind 16 檔＋TWSE＋MOPS＋114 年報） | 3481 | P0 | done | 抓取紀錄§下 | 本檔 | codex |
| R2 | 產業層 7 lens | 面板業 | P1 | done（雙簽：Qwen R5·Round 8＋Codex Round 10 均 10/10/10 明文簽） | sector-overview.md（R10b OLED 段含） | sector-overview.md | codex+qwen 簽 |
| R3a1 | 公司層·顯示/FOPLP 技術盤點 | 3481 | P2 | done | company-deep-dive.md §1（官網＋法說＋年報） | company-deep-dive.md | codex R4 |
| R3a2 | 公司層·IP 歸屬（工研院衍生/TGV 專利族） | 3481 | P2 | explicitly-unavailable（已查年報技術/營運段＋官網 IR/技術頁均無權利歸屬；reopen＝專利族檢索/合作契約/公司權利聲明）⇒ FOPLP moat 論述全標假說 | company-deep-dive.md §1 | company-deep-dive.md | codex R4 |
| R3b1 | 公司層·銷貨集中度 | 3481 | P2 | done（2024/2025 無單一客戶 ≥10%；年報頁 111，C051） | company-deep-dive.md §2 | company-deep-dive.md | codex R4 |
| R3b2 | 公司層·<10% 客戶具名/占比 | 3481 | P2 | explicitly-unavailable（年報不具名；reopen＝公司/客戶側申報具名）⇒ FOPLP 客戶敘事只剩媒體單源 | company-deep-dive.md §2 | company-deep-dive.md | codex R4 |
| R3c1 | 公司層·前十大股東 | 3481 | P2 | done（2026-03-29（星期日）名冊；年報頁 77，C049） | company-deep-dive.md §3 | company-deep-dive.md | codex R4 |
| R3c2 | 公司層·CarUX 持股 | CarUX | P2 | done（90.67%·2025-12-31（星期三）；年報頁 78，C050） | company-deep-dive.md §3＋data-lock carux_ownership | company-deep-dive.md | codex R4 |
| R3c3 | 公司層·鴻海系 beneficial-owner 聚合 | 3481 | P2 | explicitly-unavailable（媒體 6.79% 與官方名冊勾稽不過，V008；reopen＝申報級聚合證據） | sources.md V008 | company-deep-dive.md | codex R4 |
| R3d1 | 公司層·資產交易生命週期 | 3481 | P2 | done（C011-C014 MOPS 雙方重訊重建） | entity-map.md 交易表 | entity-map.md | codex R1 |
| R3d2 | 公司層·site-level 廠區帳面/限制 | 3481 | P2 | explicitly-unavailable（年報僅合併 PPE 1,125.50 億·頁 128；reopen＝逐廠鑑價/抵押用途文件/新 MOPS 附件）⇒ 變現餘量不得量化 | company-deep-dive.md §4 | company-deep-dive.md | codex R4 |
| R4a | data-lock＋DCF（Bear/Base/Bull＋敏感度） | 3481 | P3 | done（四層 PASS·225/225；carux_ownership 已入 data-lock·verify 已重跑·SHA manifest 一致） | dcf/＋pipeline/verify_report.json | dcf/ | codex+qwen R4 |
| R4b | 族群 comps（友達必比；彩晶口徑不可比已註記） | 面板 peers | P3 | done（C053 同日同法：友達市值/TTM 0.69 vs 群創 1.654；PBR 1.29 vs 1.79） | sector-overview.md Lens 6 comps 段 | sector-overview.md | claude |
| R5 | 消息面合約經濟學 | 3481 | P4 | done（雙簽同上；P4 exit＝ACCEPTED-PARTIAL·缺口 R10c） | news-contract-economics.md | news-contract-economics.md | codex+qwen 簽 |
| R6 | 估值天地板＋溢價拆帳 | 3481 | P5 | done（雙簽同上；P5 exit＝ACCEPTED-PARTIAL·bottom-up/CarUX SOTP unavailable） | premium-decomposition.md＋premium_bridge_3481.json | premium-decomposition.md | codex+qwen 簽 |
| R7 | 籌碼＋量價 | 3481 | P6 | done（雙簽同上；**8a 回填：PDF §9「籌碼與量價」＝實體頁 11/12**，四窗/大戶/融資/動能讀數全數入頁）⇒ P6 升 PASS | chips-momentum.md＋PDF §9 | chips-momentum.md | codex+qwen 簽 |
| R8 | 三層接力賽判讀 | 3481 | P7 | done（雙簽同上；P7 PASS） | premium-decomposition.md §5 | 同左 | codex+qwen 簽 |
| R9 | PDF 成稿 | 3481 | P8 | done（8a：12 頁 render＋逐頁眼看修 5 輪；8b：LLM-grep=0＋dates PASS 18＋GLM 文案 gate；8c：三頁 hostile audit 過） | stock-reports/2026-07-22-innolux-3481/ | stock-reports/ | codex+claude |
| R10a1 | 缺口·負債結構 | 3481 | P3 | done（premium §6.7：短借 329.0＋長借 183.9 vs 現金 585.5＝淨現金 +72.6 億·2026Q1 申報值） | premium-decomposition.md §6 | premium-decomposition.md | claude |
| R10a2 | 缺口·量化匯率敏感度/利率結構 | 3481 | P3 | explicitly-unavailable（Codex R6：114 年報 141 頁全查·頁 131 僅定性·無固定/浮動比例與敏感度表；reopen＝查核財報金融工具附註或 2026Q2 市場風險附註）⇒ P3 exit 至多 ACCEPTED-PARTIAL | premium-decomposition.md §6.7 | premium-decomposition.md | codex R6 |
| R10b | 缺口·OLED/MicroLED 替代威脅 | 面板業 | P1 | done（Lens 5 補段·C054：2026 顯示設備支出 OLED 佔 76%·LCD 衰減風險轉嫁為轉型時間壓力） | sector-overview.md Lens 5 | sector-overview.md | claude |
| R10c | 缺口·Pioneer 商譽/處分實際稅費 | 3481 | P4 | explicitly-unavailable（公司未揭露；reopen＝Q2 財報附註／完成重訊）⇒ P4 exit 上限 ACCEPTED-PARTIAL | news-contract-economics.md §3/§5 | news-contract-economics.md | codex R4 |
| R10d | 缺口·員工/組織 | 3481 | P2 | out-of-scope-approved（轉型執行力軸本輪未列交付；下輪 earnings-reviewer 併入） | reviews.md R1 缺口清單 | — | claude |

## Phase exit 終態（雙簽定案·2026-07-22（星期三））

| Phase | 終態 | 依據 |
| --- | --- | --- |
| P0 | PASS | Codex Round 8 終判＋Round 10 簽 |
| P1 | PASS | 內容齊＋雙簽（R2x 移出後無 unavailable 傳播） |
| P2 | ACCEPTED-PARTIAL | R3a2/R3b2/R3c3/R3d2 explicitly-unavailable |
| P3 | ACCEPTED-PARTIAL | R10a2 explicitly-unavailable 傳播 |
| P4 | ACCEPTED-PARTIAL | R10c 傳播 |
| P5 | ACCEPTED-PARTIAL | bottom-up／CarUX SOTP unavailable |
| P6 | PASS-for-P8-entry | PDF 頁碼引用＝8a exit 回填義務 |
| P7 | PASS | 框架 gate |

雙簽落款：Qwen（reviews.md Round 8）＋Codex（Round 10），均 10/10/10。

## Artifact inventory（P8 entry·頁×req_id 映射·build 前規劃）

| PDF 實體頁 | 章 | 內容 | req_id |
| --- | --- | --- | --- |
| 1 | 封面 | 品牌＋三事實列 | — |
| 2 | §1 | 結論總覽＋三層接力賽＋刻度條 | R8 |
| 3 | §2 | 產業與轉型全景（循環/OLED/comps/產品組合） | R2/R4b/R10b |
| 4 | §3 | 財務體質（2025/Q1/淨現金/減資配息軌跡） | R4a/R10a1 |
| 5 | §4 | 廠房變現合約經濟學（四筆 MOPS＋三數並列） | R5/R3d1 |
| 6 | §5 | FOPLP 三層錢途 | R3a1/R5 |
| 7 | §6 | CarUX×Pioneer（時間軸） | R3c2/R5 |
| 8 | §7 | 河流天地板（帶/破帶時序） | R6 |
| 9 | §8 | DCF 三情境＋拆帳橋 | R4a/R6 |
| 10 | §9 | 籌碼量價 | R7 |
| 11 | §10 | 開獎牌＋查不到清單＋方法 | R5/R8＋unavailable 格 |
| 12 | 封底 | 免責 | — |

## Validator scope 聲明（Codex R4 P2-12）

- dates gate 範圍＝研究正文（`stock-reports/2026-07-22-innolux-3481/corpus/*.md`＋`pipeline/sources.md`）＝PASS；**review log（`reviews.md`）為 append-only 歷史檔，不在 dates gate 範圍**（舊輪次含裸日期，不回改）。
- data-lock `carux_ownership` 採 observed_at/effective_as_of 雙日期語意（記在 methodology）。

## 資料抓取紀錄（P0）

- producer 實際讀取的 7 份 FinMind snapshot 已版控於 `pipeline/raw/`，SHA 與查詢口徑見 `pipeline/raw-inputs.lock.json`；其餘 Phase 6／comps 原始抓取仍由 ledger 與既有研究收據稽核（2026-07-21（星期二）抓）。
- TWSE 直查：STOCK_DAY＋BWIBBU（2026-07-21（星期二））＋OpenAPI t187ap03_L。
- MOPS 重訊：C011-C014 雙方公告（Codex R1）。
- **群創 114 年報**（2026-03-31（星期二）刊印·官網 PDF）：頁 77 前十大股東／頁 78 CarUX 90.67%／頁 111 客戶集中度／頁 128 合併 PPE（Codex R4）。
- `TaiwanStockHoldingSharesPer` 實測非 defaulted。
