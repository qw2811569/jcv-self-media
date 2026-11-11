# 三集瑞-KY 6862 · coverage matrix（PLAYBOOK v1.8 Phase 0）

**建立**：2026-08-09（星期日）· 觸發語「做 6862 三集瑞-KY 的族群完整分析報告」
**規則**：`coverage_status ∈ done / explicitly-unavailable / out-of-scope-approved`，禁空白；`explicitly-unavailable` ⇒ 該 phase exit 至多 ACCEPTED-PARTIAL。

| req_id | 要求（用戶原話→拆解） | 對象 | phase_id | coverage_status | evidence | 產物頁 | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R0a | 盤點既有研究與續建/重開判定 | 6862 | P0 | done | repo grep：無既有 6862 stock-report corpus；僅有 podcast EP30/EP31 內容素材 | INDEX.md | codex+qwen |
| R0b | 範圍宣告：族群邊界與研究口徑 | 高功率電感／AI 伺服器供電 | P0 | done | Phase 0 INDEX.md 章節與本表 | INDEX.md | codex+qwen |
| R0c | coverage matrix 初版 | 6862 | P0 | done | 本檔 | coverage.md | codex+qwen |
| R0d | entity map 初版 | 6862 + 族群 | P0 | done | entity-map.md | entity-map.md | codex+qwen |
| R0e | claim ledger 與 data-lock 起建 | 6862 | P0 | done | pipeline/sources.jsonl + pipeline/sources.md + pipeline/data-lock.json | pipeline/ | codex+qwen |

註：本階段僅完成 Phase 0 的防漏骨架，所有後續數字／技術宣稱都將在 Phase 1-2 以申報文件重建，並在 coverage matrix 與 ledger 中同步更新。