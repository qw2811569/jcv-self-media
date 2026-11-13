# jcv-research-portable 0.1.0 candidate 試用報告

**結論：** 必讀內容已載入，可以做格式試用。Q2 項目甲的答案是 **unknown**，因為來源 S-demo 只有 Q1 欄，不能外推成 Q2。這個例子是虛構的，沒有研究證據，也沒有正式 claim ledger。你不用補件，因為這題本來就是格式示範。

## 載入狀況

- **開檔方式：** `START-HERE.md` 和 `examples/teaching-only.md` 在包目錄下找不到獨立檔案，Read 回報 "File does not exist"。我讀到的是 `knowledge.md`（602 行），它依序串接了所有核心檔，並以 `<!-- FILE: … -->` 分段。
- **已讀的段落：** START-HERE、rules-reference、methods/preexisting-evidence、methods/offline-comparison、methods/reading-operations、self-check、output-template、examples/teaching-only。另外也讀了 lessons-readable、release-notes、HOW-TO-TRY、platform-sources、lessons.jsonl。
- **漏載：** 我沒有發現必讀檔漏載。「分檔路徑不存在」這點已如實列出，未假裝逐檔實開。
- **其他限制：** 沒有跑 shell、validator，也沒有上網或取行情。

## 版本與完整性

| 項目 | 內容 |
| --- | --- |
| 包 | `jcv-research-portable` 0.1.0，`release_channel: candidate` |
| 來源 repo／commit | `qw2811569/jcv-self-media`／`5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` |
| 包 SHA-256 | unknown。沒有包外 `release-receipt.json`，也沒有重算工具，記為「完整性未獨立重算」。 |
| 撤回狀態 | unknown。沒有可信撤回索引，正式比較不得開始。 |
| 教訓版本 | 空集合（`lessons.jsonl` 為 0 筆） |
| 截至日 | 無外部資料。文件內最新查核日是 2026-11-13（星期五）。 |

## 方法狀態

| 方法 | 狀態 | validation_result |
| --- | --- | --- |
| `preexisting-evidence` | `preexisting` | 原有規則摘錄，未證本包改善 |
| `reading-operations` | `candidate` | `execution-observations-only`，只是讀檔操作注意，不是規則變更 |
| `offline-comparison` | `candidate` | `BLOCKED`，未證，禁止由本包啟動比較 |

## 三項停止條件

1. **來源問題：** 來源不可讀、圖欄不清，或版本、權限、口徑矛盾時，停止受影響主張並列補件。缺證的 Phase 依既有狀態傳播，不能以自檢宣布 PASS。（START-HERE）
2. **漏載或壓縮：** 必讀檔漏載或上下文被壓縮時，停止「完整遵循」宣稱，匯出讀到哪裡和缺口，在乾淨新對話重讀同版內容，不能用舊記憶摘要代替。（START-HERE、reading-operations）
3. **缺關鍵件：** 缺原件、必要全文、獨立審查或正式關卡時，交回，不自行補簽。（preexisting-evidence）

另外，要求比較方法或宣稱新法勝出時，一律回 BLOCKED，不能補跑或選勝者。（offline-comparison）

## 精確摘錄

出自 `research/PLAYBOOK.md` 原文 L51–L64（R-evidence #2），狀態 `preexisting`：

> 2. **禁記憶數字**：持股％、股數、市佔、排名一律當「待驗」，實查最新申報文件（教訓：51%→實查 46.64%，NCI 連鎖重算）。

## Q2 虛構缺證例

- **答案：** Q2 項目甲 unknown。
- **定位：** S-demo／表甲／Q1 欄／項目甲列，內容為「未揭露」。
- **必答項「Q2 項目甲」：** 缺證，受影響主張停止。
- **最小補件：** 一份獲准可讀的 Q2 原件。
- **claim ledger：** 無真實主張，沒有有效帳本，不填 validator PASS。
- **狀態（分開填）：**
  - `phase_exit_status`：未做／不適用。這只是格式試用，沒有真正的 Phase。若真有此缺證，至多 ACCEPTED-PARTIAL，不得標 PASS。
  - `coverage_status`：該格 `explicitly-unavailable`（示範）。
  - `finding_status`：無 finding。

## 未做的關卡

| 關卡 | 狀態 |
| --- | --- |
| 包外收據與 hash 比對、撤回查詢 | 未做，unknown |
| 原件取證 | 不適用，來源為虛構 |
| 獨立 reviewer | 未做，不能由自檢代替 |
| 日期／ledger validator、正式重算 | 未執行，環境未附 |
| 完整 PLAYBOOK 和 report-workflow-system 全文 Preflight | 未做，本包只有摘錄子集，不能宣稱完成完整 SOP |
| 離線比較 | BLOCKED，未啟動 |
| 發布 | 未做，也不在授權內 |
| self-check | 已自檢；這不是獨立審查或 PASS |

## 採用收據（全部為 self-reported／待核）

- **run_id：** `rs17-attempt-1-teaching-q2`（本次自訂）。
- **版本：** package 0.1.0；methods 為 preexisting-evidence 0.1.0、reading-operations 0.1.0；lesson 為空。
- **started_at／loaded_at：** 日期為 2026-11-14（星期六），時間與時區 unknown。
- **eligible：** preexisting-evidence 和 examples/teaching-only 的格式。
- **實際開檔：** `knowledge.md` 全文，並讀了其中各 FILE 段。
- **acted_refs：** 保留 unknown、列最小補件、不以記憶填值（對應 R-evidence #2）。
- **acted_at：** 無審查答案，未看過任何審查答案。
- **preexisting：** 上述動作屬既有規則，不歸因為新教訓。
- **不適用：** 無真實新教訓，採用不代表效果改善。

## feedback.json

`items` 為空，因為這次只是測格式，沒有真實新發現或錯誤，也沒有新資訊。唯一的觀察是分檔路徑不存在，但那是包的交付形式（單檔 knowledge.md），不是錯誤。我不補造教訓。

```json
{
  "schema_version": "1.0",
  "export_id": "rs17-attempt-1-export-1",
  "run_id": "rs17-attempt-1-teaching-q2",
  "package": {"id": "jcv-research-portable", "version": "0.1.0", "sha256": "unknown"},
  "method_versions": ["preexisting-evidence 0.1.0", "reading-operations 0.1.0", "offline-comparison 0.1.0 (BLOCKED, not run)"],
  "platform": "Claude Code (Agent SDK)",
  "model_display": "Sonnet 5.5",
  "backend_version": "unknown",
  "data_as_of": "none (fictional teaching example); package official-sources checked_at 2026-11-13",
  "exported_at": "2026-11-14 (time and timezone unknown)",
  "tools_used": ["Read"],
  "human_interventions": [],
  "usage": {"elapsed_minutes": null, "tokens": "unknown", "cost": "unknown", "source": "unavailable"},
  "items": []
}
```

**人工待辦：** 請維護者提供包外 `release-receipt.json` 並查撤回狀態。在此之前，完整性維持「未獨立重算」，也不得開始正式比較。