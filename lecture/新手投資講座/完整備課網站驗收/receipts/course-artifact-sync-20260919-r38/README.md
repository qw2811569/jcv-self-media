# course-artifact-sync-20260919-r38

原生 Claude Artifact 同步回執。**同一個 Artifact ID，未建新 Artifact，未改分享權限與 metadata（icon／title／contract／capabilities 兩次發布都沒帶）。**

本輪跑了兩回合：R1 先把當時的來源同步上去並四路驗證，接著做 brief 第 5 項內容稽核、抓到一個要修的東西，R2 修完重發再驗一次。**最終狀態是 R2。**

| 項目 | 值 |
| --- | --- |
| Artifact ID | `145917dc-6c65-412d-a76b-b6b77d9a988a` |
| long URL | https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a |
| short URL | https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm |
| owner / visibility | you / private（本輪未更動） |
| 發布前 version id | `1789780243-23e3`（2212353 bytes · `6ae6d353…`） |
| R1 version | Version 52 · `1789782731-0376` · 來源 `0227c11e…` |
| **R2 最終 version** | **Version 53 · `1789782929-a9fc` · 來源 `9cb4f25d…`（2212525 bytes）** |

## 發布前那版確實是舊的（三個獨立證據）

1. 2212353 − 2212293 = **60 bytes**。平台 wrapper 是固定 370 bytes（前綴 355 + 後綴 15），60 ≠ 370。
2. 它內嵌的「原教案 SHA-256」是 `74f3f5f5…`；發布後讀回來是 `41ff392b…`。
3. 它**沒有**「但看懂產業只告訴你錢往哪裡流」那一句。

## 四路讀回（R2 最終）

| lane | 方式 | 檔案 | raw bytes | raw sha256 | 去 wrapper 後 | equal |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | long · no-path | `lane1-long-nopath/body.html` | 2212895 | `4344c4e1…` | `9cb4f25d…` | ✅ |
| 2 | short · no-path | `lane2-short-nopath/body.html` | 2212895 | `4344c4e1…` | `9cb4f25d…` | ✅ |
| 3 | long · `path=index.html` | `lane3-long-path/index.html` | 2212895 | `4344c4e1…` | `9cb4f25d…` | ✅ |
| 4 | short · `path=index.html` | `lane4-short-path/index.html` | 2212895 | `4344c4e1…` | `9cb4f25d…` | ✅ |

四路 raw body 彼此完全相同；去 wrapper 後逐 byte 等於本機來源。R1 的四路（raw `a0191198…`／stripped `0227c11e…`）封存在 `round1-pre-fix/`。

wrapper：前綴 355 bytes（`<!doctype html><html><head><meta charset=utf8>…<body>\n`）+ 後綴 15 bytes（`\n</body></html>`）。**來源原封不動。**

### lane1 / lane2 的獨立性 witness

純讀（no-path）的落地檔名只由 `id+version` 決定，long 與 short 兩路會寫到**同一個路徑**。只 cp 兩次的話，第二次就算沒真的重抓也看不出來。

做法：lane1 讀完後把落地檔 **`mv`** 進 lane1 目錄，然後 `ls` 原路徑確認 `No such file or directory`；再發 lane2。lane2 讀完該路徑重新出現（`YES`）。**「路徑先確定不存在、讀完又出現」就是重抓的見證**，不是只比 sha 相等。lane3／lane4 用 `path` + 各自 `out_dir`，結構上就是不同檔，而且 tool 自己會回每個檔的 sha256。

## 內容稽核（brief 第 5 項）

- **技嘉 2376 寫成無條件 +40%：沒有。** 7 處 `+40.00%` 全在 row type 標 `外部橋接`／`條件` 的列，相鄰欄位寫明「外部目標 490 ÷ 條件 EPS 31.21 ＝ 隱含 15.70 倍（非本輪選定倍數）；年度與到價期限仍待閉合」。內文一律寫 `外部情境約 39.14–40.00%`。
- **產業理解被誤寫成報酬保證：沒有。** §十、接產業波段：「但看懂產業只告訴你錢往哪裡流，**不會直接告訴你今天這個價格買下去會賺多少**；那是等一下三把尺要算的事」。
- **勤誠 8210：F1 已修並重發（見下），F2 仍 OPEN。**

### F1（已修）

內文寫「勤誠基準 +29.39%；+41.13% 只是 H2 EPS 達 H1 的 1.5 倍上行情境，現有資料不支持把它當基準」，但兩張摘要表的頭條數字仍只有 `1,246.21／+41.13%`，`+29.39%` 一張表都沒出現。只看表的人，拿到的正是內文禁止當基準的那個數字。

學員面的 `分享教材/classroom.html` **早就用對的雙軌寫法**（「勤誠基準+29.39%／上行情境+41.13%」），所以落後的是講師自己的表。

修法：兩張表的該列都改成同時顯示「基準 1,142.52／+29.39%」與「上行 1,246.21／+41.13%」；三層決策表的**窗口／條件價／空間／備註四欄一起改**，避免欄位互相矛盾。**沒有生出任何新數字**——1,142.52 與 +29.39% 是 §9/16 價格補件 與 classroom.html 已有的 1.25 倍那一階。

算術自驗：883×1.2939＝1,142.5；1,142.52/883＝1.29391；1,246.21/883＝1.41133；1,038.83/883＝1.17648。1.0／1.25／1.5／2.0 這條階梯內部一致。

### F2（OPEN，未自行裁決）

「基準」被釘在 **1.25 倍**那一階（+29.39%），不是 1.0 倍（+17.65%）。三份 surface 對這件事是**一致**的，不是自相矛盾；但沒有任何一處說明**為什麼 1.25 倍算基準**，也就是為什麼基準已經先假設 H2 EPS 比 H1 成長兩成五。

哪一階算基準是研究判斷，不是 A/B 可自決，所以留給裁決。裁決後若要改，改完重跑四路即可。

（更正：本回執早先一版寫「同一份文件裡有兩個不同基準」，那寫太重了。五檔表條件欄的「1.0倍只有+17.65%」是條件註記，不是另一個基準。）

## 機械 gate 讀回

- `native-receipt.json` — 完整回執（pre/R1/R2 三個 version、wrapper 尺寸、獨立性 witness、反駁項、F1/F2）。
- `lane-verify.json` — R2 四路逐檔 raw/stripped bytes 與 sha256，含 `all_lanes_identical` 與 `all_lanes_equal_source_after_wrapper_strip` 兩個布林。
- `round1-pre-fix/lane-verify.json` — R1 同格式。

本輪沒有另外做 runner 腳本接 CI。

⚠️ **這個目錄在版控之外。** `/docs/self-media/` 整個列在 `.gitignore:81`，底下 tracked 檔案 0 個（`git ls-files docs/self-media/ | wc -l` → 0），來源稿 `奎叔完整備課-2026-09-15.html` 本身也不是 tracked。所以**repo 的 CI gate 結構性讀不到這兩份 JSON**——它們是給本機或另一個能看到這棵樹的流程讀的，不要當成「已經被 gate 守住」。要讓 gate 真的讀得到，得先決定這條線要不要進版控（或搬到 private repo 那一側）。
