# EP62 週四營收 pin 與一次性告警

由 Claude Code 的 Mac 整合 lane 安裝經複審的 exact artifact；以下是交付指令，本輪未在正式樹執行、未發真通知。

台北時間 **2026-10-08(Thu) 18:30 之後越早跑越好，23:00 前必須完成**。先確認既有 ensure-production-episode 已登記 active ep62／fri／2026-10-09(Fri)，T86 已公布，且沒有當集 production runner／scanner 在跑。只跑 scanner，不跑 preflight 或 run-slot；週五正式兩次 scan 經 pointer 重播。若資料未齊則保留重試時間，截止後不能補抓。

先啟動 watcher 再跑 scanner。在 Mac 的互動 bash／zsh 執行：

```bash
cd /Users/chenkuichen/app/test/docs/self-media
mkdir -p /Users/chenkuichen/app/test/.tmp
nohup caffeinate -i node podcast/tools/check-q1-trial-pin.mjs ep62 --watch --notify > /Users/chenkuichen/app/test/.tmp/ep62-q1-pin-watch.log 2>&1 & disown
pgrep -fl '^node .*check-q1-trial-pin\.mjs ep62 --watch'
```

`pgrep` 的 pattern 以 `^node` 開頭，只比對 node watcher 本身，不會比對到 caffeinate 或執行 pgrep 的 shell；沒有 watcher 時必須回 exit 1。看到 node 那一行再檢查 log 沒有啟動錯誤。關閉原 Terminal 後再由另一個 shell 跑同一個 pgrep。`nohup`／`disown` 搭配 watcher CLI 的 SIGHUP handler 避免 shell SIGHUP，`caffeinate -i` 避免 idle sleep；不能阻止人手動睡眠、關機或 lid sleep。它仍須人啟動，尚未成為自然排程。

正式 scanner：

```bash
cd /Users/chenkuichen/app/test/docs/self-media
python3 podcast/tools/scan_biaotai.py \
  --episode ep62 \
  --week-start 2026-10-05 \
  --week-end 2026-10-09 \
  --price-start 2026-10-02 \
  --verified-closure-last-session 2026-10-08 \
  --selection-policy podcast/data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json \
  --output-dir podcast/ep62 \
  --q1-authorized-env /Users/chenkuichen/app/test/.env \
  --no-policy-ledger-write \
  --no-history-write
node podcast/tools/check-q1-trial-pin.mjs ep62
```

不带 `--cache-dir`：沿用 repo 根 `.tmp/biaotai-cache` 的既有行情 cache。`pin_for_episode` 仍把 snapshot、營收 CAS raw 和 snapshot-ref.json 複製到 `podcast/ep62/q1-revenue/`。scanner 另寫當集 biaotai-scan.json／.md（PENDING），不寫 ledger／history／immutable prefix／卡片 canonical。checker 同時比對週五 runner 實際使用的 freeze live_policy path/version/SHA 與 scan payload/hash；不是只驗①營收。

READY 僅保證當次週四 scan 母體的合法 pin 及 frozen live policy。週五的 company-profile-replay 可能帶來不同母體，仍要通過正式 first pass／preflight／final pass／出卡驗收，不能把 READY 當已發行。

FinMind：官方任何必要月份沒有代號，仍為該股查一次完整期間（不是每格一查）。有限值標 source=finmind，官方存在則優先採官方；成功回應也無 finite 值且兩官方表完整，才可 ABSENT。transport 失敗不能當 ABSENT。最多每檔一次，1 次 quota probe＋資料查詢共上限 1,000；官方均覆蓋時資料查詢為 0。混合來源及可能涵蓋興櫃期間的基期已寫入 policy／逐格證據，不能宣稱官方歷史上市櫃身分或 announcement-time PIT。

## 定時提醒範本：不提供

原本附的一次性 LaunchAgent 範本已移除：它寫死的 node 路徑與 PATH 跟 Mac 正式 plist 不同，node 找不到時會靜默失敗且不重試，也沒有在 Mac 實機驗過。本週的 22:30 提醒只用上面的 watcher；休市週自動先抓 pin（T−1 lane）與定時提醒另案處理。
