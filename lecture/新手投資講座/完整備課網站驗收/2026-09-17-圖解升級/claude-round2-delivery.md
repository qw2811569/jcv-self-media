# Round 2 交付：正文邏輯、朗讀版、表20、投影布局

2026-09-17（四）。**未 commit、未 push、未部署、未發布原生頁。**
改到的檔案全部在 gitignore 的 `docs/self-media/` 與 `.tmp/` 底下。

---

## 一、逐條 accept / refute

| # | 你的指正 | 處置 |
|---|---|---|
| 1 | 智邦「收入低於340＋毛利18 ⇒ 就是來自低毛利機櫃模組」是不成立的單一因果 | **ACCEPT** |
| 2 | 華邦 39.3–40.4 要補「假設全額發行並轉股、轉換價150–220元」 | **ACCEPT** |
| 3 | 中砂 ABU 名稱要核 `challengers-research.md` 原件 | **名稱 REFUTE，證據層級 ACCEPT** |
| 4 | 公司預告是展望不是已發生 | **ACCEPT**（上輪已採納，本輪在中砂那段再落地一次） |
| 5 | 朗讀版拿掉四段編輯作業敘述 | **ACCEPT** |
| 6 | 主口條收斂成：實物用途→多賺路徑→40空間為何不同→下一個查點 | **ACCEPT** |
| 7 | 保留必要期間與模型假設、不要刪反證 | **ACCEPT** |
| 8 | 表20 每列短問題約30字 | **ACCEPT**（20 條，22–30 字） |
| 9 | 長評分理由放 details、方便一次看全部 | **ACCEPT**（一個 details 裝 20 列） |
| 10 | avc-evidence「同一筆錢算三次」數學過頭 | **ACCEPT** |
| 11 | scoring-method 縮短＋0/1/2 刻度表＋刪防衛敘事＋解決「說不給總分又給總分」 | **ACCEPT** |
| 12 | 投影 1366×768 與 1440×900 逐張一屏、desktop 左右排、mobile 單欄 | **ACCEPT** |
| 13 | `root-ui-verification.json` 55 項只證互動不證布局 | **ACCEPT，而且我自己的第一版 gate 犯了同一個錯**（見第三節） |

### 第 3 條為什麼 refute 名稱

`challengers-research.md:100` 原文：「指**ABU**在Q3調價5–15%」；
同檔 `:104`：「**漲**是**ABU**特定調價報導」。ABU 是原件自己的用字，名稱沒有寫錯。

真正錯的是**證據層級**：教材把它跟 Q2 毛利 40.05%、EPS 3.49 這些報表數字並排講，
聽起來像同一等級的事實。原件裡它只是 2026-09-14 一篇**本土投顧報導**，沒有公司原件。
所以改成三段分開：

> 第二季毛利40.05%、每股賺3.49元是**已發生**的報表數字；先進製程帶動產品升級、
> 官方簡報列的部門產能與再生晶圓年底滿載，都是**公司展望**；
> ABU部門第三季調價5–15%只有**投顧報導**，沒有公司原件。

部門代號的出處（官方 2026-08-11 簡報第 6 頁的 ABU／DBU／SBU 三部門 Q2 營收）
補進了表20 那一列的評分理由。

### 第 1 條改了什麼

原件是**聯合條件 → 修盈利橋**，教材寫成**單一條件 → 斷定收入來源**。原文：

> 若九月低於340億、Q3毛利退到18%左右、後续客戶拉貨轉弱，基準盈利橋需下修

改後（`sections[2].html`）：

> Q4要看的是新出貨能不能把利潤留住。基準假設是九月營收390億元、毛利兩成上下、營益率約15%；
> **收入或毛利只要低於這組假設，下一步不是直接改結論，是把產品組合、成本和出貨進度拆開來看，再修估值。**

390／毛利區間取自 `challengers-assumptions.json` 的 `2345.scenarios.base`
（`september_revenue_bn: 39`、`gross_margin_pct: [19.5,19.7,20,20]`、
熊情境才是 `34` 與 `18`）。反證沒有刪：同一段仍然留著「同一份外部整理把2026年的市場預估往下調了」。

### 第 5 條：四段敘述搬去哪了

刪之前我先確認每一段的內容在課後卡裡已經存在，所以沒有資訊遺失：

| 刪掉的句子 | 內容現在住在哪 |
|---|---|
| 「上一版教材停在九月十五日…模型補到十家」 | `decision-models` 卡（已有「上一版教材用的是9月15日的價格，本輪已全面換掉」與「本輪共10家營運模型」） |
| 「但我不把它寫成『已經達標』」 | 表20 智邦列（「39.39%接近但沒跨40%」） |
| 「不是我隨口設的門檻…出處在課後卡」 | `accton-switch` 卡（原文完整引用＋「這個門檻來自模型本身」） |
| 「沒有公司原件，我不帶進課堂」 | `avc-evidence` 卡（「有幾類數字我刻意不帶進課堂」整段） |

朗讀版只留一句指路：「前後兩版差在哪、每一家的假設是什麼，課後卡『本輪決選』逐列攤開。」

---

## 二、投影布局：量到的數字

`build-course-materials.mjs` 的改動：
標題移出 `.slide-copy`（原本 `<h2>` 包在文字欄裡，兩欄化之後標題會被關進左欄），
新增 `.slide-body`／`.slide-body.has-figure` grid，桌面 `1.08fr / 0.92fr`；
圖 `max-height:45vh` ＋ `object-fit:contain`；手機 `≤600px` 單欄。

| 視窗 | 正文字級 | 圖片實際尺寸 | 最大 docScroll / viewport | 結果 |
|---|---|---|---|---|
| 1366×768 | **26.64px** | 545×315 | 768 / 768 | 21 張全部一屏 |
| 1440×900 | **28.08px** | 545×364 | 900 / 900 | 21 張全部一屏 |
| 375×812 | 19px | 311×208 | 1217 / 812 | 單欄、可捲動（依你的規格） |

正文字級落在你要的 26–30px。桌面兩個尺寸的 `docScroll` 都**等於** viewport 高度，
代表沒有任何一張需要捲動；圖說與 sources 也都在底部按鈕之上。

驗證器：`.tmp/course-illustrated-20260917/verify-slide-layout.mjs`（新增，量幾何，不是斷言字串）。
每張投影量六件事：一屏、底部按鈕不遮、左右排／上下排、圖說可見、主圖完整、**圖片真的畫出來**。
逐張數字在 `claude-slide-layout.json`。截圖：`slide-<頁>-<視窗>.png`（viewport 截圖，不是 fullPage）。

---

## 三、我自己犯了跟 `root-ui-verification.json` 同一類的錯，要講清楚

第一版 layout gate **全綠**，三個視窗 21 張全過。我照你的要求把截圖叫出來用眼睛看，
**畫面上沒有圖。** 回去量：

```
imgH = 2      (每一張，每一個視窗)
naturalWidth = 0
```

投影的 `<figure>` 帶 `loading="lazy"`，而每張投影一開始都是 `hidden`；
點到那一頁才開始解碼，我在解碼完成前就量了、也在解碼完成前就截圖了。
**一張沒畫出來的圖會塌成 2px 的邊框，然後「一屏裝得下」「圖在文字右邊」兩個斷言都自動成立。**
你原本抱怨的「圖被裁掉」，會被「圖消失了」修好——這比沒有 gate 更糟。

兩邊都修了：

- **產出物**：投影的 figure 改成 `decoding="sync"`、拿掉 `loading="lazy"`。
  整份 deck 是自足單檔，延後解碼省不到東西，卻讓老師按下一頁時看到空白欄。
- **gate**：加一個絕對下限 `image_rendered` —— `naturalWidth > 0` **且**
  實際渲染 ≥ 200×280（手機 150×200）。塌掉或壞掉的圖再也過不了。
  另外在量之前等 `complete && naturalWidth>0 && height>10`。

同一輪還有第二個量測錯誤：手機那三張一直紅，我一度以為是版面問題。
實際原因是 `html{scroll-behavior:smooth}` 讓 `scrollTo` 是非同步的，
我在捲動完成前就讀了座標。改成 `behavior:'instant'` ＋ 等 `scrollY` 收斂之後才量。

---

## 四、gate 校準（先確認基準線是綠的，才下 mutant）

| mutant | 結果 | 歸因 |
|---|---|---|
| M1 取消兩欄 grid（回到圖在文字下） | **KILLED** 10 張紅 | 兩欄布局是真的在撐一屏 |
| M3 標題放回文字欄 | **KILLED** 10 張紅 | 標題跨欄是真的在撐 |
| M2 `45vh → 52vh`（基礎規則） | **SURVIVED** | 被下面的短螢幕 media query 支配 |
| M2b 短螢幕 `41vh → 52vh` | **SURVIVED** | **圖高上限不是讓它裝得下的原因** |
| M2c 整段短螢幕 media query 拿掉 | **KILLED** 1366×768 slide 8 紅 | 這段整體有效 |
| M2d 只把短螢幕的正文字級改回基礎值 | **KILLED** 1366×768 slide 8 紅 | **真正撐住 1366×768 的是字級規則** |
| M4 拿掉手機底部保留高度 | **SURVIVED** | 它不承擔任何東西 → **我把它刪了** |

M2／M2b 存活我不當成「gate 有洞」報：換維度看，兩欄布局本身就足以裝下，
圖高上限是被支配的（effect-redundant），不是死碼。45vh 留著是因為那是你指定的規格。
M4 存活代表那 84px 純粹是我多加的，所以拿掉。

內容 gate 的 mutation（上一輪那支）重跑：baseline green → 未標示的舊數字 → **KILLED** → 還原回綠。

---

## 五、既有 checks

```
claude-figure-guard.test.mjs    19 passed, 0 failed
claude-content-check.mjs        68 passed, 0 failed
claude-gate-calibration.sh      baseline green → mutant KILLED → 還原回綠
verify-slide-layout.mjs         1366×768 / 1440×900 / 375×812 各 21 張，0 failing
check-prep-sync.mjs             exit 0
check-pen-market-game.mjs       exit 0（PASS）
```

`claude-content-check.mjs` 中途紅過一次，紅得有道理：
我把 20 列的評分理由搬進 details 時連 `<span class="note">早期人工16方向</span>` 一起複製，
「16 個早期方向／4 個後續方向」的計數變成 32 與 8。
那個標記在主表已經有了，details 裡重複沒有意義，所以從 details 拿掉——
**我沒有去放寬那條 gate**。

配時 11 列逐格未動、主講合計 75 分鐘、投影仍 21 頁：gate 都有驗。

### 沒跑起來的一支：`verify-private-coach.mjs`

```
browserType.launch: Executable doesn't exist at …/chromium_headless_shell-1234/…
```

原因是環境裡有兩份 playwright：repo root 是 1.59.1（瀏覽器 build 1217，已安裝），
`docs/self-media/node_modules` 是 1.62.1（build 1234，沒下載）。
這支從那個目錄解析，所以抓到沒安裝的那份。**本輪我沒碰過 playwright**，
而且這支的檔頭寫明它驗的是 archive 的 90 分鐘舊教練頁，不是本輪教材。
我不打算為了讓它變綠去動別人的依賴。

### 驗證者環境 manifest（鐵律 18）

我的三支腳本都從 repo root 跑：

```
playwright 1.59.1  →  /Users/chenkuichen/app/test/node_modules/playwright
browser            →  ~/Library/Caches/ms-playwright/chromium_headless_shell-1217
node               →  v24.13.1
```

---

## 六、Artifact 1.8 MB：**沒試，不是做不到**

你說「先實際試 Artifact，上限未知不用先犧牲圖或說做不到」。

**這個 session 裡沒有 Artifact 工具。** 我先 `ToolSearch` 查過
（`select:Artifact,ArtifactData,ArtifactCheck,ArtifactComments` → No matching deferred tools found），
只有 Claude Docs 的 read。所以這件事的狀態是**未嘗試**，
不是「試過失敗」，也不是「做不到」——這三個是不同的東西。

私人頁現在 **1,790,013 bytes**，圖沒有縮、沒有改 link 模式。
你之後派 interactive 去發時，不必先犧牲任何東西，直接丟上去看它收不收。

---

## 七、產出物

| 檔 | 狀態 |
|---|---|
| `課堂主稿.json` | 唯一內容來源，master sha256 `6f11dacd622c777d…` |
| `build-course-materials.mjs` | 投影兩欄布局、標題跨欄、短螢幕規則、投影圖改 eager |
| `奎叔完整備課-2026-09-15.html` | 1,790,013 bytes |
| `分享教材/classroom.html` | 1,117,359 bytes（21 頁） |
| `分享教材/after-class.html` | 1,699,211 bytes |
| `分享教材/source-manifest.json` | `figure_mode: inline`、`pending_figures: []` |
| `.tmp/…/verify-slide-layout.mjs` ＋ `claude-slide-layout.json` | 新增 |
| `.tmp/…/slide-*-{1366x768,1440x900,375x812}.png` | 五張有圖投影 × 三個視窗 |
| `.tmp/…/claude-publish-review.md` | 第二任務 |
| `.tmp/…/round2-edit-*.py` | 本輪四支編輯腳本（每一步都先 assert 錨點才改） |

## 八、尚缺

1. **未部署、未發布原生頁**，固定網址與 Artifact 都還是前一版。
2. **未做真人計時彩排**；配時逐格沒動，但口條密度我只用 `coach` 欄配了秒數。
3. **未在真實裝置上看過**；375×812 是 Playwright 模擬，不是真手機。
4. 順達 3211、昇達科 3491 仍無同窗模型，頁面照實標「待補」。
5. PB 教學例仍是 9/15，頁面上寫明原因。
6. 第二任務全部是 static-diff ＋ 本機跑既有驗證器，**沒有 live-ssh 證據**。
