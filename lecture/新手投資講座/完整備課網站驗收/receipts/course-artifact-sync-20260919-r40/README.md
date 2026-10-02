# R40 · 原生 Claude Artifact 最終同步與四路逐 byte 驗收

日期：2026-09-19 ｜ 工具：原生 Artifact tool（`action=read` / `action=publish`）

## 結論

同一個 Artifact（**沒有建立新的**）已同步到主稿重建後的唯一來源，四路獨立讀回逐 byte 相同，讀回內容稽核五項全過。

| 項目 | 值 |
| --- | --- |
| Artifact ID | `145917dc-6c65-412d-a76b-b6b77d9a988a` |
| long | https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a |
| short | https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm |
| 發布前 version id | `1789782929-a9fc` |
| **發布後 Version** | **54** |
| **發布後 version id** | **`1789783843-3a51`** |
| owner / 可見性 | you / private（未改） |
| contract pin | none（未改） |
| runtime capabilities | none declared（未改） |
| title / icon / sharing | 未傳、未改 |

來源（未編輯、未修改）：
`docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html`
bytes `2212646` ｜ sha256 `6a774ee81e2e8951d04b2cafdbebb296b832148f2fc3a94735ffaf8fe8ddbd4a`
發布後重驗同一 sha，確認本輪沒有動到任何本機來源檔。

## 舊版確實落後（不是「存在就算同步」）

發布前 stripped sha `9cb4f25d2bf9d16f09f81c62527503d9e0366e4bdbc23d10b6de532dcdef1b31`
（2212525 bytes）≠ 來源 `6a774ee8…`（2212646 bytes）。
第一個相異 byte 在 offset `2094766`，落點正是 R39 抓到的那一段：

1. 技嘉2376 摘要列舊版寫 `490／+40.00%`，新版是 `外部490／+39.14–40.00%`。
2. 勤誠8210 條件欄舊版缺 `（中性情境假設，不是已實現財測）`。

> 補一句誠實邊界：**舊版本來就已經同列了勤誠基準 +29.39% 與上行 +41.13%。**
> 本輪落後的是上面兩處措辭回填，不是整張表缺基準。把它說成「舊版沒有基準」會誇大。

## 四路讀回

全部來自 version `1789783843-3a51`，raw 一律 2213016 bytes、sha `a7708e2f34bf28ba36077d6055ea91e758486e22748bc52ce318254aa59828dd`。

| lane | URL | path | stripped bytes | stripped sha256 | vs 來源 |
| --- | --- | --- | --- | --- | --- |
| 1 | long | 無 | 2212646 | `6a774ee8…bd4a` | IDENTICAL |
| 2 | short | 無 | 2212646 | `6a774ee8…bd4a` | IDENTICAL |
| 3 | long | `index.html` | 2212646 | `6a774ee8…bd4a` | IDENTICAL |
| 4 | short | `index.html` | 2212646 | `6a774ee8…bd4a` | IDENTICAL |

### lane1／lane2 的獨立性怎麼證明

no-path 讀回的落地檔名只由 `artifact id + version id` 決定，所以兩次純讀會寫到同一個檔案——
**不處理的話，一次抓取會被寫成兩路證據。** 本輪的處理順序：

1. lane1 抓完，落地檔 `mv` 進 `bodies/lane1-long-nopath.raw.html`。
2. 用 `[ -e ]` 重測落地路徑，印出 `CONFIRMED ABSENT`。
3. 才發 lane2（short URL）。落地檔**重新被建立**（mtime `2026-09-19 10:10:59`），再 `mv` 成 lane2。

lane3／lane4 走 `path=index.html` 配各自的 `out_dir`，本來就各寫各的檔。

### wrapper

平台固定前加 355 bytes、後加 15 bytes，來源 bytes 原封不動通過。
`2212646 + 355 + 15 = 2213016`，四路完全吻合；四路的 head355 與 tail15 sha 也都一致
（`e3133713…8f02` / `75927c06…18b8e`）。

## 讀回內容稽核（對 readback 跑，不是對來源跑）

比對窗口用**包住該處的 `<tr>`／`<p>` 區塊**，不用固定寬度視窗——
固定寬視窗會讓一個遠處的 29.39 同時「滿足」好幾個 41.13 的位置，那是假綠。

| # | 要求 | 結果 |
| --- | --- | --- |
| A | 每一處 `+41.13%` 同區塊都要有基準 `+29.39%` | PASS（5 處、違規 0） |
| B | 不得有只寫 `+41.13%` 的摘要表 | PASS（0 個） |
| C | `1.25 倍` 要寫明是中性情境假設、非已實現財測 | PASS（2 處原文命中） |
| D | 技嘉 `+40%` 要明示外部情境／範圍與條件 | PASS（9 個含 % 的區塊，缺「外部」0、缺條件 0） |
| E | 產業＝資金流向、不等於報酬保證；三把尺才估空間 | PASS |

D 的唯一注意點：R18 條件橋大表那一列寫的是裸 `+40.00%`，
但同一列內帶「條件」欄標、「外部橋接」註、「剛好觸線」，以及
「15.70 倍是由外部目標回推，不是本輪選定的倍數」——條件在同列內完整，不是無條件報酬。

E 的原文：
> 但看懂產業只告訴你錢往哪裡流，不會直接告訴你今天這個價格買下去會賺多少；那是等一下三把尺要算的事，而且目前五檔裡只有緯創跨過我的同窗門檻。

## 我反駁的兩個說法

**「checks PASS 就代表 Artifact 最新」——不成立。**
checks 讀的是 repo 狀態，Artifact 的版本住在平台那一側，兩者結構性不相通。
本輪就是現成反例：發布前來源的 sha 是對的、任何 repo 側 gate 都會綠，
但線上那一版 stripped sha 是 `9cb4f25d…`，跟來源差 121 bytes。
**綠燈只證明我手上的檔案沒問題，不證明遠端收到了它。**

**「URL 能開就代表最新」——不成立。**
URL 是指向 artifact id 的穩定指標，任何版本在線它都能開。
發布前那個 URL 一樣打得開，開出來的就是缺回填的舊版。
**能不能開量的是存在性，不是新鮮度；要量新鮮度只能比 version id ＋ 讀回 bytes。**

同一條原則反過來約束我自己：**任何一路讀回失敗，就要寫「未完成」，
不能拿「版本存在」頂替「同步完成」。** 本輪四路都成功，所以才寫 PASS。

## 本輪不能證明的事

下面這些**沒有**被本輪證據涵蓋，別拿本檔當它們的收據：

- **真人**：35 人四桌的計時、手勢清點速度、吐槽環節熱度——真人彩排仍未執行。
- **iPhone Safari**：本輪全部是 server 端 bytes 比對，沒有任何真實裝置渲染。
  375px 版面、`details` 展開、`scroll-behavior:smooth` 在 iOS 的行為都未驗。
- **投影**：投影模式切換、14／15 幕在現場投影機解析度下的溢出，未在真投影設備上看過。
- **研究門檻**：40–50% 條件籃子的年度 EPS 橋接、倍數配對、稀釋股數仍待閉合；
  本輪只證明「頁面字面誠實」，不證明那些數字的研究已達標。

bytes 相同只證明**送到的內容跟我要送的一樣**，不證明那些內容在任何一塊真實螢幕上好看、可用或正確。

## 檔案

```
native-receipt.json                     發布前後 metadata、wrapper 算術
lane-verify.json                        四路 hash、獨立性協議、內容稽核明細
bodies/pre-publish-1789782929-a9fc.raw.html
bodies/lane1-long-nopath.raw.html
bodies/lane2-short-nopath.raw.html
bodies/lane3-long-path/index.html
bodies/lane4-short-path/index.html
stripped/lane{1,2,3,4}-*.stripped.html  剝掉 355+15 wrapper 後的 body
```
