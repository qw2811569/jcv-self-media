# EP48《每週台股大小事》current 版本獨立覆核（Claude · R1）

- 身份：**Claude**（唯讀稽核，未 render／未 commit／未 push／未 publish）
- 時間：2026-08-24（Asia/Taipei）
- 方法論 tag：`static-diff` + `local-tool-run`（唯讀 gate）+ `live-fetch`（官方站再抓，寫 /tmp，不落 repo）
- 本檔為本輪唯一寫入；未動任何 production artifact，未動 `下週族群風向`。

---

## 1. SHA-256 重算（全部逐一重算，未沿用任何舊 review 或舊圖）

指令：`shasum -a 256 *`（於 `podcast/ep48/每週台股大小事/`）＋ canonical 兩檔。

| 檔案 | brief 宣告 | 重算 | 結果 |
|---|---|---|---|
| `EP48-每週台股大小事.html` | `2653a108…59037a` | `2653a10879b5965fc45bb8e8f3d4dc85fdf9804425cd3a30df2b9ba4de59037a` | ✅ |
| `01-cover.png` | `4124d639…ba9a61bf` | `4124d639c384660b6163f40aae02f91bb5dc54a1e98cf91a599efa34ba9a61bf` | ✅ |
| `02-preview-1.png` | `a94e9c8d…b07e2b` | `a94e9c8d865c23a38b7bb08d8b1e89c7f3032173f47a9e145c01d0275bb07e2b` | ✅ |
| `03-preview-2.png` | `52973586…a0e97f77` | `52973586fb280c83d32438dbb49daa13e3c1c40f8bec5fcbd243ef0ba0e97f77` | ✅ |
| `04-preview-3.png` | `3c774997…f5e1b` | `3c774997e9795a38bf38d141654473e11f490a923406577dbe0debf30e9f5e1b` | ✅ |
| `05-preview-4-close.png` | `8fcc9723…0e0c65` | `8fcc9723a3b3ec3e7ca66ba5255373a5572159f5b54fe663a6faa2bad60e0c65` | ✅ |
| `editorial.json` | `ea733a30…c14ced` | `ea733a30de1229d1c1e07535712caa665f9d7c3881f260a2d763fdac7c14cced` | ✅ |
| `calendar-feed.json`（feed） | `22e6febe…ce33f323` | `22e6febe898fde09b45bb0f1d5c5388628277f9cb310b23e1dc7fb59ce33f323` | ✅ |
| `calendar.json` | `0880963c…b58e51` | `0880963c31000b423b728abbc1a272557d1b7ef08c3129474c005f5d2cb58e51` | ✅ |
| `card-data.json` | `7a95771a…ddffc` | `7a95771a2d8599bc8fef6a31b9d006c8f67a2b470c4b34e934a01b9d6baddffc` | ✅ |
| `card-format-system.md` | `9dc1e87b…19cbb` | `9dc1e87b86e10d247d0c8a0748339921940b208387dc4d4269abd77a00a19cbb` | ✅ |
| `audience-brief.json` | `f8571448…97490d` | `f8571448e06faeb3476a7c38b552f83a9e0d613268c290c17a6548138297490d` | ✅ |

**12/12 全數相符。** 以下所有結論都以這組 bytes 為對象。

內部一致性另核：`card-data.json.built_from` 三個 hash（feed／calendar／editorial）與上表逐字相同；HTML `<meta name="calendar-feed-sha256|calendar-sha256|editorial-sha256">` 三個值亦同。無 stale binding。

---

## 2. 公開文案：`我／我們` 與博弈框架

指令（對 HTML／card-data／editorial／calendar／calendar-feed 五檔）：
`grep -n "我\|押\|答案\|賭\|猜對\|下注\|梭哈"` → **五檔皆 0 命中**。

- 公開卡面判斷全部直述：「中性等數字。」「需求偏多，財報數字不先猜。」「目前中性。」——符合 `card-format-system.md` §`CARD-CARRIER-01`（L116）「直接寫事件、方向與條件，不用『我／我們』」。
- 卡 5 用「節目估」承擔口徑（`節目估三檔合計約扣加權 5–6 點，這只是口徑不是精算`）。這不是第一人稱自稱，且比省略主詞更誠實，判合格。
- 無「押／答案／賭」等博弈框架；無「手」比喻（另核 `forbiddenMetaphor` 相關字串 0 命中）。

**Podcast carve-out 仍在**（canonical 原文 quote，SHA 已核）：
- L117：「這是 carousel 的載體壓縮規則，**不外溢到 Podcast 口播**。Podcast 仍依 `voice-profile-奎叔.md` 的 speech act 自然用「我」承擔判斷、成績與認錯」
- L177：「這是 carousel 的呈現規則；Podcast 口播仍依 `voice-profile-奎叔.md` 自然使用「我」承擔判斷。」
- L437 gate 表：「Podcast 口播不在 scope」
→ 圖卡規則沒有被回套到 Podcast，符合使用者已定規則。

---

## 3. Kansas City Fed Jackson Hole 官方 raw receipt

`calendar.json.sources[kcfed-jackson-hole-2026]` 實際欄位：

- `retrieval_status`: `"fetched"` ✅（非 fetch_failed）
- `raw_sha256`: `03e297c1fa1c58b043eeec5b127a8cadef667e45619f80e4fad518d72a3b6a98` ✅ 與 brief 宣告逐字相同
- `generation.coverage`: `"configured"` ✅
- `retrieved_at`: `2026-08-24T11:53:31+08:00`；`url`: `https://www.kansascityfed.org/pdf/general/generalpage/15592/`
- 對應收據檔 `reviews/kcfed-jackson-hole-source-refresh-2026-08-24.md` 存在，載明 HTTP 200 / `application/pdf` / 94911 bytes。

**只把官方已公布的當已知** ✅：卡 4 只印「日期」＋「今年主題」，`time_label` 寫「個別講者時間表尚未公開」，`uncertainty` 寫「截至 2026-08-24(Mon)，官方頁只公布日期與主題；個別講者時間表尚未公開」，footer 寫「時間未定，新聞標題不能替代發言原文」。全卡未出現任何講者姓名或發言時程臆測。

**live 反證（environment-faithful，鐵律 8）**：我今日重抓官方 symposium 頁
`https://www.kansascityfed.org/research/jackson-hole-economic-symposium/` → HTTP 200，原文含
`Jackson Hole Economic Policy Symposium, August 27–29, 2026` 與
`This year's theme is "Financial Innovation: Implications for Payments and Policy."`
→ 卡面日期 `2026-08-27(Thu) 至 2026-08-29(Sat)` 與主題「金融創新對支付與政策的影響」**經官方現況獨立確認**，且官方頁仍無 2026 個別講者時程。事實層 PASS。

**非阻斷但必須記錄的 receipt 缺陷**：
1. 該 PDF 的 raw bytes **沒有留存**。`podcast/data/raw/` 下不存在 `03e297c1….json`，全 repo 也掃不到任何內容 hash 等於該值的檔案（掃描排除 node_modules/.git，574 個 raw 檔逐一比對）。
2. 我今日重抓同一 URL 三次，bytes 穩定但 SHA 為 `74a4af12fcb5e08c8da2cdf4b2e5fe54c08f05b96d66126f15ce78f76412f1e5`（size 同為 94911）。原因可定位：該 PDF 由 ReportLab 動態產生並內嵌時間戳，現行檔 `/CreationDate (D:20260823231425-05'00')` = 台北時間 `2026-08-24 12:14`，比收據的 fetch 時刻晚約 21 分鐘。等長不同 hash 與此完全一致。
3. 後果：這個 `raw_sha256` **現在起永遠無法被任何人重新導出**——來源會重生、bytes 沒凍存。收據型態與 claim 型態不匹配（鐵律 16）。
   建議（下一輪，非本輪 scope）：對這類 source 走 `freezeRaw`（`podcast/data/raw/<sha>.json`）留 bytes，或在 source 上標記 `volatile_bytes: true` 並改以「內容斷言」（日期＋主題字串）為 oracle，否則 hash 欄位只是無法證偽的裝飾。
   本輪不因此 BLOCK：事實層已由 live 官方頁獨立確認，且 brief 要求的三項（fetched／SHA 相符／coverage=configured）在 artifact 內全部成立。

---

## 4. 5 頁是內容驅動，不是漏頁

- `calendar.json.events` = **4 筆**（`us-july-pce-q2-gdp-preview` / `nvidia-fy27q2-preview` / `jackson-hole-2026-preview` / `tw-ex-dividend-adjustment-preview`），`generation.candidate_count=4`、`emitted_count=4`，零丟棄。
- 4 事件 → 封面 1 ＋ 事件 4 = **5 張**，HTML 內 `data-role` 依序 `cover / preview-1 / preview-2 / preview-3 / preview-4-close`，頁碼 `1/5`…`5/5` 連續無缺號。
- 上一版的 9 張（`02-review-1`…`05-review-4` ＋ `06-forward-1`…`09-forward-4-close`）在 git status 顯示為 `D`，開獎半場已**獨立成一組載體** `podcast/ep48/上週大小事開獎/`（cover + review-1..review-4-close 共 5 張，2026-08-24 11:46 產出）。所以 5 頁是「9 拆 5＋5」，不是刪頁。
- 未硬湊 9 頁 ✅；資訊未因減頁而缺漏 ✅。
- 機器旁證：`node podcast/tools/check-weekly-taiwan-watch.mjs ep48 --slot fri --stage review` →
  `PASS: 每週事件圖卡 2 組／10 張與資料判讀綁定`，兩組各 5 張逐張列出。該 gate 會由 `editorial+calendar` 重建 card-data 並與磁碟上的比對，等於 current HTML／card-data **沒有手改漂移**。（此 gate 純讀，無 writeFile／mkdir。）

---

## 5. 逐張視覺檢查（5 張 1080×1080 PNG，實際開圖看）

**01-cover** — 系列名出現兩處且清楚：橘底 `series-tag`「每週台股大小事」＋主標 168px「每週台股大小事」（自然斷成「每週台股大／小事」兩行，未切字、未溢框）。單集標題「下週三件大事＋一個除息校正」34px 位於 kicker 下方，易讀。事件窗、footer（台灣事件 × 1／全球事件 × 3｜資料截至 2026-08-24(Mon)）齊平無裁切。浮水印「韭菜之聲」壓在下緣、透明度低，不干擾。**通過**。

**02-preview-1（PCE＋GDP）** — 標題「PCE 與 GDP 同晚公布」拉丁字段以 `latin-run` 處理，字距略寬但一致、不換行；fact 兩行結束於「二次估計。」不溢底；重點框兩行、三個 detail 列高一致；footer 單行完整。**通過**。

**03-preview-2（輝達）** — 版面本身乾淨（標題單行、重點框兩行、三列 detail 均分、footer 單行不截斷），但 **fact 有一處肉眼可見的多餘空格**：
`輝達將先公布 2027 會計年度第二季 結果與財務長書面說明，接著舉行法說。`
「第二季」與「結果」之間多一個半形空格，視覺上把一句話斷成兩塊。**這是本輪唯一的視覺缺陷。**

**04-preview-3（Jackson Hole）** — 此卡未套 `dense`，字級較其餘 preview 大（h1 64px vs 58px、fact 27px vs 24px、watch 37px vs 32px）。這是渲染器依內容量自動決定的密度分級，**同一密度級內字級一致**，非隨機不一致；日期以 `.date.range` 36px 呈現，`個別講者時間表尚未公開` 以 17px 橘字右接，基線對齊正常。無溢位、無尷尬換行。**通過**。

**05-preview-4-close（除息）** — 深色收尾卡，對比足夠；日期與「大聯大、川湖／台光電」以 `nowrap` 包住，日期串未被拆行；重點框兩行；footer 左「官方：TWSE｜交叉：HiStock｜官方除息日期已核；扣點精算等完整股本資料」右「觀念分享 · 非投資建議」。**通過**。

**同類缺陷全掃（class audit，避免只修單點）**：對三組 EP48 carousel HTML 去標籤後以 `[一-鿿]\s+[一-鿿]` 掃描，排除純換行後，**全 EP48 只有 `季 結` 這一處** 真正的行內中文夾空格。`上週大小事開獎`、`下週族群風向` 皆無。

**根因（file:line）**：`podcast/tools/lib/weekly-taiwan-watch-render.mjs:51`
```js
.replaceAll('FY27 Q2', '2027 會計年度第二季')
```
同函式其餘規則都吃掉前後空白（`.replace(/\s*\bCFO\b\s*/gu, '財務長')`、`EPS`、`FOMC`、`CPI` 皆是 `\s*…\s*`），**唯獨這一條沒有**。來源 fact 是「…公布 FY27 Q2 結果與 CFO 書面說明」，`CFO` 那條把空白收乾淨了（「與財務長書面說明」正確），`FY27 Q2` 這條沒有，於是留下孤兒空格。card-data／editorial／calendar 四份資料本身**沒有**這個空格，純屬 render 期缺陷。

---

## 6. 四頁內容：重複、廢話、結論支撐度

**無重複**：四頁對應四個互斥事件，事實句、重點句、三欄 detail 無跨頁複製。

**結論皆有來源支撐**（逐條回 `ep48-逐字稿.md` 與官方源）：
- 卡 2「核心 PCE 沒降，利率轉鬆維持中性」← 逐字稿 [18:32]–[18:42]「紀要裡面那句話就是，通膨沒有下來，可能就要緊縮…那條件句的答案是什麼？就是 PCE」；時間 `台灣時間 20:30` 對應 BEA 08:30 ET，換算正確（ET+12h）；逐字稿 [18:22] 亦說「禮拜三的晚上 8 點半」。✅
- 卡 3「AI 需求目前偏多，財報數字先不猜；下一季營收指引和毛利率…」← [18:03]「我們不要去先預測財報出來它會有什麼樣的數字」、[18:11]「要看的是它對下一季的指引…還有它的毛利率有沒有守住」。footer「ADI 是需求的第一個訊號，輝達是第二個」← [17:42]–[17:54]。時間 `04:20 財報／05:00 法說` 與 `milestones` 的 `2026-08-26T13:20-07:00` / `14:00-07:00` 換算一致（PT+15h → 08-27），`local_date` 亦為 `2026-08-27`。✅
- 卡 4 主題與日期 ← 官方 PDF 收據＋我今日 live 重抓官方頁確認。✅
- 卡 5「三檔合計約扣加權 5–6 點」← [19:31]–[19:38]「下禮拜四是大聯大跟川湖…禮拜五是台光電…會讓加權指數大概扣了大概 5 到 6 點」。卡面明標「節目口徑…不是官方精算值」＋ footer「扣點精算等完整股本資料」，**沒有把主持人估值冒充官方數字**。✅ 8/27 為週四、8/28 為週五，與逐字稿一致。

**「重點看什麼」語氣**：四張全是直述判斷句（「核心 PCE 沒降，利率轉鬆維持中性」「目前中性。等講者與發言原文出來，再看有沒有改變利率條件」），無第一人稱、無口播語尾、無「我現在怎麼看」。符合圖卡載體要求。✅

**非阻斷觀察（下一輪可收，不影響本輪放行）**：
1. 「中性」在卡 2／4／5 的立場欄各出現一次（三張同調）。單看不算廢話——每一張都配了各自的證偽條件（PCE 是否降／發言是否仍把通膨放前面／機械扣點排除後），符合「先觀點再憑據再證偽條件」。但三連中性讀起來偏保守，若下週有把握的方向，建議至少一張給出更前傾的判斷。
2. 「回看」系詞密度略高：卡 2 footer「公布後回看利率預期」、卡 3 label「台股回看」、卡 4 label「價格回看」、封面「回頭看」——四處同源詞。不是錯誤，但可換詞增加層次。
3. `editorial.json.authored_from` 只宣告逐字稿 `[17:26]–[19:51]`，但卡 3 的「法說後再看健策與高力」兩個個股名不在該區間（`grep 健策|高力 ep48-逐字稿.md` → 0 命中），實際出處是 EP48 散熱段的 `research.md:87`／`draft.md:208`（同窗健策 +11.12%、高力 −14.84%）。內容本身有出處、且只是回看指引不是預測，**不是捏造**；但 `authored_from` 的區間宣告涵蓋不到它，屬 provenance 宣告不完整，建議補上來源檔。另註：本卡屬 `preview` role，非 `③籌碼矩陣／④四象限排行` forecast role，依 canonical §開獎母體不進公開計分母體，不會污染 EP49 開獎。

---

## 7. `下週族群風向` 未被修改

- 該目錄在 self-media repo 為整包 untracked（`git status --porcelain` 顯示 `?? podcast/ep48/下週族群風向/`），**無任何 modified／deleted 條目**。
- 目錄內 7 個檔案 mtime 全為 `2026-08-23 20:26`（`shot.mjs` 20:21），與今日（2026-08-24）本輪工作時間無交集。
- 本輪我對該目錄只做 `ls` 與唯讀 grep，零寫入。✅

---

## 判定

# BLOCK

阻斷項**僅一項**，就是 §5 的可見排版缺陷。其餘七項必查全部通過：SHA 12/12 相符、公開文案零「我／我們」零博弈框架且 Podcast carve-out 完好、KC Fed receipt 三條件成立且事實經 live 官方頁獨立確認、5 頁為內容驅動（9 拆 5＋5）、四頁無重複且結論皆有出處、`下週族群風向` 未動。

### 最小修正

1. `podcast/tools/lib/weekly-taiwan-watch-render.mjs:51`，改成與同函式其他規則一致的吃空白版本：
   ```js
   .replace(/\s*\bFY27 Q2\b\s*/gu, ' 2027 會計年度第二季')
   ```
   （保留前導空格以符合本檔「中文接阿拉伯數字留一空格」的既有排版，如「扣加權 5–6 點」「台灣時間 20:30」；吃掉尾端空格以消除「第二季 結果」。）
2. 補牙：在 `podcast/tools/lib/weekly-taiwan-watch.test.mjs`（既有斷言在 L239 附近）加一條 render 後斷言——渲染輸出去標籤後不得命中 `/[一-鿿]\s[一-鿿]/`。mutation 驗收：把 L51 改回 `replaceAll` 版本，該測試必須變紅；不變紅代表牙沒長出來。
3. 重跑 render 產出 HTML＋5 張 PNG，再跑 `node podcast/tools/check-weekly-taiwan-watch.mjs ep48 --slot fri --stage review` 必須 PASS。
4. HTML 與 5 張 PNG 的 SHA 會全數改變；下一輪覆核的 brief 必須帶**新** SHA，`editorial/feed/calendar/card-data` 四份不需要動（缺陷不在資料層），其 SHA 應維持不變——若也變了，代表改動溢出了最小修正範圍，退回。

修好上述一項並附新 SHA 後，我這邊沒有其他保留意見；屆時可直接進 editorial approval。

（另建議但不阻斷：§3.3 的 raw bytes 凍存策略、§6.3 的 `authored_from` 補來源，兩項可排下一輪。）

---

# Claude R2 · 最小修正覆核（唯讀）

- 身份：**Claude**（唯讀覆核；未 render、未寫任何 production artifact、未 commit／push／publish；本節為本輪唯一寫入）
- 時間：2026-08-24（Asia/Taipei）
- 方法論 tag：`static-diff` + `local-tool-run`（唯讀 gate）+ `sandbox-mutation`（mutation 在 `/tmp` 影子樹跑，repo 檔案零改動）

## 1. SHA-256 重算（12/12 逐一重算）

於 `podcast/ep48/每週台股大小事/` 跑 `shasum -a 256 *`，canonical 兩檔另算：

| 檔案 | brief 宣告 | 重算 | 對 R1 | 結果 |
|---|---|---|---|---|
| `EP48-每週台股大小事.html` | `685a6239…e25af4` | 相符 | 已變（R1 `2653a108…`） | ✅ 應變 |
| `01-cover.png` | `4124d639…ba9a61bf` | 相符 | 未變 | ✅ 應維持 |
| `02-preview-1.png` | `a94e9c8d…b07e2b` | 相符 | 未變 | ✅ 應維持 |
| `03-preview-2.png` | `a93a12c1…dfcf61cb31` | 相符 | 已變（R1 `52973586…`） | ✅ 唯一應變 |
| `04-preview-3.png` | `3c774997…f5e1b` | 相符 | 未變 | ✅ 應維持 |
| `05-preview-4-close.png` | `8fcc9723…0e0c65` | 相符 | 未變 | ✅ 應維持 |
| `editorial.json` | `ea733a30…c14ced` | 相符 | 未變 | ✅ 資料層未動 |
| `calendar-feed.json` | `22e6febe…ce33f323` | 相符 | 未變 | ✅ 資料層未動 |
| `calendar.json` | `0880963c…b58e51` | 相符 | 未變 | ✅ 資料層未動 |
| `card-data.json` | `7a95771a…ddffc` | 相符 | 未變 | ✅ 資料層未動 |
| `card-format-system.md`（canonical） | `9dc1e87b…19cbb` | 相符 | 未變 | ✅ |
| `audience-brief.json` | `f8571448…97490d` | 相符 | 未變 | ✅ |

**12/12 與 brief 逐字相符**；資料層四份（editorial／feed／calendar／card-data）與 R1 完全相同 bytes → 修正沒有溢出到資料層，符合 R1 §判定「若資料層也變＝退回」的條件。像素只動 03，其餘四張 PNG 維持原 hash，**最小修正成立**。

**HTML 可重導出（byte-equivalent witness）**：以 repo 現行 code 就地重算（純記憶體，不落檔）
`renderWeeklyTaiwanWatchHtml(buildWeeklyTaiwanWatch(loadWeeklyTaiwanWatch(dir)), { reviewStatus: editorial.review.status })`
→ sha256 = `685a6239c1ac4a7f0f3d7df6959c96f56ca354f82ca0211cfb73230adee25af4`，與磁碟上的 current HTML **逐 byte 相同**。current HTML 是「現行資料＋現行 code」的決定性產物，沒有手改漂移。
另核：資料層來源 fact 仍是 `輝達將先公布 FY27 Q2 結果與 CFO 書面說明，接著舉行法說。`——缺陷確實只在 render 期，資料沒有被改去繞過。

## 2. 卡 3 實際開圖

實開 `EP48-每週台股大小事-03-preview-2.png`（1080×1080）：

- fact 行現為 `輝達將先公布 2027 會計年度第二季結果與財務長書面說明，接著舉行法說。` — **「第二季結果」已連成一體，多餘空格消失**。
- 未引入新缺陷：標題 `輝達法說，先聽下一季怎麼說` 仍單行不溢框；fact 單行結束於「。」不換行不裁切；重點框兩行；三列 detail 高度均分、文字皆單行；footer 單行 `官方：NVIDIA IR｜交叉：IG Group｜ADI 是需求的第一個訊號，輝達是第二個` 完整不截斷；日期 `2026-08-27(Thu)` 與橘字時間標 baseline 對齊正常。
- 版面其餘元素（section tag `下週前瞻 2/4`、folio `03`、頁碼 `3/5`）與 R1 所見一致。

**全 HTML 同類掃描（比 R1 更寬的 pattern）**：去標籤後逐行掃 `[\p{Script=Han}）】」]\s+[\p{Script=Han}]`（除 Han-space-Han 外，另含全形括號／引號後夾空格）→ **0 命中**。current HTML 沒有殘留的行內夾空格。

## 3. 修正 code 與 mutation 咬合度

現行 `podcast/tools/lib/weekly-taiwan-watch-render.mjs:51`：
```js
.replace(/\s*\bFY27 Q2\b\s*/gu, ' 2027 會計年度第二季')
```
與同函式其餘規則（`CFO`／`EPS`／`optical、power`）的吃空白寫法一致，且保留中文前單一空格 → 與 R1 §最小修正第 1 點逐字相同。

**mutation witness（我自己跑，非採信 brief）**：把 `podcast/tools/lib`＋`podcast/tools/*.schema.json`＋`podcast/data` 複製到 `/tmp/wtw-mut/`（`node_modules` 用 symlink），**repo 零改動**。
- 影子樹未 mutate 時：`node --test weekly-taiwan-watch.test.mjs` → `tests 33 / pass 33 / fail 0`（與 repo 內直接跑的結果相同）。
- 影子樹把該行改回舊 `.replaceAll('FY27 Q2', '2027 會計年度第二季')` → `pass 32 / fail 1`，失敗訊息：
  ```
  AssertionError: The input was expected to not match /[\p{Script=Han}] +[\p{Script=Han}]/u.
    actual: '先公布 2027 會計年度第二季 結果與財務長書面說明。'
  ```
  **actual 逐字就是 `第二季 結果`，牙是真的咬到舊實作。**
- 測試 fixture（`weekly-taiwan-watch.test.mjs:226`）已改成完整 `先公布 FY27 Q2 結果與 CFO 書面說明。`，三條斷言（完整句存在／不得 Han-space-Han／必須連成 `第二季結果與財務長書面說明`）都在，符合 brief 所述。
- repo 內正向跑：`node --test podcast/tools/lib/weekly-taiwan-watch.test.mjs` → **33/33 PASS**。

**非阻斷但必須記錄：gate 範圍被收窄，semantic class 沒關掉（鐵律 11）**
R1 §最小修正第 2 點要求的是「**渲染輸出**去標籤後不得命中 `/[一-鿿]\s[一-鿿]/`」；實作把 `doesNotMatch` 只套在 `fiscalQuarterFact` 這一句上。差別可證：在影子樹用**修正後的正確 code** 跑同一支測試並印出全頁 visible text——

```
WITNESS: "    美國懷俄明州 當地會期｜時間表未公開"   HanSpaceHan-in-full-visible: true
ℹ tests 33  ℹ pass 33  ℹ fail 0
```

即：測試自己的 fixture 產出的 HTML **現在就含有一處 Han-space-Han**（`州 當`），但因為斷言只看 FY27 那句，33/33 照樣全綠。根因是同函式還有兩條規則沒吃尾端空白：

- `.replaceAll('Wyoming', '美國懷俄明州')` → `Wyoming 當地會期` 變成 `美國懷俄明州 當地會期`（Han-space-Han）
- `.replace(/\s*\bFOMC\b/gu, …)` → `沒有 FOMC 或 CPI` 變成 `沒有聯準會利率會議（FOMC） 或消費者物價（CPI）`（全形括號後夾空格）
- 另有邊界：`' 2027 會計年度第二季'` 的前導空格是無條件加的，若某期 fact 以 `FY27 Q2` 開頭，輸出會是行首空格（`" 2027 會計年度第二季結果先出。"`）。

**對本輪 current artifacts 無影響**（§2 全 HTML 寬掃 0 命中，EP48 沒有用到 Wyoming／FOMC 字樣的可見文案），故不 BLOCK；但這是「同一 semantic class 只修了單點」，下一期只要 fact 出現 `Wyoming` 或 `FOMC`，同型缺陷會直接印給使用者而 33/33 仍全綠。**列為 EP49 開工前必修**：把斷言提升到全頁 visible text，並同步把上述兩條規則改成 `\s*…\s*` 版本（順序：先修規則再升斷言，否則升了就紅）。

## 4. 重跑 review gate 與公開文案

- `node podcast/tools/check-weekly-taiwan-watch.mjs ep48 --slot fri --stage review` → **PASS**：`每週事件圖卡 2 組／10 張與資料判讀綁定`，兩組各 5 張逐張列出，卡 3 列為 `3/5 2026-08-27(Thu)｜台灣時間約 04:20 財報｜05:00 法說｜輝達 FY27 Q2 財報與法說`。該 gate 由 `editorial+calendar` 重建 card-data 與磁碟比對，等同再次確認資料層未被手改。
- 公開文案掃描（HTML／card-data／editorial／calendar／calendar-feed 五檔）：`我｜我們｜押｜賭｜猜對｜下注｜梭哈｜答案` → **0 命中**。
- Podcast carve-out 完整（canonical hash 未變，原文 quote 逐字仍在）：
  - L117「這是 carousel 的載體壓縮規則，**不外溢到 Podcast 口播**。Podcast 仍依 `voice-profile-奎叔.md` 的 speech act 自然用「我」承擔判斷、成績與認錯」
  - L177「這是 carousel 的呈現規則；Podcast 口播仍依 `voice-profile-奎叔.md` 自然使用「我」承擔判斷。」
  - L437 gate 表「Podcast 口播不在 scope」

## 5. `下週族群風向` 未被修改

- `git status --porcelain podcast/ep48/下週族群風向` → 只有一行 `?? podcast/ep48/下週族群風向/`（整包 untracked），**無任何 M／D 條目**。
- 目錄內 7 檔 mtime 全為 `2026-08-23 20:26`（`shot.mjs` 20:21），與本輪（2026-08-24）無交集。
- 本輪對該目錄只做 `git status` 與 `ls`，零寫入。✅

## 判定

# PASS

R1 唯一阻斷項（卡 3 `第二季 結果` 多餘空格）已修，且：修正落在 renderer 單行、資料層四份 bytes 完全未動、只有卡 3 像素與 HTML 改變、HTML 可由現行資料＋現行 code byte-equivalent 重導出、正向 33/33 綠、mutation 在我自己的影子樹確實變紅且 actual 為 `第二季 結果`、review gate PASS、公開卡面零自稱零博弈框架、carve-out 完好、`下週族群風向` 未動。

**current artifacts 可進 editorial approval。**

未結的兩項承接自 R1、加上本輪新增一項，皆不阻斷本次放行，但請排進下一輪：
1. §3 的 gate 範圍收窄＋`Wyoming`／`FOMC` 兩條同類規則（**EP49 開工前必修**，否則同型缺陷會全綠出貨）。
2. R1 §3.3：KC Fed PDF raw bytes 未凍存，`raw_sha256` 現已無法重新導出（改走 `freezeRaw` 或標 `volatile_bytes` 並以內容斷言為 oracle）。
3. R1 §6.3：`editorial.json.authored_from` 未涵蓋卡 3「健策／高力」的實際出處（`research.md:87`／`draft.md:208`）。

---

## Codex release 確認（2026-08-24 12:29 +08:00）

REVIEWER: Codex

- 採納 Claude R2 `PASS` 後，另把未觸發的 renderer fallback 從「我會看什麼」改成 profile 的中性標籤；`weekly_taiwan_watch` 預設為「重點看什麼」，Podcast 不在此 renderer scope。
- 同時收掉 Claude R2 指出的同類空格漏口：`FY27 Q2` 不再無條件加行首空格，`FOMC`／`CPI`／`Wyoming` 轉換吃掉多餘尾空白；全頁 Han-space-Han 與 fallback 第一人稱都有 regression assertion。
- 修補後重畫 review，current HTML 與 5 張 PNG SHA 和 Claude R2 覆核對象逐字相同，證明這兩個預防性修補沒有改動 EP48 current pixels。
- editorial 由 Claude CLI 與 Codex 雙 reviewer 核准，`approved_at=2026-08-24T12:29:10+08:00`；release renderer PASS，5 張 PNG 與 review 圖檔 SHA 完全相同。
- release SHA-256：
  - HTML `610667e4f4aa3190b92413dc9887a3ba42e42b086d75e5e58514e69c1c16c2e8`
  - editorial `08f5580e6714f6713e73e2fb080acfeceea7b749c7dda0df13b6001e0042dd76`
  - card-data `fb66ec72f25a893a07041bd1060ac54c5215034967e76d8304f56b8fea918965`
  - PNG 01 `4124d639c384660b6163f40aae02f91bb5dc54a1e98cf91a599efa34ba9a61bf`
  - PNG 02 `a94e9c8d865c23a38b7bb08d8b1e89c7f3032173f47a9e145c01d0275bb07e2b`
  - PNG 03 `a93a12c1193f369e26d364d38305d4e0f941eb4f1ce9318e6b1999fdcf61cb31`
  - PNG 04 `3c774997e9795a38bf38d141654473e11f490a923406577dbe0debf30e9f5e1b`
  - PNG 05 `8fcc9723a3b3ec3e7ca66ba5255373a5572159f5b54fe663a6faa2bad60e0c65`
- `下週族群風向` 未修改；本輪只完成本機 release artifact，未 publish／未 deploy。

Codex 判定：**PASS**。
