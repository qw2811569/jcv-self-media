# EP41 作戰表（週三型）

**§-1 驗算輸出**：`ep-planning-checklist.md` §3 Ledger **尾列 = EP40（7/24 五）** → 本集 `target_episode=EP41`；`air_date=2026-07-29(週三)`（`date -j -f %Y-%m-%d 2026-07-29 +%A` → Wednesday，非心算）；`slot_type=wed`（奇數、節奏正常、無 exception）；`previous_published_episode=EP40`（`ep40/published-calls.json` `published_at=2026-07-26 01:32:30`，已發布）。目錄 `ep41/` 早於本次開工即存在，依 §-1(a) 只作衝突報告、不當集數來源。

**三個窗（§7.2，不可互相冒充）**

| 窗 | 範圍 | 用在哪 |
| --- | --- | --- |
| 交易週子窗 | 2026-07-24(五) 收盤 → 2026-07-29(三) 收盤，3 個交易日 | 第一段大盤、族群榜、全市場漲幅。**`complete_week=false`，口播只能講完整日期範圍，禁稱「完整本週」** |
| 對帳單窗 | 2026-07-21(二) → 2026-07-28(二)，`completeness=full` | 第二段追蹤名單對帳單卡。**不含今天 7/29 的 −3.76%** |
| 開獎窗 | 2026-07-27 → 2026-07-31（EP40 發卡 7 筆） | **不在本集**。週三集禁 formal_reveal |

**追蹤名單現況**：9 檔（3693 營邦 2026-07-27 結算退出 −18.30%）。稿與卡**禁寫「十檔」**，一律講「追蹤名單」。

**資料錨**：全部引 `ep41/research.md` 的編號節，一個字都不新造。
`ep41/market-pack.json`（canonical）· `ep41/sector-board.json`（7/29 窗 promoted）· `ep41/fullmarket-weekly-returns.json` · `ep41/weekly-scorecard-2026-07-28-data.json` · `ep41/biaotai-scan.json`。

**交付物**：`draft.md` / `title-and-description.md` / `research.md` / `rundown.md` / `EP41-每週對帳單-2026-07-28.jpg` / `EP41-本週族群榜-2026-07-29.jpg`（manifest `deliverables.json`）。

---

## 第一段 · 大盤週報（約 6 分鐘）

| # | 工作項 | 類型 | 引哪節 | 備註 |
| --- | --- | --- | --- | --- |
| 1.1 | 開場鉤子：三天蒸發 3,615 點，錢躲去哪 | `midweek_update` | research §3.1 | 加權 43,654.84 → 40,039.18、−8.282381%；櫃買 377.63 → 334.24、−11.490083% |
| 1.2 | 廣度定調（累計／總結口徑，**禁逐日唸**） | `midweek_update` | research §3.1 | 7/29 兩市 339 漲／1,510 跌；跌停 115 檔（上市 64＋上櫃 51）。分母用 漲+跌+平，上市上漲 22.73%、上櫃 11.07% |
| 1.3 | 錢的方向（子窗累計，不逐日） | `midweek_update` | research §3.2 | 三日累計外資 −913.4415 億／投信 +58.1874 億／自營 −623.9692 億／三大法人 −1,479.2175 億（⚠ TWSE 盤後修訂＋本地快取回舊值，已清快取重凍·見 research §3.2 修訂註）。極端單日：7/28 上市外資 −874.85 億、加權 −4.66%、931 跌 55 跌停，§2.2 允許單一崩盤日提一次當定調 |
| 1.4 | 期貨與匯率兩把尺 | `midweek_update` | research §3.3、§3.4 | 外資大台淨空 −76,260 → −82,785（增 6,525 口，**未平倉存量非當日淨額**）；牌告中價 32.38 → 32.37（微升）→ **不得說成台幣貶值驅動** |
| 1.5 | 歸因（**FOMC 時序反證**） | `midweek_update` | research §4.1、§4.2、§4.3 | Fed 聲明台北 7/30 02:00，台股早收 12.5 小時 → 只能說「會前不確定性」，**禁說「決議公布後下殺」**。費半前一晚約 −4%、日股 −1.75%、韓股 −6.01%。中國 DUV 只列次要壓力 |
| 1.6 | 族群榜四件套（先代表股→再收斂族群） | `midweek_update` | research §5.2、§6、§7 | 強：聯一光 +31.9(櫃)／佳凌 +22.2／光鼎 +19.9／日馳 +17.4／先進光 +15.3(櫃)／寶雅 +10.6(櫃)／揚明光 +10.5。弱：台虹 −26.9／愛普* −26.9／慶騰 −27.0(櫃) |
| 1.7 | 上櫃強制點名（§2.1 三條件**全觸發**） | `midweek_update` | research §7 | 差 3.207702pp ≥1pp；上櫃上漲占比 11.07% <40%；上櫃股進全市場頭尾。漲方點聯一光 3441／先進光 3362；跌方點慶騰 4534／光頡 3624 |
| 1.8 | 一字定調 | `midweek_update` | research §4.3、§6 | 定調字待三方 R2 收斂後填（候選：躲）。**禁替任何族群預留週五席位**、**禁池子座標** |

⚠ **不得出現的**：把三日子窗講成「完整本週」；「N 把尺」條列量詞；顏色當名詞（「指數的紅」）；逐日唸法人金額或漲跌家數。

---

## 第二段 · 追蹤名單深度追蹤＋AI 浪潮專題（約 20 分鐘）

| # | 工作項 | 類型 | 引哪節 | 備註 |
| --- | --- | --- | --- | --- |
| 2.1 | ⛔ **不再設「這份名單是什麼」與「對帳單算到哪一天」兩個獨立段落**（2026-07-29 用戶定：每週重複、沒有意義） | — | 本檔 §1 週三第二段鐵則 | 兩項揭露**折進第一次引數字處一句帶過**：「名單是追蹤名單，我沒有每一檔都買」＋「卡算到 7/28，今天這根黑棒沒進去」。9 檔，禁寫「十檔」 |
| 2.2 | 對帳單數字（窗 7/21→7/28） | `midweek_update` | scorecard data.json | 累計 2 紅 7 綠；最強緯創 +17.39，最弱宏捷科 −33.53 |
| 2.3 | 挑 2–3 檔講深（**禁九檔流水帳**） | `midweek_update` | scorecard + research §5 | 主線：ABF／封測整組崩（南電本週 −17.98、景碩 −14.34、欣興 −7.39、日月光 −12.48）vs 組裝（緯創 +13.71、緯穎 +6.30） |
| 2.4 | 3693 營邦結算退出交代 | `midweek_update` | scorecard `exited_this_week` | −18.30%，2026-07-27 結算；下車訊號寫成可判定形式才結得掉 |
| 2.5 | EP40 七筆 frozen calls **中場更新一句** | `midweek_update` | research §5、biaotai-scan | ⚠ **只報新事實、不計分、不下命中失準、不出開獎卡、不寫 error ledger**；明說「週五型集再正式開獎」 |
| 2.6 | 追蹤名單的檢查點制度（event_horizon 改滾動） | `midweek_update` | `docs/podcast/tracking-universe.md` | 下一個檢查點 2026-08-10（每月營收）。可當「名單怎麼維護」的教學段 |
| 2.7 | **AI 浪潮與勞動**（用戶 2026-07-29 指定主題） | `midweek_update` | research §9 全節 | 兩次「未來會很閒」預言（凱因斯 1930 十五小時／Nilles 1976・托佛勒 1980・杜拉克 1993・Cairncross 1997）皆落空（IBM 2014 僅 9%、2019 底仍 <20%）·工業革命工時反增（41.5→53.6 小時/週）·織布機 −98% 人工但織工增加、ATM 40 萬台但行員 50→60 萬（**兩案都要講有效期限**：1930s 飽和／2010 行動銀行）·2026 年 1,250 人調查 31% 工作量增加、其中 43% 至少翻倍·驗證負擔＝責任模糊 |
| 2.8 | 記憶體：Jevons 悖論（1865） | `midweek_update` | research §9.5、§9.6 | ⚠ **用戶原句「價格會壓下來」與現況相反必須改口徑**：長期每 GB 年均 −36%（1957-2020），但 2010 後放緩、2023 起翻漲，2026 伺服器 DRAM 合約價季增 >60%、RAM 年漲 ~89%。可播版＝「長期單位成本往下，但便宜叫出的需求跑更快，現在是短缺把價格推上去」·需求側：位元供給年增 16% 追不上、單顆 AI 晶片 HBM 96/192→216/288GB、1GB HBM 吃 4 倍標準 DRAM 產能、AI 佔 2026 全球 DRAM 產出近 20% |

⚠ **本段禁 `formal_reveal`**：EP40 的 7 筆（緯創／緯穎／鴻海／環球晶／中美晶／華南金／第一金）觀察窗 7/27–7/31，正式開獎在下一個週五型集。

---

## 第三段 · 持倉概況＋本週動作（約 4 分鐘）

| # | 工作項 | 類型 | 來源 | 備註 |
| --- | --- | --- | --- | --- |
| 3.1 | 本週動作：**第一次買做空的權證** | `midweek_update` | 奎叔口述（§7.3 無機器來源） | 合晶、南亞、南亞科、日月光的「售」權證，目前各約 +40%（**未實現、未賣出**） |
| 3.2 | 誠實揭露：日月光投控 3711 在追蹤名單掛「主攻」，手上卻是它的空方權證 | `midweek_update` | 同上 ＋ tracking-universe | 講法待 Qwen R2 判準；不講＝難看，講錯＝混淆名單與持股 |
| 3.3 | 口徑聲明 | — | §7.3(3) | 40% 是權證部位的未實現報酬，**不是**整體持倉報酬；分母講清楚 |

⚠ §1.5：只買未賣**一句帶過**；**禁反事實推算**（「如果不買會怎樣」）；禁把未實現當已實現。

---

## 🎬 短影音（3 支 · 標題與支數必須等於 draft 實際內容）

| # | 標題 | 長度 | 位置 |
| --- | --- | --- | --- |
| 1 | 一天一百一十五檔跌停，還站著的是誰 | 約 80 秒 | 第二段 §2.2–2.5 後 |
| 2 | 凱因斯說一週工作十五小時，今年剩四年到期 | 約 75 秒 | 第二段 §2.7 後 |
| 3 | 第一次買售權證，我在買保險不是在賭空 | 約 70 秒 | 第三段 §3.1 後 |

---

## Gate 鏈（交付前逐支跑，貼實際 console 進 handoff-gate B 區）

```bash
node tools/check-tracking-universe.mjs
node tools/verify-weekly-scorecard.mjs --episode ep41
node tools/check-sector-board.mjs ep41 --market-pack ep41/market-pack.json
node tools/check-predicate-parity.mjs
node tools/check-ep-deliverables.mjs ep41/ --slot wed
node tools/lint-deliverable.mjs ep41/draft.md
node tools/lint-deliverable.mjs ep41/title-and-description.md      # 單檔跑，與 draft 同餵會假紅
node tools/lint-deliverable.mjs ep41/EP41-本週族群榜-2026-07-29.html --profile card
node tools/lint-deliverable.mjs ep41/EP41-每週對帳單-2026-07-28.html --profile card
node tools/check-card-qa.mjs ep41                                   # §8.1 中文日期誤報：以 verify 的 complete_date_weekday_labels 為準
node tools/check-card-source-alignment.mjs ep41
node tools/check-visual-signoff.mjs ep41 --sign <人> --note "<看到什麼>"
node tools/run-negative-fixtures.mjs
node tools/ep-deliverables.check-all.mjs ep41 --slot wed            # 逐行讀，「（不適用）」「尚未接上」不算驗過
```

**收尾**：`bind-recording.mjs` → `ep-planning-checklist.md` §3 Ledger append → 主比喻回寫 `voice-profile-奎叔.md` §8 禁用表 → `voice-feedback.mjs --add` 回收改稿。

---

## 時間軸（T = 2026-07-29）

| 時點 | 動作 | 卡在誰 | 狀態 |
| --- | --- | --- | --- |
| 16:57 | market-pack collect→check→promote | Codex | ✅ |
| 17:30 | tracking-universe event_horizon 改滾動檢查點、gate 改逐檔 typed loader | Claude | ✅ |
| 17:58 | sector-board 7/29 窗重掃→過 gate→promote | Codex | ✅ |
| 18:14 | 兩張卡 render | Codex | ✅ |
| 18:19 | research.md §1–§8 定版 | Codex | ✅ |
| 17:29 | research-depth-audit R1（PARTIAL） | Qwen | ✅ |
| — | R2 交鋒（F3/F4/F5 ＋ 領軍收斂 ＋ 稿的規則） | Codex×Qwen | 進行中 |
| — | rundown → draft → title | Claude | 進行中 |
| — | 卡 QA 鏈 ＋ 視覺簽核 | Codex＋奎叔 | 待 |
| — | check-all 全綠 ＋ handoff-gate 全表 | 三方 | 待 |
