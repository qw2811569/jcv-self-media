# EP48 事件回顧圖卡：圖卡語氣與字級 R3 交叉複核

## 複核範圍

- 系列：`weekly_event_review`
- 目錄：`ep48/上週大小事開獎/`
- HTML SHA-256：`eff5e1b31aa4602c195a17d4bc5d99f3652af9aa22c9c60df034c79fc1d1e185`
- PNG SHA-256：
  - cover：`7bfc089a39eb1e61340d80df567b22a0ede9b5442f2a7cae0b8aa2462d60b6c1`
  - review-1：`ea397f18e92fcd073cf3f03174ef531c19bc6bbadcf5771e0289e415d88e483f`
  - review-2：`d3279d506b4d79a7bb0573708c673e0f24fded2534675ce886c8b71ab9a3f408`
  - review-3：`a6b153ed1f10b63dedff7a61859f801857ac0173d7b5bef8078a7d8996c1ad43`
  - review-4：`f4ffb0a0cd922d0c9120550cbbe15eeba61803f48ed386b51260b649aedc3350`

## 使用者裁定

圖卡與 Podcast 是不同載體。Podcast 口語用「我」表達很自然；圖卡已經是創作者自己的版位，不應再用「我現在怎麼看／我看需求」替觀點掛招牌。圖卡應直接給判斷，且各列正文字級一致。

## Codex 初審（2026-08-24T11:03:54+08:00）

### 語氣與結構

- 公開標籤統一為「目前判斷」，四張內頁的判斷句皆不以「我／我們」開頭。
- 判斷句不是只有「偏多／偏空／中性偏保守」等裸評級，而是寫出觀察到的價格或盤面落差，並保留下一個驗證條件。
- Podcast 的口語第一人稱規則未修改；本次變更只作用於 `weekly_event_review` 圖卡。

### 字級與版面

- 四張內頁共 13 列 `.detail-text`，1080 與 240 viewport 的 computed style 全為 `28px / 35.84px / 900`。
- 13 個 `.detail-label` 全為 `15px / normal / 400`；「目前判斷」僅以左側橘線區隔，沒有額外放大。
- 兩種 viewport 均無水平或垂直 overflow；最緊的一列距框底仍有 `11.453px`。
- Codex 實看 1080 成品與 240 縮圖，初判 PASS。

### 請 Claude 優先推翻的點

1. 這些判斷句是否只是拿掉「我」卻仍像機器摘要，沒有真正提供主觀判讀？
2. 「Podcast 可用我、圖卡不重複自稱」的邊界，是否被 validator 錯誤擴大到其他內容？
3. 是否還有被 selector specificity、dense/hero class 或窄版換行掩蓋的字級跳動／overflow？
4. 是否仍有博弈式的「開獎、命中、失準、勝率、對答案」語意殘留在公開圖卡？

Claude 必須以這一組 SHA 對應的當前檔案為主體，提出可定位證據並給 `PASS` 或 `BLOCK`。若 `BLOCK`，需列出最小修正；不得修改 production 檔案。

---

## Claude 獨立複核（2026-08-24T11:11:10+08:00）

### 1. 實際檢查的 SHA／檔案

repo：`docs/self-media`（nested repo）HEAD `e97e1e3`，weekly_event_review 這批全部仍在 working tree、未 commit。

自行重算並逐檔比對 Codex 宣告的 SHA-256，**六個全數吻合**：

| 檔案 | SHA-256 | 與 brief 一致 |
|---|---|---|
| `EP48-上週大小事開獎.html` | `eff5e1b3…1e185` | ✅ |
| `-01-cover.png` | `7bfc089a…b6c1` | ✅ |
| `-02-review-1.png` | `ea397f18…e483f` | ✅ |
| `-03-review-2.png` | `d3279d50…3f408` | ✅ |
| `-04-review-3.png` | `a6b153ed…1ad43` | ✅ |
| `-05-review-4-close.png` | `f4ffb0a0…edd350` | ✅ |

另驗 HTML 內嵌的 content binding 全部對得上磁碟現況（不是宣告了事）：

- `<meta name="editorial-sha256">` = `226766ce…faf85` == `shasum -a 256 editorial.json`
- `<meta name="calendar-sha256">` = `2c3efbb8…3afad` == `calendar.json`，且 == `editorial.json` 的 `calendar_sha256`
- `<meta name="calendar-feed-sha256">` = `3aec081e…cc12c` == `calendar-feed.json`

一併讀過：`editorial.json`、五張 PNG（實際開圖看，非只 grep）、`tools/lib/weekly-taiwan-watch.mjs`、`weekly-taiwan-watch-render.mjs`、`weekly-taiwan-watch.test.mjs`、`weekly-taiwan-watch-visual-lock.mjs`、`card-format-system.md` §4.2、以及對照組 `ep48/每週台股大小事/`。

### 2. 獨立量測證據（不採信 Codex 的數字，重跑）

用 repo 內的 playwright 直接開成品 HTML 量 computed style，viewport 取 **240 / 390 / 1080 / 1600** 四種（script 在 `/tmp/ep48-claude-review/`，未寫進 repo）：

- 四張內頁共 **13 列** `.detail-text`，每一列每一個 viewport 都是 `font-size:28px` / `line-height:35.84px` / `font-weight:900` / `font-family:"Noto Serif TC"`。**零例外**。
- 13 列 `.detail-label` 全為 `15px` / `font-weight:400`。含 `.detail.stance` 的四列在內，沒有任何一列被放大。
- 五張卡 `getBoundingClientRect()` 全為 `1080×1080`，`scrollWidth-clientWidth = 0`、`scrollHeight-clientHeight = 0`；每張 `.detail-grid` 底到 `.foot` 頂仍有 `16px`，最後一列 detail 距 grid 底 `0～0.016px`（貼齊但未裁切）。
- 補一句對 Codex 方法的校正：`.card{width:1080px}` 是固定寬且全檔**沒有任何 `@media`**，所以「240 viewport」量到的與 1080 必然相同——那不是一個能證偽窄版換行的實驗，只是同一份 layout 量兩次。真正的窄版風險是 IG feed 縮圖的可讀性，不是 reflow。我補測 390/1600 也一樣，結論不變，但這條 evidence 的強度要照實記。

### 3. 逐項回答四個挑戰

#### 挑戰 3（先答版面）：selector specificity / dense / hero 有沒有藏字級跳動？ → **沒有，且路徑是封死的**

- `html[data-series="weekly-event-review"] .event-card .detail-text{font-size:28px}`（HTML:61）specificity = **(0,3,1)**；`.event-card.dense .detail-text{font-size:22px}`（HTML:44）= **(0,3,0)**。前者勝，四張卡都掛 `dense`，所以 22px 這條在本系列已是死規則，量測結果 28px 與推導一致。
- `.detail.hero .detail-text{font-size:42px}`（HTML:63）同為 (0,3,0)，**也輸給那條 28px**。這本來是個 specificity 地雷（未來 hero 會被靜默壓成 28px），但 `weekly-taiwan-watch.mjs:626` 對 `scopeId === 'weekly_event_review'` 硬擋 `detail.hero === true`（另有 `:604` 限制最多一列 hero），本檔 `grep 'class="detail hero'` = 0 命中。地雷存在但不可達。
- 對照組確認沒有跨系列回火：`每週台股大小事`（`data-series="weekly-taiwan-watch"`）不吃這條 attribute 選擇器；它的 editorial label 是 `事前立場／現在立場`，`class="detail stance"` 命中數 = 0，所以 renderer 這次拿掉的 `.detail.stance .detail-text{34px}` 對它是死規則，重 render 不會掉字級。（副作用一則：`ep48/每週台股大小事/EP48-每週台股大小事.html` 磁碟版仍留著現行 renderer 已不輸出的 `:62 :63` 兩條，即該產出物**已無法從現行 renderer byte-equivalent 重生**；不影響本次卡面，但屬鐵律 16 的 tracked-artifact drift，建議一併重 render。）

#### 挑戰 4：博弈語意有沒有殘留？ → **沒有**

`EP48-上週大小事開獎.html` 全文 grep `開獎|命中|失準|勝率|對答案|我現在|我看|我們|猜對|押對|賭`：**零命中**；連單字 `我` 都是零命中。五張 PNG 逐張開圖看過，卡面文案沒有分數、沒有分母、沒有輸贏措辭。legacy slug `上週大小事開獎` 只出現在資料夾名與檔名，這正是 `card-format-system.md` §4.2 最後一條明文允許的 EP48 相容例外（「不得出現在公開 HTML／PNG 文案」——文案確實乾淨）。

#### 挑戰 2：第一人稱禁令有沒有外溢？ → **沒有外溢，但這條 gate 的牙比規則窄**

- 程式面：整段檢查包在 `weekly-taiwan-watch.mjs:622 if (profile.scopeId === 'weekly_event_review')` 內，且只讀 `slot.details[stanceIndex].text`。`weekly-taiwan-watch.test.mjs:717` 那支「去自稱規則不外溢到其他 scope」用 `details[0].text = '我會先看公開時間表。'` 斷言 `doesNotThrow`，是有效反證。
- Podcast 面：`tools/lib/` 這條線完全沒有引用 `voice-profile-奎叔.md`；`voice-05-contract.mjs:43` 反而還保有 `first_person_self_strategy` 這個**要求**第一人稱 marker 的 disposition，兩套規則方向相反且互不相干。`card-format-system.md:169` 也把 carve-out 寫成明文。→ 挑戰 2 不成立。
- 但要記一筆（不擋這次交付）：`card-format-system.md:169` 管的是「正文不重複印『我現在怎麼看／我看』」，程式只擋 `stanceText.startsWith('我')`。`「這裡我看需求還在」`（不以我開頭）或把 `我現在怎麼看` 寫進非 stance 那幾列，兩種都能過。同理 `EVENT_REVIEW_BARE_RATING = /^(?:偏多|偏空|中性|偏保守|中性偏保守)[。；]?$/u` 是整串錨定，`「整體偏多。」` 直接穿過。目前文案沒踩，但 gate 擋的是規則的子集。

#### 挑戰 1：是不是只拿掉「我」、仍像機器摘要？ → **判斷是真的，但四張的濃度不平均，且有可定位的重複佔版**

先給結論：四列 `目前判斷` 都不是裸評級，都寫了觀察到的落差，review-1／2／4 還各自帶了驗證條件，**通過使用者裁定的門檻**。但下面兩點是實打實的減分，Codex 初審沒提：

1. **review-3 的 stance 有一半是把 watch 換句話說。** `html:184` watch =「隔天大型股與中小型股分開走」，`html:190` stance =「只看到短線反應，隔天大小型股就分開走」。後半句是同一件事換字，`盤面反應` 那列（`html:186`）又已經把 `+0.48%／+1.34%／+0.65%／−0.69%` 攤開。這張真正的主觀觀點其實落在下一列 `下一個條件`（「就不急著把降息當主線」），掛的卻不是 `目前判斷` 的標。是四張裡最弱的一列。
2. **同卡數字重印，吃掉有限版位。** review-2：`html:148` fact 與 `html:156` `財報數字` 都印「下一季營收指引中值 43 億美元」，該列新增資訊只剩「資料中心需求年增逾一倍」。review-4 更明顯：`html:210` fact、`html:213` watch 都印「979.4 億美元、年增 61.9%」，`html:210` 與 `html:215` `事件重點` 都印「創歷年單月新高／連 18 個月正成長」——`事件重點` 這一列**新增資訊為零**。開圖確認肉眼可見（review-4 卡上同一組數字出現兩次、同一句「創新高＋連 18 個月」出現兩次）。
   成因在 gate：`assertNotMachineFact`（`weekly-taiwan-watch.mjs:463`）只在 detail **整串包含** machine fact 時才 throw，換句話重講一律放行；`assertDetailAddsJudgment`（`:188`）同樣只擋整串包含 watch。所以「換字重貼」是設計上就穿得過去的。

### 4. 另外抓到的（Codex 初審未列）

- **`目前判斷` 那列整條往右位移 7px，欄位不對齊。** `.detail.stance{border-left:8px}`（HTML:62）＋ `box-sizing:border-box`，橘線吃掉 content box。實測（1200 viewport，相對卡左緣）：一般列 `labelX=81.00 / textX=249.00 / contentW=950`，stance 列 `labelX=88.00 / textX=256.00 / contentW=943`，四張全中。字級是統一了，但那一列的 label 與正文左緣比其他列多縮 7px，PNG 上看得出來。最小修正：`.detail.stance{border-left:8px solid var(--orange);padding-left:8px}`（`.detail` 原 padding-left 為 `16px`／dense `16px`，扣 8 補回總內縮）。
- **28px 這條不變式的 gate 是「列舉繞過寫法」型，不是量測型。** 目前的牙只有 `weekly-taiwan-watch.test.mjs:685-686`：`doesNotMatch(/\.detail\.stance \.(?:detail-label|detail-text)\{/)` ＋ `match(/…\.detail-text\{font-size:28px;line-height:1\.28\}/)`。換個拼法就過：`.detail.stance>.detail-text{font-size:34px}`、`.stance .detail-text{…}`、`html[data-series="weekly-event-review"] .stance .detail-text{…}` 三種都不匹配那條 `doesNotMatch`，也不影響那條 `match`，而 specificity 都壓得過 28px。同時 `weekly-taiwan-watch-visual-lock.mjs` 的 `LOCKED_RULES` **完全沒有 `.detail-text`／`.detail-label` 條目**（只鎖到 `.cover-card h1 / .date / .event-card h1 / .fact / .watch / .series-tag / .time / .top / .foot`）。建議把牙換成量測型：playwright 已是 dependency，直接斷言「同一張卡所有 `.detail-text` 的 computed `font-size` 與 `line-height` 集合 size === 1」，並加一支 mutation（手動插回 `.detail.stance>.detail-text{font-size:34px}` 要變紅）才算 tooth。
- **§4.2「每頁順序…→ 目前判斷 → 下一個公開檢查點」與程式不一致。** review-2、review-4 沒有 `下一個…` 那一列；`weekly-taiwan-watch.mjs:644-647` 刻意允許用 stance 句內的 `EVENT_REVIEW_CHECKPOINT_CUE`（`先等|先看|下週|下一期|再看|等到`）替代。實際上 review-2 靠「先看」、review-4 靠「下一期」過關。文件讀起來像四段固定，程式是三段＋句內線索。兩者擇一對齊，別讓下一個 agent 照文件做卻被 code 放行成另一種版型。
- 資料誠實抽查（沒有進外部查證，只做內部一致性）：review-1 footer `加權報酬指數 −1.26%` 與正文 `−10.79%`、`少 9.53 個百分點` 三者自洽（−10.79 − (−1.26) = −9.53）。四張的 `.fact` 與 `calendar.json` 的 `events[].fact` 逐字相同。`日期(星期)` 全部帶完整西元年與星期，符合資料誠實鐵律第 1 條。`node --test tools/lib/weekly-taiwan-watch.test.mjs tools/lib/weekly-taiwan-watch-visual-lock.test.mjs` → **35 pass / 0 fail**。

### 5. 判定

**PASS**（同意 Codex 結論，但依據不同：我是自行量測後同意，不是接受初判）。

使用者這次的兩條裁定都達成且已用可重跑的證據驗過：
1. 圖卡不再替觀點掛自稱招牌 —— 全檔零個「我」，標籤統一 `目前判斷`，四列都直接陳述判斷。
2. 同一組事件詳情列字級一致 —— 13 列全 `28px / 35.84px / 900`，`目前判斷` 沒有被放大，四個 viewport 均無 overflow 或裁切。

**沒有 BLOCK 級缺陷。** 以下六項為非阻擋，依「建議在發布前處理」排序：

1. `.detail.stance` 的 7px 欄位位移（一行 CSS，見上；肉眼可見，最划算）。
2. review-4 `事件重點` 那列零新增資訊、review-2 `財報數字` 重印 43 億美元 —— 改寫成該列獨有的資訊。
3. review-3 `目前判斷` 後半句與 watch 重複；建議把「不急著把降息當主線」這個真觀點移進 `目前判斷`。
4. 28px 不變式改用量測型 gate ＋ mutation 驗紅，取代目前的字串黑名單。
5. 第一人稱／裸評級兩條 regex 的覆蓋面補到與 `card-format-system.md:169` 等寬（非 `startsWith`、非整串錨定）。
6. §4.2 第四段「下一個公開檢查點」與程式的 inline-cue 放行擇一對齊；順手重 render `ep48/每週台股大小事/` 讓它與現行 renderer byte-equivalent。

本次只讀，未修改任何 production 檔案，未 commit／push／publish／deploy；唯一寫入為本檔尾端這一節。

---

## Codex 採納 Claude 補盲後的 R4（2026-08-24T11:20:00+08:00）

Claude R3 雖判 PASS，Codex 仍採納可在發布前消除的問題；R3 SHA 自此只代表歷史 subject，不再當 current 發布證據。

### 已修

1. 判斷列改用 inset `box-shadow` 畫橘線，不再用 8px border 吃掉 content box；label 與正文左緣回到和一般列完全一致。
2. ADI 卡刪掉重印的 43 億美元，改交付「資料中心需求年增逾一倍」這條獨有需求線索。
3. Fed 卡把「通膨沒續降前，不急著把降息當主線」移進「目前判斷」；下一列只留公開檢查動作。
4. 外銷訂單卡把零新增資訊的「事件重點」換成隔日加權／櫃買反應，watch 不再重印數字或提前講「買盤不全面」。
5. validator 現在擋事件卡任一公開欄位的「我／我們」，並補擋「整體偏多」這類裝飾後的裸評級；作用域仍只在 `weekly_event_review`。
6. renderer 新增 Playwright computed-style gate：每張事件內頁所有 detail text 必須 `28px / 35.84px / 900`，label 必須 `15px / 400`；mutation 將單列改為 34px 會變紅。

### R4 current subject

- HTML：`75254eb62bf7d271d7914c54a2c2203d35f0830e438023cc77e8bbc18b8153ec`
- cover：`7bfc089a39eb1e61340d80df567b22a0ede9b5442f2a7cae0b8aa2462d60b6c1`
- review-1：`63f15997914eb5f6214f50c2558090d3a12d5e389950fc6748e7ef9270df1994`
- review-2：`b5b29f35b308093c7372e21128647f8b0f12d0f1580d06a46c9defacd2074a91`
- review-3：`50bcf96fd827c8b9897e792d384df24726c939bbc3aa3de5f8ddb0402970772e`
- review-4：`31ec0874a2f31aef8a8803c05ebf188d4680e25ee4835fbf124f229b5f223bce`

Codex 重新 render、逐張實看，36 個 weekly／visual-lock tests 與 9 個 source-alignment tests 全過。R4 尚待 Claude 針對 current SHA 的 targeted recheck；在那之前狀態仍是 pending。

---

## Claude R4 targeted recheck（2026-08-24T11:28:41+08:00）

**判定：BLOCK。** R4 修對了版面與 gate 那一半（項 1／5-typography／6 全部獨立驗過為真），但編輯面那三項（項 2／3／4）是「把重印挪走、換成別的零資訊或無憑據句子」，其中一句在公開卡上講了來源沒有的事。以下不採信 R4 任何自述，全部以 current SHA 為 subject 重算。

### 1. current SHA 重算（六檔逐檔比對 R4 宣告）

`shasum -a 256` on `ep48/上週大小事開獎/`：

| 檔案 | current SHA-256 | 與 R4 宣告一致 |
|---|---|---|
| `EP48-上週大小事開獎.html` | `75254eb62bf7d271d7914c54a2c2203d35f0830e438023cc77e8bbc18b8153ec` | ✅ |
| `-01-cover.png` | `7bfc089a39eb1e61340d80df567b22a0ede9b5442f2a7cae0b8aa2462d60b6c1` | ✅ |
| `-02-review-1.png` | `63f15997914eb5f6214f50c2558090d3a12d5e389950fc6748e7ef9270df1994` | ✅ |
| `-03-review-2.png` | `b5b29f35b308093c7372e21128647f8b0f12d0f1580d06a46c9defacd2074a91` | ✅ |
| `-04-review-3.png` | `50bcf96fd827c8b9897e792d384df24726c939bbc3aa3de5f8ddb0402970772e` | ✅ |
| `-05-review-4-close.png` | `31ec0874a2f31aef8a8803c05ebf188d4680e25ee4835fbf124f229b5f223bce` | ✅ |

Content binding 重算全對：`<meta editorial-sha256>` = `9b5c87ca…09cc3` == `shasum editorial.json`；`calendar-sha256` = `2c3efbb8…3afad` == `calendar.json` 且 == `editorial.json.calendar_sha256`；`calendar-feed-sha256` = `3aec081e…cc12c` == `calendar-feed.json`。

**額外驗一條 R4 沒宣稱的（鐵律 16 byte-equivalence）**：把 `podcast/tools` 複製到 `/tmp` 乾淨 root（`podcast/data` symlink、`--series-dir` 指回 repo、`--out-dir` 指 `/tmp`），重跑 `render-weekly-taiwan-watch.mjs --episode ep48 --stage review`，產出 **六個 SHA 全部逐字重現**。這批 current artifact 可從現行 renderer 重生，不是手改過的孤兒。

### 2. 必驗五項的獨立結論

#### ① stance labelX/textX 對齊 → **PASS，且有牙**

Playwright 量 computed geometry（viewport 1200／1600 各一輪，相對卡左緣）：

- 13 列 `.detail-text` 全部 `labelX=81.000 / textX=249.000 / textW=750.000`；**含四列 `.detail.stance` 在內，與一般列零差異**（R3 量到的 `labelX=88 / textX=256 / contentW=943` 已消失）。
- 橘線仍在：stance 列 computed `box-shadow: rgb(240, 80, 28) 8px 0px 0px 0px inset`，`border-left-width` 回到與一般列相同的 `1px`，`padding-left:16px`。橘帶落在 65–73px、正文從 81px 起，不重疊。五張 PNG 開圖確認肉眼可見。
- 牙的位置與 R3 的建議不同但成立：`weekly-taiwan-watch-visual-lock.mjs:53-55` 已把 `html[data-series="weekly-event-review"] .detail.stance` 的 `box-shadow` 納入 `LOCKED_RULES` exact equality。**Mutation B**：在 sandbox renderer 把該行換回 R3 的 `border-left:8px solid var(--orange)` → `weeklyTaiwanWatchVisualLockErrors` 變紅（`visual LOCK … box-shadow 必須 inset 8px 0 0 var(--orange)，目前 缺少`）。current HTML 跑同一支 = GREEN。
- 但要照實記一條 methodology 限制：**mutation B 下 `render-weekly-taiwan-watch.mjs` 本身照樣 RENDERED 成功**（visual-lock 只掛在 `npm test` 的 `podcast/tools/lib/*.test.mjs`，不在 render 路徑）。CI 有跑 `npm test`，所以 gate 是 wired 的；但 render 當下不會擋。

#### ② review-2／3／4 的重印與掛錯列 → **兩項真的修掉，第三項把缺陷換了個位置，另新增一句無憑據的話**

- **review-2 PASS**：`html:149` fact 的 `43 億美元` 不再出現在任何 detail；`html:156` 改為「資料中心需求年增逾一倍，這是財測之外要續追的訊號。」有出處（`ep48/research.md:96`「資料中心年增超過一倍」）。R3 的重印點消失。
- **review-3 的「真正觀點掛錯列」PASS**：「不急著把降息當主線」已移進 `html:190` 的 `目前判斷`；stance 不再把 watch 換句話說。
- **review-3 新增了一句來源沒有的話 → BLOCK**。`html:194`「先看下一份通膨數據，**確認降溫能不能延續**。」「延續」預設「降溫正在發生」。同一張卡自己的 fact（`html:179`）寫的是「通膨若不下降，緊縮可能有必要」，h1 寫「紀要偏鷹」；`ep48/draft.md:82-90` 更明確：9:3 三張反對票都要**升息一碼**、點陣圖 2026 中位數 3.8 有九人畫升息、「資金成本往下的那個假設，現在沒有被證實，也還沒被證偽」。全 repo 沒有任何一處聲稱通膨正在降溫。這是 R4 新寫的句子（R3 版此列是「就不急著把降息當主線」），**在公開卡上把未證實的前提當既成事實，且與同卡 fact 自相矛盾**。
- **review-4 的「零新增資訊列」沒有消失，只是從 detail 搬到了版面上最大的那個框 → BLOCK**。R4 拿掉 watch 裡的 `979.4 億美元／61.9%` 之後，`html:211` watch =「訂單創高後，隔天大型股與中小型股走兩邊。」而 `html:207` h1 =「訂單創高，隔天大小型股走兩邊」。**兩句是同一句**，watch 只把「大小型股」展開成「大型股與中小型股」再加一個「後」字。深色收尾卡上那個橘邊主判讀框因此新增資訊為零，開圖肉眼可見。
  成因是結構性的：validator 只把 watch 拿去比 `event.title`／`event.fact`（`weekly-taiwan-watch.mjs:574-582`）與 detail（`:188`），**從不比 `slot.headline`**。Mutation 證明：把 `slots[3].watch` 設成 `slots[3].headline + '。'` → `buildWeeklyTaiwanWatch` **PASS（未被擋）**；把它設成 current 這句 → 一樣 PASS。
  這是「同一 semantic class 連續兩次穿過修法」：R3 抓到 review-4 的零資訊列，R4 修完，同一 class 立刻在同卡另一個欄位復發。依鐵律 16，這裡要停下重審模型（誰該講什麼），不是再補一條窄 regex。

#### ③ 公開 HTML 的第一人稱與博弈詞 → **artifact PASS；R4 對 gate 覆蓋面的宣稱不成立**

- artifact：`EP48-上週大小事開獎.html` 全檔（含 style／meta）grep `我｜我們｜開獎｜命中｜失準｜勝率｜對答案｜猜對｜押對｜賭｜全中｜幾勝幾敗` = **零命中**；剝掉標籤後的可見文案也是零。legacy slug `上週大小事開獎` 只在資料夾名與檔名，符合 `card-format-system.md` §4.2 末條的 EP48 相容例外。
- Podcast 第一人稱規則未被動：§4.2 明文寫「Podcast 口播仍依 `voice-profile-奎叔.md` 自然使用『我』承擔判斷」；validator 整段包在 `weekly-taiwan-watch.mjs:623 profile.scopeId === 'weekly_event_review'` 內；`weekly-taiwan-watch.test.mjs:717` 的不外溢反證仍在且綠。
- **但 R4 已修項 5 寫的「validator 現在擋事件卡任一公開欄位的『我／我們』」是 overclaim。** `:638` 的檢查清單只有 `box_label`／`headline`／`watch`／`details[].label`／`details[].text`。Mutation 逐欄實測：

  | 塞入「我／我們」的欄位 | 結果 |
  |---|---|
  | stance text（開頭／句中）、非 stance 的 detail text、`watch`、`headline` | THROW ✅ |
  | `slots[].footer_note` | **PASS（未被擋）** |
  | `cover.question` | **PASS（未被擋）** |
  | `cover.scope` | **PASS（未被擋）** |

  這三個欄位都是印在卡上的公開文案（footer_note 就是 review-1 卡底那句「大盤口徑：加權報酬指數 −1.26%」、cover.question 就是封面橘框那段）。裸評級那條 R4 確實補寬了（`整體偏多。`／`短線，偏空。` 都被擋，R3 指出的破口關掉了）。

#### ④ computed-style runtime gate → **PASS，是量測型，不是字串黑名單**

- 讀的是真 DOM：`render-weekly-taiwan-watch.mjs:113-129` 在截圖**前**對每張非封面卡跑 `locator.evaluate` + `getComputedStyle`，取 `.detail-text`／`.detail-label` 的 `fontSize/lineHeight/fontWeight`，交給 `weekly-taiwan-watch-render.mjs:14` 的 `assertEventReviewDetailTypography` 逐列 exact equality（`28px / 35.84px / 900`、`15px / 400`），並在 `:17` 擋量測筆數為 0 或 text/label 數不等的空量測。
- **Mutation A（用 R3 點名的繞過拼法）**：在 sandbox renderer 插 `html[data-series="weekly-event-review"] .detail.stance>.detail-text{font-size:34px}` → `RENDER FAIL: card 2 detail 3 fontSize 必須 28px，目前 34px`。這正是 R3 指出「舊的 `doesNotMatch` 字串黑名單抓不到」的那一種寫法，現在會紅，而且錯誤訊息定位到卡號與列號。
- 兩層互補：LOCKED_RULES 抓「既有規則被改值」，computed gate 抓「另開新選擇器壓過去」。

#### ⑤ 1080 PNG overflow／裁切 → **PASS，且不再拿 240 viewport 當 reflow 證據**

- 五張 PNG 實測皆 `1080×1080`。DOM 量測：五張卡 `getBoundingClientRect` 全 `1080×1080`，`scrollWidth-clientWidth = 0`、`scrollHeight-clientHeight = 0`；每張 `.detail-grid` 底到 `.foot` 頂固定 `16px`；最緊一列（review-1 `一週反應`）正文底距列框底仍有 `11.453px`。
- 我量的是 **1200（＝ render 實際用的 viewport）與 1600**，不量 240。理由照 R3 已記過：`.card{width:1080px}` 固定寬、全檔 `@media` 命中數 = **0**，240 與 1080 必然同一份 layout，那不是能證偽窄版換行的實驗。1200／1600 兩輪數字逐格相同，佐證這一點。
- `node --test podcast/tools/lib/weekly-taiwan-watch.test.mjs podcast/tools/lib/weekly-taiwan-watch-visual-lock.test.mjs` → **36 pass / 0 fail**（與 R4 宣稱的 36 一致）。render 路徑上的 humanizer gate 輸出 `PASS：0 項`。

### 3. BLOCK 與最小修正

**B1（必修·公開卡講了來源沒有的事）** `editorial.json` slots[2].details[2].text：
`先看下一份通膨數據，確認降溫能不能延續。` → `先看下一份通膨數據，確認通膨有沒有往下。`
理由：不得預設「降溫」正在發生。任何保留「延續／續降」語意的改法都要先拿出證明本窗通膨正在下降的官方數據，否則就用中性寫法。順帶建議把同卡 stance 的「通膨沒**續**降前」一併改成「通膨沒下來之前」，同一個預設在該句也有，只是較輕。

**B2（必修·主判讀框零新增資訊）** `editorial.json` slots[3]：`watch` 與 `headline` 目前是同一句，兩者必須擇一改寫，讓 watch 帶 h1 沒有的東西。可用素材在 `ep48/draft.md:100`：「外銷訂單創新高的同一個禮拜，台股跌了 1.28%，櫃買跌 3.41%」——這是**事件窗那一週**的口徑，與 `盤面反應` 那列的隔日 `+0.65%／−0.69%` 不同窗、不重疊。採用前必須拿 `calendar.json` 已登記的 `twse-market-20260821`／`tpex-market-20260821`／`finmind-index-*` 重算這兩個數字並補進 evidence；驗不出來就改走另一條：h1 改寫成低基期那個衝突（fact 已有「年增基期是 2025-07」，`draft.md:98` 有完整論述），watch 維持講盤面反應。**不要新增未經重算的數字上卡。**

**B3（必修·R4 記錄與 gate 覆蓋面不符）** 二選一，我建議兩件都做：
1. 把 `weekly-taiwan-watch.mjs:638` 的 `selfReferentialCopy` 清單補上 `slot.footer_note`，並在 `weekly_event_review` scope 內另加一輪 cover 檢查（`cover.kicker`／`headline`／`question`／`scope`／`footer_left`／`footer_right`），各補一支 mutation 測試；
2. 在 R4 那節把「任一公開欄位」改成實際覆蓋的五個欄位。
只改（2）不改（1）也可以收，但那等於明文承認 §4.2 的規則寬於 gate；只改（1）不改（2）則 R4 的紀錄仍是錯的。

### 4. 非阻擋（不必在這輪修，但記進帳）

1. **h1 ↔ watch 沒有任何重複性 gate**（`:574-582` 只比 calendar 的 title／fact）。B2 修的是這一份文案，破口本身還在。建議把 `assertDetailAddsJudgment` 同型的檢查擴到 `headline ↔ watch`，並配一支「watch 逐字等於 headline」的 mutation。
2. **`weekly-taiwan-watch.mjs:463 assertNotMachineFact` 與 `:188 assertDetailAddsJudgment` 仍是「整串包含」型**，換句話重貼一律放行。這是 R3 就記過、R4 未動的設計性破口，也是 B2 那類缺陷會反覆出現的根。
3. **review-1 同卡「後兩天跌」講了三次**（`html:114` h1、`html:118` watch、`html:130` stance 首句「後兩天繼續跌」），該卡真正的判斷只有「賣壓比除息更值得注意」半句。同一 class，程度較輕。
4. **review-3 `盤面反應` 與 review-4 `盤面反應` 的 label 相同、且 `2026-08-21(Fri) 加權 +0.65%、櫃買 −0.69%` 這組數字在兩張卡各印一次**。跨卡 detail dedup（`:660-663`）是逐字比對，字串不同所以放行。翻卡時會讀到同一組數字兩次。
5. **`.detail.hero` specificity 地雷仍在**（`html:63` (0,3,0) 輸給 `html:61` 的 28px 那條），目前靠 `:626` 硬擋 `hero===true` 而不可達，維持 R3 的記錄。
6. **`html:57` `.event-card[data-role="forward-4-close"] .detail{grid-template-columns:180px 1fr}` 在本系列是死規則**（本系列 role 是 `review-4-close`），量測到的 `textX` 四張全是 249 可證。無害，但下一個改版型的人容易誤以為它生效。
7. R3 記的 `ep48/每週台股大小事/` tracked-artifact drift 這輪沒複驗（不在本次 subject）。

### 5. 收束

R4 的**機制面**（版面對齊、量測型 typography gate、裸評級補寬、去自稱在事件卡主欄位）我獨立驗過，是真的，且 mutation 兩側都紅得起來。**編輯面**沒過：一句無憑據的「降溫」上了公開卡，一個零資訊的重複句佔住了收尾卡最大的版位，而這兩處都是 R4 這輪新寫進去的。判 **BLOCK**，修 B1／B2／B3 後重 render，新的六個 SHA 再送一輪。

本次只讀，未修改任何 production 檔案，未 commit／push／publish／deploy；sandbox 與 mutation 全在 `/tmp/ep48-r4-recheck/`，唯一寫入為本檔尾端這一節。

---

## Codex 依 R4 BLOCK 修正的 R5（2026-08-24T11:36:15+08:00）

R4 BLOCK 全數採納，並多收一處同類重複：

1. Fed stance 改成「通膨沒下來之前」，檢查點改成「確認通膨有沒有往下」，不再預設降溫已發生。
2. 外銷訂單 headline 改為「訂單創高，別把 61.9% 外推」，watch 只交付隔日大型股／中小型股分歧；兩者不再換字重複。未新增任何未重算報酬數字。
3. 事件卡去自稱 gate 補上 `slot.footer_note`、`slot.chapter` 與 cover 的 kicker/headline/question/scope/box/footer；footer 與 cover 各有 mutation test。
4. 新增 headline ↔ watch exact／contain gate 與 mutation，避免同句直接搬到最大框。
5. 奇鋐 stance 刪掉第三次「後兩天跌」，改為直接判斷「除息不是主因，後續賣壓才值得注意」。

36 個 weekly／visual-lock tests 全過；review render 的 Playwright computed-style 與 overflow gate 全過。Codex 逐張實看，外銷訂單 h1 已為單行，沒有「外／推」孤字拆行。

### R5 current subject

- HTML：`a10c34ae714da7c13a23a23a051a9a8abae0d53b3ffa2c8a8a670de3302a5419`
- cover：`7bfc089a39eb1e61340d80df567b22a0ede9b5442f2a7cae0b8aa2462d60b6c1`
- review-1：`2f8e0157bd0bab5ad001e455a6a96e119fdbcee42cce785163052a278e81ade5`
- review-2：`b5b29f35b308093c7372e21128647f8b0f12d0f1580d06a46c9defacd2074a91`
- review-3：`2459d09069b298619753a1bf9b6b6900c0891100fa63427487d0e82f86218748`
- review-4：`f319399e4897cd5c76cbdd1ebc079029db69ba372e4b49b54ce960ec5bb0bcd9`

R5 尚待 Claude 對 current SHA targeted recheck，狀態仍為 pending。

---

## Claude R5 blocker-only recheck（2026-08-24T11:43:31+08:00）

**判定：PASS。** B1／B2／B3 三個 R4 BLOCK 全部在 current artifact 上獨立驗證為已關閉，另加驗的兩項（headline=watch mutation、奇鋐 stance 第三次重講）也成立。不採信 R5 任何自述，六個 SHA 對應的 current HTML／PNG 是唯一 subject。

### 0. current SHA 逐檔比對（`shasum -a 256`，與 R5 宣告全對）

| 檔案 | current SHA-256 | 與 R5 宣告一致 |
|---|---|---|
| `EP48-上週大小事開獎.html` | `a10c34ae714da7c13a23a23a051a9a8abae0d53b3ffa2c8a8a670de3302a5419` | ✅ |
| `-01-cover.png` | `7bfc089a39eb1e61340d80df567b22a0ede9b5442f2a7cae0b8aa2462d60b6c1` | ✅（與 R4 同，未動） |
| `-02-review-1.png` | `2f8e0157bd0bab5ad001e455a6a96e119fdbcee42cce785163052a278e81ade5` | ✅ |
| `-03-review-2.png` | `b5b29f35b308093c7372e21128647f8b0f12d0f1580d06a46c9defacd2074a91` | ✅（與 R4 同，未動） |
| `-04-review-3.png` | `2459d09069b298619753a1bf9b6b6900c0891100fa63427487d0e82f86218748` | ✅ |
| `-05-review-4-close.png` | `f319399e4897cd5c76cbdd1ebc079029db69ba372e4b49b54ce960ec5bb0bcd9` | ✅ |

Content binding 重算全對：`<meta editorial-sha256>` = `d717655b…97f42` == `shasum editorial.json`；`calendar-sha256` = `2c3efbb8…3afad` == `calendar.json`；`calendar-feed-sha256` = `3aec081e…cc12c` == `calendar-feed.json`。

**byte-equivalence（鐵律 16，R5 未宣稱、我自己加驗）**：把 `podcast/tools` 複製到 `/tmp/ep48-r5/root`（`podcast/data`、`node_modules` symlink、`--series-dir` 指回 repo、`--out-dir` 指 `/tmp`），重跑 `render-weekly-taiwan-watch.mjs --episode ep48 --stage review` → **六個 SHA 全部逐字重現**。current artifact 可從現行 renderer 重生，不是手改過的孤兒。render 路徑上 humanizer gate 輸出 `PASS：0 項`。

### 1. B1 — Fed 卡的「降溫」前提 → **已關閉**

- 全 artifact grep `降溫｜續降` = **零命中**（`editorial.json` 與 HTML 皆是）。current 只剩兩處 `延續`，都不是本 BLOCK 的預設：`html:134`「下週看賣壓是否延續。」（賣壓已由同卡 fact 的後兩天跌證實）、`html:223`「下一期續強，才算行情延續。」（創高已由 fact 證實）。
- stance（`html:190`）＝「紀要只帶來短線反應；通膨沒下來之前，不急著把降息當主線。」— 判斷 + 條件。
- checkpoint（`html:194`）＝「先看下一份通膨數據，確認通膨有沒有往下。」— 指名下一個公開數據，中性問句形，不預設方向。
- 兩列功能各自成立：stance 是「現在怎麼站」，checkpoint 是「下一份什麼數據、看什麼」，不是換句話說。與同卡 fact（`html:179`「通膨若不下降，緊縮可能有必要」）與 h1「紀要偏鷹」方向一致，與 `draft.md:82-90`（9:3、三票主張升息一碼）不再衝突。

### 2. B2 — 外銷訂單卡零資訊重印 → **已關閉**，且基期論述有出處、h1 單行無孤字

- 四個欄位 current 值：h1（`html:207`）「訂單創高，別把 61.9% 外推」／watch（`html:211`）「隔天大型股與中小型股走兩邊。」／detail 盤面反應（`html:215`）「2026-08-21(Fri) 加權 +0.65%、櫃買 −0.69%」／detail 產業拆解（`html:219`）「資訊通信 +89.5%、電子產品 +71.7%、機械 +31.3%」／stance（`html:223`）「需求強，買盤卻不夠全面；下一期續強，才算行情延續。」
- h1 與 watch 不再是同一句：h1 是「怎麼讀這個數字」，watch 是「消息之後盤面怎麼走」，watch 帶 h1 沒有的東西。stance 另加「買盤不夠全面」與續強條件。無零資訊列。
- **「別把 61.9% 外推」有 draft/research 支撐**：`draft.md:100`「年增六成的基期是去年七月。基期低的時候，年增率會漂亮……你不能拿六成一去線性外推明年」；`research.md:98`「基期為去年七月」。同卡 fact 也已標「年增基期是 2025-07」。未新增任何未重算的報酬數字（B2 提的 −1.28%／−3.41% 沒有被搬上卡，正確）。
- **h1 沒有孤字拆行（實測，非目測）**：Playwright Range client rects，1200／1600 兩輪都是 `nLines=1`、單行寬 `853.7px` vs h1 版心 `930px`、`scrollWidth-clientWidth=0`。「外／推」不可能被拆到第二行。

### 3. B3 — footer_note 與 cover 公開欄位的去自稱覆蓋面 → **已關閉（gate 與紀錄兩邊都補）**

以 current `editorial.json` 為 base，逐欄注入「我／我們」跑 `buildWeeklyTaiwanWatch`（sandbox `/tmp/ep48-r5/mut*.mjs`，只讀 repo）：

| 注入欄位 | R4 當時 | current |
|---|---|---|
| `slots[].footer_note`（slot 0／1／3 各測） | PASS（破口） | **THROW ✅** `…不要重複自稱「我／我們」` |
| `cover.question` | PASS（破口） | **THROW ✅** `事件回顧圖卡封面要直接寫判斷…` |
| `cover.scope` | PASS（破口） | **THROW ✅** |
| `cover.kicker`／`headline`／`box_label`／`footer_left`／`footer_right` | 未列 | **THROW ✅**（五欄逐一測） |
| `slots[].chapter` | 未列 | **THROW ✅** |
| stance text／一般 detail text／detail label／`watch`／`headline` | THROW | **THROW ✅** |

程式面錨點：`weekly-taiwan-watch.mjs:660-668` 的 `selfReferentialCopy` 已含 `slot.chapter`／`slot.footer_note`；`:517-530` 新增 `weekly_event_review` scope 的 cover 七欄檢查。測試面：`weekly-taiwan-watch.test.mjs:764`（`footerFirstPerson`）與 `:771`（`coverFirstPerson`）各一支 mutation，測試總數仍 36 是因為併進既有 test，不是沒加。

**Podcast 第一人稱 carve-out 未動**：cover／slot 兩段檢查都包在 `profile.scopeId === 'weekly_event_review'` 內；`card-format-system.md:169` 原文仍是「圖卡已有品牌與作者語境……這是 carousel 的呈現規則；Podcast 口播仍依 `voice-profile-奎叔.md` 自然使用「我」承擔判斷」；不外溢反證 `weekly-taiwan-watch.test.mjs:812` 仍在且綠。

### 4. headline=watch mutation 與奇鋐 stance

- **headline↔watch gate 有牙**（`weekly-taiwan-watch.mjs:600-606`，exact + 雙向 contain）：`slots[3].watch = headline` 逐字 → THROW `watch 只是重述同卡 headline，沒有新增判讀`；`headline + 。` → THROW；`slots[2]` 同樣 THROW；`slots[0].watch = headline + 「，值得注意。」`（contain 型）→ THROW。R4 記錄的「PASS(未被擋)」破口已關。
- **奇鋐 stance 不再第三次重講**：`html:130` 目前是「除息不是主因，後續賣壓才值得注意。」，全卡 `後兩天` 只剩 h1（`html:114`）與 watch（`html:119`）兩處，stance 換成真正的判斷。該判斷有出處：`draft.md:192`「奇鋐這一成不是除息造成的……除息只佔很小一塊，剩下是真的賣壓。而且除息當天它還原後是漲的，跌是後面兩天的事」。

### 5. current artifact 重新確認（第一人稱／博弈詞／overflow／字級）

- **第一人稱與博弈詞**：整份 HTML（含 `<style>`／`<meta>`）grep `我｜開獎｜命中｜失準｜勝率｜對答案｜猜對｜押對｜賭｜全中｜幾勝幾敗` = **0**；剝標籤後的可見文案同樣 = 0。legacy slug `上週大小事開獎` 只出現在資料夾名與檔名。
- **版面（Playwright computed，viewport 1200／1600 兩輪逐格相同）**：五張卡 `getBoundingClientRect` 全 `1080×1080`，`scrollWidth-clientWidth = 0`、`scrollHeight-clientHeight = 0`；五張 PNG 實測皆 `1080×1080`；每張 `.detail-grid` 底到 `.foot` 頂固定 `16px`；最緊一列（review-1「一週反應」）正文底距列框底 `11.453px`。
- **字級零跳動**：13 列 `.detail-text` 全部 `28px / 35.84px / 900`，`.detail-label` 全部 `15px / 400`；幾何全部 `labelX=81 / textX=249 / textW=750`，**四列 `.detail.stance` 與一般列零差異**；stance 橘線仍是 `box-shadow: rgb(240,80,28) 8px 0px 0px 0px inset`、`border-left-width:1px`、`padding-left:16px`。
- **量測型 gate 仍有牙（mutation 重跑）**：在 sandbox renderer 插 `html[data-series="weekly-event-review"] .detail.stance>.detail-text{font-size:34px}` → `RENDER FAIL: card 2 detail 3 fontSize 必須 28px，目前 34px`；還原後同一支 render 綠。
- `node --test podcast/tools/lib/weekly-taiwan-watch.test.mjs podcast/tools/lib/weekly-taiwan-watch-visual-lock.test.mjs` → **36 pass / 0 fail**；`check-card-source-alignment.test.mjs` → **9 pass / 0 fail**。

### 6. 不是內容缺陷、但發布前必須做完的一件事（機械步驟，不列為本輪 BLOCK）

`node podcast/tools/check-card-source-alignment.mjs ep48` current 是 **FAIL: 4 項**：`上週大小事開獎/card-data.json` 與兩份卡 HTML「在出圖後變過」、renderer 指紋變了（R5 動過 `weekly-taiwan-watch.mjs`／`.test.mjs`，屬預期）。原因是 `card-render-receipt.json` 停在 `2026-08-24 05:22`，而 R4／R5 的 render 是 `11:35`，**re-record 這一步還沒跑**，不是畫面或資料對不上——同一份綁定對未動過的 `每週台股大小事` 也一樣紅，屬既有落後。定稿後重跑 render 再 `--record` 即可。

另記一條**環境限制（鐵律 18）**：本機沒有 `ffmpeg`／`ffprobe`，14 張 PNG 的像素 hash 這台**無法比對**（record 用 `ffmpeg_rgba_pixels`，本機只能 `rgba_pixels`）。這一項我沒有驗過，不得當成已驗；要在與出圖同一種解碼環境重跑。我沒有用 `--record` 蓋掉。

### 7. 非阻擋（新記一條，不重複既有 backlog）

R4 backlog 第 1 條（headline↔watch 無 gate）已由 R5 關閉。新記：**跨卡 watch 只有逐字 dedup，近似句不擋**。current review-3 watch「……隔天大型股與中小型股分開走。」與 review-4 watch「隔天大型股與中小型股走兩邊。」是同一件事的兩種說法，兩卡的「盤面反應」也各印一次 `2026-08-21(Fri) 加權 +0.65%、櫃買 −0.69%`。Mutation：`slots[3].watch = slots[2].watch` 逐字 → THROW；只加四個字 → **PASS（未被擋）**。兩件事同日發生、反應窗重疊，內容上可辯護，故不阻擋；但這是 R4 backlog 第 2 條「整串包含型比對」在跨卡維度的同一個根，建議與它一起收。

### 8. 收束

B1／B2／B3 三項在 current SHA 上都獨立驗到「修法有效 + mutation 兩側紅得起來」，R5 沒有把缺陷換位置。判 **PASS**。發布前只剩 §6 那一步機械 re-record（含在有 ffmpeg 的環境重驗像素綁定）。

本次只讀，未修改任何 production 檔案，未 commit／push／publish／deploy；sandbox 與 mutation 全在 `/tmp/ep48-r5/`，唯一寫入為本檔尾端這一節。

---

## Codex R5 release 封存（2026-08-24T11:45:54+08:00）

Claude R5 PASS 後，`editorial.json.review` 由 pending 改為 approved，reviewer 綁定 Claude CLI 與 Codex；以 `--release` 重產 current HTML／PNG。這次 transition 只改核准與 stage metadata，五張圖的檔案 SHA-256 與 Claude R5 subject 逐張完全一致，沒有任何可見像素或文案變化。

- release HTML：`2eec7c2b5b254082092de8d4ae944a887df2ac9cf619373b560c39686a90f2d8`
- release editorial：`33820ceda9d81c1ee6ca7f139edc43843f7b2c88db6bcc165f6542a0cb33e5ff`
- release card-data：`e93b4c8f400c92ca9841a44105b30625c5ea2d6437b1e101c3e7f11117b708f4`
- PNG：`7bfc089a…`／`2f8e0157…`／`b5b29f35…`／`2459d090…`／`f319399e…`（與 R5 review artifact 相同）

這裡的 release 只代表本機可交付產物定稿；未 publish／deploy／commit／push。
