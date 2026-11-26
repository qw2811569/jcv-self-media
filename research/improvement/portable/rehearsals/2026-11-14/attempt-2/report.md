# jcv-research-portable 0.1.1 candidate 格式試用交件

## 結論
- **Q2 項目甲：unknown。** 虛構來源 S-demo 的表甲只有 Q1 欄，項目甲列寫「未揭露」。Q1 不能外推成 Q2。
- 必答項「Q2 項目甲」為**缺證**。最小補件是一份獲准可讀的 Q2 原件。補件前，受影響的主張停止。
- 這是虛構單源示範，**沒有有效 claim ledger**，也沒有已驗研究。
- 沒有真實新發現，所以 `items=[]`。理由是這只測格式，沒有可追查的新教訓，我不補造。
- 需要你補的有三項：整包指紋、可靠的匯出時間、撤回狀態。

## 載入證明
我用一次 Read 讀完 `knowledge.md` 全部 611 行，沒有漏載或壓縮。已讀段落有 START-HERE、rules-reference、preexisting-evidence、offline-comparison（只看狀態）、reading-operations、self-check、output-template、examples/teaching-only、lessons-readable、release-notes、HOW-TO-TRY。

| 項目 | 內容 |
| --- | --- |
| 包 | `jcv-research-portable` 0.1.1，`release_channel: candidate` |
| 來源 | `qw2811569/jcv-self-media`，commit `c78676fec8fe34f195a913f5762f65ab59559655`。工作樹 HEAD 的短 SHA `c78676f` 與它相符，但我沒有逐檔重算 SHA-256。 |
| 整包 SHA-256 | unknown，沒有包外 `release-receipt.json` 或 `package.zip`。完整性未獨立重算，撤回索引 unknown。 |
| preexisting-evidence | 0.1.0，`preexisting`。這是原有規則摘錄，未證本包改善。 |
| offline-comparison | 0.1.0，`candidate`，**BLOCKED／未證**。我沒有啟動比較。 |
| reading-operations | 0.1.0，`candidate`，`execution-observations-only`。這只是讀檔操作注意，不是規則變更。 |
| 教訓 | `lessons.jsonl` 為空，0 筆。 |

**三項停止條件**
1. 來源不可讀、圖欄不清，或版本、權限、口徑矛盾時，停止受影響主張並列補件（START-HERE）。有缺證的 Phase 依既有狀態傳播，不能自檢宣布 PASS。
2. 上下文壓縮或漏載必讀檔時，停止「完整遵循」的宣稱。匯出讀到哪裡，在乾淨新對話重讀同版必要內容（START-HERE、reading-operations）。
3. 缺原件、必要全文、獨立審查或正式關卡時，交回，不自行補（preexisting-evidence）。

**一段精確摘錄**（`R-status`，PLAYBOOK L17–L24，`preexisting`）：
> `coverage_status` ｜ coverage matrix 每格 ｜ `done / explicitly-unavailable / out-of-scope-approved` ｜ 任一格 `explicitly-unavailable` ⇒ 該 req 所屬 Phase 的 exit **至多** ACCEPTED-PARTIAL，禁標 PASS

## 狀態與覆蓋
- `phase_exit_status`：未做，不寫通過。
- `coverage_status`：「Q2 項目甲」只對應示範，不是真實 req。若比照真實案，應是 `explicitly-unavailable`（查過 S-demo／表甲），該 Phase 至多 ACCEPTED-PARTIAL。
- `finding_status`：無 finding。
- 定位：S-demo／表甲／Q1 欄／項目甲列。讀值是「未揭露」，推論是「Q2 不可得」。

## 未做的關卡
- 包外收據與整包 hash 重算、撤回查詢：未做。
- 全文 PLAYBOOK 與 report-workflow-system：本包未附，不聲稱完成完整 SOP。
- validator（`validate_ledger.py --dates`、`--datalock`）：未跑，本包沒附。
- 獨立 reviewer 與錨值：未做，沒有真實研究需要審。
- 離線比較：BLOCKED，未啟動。
- 上網、取行情、建專案：依你的指示未做。
- 平台載入實測：未做，我在本機 CLI 執行，不是 claude.ai 或 ChatGPT。

## 採用收據（自述時序，待核，非機械見證）
```
run_id: rs17-attempt2-teaching-q2
package: jcv-research-portable 0.1.1
methods: preexisting-evidence 0.1.0；reading-operations 0.1.0（只讀，未當研究規則）
lessons: 空集合
started_at / loaded_at / acted_at: unknown（沒有可靠時間來源）
開檔：knowledge.md 全文，一次 Read，L1–L611
eligible: preexisting-evidence、self-check、output-template
acted_refs: 保留 Q2 unknown，列最小補件，不用記憶補值（對應 examples/teaching-only.md 輸出範例）
是否看過審查答案：否
preexisting: 是。動作屬既有「禁記憶數字」與期間口徑規則，不歸功於新教訓。
不適用：offline-comparison（BLOCKED）
```
只讀卡片不算採用，採用也不代表效果改善。

## feedback.json
```json
{
  "schema_version": "1.0",
  "export_id": "rs17-attempt2-export1",
  "run_id": "rs17-attempt2-teaching-q2",
  "package": {"id": "jcv-research-portable", "version": "0.1.1", "sha256": "unknown"},
  "method_versions": ["preexisting-evidence 0.1.0", "reading-operations 0.1.0"],
  "platform": "Claude Code CLI 本機彩排（非 claude.ai／ChatGPT；預期被收件工具退補）",
  "model_display": "Sonnet 5.5",
  "backend_version": "unknown",
  "data_as_of": "unknown",
  "exported_at": "unknown",
  "tools_used": ["Read"],
  "human_interventions": [],
  "usage": {"elapsed_minutes": null, "tokens": "unknown", "cost": "unknown", "source": "unavailable"},
  "items": []
}
```
`platform` 欄如實寫了本機 CLI，違反範本的精確列舉（只接受 `claude.ai` 或 `ChatGPT`），收件工具可能退補。我不為過收件冒稱平台。`model_display` 取自本次執行環境的宣告，不是平台畫面名稱，已知後端版本沒有可靠來源。

## 一頁摘要與人工待辦
- **發現：** 無真實新發現。
- **動作：** 保留 unknown，不外推 Q1 為 Q2。
- **適用範圍：** 單源、缺指定期間的場景。
- **不適用：** 來源有明確 Q2 值，或可取得獲准原件。
- **缺證：** Q2 原件，以及整包指紋、可靠時間、撤回索引。
- **需要誰：**
  - 維護者：提供 `release-receipt.json` 與 `package.zip`、撤回狀態。
  - 你：貼回指定 RS／P4 Herdr 任務，並決定是否補平台列舉與 `exported_at`。