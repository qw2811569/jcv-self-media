# Claude 獨立複審｜9月20日課程完整清單是否真的逐項完成

唯讀複審。沒有 commit／push／部署，沒有改任何教材或 gate。
觀測窗：2026-09-19 16:56–17:00（本機時間）。**這棵樹在我複審期間仍在被編輯**，下面每條都標了我觀測到的檔案狀態與 mtime；`課堂主稿.json`、`current-materials-manifest.json`、`分享教材/after-class.html`、`奎叔完整備課-2026-09-15.html` 都在 16:56:19 被重建過，`完整備課網站驗收/完整問題清單逐項落地.md` 在 16:56:01 被改過（之後又長到 132 行）。

---

## 0. 最重要的一條：現在這棵樹的 gate 是紅的，而文件宣稱 41/41 PASS

我實際跑了（唯讀，兩支都不寫檔）：

```
node check-content-seams.mjs          → PASS（exit 0）
node check-current-course-sync.mjs    → AssertionError: current receipt carries exact local hashes
                                        (check-current-course-sync.mjs:55)
```

`完整問題清單逐項落地.md:121`（§驗收範圍第一條）現在仍寫著：

> `node docs/self-media/lecture/新手投資講座/run-all-checks.mjs`：41步中41步 PASS；……本機 R47 與 Artifact R47 已逐 byte 相符，`publish_drift` 已清空

三處與現況不符，逐條給來源：

1. **41/41 PASS 現在是假的。** `run-all-checks.mjs` 的步數確實是 41（`grep -c "^ \['" run-all-checks.mjs` = 41），但其中 `check-current-course-sync.mjs` 這一步現在會 throw。這不是 flake，是真實漂移：16:56:19 的重建把 `分享教材/after-class.html` 改成 `f30fca05…`／2,079,942 bytes、`奎叔完整備課-2026-09-15.html` 改成 `5d73fbdf…`／2,215,559 bytes，而 `receipts/course-hub-20260919-r48/live-http-r48-reread.json` 裡封存的仍是發布當時的 `ce330fea…`／2,079,878。
2. **`publish_drift` 已清空 是假的。** `current-materials-manifest.json`（mtime 16:56:19）現在帶著
   `"publish_drift": {"status":"LOCAL_AHEAD_OF_PUBLISHED", …}`，內含 `after_class` 與私人講稿兩筆待重發。manifest 本身是誠實的——不誠實的是引用它的那句文字。
3. **「本機 R47 與 Artifact R47 已逐 byte 相符」也是假的。** manifest `private_artifact.published_source_sha256` = `5d037457…`／2,215,489，本機現在是 `5d73fbdf…`／2,215,559。差 70 bytes，就是那幾處「無條件→基準假設下」的字改。

這正是使用者這次點名的病：**成品已經動了，宣稱沒有跟著動。** 不是文字寫得不夠謹慎，是同一份文件同時是「聲稱 PASS 的人」和「被 PASS 保護的人」。

### 0b. 而且守這句話的 gate 看不到它

`check-current-course-sync.mjs:209-213` 的註解寫得非常清楚，它就是為了抓這件事而生的：

> 實測：行動包、現場記錄表、逐項落地都寫著「Artifact Version 55 已承載 R47／publish_drift 已清空」，manifest 卻是 published_content_release=R46、publish_drift=LOCAL_AHEAD_OF_PUBLISHED，48 條照樣全綠。

但它的掃描視窗由 `currentSliceOf()`（同檔 224-228 行）決定：

```js
const markers = ['## 歷史互審', '## 歷史收據', '# 歷史收據'];
const cut = markers.map(m => text.indexOf(m)).filter(i => i>=0).sort((a,b)=>a-b)[0];
return cut === undefined ? text : text.slice(0, cut);
```

`完整問題清單逐項落地.md` 的第一個 `## 歷史互審` 在**第 13 行**，全檔 132 行。也就是說這支 gate 只看得到 12 行，**91% 的檔案在偵測面之外**，包括：

| 行 | 標題 | 是不是現行完成宣稱 |
|---|---|---|
| 64 | `## 已落到課程成品` | 是（整張完成表） |
| 107 | `## 尚需外部證據，不能用文字假裝完成` | 是（含三處 **已落地**） |
| 119 | `## 驗收範圍` | 是（就是上面那句 41/41＋已清空） |
| 126 | `## 本輪語意缺口：估值不能稱為無條件` | 是（本輪新增的閉環聲明） |

白話講：**這支 gate 當初就是為了抓「驗收範圍那句話」而寫的，而那句話現在住在它掃不到的地方。**它抓得到的只剩第 3 行那句（`均已重發並逐 byte 回讀`／`publish_drift 已清空`，命中 `DRIFT_CLEARED` regex，232 行）——但這次連那條都沒跑到，因為 55 行的 receipt hash 斷言先 throw 了，fail-fast 讓後面 180 行檢查整段沒執行。

**建議（不是我來改）：** `currentSliceOf` 的模型錯了。它假設「歷史段在檔尾」，但這份文件是歷史段夾在中間。要嘛改成逐段判斷（只跳過 `## 歷史*` 到下一個同級標題之間），要嘛在 gate 裡加一條「切掉後的長度必須 ≥ 全文 N%」的 vacuous guard——否則任何人把一個 `## 歷史互審` 往上搬，整份文件就自動退出偵測面，而且會印綠。

---

## 1. 逐條回應使用者的三個初判

### 初判 ①「清單現行段有 R47 六路／R48 七路混用」→ **已被修掉，但修法留了個疤，而且原始診斷不準**

- **原始診斷不準**：六和七各自都對，不是混用。`receipts/course-hub-20260919-r47/live-http-r47-reread.json` 的 `routes.length` 就是 **6**（course-hub, arrival, classroom, after-class, market-observer, pen-market-game）；`receipts/course-hub-20260919-r48/live-http-r48-reread.json` 是 **7**（多了 valuation-ai-ccl.html）。第七條是 R48 才新增的（manifest `release_note`：「VM 最新原子部署為 R48，新增 Podcast 三把尺小教室與課程總入口連結」）。真正的缺陷不是數字打架，是**那一列引用的收據和它寫的輪次不是同一個**：manifest `public_release_receipt` 一直指向 r48 收據，列上卻寫 R47 六頁。
- **已被修**：16:56:01 那次編輯已把第 111 行改成「R48 原子發布與七頁 HTTPS 回讀已完成」，第 115 行也誠實拆成「VM公開七頁；其中六頁在 R47 有390×844手機模擬收據」。這個拆法是對的。
- **疤**：同一次編輯在第 121 行留下 `R48 VM（內容 R47）（內容 R47）` —— 括號重複一次。看得出是機械替換（把舊字串 `R47 VM` 換成 `R48 VM（內容 R47）`，而該處原本後面就已經接了一個「（內容 R47）」）。無害但是它是「替換沒回讀」的指紋，同一次替換動到幾處就值得逐處回讀一次。

### 初判 ②「五檔條件候選符合3–5檔40–50%，和僅一檔基準跨線矛盾」→ **反駁。現行文本沒有這個矛盾**

我找不到任何一處把五檔講成符合門檻。相反，每一層都主動拆開 headline 與基準：

- `課堂主稿.json` 的 `candidateAuthority` 是**資料結構層就分開的**：每列同時有 `pct`（headline）與 `baseSpacePct`（基準）＋ `spaceBasis`（這個基準是什麼）。五檔的 headline 分別是 47.05／42.84／43.02／40.00／41.13（都 ≥40），基準是 47.05／39.30／14.41／39.14／29.39（**只有緯創跨線**）。
- 投影片（`分享教材/classroom.html`，〈籃子〉那張）原句：
  > 本輪先把五檔放到同一張桌：**緯創+47.05%** 是核心同窗基準；**華邦+39.30–40.41%** 要等CB轉換價；**世芯+43.02%** 要等25倍研究定價（20倍只有+14.4%）；**技嘉外部情境+39.14–40.00%**……**勤誠基準+29.39%／上行情境+41.13%**
  五檔有四檔在同一句裡就把基準值講出來了。
- 課後頁另有一句直球：「因此本輪沒有『三到五檔兩三個月能達四成』已被證實這回事。」
- `完整問題清單逐項落地.md` 最後一行：「目前尚未滿足3–5檔基準情境均達標的要求，條件席不能算作完成。」

Codex 的 findings 也說「末句稱五檔符合門檻與前面 partial 矛盾」——**這條我一起反駁**：末句（第 123 行）寫的是「尚未滿足」，不是「符合」。請 Codex 貼出他讀到的原句與行號；我在 16:56 之後的檔上逐行讀過，沒有那句。

**真正殘留的風險（比原判小、但是真的）：** 五檔中只有 **緯創** 在〈籃子〉那張投影片上是裸的 `+47.05%`，沒有配一個「換個倍數會怎樣」的數字，其餘四檔都配了。緯創的 12 倍敏感度（215.29 元／+17.6%）確實存在，但只在課後頁與私人講稿各出現 4 次，**不在那張投影片上**。唯一撐著「核心」兩個字的那一檔，是台上唯一沒有被當場壓測的那一檔。

### 初判 ③「教材的『無條件跨40%』易讓人理解為沒有估值假設」→ **判斷正確，但已經在我開始讀之前被修掉了**

現況（16:56:19 重建後）：`無條件` 在 `課堂主稿.json`、`分享教材/after-class.html`、`分享教材/classroom.html`、`奎叔完整備課-2026-09-15.html`、`分享教材/valuation-ai-ccl.html`、`分享教材/market-observer.html` 全部 **0 次**。`candidateAuthority[0].note` 現在是「唯一**基準假設下**跨 40% 的同窗核心基準」。`基準假設下` 在主稿 5 次、課後頁 2 次、私人講稿 3 次。

**我確認 Codex 這條原始發現成立**（他指的 `sections[2].stageHtml`＝sectors、`extensions[28]`＝tiered-decision-table、`extensions[31]`＝full-90min-runbook、`candidateAuthority[0].note`，index 我逐一數過，對得上），他的算術也對：17.9406 × 12 = 215.29，對 183 元是 +17.64%。

**我獨立驗過閉環的鑑別力（鐵律 11 說實作者不得自證）：** `check-content-seams.mjs:60-63` 的斷言是

```js
for (const [name, text] of Object.entries({master: JSON.stringify(master), privatePage, ...pages,
  recompute: read('recompute-candidate-space.mjs')})) {
 assert.doesNotMatch(text, /無條件(?:跨|達標)/, `${name}: valuation threshold cannot be described as unconditional`);
}
```

`pages` 在第 53 行是 `{classroom, after}`。所以偵測面是 **master ＋ 私人講稿 ＋ 投影頁 ＋ 課後頁 ＋ recompute 五面**，涵蓋 Codex 在 §126 SURFACES 欄列的每一面。他寫「投影頁本輪未命中該原句」，我確認投影頁確實 0 次，**而且 gate 有掃它**——所以之後有人在投影片寫回「無條件」也會被擋。這條閉環我判定**有牙**。

**但 MUTATION_EVIDENCE 那一欄我不能替他簽。** 本次 brief 明令唯讀不改教材，我沒有把「基準假設下」改回「無條件」實跑一次。所以 §126 的 MUTATION_EVIDENCE 目前仍是**實作者自證**，鐵律 11 的「mutation 證據由另一方驗」尚未滿足。要關掉這欄，需要有人在非 Codex 的手上重跑一次還原→變紅→還原→變綠。我可以做，但需要授權改教材 bytes（會再還原）。

---

## 2. 回應 Codex findings #2（〈錢經過哪幾手〉單一串列）

**部分同意，但他的定位偏了，正確的定位更嚴重。**

原句（`課堂主稿.json` → `sections[id=sectors].slide[4]`）：

> **錢經過哪幾手** ｜ 雲端業者 → 緯創 → 智邦 → 奇鋐 → 聯茂 → 光聖 → AES-KY ｜ 分成七段，**不等於七個獨立的需求**：多數靠同一批資本支出吃飯。華邦不在這條路上，它靠報價週期。

- **不同意 Codex 的「現有主稿沒有證明此交易關係」**：這張投影片沒有宣稱交易關係。它的內文已經先自己否認了——「分成七段，不等於七個獨立的需求：多數靠同一批資本支出吃飯」。用「沒有證明」當理由會被正確反駁掉。
- **真正的缺陷是這副牌自己的箭頭文法打架。** 同一套投影在七格因果鏈那張明文教學員：「**箭頭唸成「所以」，不是「所以會漲」**」（`分享教材/classroom.html` 現場可查）。學員被教會箭頭＝「所以」之後，看到 `緯創 → 智邦 → 奇鋐` 就會唸成「緯創，所以智邦」。**同一個符號在同一副投影裡被賦予兩種互斥語意**，而第二種從沒被宣告。
- **標題本身也和內文打架。** 「錢經過哪幾手」的「經過…手」在中文裡就是依序轉手；內文卻說「同一批資本支出」。標題講串聯，內文講並聯，而台下先讀到的是標題。
- **修法建議（比 Codex 的更小）**：不必重畫成平行環節（那會犧牲「錢從哪來」的敘事）。把箭頭換成分叉符號或直接改標題成「同一筆錢，分到哪幾段」，並在該張加一句箭頭語意宣告即可。若要做成可反證，`check-content-seams.mjs` 可加一條：投影片內只要出現 `→` 串接且不在已宣告的因果鏈 id 內，就要求同一張帶有箭頭語意說明。

---

## 3. 三個額外的實際成品缺口

只列成品層、可指到檔案與行的；不列「要去現場測」「要跨帳號開」這種外部待辦。

### 缺口 A ── 20 方向表把 Q4 印成一個分數，卻沒印那個分數在指什麼（直接命中「讀者看不看得懂為何 Q4 優先」）

`課堂主稿.json` → `extensions[id=all-sector-decisions]` 的表頭是：

```
細方向 | 具名比較與評分代表案例 | 一句話問什麼 | 證據層級 | 研究支持度輪廓
```

每列的 Q4 只以分數形式出現，例如：

- ODM／伺服器：`需求2 · 盈利證據2 · Q4催化2 · 現價估值2 · 證據完整1`
- 高速交換器：`… Q4催化1 …`
- 散熱：`… Q4催化2 …`

**沒有任何一欄寫出「Q4 要看的那件事是什麼」。** 而 `extensions[id=scoring-method]` 的評分尺明白寫著 2 分的定義是「**有具名事件與可核對時點**」。所以拿到 2 分的方向，按定義一定存在一個具名事件——但那個事件在成品上**一次也沒印出來**。讀者看到 `Q4催化2` 完全無法：(a) 知道年底要查什麼，(b) 檢查這個 2 分給得對不對。

那些事件是**存在的**，在 `docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r18-direction-evidence-matrix-20260918.md`（15,825 bytes，2026-09-18），它有一整欄叫「Q4查證與失效條件」，逐列寫得很好，例如第 1 列：

> 看Q3毛利／歸母比例與Q4平台交貨，確認營收增加有沒有留下股東獲利。失效：營收增加但毛利或歸母比例下降，模型即下修。

**但這份檔學員拿不到。** 它不在 `canonical_assets`，不是 VM 的七條路由之一。`分享教材/after-class.html` 裡只有一處提到它，而且是**純文字、沒有 `href`**：「原始收據：proof-extension/r18-direction-evidence-matrix-20260918.md」。對打開課後頁的學員來說，那行字等於不存在。

`完整問題清單逐項落地.md:88` 把「把20方向一次列出，每個簡短問題與評分」判為「可照做」，理由包含「另有 R18 20方向證據矩陣逐列寫需求、台灣角色、瓶頸、財務、Q4與失效」——**拿一份沒出貨的檔當出貨證據**。這一列應該退回部分完成。

最小修法：把 r18 的「Q4查證與失效條件」欄併進 `all-sector-decisions` 表（多一欄），或把 r18 本身加進 `canonical_assets` 發成第八條路由並在課後頁做成真連結。

### 缺口 B ── 「為什麼是 Q4」的那句取捨，一次也沒上過投影片

整套教材裡真正回答「為何 Q4 優先」的是這一句：

> **我寧可排一個空間較小、但年底驗得到的，也不排一個空間較大、但分母還會動的。** 這就是取捨本身，不是誰比較厲害。

出現次數（`grep -c '年底驗得到'`）：

| 檔 | 次數 |
|---|---|
| `分享教材/after-class.html` | 1 |
| `奎叔完整備課-2026-09-15.html` | 1 |
| `分享教材/classroom.html` | **0** |

投影片上 `Q4` 總共只出現 **1 次**（課後頁 12 次、私人講稿 25 次），而那唯一一次是七格因果鏈的第⑦格「Q4哪天驗」＋「第⑦格才是重點：年底哪一天我會知道自己錯了？」——那是**方法論的提問**，不是**選股取捨的理由**。

所以現場的 150 分鐘裡，台下看到的是：三條主線勝出（有講，投影片把 1,975→60→34→20→10 的漏斗講得很好）、五檔候選的空間數字（有講）、而**「為什麼標準是年底能驗、而不是空間最大」這個把前兩者接起來的判準，只有講師手上那份講稿有**。講師照念得出來，但它不在任何一張投影片上，也就不在任何學員帶得走的東西上（課後頁有，但那是散在長文裡的一句，不是一張卡）。

這是使用者原始要求「不能只科普、要說清楚為何選這三條」的**最後一哩**：產業層的「為何是這三條」已經做完了（`sectors` 有四個判準），時間層的「為何是這個窗口」沒有對應成品。

最小修法：把這句做成〈籃子〉那張投影片的收尾句，或獨立一張「兩把尺：空間大 vs 驗得到」。

### 缺口 C ── 第七條路由 `valuation-ai-ccl.html` 是孤兒：沒人連得到、沒進清單、沒有手機收據

這是 R48 新增、已經在 VM 上跑的正式路由（`manifest.canonical_assets.valuation_ai_ccl`，64,740 bytes，`vm_route_sha256` 已逐 byte 回讀）。但：

1. **入站連結只有一條**。`分享教材/course-hub.html` 有 `href="valuation-ai-ccl.html"`。`after-class.html`、`classroom.html`、`奎叔完整備課-2026-09-15.html` 各 **0 次**。學員如果從課後分享包進來（那是最主要的分享路徑，Lily 轉傳文案與 LINE 海報導的都是課後包），永遠到不了這一頁；講師讀自己的講稿也不會知道它存在。
2. **它不在完整清單裡**。`valuation-ai-ccl` 與「三把尺小教室」在 `完整問題清單逐項落地.md` 與 `2026-09-18-U01-U70逐項對照.md`（111 行）中 **0 次命中**。唯一提到它的是 `2026-09-19-完整清單收口回報.md:43` 的連結列表。一份號稱 70 列逐項對照的清單，漏掉一整頁已出貨教材。
3. **它沒有手機收據**。見缺口 D。

### （順帶，不算在三個裡）缺口 D ── 手機收據掛著 R47 的名，實際是 R46，而且 3/6 頁量的是已經不出貨的 bytes

`完整問題清單逐項落地.md:114` 與 `:115` 兩處都寫「**R47** 的 VM 390×844手機模擬另有回讀收據」。manifest 指的收據是 `receipts/course-mobile-20260919-r46/live-mobile-r46-reread.json`，檔內第一層就是 `"round":"course-mobile-20260919-r46","release":"R46","source_release":"R46"`，時間 `2026-09-19T05:51:23Z`。

更實質的是它量到的 bytes 已經不是現在出貨的東西：

| 路由 | 手機收據 sha256 | 現行 canonical sha256 | 相符 |
|---|---|---|---|
| course-hub | `4c6c1018…` | `fc38f6a4…` | ✗ |
| classroom | `7c1b8b9d…` | `4e12b450…` | ✗ |
| after-class | `b1987478…` | （16:56:19 後）`f30fca05…` | ✗ |
| arrival | `9e80d5a3…` | `9e80d5a3…` | ✓ |
| market-observer | `ed249ca9…` | `ed249ca9…` | ✓ |
| pen-market-game | — | `5fd26976…` | 見收據 |

也就是六頁裡有三頁（含兩頁最重的 classroom／after-class）的 390×844 結論來自別的 bytes，第七頁 valuation-ai-ccl 則從來沒被量過。manifest 的 `mobile_emulation.status` 老實寫了 `PASS_WITH_GAME_WIDTH_WARN`、`last_verified: 2026-09-19`，但沒有記 `source_release`，所以引用它的文字就自然把它講成「現行」。

建議：`mobile_emulation` 加一個 `measured_sha256` 欄（逐路由），並讓 `check-current-course-sync` 比對它與 `canonical_sha256`——不符就退回「手機模擬過期」。這是可機械化的，符合鐵律 15。

---

## 4. 我沒有做、也不宣稱的事

- 沒有跑完整 `run-all-checks.mjs`（41 步含建置類步驟，會寫檔；brief 是唯讀）。我只跑了兩支確定不寫檔的：`check-content-seams.mjs`（PASS）與 `check-current-course-sync.mjs`（**FAIL**）。所以「41 步裡現在有幾步紅」我不知道，我只知道**至少 1 步紅**，因此 `41步中41步 PASS` 這句現在不成立。
- 沒有驗證 VM 或 Artifact 的線上狀態（沒有 SSH、沒有 HTTP 回讀、沒有開 Artifact）。上面所有 VM／Artifact 的判斷都只來自本機 manifest 與封存收據，這是 static-diff 方法論，不是 live 證據。
- 沒有做 §126 的 mutation 複驗（需要改教材 bytes）。
- 這棵樹在我讀的時候還在變。我的結論綁在上面標的 mtime；若之後 Codex 或使用者再改，請以檔案現況覆蓋我的引述。

---

## 5. 建議的處置順序

1. **先把 §0 的三句假宣稱改掉或把樹補齊**（重發 VM＋Artifact 讓 drift 真的清空，二選一）。在 `check-current-course-sync.mjs` 變綠之前，這份清單不該對外說「完成」。
2. **修 `currentSliceOf` 的掃描視窗**（§0b）。這是本輪最大的結構性破口：不修的話，下一次同類假宣稱一樣會躲在第 13 行之後印綠。
3. **缺口 A 與 B**（20方向的 Q4 欄、投影片的取捨句）——這兩個才是使用者問「讀者看得懂為何 Q4 優先嗎」的正面答案，目前答案是看不懂。
4. **缺口 C**（`valuation-ai-ccl` 進清單、進課後頁連結、進 U01–U70 矩陣）。
5. **缺口 D** 的 `measured_sha256` gate。
6. 第 121 行的 `（內容 R47）（內容 R47）` 重複括號。
7. §126 的 MUTATION_EVIDENCE 由非 Codex 的一方重跑（我可以做，需要改 bytes 的授權）。

---

## 附錄｜17:00:27 再驗（樹在我寫完後又動了一次）

`課堂主稿.json` 與 `current-materials-manifest.json` 在 **17:00:27** 又被重建一次。我把上面每一條會被影響的事實重量了一遍：

| 事實 | 16:56 觀測 | 17:00:27 重測 | 結論 |
|---|---|---|---|
| `check-current-course-sync.mjs` | FAIL `current receipt carries exact local hashes` | **同一條 FAIL**（exit 1） | §0 成立，且不是暫態 |
| `manifest.publish_drift.status` | `LOCAL_AHEAD_OF_PUBLISHED` | **仍是** `LOCAL_AHEAD_OF_PUBLISHED` | §0 第 2 點成立 |
| `private_artifact.published_source_sha256` | `5d037457…` | 仍是 `5d037457…`（發布端沒動） | — |
| 本機 `奎叔完整備課-2026-09-15.html` | `5d73fbdf…` | `255002f9…` | 與已發布的差距**又拉開一次** |
| 本機 `分享教材/after-class.html` | `f30fca05…` | `db16cb8d…` | 同上 |
| `無條件` 出現次數（主稿／投影頁） | 0／0 | **0／0** | 初判③ 的修正沒有被回退 |

**行號更正：** `完整問題清單逐項落地.md` 在 16:58:30 於檔首多了 2 行，所以我在 §0 寫的「第 3 行」現在是 **第 5 行**（那句 `均已重發並逐 byte 回讀，publish_drift 已清空`）。全檔仍是 132 行，其餘錨點未漂：`## 歷史互審` 仍在 **13**、`## 已落到課程成品` 在 **64**、`## 尚需外部證據` 在 **107**、`## 驗收範圍` 在 **119**、`41步中41步 PASS` 那句在 **121**（重複括號 `（內容 R47）（內容 R47）` 仍在）、`## 本輪語意缺口` 在 **126**。

所以 §0b 的結論不變而且更尖銳：`currentSliceOf` 在第 13 行切斷，**132 行裡有 120 行（91%）在偵測面外**；而且檔首每多插一行，落在窗內的比例就再縮一點。

**這也是一個獨立的觀察：** 連續兩次重建都讓本機生成物離已發布版本更遠，而 `publish_drift` 一直誠實地記著；真正沒跟上的一直是 `完整問題清單逐項落地.md` §驗收範圍那句話。這支持 §5 的處置順序——先讓宣稱與樹一致，再談完成。

---

# 附錄二｜回應 Codex followup（2026-09-19 17:05–17:25 本機時間）

授權範圍：可還原 mutation（`finally` byte-restore），不改持久教材、不 commit／push／deploy。觀測基準是 **17:02 重建後**的樹：

```
課堂主稿.json                      d3c128574f8560bb2e1fe323c8e2bc5968f9f1cd143cf29b91aced80caea5864
分享教材/classroom.html            797956cf7f9efa77816588b9e55bb28e470b916bb1332cb496e4b338051ca1ab
分享教材/after-class.html          d56068f8aa96ff9f066513a203e647ca17ec9494a5752cf035c80e1fb403b910
奎叔完整備課-2026-09-15.html        17f382b67f662e12890198ba4a15afff62ea93bd2aa44ccbc13a7665ea650578
recompute-candidate-space.mjs     df59cdb2297a7cfca405b73df8ce8b0c49222c946e350ec834681dec4e89021b
```

收工時這五個 sha256 **完全相同**（mutation harness 逐支 `finally` 寫回原始 Buffer 並比對 sha，全部 `restoredShaMatches: true`）。

---

## A. 缺口 B：Codex 反駁成立，我撤回。錯在我的量法，不在樹漂

**我錯了，而且不是「讀到舊版」這種可以推給時序的錯。**

我寫「投影片上 `Q4` 總共只出現 **1 次**（課後頁 12 次、私人講稿 25 次）」。這三個數字是 `grep -c` 的輸出——**`grep -c` 數的是「含有該字串的行數」，不是出現次數**。`classroom.html` 全檔只有 6 行（產生器不換行），所以 445 次出現全部擠在同一行，被我印成「1 次」：

| 檔 | `grep -c`（行） | `grep -o \| wc -l`（真實次數） |
|---|---|---|
| `分享教材/classroom.html` | 1 | **445** |
| `分享教材/after-class.html` | 12 | 463 |
| `奎叔完整備課-2026-09-15.html` | 26 | 481 |

第二個錯獨立於第一個：我拿**字面字串**`年底驗得到`去搜投影頁，得 0，就宣告「這句取捨一次也沒上過投影片」。投影頁的那句是**換句話說**的版本，不帶「年底」——

`課堂主稿.json` → `sections[2].slide[3]`〈順位判準：三個不同的問題〉：

> 奇鋐28.24%排在華邦「未計新CB」42.84%前面：奇鋐的Q2毛利是已發生、**液冷Q4交貨十一月就核對得到**；華邦的舊42.84%建立在8倍假設上；納入新CB後是39.30–40.41%，而且新CB讓分母還會變。
> **寧可排一個空間較小但驗得到的。**

我實測 `分享教材/classroom.html` 含 `寧可排` 1 次、`液冷Q4交貨十一月就核對得到` 1 次、`順位判準：三個不同的問題` 1 次——**這張投影確實出貨了**。

**而且這不能推給樹在動。** 我用 `git show HEAD:./課堂主稿.json` 取 R17 baseline（`ef8fcbc chore(course): record R17 course source baseline`，遠早於今天所有編輯）重數：

```
sectors.slide[3]  Q4=2  寧可排=1
sectors.slide[6]  Q4=2      (緯創：「Q4只盯一件事：每100元營收留給股東多少。」)
sectors.slide[8]  Q4=2      (奇鋐：「ASIC水冷Q4大批量（公司展望）」＋失效先看)
sectors.slide[2]  Q4=2 / slide[11] Q4=1
baseline 主稿 Q4 總數 118
```

**Codex 點的 slide[3] 與 slide[6]／slide[8] 在我複審之前就在了。**我沒有 strip，也沒讀到截斷文件——我是用一個零鑑別力的量法（行數）配一個過窄的錨點（完整字面句）去證明「不存在」，而零覆蓋長得跟真的不存在一模一樣。這正是本 repo memory 裡 `formatter 拼出來的 pattern 從沒命中過` 那一類，我自己踩了。

**§3 缺口 B 撤回。**剩下的殘留比原判小很多，我把它降級成用字建議、不是缺口：投影版少了「**年底**」兩個字與對照的後半句（「也不排一個空間較大、但分母還會動的」），所以台上那句是「驗得到」而不是「年底驗得到」；但同一張的 body 已經用奇鋐十一月交貨 vs 華邦分母會變把時間窗講具體了，讀者看得懂為何 Q4 優先。要不要補那兩個字是文案取捨，不是完成度缺口。

---

## B. 五檔末句：程序上你對，我不該拿修完的樹反駁修前的發現；但那一刻的 bytes 兩邊都拿不出來

接受你的程序指正：我在 §1-② 直接說「請 Codex 貼出他讀到的原句與行號；我逐行讀過，沒有那句」，那是拿**後讀到的狀態**去否定**你觀測時的狀態**，方法錯了。

但 `git diff` 這次救不了任何一方，我實查過：

- `完整備課網站驗收/完整問題清單逐項落地.md` 只有兩個 commit：`ef8fcbc`（R17 baseline）與 `c441e43 docs(course): align final audit with open gates`。`git show HEAD:` 取出的版本末段是「所有『目前只有緯創達到基準40%』的說法都保留……」——**也沒有「五檔符合門檻」那句**。
- 工作樹的該檔 mtime 是 **16:58**，`codex-findings.md` 的 mtime 是 **16:59**。也就是說你寫 findings 時，磁碟上的 bytes 已經跟我 17:00 讀到的**完全一樣**；你描述的是 16:58 之前那一版，而那一版沒有進 git，也沒有留副本。

結論：**你的原始觀測我無法複驗，也無法反駁**；我撤回「請你貼行號否則不成立」這個語氣，改成事實陳述——現行末句（第 123 行）是「目前尚未滿足3–5檔基準情境均達標的要求，條件席不能算作完成」，方向正確。

流程修正（給雙方，下一輪就用）：**findings 記「現行狀態」時，同一段要貼原句＋行號＋當下檔案 sha256**。修完再寫的 findings，句子要標「（已於 16:58 修正，原句為 …）」。否則觀測與修法在同一個人手上發生，證據就在兩次寫檔之間蒸發，複審方只能在後驗的樹上打空氣。

---

## C. 無條件 guard 的 MUTATION_EVIDENCE：我這一方跑完了，五個 surface 全殺

鐵律 11 要求 mutation 證據由非實作者驗。harness：`.tmp/course-completion-audit/unconditional-mutation.mjs`（唯讀之外只做可還原寫入，每支 `finally` 寫回原始 Buffer）。

**基準線先驗綠**（基準線紅的話每支 mutant 都會像被殺）：`check-content-seams.mjs` exit **0**。

| # | surface | 改的檔 | 注入 | 錨點命中 | 檔案真的變了 | gate | 結果 |
|---|---|---|---|---|---|---|---|
| 1 | master | `課堂主稿.json` | `基準假設下跨 40%`→`無條件跨 40%` | 2 | ✓ | exit 1 | **KILLED**：`master: valuation threshold cannot be described as unconditional` |
| 2 | privatePage | `奎叔完整備課-2026-09-15.html` | `基準假設下`→`無條件跨` | 3 | ✓ | exit 1 | **KILLED**：`privatePage: …` |
| 3 | after | `分享教材/after-class.html` | `基準假設下`→`無條件跨` | 3 | ✓ | exit 1 | **KILLED**：`after: …` |
| 4 | classroom | `分享教材/classroom.html` | `是核心同窗基準`→`無條件跨40%的核心同窗基準` | 1 | ✓ | exit 1 | **KILLED**：`classroom: …` |
| 5 | recompute | `recompute-candidate-space.mjs` | `基準假設下`→`無條件達標` | 5 | ✓ | exit 1 | **KILLED**：`recompute: …` |

每支都另外斷言三件事，避免「沒跑也印 passed」：`anchorHits > 0`（replace 不是 no-op）、`forbiddenPresentAfterMutation === true`（禁字真的進檔了）、還原後 `gateGreenAfterRestore === true`。收尾 `FINAL GATE exit 0`。

第 4 支特別值得記：**投影頁本輪雖然沒有原句，但 gate 掃得到它**——我是硬塞一個 `無條件跨40%` 進 `classroom.html`，它照樣紅。所以「之後有人在投影片寫回無條件會被擋」不再是我上次的推論，是實測。

**一個必須誠實標出的邊界：** `run-all-checks.mjs` 的第 1 步是 `build-course-materials.mjs`（從主稿重建所有產出物），`check-content-seams.mjs` 是第 17 步。所以在**全套 runner 裡**，手改生成頁的 mutant 會先被重建洗掉——真正有約束力的是 master 那一面（第 1 支），生成頁那三支證明的是「單跑這支 gate 時它掃得到那三個檔」。兩者都真，但不是同一句話，不要混報。

另外更正一個可能被誤讀的點：`run-all-checks.mjs` **不是 fail-fast**（`for` 迴圈跑完全部、`failed++` 累計、最後 `process.exit(failed?1:0)`）。我 §0b 講的 fail-fast 是 `check-current-course-sync.mjs` **單檔內部**第 55 行 assert 先 throw、後面 180 行不執行——那句仍然成立，但別把它讀成「一步紅就擋掉後面的 gate」。

---

## D. renderer 的 hash 展開：真瀏覽器實測通過，而且我第一版的量法是假的

程式面：`build-course-materials.mjs:141` 的 `readingAnchorJS` 用 `location.hash` 取 id，從 target 往上走 `parentElement`，凡 `DETAILS` 就 `open = true`，再 `requestAnimationFrame` 捲過去；掛 `hashchange`，並攔同頁同 hash 的點擊（否則點第二次不會觸發 `hashchange`），最後直接呼叫一次 `reveal()` 處理「帶 hash 進站」。注入處是 `shell(...)` 的第三參數，落在 `</body>` 前。出貨情形：`after-class.html` 1 次、`奎叔完整備課-2026-09-15.html` 1 次；`classroom.html`／`valuation-ai-ccl.html` 0 次（那兩頁沒有 reading nav，符合設計）。

**實測（Playwright + Chromium headless，`file://` 直開 `after-class.html`，含對照組）：**

| 情境 | `details#all-sector-decisions.open` | 20 列 `checkVisibility()` |
|---|---|---|
| 對照組：不帶 hash | `false` | **0 / 20** |
| `#all-sector-decisions` 直接進站 | `true` | **20 / 20** |
| 先無 hash 進站，再設 `location.hash` | `false → true` | — |

對照組是必要的：`<details id="all-sector-decisions">` 預設沒有 `open` 屬性，所以「open=true」確實是 script 造成的，不是本來就開著。

**我第一版的可見性量法沒有鑑別力，記在這裡免得別人再用：** 我原本用 `getBoundingClientRect().height > 0` 數「看得見幾列」，兩側都印 **20/20**。Chromium 對關閉的 `<details>` 仍保留子樹的 layout box（實測 row rect height = 77.375，而 `details` 本身高度只有 63.3＝只有 summary），`checkVisibility()` 才回 `false`。幾何斷言在這裡是恆真的，換成 `checkVisibility()` 才分得開 0/20 與 20/20。

---

## E. 20 列出貨：確認，而且它與評分表是對得上的

`課堂主稿.json` → `extensions[id=all-sector-decisions]` 尾端新增 `<h3>十月到十二月，20個方向各看哪件事？</h3>` ＋ 一張 `產業方向 | Q4查證與改判條件` 表，**恰好 20 列**（ODM／伺服器 … 低軌衛星）。

出貨狀態（逐列比對整段文字，非只比標題）：

| 檔 | 標題 | 20 列命中 |
|---|---|---|
| `分享教材/after-class.html` | ✓ | **20 / 20** |
| `奎叔完整備課-2026-09-15.html` | ✓ | **20 / 20** |
| `分享教材/classroom.html` | ✗ | 0 / 20（extensions 本來就不進投影，符合設計） |

reading nav 也確認接上：`<a href="#all-sector-decisions">20方向評分與Q4查證</a>` 與 `<a href="https://34-80-207-76.sslip.io/invest-class/materials/valuation-ai-ccl.html">三把尺小教室</a>` 兩條都在 `build-course-materials.mjs:142` 的 nav 串裡，且已出貨到上面兩頁。（那條是絕對 VM 網址，但同頁本來就有 `market-observer.html` 4 次、自己的 `#decision-models` 2 次同樣寫法——**這是既有慣例，不是這輪新增的不一致，別當 finding 開票。**）

**我多做了一層 §3 缺口 A 真的關掉了沒有的檢查**，因為「表貼上去」不等於「讀者能把 `Q4催化2` 對到那件事」：

- 名稱對映：評分表（`細方向｜具名比較與評分代表案例｜…`）20 列與新表 20 列**逐列同名**，差別只有評分表多掛「早期人工16方向／後續新增4方向」徽章。沒有孤兒列，兩邊都不是 19 或 21。
- 分數與證據一致性：`extensions[id=scoring-method]` 定義 2 分＝「有具名事件與可核對時點」。我把 5 個拿 **Q4催化2** 的方向（ODM／伺服器、散熱、NOR／一般DRAM、ASIC、半導體製程耗材）逐一對回新表，**5/5 都有具名時點**（Q3毛利／Q4平台交貨、10–11月液冷營收、Q4量價與CB轉換條款、10月營收與Q3財報、DBU月產能與年底滿載）。反向也乾淨：新表裡 6 個沒有時間錨的方向（CCL、被動元件、金融、資訊服務、醫材／隱形眼鏡、塑化）**全部只拿 1 分**。分數與證據沒有互相打架。

**§3 缺口 A 判定：已關閉。** 附帶把我那句「拿一份沒出貨的檔當出貨證據」也撤回——r18 矩陣的 Q4 欄現在自己出貨了，不再需要那份收據當替身。

同時確認 Codex 說的另外兩處：

- **圖改平行分工**：`sections[2].slide[4]`〈錢經過哪幾手〉現在是六個並列 `flow-step`（整機／緯創、交換器／智邦、散熱／奇鋐、板材／聯茂、光連接／光聖、備援電池／AES-KY），**中間的 `flow-op` 箭頭已經拿掉**，並明寫「這是**平行的產業分工**；實際訂單依平台與採購安排分流，公司名之間不代表彼此直接交易」。我 §2 提的「同一個箭頭符號在同一副投影有兩種互斥語意」因此解消——不是靠加註解，是把箭頭拿掉。
- **NOR/DRAM 分清**：主稿有「華邦的NOR不是HBM，先分清產品」與「NOR不是HBM；聯茂與台燿也不能混成一家公司」，方向表的列名也改成 `NOR／一般DRAM`。

---

## F. §0b（`currentSliceOf` 掃描視窗）已經被修好了——我複驗並量化

`check-current-course-sync.mjs:76-87` 現在是**逐段判斷**，不再是「第一個歷史標題就整檔切斷」：遇到 `歷史互審｜歷史收據｜^R\d+ 歷史` 記下該標題層級，直到出現**同級或更高級**標題才恢復。檔內註解也寫上了原因：「Cutting the whole file at its first history heading hid later current checklists.」

我用同一份邏輯重跑一次覆蓋率：

| 檔 | 偵測面內非空行 / 全檔非空行 |
|---|---|
| `完整備課網站驗收/完整問題清單逐項落地.md` | **67 / 103**（舊版只看得到前 12 行） |
| `9月20日-奎叔備課新版入口.md` | 45 / 45 |
| `2026-09-18-U01-U70逐項對照.md` | 96 / 96 |
| `完整備課原生網站-驗收紀錄.md` | 256 / 277 |

關鍵錨點逐一驗：`## 驗收範圍`（第 119 行）、`41步中41步 PASS`（121）、`尚未滿足3–5檔`（123）、`## 本輪語意缺口`（126）**現在全部落在偵測面內**；被排除的只有 `## 歷史互審`（13）那一段，正是它該排除的。**§0b 判定：已修，且修法與我建議的方向一致（逐段判斷，不是加長度 guard）。**

---

## G. §0 仍然開著，而且失敗理由換了一個——不是同一條紅

`check-current-course-sync.mjs` 現在 exit **1**，但 assert 訊息不再是我 16:56／17:00 看到的 `current receipt carries exact local hashes`，而是：

```
AssertionError: current sections use only the current release and Artifact labels
  at check (check-current-course-sync.mjs:55:63)   ← check() 的 assert，實際規則在 :107
```

我把 `:107` 的判準（`staleArtifactLabel`＋`currentSlices`）離線重跑一次，找出實際踩線的行——**全部在 `完整備課原生網站-驗收紀錄.md`**，現行段裡留著舊 Artifact 標籤（現行是 `Version 56`）：

| 行 | 片段 |
|---|---|
| 75 | 「Claude 私人 Artifact **Version 50** 已是 R20 bytes……」 |
| 81 | 表格列 `… Version 50` |
| 83 | 「……Artifact 的 R20 更新已由 Claude 原生 Artifact 工具完成，Version 50」 |
| 152 | VM release 那行（`\bR(?:2[1-4])\b` 命中） |
| 352 | 「……還留著『……Artifact V23』，現況是第五輪內容、V24……」 |
| 436 | 「……Claude 原生 Artifact 為 **V24**。」 |

352／436 是在**敘述歷史**但沒有被 `歷史｜舊版｜archive｜快照｜當時｜取代｜已發布｜漂移` 這組豁免字命中，也沒有住在 `## 歷史*` 段裡——所以它們是「豁免清單太窄」還是「這段本來就該搬進歷史段」，需要寫這份收據的人判，我不代決。

**而 §0 的三句假宣稱一句都沒改：**`完整問題清單逐項落地.md:121` 現在仍是

> `run-all-checks.mjs`：41步中41步 PASS；……本機 R47 與 Artifact R47 已逐 byte 相符，`publish_drift` 已清空

對照 17:02 的 manifest：

```
local_content_release R47 / vm_release R48 / published_content_release R47
publish_drift.status = "LOCAL_AHEAD_OF_PUBLISHED"
  · classroom.html    本機 797956cf… ≠ 已發布 4e12b450…
  · after-class.html  本機 d56068f8… ≠ 已發布 ce330fea…
  · 私人講稿          本機 17f382b6… ≠ Artifact 5d037457…（Version 56）
private_artifact.sync_status = "SOURCE_AHEAD_OF_PUBLISHED"
```

三句仍然全假：41 步至少 1 步紅、`publish_drift` 非空、本機與 Artifact 不逐 byte 相符。第 121 行的重複括號 `R48 VM（內容 R47）（內容 R47）` 也還在。

---

## H. 這一輪我沒做、也不宣稱的事

- 沒跑全套 `run-all-checks.mjs`（第 1 步就重建產出物，會寫檔；本輪授權只到可還原 mutation）。單跑且確定不寫檔的三支：`check-content-seams.mjs` **exit 0**、`check-direction-evidence-matrix.mjs` **exit 0**、`check-current-course-sync.mjs` **exit 1**。「41 步現在有幾步紅」我仍然不知道，只知道至少 1 步。
- 沒有 live 證據：沒 SSH、沒 HTTPS 回讀、沒開 Artifact。所有 VM／Artifact 判斷來自本機 manifest 與封存收據，方法論標籤 **static-diff**。
- 沒有做新一輪泛掃（依 followup 指示）。
- 沒有改任何持久教材：五支 mutation 全部 `finally` byte-restore，收工 sha256 與附錄二開頭那五行完全相同。
- 沒有 commit、push、deploy。

## I. 我這一輪自己的兩個教訓（寫下來免得再犯）

1. **`grep -c` 不是出現次數。**在單行／少行的生成 HTML 上，它把 445 印成 1，而且「1」看起來像一個很有說服力的小數字。要數出現次數就 `grep -o … | wc -l`，或者先驗一下檔案有幾行。
2. **用完整字面句當錨點去證明「不存在」，等於沒驗。**同一個意思在投影版被改寫成短句（掉了「年底」兩個字），我的 0 命中就被我讀成「這句沒上過投影片」。要宣稱缺席，錨點得是**概念的最短不變核**（這裡是 `寧可排`），並且反向抽樣看看命中到的是什麼。


## Codex 最後整合回覆（發布後）

Claude 附錄二的時點為發布途中，當時的紅燈是真實快照。其後已取得 VM R49 七路教材與五路服務逐byte回讀；Artifact Version57 / 1789808622-8629 四原始回讀均包含完整來源bytes。我重新獨立比較後才更新manifest，沒有用新SHA改寫舊收據。current-course-sync現為46項PASS；final-checklist為17項PASS。舊Version50/24段落已明確標歷史，不以擴大例外字規避。

採納A：20方向Q4條件現已實際出貨；採納C的閱讀入口：公開講義及私人講稿導航皆有估值小教室並重測手機尺寸，第七頁寬390。B由Claude撤回，未因誤判新增冗餘投影片。平行分工圖與估值假設修正已發布。互審結果不宣稱市場預測或全課程10/10。
