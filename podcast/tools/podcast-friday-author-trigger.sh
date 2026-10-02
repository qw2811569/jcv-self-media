#!/bin/bash
# 週三／週五本機 Claude Code 主筆入口；檔名保留以相容既有 LaunchAgent。
set -uo pipefail
PODCAST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "$PODCAST_DIR/data/author-jobs"
LOCK="$PODCAST_DIR/data/author-jobs/worker.lock"
if [ -L "$LOCK" ] || { [ -e "$LOCK" ] && [ ! -f "$LOCK" ]; }; then exit 2; fi
exec 9>> "$LOCK" || exit 2
if [ "$(uname -s)" = Darwin ]; then /usr/bin/lockf -s -t 0 9; else /usr/bin/flock -n 9; fi
LOCK_RC=$?
if [ "$LOCK_RC" -ne 0 ]; then echo "AUTHOR_WORKER_BUSY"; exit "$LOCK_RC"; fi
export PATH="/opt/homebrew/bin:/Users/chenkuichen/.local/bin:/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin:/usr/bin:/bin:/usr/sbin:/sbin"
NODE_BIN="${1:-/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/node}"
AUTHOR_RESULT="$("$NODE_BIN" "$PODCAST_DIR/tools/run-podcast-author-job.mjs")"
AUTHOR_RC=$?
printf '%s\n' "$AUTHOR_RESULT"
if [ "$AUTHOR_RC" -ne 0 ]; then exit "$AUTHOR_RC"; fi
AUTHOR_STATUS="$(printf '%s' "$AUTHOR_RESULT" | "$NODE_BIN" -e 'const r=JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (typeof r.status !== "string") process.exit(2); process.stdout.write(r.status)')"
if [ "$?" -ne 0 ]; then echo "AUTHOR_HANDOFF_INVALID_RECEIPT" >&2; exit 2; fi

# Once the author has released its writer guard, start the recording-delivery
# lane immediately. The ten-minute production tick remains the retry path;
# delivery takes that same production lock, so this cannot double-run a model.
case "$AUTHOR_STATUS" in
  SELF_REVIEWED_DRAFT|NOOP_SELF_REVIEWED_DRAFT)
    "$NODE_BIN" "$PODCAST_DIR/tools/run-podcast-delivery-job.mjs"
    DELIVERY_RC=$?
    if [ "$DELIVERY_RC" -eq 75 ]; then
      echo "AUTHOR_HANDOFF_PRODUCTION_BUSY; existing tick will continue or retry"
      exit 0
    fi
    exit "$DELIVERY_RC"
    ;;
esac
