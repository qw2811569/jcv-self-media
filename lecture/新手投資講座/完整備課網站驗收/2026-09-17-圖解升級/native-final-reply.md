# 原生 Artifact 更新完成回覆（圖解版 · 2026-09-17）

收據：`.tmp/course-illustrated-20260917/native-receipt.json`

---

## 一、結論先講

同一個私人 Artifact `145917dc-6c65-412d-a76b-b6b77d9a988a` 已更新到 **Version 21**，版本 id `1789629111-7eff`（上一版 `1789610120-f63f`）。頁面維持 **private**、owner 仍是 CLI 這個帳號、favicon 仍是 📈、沒有第二頁、沒有改分享範圍、沒有改登入、沒有宣告 capabilities、沒有 pin contract。

1.79 MB 含 7 張內嵌 JPEG 的來源，**工具直接收下，沒有拒絕、沒有警告、沒有截斷**。沒有壓縮、沒有減圖、沒有動來源檔。

---

## 二、工具上限：實測，不是猜

問題是「1.79 MB、7 張 base64 內嵌圖，原生工具吃不吃」。作法是把真的來源原封發上去再讀回來，不先自我設限。

| 項目 | 數字 |
|---|---|
| 來源 bytes | 1,789,898 |
| 文件上的單頁上限 | 16 MB |
| 實際占比 | 約 11% |
| 結果 | ACCEPTED，回 `Version 21` |

發布回傳原文：

```
Published /Users/chenkuichen/app/test/docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html at https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm (Version 21)
```

長網址 `/code/artifact/<uuid>` 是**輸入**被接受，工具**輸出**的是短網址 `https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm`。兩者是同一個 artifact：短網址讀回來的 id 就是 `145917dc-…`。

---

## 三、完整讀回：兩條路徑，逐 byte 對過

兩條獨立讀回路徑，**彼此 byte-identical**（不是只有長度相同，是整份 raw bytes 相等）：

| 路徑 | 呼叫 | bytes | sha256 |
|---|---|---|---|
| A · path read | `read(url=長網址, path=index.html)` | 1,790,268 | `4692d7de…970f3e20` |
| B · full read | `read(url=短網址)` | 1,790,268 | `4692d7de…970f3e20` |

A 落在 scratchpad 的 `artifact-files/145917dc-…/index.html`；B 落在 `tool-results/artifact-145917dc-1789629111-7eff.html`。兩份路徑完整寫在收據裡。

### wrapper offsets：這一輪現算，沒有沿用 355 這個常數

方法：對 raw bytes 做 `readback.count(source)` 數出現次數、`readback.find(source)` 找 index，再切出前後綴、對中段做 sha256。

```
source 在 readback 出現次數 : 1
第一次出現的 index        : 355
prefix_bytes              : 355
suffix_bytes              : 15
加總驗算                  : 355 + 1789898 + 15 = 1790268 == readback bytes  ✓
中段 sha256               : 95f3b1d3…0b257338
中段 == 來源全 bytes      : True
```

中段 sha256 跟來源檔 sha256 完全相同，**所以 1.79 MB 的內容一個 byte 都沒被動過**，服務只在頭尾各黏了一段固定 wrapper：

- prefix（355 bytes）：`<!doctype html><html><head><meta charset=utf8>…</style></head><body>\n`
- suffix（15 bytes）：`\n</body></html>`

這一輪的 355/15 是**量出來的**。上一輪的收據只當作先例讀過，數字沒有複製過來。另外我在發布**之前**先讀了 V20 當對照：V20 讀回 181,743 bytes，減掉它當時的來源 181,373，差 370 = 355 + 15，跟這一輪各自量到的 wrapper 大小一致。

### 7 張內嵌圖：base64 原文與解碼後都相同

抽出來源與讀回的每一個 `data:image/<type>;base64,<payload>`，先比 base64 **文字**，再各自解碼比 **bytes** 與 sha256。

| # | type | base64 字元數 | 解碼 bytes | sha256 前綴 | 相同 |
|---|---|---|---|---|---|
| 0 | jpeg | 189,744 | 142,306 | `ab05877f0fc6a94d` | ✓ |
| 1 | jpeg | 226,844 | 170,131 | `aedd029b81e9e4bf` | ✓ |
| 2 | jpeg | 230,420 | 172,815 | `bdcc7619082664b9` | ✓ |
| 3 | jpeg | 240,892 | 180,668 | `2f12896b60c5d2a3` | ✓ |
| 4 | jpeg | 243,508 | 182,629 | `44d45c8f8d4ebcdb` | ✓ |
| 5 | jpeg | 180,220 | 135,163 | `accc60c86cfa4140` | ✓ |
| 6 | jpeg | 246,824 | 185,117 | `4de7019c96d0ce7d` | ✓ |

7 張全部解得開，每張都以 `ffd8ff`（JPEG SOI magic）開頭——不是手打的假 PNG 那種只比對檔案 bytes 就矇混過去的東西。其中 6 張的 sha256 對得上 `pre-round2/source-manifest.json` 記的 display-tier 產出（cooling / human-ai / materials / memory / network / power），第 7 張 `44d45c8f` 是剩下那一張。那份 manifest 是 pre-round2 的副本，只當旁證，不當本輪的 oracle。

---

## 四、private 與 owner：工具原文

讀回 header 原文：

```
[Artifact 145917dc-6c65-412d-a76b-b6b77d9a988a (version 1789629111-7eff) — favicon 📈 — owned by you, private; 1.7MB total — full HTML saved to …]
```

stored settings 原文：

```
[Stored for the live version, as the artifact service holds it: no contract pin · no runtime capabilities declared.]
```

gallery listing 原文：

```
- (mine) 九月底到十二月：從產業變化，找到值得追的股價空間｜私人備課 — https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm — favicon 📈 — updated 2026-09-17
```

`scope=files` 回原文：`this artifact is a single page with no separately published files, so there is no file list; read the page itself`——單頁，沒有另外發布的附檔。

**ArtifactCheck 不存在。** `ToolSearch("select:ArtifactCheck")` 回的原文是 `No matching deferred tools found`。所以我沒有做任何 viewer 可達性的實查，也沒有捏一個不存在的能力出來充數。

---

## 五、root-final-polish 四點窄改：逐點核對

發布前讀過 `root-final-polish.md`，四點**全部採納，沒有反駁**，而且四點都確認已經在發出去的那份母稿裡。

**1. 金融 PB 正 5–23% 應是估值 1 而非 0，總分 4→5** — 在。原文：

> 需求1 · 盈利證據1 · Q4催化1 · **現價估值1** · 證據完整1 → **5/10（五維皆已評）**
> 凱基同口徑比較約5–23%，是正空間但未達40%，依共同刻度估值給1分。

**2. 催化 1/2 與證據完整 1 定義對齊已有案例** — 在。`#scoring-method` 那張卡現在把每一維的 0/1/2 都寫成文字：

> Q4催化：1分＝例行營運可追，新增事件時點或增量待確認；2分＝有具名事件與可核對時點
> 證據完整：1分＝有外部參照，期間、方法或獨立性仍有缺口
> 現價估值：1分＝有空間，但沒跨過四成；2分＝同窗基準空間跨過四成

順手驗了刻度的一致性：緯創 +47.05% → 估值2、智邦 +39.39% → 估值1、奇鋐 +28.24% → 估值1、金融 5–23% → 估值1。所以金融格裡那句「依共同刻度」現在指得到東西，不是懸空的名詞。

**3. 奇鋐投影換成正向多平台需求句** — 在，**位置在 `分享教材/classroom.html` 的投影 deck**：

> 輝達GPU、Google TPU等客製ASIC平台，都有散熱需求。

這裡要講清楚一件可能被誤讀成矛盾的事：私人備課頁**仍然**有 3 處「不是需求乘以三」。那不是漏改。私人頁 `grep class="slide"` 是 **0 筆**——它整頁沒有任何投影片標記，裡面 26 次「投影」全部是指一支筆遊戲的投影切換鈕。21 張 deck 只住在 classroom.html。私人頁那 3 處是講師端的反重複計算說明（Q&A 卡、avc-evidence 卡、sectors 正文），本來就該留著。root 要轉正向的是投影那個面，已經轉了。

**4. 頁首只留三個資料日期，製作細節留索引** — 在。原文：

```html
<div class="meta">候選比較價 2026-09-16（三） · 研究與講稿更新 2026-09-17（四）</div>
<div class="meta">候選個股：2026-09-16（三）收盤；金控PB教學例：2026-09-15（二）收盤；全市場初篩：2026-09-15（二）。</div>
```

三個資料日期（候選 9/16、PB 教學例 9/15、全市場初篩 9/15）在第二行；頁首沒有 build hash、沒有 manifest id、沒有製作細節。

順帶一個對照證據：V20 的頁首只有一行 `共同價格日 2026-09-15（二） · 研究與講稿更新 2026-09-17（四）`。V21 是兩行三日期。這個差異證明改的是母稿，不是工具端重寫。

### 數字與模型未變 — 兩個 witness

- `node .tmp/course-illustrated-20260917/claude-content-check.mjs` 對**發布的那一份檔案**跑：**68 passed, 0 failed**
- `root-ui-verification.json` 60 條檢查、`errors: []`，而且它記的 `files.private.sha256` = `95f3b1d3…0b257338`，跟我發布的那份檔案 sha256 **完全相同**——所以那份瀏覽器驗收跑的就是這串 bytes，不是更早的草稿

**沒有發現任何真實矛盾**，所以沒有向 root 回報矛盾，也沒有編輯任何成品。

---

## 六、兩件事分開講，不混為一談

**已驗證（工具端）**
- 工具收下 1.79 MB 含 7 張內嵌 JPEG 的頁面，回 Version 21
- 兩條獨立讀回路徑 byte-identical
- 來源 1,789,898 bytes 連續且未被修改地存在於讀回內容裡，前後各 355 / 15 bytes 的 wrapper
- 7 張內嵌圖 base64 原文與解碼 bytes 全部相同
- header 與 gallery 都報 owner=you、private

**未驗證（viewer 端）**
- root 的 Chrome 能不能打開這一頁。**沒碰、沒試、沒修。**
- 擁有帳號的身分、organization、workspace
- web app 目前實際服務的 canonical viewer route

為什麼一定要分開：上一輪的驗收紀錄寫著 root 在 2026-09-17 用長短兩種網址在 Chrome 都拿到 Page not found，而瀏覽器登入是 Pro、CLI 訂閱是 max。**工具端存檔成功，證明的是「存進去了」；它證明不了另一個瀏覽器身分點得到。** 本來可以探這件事的 ArtifactCheck 這個 session 沒有——是查證過沒有，不是假設沒有。

---

## 七、沒做的事

沒切帳號、沒改分享範圍、沒改成 public、沒開第二份或公開副本、沒改 capabilities、沒 pin contract、沒帶 title / favicon override、沒改來源 HTML、沒壓縮或減任何一張圖、沒編輯成品或教材、沒 commit、沒 push、沒碰 VM 與公開發布（那是 root 的）。

Live subscription 回的是 `arming in the background — not connected yet`，所以**我沒有宣稱這個 session 在 watch 這個 artifact**。

等 root 讀完。
