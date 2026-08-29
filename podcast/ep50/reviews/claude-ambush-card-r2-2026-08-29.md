# EP50「下週族群表態」卡：修正後 current-byte 複核（Claude · R2）

- 複核時間：2026-08-29（星期六）
- 複核對象：working tree current bytes（**非** git HEAD；HEAD `c6f05b1` 仍是舊的 ①0／6 檔版本）
- 立場：獨立 reviewer。未採信任何口頭回報，逐項自己重跑、重算、重抓。
- 未修改、未 commit、未 push、未發布、未動 Notion。唯一寫入是本檔。
- 外部查證：TDCC opendata `getOD.ashx?id=1-5` 本輪重抓（2026-08-29(Sat)）。

## DECISION: BLOCK
## PUBLICATION_AUTHORITY: PENDING_OWNER_SIGNOFF

R1 的四項 BLOCK（B1 收據漂移／B2「低檔」無證據／B3 owner 簽名／B4 override 未進版控）在 current working tree **全部關閉或已按授權範圍處理**；R1 的 S1／S2／S3／S4／S5 也一併修掉。四支 gate 在 working tree 全綠（§1）。

**但我抓到一個 R1 沒看到、與 B4 完全同一個 semantic class 的新 blocker：`card-render-receipt.json` 用 sha256 綁著 `published-calls.json`，而這個檔在 self-media repo 是 `??` untracked。** 本輪目標就是 commit/push；照現在的 index 提交下去，乾淨 checkout 的 source-alignment gate 會紅。這是實質 blocker，不是潔癖 — 外部 witness 見 §0。

修法一行：`git add podcast/ep50/published-calls.json`，與 override／TDCC evidence 同一個 commit。修完這一項就是 `PASS_LOCAL_NOT_PUBLISHED`，沒有第二個 blocker。

`owner_signoff` 依授權保持 `null`，這是**發布授權**未完成，不是 artifact 缺陷 — 依 brief 第 7 條分開列在 `PUBLICATION_AUTHORITY`，不計入上面的 BLOCK。

另有一個會擋住下一步的新問題（不擋這次 commit，是主持人簽字時會爆）：`shot.mjs:346` 硬性要求 `owner_signoff === null`，主持人一旦簽下去，renderer 會直接 throw。詳見 §7 N1。

---

## 0. BLOCKER · 收據綁著一個沒進版控的檔（與 R1 B4 同 class，第二次）

### 0.1 事實

`card-render-receipt.json:8` 的 `source_hashes` 有一筆：

```json
"published-calls.json": "25d608d37710311c521abc60c0bf1e681cc407cc69c43ae1b997496ef1406a6a"
```

`docs/self-media` repo 狀態：

```
$ git status --porcelain -- podcast/ep50/published-calls.json
?? podcast/ep50/published-calls.json
$ git check-ignore -v podcast/ep50/published-calls.json     # 無輸出 = 沒被 gitignore
```

而且**不是慣例上不追蹤**——前三集都有 track：

```
ep44 published-calls: TRACKED
ep46 published-calls: TRACKED
ep48 published-calls: TRACKED
ep50 published-calls: NOT-tracked
```

我把所有收據綁到的路徑逐一查版控狀態（`card-render-receipt` 的 7 個 `source_hashes` ＋ 3 個 `template_hashes`、`card-data.generated_from` 10 筆、`forecast-contracts`／`frozen-calls` 的 `path` 欄、`published-calls.assets` 4 張 PNG ＋ `card_source`）—— **只有這一個是 untracked，其餘全部 tracked 或已 staged。** 所以是單點，不是普遍性問題。

### 0.2 外部 witness（不是讀 code 推論）

我先做了一次**無效**的測試：用 `git checkout-index` 匯出 index 版本再跑 gate，得到 exit 0。那個結果沒有意義 —— `card-render-receipt.json` 是 ` M`（改了但沒 staged），index 版是**舊收據**，整棵樹是自洽的舊世界，測不到即將提交的狀態。

有效的測試是：把 current working tree 複製一份、只刪掉那個 untracked 檔（＝模擬「照現在的 index 提交後別人 clone 出來」的樹），再跑 gate：

```
$ rsync -a --exclude '*.mp3' ep50 tools episode-registry.json /tmp/ep50-nopc/podcast/
$ rm /tmp/ep50-nopc/podcast/ep50/published-calls.json
$ cd /tmp/ep50-nopc/podcast && PATH="/opt/homebrew/bin:$PATH" node tools/check-card-source-alignment.mjs ep50 ; echo $?
資料源 6 份
   ✅ 與出圖時一致
❌ 1 份 receipt 記過的資料源已不存在：published-calls.json
   卡圖對不回任何資料版本了。
FAIL: 1 項 — 卡圖與資料源不同步
1
```

對應的 gate 邏輯在 `tools/check-card-source-alignment.mjs:429`：

```js
const srcGone = Object.keys(r.source_hashes ?? {}).filter((f) => !(f in sources))
```

### 0.3 為什麼算 blocker 而不是 SHOULD-FIX

R1 的 B4 就是「三份收據用 sha256 指著一個沒進版控的檔」，修法是 `git add`。這一輪 override 與 TDCC evidence 都補進 index 了，**但同一個 class 換一個檔又漏了一次**。鐵律 16 寫得很直白：同一個 semantic class 連續兩次穿過修法，就要停下來重審模型，不是再補一次窄修。

修法（本輪授權內、與現有 commit 同一批）：

```
git add podcast/ep50/published-calls.json
```

順帶建議把「receipt 綁到的每個 path 都必須在 git index 內」做成 gate 的一條斷言 —— 現在 `check-card-source-alignment` 只驗檔案**在磁碟上存在**，作者端永遠 true，看不見「只活在本機工作樹」這件事。oracle 要用 `git ls-files`，不是 `existsSync`。

---

## 1. 四支 gate 實跑 exit code

**先講一個我自己的錯誤，因為它會影響怎麼讀第一次的結果。** 我第一輪用 `node tools/xxx.mjs ep50 | tail -40; echo $?` 取 exit code — `$?` 是 pipe 最後一段 `tail` 的，不是 node 的，四支全印 `EXIT=0`，其中 source-alignment 其實是 1。改成不接 pipe 重跑才拿到真值。

不接 pipe、預設 PATH：

```
check-card-source-alignment  EXIT=1
check-card-process           EXIT=0
check-card-qa                EXIT=0
check-forecast-contracts     EXIT=0
```

source-alignment 的 1 是**我這台 shell 的 PATH 問題，不是產出物問題**。它的訊息是：

```
卡圖 13 張（rgba_pixels）
❌ 13 張的像素 hash 無法比對（解碼方式不同，不是畫面變了）
   record 用 ffmpeg_rgba_pixels／這台是 rgba_pixels
```

`which ffmpeg` 在 sandbox PATH 下找不到，但 `/opt/homebrew/bin/ffmpeg` **實際存在**。補上 PATH 重跑：

```
$ PATH="/opt/homebrew/bin:$PATH" node tools/check-card-source-alignment.mjs ep50 ; echo $?
資料源 7 份            ✅ 與出圖時一致
卡 HTML 3 份           ✅ 與出圖時一致
renderer 指紋：        ✅ 未變
卡圖 13 張（ffmpeg_rgba_pixels）✅ 與出圖時一致
PASS: 卡圖綁定的資料源、renderer、像素三者皆與出圖時一致
0
```

**四支 gate 在同解碼環境下全部 exit 0。** 另外三支加同一個 PATH 重跑也維持 0。

R1 §6.3 記錄的「這台沒有 ffmpeg」是錯的診斷 — ffmpeg 有裝，只是不在 sandbox PATH 裡。這一輪已在正確環境驗過像素層，鐵律 18 的環境缺口對這一項已關閉。

---

## 2. B2 ·「低檔雙買」→「雙買未反映」— 已修，而且新措辭有資料撐

`EP50-下週族群風向.html:105`：

```html
<div class="quad-label"><span class="dot"></span>① 法人買＋價沒動</div><h3>雙買未反映 · 大戶續增</h3>
```

全檔 grep「低檔」零命中。兩個詞逐一驗：

| 詞 | 依據 | 值 |
|---|---|---|
| 雙買 | `biaotai-scan.json` 3706 `metrics.foreign_lots` / `.trust_lots` | +2,763.564 張／+2,129 張 |
| 未反映 | 同檔 `metrics.excess_pct_points` | **−0.11482** pp（沒跑贏加權，`benchmark.return_pct=2.448153`） |
| 大戶續增 | `tdcc-large-holder-evidence.json:31,37` | 56.91% → 57.00% |

R1 反對「低檔」的三個反證（60 日區間 82.7% 位置、52 週 55.1%、`price.below_ma20=false`／收 92.1 對 MA20 91.45）現在**都不再與卡面文字衝突** — 新措辭完全不談價格位階。這一項關閉。

---

## 3. override 五項補正 — 逐項核對 `biaotai-editorial-override.json`

| brief 要求 | 檔案:行 | 現況 |
|---|---|---|
| +2%→+3% post-result policy-change disclosure | `:59` | ✅ 明寫「主持人打回 Q1 空榜**後才**發現 normal-week 預閘寫成 +2%…神達 +2.333% 正落在修正區間，因此必須連同 A3 反證一起留痕，不能把結果包裝成模型自然選出」。時序（先看到結果、後改規則）自己講出來了 |
| 8/25 單日雙賣 | `:33-38` | ✅ `counter_evidence["2026-08-25"] = {foreign_lots: -3537, trust_lots: -1}` |
| 產業 peer median 未確認 | `:39-40` | ✅ `sector_peer_median_excess_pct_points: -0.2486` ＋ `sector_ruling` 明寫「不符合 A3 prospective policy 的產業確認條件」 |
| 世界由 machine gate 先排除 | `:52-57` | ✅ `disposition` 由 `excluded_by_editorial_override` 改成 **`machine_excluded_then_tdcc_confirmed`**；reason 第一句就是「從未進入 scanner Q1：近兩日投信合計賣超 2,638.901 張，先被機器 gate 擋下」，TDCC 降級退到第二層 |
| A3 非 PASS | `:60` | ✅ `prospective_policy_ruling` 明寫「A3 sector-first 仍是 prospective candidate，paired outcome n=0、superiority_claim=false…也不冒充 A3 PASS」 |

**8/25 雙賣我不採信手填值，回頭對 scanner 原始逐日：**

```
biaotai-scan.json  evidence[3706].daily_institutional
2026-08-24(Mon)  foreign +3241.595  trust +1197.0
2026-08-25(Tue)  foreign -3537.0    trust    -1.0   ← 當日雙賣
2026-08-26(Wed)  foreign  +292.36   trust   -14.0
2026-08-27(Thu)  foreign +1486.35   trust    -1.0
2026-08-28(Fri)  foreign +1280.259  trust  +948.0
```

**逐位元相符。**（`official_source_row_present` 五天都 true。）

R1 的 S1（5347 三份檔案理由不一致）也一併修好，三份現在同文：

- `biaotai-editorial-override.json:52-57`
- `frozen-calls.json:170-174`（`disposition` 在 `:172`）
- `下週族群風向/card-data.json:493-497`（`disposition` 在 `:495`）

`forecast-contracts.json:149-158` 的 `excluded_scanner_q1_stock_ids` 仍只列 `["6670"]` — 這是**對的**，因為 5347 從未進 scanner Q1，本來就不該列在「被編輯排除的 scanner Q1」裡。四份現在語意一致。

R1 的 S4（`tdcc_source` 誤標 FinMind Sponsor 級 endpoint）也修了：`:32` 現在指向 `ep50/tdcc-large-holder-evidence.json（TDCC 官方最新 CSV＋官方歷史查詢；twsthr.info 第二源）`，與實際取得方式一致。

---

## 4. TDCC 是否真的由 levels 12–15 重算 — 我做了四個 mutation，全部咬住

### 4.1 gate 本體（`下週族群風向/shot.mjs`）

```js
:346  ensure(editorialOverride.owner_signoff === null, '不得把模型裁決冒充主持人簽核')
:348  ensure(tdccEvidence.schema_version === 'tdcc-large-holder-evidence-v1' && tdccEvidence.episode === 'EP50', ...)
:349  const tdccLargeHolderPct = (stockId, date) => {
:353    const levels = ['12','13','14','15'].map((level) => Number(observation.level_pct?.[level]))
:354    ensure(levels.every(Number.isFinite), `TDCC evidence ${stockId} ${date} 級距 12–15 不完整`)
:355    const recomputed = Number(levels.reduce((s, v) => s + v, 0).toFixed(2))
:356    ensure(Math.abs(recomputed - Number(observation.computed_large_holder_pct)) < 0.001, `... 加總不符`)
:461  const tdccStartDate = dateOnly(scan.metadata.price_start)
:462  const tdccEndDate = dateOnly(scan.metadata.week_end)
:465  ensure(tdcc && Math.abs(Number(tdcc[tdccStartDate]) - tdccStart) < 0.001 && Math.abs(Number(tdcc[tdccEndDate]) - tdccEnd) < 0.001, `Q1 ... override 與 TDCC raw evidence 不符`)
:466  ensure(tdccEnd >= tdccStart, `Q1 ... 未通過 TDCC 大戶未下降驗證`)
```

R1 的 S5 兩個病灶都拔掉了：**日期不再 hardcode**（`:461-462` 從 `scan.metadata` 取），**不再是手填值互比大小**（`:465` 拿 override 的百分比去對 `:355` 由級距重算出來的值）。

### 4.2 mutation 實測（隔離 fixture，未碰正式 artifacts）

renderer 有 `EP50_RENDER_EP_DIR` 環境變數（`shot.mjs:14`）可指到隔離目錄。我把 ep50 複製到 `/tmp/ep50-mut/ep50`（排除 mp3／srt／txt），baseline 先跑通，再逐項 mutate、每次 `cp` 還原：

| # | 改什麼 | 期望 | 實測 |
|---|---|---|---|
| M-A | override `"2026-08-28": 57` → `58`，evidence 不動 | 抓到不一致 | `exit=1` · `Error: Q1 3706 override 與 TDCC raw evidence 不符` |
| M-B | evidence `"15": 53.88` → `54.88`，`computed` 留 57.0 | 抓到加總不符 | `exit=1` · `Error: TDCC evidence 3706 2026-08-28 加總不符` |
| M-C | evidence 與 override **一起**改成 8/28 降到 56.0（自洽的假資料） | 抓到大戶下降 | `exit=1` · `Error: Q1 3706 未通過 TDCC 大戶未下降驗證` |
| M-D | `owner_signoff: null` → `"kuishu"` | 擋偽造簽名 | `exit=1` · `Error: 不得把模型裁決冒充主持人簽核` |

四個都 fail-closed，且**還原後 sha256 回到原值**（`8f48b44d…` / `5047e792…`），確認 mutation 真的落地又真的還原。M-C 特別重要：它證明就算把 evidence 和 override 同時改成互相自洽的假資料，第二道 `tdccEnd >= tdccStart` 還是會擋 — 這不是零鑑別力的 gate。

### 4.3 我自己去 TDCC 重抓，不信檔案裡的數字

```
$ curl -sS "https://opendata.tdcc.com.tw/getOD.ashx?id=1-5" -o tdcc.csv
$ shasum -a 256 tdcc.csv
95960f0f828ade074a2e817ce42202488fd3e53522e07b8b8656ff0f469b3dd1
```

**這個 sha256 與 `tdcc-large-holder-evidence.json:10` 的 `response_sha256` 逐位元相同**（`response_bytes: 2359165` 也相符）。也就是說 evidence 檔登記的官方回應，我今天重抓拿到同一份 bytes。

逐級重算（`資料日期` 欄全為 `20260828`）：

```
3706  levels {12:1.13, 13:0.98, 14:1.01, 15:53.88}  sum = 57.00
5347  levels {12:1.50, 13:1.13, 14:0.97, 15:79.69}  sum = 83.29
```

與 `tdcc-large-holder-evidence.json:37`（3706 → 57.0）、`:55`（5347 → 83.29）**完全一致**。

2026-08-21 那一側官方 opendata 只留最新一週，無法今天重抓；evidence 標的來源是 `historical_official_query` ＋ `twsthr.info` 第二源（`:13-21`），與 R1 當日雙源實查的 56.91／83.50 相符。**這一側我沿用 R1 的外部查證，沒有重做，明寫在誠實邊界。**

---

## 5. 上櫃基準與卡④標題

### 5.1 「所屬市場指數」— 已改，且與實際基準相符（R1 S2 關閉）

`EP50-下週族群風向.html:114`：

```html
<div class="quad-label">… ③ 外資投信雙賣＋股價貼近所屬市場</div><h3>雙賣，流出要避</h3>
<div class="rule">相對所屬市場指數差在 ±5 個百分點內</div>
```

quad-label 與 rule 兩處都改了。對照 scanner 實際用的基準：

```
6435 大中 上櫃  bench 櫃買價指數 tradingIndex 4.017869%  excess −0.432211
6291 沛亨 上櫃  bench 櫃買價指數 tradingIndex 4.017869%  excess −0.929066
3706 神達 上市  bench 加權價指數 FMTQIK      2.448153%  excess −0.114820
```

③ 格兩檔都是上櫃、都用櫃買，新措辭正確。④ 格 `:120` 仍寫「贏大盤超過 2 個百分點＝失準」— 這一格是**開獎**基準，`published-calls.json` `benchmark` 欄寫「扣同窗 TAIEX 發行量加權股價報酬指數」，用「大盤」是對的，兩處不衝突。

### 5.2 卡④標題交代七檔（R1 S3 關閉）

`:100`：`<h2 class="inner-title">神達可埋伏，<span class="o">另外六檔不追</span></h2>` — **1＋6＝7**，不再是 1＋4＝5。與卡③ `:79` 的「1 檔可埋伏，2 檔已噴」＋ note「另外 4 檔是雙賣或法人分歧」＝1＋2＋4＝7 同口徑（一個是二分、一個是三分，但兩者總數都閉合到 7，掃讀不會數不齊）。

### 5.3 1080 與 240px 可讀性 — 兩個尺寸都實際看過

我把三張 current PNG（原生 2160×2160）用 `sips` 降到 1080 與 240 逐張看：

- **1080 卡④**：標題「神達可埋伏，**另外六檔不追**」橘字對比清楚；四格改成 2×2 佈局後，① 只有一檔也不再像 R1 §3.3 說的空掉三分之二（① 與 ③ 對稱、② 與 ④ 對稱）；quad-take「埋伏只留神達；精材、玉晶光已噴不追；另外四檔只看風險。」在最底一行完整可讀。
- **240px 卡④**：主標可讀、四個象限標題（雙買未反映／已發動・追高別上／雙賣，流出要避／看戲別當佈局）可辨；個股名與代號會糊，但那是細節不是答案。
- **240px 封面**：主標「下週 誰先表態？」與橘色「埋伏先看神達。」清楚可讀。
- **1080 卡③**：七檔表格逐列可讀，「訊號角色」欄（可埋伏／已發動／雙賣風險／法人分歧）與 footer「埋伏 1 · 已發動 2 · 風險 4」都在。

brief 指定的 `.tmp/ep50-ambush-fix/final-visual/card04-r2-240.png`（`23be7013…`）我確認就是 **current 卡④降到 240 的同一份 bytes**：我自己 `sips -Z 240` 出來的檔案 sha256 也是 `23be7013644c6c8b1c2c588ed9ad1bbdf2de2a0e8a33c8d90421e5b04fe86040`，逐位元相同。它不是另一版預覽圖。

---

## 6. 版控與收據 — B1／B4 關閉

### 6.1 override 與 TDCC evidence 已進 git index（B4 關閉）

`docs/self-media` 巢狀 repo `git status --porcelain`：

```
A  podcast/ep50/biaotai-editorial-override.json
A  podcast/ep50/tdcc-large-holder-evidence.json
 M podcast/ep50/card-process-receipt.json
 M podcast/ep50/card-render-receipt.json
 M podcast/ep50/下週族群風向/EP50-下週族群風向.html
 M podcast/ep50/下週族群風向/card-data.json
 M podcast/ep50/下週族群風向/shot.mjs
 M podcast/ep50/下週族群風向/EP50-下週族群風向-{01,03,04}*.png
```

兩份 provenance 都是 `A `（staged），不再是 `??`。**brief 第 6 條達成。**

但同一次檢查暴露了 §0 那個 blocker：`published-calls.json` 仍是 `??`，而 `card-render-receipt.json:8` 綁著它的 sha256。B4 修的是 override，沒有回頭掃「還有沒有別的收據綁到 untracked 檔」。

### 6.2 收據 hash 已跟上重畫（B1 關閉）

`card-render-receipt.json`（`recorded_at 2026-08-29 10:39:57`）對磁碟現值：

| 綁定 | 收據 | 磁碟 |
|---|---|---|
| `下週族群風向/EP50-下週族群風向.html` | `e2ea0cda…` | `e2ea0cda…` ✅ |
| `下週族群風向/card-data.json` | `d8ab3a39…` | `d8ab3a39…` ✅ |
| `biaotai-scan.json` | `5bded0e6…` | `5bded0e6…` ✅ |
| `tdcc-large-holder-evidence.json` | `8f48b44d…` | `8f48b44d…` ✅ |

`card-data.json` 的 `generated_from` 十個來源 hash 我逐一算磁碟實檔比對，**十個全 OK**（`verdicts.computed.json` `f3c0402a` / `scoring-population.json` `53d09df9` / `biaotai-scan.json` `5bded0e6` / `selection-first-pass.json` `ca32195e` / `selection-preflight.json` `2163d542` / `selection-finalization.json` `2ac0dc9c` / `biaotai-editorial-override.json` `5047e792` / `tdcc-large-holder-evidence.json` `8f48b44d` / `frozen-calls.json` `5b90dfec` / `forecast-contracts.json` `44ecb22b`）。

`published-calls.json` 的四張 PNG `sha256` ＋ `bytes` 也逐張對磁碟，**四張全 OK**。

### 6.3 收據文字內容已重寫（B1 的另一半）

R1 抓到的三處舊卡描述都改了：

- `card-process-receipt.json` `/reviews/2/items/CARD-COVER-02/note`：現在寫「埋伏先看神達；精材、玉晶光已噴；另外四檔只看風險」，並把舊版列為「**淘汰平淡候選**：下週 6 檔，①0／②2／③2／④2，因只報內部分桶且漏掉真正埋伏候選而退稿」— 舊版沒被刪掉，改成留痕當反例，這比直接抹掉好。
- `/reviews/2/items/CARD-AUD-01/note`：已列出神達等**七檔**同序。
- `/reviews/2/audience/current_conflict`：已改成七檔版本，不再是「新一輪沒有任何股票通過埋伏格」。
- `:177` reviewer 欄誠實寫「Claude CLI（R1 current-byte 敵意複核；**BLOCK 項已修，R2 待複核**；NOT_PUBLISHED）」— 沒有把 R2 講成已完成。

### 6.4 額外自證：乾淨 root 重生逐位元相同（鐵律 16）

我用 `EP50_RENDER_EP_DIR=/tmp/ep50-mut/ep50` 從隔離目錄跑完整 renderer，QA 全過、`SHOT 4 PNG files · atomic group promote PASS`，然後把重生產物與正式 artifacts 逐檔比 sha256：

```
SAME  frozen-calls.json                       5b90dfec…
SAME  forecast-contracts.json                 44ecb22b…
SAME  下週族群風向/card-data.json              d8ab3a39…
SAME  下週族群風向/EP50-下週族群風向.html      e2ea0cda…
SAME  01-封面 / 02-上週開獎 / 03-籌碼矩陣 / 04-排行（四張 PNG bytes 全同）
```

**連 PNG 都 byte-equivalent。** 這比 source-alignment 的像素 hash 更強：它證明磁碟上這四張圖就是 current HTML＋current 資料源渲染出來的結果，中間沒有手改過的圖。

---

## 7. 新發現（不是本輪 artifact blocker，但要記）

### N1 · `shot.mjs:346` 讓 `owner_signoff` 永遠填不進去 — 主持人簽字那一刻會爆

```js
ensure(editorialOverride.owner_signoff === null, '不得把模型裁決冒充主持人簽核')
```

這條的**意圖**是防偽造（M-D 證明它擋得住），但它是 `=== null`，不是「不得是模型名」。後果：主持人真的看過並簽下去之後，只要再跑一次 renderer（或任何人重跑重 seal），**就會 throw 而出不了圖**。等於「簽核」與「可重生」二選一。

修法建議（下一輪，不在本輪授權內）：改成 allowlist 語意 —
`ensure(o.owner_signoff === null || (typeof o.owner_signoff === 'object' && o.owner_signoff.by && o.owner_signoff.at && o.owner_signoff.by !== o.editorial_decision_by), ...)`，讓「未簽」與「人簽」都合法、只擋「模型自簽」。

### N2 · `cross_model_review` 欄仍不存在（鐵律 17）

R1 的 B3 建議補這一欄，因為 6670 與 5347 兩筆是**作為排除依據的裁定**。`grep -rn cross_model_review ep50/` 只命中 R1 review 本身。

實質上跨模型複審**已經發生**（Codex 執行、Claude R1／R2 複核，本檔就是那份 artifact），只是沒有落成結構化欄位。所以我不把它算成 artifact blocker，但主持人簽字那一次應該連同補上，指向本檔 sha256。

### N3 · R1 的 S6 未處理（沿襲 EP48，非本輪回歸）

卡② `:49-72` 仍缺兩樣：

- §4.1:152 要求的「四詞白話 inner-note」— 從標題直接跳到 score strip（大中／中／失準／平手四個 pill 沒有任何地方解釋）。
- §4.1:166 要求的「M/D（EP.NN）發的表」m-note 與欄頭帶窗 — 欄頭仍是「上週 call／本週實際／判定」，絕對日期只出現在 footer（`本週實際窗 2026-08-24→2026-08-28`）。

兩個相對詞「上週／本週」第一次出現時沒掛絕對日期。不擋公開（EP48 同缺），但下一輪重畫時成本最低。

### N4 · R1 的 S7 未處理，仍是真破口（backlog）

scanner 的 Q1 eligibility（`q_at_least_0_02` ＋ share／NTD scale）與卡面印的「各 500 張」不是同一套 — 6670 復盛應用（外資 +267.325、投信 +56.393）就是活證據，這一集靠人工覆寫擋住。`shot.mjs:457` 有 `ensure(foreign>=500 && trust>=500)` 保護 **Q1**，所以卡面規則與卡面內容不會脫鉤；但 scanner 母體本身的口徑差異沒消失。進 backlog。

---

## 8. 誠實邊界

- **我這一輪自己驗過的**：四支 gate 的真實 exit code（不接 pipe，且補 `/opt/homebrew/bin` 到 PATH 後重跑）；TDCC opendata 今天重抓並比對 `response_sha256` 逐位元相同 ＋ 3706／5347 levels 12–15 自己重算；3706 逐日法人（8/24–8/28）對 scanner 原始 `daily_institutional`；四個 renderer mutation（M-A～M-D）在隔離 fixture 實跑並確認還原；`card-data.generated_from` 十個 hash 對磁碟；`published-calls.json` 四張 PNG sha256＋bytes 對磁碟；`card-render-receipt` 四項綁定對磁碟；七檔 roster 六處序列（card-data.ranking／card-data.matrix／HTML 表格／HTML 四象限／frozen-calls.calls／forecast-contracts.contracts 全部 `3706,3374,3406,6435,6291,6515,5274`）；隔離 root 全量重生後與正式 artifacts 逐檔 byte 比對（含四張 PNG）；1080 與 240px 各張實際開圖看；`docs/self-media` 的 `git status --porcelain`。
- **我沿用 R1、這一輪沒有重做的**：2026-08-21 那一側的 TDCC 值（官方 opendata 只留最新一週，今天抓不到歷史；R1 當日以 `twsthr.info` 第二源實查 3706=56.91／5347=83.50，evidence 檔 `:31,:49` 與之相符）；`sector_peer_median_excess_pct_points = −0.2486` 的 leave-one-out 重算（R1 由 `.tmp/ep50-ambush-fix/logic-audit-result.md` 驗過，我只確認數字有被寫進 override `:39`）。
- **我沒有驗的**：EP38–EP46 各集 `published-calls.json` 是否與卡④揭露的 12 筆一一對應（只確認卡面文字 8 中／0 平手／4 失準與 EP48 開獎 1 大中／2 中／4 失準內部一致）；`selection-first-pass.json` 全 1,938 檔逐檔重算（只抽驗 3706／5347／6435／6291）。
- **§0 blocker 我自己驗過的**：`git status --porcelain` 與 `git check-ignore`（無 ignore 規則）；ep44／ep46／ep48 三集 `published-calls.json` 皆 `git ls-files --error-unmatch` 通過而 ep50 不通過；所有收據綁到的路徑逐一查版控狀態（只有這一個 untracked）；刪掉該檔的 current-tree 副本實跑 gate 得 exit 1 與明確錯誤行。
- **我做過但結果無效、已作廢的測試**：用 `git checkout-index` 匯出 index 版本跑 gate 得 exit 0 —— 因為 `card-render-receipt.json` 未 staged，那棵樹用的是舊收據，測不到即將提交的狀態。寫在這裡是因為它一開始差點讓我誤判成「clean checkout 沒問題」。
- **我沒有做的**：未修改任何 artifact、未 commit、未 push、未發布、未動 Notion、未填 `owner_signoff`、未 `git add` 任何檔（§0 的修法留給執行方）。隔離 fixture 全在 `/tmp/`，正式目錄零寫入（以 §6.4 的逐檔 sha 比對為證）。

---

## 9. 檔案 SHA-256（複核當下 current bytes）

```
5047e7924ccabc26c128a0bdcef5d0db539de30d5057722e22683133fb9cf143  ep50/biaotai-editorial-override.json
8f48b44d257b04ae18d43da27a1082698c8dce860d83abbe92bcb3e23290d467  ep50/tdcc-large-holder-evidence.json
5b90dfec656627081bf50b312dc7ddac75384d33a260b7c8b2f8bc8a9137c032  ep50/frozen-calls.json
44ecb22b72bbd7ffdbf220ce9c3b0f81317c8d6c3792a7c71d75bd4f903bec80  ep50/forecast-contracts.json
25d608d37710311c521abc60c0bf1e681cc407cc69c43ae1b997496ef1406a6a  ep50/published-calls.json
bc21153226edc60b81f5e5f3d88a43b2a0444468b6b74e2b7839d2bf3ba9fce1  ep50/card-process-receipt.json
2fed5a3227264188ba958dc0970713896fa6a873a11033bbcc9a66c58ef3b0c6  ep50/card-render-receipt.json
5bded0e6044ea4a2a26af1984420e82a511e98da3d556b0181e12bc659b9169e  ep50/biaotai-scan.json
d8ab3a3986dacdde574930c6e7ac7079b05485ae27b4dc29749c0e259025b84c  ep50/下週族群風向/card-data.json
e2ea0cda038d8eb2a927d9230b4ae6a398af90378149cb69b381c1d5ee89c07a  ep50/下週族群風向/EP50-下週族群風向.html
5028d66a45154c4bfff8ab2721e27d4501492b6bbba07ff41ef5d4d23ac24fd7  ep50/下週族群風向/shot.mjs
7d7d76e178b0495521a045c90abe0bf30c54725cd3a9f4e7f27e94158cd524b7  ep50/下週族群風向/EP50-下週族群風向-01-封面.png
435a78e42729a8bd8094d5527e8ee199bb9f25e73bd9463f0b08ea41c032b40e  ep50/下週族群風向/EP50-下週族群風向-02-上週開獎.png
266f9ca2532f1aa50762b9ea42eea8798af85ac22da327aa55326a8eef0a6434  ep50/下週族群風向/EP50-下週族群風向-03-籌碼矩陣.png
886e79ddea08a51c2cae037add8684072fd52ab5a6c5adbd2aa8a0a23a4f0049  ep50/下週族群風向/EP50-下週族群風向-04-排行.png
23be7013644c6c8b1c2c588ed9ad1bbdf2de2a0e8a33c8d90421e5b04fe86040  .tmp/ep50-ambush-fix/final-visual/card04-r2-240.png
95960f0f828ade074a2e817ce42202488fd3e53522e07b8b8656ff0f469b3dd1  TDCC opendata id=1-5（2026-08-29 重抓；與 evidence:10 登記值相同）
```

---

## DECISION: BLOCK
## PUBLICATION_AUTHORITY: PENDING_OWNER_SIGNOFF

**唯一 blocker：`git add podcast/ep50/published-calls.json`**（§0）。這一行做完，卡面內容、資料源、收據、gate、版控就全部閉合，等同 `PASS_LOCAL_NOT_PUBLISHED`，可以 commit／push。

對外發布前另外還缺兩件（不計入上面的 BLOCK）：主持人本人看過新版四張圖並簽 `owner_signoff`；以及 §7 N1 — **簽字之前要先修 `shot.mjs:346`**，否則簽下去之後 renderer 出不了圖。
