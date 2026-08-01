# EP42 rundown（週五型）

`target_episode=EP42` ｜ `air_date=2026-07-31(Friday)`（`date -j -f %Y-%m-%d 2026-07-31 +%A` → Friday）｜ `slot_type=fri` ｜ `previous_published_episode=EP41`
`reveal_episode=EP42`（本集正式開獎 EP40 卡④）｜`formal_reveal` 標籤只出現在本集

---

## §4 週五型 SOP 逐步對照

### 0 · 集數／集型驗算
`grep -n '^| EP' ep-planning-checklist.md | tail -1` → §3 Ledger 尾列 EP40 ＋2 ＝ **EP42**。
集型由排定時段推（不看今天星期）：EP40=7/24 週五型 → EP42 順位仍為週五型。四欄已寫入本檔第一行。
✅ 四項全過。

### 1 · 定義鎖定（開工第一件事）
```
node tools/check-definition-lock.mjs ep42
PASS — 母體＝EP40 卡④ quadrants-v2 七檔（3231／6669／2317／6488／5483／2880／2892）
        card03_is_forecast_role=false，觀察窗 2026-07-27→2026-07-31
```

### 2 · 讀上集 snapshot 取母體
`ep40/published-calls.json` 的 `calls[]` 已讀出，與 definition-lock 七檔一致。
⚠ EP40 的發布證明只有 `local_seal`、無公開網址（`published_urls: []`），**這批不得列入月底「公開承諾命中率」**。補法：`mark-published --url <網址>` 後跑 `verify-publication.mjs`。這是 EP40 遺留、非本集造成。

### 3 · 開獎判定（逐檔對 contract profile）
```
node tools/check-scoring-population.mjs ep42/scoring-population.json
PASS: 7 items verified（2 大中／1 中／2 失準／2 平手）
```
判定次序：`data_pending → invalidation → threshold → large_hit_upgrade`。逐檔依據見 research §1。

**本集有兩項主持人裁定改變了判定**（全文 research §6）：
- **裁定一**：invalidation 的**跌破型**價格原子讀 `any_window`；突破型必須 sustained（≥2 日站穩）
- **裁定二**：② 格改兩段尺，先驗窗內收紅天數（≥3/5 天收紅＝失準，不論超額），未達門檻才按勸退尺 → 緯穎判中
- **裁定三**：② 格停用 @1 方向相反的 invalidation（跌破型與 bearish 法人型在勸退尺下都是警語被證實）→ 緯創、鴻海 失準→平手
- **裁定四**：判平手不掛續案，續案機制廢除
- **裁定五**：子句含任一顆方向不相容原子 → 整條 not_applicable（不是只停用該顆）

strip **2/1/2/2 ＝ 60.0%**（裁定三前一度為 2/1/4/0＝42.9%，見 research §6）。
**不回溯**：已 grep 全部 `ep*/scoring-population.json`，EP40 及之前無任何價格型 invalidation 原子，本裁定不改寫任何已公開集數。

**續案收尾**（`legacy_closure[]`，不進母體、不進命中率分母）：
- 2006 東和鋼鐵：EP38 埋伏那筆，再等一週 +3.90%／贏大盤 5.06 個百分點 → 收案記中
- 4904 遠傳：連兩週貼平大盤、本週不在榜上 → 主動收案記平手（不等 8/21 逾期自動計失準）

### 4 · 出下週預測卡（scan → pre-flight → 人工裁決）
```
python3 tools/scan_biaotai.py --episode 42 --week-start 2026-07-27 --week-end 2026-07-31 --price-start 2026-07-24
  rule_version=v2-2026-07-29 · official_date_gate=PASS · 零人工增刪
node tools/check-ma20-coverage.mjs ep42
  PASS: 回看窗內所有除權息事件皆已還原，且來源覆蓋完整
  跳過 1 檔：有除息事件但算不出 MA20（收盤不足 20 日），無月線可偏誤
node tools/preflight-new-call.mjs 2881 2006 2845 2610 2357
  1/5 檔 HARD_BLOCK — 不得進計分格   (exit 1)
node tools/preflight-new-call.mjs 2337 2344 2330 1303
  全部 4 檔通過 hard gate            (exit 0)
```
**人工裁決＝零**。遠東銀 2845 是機械 HARD_BLOCK（年化波動 14.8% < 20%），不是人工判斷；籌碼事實留卡③具名，不進卡④計分格，比照 EP40 遠東新前例。Codex R1 §7.1 與 Qwen R1 §7 獨立同意。

卡④四格內容：① 富邦金｜② 華航／華碩／東和鋼鐵｜③ 旺宏／華邦電｜④ 台積電／南亞。
③④ 兩格由全市場 evidence 推導（非入榜檔），四檔皆已跑 preflight 通過 hard gate。

```
node ep42/下週族群風向/shot.mjs
  QA sequence PASS · overflow 0 · clipping 0 · safe area PASS · em dash 0
  QA full names PASS · no-手 metaphor PASS
  QA opening register calls: PASS (7 檔 = 2大中／1中／4失準／0平手)
  QA return basis PASS · colors PASS · weekdays PASS (16 stamps) · date format PASS
  SHOT 4 PNG files
```

### 5 · 凍結 issuance snapshot
```
node tools/freeze-published-calls.mjs ep42 --force
node tools/verify-published-calls.mjs ep42
  PASS: EP42 snapshot 完整（計分 8 檔／回顧 10 筆／PNG 4 張指紋相符）
```
`ep42/frozen-calls.json` status=FROZEN。發布後補 `published_at`／`published_urls`。

### 6 · 契約補齊（每檔都要事前判定尺）
⏳ 新尺待登錄為 `q2-no-chase@2`；EP40 的 `q2-high-hold@1` 不回改（issuance snapshot 永久保留）。
`ep42/frozen-calls.json` 的四個 call **每個價格原子都已寫結構化 reducer**（`any_window`／`evaluation_end`／`window_sum`），這是本集踩到「契約沒寫時間量詞」後立的規矩。

### 7 · 文字收尾驗證
```
grep -c '待裁\|BLOCKED' ep42/research.md   → 0
grep -c '未定' ep-planning-checklist.md    → 4（全為 §3 Ledger 歷史列，非 active rule）
node tools/check-ep-return-basis.mjs --scan ep42/reveal-scan-contract.json ...
  ✅ PASS — 個股報酬 basis、footer、候選源皆合規，可定案
```

### 8 · 總 gate
⏳ `node tools/ep-deliverables.check-all.mjs ep42 --slot fri` 待 draft／title 補齊後執行。
目前 `check-ep-deliverables.mjs ep42/ --slot fri` 缺 draft.md、title-and-description.md 兩件。

### 9-11 · 發佈蓋章／回收回饋／Ledger append
⏳ 錄完再做。Ledger 補列前不得交接下一集。

---

## 本集稿件節序（給 draft.md）

| 段 | 內容 | 資料來源 |
|---|---|---|
| 開場 | 這週我們錯四題，先把帳講完 | research §1 |
| 第一段 | EP40 卡④七檔逐檔開獎（累計口徑，禁逐日唸）＋兩筆續案收尾 | research §1、§1.1 |
| ↳ 內含 | 兩項判定裁定要當著聽眾講明：為什麼緯創鴻海從平手變失準、為什麼「追高別上」那格改嚴 | research §6 |
| 第二段 | 市場：金融最強 +4.46%、櫃買 −7.89% 零觸發、投信連五買逐日翻倍 | research §2 |
| 第三段 | 下週新榜五檔（遠東銀不計分講清楚）＋退場三檔的 bridge ＋ 下週行事曆 70 檔除權息 | research §3、§4 |
| 收尾 | 「星期三見」（週五型收尾詞，gate 會驗） | — |

**寫稿必守**（§4.1）：第一段累計口徑禁逐日唸／個股全名／段首命題句／數字後接 verdict／免責只在收尾出現一次／禁破折號。

**退場三檔的 bridge**（Codex R1 §10、Qwen R1 §10 共識）：
> 開獎卡結算的是舊承諾（7/24 發、7/31 收），新榜看的是新訊號起點（7/31 收盤）。判斷對 ≠ 訊號還在。

⚠ 但本集緯創、鴻海已判**失準**，bridge 要順著改：不是「判斷對但訊號翻轉」，而是「這兩檔我們判錯，而且訊號也翻轉了，兩件事同時發生」。
