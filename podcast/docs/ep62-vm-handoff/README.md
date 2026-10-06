# EP62（2026-10-09 週五）前，Mac 端要做的事

VM 對話 test-c1 交接，2026-10-06。三支修法都已雙方審查簽字並推上 GitHub，**但都還沒合進 Mac 正在跑的版本**。

**為什麼要在 Mac 做**：podcast 排程（launchd）只在 Mac 跑，而且讀的是 Mac 那棵 self-media 工作樹，分支是 `feat/ep50-editorial-workflow`。VM 上的 self-media 只是 2026-10-05 02:54 的快照（HEAD `84e7cbd`），兩邊不會自動同步。

## 1. 要合的分支

| 分支 | 內容 | 簽字 |
|---|---|---|
| `feat/ep62-q1-rule-trial`（`50647a6`，疊在 `013782f` 上，合這支會一起帶進冷卻） | ① 依本人 10-06 裁定改為規則選股試行，保留「埋伏」名稱。條件：本週含息漲跌在 ±3% 內、營收年增 ≥20% 且加速、外資投信雙買，依營收年增率取最多 2 檔。計分改為贏大盤 2 個百分點。研究主線改當內部影子，不再決定 ① 卡 | Codex R5（`.tmp/q1-redesign/codex-review-r5.md`）＋Claude 子代理 R1–R4 |
| `fix/ep62-q34-cooldown-fallback`（`013782f`） | ③④同股同格 8 週冷卻恢復作用，從 10/9 那週生效；內含 EP60 的 scanner frozen-contract 修正（F1） | Codex R3 三維 10.0 |
| `fix/ep62-mainline-cutoff-retry`（`69d05b6`，底 `84e7cbd`，和上面兩支不相疊） | 研究主線：截點改為選股日 23:00 前已公開（含盤後，本人 10-06 裁定）；兩份研究稿放寬到可試 3 次、每次 40 分鐘；漏發時照實記下 writer 停在哪 | Codex R4 三維 10.0 |

**合之前**先查 Mac 上這些檔在 `84e7cbd` 之後有沒有改過。有改過，或工作樹有沒 commit 的改動，**不要硬合**，先回報 VM 重審：

```sh
cd /Users/chenkuichen/app/test/docs/self-media
git fetch origin
git log --oneline 84e7cbd..HEAD -- podcast/tools/scan_biaotai.py podcast/tools/lib podcast/tools/run-slot.mjs podcast/tools/run-podcast-card-job.mjs podcast/tools/prepare-friday-release.mjs podcast/tools/freeze-published-calls.mjs podcast/card-format-system.md
git status --short podcast/
```

**合完**在 Mac 上跑：

```sh
Q1_TRIAL_REQUIRE_BROWSER=1 npm run check:q1-rule-trial
python3 -m unittest podcast/tests/test_scan_biaotai_cooldown_fallback.py
node --test podcast/tools/run-research-mainline-job.test.mjs podcast/tools/lib/research-mainline-preflight.test.mjs
```

## 2. 週四 10/8 晚上必做：先抓好 EP62 的營收資料

10/9 國慶休市，所以 EP62 選股的最後交易日是 10/8（週四）。

- 營收**只能在 10/8 收盤後到 23:00 之間抓**。週五只能重放週四抓好的那份，不能補抓。
- **週四沒抓好，週五四格卡會整組停發。**

完整指令與副作用寫在分支裡的 `podcast/docs/q1-rule-trial-ep62-handoff.md`。步驟順序：

1. 確認 18:30 的 post-close 已把 registry 的 active 切到 ep62（fri／2026-10-09）、T86 已公布、沒有別的 ep62 scanner 正在跑。
2. 先啟動 watcher（`nohup caffeinate -i …`），再用 `pgrep -fl '^node .*check-q1-trial-pin\.mjs ep62 --watch'` 確認它活著。
3. 跑正式 scanner，參數要帶：
   - `--selection-policy` A3
   - `--verified-closure-last-session 2026-10-08`
   - `--no-policy-ledger-write`
   - `--no-history-write`

   跑完再跑 `check-q1-trial-pin.mjs ep62`，結果要是 READY。
4. 只跑 scanner，**不要跑 preflight 或 run-slot**。

## 3. EP60 正式登記的前置條件

冷卻規則對「過去集數的本機帳本」採 fail-closed（檢查失敗就整個停住）：

- 只要 `ep60/published-calls.json` 存在，同資料夾就必須有 `biaotai-scan.json`，而且 `official_date_gate=PASS`，否則 EP62 掃描會整次中止。
- 補登 EP60 時，帳本和 scan 要一起放；暫不登記就先不要放 `published-calls.json`。

### EP60 補發卡：照原觀察週計分（本人 10-06 裁定）

- 成品在同目錄的 `ep60-cards-scored/`，包含 4 張 PNG、HTML、card-data、projection 和出卡時用的 presentation。
- 封面寫「名單依 10/2 收盤資料決定，照 10/5–10/8 計分」，卡② EP58 用正常開獎。
- 正式登記 EP60 時，published-calls 和 forecast-contracts 要照原觀察週 2026-10-05～10-08 計分，**不要標成僅追蹤**。

## 4. 本人裁決補進 `podcast/decisions/owner-rulings.jsonl`

內容在同目錄的 `owner-rulings-append.jsonl`，共 7 筆，`id` 留成 `R???`。請依 Mac 上最新的編號往下接（VM 上最後一筆是 R058）。這個檔只能往後加，舊行不改。

## 5. 還沒做、要知道的事

- **① 試行是 fail-closed**：營收缺件、週四沒抓好、滿 26 週，① 都會連同 ②③④ 整組停發。「① 資料不足但 ②③④ 照出」的狀態另案處理。
- **研究主線**：兩位 reviewer 仍可能引用不同版本的額外來源；共同證據快照與公開時間的機械 gate 另案。
- **出卡程式的三個小改動**（封面百分比重複四捨五入、字型路徑寫死、晚發標示）在 `ep60-presentation-sandbox.diff`，還沒上游化。
- **IG 公開證明補登**（EP46–EP60）：要用 Mac 已登入的瀏覽器查 https://www.instagram.com/jiucaivoice/ 。這是冷卻規則與②基準的根本修法。
- **還沒有的收據**：
  - Mac 真字型的卡面閱讀驗收
  - 10/8 真資料名單
  - 週五自然排程跑完的紀錄
  - hosted CI（推分支後補看）
