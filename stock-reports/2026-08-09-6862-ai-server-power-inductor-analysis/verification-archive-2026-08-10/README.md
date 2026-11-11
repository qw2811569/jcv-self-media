# 6862 族群研究：2026-08-10 獨立查證的過程檔（2026-10-01 從舊 worktree 救回）

## 來源

- 這裡的檔案原本只存在兩個 worktree 裡：
  - `~/app/jcv-self-media-repro.worktrees/6862-ai-server-power-inductor-analysis`
  - `~/app/jcv-self-media-repro.worktrees/6862-ai-server-power-inductor-analysis-research`
- 兩個 worktree 都掛在 `jcv-self-media-repro` 這份 clone 底下，分支 commit 為 `a3b6b83`，已經併入 `origin/main`。
- 2026-10-01 本人裁示整理舊資料夾：「看有沒有有用的東西留下來優化，沒有就刪除」。

## 為什麼這 19 個檔要留下

- 逐檔用 `git hash-object` 比對，這 19 個檔的內容在本 repo 的整個 git 歷史裡都找不到。
- 其他檔在 repo 裡都已經有相同內容。
- 原檔照原本的相對路徑放進 `analysis-worktree/` 和 `research-worktree/`，內容沒有改動。
- `MANIFEST.sha256` 記的是原檔的 SHA-256。搬過來之後已經用 `shasum -c` 驗過，19 個全部 OK。

## 值得回收進流程的內容

- `analysis-worktree/research/VERIFICATION_PLAYBOOK.md`：查證的做法，包含：
  - 五級來源層級：filing、official、regulated、media、estimate
  - 數據規格
  - 禁止清單：不能用記憶中的數字；不能把日營收和年營收混在一起；不能靠假設公式推算；查不到的就寫「查無」
  - 每家公司的檢驗流程
- `analysis-worktree/challenges.md`、`findings.md`、`VERIFICATION_SUMMARY.txt`：對初版族群邊界的系統性質疑，包括：
  - AI 伺服器電感的市場規模沒有單獨揭露
  - 每台伺服器用多少顆電感找不到出處
  - comps 清單的完整度評分是 50/100
- `analysis-worktree/research/query_strategy.md`、`data_collection_log.md`、`sources-log.jsonl`：查詢策略，以及事實驗證的軌跡。
- `research-worktree/stock-reports/.../corpus/`：早期的 INDEX、coverage、entity map、PHASE1 計畫與 pipeline 的 data-lock。注意這些是**舊版**，本報告 `corpus/` 底下的同名檔才是現行版本。

## 狀態

- 2026-10-01 時這些檔**還沒 commit**，因為本 repo 工作樹裡已經有別人未 commit 的修改。
- 要正式納入版本控制時，可以單獨 `git add` 這個資料夾。
