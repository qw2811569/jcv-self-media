# EP50 研究主線埋伏股｜Claude 凍結後 tracked-state 複核

> 這份是**凍結後 QA 收據**，不是 issuance 來源。它不提名、不改判、不參與任何 SHA 釘定；
> `research-mainline-shadow-issuance.json` 的 `source_refs` 不含本檔，也不得為了收納本檔而重釘。
> 稽核於 2026-08-30(Sun) Asia/Taipei 進行，全程唯讀；被稽核的凍結證據一個 byte 都沒有被改。

## 1. 受審對象

| 項目 | 值 |
|---|---|
| repo | `docs/self-media`（`https://github.com/qw2811569/jcv-self-media.git`） |
| branch | `feat/ep50-editorial-workflow` |
| 本機 HEAD | `fdb6e91c06c53d178f1dab0c14973352843298fc` |
| remote SHA（`git ls-remote origin refs/heads/feat/ep50-editorial-workflow`） | `fdb6e91c06c53d178f1dab0c14973352843298fc` |
| 兩者一致 | 是。**branch 已 push**，不是「未推送」 |
| commit 檔數 | 25（`git show --name-only fdb6e91`） |

## 2. 執行的指令與通過／失敗數

| # | 指令 | 結果 |
|---:|---|---|
| 1 | `git show --name-only fdb6e91` | 25 檔 |
| 2 | `git ls-files --error-unmatch` 逐檔 × 25 | TRACKED 25／MISSING 0 |
| 3 | `git status --porcelain -- <那 25 檔>` | 輸出為空 = 25 檔全部 clean |
| 4 | `git ls-remote origin refs/heads/feat/ep50-editorial-workflow` | `fdb6e91c…` = 本機 HEAD |
| 5 | `node podcast/tools/check-research-mainline-strategy.mjs ep50` | `PASS … episode=ep50 required=false pilot_absent=false entries=1 reviews=0`，exit 0 |
| 6 | `node podcast/tools/check-research-mainline-strategy.mjs --all` | `PASS … mode=all episodes=ep50 required_fridays=0 entries=1 reviews=0`，exit 0 |
| 7 | `npm run check:research-mainline-strategy`（ci.yml 第 73 行的原句） | PASS，exit 0 |
| 8 | `node --test podcast/tools/{research-mainline-strategy,ci-workflow-shape,run-slot}.test.mjs` | tests 73／pass 73／**fail 0**／skipped 0／todo 0，exit 0 |
| 8a | 逐檔拆分 | `research-mainline-strategy` 16/16；`ci-workflow-shape` 8/8；`run-slot` 49/49 |
| 9 | 獨立重算 14 個 SHA pin（自寫 node script，不經受審 checker） | match 14／mismatch 0／missing 0 |
| 10 | 13 個 pinned 檔逐檔比 `git show fdb6e91:<path>` 與工作樹 bytes | 13/13 `SAME_AS_fdb6e91` |
| 11 | 乾淨 worktree（`git worktree add --detach fdb6e91`，全 checkout，實體 `node_modules`）重跑 5、6、8 | 結果逐字相同：PASS／PASS／73-73-0 |
| 12 | 同一乾淨 worktree 跑 CI 的 `npm test` node 半邊（`podcast/tools/lib/*.test.mjs podcast/tools/*.test.mjs`） | tests 1097／pass 1094／**fail 3**，exit 1 |
| 13 | 同三支失敗在 parent commit `2f725b1` 重跑 | 失敗數相同 = **非 fdb6e91 引入** |
| 14 | mutation battery（`/tmp` fixture 複本，凍結檔未動）| 6 個 mutant，KILLED 5／SURVIVED 1 |

`skipped` 三個 run 都是 0，沒有「setup 拋錯讓整個 describe 變 skipped」而只看 failed 數會漏掉的情形。

### 14 的細節（gate 到底咬不咬得動）

| mutant | 結果 | checker 回的最短一行 |
|---|---|---|
| M1 thesis bytes 漂移、不同步 SHA | KILLED | `ep50.issuance.source_refs[0].sha256 與 current bytes 不一致` |
| M2 issuance `6223`→`6515`、不同步 index | KILLED | `ep50 issuance_ref.sha256 與 current bytes 不一致` |
| M3 issuance `6223`→`9999` **並把所有 SHA 同步重釘** | KILLED | `issuance STOCK 9999 必須存在於 candidate_universe.deep_dive_stock_ids` |
| M4 抽掉 `UNIVERSE` source_ref 並重釘 index | KILLED | `issuance.source_refs 缺 UNIVERSE 證據角色` |
| M5 thesis bytes 漂移 **並把所有 SHA 同步重釘** | **SURVIVED** | （PASS） |
| M6 policy `effective_from` ep52→ep50 | KILLED | `policy.effective_from.episode 不得早於 ep52；ep50 只能是 PILOT` |

M5 存活**不是缺陷，是這層 gate 的宣告邊界**：SHA pin 擋的是「證據悄悄漂移而沒人重釘」，擋不了「把散文改寫後整套重新凍結」。
後者的 oracle 不在 checker 裡，而在第 10、11 項——remote SHA 加上 `git show fdb6e91:<path>` 的 byte 比對。兩層合起來才閉合，本收據把兩層都跑了。

## 3. SHA pin 是否全部吻合

**全部吻合，14/14。** 逐項：

- `index.active_policy_ref` → `research-mainline-shadow-policy-v1.json`：`43f188b3947675874fe4c286285675228f42fa2b7d345efe8eebd2e0530b5307`
- `index.entries[ep50].issuance_ref` → `ep50/research-mainline-shadow-issuance.json`：`dbc18e87ee8c3f70da9dfa75d04cb349ea81b8658a1f9f53ec3063917fba1db8`
- `issuance.policy_ref` → 同 policy，與 index 一致
- `issuance.source_refs` 11 筆全部 match（MAINLINE／UNIVERSE／CATALYST×2／PEER×2／MARKET×2／CODEX_MEMO／CLAUDE_MEMO／MUTUAL_REVIEW）
- `index.entries[ep50].settlement_ref` 為 `null`，`index.reviews` 為 `[]`——本輪沒有可對帳的結算或四週 review，這是 pilot 的預期狀態，不是缺件。

供下游對帳用，index 自身 current bytes 為
`0e26d73fc1ead748307193bab731471e48144ca94fb58180f968beceb4fc5704`（index 不自釘，此值只作參照，不得倒灌成新 pin）。

## 4. 歷史修正語言是否誠實

三條全部誠實，且有 tracked 出處：

1. **兩份 R3 只是彼此獨立，不是獨立提名。**
   `research-mainline-mutual-review-r3-2026-08-30.md` 明寫「Codex R3 與 Claude R3 在互讀彼此 R3 之前各自完成研究並選出旺矽；但旺矽是由 R2 互審交接共同要求補查的候選，因此兩份 R3 的收斂不能冒充『完全獨立提名』的額外佐證」。
   這正是把一個看起來像佐證的巧合降級回去，方向是**扣自己的分**，不是加分。誠實。
2. **EP50 候選池是主持人質疑舊產出後才重建的。**
   `research-mainline-thesis-2026-08-30.md`：「主持人先指出舊埋伏股沒有個股，Codex／Claude 才回頭重建 …… 因此 EP50 不冒充一個乾淨的 discovery-first 樣本，也不計入正式四週勝率」。
   `research-mainline-candidate-universe-2026-08-30.json` 的 `coverage.statement` 逐字同義，且 `full_market_exhaustiveness_claimed: false` 是**機器可讀的**同一句話，不是只寫在散文裡。
3. **正式 discovery-first 從 EP52 起。**
   policy `effective_from = {episode: "ep52", selection_date: "2026-09-04"}`；`episode-workflow.md:116` 標題就是「研究主線埋伏股（EP52 起）」；`research-mainline-shadow-v1.md:16`「正式 WEEKLY cohort 從 EP52 起，sequence 自 1 連續增加」；EP50 本身是 `cohort_kind: "PILOT"`、`sequence: 0`。四處一致，且 M6 mutation 證明 checker 真的會擋 policy 往前回溯。

**沒有發現任何一處把 EP50 講成乾淨樣本，或把兩份 R3 講成獨立提名。**

## 5. 最終候選是否仍是 6223 一席、第二席現金

**是。** `issuance.calls` 只有一筆，`kind: "STOCK"`、`stock_id: "6223"`、`name: "旺矽"`、`market: "TPEx"`、`editorial_label: "AMBUSH"`。

- 第二席現金的表達方式符合契約：`research-mainline-strategy.mjs` 規定 `CASH` 只能是「整週空手」的單獨一筆、不得與 STOCK 混用；**部分留現金**是以 STOCK call 上的必填 `cash_comparison` 欄位承載。本檔該欄有實質內容（本益比 107.71 倍、股價淨值比 30.99 倍、投信賣壓），不是佔位字串。
- `prior_week_return_pct: -7.959744`，遠低於 policy 的 `ambush_momentum_ceiling_pct: 3`；同層 6683（前週 +12.15%）在候選池被標 `PEER_COMPARISON`，沒有混進 issuance。動能股冒充埋伏股的路徑在資料上是關的。
- 候選池 8 檔、`deep_dive_stock_ids` 4 檔（4770／6223／6515／6664），與 thesis 的「八檔候選、四檔完整深挖」逐數吻合。
- 凍結後**沒有任何證據被改**：25 檔 commit 檔案 `git status` 全 clean，13 個 pinned 檔與 `fdb6e91` 的 blob byte-identical。

## 6. 稽核發現（不影響凍結有效性，但影響「CI 會綠」的宣稱）

**F1（阻擋 CI，優先）— 這條 branch 的 `npm test` 是紅的，而研究主線 gate 排在它後面。**
乾淨 worktree 於 `fdb6e91` 跑 `npm test` 的 node 半邊：1097 tests／1094 pass／**3 fail**／exit 1。三支同樣在 parent `2f725b1` 失敗，**不是 fdb6e91 造成的**：

- `check-production-receipt.test.mjs` 2 支：`FAIL production receipt: recordingMarketPack lane 必須是 release，收到 recording`。本機髒樹也一樣紅（4/6），是真的壞。
- `collect-reveal-scan.test.mjs` 1 支：`RevealScanError: calendar 2026-08-14 TWSE 缺 content-addressed raw：data/raw/589c07d2….json`。
  這支**本機 48/48 全綠、乾淨 checkout 必紅**，因為 `podcast/.gitignore:28` 有 `/data/raw/`——它依賴 gitignore 掉的資料。也就是說**它只在作者這台機器上會過**。

後果具體是這樣：`.github/workflows/ci.yml` 第 62 行先跑 `npm test`，第 73 行才跑 `npm run check:research-mainline-strategy`，同一個 job、預設 fail-fast，中間沒有 `if: always()`。所以只要現在開 PR，CI 會在 `npm test` 就紅掉，**研究主線 gate 一次都不會執行**。`ci-workflow-shape.test.mjs` 綁住了「gate 有接進 CI、沒有 `if:`、沒有 `continue-on-error`、package script 逐字相符」，但它綁不住「前一步紅掉導致這一步根本不跑」。這是宣告與實跑之間的落差，不是 gate 寫壞。

**F2 — R1／R2 的來源鏈沒有進版控。**
`podcast/ep50/` 底下 `research-mainline-claude-2026-08-30.md`、`…-claude-r2-…`、`…-codex-2026-08-30.md`、`…-codex-r2-…`、`…-mutual-review-r1-…` 五份**存在於本機但未 tracked**（不是被 ignore，是從沒 `git add`）。
所以互審 R3 那句「旺矽是由 R2 互審交接共同要求補查的候選」**無法從 tracked／remote 狀態驗證**——只能在作者這台機器上驗。這不影響 issuance 有效性（issuance 只釘 R3 兩份 memo 與 mutual review，三份都 tracked、都比對過 byte），但它讓「歷史修正」那一段的來源鏈對外部審查者是斷的。

**F3 — EP52 的硬 gate 目前在活體狀態下沒有被走到。**
`episode-registry.json` 尚未登記 ep51／ep52，所以 `--all` 的輸出是 `required_fridays=0`：目前只有 EP50 pilot 這一條路徑被實跑驗證。EP52+ 的 fail-closed 分支（`check-research-mainline-strategy.mjs:315-325`）的牙齒目前只有 unit test 證明，還沒有活體 tracked state 證明。這是時序問題不是缺陷，但在 ep52 登記進 registry 之前，不能宣稱那條路徑已經在真實狀態下驗過。

**F4 — 派工 brief 的前提有一處與檔案不符（更正）。**
brief 寫「The workflow is `pull_request`-only」。實際上 `ci.yml` 第 32-34 行是 `pull_request:` **加上** `workflow_dispatch:`，也就是不開 PR 也能手動觸發。
我**沒有**觸發它——brief 明令不得產生外部狀態，而且手動 dispatch 出來的綠燈也不等同 PR gate。此處只做事實更正，不改變 `GITHUB_ACTIONS` 判定。

## 7. 判定

```
TRACKED_STATE=PASS
GITHUB_ACTIONS=PENDING_NO_PR
```

`TRACKED_STATE=PASS` 的意思限定為：`fdb6e91` 的 25 檔全部 tracked、全部 clean、remote 與本機同 SHA；14 個 SHA pin 獨立重算全對；13 個 pinned 檔與 commit blob byte-identical；契約語意（候選池綁定、UNIVERSE 必存、policy 不可回溯、動能上限、CASH 互斥）由 mutation 逐條證明會 fail closed。

`GITHUB_ACTIONS=PENDING_NO_PR` 的證據（全部唯讀 `gh`）：

- `gh pr list --head feat/ep50-editorial-workflow --state all` → `[]`（含已關閉，零筆）
- `gh run list --branch feat/ep50-editorial-workflow` → `[]`
- `gh api …/actions/runs?head_sha=fdb6e91c…` → `total_count: 0`
- `gh api …/commits/fdb6e91c…/check-runs` → `total_count: 0`
- `gh api …/commits/fdb6e91c…/status` → `state: pending`，`statuses` 0 筆

**這不是「branch 沒推上去」**：`git ls-remote` 回的就是 `fdb6e91c…`，遠端 ref 存在且指向同一個 commit。是「已推送、但沒有 PR，所以 `pull_request` workflow 沒有任何理由被觸發」。
沒有開 PR、沒有 `workflow_dispatch`、沒有製造任何外部狀態。**目前沒有任何一次 hosted CI 實跑，不得把上面任何一項本機綠燈說成 hosted CI 已通過。**

## 8. 分項評分

| 維度 | 分數 | 依據 |
|---|---:|---|
| Correctness | **10.0** | 14/14 pin 由獨立 script 重算吻合；13/13 pinned 檔與 `fdb6e91` blob byte-identical；6 個 mutant 5 個被殺，唯一存活者是已宣告的邊界且由 git 層閉合；6223 一席／第二席現金與候選池 8-4 結構逐數對得上；三條歷史修正在四份檔案間一致，且其中一條有機器可讀欄位（`full_market_exhaustiveness_claimed: false`）背書，不是只寫在散文裡。 |
| Regression safety | **7.5** | gate 本身寫得有牙、接線有 exact-equality 測試護住。扣分全在交付鏈：F1 讓 `npm test` 在這條 branch 就是紅的（其中一支只在作者機器上會過），而研究主線 gate 排在它後面且沒有 `if: always()`，所以開 PR 也走不到它。互審 R3 已寫「tracked CI signoff 待遠端實跑後另立」——本收據就是那次複核，答案是**今天還不可能綠**，這必須明講，不能用本機 PASS 頂替。 |
| Declared-scope coverage | **8.5** | 契約宣告的範圍（MOPS window ＋供應鏈 peer、不宣稱窮盡全市場）確實被 8 檔候選、4 檔深挖、`coverage.channels` 與 checker 的 UNIVERSE 綁定完整覆蓋，邊界也沒有藏起來。扣分在 F2（R1／R2 來源鏈未 tracked，歷史修正對外不可驗）與 F3（EP52 必發路徑目前 `required_fridays=0`，牙齒只有 unit test 證明、沒有活體狀態證明）。 |

## 9. 這份檔案的身分

- 這是**凍結後 QA 收據**，**不是 issuance source**。
- 它不得被加進 `research-mainline-shadow-issuance.json` 的 `source_refs`，不得被任何 SHA pin 引用，也不構成重新凍結的理由。
- 它不改變 6223 的持有窗（2026-08-31(Mon) 開盤至 2026-09-04(Fri) 收盤）、不改 checkpoint、不改 invalidation、不改開獎尺。
- 稽核期間對凍結證據零寫入；唯一新增檔案就是本檔，且本檔未 commit、未 push。
- 若 F1 修好後開了 PR 並有 hosted CI 實跑，`GITHUB_ACTIONS` 的結論要以那次 run 的 head SHA 為準另立收據，**不回寫本檔**。

—— Claude，2026-08-30(Sun)，Asia/Taipei
