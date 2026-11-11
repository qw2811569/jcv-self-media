# R108 日月光 3711 現有 R82 model audit

盤點日期：2026-09-21（星期一）。本檔是只讀研究盤點；沒有改教學、簡報、VM 或 production code。

## 結論

現有 R82 四季 model 確實存在，`guide-mid` 的四季稀釋 EPS 為 **20.9316 元**，期間是 **2026Q3–2027Q2**。它是可重跑的獨立研究估算，不能稱為公司預測；其中只有 Q3 使用公司指引錨定，Q4–2027Q2 全部是研究假設。現有 consumer 只把它放在 research coverage 的 supplemental view，未接入代表股／方向分數／排名或正式課程模型。

## 精確來源與 model 內容

- Model output：`docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R82/research/ase/ase-model-output.json`
  - `/model_version` = `R82-ase-v1`；`/forecast_window` = `2026Q3–2027Q2`。
  - `/scenarios/guide-mid/four_quarter_eps_diluted_q2_share_basis` = `20.9316`。
  - 基準四季 EPS 是 Q2 稀釋加權股數基準，不是未來已確認的正式分母。
- 研究說明：`docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R82/research/ase/ase-model-story.md`。明載「研究估算，不是公司預測」及 Q4–2027H1 為研究假設。
- 可重跑腳本：同目錄 `build-ase-model.py`，指令為 `python3 build-ase-model.py --verify`。
- 官方輸入與原件均在 proof-extension：
  - `.../proof-extension/ase-primary-inputs-20260919.json`
  - `.../proof-extension/3711/2026Q2-presentation.pdf`（2026-07-30（星期四），Q3 guidance）
  - `.../proof-extension/3711/2026Q2-financial.pdf`（2026-08-10（星期一） 核閱財報）
  - `.../proof-extension/3711/claude-research-reviewed-20260919.md`（假設推導及更正邊界）

## 期間、歸母、股數

- Model window：2026Q3、2026Q4、2027Q1、2027Q2；四季合計 guide-mid EPS 20.9316。
- Q2 官方基準：合併營收 191,064 百萬元、營業利益 21,134、稅前 25,700、所得稅 4,172、NCI 460、歸母 21,068 百萬元；Q2 稀釋 EPS 的分子另扣子公司潛在普通股影響 280.880 百萬元，稀釋分子 20,786.987 百萬元。
- Q2 weighted shares：基本 4,386,711,875 股；稀釋 4,505,702,583 股。R82 以後者作四季主情境的 share basis。
- 2026-09-18（星期五） 官方 company-basics row：已發行普通股 **4,470,572,282 股**，來源 `.../proof-extension/raw/r73-twse-company-basics-listed-20260918.json`；這不是 Q2 weighted shares，不能互換。
- CB 另有初始全轉換敏感度 34,930,974.98 股（SGX offering memorandum）；R82 明載這不是已轉換股數，也不是正式 IAS 33 未來 EPS 分母。

## 收入、毛利、費用、稅與業外假設

- Q3（公司指引）：合併營收 QoQ +21%／+21.5%／+22%；合併毛利率 20.5%／21.0%／21.5%；合併營業利益率 11.5%／12.0%／12.5%。ATM 營收 QoQ +11%／+12%／+13%、毛利率 28%／28.5%／29%；EMS 營收約 +40%、營業利益率 3.2%／3.3%／3.4%。這些是公司 forecast，不是 Q3 actual。
- Q4–2027Q2：沒有公司季度指引。ATM／EMS 季增、ATM 毛利率、EMS OPM、ATM 營業費用率、業外、稅率、NCI、子公司潛在普通股調整都由研究者設情境。Q3 合併 OPM 減 ATM／EMS 分部 OI 的 bridge，Q4–2027Q2 延續，是明列的研究 bridge，不是可識別分部利益。
- 基準費用：ATM opex ratio 11.66%（Q2 actual `(34,491−19,782)/126,148`）；低／高為 11.9%／11.3%。EMS 基準 Q3 OPM 3.3%，後三季 3.0%。
- 基準稅率 16.24%（Q2 actual `4,172/25,700`）；低／高 18%／15%。NCI rate 2.14%（Q2 actual `460/(21,068+460)`）。
- 基準每季非營業利益 76.605 百萬元；低／高為 -1,436.455／4,495.884 百萬元。這是從 Q2 附註拆解出的研究敏感度，不是公司 guidance。
- 基準每季子公司潛在普通股分子調整 280.880 百萬元；低／高 350／210 百萬元，重複套用是研究假設。
- 基準 bridge total（四季）4,273.426 百萬元；若改成 zero bridge，EPS 20.1542；若每季固定 Q2 bridge -217 百萬元，EPS 19.9963。這顯示 20.9316 對 bridge 假設敏感。

## 2026-09-18（星期五） 官方 close

來源：`docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r89-observer/raw/twse-20260918.json`，TWSE listed snapshot，日期 2026-09-18（星期五）。3711 row：收盤 **638.00**、漲跌 +24.00、成交股數 27,928,565、官方 TTM 本益比 **46.16**。該 row 不是 R82 的 9/16 comparison price 605 元。

## 能否接 25 倍情境

可以作為「研究假設情境」機械接上，但不能宣稱是券商／市場前瞻估值。計算為 `20.9316 × 25 = 523.29 元`；相對 9/18 close 638 元為 **-17.98%**。以 638 元除以該 model EPS，現價對 R82 guide-mid 是約 **30.48x**。

25x 的可辯護邊界：R82 有同日 9/16 官方 TTM PE 3711 = 43.78x、排除 3711 的 8 家封測 peer median = 27.155x；9/18 TWSE row 為 46.16x。故 25x 可被寫成低於自身當下 TTM、接近同業中位數的條件化 normalization multiple，但目前沒有獨立 forward-PE source 或已選定的 25x contract。不能把 25x 寫成「合理目標倍數已驗證」，也不能以尚未公布的 Q3 actual 當現在建模前提。

## Consumer 現況與缺口

`proof-extension/research-coverage-status.json` 的 `/consumer_wiring` 明載 `SUPPLEMENTAL_VIEW`、`score_effect: none`、`modeled_company_count_effect: none`；3711 entry 明載 `same-direction additional company; not representative; not consumer-wired`。目前實際 consumer 只有：

- `docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/research-coverage-view.mjs` → `renderResearchCoverage`
- `docs/self-media/lecture/新手投資講座/factor-status-view.mjs` 的 supplemental section
- `docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/build-observer.mjs` 的 supplemental section

缺的是：正式代表股／方向 score 的接線、forward PE 選定與契約、可供課程排名消費的 model manifest／published artifact，以及將 model 的 25x 情境與 9/18 close 接到正式輸出。現況不能回報為已接入課程或排名。

## 邊界

R82 的 Q3 guidance 是公司預測、不是實績；Q4–2027Q2 是研究假設。任何未來 Q3 公布資料都必須另行取得後才能做 actual-vs-model 檢查，不能倒灌成目前 model 前提。
