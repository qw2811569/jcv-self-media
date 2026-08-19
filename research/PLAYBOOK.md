# 產業族群／個股完整分析 PLAYBOOK（canonical）

**版本**：v1.10 · 2026-08-11（星期二）· v1.10 把「不 solo」從原則寫成可執行的送審時點與清單（紀律 #1b）；v1.9 新增〈族群版 vs 個股版〉一節（6862 案蒸餾）；v1.8 · 2026-08-08（星期六）· v1.7 從 `portfolio-dashboard` 搬入本 private repo 並完成路徑收斂；v1.0 從矽晶圓四檔首戰（2026-07-19（星期日）～2026-07-20（星期一））蒸餾；v1.1~v1.7 的修訂軌跡以當時三方 review 與 git history 為準，**canonical 是本檔自身**。
**觸發**：用戶說「完整了解 X」「分析 XX 族群／個股」「深度研究 X」。
**Repo 邊界**：本檔與 research gates 只住 private repo `qw2811569/jcv-self-media`。持倉看板 repo `qw2811569/portfolio-dashboard` 只留 repository-qualified pointer，不保存 shadow copy。
**不要拿舊案當模板**：v1.2 schema 之前的研究產物（`sources.jsonl` 欠全欄位、無 `data-lock`、verify report 未分四層）**參考結論可以，複製檔案格式當模板不可以**。新標的一律按本檔 schema 起建。**判準是 schema 版本不是目錄位置**：任何 `sources.jsonl` 欠全欄位、無 `data-lock`、verify report 未分四層的既有研究都屬此類，不論它現在被放在哪、有沒有被標記過。各研究的當下狀態查 `stock-reports/` 下該案的 `corpus/INDEX.md`；沒有 INDEX 就明講沒有明文狀態，不靠目錄名推論。
**Skill 入口**：`.claude/skills/sector-deep-dive/SKILL.md`。
**設計原則**：每 Phase 有可稽核 Exit gate。「有寫規則」不算數，「能證明沒漏」才算數。

所有相對路徑與指令都以 `jcv-self-media` repo root 為起點。兩支 validator canonical 是：

- `research/scripts/research/validate_ledger.py`
- `research/scripts/research/test_validate_ledger.py`

---

## 狀態詞彙（三套 status 分名，禁混用）

| 名                  | 域                   | 允許值                                                  | 傳播規則                                                                                                                                                                                 |
| ------------------- | -------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `phase_exit_status` | 每 Phase 出口        | `PASS / ACCEPTED-PARTIAL / BLOCKED`                     | ACCEPTED-PARTIAL 必填：缺什麼＋為何查不到＋哪些結論連帶降級＋補齊觸發點                                                                                                                  |
| `coverage_status`   | coverage matrix 每格 | `done / explicitly-unavailable / out-of-scope-approved` | 任一格 `explicitly-unavailable` ⇒ 該 req 所屬 Phase 的 exit **至多** ACCEPTED-PARTIAL，禁標 PASS                                                                                         |
| `finding_status`    | review findings      | `open / resolved / accepted / deferred`                 | **severity × 允許終態**：P0/P1 只准 `resolved`（改標 accepted/deferred=帶風險闖關，禁止）；P2 可 `resolved / accepted / deferred`。sign-off 條件寫 **open P0/P1=0 且 P0/P1 全 resolved** |

## 橫切紀律（全程有效，違反=退回）

1. **不 solo**：所有實質判斷（估值、籌碼判讀、消息面、打分自評）三方對抗，反駁落檔 `stock-reports/<report-id>/corpus/reviews.md`（**tracked，不要放 `.tmp/`**——2026-07-28（星期二）實測 `.tmp/` 被批量清理後，9 個被 decision doc 引用的證據檔有 7 個已消失，而斷鏈不會報錯）。**角色**：Claude 主筆＝當事人不算獨立 reviewer；數字／邏輯 sign-off 需 Codex＋Qwen 兩位獨立 reviewer；GLM 只是文案 copy editor，不計入 sign-off。trivial 機械事才 solo。
   **reviews.md 的衛生規則**（它是本紀律唯一強制進版控的產物，卻是最容易夾帶東西的——多方對抗全文動輒數千行，含 raw URL、貼上的 response、實驗指令）：進版控前必掃 secret pattern（`sk-ant-` / `gh[pousr]_` / `vercel_blob_` / `AIza` / `AKIA` / `BEGIN…PRIVATE KEY` / `Bearer <token>`）與自然人可反推鍵（姓名、職稱＋案由＋精確日期的組合），命中就先移除再 commit；**掃描只數不印**，不要把疑似憑證的值回貼進對話或 log。8b 節「內部底稿不受限」只免除 LLM 痕跡，**不免除這條**。
   **這條有 gate**：`npm run check:research-reviews`（掛在 `npm run verify:research`）掃版控中所有 `stock-reports/**/corpus/reviews.md`，含**本機絕對路徑**（`/Users/…`、`/home/…`、`~/Desktop/…`）、上列 secret pattern、單檔 512KB 上限。為什麼特別列絕對路徑：這條規則第一次寫成 prose 時，寫規則的人自己就漏了它——innolux 的 reviews.md 帶著兩處 `/Users/<user>/…/venv/bin/python` 進了版控。規則沒有 gate 就會被違反，包括被寫規則的人違反。
   **gate 擋不住、要人判斷的**：第三方授權內容的再散布（賣方研究、付費資料庫轉述）需標 access class 與可否隨 repo 散布；未確認的內部推測、受眾與內容策略；agent 原始 stdout 的保存範圍；自然人可反推鍵（姓名、職稱＋案由＋精確日期的組合）——**職稱要照司法／官方文件的用詞查，不是照自己以為的職稱 grep**（2026-07-30（星期四）教訓：搜「前董事長／前總經理／前執行長」得到 0，而該案記載的職稱是「營運長兼發言人」；錯的 pattern 得到 0 不能證明不存在）。
1b. **不 solo 的可執行版**（2026-08-11（星期二）新增；原本只寫「三方對抗」是**原則**，而原則擋不住「先做完再補審」——6862 那一輪的族群版整份 solo 做完才想到要送審，兩位 reviewer 各 REJECT 一次，其中兩條是已提交程式裡的真 bug）：

   **① 送審時點：判準先於產出。** 分級／評等尺、估值情境參數、籌碼判定規則、族群成員納入與排除判準，**在定案前送審，不是產出後**。產出後才送，主筆已投入沉沒成本，會傾向護航自己的版本。

   **② 一定要送審的清單**（缺一即為 solo，不論主筆多有把握）：
   - 任何**分級／評等**與其理由三欄
   - 任何**估值假設**與情境參數（含 WACC 方法、終值方法、預測年數）
   - 任何**判定詞**（佈局／出貨／換手／沖出／分歧…）與其判準
   - **族群成員**的納入與排除
   - **核心分析方法的選擇本身**與不採其他方法的理由（用現金流量法而非倍數法、用哪一把估值尺）——方法決定結構，影響力不亞於參數
   - 任何「本案不宣稱 X」的**自我設限**——設限太鬆是過度宣稱，太緊是把有效資訊丟掉，兩邊都要有人看

   **③ 角色分離：研究者與審查者不得是同一次呼叫，主筆不得兼任任一方。** 主筆負責交出**獨立錨值**——自己從一手源抽一組關鍵數字給審查者當交叉驗基準，不是把研究者的結果原樣轉給審查者看。6862 那一輪正是靠這個抓到 P0（研究者的橫向結論漏掉「最大客戶是關係人」，而主筆的錨值裡有那一欄）。

   **但錨值不得由主筆單方決定要抽哪些**（獨立審查指出的漏洞：主筆自選錨值仍可選擇性呈現，形式分離而實質未脫 solo）。因此：主筆必須先交出**抽取範圍**——用了哪份文件、哪一節、哪些欄位——**審查者有權指定補抽的欄位或另一份文件**，主筆不得拒絕。錨值清單與「誰要求補抽了什麼」一併落 `reviews.md`。

   **④ reviewer 失敗不等於能力不可得，但重試要有上限。** 一條路 403、逾時或回空，換端點、換模型別名、換工具再試；**至少試滿兩條替代路徑**才可以寫「不可用」，且**必須在 `reviews.md` 列出試過哪幾條、各自的失敗訊息**。反過來也要有上限：**替代路徑試滿兩條仍失敗即停止重試**，改標 `explicitly-unavailable` 並升級為需人工裁決的缺口——無限重試會變成迴避送審的藉口。6862 那一輪把 CLI 的 403 寫成「沒有第二位 reviewer」，換一個相容端點就通了。

   **⑤ 兩位意見相反時**：見〈族群版 vs 個股版〉末節的裁定規則——保留雙方主張與證據，另立一段寫主筆裁定與最終實作，並說明**誰的理由對**而不只是採用誰。

2. **禁記憶數字**：持股％、股數、市佔、排名一律當「待驗」，實查最新申報文件（教訓：51%→實查 46.64%，NCI 連鎖重算）。
3. **claim ledger = executable contract**（詳見下方〈claim ledger schema〉節）：欄位、狀態機、event extension、validator 缺一不可。
4. **日期程式驗**：完整日 `YYYY-MM-DD（星期X）`（`（一）`短型同可）；交付前跑 `python3 research/scripts/research/validate_ledger.py --dates <產物路徑...>`，**N=0＝validator 直接 FAIL（exit 1），不再只靠 prose**（R5-N2）。無 path=usage error。裸日期 allowlist **只認日期 span 完整落在真 URL span 內、或緊貼 slug／副檔名**——空白 token 含 :// 不夠（Markdown URL 之後的中文裸日期會抓，R5-N1）；「附近有版本號／檔名」不放行（R4-N1）。源資料只有月／季粒度不得猜日，標「精確日未公告」。**本 PLAYBOOK 自身也受此鐵律管。**
   **唯一豁免：`reviews.md` 的既有內容**。它是 append-only 的歷史軌跡，不是交付物。把舊輪次的裸日期回頭補星期＝**竄改當時的紀錄以迎合現在的格式規則**，跟逐字稿不得事後清稿同一個道理——紀錄的價值在於它是當時真的樣子。所以跑 `--dates` 時把 `reviews.md` 排除在受驗清單外。
   **豁免的範圍要窄，否則它會變成「不想過 gate 就塞進 reviews.md」的後門**：
   - 豁免只涵蓋**日期格式**。secret／PII／本機路徑／size 一律照 `check:research-reviews` 管，沒有例外。
   - 歷史 body **只准 append**。既有行不得改、不得刪、**也不得在檔頭插入行**——插行會把整份的行號往下推，而 review log 內部大量用 `:NNN` 互相引用，插 4 行 banner 就讓所有 self-citation 指向錯的地方（2026-07-30（星期四）實際發生）。所以「這是 append-only 歷史軌跡」這件事寫在該 topic 的 `INDEX.md`，**不寫進 reviews.md 本身**。
   - **canonical claim 不准只存在於 reviews.md**。它只能當 finding／sign-off 的 provenance；任何要被引用的數字回 claim ledger。reviews 已被 coverage.md 當 evidence 用，它不是沒有下游影響的純逐字稿。
   - 新輪次仍應照日期格式寫，但不設 gate 強制（gate 會連帶要求改舊行）。
5. **metric 六元組**：關鍵數據綁 `entity scope / metric / unit / denominator / period-asOf / methodology`，六元組不一致禁止同表比較或相加。revenue/price/shipment/capacity/ownership 不互相代稱；營收谷底≠價格谷底。已知源陷阱：FinMind 損益表=單季、現金流=累計（實證偵測）；法人買賣超單位=股（÷1000 成張）；外資持股％含策略性股東。
6. **entity／交易生命週期**：Phase 0 建 entity map 後全程鎖定；重大交易分 `intent / proposed / definitive / approved / closed / recognized`；未揭露工具不得自行命名。
7. **data lock ＋ override 傳播**：`pipeline/data-lock.json` root schema：`{lock_version, asOf, entries: [{key, entity, value, unit, source, asOf, methodology}], overrides: [{key, old_value, new_value, source, asOf, reason, affected_artifacts[], rerun_evidence}]}`。override＝**append-only history**（不就地改 entry；entry 保持當前值、歷史在 overrides 累積）；`overrides` key 必在（無 override 用 `[]`）；override.key 必在 entries；entries key 唯一；**全欄位驗型別＋trimmed 非空**（`lock_version` 正整數且排除 bool、string 欄需真 str、`affected_artifacts` 非空 string list 且元素驗 str、`rerun_evidence` 非空 str，R4-N3+R5-N5/N6）。**任一值變更＝全鏈重跑，`rerun_evidence` 空=沒重跑=FAIL**。驗：`python3 research/scripts/research/validate_ledger.py --datalock <file>`。
8. **衍生物禁新 claim**：HTML／PDF／GLM 潤稿／摘要是新 claim surface。衍生後跑 diff：新增評級／門檻／催化劑／歷史類比不在底稿＝刪除或先回灌底稿過對抗查核。被更正舊值全庫 grep=0 或明標歷史引用。
9. **numeric narrative recomputation**：正文每句含數字的敘述，改表後必須從 locked inputs 重算或給 trace——**不准只改表不改敘事**（教訓：sector-overview 51% 句在 INDEX 修掉後仍活著）。
10. **模型失準不刪頁**：DCF/天地板遠離現價＝量出「現在輪到誰定價」，是結論不是錯誤。

## claim ledger schema（`pipeline/sources.jsonl`）

- **base 欄位**（每筆必有）：`claim_id / type / entity / metric / unit / denominator / as_of / methodology / source_tier / url / publisher / published_at / accessed_at / origin_id / status / reviewer`。`type` 必為 `claim | event`（discriminator 必填，缺=FAIL，防漏標 event 繞過加驗）。`source_tier` enum：`filing / company / official / media / estimate`；一手源＝`{filing, company, official}`。
- **event extension**（`type:"event"` 筆另加）：`instrument / amount / conditions / stage / recognition`（stage enum 見紀律 #6）。
- **多源表示法**：同一 claim 的第二源起放 `corroborating_origins: [{origin_id, url, publisher, source_tier}]`（object 完整四欄，每個 corroborator 的 `origin_id` 同 base 驗非空字串，R6-N1；字串湊數=FAIL），**不開多列**（claim_id 唯一）。
- **修正欄**（status=corrected 必填）：`corrected_claim / verdict_ref`。
- **狀態機**：初始 `unverified` → `{confirmed | corrected | refuted | not-adopted}`；`refuted / not-adopted` 為 terminal。**`confirmed` 准入（機器強制，違規=FAIL 非 WARN）**：≥2 個獨立 `origin_id`（**strip 正規化後**去重，空白變體不算獨立源，R4-N2a；`origin_id` 需非空字串，空白 origin 的 tier 不得貢獻一手准入，R5-N3）**且** ≥1 有效源 tier ∈ 一手源；單源標 `unverified`＋正文〔單源〕。同一新聞稿／賣方報告的 N 家轉載＝同一 `origin_id`＝1 源。
- **validator**：`python3 research/scripts/research/validate_ledger.py <topic-dir>` 驗 parse／claim_id 唯一／required fields（含 type+event extension）／tier+status enum／corrected 必填欄／verdict_ref 反解／confirmed 准入（獨立源+一手）／`sources.md` 必在＋**恰一行 anchored `ledger_count: N`**（同行、`[ \t]` 不跨行，R5-N4）與 jsonl 筆數一致（任意「N 條」字樣不算統計行，R4-N2b）；jsonl 零筆=FAIL（R5-N7）；`verdict_ref` 反解需字元邊界精確命中（V1 不得誤中 V10，R5-N8）。**設計原則：無 WARN 級——會被忽略的警告不是 gate，全部 FAIL**。自測 fixtures：`python3 research/scripts/research/test_validate_ledger.py`（筆數由實際 executed checks 累計、不在本檔寫死，含歷輪 false-pass／bypass 對抗案例重現）。輸出存 Exit evidence。
- 宣稱分層〔申報文件〕＞〔多源〕＞〔單源〕＞〔估計〕＞〔假說〕逐條標。

## Phase 0 · 盤點＋範圍宣告

- grep `INDEX.md`＋`stock-reports/**/corpus/INDEX.md`＋memory：同主題既有研究續建不重開；續建先跑 stale-value scan。
- 開 `stock-reports/<date>-<topic>/corpus/`＋`INDEX.md`；審修軌跡放同目錄的 `reviews.md`。
  ⚠ **不要開在 `portfolio-dashboard:docs/research/<topic>/`**。owner 於 2026-08-04（星期二）與 2026-08-05（星期三）裁定個股／族群完整分析屬韭菜之聲，歸本 private repo，不歸產品 repo；產品 repo 的 `check:content-boundary` gate 會擋下回流。
  依據：[`portfolio-dashboard:docs/decisions/2026-08-04-research-corpus-belongs-to-self-media.md`](https://github.com/qw2811569/portfolio-dashboard/blob/main/docs/decisions/2026-08-04-research-corpus-belongs-to-self-media.md)。
- 建 **coverage matrix**（`coverage.md`）：用戶每句要求給 `req_id`，列 `req × 公司 × phase_id × coverage_status × evidence × 產物頁 × reviewer`（`phase_id`＝傳播規則的 join key：unavailable 的格機械對到要降級的 Phase），禁空白。每 Phase 更新。
- 建 **entity map**：母子結構、代號、主要廠區、關係企業。
- **Exit**：coverage matrix 初版＋entity map 落檔。

## Phase 1 · 產業層（sector overview）

- 官方 skill `market-researcher` 起手＋7 lens：循環位置／供給紀律／需求結構／價格機制／競局與中國因素／估值脈絡／催化劑（含觸發條件）。
- 每 lens 網路研究＋對抗查核（Codex＋Qwen 輪流挑錯）迭代。
- **Exit**：兩位獨立 reviewer 明文 sign-off（open P0/P1=0）；ledger 起建（過 validator）；產出 `sector-overview.md`。

## Phase 2 · 公司層深查（每檔逐一，先於建模）

每檔四件套：①技術／專利（申報文件、招股書原文，非新聞轉述）②客戶具名證據與佔比（年報大客戶表、對手招股書交叉）③集團持股結構（實查最新年報）④隱藏資產／母集團資源。「全球前三」類排名必找原始口徑。

- **Exit**：coverage matrix「檔 × 四件」全格 `done` 或 `explicitly-unavailable`（附查過哪裡；後者觸發本 Phase ACCEPTED-PARTIAL）；產出併入 `premium-decomposition.md` 補遺節或獨立檔。

## 族群版 vs 個股版（觸發時第一件事就是分類，2026-08-11（星期二）新增）

**同一支 skill 有兩種交付形狀，開工前必須先選一種並寫進 `INDEX.md`。** 這一節是 6862 案的產物：那一輪把族群報告做成了個股報告，做完才被用戶指出，重做一次。

### 判準：什麼叫「族群報告」

**每檔都建模、每檔都判定、每檔都跑四件套。** 一檔深＋其餘各佔一行 comps＝**個股報告披族群外皮**，不是族群報告。對照組是 `stock-reports/2026-07-19-wafer-silicon-sector`：四檔平權、四本 DCF、四個籌碼判定。

| 面向 | 個股版 | 族群版 |
| --- | --- | --- |
| Phase 2 四件套 | 標的一檔 | **納入的每一檔** |
| Phase 3 建模 | 標的一本 DCF | **每檔一本**＋一張並列快照（現價／Bear／Base／Bull／隱含空間／WACC／TV-EV） |
| Phase 6 籌碼 | 標的一個判定 | **每檔一個判定**，判準對所有檔一致 |
| 檔數 | 1 | **≤5**（`stock-reports/report-workflow-system.md` §2）；不可比的列「集團代理」不進中位數 |

**成員清單不是想到誰就列誰**（獨立審查 P0：不先約束成員，實作者可以挑對自己論述有利的子集）。族群版必須在 `INDEX.md` 與 comps 產物同時落一份 `inclusion_policy`，逐檔寫**納入理由**與**分層**，並滿足：

1. **納入判準要可否證**：以「主營業務是否即該族群產品」＋「對該族群題材有無已揭露的直接曝險（營收佔比、產品線、認證狀態擇一）」兩條為主軸，逐檔寫出命中哪一條。
2. **存續狀態以交易所官方名單為準**，不以行情資料源的序列末日推論（6862 案實犯：行情源對已下市個股回傳到近期為止的髒序列，三檔全判錯）。
3. **排除也要寫理由並落檔**，不得靜默略過。被排除的檔要列在 `exclusions`，讓讀者能檢查「有沒有漏掉對論述不利的那一檔」。
4. **「不可比」要有操作定義**，不能當萬用排除理由：指**業務結構、會計口徑或量級差異使同一組機械規則無法一致套用**者，標為「集團代理」或「參考」，不進中位數，且須在報告寫明不可比的具體原因。

### 族群層 Exit gate（缺一不可，2026-08-11（星期二）獨立審查新增）

**逐檔四件套＋逐檔 DCF＋逐檔判定只保證「廣度」，不保證那是族群分析。** 沒有下面這一組，交出來的東西仍然只是幾份個股報告裝訂在一起：

| # | 必要項 | 為什麼不能省 |
| --- | --- | --- |
| 1 | **產業邊界**：納入什麼、排除什麼、以什麼判準 | 沒有邊界就沒有族群，只有一堆股票 |
| 2 | **價值鏈定位**：每檔站在上／中／下游或代理的哪一層 | 分不清層就會拿上游材料廠的成長率解釋下游模組廠的訂單 |
| 3 | **供需與循環位置**：這一輪的買方是誰、缺的是什麼、供給紀律如何 | 決定該用成長股的尺還是循環股的尺 |
| 4 | **共同驅動因子與共同風險**：什麼事會同時打到所有檔 | 這是族群報告相對個股報告唯一的資訊增益 |
| 5 | **可比 KPI**：一組對所有檔都成立、口徑一致的指標 | 沒有它就無法比較，只能並排 |
| 6 | **跨檔差異的解釋**：為什麼同族群裡有人漲有人跌 | 只列差異不解釋＝把工作丟給讀者 |
| 7 | **族群層總結**：一句不指涉單一檔也成立的結論 | 若總結只講得出某一檔，那它就是個股報告 |

### 開工時怎麼選版本（決策表）

| 用戶說的 | 走哪版 |
| --- | --- |
| 明示產業、族群、類股、板塊、同業、供應鏈 | **族群版** |
| 明示單一公司且要完整分析 | 個股版 |
| 公司名兼產業名（例如「分析台積電供應鏈」） | **先問清楚**，不得自行選省工的那個 |
| 兩者並存、或沒指定標的 | **先問清楚** |

族群版**至少 2 檔**；候選母體要在分析前鎖定，母體超過 5 檔時依事前規則（營收曝險／市值／流動性擇一並寫明）取樣，**完整排除名單與理由一律揭露**。

### 族群版特有的五條紀律

1. **同一組機械規則套所有檔，不逐檔手調。** 手調會讓「誰比較好」變成主筆挑參數挑出來的結果。
   **不可變項**（所有檔必須一致，改動需事前登記＋敏感度比較＋reviewer 核准）：估值基準日、情境定義與數量、WACC 推導方法、終值方法、預測年數、稅率、資本支出對折舊的比率規則。
   **可變的只有公司別輸入**：營收、營益率、折舊、淨負債、股數、beta——且都必須由**同一條公式**從各自的申報值推出。
   「假設另有出處」不是萬用豁免（獨立審查指出：任何結果導向的手調都能藉引用個股報告合理化）。若某檔確實沿用他處情境，**必須同時寫明它與其他檔出處不同、並列出兩組規則的差異**，否則跨檔比較是假的。
2. **窗口一致，且「一致」要可執行。** 鎖定共同 as-of date；日頻資料（法人、價格、融資）取自 as-of 往前 N 個**交易日**，週頻資料（集保）取**起訖落在該區間內的最早與最新兩週**，不得用「最近一期」代替。停牌與缺值須記錄，公司行動（增減資、轉換、分割）須先調整再比較。6862 案實犯：法人取 20 個交易日、集保取 51 週，混在同一個判定裡，改成同窗後**四檔裡三檔判定翻掉**（某檔千張變動 +16.57% → +0.64%）。長窗序列只能標為「長期結構背景」，不得當短期判定的輸入。
3. **集中度用「佔集保庫存比例」為主指標**，絕對股數作輔助，兩者須同向才認列。佔比的分母是**集保庫存總數，不是下層戶數**——總庫存因增資或可轉債轉換變動時，正需要佔比才分得出「絕對股數增加但集中度其實下降」。並記：級距門檻會跳動（帳戶由 999 張跨到 1,001 張，整筆庫存跳進上層級距，不等於新增買盤）。
4. **結構事實要驗「現況是否仍成立」，不是只看年齡。** 6862 案實犯：把「2022 年某集團吸收電感龍頭」與「2010 年另一集團吸收另一家」並列當作族群結構證據，讀者會以為兩者資訊價值相同。**獨立審查推翻了本條的第一版寫法**：原本寫「距今逾十年一律不得當現時結構依據」，但年齡不等於失效——十年前形成而今日仍有效的控制關係，正是現時結構；反之九年前形成卻早已失效的資訊反而會通過。

正確做法：**歷史事件必須用近期來源確認其現況仍成立**，並把「事件日期」與「現況驗證日期」分兩欄列出。未驗證現況者只能進沿革或註腳，不得單獨支撐當前結論；已驗證仍成立者，即使事件在二十年前也可以用。
5. **小市值防火牆由程式強制**（`report-workflow-system.md` §4）：市值低於門檻者禁最高評級並附流動性與籌碼集中度警告。**寫在 producer 裡，不靠主筆記得。** 若 producer 因故未觸發（改版、手動覆寫、資料缺市值），主筆必須在 `reviews.md` 明記已人工補做並附證據，否則不得發布——**gate 沒跑不等於 gate 通過**。

### 兩位 reviewer 意見相反時

**`reviews.md` 必須完整保留雙方主張與各自證據**（那是紀錄，不是待清理的雜訊），**另立一段寫主筆裁定與最終實作規則**。上一版寫「不得兩邊都寫」是錯的——它會把異議抹掉，讀者將無法區分原始分歧、最終決策與新建立的第三方案。

裁定要說明**誰的理由對**，而不只是「採用誰」；實作可以是任一方、也可以是兩方的交集，但必須明說它是第三方案。**重大事實爭議若兩位都無法驗證，交第三位 reviewer 或阻擋發布，不得由主筆投票解決。** 裁定要說明「誰的理由對」而不只是「採用誰」——6862 案兩位在集中度指標上相反，其中一位的**理由本身是錯的**（把佔比的分母說成下層戶數），採另一位但實作取兩者交集，比任一位都嚴格。

## Phase 3 · data lock ＋ 財務層（模型）

- 先鎖 `pipeline/data-lock.json`（schema 見紀律 #7）：股數（交易所最新可得實查值；未及實查者記 lock 檔＋標口徑＋本 Phase ACCEPTED-PARTIAL）、持股％、NCI、價格 asOf、匯率、財報期間。
- 官方 skill `model-builder`：每檔 DCF（Bear/Base/Bull＋CHOOSE＋3×5×5 敏感度）＋族群 comps。FinMind pipeline：fetch → prep（粒度實證偵測）→ build → verify。
- **驗證四層分報，禁單一「全綠」總括**：① input freshness（對照 data-lock）② formula parity（formulas 重算＋獨立 Python 逐分吻合）③ economic assumptions（明列未驗假設）④ presentation。教訓：舊股數時 Excel×Python 逐分吻合仍一起錯。
- **Exit**：四層報告落 `pipeline/verify_report.json`（top-level 四鍵）＋`--datalock` 驗證 PASS；產出 `dcf/` `comps/`。

## Phase 4 · 消息面深挖（合約經濟學）

- 不轉述新聞。每條重大消息三方深挖：法律實體＋工具＋金額條件＋stage（紀律 #6）、單位經濟、對手行為選項（取消 vs 遞延）、誰買單。
- **Exit**：每條重大事件以 event extension 落 ledger（過 validator）；結論餵 Phase 5。

## Phase 5 · 估值天地板＋溢價拆帳（final）

- 估值尺 engine 目前仍是產品 runtime capability：[`portfolio-dashboard:scripts/lib/podcast-valuation.mjs`](https://github.com/qw2811569/portfolio-dashboard/blob/main/scripts/lib/podcast-valuation.mjs)。P/E 尺（盈餘乾淨且落己身 0.4-2.5× 中位數帶）→ 否則 P/S proxy（價÷TTM 月營收）→ 否則 P/B。百分位＝floor selector（`sorted[Math.floor((n-1)*p)]`）非線性內插。**不要把這個 repository-qualified 相依誤寫成 self-media 本地路徑。**
- **方法忠實度 DoD**：①從 `portfolio-dashboard` 的 tracked engine／測試取得對照 receipt ②河流窗口列 `expected/actual 觀測數＋缺月清單` ③股數調整＋除權息事件列出 ④完整 band grid 抽格獨立驗算（不只 16 格搬值比對）⑤圖表 geometry audit（帶寬／位置對數值）。
- 7 年河流，2021-22 缺貨潮帶當可守區錨；現價遠超歷史帶時 forward 分母＋三路收斂（河流 boom-band × 合約供給 bottom-up × 需求 top-down）。
- **溢價拆帳**：每組件填 `base_denominator（共同分母，防同一補助/LTA/唯一廠重複計價）/ 增量現金流機制 / overlap-with / haircut（未揭露條款必扣）/ 開獎牌 / 撤銷觸發`；**總加成跑 add/multiply sanity check**（各組件相加或相乘後對總溢價，超出=重複計價）。
- **Exit**：兩位獨立 reviewer sign-off（open P0/P1=0）；產出 `premium-decomposition.md`＋腳本進 `pipeline/`。

## Phase 6 · 籌碼＋量價（短期動能）

- FinMind：法人買賣超（÷1000 成張）、融資、千張大戶週頻、外資持股％。
- **window contract**：產物固定印 `事件窗 / 事件前窗 / 5D / 20D` 起訖日＋樣本數，事件前後分開判讀。
- **dimension sanity**：股↔張換算逐值檢查（教訓：十倍錯）。
- **雙口徑 reconciliation**：外資持股％變動 vs 盤面買賣超只做對帳警告不硬湊等式，差額列候選原因標〔待確認〕。
- 分點：HiStock/玩股網標〔網頁源·僅供方向〕；通道≠受益人。類型學（吸籌／出貨／換手三態的分點特徵）在每個標的的 `chips-momentum.md` 自行建立，不沿用他案。
- **判定詞用行為證據不用券商名**：佈局＝雙手同向＋跨日庫存＋大戶集中度升，三缺一不算；換手·回補／沖出同列行為條件。
- **Exit**：chips 產物落檔＋被最終 PDF 引用（coverage 勾稽）；量價含量能倍數＋MA20 生命線。

## Phase 7 · 判讀框架（三層接力賽）

- 短期籌碼定價 → 中期財務接棒 → 長期基本面天花板；DCF 失準＝量出現在誰在定價。
- 訊號分工：持不持股聽籌碼（MA20 生命線）／加不加碼聽財務兌現（開獎牌）／部位上限聽基本面（Bear 值量下檔）。
- **Exit**：報告含此框架頁，寫明每頁工具管哪個決策。

## Phase 8 · 產物製作＋QA

**Phase 8 entry gate**：coverage matrix 零空白（unavailable 已依傳播規則降級對應 Phase）＋artifact inventory（頁 × 對應 req_id 映射表）完成，才准開 build。

**8a build**：PDF 神達報告 DNA（cream/ink/orange、思源宋 Heavy、§N 節頭、1080×1527、Playwright render）。封面用戶指定圖優先。頁數由 coverage 決定，「12 頁級」是慣例不是完整性指標。

- **8a Exit**：inventory 每 req_id 有落頁；漏頁=回 build，不准帶進 8b。

**8b 文案 QA（GLM gate——輪數不是門檻）**：

- **facts frozen 白名單**：GLM 只准改白名單內文案。**Hard fail（任一＝退回）**：數字、日期、公司名／代號、表格、免責、claim 標籤、法律狀態、HTML 結構、規則語義被改；發明新 fact／門檻。
- **Voice fail**：用戶點名禁句（「先講結論」「四種賭法」類）殘留、讀心句、翻譯腔、破折號、英文術語未中文化、**標題同構（每頁標題同一句式）、命令句、否定排比超配額（連續「不是A是B」句式 >2）**。
- **去 LLM 痕跡（2026-07-20（星期一）用戶指定）**：pattern `grep -nE 'Codex|Qwen|GLM|LLM|三方|雙簽|sign-off|對抗審查'`，**per-surface 抽取後掃，殘留=0 存 Exit evidence**（抽取檔＋grep 輸出都存）：①HTML/Markdown 直接掃源檔 ②PDF 先抽 rendered text（`pdftotext` 或 python `pypdf`）再掃——**不得直接 grep PDF binary** ③圖卡掃 render 前的 source HTML（圖上文字由 source 生成）＋8c 眼看複核 ④Notion 對外頁 export markdown 後掃。allowlist：「第三方（估計／機構／平台）」等正當用語，人工逐筆 accept 並記錄。方法論改中性語。內部底稿不受限。
- 每輪 GLM 交 `change categories＋殘留自報`；主筆逐項 accept/reject，不以模型自評代收；改後跑 factual diff＋re-render。

**8c render QA**：逐頁眼看跑版／裁字／斷行＋hostile screenshot audit（封面／結論／估值頁單頁流傳情境）：限定詞與 caveat 同頁可見；不可比指標不畫同一連續尺度；顏色不得暗示 Bull 是預期值；假設區間標明非公允價值。

- **8b/8c Exit**：hard-fail=0＋LLM-grep=0＋三頁 audit 過＋new-claim diff=0。

## Phase 9 · 歸檔＋canonical parity

- 歸檔 `stock-reports/<date>-<topic>/` 全套（`corpus/` 底稿＋`exports/` 成品 PDF）＋本 repo 的入口列＋memory（新型教訓才寫）；PDF 另複製一份到 Desktop。
  ⚠ 舊版寫「歸檔 `portfolio-dashboard:docs/research/<topic>/`、只有 PDF 進 self-media」——**那條已被推翻**，corpus 與成品現在都住本 repo。
- **canonical parity gate（寫完重抓重比）**：比對 `INDEX / 報告 / analysis.json / 模型 / PDF / ledger` 的持股％、股數、現價、日期、評級、版本逐值一致；被更正舊值全庫 grep=0 或明標歷史（**含敘事句**，per 紀律 #9；教訓：INDEX 修了 sector-overview 還活著）。**wrapper／各 INDEX 的 Phase 數與版本也在 parity 範圍**。
- **評分雙欄**：終評同時報「聲明範圍內」與「資料補齊後可達」兩欄，ACCEPTED-PARTIAL 的缺口不灌水也不隱藏。
- **review 收斂**：findings `P0/P1/P2＋owner＋finding_status＋evidence`；**open P0/P1=0 且 P0/P1 全 resolved、P2 全 resolved/accepted/deferred、new-claim diff=0、parity=PASS** 才 sign-off（severity×終態表見〈狀態詞彙〉）。修訂後先回歸驗舊 finding 再查新增句。
- 財報季更新走官方 skill `earnings-reviewer`；各標的若有自己的 skill 運用筆記，放該標的目錄下的 `SKILLS-PLAYBOOK.md`。
- **Exit**：coverage 零空白＋parity PASS＋兩位獨立 reviewer 終簽。

## 官方 skill 對應（不可用時 fallback）

| Phase    | 官方 skill                                                           |
| -------- | -------------------------------------------------------------------- |
| 1 產業層 | market-researcher                                                    |
| 3 財務層 | model-builder                                                        |
| 4/追蹤   | equity-research（thesis-tracker / catalyst-calendar / morning-note） |
| 財報季   | earnings-reviewer                                                    |

官方 skill／Agent 不可用時：依同一 output contract 人工執行並在 coverage matrix 記錄缺席，不得因工具缺席跳過該 Phase。
