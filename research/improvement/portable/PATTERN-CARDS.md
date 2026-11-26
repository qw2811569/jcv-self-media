# 方法卡 pattern 格式候選版（0.2.0-candidate）與讀回比較（RS-45）

**白話：** 方法卡做了一版加上「為什麼會拉扯、常見失敗、怎麼檢查」的候選版；自動讀回測試舊版漏讀 1 項（共 26 項）、新版漏讀 2 項（共 26 項），漏的都是同一個教學範例檔。這只是讀回比較，不代表研究變好，也不代表新版比較差：每版只跑 2 次，差 1 項在雜訊範圍內。

日期：2026-11-19（星期四），開發機 `jcv-code-dev`。來源提案：[RS-39 pattern-language-fit §3.2](../../docs/harness-evolution/pattern-language-fit.md)。本票沒有打 tag、沒有製正式包、沒有上傳兩平台。

## 1. 改了什麼

| 項目 | 內容 |
| --- | --- |
| 新卡 | `content/methods-0.2.0-candidate/` 三張卡，`method_version: 0.2.0-candidate`、`status: candidate`。 |
| 每張卡新增 | 開頭一段「先做這段：必讀、停止、必答」（測試限制在 900 字內）；「作用力（為什麼會拉扯）」；「失敗樣態與反例（只取真實紀錄）」；「驗證（交回後怎麼查）」對到 F1～F3／G1～G3 代碼，或標只能人工；「與其他卡的關係」。 |
| 失敗樣態的來源 | 11/19 兩平台試用第 3 步回件沒帶 ledger 狀態碼與 `B-` 缺口代碼；RS-41 同一父狀態缺口代碼 3/6 與 0/6；RS-17 分檔誤開、摘錄非逐字、`data_as_of` 填說明句；RS-44 C084 兩源同入口頁；RS-40 外部事實只能維持 unverified；RS-10／12／13／14 原有停止收據。沒有自己編的反例。 |
| 舊卡 | `content/methods/` 三張 0.1.0 原檔一個 byte 都沒改；測試逐檔比對 `portable-src/0.1.2-candidate` 的 blob。 |
| builder | 版號 `0.2.0`；三張卡改從新目錄讀，包內路徑仍是 `methods/<id>.md`；START-HERE 的版本字樣改由 builder 填（原本寫死 `0.1.1`，0.1.2 包裡也是這個舊字）；manifest 的方法版本改成 `0.2.0-candidate` 並記 `based_on: 0.1.0`。 |
| 其他包內文字 | START-HERE 加一句「先照卡片開頭那段做」；教學範例不再寫死 `0.1.0`；release-notes 換成 0.2.0。所以讀回比較的差異**不只卡片**，還有這兩處小改。 |
| 來源 gate | catalog 補 5 份新卡引用的證據文件指紋（RS-39 提案、11/19 試用報告、RS-17 彩排、VERIFICATION.md、FRAMES.md）；新測試要求卡片引用的 repo 文件都在指紋清單內，文件一改就擋製包。規則摘錄的位置與指紋沒動。 |

沒改：PLAYBOOK、rubric、skill、已發布的 0.1.0／0.1.1／0.1.2 包與 receipt、既有 tag。

## 2. builder 可重建的本機驗證（不是正式製包）

README 規定來源要先合入研究主線、打 annotated tag 才能正式製包。本票只做到下面這些：

- 在 task 分支直接製包會被拒：`build.py --source-commit HEAD` 回「缺少來源 annotated tag」，exit 1，沒有產物。
- 另建一個暫存 fixture repo，只放 `9ca7486` 的 32 個來源檔，打**本機** tag `portable-src/0.2.0-candidate`（不推送）、把本機主線 ref 指向它，然後：
  - 建兩次（第二次換時區 `Pacific/Honolulu`），`diff -r` 全同。
  - `--verify` 回 `VERIFIED_CANDIDATE`，39 個交付檔逐檔相符；兩端 Project 都只附 1 個檔，knowledge.md 67,857 bytes（0.1.2 是 58,199 bytes）。
  - 這份產物的 source commit `d997b90…` 是 fixture commit，不在研究主線，**不能當正式包或發佈**。
- `test_build.py` 21 項全過，其中新加 3 項：舊卡逐 byte 不變、新卡章節齊且必讀／停止段在最前面而且夠短、引用文件都有指紋。

當時的研究主線是 `research/entry-20261112`。RS-61 後，正式製包要先將來源合入 `main`，再另案照 README 的四步操作。

## 3. 讀回比較

**怎麼跑：** `readback.py`。Claude 側用 `pilot_autorun.claude_command` 同一組隔離旗標（`--tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands --no-session-persistence`、乾淨暫存目錄），只把 system prompt 換成讀回用（測試核過只差這一個參數）。附件是 Project 指示＋唯一 knowledge.md，逐檔內嵌，跟網頁版上傳的同名檔一樣。舊版附件是已發布的 `releases/0.1.2-candidate`，新版附件是上面的本機 fixture 重建產物。任務請模型照 `self-check.md`「載入」項，交一個 JSON：必讀清單、所選卡、每張所選卡逐字引一條停止條件、從 rules-reference 逐字引一段原規則。模型 `opus`，新舊交替跑，各 2 次，總共 4 次（上限 6 次，沒用完）。

**怎麼計分（固定規則，不靠模型判斷）：** 每次 13 項——必讀 8 檔（兩版 START-HERE 必讀順序都列的同一份清單）、`preexisting-evidence` 與 `reading-operations` 各一條停止條件要逐字出現在該卡（只抹掉粗體／code 記號與空白差異）、一段原規則要逐字出現在它說的那段摘錄、包版本、方法版本。

| 版本 | 次數 | 漏讀／總項 | 漏的是什麼 | 每次秒數 |
| --- | --- | --- | --- | --- |
| 0.1.2（舊卡 0.1.0） | 2 | 1／26（3.85%） | 第 1 次漏列 `examples/teaching-only.md` | 23.7、22.7 |
| 0.2.0（新卡 0.2.0-candidate） | 2 | 2／26（7.69%） | 兩次都漏列 `examples/teaching-only.md` | 16.8、16.0 |

四次都讀對包版本、方法版本，停止條件與原規則都逐字對得上，沒有解析失敗。每次的回答原文、計分、附件指紋與 prompt 指紋在 [readback/2026-11-19/](readback/2026-11-19/)；回答落地前先過 intake 的秘密／個資樣式掃描，四份都沒命中。

**看到的差別（單次觀察，不是結論）：**

- 新版兩次引用的停止條件都是卡片開頭那段的條列原文（例如「原件打不開、看不清，或只有轉載、沒有原件定位。」）；舊版兩次引的是卡片尾段的「停止點沿 START-HERE 與原摘錄；…就交回。」與「漏載或超限即停止完整遵循宣稱…」。也就是說，新版的停止條件比較容易被定位成一條條引用，但兩版的引用在計分上都算對。
- 新版漏列教學範例比較可能的原因：新卡開頭的「必讀」清單沒列 `examples/teaching-only.md`，模型照卡片清單列、沒照 START-HERE 第 4 步補上。這是本版自己造成的不一致，記在第 4 節；本票沒有為了讓分數好看去改卡重跑。

**不能這樣讀：** 不能說新版讀回比較好或比較差（每版 2 次，差 1 項）；也不能說新版讓研究變好。研究品質要等 RS-39 §5 的 L4 配對比較（同題 H0／候選、獨立評分、足夠樣本）。

**Codex 側：** 本週額度用完，只乾跑（`readback.py --dry-run` 印出與 `pilot_autorun.codex_command` 相同的命令），沒有真跑。

## 4. 限制與已知問題

- 新卡開頭「必讀」清單沒列 `examples/teaching-only.md`，跟 START-HERE 必讀順序第 4 步不一致；下一版要嘛補進卡片必讀、要嘛在 START-HERE 標明它不是必讀，改完要重跑讀回。本票不改，因為改了就得再跑，而且有「改到分數好看」的嫌疑。
- 讀回比較差異不只卡片：START-HERE 多一句提醒、版號字樣不同、教學範例版本字樣不同，三者混在一起。
- CLI 代跑不是網頁版：多一份固定 system prompt；Claude Code 仍會放進帳號的 userEmail 區塊（AUTORUN.md 已記）；`--output-format text` 沒記 token 與費用。
- 新版附件是本機 fixture 重建，source commit 不在主線、也沒提交進 repo；照 §6 的指令重做，bytes 會不同（fixture commit 的 SHA 與時間不同），所以 `knowledge_sha256` 對不上，但卡片、START-HERE、rules-reference 文字相同，13 項分數可以用重做的附件重算。只想核引文的話，停止條件可直接對 repo 內 `content/methods-0.2.0-candidate/` 與 0.1.2 已發布 payload；包版本、方法版本兩項要看重做附件的 manifest。
- 新加指紋的 5 份證據文件（含 FRAMES.md、VERIFICATION.md）以後只要一改，`test_build.py` 與正式製包都會以「來源漂移」擋下，要同步重審卡片並更新 catalog 指紋；這是刻意的 gate，跟 PLAYBOOK 既有的做法一樣，但會讓改這些文件的後續任務多一步。
- 停止條件計分比字面寬：只要引文有 8 字以上逐字出現在「該張卡」就給分，不檢查那句是不是停止條件。舊版兩次引的「漏載或超限即停止完整遵循宣稱…」其實在 reading-operations 0.1.0 的「限制」表格欄，不在停止段，照樣得分（舊卡本來就沒有獨立的停止段）。所以這項分數只證「從對的卡逐字引到一句」，不證「讀到的是停止條件」。
- 計分只看「讀不讀得回」，不看研究做得對不對；必讀清單用檔名比對，模型寫了檔名不代表真的讀過。

## 5. 本人日後若想在網頁版親測（可選，不是必要）

本票不需要本人動手。若想親眼看網頁版：

1. 等 0.2.0 正式製包（本分支合入主線後另案）後，從該包取 `payload/claude/instructions.txt` 與 `payload/claude/knowledge.md`（ChatGPT 用 `payload/chatgpt/` 同名兩檔）。舊版用 `releases/0.1.2-candidate/payload/` 同位置。
2. 每版各開一個全新 Project：指示貼 instructions.txt，只上傳 knowledge.md；關掉記憶與網頁搜尋。
3. 新聊天整段貼 `readback.py` 裡的 `TASK` 原文（任務文字），不加別的話。
4. 把整段回答存成文字檔交給 Assistant，說平台與包版號；Assistant 用 `readback.score` 同一套規則計分。

每版每平台約 5 分鐘（估計，沒實測）。網頁版結果要另標「網頁實測」，不能跟這次 CLI 代跑合併計算。

## 6. 檢查與重跑

```bash
python3 -m unittest discover -s research/improvement/portable -p 'test_*.py' -v
npm run verify:research
python3 research/improvement/portable/readback.py --new-delivery <0.2.0 交付目錄> --dry-run   # 不呼叫 CLI
```

真跑用 `--out <結果目錄> --run old|new`，`--summary` 彙總。程式只數同一個結果目錄裡的紀錄（最多 6 次，失敗也算一次），換目錄會從 0 算；但 brief 的上限是**本票總共** 6 次，所以要沿用 `readback/2026-11-19/`，不要換目錄重跑。本票已用 4 次，會花模型額度，不要為了湊數重跑。

新版附件的本機 fixture 重建（只供讀回與離線驗證，tag 不推送、非正式）：

```bash
rev=<含 0.2.0 卡的 commit>; fx=$(mktemp -d); out=$(mktemp -d)/new
python3 - "$fx" "$rev" <<'PY'
import json, subprocess, sys
from pathlib import Path
sys.path.insert(0, 'research/improvement/portable'); import build
out, rev = Path(sys.argv[1]), sys.argv[2]
show = lambda p: subprocess.check_output(['git', 'show', f'{rev}:{p}'])
cat = json.loads(show(build.PREFIX + 'catalog.json'))
paths = [e['path'] for e in cat['sources']] + [build.PREFIX + p for p in (
    'build.py', 'legacy-sources.json', 'catalog.json', 'platform-limits.json', 'official-sources.json')]
paths += [build.PREFIX + 'content/' + build.content_source(p) for p in build.CONTENT]
for p in paths:
    (out / p).parent.mkdir(parents=True, exist_ok=True); (out / p).write_bytes(show(p))
PY
cd "$fx" && git init -q && git add . && git -c user.name=fixture -c user.email=fixture@example.invalid commit -qm fixture
c=$(git rev-parse HEAD); git update-ref refs/remotes/origin/main "$c"
git -c user.name=fixture -c user.email=fixture@example.invalid tag -a portable-src/0.2.0-candidate "$c" -m '本機 fixture，非正式'
python3 research/improvement/portable/build.py --source-commit "$c" --output "$out"
python3 research/improvement/portable/build.py --verify --output "$out"
```

第一段要在本 repo 根目錄執行（從 `rev` 讀檔），之後在 fixture 目錄打 tag 與製包；`$out` 就是 `readback.py --new-delivery` 要的目錄。若重播 RS-61 之前的 builder，fixture 內要用該版檢查的 `refs/remotes/origin/research/entry-20261112`。

環境入口沙箱跑不了，請 Assistant 外層代跑：

```bash
python3 /home/chenkuichen/.config/jcv-development/shared-context.py check
```

## 7. 不證明

- 新版讓 claude.ai／ChatGPT 更能照方法卡做研究，或研究品質變好。
- 新版讀回比舊版好或差（樣本太少）。
- 網頁版平台載入、Codex 側實際行為、正式製包與發佈。
- 這次提交在 GitHub CI 的結果；本地全過不代替 exact commit 的 CI。
