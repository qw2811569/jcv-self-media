# R51 原生同步｜內容複審與發布結果

執行模型：claude-opus-5（Claude Code session）。日期：2026-09-19。
範圍：內容複審 + 同一私人 Artifact 原生 read／update／四路讀回。未改任何來源檔、未 commit、未 push、未派子代理、未碰 Podcast／VM／production。

**結論：內容面三個阻擋與三個非阻擋全部已解，Artifact 已更新為 Version 59，四路讀回逐 byte 等於來源。**

> 本檔在磁碟事故期間曾有一版寫著「STOP，不發布」，理由是 manifest／入口頁的發布 metadata 與現況不一致。該前提經使用者更正：那些欄位屬於他負責的發布 metadata lane，本來就要等這一輪產出新 version 才收口，不是內容阻擋。前一版判定作廢，以本檔為準。

---

## 一、來源身分（磁碟恢復後重算，不沿用事故前量測）

| 項目 | 值 |
|---|---|
| 檔案 | `docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html` |
| bytes | 2241295 |
| SHA256 | `659af3b4e465a32ed760d4a80127bbce2f3592d34e075c959cd8769c25b3fbec` |

與 brief 指定值逐項相符，發布前後未變動。

---

## 二、內容複審：讀原文核對，不採信報告

### 阻擋 1 · 64.21% 被讀成本輪預期 → 已解

`課堂主稿.json` `sections[2].slide[2]` 現行原文：

- 左欄：`<h4>2026-08-18 舊外部目標：1,450元</h4>`
- 右欄：`<h3>本輪條件價：1,142.52元</h3>`
- 左欄內文：「舊目標除以9月16日收盤883元，價差+64.21%。<br>僅留來源沿革，不作本輪基準。」

「左欄不強調」是結構上成立的，不是靠措辭：deck CSS 只有 `body.deck .selection-columns h3{…;color:var(--brick)}` 這一條給焦點紅，`.selection-columns h4` 沒有對應規則，所以左欄標題拿不到強調色。日期 `2026-08-18` 直接寫進左欄標題，舊目標不再繼承 9/16 的新鮮度。

### 阻擋 2 · 沒有 gate 守得住 → 已解，且鑑別力我自己驗過

`check-content-seams.mjs` 新增 `checkHistoricalTarget(html, name)`：以 parse5 走訪 `p`／`td`／`li` 節點，任一節點文字含 `64.21%` 時，同一節點必須同時 match `/舊/` 與 `/不作本輪基準|來源沿革/`，否則 throw。套用在 private／after-class／classroom 三份 rendered body。

我沒有採信 `historical-mutation.json`，自己跑了兩件事：

1. 重跑 `.tmp/course-r51-editorial/check-historical-mutation.mjs` → 三份 baseline PASS、各殺 1 隻，`rc=0`。
2. 另寫一支**拆分 mutant** 探針，把兩個斷言分開擾動，確認不是其中一個在撐場：

| 檔案 | 含 64.21% 的區塊數 | baseline | drop-`舊` | drop-限定詞 |
|---|---|---|---|---|
| `奎叔完整備課-2026-09-15.html` | 1 | PASS | KILLED: historical target lacks its historical label | KILLED: historical target presented as current baseline |
| `分享教材/after-class.html` | 1 | PASS | KILLED（同上） | KILLED（同上） |
| `分享教材/classroom.html` | 1 | PASS | KILLED（同上） | KILLED（同上） |

`blocks.length > 0` 的前置斷言也在，所以不會因為「頁面上根本沒有 64.21%」而空轉成綠。

### 非阻擋 3／4／5 → 均已落地

- 技嘉候選列舊措辭「年度與倍數配對未閉合」已改為「年度EPS條件橋已建；15.70倍為外部回推，獲利假設待驗」。
- `slide[10]` 順序改為 台燿 → 聯茂 → 中砂，聯茂不再頂在標題正下方。
- 第7頁華邦列補單位：「CB轉換價未定；150／220**元**為試算」。
- runbook `#8` 現場指令同步為：「#8 先說1,450元是8月18日舊外部目標、不作本輪基準，再對照本輪19倍條件橋的29.39%」。

### 一個 scope 事實，影響怎麼解讀這次發布

coach HTML 的 `<body class="">` 裡只有 deck 的 CSS，**沒有 slide 本體**（`同一套標準，才知道誰真的優先` 在這份檔案裡只出現 1 次，且是 runbook `#8` 條列中的字串，不是 `<h2>`）。投影本體住在 `分享教材/classroom.html`。

所以：**更新這個 Artifact 不等於投影頁也更新了。** Artifact 這一面承載阻擋 1 的位置只有兩處——`candidate-board` 勤誠列與 runbook `#8`，兩處都已正確；投影那一份由你的 VM R51 lane 負責。

---

## 三、原生同步結果

| 項目 | 值 |
|---|---|
| 發布前 | Version 58 · `1789812379-033a` · owned by you · private |
| 發布後 | **Version 59** · `1789814298-18df` · 同一 artifact · 仍 private |
| 新建 artifact | 否 |
| 分享設定 | 未動 |
| 傳 icon／title | 否（redeploy 不帶） |

四路讀回，raw 全部 2241665 bytes、SHA `260c6d1c…`，四路完全相同：

| lane | raw bytes | prefix | suffix | 去 wrapper 後 == 來源 | 來源字串出現次數 |
|---|---|---|---|---|---|
| long + `path=index.html` | 2241665 | 355 | 15 | ✅ | 1 |
| long 無 path | 2241665 | 355 | 15 | ✅ | 1 |
| short + `path=index.html` | 2241665 | 355 | 15 | ✅ | 1 |
| short 無 path | 2241665 | 355 | 15 | ✅ | 1 |

wrapper 就是前 355 bytes 的 `<!doctype html>…<body>\n` 與後 15 bytes 的 `\n</body></html>`；中間 2241295 bytes 與來源逐 byte 相同，且在每一路各只出現一次（沒有被重複嵌入）。

**無 path 那兩路沒有沿用快取，這點有 witness：** 兩次無 path 讀回寫的是同一個本機檔（檔名只由 id+version 決定）。我把 long 那一份複製到 `lane-long-nopath/` 之後**把共用檔刪掉並斷言它不存在**，再跑 short 的無 path 讀回；檔案重新出現，mtime 從 1789814309 變成 1789814324。檔案是被重新抓回來寫的，不是本機殘留。

---

## 四、收據

- `.tmp/course-artifact-sync-20260919-r51/native-receipt.json`
- `.tmp/course-artifact-sync-20260919-r51/lane-verify.json`
- `.tmp/course-artifact-sync-20260919-r51/native-final-reply.md`
- 四路原件：`lane-long-path/` `lane-long-nopath/` `lane-short-path/` `lane-short-nopath/` 各一份 `index.html`

欄位沿用 R50（`.tmp/course-artifact-sync-20260919-r50/`）結構，可直接對照核對。

---

## 五、gate 現況（屬你的 metadata lane，我沒動）

兩支 gate 目前在本機工作樹是紅的，原因都在發布 metadata，不在我發布的 bytes：

1. `check-content-seams.mjs:85` — `manifest declares publish drift but the entry page never warns the lecturer`。注意 `checkHistoricalTarget` 在第 32 行就跑完並**通過**，紅的是後面關於入口頁漂移措辭那一條。
2. `check-current-course-sync.mjs:55` — `current receipt carries exact local hashes`。manifest 的 `canonical_sha256`／`canonical_bytes` 仍記著 R51 編輯前的三份 rendered body。

你收口時要寫進 manifest 的新值：`published_version = Version 59`、`published_version_id = 1789814298-18df`、`published_source_sha256 = 659af3b4e465a32ed760d4a80127bbce2f3592d34e075c959cd8769c25b3fbec`、`published_source_bytes = 2241295`。

---

## 六、誠實邊界

- 沒有人用瀏覽器打開過 Version 59。跨帳號 viewer、iPhone Safari、投影機與真人彩排仍是外部驗收。
- 我的內容判斷來自原始碼與 JSON 原文，以及根代理先前產出的 1280×720 截圖；我沒有重新渲染或重新截圖。
- 磁碟事故期間（`/` 可用 0 bytes，連 3 bytes 的測試寫入都 ENOSPC）的所有量測一律作廢；本檔與收據的數字全部是恢復後重跑的。
