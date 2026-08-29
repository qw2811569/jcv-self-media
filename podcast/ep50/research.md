# EP50 研究底稿

## 1. 範圍、口徑與先講清楚的缺口

- EP50 播出日為 2026-08-28(Fri)。資料採分層口徑：`recording-market-pack.json` 只把第一段大盤廣度更新到 2026-08-28(Fri) 收盤；正式開獎與事件驗收的個股期末價也到同日；ABF、伺服器組裝與銅箔基板三個籃子的相對報酬仍凍結在 2026-08-27(Thu)。後補大盤 context 不回填成盤前候選底，也不證明 ABF 在星期五續強。來源：`editorial-intake.late-start.json`、`editorial-intake-sources/late-start/sector-board.late-start.json`、`recording-market-pack.json`、`verdicts.computed.json` 與 TWSE 當日行情。
- 研究是在 2026-08-28(Fri) 收盤後啟動，沒有收盤前候選底，也沒有 preclose 到 postclose delta。稿內不得聲稱主線在收盤前選定。
- EP48 七檔母體的公開發布證明缺席。能確認的是 frozen card bytes、issuance contract 與機械開獎，口播應說「EP48 卡上凍結的七檔」，不能說「上集口頭公開講過七檔」。來源：`scoring-population.json`。
- 個股報酬是除權息還原總報酬，扣同窗 TAIEX 發行量加權股價報酬指數；觀察窗為 2026-08-21(Fri) 至 2026-08-28(Fri)。這是研究 call 成績，不是主持人持倉損益。

## 2. EP48 七檔正式開獎

EP48 事前原尺的 baseline 是一檔大中、兩檔中、四檔失準，命中率 42.9%。主持人 2026-08-29(Sat) 錄後把 Q4 改按個股還原總報酬評分：低於 5% 算中、5%–10% 算平手、超過 10% 算失準；effective 結果因此成為一檔大中、兩檔中、一檔平手、三檔失準，平手不進分母後命中率 50.0%。這次興勤由失準改成平手，是對主持人有利的事後改判；baseline 與 effective 都保留，不回寫 EP48 事前契約。七檔全列，不刪失準項。來源：`reveal-adjudication.json`、`verdicts.computed.json`、`scoring-population.json`。

| 股票 | EP48 凍結角色 | 結果 | 相對大盤 | 編輯解讀 |
|---|---|---:|---:|---|
| 豐泰 | 法人買、價格未動，找埋伏 | 失準 | -5.6 個百分點 | 想找補漲，結果反而落後；這是方向錯。 |
| 富喬 | 已發動、追高別上 | 失準 | +9.6 個百分點 | 沒追避開風險的說法沒有兌現，股價繼續跑。 |
| 萬海 | 已發動、追高別上 | 大中 | -12.9 個百分點 | 七檔最明確的一筆，追高風險真的發生。 |
| 大聯大 | 外資投信雙賣，流出要避 | 中 | -9.1 個百分點 | 籌碼警告兌現。 |
| 強茂 | 外資投信雙賣，流出要避 | 失準 | +13.3 個百分點 | 七檔最大反向，不能再把雙賣直接當方向。 |
| 楠梓電 | 看戲別當佈局 | 中 | +1.0 個百分點 | 還原總報酬約 3.5%，依錄後新尺低於 5% 判中；原尺也是中。 |
| 興勤 | 看戲別當佈局 | 平手（原尺失準） | +3.2 個百分點 | 還原總報酬約 5.7%，落在 5%–10% 平手帶；這筆事後改判對主持人有利。 |

真正要回收的不是 42.9% 或 50.0% 這個單週小樣本，而是兩個錯誤：第一，法人買但價格不動不必然是埋伏；第二，雙賣也不能不看價格與產業催化就直接判弱。萬海與大聯大說明風險格有用，強茂則把這套捷徑的弱點攤開。

## 3. EP48 四件事件驗收

### 3.1 輝達 FY27 Q2：兌現，維持

EP48 沒猜財報數字，事前只看下一季指引與毛利率能否守住。結果營收 962 億美元、資料中心 890 億美元，分別年增 106% 與 117%；本季毛利率 75%，下一季營收指引約 1,080 億美元、毛利率約 74%。需求與毛利兩個問題都給了正面答案，也跟 EP48 提到的 ADI 資料中心需求同向；兩家公司都受同一個 AI 基建下游驅動，因此只能算訊號對上，不能寫成兩個獨立需求來源。台股端仍要用個別營收與相對報酬驗證，下一個 checkpoint 是台北時間 2026-09-03(Thu) 清晨的 Broadcom 財報，續驗需求能否從 GPU 外溢到 ASIC 與 networking。[NVIDIA 官方結果](https://nvidianews.nvidia.com/news/nvidia-announces-financial-results-for-second-quarter-fiscal-2027)、[Reuters 第二源](https://www.reuters.com/business/media-telecom/nvidia-forecasts-quarterly-revenue-above-estimates-2026-08-26/)。

EP48 公開卡另留一題：「法說後再看健策與高力，哪一檔的價格先跟數字對上。」以 2026-08-26(Wed) 法說前收盤為基準，到 2026-08-28(Fri) 收盤，高力約漲 5.9%，健策約漲 1.0%；法說後第一個交易日則是高力 +9.6%、健策 −1.4%，價格投票先選高力。但高力同在 2026-08-26(Wed) 盤後公告七月自結獲利成長，這輪市場獎勵的是「NVIDIA 需求＋公司獲利」兩個訊號疊加，不是只買一則 NVIDIA 標題。健策在財報前一天已先漲停，代表部分期待提早反映。正式行情由 TWSE 端點逐日確認回傳日期與目標日一致，並以當日行情頁與新聞交叉。[TWSE 2026-08-26 行情](https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260826&type=ALLBUT0999&response=json)、[TWSE 2026-08-27 行情](https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260827&type=ALLBUT0999&response=json)、[TWSE 2026-08-28 行情](https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260828&type=ALLBUT0999&response=json)、[高力 7 月自結](https://www.moneydj.com/KMDJ/news/newsviewer.aspx?a=bd98b127-b0dd-43f4-8565-9a96325f683d)、[輝達財報後台股散熱反應](https://tw.stock.yahoo.com/news/%E8%BC%9D%E9%81%94%E8%B2%A1%E5%A0%B1%E4%BA%AE%E7%9C%BC-%E5%9B%9B%E6%97%8F%E7%BE%A4%E6%B2%BE%E5%85%89-222911700.html)。

### 3.2 美國七月 PCE 與第二季 GDP 二估：事件兌現，立場修正

EP48 的條件是「通膨沒下來，緊縮壓力就留著」。七月 PCE 月增 0.2%、年增 3.7%，核心年增 3.3%；第二季 GDP 二估維持年化 1.5%，但更貼近民間內需的私人國內最終銷售年化增速從 3.9% 上修到 4.2%，PCE 價格與核心 PCE 的季增年率也都往上修。標題成長偏弱、民間需求仍強、通膨仍黏，長債壓力沒有被解除。台股含意是：只靠降息想像擴張本益比的高估值股票，仍要靠獲利兌現消化估值；下一個 checkpoint 是 2026-09-16(Wed) FOMC。[BEA PCE](https://www.bea.gov/news/2026/personal-income-and-outlays-july-2026)、[BEA GDP 二估](https://www.bea.gov/news/2026/gdp-second-estimate-and-corporate-profits-2nd-quarter-2026)、[Reuters 第二源](https://www.reuters.com/business/us-inflation-remains-sticky-july-2nd-quarter-gdp-unrevised-15-2026-08-26/)。

### 3.3 傑克森霍爾：如期進行，待今晚開獎

EP48 公開卡原先的條件是：官員若仍把通膨擺前面，利率轉鬆就不成立。年會從 2026-08-27(Thu) 到 2026-08-29(Sat)，但對市場最有定價價值的是聯準會主席 Warsh 在台北時間 2026-08-28(Fri) 22:00 的 keynote。對台股真正有用的 checkpoint 不是支付創新的會議主題，而是 Warsh 有沒有改變通膨與利率路徑：仍把通膨放前面，PCE 留下的長債壓力延續；若立場明確轉鴿並帶動長債殖利率回落，才構成高本益電子的估值催化。正式 checkpoint 改鎖這場 keynote，不等整個年會結束。[Kansas City Fed 官方議程](https://www.kansascityfed.org/research/jackson-hole-economic-symposium/2026/)、[AP 會前焦點](https://apnews.com/article/a8661a4be7fcf3076891382cf9df1a5e)。

### 3.4 除息扣點校正：事件兌現，精確點數立場修正

大聯大、川湖於 2026-08-27(Thu) 除息，台光電於 2026-08-28(Fri) 除息，日期與「先還原再判盤」的原則成立。國泰期貨事前逐檔估算的扣點分別為 1.95、1.49、2.74 點，合計 6.18 點；EP48 講的五到六點抓到量級，但上緣略低，所以判「兌現＋修正」。台光電在除息日完成填息，並不改變指數仍須先還原除息缺口再判強弱的原則。2026-08-28(Fri) 上市與櫃買指數都上漲，兩市普通股卻只有 711／1,968 檔上漲；6.18 點只能校正指數，不能解釋這個廣度落差。[TWSE 除權除息預告表](https://www.twse.com.tw/rwd/zh/exRight/TWT48U?response=json)、[國泰期貨除息影響點數](https://www.cathayfut.com.tw/include/ShowPDF.ashx?fid=QV9odHRwOi8vMTAuOTMuMTk1Ljg2L3VwbG9hZC9GUlIvcmVzZWFyY2hSZXBvcnQvNmI4ZTZlNzc1MDAwMDAwMGE0MjY5NTkwZDU4N2E3M2EucGRm)、[經濟日報台光電填息](https://money.udn.com/money/story/5710/9719393)、`recording-market-pack.json`。

四件事合在一起的節目觀點：AI 基建需求延續，但降息帶來的估值順風尚未出現，總體與產業形成拉扯；除息也無法解釋廣度收縮。因此本集不喊整包 AI，只追相對報酬與營運證據同時靠前的 ABF 載板。

## 4. 本集市場答案：廣度縮回去，只留一條窄主線

2026-08-26(Wed) 兩市普通股共有 1,397／1,969 檔上漲，約七成一；2026-08-27(Thu) 降為 927／1,969，不到一半；2026-08-28(Fri) 再降為 711／1,968，約 36.1%。星期五 TAIEX 上漲 356.23 點、TPEx 上漲 2.45 點，指數收紅與廣度再縮同時發生，不能沿用 EP49 的「全面擴散」。這筆星期五資料只支持市場更集中，不拿來證明 ABF 在星期五續強。來源：通過 `check-market-pack --profile recording` 的 `recording-market-pack.json`。

從 2026-08-21(Fri) 收盤到 2026-08-27(Thu)：

- ABF 載板：南電 +14.1%、欣興 +8.8%、景碩 +12.7%，等權約 +11.9%。
- CCL：台光電 -3.2%、聯茂 +9.8%、台燿 -3.3%，等權約 +1.1%。
- AI 伺服器組裝：英業達 -0.2%、廣達 +3.7%、緯創 +2.3%，等權約 +2.0%。

這只能說 ABF 相對報酬暫時領先，不能說錢已經從組裝「流進」載板。報酬來源：`sector-board.late-start.json`；三個籃子都採簡單等權，沒有持倉意涵。

本集選 ABF 當唯一主線，不只因為相對報酬。它位在 GPU、客製 ASIC 與高速交換器晶片共同的高階封裝環節，研究重點因此不綁死在單一平台。NVIDIA 先確認 GPU 建置需求延續；南電的 1.6T 交換器載板已量產、營業利益率回到兩成以上，至少有一家公司把規格升級走進本業獲利；台北時間 2026-09-03(Thu) 清晨的 Broadcom 又提供最近的公開 checkpoint，可以把產業需求與台股價格分兩關驗收。南電簡報發布日為 2026-08-26(Wed)，落在 2026-08-21(Fri) 至 2026-08-27(Thu) 的價格觀察窗內，因此「本週上漲」與「本業獲利改善」不是兩份獨立證據；簡報先證明南電，Broadcom 與後續同業相對表現才驗證能否升成族群主張。相對價格提出問題、量產獲利先給一家公司答案、近端催化負責驗收，才構成本集的 why now。

光通訊／矽光子有掃到，但沒有升成第二主線。重新核對 EP49 實際逐字稿後，當集只講到光環與鼎元；先前用「已講過五檔」作為去重理由不成立，不能再沿用。本週光通訊鏈雖然有直接產品曝險，價格訊號仍分裂：前鼎、光環漲幅領先，聯亞、華星光承接的成交金額更大，漲幅卻沒有同步領先。EP50 依主持人裁決只留 ABF；選它的理由必須由「相對價格、南電本業獲利、Broadcom 近端驗證」自己成立。光通訊上游率先接棒時，直接視為 ABF 排序的替代路徑。

## 5. 為什麼排序是南電、欣興、景碩

### 南電：確定性

2026-08-27(Thu) 使用的官方簡報顯示，2026H1 營收年增 37.2%，2026Q2 營收季增 21.5%，1.6T 交換器載板已量產，第二季營業利益率 21.4%。這是需求已穿過營收、毛利並進到營業利益的證據，所以研究排序第一；不是因為它本週漲最多，也沒有足夠估值證據說它最便宜。[南電 MOPS 簡報](https://mopsov.twse.com.tw/nas/STR/804620260826M001.pdf)。

### 欣興：規模與分散

2026Q2 營收約 429 億元，季增 15%、年增 32%；ABF 約占營收 52%，AI Data Center 約占 61%。GPU、ASIC 與 networking 都能接，規模與產品面比單一題材完整。不過第二季還有約 89 億元業外收益，研究品質要看 15.5% 的營業利益率，不拿 EPS 當本業全貌。[欣興 MOPS 簡報](https://mopsov.twse.com.tw/nas/STR/303720260730M001.pdf)。

### 景碩：上行彈性與執行風險

載板事業第二季營收約 104 億元，毛利率從第一季約 14.6% 升到 20.6%；但公司規劃 2026 年資本支出約 140 億元、2027 年約 160 億元，並預估 2027 年六廠 ABF 月產能從一千萬顆增到兩千萬顆。需求兌現時彈性最大，需求延後時折舊與執行壓力也最大，所以排第三，不把高 capex 自動翻譯成高獲利。[景碩 MOPS 簡報](https://mopsov.twse.com.tw/nas/STR/318920260824M002.pdf)。

[DIGITIMES 產業交叉資料](https://www.digitimes.com/news/a20260814VL223/taiwan-monthly-tracker-ai-server-ccl-growth-revenue.html)也顯示三家七月營收同向成長，但只作第二源，不取代公司簡報。

## 6. MSCI 不是 ABF 主張的證據

市場早期新聞曾寫南電、景碩、台燿會升進 MSCI 標準指數；MSCI 後續官方公告則明確列出三檔因處置股規則，本次不新增或從小型股移往標準指數。因此不能拿「8 月 31 日被動買盤」解釋南電、景碩的相對強勢。[MSCI 處置股公告](https://app2.msci.com/webapp/index_ann/DocGet?format=html&lang=en&pub_key=tutHikkpAec%3D)、[元大證券轉載時報的交叉說明](https://www.yuanta.com.tw/eYuanta/Securities/News/GetAPItem?Type=StockTodayNews&id=202608130140320)。

整體 August review 仍於 2026-08-31(Mon) 收盤實施，尾盤被動換股可能扭曲量價。節目立場是：8 月 31 日尾盤先當噪音，2026-09-01(Tue) 能延續才列入方向。[MSCI August review 官方](https://app2.msci.com/webapp/index_ann/DocGet?format=html&lang=en&pub_key=vhApk7vS6TE%3D)。

## 7. 下週三個事件與可推翻條件

1. **2026-08-31(Mon) MSCI 收盤生效**：隔離尾盤被動流量，2026-09-01(Tue) 再看 ABF 相對強勢是否延續。
2. **台北時間 2026-09-03(Thu) 清晨 Broadcom FY26 Q3 財報與展望**：美國公告時間是 2026-09-02(Wed) 盤後。第一關是公司是否至少維持 FY27 AI 半導體營收超過一千億美元與高速網路展望；下修就撤回需求外溢前提，只維持也不等於股價必漲。第二關是 2026-09-04(Fri) 收盤，ABF 等權籃子是否同時跑贏組裝等權籃子與 TAIEX；沒有就撤回台股傳導主張，即使 Broadcom 數字強也不護航。這是 AI ASIC 與高速網路需求的間接壓力測試，不代表南電、欣興、景碩是 Broadcom 供應商。[Broadcom 官方](https://www.broadcom.com/company/news/financial-releases/64621)、[IG 預覽](https://www.ig.com/uk/news-and-trade-ideas/broadcom-q3-earnings-preview--ai-demand-faces-a-tougher-test-260825)。
3. **2026-09-04(Fri) 美國八月就業報告**：美東上午八點半公布，晚於台股收盤，台股 checkpoint 是 2026-09-07(Mon)。若就業轉強並推升長債殖利率，ABF 仍須跑贏大盤才算產業主線夠強；否則宏觀估值壓力優先解釋。[BLS 官方日程](https://www.bls.gov/cps/publications/release-calendar.htm)、[Kiplinger 第二源](https://www.kiplinger.com/investing/when-is-the-next-jobs-report)。

替代路徑是光通訊上游率先接棒；若發生，下一集另立新主張。

## 8. 第三段只採用主持人確認的交易事實

以下皆由主持人於 2026-08-28(Fri) 確認，原始邊界見 `holdings-source.md`；不用市場報酬代替帳戶事實：

- 金居已於今天賣出，實現獲利約 20%。主持人確認這筆之所以做短線，是因為下週進入月底並碰上 MSCI 調整；不再延伸公司多空立場。
- 技嘉與啓碁的權證已賣出。損益與理由未提供，口播只更新狀態。
- 博智仍持有。
- 長廣早已買回；沒有確切日期，不補日期。
- 台達電本次只確認尚未加碼；不得由「未加碼」反推目前底倉狀態，也不補新交易理由。
- 競國沒有買，2026-08-28(Fri) 盤中觸及漲停價；正式行情可見 [TWSE 2026-08-28 日行情](https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260828&type=ALLBUT0999&response=json)。股價先動不代表第三季本業已開獎，驗收條件維持第三季營業利益跨過零、營業現金流明顯收斂。
- 景碩尚未買，是研究排序，不是持倉。
- 南電、欣興目前都未持有；加上景碩後，ABF 三檔皆為研究排序，不是主持人部位。

EP49 逐字稿已說過 2026-08-26(Wed) 加碼金居，也說景碩「應該會開始進場」。第三段先報 current holding boundary，再回收金居兩天內加碼到全賣的操作，以及景碩最後沒有進場的原因。不可把競國盤中漲停算成主持人績效，也不可把研究排序講成已買。

## 9. 禁止過度推論

- 2026-08-28(Fri) 只更新大盤廣度與正式開獎期末價；三個產業籃子的相對報酬仍截至 2026-08-27(Thu)，不得用星期五廣度替 ABF 續強背書。
- 不宣稱三家已拿到 Broadcom 訂單，不把 NVIDIA 整體需求直接映射成個別台廠營收。
- 不用 MSCI 被動買盤替 ABF 基本面背書。
- 不宣稱南電最便宜；本集沒有估值比較。
- 不替技嘉、啓碁權證補損益或賣出理由，不替長廣補買回日期。
- 不把使用者的真實交易、研究 call 開獎與盤中漲停混成同一張績效表。
