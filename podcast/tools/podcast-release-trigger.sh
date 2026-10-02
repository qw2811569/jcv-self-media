#!/bin/bash
set -uo pipefail
PODCAST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOCK="$PODCAST_DIR/.tmp/post-close/producer.lock"
mkdir -p "$PODCAST_DIR/.tmp/post-close"
if [ -L "$LOCK" ] || { [ -e "$LOCK" ] && [ ! -f "$LOCK" ]; }; then exit 2; fi
exec 9>> "$LOCK" || exit 2
if [ "$(uname -s)" = Darwin ]; then /usr/bin/lockf -s -t 0 9; else /usr/bin/flock -n 9; fi
LOCK_RC=$?
if [ "$LOCK_RC" -ne 0 ]; then echo 'RELEASE_PRODUCER_BUSY'; exit "$LOCK_RC"; fi
NODE_BIN="${PODCAST_NODE_BIN:-/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/node}"
export PATH="$(dirname "$NODE_BIN"):/opt/homebrew/bin:/Users/chenkuichen/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
"$NODE_BIN" "$PODCAST_DIR/tools/run-podcast-release-job.mjs"
RC=$?
if [ "$RC" -ne 0 ] && [ "${PODCAST_DISABLE_DESKTOP_ALERT:-0}" != 1 ]; then
  /usr/bin/osascript -e 'display notification "週五 release 原料補跑失敗；請看 podcast/.tmp/post-close/release.err.log 與 release.out.log。" with title "韭菜之聲｜圖卡上游待修"' >/dev/null 2>&1 || true
fi
exit "$RC"
