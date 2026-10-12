# Claude 跨模型最終複審：conversations／mac-self-media／mac-supporting-assets＋來源分支移除

- Reviewer：Claude Code（Opus 5.5），VM `jcv-code-dev`（`pwd -P`=`/home/chenkuichen/app/test`），2026-10-13(Tue) 05:00 +0800；shared-context check PASS rev13。
- Methodology：`static-diff`（完整程式 115 行）＋`vm-mock-apply`（/tmp 假資料跑 `--apply` 路徑）＋`vm-live-archive-sha`（真資料碟上的 supporting 封存）＋`github-native-readback`（只讀 `gh api`）。**我沒有在 Mac native 執行任何東西**；Mac 端的 lstat／dry-run／launchd／crontab／lsof 一律是主責的 native receipt，我只核對 receipt 彼此一致、且與 VM／GitHub 上的 bytes 相符。
- 先前已獨立做過的全量 archive stream 驗證（430／20343／27744 entries、missing 0、mismatch 0）本輪不重跑。
- 沒讀任何對話內容或憑證；只比 path／size／hash。

## 結論：三個 scope 都 GO，來源分支移除 GO

| scope | 可刪 entries | logical bytes | manifest sha256 | approved paths sha256 |
|---|---|---|---|---|
| conversations | 427 | 9,646,501,453 | `fb2dd49b…54fc` | `012b0648…2cdd` |
| mac-self-media | 7321 | 2,503,587,777 | `f0ec47b9…1745` | `47ba025c…5b2d` |
| mac-supporting-assets | 185 | 466,029,293 | `349369ed…dd7d` | `8ce275e1…949e` |

三個 scope 共用同一支程式，script sha256 `12f5402a2e7f9c5a8f7ed460ccd97bf4788d0505131530932fb101da723b2567`（我對 packet 內 `script` 字串重算相同）。每個 scope 的 `candidate-paths.txt` 是唯一可刪 allowlist；程式遇到不在清單裡的候選會直接中止，不會跳過繼續刪。

## 先前條件逐點對帳

### conversations（C1–C6）
- **C1 已補齊**：`conversations/archive-verification.json`＝`ok:true`、430／430、`missing`／`errors` 皆空、manifest `fb2dd49b…`、archive `d4c3ea50…`、9,819,104,103 bytes，與 `archive-upload.json` 及 VM 上 manifest 檔重算的 sha 相同。
- **C2 已補齊**：record 在 private `qw2811569/jcv-self-media`，commit `11be6bed614d1ac130e0962e56ba977d2998c752`（＝分支 head）。4 個 blob 我逐一讀回：git blob sha、sha256、bytes 都等於 record；`conversations-file-manifest.json.gz` 解壓後 sha256＝VM manifest；`conversations-archive-verification.json`＝VM 版；`RECONNECT.md` sha256 `e1522a42…`＝Mac 本機那份（`protected-before-final.json`）。只有 metadata，沒有對話內容。
- **C3 已補齊**：conversations 每檔 unlink 前對 exact path 跑 `/usr/sbin/lsof -nP -Fn <path>`，有輸出就標 `became-open`，stderr 非空就中止。mock 實證：假 lsof 只對 exact path 回報開啟時（`+D` 目錄掃描看不到），那一檔仍被留下（`became-open:1`），其他照刪。
- **C4 已補齊**：`touched-this-month` 用 `datetime(2026,10,1,tzinfo=ZoneInfo('Asia/Taipei'))`。mock 邊界：mtime 剛好 10-01 00:00 +0800 的檔保留，09-30 23:59 的檔刪。native dry-run 保留的正是我上輪點名的 3 檔（6,203,010,793 bytes），其餘 427 檔 mtime 全部早於 10 月。
- **C5 已補齊**：apply 前透過 SSH 在 VM 上 `findmnt --target`，必須以 `/mnt/data ` 開頭，再整檔讀 sha256＋size，必須等於 verification。我在 VM 上用同一段程式碼讀真的 supporting 封存：`/mnt/data /dev/sdb`、806,075,125 bytes、`10f958b0…85ae`，相符。mock 四種失敗（ssh 不通、封存不在資料碟、sha 不符、review／清單被改）都在刪任何檔之前中止。
- **C6 已補齊（依主責 receipt）**：native dry-run `applied:false`、eligible 427、touched-this-month 3、open 0、changed 0；plan 裡的 path 順序＝manifest，eligible 集合＝`candidate-paths.txt`。

### self-media（B1／B2／B4）
- **B1 已補齊**：`node_modules` 判斷排在 lecture／tracked／副檔名之前，整棵保留（829 entries，含 d2 的 symlink）。candidate 裡 node_modules 0 筆。
- **B2 已補齊（依主責 receipt）**：`native-consumer-final.json` 命中 11 個 plist，10 個 Podcast 已 `loaded:false`（`podcast-launchd-retired.json`：bootout／disable rc 皆 0，原 plist 有 VM 備份），唯一非 Podcast 是 `com.jiucai.course-preview`（working dir 在 `lecture/新手投資講座`），處置是整棵 `docs/self-media/lecture/` 排除（4143 entries），不退役服務；crontab 命中 0。`ai.openclaw.gateway` 不在命中清單，依 receipt 它沒引用這些路徑。
- **subset 核對**：self-media 的 7321 筆＝我上輪 after-B1 清單（9849）扣掉 2528 個 lecture 檔，沒有任何新增路徑、沒有其他差異。supporting 的 185 筆與上輪清單逐行相同（同 sha）。
- **B3（上輪不擋）也已補齊**：程式綁 `archive-upload.json` 的 sha／bytes，再加 VM 即時讀檔。
- **B4 已補齊**：8 個 metadata 檔在 private `jcv-self-media` commit `5568b301…`，我逐 blob 讀回 8／8 相同，兩份 manifest 解壓 sha＝VM manifest，batch1 manifest 解壓 sha `7b86b17e…`＝上輪紀錄。分支相對 main 是 ahead 2／behind 0，merge base＝main head `a4a6e489…`，所以 main 沒被動到；兩個 commit 只新增 `docs/archives/mac-local/2026-10-12/` 底下的檔。

## 程式 static-diff：這輪新差異

- exact-path lsof、10 月 cutoff、apply 前 VM 實查：見 C3／C4／C5。
- **journal**：每檔 unlink 前寫 `unlink-intent`、後寫 `unlinked`，每行 flush＋fsync。mock 看到 `start → (intent, unlinked)×3 → complete`。中途中止也能從 journal 知道刪到哪裡（上輪 R1）。
- **四個 SHA 綁定**：`cross-model-review.json` 的 `manifestSha256`、`scriptSha256`（程式檔本身）、`approvedPathsSha256`（`approved-paths.txt` bytes）、`reviewSha256`（`claude-review.md` bytes）任一不符就中止。mock 改 review 一個空白或清單多一行，都在刪檔前擋下。
- `archive-verification` 也檢查 `missing`／`errors` 為空（上輪 R2）。

## 來源分支移除：GO

- 目前狀態（只讀查）：`portfolio-dashboard` 為 private；`refs/heads/archive/mac-repo-cleanup-20261012` head＝`e78f5bb807733e2f2e74b27baab19181088cdb7d`；分支上只有我們 3 個 commit（`5425f08c`、`e8fd048f`、`e78f5bb8`），檔案只有那 8 個 metadata，blob sha 與 jcv-self-media 的 8 個逐一相同；沒有任何 PR（open 或 closed）用這個分支，3 個 commit 也沒有關聯 PR；`archive/` 底下只有這一個 ref；唯一 tag 指向 `598fe587…`，不是這幾個 commit；`origin/main` 沒有任何檔提到這些 SHA 或分支名。
- 簽的範圍：只刪這一個 ref，刪前比對 expected head `e78f5bb8…`；不動 main、其他 ref、visibility；不 rewrite、不 GC。
- 執行方式：用 `git push --force-with-lease=refs/heads/archive/mac-repo-cleanup-20261012:e78f5bb807733e2f2e74b27baab19181088cdb7d origin :refs/heads/archive/mac-repo-cleanup-20261012`，這樣「核對 head」跟「刪除」在 GitHub 端是同一步，head 不對就整個被拒。刪後要讀回該 ref，確認是 404。

## 不擋、但寫進交接

- **刪 ref 不等於刪物件**：ref 刪掉後，那 3 個 commit 在 GitHub 上仍可能用完整 SHA 讀到，直到 GitHub 自己清掉。這次移除確實降低曝光（沒有 ref、沒有 PR、main 也沒提到 SHA）；但 repo 若要轉公開，public-audit 要寫上這點，要不要請 GitHub Support 清除快取由那時決定。
- **SSH wrapper 傳參**：apply 前的 VM 實查是用 `~/.local/bin/jcv-code-dev python3 -c <多行程式> <path>` 跑。若 wrapper 只是 `ssh host "$@"`，ssh 會把參數拼成一行字串交給遠端 shell 重新拆，多行程式會壞掉。這個結果是**安全**的：程式會在刪任何檔前中止（`fresh VM archive check failed`），只是要改成用 stdin 傳程式（`python3 - <path>`）再跑。我在 VM 上只驗了遠端那半段，Mac 的 wrapper 我看不到。
- **self-media／supporting 的開檔檢查仍是 15 秒快取**（只有 conversations 改成逐檔 lsof）。這兩批的寫入者已排除（Podcast 已退役、lecture 整棵保留、supporting 只刪 ux-* 截圖），而且 unlink 前還有一次 inode／mtime／size 比對，所以可接受。
- **course-preview** 的 receipt 只記 working dir，沒記 ProgramArguments，VM 上也沒有它的 plist 備份。它目前 `loaded:false`；本人若重新打開它而缺檔，從 self-media 封存還原。
- **執行時的檔名**：程式讀的是每個 scope 目錄下的 `approved-paths.txt`、`claude-review.md`、`cross-model-review.json`。分別要從 `candidate-paths.txt`、本檔、`final-review-signature.json` 的對應 scope **逐 byte 複製**；任何換行或排版差異都會讓 SHA 不符而中止（fail-closed，不會誤刪）。程式檔本身也要與 packet 的 `script` 字串逐 byte 相同（無額外結尾換行）。
- 還原限制照上輪：只有 VM `/mnt/data` 一份內容副本（pd-standard 單碟，未見 snapshot）、重開機掛載未驗、tar.gz 取單檔要從頭串流。

## mock 證據（/tmp，跑完即可刪）

`/tmp/claude-final-review-mock/run/prog.py` 是 packet 程式只把 `/usr/sbin/lsof` 和 SSH wrapper 路徑換成假的（diff 還原後與原程式相同，共 3 處替換）。九個情境：

| 情境 | 結果 |
|---|---|
| dry-run | rc 0，不刪、不開 journal |
| happy | 刪 3，保留 10-01 00:00 那檔；journal 完整 |
| 候選不在 allowlist | `candidate not approved`，中止 |
| exact path 被開著 | 該檔 `became-open` 保留，其他照刪 |
| review.md 被改 | `review changed`，0 刪 |
| allowlist 被改 | `approved path list changed`，0 刪 |
| ssh 不通 | `fresh VM archive check failed`，0 刪 |
| 封存不在資料碟 | `archive data disk not mounted`，0 刪 |
| VM 封存 sha 不符 | `VM archive drift`，0 刪 |
