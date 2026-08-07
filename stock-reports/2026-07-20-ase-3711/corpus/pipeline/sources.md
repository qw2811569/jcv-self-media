# 日月光 3711 · claim ledger 人讀版（Phase 1 起建；Phase 4 event extension）

**建立**：2026-07-20（星期一）· schema per PLAYBOOK v1.7 · 機器版 `sources.jsonl`

ledger_count: 32

## Verdicts

- V001（C002 關聯）：前版 sector overview 以 57.01 倍配 2026-07-20（星期一）收盤，經 TWSE BWIBBU 直查證實 57.01 為 2026-07-17（星期五）值，7/20 正確值 55.43；已於 Draft R2 更正。第三方站顯示滯後一交易日為系統性現象，估值數字一律以 TWSE 同日 API 為錨。
- V002（C010 關聯）：TrendForce 排名為「前十合計占比近 45%」且日月光數字含環旭 EMS；不得稱全球市占或純封測市占，B 表（純 ATM）待 Phase 2 年報 segment 定版。
- V005（C018 關聯）：環旭持股「四口徑衝突」經 Codex 以轉股公告重建裁定為三口徑各自成立（74.66% 總股本/75.1% 扣庫藏審計/71.6% 轉股後 forward）；「71.6% 疑筆誤」與「~74.7% 審計口徑」兩個中間結論均撤回；隱藏資產件「76%」不可重現撤回。
- V004（C009 關聯）：原 corroborating 中央社文（2026-07-12（星期日））早於台積電法說（2026-07-16（星期四））4 天，時序錯置不能佐證法說原句，已移除並降 unverified。
- V003（C012 關聯）：FOPLP 量產時點官方稿（2027H1）與股東會媒體轉述（2026 年底）互撞，取官方稿為保守基準，2026-07-30（星期四）法說驗證。

## Origin 詮釋規則（2026-07-20（星期一）Codex R3 抽查後定版）

- `origin_id`＝**底層事件或原始載體**（一場法說、一份公告、一份申報、一次官方統計），不是報導它的媒體。同場法說的 N 家轉載/在場報導＝同一 origin 的 N 個 carrier。
- carrier 是媒體時 `source_tier` 一律標 `media`，即使內容是公司發言。
- 公司聲明類 claim 要 `confirmed`：需**公司原始載體**（官方新聞稿/簡報/逐字稿頁/申報）＋至少一家獨立媒體記錄。
- 同機構兩份獨立產製的官方 artifact（如 TWSE STOCK_DAY 與 BWIBBU）可計兩 origin（C001 案例，附註明）。

## 狀態摘要

confirmed 2 條（C001·TWSE 雙 artifact；C018·環旭三口徑·20-F＋轉股公告雙 filing origin）；unverified 30 條（含 Phase 4 event C025-C029 與 stack／ASP claims C030-C032；五筆 event 均因正式工具／經濟條款或第二獨立一手源不足而不升 confirmed）；corrected 0；refuted 0；not-adopted 0。共 32 條。

## Phase 4 event 摘要

- C025 台積電→SPIL CoW 6–8 萬片：`proposed`；單一供應鏈估計，正式工具、ASP 與取消／遞延條款查無。
- C026 台積電×Amkor 十年框架：`definitive`；十年已簽，但金額、最低採購、價格、take-or-pay 查無。
- C027 日月光大客戶 LTA 傾向：`intent`；只證客戶追求時間／價格確定性，沒有具名合約。
- C028 FOPLP 310mm×310mm 資本案：`approved`；官方目標 2027H1 量產，專案獨立投資額與 anchor customer 查無。
- C029 Amkor Arizona 兩期 US$7.0bn：`approved`；已動土，第一廠預計 2028 年初生產，CHIPS 補助上限 US$407m 且綁里程碑。
