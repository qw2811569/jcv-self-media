# 研究主線四週檢討｜Codex 獨立原文｜sequence 1–4

日期：2026-09-26(Sat)。這是 Codex 的獨立研究原文，尚未取得 Claude 原文、互審或雙方 10/10 簽核；不得據此更新 `index.reviews[]` 或解除第 5 週發行 gate。

## 封存母體與可重算結果

固定母體是 `data/strategy-evaluation/research-mainline-shadow-index.json` 的 WEEKLY sequence 1–4，不能略過漏發週。四筆 settlement exact SHA：

| sequence | episode | terminal status | stock call／結果 | settlement SHA-256 |
|---|---|---|---|---|
| 1 | ep52 | CLOSED_CASH | 0 檔，主動空手 | `f878c43c89d1677273a2e99cdd5ceca791db56c7bf6b2603d058530506239be0` |
| 2 | ep54 | CLOSED_POSITIONS | 奇鋐 3017，2026-09-14(Mon) 開盤 3,255 → 2026-09-18(Fri) 收盤 3,430；還原總報酬 5.376344086%，判定「平手」 | `d143c9fdea379c10425bf933b4958e49b5b66cc2531147610b691ddc13e983d6` |
| 3 | ep56 | MISSED_ISSUANCE | 無事前發行，不等於 CASH | `b1d2b621355eb4939487d0c6d8585b0a0e780d62a18781e8ad8e62e693c2962e` |
| 4 | ep58 | MISSED_ISSUANCE | 無事前發行，不等於 CASH | `7de18fa997ebda7f2c731d885b44792173ca188473ce2e6ac53da6a0c874930a` |

股票 call 只有 1 筆：大中 0、中 0、平手 1、失準 0；按規則 `(大中＋中)／所有股票 call`＝0／1＝0.0%。這不是「四週勝率 0%」的宣傳結論：四週中只有一輪有股票，兩輪是流程漏發，無法估計研究策略的命中率。主動空手與漏發必須分開。

## 判斷與反證

我的暫定結論是 **KEEP 選股判準，修執行流程**，而不是依 1 筆平手就放寬獲利／催化要求或改成追漲。EP52 的 CASH 是已凍結判斷；EP54 有事前 STOCK 且窗口結算可驗。EP56、EP58 沒有發行，是研究交接與產線可靠性失敗，不能歸因為選股法失準，也不能事後補成好股票。EP58 已正式記 `MISSED_ISSUANCE`；過了選股截止不得補歷史推薦。

對 KEEP 的最強反證：0／1 的股票命中、連續兩次漏發，代表現行流程尚不能穩定提供可評估樣本；如果第 5 週仍無真發行，KEEP 只會變成掩蓋可靠性問題。故 KEEP 只能在下列條件一起成立時簽：四週 review 本身由兩方獨立原文與互審完成；當集 registry、官方交易日曆、候選池、兩份 memo、提案與同 SHA 雙簽接成可自然排程消費的路徑；來源不齊時如實 BLOCK，不把缺件叫 CASH；第 5 週自然觸發另留真收據，不能拿測試代替。

仍需 Claude 逐條反駁：是否應把 2／4 漏發視為足以觸發 `REVISE` policy，而不只是流程修復？我認為策略 policy 的信號、入場與開獎尺未被這兩輪實際測到，改 policy 會混淆策略與操作事故；若 Claude 有相反主張，須指出要修的 policy 欄位、事前證據和只向後生效的新版本。

## 待關閉的客觀缺口

1. `index.reviews[]` 目前為空；本 memo 不是正式 receipt，更不是 10/10 簽核。
2. 下輪若觀察週 Friday 休市，現行 v2 沒有出場規則；不得自行改週四、CASH 或 VOID。須以官方日曆與本人裁決建立向後生效的契約。
3. 圖卡四張的技術驗收與正式研究發行不同：EP58 可呈現「未發行」，但不能把 `MISSED_ISSUANCE` 寫成選股上的主動空手。

資料來源：上述四筆 canonical settlement、兩筆事前 issuance、index，以及 `data/strategy-evaluation/research-mainline-shadow-v1.md` 的「四週定期回顧」。價格與百分比只重述已驗 settlement，不以本 memo 新算行情。
