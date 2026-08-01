#!/bin/bash
# 盤後自動觸發：15:01 起跑 run-slot 的 producer 線。
#
# 為什麼要這支：EP42 在三方 R1 交回後空轉 1h37m 才有人發下一輪 brief——
# 因為 15:00 沒有任何東西會自己動，全靠人記得跑（`.claude/hooks/` 不存在、
# crontab/launchd 也沒有 podcast 項，2026-08-01 實查）。
# 這是「收盤→拿到錄音稿」這條 latency 上最便宜的一刀。
#
# 為什麼是 15:01 不是 14:30：`collect-market-pack.mjs:454` code 硬擋——
# 未到 15:00（Asia/Taipei）只能產 provisional，而 provisional 不進 canonical。
# PLAYBOOK §7.1 寫的 14:30 是過時的（規範與 code 打架，以 code 為準）。
#
# 安全性質：
#   - 只跑 producer（collect/check/promote），不 commit、不 push、不碰 live
#   - 非交易日／休市：collector 自己會回「非交易日」，這支只記錄不重試
#   - 已經有 canonical 產物就不會重跑（run-slot 讀 artifact 狀態決定下一步）

set -uo pipefail

PODCAST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$PODCAST_DIR/.tmp/post-close"
mkdir -p "$LOG_DIR"
STAMP="$(date +%Y-%m-%d)"
LOG="$LOG_DIR/$STAMP.log"

# 週末直接不跑（launchd 的 Weekday 已經濾過，這裡是雙保險）
DOW="$(date +%u)"   # 1=Mon … 7=Sun
if [ "$DOW" -gt 5 ]; then
  echo "$(date '+%F %T') 週末，不跑" >> "$LOG"
  exit 0
fi

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$PODCAST_DIR" || exit 1

{
  echo "=============================================="
  echo "$(date '+%F %T') post-close trigger 啟動"
} >> "$LOG"

# 窗參數：本週一 → 今天；報酬基準是上週五
TODAY="$(date +%Y-%m-%d)"
MONDAY="$(date -v-mon +%Y-%m-%d 2>/dev/null || date -d 'last monday' +%Y-%m-%d)"
LASTFRI="$(date -v-fri +%Y-%m-%d 2>/dev/null || date -d 'last friday' +%Y-%m-%d)"

# 先 dry-run 看它打算做什麼，再真跑。兩段都進 log，出事看得到它當時想幹嘛。
node tools/run-slot.mjs --dry-run --week "$MONDAY" --baseline "$LASTFRI" --end "$TODAY" >> "$LOG" 2>&1
DRY=$?
if [ $DRY -ne 0 ]; then
  echo "$(date '+%F %T') dry-run 就失敗（exit $DRY）— 不真跑，等人看" >> "$LOG"
  exit $DRY
fi

node tools/run-slot.mjs --week "$MONDAY" --baseline "$LASTFRI" --end "$TODAY" >> "$LOG" 2>&1
RC=$?
echo "$(date '+%F %T') post-close trigger 結束 exit=$RC" >> "$LOG"
exit $RC
