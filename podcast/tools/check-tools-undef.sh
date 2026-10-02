#!/usr/bin/env bash
# 對 podcast tools 跑 no-undef。
#
# 為什麼需要這支：`docs/self-media/` 整包 gitignored，repo 的 `npm run lint`
# 只掃 src/ 與 api/，所以這裡的工具檔**沒有任何 lint 保護**。
# 2026-09-11 就是這樣讓一個 `${label}` 引用不存在的變數活著進到 production 路徑，
# 只有實跑走到那條 catch 才炸（ReferenceError 不是語法錯，node --check 抓不到）。
#
# 校準紀錄：把那個 bug 放回去，這支會報
#   338:32  error  'label' is not defined  no-undef
# 還原後轉綠。
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
CONFIG="$REPO_ROOT/.tmp/undef-check/eslint.config.mjs"

if [ ! -f "$CONFIG" ]; then
  echo "❌ 缺 $CONFIG — 這支依賴它，且它依賴 repo root 的 node_modules" >&2
  exit 2
fi

cd "$REPO_ROOT"
# 只掃 .mjs；.py 與 .sh 不在這支的範圍
# macOS 內建 bash 是 3.2，沒有 mapfile（那是 bash 4+）。用相容寫法讀檔名。
FILES=()
while IFS= read -r line; do FILES+=("$line"); done < <(
  find docs/self-media/podcast/tools -name '*.mjs' -not -name '*.test.mjs' | sort
)
if [ "${#FILES[@]}" -eq 0 ]; then
  echo "❌ 找不到任何 .mjs — 路徑或 glob 壞了，不是真的沒檔案" >&2
  exit 2
fi

echo "掃描 ${#FILES[@]} 支 .mjs"
npx eslint --config "$CONFIG" "${FILES[@]}"
echo "✅ no-undef 全過（${#FILES[@]} 支）"
