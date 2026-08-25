# EP48 每週台股大小事：四張與週一發文視角 R7

REVIEW_SCOPE: 每週台股大小事 current 4 cards
REVIEWED_AT: 2026-08-24T15:58:00+08:00
DECISION: PASS
REVIEWER: Claude CLI 2.1.241
REVIEWER: Codex

## 主持人本輪裁決

- 刪除對一般散戶參考價值不足的大聯大／川湖／台光電除息整頁，不為湊頁數補另一個事件。
- current carousel 恰好四張：封面、PCE／GDP、輝達、Jackson Hole。
- Podcast 週五錄製可說「下週」；圖卡在 2026-08-24(Mon) 發文，公開文案必須以發文日為視角寫「本週」。
- Podcast 與研究底稿仍保留正確的除息內容；圖卡刪頁是內容壓縮，不是撤回事實。

## Current 成品

- `01-cover.png` SHA-256 `92752d07e68fd3a3dc30a435cf1a53b5aad0cb58239a3b615db9de161f005302`
- `02-preview-1.png` SHA-256 `0603672d0585da08254d655f5596e8fae30647a60cd9203fd5fa142e387fd2d3`
- `03-preview-2.png` SHA-256 `2f512ca1f625b221f5940fb2df84908bcbd3fc50218c1b1951fc5050ffd07614`
- `04-preview-3.png` SHA-256 `574aa8ea622d7d5439a4ed5aea18cf2aacdf1e57751493655252b05e45c607fc`
- 四張均為 1080×1080；folios 為 `1/4`至`4/4`。封面為「本週三件大事」，框標為「本週盯什麼」；內頁為「本週焦點 1/3」至「3/3」。
- Jackson Hole 為最後一張且是唯一深底。
- current 公開 HTML／card-data／PNG／deliverables 沒有「下週」、除息三檔、`preview-4-close` 或第五張殘留。`editorial.authored_from` 的「下週事件」只是內部 provenance，不進入公開成品。

## Claude 唯讀複核

- 實看 1080px 與 240px 縮圖後，主標、橘紅標籤與欄標可辨識，無截切或溢位。
- 核對 current roles、四張 population、本週視角、唯一深底與無除息殘留後 PASS。
- targeted tests `42/42 PASS`；review gate 為兩組／九張 PASS；card QA 三個 scope 全部 PASS。
- 週一發文視角 gate 只綁 `weekly_taiwan_watch`，沒有外溢到 `weekly_event_review` 或 Podcast。

CLAUDE-DECISION: PASS

## Codex 複核

- 獨立實看四張 current 1080px 與 240px 縮圖；結論與 Claude 一致。
- 新增週一發文視角 regression gate；封面或內頁公開文案若再寫「下週」會 fail closed。
- 已發布《下週族群風向》、《大小事後來呢》與 Podcast 本體不屬於本次重產範圍。

CODEX-DECISION: PASS
