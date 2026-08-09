# 三集瑞-KY 6862 · coverage matrix（PLAYBOOK v1.8）

**建立**：2026-08-09（星期日）· **本版**：2026-08-10（星期一）
**觸發語**：「做 6862 三集瑞-KY 的族群完整分析報告」
**規則**：`coverage_status ∈ done / explicitly-unavailable / out-of-scope-approved / retrievable-not-retrieved`，禁空白。
第四個值是本輪獨立審查後新增的：**「查得到但本輪沒取到」不等於「查不到」**，把它塞進 `explicitly-unavailable` 是把工具限制講成資料不存在。任一格 `explicitly-unavailable` ⇒ 該 req 所屬 Phase 的 exit 至多 `ACCEPTED-PARTIAL`，禁標 PASS。
**reviewer 欄**：本輪多數格為「主筆自檢」。獨立審查只取得一位（Codex），其覆蓋範圍限於估值方法的四個檔（`premium-decomposition.md` 與三份 pipeline JSON），標為「主筆＋codex」；其餘格未經獨立審查。這一欄照實填，不寫成 codex+qwen。

---

## Phase exit 總表

| phase_id | 名稱 | phase_exit_status | 降級原因 |
| --- | --- | --- | --- |
| P0 | 盤點＋範圍宣告 | PASS | — |
| P1 | 產業層 | ACCEPTED-PARTIAL | R1c／R1e／R1f 三格 unavailable：功率電感個別廠商市佔、台灣電感單獨產值、AI 伺服器絕對出貨台數 |
| P2 | 公司層深查 | ACCEPTED-PARTIAL | R2b／R2f 兩格 unavailable：客戶官方具名、分廠產能利用率 |
| P3 | data lock ＋ 財務層 | ACCEPTED-PARTIAL | R3d unavailable：2026Q2 財報未公告（法定期限 2026-08-31（星期一）） |
| P4 | 消息面 | ACCEPTED-PARTIAL | R4c／R4d unavailable：泰國廠實際完工／試產日、CB 未轉換餘額 |
| P5 | 估值天地板＋溢價拆帳 | ACCEPTED-PARTIAL | R5a 降級：可得歷史 22 個月，七年河流不存在 |
| P6 | 籌碼＋量價 | ACCEPTED-PARTIAL | R6c unavailable：千張大戶週頻序列（資料源付費層） |
| P7 | 判讀框架 | PASS | — |
| P8 | 產物製作＋QA | PASS | — |
| P9 | 歸檔＋parity | **BLOCKED** | 只取得一位獨立 reviewer（Codex，5 條 finding 全數採納，含一條 P0）；Qwen 回 403、Gemini 缺金鑰。PLAYBOOK 要求兩位，條件未滿足。finding F-07 為 open P1，見 `reviews.md` |

全案終評：**ACCEPTED-PARTIAL，且 Phase 9 為 BLOCKED**。七個 Phase 因資料缺口降級，缺口落在「公司未揭露」或「資料源不提供」兩類；Phase 9 則是另一種缺——**缺獨立審查本身**。主筆的自我攻擊抓到一個 P0（溢價拆帳倍數與分母 regime 不一致，見 `reviews.md` F-01），但主筆是當事人，不滿足 PLAYBOOK 紀律 #1 的獨立性要求。逐格補齊觸發點見下表最右欄。

---

## Phase 0 · 盤點＋範圍宣告

| req_id | 要求 | 對象 | phase_id | coverage_status | evidence | 產物頁 | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R0a | 既有研究盤點與續建判定 | 6862 | P0 | done | repo grep 無既有 6862 corpus；兩個 sibling worktree 的散裝 scratch 已併入本案並逐條覆核 | INDEX.md | 主筆自檢 |
| R0b | 族群邊界與納入／排除口徑 | 高功率電感／AI 伺服器供電 | P0 | done | 四層分類與六筆排除，判準寫進 `build_comps_6862.py` 可重跑 | pipeline/comps_6862.json | 主筆自檢 |
| R0c | coverage matrix | 全案 | P0 | done | 本檔 | coverage.md | 主筆自檢 |
| R0d | entity map（母子結構、代號、廠區、關係企業） | 6862 ＋族群 | P0 | done | 交易所基本資料＋公開說明書組織架構＋年報主要股東表 | entity-map.md | 主筆自檢 |
| R0e | claim ledger 與 data-lock 起建 | 全案 | P0 | done | 53 筆 ledger 過 validator；data-lock v2 共 22 筆鎖定值過 `--datalock` | pipeline/ | 主筆自檢 |

## Phase 1 · 產業層（7 lens）

| req_id | 要求 | 對象 | phase_id | coverage_status | evidence | 產物頁 | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R1a | 循環位置 | 族群 | P1 | done | 經濟部電子零組件業生產指數 152.73／年增 30.37%（C083）＋族群內月營收分化 | sector-overview.md §1 | 主筆自檢 |
| R1b | 供給紀律（產能分佈、擴產、認證門檻） | 族群 | P1 | done | 已公告擴產全落在 MLCC；電感端新產能只有台廠東南亞新廠 | sector-overview.md §2 | 主筆自檢 |
| R1c | 功率電感個別廠商市佔 | 全球 | P1 | **explicitly-unavailable** | 查過 Research and Markets（口徑為全品類 8504，C081）、QYResearch（不揭露個別公司）、各廠年報分部揭露；Sumida／Coilcraft／奇力新／臺慶科／三集瑞的功率電感個別市佔查無任何原始統計 | sector-overview.md §5 | 主筆自檢 |
| R1d | 需求結構（TLVR 機制、每 GPU 功耗傳導） | 族群 | P1 | done | TI SLUP413 原始技術文件（C053）＋功耗鏈 H100 700W → VR200 2.3kW | sector-overview.md §3 | 主筆自檢 |
| R1e | AI 伺服器絕對出貨台數與每台電感顆數 | 全球 | P1 | **explicitly-unavailable** | 市調機構只發成長率不發台數（C082）；NVIDIA 官方未揭露每 GPU 的 VRM 相數或電感顆數；拆解報告查無等價數字；唯一可引的單機顆數是 2023 年 H100 世代的媒體轉述（C086），套新平台已失真 | sector-overview.md §3 | 主筆自檢 |
| R1f | 台灣電感／被動元件單獨產值或出口統計 | 台灣 | P1 | **retrievable-not-retrieved** | 經濟部統計處只到大類；但獨立審查指出關務署有 8504.50.90.00-5「其他電感器」號列可查出口量值。**本輪查到大類就停手**，未追 HS 號列 | sector-overview.md §1 | codex |
| R1g | 價格機制與 ASP | 族群 | P1 | done（下限） | 唯一硬數字是通路掛牌價 US$1.19029（C085）；合約價與同規格價差列 R2g | sector-overview.md §4 | 主筆自檢 |
| R1h | 競局與中國因素 | 族群 | P1 | done | 順絡電子 2025 年報＋機構調研自陳數據中心佔比不足 5%（C084） | sector-overview.md §5 | 主筆自檢 |
| R1i | 估值脈絡與歷史錨 | 族群 | P1 | done | 交易所歷史本益比：2018 缺貨潮國巨 P/E 高點 46.75、同年 10 月崩到 5–8 倍 | sector-overview.md §6 | 主筆自檢 |
| R1j | 催化劑（含觸發條件） | 族群 | P1 | done | 已排定日期四項，條件未定者分開列 | sector-overview.md §7 | 主筆自檢 |

## Phase 2 · 公司層四件套

| req_id | 要求 | 對象 | phase_id | coverage_status | evidence | 產物頁 | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R2a | ①技術／專利（申報文件原文） | 6862 | P2 | done | 公開說明書：一體成型佔營收逾八成（C052）、專利 58 件（C051）、磁粉配方近 400 種、模具自製逾 700 套 | company-deep-dive.md §1 | 主筆自檢 |
| R2b | ②客戶具名證據與佔比 | 6862 | P2 | **explicitly-unavailable**（具名部分） | 年報與公開說明書一律用 S01～S04 代號，無任何具名（C040）。佔比為 done：前四大 60.76%。具名只能以成長率交叉反推（C041），屬〔假說〕 | company-deep-dive.md §2 | 主筆自檢 |
| R2c | ③集團持股結構 | 6862 | P2 | done | 家族六個載體合計 68.80%（C010）；集保 68.83% 獨立佐證（C012） | entity-map.md §4 | 主筆自檢 |
| R2d | ④隱藏資產／母集團資源 | 6862 | P2 | done | 無母集團；純家族控股，無交叉持股、無關係人銷貨揭露異常。淨現金 159.5 百萬元為唯一表外緩衝 | company-deep-dive.md §4 | 主筆自檢 |
| R2e | 「全球前三」類排名的原始口徑 | 6862 | P2 | done（結論為否定） | 唯一可引榜單把三集瑞列第 25 名、市佔 0.04%（C081），且口徑為全品類。市面「全球前三大電感廠」說法查無原始統計 | company-deep-dive.md §1 | 主筆自檢 |
| R2f | 分廠產能與產能利用率 | 6862 | P2 | **retrievable-not-retrieved** | 獨立審查指出 IPO 與 CB 兩份公開說明書都有分廠產能與利用率（含 2023-2024 整體 81.63%／67.00%）。**本輪漏查**，且正好在本案聲稱已查過的文件裡 | company-deep-dive.md §1 | codex |
| R2g | AI 伺服器級電感相對消費性標準品的同規格價差 | 族群 | P2 | **explicitly-unavailable** | 查過公司揭露、通路價、市調報告；三種倍數說法互相矛盾且無一有原始口徑 | sector-overview.md §4 | 主筆自檢 |

## Phase 3 · data lock ＋ 財務層

| req_id | 要求 | 對象 | phase_id | coverage_status | evidence | 產物頁 | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R3a | data-lock（股數、價格、財報期間） | 6862 | P0/P3 | done | 22 筆鎖定值，`--datalock` PASS；股數由交易所與集保兩個獨立源同值 | pipeline/data-lock.json | 主筆自檢 |
| R3b | 財報粒度實證 | 6862 | P3 | done | 損益表單季（誤差 1.5e-06）、現金流量表累計（Q4/Q1 = 4.06） | pipeline/analysis.json | 主筆自檢 |
| R3c | DCF（Bear/Base/Bull ＋敏感度） | 6862 | P3 | done | `dcf/6862-三集瑞-KY-DCF.xlsx`＋Python 獨立重算逐格吻合；另附與倍數法的三步 reconciliation | pipeline/verify_report.json、premium_bridge_6862.json | 主筆＋codex |
| R3d | 2026Q2 財報（毛利率／EPS） | 6862 | P3 | **explicitly-unavailable** | 截至 2026-08-10（星期一）MOPS 無公告，亦無董事會預計召開日期重訊；法定期限 2026-08-31（星期一）（C066） | company-deep-dive.md §3 | 主筆自檢 |
| R3e | 族群 comps | 族群 | P3 | done | 9 列（含 target），四層分類，中位數母體 n=5 且逐欄印樣本數 | pipeline/comps_6862.json | 主筆自檢 |
| R3f | 四層驗證分報 | 6862 | P3 | done | input freshness／formula parity／economic assumptions／presentation 四鍵分列 | pipeline/verify_report.json | 主筆自檢 |

## Phase 4 · 消息面

| req_id | 要求 | 對象 | phase_id | coverage_status | evidence | 產物頁 | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R4a | 泰國廠合約經濟學 | 泰國子公司 | P4 | done | 土地契約、整廠 capex 1,515,111 仟元、公司自估回收 19.19 年（C030–C032） | news-contract-economics.md §1 | 主筆自檢 |
| R4b | 可轉債 68621 完整條款 | 6862 | P4 | done | 面額、票息、轉換價與調整、賣回、買回、資金用途（C020–C024） | news-contract-economics.md §2 | 主筆自檢 |
| R4c | 泰國廠實際完工日與試產日 | 泰國子公司 | P4 | **explicitly-unavailable** | 四次口徑後移（C033），實際完工與試產無任何公告 | news-contract-economics.md §1 | 主筆自檢 |
| R4d | CB 流通在外餘額與累計轉換張數 | 6862 | P4 | **explicitly-unavailable** | 查過 MOPS 轉換公司債專區與公司公告；轉換期自 2026-06-14（星期日）起，尚無月轉換情形公告 | news-contract-economics.md §2 | 主筆自檢 |
| R4e | NVIDIA 認證的申報級證據 | 6862 | P4 | done（結論為否定） | 申報期間 0 件重大訂單／客戶認證公告（C043）；公司簡報原文為「送測階段」（C042）；媒體「通過 Rubin 認證」列 not-adopted（C044） | news-contract-economics.md §3 | 主筆自檢 |

## Phase 5 · 估值

| req_id | 要求 | 對象 | phase_id | coverage_status | evidence | 產物頁 | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R5a | 7 年河流 | 6862 | P5 | **降級（窗口不足）** | 可得 24 個月／目標 84 個月，覆蓋率 28.6%，缺月 0；缺的是 2021-22 缺貨潮整段。改以同業橫向錨替代（C071）。獨立審查另指出錨定期間 198 個交易日全落在掛牌後十個月內，混雜 IPO 定價效應，故不得稱「常態倍數」 | premium-decomposition.md §1、§3 | 主筆＋codex |
| R5b | 天地板與百分位 | 6862 | P5 | done | P/E 尺帶 93.8～134.8 元、百分位 84；引擎與獨立重算 8 格逐格吻合；另切 P/E regime 兩段避免倍數與分母口徑錯配 | pipeline/tiandi_6862.json | 主筆＋codex |
| R5c | 三把尺交叉 | 6862 | P5 | done | P/E 84 百分位、P/S 46、P/B 20，三尺分歧本身就是結論 | premium-decomposition.md §2 | 主筆自檢 |
| R5d | 溢價拆帳（含 base_denominator 與 overlap） | 6862 | P5 | done | 三組件，共同分母防重複計價；add/multiply 差距 0.00，另附錨定倍數、稅率、可識別性三張敏感度表 | premium-decomposition.md §3 | 主筆＋codex |
| R5e | 股數調整與除權息事件 | 6862 | P5 | done | 窗內兩次現金股利、無股票股利、無減資、無分割，股數恆為 50,000,000 股 | pipeline/tiandi_6862.json | 主筆自檢 |

## Phase 6 · 籌碼＋量價

| req_id | 要求 | 對象 | phase_id | coverage_status | evidence | 產物頁 | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R6a | 法人買賣超（含 window contract） | 6862 | P6 | done | 五個窗口各印起訖日與樣本數；事件前窗與事件窗分開 | pipeline/chips_6862.json | 主筆自檢 |
| R6b | 融資融券 | 6862 | P6 | done | 融資餘額 928 張、融券 8 張、融資佔股本 1.86% | chips-momentum.md §2 | 主筆自檢 |
| R6c | 千張大戶週頻序列 | 6862 | P6 | **retrievable-not-retrieved** | 集保官方歷史查詢頁保存一年週資料（獨立審查指出），但該頁需 JS／token，本輪以 curl 取不到；開放資料 API 只給最新一週。故仍不宣稱集中度趨勢，但缺口性質是取不到而非不存在 | chips-momentum.md §3 | codex |
| R6d | 雙口徑 reconciliation | 6862 | P6 | done | 持股變動 -7,621 股 vs 盤面 -39,621 股，殘差 32,000 股列候選原因並標〔待確認〕 | chips-momentum.md §4 | 主筆自檢 |
| R6e | 量能倍數與 MA20 | 6862 | P6 | done | 量能倍數與 MA20 位置逐日算，印在產物 | chips-momentum.md §1 | 主筆自檢 |
| R6f | 分點 | 6862 | P6 | out-of-scope-approved | 分點資料只有網頁源、且本案標的日均量不足 300 張，分點雜訊大於訊號。改以集保級距與法人合計替代，明文放棄 | chips-momentum.md §3 | 主筆自檢 |

## Phase 7–9

| req_id | 要求 | 對象 | phase_id | coverage_status | evidence | 產物頁 | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R7a | 三層接力賽框架頁 | 全案 | P7 | done | 短期籌碼／中期財務／長期基本面各自對應的可觀測訊號 | report.html §7 | 主筆自檢 |
| R8a | artifact inventory（頁 × req_id） | 全案 | P8 | done | 12 頁逐頁對映 req_id | INDEX.md §產物盤點 | 主筆自檢 |
| R8b | 去 LLM 痕跡 grep | 全案 | P8 | done | 對 report.html 與 PDF 抽取文字掃描，殘留 0 | INDEX.md §Exit evidence | 主筆自檢 |
| R9a | canonical parity | 全案 | P9 | done | 15 個 canonical 值逐值比對＋5 條撤回值全庫 grep，`receipts/parity.json` | INDEX.md §parity | 主筆自檢（reviewer 不可用） |
| R9b | 評分雙欄 | 全案 | P9 | done | 聲明範圍內 vs 資料補齊後可達 | INDEX.md §終評 | 主筆自檢（reviewer 不可用） |
| R9c | 兩位獨立 reviewer sign-off | 全案 | P9 | **explicitly-unavailable**（只到一位） | Codex 第三次呼叫成功並產出 5 條 finding（P0×1、P1×3、P2×1），全數採納並修正；Qwen 回 403、Gemini 缺 GEMINI_API_KEY。呼叫紀錄見 `reviews.md` | reviews.md | codex |

---

## 缺口三分表（獨立審查後重整）

第一版把三種不同性質的缺口混在一個「11 格／12 格」的數字裡，而 coverage matrix、彙總標題與對外報告三處算出來的集合還不一樣。現在分成三個集合，各自以 req_id 計數。

### A · 研究資料缺口（8 格）— 對外揭露不存在

| req_id | 缺什麼 | 為何查不到 | 連帶降級 | 補齊觸發點 |
| --- | --- | --- | --- | --- |
| R1c | 功率電感個別廠商市佔 | 市調只發全品類或前五合計 | P1 | 取得付費報告全文 |
| R1e | AI 伺服器絕對台數、每台電感顆數 | 市調只發成長率；官方不揭露 VRM 相數 | P1 | 具名機構台數預估或第三方拆解 |
| R2b | 客戶官方具名 | 年報依規定得以代號揭露 | P2 | 公司改具名，或客戶端交叉公告 |
| R2g | 同規格價差 | 無公開比價基礎 | P1/P2 | 取得同規格雙報價 |
| R3d | 2026Q2 財報 | 尚未到法定申報期限 | P3 | 2026-08-31（星期一）前公告 |
| R4c | 泰國廠實際完工／試產日 | 公司只給季度口徑且已後移三次 | P4 | 完工或試產重訊 |
| R4d | 可轉債未轉換餘額 | 轉換期剛開始，尚無月報 | P4 | 月轉換情形公告 |
| R2e | 「全球前三」類排名的原始口徑 | 無任何原始統計 | P2（結論為否定） | 出現可引統計 |

### B · 窗口不足（1 格）— 資料存在但期間不夠

| req_id | 缺什麼 | 為何 | 連帶降級 | 補齊觸發點 |
| --- | --- | --- | --- | --- |
| R5a | 七年河流 | 上市未滿兩年，歷史尚未產生 | P5 | 時間，2031 年才會滿七年 |

### C · 查得到但本輪未取得（4 格）— 是本案的漏，不是資料不存在

獨立審查指出這幾格其實有公開來源，第一版誤標為 explicitly-unavailable。改標 `retrievable-not-retrieved` 並記下來源指向。

| req_id | 缺什麼 | 來源指向（審查提供） | 本輪未取得的原因 | 補齊觸發點 |
| --- | --- | --- | --- | --- |
| R2f | 分廠產能與利用率 | IPO 公開說明書有蘇州／東莞 2022-2023 分廠產能、產量、利用率；CB 公開說明書另有 2023-2024 整體 81.63%／67.00% | **本輪漏查，而且正好在本案聲稱已查過的文件裡** | 重讀兩份公開說明書的產能章節 |
| R6c | 千張大戶週頻序列 | 集保官方歷史查詢頁保存一年週資料 | 該頁需 JS／token，本輪以 curl 取不到；只拿到開放資料 API 的最新一週 | 以瀏覽器自動化或改用商業源取一年序列 |
| R1f | 台灣電感出口統計 | 關務署有 8504.50.90.00-5「其他電感器」號列，可按號列查出口國家、量、值 | 本輪只查到「電子零組件業」大類就停手 | 抓 HS 號列出口序列，並標明口徑涵蓋所有電感非僅 AI／功率 |
| R3g | DCF 資本支出路徑的公開依據 | 公開說明書付款表：2026 約 7.20 億、2027 約 0.88 億、2028 約 0.06 億；土地 7.01 億已於 2025 付清 | 本輪模型 2027 年之後用「集團維持性資本支出」假設，但未與公開付款表分開列示 | 把資本支出拆成四條並各附依據 |

### D · 流程缺口（1 格）

| req_id | 缺什麼 | 狀態 |
| --- | --- | --- |
| R9c | 第二位獨立 reviewer | Qwen 模型端 403、Gemini 缺 API key。Codex 已完成兩輪審查，但 PLAYBOOK 要求兩位不同的 reviewer |

**計數規則**：對外報告只揭露 A 與 C 兩組（共 12 格資料缺口），B 與 D 另外單獨敘述。三處的數字必須由同一份表生成，不得各自拆格後沿用他處數字。

補齊之後要重跑的鏈：`fetch_finmind_6862.py` → `prep_data_6862.py` → `build_comps_6862.py` / `build_tiandi_6862.mjs` / `build_chips_6862.py` → `build_ledger_6862.py` → `verify_models_6862.py` → 重繪 `report.html`。任一鎖定值變更即為全鏈重跑，`data-lock.json` 的 `overrides[].rerun_evidence` 必須填實。
