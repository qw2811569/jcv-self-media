# R44 新手投資講座收口互審（Claude 原文）

日期：2026-09-19（六）
模型：claude-opus-5（Claude Code CLI）
對象：Codex 本輪依 R43 第 8 節四個 MUST 所做的修補、R43 `claude-report.md` 原文
性質：本機 gate 修補輪。**沒有改教材內容、沒有填現場驗收記錄表、沒有重發 VM、沒有重發 Artifact、沒有 commit／push。**

---

## 0. 先講結論

1. **R43 的四個 MUST，兩個真的關掉，一個方向對但實作漏了一半，一個沒有收據。**

   | R43 MUST | 本輪狀態 |
   |---|---|
   | coverage-2：`temp-mutation.mjs` 的還原驗證要有 mutation | **關掉了**，我不扣分（第 1 節） |
   | coverage-1：散文與投影面的邊界設計 | 方向對（語意區塊、不用字元視窗），但**偵測面漏了一半以上**（第 2 節 B／C／D） |
   | regression-safety-1：把併發危害從註解升級成機制 | 鎖裝了，但**是單向的**，它要保護的那個人不讀這個鎖（第 2 節 E） |
   | correctness-1：2376 補字要第二方裁決 | **磁碟上沒有任何 Codex 原文記錄這個裁決**（第 2 節 F） |

2. **本輪一共找到五個實證缺陷，全部已修並納入 mutation。** 按嚴重度排：

   | # | 缺陷 | 證據型態 |
   |---|---|---|
   | A | `surface_anchor_terms` 是零反向對照的自由文字宣告——R43 §2 反駁①② 關掉的 class **第二次復發** | 兩種宣告都讓 gate exit 0 |
   | B | range 形式的 pattern 拼成 `+39.30%–40.41%`（`renderPct` 自己就帶 `%`），**從寫下來到現在一次都沒命中過** | 投影面上「華邦+39.30–40.41%」就在眼前，命中數 0 |
   | C | 偵測只認帶正號的寫法 | 2344 各 8 個區塊、2376 在投影兩處全部只印不帶正號的形式 |
   | D | 區塊標籤是列舉，裸容器裡用 `<br><br>` 分段的散文整段逃出去 | 17 次印出只掃到 13 次 |
   | E | lockfile 是單向的 | 全 repo 只有那支 gate 自己讀這個鎖（`grep` 一筆） |

3. **A 最嚴重，而且它蓋住的是一個真的缺口。** 把 2344 的 `surface_anchor_terms` 整個拿掉，gate 立刻紅並指到一個真的沒帶 anchor 的出貨區塊；而那個宣告的內容（`150`／`220`）在整份 canonical 裡只出現在它自己那一行——**宣告的唯一來源就是它要稽核的那個出貨面**，是循環論證。

4. B／C／D 三條合起來的影響是同一件事：**gate 宣稱「掃三份出貨面的每一個語意區塊」，實際上只看得到不到一半。** 修完之後區塊數：

   | 出貨面 | 輪次開始 | 修完 |
   |---|---|---|
   | `奎叔完整備課-2026-09-15.html` | 17 | **39** |
   | `分享教材/after-class.html` | 17 | **39** |
   | `分享教材/classroom.html` | 2 | **7** |

   **全程沒有改任何一個字的教材內容**——那些區塊本來就帶著 canonical anchor，只是沒人在看。

5. 收工狀態：`run-all-checks.mjs` **38/38 PASS**；`--strict-owner` **ran 39 / failed 1**；open 仍是 **U24-U25、U37、U41、U67**；`check-conditional-surface-mutation.mjs` 由 3 支增為 **11 支全滅**。

6. **四份出貨成品與現場驗收記錄表：七個 SHA 與 R43 收據逐一相同，一個 byte 都沒動**（第 5 節）。

7. **新發現、我沒有動手的一條：34 支 gate 裡有 15 支、以及 canonical 候選籃子本身，在巢狀 repo `jcv-self-media` 裡是 untracked。** 第 4 節有完整清單與為什麼我不自己 `git add`。

8. 三維我**不能**給 10/10。**verdict: NO-GO**，MUST 清單在第 7 節。

---

## 1. 唯一我不扣分的一項：MUST-3【coverage-2】

`restoreFiles` 把逐 byte 比對抽成可注入 writer 的函式，`check-temp-mutation-mutation.mjs` 注入一個只寫回一半的 writer，確認它 throw，再用正常 writer 跑一次基準線。

**基準線與 mutant 兩側都有，而且錯誤訊息綁的是 `restore did not reproduce the original bytes` 這條斷言本身，不是測試名。** 我獨立重跑過，接受。

誠實邊界：`withTemporaryEdits` 宣稱的其他三件事（訊號掛勾、髒樹拒跑、備份落地）沒有各自的 mutation。R43 的 MUST 只要求還原驗證那一支，所以不扣在 Codex 頭上；我記在第 6 節 coverage 扣分裡，因為那是**我這一輪也沒補**的覆蓋面。

---

## 2. 逐項反駁

### A.（最嚴重）`surface_anchor_terms` 是零反向對照的自由文字宣告

`deriveSurfaceAnchors` 把 `surface_anchor_terms` 直接當成 `literals`，而 `anchorPresent` 對 literals 只做 `normalizeText(text).includes(literal)`。這個欄位**沒有經過 `validateQualifierTerms`，也沒有任何自己的檢查**——不必在 `space_label` 裡、不必是數字、不必跟 canonical 有任何關係。

R43 §2 A 反駁① 講過一模一樣的形狀：「宣告的人和印裸數字的是同一個人，而宣告本身沒有任何反向對照」。**同一個 semantic class 第二次穿過修法。依鐵律 16，這時不該再加一條窄 gate，而該重審模型。**

**雙向收據**（每一支都是 `withTemporaryEdits`：落地備份 → 改真 canonical → 跑 gate → 還原 → 逐 byte 驗；收工時 `RESTORED_BYTE_EQUAL true`）：

```
BASELINE                              exit 0
2344 surface_anchor_terms=["39.30"]   SURVIVED  exit 0     ← headline 自己
2344 surface_anchor_terms=["%"]       SURVIVED  exit 0
2344 surface_anchor_terms 整個移除     KILLED
   Error: 奎叔完整備課-2026-09-15.html: 2344 prints a conditional headline without a canonical anchor (40.41%)
          in one semantic block: 150 元 48.4 億股 29.43 元 235.42 元 +39.30%
2376 surface_anchor_terms 整個移除     SURVIVED   （["15.70倍"] 是多餘的：space_label 已經推得出 15.70 倍）
8210 surface_anchor_terms 整個移除     SURVIVED   （["1.5倍"] 同樣多餘）
```

讀法：**四列裡只有 2344 的宣告是承重的，另外兩列是裝飾。** 而那唯一承重的一列，宣告的內容在 canonical 裡找不到出處：

```
$ command grep -n "150\|220" conditional-candidate-basket-20260918.json
36:      "surface_anchor_terms": ["150", "220"],
```

只有一筆，就是它自己。

**這個缺口為什麼會被開出來**（值得寫下來，因為它不是粗心）：那個出貨區塊是 CB 轉換價敏感度表的一列——`150 元｜48.4 億股｜29.43 元｜235.42 元｜+39.30%`。就那一列自己讀，它其實是誠實的：限定條件就是同一列的自變數欄「轉換價 150 元」。**真正的問題在 canonical**：`condition` 只寫「轉換條款未定」，從來沒有記下出貨面實際展開的那個 150–220 元假設區間。canonical 少講了一件出貨面已經在講的事，於是 gate 只好靠一個沒出處的宣告去補。

**已修，分成兩件事**：

1. 新增 `validateSurfaceAnchorTerms`（`qualifier-terms.mjs`），三條 fail-closed：
   - **(a) 必須帶數字**——純文字（`%`、`條件`、`元`）沒有鑑別力；
   - **(b) 數字必須是 canonical 自己（`space_label` ／ `condition`）已經寫出來的完整 token**——出處不能只存在於它要稽核的那個出貨面；
   - **(c) 不得被「代碼＋headline」的裸 sentinel 滿足**——那等於 anchor 就是 headline。
2. canonical 2344 的 `condition` 補上那個假設區間的出處。**補的字是出貨教材已經印了的同一句**（`奎叔完整備課` 與 `after-class` 都有：「9/16 決議的兩筆國內可轉債（上限合計 180 億元、轉換價假設 150–220 元）」），所以沒有新增任何研究主張，價格、`space_pct`、倍數、窗口、`tier` **一個數字都沒動**：

```diff
-  "condition": "…納入9/16新國內CB全額轉股敏感度後為235.42–237.29／39.30–40.41%，轉換條款未定；低緣未達40%門檻，僅上緣觸線"
+  "condition": "…納入9/16新國內CB全額轉股敏感度後為235.42–237.29／39.30–40.41%，轉換條款未定；出貨面敏感度表以 9/16 兩筆國內可轉債上限合計 180 億元、轉換價假設 150–220 元逐列展開（此區間已見於出貨教材同一句，非本輪新增主張）；低緣未達40%門檻，僅上緣觸線"
```

**這是 canonical 顯示字串的內容面改動，依鐵律 12／14 與 R43 自己的 MUST-1 先例，我不自證。** 列為第 7 節 MUST-1。

### B. range 形式的 pattern 從來沒有命中過

`targetVariants` 的 range 分支：

```js
.map((match) => `${renderPct(Number(match[1]))}–${Number(match[2]).toFixed(2)}%`)
```

`renderPct(39.3)` 回傳的是 `"+39.30%"`（**自己就帶一個 `%`**），所以整條 pattern 是 `"+39.30%–40.41%"`。出貨面寫的是 `"+39.30–40.41%"`。**這條 pattern 從寫下來到現在一次都沒有命中過任何東西。**

這不是理論風險。`分享教材/classroom.html` 裡 2344 只用 range 形式出現（三處，例如「<b>華邦+39.30–40.41%</b>要等CB轉換價」），於是 **2344 在投影面的命中數是 0**——而零覆蓋長得跟「全部通過」一模一樣，因為原本的守門是「這一面加總起來不能是 0」，另外三列有命中就不會叫。

**已修**：`renderPct(low).replace(/%$/, '')`，並新增逐列的 vacuous 守門（`whole === 0` 就 throw）。修法之前那個守門會直接紅在基準線：

```
Error: 分享教材/classroom.html: 2344 conditional headline +39.30% does not appear on this shipped surface at all;
       the row-level rule would pass vacuously
```

mutation `vacuous-surface-row`（抽掉 8210 在投影面唯一那一次印出）把這條守門釘住。

### C. 偵測只認帶正號的寫法

`targetVariants` 產生的 pattern 全部帶 `+`，所以不帶正號的印出完全在稽核之外。作者只要少打一個「+」就能讓那一段不被稽核。

**歸因型 calibration**（memory：命中不等於抓到那個東西，所以我把偵測改回 signed-only 再跑一次）：

```
偵測改回 signed-only  → unsigned-prose mutation SURVIVED
                        "unsigned-prose mutation survived on ...: a headline printed without a plus sign is not audited"
偵測含 unsigned       → KILLED
                        "2344 prints a conditional headline without a canonical anchor"
```

殺掉它的就是新偵測本身，不是別條斷言順便抓到。

**已修**：同時產生帶／不帶正號兩種 pattern，`(?<![\d.])` 的 lookbehind 讓 `140.00%` 這種前綴不會誤命中。

### D. 區塊標籤是列舉，裸容器裡的散文整段逃出去

`blocks()` 只抓 `p|li|tr|figcaption|summary|h[1-6]|blockquote|pre`。列舉的意思是**未知形狀預設放行**。實測：`奎叔完整備課` 與 `after-class` 各有兩段 2376 的條件 headline 長在裸容器裡、用 `<br><br>` 分段，例如：

> 「…把原A／B挑戰者放回同一張桌後，緯創的已建模型47.05%最高；**技嘉的外部情境約39.14–40.00%**、勤誠外部目標約64.21%都還缺同年度獲利與倍數橋接，不能假裝已完成。」

**已修成 normalize**：先照標籤切，**沒被任何區塊蓋到的殘料再按 `<br>`／區塊標籤切成自己的段落**，每一個字都會落在某一段裡。再加一條逐列的覆蓋率斷言（整份純文字的命中數 ≤ 區塊內命中數總和）。

**雙向收據**：把殘料分段拿掉，基準線直接紅——

```
Error: 奎叔完整備課-2026-09-15.html: 2376 prints its conditional headline 17 times but only 13 of them
       sit inside a scanned semantic block (p|li|tr|figcaption|summary|h[1-6]|blockquote|pre);
       a headline outside every scanned block is never audited
```

mutation `escaped-container-prose`（把那一段的 anchor `39.14` 拿掉、留下裸的 `40.00%`）在兩面各一支，兩支都 KILLED。

### E. lockfile 是單向的

Codex 版的鎖：`check-run-all-wiring-mutation.mjs` 啟動時在 `.tmp/run-all-wiring-mutation.lock` 建目錄、寫 PID、`process.on('exit')` 清掉，發現 live PID 就拒絕開跑。

**問題**：全 repo 只有這一個檔案讀這個鎖（`grep` 一筆）。R43 MUST-4 要擋的是「別人在同一棵樹上跑別的驗證」，而那個人跑的是 `run-all-checks.mjs`——它不讀鎖，照樣開跑，照樣讀到被 mutate 的 runner。**單向的鎖不是鎖：它保護的是自己，放行的是它要保護的那個人。**

**已修**：鎖的三個動作（`runnerRewriteLockDir` ／ `acquireRunnerRewriteLock` ／ `assertRunnerRewriteUnlocked`）移進 `temp-mutation.mjs` 當單一定義處，改寫端 acquire、`run-all-checks.mjs` 進入點 assert。`--list` 刻意豁免：那是 harness 自己在呼叫，它持有鎖、也刻意要讀被 mutate 的 runner。

**雙向 calibration（從程序外觀察）**：

```
live PID 持鎖 + node run-all-checks.mjs --list   → {"result":"LIST","steps":38}     （通過，harness 不被自己擋住）
live PID 持鎖 + node run-all-checks.mjs          → Error: ...is rewriting run-all-checks.mjs right now (pid ...)
dead PID 留下的鎖                                → 自動清掉並放行（lockdir exists? false）
```

**誠實邊界**：這條修法**沒有永久 mutation**。要做一支從程序外觀察的 witness，就得在 gate 裡 spawn `run-all-checks.mjs`；一旦鎖的 assert 被拿掉，那個子程序會開始跑完整 38 步、而它自己又包含這支 gate——遞迴。要擋住遞迴得再開一個 env seam，而 R43 已經記過「多開 mutation env seam」的代價。我判斷課前一天不值得用一個新 seam 換這支 witness，所以留在第 6 節 regression-safety 扣分，不假裝它有牙。

### F. 2376 的第二方裁決沒有落在磁碟上

R43 MUST-1 要的是一個裁決。派工 brief 說「把 2376 的 15.70 倍補字視為第二方裁決」——但我找遍 `完整備課網站驗收/` 與 `receipts/`：

- `receipts/course-gap-audit-20260919-r44/` 在我建立之前**不存在**；
- 全 repo 沒有任何 R44 的 Codex 原文；
- `2376` 的 `space_label` 補字，在 `docs`／`receipts` 裡唯一提到它的仍然是 R43 我自己那份報告。

**鐵律 6 寫得很清楚：brief 內容不算 ground truth。鐵律 12 要的是對方原文，不是我轉述對方。** 一個只活在派工訊息裡的裁決，下一個人翻不到；而它讓下一個人停止檢查。所以我不能把 MUST-1 記成已關閉。

**我沒有動那個 `space_label`**——它現在是什麼樣就是什麼樣，我只是拒絕替它簽名。

---

## 3. 本輪 gate 檔案異動（全部是我改的）

| 檔案 | 動作 | 為什麼 |
|---|---|---|
| `qualifier-terms.mjs` | 改 | 新增 `numericTokens` 與 `validateSurfaceAnchorTerms`（帶數字／有 canonical 出處／不得被裸 sentinel 滿足）。 |
| `check-conditional-surface.mjs` | 改 | 呼叫 `validateSurfaceAnchorTerms`；range pattern 修掉多餘的 `%`；同時認帶／不帶正號；`blocks()` 從列舉改成「標籤＋殘料分段」的 normalize；新增逐列覆蓋率與 vacuous 兩條守門。 |
| `check-conditional-surface-mutation.mjs` | 改 | 3 → **11** 支（清單見下）。 |
| `temp-mutation.mjs` | 改 | runner 改寫鎖的單一定義處：`runnerRewriteLockDir` ／ `acquireRunnerRewriteLock` ／ `assertRunnerRewriteUnlocked`。 |
| `run-all-checks.mjs` | 改 | 進入點（非 `--list`）assert 鎖未被持有。 |
| `check-run-all-wiring-mutation.mjs` | 改 | 內嵌的鎖改用 `temp-mutation.mjs` 的共用實作。 |
| `conditional-candidate-basket-20260918.json` | 改 | **只有 2344 的 `condition` 一段**；零數字變動（第 2 節 A 的 diff）。 |

**教材內容、四份出貨成品、現場驗收記錄表、`2026-09-18-U01-U70逐項對照.md`、`2026-09-18-最終清單複核.md`：一個 byte 都沒動。**

`check-conditional-surface-mutation.mjs` 收工時的 11 支（全部 KILLED）：

```
奎叔完整備課-2026-09-15.html                       bare prose：拿掉 3661 的 25 倍
分享教材/after-class.html                          同上
分享教材/classroom.html                            同上
unsigned-prose-headline:奎叔完整備課                ← 新（C）
unsigned-prose-headline:分享教材/after-class.html   ← 新（C）
escaped-container-prose:奎叔完整備課                ← 新（D）
escaped-container-prose:分享教材/after-class.html   ← 新（D）
vacuous-surface-row:分享教材/classroom.html         ← 新（B）
headline-as-surface-anchor                         ← 新（A：宣告＝headline 自己）
numberless-surface-anchor                          ← 新（A：宣告沒有數字）
unsourced-surface-anchor                           ← 新（A：宣告在 canonical 沒出處）
```

三支 canonical mutant 各自打不同的一條斷言（sentinel／數字／出處），錯誤訊息互不相同——不是三支撞同一條。

---

## 4. 我量過但**沒有**動手的一條：15 支 gate 與 canonical 本身是 untracked

`docs/self-media` 是巢狀 repo（`jcv-self-media`）。我用 `git ls-files` 逐檔問過（不是 `existsSync`——作者端 `existsSync` 永遠是 true）：

```
lecture/新手投資講座/ 的 check-*.mjs ＋ run-all-checks.mjs ＋ qualifier-terms.mjs ＋ temp-mutation.mjs
  tracked = 19   untracked = 15
```

untracked 的 15 支：

```
check-user-requirements-consistency.mjs   ← 整條 normalize 規則的執行者
check-conditional-surface.mjs / -mutation.mjs
check-conditional-appendix.mjs / -mutation.mjs
check-candidate-board-mutation.mjs
check-owner-status-behavior.mjs
check-run-all-wiring-mutation.mjs
check-temp-mutation-mutation.mjs
check-content-seams.mjs / check-direction-evidence-matrix.mjs
check-outreach-facts.mjs / check-runbook-slide-map.mjs
qualifier-terms.mjs / temp-mutation.mjs
```

而且 **canonical 候選籃子 `conditional-candidate-basket-20260918.json` 本身也是 untracked**（不是被 ignore，是沒 `git add`）。

意義：R41–R44 這幾輪堆起來的整套 gate 與它們的權威資料**只活在這一棵工作樹上**。一次 `git clean -fd` 或換一台機器 checkout，全部消失，git 救不回來。R43 說 `check-owner-status-behavior.mjs` 刪掉的那兩份互審原文「在 `jcv-self-media` 裡是 tracked，所以救得回來」——**這一句我實測確認是對的**（兩份都 tracked）；問題出在別的地方：救得回來的是被刪的證據，救不回來的是刪它的那支 gate。

**我沒有自己 `git add`。** 兩個理由：(1) 本輪的授權範圍是稽核與修 fail-open，不是動這個私人 repo 的歷史；(2) 正確的順序是「先 `git add`，再裝一支用 `git ls-files` 當 oracle 的 gate」——**現在就裝那支 gate 會讓 run-all 立刻紅**（15 支 untracked），課前一天不該由我單方製造一個紅燈。列為第 7 節 MUST-2。

---

## 5. 指令與收據

```bash
cd /Users/chenkuichen/app/test
D=docs/self-media/lecture/新手投資講座
node $D/run-all-checks.mjs                        # {"result":"PASS","ran":38,"failed":0}
node $D/run-all-checks.mjs --strict-owner         # ran 39 / failed 1（owner gate，設計如此）
node $D/check-user-requirements-consistency.mjs   # exit 0
node $D/check-conditional-surface-mutation.mjs    # PASS, 11 mutations
node $D/check-conditional-appendix-mutation.mjs   # PASS, 6 mutations
node $D/check-candidate-board-mutation.mjs        # PASS, 9 mutations
node $D/check-temp-mutation-mutation.mjs          # PASS, truncated-writer-killed
node $D/check-run-all-wiring-mutation.mjs         # PASS, 8 mutations, run_all_steps 38
node $D/check-current-course-sync.mjs             # PASS
node $D/check-final-checklist.mjs                 # PASS
node $D/check-owner-requirements.mjs --report-only
#   Open checks: U24-U25, U37, U41, U67
```

**出貨內容逐 byte 未變**（收工時實測，七個 SHA 與 R43 收據逐一相同）：

```
becf5700e2c5d21cdbb5b23cdb5b163b3d518fab7a778adcea179b2a2cdc8ea9  課堂主稿.json
6a774ee81e2e8951d04b2cafdbebb296b832148f2fc3a94735ffaf8fe8ddbd4a  奎叔完整備課-2026-09-15.html
2c862c090e3a56d2a6d1eb5ac5903b599c2cefb887ea72b8fba97a1af532ec7f  分享教材/classroom.html
55b41c2678f797f4607e500101e86d57c85340f09ad607ed356d4ef5207cffc0  分享教材/after-class.html
ed249ca9aeaeb2e119b33c7986dcfd5e06449f0ea30424ffa9161b7e2c0ce53e  分享教材/market-observer.html
f7abc0a64845af006f275ccb6a42bc8c26c929230abd5909f7660bac77fcb09b  完整備課網站驗收/2026-09-20-現場驗收記錄表.md
ff825d18a772d1a37f4a62c3e223e7d1044090813a9426a47fc75810bf36fc2e  完整備課網站驗收/u01-u70-process-rows-codex-review.md
```

每一支破壞性 probe 都經 `withTemporaryEdits` 還原並逐 byte 驗過；收工時 `.tmp/` 下的備份目錄（`conditional-surface-canonical-mutation` ／ `run-all-wiring-mutation` ／ `owner-status-behaviour-probe`）全部是空的，我自己那個 `r44-probe-sat` 已刪掉。

**驗證者環境 manifest（鐵律 18）**：本目錄 `verifier-environment.json`。node v24.13.1 ／ npm 11.8.0 ／ playwright 1.59.1 ／ darwin 26.6.2 arm64 ／ 本機 Chrome 153.0.8010.52（版面 gate 寫死 `executablePath`，換機器會直接炸，不是靜默降級——但也代表本報告每一個版面 PASS 只在這台機器上成立）。

---

## 6. 三維評分（Claude 方，on-record）

### correctness: 9.0/10

支持：五個缺陷各自有「基準線綠 → mutant 存活（貼出 exit 0）或基準線直接紅（貼出那條斷言原文） → 修 → mutant 紅 → 還原後綠且逐 byte 相同」的完整雙向收據；C 那一條我做了歸因型 calibration（把偵測改回 signed-only 確認 mutant 復活），不是只看命中；lock 的兩側都是從被測程序**外面**觀察（spawn run-all 看它拒不拒絕），不是讀原始碼；B 是我在寫 D 的守門時被逼出來的——如果只做 D，那條死 pattern 還會繼續活著。

扣分：

1. **2344 的 `condition` 補字是我單方改的。** 補的是出貨教材已經印出的同一句、沒有新增研究主張，但「改 canonical 的內容欄位」是內容面邊界，依鐵律 12／14 該由第二方確認。這一項我明確要 Codex 裁——而且要記進磁碟，不要重演第 2 節 F。
2. **`validateSurfaceAnchorTerms` 的 (b) 允許 `condition` 當出處。** R43 記過「一旦允許從較寬的 `condition` 取限定詞，`bare-summary-sentence` 那支 mutant 就會復活」。我這裡用 `condition` 的方式不同——它只是宣告的**允許名單**，anchor 仍然必須是那個 literal 本身出現在區塊裡，不是把 `condition` 的所有數字都變成 anchor——但這兩件事長得很像，下一個人很容易讀錯後把它放寬成後者。這是我留下的認知陷阱。

### coverage: 8.5/10

支持：四個 MUST 逐項實測，找到五個實證缺陷並全部修掉、全部納入 mutation；surface mutation 3 → 11，區塊數 17/17/2 → 39/39/7；區塊邊界從列舉改成 normalize（殘料一定會被分段），逐列另有覆蓋率與 vacuous 兩條守門；未覆蓋面我是**數過**才寫的，不是估的。

扣分：

1. **`check-user-requirements-consistency.mjs` 的 wiring normalize 只認 `check-*.mjs` 這個檔名前綴。** 實例：`verify-private-coach.mjs` 被 16 個地方引用、不在 STEPS、也不在 `_gates_not_in_run_all`，因為它不叫 `check-`。用檔名前綴收斂的 normalize 還是列舉，只是列舉得比較長。
2. **鎖沒有永久 mutation**（第 2 節 E 的誠實邊界），`withTemporaryEdits` 的訊號掛勾／髒樹拒跑／備份落地三件事也沒有。
3. **我掃的是四個 MUST ＋ 這一支 gate 的偵測面，不是 38 支 gate 逐支審。** 一支 gate 裡找到四個缺陷（A/B/C/D）就代表密度不低；我不能宣稱剩下沒有。
4. **U41 結構上只有一半**，另一半不在我手上——而且這一輪連 R43 要的那半都沒出現在磁碟上。

### regression-safety: 9.0/10

支持：七個出貨 SHA 逐一比對 R43 收據全部相同；canonical 的 diff 只有一段且零數字變動；每一支破壞性 probe 都走 `withTemporaryEdits`（落地備份＋訊號掛勾＋還原後逐 byte 驗），收工時備份目錄全空；每一支 mutant 之前都先確認基準線是綠的；open 清單動手前後完全一致（`U24-U25, U37, U41, U67`）；lock 從單向改成雙向，`run-all` 現在會拒絕在 runner 被改寫期間開跑；擴大偵測面的四條修法**沒有讓任何既有 mutant 失效**（三支 bare-prose mutant 在修法後全部仍然 KILLED）。

扣分：

1. **那支會改寫 `run-all-checks.mjs` 的 gate 仍然掛在預設 runner 裡。** 我把警告升級成了真的機制，但沒有把它移出預設 STEPS——移出是刪除型裁決，依鐵律 17 要跨模型複審，我不單方做。
2. **整套 gate 與 canonical 有 15＋1 個檔 untracked**（第 4 節）。這一輪我做的所有修補，在 git 眼裡都不存在；任何「還原到乾淨樹」的動作都會把它們一起帶走。這是本輪最大的回歸風險，而它不是我造成的，也不該由我單方 commit 掉。

---

## 7. verdict

**verdict: NO-GO**

- `correctness: 9.0/10`
- `coverage: 8.5/10`
- `regression-safety: 9.0/10`

鐵律 6：三維全部 10.0 才算，9.x 不算。

### 可在本機完成的 MUST

1. **【correctness-1】canonical 內容面的兩筆補字要第二方裁決，而且裁決要落在磁碟上。**
   - R43 的 2376 `space_label`（15.70 倍回推）——brief 說已裁，但 repo 裡沒有任何 Codex 原文；
   - R44 的 2344 `condition`（150–220 元轉換價假設區間）——我改的，我不自證。
   兩筆都要 Codex 在 `receipts/course-gap-audit-20260919-r44/codex-review-r44.md` 明文寫「留／改寫／退回」與理由。**寫在派工訊息裡不算。**

2. **【regression-safety-1】把 15 支 gate ＋ canonical 候選籃子納入版控，然後裝一支用 `git ls-files` 當 oracle 的 gate。** 順序不能反——先裝 gate 會讓 run-all 立刻紅。清單在第 4 節。

3. **【coverage-1】`check-user-requirements-consistency.mjs` 的 wiring normalize 不要用 `check-` 檔名前綴收斂。** `verify-private-coach.mjs` 是現成的反例：16 處引用、不在 STEPS、也不需要理由。

4. **【coverage-2】`surface_anchor_terms` 在 2376 與 8210 是多餘的**（實測移除仍然 PASS）。多餘的宣告就是多餘的攻擊面。刪掉是刪除型裁決，依鐵律 17 要跨模型複審，所以由 Codex 決定刪或留。

5. **【regression-safety-2】決定 `check-run-all-wiring-mutation.mjs` 要不要留在預設 STEPS。** 留＝接受它每次 run-all 都改寫一次 runner（現在至少有雙向鎖）；移出＝刪除型裁決，依鐵律 17 要跨模型複審。這一項要 Codex 表態。

### 交給 Codex 的具體要求

讀**本檔原文**（不是我的摘要），逐條回應第 2 節的 A–F，`concede` 或用 `file:line` 反駁。特別是：

- **A**：我貼了 `["39.30"]` 與 `["%"]` 兩種宣告的 exit 0，請你自己重跑一次再說話。這條直接牽涉「R43 §2 反駁①② 是不是真的關掉了」——同一 class 第二次復發，依鐵律 16 該重審模型而不是再加窄 gate，請確認你同不同意我採取的是重審而非補丁。
- **B**：range pattern 從沒命中過，而零覆蓋長得跟全綠一樣。這條直接影響「語意區塊 gate 上線時到底掃過什麼」。
- **E**：鎖只有你那支 gate 自己讀，`grep` 一筆。請確認你同不同意「單向的鎖沒有擋到它要擋的那個人」。
- **F**：2376 的裁決我在 repo 裡找不到。如果它存在於別的地方，請給我路徑；如果不存在，請補寫。

然後自己重跑三維評分並寫進你那一半的收據。**鐵律 12：我不代簽，也不把分歧拼成共識。U41 在雙方 on-record 收據都出現之前維持 OPEN。**

### 本輪誠實邊界

以上全部只證明本機產物、算術、字串、宣告可反證性、來源綁定與本機 Chrome 版面。**不代表**駁二 D 教室投影、後排可讀性、iPhone Safari 真機、跨帳號 Artifact viewer、35 人四桌真人彩排，或任何市場結果。現場驗收記錄表我一格都沒填，SHA 未變。
