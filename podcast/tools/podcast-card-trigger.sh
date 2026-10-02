#!/bin/bash
set -uo pipefail
PODCAST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="/opt/homebrew/bin:/Users/chenkuichen/.local/bin:/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin:/usr/bin:/bin:/usr/sbin:/sbin"
NODE_BIN="${1:-/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/node}"
# The card worker can hold its lock for hours.  This read-only preflight must
# still run on the next ten-minute launch and notify before the Q1 deadline.
if [ -f "$PODCAST_DIR/tools/run-research-mainline-preflight.mjs" ]; then
  "$NODE_BIN" "$PODCAST_DIR/tools/run-research-mainline-preflight.mjs"
  PREFLIGHT_RC=$?
  # 4 means the lane reported and notified a real block (for example,
  # MISSED_ISSUANCE); it is not a crashed preflight. Keep the card tick alive.
  if [ "$PREFLIGHT_RC" -ne 0 ] && [ "$PREFLIGHT_RC" -ne 4 ]; then
    echo "MAINLINE_PREFLIGHT_FAILED rc=$PREFLIGHT_RC" >&2
    # The card tick may still finish successfully. Surface this independent
    # preflight failure now; launchd's nonzero exit alone is not a user alert.
    if [ "${PODCAST_DISABLE_DESKTOP_ALERT:-0}" != 1 ]; then
      /usr/bin/osascript -e 'display notification "研究主線預檢程式出錯；請查看 mainline-preflight 與 cards 錯誤日誌。" with title "韭菜之聲｜研究待修"' >/dev/null 2>&1 || true
    fi
    # 同一則鏡像到 Telegram：只依賴 telegram-transport，主程式壞掉也送得出去；一小時內不重送。
    # stdout 丟掉、stderr 保留：送不出去時 launchd 錯誤日誌留一行安全的錯誤種類。
    "$NODE_BIN" "$PODCAST_DIR/tools/send-ops-alert.mjs" "韭菜之聲｜研究待修" "研究主線預檢程式出錯（結束碼 ${PREFLIGHT_RC}）；請查看 mainline-preflight 與 cards 錯誤日誌。" >/dev/null || true
  fi
fi
mkdir -p "$PODCAST_DIR/data/card-jobs"
LOCK="$PODCAST_DIR/data/card-jobs/worker.lock"
if [ -L "$LOCK" ] || { [ -e "$LOCK" ] && [ ! -f "$LOCK" ]; }; then exit 2; fi
exec 9>> "$LOCK" || exit 2
if [ "$(uname -s)" = Darwin ]; then /usr/bin/lockf -s -t 0 9; else /usr/bin/flock -n 9; fi
LOCK_RC=$?
if [ "$LOCK_RC" -ne 0 ]; then echo "CARD_WORKER_BUSY"; exit "$LOCK_RC"; fi
"$NODE_BIN" "$PODCAST_DIR/tools/run-podcast-production-tick.mjs"
RC=$?
# 4＝lane 卡關：tick 已依狀態逐則通知並去重，這裡不再每 10 分鐘重發通用訊息。
# 其他非 0（tick 崩潰、node 載入失敗＝1、鎖）才發通用警示。
if [ "$RC" -ne 0 ] && [ "$RC" -ne 4 ]; then
  if [ "${PODCAST_DISABLE_DESKTOP_ALERT:-0}" != 1 ]; then
    /usr/bin/osascript -e 'display notification "請先看本輪 production tick 錯誤與通知紀錄；latest.json 可能仍是上輪成功回執，不能當成本輪完成。" with title "韭菜之聲｜製作待修"' >/dev/null 2>&1 || true
  fi
  # 同一則鏡像到 Telegram（桌面通知關掉不代表 Telegram 也關；它有自己的 PODCAST_DISABLE_TELEGRAM_ALERT）。
  "$NODE_BIN" "$PODCAST_DIR/tools/send-ops-alert.mjs" "韭菜之聲｜製作待修" "production tick 結束碼 ${RC}；請先看本輪 production tick 錯誤與通知紀錄（cards.out.log／cards.err.log）。" >/dev/null || true
fi
exit "$RC"
