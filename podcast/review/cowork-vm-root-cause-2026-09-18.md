# Cowork VM 根因與免中斷方案｜2026-09-18

## 結論先行

這次不是「專案程式只能在 VM 跑」，而是 Cowork Desktop 的 `device_bash` 需要它自己的隔離 Linux VM；本機 podcast 的 Node／Python、圖卡、檢查器與 Claude Code CLI 都不需要這個 VM。VM 故障是真故障，但把它當成整個 Podcast 的唯一主筆入口，是流程設計錯誤。

VM 也不是應由我們手動刪除重裝的專案元件。Claude App 會管理映像、版本雜湊、warm bundle、`sessiondata.img` 與網路設定。手動刪除整個 `vm_bundles` 可能破壞 session 狀態，也不能繞過下載前的空間檢查。

## 已核對的本機證據

### 失敗根因

`/Users/chenkuichen/Library/Logs/Claude/cowork_vm_node.log` 曾記錄：

```text
rootfs.img version mismatch: have=2a762adf..., want=882518393...（不同時間點反覆出現）
Insufficient disk space: have 13.6 GB, need 16.1 GB（首次失敗；後續也曾量到 13.0 GB）
Startup failed: ... Insufficient disk space for Cowork VM install
```

因此 9/16–9/17 的阻塞是「新映像與舊映像不一致，加上下載／準備階段的空間門檻不足」，不是 podcast repo 的 import 或資料格式錯誤。9/17 後可用空間一度降到 4.0–12.4 GB，仍小於完整下載所需的 16.1 GB。

### App 已自行完成受驗證的元件替換

同一份日誌的 2026-09-18 05:00–05:02 連續紀錄顯示，App 找到新版 warm bundle 後，依元件逐一：

```text
Deleting old rootfs.img to free disk space
Promoting warm file rootfs.img ... checksum validated
Deleting old vmlinuz to free disk space
Deleting old initrd to free disk space
Deleting old initrd-micro to free disk space
All files ready ...
Startup complete
API reachability: REACHABLE
```

所以「為什麼不刪舊的」的答案是：它已經在有新版可驗證接手時替我們刪了；失敗期間不是缺少刪除動作，而是完整下載／解壓所需的空間與 warm bundle 就緒時序。手動先刪 `rootfs.img` **不是必要修法**；它可能移除目前可回退的元件，但日誌本身沒有證明手動刪除一定會造成損壞，因此只把這點列為風險，不當成已驗事實。

目前只證明 App 日誌完成啟動與 API reachable；`device_bash` 的 Cowork 端到端成功仍要由原生工具實際回傳，不能用日誌冒充。

## 與 Claude 的互審結論

Claude Code 的第二讀與既有 repo 證據收斂出三個邊界：

1. 口吻與編輯品味已落在詞庫、回看規範、裁決檔、研究 brief 與 gate，不住在 VM 裡；因此 VM 不應是保留這些成果的理由。
2. 週五本機 Claude Code 主筆路徑已接好，Cowork 週五不得取 writer guard 或寫 staged／review；週五不做原生 Artifact，故不依賴 VM。
3. 週三目前仍把原生 Artifact 更新列在 Cowork 契約裡；那是「原生 Artifact 能力」依賴，不是「Podcast 程式執行」依賴。腳本、研究包與圖卡可先與 Artifact 分離，Artifact 失敗應保持 `pending native artifact` 而不阻擋錄音。

## 現在的實際狀態

- 本機週三／週五主筆 LaunchAgent：`com.jiucai.podcast.author`，兩個時段各有 16:30／18:30 補跑，已載入；主筆使用 `scripts/launch-claude.sh --local`。
- `tools/lib/podcast-author-policy.mjs` 已把 2026-09-18 起的週五、2026-09-23 起的下一個週三導向 `claude-code`；Cowork 不再是這兩個時段的寫入者。
- 週三原生 Artifact 的固定 ID 與 private/readback 契約仍在 `wednesday-artifact.md`；它是獨立後置 lane，不能把排程已載入誤報成下一次自然執行已完成。
- 2026-09-18 05:01:54 的 VM 啟動成功不等於今後永遠不會因磁碟再次阻塞；本次於 14:32 CST 重測 `df -h`，根目錄與 Data volume 都只剩 **2.7 GiB**，低於下一次完整新版映像可能需要的 16.1 GiB。這是後續 VM 可能再次失敗的獨立風險，不是 Podcast 主筆鏈的阻塞。
 只讀盤點顯示可先由本人確認的候選大戶是 `~/Downloads` 4.4 GiB、`~/.vscode-server` 6.0 GiB、`~/.cache/huggingface` 5.0 GiB 與 `~/.cache/codex-runtimes` 1.6 GiB；本輪沒有刪除，避免把開發環境或模型快取當成可任意清理的垃圾。

## 已採用的解法與未完成項

### 已採用

- 週五主筆改走本機 Claude Code，保留 Cowork 作唯讀回報，不靠 VM 故障當雙寫保護。
- 圖卡與交付 consumer 與主筆分離；模型自審、Codex 跨模型反證、另一 Claude session 第二讀各自留證。
- VM 更新只由 Claude App 管理；不手動刪 `vm_bundles`、不刪整個 Application Support、不重開機作為假修復。

### 本輪已接上的工程修復

為了讓週三也不因 VM 中斷，已把 `podcastAuthorRole`、本機 author job 與 LaunchAgent 擴為 `wed`／`fri`，並把 Artifact 改成可獨立失敗的後置 lane：

1. 週三研究、口播稿、標題敘述、self-review、圖卡走本機 Claude Code／既有 Code gate。
2. 原生 Artifact 仍以同一份 private Artifact 更新；能用就更新並讀回，不能用就明列 `pending native artifact`，不阻擋腳本、圖卡或錄音。
3. 已擴充測試覆蓋下一個週三 exact episode、錯日期、已錄保護、雙 writer、週三不產 Friday 事件檔與 18:30 補跑；完成一次自然排程後才把「週三已解耦」標為已驗證。

## Claude 2026-09-18 反證與本輪修復

Claude Code 讀取 current workflow、author runner、guard、LaunchAgent 與 VM 日誌後，確認主筆鏈沒有 `device_bash`／`cowork_vm`／`vm_bundles` 依賴；唯一仍需原生能力的是週三 Artifact 後置 lane。它另外找出兩個真缺口：

1. 原先 author runner 在 `acquireGuard` 前沒有處理 `INPUT_BLOCKED`。若 15:30 尚未建立 `ep<N>/cowork/`，16:30 會因 guard 缺目錄直接 exit 2，沒有 `WAITING_SOURCE` 收據。現已把等待分支移到取鎖前，並新增缺目錄測試。
2. Cowork 被擋的 guard 訊息原本寫死「週五」。現已依 registry 的 `slot_type` 動態回報週三／週五。

Claude 第二讀又找出兩個需要補上的競態，已一併修正：

3. 16:30 的主筆若跨到 18:30 仍在執行，不能因 `sameWindow` 為 false 就被缺料分支靜音成 `WAITING_SOURCE`。現在只要 durable state 是 `AUTHORING` 且 process group 仍活著，就優先回報 `AUTHOR_GROUP_ALIVE`；新增真 OS 子程序的跨 window 回歸測試。
4. `WRITING_BINDING_BLOCKED` 不是原料尚未抵達，不能在取 guard 前早退；它現在會進入 guard 內寫入 `WAITING_SOURCE` 收據並釋放本輪 guard。只有 `INPUT_BLOCKED` 才在取 guard 前等待，避免丟失寫作綁定缺口。

Claude 第二讀再抓到兩個邊界，已補上：

5. 上一輪若已落成 `AUTHOR_GROUP_ALIVE`，不能只檢查 `AUTHORING`；否則人工核對後暫時釋放鎖，仍可能重叫模型。現在 `AUTHORING`、`AUTHOR_GROUP_ALIVE`、`PREPARING` 都先驗 process group，並以真 OS 子程序測試「跨 window 不重叫」。
6. `writing prepare` 現在透過 `onSpawn` 把 `pid/pgid` 寫入 `PREPARING` state。父程序被中斷時，下一 tick 不再只靠鎖猜測，而能回報活著或中斷的準確狀態；主筆、prepare 兩條路都保持 fail-closed。

此外，author runner 的自動對帳訊息改寫入 durable `state.steps`，CLI 結果改成單行 JSON；`author.out.log` 不再被裸 `console.log` 插入多行文字，方便排程後機器對帳。這不改對帳語意，只改善可觀測性。

修復後 focused tests：`run-podcast-author-job.test.mjs`＋`cowork-session-guard.test.mjs` = **60/60 pass**。今天 14:31 尚未到 15:30 原料與 16:30 主筆時段，故尚未宣稱自然排程成功；今日稍後須以本機 log／state／staged 檔案實證。

本輪後重跑 `npm run test:podcast-runtime`：**393 tests / 393 pass / 0 fail**。原先唯一失敗的課程 roadmap fixture 已以文件根因修復：在課程研究章節補上實際全市場觀察器入口 `market-observer.html`；沒有修改斷言、沒有用 skip 或放寬條件掩蓋。當前 roadmap SHA 為 `4287e7d3fb6876508d6890a641e526176aa6c267e55d9b6272a5457eddec81aa`（40,388 bytes）。

目前不能把「程式測試通過」冒充「週三自然排程已成功」；但從下一個正常週三起，VM 已不再是 Podcast 主筆、圖卡或錄音的唯一修復路徑。

## Claude 第二讀後的正式路徑修復（2026-09-18 15:04 CST）

第二讀另外指出的三個工程缺口已落地，且不是只改說明：

- `tools/run-podcast-author-job.mjs` 在 `acquireGuard` 前先建立 durable state 目錄；磁碟滿或目錄建立失敗不會留下無 token 可回收的殘鎖。`GUARD_BUSY` 現在回傳 `lock_dir` 與明確 `next_action`，CLI 也會以非零狀態交給 launchd。
- `tools/run-podcast-inbox-job.mjs` 的兩個正式取鎖點都明示 `actor: 'cowork'`，不再依 acquire 預設值繞過主筆角色邊界。週五事件檔測試改用明示 actor 的測試鎖，保留事件檔真驗收，不放寬正式政策。
- 上述四個正式 runner／測試檔原本在正式 `podcast/tools/` 路徑缺失，導致 launchd 18:30 只留下 `MODULE_NOT_FOUND`；已從 Claude 第二讀使用的同版工作檔恢復到正式路徑。這不是以測試綠燈掩蓋缺檔，而是補回排程實際呼叫的入口。

實際 SHA／bytes：

```text
run-podcast-author-job.mjs       33010  67bb84a30444cb63ad572767ffe980c8c6d60554ff657206c9ae90a8690f3832
run-podcast-author-job.test.mjs  30359  090bf3bef7004dc4f9a9729a31c593a91f7816f3fb092d273e350029d3b20565
run-podcast-inbox-job.mjs        41141  d354bf865d0f476f0afd2c7cd7727a9395584d7159ba9fbf0cc8e03313358698
run-podcast-inbox-job.test.mjs   33581  a6b82c332af1f5a72cbf3184a0070fccedb91db3d8c6ad156f658b1c9c0008de
```

驗證收據：

```text
node --test tools/run-podcast-author-job.test.mjs tools/run-podcast-inbox-job.test.mjs
→ tests 48 / pass 48 / fail 0

npm run test:podcast-runtime
→ tests 394 / pass 394 / fail 0

node tools/run-podcast-author-job.mjs
→ status NOT_DUE, episode ep56, slot fri, author_role claude-code, exit 0
```

排程在 2026-09-18 14:40 前的舊失敗確實是正式入口缺檔；恢復後的手動唯讀 smoke test 已能載入同一入口。今日 16:30／18:30 的自然排程尚未發生，故尚不能把上述測試或 smoke test 宣稱成自然排程成品。

磁碟仍是獨立環境風險：`/System/Volumes/Data` 目前只剩約 1.8 GiB，`/private/tmp/claude-501` 約 12 GiB 且有活躍 Claude session。沒有確認到可安全回收的子目錄前，不刪整個目錄、不刪 Claude VM bundle；清理需另列精確候選並先確認無程序開啟。

## 回歸計數更正（2026-09-18 15:12 CST）

上一節的 393／394 是在正式 runner 檔案被外部工作區整理移出前後的中間收據，不能作為目前回歸基準。已將四個正式 runner／測試檔加入 self-media 暫存索引，並把 `run-podcast-inbox-job.test.mjs` 接入 `test:podcast-runtime`。最新實跑為：

```text
npm run test:podcast-runtime
→ tests 409 / pass 409 / fail 0

node --test tools/run-podcast-author-job.test.mjs tools/run-podcast-inbox-job.test.mjs
→ tests 48 / pass 48 / fail 0
```

四個檔案仍在正式路徑，SHA／bytes 與上一節相同；後續以 409/409 為準。這個索引動作不代表已 commit 或推送，保留給專案維護者檢視。

同日以實際 LaunchAgent 入口補做唯讀 smoke test：

```text
launchctl kickstart -k gui/501/com.jiucai.podcast.author
→ kickstart_exit:0
→ author.out.log 新增 ep56 / fri / claude-code / status NOT_DUE
```

這證明 LaunchAgent 已能載入正式 runner；舊 `author.err.log` 尾端仍可看到前一輪缺檔留下的 `MODULE_NOT_FOUND`，不是這次 smoke test 的新輸出。16:30／18:30 真正窗口仍待自然排程，不能用這次未到時段測試冒充成品。

## 流程文件矛盾清除（2026-09-18 15:20 CST）

Claude 的只讀複審已指出兩個「程式已換主筆、文件仍寫 Cowork」的風險；Codex 再對整份 current workflow 逐行搜尋，另外找到同類舊分工段落。已修正 `cowork-workflow.md` 的 current 說明，沒有改歷史紀錄：

- 歷史 2026-09-10／2026-09-12 分工明確標為歷史，現在的主筆改為本機 Claude Code。
- 主流程圖、週五事件檔、研究 PDF 閱讀者、寫稿／自審、交付 consumer、Notion 交接與錄前順序全部改成同一條：本機 Claude Code 主筆 → Codex 跨模型反證＋Claude 第二讀 → Codex 交付／Notion；Cowork 唯讀回報。
- VM 不再是研究、寫稿、原料 prepare、check 或圖卡的依賴；Artifact 保留獨立後置 lane。

本次檔案收據：

```text
cowork-workflow.md 61438 bytes
sha256 53e89d9204916d7a2bf8cda61688f7be070751a8fc83cf78d4498748bf595eb0
```

修文後回歸重新實跑：

```text
npm run test:podcast-runtime
→ tests 409 / pass 409 / fail 0 / exit 0
```

這只證明目前 runner、gate 與 fixture 回歸全綠；今日 16:30／18:30 的自然排程尚未發生，仍須另取實際收據，不能用測試或 smoke test 代稱自然交付。

## 目前窗口狀態（2026-09-18 15:23 CST）

再次以當機讀回確認：`com.jiucai.podcast.author` 已由 launchd 載入，`last exit code=0`；author log 最新仍是 `ep56 / fri / claude-code / NOT_DUE`，而 `ep56/` 尚無 `brief.research.json`、`staged/` 或 author state。這是正確的未到窗口狀態，不是缺件失敗。16:30／18:30 之後必須再讀一次自然執行收據，才可判定無人值守交付。

## 本輪最後的主筆邊界清理（2026-09-18 15:40 CST）

又檢查一次現行 producer 與 brief consumer，發現研究 PDF 收據仍把閱讀者寫成 Cowork；
這不是歷史說明，而是會被下一輪讀到的 warning。已改為「本機 Claude Code 主筆」，並同步更新
`collect-research-documents.test.mjs` 的斷言。歷史 review／相容性測試中的 Cowork 字樣保留，
不把歷史回放改寫成現行分工。

本輪修正後：

```text
npm run test:podcast-runtime
→ tests 409 / pass 409 / fail 0 / exit 0
```

目前與主筆邊界直接相關的檔案收據：

```text
tools/build-cowork-brief.mjs              39a32ba686281bea59520876863a193dab24f015d2d035ee561d6436eb62e8f4
tools/build-cowork-brief.test.mjs         1f05f0d8915038533eee4e5806049f98dc208e6c07081c3eeb6a912d644cb695
tools/cowork-brief.schema.json            94ca98f6d0026004359f55c354b880142b19f1835e0cd26925e4bb8a23592305
tools/vendor/cowork-brief-validator.mjs   5ec9e1ea4467017aa6ff593249d654f517b47cea84704daf9ae2d76bed13a97d
tools/collect-research-documents.mjs      0d16060021f003b3925b4751ac745b0bd8eac8ca6b26461d850ad62a91d7485e
tools/collect-research-documents.test.mjs 5a4b69f1b73f960b8a5b2fe9384e8b21cc25c133b40778a143228da5fdf568b2
tools/run-podcast-author-job.mjs          2e09826cfd99bacdd3cbfc951ba2a587f788aa08fb157f03fa94dee353266321
tools/run-podcast-inbox-job.mjs           d354bf865d0f476f0afd2c7cd7727a9395584d7159ba9fbf0cc8e03313358698
cowork-workflow.md                        53e89d9204916d7a2bf8cda61688f7be070751a8fc83cf78d4498748bf595eb0
```

目前時間 15:39 CST，`ep56/fri` 仍是 `NOT_DUE`，LaunchAgent 已載入但今日 16:30／18:30
自然窗口尚未發生；因此沒有把測試或 kickstart smoke test 冒充成無人值守成功。

## VM 名稱殘留再清理（2026-09-18 15:45 CST）

為避免未來維護者把歷史掛載條件誤認成現行主筆依賴，又修正兩個只影響說明、不改行為的
現行註解：`build-cowork-brief.mjs` 的 writing producer 改指向本機 author runner，
`check-cowork-brief.mjs` 不再把 consumer 綁死為 Cowork VM。帶有真實歷史回放意義的測試註解、
GCP publisher 的 `--vm` 與相容性分支保留，避免混淆兩種 VM。

修正後再次實跑：

```text
npm run test:podcast-runtime
→ tests 409 / pass 409 / fail 0 / exit 0
```

15:45 CST 再查仍未到 16:30；LaunchAgent `last exit code=0`，author state 最新仍為
`ep56 / fri / claude-code / NOT_DUE`。因此自然排程成品仍待窗口後的真實檔案與 log 收據，
不以舊 `author.err.log` 的歷史 `MODULE_NOT_FOUND` 當成新失敗。

同時保留 VM 問題的直接證據：`cowork_vm_node.log` 9/18 05:00:56 記錄
`Deleting old rootfs.img to free disk space`，05:01:49 checksum validated，05:01:54
`Startup complete`，05:01:56 `API reachability: REACHABLE`；這證明「沒有刪舊檔」的假設不成立。
目前 bundle 的 `rootfs.img` 約 9.7G、`sessiondata.img` 約 153M，Data 卷只剩約 1.7G。
所以安全結論是：讓 Claude Desktop 自己完成版本切換；不要在活躍程序下手刪目前 bundle，
Podcast 主流程則繼續走本機 author runner，不再把 VM 當必要條件。

15:48 CST 的唯讀實跑：`node tools/run-podcast-author-job.mjs --check` 回
`ep56 / fri / claude-code / due:false / NOT_STARTED`；以固定的 2026-09-18 16:40
台北時間做 `check:true` 測試則回 `window:16:30 / due:true`，且沒有寫入 state 或 staged。
這驗證了窗口判定與寫入者角色，不把模擬時間當成自然排程收據。
