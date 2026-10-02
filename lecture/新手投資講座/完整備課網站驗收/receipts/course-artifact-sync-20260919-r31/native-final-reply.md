# R31 · 9/20 課程主稿同步到既有 Claude Artifact（原生工具）

**結論：同一個 Artifact 就地更新成功，V48 → V49；四路回讀去 wrapper 後全部逐 byte 等於本機來源。本機來源沒有被改動。**

## 1 · 發布前原生 read（確認身分與版本）

| 欄位 | 值 |
|---|---|
| 工具 | `Artifact action=read`（原生，非 Docs／非 WebFetch） |
| id | `145917dc-6c65-412d-a76b-b6b77d9a988a` |
| 版本 | **Version 48** · version id `1789765341-fa65` |
| 擁有與分享 | **owned by you, private** |
| 平台記錄狀態 | no contract pin · no runtime capabilities declared |
| 回讀 body | 2,149,808 bytes · sha `a00c3cc0…07ffc9` |

長碼與短碼 read 回同一個 id，證實**是同一個 Artifact**，不是兩個。

## 2 · 發布

`Artifact action=publish`，**只帶 `url` 與 `file_path`**，沒帶 `title` / `icon` / `capabilities` / `contract`，所以那四項連同 sharing 都沿用既有值。

* 結果：`https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm` **Version 49**
* version id：**`1789767768-3c4b`**
* 沒有新建 Artifact（publish 回傳的是同一個短碼）

## 3 · 本輪內容修正：實際落差只有兩項，不是三項

我把 V48 的 body 去 wrapper 之後跟來源做逐段 diff，**整份只有一個連續區段不同**（候選籃子那一段）。逐項對帳：

| # | 你交代的修正 | V48 線上原本是什麼 | 本輪是否新出貨 |
|---|---|---|---|
| 1 | 標題改「對照講座門檻」＋區分兩把尺 | 標題還是「符合講座門檻」，**沒有**兩把尺說明句 | ✅ 是 |
| 2 | 華邦電列出低緣/上緣門檻判定 | 只有 39.30–40.41% 區間，**沒有**門檻判定註 | ✅ 是 |
| 3 | 技嘉 15.70 倍標成回推的隱含倍數 | **V48 已經是**「隱含15.70倍（非本輪選定倍數）」 | ❌ 否（早已在線上） |

這一項我照實講：第 3 項不是這一輪推上去的，它在上一版就已經生效了。把它算成「本輪成果」會高估這次發布的內容量。

live（Version 49）去 wrapper 後的字串核對：

```
對照講座門檻                                  1 處
「這張和上一張是兩把尺…」                      1 處
符合講座門檻（舊標題）                         0 處  ← 已完全消失
低緣39.30%未達40%門檻；僅上緣40.41%觸線        1 處
隱含15.70倍（非本輪選定倍數）                  2 處
```

## 4 · 四路回讀 + 逐 byte 比對

先講工具限制，因為它決定了證據怎麼取：**純讀（不帶 `path`）不接受 `out_dir`**，而且落地檔名只由 `artifact id + version id` 決定——所以兩條純讀會寫進同一個路徑，第二次覆蓋第一次。若直接說「四份獨立檔互相 diff」，那是用比實際更強的證據型態描述事實。

做法：lane A 讀完先把落地檔 `mv` 走，`ls` 確認該路徑回 **No such file or directory**，才發 lane B；lane B 後那個路徑**重新出現**，這就是「真的重抓」的見證，不是拿快取殘檔充數。lane C/D 帶 `path=index.html` 配各自的 `out_dir`，本來就是獨立檔。磁碟上因此有**四份真的各自取回的 body**。

| 路 | URL | 模式 | body bytes | body sha256 | 去 wrapper bytes | 去 wrapper sha256 | vs 來源 |
|---|---|---|---|---|---|---|---|
| A | 長 | 純讀 | 2,150,068 | `62c0ecb2…36ef2e` | 2,149,698 | `c382ecbe…a415e1` | **EQUAL** |
| B | 短 | 純讀 | 2,150,068 | `62c0ecb2…36ef2e` | 2,149,698 | `c382ecbe…a415e1` | **EQUAL** |
| C | 長 | `path=index.html` | 2,150,068 | `62c0ecb2…36ef2e` | 2,149,698 | `c382ecbe…a415e1` | **EQUAL** |
| D | 短 | `path=index.html` | 2,150,068 | `62c0ecb2…36ef2e` | 2,149,698 | `c382ecbe…a415e1` | **EQUAL** |

* 來源：**2,149,698 bytes** · sha `c382ecbe263b184cf5ebf780b9e26b19105b0cdd00fd999a12e42f3389a415e1`
* wrapper：前綴 **355 bytes**（實際比對命中，不是沿用記憶值）、後綴 **15 bytes** = `\n</body></html>`（hex `0a3c2f626f64793e3c2f68746d6c3e`）
* `cmp` 四路各自對來源：全部 **EQUAL**（逐 byte，不是只比 sha）

四路 body sha 相同是預期的——同一 version、同一 wrapper。它們的價值在於**四次各自取回都吻合**，不是「四個不同的東西碰巧一樣」。

## 5 · 本機來源

發布後重驗：sha 仍是 `c382ecbe…a415e1`，`git status` 對該檔無輸出。**沒有改本機檔**，照你交代的辦。

## 6 · 仍未驗證（不要當成已完成）

這四件事我這輪**一件都沒做**，也沒有任何代理證據可以冒充它們：

* **真人計時彩排** — 四位代表＋講師按教案跑一次。`check-pen-market-game.mjs` 驗過的是規則與算術，不是「35人四桌 30 秒內數得完手勢」。
* **駁二現場投影** — 實際投影機、實際場地光線下的可讀性。本機在 1920/1280/1024 三種視窗跑過無溢出，那是瀏覽器視窗，不是投影機。
* **iPhone Safari 實機**（含 375px）— 沒有在真裝置上開過。
* **跨帳號 viewer** — 這個 Artifact 是 private，別人現在打不開；沒有第二個帳號實際開啟過。

## 7 · 產出物

```
.tmp/course-artifact-sync-20260919-r31/
├── native-receipt.json          完整回執
├── native-final-reply.md        本檔
├── lane-verify.json             四路機讀比對表
└── lanes/
    ├── pre-publish-v48.html     發布前 V48 body（基準線）
    ├── pre-publish-v48.dewrap.html
    ├── laneA-long-pure.html     四路 body 原檔
    ├── laneB-short-pure.html
    ├── C/index.html
    ├── D/index.html
    └── lane{A,B,C,D}.dewrap.html  去 wrapper 後用來 cmp 的檔
```
