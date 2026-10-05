# 韭菜之聲 Podcast 圖卡格式系統（cover 規範 + 每週節奏 + 預測命中 loop + 生成 pipeline）

> ⚠️ **local-only · 不進 git / 不上 VM**（用戶 2026-06-20）。本檔是 podcast **內容規劃**，已 gitignore、不放進專案決策日誌（避免污染專案進度）。用專案能力（FinMind / tracking-universe / render）產出，內容留本機。入口：`docs/self-media/podcast/INDEX.md`。

> **本檔權威範圍**：圖卡的**系列 role lock、視覺系統（色票／字級／版型）、圖卡 pipeline 與 release gate**。
>
> 不在本檔的（去那邊查，不要在這裡複製一份）：
> - 受眾證據、entry state、內容任務、跨載體 Tone & Manner → [`audience-and-tone.md`](./audience-and-tone.md)
> - 逐句口吻、人稱、禁語、AI 文案病 → [`voice-profile-奎叔.md`](./voice-profile-奎叔.md)
> - 短影音選段、長度、鉤子、證據與 gate → [`short-video-tagging.md`](./short-video-tagging.md)
>
> 衝突時：使用者當輪裁決 > 既有系列 role lock（§4.1 等）> `audience-and-tone.md` 的視覺 Tone & Manner > 本檔其餘建議。**已明文 LOCK 的排版（如 §4.1 卡④ 四象限）不因通用視覺原則被推翻**；真要改要獨立提案交主持人裁決，不得夾在其他修訂裡。

- 日期：2026-06-20
- 狀態：內容規劃（多輪收斂 + 奎叔拍板 3 項）· **非專案 decision**
- 來源：用戶從 EP28/29/30 歸納固定格式，要求制定封面規範與每週節奏
- 多輪提案彙整：`.tmp/podcast-format-system/proposals.md`
- **統整入口**：`docs/self-media/podcast/INDEX.md`（內容製作、圖卡、各集成品的單一地圖）

---

## 檔案放置鐵律（2026-07-14 立 · 用戶「ep37 在哪、一張圖到底放哪」· 別再散落）

**單集產出物一律放該集 `ep<N>/`，檔名 `EP<N>-<類型>-YYYY-MM-DD.<ext>`。禁止為單集另開散落目錄。EP40 起另固定一個 machine-readable 入口：`ep<N>/deliverables.json`。**

- 單集產出＝對帳單、開獎卡、下週族群風向卡、逐字稿、rundown、frozen-calls.json、gen 腳本、data csv… → 全進 `ep<N>/`。
  - 例：`ep37/EP37-每週對帳單-2026-07-14.jpg`（不是 `weekly-scorecard-2026-07-14/`）。
- **檔名可演進，角色不可消失**：EP40 起 `deliverables.json` 用角色指到實檔；週五預設 `core4` 固定角色為 `cover`／`reveal`／`matrix`／`ranking`。角色固定四個，不得靠多塞一個 key 靜默加頁。範本見 `tools/ep-deliverables.{fri,wed}.template.json`。
- `card-qa.config.json` 要逐卡斷言時，用 `scopes.<deliverable-role>` 綁上述角色；checker 由 manifest 的實檔路徑找 companion HTML。`scopes` 模式下，任何 HTML 對不到角色都直接 FAIL。沒有 `scopes` 的 EP42 等舊 config 維持整集共用，但 console 必須明印 legacy，不得假裝已逐卡。
- **不進 `ep<N>/` 的只有兩類**：① 跨集基建 `tools/`、`review/`；② 跨集**教學系列**（`估值三把尺/`、`匯率與台股/`、`投信買盤/` 這種一主題多集共用的教材，維持主題命名）。
- 歷史殘留 `weekly-scorecard-2026-06-23/` 是舊散落（此鐵律前），不追改；**新的一律照上面**。

**集號 ↔ 星期 ↔ 內容（別再把兩件事搞混）**：

| 集號 | 星期 | 主軸 | 該集 `ep<N>/` 放什麼 |
|---|---|---|---|
| **奇數**（EP33/35/**37**/39） | 週三 | 追蹤池深度＋**每週對帳單** | `EP<N>-每週對帳單-*.jpg`、gen、csv、逐字稿；EP41 起加 `deliverables.json` |
| **偶數**（EP34/36/**38**/40） | 週五 | 大盤週報＋**上週開獎＋下週趨勢 forecast** | 下週族群風向輪播（預設四卡；必要時依 §4.1 加 evidence）、**`frozen-calls.json`（forecast register）**、`biaotai-scan.json`、逐字稿；EP40 起加 `deliverables.json` |

→ **對帳單＝奇數週三集**；**下週趨勢 forecast / 開獎＝偶數週五集**。`frozen-calls.json` 只在偶數（週五）集出現。

---

## 0. 與既有 `docs/podcast/` 系統的關係（先讀，避免重複）

本決議是**圖卡（社群輪播）層**的格式規範，**疊在既有 podcast 系統之上、不取代它**：

| 既有權威文件 | 管什麼 | 本決議的關係 |
|---|---|---|
| `docs/self-media/podcast/production-guideline.md` | 節目**逐字稿/音檔**製作（固定三段：大盤週報／追蹤池對帳／持倉動作、tone、工作流） | 圖卡從逐字稿衍生；三段內容 → 對應圖卡格式 |
| `docs/podcast/tracking-universe.md` | **唯一權威追蹤池**（label/估值法/status/下車訊號，cron/dashboard 讀它，PR 才能改；檔數以該檔為準） | 「每週對帳單」圖卡標的池**直接讀此檔**，不另立清單 |
| `docs/podcast/stock-tracking-and-strategy-validation-spec.md` | 追蹤/驗證資料系統（週一/三/五資料交付、signal_score、回測命中率≥48%） | 族群榜/對帳單圖卡的數據來源 |

**命中率分兩種別混**：validation-spec 的命中率是**內部回測**（策略好不好）；本決議「族群預測榜命中」是**對外社群 track record**（週五喊→下週三開獎）。兩套分開。
**節奏對齊**：validation-spec §7 週一/三/五＝**資料文件**交付節奏；本決議週三/週五＝**podcast 集數＋圖卡發佈**節奏，消費既有資料文件，不衝突。

## 1. 內容格式分類（3 大家族 + 2 附屬 = 5 種可生產出物）

| canonical | 中文 | 用途 | 產出 | 對應 |
|---|---|---|---|---|
| `stock_deep_dive` | 個股解析 | 單檔完整邏輯/風險/下車門檻 | 1 封面 + 3-5 內頁 | EP29 技嘉、EP30 三集瑞 |
| `weekly_scorecard` | 每週對帳單 | 固定追蹤池報酬+紀律回顧 | 1 封面 + 1-2 明細 | EP28 |
| `sector_board.actual` | 本週族群榜 | 實際族群輪動 + 開獎 | 1 封面 + 1 排行榜(+開獎頁) | EP29 本週族群榜 |
| `sector_board.forecast` | 下週預測榜 | 族群榜的預測變體（非第 4 家族） | 1 封面 + 1 預測榜 | 新 |
| `stock_monthly_review` | 個股月考（附屬） | 個股解析事後 1 個月回測，避免「放煙火只講不追蹤」 | 1 頁，併入月底對帳單 | 新（奎叔加） |
| `quote_meme` | 韭菜語錄/迷因卡（附屬） | 逐字稿萃取奎叔幹話/散戶心聲，低成本引流 | 純文字卡 | 新（奎叔加） |

**個股／產業深讀的收束頁（EP56 亞翔反例，2026-09-25）**：先寫出有方向的相對判斷——這一輪選誰、不選誰、憑哪兩個當期事實、往後哪個事實會推翻。風險與資料限制照實保留，但「先列觀察」「下次財報若不好就不便宜」只是條件句，不能充當結論。若證據不足以選，就不要把研究包裝成「下一棒」圖卡；不能為了符合版型硬造買點或把其他客戶的利潤算成台積電的。

**關鍵決定**：「下週預測榜」是 `sector_board` 的時間變體，**不獨立成第 4 家族**——預測榜與實際榜必須共用同一套族群分類、排名欄位、命中率結算規則，拆開會資料重複、命中率各說各話。

## 2. 每週節奏（一週 2 集，深度＋數據綁同天，避免純數據疲乏）

| 發布日 / 集 | 定位 | 固定圖卡 | 可選 |
|---|---|---|---|
| **週二** | 追蹤清單更新 | `weekly_scorecard` | 深講某檔時預告週三 podcast 會補 |
| **週三** | 開獎 + 實際輪動 | `sector_board.actual` + 開獎(上週五預測命中 x/3) | 逐字稿深講某檔才加 `stock_deep_dive` |
| **週五** | 預測 | `sector_board.forecast` | 本集主軸是一檔股票時 `stock_deep_dive` 可為主輪播 |

- `stock_deep_dive` **不硬性每週**，逐字稿真的深講一檔才生（否則湊數）。
- 月底那集的 `weekly_scorecard` 併入 `stock_monthly_review`（個股月考回測）。
- **不要混卡**：週二發「追蹤清單／每週對帳單」，週三發「本週輪動／族群榜」。週三 podcast 可以口頭引用追蹤池，但圖卡主視覺不要再把追蹤清單表塞進輪動榜。
- 週三 `sector_board.actual` 不能只列漲幅排行，至少要有三欄：`噴上來的族群`、`為什麼噴`、`後續力道/驗證點`。
- 週三 `sector_board.actual` 要像 EP31 / EP33：一句主結論 + 排行 + 後續驗證。不能只有「漲幅表」，也不能把追蹤池對帳單塞進週三輪動圖。
- **週三本週族群榜格式 LOCK（2026-07-08 EP35 反例）**：預設是 EP31 / EP33 那種**單張代表個股榜**，不是大類股摘要。畫面主體必須是「個股名 + 族群 tag + 橘/灰 bar + 週漲跌%」，用代表股承載輪動，再往上收斂成族群結論。禁止把主視覺做成 `生技 / 金融 / 零售 / 塑膠 / 零組件` 這類大分類卡；那會讓口播也變成含糊的族群答案。
- **族群榜結論要提供排行之外的資訊（2026-09-23 EP57 本人確認）**：先從同批個股的成交額、漲跌廣度或其他已核實資料，找出單看漲幅看不到的差異，再用一句話說出市場結構或矛盾；小字交代比較母體與期間。EP57 前七名都漲兩成多，但 9/23 嘉晶、和益、達發、大甲占前七名成交額 91%，這才是榜面沒有直接顯示的結論。不得把「我接下來盯哪檔」當成結論，也不得用未上榜的產業替這張圖定調。資料沒有支撐時縮小主張，不硬造共同題材或資金流。
- 正確回答順序：`泰宗 / 禾榮科 / 藥華藥` 這種代表股 → `生技先噴`；`凱基金 / 聯邦銀 / 元大金` → `金融承接`；`金山電 / 信昌電 / 信驊` → `被動 / 高價半導體壓力`。不能反過來只寫「生技、金融、電子」。

## 3. 預測 → 開獎 loop（凍結 + 誠實）

> ⚠️ **本節「週三正式開獎／`hit@5` top3 族群制」為 EP35 前舊制，2026-07 起停用**。現制＝**週五逐檔開獎**（週三只做中場更新不計分），母體與判定尺一律以 `ep-planning-checklist.md §2.2.4/§2.2.6` 為準；下方族群窗、top3 命中率段落僅保留作歷史脈絡，不得引用來裁定當期開獎。

```
週五(N) 收盤後：產 sector_board.forecast，凍結 public_calls（卡③④逐檔代號 + 方向 + 窗口 + benchmark）
週五(N+1) 收盤後：逐檔開獎（四詞 verdict），母體＝上一集卡③④聯集
```

- **結算窗誠實**：週五→下週三只有 ~3 個交易日。圖上可叫「下週預測榜」，但帳本欄位寫死 `evaluation_window = Fri close → next Wed close`；**禁止結算時偷換成整週挑漂亮數字**。（可另存 `final_check = next Friday close` 但主命中率固定用週三開獎。）
- **命中規則（拒灌水）**：週五只預測 **top3**；命中 = 實際榜進**全市場 Top5**（`hit@5` 主規則）**或**漲幅贏 TAIEX 同期 ≥ 2pp（alpha 輔）。主標只顯示嚴格 `hit@5 = x/3`，擦邊(top10)不算。
- **累積戰績**：輪播末頁「近 N 週命中 X 次／勝率 X%」等寬進度條，**敢秀真實勝率**（真 40% > 灌水 90%）。
- **預測失準當內容**：連續失準就做一期「奎叔覆盤：這週被巴，問題在哪」——散戶最怕裝神，認錯反而圈粉。
- **開獎/族群榜/點名任何個股報酬 %、任何 footer 資料源，必守 `ep-planning-checklist.md §2.2.1/2.2.2/2.2.3/2.2.4`**（2026-07-11 三方共識）：報酬只用 `published_return_pct`（除權息還原總報酬，禁 raw 兩端差、除息股先掃全窗每日事件）；footer 只掛實際餵進計算、能在 `source_trace` 指到的源（禁掛沒用到的 FinMind 當背書）；**開獎基準＝上集「全市場掃描」完整族群清單、不是三種盤精選子集，逐族群一個不漏（§2.2.4 開獎完整性）**；定案前跑 `check-ep-return-basis` 不過不得出卡。EP36 三個真錯才立此 gate：南亞科除息用 raw 低估、footer 掛 FinMind、**開獎漏中小電子/CCL（只驗精選卡不驗全掃描）**。
- **開獎基準紀律**：預測卡若同時有「全市場掃描」與「三種盤精選」兩張，開獎以**全掃描完整清單**為準（精選是它的子集）；兩張卡族群集合要一致或明標子集關係，精選卡不得默默增刪族群（EP34 card4 混入傳產又丟中小電子/CCL＝害 EP36 開獎漏族群）。

## 4. 封面規範（共用 DNA + 各格式 slot）

共用 DNA：cream `#F4EEE1`／ink `#23201B`／主橘 `#F0501C`／micro `#A99A86`／gloss `#6F665B`／line `#D8CDBA`；**漲橘跌灰**；重宋體(Noto Serif TC 900)大標 + **Gloock 展示數字** + Plex Mono/PlexMonoB 標籤；頂列「韭菜之聲 EP.NN · 主題 · 截至X/XX · 頁碼」；淡浮水印；底列「觀念分享 · 非投資建議」。**對帳單與族群榜要補獨立封面**（目前打開就進表，社群第一眼要主結論）。**完整字型/色票/字距/render 契約見 §4.5（DESIGN LOCK），改卡前必照它。**

- **個股解析封面**：`stock_name`(巨大)·`code`·`industry_tag` pill·`lead_sentence`(母題口吻「高檔，我不追漲最兇的…」)·`headline`(橘)·`kpi×1-2`·`asOf`。內頁序：發生什麼 → 核心數字 → 比較尺 → 下車門檻。
- **對帳單封面**：巨大 `net_summary`(如 3紅7綠)·最佳`best`/最差`worst` ±%·`period`(對帳期間)·`scope_label`·`headline`·`disclosure`；表格移第 2 頁。**不放平均報酬**，避免追蹤名單被誤讀成等權投組績效。
- **本週族群榜 actual**：預設用 EP31 / EP33 單張表格型代表個股榜；`headline` + `top代表股` + `sector tag` + 橘/灰 bar + `rotation_note` + 底部驗證點。若另做 carousel，封面不能取代代表個股排行，第二張以前必須回到個股榜。
- 族群榜標題若出現「這 N 天」，N 是資料事實：只由 `sector-board.json.window.session_dates` 推導並用中文數字（兩天／三天／五天），不得手填阿拉伯數字；`check-card-qa` 必須反查卡面與資料一致。
- **下週預測榜封面**：同版型、語氣轉未來；`prediction_id`·`evaluation_window`·top3 預測+理由+觀察股；視覺加**虛線/問號**暗示「未發生」，與本週榜一眼區分。

### 4.0 週更事件輪播的載體人稱通則（2026-08-24 用戶裁定）

> `CARD-CARRIER-01` · scope：`weekly_taiwan_watch`／`weekly_event_review` 未發布 carousel 公開文字 · owner：weekly carousel validator · status：**live BLOCK**。斷言與 Podcast boundary 見下，mutation witness 在 `tools/lib/weekly-taiwan-watch.test.mjs`。

- `weekly_taiwan_watch`／`weekly_event_review` 未發布 carousel 的公開卡面（封面、欄位標籤、判讀、內文與 footer）直接寫事件、方向與條件，不用「我／我們」重複引介每一句判斷。例如寫「需求偏多，財報數字先不猜」，不寫「我看需求偏多」。
- 這是 carousel 的載體壓縮規則，**不外溢到 Podcast 口播**。Podcast 仍依 `voice-profile-奎叔.md` 的 speech act 自然用「我」承擔判斷、成績與認錯，不把口語稿為了配合卡面改成無主詞。
- 已發布的 EP48 `下週族群風向`（公開系列名「下週族群表態」）屬於 append-only 證據鏈，不回頭追改；這條只約束尚未發布或尚未 seal 的 current carousel。

### 4.1 「下週族群表態」系列 LOCK（2026-07-03 用戶定案 · EP34 起）

> 用戶：「封面標題跟 EP32 一樣，大家在 IG 看到馬上知道是下週族群預測」。三方（Claude/Codex/Qwen）合議 spec，紀錄 `.tmp/ep34-plan/cover-*.md`。公開系列名自 EP48 起統一為「下週族群表態」；歷史與內部 artifact slug 仍用 `下週族群風向`，不追改已發布證據鏈。權威範本＝`ep34/下週族群風向/下週族群風向.html`。

**鎖死（每集不變）**：
- 封面主標＝`下週<br>誰先表態？`（Noto Serif TC 900 / 140px / line-height 1.1 / letter-spacing 4px / 版位固定）。**不改字**（不換「誰接棒/誰延續」）。
- 浮水印：封面`表態`·開獎`開獎`·矩陣`籌碼`·排行`表態`。封面 footer＝左欄`觀念分享 · 非投資建議`、右欄`四象限看位置，不是買進排序`（EP58 已發行版；2026-08-30 榜單來源 v3 後，Q1 不再由籌碼提名，舊句「看籌碼方向」不適用）。
- 色彩節奏：淺→淺→淺→深（排行頁獨占深色收尾）。top bar 格式`韭菜之聲 EP.NN · 下週族群表態`＋`截至 M/D · X/4`；EP58 起已發行版用完整 `YYYY-MM-DD(Www)`，後續可沿用，但星期必由日期計算（§4.5 E.1），不得自行手填。

**每集變**：kicker、副標（兩行內、只橘一個關鍵短語）、EP 編號、日期。
**kicker 半鎖公式**（Qwen）：`〔主導力量＋時間窗＋動作＋數字〕之後`（例「外資兩天倒 1,668 億之後」）。鎖：句尾`之後`＋必含一個數字＋≤14 字。不鎖主角句式（連 3 集同主角要換，防膩）。

**榜單來源 v4（EP62 起；2026-10-06 本人裁示 R-1006-1／2／5）**：①保留埋伏名稱，改為 exact 投影 scanner 的 `q1_rule_trial.ranking`，依事前登記 QUIET&R3&C1 試行 26 週，第 4／13／26 週回報；不足不補，0 檔是合法結果。卡④①標「埋伏股（試行）」，0 檔顯示「本週無符合」，不得宣稱勝率。沿用既有 note slot 揭露「以選股週最後交易日收盤計，實際進場價可能不同」；第 4／13／26 週回報另列首交易日開盤起算的附帶成績，不影響公開 verdict。研究主線照常跑與記 settlement，但為內部影子策略，不再提名①、不作為出卡條件。Q2、Q3、Q4 繼續 exact 投影 scanner finalized roster；卡③④、frozen／published／forecast 必須同源同序。EP62 前保留 v3 已發行紀錄與研究主線尺，不回溯。政策與原始營收快照 bytes 均須 hash-bound。排版、四格等高、字級與間距不動。

**卡④四象限排版 LOCK（2026-07-25 用戶裁定；2026-08-30 公開投影修正）**：2×2 等高四格結構、字級與間距維持現狀。legacy 四格順序仍為 quad-label → h3 → rule → q-stock／q-empty；hybrid 為保護策略資產，公開順序改為 quad-label → h3 → q-stock，四格的精確門檻、入選理由、席次上限、`q-cash`、全部 `q-sig` 與總結小作文一律不渲染。**空格就讓它空**——不加大數字、不加虛線框、不垂直置中、不改不等高讓別格吃空間、不改 2-1-2 非對稱。理由：四格等大才讀得出「這是分類矩陣不是排行榜」，動了就跟「下週看哪一格，不是哪一檔」的母題矛盾。Q4 格內的歷史成績可保留結果，不附門檻或改尺製程。卡③負責呈現籌碼快照，最後一欄用「位置」與 ①②③④ 完整標記；卡④只呈現分格結果，不重複卡③籌碼。任何 forecast role 的可見個股點名仍受下方公開承諾與開獎母體規則約束。

**策略資產不公開（2026-08-30 用戶裁定）**：選股維度、得分／否決邏輯、容量與現金席、開獎門檻、「對大盤尺／個股報酬尺／錄後新尺」與事後改尺過程，只留內部 contract、settlement 與四週回顧。公開卡給觀眾結果：個股、實際漲跌、必要的領先／落後大盤事實、最終判定與四象限位置。

**頁序固定＝封面 → 上週開獎 → 籌碼矩陣 → 觀察排行**（proof-before-promise：IG 第 2 張是留存決定點，先對答案再開新預測是本系列 vs 喊盤帳號的護城河）。

**開獎頁 LOCK**（每集必配，§3 預測→開獎 loop 的視覺化）：
- 淺色卡＋表格式（三欄：上週 call／本週實際／判定），上週每一條 call 全數攤開，**禁止精選**（只放命中=cherry-pick）。
- **開獎母體＝上集發佈圖卡點名的個股（以圖卡為準）**（2026-07-25 用戶終裁 · 詳 `ep-planning-checklist.md §2.2.6`）：口播加點（卡上沒有）＝揭露層不計分、結果照報；register/回填掃描禁入公開計分。**只認 forecast role（③籌碼矩陣／④四象限排行）的點名**；卡②開獎頁、封面、footer、hidden DOM、aria-label 都不算公開承諾（`check-scoring-population.mjs` 已擋，微星孤兒案）。多張卡取聯集、身份 key＝名稱＋代號、一檔一票。
- **公開後 append-only、不得刪輸家**（2026-07-25 Codex R13 反駁 last-publish-wins 成立）：卡首次公開**前**可自由修正（「隔天發、會修正好」指的是這段）；**首次公開後**只能 append 更正版，母體＝所有公開版本的聯集，已公開的個股不得因刪文／重發消失，方向以最早公開版為準。評估窗開始後才加的股只進揭露層、不倒算本週。

  **操作上的兩段（2026-08-14 補明）**：
  - **公開前**：卡可以重畫，但重畫後**必須重新 seal／freeze**，讓 `card_html_sha256` 與 PNG 指紋跟著更新。EP44 就是漏了這一步——卡在 2026-08-10 重出（③ 退場名單移除、④ 加歷史揭露、母體 4→8 檔）但 freeze 沒跟著跑，四天後蓋章時才由人工比對檔案大小發現。
  - **公開後**：不得覆寫舊版任何欄位，只能 append 完整 vN（含 parent manifest、HTML／PNG hashes、calls、更正理由、平台證明）。

  ⚠ **公開後的更正版目前沒有合法產線**：`mark-published --correction` 只能 append 舊的 top-level hash 與 calls，**沒有輸入新版 HTML／PNG manifest 的入口**。這是 `planned` 缺口，不要把它寫成已存在的 live gate。
- **一列一檔個股（版式 LOCK · 不得每集自創）**：開獎表每列只放一檔，`data-call-count` 恆＝1，禁族群合併列（EP38 前例即逐檔）；strip 總數＝列數。`shot.mjs` 有硬斷言，出現合併列直接 FAIL。
- score strip：`N 大中 · N 中 · N 失準 · N 平手`（大數字 Noto Serif 900；大中橘/失準灰）。判定詞彙唯一四詞，禁自造（「兌現」「續用」作為 **verdict** 廢止，2026-07-24）。**第四詞 2026-07-31 由「未定」改「平手」**（用戶：「未定」讀起來像還沒開獎，但實際語意是差距太小分不出勝負）；EP42 起適用，**歷史卡不追改**（已公開），`calls-stats.mjs` 把「未定」當 legacy alias 一起統計。真正「事件還沒發生」的情況走判定次序第 0 步 `data_pending`，不進四詞。**續追不是第五種判定，是案件狀態**：verdict 仍記四詞之一，另用 `case_status=open|closed` 表達要不要延到下集；`open` 必同時在本集卡③④佔一席（§2.2.6 續用案規則），否則當集 closed。
- 判定 badge 用中文 pill（不用 ✓✗）：`大中`橘底/`中`橘框/`失準`灰底（不用紅，避免情緒化）/`平手`線框（2026-07-31 前的卡印「未定」，已公開不追改）。
- footer 只留 `本週實際窗 · 還原總報酬`，**禁**「登記日／register 窗」字樣。若有 post-result owner ruling，baseline、effective verdict、原新門檻與 effect_on_host 必須在內部 ledger 留痕；公開卡不印改尺製程或 decisive metric，只顯示最終判定。
- **卡面白話鐵則**（2026-07-24 用戶抓「粉絲看不懂 pp」；2026-08-30 收旂度量製程）：卡面禁「pp」縮寫，必要的相對結果寫「領先／落後大盤 N 個百分點」。四詞的實際界線仍必須按該檔 `contract_profile` 在內部計算與留痕，但不把「尺」、門檻、原尺／新尺過程搬上公開卡。
- ~~m-note 必帶誠實句~~（2026-07-24 用戶撤銷：自我表態句＝AI 文案病 §13.5F，誠實用開獎內容本身呈現，不用宣告）。
- **週間下修規則**（2026-07-03 立 · 2026-07-25 依 card-first 收斂）：週三集公開改口**不覆寫原 call 的 verdict**（否則等於把週一到週三已看到的行情回灌原預測，破壞凍結）。原卡照原窗開獎，另在該列加 `下修` 註記（灰框 pill＋「週三喊 X」）呈現修正軌跡；若改口形成新方向，另開新 call、新窗口、下集起算。誠實更新照樣是內容，但不折抵原帳。
- **排行頁組織原則**（2026-08-30 更新）：排行卡回答「**下週哪些股要找機會，哪些只看風險**」。EP62 起 Q1 是規則選股埋伏試行；Q2–Q4 保留法人買賣與價格分類。**不放「對上週變動」標記**（曾做 續/降層/反轉 chip 被用戶否決：meta 資訊不屬於答案欄）；跟上週的對照由開獎頁負責。
  - **⚠️ 卡面與口播禁用「手」比喻（2026-07-18 用戶定案）**：不寫「手／手進／手退／兩隻手／法人手／先看手／手×價」，一律白話——「法人在買／在賣」「外資投信雙買／雙賣」「外資投信對做（背離）」。hybrid 四象限公開顯示名＝`① 埋伏股`（EP62 起加「試行」）／`② 法人買＋價已噴`／`③ 外資投信雙賣＋股價貼近大盤`／`④ 外資投信對做／背離`。原因：「手」無定義會卡住聽眾（用戶原話「什麼叫先看手？手是什麼用語」）。2026-08-23 對話稽核另確認，Q3 舊稱「股價還撐著」是 agent 提案、不是主持人逐字裁定；frozen source 可為維持 hash 留舊值，但公開卡不得再把它標成主持人原話。shot.mjs 已加 `forbiddenMetaphor` gate（卡面掃到任何「手」即 render FAIL）。
- **⚠ 全市場籌碼掃描鐵律（2026-07-04 升級 · 因 EP32＋EP34 兩集都只掃上市、用戶抓「你們真的掃過上市上櫃所有個股嗎」）**：籌碼榜/矩陣/排行的資料底，**必須是全市場逐檔掃描，含上櫃**。
  1. **含上櫃**：TWSE **T86 只有上市**。必加 TPEx 上櫃三大法人（或 FinMind `TaiwanStockInstitutionalInvestorsBuySell` 一次涵蓋兩市場）。foot 註明「上市 N＋上櫃 N」。**只寫「T86 全市場」= 說謊，那只是全上市。**
  1A. **本週族群榜雙市場 coverage gate（2026-07-15 EP37 漏上櫃後升級）**：掃描輸出必帶 `twse_ordinary_count`／`tpex_ordinary_count`（或同義欄）、加權／櫃買同期漲跌、兩市場廣度、流動性 Top／Bottom 的 `exchange`。TPEx `dailyQuotes` raw rows 含 ETF／權證，必篩四碼普通股；10,000 多筆不是無效證據。若櫃買與加權差 ≥1pp、上櫃上漲占比 >60% 或 <40%，或上櫃股進全市場流動性 Top／Bottom 10，成品至少放一檔上櫃代表並標「櫃」。**footer 有 TPEx、候選層卻沒有上櫃檔數／代表／量化排除理由＝BLOCK。**EP37 第一版全是上市股卻掛 TPEx，正是本條反例。
  2. **雙手同向才算佈局/流出**：「合計買超」會被**外資↔投信對砍**製造幻覺（金融季底作帳典型：外資買投信賣、價還跌 −10%）。列「悄悄佈局」「流出」前，必拆外資/投信兩腳，**要求同向**；反向的另立「對砍/分歧」層，不當佈局。
  3. **相對日均量排序＋流動性地板**：用「淨買/五日日均量」排序（非絕對張數，否則大型股洗掉小型真吸籌）；設日均成交額地板（如 ≥0.5 億）濾掉力鵬/力麗式微型投機噪音。
  4. **TDCC 大戶分散驗證**：悄悄佈局候選須用 TDCC 集保股權分散表（免費官方、每週）驗「>400 張大戶比是否上升」，大戶降/散戶升 = 降級。分點主力站多要登入/擋爬蟲，TDCC 官方就夠。
  5. **佈局盤可能是空的，不准硬湊**：出貨週（外資大倒）常**沒有乾淨的悄悄佈局**。掃完是 0 就誠實改「三種盤：流出／追高／對砍」，**不得為填格子而把對砍/追高包裝成佈局**（＝製造明牌，違反非投資建議）。已漲 >+20% 的標「追高」，不放暗示下週機會的位置。
  7. **研究主線歷史尺／內部影子策略（EP62 起不再作為公開①權威；2026-10-06 R-1006-5）**：「外資投信雙買＋價格沒動」不再負責提名埋伏股。新策略先用供應鏈位置、預期差、獲利品質、下週催化與同層比較選股；籌碼只降低信心或否決。開獎用選股週後的觀察週：EP52–EP56（policy v1）以次週一開盤、同週週五收盤；EP58（policy v2）以該週第一個 TWSE 交易日開盤、同週週五收盤；EP60 起（policy v3，2026-09-26 本人裁決）保持選股與進場規則，出場改用該週最後一個 TWSE 交易日收盤。週五休市而週四開市時用週四收盤，不停止選股、不假填價格；整週休市才無可執行價格。總報酬門檻不變：`<5% 失準`、`5%–10% 平手`、`>10%且<20% 中`、`≥20% 大中`。本項全文只是內部策略與結算規則，禁止直接渲染到公開卡面。舊尺的歷史成績只留在舊 Q1 實驗，不得混進新策略四週回顧。
  6. **每個數字錄前重拉當週窗**：禁止沿用上一集/舊窗的張數（EP34 老卡「友達倒 23 萬」是 3 日舊數，實際本週友達外資買超 +3 萬）。族群籃子逐檔重算。
- **絕對日期規則**（2026-07-03 用戶裁定）：圖文會被回看，「上週/本週/下週」每張卡**第一次出現必掛絕對日期**——封面主標鎖定不動字，改用固定「週期行」slot（主標下方 `下週＝M/D – M/D`，31px Noto Sans 900、日期橘色）；開獎頁 m-note 寫「M/D（EP.NN）發的表，用本週 M/D–M/D 驗證」＋欄頭帶窗；矩陣 m-note、排行 r-note 開頭同樣掛窗。top bar「截至 M/D」＝資料截止日，與預測對象週分開，不混用。

各格式建議左上角加一個系列 icon（放大鏡/帳本/長條圖）做一眼識別。完整 slot 表見 `.tmp/podcast-format-system/proposals.md`。

### 4.2 「大小事後來呢」事件後續系列 LOCK（2026-08-24 用戶糾正）

這一條承接《每週台股大小事》，工作是**事件公布後更新價格反應與主持人當下判斷**，不是預測帳，也不是把主持人放進輸贏。

- 固定系列名＝`大小事後來呢`，只進 top bar／系列 pill；封面主標每期必須換成一個已驗證的具體衝突，禁止拿系列名或「事件回顧」充當大標。
- 每頁順序＝已公布事實 → 股票或盤面實際反應 → 目前判斷 → 下一個公開檢查點。檢查點可獨立成列，也可在「目前判斷」句內直接說清楚，不硬湊第四列。公司事件優先給具名個股；總經事件若沒有可守的單一個股因果，就誠實給指數／盤面，不硬湊股票。
- 公開用語禁 `開獎／對答案／命中／失準／勝率／說對／說錯`，也不放分數與分母。這些詞只保留給 §3／§4.1 已事前發布、已有固定評估窗與判準的 forecast loop。
- 內頁 section tag＝`後來呢 N/M`；主判讀框 label＝`消息之後`；立場欄 label 固定為 `目前判斷`。圖卡已有品牌與作者語境，正文直接寫「需求偏多、價格分歧」這類判斷，不重複印「我現在怎麼看／我看」。這是 carousel 的呈現規則；Podcast 口播仍依 `voice-profile-奎叔.md` 自然使用「我」承擔判斷。
- 同一張內頁的 detail 正文使用同一字級與行高；`目前判斷` 可用橘色左條標記角色，不得另外放大 label 或正文。
- EP48 為相容既有 manifest／receipt，內部資料夾與輸出檔名暫留 legacy slug `上週大小事開獎`；這個 slug 不得出現在公開 HTML／PNG 文案，也不得被後續 agent 當成系列名稱。

### 4.3 「每週台股大小事」系列 LOCK（2026-08-31 用戶再次定案）

- 公開系列名與封面 `<h1>` 永遠逐字固定為 `每週台股大小事`，不得依集數、事件或單集命題改字；EP50、EP999 等未來集數都適用。
- 這是週更事件預告／索引系列，明文豁免 §G 與 `CARD-COVER-01`、`CARD-COVER-02` 的敘事封面通則：封面不必點名個股，也不另造動態停留命題；本期事件、股票利害與驗證條件放在內頁。
- 《大小事後來呢》是另一個事件後續系列，仍依 §4.2 使用每期動態主標；兩個 scope 不得共用封面主標模式。
- 機器契約由 `weekly_taiwan_watch.coverHeadlineMode=series`、exact h1 validator、EP50／EP999 regression 與跨 scope mutation 共同鎖定。任何把固定模式改成 episode cutover 的修訂都必須先取得使用者新裁定，不得在單集出圖 commit 裡順帶改全域規則。

> ⚠️ **尺寸鐵則（不准再漏）**：**IG / 所有圖卡預設 = `1080×1080`（1:1）**。這是 canonical，技嘉/三集瑞既有卡都是 1:1。只有用戶**明確說**要 4:5 才出 `1080×1350`，長表才出 1080×1654。**做卡前先確認尺寸 = 1:1；render 後逐卡看圖確認內容沒超出卡邊界（1:1 比 4:5 矮 270px，4:5 能塞的內容 1:1 會爆版）。每卡單一概念、寧可多拆一張也不要塞爆。**（2026-06-21 教訓：做估值卡時用了 4:5 還爆版，違反此規範。）

> ⚠️ **輸出歸檔鐵則（2026-06-26；EP48 scope ratchet 於 2026-08-22 補強）**：一個圖卡**系列（carousel／多張一組）= 一個子資料夾**，放在該集 `ep<NN>/<系列名>/`（例：`ep31/主力做局/`、`ep31/投信買盤/`、`ep31/投資vs投機/`）。**不要把多系列的卡全平鋪在 `ep<NN>/` root**，否則資料夾打開超長、難找。EP47 以前的單張卡可留 root；EP48 起任何 current 卡面 HTML／HTM／PNG／JPG 都必須進 `ep<NN>/<系列名>/`，讓 `carousel_scopes[].scope` 能具名綁定。非卡面支援文件可留 root。做完一系列就立刻歸夾。

## 4.5 設計系統契約（DESIGN LOCK · 2026-06-22 多輪確立）

> ⚠️ **改任何圖卡 CSS 前必讀本節並逐條對齊。** 歷史教訓：做估值卡時憑記憶手刻 CSS、用了自創色票/字距/字體，用戶反覆「字型跟之前不一樣」。多輪診斷（主筆 視覺＋覆核／QA code）發現**根因不是單一字體，是整套系統漂掉**。
> **唯一權威基準檔＝`.tmp/threads-output/ep30-carousel.html`（三集瑞卡）。新卡的 CSS 要從它 derive，不要從零手刻。**

### A. 色票（authoritative :root，禁自創）

| 變數 | 值 | 用途 |
|---|---|---|
| cream | `#F4EEE1` | 卡底（暖奶油，**不是** `#F6F1E7`/`#FBF8F1` 那種偏白冷） |
| ink | `#23201B` | 主文字（暖黑棕，不是純冷黑 `#1C1916`） |
| orange | `#F0501C` | 證據錨點/重點（沉穩橘，**不是** 偏螢光的 `#F4541E`） |
| micro | `#A99A86` | 最淡標籤/meta |
| gloss | `#6F665B` | 次要說明文 |
| line | `#D8CDBA` | 分隔線/邊框 |
| 深底卡 | bg `#23201B`、文字 `#F4EEE1` | 金句卡 |

漲橘跌灰；浮水印「韭菜之聲」用 `rgba(35,32,27,.045)`。

### B. 字型（local @font-face + Google Noto，順序有規矩）

```css
/* ① @import 必在最前(任何普通 rule 之前),否則被瀏覽器忽略→Noto 沒載入 */
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
/* ② local 字型檔 ~/.claude/skills/canvas-design/canvas-fonts/ */
@font-face{font-family:'Gloock';src:url('file://…/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file://…/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file://…/IBMPlexMono-Bold.ttf');}
/* ③ 普通 rule 才開始 */
*{margin:0;padding:0;box-sizing:border-box}
```

| 角色 | 字型 | 備註 |
|---|---|---|
| 主標/股名/章標 | `"Noto Serif TC","Songti TC",serif` **900** | serif **必寫 fallback**，否則沒載到掉黑體 |
| 副標/hook/收束句 punch | `"Noto Serif TC",serif` **700** | 中間層，**不是 sans、不是全 900**（全 900＝墨豬） |
| 內文/說明 | `"Noto Sans TC"` 500/700 | body＝`"Noto Sans TC",sans-serif` |
| **展示數字**（價格/倍數/KPI/舉例算式） | `'Gloock',serif` | 金融感，**禁用等寬 PlexMono 當主數字**（收據感） |
| 標籤/meta/foot/代號 | `'PlexMono'`(regular) / `'PlexMonoB'`(bold) | 拆兩 family，別靠 font-weight 合成 |

### C. 字距（letter-spacing）

- 封面主標 **8-10px**（如 `.ch1` 9px）；內頁大標 **8px**；**禁 1-2px**（太擠＝沒大氣）。
- 副標/hook **3px**；浮水印 **16px**（`text-align:center` 時要補同量 `text-indent:16px` 防視覺偏左）。
- 標籤/foot 0.5-1px。

### D. 版面密度

- **封面簡約**（大標＋副標＋chips＋大量留白 OK）；**內頁豐富、底部不留大塊空白**。
- 補空用**乾貨**（如「舉例」計算框，數字走 Gloock）——不是放大字級充版面。
- 每卡單一概念，寧可多拆一張。

### E. Render（截圖前必等字型載完）

```js
await page.goto(url,{waitUntil:'networkidle'})
await page.evaluate(async () => {
  await Promise.all([                       // 明確載入各重量
    document.fonts.load('900 104px "Noto Serif TC"'),
    document.fonts.load('700 46px "Noto Serif TC"'),
    document.fonts.load('500 25px "Noto Sans TC"'),
    document.fonts.load('40px "Gloock"'),
    document.fonts.load('700 20px "PlexMonoB"'),
  ]); await document.fonts.ready
})
// deviceScaleFactor:2 截圖 → CJK 大字檔 networkidle+1500ms 還沒載完會截到黑體 fallback
```

權威 generator 參考：`docs/self-media/podcast/估值三把尺/part1-基礎-2026-06-02/gen.mjs` + `render.mjs`。

### E.1 日期／星期一律用程式算 · 禁硬寫（2026-07-17 EP38 台積卡教訓）

卡片 meta／footer／data-tab 裡的星期（`(Thu)`／`(Fri)`／`星期四`）**必須用 `new Date(dateStr)` 或 datetime 從日期算出來，禁止手打**。

- **歷史錯**：Codex 建台積卡時把星期硬寫，`2026-07-16` 標成 `(Wed)`、`2026-07-17` 標成 `(Thu)`，**全錯一天**（正解：7/16＝Thu、7/17＝Fri）；且大小寫各一套（`(Wed)` 與 `(WED)`），修的時候兩種都要改。
- **gen/HTML 側**：星期字串由日期算，不寫死。同一份 render 至少集中一個 `wd(date)` helper，避免多處各自手打漂掉。
- **shot.mjs QA 側**：QA `page.evaluate` 必加斷言——掃出所有 `YYYY-MM-DD(Www)` 樣式，逐一用 `new Date` 重算星期，**不一致就 `throw` render fail**（跟 overflow／破折號同級 gate）。
- **Claude 看圖驗收側**：逐張看圖時，把「**日期 ↔ 星期一致**」列入固定檢查項，不是只看數字、版面、碰撞。承 memory `feedback_market_data_date_sanity`（日期一律 datetime、印完整年份＋星期）。

### F. 改卡自檢（任一中＝還沒對齊）

□ @import 在最前 □ 色票＝§A 不是自創 □ serif 有 fallback □ 大標字距 8-10px □ 副標 serif 700 不是 sans □ 數字 Gloock 不是等寬 □ 不是全 900 □ render 有 `fonts.ready` □ 內頁底部沒留大白 □ 尺寸 1:1 □ **每個日期的星期都用 datetime 算過、與日期一致（含大寫 data-tab）**。

> 🚦 圖卡定稿交付前另跑 [`handoff-gate.md`](./handoff-gate.md)（把 B/C/D 區填好貼給奎叔）——本 §F 只管版型技術對齊，gate 額外管「講到原因不只現象／封面吸睛／全名／口氣不 AI／親眼逐張看過」這類判斷洞。

### G. 封面版型 LOCK（2026-07-01 · 因封面字級飄移而新增）

> ⚠️ **所有 1:1 敘事封面先套這個階層。** 只有長卡對帳單、表格型族群榜可沿用各自 LOCK。歷史高流量封面（EP32「下週誰先表態？」、EP29「技嘉：漲最少，卻賺最兇。」）共同點是：一句大判斷、少量輔助字、固定留白。不要每次依內容重新放大縮小。

固定尺寸與座標：

| 元件 | CSS lock | 備註 |
|---|---|---|
| card | `width:1080px;height:1080px;padding:64px 76px` | 只做 1:1；多內容拆頁 |
| top meta | `20px / Noto Sans TC 700 / letter-spacing:1.5px` | 左：韭菜之聲 EP；右：主題 · 頁碼 |
| kicker | `34px / Noto Sans TC 900 / letter-spacing:5px / color:orange / margin-top:112px` | 一行，不超過 16 個中文字；例：`南亞復盤` |
| 主標 A | `126-140px / Noto Serif TC 900 / line-height:1.05 / letter-spacing:8px` | 大字封面用；兩行以內 |
| 主標 B | `92-104px / Noto Serif TC 900 / line-height:1.12 / letter-spacing:8px` | 有 Gloock 巨大數字時用 |
| 巨大數字 | `148-172px / Gloock / letter-spacing:0` | 只放一個主數字；百分號 `48-56px` |
| 副標 | `42-46px / Noto Serif TC 700 / line-height:1.55 / letter-spacing:3px` | 兩行以內；橘色只標一句關鍵 |
| chips/KPI | `18-22px / PlexMono 或 Noto Sans TC 700` | 最多 3 個，不能變第二主標 |
| watermark | `150-190px / Noto Serif TC 900 / rgba(...,.045)` | 固定底部偏右或置中，不搶主標 |
| footer | `18px / Noto Sans TC 500 / color:micro` | 固定底邊距 56-70px |

封面文案規則（2026-07-23 隔日沖卡系列用戶定·三條新增）：

- **主題關鍵字唯一橘**：封面大標裡「會讓人點開的那個詞」（主題名/個股名）上橘色，其餘黑；關鍵字可獨佔一行放大，副題縮級收一行，禁爆行孤字。
- **術語首現自帶定義**：卡上出現自創術語（兩道旗標/乾淨組類）第一次出現必點名內容物（「量比、當沖率，兩道旗標」），不逼讀者回翻。
- **金句卡雙面**：結語不只警告——正面（數據站在誰那邊）＋反面（什麼情況要防）都要有；正面訊息用機率＋同船句式，不用持有指令句。



- 第一眼只問一個問題或丟一個反差，例如「下週誰先表態？」、「漲最少，卻賺最兇。」。
- **封面不是目錄**：`TLVR`、`供應鏈拆解`、`走到哪了`、`看懂 X` 這類題材分類只能放 kicker／meta，不能獨自擔任敘事封面的主標。若 audience brief 有股票／財務 payoff，封面在 240px 必須同時看得出「誰」＋「具體利害」＋「為什麼要滑」；三者可分布在 kicker、主標與副標，不准全塞同一行。
- **具體利害優先**：可用已驗證的股價、獲利、績效、公司事件或公開期限作錨點，再接一個尚待回答的真問題。例：`148 元、219 元｜Q2 獲利接得住嗎？` 比 `TLVR 走到哪了？` 更接近觀眾的投資問題。這不是鼓勵聳動；數字口徑、日期與未知邊界仍照資料誠實 gate。
- **多模型不是品質證明**：不論找幾個 reviewer，只要候選仍是題材名換句話說，就全部退回。定案收據必逐字留下 current 主標、具體錨點、觀眾問題，以及至少一個被淘汰的平淡候選與淘汰理由；沒有這段，不得把「三方看過」當封面 PASS。
- 有交易績效可以當鉤子，但要接紀律，不要像帶單。權證績效必須第一眼標清楚，例如「權證最後一成 +475%」，不要裸寫「一個月 +475%」，更不要用「跟著我賺 475%」。
- 封面優先使用「數據 + 反差 + 早已驗證」三元素，而不是抽象口號。例：`五月放進名單，七月才被看見` 比 `重新定價` 更像奎叔。
- 封面大標要白話，能讓非重度聽眾一眼懂。若需要解釋才懂，改掉。
- 大字不塞資料表。資料證據放第 2 頁以後。
- 主標不要同時出現兩個強鉤子。若用 `+475%`，必須綁定「權證／最後一成／操作復盤」其中一個錨點；現股資料另放副標或內頁。
- Render 前用 Playwright 檢查主標、副標、footer 都在卡內；若主標因字數縮到低於 92px，改文案，不改規範。

### H. IG 小圖可讀性與內容密度 LOCK（2026-07-08 EP35 教訓）

IG 預覽很小，不能做成需要一直放大才看得懂的研究報告。

每頁檢查：

- 一頁只回答一個問題。若同頁出現「產品 / 連動 / 驗證」三區且都需要讀小字，拆頁或合併成三個大短句。
- 內文每區最多 2 行，行長短；不要塞長句。
- 底部不可留大空白。空白過大時，優先補一個有用的小圖、時間軸、三把尺、代表股條列；若補不出乾貨，就把內容置中。
- 重要數字和狀態用大字：`已下車`、`+475%`、`-81,268口` 這種不能藏在小字。
- Render 後必看 1080 圖原尺寸與縮圖兩種；縮圖看不懂，等於沒過。**兩種都要實看**（1080 原圖與 240px），不是只看其中一種就簽。

**字級 baseline（`planned` · 尚未成為全域 live 規則）**

EP44「第二張字太小」暴露了缺一道可讀性 floor，但**本檔不設全域數值下限**——§G 封面版型 LOCK 已鎖 top meta 20px、chips 18–22px、footer 18px，§4.1 卡④ 四象限另有精確 LOCK。直接寫一條「正文 24／註記 20」會和這些既有 LOCK 自相矛盾。

正確做法是 **role-specific baseline**，且必須同時滿足才可升 live：

- 每個 role 綁定 `selector`＋`font-size`＋`line-height`＋`letter-spacing` 四項，不是只鎖一個數字
- 合法 fixture 與違規 fixture 都存在，違規版會紅
- LOCK 例外只有在 series／role／selector／四項數值**完全等於版本化 baseline** 時才通過

⚠ 現行 `card-qa.config.json` 的 `locked_exemptions` **只鎖 selector 與理由、沒鎖實際值**——某元素意外縮成 8px，只要落在豁免 selector 仍會通過。這是已知缺口。

⚠ 具體數值（例如註記要 18 還是 20）**未經主持人裁決**，本檔不預先寫死。EP44 的 24／20 是該集 config 的 episode-local 值，不升格成全品牌規範。

內容檢查：

- 不要每一頁都在強調「跟 X 無關」。同一個澄清最多講一頁，其他頁要放正面證據：產品、報價、籌碼、法人、時間窗、驗證點。
- **本週族群榜小圖規則**：週三 `sector_board.actual` 的第一眼要看到具體股票，不是抽象族群。若圖上只有「金融、生技、塑膠」這類分類，沒有代表股 bars，直接判 FAIL。
- 如果圖卡主題是操作獲利，最後一頁應呈現交易結果與紀律，不要寫成防衛性文案。
- 不得捏造持股狀態。使用者沒有現股就不能寫「現股續抱」；權證、現股、追蹤名單必須分清楚。
- 已賣出的標的要明確標 `已下車`；不要讓讀者以為仍在持有。
- 追蹤名單不等於持股績效。對帳單不放平均報酬，內文也不要用等權投組語氣。

Qwen / GLM 文案檢查：

- 封面不夠白話、不夠華人社群感時，讓 Qwen / GLM 只做文案候選，不改資料。
- prompt 必須凍結股票名、代號、數字、交易狀態，並要求它不要變成投資建議。
- Qwen / GLM 給的標題仍要人工檢查：有沒有 AI 味、是否過度防衛、是否和內頁脈絡一致。

### I. 教學卡雜誌式編輯版面 LOCK（2026-07-10 · 匯率×台股教學卡多輪確立 · 用戶「下次別再叼」）

> ⚠ **本節多條為 `planned`，不是「已保護」。** 逐條狀態看 **§Z 規範執行矩陣**；那裡沒標 ✅ live 的，代表**沒有任何東西會擋你違反它**。（§Z.3 治理第 2 條）

> ⚠️ **敘事教學型輪播（估值三把尺 / 匯率×台股 這類「觀念教學」系列）的內頁套這套。** 封面仍走 §G LOCK；對帳單走 §4.6；本節只管教學型內頁（02 起）。核心：**內頁不要每張都「大標置中 → 圖置中 → 字置中」，那＝單調，用戶會嫌。** 要做成「雜誌編輯版面」。

**版面（不對稱編輯感）：**
1. **大標一律齊左、頂天，永不置中。** 這是整組母題。
2. **脊線逐張左右翻面**造翻頁節奏：02 文左圖右 → 03 圖左文右 → 04 題左圖右 → …。folio 恆左上，內容左右交替（翻右卡的 kicker/大標可整組右移，但大標基線縱向仍與翻左卡對齊）。
3. **插畫出血到卡片邊緣被裁**（`.card overflow:hidden`），不是乖乖置中的小圖。
4. 用**分層編輯元素**代替一段置中長文：資料表（Gloock 數字＋標籤＋hairline 分隔）、`border-left:4px` **直角色條側欄**（橘＝正向 mech、紅＝警示 warn）、左掛橘條 **pull-quote**、右上描邊 **data-tab** 當不對稱配重、雙欄對照（中間 hairline 置中固定高、別懸空拖長）。
5. ⚠ **廢止（2026-08-01 用戶：「浮水印一直重疊，不如留韭菜之聲就好」）**：巨型章號 ghost 底紋與「韭菜之聲」浮水印同時出現會互相打架。**只留浮水印，章號 ghost 移除**；頁碼已在 folio 與 meta 兩處交代，不需要第三次。
6. **骨架＝沿用封面版心當網格底盤**（`.layer padding:58/66`、live 寬 948、stage 可用高 ≈880），別自創座標系。內頁用一層 `position:relative` 的 `.stage`，子塊絕對定位；插畫/ghost `z-index:0` 墊底、文字 `z-index:1` 恆在其上。

**垂直重心平衡（用戶會抓「跑版 / 字太靠上或太靠下」）：**
7. 別讓任一塊擠頂（距 folio <40px）或貼死底（footnote 上方無喘息）；別留中段大空洞（沒東西就補一句 pull-quote 或把塊下沉）。
7.1 **閱讀動線要標出來**（2026-08-01 用戶：「受眾會不知道上下看還是左右看」）。內容塊掛 `data-seq="1|2|3"`，CSS `::before` 出 Gloock 橘色序號＋`::after` 出一條 hairline 橫過該塊頂端——雜誌式段落編號，順序即動線。⚠ **序號用絕對定位，掛序號的塊本身必須已是 positioned**；對 static 塊要補 `position:relative`，否則 `::before` 會退到更外層的定位祖先、所有序號疊在同一點（卡 07 `.time-col` 就踩過）。**反過來，對已經 `position:absolute` 的塊不得再宣告 `relative`**，會把它踢回文件流（卡 04 `.flow-board` 因此越界 68px）。 **序號上方要留 ≥ 34px 淨空**；副標折行後會吃掉這段留白（卡 02 副標折兩行就撞上第一個序號），改卡時先確認副標實際行數再定第一塊的 `top`。⚠ 這類碰撞是 `::before` 裝飾層，`check-card-qa` 的溢出／裁字檢查**掃不到**——只能 render 後用眼睛看。
7.2 **資料口徑／免責這類長段落不得放版面中段**，一律沉到 footer 上方獨立一列（`flex:none` 的 `.layer` 直屬子元素，不佔 `.stage`）。放中段會把版面切成兩半、讀者以為內容結束了。
8. 每張**最低內容塊底緣落 ≈800px**；各卡**大標基線統一**（絕對定位 `top≈60`）；pull-quote 一律貼底、與 footnote 間距一致。
9. 座標是手調 →**render 後每張用眼睛看重心**，別只信程式的「文字沒出界」檢查（絕對定位塞不爆 parent、不觸發 scroll 溢出；要另量每個文字塊 `getBoundingClientRect` 是否在 1080×1080 內，插畫/ghost 出血屬預期例外）。

**插畫（純文字＋圖表會被嫌「呆板」· 2026-08-01 三方 R2 對簽改寫）：**

> 舊版只鎖色票、沒鎖畫法，且用了會召喚 flat-vector 填色的「扁平」二字。實證：`匯率與台股` 同一批同 prompt slug 生出 `illo-card2`（墨線雙手，合格）與 `illo-card4`（**實心橘火焰＋灰爐盤，三色填色的剪貼畫**，且渲染在卡3、檔名與卡號已漂）。同規格兩極結果 ⇒ 規格沒約束到畫法。

10. **先分軌（lane），不是所有視覺都交給生圖。** 判準：這個視覺有沒有在宣稱一個可核對的事實？
    - `factual_diagram`（結構／流程／順序／層級／比例／K線／時間軸）→ **deterministic inline SVG，禁生圖**。範例 `投信買盤.html:99,127`、`ep42/循環融資` 五張。
    - `editorial_metaphor`（低風險隱喻）→ AI 線稿 → 去背 → `illoabs` 疊層。
    - `decoration`（紙紋／筆觸／ghost 章號）→ **預設關**，不得拿來代替插畫。
    ⚠ 「低風險」由逐卡命題／禁止推論／確定性簽核決定，**不能靠物件白名單**——局部手勢一樣能宣稱狀態成立。
10.1 **AI 線稿 prompt 硬規格**（`--model qwen-image-2.0-pro`、`--size '1024*1024'`（zsh 要引號）、`--no-prompt-extend`、`--n 4`）：
    - **墨黑 `#23201B` ＝ 線條 only，`outlines only, no fill anywhere`**；燒橙 `#F0501C` ＝ **最多一筆重點筆觸，不得面狀填充**
    - 中等均勻線寬；禁 faint pencil／hatching（會變 AI 素描味）
    - **禁人臉、禁完整人形**（空白臉＝恐怖谷）；可畫手、物件、容器、文件
    - negative 必含：`filled shapes, solid color fill, flat color blocks, silhouette, faces, human figures, faint pencil sketch, hatching, clipart, stock icon, 3D render, isometric, gradient, shadow, text, letters, numbers, logos, watermark, frame, chart, candlestick, brown, muddy color`
10.2 **生圖前填概念合約**：唯一命題／允許物件／允許關係方向／不得讓人推論／事實狀態（已確認·擬議·假設）／版位。
10.3 **三條語意紅線**（安全邊界不是「不含數字」，是「**不得超出已審核命題與同等確定性**」）：
    - **時態對齊**：條件式命題（「觸發才…」）禁用已在承擔的動作意象（握手／托著／扛著），改中性物件。
    - **幾何不得暗示量值**：相對傾斜／面積比會被讀成倍數關係時，改走 `factual_diagram`。
    - **情緒中立**：不得出現可辨識情緒（焦慮／亢奮／壓力）——會放大或弱化文字強度，且現有 gate 完全掃不到。
11. 生完用 Playwright canvas **去背成透明＋自動裁切到主體**（四角取樣背景色 → 距離羽化 alpha → 裁 bbox），透明底直接疊卡片＝**零接縫**（比 `mix-blend-mode:multiply/darken` 乾淨，後者會露色階方框）。⚠ 假設背景均勻且主體不碰角；遇 vignette／陰影／角落主體會留接縫或吃線。
12. **重生紀律（把「生歪就重生」量化）**：一輪生 **4 張**（不准單抽一張就判整條路失敗）；**最多 3 輪共 12 張**（R1 找方向／R2 只修共同缺陷／R3 只收構圖）；候選**必先去背疊進實卡**再看 **2160px 與 240px 兩種尺寸**，不准只看裸素材；三輪不合格 → **停 AI lane 改 deterministic SVG**，輪數上限不是「第三輪就將就」。**製作者不得兼任視覺簽核**：語意 reviewer 驗命題、獨立 design reviewer 驗 AI 味／構圖，兩者都 PASS 才採用。
12.1 **Provenance**〔`CARD-PROV-01` · status: **planned**（未接 runner）〕：`scripts/qwen-image-generate.mjs` 目前只把 prompt 前 48 個 ASCII 字做檔名（`:157`）、JSON summary 不存 prompt／negative／promptExtend（`:250`）⇒ 產線可再跑但**成功版本不可重現**。要補存 model／完整 prompt／negative／promptExtend／候選／淘汰理由／選中 hash／兩位 reviewer。
12.2 **Gate**〔`CARD-ILLO-03` · status: **planned**（未接 runner）〕：`check-card-qa` 目前對插畫零檢查（共用 QA 只把 IMG／SVG 當「這塊有東西」算中段空洞，`tools/lib/card-qa-base.mjs:155`）。`card-qa.config.json` 要加逐卡 `illustrations[]`：`card` / `required` / `lane` / `selector` / `proposition` / `forbidden_inferences` / `asset_receipt` / `semantic_signoff` / `visual_signoff`，缺一 FAIL。
12.3 **插畫要帶文字標籤（2026-08-01 · 用戶「這圖太不明所理」）。** 驗收標準是**一秒可讀**：遮住卡上所有內文，只看插畫，能不能講出這張卡在說什麼。
    - **「無字」是從 AI 生圖時代繼承的約束**（§10.1 negative prompt 列 `text, letters, numbers`），理由是生圖模型會亂拼字。**deterministic lane 不適用**——手寫 inline SVG 的 `<text>` 精確、可 grep、可被 gate 核對。
    - 每張 ≥ 2 個標籤，全部掛 `data-editorial-label="<角色>"`；**沒掛的 `<text>` 一律 FAIL**（繞過 provenance 的字不准存在）。標籤字級 ≥ 14px。
    - 標籤走**縮碼**（角色名、方向詞、條件句），內文走白話句。**卡上已經印出來的數字，插畫不得再畫一次**——EP42 卡 03 的數字帶已有 `35 億／2,500 億／70×`，插畫再做同一組比例圖＝同一張卡講兩次。插畫要畫的是數字說不出的那件事（結構、方向、條件）。
    - **不得畫沒有資料支撐的走勢**。`card-data.json` 只有點值時，只能畫方向（↑↓）不能畫曲線；畫出來的線就是捏造。
    - 橘色語意錨點改驗 **`data-accent-anchor` 群組恰好一個、無漏網橘色元素**（舊版「只准一個 `.accent` DOM node」會逼人把所有橘線塞進同一條 path；一個語意錨點本來就能由數個幾何元件組成）。
12.4 ⚠ **廢止：density／segDensity／tierShare 三條密度 gate（同日立、同日拆）。** 它們量的是墨水不是意思——把一條線拆成 50 段就能灌爆、填滿無意義排線就能過關。用戶連續兩句「插畫極簡到好陽春」→「這圖太不明所理」正是這條假 gate 造出來的：照著它補密度，補出一堆沒有所指的筆畫。**假訊號比沒有訊號更危險。** 三方確認：「有意義」是認知結果不是視覺屬性，任何純幾何度量都能被 fake，舉不出誠實的 proxy。改用 `labelCount ≥ 2` — 仍是 proxy，但至少換到「意思」那個維度。多尺度語意細節仍靠 render 後逐張看圖。

**文案角度（帶散戶「好用」，不是 pro 級 caveat）：**
13. 受眾是沒空盯盤的散戶。講「**這是最方便的單一觀察角度、看一個數就抓大方向**」；把「其實有很多因素影響／別只看它」這種嚴謹但書**降級**到最後的誠實頁，別當某張的主訊息。
14. 每張教學卡結尾**明確 bridge 到下一張**（例：卡4→「下一張看它站在哪一區」），且「只要對核心概念有感就好」，別把一張塞滿。

**署名 / 防盜：**
15. **內頁 folio + 封面浮水印都用「韭菜之聲」**（不是主題字）——常有人盜圖轉 LINE 群，浮水印要能當署名（opacity ~.06 可辨識但不搶版）。

**禁止（本輪明確否決）：** 中文首字下沉 drop-cap；每卡都放巨型數字當英雄；圓角 `rgba` tint「app 皮膚」盒（改直角色條側欄）；把嚴謹 caveat 當教學主訊息；插畫用 blend 硬融（改去背透明）；**面狀填色的插畫（＝剪貼畫）**；**紙紋／手繪標記層預設開**（`z-index` 蓋在內容上、整層旋轉會動到字緣與縮圖可讀性，且檔案膨脹約 14×）。

**改教學卡自檢（接 §F）：** □ 大標齊左非置中 □ 脊線有左右翻面 □ 插畫分軌正確（事實結構走 SVG）□ AI 線稿零填色·無人臉·時態與文案一致 □ 遮住內文只看插畫講得出這張在說什麼 □ 標籤全掛 data-editorial-label □ 插畫去背透明有出血 □ 無圓角 tint 盒 □ 每張最低塊底 ≈800、無擠頂/貼底/中段空洞 □ 有 bridge 到下一張 □ 浮水印＝韭菜之聲 □ render 後逐張看圖（含重心，非只看有無出界）。

**流程**：整組版面「定方向 / 把關」級的大改走三方 workflow（發散多套雜誌範式 → 評審 → 收斂藍圖），Claude 落地＋逐張看圖迭代；明確指令的文字微調直接改＋看圖即可。權威 generator 參考：`docs/self-media/podcast/匯率與台股/gen.mjs`（`.stage` 絕對定位 + `.ghost`/`.kick`/`.h1`/`.stats`/`.pull`/`.side`/`.two`/`.nowtab` 雜誌元素）+ `trim-illos.mjs`（去背裁切）+ `shot.mjs`（QA：文字出界 + 破折號）。

## §Z 規範執行矩陣（做卡前看這裡 · 2026-08-02 三方定案）

> **立此節的原因**：2026-08-02 一輪內違反 9 條已白紙黑字寫下的規範，其中 **8 條靠用戶的眼睛抓到，只有 1 條（禁破折號）被 gate 擋下**。同一輪裡**有 gate 的規則一條都沒被違反**。
> 結論不是「要更用心」，是 **規範寫在散文裡，產出當下不會重讀它**（承 CLAUDE.md 鐵律 15：散文 SOP ＝延後的決策）。
> ⚠ Codex 的限定：**「錯的是把散文當執行機制，不是散文本身」**——散文仍負責意圖、例外與人審 rubric。

### Z.1 執行等級

`BLOCK` 不過不出卡（接在 runner 上，會中止流程）｜`WARN` 出卡但紅字提醒｜`MANUAL` 由簽核人判定，工具不管

### Z.2 矩陣

| ID | 規範 | 執行方式 | 等級 | 狀態 |
|---|---|---|---|---|
| `CARD-RHYTHM-01` | 多圖卡色彩節奏淺→…→深，前頁一律 cream、深色只准最後一張（§4.1） | EP46 起共用 `check-card-qa` 讀每張 `.card` 的 computed background 與可見四角；多張分檔時必在 `card-qa.config.json.rhythm_groups[]` 明列 `id`＋有序 `htmls[]`，真正單卡則列 `standalone_html[]`，禁止靠資料夾／檔名猜群組 | BLOCK | ✅ live · 合法／末頁同色／提早深色／跨目錄一頁一 HTML／partial group／未宣告單卡／div、pseudo、img 不透明覆蓋 mutation 驗過；真正單卡 N/A |
| `CARD-COVER-01` | 封面大標必須點名個股（§G）；`weekly_event_review` 即使是多事件卡，也必須點名一檔本期已選台股 | `lint-deliverable` 規則 11；事件後續另由 `editorial.cover.headline_subject` 綁定 selected 台灣 event、個股名／代號與 evidence claim，headline 未含該股名即 fail-closed | BLOCK | ✅ live · 合法／漏 subject／未點名個股 mutation 驗過 |
| `CARD-COVER-02` | **封面停留命題不得只是題材分類**：current 主標、具體利害、觀眾問題與淘汰的平淡候選都要留證據（§G） | EP46 起 `check-card-process` 要求四行具名 finding；缺任一行即 FAIL。Reviewer 仍須實看 current 1080／240px，機器只驗收據完整，不假裝判斷「吸睛」 | MANUAL·收據 BLOCK | ✅ live · missing-field mutation |
| `CARD-WEEKLY-H1-01` | `weekly_taiwan_watch` 封面 h1 固定逐字為「每週台股大小事」，明文豁免 `CARD-COVER-01/02`；`weekly_event_review` 仍用本期動態主標（§4.3） | scope profile 固定 `coverHeadlineMode=series`；validator exact equality；EP50／EP999 與兩 scope regression；visual lock 阻擋 dynamic class／override 與 specificity selector 旁路 | BLOCK | ✅ live · 固定主標、動態主標拒絕、未來集數、跨 scope 與 selector mutation |
| `CARD-COPY-01` | 禁破折號 | `lint-deliverable` 規則 4 | BLOCK | ✅ live |
| `CARD-COPY-02` | 已知「台灣人看不懂」句型（給錢看／N×／大盤自己跌…） | `lint-deliverable` 規則 10 · **白名單** | BLOCK | ✅ live · 每被抓一次加一條 |
| `CARD-ILLO-01` | 插畫線寬階梯、≥2 標籤、無未標記文字、單一橘色錨點 | `ep<N>/*/shot.mjs` | BLOCK | ✅ live |
| `CARD-COPY-03` | AI 文案病 §13.5A 說教收束／B 框架開場／E 否定式開頭 | `lint-deliverable` 規則 10、14b、13.5E（E 用 class 錨定只驗區塊起手，句中對比否定不誤殺） | BLOCK | ✅ live · mutation 驗過 |
| `CARD-COPY-04` | AI 文案病 §13.5C 疊格言／D 工整對仗、§13.5F 自我指涉 | **收據制**：`check-card-process` 逐項要填發現，空白 FAIL | MANUAL·收據 BLOCK | ✅ live |
| `CARD-COPY-05` | 禁解釋製作過程（「那兩檔在另一份卡」） | **收據制**：同上 | MANUAL·收據 BLOCK | ✅ live |
| `CARD-CARRIER-01` | 週更事件 carousel 公開卡面直接寫判斷，禁「我／我們」重複自稱；Podcast 口播不在 scope | `weekly-taiwan-watch.mjs` 依 `scope_id` 掃 cover／slot 公開欄位，profile 釘住 preview label；mutation 同時驗 weekly 兩 scope 與 Podcast 邊界 | BLOCK | ✅ live |
| `CARD-STRATEGY-PRIVATE-01` | hybrid 「下週族群表態」公開卡只給名單、實際表現與結論；選股維度、精確門檻、容量／現金席、「尺」與錄後改尺製程是內部策略資產 | `check-card-qa.mjs` 掃 rendered opening／forecast surfaces（含 CSS generated content），並對 hybrid `.rule`、全部 `.q-sig`／`.q-cash`、`.quad-take`、`.ruling-disclosure` 做結構斷言 | BLOCK | ✅ live · legacy 規則顯示邊界及文字／結構 mutation 覆蓋 |
| `CARD-ILLO-02` | 生歪就重生：一輪 4 張、最多 3 輪（§I 12） | **收據制**：要寫跑幾輪、留哪張，或 n/a | MANUAL·收據 BLOCK | ✅ live |
| `CARD-PROC-01` | 動手前必 audit 既有成品，不得 invent | **收據制**：`audited[]` 必須列**真的存在的路徑**，只寫「有查」FAIL | MANUAL·收據 BLOCK | ✅ live |
| `CARD-PROC-02` | 設計／文案定案不得 solo（鐵律 7） | **收據制**：`reviewers[]` < 2 個名字直接 FAIL | MANUAL·收據 BLOCK | ✅ live |
| `CARD-DISCLOSURE-01` | ledger 的公開更正預設逐筆印出；卡面抑制必須具名、具日、具理由且不靜默 | `gen-weekly-scorecard`／`verify-weekly-scorecard` 讀 episode-local `correction-display-decisions.json`；無紀錄少印即 FAIL | BLOCK | ✅ live · mutation #37-#40 |
| `CARD-COPY-06` | **卡面／字幕禁內部 token**：renderer、receipt、agent、round、程式檔名、QA 流程詞。需 token boundary 與 Unicode-aware 正規化（NFKC、去 Cf、lowercase），並掃 DOM／SVG／pseudo／alt／aria／title／caption／subtitle | 應接 `lint-deliverable` 具名清單（regression guard，非通用偵測器） | BLOCK | ⚠ **planned**（EP44 三處由人工抓到；`_v\d` 無 token 邊界會誤傷合法版本揭露，`\w` 抓不到 Unicode 變體，現行 checker 只掃 innerText） |
| `CARD-CLAIM-01` | **卡面每個因果／結構性宣稱必須指名可驗的工具或欄位**；文字與 scanner／definition contract 不一致即 FAIL | 綁 artifact hash 的人審收據 | MANUAL·收據 | ⚠ **planned**（EP44 卡①「③④ 沒訊號就留白」是錯誤因果，regex 治不到，只能靠收據問驗證路徑） |
| `CARD-AUD-01` | **每組卡必須對得上自己 resolved 的 audience brief**：episode 層 `audience_version`／`entry_state`，加該系列 `named_subject`／`current_conflict`／`stock_or_financial_payoff`／`next_public_checkpoint`，六欄齊備且與卡面一致（欄位定義見 `audience-and-tone.md` §11）。EP48 起每個 current 卡面系列都必須明文宣告 `audience_binding=episode|override`，不得靠漏 `planned_outputs` 或缺欄 fallback | `check-card-process` 對 declared scopes ↔ current HTML／HTM／PNG／JPG carousel 系列做 exact coverage，依 scope resolve 四欄，再綁 current `audience-brief.json` 與三份 canonical SHA-256；override 四欄逐欄非空且不得只是 episode 值的空白／標點／符號變體。每個 receipt scope 仍必 audit 四份原檔、填具體 finding並由兩名 reviewer 實審，brief 漂移即 FAIL | MANUAL·收據 BLOCK | ✅ live · positive／nonexistent-scope／missing-binding／mismatched-episode-blocked／PNG-only／normalized-copy／brief-drift／legacy fixture |
| `CARD-STATE-01` | **發布狀態機** `DRAFT → SEALED → PUBLISHED(v1) → CORRECTED(v2…)`：DRAFT 可自由改；SEALED 發生 drift 即撤銷 seal 並要求重 render＋freeze；PUBLISHED 永久不可改，只能 append 完整 vN+1 | `verify-published-calls` 擋 frozen HTML identity 與各 PNG artifact SHA 不符；`mark-published` 蓋章前擋舊 snapshot | BLOCK（部分） | ✅ live 的是 **artifact identity**（非 source closure、非可重現性）／⚠ 實際 IG 上傳可能發生在 `mark-published` 之前，該缺口未擋 |
| `CARD-SOURCE-01` | **source closure**：`card-data.json` 的 `generated_from` 遞迴解析到 immutable raw source，missing／stale／cycle 即 FAIL | 尚無 runner（現行 receipt 只鎖 `card-data.json` 自身） | ⚠ **planned** | EP44 實證 `card04-draft.md` 宣稱 `221b40…`、實算 `113baa…` |
| `CARD-REPRO-01` | **deterministic rerender**：固定 Node／browser revision／字型 hash／locale／timezone、network-off，連續重畫兩次 canonical DOM 與 decoded RGBA 相同才算可重現 | 尚無 runner | ⚠ **planned**／WARN | raw PNG bytes 受壓縮與 metadata 影響，不可直接當比較基準 |

### Z.3 文件治理四條（Codex 提 · 防止本節變成第 10 條散文）

1. 每條規範必有 `id / scope / 斷言或人審問題 / owner / status`。沒有 id 的提醒不算規範。
2. **沒接進 runner 的一律標 `planned`，不得寫成「LOCK」或「已保護」。** 文件層的假訊號跟 code 層一樣危險。
3. 自動規則**必有合法與違規兩側 fixture**（mutation witness），只有單側的不准標 live。
4. 已知句型白名單**明寫是 regression guard**，不得冒充通用偵測器。

### Z.4 什麼配當 BLOCK（Codex 的六條前提）

selector 明確 · FAIL 就是真錯 · 合法變體誤殺低 · 修法局部明確 · **不容易靠堆 DOM／筆畫灌分** · 有人維護測試。

**六條缺一 → 只能做 WARN、已知實例 guard 或人審。**

⚠ **Goodhart 反例（同日立同日拆，留著防再犯）**：density gate 量到的是墨水不是意思，加無意義線段反而更容易 PASS，照著它做把插畫做成看不懂。替代的 `labelCount ≥ 2` 也只證明有兩個標籤，**不證明看得懂**——它是往「意思」那個維度靠一步，不是解決。

### Z.5 為什麼不再加一份 checklist

repo 已經有 §F 圖卡自檢，照樣漏。Qwen 的診斷：**checklist 在產出「之後」跑，作者已經做完所有決策，打勾只是回憶確認。** 要有效必須把規範編譯進**產出當下**看得到的地方（產生器樣板、gate 訊息、fail-closed 的預設值），不是另開一份文件。


### Z.6 收據制：把「只能靠人」變成留得下證據的人審（2026-08-04）

`tools/check-card-process.mjs`，每個 artifact 資料夾一份收據；有 HTML／HTM 時綁 source SHA-256，
PNG／JPG-only 時直接綁圖片，綁定檔一改就失效（跟 `check-visual-signoff` 同型）。

**它問「做了什麼」，不問「有沒有做」**——Qwen 的診斷：checklist 在產出**之後**跑，作者已經做完所有決策，打勾只是回憶確認。

反橡皮圖章三條，每條都有 mutation witness：
- `audited[]` 必須列**真的存在的路徑**，至少一條。只寫「有查過既有 pipeline」→ FAIL
- `reviewers[]` 經 NFKC、去不可見字元、收斂空白與 lowercase 後至少兩個不同名字 → solo 直接 FAIL
- 五個人審項每項都要填，**空字串 FAIL**；沒發現就明寫 `none`／`n/a`

`items[<id>]` 的新格式是 `{ "status": "pass|blocked|n_a", "note": "...", "blocker_ref"?: "..." }`。
`pass`／`blocked`／`n_a` 都必須有非空 `note`，`blocked` 一律讓整份 receipt FAIL 並印出 note；
`n_a` 只准用在明文允許 deterministic 圖卡不跑 AI 生圖的 `CARD-ILLO-02`，不能拿來自助豁免
`CARD-AUD-01` 等每 scope 必審項。現存 EP42–EP47 字串型 item 維持可讀，但每個 scope 都印
`WARN_CARD_PROCESS_LEGACY_STATUS` 與 count；總 gate 也必須保留這個 machine warning。EP48 起拒收字串，
而 `--init` 從現在起只產 `{ "status": "blocked", "note": "" }` 的 safe-red placeholder，
不再製造新的 legacy receipt。

⚠ 收據**允許也要求誠實地記錄自己沒做到**；但未解決的失敗必須填 `status: "blocked"`，gate
維持紅燈。`note` 留下可查紀錄，不能把「有寫失敗」誤填成 `pass`；修完並由 reviewer 重驗後才改綠。

### Z.7 已進 append-only 鎖的卡一律豁免 lint

卡 HTML 指紋被 `published-calls.json` 釘住之後就不能改，規則對它報紅只會製造**永遠修不掉的紅燈**，
而修不掉的紅燈會訓練大家忽略紅燈（Codex 2026-08-02）。`lint-deliverable` 自動豁免這類檔，
並在 PASS 訊息印「豁免已鎖卡 N」——**不靜默跳過**。

## 4.6 每週對帳單格式 LOCK（2026-06-23 · 因 主筆 做錯一整版而鎖死）

> ⚠️ **做對帳單前必先開 `docs/self-media/podcast/ep28/EP28-每週對帳單.jpg`（或最近一張）逐項比對 + 讀本節。** 歷史教訓：主筆 沒開既有對帳單、憑抽象 spec + tracking-universe 的「主攻/Watch」內部標籤腦補，做成 3 張 1:1 + 自創「分級回顧」卡,整版格式錯。根因＝把**內部追蹤分類**當成**對外對帳格式**。

**鐵則：**
1. **版面 = 1 張限動長卡**（`1080×1920`，9:16），不是多張 1:1。上下各留 250px 避開限動介面；標題「每週對帳單」(重宋體 + 橘色左 bar)。
2. **分組 = 按「來源/貼文」**,**不是按主攻/Watch**：固定三組（依 tracking-universe 三來源）——
   - 下半年 A 級（來源:下半年 A 級飆股）
   - NVIDIA / AMD 真重疊（來源:來台投資供應鏈交集）
   - 創意供應鏈 / 創意圖卡（來源:創意 ASIC 供應鏈）
   每組標頭 = 組名 + `貼文 M/DD` + `來源:…`。順序新貼文在上。
3. **起算口徑 = 隔日開盤起算**：報酬 = 截至日收盤(adj 還原) ÷ **貼文日的下一個交易日開盤**(adj) − 1。**重複點名只算最早那次**（緯創在真重疊 5/25 + A級 5/28 → 起算用最早 5/25 隔日=5/26,顯示放 A級組,標 `真重疊｜A級` tag）。
4. **截至日 = 每週二收盤**（奎叔週三錄製前的週二收盤價）。標「截至 YYYY/M/DD」。
5. **不顯示平均報酬**：這是追蹤名單，不是等權投組；圖卡只放紅綠數、最強、最弱與逐檔報酬，避免被誤讀成實際組合績效。
6. **持倉揭露**：奎叔實際建倉者標 `持倉` badge（外框 pill）。footer 兩行：①`持倉 ＝ 我已自行建倉的部位,利益揭露、非買賣建議,進出與停損紀律見本集 Podcast` ②`未扣成本 · 陪跑非帶單 · 過去績效不代表未來 · 非投資建議`。若本期才補知悉「前一期截止日前已發生」的進出，不能只改 badge／ledger；本期卡或稿預設必有可見的 `更正｜…`，同時交代事實日與補揭露日，舊卡維持已出貨原貌。若奎叔明確裁定卡面不印，必用 episode-local `correction-display-decisions.json` 逐筆記 `event_id / decided_by / decided_on / reason`；`gen` 與 `verify` 都要具名印出抑制摘要，無紀錄少印仍 FAIL。
7. **組內順序照既有卡**,不自行重排。漲橘跌灰。**字型 = 黑體 Noto Sans TC 900（標題/族群名/股名/報酬數字全黑體）——對帳單自己一套,不是 §4.5 個股卡的重宋體+Gloock!**（教訓:主筆 把個股卡的 serif+Gloock 套到對帳單,被抓兩次:先整版格式錯、改對格式後字型又套錯系統。對帳單=資料記分卡=黑體;個股/估值卡=敘事=重宋體+Gloock,兩套別混。）
8. **禁止**：不要自己加「分級回顧 / 主攻 vs Watch」卡或任何 tracking-universe 內部 status 的對外呈現——那是內部分類,不是對帳格式。
9. **驗證**：數字要驗「格式/口徑對不對」(對照既有卡同日重算),不是只驗「自己跟自己算一致」。權威 generator：`weekly-scorecard-2026-06-23/gen.mjs`。
10. **長卡必量 overflow,不准只看縮圖**（2026-06-23 教訓:對帳單長卡 footer 被 `overflow:hidden` 切 61px,我只看縮圖沒抓到）。render 後必跑 Playwright 量 `layer.scrollHeight` vs `clientHeight`(或 legend `getBoundingClientRect().bottom` vs 卡高),**overflow 必為 0 且 footer 留 ≥25px 底邊距**才算過;並 crop 原圖底部(非縮圖)用眼睛確認 footer 三行(持倉 pill 置中 / 說明 / 免責)完整沒切。縮圖會把底部跑版糊掉。

## 5. 生成 pipeline

```
transcript.md → classify(依日期+內容) → fetch/compute 市場資料 → 寫 data snapshot
  → 填 template slot → Playwright render → 匯出 docs/epXX-圖卡/
```

- 模板拆 `templates/*.html`（共 4 封面型 + 內頁型），每張圖一個 JSON data。
- 命中率帳本 `sector-predictions.json`：每筆 frozen 預測 + settlement（開獎只能填 settlement，禁止回頭改預測）。奎叔以後不用記上週五講了啥，系統自動開獎。
- 最小落地順序：① `sector-predictions.json` + `sector-snapshots/` ② 族群榜 actual/forecast/review 三模板（週三週五 loop 核心）③ 對帳單封面（EP28 表格改內頁）④ 個股解析 template 化。

### 5.1 Qwen / GLM-5.2 文案覆核呼叫規範（2026-07-08）

> ⚠️ 用戶要求：以後要讓 Qwen 切到 GLM 想華人文案時，**不要再猜 model 名稱**，也不要等 30 秒沒回就換模型。
>
> 同一口徑已同步到：`claude.md`、`docs/AI_COLLABORATION_GUIDE.md`、`docs/runbooks/qwen3-6-plus-call.md`、deprecated `docs/runbooks/qwen-plus-direct-call.md`。

**正確呼叫：**

```bash
/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/qwen -m glm-5.2 -p '...'
```

可先跑短測：

```bash
/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/qwen -m glm-5.2 -p '請只回答：GLM5.2 OK'
```

**不要用：**

- `-m glm`
- `-m glm-4`
- `-m glm-4.5`
- 沒確認 provider 就猜別名

**設定口徑：**

- model id：`glm-5.2`
- provider：`openai`
- baseUrl：`https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1`
- envKey：`BAILIAN_TOKEN_PLAN_API_KEY`
- security auth：`selectedType = openai`
- 查設定看 `~/.qwen/settings.json`，但**文件/回覆禁止貼 API key**。

**等待規則：**

- GLM-5.2 很慢。短測可能要等 2 分鐘以上；正式文案 prompt 也可能 2-5 分鐘才回。
- 第一次 `exec_command` 用 `yield_time_ms: 30000` 後如果沒有輸出，不代表失敗。
- 繼續用 `write_stdin` 每次等 60 秒輪詢；正式 prompt 至少等 5 分鐘或等到明確 API error，再判定失敗。
- 不要同時開多個 GLM 請求。若中斷過，先檢查殘留：

```bash
ps -axo pid,etime,command | rg 'qwen|glm' | rg -v rg
```

**圖卡文案 prompt 原則：**

- 固定數字、股票名、交易狀態，明講「不要改數字、不要喊盤」。
- 要求輸出：封面候選 3-5 組、最推薦一組、六張卡的 `page-title / page-sub / quote`。
- GLM 結果只能當文案候選；套版前仍要用本規範檢查：IG 小圖可讀、口吻像奎叔、沒有投顧報告腔、沒有 AI 式「不是 X 而是 Y」濫用。
- 若使用者要求「跟 Qwen 討論」，回報時要能說清楚 Qwen 負責哪一段：封面鉤子、內頁順序、hostile QA、或語氣修正。不能只把 Qwen 當背書。

## 6. 奎叔拍板（2026-06-20）

1. **對帳單追蹤池 ＝ `docs/podcast/tracking-universe.md`**（既定追蹤池，非「持倉 vs 模擬」問題；該檔為唯一權威清單、PR 才能改）。**成員與檔數一律現讀該檔，本文不複述**——原本這裡抄了一份「三組來源去重 10 檔」的名單，2026-07-27 營邦 3693 結算退出後就過期了（本段自己寫「不另列清單避免兩份打架」卻列了一份，正是它打架的原因）。三組來源的**分類**仍成立：創意圖卡 ／ 真重疊 ／ 5-28 A 級，緯創 3231 雙來源需去重。奎叔實際建倉者標 `持倉` badge；利益揭露、非買賣建議。
2. **附屬格式兩個都加**：`stock_monthly_review`（個股月考）+ `quote_meme`（迷因/金句卡）。
3. **Hook 句 = AI 生草稿、奎叔微調**（不全自動、不純手寫）。

## 7. 後續

- 待做：建 `templates/*.html` + `render-template.mjs` 通用渲染 + `sector-predictions.json` schema + classify 邏輯。
- 族群分類 taxonomy 需自建（FinMind/TWSE 沒有現成「奎叔族群」分組）——預測榜與實際榜共用此 taxonomy。
