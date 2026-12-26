# RS-33 離線盤點表（2026-12-09（星期三））

由 `make_offline_inventory.py` 從 `ba2f4e6e` 候選與本機原件產生；機器版 `evidence/2026-12-09-rs33-offline-inventory.json`。全程網路隔離。頁碼是 PDF 實際頁序。SHA 只列前 12 碼，完整值在機器版。

結論：**HAS_VALUE**＝候選已有值，本輪不動；**LOCAL_CANDIDATE_BLOCKED**＝本機有相關原件但不能補（沒寫期限、或內容不足）；**NO_LOCAL_ORIGINAL**＝查過的本機原件沒有可判本欄的內容。

## 各欄統計

| 欄 | HAS_VALUE | LOCAL_CANDIDATE_BLOCKED | NO_LOCAL_ORIGINAL |
| --- | ---: | ---: | ---: |
| 轉 | 6 | 9 | 5 |
| 缺 | 1 | 4 | 15 |
| 漲 | 1 | 4 | 15 |
| 估值 | 2 | 18 | 0 |
| 催化 | 1 | 5 | 14 |
| 標題 | 0 | 0 | 20 |

## 「本機有原件但不能補」再拆

「本機有原件但不能補」再拆兩類；RS-33 初判，未經獨立研究審查。

- **a 類（內容足以判級，只缺原件期限）：0 格**
- **b 類（內容本身不足）：40 格**
  - 轉 9：D03-轉、D05-轉、D08-轉、D10-轉、D11-轉、D12-轉、D14-轉、D18-轉、D20-轉（本人 W-A：公司整體占比不能代替同期間該業務出貨與營益拆分；rubric turnLevels 0＝只有既有業務景氣）
  - 缺 4：D05-缺、D09-缺、D10-缺、D19-缺（RS-54 retainedGaps 前例：供給或產能數字要對上同規格未交量、訂單或交期）
  - 漲 4：D09-漲、D10-漲、D14-漲、D19-漲（RS-54 retainedGaps 前例：要具名同規格品項、價格基期與生效日）
  - 估值 18：D01-估值、D02-估值、D03-估值、D04-估值、D05-估值、D06-估值、D07-估值、D08-估值、D09-估值、D10-估值、D11-估值、D12-估值、D13-估值、D14-估值、D15-估值、D16-估值、D17-估值、D18-估值（要同窗 EPS（口徑已定）與重驗過的可比倍數；本機只有 Q2／Q3 財報與市場現值比率，沒有倍數依據）
  - 催化 5：D01-催化、D05-催化、D09-催化、D15-催化、D20-催化（要 2027Q1 具名事件、日期與獲利連結；本機原件時點都不在 Q1 或沒有獲利連結）

最接近 a 類的邊界格（仍判 b）：

- D10-缺（2330 缺）：公司原話「需求仍遠高於供給能力」，但回答的是整體 AI 需求，沒有拆到先進封裝產能或交期
- D11-轉（3037 轉）：有具名 AI Data Center 營收占比（49%→68%），寬鬆看可算「具體新方向」0.5；但照 W-A，占比不能代替出貨與營益拆分
- D14-漲（2327 漲）：公司說毛利率受惠「價格調整」，但沒有品項、幅度與生效日，比 RS-54 已判不足的 1560 更模糊

### 若放寬無期限例外到非財因子

若本人把「原件沒寫期限，來源到期日視同 R」放寬到非財因子，實際受影響的是已有值、效期空白的格，不是上面 b 類。

- 直接受影響 3 格：D04-轉、D07-轉、D15-轉（已有 RS-54 值與 observedAt，來源原件本身沒寫期限；放寬後 validUntil 可取 R）
- 不適用、沒有來源：D19-估值、D20-估值（method none，沒有任何來源；例外只及「已取得但未載期限的來源」，不能替代缺失原件，要另裁本期不估的效期）
- 不適用、W-A 停用：D01-轉（本人 W-A 停用：缺 S2／S3 必要來源，不是期限問題）
- 另裁、重驗點已過：D04-缺、D04-漲、D09-轉、D19-轉、D19-催化（效期是 RS-52（2026-11-24）或 RS-54（2026-12-31）自訂的重驗點，已早於 2027-01-04；R 能否取代過期重驗點要另裁）

## 逐格

| 格 | 代表股 | 修前 | 結論 | 候選原件（SHA 前 12 碼／定位／可得時點／自載期限） | 卡點 |
| --- | --- | --- | --- | --- | --- |
| D01-轉 | 3231 緯創 | 0.5／pending＠None | HAS_VALUE | — | 本人 12/06 W-A：S1 在、S2／S3 缺，停用，validUntil null；12/06 已准的 3 個 GET 仍未補到 S2／S3 |
| D01-缺 | 3231 緯創 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報 p.4–8 只有轉型與產品布局，沒有整櫃伺服器未交訂單、供貨缺口或交期 |
| D01-漲 | 3231 緯創 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報與 11 月公告沒有同規格整櫃伺服器成交價或調價 |
| D01-估值 | 3231 緯創 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-3231-2026Q3` c52d74616301／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`3231-filing-2025q4` 本機無檔／2025 全年合併財報（IFRS Q4 報表是全年累計）／取得 2026-11-21／期限 未載<br>`3231-filing-2026q1` 本機無檔／2026Q1 合併財報／取得 2026-11-21／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 3231 列（資料日 2026-11-20，本益比 9.88、淨值比 1.89）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報 bytes（RS-54 11/21 取得過但只留回應 SHA），湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D01-催化 | 3231 緯創 | None/None/None＠None | LOCAL_CANDIDATE_BLOCKED | `3231-mops-20261111-5` b69896e48bf5／主旨：代子公司 WIMX（墨西哥）公告擬進行建築物改良／取得 2026-11-21／期限 未載<br>`3231-mops-20261111-1` 62acbc0cc2e8／主旨：本公司擬進行建築物改良及取得機器設備／取得 2026-11-21／期限 未載<br>`3231-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3231-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3231-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3231-mops-nov` 961ac4029017／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；RS-54 retainedGaps：墨西哥伺服器追加資本支出，缺 Q1 投產、具名交付與獲利連結 |
| D01-標題 | 3231 緯創 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D02-轉 | 2345 智邦 | None／pending＠None | NO_LOCAL_ORIGINAL | `2345-mops-nov` a0a8e3b9f989／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有智邦 2026Q3 簡報；IR／產品頁 RS-54 回 403 |
| D02-缺 | 2345 智邦 | None／pending＠None | NO_LOCAL_ORIGINAL | `2345-mops-nov` a0a8e3b9f989／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D02-漲 | 2345 智邦 | None／pending＠None | NO_LOCAL_ORIGINAL | `2345-mops-nov` a0a8e3b9f989／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D02-估值 | 2345 智邦 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-2345-2026Q3` 6f4f5a71b32f／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 2345 列（資料日 2026-11-20，本益比 16.84、淨值比 8.38）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D02-催化 | 2345 智邦 | None/None/None＠None | NO_LOCAL_ORIGINAL | `2345-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2345-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2345-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2345-mops-nov` a0a8e3b9f989／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；本機沒有 2027Q1 具名事件、日期或獲利連結的原件 |
| D02-標題 | 2345 智邦 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D03-轉 | 3017 奇鋐 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `3017-deck-20261110m001` 55434dc19237／PDF p.13 應用別營收（Server 2026Q3 388 億元、占 65%，2025Q3 54%）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：RS-54 coverage：追 ASIC 水冷平台與客戶交付，待法說原話；營益未拆 |
| D03-缺 | 3017 奇鋐 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報為財報與營收組合，沒有散熱件或液冷件的未交訂單、交期 |
| D03-漲 | 3017 奇鋐 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報沒有同規格散熱件售價或議價資料 |
| D03-估值 | 3017 奇鋐 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-3017-2026Q3` e6dffabe1136／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`3017-filing-2025q4` 本機無檔／2025 全年合併財報（IFRS Q4 報表是全年累計）／取得 2026-11-21／期限 未載<br>`3017-filing-2026q1` 本機無檔／2026Q1 合併財報／取得 2026-11-21／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 3017 列（資料日 2026-11-20，本益比 24.38、淨值比 12.93）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報 bytes（RS-54 11/21 取得過但只留回應 SHA），湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D03-催化 | 3017 奇鋐 | None/None/None＠None | NO_LOCAL_ORIGINAL | `3017-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3017-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3017-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3017-mops-nov` 97de0e5f1738／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；RS-54 retainedGaps：11 月簡報未列 2027Q1 具名液冷客戶交付 |
| D03-標題 | 3017 奇鋐 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D04-轉 | 2344 華邦電 | 0.5／outlook＠None | HAS_VALUE | — | RS-54 0.5（CUBE 2027 量產展望），原件未給效期，validUntil null |
| D04-缺 | 2344 華邦電 | 0.5／outlook＠2026-11-24 | HAS_VALUE | — | RS-52 update 0.5／outlook，validUntil 2026-11-24 已過期（早於 2027-01-04） |
| D04-漲 | 2344 華邦電 | 0.5／outlook＠2026-11-24 | HAS_VALUE | — | RS-52 update 0.5／outlook，validUntil 2026-11-24 已過期（早於 2027-01-04） |
| D04-估值 | 2344 華邦電 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-2344-2026Q3` 4b9458352768／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`2344-filing-2025q4` 本機無檔／2025 全年合併財報（IFRS Q4 報表是全年累計）／取得 2026-11-21／期限 未載<br>`2344-filing-2026q1` 本機無檔／2026Q1 合併財報／取得 2026-11-21／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 2344 列（資料日 2026-11-20，本益比 5.75、淨值比 1.94）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報 bytes（RS-54 11/21 取得過但只留回應 SHA），湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D04-催化 | 2344 華邦電 | None/None/None＠None | NO_LOCAL_ORIGINAL | `2344-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2344-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2344-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2344-mops-nov` e2b024fb9ed0／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；RS-54 retainedGaps：CUBE 量產只到年份；新 16 Gb DDR4／LPDDR4 量產排在 2027Q2 |
| D04-標題 | 2344 華邦電 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D05-轉 | 6213 聯茂 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `6213-deck-20261117m001` eb441e96e5a6／PDF p.10（高頻高速材料需求、M6–M8 產品線）、p.20（基礎建設占 3Q26 74%、季增 37.3%）、p.26（AI 伺服器用 CCL 規格）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：RS-52 要低損耗材料量產、產品別營收占比與獲利；簡報只到應用別 |
| D05-缺 | 6213 聯茂 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `6213-deck-20261117m001` eb441e96e5a6／PDF p.11–12（各廠產能與 2026–2030 擴產規劃）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：沒有成品供需或交期 |
| D05-漲 | 6213 聯茂 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報 p.2 的「價格波動」只在免責聲明；沒有同等級 CCL 成交價或調價 |
| D05-估值 | 6213 聯茂 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-6213-2026Q3` 99736f68589a／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 6213 列（資料日 2026-11-20，本益比 25.45、淨值比 4.99）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D05-催化 | 6213 聯茂 | None/None/None＠None | LOCAL_CANDIDATE_BLOCKED | `6213-mops-20261106-2` 2264847f992a／主旨：無錫擴廠預算追加／取得 2026-11-21／期限 未載<br>`6213-deck-20261117m001` eb441e96e5a6／PDF p.12 銅箔基板產能規劃 2026–2030（華東、泰國擴產）／取得 2026-11-21／期限 未載<br>`6213-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6213-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6213-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6213-mops-nov` 6385d84decb1／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；RS-54 retainedGaps：無錫擴廠追加預算，缺第一批商用交貨季度 |
| D05-標題 | 6213 聯茂 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D06-轉 | 6442 光聖 | None／pending＠None | NO_LOCAL_ORIGINAL | `6442-mops-nov` 505ccfa63509／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有光聖簡報 |
| D06-缺 | 6442 光聖 | None／pending＠None | NO_LOCAL_ORIGINAL | `6442-mops-nov` 505ccfa63509／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D06-漲 | 6442 光聖 | None／pending＠None | NO_LOCAL_ORIGINAL | `6442-mops-nov` 505ccfa63509／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D06-估值 | 6442 光聖 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-6442-2026Q3` ec322d17232e／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 6442 列（資料日 2026-11-20，本益比 20.12、淨值比 4.58）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D06-催化 | 6442 光聖 | None/None/None＠None | NO_LOCAL_ORIGINAL | `6442-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6442-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6442-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6442-mops-nov` 505ccfa63509／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；本機沒有 2027Q1 具名事件、日期或獲利連結的原件 |
| D06-標題 | 6442 光聖 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D07-轉 | 3661 世芯-KY | 0.5／pending＠None | HAS_VALUE | — | RS-54 0.5（N3 量產），原件未給效期，validUntil null |
| D07-缺 | 3661 世芯-KY | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報 p.9 只講 N3 量產與 N2 即將 tape-out，沒有服務供給、未滿足訂單或交期 |
| D07-漲 | 3661 世芯-KY | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報沒有同製程 ASIC 服務單價 |
| D07-估值 | 3661 世芯-KY | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-3661-2026Q3` 50fa05ad2a17／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 3661 列（資料日 2026-11-20，本益比 35.86、淨值比 4.39）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D07-催化 | 3661 世芯-KY | None/None/None＠None | NO_LOCAL_ORIGINAL | `3661-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3661-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3661-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3661-mops-nov` 59a4d50150a3／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；RS-54 retainedGaps：N2 即將 tape-out，沒有 Q1 公告日期 |
| D07-標題 | 3661 世芯-KY | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D08-轉 | 6781 AES-KY | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `6781-deck-20261105m001` c2a3d188ad6f／PDF p.4–9 單季營收、毛利、營益、EPS／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：簡報無產品別拆分 |
| D08-缺 | 6781 AES-KY | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報只有財務數字，沒有 BBU 出貨缺口或交期 |
| D08-漲 | 6781 AES-KY | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報沒有同容量 BBU 售價 |
| D08-估值 | 6781 AES-KY | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-6781-2026Q3` 39299a38dd22／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 6781 列（資料日 2026-11-20，本益比 12.85、淨值比 2.68）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D08-催化 | 6781 AES-KY | None/None/None＠None | NO_LOCAL_ORIGINAL | `6781-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6781-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6781-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6781-mops-nov` 1880df63065a／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；本機沒有 2027Q1 具名事件、日期或獲利連結的原件 |
| D08-標題 | 6781 AES-KY | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D09-轉 | 1560 中砂 | 0.5／pending＠2026-11-24 | HAS_VALUE | — | RS-54 0.5，validUntil 2026-11-24 已過期（早於 2027-01-04） |
| D09-缺 | 1560 中砂 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `1560-kinik-q3` 79cab23a8d00／PDF p.6、p.10、p.13（12 吋再生晶圓月產能 40 萬片滿載）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：RS-54 retainedGaps 已判：供給數字未對上同期未交量；要 11/25 法說後的同規格訂單與交期 |
| D09-漲 | 1560 中砂 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `1560-kinik-q3` 79cab23a8d00／PDF p.10（部分產品 ASP 第三季開始調漲約 10%）、p.13（2026Q4 起部分產品價格調漲約 10%）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：RS-54 retainedGaps 已判：未明列同規格品項與生效期，兩期觀測不能接成同一筆漲價 |
| D09-估值 | 1560 中砂 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-1560-2026Q3` f62a661b9232／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`1560-filing-2025q4` 本機無檔／2025 全年合併財報（IFRS Q4 報表是全年累計）／取得 2026-11-21／期限 未載<br>`1560-filing-2026q1` 本機無檔／2026Q1 合併財報／取得 2026-11-21／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 1560 列（資料日 2026-11-20，本益比 39.15、淨值比 7.62）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報 bytes（RS-54 11/21 取得過但只留回應 SHA），湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D09-催化 | 1560 中砂 | None/None/None＠None | LOCAL_CANDIDATE_BLOCKED | `1560-kinik-q3` 79cab23a8d00／PDF p.11 產能規劃（12 吋晶圓 2027Q3 至每月 43 萬片；鑽石碟 2026 年底 8 萬、2027 年底 11 萬顆）／取得 2026-11-21／期限 未載<br>`1560-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`1560-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`1560-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`1560-mops-nov` 2285040d08e2／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；RS-54 retainedGaps：12 吋再生擴產時點 2027Q3；鑽石碟目標在 2026 年底與 2027 年底 |
| D09-標題 | 1560 中砂 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D10-轉 | 2330 台積電 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `2330-tsmc-q3` bb1d3aeadac9／法說逐字稿 PDF p.12–13（先進封裝問答）／取得 2026-11-21／期限 未載<br>`2330-deck-20261015m001` 0b03b9182d82／PDF p.11（近期重要事件摘要）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：RS-52 要先進封裝與既有業務各自的營收、營益及占比 |
| D10-缺 | 2330 台積電 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `2330-tsmc-q3` bb1d3aeadac9／法說逐字稿 PDF p.15（需求仍遠高於公司目前供給能力）、p.4（設備供給吃緊）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：方向是先進封裝；RS-52 要先進封裝的未滿足需求、可分配產能或交期 |
| D10-漲 | 2330 台積電 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `2330-tsmc-q3` bb1d3aeadac9／法說逐字稿 PDF p.17–18（分析師問漲價報導、公司回應定價）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：RS-52 要同條件實際售價與毛利變動 |
| D10-估值 | 2330 台積電 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-2330-2026Q3` 622818d68069／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 2330 列（資料日 2026-11-20，本益比 20.36、淨值比 7.41）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D10-催化 | 2330 台積電 | None/None/None＠None | NO_LOCAL_ORIGINAL | `2330-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2330-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2330-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2330-mops-nov` 1382af872896／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；RS-54 retainedGaps：財務日曆只有例行營收發布，缺 Q1 具名出貨或新增投產 |
| D10-標題 | 2330 台積電 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D11-轉 | 3037 欣興 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `3037-deck-20261111m001` 9ecaa4b0ca1a／PDF p.8 依產品應用營收（AI Data Center 3Q25 49%→2Q26 61%→3Q26 68%）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：RS-54 coverage：已見 ABF 產品平台及應用組合，要具名產線投產與供貨公告 |
| D11-缺 | 3037 欣興 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報 9 頁沒有 ABF 供貨、交期或未交訂單 |
| D11-漲 | 3037 欣興 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報沒有 ABF 載板成交價或調價 |
| D11-估值 | 3037 欣興 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-3037-2026Q3` 1612708a06f3／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`3037-filing-2025q4` 本機無檔／2025 全年合併財報（IFRS Q4 報表是全年累計）／取得 2026-11-21／期限 未載<br>`3037-filing-2026q1` 本機無檔／2026Q1 合併財報／取得 2026-11-21／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 3037 列（資料日 2026-11-20，本益比 27.80、淨值比 4.96）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報 bytes（RS-54 11/21 取得過但只留回應 SHA），湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D11-催化 | 3037 欣興 | None/None/None＠None | NO_LOCAL_ORIGINAL | `3037-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3037-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3037-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3037-mops-nov` 14d0ab03abe8／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；本機沒有 2027Q1 具名事件、日期或獲利連結的原件 |
| D11-標題 | 3037 欣興 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D12-轉 | 1519 華城 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `1519-mops-20261103-1` c38ec1234de5／主旨：澄清 11/03 工商時報（子公司投資 35 億元台中港智慧工廠）／取得 2026-11-21／期限 未載<br>`1519-mops-20261103-2` 7ed8a3cc56a4／同上補充說明：以 MOPS 公告為準／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：本機沒有華城簡報；投資澄清只有公告定位 |
| D12-缺 | 1519 華城 | None／pending＠None | NO_LOCAL_ORIGINAL | `1519-mops-nov` 185d7ec1e661／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D12-漲 | 1519 華城 | None／pending＠None | NO_LOCAL_ORIGINAL | `1519-mops-nov` 185d7ec1e661／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D12-估值 | 1519 華城 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-1519-2026Q3` c65b6ed7e10e／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 1519 列（資料日 2026-11-20，本益比 27.53、淨值比 13.85）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D12-催化 | 1519 華城 | None/None/None＠None | NO_LOCAL_ORIGINAL | `1519-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`1519-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`1519-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`1519-mops-nov` 185d7ec1e661／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；本機沒有 2027Q1 具名事件、日期或獲利連結的原件 |
| D12-標題 | 1519 華城 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D13-轉 | 2404 漢唐 | None／pending＠None | NO_LOCAL_ORIGINAL | `2404-mops-nov` d13d2f27b5b5／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有漢唐簡報；.tmp/rs32/ir-first/2404-ir-1 為 IR 首頁 |
| D13-缺 | 2404 漢唐 | None／pending＠None | NO_LOCAL_ORIGINAL | `2404-mops-nov` d13d2f27b5b5／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D13-漲 | 2404 漢唐 | None／pending＠None | NO_LOCAL_ORIGINAL | `2404-mops-nov` d13d2f27b5b5／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D13-估值 | 2404 漢唐 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-2404-2026Q3` 7e608504f68f／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 2404 列（資料日 2026-11-20，本益比 10.98、淨值比 6.85）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D13-催化 | 2404 漢唐 | None/None/None＠None | NO_LOCAL_ORIGINAL | `2404-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2404-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2404-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2404-mops-nov` d13d2f27b5b5／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；本機沒有 2027Q1 具名事件、日期或獲利連結的原件 |
| D13-標題 | 2404 漢唐 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D14-轉 | 2327 國巨 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `2327-deck-20261102m001` dac2cf040baa／PDF p.13（產品別占比：MLCC、鉭電容等）、p.15（營收季增 11.4%，AI 為關鍵成長動能）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：RS-52 要升級品項或新業務的收入占比、量產與本業獲利拆分 |
| D14-缺 | 2327 國巨 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報沒有同規格被動元件未交訂單或交期 |
| D14-漲 | 2327 國巨 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `2327-deck-20261102m001` dac2cf040baa／PDF p.15（毛利率季增 2.5 個百分點，主要受惠價格調整及 A.I. 產品組合優化）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：RS-52 要同規格被動元件調價與實際成交價 |
| D14-估值 | 2327 國巨 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-2327-2026Q3` 288382479572／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 2327 列（資料日 2026-11-20，本益比 16.86、淨值比 3.21）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D14-催化 | 2327 國巨 | None/None/None＠None | NO_LOCAL_ORIGINAL | `2327-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2327-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2327-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`2327-mops-nov` a89b677ccc1b／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；本機沒有 2027Q1 具名事件、日期或獲利連結的原件 |
| D14-標題 | 2327 國巨 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D15-轉 | 6446 藥華藥 | 0.5／outlook＠None | HAS_VALUE | — | RS-54 0.5（加拿大、巴西 ET 申請），原件未給效期，validUntil null |
| D15-缺 | 6446 藥華藥 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 三份簡報是藥證與臨床資料，沒有供給短缺或未交訂單 |
| D15-漲 | 6446 藥華藥 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報沒有同國家、同劑型的淨售價或支付價 |
| D15-估值 | 6446 藥華藥 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-6446-2026Q3` 2333a4538eb2／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 6446 列（資料日 2026-11-20，本益比 50.21、淨值比 11.14）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D15-催化 | 6446 藥華藥 | None/None/None＠None | LOCAL_CANDIDATE_BLOCKED | `6446-mops-20261111-1` a2e94f85ea30／主旨：子公司向加拿大衛生部申請 BESREMi 新增 ET 適應症（事實發生日 115/11/11）／取得 2026-11-21／期限 未載<br>`6446-mops-20261118-1` c64855021d32／主旨：向巴西衛生監督局申請新增 ET 適應症（115/11/18）／取得 2026-11-21／期限 未載<br>`6446-mops-20261113-1` 3af8a116d74a／主旨：墨西哥核准 PV（115/11/12）／取得 2026-11-21／期限 未載<br>`6446-deck-20261116m001` 20c6c8832a42／PDF p.14 ET 藥證進度（韓國預計 2027 獲證、加拿大 2026.11.11 送件）／取得 2026-11-21／期限 未載<br>`6446-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6446-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6446-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6446-mops-nov` 2007dd569374／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；RS-54 retainedGaps：加拿大、巴西 ET 申請與墨西哥 PV 核准都在 2026-11，缺 Q1 生效或商轉 |
| D15-標題 | 6446 藥華藥 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D16-轉 | 2883 凱基金 | None／pending＠None | NO_LOCAL_ORIGINAL | `g-2883-nov` f8e66cc610ab／115/11 全月 13 列／取得 ／期限 未載 | 本機沒有凱基金法說；RS-52 要具名新業務的分部淨收益與獲利占比 |
| D16-缺 | 2883 凱基金 | None／pending＠None | NO_LOCAL_ORIGINAL | — | RS-52 原註：要先有 P4 該版金融業缺因子適用規則；本機沒有原件 |
| D16-漲 | 2883 凱基金 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 本機沒有同類金融服務費率或淨利差原件 |
| D16-估值 | 2883 凱基金 | pb＠None | LOCAL_CANDIDATE_BLOCKED | `mops-2883-2026Q3` 5378a3edf8a7／2026-09-30 歸屬母公司權益、股本、特別股股本（financial-inputs bvpsComponents）／取得 2026-12-01／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D16-催化 | 2883 凱基金 | None/None/None＠None | NO_LOCAL_ORIGINAL | — | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；本機沒有 2027Q1 具名事件、日期或獲利連結的原件 |
| D16-標題 | 2883 凱基金 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D17-轉 | 3029 零壹 | None／pending＠None | NO_LOCAL_ORIGINAL | `3029-mops-nov` 3d60aebeb2e9／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有零壹簡報 |
| D17-缺 | 3029 零壹 | None／pending＠None | NO_LOCAL_ORIGINAL | `3029-mops-nov` 3d60aebeb2e9／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D17-漲 | 3029 零壹 | None／pending＠None | NO_LOCAL_ORIGINAL | `3029-mops-nov` 3d60aebeb2e9／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D17-估值 | 3029 零壹 | pe＠None | LOCAL_CANDIDATE_BLOCKED | `financial-3029-2026Q3` 752bb08768a2／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 3029 列（資料日 2026-11-20，本益比 14.44、淨值比 3.19）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D17-催化 | 3029 零壹 | None/None/None＠None | NO_LOCAL_ORIGINAL | `3029-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3029-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3029-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3029-mops-nov` 3d60aebeb2e9／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；本機沒有 2027Q1 具名事件、日期或獲利連結的原件 |
| D17-標題 | 3029 零壹 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D18-轉 | 6782 視陽 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `6782-deck-20261118m001` f3325fe9b109／PDF p.4–6（綜合損益、地區別營收）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：簡報無產品別資料 |
| D18-缺 | 6782 視陽 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報沒有隱形眼鏡未交量或交期 |
| D18-漲 | 6782 視陽 | None／pending＠None | NO_LOCAL_ORIGINAL | — | 簡報沒有同材質、同通路成交價 |
| D18-估值 | 6782 視陽 | conditional＠None | LOCAL_CANDIDATE_BLOCKED | `financial-6782-2026Q3` 70df50a889f3／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 6782 列（資料日 2026-11-20，本益比 15.12、淨值比 3.69）／取得 2026-11-21／期限 未載 | method 不得自行改（南亞 none 是本人 1B，不能比照）；本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據；估值效期沒有原件依據 |
| D18-催化 | 6782 視陽 | None/None/None＠None | NO_LOCAL_ORIGINAL | `6782-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6782-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6782-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`6782-mops-nov` 482092ff791a／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；本機沒有 2027Q1 具名事件、日期或獲利連結的原件 |
| D18-標題 | 6782 視陽 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D19-轉 | 1303 南亞 | 1／None＠2026-11-24 | HAS_VALUE | — | RS-52 update 1，validUntil 2026-11-24 已過期；84.2／84.0 億元差異成因未對帳 |
| D19-缺 | 1303 南亞 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `1303-nanya-expansion` ea74c4d95b39／PDF p.7–9、p.11（電子材料供給極度吃緊、供需缺口擴大、產能利用率趨近滿載）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：RS-54 retainedGaps 已判：塑化方向不能直接套電子材料的供需缺口 |
| D19-漲 | 1303 南亞 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `1303-nanya-expansion` ea74c4d95b39／PDF p.7–9（電子材料適時調漲售價、化工乙二醇市價走高）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：RS-54 retainedGaps 已判：缺塑化方向同品項成交價、生效日 |
| D19-估值 | 1303 南亞 | none＠None | HAS_VALUE | `financial-1303-2026Q3` 499381d98a9e／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`1303-filing-2025q4` 本機無檔／2025 全年合併財報（IFRS Q4 報表是全年累計）／取得 2026-11-21／期限 未載<br>`1303-filing-2026q1` 本機無檔／2026Q1 合併財報／取得 2026-11-21／期限 未載<br>`market-twse-pe` 303c8031fabe／代號 1303 列（資料日 2026-11-20，本益比 19.27、淨值比 3.06）／取得 2026-11-21／期限 未載 | none 分支也要 validUntil；本期不估沒有原件期限，也沒有本人裁示的重驗點 |
| D19-催化 | 1303 南亞 | True/False/False＠2026-12-31 | HAS_VALUE | `1303-nanya-expansion` ea74c4d95b39／PDF p.14 擴建計畫表（美國軟質膠布預計投產 2027/1；電子級液態 CO2 2027/3）／取得 2026-11-21／期限 未載<br>`1303-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`1303-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`1303-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`1303-mops-nov` 10077b091f21／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | RS-54 美國軟質膠布擴建：event true、dated false、profitLink false；validUntil 2026-12-31 早於 2027-01-04 |
| D19-標題 | 1303 南亞 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |
| D20-轉 | 3491 昇達科 | None／pending＠None | LOCAL_CANDIDATE_BLOCKED | `3491-mops-20261111-1` 15b61f9107c2／主旨：董事會決議美國子公司取得不動產（Ontario, CA，不高於 900 萬美元）／取得 2026-11-21／期限 未載 | 原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推；內容不足以判級：本機沒有昇達科簡報；RS-54 coverage：美國購置廠房與具名衛星微波元件出貨分開 |
| D20-缺 | 3491 昇達科 | None／pending＠None | NO_LOCAL_ORIGINAL | `3491-mops-nov` 8d9e72260800／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D20-漲 | 3491 昇達科 | None／pending＠None | NO_LOCAL_ORIGINAL | `3491-mops-nov` 8d9e72260800／115/11/01–11/21 列表／取得 2026-11-21／期限 未載 | 本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告 |
| D20-估值 | 3491 昇達科 | none＠None | HAS_VALUE | `financial-3491-2026Q3` 9e94d7ddcf36／2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）／取得 2026-11-16／期限 未載<br>`3491-filing-2025q4` 本機無檔／2025 全年合併財報（IFRS Q4 報表是全年累計）／取得 2026-11-21／期限 未載<br>`3491-filing-2026q1` 本機無檔／2026Q1 合併財報／取得 2026-11-21／期限 未載<br>`market-tpex-pe` afacb6aa1932／代號 3491 列（資料日 2026-11-20，本益比 82.05、淨值比 17.97）／取得 2026-11-21／期限 未載 | none 分支也要 validUntil；本期不估沒有原件期限，也沒有本人裁示的重驗點 |
| D20-催化 | 3491 昇達科 | None/None/None＠None | LOCAL_CANDIDATE_BLOCKED | `3491-mops-20261111-1` 15b61f9107c2／主旨：美國子公司取得不動產（不高於 900 萬美元）／取得 2026-11-21／期限 未載<br>`3491-ajax-calendar-116-01（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3491-ajax-calendar-116-02（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3491-ajax-calendar-116-03（query-no-rows）` 65cb166825a3／MOPS 法說日曆 116 年該月／取得 2026-11-21／期限 未載<br>`3491-mops-nov` 8d9e72260800／115/11/01–11/21 重大訊息列表／取得 2026-11-21／期限 未載 | P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false；本機沒有 2027Q1 具名事件、日期或獲利連結的原件 |
| D20-標題 | 3491 昇達科 | 待補字樣 | NO_LOCAL_ORIGINAL | — | 標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件 |

## financial-inputs 的待核標記（gate G3 列出）

| 公司 | 待核欄 | BVPS 待補 |
| --- | ---: | --- |
| 3231 | 8 | — |
| 2345 | 8 | — |
| 3017 | 8 | — |
| 2344 | 8 | — |
| 6213 | 8 | — |
| 6442 | 8 | — |
| 3661 | 8 | — |
| 6781 | 8 | — |
| 1560 | 8 | — |
| 2330 | 8 | — |
| 3037 | 8 | — |
| 1519 | 8 | — |
| 2404 | 8 | — |
| 2327 | 8 | — |
| 6446 | 8 | — |
| 2883 | 3 | bvps/2026Q3 |
| 3029 | 8 | — |
| 6782 | 8 | — |
| 1303 | 8 | — |
| 3491 | 8 | — |
| 2882 | 3 | bvps/2026Q3 |

financial-inputs 各欄效期與「待核／PENDING」狀態屬本人 F-A 明列不涵蓋的範圍（不改 financial-inputs 166 欄），本輪不動；2882／2883 BVPS 的 denominator／methodology 待補是 BVPS 未能從原件驗明，同 M1。列入待決

## 查過的地方

- research/docs/imap/rotation/rs54/originals/（v1 74 份：MOPS 11 月重大訊息列表、逐件公告、公司頁、部分簡報）
- research/docs/imap/rotation/rs54/v2/originals/（v2 60 份：MOPS 法說簡報、115/11 與 116/01–03 法說日曆、上市櫃本益比表）
- research/docs/imap/rotation/rs54/v2/decisions.json、coverage.md、missing-evidence.json（RS-54 已記的研究判讀與缺口）
- research/docs/imap/rotation/rs55/field-review.json（RS-55 覆核）
- research/docs/imap/expired-evidence/rs52/disposition.json（RS-52 逐欄要的原件）
- research/docs/imap/rotation/rs53/originals/（Q2／Q3 合併財報 iXBRL）
- research/docs/imap/2027-renewal/rs32/bytes、evidence（RS-32／RS-33 既有讀回）
- stock-reports/2026-09-15-wave-candidates/corpus（2026-09 研究語料，原 2026-10-09-c 的來源；效期最晚到 2026-12-31，早於 2027-01-04）
- /Volumes/JCV-Projects/jcv-code-dev/mnt_data/jcv-archive/rs32-20261116/（RS-32 封存，與 .tmp/rs32 逐檔相同）
- .tmp/rs32/company-first、ir-first、financial-first（TWSE 公司揭露頁、少數 IR 頁、Q2／Q3 財報）
- .tmp/rs33/r2-public-evidence、r3-public-evidence（12/01 MOPS Q3 財報、南亞 10/27 簡報）
- .tmp/rs33/g-nov-2882-2883-20261204、/Volumes/JCV-Projects/tools/briefs/receipts/jcv-self-media-RS33-G-20261204/（2882／2883 11 月重大訊息列表）
- /Volumes/JCV-Projects/tools/briefs/receipts/jcv-self-media-RS33-3231-approved-20261206/（3231 IR 403、MOPS 目錄、12 月列表）

沒查：
- /Volumes/JCV-Projects/jcv-imap-recovery-20261130.sparsebundle（未掛載；是 P4 IMAP 復原映像，不是 P5 原件存量）
