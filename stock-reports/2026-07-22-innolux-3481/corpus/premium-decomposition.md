# 群創 3481 · 溢價拆帳＋三層接力賽（Phase 5＋Phase 7）

**版本**：Draft R2 · 2026-07-22（星期三）· Claude 主筆（DCF＝Codex Round 3 四層 PASS 版）· 已吃 Qwen R3 五修＋Codex R4（P1-01/P1-02/P2-01~P2-05/P2-09）
**輸入**：DCF（`dcf/3481-群創-DCF.xlsx`·四層 PASS·225/225 敏感度逐分吻合）＋天地板（`pipeline/tiandi_3481.json`·85/85·parity PASS）＋one-at-a-time bridge（`pipeline/premium_bridge_3481.json`·fail-closed·Bull parity PASS）＋消息面（`news-contract-economics.md`）＋data-lock 14 鎖值

> **先讀防誤用**：本頁是情境差距與證據缺口拆帳，不是目標價、支撐價或買賣指令。DCF Bear／Base／Bull 的終值占 EV 分別 66.8%／74.4%／80.6%，全部高度依賴 2030 年後假設；河流值是歷史 proxy。任何「差額」都不是可觀測的敘事價值；任何組件不得相加當公允價值；Bear 不直接決定倉位。所有情境值屬「未經公司驗證之情境假設」。

## 1 · 三把參考尺：方法不同、共享營收基礎，不互為獨立確認

| 路徑 | 值（元/股） | 誠實讀法 |
| --- | ---: | --- |
| 河流帶 p50（市值口徑） | 16.08 | 7 年月頻市值/TTM 營收 proxy 中位；面板本業歷史定價語言 |
| 河流帶 p90 | 22.72 | 歷史帶頂緣；與 DCF Bear 同量級（見下） |
| 2021-04 榮景極值 | 30.20 | 面板缺貨潮頂點的定價倍數（cutoff 2026-04 前全窗 max） |
| DCF Bear | 23.32 | 面板回落＋轉型不兌現＋處分一半完成的現金流情境 |
| DCF Base | 41.59 | 本業小幅轉正（EBIT 2030 +2.5%）＋處分 90% 完成 |
| DCF Bull | 55.81 | margin 轉型路徑（2030 +5.5%）＋tg 2% 全開情境 |

- **河流 p90（22.72）≈ DCF Bear（23.32）**：**純數值並置，不具確認力**。DCF 是 FCFF＋終值折現除股數（現價只間接進 WACC 權重），河流是市值/TTM 營收的歷史百分位——計算路徑不同，但兩者共享同一家公司的營收循環與部分情境語言，**接近可能是同錯而非互證**；不得當 downside 交叉確認，也不得由接近推出「50.7 不可能由其他因素解釋」。
- 現價 50.70（2026-07-21（星期二））相對五個參考值：河流 p50 +215.3%／p90 +123.2%／榮景極值 +67.9%／**Base +21.9%／Bull −9.2%**。
- **位置陳述（本頁核心）**：現價落在 DCF Base 與 Bull 之間，等於 Base ＋（Bull−Base）差距的 64%。**這是本模型框架內的讀法**：在此框架下，現價隱含「margin 轉型路徑大半兌現」等級的假設組合；框架外的替代解釋（面板報價新一輪上行週期、資產變現題材續作、籌碼動能）同樣可以解釋現價超出 Base 的部分，資料無法排他（§4）。

## 2 · 天地板可重現性

```bash
node docs/research/innolux-3481/pipeline/build_tiandi_3481.mjs --data-dir .tmp/innolux-3481-data/data
npx vitest run tests/lib/podcast-valuation.test.mjs
python3 docs/research/innolux-3481/pipeline/build_premium_bridge_3481.py
# 需要 openpyxl 與 formulas；本 repo 目前沒有 pinned manifest（已知缺口），
# 請自建 venv 後 pip install openpyxl formulas。
# 舊版此處寫死 .tmp/model-builder-wafer/venv 的 python —— 那是 gitignored 暫存區
# 且屬 wafer 那個 topic，fresh clone 跑不了。
```

- 85/85 觀測零缺月（2019-06～2026-06）；canonical engine parity PASS；raw inputs SHA-256 落 `tiandi_3481.json`。
- **主序列＝市值口徑**：窗內股數 105.596→79.892 億股（spread 32.17%，三次減資＋2021 增資），raw per-share proxy 會被股數事件機械推高；raw 序列僅作 engine parity。
- **structural break 誠實聲明**：break 候選 2026-05（單月 P/S 0.80→1.69 破 7 年 max 0.985），但其後只有 1 個月頻觀測，prospective rule 判 INSUFFICIENT-TAIL——**不冒充 confirmed break**。cutoff 敏感度（2024-12～2026-04 五個截點）：p90 隱含價 20.81~21.29、max 30.20（全部選中 2021-04），帶穩定。

## 3 · 溢價組件：Base-relative one-at-a-time bridge（Bull parity PASS）

> 以下為模型情境敏感度非公允價值。`build_premium_bridge_3481.py` 每次只把一組 Bull 參數換上 Base，共用通過 225/225 parity 的 Python 核心。

| 組件 | 模型映射 | one-at-a-time 增量（元/股） | overlap／haircut | 開獎牌與撤銷觸發 |
| --- | --- | ---: | --- | --- |
| **EBIT margin 路徑**（Base 2030 +2.5% → Bull +5.5%） | FOPLP/CarUX/mix 的獲利兌現 proxy，混合不可拆 | **+11.31** | 不能排他稱 FOPLP 價值；含面板組合優化 | RDL/TGV 認證（C040）＋季度 margin 實績跨 Base 路徑；margin 未跨 Base 即撤銷 |
| **終值成長**（1%→2%） | 「轉型改變長期成長」假設 | **+5.43** | 與 margin 高度同源，加總時有交互 | 無單獨開獎點——最不可驗證的組件 |
| 營收成長（Base +2.5→2.0% → Bull +8→5%） | FOPLP/CarUX 放量 | **+1.09** | 併表墊高已剔除 | 月營收 YoY 有機部分＞Base 假設 |
| 2026 H2 run-rate（1.02→1.08） | 短期動能 | **+0.25** | — | 7-12 月月營收 |
| 處分 completion（90%→100%） | 三筆 definitive 交割 | **+0.20（邊際值）** | **三數並列（V010）**：模型完整 uplift ≈1.98 元/股（稅後情境值 158.07 億＝gross cash 181.03−帳面 reserve 22.96）、Base 已含 90%≈1.78 元、Bull 邊際只 +0.20；稅率 20% 為情境非上限（V009），實際稅費/交割/費用均未驗 | 完成公告＋實際稅後數；低於預計即下修 |
| NWC ratio（2%→3%） | 放量的營運資金代價 | **−0.14** | reinvestment debit | — |
| Capex 路徑（130→160 億/年級） | Bull 擴產的**再投資成本（reinvestment debit）** | **−7.18** | 絕對值第二大組件；last-added 口徑（先開其餘全 Bull 參數、最後加 capex）實跑為 **−8.09**（63.90→55.81；交互使抵減更大，非更小）——兩口徑下它都是 Bull business case 的成本抵減，不是價值 driver；capex 上修而 margin 不動＝雙重負向 | — |
| 未分解高階交互殘差 | combined−Base−Σ(one-at-a-time) | **+3.25** | 混合 margin×growth×tg、capex×tg、growth×NWC 等所有高階項，未做 pairwise/Shapley 分解，**不得命名為特定組合** | — |
| **加總 sanity** | Base 41.59＋Σ增量＋殘差 | **＝55.81＝Bull（逐分 PASS）** | **此 parity 只證明模型參數鍵無重複；margin/growth/tg 的經濟標籤（FOPLP/CarUX/mix）高度重疊，三個增量不得當獨立敘事價值相加或分別歸因** | — |

**Gross drivers vs net bridge**：正向組件合計約 +18.3（margin 11.31＋tg 5.43＋growth 1.09＋H2 0.25＋completion 0.20）、再投資抵減約 −7.3（capex −7.18＋NWC −0.14）、未分解殘差 +3.25——Bull−Base 淨額 14.22。讀 Bull 故事必須同時讀成本面。

**不入橋的組件（defer，明標）**：
- **CarUX SOTP**：持股 90.67% 已由 114 年報頁 78 實查（C050〔申報文件·單源〕，2025-12-31（星期三）基準），但 CarUX 獨立財務、Pioneer 商譽與收購溢價均未揭露——**估值參數仍不可建，維持 defer**。IPO 正式遞件（含招股書財務）才有可稽核輸入。
- **FOPLP RDL/TGV／CoPoS 獨立收入**：無 ASP、無量、無時程量化揭露（C019 媒體顆數不可用）——增量 0，掛開獎牌 #3/#4。
- **南科五廠**：傳聞（C015），增量 0。

## 4 · 殘差的誠實命名

- 現價 50.70 − Base 41.59 ＝ **+9.11 元/股**：市場超出 Base 情境的部分。它可能混合：margin 路徑提前定價、CarUX/FOPLP 選擇權、籌碼動能（P6：融資 +114%、5 月外資掃貨後倒出）、面板報價預期。**資料無法排他歸因，不命名為單一敘事價值**。
- Bull 55.81 − 現價 50.70 ＝ 5.11 元/股：即使全開的 Bull 情境也只比現價高 10.1%——**上檔是「假設全對才有一成」的結構**。
- 對照 2026-04（重評級前一個月）：當時 23.95 元≈河流帶頂＝Bear/p90 語言；三個月內定價位置從 Bear 級移到 Base-Bull 之間。**同期公開事件**為 5/11 Q1 財報、5/14 4 月自結、6 月 CoPoS 揭露（時間軸見 news-contract-economics.md §0）——時間相鄰不等於因果歸因；5/4-5/8 首段上漲觸媒仍未指認〔待確認〕，本研究不陳述市場主觀意圖。

### 4b · 三路收斂檢核（PLAYBOOK 現價遠超歷史帶時要求）

| 路 | 本案可得性 | 結果 |
| --- | --- | --- |
| ① Forward 分母（河流 boom-band × 前瞻營收） | 部分可得 | 現 TTM 2,448 億已含 CarUX 併表；公司僅給 TV 出貨面積 +6%（C029〔單源〕）無全年營收指引，forward P/S 分母只能沿用 DCF 情境營收（Base 2026 約 2,551 億→forward P/S 約 1.59），非獨立第二把尺 |
| ② 合約供給 bottom-up | **explicitly-unavailable** | FOPLP ASP/量/認列模式、CoPoS 商業條款、CarUX 訂單簿均未揭露——無法由合約堆出營收下限 |
| ③ 需求 top-down | 部分可得 | 顯示：研調 2026 TV 需求 −2%（C025〔單源〕）；封裝：無群創可分配份額的量化需求資料 |
| 收斂結論 | — | **三路只有殘缺兩路，無法交叉收斂**；本頁因此只依 DCF 情境＋歷史帶陳列，不宣稱有第二把獨立前瞻尺。缺口＝FOPLP 商業條款揭露後 reopen |

## 5 · 三層接力賽（Phase 7）

| 層 | 工具 | 現狀讀數 | 管哪個決策 |
| --- | --- | --- | --- |
| **短期（持不持股）聽籌碼** | chips-momentum.md | 警報形：破 MA20（−19.5%）、縮量、20D 三大 −31.9 萬張、千張大戶 45.2%→35.35%、融資高檔未退；MA60 支撐時間衰減（橫盤 2-3 週自行失效），解除警報要放量收復 MA20 | 持股與否 |
| **中期（加不加碼）聽財務兌現** | 開獎牌 5 張（news-contract-economics.md §5·每張含正/負/延遲三向） | 最近開獎：2026Q2 財報＋法說（約 2026-08，精確日未公告）——看 4 月業外內容、三筆處分認列、營業利益連續性、Pioneer 商譽拆分 | 加碼與否 |
| **長期（部位上限）聽基本面** | DCF Bear＋河流帶 | Bear 23.32（−54%）＝轉型不兌現＋面板回落的情境量尺；河流 p50-p90（16-23）＝面板本業歷史語言 | 部位上限 |

**接力賽讀法**：現價位於 Base+64%（模型框架內），意思是**本研究把下一個決策 gate 放在中期財務兌現**——不陳述市場主觀意圖；而短期籌碼結構目前不確認此定價位置（警報形）。8 月 Q2 法說是第一張到期的開獎牌（精確日未公告）。籌碼讀數為 2026-07-21（星期二）時點觀察，非持續性判斷。

## 6 · 已知限制與 defer 出口

1. 每股分母：DCF 用 7,985,125,137 股（已發行 7,989,197,337 扣庫藏 4,072,200；Codex Round 3 反駁 2），data-lock `shares_outstanding` 語意為已發行股數，兩者並存明標。
2. WACC beta 1.267 是 price-return proxy（未做減資/股利 total-return 調整）；WACC 7.73% 不當精準市場事實。
3. 2026 Capex 130 億（C022）carrier 仍 unverified；NCI 用帳面 23.54 億 proxy；CarUX 持股 90.67% 已實查（C050），但其獨立價值/Pioneer 商譽未驗——P2 剩餘缺口未被 DCF 繞過。
4. 三筆處分的 completion／實際稅費／搬遷成本邊界未驗；處分 bridge 不得改寫成已到帳現金或可分配盈餘。
5. 分點籌碼未查（P6 已標）；5 月上旬（5/4-5/8）漲段觸媒未指認〔待確認〕。
6. 河流近似限制：raw month-end close／TTM revenue，未做逐月總報酬還原；市值口徑已修股數，股利再投資未修。
7. 負債結構（R10a1·2026Q1 申報值）：短期借款 329.0 億＋長期借款 183.9 億 vs 現金 585.5 億＝淨現金 +72.6 億（data-lock net_cash_2026q1）；該季 artifact 無應付公司債條目；租賃負債未入淨額。**量化匯率敏感度／利率結構＝explicitly-unavailable（Codex R6 裁定）**：114 年報全 141 頁查核（含風險事項印刷頁 128-137；檔案 SHA-256 c62be0ac…3393），僅頁 131 定性敘述（美元/日圓曝險、適時遠期外匯避險），全文無固定/浮動比例、無 ±X% 敏感度表；reopen＝經會計師查核合併財報「金融工具/財務風險管理」附註或 2026Q2 財報市場風險附註。P3 出口依傳播規則至多 ACCEPTED-PARTIAL。

## 7 · 一句話結論（R2）

群創的 50.7 元用面板本業語言解釋不到一半：兩把尺（河流 p90 22.7、DCF Bear 23.3——數值接近屬並置非互證，可能同錯）在各自方法下都只把面板本業定價到 23 元附近，現價站在 Base（41.6）與 Bull（55.8）之間 64% 的位置——**在本模型框架內**這隱含「EBIT margin 轉型路徑大半兌現＋長期成長上修」級的假設組合（bridge 裡 +11.3 與 +5.4 的兩個最大組件，恰好最難驗證；替代解釋如面板週期上行、籌碼動能同樣不可排除，§4）；處分案三數並列＝完整 uplift 約 1.98 元/股、Base 已含 1.78、Bull 邊際 0.20（稅費未驗、非上限），而籌碼面正處警報形。往上是「假設全對才有一成」，往下的情境量尺是 −54% 的 Bear——這個不對稱結構，加上 8 月 Q2 法說這張最近的開獎牌，就是本案此刻的全部。**以上全部為未經公司驗證之情境假設，非目標價、非投資建議。**
