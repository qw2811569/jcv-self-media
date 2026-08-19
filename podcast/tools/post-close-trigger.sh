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
RUNS_DIR="$LOG_DIR/runs"
ALERTS_DIR="$LOG_DIR/alerts"
mkdir -p "$RUNS_DIR" "$ALERTS_DIR"
STAMP="$(date +%Y-%m-%d)"
RUN_ID="$(date -u +%Y%m%dT%H%M%SZ)-$$"
STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
LOG="$LOG_DIR/$STAMP.log"
RUN_RECEIPT="$RUNS_DIR/$RUN_ID.json"
LATEST_RECEIPT="$LOG_DIR/latest.json"
NODE_BIN="${1:-/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/node}"
NODE_VERSION="unavailable"

log_stamp() {
  date '+%Y-%m-%d(%a) %H:%M:%S %Z'
}

write_witness() {
  PODCAST_WITNESS_STATUS="$1" \
  PODCAST_WITNESS_PHASE="$2" \
  PODCAST_WITNESS_EXIT="$3" \
  PODCAST_WITNESS_MESSAGE="$4" \
  PODCAST_WITNESS_ALERT="$5" \
  PODCAST_WITNESS_RUN_ID="$RUN_ID" \
  PODCAST_WITNESS_STARTED_AT="$STARTED_AT" \
  PODCAST_WITNESS_NODE_BIN="$NODE_BIN" \
  PODCAST_WITNESS_NODE_VERSION="$NODE_VERSION" \
  PODCAST_WITNESS_LOG="$LOG" \
  /usr/bin/python3 - "$RUN_RECEIPT" "$LATEST_RECEIPT" "$ALERTS_DIR/$RUN_ID.json" <<'PY'
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

run_path, latest_path, alert_path = map(Path, sys.argv[1:4])
witness = {
    "schema_version": "post-close-operational-witness/v1",
    "run_id": os.environ["PODCAST_WITNESS_RUN_ID"],
    "started_at": os.environ["PODCAST_WITNESS_STARTED_AT"],
    "updated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    "status": os.environ["PODCAST_WITNESS_STATUS"],
    "phase": os.environ["PODCAST_WITNESS_PHASE"],
    "exit_code": int(os.environ["PODCAST_WITNESS_EXIT"]),
    "episode": "auto",
    "node_path": os.environ["PODCAST_WITNESS_NODE_BIN"],
    "node_version": os.environ["PODCAST_WITNESS_NODE_VERSION"],
    "message": os.environ["PODCAST_WITNESS_MESSAGE"],
    "log_path": os.environ["PODCAST_WITNESS_LOG"],
}

def atomic_write(target, payload):
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(f"{target.name}.tmp-{os.getpid()}")
    temporary.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    os.replace(temporary, target)

atomic_write(run_path, witness)
atomic_write(latest_path, witness)
if os.environ["PODCAST_WITNESS_ALERT"] == "1":
    atomic_write(alert_path, witness)
PY
}

emit_alert() {
  local message="$1"
  echo "$(log_stamp) ALERT $message" >> "$LOG"
  if [ "${PODCAST_DISABLE_DESKTOP_ALERT:-0}" != "1" ]; then
    /usr/bin/logger -t jiucai-podcast-postclose "$message"
    /usr/bin/osascript -e 'display notification "盤後 producer 未完成，請看 post-close latest.json" with title "韭菜之聲 production alert"' >/dev/null 2>&1 || true
  fi
}

block_run() {
  local phase="$1"
  local exit_code="$2"
  local message="$3"
  local status="BLOCKED"
  if [ "$exit_code" -eq 3 ]; then status="REVIEW_REQUIRED"; fi
  write_witness "$status" "$phase" "$exit_code" "$message" 1 || true
  emit_alert "$message"
  exit "$exit_code"
}

{
  echo "=============================================="
  echo "$(log_stamp) post-close trigger 啟動 run_id=$RUN_ID"
} >> "$LOG"

# launchd 的 PATH 不能決定 Node。先驗 plist 傳入／本檔 fallback 的絕對 runtime，
# 再做任何 producer 動作；舊 /usr/local/bin/node v15 會在這裡留下 alert receipt。
if [ ! -x "$NODE_BIN" ]; then
  block_run "node-runtime" 127 "NODE_RUNTIME_MISSING: $NODE_BIN 不存在或不可執行"
fi
NODE_VERSION="$($NODE_BIN --version 2>&1)"
NODE_RC=$?
if [ "$NODE_RC" -ne 0 ]; then
  block_run "node-runtime" 2 "NODE_RUNTIME_INVALID: $NODE_BIN --version exit $NODE_RC"
fi
NODE_MAJOR="${NODE_VERSION#v}"
NODE_MAJOR="${NODE_MAJOR%%.*}"
case "$NODE_MAJOR" in
  ''|*[!0-9]*) block_run "node-runtime" 2 "NODE_RUNTIME_INVALID: 無法解析 ${NODE_VERSION}（需要 Node >=22）" ;;
esac
if [ "$NODE_MAJOR" -lt 22 ]; then
  block_run "node-runtime" 2 "NODE_RUNTIME_INVALID: ${NODE_VERSION}（需要 Node >=22）"
fi

write_witness "RUNNING" "preflight" 0 "Node runtime 驗證完成" 0

# 週末直接不跑（launchd 的 Weekday 已經濾過，這裡是雙保險）。測試可只覆寫星期，
# production 不設 PODCAST_TEST_DOW。
DOW="${PODCAST_TEST_DOW:-$(date +%u)}"   # 1=Mon … 7=Sun
if [ "$DOW" -gt 5 ]; then
  echo "$(log_stamp) 週末，不跑" >> "$LOG"
  write_witness "SKIPPED" "calendar" 0 "週末，不跑 producer" 0
  exit 0
fi

cd "$PODCAST_DIR" || block_run "working-directory" 1 "無法進入 $PODCAST_DIR"

# 窗參數：本週一 → 今天；報酬基準是上週五。只交 YYYY-MM-DD 給 datetime 算，
# 不手算 epoch，也不靠 BSD/GNU date 的相異語意。
TODAY="${PODCAST_TEST_TODAY:-$(date +%Y-%m-%d)}"
WINDOWS="$(/usr/bin/python3 - "$TODAY" <<'PY'
from datetime import date, timedelta
import sys

today = date.fromisoformat(sys.argv[1])
monday = today - timedelta(days=today.weekday())
last_friday = monday - timedelta(days=3)
print(monday.isoformat(), last_friday.isoformat())
PY
)"
WINDOW_RC=$?
if [ "$WINDOW_RC" -ne 0 ]; then
  block_run "date-window" 2 "日期窗計算失敗：TODAY=$TODAY"
fi
MONDAY="${WINDOWS%% *}"
LASTFRI="${WINDOWS##* }"

# 先 dry-run 看完整 DAG，再真跑唯一 producer。兩次都明帶 episode=auto，
# slot 由 episode-registry.json 決定，不由 launcher 猜。
"$NODE_BIN" tools/run-slot.mjs --episode auto --dry-run --week "$MONDAY" --baseline "$LASTFRI" --end "$TODAY" >> "$LOG" 2>&1
DRY=$?
if [ "$DRY" -ne 0 ]; then
  block_run "dry-run" "$DRY" "run-slot dry-run 失敗（exit ${DRY}）"
fi

"$NODE_BIN" tools/run-slot.mjs --episode auto --week "$MONDAY" --baseline "$LASTFRI" --end "$TODAY" >> "$LOG" 2>&1
RC=$?
# run-slot 即使以 REVIEW_REQUIRED(3) 收尾，也可能已成功寫入 selection finalization；
# 因此 evaluation 必須先獨立 discover canonical finalizations，不能被 producer review gate 吃掉。
# 同一固定入口自動 discover→collect→settle→report→check。
# 路徑全部由 tool 決定，scheduler 不接受人工 envelope 或任意 artifact path。
"$NODE_BIN" tools/strategy-evaluation-loop.mjs --as-of "$TODAY" >> "$LOG" 2>&1
EVALUATION_RC=$?
if [ "$RC" -ne 0 ]; then
  block_run "producer" "$RC" "run-slot producer 未完成（exit ${RC}）；strategy evaluation exit ${EVALUATION_RC}"
fi
if [ "$EVALUATION_RC" -ne 0 ]; then
  block_run "strategy-evaluation" "$EVALUATION_RC" "strategy evaluation loop 未完成（exit ${EVALUATION_RC}）"
fi

echo "$(log_stamp) post-close trigger 結束 exit=0" >> "$LOG"
write_witness "READY" "complete" 0 "run-slot producer＋strategy evaluation loop 完成" 0
exit 0
