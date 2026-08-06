# 矽晶圓 × 四個官方金融 skill 運用打法（⚰️ legacy 歷史紀錄）

> ⚰️ **這是 2026-07 當時怎麼做的紀錄，不是現在該照著跑的 SOP。**
> 這條產線已停；新報告依 `stock-reports/report-workflow-system.md` 另起。

**當時目的**：把 model-builder / earnings-reviewer / equity-research / market-researcher 串成一條「看懂矽晶圓 → 買入決策 → podcast 素材」的產線。
**建立**：2026-07-19 · **歸檔**：2026-08-07（星期五） · 配套模型見同資料夾 `INDEX.md`

## 全景：四個 skill 當時各管一段（已停）

| Skill | 當時管什麼 | 當時頻率 |
| --- | --- | --- |
| **market-researcher** | 看產業：sector-overview / competitive-analysis / 跨國 comps / pptx | 一次打底 + 半年更新 |
| **model-builder** | 定錨：DCF / comps（✅ 已完成首發，在 `dcf/` `comps/`） | 大改假設時重建 |
| **equity-research** | 日常節奏：thesis-tracker / catalyst-calendar / morning-note / idea-generation | 每月對帳 + 事件驅動 |
| **earnings-reviewer** | 財報事件：earnings-preview → earnings-analysis → model-update | 每季三連發 |

---

## Phase 1 · 打底（一次性）

1. **`market-researcher:sector-overview`** — 矽晶圓產業地圖：全球五強格局（信越 / SUMCO / 環球晶 / Siltronic / SK Siltron）、**12 吋 AI/先進製程 vs 6–8 吋成熟製程的雙軌市場**、長約 vs 現貨價機制、上下游（多晶矽→長晶→切磨拋→磊晶）、美歐在地產能政策。
2. **`market-researcher:competitive-analysis`** — 四檔台廠 + 國際同業（SUMCO 3436.T / 信越 4063.T / Siltronic WAF.DE）跨國比較。核心問題：**台勝科 61x EV/EBITDA vs SUMCO 個位數，台灣溢價哪來**（稀缺籌碼？AI 敘事？資金結構？）——答案本身就是一集 podcast。
3. **model-builder**（已完成）— DCF 錨。結論已知：除中美晶外，現價買的是重估敘事不是中循環現金流。

## Phase 2 · 買入決策框架（當時做法；已停）

**當時對 DCF 的讀法**：不是「DCF 算 241 所以 1,240 不能買」，而是**認清你買的是動能/敘事倉**，進出場按動能規則走（接既有 momentum re-rating 系統），DCF 敏感度表當「你必須相信什麼」的風險刻度尺。

1. **`equity-research:thesis-tracker`** — 當時把「什麼成立才買/加碼」寫成可對帳論點並每月開獎；以下數字停在 2026-07：
   - 環球晶：月營收 YoY 連 3 個月轉正（目前 YTD −7.6%）、毛利率站回 28%+、12 吋長約價回穩
   - 台勝科：+15.8% 營收動能的持續性、EBIT margin 站回 12%+（目前 TTM 4.9%）
   - 中美晶：holdco 折價收斂的催化（處分/庫藏股/集團動作）；唯一 DCF 撐得住的一檔（−7%）
   - 合晶：上海合晶 12 吋 ramp 的良率/稼動率證據、capex 何時見頂
2. **`equity-research:catalyst-calendar`** — 當時追蹤每月 10 號月營收、季報日、法說會、**SUMCO/信越財報（產業風向球，通常早於台廠反應）**、美國廠里程碑、wafer 長約重談窗口。
3. **當時節奏**：每月 10 號跑一次論點對帳 → 加減碼決策 → 同一份產出直接變 podcast 開獎段落（接 error-ledger 開獎文化）。

## Phase 3 · 財報季三連發（當時規劃；已停）

1. **`earnings-preview`**（財報前一週）：這次看哪三個數字 + bull/bear 情境 → **podcast 預告集**
2. **`earnings-analysis`**（財報後）：beat/miss 拆解、guidance 變化 → **覆盤集**
3. **`model-update`**：把實際數字塞回 `dcf/` 模型藍字（營收、毛利率、netdebt），看隱含價值移動 → **「模型說話」段落**（改前 vs 改後）

## 當時的 Podcast 素材線

- 主題集：**「1,240 元的環球晶，DCF 只算得出 241 — 市場在買什麼？」**（DCF 錨 vs 動能定價，正接 momentum re-rating 題目）
- **中美晶 holdco 折價 50%**：買環球晶的另一張票？誠實講法：折價可能永遠不收斂，催化在哪
- **台灣溢價**：台勝科 61x vs SUMCO 個位數 EV/EBITDA
- 敏感度表 → 帶狀圖卡素材（照 `podcast/card-format-system.md` 慣例）
- **邊界紀律**：研究底稿與成稿當時分流；遷移後都在本 private repo 的對應 track 下

## 實務注意（當時踩坑紀錄；產線已停）

- 這四個 skill 預設接 **CapIQ / Daloopa / FactSet MCP——本環境都沒有**。台股資料當時走 FinMind pipeline（本目錄 `pipeline/` 現在預設拒絕執行）；國際同業（SUMCO/信越/Siltronic）FinMind 沒有，走網路 + 公司 IR。
- FinMind 陷阱：損益表=單季、現金流量表=累計（memory `finmind-statement-granularity-trap`），pipeline 已內建偵測，別繞過。
- 當時用過的觸發語：「幫矽晶圓做 sector overview」「做矽晶圓 catalyst calendar」「環球晶 earnings preview」「把 Q2 實際數字 update 進環球晶模型」。

> 現在照上述觸發語不會沿用這份 legacy fixture；請另起符合現行 gate 的 corpus。
