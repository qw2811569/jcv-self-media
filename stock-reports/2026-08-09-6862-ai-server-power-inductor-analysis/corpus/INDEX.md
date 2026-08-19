# 三集瑞-KY 6862 · 高功率電感／AI 伺服器供電族群完整研究

**建立**：2026-08-09（星期日）· **本版**：2026-08-10（星期一）· PLAYBOOK v1.8
**觸發語**：「做 6862 三集瑞-KY 的族群完整分析報告」
**資料基準**：2026-08-10（星期一）；市場資料為 2026-08-07（星期五）收盤 146.0 元

**全案終評：`ACCEPTED-PARTIAL`。** 兩位獨立 reviewer 共六個回合、35 條 finding 全數採納並修正——codex 兩輪 20 條、qwen 四個 lens 15 條。**3 條 P0 會改變結論方向：主筆自查 1 條、獨立審查 2 條。** 資料缺 **8 格**，全部落在「公司未揭露」或「法定申報期未到」。上一版列為「本案漏查而非資料不存在」的 4 格（分廠產能利用率、千張大戶週頻序列、台灣電感出口統計、資本支出公開路徑）**已於 2026-08-10（星期一）全部補齊**。Phase 9 由 `BLOCKED` 解除為 `ACCEPTED-PARTIAL`——第二位 reviewer 已到位（Qwen CLI 回 403，改走 DashScope 相容端點的 `qwen3-max`）。詳見 [reviews.md](./reviews.md)。

---

## 一句話結論

本益比 23.93 倍看起來偏貴，但那個分母含 2025 年第二季 1.88 億元的業外損失。正常化後現價隱含倍數只有 15.73 倍，落在自身跳點前 12.84 到 18.50 倍區間的中段。**「貴不貴」換一個分母就換一個答案；而殘差的擺動幅度大於殘差本身，所以本案不宣稱市場有沒有為 AI 付溢價。**

估值區間之寬也要一起講：現金流量法在主用參數（週 beta、WACC 10.16%）下給 30.53／71.72／116.12 元，改採日 beta（1.139）則 Bull 到 212.63 元、高於現價。**區間橫跨現價兩側，這件事本身就是結論。**

真正硬的一條是：公司自己在公開說明書申報的泰國廠效益是 2026 到 2031 年年年負毛利、投資回收 19.19 年，而那筆資本支出佔 2025 年營收 66.9%。同一張表也預估泰國營收由 2026 年 33.183 百萬元升到 2031 年 223.755 百萬元——它可以同時是營收來源與毛利率拖累，不是二選一。

---

## 產物盤點（artifact inventory）

### 對外產物

| 檔案 | 內容 |
| --- | --- |
| [`../report.html`](../report.html) | 12 頁對外報告（由 `report.template.html` ＋ pipeline JSON 生成，數字不手打） |
| [`../report.template.html`](../report.template.html) | 版面模板，數字為 `{{TOKEN}}` |
| [`../render.mjs`](../render.mjs) | Playwright 渲染：12 頁 PNG ＋ PDF，含頁數硬檢查與跑版偵測 |
| `../exports/三集瑞-KY-6862-高功率電感族群完整研究.pdf` | 成品 PDF |
| `../exports/page-01.png` ～ `page-12.png` | 逐頁圖 |

### 頁 × req_id 映射

| 頁 | 節 | 內容 | 對應 req_id |
| --- | --- | --- | --- |
| 01 | — | 封面 | — |
| 02 | §01 | 三個結論與各自的開獎日 | R7a |
| 03 | §02 | 公司與產品：台灣沒有產能 | R0d、R2a、R2e |
| 04 | §03 | 客戶結構：AI 敘事與客戶名單的落差 | R2b、R4e |
| 05 | §04 | 財務體質：獲利下修的機械成因 | R3b、R3d |
| 06 | §05 | 2025 年第二季：營業利益兩億，稅後一萬七 | R3b |
| 07 | §06 | 泰國廠：公司自己申報的十九年 | R4a、R4c |
| 08 | §07 | 可轉債 68621 的時間軸約束 | R4b、R4d |
| 09 | §08 | 產業層：需求機制與三個查不到 | R1a、R1d、R1e、R1c |
| 10 | §09 | 族群對照：成長最差、毛利率領先收斂中 | R3e、R0b |
| 11 | §10 | 估值三把尺與溢價拆帳 | R5a～R5e、R3c |
| 12 | §11 | 判讀框架、工具分工、12 格缺口 | R7a、R9b |

### 底稿

| 檔案 | Phase |
| --- | --- |
| [coverage.md](./coverage.md) | 全案 · coverage matrix 與 12 格 explicitly-unavailable |
| [entity-map.md](./entity-map.md) | P0 · 集團架構、實質控制方、交易生命週期 |
| [sector-overview.md](./sector-overview.md) | P1 · 7 lens |
| [company-deep-dive.md](./company-deep-dive.md) | P2 · 四件套與財務體質 |
| [news-contract-economics.md](./news-contract-economics.md) | P4 · 泰國廠與可轉債的合約經濟學 |
| [premium-decomposition.md](./premium-decomposition.md) | P5 · 估值天地板與溢價拆帳 |
| [chips-momentum.md](./chips-momentum.md) | P6 · 籌碼與量價 |
| [reviews.md](./reviews.md) | 審修軌跡（append-only 歷史，日期格式豁免） |

### pipeline

執行順序即相依順序。任一鎖定值變更＝從第一支重跑到最後一支。

| 順序 | 檔案 | 產出 |
| --- | --- | --- |
| 1 | `pipeline/fetch_finmind_6862.py` | `raw/*.json`（53 份）＋`raw-inputs.lock.json` |
| 2 | `pipeline/prep_data_6862.py` | `analysis.json`（含粒度實證與 20 條 data-lock 對帳） |
| 3 | `pipeline/build_comps_6862.py` | `comps_6862.json` |
| 4 | `pipeline/build_tiandi_6862.mjs` | `tiandi_6862.json`（三把尺＋P/E regime 切分） |
| 5 | `pipeline/build_chips_6862.py` | `chips_6862.json` |
| 6 | `pipeline/build_ledger_6862.py` | `sources.jsonl`＋`sources.md` |
| 7 | `pipeline/build_models_6862.py` | `dcf/6862-三集瑞-KY-DCF.xlsx`＋`dcf_model_6862.json` |
| 8 | `pipeline/verify_models_6862.py` | `verify_report.json`（四層分報） |
| 9 | `pipeline/build_premium_bridge_6862.py` | `premium_bridge_6862.json` |
| 10 | `pipeline/build_report_6862.py` | `../report.html` |
| 11 | `../render.mjs` | `../exports/` |
| 12 | `pipeline/check_new_claims_6862.py` | `receipts/new-claim-diff.json` |
| 13 | `pipeline/check_parity_6862.py` | `receipts/parity.json` |

第 7 與第 8 支需要釘住的研究環境（`research/REPRODUCIBILITY.md`）；其餘用系統 python3 與 node 即可。

---

## Exit evidence

| 檢查 | 指令 | 結果 |
| --- | --- | --- |
| claim ledger | `validate_ledger.py <corpus>` | **PASS** · 53 條（confirmed 23／unverified 29／not-adopted 1；獨立審查後五處降級） |
| data-lock schema | `validate_ledger.py --datalock` | **PASS** · lock_version 3、23 筆 entries（22 個數值 ＋ 1 個 scope identifier） |
| 日期格式 | `validate_ledger.py --dates`（8 份 .md ＋ sources.jsonl ＋ sources.md） | **PASS** · 300 個完整日期 |
| raw 快照 manifest | `check_raw_input_manifests.py` | **PASS** · 53 份 SHA 逐檔對上 |
| 四層驗證 | `verify_models_6862.py` | **三層 PASS ＋ 一層 DISCLOSED_NOT_VERIFIED** · 11 個鎖定值／10 格公式／9 條未驗假設（此層永遠不會是 PASS）／5 條呈現 NOTE |
| 去 LLM 痕跡（HTML） | grep 源檔 | 1 命中「第三方市調」，屬 allowlist 的正當用語，人工 accept |
| 去 LLM 痕跡（PDF） | pypdf 抽取 12 頁文字後 grep | **0 命中**（`receipts/report-extracted.txt`） |
| 衍生物禁新 claim | `check_new_claims_6862.py` | **PASS** · 缺 0 |
| canonical parity | `check_parity_6862.py` | **PASS** · 15 個 canonical 值逐值比對、**9 條**撤回值全庫 grep 歸零、6 份產物 lock_version 一致 |
| 渲染 | `render.mjs` | 12 頁，無內容溢出 |
| 獨立 reviewer（第一位） | codex · 兩輪 | **完成** · 縮範圍 5 條 ＋ 全庫 15 條，共 20 條全數採納並修正（P0×2） |
| 獨立 reviewer（第二位） | qwen · DashScope `qwen3-max` · 四個 lens | **完成** · 估值／公司＋消息面／籌碼／coverage 一致性，共 15 條；A 與 D 兩個 lens 給 REJECT，逐條核對後全數處置（其中 1 條被主筆從 P0 降為 P2） |

四層驗證的 PASS 要照它自己寫的意思讀：`economic_assumptions` 的 PASS 是「未驗假設都列出來了」，不是「假設都對」。

---

## 終評雙欄

| 面向 | 聲明範圍內 | 8 格資料補齊後可達 |
| --- | --- | --- |
| 資料完整度 | **8.5 / 10** | 9.5 / 10 |
| 方法可稽核度 | 9.0 / 10 | 9.5 / 10 |
| 結論穩健度 | 7.5 / 10 | 8.5 / 10 |
| **獨立審查** | **8.5 / 10（兩位 reviewer、六個回合、35 條全數處置）** | 9.0 / 10 |
| **綜合** | **8.4 / 10** | **9.1 / 10** |

資料完整度由 7.0 升到 8.5，是因為上一版扣分最重的四格（「查得到卻沒去查」）已經補齊；剩下的 8 格都是外部真的還不存在。獨立審查由 5.0 升到 8.5，是因為 PLAYBOOK 要求的兩位獨立 reviewer 已到齊、open P0/P1 歸零。**沒有升到 10 的理由**：兩位 reviewer 的覆蓋範圍不同（codex 全庫、qwen 四個 lens），沒有任何一位看過全部產物的每一格。

---

## 這一輪學到、值得帶去下一案的六件事

1. **股票代號也是「禁記憶數字」。** 上一輪的 comps 清單四處代號錯誤，全部來自憑記憶查、查不到就寫「查無」。存續狀態一律以交易所終止上市清單為準——行情資料源會對已下市個股回傳到近期為止的凍結序列（奇力新實際下市日 2022-01-05（星期三），資料源給到 2026-07-09（星期四），差四年半）。
2. **口徑相容性是 gate 抓不到的錯。** 本輪的 P0 通過了 ledger validator、四層驗證、parity 與 new-claim diff——因為每個數字都真的來自底稿，錯的是兩個正確數字之間的 regime 不一致。要抓它只能靠「這個分母和這個倍數是不是同一段期間算出來的」這種問題，而那是人問的，不是 gate 問的。
3. **自查抓得到算術與口徑，抓不到自己的過度解讀。** 全案共 3 條 P0：主筆自查抓到 1 條（倍數與分母 regime 不一致），獨立審查抓到 2 條（把落在錨定雜訊裡的殘差當成方向性結論；P/E regime 切點是憑印象填的）。第二種錯，當事人結構上看不見——因為它不是算錯，是把自己算對的東西講得太滿。
4. **敘事句要從數字生，不要寫死方向。** comps 的結論句第一版把「溢價」寫死，重跑後實際是折價 75%，整句反了而沒有任何東西會紅。現在比較句一律由 `direction()` 從數值產生。
5. **憑印象填的參數最陰險。** 3 條 P0 裡最陰險的那條是 P/E regime 切點：填了 2025-08-15（星期五），看起來完全合理，所有下游檢查也都通過——它只是不等於資料裡真正發生的那一天（2025-08-26（星期二））。現在切點由程式掃序列找，找不到就 throw。**能寫成程式的判斷就不要留給人的印象。**
6. **「工具回 403」不等於「這個能力不可得」。** 上一版有四格被寫成資料缺口，實際上都是第一條路走不通就停手：Qwen CLI 回 403 被寫成「沒有第二位 reviewer」（換 DashScope 端點就通）、集保開放資料只給一週被寫成「沒有週序列」（官網歷史查詢頁保存滾動一年）、關務署大類查不到被寫成「查無出口統計」（退到 HS6 就有）、分廠產能利用率被寫成「未揭露」（就在自己聲稱查過的公開說明書裡）。**寫 `explicitly-unavailable` 之前先問：我試過幾條路？** 這一條現在寫進 coverage 的狀態詞彙，用 `retrievable-not-retrieved` 把兩者分開。
