# R52 唯讀最終複核 — 封存收據修正 × 勤誠日期來源

reviewer: Claude Opus 5 (high) · 2026-09-19(Sat) 19:00–19:06 CST
scope: 唯讀。只寫本檔，未 commit／未 push、未改其他檔。
methodology: live-run + 獨立重算 SHA + 純記憶體 predicate 擾動（不是 static-diff，也不是引用對方收據的數字）

> **樹在動**：19:02 之後 Codex 仍在寫檔（`receipts/course-podcast-transfer-20260919-r52/` 下的
> `README.md`、`run-all.log` 在我量測期間新增，nested `git status` 由 970 → 972 筆）。
> 本檔所有 SHA／計數都是 19:00–19:06 CST 的快照，之後變動不在本檔背書範圍。

---

## 0. 我實際跑了什麼

```
node docs/self-media/lecture/新手投資講座/check-owner-status-behavior.mjs
  -> {"result":"PASS", 6 cases}  EXIT=0
node docs/self-media/lecture/新手投資講座/check-owner-requirements.mjs --report-only
  -> EXIT=0 · CLOSED=5 · OPEN=5（U24-U25, U37, U41, U46, U67）
```

`check-owner-status-behavior.mjs` 會暫時改檔再還原——這是 brief 指定要跑的那一支。
跑完重算：四份 `*-raw.html` 仍是 `260c6d1c…`、source 仍是 `659af3b4…`，
`.tmp/owner-status-behaviour-probe/` 只剩空目錄。**還原逐 byte 成立。**

19:05:53 CST 的釘子：

| 物件 | sha256 |
|---|---|
| `…r51-native/lane-verify.raw.json` | `de9a0fa87cd86b062f84d6607692b0b91744f2e36c71166cdae9ab82aac35e1d` |
| `.tmp/course-artifact-sync-20260919-r51/lane-verify.json` | `de9a0fa8…`（**同值**） |
| `…r51-native/lane-verify.json`（normalized） | `16cc3870e4104c9d0d5a03b12fab4f76b143b71022c4c7e12f7e4584cdde5855` |
| `…r51-native/native-receipt.raw.json` | `4932e19cbe87fb4614671c843015c884aea40ecd15605877c2a751c71784bdc1` |
| `…r51-native/native-receipt.json` | `93f4c184df3347dd1c45fbde91ccdff954a36c60aaaf6f61cfef42b961fe5653` |
| `docs/self-media/podcast/course-transfer-current.md` | `6589e058b958cd5bda265278cbfb020edd0fac36103ad68183289cb2f7db22b4`／19,271 bytes |
| `.tmp/course-podcast-transfer-r52/chenbro-moneydj-firstbank.html` | `dce0866b4d2b1174ae058d7d998f9b7c94a06bd83066c29bb4ce7f6432088412`／231,003 bytes |

---

## 1. 修正 1 · `lane-verify.raw.json` → **接受**（附一條未兌現的宣稱）

獨立重算，不是引用：

```
$ cmp …r51-native/lane-verify.raw.json .tmp/course-artifact-sync-20260919-r51/lane-verify.json
（無輸出，EXIT=0）
de9a0fa8…  raw     3585 bytes
de9a0fa8…  .tmp    3585 bytes
```

`grep all_lanes_byte_equal` 在 raw 是零筆、在 normalized 命中 `:80`。
**對照組不再被污染，阻擋 1 關閉。** `native-receipt.raw.json`（`4932e19c…`）也仍與 .tmp 原始檔相等。

現在 normalized 與 raw 的真實差異是五項（我實跑 `diff`）：四個 lane 的 `path` 改成檔名、
四個新增的 `original_capture_path`、以及尾端的 `all_lanes_byte_equal` 與 `archive_normalization`。

**但 `archive_normalization` 這個字串本身仍寫 `"Only paths changed after verifying retained raw
bytes…"`** —— 它自己就是被新增的欄位之一，而它宣稱只改了 path。brief 說「會在 README 說明另有上輪
衍生 `all_lanes_byte_equal` 欄」，實測 README 沒動：

```
receipts/README.md  mtime 2026-09-19 13:43（早於 19:00 的修正）
grep "all_lanes_byte_equal|raw.json|r51" → 零筆
```

README 的「目前收據」還停在 **R46**。宣稱與收據對不上，列為剩餘阻擋（小）。

### 1b. 我的錯誤：撤回「無版控」結論

Codex 反駁成立，我查證後撤回。實測：

```
$ git -C docs/self-media rev-parse --show-toplevel
/Users/chenkuichen/app/test/docs/self-media
$ git -C docs/self-media ls-files | wc -l              → 2807
$ git -C docs/self-media ls-files -- …/receipts | wc -l → 289
$ git -C docs/self-media check-ignore -v …/lane-verify.raw.json → 不命中
```

`docs/self-media` 是**獨立 git repo**。外層 repo 的 `.gitignore:81` 排除它，跟「巢狀 repo 自己沒版控」
是兩件事——我把前者當成後者，這是錯的推論，不是措辭問題。**接受 raw 命名不當已修復，撤回無版控結論。**

不過我的下游擔憂只被削弱、沒有完全消掉，界線要講清楚：

```
$ git -C docs/self-media log --oneline -- …/lane-verify.raw.json  → 0 commits
$ git -C docs/self-media cat-file -e HEAD:…/lane-verify.raw.json  → 不在 HEAD
$ git -C docs/self-media ls-files -s -- …                          → blob a99959a7（index，staged）
$ git cat-file blob a99959a7 | shasum -a 256                       → de9a0fa8…（與磁碟相符）
```

現行 bytes 可從 object store 取回（**成立**）；跟前一版 diff（**不成立**，這個路徑沒有前一版可比）。
在 commit 落地之前，「事後查得出被改過什麼」這個能力還是缺的。

**順帶一條真錯誤**：`receipts/README.md` 最後一段現在與事實相反——
「`git ls-files` 不會把這些檔案當成版本控制證據」，實測 `git ls-files` 在該目錄列 289 個檔。
這句跟我原本的錯誤同源，但它印在交付文件裡，會讓下一個人停止檢查。列為剩餘阻擋（小）。

---

## 2. 修正 2 · owner gate 收據優先序 → **接受**

`check-owner-requirements.mjs:29-31` 已改成由 manifest 宣告決定，不再 `existsSync` fallback：

```js
const artifactReceiptPath = materialsManifest.private_artifact.native_receipt_archive
  ? path.join(artifactArchiveDir, 'native-receipt.json')
  : path.join(artifactTmpDir, 'native-receipt.json');
```

宣告了 archive 卻讀不到 → `artifactReceipt` 為 `null` → `artifactPublished` 為 false → OPEN。fail closed。

新增的第 5 案實跑通過，而且 mutation 的形狀正確——它把**封存收據的完整 bytes** 寫進 tmp 再移走 archive：

```js
fs.writeFileSync(temporaryReceipt, archivedReceiptBytes);
fs.unlinkSync(archivedReceipt);
```

所以它證的是「宣告的封存不見時，即使暫存是完整 normalized schema 也必須 OPEN」，
不是「舊 schema 缺欄位所以剛好拒絕」。**我原本阻擋 3 指出的『靠舊 CLI 缺欄位偶然安全』已被關掉。**
`cases[]` 的標題也不再寫 `despite intact temp` 那個歸因錯誤的措辭。

殘留（記錄，不列阻擋）：讓 gate 變嚴的是 manifest 裡的 `native_receipt_archive` 欄位本身，
清空它就回到 tmp 分支。未封存輪需要這條路，所以我不當缺陷，只記一筆。

---

## 3. 修正 3 · `no_path_cache_reuse_ruled_out` 檢查 → **部分接受**（唯一真阻擋在這裡）

`check-owner-requirements.mjs:147-153` 已實裝，且併入 `artifactSyncValid`：

```js
const noPathCapture = artifactReceipt?.four_lane_readback?.no_path_cache_reuse_ruled_out;
const noPathCaptureValid = !artifactReceipt?.four_lane_readback || Boolean(
  noPathCapture?.shared_file_deleted_between_lanes === true
  && noPathCapture?.short_lane_file_recreated === true
  && Number.isFinite(noPathCapture.long_lane_file_mtime)
  && Number.isFinite(noPathCapture.short_lane_file_mtime)
  && noPathCapture.short_lane_file_mtime > noPathCapture.long_lane_file_mtime
);
```

第 6 案實跑通過（刪除證據改 false → OPEN）。**我原本阻擋 2「有牙齒的那份證據沒接上電」已關閉。**

我另外在記憶體裡對這個 predicate 做鑑別力測試（**沒有改任何檔**，只是把封存收據 parse 進來擾動）：

| 擾動 | predicate |
|---|---|
| as-is | true |
| `shared_file_deleted_between_lanes = false` | **false** ✓ |
| `short_lane_file_recreated = false` | **false** ✓ |
| 兩個 mtime 對調 | **false** ✓ |
| 刪掉 `no_path_cache_reuse_ruled_out` 子物件 | **false** ✓ |
| **刪掉整塊 `four_lane_readback`** | **true** ← 真空通過 |

### 阻擋（唯一）· `!artifactReceipt?.four_lane_readback ||` 這個 escape 讓檢查變成收據自己開關

收據只要不產 `four_lane_readback`，這個比對一次都不會跑，而 gate 仍報 CLOSED。
這正是這次修正要關掉的那個 class 的同一個出口——**由被驗方決定要不要被驗**。

不是假想：這份 gate 自己的註解就記錄 schema 已經漂過三次
（`status` / `verdict` / `publish.new_version_id` 三種 published 寫法、`lanes` 陣列 vs 物件、
`wrapper.prefix_bytes` 那組欄位「在收據裡從來不存在」導致切頭尾比對一次都沒跑過）。
同一份檔案已經被同一種原因咬過一次。

**最小修正**（兩處，同批）：

1. 去掉 escape，改 fail closed：`const noPathCaptureValid = Boolean(noPathCapture && …)`。
2. `check-owner-status-behavior.mjs` 加第 7 案：`delete receipt.four_lane_readback`（走同一支
   `withTemporaryEdits`），斷言 U04/U28 **OPEN**；還原後 CLOSED。
   改完要先在未修的 gate 上跑一次確認它是 SURVIVED，再修 gate 讓它變 KILLED——
   否則這一案有可能以錯誤理由通過。

### 3b. 誠實邊界（明文，不含糊）

這些 boolean 是**記錄者自述**，不是從被測程序外部觀察到的事實。
gate 能驗的只有兩件：**原始收據的紀錄欄位完整且內部一致**，以及**本機四份 body bytes 逐 byte 等於 source**
（後者我自己重算過）。「共用檔真的被刪過、短網址那次真的重抓」這件事無法從 repo 觀察，
**我不宣稱這些 boolean 可以取代實際的 MCP 工具調用。**
收據自己的 `honest_limitation` 也仍寫著「Nobody has opened Version 59 in a browser in this round」——
這句沒有被改軟，正確。

---

## 4. 查過但不列阻擋（避免假警報）

- `artifactLanePathsDistinct`（`:113`）封存後只剩「同資料夾四個不同檔名」，`cp` 四次即滿足，
  **已是裝飾**。但真牙齒現在在 `noPathCaptureValid`，所以留著無害，不列阻擋。
- `artifactReadbackEqual`（`:143-145`）三個 disjunct 仍全是宣告欄位。
  但 `artifactSyncValid` 同時 AND 了 `artifactBodiesValid`——那一支是四份 raw 逐 byte 對 source 的
  真實比對（我獨立重算過）。所以宣告是**加法不是替代**，風險低，記一筆。
- `lane.stripped` 在 normalized 收據不存在，那條 `laneEntries.every(...)` 仍 vacuous（同上輪，未變）。

---

## 5. 內容小段 · 勤誠日期來源 → **接受**

原連結確實在 `q4-selection-20260917/original-candidates-evidence.md:77`（我實讀該行原文）：

> **估值：** 2026-08-18(Tue) MoneyDJ 載新外資1450目標、19倍，基於2027–2028 EPS；…
> [MoneyDJ／第一銀行轉載](https://wealth.firstbank.com.tw/…id=%7B0846E586-…%7D)

快照 `dce0866b…`／231,003 bytes 核對通過：

- `<title>市場新聞內頁｜第一商業銀行股份有限公司</title>`，內文署名 `MoneyDJ新聞 2026-08-18 10:24:52 鄭盈芷 發佈`
- 原文：「勤誠近期再獲一家外資出具投資報告，首次評等為買入，並給予**1450元目標價，係基於2027~2028年
  預估EPS與19倍本益比**。」
- URL 的 `0846E586-6B77-45EA-BB90-E1B307264561` 在快照中出現 2 次，`firstbank.com.tw` 33 次
- 星期用程式轉，沒手算：`date -j -f %Y-%m-%d 2026-08-18` → `2026-08-18(Tue)` ✓

`course-transfer-current.md:71` 的算術逐項重算：

```
1450 / 883 − 1      = 64.21%   ✓（文中數字）
1142.52 / 883 − 1   = 29.39%   ✓
H2 = H1(21.83)×1.25 → 窗口EPS 60.1325 ×19 = 1142.52  ✓
H2 = H1×1.5        → 窗口EPS 65.5900 ×19 = 1246.21 → /883 = 41.13%  ✓
```

與 `conditional-candidate-basket-20260918.json` 的 8210 欄位**逐欄相同**
（`price 883`、`base_condition_price 1142.52`、`base_space_pct 29.39`、`space_pct 41.13`）。
883 的出處也追到底：`original-candidates-price-20260916.json` 的
`115年09月16日 每日收盤行情(全部)`，8210 收盤 `883.00`。`2026-09-16` 實查為 `(Wed)` ✓。

**框架正確**：文中明寫「這是拿舊目標重新換算的價差，不是券商當時宣稱的報酬，更不作本輪基準」。
沒有把券商的上檔%綁到我們自己的價格基準去放大它的看多——這正是要避免的那個錯法。
保留限制也仍在：「仍未取得外資原始報告及跨年權重」✓。

**一個跨檔不一致（小，非阻擋）**：`evidence.md:77` 寫 `1450÷874−1＝65.90%`，**沒有標 874 是哪一天的收盤**；
`transfer:71` 寫 64.21%（883／2026-09-16）。同一個 1,450 目標在兩份檔有兩個上檔%。
主筆若同時打開兩份會不知道該用哪個。最小修正：`evidence.md:77` 補上 874 的價格日與出處。

---

## 6. 我驗不到的一項（誠實邊界）

`closure-review.md` 接受的是 `87bd95ac…`／19,190；現在是 `6589e058…`／19,271（**+81 bytes**）。
那份 87bd95ac 的 bytes **全機找不到**（我 find 過 `docs/self-media` 與 `.tmp`），
index 是 6589e058、HEAD 是 `3bc83da0…`。所以「只改了勤誠那兩句」**我沒有辦法用 diff 證明**。

改用重驗代替：三個已關的內容阻擋我直接對**現行 bytes** 重驗，全部仍在——

- **華邦首段/表格基準**：`:11` 「以低緣39.30%作條件基準…未計新CB的原股數、8倍下為42.84%，另列作融資前比較」；
  `:40` 表格「納入新CB低緣條件基準235.42元／+39.30%」。42.84% 沒有被當基準 ✓
- **世芯 20/25 倍完整對照**：`:75` 「20倍的條件空間僅約14.4%，25倍研究定價才有43.02%」；
  `:15` 也同時列兩者。沒有單報 43.02% ✓
- **2 同窗模型 + 3 條 R18 條件橋**：`:15` 「緯創為核心同窗基準，華邦為同窗模型的條件席；
  世芯、技嘉、勤誠則來自R18條件橋，不能當成五份同等深度的完整模型」✓

**這一項我以重驗背書，不以「只改兩句」背書。** 同時這正是第 1b 節那個問題的第二次現身：
被接受過的 bytes 被原地覆寫、沒有留副本、也沒有 commit，於是「上一版長什麼樣」不可回溯。

---

## 7. 其餘未變動的核對

- owner report 仍 5 CLOSED／5 OPEN，OPEN 名單與上輪**逐字相同**：U24-U25 / U37 / U41 / U46 / U67。
  沒有任何未完列被改綠。
- U46 evidence 仍寫「ep57 registry 尚不存在、builder 尚未產出真實 brief；
  handoff receipt 的 `production_files_written` 尚非 true」——**production gate 未放寬** ✓
- 四份 `*-raw.html` post-probe 仍 `260c6d1c…`，source 仍 `659af3b4…`。

---

## 8. 剩餘真正阻擋

| # | 阻擋 | 位置 | 嚴重度 |
|---|---|---|---|
| 1 | `four_lane_readback` 整塊缺席時 `noPathCaptureValid` 真空為 true——檢查由被驗方開關 | `check-owner-requirements.mjs:148` | **真阻擋**（同 class 第二次） |
| 2 | 宣稱「會在 README 說明衍生欄」未兌現；README 仍停在 R46 | `receipts/README.md` | 小（宣稱無收據） |
| 3 | README 末段「`git ls-files` 不會把這些檔案當成版本控制證據」與實測相反（ls-files 列 289 個） | `receipts/README.md` 末段 | 小（文件印出假事實） |
| 4 | `archive_normalization` 字串仍寫 "Only paths changed"，但同一次還加了 `all_lanes_byte_equal` 與四個 `original_capture_path` | `…r51-native/lane-verify.json:81` | 小 |
| 5 | `evidence.md:77` 的 `1450÷874` 沒標價格日，與 transfer 的 64.21%（883）並存 | `original-candidates-evidence.md:77` | 小 |

阻擋 1 與第 6 節是同一件事的兩端：**一邊是宣告欄位可以缺席，一邊是被接受的 bytes 可以無痕覆寫。**
兩者都讓「事後查得出來」失效，建議同批處理（gate 改 fail closed + 把這批 receipts commit 進 nested repo）。

---

## 9. 明確不宣稱

- **不宣稱全課程 10/10**。5 項仍 OPEN，U46 維持 OPEN（EP57 registry 未建立），本檔未觸及內容層評分。
- **不宣稱 boolean 可取代實際 MCP 工具調用**（§3b）。
- 本輪沒有人在瀏覽器開過 Version 59；跨帳號 viewer、真機、現場投影仍外部未驗。
- 公開 HTML 與已錄作品我沒有驗（需打 VM／讀音檔，超出唯讀範圍），不背書也不反駁。
- 本檔不延伸到全課程範圍；接受範圍僅限上述三項封存修正 + 勤誠日期來源小段。
