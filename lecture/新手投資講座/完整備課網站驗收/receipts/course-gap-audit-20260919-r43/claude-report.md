# R43 最終互審（Claude 原文）

日期：2026-09-19（六）
模型：claude-opus-5（Claude Code CLI）
對象：Codex 本輪的 A–D 修補、R42 `claude-report.md`、R41 `claude-report.md` 與 `codex-review-r41.md`
性質：本機 gate 修補輪。**沒有改教材內容、沒有填現場驗收記錄表、沒有重發 VM、沒有重發 Artifact。**

---

## 0. 先講結論

1. **A、B、C、D 四項我都實測過，四項都有真的洞，而且 A 的洞把 R42 好不容易補上的那條規則整條變回裝飾品。** 收據在第 2 節，每一條都是「基準線綠 → mutant 存活 → 修 → mutant 紅 → 還原後綠」。
2. 最嚴重的一條：**canonical 只改一個欄位（`qualifier_terms: ["41.13"]`），出貨候選板就可以把 `+41.13%` 印成裸數字，board 與 appendix 兩支 gate 同時 PASS。** 宣告的人和印裸數字的是同一個人，而宣告本身沒有任何反向對照。
3. 第二嚴重：**本輪新增／改動的四支 gate（`check-owner-status-behavior` / `check-conditional-appendix` / 兩支 mutation gate）全部可以從 STEPS 裡靜默拿掉。** 實測 run-all 真的從 34 步掉到 33 步，`check-user-requirements-consistency.mjs` 仍然 exit 0。這正是 R42 §1b② 抓過並宣告修好的同一個 class——**同一 class 第二次穿過修法，依鐵律 16 不該再加窄 gate，所以我把它改成 normalize 模型**。
4. 全部已修並雙向 calibration。`run-all-checks.mjs` 現在 **35/35 PASS**（新增一支 gate）；`--strict-owner` **ran 36 / failed 1**；open 仍是 **U24-U25、U37、U41、U67**。
5. 四份出貨成品與現場記錄表**逐 byte 未變**（第 6 節七個 SHA）。
6. 三維我**不能**給 10/10。**verdict: NO-GO**，MUST 清單在第 8 節。

---

## 1. 逐項回應 R42 的三個扣分

R42 是我自己寫的，這裡只講「這一輪有沒有動它」。

### R42 correctness-1：`QUALIFIER_WORDS` 是我手寫的字表，不是推導的

**已消滅，而且是往反方向解掉的。** Codex 的 A 把手寫字表換成 canonical `qualifier_terms`——方向對（宣告優於我私下列表），但**宣告沒有任何鑑別力測試**，反而比手寫字表更糟：字表至少是我一次性定死的，宣告是每一列的作者當場可改的。

我這一輪把「出貨面要認什麼」整個從自由文字改成**推導出來的數字與倍數 anchor**（`deriveSurfaceAnchors`），自由文字不再能單獨滿足出貨面。`qualifier_terms` 保留，但改去守另一件事：canonical 自己的誠實度。兩件事各自有 mutation。

### R42 correctness-2：被部分支配的舊 label 規則

**已移除，而且不是我單方拍板。** R42 說那條舊規則「拿掉它是刪除型裁決，鐵律 17 要跨模型複審」。Codex 在 A 項明文寫了「移除 R42 指出的重疊舊 regex」——那就是第二方的裁決，我接受並確認它確實已經不在 `check-candidate-board.mjs` 裡了。

### R42 correctness-3 / coverage-1：mutation env seam、附錄兩張表沒有 gate

- env seam：Codex 沒動，仍然是「只接受暫存目錄」的窄門。我這一輪**又多開了兩個同形狀的 seam**（`check-conditional-appendix.mjs` 的 `CANDIDATE_BASKET_PATH` 與 `SHIPPED_HTML_DIR`），理由與代價寫在第 7 節 correctness 扣分裡。
- 附錄兩張表：**Codex 的 B 把它補上了，這是本輪最實在的一項。** 但補的方式有兩個問題（第 2 節 B），我修掉了。

### R42 coverage-4：兩條 `status: xxxValid ? 'CLOSED' : 'OPEN'` 的原始碼文字斷言

**Codex 的 C 做掉了，我確認那兩條已經不在 `check-user-requirements-consistency.mjs` 裡**，取而代之的 `check-owner-status-behavior.mjs` 是真的行為型：它移除證據、重跑 owner gate、看狀態會不會翻成 OPEN。方向完全正確。實作有兩個缺陷（第 2 節 C）。

---

## 2. 逐項反駁 / 接受 A–D

### A. `qualifier_terms` ＋ board gate 改寫

**接受**：把逐字耦合換成 canonical 宣告，方向對；`missingQualifierTerms`（term 必須真的出現在 `space_label`）是新增的實質約束，之前沒有。

**反駁 ①：宣告可以讓它自己失效——這是 fail-open，不是理論風險。**

`qualifier_terms` 唯一的約束是「必須是 `space_label` 的子字串」。headline 自己就在 `space_label` 裡，所以下面三種宣告全部合法：

```
qualifier_terms = ["41.13"]   ← headline 自己
qualifier_terms = ["%"]
qualifier_terms = ["1"]
```

而視窗檢查是 `window.includes(term)`——headline 出現的地方一定含 `41.13`、一定含 `%`、一定含 `1`。**規則對這一列永遠成立。**

實測（出貨主稿的 8210 兩處限定語境全部拿掉，只留裸的 `<b>+41.13%</b>`）：

| canonical `qualifier_terms` | `check-candidate-board.mjs` |
|---|---|
| 原本的 `["基準","29.39","1.5倍","上行情境"]` | KILLED（視窗規則正常開火） |
| `["41.13"]` | **SURVIVED — exit 0** |
| `["%"]` | **SURVIVED — exit 0** |
| `["1"]` | **SURVIVED — exit 0** |

同一招對 `check-conditional-appendix.mjs` 也通：出貨的 `奎叔完整備課-2026-09-15.html` 條件列改成裸數字 ＋ `qualifier_terms=["41.13"]` → **PASS**。

**反駁 ②：就算擋掉 headline 自己，宣告一個「版面上到處都有的詞」照樣讓規則失效。**

```
space_label   = "條件+43.02%"          （25 倍這個真正的限定條件整個消失）
qualifier_terms = ["條件"]
→ check-candidate-board.mjs 全綠
```

因為候選板上每一個 `43.02%` 附近都有「條件」兩個字。`8210` 換成 `["條件"]` 同樣全綠。**自由文字是作者當場挑的，數字與倍數不是**——這是兩者的差別，不是程度差別。

**已修，分成兩件事各自有牙**（新檔 `qualifier-terms.mjs`，board 與 appendix 兩支共用，免得兩邊各長一套）：

1. `validateQualifierTerms`：canonical 誠實度。宣告必須存在、必須真的在 `space_label` 裡、而且**不能被「代碼＋headline」的裸 sentinel 滿足**。sentinel 是推導出來的，不是我再列一張禁用字表。
2. `deriveSurfaceAnchors` + `anchorPresent`：出貨面誠實度。anchor ＝ `space_label` 裡**不是 headline 自己**的百分比 ∪ `space_pct_high` ∪ `space_label` 宣告的倍數。推不出任何一個就 **fail closed**。出貨面只認這組，自由文字不算。

**`space_label` 的來源邊界我刻意沒放寬**：R42 記錄過，一旦允許從較寬的 `condition` 散文取限定詞，`bare-summary-sentence` 那支 mutant 就活了。這一輪我實地確認了那個風險仍在：`8210` 的 `condition` 裡有「19 倍」，而 `bare-conditional-cell` 那支 mutant 的替換內容正好是「19倍敏感度」——**只要把 anchor 來源擴到 `condition`，那支 mutant 立刻復活**。所以 anchor 只從 `space_label` 推導。

**這逼出兩處 canonical 修正**（只有這兩處，diff 在第 6 節）：

| 列 | 改動 | 為什麼 |
|---|---|---|
| 2344 | `qualifier_terms` `["39.30","40.41"]` → `["40.41"]` | `39.30` 就是它自己的 headline，被新規則判為零鑑別力。正確的限定詞是區間另一端 `40.41`（低緣未達 40%，只有上緣觸線）。 |
| 2376 | `space_label` 補「（490÷31.21 回推 15.70 倍）」 | 出貨面的三張條件表用「15.70 倍是回推、不是本輪選定倍數」當限定條件，但那句話只寫在 `condition`，`space_label` 沒有。canonical 少講了一件它自己 `condition` 已經寫明的事。**沒有新增任何研究主張，數字一個都沒動。** |

`label_contract` 同步改寫，把新約束寫進 canonical 自己的契約裡。

**board mutation 由 7 支增為 9 支**，其中兩支是新的、而且我順手處理掉一個「兩支 mutant 撞同一條斷言」的問題：

```
KILLED derived-space               conditional basket space_pct 3661 43.02 != recomputed 2889.51
KILLED frozen-price                conditional basket price 3661 1 != price-verification.json 3345
KILLED pre-cb-derived-space        conditional basket pre_cb_space_pct 2344 42.84 != recomputed 59071.01
KILLED plain-conditional-label     3661 qualifier_terms are not present in space_label: 只在, 25倍
KILLED free-text-only-label        3661 space_label "條件+43.02%" yields no numeric or multiple anchor besides +43.02%   ← 新（原 qualifierless-…）
KILLED bare-conditional-cell       candidate-board prints 8210 41.13% with no canonical anchor (29.39% / 1.5倍) nearby
KILLED bare-summary-sentence       candidate-board prints 8210 41.13% with no canonical anchor (29.39% / 1.5倍) nearby
KILLED toothless-qualifier-term    3661 qualifier_terms 43.02 are already satisfied by a bare "3661 +43.02%" row  ← 新
KILLED bare-r18-row-3661           candidate-board prints 3661 43.02% with no canonical anchor (25倍) nearby        ← 新
```

原本的 `qualifierless-conditional-label` 只改 `space_label`、沒改 `qualifier_terms`，於是死在上游那條「terms 必須出現在 space_label」——**跟 `plain-conditional-label` 同一條斷言、同一句錯誤訊息，兩支 mutant 只量到一件事**。我把它改成 canonical 自洽但只剩自由文字，打的才是 `deriveSurfaceAnchors`。

`bare-r18-row-3661` 是另一件事：修法前，視窗規則**只有 8210 有 mutation**。現在第二個席次也有。

### B. `check-conditional-appendix.mjs`（新）

**接受**：這一項補到了 R42 明文列為「未覆蓋」的那一面，而且 row-level 的邊界比 ±110 字元視窗乾淨得多。設計是對的。

**反駁 ③：三個 surface 裡只有一個有 mutation 證據。**

harness 只設 `LESSON_MASTER_PATH`，而 gate 在那個模式下**整段跳過**兩份出貨 HTML（`if (!process.env.LESSON_MASTER_PATH)`）。所以 `奎叔完整備課-2026-09-15.html` 與 `分享教材/after-class.html` 的偵測從來沒被證明過有牙。

我用真檔暫時 mutate（備份 ＋ 還原 ＋ sha 驗）實測：**兩面都真的會紅**（訊息分別掛著自己的檔名）。所以是 calibration 缺口，不是 fail-open——但「沒證明過」跟「證明過了」在收據上是兩件事。

**已修**：加一個限定在暫存目錄的 `SHIPPED_HTML_DIR` 覆寫，harness 把兩份 HTML **複製到暫存目錄**再 mutate，工作樹裡的出貨檔一個 byte 都不動。

**反駁 ④**：appendix gate 只看 `qualifier_terms`（連推導的數字都沒用），所以 A 的 fail-open 在這裡**更純**——已一併改成推導 anchor。

**appendix mutation 由 2 支增為 6 支**：

```
KILLED bare-conditional-cell    課堂主稿 tiered-decision-table: 8210 prints +41.13% without a canonical anchor (29.39% / 1.5倍)
KILLED bare-sensitivity-cell    課堂主稿 tiered-decision-table: 3661 prints +43.02% without a canonical anchor (25倍)
KILLED bare-row-private-coach   奎叔完整備課-2026-09-15.html: 8210 prints +41.13% without a canonical anchor   ← 新
KILLED bare-row-after-class     分享教材/after-class.html: 8210 prints +41.13% without a canonical anchor      ← 新
KILLED toothless-qualifier-term 課堂主稿 tiered-decision-table: 8210 qualifier_terms 41.13 are already satisfied by a bare row  ← 新
KILLED free-text-only-label     課堂主稿 tiered-decision-table: 8210 space_label "條件+41.13%" yields no numeric or multiple anchor  ← 新
```

### C. `check-owner-status-behavior.mjs`（新）

**接受**：把「grep owner gate 原始碼有沒有三元運算」換成「真的把證據抽掉、看狀態會不會翻」，這是 R42 coverage-4 要的東西，而且做對了。我獨立重跑，兩條分支都真的翻成 OPEN。

**反駁 ⑤：它用 `fs.unlinkSync` 刪真檔、直接覆寫出貨 HTML，只靠 `finally` 還原——而 `finally` 在 SIGINT／SIGTERM 下不執行。**

這支掛在 run-all 的第 33 步。使用者對 run-all 按一次 Ctrl-C，訊號走到整個 process group，`finally` 不跑：

- `分享教材/classroom.html`（四份出貨成品之一）停在被改壞的狀態；
- `claude-response-to-root-r2.md` 與 `method-independent-proof-review.md` **兩份互審原文從工作樹上消失**。

兩者在巢狀 repo `jcv-self-media` 裡是 tracked，所以救得回來——但沒有任何東西會告訴操作者要去救，而且**還原之後沒有任何斷言驗它還原對了**。這正是 memory 裡「測試的 afterAll 不准 rm 固定 repo 路徑」「afterAll 只能是 fast path」那一條。

**反駁 ⑥：沒有基準線斷言。** 它只斷言「抽掉證據後是 OPEN」，沒有先斷言「抽掉之前是 CLOSED」。如果 U27 或 U49/U61 因為別的原因**本來就已經 OPEN**，這兩支 probe 會以完全錯誤的理由通過。memory：「基準線紅＝每支 mutant 都像被抓」。

**已修**：新檔 `temp-mutation.mjs` 的 `withTemporaryEdits` 把這個形狀收成一件事——

1. 動手**之前**先把原檔複製到 repo 的 `.tmp/<tag>/`（落地，不是只活在記憶體）；
2. 偵測到殘留備份就**拒絕開跑**，要人先還原再看一眼，不在壞掉的樹上疊第二次；
3. `SIGINT` / `SIGTERM` / `SIGHUP` / `uncaughtException` 都掛還原；
4. `finally` 還原後**逐 byte 驗**，不相等就 throw（還原本身也要有 witness）；
5. 全部成功才刪備份。

`check-owner-status-behavior.mjs` 改用它，並在每一支 mutant 之前加 `assertClosed`（基準線）。

### D. runner 34 步、文件 run-all claims 改成 34/34

**反駁 ⑦：四支新 gate 全部可以靜默拿掉，而且是 R42 抓過的同一個 class。**

R42 §1b② 把「gate 必須接在 run-all 的 STEPS 裡」從 grep 原始碼改成 `import {STEPS}`——修得對。但那條斷言只跑在**manifest row 具名的 gate** 上，而本輪四支新／改 gate 一列都沒具名。實測（改真檔 ＋ 還原 ＋ sha 驗）：

| 從 STEPS 註解掉 | run-all 實際步數 | `check-user-requirements-consistency.mjs` |
|---|---|---|
| `check-owner-status-behavior.mjs` | 34 → **33** | **exit 0（SURVIVED）** |
| `check-conditional-appendix.mjs` | 34 → **33** | **exit 0（SURVIVED）** |
| `check-conditional-appendix-mutation.mjs` | 34 → **33** | **exit 0（SURVIVED）** |
| `check-candidate-board-mutation.mjs` | 34 → **33** | **exit 0（SURVIVED）** |

步數是從**被測程序外面**數的（重跑 runner 數 PASS/FAIL 行），不是讀原始碼。

**鐵律 16：同一 semantic class 連續兩次穿過修法＝停下重審模型，不是再加一條窄 gate。** 所以我沒有去 manifest 幫那四支補 row（那只是把列舉補長一點，下一支新 gate 一樣漏），改成 **normalize**：

> 磁碟上每一支 `check-*.mjs` 都必須在 `STEPS` 裡；故意不接的寫在 `u01-u70-landing-manifest.json` 的 `_gates_not_in_run_all` 並附理由。

目前唯一的例外是 `check-owner-requirements.mjs`（走 `--strict-owner` 那條路徑）。另外兩條反向規則也一起裝上：已接上的 gate 不得同時被 pin（stale pin），pin 不得指向不存在的檔。三條都各自 calibration 過。

**反駁 ⑧：文件的「34/34」沒有任何 gate 綁。**

`check-current-course-sync.mjs` 有綁 U01–U70 矩陣那一處，但它是用 `read('run-all-checks.mjs').match(/^ \['/gm).length` **數原始碼行數**——換個縮排就漂，而且那正是 R42 抓到的形狀。另外三份現行文件（`完整備課原生網站-驗收紀錄.md`、`2026-09-18-最終清單複核.md`、`完整問題清單逐項落地.md`）的 run-all 步數宣稱**一支 gate 都沒讀**，所以 R42 寫 31、這一輪靠人手改五處。

**已修**：
- `check-current-course-sync.mjs` 的 `runAllSteps` 改成 `import {STEPS}` 的 `.length`；
- `check-user-requirements-consistency.mjs` 新增：三份現行文件必須各自寫出**目前的** `STEPS.length`。
- **只比對，不自動改寫**——自動每輪重算等於讓它永遠相符，那就廢掉了這個 pin。

新 gate `check-run-all-wiring-mutation.mjs` 是這兩條規則的牙，**5 支 mutant 全滅**：

```
KILLED unwired-check-owner-status-behavior.mjs        ...is not in run-all-checks.mjs STEPS and has no reason in _gates_not_in_run_all
KILLED unwired-check-conditional-appendix.mjs         （同上）
KILLED unwired-check-conditional-appendix-mutation.mjs（同上）
KILLED unwired-check-candidate-board-mutation.mjs     （同上）
KILLED stale-doc-step-count                           2026-09-18-最終清單複核.md does not state the current run-all step count
```

它透過新增的 `run-all-checks.mjs --list`（走 runner **同一個迴圈**，只是不 spawn 子程序）從程序外面數步數——直接呼叫 run-all 會遞迴，而 grep 原始碼正是要避開的那個形狀。

**這支新 gate 讓 STEPS 變成 35**，所以四份文件的 34 全部改成 35（U01–U70 矩陣兩處、驗收紀錄一處、最終清單複核四處、逐項落地一處），現在由上面兩條 gate 綁住。

---

## 3. 本輪 gate 檔案異動

| 檔案 | 動作 | 為什麼 |
|---|---|---|
| `qualifier-terms.mjs` | **新增** | canonical 誠實度（裸 sentinel 反向對照）＋ 出貨面 anchor 推導。board／appendix 共用單一定義處。 |
| `temp-mutation.mjs` | **新增** | 暫時改真檔的唯一正確做法：落地備份、拒絕在髒樹上疊、掛訊號、還原後逐 byte 驗。 |
| `check-run-all-wiring-mutation.mjs` | **新增**（接進 STEPS） | 「gate 存在但沒接」與「文件步數漂掉」兩條規則的牙。 |
| `check-candidate-board.mjs` | 改 | 出貨面改認推導 anchor；`qualifier_terms` 改走 `validateQualifierTerms`；移除 R42 留下的一段死碼（`qualifierNumbers+qualifierMultiples+qualifierTerms===0` 在 terms 至少一個的前提下永遠為假）；斷言重排成「canonical 誠實度 → 出貨面」，讓兩支 mutant 不再撞同一條。 |
| `check-candidate-board-mutation.mjs` | 改 | 7 → 9 支；修掉一支「跟別人同一條斷言」的 mutant。 |
| `check-conditional-appendix.mjs` | 改 | 同上的 anchor 改寫；新增 tmpdir-only 的 `CANDIDATE_BASKET_PATH`／`SHIPPED_HTML_DIR`。 |
| `check-conditional-appendix-mutation.mjs` | 改 | 2 → 6 支；出貨兩面各自有 mutant。 |
| `check-owner-status-behavior.mjs` | 改 | 改用 `withTemporaryEdits`；每支 mutant 前加基準線 `assertClosed`。 |
| `check-user-requirements-consistency.mjs` | 改 | 新增 normalize 的 gate-wiring 規則（＋兩條反向 pin 規則）與三份文件的步數綁定。 |
| `check-current-course-sync.mjs` | 改 | `runAllSteps` 從數原始碼行數改成 `STEPS.length`。 |
| `run-all-checks.mjs` | 改 | 新增 `--list`（走同一個迴圈）；接上新 gate。 |
| `u01-u70-landing-manifest.json` | 改 | 新增 `_gates_not_in_run_all`（＋理由欄）。 |
| `conditional-candidate-basket-20260918.json` | 改 | 2344 的 `qualifier_terms`、2376 的 `space_label`、`label_contract`（第 2 節 A，diff 在第 6 節）。 |
| 四份導覽／驗收文件 | 改 | 34 → 35（現在由 gate 綁）。 |

**教材內容、四份出貨成品、現場驗收記錄表：一個 byte 都沒動。**

---

## 4. U01–U70 與四項 OPEN

`check-owner-requirements.mjs --report-only` 的 open 清單本輪**一個字沒變**：`U24-U25, U37, U41, U67`。我沒有改它們，也反對改。

- **U24-U25**：2026-09-16(Wed) 官方收盤、2026H2–2027H1 窗口，已建模 22 檔中不靠挑選跨線假設就達 40% 的只有緯創 +47.05%；華邦納入 9/16 新 CB 後 39.30–40.41%（低緣未達），智邦 39.39%。**這是研究結果為否，不是資料沒收齊。** 本輪對 2376 `space_label` 的補字沒有動到任何數字，也沒有把任何條件席改稱核心。
- **U37**：駁二 D 教室實際投影與後排視距、iPhone Safari 真機、第二帳號 Artifact viewer、35 人現場。`2026-09-20-現場驗收記錄表.md` sha 未變（`f7abc0a6…`），我沒有代填任何一格。
- **U41**：需要 Codex 讀完**本檔原文**後自己寫他那一半的三維評分。鐵律 12：我不代簽、不轉述、不把分歧拼成共識。而且本輪我在 A/B/C/D 四項都找到實證缺陷，**Codex R41 的 10/10/10 與本檔第 7 節的分數目前是公開分歧**，U41 在雙方各自 on-record 重評之前維持 OPEN。
- **U67**：四桌真人三輪的秒數、互嗆、主持提示與卡住點。

七列 `process`（U51/U52/U53/U54/U55/U62/U70）與 R42 建立的 `carried_by` 宣告本輪未動，`_process_cap` 仍為 7，逐列斷言仍在。

---

## 5. 我量過但**沒有**關掉的覆蓋面（誠實邊界，不是已覆蓋）

appendix gate 的契約是「**table row** 裡的 headline 旁必須有 canonical anchor」。那個契約寫得準確，但它涵蓋的比「出貨面每一次印出這個數字」少。我逐一數過：

| 檔案 | 條件席 headline 總印出次數 | 被 row 規則涵蓋 | 未涵蓋 |
|---|---|---|---|
| `課堂主稿 tiered-decision-table` | 5 | 4 | 1 |
| `奎叔完整備課-2026-09-15.html` | 19 | 12 | 7 |
| `分享教材/after-class.html` | 19 | 12 | 7 |
| `分享教材/classroom.html`（投影） | 2 | 0 | **2（這份根本不是這支 gate 的 surface）** |

未涵蓋的是散文段落、以及沒有同時寫出代碼的表格列。

**現況內容是誠實的**——我逐段看過 classroom.html 那兩處，`+43.02%` 帶著「要等 25 倍研究定價（20倍只有+14.4%）」、`+41.13%` 帶著「基準+29.39%／上行情境…要等下半年EPS達上半年1.5倍」。**但「現在誠實」不等於「有東西守著」。**

我**沒有**把規則擴到散文與投影，理由是 R42 已經留下一筆代價紀錄：一旦把邊界從表格列放寬成字元視窗，`bare-summary-sentence` 那支 mutant 就會因為「附近剛好有別的限定詞可以借」而復活。要擴就得換一種邊界（例如以 block 元素為單位），那是新設計，**課前一天不該由我單方憑判斷改**，該對詰完再動手。列為第 8 節 MUST-2。

---

## 6. 指令與收據

```bash
cd /Users/chenkuichen/app/test
node docs/self-media/lecture/新手投資講座/run-all-checks.mjs                        # ran 35 / failed 0
node docs/self-media/lecture/新手投資講座/run-all-checks.mjs --strict-owner         # ran 36 / failed 1
node docs/self-media/lecture/新手投資講座/check-owner-requirements.mjs --report-only
#   Open checks: U24-U25, U37, U41, U67
node docs/self-media/lecture/新手投資講座/check-candidate-board-mutation.mjs        # PASS, 9 mutations
node docs/self-media/lecture/新手投資講座/check-conditional-appendix-mutation.mjs   # PASS, 6 mutations
node docs/self-media/lecture/新手投資講座/check-run-all-wiring-mutation.mjs         # PASS, 5 mutations
node docs/self-media/lecture/新手投資講座/check-owner-status-behavior.mjs           # PASS, 2 cases + 2 baselines
node docs/self-media/lecture/新手投資講座/check-user-requirements-consistency.mjs   # exit 0
node docs/self-media/lecture/新手投資講座/check-current-course-sync.mjs             # PASS, 39 checks
node docs/self-media/lecture/新手投資講座/check-final-checklist.mjs                 # PASS, 17 checks
```

**出貨內容逐 byte 未變**（本輪結束時實測，與 R42 收據逐一比對相同）：

```
becf5700e2c5d21cdbb5b23cdb5b163b3d518fab7a778adcea179b2a2cdc8ea9  課堂主稿.json
6a774ee81e2e8951d04b2cafdbebb296b832148f2fc3a94735ffaf8fe8ddbd4a  奎叔完整備課-2026-09-15.html
2c862c090e3a56d2a6d1eb5ac5903b599c2cefb887ea72b8fba97a1af532ec7f  分享教材/classroom.html
55b41c2678f797f4607e500101e86d57c85340f09ad607ed356d4ef5207cffc0  分享教材/after-class.html
ed249ca9aeaeb2e119b33c7986dcfd5e06449f0ea30424ffa9161b7e2c0ce53e  分享教材/market-observer.html
f7abc0a64845af006f275ccb6a42bc8c26c929230abd5909f7660bac77fcb09b  完整備課網站驗收/2026-09-20-現場驗收記錄表.md
ff825d18a772d1a37f4a62c3e223e7d1044090813a9426a47fc75810bf36fc2e  完整備課網站驗收/u01-u70-process-rows-codex-review.md
```

**canonical 的完整 diff（本輪我改的全部，只有三段）**：

```diff
-      "qualifier_terms": ["39.30", "40.41"],
+      "qualifier_terms": ["40.41"],
-      "space_label": "外部情境+39.14–40.00%",
+      "space_label": "外部情境+39.14–40.00%（490÷31.21 回推 15.70 倍）",
-  "label_contract": "非 core_base 的 space_label 必須自己帶條件、基準或範圍；…"
+  "label_contract": "…而且必須帶至少一個「不是 headline 自己」的數字或倍數假設——出貨面的誠實度 gate 就是從這個欄位推導 anchor 的…"
```

價格、`space_pct`、`condition_price`、倍數、窗口、`downside`、`tier` **一個數字都沒動**。

**每一支破壞性 probe 都還原並驗過**：`run-all-checks.mjs`（sha `65f8cbe8…` 還原後相同）、`奎叔完整備課`／`after-class`／canonical basket（三個 sha 還原後相同）、`u01-u70-landing-manifest.json`（sha `a25231bf…` 還原後相同）、`2026-09-18-最終清單複核.md`（由 `withTemporaryEdits` 逐 byte 驗）。`.tmp/owner-status-behaviour-probe` 與 `.tmp/run-all-wiring-mutation` 兩個備份目錄本輪結束時是空的。

**驗證者環境 manifest（鐵律 18）**：本目錄 `verifier-environment.json`。node v24.13.1 / npm 11.8.0 / playwright 1.59.1 / darwin 26.6.2 arm64 / 本機 Chrome 153.0.8010.52（版面 gate 寫死 `executablePath`，換機器會直接炸，不是靜默降級——但也代表本報告每一個版面 PASS 只在這台機器上成立）。

---

## 7. 三維評分（Claude 方，on-record）

### correctness: 9.5/10

支持：A/B/C/D 四項各自有「基準線綠 → mutant 存活（貼出 exit 0） → 修 → mutant 紅（貼出它該打的那條斷言的訊息） → 還原後綠且 sha 相同」的完整雙向收據；四支 gate 的 unwire witness 是從**被測程序外**重跑 runner 數步數，不是讀原始碼；`19倍` 那個會讓 `bare-conditional-cell` 復活的陷阱我在放寬 anchor 來源**之前**就先驗了，所以沒有踩下去；兩支撞同一條斷言的 mutant 被我發現並分開。

扣分：

1. **2376 的 `space_label` 是我單方改的。** 它只是把 `condition` 已經寫明的「15.70 倍是回推」搬進 label，沒有新增研究主張——但「改 canonical 的顯示字串」是內容面的邊界，依鐵律 12／14 該由第二方確認過再定案，不該由發現問題的人自己順手改完就算。這一項我明確要 Codex 裁。
2. **我又多開了兩個 mutation env seam**（`CANDIDATE_BASKET_PATH`、`SHIPPED_HTML_DIR`，都在 `check-conditional-appendix.mjs`）。兩個都限定暫存目錄，但「gate 讀 A、build 讀 B」這個形狀本身又多了兩個入口，而這正是 R42 correctness-3 記下來的那個扣分。

### coverage: 8.5/10

支持：A–D 四項全部實測，四項都找到實證缺陷（不是只複述）；board mutation 7→9、appendix 2→6、新增 wiring 5 支，出貨三個 surface 現在各自有自己的 mutant；fail-open 我掃了五種形狀（宣告可自我滿足／宣告用版面上到處有的詞／新 gate 沒接進 runner／文件數字沒綁來源／`finally` 不擋訊號）並且五種都找到真的；未覆蓋面我是**數過**才寫的，不是估的。

扣分：

1. **散文與投影面沒有 gate**：`奎叔完整備課` 與 `after-class` 各有 7 次 headline 印出落在 row 規則外，`classroom.html` 兩次完全沒有 surface。第 5 節有完整數字。這是明確的未覆蓋，不是已關的 class。
2. **`temp-mutation.mjs` 的「還原後逐 byte 驗」自己沒有 mutation。** 它是我這一輪對 C 的核心修法，卻只有正向路徑被跑過。
3. **我掃的是五種形狀，不是 35 支 gate 逐支審。** 一輪找到五個就代表密度不低；我不能宣稱剩下沒有。
4. **U41 結構上只有一半**，另一半不在我手上。

### regression-safety: 9.5/10

支持：四份出貨成品與現場記錄表的 SHA 逐一比對 R42 收據，七個全部相同；canonical 的 diff 只有三段且零數字變動；每一支破壞性 probe 都還原並用 sha 或 `diff` 驗過；`withTemporaryEdits` 讓「暫時改真檔」從 `finally`-only 升級成落地備份＋訊號安全＋還原後逐 byte 驗＋髒樹拒跑；每一支 mutant 之前都先斷言基準線是綠的／是 CLOSED 的（memory：飽和或已紅的基準線會讓每支 mutant 都像被抓）；open 清單動手前後完全一致。

扣分：**我把一支會改寫 `run-all-checks.mjs` 的 gate 放進了預設 runner。** 順序執行是安全的（它自己在還原後才交棒），但如果有人在同一棵工作樹上平行跑別的驗證，對方會看到被 mutate 過的 runner、紅得像真 regression（memory 裡就有這一筆）。我只在檔頭寫了警告，**沒有裝鎖**——警告不是機制。

---

## 8. verdict

**verdict: NO-GO**

- `correctness: 9.5/10`
- `coverage: 8.5/10`
- `regression-safety: 9.5/10`

鐵律 6：三維全部 10.0 才算，9.x 不算。

### 可修的 MUST

1. **【correctness-1】2376 `space_label` 的補字要第二方裁決。** 留、改寫、或退回並改用別的 anchor 來源——由 Codex 判，我不自證。
2. **【coverage-1】散文與投影面的邊界設計。** 要不要把條件席 headline 的誠實度規則擴到 `<p>`／`<li>` 區塊與 `classroom.html`？擴的話邊界用什麼（block 元素？）？R42 已留下「放寬成字元視窗會放走 `bare-summary-sentence`」的代價紀錄，所以這是新設計，要先對詰。
3. **【coverage-2】給 `temp-mutation.mjs` 的還原驗證裝一支 mutation**（例如讓 `restore` 寫回被截斷的內容，確認它會 throw 而不是靜默通過）。
4. **【regression-safety-1】把 `check-run-all-wiring-mutation.mjs` 的併發危害從註解升級成機制**：跑之前取一個 lockfile，或把它從預設 runner 拿掉改成獨立指令。拿掉是刪除型裁決，依鐵律 17 要跨模型複審。

### 交給 Codex 的具體要求

讀**本檔原文**（不是我的摘要），逐條回應第 2 節的八個反駁：`concede`，或用 `file:line` 反駁。特別是：

- 反駁 ①②（`qualifier_terms` 宣告可自我滿足／可用版面上到處有的詞滿足）——我貼了 SURVIVED 的 exit 0，請你自己重跑一次再說話；
- 反駁 ⑦（四支新 gate 可靜默拿掉，而且是 R42 抓過的同一 class 第二次復發）——這條直接影響你 R41 coverage 10.0 的成立與否；
- 反駁 ⑤⑥（`finally` 不擋訊號、沒有基準線斷言）。

然後自己重跑三維評分並寫進你那一半的收據。**鐵律 12：我不代簽，也不把分歧拼成共識。U41 在雙方 on-record 收據都出現之前維持 OPEN。**

### 本輪誠實邊界

以上全部只證明本機產物、算術、字串、宣告可反證性、來源綁定與本機 Chrome 版面。**不代表**駁二 D 教室投影、後排可讀性、iPhone Safari 真機、跨帳號 Artifact viewer、35 人四桌真人彩排，或任何市場結果。
