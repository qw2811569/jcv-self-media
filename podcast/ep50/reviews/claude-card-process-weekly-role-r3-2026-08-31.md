# Claude CLI review｜CARD-WEEKLY-H1-01 role-aware receipt

- Reviewed: 2026-08-31（Asia/Taipei）
- Reviewer: Claude CLI（限定唯讀 code review；三輪 follow-up 封口）
- Scope: `check-card-process.mjs`、`card-role-projection.mjs`、對應 integration／unit tests、EP50 current gates

## Findings

1. `weekly_taiwan_watch` 的 `CARD-COVER-02=n_a` 只在 source HTML 同時具備 exact `data-series="weekly-taiwan-watch"`、exact `h1.cover-title=每週台股大小事`，且 current HTML 唯一對應 `deliverables.weekly_taiwan_watch` 時成立；不看資料夾名稱。
2. missing／duplicate role、同一 artifact 多 role、註解 marker、`x-data-series`、錯誤 h1、絕對／跳脫／反斜線 artifact path 都 fail closed；其他 role 的 invalid path 也不再被 projection 靜默丟棄。
3. JSON leaf 已封口：string 走 path normalize；array／object 遞迴；`null` 是 optional empty；number／boolean 進 errors。Unit 與 integration 同時覆蓋巢狀與頂層純量舊行為。
4. `weekly_event_review` 與 `friday_carousel` 仍必須 `CARD-COVER-02=pass` 並留下四行 finding；`--init` 不能把 weekly 的 honest `n_a` 借給其他 scope。
5. Targeted tests：99 pass／0 fail／0 skipped；current `check-card-process ep50` 與 `check-card-source-alignment ep50` 均 PASS（後者以 host ffmpeg PATH 重驗 13 張像素）。

## Non-blocking follow-up

- Repo-wide duplicate JSON object key 與 `card-output-applicability.mjs` 的獨立 signal parser 是較大的 manifest 基礎設施硬化題，不影響本輪 exact weekly role 授權結論，未納入這次修補。

DECISION: PASS
