# EP55 盤後交接診斷

觀察時間：2026-09-16(Wed) 17:09–17:11 Asia/Taipei。只讀診斷，未執行 collector／prepare／LLM／狀態寫入，未改程式。以下檔案皆相對 `docs/self-media/podcast/`。

## 結論

16:02 的直接失敗是 TWSE 當日 T86 尚未公布；17:09:59 官方 T86 已有同日 1,319 列、TPEx dailyTrade 已有同日 886 列，該缺件現在已消失。最小恢復是沿既有 `post-close-trigger.sh` 補跑，或讓已載入的 17:30／18:00 排程補跑；不能為了接續課程 brief 改假 READY、單跑 prepare，或將 recording fallback pack 改名為 full pack。

另有結構性延遲：週三 raw-first 在 recording lane **之前**依現行契約強制產 full market-pack。因此雖然同輪的 postclose intake 已具備當日價格＋前日法人，正式研究交接仍被當日完整法人擋住。這不是 renderer 或圖卡倒灌，且不是單加 `--recording` 就能正確修復：週三 consumer 實際要求 full canonical。今天的恢復不需修改此契約；若要未來於 15–16 點完成交接，需獨立修正 producer/consumer/brief/checker 的同一資料口徑，而非繞過驗證。

## 根因與精確路徑

- `tools/collect-editorial-intake.mjs:459–478`：已有 postclose delta 時 ALREADY_EXISTS，不覆寫；首建收集使用 `--recording`。16:01 log 反證已成立：`price_as_of=2026-09-16 institutional_as_of=2026-09-15` 的 recording market pack PASS，族群榜也 PASS，產出 `ep55/editorial-intake.postclose-delta.json`。
- `tools/post-close-trigger.sh:378–383`：下一步再次呼叫 `collect-market-pack.mjs --episode ... --week ...`，沒有 `--recording`，再 default full checker/promote。
- `tools/collect-market-pack.mjs:70–75`：recording 是明示 opt-in；full release pack 不得放寬法人。
- `tools/collect-market-pack.mjs:677–683`：任一收集錯誤退出 1，不產 pack。16:02:25 最新 witness 的 phase=`market-pack-collect`、status=`BLOCKED`、recording/release/evaluation exit 全為 -1。
- `tools/post-close-trigger.sh:417–439`：先 `wednesday_intake_and_raw`，通過後才呼叫 `run-slot --lane recording`，所以 16:02 時 recording 尚未執行，非 recording 執行失敗。
- `tools/build-cowork-brief.mjs:1242–1251`：週三 required input 為 `ep55/market-pack.json` 和 `ep55/sector-board.json`。Friday 才有 deferred_release disposition，不能把 Friday 行為直接套週三。
- `tools/post-close-trigger.sh:278–283`：重試也用 full checker。`tools/check-market-pack.mjs:210–211` 明擋把 fallback pack 當 full pack，避免法人日期混淆。
- `cowork-workflow.md` 的程式交原料段落，以及 `tools/com.jiucai.podcast.postclose.plist`：既有 16:00、17:30、18:00 補跑；這是已設計可恢復的官方資料未齊情境。

## 本輪官方可用性 probe

直接 HTTPS、無 token、無本機資料變更：

| 台灣時間 | 原件 | 回傳日期 | 結果 |
|---|---|---|---|
| 2026-09-16(Wed) 17:09:59.011 | TWSE `/rwd/zh/fund/T86?date=20260916&selectType=ALLBUT0999&response=json` | 20260916 | stat OK，19 欄，1,319 列 |
| 2026-09-16(Wed) 17:09:59.547 | TPEx `/www/zh-tw/insti/dailyTrade?date=115%2F09%2F16&type=Daily&response=json` | 20260916；table 115/09/16 | stat ok，三大法人買賣明細 886 列 |

此 probe 只證明原件現已發布；沒有替代 collector 的雙源／欄位／金額對帳，不宣稱完整 pipeline 已通過。

## 並行與既有檔案

- registry active=`ep55`，air_date=`2026-09-16`，slot=`wed`，status=`in_production`。
- `ep55/cowork/` 不存在，故沒有 brief、staged 或 session guard。已存在 preclose、postclose-delta、原件及週二每週對帳單，均應沿原 bytes。
- `ps` 唯讀篩選 post-close-trigger、collect-market-pack、collect-editorial-intake、prepare-cowork-materials、run-cowork-handoff：17:10 未見並行程序。
- `launchctl print gui/<uid>/com.jiucai.podcast.postclose`：loaded、state=not running、runs=4、last exit code=1。安裝中的 plist 與 repo 所列補跑格一致。
- snapshot 只代表觀察時刻；正常補跑仍必須使用 OS producer lock，不能靠 mtime／刪鎖檔搶占。`tools/post-close-trigger.sh:36–52` 已提供 lockf/flock 非阻塞整輪保護。

## 既有 recovery 命令與副作用

在 repository root 執行：

```bash
/bin/bash docs/self-media/podcast/tools/post-close-trigger.sh /Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/node
```

這不是唯讀命令。成功路徑會收缺的完整市場原件，check/promote full market-pack 與 sector-board、驗既有對帳單、跑 recording lane、strategy-evaluation-loop、寫 post-close witness、prepare/check research brief 與交接回執。缺的 research 補件可能包含財報與 PDF 抓取，需要網路且可能耗時；不直接呼叫 Cowork 模型、不發布 Notion、不 commit/push。**但 EP55+ 的 research prepare 會自動發布共用研究到 remote storage，詳見下方更正；不能概括成無遠端發布副作用。** 失敗會寫 BLOCKED witness 和告警。

- 已存在 delta 由 collector 自行 ALREADY_EXISTS，保留 16:01 snapshot，不能把 17:10 法人回填進原 snapshot。
- 若補跑前另一輪已生成合法 witness＋brief，`resolve_raw_first_mode`（293–318 起）會改為唯讀重驗，不重新換來源；已有 staged／brief 但 witness 異常會停下保留版本。
- 若與 17:30 排程重疊，整輪 lock 讓後進者 BUSY 退出，不得刪 lock 重跑。
- 純查目前交接可另用 `node tools/run-cowork-handoff.mjs --episode ep55 --phase writing --mode status`，但它不恢復 raw-first 來源。

本子任務至此完成；recovery 是否實際執行及新結果由主責確認，不能將本診斷報告當成交付已完成的 receipt。


## 17:14 後更正：research prepare 有遠端共用研究發布副作用

先前診斷未列出 remote publish，屬我的副作用盤點不完整。主責實際補跑後已由 log 證實，此處明確更正，不把它當純本地 recovery。

- `tools/run-cowork-handoff.mjs:206–208`：研究原件 prepare 後，EP55+ 非 replay 自動呼叫 `prepare-shared-research.mjs --episode ep55 --write --publish`。
- `tools/prepare-shared-research.mjs:23–30`：先写 local immutable versions、episode snapshot、latest；`:33–43` 重建本地產業地圖 generated JS/source packet。
- 同檔 `:100–105` 讀 `data/shared-research/publication-authorization.json`，目前 enabled=true，scope=`shared-research-projection-only`，理由記錄 2026-09-13 本人已授權此 target 的內部研究投影。這份授權不代表可發布私人持倉／音檔／credentials。
- 同檔 `:46–58` 透過 workspace `scripts/publish-shared-research.mjs --packet <snapshot> --vm`；根 publisher `:120–129` 走 SSH 呼叫現行 release，`:142–143` 的遠端葉會呼叫 shared research store 發布函式，寫 immutable packet 與 latest pointer。
- 本次 receipt：source_sha=`08a8ad288aa7292c027e3f40f19f553f85e397e596ac2f007008add63a8250a7`；`PUBLISHED_REMOTE`；key=`shared-knowledge/08a8ad288aa7292c027e3f40f19f553f85e397e596ac2f007008add63a8250a7.json`；latestUpdated=true；previousLatest=`434fa55cf7b7df34b1a5b3b4b9e74cb84d982e2cb7c6cb0c7e8aba71933f8f6a` / as_of 2026-09-13。
- 收據顯示 immutableBackend=remote、latestBackend=remote、latestPointsHere=true；**vm_consumer_verified=false**。這證明儲存讀回，不證明 VM 所有消費頁顯示已更新。
- 這次補跑已取得完整市場包與合法 witness，新的阻塞出現在其後的 `COWORK_BRIEF_BLOCKED holdings_source 缺檔 ep55/holdings-source.md`，不可再回報仍缺當日法人。

## EP55 holdings-source 最小恢復

`tools/build-cowork-brief.mjs:1690` 要求這個本集來源檔；repo 搜尋 `holdings-source.md`（tools/scripts）未找到產生它的 canonical producer，既有 test `build-cowork-brief.test.mjs:1356` 也確認 producer lane=none。因此沒有可以宣稱「既有一鍵生成」的命令。

可由主責以 new-only 方式建立**實質來源整理**，不是複製舊集，也不是偽造本週確認：

1. 標整理日 2026-09-16(Wed)、EP55、本週範圍 2026-09-14(Mon)–2026-09-16(Wed)，列來源 path＋SHA。
2. 引 `holdings-disclosure-ledger.json` 的具名事件 `8046-reentry-2026-09-01`、`8086-reentry-2026-09-01`，只說本人已確認的歷史 9/1 成交，不推定成本／數量／工具。
3. 可引用 `ep54/holdings-source.md:11–13` 的本人「本週沒有新交易」，但僅限 2026-09-07(Mon)–2026-09-11(Fri)。保留歷史日期，不能套成 EP55。
4. 明示本週新交易、加減碼、退場與持倉變更尚無本人新確認；無新回報不等於零交易／續抱。研究和成稿可繼續，涉及本人本週動作之句子列作者待確認，不能編造。
5. ledger 的 `state` 是追蹤池利益揭露標記，不是完整帳戶、更不是本人每週逐檔重簽。不要把種子卡片的標籤整批翻成「今天持有」。
6. 不修改 disclosure ledger、不回填已播來源。若使用南電一股觀察語境，另引用 EP53 review 的本人原話，不從 ledger 推導。

建立來源後，沿前述同一 trigger 命令，現在預期走 `handoff-retry`：保持合法 witness bytes、重驗 canonical、補跑 research prepare/check。已有 candidate 原件依工具 cache 重用；shared research 會 reuse frozen snapshot，但仍可能重建本地 generated 檔及再次呼叫同 SHA 的已授權 remote publish。**不能宣稱此次 retry 絕無任何 write 或 network；精確實際結果以新 log/receipt 為準。**

主責已決定自行建立上述 EP55 來源；本子任務未建立它，也未執行 recovery。
