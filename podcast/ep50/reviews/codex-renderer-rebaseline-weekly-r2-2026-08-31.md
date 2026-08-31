# Codex renderer rebaseline review｜weekly fixed title R2

RENDERER_REBASELINE_REVIEW: v1
REVIEWER: Codex
REVIEW_SUBJECT_SHA256: 6b67d0c00f39926361f1063b89f7e2bf180ba5d1083b7c4ca2640747a8eefd48
DECISION: PASS

實審 subject before／after：shared weekly profile 移除 `episode_from_ep50`，`weekly_taiwan_watch` 恢復所有集數固定 series h1；renderer 只在 `weekly_event_review` 輸出與套用 exact dynamic override。visual lock 新增 element、`.cover-title` class、任意位置 specificity、跨 scope 與 exact declaration guards。

shared dependency 會影響 `weekly_taiwan_watch` 與 `weekly_event_review`，兩個 role 都已由 EP50 release gate 重算 exact HTML。current card-process receipt、visual-signoff、source/template/card/card-role projection 皆以 probe 當下 bytes 通過；四張 weekly watch 與五張 event review current PNG 已實看，只有固定主標封面像素因本輪改字。
