target_episode=ep47 ／ air_date=2026-08-21(五) ／ slot_type=wed ／ previous_published_episode=ep45
§-1 驗算輸出：Ledger **尾列**=EP45（`grep -n '^| EP' ep-planning-checklist.md | tail -1`）→ 尾列＋1=EP46；EP46 已錄未發布、未 append Ledger，主持人 2026-08-19 裁定「錄完先擱著，直接跳 EP47」，故本集號 47 走 exception（registry `episodes.ep47.exception` 五欄齊）。集型：EP46 frozen calls `reveal_episode=EP48`、觀察窗 2026-08-17→2026-08-21，8/21 當日收盤後才有窗末資料 → 本集不可能開獎 → `slot_type=wed`；`node tools/run-slot.mjs --episode auto --status` 印 `RUN-SLOT ep47 slot=wed`。星期由 `date -j -f %Y-%m-%d 2026-08-21 +%A` 算得 Friday，禁心算。

# EP47 rundown · 週三型（內容）排在週五時段

## 工作歸屬（§-1(d)）

**本集所有工作項一律 `midweek_update`。週三型禁 `formal_reveal`**：不得對 EP46 八檔逐條判定命中／失準、不得計分、不得結清 call、不得出正式開獎卡、不得寫 `review/error-ledger.jsonl`。可報新事實，但要明說「週五型集再正式開獎」。事實更正不受此限。

## 資料窗（§7.2 · 三窗各自標 as-of）

T 日（錄音日＝air_date）＝ 2026-08-21(五)。

| 窗 | 用在哪 | 本集值 |
|---|---|---|
| 交易週窗 | 族群榜、全市場週漲幅、任何「本週」口播 | 2026-08-14(五) 收盤 → 2026-08-21(五) 收盤。§7.2 定義為「上週五 → **本集錄製日**收盤」；本集 T 日落在週五，此窗與完整交易週重合，可標「本週」。子窗（如「8/19 結算後」）必寫明日期範圍，禁標成「本週」 |
| 對帳單窗 | 每週對帳單 | 週二 → 週二，由 `collect-weekly-scorecard` 自動接前一份釘住的 `window.end`，**不手填**（§0.5 紀律 2） |
| 開獎窗 | 不適用 | EP46 八檔的 `evaluation_window` 屬 EP48 |

⚠ `window.completeness` 必須是 `full`；`partial` 卡面與 verify 都不會警告，人要自己看 JSON（§0.5 紀律 3）。

## 時間軸（§7.1 · T=2026-08-21）

| 時點 | 動作 | 卡在誰 |
|---|---|---|
| T−1 = 8/20(四) 21:00 | Preflight 全過、manifest 落地、brief 派出 | Claude |
| T−1 = 8/20(四) 22:30 | 對帳單 collect/gen/verify | Codex |
| **T = 8/21(五) 15:01** | launchd `com.jiucai.podcast.postclose` 自動觸發 → `run-slot` 跑 producer 線 | 機器 |
| T 16:00 | research.md 資料節齊、depth audit PASS/PARTIAL | Codex＋Qwen |
| T 17:00 | 稿定版（rundown→draft→title 全過 lint） | Claude |
| T 18:30 | 卡 render＋QA＋receipt＋簽核 | Codex＋奎叔 |
| T 20:30 | `check-all` 全綠、handoff-gate 全表貼出 | 三方 |
| T 21:00 | 錄音／上架 → `bind-recording` → §3 Ledger append | Codex→Claude |

- ⚠ 15:00 是硬地板（`collect-market-pack.mjs` code 硬擋）；未到 15:00 只能 `--provisional`，provisional 不進 canonical。
- ⚠ 稿的實質 deadline 是**錄音前**；錄完只准改圖卡論述與標題。
- ⚠ `SCRIPT-LEN` 是硬上限：全稿對著錄音長度表（23–31 分鐘）算，用主持人最近三集「逐字稿有效字數 ÷ 真實秒數」中位數估時。

## 第一段 · 大盤週報（約 6 分鐘 · midweek_update）

### 必放清單（voice §12A 逐項打勾）

- ☐ 大盤一個畫面（指數，「到今天收盤為準」）
- ☐ 本週最強族群＋個股**週**漲幅當證據（**全市場掃描，不只追蹤名單**）
- ☐ **族群榜四件套**（production-guideline §族群榜口播輸出格式 LOCK · 缺一退稿）：
  1. 領軍一句（＝圖卡大標）「本週領軍，是 X 跟 Y」；有領跌側補「被砍的是 Z」
  2. 最強個股點名 5–7 檔（股名＋族群 tag＋週漲幅，法人數字標幾日口徑）＋壓力側 2–4 檔
  3. 族群收斂每個一句，含「能講多滿」等級（講滿／保守／一檔獨撐不升格／熄火一句帶過）
  4. 一個字定調（守／等／缺／攻）＋一句白話為什麼＋「續航看 N 件事」列 3–4 個可驗證條件
- ☐ 一句反差 thesis（表面看 X、盤面演 Y）＋一句定錨順口溜
- ☐ 主流／權值退配角、誰坐板凳
- ☐ 籌碼口徑講清楚（法人未出＝用最新已公布＋標來源）
- ☐ **法人金額＝累計口徑**（上集收盤→本集收盤合計），漲跌家數用總結句＋最多點名一天，指數用週漲跌 %，**全部禁逐日唸**
- ☐ 鋪下一段

### 本集天然主線：EP46 稿尾「我自己盯四件事」逐條交代（voice §12B 補坑紀律）

| # | 事件 | 排定時間 | EP46 說要看什麼 | 結果 | 狀態 |
|---|---|---|---|---|---|
| 1 | 台指期結算＋奇鋐 3017 除息 | 2026-08-19(三) | 中午到收盤亂甩先看結算換月；奇鋐有缺口先還原除息，機械價差沒排掉不急著叫賣壓 | __待補__ | ☐ |
| 2 | Analog Devices 財報／法說 | 8/19 19:00／22:00（台北） | 工業、車用、資料中心、電源需求 | __待補__ | ☐ |
| 3 | FOMC 7 月會議紀要 | 8/20(四) 02:00（台北） | 利率路徑有沒有變；不拿鷹派／鴿派標題替台股寫答案 | __待補__ | ☐ |
| 4 | 台灣 7 月外銷訂單 | 8/20(四)（經濟部僅確認日期） | 資通訊、電子產品、機械接單有沒有延續 | __待補__ | ☐ |

⚠ 奇鋐除息 → 報酬一律 `published_return_pct`＝除權息還原總報酬（§2.2.1），**raw 不上稿、不上卡、不進排名**。除息事件要掃窗內每個交易日，不是只看兩端。
⚠ 美股／ADI 走 `python3 tools/fetch-us-market.py --start --end --expect --symbols`，禁手算 epoch（§數據日期防呆 gate）。

### EP46 未結的第一段線索（可續講，不得重講）

- 外資上市買 2,061 億 vs 上櫃賣 302 億的兩市分裂 → 本週有沒有收斂
- 電子零組件／電腦週邊／半導體／其他電子四類，8/14(五) 多數股票往下 → EP46 明說「帶到下禮拜，看這四類還有沒有更多股票跟上」
- EP46 自己認的錯：「看到風險」跟「價格會不會跌」被講成同一件事 → 本集若再談風險，要維持拆兩句的紀律

### 四個止血／續航條件（禁用「尺」當量詞 · voice §8）

匯率（台幣是否連兩天回 32 以下）／外資現貨（賣超是否收斂或翻買）／外資期貨（大台淨空是否連續收斂）／市場內部（上漲家數是否過半、櫃買是否不再弱於加權）。

### §2.1 五問表（研究必須逐列有證據，空欄＝FAIL）

| 問題 | 最低證據 | 狀態 |
|---|---|---|
| 大盤漲／跌勢原因 | 加權、櫃買、漲跌家數、外資現貨、外資期貨、匯率 | ☐ |
| 為何是這些族群榜 | 代表股個股榜＋類股漲跌＋法人方向；先股票名再收斂族群 | ☐ |
| 後續有沒有力道 | 每族群至少一個驗證點 | ☐ |
| 哪些不能講太滿 | 法人或成分股不一致者標 PARTIAL | ☐ |
| 有沒有漏掉上櫃 | `twse_ordinary_count`／`tpex_ordinary_count` 皆 >0＋兩市場廣度＋上櫃強弱代表 | ☐ |

### 雙市場 coverage LOCK（缺一＝BLOCK）

1. TWSE 上市普通股＋TPEx 上櫃四碼普通股同窗掃描，research 明列兩邊可比價檔數
2. TPEx 回傳確認 `stat=ok`、日期正確、四碼普通股數 >0（raw 上萬筆含 ETF／權證，列數大不是無效證據）
3. 同期列加權／櫃買漲跌＋兩市場廣度
4. 兩市場各自流動性過濾後強弱股，上市接 T86、上櫃接 TPEx `insti/dailyTrade`
5. 若櫃買與加權差 ≥1pp、上櫃上漲占比 >60% 或 <40%、或上櫃股進全市場流動性 Top／Bottom 10 → 卡與口播至少點名一檔上櫃代表；完全不放要在 research 量化說明，且 footer 不得掛 TPEx 假背書

⚠ 「領軍／最強／排行」類斷言的資料底必須是兩市四碼普通股**全市場**週漲幅掃描（TWSE MI_INDEX＋TPEx dailyQuotes），不能只拿追蹤名單相對比較。research 必附 TOP N 名冊＋族群歸類。掃描腳本樣板已從 `.tmp/` 消失（§8.10），本集重寫的腳本與名冊一律落檔在 `ep47/` 供反查。

### 族群榜紅線

- 禁池子框架：不得出現「不在我們池子裡」「名單外」這種以追蹤名單為座標的敘事（卡標題同罪）
- 禁對榜上族群預告「禮拜五再看它」
- 順序先代表股再收斂族群；禁只寫「生技、金融、零組件」大類股答案
- 每條線至少 3 檔代表股撐住；證據不足講「金融接量，生技接題材」

## 第二段 · 追蹤名單深度＋專題（約 20 分鐘 · midweek_update）

追蹤名單 **9 檔**（現讀 `docs/podcast/tracking-universe.md`，`check-tracking-universe` 已 PASS，roster 9 檔；**稿與卡一律講「追蹤名單」，禁寫「十檔」**）：
3037 欣興／3711 日月光投控／8046 南電／3189 景碩／3231 緯創／6669 緯穎／2356 英業達／2376 技嘉／8086 宏捷科

### 格式鐵則

- ☐ **禁兩個開場交代段**：「這份名單是什麼」「對帳單算到哪一天」不得獨立成段。兩項揭露仍是硬要求，作法＝**折進第一次引到數字的地方一句帶過**，講完不再重複
- ☐ 段首**直接回答第一段丟出的問題**
- ☐ 不算平均報酬、不暗示每檔都有買；有實際交易者標 `已下車`／`持倉`／`權證已出清`
- ☐ 時間不夠挑 2–3 檔講深，不逐檔流水帳
- ☐ 績效題敘事順序（§9.1）：先給完整分母與正報酬家數與領先者，負報酬同組完整揭露但不平分封面權重；單週波動與累積績效分開標；只能寫「累積報酬為正／負」，禁「我賺了」「持股績效」「勝率」
- ☐ 若講到「漲過了還能不能買」（§9.2 VAL gate）：每檔用**自己的**估值方法（獲利穩看 P/E、營收先跑看 P/S、P/B 要連 ROE 與資本結構），禁整份名單共用一個本益比；低倍數要做財報品質檢查

### 稿件結構 gate（§1.5）

STR-01 問答鏈骨架／STR-02 段首命題句／STR-03 數字後接 verdict／STR-04 整集 callback — 交稿 brief 逐項填 `PASS/REVISE ＋ 稿內行號證據`。

### 防重講（§3 Ledger 前兩集）

- **EP45（上個週三型）已講**：追蹤名單中期回顧（五月底十家、六正四負、緯創 +31.44% 最好、宏捷科 −30.86% 最差、技嘉含息 +3.42%）、九家七月營收全年增但股價五漲四跌、三集瑞-KY／臺慶科 TLVR 高功率電感與估值門檻反推、送測≠認證≠訂單、群聯認購權證持倉補揭露與流動性揭露 → **不得重講**
- **EP46 已講**：EP44 八檔開獎、目標價專題（三批不同的人／獲利 vs 倍數拆解／報告新鮮度／利害關係揭露／54% 方向判對率與 24.8% 平均絕對定價誤差／國巨與台積電兩案）、下週四件事 → **不得重講**，只能一句更新
- 主比喻近親檢查：voice §8 禁用表最新到 EP42「洗三溫暖」（EP39 判無主比喻）。本集主比喻選定後寫進 rundown，**錄完才回寫** voice §8（提前寫會讓本集自己的稿被 lint 判成舊比喻）

### 專題候選（資料回來後三方定案 · 禁預設結論）

- ☐ **A：EP46 第三段留白的持倉交易明細補講**。EP46 明說「日期、張數、成本、損益跟交易理由，這一集都留白」＝對聽眾掛帳；本集是最近的還帳點。那筆是宏捷科 8086 現股換英業達 2356 現股，而英業達就在追蹤名單、status=Radar、警語寫著「毛利率 5.1%／營益率 1.8% 是死穴，Q2 法說 confirm 才追」——名單警語與自己的買進動作正面對撞。EP45 也已記錄英業達七月營收年增 65.73% 但毛利率從 5.08% 降到 4.23%。符合 §15 第 9 條「身分轉變敘事」與 §15 第 8 條「實際操作時點＝可信度錨」
- ☐ B：載板／先進封裝三檔（3037 欣興／8046 南電／3189 景碩）在 8/19 結算週的分化
- ☐ C：族群榜掃出來後浮現的市場級題目

## 第三段 · 持倉概況＋本週動作（約 3–4 分鐘 · midweek_update）

- ☐ 群聯 8299 認購權證（EP46 說又加碼；EP45 已揭露 48 張、均價約 0.78、履約價 2779.7 價外、到期 2027-01-04）→ 本週變化
- ☐ 日月光投控 3711 認售權證已全數賣出 → **有賣出就要多描繪**：理由→結果→規則哪裡起作用
- ☐ 宏捷科 8086 現股 → 英業達 2356 現股換股（EP46 留白的日期／張數／成本／損益／理由，本集補）
- ☐ 只買未賣的一句帶過
- ☐ `DISCLOSURE-NOT-TRADE`：持倉揭露是「本週是否**持有**」的函數，不是「是否交易」；獨立成固定段落
- ☐ 數字無機器來源，向奎叔要（§7.3 四步），落成 research 持倉節並寫明口徑；draft 只引該節，**禁做「若不停損會如何」的反事實推算**
- ☐ `check-holdings-signoff` 綁段內容指紋

## 短影音（§short-video-tagging · 錄完才挑）

- 一集 3–4 支，**從實際錄音挑段**，不另寫腳本、不補錄
- 一般片成品 60–90 秒（牆鐘算，不是 dur 加總）；超短版要寫 `ultrashort: true`（20–59.99s）
- `hook_cue` 落在窗起點後 8 秒內（machine gate）；0–3 秒主角到場是人工目標，不升成 BLOCK
- 每支 ≥2 層證據；紅線：買進個股清單／forward-looking／已漲 >20% 配漲幅當主角／placeholder
- **週三型沒有開獎素材**，出現開獎型 clip 判 FAIL
- 寧缺勿濫，沒有合格素材就誠實記「本集無」

## 交付物（六件 · §5.1）

| 角色 | 檔 | 誰產 | 前置 |
|---|---|---|---|
| W3 research | `ep47/research.md` | Codex 主辦／Qwen depth audit／Claude 定節序 | market-pack＋sector-board 皆 canonical、`check-tracking-universe` PASS ✅ |
| W4 rundown | `ep47/rundown.md`（本檔） | Claude | research 已編號 |
| W1 draft | `ep47/draft.md` | Claude 起稿／Qwen hostile 讀稿／Codex 數字對帳 | research 定版 |
| W2 title | `ep47/title-and-description.md` | Claude 起稿／GLM-5.2 候選／Qwen 語感／Codex 對數字 | draft 定版。描述 4–6 行是鉤子不是摘要，逐條數字放檔尾 lint-ignore 區塊 |
| W5 對帳單 | `ep47/EP47-每週對帳單-2026-08-20.jpg` | Codex render／Qwen 複核／奎叔簽核 | `check-tracking-universe` PASS ✅ |
| W6 族群榜 | `ep47/EP47-本週族群榜-2026-08-21.jpg` | Codex／Qwen hostile／Claude 裁定族群收斂與一字定調 | market-pack canonical |

支撐產物：`deliverables.json` ✅／`market-pack.json`／`sector-board.json`／`return-basis.config.json`／`card-render-receipt.json`／`visual-signoff.json`／`recording-binding.json`／`card-qa.config.json`（缺席會靜默降級，§0 ③）／`audience-brief.json`（待填）

## 指令序列（§0.5 · 照打不類推）

⚠ **PLAYBOOK §8.6 已過時**：它寫 `collect-market-pack`／`collect-sector-board` 吃純數字 `--episode 42`，實測 2026-08-19 拒收——`tools/lib/slot-params.mjs:18` 拋「集號要寫成 ep<N>（例如 ep42），收到「47」」。兩支都吃 `ep<N>`。依 PLAYBOOK 紀律「規範與 code 打架時以 code 為準」，§8.6 待回寫。

```bash
EP=ep47
node tools/run-slot.mjs --episode ep47 --dry-run --week 2026-08-21 --baseline 2026-08-14 --end 2026-08-21
node tools/run-slot.mjs --episode ep47           --week 2026-08-21 --baseline 2026-08-14 --end 2026-08-21
node tools/ep-deliverables.check-all.mjs $EP --slot wed
```

## 避雷（`voice-feedback --brief` top-3）

1. **自我表態句**：❌「空格就讓它空，不硬湊」→ 空格本身已證明沒硬湊，講出來變宣告
2. **顏色當名詞**：❌「指數的紅是投信扛的」→ ✅「指數會漲是投信撐的」
3. **§13.5F 解釋性導語**：❌「前一頁是籌碼事實，這頁是我怎麼看它們」→ 版面結構要自明

其他固定紅線：禁破折號／免責只在收尾一次／個股全名（台積電不縮「台積」）／禁「尺」當條列量詞／禁大陸用語與自造壓縮詞／講自己的判斷用「我」不用「我們」／不替聽眾讀心。

## 待補（資料齊之前不得寫稿）

1. T 日 15:01 後三條 data lane 轉 canonical（或確認 launchd timer 真的有觸發，不是假設）
2. `research.md` ＋ Qwen `research-depth-audit-2026-08-21.md`（明寫能不能寫稿，禁「大致可以」）
3. `audience-brief.json` 填完並 `--phase brief` PASS（PASS 前不得開始公開文案）
4. `return-basis.config.json`、`card-qa.config.json` 建檔
5. 四件事結果查證（禁憑記憶填日期與數字）
