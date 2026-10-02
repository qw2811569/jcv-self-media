# R52 最後一輪 · 單一阻擋複核 — **接受**

reviewer: Claude Opus 5 (high) · 2026-09-19(Sat) 19:09–19:12 CST
scope: 唯讀。只寫本檔。未 commit／未 push／未留下任何檔案變更（第 5 節有逐 byte 收據）。
methodology: **live-run + 自做校準 mutation**（不是 static-diff，不是引用對方 log 的數字）

裁決：**§8 阻擋 1 關閉，我接受本輪範圍。** 兩項順帶文件修正也接受。
另有 1 項新觀察（同 class、非阻擋、非本輪宣稱範圍）記在 §4，不擋。

---

## 0. 我實際跑了什麼

```
node docs/self-media/lecture/新手投資講座/check-owner-status-behavior.mjs
  -> {"result":"PASS", 7 cases}  EXIT=0   (0.48s)
```

七案逐字與 `status-behavior.log` 相同，第 7 案是
`U04/U28 whole capture block absent -> OPEN`。

---

## 1. 阻擋 1 · escape 已去掉 — **接受**

`check-owner-requirements.mjs:147-153` 現在是：

```js
const noPathCapture = artifactReceipt?.four_lane_readback?.no_path_cache_reuse_ruled_out;
const noPathCaptureValid = Boolean(
  noPathCapture?.shared_file_deleted_between_lanes === true
  && noPathCapture?.short_lane_file_recreated === true
  && Number.isFinite(noPathCapture.long_lane_file_mtime)
  && Number.isFinite(noPathCapture.short_lane_file_mtime)
  && noPathCapture.short_lane_file_mtime > noPathCapture.long_lane_file_mtime
);
```

`!artifactReceipt?.four_lane_readback ||` 整塊不見了。`grep` 全檔對
`four_lane_readback` 只剩 `:147` 一處。`noPathCaptureValid` 仍在
`artifactSyncValid`（`:161`）的 AND 鏈上，`:303` 由它決定 CLOSED／OPEN。

TypeError 風險也看過：整塊缺席時 `:149` 先 `undefined === true` 為 false，
`&&` 短路，`:151-153` 那兩個沒有 `?.` 的存取不會執行。是 fail closed，不是炸掉。

### 1b. 校準 — 我自己做，不引用 Codex 的 log

我沒有把 `whole-capture-before-fix.log` 當證據，我**重跑了那個紅**：
在 `check-owner-requirements.mjs` 把 escape 原樣插回去（先 `cp` 落地備份），再跑同一支 gate：

```
MUTATED: escape re-inserted
const noPathCaptureValid = !artifactReceipt?.four_lane_readback || Boolean(
=== run gate with escape restored (expect case 7 RED) ===
Error: whole no-path capture block absent: removing its evidence did not make U04/U28 OPEN
    at assertOpen (…/check-owner-status-behavior.mjs:31:11)
    at run (…/check-owner-status-behavior.mjs:128:14)
RESTORED post=d0bbf1070962a8ea   (pre=d0bbf1070962a8ea)
```

| gate 狀態 | 第 7 案 |
|---|---|
| escape 在（修前） | **紅** — `whole no-path capture block absent` |
| escape 去掉（現行） | **綠**，其餘六案同時綠 |

**歸因成立**：第 7 案翻紅翻綠只由 `:148` 那一行決定，不是以別的理由通過。
錯誤字串與 Codex 的 `whole-capture-before-fix.log` 逐字相同（同一行號 `:31`、同一 label），
所以他那份 log 也對得上，但我的結論建立在我自己那次紅上。

### 1c. 反駁要求 — 我找不到同一失敗形狀的可跑反例

「同一失敗形狀」＝**宣告欄位缺席 → 檢查真空通過 → 仍 CLOSED**。
我把 gate 的 predicate 照原邏輯複寫一份（含 `parseWrapperPin` 兩條分支、lane 候選順序），
對現行封存收據做刪欄掃描，**沒有改任何檔**：

```
CLOSED | as-is
OPEN   | delete receipt.four_lane_readback
OPEN   | delete ...no_path_cache_reuse_ruled_out
CLOSED | delete receipt.readback                          ← 見下
OPEN   | delete receipt.readback AND laneVerify.all_lanes_byte_equal
OPEN   | delete receipt.publish + outcome
OPEN   | delete receipt.wrapper
OPEN   | delete laneVerify.lanes (empty)
OPEN   | delete every lane .path
```

唯一一個刪了還 CLOSED 的是 `receipt.readback`，但那是 `artifactReadbackEqual`
三個 **disjunct** 的其中一個（`:143-145`），另一個 disjunct 還在；兩個一起刪就 OPEN。
那是設計上的「擇一即可」，不是真空——真空是「一個都沒有也算過」，這裡不是。

`lanes` 清空會落到 `:79` 的 hardcoded `bodies/*.body.html` fallback，那四個檔不存在，
`.filter(Boolean)` 後長度 0 → `artifactBodiesValid` false → OPEN。也是 fail closed。

**所以：我提不出可跑的反例。** 這是實測後的肯定陳述，不是「沒想到」。
（誠實標註：上表是我複寫的 predicate，不是 gate 本體；gate 本體的那一案 —— 刪整塊
`four_lane_readback` —— 我在 §1b 用真檔真跑驗了兩個極性。）

殘留一條同形狀但**不開門**的：`:135-139` 的 `laneEntries.every(lane => { if (!lane.stripped) return true; … })`，
現行收據沒有 `stripped` 所以一次都沒跑過。但它是**加法**——四條 lane 對來源的逐 byte 比對
（`:114`）無條件跑，不受任何宣告欄位開關。同上輪，仍不列阻擋。

---

## 2. 還原 — 逐 byte 成立，含失敗路徑

不只跑成功那次。我量了三個時點的同一組 151 個檔
（archive 目錄 + `分享教材/` + `proof-extension/` + `.tmp/course-artifact-sync-20260919-r51/`）：

| 時點 | 與 pre 的 diff | `.tmp/owner-status-behaviour-probe/` 殘留 |
|---|---|---|
| 跑之前 | — | 0 檔 |
| 七案 PASS 之後 | **0** | 0 檔 |
| **第 7 案丟例外中止之後** | **0** | 0 檔 |

第三列是重點：`withTemporaryEdits` 在 `run()` 拋例外的那條路上也把檔還原乾淨了，
不是只有 happy path 會還原。`check-owner-requirements.mjs` 自己也還原到
`d0bbf107…`（與我動手前同值）。

**原始 raw／source SHA 不變**（19:12 CST 重算）：

| 物件 | sha256 |
|---|---|
| 四份 `*-raw.html`（全部相同） | `260c6d1cd5facee1efd8c706400f2c18f0aaedf464dd12d0b4186dda9a571671` |
| 四份 `*-body.html`（全部相同） | `659af3b4e465a32ed760d4a80127bbce2f3592d34e075c959cd8769c25b3fbec` |
| source `奎叔完整備課-2026-09-15.html` | `659af3b4…` / 2,241,295 bytes |
| `lane-verify.raw.json` | `de9a0fa87cd86b062f84d6607692b0b91744f2e36c71166cdae9ab82aac35e1d`（與上輪同值） |
| `native-receipt.raw.json` | `4932e19cbe87fb4614671c843015c884aea40ecd15605877c2a751c71784bdc1`（與上輪同值） |
| `docs/self-media/podcast/course-transfer-current.md` | `6589e058…` / 19,271 bytes（**未動**，與 brief 相符） |

`lane-verify.json`（normalized）由 `16cc3870…` → `c59043cd…`，就是下面修正 B 那次編輯；
全樹 grep `16cc3870` 只命中兩份 R52 review 文件的歷史表格，沒有任何 gate／manifest 釘住舊值。

我也獨立重算了位元一致（不引用收據欄位）：四份 raw 各 2,241,665 bytes，
切掉前 355／後 15 之後**逐 byte 等於 source**，且 source 在每份 raw 中恰好出現一次。

---

## 3. 兩項順帶文件修正 — 都接受

### A · `receipts/README.md` — **接受**（我原 §8 阻擋 2、3 都關閉）

mtime `2026-09-19 19:08`（晚於修正時點），12 行。實讀後逐條核：

- **引用已更新**：現在指 `current-materials-manifest.json`（相對路徑 `../../` 我試過，解析得到）、
  `course-hub-20260919-r51/`、`course-artifact-sync-20260919-r51-native/`、
  `course-podcast-transfer-20260919-r52/README.md` —— 四個連結目標**都實際存在**。
  原本停在 R46 的問題沒了。
- **衍生欄位已說明**：「normalized版本另加衍生狀態、原始擷取路徑與封存相對路徑；
  `all_lanes_byte_equal`是重算後衍生欄位，不冒稱CLI原始宣告。」宣稱兌現。
  我實測 `all_lanes_byte_equal` 在 raw.json **不存在**、在 normalized 是 `true`，
  而我自己重算的結果也是 `true` —— 這個衍生欄位**名實相符**，不是貼上去的。
- **nested Git 段已改正**：舊句「`git ls-files` 不會把這些檔案當成版本控制證據」與事實相反，
  現在改成「`docs/self-media`是獨立Git repository。外層忽略此目錄不代表巢狀repository未追蹤；
  請在該repository內用`git ls-files`、index blob與`git log`分別核對追蹤、暫存位元及已提交歷史。
  暫存不等於已commit、push或CI驗證」。這句同時修掉假事實，也把我上輪那個**還沒消掉**的
  下游擔憂（staged ≠ committed，改過什麼事後查不出來）明文寫進文件裡。接受。

### B · `lane-verify.json` 的 `archive_normalization` — **接受**

新字串：

> "CLI original preserved byte-for-byte in lane-verify.raw.json. Normalized copy adds derived
> all_lanes_byte_equal and this note, retains original_capture_path, and replaces path with
> archive-relative raw filenames after checking each raw SHA."

我實跑 `diff`（兩份都先 `json.tool` 正規化）核對，實際差異剛好五類、全部被列到：
四個 lane 的 `path` → 檔名、四個新增 `original_capture_path`、
新增 `all_lanes_byte_equal`、以及這則 note 自己。**沒有未揭露的新增**。
舊字串那個「Only paths changed」的自相矛盾（它自己就是新增的欄位之一）消掉了。§8 阻擋 4 關閉。

一句措辭小疵、不擋：`original_capture_path` 嚴格說是**新增**欄位（原值本來在 `path` 裡），
寫 "retains" 略鬆；但欄位本身有被列名，沒有藏東西。

### C · `original-candidates-evidence.md:77` — **接受**

實讀該行原文，價格日已就地補上，兩個口徑分開：

> 以本檔 **2026-09-15(Tue)** 凍結收盤 **874** 元（見同口徑底表及 original-candidates-inputs.json）計，
> 1450÷874−1＝**65.90%**；後續 **2026-09-16(Wed)** 收盤 **883** 元則為 **64.21%**，兩個價格日分開

逐項獨立重算（不引用對方數字）：

```
1450/874 − 1 = 65.90%   ✓
1450/883 − 1 = 64.21%   ✓（與 course-transfer-current.md:71 一致）
```

874 的兩條出處我都翻到了：
- 同檔底表 `:18` — `|8210 勤誠|874.0|24.57|+40.54%|-0.22%|11.10|21.83|…|`
- `original-candidates-inputs.json` — `{"code":"8210","price_asof":"2026-09-15(Tue)","close":874,…}`，
  且 `official_revenue_row.出表日期` 是 `1150915`（＝民國115年09月15日）

首段本來就寫「價格統一凍結 2026-09-15(Tue)，不稱最新 2026-09-16(Wed) 收盤」，
`:77` 現在跟它同口徑、又把 transfer 的 883 那條註明是**另一個價格日**，
主筆同時開兩份不會再撞到「同一個 1450 兩個上檔%」。§8 阻擋 5 關閉。

框架也沒被放寬：「本輪未拿到原件及跨年權重，不能選其中一年度乘19假裝得出1450」仍在。
沒有把券商的上檔% 綁到我們自己的價格基準去放大它的看多。

---

## 4. 新觀察 · 同 class、**不列阻擋**（明講理由）

修正 B 修的是 `lane-verify.json`。**同一資料夾的 `native-receipt.json` 有同樣的問題，沒被一起修。**

實測 normalized 與 `native-receipt.raw.json` 的差異是四個 key：
`outcome`、`publish`、`readback`、`normalization_note` —— **前三個在 raw 完全不存在**。

```
raw.status = undefined   raw.verdict = undefined   raw.publish = undefined
normalized.outcome = "PUBLISHED_AND_VERIFIED"
normalized.publish = {"attempted":true,"new_version_id":"1789814298-18df"}
normalized.readback = {"all_four_body_equal_source_bytewise":true}
artifactPublished  從 normalized = true   從 RAW = false
```

而它的 `normalization_note` 只寫「Canonical fields derived by Codex from original
native-receipt.raw.json and independent four-body byte comparison」—— 說了「有衍生」，
但**沒有列是哪些**，正是 `archive_normalization` 這次修掉的那個毛病。

為什麼**不**列阻擋，三個理由，我認為要一起成立才不擋，而三個都成立：

1. **方向是 fail closed**。從 raw 重建 `artifactPublished` 會是 false → U04/U28 OPEN。
   缺少揭露不會讓 gate 變鬆，只會讓重建者更嚴。
2. **`readback` 那項我獨立重算過是真的**（§2 的 strip(355,15)==source ×4），
   而且 `artifactBodiesValid` 本來就從磁碟無條件重算同一件事，宣告是加法不是替代。
3. **`publish.new_version_id` 落在本輪明文不宣稱的範圍內**。它斷言「真的發布成 1789814298-18df」，
   這是平台側事實，磁碟上驗不到 —— 而 brief 已經寫明這套驗收只宣稱收據完整與位元一致，
   不宣稱驗模型誠信、不替代 MCP 原始呼叫。我同意這個界線，不拿它當無限追加。

最小建議（**不是本輪要求**）：下次動這個資料夾時，把 `normalization_note` 比照
`archive_normalization` 改成明列 `outcome` / `publish` / `readback` 三欄即可，一行字。

---

## 5. 我這輪對工作樹做了什麼

| 動作 | 收據 |
|---|---|
| 跑 `check-owner-status-behavior.mjs` ×3（2 綠 1 故意紅） | 151 檔 pre/post diff **0**；probe 目錄殘留 **0** |
| 暫時把 escape 插回 `check-owner-requirements.mjs` 做校準 | `cp` 備份 + `trap EXIT` 還原；pre `d0bbf107…` ＝ post `d0bbf107…` |
| 刪欄掃描（§1c） | 純記憶體 `JSON.parse` 擾動，**沒開任何寫入 handle** |
| 讀 README / lane-verify / evidence.md / inputs.json | 唯讀 |

**未 commit、未 push、未新增或刪除任何檔案，本檔除外。**
巢狀 `docs/self-media` dirty 計數 976（我進來時 Codex 仍在寫檔，這個數字非我造成，也不在我背書範圍）。
外層 HEAD `ec8fc27b`、branch `fix/health-journal-templated-units`，皆未動。

---

## 6. 逐點接受／不接受

| 項目 | 裁決 | 依據 |
|---|---|---|
| §8 阻擋 1 · escape 去掉、第 7 案有牙 | **接受** | §1 + §1b 我自己跑出的兩極性 |
| 七案 PASS 屬實 | **接受** | 親跑 EXIT=0，七案逐字相符 |
| 還原逐 byte（含例外路徑） | **接受** | 151 檔 ×3 時點 diff 0 |
| 原始 raw／source SHA 不變 | **接受** | §2 表，raw 兩份與上輪同值 |
| 修正 A · `receipts/README.md` | **接受** | §3A，四個連結存在、衍生欄說明兌現、nested Git 段已改正 |
| 修正 B · `archive_normalization` | **接受** | §3B，實 diff 五類差異全數列名 |
| 修正 C · `evidence.md:77` 價格日 | **接受** | §3C，65.90%／64.21% 獨立重算，874 兩處出處到底 |
| 反駁要求 · 提同形狀可跑反例 | **提不出** | §1c，九項刪欄掃描全部 OPEN |
| `native-receipt.json` 的 `normalization_note` 未列衍生欄 | **記錄，不擋** | §4，fail-closed 方向 + 落在明文不宣稱範圍 |

**我明文接受此範圍。無剩餘阻擋。**

---

## 7. 明確不宣稱（沿用上輪，未放寬）

- **不宣布全課程 10/10。** owner report 仍 5 CLOSED／5 OPEN；U41 本輪仍刻意 OPEN
  （第 3 案就是在斷言它必須 OPEN），U46 未放寬。本檔未觸及內容層評分。
- **不宣稱那些 boolean 可取代實際 MCP 工具調用。** `shared_file_deleted_between_lanes`、
  `short_lane_file_recreated` 是記錄者自述，從 repo 外部觀察不到。gate 能驗的只有
  「收據紀錄欄位完整且內部一致」＋「四份 raw 切掉 wrapper 後逐 byte 等於 source」（後者我重算過）。
- 本輪沒有人在瀏覽器開過 Version 59；跨帳號 viewer、真機、現場投影仍外部未驗。
- 公開 HTML 與已錄音檔我沒有驗（需打 VM／讀音檔，超出唯讀範圍），不背書也不反駁。
- 本檔只裁決這一個阻擋 + 兩項文件修正 + 勤誠價格日，**不擴張到全課程**。
