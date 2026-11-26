# 給 P4 的工程交接（待立工程任務）

P4 可以依本提案拆成「候選資料、委任選擇、局部發布、帳本相容」四部分施工；本人不用每天簽換股，但啟用前仍要簽確定名單、規則、工程與基準內容。本案沒有修改下面任何 P4 檔案，也沒有建立可供正式採用的新 schema 或政策。

## 來源定位與實際呼叫路徑

P4 repo：`/home/chenkuichen/app/jcv-courses`。固定 commit：`860f37c2c63dcac0fd1c06d72dc5bfc3bdec278a`，逐檔指紋與函式行號見 [sources.json](sources.json)。以下相對檔案均以 `lecture/新手投資講座/industry-map/` 為前綴，已確認存在；「新增」者是工程建議，尚不存在。

| 既有檔案／函式 | 現有行為、要改的責任 |
| --- | --- |
| `pipeline/run-live.mjs::runLiveLocked()` | 現在先以固定 judgment 產出 criticalCodes，官方資料預檢後 `ingestFilings()`→`assemble()`→`publish()`；需在任何選股前讀有效 policy、候選庫與前狀態，取得全池行情／財報，發布 selection／transition 與畫面同版。免費預檢、配額與 critical-early／full 分支都要覆蓋新池；只許 full 完整決策推進換手 |
| `pipeline/critical-codes.mjs::criticalCodes()`、`pipeline/market-ingest.mjs::admitOfficialMarket()/validateMarket()/ingestMarket()/marketRequestPlan()` | 現在以代表股與 PB peer 為 critical，取五個日期端點及指數；擴候選及估值 peer 的完整依賴集合，單股缺價可標排除，但全局日曆／日期／CAS／provider完整性仍 fail closed。不要以放寬現有代表股檢查的方式直接上線 |
| `pipeline/filings.mjs::filingsFromResponses()/ingestFilings()/validateCarriedFilings()` | 目前只取代表股，缺一或多筆就 throw；新增逐候選的 `available/absent/ambiguous/stale` 狀態，保留 raw 與原 reasonCode。格式錯誤可定位到單公司時只隔離當股；來源本體不可驗仍 STOP。JC-60 原有政策的驗證與白名單不變 |
| `pipeline/assemble.mjs::validateFilings()/calculateDirections()/admitDiffIdentity()/applyDiff()/assemble()` | 目前 directions 全覆蓋且用 code 接基準；新版本以不變 directionId 接方向歷史，再明列 fromCode/toCode。換股比較分成原股同日反事實重算、換股本身與規則變化，禁止把新股減舊股分數全歸因價格。缺方向也須有明確缺件紀錄，不清空 baseline。輪替換手本身的差異原因新增有版本的 `representative-rotation` |
| `pipeline/approval-gate.mjs::checkApproval()`、`pipeline/renewal-admission.mjs::checkRenewal()` | 既有 owner-only／研究審查與 SHA 鏈不能靠新增欄位繞過；新委任入口驗 owner policy→pool exact refs→每股研究與review→當日輸入→確定selection→衍生judgment。未授權、池外、過期或錯 SHA 一律拒收；原舊鏈原樣可重現 |
| `lib/judgment-validation.mjs::validateJudgment()`、`schema/judgment-v2.schema.json` | 代表股必須在 members 中；保留既有單代表輸出的 v2 形狀，動態選擇 metadata 放新 sidecar。候選庫不能冒充一個已有 approval 的完整 judgment；衍生包帶新bundleId、由新委任 gate 核採用 |
| `schema/market-v1.schema.json`、`filings-v1.schema.json`、`assembled-v1.schema.json`、`packet-v1.schema.json`、`lib/packet-projector.mjs::projectPacket()` | 新版 envelope 才能表達 active／待補／pin-invalid，分數與名次null、來源日、policy／selection refs、coverage及輪替事件。沿用舊 schema 不能塞未知欄位或把缺件數字填0；新舊 payload 分別驗證 |
| `render/page-v3.mjs` | 桌面表格、手機卡與頁首顯示有效方向 X／20、待補原因、資料日期、釘選、換手日期與前任；不可讓舊價看起來是今日。其他 renderer／packet consumer 由 P4 工程盤點，不宣稱本表已列完所有畫面消費者 |
| `pipeline/filing-carry-policy.mjs::filingCarryContext()/carriedFiling()/filingPolicyBindings()`、`schema/filing-carry-policy-v1.schema.json` | JC-60 綁 judgment及實作SHA，換代表／改實作會改綁定；原政策不能自動套到衍生新包。有效且 exact 綁定相符的選擇可用A，否則該方向待補。需要新政策由本人另簽，不改檔案湊舊SHA |
| `ledger/accepted-snapshot.mjs::readAcceptedSnapshot()`、`ledger/registration.mjs::captureAdoption()/registerDiagnostics()` | 保留舊 complete-only及任一carry整份拒收。新partial畫面不得假稱full可收件；新增可辨識的拒收／盲點。成功且完整輪替版要把policy及selection綁到新的adoption契約；不能改舊事件 |
| `ledger/ranking.mjs::registerRanking()/measureRanking()/rankingAccuracy()`、`ledger/daily.mjs::reconcilePrediction()/runLedgerDaily()` | 舊A按原股與原窗口，F/G按原身分；新股事前登錄，換手不是結算事件。驗舊股離開代表後仍在全市場行情及raw證據內；若缺就pending／undetermined。不增加重複獨立樣本、不回填過去預測 |
| `ledger/rules.mjs::makeRule()`、`ledger/intake-contracts.mjs`、`ledger/projection.mjs`、`schema/prediction-v1.schema.json` | measurement rule指紋可能綁實作；不要重綁已簽 A/F/G。新event／sidecar版本要同步收件白名單、投影、讀回及備份清單；舊預測欄位不可直接擴寫。交 OPS-11 主責確認新觀察／採用的界線 |

呼叫證據為直接 source：`runLive()` finally 呼叫 `ledgerSidecar()`，它讀成功發布收據；`readAcceptedSnapshot()` 拒絕 stale／缺raw／混期，`registerDiagnostics()` 再登錄；`reconcilePrediction()` 的 A 分支呼叫 `measureRanking()`，F/G 分支查同 directionId＋code。圖索引為 2026-10-08（星期四）、上述關鍵檔案未追蹤，所以未用圖空結果聲稱沒有其他消費者。

## 新的資料交件契約（設計欄位，非現成 schema）

| 新增 sidecar／檔案建議 | 必要欄位與不可混淆的意義 |
| --- | --- |
| `rotation-policy.json` | `schema/version/status/validFrom/validUntil/ownerRuling/approvedAt/poolRef/implementationRef/baselineRef/parameters`。parameters 包含公式／窗口、0.6/0.4、5日／8分、週頻、20日冷卻、2方向上限、無資料補位60分、pin期限及缺件策略。批准與所有引用用path+SHA；本提案只提供建議，現在不填假的approved |
| `candidate-library.json` | 方向固定id／名稱／業務定義／版本；每股code/name/market/qualification/evidenceRefs/researchSliceRef/reviewRefs/validity/ownerPoolRuling。每股研究切片完整帶該方向factors/valuation/catalyst/headlineTemplate與依賴，不共用另一股分母 |
| `rotation-state.json` | 每方向incumbent／selectedAt／eligibleHoldingSessions／challenger／streak／lastEvaluatedDate／priorStateSha／policySha／poolSha／pinRef。不可用顯示頁反推狀態；狀態損壞或未知fail closed，禁止重新當首次啟用挑冠軍 |
| `selection.json` | 每方向狀態、選擇股與研究SHA、當日候選原始20/60報酬／指數／超額值／score、qualified理由、排除原因、待換排序、pin、資料日、availableAt、input hashes、policy/pool/priorState及輸出judgmentSHA；精確值與顯示值分欄 |
| `transition/<content-sha>.json` | README §3列的from/to、決定／生效日、原因、連勝／差分／輸入與新舊狀態SHA；包含hold、defer、reject的每日決策紀錄及真正換手事件，兩者種類分開。同樣輸入重跑事件id相同 |
| 新版assembled／packet／manifest／adoption sidecar | `selectionRef/rotationPolicyRef/poolRef`、方向availability、coverage與未評分名單；部分版明確channel/scope，不能與舊full混淆。批准過的source與新版本關係可重建；public投影只放白名單狀態，不漏內部批准原文 |

整包以不可變輸入與append-only事件保全，先計算、驗證、寫新內容定址版本，再原子切換current；若採用紀錄／換手紀錄／顯示任一失敗，不前進selection state。重試從同一priorStateSha重建，不能用新抓資料悄悄完成舊決定。並行writer／重啟／時鐘跨週須負件測試；無新完整資料不推進連勝。退回舊版顯示須明示歷史與最後日期。

## RS-33 的交件格式影響

**會改交件內容，但不要直接覆寫既有 RS-32／RS-33 skeleton 或跳過原兩步採用。** P4 既有 `docs/specs/imap/2026-11-22-2027-adoption-chain.md` 第一段 rule-migration 要directions完全不變；擴候選池／換代表不屬那一步，需另外的本人身分授權與工程遷移。

1. 原本每方向一組`representative/members/factors/valuation/catalyst`，新交件要另附已批准的`candidate-library`，每股一個完整研究切片；輸出judgment仍由selection選一片。若沿原`members`表示已批准可選成員，擴members本身就是owner-only變更，完整from/to必須列出。
2. RS-33新增`rotation-policy`、候選業務資格表、`owner-only`的新R1～R9待決引用、pool／policy／切片／review原始bytes SHA；manifest新增這些引用。`field-evidence`的key改為`directionId+candidateCode+JSON pointer`，避免兩股同欄互相覆蓋。
3. `directions-diff`區分方向定義／members變更、逐股研究變更、初始seed與規則選擇；不把新公司的財報差異當作原股獲利成長。每個候選自己的財報窗口與效期要齊，不能用一個direction效期蓋全池。
4. O2的Q2→Q3、O3的2027Q1催化、O4的規則效期、O5的日曆、O6的exact migration baseline照舊獨立；輪替不自動滾季。原2027兩步migration完成後，再由工程明確批准的輪替遷移接上，不重寫舊baseline、舊approval或舊measurement SHA。
5. 若 2026-12-15（星期二）前輪替schema／委任gate或多候選研究未齊，RS-33仍按原單代表格式交確定內容，輪替檔另標candidate／pending，正式維持關閉。**不能為趕時程把舊股研究複製到候選，或只接受設計就放行。** Assistant另補RS-33 brief；本案未修改外層任務。

## 工程正負驗收（必須在後續工程任務實跑）

| 驗收面 | 正件 | 負件／必須保留的失敗行為 |
| --- | --- | --- |
| 公式與同窗 | 相同20／60日原值精確重算相同score，TWSE／TPEx各用自身指數 | 百分比／百分點混淆、窗口差一天、還原口徑未知、缺價、NaN不得進賽；不使用五端點估20日平均量 |
| 換手狀態 | 同新人恰5日且差恰8分、週最後交易日、下一交易日生效；第20持有交易日才正常解鎖 | 差7.999、只有4日、連勝中缺一天／換領先者、錯週日、未滿冷卻都不換；同日重跑不加天數 |
| 上限與補位 | 同日3方向符合只換優先2方向，剩下者翌日仍評估；現任無資料走60分5日補位例外 | 不可把現任缺值當0分；59.999不補、pin不自動解、未到週換手日不補位 |
| 缺件隔離 | 使用實際缺列的原件，缺1股時其餘方向同日更新，缺方向明示null與coverage；全缺時各卡待補 | 空來源／錯SHA／全局錯日期仍STOP；多筆不能挑第一筆；禁止顯示昨日價為今日 |
| JC-60 | 真已簽且全綁定相符才保留上季標示，任一carry仍帳本整份拒收 | 舊judgment綁定套新股、過期／假簽／錯SHA仍不沿用；不得自動擴股票名單或滾期限 |
| 採用與基準 | 本人父policy→pool→已審切片→input→selection→judgment→新baseline可重算，舊包原bytes完全不變 | 池外、未簽、未來批准、過期研究、錯ref、刪baseline／更改舊approval均拒收；單改representative不得過 |
| pin與恢復 | 池內公司有效釘選期間不換，解除後重算連勝；壞資料只暫停方向 | 釘池外／無期限／超期／藉pin展期拒收；狀態缺失不能重設冠軍 |
| 帳本 | 換股後舊A依原code/窗口結算，新A事前登錄，F/G identity_change不冒成命中；版本／重疊樣本分開 | 缺任何方向／carry快照不收；不得改舊prediction主體／到期日、回填預測、重簽舊rule SHA或把每日重跑算新n |
| 發布與重啟 | selection／transition／採用／畫面同版且可讀回；程序中斷後重跑不重複換 | 部分寫入、並行state、SHA漂移、原子切換失敗要停並留收據；舊版不偷偷升最新 |
| 回測與影子 | 事前固定多股名單、point-in-time來源、日曆、暖身與決策窗口；每方向換手表與缺件比率 | 現有RS32單股單日不得當歷史零換手；人工合成只驗程式分支，不作市場穩定性證據 |

P4後續應先實跑上述有界測試、舊版本golden bytes及關聯consumer，最後照該repo要求跑`npm test`／`npm run check:frozen`／`npm run test:imap`與新schema驗證。此處是工程驗收要求，**RS-34未執行P4的測試或pipeline**。本次只執行研究repo檢查與有限模擬，結果在WORKLOG與Herdr proof。

## 推進與回退

先補候選庫與歷史資料，凍結schema及委任邊界，再做離線正負件與影子跑；20交易日影子結果交本人，看換手頻率／待補比率／誤差後簽最終exact bytes，正式部署另案。若11/20前提案Ready但候選未齊，工程可先做介面與驗收，不得宣稱已實現各方向競爭輪替。

回退先關閉輪替並凍結狀態與事件，回到最後已批准的單代表鏈；研究／行情仍須在有效期，不能因回退復活過期資料。保全所有選擇與預測事件，舊A照原契約結算、來源不足則undetermined。顯示回退前的歷史版需明示日期。JC-60啟用／移除照它自己的簽核，不由輪替回退順便改動。

## RS-38 本人簽核後交接

交接日期：2026-11-17（星期二）。本節更新簽核狀態，以上 RS-34 交接原文保留。P4 可續寫已簽規格與關閉狀態的工程；仍不可據此採用新 judgment、改正式資料／設定或啟用。合併後由 Assistant 轉 P4，本票未發送交接或修改 P4 repo。

- **已簽**：R1 每方向由本人核准 2～5 家與定義，並核准 RS-35 原表全部 20 方向／40 股（含原代表）；R2 表現尺、R3 節奏、R4 額度／補位、R5／Q4 A 局部發布、R6／Q8 A full 生效、R7／Q9 A 只記關聯、R8 三試點 20 交易日；Q11 A 原採用先、輪替另啟用。
- **Q7 選 B 已簽，B 的 exact 授權未簽**：以 [OWNER-RULINGS.md](OWNER-RULINGS.md) 的逐項原話及範圍為準；[Q7-B-DRAFT.md](Q7-B-DRAFT.md) 提議只限三試點原代表、全圖最多三股／同股相鄰上季、最多三曆日與有效期交集，這些細節本次都只是待簽草案。不可抄成 approved。
- **U2 影響**：新增獨立 carry manifest 的 source／target judgment、工程閉包、白名單與期限雙向驗證，保留逐股缺列／歧義／stale，舊 A loader／原政策 bytes 不改。沒有新 exact 批准時輪替 carry 仍待補；carried 不計 active 或新人勝日，任何 carry 快照整份拒新帳本觀察。
- **U4 影響**：父輪替委任之外另驗新 carry decision 與 manifest；target judgment 須在本人有限逐項批准清單，不能以「所有衍生包」代替。來源、目標、selection 或工程 SHA 不符就拒 carry，不修改舊批准／baseline，不前進生效 state。U0／U3／U5～U8 配套與正負件見草案表。
- **R9 缺件**：確定 policy／pool／每股完整研究與獨立 review／工程閉包／逐方向 seed（含生效日、市場）／baseline／初始 state／calendar 的 path＋完整 SHA；R5 from/to 文件與新 schema／通道／consumers／監看／回退 SHA；R7 的 OPS-11 adapter 等價確認；R8 的真 20 日影子報告及缺件／恢復收據；可驗批准時間與起迄有效期、每次規則內免簽的明確委任。Q7-B 要用還須另簽填齊的綁定附件；不用則維持待補，不借舊 A。
- **保留原門**：O1～O6 與 2027 原兩步採用先完成，原代表名單核准不代替 seed／研究採用；40 股 `usableForRotation=false`、20 方向 `autoCompetitionEnabled=false` 不變。資料來源／請求與費用額度、試跑日曆仍要補，R8 通則不是已跑影子或 R9／部署批准。

工程依據沿 [RS-36 固定 JC-65 計畫](qa/README.md#來源邊界與交件方式) 的 U0～U8；該計畫路徑已在本輪本機唯讀確認存在，本票沒有對照現行 P4 runtime 或聲稱各 U 已完成。RS-34／RS-36 的來源 SHA 是各自歷史版本，新增附錄後不能把它們誤當新整檔 SHA。正式接手須引用合併後本 repo 的完整 commit，Herdr ready details 提供本票受審 commit；本票未替未來合併填造 SHA。
