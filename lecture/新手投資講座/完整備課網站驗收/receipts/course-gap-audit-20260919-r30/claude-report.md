# R30 課程完整清單缺口 — Claude 第二審查者只讀反駁報告

審查者：Claude Opus 5（high effort，只讀，未修改任何檔案）
日期：2026-09-19（六）
範圍：`docs/self-media/lecture/新手投資講座/` 全樹 + `stock-reports/.../q4-selection-20260917/proof-extension/`
實際重跑：`run-all-checks.mjs`（28/28 PASS，exit 0）、`run-all-checks.mjs --strict-owner`（exit 1）、`check-owner-requirements.mjs`（exit 1）、`--report-only`（exit 0）、`shasum -a 256` 逐檔、`claude --version`

---

## 結論先寫

**Codex 的初步判斷有一半是錯的前提。** 最重要的反駁：**「缺少可執行的現場交付包」不成立。** `完整備課網站驗收/2026-09-20-現場與外部驗收行動包.md`（43 行、12 步）已經存在，被 `current-materials-manifest.json:102` 的 `field_action_package` 釘住，並由 `check-current-course-sync.mjs:60` 斷言檔案存在。去寫第二份會製造同主題雙權威。

真正的問題不是「沒有行動包」，而是**這份行動包和它要驅動的 gate 沒有接上，而且照它做會把 28/28 打紅**。另外現行驗收文件裡有兩個**指向錯誤世代**的識別碼（VM release 與 Artifact 來源 SHA），兩者都在標示為「現行」的段落，而且兩者都從 28 道 gate 底下完整穿過去。

研究門檻方面我確認 Codex 的判斷正確且不能放寬：**同窗口無條件跨 40% 的只有緯創一檔，不是三到五檔**，而且我另外抓到研究裁決段自己把技嘉寫成「+41–42%」——它自己的表算出來是 +39.14%／+40.00%。

---

## CLOSED（我複驗過、確實已落地；Codex 若列為缺口是誤判）

| 要求 | 證據（file:line） | 我怎麼驗的 |
|---|---|---|
| U03 Google 地圖與抵達方式 | `9月20日場地交通通知-150分鐘.md:12-13`、`分享教材/arrival.html`（`href="https://maps.app.goo.gl/Bwo4sAcTm2YFM8HJ9"`） | grep href，兩檔同一短網址 |
| U31 Claude CLI 是否需更新 | 本機實跑 `claude --version` → `2.1.277 (Claude Code)`，與矩陣 `2026-09-18-U01-U70逐項對照.md:43` 記載相同 | 今天實跑，不是引用舊紀錄 |
| U64 20 方向「評分」 | `課堂主稿.json` → `.extensions[6].html`（20 列方向表）＋`.extensions[7].html`（五維度 0/1/2 分 rubric，明寫「研究支持度，不是市場勝率」） | dump 全部 771 個 string leaf 後定位 |
| U46 簡報與 podcast 同步 | `podcast/course-transfer-current.md:70`（R19／R27 VM／Version 48／32頁／30卡／15幕）、`:81`（95＋55 配時，明寫「不是把實講75、經過95與活動150混成同一長度」） | grep 版本與數量字串 |
| U44 混淆檔案處置 | 兩份招生簡章 PDF SHA 完全相同（`8a098c3d…d6767`），`current-materials-manifest.json:73-78` 登記為 compatibility alias 並寫明政策 | `shasum -a 256` 雙檔比對 |
| **單一現場行動包是否存在** | `完整備課網站驗收/2026-09-20-現場與外部驗收行動包.md:1-43`（12 步）＋`2026-09-20-現場驗收記錄表.md:1-66`（A–E 五區、空欄位保持 OPEN） | 全文讀完 |
| 五檔籃子的算術 | 逐檔獨立重算：緯創 17.9406×15=269.109 → 183 → +47.05%；華邦 241.408/169=+42.84%，235.42→+39.30%，237.29→+40.41%；世芯 191.36×25=4784/3345=+43.02%；技嘉 490/350=+40.00%；勤誠 1246.21/883=+41.13% | python3 逐筆重算，全部對得上 |
| Artifact 四路回讀 | `receipts/course-artifact-sync-20260919-r29/lane-verify.json`：四路 body SHA 全等 `0eed402a…203b`，等於本機 `奎叔完整備課-2026-09-15.html` 實測 SHA；且有 negative_control（改第 1000 byte → differs）與 loop_guard（zsh 1-indexed 導致 lane D 沒跑過，已修並印 `lanes_processed=4`） | 本機 shasum 比對 + 讀 receipt |

**額外反駁 Codex 一點**：Codex 說「現行文件仍可能有 stale/矛盾標籤」——方向對，但他沒指出具體是哪兩個。下面 SF-1、SF-2 是我實際抓到的，都不是版本字樣（`check-current-course-sync.mjs:53` 的 `staleVersionLine` regex 抓得到版本字樣），而是**識別碼與雜湊**，那條 regex 結構性看不到。

---

## SHOULD_FIX_NOW（今天可以關掉，共 10 條）

### SF-1 ⛔ 最終清單複核把 VM 的 **rollback** 寫成 **current**

- 要求 ID：U28／U42／U68（發布收據誠實性）
- 檔案：`完整備課網站驗收/2026-09-18-最終清單複核.md:57`
- 實際問題：該行寫「VM current symlink 已切到 R27 release `ae4d4108…d845e`；rollback 為前一個 release `af7ee330…1f4d8`」。但其他**四個**來源一致寫著 current = `80fbe7a0…3ab3b`、rollback = `ae4d4108…d845e`：
  - `current-materials-manifest.json:90-91`
  - `receipts/course-hub-20260919-r27/live-http-r27-reread.json:4-5`（實際 HTTPS 回讀收據）
  - `完整備課原生網站-驗收紀錄.md:39`
  - `2026-09-19-Claude-R4-final-gap-audit.md:72`
  `af7ee330…` 在整個 `docs/self-media/` 樹裡**只出現這一次**（`command grep -rn` 實查）。
- 為何會讓人誤以為完成：這一行在「## 本輪發布收據」底下，而該節開頭就寫「本節在本輪 VM／Claude 發布與回讀已完成；下方歷史收據只作追溯」——它**自稱是現況**，不是歷史段。
- 真實危害（不只是文字錯）：9/20 現場若要 rollback，照這行做會把 symlink 指到 `af7ee330`（不存在）或把 `ae4d4108`（其實是上一代）當成「恢復到現行」。這是課程當天的可操作事故。
- 具體修法：把 `:57` 改成 `current = 80fbe7a0…3ab3b（R27，內容 R19）；rollback = ae4d4108…d845e`，並在 `check-current-course-sync.mjs` 加一條：把 `audit`（最終清單複核）也納入 release-id 斷言，值來自 `materialsManifest.public_release_id` / `public_rollback_id`，不要另外硬寫字串。

### SF-2 ⛔ 同一份文件把**上一輪**的 Artifact 來源 SHA／bytes 當成現行

- 要求 ID：U04／U28／U48
- 檔案：`完整備課網站驗收/2026-09-18-最終清單複核.md:62`
- 實際問題：寫「R27 本機私人來源為 `8ab54dc0…b09d37`／2,134,608 bytes；本輪由 R27 原生收據完成 Version 48 publish/readback」。我實測本機 `奎叔完整備課-2026-09-15.html` = `0eed402a…658b203b`／**2,149,438 bytes**。`8ab54dc0`／2,134,608 只存在於**上一輪** `receipts/course-artifact-sync-20260919-r27/`（verify.json:4-5、native-receipt.json:27-28）。R29 收據的 pre-publish 讀到的 Version 47 又是第三個數字（`e30f1ca2…`／2,148,573）。
- 為何會讓人誤以為完成：這一段標題是「## Artifact 與備援」，同樣不在歷史段。講師如果照這一行 `shasum` 自己的檔去對，會得到「不相符」，然後以為 Artifact 沒同步——**誠實文件產生假警報，比沒寫還糟**。
- 為何 gate 抓不到：`check-current-course-sync.mjs:66-77` 的 `byteClaims` 迴圈**只掃 `receipt`（`完整備課原生網站-驗收紀錄.md`）**，`audit`（最終清單複核）不在掃描窗內。偵測視窗比它宣稱的邊界小。
- 具體修法：`:62` 改成 `0eed402a…658b203b`／2,149,438 bytes，並把 `byteClaims` 的掃描目標由單一 `auditCurrent` 擴成 `[receipt, audit, matrix]` 的 current slice 聯集。

### SF-3 ⛔ 行動包第 12 步的收口動作會把 `run-all` 從 28/28 打成 27/28

- 要求 ID：U37／U67
- 檔案：`完整備課網站驗收/2026-09-20-現場與外部驗收行動包.md:30` vs `check-user-requirements-consistency.mjs:44-45`
- 實際問題：行動包說「只有 A–E 有照片、網址／畫面、秒數或成交記錄，才可把 U37／U67 的對應列改 CLOSED」。但 gate 把部分完成的列**釘死成 9 條、且順序精確**：
  ```js
  check(partialIds.length === 9, ...)
  check(partialIds.join(',') === '23,24,25,27,37,41,49,61,67', ...)
  ```
- **Mutation 實證**（我在字串層跑過，沒改檔案）：把 U67 那列由 `|部分完成|` 改成 `|已落地|` 後，`partialIds` 變成 `23,24,25,27,37,41,49,61`（8 條）→ line 44 FAIL、line 45 FAIL → `run-all` 27/28。
- 為何會讓人誤以為完成 / 造成反效果：講師明天照行動包做對了事，卻看到 gate 變紅，最可能的反應是「一定是我改壞了」然後把改回去——**正確的收口動作被 gate 懲罰**。
- 具體修法（兩個方向，建議選 B）：
  - A：行動包第 12 步明列三處必須同時改（矩陣列、`check-user-requirements-consistency.mjs:45` 的期望清單、`check-owner-requirements.mjs` 對應狀態），三處要同一個 commit。
  - B（較好）：讓 `check-user-requirements-consistency.mjs` 不要硬寫 `'23,24,...'`，改成從 `check-owner-requirements.mjs` 匯出的狀態表推導，兩邊只留一個真相來源。**注意：不要改成自動重算 partial 清單**——那會讓 pin 永遠相符，等於廢掉 pin。要保留「宣告值」，只是把宣告集中到一處。

### SF-4 ⛔ owner gate 的 U37／U67 狀態是寫死字面值，讀不到現場記錄表

- 要求 ID：U37／U67
- 檔案：`check-owner-requirements.mjs:88`（`status: 'OPEN'`）、`:111`（`status: 'OPEN'`），對比 `:67`／`:79`／`:102` 是由證據運算出來的
- 實際問題：U04/U28、U23-U25、U63 的狀態是 `artifactSyncValid ? … : …`、`conditionalBasketValid ? … : …`、`directionCoverageValid ? … : …`——有輸入、可反證。U37 與 U67 是兩個**字串字面值**，沒有任何輸入。`2026-09-20-現場驗收記錄表.md` 在這支 gate 裡**一次都沒被讀取**（整支檔案沒有它的路徑）。
- 附帶：`:131-132` 硬印 `Result: NO-GO`、`:140` `process.exit(reportOnly ? 0 : 1)` **不看任何 check 結果**。所以這支 gate 永遠 NO-GO、永遠 exit 1。它是提醒單，不是 gate——**它沒有任何輸入能讓它變綠**。
- 為何會讓人誤以為完成：反過來，它會讓人誤以為**沒**完成。明天現場全部驗完、A–E 填滿、照片都有，再跑一次這支，輸出**一個 byte 都不會變**。講師會以為驗收沒被系統認可。
- 具體修法（今天可做）：讓 gate 讀 `2026-09-20-現場驗收記錄表.md`，用可反證的 predicate 推導 U37／U67：
  - U67 CLOSED 條件：D 區三列的「實際開始／結束」欄非空 **且** 每列四桌勾選欄至少各有一個非空白 token **且**「實際籌碼變化」欄非空且不等於示範值 `4→6→8→4`（行動包 `:27` 已明講示範欄不得冒充結果，把它寫成斷言）。
  - U37 CLOSED 條件：A 區五列、B 區五列、C 區四列的「實際結果」欄都非空，且 C 區每列含一個 URL 或 `不可見` 之類的明確判定 token。
  - 保留 `exit 1` 只在還有 OPEN 列時發生；全 CLOSED 時允許 exit 0，並把 `Result:` 由運算得出。

### SF-5 ⛔ 行動包第 4 步**禁止**做的事，正是現場記錄表 C 區要求做的事

- 要求 ID：U28（跨帳號 viewer，矩陣「五個硬邊界」第 4 條）
- 檔案：`2026-09-20-現場與外部驗收行動包.md:22` vs `2026-09-20-現場驗收記錄表.md:33`
- 實際問題：行動包寫「非發布帳號**不要嘗試**取得私人稿」。記錄表 C 區第 3 列寫「學員帳號｜用非發布帳號開 Artifact 連結｜Artifact 維持 private 時應明確記『不可見』」。兩份文件對同一個動作給相反指令。
- 為何會讓人誤以為完成：跨帳號 viewer 是矩陣列為 OPEN 的五個硬邊界之一（`2026-09-18-U01-U70逐項對照.md:89`）。照行動包做，這個邊界**永遠不可能取得證據**，會一路 OPEN 到課程結束，而且看起來像「外部門檻無法解決」，其實是我們自己的文件擋住的。
- 具體修法：行動包 `:22` 改為「非發布帳號**只驗證是否可見**（預期為不可見），不得把私人稿內容轉傳或截圖外流」，與記錄表 C 區措辭對齊。這一條今天就能關——它不需要 9/20 現場，任何時候拿第二個帳號點一次連結就有證據。

### SF-6 ⚠ 研究裁決段自己把技嘉算錯 1.5 個百分點，而且跨過了門檻線

- 要求 ID：U23／U24／U25／U61
- 檔案：`proof-extension/original-candidate-bridge-20260918.md:30`
- 實際問題：裁決段寫「技嘉是外部年度橋接的 **+41–42%** 情境」。同一份文件 `:9` 自己算的是「外部 487／490 元線索相對空間為 **+39.14%／+40.00%**」。我獨立重算：487/350−1 = **39.14%**、490/350−1 = **40.00%**。要得到 +41～42%，價格基準得是 **345.07～347.52 元**，不是文件統一宣告的 9/16 收盤 350.00。
- 根因型態：這是「券商目標價的上檔 % 綁在它自己的價格基準」那一類——外部目標價換成我們的凍結價重算時，每一步算術都對，但結論被放大。
- 為何會讓人誤以為完成：`+41–42%` 讓技嘉看起來**無條件跨過 40%**；真實情況是兩條外部線索一條在門檻下（39.14%）、一條剛好壓線（40.00%）。裁決段是別人會直接引用的段落。
- 未擴散（好消息）：`command grep -rn "41–42"` 全樹只命中這一行。課堂主稿 `.sections[2]` 對應段落寫的是正確的「技嘉外部線索只剩 +39.14–40.00%」，學員端沒被汙染。
- 為何 gate 抓不到：`check-research-support-claims.mjs` 325 checks／0 failures 只證明「已建模型的檔案、契約與表格算術相符」；散文裁決段的百分比不在它的斷言集合裡。
- 具體修法：`:30` 改成「技嘉是外部年度橋接的 **+39.14–40.00%** 情境（487／490 元對 9/16 收盤 350 元）」。同 commit 加一條 gate：把該檔所有 `+NN.NN%` 型 token 抽出來，對照同檔表格內 `(目標價/基準價−1)` 重算，容差 0.01pp。**注意用 matchAll 逐一驗，不要用貪婪 regex 只驗第一組。**

### SF-7 ⚠ 籃子 JSON 把「回推的隱含倍數」寫成「正推的選定倍數」

- 要求 ID：U22（教三把尺）／U24
- 檔案：`proof-extension/conditional-candidate-basket-20260918.json` → `candidates[code=2376].condition`
- 實際問題：欄位寫「外部 FY2026／FY2027 EPS 拆成條件窗口 31.21 × **15.70 倍**」。但 15.70 = 490 ÷ 31.21——它是從外部目標價**回推**出來的，不是本輪選定的倍數。因此 `space_pct: 40` 完全由「外部 490」與「我們的 350」決定，模型沒有貢獻任何獨立資訊。
- 對比：散文端 `課堂主稿.json` → `.extensions[26].html` **有**正確揭露：「隱含15.70倍（非本輪選定倍數）」。但 gate 讀的是 JSON，JSON 沒有這個限定。
- 為何會讓人誤以為完成：`condition` 欄讀起來像一個 EPS×倍數的前瞻模型，和緯創的「17.9406 × 15 倍」句型完全一樣——但緯創的 15 倍有美銀同窗原報當外部參照（`proof-extension/README.md` 明載目標 265 元），技嘉的 15.70 沒有任何來源說過。
- 具體修法：在 2376 列加 `"derivation": "back_solved_from_external_target"`，`condition` 改寫成「外部目標 490 元 ÷ 條件窗口 EPS 31.21 ＝ 隱含 15.70 倍（回推，非本輪選定倍數）」，並在 `check-candidate-board.mjs` 加斷言：`tier === 'external_bridge'` 的列必須有 `derivation` 欄。

### SF-8 ⚠ 「符合講座門檻」這個標題涵蓋了一檔低於門檻的成員

- 要求 ID：U24（現股本身 40–50%）
- 檔案：`課堂主稿.json` → `.extensions[26].html`（「**符合講座門檻**的條件候選籃子：五檔、五種必須成立的事」）
- 實際問題：華邦電列在這五檔內，`space_label` 是 `39.30–40.41%`，**主 `space_pct` 欄是 39.3**（低於 40 門檻）。它只有取區間上緣才「符合」。
- 為何會讓人誤以為完成：同一張表的標題宣告「符合門檻」，讀者不會逐列回頭比 39.30 < 40。這正是「四捨五入湊數」的軟性版本——不是算術造假，是**集合標籤蓋過了成員屬性**。
- 具體修法：標題改為「**對照講座門檻**的條件候選籃子」，並在華邦那一格加一個明示 token：`低緣 39.30% 未達 40% 門檻，僅上緣 40.41% 觸線`。同時加 gate：籃子內任一列 `space_pct < 40` 時，該列的 `space_label` 必須含「未達」字樣。

### SF-9 ⚠ 對外事實 gate 沒有釘住票價與名額

- 要求 ID：U02／U08（所有對外資料一致）
- 檔案：`current-materials-manifest.json:43-55`（`outreach_facts_gate.facts`，11 條）
- 實際問題：11 條事實涵蓋場地、時間、時長、地圖，**沒有 `NT$ 500`、沒有 `35 人`**。我實查 14 份對外物料：價格以兩種寫法存在（`NT$ 500` 於 `新手投資講座-招生簡章-PDF版.html`、`9月20日新手投資講座-報名表設計.md:26`；`NT$500` 於 `Lily轉傳文案.md`、`新手投資講座-對外招生版.html`、`LINE講座海報-直式.html`、`edm/…-1080x1920.html`）。目前數字是一致的，但**沒有任何東西在守它**。
- 為何重要：`2026-09-20-現場驗收記錄表.md:13` 要講師現場對帳「報名／實到／實收費用（上限35人、NT$500）」。對帳的 expected 值目前只活在人的記憶裡，不在任何受檢查的宣告裡。
- 具體修法：把價格與名額加進 `outreach_facts_gate.facts`，但**比對前先 normalize**（`NT\$\s*500` → `NT$500`；全形／半形空白折平），不要列舉兩種寫法——列舉等於對未知第三種寫法預設放行。

### SF-10 ⚠ 行動包與現場記錄表只活在一台 Mac 的 markdown 裡

- 要求 ID：U37（現場可執行性）
- 實際問題：我掃過 8 份已出貨資產（`分享教材/*.html`、`一支筆市場遊戲-投影版.html`、`奎叔完整備課-2026-09-15.html`），**對行動包與記錄表的引用數全部是 0**。整個 `docs/self-media/` 被 `.gitignore:81` 排除，所以這兩份檔沒有進版控、沒有上 VM、沒有進 Artifact。
- 為何會讓人誤以為完成：矩陣與入口都連到它們，看起來「有」。但明天在駁二，行動包第 2 步要接投影、第 3 步要**拔網路**——而檢查清單本身就在那台正在被測的筆電上，且沒有列印版。
- 具體修法（今天）：
  1. 用既有的 `render-materials.mjs` / `shot.mjs` 把兩份 markdown 轉成一份 A4 列印版 HTML（記錄表的空欄要留成可手寫的框線）。
  2. 印一份紙本，另存 PDF 附進 `講師備援-2026-09-18.pdf` 的同一個備援目錄。
  3. 在 `current-materials-manifest.json` 加 `field_pack_printable` 指標與 sha256，並在 `check-current-course-sync.mjs` 斷言該檔存在且 hash 相符。
  - 這一條直接解掉「斷網時檢查清單也斷掉」的循環依賴。

---

## EXTERNAL_ONLY（今天做不掉，任何文字都不能改變）

### E-1 U23／U24／U25 — 同窗口核心不足三檔

嚴格分層（`conditional-candidate-basket-20260918.json` 逐列讀出，未四捨五入）：

| 檔 | 分層 | 空間 | 為何不是核心 | 假設拿掉後剩多少 |
|---|---|---:|---|---:|
| 緯創 3231 | **same-window core** | +47.05% | — 唯一無條件跨線 | — |
| 華邦電 2344 | same-window model + CB 敏感度 | 39.30–40.41% | **低緣低於 40% 門檻**；新國內 CB 轉換條款未定，分母會變 | 未計 CB 為 +42.84%，但那是還沒承認稀釋 |
| 世芯-KY 3661 | conditional（倍數敏感） | +43.02% | 25 倍是**研究定價**，不是外部同窗原報 | 20 倍 → **+14.4%**（擺盪 28.6pp） |
| 技嘉 2376 | **external bridge** | +40.00% | JSON 自己標 `not_core_2_3_month_gate`；490÷350 恰好壓線；另一條線索 487 只有 +39.14% | 見 SF-6 |
| 勤誠 8210 | conditional（獲利敏感） | +41.13% | 需 2026H2 EPS ＝ H1 的 1.5 倍 | 1.0× → **+17.65%**（擺盪 23.5pp） |

**誠實計數：same-window core = 1；conditional = 3；external bridge = 1。** 使用者要的是 3–5 檔**現股本身**有 40–50% 空間。缺口是 **2–4 檔**，只能靠新的同窗口模型或新的市場資料補，不能靠把條件席改稱核心。

注意兩檔的擺盪幅度（28.6pp、23.5pp）都**大於**它們跨線所需的距離——意思是結論由假設支配，不由已發生的獲利支配。這一點課堂主稿 `.extensions[26].html` 有誠實寫出（「25 倍是研究定價」「1.0 倍只有 +17.65%」），不需要改，只需要講師照唸。

### E-2 U37 真人四桌（35 人）
只能由 `2026-09-20-現場驗收記錄表.md` D 區三輪的真實秒數與成交記錄證明。`.tmp/course-game-rehearsal-20260918.json` 是腳本彩排，`rehearse-pen-market-game.mjs` 在 run-all 裡 PASS，兩者都只證明腳本自洽。**可驗證證據型態**：每輪「實際開始／結束」時刻 + 四桌表態勾選 + 一句互嗆的逐字記錄 + 實際籌碼變化（且不等於示範值 4→6→8→4）。

### E-3 U37 駁二 D 教室投影
本機 Chromium 1280×720／多視窗 PASS（`check-deck-fits.mjs`、`verify-pen-market-projection.cjs`）**不是**投影機證據。**可驗證證據型態**：站在最後一排拍的照片，五個元素各一張（AI 流程圖、三主線與四因子、緯創六格、吸派籌折線、最後一頁網址），照片裡的字要在照片上可讀——不是「瀏覽器沒有 overflow」。本機模擬不可代替（亮度、色偏、投影機色域是硬體屬性）。

### E-4 U37 iPhone Safari 真機
`2026-09-18-live-mobile-回讀.md` 是 Chrome 390×844 模擬，六條路由 HTTP 200。**模擬不是真機**：Safari 的 viewport 單位、`-webkit` 前綴、字體 fallback 都與 Chrome 不同。**可驗證證據型態**：一支實體 iPhone，六個頁面各一張含網址列的截圖。

### E-5 U28 跨帳號 viewer
Artifact 目前是 private owner-only。見 SF-5——**這一條其實不必等 9/20**，它被我們自己的行動包措辭擋住了。改掉措辭後，今天用第二個帳號點一次連結、記下「不可見」或「可見」，就是完整證據。修完 SF-5 後這條應從 EXTERNAL_ONLY 移出。

### E-6 U49／U61 三主線相對報酬
九月底到十二月的價格結果，只能由新的市場資料重算。**不得用任何敘事代替。** 課堂上正確的定位是「研究優先序」而不是「已勝出」——`課堂主稿.json` `.qa[1].a` 已經這樣寫（「不是保證三條一定勝出」），保持原樣。

---

## 主稿／課堂／課後／Podcast 的過度宣稱掃描（逐句看上下文，不只搜關鍵字）

我把 `課堂主稿.json` 攤平成 771 個 string leaf，逐句跑「保證／一定會／必定／勝出／篤定」類 predicate，命中 35 句。**逐句讀完上下文後，35 句裡 33 句是否定式的自我約束**（「不是保證」「不能保證」「不是報酬保證」），2 句需要注意：

1. `.sections[2].slide[0].html`：「同一價格日與獲利窗算完，**買價勝出的是**整櫃伺服器、高速交換器、散熱。」——單看這句是完成式斷言。但同一張投影第三段緊接著寫「條件價格差，**不是**兩三個月報酬或到價機率；沒建模標待補，不等於輸家」。判定：**可接受**，因為限定詞和斷言在同一張投影、學員同時看得到。不需要改。
2. `.sections[2].slide[0]` 列「緯創+47.05%、智邦+39.39%、奇鋐+28.24%」，`.slide[1]` 列另一組五檔百分比。兩張相鄰投影、兩套數字、兩把不同的尺。`9月20日-奎叔備課新版入口.md:49` 有揭露（「台上優先講的緯創／智邦／奇鋐是研究順位，和 40–50% 候選籃子是兩把不同的尺」），但**這句揭露在入口 markdown，不在投影上**。建議在 slide[1] 開頭加一句「這張和上一張是兩把尺：上一張是研究順位，這張是價格空間門檻」。列為 SF-8 的附帶修法，成本一句話。

**結論：主稿沒有把 40–50% 或三主線寫成已勝出／已保證。** `.extensions[29].html` 甚至逐題演練了「被問『怎麼保證 40–50%』：**不能保證**」。Codex 擔心的這一項，現況是好的。

---

## 最小補救順序（12 步，Codex 可直接執行；每步都不需要新市場資料）

> 排序原則：先關**會在 9/20 現場害人的**，再關**會讓正確操作被 gate 懲罰的**，最後才是文字與覆蓋度。

1. 修 `2026-09-18-最終清單複核.md:57`：current = `80fbe7a0…3ab3b`、rollback = `ae4d4108…d845e`，刪掉不存在的 `af7ee330…`。（SF-1）
2. 修同檔 `:62`：Artifact 來源改 `0eed402a…658b203b`／2,149,438 bytes。（SF-2）
3. 在 `check-current-course-sync.mjs` 把 release-id 與 byte/SHA 的掃描窗擴到 `audit` 與 `matrix` 的 current slice，值一律取自 `current-materials-manifest.json`，不新增硬寫字串。跑一次 mutation：把 `:57` 改回錯的 id，確認 gate 由綠變紅再改回。（SF-1／SF-2 的牙）
4. 修 `2026-09-20-現場與外部驗收行動包.md:22`，把「非發布帳號不要嘗試」改成「非發布帳號只驗證是否可見、不得轉傳內容」，與記錄表 C 區對齊。（SF-5）
5. **立刻執行**跨帳號 viewer 驗證（不必等 9/20）：第二個帳號開長短兩個 Artifact URL，各截一張含網址列的圖，寫進記錄表 C 區第 3 列。這一條今天就能從 OPEN 變 CLOSED。（E-5）
6. 改 `check-owner-requirements.mjs`：讓它讀 `2026-09-20-現場驗收記錄表.md`，用 SF-4 列的 predicate 推導 U37／U67；`Result:` 與 exit code 由運算得出，拿掉硬寫的 `NO-GO`。（SF-4）
7. 統一 partial 清單真相來源：`check-user-requirements-consistency.mjs:45` 的字串不再硬寫，改讀第 6 步匯出的狀態表；**保留宣告值，不要自動重算**。（SF-3-B）
8. 更新 `2026-09-20-現場與外部驗收行動包.md:30`（第 12 步），寫清楚收口要同時改哪幾處、以及「改完必須 `run-all` 仍為 28/28」這個自檢。（SF-3-A）
9. 修 `original-candidate-bridge-20260918.md:30`：`+41–42%` → `+39.14–40.00%（487／490 對 9/16 收盤 350）`。同 commit 加百分比重算 gate，用 `matchAll` 逐組驗，容差 0.01pp。跑 mutation：把 40.00 改成 41.00，確認變紅。（SF-6）
10. 修 `conditional-candidate-basket-20260918.json` 的 2376 列：加 `derivation: "back_solved_from_external_target"`，改寫 `condition` 的推導方向；`check-candidate-board.mjs` 加「`external_bridge` 必須有 `derivation`」斷言。（SF-7）
11. 修 `.extensions[26].html` 標題「符合」→「對照」，華邦格加「低緣 39.30% 未達門檻」；`.sections[2].slide[1]` 開頭加「兩把尺」一句。加 gate：`space_pct < 40` 的列其 `space_label` 必須含「未達」。（SF-8／過度宣稱 #2）
12. 產出可列印現場包：`render-materials.mjs` 輸出行動包＋記錄表的 A4 列印版，印一份紙本，PDF 併進備援，manifest 加 `field_pack_printable` + sha256，`check-current-course-sync.mjs` 斷言存在。同時把 `NT$500`／`35 人` normalize 後加進 `outreach_facts_gate.facts`。（SF-10／SF-9）

---

## 我沒有做的事（誠實邊界）

- **沒有連線驗證 VM**：本報告的 VM 結論全部來自 `receipts/course-hub-20260919-r27/live-http-r27-reread.json`（methodology tag: **static-diff / receipt-read**，不是 live-ssh）。我沒有自己打過那六條 HTTPS。SF-1 的 release-id 矛盾是**文件之間**的矛盾，我確認了四對一的多數，但**沒有**去 VM 上讀 symlink 實際指向誰——那一步需要 live 證據才能定案。建議 Codex 在執行第 1 步前先 ssh 確認 `current` symlink 實指。
- **沒有開任何瀏覽器**：投影、手機、跨帳號都沒動。E-2～E-5 的分類是根據證據型態推導，不是我測過。
- **沒有驗證任何市場數字的外部真實性**：我只重算了文件內部的算術（目標價÷EPS、空間%），沒有去對 TWSE／FinMind 的原始收盤價，也沒有查證 487／490／1,450 這些外部目標價是否真的存在、以及它們各自的價格基準日。**SF-6 修完之後，還有一個更深的問題沒關**：技嘉的 490 是哪一天、以什麼價格基準發布的？如果它的基準日不是 9/16，那麼把它換算成「對 350 元的 +40.00%」這個動作本身就不合法——這需要拿到原報才能判，是另一個 EXTERNAL_ONLY。
- **`docs/self-media/` 全樹被 `.gitignore:81` 排除**，所以上述所有檔案都只活在本機工作樹，沒有 git 版控保護。這本身不是本次要修的，但值得知道：任何「已修正」在這裡都沒有 diff 收據可回溯。
