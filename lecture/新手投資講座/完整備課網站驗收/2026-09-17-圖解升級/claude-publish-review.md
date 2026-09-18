# 第二任務：部署差異審查（唯讀，未執行任何發布）

2026-09-17（四）。對照 `.tmp/course-finalize-q4-20260917/public-release/` 同名檔。
**未 commit、未 push、未 publish、未連 VM。** 下面每一條都標了證據型態。

## 結論

**scope 正確，沒有另造新工具。三個缺口要在 PUBLISH 之前補，都不需要新工具。**

---

## 1. 逐檔差異

### `public-release/validate-bundle.py`

`diff -u` 回傳 0 — **與上一輪 byte-identical**。符合「沿用先前已審發布工具」。

### `public-release/publish-student-materials.sh`

8 行變動，全部是命名與 baseline 重新綁定，**沒有任何邏輯、allowlist 或負測試變動**：

| 行 | 舊 | 新 | 性質 |
|---|---|---|---|
| 9–13 | `/tmp/course-q4-final-*`、`validate-course-q4-final.py` | `/tmp/course-illustrated-*`、`validate-course-illustrated.py` | 命名 |
| 17 | `releases/ee47f0f7…9259` | `releases/9f57b9cf…9aab` | 實讀 baseline |
| 18 | `baseline_tree=d45cd2cc…6474` | `baseline_tree=21db1aa6…8639` | 實讀 baseline |
| 21 | `$site.next-course-q4-final` | `$site.next-course-illustrated` | 命名 |
| 83 | `mktemp -d /tmp/course-q4-final-replay.XXXXXX` | `…course-illustrated-replay.XXXXXX` | 命名 |

**未動**：`baseline_index=16d8d0a0…`、`files=()` 九檔 allowlist、`assert_baseline`、
`validate_members`、`validate_stage`、`rollback`、replay 的十一個負測試、publish 的切換與 readback。

### `execution-charter.md`

上一輪目錄裡**沒有**同名檔（`diff` rc=2），所以沒有「差異」可比，我改成單獨讀它。
內容與腳本一致，見下一節的三項交叉核對。

---

## 2. 我實際跑過的核對（本機，唯讀）

| 核對 | 結果 | 方法 |
|---|---|---|
| `baseline_tree` 是不是 `live-baseline.sha256` 的雜湊 | ✅ `21db1aa6…8639` 相符 | `shasum -a 256 live-baseline.sha256`，就是腳本第 73 行比的東西 |
| `baseline_index` 與兩份 baseline 一致 | ✅ `16d8d0a0…` 同時出現在 disk baseline 與 HTTP baseline | 讀檔比對 |
| `expected` 與 charter 的「VM實讀current」 | ✅ 都是 `9f57b9cf…9aab` | 讀檔比對 |
| **disk baseline vs HTTP baseline 交叉核對** | ✅ 9 個 HTML 的 sha256 **全部相符、0 個不一致** | 兩份獨立擷取的 baseline 互相對帳 |
| 用**未改動的** `validate-bundle.py` 驗本輪九檔 | ✅ `{"status":"PASS","mode":"archive","allowlisted_files":9,"private_marker_tokens":10}` | 本機組 tar，跑 archive 模式 |
| 私密標記掃描對**本輪新內容**有沒有牙 | ✅ 在新版 `classroom.html` 尾端加 `kuishu-notes-20260915-v1 localStorage` → `Private marker in materials/classroom.html: localStorage`，rc=1 | 校準（先確認基準線是 PASS 才下 mutant） |

**本輪實際只換兩個檔**，其餘七個與線上 byte-identical：

```
SAME   index.html                          44222 ->     44222
SAME   course/index.html                   10662 ->     10662
SAME   host/index.html                      8927 ->      8927
SAME   signup/index.html                    8906 ->      8906
SAME   dashboard/index.html                11724 ->     11724
CHANGE materials/classroom.html            36369 ->   1117359   (30.7×)
CHANGE materials/after-class.html          90802 ->   1699211   (18.7×)
SAME   materials/pen-market-game.html      29032 ->     29032
SAME   materials/market-observer.html    1851212 ->   1851212
```

---

## 3. 三個缺口（scope 沒錯，但 PUBLISH 前要補）

### G1 · 切換後沒有 HTTP readback —— 這是唯一一個我認為會擋 GO 的

publish 模式第 187–189 行切完指標之後做三件事：`readlink -f`、`sha256sum -c`、`validate_stage`。
**三件都是讀磁碟。** 從 `mv -Tf` 到 `PUBLISH_PASS` 之間，沒有任何一個請求真的打進 nginx。

`live-http-baseline.json` 是**切換前**擷取的，所以它不能當切換後的 oracle——
expected 不能從 actual 的來源取，這裡的問題是 expected 根本還沒有對應的 actual。
「頁面可不可達、送出去的 bytes 對不對」是**動態 claim**，
照鐵律 8 必須從被測程序外面觀察，磁碟斷言只能補充定位。

補法不需要新工具：另一 lane 已經有那支九路由擷取腳本，
在 `PUBLISH_PASS` 之後再跑一次，拿結果跟新的 `$manifest` 對 sha256 即可。

**我先幫這條排掉一個假警報**：`market-observer.html` 現在線上就是 1,851,212 bytes 且回 200，
所以「1.7 MB 的頁面 nginx 送不動」不成立——這個 nginx 已經在送更大的檔。
但這只排除了體積疑慮，**不能取代 readback**。

### G2 · 六個 asset 完全沒有 HTTP 證據

`live-http-baseline.json` 只有 9 個 HTML 路由。`assets/` 底下六個檔
（`invest-class-v2.css`、`invest-class-v2.mjs`、兩張 webp、兩張 png）只有磁碟層保護：
baseline manifest ＋ `check_stage` 的 exact hash 比對。

保存性這樣夠了。但如果 `invest-class-v2.css` 因為任何理由停止被服務，
那 9 個 HTML 路由仍然全部 200，看起來完全正常。建議 readback 一併涵蓋這六條。

### G3 · macOS 打包陷阱（操作面，不是程式缺陷）

在 macOS 上打 bundle tar 而沒有 `COPYFILE_DISABLE=1`，
會多出九個 `._*` AppleDouble 成員。`tar -tf` **看不到它們**，
Python 的 `getmembers()` 看得到，驗證器因此擋下來，訊息是：

```
Archive exact allowlist mismatch
```

我第一次組包就撞到（18 個成員而不是 9 個）。這個訊息讀起來像「allowlist 設錯了」，
不像「你的 tar 帶了 xattr 伴生檔」，很容易往錯的方向查。
正解 `COPYFILE_DISABLE=1 tar --no-xattrs -cf …`；VM 上的 GNU tar 沒這問題。
**驗證器本身是對的**——它擋下來是正確行為，只是值得寫進 runbook。

---

## 4. 我查過、確認不是問題的四件事

- **`baseline_tree` 同時被兩種方式比對，不是 bug。**
  第 29 行比的是 live tree 跑 `find|sort|xargs sha256sum|sha256sum` 的結果；
  第 73 行比的是 manifest **檔案**本身的 sha256。兩者只有在「manifest 檔的 bytes
  就是那串指令的輸出」時才會同時成立——而 `live-baseline.sha256` 正是這樣擷取的
  （`<hash>␣␣./path` 格式、`LC_ALL=C` 排序：`./assets/…` 在 `./course/…` 之前，實檔相符）。
  這是刻意設計，不是兩個概念共用一個結構。
- **`expected` 與 `baseline_index` 沒進 receipt，但被 `script_hash` 蓋住了**
  （第 14 行對 `$0` 取 sha256）。replay 之後偷改這兩個值 → receipt 對不上 → publish 停。
- **replay 到 publish 之間的 tree drift 有擋**：第 183 行在 `mv -Tf` 前再跑一次 `assert_baseline`。
- **receipt 綁的五個輸入**（bundle／manifest／script／validator／baseline_tree）
  涵蓋了「會寫出什麼」的全部決定因素。

---

## 5. 建議

1. scope 正確，**不要另造新部署工具**，繼續用這兩支。
2. PUBLISH 之前補 G1：切換後重跑九路由 HTTP 擷取並對 `$manifest` 的 sha256。
3. 同時把 G2 的六個 asset 路由納入該擷取。
4. G3 寫進 runbook 一行即可。
5. 我沒有連過 VM。上面所有證據的 methodology tag 都是 **static-diff ＋ 本機執行既有驗證器**，
   **不是 live-ssh**。真正的 replay receipt 仍然要在 VM 上產。
