# 完整產業脈絡：技術基礎查證包

查閱日：2026-09-15(Tue)。查證者：Codex industry_basics_check。用途：給新版備課整合者恢復完整產業地圖；不修改任何股票分類、不提供新增股價或推薦。

先讀了 `docs/self-media/podcast/產業地圖/data/chains/*.json` 的 overview、misconceptions、角色與圖示，以及 `sources/source-packet.generated.md`；下列一手網站皆於本輪實際重新開啟或取得官方頁搜尋全文。2026-09-02(Wed) 是舊資料包的截點，不能改成今日業績。本文只採產品功能及供應關係，沒有沿用舊法說的時點性結論。

「誰買」以下講典型角色或依產品用途推得的上下游，未揭露的具名客戶、採購合約及付款路徑均不補猜。文中的比喻供解釋功能，不是價格／股價傳導模型。

## 1. AI 伺服器／ODM：把零件整合成能交付的電腦

AI 伺服器把運算晶片、記憶體、主板、網路、電源與散熱整合起來；ODM 可參與設計、製造及整機／整櫃整合，而各廠實際負責範圍不同。下游客群包括雲端服務商、電信商與企業資料中心，Quanta 官方也列出這些對象。不能把「有 AI 伺服器收入」直接換成「賺走 GPU 的利潤」，也不能把營收規模當成毛利或股價空間。

來源：[Quanta Server Product Portfolio](https://www.quantatw.com/Quanta/english/product/qci_es.aspx)，查閱 2026-09-15(Tue)；正文明載產品開發、製造、整合及 cloud service providers／telecom operators。

## 2. 先進封裝：讓多顆晶粒一起工作

先進封裝可把運算晶粒、記憶體等以密集線路接成一個封裝件，減少資料搬運的距離，依設計選擇水平整合或垂直堆疊。上游接晶粒、材料、載板與設備，服務對象是需要封裝整合的晶片產品客戶；實際採購可透過晶圓代工或封測平台安排，不能一概畫成 ODM 直接向每一層付款。CoWoS 是台積電的特定平台，並非所有先進封裝的統稱，SoIC 與 CoWoS 也不能畫成所有產品必經的單一路線。

來源：[TSMC 3DFabric](https://3dfabric.tsmc.com/english/dedicatedFoundry/technology/3DFabric.htm)、[TSMC CoWoS](https://3dfabric.tsmc.com/english/dedicatedFoundry/technology/cowos.htm)，查閱 2026-09-15(Tue)。

## 3. HBM：讓處理器旁的記憶體一次搬很多資料

HBM 把多層 DRAM 疊起來，用大量垂直連接形成寬資料通道，常與 GPU／ASIC 在封裝內並排整合；重點是頻寬，不只是容量。它銜接記憶體原廠、運算平台與封裝整合，不能把資料中心終端用途當成所有 HBM 都由資料中心直接採購的證據。HBM 是 DRAM 架構，並不是華邦的 NOR Flash；HBM 訂單、報價或產能訊息不能直接當作 NOR 的證據，DRAM 晶粒與底層邏輯晶粒的製程也應分開看。

來源：[Micron HBM 官方 FAQ](https://www.micron.com/products/memory/hbm)，查閱 2026-09-15(Tue)，明載 stacked SDRAM、TSV、interposer 及與處理器並排；[Winbond Code Storage Flash Memory 2025 官方產品指南](https://www.winbond.com.tw/export/sites/winbond/product-selection-guide/file/2025-Product-Selection-Guide-Winbond-Code-Storage-Flash-Memory.pdf)，官方搜尋結果查閱 2026-09-15(Tue)，僅用於確認 Serial NOR 品類，非新規格或業績。

## 4. PCB／CCL：電路板與製作電路板的材料

PCB 是把元件連接起來的電路板，CCL 是製板材料的一種，不能把兩個詞當成同一成品。台燿官方把 CCL／Prepreg 與提供全球 PCB 製造商的多層壓合服務分開，PCB 再依應用進伺服器、交換器等系統。高速低損耗材料的應用存在，不代表每一家一般 PCB／CCL 廠都已通過相同客戶的高階料號認證或拿到同樣訂單。

來源：[台燿 About TUC](https://www.tuc.com.tw/en-us/about)、[台燿 Mass Lamination Service](https://www.tuc.com.tw/en-us/products4)，查閱 2026-09-15(Tue)。注意 products4 實際是壓合服務頁，不宜標題泛稱完整 CCL 技術百科。

## 5. ABF 載板：把晶片細密接點接到系統板

ABF 本身是增層絕緣薄膜，用於部分高效能晶片封裝載板，讓多層精細線路互相絕緣；常說的「ABF 載板」則是採用這類材料做成的封裝載板。其位置在晶片封裝與系統電路板之間，材料供應商、載板製造商、封裝／晶片客戶是不同角色。ABF 薄膜不是整片載板，而封裝載板也不是伺服器主機板；不能把主板的高階 CCL 訂單直接算成 ABF 訂單。

來源：[Ajinomoto Build-up Film 官方技術故事](https://www.ajinomoto.com/innovation/our_innovation/buildupfilm)，查閱 2026-09-15(Tue)，具體描述 build-up substrate 如何連接細密 CPU 接點與較大的電路板端點。

## 6. 光通訊：在設備間用光傳資料

光收發器把設備端電訊號與光訊號互轉，透過光纖連接伺服器、交換器或儲存系統；上游的雷射、光學元件、連接器與收發模組各做不同工作。網通設備商、系統整合商與資料中心是此鏈不同層的客戶／使用者，實際採購主體要按產品與合約查。CPO 是把光引擎靠近交換晶片的一種整合架構，並非全部光通訊，且官方同時提供光學與銅線選項，不能說 AI 連線一律改光纖或每家光通訊廠都會分到 CPO 訂單。

來源：[NVIDIA LinkX Interconnect](https://www.nvidia.com/en-us/networking/interconnect/)、[NVIDIA Optical Transceivers](https://www.nvidia.com/en-eu/networking/ethernet/optical-transceivers/)，查閱 2026-09-15(Tue)。只引用互連角色及不同架構，不引用舊款頁的速度列表當最新規格。

## 7. 重電／電網：把電安全且可靠地送到使用端

電網把電送往各種用戶，變電／配電設備負責電壓轉換、切換與保護，資料中心只是眾多使用者之一。台電本身就有分散電網、強固與汰舊換新的建設需求，工程及設備供應商承接的是各自標案與合約。電網需求還包括再生能源併網、設備老化與防災，總計畫預算既不是 AI 獨有市場，也不是任何一家公司的已得標金額或當期營收。

來源：[台電：建構韌性電力](https://service.taipower.com.tw/csr/esg/sustainable/68a7db629ef5f)，查閱 2026-09-15(Tue)；此頁直接支持汰舊與再生能源併網的多重需求。本輪未重新驗證各家重電公司的訂單或營收。

## 8. 2nm／廠務：製造晶片的技術世代與工廠基礎設施

台積電 N2 是先進邏輯製程世代，使用 nanosheet 電晶體；廠務則是讓製程設備能運轉的潔淨室、電力、水、氣體、化學品與排放處理系統。晶片產品客戶向晶圓廠採購製造服務，晶圓廠及其工程承包商再採購廠務工程與設施，這是不同層級的合約。2nm 不是所有 HBM DRAM 都使用的製程，也不是所有廠務案的標籤；建廠、設備進場、量產與收入認列時間不能直接畫等號。

來源：[TSMC 2nm 官方頁](https://www.tsmc.com/english/dedicatedFoundry/technology/logic/l_2nm)、[Exyte 半導體廠工程](https://www.exyte.net/Markets/Semiconductors)、[Exyte：晶圓廠如何建成](https://www.exyte.net/About-Us/Innovation-And--Experts/How-a-semiconductor-fab-becomes-real)，查閱 2026-09-15(Tue)。TSMC 頁解析會帶出全製程導覽，僅取明確 N2/nanosheet 段落，不拿其他節點段落代替 N2。

## 9. 散熱：把設備產生的熱搬走

散熱系統用氣流或液體迴路等方式移走熱，設計要配合實際功率密度、可靠度與機房條件；不是只加一顆風扇。以廣達產品為例，整櫃方案可整合液冷以支援高功率 CPU／GPU，部件與系統會由不同層供應商交給整合商或資料中心。液冷採用、散熱廠營收與個股報酬是三件事，不能只因「晶片更強」便認定每一家都取得相同料號與獲利。

來源：[Quanta Server Product Portfolio／QoolRack](https://www.quantatw.com/Quanta/english/product/qci_es.aspx)，查閱 2026-09-15(Tue)。此頁支持系統整合與液冷用途，不支持任何台灣散熱個股的具名客戶或市占。

## 10. 被動元件／電容：幫電路穩住電壓

電容能短時間儲放電荷，在供電電路中協助壓低電壓波動與雜訊，讓 CPU／其他元件面對負載變化時維持穩定。它會進入電源與各種電路板，供應鏈因此銜接電源／板卡／系統製造，而不是讓某個終端用途等同具名直接買方。MLCC、鋁電解、導電高分子電容並非同一產品；村田也展示高分子電容與 MLCC 搭配設計，因此需求升級不等於每種電容顆數與每家廠商獲利都同比增加。

來源：[Murata 高分子鋁電解電容應用](https://www.murata.com/en-eu/products/capacitor/polymer/overview/basic/use-case)、[立隆官方產品目錄](https://www.lelon.com.tw/en/)，查閱 2026-09-15(Tue)。前者明載供電穩定、ripple、與 MLCC 合用；後者列多種電容品類，不能將全部產品改名 AI 電容。

## 必須守住的跨產業解釋界線

1. **圖中的箭頭要有單一含義。** 資料可雙向流動；供貨依產品組裝關係；付款依採購合約；股價先後則需獨立市場證據。不要用一條「雲端→ODM→HBM→封裝→CCL」同時解釋四件事。
2. **未深入不等於淘汰。** 以上十題都保留脈絡入口；七張現有個股卡的研究用途與證據狀態保持原樣，不能把七卡當完整產業篩選的勝出結果。
3. **需求與報酬隔著多道驗證。** 技術功能→客戶採用→料號認證／訂單→交付→售價減成本→獲利→估值與當前價格；每一步需要不同證據，不是越上游或越缺貨就先漲。
4. **同層才談老大老二。** ODM 對 ODM、特定電容品類對同品類才有可比較基礎；台積電與封測廠、薄膜與載板廠不是同一口徑的前兩名。排名成立也不能推出補漲必然發生。
5. **官方材料不等於投資結論。** 有產品型錄只能證明能力／品項，不能替具名訂單、毛利與兩到三個月40–50%預期報酬背書。

## 本輪發現的來源與措辭修正

- 舊台電 `https://hc1.taipower.com.tw/2289/2323/2324/7932/` 本輪 web.open 回 Internal Error；已改用上列可讀官方永續頁。不能稱原文已重新確認。
- 舊 source-packet 把台燿 products4 稱為 CCL／Prepreg／壓合產品入口，但實際落地標題是 Mass Lamination Service；來源標題應寫準，CCL品類另鏈 about。
- 舊 hbm.json 的「HBM 吃掉更多晶圓會推升價格」語氣過強：應寫「若其他條件不變，可能壓縮部分 DRAM 的可供產能；是否漲價仍看產品替代、需求及新增供給」，不能當必然。亦不能套到 NOR。
- 不把「三家記憶體原廠」當永久固定廠商數；本輪基礎段落只寫記憶體原廠，若要講最新市占與廠商名單，另做具日期研究。
- 官方頁也可能帶行銷或翻譯錯誤；本文沒有引用 NVIDIA 「所有電損完全消失」、村田舊教學頁的濾波器高低通描述，避免把廠商修辭當精確物理規則。

## 驗證範圍

完成：十個主題的白話功能、上下游角色及混淆點，一手頁面核對。未執行：市場價格／產業強弱排名／新增個股估值／具名供應認證／HTML 修改。本文可交 Claude 主筆引用，最終教案整體一致性仍由主責驗收。
