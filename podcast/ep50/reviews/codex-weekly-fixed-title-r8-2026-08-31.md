# Codex R8｜每週台股大小事固定主標 current review

DECISION: PASS
REVIEWER: Codex

- 逐張實看 current 四張 1080px 與四張 240px：封面固定主標可讀、無裁字、無 overflow；三張內頁與本輪前 bytes 相同。
- current cover h1 逐字為「每週台股大小事」，本期事件留在 kicker「MSCI、Broadcom、美國就業」、scope 與 question，不再取代系列識別。
- `weekly_taiwan_watch` 只接受固定主標；EP50 與 EP999 動態主標都 fail closed。`weekly_event_review` 保留本期衝突主標，沒有被規則外溢。
- visual lock 同時擋 element selector、實際 `.cover-title` class selector、任意位置的 specificity override；event-review 專屬 override 必須 exact、唯一，且不得出現在 weekly_taiwan_watch。
- targeted unit／integration／visual-lock 共 74 項 PASS，`git diff --check` PASS。
