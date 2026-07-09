# 韭菜之聲 Podcast 圖卡格式系統（cover 規範 + 每週節奏 + 預測命中 loop + 生成 pipeline）

> ⚠️ **local-only · 不進 git / 不上 VM**（用戶 2026-06-20）。本檔是 podcast **內容規劃**，已 gitignore、不放進專案決策日誌（避免污染專案進度）。用專案能力（FinMind / tracking-universe / render）產出，內容留本機。入口：`docs/self-media/podcast/INDEX.md`。

- 日期：2026-06-20
- 狀態：內容規劃（多輪收斂 + 奎叔拍板 3 項）· **非專案 decision**
- 來源：用戶從 EP28/29/30 歸納固定格式，要求制定封面規範與每週節奏
- 多輪提案彙整：`.tmp/podcast-format-system/proposals.md`
- **統整入口**：`docs/self-media/podcast/INDEX.md`（內容製作、圖卡、各集成品的單一地圖）

---

## 0. 與既有 `docs/podcast/` 系統的關係（先讀，避免重複）

本決議是**圖卡（社群輪播）層**的格式規範，**疊在既有 podcast 系統之上、不取代它**：

| 既有權威文件 | 管什麼 | 本決議的關係 |
|---|---|---|
| `docs/self-media/podcast/production-guideline.md` | 節目**逐字稿/音檔**製作（固定三段：大盤週報／10 檔追蹤／持倉動作、tone、工作流） | 圖卡從逐字稿衍生；三段內容 → 對應圖卡格式 |
| `docs/podcast/tracking-universe.md` | **唯一權威 10 檔追蹤池**（label/估值法/status/下車訊號，cron/dashboard 讀它，PR 才能改） | 「每週對帳單」圖卡標的池**直接讀此檔**，不另立清單 |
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

**關鍵決定**：「下週預測榜」是 `sector_board` 的時間變體，**不獨立成第 4 家族**——預測榜與實際榜必須共用同一套族群分類、排名欄位、命中率結算規則，拆開會資料重複、命中率各說各話。

## 2. 每週節奏（一週 2 集，深度＋數據綁同天，避免純數據疲乏）

| 發布日 / 集 | 定位 | 固定圖卡 | 可選 |
|---|---|---|---|
| **週二** | 十檔追蹤清單更新 | `weekly_scorecard` | 深講某檔時預告週三 podcast 會補 |
| **週三** | 開獎 + 實際輪動 | `sector_board.actual` + 開獎(上週五預測命中 x/3) | 逐字稿深講某檔才加 `stock_deep_dive` |
| **週五** | 預測 | `sector_board.forecast` | 本集主軸是一檔股票時 `stock_deep_dive` 可為主輪播 |

- `stock_deep_dive` **不硬性每週**，逐字稿真的深講一檔才生（否則湊數）。
- 月底那集的 `weekly_scorecard` 併入 `stock_monthly_review`（個股月考回測）。
- **不要混卡**：週二發「十檔追蹤清單／每週對帳單」，週三發「本週輪動／族群榜」。週三 podcast 可以口頭引用十檔，但圖卡主視覺不要再把十檔表塞進輪動榜。
- 週三 `sector_board.actual` 不能只列漲幅排行，至少要有三欄：`噴上來的族群`、`為什麼噴`、`後續力道/驗證點`。
- 週三 `sector_board.actual` 要像 EP31 / EP33：一句主結論 + 排行 + 後續驗證。不能只有「漲幅表」，也不能把十檔對帳單塞進週三輪動圖。
- **週三本週族群榜格式 LOCK（2026-07-08 EP35 反例）**：預設是 EP31 / EP33 那種**單張代表個股榜**，不是大類股摘要。畫面主體必須是「個股名 + 族群 tag + 橘/灰 bar + 週漲跌%」，用代表股承載輪動，再往上收斂成族群結論。禁止把主視覺做成 `生技 / 金融 / 零售 / 塑膠 / 零組件` 這類大分類卡；那會讓口播也變成含糊的族群答案。
- 正確回答順序：`泰宗 / 禾榮科 / 藥華藥` 這種代表股 → `生技先噴`；`凱基金 / 聯邦銀 / 元大金` → `金融承接`；`金山電 / 信昌電 / 信驊` → `被動 / 高價半導體壓力`。不能反過來只寫「生技、金融、電子」。

## 3. 預測 → 開獎 loop（凍結 + 誠實）

```
週五(N) 收盤後：產 sector_board.forecast，frozen prediction_id（top3 族群 + 理由 + 觀察股 + 資料時間）
週三(N+1) 收盤後：產 sector_board.actual + 開獎，吃同一套族群分類比對
```

- **結算窗誠實**：週五→下週三只有 ~3 個交易日。圖上可叫「下週預測榜」，但帳本欄位寫死 `evaluation_window = Fri close → next Wed close`；**禁止結算時偷換成整週挑漂亮數字**。（可另存 `final_check = next Friday close` 但主命中率固定用週三開獎。）
- **命中規則（拒灌水）**：週五只預測 **top3**；命中 = 實際榜進**全市場 Top5**（`hit@5` 主規則）**或**漲幅贏 TAIEX 同期 ≥ 2pp（alpha 輔）。主標只顯示嚴格 `hit@5 = x/3`，擦邊(top10)不算。
- **累積戰績**：輪播末頁「近 N 週命中 X 次／勝率 X%」等寬進度條，**敢秀真實勝率**（真 40% > 灌水 90%）。
- **預測失準當內容**：連續失準就做一期「奎叔覆盤：這週被巴，問題在哪」——散戶最怕裝神，認錯反而圈粉。

## 4. 封面規範（共用 DNA + 各格式 slot）

共用 DNA：cream `#F4EEE1`／ink `#23201B`／主橘 `#F0501C`／micro `#A99A86`／gloss `#6F665B`／line `#D8CDBA`；**漲橘跌灰**；重宋體(Noto Serif TC 900)大標 + **Gloock 展示數字** + Plex Mono/PlexMonoB 標籤；頂列「韭菜之聲 EP.NN · 主題 · 截至X/XX · 頁碼」；淡浮水印；底列「觀念分享 · 非投資建議」。**對帳單與族群榜要補獨立封面**（目前打開就進表，社群第一眼要主結論）。**完整字型/色票/字距/render 契約見 §4.5（DESIGN LOCK），改卡前必照它。**

- **個股解析封面**：`stock_name`(巨大)·`code`·`industry_tag` pill·`lead_sentence`(母題口吻「高檔，我不追漲最兇的…」)·`headline`(橘)·`kpi×1-2`·`asOf`。內頁序：發生什麼 → 核心數字 → 比較尺 → 下車門檻。
- **對帳單封面**：巨大 `net_summary`(如 3紅7綠)·最佳`best`/最差`worst` ±%·`period`(對帳期間)·`scope_label`·`headline`·`disclosure`；表格移第 2 頁。**不放平均報酬**，避免追蹤名單被誤讀成等權投組績效。
- **本週族群榜 actual**：預設用 EP31 / EP33 單張表格型代表個股榜；`headline` + `top代表股` + `sector tag` + 橘/灰 bar + `rotation_note` + 底部驗證點。若另做 carousel，封面不能取代代表個股排行，第二張以前必須回到個股榜。
- **下週預測榜封面**：同版型、語氣轉未來；`prediction_id`·`evaluation_window`·top3 預測+理由+觀察股；視覺加**虛線/問號**暗示「未發生」，與本週榜一眼區分。

### 4.1 「下週族群風向」系列 LOCK（2026-07-03 用戶定案 · EP34 起）

> 用戶：「封面標題跟 EP32 一樣，大家在 IG 看到馬上知道是下週族群預測」。三方（Claude/Codex/Qwen）合議 spec，紀錄 `.tmp/ep34-plan/cover-*.md`。權威範本＝`ep34/下週族群風向/下週族群風向.html`。

**鎖死（每集不變）**：
- 封面主標＝`下週<br>誰先表態？`（Noto Serif TC 900 / 140px / line-height 1.1 / letter-spacing 4px / 版位固定）。**不改字**（不換「誰接棒/誰延續」）。
- 浮水印：封面`風向`·開獎`開獎`·矩陣`籌碼`·排行`表態`。封面 footer＝`觀念分享 · 非投資建議 · 看籌碼方向，不是買進排序`。
- 色彩節奏：淺→淺→淺→深（排行頁獨占深色收尾）。top bar 格式`韭菜之聲 EP.NN · 下週族群風向`＋`截至 M/D · X/4`。

**每集變**：kicker、副標（兩行內、只橘一個關鍵短語）、EP 編號、日期。
**kicker 半鎖公式**（Qwen）：`〔主導力量＋時間窗＋動作＋數字〕之後`（例「外資兩天倒 1,668 億之後」）。鎖：句尾`之後`＋必含一個數字＋≤14 字。不鎖主角句式（連 3 集同主角要換，防膩）。

**頁序固定＝封面 → 上週開獎 → 籌碼矩陣 → 觀察排行**（proof-before-promise：IG 第 2 張是留存決定點，先對答案再開新預測是本系列 vs 喊盤帳號的護城河）。

**開獎頁 LOCK**（每集必配，§3 預測→開獎 loop 的視覺化）：
- 淺色卡＋表格式（三欄：上週 call／本週實際／判定），上週每一條 call 全數攤開，**禁止精選**（只放命中=cherry-pick）。
- score strip：`N 大中 · N 中 · N 失準 · N 續用`（大數字 Noto Serif 900；大中橘/失準灰）。
- 判定 badge 用中文 pill（不用 ✓✗）：`大中`橘底/`中`橘框/`失準`灰底（不用紅，避免情緒化）/`續用`線框。
- footer 口徑必含：`EP32 圖卡 frozen call 逐條驗證 · 本週實際窗 · 失準項目不回頭改寫`。
- m-note 必帶誠實句（例「失準的不遮，才知道下週怎麼修」）。
- **週間下修規則**（2026-07-03 用戶裁定，EP34 ABF 案例）：某條 call 若在週三集已**公開**改口（喊過高/下車/降溫），開獎以**最後一次公開表態**判定，badge 標 `下修`（灰框 pill），實際欄註明「週三喊 X，本週 Y」。frozen 原則不變（不回頭改寫上週卡），但不懲罰週間誠實更新——修正軌跡本身是內容。
- **排行頁組織原則**（2026-07-04 用戶定調）：排行卡回答「**下週籌碼在哪一種盤**」。用**手×價四象限**排序。**不放「對上週變動」標記**（曾做 續/降層/反轉 chip 被用戶否決：meta 資訊不屬於答案欄）；跟上週的對照由開獎頁負責。
- **⚠ 全市場籌碼掃描鐵律（2026-07-04 升級 · 因 EP32＋EP34 兩集都只掃上市、用戶抓「你們真的掃過上市上櫃所有個股嗎」）**：籌碼榜/矩陣/排行的資料底，**必須是全市場逐檔掃描，含上櫃**。
  1. **含上櫃**：TWSE **T86 只有上市**。必加 TPEx 上櫃三大法人（或 FinMind `TaiwanStockInstitutionalInvestorsBuySell` 一次涵蓋兩市場）。foot 註明「上市 N＋上櫃 N」。**只寫「T86 全市場」= 說謊，那只是全上市。**
  2. **雙手同向才算佈局/流出**：「合計買超」會被**外資↔投信對砍**製造幻覺（金融季底作帳典型：外資買投信賣、價還跌 −10%）。列「悄悄佈局」「流出」前，必拆外資/投信兩腳，**要求同向**；反向的另立「對砍/分歧」層，不當佈局。
  3. **相對日均量排序＋流動性地板**：用「淨買/五日日均量」排序（非絕對張數，否則大型股洗掉小型真吸籌）；設日均成交額地板（如 ≥0.5 億）濾掉力鵬/力麗式微型投機噪音。
  4. **TDCC 大戶分散驗證**：悄悄佈局候選須用 TDCC 集保股權分散表（免費官方、每週）驗「>400 張大戶比是否上升」，大戶降/散戶升 = 降級。分點主力站多要登入/擋爬蟲，TDCC 官方就夠。
  5. **佈局盤可能是空的，不准硬湊**：出貨週（外資大倒）常**沒有乾淨的悄悄佈局**。掃完是 0 就誠實改「三種盤：流出／追高／對砍」，**不得為填格子而把對砍/追高包裝成佈局**（＝製造明牌，違反非投資建議）。已漲 >+20% 的標「追高」，不放暗示下週機會的位置。
  6. **每個數字錄前重拉當週窗**：禁止沿用上一集/舊窗的張數（EP34 老卡「友達倒 23 萬」是 3 日舊數，實際本週友達外資買超 +3 萬）。族群籃子逐檔重算。
- **絕對日期規則**（2026-07-03 用戶裁定）：圖文會被回看，「上週/本週/下週」每張卡**第一次出現必掛絕對日期**——封面主標鎖定不動字，改用固定「週期行」slot（主標下方 `下週＝M/D – M/D`，31px Noto Sans 900、日期橘色）；開獎頁 m-note 寫「M/D（EP.NN）發的表，用本週 M/D–M/D 驗證」＋欄頭帶窗；矩陣 m-note、排行 r-note 開頭同樣掛窗。top bar「截至 M/D」＝資料截止日，與預測對象週分開，不混用。

各格式建議左上角加一個系列 icon（放大鏡/帳本/長條圖）做一眼識別。完整 slot 表見 `.tmp/podcast-format-system/proposals.md`。

> ⚠️ **尺寸鐵則（不准再漏）**：**IG / 所有圖卡預設 = `1080×1080`（1:1）**。這是 canonical，技嘉/三集瑞既有卡都是 1:1。只有用戶**明確說**要 4:5 才出 `1080×1350`，長表才出 1080×1654。**做卡前先確認尺寸 = 1:1；render 後逐卡看圖確認內容沒超出卡邊界（1:1 比 4:5 矮 270px，4:5 能塞的內容 1:1 會爆版）。每卡單一概念、寧可多拆一張也不要塞爆。**（2026-06-21 教訓：做估值卡時用了 4:5 還爆版，違反此規範。）

> ⚠️ **輸出歸檔鐵則（2026-06-26）**：一個圖卡**系列（carousel／多張一組）= 一個子資料夾**，放在該集 `ep<NN>/<系列名>/`（例：`ep31/主力做局/`、`ep31/投信買盤/`、`ep31/投資vs投機/`）。**不要把多系列的卡全平鋪在 `ep<NN>/` root**，否則資料夾打開超長、難找。**單張卡**（如週三族群榜）可留 root；HTML 原始檔與 md 也留 root。做完一系列就立刻歸夾。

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

### F. 改卡自檢（任一中＝還沒對齊）

□ @import 在最前 □ 色票＝§A 不是自創 □ serif 有 fallback □ 大標字距 8-10px □ 副標 serif 700 不是 sans □ 數字 Gloock 不是等寬 □ 不是全 900 □ render 有 `fonts.ready` □ 內頁底部沒留大白 □ 尺寸 1:1。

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

封面文案規則：

- 第一眼只問一個問題或丟一個反差，例如「下週誰先表態？」、「漲最少，卻賺最兇。」。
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
- Render 後必看 1080 圖原尺寸與縮圖兩種；縮圖看不懂，等於沒過。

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

> ⚠️ **敘事教學型輪播（估值三把尺 / 匯率×台股 這類「觀念教學」系列）的內頁套這套。** 封面仍走 §G LOCK；對帳單走 §4.6；本節只管教學型內頁（02 起）。核心：**內頁不要每張都「大標置中 → 圖置中 → 字置中」，那＝單調，用戶會嫌。** 要做成「雜誌編輯版面」。

**版面（不對稱編輯感）：**
1. **大標一律齊左、頂天，永不置中。** 這是整組母題。
2. **脊線逐張左右翻面**造翻頁節奏：02 文左圖右 → 03 圖左文右 → 04 題左圖右 → …。folio 恆左上，內容左右交替（翻右卡的 kicker/大標可整組右移，但大標基線縱向仍與翻左卡對齊）。
3. **插畫出血到卡片邊緣被裁**（`.card overflow:hidden`），不是乖乖置中的小圖。
4. 用**分層編輯元素**代替一段置中長文：資料表（Gloock 數字＋標籤＋hairline 分隔）、`border-left:4px` **直角色條側欄**（橘＝正向 mech、紅＝警示 warn）、左掛橘條 **pull-quote**、右上描邊 **data-tab** 當不對稱配重、雙欄對照（中間 hairline 置中固定高、別懸空拖長）。
5. **巨型章號當角落 ghost 底紋**（Gloock 數字、opacity .05、出血），取代內頁的置中大浮水印。
6. **骨架＝沿用封面版心當網格底盤**（`.layer padding:58/66`、live 寬 948、stage 可用高 ≈880），別自創座標系。內頁用一層 `position:relative` 的 `.stage`，子塊絕對定位；插畫/ghost `z-index:0` 墊底、文字 `z-index:1` 恆在其上。

**垂直重心平衡（用戶會抓「跑版 / 字太靠上或太靠下」）：**
7. 別讓任一塊擠頂（距 folio <40px）或貼死底（footnote 上方無喘息）；別留中段大空洞（沒東西就補一句 pull-quote 或把塊下沉）。
8. 每張**最低內容塊底緣落 ≈800px**；各卡**大標基線統一**（絕對定位 `top≈60`）；pull-quote 一律貼底、與 footnote 間距一致。
9. 座標是手調 →**render 後每張用眼睛看重心**，別只信程式的「文字沒出界」檢查（絕對定位塞不爆 parent、不觸發 scroll 溢出；要另量每個文字塊 `getBoundingClientRect` 是否在 1080×1080 內，插畫/ghost 出血屬預期例外）。

**插畫（純文字＋圖表會被嫌「呆板」）：**
10. 用 `scripts/qwen-image-generate.mjs`（`--model qwen-image-2.0-pro`、size 在 zsh 要引號 `'1024*1024'`）生「扁平極簡編輯風、**只用墨黑＋燒橙兩色**、奶油底、主體置中留白、無字無框」。
11. 生完用 Playwright canvas **去背成透明＋自動裁切到主體**（四角取樣背景色 → 距離羽化 alpha → 裁 bbox），透明底直接疊卡片＝**零接縫**（比 `mix-blend-mode:multiply/darken` 乾淨，後者會露色階方框）。
12. 插畫概念要**貼題**：背離→兩線分岔（不是河流）、慢→乾淨掛鐘（別有雜刻度點）、同一批錢→一隻手牽線。生歪就重生，別將就。

**文案角度（帶散戶「好用」，不是 pro 級 caveat）：**
13. 受眾是沒空盯盤的散戶。講「**這是最方便的單一觀察角度、看一個數就抓大方向**」；把「其實有很多因素影響／別只看它」這種嚴謹但書**降級**到最後的誠實頁，別當某張的主訊息。
14. 每張教學卡結尾**明確 bridge 到下一張**（例：卡4→「下一張看它站在哪一區」），且「只要對核心概念有感就好」，別把一張塞滿。

**署名 / 防盜：**
15. **內頁 folio + 封面浮水印都用「韭菜之聲」**（不是主題字）——常有人盜圖轉 LINE 群，浮水印要能當署名（opacity ~.06 可辨識但不搶版）。

**禁止（本輪明確否決）：** 中文首字下沉 drop-cap；每卡都放巨型數字當英雄；圓角 `rgba` tint「app 皮膚」盒（改直角色條側欄）；把嚴謹 caveat 當教學主訊息；插畫用 blend 硬融（改去背透明）。

**改教學卡自檢（接 §F）：** □ 大標齊左非置中 □ 脊線有左右翻面 □ 插畫去背透明有出血 □ 無圓角 tint 盒 □ 每張最低塊底 ≈800、無擠頂/貼底/中段空洞 □ 有 bridge 到下一張 □ 浮水印＝韭菜之聲 □ render 後逐張看圖（含重心，非只看有無出界）。

**流程**：整組版面「定方向 / 把關」級的大改走三方 workflow（發散多套雜誌範式 → 評審 → 收斂藍圖），Claude 落地＋逐張看圖迭代；明確指令的文字微調直接改＋看圖即可。權威 generator 參考：`docs/self-media/podcast/匯率與台股/gen.mjs`（`.stage` 絕對定位 + `.ghost`/`.kick`/`.h1`/`.stats`/`.pull`/`.side`/`.two`/`.nowtab` 雜誌元素）+ `trim-illos.mjs`（去背裁切）+ `shot.mjs`（QA：文字出界 + 破折號）。

## 4.6 每週對帳單格式 LOCK（2026-06-23 · 因 主筆 做錯一整版而鎖死）

> ⚠️ **做對帳單前必先開 `docs/self-media/podcast/ep28/EP28-每週對帳單.jpg`（或最近一張）逐項比對 + 讀本節。** 歷史教訓：主筆 沒開既有對帳單、憑抽象 spec + tracking-universe 的「主攻/Watch」內部標籤腦補，做成 3 張 1:1 + 自創「分級回顧」卡,整版格式錯。根因＝把**內部追蹤分類**當成**對外對帳格式**。

**鐵則：**
1. **版面 = 1 張長卡**（`1080×1654`),不是多張 1:1。標題「每週對帳單」(重宋體 + 橘色左 bar)。
2. **分組 = 按「來源/貼文」**,**不是按主攻/Watch**：固定三組（依 tracking-universe 三來源）——
   - 下半年 A 級（來源:下半年 A 級飆股）
   - NVIDIA / AMD 真重疊（來源:來台投資供應鏈交集）
   - 創意供應鏈 / 創意圖卡（來源:創意 ASIC 供應鏈）
   每組標頭 = 組名 + `貼文 M/DD` + `來源:…`。順序新貼文在上。
3. **起算口徑 = 隔日開盤起算**：報酬 = 截至日收盤(adj 還原) ÷ **貼文日的下一個交易日開盤**(adj) − 1。**重複點名只算最早那次**（緯創在真重疊 5/25 + A級 5/28 → 起算用最早 5/25 隔日=5/26,顯示放 A級組,標 `真重疊｜A級` tag）。
4. **截至日 = 每週二收盤**（奎叔週三錄製前的週二收盤價）。標「截至 YYYY/M/DD」。
5. **不顯示平均報酬**：這是追蹤名單，不是等權投組；圖卡只放紅綠數、最強、最弱與逐檔報酬，避免被誤讀成實際組合績效。
6. **持倉揭露**：奎叔實際建倉者標 `持倉` badge（外框 pill）。footer 兩行：①`持倉 ＝ 我已自行建倉的部位,利益揭露、非買賣建議,進出與停損紀律見本集 Podcast` ②`未扣成本 · 陪跑非帶單 · 過去績效不代表未來 · 非投資建議`。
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

1. **對帳單追蹤池 ＝ `docs/podcast/tracking-universe.md` 那 10 檔**（既定追蹤池，非「持倉 vs 模擬」問題；該檔為唯一權威清單、PR 才能改，本決議不另列清單避免兩份打架）。三組來源去重 10 檔：創意圖卡 4（欣興 3037／日月光 3711／南電 8046／景碩 3189）、真重疊 4（緯創 3231／營邦 3693／緯穎 6669／英業達 2356）、5-28 A 級 3（技嘉 2376／緯創 3231 重複／宏捷科 8086）＝**緯創雙來源去重共 10 檔**。奎叔實際建倉者標 `持倉` badge；利益揭露、非買賣建議。
2. **附屬格式兩個都加**：`stock_monthly_review`（個股月考）+ `quote_meme`（迷因/金句卡）。
3. **Hook 句 = AI 生草稿、奎叔微調**（不全自動、不純手寫）。

## 7. 後續

- 待做：建 `templates/*.html` + `render-template.mjs` 通用渲染 + `sector-predictions.json` schema + classify 邏輯。
- 族群分類 taxonomy 需自建（FinMind/TWSE 沒有現成「奎叔族群」分組）——預測榜與實際榜共用此 taxonomy。
