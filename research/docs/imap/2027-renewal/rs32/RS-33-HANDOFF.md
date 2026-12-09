# RS-33 2027 續期候選交接（A 套，第一段＋第 2、3 輪回修＋12/3 登記本人 1B、2A）

**這一版不能交 P4 當確定件。** 本分支（JSM-14，從 `cfa669b` 起）另依本人 2026-12-09（星期三）方向，把 D3b、D5、D6 **只當格式佔位**套上（[見下節](#2026-12-09-本人方向d3bd5d6-格式佔位)）：18 欄估值改 `none`、20 個標題刪佔位字、financial-inputs 158 欄狀態與效期理由改寫成具體陳述。方向是「本人 2026-12-11（星期五）12:00（台北）前沒改方向才生效」，所以這個分支只備妥，沒有併進 `task/33-renewal-bytes`；期限後由助理 t9 決定。RS-42 由 786 降到 180、P4 AJV 由 554 降到 77，兩道仍 exit 1，新增錯誤 0；剩下的只有 D4 催化、R1 3231 轉、R2、R3。

2026-12-09（星期三）晚間套用本人 D1、D2、D3a（[見下節](#2026-12-09-本人-d1d2d3a)）：2344、3661、6446 轉的效期視同 R=2027-03-31；52 個未知格觀測日寫查核日 2026-12-09、效期寫重查點 2027-03-31；1303、3491 本期不估的效期寫 2027-03-31。RS-42 由 1121 降到 786、P4 AJV 由 697 降到 554，兩道仍 exit 1，新增錯誤 0；D3b–D8、R1–R3 本人交正式環境補資料，沒有套。

同日稍早的離線盤點（JSM-12，[見下節](#2026-12-09-離線盤點與未知寫法)）：本機原件沒有一格能有據補值；52 個空白轉／缺／漲改成 P4 未知寫法（level 0＋gapStatus pending，觀測日與效期沒有原件依據仍是 null），3491 估值 none 的 `comparable` 由 null 改成 P4 固定值 false。RS-42 由 1279 降到 1121、P4 AJV 由 753 降到 697，兩道仍 exit 1，新增錯誤 0，首錯仍是 3231 轉 `validUntil`（W-A）。

2026-12-06（星期日）套用本人三項裁示（[見下節](#本人-2026-12-06-裁示w-af-a無期限例外)）：原 20 方向「財」`validUntil` 依 F-A 與無期限例外為 2027-03-31，3231「轉」依 W-A 維持停用。RS-42 由 1379 降到 1279、P4 AJV 由 773 降到 753，兩道都仍拒收（exit 1），首錯仍是 3231 轉 `validUntil`，這是 W-A 下正確保留的拒收。以下 12/03 與更早敘述保留原文作歷史。

2026-12-03（星期四）只登記本人對 #116 兩題的選擇（[見下節](#本人-2026-12-03-裁示1b2a)）：南亞（1303）估值從 `conditional` 改 `none`（本期不估），P5 在 [OWNER-RULINGS.md](../../rotation/OWNER-RULINGS.md#p4-jc99-jc100-cite) 補引 P4 的 JC-99 A、JC-100 四欄 A。其餘 19 方向、南亞轉因子與所有原料沒動；RS-42 gate 仍 exit 1（1379 處），證據缺口沒有解除。下文「第 3 輪」敘述是 2026-12-01（星期二）的狀態，南亞估值與裁示部分以 12/3 這節為準。

第 3 輪修了第 2 輪複審的 4 個 minor：pass1 只讀一次、6781 說法收窄、取證狀態與 BVPS 狀態改正、讀取器逐筆核對核准 URL。另外用既有原件核了 BVPS 與南亞金額差異：BVPS 無法從原件驗明同口徑，仍是 null；南亞兩個讀數並列，差異成因沒證實。助理加核准的 2327 單次 GET 在 90 秒又逾時，仍待查、沒併入。當時 RS-42 gate exit 1（1391 處），因為轉／缺／漲、估值、催化與全部效期仍缺新原件。格式通過也不等於採用，本包更沒有通過。

資料截至：2026-12-01（星期二）11:07 Asia/Taipei（第 3 輪 2327 取證結束時間）；12/3 沒有新取證，只加本人裁示。候選目錄 [`bytes/2026-12-01-rs33-candidate/`](bytes/2026-12-01-rs33-candidate/)，bundleId `2026-12-01-rs33-2027q1-renewal-01`。JC-103 v2 九檔與逐股輪替覆核另票，本票不做。

## <a id="2026-12-09-本人方向d3bd5d6-格式佔位"></a>2026-12-09 本人方向：D3b、D5、D6 格式佔位（條件生效，未併入）

HA 2026-12-09（星期三）21:0x 轉本人方向給 t9，寫成 Herdr 任務 JSM-14 的 brief（轉述原文 `/Volumes/JCV-Projects/tools/briefs/jcv-self-media-RS-33-placeholder-D3b-D5-D6-20261209.md` 第 3–7 行，讀取時 SHA `e95d050b…61e97fa`；不是本人逐字原話）。方向、生效條件、各題文字與範圍記在 [`evidence/2026-12-09-rs33-owner-placeholder-direction.json`](evidence/2026-12-09-rs33-owner-placeholder-direction.json)，`build_rs33.py` 只從這份讀日期與文字。12/09 裁示紀錄本身不改；它把 D3b、D5、D6 列為未裁，方向紀錄改由自己處理這三題。

| 題 | 方向 | 寫進候選 |
| --- | --- | --- |
| D3b 18 欄估值 | B，只當格式佔位 | pe 16、pb 1（2883）、conditional 1（6782）整欄換成 P4 `none` 分支：comparable false、quality null、sources 空、validUntil 2027-03-31、reason「格式佔位：本人 2026-12-09 方向，本期不估；同窗 EPS 與可比倍數未重建，真資料補到即以新判斷包覆蓋。」不帶 `legacyBasis`；舊 EPS、倍數、BVPS 與 `legacyBasis` 只留在 `directions-diff.json` 的 `from`。field-evidence 觀測日 2026-12-09（查核日）、效期 2027-03-31（重查點），記 `methodChange` 與方向出處 |
| D5 20 個標題 | B，只當格式佔位 | 只刪「待補研究；」，其他字不動；D3b 改 none 後合理價與空間沒有值，P4 對空值的呈現未確認 |
| D6 financial-inputs 158 欄 | B，只當格式佔位 | 只改 status 與 validUntilReason：寫讀到哪份原件哪個事實與值、11/30 後重抓紀錄（11/30 後重查組 22 欄：6781 Q3 三欄值相同、6781 Q3 營益率重抓但沒逐值比對、2327 Q3 四欄兩次未收全、其餘 14 欄尚未重抓；另 136 欄沒有這句）、來源效期未核、獨立審查未做、最早重驗點 2027-03-31、格式佔位、真資料補到即覆蓋。數值、口徑、來源、觀測日、validUntil（仍 null）都不動 |
| D7 過期 5 組 | A | 不動 |
| D4、D8 | 要上網，等本人明示 | 不碰催化、不上網 |
| R1–R3 | 本人沒裁 | 3231 轉效期、2344 轉「待核」原文、2882／2883 BVPS 口徑（M1）都不動 |

對 `cfa669b` 只動 judgment 的 18 欄估值與 20 個標題、field-evidence 18 筆估值證據、financial-inputs 158 欄的 status 與 validUntilReason；rubric、rubric-diff 逐 byte 不變，所有 `from` 不變。生成器連跑兩次逐 byte 相同。

**兩道 gate 前後（同一命令、`40628ac9` pin、Ajv 8.20.0、網路隔離、`RS_P4_REPO` 同下節）**：

| | 修前 `cfa669b` | 修後 | 差 |
| --- | ---: | ---: | ---: |
| RS-42 合計（exit） | 786（1） | 180（1） | -606（`DANGLING_MARKER` 372、`SCHEMA_TYPE` 86、`EMPTY_VALIDITY` 54、`UNKNOWN_AS_NULL` 53、`SCHEMA_ONEOF` 18、`DETERMINED_WITHOUT_SOURCE` 18、其他 5） |
| P4 judgment AJV（exit） | 554（1） | 77（1） | -477 |
| P4 rubric | PASS | PASS | |
| 正式機 `validateJudgment`（release `4a853c2f`） | FAIL 554 條 | FAIL 77 條 | 只剩催化 76、3231 轉 1 |

和試算預期（D3b -270／-477、D5 -20／0、D6 -316／0 相加）完全相同；新增錯誤 0（逐筆比對）。剩下的：D4 171／76、R1 4／1、R2 1／0、R3 4／0（RS-42／P4），歸不進任何一題的 0。收據在 SSD `tools/briefs/receipts/jcv-self-media-RS33-placeholder-20261209/`。

**檢查（網路隔離）**：`test_build_rs33.py` 71 項 OK（新增 `OwnerDirection1209Tests` 13 項：紀錄欄位與未裁題對得上、對 `cfa669b` 只動授權的葉節點與 18 筆證據且鍵受限、financial-inputs 只動 158 欄兩個鍵、D3b 是 P4 none 分支且不帶舊數字、舊 `legacyBasis` 只在 `from`、D5 只刪佔位字、D6 文字含讀到什麼／重驗點／審查未做／格式佔位且 BVPS 口徑不動、11/30 後重抓用語跟紀錄走、D4／D7／R1–R3 不動、新文字沒有待補標記、換掉日期與文字後輸出全跟著變、manifest 與 merge-log 的說明跟紀錄一致、範圍違規 21 種負件拒絕產出、D6 只中一半或形狀不對就拒絕；`Owner1209Tests` 改核 `cfa669b` 快照）；rs32 目錄全部測試 89 項 OK；`npm test` exit 0、`npm run verify:research` exit 0。審查（agy 唯讀，1 輪）在 `cc76786` 找到 2 major、3 minor：manifest `notProven` 末段因少一個 `+` 被重複拼接 5 次、日期／文字替換測試沒核日期與 manifest，另有紀錄一致性、舊數字逐個比對、證據 pointer 集合與本表 D6 摘要；都已修。

## <a id="2026-12-09-本人-d1d2d3a"></a>2026-12-09 本人 D1、D2、D3a

本人 2026-12-09（星期三）在 HA 對話逐題裁示，HA 用 hc 轉給 t9，寫成 Herdr 任務 JSM-13 的 brief（轉述原文 `/Volumes/JCV-Projects/tools/briefs/jcv-self-media-RS-33-owner-D1-D2-D3a-20261209.md` 第 3–8 行，讀取時 SHA `ab31e040…19a8ed`）。轉述寫「21:0x」，但該檔建立時間是 20:42:10 +08:00，兩者不一致，紀錄照轉述原文並註明，不自行更正。逐題原意、範圍與未裁題記在 [`evidence/2026-12-09-rs33-owner-rulings.json`](evidence/2026-12-09-rs33-owner-rulings.json)，`build_rs33.py` 只從這份讀日期與範圍。

| 題 | 本人選 | 寫進候選 |
| --- | --- | --- |
| D1 無期限例外放寬到非財 | B | 2344、3661、6446 轉：judgment 與 field-evidence 的欄位效期、4 份來源效期寫 2027-03-31；judgment 理由補一句效期依據，原 RS-54 理由一字不改；field-evidence `validUntilReason` 改引本人 12/9 D1。3231 轉有 W-A 停用裁示、R1 沒裁，維持 null |
| D2 未知格的觀測日與效期 | B | 盤點表 `sentinelPointers` 的 52 格：observedAt 2026-12-09、validUntil 2027-03-31；理由寫明「觀測日是查無原件的查核日，效期是重查點，不是原件效期」。level 0、gapStatus 未知標記、sources 空陣列不變 |
| D3a 兩欄 none 的效期 | B | 1303、3491 估值 validUntil 2027-03-31；field-evidence 觀測日 2026-12-09（離線盤點查核日）、效期 2027-03-31；理由引 1B 與本人 12/9 D3a。method、comparable、quality、sources 不動 |
| D3b–D8、R1–R3 | 本人原話「不然就留給正式環境去補齊資料」 | 不套、不做離線佔位：估值方法、催化、標題、financial-inputs、過期 5 組、3231 轉、2344 轉的「待核」原文都和 `0f6b837` 相同 |

對 `0f6b837` 只動 judgment 170 個葉節點（D1 10、D2 156、D3a 4）與 field-evidence 57 筆；financial-inputs、rubric、rubric-diff 逐 byte 不變，所有 `from` 不變。生成器連跑兩次逐 byte 相同。

**兩道 gate 前後（同一命令、`40628ac9` pin、Ajv 8.20.0、網路隔離、`RS_P4_REPO` 同下節）**：

| | 修前 `0f6b837` | 修後 | 差 |
| --- | ---: | ---: | ---: |
| RS-42 合計（exit） | 1121（1） | 786（1） | -335（`EMPTY_VALIDITY` 220、`SCHEMA_TYPE` 109、`SOURCE_VALIDITY_EMPTY` 4、`SCHEMA_ONEOF` 2） |
| P4 judgment AJV（exit） | 697（1） | 554（1） | -143 |
| P4 rubric | PASS | PASS | |

和試算預期（D1 -13／-3、D2 -312／-104、D3a -10／-36 相加）完全相同；新增錯誤 0（逐筆比對）。剩下的依未裁題分：D3b 270／477、D4 171／76、D5 20／0、D6 316／0、R1 4／1、R2 1／0、R3 4／0、D7 0／0（RS-42／P4），歸不進任何一題的 0。首錯仍是 `/directions/0/factors/轉/validUntil`（W-A）。最終 commit 上的實跑收據在 SSD `tools/briefs/receipts/jcv-self-media-RS33-owner-d1d2d3a-20261209/`。

**檢查（網路隔離，`RS_P4_REPO` 同下節）**：`test_build_rs33.py` 58 項 OK（新增 `Owner1209Tests` 10 項：紀錄欄位、對 `0f6b837` 只動 170 個葉節點與 57 筆證據且鍵受限、D1 只改效期不改觀測日且 3231 轉不動、D2 寫查核日與重查點、D3a 只動兩欄 none、未裁題與 D7 過期組不動、新文字沒有待補標記、D1 拒收有期限／缺件／倒填、換掉查核日與重查點後兩份輸出全跟著變、範圍違規 14 種負件拒絕產出；`OfflineFill1209Tests` 改核 `0f6b837`，盤點負件改配對得上的 12/09 紀錄並核擋下訊息）；rs32 目錄全部測試 76 項 OK；`npm test` exit 0、`npm run verify:research` exit 0；`git diff --check` 無輸出。

## 2026-12-09 離線盤點與未知寫法

依 HA 12/9 裁示（先只用離線語料），全程網路隔離（`sandbox-exec` 拒絕網路），沒有任何網路請求。

| 項目 | 結果 |
| --- | --- |
| 盤點表 | [`make_offline_inventory.py`](make_offline_inventory.py) 對 12/06 固定候選 `ba2f4e6` 的 120 格（20 方向 × 轉、缺、漲、估值、催化、標題）逐格列本機原件路徑、SHA-256、PDF 頁、取得時點與自載期限，產出 [`evidence/2026-12-09-rs33-offline-inventory.json`](evidence/2026-12-09-rs33-offline-inventory.json) 與人讀版 [`RS-33-OFFLINE-INVENTORY-20261209.md`](RS-33-OFFLINE-INVENTORY-20261209.md)；連跑兩次逐 byte 相同。只提交路徑、SHA、定位與短摘錄，原件全文不進 Git |
| 結論 | 已有值 11、本機有相關原件但不能補 40、無離線原件 69。本機 31 份簡報與 MOPS 公告都沒寫本件期限，非財因子又不適用 12/06 無期限例外；不能補的 40 格再拆：內容足以判級只缺期限 **0**、內容不足 **40**（判準照本人 W-A 與 RS-54 retainedGaps，RS-33 初判，未經獨立研究審查） |
| 寫進候選的改動 | 只有兩項：52 個空白轉／缺／漲改 level 0＋gapStatus pending，reason 寫離線查核結果並指向盤點格號，field-evidence 加 `offlineInventory`；3491 none 的 `comparable` 改 false（method 沒動）。估值方法、催化、標題、financial-inputs、所有 `from`、`ownerRuling`／`decidedAt`／`adopted` 都沒動 |
| 12/06 紀錄 | [`make_owner_validity_records.py`](make_owner_validity_records.py) 改讀 12/06 固定候選（git `ba2f4e6`），`decisions/2026-12-06-*` 四檔逐 byte 不變，審查請求仍綁 12/06 的 judgment SHA |
| 上網清單（未執行） | [`make_online_request.py`](make_online_request.py) 產出 [`RS-33-ONLINE-REQUEST-20261209.md`](RS-33-ONLINE-REQUEST-20261209.md)：59 項、上限 169 次 GET，依每 GET 上限格數排序；網址都取自 repo 已記錄的官方入口，不為找網址發請求 |
| 待決清單 | D1–D8 各附 A／B、建議與實跑的 gate 影響，見 SSD 收據 `tools/briefs/receipts/jcv-self-media-RS33-offline-fill-20261209/decisions/`；裁示回來前 B 選項一律不寫進候選 |
| P4 讀取路徑 | `app/jcv-courses` 在 2026-12-09（星期三）01:05 換成沒有歷史的公開快照（HEAD `9e840f1`），讀不到 pin commit，gate 會 exit 2 `P4_COMMIT_MISSING`。本輪改設 `RS_P4_REPO=/Volumes/JCV-Projects/app/jcv-courses.bak-private-20261209`（HEAD `edfbe83e3e2a`），用 `git show` 讀 `40628ac9` 的 spec、rules、兩份 schema，SHA 與 bytes 四檔都等於 `p4_handoff_pin.json`；gate、pin、檢查器都沒改。預設路徑怎麼改另案處理 |

**兩道 gate 前後（同一命令、`40628ac9` pin、Ajv 8.20.0、網路隔離）**：

| | 修前 `ba2f4e6` | 修後 | 差 |
| --- | ---: | ---: | ---: |
| RS-42 合計（exit） | 1279（1） | 1121（1） | -158 |
| SCHEMA | 350 | 297 | -53（`SCHEMA_ENUM` 52 個 level null、`SCHEMA_CONST` 1 個 3491 comparable） |
| SENTINEL | 125 | 72 | -53（`UNKNOWN_AS_NULL`） |
| TRACE | 89 | 37 | -52（`DETERMINED_WITHOUT_SOURCE`：未知不再算「已判定沒來源」） |
| VALIDITY | 338 | 338 | 0（未知格觀測日與效期照實仍空） |
| G3 | 377 | 377 | 0 |
| P4 judgment AJV（exit） | 753（1） | 697（1） | -56 |
| P4 rubric | PASS | PASS | |

新增錯誤 0（RS-42 逐筆、P4 AJV 逐筆比對）。首錯前後都是 `/directions/0/factors/轉/validUntil`，是 W-A 正確保留的拒收。剩下的都是照實保留：轉缺漲 330（未知格與有值無效期的觀測日、效期）、financial-inputs 待核標記 320、估值 282、催化 171、標題 20。

**檢查（網路隔離，`RS_P4_REPO` 同上）**：`test_build_rs33.py` 48 項 OK（新增 12 項：盤點對 12/06 固定版且格數相加、對 12/06 只動 105 個葉節點、未知格寫法與空日期、新文字沒有待補標記、3491 只改 comparable、估值方法／催化／標題未動、盤點換基準／把有值格列成未知／漏列空白格三種負件都拒絕產出、盤點引用的 repo 原件 SHA 可重算、盤點與上網清單可重產、上網入口只有兩個官方 HTTPS 主機）；rs32 目錄全部測試 66 項 OK；`test_read_r2_evidence.py` 5 項 OK；`RS_P4_GATE_REQUIRE_REAL=1 npm run test:p4-handoff-gate` 44 項 OK（Python 3.14 skip 1 jsonschema 差分，Python 3.10 skip 0）；`npm test`（node 324 項：323 pass、1 skip；python 29 OK；`MUTATION_GATE=PASS`）；`npm run verify:research` exit 0（gate 測試 skip 1、relay skip 2）；`npm run check:forecast-registry` exit 0；`git diff --check` 無輸出。收據在 SSD `tools/briefs/receipts/jcv-self-media-RS33-offline-fill-20261209/`。

## 範圍

| 做了 | 沒做 |
| --- | --- |
| RS-32 封存原件驗 SHA、複製到 `.tmp/rs32/`、離線重建 pass1 | 第 1 輪沒有連外網 |
| 第 2 輪：助理核准的 5 個公開 HTTPS GET（4 個 MOPS 2026Q3、1 個南亞 10/27 PDF） | 其餘取證批次、Moli、改 `collect.py`、估值日都未核准，沒做 |
| 第 3 輪：助理加核准的 1 個 2327 Q3 GET（不自動重試） | 逾時後沒有再抓 |
| 以 pass1 為底，併入 RS-52 五筆處置、RS-54 v2 六欄、RS-55 三欄更正 | 沒重做 40 候選；RS-55 對 3711／3443 的更正不在 20 代表股內，不收 |
| 20 方向 rubric＋judgment 候選、完整 from／to、證據定位、SHA 清單 | 沒代填 `ownerRuling`、`decidedAt`、`adopted` |
| Q7-B 範圍補登到 [OWNER-RULINGS.md](../../rotation/OWNER-RULINGS.md#q7b-scope)、三股欄位表 | 沒有把 Q7-B 缺件補成已簽；R9 未動；O6 只有南亞估值選項已由本人 12/3 裁 1B，全包 O6 最終採用未簽 |
| 12/3：南亞估值改 `none`（本人 1B）、OWNER-RULINGS 補引 P4 JC-99／JC-100（本人 2A） | 沒改南亞轉因子、另外 19 方向、pass1／R2／R3 原料；沒代填全包 `ownerRuling`／`adopted`；沒交 P4、沒合併、沒啟用續期 |
| 真實 P4 schema（pin 的 Ajv 8.20.0）、RS-42 gate、四項 npm 檢查 | 沒改檢查器、P4、pin、`collect.py` |

## 原件與重建收據

| 項目 | 結果 |
| --- | --- |
| RS-32 封存 `/Volumes/JCV-Projects/jcv-code-dev/mnt_data/jcv-archive/rs32-20261116/` | 338 檔；5 份 `SHA256SUMS` 共 48／48 OK；4 份收集 `receipt.json` 列的 218 個 wrapper／stderr／HTML SHA 全部相符 |
| 複製到工作樹 `.tmp/rs32/` | `diff -rq` 與封存完全相同；原件沒改 |
| `financial-extracted-review/` 對 repo `bytes/2026-11-16-financial-pass1/` | 11 檔逐 byte 相同（確認 preflight 說的陷阱：`-final`、`-units` 不是 repo 版） |
| 離線重建 `verify_intermediate.py` | `sourceRebuild: MATCH_REAL_CAPTURES`；158 欄已抽、8 欄缺；`--require-p4-input` exit 2（照預期拒收） |
| `verify.py`（初始骨架） | exit 0，`judgmentSchema: REJECTED_AS_EXPECTED_UNKNOWN_VALUES` |
| P4 pin `40628ac954ebaa8eb59998205f5b9aa6d8d666a8` | spec、兩份 schema、`judgment-validation.mjs` 的 SHA 與 bytes 都等於 `research/scripts/research/p4_handoff_pin.json`；basedOn `2026-10-09-c.json` SHA `52f78cfe…c4c9c` 相符 |

上面兩支 RS-32 驗證器要 `jsonschema`，本機 Python 3.14.5 沒有，改用 `/opt/homebrew/bin/python3.10`（jsonschema 4.25.0）跑；收據在工作樹 `.tmp/rs33/receipts/`，不進 Git。

## 交件 bytes

由 [`build_rs33.py`](build_rs33.py) 從 repo 內固定輸入產生，連跑兩次逐 byte 相同。5 個 pass1 檔（`judgment-skeleton.json`、`field-evidence.json`、`financial-inputs.json`、`rubric.json`、`rubric-diff.json`）每份只讀一次，SHA 與長度對上 pass1 `manifest.json` 後，解析與複製都只用那份緩衝區，對不上就拒絕產出。[`test_build_rs33.py`](test_build_rs33.py) 10 項：重建正件 1、篡改負件 3，另一項把每個 pass1 檔的第二次讀取換成竄改內容，核對每檔只讀一次、產出仍等於提交的 bytes（第 2 輪 head 的舊重建器在同一條件下會讀兩次並把竄改帶進 `judgment.json`）；12/3 加 5 項：南亞估值是 P4 `none` 分支且沒有 eps／multiple／scenario、舊數字 16.0172／240.26 只在 `directions-diff.json` 的 `from`、對 r3 head `c6b9b065` 只有南亞當期估值與其證據列變、所有 `from` 未改、OWNER-RULINGS 引的 P4 固定檔 SHA 可由 `git show` 重算。拿 r3 舊 bytes 跑前三項會失敗 3 項（負件收據 `.tmp/rs33/r4-1b2a-20261203/test-negative.log`）。公開回件由 [`read_r2_evidence.py`](read_r2_evidence.py) 寫成 [`evidence/2026-12-01-rs33-r2-readings.json`](evidence/2026-12-01-rs33-r2-readings.json) 與 [`evidence/2026-12-01-rs33-r3-readings.json`](evidence/2026-12-01-rs33-r3-readings.json)，再由重建器讀入；讀取器按固定記錄 ID 核對核准清單、`urls.txt`、`fetch-log.txt` 的完整 URL，一筆對不上就不納入，[`test_read_r2_evidence.py`](test_read_r2_evidence.py) 5 項防呆（真實 5 筆全納入、fetch-log 改 `CO_ID=9999`、`urls.txt` 改碼、多一筆未核准、第 3 輪只認 2327）。`rubric.json`、`rubric-diff.json` 與 pass1 原 bytes 相同。

| 檔案 | SHA-256 | bytes |
| --- | --- | ---: |
| `judgment.json` | `3db4393d8a02d888dc71adf7a95924eb1aec0a81b28fe771f0a218e0a103c0ed` | 95917 |
| `rubric.json` | `d0818e591691a1a2757cdd201ff1135fac2e53e5845e1e33a779a17280d1127c` | 8441 |
| `field-evidence.json` | `47f7449efd477d4f5f018dc375c034ab959a69fa6219601197bc35bfdf24514a` | 224371 |
| `directions-diff.json`（原 c → 本包，20 方向完整 from／to） | `56eec818759c4ce1249266667e6094e1157129ee0feaf6499f957b4a68eaa4c5` | 232234 |
| `rubric-diff.json` | `69cc5627cd4f8c43bacd2b969c53c9ed34dc81c23eb32772e2c90f12a2d642dc` | 10601 |
| `financial-inputs.json` | `13117ff59b9417af3e68be4d80a5119f46995e322c5cd2cdf48990effe2218bc` | 481254 |
| `rs33-merge-log.json`（併入來源、RS-52 113 筆狀態、RS-55 更正、`ownerRulingsApplied`） | `207c6c0c1ad035000e9a4fe9c098e2ed86db2600952aff6730092daf709f5ed8` | 44795 |
| `manifest.json` | `cee8a03421747b52d92bb2eb5dce61963af4954a825bd48f31134b67649704c2` | 7249 |

`SHA256SUMS` 含以上 8 檔，本身不自我雜湊。表內是 12/09 套用本人 D1、D2、D3a 後的值（同日離線盤點那一版見 git `0f6b837`，12/06 見 `ba2f4e6`，12/03 見 `0894509e`）；`financial-inputs.json`、`rubric.json`、`rubric-diff.json` 與 r3 相同。bundleId 與目錄名沿用，仍是候選。重建：

```bash
python3 -B research/docs/imap/2027-renewal/rs32/build_rs33.py --p4-repo /Volumes/JCV-Projects/app/jcv-courses.bak-private-20261209 --output .tmp/rs33/rebuild-check
diff -r .tmp/rs33/rebuild-check research/docs/imap/2027-renewal/rs32/bytes/2026-12-01-rs33-candidate
```

## 20 方向欄位盤點

**12/06 起「財」欄效期已改，以[下節](#本人-2026-12-06-裁示w-af-a無期限例外) 20 列為準；本表其餘欄位不變。** **12/09 起：表中轉／缺／漲的「無值」52 格改成 P4 未知寫法 0/pending；3491 估值 none 的 comparable 改 false。12/09 晚間依本人 D2，這 52 格是 0/pending＠2027-03-31（觀測日 2026-12-09 是查核日，效期是重查點，不是原件效期）；D1、D3a 改到的格已在表內標出。** 格式：級別／gapStatus＠validUntil；「無值」是沒有原件、值仍為 null；估值欄是 method 與數值狀態；催化是 event／dated／profitLink＠validUntil。

| id | 代表股 | 轉 | 缺 | 漲 | 財 | 估值 | 催化 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 3231 緯創 | 0.5/pending＠無效期 | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 2 | 2345 智邦 | 無值 | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 3 | 3017 奇鋐 | 無值 | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 4 | 2344 華邦電 | 0.5/outlook＠2027-03-31（本人 12/9 D1，原件未載期限視同重查點） | 0.5/outlook＠2026-11-24（星期二） | 0.5/outlook＠2026-11-24（星期二） | 1＠無效期 | pe：無值 | 無值 |
| 5 | 6213 聯茂 | 無值 | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 6 | 6442 光聖 | 無值 | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 7 | 3661 世芯-KY | 0.5/pending＠2027-03-31（本人 12/9 D1） | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 8 | 6781 AES-KY | 無值 | 無值 | 無值 | 0/opposing＠無效期（12/01 本次比對三欄未變） | pe：無值 | 無值 |
| 9 | 1560 中砂 | 0.5/pending＠2026-11-24（星期二） | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 10 | 2330 台積電 | 無值 | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 11 | 3037 欣興 | 無值 | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 12 | 1519 華城 | 無值 | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 13 | 2404 漢唐 | 無值 | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 14 | 2327 國巨 | 無值 | 無值 | 無值 | 1＠無效期（12/01 兩次重抓都逾時，補正未核） | pe：無值 | 無值 |
| 15 | 6446 藥華藥 | 0.5/outlook＠2027-03-31（本人 12/9 D1） | 無值 | 無值 | 0/opposing＠無效期 | pe：無值 | 無值 |
| 16 | 2883 凱基金 | 無值 | 無值 | 無值 | 0/opposing＠無效期（12/01 取得 Q3，尚待覆核） | pb：無值 | 無值 |
| 17 | 3029 零壹 | 無值 | 無值 | 無值 | 1＠無效期 | pe：無值 | 無值 |
| 18 | 6782 視陽 | 無值 | 無值 | 無值 | 1＠無效期 | conditional：無值 | 無值 |
| 19 | 1303 南亞 | 1＠2026-11-24（星期二）（金額待對帳） | 無值 | 無值 | 1＠無效期 | none：本人 12/3 裁 1B 本期不估；`legacyBasis` 寫撤回理由；效期 2027-03-31（本人 12/9 D3a 重查點） | true/false/false＠2026-12-31（星期四） |
| 20 | 3491 昇達科 | 無值 | 無值 | 無值 | 0/opposing＠無效期 | none：無值；效期 2027-03-31（本人 12/9 D3a 重查點） | 無值 |

合計 120 組定位都在 `field-evidence.json`（每方向 6 組）。有值的 29 組：財 20、轉 6、缺 1、漲 1、催化 1；其中**只有 5 組有 validUntil，而且全部早於 rubric 起日 2027-01-04（星期一）**：2344 缺／漲、1560 轉、1303 轉共 4 組到 2026-11-24（星期二）已過期，南亞催化到 2026-12-31（星期四）。gate 不擋過期日（P4 會標 `expiredEvidence`），所以這幾欄格式看起來合法，仍不能拿來用。12/09 晚間另有 2344、3661、6446 轉 3 組依本人 D1 寫 2027-03-31，那是原件未載期限時視同的重查點，不是原件效期；過期的 5 組本人沒裁（D7），維持原樣。

## 併入的既有處置與更正

| 來源 | 併入方式 |
| --- | --- |
| RS-52 update 3 筆 | 2344 缺、2344 漲（0.5／outlook）、1303 轉（1），值、觀測日、效期照 RS-52 原列；RS-52 逐筆提議的重驗點 2026-11-24（星期二）已過，沒有自訂新效期 |
| RS-52 withdraw 2 筆 | 1303 valuation、valuation.eps 撤回舊情境數字；`legacyBasis` 只寫撤回原因（P4 `to-legacy-score-input.mjs` 會把它讀成估值 basis），舊「EPS 16.0172 × 15 倍 ≈ 240.26 元」只留在 `directions-diff.json` 的 `from`。已核（測試 `test_no_old_numbers_outside_from`）：本包除 `from` 外沒有任何檔案含這兩個數字。處置與原件記在 field-evidence 該筆的 `withdraw`。2026-12-01 版寫「沒有改 conditional」，12/3 已被本人 1B 取代，改 `none`（見下節） |
| RS-52 await_source 113 筆 | 本輪沒有新原件，逐筆照實列在 `rs33-merge-log.json` 的 `rs52AwaitSource`，狀態碼表示截至 2026-12-01（星期二）沒有新原件 |
| RS-54 v2 | 3231／2344／3661／1560／6446 轉、1303 催化；judgment 的 observedAt 用原 `availableAt` 的台北日期，field-evidence 另外照抄精確 `availableAt`、`validFrom`，每份來源保留 `availableAt`、`fetchedAt`、`firstObservedAt`、`publishedAt`（例：6446 轉欄位 `availableAt` 2026-11-18（星期三）22:41:53 +08:00，來源擷取 2026-11-21（星期六）05:34:02 +08:00）；原件 rawRef 與 SHA 照抄 |
| RS-55 更正 | 2344 缺定位改 p.21、p.29–30；2344 漲定位縮到 RS-55 核到的 p.21；1560 轉理由改成「單一最大客戶」口徑、砂輪定位改 p.12 |
| RS-33 提案 | RS-54 的 0.5 欄沒有 gapStatus；本包提 3231／3661／1560＝pending、2344 轉／6446＝outlook，依據寫在 field-evidence 的 `gapStatusProposal`，需獨立研究審查 |

**南亞轉因子的金額分兩筆記，不選定**（field-evidence `/directions/18/factors/轉` 的 `amountReadings`）：

| 讀數 | 原件 | 來源時間 | 覆核狀態 |
| --- | --- | --- | --- |
| 84.2 億元 | 2026-10-27（星期二）簡報，SHA `14de2446906f8f86ccc0683bbbcebd4edaabd342fe7390b4cb7f618269b693c2`，PDF p.10「電子材料增加84.2*億元」 | RS-52 取得 2026-11-21（星期六）03:11:51 +08:00；第 2 輪重抓 2026-12-01（星期二）02:47:08 UTC，SHA 相同 | 第 2 輪唯讀複審已獨立讀回同頁 84.2 與星號註「自結數，尚未經會計師查核」；**差異成因待對帳** |
| 84.0 億元 | 2026-11-18（星期三）簡報，SHA `ea74c4d95b399c0b987873807f0775cf481ed4112b1ec1f8e6e83b6b38d8f428`，PDF p.10–12 | RS-54 擷取 2026-11-21（星期六）05:26:34 +08:00 | RS-55 獨立覆核相符（2026-11-21（星期六）06:47:07 +08:00） |

級別 1、效期 2026-11-24（星期二）照 RS-52 原處置，沒有延長；judgment 的理由兩個數字並列，沒有改成任何一個。merge log 與 field-evidence 的 `rs55` 只對 RS-55 真正覆核的 11/18 原件記 verified，10/27 原件記 `not-reviewed-rs55-checked-a-different-original`。

用既有兩份原件對帳（`amountReadings` 第三筆 `reconciliation-observation`）：兩份第 10 頁版面相同，10/27 版數字帶星號並註「自結數，尚未經會計師查核」，11/18 版沒有這個註記；營業利益增額 69.5→69.3、電子材料 84.2→84.0、前三季營業利益增額 310.4→310.2、前三季電子材料 278.8→278.7（億元），權益法投資收益等其餘數字相同。看起來像自結數換成核閱數，但 11/18 原件沒寫明修正原因，所以成因列 `cause-unconfirmed`，兩筆都留，不選。

## 第 2、3 輪取證收據（核准的 6 個 GET）

`curl -q --proto '=https' --fail-with-body --max-time 60 --connect-timeout 20`，不跟轉址、不帶憑證，每次間隔 2 秒。原件、headers、stderr、`urls.txt`、`fetch-log.txt` 在工作樹 `.tmp/rs33/r2-public-evidence/`（不進 Git）；讀取紀錄 [`evidence/2026-12-01-rs33-r2-readings.json`](evidence/2026-12-01-rs33-r2-readings.json) 以 `/usr/bin/python3` 3.9.6 產生（只有它有 PyMuPDF 可讀 PDF 頁）。財報抽數沿用 RS-32 `extract_financial.extract_fact`，只收報表標題對、合併範圍對、單季 context 唯一的 fact。

| 網址 | 取得（UTC） | HTTP／curl | 原件 SHA-256 | 讀到什麼 | 可用 |
| --- | --- | --- | --- | --- | --- |
| MOPS t164sb01 `CO_ID=2883&SYEAR=2026&SSEASON=3&REPORT_ID=C` | 2026-12-01（星期二）02:46:49 UTC | 200／0 | `5378a3edf8a786adbf6d2279c96687665c67a809d4ca02255c49ffe8837ca2b5` | 「2883 2026Q3 Financial report」，合併；淨收益 29,781,104,000 元、本期淨利 10,492,417,000 元、EPS 0.62 | 是 |
| 同上 `CO_ID=2882` | 2026-12-01（星期二）02:46:55 UTC | 200／0 | `2097eb29f1c55dd90cb266c193a835d7f05e28977a98e61ddd8d9c3baea1befd` | 「2882 2026Q3 Financial report」，合併；淨收益 75,327,525,000 元、本期淨利 28,842,241,000 元、EPS 1.99。Big5 解碼有 6 個無法辨識的 byte，不在抽到的數字欄 | 是 |
| 同上 `CO_ID=6781` | 2026-12-01（星期二）02:45:42 UTC | 200／0 | `25a2c5aa7053d46d994c1e8fdb95fbf3170c98018a29fe70c16a1afe6aa53c72` | 營益 1,285,156,000 元、營收 5,234,408,000 元、EPS 12.50；本次比對這三欄與 11/16 抽數相同，其他欄位沒比 | 是（只當三欄比對） |
| 同上 `CO_ID=2327` | 2026-12-01（星期二）02:45:47 UTC | 200／**28** | `cb6197e1256db47186e9546924ec29ab3e9391f56113f7c141b8f1cfd51132e0`（不完整） | 第 2 輪 60 秒逾時，只收到 925,780 bytes | **否，待查** |
| `https://www.npc.com.tw/npcfile/public/report/premat/20261027091430748.pdf` | 2026-12-01（星期二）02:47:08 UTC | 200／0 | `14de2446906f8f86ccc0683bbbcebd4edaabd342fe7390b4cb7f618269b693c2`，與 RS-52 原件相同 | 15 頁；p.10「營業利益增加新台幣69.5*億元，主要是電子材料增加84.2*億元。」 | 是，但金額仍待對帳 |

四個 MOPS 回件都沒有 `Location` header，不是重導或登入頁。MOPS 回件是 curl 原始 bytes，RS-32 是 Moli 渲染 HTML，兩者表示法不同，SHA 不能互比；6781 靠抽出的數字比對。第 3 輪 2327 單次 GET：`curl -q --proto '=https' --fail-with-body --max-time 90 --connect-timeout 20`，2026-12-01（星期二）03:05:35 UTC 開始，HTTP 200、curl exit 28，90 秒只收到 1,343,572 bytes，SHA `eea0572f7c031cfdafc3c3d0f259fc48a6f387d9da94ccdeb131674c0052728f`（不完整）。依核准不自動重試，**仍待查**、沒併入；原件在 `.tmp/rs33/r3-public-evidence/`，沒覆寫第 2 輪逾時收據。

**BVPS 用已收財報核過，仍保持 null。** 2882、2883 原件 2026-09-30（星期三）期末、無 dimension 的 fact 都抽得到：歸屬母公司權益 2882 為 1,138,657,662,000 元、2883 為 503,149,187,000 元；股本 2882 為 162,025,102,000 元、2883 為 185,567,549,000 元；特別股股本 2882 為 15,333,000,000 元、2883 為 15,821,424,000 元；庫藏股數與預收股本約當股數都是 0。缺的是期末普通股流通股數的直接 fact：要換算得假設每股面額，特別股權益是否只含股本也沒拆，跟歷史 Q2「參考淨值」的口徑同樣沒驗明。這些數字記在 `financial-inputs.json` 兩家 BVPS 欄的 `bvpsComponents`，狀態 `Q3_REPORT_OBTAINED_BVPS_NOT_DERIVED`，不再寫「未取得指定財報」。

**併入候選的只有**：2882、2883 的 2026Q3 淨收益、本期淨利、EPS 共 6 欄；2883 財因子依金融業雙條件改成 0／opposing（Q2→Q3 淨收益 38,453,989,000→29,781,104,000 元、本期淨利 16,755,995,000→10,492,417,000 元，兩者都下降）；6781、2327 在 `financial-inputs.json` 各 Q3 欄加 `post1130Recheck` 紀錄（2327 列兩次嘗試）。`rs33-merge-log.json` 的 RS-52 原處置照舊，只把本輪狀態改實：2883 財「本輪 Q3 財報已收、已併入，覆核與 RS-52 要的 Q1／Q2 重查未做」，6781 財「本次比對三欄未變」，2327 財「兩次重抓都逾時」，其餘財因子「RS-32 已取 Q2／Q3，RS-52 要的重查未做」。

## 驗收結果

第 3 輪收據在工作樹 `.tmp/rs33/receipts-r3/`（不進 Git）；第 1、2 輪在 `.tmp/rs33/receipts/`、`.tmp/rs33/receipts-r2/`。

**12/3 登記 1B、2A 後重跑**（收據在工作樹 `.tmp/rs33/r4-1b2a-20261203/`，不進 Git）：

| 檢查 | 結果 |
| --- | --- |
| 重建兩次 `build-a`、`build-b` | `diff -r` 相同；複製到候選目錄後 `shasum -a 256 -c SHA256SUMS` 8 檔全 OK |
| RS-42 gate（同下方指令） | **exit 1**，共 1379 處、11 種問題：SCHEMA 370、SENTINEL 125、VALIDITY 418、TRACE 89、G3 377；INTEGRITY、P4RULE、G1、G2 仍 0。比 r3 少 12 處，全是南亞估值拿掉 null 數值、待補字樣與 comparable null。南亞估值剩 5 處：SCHEMA_ONEOF（最接近 none 分支）、`validUntil` 型別、judgment 與 field-evidence 的空效期／觀測日，都是沒有效期依據造成，不造日期 |
| 真實 P4 收件程式（pin `judgment-validation.mjs`＋Ajv 8.20.0） | rubric：Ajv 通過、`validateRubric` PASS。judgment：Ajv 773 個錯誤（r3 783）、`validateJudgment` 仍丟 TypeError |
| `RS_P4_GATE_REQUIRE_REAL=1 npm run test:p4-handoff-gate` | exit 0，44 項，skip 1（Python 3.14.5 沒有 jsonschema）；Python 3.10 重跑 44 項 skip 0 |
| `test_build_rs33.py`／`test_read_r2_evidence.py` | exit 0，10 項／5 項 |
| `npm test` | exit 0（node 324 項：323 pass、1 skip；python 29 OK；`MUTATION_GATE=PASS`） |
| `npm run verify:research` | exit 0；gate 測試 skip 1、relay 測試 skip 2 |
| `npm run check:forecast-registry`、`git diff --check` | exit 0，`VALID append-only registry history: 0 forecast(s)`；diff-check 無輸出 |

以下是 2026-12-01 第 3 輪的紀錄，留作歷史：

| 檢查 | 結果 |
| --- | --- |
| RS-42 gate `RS_P4_REPO=/Volumes/JCV-Projects/app/jcv-courses python3 -B research/scripts/research/check_p4_handoff.py --package research/docs/imap/2027-renewal/rs32/bytes/2026-12-01-rs33-candidate` | **exit 1**，第一行「擋下（exit 1）：P4 會拒收或包內不一致，共 1391 處、11 種問題」。SCHEMA 374、SENTINEL 128、VALIDITY 418、TRACE 90、G3 381；INTEGRITY、P4RULE、G1、G2 都是 0（2883 財因子 0 與同包財務輸入一致）。歷史：第 2 輪 1395、第 1 輪 1425、pass1 1830 處 |
| 真實 P4 收件程式（pin 的 `judgment-validation.mjs`＋Ajv 8.20.0，`.tmp/rs33/p4-pin/` 唯讀副本離線跑） | rubric：Ajv 通過、`validateRubric` PASS。judgment：Ajv 783 個錯誤、`validateJudgment` 丟 TypeError（歷史：第 1 輪 784，pass1 808） |
| `RS_P4_REPO=… RS_P4_GATE_REQUIRE_REAL=1 npm run test:p4-handoff-gate` | exit 0，44 項，skip 1（jsonschema 差分，Python 3.14 沒裝） |
| 同上改用 Python 3.10（有 jsonschema） | exit 0，44 項，skip 0 |
| `RS_P4_REPO=… python3 -B research/docs/imap/2027-renewal/rs32/test_build_rs33.py` | exit 0，5 項（重建正件 1、篡改負件 3、只讀一次 1） |
| `python3 -B research/docs/imap/2027-renewal/rs32/test_read_r2_evidence.py` | exit 0，5 項 |
| `npm test` | exit 0（node 323 pass、1 skip；python 29 OK；`MUTATION_GATE=PASS`） |
| `npm run verify:research` | exit 0；內含 gate 測試同樣 skip 1、relay 測試 skip 2 |
| `npm run check:forecast-registry` | exit 0，`VALID append-only registry history: 0 forecast(s)` |

拒收只停在候選，不稱確定版。gate exit 0 也只代表格式，採用還要獨立研究審查、Codex 規則審查與本人簽核。

**Python 3.14 未覆蓋項**：RS-42 第 2 輪 minor 指出，3.14 起 `Path.exists()` 遇 `OSError` 直接回 False，「P4 repo 無權限」負件即使拿掉 `except OSError` 也會過。本機用 Python 3.10 重跑同一組 44 項全部通過，算有相容 runner 補驗；CI 用的版本由 CI 收據為準。jsonschema 差分在 3.14 跑不到，同樣由 3.10 補跑。

## 缺件與對 P4 第二段的影響

| # | 缺什麼 | 影響 |
| --- | --- | --- |
| M1 | 2883、2882 的 2026Q3 BVPS：財報已收，期末普通股流通股數與同口徑沒驗明 | 2883 PB 估值與 2882 同業 BVPS 仍無法算 |
| M2 | 2327 的 11/30 後重查（第 2、3 輪都逾時）；6781 只比對了三欄 | 2327 財因子仍是 11/16 快照 |
| M3 | ~~全部 20 個財因子的來源效期~~ 12/06 依本人 F-A＋無期限例外補上 2027-03-31；financial-inputs 166 欄效期仍是 null（未授權批量改） | 財因子不再因效期被拒；JSM-14 分支依本人 12/09 方向 D6 把 158 欄的狀態與效期理由改成具體陳述（格式佔位），G3 不再擋這 158 欄 |
| M4 | 轉 14、缺 19、漲 19 欄沒有本輪原件；RS-52 await_source 113 筆同樣沒到；12/09 離線盤點本機也沒有可用原件 | 12/09 起寫成未知（level 0＋pending）；12/09 晚間依本人 D2 寫查核日 2026-12-09 與重查點 2027-03-31，兩道 gate 不再因這 52 格的空日期擋件，但內容仍沒有原件，P4 採用時是未知 |
| M5 | 20 方向估值：四季 EPS 重建、同日倍數、可比性；RS-54 `valuation-context.json` 的同窗基準與 EPS 重建未做；18 欄估值效期仍空；JSM-14 分支依本人 12/09 方向 D3b 改成 none 格式佔位（條件生效） | 18 欄估值不可用（格式佔位不是估值）；若最後仍缺，只能走合規 `none` 分支並附理由，但 pe→none 的 method 變更要另審。1303 已依本人 1B 改 `none`，3491 原本就是 `none`；兩者 12/09 晚間依本人 D3a 寫重查點 2027-03-31 |
| M6 | 19 方向 2027Q1 具名催化（法說、財報日、具名事件、獲利連結） | 催化旗標沒有未知哨兵，必須有本輪查核原件才能填 false |
| M7 | 12/09 之前就有效期的 5 組全早於 2027-01-04（星期一）（D7 本人未裁） | 使用前全部要重驗 |
| M8 | headlineTemplate、EPS window、scenario 名稱仍沿 pass1 的待件字樣 | JSM-14 分支：標題依 D5 刪佔位字，EPS window／scenario 隨 D3b 改 none 一起拿掉；研究完成後仍要重寫 |
| M9 | 1303 轉 84.2／84.0 億元差異成因 | 兩筆已各自讀回；成因要公司說明或其他原件才能證實 |
| M10 | 獨立研究審查（Claude）與規則綁定審查（Codex）、全包 `ownerRuling`／`adopted`、R9、Q7-B exact 綁定（12/3 只裁了 O6 南亞估值選項與 P5 補引） | P4 採用鏈前提，研究層不代辦 |

## 公開取證清單

**狀態**：第 2 輪只核准並執行了 A 批的 4 個 Q3 網址與 I 批的 10/27 PDF（見上方收據）。A 批 Q2 用已驗封存；其餘批次、Moli、改 `collect.py`、估值日都未核准，沒有執行。第 3 輪另核准 2327 Q3 單次 GET，仍逾時；再抓要另送核准。

cwd 一律 `/Volumes/JCV-Projects/app/jcv-self-media-rs33`；只讀 repo 內 seeds 與公開 HTTPS，只寫工作樹 `.tmp/rs32/` 或 `.tmp/rs33/` 全新子目錄，不用登入、金鑰或付費 API。本機 Moli 1.1.28 在 `/Users/chenkuichen/.local/bin/moli`，`--help` 沒有任何金鑰或登入選項；公開頁不需金鑰才列入。

**先決條件**：[`collect.py`](collect.py) 第 15 行寫死 `MOLI = '/home/chenkuichen/.local/bin/moli'`（開發機路徑），mac-mini 上不存在。建議改成 `MOLI = os.environ.get('RS_MOLI', '/home/chenkuichen/.local/bin/moli')`，再以 `RS_MOLI=/Users/chenkuichen/.local/bin/moli` 執行；預設值不變，`test_collect.py` 不受影響。**本票未改，待核准。**

| 批 | 指令（核准且路徑修好後執行） | 數量 | 輸出 | 要補的欄位 |
| --- | --- | ---: | --- | --- |
| A 財報補正 | `RS_MOLI=/Users/chenkuichen/.local/bin/moli python3 -B research/docs/imap/2027-renewal/rs32/collect.py --group financial --codes 2883 2882 6781 2327 --periods 2026Q2 2026Q3 --output .tmp/rs32/financial-after1130` | 8 | `.tmp/rs32/financial-after1130/` | M1、M2 |
| B 2027Q1 法說日曆 | `… collect.py --group calendar --output .tmp/rs32/q1-calendar-first` | 63 | `.tmp/rs32/q1-calendar-first/` | M6 |
| C 公司揭露頁重取 | `… collect.py --group company --output .tmp/rs32/company-20261201` | 21 | `.tmp/rs32/company-20261201/` | M4、M6 |
| D 公司 IR 重取 | `… collect.py --group ir --output .tmp/rs32/ir-20261201` | 8 | `.tmp/rs32/ir-20261201/` | M4、M6 |
| E 四季 EPS 第一季 | `… collect.py --group financial --periods 2026Q1 --output .tmp/rs32/financial-q1-support` | 21 | `.tmp/rs32/financial-q1-support/` | M5 |

A～E 的完整網址已用 `--plan` 展開（不連網、不寫檔），存在 `.tmp/rs33/plan/*.json`。例：A 批是 `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=<2883|2882|6781|2327>&SYEAR=2026&SSEASON=<2|3>&REPORT_ID=C`；B 批是 `https://mops.twse.com.tw/mops/web/t100sb02_1?firstin=true&step=1&TYPEK=all&co_id=<代號>&year=116&month=<01|02|03>`。

下列入口不在現有 seeds，要先加 seeds 或改用公開 HTTPS，屬新增範圍，一樣待核准：

| 批 | 入口 | 數量 | 輸出 | 要補的欄位 |
| --- | --- | ---: | --- | --- |
| F 2025Q4 財報 | `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=<代號>&SYEAR=2025&SSEASON=4&REPORT_ID=C`，先定實際需要 EPS 的公司 | ≤21 | `.tmp/rs32/financial-2025q4/` | M5；年度 EPS 減前三季 EPS 不能直接當單季 EPS，分子與加權股數口徑另定 |
| G 重大訊息 | MOPS 歷史重大訊息列表（t05st01），21 家 × 115 年 11、12 月；確切查詢參數加進 seeds 後以 `--plan` 送核 | 42 | `.tmp/rs33/official-evidence/` | M4、M6 |
| H 同日倍數 | `https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=<YYYYMMDD>&selectType=ALL&response=json`；估值日 D 待助理指定 | 1／估值日 | `.tmp/rs33/official-evidence/` | M5 |
| I 南亞簡報 | 10/27 PDF 第 2 輪已取；11/18 PDF 用 RS-54 已驗原件，後續重驗時才重抓 | 0 | 無 | M9 |

H 只需 TWSE：唯一 TPEx 代表股 3491 原 method＝none。F 用的 `mopsov.twse.com.tw` 已在 `ALLOWED_HOSTS`，但 seeds 沒有 2025Q4，要加 seeds；H 的 `www.twse.com.tw` 不在 `ALLOWED_HOSTS`，加入算改 `collect.py`。G 先用 RS-54 已有的 19 家 11 月 `ajax_t05st01` 回件，再展開差額精確網址送核。都需一併核准；不改的話改用 `curl -q --proto '=https' --fail-with-body --output <新檔> '<核准網址>'`，不自動跟隨轉址。每份原件與失敗收據分開留，記 HTTP 狀態、取得時間、原件 SHA、頁碼或表頭；空頁、錯季、錯公司列缺件，不判 false。

Q7-B 期末股本（TWSE `t187ap03_L`）要 2026-12-31（星期四）之後才有意義，不在本次清單。

## <a id="q7-b-三股原件欄位表"></a>Q7-B 三股原件欄位表

已簽的只有範圍（見 [OWNER-RULINGS.md#q7b-scope](../../rotation/OWNER-RULINGS.md#q7b-scope)）。下表對準 P4 草稿 `docs/specs/imap/2026-11-18-q7b-r9-signing-draft.json` 的 `targets[*]` 與 `targets[*].legalWindow`：`targets[0]`＝方向 1／3231、`targets[1]`＝方向 3／3017、`targets[2]`＝方向 11／3037。固定原文讀 P4 commit `c938b562bfdbe75b2ef4dbd1c7af677efef16db3`（引入此檔的 JC-78）；檔案 SHA-256 `c4135057dc077870e585b916f421e721d94197e18b3831c4ed3bc97df558de5d`、30418 bytes，與 legal-window-candidate.json 引用的 `968123e648c455639fadaecc30a411d4dbf00726` 版本及本機 P4 HEAD 相同。沒改 P4。類別與法源沿用既有 [legal-window-candidate.json](../../../../improvement/portable/q7b/legal-window-candidate.json)（SHA `dd08af62df521c4cb989ebdf26c7ced9c56d333d91a687d2e11e3573fd5e0994`）的官方原件。

| 欄位 | 3231 緯創（方向 1） | 3017 奇鋐（方向 3） | 3037 欣興（方向 11） | 狀態 |
| --- | --- | --- | --- | --- |
| `targets[i].legalWindow.companyCategory` | 本國一般上市 | 本國一般上市 | 本國一般上市 | 有官方原件（TWSE 公司基本資料、每日收盤行情、簡稱命名原則） |
| `targets[i].legalWindow.officialRuleRef` | 證券交易法 36 I①／II、特殊適用範圍辦法 3④與 4、行政程序法 48 | 同左 | 同左 | 有官方原件，SHA 見 legal-window-candidate.json |
| 實收資本額（2026-11-18（星期三）出表；草稿沒有對應欄，供 exception 判斷） | 34,298,422,500 元，高於 100 億 | 3,926,701,070 元，低於 100 億 | 16,412,915,960 元，高於 100 億 | 期末 2026-12-31（星期四）股本缺原件 |
| `targets[i].legalWindow.exception` | null | null | null | 缺：期末股本、115 年度申報公告、逐股展延 |
| `targets[i].expectedQuarter`（研究層提案） | 2026 年度財報（115 年度，期末 2026-12-31（星期四）） | 同左 | 同左 | 待 P4 schema 決定標記寫法（年度或 2026Q4） |
| `targets[i].carriedFromQuarter`（研究層提案） | 2026Q3 | 2026Q3 | 2026Q3 | 與 JC-99 A「暫用 2026Q3」一致；仍待 exact 附件 |
| `targets[i].legalWindow.statutoryDeadlineDate` | null；試算 2027-03-16（星期二） | null；試算 2027-03-31（星期三） | null；試算 2027-03-16（星期二） | 依期末股本二選一，未確定 |
| `targets[i].legalWindow.originalFrom`／`originalUntil`（Asia/Taipei，試算） | 2027-03-17（星期三）00:00 至 2027-03-19（星期五）23:59:59.999 | 2027-04-01（星期四）00:00 至 2027-04-03（星期六）23:59:59.999 | 2027-03-17（星期三）00:00 至 2027-03-19（星期五）23:59:59.999 | 期末股本跨過門檻就換另一支；不是可用期限 |
| `targets[i].legalWindow.calendarRef` | JC-54 `2027.json` SHA `96e176cbfe07092069095ff845366b6264f9d617ede03733ccc4bc0522228522`（O5 簽內容方向，尚未 adopted）；TWSE 116 年休市表 SHA `275ba8cb…` | 同左 | 同左 | 兩個試算日都不在休市表；申報公告與臨時措施待查 |
| `targets[i].legalWindow.oldAEventRegisterRef`／`oldARef` | 研究層沒有這份原件 | 同左 | 同左 | 缺：屬 P4／維運，由 Assistant 協調 |
| `targets[i].bundleId`／`judgmentRef`、`legalWindow.effectiveFrom`／`effectiveUntil` | 無 | 無 | 無 | 未簽，不填 |

## 已有裁示（只附出處，不代填）

| 裁示 | 出處 | 本包處理 |
| --- | --- | --- |
| 2027 跨年重審 O1～O5「全部照建議簽」，2026-11-17（星期二）約 20:25，Assistant 選項卡 | `/Volumes/JCV-Projects/對話紀錄/jcv-self-media/03-任務清單（到11-25清晨）.md` 第 322–323 行（SHA `3e5192e0…`） | `rubric.ownerRuling` 保留 `PENDING_OWNER_RULING`；這段是內容方向，不是新裁示 ID，也不涵蓋 O6 |
| Q7-B 範圍，2026-11-17（星期二）約 22:3x | 同檔第 328 行；已補登 OWNER-RULINGS | 只登範圍，exact 綁定未簽 |
| JC-99 A（年報季暫用 2026Q3＋寬限 3 天）、JC-100 A（四欄代理值），原選項時間 2026-11-21（星期六）10:20 台北 | 同檔「追加（2026-11-21（星期六）10:3x）」；P4 `dd2ef0a3f56bdf33edda6f3a12107b1777a256ae` 兩份 signing-draft 的「本人裁示紀錄」 | 本包只在 Q7-B 表引用 JC-99 A。2026-12-01 版寫「P5 是否另補登仍待確認」，12/3 本人選 2A 後已補引到 [OWNER-RULINGS.md](../../rotation/OWNER-RULINGS.md#p4-jc99-jc100-cite)；P4 仍是原始紀錄，不重簽、不替任何股票填值 |
| O6 南亞估值選項 1B（本期不估）、P5 補引 2A，2026-12-03（星期四）22:1x 台北，HA 代問 | `/Volumes/JCV-Projects/tools/prod-requests/jcv-self-media-open-pr-20261203.md` 第 25–27 行 | 見下節；沒有準確分鐘、秒或裁決 ID |
| D3b、D5、D6 照 B 只當格式佔位（12/11 12:00 前沒改方向才生效）、D7 照 A、D4／D8 等明示，2026-12-09（星期三）21:0x HA 轉 t9 | `/Volumes/JCV-Projects/tools/briefs/jcv-self-media-RS-33-placeholder-D3b-D5-D6-20261209.md` 第 3–7 行；[`evidence/2026-12-09-rs33-owner-placeholder-direction.json`](evidence/2026-12-09-rs33-owner-placeholder-direction.json) | 見[上節](#2026-12-09-本人方向d3bd5d6-格式佔位)；只在 JSM-14 分支，未併入；轉述不是逐字原話；沒登錄 P4 |
| D1、D2、D3a 選 B；D3b–D8、R1–R3 交正式環境，2026-12-09（星期三）HA 對話，HA hc 轉 t9 | `/Volumes/JCV-Projects/tools/briefs/jcv-self-media-RS-33-owner-D1-D2-D3a-20261209.md` 第 3–8 行；[`evidence/2026-12-09-rs33-owner-rulings.json`](evidence/2026-12-09-rs33-owner-rulings.json) | 見[上節](#2026-12-09-本人-d1d2d3a)；轉述不是逐字原話，時間只到「21:0x」且與轉述檔建立時間不一致；沒登錄 P4 |

## <a id="本人-2026-12-03-裁示1b2a"></a>本人 2026-12-03 裁示（1B、2A）

原件：HA 在本人對話代問 #116 兩題後回傳「1B、2A」，記在 `/Volumes/JCV-Projects/tools/prod-requests/jcv-self-media-open-pr-20261203.md` 第 25–27 行（RS-33 讀取時 SHA-256 `6e1986360a754fc3462c3c889c398442db4f5691f2106cae4010d290d991df6d`）。時間只到台北 2026-12-03（星期四）22:1x，沒有準確分鐘、秒或裁決 ID，不自造。原件本身寫明「不等於批准 #116 合併、交 P4 或啟用續期」。

| 題 | 本人選 | 本包怎麼處理 | 沒有做的事 |
| --- | --- | --- | --- |
| 1 O6 南亞估值 | B 本期不估 | `judgment.json` `/directions/18/valuation` 照 P4 `none` 分支：`method` none、`comparable` false（P4 schema 固定值，RS-42 gate 也要求「none＋comparable false＋reason」）、`quality` null、`sources` []、`validUntil` null、`reason` 寫本期不估與裁示時間、`legacyBasis` 寫 RS-52 撤回原因；拿掉 eps／multiple／scenario 待補殼。field-evidence 該列 status 改 `OWNER_O6_1B_NONE_THIS_PERIOD_RS52_OLD_SCENARIO_WITHDRAWN`，`methodChange` 記 conditional→none、裁示來源與「取代 12/1 版「沒有改 method」」；merge log 加 `ownerRulingsApplied`；manifest `notProven` 改寫。`directions-diff.json` 只有南亞的 `to` 變，20 個 `from` 與 r3 逐字相同 | 沒寫零元、沒填 EPS／倍數／合理價、沒算新價、沒復活舊數字；`validUntil` 沒有依據就留 null，gate 照實擋。沒改南亞轉因子、另外 19 方向、財務輸入與 rubric。沒代填全包 `ownerRuling`／`adopted`、R9、Q7-B exact 綁定 |
| 2 P5 紀錄 | A 補一筆引用 | [OWNER-RULINGS.md#p4-jc99-jc100-cite](../../rotation/OWNER-RULINGS.md#p4-jc99-jc100-cite) 分「P4 原裁示」與「這次准 P5 補引」兩段，附 P4 固定 commit、兩檔路徑、SHA、行號與逐字原文；測試用 `git show` 重算 SHA | 不重簽、不重設規則、不改 P4、不新增裁示編號；不據此替任何股票填代理值、期限或生效日 |

整包證據問題**沒有**因此解除：M1～M10 仍在，gate 仍拒收。

## <a id="本人-2026-12-06-裁示w-af-a無期限例外"></a>本人 2026-12-06 裁示（W-A、F-A、無期限例外）

原件：HA 卡 `/Volumes/JCV-Projects/tools/prod-requests/jcv-self-media-RS-33-HA-message.md` 第 56–72 行「本人裁示（2026-12-06 03:5x 台北，HA 對話選項，本人親選）」（RS-33 讀取時 SHA-256 `f837954a0929eca8795885b4e9a0d3cfb655c14d8ed54e7b23c508de1ad15137`）；選項原稿 `tools/briefs/receipts/jcv-self-media-RS33-A-validity-20261206/`。時間只到 03:5x，原話是 HA 轉述。依 §4.5 落成候選側紀錄 [`decisions/`](decisions/README.md)（`owner-ruling/1` 3 筆、`imap.proposal/v1` 60 筆（照 P4 `directionChanges` 欄位，sources 整個陣列一筆）、葉節點明細、審查請求），**沒有登錄 P4、沒有簽核**。

| 裁示 | 本包處理 | 不做的事 |
| --- | --- | --- |
| W-A：3231「轉」要 S1、S2、S3 | S1＝rs54 v2 緯創法說簡報 `3231-deck-20261111m003`（SHA `e5b57e6c…1f51d`，p.4–6）在；S2 同期伺服器出貨、S3 同期可分離伺服器營益都缺 → 停用。judgment 該欄與 `0894509e` 逐字相同（0.5、gapStatus 原值、`validUntil` null）；field-evidence 該列加 `ownerRuling.requiredSources` | 不改級、不解除 gapStatus；未來法說公告不算 S2／S3。已持有的 2026Q3 合併季報本地讀過，沒有營運部門附註或伺服器營益拆分，不能當 S3 |
| F-A：原 20 方向「財」R=2027-03-31，含當日 | 逐欄 `validUntil=min(各必要原件到期日, R)`。必要原件：一般公司 Q2／Q3 合併單季營業利益；2883 Q2／Q3 淨收益與本期淨利（同季兩項共用一份原件）。缺件、讀回未過、指紋不同、已知未解更正、結果早於觀測日都停用 | 不改 financial-inputs 166 欄、2882、EPS／BVPS／估值、其他因子、等級或 gapStatus；「已核為最新版本」本人沒列為必要，不當第四條裁示 |
| 新例外：原件沒寫期限→到期日視同 R | 只用在上面 20 欄的必要原件；40 份原件都沒寫期限，都取 R | 不外推到沒有 R 的欄位 |

**原件逐筆讀回**：[`read_fin_originals.py`](read_fin_originals.py) 在網路隔離沙箱讀工作樹 SSD 上的本地原件（RS-32 `.tmp/rs32/financial-first/`、第 2 輪 `.tmp/rs33/r2-public-evidence/`），42 個必要事實、40 份原件都通過 SHA、RS-32 wrapper SHA、報表標題、合併口徑與 `extract_fact` 重抽值核對。期限分三態：找以本報告為主詞、帶期限動詞的子句，先剔除發布日、準則生效等固定句型；剩下的候選句若另有主詞（租約、合約、揭露之…）或讀不出唯一日期＝無法確認（該季停用），乾淨且唯一日期＝明載（記定位與原件 SHA，較早就取早）；沒有候選句時，只有 SHA 列在 [`evidence/2026-12-06-rs33-fin-originals-no-term-attestation.json`](evidence/2026-12-06-rs33-fin-originals-no-term-attestation.json) 的原件才算已核未載，未知原件一律無法確認。這份清單綁定本批 40 份原件 SHA：執行者全文掃描沒有候選句，且父端 Codex 7429284c 審查原文（verdict.md 第 19 行，SHA `6db7f708…cbfe`）逐份覆核結論為「40 份均未見財報本身明載效期」。40 份都是已核未載（2327、3491 的營運總部證明文件、2330／6442 的合約、2344 的避險期間不算本件期限）。結果存在 [`evidence/2026-12-06-rs33-financial-originals-readback.json`](evidence/2026-12-06-rs33-financial-originals-readback.json)，`build_rs33.py` 只讀這份已提交紀錄；效期、理由與逐季 `documentUntil` 出自同一份推導，缺件或未核的那一季不給來源效期。repo 內沒有任何已知未解的財報更正（`KNOWN_CORRECTIONS_UNRESOLVED` 為空）。2327 在 12/01 兩次重抓逾時，是沒能比對最新版，不是已知更正，依裁示照套 R；這點請審查注意。

| 方向 | 代表 | 口徑 | 必要事實（期別／指標，原件 SHA 前 12 碼，定位） | 觀測日 | 兩期原件到期（讀回結論） | 採用界限 | 財 `validUntil` |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | 3231 緯創 | 一般營業利益 | 2026Q2 operatingProfit `c513fc0bcd7d` `"From20260401To20260630"`；2026Q3 operatingProfit `0d0fb44a4a1a` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 2 | 2345 智邦 | 一般營業利益 | 2026Q2 operatingProfit `b20d15c237ea` `"From20260401To20260630"`；2026Q3 operatingProfit `e2de69d5fbf6` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 3 | 3017 奇鋐 | 一般營業利益 | 2026Q2 operatingProfit `d8c0068b9ec2` `"From20260401To20260630"`；2026Q3 operatingProfit `48e94c527716` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 4 | 2344 華邦電 | 一般營業利益 | 2026Q2 operatingProfit `b7bd3f7dd609` `"From20260401To20260630"`；2026Q3 operatingProfit `cdb1cbe91a50` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 5 | 6213 聯茂 | 一般營業利益 | 2026Q2 operatingProfit `69c85e8452ec` `"From20260401To20260630"`；2026Q3 operatingProfit `65413f43c45d` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 6 | 6442 光聖 | 一般營業利益 | 2026Q2 operatingProfit `df0dfad3253b` `"From20260401To20260630"`；2026Q3 operatingProfit `25cf746d4795` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 7 | 3661 世芯-KY | 一般營業利益 | 2026Q2 operatingProfit `3a1078e02762` `"From20260401To20260630"`；2026Q3 operatingProfit `dd862680c4ed` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 8 | 6781 AES-KY | 一般營業利益 | 2026Q2 operatingProfit `af79f58b03be` `"From20260401To20260630"`；2026Q3 operatingProfit `3150f953c3ec` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 9 | 1560 中砂 | 一般營業利益 | 2026Q2 operatingProfit `f89122ec0bd8` `"From20260401To20260630"`；2026Q3 operatingProfit `53308f8a9849` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 10 | 2330 台積電 | 一般營業利益 | 2026Q2 operatingProfit `5deed6203d9f` `"From20260401To20260630"`；2026Q3 operatingProfit `78a7c45d3d3d` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 11 | 3037 欣興 | 一般營業利益 | 2026Q2 operatingProfit `d4b6ce9c0fd6` `"From20260401To20260630"`；2026Q3 operatingProfit `f4fb0a2d057f` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 12 | 1519 華城 | 一般營業利益 | 2026Q2 operatingProfit `80d0ad5c7290` `"From20260401To20260630"`；2026Q3 operatingProfit `7de9d570dfdb` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 13 | 2404 漢唐 | 一般營業利益 | 2026Q2 operatingProfit `6f1a6d0a9daf` `"From20260401To20260630"`；2026Q3 operatingProfit `449af41e4562` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 14 | 2327 國巨 | 一般營業利益 | 2026Q2 operatingProfit `ac12b96e2dfc` `"From20260401To20260630"`；2026Q3 operatingProfit `9d06f0739de6` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 15 | 6446 藥華藥 | 一般營業利益 | 2026Q2 operatingProfit `2e17c52b3709` `"From20260401To20260630"`；2026Q3 operatingProfit `49b5917991e6` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 16 | 2883 凱基金 | 金融雙條件 | 2026Q2 netRevenue `1b28266cb756` `"From20260401To20260630"`；2026Q2 netProfit `1b28266cb756` `"From20260401To20260630"`；2026Q3 netRevenue `5378a3edf8a7` `"From20260701To20260930"`；2026Q3 netProfit `5378a3edf8a7` `"From20260701To20260930"` | 2026-12-01 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 17 | 3029 零壹 | 一般營業利益 | 2026Q2 operatingProfit `34d77d1e0fb8` `"From20260401To20260630"`；2026Q3 operatingProfit `f96b909dd65a` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 18 | 6782 視陽 | 一般營業利益 | 2026Q2 operatingProfit `408547cba6fd` `"From20260401To20260630"`；2026Q3 operatingProfit `d84549b62d85` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 19 | 1303 南亞 | 一般營業利益 | 2026Q2 operatingProfit `d59f925427c4` `"From20260401To20260630"`；2026Q3 operatingProfit `aefb8f0e3575` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |
| 20 | 3491 昇達科 | 一般營業利益 | 2026Q2 operatingProfit `70aac097a400` `"From20260401To20260630"`；2026Q3 operatingProfit `82385f2fd981` `"From20260701To20260930"` | 2026-11-16 | 2026Q2 2027-03-31（已核未載→R）、2026Q3 2027-03-31（已核未載→R） | R=2027-03-31（含當日） | 2027-03-31 |

**7429284c 審查後修正（Codex 一輪 3 major，minor 依指示不修）**：(1) 提案改照 P4 `f942faaa` `directionChanges` 欄位，P4 原檔 node 實跑對 `0894509e`→本包得 60 項，提案 60 筆逐一精確配對（欄位、整個 from／to、requiredRole claude），未配對 0、重複 0；葉節點明細另存 `decisions/2026-12-06-leaf-diff.json`，不是提案。(2) 期限讀回三態與理由同源，離線副本在 2345 Q2 原件加明載 `2027-02-15` 時，欄位、理由、逐季推導都取 2027-02-15。(3) 缺件或錯配的季度不留 R，另一季有證保留。修前用 7429284c 的程式跑同一組新測試：6 項中 4 失敗、2 錯誤；修後全過。manifest `/notProven` 舊摘要（minor）未改。

**904af81 父端定點反例後補修（只補 major 2）**：「本財務報告揭露之租約有效至 2027-02-15」修前被當本報告明載期限，修後判無法確認、該季與欄位停用；「本財務報告僅適用至 2027 年 2 月 15 日止」修前被當未載、可能展延到 R，修後判明載 2027-02-15 並取早。兩例都從原件 bytes 跑到欄位、理由與逐季推導驗收；用 904af81 的程式跑同三項：2 失敗、1 錯誤，修後全過。配對與缺件兩項未再改。

**兩道 gate 前後（同一命令、40628ac9 pin、Ajv 8.20.0、網路隔離沙箱）**：RS-42 1379→1279（SCHEMA 370→350、VALIDITY 418→338，其餘不變），P4 AJV 773→753，rubric 前後都 PASS；兩道 exit 都是 1。少掉的 100 處／20 個錯全是財效期；新增 0 處。首錯前後都是 `/directions/0/factors/轉/validUntil`（W-A 正確保留）。剩下的拒收：轉／缺／漲沒有本輪原件 468、financial-inputs「待核／PENDING」標記 320、RS-54 轉有值無效期 18（含 3231）、估值 282、催化 171、標題 20。

## 跟計畫不同的地方

- 交件目錄用 `bytes/2026-12-01-rs33-candidate/`，不是計畫寫的 `2026-12-15-rs33-renewal/`：這版是 12/01 產生的候選，用交件日命名容易被當成確定版。12/15 確定版另開新目錄。
- 判斷包檔名用 `judgment.json`（gate 預設），pass1 用的是 `judgment-skeleton.json`。
- RS-32 驗證器改用 Python 3.10 跑，原因見上。
- `financial-inputs.json` 第 2 輪起由重建器產生（加入 2882／2883 Q3 與重查紀錄），不再與 pass1 相同 bytes。

## 沒證明的事

- 12/09 盤點的 a／b 拆類、各格「內容不足」的判讀，以及 52 格 reason 文字，都是 RS-33 初判，沒經獨立研究審查；盤點只涵蓋列出的本機位置，未掛載的 `jcv-imap-recovery-20261130.sparsebundle` 沒查。
- 上網清單沒有執行，「每 GET 上限格數」是內容到位且效期可寫時的上限，不是預期值。待決 D1–D8 中本人 12/09 選 B 的 D1、D2、D3a 寫進候選；JSM-14 分支另把 D3b、D5、D6 當格式佔位寫進（條件生效、未併入）；D4、D7、D8、R1–R3 沒寫。
- D3b、D5、D6 的格式佔位不是研究結論：18 欄估值沒有合理價，158 欄財務輸入沒有因改寫而變成已核；方向的生效條件（12/11 12:00 前沒改方向）在建置時還沒到期，也沒有登錄 P4。
- D1、D2、D3a 寫的 2027-03-31 是本人裁示的重查點，不是原件效期；D2 的觀測日是查核日，不是看到原件的日子。這些格的內容都沒有因此變成已核，也沒經獨立研究審查；12/09 裁示沒有登錄 P4。
- 新公開原件只有第 2 輪 5 個、第 3 輪 1 個 GET（後者逾時沒用）；其他新增值來自 repo 內已合併的 RS-52／RS-54／RS-55。2882／2883 抽數沒經獨立覆核。
- RS-33 對 5 欄 gapStatus 的提案、1560 轉理由改寫都還沒經獨立研究審查。
- 沒判斷 20 個財因子提案是否正確；19 個沿用 RS-32 抽數，2883 用第 2 輪抽數。
- 沒跑 P4 `prepare`／採用工具；沒有 P4 pipeline 收件結果。
- 本人 2026-12-03（星期四）只裁了 O6 南亞估值選項（1B）與 P5 補引（2A）；沒有全包 `ownerRuling`／`adopted`、R9、Q7-B exact 綁定，也沒有審查、採用、發布或部署；gate 拒收，不是確定版。
- 南亞 `none` 的 `reason`／`legacyBasis` 文字與 `comparable` false 的寫法還沒經獨立研究審查。
