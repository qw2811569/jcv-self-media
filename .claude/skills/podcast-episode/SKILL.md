---
name: podcast-episode
description: 韭菜之聲歷史集數（EP46 以前）的追溯入口。**本 repo 的 podcast/ 已停更；用戶說「做今天的 podcast」「做這週韭菜之聲」「寫本週 podcast」「整理成節目稿」「做族群榜」「做誰先表態」時不要在這裡做，請到 P3 `jcv-podcast`（開發機 /home/chenkuichen/app/jcv-podcast）用那邊的 podcast-episode。** 只有要查歷史集數怎麼做出來時才讀本檔。
---

# 韭菜之聲 · 單集製作（歷史，已停更）

> **要做新節目：停在這裡，改到 P3 `jcv-podcast`。** 本 repo 的 `podcast/` 是搬到 P3 前的歷史內容，停止更新（見 [RESEARCH.md](../../../RESEARCH.md)）；以下流程只供追溯舊集數，照做會產到沒人用的地方。

**唯一製作流程 canonical：讀 `podcast/EPISODE-PLAYBOOK.md` 全文，照集型走 §5（wed）或 §6（fri），每件交付物過完五欄才算完成。** 本檔只是觸發入口：交付物清單、分工、gate 指令、相依順序一律以 PLAYBOOK 當下版本為準，本檔不複述（避免 drift）。

規則全文散在四本規範（`ep-planning-checklist.md` / `production-guideline.md` / `card-format-system.md` / `voice-profile-奎叔.md`），PLAYBOOK 只 pointer 過去、不抄；衝突時規範贏。

## Preflight（觸發後、進 §5/§6 前，只驗算不產內容）

cwd 一律 `podcast/`。任一項不一致＝停，先修再開工。

1. **集號**：`grep -n '^| EP' ep-planning-checklist.md | tail -1` 取 `§3 Ledger` 尾列 ＋1。**禁用 `ls -d ep*` 推**——目錄／卡／對帳單存在只能報衝突（`ep-planning-checklist.md §-1(a)`）。
2. **集型**：由排定時段推，不看今天星期；奇偶只作異常警報；改期沿用被取代時段的 slot_type，並在 manifest 填完整 exception 五欄（`§-1(b)`）。
3. **四欄鎖定**：`target_episode` / `air_date=YYYY-MM-DD(週X)` / `slot_type` / `previous_published_episode` 寫進 brief 與 `rundown.md` 第一行；星期用 `date -j -f %Y-%m-%d <air_date> +%A` 算，禁心算。
4. **manifest**：`mkdir -p ep<N>` 後立刻 `cp tools/ep-deliverables.{wed|fri}.template.json ep<N>/deliverables.json` 並填實檔名（`§-1(e)`）。
5. **必讀五項**：照 `ep-planning-checklist.md §0`，brief 要貼得出可 `ls` 到的路徑；跨檔對照表在 PLAYBOOK §2 P5。
6. **髒資料偵察**：`grep -l pipeline_dryrun ep<N>/*.json`（命中＝上一輪試跑產物，必須用本集窗重跑）；週三集另跑 `node tools/check-tracking-universe.mjs`。

（collect／render／寫稿一律屬 §5/§6，不在 preflight 先做。）

## 分流

Preflight 第 2 步得出 `slot_type` → `wed` 走 PLAYBOOK §5（六件）、`fri` 走 §6（七件）。**一集只有一種集型**，不要為了 gate 全綠同時跑兩型。

## Final exit（交付前對 PLAYBOOK 自檢）

- `node tools/ep-deliverables.check-all.mjs ep<N> --slot wed|fri` 全綠，且**逐行確認沒有印「（不適用）」或「尚未接上」的關被當成驗過**。
- `handoff-gate.md` 全表回填：B 區貼實際 console、C 區逐列寫結論、D 區每張圖 Read PNG 後寫一句。任一 ❌ 不交付。
- 卡 HTML 另外跑過 `node tools/lint-deliverable.mjs <卡 html> --profile card`（總 gate 不會自動跑）。
- 錄完 `bind-recording.mjs`；週五貼 IG 後 `mark-published.mjs --url`。
- `ep-planning-checklist.md §3 Ledger` 已 append 本集列（未補列不得交接下一集）；本集主比喻已回寫 `voice-profile-奎叔.md §8` 禁用表。
- 三方各自簽字（`podcast/EPISODE-PLAYBOOK.md §4` 互評紀律）：reviewer 讀對方原文、逐條交鋒、三維度全 10.0 才 LGTM。
