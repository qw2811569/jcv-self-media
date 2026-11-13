# 規則與來源定位

既有規則標 `preexisting`，下列摘錄 bytes 直接來自固定來源；卡片只提供讀取順序。
這是 H0 所依據規則的可攜子集，不宣稱等同私密 H0 附件。未摘錄部分及正式關卡仍須交回原流程。

所有來源 repo：`qw2811569/jcv-self-media`。SHA 是固定版本與檔案指紋，不是新方法核准。

| 相對路徑 | 完整 commit SHA | SHA-256 | 用途／章節 |
| --- | --- | --- | --- |
| `research/PLAYBOOK.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `2894f87b067ddc17cfbf15fcacd2adf4fe782a24f001bc18f80d002f93d54e6a` | 狀態詞彙、橫切紀律、claim ledger、Phase 0／2 |
| `RESEARCH.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `862025cbfce303a84600946c91e5f994028f9890d0379994bd9072ded706a5d1` | 現在的分工及正式引用邊界 |
| `.claude/skills/sector-deep-dive/SKILL.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `aef18db6db8f6d77402e4f9b178bb0f39a71a92aab3a597fff63b9c698b58c36` | Preflight 與 Final exit；只作來源，不變更 skill |
| `research/docs/harness-evolution/portable-design.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `c4bf8d1b7f6547a942ef77b2c88005a42b94afcdba1d278627599f59cd55e4c9` | §3–7、§10.1；建置與回流契約 |
| `research/docs/harness-evolution/final-design.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `5d8558e3bb441bc390a94f2390ff20362823b69f268d45354557d38b287ec675` | §4 比較前置與停止；§5 教訓生命週期 |
| `research/experiments/2026-11-harness-r1/README.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `7615334acccea81d88524802f3bcc7fc3c8bc4083adb5df4f9108300ad18a2e8` | RS-6 必要原件不足，BLOCKED |
| `research/experiments/2026-11-harness-r1/rs8/README.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `1d0d0c3641e07befb929af2dc38b61433c74e6e241953501a406d605bdfe118f` | 材料已核、隔離未驗 |
| `research/experiments/2026-11-harness-r1/rs10/README.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `f04689d986524f9e1883b2c920348b454e0c2208747738469b1160fc075947d0` | 跨對話歷史工具仍載入、collaboration 宣告未驗；圖片負件 PASS |
| `research/experiments/2026-11-harness-r1/rs11/README.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `4be80e77b2becf1fcf65df59d776d270d0e80a98a5ce5914a6a329da5265bd44` | 不帶 pages 的 PDF 入口與視覺驗收 |
| `research/experiments/2026-11-harness-r1/rs12/README.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `14c41398c8b38ef2e2fc10535cde6b02c4142a54424e0f13db787a79a14eaeaf` | 正式封包缺逐檔可讀路徑 |
| `research/experiments/2026-11-harness-r1/rs13/README.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `3a666d156f628b95a29b08a2e7f0a4f51772888c3780dfece7012fe824eebcb6` | 全文與上下文驗收失敗 |
| `research/experiments/2026-11-harness-r1/rs14/README.md` | `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed` | `9109baf5e5373f342e4bc2a2da44d1a91dc87c9f57f4b6e0a731ff995869faf5` | 切段目錄通過；作者啟動器失敗，停止比較 |

接頭對應：Claude `references/` 為同版核心逐檔複本；兩端 `knowledge.md` 為同版核心依序串接。
`instructions.txt` 只引導讀取，不另設研究判準。方法 → 摘錄 ID 見各卡。


## R-status · 狀態詞彙

來源：`research/PLAYBOOK.md`，commit `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed`，原文 L17–L24；狀態 `preexisting`。

<!-- 精確摘錄開始 -->
## 狀態詞彙（三套 status 分名，禁混用）

| 名                  | 域                   | 允許值                                                  | 傳播規則                                                                                                                                                                                 |
| ------------------- | -------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `phase_exit_status` | 每 Phase 出口        | `PASS / ACCEPTED-PARTIAL / BLOCKED`                     | ACCEPTED-PARTIAL 必填：缺什麼＋為何查不到＋哪些結論連帶降級＋補齊觸發點                                                                                                                  |
| `coverage_status`   | coverage matrix 每格 | `done / explicitly-unavailable / out-of-scope-approved` | 任一格 `explicitly-unavailable` ⇒ 該 req 所屬 Phase 的 exit **至多** ACCEPTED-PARTIAL，禁標 PASS                                                                                         |
| `finding_status`    | review findings      | `open / resolved / accepted / deferred`                 | **severity × 允許終態**：P0/P1 只准 `resolved`（改標 accepted/deferred=帶風險闖關，禁止）；P2 可 `resolved / accepted / deferred`。sign-off 條件寫 **open P0/P1=0 且 P0/P1 全 resolved** |

<!-- 精確摘錄結束 -->


## R-enforcement · 橫切紀律總則

來源：`research/PLAYBOOK.md`，commit `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed`，原文 L25–L25；狀態 `preexisting`。

<!-- 精確摘錄開始 -->
## 橫切紀律（全程有效，違反=退回）
<!-- 精確摘錄結束 -->


## R-review · 橫切紀律 #1b

來源：`research/PLAYBOOK.md`，commit `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed`，原文 L31–L50；狀態 `preexisting`。

<!-- 精確摘錄開始 -->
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

<!-- 精確摘錄結束 -->


## R-evidence · 橫切紀律 #2–9

來源：`research/PLAYBOOK.md`，commit `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed`，原文 L51–L64；狀態 `preexisting`。

<!-- 精確摘錄開始 -->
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
<!-- 精確摘錄結束 -->


## R-ledger · claim ledger schema

來源：`research/PLAYBOOK.md`，commit `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed`，原文 L67–L76；狀態 `preexisting`。

<!-- 精確摘錄開始 -->
## claim ledger schema（`pipeline/sources.jsonl`）

- **base 欄位**（每筆必有）：`claim_id / type / entity / metric / unit / denominator / as_of / methodology / source_tier / url / publisher / published_at / accessed_at / origin_id / status / reviewer`。`type` 必為 `claim | event`（discriminator 必填，缺=FAIL，防漏標 event 繞過加驗）。`source_tier` enum：`filing / company / official / media / estimate`；一手源＝`{filing, company, official}`。
- **event extension**（`type:"event"` 筆另加）：`instrument / amount / conditions / stage / recognition`（stage enum 見紀律 #6）。
- **多源表示法**：同一 claim 的第二源起放 `corroborating_origins: [{origin_id, url, publisher, source_tier}]`（object 完整四欄，每個 corroborator 的 `origin_id` 同 base 驗非空字串，R6-N1；字串湊數=FAIL），**不開多列**（claim_id 唯一）。
- **修正欄**（status=corrected 必填）：`corrected_claim / verdict_ref`。
- **狀態機**：初始 `unverified` → `{confirmed | corrected | refuted | not-adopted}`；`refuted / not-adopted` 為 terminal。**`confirmed` 准入（機器強制，違規=FAIL 非 WARN）**：≥2 個獨立 `origin_id`（**strip 正規化後**去重，空白變體不算獨立源，R4-N2a；`origin_id` 需非空字串，空白 origin 的 tier 不得貢獻一手准入，R5-N3）**且** ≥1 有效源 tier ∈ 一手源；單源標 `unverified`＋正文〔單源〕。同一新聞稿／賣方報告的 N 家轉載＝同一 `origin_id`＝1 源。
- **validator**：`python3 research/scripts/research/validate_ledger.py <topic-dir>` 驗 parse／claim_id 唯一／required fields（含 type+event extension）／tier+status enum／corrected 必填欄／verdict_ref 反解／confirmed 准入（獨立源+一手）／`sources.md` 必在＋**恰一行 anchored `ledger_count: N`**（同行、`[ \t]` 不跨行，R5-N4）與 jsonl 筆數一致（任意「N 條」字樣不算統計行，R4-N2b）；jsonl 零筆=FAIL（R5-N7）；`verdict_ref` 反解需字元邊界精確命中（V1 不得誤中 V10，R5-N8）。**設計原則：無 WARN 級——會被忽略的警告不是 gate，全部 FAIL**。自測 fixtures：`python3 research/scripts/research/test_validate_ledger.py`（筆數由實際 executed checks 累計、不在本檔寫死，含歷輪 false-pass／bypass 對抗案例重現）。輸出存 Exit evidence。
- 宣稱分層〔申報文件〕＞〔多源〕＞〔單源〕＞〔估計〕＞〔假說〕逐條標。

<!-- 精確摘錄結束 -->


## R-scope · Phase 0

來源：`research/PLAYBOOK.md`，commit `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed`，原文 L77–L86；狀態 `preexisting`。

<!-- 精確摘錄開始 -->
## Phase 0 · 盤點＋範圍宣告

- grep `INDEX.md`＋`stock-reports/**/corpus/INDEX.md`＋memory：同主題既有研究續建不重開；續建先跑 stale-value scan。
- 開 `stock-reports/<date>-<topic>/corpus/`＋`INDEX.md`；審修軌跡放同目錄的 `reviews.md`。
  ⚠ **不要開在 `portfolio-dashboard:docs/research/<topic>/`**。owner 於 2026-08-04（星期二）與 2026-08-05（星期三）裁定個股／族群完整分析屬韭菜之聲，歸本 private repo，不歸產品 repo；產品 repo 的 `check:content-boundary` gate 會擋下回流。
  依據：[`portfolio-dashboard:docs/decisions/2026-08-04-research-corpus-belongs-to-self-media.md`](https://github.com/qw2811569/portfolio-dashboard/blob/main/docs/decisions/2026-08-04-research-corpus-belongs-to-self-media.md)。
- 建 **coverage matrix**（`coverage.md`）：用戶每句要求給 `req_id`，列 `req × 公司 × phase_id × coverage_status × evidence × 產物頁 × reviewer`（`phase_id`＝傳播規則的 join key：unavailable 的格機械對到要降級的 Phase），禁空白。每 Phase 更新。
- 建 **entity map**：母子結構、代號、主要廠區、關係企業。
- **Exit**：coverage matrix 初版＋entity map 落檔。

<!-- 精確摘錄結束 -->


## R-company · Phase 2

來源：`research/PLAYBOOK.md`，commit `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed`，原文 L93–L98；狀態 `preexisting`。

<!-- 精確摘錄開始 -->
## Phase 2 · 公司層深查（每檔逐一，先於建模）

每檔四件套：①技術／專利（申報文件、招股書原文，非新聞轉述）②客戶具名證據與佔比（年報大客戶表、對手招股書交叉）③集團持股結構（實查最新年報）④隱藏資產／母集團資源。「全球前三」類排名必找原始口徑。

- **Exit**：coverage matrix「檔 × 四件」全格 `done` 或 `explicitly-unavailable`（附查過哪裡；後者觸發本 Phase ACCEPTED-PARTIAL）；產出併入 `premium-decomposition.md` 補遺節或獨立檔。

<!-- 精確摘錄結束 -->


## R-preflight · Preflight；完整基本面研究仍需兩份全文

來源：`.claude/skills/sector-deep-dive/SKILL.md`，commit `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed`，原文 L10–L18；狀態 `preexisting`。

<!-- 精確摘錄開始 -->
## Preflight（觸發後、進 Phase 0 前，只做偵察不產檔）

1. 讀 `research/PLAYBOOK.md` 全文（版本、repo 邊界、狀態詞彙、橫切紀律、Phase 清單）。
2. grep `INDEX.md`＋`stock-reports/**/corpus/INDEX.md`＋memory 查同主題既有研究；有既有研究＝續建，先跑 stale-value scan。
3. **先分類交付形狀**：個股版或族群版。判準與五條族群特有紀律見 PLAYBOOK 的〈族群版 vs 個股版〉一節——**族群版＝每檔都建模、每檔都判定、每檔都跑四件套**；一檔深＋其餘各佔一行 comps 是個股報告披族群外皮。個股版則產業層 Phase 縮為該股所處產業段，其餘 Phase 相同。
4. 報告類型另受 `stock-reports/report-workflow-system.md` §2 管（單一個股 Deep Dive／雙股對照 Versus／族群主題 Sector），§3 是七頁 slot、§4 有小市值防火牆與圖表紀律。**這份規範與 PLAYBOOK 是兩條 track：PLAYBOOK 管研究與 gate，report-workflow-system 管對外報告的形狀。開工前兩份都要讀。**

coverage matrix、entity map 等產檔動作屬 Phase 0，照 PLAYBOOK 做，不在 preflight 先建。

<!-- 精確摘錄結束 -->


## R-current-routing · 目前分工，不恢復 Qwen／GLM

來源：`RESEARCH.md`，commit `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed`，原文 L54–L55；狀態 `preexisting`。

<!-- 精確摘錄開始 -->
模型重建另依 [`research/REPRODUCIBILITY.md`](research/REPRODUCIBILITY.md) 的 Python 版本、相依套件與平台限制執行；上述 ledger 與日期檢查不代表已重算模型。PLAYBOOK 的研究步驟與格式繼續沿用，但舊 Qwen／GLM 派工及 Desktop 路徑不代表現在可以啟用；當次分工與審查以目前 Herdr 任務及本人最新裁示為準。

<!-- 精確摘錄結束 -->


## R-lessons · §5；設計契約，非本次效果證明

來源：`research/docs/harness-evolution/final-design.md`，commit `5c7b7831aa0231d4e247e3d3f832a6f3d0d237ed`，原文 L130–L140；狀態 `preexisting`。

<!-- 精確摘錄開始 -->
## 5. 教訓生命週期：先讀到、再驗動作、最後判效果

1. **候選寫入。** 來源可以是實驗反思、審查 major、核實事後更正，或 Herdr ready 的「For AGENTS.md」建議。記具體動作、觸發／不適用條件、固定版本證據、反例、owner、副作用及預期成本；不收「更仔細」，不把公司數字寫成通用規則。建議不等於已改 AGENTS.md；腳本只驗格式，reviewer 核語意。
2. **限域試用。** 經離線比較與原有審查程序後，於核准範圍分送；研究由研究 owner 批、工程依 P4 已有授權收件。每案最多三條、合計不超過1,200中文字，沒有適用條目也記空集合；此為首輪上限，可另案憑效果調整，不能由模型自行加大。
3. **具體讀取位置。** 未來由各 space Assistant 在 Herdr brief 的 scope 後加入「本次適用教訓」及包 hash；reviewer 的驗收段同附可見動作與反例。研究可在 `sector-deep-dive` Preflight 留固定版本索引指標；P4 優先工程 brief／reviewer brief，研究提案次之。不改全域 reviewer 模板。既有 PLAYBOOK／CLAUDE.md 規則只附版本與定位，受限 worker 讀不到時提供有來源的精確摘錄；記為 `preexisting`，不能歸功於新教訓。Pi brief 必須明附可讀路徑與必要指引，不能假設它會讀 AGENTS.md。
4. **採用歸因。** 開始時記 eligible（應適用）、loaded（讀入哪版與時間）；交件時給 acted（實際動作）的軌跡／行號，且動作早於收到審查答案。只複述規則不算 acted；適用未分送是分送失敗，n/a 須理由。兩個後續不同新任務有完整鏈，才可提出該範圍 L3 證據；若原本已做相同動作，標 preexisting／confounded（無法分離原因）。
5. **效果量測。** 後續另案做 ablation（只移除新增教訓的離線對照），保留全部既有安全規則；在非發源題以有／無教訓各三次，沿用凍結的錯誤、覆蓋與成本判準，不在真交付故意扣掉已知防護。行為變多、前後趨勢與品質改善分開報，無區辨力就未知，不能自評晉級。
6. **複查與退役。** 研究每累積五個適用案例複查，30天只提醒，低頻無樣本不強制退役；工程五個適用任務或14天先到時複查。兩個可重現案例顯示新增嚴重錯誤／負效益，或兩輪有區辨力的消融仍無效果，提出縮窄／停用；來源推翻、版本不相容或權限衝突立即暫停注入並交 owner。升為 L0 後先證明相同行為已被強制、正常流與負件都通過，再由有權者核准退役文字。包滿先不加或縮窄，不能為配額刪安全義務。

狀態為候選→限域試用→有效→暫停／退役，使用追加事件留原證據與替代原因。研究教訓正式晉級／退役由研究 owner 裁示，工程由 P4 Assistant 依授權收件；若涉及研究規則、既有具名審查或正式部署，就回到相應權限門。退役的是教訓注入，不刪歷史研究、裁示與原失敗。跨域轉移只成候選，對方另驗才能生效。

<!-- 精確摘錄結束 -->
