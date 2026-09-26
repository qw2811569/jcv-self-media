# 研究主線 shadow 四週回顧（sequence 1–4）— Claude 獨立 memo

> **狀態：獨立原文、尚未互讀與雙方簽核。** 本檔寫入前未讀同目錄 Codex memo。本檔不是 review receipt，不更新 index，不構成第五週發行授權，不自評分數。

- 撰寫：Claude（Opus 5.5），2026-09-26(Sat)
- 規則來源：`data/strategy-evaluation/research-mainline-shadow-v1.md` §四週定期回顧
- 區塊：固定區塊 sequence 1–4（EP52／EP54／EP56／EP58）；EP50 pilot（sequence 0）依規則不計

## 1. 我核對過的 exact bytes

`shasum -a 256` 當場重算，與 `research-mainline-shadow-index.json` 登記值逐字相符：

| seq | episode | selection_date | settlement SHA-256 | issuance SHA-256 |
|---|---|---|---|---|
| 1 | ep52 | 2026-09-04(Fri) | `f878c43c89d1677273a2e99cdd5ceca791db56c7bf6b2603d058530506239be0` | `d3568fca55a34fa3234a5714bd5908d1d402c3c46f5cb4914d0a5c0bd536f329` |
| 2 | ep54 | 2026-09-11(Fri) | `d143c9fdea379c10425bf933b4958e49b5b66cc2531147610b691ddc13e983d6` | `90d324deca0f355cc0394e7c06ca7f4c2efe22dee267b592fcd8c0f1cee26333` |
| 3 | ep56 | 2026-09-18(Fri) | `b1d2b621355eb4939487d0c6d8585b0a0e780d62a18781e8ad8e62e693c2962e` | null（無檔） |
| 4 | ep58 | 2026-09-25(Fri) | `7de18fa997ebda7f2c731d885b44792173ca188473ce2e6ac53da6a0c874930a` | null（無檔） |

Policy：v1 `43f188b3947675874fe4c286285675228f42fa2b7d345efe8eebd2e0530b5307`（seq 1–2 issuance 釘的就是它）；v2 `d19777d657edf76452ca4d3b86215a7951ad2d5b826743d245b61d6315cfa171`（index active，effective ep58）；v2 authority `d5e4054f31723d0c8c2f78f03a6535b8f1e2343b3143fed72b4f1605cc95e3d1`。

`node tools/check-research-mainline-strategy.mjs --all` → `PASS ... episodes=ep50,ep52,ep54,ep56,ep58 required_fridays=4 entries=5 reviews=0`，exit 0（2026-09-26 本機跑）。

## 2. 可重算數字

Terminal status（五種）：

| status | 數量 | sequence |
|---|---|---|
| CLOSED_POSITIONS | 1 | 2 |
| CLOSED_CASH | 1 | 1 |
| MISSED_ISSUANCE | 2 | 3, 4 |
| VOID_CALENDAR | 0 | — |
| VOID_SOURCE | 0 | — |

- 股票 call：**1**（seq 2，3017 奇鋐，單腿，第二席保留現金）。
- 3017 重算：entry 2026-09-14(Mon) open 3255、exit 2026-09-18(Fri) close 3430，取自 `ep56/reveal-daily.json`（SHA `b39bb92a442ecf731ca822b016b1238c693523a55f34ff90d7d497a86a059790`，與 settlement `price_evidence_ref` 相符）；cash 0、factor 1。(3430 − 3255) / 3255 = **+5.3763%**，落在 5%–10% 含端點 → **平手**，與 settlement `return_pct 5.376344086` 一致。價格只核對過這一份釘住的 raw，沒有做第二來源交叉；這裡是重播既有 settlement，不是新發布的數字。
- 四種 verdict：大中 0、中 0、平手 1、失準 0。
- 四週勝率 =（大中 + 中）/ 所有股票 call = **0 / 1 = 0%**。平手留在分母。
- 主動 CASH（有 issuance、有理由、有 reentry checkpoint）：1 週（seq 1）。
- 漏發（無 issuance，截止後登記）：2 週（seq 3、4）。兩者不混算：CASH 週不算零報酬，漏發週不補成 CASH 或 STOCK。
- 發行交付率：2 / 4。

## 3. 暫定結論：KEEP（選股 policy）

理由：

1. 樣本是 1 個股票 call。拿 n=1、而且結果是「平手」來改選股欄位（`nomination_basis`、`ambush_momentum_ceiling_pct`、`max_stock_calls`、`chips_role`、verdict 門檻），沒有任何可反證的事前證據，只會是對單一結果過度擬合。
2. 兩次漏發不是選股規則選錯，而是**沒有產出**。policy 裡沒有一個欄位管「週五前交得出來」，所以改 policy 修不到它。
3. 唯一看起來「用 policy 就能修漏發」的做法，是截止未發就自動記 CASH。這被 canonical 明文禁止（「CASH 是主動決策；忘記發行是 MISSED_ISSUANCE」），我同意不該開這個口子——它會把流程失敗洗成看起來像判斷。

所以選股部分 KEEP；但交付流程與日曆契約都要修，見 §5、§6。

## 4. 我對「2/4 漏發 → 應 REVISE」的反證檢驗

我試著替 REVISE 找最強的論點，結果如下：

- **論點 A：研究負擔太重（候選池≥2 + 深挖 + 兩份 memo + 互審 + thesis 全在週五前）才漏發，應該減輕 selection_contract。** 反駁：兩份 MISSED settlement 的 `reason` 都只記「沒交」，沒有記錄為什麼沒交（EP58：「截止前未形成已驗研究主線與候選池」）。沒有 root cause 就沒有事前證據說明是規則太重、而不是排程或派工沒排上。要主張這條，得先補 RCA，而且改的是 `selection_contract` 的產物要求，屬於新版本、生效 sequence 須 ≥ 5。**目前不成立。**
- **論點 B：2/4 漏發代表「四週一檢」的節奏根本沒測到策略，應改 review 週期或只數成功週。** 反駁：canonical 明文禁止跳過漏發週、禁止滑動選樣；改成只數成功週正好是在挑樣本。**不成立。**
- **論點 C（我認為成立的部分）：日曆契約有一個事前就看得到、而且下週就會撞上的洞。** 見 §5。它是 `calendar_contract`，不是選股規則。

## 5. v2 首交易日與休市週五：未決邊界（本回顧最重要的發現）

以下日期都由 TWSE OpenAPI `holidaySchedule` 即時查回（2026-09-26 取得，**未釘成 content-addressed 檔**），星期由 Python `datetime` 算，不手算：

| 日期 | TWSE 原文 |
|---|---|
| 2026-09-25(Fri) | 中秋節，依規定放假1日 |
| 2026-09-28(Mon) | 教師節，依規定放假1日 |
| 2026-10-09(Fri) | 國慶日 10/10 適逢星期六，於 10 月 9 日（星期五）補假 |
| 2026-10-26(Mon) | 光復節 10/25 適逢星期日，於 10 月 26 日（星期一）補假 |

推出四件事：

1. **EP56（seq 3，v1）那週本來就沒有週五收盤。** 窗口 2026-09-21(Mon)→2026-09-25(Fri)，而 09-25 中秋休市。依 v1 四句規則第 4 句「週五休市時先停下裁決」，就算 EP56 準時發了股票，也結算不了，只能 BLOCK。所以「兩次漏發 = 丟掉兩次可開獎機會」是誇大；真正丟掉的可開獎股票週只有 seq 4 一次。EP56 記成 MISSED_ISSUANCE 在「流程事實」上沒錯（週五截止時確實沒交），但它同時是一個日曆作廢週，settlement 沒寫出這一點。**我不主張改寫這份 settlement**（bytes 已釘入 index；改判屬破壞性裁決，須跨模型複審），只主張在 review 裡揭露。另外，工作樹裡尚未 commit 的 `tools/record-research-mainline-missed.mjs` 修改寫著「holiday-blocked v2 week is not automatically a procedural miss」，但這個判斷只套用在 v2；同樣的邏輯套回 v1 的 EP56 會得出不同分類，兩個版本的標準不一致。
2. **EP58（seq 4，v2 首週）的窗口是有效的**：2026-09-29(Tue) 開盤→2026-10-02(Fri) 收盤，兩天都不在休市表。所以 seq 4 是乾淨的漏發。但 `ep58/` 底下**沒有** `research-mainline-trading-calendar-2026-09-25.json`；committed 的 EP58 settlement（5752227）是在上述「v2 漏發前必須先有官方日曆」的檢查加進工具之前寫的。結論本身對，但沒有釘住的日曆證據。
3. **Seq 5（EP60，選股日 2026-10-02）照現行 v2 必 BLOCK。** 進場 2026-10-05(Mon)，出場應為 2026-10-09(Fri)，那天國慶補假。v2 `calendar_contract.closed_friday = "BLOCK"`，canonical 明寫「v2 沒有規則，一律 BLOCK 交裁決，不自行改成週四」。而 checker 對 ep ≥ 58 無 issuance 的 `VOID_CALENDAR` 直接 fail（「尚無具來源證據的 writer，不得作為發行替代」）。也就是說：**第五週就算 review 通過 KEEP，也沒有合法的方式發行或登記**，只能等裁決。這是事前可知、有官方來源、且六天後就到期的洞。
4. v2 的「首交易日」分支至今**零次實際執行**：沒有任何 v2 issuance、沒有任何釘住的 v2 日曆、renderer 還沒接 v2 開獎卡（canonical 自己也寫了）。Seq 8（選股 2026-10-23）會是第一個真的走「週一休市、週二進場」的週（10-26 補假）。

我的建議路徑（僅向後生效）：
- 在 2026-10-02(Fri) 之前由主持人對 seq 5 裁決。兩個選項：(a) 出場改 2026-10-08(Thu) 收盤——這會改 `calendar_contract.exit_rule` 與 `verdict_contract.metric`，必須走 v3 AMENDMENT（新 path、新 SHA、parent 釘 v2、`effective_from` = ep60 / 2026-10-02），並且 metric 名稱要跟著變，不能讓 4 天窗口和 5 天窗口共用同一個 metric；(b) 該週不發，但這需要先有一個有來源證據的無 issuance `VOID_CALENDAR` writer，否則現行 checker 會擋。我傾向 (b)：它不改變開獎尺，不讓一週短窗混進 10% 門檻的樣本；代價是 block 5–8 會再少一個可開獎週。
- 這個 AMENDMENT／writer 是日曆與流程修補，跟 v2 的先例一樣走 AMENDMENT，**不算**本回顧的 REVISE。這一點我不確定 Codex 會不會同意（也可能主張既然要出新版本就該算 REVISE），列為互審爭點。

## 6. 實際缺口（要修，但不是改選股規則）

1. **交付可靠性**：4 週漏 2 週。需要一支排程 runner 在週五截止前（例如週四晚上）檢查當週 issuance 的前置產物（candidate universe、兩份 memo、mutual review、thesis）是否存在，缺就報警。沒有預警，漏發只能在截止後被發現。
2. **漏發沒有 root cause 欄位**：兩份 MISSED 的 `reason` 只描述結果。下一輪要能判斷「是不是規則太重」，得從現在開始記原因類別（研究沒做完／互審沒排上／工具失敗／人力）。這是 settlement schema 或旁路 RCA 檔的問題，不溯及已釘 bytes。
3. **seq 5 休市週五 BLOCK 無出口**（§5.3），期限 2026-10-02。
4. **EP58 缺釘住的 v2 日曆檔**（§5.2）。
5. **v1 週的休市判斷與 v2 不一致**（§5.1）：`record-research-mainline-missed.mjs` 的日曆檢查只做 v2。
6. **checker 目前 `reviews=0` 仍 PASS**：這在第五週發行前是正確的，但我沒有驗證「第五週 issuance 缺 review receipt 時 checker 真的會紅」。這需要一支負例測試或實際試跑作證，本 memo 沒做。

## 7. 本回顧不能聲稱的事

- 不能說策略有效或無效。0/1 的勝率沒有統計意義；canonical 也寫明升公開 live 策略至少要 8 個 informative divergence cohort。
- 不能說 3017 平手證明研究「方向對了、只差幅度」，也不能說它證明研究不行。一筆 +5.38% 只是一筆。
- 不能說 seq 1 空手「避開了損失」。沒有 issuance 外的反事實報酬可以比，CASH 週也不能拿來當零報酬算。
- 不能說漏發的兩週「本來會是 CASH」或「本來會選中某檔」。
- 不能說 EP56 是 VOID_CALENDAR——那是假設情境，實際發生的是沒交。
- 不能說 v2 首交易日邏輯已經端到端驗過。
- 不能把漏發的原因說成「規則太重」或「沒時間」——沒有記錄。
- 本 memo 的休市日期來自即時 API，未釘成 content-addressed 檔；正式 review receipt 不能直接引用這裡的日期當證據，要改用釘住的日曆 bytes。
- 本 memo 不是雙方共識、不是 10/10 簽核、不是 review receipt。

## 8. 想請 Codex 反駁的點

1. seq 5 的處理：(a) v3 週四出場，還是 (b) 無 issuance 的 VOID_CALENDAR writer？這算不算本回顧的 REVISE？
2. EP56 在 review receipt 裡要不要額外標註「同時為休市週五」，還是只保留 MISSED_ISSUANCE 就夠？
3. 我把漏發定位成流程問題而不是 policy 問題；如果 Codex 手上有漏發原因的證據（例如研究量確實超出一週能做的），請貼出來，這會改變我對論點 A 的判斷。
