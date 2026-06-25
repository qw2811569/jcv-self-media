# 韭菜之聲 Podcast 圖卡格式系統（cover 規範 + 每週節奏 + 預測命中 loop + 生成 pipeline）

> ⚠️ **local-only · 不進 git / 不上 VM**（用戶 2026-06-20）。本檔是 podcast **內容規劃**，已 gitignore、不放進專案決策日誌（避免污染專案進度）。用專案能力（FinMind / tracking-universe / render）產出，內容留本機。入口：`docs/podcast/INDEX.md`。

- 日期：2026-06-20
- 狀態：內容規劃（三方收斂 + 奎叔拍板 3 項）· **非專案 decision**
- 來源：用戶從 EP28/29/30 歸納固定格式，要求制定封面規範與每週節奏
- 三方提案彙整：`.tmp/podcast-format-system/proposals.md`
- **統整入口**：`docs/podcast/INDEX.md`（所有 podcast 文件/資產的單一地圖）

---

## 0. 與既有 `docs/podcast/` 系統的關係（先讀，避免重複）

本決議是**圖卡（社群輪播）層**的格式規範，**疊在既有 podcast 系統之上、不取代它**：

| 既有權威文件 | 管什麼 | 本決議的關係 |
|---|---|---|
| `docs/podcast/podcast-production-guideline.md` | 節目**逐字稿/音檔**製作（固定三段：大盤週報／10 檔追蹤／持倉動作、tone、工作流） | 圖卡從逐字稿衍生；三段內容 → 對應圖卡格式 |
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

| 集 | 定位 | 固定圖卡 | 可選 |
|---|---|---|---|
| **週三** | 開獎 + 實際輪動 | `sector_board.actual` + 開獎(上週五預測命中 x/3) | 逐字稿深講某檔才加 `stock_deep_dive` |
| **週五** | 預測 + 對帳 | `sector_board.forecast` + `weekly_scorecard` | 本集主軸是一檔股票時 `stock_deep_dive` 可為主輪播 |

- `stock_deep_dive` **不硬性每週**，逐字稿真的深講一檔才生（否則湊數）。
- 月底那集的 `weekly_scorecard` 併入 `stock_monthly_review`（個股月考回測）。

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
- **對帳單封面**：巨大 `net_summary`(如 3紅7綠/平均-2.4%)·最佳`best`/最差`worst` ±%·`period`(對帳期間)·`scope_label`·`headline`·`disclosure`；表格移第 2 頁。
- **本週族群榜封面**：`headline`·`winner_sector`+`return`·`top3`·`rotation_note`·`forecast_review_teaser`(開獎 x/3)；排行條第 2 頁。
- **下週預測榜封面**：同版型、語氣轉未來；`prediction_id`·`evaluation_window`·top3 預測+理由+觀察股；視覺加**虛線/問號**暗示「未發生」，與本週榜一眼區分。

各格式建議左上角加一個系列 icon（放大鏡/帳本/長條圖）做一眼識別。完整 slot 表見 `.tmp/podcast-format-system/proposals.md`。

> ⚠️ **尺寸鐵則（不准再漏）**：**IG / 所有圖卡預設 = `1080×1080`（1:1）**。這是 canonical，技嘉/三集瑞既有卡都是 1:1。只有用戶**明確說**要 4:5 才出 `1080×1350`，長表才出 1080×1654。**做卡前先確認尺寸 = 1:1；render 後逐卡看圖確認內容沒超出卡邊界（1:1 比 4:5 矮 270px，4:5 能塞的內容 1:1 會爆版）。每卡單一概念、寧可多拆一張也不要塞爆。**（2026-06-21 教訓：做估值卡時用了 4:5 還爆版，違反此規範。）

> ⚠️ **輸出歸檔鐵則（2026-06-26）**：一個圖卡**系列（carousel／多張一組）= 一個子資料夾**，放在該集 `ep<NN>/<系列名>/`（例：`ep31/主力做局/`、`ep31/投信買盤/`、`ep31/投資vs投機/`）。**不要把多系列的卡全平鋪在 `ep<NN>/` root**，否則資料夾打開超長、難找。**單張卡**（如週三族群榜）可留 root；HTML 原始檔與 md 也留 root。做完一系列就立刻歸夾。

## 4.5 設計系統契約（DESIGN LOCK · 2026-06-22 三方確立）

> ⚠️ **改任何圖卡 CSS 前必讀本節並逐條對齊。** 歷史教訓：做估值卡時憑記憶手刻 CSS、用了自創色票/字距/字體，用戶反覆「字型跟之前不一樣」。三方診斷（Claude 視覺＋Codex/Qwen code）發現**根因不是單一字體，是整套系統漂掉**。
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

權威 generator 參考：`docs/self-media/podcast/valuation-verify-2026-06-02/gen.mjs` + `render.mjs`。

### F. 改卡自檢（任一中＝還沒對齊）

□ @import 在最前 □ 色票＝§A 不是自創 □ serif 有 fallback □ 大標字距 8-10px □ 副標 serif 700 不是 sans □ 數字 Gloock 不是等寬 □ 不是全 900 □ render 有 `fonts.ready` □ 內頁底部沒留大白 □ 尺寸 1:1。

## 4.6 每週對帳單格式 LOCK（2026-06-23 · 因 Claude 做錯一整版而鎖死）

> ⚠️ **做對帳單前必先開 `docs/self-media/podcast/ep28/EP28-每週對帳單.jpg`（或最近一張）逐項比對 + 讀本節。** 歷史教訓：Claude 沒開既有對帳單、憑抽象 spec + tracking-universe 的「主攻/Watch」內部標籤腦補，做成 3 張 1:1 + 自創「分級回顧」卡,整版格式錯。根因＝把**內部追蹤分類**當成**對外對帳格式**。

**鐵則：**
1. **版面 = 1 張長卡**（`1080×1654`),不是多張 1:1。標題「每週對帳單」(重宋體 + 橘色左 bar)。
2. **分組 = 按「來源/貼文」**,**不是按主攻/Watch**：固定三組（依 tracking-universe 三來源）——
   - 下半年 A 級（來源:下半年 A 級飆股）
   - NVIDIA / AMD 真重疊（來源:來台投資供應鏈交集）
   - 創意供應鏈 / 創意圖卡（來源:創意 ASIC 供應鏈）
   每組標頭 = 組名 + `貼文 M/DD` + `來源:…`。順序新貼文在上。
3. **起算口徑 = 隔日開盤起算**：報酬 = 截至日收盤(adj 還原) ÷ **貼文日的下一個交易日開盤**(adj) − 1。**重複點名只算最早那次**（緯創在真重疊 5/25 + A級 5/28 → 起算用最早 5/25 隔日=5/26,顯示放 A級組,標 `真重疊｜A級` tag）。
4. **截至日 = 每週二收盤**（奎叔週三錄製前的週二收盤價）。標「截至 YYYY/M/DD」。
5. **持倉揭露**：奎叔實際建倉者標 `持倉` badge（外框 pill）。footer 兩行：①`持倉 ＝ 我已自行建倉的部位,利益揭露、非買賣建議,進出與停損紀律見本集 Podcast` ②`未扣成本 · 陪跑非帶單 · 過去績效不代表未來 · 非投資建議`。
6. **組內順序照既有卡**,不自行重排。漲橘跌灰。**字型 = 黑體 Noto Sans TC 900（標題/族群名/股名/報酬數字全黑體）——對帳單自己一套,不是 §4.5 個股卡的重宋體+Gloock!**（教訓:Claude 把個股卡的 serif+Gloock 套到對帳單,被抓兩次:先整版格式錯、改對格式後字型又套錯系統。對帳單=資料記分卡=黑體;個股/估值卡=敘事=重宋體+Gloock,兩套別混。）
7. **禁止**：不要自己加「分級回顧 / 主攻 vs Watch」卡或任何 tracking-universe 內部 status 的對外呈現——那是內部分類,不是對帳格式。
8. **驗證**：數字要驗「格式/口徑對不對」(對照既有卡同日重算),不是只驗「自己跟自己算一致」。權威 generator：`weekly-scorecard-2026-06-23/gen.mjs`。
9. **長卡必量 overflow,不准只看縮圖**（2026-06-23 教訓:對帳單長卡 footer 被 `overflow:hidden` 切 61px,我只看縮圖沒抓到）。render 後必跑 Playwright 量 `layer.scrollHeight` vs `clientHeight`(或 legend `getBoundingClientRect().bottom` vs 卡高),**overflow 必為 0 且 footer 留 ≥25px 底邊距**才算過;並 crop 原圖底部(非縮圖)用眼睛確認 footer 三行(持倉 pill 置中 / 說明 / 免責)完整沒切。縮圖會把底部跑版糊掉。

## 5. 生成 pipeline

```
transcript.md → classify(依日期+內容) → fetch/compute 市場資料 → 寫 data snapshot
  → 填 template slot → Playwright render → 匯出 docs/epXX-圖卡/
```

- 模板拆 `templates/*.html`（共 4 封面型 + 內頁型），每張圖一個 JSON data。
- 命中率帳本 `sector-predictions.json`：每筆 frozen 預測 + settlement（開獎只能填 settlement，禁止回頭改預測）。奎叔以後不用記上週五講了啥，系統自動開獎。
- 最小落地順序：① `sector-predictions.json` + `sector-snapshots/` ② 族群榜 actual/forecast/review 三模板（週三週五 loop 核心）③ 對帳單封面（EP28 表格改內頁）④ 個股解析 template 化。

## 6. 奎叔拍板（2026-06-20）

1. **對帳單追蹤池 ＝ `docs/podcast/tracking-universe.md` 那 10 檔**（既定追蹤池，非「持倉 vs 模擬」問題；該檔為唯一權威清單、PR 才能改，本決議不另列清單避免兩份打架）。三組來源去重 10 檔：創意圖卡 4（欣興 3037／日月光 3711／南電 8046／景碩 3189）、真重疊 4（緯創 3231／營邦 3693／緯穎 6669／英業達 2356）、5-28 A 級 3（技嘉 2376／緯創 3231 重複／宏捷科 8086）＝**緯創雙來源去重共 10 檔**。奎叔實際建倉者標 `持倉` badge；利益揭露、非買賣建議。
2. **附屬格式兩個都加**：`stock_monthly_review`（個股月考）+ `quote_meme`（迷因/金句卡）。
3. **Hook 句 = AI 生草稿、奎叔微調**（不全自動、不純手寫）。

## 7. 後續

- 待做：建 `templates/*.html` + `render-template.mjs` 通用渲染 + `sector-predictions.json` schema + classify 邏輯。
- 族群分類 taxonomy 需自建（FinMind/TWSE 沒有現成「奎叔族群」分組）——預測榜與實際榜共用此 taxonomy。
