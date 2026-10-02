#!/bin/bash
# Independent Friday selection lane: Thursday evening may prepare the exact
# TWSE calendar, but the guarded writer remains Friday-only. A failed writer
# or fetch never suppresses the read-only warning.
set -uo pipefail
PODCAST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_BIN="${1:-/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/node}"
export PATH="$(dirname "$NODE_BIN"):/opt/homebrew/bin:/Users/chenkuichen/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
"$NODE_BIN" "$PODCAST_DIR/tools/prepare-research-mainline-calendar.mjs" --write
CALENDAR_RC=$?
if [ "$CALENDAR_RC" -ne 0 ]; then echo "MAINLINE_CALENDAR_PREPARE_FAILED rc=$CALENDAR_RC" >&2; fi
MAINLINE_WRITER_MODULE="$PODCAST_DIR/tools/run-research-mainline-job.mjs" "$NODE_BIN" --input-type=module -e 'await import(process.env.MAINLINE_WRITER_MODULE)'
STARTUP_RC=$?
if [ "$STARTUP_RC" -ne 0 ]; then
  echo "MAINLINE_WRITER_STARTUP_FAILED rc=$STARTUP_RC" >&2
  "$NODE_BIN" "$PODCAST_DIR/tools/notify-research-mainline-startup.mjs"
  WRITER_RC="$STARTUP_RC"
else
  "$NODE_BIN" "$PODCAST_DIR/tools/run-research-mainline-job.mjs" --scheduled
  WRITER_RC=$?
fi
if [ "$WRITER_RC" -ne 0 ]; then echo "MAINLINE_WRITER_NOT_ISSUED rc=$WRITER_RC" >&2; fi
"$NODE_BIN" "$PODCAST_DIR/tools/run-research-mainline-preflight.mjs"
PREFLIGHT_RC=$?
if [ "$PREFLIGHT_RC" -ne 0 ]; then exit "$PREFLIGHT_RC"; fi
if [ "$CALENDAR_RC" -ne 0 ]; then exit 3; fi
if [ "$WRITER_RC" -ne 0 ]; then exit "$WRITER_RC"; fi
exit 0
