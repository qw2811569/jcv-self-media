# R29 · 課程 Artifact 同步收據（2026-09-19）

## 一句話結論

Version 47 的線上內容還是舊的（少 865 bytes，沒有 R28 那兩條修正）。本機來源已經含三處修正，
原樣發布成 **Version 48 / `1789765341-fa65`**，四路讀回去 wrapper 之後跟來源逐 byte 相同。

沒有建立新 Artifact，沒有動 sharing、title、icon、capabilities、contract，也沒有改任何本機檔案。

---

## 1 · 發布前的原生 read

| 欄位 | 值 |
|---|---|
| id | `145917dc-6c65-412d-a76b-b6b77d9a988a` |
| 擁有者／權限 | owned by you · private |
| 版本 | Version 47 · `1789765082-e2d5` |
| stored contract | no contract pin |
| stored capabilities | no runtime capabilities declared |
| 去 wrapper 後 body | 2,148,573 bytes · `e30f1ca2c1810571ec31ca929f8106e42b8d5da44202ceb90fb40c7cc346e91c` |

**跟本機來源比：差 −865 bytes，SHA 不同。** 也就是說發布前線上那份確實還是舊版，
這次的 publish 不是空跑。

## 2 · R28 兩條修正在本機來源已確認存在（發布前查，不是事後補認）

1. **標題不再叫「完整90分鐘」** —— `id="full-90min-runbook"` 的 summary 現在是
   「完整上半場講師逐字備課：75分鐘講授＋兩次休息，每段先說什麼、怎麼推理、何時停」。
   全檔 `完整90分鐘` 字面出現 **0 次**。

2. **PB／PS 有可以直接念的公司、日期、算式**
   - PB：2883 凱基金，2026-09-15（二）收盤基準，每股淨值 **25.28** × **1.59** 倍 ≈ **40.20 元**，
     對現價 **38.15 元**；檔內明寫「得到的是一組條件差距，不是明天的目標價」。
   - PS：6274 台燿，2026H1 營收 **243.55 億元**（Q1 100.54 ＋ Q2 143.01）÷ 櫃買 2026-09-16 出表
     普通股 **299,460,093 股** ＝ 每股營收約 **81.33 元**；比較股價用同日收盤 1,415 元，
     教學選用 PS 5 倍 → 條件價約 **407 元**，並且明講**不是全年合理價、不是推薦、不是目標價**。

3. **AI 段的 CCL 橋接** —— 「銅箔基板」3 處、「損耗」4 處，白話橋接在檔。

以上三點在**發布後的線上 body**（lane A）再驗一次，全部命中，殘留字樣 0。

## 3 · 發布

- 動作：帶 `url` 就地更新，不是新建。
- 結果：**Version 48**，version id `1789765341-fa65`，URL 不變。
- 未變更：sharing（仍 private）、title、icon、capabilities（仍未宣告）、contract（仍未釘）。

## 4 · 四路讀回

四路的「獨立」是這樣拿到的：無 path 的兩路，工具存檔檔名只由 id＋version 決定，
兩次純讀會蓋同一個檔。所以 lane A 讀完馬上另存，再把工具檔刪掉；lane B 讀完檔案重新出現，
證明它真的自己抓了一次，不是同一份檔被算兩次。有 path 的兩路各給不同 `out_dir`，天然分開。

| lane | URL | path | 落點 | total bytes | 去 wrapper 後 SHA-256 | 逐 byte ＝來源 |
|---|---|---|---|---|---|---|
| A | long | 無 | `lanes/A/laneA-long-nopath.html` | 2,149,808 | `0eed402a…8203b` | ✅ |
| B | short | 無 | `lanes/B/laneB-short-nopath.html` | 2,149,808 | `0eed402a…8203b` | ✅ |
| C | long | `index.html` | `lanes/C/index.html` | 2,149,808 | `0eed402a…8203b` | ✅ |
| D | short | `index.html` | `lanes/D/index.html` | 2,149,808 | `0eed402a…8203b` | ✅ |

- 來源：2,149,438 bytes · `0eed402aee2bf714ac07b73c784cc22728e2e27674784083446f0529658b203b`
- wrapper：前 355 bytes ＋ 後 15 bytes（`\n</body></html>`）＝ 370 bytes；
  2,149,438 ＋ 370 ＝ 2,149,808，跟四路實測總長完全對上。
- 四路未去 wrapper 的整檔 SHA 也相同：`a00c3cc023966aab1015ef0f15b43b22414cfe72abb26c02e72ecd320407ffc9`。

**反向對照（證明比對有牙）：** 把 lane A 的 body 複製一份、改掉第 1000 個 byte，再跟來源 `cmp`，
結果是 differs。所以上面四個 ✅ 不是「cmp 永遠說相等」。

**過程中抓到的自己的錯：** 第一次跑比對迴圈寫 `for i in 0 1 2 3`，zsh 陣列是 1-indexed，
index 0 是空字串、lane D 根本沒跑，但表格看起來還是一排綠。改成 `1 2 3 4` 並加上
`lanes_processed=4` 的斷言才算數。

## 5 · 本機檔案

`git status --porcelain` 對來源檔回空 —— 這一輪沒有改任何本機檔案，只寫了 `.tmp/` 底下的收據。

## 6 · 仍未驗，不要當成做完

以下四件**沒有做**，這輪拿不到證據，也不從別的東西推：

- ❌ **真人計時彩排** —— 一支筆遊戲的 15 分鐘、35 人四桌 30 秒數完手勢、四張規則圖 90 秒講完，
  只驗過算術（`check-pen-market-game.mjs`），真人沒跑過。
- ❌ **駁二現場投影** —— 沒在該場地的投影設備上開過。
- ❌ **iPhone Safari 實機** —— 沒在真手機上開過；本輪只有 byte 比對，不是畫面。
- ❌ **跨帳號 viewer** —— 這份仍是 private，除了擁有者以外沒有人開過它。

byte 相同只證明「線上那份跟本機那份是同一串 bytes」，不證明它在任何一塊螢幕上長得對。
