# EP48 IG 橘紅標籤與 Jackson Hole 文案 R6

REVIEW_SCOPE: 每週台股大小事 current 5 cards
REVIEWED_AT: 2026-08-24T15:07:09+08:00
DECISION: PASS
REVIEWER: Claude
REVIEWER: Codex

## 使用者本輪裁決

- 圖卡供 IG 使用，橘紅標籤不可維持 15–18px 小字。
- Jackson Hole 的判讀改為：`目前中性。等原文出來，再看有沒有改變利率條件。`
- 已發布的 `下週族群風向` 不得更動。

## Current 成品

- `.detail-label`：`24px / 700`
- `.watch-label`：`22px / 700`
- `.time`：`21px / 700`
- 卡 4 PNG：1080×1080，SHA-256 `ee11581459dfe56ccd37d51678ff437ff97ea4281741c6485f4bc79cef375eb8`
- 指定文案在 `editorial.json`、`card-data.json` 與 HTML 逐字一致；公開 current 三層均無 `講者與發言`。

## Claude 唯讀複核

Claude CLI 2.1.241 直接讀 current 成品後確認：

- 卡 4 原生 1080px 與暫存 240px 均可辨識橘紅標籤，無碰撞或越界；暫存已刪。
- 三層指定文案 exact 一致，舊字串搜尋為 0。
- current CSS 三組字級／字重 exact 符合上列值。
- targeted tests 39/39 PASS；weekly review gate 與三份 HTML card QA PASS。
- `editorial.review.status=pending` 是等待本輪雙審的暫態，不構成文案 blocker。

CLAUDE-DECISION: PASS

## Codex 複核

- 親眼檢查 1080px 五張 weekly、五張 event-review 與 240px 縮圖；資訊層級、折行與邊界無 blocker。
- renderer 加入瀏覽器 computed-style gate；若把 `.detail-label` 改回 15px 或 `.watch-label` 改回 18px，測試會失敗，不是只靠人工記憶。
- `node --test tools/lib/weekly-taiwan-watch.test.mjs tools/lib/weekly-taiwan-watch-visual-lock.test.mjs`：39/39 PASS。
- `node tools/check-weekly-taiwan-watch.mjs ep48 --slot fri --stage review`：2 組／10 張 PASS。
- `node tools/check-card-qa.mjs ep48`：3 scopes／14 cards PASS。
- 已發布 `下週族群風向` 的 HTML＋4 PNG SHA-256 與發布後鎖定值 exact 相同。

CODEX-DECISION: PASS
