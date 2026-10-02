# R41 完整問題清單收口審查（Claude 原文）

日期：2026-09-19（六）
模型：claude-opus-5（Claude Code CLI，本輪為本機工作，非 Artifact publish 輪）
範圍：U01–U70 矩陣、最終清單複核、完整問題清單逐項落地、課堂主稿、課後教材、現場驗收記錄表、31 步 runner、strict owner gate、`proof-extension` 研究語料。

**本輪沒有 Codex 交付。** 下面第 7 節的「我反駁 Codex」是針對 R39／R40 已留檔的 Codex 側發現與其收口程度，不是捏造一場沒發生的對話。

---

## 0. 先講結論

1. `run-all-checks.mjs` **31/31 PASS**；`--strict-owner` 仍是 **NO-GO**，open 為 `U24-U25, U37, U41, U67`。這兩件事在我動手前後都成立，但**理由不一樣了**：動手前有三個 gate 是綠的卻量錯東西。
2. 我找到並修掉的最嚴重一項：**strict owner gate 的現場結果判斷是 fail-open**。一張每一格都寫著失敗的現場記錄表，舊 gate 會把 U37 與 U67 一起翻成 **CLOSED**。這正是明天現場唯一會用到的那支 gate。
3. 第二嚴重：**owner gate 自己讀的兩份驗收文件，在「現況」段落寫著已被取代的 Artifact 版本**（Version 51／`1789780243-23e3`／`2d9501fc…`／2,211,983 bytes／收據輪次 r36），而 manifest 早已是 Version 54／`1789783843-3a51`／`6a774ee8…`／2,212,646／r40。三支相關 gate 全綠。
4. **U24/U25 我同意維持 OPEN，而且我反對任何「再算一下就會有」的寫法。** 這是已完成、答案為否的研究，不是未完成的研究。
5. 三維度我**不能**給 10/10。詳見第 8 節與第 9 節。

---

## 1. 逐項：還有哪些 U01–U70 只有「落點文字」

我把矩陣 70 列逐條看過，並實際去查落點是否存在。分成三類：

### 1a. 落點文字指向的檔案不存在（要修，已處理）

| ID | 問題 | 證據 | 我做了什麼 |
|---|---|---|---|
| U27 | 落點寫「Codex root-independent 再審原文均保留」，但 `完整備課原生網站-驗收紀錄.md:102` 具名引用的 `codex-eleventh-review.md` **全樹 `find` 零筆** | `command find docs/self-media -name "codex-eleventh-review*"` → 無輸出 | 在該段就地加註「2026-09-19 複查：該檔案已不在工作樹裡」，並改指仍在的雙方原文 `proof-extension/root-response-to-claude.md`、`root-response-r3.md`、`claude-response-to-root-r2.md` |
| U04/U28、U68 | 矩陣第 9 行寫「私人講稿的逐段執行表也已發布到 Claude Artifact **Version 50**」 | `2026-09-18-U01-U70逐項對照.md:9` vs `current-materials-manifest.json` 的 `Version 54` | 已改為 Version 54，並加 gate（見 2b） |

### 1b. 落點寫成「現況」，內容卻是舊輪次（已修）

| 檔案:行 | 舊文字 | 現況事實 |
|---|---|---|
| `最終清單複核.md:29` | 「Claude 原生私人講稿 Version 51 已承載 R35 bytes」 | Version 54 |
| `最終清單複核.md:53` | 「Artifact Version 51 已完成 R35 同步」 | Version 54 |
| `最終清單複核.md:64` | 「現為 **Version 51**（`1789780243-23e3`）……與本機 `2d9501fc…`／2,211,983 bytes 逐 byte 相等（收據輪次 r36）」 | Version 54／`1789783843-3a51`／`6a774ee8…`／2,212,646／r40 |
| `最終清單複核.md:65` | 「原生講師頁目前為 Version 51」 | Version 54 |
| `最終清單複核.md:71` | 「Claude Artifact Version 51 原生更新……均已完成」 | Version 54 |
| `最終清單複核.md:79` | 把 V51 的來源寫成「目前」 | 已改成先寫 V54 現況，V51 明標「已被 Version 54 取代，只作歷史追溯」 |
| `完整問題清單逐項落地.md:66` | 「Version 51（1789780243-23e3）承載 R35，四路回讀與**目前**私人稿逐 byte 相符」 | Version 54 |
| `完整問題清單逐項落地.md:106` | 同上，含 `2d9501fc…`／2,211,983 bytes | `6a774ee8…`／2,212,646 |
| `完整問題清單逐項落地.md:108` | 「Version 51……四路回讀與目前私人來源逐 byte 相符」 | Version 54 |
| `完整問題清單逐項落地.md:115` | 「已核對……與 Claude Version 51」 | Version 54 |

**為什麼這件事比它看起來嚴重**：V51 的四路回讀是對 `2d9501fc…` 那份來源做的，那份來源**現在硬碟上已經不存在**。所以「四路回讀與目前私人稿逐 byte 相符」在 R40 之後是一句假話，而它印在 owner gate 的 Source 文件裡。

### 1c. 本質上只能是文字，沒有成品可言（我認為不算缺口，但要講清楚）

U51（「告訴 Codex 與 Claude 如何補足」）、U52/U53/U26/U42/U65（「開始執行／繼續」）、U54（「完全授權」）、U55（「不要反覆詢問授權」）、U62、U69、U70 是**對協作過程的指示**，不是可交付物。矩陣把它們列成「已落地」是合理的，但 gate 不該假裝驗過它們——目前也確實沒有。這一類我不建議補 gate：替一句「不要一直問我」寫驗收器，本身就是在一直問。

### 1d. 有成品、我實查過，沒問題

- U14：`課堂主稿.json` 的 `qa` 陣列長度 **11**，與矩陣「課堂 11 題」相符。
- U31：`claude --version` 2.1.277 有 `receipts/course-artifact-sync-20260919-r29/claude-session.log:2` 的 banner 原文。
- U48：`cli-effort-receipt.json` 記 `claude-opus-5` / `high`，與 R40 原生收據分開記錄，沒有互相冒充。
- U04/U28 的四路回讀：我自己重算過 `receipts/course-artifact-sync-20260919-r40/` 四份 raw，**四份都**是 head 355 bytes 雜湊符合 `head_355_sha256`、tail 15 bytes 符合 `tail_15_sha256`、中段逐 byte 等於本機來源。這不是讀收據布林值，是重算。

---

## 2. 31 步 static gate 明確不涵蓋什麼（含我補的）

### 2a. 【已補】現場記錄表的判斷是 fail-open ——最嚴重的一項

`check-owner-requirements.mjs` 舊版：

```js
const passed = (value) => /通過|完成|成功|…|清楚|OK|CLOSED/i.test(v)
  && !/未測|未填|待驗|待測|OPEN|TBD|看不到|失敗|無法|不可/i.test(v);
```

肯定詞擺在前面、否定清單不完整，於是：

| 現場會寫的字 | 舊 `passed()` | 應該是 |
|---|---|---|
| `未完成` | **true**（命中 `完成`） | false |
| `不通過` | **true**（命中 `通過`） | false |
| `沒有通過` | **true** | false |
| `尚未完成` | **true** | false |
| `後排看不清楚` | **true**（命中 `清楚`） | false |
| `broken` | **true**（`OK` 沒有 `\b`） | false |

`後排看不清楚` 是 B 段（投影與後排）**唯一要攔的那個結果**，它直接放行。

**mutation 證據（本輪實跑，不是推論）**：我用備份還原法，把 `2026-09-20-現場驗收記錄表.md` 的 A/B/C/D 四段全部填滿，**每一格都寫失敗結果**（結論欄 `未完成`、後排欄 `後排看不清楚`、真機欄 `不通過`／`沒有通過`、籌碼欄抄印好的示範線 `主力4→6→8→4`），共 18 行。

```
--- 基準線（原始空白表） ---
OLD: U37 [OPEN]   U67 [OPEN]
NEW: U37 [OPEN]   U67 [OPEN]
--- mutant（填滿但每格都是失敗） ---
OLD: U37 [CLOSED] U67 [CLOSED]      ← 這就是缺陷
NEW: U37 [OPEN]   U67 [OPEN]
--- 誠實填滿（A–E 全部通過措辭） ---
NEW: U37 [CLOSED] U67 [CLOSED]      ← 綠的路還在，不是把 gate 焊死
```

還原後 `shasum -a 256` 與變更前相同（`f7abc0a6…`），現場記錄表 byte-identical。

修法：先否定、後肯定，另外把「否定詞＋肯定詞」整組消掉再問「還剩肯定詞嗎」（`沒有通過` 因此才會 false），並拒絕 `____` 這種印好的填空線。檔案內附 **15 筆 calibration 表 + 4 筆示範線 calibration**，對不上就 `NO-GO`，連外部檢查都不報——gate 自己壞掉比它報 OPEN 危險。

### 2b. 【已補】示範籌碼線的錨點只擋得住一種寫法

舊版：`!/^4\s*[→>-]\s*6\s*[→>-]\s*8\s*[→>-]\s*4$/.test(chipFlow)`

- `主力4→6→8→4` → **繞過**（`^` 錨點）
- `4→6→8→4（示範）` → **繞過**（`$` 錨點）
- 股民那條 `8→6→4→8`（教案 §八 與投影第 12 幕同時印著）→ **一次都沒擋**

改成把數字抽出來比對子序列，兩條線都擋，前後有沒有字一樣擋。

### 2c. 【已補】記錄表自己說 A–E，gate 只讀到 D

`2026-09-20-現場驗收記錄表.md` 的〈現場結論〉原文：「是否可以把 U37／U67 從 OPEN 改為 CLOSED：**只有在 A–E 的證據附上後才能改**」。舊 gate 只解析到 `## E. 95 分鐘` 就停，**E 段（95 分鐘實際配時，8 列）完全沒有任何檢查**。已把 E 段納入 U37，並同步改寫 U37 的 `evidence`／`closeWhen` 文字，免得我自己造出「宣稱與檢查不一致」。

### 2d. 【已補】「切掉 wrapper 再比對」這條路一次都沒跑過

舊版讀 `wrapper.prefix_bytes` / `wrapper.suffix_bytes`：

```js
const prefixBytes = Number(artifactReceipt?.wrapper?.prefix_bytes || … || 0);
```

**R40 收據裡沒有這兩個欄位**（`wrapper` 的 key 只有 `model` / `head_355_sha256` / `tail_15_sha256` / `arithmetic` / `verified_identical_across_all_four_lanes`）。`Number(undefined || 0)` 是 0，所以 dewrap 比對永遠拿整份 raw 比來源、永遠 false；U04/U28 能綠**只因為另一條捷徑**：lane 檔案優先序把 `lane.stripped` 排在 `lane.body` 前面，而 `stripped` 是本機自己切出來的衍生檔，拿它比來源等於拿來源比來源，鑑別力是零。

修法三件：
1. lane 優先序改成 **raw 優先**（`body` → `file` → `path` → … → `stripped` 墊底）。
2. wrapper 長度改從欄位名解析（`head_355_sha256` → 355），並**實際驗 head/tail 的 sha256**；沒有這對欄位就 fail closed。
3. 追加兩條：四條 lane 必須是**四個不同的檔**（純讀落檔名只由 artifact id + version 決定，長短網址各讀一次會覆蓋同一個檔，「四路獨立」可能其實只有一次抓取）；收據若留了 `stripped`，它也必須等於來源。

修完 U04/U28 仍是 CLOSED，但這次是真的走完 dewrap 那條路。

### 2e. 【已補】驗收文件裡的版本標籤沒有任何 gate 綁

`check-current-course-sync.mjs` 早就對「驗收紀錄」做 bytes/SHA 綁定，卻沒有對 owner gate 真正讀的那兩份文件做同樣的事——第 1b 節那十處因此全綠。已在同一支 gate 內補：三份文件（最終清單／逐項落地／U01–U70 矩陣）必須寫出現行 `Version NN` 與 `version_id`；任何非現行的 `Version \d+` 或 `1789\d{6}-[0-9a-f]{4}` 若那一行沒有 `歷史|取代|當時|舊|superseded` 的標記，就是紅。

**calibration**：基準綠 → 把一行改回 `Version 51` → 紅（`最終清單複核 has no unmarked superseded artifact version (Version 51)`）→ 還原 → 綠。這條規則在我修完人工改動之後，還額外抓出矩陣第 9 行那個我沒注意到的 `Version 50`。**這就是它該存在的理由：人工掃三次會漏，gate 一次抓完。**

### 2f. 【已補】`space_pct` 同一個欄位裝兩種意思

`conditional-candidate-basket-20260918.json` 的 `space_pct`：緯創 47.05 是**基準**，勤誠 41.13 是**要 H2 EPS 達 H1 的 1.5 倍才成立的上行情境**（同一列自己寫著「1.0／1.25 倍只有 +17.65／+29.39%」），技嘉 40.00 是**外部目標回推**（同一輪的矩陣與投影寫的是 +39.14–40.00%）。

舊 gate 對 <40% 的列要求寫明邊界（`未達|邊界|低於`），**對 ≥40% 的列什麼都不問**——正好放過上行情境冒充基準這個方向。而 `space_label` 當時是裸的 `+41.13%` / `+40.00%` / `+43.02%`。

出貨的 HTML 是誠實的（`lane-verify.json` 的 content audit A/C/D 三條驗過：每一處 +41.13% 同區塊都有 +29.39%），但**canonical JSON 不是**。任何未來的 renderer 只印 `space_label`，R39 那個缺陷就原樣回來。

已把四個非 core 席的 `space_label` 換成**出貨頁面裡本來就有的原句**（逐字驗過存在）：

- 3661：`+43.02%只在25倍研究定價成立`
- 2376：`外部情境+39.14–40.00%`
- 8210：`基準+29.39%；+41.13%只是H2 EPS達H1的1.5倍上行情境`
- 2344：`39.30–40.41%`（範圍，原樣保留）

並在 `check-candidate-board.mjs` 加規則：`tier !== 'core_base'` 的 `space_label` 必須帶條件／基準／範圍。**calibration**：把 8210 改回裸 `+41.13%` → 紅；改回來 → 綠。

### 2g. 【未補，明講】gate 結構上量不到的東西

- **外部行為**：真人 35 人四桌、駁二 D 教室投影亮度與後排視距、iPhone Safari 真機、第二帳號 viewer、市場結果。runner 自己在 `claim` 欄寫了這句，我同意照留。
- **【已補，本輪追加】70 列落點沒有任何 gate**。我原本打算「把落點欄的檔名抽出來 existsSync」，實測後放棄：**70 列裡只有 6 列的落點欄出現檔名**（`arrival.html`、`check-runbook-slide-map.mjs`、`recompute-candidate-space.mjs`、`conditional-candidate-basket-20260918.json`、`check-valuation-units.mjs`、`current-materials-manifest.json`），其餘 64 列會零覆蓋而且看起來是綠的——那比沒有 gate 更糟。
  改成**宣告模型**：新增 `u01-u70-landing-manifest.json`，每一列先宣告自己的落點是哪一種，再由 `check-user-requirements-consistency.mjs` 驗那個宣告。五種 kind：`artifact`（paths 必須存在）、`gate`（gate 必須存在**且必須接在 run-all 的 STEPS 裡**——工具存在不等於工具會跑）、`receipt`（收據必須存在）、`owner-gate`（該 id 必須真的出現在 owner gate 某個 check 的 `ids`）、`process`（本質上沒有可交付物，必須寫 reason）。
  `process` 是唯一不必指向任何東西的類別，所以它是這份 manifest 的軟肋：已把上限釘在**目前的 7**（U51/U52/U53/U54/U55/U62/U70），「把難驗的列改標 process」必須先改那個數字，改動會出現在 diff 裡。
  **calibration（六支 mutant 全數擊殺）**：① artifact 路徑指向不存在的檔 → 紅；② 宣告一支存在但沒接進 run-all 的 gate → 紅；③ 宣告 owner-gate 但 owner gate 沒有這一列 → 紅；④ 把難驗的列改標 process → 紅（撞上限）；⑤ 從 manifest 刪掉一列 → 紅；⑥ kind=gate 卻沒寫 gate → 紅。基準線與還原後皆綠，manifest byte-identical。
- **驗證者環境沒有 manifest（鐵律 18）**：這 32 支全部在本機 node v24.13.1 跑，而 `docs/self-media/` 被 `/Users/chenkuichen/app/test/.gitignore` 排除，`git ls-files` 看不到任何一支，CI 不跑。runner 檔頭誠實寫了這件事。**它的實際後果是：本報告的每一個 PASS 都只在這台機器上成立。**

---

## 3. U24/U25：能不能誠實關閉？不能。卡在哪一個條件？

### 3a. 我實跑的口徑

價格日 **2026-09-16(Wed)** 官方收盤，獲利窗口 **2026H2–2027H1**，倍數取各檔語料自己寫明的那一個。母體 22 檔 ＝ `latest-comparison.json` 的 9 檔可比倍數模型 ＋ 11 檔已建模但無可比倍數 ＋ 2 檔外部條件橋。

9 檔可比倍數，我直接從 `latest-comparison.json` 重排（不是引用敘述）：

| 排序 | 代碼 | 名稱 | `gap_pct` |
|---:|---|---|---:|
| 1 | 3231 | 緯創 | **+47.05%** |
| 2 | 2344 | 華邦電 | +42.84%（未計 9/16 新 CB） |
| 3 | 2345 | 智邦 | +39.39% |
| 4 | 6781 | AES-KY | +35.64% |
| 5 | 3017 | 奇鋐 | +28.24% |
| 6 | 6213 | 聯茂 | +25.30% |
| 7 | 6442 | 光聖 | +17.08% |
| 8 | 6274 | 台燿 | −3.02% |
| 9 | 1560 | 中砂 | −27.39% |

華邦納入 9/16 兩筆新國內 CB 的全額轉股敏感度後為 **39.30–40.41%**（低緣未達 40%，僅上緣觸線）。

### 3b. 結論與「卡在哪一個條件」

**不靠挑選跨線假設就達 40% 的只有緯創一檔。** 因此不存在任何一組三檔使每檔 ≥40%，U24/U25 無法關閉。

使它不可關閉的**單一條件**是：**「同一價格日 × 同一獲利窗口 × 各檔自己語料寫明的倍數」這三個口徑同時綁死之後，第二名與第三名都落在 39.3–39.4 之間。** 只要放寬其中任何一個——換價格日、換窗口、或替某一檔挑一個比較高的倍數——就能湊出三檔，但那就是為了湊答案而選假設。我不做，也建議不要做。

華邦的 42.84% 與勤誠的 41.13% 各自需要一個尚未發生的條件（CB 轉換條款未定／H2 EPS 要達 H1 的 1.5 倍）。把它們當成已達標，就是把上行情境改稱成功率。

### 3c. 可以上課直接說的白話（已存在於教材，位置如下）

> 我自己的標準是兩到三個月、至少三到五支、每支現股本身要有 40–50% 的空間。**今天照這個標準，湊不滿。**
> 我掃的是全市場 1,975 檔，收斂成 20 個方向，其中 10 家建了同一個窗口的營運模型，今天講 7 家。
> 在這 22 檔裡，不靠挑假設就跨過 40% 的只有緯創一檔（+47.05%）。次高的華邦，把 9/16 那兩筆可轉債全部轉股算進去之後是 39.30–40.41%，低緣還沒到；智邦 39.39%，也沒到。
> 所以我給的是**一個核心席 ＋ 四個條件席**，條件沒成立就撤席，不是五支同等強度。
> 最後一句要一起講：20 個方向裡有 7 個方向我還沒做同窗估值。所以正確的說法是「**我算過的範圍裡湊不滿**」，不是「台股沒有」。沒被算過，不等於算完判輸。

這段話目前的落點：
- **私人講稿**（`奎叔完整備課-2026-09-15.html`）：有「目前五檔裡只有緯創跨過我的同窗門檻」「只有緯創在同一價格日、同一獲利窗口下無條件跨過門檻」「湊不滿」。**講師台上可以直接講。**
- **課後分享包**（`分享教材/after-class.html`）：有「只有緯創在同一價格日、同一獲利窗口下無條件跨過門檻」。
- **課堂投影**（`分享教材/classroom.html`）：有逐檔條件與「一核心、四條件席」「40–50% 是模型條件，不是報酬保證」，**但沒有那句把「我的標準」和「本輪結果」接起來的結論句**。

### 3d. 我試著把那句話加進投影，失敗了，原因要記錄

我確實動手改了 `課堂主稿.json`，在候選籃子那一頁加上「照我自己這條標準，今天湊不滿……」。結果：

```
FAIL  check-shipped-materials.mjs
FAIL  check-final-checklist.mjs
FAIL  check-deck-fits.mjs          ← 這張投影已經放不下更多字
FAIL  check-current-course-sync.mjs
FAIL  check-user-requirements-consistency.mjs
```

`check-deck-fits` 紅表示這一頁在五個視窗尺寸之一已經溢出——**不是我沒寫好，是這張投影沒有空間**。而其餘四支紅代表這個改動會連動：重建全部成品 → 更新 manifest 的 `canonical_sha256`/`bytes` → 重發 VM → 重發 Artifact（Version 55）→ 重跑四路回讀 → 回填所有版本標籤。也就是**一整輪發布**，而且會在課前一天把「已驗證的 V54／R35 VM 同步」換成一個尚未驗證的狀態。

我已**完整還原**：`課堂主稿.json` 與還原前 sha 相同（`becf5700…`），重跑 `build-course-materials.mjs --require-figures` 後所有 canonical asset 與 manifest 逐 byte 相同。

**我的建議（這是產品判斷，交給你決定，不是我擅自砍範圍）**：不要動投影。那句話**用講的**——它已經在你的逐段執行表與私人講稿裡。如果你堅持要上投影，那是一整輪發布，要排在今天之內做完並重跑 32 支，我不建議在課前一天做。

---

## 4. U37／U67：只能現場完成的部分，補成一次做完的步驟

腳本、記錄表與降級方案我逐項看過，**足以讓現場一次完成**，但有兩個洞已補、一個仍在：

- 【已補】E 段沒人檢查（2c）。
- 【已補】填了失敗也算通過（2a）。
- 【仍在】A 段第 5 列「報名數／實到人數／實收費用」的預設格是 `報名：____；實到：____；收費：____人`。舊 `observed()` 會把這串印好的填空線當成「有填」。現在 `_{2,}` 一律判定沒填。

現場一次做完的順序（沿用現有表，我沒有新增表格）：

1. **13:15 前**：走 A 段五列，每列填「實際結果／時間」＋「證據」＋「結論」。結論欄只能寫**明確通過或明確失敗**，不要寫「大致可以」。
2. **開場前**：B 段站到最後一排，五個元素逐項寫「看得到」或「看不到」。**不要寫「看不清楚」**——那是模糊詞，gate 會判失敗（這是刻意的）。
3. **開場前**：C 段四列，第三列（學員帳號）如果 Artifact 維持 private，正確寫法是「第二帳號顯示無權限，符合 private 預期」＋結論「通過」；**不要寫「看不到」**，那會被判成失敗。
4. **遊戲中**：D 段三輪，用教案〈印件 6〉當場填，最後一欄寫**實際**籌碼變化。抄印好的示範線（主力 4→6→8→4 或股民 8→6→4→8）會被 gate 擋掉。
5. **結束後**：E 段八列填實際分鐘數。
6. **回家後**：跑 `node docs/self-media/lecture/新手投資講座/check-owner-requirements.mjs`。U37／U67 會依證據自動翻 CLOSED。

**降級方案（現有，我核對過都指得到東西）**：投影打不開 → 本機 `分享教材/classroom.html`；網路斷 → `講師備援-2026-09-18.pdf` 與 `2026-09-20-逐段執行表-列印版.html`；Artifact 開不了 → 本機 `奎叔完整備課-2026-09-15.html`（與 V54 逐 byte 相等）。

**成功判準**：A 五列、B 五列、C 四列、E 八列都有明確結果，D 三輪四桌全勾且籌碼欄是實際值。任何一格寫失敗，gate 就維持 OPEN——**這是對的，不要為了讓 gate 變綠去改措辭**。

---

## 5. U41：本輪不能關

U41 要的是「修完 MUST 之後，Codex 與 Claude **各自**重跑三維評分的 on-record 收據」。本輪只有我一方。依鐵律 6 與鐵律 12，單方評分不算互評，我也不得代簽。U41 維持 **OPEN**。

我這一方的分數在第 8 節，是 on-record 的一半。另一半要 Codex 讀**這份原文**之後自己寫。

---

## 6. 變更清單、重建指令、預期 gate

### 變更檔案

| 檔案 | 改了什麼 |
|---|---|
| `check-owner-requirements.mjs` | 現場判斷改 fail-closed＋calibration 自檢；示範線改正規化比對；E 段納入 U37；lane 改 raw 優先＋wrapper 雜湊實驗證＋四路檔案互異；U27／U49-U61 由寫死 CLOSED 改成由檔案推導 |
| `check-current-course-sync.mjs` | 新增三份驗收文件的 Artifact 版本標籤／版本 id 綁定 |
| `check-user-requirements-consistency.mjs` | 原本斷言 owner gate 裡要有字面 `status: 'CLOSED'`（＝把該防的事寫成通過條件）；改成要求 U27／U49-U61 的狀態是**算出來的** |
| `check-candidate-board.mjs` | 新增：非 core_base 的 `space_label` 必須帶條件／基準／範圍 |
| `u01-u70-landing-manifest.json`（新檔） | U01–U70 每一列的落點宣告（artifact／gate／receipt／owner-gate／process），process 上限釘在 7 |
| `check-user-requirements-consistency.mjs`（同上） | 新增落點 manifest 驗證：路徑存在、gate 有接進 runner、owner-gate 列真的被 owner gate 覆蓋、process 要寫理由且不得超過上限 |
| `conditional-candidate-basket-20260918.json` | 3661／2376／8210 的 `space_label` 換成出貨頁原句；新增 `label_contract` |
| `2026-09-18-最終清單複核.md` | 六處 Version 51 現況敘述改為 Version 54，V51 明標已被取代 |
| `完整問題清單逐項落地.md` | 四處同上 |
| `2026-09-18-U01-U70逐項對照.md` | 第 9 行 Version 50 → Version 54 |
| `完整備課原生網站-驗收紀錄.md` | `codex-eleventh-review.md` 的懸空引用就地加註已不存在，改指仍在的雙方原文 |

**未改**：`課堂主稿.json` 與全部出貨成品（試改後完整還原，sha 相同）；`current-materials-manifest.json`；VM 與 Artifact（本輪不發布）。

### 重建與驗證指令

```bash
cd /Users/chenkuichen/app/test
node docs/self-media/lecture/新手投資講座/run-all-checks.mjs                 # 預期 31/31 PASS
node docs/self-media/lecture/新手投資講座/run-all-checks.mjs --strict-owner  # 預期 ran 32 / failed 1
node docs/self-media/lecture/新手投資講座/check-owner-requirements.mjs --report-only
#   預期 Open checks: U24-U25, U37, U41, U67
```

**本輪實跑結果**：31/31 PASS；`--strict-owner` 為 `ran: 32, failed: 1`；open 為 `U24-U25, U37, U41, U67`。所有 canonical asset 與 manifest 逐 byte 相同。

---

## 7. 我反駁的地方

### 7a. 反駁 R39／R40 Codex 側發現的「已收口」程度

R39 抓到技嘉摘要列寫成裸 `490／+40.00%`、勤誠條件欄缺「中性情境假設」標示；R40 把這兩處回填 HTML，`native-receipt.json` 記為 `PUBLISHED_AND_VERIFIED`，`lane-verify.json` 的 content audit A–E 五條全 PASS。

**我反駁「這個 class 已經關了」。** 那一輪只修了**出貨面**，沒有修**產生面**：`conditional-candidate-basket-20260918.json` 的 `space_label` 當時仍是裸的 `+40.00%`／`+41.13%`／`+43.02%`，而那份 JSON 才是 canonical。R40 的 content audit 是對 `stripped/lane1-…stripped.html` 做的——它只能證明**這一份產出**誠實，不能證明**下一份**會誠實。依鐵律 11 的 SURFACES 欄，語料層是同一個 class 的另一個 surface，當時零覆蓋。本輪已補（2f）並留下 mutation。

### 7b. 反駁本輪 brief 的第 1 點前提

brief 寫「本輪先修正了 owner gate 對 R40 native receipt 欄位 `source_of_truth`、`body`、`stripped` 的相容讀取，**並未改課程內容**」——前半段對，但那個「相容修正」**讓 gate 變弱了**：它把 `lane.stripped` 排在 `lane.body` 前面，於是 U04/U28 從此都用本機自己切出來的衍生檔比對來源，真正的 raw 讀回一次都沒被驗過（2d）。相容性修好了，鑑別力掉光了。這不是抱怨 brief，是回報：那次修改需要被回頭改，已改。

### 7c. 反駁 brief 的第 2 點措辭

brief 寫「U24/U25 的 3–5 檔 40–50% **目前仍沒有足夠證據**」。我反駁這個措辭。「沒有足夠證據」讀起來像資料還沒收齊；實際是**證據已經收齊，答案是否**。這兩種寫法會讓明天台上講出完全不同的話。矩陣與 owner gate 的現行措辭已經是對的（「這是目前研究結果為否，不是尚未把同一批資料算完」），我建議 brief 這邊也統一。

### 7d. 反駁「31/31 PASS」作為完成度指標

31/31 在我動手前後都成立，但動手前至少有四個綠燈量錯東西（2a、2c、2d、2e）。**PASS 的數量從來不是完成度**，它只是「目前這組斷言沒有被違反」。這一輪的實際教訓是：我補的四條規則，有三條在補上去的當下就抓到了既有的紅（矩陣的 Version 50、8210 的裸標籤、dewrap 從沒跑過）——**新 gate 在 main 上第一次跑就該當成 DISCOVERY**，不該預設它會綠。

---

## 8. 三維度評分（Claude 方，on-record）

### correctness: 7.5/10

支持：四類缺陷都有 file:line 與可重跑的 mutation；U04/U28 的四路 lane 我自己重算過雜湊而不是讀布林值；U24/U25 的排序我從 `latest-comparison.json` 重排而不是引用敘述；投影改動失敗後完整還原並用 sha 驗過。

扣分，三件都是本輪我自己的：

1. **我的修法打掉了守著它的斷言。** 把 U27／U49-U61 從寫死 CLOSED 改成推導之後，`check-user-requirements-consistency.mjs:68` 立刻變紅——它斷言的是 owner gate 原始碼裡要有字面 `status: 'CLOSED'`。那條斷言本身是錯的（把該防的事寫成通過條件），但我沒有事先查誰在讀我要改的那個形狀，是跑出來才發現。
2. **我的 mutation 腳本把受測檔案寫壞了。** heredoc 裡 `new RegExp('\\\\|' + …)` 產生的是 `\\|`，正規表示式讀成「反斜線 **或** 空」，於是 `test()` 恆真、`replace()` 在位置 0 插入，八列含 `undefined` 的垃圾被塞進檔案開頭。有備份、已 byte-identical 還原，但那一輪 E 段的結果是無效的，我是靠讀檔頭才發現，不是靠斷言。
3. **我對投影缺口的第一版判斷過重。** 我先寫下「投影沒有寫只有緯創跨門檻」，實際逐段讀過之後才確認投影有逐檔條件與「一核心、四條件席」，缺的只是一句結論句。差別很大。

### coverage: 8.5/10

支持：U01–U70 全列看過並分成 1a/1b/1c/1d 四類；31 步的不涵蓋面列了七項（2a–2g）並補了七項中的六項＋本輪追加的落點 manifest；U24/U25 走完整個母體；70 列落點現在每一列都有可反證的宣告，六支 mutant 全殺。

扣分：

1. **投影那句結論句沒有落地**，我只給了建議與失敗原因（3d）。這是產品判斷，要你決定，但它確實是一個沒關的洞。
2. **U41 結構上只有一半**，另一半不在我手上。
3. **驗證者環境沒有 manifest（鐵律 18）**：我全程在本機跑，沒有輸出環境 freeze，也沒有辦法輸出——這些檔案全部在 gitignore 內，沒有任何 gate 讀得到我的環境。
4. **`process` 那 7 列我是一個人分類的**，沒有第二方複核。分類錯一列（把其實有成品的列標成 process）就是靜默的覆蓋損失，而 gate 只擋數量成長、不擋分類品質。

### regression-safety: 9.0/10

支持：新規則四條全部雙向 calibration（基準綠 → mutant 紅 → 還原綠）；所有出貨 bytes 未變，manifest 未動，VM／Artifact 不需要重發；現場記錄表與課堂主稿各自用 sha 驗過還原；新 gate 有綠的路（誠實填滿的表會 CLOSED），不是焊死。

扣分：`conditional-candidate-basket-20260918.json` 的 `space_label` 我改成「出貨頁面裡的原句」，等於把 JSON 的正確性綁在 HTML 的措辭上——哪天 HTML 改字，`check-candidate-board` 的 `text.includes(label)` 會紅。那是 fail-closed，方向對，但它是一個新的耦合，我沒有替它留說明。

---

## 9. verdict

**verdict: NO-GO**

理由（鐵律 6：三維度全部 10.0 才算，9.x 不算）：

- `correctness: 7.5/10`
- `coverage: 8.5/10`
- `regression-safety: 9.0/10`

要到 10/10 的具體修法，按我建議的順序：

1. **【coverage】**（本輪已做，待複核）落點 manifest 的 7 列 `process` 分類需要第二方逐列複核；分類錯一列是靜默的覆蓋損失，數量上限擋不到。
2. **【correctness】** 把 `check-user-requirements-consistency.mjs` 裡其餘「斷言原始碼含某字面字串」的規則全部掃一次——第 68 行不太可能是唯一一條把「寫死」當成通過條件的。
3. **【regression-safety】** 替 2f 那條新耦合寫下說明，或改成綁 `space_label` 的**結構**（必須帶條件詞）而不綁**逐字內容**。
4. **【coverage / U41】** 這份原文交給 Codex，由它自己讀完後寫它那一半的三維評分與反駁。**不要讓我轉述它的結論。**
5. **【產品判斷，要你決定】** 投影要不要加那句結論句。加＝一整輪重建與重發；不加＝用講的，講稿裡已經有。

**維持 OPEN 的四項**：`U24-U25`（研究結果為否，不是缺資料）、`U37`（真人／投影／真機／跨帳號未測）、`U41`（缺 Codex 那一半評分）、`U67`（真人四桌未彩排）。

我沒有改寫任何歷史收據，沒有把外部目標價或未校準倍數寫成報酬保證，也沒有把真人／投影／跨帳號寫成完成。
