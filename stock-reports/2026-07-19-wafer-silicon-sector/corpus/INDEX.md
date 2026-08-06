> ⚠️ **已歸檔的 legacy fixture（2026-08-07（星期五）遷入 self-media）**
> 這份研究產於舊版 PLAYBOOK；`sources.jsonl` 缺現行 schema 欄位、無
> `data-lock`，現行 `validate_ledger.py` 對它的正確結果是紅燈：
> `ledger: FAIL (394)`，其中 root witness 是 `sources.md` 缺 anchored
> `ledger_count: N`。
>
> **參考結論可以；複製檔案格式當模板不可以。** 新報告依
> `stock-reports/report-workflow-system.md` 另起。
>
> `pipeline/` 是不可重現的 provenance snapshot，不是活的研究 pipeline。
> 五支 Python producer 預設由 `_archived.py` 以 exit 2 拒絕；三支 `.mjs`
> 對缺少或錯誤的 `PODCAST_VALUATION_MJS`、`WAFER_DATA_DIR`、
> `WAFER_ANALYSIS_JSON` fail-loud。守衛與 expected-fail 由
> `research/scripts/research/test_wafer_legacy_fixture.py` 實跑。

# 矽晶圓族群研究 — wafer-silicon

**建立**：2026-07-19 · 首發 = 官方 model-builder plugin 四檔 DCF + comps（市場資料截至 2026-07-17 收盤）
**⚠️ fixture 相容性**：本研究是 PLAYBOOK v1.0 時代產物——`pipeline/sources.jsonl` 未含 v1.2 schema 全欄位、無 `data-lock.json`、verify report 未分四層（`validate_ledger.py` 對本目錄 FAIL 屬預期）。**結論可參考；檔案格式不得當新標的模板**，新標的按 `stock-reports/report-workflow-system.md` v1.2 起建。
**定位**：⚰️ 已歸檔的歷史快照；記錄 2026-07 那次研究的模型、結論與驗證證據，之後不再往這裡累積。要接續研究請另開新報告目錄。

## 📁 檔案分類

| 位置 | 內容 |
| --- | --- |
| `sector-overview.md` | 全球矽晶圓產業 sector overview（2026-07-19 **Rev 2.2 · Codex+Qwen 雙 sign-off 保留意見無**，終評 9.6/9.5/9.2 · 7 lens 網路研究 + 對抗查核 + 15 輪審修 50+ findings：循環位置/供給紀律/LTA/日廠信號/中國威脅/估值脈絡/催化劑含觸發條件。後續擴建項：capacity bridge、日德同日倍數、歷史估值 band） |
| `pipeline/sources.md` + `sources.jsonl` | claim ledger v3：20 條 verdict 全文 + 95 條 findings 逐條 claim_id/status/corrected_claim/verdict_ref（機器可稽核；已標 corrected 7/refuted 1/not-adopted 4） |
| `premium-decomposition.md` | 溢價拆帳（2026-07-19 三方深挖）：七年河流實證 × 合約供給 bottom-up × AI 需求 top-down 收斂——可守區 ≈ 舊天花板 1.3-1.6 倍 ≈ 21-22 缺貨帶；敘事溢價環 +61%/中美 +8%/台勝 +54%/合 +108% + 四張 release gate。腳本 `pipeline/river7y.mjs` `tiandi_bands.mjs` `tiandi_forward.mjs` |
| `chips-momentum.md` | 短期籌碼＋量價（2026-07-20 三方）：事件週判定 中美晶=佈局／環球晶=換手+回補／台勝科·合晶=沖出；MA20 生命線 1,194/204/409/145；分點習性類型學（隔日沖點/外資通道/波段實戶反推法）；外資持股％含策略性股東口徑警告 |
| `dcf/` | 四本 DCF 估值模型（環球晶 6488 / 中美晶 5483 / 台勝科 3532 / 合晶 6182），每本 = DCF + WACC + Checks 三張表 |
| `comps/` | 矽晶圓四檔 comparable company analysis（營運指標 + 估值倍數 + 統計 + 中美晶 SOTP 參考） |
| `pipeline/` | legacy 產出快照：五支 Python producer + 三支 `.mjs` + `_archived.py` 守衛 + `analysis.json` / `verify_report.json` 凍結證據 |
| `SKILLS-PLAYBOOK.md` | 四個官方金融 skill（model-builder / earnings-reviewer / equity-research / market-researcher）串成「理解 → 買入 → podcast」的運用打法 |

## 📊 估值結果快照（asOf 2026-07-17）

| 檔 | 現價 | Bear | Base | Bull | Base 隱含空間 | WACC | TV/EV |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 環球晶 6488 | 1,240 | 71 | **241** | 472 | −81% | 10.9% | 81% |
| 中美晶 5483 | 235.5 | 99 | **218** | 388 | −7% | 7.5% | 87% |
| 台勝科 3532 | 424 | 28 | **77** | 147 | −82% | 10.0% | 76% |
| 合晶 6182 | 149.5 | 2.6 | **13.5** | 29.7 | −91% | 10.6% | 88% |

（2026-07-19 Rev2：合晶股數依 TPEx 7/17 實查修正為 593.64M（原 2026Q1 股本 573.6M），四本模型重建重驗全綠；其餘三檔股數仍為 2026Q1 資產負債表口徑——已知限制。驗證範圍=算術/公式一致性，經濟假設未被驗證。）

一句話結論：**除中美晶外，現價定價的是結構性重估/動能，不是中循環現金流**（環球晶連 Bull 再加每年 +4pp 成長 +4pp margin 也只到 634）。中美晶是唯一貼近 DCF 的，comps 檔內建 holdco 折價活公式（市值 ≈ 46.64%×環球晶持股市值的 50%；持股比 2025 年報實查，`premium-decomposition.md` 補遺節）。

## 🛠 模型怎麼用

- `DCF!B4` 輸入 1/2/3 切 Bear/Base/Bull，全模型（含敏感度表）即時重算
- **藍字 = 可改的輸入**（都附來源註解）、黑字 = 公式、綠字 = 跨表連結
- 三張 5×5 敏感度表在 DCF 表底部：① WACC×終值成長 ② 營收成長Δ×EBIT marginΔ（相對所選情境）③ Beta×無風險利率；中心格 = 基準情境
- `Checks` 表全部應為 TRUE（EV 勾稽 / 中心格對齊 / 終值<WACC…）

## ✅ 驗證狀態（證據：`pipeline/verify_report.json`）

- `formulas` 套件全公式重算：**零 Excel 錯誤**；獨立 Python 平行計算三情境 × 四檔**逐分吻合**；case selector 切換驗證通過
- 官方 `validate_dcf.py` 全 PASS（餘下 warning 為該腳本自身限制：找英文標籤/建議獨立 Sensitivity sheet 與 skill 本文矛盾/腳本 `.get` bug）
- 資料交叉驗證：2024 年營收 vs 月營收合計 ratio 1.000（四檔）、P/B 自算 vs FinMind PBR 一致

## ⚠️ 假設與已知限制（誠實揭露）

1. **終值佔 EV 76–88%**：高於教科書 50–70%；谷底進場的循環股必然後置，敏感度①就是這個風險的刻度
2. **中美晶 NCI 占比 45%、合晶 30% 為 [ASSUMPTION]**（藍字可改），對這兩檔結果影響大；中美晶=消合併後歸屬少數股東的價值比例（環球晶 49% 為主）
3. WACC 用 CAPM：beta 為 3 年週報酬 vs 加權指數實算（1.17–1.75，高 beta → 高折現率）；rf 1.55%、ERP 5.5% 為假設
4. FinMind 粒度陷阱：**損益表=單季值、現金流量表=累計值**，pipeline 內建實證偵測（memory `finmind-statement-granularity-trap`）
5. 台勝科 kd 推算失真（建廠利息資本化），改用 1.6% 假設

## 🔁 重跑 / 更新

⚰️ 本目錄已歸檔；這段只記錄當時流程。五支 Python producer 預設 exit 2，三支 `.mjs` 缺依賴時明確非零退出。新研究請依 `stock-reports/report-workflow-system.md` 另起，不要在這份凍結 fixture 上更新。
