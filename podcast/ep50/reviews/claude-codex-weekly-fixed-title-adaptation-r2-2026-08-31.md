# EP50 每週台股大小事固定主標錄後轉譯 R2

Codex 與 Claude 以 current files 與 `recording-adaptation-chain.mjs` 的 exact 聚合配方重算 marker。current 封面 h1 逐字為「每週台股大小事」，HTML 沒有 `dynamic-headline` 或舊主標殘留；封面 PNG 與 HTML因更正而變動，三張內頁 PNG 的 SHA-256／bytes 與 R1 完全相同。

逐字稿 `18:43-20:38` 完整涵蓋 MSCI 尾盤量、Broadcom 與美國就業三件事；固定系列名是載體識別，不是主持人逐字引述。故只以 `semantic_adaptation_not_verbatim` 放行，不宣稱主持人念過「每週台股大小事」，也不代簽整集 audience／tone。

新增 canonical §4.3 與 `CARD-WEEKLY-H1-01` 明文處理與 §G、`CARD-COVER-01/02` 的例外，並保留 `weekly_event_review` 動態主標；程式 profile、validator、EP50／EP999 與跨 scope mutation 同步鎖定。

ADAPTATION_SCOPE: 每週台股大小事
ADAPTATION_REVISION: 2
CURRENT_TARGETS_SHA256: 56f30affdde6da092275a80f5d9f82844bc70808ddc01907a9088b373d7eef58
CANONICAL_CARD_FORMAT_SHA256: f1a91c537018c4aa8242c6b3295465fa2b7c4d6096e643ecb7a57e653c623a3c
TRANSCRIPT_SHA256: 4360923473269b91cac5faef5a6601a77641f93bf07dd1d1db439f9054f6ba93
REVIEW_SUBJECT_SHA256: 7c4fa775ac219bad47e1d9007da5bb80ae19bda5a9b5ac7f6dc9a4c5c6745e63
DECISION: PASS
REVIEWER: Codex
REVIEWER: Claude
