# EP50 下週族群風向：Q1 空榜與兩項文案債裁定

> **SUPERSEDED_IN_PART（2026-08-30(Sun)）**：主持人後續裁定已由
> `decision-2026-08-30-q1-research-mainline-projection-supersedes-empty-state.md`
> 取代本檔「本集裁定」的 Q1 空榜、封面 0 檔與 N7。四碼 fail-closed 邊界與 N6 仍有效。

日期：2026-08-30(Sun)

## 本集裁定

- Q1 仍是 0 檔；Q2 為精材 3374、玉晶光 3406，Q3 為大中 6435、沛亨 6291，Q4 為穎崴 6515、信驊 5274。
- Q1 四道主關只解釋埋伏格，不是六檔共同入榜條件。Q1 格內維持真正空白，不放 near-miss、比較股、未計分候選或註解。
- 封面維持既有系列節奏：中文與數字間留半形空格；副標只用一段橘色標出「埋伏 0 檔」。
- forecast role 的可見四碼代號必須屬於 frozen formal calls；EP48 起同時由 browser QA 與 freeze 前 gate 擋下未宣告代號。

## 明文 defer

### 四碼掃描的刻意 fail-closed 邊界

`2026 年報` 與 `1000 股` 這類可見文字，字面上無法和「股票代號 2026／1000＋名詞」可靠區分，因此 browser QA 與 freeze 前 gate 都刻意攔下，不用寬泛 regex 放行。若未來公開文案確實需要這類寫法，必須另做帶理由、可驗證的宣告式 non-ticker marker，並讓兩道 gate 同時驗證；不得用 skip 或關閉 gate 繞過。

兩道 gate 的公開文字邊界以 browser rendered text 為準：封面、卡③、卡④都掃，卡②前集開獎刻意排除；相鄰 inline、零寬格式字元、CSS pseudo-content 與卡面腳本完成後才出現的文字都不得漏。頁面仍有 pending timer／interval／animation frame 時，freeze 必須逾時阻擋，不能搶先封存；`display:none`／`opacity:0` 的不可見文字則不形成公開 call。

### N6：`3 中／7 檔` 與 `8 中`

本集不改。現行 score strip 的四個 verdict 是「大中／中／失準／平手」，而摘要把大中併入命中數。要改名必須同時決定系列級上位詞、歷史卡可比性與 `calls-stats.mjs` 聚合口徑，不能在 EP50 單集臨時造第五個判定詞。未來如改，須另立系列級 decision 並附歷史 migration。

### N7：Q1 rule 的 `產業確認` 換行

本項已由新 Q1 語意整體取代，標記為 `OBSOLETE_BY_Q1_SEMANTIC_REPLACEMENT`；不再作為待修版面債。

N6 仍是有理由的 defer；N7 已因 Q1 語意更換而過時。
