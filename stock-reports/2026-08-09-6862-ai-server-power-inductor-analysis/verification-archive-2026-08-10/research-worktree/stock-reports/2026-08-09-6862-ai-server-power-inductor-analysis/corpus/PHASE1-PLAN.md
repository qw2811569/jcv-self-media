# Phase 1 · 族群層深查（sector overview）——高功率電感／AI 伺服器供電

## Phase 1 工作計畫

**啟動**：2026-08-09（星期日）· PLAYBOOK v1.8 Phase 1 · 官方 skill `market-researcher` + 7 lens

**族群邊界定義（待精確化）**：
- **產品範疇**：高功率電感（Power Inductors），包括一體成型式（Molding Inductor）與 TLVR（Trans-Inductor Voltage Regulator）
- **應用場景**：AI 伺服器 GPU/CPU 供電 VRM、DDR5 記憶體供電、DC-DC 轉換模組
- **地理範圍**：台灣上市公司或境外公司在台灣股市掛牌者（如 KY 股）
- **排除條件**：
  - 純消費電子小型電感（如村田、TDK 的標準品）
  - 專業分立製造商但營收 <10 億（信用風險高、流動性差）
  - 已下市或失效的標的

**既有族群 comps 清單（從 legacy 與市場研究反推）**：
1. 奇力新（國巨集團下），6277，AI 電感有布局，毛利率 ~30%
2. 臺慶科，未上市或上市狀態待查，TLVR 領先量產者
3. 乾坤科技，代號待查，被動元件廠，AI 電源相關產品
4. 三集瑞-KY，6862，毛利率 38~44%（台廠最高），AI 新兵

**實查清單（Phase 1 Exit 前必做）**：
- [ ] 三集瑞 2026 Q1/Q2 財報、年報、公開說明書（確認營收、毛利、產線狀態、泰國廠進展）
- [ ] 奇力新 2026 H1 財報（確認 AI 電感佔比、TLVR 進度、毛利率變化）
- [ ] 臺慶科上市/未上市狀態與財務資料可得性
- [ ] 乾坤科技基本面與 AI 電感產線
- [ ] 市場規模數據（全球電感市場 2026 年度預測、AI 伺服器電感佔比）
- [ ] NVIDIA Rubin / AMD MI350 出貨時程與業界預期（官方 guidance 或券商共識）

**7 lens 架構（PLAYBOOK Phase 1）**：
1. 循環位置（Supply cycle / Demand cycle）
2. 供給紀律（產能分佈、泰國廠對產業的影響、TLVR 認證門檻）
3. 需求結構（AI 伺服器數量 × 電感用量 × 單價升）
4. 價格機制（高客製化 → 高毛利 vs 量產壓力）
5. 競局與中國因素（台廠 vs 日廠、關稅與產地移轉）
6. 估值脈絡（毛利率 / 營收成長 / 產能擴產 ROE）
7. 催化劑（Rubin 出貨、泰國廠試產、新客戶認證）

**下一步**：
- Dispatch agents 走「多源對抗查核」（Codex + Qwen），各自独立重抓核心數字
- 逐条 ledger 記錄宣稱來源與驗證狀態
- 建 sources.md 與 sources.jsonl
