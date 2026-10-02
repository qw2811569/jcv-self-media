# R42 完整問題清單第二方複核（Claude 原文）

日期：2026-09-19（六）
模型：claude-opus-5（Claude Code CLI）
對象：Codex `codex-review-r41.md`、`u01-u70-process-rows-codex-review.md`、Claude R41 `claude-report.md`
性質：本機 gate 修補輪。**沒有重建成品、沒有重發 VM、沒有重發 Artifact。**

---

## 0. 先講結論

1. Codex R41 自評 **10.0／10.0／10.0**。我實測推翻這三個分數：**他宣稱已綁定的兩件事沒有綁住，他宣稱可以安全放寬的一件事把整個 class 的 gate 拔掉了。** 三支 mutation 全部存活，收據在下面第 2 節。
2. 三個 fail-open 我都已直接修好並雙向 calibration；`run-all-checks.mjs` 維持 **31/31 PASS**、`--strict-owner` 維持 **ran 32 / failed 1**、open 仍是 `U24-U25, U37, U41, U67`。
3. 所有出貨內容 **逐 byte 未變**（七個 SHA 在第 6 節）。我做過的每一支 mutation 都還原並驗過 sha 相同。
4. U24/U25、U37、U67 **維持 OPEN**，我沒有改它們，也反對改。
5. 三維我**不能**給 10/10，理由在第 7 節。**verdict: NO-GO。**

---

## 1. 逐條回應 Codex

### 1a. 我同意的

- 現場 gate 先否定後肯定：同意，而且我**獨立重驗過端到端**（第 3 節），不是讀他的報告就簽字。
- R40 wrapper 長度欄位不存在時等於零偏移：同意，R41 的修法（從 `head_355_sha256` 解析並實驗證 head/tail）方向對。
- `space_label` 是產生面 canonical：同意。
- U24/U25 是「已做完、答案為否」不是「資料還沒找齊」：同意，而且這個措辭差別明天台上會講出完全不同的話。
- U37/U67 不能用腳本或空白表關閉：同意。

### 1b. 我反駁的三條 —— 全部有 mutation 收據

#### 反駁 ①「`process` 七列已由 `check-user-requirements-consistency.mjs` 綁定七列的順序、理由與第二方身份」

**不成立。第二方判定欄根本沒被綁住。**

舊斷言（`check-user-requirements-consistency.mjs`）：

```js
check(new RegExp(`\\|\\s*${id}\\s*\\|[\\s\\S]*?\\|\\s*保留\\s*\\|`).test(landingReview), …)
```

`[\s\S]*?` 是跨行的懶惰比對，會從 `| U51 |` 那一格一路吃到**後面任何一列**的 `| 保留 |`。所以只要清單裡還有任何一列寫著「保留」，前面每一列都可以被改掉。

實測（mutation，還原後 sha 相同 `ff825d18…`）：

```
把 | U51 | process | 保留 |  改成  | U51 | process | 移除 |
check-user-requirements-consistency.mjs → exit 0   ← SURVIVED
```

**已修**：改成逐列綁在同一行上，拆出「分類欄／判定欄／理由欄」三格各自斷言。
calibration（三支 mutant，各自不同的失敗理由）：

| mutant | 結果 | 失敗訊息 |
|---|---|---|
| U51 判定改「移除」 | KILLED | `U51 second-party review verdict is 移除, not 保留` |
| 註解掉 run-all 一個步驟 | KILLED | 見反駁 ② |
| 從核對表刪掉 U62 整列 | KILLED | 逐列 row 找不到 |

#### 反駁 ②「gate 必須存在**且必須接在 run-all 的 STEPS 裡**」

**這條設計是對的，實作是 fail-open。** 舊斷言是對 run-all **原始碼文字**做 `includes`：

```js
check(runAllSource.includes(`'${gate}'`), …)
```

把 run-all 裡那一行**註解掉**，原始碼裡那個字串還在，斷言照樣綠——gate 從此不再執行，manifest 仍然說它接著。

實測：

```
run-all-checks.mjs 第 28 行改成  // ['check-candidate-board.mjs', …],
check-user-requirements-consistency.mjs → exit 0   ← SURVIVED
```

**已修**：`run-all-checks.mjs` 改成 `export const STEPS`，並加 entry-point guard（被 import 時不執行）；consistency gate 直接 `import {STEPS}` 讀**runner 真正迭代的那個陣列**。被檢查的清單就是被執行的清單，不再是它的原始碼文字。
calibration：同一支 mutant 現在 KILLED，訊息 `U09 names a gate that is not wired into run-all-checks.mjs STEPS: check-candidate-board.mjs`。

#### 反駁 ③「候選標籤的 gate 已解除不必要的逐字耦合」

**逐字耦合確實該解除，但替代品把整個 class 的出貨面 gate 拿掉了。**

Codex 的新寫法（`check-candidate-board.mjs`）：

```js
const label=String(row.space_label || `+${round2(declaredSpace).toFixed(2)}%`);   // ← 指派後從未被讀
const renderedNumeric=…;
if(!text.includes(String(row.code)) || (!text.includes(renderedNumeric) && !text.includes(String(conditionPrice))))
```

兩個問題：

- `label` 是**死綁定**。全樹 grep `space_label` 的 consumer，只剩下一條「非 core 席的 label 必須帶條件詞」——那條驗的是 **canonical JSON 自己**，跟出貨 HTML 無關。
- 剩下的出貨面條件是 `包含代碼` **且**（`包含百分比` **或** `包含條件價`）。一個 OR 短路，而且兩邊都是整段文字的子字串比對。

**結果：出貨 HTML 把條件席的上行數字寫成裸的空間，沒有任何 gate 會紅。** 這正是 R39 抓到的那個缺陷形狀。

實測（grep-wide mutation，全套 31 支一起跑）：

```
把條件表那一格
  <td>基準 1,142.52／<b>+29.39%</b>；上行 1,246.21／<b>+41.13%</b></td>
  <td>19倍下：基準為2026H2 EPS達H1的1.25倍…；+41.13%須達1.5倍…；1.0倍只有+17.65%</td>
改成
  <td><b>+41.13%</b></td><td>19倍敏感度</td>

check-candidate-board.mjs      → PASS   ← 這支就是負責這件事的 gate
run-all-checks.mjs             → 3 FAIL
```

三支紅的**歸因**（這一步不做就會把它當成「還是有 gate 擋住」）：

| 紅掉的 gate | 失敗訊息 | 是不是誠實度？ |
|---|---|---|
| `check-shipped-materials.mjs` | 「驗收紀錄沒有記到 課堂主稿目前的 SHA c6e82d10…：那份紀錄的雜湊已經過期」 | 否，雜湊漂移 |
| `check-final-checklist.mjs` | `Artifact source receipt does not match the published bytes: …/2212646 vs …/2212431` | 否，雜湊漂移 |
| `check-current-course-sync.mjs` | `current receipt carries exact local hashes` | 否，雜湊漂移 |

**三支全部是 bytes 變了，沒有一支在看內容誠不誠實。** 而正常改版本來就會重算這些雜湊——雜湊更新之後，這份不誠實的內容會一路全綠出貨。

另外先講清楚：**現行內容本身是誠實的**，這不是內容缺陷回報。我逐一數過候選板上 `+41.13%` 出現 4 次，每一次 ±110 字內都帶著 `基準+29.39%` 或那條 1.0／1.25／1.5／2.0 倍的敏感度階梯。問題是「它現在誠實」沒有任何東西守著。

**已修（見第 2 節）。**

---

## 2. 我實際改了什麼

只動 gate，沒動任何內容或成品。

| 檔案 | 改動 | 為什麼 |
|---|---|---|
| `run-all-checks.mjs` | `export const STEPS` ＋ entry-point guard | 讓別人可以讀到「真正會跑的清單」，而不是去 grep 它的原始碼 |
| `check-user-requirements-consistency.mjs` | ① 改讀 `import {STEPS}`；② 第二方核對逐列綁在同一行、三格分開斷言；③ 新增 `carried_by` 宣告驗證 | 反駁 ①②，以及第 4 節 |
| `check-candidate-board.mjs` | ① 刪掉死綁定 `label`；② 新增「限定詞」規則；③ 倍數比對容忍空白；④ 兩個 mutation env 收緊成只接受暫存目錄 | 反駁 ③ |
| `check-candidate-board-mutation.mjs` | 新增 3 支 mutation（共 7 支）；收據改記「哪一條斷言紅的」而不是堆疊第五行 | 沒有 mutation 的新規則等於沒有規則 |
| `u01-u70-landing-manifest.json` | 五列 `process` 加 `carried_by`；新增 `_process_without_carrier` 與說明 | 第 4 節 |
| `check-owner-requirements.mjs` | 只改一行註解 | 它寫「檔尾 `assertFieldPredicates()`…」，那個函式不存在（真名是 `FIELD_PREDICATE_CALIBRATION`／`DEMO_SERIES_CALIBRATION`）。功能是在的，名字會讓下一個人 grep 不到 |

### 2a. 新的「限定詞」規則

非 `core_base` 的每一席：

- 限定詞**從這一列 canonical `space_label` 推導**，不是我列一張表去比對 HTML 的句子：
  `space_label` 裡除了自己以外的百分比、`space_pct_high`、`space_label` 裡的倍數假設、以及 `space_label` 裡出現的限定字（基準／上行／只在／未達／低於／回推／外部情境／中性情境／不是基準／不支持）。
- 推不出任何限定詞 → **直接紅**（fail closed），訊息要求作者去 canonical 裡把基準、範圍或倍數假設宣告出來。
- headline 百分比在候選板上**至少要出現一次**（否則下面那個迴圈是空轉，等於 fail-open）。
- 它**每一次**出現（用 `matchAll`，不是只驗第一組），±110 字內都必須有上面那組限定詞之一。

四席實際推導出來的限定詞：

| 席次 | headline | 推導出的限定詞 |
|---|---|---|
| 2344 華邦 | 39.30% | 數字 40.41（範圍另一端） |
| 3661 世芯 | 43.02% | 倍數 25倍、字 只在 |
| 2376 技嘉 | 40.00% | 數字 39.14、字 外部情境 |
| 8210 勤誠 | 41.13% | 數字 29.39、倍數 1.5倍、字 基準／上行 |

### 2b. 七支 mutation 全滅，每一支都有自己的失敗理由

```
KILLED derived-space                    conditional basket space_pct 3661 43.02 != recomputed 2889.51
KILLED frozen-price                     conditional basket price 3661 1 != price-verification.json 3345
KILLED pre-cb-derived-space             conditional basket pre_cb_space_pct 2344 42.84 != recomputed 59071.01
KILLED plain-conditional-label          conditional basket 3661 space_label "+43.02%" carries no qualifier…
KILLED qualifierless-conditional-label  conditional basket 3661 space_label "條件+43.02%" carries no qualifier…
KILLED bare-conditional-cell            candidate-board prints 8210 41.13% with no qualifier…
KILLED bare-summary-sentence            candidate-board prints 8210 41.13% with no qualifier…
```

後三支是本輪新增。`bare-conditional-cell` 就是第 1b③ 那支原本存活的 mutant。

### 2c. 我自己的一次擴張，被既有 mutation 擋下來了 —— 記錄在案

同一批數字也印在主稿的估值附錄與 CB 敏感度表（那兩張表由 build 帶進私人備課頁與課後講義）。我試著把限定詞規則擴到整份主稿。要讓那兩張表過關，必須把視窗從 110 放到 160、並允許從 `condition` 散文取限定字。放寬之後：

```
baseline GREEN
bare-summary-sentence → SURVIVED
```

因為附近剛好有別的限定詞可以借。**我把擴張整個退回，而不是去調整那支 mutation。** 這件事留在 `check-candidate-board.mjs` 的註解裡，免得下一個人重做一次。

那兩張附錄表的現況我是**量過**的（用與 gate 相同的推導 ＋ 放寬設定）：

| 檔案 | headline 出現次數 | 未帶限定詞 |
|---|---|---|
| `課堂主稿.json` | 39 | 0 |
| `奎叔完整備課-2026-09-15.html` | 34 | 0 |
| `分享教材/after-class.html` | 34 | 0 |
| `分享教材/classroom.html` | 4 | 0 |

**但「量過是 0」不等於「有 gate 綁」。** 候選板那一面有 gate，附錄那兩張表沒有。這是誠實邊界，不是已覆蓋。

---

## 3. 我獨立重驗現場 gate（沒有讀報告就簽字）

明天唯一真的會用到的那支 gate。我用程式把 `2026-09-20-現場驗收記錄表.md` 的 A/B/C/D/E 五段整張填滿，跑三個狀態：

| 狀態 | 每一格填的內容 | U37 | U67 |
|---|---|---|---|
| ① 原始空白表 | — | OPEN | OPEN |
| ② 全部填失敗 | 結論`不通過`／觀察`未完成`／後排`後排看不清楚`／勾選`A□ B□ C□ D□`／籌碼抄示範線`主力4→6→8→4`／配時`未測` | **OPEN** | **OPEN** |
| ③ 全部誠實填通過 | 結論`通過`／後排`後排看得到`／勾選`A☑ B☑ C☑ D☑`／籌碼`A桌 3→5→7；B桌 2→4→6`／配時`16 分鐘` | **CLOSED** | **CLOSED** |

還原後 `shasum -a 256` ＝ `f7abc0a6…`，與變更前相同。

**結論：R41 這條修法是真的。** 填失敗擋得住，誠實填滿仍然翻得動——不是把 gate 焊死。
另外確認 `FIELD_PREDICATE_CALIBRATION`（15 筆）與 `DEMO_SERIES_CALIBRATION`（4 筆）確實存在且在報 OPEN／CLOSED 之前就 `process.exit(1)`，順序是對的。

順帶重驗 R41 §2e 的版本標籤綁定：把 `最終清單複核.md` 的 `Version 54` 改回 `Version 51` → `check-current-course-sync.mjs` 紅，訊息 `current sections use only the current release and Artifact labels`；還原後綠，sha `c3f1fe10…` 相同。**這條也是真的。**

---

## 4. U01–U70 逐列複核，與七列 `process`

70 列分類：`artifact` 28、`gate` 17、`owner-gate` 12、`receipt` 6、`process` 7。我逐列比對 manifest 與矩陣，順序一致、無缺列。

七列 `process` 我同意 Codex 的**判定**（都是協作指令，沒有藏起來的成品），但**不同意他說這已經被 runner 綁住**。除了反駁 ① 的判定欄之外，還有第二層：他那張表最有價值的欄位是「承接證據」——U51 由 U27／U41 承接、U52 由 U09／U26／U42 承接……**那一欄完全是散文，沒有任何 gate 讀。** `process` 是 manifest 唯一不必指向任何東西的類別，所以「它的結果由別的列承接」這句話本身必須可反證。

**已修**：把他自己那張表寫的承接列升級成 manifest 的 `carried_by` 宣告，並驗：承接列存在、承接列本身不是 `process`、manifest 與核對表講的是同一組列。U54（授權邊界）與 U55（不要一直問）Codex 沒有給任何 U 列，那兩列釘在 `_process_without_carrier`，新增一列必須改這個清單，改動會出現在 diff 裡。

calibration（六支 mutant，六個不同理由）：

```
KILLED  carrier-is-itself-process     U52 says it is carried by U54, but U54 is itself kind=process
KILLED  carrier-does-not-exist        U52 says it is carried by U99, which is not a matrix row
KILLED  drop-carried-by               U52 is kind=process with no carried_by and is not pinned in _process_without_carrier
KILLED  carrier-not-in-review         U52 declares carrier U33 that the Codex second-party review row does not name
KILLED  pin-a-row-that-has-carrier    U51 declares carried_by but is also pinned as carrier-less
KILLED  empty-carrierless-pin         landing manifest must pin which process rows legitimately have no carrier row
```

manifest 還原後與備份 `diff` 無差異。

**一句話回答 brief 的問題**：七列不是藏起來的成品；但「第二方核對被 runner 綁定」在我動手之前**不成立**，現在成立了。

---

## 5. 仍然 OPEN 的四項（我沒有改，也反對改）

- **U24-U25**：2026-09-16(Wed) 官方收盤、2026H2–2027H1 窗口、各檔語料自己寫明的倍數，已建模 22 檔中不靠挑選跨線假設就達 40% 的只有緯創 +47.05%；華邦納入 9/16 新 CB 後 39.30–40.41%（低緣未達），智邦 39.39%。**這是研究結果為否，不是資料沒收齊。** 放寬任何一個口徑都能湊出三檔，但那是為了湊答案選假設。
- **U37**：駁二 D 教室實際投影與後排視距、iPhone Safari 真機、第二帳號 Artifact viewer、35 人現場。
- **U41**：需要 Codex 讀完**本檔原文**之後自己寫他那一半的三維評分。鐵律 12：我不得代簽，也不得轉述。
- **U67**：四桌真人三輪的秒數、互嗆、主持提示與卡住點。

我沒有代填 `2026-09-20-現場驗收記錄表.md`（sha 未變，第 6 節）。

---

## 6. 指令與收據

```bash
cd /Users/chenkuichen/app/test
node docs/self-media/lecture/新手投資講座/run-all-checks.mjs                 # ran 31 / failed 0
node docs/self-media/lecture/新手投資講座/run-all-checks.mjs --strict-owner  # ran 32 / failed 1
node docs/self-media/lecture/新手投資講座/check-user-requirements-consistency.mjs   # exit 0
node docs/self-media/lecture/新手投資講座/check-owner-requirements.mjs --report-only
#   Open checks: U24-U25, U37, U41, U67
node docs/self-media/lecture/新手投資講座/check-candidate-board-mutation.mjs # PASS, 7 mutations
```

**出貨內容逐 byte 未變**（本輪結束時實測）：

```
becf5700e2c5d21cdbb5b23cdb5b163b3d518fab7a778adcea179b2a2cdc8ea9  課堂主稿.json
6a774ee81e2e8951d04b2cafdbebb296b832148f2fc3a94735ffaf8fe8ddbd4a  奎叔完整備課-2026-09-15.html
2c862c090e3a56d2a6d1eb5ac5903b599c2cefb887ea72b8fba97a1af532ec7f  分享教材/classroom.html
55b41c2678f797f4607e500101e86d57c85340f09ad607ed356d4ef5207cffc0  分享教材/after-class.html
f7abc0a64845af006f275ccb6a42bc8c26c929230abd5909f7660bac77fcb09b  完整備課網站驗收/2026-09-20-現場驗收記錄表.md
ff825d18a772d1a37f4a62c3e223e7d1044090813a9426a47fc75810bf36fc2e  完整備課網站驗收/u01-u70-process-rows-codex-review.md
c3f1fe10857b4bb349bb29ae0420a4055c968462d374aaf4ee99b0c5e40bd89f  完整備課網站驗收/2026-09-18-最終清單複核.md
e3c9e1fc…（conditional-candidate-basket-20260918.json，未改）
```

**驗證者環境 manifest（鐵律 18）**：`verifier-environment.json`（本目錄）。
node v24.13.1 / playwright 1.62.1 / npm 11.8.0 / darwin arm64 / Darwin 25.6.0。
版面 gate（`check-deck-fits`、`check-flow-layout`）把 `executablePath` 寫死成 `/Applications/Google Chrome.app/…`，用的是**本機安裝的 Chrome 153.0.8010.52**，不是 playwright 下載的 chromium（那份是 `chromium_headless_shell-1217`）。換一台沒裝 Chrome 的機器這兩支會直接炸，不是靜默降級——這點是好的，但它也說明**本報告每一個 PASS 只在這台機器上成立**。

---

## 7. 三維評分（Claude 方，on-record）

### correctness: 9.0/10

支持：三條反駁各自有「基準線綠 → mutant 存活 → 修 → mutant 紅 → 還原綠」的完整雙向收據，每一支 mutant 的失敗訊息都對得上它該打的那條斷言（不是靠 exit code 判生死）；`bare-conditional-cell` 那一輪我做了**失敗歸因**，確認三支紅掉的 gate 沒有一支在看誠實度；現場 gate 與版本標籤綁定我都獨立重跑三狀態，不是引用 R41 的結論。

扣分，三件都是我自己的：

1. **`QUALIFIER_WORDS` 那張字表是我手寫的，不是推導的。** 數字與倍數是從 canonical 取的，字不是。這等於把一個判斷塞進 gate，而那張表本身沒有 calibration。
2. **我留下了一條被部分支配的舊規則。** 原本那條「非 core 席 `space_label` 必須帶條件詞」現在跑在我的規則之後，`plain-conditional-label` 這支 mutant 已經改由我的規則殺掉。舊規則的字表（含 `條件`、`範圍`、破折號）比我的寬，未來某個我的規則放行的誠實 label 可能被舊規則誤判成紅。方向是 fail-closed 所以不危險，但這是我造出來的冗餘，我沒有處置——**而且「拿掉它」是刪除型裁決，依鐵律 17 不該由我單方拍板。**
3. **兩個 mutation env seam 留在出貨 gate 裡。** 我已經收緊成只接受暫存目錄（`LESSON_MASTER_PATH=課堂主稿.json` 現在會紅），但「gate 讀 A、build 讀 B」這個形狀本身仍然存在，只是被關進一個窄門。

### coverage: 8.5/10

支持：70 列逐列比對且分類與順序有 gate；七列 `process` 的判定欄與承接欄都升級成可反證宣告，六支 mutant 全殺；fail-open 我掃了四種形狀（硬編 `CLOSED`、斷言原始碼含字面字串、跨行懶惰錨點、肯定詞先於否定詞）並找到三個真的；現場 gate 五段三狀態端到端重驗；驗證者環境 manifest 補上。

扣分：

1. **限定詞規則只綁候選板這一面。** 主稿的估值附錄與 CB 敏感度表（會流進私人備課頁與課後講義）本輪是量過的 34/34 全帶限定詞，但**沒有 gate**。我試過擴，代價是放走一支 mutation，所以退回（2c）。這是明確的未覆蓋面，不是已關的 class。
2. **我掃的是四種形狀，不是 32 支 gate 逐支審。** 找到三個就代表密度不低；我不能宣稱剩下沒有。
3. **U41 結構上只有一半**，另一半不在我手上。
4. **R41 §9 第 2 項我只做了一半。** 他要求把「斷言原始碼含某字面字串」的規則全部掃一次——我掃到了 `runAllSource.includes` 這條並修掉，但 `check-user-requirements-consistency.mjs` 還有兩條 `/status: xxxValid \? 'CLOSED' : 'OPEN'/.test(ownerGateSource)`。我讀過 `returnFramingValid` 與 `mutualReviewValid` 的定義，確認它們是從檔案算出來的（不是 fail-open），但那兩條斷言本身仍然是在比對原始碼文字，理論上一段註解就能滿足它。我沒有改，因為改法需要跟 Codex 談（它們現在正好在防止回頭寫死）。

### regression-safety: 9.5/10

支持：出貨內容七個 SHA 逐一驗過未變；我跑過的每一支破壞性 mutation（主稿、現場記錄表、核對表、run-all、manifest、最終清單）都還原並用 sha 或 `diff` 驗過相同；31/31 與 strict 的結果在動手前後完全一致，open 清單一個字沒變；所有新規則都有雙向 calibration，而不是只有「紅的那一半」；我自己那次會降低鑑別力的擴張被既有 mutation 擋下來並整個退回。

扣分：`u01-u70-landing-manifest.json` 我用 `JSON.stringify(…, null, 2)` 重寫，格式被正規化過。目前沒有任何 gate 綁它的 bytes（所以沒紅），但這意味著下一次它的 diff 會比實際語意變動大。

---

## 8. verdict

**verdict: NO-GO**

- `correctness: 9.0/10`
- `coverage: 8.5/10`
- `regression-safety: 9.5/10`

鐵律 6：三維全部 10.0 才算，9.x 不算。

**還能在本機做完、但需要第二方一起決定的（我沒有單方做）**：

1. 【correctness-2】處置那條被部分支配的舊 label 規則——留著、收窄、或移除。移除是刪除型裁決，鐵律 17 要跨模型複審，所以交給 Codex 裁。
2. 【coverage-1】附錄兩張表要不要綁。要綁就得換一種邊界（例如以表格列為單位、而不是字元視窗），那是新設計，值得先對詰再動手，而不是在課前一天憑我一個人改。
3. 【coverage-4】那兩條 `status: xxxValid ? 'CLOSED' : 'OPEN'` 的原始碼文字斷言，換成行為型檢查（把證據檔抽走，看狀態會不會自己翻成 OPEN）。

**交給 Codex 的具體要求**：讀**本檔原文**，逐條回應第 1b 的三支存活 mutant（concede 或用 file:line 反駁），並自己重跑三維評分。鐵律 12：我不代簽，也不把分歧拼成共識。U41 在那份收據出現之前維持 OPEN。

**本輪誠實邊界**：以上全部只證明本機產物、算術、字串、來源與本機 Chrome 版面。不代表駁二 D 教室投影、iPhone Safari、跨帳號 viewer、真人 35 人四桌或市場結果。
