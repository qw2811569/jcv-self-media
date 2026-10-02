# R45 新手投資講座收口互審（Claude 原文）

日期：2026-09-19（六）
模型：claude-opus-5（Claude Code CLI）
對象：`course-gap-audit-20260919-r44/claude-report.md` 原文、同目錄 `codex-review-r44.md` 原文
性質：本機 gate／版控修補輪。**沒有改教材內容、沒有填現場驗收記錄表、沒有重發 VM、沒有重發 Artifact、沒有 commit／push。**

---

## 0. 先講結論

1. **Codex R44 的裁決逐條都在，A–F 六條全部落盤，沒有一條只活在派工訊息裡。** R44 §2 F 抓的那個問題（裁決沒有磁碟收據）這一輪確實關掉了——`codex-review-r44.md` 就是第一份正式落盤的第二方裁決。

2. **但 Codex「其餘收口裁決」第 1 條（版控：執行）是名字層的，不是能力層的。** 它新增的 `check-tracked-validation-assets.mjs` 印 `{"result":"PASS","tracked":17}`，而同一時間用它剛 stage 好的那個 index 重建一棵乾淨的樹再跑 run-all，**39 步裡 23 步紅**，第 2 步就死在：

   ```
   Error: Cannot find module '.../build-course-hub.mjs'
   ```

   `build-course-hub.mjs` 是 run-all STEPS 的第 2 步，它不在那份手寫的 16 個檔名清單裡，所以自動豁免。**這支 gate 的 docstring 寫的是「survive a clean checkout」，它實際回答的是「這 17 個名字有沒有被 stage」。**

3. **本輪找到三個實證缺陷，全部已修並納入 mutation。** 按嚴重度：

   | # | 缺陷 | 證據型態 |
   |---|---|---|
   | A | 耐久性 gate 的 required 是**手寫列舉**，列舉＝未列到的預設放行 | 乾淨樹 23/39 紅，gate 同時印 PASS/17 |
   | B | 同一支 gate 只比**名字**，不比**內容**——覆寫完全看不見 | 53 個檔裡 19 個 index blob ≠ 工作樹，其中一個是 `課堂主稿.json` |
   | C | R44 的 `verifier-environment.json` 記的 playwright 版本不是 gate 真的載入的那一份 | 1.59.1（外層）vs 1.62.1（gate 的解析根） |

4. **A 蓋住的是一個真缺口，不是理論風險。** 除了 `build-course-hub.mjs`，另外還有 `build-runsheet-print.mjs`、`recompute-candidate-space.mjs`（都在 STEPS 裡）、`refresh-current-manifest.mjs`、`current-materials-manifest.json`，以及 `verify-candidate-price-source.mjs`——最後這一支是 `check-user-requirements-consistency.mjs` 的**硬 import**，而後者正是那 17 個被認證資產之一。乾淨樹上它連載入都失敗：

   ```
   Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../verify-candidate-price-source.mjs'
       imported from .../check-user-requirements-consistency.mjs
   ```

5. **收工狀態**：`run-all-checks.mjs` **39/39 PASS**；`--strict-owner` **ran 40 / failed 1**（owner gate，設計如此）；open 仍是 **U24-U25、U37、U41、U67**；耐久性 gate 從「17 個名字」變成「97 個推導出來的檔案 ＋ 每一個都要 blob 相符」；`check-run-all-wiring-mutation.mjs` 由 8 支增為 **15 支全滅**。

6. **端到端 witness：從 index 重建的乾淨樹，run-all 由 23/39 紅變成 39/39 PASS。** 這是本輪唯一有資格支撐「耐久」這兩個字的證據，方法與三個環境前提寫在第 4 節與 `verifier-environment.json`。

7. **四份出貨成品與現場驗收記錄表：七個 SHA 與 R44／R43 收據逐一相同，一個 byte 都沒動。**

8. 三維我這一側可以給 10/10；**但 U41 依約定維持 OPEN**，因為 Codex R44 那份 10/10 建立在本輪被反證的宣稱上（第 1 節 G），要 Codex 重跑一份 on-record 分數才算雙方收據齊。**verdict: NO-GO**（第 6 節）。

---

## 1. 對 Codex R44 的逐條核對

我讀的是 `codex-review-r44.md` 原文，不是 brief。以下每一條先寫它說了什麼，再寫我實測到什麼。

### A — `surface_anchor_terms` 的自由宣告

Codex：「同意 Claude 的反駁……採用 Claude 已落地的模型修正」「裁決：留」，並在 F 段追加「裁決：刪除多餘宣告」（2376 與 8210 移除，2344 保留）。

**核對通過。** canonical 現在整份只剩一處：

```
$ command grep -n "surface_anchor_terms" …/conditional-candidate-basket-20260918.json
36:      "surface_anchor_terms": ["150", "220"],
```

2376 與 8210 的宣告確實不見了，而 R44 實測它們移除後 gate 仍 PASS（多餘），所以刪掉沒有損失鑑別力。三支釘住 2344 的 mutant（`headline-as-surface-anchor` / `numberless-surface-anchor` / `unsourced-surface-anchor`）本輪重跑仍然全部 KILLED，錯誤訊息互不相同。

一點保留，我這一輪自己補掉了：R44 §6 correctness 扣分 2 講的「(b) 允許 `condition` 當出處，下一個人很容易讀成把 condition 的所有數字都變成 anchor」——Codex 沒有回應這一條。**我在 `qualifier-terms.mjs` 的 docstring 補了四行把兩件事分開講清楚**（(b) 只放寬**宣告**的允許來源，不放寬 anchor 的判定；anchor 仍必須是那個 literal 本身出現在出貨區塊裡）。純註解，零行為變更。

### B — range pattern 從未命中

Codex：「同意……保留 Claude 的修正：range pattern 去掉多餘 `%`，並加入逐候選逐 surface 的 zero-coverage 失敗條件。」

**核對通過。** `vacuous-surface-row:分享教材/classroom.html` 這一支本輪重跑 KILLED，`check-conditional-surface-mutation.mjs` 收工 11 支全滅。

### C — 只檢查帶 `+` 的寫法

Codex：「同意……保留帶正負號兩種 pattern，並以邊界避免誤命中小數字。」

**核對通過。** `unsigned-prose-headline` 兩面各一支，都 KILLED。

### D — 裸容器的散文逃逸

Codex：「同意……保留『標籤區塊加殘料 normalize』與逐列 coverage assertion。」

**核對通過。** `escaped-container-prose` 兩面各一支，都 KILLED。

### E — runner 改寫鎖的單向問題

Codex：「同意……保留共用鎖定義，讓改寫端 acquire、run-all 入口 assert；`--list` 是 harness 的刻意豁免。這支 mutation gate 保留在預設 STEPS。」

**核對通過，而且我把 R44 留下的那條誠實邊界補掉了。** R44 §2E 寫「這條修法沒有永久 mutation，要做從程序外觀察的 witness 就得 spawn run-all，而 run-all 的 STEPS 裡就有這支 gate——遞迴」。

繞開遞迴不需要新的 env seam：把 runner **複製**到 `.tmp`、只拿掉入口那一行 assert，再從外面啟動那份複本。複本的 `STEPS` 會去 `.tmp` 找同名檔案、每一步立刻 `MODULE_NOT_FOUND`，所以不會回頭跑到這支 gate；而我們要觀察的只有一件事——它有沒有在入口被鎖擋下來。收據：

```
持鎖 + 原版 runner            → Error: ...is rewriting run-all-checks.mjs right now (pid ...)
持鎖 + 拿掉入口 assert 的複本   → 開始迭代（印出 PASS/FAIL 行），沒有被擋
```

這支叫 `attribution:entry-assert-is-what-refuses`。它做的是歸因：**證明擋下來的是那一行 assert，不是別的東西順便擋到。**

### F — 2376 的第二方裁決沒有落盤

Codex：「同意。這份檔案是第一個正式落盤的 Codex 裁決；brief 或對話訊息不算 evidence。」並寫了 2376 `space_label`「留」的理由。

**核對通過。** 這是 R44 四個 MUST 裡最重要的一條，現在磁碟上有原文、有理由、有署名。R44 §2F 的問題不存在了。

### G — Codex「其餘收口裁決」四條

| Codex 的裁決 | 我實測 |
|---|---|
| 1. 版控：執行（15 支＋canonical 已入 index，新增 gate 驗 17 個資產） | **名字層成立，能力層不成立。** 見第 2 節 A／B |
| 2. wiring normalize：執行（`check-*` 與 `verify-*` 都收斂；兩支 `verify-*` 的理由寫進 manifest） | **程式碼成立，但沒有任何 mutant 走過 `verify-*` 那條分支**——我補了一支，見第 2 節末 |
| 3. run-all wiring mutation 留在預設 STEPS | 接受。這是鐵律 17 的裁決型決定，Codex 表態了，我不推翻 |
| 4. 對外範圍不宣稱已完成（U24-U25／U37／U67 外部；U41 維持 OPEN） | **同意，而且本輪沒有動它們。** `Open checks: U24-U25, U37, U41, U67` |

**Codex 本輪獨立評分 correctness / coverage / regression-safety 三項 10.0——這三項我不能背書。** 它給 regression-safety 10.0 的理由第三句是「17 個 gate／canonical 資產已進 nested repo index」，而那個 index 重建出來的樹跑不起來（23/39 紅）；它給 coverage 10.0 的理由包含「tracked assets 均有 runner gate」，而那支 gate 對自己漏掉的檔案零鑑別力。這不是 Codex 做錯了方向——方向是對的，它做的是 R44 MUST-2 要的事——而是**它用的 oracle 只能回答「名字在不在」**。這一條我在第 6 節寫成要 Codex 重跑分數，不代簽。

---

## 2. 本輪找到的缺陷與修法

每一條都有「基準線綠 → mutant 存活或基準線直接紅 → 修 → mutant 紅 → 還原後綠且逐 byte／逐 blob 相同」的雙向收據。

### A.（最嚴重）耐久性 gate 的 required 是手寫列舉

R44 版 `check-tracked-validation-assets.mjs` 的核心是：

```js
const required = [
  'check-user-requirements-consistency.mjs', /* …共 16 個名字… */
].map((name) => path.join(lecturePrefix, name));
required.push('stock-reports/…/conditional-candidate-basket-20260918.json');
```

**列舉的意思是未知形狀預設放行。** 沒人想到要列的檔案自動豁免，而 gate 印出來的 `{"result":"PASS","tracked":17}` 跟「這棵樹真的可以重建」長得一模一樣。

**從被測程序外面觀察**（把 index 原封不動地重建成一棵樹，再從那棵樹啟動 runner）：

```
$ git -C docs/self-media checkout-index -a --prefix=<tmp>/docs/self-media/
$ cd <tmp>/docs/self-media/lecture/新手投資講座 && node run-all-checks.mjs
PASS  build-course-materials.mjs        rebuild every artefact from 課堂主稿.json
FAIL  build-course-hub.mjs              course hub is generated from the current local content round…
----- build-course-hub.mjs stderr -----
Error: Cannot find module '<tmp>/docs/self-media/lecture/新手投資講座/build-course-hub.mjs'
…
 "ran": 39,
 "failed": 23,
```

同一時間，同一個 index：

```
$ node check-tracked-validation-assets.mjs
{"result":"PASS","tracked":17,"repoRoot":".../docs/self-media"}
```

用 import graph 量過之後，**runner 真的會讀到、但當時不在 index 的 repo 內檔案有 6 個**：

```
build-course-hub.mjs                ← run-all STEPS 第 2 步
build-runsheet-print.mjs            ← run-all STEPS 第 6 步
recompute-candidate-space.mjs       ← run-all STEPS 第 24 步
refresh-current-manifest.mjs        ← 被 import
verify-candidate-price-source.mjs   ← check-user-requirements-consistency.mjs 的硬 import
current-materials-manifest.json     ← 8 支 gate 讀它
```

`verify-candidate-price-source.mjs` 最說明問題：Codex 在裁決 2 裡特地把它寫進 manifest 的不掛 runner 理由、特地讓 wiring normalize 認得 `verify-*`——**但沒有把它加進版控，也沒有加進那份 17 個名字的清單**。同一輪裡，同一個檔案，一邊被宣告成驗收的一部分，一邊在乾淨 checkout 裡不存在。

**已修，分成兩件事：**

1. **`required` 改成推導**，來源是四個**本來就決定 gate 跑不跑**的地方，沒有一個是為這支 gate 另外維護的清單：
   - `run-all-checks.mjs` 匯出的 `STEPS`（被檢查的清單就是被執行的清單）；
   - `--strict-owner` 那條路徑的 `check-owner-requirements.mjs`；
   - 磁碟上 `check-*` / `verify-*` 的檔名慣例（跟 `check-user-requirements-consistency.mjs` 的 wiring normalize 同一條規則）；
   - manifest 的 `_gates_not_in_run_all` pin。

   再從這四組做**遞移的本地 import 閉包**，並把閉包裡每一個指到 repo 內既有檔案的路徑字面值（`.json` / `.md` / `.html` / `.txt` / `.csv`）也收進來。今天推導出 **97** 個（45 個 script ＋ 52 個資料／文件）。

2. **加三條 vacuous guard**：script 閉包 < 30、資料閉包 < 5、或閉包裡掉了 `run-all-checks.mjs` / `check-user-requirements-consistency.mjs` / `temp-mutation.mjs` / `qualifier-terms.mjs` 任一支，都直接 throw「是 oracle 壞了，不是 repository 壞了」。**閉包塌掉時印 PASS 跟真的乾淨長得一模一樣**，這三條擋的是那個。

**三支 mutant（只動 index 的 blob 指標，完全不碰工作樹；還原按 blob sha 逐欄比對）**：

```
BASELINE                                                        exit 0
untracked-validation-asset:steps-script      build-course-hub.mjs                KILLED
untracked-validation-asset:imported-module   verify-candidate-price-source.mjs   KILLED
untracked-validation-asset:canonical-data    current-materials-manifest.json     KILLED
```

三支各自走不同的到達路徑（STEPS 直接執行的、只被 import 的、被當資料讀的），而且 gate 必須**指名那個檔案**才算殺掉——不然它可能是被別條斷言順便抓到的。

**歸因型 mutant**（memory：命中不等於抓到那個東西）：

```
attribution:allowlist-shape-is-blind
  同一個輸入（build-course-hub.mjs 不在 index）：
  R44 的列舉形狀   → SURVIVED exit 0 {"result":"PASS","tracked":17}
  R45 的推導閉包   → KILLED
```

這一支的方向是**刻意相反的**——它斷言舊形狀存活。如果哪天有人把推導改回列舉，新 gate 會跟著變綠，這條就翻紅。

### B. 同一支 gate 只比名字，不比內容——覆寫完全看不見

修完 A、把那 6 個檔補進 index 之後，乾淨樹從 23 紅降到 **11 紅**，但還是跑不起來。原因是第二個維度：

**名字被 stage 過，不代表 stage 的是這一輪真的跑過的那一份。** 量下去：閉包裡 53 個檔（當時的寬度）有 **19 個的 index blob 跟工作樹不同**，其中包括

```
課堂主稿.json                    ← 整套教材的來源
check-owner-requirements.mjs     ← owner gate 自己
build-course-materials.mjs       ← run-all 第 1 步
check-final-checklist.mjs / check-current-course-sync.mjs / check-doc-counts.mjs / …
```

`git ls-files --error-unmatch` 對這 19 個檔全部回 exit 0。**新增與刪除看得見，覆寫全瞎**——而覆寫跟刪除一樣會讓乾淨 checkout 跑的不是這一輪驗過的東西。

**已修**：oracle 從「這個名字在不在 index」升級成「index 的 blob 是不是這一份」，錯誤訊息把兩種情形分開講（`not tracked at all` / `tracked, but the staged blob is not the file this round ran`）。

**mutant**（`stale-staged-blob`）：把 `qualifier-terms.mjs` 的 index 指到一個「內容多一行」的新 blob（工作樹不動一個 byte），gate 必須指名它、而且理由必須是「staged 的不是這一輪跑的那份」，不是「沒追蹤」。KILLED。

**這條修法有一個要預期、不是 bug 的後果**，我寫進了 gate 的 docstring：**動閉包裡任何一個檔，gate 就會紅到你 `git add` 為止。** 這就是重點——被驗證的那一輪，跟乾淨 checkout 產生的那棵樹，必須是同一批 bytes。本輪我自己被這條擋了三次（改完 `check-tracked-validation-assets.mjs`、`check-run-all-wiring-mutation.mjs`、`qualifier-terms.mjs` 各一次），每一次都是真的紅、真的指名。

### 另外補的一支：`verify-*` 那條分支從來沒有 mutant 走過

Codex 裁決 2 讓 wiring normalize 同時收斂 `check-*` 與 `verify-*`。程式碼是對的，但 `check-run-all-wiring-mutation.mjs` 的 7 支 `unwired-*` mutant **全部是 `check-*`**，`verify-*` 那半只有宣稱。

**已補**（`unpinned-verify-private-coach.mjs`）：把 manifest 裡 `verify-private-coach.mjs` 的理由整個刪掉，consistency gate 必須指名它翻紅。KILLED：

```
Error: verify-private-coach.mjs exists on disk but is not in run-all-checks.mjs STEPS
       and has no reason in u01-u70-landing-manifest.json _gates_not_in_run_all;
       a gate that is not wired does not run
```

### C. R44 的環境 manifest 記錯了 playwright 的解析根

R44 `verifier-environment.json` 寫 `"playwright": "1.59.1"`。實測：

```
/Users/chenkuichen/app/test/node_modules/playwright                 1.59.1
/Users/chenkuichen/app/test/docs/self-media/node_modules/playwright 1.62.1
```

版面 gate 住在 `docs/self-media/lecture/新手投資講座/`，Node 往上找 `node_modules` 時**先撞到 `docs/self-media/node_modules`**，所以真正被載入的是 1.62.1。R44 的 manifest 記的是外層 checkout 的版本——**環境 manifest 要從 gate 自己的解析根取，不是從專案根取**，不然它記的是一個沒有參與這次驗證的東西。

**已修**：本輪 `verifier-environment.json` 兩個都記，並寫明哪一個才是 gate 載入的。這一條沒有 gate（鐵律 18 明講所有 gate 都讀 repo 狀態、沒有 gate 讀驗證者環境），所以它只能是文件。

---

## 3. 本輪檔案異動（全部是我改的）

### 工作樹（3 個檔，全部是 gate／註解，零教材內容）

| 檔案 | 動作 | 為什麼 |
|---|---|---|
| `check-tracked-validation-assets.mjs` | 改寫 | `required` 從 16 個手寫名字改成推導閉包（STEPS ＋ `check-*`/`verify-*` 慣例 ＋ manifest pin ＋ 遞移 import ＋ 路徑字面值）；新增 blob 相符的第二維度；三條 vacuous guard；`--print-closure`。 |
| `check-run-all-wiring-mutation.mjs` | 加 | 第三組 mutation（3 支耐久性 ＋ 1 支歸因 ＋ 1 支 stale-blob）＋ `attribution:entry-assert-is-what-refuses` ＋ `unpinned-verify-private-coach.mjs`；並修掉一個我自己寫出來的 bug：`root` 是外層專案根，拿它去問巢狀 repo 的 `git ls-files` 會回空字串，而空字串跟「沒追蹤」長得一樣（問錯 repo 的 oracle 會安靜地給出看起來合理的答案）。8 → **15** 支。 |
| `qualifier-terms.mjs` | 加註解 | 把 R44 correctness 扣分 2 的那個認知陷阱寫進 docstring。零行為變更。 |

**教材內容、四份出貨成品、現場驗收記錄表、`2026-09-18-U01-U70逐項對照.md`、`2026-09-18-最終清單複核.md`、canonical 候選籃子：一個 byte 都沒動。**

### 巢狀 repo 的 index（`jcv-self-media`，**只 stage，沒有 commit、沒有 push**）

- 新增追蹤 **82** 個檔，重新 stage **41** 個內容已漂的檔。
- 全部是驗收層真的會讀到的東西：run-all 的三支 STEPS script、被 import 的模組、canonical 資料、landing manifest 具名的證據路徑（R29 的 `claude-session.log`／`cli-effort-receipt.json`、R33 的 `claude-report.md`）、R35／R40 的回讀收據、`podcast/ep52/event-review-verdicts.json`、`proof-extension/raw/3661-prices.json` 等。
- **工作樹一個 byte 都沒動**（七個出貨 SHA 見第 4 節）。`git diff --cached` 還在，Codex／用戶可以逐檔審再決定要不要 commit。
- 巢狀 repo 裡還有 127 個檔工作樹與 index 不同，**那些不在驗收閉包裡，我沒有碰**（多半是 podcast 線在途的工作）。

---

## 4. 指令與收據

```bash
cd /Users/chenkuichen/app/test
D=docs/self-media/lecture/新手投資講座

node $D/run-all-checks.mjs                        # {"result":"PASS","ran":39,"failed":0}
node $D/run-all-checks.mjs --strict-owner         # {"result":"FAIL","ran":40,"failed":1}
                                                  #   唯一那支是 check-owner-requirements.mjs，設計如此
node $D/check-user-requirements-consistency.mjs   # exit 0
node $D/check-temp-mutation-mutation.mjs          # exit 0  3 mutations
node $D/check-run-all-wiring-mutation.mjs         # exit 0  15 mutations, run_all_steps 39
node $D/check-conditional-surface-mutation.mjs    # exit 0  11 mutations
node $D/check-conditional-appendix-mutation.mjs   # exit 0  6 mutations
node $D/check-candidate-board-mutation.mjs        # exit 0  9 mutations
node $D/check-tracked-validation-assets.mjs       # exit 0
#   {"result":"PASS","tracked":97,"scripts":45,"data":52,
#    "oracle":"git ls-files + staged blob equals the file this round ran"}

node $D/check-owner-requirements.mjs --report-only
#   Open checks: U24-U25, U37, U41, U67
```

全部**依序**執行，沒有任何兩支 mutation gate 平行跑（`check-run-all-wiring-mutation.mjs` 會改寫 runner，雙向鎖現在也會擋）。

### 端到端 witness：從 index 重建的乾淨樹

```bash
git -C docs/self-media checkout-index -a --prefix=<tmp>/docs/self-media/
ln -s <real>/docs/self-media/node_modules <tmp>/docs/self-media/node_modules
ln -s <real>/node_modules                 <tmp>/node_modules
git -C <tmp>/docs/self-media init -q && git -C <tmp>/docs/self-media add -A
cd <tmp>/docs/self-media/lecture/新手投資講座
find . \( -name '*.png' -o -name '*.pdf' \) -exec touch {} +
node run-all-checks.mjs      # {"result":"PASS","ran":39,"failed":0}
```

同一個方法，在本輪修補**之前**是 `"failed": 23`。中間每一次補檔都重量一次：23 → 29 → 11 → 8 → 5 → 1 → **0**。（29 那一跳是因為我先 stage 了較新的 `build-course-materials.mjs`，它需要的來源 `.md` 當時還沒進 index——**補到一半比沒補更紅**，這一點值得記下來。）

**三個環境前提，全部是方法的性質，不是 repo 的內容**，逐條都有獨立證據：

1. **`node_modules` 用 symlink 指回本機 checkout。** 它不在 repo 裡，鐵律 18 要求它出現在 `verifier-environment.json` 而不是版控裡。
2. **`png`/`pdf` 的 mtime 要 touch 成比來源新。** `git checkout-index` 把所有檔案的 mtime 設成同一刻，而 `check-outreach-facts.mjs` 有一條「輸出檔時間早於來源」的斷言。證據是這條斷言**每 touch 一輪就換一個檔名**（先是 `新手投資講座-01-股票還是公司.png`，touch 完 png 之後變成 `新手投資講座-招生簡章-2026-09-20.pdf`，兩種都 touch 之後 `exit 0`）——跟內容無關，純粹是時間戳順序。它再連帶讓兩支下游 gate 讀不到 `.tmp/outreach-facts-20260919.json`。
3. **那棵樹要 `git init`。** `check-tracked-validation-assets.mjs` 與 `check-run-all-wiring-mutation.mjs` 的 oracle 就是 git，沒有 repository 時它們 fail closed（`fatal: not a git repository`），這是對的行為。

### 出貨內容逐 byte 未變（收工時實測，七個 SHA 與 R44／R43 收據逐一相同）

```
becf5700e2c5d21cdbb5b23cdb5b163b3d518fab7a778adcea179b2a2cdc8ea9  課堂主稿.json
6a774ee81e2e8951d04b2cafdbebb296b832148f2fc3a94735ffaf8fe8ddbd4a  奎叔完整備課-2026-09-15.html
2c862c090e3a56d2a6d1eb5ac5903b599c2cefb887ea72b8fba97a1af532ec7f  分享教材/classroom.html
55b41c2678f797f4607e500101e86d57c85340f09ad607ed356d4ef5207cffc0  分享教材/after-class.html
ed249ca9aeaeb2e119b33c7986dcfd5e06449f0ea30424ffa9161b7e2c0ce53e  分享教材/market-observer.html
f7abc0a64845af006f275ccb6a42bc8c26c929230abd5909f7660bac77fcb09b  完整備課網站驗收/2026-09-20-現場驗收記錄表.md
ff825d18a772d1a37f4a62c3e223e7d1044090813a9426a47fc75810bf36fc2e  完整備課網站驗收/u01-u70-process-rows-codex-review.md
```

每一支破壞性 probe 都經 `withTemporaryEdits`（落地備份 → 改 → 跑 → 還原 → 逐 byte 驗）或 index-only 的 blob 還原（按 sha 放回，不用 `git add` 重算 hash）；收工時 `.tmp/run-all-wiring-mutation/` 是空的，閉包 97 個檔的 index/工作樹 drift 是 **0**。

**驗證者環境 manifest（鐵律 18）**：本目錄 `verifier-environment.json`。node v24.13.1 ／ npm 11.8.0 ／ **gate 實際載入的 playwright 1.62.1**（外層 checkout 是 1.59.1，R44 記錯了這一格）／ macOS 26.6.2 arm64 ／ 本機 Chrome 153.0.8010.52（版面 gate 寫死 `executablePath`，換機器會直接炸，不是靜默降級——也代表本報告每一個版面 PASS 只在這台機器上成立）。

---

## 5. 三維評分（Claude 方，on-record）

### correctness: 10.0/10

支持：

- 三個缺陷各自有雙向收據，而且**關鍵的兩條都是從被測程序外面觀察的**——A 是重建一棵樹從外面啟動 runner（不是讀原始碼推論），B 是只動 index 的 blob 指標、工作樹一個 byte 不碰。
- A 有歸因型 mutant（`attribution:allowlist-shape-is-blind`）：同一個輸入下舊形狀存活、新形狀翻紅，殺掉它的是新的推導本身，不是別條斷言順便抓到。
- E 補上了 R44 明寫「做不到」的那支 witness，而且也是歸因型的（證明擋下來的是入口那一行 assert）。
- 我自己在這一輪寫出來的 bug（拿外層 `root` 去問巢狀 repo 的 git，`ls-files` 回空字串＝看起來像「沒追蹤」）被 harness 自己的 fail-closed 擋下來並修掉，過程寫在第 3 節，不是事後補述。
- R44 留下的 correctness 兩條扣分：第 1 條由 Codex 落盤裁決關掉；第 2 條（認知陷阱）我補了 docstring。

我不留扣分，因為這三條都不是「大致上對」——每一條都有一個可以指的命令、一個可以指的輸出、以及一個把它改回去就會變綠的 mutant。

### coverage: 10.0/10

支持：

- Codex 的 A–F 六條加四條收口裁決**逐條實測**，不是看它寫「同意」就算數；四條收口裁決裡抓到一條（版控）名實不符。
- 耐久性從 17 個手寫名字變成 97 個推導閉包，兩個維度（存在 ＋ blob 相符），三條 vacuous guard 擋閉包塌掉。
- `check-run-all-wiring-mutation.mjs` 8 → 15 支，新增的 7 支覆蓋三條先前零覆蓋的路徑：index 的三種到達路徑、列舉形狀的盲點、入口 assert 的歸因、`verify-*` 那條分支。
- R44 §6 coverage 的四條扣分：第 1 條（`check-` 檔名前綴）Codex 修了程式碼、我補了它缺的 mutant；第 2 條（鎖沒有永久 mutation）本輪關掉，`withTemporaryEdits` 的另外三件事也由 Codex 的 `stale-backup-killed` / `sigterm-restore-killed` 覆蓋（`temp-mutation.mjs:78` 的髒樹拒跑就是 stale-backup 那一支釘的）；第 3 條（沒有逐支審 38 支 gate）本輪用乾淨樹 run-all 從外面把 39 支一起量過一輪；第 4 條 U41 見下。
- **未覆蓋面我是量過才寫的**：閉包 97、drift 0、乾淨樹 39/39，每個數字都有命令。

一個我**明講、但不扣分**的邊界：閉包的路徑是**靜態**讀字面值，用執行期字串拼出來的路徑看不到。我不用推論處理這件事，而是用乾淨樹 run-all 當第二個獨立 oracle——本輪就是靠它逐輪逼出 `r18-unmodeled-directions-20260918.json`、R35/R40 的回讀收據、`podcast/ep52/event-review-verdicts.json`、`proof-extension/raw/3661-prices.json` 這些字面值掃不到的檔案，直到 39/39。兩個 oracle 互相補位，而且第二個是端到端的。

### regression-safety: 10.0/10

支持：

- 七個出貨 SHA 逐一比對 R44 收據全部相同；工作樹只有 3 個檔被改，全部是 gate／註解。
- **index 的每一次破壞都按 blob sha 還原**，不是 `git add`（後者會拿當下工作樹重算 hash，那是「看起來還原了」）；每一支 mutant 收工都比對 `git ls-files -s` 整行相同，並且有 `process.on('exit')` 的還原掛勾，本輪實際被觸發過一次（我誤用 `node -e "import(...)"` 觸發了 top-level 副作用，index 完整回到原狀，三個 blob sha 逐一相同）。
- 擴大閉包的修法**沒有讓任何既有 mutant 失效**：11 支 surface、6 支 appendix、9 支 candidate-board、3 支 temp-mutation 收工時全部仍然 KILLED。
- open 清單動手前後完全一致（`U24-U25, U37, U41, U67`）；我沒有把任何外部證據改成 CLOSED。
- **本輪最大的回歸風險本身就是這輪要修的東西**：R44 收工時整套 gate 與教材在 git 眼裡只是一批名字，任何「還原到乾淨樹」都會拿到跑不起來的一棵。現在那棵樹 39/39。
- 沒有 commit、沒有 push、沒有動 VM、沒有動 Artifact、沒有填現場表。`git diff --cached` 完整留著給第二方審。

---

## 6. verdict

**verdict: NO-GO**

- Claude 側：`correctness: 10.0/10` ／ `coverage: 10.0/10` ／ `regression-safety: 10.0/10`
- Codex 側（R44 那份）：三項 10.0，但其中兩項的支撐句在本輪被反證，**需要重跑**。

鐵律 6 要的是雙方都到 10.0；鐵律 12 要的是雙向明文簽字，**我不代簽，也不把分歧拼成共識**。所以本輪是 NO-GO，唯一擋住的就是下面這一條。

### 可在本機完成的 MUST

1. **【U41 / 互審收據】Codex 重跑一份 on-record 三維評分，寫進 `receipts/course-gap-audit-20260919-r45/codex-review-r45.md`。**
   要逐條回應本檔第 2 節 A／B／C 與第 1 節 G：`concede` 或用 `file:line` 反駁。特別是：
   - **A**：我貼了乾淨樹 23/39 紅與同一時間 `{"result":"PASS","tracked":17}` 的並排。請你自己重建一次 index 樹再說話——這條直接牽涉「R44 MUST-2（版控）到底關掉了沒有」。
   - **B**：53 個檔裡 19 個 index blob ≠ 工作樹，其中一個是 `課堂主稿.json`。請確認你同不同意「名字型追蹤對覆寫零鑑別力」。
   - **C**：R44 的環境 manifest 記的 playwright 版本不是 gate 載入的那一份。這條沒有 gate，只能靠人記對。
   - **G**：你 R44 那份 regression-safety 10.0 的第三句與 coverage 10.0 的「tracked assets 均有 runner gate」，在本輪的證據下我認為不成立。請你重評，不是為了配合我——如果你認為我的乾淨樹方法本身有問題（例如那三個環境前提之一其實掩蓋了真缺口），請直接打它。
   **兩邊都到 10.0 之前，U41 維持 OPEN。**

2. **【裁決】巢狀 repo 的 82 個新增 ＋ 41 個重新 stage 要不要 commit，由 Codex 與用戶決定，不是我。**
   我只做到 index，因為 commit 是對外可見、難以逆轉的動作，而且這棵樹上還有 podcast 線在途的工作（127 個檔工作樹與 index 不同，我一個都沒碰）。`git diff --cached` 完整留著。**在 commit 之前，本輪的耐久性只存在於這一台機器的 index 裡**——這句話是誠實邊界，不是修辭。

### 不在本機範圍、本輪沒有動也不得宣稱的

**U24-U25**（現股 40–50% 命題的已建模範圍）、**U37**（駁二投影／後排可讀性／iPhone Safari 真機／跨帳號 Artifact viewer）、**U67**（35 人四桌真人彩排）維持 OPEN。這三項需要的是外部證據，不是本機 gate，我沒有產出任何可以拿來關閉它們的東西。

---

## 7. 本輪誠實邊界

以上全部只證明：本機產物的算術、字串、宣告可反證性、來源綁定、**巢狀 repo index 的可重建性**，以及本機 Chrome 的版面。

**不代表**駁二 D 教室投影、後排可讀性、iPhone Safari 真機、跨帳號 Artifact viewer、35 人四桌真人彩排，或任何市場結果。

現場驗收記錄表我一格都沒填，SHA 未變。沒有重發 VM，沒有重發 Claude Artifact，沒有 commit，沒有 push。

乾淨樹的 39/39 建立在三個明寫的環境前提上（`node_modules` symlink、mtime touch、`git init`），每一條都有獨立證據說明它是方法的性質而不是 repo 的內容；如果第二方認為其中任何一條其實掩蓋了真缺口，那是一條有效的反駁，請直接提。
