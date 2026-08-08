# 群創光電 3481 · 個股完整分析

**開案**：2026-07-21（星期二）· PLAYBOOK v1.7 · 觸發語「完整了解群創」· 個股版（Phase 1 縮為面板／顯示器＋轉型段）
**狀態**：🟢 已收案（2026-07-22（星期三）·雙簽＋PDF diff 終關 PASS）——各 Phase／req 狀態唯一來源＝[coverage.md](./coverage.md)，本頁只列產物連結不另立狀態。下次更新＝2026-08 Q2 法說開獎後走 earnings-reviewer 增量。

| 產物 | Phase |
| --- | --- |
| [coverage.md](./coverage.md)（唯一狀態源）＋[entity-map.md](./entity-map.md) | P0 |
| [sector-overview.md](./sector-overview.md) | P1 |
| [company-deep-dive.md](./company-deep-dive.md) | P2 |
| [dcf/3481-群創-DCF.xlsx](./dcf/3481-群創-DCF.xlsx)＋[pipeline/](./pipeline/)（ledger（計數見 `pipeline/sources.md` 的 `ledger_count`）·data-lock 14 鎖值·tiandi 河流·premium bridge） | P3 |
| [news-contract-economics.md](./news-contract-economics.md) | P4 |
| [premium-decomposition.md](./premium-decomposition.md)（含 §5 三層接力賽） | P5＋P7 |
| [chips-momentum.md](./chips-momentum.md) | P6 |
| PDF 12 頁 —— 成品在**獨立的 self-media repo** `stock-reports/2026-07-22-innolux-3481/exports/`，不在本 repo（原本的相對連結是死鏈）；另有桌面副本 | P8 |

**審修軌跡**：[`reviews.md`](./reviews.md)（Round 0-12，已隨研究進版控）——**append-only 歷史軌跡，不是交付物**：舊輪次照原樣保留（含當時的裸日期與數字），依 PLAYBOOK 紀律 #4 排除在 `--dates` gate 之外；已知洩漏的本機路徑就地遮蔽為 `<LOCAL_HOME>/`（遮蔽洩漏物不算竄改紀錄，且不改行數）。這段寫在這裡而不是寫進 reviews.md 檔頭——插行會把整份行號往下推，而該檔內部大量用 `:NNN` 互相引用。· **原始資料**：producer 實際讀取的 7 份 FinMind snapshot 已版控於 `pipeline/raw/`，SHA、查詢口徑與 consumer 見 `pipeline/raw-inputs.lock.json`；TWSE/MOPS/114 年報一手來源見 coverage 抓取紀錄。

重跑 validator：`python3 research/scripts/research/validate_ledger.py stock-reports/2026-07-22-innolux-3481/corpus`。完整 producer 順序與 Python 3.9.6 建置見 [`research/REPRODUCIBILITY.md`](../../../research/REPRODUCIBILITY.md)。

**開案錨點**：收盤 50.7（2026-07-21（星期二））· PER 460.91（PE 尺失效 ⇒ P/S proxy）· PBR 1.79 · 三次現金減資（2022／2023／2024）· More than Panel 雙軌轉型（FOPLP＋CarUX）＋南科廠房變現。

**P3 DCF 快照**：Bear／Base／Bull 每股 23.32／41.59／55.81 元；TV／EV 66.8%／74.4%／80.6%。處分 bridge 與營運 UFCF 分離，C011 不重複加回，C043 媒體 EPS 2.47 不採用；四層驗證與 225/225 敏感度 parity 見 `pipeline/verify_report.json`（情境值非目標價）。
