# 合併 PR

Herdr 任務（`RS-*`）做完用 `herdr-task ready` 交件，由 Herdr 併進任務的基底分支，不用這支指令。

要自己合併（例如把研究主線併回 `main`）時，用外層 `portfolio-dashboard` 的 stale-green merge guard。
指令從本 repo 的 checkout 或工作樹執行，用 `PORTFOLIO_DASHBOARD_ROOT` 指出那份工具在哪裡
（開發機是 `/home/chenkuichen/app/test`）；沒設會直接停下並說明。package script 會保留目前的 cwd，
並固定傳入 `--repo qw2811569/jcv-self-media`；runner 會再驗 `origin`，避免拿錯 repo 的 `origin/<base>` 做 ancestor 判定。

```sh
export PORTFOLIO_DASHBOARD_ROOT=/path/to/portfolio-dashboard
npm run pr:merge -- --pr <number> --require test --wait         # 等綠燈後合併
npm run pr:merge -- --pr <number> --require test --check-only   # 只檢查、不合併
```

`--require test` 在本 repo 是必填，不是範例選項。self-media 是個人免費方案的
private repo；GitHub 對 ruleset／branch protection 的設定 API 回覆需要升級方案，
GraphQL 也沒有暴露可用的 required-check policy，因此 GitHub 端無法強制 `test`。
runner 只能靠這個明文參數建立可稽核的合併 policy。

含 `research/forecasts/registry/` 事前預測的 PR，另加 `--require forecast-registry`，
並依 `.claude/skills/decision-calibration/references/decision-ledger.md` 在登記的台北日期當天合併。
merge runner 驗 exact head 的既有綠燈，不會替你重算跨午夜的日期；若已過午夜，
先在同一支 PR 追加 `reason: "late"` 的作廢列、等新檢查通過再合併。

明文指定不會放寬其他保護：runner 仍先驗 current base 是 exact head SHA 的
ancestor，再要求該 SHA 上名為 `test` 的 check 是 `completed/success`。拼成 `tests`
會得到 `ABSENT` 並停止，不會靜默放行；未來若增加 required check，每個名稱各帶一次
`--require <name>`。不得改用直接 `gh pr merge` 繞過這些檢查。
