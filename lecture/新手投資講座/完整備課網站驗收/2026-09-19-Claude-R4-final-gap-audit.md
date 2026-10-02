# R27／V46 修正後最終逐點反駁審查（只讀封存）

封存說明：本報告是 Claude Opus 5 的只讀審查原文；其中 C 類接縫已在 R27／V46 收口後修正，B 類外部／研究邊界仍以現行 owner gate 為準。

審查時間：2026-09-19(Sat) 04:32–04:50 CST
審查者 session model：Opus 5（`claude-opus-5`）
模式：只讀。本輪未修改任何課程檔、收據、VM 或 Artifact。
報告路徑：`.tmp/claude-final-gap-audit-20260919-r4/claude-report.md`

> 本報告把「我親手重跑並看到輸出」與「我只是讀到別人寫的收據」分開。
> 凡是寫「我重算／我重抓」的，指令與輸出都在下面；凡是只讀到宣稱的，一律歸 B 或 C。

---

## 0. 我實際跑了什麼

### 0.1 `run-all-checks.mjs`

```
node docs/self-media/lecture/新手投資講座/run-all-checks.mjs
EXIT=0
{"result": "PASS", "ran": 28, "failed": 0, ...
 "claim": "arithmetic, string contracts and local Chromium layout only;
           not a rehearsal, not a projector, not a publication receipt"}
```

28 步全 PASS，`"ok": false` 出現 0 次。**它自己最後一行就說了它不是彩排、不是投影機、不是發布收據**——這句話是對的，後面 B 類就照這條界線走。

### 0.2 `check-owner-requirements.mjs --report-only`

```
EXIT=0
STRICT OWNER ACCEPTANCE GATE
Result: NO-GO (static build is not owner completion)
```

六列：U04/U28 `[CLOSED]`、U63 `[CLOSED]`、U23-U25 `[PARTIAL]`、U49/U61 `[PARTIAL]`、U37 `[OPEN]`、U67 `[OPEN]`。最後一行 `This gate intentionally fails until external/research evidence is attached.` 這支 gate 沒有把 28/28 PASS 冒充成完成，行為正確。

### 0.3 三份收據我逐列重算，沒有只讀

- `.tmp/course-hub-20260919-r27/live-http-r27-reread.json`
- `.tmp/course-artifact-sync-20260919-r27/native-receipt.json`
- `.tmp/course-artifact-sync-20260919-r27/verify.json`

重算方法與結果見下一節。

---

## A. 本輪已修正且有實際證據

以下每一條，證據都是我這一輪自己產生的，不是轉述收據。

### A1. VM 六頁 R27：我自己重抓一次，六頁全中

我沒有信 `live-http-r27-reread.json`，我重新對同樣六條 HTTPS 路由發請求：

```
course-hub       200  6253      92e972201d2322c38835839f234a9637036127429c33125ba07a9318f7ee852f
classroom        200  2335881   a222b045ec1d5aa2b93ea779262f5268293f7f257c13778a249541068ee22fd9
after-class      200  2031507   3bef367c0b1271cbee0d354deaf0124bab12342a1a9305cd2853cd0862034430
arrival          200  2763      9e80d5a3c641c48d6f399c612ea21f9834fff3509350f6a5986918f8a1886722
market-observer  200  1917235   ed249ca9aeaeb2e119b33c7986dcfd5e06449f0ea30424ffa9161b7e2c0ce53e
pen-market-game  200  35596     5fd26976ad309e0ac551c79fdd88b6c3a2925c1d827a7144e58424e2c44ef0f2
```

這六個 SHA 同時等於四個地方：
1. 我剛才自己抓下來的 body（上表）
2. `live-http-r27-reread.json` 的 `sha256` 與 `local_sha256`
3. `.tmp/course-hub-20260919-r27/manifest.sha256` 與 `materials/`
4. repo 現行檔 `docs/self-media/lecture/新手投資講座/分享教材/*.html`

也就是說「repo 的檔 → 發布包 → 線上實際回應的 bytes」這條鏈我親手接通了。`release_id` `80fbe7a0…`、`rollback_id` `ae4d4108…` 與 `current-materials-manifest.json` 的 `public_release_id`／`public_rollback_id` 一致。

**這一條可以宣稱：VM 六頁確實在線、確實是現行 bytes。**

### A2. Artifact Version 46：我自己重讀一次，version_id 與 bytes 都對上

我用原生 Artifact 工具重新讀一次（帶自己的 `out_dir`，所以是獨立檔，不是覆蓋別人那份）：

```
File saved: .../artifact-readback/index.html (2134978 bytes,
sha256 75a1a74a5debc2fbd5698ec329cfc769385aaaa009dea58fbaa719274de32bba)
— "index.html" from version 1789763170-3e57
```

`1789763170-3e57` 就是 `native-receipt.json` 寫的 `after.version_id`。然後我用 `Buffer.indexOf` 自己定位包裝層（不採用收據給的偏移量）：

```
fresh readback off=355 len=2134978 equal=true suffix=15
```

前面 355 bytes、後面 15 bytes（`\n</body></html>`），中間 2,134,608 bytes 與本機 `奎叔完整備課-2026-09-15.html` **逐 byte 相等**，SHA `8ab54dc035de37ba…`。收據裡那四路 lane 檔我也各自重算，四份 off 都是 355、四份都 `equal=true`。

**這一條可以宣稱：同一個 Artifact ID（`145917dc-…`）上的現行版本內容，等於本機私人來源。**

一個誠實的縮小範圍：收據的 `independence_evidence` 說兩路純讀之間有 `cp` 再 `rm`、所以第二次是真的重抓——**那是執行者自述，我沒有外部見證**。磁碟上那四個 lane 檔現在 SHA 完全相同，所以它們不是「四份獨立 diff」。不過這不影響結論，因為我自己重抓了一次，拿到同樣的 bytes。

### A3. U01–U70 矩陣：摘要與逐列一致，沒有分岔

我用程式數，不用眼睛掃：

- 表格列數 70，ID 去重後 70，`U01`–`U70` 連號無缺（gate 的 regex 也在鎖這件事）
- `已落地` 60 列、`部分完成` 10 列，加起來 70
- 那 10 列的 ID 是：**U23 U24 U25 U27 U37 U41 U48 U49 U61 U67**

跟 brief 給的清單完全相同。摘要那句「60 條已落地，10 條部分完成」與逐列狀態沒有分岔。`完整備課原生網站-驗收紀錄.md` 也記了這次是從舊摘要的 65／5 改正過來的——改正方向正確。

### A4. 場地與時間：五份對外物料互相一致，而且算術對得起來

| 檔 | 14:00 | 150分鐘 | 15:35 | 55分鐘 | 16:30 | 駁二 | Google Maps |
|---|---|---|---|---|---|---|---|
| `新手投資講座-對外招生版.html` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `新手投資講座-招生簡章-PDF版.html` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `新手投資講座-報名資訊.html` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `新手投資講座-雙海報.html` | ✔ | ✔ | ✔ | ✔ | ✔ | — | ✔ |
| `LINE講座海報-直式.html` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `分享教材/arrival.html`、`course-hub.html` | ✔ | ✔ | ✔ | — | — | ✔ | ✔ |

算術自洽：40＋10＋35＋10＝95 分鐘，14:00＋95 分＝15:35；15:35→16:30＝55 分鐘；95＋55＝150 分鐘。U06／U12 也有把「原始口語說的 90 分鐘」與「含休息 95 分鐘」的差寫進備註，沒有把兩個數字混成一個。

### A5. 遊戲：不是只有規則文字，該有的實體都在

我分別數 `一支筆市場遊戲-15分鐘教案.md` 與 `一支筆市場遊戲-投影版.html`：

| 要求 | 教案 | 投影版 | 錨點 |
|---|---:|---:|---|
| 學員全是股民 | 11 | 5 | 教案第 109 行、第 2 幕原文：「你們全部都是股民，我是主力也是發消息的人，全場只有我一個對手方」 |
| 講師＝主力＝發消息者 | 31／29 | 10／7 | 教案第 14 行：「講師扮主力，也是發消息的人；分桌老師是同一主力…的現場窗口」 |
| 20 秒互嗆／陷害 | 7／16／8 | 4／5／4 | 教案第 144 行：點名只是起手、被點的桌立刻回一句、**分桌老師在 20 秒到點收尾**、不改報價不進帳 |
| 吸籌／派籌圖 | 10／12 | 3／2 | 教案第 214–234 行：第 11 幕三輪流向表＋**第 12 幕同一組數字的折線圖**（主力 4→6→8→4、股民 8→6→4→8，交叉在第二三輪之間） |
| 四桌節奏 | 8 | 3 | 教案第 31 行時程、第 73 行黑板／投影備置 |

投影版有 15 幕、19 個 `<svg>/<polyline>/<path>`，所以吸派籌那張圖是真的畫出來的圖形，不是只有文字敘述。舊版那套「四種身分、跨桌撮合、算帳本」已在教案第 9 行明文記錄為被推翻的舊設計。

### A6. 五檔候選：我用原始價格檔重算，五檔全部可重現

價格全部來自一次性原始回讀，不是轉述：

| 代號 | 名稱 | 9/16 收盤 | 來源（我實際打開的檔） | 條件價 | 我重算的空間 | 文件寫的 |
|---|---|---:|---|---:|---:|---:|
| 3231 | 緯創 | 183.0 | `raw/3231-prices.json` date=2026-09-16 | 17.9406×15＝269.11 | +47.05% | +47.05% |
| 2344 | 華邦電 | 169.0 | `raw/2344-prices.json` date=2026-09-16 | 235.42／237.29 | +39.30%／+40.41% | 同 |
| 3661 | 世芯-KY | 3345.0 | `raw/3661-prices.json` date=2026-09-16 | 191.36×25＝4784.00 | +43.02% | +43.02% |
| 2376 | 技嘉 | 350.0 | `original-candidates-price-20260916.json`（TWSE MI_INDEX 官方列，收盤欄 `350.00`） | 31.21×15.70＝490.00 | +40.00% | +40.00% |
| 8210 | 勤誠 | 883.0 | 同上，收盤欄 `883.00` | 1246.21（19 倍×1.5 倍 H2） | +41.13% | +41.13% |

華邦未計 CB 的 241.41／+42.84%：`30.176×8＝241.408`，`241.408/169−1＝42.84%`。用四捨五入後的 241.41 回推會得到 42.85%，差在顯示捨入，不是算錯。

### A7. 條件席沒有被冒充成 3–5 檔核心

三個地方互相咬合，沒有一處把五檔講成同強度：

- `conditional-candidate-basket-20260918.json` 的 `tier` 欄：緯創 `core_base`、華邦 `conditional_base`、世芯 `multiple_sensitive`、技嘉 `external_bridge`、勤誠 `conditional_sensitivity`；`strict_boundary` 明寫「不能改寫成五檔同等強度的核心基準或報酬保證」
- `9月20日-奎叔備課新版入口.md:47`：「五檔透明候選中，只有緯創與華邦來自這 10 家同窗模型；世芯、技嘉、勤誠是 R18 條件橋」
- `original-candidate-bridge-20260918.md:30`：「目前真正能以同一價格日、同一獲利窗口與可重算模型跨過 40% 的仍只有緯創」

而且台上優先講的緯創／智邦／奇鋐與 40–50% 籃子被明講成「兩把不同的尺」，沒有偷偷合併。

### A8. 掃描規模與方向覆蓋：數字前後一致，而且我從 JSON 重數過

`r18-direction-evidence-matrix-20260918.json` 共 20 個方向。我按 `status` 分類重數：

- 已建同窗口模型（含 CB 敏感度／條件橋變體）：**9 個**，`id` 1–9
- 待補（原件比較待補、事件已確認待補、PB 同口徑待補等）：**11 個**，`id` 10–20

`research-model-manifest.json` 的 `modeled` 陣列是 **10 家公司**（緯創、智邦、奇鋐、華邦、聯茂、台燿、光聖、創意、AES-KY、中砂），`unmodeled_directions` 是 11。「10 家模型／其中 9 家有可比倍數」的 9，是扣掉創意 3443（盈利模型已建、前瞻倍數待補），manifest 的 `_why` 就是寫這件事。

`1,975 檔／60 個市場×產業組／34 種官方名稱／57 檔具名聯集` 在 `入口:47`、`課堂主稿.json`、`資料使用索引`、`podcast/course-transfer-current.md:55` 出現的地方數字一致。

### A9. 收據已進 repo，與 `.tmp` 原件逐 byte 相同

`完整備課網站驗收/receipts/` 下兩個 round 目錄，我比對過：

```
native-receipt.json        repo == tmp   YES
verify.json                repo == tmp   YES
live-http-r27-reread.json  repo == tmp   YES
manifest.sha256            repo == tmp   YES
```

六份 `live-*.html` 的 SHA 也等於我剛才自己抓的線上 bytes。收據不是只活在會被清掉的暫存區。

---

## B. 仍是外部 gate／研究 gate，不能宣稱完成

這一節列的是**我這輪完全沒有能力驗**的東西。我驗的全部是算術、bytes 與 HTTP。

### B1. 真人、硬體、跨帳號（U37、U67）

零外部證據。要講清楚一件事：`2026-09-20-現場驗收記錄表.md` 是一張**空白表**。表存在不等於驗收發生；那張表每一列的「實際結果」欄現在都是空的，表頭自己也寫「沒有測到就寫『未測』」。具體缺：

- 35 人四桌真人彩排（三輪各桌秒數、主持提示、學員卡住點）
- 駁二２號共創基地 D 教室投影：亮度、色偏、最後一排可辨識度
- iPhone Safari 真機（390×844 Chrome 模擬**不算**，`check-deck-fits.mjs`／`verify-pen-market-projection.cjs` 跑的是本機 Chromium）
- 第二帳號開 Artifact 連結（目前 private owner，跨帳號可見性未測）

### B2. 研究門檻（U23／U24／U25、U49／U61）

同一價格日、同一獲利窗口、可重算模型跨 40% 的**只有緯創一檔**。其餘四檔各自掛條件：華邦要看 CB 條款（未定）、世芯要 25 倍研究定價、技嘉要年度 EPS 橋接＋15.70 倍同時成立、勤誠要 2026H2 EPS 達 H1 的 1.5 倍。三檔核心門檻沒有達成，也不該達成——目前的寫法是誠實的。

三主線（漲／缺／轉／財 下的散熱、ASIC、記憶體 CCL 等）的**相對報酬**要到 Q4 才驗得出來，現在只能說是研究優先序。

### B3. U48：本輪沒有跑在 Opus 5 high

`native-receipt.json` 記的是 `claude-opus-5`，不是 Opus 5 high。維持 `部分完成` 正確。（但這一列的文字本身寫錯了，見 C3。）

### B4. 市場結果

九月底到十二月的波段、五檔的條件價會不會到、三主線會不會勝出——全部是未來事件。任何 gate 都不該被讀成對這些的背書。

---

## C. 仍需修正的文件或接縫

按嚴重度排。C1–C3 是真的錯值印在現行檔裡，不是措辭問題。

### C1 ⭐⭐ 現行 manifest 裡留著 R26 的舊 bytes，而且 28/28 gate 結構上看不到

**檔案**：`docs/self-media/lecture/新手投資講座/current-materials-manifest.json:84`

```json
"canonical_sha256": {
  ...
  "speaker_notes": "af8a138c1616d93cde0bc5e301a1ef6c713f79a2828a06571915d746c044bc28",
  "ad_pdf": "8a098c3d8809ee8695fdaa61b897d8502200ab2dd426c6083a443368bafd6767"
}
```

`canonical_assets.speaker_notes` 指的是 `奎叔完整備課-2026-09-15.html`。我逐一重算八個 canonical asset 的 SHA：

```
OK   course_hub        92e972201d2322c3 == 92e972201d2322c3
OK   classroom         a222b045ec1d5aa2 == a222b045ec1d5aa2
OK   after_class       3bef367c0b1271cb == 3bef367c0b1271cb
OK   market_observer   ed249ca9aeaeb2e1 == ed249ca9aeaeb2e1
OK   arrival           9e80d5a3c641c48d == 9e80d5a3c641c48d
OK   game_projection   5fd26976ad309e0a == 5fd26976ad309e0a
BAD  speaker_notes     manifest=af8a138c1616d93c  actual=8ab54dc035de37ba
OK   ad_pdf            8a098c3d8809ee86 == 8a098c3d8809ee86
```

`af8a138c…` 不是憑空來的——它是 **R26 那一輪**的 Artifact body SHA：

```
.tmp/course-artifact-sync-20260919-r26/verify.json:4:  "sha256": "af8a138c…"
.tmp/course-artifact-sync-20260919-r26/native-final-reply.md:36: | 長網址，無 path | 2134951 | af8a138c…
```

R26 是 2,134,951 bytes，現行 R27／V46 是 2,134,608 bytes。**現行 manifest 把講師私人備課稿釘在一個已經不存在的 byte 狀態上。**

**為什麼 28/28 全綠還是漏掉**：`check-current-course-sync.mjs:25-32` 的 `expected` 是**手寫列舉**六個 key：

```js
const expected = {
  '分享教材/course-hub.html': materialsManifest.canonical_sha256.course_hub,
  ... 共六列 ...
};
```

`canonical_assets` 有八個 key，`expected` 只列六個。`speaker_notes` 與 `ad_pdf` 從來沒有進過這個比對迴圈，所以它們的值是對是錯，這支 gate 結構上量不到。`ad_pdf` 剛好還是對的，純屬運氣。

**還有第二層問題**：同一個事實在這份 manifest 裡存了兩份。`private_artifact.current_source_sha256` = `8ab54dc0…`（正確，而且 gate 第 60 行有真的比對它）；`canonical_sha256.speaker_notes` = `af8a138c…`（過期，沒人比對）。兩個欄位描述同一個檔的同一件事，只有一個會被檢查——這就是為什麼它能過期而不被發現。

**修法**：`expected` 改成從 `canonical_assets` 的 key 迴圈產生（`Object.entries(canonical_assets).map(([k,rel]) => [rel, canonical_sha256[k]])`），任何新增 asset 自動納入；同時砍掉重複的那個欄位，讓「講師稿的現行 SHA」只有一個落點。

### C2 ⭐⭐ 現場驗收表叫講師開 Version 44，現行是 Version 46

**檔案**：`docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-現場驗收記錄表.md:31`

```
|講師 Mac|開私人 Artifact Version 44，確認能讀到私人講稿| |未測前保持 OPEN|
```

現行是 Version 46（`1789763170-3e57`），我這輪重讀確認過。這張表是**講座當天講師手上要照著做的那張**，寫錯版本號的成本不是文件不整齊，是當天照表操作會去確認一個不存在的版本。

**為什麼 gate 看不到**，兩層都失效：

1. `check-current-course-sync.mjs:12-18` 讀的六份檔是 `入口`、`資料使用索引`、`完整問題清單逐項落地`、`最終清單複核`、`U01-U70逐項對照`、`完整備課原生網站-驗收紀錄`。**`2026-09-20-現場驗收記錄表.md` 不在裡面。**
2. 就算在裡面也抓不到——第 50 行的過期標籤 regex 是

```js
const staleVersionLine = /\b(?:R(?:2[1-4])|Version\s+(?:3\d|4[0-3])|V(?:1\d|2\d|3\d|4[0-3]))\b/;
```

`Version 4[0-3]` 只蓋到 43。44、45 落在範圍外。這是列舉式偵測的典型破口：每次版本往前走，regex 的上界就自動變成新的漏洞。

**修法**：把現場表加進讀取集；過期判定改成「比對 manifest 的 `private_artifact.version` 字面值」而不是列舉舊版號區間——任何不等於現行標籤的 `Version NN` 就紅。

### C3 ⭐ session model 三對一矛盾，而且錯的那一列自稱「以原始收據為準」

| 檔案 | 寫的值 |
|---|---|
| `完整備課網站驗收/2026-09-18-U01-U70逐項對照.md:60`（U48） | `claude-fable-5-1` |
| `完整備課網站驗收/完整問題清單逐項落地.md:48` | `claude-fable-5-1` |
| `.tmp/course-artifact-sync-20260919-r27/native-receipt.json` `session_model.model_id` | `claude-opus-5` |
| `current-materials-manifest.json` `private_artifact.session_model` | `claude-opus-5` |
| `完整備課原生網站-驗收紀錄.md:52` | `claude-opus-5` |

U48 那一列的「尚缺／邊界」欄原文是「**以本輪原始收據標示為準**」——但它引用的值跟原始收據不符。同一個資料夾裡三份文件講同一件事，兩個值。

跟 C1 同一個根因：`af8a138c…` 與 `claude-fable-5-1` 都是 **R26 那一輪**的值。R26 → R27 的更新漏了這兩處，而兩處剛好都在 gate 的偵測範圍外。

**修法**：這兩列的值改從 `native-receipt.json` 的 `session_model.model_id` 取；加一支斷言把「文件裡出現的 model id」與收據對齊（跟 C1 的 SHA 一樣，同一個事實不要存兩份手寫副本）。

### C4 `完整備課原生網站-驗收紀錄.md:61` 說「目前狀態以 R26 收據為準」

```
…該段當時狀態以當時的 R23 發布收據為準；目前狀態以本檔最上方 R26 收據與 VM 課程總入口為準。
```

但同一份檔第 1 行是「# 目前版本（本輪內容修正後，已完成 **R27** 發布）」，最上方那塊收據也是 R27／V46。這句話自稱在講「目前狀態」，卻指向 R26。

它躲過 gate 的方式跟 C2 不同：它在 `## 歷史互審與發布前收據` 這個 marker **之後**，而 gate 第 45-48 行會把 marker 之後的內容整段切掉再掃。切掉歷史區的設計本身沒錯，錯在這一句雖然位置在歷史區，內容卻是在宣告「目前」。

**修法**：把「目前狀態以…為準」這半句移到歷史區**之前**（那裡才會被掃），或直接改寫成 R27。

### C5 `2026-09-18-最終清單複核.md:61` 把 R25 與 Version 46 混在一句

```
R25 本機私人來源為 `8ab54dc035…`／2,134,608 bytes；本輪由 R25 原生收據完成 Version 46 publish/readback
```

SHA 與 bytes 都是對的（等於我重算的值），但 round 標籤是 R25，本輪是 R27。讀的人會不知道 R25／R26／R27 哪個是現行。歸類為標籤漂移，不是錯值。

**修法**：統一成「R27（內容 R19）」，或明確寫「來源自 R25 起未變動，R27 重新發布」——後者才是實際情形。

### C6 現場驗收表的 Markdown 表格欄數不合，會渲染壞

**檔案**：`完整備課網站驗收/2026-09-20-現場驗收記錄表.md`

我逐行數 cell：

```
行 40  header     7 cells  |輪次|實際開始／結束|實到人數／各桌人數|四桌…|是否有一句互嗆／陷害|20 秒…|實際籌碼變化|
行 41  separator  6 cells  |---|---|---|---|---|---|
行 42-44 body     6 cells
```

以及：

```
行 29  header     4 cells  |裝置／身份|操作|實際結果|結論|
行 30  separator  4 cells
行 34  body       5 cells  |學員公開入口|用手機開 VM 總入口，點到簡報、課後包與交通頁| | | |
```

D 段（真人四桌遊戲）header 7 欄、separator 6 欄，多數 Markdown 渲染器會直接丟掉最後一欄 `實際籌碼變化`，或整張表不當表格渲染。這是一張**現場要手寫填**的表，欄位對不齊就等於當天記不到那一欄。

**修法**：D 段 separator 補成 7 個 `---`、三列 body 各補一個空 cell；C 段第 34 行刪掉多出來的那個 `|`。

### C7 條件籃子沒有下行情境，但研究資料夾自己的規則要求要有

**檔案**：`.../q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json`

五個 candidate 物件的欄位是 `price`／`condition_price`／`space_pct`／`tier`／`condition`／`next_check`／`space_label`，**沒有任何下行或失效價欄位**。

但同一個研究資料夾自己的規則 `q4-selection-20260917/README.md:28` 寫：

> 現股上漲40–50%的情境要有獨立獲利、倍數與期間依據，**並列下行情境**。若只在樂觀情境成立，就列樂觀情境，不稱基本預期。

逐檔查下行情境實際存在於哪裡：

| 檔 | 有沒有下行情境 | 在哪 |
|---|---|---|
| 緯創 3231 | 有 | `wistron-forward-model.md:5` 熊情境 110.67 元／−39.36% |
| 世芯 3661 | 有（營收三情境） | `asic-common-window.md:140-148` 熊／基準／牛 |
| 華邦 2344 | 有，但**不在印出數字的那份模型裡** | 熊情境在 `winbond-forward-model.md:35,49,68`；而籃子印的 +42.84% 是 `winbond-common-window.json` 的 `forward_eps 30.175977…×8` 算出來的。`research-model-manifest.json` 的 `_round8_note` 自己就記過這兩份檔曾被搞混 |
| 技嘉 2376 | **沒有** | `original-candidate-bridge-20260918.md:9` 只有 +39.14%／+40.00% 的外部上檔線索 |
| 勤誠 8210 | **沒有** | 同檔敏感度表最低是 1.00×／+17.65%——那是「上檔比較小」，不是「會跌到哪」 |

`check-candidate-board.mjs` 與 `check-candidate-board-mutation.mjs` 都沒有檢查下行欄位存在。

**修法**：籃子 JSON 每檔加 `downside` 欄（技嘉、勤誠若真的算不出來，就明確填「無獨立下行模型」而不是留空）；華邦那一列的 `price_source` 之外再加 `model_source`，指明 +42.84% 出自 `winbond-common-window.json` 而非 forward model，避免 `_round8_note` 記過的那個混淆再發生一次。

### C8 現行 manifest 的收據指標指向會被清掉的 `.tmp/`

**檔案**：`current-materials-manifest.json:6`

```json
"public_release_receipt": "../../../.tmp/course-hub-20260919-r27/live-http-r27-reread.json",
```

`vm_routes_latest_reread_receipt` 也指同一個 `.tmp/` 路徑。但 repo 內已經有一份 byte 相同的存檔（我比對過，SHA 一致）：`完整備課網站驗收/receipts/course-hub-20260919-r27/live-http-r27-reread.json`，而且 manifest 自己也有 `vm_routes_latest_reread_receipt_archive` 欄指著它。

`.tmp/` 是可拋棄目錄。主指標指向拋棄區、存檔指標指向保留區，清一次 `.tmp/` 主指標就斷，而且斷了不會有任何 gate 變紅。

**修法**：主指標改指 `receipts/` 那份，`.tmp/` 那份降為 `*_scratch` 或直接拿掉。

### C9（低）Podcast 交接：實質內容有，但「三把尺」這個教具名稱沒過去

`docs/self-media/podcast/course-transfer-current.md`：

- **有**：四因子「漲、缺、轉、財」逐檔套用（緯創「轉、財」、華邦「漲、缺、財」、聯茂「漲、財」等）
- **有**：AI→人的生活→企業買服務→台灣接單這條傳導（§讓聽眾聽得懂的傳導 整段）
- **有**：個股白話推理（「緯創把零件整合成客戶能啟動的設備」「奇鋐解決熱散不掉就降速」「華邦 NOR 保存開機指令與韌體」）
- **有**：完整 PE 口播算式（7,682.84 億＋9 月假設 3,700 億→Q3 11,382.84 億→每 100 元逐項扣→四季 659.83 億÷36.78 億股＝17.94 元×15 倍）
- **缺**：「三把尺」這個**名稱**一次都沒出現（`grep -c 三把尺` ＝ 0）；PB 只出現一次（凱基同口徑比較），PS 作為尺完全沒提

課堂教的是 PE／PB／PS 三把尺，交接文件只帶了 PE。如果 podcast 要延續這個教具，名稱與另外兩把尺要補；如果本來就只打算帶 PE，那在交接文件裡寫一句「本輪只帶 PE，PB／PS 留在課程端」，讓下一個人不用猜。

另外：brief 說的「三份交接文件」裡，`cowork-inbox-handoff.md:3` 自己第一句就是

> **未啟用的設計草案。2026-09-17 本人改決定週五由本機 Claude Code 主筆，本文件不可作正式交稿指令。**

它標示得很清楚，不是缺陷。但把它算成三份現行交接文件之一會高估實際在運作的交接管道數量——實際生效的是 `cowork-workflow.md` 與 `course-transfer-current.md` 兩份。

---

## 不能宣稱的事（明講）

為了不讓這份報告被誤讀，把界線寫死：

- 我驗到的是**算術、bytes、HTTP 狀態碼、檔案內容一致性**。
- 我**沒有**驗到：真人彩排、駁二現場投影效果、iPhone Safari 真機、跨帳號 viewer、任何市場報酬。
- `run-all-checks.mjs` 28/28 PASS **不是**驗收通過；它自己的 `claim` 欄就寫了它只涵蓋 arithmetic／string contracts／local Chromium layout。
- `check-owner-requirements.mjs` 的 NO-GO 是**正確行為**，不是建置失敗。
- A 節那些「可以宣稱」的句子，範圍僅限該條列出的那個事實，不外推。

---

## 三類彙總

**A（本輪已修正且有實際證據）**：VM 六頁 R27 線上 bytes ＝ 發布包 ＝ repo 現行檔（我自己重抓）；Artifact Version 46 內容 ＝ 本機私人來源（我自己重讀＋重算 wrapper 偏移）；U01–U70 摘要與逐列一致（70／60／10，ID 完全吻合）；場地與時間五份對外物料一致且算術自洽；遊戲五項要求在教案與 15 幕投影都有實體落點；五檔候選價格與條件全部可從原始檔重算；條件席未被冒充核心；20 方向／9 建模／11 待補與 10 家模型／9 家倍數前後一致；收據已進 repo 且與暫存原件逐 byte 相同。

**B（仍是外部／研究 gate）**：U37、U67 的真人四桌彩排、駁二 D 教室投影、iPhone Safari 真機、跨帳號 viewer——零外部證據，現場表是空白表；U23／U24／U25 只有緯創一檔同窗核心，三檔 40–50% 門檻未達成；U49／U61 三主線相對報酬待 Q4；U48 本輪未跑 Opus 5 high；所有市場結果。

**C（仍需修正）**：C1 `current-materials-manifest.json:84` speaker_notes 釘在 R26 舊 SHA 且 `check-current-course-sync.mjs:25-32` 只列舉 6／8 個 asset 所以量不到（同一事實存兩份，只有一份被檢查）；C2 `2026-09-20-現場驗收記錄表.md:31` 寫 Version 44（現行 46），該檔不在 gate 讀取集且 stale regex 上界只到 43；C3 U48（`2026-09-18-U01-U70逐項對照.md:60`）與 `完整問題清單逐項落地.md:48` 寫 `claude-fable-5-1`，收據與另外兩處是 `claude-opus-5`；C4 `完整備課原生網站-驗收紀錄.md:61` 說目前狀態以 R26 為準；C5 `2026-09-18-最終清單複核.md:61` R25 標籤與 V46 混寫；C6 現場表 Markdown 表格欄數不合（行 40／41、行 34）；C7 條件籃子五檔皆無 downside 欄，違反該資料夾 `README.md:28` 自訂規則，技嘉與勤誠全無下行情境；C8 manifest 主收據指標指向 `.tmp/`；C9 Podcast 交接缺「三把尺」名稱與 PB／PS。

C1、C2、C3 同一個根因：**R26 → R27 更新時有三個值沒跟上，而三個值剛好都落在列舉式 gate 的覆蓋範圍外**。建議一併改成從單一權威欄位推導，而不是再補三條窄規則。

## 審查後修正回執（Codex，2026-09-19）

本報告 C1–C9 已逐項修正並重新跑 gate：manifest 的 speaker-notes SHA 與收據指標改為現行檔／repo 封存；現場表改 Version 46 並修正 Markdown 欄數；U48 與其他文件統一為 `claude-opus-5`；現行 R27／V46 標籤去除；候選五檔補 `downside.trigger／impact／check` 並由 `check-candidate-board.mjs` 鎖定；Podcast 交接補上 PE／PB／PS 三把尺。修正後 `check-current-course-sync` 23/23、`check-final-checklist` 15/15、`run-all-checks` 28/28。B 類的研究與真人／硬體／跨帳號證據仍保持 OPEN。


## R29／R48 收尾：Claude R28 兩項修正已採用（2026-09-19）

- Claude Opus 5 high 逐段檢查 `full-90min-runbook`，提出標題時間歧義、PB／PS 缺逐字算式兩項需修正；另提醒 AI 段明寫 CCL。
- 已修正 `課堂主稿.json` 並重建私人來源；公開 `classroom.html`／`after-class.html` bytes 未變，無需重新發布 VM。
- Artifact 同一 ID 就地更新至 Version 48／`1789765341-fa65`；來源 bytes 2,149,438、SHA `0eed402aee2bf714ac07b73c784cc22728e2e27674784083446f0529658b203b`；四路去 wrapper 後逐 byte equal。
- 尚未宣稱真人彩排、駁二投影、iPhone Safari、跨帳號 viewer。
