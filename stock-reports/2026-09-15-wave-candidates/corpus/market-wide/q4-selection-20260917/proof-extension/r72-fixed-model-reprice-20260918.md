# R72 固定模型重估：全覆蓋版

研究日：2026-09-20（星期日）。價格日：2026-09-18（星期五）。按 code 去重後 **33 檔**：20方向代表股全數、原A/B八檔全數、r18十一列全數，以及其餘較晚common-window模型。

固定原模型 EPS、股數、倍數及直接 target，只換官方收盤。`adopted_same_window_base` 才是已採同窗基準；`conditional_model` 保留條件算術但不可視為已採基準。沒有採用 target 的公司留缺；華邦採含 CB 的低緣，世芯採較晚裁定的 20 倍。

## 全表

|股票|覆蓋／模型|9/16收盤|固定target|9/18收盤|新空間|主要缺口|來源|
|---|---|---:|---:|---:|---:|---|---|
|3231 緯創|direction_1_ODM／伺服器、original_grade_A<br>adopted_same_window_base · same_window_base|183.00|269.1093|186.50|+44.29%|無重大缺口|`wistron-forward-model.json#results.base.fair_price_plus_potential_shares`|
|2345 智邦|direction_2_高速交換器<br>adopted_same_window_base · same_window_base|1840.00|2564.7702|1855.00|+38.26%|25倍為研究折讓|`proof-extension/challengers-models.json#companies.2345.base`|
|2376 技嘉|original_grade_A<br>external_target_reference · external_target_bridge|350.00|487.0000|356.00|+36.80%|外部目標期限與倍數配對未閉合；不能視為同窗自建target|`proof-extension/original-candidate-bridge-20260918.json#2376.external_targets[0]`|
|6213 聯茂|direction_5_CCL<br>adopted_same_window_base · same_window_base|550.00|689.1730|505.00|+36.47%|25倍為研究定價|`iteq-common-window.json#scenarios.base`|
|6781 AES-KY|direction_8_BBU備援電源<br>adopted_same_window_base · same_window_base|1005.00|1363.1467|1010.00|+34.97%|缺具名Q4公司事件；24倍缺當期forward錨|`proof-extension/challengers-models.json#companies.6781.base`|
|2344 華邦電|direction_4_NOR／一般DRAM<br>adopted_same_window_base · same_window_cb_low|169.00|235.4225|179.50|+31.15%|缺具名Q4公司事件；新CB發行與轉換條款未定；採全額轉股低緣|`proof-extension/latest-comparison.json#winbond_new_cb.rows[assumed_conversion_price=150]`|
|8210 勤誠|original_grade_B<br>conditional_model · conditional_sensitivity_base|883.00|1142.5175|902.00|+26.66%|2026H2 EPS=H1×1.25為條件假設；股數未在橋接檔閉合|`proof-extension/original-candidate-bridge-20260918.json#8210.conditional_h2_sensitivity[h2=1.25]`|
|3017 奇鋐|direction_3_散熱<br>adopted_same_window_base · same_window_base|3175.00|4071.4923|3430.00|+18.70%|30倍為研究定價|`cooling-common-window.json#results.base`|
|6442 光聖|direction_6_光通訊／矽光子<br>adopted_same_window_base · same_window_base|1575.00|1843.9937|1575.00|+17.08%|35倍為研究定價|`optical-common-window.json#cases.base`|
|2330 台積電|r18_model、direction_10_先進封裝<br>conditional_model · r18_conditional_model|2380.00|2778.2800|2460.00|+12.94%|Q4 +5%、2027H1持平及正常化業外／歸母留存率皆為研究假設；25倍下未達40%|`proof-extension/r18-unmodeled-directions-20260918.json#models[2330]`|
|3661 世芯-KY|direction_7_ASIC<br>conditional_model · conditional_multiple_base|3345.00|3827.2000|3540.00|+8.11%|缺具名Q4公司事件；20倍為研究定價；股數未在條件籃子閉合|`proof-extension/conditional-candidate-basket-20260918.json#candidates[3661].base_condition_price`|
|2883 凱基金|direction_16_金融<br>adopted_comparable_base · pb_comparable_base|39.15|40.2687|39.30|+2.46%|缺具名Q4事件；2026-09-18（星期五）同日國泰金PB（110.50／69.37）為研究比較倍數，不是獲利預估|`proof-extension/r103-financial-pb/comparison.json#rows[code=2882]`|
|6274 台燿|<br>adopted_same_window_base · same_window_base|1415.00|1372.3190|1370.00|+0.17%|25倍為研究定價|`tuc-forward-model.json#case_results.base`|
|1519 華城|r18_model、direction_12_重電／電網<br>conditional_model · r18_conditional_model|706.00|427.9800|721.00|-40.64%|12.5%成長與Q2淨利率外推為研究假設；工程認列時點不等於訂單能見度|`proof-extension/r18-unmodeled-directions-20260918.json#models[1519]`|
|1560 中砂|direction_9_半導體製程耗材<br>adopted_same_window_base · same_window_base|741.00|538.0098|896.00|-39.95%|30倍為研究定價；基準價低於現價|`proof-extension/challengers-models.json#companies.1560.base`|
|3037 欣興|r18_model、direction_11_ABF載板<br>conditional_model · r18_conditional_model|961.00|550.2600|981.00|-43.91%|Q3至Q4毛利26–27%與後續持平為研究假設；Q2 EPS含大額處分與評價收益|`proof-extension/r18-unmodeled-directions-20260918.json#models[3037]`|
|3211 順達|r18_model<br>conditional_model · r18_conditional_model|370.00|176.3500|368.00|-52.08%|Q3至2027H1營收與6.5–7%淨利率為研究假設；24倍取自AES比較而非公司指引|`proof-extension/r18-unmodeled-directions-20260918.json#models[3211]`|
|8227 巨有科技|r18_model<br>conditional_model · r18_conditional_model|272.00|117.9600|279.00|-57.72%|Q4 4nm NRE時點、20%毛利率與2027營收皆為研究假設；Q2獲利59%來自業外|`proof-extension/r18-unmodeled-directions-20260918.json#models[8227]`|
|3491 昇達科|r18_model、direction_20_低軌衛星<br>conditional_model · r18_conditional_model|1440.00|563.3200|1565.00|-64.01%|Q4營收11億及2027H1成長20%為研究假設；巨頻少數股權未扣，模型偏樂觀|`proof-extension/r18-unmodeled-directions-20260918.json#models[3491]`|
|3081 聯亞|r18_model<br>conditional_model · r18_conditional_model|2805.00|897.9600|2880.00|-68.82%|Q4至2027Q2各季+10%為研究假設，35倍亦非公司指引；達+40%需約153倍|`proof-extension/r18-unmodeled-directions-20260918.json#models[3081]`|
|1303 南亞|direction_19_塑化<br>target_missing · direction_representative_no_target|224.00|缺|238.00|缺|缺具名Q4事件；個人舊交易非本輪估值|`proof-extension/r18-direction-evidence-matrix-20260918.json`|
|2327 國巨|direction_14_被動元件<br>adopted_same_window_base · same_window_base|536.00|480.4869|550.00|-12.64%|缺具名Q4事件；9/15凱美TTM 28.25倍取約8%研究折讓為26倍；國巨自身TTM 36.16倍只作交叉參考；基準target低於9/18現價|`proof-extension/r82-yageo-zerone-contract.json#companies[2327]`|
|2356 英業達|original_grade_B<br>target_missing · original_candidate_no_current_target|61.70|缺|61.70|缺|沒有已採用的2026H2–2027H1固定target模型|`../../../../../../podcast/source-artifacts/2026-05-28-a-grade-doubler.md`|
|2404 漢唐|direction_13_先進製程廠務<br>adopted_same_window_base · same_window_base|1035.00|1152.0952|1125.00|+2.41%|缺具名Q4事件；2026-09-16（星期三）官方同日PE；七家同業集合與中位數18.49倍為研究選擇|`proof-extension/latest-comparison.json#comparable_models[2404]`|
|2451 創見|original_grade_B<br>target_missing · original_candidate_no_current_target|282.50|缺|283.00|缺|沒有已採用的2026H2–2027H1固定target模型|`../../../../../../podcast/source-artifacts/2026-05-28-a-grade-doubler.md`|
|3029 零壹|direction_17_資訊服務<br>adopted_same_window_base · same_window_base|119.50|124.2618|125.00|-0.59%|缺具名Q4事件；9/15零壹自身TTM 16.90倍套同窗EPS；獲利窗口不同，屬研究假設；基準target低於9/18現價|`proof-extension/r82-yageo-zerone-contract.json#companies[3029]`|
|3163 波若威|r18_model<br>target_missing · r18_unqualified_no_target|663.00|缺|665.00|缺|H1 2026 報表 EPS 3.96 元，但營業利益只有 45.1 百萬元（H1 營收 1,247.9 百萬、營益率 3.6%）；稅前 346.5 百萬元裡 301.4 百萬元是業外（Q1 217.6、Q2 83.8，主要為金融資產評價）。本業 EPS 只有約 0.38 元／半年，業外評價不能往前推四季。分子是評價損益不是營運，所以不建同窗 PE 模型。|`proof-extension/r18-unmodeled-directions-20260918.json#models[3163]`|
|3324 雙鴻|original_grade_B<br>target_missing · external_cases_no_selected_base|1360.00|缺|1480.00|缺|外部估值案例並存但base_case_selected=null|`../cooling-ccl-valuation-inputs.json#companies[3324]`|
|3363 上詮|r18_model<br>target_missing · r18_unqualified_no_target|684.00|缺|683.00|缺|H1 2026 官方 EPS −1.20 元（Q1 −0.98、Q2 −0.22），Q2 毛利只剩 0.98 百萬元（GM 0.23%）；沒有正的獲利基底、沒有公司獲利指引，唯一外部 2026 EPS 2.69 元是 2025-12-31（星期三） 匿名法人估計且已被 H1 虧損否證。用 PE 建同窗模型會是憑空造分子。|`proof-extension/r18-unmodeled-directions-20260918.json#models[3363]`|
|3443 創意|same_window_earnings_only<br>target_missing · same_window_earnings_only|6170.00|缺|7150.00|缺|前瞻倍數未校準，原模型沒有可採基準target|`asic-common-window.json#scenarios.base`|
|6446 藥華藥|direction_15_藥品／CDMO、original_grade_B<br>adopted_same_window_base · same_window_base|1205.00|1143.8371|1180.00|-3.06%|Q4事件已具名定日，獲利連結未量化；40倍研究定價；錨定2027FY，非2026H2–2027H1同窗券商估值；2027H1年增30%為研究假設；基準target低於9/18現價|`proof-extension/latest-comparison.json#comparable_models[6446]`|
|6782 視陽|direction_18_醫材／隱形眼鏡<br>target_missing · direction_representative_no_target|231.50|缺|240.00|缺|缺具名Q4事件；缺同窗目標價與倍數|`proof-extension/r18-direction-evidence-matrix-20260918.json`|
|8086 宏捷科|original_grade_A<br>target_missing · original_candidate_no_current_target|107.50|缺|111.00|缺|沒有已採用的2026H2–2027H1固定target模型|`../../../../../../podcast/source-artifacts/2026-05-28-a-grade-doubler.md`|

## 9/18 仍達 40%

- **3231 緯創：+44.29%**。Q4缺口：無；模型缺口：無。

## 衝突裁決

- **3661**：`r18 25× / 4783.96` → 採 `later base 20× / 3827.2`。後續評分與conditional basket明定20倍保守基準；不得以25倍headline覆蓋。
- **2344**：`未計CB 241.4078164422；CB區間235.4225–237.2945` → 採 `CB全轉低緣235.4224986792`。按最新稀釋裁定採保守低緣。
- **6274**：`外部2170／2032.5情境` → 採 `自建同窗base 1372.3189913467`。較晚完整同窗模型優先於外部年度目標。
- **3443**：`外部8600與算術multiple grid` → 採 `target=null`。模型明示forward multiple未校準。
- **3324**：`外部1850／1410／1353案例` → 採 `target=null`。valuation input明示base_case_selected=null。
- **2376**：`外部487／490` → 採 `低緣487`。保留直接外部target低緣；倍數與期限仍未閉合。
- **8210**：`H2敏感度1.0／1.25／1.5／2.0` → 採 `H1×1.25 base 1142.5175`。不採1.5倍跨40 headline。

## 價格與來源驗證

- 9/16及9/18兩市場daily raw均直接核 response body 的 `date`；不是snapshot抓取時間或時區推算。路徑、回傳日期與SHA見JSON。
- 33檔全部另用TWSE `STOCK_DAY`／TPEx `tradingStock` 核9/18收盤，33/33一致。屬同交易所不同端點，不是獨立機構第二源。
- 所有掃描原件與SHA見JSON `source_inventory`；不存在的來源不會被當成證據。
