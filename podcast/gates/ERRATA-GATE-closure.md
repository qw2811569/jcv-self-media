# `ERRATA-GATE` 五欄 closure（鐵律 11）

錄音待更正 ⚠ 條目的裁處 gate（Brief 3A）。實作：Qwen（`feat/errata-gate`，base `origin/main` @ 838dd42）。
爆炸鏈：EP42 上架 17 天、`recording-corrections.md` 建立 16 天，一條更正都沒出去；EP42-45 累積的 ⚠
零處置、零對外更正、**零 gate 會叫**。本檔記 closure 證據；mutation 證據依鐵律 11 留非實作者（Codex）跑。

---

## INVARIANT

**出貨 `ep<N>` 時，`ep<N-1>` 與更早集數的 `recording-corrections.md` 裡每一條 ⚠ table row
都必須有合格裁處**——裁處 = `corrections-dispositions.json` 裡一筆
`{key, type, anchor[, reason]}`，四選一：`已對外更正`／`已封鎖 Shorts`／`判定不對外`／`已重錄`。

**兩層生效（sinceEp = 47）**：

- `ep ≥ 47`（governed）：未裁處 ⚠ → **exit 1 擋出貨**，點名哪集哪條。不設滾動窗、不設日落。
- `ep < 47`（pre-gate）：未裁處 ⚠ 只列積欠不擋出貨——舊集在規則存在前已出貨，
  拿舊帳永遠綁架新集是 brief 明文禁止的失敗模式；但積欠每次跑都印、逐條裁處才消失。

**裁處合格性的最低門檻**（擋「欄位有填就算」）：
每種 type 都要 `anchor` ≥ 8 字（receipt）；`判定不對外` 另需 `reason` ≥ 20 字，
且同集內 `判定不對外` 的 reason／anchor 不得互相重複；一 key 恰好命中一條 ⚠ row
（0 命中＝孤兒、≥2 命中＝太寬，都擋）。

## DISCOVERY

⚠ 條目的語法錨點＝**table row 內含 U+26A0（容忍 U+FE0F 變體）**。現況語料實掃
（`grep -n '⚠' ep4{2,3,4,5}/recording-corrections.md`，2026-08-18(Tue) 主 clone 工作樹）：

```
podcast/ep42/recording-corrections.md:12:| ⚠ 「緯創總共最後收在 165.5」 | 收 **176.0** | …停損線，不是收盤價…
podcast/ep42/recording-corrections.md:13:| ⚠ 「鴻海是收在 242.85」 | 收 **250.5** | …
podcast/ep42/recording-corrections.md:14:| ⚠ 「力成輸大盤三點九個百分點」 | **13.09** 個百分點 | …
podcast/ep42/recording-corrections.md:15:| ⚠ 「金融保險漲了 5.44%」 | **+4.55%** | 數字順序講反了
podcast/ep42/recording-corrections.md:16:| ⚠ 「欣興每股賺五塊四五」 | **8.45 元** | …
podcast/ep42/recording-corrections.md:23:| ⚠ 「有64**張**股票是他跌到不能再跌了」 | 64 **檔** | …字幕會把錯字放大…
podcast/ep42/recording-corrections.md:31:| `[18:38]` 「你看一下**銀幫**」… | 銀幫 | **未解**。…⚠ 我第一版手改…寫成「鴻準」…
podcast/ep43/recording-corrections.md:45:| `[00:17]` | 「上半年從 10 萬創造到 **5000 萬**」 | …2000 萬… | ⚠ 兩集口徑差 2.5 倍…
podcast/ep45/recording-corrections.md:11:| `[12:19]`–`[12:24]` | ⚠ 「那緯穎它在第二季每股賺了 8.43 元」 | **80.43 元** | …
podcast/ep45/recording-corrections.md:12:| `[14:52]`–`[14:56]` | ⚠ 「最差是宏捷科 30.86%」 | **負** 30.86% | …
podcast/ep45/recording-corrections.md:14:| `[21:15]`–`[21:18]` | ⚠ 「大概是 10.08 倍」 | 15.08 倍…
podcast/ep45/recording-corrections.md:15:| `[23:32]`–`[23:35]` | ⚠ 「中間是 27.89 倍」 | 17.89 倍…
podcast/ep45/recording-corrections.md:16:| `[24:04]`、`[24:49]` | ⚠ 「3.89 億」 | 3.98 億…
podcast/ep45/recording-corrections.md:18:| `[29:20]`–`[29:22]` | ⚠ 「8 月 12 禮拜二」 | 2026-08-04（星期二）…
```

**14 條**（EP42×7、EP43×1、EP44×0、EP45×6）。另有 3 處**非 table-row** 的 ⚠ 不列管，
實掃確認不影響計數：`ep42:8`（散文「標 ⚠ 的會影響聽眾判斷」）、`ep42:25`（blockquote 註記）、
`ep42:33`（散文「其中前五條（標 ⚠）」）。

**計數口徑與 brief「15 條」的差异（誠實紀錄）**：brief 稱四集 15 條；本 closure 語法口徑實數為 14。
可重建的 15 = 13（漏數 `ep42:31` ASR 欄內 ⚠）＋ `ep42/delivery-vs-script.md` 的 2 個 `### ⚠` 標題
（該檔共有 3 個 ⚠ 標題級發現）。本 gate 只掃 `recording-corrections.md`（見 SURFACES），
delivery-vs-script 的 3 條另列於「不在本 gate 範圍」。

**表頭排除**：分隔列（`|---|`）上一列判為表頭不列管——防「表頭欄名含 ⚠」的假陽性。

## SURFACES

**掃**：`podcast/ep<N>/recording-corrections.md`（任何 `ep\d+` 目錄，EP28 起全掃；
四集現存格式互不一致——EP42「待更正」⚠ 在首欄、EP43/45「待確認」⚠ 在說明／錄音原話欄、
EP44 零 ⚠——口徑是 row 級語法，全部直吃，不要求先改檔）。

**裁處面**：`podcast/ep<N>/corrections-dispositions.json`（sidecar，不回填歷史清單檔——
逐字稿與清單是歷史紀錄，裁處是新增的 receipt 層）。

**排除**：`delivery-vs-script.md`（一次性三方對帳分析，非逐集帳本；其 ⚠ 在標題層級，
EP42 限定，見「不在本 gate 範圍」）；`asr-fixes.json`（ASR 專有名詞修正，非口誤裁處域）；
非 table-row 的 ⚠ 文字。

**出貨掛鉤**：`ep-deliverables.check-all.mjs` 無條件 spawn（與 `check-predicate-parity.mjs` 同形）——
積欠必須每次 check-all 都看得見，不能因本集 <47 整關消失。`gate-inventory.test.mjs` 的
exact-equality 清單與 `ep-deliverables.check-all.test.mjs` 的 invocation snapshot／`WED_GATE_COUNT=21`
同步更新（寫死清單是故意的 review signal）。

## BOUNDARY_MATRIX

| verdict | case | 說明 |
| --- | --- | --- |
| 列管（實際） | EP42×7／EP43×1／EP45×6（DISCOVERY 全部 14 條） | `--backlog --root 主clone` 逐條列出，`ep:line` 與 grep 實掃一致 |
| PASS（實際） | EP44 零 ⚠ | 回空陣不崩；不產生裁處義務 |
| PASS（實際） | `ep42:8/:25/:33` 非 table-row ⚠ | 不列管（blockquote／散文） |
| PASS（實際） | ship EP47／EP48 against 主 clone | governed 積欠 0 → exit 0；14 條 debt 照印——**舊帳不綁架新集，這是裁決不是漏抓** |
| PASS（實際·接線） | `check-all ep42` 出現「待更正處置」關（23 關之一） | 該關 ✅＋積欠訊息（此 clone 缺 artifact 的 4 關紅與本 gate 無關） |
| FAIL（合成） | ep47 有 6 條未裁處，ship ep48 | exit 1，首行「EP48 被擋」，逐條 `EP47:line` |
| PASS（合成） | ep47 全裁處（合格 sidecar：已封鎖 Shorts＋判定不對外各一） | exit 0＋已裁處分佈 |
| FAIL（合成） | sweep：兩筆「判定不對外」reason 相同 | exit 1，訊息含「reason…重複＝sweep」 |
| FAIL（合成） | 寬 key（`⚠`，命中全部 row） | 「命中 N 條——一 key 一標的」error |
| FAIL（合成） | 孤兒 key（沒命中任何 row） | 「孤兒處置不生效」error，條目仍列未裁處 |
| FAIL（合成） | governed sidecar JSON 損壞 | exit 1「讀不了」；debt 層損壞只進積欠不擋 |
| PASS（合成） | 兩筆「已封鎖 Shorts」共用同一 anchor | 合法（同一支 Short 刪兩句）——唯一性只壓「判定不對外」 |
| FAIL（合成） | anchor < 8 字／enum 外 type／缺 key | 逐案擋住並點名欄位 |
| PASS（合成） | ship ep<N> 時 E ≥ N 的集數 | 不本次受檢（brief：查 ep<N-1> 與更早） |

測試：`lib/errata-corpus.test.mjs`（27 支）＋`check-errata-dispositions.test.mjs`（10 支，
spawn 真 CLI × hermetic temp tree × `--root`）。全套 `npm test` 204 node pass＋29 python OK。

## MUTATION_EVIDENCE

**依鐵律 11，實作者（Qwen）不自證。** 以下 mutation 清單留 Codex 跑：基準 = `npm test` 204 pass／0 fail；
每個 mutation 預期 ≥1 支測試被殺，還原後回 0 fail。備份還原用 `cp`（不是 `git checkout`，
新檔已 staged 未 committed）。

| # | mutation（file:line 錨點） | 預期殺手 |
| --- | --- | --- |
| M1 | `lib/errata-corpus.mjs` `SINCE_ERRATA_GATE = 47` → `42` | lib「SINCE_ERRATA_GATE = 47」· CLI「backlog pre-gate 不擋 exit 0」（ep42 翻入 governed）· CLI「ship EP46 不適用」 |
| M2 | `lib/errata-corpus.mjs` 拔掉 `headerIdx` 表頭排除 | lib「表頭列即使含 ⚠ 也不算條目」 |
| M3 | `lib/errata-corpus.mjs` 拔 `if (shipEp !== null && ep >= shipEp) continue` | lib「正在出的集數自己的 ⚠ 不在本次檢查範圍」 |
| M4 | `lib/errata-corpus.mjs` `MIN_REASON_CHARS` 20 → 0 | lib「判定不對外缺 reason／太短 → 擋」 |
| M5 | `lib/errata-corpus.mjs` 刪 `seenReasons`／`seenAnchors` 重複檢查 | lib「sweep tripwire」· CLI「sweep 掃法擋得住 exit 1」 |
| M6 | `lib/errata-corpus.mjs` `hits.length > 1` 分支刪除（寬 key 放行） | lib「寬 key 命中多條 → 擋」 |
| M7 | `lib/errata-corpus.mjs` `MIN_ANCHOR_CHARS` 8 → 0 | lib「anchor 空或少於 8 字 → 擋」 |
| M8 | `lib/errata-corpus.mjs` layer 分類改恆 `'governed'` | lib「pre-gate 未裁處 = debt 不擋出貨」· CLI「ship EP48 只剩 pre-gate 積欠 → 放行」 |
| M9 | `lib/errata-corpus.mjs` row 判定從「table row 含 ⚠」改成「任何行含 ⚠」 | lib「blockquote／散文 ⚠ 不算」；現況實跑 EP42 會 7 → 10（ep42:8/:25/:33 誤入） |
| M10 | `ep-deliverables.check-all.mjs` 刪除待更正處置 block（或改 ep≥47 才 spawn） | `check-all.test.mjs` EXPECTED_WED_INVOCATIONS exact equality＋`WED_GATE_COUNT=21`·`gate-inventory` 雙向 exact equality |
| M11 | `lib/errata-corpus.mjs` 孤兒 key error 改成 silent skip | lib「孤兒 key → 擋，條目仍算未裁處」 |

## sinceEp 張力的裁決（brief 指定寫明）

**裁決：兩層＝「blocking 生效線」＋「report-only 積欠」，分界在 sinceEp=47，不用滾動窗。**

考慮過的替代方案與否決理由：

1. **滾動窗（擋最近 K 集）**：EP47 的未裁處到 EP47+K 就靜默降級成 report-only——
   內建腐爛路徑，正是 brief 警告的「永遠只報不擋的裝飾品」的變形。否決。
2. **全部歷史都擋**：EP47 會被 EP42 的 7 條永遠綁架——brief 明文禁止，
   且操作者學會繞路（bypass）後 gate 比沒有更糟。否決。
3. **debt 日落（N 集後消失）**：積欠不會因為沒人處理就變成不存在；靜默消失＝說謊。否決。
4. **debt 升級（欠太久改擋）**：等於把「EP42 綁架 EP52」換個時間重新裝回來。否決。

留下的形狀：governed 層**沒有**時間逃生口（裁處四選一＋receipt 成本極低，拒絕裁處就該被擋），
pre-gate 層**沒有**blocking 權（舊政權下的舊帳只算帳不殺人）。14 條歷史積欠的壓力靠
「每次 check-all 都印」維持可見，不靠 blocking。

## enum 逃生門的對策（Claude 的挑戰）

Claude 判：最大失敗模式是操作者把所有東西掃進「判定不對外」，gate 只驗「欄位有填」不驗「填得對」，
與 VOICE-05 function enum 破口同型。**診斷成立，但結論不是廢 enum**——裁決與理由：

- **廢 enum 更糟**：純自由文字無法機械驗「存在／合格」，gate 退回「有沒有這段字」都判不準，
  也失去逐 type 差異化負擔的能力（鐵律 15：可機械化的不該退回人工判斷）。
- **牙齒不在 enum 成員資格，在 enum 之外的三件事**：
  1. **每種處置都要 anchor**（≥8 字 receipt）——勾 enum 不等於裁處，聲明必附可查證指向；
  2. **「判定不對外」加重負擔**：reason ≥20 字可反駁句子＋同集 reason／anchor 唯一
     （整批貼同一句＝sweep，機械擋）——逃生門的造價被抬到高於誠實裁處；
  3. **一 key 一標的**：寬 key 一把掃結構性不可能。
- **誠實邊界**：靜態 checker 驗不了 anchor 的**真實性**（Shorts 到底封了沒，只有平台知道）。
  本 gate 把「靜默不做」變成「逐條、可 audit、造價不低的聲明」；聲明真假的第二層防線是
  流程層（三方 retro 抽樣對 receipt、鐵律 17 式的破壞性裁決複審），不是這支 gate 能裝的牙齒。

## 不在本 gate 範圍（誠實邊界）

- **anchor 真實性**——見上節；gate 驗格式／粒度／唯一性，不驗事實。
- **`delivery-vs-script.md` 的 3 條 ⚠ 標題級發現**（EP42：命中率 60%→70% 自白消失、
  合規越線叫聽眾別動、「謠言」用詞）——一次性對帳分析、非帳本格式；EP42 屬 pre-gate 層，
  建議併入 EP42 積欠一次性裁處，但不進本 gate 語法口徑。
- **語意判斷「這條該不該更正」**——裁處本身就是那個判斷的紀錄；gate 只強制判斷必須被做出來。
- **EP42 §1-§3 的 severity 高／中章節**（事實錯誤／因果過度延伸／時序）——無 ⚠ 標記，
  屬稿面錯誤紀錄，非本 gate 的 row 級口徑；其中 §1 的卡面已修，剩「對外更正與否」的裁處義務，
  操作者裁處 EP42 積欠時應一併涵蓋（可對該節自行補 ⚠ row 納入列管）。
