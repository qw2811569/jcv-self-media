# R49 原生 Artifact 同步回執 — course-artifact-sync-20260919-r49-native

## 結論：**成功**

原生 Artifact 工具可用。本機最新備課 HTML 已發布到既有 Artifact ID（未另建、未改分享權限），
四路回讀全部取回，去 wrapper 後與本機來源 **byte-identical**。

以下每一個數字都是本輪實測，不是沿用 r47 回執。

---

## 1 · 本機來源（未被本輪修改）

| 項目 | 值 |
|---|---|
| 路徑 | `docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html` |
| bytes | 2,220,590 |
| SHA-256 | `17f382b67f662e12890198ba4a15afff62ea93bd2aa44ccbc13a7665ea650578` |
| 發布後重驗 SHA | 同上（未變） |
| 版控狀態 | 該路徑被 `.gitignore:81 /docs/self-media/` 忽略；沒 stage、沒 commit、沒 push |

**這輪跟 r47 不是同一份檔**：r47 是 2,215,489 bytes / `5d037457…`，本輪多了 **5,101 bytes**。
所以這是真的新同步，不是重跑一次同樣的東西。
（實質差異之一：頁內 nav 多了「20方向評分與Q4查證」與「三把尺小教室」兩個連結。）

## 2 · 發布

| 項目 | 值 |
|---|---|
| 工具 | 原生 `Artifact`（action=publish） |
| 帶入的 `url` | `https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a` |
| 發布前 live version | `1789804560-d651`（＝R47 發的 Version 56，中間沒有第三方改過） |
| **發布後 version** | **Version 57 · version id `1789808622-8629`** |
| 回傳 URL | `https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm`（同一 artifact 的短碼形式） |
| 可見性 | private（僅擁有者）；本輪沒動分享設定 |
| 發布體 bytes | 2,220,960 |
| 發布體 SHA-256 | `1b2ff050b483c677a6278c2490b2f9f2723f645aab7377edd2c6e1578d709297` |

redeploy 沒有帶 `icon` / `title` / `capabilities` / `contract`，所以既有值原樣保留。
沒有另建臨時頁；入口仍是原本那兩個可直接開啟的 URL。

## 3 · 路由現況（brief 的四個名稱不是 route）

**本輪重跑過，不是抄 r47 的結論**：`Artifact action=list scope=files` 回

> this artifact is a single page with no separately published files, so there is no file list; read the page itself

所以**實際 route 只有一個：`index.html`**。brief 點名的「講稿本體／90分鐘執行表／
挑戰回答-證據索引／現場驗收與課後包索引」是**同一頁裡的 in-page anchor**，不是四個網址。

| brief 名稱 | 實際 anchor id | 頁內標題 |
|---|---|---|
| 講稿本體 | `#overview`（＋ `#speaker-flow-13min`，另有 `#game` `#ai` `#sectors` `#chips` `#val-start` `#val-pe` `#val-pb` `#val-ps` `#val-practice` 九段掛在頁內 nav） | 今天怎麼走 |
| 90分鐘執行表 | `#full-90min-runbook` | 逐段執行表：上台只看這一張 |
| 挑戰回答／證據索引 | `#questions`（＋ `#stock-reasoning` `#all-sector-decisions`） | 課堂上可能接著問 |
| 現場驗收與課後包索引 | `#lecturer-self-check` `#handoff` `#extensions` | 交給分桌老師，開始練習／課後慢慢讀 |

因此「四個入口」用兩個層次各驗一次：
**route 層**＝同一條 `index.html` 用四條獨立管道各取回一份；
**entry 層**＝在每一份取回的檔案裡逐一定位上面 9 個 anchor id。

## 4 · 四路回讀

四路＝「長 UUID URL ／短碼 URL」×「純讀 ／ `path=index.html` 讀」。

| lane | 管道 | 工具回傳 | bytes | SHA-256 | 去 wrapper 後 SHA | 等於本機來源 | 9 個 anchor |
|---|---|---|---|---|---|---|---|
| A | 純讀 · UUID URL | ok, version `1789808622-8629`, 2.1MB | 2,220,960 | `1b2ff050…d709297` | `17f382b6…a650578` | ✅ | 9/9 |
| B | 純讀 · 短碼 URL | ok, 解析到同一 artifact 同一 version | 2,220,960 | `1b2ff050…d709297` | `17f382b6…a650578` | ✅ | 9/9 |
| C | `path=index.html` · UUID URL | File saved (2220960 bytes, text/html, sha256 1b2ff050…) | 2,220,960 | `1b2ff050…d709297` | `17f382b6…a650578` | ✅ | 9/9 |
| D | `path=index.html` · 短碼 URL | File saved (2220960 bytes, text/html, sha256 1b2ff050…) | 2,220,960 | `1b2ff050…d709297` | `17f382b6…a650578` | ✅ | 9/9 |

四份檔案彼此 byte-identical，9 個 anchor 在四份裡的 byte offset 也完全一致
（`overview@9913`、`full-90min-runbook@1981798`、`questions@514024`、`handoff@1994554` …）。

**HTTP 狀態碼：原生 Artifact 工具不暴露 HTTP layer**，所以上表記的是工具層回傳原文，
不是 `200`。這裡不假裝有 HTTP 收據。

### 四份是不是真的四份（這點容易造假，所以寫清楚）

純讀（A／B）的落地檔名只由 artifact id ＋ version id 決定，**兩次純讀會寫進同一個路徑**，
第二次覆蓋第一次。如果不處理，收據寫「四份獨立檔互相 diff」就是謊話——磁碟上只有三份。

做法：**A 讀完先 `mv` 走，再 `ls` 確認該路徑 `No such file or directory`，才發 B。**
「路徑先確定不存在、讀完又出現」就是 B 真的重抓過的見證，不是拿 A 的檔數兩次。
本輪 B 讀回來的落地檔 mtime 是 17:04，A 的是 17:03，也對得上。
C／D 各自給 `out_dir`，本來就是各自的檔。

## 5 · wrapper

平台只在頭尾各加一段固定 skeleton，**來源位元組一個都沒動**：

| 項目 | 值 |
|---|---|
| prefix | 355 bytes（`<!doctype html>…<body>\n` 的平台外殼） |
| suffix | 15 bytes，literal `\n</body></html>` |
| 合計新增 | 370 bytes（2,220,960 − 2,220,590 = 370，對得上） |
| 來源被改動的 bytes | 0 |

量法不是拿 370 去反推（那是循環論證）：**先在回讀檔裡搜出來源的前 120 bytes 落在哪個
offset，從那裡切 2,220,590 bytes 出來 hash**，切片 SHA 等於來源 SHA，
prefix／suffix 長度是切完剩下的餘數。四路量出來都是 355 / 15。

## 6 · 誠實邊界

- 有 HTTP 收據嗎？**沒有。**工具不給狀態碼，本回執不編造。
- 用瀏覽器開過那個 URL 用眼睛看過嗎？**沒有。**本輪只做到「位元組層級同址同步」，
  不含 rendered UI 驗收（圖有沒有真的畫出來、lazy 元素有沒有塌掉那一類）。
- 本回執只證明 **Artifact 上的 bytes ＝ 本機來源的 bytes**。
  它不證明課程內容正確，也不代替現場驗收。
- 本輪**沒有**更新 `check-final-checklist.mjs` 釘在六份文件上的版本號（brief 禁改其他檔），
  所以那六份仍寫舊版本號，那支 gate 的「彼此一致」會照樣綠——
  **那個綠燈量的是六份文件互相一致，不是文件等於平台 live 的 V57**。要拿它當上線證據會被騙。
- 本輪沒 commit、沒 push。來源與收據都住在 `.gitignore` 的 `/docs/self-media/` 底下，
  所以連「忘了 stage」這個風險都不存在——但這也代表**這些收據不受版控保護**，
  要當長期證據得另外搬到 tracked 路徑。

## 7 · 產出物

```
完整備課網站驗收/receipts/course-artifact-sync-20260919-r49-native/
├── publish.json      發布呼叫與 version id
├── readback.json     四路逐項數據＋anchor offset
├── lane-verify.json  四路 wrapper／dewrap 對帳
├── native-receipt.json  r47 schema 的摘要收據
├── .dewrap.json      dewrap 量測原始輸出
├── report.md         本檔
├── lane-A/readback.html   (2,220,960 bytes)
├── lane-B/readback.html   (2,220,960 bytes)
├── lane-C/index.html      (2,220,960 bytes)
└── lane-D/index.html      (2,220,960 bytes)
```
