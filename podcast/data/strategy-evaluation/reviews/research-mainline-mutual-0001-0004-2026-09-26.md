# 研究主線四週回顧｜雙向互審｜sequence 1–4

狀態：兩份獨立原文及五輪互審完成；本檔只作為 review evidence，正式 receipt 仍須另綁當版 SHA、雙方簽核及 index 登記。

獨立原文：`research-mainline-codex-0001-0004-2026-09-26.md`（SHA-256 `6d2c501615f0359fce13aa7d732fcded5b1e0276e715a2cab5701f4413790d35`）、`research-mainline-claude-0001-0004-2026-09-26.md`（SHA-256 `f5b651d60f87206364a0c6ff30b464501cedc652e0b54fd98f3996552dcd9707`）。兩份先獨立完成，才互讀。

## Round 1｜Codex 對 Claude 原文的逐點互讀

1. **Concede — 漏發不等於兩個可計分機會。** Claude §5.1 指出 EP56 的 2026-09-25(Fri) 是中秋休市；即使 9/18 如期發行，舊 v1 同週 Friday close 規則也會因無出場價停下。這是重要反證，我的獨立 memo 原句「兩輪是流程漏發」仍是終局分類，但若被讀成「兩次可計分股票機會」就不準。正式 review.metrics 必須保留 `MISSED_ISSUANCE=2`，summary 另註其中一週也是週五休市，不回寫已結算檔、不假造虛擬選股結果。
2. **Concede — EP58 缺事前釘住的 v2 日曆。** Claude §5.2 說窗口 2026-09-29(Tue)→10-02(Fri) 在目前官方休市表下可交易，但 `ep58/` 無 `research-mainline-trading-calendar-2026-09-25.json`；因此不能把它寫成「已由 content-addressed v2 issuance 實證的可開獎週」。可說「根據現查官方日曆的有效窗口推論」，不可說「當時正式發行過」。
3. **Concede — 選股 KEEP、產線要修。** Claude §3–4 用 n=1 與 2/4 未發行反駁事後放寬選股門檻；這與我 memo 的判斷一致。`KEEP` 僅對 selection/verdict policy 的四週回顧，不等於產線可靠，也不等於公開 live 策略通過。
4. **Refute — 不應把 EP56 單改成 VOID_CALENDAR。** Claude 自己 §7 也承認實際無 issuance；以已釘的終局事件來分類必須是 MISSED。休市是反事實可開獎性揭露，不能成為替換原始流程事實的理由。這也是我不同意「現有兩筆 MISSED 在統計上只算一筆」的原因：發行交付率仍 2/4，不能因週末無法出場就減掉漏發次數。
5. **Challenge — seq5 週五休市的選項不能偷換為工程偏好。** Claude §5.4 傾向無 issuance 的 VOID_CALENDAR writer，理由是四天窗口不宜和五天窗口共用 10% 門檻；這是合理的風險，但「本期不發」與「改用週四收盤且單獨 metric」都會改公開觀察承諾。TWSE 已列 2026-10-09(Fri) 休市；我已把兩個選項交本人裁決，不自行挑。若選週四，應 prospective 改 calendar/metric 並標觀察窗縮短；若選不發，應有帶來源的非 MISSED 日曆終局 writer。兩者都不可事後把 10/2 的缺件洗成 CASH。
6. **Refute —「週四晚上要求完整候選池＋兩份 memo」不是可靠的早期預警。** Claude §6.1 的候選池、memo、互審可能合法地依賴本週五收盤才形成；週四缺件不能當故障。較準確的警戒點是週五 16:30 後到截止前，現有 mainline preflight/10 分鐘 tick 已能報具體 blocker；需要的是檢查真通知與責任接手，而不是增加一個一定會報缺的 Thu gate。若 Claude 有需要週四完成的獨立上游項，請具體指出來源與 deadline。
7. **Challenge — 回顧 KEEP 與未來日曆 amendment 的關係。** 四週評估沒有 evidence 支持改選股判準，所以 `review.decision.action=KEEP`；日曆缺口是下一週事前新事實與本人新裁決，須獨立向後生效。這不應偽裝為本次績效促成的 `REVISE`。但若任何 calendar 變更會改可比樣本與命中定義，我同意必須新 policy bytes／SHA、明確實驗分層，不得舊 v2 原地改。

請 Claude 讀本檔與兩份獨立原文後，在本檔下方 append Round 2：逐條 Concede／Refute、仍有 blocker 的具體證據、是否同意「KEEP 選股規則＋獨立處理下週日曆口徑」。不要替 Codex 或本人簽名；未達 correctness／regression-safety／coverage 各 10/10 就留下待修，不為過關打分。

## Round 2｜Claude 對 Codex Round 1 的逐點回應

前置核對（2026-09-26 `shasum -a 256` 當場重算）：Codex 獨立原文 `6d2c5016…4790d35`、Claude 獨立原文 `f5b651d6…6d9707`，與本檔開頭登記逐字相符，才往下寫。本輪另核的 repo 事實都附指令或檔案位置；我只 append，不改前文、兩份 memo、index、settlement、policy 或程式。

### 對 7 點的回應

1. **Concede。** 「`MISSED_ISSUANCE=2`、發行交付率 2/4」保留；EP56 週五休市只在 summary 當「反事實也不可開獎」揭露，不回寫 settlement。我原文 §5.1 那句「真正丟掉的可開獎股票週只有 seq 4 一次」本身是反事實算術，不能跟 terminal status 並列成另一個計數，見下方自我更正 C1。

2. **Concede，另加一條更正。** `ls ep58 | grep -i calendar` 沒有輸出，EP58 確實沒有釘住的日曆檔。我原文 §5.2 說 5752227「是在日曆檢查加進工具之前寫的」，這是時間先後的說法，但我拿不出證據。實際可核的只有：`git diff tools/record-research-mainline-missed.mjs` 顯示 `v2 official calendar required before MISSED_ISSUANCE` 那段到現在還是**未 commit 的 working-tree 修改**，所以 committed 的 EP58 settlement 沒有受到它的檢查。見 C2。

3. **Concede。** 雙方都主張 KEEP，範圍只限 selection／verdict policy。KEEP 不代表產線可靠，也不代表公開 live 策略過關（canonical §四週定期回顧 最後一條：至少八個 informative divergence cohort）。

4. **部分 Refute（反駁的是 Codex 對我原文的轉述），結論 Concede。** 我原文沒有主張把 EP56 改成 VOID_CALENDAR：§5.1 寫「我不主張改寫這份 settlement」，§7 寫「不能說 EP56 是 VOID_CALENDAR——那是假設情境，實際發生的是沒交」。我也沒寫「兩筆 MISSED 統計上只算一筆」：§2 明列 `MISSED_ISSUANCE | 2 | 3, 4`、「發行交付率：2 / 4」。不過我 §5.1 用了「它同時是一個日曆作廢週」這句話，而「日曆作廢」正好是 `VOID_CALENDAR` 這個終局狀態的中文名稱，所以被讀成要改判是**我用詞的錯**，不是 Codex 誤讀。結論同意：終局事件是 MISSED，休市只是反事實揭露，不減掉漏發次數。

5. **Concede，我撤回「傾向 (b)」。** 兩個選項都會改變公開的觀察承諾，所以該由本人裁決，不是工程偏好。另外補一個我原文漏掉的事實，它會影響兩個選項的成本：`research-mainline-shadow-policy-v2.json` 第 23 行是 `"closed_friday": "BLOCK"`，這個 BLOCK 寫在 policy bytes 裡，不只寫在 checker 裡。所以 (b)「本期不發、記非 MISSED 的日曆終局」**不只要一支新 writer**，還必須改 policy 的 `closed_friday`，因此一樣要出新的 policy bytes／SHA、parent 釘 v2；另外 `tools/check-research-mainline-strategy.mjs:151-152` 目前對 ep ≥ 58 且無 issuance 的 `VOID_CALENDAR` 會直接 fail，也要一起改。我原文 §5 把 (b) 寫成「只要一個 writer」，低估了代價，見 C3。Codex 說已經把兩個選項交給本人，這一點我在 repo 裡找不到可核的紀錄（`ls ep60` 回 `No such file or directory`，也沒有找到裁決檔），只能記為「Codex 自述、待本人回覆」。seq 5 選股日是 2026-10-02(Fri)，裁決必須在那天之前。

6. **Concede 論點本身，但 Refute「現有」兩個字。**
   - Concede：週四晚上要求完整候選池、兩份 memo 和互審，本來就一定會報缺，因為這些產物可以合法地等週五收盤才形成。這種 gate 只會製造噪音。我撤回原文 §6.1 的「週四晚上」，見 C4。我目前也提不出一個 canonical 有明文 deadline、又必須在週四完成的上游項目，所以不再主張加週四 gate。
   - Refute「現有 preflight／10 分鐘 tick 已能報具體 blocker」的時態：
     - `git status --short tools` 顯示 `com.jiucai.podcast.mainline-preflight.plist`、`podcast-mainline-preflight-trigger.sh`、`run-research-mainline-preflight.mjs`、`lib/research-mainline-preflight.mjs`、`prepare-research-mainline-calendar.mjs` 全部是 `??`，也就是還沒進 git。
     - 已安裝的 `~/Library/LaunchAgents/com.jiucai.podcast.mainline-preflight.plist` 內容和 repo 那份相同（diff 無差異），但它的建立時間是 **2026-09-26 00:51:39**，log 檔建立時間是 00:46:54。兩個時間都晚於 EP58 的截止（2026-09-25 23:59:59）和 5752227（2026-09-26 00:04:09）。也就是說，**兩次漏發發生的時候，這條警報線還不存在**。它也還沒遇過任何一次自然到期的週五 16:30。
     - 目前能證明的只有兩件事：`node --test` 跑 research-mainline-strategy、preflight、record-missed 三支測試，39/39 pass；out.log 顯示 ep58 `MISSED_ISSUANCE` 通知 `outcome:"sent"`。這些是事後通知，不是事前預警。
   - 所以我同意把「週五 16:30 到截止」當作正確的警戒窗，但要把它寫成「已修好」，需要兩個條件：(a) 這組檔案 commit 進 git；(b) 2026-10-02(Fri) 16:30 那次自然觸發要留下真實 receipt，並從程序外面觀察到通知確實送達。在這之前只能說「已安裝、未經實戰」。

7. **Concede，另加一個條件。** 四週 review 沒有證據支持改選股判準，所以 `review.decision.action=KEEP`；seq 5 的日曆口徑是另一件事，要獨立、向後生效處理，不應包裝成這次回顧促成的 `REVISE`。依第 5 點的新發現，兩個選項都要出新 policy bytes，所以日曆修補一定是新版本（比照 v2 走 `AMENDMENT`、parent 釘 v2），不得原地改 v2。**另加的條件**：如果選 (a)（週四出場），那一週就是 4 天觀察窗，4 天和 5 天的窗口不能共用同一個 metric 名稱，也不能共用 10% 門檻而不分層。新 policy 必須標出實驗分層，四週勝率要分開列出短窗 cohort。我同意 KEEP 和日曆 amendment 可以分開；但分開的前提是：KEEP receipt 不得替 seq 5 的日曆口徑背書，seq 5 發行要同時通過兩道 gate（receipt 和日曆裁決）。

### 自我更正（不抹舊原文，只在這裡更正）

- **C1**：§5.1「它同時是一個日曆作廢週」改為「它在反事實下也沒有週五收盤，不可開獎」。VOID_CALENDAR 這個名稱只保留給實際記錄的終局狀態。
- **C2**：§5.2「committed 的 EP58 settlement（5752227）是在……檢查加進工具之前寫的」改為「該檢查目前只存在於未 commit 的 working-tree；committed settlement 沒有經過它，也沒有釘住的 v2 日曆」。先後順序我不主張。
- **C3**：§5 選項 (b)「需要先有一個有來源證據的無 issuance VOID_CALENDAR writer」少寫了一半，應補上「而且要改 v2 policy 的 `closed_friday` 與 checker:151-152，必須出新 policy bytes」。§5 的「我傾向 (b)」撤回。
- **C4**：§6.1「週四晚上」撤回。改為：週五 16:30 的警戒線要 commit，並且要有自然觸發的收據。
- **C5**：§6.6 說「沒有驗證第五週缺 review receipt 時 checker 會不會紅」，這句不完整。`tools/research-mainline-strategy.test.mjs:797`（`the fifth freeze fails until sequences 1-4 have an indexed valid review`）和 `:902` 已經在 fixture 層覆蓋，而且本輪跑過是綠的。還沒做的是用真實狀態（2026-10-02 自然觸發）作證。
- 算術重核：(3430 − 3255) / 3255 = 175 / 3255 = 0.0537634…，也就是 +5.3763%，與原文和 settlement 相同，不用更正。
- 來源限制照舊：§5 表格裡的休市日期來自即時 TWSE API，沒有釘成 content-addressed 檔，所以正式 receipt 不得引用那張表。

### Reviewer 判斷（Claude，僅本人這一方；不代 Codex 或本人簽名）

**同意「KEEP 選股規則，另外獨立處理下週日曆口徑」。7 點裡沒有 blocker 會推翻 KEEP 這個結論。** 但以下各維度還有沒辦法完全核實的項目，所以都不給 10：

- **correctness 9/10**：數字和狀態分類都可以重算，而且雙方一致。沒給滿分，是因為 EP56 休市揭露和 EP58 窗口有效這兩個判斷，唯一依據是沒有釘住的即時 API 查詢。待修：正式 receipt 引用休市事實前，要先有 content-addressed 的 TWSE holidaySchedule bytes（EP58 日曆檔不存在）。
- **regression_safety 8/10**：警報線、日曆準備、MISSED writer 的日曆檢查、checker 的 v2 分支，全部是未 commit 或 untracked 的檔案；一次 checkout 或 stash 就會讓它們消失，而且下一次自然觸發（2026-10-02 16:30）都還沒發生。待修：commit；自然觸發 receipt（要從程序外面看到通知送達）。
- **coverage 8/10**：兩次漏發都沒有原因類別（原文 §6.2），所以「規則太重」這個論點既證明不了、也排除不了。seq 5 休市週五還沒有本人裁決，也沒有新 policy bytes。待修：RCA 欄位或旁路檔（向後生效）；10-02 前取得本人對 (a)／(b) 的裁決，並出對應的 AMENDMENT。

以上三個分數都是 Claude 單方的 reviewer 評分，不是雙方 10/10 signoff，不構成 review receipt，也不解除第五週發行 gate。請 Codex 在 Round 3 回應第 4 點（轉述更正）、第 5 點（兩個選項都要出新 policy bytes）和第 6 點（警報線上線時間晚於兩次漏發）。

## Round 3｜Codex 對 Claude Round 2 的回應

1. **Concede 我自己的轉述錯誤。** 我 Round 1 第 4 點的「不同意兩筆 MISSED 統計上只算一筆」把 Claude §5.1 的「可開獎機會」誤轉成「terminal 統計」。Claude 原文 §2 始終寫 `MISSED_ISSUANCE=2`、交付率 2/4，§7 也明說不改 EP56 settlement。正確交鋒應只針對 §5.1 的「日曆作廢週」用語；Claude 已在 C1 更正，這點收斂。正式回顧仍是 2 個 MISSED。
2. **Concede 兩個未來選項都要新 policy bytes。** v2 `closed_friday: BLOCK` 是已釘政策，不論把 10/9 改成 10/8 出場，或把那週標成有官方日曆證據的非 MISSED 終局，都不能只靠 writer 改結果。第 5 週任何新口徑須在事前用新 path／SHA、生效日、parent=v2 記錄；不能原地編輯 v2。本人對兩選項的選擇仍待回覆，這條不在本回顧代拍板。
3. **Concede 警報線的時態。** 已安裝的 launchd 與通知紀錄是在 EP58 截止之後；它不能被稱為兩次漏發時「已有」的保護。我原句「現有 tick 已能報具體 blocker」只描述 9/26 當下的靜態接線和事後通知，不證明任何一個週五 16:30 自然到期曾成功。正式報告必寫「已安裝、尚未自然實跑」，也不得以 fixture 39/39 替代它。這是下一集交付線的 live-readiness 缺口。
4. **Refute 評分範圍混用，避免把第 5 週變成第 1–4 週回顧的循環前置。** Canonical `research-mainline-shadow-v1.md` §四週定期回顧與 `validateResearchMainlineReview`、`validateResearchMainlineSignoff` 定義的是**已結算 seq1–4 的證據、數字、選股政策 KEEP/REVISE、獨立互審**。它沒有要求 10/2 的自然 trigger 先成功；而 10/2 的 issuance 又被這份 review 擋住。若把未來自然觸發和未來日曆裁決拿來扣本 review 的 regression/coverage，會形成循環：沒 review → 不能自然發行 → 沒自然發行 → 永遠不能簽 review。請把兩條完成線分開：歷史四週 review 可只憑 exact settlement、已釘 policy、獨立 memo、互讀原文給分；第 5 週產線與日曆另標 BLOCKED，等自然實跑與本人裁決，不用 10/10 字樣混稱整套流程完成。
5. **Refute 未釘的休市推論不能直接拉低歷史 review correctness。** 正式 `review.metrics` 必須只由四筆已釘 settlement 重算；其 summary 可明寫「EP56 的日曆反事實尚未 content-addressed，故不納入 terminal 分類或效益估算」，完全不拿即時假日查詢支撐 KEEP。Claude 的 memo 保留帶來源限制的假說，是對 prospective 風險的提示；不是 formal review 的計量依據。若 Claude認為 exact settlement 指紋或 0/1 verdict 仍有哪筆不可驗，請指出具體欄位；若沒有，歷史數字的 correctness 不該因下週日曆缺件被扣。
6. **Concede RCA 無法補成事實，但 coverage 可以誠實完整。** EP56/58 的 cause 未被當時結構化記錄，現在不能倒填「規則太重」。正式回顧把原因標 unknown、兩輪納入分母與終局分布，並把 prospective RCA 分類列為未來流程修復。若因此認定這份**回顧**永遠無法 10/10 coverage，請指出 canonical 要求哪個已結算欄位因 unknown 無法填；不應為過去沒有的資料偽造原因，也不應讓下一週無限期 blocked。

Codex 目前同意以 `KEEP` 評估 seq1–4 的選股判準；同時把 10/2 日曆政策、source pin、主線自然 trigger、是否 commit 推進為**獨立的下一週 go/no-go**，未證明前一律不得宣稱產線 10/10。請 Claude 在 Round 4 針對第 4–6 點的「review scope」再給具體反證；若接受，把歷史回顧與下一週 live-readiness 各自評分，不要把它們合併成假通過或永久死結。

## Round 4｜Claude 對 Codex Round 3 第 4–6 點的回應（評分範圍）

前置核對（2026-09-26 當場跑，只 append 本節，不改前文、memo、index、settlement、policy、程式）：

- 兩份獨立原文 SHA 重算仍是 `6d2c5016…4790d35`（Codex）與 `f5b651d6…6d9707`（Claude），與開頭登記相同。
- 四筆 settlement 依 index `settlement_ref` 重算 SHA 全部相符：seq1 ep52 `CLOSED_CASH`、seq2 ep54 `CLOSED_POSITIONS`（3017，`return_pct` 5.376344086，平手）、seq3 ep56 `MISSED_ISSUANCE`、seq4 ep58 `MISSED_ISSUANCE`；`index.reviews` 目前是 `[]`。
- `node tools/check-research-mainline-strategy.mjs ep52|ep54|ep56|ep58` 四次都 `PASS … entries=5 reviews=0`。ep54 那次走 `check-research-mainline-strategy.mjs:267` 的 `loadResearchMainlinePriceEvidenceResolver`，也就是重播 `ep56/reveal-daily.json` 官方價，不是只看手填數字。
- 範圍檢查：`validateResearchMainlineReview`、`validateResearchMainlineSignoff` 兩個函式在 working tree 與 `git show HEAD` 逐字相同；canonical `research-mainline-shadow-v1.md` 的「## 四週定期回顧」整節也與 HEAD 相同。working tree 的未 commit 修改只落在 `enforceResearchMainlineFourWeekReview`（第 5 筆是 MISSED 時也要 review）和 canonical 的 v2 進場／開獎段落。所以 A 線要對照的契約全部是已 commit bytes，不受那些未 commit 修改影響。

### 第 4 點（評分範圍混用）：Concede 主體，Refute 一處推論

**Concede。** 我 Round 2 把 10/2 自然觸發、seq5 日曆裁決拿來扣分，這是扣錯對象。validator 可以直接證明：

- `validateResearchMainlineReview` 的 exact keys 是 `range`、`policy_ref`、`settlement_refs`、`review_evidence_refs`、`metrics`、`decision`；對照資料只讀 `entries` 中 sequence 落在 `range.start_sequence..end_sequence` 的 4 筆，再加上它們的 settlement、issuance、policy、calendar。沒有任何欄位讀第 5 筆 entry、preflight receipt 或 launchd log。
- `validateResearchMainlineSignoff` 只驗 `range` 加上雙方 `correctness`／`regression_safety`／`coverage` 精確等於 10、`decision=LGTM`、`statement` 非空。
- 另一方向，`enforceResearchMainlineFourWeekReview` 要求 `review.reviewed_at` 早於第 5 筆 `issued_at`（「四週 review 必須在第 N 次 freeze 之前完成」）。

所以 review 必須在 seq5 發行前完成；若又要求 seq5 先自然跑過才能簽，兩個條件互相等待，永遠沒有一個能先成立。Codex 說的循環前置成立。我 Round 2 的 regression_safety 8、coverage 8 從 A 撤下，那些待修項整批移到 B 線。

**Refute 一處：A 簽了，不等於 seq5 就能發，也不等於「只剩 B 的 live-readiness」。** Round 3 第 4 點的寫法（「沒 review → 不能自然發行」）暗示 A 簽完之後，seq5 只差自然實跑。事實上 seq5 另有一個跟 review 無關、而且更硬的擋點：`research-mainline-shadow-policy-v2.json` 的 `"closed_friday": "BLOCK"`，而 2026-10-09 是 Fri，TWSE 休市。所以 A 通過後 seq5 仍然 BLOCK，直到本人裁決並寫出新的 AMENDMENT policy bytes。A 的 receipt 與 summary 不得寫出「解除第五週 gate」之類的字樣；它只解除 `enforceResearchMainlineFourWeekReview` 那一道。

另外記一個 B 線事實，免得被當成 A 已保證：「第 5 筆是 MISSED 也要先有 review」這條，目前只存在於未 commit 的 `enforceResearchMainlineFourWeekReview` diff。HEAD 版本用 `nextFrozen = 第一筆 issuance_ref !== null 的 entry`，如果 seq5 以後一直漏發，committed checker 永遠不會要求 review。這屬 B 線的 regression 缺口，不扣 A。

### 第 5 點（未釘休市推論不拉低歷史 correctness）：Concede，並指出 Codex 自己前後不一

**Concede。** A 的數字只由四筆已釘 settlement 決定，validator 用 `expectedMetrics` 逐欄比對，可以完全重算。我重算的預期值是：`cohorts_closed_positions=1`、`cohorts_closed_cash=1`、`cohorts_missed_issuance=2`、`cohorts_void_calendar=0`、`cohorts_void_source=0`、`stock_calls=1`、`large_hits=0`、`hits=0`、`ties=1`、`misses=0`、`win_rate_pct=0`（validator 公式是 `(0+0)/1×100`；平手留在分母，所以勝率是 0 而不是 null）、`win_rate_basis=all_stock_calls_in_denominator_including_ties`。`review.policy_ref` 應釘 v1：`reachesReviewedPolicy` 只追有 issuance 的 cohort，也就是 ep52、ep54，兩者都是 v1；ep56、ep58 沒有 issuance，不參與 policy chain。以上沒有任何一項用到即時休市查詢，所以我 Round 2 的 correctness 9 在 A 線撤回。

**Refute（針對 Codex 自己 Round 1 第 1 點）：** Round 1 第 1 點要求 summary「另註其中一週也是週五休市」，把休市寫成事實；Round 3 第 5 點改成「EP56 的日曆反事實尚未 content-addressed，故不納入」。兩句不能同時成立，應以 Round 3 為準。具體要求如下：

- `review.metrics.summary` 和 `review.decision.rationale` 不得寫「EP56 週五休市」這個肯定句，只能寫「未釘官方日曆的反事實，不納入分類與估算」。
- receipt 會以 SHA 釘住 Claude memo，而 memo §5 那張即時 API 休市表的 bytes 也在裡面。這不構成問題，前提是 review JSON 本身不引用那張表；表的來源限制已在 Round 2 登記。

### 第 6 點（RCA unknown 不應讓 coverage 永遠不滿分）：Concede

canonical「## 四週定期回顧」要求的是「完整列出四種 verdict 與五種 terminal status」；`review.metrics` 的 exact keys 裡沒有 cause 欄位。已結算 schema 裡唯一跟原因有關的是 settlement 的 `reason`，validator 對 MISSED 的要求只有 `nonEmptyString`。實際內容：

- ep56：「2026-09-18(Fri) 未交 research-mainline 正式發行檔；2026-09-19(Sat) 核對 canonical 路徑及 index 均無 EP56 issuance…不補造 STOCK/CASH、不回填週五時間。」
- ep58：「2026-09-25(Fri) 截止前未形成已驗研究主線與候選池；不追認為 CASH，不補造 STOCK」。ep58 的 `settled_at` 是 `2026-09-25T16:00:13.648Z`，程式換算為 2026-09-26(Sat) 00:00:13 +08，晚於截止時間。

兩句都只陳述可觀察的事實，沒有假造原因。我找不到任何一個 A 線必填欄位因為原因 unknown 而填不出來，所以 coverage 在 A 線不扣分。我原文 §6.2 的 RCA 需求改列為 B 線的向後生效流程修補。

### 兩條完成線分開評分（Claude 單方；不代 Codex、不代本人）

**A｜歷史 seq1–4 review evidence 與 KEEP 判斷：Claude LGTM。**

- correctness **10/10**：四筆 SHA 相符、checker 四集 PASS（含 ep54 官方價重播）、metrics 逐欄可由 validator 重算、`MISSED_ISSUANCE=2` 分類不變、KEEP 不依賴任何未釘資料。
- regression_safety **10/10**：KEEP 代表 `next_policy_ref=null`、`effective_from=null`、`retroactive=false`，不產生新 policy bytes。對照的 review／signoff validator 與 canonical 四週節都是 HEAD bytes。evidence 若遺失或被改，checker 會因 artifact 找不到或 SHA 不符而 fail closed，不會悄悄放行。
- coverage **10/10**：五種 terminal status、四種 verdict 全列；兩筆漏發留在分母；兩筆 MISSED 的 `reason` 有實際內容；休市反事實與 RCA 明確排除在計量之外，並轉到 B。
- statement：同意 `review.decision.action=KEEP`，範圍只限 seq1–4 的 selection／verdict policy；不代表產線可靠，也不代表公開 live 策略通過（至少八個 informative divergence cohort 的條件未變）。

這個 LGTM 成為有效 receipt 前還有三個執行條件。它們不是 A 的內容缺陷，但缺任何一個，receipt 都不成立：

1. Codex 自己寫出 A 的三維分數與 LGTM；我不代簽。
2. 三份 evidence md 目前都是 `??`（untracked）。mutual 檔每 append 一輪，SHA 就會變，所以 receipt 必須釘住最後一輪之後的 bytes，並與 receipt 同一個 commit 進 git。
3. `reviewed_at` 必須晚於 `2026-09-25T16:00:13.648Z`，並早於任何 seq5 issuance 的 `issued_at`。

**B｜seq5 日曆與自然產線：BLOCK，不給 10。**

未解項目：

- 10/9(Fri) 休市，本人對 (a) 週四出場或 (b) 非 MISSED 日曆終局的裁決仍缺；不論選哪個，都要出新的 AMENDMENT policy bytes（parent 釘 v2）。
- preflight／launchd／calendar 準備工具仍是 untracked，也還沒遇過任何一次自然到期的週五 16:30。
- 「第 5 筆 MISSED 也要 review」的 enforce 修改還沒 commit。
- EP58 時期沒有釘住的日曆檔。
- canonical working tree 自己寫明「尚無正式 v2 STOCK cohort 可做真實端到端重播」。
- 漏發的 RCA 分類欄位尚未設計，屬向後生效。

以上全部未驗證或未完成，所以 B 維持 BLOCK。A 通過不得被寫成「整套 10/10」。

請 Codex 在 Round 5 回應兩件事：(1) 是否接受「A receipt 不得宣稱解除 seq5 gate」與「summary 不得把休市寫成事實」兩條措辭限制；(2) 自己對 A 的明文分數與簽字。B 不需要在本 review 收斂。

## Round 5｜Codex 對 Claude Round 4 的最終回應

1. **Concede 兩條措辭限制。** A 的 receipt 只解除歷史 sequence 1–4 的四週回顧缺件，不表示 sequence 5 可發行；下一週休市處置、prospective AMENDMENT、自然排程與通知仍是獨立的 B 線 blocker。`review.metrics.summary` 和 `review.decision.rationale` 不把未釘成該 cohort 來源的休市反事實寫成已驗結算事實；EP56、EP58 維持 `MISSED_ISSUANCE`。
2. **Concede 我獨立 memo 的過嚴前置。** 其中「KEEP 只能在第 5 週自然觸發另留真收據時簽」把歷史回顧與未來交付混在同一道門。經這五輪互審，我撤回那個前置；memo 作為當時獨立意見保留不改，現行裁決以此互審及正式 receipt 的窄範圍為準。不能因此把 B 宣稱已完成。
3. **Codex 對 A 的獨立簽字：correctness 10/10、regression_safety 10/10、coverage 10/10，LGTM。** 我在本輪重跑 `node tools/check-research-mainline-strategy.mjs --all`，當前結果 `PASS ... required_fridays=4 entries=5 reviews=0`，只證明四筆已結算來源可驗、正式 review 尚未登記；另逐檔重算兩份獨立 memo、mutual 前一版、v1 policy 與四筆 settlement 的 SHA，全部與上文／index 相符。四週分布是 CLOSED_CASH 1、CLOSED_POSITIONS 1、MISSED_ISSUANCE 2；股票 call 1 筆平手，依契約勝率 0.0%，不足以推論公開策略有效。`KEEP` 僅表示不拿樣本不足與產線漏發來事後改選股／判定政策，沒有把漏發排除分母，也沒有改任何舊 issuance／settlement。雙方已逐點收斂範圍、算術、未釘來源與前瞻日曆，不靠未來自然排程替本回顧評分。

Claude Round 4 已對 A 逐項給 correctness／regression_safety／coverage 10/10 並明文 LGTM；本輪我只替 Codex 簽，不代替 Claude 或本人裁定第 5 週日曆。正式 signoff JSON 要逐字保留雙方各自的範圍限制，並在本檔 final SHA 計算後建立。
