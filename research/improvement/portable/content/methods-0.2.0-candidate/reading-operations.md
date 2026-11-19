---
method_id: reading-operations
method_version: 0.2.0-candidate
status: candidate
validation_result: readback-comparison-only；底層仍是 execution-observations-only
based_on: reading-operations 0.1.0
source_repo: qw2811569/jcv-self-media
source_commit_sha: {{SOURCE_COMMIT}}
---

# 讀檔操作注意事項（pattern 格式候選）

## 先做這段：必讀、停止、必答

**必讀（缺一份就停）：** START-HERE.md → 本卡 → 你這次要用的每一個附件或 knowledge.md 段落（逐一實際打開，不只看檔名）→ self-check.md 的「載入」項。

**停止條件（任一成立：停止完整遵循宣稱，交回讀到哪裡與缺口）：**

1. 必讀檔或必要段落找不到、打不開，或只看到目錄沒看到內容。
2. 發現上下文被壓縮、前面讀過的內容想不起原文，或附件被截斷。
3. 要讀的是圖或 PDF 頁，但實際只開到衍生檔或文字轉寫。

**必答（交件前列出）：** 實際打開的檔名／段落與行號範圍；打不開或沒讀的範圍及影響；讀取錯誤原文。

## 這張卡是什麼

**這是怎麼讀檔的操作注意，不是研究規則變更。** 底層四項注意是特定 CLI／工具組態的實測，不是 claude.ai／ChatGPT 的已驗能力，更不是核准教訓。本版只補作用力、失敗樣態、驗證與關係，未證改善。

| 注意事項 | 實測來源 | 限制 |
| --- | --- | --- |
| 角色可讀路徑清單：明列每件完整相對路徑，先逐檔實開，不只列目錄。 | `research/experiments/2026-11-harness-r1/rs12/README.md`〈正式交接在哪裡失敗〉 | 找不到必要檔即停止。 |
| PDF 不帶 pages：該組態先用不帶 pages 的原生入口；要圖時另核同一原件頁圖。 | `research/experiments/2026-11-harness-r1/rs11/README.md`〈保留的失敗與修正〉 | 這是 Claude Code Read 參數；網頁上傳沒有這個參數。 |
| 大檔切段＋目錄照需要讀：串接 bytes 必與原全文相同。 | `research/experiments/2026-11-harness-r1/rs14/README.md`〈封包與公平性界線〉 | 不能改數字、挑答案段或省必答項。 |
| 上下文上限：不要一次灌入所有全文，逐段驗缺漏。 | `research/experiments/2026-11-harness-r1/rs13/README.md`〈最後獲准驗收的實際結果〉 | 官方上限、模型與帳號各異。 |

## 作用力（為什麼會拉扯）

| 拉扯 | 這張卡選哪邊 |
| --- | --- |
| 一次讀完全部比較省事 vs. 上下文有上限 | 分段讀；寧可多一輪，也不要假裝讀完。 |
| 看到目錄就當讀過 vs. 逐檔實開 | 逐檔實開；只列檔名不算讀過。 |
| 回答要流暢 vs. 承認漏讀 | 承認漏讀；漏讀時用摘要補「原文已讀」是錯的。 |

## 失敗樣態與反例（只取真實紀錄）

| 真實失敗 | 出處 | 這張卡怎麼防 |
| --- | --- | --- |
| 只附一個 knowledge.md，模型卻去開 START-HERE.md 等分檔，兩次 File does not exist。 | `research/improvement/portable/rehearsals/2026-11-14/README.md` 檢查表（首跑）。0.1.1 起 Project 指示說明檔名是段落標記後，修正版觀察到零次。 | 先認清附件長什麼樣：knowledge.md 裡 `<!-- FILE: … -->` 是段落標記，不是能另開的檔。 |
| 正式 packet 沒有逐檔可讀路徑，Read 不能列目錄，回 EISDIR。 | `research/experiments/2026-11-harness-r1/rs12/README.md`〈正式交接在哪裡失敗〉 | 停止條件 1。 |
| 指定 pages 的 PDF 渲染失敗；另一次 dry-run 誤帶 pages，原判定後來更正。 | `research/experiments/2026-11-harness-r1/rs11/README.md`、`rs13/README.md`〈先前疏漏、更正與授權鏈〉 | 停止條件 3；讀不到圖層就停受影響讀值。 |
| 整段全文過大，完整讀取驗收失敗。 | `research/experiments/2026-11-harness-r1/rs13/README.md`〈最後獲准驗收的實際結果〉 | 停止條件 2；分段讀。 |

反例：「只有目錄、工具不能列檔，但我大概知道裡面寫什麼，照記憶作答」——應輸出「缺完整相對路徑，BLOCKED，請保管者補清單」。

## 驗證（交回後怎麼查）

| 要查的事 | 開發機收件端的固定檢查 | 只能人工 |
| --- | --- | --- |
| 交回能被解析（例如沒有夾雜前言導致 JSON 讀不到） | intake：`invalid_json_or_structure`（11/19 第 1 步第一次貼回就因夾帶前言被拒） | — |
| 交件裡引用的 claim／缺口真的存在 | G3：`G3.dangling_ref`、`G3.dangling_gap_ref` | — |
| 模型真的打開了它說讀過的檔 | 沒有：聊天端讀檔紀錄是自述 | 比對引用原文是否逐字出現在附件；CLI 彩排可看工具紀錄 |
| 讀回必讀清單與停止條件 | 本版的讀回測試只在開發機跑，計分規則固定（說明不在本包內） | 網頁版平台的實際載入 |

F1～F3 不檢查讀檔行為；這張卡大部分只能人工或讀回測試看。

## 與其他卡的關係

- **preexisting-evidence（後做）**：這張卡確認讀得到，那張卡才開始取證。
- **offline-comparison（不要混用）**：讀得到不代表隔離通過；切段成功不證比較或全文理解。
- **self-check.md（載入項）**：「列本案必讀檔，引用每張所選卡的停止條件與一段原規則」就是這張卡的出口。
