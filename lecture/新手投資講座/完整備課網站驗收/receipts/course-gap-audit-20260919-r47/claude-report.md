# R47 修正後完整清單反駁審查（Claude 原文）

日期：2026-09-19（六）15:10–15:40 CST
模型：claude-fable-5-1（Claude Code CLI；brief 指定 Opus 5 high 等級審查）
對象：brief 列的 12 份必讀＋`owner-prompts.md` U01–U70 原話＋六條出貨頁＋遊戲 deck＋`2026-09-20-*` 三份現場文件＋列印版行動包
性質：**有改本機文件**（只改驗收／現場文件與 gate，沒改主稿、沒改六條出貨頁、沒發布 VM、沒動 Artifact、沒 commit／push、沒抓任何市場數字）。改了什麼、還原點在哪，見 §4。

> **同時有人在改同一棵樹。** 15:27–15:30 之間主稿（325,358→325,406 bytes）、after-class、私人講稿被重建，VM 重新發布（release `5f3d11b0…`，rollback `1dd6f678…`），manifest／驗收紀錄同步刷新，owner gate 也被加了一列 U46（不是我加的；我加的那份重複列已刪）。本報告引用的 bytes／SHA 以 **15:30 之後的樹** 為準；R46 報告與本輪 15:15 前讀到的 `a80fff31…／2,212,543` 已被 `11067c99…／2,212,591` 取代。任何人拿本報告的數字去比對，先重跑 `refresh-current-manifest.mjs --check`。

---

## 0. 結論

1. **「70 列中 62 列已落地」這個統計本身可以站住，但它底下的現場文件在說謊。** 三份明天要拿在手上的文件（行動包、現場記錄表、列印版行動包）＋逐項落地檔的現況段落，都寫「Claude Artifact Version 55 已承載 R47／publish_drift 已清空」；manifest 寫的是 `published_content_release=R46`、`publish_drift=LOCAL_AHEAD_OF_PUBLISHED`。講師照行動包第 4 步去開 Artifact，拿到的是 R46（28 處圖說把 `<b>` 印成字面）。48 條 sync gate 全綠，因為它只驗「Version 55／1789795683-fc86 有沒有寫對」，從不驗「這份文件說 Artifact 是哪一輪內容」。→ 已修文件、已加 gate 牙（§4）。
2. **「run-all 41/41 PASS」在 15:1x 的樹上不可重現：6/41 紅**（step 7 shipped-materials、17 content-seams、18 final-checklist、38 owner-status-behavior、39 tracked-assets、40 wiring-mutation）。其中 38 的根因是 owner gate 缺 U46 列，在 `missing matrix partial IDs: U46` 就 exit 1，連 CLOSED 都印不出來。到 15:40（我＋並行的另一方各修一部分後）是 **39/41**；剩下 39／40 兩步只等 self-media repo `git add`（staged blob 過期＋r46 收據未 track），不是內容問題。
3. **9.2 倍／+820% 沒有殘留**在現行對外素材：三份 HTML 只有「投資規模曾達起點約 11 倍」；PDF 的 `grep` 命中是字型輪廓座標（`9.2213554`），source HTML sha 與 manifest 釘住、r47 render 文字為「約 11 倍」。可關。
4. **U24/U25 維持 OPEN，且我同意 R46 的判定：不是「差一點」。** 12 列 authority 基準欄只有緯創 +47.05% 跨線；華邦 39.30（CB 低緣）、智邦 39.39、技嘉 39.14 各距門檻 <1% 價格波動，但每條跨線路徑都是挑選假設。教材三面都寫了「不是報酬保證」，這一題在課堂上是誠實的。
5. **內容層沒有一項到 10/10**（§2），所以 U41 維持 OPEN 是對的。分數最低的是「三條主線因果」與「個股七檔」的**投影順序與密度**，不是研究本身。
6. **U37／U67／U46／U04-U28 維持 OPEN**，沒有任何新證據能關它們；我沒開真機、沒投影、沒跨帳號、沒重發 Artifact。

---

## 1. A 部分：逐點反駁 U01–U70 現行標籤

只列我能用檔案反駁、或需要收緊措辭的列；其餘 U01–U70 的「已落地」我逐列讀過落點檔，證據存在，不重複抄。

| # | 列 | 現行標籤 | 判定 | 嚴重度 | 證據（file:anchor） | 處置 |
|---|---|---|---|---|---|---|
| F01 | U04/U28（連帶 U37 現場文件） | 部分完成（標籤對） | **現場文件與標籤矛盾** | 高 | `2026-09-20-現場與外部驗收行動包.md` L9「Artifact Version 55 的私人講稿已承載 R47」、L11「`publish_drift` 已清空」、L14、L27、L35；`2026-09-20-現場驗收記錄表.md` L7、L9「Version 55 也是 R47」、L11、L15、L48；`完整問題清單逐項落地.md` L3「Version 55（…內容 R47）…publish drift 已清空」、L28、L70；`current-materials-manifest.json` `private_artifact.published_content_release="R46"`、`publish_drift.status="LOCAL_AHEAD_OF_PUBLISHED"` | **已修**五份文件；`check-current-course-sync.mjs` 新增兩條 check（見 §4），先在未修的樹上跑出 12 條 offender，修完綠，兩支 mutant 皆殺 |
| F02 | 列印版行動包 | （無列；U37 的落點物） | **停在 R35／Version 54，十二輪沒人動** | 高 | `2026-09-20-現場與外部驗收行動包-列印版.html`：「R35 的逐段執行表…Artifact Version 54 已承載 R35」；它沒有 builder（`grep -l 行動包-列印版 *.mjs` 只有 sync gate 讀它），sync gate 對它只驗 course-hub 連結、時間、NT$500、35人 | **已修**文字；sync gate 新增「列印版不得出現非現行 Version 標籤」 |
| F03 | U01–U70 矩陣 L3 | — | 同段自相矛盾 | 中 | 「VM 線上公開包與 Claude Artifact Version 55 仍是 R46；…**本機與 VM 公開包都是 R47**」 | **已修**（刪掉「VM 線上公開包與」） |
| F04 | 「41/41 PASS」（入口 L25、收口回報、最終清單複核 L6、驗收紀錄） | 已落地 | **15:1x 不可重現：6/41 紅** | 高 | `.tmp/r47-review/run-all-before.log`：`"ok": false` ×6；step 38 stderr「U49/U61 is not CLOSED before the probe」根因是 `check-owner-requirements.mjs` 在 `missing matrix partial IDs: U46` 就 `exit 1`；step 18「cannot parse current VM release from R47 HTTPS readback」＝當時 r47 收據無 `rollback_id`；step 7＝主稿改了「本輪全部沒有資料」句而 gate 沒跟；step 17＝入口沒有「發布漂移」四個字 | 15:40 重跑 **39/41**（`run-all-after.log`）；7／17／18 由並行方修（改主稿字句、加入口字樣、重發 VM 讓收據帶 rollback_id）；38 由並行方加 U46 列（我加的重複列已刪）；**39／40 仍紅：要在 `docs/self-media` repo `git add` 11 個已改檔＋2 個未 track 收據**，這是 Codex 整合時的動作 |
| F05 | U46 | 部分完成（標籤對） | owner gate 沒這一列 | 高 | `check-owner-requirements.mjs` 15:1x 版：`ids:` 只有九組，無 U46；`--report-only` 也 exit 1 | 已由並行方補列（`podcastConsumptionValid`）；現在 `- U46 [OPEN]` 正常印出，理由＝收據 sha `12f882…/12,199B` ≠ 現行 `90aabec…/13,575B`、`production_files_written=false` |
| F06 | U11／U10 | 已落地 | 對外頁有可見錯字 | 低 | `新手投資講座-講師介紹.html` L39「投資規模曾達起點約 11 倍，；這是本人敘述」（`，；`連打）；這是 `host/` 服務路由的本機來源，sha 被 `service-http-r47-reread.json` 綁住 | **未改**（改了會讓 sync gate「service routes…body_equal_local」紅，要連 VM host 路由一起重發）。patch：`s/約 11 倍，；這是/約 11 倍；這是/` |
| F07 | 「最後清單複核」（入口 L21 連結） | 已落地 | 連到的表是 R35 時代 | 中 | `2026-09-18-最終清單複核.md` L1–14 是 R47 現況，但 L35「## 逐項結果」起整張 20 列表寫「公開 VM R35 與本機逐 byte 一致」「Artifact 歷史 Version 54」「R35 手機收據」；`check-final-checklist.mjs` 讀的 `checklist` 就是這張表（要求 ≥21 列、「未完成（研究門檻未達）」等字串），所以 gate 綠、讀的人看到舊狀態 | 未改（表是 gate 契約的一部分，改列數會牽動 final-checklist）。建議：把 20 列表重生成到 R47（VM R47／Version 55 R46／mobile r46），或把入口那句連結改成「歷史複核（R35）；現況見收口回報」 |
| F08 | U18 | 已落地 | R46 的 F06 已修對 | — | 矩陣 L40 落點已改「全市場觀察器不冒充分點資料」；stock-reasoning 卡有三大法人代理（緯創／智邦／奇鋐）並明寫「不是分點集中度」；投影 #20 第六格「這一格今天是空的」 | 收口，無動作 |
| F09 | U31 | 已落地 | R46 的 F05 已修對 | — | `receipts/course-gap-audit-20260919-r46/cli-update-20260919.json`（2.1.278→2.1.278，exit 0）存在；consistency gate 讀它 | 收口 |
| F10 | U25 ↔ U63 | — | R46 的 F04 已修對 | — | 矩陣 L47「20方向中11個沒有同窗模型（其中4個只有條件橋）」；after-class「11 個方向」×1 | 收口 |
| F11 | 驗收紀錄 L12 | — | 連結指到不存在的檔 | 低 | 「原子發布收據：[remote-publish.json](完整備課網站驗收/receipts/course-hub-20260919-r47/remote-publish.json)」；該目錄只有 `live-http-r47-reread.json`、`service-http-r47-reread.json`；檔實際在 `完整備課網站驗收/2026-09-19-R47-VM-publish/remote-publish.json`（未 track） | 未改（驗收紀錄剛被並行方刷新，避免撞）。patch：改路徑或把 remote-publish.json 複製進 receipts 目錄並 track |
| F12 | U64（圖） | 已落地 | 同一張圖連用四頁 | 低 | 主稿 `sectors.figure=server.png`、`sectors.slide[7].figure=server.png`、`val-start.slide[1].figure=server.png`、`val-pe.slide[1].figure=server.png` → 投影 #20、#22、#24 三頁同圖同圖說（「系統廠賣的是整櫃…」），而 #24 講的是「每100元留下多少」 | 未改（動主稿＝重建＋重發）。patch 見 §2.4 |
| F13 | 時間／四桌／遊戲行為 | 已落地 | 已落地，無反駁 | — | 主稿 `timing` 11 列＝14:00–15:35、75+20；`handoff` 寫 40＋10＋35＋10；course-hub pill「上半場 95 分鐘」；after-class「14:00」×4、「15:35」×6、「四桌」×1；遊戲 deck 15 幕「四桌」×3、「互嗆」×4、「吸籌」×3、「派籌」×2、svg×3；教案 §六 每輪 10/20/20/30/10 秒、三輪各指定點名桌與分桌老師收尾台詞、§十四〈印件 6〉 | 收口；**真人未彩排**（U67 OPEN 正確） |

**對 brief 三個具體疑問的回答**：①「公開 R47、Artifact R46 卻寫成同版」——有，共 12 處，見 F01／F02，已修並加牙；②「9.2 倍／+820% 現行文案」——沒有殘留（見 §0.3）；③「主稿有但投影或課後沒有」——**20 個方向表只在課後**（投影 #6 只有一行「1,975檔→20方向→10家模型→今日7家」），**吸籌／派籌圖只在遊戲 deck**（主投影 #2 是 70 字啟動頁＋連結，可接受），**七檔三欄速查表只在課後**（合理）。

---

## 2. B 部分：內容 10 分制逐項評分（不用程式分數代替）

評分只看「明天站在台上／學員回家打開能不能用」，證據全部是主稿與出貨頁的原文。

### 2.1 AI 緒論 — 8.5/10
**有**：`ai.html`「拿出手機…菜單／信件／倉庫」三個生活畫面；Copilot 3,000 萬付費席次（公司原件）；Voth 1760–1830 工時＋反彈效應；七格因果鏈①–⑦逐格「台上要說的那句推理」；`ai.stageHtml`「35 秒全鏈口白」；投影 #3–#5；被問大健康時的照念答覆。
**缺**：(a) 使用者 U20 的供給側論點——「記憶體廠就那幾家、機器很貴、不會有跨產業投資」——整段 ai 沒有這句；它只在 seven-line-compare「HBM 原廠是 SK hynix、三星、美光」出現一次，且沒講「所以供給不會突然變多」。(b) 第⑤格「台灣做哪段」只有名詞（整櫃／路口／散熱…），沒有一個已存在於教材的實績數字當錨（緯創八月營收 4,600.65 億、年增 166.48% 就在 candidate-board 卡裡）。
**改法**（主稿 `sections[1].html` 七格表第⑤列「台上要說的那句推理」加一句；`sections[1].stageHtml` 35 秒口白第⑤格同步）：
> ⑤ 台灣做哪段：這條路上台灣拿到的不是故事，是訂單——緯創八月營收 4,600.65 億、年增 166.48%（已發生）。整櫃、路口、散熱、板材、光連接、備電，多數仍吃同一批雲端資本支出。
> ④→⑤ 之間補供給側：記憶體與先進封裝的機器一台就是幾億起跳，全世界能做 HBM 的只有三家，所以需求變大時，供給不會有人跨產業跳進來補——這就是「缺」會出現的原因。

### 2.2 三條主線因果 — 8/10
**有**：`seven-line-compare`「同一台機器的三個物理問題」（熱／餵資料／訊號失真）；每線實體產品＋需求＋四因子格＋同窗數字＋失效條件＋資料日期；四個挑戰者各卡在倍數／認列時點／獲利拆不出來／沒建模型；投影 #11 一頁三線；`sectors.stageHtml` 第六畫面。
**缺**：(a) **投影順序反了**：#6「優先：緯創+47.05%、智邦+39.39%、奇鋐+28.24%」先出數字，#11 三條主線的物理原因排在第六張；U40 要的是「生活→產業→產品→需求→漲缺轉財」再到個股，現在觀眾先看到百分比。(b) 13 分鐘要翻 #6–#16 共 11 頁，每頁 1,100–1,370 字（含收合來源），約 70 秒一頁，runbook 只准砍 #17／#18。(c) 記憶體這條線在台灣端只有華邦（NOR，非 HBM），#11 已誠實寫「AI 拉的是 HBM…華邦的 NOR 不是 HBM」，但沒給學員一句「那台灣記憶體線到底看誰」——答案（台積電先進封裝把 HBM 接起來／華邦走報價週期）散在兩張卡。
**改法**（主稿 `sections[2].slide` 陣列順序）：把現 #11（三條線）移到 #6 之前、#10（錢經過哪幾手）緊接其後；#8（同一套標準）整頁移到課後 `candidate-board` 卡；#16（熱門不等於便宜）併入 #15 底部兩行。結果 13 分鐘 8 頁。另在新 #6（三線頁）加一行：「記憶體這條台灣站兩段：HBM 靠台積電封裝接進運算晶片（本輪未建同窗模型）；華邦走 NOR 報價週期（條件席）。」

### 2.3 20 方向比較 — 9/10
**有**：`all-sector-decisions` 20 列全列（16＋4），每列一句 ≤30 字問題、證據層級、五維輪廓與總分／待補、代表案例；「展開 20 列完整評分理由」逐列；34 類×2 市場＝60 組、1,975 檔母體表；`scoring-method` 0/1/2 定義與「跨層級不能比分數」「待補不補成 0」；QA10 解釋為何不給總分。
**缺**：只在課後。投影只有 #6 一行；學員在課堂上感受不到「做了多少功課」（U64 原話：「讓人們知道我們做了多少功課才選出這些」）。
**改法**（主稿 `sections[2].slide` 新增一頁，放在三線頁之後）：
> 標題「20 個方向，我們查到哪裡」；正文三行：「1,975 檔 → 60 組 → 20 個方向 → 10 家同窗模型」／「9 個方向已建模（緯創 9/10、奇鋐 8/10、華邦 8–9/10、智邦 7/10…）；11 個方向待補（其中 4 個只有條件橋）」／「待補＝還沒算，不是輸家；完整 20 列與評分理由在課後包」。不放表格，一圖一關係。

### 2.4 個股七檔推理 — 8/10
**有**：`stock-reasoning` 七檔各 229–419 字（緯創 389、智邦 360、奇鋐 419、華邦 366、AES 267、聯茂 229、光聖 233），統一五步（客戶→產品→需求→獲利／價格→籌碼），證據等級四分（已發生／公司原件／外部轉述／分析假設），失效條件，三大法人代理只給三檔並明寫「不是分點集中度」；三欄速查表（可以肯定講／必須加如果／當場改口）；投影 #12–#15 每檔「轉・財」標題；奇鋐「TPU 本來就是 ASIC，不是第三個籃子」直接回答 U64 的解讀。
**缺**：(a) **生活落地**只在圖說：緯創／智邦／奇鋐有圖（「你等 AI 回答的那幾秒」「路口塞住就一直轉圈」），AES／聯茂／光聖三張長卡沒有任何「落到生活」句子，而 U64 明講每檔要「落地到實際生活」。(b) **下一個查證點**沒有日期：卡上寫的是失效條件；「10/05 九月營收、10/29 Q3」只在 ASIC 列與 tiered-decision-table 的「下一次要看的資料」欄，長卡本身沒有。(c) F12：投影 #20／#22／#24 連用 server.png。
**改法**（主稿 `extensions[1].html` 每檔末尾加一行「落到生活：」＋「下一個查證點：」）：
> AES-KY｜落到生活：你刷卡、轉帳那 0.5 秒如果機房斷電，交易就掛在半空；BBU 接手的就是那幾秒。下一個查證點：每月 10 日前月營收是否守住約 17.8 億元底座；Q3 財報毛利 ≥38%。
> 聯茂｜落到生活：你拆開任何一台電器看到那片綠色板子，底下那層就是它；訊號越快這層越不能漏電。下一個查證點：Q3 財報毛利率（低階材料漲價有沒有蓋過成本）。
> 光聖｜落到生活：機櫃跟機櫃之間那捆比銅線細、不發熱的光纖，就是它做的接頭。下一個查證點：9 月／10 月月營收（料源到了沒）與公司採訪所說約六成毛利是否守住。
> 緯創／智邦／奇鋐／華邦各補「下一個查證點」：10/10 前九月營收＋Q3 財報（緯創看毛利／歸母）；10/10 九月營收（智邦龜山放量）；10 月、11 月營收（奇鋐液冷）；CB 轉換價公告日（華邦分母）。
> F12：`sections[5].slide[0].figure`（val-pe「先算第三季」）改用 `materials.png` 或移除 figure，圖說改「每 100 元營收留下 3.15 元：這一頁是算術，不是圖」；`sections[4].slide[0].figure` 保留 server。

### 2.5 估值三把尺 — 9/10
**有**：三個公開網站與欄位名點名（Yahoo「EPS」頁近四季欄；證交所每日股價淨值比表＋官方每股參考淨值；Yahoo 營收＋基本資料股數）；七欄位表＋學員自填欄；「297 vs 269 差在期間」；「算出負數才代表尺在量東西」（台燿 −3.02%）；「條件價÷現價 1.4 以上才到門檻」；試算器三格可改；投影 #22–#29 六步流程圖。
**缺**：投影 #29（PS，4 分鐘）一頁塞「5.34÷20.73%≈PE 25.76、25 倍≈PS 5.18、5.18 倍…」三組換算，超過一個 4 分鐘段落能講清楚的量；runbook 也說整段可壓到 2 分鐘只講一句——投影卻沒有那個 2 分鐘版本。
**改法**（主稿 `sections[7].slide[0]`）：投影只留三行「營收 ÷ 股數 ＝ 每股營收 × PS ＝ 條件價」「台燿 H1 81.33 元 × 5 倍 ≈ 407 元，遠低於 1,415 元——口徑接不起來，不是該跌到 407」「PS 看規模，不看股東拿到的錢；PE↔PS 換算在課後卡」；把 5.34／20.73%／25.76 那段整段搬到 `three-rulers-walkthrough` 第三把尺底下。

### 2.6 遊戲 — 8.5/10
**有**：角色三種且只有一種學員身份；分桌老師＝同一主力的現場窗口（不另開價）；每輪 10/20/20/30/10 秒；三輪各指定點名桌＋收尾台詞照念；第 11 幕表＋第 12 幕折線（兩線加總恆 12）；〈印件 6〉四桌×三輪含兩個算術自檢；「全場觀望就照實畫平線」；`check-pen-market-game.mjs`＋`rehearse-pen-market-game.mjs` 在 run-all。
**缺**：(a) 「陷害」目前只有嘴上互嗆，沒有任何一桌能影響另一桌結果的機制；U67 原話是「互相吐槽與陷害」。不加規則的前提下，可以把「陷害」定義成「誘導對方表態」並給一個可觀察的動作。(b) 真人四桌未彩排（正確 OPEN）。
**改法**（教案 §六每輪「20 秒桌間互嗆／陷害」段加一句；主稿 `sections[0].stageHtml` 同步）：
> 「陷害」的玩法只有一種：被點的桌可以**先亮一個假手勢**（例如先比「買」讓對方以為你要接），30 秒手勢窗口結束前再改成真手勢；分桌老師只記最後一個。這不改價、不進帳，只讓大家親身體會「看到別人的動作，不等於知道別人的意圖」——第八節那句但書就從這裡接。

### 2.7 講師口條 — 8.5/10
**有**：`full-90min-runbook` 11 列×5 欄（照念第一句／投影動作／學員回應與冷場處置／超時先砍什麼／交接句），與 `check-runbook-slide-map.mjs` 綁頁碼；每段 stageHtml；十句短答；`lecturer-self-check` 遮欄自測；三個硬停點；「不能保證。40–50% 是我的篩選門檻」照念句。
**缺**：(a) 14:35–14:40 籌碼段 5 分鐘：runbook 寫「這一段不設互動」，但 `chips.html` 仍有「30秒互動：畫兩格…請兩位學員各說一件」＋六格示範＋三個「被證據修正」故事（約 1,600 字），5 分鐘講不完。(b) 2.2 的 13 分鐘 11 頁問題。(c) 講師被要求「遮住中欄唸一次」的三欄速查表在課後卡，私人講稿有同一張，但 runbook 的「上台前最後檢查」沒把它列進去。
**改法**：`sections[3].html` 刪「30秒互動」那段（或移到 `coach`）；`extensions[31].html`「上台前最後檢查」加一條「三欄速查表遮住中欄唸過一次」；2.2 的投影順序調整。

**七項平均 8.5/10；沒有一項 10/10，U41 內容層維持 OPEN 正確。** 這些改法全部只用教材裡已存在的數字，沒有新增市場資料。

---

## 3. 誠實邊界（維持 OPEN，本輪沒有新證據）

- U04/U28：Artifact Version 55 仍是 R46，本輪沒有 Claude 原生 Artifact 工具，沒重發。
- U24/U25：凍結價下只有緯創跨線；我沒重算新價格日。
- U37：沒開 iPhone Safari、沒接投影、沒用第二帳號開 Artifact；現場表 A–E 全空。
- U41：本報告是單方；要關閉需 Codex 對 U01–U70 內容層另交自己的原文分數。
- U46：ep57 registry 仍不存在，builder 沒重跑。
- U67：四桌真人未彩排。
- Podcast ep57、跨帳號 viewer、真人彩排：**未完成**，我沒有宣稱。
- F06／F07／F11／F12 與 §2 全部內容改法：**只給 patch，未動主稿與出貨頁**（動了就要重建＋VM 重發＋Artifact 重發，不是「安全修正本機文件」的範圍）。

---

## 4. 本輪實際改了什麼（全部在 `docs/self-media/lecture/新手投資講座/`，備份在 `/Users/chenkuichen/app/test/.tmp/r47-review/bak/`）

| 檔 | 改動 | 為什麼 |
|---|---|---|
| `完整備課網站驗收/完整問題清單逐項落地.md` | L3 現況段：Artifact「內容仍是 R46」、drift 仍 `LOCAL_AHEAD_OF_PUBLISHED`；L11 R35 歷史段標題去掉「現行公開內容為 R46；Artifact Version 54」；L28 段落標「R46 當時的段落，已被取代」；L70 原生網站列改 R47 VM／Artifact R46／drift 存在 | F01 |
| `完整備課網站驗收/2026-09-18-U01-U70逐項對照.md` | L3 刪「VM 線上公開包與」 | F03 |
| `完整備課網站驗收/2026-09-20-現場與外部驗收行動包.md` | L9、L11、L14、L15、L27、第 4 步：Artifact 仍 R46、drift 只在私人講稿、講師稿以本機 R47 或紙本為主、Artifact 只當備援（含 `<b>` 缺陷提醒） | F01 |
| `完整備課網站驗收/2026-09-20-現場驗收記錄表.md` | L7、L9、L11、L15、L48 同上 | F01 |
| `完整備課網站驗收/2026-09-20-現場與外部驗收行動包-列印版.html` | 狀態框、備用、私人稿連結文字、第 4 步、C 段講師 Mac：R35／Version 54 → R47 VM／Version 55（R46） | F02 |
| `check-current-course-sync.mjs` | 新增兩條 check：(1) manifest 說 Artifact 落後本機時，10 份現行文件（含列印版）任何「Artifact／Version N … 內容／承載／是／都是 <本機輪次>」子句、或「drift 已清空／沒有 publish drift／Artifact 均已同步」句子都紅；(2) 列印版不得出現非現行 Version 標籤。48 → 50 checks | F01／F02 的牙。**先在未修的樹上跑：紅，列出 12 條 offender**（逐項落地 3／28、記錄表 7／9／11／15、行動包 9／11／14／15／27／35）；修完綠；mutant A（記錄表 L9 改回「也是 R47」）與 mutant B（L11 加回「已清空」）都被抓到，還原後 sha 相同 |
| `check-owner-requirements.mjs` | 我加的 U46 列**已刪**（並行方同時加了一份，保留他的 `podcastConsumptionValid`） | F05；避免重複 id |

**跑過的檢查**（node v24.13.1）
```
node run-all-checks.mjs（15:1x 樹）        → 6/41 FAIL：7,17,18,38,39,40   （.tmp/r47-review/run-all-before.log）
node check-current-course-sync.mjs（加牙、未修文件）→ 紅，12 offenders
node check-current-course-sync.mjs（修完）  → PASS，50 checks；mutant A/B 皆紅；還原 sha 相同
node check-owner-requirements.mjs --report-only → NO-GO；Open: U04/U28, U24-U25, U37, U41, U46, U67（U46 現在印得出來）
node check-owner-status-behavior.mjs       → PASS
node check-user-requirements-consistency.mjs → PASS（70/62/8）
node run-all-checks.mjs（15:40 樹）        → 39/41；只剩 39 tracked-assets、40 wiring-mutation（等 git add）（run-all-after.log）
shasum 8 canonical assets                  → 全部等於 manifest（run-all 重建後不變）
```

**沒做的**：commit／push、`git add`（self-media repo 的 staging 是整合方的動作）、VM 發布、Artifact 更新、主稿與六條出貨頁編輯、任何價格抓取、真機／投影／跨帳號。

---

- done: 讀完 12 份必讀＋U01–U70 原話＋出貨頁＋遊戲 deck＋現場三件；逐列反駁；找出 12 處 Artifact 版本矛盾並修；加 gate 牙並做 mutation；確認 run-all 15:1x 為 6/41 紅、15:40 為 39/41；七項內容評分附可貼的改法。
- changed files: 見 §4 表（5 份文件＋1 支 gate；1 支 gate 改後自刪）。主稿、出貨頁、VM、Artifact、git 皆未由我變更（樹在 15:27–15:30 被並行方變更，已在頂部標明）。
- risks: (1) 並行編輯：同一棵樹有另一方在重建與發布，任何人再改前先 `git -C docs/self-media status`；(2) F07 那張 R35 表若不重生成，下一個讀「最後清單複核」的人會再被 R35 數字誤導；(3) 39／40 沒 `git add` 前，「41/41」這四個字不能再寫進任何文件。
- next best step: Codex 整合時依序：`git -C docs/self-media add` 那 13 個檔 → 重跑 run-all 取 41/41 → 套 §2 的主稿 patch（一次做完再重建＋重發，不要分兩輪） → 對 U01–U70 內容層交自己的三維分數（U41）。
- correctness: 9.5/10（F07 我判「gate 讀的是 R35 表」是讀 `check-final-checklist.mjs` L9＋表列內容推得，沒逐條驗它 20 列的字串契約）
- coverage: 9/10（沒跑 Chromium 看版面、沒開真機；§2 分數是單方，缺 Codex 對照）
- regression-safety: 10/10（只改驗收文件與一支 gate；gate 兩側都驗過；canonical 8 檔 sha 在 run-all 重建後與 manifest 相同；備份在 `.tmp/r47-review/bak/`）
- verdict: NO-GO（內容層 <10/10；U04/U28、U24/U25、U37、U41、U46、U67 維持 OPEN；「41/41」目前是 39/41）
