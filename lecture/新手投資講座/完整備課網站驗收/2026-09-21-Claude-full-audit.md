# 第二審查者 · 完整備課網站逐項互審（2026-09-21(Mon)）

審查者：Claude Opus 5（`claude-opus-5`），第二審查者 lane。
基準狀態：內容 R88／視覺 R83／私人 Artifact Version 95（`1789935762-e749`）／全市場觀察器 R121-map／發布輪次 R122。

**報告落點與 brief 的差異**：brief 指定 `docs/self-media/lecture/完整備課網站驗收/2026-09-21-Claude-full-audit.md`，該路徑缺「新手投資講座」一層，目錄不存在。所有驗收報告的既有唯一位置是 `docs/self-media/lecture/新手投資講座/完整備課網站驗收/`，本報告寫在這裡，不另開一個平行目錄製造第二個權威位置。

**本輪動過的檔（7 個，全部已 `git add`，未 commit、未 push）**：
`current-materials-manifest.json`、`check-manifest-provenance.mjs`（新增）、`run-all-checks.mjs`、`完整備課原生網站-驗收紀錄.md`、`完整備課網站驗收/完整問題清單逐項落地.md`、`完整備課網站驗收/2026-09-18-最終清單複核.md`、`完整備課網站驗收/2026-09-18-U01-U70逐項對照.md`。凍結教材（主稿、講稿 HTML、分享教材、研究產出物）一個 byte 都沒動。

**並行 session 警告**：本輪進行中有另一個 Claude session（PID 16645，04:21 啟動，brief 為 R122 native publish）在同一棵工作樹寫檔。我第一次讀到的 `private_artifact.vm_status` 是 R83 舊快照，動手時已被它改成 R122——那一項因此**不是**待修缺陷，是我讀到了過期狀態。本報告其餘每一項都在動手當下重新實測過。

---

## 1. 本機／VM／Artifact 是不是同一版本（brief 第 2 點）

### 1.1 本機 ↔ manifest：9/9 相符

我對 `canonical_assets` 的 9 個檔重新計算 sha256 與 bytes，全部等於 `canonical_sha256`／`canonical_bytes` 宣告值：

| asset | sha256（前 16） | bytes |
|---|---|---|
| course_hub | `7fd926c7a98141d2` | 8,361 |
| classroom | `100b2a1b2d068eb5` | 2,167,857 |
| after_class | `0f19ea1523fecb5a` | 2,514,108 |
| market_observer | `3fd907713ac93333` | 2,101,704 |
| arrival | `9e80d5a3c641c48d` | 2,763 |
| game_projection | `e502c5b7e2c6275b` | 7,693 |
| speaker_notes | `498ba7068d8951ae` | 2,539,798 |
| ad_pdf | `12266a5b5e51a596` | 2,515,663 |
| valuation_ai_ccl | `ee50142ac1921e77` | 64,740 |

`一支筆市場遊戲-投影版.html`（canonical 登記位置）與 `分享教材/pen-market-game.html`（VM 發布路徑）是同一個 sha256，兩條路徑不衝突。

### 1.2 VM：路由 hash 相符，但收據本身有兩個問題

`2026-09-21-R122/live-http-r122-reread.json` 的 7 條 materials 路由與 `service-http-r122-reread.json` 的 5 條服務路由，全部 `status 200`、`byte_identical: true`，對照值與本機相同。這部分成立。

但收據的出處有兩個實測到的問題，**兩個都會讓人以為證據比實際多**：

**(a) 兩份「不同輪次」的回讀收據是同一個檔。**

```
143d4a3b8e0b7170d62411cfedb08377cea194ee68fea84d131e9871f390725d  live-http-r122-reread.json
143d4a3b8e0b7170d62411cfedb08377cea194ee68fea84d131e9871f390725d  live-http-r88-reread.json
```

`diff` 為空，byte-identical。而 manifest 用兩個不同欄位分別指向它們（`public_release_receipt` → r88 檔，`public_release_receipt_archive` → r122 檔），讀起來像兩份獨立證據，實際只有一份。檔名裡的 `r88`／`r122` 也不是兩次回讀，兩份內部的 `"release"` 欄都寫 `R88`。

**(b) 同一時刻的兩份收據對「要回滾到哪裡」給不同答案。**

`live-http` 與 `service-http` 兩份收據的 `verified_at` 完全相同（`2026-09-20T20:27:15.657153+00:00`），但 `rollback_id` 不同：

| 收據 | rollback_id | 那是哪一輪 |
|---|---|---|
| `live-http-r122-reread.json` | `ba1cec755ed52f92…` | R121（正確） |
| `service-http-r122-reread.json` | `6778b202d6b840bc…` | **R120（多退一輪）** |

發布鏈的真相由 `remote-publish.json`／`vm-publish.json` 三份互相咬合證實：R120 release=`6778b202` → R121 release=`ba1cec75`，baseline=`6778b202` → R122 release=`e1acee3c`，baseline=`ba1cec75`。所以 R122 的正確回滾目標是 R121 的 `ba1cec75`。兩份宣稱同一次執行的收據卻給不同 rollback_id，代表其中至少一份不是那次執行的真實輸出。

### 1.3 Claude Artifact：bytes 相符，但「兩條獨立 lane」這個宣稱沒有鑑別力

`2026-09-21-R122/native/native-receipt.json` 記的 Version 95（`1789935762-e749`）去掉 wrapper（前 355 + 後 15 bytes）後的 core sha256 `498ba706…` 等於本機 `奎叔完整備課-2026-09-15.html`。這一點成立，且 `check-native-receipt-evidence.mjs` 對 retained raw 獨立重算過。

但 `lane-verify.json` 的 claim 寫：

> two independent retained Artifact entry-point readbacks have identical wrapped bytes and identical dewrapped core

我實測兩份 lane 檔：

```
22e6a1b5ea06a2d596cab44e44a83361210d5f92f44d603422613103d29c1897  readback-laneA-long-url.html
22e6a1b5ea06a2d596cab44e44a83361210d5f92f44d603422613103d29c1897  readback-laneB-short-url-path.html
```

**這個結果對「兩條 lane 各自跑過」零鑑別力**：兩次真讀會產生 byte-identical 的檔，一次讀完複製一份也會產生 byte-identical 的檔，收據裡沒有任何能分辨兩者的痕跡（沒有 per-lane 的 HTTP header、沒有各自的 response 時間戳、兩筆 `recorded_at` 是同一個值）。Artifact 純讀的本機檔名只由 id + version 決定，所以「保留成兩個不同檔名」本身也不是獨立性的證據。

**這不是說它造假**，是說這份收據支撐不了它寫的那句話。要讓 claim 成立，需要各 lane 自己的請求層證據（各自的 response header 或各自 `out_dir` 的落檔記錄）。在那之前，能誠實宣稱的只有「Version 95 的 entry point 內容與本機源檔逐 byte 相同」。

### 1.4 結論

三處**內容**是同一版本：本機 = VM 路由 = Artifact Version 95 core，逐 byte 相符，無 hash 落差。
三處的**收據品質**不一致：VM 有一份重複檔與一個錯的 rollback_id（已修，見下），Artifact 的雙 lane 獨立性宣稱過強（未修，需要新的收據型態）。

---

## 2. 本輪直接修掉的東西

### 2.1 manifest 的三處同檔自相矛盾（已修）

這三處的共同根因是：**它們宣告了，但沒有任何 gate 讀它們**。我實測 `public_rollback_id`、`release_note`、`vm_status`、`public_service_routes`、`service_routes_sha256` 在全部 `check-*.mjs` 裡的 consumer 數是 **0**。沒接電的欄位可以靜靜腐爛好幾輪而全套 gate 照樣綠。

| 欄位 | 原值 | 改成 | 依據 |
|---|---|---|---|
| `public_rollback_id` | `6778b202…`（R120） | `ba1cec75…`（R121） | `2026-09-21-R122/vm-publish.json` 的 `baseline_release`；同檔 `vm_status.baseline_release` 也是這個值 |
| `release_note` | 「凍結 R88／**Version 94**」 | 「凍結 R88／**Version 95**」 | 同檔 `private_artifact.version` = `Version 95` |
| `public_service_routes.course.sha256` | `94c871fd…` | `ddbfff93…` | 同檔 `service_routes_sha256.course`，且等於 `service-http-r122-reread.json` 實測值 |

`94c871fd` 最後一次是正確值是在 R46–R56（2026-09-19）的收據裡，已經落後兩天。

`public_rollback_id` 那一項有實質後果，不只是資料整潔：照它回滾會退到 R120，比預期多退一輪。

### 2.2 F1 的狀態在文件與 manifest 之間互相矛盾（已修文件表述）

兩份驗收文件都寫「F1 …複驗為 CLOSED」，manifest 的 `publication_known_findings[0].status` 是 `DISPLAY_FIXED_VALUE_TAIL_OPEN`。

我實測凍結產物，manifest 是對的：

```
分享教材/after-class.html      40.99 出現 1 次   41.00 出現 3 次
奎叔完整備課-2026-09-15.html   40.99 出現 1 次   41.00 出現 3 次
```

同一個未捨入值 `40.9975` 在兩個表面分別被顯示成截斷的 `40.99` 與四捨五入的 `41.00`，尾差沒有修。補記七複驗的是 `slide-39-final.png` 的**計數**那一項，不是凱基金的尾差。文件沒有限定範圍地寫「F1 為 CLOSED」，會讓下一個人停止檢查。

已把兩份文件的句子改成「F1 的計數那一項結案，F1 整體仍是 OPEN」，並附上 manifest 的 status 值與尾差位置。程式與產出物是 ground truth，文件跟著它走。

### 2.3 新增 `check-manifest-provenance.mjs`（已接上 runner）

為了讓 2.1 那個 class 不能再溜過去，新增一支 gate，三條 invariant：

- **A**：`canonical_sha256`／`canonical_bytes` 的每一項必須等於磁碟上那個檔。expected 從磁碟取，不從 manifest 另一個欄位取——否則兩邊一起錯就一起綠。另含反向的孤兒 key 檢查。
- **B**：`public_release_id`／`public_rollback_id` 必須等於 manifest 自己釘住的那一輪 `vm-publish.json`。
- **C**：同一個概念的多個欄位必須彼此相等（rollback、release、course route hash、`release_note` 的版本標籤）。

缺欄位一律 fail closed。這條是刻意的：`A && B && cmp` 型的檢查只要少一個 operand 就整條跳過，等於這支 gate 被受驗方自己關掉。

**Mutation 證據**（基準線先確認綠，`checks_passed: 15`，三支 mutant 各自還原後重新驗證回綠）：

| mutant | 結果 | 失敗理由 |
|---|---|---|
| M1 還原成我修之前的 manifest | **KILLED** exit=1 | 一次抓出全部三處：`B/public_rollback_id`（附「照錯的值回滾會多退一輪」）、`C/rollback`、`C/course-route`、`C/version-label` |
| M2 把 `canonical_sha256.after_class` 改成 64 個 0 | **KILLED** exit=1 | `宣告 0000000000000000…，分享教材/after-class.html 實際是 0f19ea1523fecb5a…` |
| M3 刪掉 `service_routes_sha256.course` | **KILLED** exit=1 | `不存在；兩個 operand 少一個就無法比對，這條不得靜默跳過`（fail closed，不是 skip） |

已接進 `run-all-checks.mjs` 的 STEPS（47 → 48）。這個 repo 已有 `check-run-all-wiring-mutation.mjs`，會讓「存在但沒接上 STEPS」的 gate 翻紅——我新增 gate 後它立刻抓到我，機制有效。接上後同步把四處人手寫的項數宣告從 47 改成 48（`完整備課原生網站-驗收紀錄.md`、`2026-09-18-最終清單複核.md`、`完整問題清單逐項落地.md`、U01–U70 矩陣的 `R88 檢查項數 N 項`）。那套對帳 gate 不接受只改一處，逐處比對，這是正確設計。

`check-manifest-provenance.mjs` 已 `git add`，它不再出現在 `check-tracked-validation-assets` 的未追蹤清單裡。

---

## 3. 仍會讓講師或學員當場困惑的內容矛盾（brief 第 4 點）

### 3.1 凱基金 2883：同一場講座的教材有三組數字，其中一組用了研究方自己標記「不能這樣算」的方法

三組數字都可以追到真實官方收盤，各自算術也都對，**問題在它們同時出貨、沒有一句話把它們並排解釋**：

| 出現位置 | 股價 | 目標價 | 空間 | 比較倍數的日期 |
|---|---:|---:|---:|---|
| 主稿 `val-pb` / 三把尺教學段（`課堂主稿.json`，`after-class.html` PB 教學段） | 38.15（9/15） | 40.20 | 約 +5% | 9/15，同日 |
| `after-class.html` 金融方向估值驗算段 | 39.15（9/16） | 40.99 | **+4.72%** | 9/16，同日 |
| `after-class.html` 候選比較表那一列 | 39.30（9/18） | 41.00 | **+4.32%** | **9/16 的倍數配 9/18 的股價** |
| `market-observer.html`（R121-map，最新） | 39.30（9/18） | 40.27 | **+2.46%** | 9/18，同日 |

三個收盤價都是真的（`raw/twse-20260916.json` 39.15、`r89-observer/raw/twse-20260918.json` 39.30、主稿自己註明 PB 教學格刻意留在 9/15）。主稿那一格甚至明白寫了為什麼留在 9/15：「本輪研究只刷新13檔候選股的9/16價，沒有取得金控同日數值，所以我不自己補一個沒查過的價格。」那句話是對的，做法也誠實。

**真正的問題在候選表那一列的 +4.32%。** 它的來源是 `r72-fixed-model-reprice-20260918.json` 的 2883 row：`multiple: 1.6217385`（9/16 的國泰金 PB）、`new_price: 39.3`（9/18）、`new_upside_pct: 4.3194…`。R103 自己已經寫明這個算法的性質：

> R72保留9月16日國泰金股價112.50元所算PB，再對照9月18日凱基金39.30元，得到+4.32%。這是「固定舊倍數、更新主體價格」。本輪將同業股價也統一9月18日，以國泰金110.50元重算為+2.46%。**兩者用途不同，不能都標作同日比較。**
> ——`proof-extension/r103-financial-pb/README.md`

R72 是一支「固定模型、換價格重估」的 runner。對 `EPS × 倍數` 的模型，換價格不換目標價是正確的——目標價不隨當天股價跑。**但 PB 同業比較法不一樣**：它的目標價本身就是另一檔股票當天的評價推出來的，主體換日期，比較對象也必須換。R72 把 PB 法當成跟 EPS×倍數 同一種東西處理，所以目標價停在 9/16。

而那一列印給學員看的備註欄寫的是：

> 缺具名Q4事件；**同日**國泰金PB為研究比較倍數

**這個「同日」是錯的宣稱**，不只是數字過時。來源是 `r72-fixed-model-reprice-20260918.json` 的 `gaps[0]`，那句話在 `old_price`（9/16）的情境下成立，被 `new_price`（9/18）沿用之後就不成立了，builder 原樣印進出貨頁。

R103 說它已用 R104-map 發布到全市場地圖——`market-observer.html` 確實改好了（+2.46%，且專段「金融 · 同日比較 · 2026-09-18(Fri)」把 12 家金控全攤開）。**課後包沒收到這個更正**，因為它凍結在 R88。

台上的實際後果：學員同時拿到課後包與全市場地圖兩個官方連結，一個說凱基金有 +4.32%（備註寫「同日」），一個說 +2.46%。被問的時候，講師手上沒有一句話可以解釋這個差。

**本輪沒有動這一列**，理由寫在第 5 節。

### 3.2 華邦電 2344：三個空間數字分散在三處，沒有一句話並排

| 出現位置 | 股價 | 目標價 | 空間 |
|---|---:|---:|---:|
| `conditional-candidate-basket-20260918.json`、U01–U70 U24、`after-class.html` | 169（9/16） | 235.42／237.29 | **+39.30%～+40.41%** |
| 同上，未計 CB | 169（9/16） | 241.41 | +42.84% |
| `r116-core-candidate-gap-20260921.md` | 179.50（9/18） | 235.42 | **+31.15%** |

算術我逐項驗過，全部正確：235.42/169−1 = +39.30%、237.29/169−1 = +40.41%、241.41/169−1 = +42.84%、235.42/179.50−1 = +31.15%。差別的來源是華邦電在 9/16 到 9/18 之間漲了 6.2%，**同一個目標價除以比較高的股價，剩下的空間就變小**。

這個機制本身沒錯，文件也有免責（U24/U25 寫「兩套日期不可混算」）。但教材同時印 +39.30%、+40.41%、+31.15% 三個數字，而且每一個都貼著「40% 門檻」在討論，講師被問「華邦到底有多少空間」時，手上一樣沒有一句話。

### 3.3 給講師的兩句話（可直接照念，不需要改任何凍結產物）

這兩句不進出貨頁（出貨頁凍結），是講師手上的口頭處置：

> **凱基金**：「這一檔我給你們看的是三個不同時間點的算法，不是三個答案。教學那一格用 9/15 的收盤和同一天的同業倍數，算出來大概 +5%，那是示範怎麼算。課後包那張表用的是舊倍數配新股價，方法上不乾淨，以全市場地圖那一頁為準——9/18 全部統一同一天，答案是 **+2.46%**。三個數字裡，只有全市場地圖那個是同一天比同一天。」

> **華邦電**：「你看到 39.30% 和 31.15% 不是有人算錯。目標價都是 235.42 元，差別在你拿哪一天的股價去除：9/16 是 169 元，兩天後漲到 179.50 元。股價先漲上去，剩下的空間就變小。**這正是為什麼估值要標日期**——不標日期的百分比，過兩天就不是那個意思了。CB 條款還沒公告，所以 40.41% 那個上緣是條件，不是基準。」

---

## 4. 40–50% 的誠實結論（brief 第 5 點）

**結論：湊不滿。目前只有 1 檔，不是 3–5 檔。不建議用任何方式湊。**

`r116-core-candidate-gap-20260921.md` 的判斷我逐項複核過，同意它的結論，也同意它拒絕升格的每一個理由。在同一價格日（2026-09-18）、同一獲利窗口（2026H2–2027H1）下：

| 股票 | 9/18 收盤 | 已採用基準價 | 空間 | 能不能算核心 |
|---|---:|---:|---:|---|
| 3231 緯創 | 186.50 | 269.1093 | **+44.29%** | **可以**（唯一一檔） |
| 2345 智邦 | 1,855.00 | 2,564.7702 | +38.26% | 不足 |
| 6213 聯茂 | 505.00 | 689.1730 | +36.47% | 不足 |
| 6781 AES-KY | 1,010.00 | 1,363.1467 | +34.97% | 不足 |
| 2344 華邦電 | 179.50 | 235.4225 | +31.15% | 不足 |
| 3017 奇鋐 | 3,430.00 | 4,071.4923 | +18.70% | 不足 |
| 6442 光聖 | 1,575.00 | 1,843.9937 | +17.08% | 不足 |

我另外核對了 `owner-requirements` gate 在 9/16 價格下的說法（緯創 +47.05%、華邦 39.30–40.41%、智邦 39.39%）與 r116 在 9/18 價格下的說法（+44.29%／+31.15%／+38.26%）：**兩套都對，差別只是價格日**，不是有人算錯，也不是有人挑對自己有利的那組。緯創在兩個價格日都跨 40%，是唯一一檔。

**不可以拿來湊的四種東西**（r116 已一一擋掉，我複核同意）：
- 敏感度上緣不是基準（AES-KY 28x 的 +58.24%、智邦 bull 30x 的 +108.79%）
- 外部年度目標回推不是同窗模型（技嘉 +39.14–40.00%）
- 情境假設不是基準（勤誠要 2026H2 EPS 達 H1 的 1.5 倍才有 +41.13%，基準只有 +29.39%）
- 倍數敏感不是核心（世芯 +43.02% 靠 25x，20x 只剩約 +14.4%）

**講師在台上該講的**：「我研究到現在，同一個價格日、同一個獲利窗口、可以重算的核心模型，只湊得出一檔。其他四檔我留在條件席，每一檔缺什麼、要補到多少才能升格，都寫在卡上。我不會為了湊到三檔就把條件上緣改名叫基準。」這比湊三檔有說服力，而且是唯一誠實的講法。

---

## 5. 不因為測試 PASS 就寫成完成（brief 第 3 點）

本輪跑的 gate（全部實際執行，非引用歷史收據）：

| gate | exit | 說明 |
|---|---|---|
| `check-owner-requirements` | **1** | 正確：印 NO-GO 並列 5 項 OPEN。我第一次用 `\| tail` 讀到 exit=0，那是 pipe 吃掉的 exit code，真值是 1，gate 有牙 |
| `check-final-checklist` / `check-current-course-sync` / `check-content-seams` / `check-doc-counts` / `check-user-requirements-consistency` / `check-native-receipt-evidence` / `check-cross-doc-facts` / `check-candidate-board` / `check-conditional-appendix` / `check-figures-render` / `check-direction-evidence-matrix` / `check-pen-market-game` | 0 | 各自的 `claim` 欄都有寫明邊界，沒有一支宣稱涵蓋真人或硬體 |
| `check-manifest-provenance`（本輪新增） | 0 | 15 項；三支 mutant 全 KILLED |
| `check-tracked-validation-assets` | **1** | 既有缺口，見 6.1 |
| `check-run-all-wiring-mutation` | **1** | 因上一項 baseline 紅而拒絕跑，這是正確行為（紅基準線會讓每支 mutant 都像被殺） |

**我額外驗了兩支 gate 自己有沒有牙**，不是看它印 PASS 就信：

- `check-doc-counts` 的 `statements_checked` 只有 1，初看像零覆蓋。把「投影55頁」改成「投影56頁」→ **KILLED**，訊息指名 classroom.html 的實際 slide 數是 55。再注入三句沒人寫過的錯數字（課後卡 99 / 問答 77 / 實物圖 88）→ orphan-digit guard **抓到 3 條**，訊息是「有一個沒被任何句式認出來的數字…句式換了 gate 就量不到」。所以 `statements_checked: 1` 是「目前沒人寫那些數字」，不是「寫了也不驗」。**這一項不是缺陷，我先前的懷疑是錯的。**
- `check-run-all-wiring-mutation` 在我新增 gate 但還沒接上 STEPS 時立刻翻紅並指名我的檔，機制有效。

**以下五項本輪一律不升格，任何 gate 的 PASS 都不能代替**：

| 項目 | 現況 | 缺什麼 |
|---|---|---|
| 真人彩排 | 五輪 API 9/9、1／7／19 人規則模擬、投影 375／1280／1920 無水平溢位 | 真人吐槽、節奏、卡住點、收尾效果。模擬人數不是人 |
| 駁二 D 教室投影 | Chromium 五視窗 fit 通過 | 現場亮度、後排字級、圖表辨識 |
| iPhone Safari 真機 | Playwright Chromium `isMobile=true` 390×844（manifest 自己標 `PASS_WITH_GAME_WIDTH_WARN`，遊戲頁固定 435px） | 真機 Safari。headless Chromium 不是 Safari |
| 跨帳號 viewer | Artifact 工具端回報 private／owner | 第二個帳號實際讀回 |
| 兩條 Artifact lane 的獨立性 | 兩份 readback byte-identical | 見 1.3：需要各 lane 自己的請求層證據 |

U01–U70 矩陣與 `check-owner-requirements` 對這五項的處置本來就是誠實的（U24/U25、U37、U41、U61、U67 標 OPEN／部分完成），本輪沒有任何一項被改寫成完成。

---

## 6. 本輪沒有修、但下一個人該修的

### 6.1 乾淨 checkout 重現不出這一輪驗過的東西（既有，規模已量）

`check-tracked-validation-assets.mjs` 恆紅。它的 oracle 是對的——比的是 index 的 blob 和工作樹的檔一不一樣，不是只比名字在不在 index（它的註解自己寫了為什麼要升級：「新增／刪除看得見，覆寫完全看不見」）。實測規模：

- **7 個 runner 搆得到的檔完全沒被追蹤**：`game-live/controller.html`、`game-live/projection.html`、`game-live/rounds.json`、`verify-local-surface-emulation.mjs`、`research-coverage-view.mjs`、`sync-r82-yageo-zerone.mjs`、`research-coverage-status.json`
- **42 個檔 tracked，但 staged blob 不是這一輪跑的那份**，包含 `build-course-materials.mjs`、`build-course-hub.mjs`、`9月20日-奎叔備課新版入口.md`、以及 **`r72-fixed-model-reprice-20260918.json`**（HEAD 的 blob 是 `e3b0c442…`，也就是空檔）

最後那一項有實質後果：第 3.1 節整條凱基金的數字鏈都建立在 `r72-fixed-model-reprice-20260918.json` 上，而乾淨 checkout 拿到的是空檔。**這一輪所有引用 r72 的驗算，在別的機器上重現不出來。**

本輪沒有修，因為工作樹有 1,291 個未收斂的變動、且有並行 session 在寫，分不出哪些是誰的。我只 stage 了自己動過的 7 個檔。這個 gate 恆紅太久，訊號已經被當成噪音，這本身就是風險。

### 6.2 課後包的凱基金那一列（第 3.1 節）

`after-class.html` 是 2.5MB 的 build 產物，來源是 `r72-fixed-model-reprice-20260918.json` 的 `gaps[0]` 字串，要改就得改研究資料 + rebuild + 重發 VM + 重發 Artifact，會破壞 R88 凍結。本輪是第二審查者 lane，不動凍結產物。

下一次解凍時，最小的正確修法是兩件事，而且順序不能反：
1. 改 `r72` 對 PB 法的處置——`kind: "pb_comparable_base"` 的 row 不可以沿用舊倍數換新價格，要嘛連比較倍數一起換日（就是 R103 做的），要嘛就不要產 `new_upside_pct`。這是根因。
2. 改掉 `gaps[0]` 的「同日」字樣，因為那句話被沿用到 9/18 之後已經不成立。

只改字串不改第 1 項，是同一個 class 下次換個股票再犯一次。

### 6.3 兩支需要新收據型態的宣稱

- `lane-verify.json` 的 "two independent readbacks"（第 1.3 節）
- `live-http-r88-reread.json` / `live-http-r122-reread.json` 兩個檔名指向同一份 bytes（第 1.2 節）。要嘛真的各跑一次並各自留檔，要嘛把 manifest 的兩個欄位合成一個，不要用兩個欄位名製造兩份證據的印象。

---

## 已完成

- 本機 9 個 canonical asset 的 sha256／bytes 逐檔重算，與 manifest 宣告 9/9 相符。
- VM 12 條路由（7 materials + 5 service）與 Artifact Version 95 的 dewrapped core，與本機逐 byte 相符，無內容落差。
- 修好 manifest 三處同檔自相矛盾：`public_rollback_id`（錯指 R120，照它回滾會多退一輪）、`release_note`（落後一版）、`public_service_routes.course.sha256`（落後兩天）。
- 修好 F1 在兩份驗收文件裡的過度宣稱：計數那一項結案，F1 整體仍 OPEN，凱基金尾差仍在凍結產物裡。
- 新增 `check-manifest-provenance.mjs`（15 項檢查、expected 從磁碟與收據取、缺欄位 fail closed），三支 mutation 全 KILLED，已接上 `run-all-checks.mjs` STEPS（47→48），四處項數宣告同步，已 `git add`。
- 驗證 `check-doc-counts` 的 orphan-digit guard 真的有牙（注入三個錯數字全被抓），確認 `statements_checked: 1` 不是缺陷。
- 完整追出凱基金三組數字與華邦電三組數字的來源與算術，每一個數字都追到官方收盤原件；寫出講師可直接照念的兩段口徑。

## 仍部分完成

- **U24/U25｜3–5 檔 40–50%**：只有 3231 緯創一檔（9/18 +44.29%，9/16 +47.05%，兩個價格日都跨線）。其餘六檔在同窗基準下是 +17.08% 到 +38.26%。不湊。
- **U37／U41｜10/10 互審**：本機可重現的幾何、版面、遊戲互動契約已補驗；真人、實體投影、真機 Safari、跨帳號 viewer 未驗，不宣告 10/10。
- **U61｜三主線勝出**：已實際換線，研究順位有同口徑證據；沒有全市場同口徑估值或 Q4 相對報酬可證明四個方向勝出。
- **U67｜遊戲**：五輪／四動作／開場 1000／轉缺漲財／現場填價全部在 `game-live/rounds.json` 與 manifest `live_game` 對得上，本機互動契約完成；真人反應未測。
- **課後包的凱基金 +4.32%**：研究方已在 R103 標記該算法不能當同日比較，全市場地圖已更正為 +2.46%，凍結的課後包未收到更正。

## 下一個可直接執行的修正

1. **修 `r72` 對 PB 法的處置，再改 `gaps[0]` 的「同日」字樣**（第 6.2 節）。順序不能反——只改字串是同一個 class 換檔股票再犯。這是本清單裡唯一會改到學員看得到的錯誤宣稱的一項。
2. **收斂 `check-tracked-validation-assets` 的 42 + 7 個缺口**，優先 `r72-fixed-model-reprice-20260918.json`（HEAD 是空檔，凱基金整條數字鏈在乾淨 checkout 上重現不出來）與 `build-course-materials.mjs`（所有出貨頁的 builder）。這支 gate 恆紅太久已被當噪音。
3. **讓 R122 的兩份 live-http 收據名副其實**：各跑一次各自留檔，或把 manifest 那兩個欄位合成一個。現在是一份 bytes 掛兩個欄位名。
4. **給 Artifact 雙 lane 一個有鑑別力的 witness**：各 lane 自己的請求層證據，或把 `lane-verify.json` 的 claim 降級成它真正能證明的那句。
5. **把第 3.3 節那兩段口徑放進講師手卡**（不動凍結出貨頁），讓凱基金與華邦電被追問時有話可講。
