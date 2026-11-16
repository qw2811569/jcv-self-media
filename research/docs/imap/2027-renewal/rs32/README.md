# RS-32 確定 bytes 交件入口

已固定新版 rubric 候選與 20 個方向的判斷包骨架；Q3 原件尚待 t2d 外網收集，所以**第一段尚未完成、不能 ready，也不能交 P4 當完整輸入**。本人目前不用簽字；t2d 先執行下方唯讀收集，回傳收據後，在同一任務逐欄取數與核驗。金控、AES-KY、國巨於 2026-11-30（星期一）後再補查；所有 2027Q1 具名催化都仍待查，最終件預定 2026-12-15（星期二）前交。

本包是候選原 bytes，不是批准。新 rubric 的內容格式已通過 P4 固定 schema；判斷包刻意保留未知值 `null`，P4 原 schema **拒收**，沒有用零分或 `false` 冒充已查證。最早一次中間版 ready 要等已公布 Q3 的第一段取證完成；2026-12-01（星期二）前的交件不能只拿這份骨架充數。

## 權威、範圍與執行單位

沿用 [RS-29 既有決策表及逐公司補件](../README.md) 的 O1～O6、N01～N13；不重訂研究規則。格式依 P4 commit `40628ac954ebaa8eb59998205f5b9aa6d8d666a8` 的 `docs/specs/imap/2026-11-22-2027-adoption-chain.md`，schema 與來源各檔 SHA 在 manifest。以 `git show` 唯讀核對，不改 P4、不執行其 pipeline、不碰正式機。repo 根目錄未找到 AGENTS.md／CLAUDE.md，研究入口照本 repo RESEARCH.md／research/PLAYBOOK.md，當次分工照 brief。

`compound-engineering:ce-plan`／`ce-work mode:return-to-caller` 只在本任務執行；Herdr 的獨立 reviewer、proof、ready 留在外層。圖索引早於本次契約且未追蹤受查檔案，所以契約結論均直接讀固定 commit，不依圖索引判斷。

| 單位 | 檔案邊界與前提 | 正件、負件與回復 |
| --- | --- | --- |
| U1 固定候選 | 本目錄 `bytes/`；只讀 RS-29 與 P4 固定原件 | rubric 通過原 schema；保留權重／級距／精度／席位；20 方向身分完全相同；完整 from/to；原件變更拒收。撤回本任務候選 commit，不影響 P4。 |
| U2 公開收集 | 本目錄收集腳本；t2d 執行 Moli，只寫本工作樹 `.tmp/rs32/` 全新子目錄 | 逾時只重試一次並保全兩次；HTTP 錯誤、空件不算成功；拒絕外部寫入路徑及既有目的地。原件先保留，不自動寫候選或批准。 |
| U3 逐欄研究 | 同一候選家族的新版本；前提為 U2 原件可讀 | Q2／Q3 同口徑單季，金融雙條件；每個數值綁來源／位置／時間／效期；未知待補。假日期、累計混比、Q4 平移不得交。 |
| U4 兩次交件 | 本目錄 JSON、SHA、核對表；proof 留 `.tmp/rs32/`，不進 Git | 第一段完成才中間版 ready；最終所有未知處置與格式核對完成才最終 ready。每次先秘密掃描、固定 commit、真實獨立 review 與 proof；owner-only 獨立，無採用或部署聲明。 |

本輪僅完成 U1 與 U2 的本機實作／測試。U3、U4 尚未完成。外網回件、未來公告與本人批准是不同的依賴，不以本機檢查取代。

### 緯創公開財報 probe 回件

t2d 於 2026-11-16（星期一）取得緯創 Q2 回件，本任務已比對 wrapper／渲染 HTML 的 SHA，核對公司 3231、報表標題 `2026Q2 Consolidated Financial Report` 及單季 context。確認是緯創 Q2 合併財報，**不是錯公司、錯季或空殼**；原單季欄涵蓋 2026-04-01（星期三）至 2026-06-30（星期二），與半年累計欄分開。

實讀單季營益 33,447,284 仟元、營收 895,442,616 仟元、基本 EPS 4.72 元；前兩欄按原件 `scale=3` 還原為新臺幣元，EPS 按 `scale=0`。營益率另列同季營益／營收的精確分數，不從半年累計推算。抽取位置、context、單位及來源 SHA 在 [實讀紀錄](evidence/2026-11-16-3231-q2.json)，原 HTML 與失敗件仍留本任務 `.tmp/rs32/financial-probe/`。這是來源抽取紀錄，來源有效期與跨年採用尚未決定，沒有改寫已固定的初始骨架。

Q3 原件回 HTTP 502、內文 `Unreachable Server`；只能證明這次查詢失敗，不能推論尚未申報或只是暫時性。舊收據不修改；新版收集器保留失敗 wrapper 的 HTTP status，502／503／504 最多再試一次，仍用預設等待；只有 readiness timeout 才改 `--wait domcontentloaded`。403 等其他錯誤不自動重試。Q3 同口徑原件未取得前，不給 Q2→Q3 財因子分數。

## 已固定與未固定的 bytes

目前版本在 [`bytes/2026-11-16-initial/`](bytes/2026-11-16-initial/)。`manifest.json` 記來源及輸出整檔 SHA256；`SHA256SUMS` 包含全部 JSON（含 manifest），本身不自我雜湊。這些 SHA 識別**本輪草稿**，不代表最終可簽版本。

| 檔案 | 已確定的範圍 | 待補／不能誤認的範圍 |
| --- | --- | --- |
| `rubric.json` | N01～N11 精確候選值；N12 留 `PENDING_OWNER_RULING`；N13 逐欄變更清單；歷史 basedOn 不動 | 所有新規則及候選效期仍未批准。待件字串不是本人裁示 ID。 |
| `judgment-skeleton.json` | 全新 bundleId；新版 rubricVersion；指原 c 整檔 SHA；沿用 id／direction／status／representative／members | 四因子、估值與催化未知值均未取證；`status=scored` 等只保留歷史身分，不能解讀成新研究已計分。P4 schema 尚不接受。 |
| `financial-inputs.json` | 20 家代表股＋2882 PB 依賴；Q2／Q3 各自的營益／營收／營益率／EPS 或淨收益／淨利／EPS；兩家金控 BVPS | 166 個財務輸入全為待補，沒有已公布數字已取齊的聲明。2882 不新增為評分方向。 |
| `field-evidence.json` | 20 方向各 6 組，共 120 組證據定位，包含觀測日及效期欄 | 目前來源、觀測日、效期均待補；`collectionSeedIds` 是查詢候選，不是證據。 |
| `directions-diff.json`／`rubric-diff.json` | 每方向完整原值／新值，含未變的身分；rubric 全部受影響頂層 from/to | 對照原 c 的固定歷史 bytes，未證明它就是目前 runtime 應採用的 baseline。 |
| `owner-only.json` | O1～O6、JC-54 exact SHA、特殊分支待決獨立列出；身分變更清單為空 | 沒有新裁示、decidedAt、adopted、本人原話；沒有偽造自然人批准或 Claude 研究審查。 |

估值的 `method`／PB peer 只沿原件的分支形狀，沒有沿用 EPS、BVPS、倍數、可比真假或舊情境。`legacy`／`legacyBasis` 保留原歷史文字，不能當新季度證據。headline 只使用既有三個插槽。

P4 的 valuation／catalyst／source 物件不接受額外 `observedAt` 欄位，因此觀測日放在 `field-evidence.json` 的對應 JSON pointer；這是補充交件資料，不改 P4 schema。最終每個數值須另指原件頁碼／表頭／期間與 SHA。日期若未知仍留待補，不把收集時間當資料日，也不把候選 rubric 季底自動填到全部來源。

## P4 格式逐項核對

| 規格項 | 目前核對 | 最終件前的缺口 |
| --- | --- | --- |
| UTF-8 原 bytes＋各檔 SHA256 | 已固定，驗證器逐檔比對 | 資料更動後新版本重新固定 SHA 與 review |
| rubric 版本／候選效期／季度／N02～N08 原文 | 通過 P4 `rubric-2027-q1.schema.json` | 本人新批准未取得 |
| derivedFrom 原 negval／basedOn 歷史不變 | 原件 SHA 與完整來源相同 | P4 第二段另外核歷史批准鏈 |
| 全新 bundleId／rubricVersion／basedOn 原件 | 已核對原 c path／SHA；僅一條候選新鏈 | P4 工程需確認 exact 歷史 baseline；migration 改 basedOn 另審 |
| directions 身分 | 20 個方向五類身分欄完全相同 | 任何新增變更另列 owner-only |
| factors／gapStatus | 待補骨架，未知不填零分 | 原件及逐欄分級、來源、observedAt、validUntil；0／0.5 的 gapStatus 依契約 |
| valuation 各分支 | 原分支形狀保留，數字未平移 | 新 EPS／BVPS／倍數／來源／窗口；periodEnd 不得只改名 |
| catalyst／Q1 具名事件／插槽 | 旗標待補；三個插槽均合法 | 逐家查具名事件、官方日期及獲利傳導；未公告須有本輪查核紀錄，不能靠空頁判 false |
| 完整 from/to／角色分離 | 原 c → 骨架完整對照；owner-only 獨立 | 普通研究須真實獨立 Claude 審；Codex 另審規則綁定 |
| JC-54 | 原 exact 提案 SHA 另列 | O5 採用、E5 發布仍另案 |
| judgment 原 schema | **REJECTED_AS_EXPECTED**：目前未知值造成 340 個 schema 錯誤 | 補齊並逐欄決定後，必須原 schema 真正通過；不能改驗證器門檻 |

## t2d 外網收集指令

cwd 必須是本 Herdr 工作樹：

```bash
cd /home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-32-2027-p4-bytes-rubric-12-15
python3 -B research/docs/imap/2027-renewal/rs32/collect.py --group financial --periods 2026Q2 2026Q3 --output .tmp/rs32/financial-first
```

這次選取 21 家的 Q2／Q3，共 42 個查詢入口。金控／AES-KY／國巨即使本次有回件，仍依 brief 於 11/30 後重查補正狀態。若需由累計還原 Q2，另補 Q1：

```bash
python3 -B research/docs/imap/2027-renewal/rs32/collect.py --group financial --periods 2026Q1 --output .tmp/rs32/financial-q1-support
python3 -B research/docs/imap/2027-renewal/rs32/collect.py --group company --output .tmp/rs32/company-first
python3 -B research/docs/imap/2027-renewal/rs32/collect.py --group ir --output .tmp/rs32/ir-first
```

**入口均為待驗的查詢候選**，不是已公告原件；MOPS query 是否仍被網站接受、是否實際回傳指定公司／季度／合併報告，要讀回件才知道。HTTP 200 的空殼、選單或錯誤頁仍不能取數；必要時從官方頁的新連結更新下一版 seeds，不能從錯頁填零。3491 為 TPEx 公司，TWSE 頁面只供入口參照，無資料不得解讀成未公告；財報需回到 MOPS／公司官方原件。

2026-11-30（星期一）後，另取全新目錄，禁止覆寫 first 收據：

```bash
python3 -B research/docs/imap/2027-renewal/rs32/collect.py --group financial --codes 2883 2882 6781 2327 --periods 2026Q2 2026Q3 --output .tmp/rs32/financial-after1130
python3 -B research/docs/imap/2027-renewal/rs32/collect.py --group calendar --output .tmp/rs32/q1-calendar-first
```

calendar 對 21 家各查 2027Q1 三個月，共 63 個入口；它只收法說查詢，不能代替具名產品／監管／交付事件。需連同 company／IR 原件，另追新官方事件文件。財報日或法說日也不自動等於獲利催化。

每條指令只讀本包 seeds、Moli 程式與公開 HTTPS；不使用登入、私人資料、付費 API。只寫指定 `.tmp/rs32/` 新目錄的原 JSON wrapper、stderr、解碼 body 或渲染 HTML 及 `receipt.json`，不改 Git、候選 JSON、P4、服務或批准。所有收集串行；預設等待逾時才以 `--wait domcontentloaded` 重試，502／503／504 則以預設等待重試；每個 seed 合計最多兩次，結果均保留。Moli JSON wrapper SHA、下載原 body SHA、渲染 HTML SHA 分開標記。

回傳各目錄 `receipt.json` 路徑、指令 exit code，以及失敗 seed ID 即可，不貼整份 HTML／headers。exit 0 只代表全部取得可讀傳輸容器，**不代表內容已核驗**；exit 2 代表仍有傳輸／格式／逾時失敗，成功件及失敗件均保全。任何日期仍以原件發布／申報／事件日期各自辨識，不從 capturedAt 推定。

## 本機檢查與接續

```bash
python3 -B research/docs/imap/2027-renewal/rs32/verify.py --p4-repo /home/chenkuichen/app/jcv-courses
python3 -B research/docs/imap/2027-renewal/rs32/test_collect.py
python3 -B research/docs/imap/2027-renewal/rs32/verify_probe.py --collection-root .tmp/rs32/financial-probe
python3 -B research/docs/imap/2027-renewal/rs32/collect.py --group financial --periods 2026Q2 2026Q3 --codes 3231 --plan
npm run verify:research
```

驗證器讀 P4 固定 schema；本機舊版 jsonschema 會錯誤拼接相對 `$id`，所以僅在記憶體移除識別 metadata，全部驗證約束與本檔 `$ref` 不變。原 c 是同一 validator 的正件，骨架是負件；不能把「負件照預期拒收」寫成判斷包 schema 通過。九個 mock 測試只證明重試、保留失敗、下載雜湊及輸出邊界，不能作為真實財報或網站畫面的證明。新增的 HTTP status 與限次重試負件先在修改前失敗，修改後同一組九項通過，前後 log 留在 `.tmp/rs32/http-retry-before.log`／`.tmp/rs32/http-retry-after.log`。

後續收到 U2 原件，先讀表頭及財務期間，再逐欄填新版本。一般公司比較 Q2／Q3 單季營業利益；金融業比較單季淨收益、淨利雙條件。若取累計，Q2＝H1－Q1、Q3＝前三季－H1，必須同幣別、單位、合併範圍；EPS 優先讀單季欄，不能在股數／稀釋不同時直接減累計 EPS。營益率另以同季營益／營收核對。每欄記原件 URL、SHA、定位、observedAt、validUntil 及取效期理由，未知仍待補。

`build_initial.py` 僅供重現本輪初始骨架，輸出必須全新，既有目錄直接拒絕；不拿它重建後續已取證的新版。最終研究數字／模型尚未取得，尚無可交給 P4 prepare 的完整 judgment，也沒有本人批准、真實獨立研究審查、正式 baseline 採用、日曆採用、發布或部署證明。
