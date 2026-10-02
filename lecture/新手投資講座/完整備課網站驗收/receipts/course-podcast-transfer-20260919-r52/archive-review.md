# R52 唯讀互審 — Codex 封存收據優先修正

reviewer: Claude Opus 5 (high) · 2026-09-19 · 唯讀，未改任何檔、未 commit/push
methodology: live-run + independent SHA recompute（不是 static-diff）

## 0. 我實際跑了什麼

```
node docs/self-media/lecture/新手投資講座/check-owner-status-behavior.mjs
  -> {"result":"PASS", 4 cases}  EXIT=0
node docs/self-media/lecture/新手投資講座/check-owner-requirements.mjs --report-only
  -> EXIT=0 · CLOSED=5 · OPEN=5
     OPEN: U24-U25, U37, U41, U46, U67
node docs/self-media/lecture/新手投資講座/check-current-course-sync.mjs
  -> {"result":"PASS","checks":46}
node docs/self-media/lecture/新手投資講座/check-user-requirements-consistency.mjs
  -> EXIT=0 · source_sha256 659af3b4…
```

跑完後重新量封存四份 raw，SHA 仍是單一值 `260c6d1c…`（probe 的破壞/還原是 byte-exact），
`.tmp/owner-status-behaviour-probe/` 已清空、無殘留。

## 1. 獨立 SHA 核對（不是引用收據，是自己重算）

| 對象 | 我算出的 sha256 | 結論 |
|---|---|---|
| `奎叔完整備課-2026-09-15.html` | `659af3b4e465a32ed760d4a80127bbce2f3592d34e075c959cd8769c25b3fbec` | 2241295 bytes |
| 四份 `*-raw.html` | 全部 `260c6d1cd5facee1efd8c706400f2c18f0aaedf464dd12d0b4186dda9a571671` | 2241665 bytes |
| 四份 raw 切掉 `[0,355)` 與尾 15 bytes | `659af3b4…`，`Buffer.equals(source)` → **true**（四路逐一驗） |
| 四份 `*-body.html` | `659af3b4…` | 等於 source |
| 封存 raw vs `.tmp/course-artifact-sync-20260919-r51/lane-*/index.html` | **byte-identical，四路皆是** |

wrapper 實測是 355 + 15 = 370 bytes，頭 `<!doctype html><html…`、尾 `\n</body></html>`，
與 memory 記的「只加前 355 + 後 15，來源原封不動」一致。

**所以「四路原始 bytes 真的對 source」這句我確認成立**，而且封存檔跟本輪 .tmp 原始擷取是同一份 bytes，
不是事後重造的。這一層我接受。

## 2. 三個需要修正的具體問題

### 阻擋 1（最嚴重）· `lane-verify.raw.json` 不是原始檔，而被注入的那個欄位正好是 gate 的活 disjunct

交付說明寫「原始保留 `lane-verify.raw.json`」。實測不成立：

```
de9a0fa87cd86b062f84d6607692b0b91744f2e36c71166cdae9ab82aac35e1d  .tmp/course-artifact-sync-20260919-r51/lane-verify.json
fe13d8a4a519b06285edff380c416154b23511fce4ff420d26f2c9c1b4d712c2  …-r51-native/lane-verify.raw.json

$ diff .tmp/…/lane-verify.json …/lane-verify.raw.json
75,76c75,77
<   }
< }
---
>   },
>   "all_lanes_byte_equal": true
> }
```

原始擷取輸出**沒有** top-level `all_lanes_byte_equal`。它是被手寫加進去的。
而 `check-owner-requirements.mjs` 的 readback 判定正是：

```js
const artifactReadbackEqual = artifactReceipt?.readback?.all_four_body_equal_source_bytewise === true
  || laneVerify?.all_lanes_byte_equal === true
  || laneVerify?.all_lanes_byte_equal_to_source === true;
```

兩個會命中的 disjunct（`readback.all_four_body_equal_source_bytewise` 與
`lanes.all_lanes_byte_equal`）**都是後加的宣告欄位，原始 CLI 收據裡都不存在**
（`native-receipt.raw.json` 的 `readback` 是 `undefined`）。

為什麼這比「多一個欄位」嚴重：那個欄位同時被寫進了 normalized 檔**和它自己的對照組**。
以後有人拿 `lane-verify.json` 去 diff `lane-verify.raw.json` 想驗「只改了 path」，兩邊會一致，
於是這次注入永遠不會被發現——對照組被污染了，證據就不再是證據。
`docs/self-media/` 整個在 `.gitignore:81`（我用 `git check-ignore -v` 確認），沒有版控可回溯；
唯一的真對照組是 `.tmp/course-artifact-sync-20260919-r51/`，那是快取路徑，被清掉就再也對不回來。

事實層面這個 `true` 是對的（我第 1 節自己重算過）。錯的是它的來源宣稱。
**最小修正**：把 `lane-verify.raw.json` 換成 `.tmp/…/lane-verify.json` 的 byte-copy（目標 SHA `de9a0fa8…`），
另外在封存流程加一條斷言「`*.raw.json` 必須與該輪 .tmp 原始檔 byte-identical（.tmp 還在時 fail closed）」。
`native-receipt.raw.json` 這一份是乾淨的（`4932e19c…` 與 .tmp 原始檔完全相等），可以當範例。

### 阻擋 2 · 封存之後，「四路不是同一次抓取」這個檢查的鑑別力歸零

gate 有這段，註解寫得很清楚它要防什麼：

```js
// 四條 lane 必須是四個不同的檔。純讀的落檔名只由 artifact id + version 決定，
// 長短網址各讀一次會覆蓋同一個檔，於是「四路獨立回讀」可能其實只有一次抓取。
const artifactLanePathsDistinct = new Set(artifactLaneFiles).size === 4;
```

Codex 把四條 lane 的 `path` 改成同一資料夾內的四個 `*-raw.html` 之後，這個檢查只剩
「同一個資料夾裡有四個不同檔名」——`cp` 四次就能滿足，零鑑別力。
而原始收據自己承認的限制是相反方向的：

```json
"honest_limitation": "path reads used separate out_dir and are four independent files on disk;
 the two no-path bodies are independent fetches, not independent files."
```

真正有鑑別力的證據在 `four_lane_readback.no_path_cache_reuse_ruled_out`：
共用檔在兩次讀之間被刪除並斷言不存在、之後重新出現，
`long_lane_file_mtime 1789814309` → `short_lane_file_mtime 1789814324`（相差 15 秒）。
**這段沒有任何 gate 讀它**（我 grep 過全部 `*.mjs`）。
於是現況是：擋得住的那個檢查失去牙齒，有牙齒的那份證據沒接上電。

**最小修正**：gate 改讀原始欄位而不是檔名集合——斷言
`no_path_cache_reuse_ruled_out.shared_file_deleted_between_lanes === true`、
`short_lane_file_recreated === true`、`short_lane_file_mtime > long_lane_file_mtime`，
並保留 lane 的 `original_capture_path`（封存檔已經有留）作為 out_dir 分離的錨點。

### 阻擋 3 · 新增那一案的標題宣稱「despite intact temp」，但那條分支根本沒被走到

新增案的字串是
`'U04/U28 corrupted archived raw -> OPEN despite intact temp; restored -> CLOSED'`。
實際的 mutation 只 append 壞掉一份 `*-raw.html`。但收據來源的挑選是：

```js
const artifactReceiptPath = fs.existsSync(path.join(artifactArchiveDir, 'native-receipt.json'))
  ? path.join(artifactArchiveDir, 'native-receipt.json')
  : path.join(artifactTmpDir, 'native-receipt.json');
```

挑選條件是**封存 `native-receipt.json` 存不存在**，mutation 從頭到尾沒碰它，
所以「退回暫存」那條分支在這個 probe 裡不可達。這一案證明的是
「封存 raw 壞掉 → U04/U28 OPEN」（這是真牙齒，我跑過，有效），
但它證不到 precedence，標題卻是用 precedence 的措辭寫的——這是歸因錯誤，
以錯誤理由通過的 calibration 比沒有更危險。

而且 precedence 今天之所以安全是**偶然**的：我把兩邊的謂詞實際套上真資料算過——

```
disjunct1 status==='PUBLISHED_AND_VERIFIED'            : false   (封存收據沒有 status 欄)
disjunct2 verdict==='PUBLISHED_AND_FOUR_LANE_BYTE_EQUAL': false   (沒有 verdict 欄)
disjunct3 publish.new_version_id === manifest.version_id: true    ← 唯一命中的
```

`publish.new_version_id` 是 normalize 時才加的；.tmp 原始收據沒有這個欄位，
所以萬一封存收據不見了、退回暫存，`artifactPublished` 會是 false，gate 目前會 fail closed。
但這是靠「舊 CLI schema 剛好缺欄位」撐著的。下一輪 CLI 只要開始輸出 `publish.new_version_id`，
封存檔被刪掉或被換掉時，gate 就會安靜地用暫存收據報 CLOSED——也就是這次修正原本要關掉的那個 class 從新門走回來。

**最小修正**：在 `check-owner-status-behavior.mjs` 加第五案——暫時把封存的 `native-receipt.json`
移開（用同一支 `withTemporaryEdits` 保證還原），斷言 U04/U28 **不是** CLOSED；還原後再斷言 CLOSED。
這一案才真的釘住 precedence。

## 3. 查過但判定沒問題的（避免製造假警報）

- `check-final-checklist.mjs:36` 用 `path.resolve(root, native_receipt_archive)`，其他三支用 `path.join(C, …)`。
  看起來像 base 不一致，實測不是：該檔的 `root` 就是講座目錄本身（`path.dirname(fileURLToPath(import.meta.url))`），
  只是變數命名不同。四支解出來是同一個目錄。**不是 bug。**
- `parseWrapperPin` 走的是 `prefix_bytes/suffix_bytes` 分支，`headSha`/`tailSha` 是 `null`，
  所以 head/tail 兩個雜湊比對被跳過。但主要斷言（切 355/15 之後 `Buffer.equals(source)`）仍然跑，
  而且那個比對比雜湊頭尾更強（它釘住整份 body）。**可接受**，不列阻擋。
- `lane.stripped` 在 normalized 收據裡不存在，所以那條 `laneEntries.every(...)` 是 vacuous（恆真）。
  現況無害（`*-body.html` 已另由 `-raw.html` 的 unwrap 覆蓋），但它是一條 opt-in 的檢查，
  記一筆、不列阻擋。
- `native-receipt.raw.json` 與 .tmp 原始檔 byte-identical（`4932e19c…`），保留是誠實的。
- 其他未完列**沒有**被改綠：U24-U25 / U37 / U41 / U46 / U67 全部仍是 OPEN，
  `check-current-course-sync` 的 `open_boundaries` 仍列
  `research-40-50 / human-rehearsal / projector / real-mobile-device / cross-account-viewer`。
  U46 production gate 沒有被放寬（evidence 仍寫 `ep57 registry 尚不存在`、`production_files_written 尚非 true`）。

## 4. 回答 brief 的反駁題

**「這是否掩蓋未發布或造假風險？」**
未發布風險：沒有被掩蓋。U04/U28 的 claim 範圍是「bytes 同步」，不是「有人用瀏覽器看過」；
「沒人開過 Version 59」這件事由 U37 與 `open_boundaries` 的 `cross-account-viewer`／`projector`
繼續扛著 OPEN。兩者沒有衝突。
造假風險：**有一個真的**，就是阻擋 1——不是偽造數值（數值我自己重算過是對的），
而是把一個宣告欄位寫進了它自己的對照組，使得「事後能不能查出來」這個能力被消掉了。

**「四路原始 bytes 是否真對 source？」** 是。四路獨立重算，unwrap 後 `Buffer.equals` 全 true，
而且封存檔與 .tmp 原始擷取 byte-identical。這一項我以自己的計算結果背書。

**「不能以 assert 存在替代實跑」** — 本審全部四支 gate 都實際執行，輸出如第 0 節；
SHA 全部自己重算，沒有引用收據裡的數字當結論。
唯一沒有實跑的是阻擋 3 建議的那一案（要移動封存收據＝改檔），本輪唯讀，所以我
**沒有**宣稱跑過它，只給出應該加的 mutation。

## 5. 結論

**接受範圍（明文限定）**：接受本次修正在「收據挑選優先序改成封存、封存 lane 路徑改為同資料夾 raw、
四路 raw bytes 對 source」這個範圍內是正確的，且新增的破壞/還原案對
`artifactBodiesValid` 有真牙齒（我跑過，破壞會 OPEN、還原會 CLOSED）。

**不接受**：阻擋 1 應在本輪或下一輪修掉（對照組被污染，且 .tmp 一清就不可回溯，時間敏感）；
阻擋 2、阻擋 3 是同一個 class 的兩個出口，建議同批處理。

**明確不宣布全課程 10/10。** 仍有 5 項 OPEN（U24-U25 / U37 / U41 / U46 / U67），
U46 production gate 未放寬、EP57 未登錄，本審亦未觸及內容層評分。
