# 日月光投控 3711 · Phase 4 消息面合約經濟學

**版本**：Draft R1 · 2026-07-20（星期一）  
**Ground truth**：`sector-overview.md`、`company-deep-dive.md`、`pipeline/data-lock.json`  
**宣稱分層**：〔申報〕＞〔公司原文〕＞〔多源〕＞〔單源〕＞〔估計〕＞〔假說〕；未揭露直接寫〔查無〕  
**Phase exit**：**ACCEPTED-PARTIAL**。五筆事件均已落 event ledger；但台積電→矽品正式訂單、日月光大客戶 LTA 條款、CoW-only ASP、FOPLP 專案獨立投資額均未公開，不能把片量或產能表態當成已簽 backlog。

## 0 · 結論先行

1. **矽品 6–8 萬片不是一個可直接塞進營收的數字。** 以「完整 CoWoS 每片約 US$10,000」的產業 proxy 為上限，再對 CoW-only 價值捕獲做 25%／40%／60% haircut，並納入 ramp 稼動與良率後，本稿估得年營收約 **新台幣 30／66／130 億元**，歸母 EPS 約 **0.06／0.19／0.48 元**〔估計〕。它是可見增量，但單靠這一筆不足以支撐目前整體重估。
2. **矽品為日月光投控 100% 子公司。** 此橋不扣「矽品層 NCI」；只扣營業成本、費用與所得稅。歸母 EPS 分母採 data-lock 的流通在外股數 **4,380,856,582 股**。
3. **台積電×Amkor 的十年案是已簽 framework，不是已揭露的 take-or-pay backlog。** 它證明台積電願意把 OSAT 合作制度化，但金額、量、價格、最低採購與取消條款全查無；且產能位於亞利桑那、首廠預計 2028 年初生產，不能直接反推 2026 年台灣矽品掉單。
4. **日月光「大客戶長約化」目前只到需求偏好／談判方向。** 公司法說談到客戶重視供應時間與價格確定性，但沒有具名客戶、合約年限、預付款、capacity reservation、最低量或取消費。故 stage 只能列 `intent`，不能列 `definitive`。
5. **FOPLP 是資本選擇權，不是當期營收。** 官方只確認 310mm×310mm 線預計 2027 年上半年量產，未揭 FOPLP 專案獨立投資額；在裝機、客戶驗證、良率與量產驗收完成前，不認列產品營收。

## 1 · 事件 ledger（PLAYBOOK 紀律 #6）

> stage 僅用 `intent / proposed / definitive / approved / closed / recognized`。六欄中的「amount」是合約或資本工具的金額／量，不拿產能、補助與營收互相代稱。

| instrument | amount | conditions | stage | recognition | entity |
| --- | --- | --- | --- | --- | --- |
| **CoWoS CoW 委外訂單／產能配置**〔單源·供應鏈估計；來源只標 2026 年，精確日未公告〕。正式工具名稱查無；不得自行稱 LTA 或 take-or-pay。 | 矽品 **6–8 萬片／年**〔估計〕；完整合約值、單價與付款條件查無。 | 客戶 qualification、良率、交期、價格、最低量、取消／遞延、良品責任均查無。主橋把片量視為名目配置，再乘 ramp 稼動與良率。 | `proposed`；未見台積電或日月光正式確認。 | 矽品完成 CoW 加工且客戶驗收後才認服務營收；因矽品 100% 持有，該服務損益無矽品層 NCI。若 6–8 萬已是實際 wafer starts，應移除稼動 haircut，見 §3.4。 | **台灣積體電路製造股份有限公司 → 矽品精密工業股份有限公司（SPIL；日月光投控 100% 子公司）** |
| **十年 advanced packaging and testing procurement framework**〔公司原文·2026-06-16（星期二）〕；2024-10-04（星期五）MOU 的後續 definitive agreement。 | 年限 **10 年**；金額、量、單價、預付款、最低採購、take-or-pay 查無。 | 官方只說台積電將向 Amkor 採購先進封裝與測試並共同擴充產能；技術移轉、產品別、客戶別、取消／遞延與稼動保證查無。 | `definitive`；已簽 agreement，但經濟條款未揭露。 | Amkor 交付並驗收封裝／測試服務時認列營收；簽約本身不等於十年營收一次入帳。 | **Taiwan Semiconductor Manufacturing Company Limited ↔ Amkor Technology, Inc.**；服務地理重心為 Arizona。 |
| **大客戶長約／capacity reservation 傾向**〔單源·2026-04-29（星期三）法說載體〕。公司沒有為工具命名；LTA 僅是本稿分類。 | 具名客戶、年限、金額、片量、deposit、prepayment 均〔查無〕。 | 公司只說客戶希望精確掌握 wafer、substrate、packaging、testing 的時間與價格；是否不可取消、是否保量保價、是否共擔 capex 全查無。 | `intent`；只證需求偏好與談判方向，未證任何一紙 definitive LTA。 | 若未來簽約，預收／訂金不等於產品營收；仍以封測服務履約與驗收為認列點。現階段 backlog 增量記 **0**。 | **日月光投控 ATM／LEAP 業務 ↔ 匿名 AI／HPC 大客戶**；法律客戶實體查無。 |
| **310mm×310mm FOPLP 自動化產線資本案**〔公司原文·2026-05-26（星期二）〕。 | FOPLP 專案獨立投資額〔查無〕；不得把集團 2026 capex 逾 US$8.0bn／股東會 US$8.5bn 口徑全部歸給此線。 | 完成裝機、自動化、客戶 qualification、良率與量產驗收；官方量產目標為 2027 年上半年。2026 年底「投產」媒體口徑只作試產 working reconciliation。 | `approved`；公司已公告建線與量產目標，但未到 `recognized`。 | 設備達可供使用狀態後開始折舊；產品通過量產驗收、出貨後才認列營收。面板面積與材料利用率改善只是單位成本機制，不是收入保證。 | **日月光半導體製造股份有限公司／日月光投控**；實際承作廠別與專案 SPV 查無。 |
| **Arizona 兩期先進封裝與測試園區＋CHIPS 補助**〔公司原文＋美國官方〕。 | 兩期總投資 **US$7.0bn**；原第一期約 **US$2.0bn**；CHIPS 直接補助上限 **US$407m**，按里程碑撥款。補助不是客戶營收。 | 第一廠預計 2027 年中完工、2028 年初生產；撥款綁 construction／technology／production／commercial milestones。成本、時程、規格與最終銷售均有未達風險。 | `approved`；2025-10-06（星期一）已動土，尚未生產。 | 廠房設備可使用後折舊；政府補助依適用會計政策與達標進度處理；Apple／NVIDIA／TSMC 相關服務須待實際履約才認營收。 | **Amkor Technology, Inc.／Amkor Technology Arizona, Inc.**；Apple、NVIDIA 為官方稿列示 key customers，TSMC 為鄰近前段與合作方。 |

## 2 · 五筆事件的經濟含義

### 2.1 台積電→矽品：先問「買哪一段」，再問「幾片」

- 6–8 萬片的分母是 **CoW wafer-start 名目量**〔單源估計〕，不是完成的 CoWoS package，也不是日月光集團全部 LEAP 片量。
- CoW-only 的 revenue owner 是實際執行 CoW 加工並開票的矽品；台積電若仍以 turnkey 對終端客戶開票，矽品只認 subcontract service fee，不取得完整 CoWoS ASP。
- 取消與遞延選項查無。合約若可自由延後，所謂「片量」比較像 capacity intent；若有不可取消 capacity reservation／預付款，才更接近可估 backlog。現況只能採前者。

### 2.2 台積電×Amkor：制度化合作是真，十年營收鎖定是假

- [共同新聞稿](https://ir.amkor.com/news-releases/news-release-details/tsmc-and-amkor-technology-announce-long-term-partnership)明定十年，以及「台積電向 Amkor 採購先進封裝與測試服務」的方向，足以把 stage 定為 `definitive`。
- 但新聞稿沒有金額、年量、package mix、價格、最低採購、take-or-pay 或 termination fee。十年是**合作框架期限**，不是十年固定營收。
- 此案的真正護城河是地理配套：Amkor Arizona 與 TSMC Arizona 相鄰，可把美國前段晶圓接到美國封裝測試。這個條件短期不會由台灣產能一比一替代。
- 對日月光的反證不是「Amkor 獨拿全球委外」，而是：台積電已示範願意用長約把特定地區 OSAT 產能制度化。若日月光只剩口頭 tightness、沒有具名工具與條件，其訂單耐久度折價應高於 Amkor。

### 2.3 日月光大客戶 LTA：目前不能放進 backlog

- 2026-04-29（星期三）法說可確認的是：產能趨緊時，客戶重視 wafer／substrate／packaging／testing 的**時間與價格確定性**；這支持長約化方向。
- 查無：客戶名稱、期限、commitment volume、價格公式、原料 pass-through、預付款、capacity reservation、取消費、延遲賠償、良率責任。
- 因此本 Phase 對 LTA 的財務處理是：**backlog=0、premium=0；只列待開獎條件**。第一個可升級觸發點，是公司揭露「具名工具＋年限或保量條款＋履約起始日」。

### 2.4 FOPLP：單位經濟看面積利用率，合約經濟看誰承諾量

- [日月光官方稿](https://www.aseglobal.com/press-room-ch/310x310/)確認面板可用面積 96,100mm²、相容 FOCoS 與 FOCoS-Bridge，訴求較高 throughput、較短 cycle time 與較佳材料利用率。
- 單位成本方向可寫成：`單位良品成本 =（折舊＋材料＋人工＋耗材＋報廢）÷ 良品 package 數`。面積較大只改善分母潛力；若翹曲、對位或良率不達標，優勢會被報廢與折舊吃掉。
- 專案金額與客戶承諾量查無，所以不能拿集團 capex 比例替代 FOPLP 專案 IRR。收入 owner 是日月光自有 FOCoS/FOPLP 平台，但必須等客戶選用、量產驗收與出貨。

### 2.5 Amkor Arizona 對照：補助降低資本負擔，不替代訂單

- [Amkor 2025-10-06（星期一）官方稿](https://ir.amkor.com/news-releases/news-release-details/amkor-technology-breaks-ground-new-semiconductor-advanced)把投資由第一期約 US$2.0bn 擴到兩期 US$7.0bn；第一廠預計 2028 年初生產，key customers 列 Apple 與 NVIDIA。
- [美國商務部 2024-12-20（星期五）公告](https://www.commerce.gov/news/press-releases/2024/12/biden-harris-administration-announces-chips-incentives-award-amkor)的 CHIPS 直接補助上限 US$407m，按建設、技術、生產與商業里程碑撥款。以目前已公告上限計，即使全數取得，也只約占 US$7.0bn 擴大計畫的 5.8%〔估計〕；主要風險仍由 Amkor 資本與客戶量承擔。
- 對日月光的可比點不是總金額，而是「capex＋政府補助＋前段夥伴＋anchor customers＋十年採購框架」五件套。日月光 FOPLP 目前公開面只有 capex／技術／時程，缺 anchor volume 與合約條款。

## 3 · 委外量化橋：SPIL 6–8 萬片 → 營收 → 歸母 EPS

### 3.1 CoW-only ASP proxy

- 可引用的完整 CoWoS proxy：2026-04-28（星期二）TrendForce News 轉述產業消息，單片完整 CoWoS wafer ASP 約 **US$10,000**〔單源·非台積電牌價〕。
- **CoW-only 公開 ASP 查無。** 本稿不把完整 US$10,000 套給矽品，而是自建價值捕獲率：Bear 25%／Base 40%／Bull 60%，得到 **US$2,500／4,000／6,000 per nominal CoW wafer**〔估計〕。60% 已是偏積極上緣；完整 turnkey ASP 仍留給掌握 interposer、oS、substrate coordination 與客戶介面的 owner。

### 3.2 公式與 locked inputs

```text
有效認列片數 = 名目委外片量 × ramp 稼動率 × 良率
年營收（TWD） = 有效認列片數 × CoW-only ASP（USD）× 29.2 TWD/USD
歸母淨利增量 = 年營收 × 增量 EBIT margin ×（1 − 20% 稅率）
歸母 EPS 增量 = 歸母淨利增量 ÷ 4,380,856,582 流通在外股數
```

- 匯率 **29.2 TWD/USD**、流通在外股數 **4,380,856,582 股**：取自 `pipeline/data-lock.json`〔估計鎖值／申報〕；EPS 為靜態股數敏感度，不預測後續庫藏股或稀釋。
- 稅率 **20%**：取 1Q26 法說實績〔公司原文〕。
- 增量 EBIT margin 12%／16%／20%：〔估計〕。Base 略高於 1Q26 ATM 營業利益率約 14.1%，反映 CoW 高值 mix；Bull 需要價格與良率同時兌現。

### 3.3 Bear／Base／Bull inputs

| 假設 | Bear | Base | Bull | 宣稱層級 |
| --- | ---: | ---: | ---: | --- |
| 名目委外片量 | 60,000 | 70,000 | 80,000 | 〔單源估計〕範圍；中點為本稿估計 |
| CoW-only ASP（USD／片） | 2,500 | 4,000 | 6,000 | 〔估計〕；完整 CoWoS US$10,000 proxy 的 25%／40%／60% |
| ramp 稼動率 | 75% | 85% | 95% | 〔估計〕 |
| 良率 | 90% | 95% | 98% | 〔估計〕 |
| 增量 EBIT margin | 12% | 16% | 20% | 〔估計〕 |
| 稅率 | 20% | 20% | 20% | 〔公司原文〕1Q26 實績 |

### 3.4 結果

| 結果 | Bear | Base | Bull |
| --- | ---: | ---: | ---: |
| 有效認列片數 | 40,500 | 56,525 | 74,480 |
| 年營收（USD mn） | 101.25 | 226.10 | 446.88 |
| 年營收（TWD bn） | **2.96** | **6.60** | **13.05** |
| 歸母淨利增量（TWD bn） | 0.28 | 0.85 | 2.09 |
| 歸母 EPS 增量（TWD／股） | **0.06** | **0.19** | **0.48** |
| 占 2026 LEAP >US$3.5bn 目標 | 2.9% | 6.5% | 12.8% |

**口徑敏感度**：主表把 6–8 萬片視為「名目配置／產能獎勵」，所以另乘 ramp 稼動。若原始供應鏈數字其實已是**實際 wafer starts**，移除稼動率後，Bear／Base／Bull EPS 約為 **0.09／0.23／0.50 元**〔估計〕。這個差異說明 source denominator 必須在正式訂單出現時優先重查。

### 3.5 三條收入來源分帳（防重複計算）

| 收入來源 | 誰下單／誰付錢 | 技術與 invoice 邊界 | 本橋是否估值 | anti-double-count 規則 |
| --- | --- | --- | --- | --- |
| **A. 台積電委外** | 台積電向 SPIL／ASE 採購服務 | 台積電保有 CoWoS platform／終端 turnkey 關係；SPIL 只認實作段 service fee | **是**；只估 6–8 萬 CoW 名目量 | 不再套完整 CoWoS ASP；也不把同筆片量加到 B 或 C |
| **B. 客戶直下** | fabless／CSP 直接向 ASE／SPIL 採購 oS、測試或非 FOCoS 客製段 | 客戶是 contract counterparty；台積電可能只供前段 wafer／interposer | **否**；公開量、ASP、客戶與條款查無 | 本列明確排除 FOCoS 平台收入；不得用 A 的片量代理 |
| **C. ASE 自有 FOCoS／VIPack** | 終端客戶直接採購日月光自有方案 | 日月光掌握 FOCoS／FOCoS-Bridge 平台，可捕獲更完整的封裝／測試價值 | **否**；公司只揭 LEAP 總目標，FOCoS 分項查無 | 不與 B 重疊：凡以 FOCoS 平台開票一律歸 C；不拿台積電 CoWoS 片量換算 |

> **總帳規則**：A/B/C 都可能已包含在 2026 LEAP >US$3.5bn 目標內。§3 的 A 橋是「LEAP 內部來源歸因／上行敏感度」，**不是**在 LEAP 目標上再加 US$0.10–0.45bn。

## 4 · SoIC／CoWoS stack map（Phase 2 defer 補齊）

> 名稱防混淆：SoIC 的 `CoW` 是 front-end 3D hybrid-bonding chip-on-wafer；CoWoS 的 `CoW` 是 chip-last 將 logic／HBM 放到 interposer wafer。兩者同縮寫、不同製程與 revenue pool。SoIC 晶片「可以」再進 CoWoS，不代表每個 CoWoS 都含 SoIC。

| 製程格 | TSMC 自製／平台 | OSAT 委外 | ASE 自有方案 | 量產狀態（截至 2026-07-20（星期一）） | revenue owner |
| --- | --- | --- | --- | --- | --- |
| **SoIC-X CoW／WoW**（front-end 3D stacking） | TSMC-SoIC 官方平台；SoIC-X CoW 已量產，WoW 已完成 qualification／應用導入 | **ASE 承接查無**；不得把「CoW 委外」新聞誤套到 SoIC | 無一比一 SoIC 替代宣稱；ASE 有 2.5D／3D 能力但非 TSMC SoIC | TSMC 年報：SoIC-X CoW 2023 已量產；SoIC die stack 可再進 CoWoS | TSMC；ASE 因承接證據查無，**不分配 revenue**（不等於證明為零） |
| **CoWoS CoW**（chip-last on interposer wafer） | CoWoS-S／R／L 為 TSMC proprietary platform，自製仍是基礎供給 | Amkor／SPIL 委外量為供應鏈估計；SPIL 6–8 萬片未獲官方確認 | FOCoS-CL／FOCoS-Bridge 是**競爭／替代平台**，不是 TSMC CoWoS 授權名稱 | TSMC CoWoS 已量產；SPIL 事件只列 `proposed` | TSMC 認 turnkey 收入；委外時 SPIL 只認 CoW service fee |
| **oS**（wafer assembly on organic substrate） | TSMC 可自製或以 turnkey 身分統籌採購 | 日月光法說口徑的 LEAP 已含 wafer-on-substrate，屬 CoWoS 一環〔單源法說載體〕 | FOCoS／FOCoS-Bridge 亦可接 substrate，平台 owner 為 ASE | oS 服務已量產；但 TSMC 委外／客戶直下分項收入查無 | 依 contract counterparty：TSMC turnkey，或實際承作的 ASE／SPIL |
| **final test／CP／WAT** | TSMC turnkey 可統籌；是否自測依產品與合約 | ASE LEAP 含測試且 probing 需求強，但「特定 CoWoS final test 歸 ASE」官方句查無 | ASE 自有 wafer sort／final test 服務，可接 FOCoS 或其他客製 package | 測試服務量產；CoWoS 專屬配置與 ASP 查無 | 實際測試與開票者；未具名時不分配 revenue |

官方技術錨：TSMC 將 [SoIC](https://3dfabric.tsmc.com/english/dedicatedFoundry/technology/SoIC.htm) 定義為 wafer-level 3D IC stacking，並明說 SoIC integrated chips 可再以 CoWoS 封裝；[CoWoS](https://3dfabric.tsmc.com/chinese/dedicatedFoundry/technology/cowos.htm) 則是 CoWoS-S／R／L 的 back-end 2.5D 平台。日月光 oS、FOCoS 與 stage 以 `company-deep-dive.md` 為 ground truth。

## 5 · 合約開獎牌與反駁

### 可把 `intent/proposed` 升級成 `definitive/recognized` 的證據

1. 台積電或日月光具名宣布 SPIL CoW 工具、年限、量與履約起始日。
2. 揭露 CoW-only ASP／價格公式，或至少能以 segment revenue 與實際良品片數反推。
3. LTA 出現 capacity reservation、預付款、最低量、take-or-pay、取消／遞延費任何一項。
4. FOPLP 揭露 anchor customer、qualification 完成、良率、量產出貨與專案獨立 capex。
5. 2026 LEAP 實績拆出 A／B／C 三來源，能證明 §3 不是在既有目標內重複計價。

### 我反駁兩個常見解讀

- **反駁「Amkor 簽十年＝日月光被排除」**：公開合約只鎖 Arizona 合作框架，沒有全球排他條款；日月光在台灣 oS 與自有 FOCoS 的能力不會因此歸零。真正的負面訊號要看台積電是否把新增**絕對委外量**與價格轉向 Amkor，而不是只看年限標題。
- **反駁「6–8 萬片＝完整 CoWoS US$6–8 億營收」**：這把 CoW service fee 與完整 turnkey ASP 混為一談，也忽略 ramp、良率與 contract counterparty。按本稿 CoW-only 橋，合理量級是 US$1.0–4.5 億營收、EPS 0.06–0.48 元〔估計〕，不是 `片數 × US$10,000` 的直乘標題數。

## 6 · 來源與 freshness

- 台積電×Amkor 十年合作：[Amkor／TSMC 共同新聞稿](https://ir.amkor.com/news-releases/news-release-details/tsmc-and-amkor-technology-announce-long-term-partnership)，2026-06-16（星期二）。
- Amkor Arizona US$7.0bn 兩期案：[Amkor 官方](https://ir.amkor.com/news-releases/news-release-details/amkor-technology-breaks-ground-new-semiconductor-advanced)，2025-10-06（星期一）。
- Amkor CHIPS award：[U.S. Department of Commerce](https://www.commerce.gov/news/press-releases/2024/12/biden-harris-administration-announces-chips-incentives-award-amkor)，2024-12-20（星期五）。
- FOPLP 310mm×310mm：[日月光官方](https://www.aseglobal.com/press-room-ch/310x310/)，2026-05-26（星期二）。
- 客戶確定性／稅率／稼動：[ASE 1Q26 earnings-call transcript 載體](https://earningscalls.dev/transcripts/ase-technology-holding-co-ltd_3711_earnings_call_transcript_2026-04-29)，2026-04-29（星期三）；屬單一 transcript carrier，非具名 LTA。
- 完整 CoWoS ASP proxy：[TrendForce News](https://www.trendforce.com/news/2026/04/28/news-tsmc-cowos-wafer-asp-reportedly-nears-7nm-levels-advanced-packaging-poised-to-become-a-key-profit-driver/)，2026-04-28（星期二）；轉述 Commercial Times，非台積電牌價。
- SPIL 6–8 萬片：[36kr 供應鏈估計](https://eu.36kr.com/en/p/3580962946874242)，來源只標 2026 年，精確日未公告。
- Stack map：[TSMC SoIC](https://3dfabric.tsmc.com/english/dedicatedFoundry/technology/SoIC.htm)、[TSMC CoWoS](https://3dfabric.tsmc.com/chinese/dedicatedFoundry/technology/cowos.htm)、`company-deep-dive.md`；查核日 2026-07-20（星期一）。

**Freshness**：外部查核截至 2026-07-20（星期一）。最近的正式更新點為日月光 2026-07-30（星期四）Q2 法說；若公司揭露量、價、客戶、LTA 或 FOPLP qualification，須先更新 ledger，再重跑 §3，不得只改敘事。
