# RS-32 確定 bytes 交件入口

已完成第一段的中間候選：新版 rubric、20 方向骨架、40 份財報回驗、158 個財務輸入及 19 家財因子提案；其餘 8 個數字屬兩家金控的 Q3／BVPS，待 2026-11-30（星期一）後補查。本人目前不用簽字。AES-KY、國巨雖已取得 Q3，仍保留同日後補正重查；全部來源效期、其他三因子、估值模型及 2027Q1 具名催化仍待補，最終件預定 2026-12-15（星期二）前交。

本包是**中間交件，不能供 P4 採用或 prepare**。rubric 通過 P4 候選 schema；判斷包尚有未知值與待補效期，原 schema 仍拒收。已提出的財因子級別也尚未採用；沒有把未知事件填成 false，或用舊 Q4 資料湊完整。這次 ready 只交第一段進度，不表示最終格式、來源效期或本人批准已齊。

## 權威、範圍與執行單位

沿用 [RS-29 既有決策表及逐公司補件](../README.md) 的 O1～O6、N01～N13；不重訂研究規則。格式依 P4 commit `40628ac954ebaa8eb59998205f5b9aa6d8d666a8` 的 `docs/specs/imap/2026-11-22-2027-adoption-chain.md`，schema 與來源各檔 SHA 在 manifest。以 `git show` 唯讀核對，不改 P4、不執行其 pipeline、不碰正式機。repo 根目錄未找到 AGENTS.md／CLAUDE.md，研究入口照本 repo RESEARCH.md／research/PLAYBOOK.md，當次分工照 brief。

`compound-engineering:ce-plan`／`ce-work mode:return-to-caller` 只在本任務執行；Herdr 的獨立 reviewer、proof、ready 留在外層。圖索引早於本次契約且未追蹤受查檔案，所以契約結論均直接讀固定 commit，不依圖索引判斷。

| 單位 | 檔案邊界與前提 | 正件、負件與回復 |
| --- | --- | --- |
| U1 固定候選 | 本目錄 `bytes/`；只讀 RS-29 與 P4 固定原件 | rubric 通過原 schema；保留權重／級距／精度／席位；20 方向身分完全相同；完整 from/to；原件變更拒收。撤回本任務候選 commit，不影響 P4。 |
| U2 公開收集 | 本目錄收集腳本；t2d 執行 Moli，只寫本工作樹 `.tmp/rs32/` 全新子目錄 | 逾時只重試一次並保全兩次；HTTP 錯誤、空件不算成功；拒絕外部寫入路徑及既有目的地。原件先保留，不自動寫候選或批准。 |
| U3 逐欄研究 | 同一候選家族的新版本；前提為 U2 原件可讀 | Q2／Q3 同口徑單季，金融雙條件；每個數值綁來源／位置／時間／效期；未知待補。假日期、累計混比、Q4 平移不得交。 |
| U4 兩次交件 | 本目錄 JSON、SHA、核對表；proof 留 `.tmp/rs32/`，不進 Git | 第一段完成才中間版 ready；最終所有未知處置與格式核對完成才最終 ready。每次先秘密掃描、固定 commit、真實獨立 review 與 proof；owner-only 獨立，無採用或部署聲明。 |

本輪完成 U1、U2 及 U3 已公布財報的第一段取數；U4 本次僅做中間交件。第二段與最終交件尚未完成。外網回件、未來補正與本人批准是不同的依賴，不以本機檢查取代。

### 本輪批次結果與剩餘工作

| 範圍 | 中間版已確定 | 仍待補／重驗 |
| --- | --- | --- |
| 財報 42 個指定公司／季度查詢 | 40 份核對公司、Q2／Q3、合併範圍及單季 context；每份抽三個原始數值，共 120 個，再算 38 個營益率，合計 158 個輸入 | 2883／2882 Q3 回「檔案不存在」，不推論未公告；各缺淨收益、淨利、EPS、BVPS，共 8 欄 |
| 20 家財因子 | 19 家可按 Q2／Q3 營益比較提出級別；AES-KY、藥華藥、昇達科的營益下降，提案為 0／opposing；其他 16 家提案為 1 | 凱基金缺 Q3，維持 null／pending；全部效期與獨立研究審查待補，19 個提案也未採用 |
| AES-KY／國巨 | Q3 已有原件，數字可追溯 | 依 brief 於 11/30 後再查補正，不能拿目前快照當最終交件 |
| 公司頁 21 個／IR 8 個 | 原件與 SHA 留存；南亞 IR 是空殼，另列失敗內容缺口 | 公司入口頁不當成具名事件證據，不能據空表判定未公告 |
| 2027Q1 日期 | 台積電官方日曆列 2027-01-08（星期五）公布前一年度 12 月營收 | 這是例行資料發布，不自動算獲利催化；全部催化旗標仍待逐家查證 |
| 金融口徑 | Q2 原件已確認 `tifrs-bsci-fh:NetIncomeLoss` 的中文列為「淨收益」，`ifrs-full:ProfitLoss` 為「本期淨利（淨損）」 | 不拿營業利益、母公司業主淨利或子公司季報代填金控雙條件 |

每個已抽取欄位都有 HTTPS URL、wrapper／渲染 HTML SHA、原始 fact、context、單位定義／scale、observedAt。財因子目前只是合併單季報值的級別提案，會計政策、重編與合併範圍變動仍待審；EPS 保留各期原申報版本，股數／分割／稀釋與重編可比性尚未核，不能直接相加成新估值分母。全部 `validUntil=null` 明列待補，不捏造來源有效期或自動延至季底。這些限制會隨中間包一起交付。

### 緯創公開財報 probe 回件

t2d 於 2026-11-16（星期一）取得緯創 Q2 回件，本任務已比對 wrapper／渲染 HTML 的 SHA，核對公司 3231、報表標題 `2026Q2 Consolidated Financial Report` 及單季 context。確認是緯創 Q2 合併財報，**不是錯公司、錯季或空殼**；原單季欄涵蓋 2026-04-01（星期三）至 2026-06-30（星期二），與半年累計欄分開。

實讀單季營益 33,447,284 仟元、營收 895,442,616 仟元、基本 EPS 4.72 元；前兩欄按原件 `scale=3` 還原為新臺幣元，EPS 按 `scale=0`。營益率另列同季營益／營收的精確分數，不從半年累計推算。抽取位置、context、單位及來源 SHA 在 [實讀紀錄](evidence/2026-11-16-3231-q2.json)，原 HTML 與失敗件仍留本任務 `.tmp/rs32/financial-probe/`。這是來源抽取紀錄，來源有效期與跨年採用尚未決定，沒有改寫已固定的初始骨架。

首次 probe 的 Q3 回 HTTP 502、內文 `Unreachable Server`；後續 financial-first 已取得正確 Q3，沒有刪除或覆寫首次失敗收據。新版收集器保留失敗 wrapper 的 HTTP status，502／503／504 最多再試一次，仍用預設等待；只有 readiness timeout 才改 `--wait domcontentloaded`。403 等其他錯誤不自動重試。

## 已固定與未固定的 bytes

本次中間版在 [`bytes/2026-11-16-financial-pass1/`](bytes/2026-11-16-financial-pass1/)，全新 bundleId=`2026-11-16-rs32-2027q1-financial-01`。初始空骨架仍留在 [`bytes/2026-11-16-initial/`](bytes/2026-11-16-initial/)，不覆寫。各版 `manifest.json` 記來源及整檔 SHA256；`SHA256SUMS` 包含全部 JSON（含 manifest），本身不自我雜湊。這些 SHA 識別**中間候選**，不代表最終可簽版本。

| 檔案 | 已確定的範圍 | 待補／不能誤認的範圍 |
| --- | --- | --- |
| `rubric.json` | N01～N11 精確候選值；N12 留 `PENDING_OWNER_RULING`；N13 逐欄變更清單；歷史 basedOn 不動 | 所有新規則及候選效期仍未批准。待件字串不是本人裁示 ID。 |
| `judgment-skeleton.json` | 全新 bundleId；新版 rubricVersion；指原 c 整檔 SHA；身分沿用；19 家財因子新增本輪來源及提案級別 | 其他三因子、估值與催化仍未知；`status=scored` 等只保留歷史身分，不表示新研究已採用。P4 schema 尚不接受。 |
| `financial-inputs.json` | 20 家代表股＋2882 PB 依賴；158 個數值附來源與觀測日，38 個營益率另保留精確分數 | 金控 Q3／BVPS 共 8 欄未知；全部效期與 EPS 可比性待補；2882 不新增評分方向。 |
| `field-evidence.json` | 20 方向各 6 組，共 120 組定位；財因子新增來源及觀測日 | 效期仍待補；其他 scope 沒有順帶續期；`collectionSeedIds` 本身仍不是證據。 |
| `collection-readings.json` | 71 個指定入口的讀回範圍、原件 SHA、40 份財報定位與缺件處置 | 公司／IR 入口沒有被當成完整事件研究；例行發布日不等於獲利催化。 |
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
| factors／gapStatus | 財因子 19 個提案；真實營益下降用 0／opposing；未知仍 null／pending | 其他因子、全部 validUntil 與獨立研究審查；沒有把未知填零分 |
| valuation 各分支 | 原分支形狀保留，數字未平移 | 新 EPS／BVPS／倍數／來源／窗口；periodEnd 不得只改名 |
| catalyst／Q1 具名事件／插槽 | 旗標待補；三個插槽均合法 | 逐家查具名事件、官方日期及獲利傳導；未公告須有本輪查核紀錄，不能靠空頁判 false |
| 完整 from/to／角色分離 | 原 c → 骨架完整對照；owner-only 獨立 | 普通研究須真實獨立 Claude 審；Codex 另審規則綁定 |
| JC-54 | 原 exact 提案 SHA 另列 | O5 採用、E5 發布仍另案 |
| judgment 原 schema | 中間版 **REJECTED_PENDING_FIELDS**：301 個錯誤；初始骨架為 340 個 | 最終件必須原 schema 真正通過；不能把錯誤數下降當作可採用 |

## t2d 外網收集指令

cwd 必須是本 Herdr 工作樹。以下 first 三批已由 t2d 執行，指令留作追溯；再次收集須換全新 output，不覆寫收據：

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
python3 -B research/docs/imap/2027-renewal/rs32/test_extract_financial.py
python3 -B research/docs/imap/2027-renewal/rs32/verify_probe.py --collection-root .tmp/rs32/financial-probe
python3 -B research/docs/imap/2027-renewal/rs32/verify_intermediate.py --p4-repo /home/chenkuichen/app/jcv-courses --financial-root .tmp/rs32/financial-first --company-root .tmp/rs32/company-first --ir-root .tmp/rs32/ir-first
python3 -B research/docs/imap/2027-renewal/rs32/collect.py --group financial --periods 2026Q2 2026Q3 --codes 3231 --plan
npm run verify:research
```

完整輸入閘門另跑 `python3 -B research/docs/imap/2027-renewal/rs32/verify_intermediate.py --p4-repo /home/chenkuichen/app/jcv-courses --require-p4-input`，本中間版必須 exit 2，明確拒絕當成 P4 完整輸入；一般中間版完整性核對 exit 0 不能取代它。四項抽取測試驗錯公司／季度、累計與帶 dimension 的 context、單位真實定義、scale／負號及重複歧義。真實原件回驗由上述三個 collection roots 重建全部資料逐物件比對，不用 mock 當作財報證據。

驗證器讀 P4 固定 schema；本機舊版 jsonschema 會錯誤拼接相對 `$id`，所以僅在記憶體移除識別 metadata，全部驗證約束與本檔 `$ref` 不變。原 c 是同一 validator 的正件，骨架是負件；不能把「負件照預期拒收」寫成判斷包 schema 通過。九個 mock 測試只證明重試、保留失敗、下載雜湊及輸出邊界，不能作為真實財報或網站畫面的證明。新增的 HTTP status 與限次重試負件先在修改前失敗，修改後同一組九項通過，前後 log 留在 `.tmp/rs32/http-retry-before.log`／`.tmp/rs32/http-retry-after.log`。

後續收到 U2 原件，先讀表頭及財務期間，再逐欄填新版本。一般公司比較 Q2／Q3 單季營業利益；金融業比較單季淨收益、淨利雙條件。若取累計，Q2＝H1－Q1、Q3＝前三季－H1，必須同幣別、單位、合併範圍；EPS 優先讀單季欄，不能在股數／稀釋不同時直接減累計 EPS。營益率另以同季營益／營收核對。每欄記原件 URL、SHA、定位、observedAt、validUntil 及取效期理由，未知仍待補。

`build_initial.py` 僅供重現初始骨架；`extract_financial.py` 從三批固定原件產生中間版，兩者輸出都必須全新。最終研究數字／模型尚未取得，尚無可交給 P4 prepare 的完整 judgment，也沒有本人批准、真實獨立研究審查、正式 baseline 採用、日曆採用、發布或部署證明。下一段同一 RS-32 任務續做，須保留本工作樹及 `.tmp/rs32/` 原件、失敗件與 proof；不因中間版 ready 而清理它們。
