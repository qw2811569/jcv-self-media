# R52 互審：U46 課程 → Podcast 原料交接（只讀）

審查者：Claude Opus 5（本機）· 時間 2026-09-19(Sat) 18:46 CST
範圍：只讀。未改任何 production 檔、未跑 EP56/EP57 主筆、未動 registry、未 commit/push。唯一寫出檔＝本檔。

## 0. 本次釘住的位元（重要：複審中途原料被改過）

| 物件 | SHA-256 | bytes | 備註 |
|---|---|---:|---|
| `docs/self-media/podcast/course-transfer-current.md` | `3b4bc8c09e01ac5ebc5c87bd20b742532837ebf84547c3115b779aee9bab4f5a` | 16,618 | mtime 2026-09-19 18:45 |
| `docs/self-media/lecture/新手投資講座/課堂主稿.json` | `e9c92cc547b04c7612d04369a6e6488e92ce08db70dbab6a0469c9d92c8b8925` | 337,082 | 與驗收紀錄首段一致 |
| `podcast-handoff-receipt.json` 的 `input.sha256` | `12f882387e98f3c2f9adb58df05cb4f029baf52da31b3151b2c1b1d81ee71557` | 12,199 | **舊版**，與現行不符 |

**我在 18:42 讀到的是 14,011 bytes 版；18:45 檔案被另一個 lane 改成 16,618 bytes**（新增〈2026-09-19(Sat) 課程互審後，寫稿要一起帶走的修正〉整節）。本檔所有結論以 `3b4bc8c0…` 為準；此 sha 之後的任何版本本審不涵蓋。這件事本身是一個風險，見 §1.5。

## 1. 反駁：目前接線有沒有「把未來集當不必要阻擋」？

### 1.1 結論

**沒有。阻擋是對的，但 U46 的量法和 U46 的問句不是同一件事。**

U46 owner 原問句是「有更新到簡報還有 podcast 要說的內容嗎」，這是**兩個**問題：內容備好了嗎、內容真的被吃進去了嗎。現行 gate 只量第二個。

`check-owner-requirements.mjs:264-280` 的判定是三個 conjunct 全滿才 CLOSED：

```
podcastReceipt.production_files_written === true
&& podcastReceipt.input.path === 'course-transfer-current.md'
&& podcastReceipt.input.sha256 === podcastTransferSha
&& !podcastReceipt.actual_builder?.error
```

現況三個全掛：`production_files_written: false`、`input.sha256` 是 12,199 bytes 舊版（現行 16,618）、`actual_builder.error = "episode registry 裡 ep57 不存在；禁止 fallback 奇偶或目錄名"`。這是正確的 fail-closed（拿不到證據就擋住，不是放行），**不該為了關單放寬**。

### 1.2 為什麼 ep56 吃不到，而且這不是 bug

`build-cowork-brief.mjs:46-48`：

```js
function hasCourseTransferUpdate(contract) {
  return contract.slotType === 'wed' && Number(contract.episode) >= 57
}
```

registry `active_episode = ep56`，而 ep56 是 `slot_type: "fri"`；registry 最大集數就是 ep56，沒有 ep57。所以**現行 registry 裡不存在任何一集吃得到這份 transfer**——週五被 slot 排除，週三最早是尚未登錄的 ep57。

這條 57 下限是刻意的，`build-cowork-brief.mjs:42` 的註解寫得很清楚：「已錄 EP55 綁舊 roadmap 原件；新研究只向前加入，不重綁既有 brief」，而且 `build-cowork-brief.test.mjs:3609-3621` 實際驗過：把新 transfer 丟進 ep55 fixture，`buildCoworkBrief` 的輸出 `deepEqual` 完全不變、`required_inputs` 裡沒有 `course_transfer_update`、政策仍是舊的「散熱、ASIC、CCL」。**已播集不會被新研究回頭汙染**，這是對的設計，不是過度阻擋。

### 1.3 不能拿 fixture 冒稱已消費——目前也沒有這個破口

`build-cowork-brief.test.mjs:3567` 那支測試是用**真實 transfer bytes** 走**真實 builder/checker**，但跑在隔離 fixture 上，它自己的 witness 第一欄就寫著 `scope: '... not formal EP57 production'`。它證明的是「接線會動、SHA 漂移會擋、刪政策會擋、缺檔會擋」，**不是**「EP57 已經消費」。

好消息：U46 gate 讀的是 `podcast-handoff-receipt.json`，**沒有**讀 `COURSE_FORWARD_WITNESS_DIR` 產出的 fixture brief。所以現在沒有「拿測試收據當生產收據」的破口。**維持這條分界**：不要為了關 U46 把 witness 路徑接進 gate，那等於讓被驗方自己開關檢查。

### 1.4 誠實的處置：拆列，不是放寬

- **已準備（可以現在就留收據）**：課堂主稿 R47 的 12 列候選板每列都有 `baseConditionPrice`／`baseSpacePct`／`spaceBasis`（驗收紀錄〈目前互審與 owner 邊界〉節）；transfer 已有 9 列同窗比較表＋創意，18:45 又補上技嘉／勤誠／台積電／世芯的修正段。內容面確實動了。
- **真的缺**：ep57 registry 不存在 → builder 沒產出任何 brief → 沒有任何一份 production 檔引用過這份 transfer。這是**實際消費**，不是文件完成度，補不了也不該假裝。
- **建議**：U46 拆成 U46a（內容已備，證據＝課程互審收據＋transfer 內容 sha）與 U46b（已被生產流程消費，證據＝handoff receipt 三條件）。`check-user-requirements-consistency.mjs:65` 目前硬釘「U46 must remain PARTIAL while podcast builder has not consumed current transfer」——拆列時這條要跟著改成釘 U46b，否則拆完 gate 會自相矛盾。**這是建議，不是我可以自己改的東西（本輪只讀）。**

### 1.5 主動提出的風險：transfer 還在動，ep57 brief 產出前必須凍結

`build-cowork-brief.test.mjs:3589-3592` 已證明：brief 寫出後只要原件 bytes 變一個字，`checkCoworkBrief` 就回 `SHA 漂移 role=course_transfer_update …`。而這份 transfer **在我複審的四分鐘內就被改過一次**（14,011 → 16,618）。

所以：ep57 登錄後跑 builder 之前，先凍結 transfer 並記一次 sha；否則 brief 剛寫出就被下一輪編輯打成漂移，handoff receipt 又會對不上現行 sha——那正是現在 U46 掛掉的第二個 conjunct。

## 2. 原料 vs 主稿的具體矛盾（5 點，依影響排序）

> 全部以 §0 釘住的兩個 sha 為準。18:45 那次編輯已經補掉我原本要報的「技嘉／勤誠條件橋缺席」與「台積電正常化缺席」兩點，**那兩點現在不成立，不列**（技嘉 39.14–40.00%／15.70 倍、勤誠 19 倍 1.25×→29.39%／1.5×→41.13%、台積電 111.13×25＝2,778.28／+16.73%，我逐筆對過 `original-candidate-bridge-20260918.{md,json}` 與 `r18-unmodeled-directions-20260918.md:42,221-242`，算術與狀態碼都對得上）。

### 矛盾 1 · EP57 唯一已承諾的題目（ABF 載板），新研究沒轉進來

- **Source anchor**：transfer `course-transfer-current.md:13`「本集依原課表與承諾連續深入ABF時，以上是相對候選與研究方法的新增原料」——但全檔 `欣興` 0 次、`南電` 0 次、`ABF` 只有這 1 次。對照 transfer `:73` 自己引為原件的 `r18-unmodeled-directions-20260918.md:20`：「ABF 載板｜欣興 3037／南電 8046｜有原件未建模｜本檔補：欣興（本業同窗 <40%；Q2 業外 89 億不可年化）」，同檔 `:44` 表列 欣興 22.01×25＝550.26／−42.74%／`CONDITIONAL_MODEL_BELOW_40`。課堂主稿 `欣興` 11 次、`南電` 9 次。
- **影響**：EP57 依 EP53 承諾要講 ABF，而本輪**唯一**的 ABF 同窗條件橋、以及它最重要的反證（Q2 業外 89 億不可年化＝不能把業外當本業成長）沒進交接。主筆手上只剩 EP53 的舊素材，最可能的失敗形狀是在節目上用舊數字或現場臨時找，而課堂已經有算好的版本。
- **最小修正**：在〈2026-09-19(Sat) 課程互審後…〉節加一段 ABF：欣興 同窗 EPS 22.01×25 倍＝550.26 元、對 961 元為 −42.74%、業外 89 億不可年化、查證點；並明寫南電本輪未建模（待補≠落後）。

### 矛盾 2 · 課堂有一組具名「五檔條件籃子」，transfer 讀起來像沒有

- **Source anchor**：課堂主稿 `publicSummary`：「現在可以列出五檔透明候選席：緯創是核心同窗基準，華邦、世芯、技嘉、勤誠是各自帶條件的候選」；主稿另有「#7 我的標準，和本輪五檔籃子」並註明「**第7頁是必翻**…不能砍 #7」；課後頁同句「五檔40–50%條件籃子是另一組名單，見第七畫面」。原件 `conditional-candidate-basket-20260918.json` 五列齊全（core_base／conditional_base／multiple_sensitive／external_bridge／conditional_sensitivity）。對照 transfer：`籃子` 0 次、`條件席` 0 次、`候選席` 0 次，`五檔` 只出現 1 次而且是否定句（`:5`「也沒有把五檔都湊成基準40%」）。
- **影響**：兩個 surface 對「本輪到底有沒有一組名單」給出相反印象。上過課的聽眾會覺得節目推翻了課堂第七頁；沒上過課的主筆會以為這輪只有優先序沒有籃子，於是把課堂最強調的「一核心＋四條件、條件不成立就撤席」整套方法論漏掉。
- **最小修正**：transfer 加一句「課堂 #7 另有一組五檔條件籃子（緯創核心＋華邦／世芯／技嘉／勤誠四條件席），節目可引用但必須連條件一起講，不得縮成五檔達標名單」，tier 用字直接沿用 basket 的 `space_basis` 原文，避免第三套命名。

### 矛盾 3 · 華邦的「基準」在兩份文件指向相反的數字

- **Source anchor**：transfer `:38` 表格「同窗基準正算／空間」欄＝`EPS30.1760×8＝241.41元／+42.84%`，CB 敏感度 235.42–237.29／39.30–40.41% 只放在右欄備註。課堂 `candidateAuthority[1]`：`baseConditionPrice: 235.42`、`baseSpacePct: 39.3`、`spaceBasis: "納入新CB低緣基準；未計CB headline 另列"`；`conditional-candidate-basket-20260918.json` 同口徑（`base_space_pct: 39.3`、`headline_space_pct: 42.84`、`pre_cb_space_pct: 42.84`）。
- **影響**：同一格叫「基準」，一邊跨 40% 一邊沒跨。而課堂 #15 的標題正是「華邦｜漲・缺・財，但**被新CB壓在線上**」——照 transfer 表格口播，會講出比課堂樂觀一檔的版本，並反轉 40% 門檻的判定。這不是小數點差異，是結論差異。
- **最小修正**：transfer 表格該欄改成 `235.42元／+39.30%`（標「納入新CB低緣」），把 `241.41／+42.84%` 移到備註並標 pre-CB headline；用字對齊 basket 的 `space_basis`。

### 矛盾 4 · 台積電模型只在 transfer，課堂候選板沒有它；而「累計10家營運模型」沒跟著更新

- **Source anchor**：transfer `:69` 新增台積電同窗 EPS 111.13×25＝2,778.28／+16.73%（來源 `r18-unmodeled-directions-20260918.md:42,221`，狀態 `CONDITIONAL_MODEL_BELOW_40`，算術對）。但課堂 `candidateAuthority` 12 列（3231/2344/3661/2376/8210/2345/3017/6781/6213/6442/6274/1560）**沒有 2330**，驗收紀錄也寫「候選估值 gate 另外要求 12 列都有 baseConditionPrice／baseSpacePct／spaceBasis」。同時 transfer `:59` 仍寫「累計10家營運模型，其中9家有明列研究倍數的估值」，課堂 qa[5] 同樣是「10 家同窗模型／其餘 11 個方向標待補」——而 transfer 正文現在另外掛著台積電與世芯兩組同窗 EPS。
- **影響**：兩種誤用。一是主筆把台積電 16.73% 當「課堂背書的候選」講，但課堂刻意不把它放上候選板（qa[2] 的用途是「重要 ≠ 現在這個價格有空間」的教學對照）。二是任何人拿 transfer 自己對帳都會數不合：表 9 列＋創意＝10，正文卻有 12 個具名同窗數字。
- **最小修正**：`:59` 改成「同窗模型 10 家（9 家有可比倍數）＋ R18 條件橋另計（世芯、台積電、欣興…）」；台積電那段補一句「不在課堂候選板，僅作『重要 ≠ 有空間』的對照，不列候選」。

### 矛盾 5 · 勤誠 1,450 元的日期，照 transfer 給的原件連結查不到

- **Source anchor**：transfer `:67`「2026-08-18(Tue)外部1,450元舊目標，除以2026-09-16(Wed)收盤會得到64.21%」。算術正確（1450÷883＝1.6421）。日期**有**出處，但在課堂主稿 #8（「2026-08-18 舊外部目標：1,450元…價差+64.21%」），**不在** transfer `:73` 指的原件——`original-candidate-bridge-20260918.json` 的 `8210` 物件只有 `"external_target": 1450`、`"external_pe": 19`，沒有任何日期欄；`.md` 版同樣無日期。而 `2026-08-18` 在同一個 proof-extension 資料夾另有意義：`challengers-frozen-inputs.json` 裡它是 20 日報酬窗口的 `start`（2026-08-18→2026-09-15）。
- **影響**：照 transfer 的原件連結去驗會撲空；而同資料夾同一個日期是另一個東西，下一個人很容易把「券商報告日」和「20日窗口起點」對錯帳。這是 provenance 斷點，不是數字錯。
- **最小修正**：該句改引課堂主稿 #8 為日期出處，或把 `external_target_date` 補進 bridge json 的 `8210`（後者要 Code 動 production 檔，本輪不做）。

## 3. 我自己先驗過、結果是「沒問題」的疑點（留檔，避免下一輪重查）

- **世芯 20 日報酬 −9.69%（transfer `:71`）**：一度懷疑是撞號——`r18-unmodeled-directions-20260918.md:121` 有一個 `Aug_YoY_pct=9.69`，但那是波若威的八月營收年增率（正值）。實際出處在課堂主稿：「同一段二十日窗口（八月十八日到九月十五日凍結）：巨有＋66.89%、創意＋9.03%、世芯−9.69%」。**數字正確，撤回懷疑。**
- **技嘉 39.14–40.00% 與 15.70 倍**：對上 `original-candidate-bridge-20260918.json` 的 `2376.external_targets`（487→39.142857%／15.603973 倍；490→40.0%／15.700096 倍）。正確。
- **勤誠 29.39%／41.13%**：對上同檔 `conditional_h2_sensitivity`（1.25×→1,142.52／29.39%；1.5×→1,246.21／41.13%）。正確。
- **台積電 2,778.28／+16.73%**：對上 `r18-unmodeled-directions-20260918.md:42` 表列與 `:242` 倍數格（25x→2,778（+16.7%））。正確。
- **U46 gate 本身有沒有牙**：有。三個 conjunct 都是 fail-closed，`podcastConsumptionValid` 在 receipt 不存在時是 `Boolean(null && …)` → false，不是靜默放行。

## 4. 沒做的事（明講邊界）

- 沒廣搜新行情、沒重算任何價格、沒碰 FinMind。
- 沒審全節目稿、沒看 EP56 現行稿與圖卡。
- 沒驗課後頁與 VM／Artifact 的線上一致性（驗收紀錄宣稱 R51 七路逐 byte 相符，我引用但未複驗）。
- 沒改任何檔案，包含我建議要改的 transfer 五處與 U46 拆列——那些要 Code lane 依既有流程動，並且動之前先凍結 sha（§1.5）。
