# EP41 週三型 · 研究深度 hostile audit（2026-07-29）

審計者：Qwen（hostile QA，非背書）
cwd：`docs/self-media/podcast/`
方法：逐檔讀實物＋唯讀腳本重算（`/tmp/ep41-audit.mjs`，不碰 `tools/`、`ep41/`）＋實跑五支 gate（不信印出來的 PASS）。
**重要前提：審計期間檔案被改寫。** 2026-07-29 17:30 有 agent 改了 `tracking-universe.md` 的 `event_horizon` 欄並重蓋 hash，同時 `check-tracking-universe.mjs` 已被重寫成 typed-checkpoint 版。brief 第 2、3 節「股池 FAIL」「sector-board 舊檔」的部分前提在我讀完後已變動，本报告以**重讀後的現況**為準，並在每條標明。

---

## 判定

**本集研究可否寫稿：PARTIAL**

對帳單那半邊（9 檔報酬）與大盤廣度／法人方向**可以照實播**；族群榜那半邊**不能照原計畫播**——交付檔不存在、唯一 promoted 檔是上週舊窗、draft 母體 bug 未過 gate，且定調口徑漏了一條真實主線、未點名上櫃代表。

**可講滿（已逐檔／逐列驗過）：**
- 對帳單 9 檔累計＋本週報酬、2 紅 7 綠、最強緯創 +17.39／最弱宏捷科 −33.53、營邦 3693 −18.30% 結算退出。`verify-weekly-scorecard` 9/9、`json_csv_html_return_consistency` 9/9、`official_price_crosscheck` 9/9，我手算 9 檔累計／本週與除息還原方向全對。
- 大盤廣度用 `ordinary_share`（股票欄，非全證券）；三大法人恆等式 6 列全 OK（無 EP36 式 2 倍加總）；上櫃跌更深（櫃買 3 日 −11.49% vs 加權 −8.28%）。

**必須收斂：**
1. 「全面下殺、沒有輪動主軸」→ 改成「廣度極差、沒有成形領軍族群，但**個股有一條光學／光通信線在噴**（聯一光 +31.9%、先進光 +15.3%、東典光電 +10.3%），是散落個股不是族群輪動」。理由見 F6／Q4：strong 前 7 檔有 6 檔是光學股，全被 taxonomy 塞進 catch-all「其他」，領軍偵測器看不見。
2. 第一段**必須點名上櫃代表**（漲方：聯一光 3441／先進光 3362；跌方：慶騰 4534／光頡 3624／精材 3374），並講清「上櫃有一檔很強 ≠ 上櫃族群接棒；上櫃上漲家數只占 11%、整群仍弱」。理由見 F6／Q3：coverage 三條件全觸發，checklist:128 明定不點名只能 FAIL。
3. 族群榜圖卡（`EP41-本週族群榜-2026-07-29.jpg`）**目前無合法來源**，見 F1。在 sector-board 過 gate 並 promote 前，第一段只能用口播＋research 底稿，**不得 render 圖卡**（render 出來不是上週舊窗就是母體 bug 的 draft）。

**收斂後的第一段領軍句（production-guideline:96 四件套之一）：**
> 「本週沒有成形的領軍族群——加權三天跌 8.3%、櫃買跌 11.5%，上漲家數上市只占兩成、上櫃只占一成，是全面偏弱。但個股有一條光學線在漲：上櫃的聯一光 +31.9%、先進光 +15.3%，加上東典光電、新鉅科、揚明光，這是散落個股、不是族群輪動，續航要看有沒有第二個族群接得上——目前沒有。」

---

## Finding

| # | 嚴重度 | 檔:行 / JSON 路徑 | 問題 | 為什麼這會讓聽眾被騙 | 修法 |
|---|--------|-------------------|------|----------------------|------|
| F1 | **P0** | `ep41/deliverables.json` `artifacts.sector_board`；`ep41/sector-board.json:4-12`；`ep41/` 目錄 | manifest 宣告 `EP41-本週族群榜-2026-07-29.jpg`，但**該檔不存在**（glob `ep41/*族群榜*` 0 命中）。唯一叫 `sector-board.json` 的 promoted 檔 window 是 `baseline 2026-07-23 / session [2026-07-24] / as_of 2026-07-24 / fetched 2026-07-26`——**上週舊窗**；正确的 7/29 窗在 `sector-board.draft.json`，但 draft 未過 gate（見 F2） | 若有人拿 `sector-board.json` render 圖卡，會把 **7/24（崩盤前）的榜**當成本週播出去；7/28–7/29 加權跌 8%、櫃買跌 11% 完全不在那份資料裡。聽眾聽到的是「上週的市場」，且數字逐檔正確所以更難被發現（EP37 漏上櫃的同型事故：數字對 ≠ 全市場驗完） | sector-board 必須用 7/29 窗重掃、過 `check-sector-board.mjs`、promote 覆蓋 `sector-board.json` 後才 render 圖卡。在此之前第一段只走口播＋research，圖卡欄位標「未产出」，不得拿舊檔頂 |
| F2 | **P0** | `ep41/sector-board.draft.json:31-34`（`universe.twse.endpoint_count=1080`）vs `ep41/market-pack.json` `rows[date=2026-07-29,market=twse].breadth.universe_count=1081` | draft 上市母體 **1080**，官方廣度母體（MI_INDEX ordinary_share）7/28、7/29 都是 **1081**，差 1 檔。`codes_sha256` 與上週舊檔 `sector-board.json` 完全相同（`d796e904…`）→ 这是**系統性**少 1 檔，不是單次抖動。gate 已抓到（brief 第 2 節），draft 未修 | 「全市場領軍／TOP40」的宣稱建立在 1080 子集上，少了官方母體裡的 1 檔。在 777 檔下跌的盤裡這 1 檔大概率不影響領軍結論，但**宣稱的範圍（claim_scope=all_market_ordinary）與實際掃描範圍不符**，正是 EP39「把 tracking pool 講成全市場」的同型 scope 錯 | Codex 修 collector 的母體對齊（MI_INDEX 收盤行情表 1080 vs 廣度表 1081 的 1 檔差要查清是未匹配 master 還是新上市），過 gate 後 promote |
| F3 | **P1** | `ep41/market-pack.json` `source_evidence`：每個 `twse_index_<d>` 與 `twse_index_cross_<d>` 的 `raw_sha256` 相同（7/29 同為 `9ab413e9…`，tpex 同為 `1813b18e…`）；`tools/check-market-pack.mjs` `crosscheckOf`／硬衝突段 | 指數「交叉驗」的 primary（MI_INDEX 價格指數）與 cross（FMTQIK）**凍結 raw 是同一個 content-addressed blob**（同 sha → `loadRaw` 載同一檔）。`check-market-pack` 的指數硬衝突 `|cross.index_close − r.index_close| > 0.01` 因此**恆為 0、永遠不可能觸發**。gate 仍印「交叉驗全部成立」 | 这是一個**結構上不可能失敗**的假交叉驗：拿同一份資料比自己。EP36「來源 footer 標錯／指數口径錯」的風險等於沒被第二源守住。`index_cross` 標籤寫「TWSE FMTQIK」（報酬指數，量級應 ~10 萬），但凍結內容與 MI_INDEX 價格指數（40039）同 hash → 要嘛 FMTQIK 從沒獨立抓過，要嘛 freeze 時把差異抹掉。聽眾以為有雙源，實際是單源自比 | 交叉驗的兩源必須是**不同 endpoint 的獨立凍結 payload**（不同 sha）；若 cross 抓的是 FMTQIK 報酬指數，應比的是「同日的報酬指數 vs 價格指數」兩個不同數值序列（含口径宣告），不是比同一個 `index_close`。修 `collect-market-pack` 讓 index_cross 真正獨立 freeze |
| F4 | **P1** | `ep41/market-pack.json` `source_evidence`：6 列 `flow_primary` 全共用 **1 個** `raw_sha256`（`4062edaf…`）、6 列 `flow_cross` 全共用 1 個（`e4c95747…`）；對比 `index_primary` 有 6 個不同 hash | BFI82U（上市）與 insti/summary（上櫃）在 7/27、7/28、7/29 是**不同的每日檔案**，不可能同 hash。6 列共用 1 hash 代表 `freezeRaw` 沒 hash 到逐日 payload（hash 的是常數，例如 endpoint 字串或外框物件）。指數證據有 6 個 hash、法人證據只有 1 個 → 同一支 collector 兩套行為 | 法人資料的**完整性層形同虛設**：raw_sha256 本來是「驗的是當時那份」的 content-addressed 保證，現在三天三市場同 hash，代表它擋不住「日期拿錯／cache 回舊資料」。这次法人數字本身是對的（identity 全過，見 Q2），但**下次出錯時這層不會抓**。`check-market-pack` 的 flow_cross VWAP 比對也吃這個退化 hash | 查 `collect-market-pack` 對 flow 證據 `addEvidence(...)` 傳進 `freezeRaw` 的 payload 是不是常數；flow 凍結必須是逐日逐市場的原始回應（hash 應隨日期變），與 index 看齊 |
| F5 | **P1** | `docs/podcast/tracking-universe.md` frontmatter（`last_updated 2026-07-29T17:30`、`content_hash c97189bd`、`reviewed_roster_hash c97189bd`、`last_reviewed 2026-07-27`、`reviewed_by chenkuichen`）；`tools/check-tracking-universe.mjs` `reviewedHash !== contentHash` 段 | 17:30 有 agent **只改了 `event_horizon` 欄**（一次性事件→`2026-08-10`，成員 9 檔未變），卻把 `content_hash` 與 `reviewed_roster_hash` 一起重蓋成 `c97189bd`，`last_reviewed`／`reviewed_by` 都沒動。結果 `reviewed_roster_hash`（應代表「2026-07-27 檢視的名冊」）現在指向 **2026-07-29 才存在的內容**＝背dated 簽證。gate 的 `reviewedHash === contentHash` 檢查照單全收 → PASS。`reviewed_by` 是純字串無簽章（檔內自己承認，見該檔「⚠️ reviewed_by 目前是純字串、無簽章驗證」） | gate 從「假警報」（舊版，見 Q5）變成「綠，但只因 agent 自己蓋了章」。月度檢視的真偽**無法與『agent 改檔後機械重蓋 hash』區分**——这正是 brief Q5(c) 担心的「重算＝自簽」。聽眾聽到「股池經月度檢視」，實際這次 PASS 是 agent 自簽出來的 | (1) 把 `reviewed_roster_hash` 與 `content_hash` **解耦**：roster hash 只 hash 成員相關欄（代碼／名稱／status／下車訊號），`event_horizon` 改動不觸發它；gate 不再比 `reviewedHash === contentHash`。(2) 存一個 `reviewed_content_hash`（檢視當下的 content_hash），當 live content_hash 漂移且漂在成員欄才報「檢視後又改過」。(3) `reviewed_by` 錨到 repo 外不可偽造的回執（決策 D 的 ed25519／Notion page id／人類 commit SHA）。在此之前 gate 應加印「reviewed_by 無簽章，本 PASS 不代表人類已核准月度檢視」 |
| F6 | **P1** | `ep41/sector-board.draft.json` `board.strong_row_ids`（`3441,4976,6226,1526,3362,5904,3504`，全 `leader_topic_id=其他`）；`board.leader_topic_ids=[]`；coverage 觸發見 Q3 | (a) 上櫃 coverage 三條件**全觸發**（漲跌差 1.40pp／上櫃上漲占比 11.1%<40%／3 檔上櫃進全市場流動性後 10），但 draft 的 strong 只是「碰巧」含 3 檔上櫃，**沒有顯式標「上櫃代表」**，也沒有量化排除理由；(b) strong 前 7 檔**全被 taxonomy 塞進 catch-all「其他」**→ 領軍偵測器（`collect-sector-board.mjs` `if (catchAllSet.has(g)) continue`）**結構上看不到任何散落主線**。這 7 檔裡至少 4 檔是光學／鏡頭股（聯一光 3441、佳凌 4976、先進光 3362、揚明光 3504），光學線還延伸到全市場第 8 東典光電 6588、第 10 新鉅科 3630；但第 6 寶雅 5904 是零售、第 3 光鼎／第 4 日馳也非光學——**頂部不是一條乾淨主題，是光學＋零售＋雜項的散落個股**（光學分類由公司名／已知營業推斷，精確歸類應以公司資料複核；但「全落 catch-all→偵測器失明」這點是資料證明、不依賴分類） | (a) checklist:128／production-guideline:125 明定三條件任一觸發，draft 與卡**必須點名上櫃代表，否則只能 FAIL**；不點名＝違反 coverage LOCK。(b) 若口播照 brief 初步判斷 #3 講「沒有輪動主軸」，會把一條真實的個股光學線講成「沒有」，聽眾以為市場是無差別亂跌 | (a) draft／research 顯式列上櫃代表（漲：聯一光、先進光；跌：慶騰、光頡、精材）並標市場別；口播照 production-guideline:127 分清「個股逆勢 ≠ 族群接棒」。(b) 第一段定調如實講「散落個股、有一條光學線但不是族群輪動」；中長期把光學／光通信從 catch-all 升成正式 topic（taxonomy 覆蓋缺口），否則領軍偵測器對這條線永久失明 |
| F7 | **P2** | `tools/lib/card-qa-base.mjs:110`（`/^\([A-Za-z]{3}\)/`）、`:102-104`（`toLocaleDateString('en',{weekday:'short'})`）；`EPISODE-PLAYBOOK.md §8.1:572-574` | `check-card-qa` 的孤立日期探測器只認**半形括號＋英文三字母** `(Tue)`；卡片與整條 pipeline 用的是**全形中文** `（星期二）`，結構上永遠 match 不到 → 每集必然 5 項誤報（本次 2026-07-28／05-28／05-25／05-23／07-27）。且 `weekdayErrors`（:102-104）只驗英文格式，**寫錯的中文星期兩個 clause 都抓不到**（真盲點）。PLAYBOOK §8.1 已明文記这是誤報、workaround 以 `verify-weekly-scorecard` 的 `complete_date_weekday_labels` 為準 | 誤報本身不騙聽眾，但**每集固定紅 5 項會訓練操作者無腦忽略這支 gate**（gate 變裝飾品，正是這些 gate 自己 comment 裡最警惕的事）；更危險的是它把「中文星期正確性」這件該驗的事蓋在誤報底下——哪天有人把 `2026-07-28（星期二）` 打成 `（星期三）`，`check-card-qa` 不會抓（只有 `verify-weekly-scorecard` 另有驗） | `card-qa-base.mjs` 的 unpairedDates／weekdayErrors 改成同時認全形中文 `（星期X）`，並用 `toLocaleDateString('zh-Hant',{weekday:'long'})` 驗中文星期正確性；或直接在通用斷言層复用 `verify-weekly-scorecard` 的同一份星期判定，兩支 gate 同一個真相 |
| F8 | **P2** | `ep41/market-pack.json` `validation`（`overall:"PASS"`，但 `index_crosscheck/breadth_reconciliation/flow_identities/flow_crosscheck` 全是 `"pending-checker"`） | collector 在 pack 裡自報 `validation.overall="PASS"`，但 5 個維度裡 4 個是 `pending-checker`（只有 `date_coverage` 真驗過）。真正的 PASS 是 `check-market-pack` 另跑出來的，pack 欄位本身**沒被那 4 維驗過卻掛 PASS** | `overall:"PASS"` 與 4 個 `pending-checker` 並陳，是 brief 第 6 節警告的「印綠不代表跑過」的書面版：任何只讀 `validation.overall` 的下游／人會以為五維全驗。这次 `check-market-pack` 確實另跑且 PASS，但 pack 的誠實表述不足，且 F3／F4 顯示那個 PASS 的「交叉驗」維度本身有洞 | collector 落盤時 `validation.overall` 應寫 `pending-checker`（不是 PASS），把 PASS 留給 checker 寫；或把欄位改名 `self_report` 並強制下游只信 checker 輸出 |
| F9 | **P2** | `ep41/market-pack.json` `rows[date=2026-07-29,market=twse].breadth`（`universe_count 1081 = advancing 243 + declining 777 + unchanged 49 + no_comparison 10 + not_traded 2`） | 廣度母體 1081 把 `not_traded 2`（沒成交，無方向）與 `no_comparison 10`（新上市／復牌無昨收，無方向）也算進去。若口播拿 1081 當「下跌占比」分母：777/1081=**71.9%**；正確的分母應是 adv+dec+unch=1069：777/1069=**72.7%**，差 0.8pp。這 12 檔正是 F2 那條 1080/1081 母體 bug 的鄰居 | 0.8pp 不改變「超過七成下跌」的結論，但若稿裡寫精確百分比，用錯分母會報 71.9%（低估廣度惡化）。母體口徑不一致也會讓「本週」跨日聚合時 7/27 用 1080、7/28–29 用 1081，分母跳動 | 廣度占比口徑統一用 `advancing+declining+unchanged` 當分母，排除 not_traded／no_comparison；稿與卡若報百分比要標明分母。pack 可考慮直接存一個 `breadth_declining_share` 欄避免下游各算各的 |

---

## 我反駁 Claude（初步判斷）的地方

> brief §3 的四條初步判斷，我逐條給判定。以下四點是「反駁／修正」，每點附證據；同意的部分放在 Q1–Q5。

**反駁 1（針對 #3「沒有輪動主軸」）：「沒有領軍族群」為真，但「沒有輪動主軸」太強，會漏報唯一一條真實主線。**
- 證據：`sector-board.draft.json` `board.strong_row_ids` 前 7 檔（聯一光 3441 +31.88%／佳凌 4976 +22.2%／光鼎 6226 +19.95%／日馳 1526 +17.39%／先進光 3362 +15.28%／寶雅 5904 +10.6%／揚明光 3504 +10.47%）的 `leader_topic_id` **全是「其他」**。其中至少 4 檔是光學／鏡頭股（聯一光、佳凌、先進光、揚明光），光學線還延伸到全市場第 8 東典光電 6588（+10.31%）、第 10 新鉅科 3630（+8.8%）；但第 6 寶雅是零售、光鼎／日馳也非光學——所以頂部**不是一條乾淨主題，是散落個股**，這反而更支持「不是族群輪動」。
- 領軍偵測器（`collect-sector-board.mjs` `for [g,members] of byGroup` 段）`if (catchAllSet.has(g)) continue` **直接跳過 catch-all**，所以這條光學線在結構上不可能被當成領軍。我的腳本重算：所有非 catch-all topic 的 TOP40 命中數最高只到 **1**（金控 t40=1），零近失——「沒有 taxonomy 定義的領軍族群」是**真結論且很穩**；但「沒有輪動主軸」把一條散落在 catch-all 裡的真實主線講成不存在。正確講法：「沒有成形領軍族群，但個股有一條光學線」。

**反駁 2（針對 #4「上櫃 889 兩邊一致＝沒有漏抓問題」）：889 一致只證明『母體檔數對得上』，完全沒回答 §2.1 的 coverage 義務，而該義務這次是被觸發的。**
- 證據：`market-pack.json` tpex breadth `universe_count=889` 與 `sector-board.draft.json:2840` tpex `endpoint_count=889` 確實一致（這點 #4 對，沒有 EP37 式漏上櫃）。但 checklist:128／production-guideline:125 的三條件我重算**全觸發**：(1) 櫃買 vs 加權漲跌差 7/29 = 1.40pp（3 日 = 3.21pp）≥1pp；(2) 上櫃上漲占比 7/29 = 96/(96+733+38) = 11.1% < 40%；(3) 全市場流動性後 10 有 3 檔上櫃（友威科 3580／敘豐 3485／亞泰金屬 6727）。
- 所以「沒有漏抓問題」把『**母體完整**』偷換成『**coverage 義務已了**』。規則明定觸發就**必須點名上櫃代表，否則只能 FAIL**；draft 只是碰巧在 strong 裡放了 3 檔上櫃，沒有顯式標代表、沒有量化排除理由。這正是 EP37「footer 寫 TPEx 不算驗證」的同型陷阱。

**反駁 3（針對 #2「股池 FAIL 只影響新鮮度聲明」）：前提已過時——股池 gate 現在是 PASS，而且那個 PASS 是 agent 自簽；真正的問題不是新鮮度，是簽證不可信。**
- 證據：brief 寫 `check-tracking-universe.mjs` FAIL，但我實跑（2026-07-29）是 **PASS**。原因：17:30 有 agent 把 `tracking-universe.md` 的 `event_horizon` 全改成 `2026-08-10` 並重蓋 `content_hash`／`reviewed_roster_hash`（`d9d9b8b3`→`c97189bd`），`last_reviewed` 仍停在 2026-07-27、`reviewed_by` 仍是 `chenkuichen`（見 F5）。
- 所以 #2 的「FAIL」前提不成立；但替換上來的 PASS **不是乾淨的**——它是「agent 改檔＋機械重蓋 hash」的自簽，`reviewed_by` 無簽章驗證（檔內自承）。對帳單數字仍不受影響（`verify-weekly-scorecard` `pinned_universe == live_universe == 2026-07-27.002 (9/9)`、`live_drift_is_informational:false`，成員沒漂），这点 #2 的結論方向對；但「只是新鮮度聲明」低估了問題：問題是**月度檢視的真偽現在無法與自簽區分**。

**反駁 4（針對 #1「對帳單可以直接出貨」）：數字可播，但「直接」二字不成立——同一集的族群榜半邊沒建好，且股池 PASS 是自簽，整集不能照原計畫直接出。**
- 證據：對帳單卡本身我逐檔驗過是乾淨的（見 Q1，9/9）。但 (a) `deliverables.json` 宣告的 `sector_board` 圖卡不存在、promoted 檔是上週舊窗（F1）；(b) 股池 PASS 是自簽（F5）。所以「對帳單數字可出」＝PASS，「本集可直接出貨」＝PARTIAL。把兩者混在一起講會讓人以為整集 ready。

---

## Q1–Q5 逐題答覆

### Q1 · 對帳單卡（`EP41-每週對帳單-2026-07-28.html/.jpg`）

**逐檔對帳（非抽樣）：PASS。** 我把卡上 9 檔的 `data-cum`／`data-week` 逐一對到 `weekly-scorecard-2026-07-28-data.json` 的 `display_return_pct`，再對到 CSV，三處全合：

| 代碼 | 卡 累計 | 卡 本週 | data.json cum display | weekly display | CSV cum | CSV week | 對 |
|------|---------|---------|------------------------|----------------|---------|----------|----|
| 3231 緯創 | +17.39 | +13.71 | 17.39 | 13.71 | 17.39 | 13.71 | ✓ |
| 2376 技嘉 | −6.70 | −4.11 | -6.7 | -4.11 | -6.70 | -4.11 | ✓ |
| 8086 宏捷科 | −33.53 | −6.28 | -33.53 | -6.28 | -33.53 | -6.28 | ✓ |
| 6669 緯穎 | −2.51 | +6.30 | -2.51 | 6.3 | -2.51 | 6.30 | ✓ |
| 2356 英業達 | −11.88 | −2.16 | -11.88 | -2.16 | -11.88 | -2.16 | ✓ |
| 3037 欣興 | −24.90 | −7.39 | -24.9 | -7.39 | -24.90 | -7.39 | ✓ |
| 3711 日月光 | −6.25 | −12.48 | -6.25 | -12.48 | -6.25 | -12.48 | ✓ |
| 8046 南電 | +4.04 | −17.98 | 4.04 | -17.98 | 4.04 | -17.98 | ✓ |
| 3189 景碩 | −3.50 | −14.34 | -3.5 | -14.34 | -3.50 | -14.34 | ✓ |

- summary「累計 2 紅 7 綠」：累計紅＝8046(+4.04)、3231(+17.39)，餘 7 綠 ✓。「本週 2 紅 7 綠」：本週紅＝3231(+13.71)、6669(+6.30)，餘 7 綠 ✓。最強緯創 +17.39（累計最大）／最弱宏捷科 −33.53（累計最小）✓。
- 營邦 3693：卡 `data-exited-code=3693 data-final-return=-18.30`、「2026-07-27（星期一）結算」、「事件都過了，EPS 沒回來」，與 data.json `exited_this_week[0]`（`final_return_pct:-18.3`、`settled_on_label:"2026-07-27（星期一）"`、`removal_summary`）全合 ✓。卡上標「不混入 active 9 檔分母」✓。

**報酬 basis（§2.2.1 全部除權息還原）：PASS，無 raw／adj 混用。** 卡 header 標「除權息還原」。data.json 裡**累計**欄凡有股利者皆 `return_basis:"total_return_adjusted"`、`adjustment_method:"cash_addback_total_return"`；**本週**欄全是 `raw_no_action`——這是對的，因為 9 檔的除息日（3037 7/06、3711 7/03、8046 6/25、3189 7/02、3231 7/08、6669 6/22、2356 7/15）**全在 7/21 本週窗開始之前**，7/21→7/28 窗內無公司行動，所以本週 raw＝adjusted，不是偷用 raw。我手算還原方向全對（除息還原使累計虧損變淺／獲利變深）：3037 raw −25.10→adj −24.90（+2 元）、3231 raw +13.71→adj +17.39（+5.5 元）、6669 raw −5.09→adj −2.51（+144.39 元）、2356 raw −14.78→adj −11.88（+2 元）。2376、8086 無股利，cum 與 weekly 皆 raw，published==debug_raw ✓。

**成員／檔數現讀 tracking-universe（§6 現讀不複述）：PASS。** data.json `universe.count=9`、`codes` 9 個、`exited_count=1`；`verify-weekly-scorecard` `pinned_universe:"2026-07-27.002 (9/9)"`、`live_universe:"2026-07-27.002 (9)"`、`live_drift_is_informational:false` → 讀的就是現行名冊、無漂。卡 legend 寫「active 9 檔」，**沒有「十檔」字樣**（全文 grep 無）。3693 退出有正確呈現（`exited_this_week` −18.30%）。

**footer 來源誠實（§2.2.2）：PASS，無掛空源。** 卡 footer「FinMind TaiwanStockPrice＋TaiwanStockDividendResult｜TWSE／TPEx 官方抽核」全部能在 data.json `sources` 與逐檔 `source_trace` 指到：FinMind Price ✓、FinMind Dividend ✓、TWSE MI_INDEX（8 檔 crosscheck）✓、TPEx dailyQuotes（8086 唯一上櫃，crosscheck market=TPEX）✓。反向檢查：footer 沒掛任何 `source_trace` 裡不存在的源。`t187ap45_L`（股利金額官方抽核）有參與計算但未在 footer 顯列——它是 TWSE 官方源，被「TWSE 官方抽核」概括，不算假背書。

**`check-card-qa` 日期 FAIL 是不是 §8.1 誤報：是，獨立證實。** 三重證據：(1) 卡上每個日期都配了中文星期（`2026-07-28（星期二）`、`2026-05-25（星期一）`、`2026-05-23（星期六）`、`2026-05-28（星期四）`、`2026-07-27（星期一）`），我讀 HTML 直接看到；(2) `verify-weekly-scorecard` 對同 5 日回 `complete_date_weekday_labels:"5 PASS"`——第二支 gate 打臉第一支；(3) 探測器源碼 `card-qa-base.mjs:110` 是 `/^\([A-Za-z]{3}\)/`，只認半形英文 `(Tue)`，對全形中文 `（星期二）` 結構性失明，且它自報「星期戳 0 個」正好證明沒認到任何中文星期。我又手算星期：2026-07-29 是週三 → 07-28 星期二 ✓、07-27 星期一 ✓、05-23 星期六 ✓（差 67 日，67 mod 7=4，週三減 4 日=週六）、05-25 星期一 ✓、05-28 星期四 ✓，**中文星期全部正確**。PLAYBOOK §8.1:572-574 也明文記这 5 項「全是誤報」。**附帶真盲點（F7）**：`weekdayErrors`（:102-104）只驗英文格式，所以「寫錯的中文星期」兩 clause 都抓不到。

### Q2 · market-pack 數字

- **漲跌家數口径：PASS。** `breadth.scope` 兩市皆 `ordinary_share`（股票欄），五桶加總精確等於 `universe_count`（7/29 twse 243+777+49+10+2=1081 ✓、tpex 96+733+38+0+22=889 ✓）。**不是**全證券欄（EP36 的 5,597 含權證/ETF 那種錯）。`turnover_scope` 是 `all_twse_securities`，但那是「成交額」口径（含 ETF/債券無妨），與廣度口径分開，沒混。
- **三大法人恆等式：PASS，無 2 倍加總。** 我逐列重算 `外資(foreign_ex_dealer)+投信(investment_trust)+自營自行(dealer_proprietary)+自營避險(dealer_hedge)` vs `three_major_total`，6 列（3 日×2 市）的 net／buy／sell **全 OK**。7/29 twse：外資 −222.5 億＋投信 +90.9 億＋自營自行 −10.2 億＋自營避險 −175.8 億 = −317.6 億 = `three_major_total.net` ✓；buy/sell 總和也對（無 EP36「外資淨額算成精準 2 倍」）。`foreign_dealer` 全 0 且獨立於 `foreign_ex_dealer`，沒被重複加進合計（`check-market-pack.mjs` 的 `allMembers` 也只取這四個，排除 foreign_dealer）。
- **加權指數是不是 FMTQIK：值用對了，但交叉驗是假的。** `index_id:"TAIEX"`、`index_basis:"price_index"`、7/29 `index_close=40039.18`——這是 MI_INDEX **價格指數**的點位（量級 ~4 萬，正確；聽眾手機看到的就是這個）。**沒有**誤用 FMTQIK 報酬指數（報酬指數量級 ~10 萬+，40039 顯然不是）。所以「用對序列」這點 PASS。但 `index_cross` 標籤寫「TWSE FMTQIK」，其 `raw_sha256` 與 primary「MI_INDEX 價格指數」**完全相同**（7/29 同為 `9ab413e9…`）→ 見 F3：所謂 FMTQIK 交叉驗是同一份 blob 自比，零獨立性；若 cross 真是 FMTQIK，數值應差一大截、hash 必不同。結論：值對，但守住「別拿錯序列」的那道交叉驗是裝飾品。
- **7/29 twse 母體 12 檔（not_traded 2 + no_comparison 10）進廣度分母合不合理：不合理，建議排除（F9）。** 這 12 檔沒有方向（沒成交／無昨收），不該進「漲跌占比」分母。用 1081：下跌 777/1081=71.9%；用 adv+dec+unch=1069：777/1069=72.7%，差 0.8pp。不影響「七成下跌」定性，但精確百分比要用 1069 並標分母。它也是 F2 那條 1080/1081 母體差 1 的鄰居——母體口径在 7/27（1080）與 7/28–29（1081）之間跳過一次，跨日聚合要當心。

### Q3 · 上櫃 coverage（每週重算，不照抄上集）

三條件我用 market-pack + sector-board draft **全部重算，三條全觸發**：

1. **櫃買 vs 加權漲跌差 ≥1pp？觸發。** 單日 7/29：櫃買 −5.16%（−18.18/352.42）vs 加權 −3.76%（−1564.18/41603.36）→ 差 **1.40pp**。7/28 差 2.14pp。3 日累計（7/24 基期，由 7/27 close−change 反推）：櫃買 −11.49% vs 加權 −8.28% → 差 **3.21pp**。上櫃跌更深。
2. **上櫃上漲占比 >60% 或 <40%？觸發。** 7/29 tpex advancing 96 / (96+733+38) = **11.1% < 40%**（7/28 只 6.0%）。
3. **上櫃股進全市場流動性 Top/Bottom 10？觸發。** 流動性 Top10 全上市（台積電 1466 億…鴻海 199 億），上櫃 0 檔；但 **Bottom10（過門檻者）有 3 檔上櫃**：友威科 3580、敘豐 3485、亞泰金屬 6727。

→ 依 checklist:128／production-guideline:125，**draft 與族群榜卡都必須點名上櫃代表，否則只能 FAIL**。

**該點名哪幾檔（具體）：**
- **漲方上櫃代表**：聯一光 3441（+31.88%，全市場第 1，47.2 億）、先進光 3362（+15.28%，全市場第 5，39.2 億）、寶雅 5904（+10.6%，第 6）、東典光電 6588（+10.31%，第 8）。前兩檔就是光學雙雄，與 Q4 那條光學主線重疊。
- **跌方上櫃代表**：慶騰 4534（−26.96%，weak_row 之一）、光頡 3624（−26.18%）、精材 3374（−23.42%，30.9 億——跌深但有量，值得點）。
- **判讀口徑（production-guideline:127 必分清）**：上櫃整體上漲家數只占 11%、櫃買跌比加權深 → 正確講法是「**上櫃有個股逆勢（光學雙雄），整群仍弱**」，**不得**講成「上櫃族群接棒」。

draft 現況：`board.strong_row_ids` 有 3 檔上櫃（3441、3362、5904）、`weak_row_ids` 有 1 檔（4534），所以「碰巧」有放，但**沒顯式標上櫃代表、沒量化排除理由**，不符 LOCK 的「點名」要求（見 F6）。

### Q4 · 「領軍 0 個」是真結論還是門檻假象

**門檻怎麼算（`collect-sector-board.mjs`）：** 先取「過流動性門檻（成交 ≥5000 萬）且可算報酬」的檔，按 `published_return_pct` 降冪排成全市場 rank。對每個**非 catch-all** topic：`el`=該 topic 過門檻成員；若 `el.length<3` 淘汰（必要）；再算 `t40`=el 中 rank≤40 的數、`t20`=rank≤20 的數；**`t40≥3 且 t20≥2` 才算領軍**（充分）。`leader_topic_ids=[]` 即無。

**放寬到次一級門檻，最接近的是誰、差多少：沒有近失。** 我的腳本逐 topic 重算（非 catch-all，按 t40 降冪）：

| topic | 過門檻 | TOP40 | TOP20 | 領軍? |
|-------|--------|-------|-------|-------|
| 金控 | 6 | **1** | 0 | 否 |
| 傳產景氣 | 6 | 0 | 0 | 否 |
| 記憶體 | 5 | 0 | 0 | 否 |
| AI伺服器組裝 | 4 | 0 | 0 | 否 |
| 封測 | 4 | 0 | 0 | 否 |
| 食品內需/CCL/工控/電信/ABF載板/矽晶圓 | 3 | 0 | 0 | 否 |

最高的金控也只 `t40=1`（需 3），**沒有任何 topic 接近 `t40≥3`**；「t40≥3 但 t20<2」與「t20≥2 但 t40<3」兩類近失都是 0。所以「領軍 0 個」是**真結論、很穩**，不是門檻卡在刀口上的假象。原因：本週漲幅前段全被 catch-all「其他」的散落個股佔走（strong 前 7 檔全 topic=其他），沒有任何「主題」在 TOP40 裡聚到 3 檔。

**資料撐不撐得住「沒有主軸的全面下殺」：撐得住「沒有領軍族群」，撐不住「沒有輪動主軸」（PARTIAL，見反駁 1／F6）。** 廣度數據撐得住「全面偏弱」（twse 下跌 72.7%、tpex 88.9%；加權 3 日 −8.28%、櫃買 −11.49%）。但 strong 前 7 檔全落 catch-all「其他」，其中至少 4 檔是光學／鏡頭股（聯一光、佳凌、先進光、揚明光），光學線還延伸到第 8 東典光電、第 10 新鉅科——这是一條**真實存在但散落的個股線**，只因 taxonomy 把它們塞進 catch-all 而領軍偵測器永久失明（頂部還混了寶雅零售等非光學股，所以是散落、不是乾淨主題）。若第一段講「沒有輪動主軸」，會把這條線講成沒有。正確定調：「沒有成形領軍族群（廣度差、個股散落），但有一條光學／光通信個股線在漲——是散落個股不是族群輪動，續航要看有沒有第二個族群接得上，目前沒有。」

### Q5 · 十檔股池 event horizon（反駁用戶提案）

**先更新現況（brief 前提已變）：** `check-tracking-universe.mjs` 已被重寫成用戶主張的 typed-checkpoint 版，`tracking-universe.md` 的 `event_horizon` 欄也已全改成 `2026-08-10`。gate 現在 **PASS**（不再是 brief 說的 FAIL）。新 gate 邏輯：逐列讀 roster 表的 `event_horizon`；不是 `YYYY-MM-DD`（一次性事件字串、`n/a` 都算）→ FAIL；是日期但已過期 → 報「該重看」（FAIL）；是日期但 >45 天後 → 報「推到很遠＝關 gate」（FAIL）。

**用戶的 schema 診斷我同意，且新 gate 已實現——但用戶問的三個反駁點，我逐一給判定：**

**(a) 改成滾動檢查點日期，舊版那條「檔內日期全過期」斷言會不會「塞一個未來日期就恆綠＝假誠實」？**
- 對**舊版**斷言（`bodyOnly` 掃全文所有日期，`past.length===dates.length` 才報）：**會，而且比恆綠更糟。** 舊版是「全文只要有一個未來日期就綠」——變更紀錄、候選表、退場表隨處有日期，塞一個就永遠綠，且它印的是「我檢查過了」的假訊號。實測：舊版在 2026-07-29 對一份 2 天前才真正月度檢視過的檔照樣 FAIL（因為 body 最新日期 2026-07-27 < as-of），卻對「塞了未來日期」的髒檔會綠——**該紅不紅、該綠不綠**，正是「比沒有 gate 更危險」。
- 對**新版**（已實作）：這個具體的洞**大致堵住了**——它不再掃全文日期，而是逐檔讀 typed `event_horizon`、拒絕 `n/a` 與一次性事件字串、且用 `MAX_HORIZON_DAYS=45` 擋「推到很遠」。所以「隨便塞一個未來日期就恆綠」在新版不成立（塞 >45 天會 FAIL，塞非日期會 FAIL）。**用戶擔心的恆綠，在新版被 45 天上限＋typed 讀法擋掉。** 這點我不照抄用戶的恐懼——新 gate 比恐懼中好。

**(b) 那條斷言怎麼改才有牙？（新版已給出答案，我補兩點）**
- 新版已做對的：typed per-stock 讀法＋具名報到期（修好舊版「報紅也說不出哪一檔」）＋45 天上限＋「到期＝該重看≠該下車，判定吃右邊下車訊號欄」（與用戶設計一致）。
- 我補的牙：(1) `cells[7]` 是**位置式**解析，依赖欄位順序 exactly `#|代碼|名稱|來源|label|估值|status|event_horizon|…`；有人調欄序會靜默讀錯欄。雖非日期→FAIL 是 fail-closed（安全），但建議改成對表頭定位 `event_horizon` 欄索引再取值。(2) 45 天上限對「每月營收（次月 10 日）」節奏合理（檢查點約每月 +30~40 天），但應把 45 與營收節奏**顯式綁定**：理想是 gate 自己用 `scripts/lib/revenue-checkpoint.mjs` 算出「下一個營收檢查點」並斷言 `event_horizon` 等於它（±容差），而不是只驗「是某個 ≤45 天的未來日」——否則 8/10 填成 8/25 也過，檢查點與營收脫鉤。

**(c) 只改 event_horizon（成員沒變），content_hash／reviewed_roster_hash 該不該重算？重算＝agent 自簽，這關怎麼過？**
- **這正是現在 live 發生的事，而且它過得不乾淨（F5）。** 17:30 那次只改 `event_horizon`，卻把 `content_hash` 與 `reviewed_roster_hash` 一起重蓋（`d9d9b8b3`→`c97189bd`），`last_reviewed`（2026-07-27）、`reviewed_by`（chenkuichen）都沒動。
- 我的判定，分兩層：
  - `content_hash` **該重算**——它是「整檔內容」的完整性 hash，內容變了 hash 就該變，這是機械誠實，不是簽證，沒問題。
  - `reviewed_roster_hash` **不該跟著變**——它語意上是「被檢視過的『名單』」的 hash，成員（代碼／名稱／status／下車訊號）沒變，roster hash 就不該變。問題出在 gate 的 `reviewedHash !== contentHash` 檢查**把兩個不同 scope 的 hash 當成必須相等**，於是任何非成員欄（event_horizon）一動，就逼著 `reviewed_roster_hash` 重蓋成 `content_hash`，等於強迫一次「假重新檢視」。
  - **自簽怎麼過才不是自欺：** ① 把兩 hash 解耦——`reviewed_roster_hash` 只 hash 成員欄，gate 不再比 `reviewedHash === contentHash`，改比「roster-only 重算」。② 另存 `reviewed_content_hash`（檢視當下的整檔 hash）；當 live `content_hash` 漂移且漂在**成員欄**才報「檢視後名單又改過」，漂在 event_horizon 這種元資料不觸發重新檢視。③ 真正的月度檢視必須錨到 agent **改檔改不出來**的外部回執——`reviewed_by` 現在是純字串無簽章（檔內自承「agent 可自簽，只證明有人填了，不證明用戶批准」），修法在 `docs/decisions/2026-07-27-podcast-asset-architecture.md` 決策 D（ed25519 keychain／人類 commit SHA／Notion page id，gate 去 repo 外驗）。④ 在那之前，gate 應加印一行「`reviewed_by` 無簽章，本 PASS 不代表人類已核准月度檢視」，把自簽這件事**顯式揭露**而不是藏在綠燈後面。
- 一句話：用戶的 schema 修法（滾動檢查點）是對的、已落地、且堵住了 (a) 的恆綠；但 (c) 的自簽洞**沒被這次修法碰到**，而 17:30 那次 PASS 恰好就是踩在這個洞上——所以「股池 gate 綠了」不等於「月度檢視真的發生過」。

---

## 備註（非 finding，供寫稿）

- 對帳單 `data.json` 的逐檔 `event_horizon` 欄仍是舊語意（3231「2026-06-01 NVIDIA keynote」、6669「2026-06-01 keynote」、2356「2026-06-01 keynote + Q2 法說」、餘 `n/a`），因為它 2026-07-28 17:52 生成，早於 2026-07-29 17:30 的 event_horizon 改版。**卡面不顯示 event_horizon**，所以不影響播出；但下次重產 scorecard 會讀到新版（全 2026-08-10）。
- `market-pack.json` 的 3 個交易日是 7/27–7/29（週三段大盤用），與對帳單窗 7/21–7/28 是**不同窗**；與 sector-board draft 的 7/24→7/29 單日窗也不同。寫稿時「本週」三字要對齊到各自視窗，不要混。
- 我沒改任何 `tools/` 或 `ep41/` 資料檔；分析腳本在 `/tmp/ep41-audit.mjs`（唯讀）；未 commit／未 push。

---

## R2（2026-07-29 晚）

審計者：Qwen（hostile QA，非背書）。方法：讀 Codex `research.md`／canonical JSON／`market-fetch.mjs`／`check-sector-board.mjs`／`check-tracking-universe.mjs`／`sync-tracking-universe.mjs` 原文；實跑 `run-negative-fixtures.mjs` 與 `shasum`；**對官方源 live 重抓**（TWSE FMTQIK／BFI82U、TPEx highlight）逐數對帳。本輪 brief 只宣稱修 F1／F2／F5／F6，故 F3／F4／F7／F8 我**沒有**收到新證據、也**沒有**重跑驗收，下面如實標「未驗」，不替它們背書。

### R2 判定

**本集研究可否寫稿：PARTIAL**

- **可講滿（已對官方源 live 驗過）**：加權／櫃買子窗報酬與兩端收盤、7/29 單日跌點與成交額、漲跌家數與方向占比（分母已改用 adv+dec+unch）、匯率微升、外資大台未平倉存量、族群榜三個頭（已過 gate、卡綁 canonical sha）。
- **必須收斂**：
  1. **法人金額**——方向對、量級已漂。7/29 上市**投信** research 寫 +90.94 億，**官方 BFI82U 已於同日修訂為 +57.06 億**（差 33.88 億，詳 N1）。播出前**必須重凍結整張法人表**（7/27–7/29 兩市），否則會上嘴的「投信獨買九十億」「法人合計賣超 239 億」是官方已改掉的初值。收斂講法：投信仍是唯一淨買方（+57 億）、法人仍合計賣超，但**不報精確舊值**，或標「官方當日初值、盤後有修訂」。
  2. **歸因**——「擁擠 AI 部位去槓桿」**沒有融資餘額／當沖證據**，要降級；且韓股 −6.01% 重於台股 −3.76%，台股**不是震央**，應改成「亞洲科技股同步降風險，台股高估值 AI 名被波及」（詳 N2）。
  3. **族群榜口徑**——三個頭是**官方產業大類**聚集，不是三條乾淨細題材；光電大類內部混 LED＋鏡頭＋照明，通信網路薄（TOP20 僅 2）且異質，建材靠鼎固-KY 單檔（詳逐條回 Codex §6）。

收斂後仍可寫稿，故 PARTIAL 非 FAIL。

### R1 findings 現況

| # | R2 狀態 | 證據 |
|---|---------|------|
| F1（P0 卡不存在／promoted 舊窗） | **已關** | `EP41-本週族群榜-2026-07-29.html/.jpg` 已存在；`shasum ep41/sector-board.json` = `9033b6ec…` **與卡 `data-source-sha256` 及 `<meta sector-board-sha256>` 完全一致**（卡確實綁 7/29 canonical，非舊窗）；`sector-board.json:5-12` `window.as_of=2026-07-29`、`fetched_at=2026-07-29 17:58`；`grep pipeline_dryrun ep41/*.json` **0 命中**。卡面 7 強 3 弱逐格對 `fullmarket-weekly-returns.json` TOP40/BOTTOM **全合**（3441 +31.9←31.881804、4976 +22.2、6226 +19.9、1526 +17.4、3362 +15.3、5904 +10.6、3504 +10.5；弱 8039 −26.9／6531 −26.9／4534 −27.0）。 |
| F2（P0 母體 1080 vs 1081） | **已關** | `sector-board.json` `universe.twse.endpoint_count=1081` == market-pack 7/29 廣度 1081；`scan_contract.ordinary_master_fallback_codes=["7689"]`。根因 7689 大鵬科CLMX 2026-07-28 新上市、master 出表仍 7/27，證據鏈（newlisting／MI_INDEX 兩日成交／t187ap03_L 落後）成立。fallback（`market-fetch.mjs` `loadOfficialCompanyMaster`）guard 收得緊：`^[1-9]\d{3}$` 四碼＋`listing_date<=asOf`＋`!master.has`＋**`candidateSet`（MI_INDEX 股票桶）白名單**——權證／ETF／特別股不進 MI_INDEX「股票」candidate set，**補不進來**，回答 brief 的「會不會放進不該放的」：不會。`node tools/run-negative-fixtures.mjs` 實跑 **30 通過／0 失敗／0 待建**（#28 同日母體差 1 檔、#3 池內 10 檔冒充全市場、#30 有產業碼塞 catch-all 全擋）。 |
| F3（P1 指數交叉驗同 hash 假交叉） | **未驗** | 本輪 brief 未宣稱已修，我未重讀 `market-pack.json` 比 `index_primary`／`index_cross` 的 sha。**不背書**。 |
| F4（P1 法人 6 列共用 1 hash） | **未驗，但 N1 直接相關** | 未重跑。附帶：N1 發現官方同日修訂投信——content-addressed raw **有**盡到「凍結當時快照」的責（見下），但若 freeze 不是逐日逐市場（F4 原訴），這類修訂就更難被下游察覺。建議與 F3 一起驗。 |
| F5（P1 背dated 簽證） | **大部分已關** | `sync-tracking-universe.mjs:163-176` `computeContentHash` **已只 hash 7 個成員欄**（code/name/source/primary_label/valuation_method/status/joined_date），`event_horizon` 排除——這正是 R1 建議(1)「roster hash 只 hash 成員欄」，**結構上修好**了「改 event_horizon 逼 reviewed_roster_hash 重蓋」的自簽鏈。gate（`check-tracking-universe.mjs:142-143`）加印「reviewed_by 無簽章，本 PASS 不代表人類核准」✓。**殘餘**：`exit_signals`（下車訊號）**也在 hash 外**，改它 content_hash 不變、drift 偵測看不見（詳 N3/reviewed_content_hash 答覆）。 |
| F6（P1 taxonomy 盲區／「散落個股」定調） | **已關，且我 R1 定調被推翻——concede** | 新 precedence「人工細題材→官方產業 fallback→catch-all」；`sector-board.json:6506-6515` `leader_topic_ids=[industry:14,industry:27,industry:26]`、`leader_topic_labels=[建材營造,通信網路,光電]`、`claims` 寫「三個頭」parity 對、`strong_row_ids`／`weak_row_ids` 與卡一致。我 R1「領軍 0 個＝散落個股光學線」是**舊 taxonomy 把 97% 塞 catch-all 的假象**，Codex 修法成立（詳逐條回 §6）。 |
| F7（P2 card-qa 全形中文星期誤報） | **未關**（brief 未處理） | 未重驗；R1 判定仍成立。 |
| F8（P2 pack `validation.overall=PASS` 但 4 維 pending） | **未關**（brief 未處理） | 未重驗；R1 判定仍成立。 |
| F9（P2 廣度分母含 not_traded/no_comparison） | **已關** | `research.md §3.1` 方向占比改用 adv+dec+unch：上市 243/(243+777+49)=22.73%、777/1069=72.68%；上櫃 96/867=11.07%、733/867=84.54%——我重算全對，**分母正確**。 |

### 逐條回 Codex（research.md §1–§8）

**§2 差異股根因——AGREE，完全收下。** 7689 大鵬科CLMX 2026-07-28 新上市、MI_INDEX 已進股票桶、t187ap03_L 出表落後一天，證據鏈（含 raw sha）完整；fallback guard 收緊（見 F2）。我 R1 若把真因歸成「checker 太嚴」是錯的——`not_traded`／`no_comparison` 仍是 endpoint 母體成員，「能否算報酬」是下一層 `return_eligible`，single_day 必須 exact equality。negative fixture #28 實跑擋得住「只差 1 檔」，證明放寬成 `<=` 會漏這次真錯。**這條 Codex 對、我讓。**

**§3 市場數字——指數/廣度/匯率/期貨 PASS（live 驗），法人 FAIL-on-投信（官方修訂）。**
- 加權 43,654.84→40,039.18：live FMTQIK 7/24 row `43,654.84`、7/29 row `40,039.18 / -1,564.18 / 成交 1,149,185,294,964` **逐欄命中**；子窗 −8.282381% 重算對。baseline = 2026-07-24 收盤**確認**，與 EP40 稿「收四萬三千六百五十五」交叉合。
- 櫃買 334.24 / −18.18：live TPEx highlight `334.24 / -18.18` 命中；子窗 −11.490083%（baseline 377.63）重算對。
- 廣度分母：已用 adv+dec+unch（見 F9），PASS。
- 匯率 32.38→32.37 微升、外資大台 −76,260→−82,785（+6,525 口**未平倉存量**）：research §3.3/§3.4 口徑正確，「不是當日交易淨額 −525 口」的自檢成立。
- **法人：投信對不上（N1 主發現）。** research §3.2 內部恆等式全過（外資+投信+自營=合計，無 EP36 式 2 倍），且**忠於它凍結的 raw**——但官方已修訂，故金額 stale。这不是 Codex 算錯，是官方同日改版，**但結果一樣：照稿播會報官方已撤銷的數**。

**§4 歸因——FOMC 時序反證 AGREE；「去槓桿」與「台股擁擠」要收斂（N2）。** Fed 聲明台北 7/30 02:00、台股早收 12.5 小時，「不能說 Fed 決議後下殺」完全成立，我同意。但「擁擠 AI 部位去槓桿」缺融資／當沖證據，且韓股跌更深→台股非震央（詳 N2）。

**§6 taxonomy／三個頭——CONCEDE 我的「散落」被推翻，但誠實邊界要守住。** 舊版只人工歸 46/1970、餘塞 catch-all，「領軍 0 個」是分類器失明不是市場結論——Codex 診斷正確，我 R1「沒有成形族群、只有散落個股光學線」在**大類層級**錯了。重跑後光電 TOP40 8／TOP20 7、通信網路 3-4／2、建材營造 3／2，機械上三個頭都過 `necessary_ge3 ∩ top40ge3_top20ge2`，gate 實跑 PASS。**但**：
- 「光電領軍」**誠實，前提是講成『官方光電大類』**。industry:26 把聯一光（LED）＋佳凌／先進光／揚明光／中揚光／新鉅科（光學鏡頭）＋光鼎（LED 照明）混在一起，**不能升格成『光學鏡頭族群領軍』**（那要公司業務證據）。research §6 末段已自設這條邊界（「不能直接改名」），我認可。
- **通信網路最弱**：TOP20 僅 2（東典光電 #14、友訊 #17），且東典（光被動）／友訊（D-Link 老牌網通）／永道-KY（連接器）**異質，無共同催化**；康全電訊 #22 也算通信網路，故 TOP40 實為 4（research §6 表寫 3，少算 1，是小疵，不影響過門檻）。口播要 hedge「三檔進前 40 但彼此題材不同」。
- **建材營造是防禦／單檔訊號**：鼎固-KY 單檔 +23.49%（#3）貢獻過半，愛山林 #19、櫻花建 #35；崩盤週建材領軍更像「資金躲進資產股」，不是成長領軍。鼎固-KY 是 KY 股、+23.5% 高度 idiosyncratic，要標單檔風險。
- 結論：三個頭**可播**，卡面「領軍主題：建材營造、通信網路、光電」是誠實的**大類**框架；口播**必須**補一句「這是官方產業大類的聚集，不是三條各別證實的細題材」。

**§8 來源索引——solid。** 官方源逐條列、raw sha 落 `data/raw/`、新聞雙源（中央社＋公視）、限制段明講「歸因不是交易資料能單獨證明的單一因果」。認可。

### N1 數字重驗結果（對官方源 live）

| 數字 | research | 官方 live 重驗 | 判定 |
|------|----------|----------------|------|
| 加權 7/24 收盤 | 43,654.84 | FMTQIK `43,654.84` | ✓ |
| 加權 7/29 收盤／跌點 | 40,039.18 / −1,564.18 | FMTQIK `40,039.18 / -1,564.18` | ✓ |
| 加權子窗 | −8.282381% | 重算 −3615.66/43654.84 = −8.2824% | ✓ |
| 上市 7/29 成交額 | 1,149,185,294,964 | FMTQIK 同值 | ✓ |
| 櫃買 7/29 收盤／跌點 | 334.24 / −18.18 | TPEx highlight `334.24 / -18.18` | ✓ |
| 櫃買子窗 | −11.490083% | 重算（baseline 377.63）對 | ✓ |
| 方向占比 22.73%/72.68%（上市）、11.07%/84.54%（上櫃） | 分母 adv+dec+unch | 243/1069、777/1069、96/867、733/867 重算全對 | ✓（F9 已修） |
| 上市 7/29 外資 | −222.5186 億 | BFI82U `−22,251,858,551` | ✓ |
| 上市 7/29 自營 | −185.9901 億 | 自行 −10.23＋避險 −175.76 = −185.99 | ✓ |
| **上市 7/29 投信** | **+90.9386 億** | **BFI82U live `+5,705,652,231` = +57.06 億** | **✗ 官方已修訂（−33.88 億）** |
| **上市 7/29 三大法人合計** | **−317.5701 億** | **BFI82U live 合計 `−35,145,220,751` = −351.45 億** | **✗ 隨投信漂** |
| 兩市 7/29 合計 −239.3102、子窗累計 投信 +99.2103 / 合計 −1,438.2004 | 內部加法對 | 累計**含**被修訂的 7/29 投信，故同步 stale | ⚠ 方向對、量級待重凍 |
| 外資大台未平倉 −76,260→−82,785（+6,525 口） | 存量 | research §3.3 自檢「非當日淨額 −525 口」成立 | ✓ |
| 匯率 32.38→32.37 微升 | 牌告中價 | 口徑正確；「不能說台幣一路貶值驅動」成立 | ✓ |

**主發現（P1）：投信官方同日修訂。** research 凍結的 raw `data/raw/f3f96b8b….json` 投信確為 `+9,093,862,951`（+90.94 億）、合計 `−31,757,010,031`——**research 沒算錯、沒轉錄錯，它忠實凍結了當時官方快照**。但同一支 BFI82U **live 現在**投信買/賣 = 23,571,309,411 / 17,865,657,180（+57.06 億），外資淨額 `−22,251,858,551` **兩邊完全相同**、自營避險差額也相同，**唯獨投信賣方從 135.3 億上修到 178.7 億**（+43 億），把投信淨買壓到 +57 億。這是 TWSE 同日把盤後定價／鉅額計入造成的修訂（BFI82U 註腳明載含盤後定價、鉅額）。**後果**：方向不變（投信仍唯一淨買、法人仍合計賣超），但「投信獨買九十億」「法人合計賣超 239 億」是官方已改掉的初值；子窗累計投信 +99.21 也含這筆，需一并重凍。**修法**：錄製前重跑 collector 重凍 7/27–7/29 兩市 BFI82U/insti-summary 並重算累計，或口播改報方向＋標「官方當日初值、盤後有修訂」，不報精確舊值。

### N2 歸因反證

1. **韓股排序支持「亞洲同步」、但反對「台股擁擠為震央」。** 費半前夜 −4%、日股 −1.75%、**韓股 −6.01%**、台股 7/29 −3.76%。韓股跌得比台股**重**——若主因是「台股自己的擁擠 AI 部位去槓桿」，台股該跌最深；實際是韓國（三星／SK 海力士，AI/半導體更集中）跌最重。這**支持** Codex 的「亞洲科技股先降風險」，但**削弱**它「台股高估值與擁擠 AI 部位被『集中』去槓桿」的強調：台股是**參與者不是震央**。建議改成「亞洲科技股同步降風險，台股高估值 AI 名被波及，跌得比韓股淺、比日股深」。
2. **7/28 已是崩盤第一天，歸因不能只看 7/29。** 7/28 加權 −4.66%（931 跌／55 跌停）；我 live 抓 BFI82U 7/28 上市**外資單日賣超 −874.85 億**（`−87,484,625,299`）、上市法人合計 −1,176 億——這是極端單日外資賣壓，且發生在 FOMC 之前、中國 DUV 消息（7/28）當天。所以這是**兩天（7/28–7/29）事件**，research §4 以 7/29 為中心、對 7/28 著墨少，口播應把「連續兩天、外資 7/28 單日倒近九百億」放進敘事，否則聽眾以為是 7/29 單一 shock。7/28 與 7/29 的驅動**大致同源**（亞洲科技降風險＋FOMC 會前＋DUV 次要），但 7/28 外資賣壓遠重於 7/29，代表「降風險」的主動砍倉集中在 7/28。
3. **「去槓桿」無證據，要降級。** 「擁擠部位去槓桿」的硬證據是**融資餘額下降／當沖占比／權值股跌幅集中度**。research.md 三者皆無，只有法人賣超＋期貨淨空——那支持「法人降風險」，**不等於**「槓桿部位被強制去化」。建議收斂成有資料撐的講法：「外資現貨兩天賣超逾千億、大台淨空增 6,525 口，法人明確降風險」，把「去槓桿」拿掉或標「沒有融資數據佐證、是解讀不是事實」。

### N3 稿的規則答覆

**(1) 窗口說法（可重複使用，禁「本週／完整本週／這禮拜」）：**
> 「從七月二十四號禮拜五收盤，到七月二十九號禮拜三收盤，三個交易日。」
縮寫標記用「這三天（週三子窗）」或「7/24 收盤到 7/29 收盤」。`fullmarket-weekly-returns.json` `window.complete_week=false`、`label="2026-07-24(Fri) close -> 2026-07-29(Wed) close"`，照這個講就不會把 3 日子窗講成完整週。

**(2) 「十檔」殘留 grep：**
- `ep40/draft.md`：**0 命中**（EP40 是週五型、用「本週」正確，且已不寫十檔）。
- `ep39/`：draft.md:37,41,43 與逐字稿大量「十檔」——但 EP39（7/22）在 3693 營邦 7/27 退出**之前**，當時確實 10 檔，屬歷史正確，不是 bug。
- **真正的漂回風險在規範檔，不在舊稿**：全 podcast 目錄「十檔/10檔」177 命中，且**規範本身仍寫死十檔**——`voice-profile-奎叔.md:69`「②10檔追蹤深度」、`ep-planning-checklist.md:76`「10 檔追蹤股池深度追蹤」、`production-guideline.md:147`「10 檔追蹤清單不是持股績效」、`card-format-system.md:27/64/70` 多處。`tracking-universe.md` 表頭已改「9 檔」，但上游規範還說「十檔」——**任何 agent 讀規範都會自動漂回「十檔」**。答覆：會漂，而且因為規範寫死，幾乎必然漂。建議把規範裡的「十檔」統一改成「追蹤名單（檔數現讀 tracking-universe）」，否則 EP41 稿與卡要靠人眼逐字擋。EP41 稿與卡**禁寫十檔**，現行正確口徑是「九檔」。

**(3) frozen calls 中場更新（週三禁 formal_reveal，per `ep-planning-checklist.md:16d`）：**
先更正 brief 一個事實：那 **7 筆往前凍結的 call 在 `ep40/forecast-contracts.json`**（緯創 EP40-3231／緯穎 6669／鴻海 2317＝q2 高位續強；環球晶 6488／中美晶 5483＝q3 流出續弱；華南金 2880／第一金 2892＝q4 背離不當佈局；窗 2026-07-27→07-31、`reveal_episode=EP42`）。`ep40/frozen-calls.json` 只有 2 筆（緯創/緯穎）是舊的子集檔，**不是完整母體**。合規中場更新句（可報新事實、不計分、不下命中失準、明說週五型再開獎）：
> 「上禮拜五凍結的七條——做『續強』的緯創、緯穎、鴻海，做『流出續弱』的環球晶、中美晶，還有當『背離不當佈局』看的華南金、第一金——觀察窗是七月二十七到三十一號，今天才走到第三天。這三天大盤跌了百分之八點三，正好把方向相反的兩邊 call 一起丟進去驗；誰中誰失要等窗走完，禮拜五型集 EP42 再正式開獎計分，今天只報事實、不下結論。」
（報了窗進度＋大盤事實＋方向相反結構，皆非計分；明示 EP42 週五型開獎。符合 16d。）

**(4) 日月光 3711「名單主攻 vs 自己做空」矛盾——判準與講法：**
- **判準**：追蹤名單 ≠ 持股（`production-guideline.md:147`、`ep-planning-checklist.md:81` 週二鐵則），「主攻」是 2026-05-23 定的**中長線追蹤論述**（聰明錢先進場排隊＋龍頭 PER），不是買進建議、也不是現況持倉訊號；第三段的空方售權證是**崩盤週的戰術性短打**。兩者是**不同層級**，不講清楚會像自相矛盾、講清楚就不欺騙。關鍵橋接：日月光在名單裡的**下車訊號是「外資連 5D 賣／封測產能利用率 <80%」**，而 EP40 稿已記「日月光這禮拜四五外資投信雙賣」、對帳單本週 −12.48%——**下車訊號正在被驗**，所以你的空方其實與追蹤端的警戒**同方向**，不是跟「主攻」矛盾。
- **第二段（追蹤名單）講法**：「日月光在名單裡還掛主攻，那是五月底定的中長線論述；但它的外資連賣下車訊號這週正在被驗，本週跌了百分之十二點五——主攻是追蹤論述，不代表我看好它短線。」
- **第三段（持倉）橋接句**：「我手上日月光的空方權證，跟名單那個主攻不衝突——名單是追蹤不是持股、論述是五月底的；我這是崩盤週的短線空方，而且名單裡日月光的下車訊號這週正在亮，我的空方跟追蹤端的警戒是同一邊。」

**(5) §1.5「只買未賣一句帶過」vs 第一次做空＋崩盤週——規則與內容衝突的判定：**
- 規則的 WHY（`production-guideline.md:192`）：聽眾愛聽獲利與實戰、不要持倉流水帳；更深層是**未實現獲利會消失**，把 +40% 未賣出當戰績報，會（a）聽起來像炫耀崩盤、（b）暗示「你該跟做空」、（c）反彈就回吐。+40% **未實現、未賣出**，正是規則要謹慎的那種。
- **判定：規則贏「長度」，內容贏「一句為什麼特別」。** 不做完整「理由→結果→規則」展開（那是留給**已賣出**部位），但第一次做空＋崩盤週有真實內容價值，准許 ~3 句精簡處理：先報事實（第一次做空、合晶/南亞/南亞科/日月光四檔售權證、+40% 未實現未賣出），再報誠實框（崩盤週第一次做空、未實現、反彈就回吐），**不給 +40% 英雄地位、不构成建議**。
- 合規講法：「第三段持倉，這禮拜我第一次買做空的權證——合晶、南亞、南亞科、日月光的售權證，目前帳上各約正四十趴，但沒賣、未實現，崩盤週的空單反彈起來回吐很快，這數字聽個就好、不是叫你跟著做空。會特別講，是因為做空我是頭一遭，不是要報戰績。」

### 我反駁的地方（對 prior-round／brief 框架，至少 2 點）

**反駁 1（對 brief「F5 這樣算不算真的解掉」）：大致解掉，但不是全解——`exit_signals` 是 hash 外的新盲點。**
brief 把 F5 框成「event_horizon 排除＋重錨＋加印警告」是否解掉背dated 簽證。證據（`sync-tracking-universe.mjs:163-176`）顯示 `computeContentHash` 只 hash 7 欄，**`exit_signals`（下車訊號）與 `event_horizon` 一樣不在內**。所以：改 event_horizon 不再弄髒 hash（原洞已堵，我同意），但**改一檔的下車訊號，content_hash 不變、`reviewed_roster_hash` 仍等於 content_hash、gate 照樣 PASS**——而「檢視名單」本该包含「這檔的下車條件改了沒」。這是 R1 沒點到、這次修法也沒碰到的殘餘。因此「reviewed_content_hash 非做不可嗎」我的答覆是：**這次可以不做**（成員欄 drift 已靠 reviewed_roster_hash≠content_hash 守住、gate 也印了無簽章警告），**但要把 `exit_signals` 加進 hash**，否則「下車訊號被偷改」永遠是隱形的。一句話：F5 從「假警報＋自簽」進步到「成員欄誠實、元資料透明」，但 exit_signals 這格還漏。

**反駁 2（對 brief「EP40 凍結的 7 筆 frozen calls」所在檔）：7 筆是真的，但不在 `frozen-calls.json`，在 `forecast-contracts.json`。**
brief 與我初查都先看 `ep40/frozen-calls.json`，那裡只有 2 筆（緯創/緯穎，舊子集）。完整的 7 筆往前凍結契約在 `ep40/forecast-contracts.json`（schema forecast-contracts-v2、parent=published-calls.json），含鴻海 2317／環球晶 6488／中美晶 5483／華南金 2880／第一金 2892，窗 7/27–7/31、reveal EP42。若中場更新照 `frozen-calls.json` 只報 2 條，會**漏報 5 條已公開凍結的 call**——正是 EP40 稿第二段「卡上有、口播沒唸到照樣開」那條紀律要避免的母體殘缺。所以 7 筆母體要以 `forecast-contracts.json` 為準，`frozen-calls.json` 應視為待廢棄的舊檔。

**反駁 3（對任何「法人數字已逐項驗完」的框架）：內部恆等式全過 ≠ 數字可播——官方同日修訂了投信。**
R1 與 brief 都把法人當「identity 全過、可照實播」。我對官方源 live 重抓發現 7/29 上市投信從凍結的 +90.94 億被 TWSE 修訂為 +57.06 億（外資淨額兩邊完全相同，純投信賣方上修 43 億）。research 沒算錯（它忠於凍結 raw），但**照稿播會報官方已撤銷的初值**。這正是資料誠實鐵律第 3 條「新數據與已知事實矛盾→預設我查錯了，停下重驗」的實戰版：identity 綠不代表 source 還是那個 source。錄製前必須重凍法人表。
