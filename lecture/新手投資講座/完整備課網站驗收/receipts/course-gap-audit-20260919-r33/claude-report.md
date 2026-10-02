# Claude R33：9/20 課程 U01–U70 開放邊界反駁審查（只讀）

執行：2026-09-19(Sat) 06:42–07:05 +0800 · 模型 claude-fable-5-1 · 工作樹直讀，不信任既有摘要 · 未改任何課程成品／manifest／收據，只新增本檔。

課程目錄縮寫：`L/` ＝ `docs/self-media/lecture/新手投資講座/`；`L/驗收/` ＝ `L/完整備課網站驗收/`；`Q/` ＝ `docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/`。

## 0. 結論先講

1. **VM R32 六頁我自己重抓過，hash 與 manifest、本機逐 byte 一致**（六條 HTTPS 全 200；見 §2）。Codex「R32 六頁收據可信」在 hash 層成立；`release_id`／`rollback_id` 只能由 JSON 自述，HTTP 看不到，我沒有 SSH，無法獨立驗。
2. **但「文件已收口」不成立。** 講師明天手上要照做的三份東西——現場驗收記錄表 §0、行動包 §先讀、行動包列印版——以及 Podcast 交接檔，**現在仍寫「R20 尚未發布到 VM、線上是 R19、本輪沒有 VM SSH」**。這不是歷史段，是「開場前先確認」段。30/30、35/35 全綠是因為 gate 只查「發布漂移」這四個字存不存在，不查它說的內容對不對。
3. **owner gate 是 fail-open。** 我在沙箱把現場表 A/B/C/D 欄位全部填「未測」「看不到」「不是」，`check-owner-requirements.mjs --report-only` 就把 U37、U67 從 OPEN 翻成 CLOSED（§4 F11 有重現步驟）。也就是「現場驗收表能讓 35 人四桌留下可回讀紀錄」這件事，表格本身可以，但守著它的 gate 守不住。
4. **手機模擬收據是舊 bytes。** `2026-09-18-live-mobile-回讀.md` 量的是 09-18 那一版 VM（after-class `a0ad1f26…`、classroom `dff81202…`）；R32 現在六頁裡有五頁 hash 已不同。「手機尺寸模擬已完成」這句在 R32 上沒有證據。
5. 研究門檻（U23–U25）、主線 vs 候選的區分、遊戲缺真人證據：**同意 Codex**，且我逐一讀了 basket JSON、after-class 課後包文字、classroom 投影文字、教案、彩排收據來確認（§3）。補一個 Codex 沒講的細節：`課堂主稿.json` 的 `candidateAuthority` 把華邦的主值寫成 42.84%（未計 CB），basket JSON 的主值是 39.30%；成品兩個數字都印了，所以學員不會被誤導，但「單一權威」實際上是兩個。
6. **所有 R20／R32 狀態在 jcv-self-media 私人 repo 都還沒 commit**：manifest、現場表、行動包、`receipts/` 全部 untracked（`git ls-files` 回空），工作樹 361 個 `??`、167 個 `M`。權威只活在這台機器的工作樹。

## 1. 我實際查了什麼（不是引用）

| 動作 | 結果 |
|---|---|
| `curl` 六條 HTTPS 路由 → `shasum -a 256` | 六頁 200；hash＝manifest `vm_route_sha256`＝本機 `canonical_sha256`＝R32 receipt（`2bccf75e…／53d34432…／ffe43b0e…／9e80d5a3…／ed249ca9…／5fd26976…`） |
| 本機 8 個 canonical asset 重算 SHA | 全部等於 manifest `canonical_sha256`；speaker_notes `5b9163b2…`／2,198,101 bytes |
| `課堂主稿.json` 直接數 | sections 9、extensions **32（public 29／private 3）**、qa 11 |
| U01–U70 矩陣 regex 數 `部分完成` 列 | **10** 列（U23,24,25,27,28,37,41,49,61,67） |
| 跑 `check-doc-counts` / `check-current-course-sync` / `check-user-requirements-consistency` / `check-final-checklist` / `check-cross-doc-facts` / `check-owner-requirements --report-only` | 前五支全 PASS；owner gate NO-GO（U04/U28 OPEN、U23-25 PARTIAL、U37 OPEN、U49/U61 PARTIAL、U63 CLOSED、U67 OPEN） |
| R31 native-receipt / lane-verify 對讀 | V49＝`1789767768-3c4b`，四路 dewrapped SHA `c382ecbe…`／2,149,698 ＝ **發布當時**來源；`.tmp/` 副本與 `receipts/` 封存 byte 相同 |
| R29 native-receipt | R29 發布的是 **Version 48**（`1789765341-fa65`），來源 `0eed402a…`；不是 V49 |
| R32 receipt 封存 vs `.tmp/` | JSON 相同；但 `receipts/course-hub-20260919-r32/` **只有 JSON，沒有 live-*.html body**（r27/r31 都有） |
| `.tmp/course-hub-20260918-r20/manifest.sha256` | 09-18 那版 VM 的六頁 hash；與 R32 比只有 arrival 相同 |
| 沙箱 mutation（§4 F11） | 填「未測」→ U37/U67 CLOSED |
| `claude --version` | 2.1.277（U31 陳述屬實） |
| R29 session log 第 3 行 | `Opus 5 with high effort · Claude Max`（U48 的 model 證據來源） |
| 原生 Artifact 工具 | 本 session 只有 `mcp__claude_ai_Claude_Docs__read`，沒有 Artifact read/publish；V49 是否仍是最新版**我無法驗** |

## 2. 版本／收據互相一致性（R32 release id、rollback id、六頁 hash、Artifact）

| 項目 | manifest | R32 receipt JSON | 驗收紀錄 | 最終清單複核 | 我的獨立驗證 |
|---|---|---|---|---|---|
| release_id `55f9738f…` | `public_release_id` ✔ | ✔ | :56 ✔ | :68 ✔ | **不可由 HTTP 驗**；無 SSH readlink 收據 |
| rollback_id `9e615b9f…` | ✔ | ✔ | :56 ✔ | :68 ✔ | ＝R31 receipt 的 release_id ✔（鏈接一致） |
| 六頁 hash | ✔ | ✔ | :50 ✔ | — | **curl 重抓一致 ✔** |
| Artifact V49 id `1789767768-3c4b` | ✔ | — | :62 ✔ | :13 ✔ | R31 receipt ✔；**live 是否仍 V49 未驗** |
| V49 內容＝R19 `c382ecbe…` | `published_source_sha256` ✔ | — | :63 ✔ | :74 ✔ | R31 lanes 檔 SHA ✔ |
| R32 收據連結 | `receipts/course-hub-20260919-r32/…` ✔ | — | :57-58 ✔ | **:69 href 指到 r31** ✘ | 見 F05 |

## 3. 逐點反駁 Codex 初步判斷

### 3.1 「文件與公開 VM 內容大致已收口」→ **反駁（部分）**
VM 內容：同意，hash 我重抓一致。文件：**不同意**。下列四處是「現況段」不是歷史段，全部說 VM 還是 R19：
- `L/驗收/2026-09-20-現場驗收記錄表.md:7`「這些內容**尚未發布**到 VM 與 Claude Artifact——線上還是 R19 bytes。本輪沒有 VM SSH」；`:12`「線上 classroom.html **第 4 頁少了七格因果鏈**」；`:13`「線上 after-class.html …**沒有**七條線同層比較表」。
- `L/驗收/2026-09-20-現場與外部驗收行動包.md:9` 同句；`:12`「下表的線上網址仍然可用，內容是 R19；四頁線上等於本機」（實際六頁都等於本機）。
- `L/驗收/2026-09-20-現場與外部驗收行動包-列印版.html`（去標籤後第 4、6、7 行）同句，且「不要對學員說線上有七條線比較表——目前沒有」。此檔**沒有 generator**（只有 `check-current-course-sync.mjs` 讀它），是手寫檔。
- `docs/self-media/podcast/course-transfer-current.md:70,72,74`「已於 2026-09-18 同步 R19（R31 VM release）」「這些內容尚未發布到 VM 與 Artifact」「線上＝R19」；`docs/self-media/podcast/wednesday-artifact.md:7,9`「候選比較價已於 R31（內容 R19）更新」「已於 2026-09-18 同步 R19 R31 公開教材（內容 R19）」。
為什麼 gate 沒抓：`check-current-course-sync.mjs:115` 只斷言 `fieldRecord.includes('發布漂移') && fieldAction.includes('發布漂移')`——關鍵字存在即過；`:82` 的 `staleArtifactLabel` 只抓 `Version N≠49` 與 `R21–R24`，「線上是 R19」不在偵測面。`check-cross-doc-facts.mjs:28` 對 podcast 只查有 `2026-09-18` 這個日期。

### 3.2 「五檔只有緯創同窗核心；其餘是條件席」→ **同意，查過原件**
- `Q/proof-extension/conditional-candidate-basket-20260918.json`：tier 分別為 `core_base`（3231）、`conditional_base`（2344，主值 39.30／pre_cb 42.84）、`multiple_sensitive`（3661，20 倍只剩 +14.4%）、`external_bridge`（2376，`derivation: back_solved_from_external_target`）、`conditional_sensitivity`（8210，H2=1.5×H1）；`strict_boundary` 明寫不得寫成五檔同等核心。
- `Q/proof-extension/README.md` 表：智邦 +39.39%、奇鋐 +28.24%、AES +35.64%、聯茂 +25.30%、光聖 +17.08%、台燿 −3.02%、中砂 −27.39%；同窗跨 40% 確實只有緯創。
- `Q/selection-comparison.json` 是 **9/15** 價（緯創 182.5、華邦 159.5、gap 47.46／51.35%），與教材 9/16 口徑不同；教材沒有引用它當現況（after-class 印的是 9/16 值），不算錯，但要知道它不是現行比較表。
- 補一點：`L/課堂主稿.json` `candidateAuthority[1]`（華邦）`pct: 42.84, conditionPrice: 241.41`，note 才寫 39.30–40.41；basket JSON 主值是 39.3。成品（after-class 第 74 段、classroom 第 26 句）都把兩個數印出且標「低緣未達 40%」，學員看到的是對的；但「結構化權威」有兩份、主值不同，`check-valuation-units` 第十二條驗的是主稿那份。

### 3.3 「三主線是因果順序，不等於已證明勝出」→ **同意，成品有分開寫**
- classroom（去標籤第 19 句）：「散熱、記憶體、CCL 是三條因果主軸，負責解釋 AI 需求；同一價格日與獲利窗算完，買價勝出的是整櫃伺服器、高速交換器、散熱」；第 26–29 句：「一核心、四條件席」「40–50% 是模型條件，不是報酬保證」。
- after-class 第 62 段「不把它們說成五檔同等強度或報酬保證」；第 67 段三層表（已建跨 40%／已建未跨／外部待橋接）；第 74 段「兩把尺」句與「核心只有緯創」口訣。
- 主稿 `handoff`：「帶去分桌的是緯創、智邦、奇鋐三條交貨／規格升級路徑」——這是研究順位，不是報酬；classroom 第 56 句「買價勝出的三條另看緯創、智邦、奇鋐」用了「勝出」二字，而智邦 39.39%、奇鋐 28.24% 都沒跨 40%。後面有課後包澄清，列 LOW。

### 3.4 「30/30、35/35、17/17 只證明生成／算術／字串／回讀」→ **同意，而且要再往下講一層**
靜態 gate 不只「不能關閉真人」，它們**現在連文字是否說謊都看不到**（3.1），而 owner gate 本身可以被「未測」二字關閉（F11）。所以「表格存在」和「表格能留下可回讀紀錄」之間，還差一個會讀值的 gate。

## 4. Finding 表

狀態欄：`需改檔`＝本機檔案要改；`需外部動作`＝要原生工具／VM／現場／新市場資料；`邊界`＝本輪我也驗不到。

| ID | U | 目前文件聲明 | 證據足夠？ | 處置 | file:line |
|---|---|---|---|---|---|
| F01 | U37/U68/U57 | 現場驗收表 §0：R20「尚未發布到 VM」「線上還是 R19」「本輪沒有 VM SSH」；線上 classroom 第 4 頁缺七格因果鏈、after-class 缺兩張表 | **否**——VM R32 已承載 R20（curl 驗） | 需改檔 | `L/驗收/2026-09-20-現場驗收記錄表.md:7,12,13` |
| F02 | U37/U68 | 行動包 §先讀 同上；「四頁線上等於本機」 | 否（六頁都等於本機） | 需改檔 | `L/驗收/2026-09-20-現場與外部驗收行動包.md:9,12` |
| F03 | U37 | 行動包列印版同上，且「不要對學員說線上有七條線比較表——目前沒有」 | 否 | 需改檔（手寫檔，無 generator） | `L/驗收/2026-09-20-現場與外部驗收行動包-列印版.html`（去標籤 4–7 行） |
| F04 | U46 | Podcast 交接：「已同步 R19（R31 VM）」「尚未發布到 VM 與 Artifact」「線上＝R19」；wednesday：「R31（內容 R19）」為現況 | 否 | 需改檔 | `docs/self-media/podcast/course-transfer-current.md:70,72,74`；`docs/self-media/podcast/wednesday-artifact.md:7,9` |
| F05 | U68 | 最終清單複核「六頁 HTTPS 逐 byte 回讀收據：course-hub-20260919-r32/…」 | 否——href 實際指到 `receipts/course-hub-20260919-r31/live-http-r31-reread.json`（release_id `9e615b…`＝R31） | 需改檔 | `L/驗收/2026-09-18-最終清單複核.md:69` |
| F06 | U64/U44 | 最終清單複核「主稿 30 張 extensions（公開 27、私人 3）」「主稿30卡（公開27卡）」 | 否——主稿實際 32／29／3 | 需改檔＋gate：`check-doc-counts.mjs:82-99` 的 PHRASES/NOUNS 沒有「extensions」「卡」單字，這種寫法直接漏掉 | `L/驗收/2026-09-18-最終清單複核.md:5,60,87` |
| F07 | U57/U68 | 驗收紀錄現況段：「公開教材為R19」；「目前 R19／R31／V49」；「61 條已落地、9 條部分完成」 | 否——矩陣實數 60／10（regex 數過）；VM 是 R32/R20 | 需改檔 | `L/完整備課原生網站-驗收紀錄.md:51,70,74` |
| F08 | U04/U28/U48 | 驗收紀錄「R29／Version 49 目前收據」「R29 …更新至 Version 49」「四路 body 均逐 byte 等於本機私人來源」「R29 …負向 mutation proof 封存於 r29/」 | 否——R29 receipt `publish.new_version_label: Version 48`；V49 是 R31；「等於本機私人來源」現在為假（本機 `5b9163b2…`≠V49 `c382ecbe…`），只有 :65 那句有寫「發布當時」；r29 目錄 `grep -rli mutation` 為空 | 需改檔 | `L/完整備課原生網站-驗收紀錄.md:80,82,87` |
| F09 | U28 | manifest `publish_drift.republish_requires`：「VM 需要 SSH … 兩者都不在純本機能力範圍內」；`detected_at: 2026-09-18` | 結構正確（`public_routes: []`），文字過期 | 需改檔（用 `refresh-current-manifest.mjs --write` 重算，本輪依 brief 不動） | `L/current-materials-manifest.json:173,174,183` |
| F10 | U37/U68 | 「VM HTTPS 六頁已以 390×844 Chrome 手機模擬回讀」「手機尺寸模擬已完成」 | **否**——收據日期 09-18，量的是 `a0ad1f26…`(after-class)／`dff81202…`(classroom) 那版；R32 六頁只有 arrival hash 未變。`check-current-course-sync.mjs:88` 只數六列 200，不綁 hash | 需外部動作（在 R32 bytes 重跑一次模擬）＋改檔 | `L/驗收/2026-09-18-live-mobile-回讀.md:3`；`L/驗收/2026-09-18-最終清單複核.md:24,62`；`L/驗收/2026-09-18-U01-U70逐項對照.md:91` |
| F11 | U37/U67 | 「現場表 A–E 的證據附上後才能改 CLOSED」；owner gate 「從證據翻綠」 | **否——gate fail-open**。`aRows.every(row=>row[2])`／`bRows.every(row=>row[1])`／`cRows.every(row=>row[2])` 只看非空；`marked=/☑|✓|✔|通過|已完成|是|OK/i` 讓「不是」「A☑ B□ C□ D□」都算通過。沙箱重現：複製 gate＋三份 md＋manifest＋講稿到 `.tmp/r33-owner-gate-sandbox/`（symlink `.tmp/course-artifact-sync-20260919-r31` 與 `stock-reports`），A 欄填「未測」×4、B 欄「看不到」×5、C 欄「未測」×4、D 三列填「未測／不是／A☑」→ `--report-only` 印 `U37 [CLOSED]`、`U67 [CLOSED]`。基準線（未改）為 OPEN/OPEN。沙箱已刪 | 需改檔（gate） | `L/check-owner-requirements.mjs:92-103` |
| F12 | U68 | 「收據已封存於 receipts/」 | 部分——三支 gate 讀的是 `.tmp/` 副本：`check-user-requirements-consistency.mjs:25-26`、`check-final-checklist.mjs:18,28,90`、`check-owner-requirements.mjs:25`；`.tmp/` 在 `.gitignore:27` 且會被清；`receipts/course-hub-20260919-r32/` 只有 JSON、沒有 `live-*.html`（r27/r31 有），raw body 只在 `.tmp/course-hub-20260919-r32/` | 需改檔（gate 改讀封存路徑；補 r32 body 封存） | 同左 |
| F13 | U54/U62 | 「已按授權完成檔案、建置、發布與回讀」 | 檔案存在，但 jcv-self-media 私人 repo **未 commit**：manifest／現場表／行動包／`receipts/` `git ls-files` 回空；`361 ??`／`167 M`；`feat/ep50-editorial-workflow` ahead 10 | 需外部動作（commit/push 是用戶授權層級） | `git -C docs/self-media status` |
| F14 | U42 | R32 `release_id`／`rollback_id` | JSON 自述；R32 目錄沒有 `vm-publish.log`／`readlink current` 副本（`.tmp/course-hub-20260918-r20/` 有 `vm-publish.log`，R32 沒有） | 邊界（需 SSH `readlink -f current`） | `L/驗收/receipts/course-hub-20260919-r32/` |
| F15 | U04/U28 | 「Version 49 仍是最新版」 | R31 receipt 證明 05:45 時是；此後是否被覆寫，本 session 無原生 Artifact 工具可讀 | 邊界（需原生 read 一次） | `L/current-materials-manifest.json:11-12` |
| F16 | U23–U25 | 五檔條件籃子；核心只緯創 | 是——basket JSON tier／after-class／classroom 三處一致 | 需外部動作（Q4 同窗資料） | `Q/proof-extension/conditional-candidate-basket-20260918.json` |
| F17 | U25/U22 | 「`candidateAuthority` 結構化權威」 | 主稿華邦主值 42.84（pre-CB），basket 主值 39.30；成品兩值都印 | LOW，需改檔（統一主值或註明兩份的關係） | `L/課堂主稿.json` `candidateAuthority[1]`；basket `candidates[1].space_pct` |
| F18 | U61/U49 | 投影「買價勝出的三條另看緯創、智邦、奇鋐」 | 「勝出」＝研究順位；後有澄清 | LOW，可不改 | classroom 去標籤第 56 句；`L/課堂主稿.json` handoff |
| F19 | U67 | 遊戲「真人四桌尚未實測」 | 是——教案 :5「真人計時彩排尚未執行」、:311；彩排收據 `humanRehearsal: false`、limits 明列 | 需外部動作（9/20 現場填印件 6） | `L/一支筆市場遊戲-15分鐘教案.md:5,311,379`；`.tmp/course-game-rehearsal-20260918.json` |
| F20 | U06/U12 | 「90 分鐘」與 95 分鐘牆鐘 | 是——矩陣 :20,:26 已寫清；列印版第 72 行同 | 不需改 | `L/驗收/2026-09-18-U01-U70逐項對照.md:20,26` |
| F21 | U31/U48 | CLI 2.1.277；session model `claude-opus-5` | 是——`claude --version`；R29 log 第 3 行 banner；r27 receipt `session_model.model_id` | 不需改 | `L/驗收/receipts/course-artifact-sync-20260919-r29/claude-session.log:3` |
| F22 | — | 索引 :55「本輪未發布，線上仍是第五輪內容」 | 在「## 歷史互審紀錄（發布前）」之下，gate 有 boundary | 不需改 | `L/9月20日資料使用索引.md:55` |

## 5. 「真正需要改檔」與「外部邊界」分開

### 5.1 需改檔（今天本機就能做，且不涉及市場資料）
1. F01/F02/F03/F04：把四份現況段改成「公開六頁已是 R32（內容 R20）；只剩 Claude Artifact V49 是 R19」。改完在 `check-current-course-sync.mjs:115` 把「關鍵字存在」改成「與 manifest `publish_drift.public_routes` 是否為空互相對應」——`public_routes` 空時，現況段不得含「尚未發布到 VM」「線上是 R19」；不空時必須含。
2. F05：href 改指 r32。
3. F06/F07/F08：改數字與版本句；`check-doc-counts.mjs` NOUNS 補「extensions」「卡」。
4. F11：owner gate 的 A/B/C predicate 改成「值 ∈ 明確通過集合」且 D 段 `marked` 改 `^(A☑ B☑ C☑ D☑)$` 型態；加一支 mutation：填「未測」必須仍 OPEN。
5. F12：三支 gate 改讀 `receipts/` 封存路徑（或 `.tmp` 缺時 fallback 到封存），並把 `.tmp/course-hub-20260919-r32/live-*.html` 複製進 `receipts/course-hub-20260919-r32/`。
6. F09：`refresh-current-manifest.mjs --write` 重算 `publish_drift` 文字。
7. F17：決定華邦主值以哪份為準（建議 basket 的 39.30，主稿 note 反過來寫 pre-CB）。

### 5.2 只能現場／原生工具／新資料完成
- Artifact 以同一 ID 發布 R20 並四路回讀（U04/U28）；本 session 沒有工具。
- V49 是否仍為最新（F15）——原生 read 一次。
- R32 `release_id` 的 SSH `readlink` 收據（F14）。
- 390×844 模擬在 R32 bytes 重跑（F10）——這是工具動作，不是現場；但今天沒做就不能寫「已完成」。
- 駁二 D 教室投影、iPhone Safari 真機、第二帳號 viewer、35 人四桌三輪（U37/U67）。
- 智邦／奇鋐／華邦 CB 條款／世芯倍數／勤誠 H2 的 Q4 資料（U23–U25、U49/U61）。
- jcv-self-media commit/push（F13）——授權層級。

## 6. 我反駁 Codex 的地方（具體例子）

1. **「文件大致已收口」**：`L/驗收/2026-09-20-現場驗收記錄表.md:7` 這一行是講師開場前要打勾的段落，它說線上還是 R19；同一時刻 `curl` 回來的 after-class 是 `ffe43b0e…`（R20）。收口的是 manifest 和入口，沒收口的是明天要用的那三張紙。
2. **「30/30 只能證明生成、算術、字串與回讀」還太客氣**：它連「字串在說謊」都看不到（F01–F08 全部綠燈通過），而 owner gate 會被「未測」關閉（F11）。所以現場驗收表「能不能讓 35 人四桌留下可回讀紀錄」——表格欄位可以，gate 不能。
3. **「R32 六頁收據可信」**：hash 層我獨立驗證同意；但收據目錄沒有 body 封存、gate 讀的是 `.tmp/`（F12），`release_id` 沒有 SSH 旁證（F14）。可信的是六個 hash，不是整份收據。
4. **手機模擬**：Codex 沒提；現行三份文件都寫「已完成」，實際是舊 bytes（F10）。

## 7. 未驗到的邊界（誠實列）
- 沒有 SSH，release id 未驗。
- 沒有 Artifact 原生工具，V49 live 狀態未驗。
- 沒跑 `run-all-checks.mjs`（第一步是 `build-course-materials.mjs` 會重建成品，brief 禁止改成品）；只跑了六支只讀 gate。
- 研究數字只核對「文件之間一致」與「basket JSON 與成品一致」，沒有重抓 9/16 收盤價。
