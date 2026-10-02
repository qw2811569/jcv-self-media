# R51 原生 Artifact 同步｜完整回覆

執行模型：claude-opus-5。日期：2026-09-19。
輪次：`course-artifact-sync-20260919-r51`。

## 結論

內容複審通過，同一私人 Artifact 已從 Version 58 更新為 **Version 59**（`1789814298-18df`），四路原生讀回去 wrapper 後與唯一來源逐 byte 相同。未建立新 ID、未改分享設定。

## 來源

```
docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html
bytes  2241295
sha256 659af3b4e465a32ed760d4a80127bbce2f3592d34e075c959cd8769c25b3fbec
```

與 brief 指定值相符，發布前後未變動。磁碟事故後重算，未沿用事故前量測。

## 內容複審（讀原文，不採信報告）

| 項目 | 狀態 | 證據 |
|---|---|---|
| 舊目標標 2026-08-18 | ✅ | `slide[2]` 左欄 `<h4>2026-08-18 舊外部目標：1,450元</h4>` |
| 左欄 h4 不強調 | ✅ | CSS 只有 `.selection-columns h3` 拿 `var(--brick)`，h4 無對應規則 |
| 64.21% 段落明寫舊與不作本輪基準 | ✅ | 「舊目標…僅留來源沿革，不作本輪基準」；`candidate-board` 勤誠列同語 |
| runbook 同步 | ✅ | `#8 先說1,450元是8月18日舊外部目標、不作本輪基準，再對照本輪19倍條件橋的29.39%` |
| `checkHistoricalTarget` 逐段檢查 | ✅ | parse5 走 `p`/`td`/`li`，含 `64.21%` 的節點必須同時有 `舊` 與（`不作本輪基準`｜`來源沿革`） |
| 三份 rendered body 真 mutation | ✅ | 見下 |

非阻擋三項同時落地：技嘉候選列改「年度EPS條件橋已建；15.70倍為外部回推」；第16頁順序改台燿→聯茂→中砂；華邦「150／220**元**為試算」。

### mutation 我自己重驗過，沒有採信交付的 JSON

1. 重跑 `check-historical-mutation.mjs`：`rc=0`，三份 baseline PASS、各殺 1 隻。
2. 另寫拆分 mutant 探針，把兩個斷言分開擾動，三份檔案結果一致：
   - `drop-舊` → KILLED（`historical target lacks its historical label`）
   - `drop-限定詞` → KILLED（`historical target presented as current baseline`）
   - `blocks.length > 0` 前置斷言在，排除「頁面根本沒有 64.21% 所以空轉成綠」。

## 發布

| 項目 | 值 |
|---|---|
| 發布前原生 read | Version 58 · `1789812379-033a` · owned by you · private |
| 發布後 | Version 59 · `1789814298-18df` |
| 同一 artifact | 是（long／short 同一個 id `145917dc-6c65-412d-a76b-b6b77d9a988a`） |
| 新建 ID | 否 |
| 分享設定 | 未動，仍 private |
| icon／title | 未傳（redeploy 不帶） |

## 四路讀回

raw 四路全部 2241665 bytes、SHA `260c6d1cd5facee1efd8c706400f2c18f0aaedf464dd12d0b4186dda9a571671`。

| lane | prefix | suffix | 去 wrapper == 來源 | 來源字串次數 |
|---|---|---|---|---|
| long + `path=index.html` | 355 | 15 | ✅ | 1 |
| long 無 path | 355 | 15 | ✅ | 1 |
| short + `path=index.html` | 355 | 15 | ✅ | 1 |
| short 無 path | 355 | 15 | ✅ | 1 |

wrapper：前 355 bytes `<!doctype html>…<body>\n`、後 15 bytes `\n</body></html>`。中間 2241295 bytes 逐 byte 等於來源，且每一路各只出現一次。

**無 path 沒沿用快取的 witness：** 兩次無 path 讀回寫同一個本機檔（檔名由 id+version 決定）。long 那份複製走之後，共用檔被刪除並斷言不存在；short 讀回後檔案重新出現，mtime 1789814309 → 1789814324。

## 收據

```
.tmp/course-artifact-sync-20260919-r51/
├── native-receipt.json
├── lane-verify.json
├── native-final-reply.md
├── lane-long-path/index.html
├── lane-long-nopath/index.html
├── lane-short-path/index.html
└── lane-short-nopath/index.html
```

完整評審：`.tmp/course-r51-editorial/native-final-review.md`。欄位沿用 `.tmp/course-artifact-sync-20260919-r50/` 結構。

## 留給你的 metadata 收口

本輪未改 `current-materials-manifest.json` 與 `9月20日-奎叔備課新版入口.md`（依你指示）。要寫進去的新值：

```
published_version        Version 59
published_version_id     1789814298-18df
published_source_sha256  659af3b4e465a32ed760d4a80127bbce2f3592d34e075c959cd8769c25b3fbec
published_source_bytes   2241295
```

另外兩支 gate 目前在本機是紅的，都落在 metadata 不在 payload：

- `check-content-seams.mjs:85`｜`manifest declares publish drift but the entry page never warns the lecturer`。`checkHistoricalTarget` 在第 32 行就跑完且通過，紅的是後面入口頁漂移措辭那條。
- `check-current-course-sync.mjs:55`｜`current receipt carries exact local hashes`。manifest 的 `canonical_sha256`／`canonical_bytes` 仍是 R51 編輯前的三份 rendered body（speaker_notes `86da7bb8…`/2241205、classroom `b5f8734c…`/2355429、after_class `cd92df8c…`/2105504），實際為 `659af3b4…`/2241295、`10ab638b…`/2355519、`34cd3cd5…`/2105545。

## 誠實邊界

- 沒有人用瀏覽器開過 Version 59。跨帳號 viewer、iPhone Safari、投影機與真人彩排仍是外部驗收。
- coach HTML 不含 slide 本體；第 7／8／16 頁投影住在 `分享教材/classroom.html`，不在本次發布的檔案裡。更新 Artifact ≠ 投影頁已更新。
- 未 commit、未 push、未改任何來源檔、未派子代理、未碰 Podcast／VM／production。
- 磁碟事故期間（`/` 可用 0 bytes）的量測全部作廢，本檔數字皆為恢復後重跑。
