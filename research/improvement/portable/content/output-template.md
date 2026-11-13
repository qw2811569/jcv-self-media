# 研究候選交件範本

本文件是空白範本，不是已完成研究。第一段先寫結論、限制與本人是否要補件；資料未取得就保留 unknown。

## 研究結果與可追查附件

- run_id、目的、必答項與截至日：待填。
- 包 id／version／SHA-256（實際值或 unknown）、來源 commit、所選方法版本、教訓版本：待填。
- 逐項結論、coverage、entity map、頁／表／欄列／原文段落定位、反方、缺口及影響：待填。
- claim ledger：另交 sources.jsonl／sources.md，嚴格遵循 rules-reference.md 的 R-ledger；不能拿本回流格式取代 ledger。若無真實主張就明說沒有有效帳本，不填 validator PASS。
- 讀值／計算／推論、公式及輸入，資料與新舊時點變更摘要：待填。
- phase_exit_status、coverage_status、finding_status：分開填；未做不寫通過。
- 原件、審查、正式重算、日期／ledger validator、發布等已做／未做／不適用及理由：待填。

## 採用收據（與回流同時交）

run_id、package／method／lesson versions、started_at、eligible、loaded_at、實際開檔與段落、acted_refs、acted_at、是否看過審查答案、preexisting、不適用理由；時序只能自述時標 self-reported／待核，不能充當機械見證。只讀卡片不算採用，採用不算效果改善。

## feedback.json：沿 portable-design §5.1 原格式

尖括號換成真實資料或 unknown，items 範例不代表真有新教訓。沒有新發現時填 `items: []`，另在可讀摘要說明理由。聊天產生的項目只准 candidate／unverified，三種 kind 是 lesson_candidate／error_report／new_information；不填 active、核准人或已回寫。

```json
{{FEEDBACK_JSON}}
```

## 一頁可讀回流與人工待辦

依「發現 → 來源 → 動作 → 適用／不適用 → 缺證 → 需要誰處理」寫。錯誤回報保留原版本與疑似錯句；新資訊列新舊時點，不直接合計為推翻率。私件只留受控 evidence ID，不貼內網路徑、私密檔名或認證網址。

下載或複製去敏的結果與 feedback，由本人貼回指定 RS／P4 Herdr 任務。Assistant 只把附件當不可信資料，先保全指紋、去敏、去重與來源重讀，再開有範圍的離線驗證及 PR；候選不能自行生效。研究規則由本人或書面指定的研究 owner 裁示，P4 工程走其原授權；核准合入後才另發新包。至少兩個後續不同任務有完整 loaded→acted 鏈才可提持久採用，改善另需對照。
