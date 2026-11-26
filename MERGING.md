# 合併 PR

1. 確認 `gh pr view <N> --json baseRefName --jq .baseRefName` 回傳 `main`，再跑 `gh pr update-branch <N>`，讓 PR 跟上 `main`。
2. Codex 審查須為 **0 blocker、0 major**。用 `gh pr checks <N>` 看進度，等 CI 跑完後，用下方指令重驗：PR 仍以 `main` 為目標，最新 `origin/main` 是待合併 head 的祖先，而且該 SHA 上的 `test`、`forecast-registry` 都是 `success`。這是免費方案的私人 repo，GitHub 無法把檢查設成必過，合併前要自己確認；缺少、跳過或未成功都不能合併。
3. 重驗通過後就跑 `gh pr merge <N> --squash --match-head-commit <head sha>`，帶入下方列出的 SHA。若是[事前預測 PR](#事前預測-pr)，執行前還要重查台北日期。一律用 squash；RS-61（PR #111）用 merge commit 是一次性例外，之後不再用 merge commit。

### 合併前重驗

在本 repo 的完整工作樹執行（需要 `gh` 和 `jq`），把 `123` 換成 PR 號。指令只做檢查，不會合併。
只認這支 PR、這個 head SHA 由 `pull_request` 觸發的最新一筆 `ci.yml` 執行及其最新嘗試。手動觸發（`workflow_dispatch`）不算，最新一筆沒過也不回頭用舊綠燈。

```bash
(
  set -e
  set -o pipefail
  N=123
  repo=qw2811569/jcv-self-media
  pr=$(gh pr view "$N" -R "$repo" --json baseRefName,headRefOid)
  head=$(jq -er 'select(.baseRefName == "main") | .headRefOid | select(test("^[0-9a-f]{40}$"))' <<< "$pr")
  git fetch --no-tags origin refs/heads/main:refs/remotes/origin/main "refs/pull/$N/head"
  base=$(git rev-parse refs/remotes/origin/main)
  git merge-base --is-ancestor "$base" "$head" || {
    echo 'PR head 未包含最新 main；請先更新分支。' >&2
    exit 1
  }
  printf 'PR #%s，head SHA：%s\n' "$N" "$head"
  run=$(gh api --paginate --slurp "repos/$repo/actions/workflows/ci.yml/runs" \
    --method GET -f head_sha="$head" -f event=pull_request -F per_page=100 |
    jq -ec --arg head "$head" --argjson pr "$N" '
      [.[].workflow_runs[] |
        select(.path == ".github/workflows/ci.yml" and .event == "pull_request" and .head_sha == $head) |
        select(any(.pull_requests[]?; .number == $pr and .base.ref == "main"))] |
      max_by(.run_number) |
      select(. != null) | {id, run_number, run_attempt, path, event, status, conclusion}') || {
    echo '找不到這支 PR、這個 head 的 CI 執行，或查詢失敗。' >&2
    exit 1
  }
  printf '最新 CI：%s\n' "$run"
  run_id=$(jq -er '.id' <<< "$run")
  attempt=$(jq -er '.run_attempt' <<< "$run")
  jobs=$(gh api --paginate --slurp "repos/$repo/actions/runs/$run_id/attempts/$attempt/jobs" \
    --method GET -F per_page=100 |
    jq -c '[.[].jobs[] | select(.name == "test" or .name == "forecast-registry") | {name, status, conclusion}]')
  printf 'CI jobs：%s\n' "$jobs"
  jq -e '.status == "completed" and .conclusion == "success"' <<< "$run" >/dev/null
  jq -e '
      . as $jobs |
      all("test", "forecast-registry"; . as $name |
        [$jobs[] | select(.name == $name)] |
        length == 1 and .[0].status == "completed" and .[0].conclusion == "success")' <<< "$jobs" >/dev/null
  now=$(gh pr view "$N" -R "$repo" --json baseRefName,headRefOid)
  jq -e --arg head "$head" '.baseRefName == "main" and .headRefOid == $head' <<< "$now" >/dev/null
  latest=$(gh api "repos/$repo/git/ref/heads/main" --jq .object.sha)
  test "$base" = "$latest"
  printf '重驗通過，PR head SHA：%s\n' "$head"
)
```

沒看到「重驗通過」就不要合併。若 `main` 或 head 在等 CI 或重驗期間變了，重新跑 `gh pr update-branch <N>`，等 CI 通過再重驗，不沿用舊綠燈。

### 已知限制

最後一次重驗到執行 `gh pr merge` 之間，別的 PR 仍可能先改到 `main`。`--match-head-commit` 只鎖 PR head；這個免費方案的私人 repo 沒辦法強制擋住這段空窗。合併後立刻看 `main` 的 CI；紅了就照 `/Volumes/JCV-Projects/tools/PI-WORKFLOW.md` 第 4 點，通知本人並手動開 revert PR。

如果有人在重驗腳本讀到 `run_attempt` 之後、印出「重驗通過」之前重跑 CI，腳本仍可能拿舊 attempt 的成功結果判定通過。合併前看一下 PR 頁面，確認沒有正在跑的 CI；合併後立刻看 `main` 的 CI。

### 權限擋住時

依 `/Volumes/JCV-Projects/tools/prod-requests/README.md` 寫檔交給 MacBook Home Assistant，附 PR 號、已通過檢查的 head SHA、代合步驟；有事前預測登記時也要附 `recorded_at`。代合者要跑同一套合併前重驗，不直接用交件時的綠燈。

### 事前預測 PR

事前預測 PR 要在登記的台北日期當天合併。合併者（含代合者）在執行合併前用 `TZ=Asia/Taipei date +%F` 重查日期，和 `recorded_at` 比對。跨日就不要用原 SHA 合併：先在同一支 PR 為逾期且尚未作廢的登記追加 `reason: "late"` 的作廢列，等新 head 上的 `test`、`forecast-registry` 都成功，重驗後帶**新 head SHA** 合併。詳見[事前預測登記格式](.claude/skills/decision-calibration/references/decision-ledger.md)。

### 可攜包來源標籤

合併後若要打 `portable-src/*` tag，依[可攜包發佈步驟](research/improvement/portable/README.md#來源保留與下次發佈)，用 `git tag -a` 在 `main` 上的 squash commit 建立 annotated tag，不要打在 PR 分支上。[製包程式](research/improvement/portable/build.py)會確認來源 commit 能從 `origin/main` 追溯。舊研究分支 `research/entry-20261112` 和既有的 `portable-src/*` tag 保留供驗證，不刪除。
