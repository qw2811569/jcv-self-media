# Claude R2 · EP50「下週族群表態」recovery hostile review

- 日期：2026-08-29(Sat)
- Reviewer：Claude（本輪唯一 Claude reviewer；Qwen 2026-08-22 起停用，本輪是兩方）
- Scope：`exact_a3_artifact_identity`
- 待審物：`docs/self-media` 工作樹（HEAD `97c3e34` + 未 commit 的 recovery 變更）
- 我沒有讀 Codex 的 PASS 摘要當結論：所有 hash、roster、replay、gate 我自己重跑重算，逐項列在 §5。

## Decision: BLOCK

三項評分（未滿 10 的 exact blocker 列在 §1）：

| 維度 | 分數 |
|---|---|
| correctness | **8.5 / 10** |
| regression-safety | **8.0 / 10** |
| audience-comprehension | **9.0 / 10** |

BLOCK 的理由**不是** artifact identity 有問題——A3 artifact identity 我逐 byte 驗過，是乾淨的（§2）。BLOCK 是因為卡面公開的 ①格入榜規則被改弱成非可反證敘述，而且 episode 目錄裡還留著一份**已進版控、未經主持人簽字**、內容是「把神達 3706 列入公開 Q1、公開母體回退 A2」的 editorial override。這兩件都不會被任何 gate 抓到。

---

## 1 · Exact blockers（兩個，都很小，都必須在 transition decision 簽字前處理）

### BLOCKER-1 🔴 卡④ ①格的 rule 被改弱，而且新字串被 shot.mjs 自我斷言鎖住

A3 原始成品（`c6f05b1`）的 ①格 rule：

```
每個交易日至少一方買超 · 全週外資投信都買 · 週漲跌在 ±3% 內 · 產業確認
```

current 工作樹（`ep50/下週族群風向/shot.mjs:1147`）：

```
法人同買，股價尚未反映
```

而且 `shot.mjs:1295` 新增了 `if (customQa.q1Rule !== '法人同買，股價尚未反映') customErrors.push(...)`——**把弱化後的字串鎖成正解**。

為什麼這是 blocker，不是排版偏好：

1. **這一集 ①格是空的。** 觀眾唯一能判斷「這週沒有埋伏股」是不是誠實的方法，就是看見那道門檻。②③④ 三格都印了可反證門檻（`新進要週漲逾 20%`、`±5 個百分點內`、`低於 5%＝中 · 5%–10%＝平手 · 超過 10%＝失準`），只有空的那一格沒有。
2. **被刪掉的兩項正是 A3 相對 A2 多出來的兩道閘**（`每個交易日至少一方買超`＝`q1_daily_accumulation`，`產業確認`＝`q1_sector_confirmation`）。資料層是 A3、卡面描述退回 A2 語意，卡與 artifact 講兩把尺。
3. **那兩道閘正是現行 scanner 排除神達 3706 的理由**（我實測：current scanner 下 3706 `daily_accumulation.failing_trading_days=['2026-08-25(Tue)']`、`confirmed=false`）。把它從卡上拿掉，等於把「為什麼沒有埋伏股」的答案收起來。
4. EP48 同一 slot 印的是 `每個交易日至少一方買超 · 全週外資投信都買 · 週漲跌在 ±3% 內 · 產業確認`——**這是連續集數的回歸，不是本集新設計**。

修法：`shot.mjs:1147` 的 ① rule 還原成 `c6f05b1` 的字串，`:1295` 的自我斷言同步改成該字串，重 render → re-seal。

> 註：②④ 兩格的 rule 這一輪的改動我**認可**：② 未動；④ 從 `贏大盤超過 2 個百分點＝失準` 改成 `總報酬低於 5%＝中 · 5%–10%＝平手 · 超過 10%＝失準`，與 `forecast-contracts.json` 的 `quadrants-v2.q4-divergence-avoid@3`（`individual_total_return_adjusted_pct`，`hit_lt:5 / tie_gte:5 / tie_lte:10 / miss_gt:10`）逐值相符。③ 從 `相對大盤` 改成 `相對所屬市場指數` 也是修正（大中 6435／沛亨 6291 都是上櫃）。

### BLOCKER-2 🔴 `ep50/biaotai-editorial-override.json` 仍在版控裡，內容與已還原的 A3 artifact 直接互斥

```
$ git cat-file -e HEAD:podcast/ep50/biaotai-editorial-override.json && echo IN HEAD
IN HEAD
```

該檔內容（節錄，原文）：

- `"owner_signoff": null`、`"editorial_decision_by": "Codex"`
- `"public_q1_stock_ids": ["3706"]`
- `"source_scan_policy": "a2-provisional-r1-2026-08-15"`
- `"policy_change_disclosure": "…本輪把預閘修回 +3%，並由 A3 prospective shadow 回到 A2 provisional_live 作公開母體。神達 +2.333% 正落在修正區間…"`

也就是：**episode 目錄裡同時存在兩份對「Q1 是誰」的權威聲明**——已還原的 A3 artifact（q1 空）與這份未簽字 override（q1 = 神達 3706、公開母體 A2）。後者正是 charter 第 1 條與 R1 §7「否決 B」明禁的那條路的書面版本。

而且它是**零 consumer**：

```
$ grep -rn "biaotai-editorial-override\|editorial_override\|editorial-override" podcast/tools/ podcast/*.md
(0 hits)
```

沒有任何工具讀它 → 沒有任何 gate 會發現這個矛盾。這是 `allowlist vs manifest` 的另一面：**一份沒人讀、但讀得懂中文的人會照著做的裁決書**。

修法（二選一，要寫下來）：
- 移出 `ep50/`（進 `.tmp/` 或 `docs/decisions/` 並明標 `SUPERSEDED by A3 restoration`）；或
- 就地加 `"status": "superseded_by_a3_restoration"` 與 owner 簽字欄，並**同時**接一支 gate 斷言「episode 目錄不得有 status != superseded 且 owner_signoff == null 的 override」。

⚠ 若走「刪除」路線，依鐵律 17，delete disposition 與 `SUPERSEDED` 判定必須經非執行模型複審——本檔即可作為我這一方的複審紀錄，但執行方不得是我。

---

## 2 · Exact A3 artifact identity —— 我獨立驗過，這部分是乾淨的

### 2.1 四份 artifact 逐 byte 等於 `c6f05b1` 的 committed 版本

```
$ for f in biaotai-scan.json selection-first-pass.json selection-preflight.json selection-finalization.json; do
    shasum -a 256 "podcast/ep50/$f"; git show c6f05b1:"podcast/ep50/$f" | shasum -a 256; done
```

| artifact | worktree | `c6f05b1` | 相符 |
|---|---|---|---|
| `biaotai-scan.json` | `29db988c7d87b39fdbfe941234c75761308cd56bbcee3962e80457cbe5626574` | 同左 | ✅ |
| `selection-first-pass.json` | `95307223ce73a6d5ac13950dbd253cb0cdaf5829b80725e76c00ba2237b3e9d1` | 同左 | ✅ |
| `selection-preflight.json` | `fe75efab76bc4884af517b30a1f81251bf1e29bbc9a642fe5fb68daa1939c40b` | 同左 | ✅ |
| `selection-finalization.json` | `1cc56d912e37c9baea10f5000b08b4b18f0e99f2793d3e9e28ada1b0606858a5` | 同左 | ✅ |

**所謂「recovery」不是重跑，是把 `c6f05b1` 的 A3 artifact set 原封還原。** 這是正確的做法：ledger rev 4 綁的就是這一份，重跑會產生別的 snapshot 而對不上 ledger。Codex 交付的四個 sha 與我算的完全一致。

### 2.2 policy / roster / ledger

- `metadata.selection_policy_version = a3-sector-first-r1-2026-08-23`，`selection_policy_sha256 = 06d1f33bd761c854af6c5febac93d8a9b881f6bf9744ddbd05e2a39528f38e83` ✅
- roster：`main_ranking=[]`／`expressed_ranking=['3374','3406']`／`flow_out_ranking=['6435','6291']`／`divergence_ranking=['6515','5274']` ✅ exact 同 brief
- `validation`：`official_date_gate/dual_market_price/dual_market_institutional/policy_hash_gate/selection_policy_hash_gate/selected_prefix_preflight_gate/q2_entry_policy_gate/q2_entry_baseline_hash_gate/issued_common_shares_gate` 全 `PASS`；`history_operation=upsert`、`policy_ledger_operation=appended_non_selection_revision` ✅
- ledger `podcast/tools/biaotai-policy-ledger.jsonl` 的 EP50 共 4 筆，全部 `a3-sector-first-r1-2026-08-23`；rev 4（run_id `81267cf1fc858fd46f0f78538043c8d629f6e39b8fd81dccf455ba8877cbcd10`，row sha `b242b33601d8dadf84613d67661fbed3f9148148b1fe41c3a5c35476084143cc`）`valid_for_review=true`，`selection_snapshot_sha256=e590f1b1866c7e4c91fc124351ce13b0cdeb26efd628860da6bb9bc4f9176e92`，`selected_stock_ids={q1:[],q2:[3374,3406],q3:[6435,6291],q4:[6515,5274]}` ✅
- 4 筆都缺 `input_hashes['producer:scan_biaotai.py']` ✅（＝transition 要 grandfather 的那一項，且僅此一項）

### 2.3 Replay oracle —— 我自己重跑一次，與 Codex 的 replay byte-level 收斂

我沒有只讀 `replay-current.5A9woN/out/`，我另外用現行 scanner 跑了一份獨立 replay：

```
$ python3 tools/scan_biaotai.py --episode ep50 \
    --week-start 2026-08-24 --week-end 2026-08-28 --price-start 2026-08-21 \
    --selection-policy data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json \
    --output-dir /tmp/claude-ep50-replay/out \
    --history /tmp/claude-ep50-replay/history.json \
    --policy-ledger /tmp/claude-ep50-replay/ledger.jsonl \
    --cache-dir /Users/chenkuichen/app/test/.tmp/biaotai-cache \
    --no-history-write --no-policy-ledger-write
[PASS] v5.2-a3-sector-first-r1-2026-08-23 2026-08-24(Mon)..2026-08-28(Fri)
```

| | 我的 replay | Codex 的 `replay-current.5A9woN` |
|---|---|---|
| `selection_snapshot_sha256` | `85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc` | 同左 ✅ |
| `sector_context.context_sha256` | `8c16e8bbbbb4058afcf79c373acb790238ba019ea58d7ade34e8127b7ee8f577` | 同左 ✅ |
| roster q1/q2/q3/q4 | `[] / 3374,3406 / 6435,6291 / 6515,5274` | 同左 ✅ |
| `market_as_of_date` | `2026-08-28` | 同左 ✅ |
| policy version / sha | a3 / `06d1f33b…` | 同左 ✅ |
| 官方資料 gate | 全 `PASS` | 全 `PASS` ✅ |
| source manifest | 89 筆，sha256 集合與 shipped scan **完全相同**（cache 絕對路徑不同，但 `sourceManifestIdentity` 只取 source/url/sha256，不含路徑） | 89 筆 ✅ |

brief 宣稱的 `85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc` 由我在 Codex 之外的環境獨立重現。**這是本輪唯一一個「從被測程序外觀察」的動態 witness（鐵律 16）**，其餘都是 source/hash 斷言。

唯一差異：我跑的是 first pass，`selected_prefix_preflight_gate=PENDING`；Codex 跑了 second pass 是 `PASS`。兩者 snapshot 相同 → preflight 不進 snapshot，不影響 oracle。

---

## 3 · 逐項裁決（brief 的七題）

### 3.1 四頁是否恢復固定產品語意、無 ABF research-role 殘文 —— ✅ 是（卡面），⚠ 但見 BLOCKER-1

卡面成品 HTML 對研究角色詞彙的計數：

```
產業錨點: 0   高彈性: 0   替代路徑: 0   接棒: 0   研究角色: 0
正式候選: 0   ABF: 0     比較尺: 0     q-peer: 0
南電: 0  景碩: 0  聯亞: 0  欣興: 0
```

四象限 quad-label 已回到 §4.1 鎖定的四個公開顯示名；封面 footer 回到 `觀念分享 · 非投資建議 · 看籌碼方向，不是買進排序`；底部 summary `這週沒有埋伏股；精材、玉晶光已發動不追；另外四檔只看風險。` 回來了；卡④ footer 的市場覆蓋 `全市場實掃 · 上市 1,073＋上櫃 865 · 四格分類` 回來了。

`card-format-system.md` 的雙 lane 段（`97c3e34` 加的 10 行）已整段移除：

```
$ git diff HEAD --stat -- podcast/card-format-system.md
 podcast/card-format-system.md | 10 ----------
```

R1 §5.3 的「撤回」已落地 ✅。

殘留 ABF 詞彙只出現在 `research.md`／`research-codex.md`／`rundown.md`／`editorial-debate.md`／`editorial-thesis.md`／`public-issuance.json`／舊 review，以及 `card-qa.config.json` 的 **`forbidden_words` 清單**（那是禁詞表，正確用法）。符合 brief「可留作 unused research」。

封面兩個 LOCK 缺口（R1 §6.2 提的）也修好了：kicker `全市場掃出 6 檔之後`（尾「之後」＋含數字＋10 字 ≤14 ✅），`cover-sub` 只有一個 `<br>` ＝ **兩行** ✅，只橘一個短語 ✅。

### 3.2 Card3 / Card4 q-stock / frozen / published 是否 exact same order —— ✅ 是

```
HTML data-stock-code 序列：3374,3406,6435,6291,6515,5274 | 3374,3406,6435,6291,6515,5274
matrix == quadrant : True
quadrant == frozen : True   (frozen call_ids: EP50-3374,EP50-3406,EP50-6435,EP50-6291,EP50-6515,EP50-5274)
quadrant == published : True
q-peer 數：0
published_at: None（尚未發布）✅
```

而且這不是靠人眼——`check-card-qa.mjs` 的 `evaluateFridayCarouselContract`（`:230-258`）對 `episode >= 48 && role === 'friday_carousel'` 做 exact array 比對，含 `q-peer 必須為 0`、`四象限標籤漂移`、`封面檔數 == 四格 q-stock 總數`。四支對應 mutation 我實跑，全綠（§5.2）。

### 3.3 Q1 空格是否誠實、封面 payoff 是否看得懂 —— ✅ 誠實，⚠ payoff 可懂但見 BLOCKER-1

`empty_quadrants: [1]`；1080 原圖確認 ①格**真的空著**：沒有大數字、沒有虛線框、沒有垂直置中、沒有把別格拉大吃掉空間，四格仍等高。完全照 §4.1「空格就讓它空」。無 placeholder、無補股。

封面 payoff `下週 6 檔：① 沒有埋伏股；② 兩檔已發動，③④ 四檔只看風險。` 比 EP48 的 `①1、②2、③2、④2` 更好懂，因為它直接說了每格的意思而不是只給數字。一般觀眾看得懂「這集沒有可以埋伏的股」。

扣分只在 BLOCKER-1：封面說「沒有埋伏股」，卡④ ①格卻沒有告訴你埋伏股的門檻是什麼。

### 3.4 卡② 兩把尺與 favorable ruling、卡④ 8/1/3 是否明註 —— ✅ 全部到位

卡②七列逐列都有欄內尺標，我從 HTML 逐列抄下來：

```
豐泰 9910  對大盤尺｜落後大盤 5.6 個百分點            失準
富喬 1815  對大盤尺｜領先大盤 9.6 個百分點            失準
萬海 2615  對大盤尺｜落後大盤 12.9 個百分點           大中
大聯大 3702 對大盤尺｜落後大盤 9.1 個百分點（含除息還原，盤面原始跌 9.9%）  中
強茂 2481  對大盤尺｜領先大盤 13.3 個百分點           失準
楠梓電 2316 個股報酬尺｜錄後新尺：低於 5%，算中        中
興勤 2428  個股報酬尺｜錄後新尺：5%–10%，算平手（含除息還原，盤面原始漲 3.4%）  平手
```

R1 §3 要求的「兩把尺欄內標記」已補 ✅。

錄後改尺揭露行原文：

```
錄後改尺（對主持人有利）｜原尺：贏大盤逾 2 個百分點＝失準；新尺：個股總報酬 5%–10%＝平手。
興勤失準→平手，命中率 42.9%→50.0%。
```

明寫「對主持人有利」＋原尺＋新尺＋受影響個股＋改尺前後命中率 ✅。score strip `1 大中 2 中 3 失準 1 平手`＋`3 中／7 檔`＋`扣 1 平手後 3／6`，母體與扣除口徑都攤開 ✅。

卡④揭露行原文：

```
④ 歷史發布 12 筆，其中 0 筆尚未開獎；已開獎 12 筆為 8 中、1 平手、3 失準。含本集錄後改尺。
```

`含本集錄後改尺` 有印 ✅。

**R1 §1.6(a) 的 8/1/3 vs 8/0/4 已從「靜默分歧」變成「有來源的分歧」**：`scan.policy.q4_disclosure_payload.historical_record` 仍是 baseline `{tie:0, miss:4, denominator:12}`，`card-data.q4_disclosure.historical_record` 是 effective `{tie:1, miss:3, denominator:11}`。差值不是硬寫，是 `shot.mjs:898-926` 用 `verdicts.computed.json` 的 current Q4 verdict 逐筆覆算出來的，且 `ensure(rulingChanges.length === 1)`／`ensure(rulingChange.effect_on_host === 'favorable')` 在 render 時硬擋。baseline 留痕、effective 上卡、卡面標註來源——三件齊備。

### 3.5 Formal lane 是否不再被 public-issuance 檔案存在關掉；mutation 是否有牙 —— ✅ 是，兩側都有 witness

`public-issuance.json` 與 `public-issuance-finalization.json` **仍在** `ep50/`（且在版控裡），但 lane 已經改由 carrier 判定：

`tools/lib/biaotai-formal-provenance.mjs:493-506` —— `hasFormalCarrier = card-data 有 ranking 或 empty_quadrants`；只有「沒有 formal 欄位**且**有 `public_issuance_projection`」才是 editorial-only。`existsSync(issuancePath)` 已從 lane 判準中移除。

live 實跑（brief 預期的 fail-closed，我確認它不是 `PASS（不適用）`、也不是 roster／policy／Q4 disclosure 的別的錯）：

```
$ node podcast/tools/check-biaotai-card-disclosure.mjs ep50 ; echo exit=$?
FAIL: policy ledger 未綁 current scan_biaotai.py source SHA；
producer:scan_biaotai.py expected=4556a29a3da64d882e3fcc16179895e15a15cd43e47051041d22024ab950a26f
actual=(缺)；且沒有 2026-08-29-ep50-formal-provenance-transition.md
exit=1
```

`4556a29a…` ＝ 我算的現行 `podcast/tools/scan_biaotai.py` sha，逐字相符。失敗原因**只有** transition 缺口，沒有夾帶別的錯 ✅。

牙齒（repo 內既有 mutation，我實跑全綠）：
- `formal ranking carrier 不得因 public issuance artifact／projection 存在而跳過 provenance`（`:377`）——把 `public-issuance.json` 塞回 fixture 目錄、card-data 加 `public_issuance_projection`，仍必須 `lane=formal_scanner`。**這正是舊逃生口的 negative fixture。**
- `check-biaotai-card-disclosure 會實際執行 formal provenance gate`（`:544`）——先跑出 `provenance lane=formal_scanner` PASS，再 append 一行到 scanner 讓它 drift，必須變 FAIL。**兩側 witness，不是單側。**

### 3.6 Friday runner 是否從 live freeze 明確傳 A3、A2 override／hash drift 是否 fail-closed —— ✅ 是

`tools/run-slot.mjs:134-179`：

- EP50+ 的 `fri` × `release|all` lane，若 `data/strategy-evaluation/q1-live-strategy-freeze.json` 不存在 → `throw`，訊息字面就是「**不得退回 scanner 預設 policy**」。這把 R1 §2.2 的根因（`DEFAULT_SELECTION_POLICY_PATH` 指向 a2，漏帶旗標就掉回舊尺）從流程上封死。
- freeze 內 `live_policy` ＝ `data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json`，`version=a3-sector-first-r1-2026-08-23`，`sha256=06d1f33bd761…`，與 shipped scan 的 policy sha 逐字相同 ✅。
- `validatePolicyPins`（`lib/strategy-governance.mjs:245-255`）對 `{path, version, sha256}` 做 `isDeepStrictEqual`，其中 sha256 是**當場重算檔案**得到的 → policy 檔 byte drift 一定紅 ✅。
- `explicit !== livePolicy` → `throw`。所以 Friday release 明帶 `--biaotai-selection-policy data/…a2…` 會直接 BLOCK ✅。
- `canonicalBiaotaiSelectionPolicy` 另擋 absolute path、`..` traversal、realpath 逃出 `podcast/data`、symlink basename 不一致。

### 3.7 Transition 是否只允許 EP50 non-selection grandfather —— ✅ 邊界正確，但有兩個必須寫進 decision 的誠實缺口

契約本體（`lib/biaotai-formal-provenance.mjs:298-455`）我逐條讀過，邊界是對的：

- `episode !== 'EP50'` → throw（僅限 EP50）
- `decision/transition_kind/scope/reason_code` 四項必須 exact 等於 `approved / non_selection_provenance_grandfather / EP50-only / legacy_ledger_missing_producer_source_sha`
- `authorization_selection_change|roster_change|publication` 任一 true → throw
- 只有 `ledger.input_hashes` **缺** `producer:scan_biaotai.py` 才適用（既有錯 hash／其他漂移一律不適用）
- `historical_producer_git_commit` 的 git blob 必須 sha 相符（`git show` 實取，不是信任宣告）
- 四份 artifact sha、ledger revision/run_id/row_sha256、`historical_selection_snapshot_sha256`（＝scan 也＝ledger）、`roster_*` exact 相等
- `replay_scanner_source_sha256 === 現行 scanner sha`、`replay_outcome === 'exact_roster_match'`、`replay_roster_* === finalizedRoster`
- `replay_performed_at <= approved_at < observation_starts_on`
- 雙模型簽字：`claude_scope === 'exact_a3_artifact_identity'`、`codex_scope === 'ep50_non_selection_transition'`，兩邊 `decision === 'APPROVE'`，且 review source 必須是 episode-relative、不得 symlink 逃出 episodeDir、`source_sha256` exact bind

我自己補跑了 7 個 repo 裡沒有的 mutation（`/tmp/claude-fp-mut.test.mjs`，只改 import 為絕對路徑，其餘沿用原 fixture）：

```
✔ CLAUDE-MUT: authorization_publication=true 必須 BLOCK
✔ CLAUDE-MUT: authorization_roster_change=true 必須 BLOCK
✔ CLAUDE-MUT: authorization_selection_change=true 必須 BLOCK
✔ CLAUDE-MUT: transition 換成 A2 policy 必須 BLOCK
✔ CLAUDE-MUT: reason_code 擴權必須 BLOCK
✔ CLAUDE-MUT: claude signoff decision=BLOCK 必須 BLOCK
✔ CLAUDE-MUT: replay_selection_snapshot_sha256 亂填仍會通過（無 oracle）  ← 負控制
```

前六條證明 brief 第 7 題的答案是「是」：**替 A2、outsider、roster drift、scanner drift、發布背書，全部 fail closed。** 第七條是負控制，見 FINDING-3。

---

## 4 · Findings（非 blocker，但必須落在 transition decision 或 backlog 裡）

### FINDING-3 🟡 `replay_selection_snapshot_sha256` 沒有 oracle（我用 mutation 證明）

`lib/biaotai-formal-provenance.mjs:424` 對這個欄位只做 `SHA256.test(...)`——**只驗它長得像 sha256，不驗它是什麼。** 我把它改成 `'d'.repeat(64)`，gate 仍回 `lane=formal_scanner` 通過。

契約其他 replay 欄位都有 oracle（`replay_source_manifest_sha256` 綁 scan.sources、`replay_scanner_source_sha256` 綁現行 scanner、`replay_roster_*` 綁 finalizedRoster），唯獨 snapshot 是自由文字。

影響有限（roster 已被 exact 綁死），但寫 decision 的人要知道：**那一欄是宣告不是證據**，必須填真值 `85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc`；我在 §2.3 已獨立重現，本檔即為該值的外部 witness。

### FINDING-4 🟡 `reason_code` 低估了實際被 grandfather 的範圍——**decision 必須揭露這一段**

`reason_code = legacy_ledger_missing_producer_source_sha` 讀起來像「唯一缺口是少一個 hash」。實際不只：

```
shipped  selection_snapshot_sha256 : e590f1b1866c7e4c91fc124351ce13b0cdeb26efd628860da6bb9bc4f9176e92
current-scanner replay             : 85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc
```

我逐欄歸因（不是推測）：六個 `selection_snapshot_components` 只有 `sector_context_sha256` 不同，根因是 `84f00ab` 把 normal-week 預閘從 `raw R<=+2%` 改成 `raw event-aware R<=+3%`：

```
$ git log --oneline -S "event-aware R<=+3%" -- podcast/tools/scan_biaotai.py
84f00ab fix(podcast): complete EP50 post-recording assets
```

神達 3706 當週 +2.333%，落在兩把尺中間：

| | `regime_price_gate_detail` | 3706 status | Q1 sector 候選 |
|---|---|---|---|
| shipped（＝`c6f05b1` scanner） | `raw R<=+2% or excess>+5pp` | `未觸發` | 只有 6670 |
| current scanner replay | `raw event-aware R<=+3% or excess>+5pp` | `新訊號` | 3706 + 6670 |

我把 `c6f05b1` 的 scanner 抽出來在隔離樹跑（`/tmp/ep50-hist`，policy 明帶 A3、同一份 frozen cache），得到 `sector_context.context_sha256 = 1867391d5c807036a0c654af85a3672e4eab3dd49737f009c76c9cbaf57e93a3`——**與 shipped 逐字相符**。歸因完成：shipped artifact 由 `c6f05b1` 世代的 scanner 產出，這是 attribution，不是巧合。

兩件事要講清楚：

1. **結論不變、理由不同。** 兩把尺下 Q1 都是空的，但 shipped 的理由是「3706 根本沒觸發」，現行 scanner 的理由是「3706 觸發了，然後被 A3 的逐日買超（`2026-08-25(Tue)` fail）與產業確認雙雙否決」。roster 相同，所以 `replay_outcome: exact_roster_match` 是**誠實的**；但「以不同理由得到同一結果」不能寫成「可重現」。
2. **對主持人來說這其實是好消息**：現行 scanner 在**有機會選到神達的情況下**仍然把它排除，比 shipped 那份「根本沒進候選」更能支持「Q1 該是空的」。這一點 Codex 的 review 沒寫，值得寫進 decision。

decision 必須明文寫：本次 grandfather 的對象是「一份由 `c6f05b1` 世代 scanner 產出、其 `sector_context` 在現行 scanner 下不可重現、但 roster 逐檔相同的 A3 artifact」，不是只補一個 hash。

### FINDING-5 🟡 `check-biaotai-public-issuance.mjs` 仍是孤兒 gate，而且它現在會 BLOCK ep50

R1 §5.2(a) 未落地：

```
$ grep -n "public-issuance" podcast/tools/ep-deliverables.check-all.mjs   → 0 hits
$ grep -n "public-issuance" podcast/tools/gate-inventory.test.mjs         → 0 hits（EXPECTED_CHILD_GATES 28 支不含它）
```

而它現在跑起來是紅的：

```
$ node podcast/tools/check-biaotai-public-issuance.mjs ep50 ; echo exit=$?
BLOCK: 2 項 public issuance 問題
  - source_hashes.scan hash drift：finalized=5bded0e6044ea4a2a26af1984420e82a511e98da3d556b0181e12bc659b9169e
    actual=29db988c7d87b39fdbfe941234c75761308cd56bbcee3962e80457cbe5626574 path=biaotai-scan.json
  - cardData 缺 public_issuance_projection；renderer 必須把 finalized projection 原樣投影
exit=1
```

`5bded0e6…` ＝ `84f00ab` 那份 a2 scan。也就是：**ABF research artifact 綁的是被撤回的 a2 世代 scan。** 這是還原 A3 的必然後果，行為正確。

但它產生一個排程碰撞，要有人決定：
- 「把研究檔留在 `ep50/` 當 unused research」＋「把這支 gate 接進 runner」**兩件不能同時成立**——接了 ep50 的 `check-all --slot fri` 就會紅。
- 三條路擇一並寫下來：(a) 研究檔移出 `ep50/`；(b) gate 加「episode 已是 formal carrier 時，issuance artifact 視為 unused research 並跳過」的**明文宣告**（不是靠檔案存在）；(c) 明確接受這支 gate 繼續不接線，並在 `ep-planning-checklist.md:342` 的散文表格把它標成 `planned`（現在那張表寫得像它會跑——§Z.3 第 2 條被自己違反）。

我的建議是 (a)：最小、可反證、不新增 lane 語意。

### FINDING-6 🟡 `q1-live-strategy-freeze.json` 的 `current_episode_state` 已過期，且沒有任何 runner 讀它的內容

```
"status": "blocked_by_source",
"status_reason": "issuance_not_finalized",
"blocked_by_source": [ep50 的六份 artifact 全列],
"publication_eligibility": "shadow_only",
"formal_scoring_eligible": false,
"q1_kpi_status": "not_computable"
```

但那六份 artifact **全部存在**（我逐一 stat 過）。`strategy-governance.mjs:129-165` 只驗它的**形狀**（key 集合、枚舉值、日期一致），不驗 `blocked_by_source` 是否真的還 blocked。`run-slot.mjs` 只用 `live_policy`／`shadow_policy`／`effective_episode`，完全不讀 `current_episode_state`。

於是版控裡有一份寫著「EP50 是 shadow_only、不計 formal 分數」的治理紀錄，就躺在一集正要以 formal call 發布的 artifact 旁邊，而且沒有任何 gate 會發現它自相矛盾。

（我**不**主張這代表 EP50 不能發：`forecast-contracts.json` 的 `selection_policy.policy_snapshot` 寫 `status: prospective_candidate` ＋ `supersedes_for_q1_selection_only: a2-provisional-r1-2026-08-15`，語意是「A3 對 Q1 選股是 live、對策略 KPI 仍是 prospective」，兩者可並存。問題在 freeze 檔的 `publication_eligibility: shadow_only` 這個字面與它不一致，而且 stale。發布前要嘛刷新，要嘛把該欄語意寫清楚。）

### FINDING-7 🟡 transition 的四組授權斷言在 repo 裡沒有 witness

`biaotai-formal-provenance.test.mjs` 的 21 支 transition mutation 涵蓋 producer hash／scanner drift／outsider roster／ledger 漂移／append-only 斷鏈／review source bytes／symlink 逃逸／跨 episode，很紮實。但**沒有**任何一支覆蓋：

- `authorization_selection_change|roster_change|publication = true`
- `decision` / `transition_kind` / `scope` / `reason_code` 被改寬
- `selection_policy_version` 換成 A2
- 簽字 `decision` 從 `APPROVE` 翻成 `BLOCK`

我在 §3.7 自己寫的 6 支證明這些 assertion **現在確實有牙**（不是寫在走不到的分支上）。但它們住在 `/tmp`，明天有人把 `lib` 那四行拿掉，全套測試依然全綠。brief 第 7 題問的正是這四件事——**它們是這份契約最核心的邊界，卻是唯一沒有 repo-resident witness 的一組。** 建議把我那 6 支併進 `biaotai-formal-provenance.test.mjs`（fixture 完全沿用既有的，零新增基礎設施）。

### FINDING-8 🟡 brief 給的驗證指令有兩個檔名不存在，而 `node --test` 會靜默吃掉它們

brief 第二行測試指令：

```
node --test podcast/tools/check-card-qa-population.test.mjs podcast/tools/check-card-rhythm.test.mjs podcast/tools/check-card-process.test.mjs
```

後兩個檔案**不存在**。單獨跑會 `exit=1` 並印 `Could not find`；但**混在一個存在的檔案後面就完全靜音**：

```
$ node --test <三個檔> > /tmp/nt2.log 2>&1 ; echo exit=$?
exit=0
$ grep -E "Could not find|^ℹ (tests|pass|fail)" /tmp/nt2.log
ℹ tests 8
ℹ pass 8
ℹ fail 0
```

**沒有 "Could not find"、exit 0、印出漂亮的 8 pass 0 fail，而三分之二的宣稱從沒跑過。** 任何照著 brief 貼指令、看 `fail 0` 就結案的人會拿到假綠。

真實檔名：`podcast/tools/card-qa-color-rhythm.test.mjs`、`podcast/tools/check-card-process-audience.test.mjs`（另有 `card-artifact-classification.test.mjs`、`card-output-applicability.test.mjs`、`check-card-source-alignment.test.mjs`）。我用真名跑過，32 tests 全綠（§5.1）。

### FINDING-9 🟡 `check-card-source-alignment.mjs` 的結果取決於環境有沒有 ffmpeg（鐵律 18）

```
$ node podcast/tools/check-card-source-alignment.mjs ep50            → exit=1  FAIL
   13 張的像素 hash 無法比對（record 用 ffmpeg_rgba_pixels／這台是 rgba_pixels）
$ PATH="/opt/homebrew/bin:$PATH" node podcast/tools/check-card-source-alignment.mjs ep50   → exit=0  PASS
```

`ffmpeg` 在 `/opt/homebrew/bin/ffmpeg`，不在 sandbox PATH 上（跟 `gh` 同一個坑）。gate 本身是誠實的——它拒絕在解碼方式不同的情況下宣稱「驗過了」，還主動警告不要用 `--record` 洗掉。但**任何對這支 gate 的 PASS／FAIL 宣稱都必須附帶執行環境**，否則同一份 artifact 會在兩台機器得到相反結論。

我這一輪的環境宣告：`node v24.13.1`／`python3` 系統版／`PIL 11.3.0`／`ffmpeg` 需手動加 `/opt/homebrew/bin` 到 PATH。

### FINDING-10 🟢（規則債，本輪不動）卡④ ③格的 locked label 與其 rule 互相矛盾

- quad-label（§4.1 鎖死）：`③ 外資投信雙賣＋股價貼近大盤`
- rule（本輪改的）：`相對所屬市場指數差在 ±5 個百分點內`
- 該格兩檔 大中 6435／沛亨 6291 **都是上櫃**，基準是櫃買不是加權。

rule 改對了，label 因為被 §4.1 鎖住而留在「大盤」。要修 label 得走 §4.1 獨立提案＋主持人明示，不能夾在事故修復裡（charter 第 6 條）。本輪記債，不動。

---

## 5 · Exact commands / results

### 5.1 測試

```
$ node --test podcast/tools/lib/biaotai-formal-provenance.test.mjs podcast/tools/lib/biaotai-disclosure.test.mjs
ℹ tests 34  ℹ pass 34  ℹ fail 0

$ node --test podcast/tools/check-card-qa-population.test.mjs   （brief 另兩個檔名不存在，見 FINDING-8）
ℹ tests 8   ℹ pass 8   ℹ fail 0
   ✔ 固定下週族群表態：卡③、卡④ q-stock、frozen formal calls exact 相等才綠
   ✔ 固定下週族群表態：comparison q-peer 填進四象限必紅
   ✔ 固定下週族群表態：舊研究角色文案塞四格的 negative fixture 必紅
   ✔ 固定下週族群表態：封面下週檔數與四格總數不一致或缺席都必紅

$ node --test podcast/tools/card-qa-color-rhythm.test.mjs podcast/tools/check-card-process-audience.test.mjs \
    podcast/tools/card-artifact-classification.test.mjs podcast/tools/card-output-applicability.test.mjs \
    podcast/tools/check-card-source-alignment.test.mjs
ℹ tests 32  ℹ pass 32  ℹ fail 0

$ node --test podcast/tools/freeze-published-calls.test.mjs podcast/tools/forecast-contract-qualifiers.test.mjs
ℹ tests 34  ℹ pass 34  ℹ fail 0

$ node --test podcast/tools/run-slot.test.mjs podcast/tools/strategy-governance.test.mjs
ℹ tests 58  ℹ pass 58  ℹ fail 0
```

### 5.2 Gate CLI（cwd = `docs/self-media`）

```
$ PATH="/opt/homebrew/bin:$PATH" node podcast/tools/check-card-qa.mjs ep50                 exit=0
  PASS: 所有卡面通過視覺 QA（下週族群風向 scope=friday_carousel，4 張 1080x1080）

$ node podcast/tools/check-card-process.mjs ep50                                            exit=0
  PASS: 製程收據有效
  （下週族群風向 reviewers 欄現寫「Claude CLI（本輪 R1 hostile audit BLOCK；修正後 final review 待補）」——誠實，本輪後應更新）

$ PATH="/opt/homebrew/bin:$PATH" node podcast/tools/check-card-source-alignment.mjs ep50    exit=0
  PASS: 卡圖綁定的資料源、renderer、像素三者皆與出圖時一致（13 張 ffmpeg_rgba_pixels）
  （不加 PATH 則 exit=1，見 FINDING-9）

$ node podcast/tools/check-biaotai-scan-capability.mjs ep50                                 exit=0
  PASS: EP50 biaotai scan = v5.2-a3-sector-first-r1-2026-08-23；① 0／② 2／③ 2／④ 2；③④全市場候選 4／7

$ node podcast/tools/check-forecast-contracts.mjs ep50                                      exit=0
  PASS: EP50 契約覆蓋完整（6 檔 === 計分母體 6 檔）
  quadrants-v2.q2-no-chase@2：2 檔／q3-flow-out@1：2 檔／q4-divergence-avoid@3：2 檔
  窗口 2026-08-31 → 2026-09-04｜individual_total_return_minus_TAIEX_total_return_index_pp

$ node podcast/tools/verify-published-calls.mjs ep50                                        exit=0
  PASS: EP50 snapshot 完整（計分 6 檔／回顧 6 筆／PNG 4 張指紋相符）｜published_at=尚未公開

$ node podcast/tools/check-biaotai-card-disclosure.mjs ep50                                 exit=1  ← 預期
  FAIL: policy ledger 未綁 current scan_biaotai.py source SHA；
  producer:scan_biaotai.py expected=4556a29a…  actual=(缺)；且沒有 2026-08-29-ep50-formal-provenance-transition.md

$ node podcast/tools/check-biaotai-public-issuance.mjs ep50                                 exit=1  ← FINDING-5
```

### 5.3 我另外做的獨立驗證（非 brief 要求）

- 獨立 replay（§2.3），重現 `85a674…`
- 歷史 scanner 隔離重跑（`git show c6f05b1:…scan_biaotai.py` → `/tmp/ep50-hist`），重現 shipped 的 `sector_context 1867391d…`，完成 FINDING-4 的歸因
- 四份 artifact vs `c6f05b1` 逐 sha 比對（§2.1）
- ledger EP50 四筆逐行 parse + row sha 重算（§2.2）
- 7 支自寫 mutation（§3.7），含一支負控制
- 自己用 `sips -Z 240` 重生四張縮圖，與 `.tmp/ep50-biaotai-recovery/240/` **逐檔 sha256 相同** → 我看的縮圖確實來自 current PNG，oracle 沒有移動
- `node --test` 對不存在檔案的靜默行為（FINDING-8）

### 5.4 環境 manifest（鐵律 18）

```
node v24.13.1 ｜ python3（系統）｜ PIL 11.3.0 ｜ ffmpeg /opt/homebrew/bin/ffmpeg（需手動加 PATH）
cwd = /Users/chenkuichen/app/test/docs/self-media
self-media HEAD = 97c3e34（工作樹有未 commit 的 recovery 變更；本次審的是工作樹）
```

---

## 6 · 逐頁 240px first-read（我真的開圖看，不是讀 HTML）

方法：先看 `.tmp/ep50-biaotai-recovery/240/` 的四張 240px（並確認它們與 current PNG 同源，§5.3），再開 1080/2160 原圖回查細節。

### 卡① 封面 · 240px

第一眼讀到：**「下週誰先表態？」大字＋橘色日期列＋一句「下週 6 檔：① 沒有埋伏股」。**
`誰先表態？` 佔滿中央，橘色 `2026-08-31(Mon)–2026-09-04(Fri)` 是第二亮的元素，副標兩行都讀得出來。kicker `全市場掃出 6 檔之後` 在最上方偏小但可辨。
**結論**：一眼知道「這集有 6 檔、其中沒有可埋伏的」。與卡④ 的主張一致，沒有 `97c3e34` 那版「封面說 3 檔、卡上 4 檔」的自相矛盾。✅

### 卡② 上週開獎 · 240px

第一眼讀到：**四個大字 `1 大中 2 中 3 失準 1 平手`，右邊橘色 `3 中／7 檔`，底下七列表格＋右側縱向 pill。**
四個判定大字是全卡最亮，`失準` 的 3 跟 `中` 的 2 一樣顯眼——**有錯就印錯，沒有 cherry-pick**。右側 pill 縱列一眼看得出「灰的比橘的多」。
**結論**：一眼知道「有戰績、有對有錯、不是只報好消息」。四張裡留存價值仍然最高。✅

### 卡③ 籌碼矩陣 · 240px

第一眼讀到：**標題 `下週正式 6 檔`＋`① 0 檔・② 2 檔・③ 2 檔・④ 2 檔`，底下六列，右邊一欄中文四象限標籤（已發動／已發動／雙賣風險／雙賣風險／法人分歧／法人分歧）。**
外資／投信兩欄的正負號在 240px 下靠顏色分得出來（橘＝買、灰＝賣）。最右欄的中文標籤比數字更早被讀到，這是對的——它回答「這檔屬於哪一格」。
**結論**：一眼知道「這是六檔的分類表，不是排行榜」。`97c3e34` 那版「標題三檔、表格四列」的矛盾消失了。✅

### 卡④ 排行 · 240px

第一眼讀到：**深色底＋橘白大標 `這週沒有埋伏股`，左上角一個明顯空著的框，右上兩檔配 `+25.9%` / `+40.6%` 橘字，下半兩格各兩檔配小幅百分比，最底一行白字總結。**
①格空著非常顯眼（左上角一整塊深色），配合大標「這週沒有埋伏股」，**空白本身變成訊息而不是排版失誤**。底部 `這週沒有埋伏股；精材、玉晶光已發動不追；另外四檔只看風險。` 在 240px 仍讀得出來。
**結論（charter 完成標準那一句）**：能答出「哪格找機會、哪格擋風險」——①②是機會軸（但這週①空、②只能看不能追）、③④是風險軸。✅

**卡④的兩個保留**：
1. 全卡最亮的兩個數字是 `+25.9%` 與 `+40.6%`，而那一格的意思是「別追」；③格的 `+3.6%` `+3.1%` 也是橘色（漲），意思卻是「要避」。**這張卡用顏色編碼漲跌，從來沒有編碼「該不該做」。** 這是格式固有張力（EP46/EP48 同構，EP48 剛好是負報酬所以顯灰是巧合），不是本輪改壞的，但在「六檔沒有一檔該買」的這一集特別刺眼。要動的話動②③格數字的視覺權重，不是動 quad-label。
2. ①格 rule 只有 `法人同買，股價尚未反映`，②③④ 都有可反證門檻——**唯一空的那格沒有告訴讀者門檻是什麼**。這就是 BLOCKER-1。

---

## 7 · 我反駁 Codex 的地方

Codex 的 review（`codex-ep50-formal-provenance-transition-2026-08-29.md`）我逐句讀過原文，不是讀轉述。它列的每一個 hash 我都自己重算，**逐字相符**：historical commit `c6f05b11ce0125c08b59bef054b8de6cf1933f7d`、historical scanner `2bc56bc4…`、四份 artifact `29db988c…` / `95307223…` / `fe75efab…` / `1cc56d91…`、current scanner `4556a29a…`、replay snapshot `85a674…`。**證據層我全部 concede，沒有一項對不上。**

反駁三點：

1. **它的 review 沒有揭露 shipped artifact 在現行 scanner 下不可重現。**
   Codex 寫「A current frozen-cache replay … the same six-stock roster. Its selection snapshot is `85a674…`」——正確但不完整。它沒有寫 shipped 的 snapshot 是 `e590f1b1…`，也沒有寫兩者為何不同。我歸因到 `84f00ab` 的 `raw R<=+2%` → `raw event-aware R<=+3%`，並用 `c6f05b1` 的 scanner 隔離重跑重現 shipped 的 `sector_context 1867391d…` 完成證明（FINDING-4）。
   這不是挑字眼：`reason_code = legacy_ledger_missing_producer_source_sha` 會讓讀 decision 的人以為唯一缺口是一個 hash。**實際被 grandfather 的是「Q1 空榜的理由與現行規則不同」的一份 artifact。** 順帶一提，這件事對主持人是有利的——現行 scanner 在 3706 進得了候選的情況下仍然排除它——Codex 漏掉了這個有利證據。

2. **它的 Boundary 段落列了七類漂移會使 approval 失效，但漏了「replay snapshot 本身沒有 oracle」。**
   `replay_selection_snapshot_sha256` 只被 regex 驗形狀。我用 mutation 證明填 `'d'.repeat(64)` 照樣通過（§3.7 負控制）。Codex 把它當成已綁定的 identity 寫進 Evidence，實際上那一欄的可信度來自「有人真的跑過 replay」，不是來自 gate。本檔 §2.3 是該值的獨立 witness——**這是我這一輪對 transition 最實質的貢獻，不是重複 Codex。**

3. **它的 scope 是 `ep50_non_selection_transition`，所以卡面不在它的視線內——但卡面有一個回歸。**
   BLOCKER-1（①格 rule 從 A3 原文改弱、且被 shot.mjs 自我斷言鎖住）與 BLOCKER-2（未簽字的 `biaotai-editorial-override.json` 仍在版控裡、內容是把神達 3706 放進公開 Q1）都不在 `ep50_non_selection_transition` 的射程內，也不會被任何 gate 抓到。Codex 的 APPROVE 在它自己的 scope 內成立；**但兩份 APPROVE 加起來會被讀成「這一集可以走了」，而它不能。**

**我認同 Codex 的地方（明講）**：把 a2 rerun 判為 unauthorized policy rollback、拒絕以刪檔當 lane 修法、改用 carrier 決定 lane、把 Q4 effective 紀錄從 `verdicts.computed.json` 覆算並在卡面標註、以及不補任何 Q1 股——這五件方向全對，而且實作品質高於它的 review 自述。carrier-based lane 那支兩側 mutation（`:377` 與 `:544`）尤其紮實，是這一輪最有牙的東西。

---

## 8 · 若要轉 APPROVE，需要且僅需要

1. 還原卡④ ①格 rule 為 `每個交易日至少一方買超 · 全週外資投信都買 · 週漲跌在 ±3% 內 · 產業確認`，同步改 `shot.mjs:1295` 的自我斷言，重 render → re-seal → 重跑 `check-card-qa` / `check-card-source-alignment`（記得帶 ffmpeg PATH）。
2. 處置 `ep50/biaotai-editorial-override.json`（移出或標 superseded＋owner 簽字），並依鐵律 17 由非執行模型複審該 disposition。
3. transition decision 寫進 FINDING-4 的揭露段與 FINDING-3 的真值 `85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc`。

FINDING-5 / 6 / 7 / 8 / 9 / 10 進 backlog，不擋本次 transition。

做完這三項後我可以在同路徑 append R3 並轉 `Decision: APPROVE`。

---

## 9 · 授權邊界（若日後轉 APPROVE 時，此段照抄）

屆時的 APPROVE **只批准**：
- current A3 exact artifact identity（§2.1 四份 sha、§2.2 policy/roster/ledger、§2.3 replay identity）
- EP50-only 的 non-selection provenance transition（`legacy_ledger_missing_producer_source_sha`，加 FINDING-4 的揭露）

**不批准**：selection policy 變更、roster 變更、任何 Q1 補股、發布本身、EP48 回寫、`card-format-system.md` §4.1 的任何 LOCK 變更、`check-biaotai-public-issuance.mjs` 的接線或豁免決定。

任一被綁 artifact、ledger row、historical git blob、frozen source manifest、policy identity、replay roster 或 review source bytes 改變 → 本簽字作廢，formal gate 必須 fail closed。

---

## 交接

**done**：brief 指定必讀 19 項全讀原文（含 Codex review 全文與 R1 全文）；四張原圖＋四張 240px 用眼睛看過並自產縮圖比對同源；必跑指令全跑（brief 的兩個錯檔名已用真名補跑）；另做獨立 replay、歷史 scanner 隔離重跑、7 支自寫 mutation。

**changed files**：production 零改動、零 commit、零 push、零發布。唯二寫入＝本檔＋`.tmp/ep50-biaotai-recovery/mutual-review.md` 的 `## Round 2 · Claude` append。暫存都在 `/tmp`（`/tmp/claude-ep50-replay`、`/tmp/ep50-hist`、`/tmp/claude-fp-mut.test.mjs`、`/tmp/ep50-240mine`），不在任何 repo。

**risks**：① 本檔與 `ep50/reviews/` 目錄目前是 **untracked**（`git ls-files podcast/ep50/reviews/` 為空）。transition 的 `claude_source_sha256` 綁的是工作樹 bytes，作者端看得到、gate 也讀得到（它用 `fs`），但**版控看不到**——依 `feedback_authority_only_in_working_tree`，簽字前必須 `git add` 兩份 review file，否則 clean checkout 重跑會直接 fail closed。② 本輪只有兩方（Qwen 停用），互評樣本比歷史三方小。

**next best step**：把 §8 的三項交給 Codex 執行（我不執行 BLOCKER-2 的 disposition，鐵律 17），完成後我 append R3。

---

# Round 3 · Claude（2026-08-29 · hostile re-review from current bytes）

## Decision: **BLOCK**

Scope: `exact_a3_artifact_identity`

Scores：correctness **10.0/10** · regression-safety **8.5/10** · audience-comprehension **10.0/10**

R2 的兩個 exact blocker **都真的關掉了，而且有牙**——我逐項從 current bytes 重驗，不採信 Codex R3 的敘述。BLOCK 的理由不是舊 blocker 沒關，是**這一輪新加的防線裡有兩處我實測穿得過去**，其中一處正是拿來關 R2 blocker 的那道閘。

---

## 1 · R2 blockers：CLOSED（逐項外部驗證）

### 1.1 卡④ ①格 rule 已還原，且有三層獨立牙

current 字串與 `c6f05b1` 逐字相同：

- `c6f05b1:…/EP50-下週族群風向.html:104` 與 current `:106` 同一句 `每個交易日至少一方買超 · 全週外資投信都買 · 週漲跌在 ±3% 內 · 產業確認`
- renderer 自我斷言 `下週族群風向/shot.mjs:1295`
- **外部** gate 常數 `podcast/tools/check-card-qa.mjs:210` `FRIDAY_Q1_RULE`，比對在 `:250`
- 每集 config `ep50/card-qa.config.json:23` `required_phrases` 也含整句
- test 自帶獨立字面量 `check-card-qa-population.test.mjs:66`，並在 `:246` 斷言錯誤訊息含 `每個交易日至少一方買超`

兩側 mutation（都實跑、都確認 mutation 真的落在檔案上）：

- **MUT-A**：把 HTML 的 rule 換回 `法人同買，股價尚未反映` → `node podcast/tools/check-card-qa.mjs ep50` exit=1，`❌ 固定系列第一象限規則漂移：實際=法人同買，股價尚未反映；預期=每個交易日至少一方買超 · 全週外資投信都買 · 週漲跌在 ±3% 內 · 產業確認`。還原後 HTML sha256 `fae0f9a2d7482bec785c481f0905d7d3ee7dbd3b1cdb9c0254ad010c19f8aaeb`，與 mutation 前 byte-equal。
- **MUT-E**：改弱 gate 自己的 `FRIDAY_Q1_RULE` 常數 → `check-card-qa-population.test.mjs` **2 fail**（含「第一象限不得把 A3 可反證門檻弱化成口號」）。**這代表要打穿必須同時改 renderer、外部 gate、per-episode config 與 test 自己的字面量四處**，不是同一個常數換一個地方讀。

rule 本身也是**真的**，不只是字串一致——逐條對回 `data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json`：`每個交易日至少一方買超` ← `q1_daily_accumulation.rule = "foreign_lots > 0 or trust_lots > 0 on every actual trading day"`；`全週外資投信都買` ← `weekly_dual_buy_prerequisite = inherited_from_a2_q1_eligibility`；`週漲跌在 ±3% 內` ← `q1_price_stage.rule = abs(event_aware_return_pct) <= 3.0`；`產業確認` ← `q1_sector_confirmation`。四條都有 policy 對應，沒有一條是口號。

### 1.2 `biaotai-editorial-override.json` 已從 episode 移除，carrier gate 有牙

- 工作樹已不存在（`ls` → No such file）；`git cat-file -e 84f00ab:…` 成立，**原 bytes 可復原**。
- **MUT-C**：把 `biaotai-formal-provenance.mjs:709` 改成 `if (false && fs.existsSync(editorialOverridePath))` → 「formal ranking carrier 不得與人工 editorial override 並存」單一 test 轉紅。還原後 module sha256 `940cca032a02a84701e10854ba46d61f84171ebed0cea3d15f35cdd6e5843574`。
- carrier 唯一性另有硬閘：`check-biaotai-card-disclosure.mjs:63` 對 `selectionCardDataFiles.length > 1` throw。我掃過 ep50 全目錄只有一份帶 `ranking`/`empty_quadrants` 的 card-data（`下週族群風向/card-data.json`），另兩份 card-data 三個 key 都沒有。

⚠ 但這個刪除**目前只活在工作樹**：`git status` 顯示 ` D`（unstaged），`git ls-files --error-unmatch` 仍列得到它，`HEAD` 也還有。下一步 commit 若用 path-scoped `git add`，這個刪除會被漏掉。見 §3.1。

### 1.3 `biaotai-scan.md` 已還原成 `c6f05b1` exact，且逐格綁 finalized receipt

- `git show c6f05b1:podcast/ep50/biaotai-scan.md | shasum -a 256` 與 current 同為 `aa0d409b7933c4e94fdb1417de7d01208f599a73031fea3f3f4b3536faa8f182`，`diff` 零差異。Q1 = `| — | 本格無合格股 | — | — | — | — |`。
- policy/roster 不是 hardcode：`scannerMarkdownRoster(file, scanPolicyVersion, scanPolicyHash)` 的兩個參數來自 `scan.metadata`（`:759-760`）。
- **MUT-D**（live，非 fixture）：把 Q1 空列換成 `| 神達 3706 | 新訊號 | … |` → `check-biaotai-card-disclosure.mjs ep50` 直接 `FAIL: biaotai-scan.md 不是 finalized roster exact projection：markdown={"q1":["3706"],…} finalized={"q1":[],…}`，且這個檢查**排在** transition 缺口之前，不會被既有失敗遮掉。還原後 sha256 回到 `aa0d409b…`。

### 1.4 壞 A2 rerun 的 EP50 登錄已清乾淨

- `issuance-cache.json` / `issuance-index.json` 對 `ep50`／`EP50`／`"50"` 的 grep 命中數皆為 **0**；僅剩 ep46 一筆。
- `node podcast/tools/check-strategy-issuance-registration.mjs` → `PASS strategy issuance registration as_of=2026-08-24(Mon) registered=1 settled=1`。

另做同 class 全掃：`grep -rln "a2-provisional" podcast/ep50/` 命中 `frozen-calls.json`／`forecast-contracts.json`／`biaotai-scan.json`／`selection-first-pass.json`，逐一展開路徑後**全部只出現在 `selection_policy.supersedes_for_q1_selection_only` 與 `q1_shadow`**，即 A3 policy payload 自述「我取代 A2」，與 ep48 同形狀。**沒有第二份 A2 選股權威殘留。**

---

## 2 · Replay objection：CLOSED，而且我這次有 preimage 級的外部 witness

R2 我反駁的是「`replay_selection_snapshot_sha256` 沒有 oracle，`SHA256.test()` 只驗形狀」。現在有了：

- `biaotai-formal-provenance.mjs:338-372` 從 shipped `scan.selection_snapshot_components` **重算** historical snapshot 並要求 `canonicalSha256(components) === scan.selection_snapshot_sha256`；
- `:608-614` 只替換 `sector_context_sha256` 後 canonical 重算，要求等於 `transition.replay_selection_snapshot_sha256`。

我用**自己寫的** canonical-JSON + sha256（沒有 import 被測 module）獨立重算：

```
recomputed historical = e590f1b1866c7e4c91fc124351ce13b0cdeb26efd628860da6bb9bc4f9176e92  ← 等於 shipped
recomputed replay     = 85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc  ← 等於宣稱
```

**MUT-B**：把 `:612` 的 oracle 改成 `if (false && canonicalSha256(...) !== ...)` → 剛好一支測試轉紅：「mutation: replay selection snapshot 任填合法 SHA 也必須被 canonical oracle BLOCK」。牙是真的，位置也對。

**剩下唯一沒有 oracle 的自由度是 `replay_sector_context_sha256`**（gate 只驗它是合法 SHA、且不等於 historical）。這一格我補的是被測程序**外**的 witness：我 R2 那次獨立 replay 的產出物還在 `.tmp/ep50-biaotai-recovery/replay-current.5A9woN/out/biaotai-scan.json`，它自己就寫著 `selection_snapshot_sha256 = 85a67415…` 且 `selection_snapshot_components.sector_context_sha256 = 8c16e8bb…`。加上 canonical oracle 是 sha256 preimage，**能讓 oracle 成立的 sector context 只有 8c16e8bb… 這一個值**——所以這一格現在也被釘住了，不是宣告。

`reason_code` 我從 source 追到 commit，不採信描述：

```
git diff c6f05b1 84f00ab -- podcast/tools/scan_biaotai.py
-  price_gate_pass = raw_return <= 2.0 or alpha > 5.0
-  price_gate_detail = "raw R<=+2% or excess>+5pp"
+  passed = event_aware_return <= 3.0 or excess_pct_points > 5.0
+  return passed, f"{basis} event-aware R<=+3% or excess>+5pp"
```

`historical_scanner_normal_week_gate_2pct_to_event_aware_3pct` 名實相符。

神達 3706 的兩代差異我也逐筆看過真資料：

- historical shipped scan：3706 只出現在 `.evidence.636`，`overflow` 名單無它，`q1_shadow_ranking` 只有 `6670 復盛應用`——**根本沒進候選**。
- current replay：`overflow` 含 3706，`q1_shadow_ranking = [3706, 6670]`，然後被兩道 A3 閘擋掉——`failing_trading_days: ["2026-08-25(Tue)"]`（當天 `foreign_lots=-3537, trust_lots=-1`，兩邊皆負）＋ `lco_delta_excess_pct_points: -0.133812`（產業確認未過）。
- 兩代都得到 Q1 空與同一組六檔。`only_sector_context_differs_roster_exact` 誠實，`exact_roster_match` 誠實，**沒有宣稱 exact artifact reproduction**。

順帶：`q1_a2_shadow_ranking` 在兩代都是 `[3706]`——這正好書面證明被刪掉的 override 裡那檔 3706 是 A2 產物，A3 兩代都不要它。這對主持人有利，Codex R3 這次有寫進去了。

---

## 3 · Exact blockers（本輪新增，兩個，都是我實測穿過去的）

### BLOCKER-1 🔴 這一輪新加的 `biaotai-scan.md` 閘是 fail-open：把檔案刪掉，檢查就消失

`biaotai-formal-provenance.mjs:767` 是 `if (fs.existsSync(scanMarkdownPath))`。也就是說「人讀 scan 必須是 finalized roster 的 exact 投影」這條不變式，**只在檔案存在時成立**。

我實測（把檔案 `mv` 走再跑，之後還原、sha256 比對回 `aa0d409b…`）：

| 情境 | `check-biaotai-card-disclosure.mjs ep50` 結果 |
|---|---|
| md 帶 stale 3706 | `FAIL: biaotai-scan.md 不是 finalized roster exact projection：…` |
| **md 不存在** | `FAIL: policy ledger 未綁 …；且沒有 …transition.md`（**md 那條完全沒出現**） |

而且**沒有任何 gate 要求這個檔存在**：`grep -rn "biaotai-scan.md" podcast/tools/*.mjs podcast/tools/lib/*.mjs`（排除 test）只命中 `biaotai-formal-provenance.mjs` 自己那四行；`check-biaotai-scan-capability.mjs ep50` 在檔案缺席時仍 exit=0。

**為什麼這是 blocker 不是 nit**：R2 BLOCKER-2 的 class 就是「episode 目錄裡有一份互斥權威，而沒有任何 gate 看得到它」。Codex 對 override 的修法是「**存在**就 fail closed」，方向正確；對 scan.md 的修法卻是「**存在**才檢查」，方向相反。同一個 class，一邊 fail closed 一邊 fail open，刪檔比改檔便宜。這正是 `feedback_enumerate_vs_normalize_in_gates`（未知形狀預設放行）與鐵律 16（同 semantic class 連續穿過修法就停下重審模型）指的東西。

**修法（一行 + 一支 mutation）**：在 formal lane 分支內把它改成硬要求（缺檔即 throw），並補一支「md 缺席必須 BLOCK」的 mutation。可行性我查過：所有有 `biaotai-scan.json` 且有 formal carrier 的集數（ep42/44/46/48/50）**都有** `biaotai-scan.md`；唯一有 json 沒 md 的 ep41 根本沒有 card-data，lane 是 `absent`，走不到這段。

### BLOCKER-2 🔴 transition 的授權邊界與 policy 綁定**在 repo 裡完全沒有 mutation witness**——而那正是我要簽的那三欄

R2 FINDING 我寫過「四組授權斷言在 repo 裡沒有 witness，我自寫的 6 支住在 `/tmp`，建議併進 `biaotai-formal-provenance.test.mjs`」。這一輪測試從 26 支長到 32 支，但**沒有一支覆蓋它們**。我做了三次 mutation 證明：

| mutation | 位置 | 結果 |
|---|---|---|
| 整段刪掉授權守衛（`if (attestation…selection_change) \|\| roster_change \|\| publication) throw`） | `:509-513` | **32 pass / 0 fail** |
| 對照組：同一段改成 `if (true \|\| …)`（永遠 throw） | `:509` | **16 pass / 16 fail** |
| 把 transition `selection_policy_version`／`selection_policy_sha256` 對 A3 scan 的綁定改成 `if (false)` | `:531-532` | **32 pass / 0 fail** |

對照組是關鍵：它證明這幾行**走得到**（不是 unreachable branch），所以「刪掉全綠」不是路徑沒被執行，是**真的沒有測試驗過 false→true 那一側**。`feedback_assertion_on_an_unreached_path_is_empty` 的反面：路徑有走，但只走了通過的那一側。

**為什麼這是 blocker**：我這份簽字的全部內容就是 `authorization_selection_change=false`／`authorization_roster_change=false`／`authorization_publication=false` 加 A3 policy identity。這四樣現在由四行沒有牙的 code 守著。Codex R3「widened authorization … fail closed」對 current bytes 而言是**真的**（我驗過 code 在），但它是一句沒有 witness 的行為宣稱——下一次 refactor 把它整段拿掉，32 支測試會全綠地放行。在 10.0 的門檻下這不能過。

**修法**：把我 R2 在 `/tmp` 寫的那幾支搬進 `biaotai-formal-provenance.test.mjs`，至少四支——三欄授權各一支翻 `true` 必 BLOCK，加一支把 transition policy 換成 `a2-provisional-r1-2026-08-15` 必 BLOCK。

---

## 4 · 簽字前的硬前置（不是評分項，但漏了就白做）

`podcast/ep50/reviews/` 的三份檔（我的 R2、Codex R3、Codex transition design）**全部 untracked**（`git status --short --untracked-files=all podcast/ep50/` 三個 `??`；目錄沒被 gitignore，`git check-ignore` 無命中）。transition 的 `claude_source_sha256`／`codex_source_sha256` 綁的是工作樹 bytes，`transitionReviewSource` 用 `fs.existsSync`（`:425`）——**作者端永遠 true**。

一旦 transition decision 進了版控而 review 沒進，任何 clean checkout 跑 `ep-deliverables.check-all.mjs`（`:113` 的 `④ 入席揭露卡面接地` 步驟，`gate-inventory.test.mjs:32` 也登記了它）就會 throw `…source 不存在`。我查過它**不**在 `.github/workflows/ci.yml` 裡，所以不會在 PR CI 變紅——**這更糟**：破口會安靜地只存在於別人的機器上。這就是 `feedback_authority_only_in_working_tree`。

同理，`podcast/ep50/biaotai-editorial-override.json` 的刪除目前是 unstaged（§1.2）。**transition decision、兩份 review、override 刪除，必須在同一個 commit 裡**；用 path-scoped `git add` 時要明確帶上刪除。

---

## 5 · 我認同 Codex R3 的（明講，逐條 concede）

- 四個 R2 blocker 的**方向與實作**全部正確，我沒有一項反駁（§1.1–1.4 都是我自己重驗後 concede）。
- replay 誠實層 concede：不稱 exact artifact reproduction、只稱 `exact_roster_match`、difference component 與 reason code 都指名到單一元件與單一 commit。
- canonical component oracle 的設計 concede，MUT-B 證明它有牙——這關掉了我 R2 唯一的技術性反駁。
- 雙模型 structured witness 的邊界設計 concede：缺 block／兩個 block／identity drift／source bytes 漂移／symlink 逃逸／套到別集，六種都有 mutation 且我實跑全綠。
- 卡面結論 concede：first read 就是「這週沒有埋伏股／兩檔已發動／四檔只看風險」，卡③卡④同六檔，EP48 開獎 `1 大中／2 中／3 失準／1 平手`，且錄後改尺對主持人有利這件事有寫在卡上。

---

## 6 · Audience-comprehension：10.0（我開圖看，逐條對 §4.1 LOCK）

四張 2160×2160 原圖與 `.tmp/ep50-biaotai-recovery/240/` 四張 240×240 我都放大看過（240 的 mtime 19:24:18，晚於原圖 19:24:00；我自己用 ffmpeg 重壓的 240 與它 pixel hash 不同，那是 scaler 參數差異，不是內容差異——內容我是直接看 1000px 版判斷的）。

逐條對 `card-format-system.md` §4.1：

- 封面主標 `下週｜誰先表態？` 未改字 ✅；週期行 `下週＝2026-08-31(Mon)–2026-09-04(Fri)` ✅
- kicker `全市場掃出 6 檔之後`：句尾「之後」✅、含數字 ✅、9 字 ≤14 ✅
- 浮水印 表態／開獎／籌碼／表態 ✅；色彩節奏 淺→淺→淺→深 ✅；頁序 封面→開獎→矩陣→排行 ✅
- 封面 footer `觀念分享 · 非投資建議 · 看籌碼方向，不是買進排序` ✅
- 卡②一列一檔 7 列 ✅；score strip `1大中 2中 3失準 1平手` 四詞 ✅；badge 大中橘底／中橘框／失準灰底／平手線框 ✅；`對大盤尺` vs `個股報酬尺` 逐列標 ✅；`本週實際窗 2026-08-24(Mon)→2026-08-28(Fri)` ＋ `公司行動採還原總報酬` ✅；錄後改尺揭露寫「原尺／新尺、興勤 失準→平手、命中率 42.9%→50.0%」，沒有「不回頭改寫」那種假話 ✅
- 卡④ 2×2 等高、①格空著就讓它空（沒補大數字／虛線框／垂直置中）✅；四象限公開顯示名四個都是白話版 ✅；`grep` 全 HTML 無「手／手進／手退」比喻 ✅；無裸 `pp`，`個百分點` 出現 7 次 ✅
- Q4 尺 `低於 5%＝中 · 5%–10%＝平手 · 超過 10%＝失準` 與 §4.1 逐字相同 ✅
- ④ 歷史揭露 `12 筆／0 未開獎／8 中、1 平手、3 失準。含本集錄後改尺。` ✅
- `登記日／register` 字樣：HTML 有兩處命中，但都是 CSS class `register-note`（`:29` 樣式、`:103` 用它包 `2026-09-04（EP52）逐檔開獎。`），**卡面渲染出來沒有任何登記字樣**，圖上確認。不算違反。

沒有溢出、截字、版位漂移。這一項給滿分。

---

## 7 · Exact commands / results（全部在 `cwd=/Users/chenkuichen/app/test/docs/self-media`）

必跑指令，12 支測試檔這次**都存在**（R2 brief 的兩個錯檔名已修）：

```
node --test …/biaotai-formal-provenance.test.mjs …/biaotai-disclosure.test.mjs      → 44 pass / 0 fail
node --test …/check-card-qa-population …/card-qa-color-rhythm …/check-card-process-audience
     …/card-artifact-classification …/card-output-applicability …/check-card-source-alignment → 41 pass / 0 fail
node --test …/freeze-published-calls …/forecast-contract-qualifiers                  → 34 pass / 0 fail
node --test …/run-slot.test.mjs …/strategy-governance.test.mjs                       → 58 pass / 0 fail
check-card-qa.mjs ep50            exit=0  PASS: 所有卡面通過視覺 QA（friday_carousel 4 張 1080x1080）
check-card-source-alignment ep50  exit=0  PASS: 資料源 7／卡 HTML 3／renderer 未變／卡圖 13 張 pixel 相符
check-biaotai-scan-capability ep50 exit=0 PASS v5.2-a3-sector-first-r1-2026-08-23；① 0／② 2／③ 2／④ 2
check-forecast-contracts ep50     exit=0  PASS 6 檔 === 計分母體 6 檔；窗 2026-08-31 → 2026-09-04
verify-published-calls ep50       exit=0  PASS 計分 6／回顧 6／PNG 4 張指紋相符；published_at=尚未公開
check-strategy-issuance-registration exit=0 PASS as_of=2026-08-24(Mon) registered=1 settled=1
```

兩個預期 fail，**確認沒有別的錯**（不冒充 PASS）：

- `check-card-process.mjs ep50` exit=1，唯一 ❌ 是「下週族群風向：1 張卡在收據之後改過：…EP50-下週族群風向.html」，其餘兩個 scope ✅。
- `check-biaotai-card-disclosure.mjs ep50` exit=1，訊息只有 `policy ledger 未綁 current scan_biaotai.py source SHA；producer:scan_biaotai.py expected=4556a29a… actual=(缺)；且沒有 2026-08-29-ep50-formal-provenance-transition.md`。roster／policy／Q4 disclosure 都沒報錯。

環境（鐵律 18）：`node v24.13.1`；`check-card-qa.mjs` 與 `check-card-source-alignment.mjs` 需 `PATH="/opt/homebrew/bin:$PATH"`（ffmpeg），沒加會 FAIL，加了 PASS。所有 mutation 都用 `cp` 備份／還原，還原後逐檔 `shasum -a 256` 比對：`biaotai-scan.md aa0d409b…`、`EP50-下週族群風向.html fae0f9a2…`、`biaotai-formal-provenance.mjs 940cca03…`、`check-card-qa.mjs fa35eee1…`，**全部 byte-equal**。

驗過的關鍵 identity：policy 檔實算 `06d1f33bd761c854af6c5febac93d8a9b881f6bf9744ddbd05e2a39528f38e83` == `scan.metadata.selection_policy_sha256`；transition decision 檔在 `docs/decisions/` **確認不存在**；`ep50/reviews/` 目前只有 Codex R3 一個 structured witness block，我 R2 舊文 0 個。

---

## 8 · 沿用中的 non-blocking findings（狀態更新，都還開著）

- `check-biaotai-public-issuance.mjs` 仍未接進 `ep-deliverables.check-all.mjs` / `gate-inventory`，且對 ep50 仍 `BLOCK: 2 項`（`source_hashes.scan` 綁著被撤回的 a2 scan `5bded0e6…`；`cardData 缺 public_issuance_projection`）。R2 說「留研究檔」與「接這支 gate」要擇一寫下來，這一輪沒寫。**不擋 transition**：current carrier 是 formal（`ranking`+`empty_quadrants`），`freeze-published-calls.mjs:89-101` 只在 card 明寫 `public_issuance_projection` 時才讀 issuance，所以 `public-issuance.json` 現在是 inert 的。但它 `status:"finalized"`、`3037 display_quadrant:1`、`public_status:"正式預測"`，與 formal Q1 空互斥——**任何人日後改卡帶上 projection，它就會活過來**。要嘛接線要嘛書面標成 research-only。
- `q1-live-strategy-freeze.json` 的 `current_episode_state` 仍 stale（`blocked_by_source` 列的六份 artifact 全都存在）且 `publication_eligibility: shadow_only`。我重驗過 R2 的宣稱仍成立：`run-slot.mjs:75` 只讀它的 `live_policy` path/version/sha，**沒有任何 runner 讀 `current_episode_state`**，所以它是死欄位，不擋事，但它是誤導性文件。
- `scannerMarkdownRoster` 的逐列取碼是 `\b([1-9]\d{3})\b` 取第一個命中（`:231`）。current 資料所有數量欄都帶千分位逗號所以安全，但任何未來把張數寫成無逗號四位數的列會產生幽靈代號。低風險，記進 backlog。

---

## 9 · 轉 APPROVE 的充要條件（三項，都很小）

1. `biaotai-formal-provenance.mjs:767` 的 `existsSync` 改成 formal lane 內的硬要求（缺 `biaotai-scan.md` 即 fail closed），加一支「md 缺席必須 BLOCK」mutation。
2. 把授權邊界與 policy 綁定的 witness 併進 `biaotai-formal-provenance.test.mjs`：`authorization_selection_change` / `authorization_roster_change` / `authorization_publication` 各一支翻 `true` 必 BLOCK，加一支 transition policy 換成 `a2-provisional-r1-2026-08-15` 必 BLOCK。驗收標準＝把 `:509-513` 整段刪掉必須有測試轉紅（現在是 32 pass 0 fail）。
3. transition decision、兩份 review file、`biaotai-editorial-override.json` 的刪除，**同一個 commit** 進版控（§4）。

三項完成後我 append R4，屆時才會放**唯一一個** structured witness block。本輪 decision 是 BLOCK，**所以我不放 witness**——放了會與 `decision: APPROVE` 的契約內容自相矛盾。

## 10 · 授權邊界（本輪）

本輪**沒有批准任何東西**。特別聲明：**不批准** selection policy 變更、roster 變更、任何 Q1 補股、發布、EP48 回寫、`card-format-system.md` §4.1 的任何 LOCK 變更。production 維持 `published_at: null`、`published_urls: []`、`published_versions: []`（實查）。

## 交接

**done**：brief 必讀全項讀原文（含 Codex R3 逐字）；四張原圖＋四張 240px 開圖看過；必跑 12 支測試檔＋9 支 gate 全跑；兩個預期 fail 逐字確認無旁錯；獨立重算 historical/replay snapshot；`git diff` 追 reason_code 到 commit；7 支 mutation（A/B/C/D/E/F/G）＋1 支對照組全部實跑並驗證 mutation 真的落檔。

**changed files**：production 零改動、零 commit、零 push、零發布。唯二寫入＝本檔 `## Round 3` append ＋ `.tmp/ep50-biaotai-recovery/mutual-review.md` 的 `## Round 3 · Claude` append。所有 mutation 已還原並 sha256 比對 byte-equal。

**risks**：本輪仍為兩方（Qwen 2026-08-22 起停用），互評樣本比歷史三方小；鐵律 12「必須讀對方原文」我已照做（讀 Codex R3 全文並逐條交鋒）。

**next best step**：§9 三項交給 Codex；完成後我 append R4 並附 witness。

---

# Round 4 · Claude（2026-08-29 · blocker-closure re-review from current bytes）

## Decision: **BLOCK**

Scope: `exact_a3_artifact_identity`

Scores：correctness **10.0/10** · regression-safety **9.0/10** · audience-comprehension **10.0/10**

R3 的 BLOCKER-2（授權／policy 無 witness）**完全關掉，而且我用歸因法證明牙長在正確的位置**。BLOCKER-1（`biaotai-scan.md` fail-open）**只關掉一半**：修法被縮成 `expectedEpisode === 'EP50'` 的窄閘，同一條不變式對其他 formal-lane 集數仍然 fail-open——我在 ep46 上用 current bytes 實測穿過去了。所以本輪仍 BLOCK，**不放 witness**。

我沒有採信 Codex 的摘要：所有 hash、roster、snapshot、gate、mutation 都是我自己重跑重算。

---

## 1 · R3 blockers 逐項複驗

### 1.1 BLOCKER-2（授權三欄＋policy 綁定沒有 mutation witness）—— **CLOSED，且歸因驗證過**

測試從 32 支長到 39 支，新增 7 支正好對上我 R3 §9.2 開的清單（3 authorization ＋ 2 policy drift ＋ 1 A2 偷換 ＋ 1 md 缺席）。

我先確認 mutation **真的打得到 boundary guard**，而不是被更早的 witness 比對攔下來：`biaotai-formal-provenance.test.mjs:164` 的 `rewriteReviewWitnesses(fx, transition)` 會把 Claude／Codex 兩份 structured witness 依 mutated transition 重寫，**並且回填 `signoff.source_sha256 = hashFile(file)`**，之後才 `writeTransitionAttestation`。所以雙 witness 與 source SHA 都同步，測試不是以「witness 對不上」這個錯誤理由通過的。

再用歸因法（切片消去）證明：

| mutation | 位置 | 結果 | 轉紅的正好是 |
|---|---|---|---|
| **MUT-auth** 整段刪掉授權守衛 | `:509-513` | 39 tests → **36 pass / 3 fail** | `selection change` / `roster change` / `publication` authorization false→true 三支 |
| **MUT-policy** transition policy exact-bind 改 `if (false && …)` | `:531-532` | 39 tests → **36 pass / 3 fail** | policy `version` drift、policy `SHA` drift、`偷換 A2 version＋valid non-A3 SHA` 三支 |

R3 我測同樣兩處是 **32 pass / 0 fail**。現在拔掉守衛就有測試轉紅，而且轉紅的**只有**那幾支——這是歸因，不只是命中。我要簽的 `authorization_selection_change=false` / `authorization_roster_change=false` / `authorization_publication=false` ＋ A3 policy identity，現在四樣都有牙。

順帶做了兩支 calibration，確認**既有**防線沒有在這一輪被弱化（brief 要求「canonical replay oracle、review witness contract 不得被改動」）：

| calibration | 位置 | 結果 |
|---|---|---|
| canonical replay oracle 改 `if (false && …)` | `:612` | 38 pass / **1 fail** =「replay selection snapshot 任填合法 SHA 也必須被 canonical oracle BLOCK」 |
| carrier 反 override 閘改 `if (false && …)` | `:709` | 38 pass / **1 fail** =「formal ranking carrier 不得與人工 editorial override 並存」 |

另有一個**結構性**證明 review witness contract 沒被動：把 `:767-770` 那四行（見 §1.2）刪掉，module sha256 變成 `940cca032a02a84701e10854ba46d61f84171ebed0cea3d15f35cdd6e5843574`——**這正是我 R3 記錄的 module sha**。也就是說本輪 module 的 delta **只有那四行**，`REVIEW_WITNESS_FIELDS`、canonical oracle、attestation 欄位表全部逐 byte 未動。

### 1.2 BLOCKER-1（`biaotai-scan.md` fail-open）—— **只關掉 EP50 一集，class 仍開著**

current `biaotai-formal-provenance.mjs:766-770`：

```js
  const scanMarkdownPath = path.join(episodeDir, 'biaotai-scan.md')
  if (expectedEpisode === 'EP50' &&
      (!fs.existsSync(scanMarkdownPath) || !fs.statSync(scanMarkdownPath).isFile())) {
    throw new Error('EP50 formal scanner 必須有 biaotai-scan.md 人讀投影')
  }
  if (fs.existsSync(scanMarkdownPath)) {
```

對 EP50 而言這是硬要求，牙也有（**MUT-md**：刪掉這四行 → 39 tests 38 pass / **1 fail** =「mutation: EP50 formal 刪除 biaotai-scan.md 必須 BLOCK」）。EP50 這一格我 concede。

但我 R3 §9.1 開的條件是「**formal lane 內**的硬要求」，交付的是 episode literal。差別不是措辭，見 §2 的 live witness。

---

## 2 · Exact blocker（本輪唯一一個）

### BLOCKER-1 🔴 `biaotai-scan.md` 的硬要求被縮成 `expectedEpisode === 'EP50'` 窄閘，其餘 formal-lane 集數仍 fail-open（ep46 live 實測穿過）

**live witness（current bytes，沒有改任何 code）：**

| ep46 情境 | `check-biaotai-card-disclosure.mjs ep46` |
|---|---|
| 現況（md 在） | exit=1 `FAIL: biaotai-scan.md 沒有投影 current selection policy version／SHA` |
| **把 md 刪掉** | exit=1 `FAIL: EP46 最新 policy ledger row 不是 valid_for_review` |

md 那條檢查**整條消失**，換成一個不相干的失敗。也就是說 ep46 現在因為 md 投影不合而被擋——而**把那個檔案刪掉，這個阻擋就不見了**。這和我 R2 BLOCKER-2 抓到的 override 是同一個 class：episode 目錄裡的檔案，改它會被擋，刪它反而過。Codex 對 override 的修法是「存在就 fail closed」（方向對），對 scan.md 卻只在 EP50 這一集 fail closed，其他集仍是「存在才檢查」。

（ep46 md 已還原，sha256 `551267a78644a6e0f66ffd9b097cdc5d294443aaddb1fc0c6270c2cb13be6e5a`，與探測前 byte-equal。ep48 未動，`672bb94a…`。）

**md 缺席從來不是合法的 formal-lane 狀態**——producer 是無條件成對寫出的，`podcast/tools/scan_biaotai.py:5791-5794`：

```python
    output_json = output_dir.resolve() / "biaotai-scan.json"
    output_markdown = output_dir.resolve() / "biaotai-scan.md"
    atomic_write_json(output_json, result)
    atomic_write_text(output_markdown, build_markdown(result))
```

所以窄化沒有相容性理由；它只是把不變式的適用範圍列舉成一集。這正是鐵律 16 講的「同一 semantic class 連續兩次穿過修法＝停下重審模型，**不是再加一條窄 gate**」，也是 `feedback_enumerate_vs_normalize_in_gates`（列舉＝未知形狀預設放行）。

**修法我已經實測過，是一行，而且零副作用**（EXP-general：把 `expectedEpisode === 'EP50' &&` 拿掉、錯誤訊息改用 `${expectedEpisode}`）：

- `node --test podcast/tools/lib/*.test.mjs` → **243 pass / 0 fail**（與現況同）
- `check-biaotai-card-disclosure.mjs` 對 ep50／ep46／ep48 的**裁決與訊息完全不變**（ep50 仍只缺 transition；ep46 仍 md 投影不合；ep48 仍 ledger 非 valid_for_review）
- 唯一改變：ep46 刪掉 md 之後從「檢查消失」變成 `FAIL: EP46 formal scanner 必須有 biaotai-scan.md 人讀投影`

**但光改 code 不夠，必須配一支非 EP50 的 mutation**：`makeFixture` 在 `biaotai-formal-provenance.test.mjs:176` 把 episode 寫死成 `ep50`，所以現有那支刪檔 mutation 用的是 EP50 fixture——**把守衛重新窄化回 `expectedEpisode === 'EP50'`，39 支照樣全綠**。也就是說「lane-wide」這個性質本身沒有 witness。驗收標準：`makeFixture` 參數化 episode（或另建一個 formal-carrier 的非 EP50 fixture），加一支「非 EP50 formal lane 缺 `biaotai-scan.md` 必須 BLOCK」，且把 `expectedEpisode === 'EP50' &&` 加回去時該支必須轉紅。

---

## 3 · 不變性複驗（brief 要求「不得被改動」的三樣，我逐項驗）

- **A3 roster**：`下週族群風向/card-data.json` `ranking` 逐筆 = q2 `3374,3406`／q3 `6435,6291`／q4 `6515,5274`，`empty_quadrants: [1]`；`frozen-calls.json` 6 筆；`check-biaotai-scan-capability ep50` = `① 0／② 2／③ 2／④ 2`。與 witness 契約逐字相符。
- **四份 selection artifact ＋ 人讀 md** 逐 byte 等於 `c6f05b1` committed 版本：`biaotai-scan.json 29db988c…`／`selection-first-pass.json 95307223…`／`selection-preflight.json fe75efab…`／`selection-finalization.json 1cc56d91…`／`biaotai-scan.md aa0d409b…`（我用 `git show c6f05b1:<path> | shasum -a 256` 逐檔比，五個全 EQUAL）。
- **policy identity**：`podcast/data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json` 實算 `06d1f33bd761c854af6c5febac93d8a9b881f6bf9744ddbd05e2a39528f38e83` == `scan.metadata.selection_policy_sha256`。
- **canonical replay oracle**：我用**自己寫的** canonical-JSON + sha256（沒 import 被測 module）從 `scan.selection_snapshot_components` 重算：historical `e590f1b1866c7e4c91fc124351ce13b0cdeb26efd628860da6bb9bc4f9176e92`（＝shipped）；只換 `sector_context_sha256` 為 `8c16e8bb…` 後 `85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc`（＝宣稱）。兩個都對得上，且 CAL-oracle 證明 gate 仍會擋。
- **review witness contract**：module delta 僅 §1.2 那四行（`940cca03…` 反證），`REVIEW_WITNESS_CONTRACT_VERSION` 與欄位表未動。我這份 review file 目前 witness marker 命中數 = **0**。
- **卡面（本輪 code-only delta 沒改卡）**：`EP50-下週族群風向.html` sha256 `fae0f9a2d7482bec785c481f0905d7d3ee7dbd3b1cdb9c0254ad010c19f8aaeb`，與我 R3 記錄逐字相同；四張 2160×2160 PNG mtime 皆 `19:24:00`，早於 module 的 `20:11:42`；`check-card-source-alignment ep50` PASS（資料源／renderer／像素三者與出圖時一致）。四張原圖與 `.tmp/ep50-biaotai-recovery/240/` 四張 240px 我再開過一遍：封面 payoff `下週 6 檔：① 沒有埋伏股；② 兩檔已發動，③④ 四檔只看風險。`、卡④ 主標 `這週沒有埋伏股`、卡② `EP48 四象限卡 · 7 檔開獎` 與 `1 大中 2 中 3 失準 1 平手`，無溢出截字。卡④ ①格 rule 在 HTML 命中 1 次且逐字為 `每個交易日至少一方買超 · 全週外資投信都買 · 週漲跌在 ±3% 內 · 產業確認`，外部 gate 常數 `check-card-qa.mjs:210` 與 `ep50/card-qa.config.json:23` 同字串。**audience-comprehension 維持 10.0。**
- **production 未發布**：`published_calls.published_at = null`、`published_urls = []`、`published_versions = []`（實查）。

---

## 4 · CI 路徑：我自己重查，接受 brief 的邊界，但把量詞講準

brief 說 aggregate 與 `mark-published` release preflight 已接、fixture/unit 也在 CI。我實查：

- `.github/workflows/ci.yml` 本輪 diff = **+5 行**，新增 `check:strategy-issuance-registration`。`npm test` 涵蓋 `podcast/tools/lib/*.test.mjs`（`ci.yml:100` 有數檔數防 glob 落空），所以那 39 支 provenance 測試**確實在 PR CI 跑**。
- 但 `check-biaotai-card-disclosure.mjs` 仍**不在任何 npm script**，只掛在 `ep-deliverables.check-all.mjs:113`，而 `ep-deliverables` 不在 `ci.yml`。所以「已接」指的是 aggregate 與 release preflight，**不是 PR CI**——這句要照這樣寫，不能簡化成「已接到 CI」。
- brief 說 standalone checkout 找不到 decision canonical，我自己算過確認：`defaultTransitionAttestationPath`（`:266-272`）從 `podcast/ep50` 解析出 `/Users/chenkuichen/app/test/docs/decisions/2026-08-29-ep50-formal-provenance-transition.md`——**在 self-media repo 之外**（`p.startsWith(repoRoot)` = false），目前 `exists: false`。所以在 standalone nested checkout 裡這支 gate 結構性拿不到 canonical。

**我接受這不屬本輪 blocker**，也不要求本輪複製 decision 或硬接一個永久環境錯誤。但這件事必須寫進 transition decision 的誠實段：decision 一旦落在 outer repo，`check-biaotai-card-disclosure` 在 self-media standalone checkout 就永遠達不到 formal PASS，**任何「這支 gate 綠了」的宣稱都必須附 checkout 位置**（鐵律 18）。canonical 搬家要另立 governance 決策。

---

## 5 · 沿用中的 non-blocking findings（狀態更新）

- `check-biaotai-public-issuance.mjs` 仍是孤兒：`grep` 在 `ep-deliverables.check-all.mjs`／`gate-inventory.test.mjs`／`package.json`／`ci.yml` **命中 0**；live 對 ep50 仍 `BLOCK: 2 項`（`source_hashes.scan` 綁著被撤回的 a2 scan `5bded0e6…`；`cardData 缺 public_issuance_projection`）。不擋本輪（current carrier 是 formal，issuance 目前 inert），但「留研究檔」與「接這支 gate」仍未擇一寫下來。
- `q1-live-strategy-freeze.json` 的 `current_episode_state` 仍 stale、`publication_eligibility: shadow_only`，仍無 runner 讀它的內容。
- `scannerMarkdownRoster` 逐列取碼 `\b([1-9]\d{3})\b` 取第一個命中，未來若有無千分位逗號的四位數量欄會產生幽靈代號。低風險，記 backlog。
- `podcast/ep50/reviews/` 下三份檔（我的 R2/R4 本檔、Codex R3、Codex transition design）仍 **untracked**（目錄本身已 tracked，其他 review 檔在 `git ls-files` 內，所以只差 `git add`）；`biaotai-editorial-override.json` 的刪除仍 unstaged（` D`）。三者必須與 transition decision 同一個 commit（`feedback_authority_only_in_working_tree`）。

---

## 6 · Exact commands / results（cwd = `/Users/chenkuichen/app/test/docs/self-media`）

```
node --test lib/biaotai-formal-provenance.test.mjs lib/biaotai-disclosure.test.mjs   51 pass / 0 fail
node --test podcast/tools/lib/*.test.mjs                                            243 pass / 0 fail
node --test lib/biaotai-formal-provenance.test.mjs（單檔）                            39 pass / 0 fail
node --test <10 支 targeted>                                                        133 pass / 0 fail
```

targeted 我逐檔數過、**10 支全部存在**（`node --test` 會靜默吃掉不存在的檔名，所以我不用總數判斷）：`check-card-qa-population 9`／`card-qa-color-rhythm 4`／`check-card-process-audience 15`／`card-artifact-classification 3`／`card-output-applicability 1`／`check-card-source-alignment 9`／`freeze-published-calls 13`／`forecast-contract-qualifiers 21`／`run-slot 47`／`strategy-governance 11` = 133。brief 寫的「targeted 184」＝ 133 + 51，兩個指令的合計，不是單一指令；口徑對得上。

六支 gate 全 exit=0：

```
check-card-qa.mjs ep50                 PASS: 所有卡面通過視覺 QA
check-card-source-alignment.mjs ep50   PASS: 資料源／renderer／像素三者皆與出圖時一致
check-biaotai-scan-capability.mjs ep50 PASS v5.2-a3-sector-first-r1-2026-08-23；① 0／② 2／③ 2／④ 2
check-forecast-contracts.mjs ep50      PASS 窗口 2026-08-31 → 2026-09-04
verify-published-calls.mjs ep50        PASS 計分 6／回顧 6／PNG 4 張指紋相符；published_at=尚未公開
check-strategy-issuance-registration   PASS as_of=2026-08-24(Mon) registered=1 settled=1
```

兩個預期 fail，逐字確認**只有預期原因、沒有旁錯**（不冒充 PASS）：

- `check-card-process.mjs ep50` exit=1，唯一 ❌ 是「下週族群風向：1 張卡在收據之後改過」。我另外確認這支是 **sha256 比對不是 mtime**（`check-card-process.mjs:316` `rec.sha256 !== sha(...)`）：收據記 `c34b5f996769e939f5c75a83bb7a4fddd8f1a4dfd9f9e270205677b70d15d801`，current HTML `fae0f9a2…`——收據停在 ①格 rule 還原**之前**，屬 receipt 未更新，非本輪 code delta 造成。
- `check-biaotai-card-disclosure.mjs ep50` exit=1，訊息只有 `policy ledger 未綁 current scan_biaotai.py source SHA；producer:scan_biaotai.py expected=4556a29a… actual=(缺)；且沒有 2026-08-29-ep50-formal-provenance-transition.md`。roster／policy／md 投影／Q4 disclosure 都沒報錯。

**mutation ledger**（全部 `cp` 備份／還原，還原後逐檔 sha256 比對）：

| id | 目標 | mutated sha256（前 8） | 結果 |
|---|---|---|---|
| MUT-auth | `:509-513` 刪授權守衛 | `83f5b744` | 36 pass / 3 fail（3 支 authorization） |
| MUT-policy | `:531-532` → `if (false && …)` | `e44b1410` | 36 pass / 3 fail（version／SHA／A2 偷換） |
| MUT-md | 刪 `:767-770` EP50 硬要求 | `940cca03` | 38 pass / 1 fail（刪 md 必 BLOCK）；此 sha ＝ R3 module sha |
| CAL-oracle | `:612` canonical oracle → `if (false && …)` | `f9bca494` | 38 pass / 1 fail（canonical oracle） |
| CAL-carrier | `:709` override 閘 → `if (false && …)` | `02d4c574` | 38 pass / 1 fail（override 並存） |
| EXP-general | 拿掉 `expectedEpisode === 'EP50' &&` | `fd4a7405` | 243/243 綠；ep50/46/48 裁決不變；ep46 刪 md 轉 `EP46 … 必須有 biaotai-scan.md` |
| LIVE-ep46 | 不改 code，刪 ep46 `biaotai-scan.md` | — | md 投影檢查整條消失（見 §2） |

每支 mutation 都先斷言 pattern 命中（不命中即 abort，避免「沒改到也印 passed」），並確認 mutated sha ≠ baseline。還原後：module `549c1b1710b1228437df1075c787f0ea8c6408c09b22fc68f90a22ce47214e6b`（＝baseline）、ep46 md `551267a7…`、ep48 md `672bb94a…`、ep50 md `aa0d409b…`、HTML `fae0f9a2…`，全部 byte-equal。

**環境 manifest（鐵律 18）**：`node v24.13.1`；`check-card-qa.mjs` 與 `check-card-source-alignment.mjs` 需 `PATH="/opt/homebrew/bin:$PATH"`（ffmpeg），沒加會 FAIL。所有指令在 `/Users/chenkuichen/app/test/docs/self-media`（nested repo，HEAD `97c3e34`）。

---

## 7 · 轉 APPROVE 的充要條件（一項）

1. `biaotai-formal-provenance.mjs:767` 的 `expectedEpisode === 'EP50' &&` 拿掉，改成 formal lane 內對所有集數成立的硬要求（錯誤訊息用 `${expectedEpisode}`）；**併上**一支非 EP50 formal-lane fixture 的「缺 `biaotai-scan.md` 必須 BLOCK」mutation。驗收標準＝把 `expectedEpisode === 'EP50' &&` 加回去時，必須有測試轉紅（現在加回去是 39/39 全綠）。

（§5 的四項為 non-blocking，寫進 transition decision 或 backlog 即可；§4 的 canonical 位置揭露請寫進 decision 的誠實段。）

完成後我 append R5 並放**唯一一個** structured witness block。本輪 decision 是 BLOCK，所以我**不放** witness——放了會與契約裡 `decision: APPROVE` 自相矛盾。

## 8 · 授權邊界（本輪）

本輪**沒有批准任何東西**。特別聲明：**不批准** selection policy 變更、roster 變更、任何 Q1 補股、發布、EP48 回寫、`card-format-system.md` §4.1 的任何 LOCK 變更，也不批准建立 transition decision。

## 交接

**done**：brief 必讀全項讀原文（我的 R2＋R3 全文、`mutual-review.md` 全文、Codex R3 逐字、module 與 test 全檔）；四張原圖＋四張 240px 開圖看過；必跑 4 組測試＋6 支 gate 全跑，2 個預期 fail 逐字確認無旁錯；獨立重算 historical／replay snapshot 與 policy sha；5 支 source mutation ＋ 1 支 code 實驗 ＋ 1 支 live 探測全部實跑並驗證 mutation 真的落檔。

**changed files**：production 零改動、零 commit、零 push、零發布。唯二寫入＝本檔 `# Round 4 · Claude` append ＋ `.tmp/ep50-biaotai-recovery/mutual-review.md` 的 `## Round 4 · Claude` append。所有 mutation 已還原並 sha256 比對 byte-equal。

**risks**：本輪仍為兩方（Qwen 2026-08-22 起停用），非三方，互評樣本比歷史三方小。

**next best step**：§7 一項交給 Codex；完成後我 append R5 並附 witness。

---

# Round 5 · Claude（2026-08-29 · R4 唯一 blocker 的關閉複驗，從 current bytes 重跑）

## Decision: **APPROVE**

Scope: `exact_a3_artifact_identity`

Scores：correctness **10.0/10** · regression-safety **10.0/10** · audience-comprehension **10.0/10**

R4 的唯一 blocker（`biaotai-scan.md` 硬要求被窄化成 `expectedEpisode === 'EP50'`）**關閉，而且我用歸因法證明牙長在正確的位置**：把守衛窄化回 EP50-only，40 支裡**正好而且只有**「非 EP50 formal 刪除 biaotai-scan.md 也必須 BLOCK」那一支轉紅，失敗型態是 `Missing expected exception`（＝窄化後 EP46 fixture 一路驗到底都不 throw，證明它確實走完 formal lane，不是靠別的錯誤碰巧 BLOCK）。

我沒有採信 Codex 的摘要：module 與 test 全檔自己讀，所有 hash、roster、snapshot、mutation、gate、卡面像素都自己重跑重算。

---

## 1 · R4 BLOCKER-1 —— **CLOSED**，四層獨立證據

### 1.1 code：守衛已無條件，且要求 regular file、錯誤訊息帶實際 episode

current `biaotai-formal-provenance.mjs:766-769`：

```js
  const scanMarkdownPath = path.join(episodeDir, 'biaotai-scan.md')
  if (!fs.existsSync(scanMarkdownPath) || !fs.statSync(scanMarkdownPath).isFile()) {
    throw new Error(`${expectedEpisode} formal scanner 必須有 biaotai-scan.md 人讀投影`)
  }
```

位置在 editorial-only 早退（`:696-699` `!hasFormalCarrier && hasProjection`）之後，所以只約束 formal lane，不會誤傷 thesis-led editorial（該支測試仍綠）。

### 1.2 歸因 mutation（brief 第 3 項）：窄化回 EP50-only，只有非 EP50 那支轉紅

| id | 動作 | mutated sha256（前 8） | 結果 |
|---|---|---|---|
| **MUT-narrow** | `:767` 加回 `expectedEpisode === 'EP50' &&`（保留 `${expectedEpisode}` 訊息） | `f8738eee` | 40 tests → **39 pass / 1 fail**，唯一轉紅＝`mutation: 非 EP50 formal 刪除 biaotai-scan.md 也必須 BLOCK`；`AssertionError: Missing expected exception`，`actual: undefined`、`expected: /EP46 formal scanner 必須有 biaotai-scan\.md/` |

`Missing expected exception` 這個型態很重要：它說明**窄化後那個 EP46 fixture 是完全 PASS 的**（沒有任何其他錯誤先擋下來）。也就是說這支測試的紅綠 100% 歸因於這條守衛，符合 `feedback_calibration_must_be_attributed`。

還原後 module sha256 = `fd4a740586fec480633ddc2194213418e68a2c2b837977359de1caeb2b9ae67c`，`cmp` 對備份 byte-equal。

### 1.3 fixture 參數化與 lane 歸屬 —— 我自己寫 probe 驗，不靠讀 code 推論

`makeFixture({ episode = 'ep50' })`（`:172`）已參數化，`withFixture(run, options)`（`:442`）透傳。新測試 `:551-559` 用 `{ episode: 'ep46' }` 並斷言錯誤訊息含 `EP46`（訊息斷言本身就是一層歸因）。

我把 test 檔複製到 `/tmp/probe-ep46.test.mjs`（只改 import 成絕對路徑，**沒有動 repo 內任何檔**）並追加三支我自己的 probe，全部 PASS：

| probe | 結果 |
|---|---|
| ep46 fixture 未刪 md 時的裁決 | `{"applicable":true,"lane":"formal_scanner","episode":"EP46","roster":{"q1":[],"q2":["2222"],"q3":[],"q4":["4444"]}}` —— **確實走 formal lane** |
| ep46 把 md 換成 **directory**（非 regular file） | BLOCK，訊息 `EP46 formal scanner 必須有 biaotai-scan.md` —— `isFile()` 那半邊也有牙 |
| **ep48**（第三個集數，證明不是「EP50＋EP46」兩點列舉） | BLOCK，訊息 `EP48 formal scanner 必須有 biaotai-scan.md` |

（該 /tmp 副本另有 3 支既有測試轉紅，原因是 `import.meta.url` 相對路徑在 /tmp 下解析成 `/private/check-biaotai-card-disclosure.mjs`／`/private/scan_biaotai.py`；那是我把檔案放到 /tmp 造成的，不是 repo 內的失敗——repo 內同一檔 40/40 全綠。逐字揭露，不冒充。）

### 1.4 live end-to-end witness（從被測程序外觀察，鐵律 16）

R4 我在 ep46 上實測穿過去的那個破口，現在關了：

| ep46 情境（current bytes，沒改任何 code） | `check-biaotai-card-disclosure.mjs ep46` |
|---|---|
| 現況（md 在） | exit=1 `FAIL: biaotai-scan.md 沒有投影 current selection policy version／SHA` |
| **把 md 刪掉** | exit=1 `FAIL: EP46 formal scanner 必須有 biaotai-scan.md 人讀投影` ← R4 時這裡是「檢查整條消失、換成不相干的 ledger 錯誤」 |

ep46 md 已還原，sha256 `551267a78644a6e0f66ffd9b097cdc5d294443aaddb1fc0c6270c2cb13be6e5a`，`cmp` byte-equal；還原後 CLI 裁決回到現況那一行。

### 1.5 結構性證明：本輪 module delta **只有這條守衛**

- 把 `:767-769` 那三行整段刪掉 → module sha256 `940cca032a02a84701e10854ba46d61f84171ebed0cea3d15f35cdd6e5843574` = **我 R4 記錄的 R3 module sha**。
- current module sha `fd4a7405…` = **我 R4 自己做的 EXP-general 實驗產物的 sha**（我當時獨立寫出的一行修法）。兩邊 byte-identical。

也就是說 R3→R5 的 module 差異，逐 byte 就是這條守衛的一般化，`REVIEW_WITNESS_FIELDS`、canonical replay oracle、attestation 欄位表、授權守衛全部未動。

---

## 2 · Regression：既有防線我全部重新 calibrate 一遍（沒有被這輪弱化）

| id | 位置 | mutated sha（前 8） | 結果 |
|---|---|---|---|
| MUT-auth-full | `:509-513` 整段刪授權守衛 | `fdf0c291` | 40 → **37 pass / 3 fail**：selection / roster / publication 三支 authorization |
| MUT-policy | `:531` transition policy exact-bind → `if (false &&` | `1e79705b` | 40 → **37 pass / 3 fail**：policy version drift、policy SHA drift、偷換 A2 version＋valid non-A3 SHA |
| CAL-oracle | `:612` canonical replay oracle → `if (false && …)` | `81476ac6` | 40 → **39 pass / 1 fail**：replay snapshot 任填合法 SHA 也必須被 canonical oracle BLOCK |
| CAL-carrier | `:708` editorial override 並存閘 → `if (false && …)` | `1efcc4fa` | 40 → **39 pass / 1 fail**：formal carrier 不得與人工 override 並存 |
| MUT-md-delete | `:767-769` 整段刪除 | `940cca03` | 40 → **38 pass / 2 fail**：EP50 那支 **＋** 非 EP50 那支 |

每支 mutation 都先 assert pattern 命中次數 == 1（不命中即 abort，避免「沒改到也印 passed」，`feedback_mutation_must_assert_it_actually_ran`），mutated sha ≠ baseline，跑完 `cp` 還原並 `cmp` byte-equal。

**真實 corpus 無誤傷**：我掃全部 `podcast/ep*/` 找「card-data 有 `ranking`／`empty_quadrants` 的 formal carrier」，只有 ep46／ep48／ep50 三集，**三集都有 `biaotai-scan.md`**。所以這條一般化在現存資料上零 false positive；ep46／ep48 的 CLI 裁決也逐字與 R4 相同。

---

## 3 · Exact A3 artifact identity（全部我自己重算，不引用 Codex 數字）

- **四份 selection artifact ＋ 人讀 md** 逐 byte 等於 commit `c6f05b1`：`biaotai-scan.json 29db988c…`／`selection-first-pass.json 95307223…`／`selection-preflight.json fe75efab…`／`selection-finalization.json 1cc56d91…`／`biaotai-scan.md aa0d409b…`，五個全 **EQUAL**（`git show c6f05b1:<path> | shasum -a 256` 對比 worktree）。
- **policy identity**：`podcast/data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json` 實算 `06d1f33bd761c854af6c5febac93d8a9b881f6bf9744ddbd05e2a39528f38e83`，== `scan.metadata.selection_policy_sha256`，version == `a3-sector-first-r1-2026-08-23`。
- **canonical snapshot 重算**（我自己寫 canonical-JSON + sha256，**沒有 import 被測 module**）：components keys = `market_as_of_date,provisional_rankings,sector_context_sha256,selection_policy_sha256,selection_slot_date,taxonomy_sha256`；historical 重算 `e590f1b1866c7e4c91fc124351ce13b0cdeb26efd628860da6bb9bc4f9176e92` == `scan.selection_snapshot_sha256`；`sector_context_sha256` 換成 `8c16e8bb…` 後重算 `85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc` == witness 宣稱的 replay 值。`historical_sector_context_sha256` 實讀 = `1867391d5c807036a0c654af85a3672e4eab3dd49737f009c76c9cbaf57e93a3`。witness 裡五個 sha 全部可重現。
- **A3 roster**：`下週族群風向/card-data.json` `ranking` 逐筆 = q2 `3374,3406`／q3 `6435,6291`／q4 `6515,5274`，`empty_quadrants: [1]`。`check-biaotai-scan-capability ep50` = `① 0／② 2／③ 2／④ 2`。與 witness 逐字相符。
- **發布狀態**：`published_at = null`、`published_urls = []`、`published_versions = []`；`verify-published-calls ep50` PASS `published_at=尚未公開`。

---

## 4 · 卡面：本輪 code-only，四張卡 **像素級**未動（我重新開圖看）

- 四張 2160×2160 PNG 的 **decoded rgba pixel sha256 逐張 == `card-render-receipt.json` 出圖時記錄的 hash**：`92e85b0b…`／`a3a65fe6…`／`01517854…`／`f87570ec…`（我自己跑 `ffmpeg -f rawvideo -pix_fmt rgba` 重算，method 欄 `ffmpeg_rgba_pixels`、size `2160x2160`）。這比 mtime 強，是像素層 witness。
- HTML sha256 `fae0f9a2d7482bec785c481f0905d7d3ee7dbd3b1cdb9c0254ad010c19f8aaeb`，與我 R3／R4 記錄逐字相同。
- **一個我自己追下去的假警報，逐字揭露**：我先用 `ffmpeg -vf scale=240:240` 重生 240px 去比 `.tmp/ep50-biaotai-recovery/240/`，四張都 PIXEL-DIFF。我沒有拿它當「卡片被改」的結論，而是往下查——`.tmp/240` 是用 **`sips -Z 240`** 產的（我逐一試 lanczos／bicubic／bilinear／neighbor／area／spline 全不符，`sips` 逐 byte 命中）。所以差異來自我的縮圖器，不是內容；`.tmp/240` 確實是 current PNG 的像素精確縮圖。
- 開圖逐張看（240px first-read，用上述已驗證等價的縮圖）：封面 payoff `下週 6 檔：① 沒有埋伏股；② 兩檔已發動，③④ 四檔只看風險。`；卡② `EP48 四象限卡 · 7 檔開獎`／`1 大中 2 中 3 失準 1 平手`；卡③ `下週正式 6 檔` 逐列 `精材3374 +8,694/+3,335/+25.9%`、`玉晶光3406 +2,663/+1,442/+40.6%`、`大中6435 −224/−307/+3.6%`、`沛亨6291 −341/−80/+3.1%`、`穎崴6515 +280/−216/−2.3%`、`信驊5274 +203/−185/+1.8%`，與 `card-data.json` 逐欄相符；卡④ 主標 `這週沒有埋伏股`。無溢出、無截字、240px 可讀。
- 卡④ ①格 rule 在 HTML 命中 **1 次**且逐字為 `每個交易日至少一方買超 · 全週外資投信都買 · 週漲跌在 ±3% 內 · 產業確認`，與外部 gate 常數 `check-card-qa.mjs:210` 及 `ep50/card-qa.config.json:23` 同字串。

**audience-comprehension = 10.0。**

---

## 5 · Exact commands / results（cwd = `/Users/chenkuichen/app/test/docs/self-media`，HEAD `97c3e34`）

```
node --test podcast/tools/lib/biaotai-formal-provenance.test.mjs \
            podcast/tools/lib/biaotai-disclosure.test.mjs          52 pass / 0 fail
node --test podcast/tools/lib/*.test.mjs                          244 pass / 0 fail
node --test podcast/tools/lib/biaotai-formal-provenance.test.mjs（單檔）  40 pass / 0 fail
node --test <R4 的 10 支 targeted>                                133 pass / 0 fail
```

targeted 10 支我逐檔 `[ -f ]` 驗過**全部存在**（`node --test` 會靜默吃掉不存在的檔名，不能用總數判斷）：`check-card-qa-population`／`card-qa-color-rhythm`／`check-card-process-audience`／`card-artifact-classification`／`card-output-applicability`／`check-card-source-alignment`／`freeze-published-calls`／`forecast-contract-qualifiers`／`run-slot`／`strategy-governance` = 133。（R4 是 39＋243＋133；本輪各 +1 支，來源就是新增的非 EP50 測試。）

gate（exit code 逐支單獨取，**不經 pipe**——`$?` 在 pipe 後屬於最後一段）：

```
check-card-qa.mjs ep50                 exit=0  PASS: 所有卡面通過視覺 QA
check-card-source-alignment.mjs ep50   exit=0  PASS: 資料源／renderer／像素三者皆與出圖時一致
check-biaotai-scan-capability.mjs ep50 exit=0  PASS v5.2-a3-sector-first-r1-2026-08-23；① 0／② 2／③ 2／④ 2
check-forecast-contracts.mjs ep50      exit=0  PASS 6 檔 === 計分母體 6 檔；窗口 2026-08-31 → 2026-09-04
verify-published-calls.mjs ep50        exit=0  PASS 計分 6／回顧 6／PNG 4 張指紋相符；published_at=尚未公開
```

兩個預期 fail，逐字揭露、**不冒充 PASS**，且我確認只有預期原因、沒有旁錯：

- `check-card-process.mjs ep50` **exit=1**，唯一 ❌ 是 `下週族群風向：1 張卡在收據之後改過`。這支比的是 sha256 不是 mtime；收據停在 ①格 rule 還原**之前**，屬 receipt 未收尾，非本輪 code delta 造成。另兩份卡面 source 皆 ✅。
- `check-biaotai-card-disclosure.mjs ep50` **exit=1**，訊息只有 `policy ledger 未綁 current scan_biaotai.py source SHA；producer:scan_biaotai.py expected=4556a29a… actual=(缺)；且沒有 2026-08-29-ep50-formal-provenance-transition.md`。roster／policy／md 投影／Q4 disclosure 都沒報錯——**這正是預期的 transition 缺口 fail-closed**。

**環境 manifest（鐵律 18）**：`node v24.13.1`；`ffmpeg 8.1.1`、`sips-316`，`check-card-qa` 與 `check-card-source-alignment` 需 `PATH="/opt/homebrew/bin:$PATH"`（沒加會 FAIL）；nested repo HEAD `97c3e34`。baseline sha：module `fd4a7405…`、test `13ef91ee…`（兩者在本輪結束時 byte-equal 於開始時）。

---

## 6 · Witness contract 複驗（brief 第 6 項）

- **唯一性有強制**：`loadReviewWitness`（`:376-412`）在收尾 `if (entries.length !== 1) throw`；另有 nested begin、orphan end、缺 end marker、重複 key、非 `key: value` 行五種拒收，且 field set 走 **exact equality**（`missing` / `extra` 雙向列出），不是「有就好」。
- **我這份 review 在 append 前 witness marker 命中數 = 0**（begin 0／end 0，實測）。本輪 append 後為 1，即唯一一個。
- 我把 brief 給的 witness block 的 key 序列，對著 module 裡 `REVIEW_WITNESS_FIELDS` 實際 eval 出來的集合做 exact 比對：**expected 22 / actual 22，missing=[] extra=[] EXACT_MATCH=true**。value 中的五個 sha 與 roster 全部在 §3 獨立重現。

---

## 7 · 沿用中的 non-blocking findings（都還開著，請寫進 transition decision 或 backlog）

1. **新增**：`:770` 的 `if (fs.existsSync(scanMarkdownPath)) {` 現在恆為 true（前一行已保證存在）。不影響行為、也不是 fail-open——但它保留了「存在才檢查」的形狀，將來若有人拔掉守衛就會**無聲**退回舊語意。建議收斂成單一 block。目前有牙（刪守衛 → 2 支轉紅），所以不擋本輪。
2. `check-biaotai-public-issuance.mjs` 仍是孤兒：全 repo `grep` 只命中它自己與它的 test，`package.json`／`ci.yml`／`ep-deliverables.check-all.mjs` 命中 0。「留研究檔」與「接這支 gate」仍未擇一寫下來。
3. `check-biaotai-card-disclosure.mjs` 仍**不在任何 npm script、不在 `ci.yml`**，只掛在 `ep-deliverables.check-all.mjs:113`。所以「已接」＝ aggregate 與 release preflight，**不是 PR CI**；這句量詞不能簡化。
4. transition decision 的 canonical 路徑解析到 `/Users/chenkuichen/app/test/docs/decisions/2026-08-29-ep50-formal-provenance-transition.md`（**self-media repo 之外**，目前 `exists: false`）。在 self-media standalone checkout 裡這支 gate 結構性拿不到 canonical，**任何「這支 gate 綠了」的宣稱都必須附 checkout 位置**（鐵律 18）。canonical 搬家要另立 governance 決策。
5. `q1-live-strategy-freeze.json` 的 `current_episode_state` 仍 stale、`publication_eligibility: shadow_only`，仍無 runner 讀它的內容。
6. `scannerMarkdownRoster` 逐列取碼 `\b([1-9]\d{3})\b` 取第一個命中，未來若有無千分位逗號的四位數量欄會產生幽靈代號。低風險，記 backlog。
7. `card-process-receipt.json` 未收尾（§5 的預期 fail）。
8. `podcast/ep50/reviews/` 下三份檔（本檔、Codex R3、Codex transition design）仍 **untracked**；`biaotai-editorial-override.json` 的刪除仍 unstaged（` D`）。三者必須與 transition decision 同一個 commit（`feedback_authority_only_in_working_tree`）。

---

## 8 · 授權邊界（本輪 APPROVE 的確切範圍）

本輪 APPROVE **只**表示：`exact_a3_artifact_identity` 這個 scope，以及 R4 留下的唯一 blocker，已通過我的獨立驗證。

**不批准、也不宣稱**：selection policy 變更、roster 變更、任何 Q1 補股、發布、EP48 回寫、`card-format-system.md` §4.1 的任何 LOCK 變更。transition decision **此刻仍不存在**，本 witness 不能當成它已建立；我也**沒有** commit、沒有 push、沒有發布任何東西，`published_at` 仍為 `null`。

---

## 交接

**done**：讀自己 R4 全文與兩檔 current diff 全文（不採信摘要）；4 組測試（52／244／40／133）＋ 5 支 gate PASS ＋ 2 支預期 fail 逐字揭露；5 支 source mutation（含歸因用的 MUT-narrow）＋ 3 支自寫 probe ＋ 1 支 live CLI 端到端探測；獨立重算 policy／historical／replay 三組 sha 與四張卡的 rgba 像素 hash；witness field set 對 module 常數做 exact 比對；全 episode corpus 掃描確認一般化零誤傷。

**changed files**：production 零改動、零 commit、零 push、零發布。唯二寫入＝本檔 `# Round 5 · Claude` append ＋ `.tmp/ep50-biaotai-recovery/mutual-review.md` 的 `## Round 5 · Claude` append。所有 mutation 已還原並 `cmp` byte-equal（module `fd4a7405…`、test `13ef91ee…`、ep46 md `551267a7…`、ep48 md `672bb94a…`、ep50 md `aa0d409b…`、HTML `fae0f9a2…`、四張 PNG 像素 hash 對得上收據）。

**risks**：本輪仍為兩方（Qwen 2026-08-22 起停用），非三方，互評樣本比歷史三方小。§7 八項 non-blocking 未關。

**next best step**：建立 `docs/decisions/2026-08-29-ep50-formal-provenance-transition.md`（含 §7.4 的 canonical 位置誠實段），把三份 review ＋ override 刪除 ＋ 兩支 lib 檔放同一個 commit，然後才談發布。

<!-- ep50-formal-provenance-review-witness:begin -->
witness_contract: ep50-formal-provenance-review-witness-v1
episode: EP50
model: claude
scope: exact_a3_artifact_identity
decision: APPROVE
transition_contract: ep50-formal-provenance-transition-v1
selection_policy_version: a3-sector-first-r1-2026-08-23
selection_policy_sha256: 06d1f33bd761c854af6c5febac93d8a9b881f6bf9744ddbd05e2a39528f38e83
historical_selection_snapshot_sha256: e590f1b1866c7e4c91fc124351ce13b0cdeb26efd628860da6bb9bc4f9176e92
historical_sector_context_sha256: 1867391d5c807036a0c654af85a3672e4eab3dd49737f009c76c9cbaf57e93a3
replay_selection_snapshot_sha256: 85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc
replay_sector_context_sha256: 8c16e8bbbbb4058afcf79c373acb790238ba019ea58d7ade34e8127b7ee8f577
replay_snapshot_relation: only_sector_context_differs_roster_exact
replay_snapshot_difference_component: sector_context_sha256
replay_snapshot_difference_reason_code: historical_scanner_normal_week_gate_2pct_to_event_aware_3pct
roster_q1: EMPTY
roster_q2: 3374,3406
roster_q3: 6435,6291
roster_q4: 6515,5274
authorization_selection_change: false
authorization_roster_change: false
authorization_publication: false
<!-- ep50-formal-provenance-review-witness:end -->
