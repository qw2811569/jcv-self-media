# EP41 研究資料｜2026-07-29(Wed) 週三型

- 集數：EP41
- 發布日：2026-07-29(Wed)
- 研究窗：2026-07-24(Fri) 收盤 → 2026-07-29(Wed) 收盤
- 窗口性質：週三子窗，`complete_week=false`。口播只能說完整日期範圍，不能把它稱為「完整本週」。
- 排名發布欄：`published_return_pct`；除權息一律還原為總報酬。`debug_raw_return_pct` 僅供除錯，不進名冊、圖卡、排名或斷言。

## §1 五問完成表

| 問題 | 結論 | 證據與 as-of |
| --- | --- | --- |
| 大盤跌勢原因是什麼 | 這不是 FOMC 已公布結果造成的單一事件，而是亞洲科技／半導體部位快速降風險：前一晚費半約跌 4%，2026-07-29(Wed) 台股 AI、記憶體、ABF 與高價電子同步遭砍，亞洲主要市場也普跌。FOMC 當時只有會前不確定性，決議在台股收盤後才發布。 | 加權子窗 −8.282381%、櫃買子窗 −11.490083%；2026-07-29(Wed) 上市 243 漲／777 跌、上櫃 96 漲／733 跌；兩市法人合計賣超 239.3102 億元；外資大台未平倉淨空較 2026-07-24(Fri) 增 6,525 口；牌告即期中價反而由 32.38 微降至 32.37。來源與逐項 as-of 見 §3、§4。 |
| 為何是這些族群榜 | 先看代表股：聯一光、佳凌、光鼎、先進光、揚明光集中在官方「光電」大類；東典光電、友訊、永道-KY 集中在「通信網路」；愛山林、櫻花建、華建集中在「建材營造」。同一個全市場、成交值門檻與排名規則只證明三個**大類逆勢群聚**，不等於三條共同催化已成立。 | 兩市端點普通股共 1,970 檔、報酬可算 1,933 檔；成交值門檻後 735 檔。光電為 TOP40 8 檔／TOP20 7 檔，通信網路 3／2，建材營造 3／2。來源：`ep41/sector-board.json`，as-of 2026-07-29(Wed)，詳見 §6。 |
| 後續怎麼判斷有沒有力道 | 光學鏡頭線看聯一光／佳凌／先進光／中揚光／新鉅科能否續有至少兩檔留在 TOP20，LED 分線另看光鼎／立碁，不能混成同一題材續強；通信網路與建材營造仍各自用 TOP40 三檔／TOP20 兩檔檢查。任何一組跌破門檻即不再稱「大類群聚」。 | 驗證規則：`necessary_ge3_sufficient_top40ge3_top20ge2`；來源：`ep41/sector-board.json` 與 `tools/collect-sector-board.mjs:272-293`，as-of 2026-07-29(Wed)。業務分線見 §6.1。 |
| 哪些不能講太滿 | 三個 leader id **全是官方產業大類 fallback**，只證明大類聚集，不能直接推成單一細題材或共同催化。2026-07-29(Wed) 跌勢也不能說成「Fed 決議利空」，因為決議尚未發布；中國 DUV 消息只能列市場壓力之一，技術與量產能力仍有爭議。法人三日累計可講方向，但 TWSE／TPEx 與不同日期的統計註腳並非完全同口徑。 | 來源：`ep41/sector-board.json` 的 `board.leader_topic_ids` 與各列 `leader_topic_basis`、Fed 2026-07-29(Wed) 行程、中央社與公視 2026-07-28(Tue)～2026-07-29(Wed) 報導；詳見 §4、§6、§8。 |
| 有沒有漏掉上櫃 | 沒有。`twse_ordinary_count=1081`、`tpex_ordinary_count=889`；報酬可算分別 1,078／855。櫃買子窗比加權弱 3.207702pp，2026-07-29(Wed) 上櫃上漲占比僅 11.07%，且上櫃股同時進全市場頭尾名冊，因此強制點名上櫃代表：聯一光電、博晟生醫、先進光、東典光電；弱側為創新服務、馥鴻、旭然、光頡、中探針、磐亞、慶騰。 | 來源：TWSE MI_INDEX、TPEx dailyQuotes、`ep41/fullmarket-weekly-returns.json`；as-of 2026-07-29(Wed)。圖卡代表列也實際含 TPEx，見 §7。 |

## §2 T1 差異股、根因與斷言

### §2.1 實際差異股

舊版的集合差為：

```text
market-pack 2026-07-29(Wed) TWSE 母體
∖ 舊 sector-board 2026-07-29(Wed) TWSE 母體
= 7689 大鵬科CLMX（大鵬科技）
```

官方證據鏈：

| 證據 | 結果 | source／as-of |
| --- | --- | --- |
| 最近上市公司 | 7689 大鵬科CLMX 的股票上市買賣日為 2026-07-28(Tue)。 | TWSE `company/newlisting`；raw SHA-256 `6aac7d38fac5619a5d09493ed525390613710b6253029231f5a6816bb66a5d3d`；查詢 as-of 2026-07-29(Wed)。 |
| 首日行情 | 2026-07-28(Tue) 收盤 175.00 元、成交金額 128,698,092 元，證明不是「無成交」。 | TWSE MI_INDEX；raw SHA-256 `e6270cf8f0a128c9b494d9837472d0e619a64c731656e640acf181f0b365cf32`；as-of 2026-07-28(Tue)。 |
| 期末行情 | 2026-07-29(Wed) 收盤 176.50 元、成交金額 59,692,184 元。 | TWSE MI_INDEX；raw SHA-256 `5e5748cc556ad35c67a756c5c353db75b7f281aade3243a34209f9d8364d8cc1`；as-of 2026-07-29(Wed)。 |
| 公司 master 落後 | 2026-07-29(Wed) 取得的 `t187ap03_L` 出表日仍為 2026-07-27(Mon)，尚無 7689。 | TWSE `t187ap03_L`；raw SHA-256 `6b956879999847549d126f6966f2a961e5689ca39cc817992faa70e4fea35f19`；取得日 2026-07-29(Wed)、來源出表日 2026-07-27(Mon)。 |

以上 raw 均已落盤於 `data/raw/<SHA-256>.json`，不是 `.tmp/` 暫存檔。canonical `ep41/sector-board.json` 現已納入 7689；因 2026-07-24(Fri) 尚未上市，該檔留在 endpoint 母體，於 return stage 標成 `no_baseline`，不進報酬排名。

### §2.2 根因與正確修法

根因是「新上市首日已進 MI_INDEX 股票桶，但 TWSE 公司 master 仍落後一個交易日」：

- `tools/collect-market-pack.mjs:179-209` 直接讀 TWSE MI_INDEX 的「股票」五個桶，7689 因此已進 1,081 檔 endpoint 母體。
- `tools/lib/ordinary-share.mjs:25-33` 的普通股規則要求代號必須存在官方 master；舊 collector 因 master 尚無 7689，把它判為 `not_in_master`。
- `tools/lib/market-fetch.mjs:263-334` 現以 TWSE 最近上市公司補新上市 fallback，且只補 `listing_date <= as_of`、當日期末行情真的存在、primary master 尚未出現的四碼代號。
- `tools/collect-sector-board.mjs:105-125` 把 2026-07-29(Wed) MI_INDEX 代號域傳給 fallback；`tools/collect-sector-board.mjs:192-225` 再以同一普通股 predicate 建 endpoint，缺基期則只在 return stage 排除。

因此：

- H1 的核心「2026-07-28(Tue) 新上市」成立；但「2026-07-29(Wed) 無成交」不成立。它兩天都有成交；沒有的是 2026-07-24(Fri) baseline。
- H2 不成立。TWSE market-pack 沒有另一支逐檔 `ordinary` 函式，它讀的是官方 MI_INDEX「股票」aggregate；真正分叉在「行情已更新、公司 master 尚未更新」的來源時序。
- H3 不成立。`window.kind=single_day` 描述的是 2026-07-29(Wed) endpoint 成員，`baseline_date` 只服務報酬計算；兩者不是同一層。`tools/check-sector-board.mjs:107-127` 先選 market-pack 同一個 as-of，再對 single-day endpoint 做 exact equality；多日 intersection 才改用上界。

**Claude 若把真因歸成 checker 太嚴，這條判斷錯了。** `not_traded`／`no_comparison` 仍是當日 endpoint universe 的成員；「能否比較報酬」是下一層 `return_eligible_count`。正確斷言是：

```text
single_day:
  sector_board.endpoint_count(as_of, market)
  === market_pack.breadth.universe_count(as_of, market)

intersection:
  sector_board.scanned_count
  <= min(market_pack endpoint counts across the same session dates)

always:
  endpoint_count >= scanned_count >= return_eligible_count >= liquidity_eligible_count
```

不能容忍差 1。`tools/run-negative-fixtures.mjs:401-430` 的 #28 專門把同日 TWSE 母體加 1，證明放寬成 `<=` 或容忍 1 檔會漏掉這次真錯；`tools/run-negative-fixtures.mjs:386-399` 的 #3 仍會擋住 EP39「池內 10 檔冒充全市場」。

完整負向套件結果：`node tools/run-negative-fixtures.mjs` 為 **34 通過／0 失敗／0 待建 gate**。其中 #3 擋住 10 檔池冒充全市場、#28 擋住同日母體只差 1 檔、#30 擋住有官方產業碼卻仍被塞進 catch-all、#31 擋住某日 flow raw 被換成前一交易日、#32 擋住指數拿同一份 raw 自比、#33 擋住四維 pending 卻自報 PASS、#34 擋住 row 數字自洽卻未綁到凍結 flow raw；每條注入後都非零退出、點名正確原因，還原後回綠。

## §3 市場數字

### §3.1 指數與 2026-07-29(Wed) 市場內部

| 指標 | 數值 | source／as-of |
| --- | ---: | --- |
| 加權指數子窗 | 43,654.84 → 40,039.18，−3,615.66 點，**−8.282381%** | TWSE MI_INDEX「價格指數」＋FMTQIK「發行量加權股價指數」交叉；2026-07-24(Fri) close → 2026-07-29(Wed) close。禁用 FinMind TAIEX 報酬指數。 |
| 櫃買指數子窗 | 377.63 → 334.24，−43.39 點，**−11.490083%** | TPEx highlight＋tradingIndex 交叉；2026-07-24(Fri) close → 2026-07-29(Wed) close。 |
| 櫃買相對加權 | 櫃買少 **3.207702pp** | 以上兩個價格指數重算；as-of 2026-07-29(Wed)。 |
| 加權單日 | 40,039.18，−1,564.18 點；日中低點 39,384.85、最多跌 2,218.51 點 | 收盤／跌點：TWSE MI_INDEX＋FMTQIK 交叉；低點：中央社收盤報導；as-of 2026-07-29(Wed)。 |
| 櫃買單日 | 334.24，−18.18 點 | TPEx highlight＋tradingIndex；as-of 2026-07-29(Wed)。 |
| 上市成交金額 | 1,149,185,294,964 元 | TWSE FMTQIK `all_twse_securities`；raw SHA-256 `85adb9d0c0ab67b2417eb691fc8053f32013ccb9587d6a99da5a326fb9f835c1`；as-of 2026-07-29(Wed)。中央社的上市股票成交值 1.083569 兆元是較窄口徑，不能混用。 |
| 上櫃成交金額 | 186,823,000,000 元 | TPEx highlight `tpex_listed_stocks`；as-of 2026-07-29(Wed)。 |
| 上市普通股廣度 | 243 漲／777 跌／49 平／10 無比價／2 未成交；漲停 6／跌停 64；母體 1,081 | TWSE MI_INDEX「股票」欄；raw SHA-256 `5e5748cc556ad35c67a756c5c353db75b7f281aade3243a34209f9d8364d8cc1`；as-of 2026-07-29(Wed)。 |
| 上櫃普通股廣度 | 96 漲／733 跌／38 平／0 無比價／22 未成交；漲停 4／跌停 51；母體 889 | TPEx dailyQuotes 四碼普通股逐檔重算；as-of 2026-07-29(Wed)。 |
| 兩市合計 | 339 漲／1,510 跌／87 平／10 無比價／24 未成交；漲停 10／跌停 115；母體 1,970 | 以上兩市官方數據相加；as-of 2026-07-29(Wed)。 |
| 方向占比 | 上市上漲 22.73%、下跌 72.68%；上櫃上漲 11.07%、下跌 84.54% | 分母只取漲＋跌＋平；不把無比價／未成交混入方向分母。來源同上；as-of 2026-07-29(Wed)。 |

### §3.2 現貨法人

單位：億元新台幣；自營商為自行買賣＋避險合併。每一市場都已驗算「外資＋投信＋自營＝三大法人合計」，沒有把買進與賣出兩欄重複相加。

| 市場／期間 | 外資 | 投信 | 自營商 | 三大法人合計 | source／as-of |
| --- | ---: | ---: | ---: | ---: | --- |
| 上市 2026-07-29(Wed) | −222.5186 | **+57.0565** | −185.9901 | **−351.4522** | TWSE BFI82U；raw SHA-256 `5a58341b3b78855833265a2a4df3b7eae058288550666ef9f27ab28e856e8a5c`；as-of 2026-07-29(Wed)。 |
| 上櫃 2026-07-29(Wed) | +122.2418 | **−31.5755** | −19.5434 | **+71.1229** | TPEx insti/summary；raw SHA-256 `be24c40154401e3c3859fd74478221f4ff056119d98208b95893ae0a5adc2902`；as-of 2026-07-29(Wed)。 |
| 兩市 2026-07-29(Wed) | **−100.2768** | **+25.4810** | **−205.5335** | **−280.3293** | 以上兩市淨額相加；精確合計 −28,032,932,218 元；as-of 2026-07-29(Wed)。 |
| 兩市子窗累計 | **−913.4415** | **+58.1911** | **−623.9692** | **−1,479.2196** | TWSE BFI82U＋TPEx insti/summary；2026-07-27(Mon)～2026-07-29(Wed)，即 2026-07-24(Fri) 收盤後的三個交易日。不同市場／日期註腳不完全一致，只用來判方向與量級。 |

> **⚠ 2026-07-29 21:0x 修訂（Qwen R2 N1 抓到 → Claude live 重驗確認 → 重凍）**：TWSE BFI82U 在盤後把 2026-07-29(Wed) 上市**投信**由初值 `+9,093,862,951`（+90.94 億）修訂為 `+5,705,652,231`（+57.06 億，買進 235.71 億／賣出 178.66 億），合計同步由 −317.57 億改為 −351.45 億；外資淨額 `−22,251,858,551` 兩版完全相同。TPEx 投信同時由 −24.44 改為 −31.58 億。
>
> **這件事真正的根因不是官方改數本身，而是本地快取把舊值冒充重抓結果**：舊版 `tools/lib/market-fetch.mjs` 的 `.cache/official/` 讓同日期 key 直接回舊 payload，重跑 `collect-market-pack` 仍看不到盤後修訂。已重抓 2026-07-27(Mon)～2026-07-29(Wed)、重凍上表，並在 collector 對距今七個日曆日內的交易日一律 `forceRefresh`；`market-fetch.test.mjs` 另鎖住「同日期 cache 有舊版時仍須拿新版」。
>
> 邊界：八天以前的歷史 key 仍可直接吃 cache；若官方會回溯修訂更久資料，仍需另訂歷史回補策略。這與 Qwen F4「法人證據 6 列共用 1 個 raw_sha256」同屬 evidence freshness／payload binding，但不是同一個 bug。
>
> **Qwen F3／F4 舊 pack 根因確認：**舊 collector 沒有打 FMTQIK／TPEx tradingIndex，也沒有打 T86／TPEx insti/dailyTrade；`index_cross` 只是把 primary 已解析出的 close 再凍一次，`flow_primary` 六列凍的是常數 `{ok:true}`，`flow_cross` 六列凍的是空 `{vwap_legs:{}}`。因此同 hash 不是巧合，而是證據 stub。現版分別抓 MI_INDEX↔FMTQIK、highlight↔tradingIndex，法人則凍 BFI82U／insti summary 原始 payload，並用逐股法人股數 × 當日 VWAP 建第二源 witness；checker 會重算 raw 日期、market、actor buy／sell／net，primary/cross 同 hash 也直接 FAIL。

### §3.3 外資台指期未平倉

| 日期 | 多單 | 空單 | 淨口數 | source／as-of |
| --- | ---: | ---: | ---: | --- |
| 2026-07-24(Fri) | 7,107 | 83,367 | −76,260 | TAIFEX 大台 TX 外資未平倉；as-of 2026-07-24(Fri)。 |
| 2026-07-27(Mon) | 6,870 | 85,569 | −78,699 | TAIFEX 大台 TX 外資未平倉；as-of 2026-07-27(Mon)。 |
| 2026-07-28(Tue) | 7,401 | 89,656 | −82,255 | TAIFEX 大台 TX 外資未平倉；as-of 2026-07-28(Tue)。 |
| 2026-07-29(Wed) | 11,982 | 94,767 | **−82,785** | TAIFEX 大台 TX 外資未平倉；as-of 2026-07-29(Wed)。 |

判讀：2026-07-29(Wed) 較前一交易日增加 530 口淨空，較 2026-07-24(Fri) 增加 6,525 口淨空，沒有確認止血。這是未平倉存量，不是把當日交易淨額 −525 口誤當成未平倉。

### §3.4 USD/TWD 牌告即期

| 日期 | 即期買入／賣出 | 牌告中價 | source／as-of |
| --- | ---: | ---: | --- |
| 2026-07-24(Fri) | 32.33／32.43 | 32.38 | 臺灣銀行 USD 即期歷史牌告；as-of 2026-07-24(Fri)。 |
| 2026-07-27(Mon) | 32.24／32.34 | 32.29 | 臺灣銀行 USD 即期歷史牌告；as-of 2026-07-27(Mon)。 |
| 2026-07-28(Tue) | 32.34／32.44 | 32.39 | 臺灣銀行 USD 即期歷史牌告；as-of 2026-07-28(Tue)。 |
| 2026-07-29(Wed) | 32.32／32.42 | 32.37 | 臺灣銀行 USD 即期歷史牌告；as-of 2026-07-29(Wed)。 |

子窗牌告中價 32.38 → 32.37，台幣微幅升值 0.01；不能把這段跌勢說成「台幣一路貶值驅動」。中央社所報銀行間收盤 32.366、升值 1.8 分是另一口徑，只作方向交叉，不能代替牌告即期。

## §4 2026-07-29(Wed) 到底發生什麼

### §4.1 可講滿的事實

1. 加權收 40,039.18、跌 1,564.18 點，盤中最低 39,384.85；上市普通股 777 跌、64 跌停，明顯不是只靠少數權值拖累。來源：TWSE FMTQIK／MI_INDEX、中央社；as-of 2026-07-29(Wed)。
2. 前一晚費城半導體指數約跌 4%；2026-07-29(Wed) 日本股市跌 1.75%、韓國股市跌 6.01%，台灣不是孤立事件。來源：中央社收盤報導；as-of 2026-07-29(Wed)。
3. 賣壓集中 AI、ABF、記憶體與高價電子；兩市三大法人合計賣超 239.3102 億元，外資大台淨空再增至 82,785 口。來源：TWSE／TPEx／TAIFEX；as-of 2026-07-29(Wed)。
4. 中國 DUV 曝光機進展消息增加半導體設備競爭焦慮，但後續報導仍指出技術性能與量產能力有爭議，因此只能列為次要壓力，不能說已證明它單獨造成崩跌。來源：中央社 2026-07-28(Tue)。

### §4.2 FOMC 時序反證

Fed 官方行程把聲明安排在美東 2026-07-29(Wed) 14:00，換算台北為 2026-07-30(Thu) 02:00；台股 2026-07-29(Wed) 收盤早了約 12.5 小時。因此本集最多能說「FOMC 會前不確定性壓抑風險偏好」，不能說「Fed 決議公布後市場下殺」。

### §4.3 收斂判斷

沒有證據支持單一事件解釋全部跌幅。較符合資料的定調是：**全球／亞洲科技股先降風險，台股高估值與擁擠 AI 部位被集中去槓桿，現貨法人偏賣、期貨淨空擴大；FOMC 是尚未落地的會前風險，不是已公布的觸發事件。**

## §5 全市場週漲幅名冊

### §5.1 母體與報酬契約

- `twse_ordinary_count=1081`
- `tpex_ordinary_count=889`
- `twse_return_eligible_count=1078`
- `tpex_return_eligible_count=855`
- endpoint 普通股 1,970 檔；報酬可算 1,933 檔。
- 來源：TWSE MI_INDEX＋TPEx dailyQuotes 四碼普通股全市場；2026-07-24(Fri) close → 2026-07-29(Wed) close。
- 48 檔窗口內有 corporate action，均以官方事件還原後的 `published_return_pct` 排名；沒有官方可驗的還原路徑就不得退回 raw。
- canonical：`ep41/fullmarket-weekly-returns.json`，SHA-256 `06423a8435c3c0455985fc9a7035f521b0aeaede346c82409a9e4a7eadde1a23`。
- source scan：`ep41/biaotai-scan.json`，SHA-256 `9ae60af82446a222eb29fde1372605d8d2b2793539f69c6cfb668c4b67b6d383`；`official_date_gate=PASS`、`dual_market_price=PASS`。

### §5.2 TOP 40

下表報酬均為 `published_return_pct`，顯示至小數六位；不是 `debug_raw_return_pct`。

| # | 代號 | 名稱 | 市場 | 週三子窗總報酬 % | 族群歸類 |
| ---: | --- | --- | --- | ---: | --- |
| 1 | 3018 | 隆銘綠能 | 上市 | +32.692308 | 其他電子 |
| 2 | 3441 | 聯一光電 | 上櫃 | +31.881804 | 光電 |
| 3 | 2923 | 鼎固-KY | 上市 | +23.493976 | 建材營造 |
| 4 | 4976 | 佳凌 | 上市 | +22.204214 | 光電 |
| 5 | 6733 | 博晟生醫 | 上櫃 | +20.166320 | 生技醫療 |
| 6 | 6226 | 光鼎 | 上市 | +19.946809 | 光電 |
| 7 | 1526 | 日馳 | 上市 | +17.391304 | 電機機械 |
| 8 | 3362 | 先進光 | 上櫃 | +15.282392 | 光電 |
| 9 | 6598 | ABC-KY | 上市 | +11.732852 | 生技醫療 |
| 10 | 6804 | 明係 | 上櫃 | +11.046512 | 運動休閒 |
| 11 | 5904 | 寶雅 | 上櫃 | +10.599078 | 居家生活 |
| 12 | 3504 | 揚明光 | 上市 | +10.466989 | 光電 |
| 13 | 2910 | 統領 | 上市 | +10.403397 | 貿易百貨 |
| 14 | 6588 | 東典光電 | 上櫃 | +10.306748 | 通信網路 |
| 15 | 6668 | 中揚光 | 上市 | +9.425626 | 光電 |
| 16 | 3630 | 新鉅科 | 上櫃 | +8.800000 | 光電 |
| 17 | 2332 | 友訊 | 上市 | +8.597285 | 通信網路 |
| 18 | 6603 | 富強鑫 | 上櫃 | +8.488613 | 電機機械 |
| 19 | 2540 | 愛山林 | 上市 | +8.239700 | 建材營造 |
| 20 | 3288 | 點晶 | 上櫃 | +8.167770 | 電子零組件 |
| 21 | 6504 | 南六 | 上市 | +6.640625 | 其他 |
| 22 | 8089 | 康全電訊 | 上櫃 | +6.596306 | 通信網路 |
| 23 | 1203 | 味王 | 上市 | +6.503198 | 食品 |
| 24 | 7767 | 仁大資訊 | 上櫃 | +6.434024 | 資訊服務 |
| 25 | 2025 | 千興 | 上市 | +6.410256 | 鋼鐵 |
| 26 | 2061 | 風青 | 上櫃 | +6.333973 | 電器電纜 |
| 27 | 2939 | 永邑-KY | 上市 | +6.250000 | 貿易百貨 |
| 28 | 6671 | 三能-KY | 上市 | +6.192661 | 居家生活 |
| 29 | 6757 | 台灣虎航 | 上市 | +5.919614 | 航運 |
| 30 | 2610 | 華航 | 上市 | +5.853659 | 航運 |
| 31 | 5328 | 華容 | 上櫃 | +5.564648 | 電子零組件 |
| 32 | 8462 | 柏文 | 上市 | +5.466238 | 運動休閒 |
| 33 | 2850 | 新產 | 上市 | +5.423729 | 金融保險 |
| 34 | 1517 | 利奇 | 上市 | +5.309735 | 電機機械 |
| 35 | 2539 | 櫻花建 | 上市 | +5.178792 | 建材營造 |
| 36 | 2207 | 和泰車 | 上市 | +5.167173 | 汽車 |
| 37 | 6863 | 永道-KY | 上市 | +5.106383 | 通信網路 |
| 38 | 1419 | 新紡 | 上市 | +5.097451 | 紡織纖維 |
| 39 | 1598 | 岱宇 | 上市 | +5.063291 | 運動休閒 |
| 40 | 8454 | 富邦媒 | 上市 | +5.031447 | 數位雲端 |

### §5.3 BOTTOM 15

| 全市場名次 | 代號 | 名稱 | 市場 | 週三子窗總報酬 % | 族群歸類 |
| ---: | --- | --- | --- | ---: | --- |
| 1919 | 6831 | 邁科 | 上市 | −24.631268 | 電腦及週邊設備 |
| 1920 | 1310 | 台苯 | 上市 | −25.100402 | 塑膠 |
| 1921 | 7828 | 創新服務 | 上櫃 | −25.433526 | 半導體 |
| 1922 | 5345 | 馥鴻 | 上櫃 | −25.451264 | 其他 |
| 1923 | 4556 | 旭然 | 上櫃 | −25.781250 | 其他 |
| 1924 | 3026 | 禾伸堂 | 上市 | −25.859375 | 電子零組件 |
| 1925 | 3624 | 光頡 | 上櫃 | −26.184834 | 電子零組件 |
| 1926 | 6217 | 中探針 | 上櫃 | −26.470588 | 電子零組件 |
| 1927 | 7610 | 聯友金屬-創 | 上市 | −26.807229 | 綠能環保 |
| 1928 | 4169 | 泰宗 | 上市 | −26.868687 | 生技醫療 |
| 1929 | 8039 | 台虹 | 上市 | −26.875000 | 電子零組件 |
| 1930 | 4707 | 磐亞 | 上櫃 | −26.912181 | 化學 |
| 1931 | 6531 | 愛普* | 上市 | −26.923077 | 半導體 |
| 1932 | 4534 | 慶騰 | 上櫃 | −26.960784 | 電機機械 |
| 1933 | 6969 | 成信實業*-創 | 上市 | −26.977951 | 綠能環保 |

## §6 「領軍 0 個」判斷與大類收斂

初版的「領軍 0 個」**不是本段市場真的沒有成形族群，也不是門檻本身恆為 0**。真正原因是 taxonomy 覆蓋盲區：

- 舊 taxonomy 只人工歸類 46／1,970 檔，其餘約 1,924 檔全塞進不可宣告的 catch-all「其他」。
- 這會把任何原先沒列入人工題材表、但這個子窗新浮現的整群訊號吞掉；因此「0」是分類器失明，不是市場結論。
- 修後 precedence 為「人工細題材 → 官方產業 fallback → catch-all」；canonical 分布為人工 46 檔、官方產業 fallback 1,923 檔、catch-all 1 檔。
- `tools/check-sector-board.mjs:210-229` 驗證官方產業 fallback 的代碼、名稱與 label；negative fixture #30 會刻意把有官方產業碼的股票塞回 catch-all，必須被擋。

同一門檻 `過成交值門檻至少 3 檔 ∩ TOP40 至少 3 檔 ∩ TOP20 至少 2 檔` 重跑後得到：

| 達門檻大類 | 成交值門檻合格檔 | TOP40 | TOP20 | 代表股 | source／as-of |
| --- | ---: | ---: | ---: | --- | --- |
| 光電 | 53 | 8 | 7 | 聯一光、佳凌、光鼎、先進光、揚明光、中揚光、新鉅科、立碁 | `ep41/sector-board.json`；2026-07-24(Fri) close → 2026-07-29(Wed) close。 |
| 通信網路 | 37 | 3 | 2 | 東典光電、友訊、永道-KY | 同上；as-of 2026-07-29(Wed)。 |
| 建材營造 | 17 | 3 | 2 | 愛山林、櫻花建、華建 | 同上；as-of 2026-07-29(Wed)。 |

這三個名稱是 leader detection 的官方產業大類統計，不是三條已驗證的共同題材。卡面「三個頭領軍」若照字面播會過度推論；機械結果應講成「三個官方大類在榜首群聚」，再做下列業務收斂。

### §6.1 光電：一個官方桶，兩條業務線

| 可播分線 | 檔名 | 業務證據 |
| --- | --- | --- |
| 光學鏡頭／精密光學主線 | 聯一光、佳凌、先進光、中揚光、新鉅科 | TPEx 產業價值鏈把這五檔都列在「光學鏡片、鏡頭」；聯一光不是 LED。佳凌產品含車載鏡頭與 LiDAR 光學元件；先進光產品含手機、NB、監控與車載鏡頭；中揚光子公司產品含車載、投影與安防鏡頭；新鉅科產品含手機、屏下指紋、3D 感測、NB 與車載鏡頭。來源：[TPEx 產業價值鏈](https://ic.tpex.org.tw/introduce.php?ic=F000&stk_code=2374)、[佳凌](https://www.calin.com.tw/tw/about/list/4)、[先進光](https://www.aoet.com/product)、[中揚光](https://www.jmo-corp.com/page/about/index.aspx?kind=67)、[新鉅科](https://www.newmax.com.tw/about.html)；查核日 2026-07-29(Wed)。 |
| 精密光學延伸 | 揚明光 | 公司產品橫跨光學元件、光機引擎與光學模組，與鏡頭股有製程交集，但不能縮成單純鏡頭股。來源：[揚明光](https://www.youngoptics.com/)；查核日 2026-07-29(Wed)。 |
| LED／光電元件分線 | 光鼎、立碁 | 光鼎主業是 LED 封裝、模組與光學成品，另有功率半導體；立碁列出的產品主體也是各式 LED 與 LED 模組。光鼎不是「儀器網通」。來源：[光鼎](https://www.para.com.tw/%E9%97%9C%E6%96%BC%E5%85%89%E9%BC%8E/info/)、[立碁](https://www.ligitek.com/tw)；查核日 2026-07-29(Wed)。 |

**可播版：**「這次不是八檔同一個催化。真正最像一條線的是光學鏡頭跟精密光學，聯一光、佳凌、先進光、中揚光、新鉅科一起冒出來，揚明光算延伸；光鼎跟立碁是另一支 LED／光電元件線。卡上可以用官方大類叫光電，嘴巴不能把它講成同一條題材接棒。」

### §6.2 營建與航空：不是同一個「資產／內需避風港」

- 建材營造 85 檔可算報酬，只有 18 漲、63 跌、4 平，中位數 −1.29%；過 5,000 萬元成交門檻的 17 檔也只有 4 漲、13 跌，中位數 −1.68%。愛山林 +8.24%、櫻花建 +5.18%、華建 +3.25% 是少數正報酬凸出；鼎固-KY 雖 +23.49%，但 2026-07-29(Wed) 成交值 42,909,016 元，未過 5,000 萬元門檻，不是 leader gate 的第四票。四家公司都有房地產開發曝險，但這組橫截面不足以證明資金把整個營建類當避風港。來源：`ep41/sector-board.json`；公司業務見[愛山林](https://www.isanlin.com/about)、[鼎固-KY](https://www.sinohorizon.tw/about-company)、[華建／大華建設](https://www.delpha.com.tw/about)；as-of 2026-07-29(Wed)。
- 航運大類 34 檔可算報酬，6 漲、26 跌、2 平，中位數 −2.645%，不能整桶叫避風港；但客運航空子群的台灣虎航 +5.92%、華航 +5.85%、長榮航 +1.84%、星宇航空 +1.65% 是四檔全漲。2026-07-28(Tue) 當日報導把相對強勢連到暑假高載客率與貨運需求，同時明講油價回升是成本風險。這是「航空旺季相對強勢」，不是「內需避風港」；航空的主要需求也不是純內需。來源：`ep41/sector-board.json`、[經濟日報／聯合新聞網](https://udn.com/news/story/7251/9655538)；2026-07-28(Tue)～2026-07-29(Wed)。

**可播版：**「營建這邊不是整群避風港，是大類跌得比較少、裡面幾檔地產開發股特別突出；航空比較像真的子族群，虎航、華航、長榮航、星宇四檔都逆勢上漲，催化偏暑假客運跟貨運，不要把它包成內需。」

## §7 上櫃觸發與圖卡代表

三條強制點名規則都被觸發：

1. 櫃買子窗 −11.490083% vs 加權 −8.282381%，差 3.207702pp，超過 1pp。來源：TWSE FMTQIK＋TPEx tradingIndex；2026-07-24(Fri) close → 2026-07-29(Wed) close。
2. 2026-07-29(Wed) 上櫃上漲占方向分母 11.07%，低於 40%。來源：TPEx dailyQuotes；as-of 2026-07-29(Wed)。
3. 上櫃股進全市場頭尾：聯一光電全市場第 2；創新服務、馥鴻、旭然、光頡、中探針、磐亞、慶騰位於 BOTTOM 15。來源：`ep41/fullmarket-weekly-returns.json`；as-of 2026-07-29(Wed)。

族群榜 canonical 強側含聯一光、先進光、寶雅等上櫃股；弱側含慶騰。footer 因此可以列 TPEx，而且不是只寫 footer、榜內卻沒有上櫃股。

## §8 來源索引與限制

### §8.1 官方資料

- [TWSE MI_INDEX](https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260729&type=ALL&response=json)：價格指數、上市普通股行情與「股票」廣度；as-of 2026-07-29(Wed)。
- [TWSE FMTQIK](https://www.twse.com.tw/exchangeReport/FMTQIK?response=json&date=20260729)：加權價格指數與全證券成交金額；as-of 2026-07-29(Wed)。
- [TWSE BFI82U](https://www.twse.com.tw/rwd/zh/fund/BFI82U?dayDate=20260729&type=day&response=json)：上市三大法人；as-of 2026-07-29(Wed)。
- [TWSE 最近上市公司](https://www.twse.com.tw/rwd/zh/company/newlisting?response=json)：7689 上市日證據；查詢 as-of 2026-07-29(Wed)。
- [TWSE 公司 master](https://openapi.twse.com.tw/v1/opendata/t187ap03_L)：普通股身分與產業；取得日 2026-07-29(Wed)，來源出表日 2026-07-27(Mon)。
- [TPEx market highlight](https://www.tpex.org.tw/www/zh-tw/afterTrading/highlight?date=115/07/29&response=json)、[dailyQuotes](https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=115/07/29&response=json)、[法人 summary](https://www.tpex.org.tw/www/zh-tw/insti/summary?type=Daily&date=115/07/29&response=json)：櫃買指數、廣度、法人；as-of 2026-07-29(Wed)。
- [TAIFEX 外資大台未平倉](https://www.taifex.com.tw/cht/3/futContractsDate?queryDate=2026%2F07%2F29&commodityId=TXF)：as-of 2026-07-29(Wed)。
- [臺灣銀行 USD 歷史牌告](https://rate.bot.com.tw/xrt/quote/l6m/USD?Lang=en-US)：牌告即期買入／賣出；as-of 2026-07-29(Wed)。
- [Federal Reserve 2026-07 行程](https://www.federalreserve.gov/newsevents/2026-july.htm)：2026-07-29(Wed) 14:00 ET 聲明時點。

### §8.2 當日新聞交叉

- [中央社：台股收跌 1,564.18 點](https://www.cna.com.tw/news/afe/202607290177.aspx)：收盤、盤中低點、亞洲市場與科技賣壓；2026-07-29(Wed)。
- [中央社：三大法人賣超](https://www.cna.com.tw/news/afe/202607290188.aspx)：法人方向交叉；2026-07-29(Wed)。
- [中央社：新台幣收盤](https://www.cna.com.tw/news/afe/202607290218.aspx)：銀行間收盤方向交叉；2026-07-29(Wed)。
- [中央社：亞洲股市四項壓力](https://www.cna.com.tw/news/aopl/202607280321.aspx)：科技估值、資本支出與市場風險敘事；2026-07-28(Tue)。
- [中央社：中國 DUV 進展與爭議](https://www.cna.com.tw/news/ait/202607280305.aspx)：只能當次要催化，不能當確定單因；2026-07-28(Tue)。
- [公視：台股重挫與科技股賣壓](https://news.pts.org.tw/article/819699)：第二新聞源；2026-07-29(Wed)。

限制：市場原因是多源資料支持的歸因，不是可由交易資料單獨證明的單一因果；口播應保留「較像／主要壓力來自」的強度。三個領軍名稱有官方產業 fallback，代表全市場大類聚集，不等同已證明一條更細的共同產業鏈。

---

## §9 AI 浪潮與勞動：引經據典（2026-07-29 用戶指定第二段主題）

> 用戶的論點：工業革命與千禧年網路浪潮，經濟學家都預言人會從勞動中解放，都沒發生；AI 會做的事更多，底層員工反而事情更多、跨界、責任模糊；就像工業革命裡機器產能大，人要盯的機器就變多，會操作機器的人留下來。對記憶體的需求只會越來越多。
> 本節只放**查得到出處**的證據，每條附連結。**用戶論點裡有一處與現況不符，在 §9.5 明列，不迴避。**

### §9.1 「未來會很閒」的兩次預言

| 誰 | 何時 | 講了什麼 | 出處 |
| --- | --- | --- | --- |
| John Maynard Keynes | 1930 | 〈Economic Possibilities for our Grandchildren〉：一百年後每週工時 15 小時。原文「Three-hour shifts or a fifteen-hour week may put off the problem for a great while. For three hours a day is quite enough to satisfy the old Adam in most of us!」同篇預測百年後先進國家生活水準是當時的 4 到 8 倍 | [原文（marxists.org）](https://www.marxists.org/reference/subject/economics/keynes/1930/our-grandchildren.htm)．學術重訪：[Crafts, *Economica* 2022, The 15-Hour Week: Keynes's Prediction Revisited](https://onlinelibrary.wiley.com/doi/10.1111/ecca.12439)（[PDF](https://wrap.warwick.ac.uk/id/eprint/168147/1/WRAP-The-15%E2%80%90hour-week-Keynes's-prediction-revisited-Crafts-2022.pdf)） |
| Jack Nilles | 1976 | 石油危機後第一份 telecommuting 研究；結論是「技術不是遠距工作被接受與否的限制因素」 | [The Conversation · 50 years of bold predictions about remote work](https://theconversation.com/50-years-of-bold-predictions-about-remote-work-it-isnt-all-about-technology-135034) |
| Alvin Toffler | 1980 | 《第三波》：家將成為「明日社會的中心單元」，經濟、醫療、教育、社會功能都回到家裡 | 同上 |
| Peter Drucker | **1993**（不是 1989） | 宣告通勤「obsolete」：「It is now infinitely easier, cheaper and faster to do what the 19th century could not do: move information, and with it office work, to where the people are.」 | 同上 |
| Frances Cairncross | 1997 | 《The Death of Distance》：通訊革命會讓距離、地點、公司規模不再是關鍵 | [書目](https://searchworks.stanford.edu/view/4567909)．事後檢討見 [The Death of Distance? (Goff)](https://goff.substack.com/p/the-death-of-distance) |

**結果**：2014 年 IBM 調查，英語系國家只有 **9%** 的受僱者固定遠距；2019 年底澳洲與美國都**低於 20%**，且澳洲的統計還把「偶爾在家補工作」算進去灌水。（出處同 The Conversation）

### §9.2 工業革命的實況：工時是**變長**的

- Voth 的估算：1800 年英格蘭男性勞工年工時約 **3,500 小時**，是史上高點。農業勞工從 1750 年代的 2,867 小時增加到 1800 年的 4,171 小時（+45%），都市勞工增加 21%。
- 週工時：1760 年代英國勞工平均 **41.5 小時／週**，到 1830 年升到 **53.6 小時／週**，等於每天多做一個半小時。
- 出處：[Voth, *New Estimates of Labor Input in England, 1760–1830*（CREI 工作論文 PDF）](https://www.crei.cat/wp-content/uploads/users/working-papers/voth_longestyears.pdf)．書評：[Clark 對 Voth *Time and Work in England 1750-1830* 的 JEH 書評](https://faculty.econ.ucdavis.edu/faculty/gclark/Book_Reviews/Voth%20-%20jeh.pdf)．綜述：[CORE Econ 3.9 Explaining our working hours](https://books.core-econ.org/the-economy/microeconomics/03-scarcity-wellbeing-09-changes-over-time.html)

**口播可用的一句**：機器進來的那一百年，人不是變閒，是變忙。

### §9.3 「會操作機器的人留下來」：兩個可查的案例

**(a) 動力織布機（19 世紀）**
自動化把織一碼布所需的人工砍掉約 **98%**，但布價大跌打開了被壓抑的需求，**織布工人數反而增加**，這個狀態持續了一個多世紀；直到約 **1930 年代**需求相對飽和，價格再跌也叫不出新需求，就業才轉向。
出處：James Bessen 的研究，經濟史整理見 [Charter · What history says about the risk of AI automating jobs away](https://www.charterworks.com/what-history-tells-us-about-ai-and-automation/)；學術對照 [The Hand-Loom Weaver and the Power Loom: A Schumpeterian Perspective (Oxford/NYUAD 工作論文)](https://ora.ox.ac.uk/objects/uuid:91793a57-9a64-47cc-8b57-189f1c775939/files/s4t64gn545)。

**(b) 提款機與行員（1980–2010）**
美國裝了約 **40 萬台 ATM**，行員人數卻從約 **50 萬增加到接近 60 萬**。機制是：單一分行需要的行員從 1988 年的 **20 人**降到 2004 年的 **13 人**，但都市分行數增加 **43%**，總量因此沒有消失；行員的工作內容轉成「關係銀行」那一段。
**但這個案例有期限**：2010 年後行動銀行這種更完整的自動化，才真的讓行員人數下滑。**部分自動化與完整自動化不是同一件事。**
出處：[Bessen, IMF *Finance & Development* 2015 · Toil and Technology](https://www.imf.org/external/pubs/ft/fandd/2015/03/bessen.htm)（本次 WebFetch 回 403，數據引自下列二手整理，錄前建議再開原文核一次）：[AEI](https://www.aei.org/economics/what-atms-bank-tellers-rise-robots-and-jobs/)、[CCIA](https://ccianet.org/articles/what-bank-tellers-and-radiologists-can-tell-us-about-our-job-security-in-the-ai-era/)。

### §9.4 這一次：AI 讓工作變多，不是變少（2026 年的實證）

- **ResumeTemplates.com 調查**（2026-02-20 發布，**1,250 名**美國上班族）：**31%** 說導入 AI 後工作量增加、**16%** 說減少；工作量增加的人裡 **43%** 說「至少變兩倍」。**59%** 感到被要求表現更高、**37%** 有 AI 疲勞、**40%** 擔心五年內被取代。
  出處：[Journal of Accountancy · Can AI actually lead to a heavier workload?](https://www.journalofaccountancy.com/news/2026/feb/can-ai-actually-lead-to-a-heavier-workload/)
- **驗證負擔**：省下來的時間被「檢查 AI 產出、改稿、重下指令、在工具間切換」吃掉。工作從「產出」變成「產出、驗證、修正、對齊、核准」。
  出處：[Fyxer · The AI Productivity Trap（Admin Burden Index）](https://www.fyxer.com/admin-burden-index/ai-productivity-trap)
- **學術側**：HBR 2026-02-09〈AI Doesn't Reduce Work—It Intensifies It〉，作者 Aruna Ranganathan（UC Berkeley Haas 副教授）與 Xingqi Maggie Ye。
  ⚠ **本次抓不到全文**（頁面只回到 header），**具體樣本數與方法未經我方核實**，口播只可提「有這篇研究、結論是強化不是減少」，不得引用未讀到的數字。
  出處：[HBR](https://hbr.org/2026/02/ai-doesnt-reduce-work-it-intensifies-it)

### §9.5 記憶體那一段：**用戶論點有一半與現況相反，必須改口徑**

用戶說「價格會壓下來，但需求會提高」。**長期對，當下反了。**

| 期間 | 價格 | 出處 |
| --- | --- | --- |
| 1957–2020 長期 | DRAM 每 GB 價格年均跌約 **36%**，約每 5.1 年掉一個數量級 | [AI Impacts · Trends in DRAM price per gigabyte](https://aiimpacts.org/trends-in-dram-price-per-gigabyte/) |
| 2010 起 | 跌勢明顯放慢，變成約 14 年才掉一個數量級 | 同上 |
| **2020 起、特別是 2023 起** | **每 GB 價格轉為上升**，回到 2010–2012 的水位 | 同上 |
| **2026 當下** | 伺服器 DRAM 合約價季增逾 **60%**；一般 RAM 報價年漲約 **89%**；SK 海力士警告短缺可能延續到 2030 之後 | [TrendForce](https://www.trendforce.com/presscenter/news/20260602-13074.html)、[Network World](https://www.networkworld.com/article/4093752/server-memory-prices-could-double-by-2026-as-ai-demand-strains-supply.html)、[shattered.io](https://shattered.io/ram-prices-ai-memory-shortage-2026/)、[tech-insider](https://tech-insider.org/memory-chip-shortage-2026-ai-consumer-electronics/) |

需求側（支持用戶論點的那一半）：

- IDC：2026 年 DRAM 位元**供給**年增約 **16%**，追不上 AI 加消費端的合計需求。
- 2026 年 HBM 需求主要由 AI ASIC 產能升級推動，**單顆 AI 晶片的 HBM 容量從 96GB／192GB 拉到 216GB／288GB**。
- **1GB 的 HBM 吃掉標準 DRAM 四倍的產能**，GDDR7 是 1.7 倍；所以 AI 對產能的排擠遠大於它出貨的位元占比。
- 2026 年全球 DRAM 產出估約 **40EB**，AI 等效消耗接近其中 **20%**。
- 出處：[TrendForce · AI 將吃掉 2026 年全球 20% DRAM 晶圓產能](https://www.trendforce.com/news/2025/12/26/news-ai-reportedly-to-consume-20-of-global-dram-wafer-capacity-in-2026-hbm-gddr7-lead-demand/)、[Avnet · Riding the AI Supercycle](https://www.avnet.com/integrated/resources/article/2026-memory-shortage-ai-supercycle/)

**修正後可播的口徑**：長期看，每一單位記憶體會愈來愈便宜；但**便宜會叫出更多需求**，而現在需求叫得太兇，短缺把價格反向推上去。**不要講「價格會壓下來」當成現在式**，聽眾今年去買記憶體會發現漲很兇，一句話就被推翻。

### §9.6 這一段的理論骨架：Jevons 悖論（1865）

William Stanley Jevons《The Coal Question》(1865) 觀察到：蒸汽機愈省煤，英國的煤消耗量不但沒減少反而增加，因為煤變便宜後有更多工廠與引擎被造出來；英國煤耗到 1900 年翻了三倍。

原文兩句：
- 「It is wholly a confusion of ideas to suppose that the economical use of fuel is equivalent to a diminished consumption. The very contrary is the truth.」
- 「As a rule, new modes of economy will lead to an increase of consumption.」

出處：[Yale Energy History · Jevons, The Coal Question 1865](https://energyhistory.yale.edu/w-stanley-jevons-the-coal-question-1865/)、[Wikipedia · Jevons paradox](https://en.wikipedia.org/wiki/Jevons_paradox)．套到 AI 的討論見 [Northeastern · What is Jevons Paradox? And why it may — or may not — predict AI's future](https://news.northeastern.edu/2025/02/07/jevons-paradox-ai-future/)（標題本身就標注「可能也可能不」，口播不要講成定律）。

### §9.7 誠實邊界（口播不得越過）

1. **Keynes／Drucker／Cairncross 講錯了，不代表今天看好 AI 的人也會錯。** 這是類比不是證明；歷史類比只能當思路，不能當預測。
2. **織布機與提款機兩個案例都有期限**（1930 年代需求飽和、2010 年後行動銀行）。舉例時要把期限一起講，否則是選擇性引用。
3. **HBR 那篇沒讀到全文**，只可提結論方向，不得引數字。
4. **記憶體價格現在是漲的**，不可講成「壓下來」。
5. 本節全部是產業與經濟史觀點，**不構成任何個股或記憶體族群的買賣建議**；本集族群榜與追蹤名單的判定不因本節改變。
