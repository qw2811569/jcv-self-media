# Codex R5 · EP50 下週族群風向最終簽核

- Reviewed at: 2026-08-29T20:41:00+08:00
- Decision: **APPROVE**
- Scope: `ep50_non_selection_transition`
- correctness: **10.0 / 10**
- regression-safety: **10.0 / 10**
- audience-comprehension: **10.0 / 10**

## 核准範圍

只核准 current A3 六檔正式名單與 EP50-only、non-selection 的歷史來源過渡。Q1 保持空榜；Q2 是 `3374,3406`；Q3 是 `6435,6291`；Q4 是 `6515,5274`。本簽核不授權改 selection policy、改名單、硬補 Q1、發布、回寫 EP48 或竄改歷史 ledger。

## 根因與流程修正

錯誤 HEAD `97c3e34` 在 A3 freeze 完成後又靜默重跑 A2，把空的第一象限改成神達／復盛應用，還把固定四象限改寫成研究角色。成因不是單一文案失誤，而是 runner 用檔案存在與殘留研究 projection 決定 lane，讓第二套 selection authority 能繞過正式 carrier。

current 修正改由正式 ranking carrier 決定 formal lane；formal carrier 與 episode-root `biaotai-editorial-override.json` 不得並存。所有 formal episode 都必須同時有 `biaotai-scan.json` 與人讀 `biaotai-scan.md`，且 md 的 policy identity 與四格 roster 必須 exact projection。EP46 非 EP50 deletion mutation 證明守衛不是單集列舉；把守衛窄回 EP50-only 時，該測試唯一轉紅。

EP50+ Friday runner 現在解析 live A3 freeze，拒絕 A2 fallback；卡 3、卡 4、frozen calls 與 forecast contracts 必須是同一批正式六檔。第一象限的完整可反證規則由 renderer、外部 QA、episode config 與 negative fixture 四處共同鎖定。

## Replay 與資料誠實

historical artifact snapshot `e590f1b1866c7e4c91fc124351ce13b0cdeb26efd628860da6bb9bc4f9176e92` 與 current-scanner replay `85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc` 並非 byte-identical；六個 canonical components 中只有 `sector_context_sha256` 不同。

歷史 scanner 使用 `raw R<=+2% or excess>+5pp`；current scanner 使用 `raw event-aware R<=+3% or excess>+5pp`。神達（3706）當週報酬 +2.333%：歷史規則不觸發，current 規則讓它進候選後，再因 2026-08-25(Tue) daily accumulation 與產業確認未過而剔除。因此可以宣稱的只有 final roster exact match，不能宣稱 artifact exact reproduction。

## 卡面與驗證

四張 2160×2160 PNG 與 240px 縮圖皆已逐張檢查，無溢出、截字或跑版。第一眼交付明確：本週沒有埋伏股；精材、玉晶光已發動；大中、沛亨、穎崴、信驊只看風險。卡 3 與卡 4 使用完全相同的六檔。卡 2 為 `1 大中／2 中／3 失準／1 平手`，逐列標出評分口徑並揭露興勤由失準改平手的錄後有利裁定。

獨立驗證結果：formal provenance + disclosure 52/52、全部 lib 244/244、targeted regression 133/133；`check-card-qa`、`check-card-source-alignment`、`check-biaotai-scan-capability`、`check-forecast-contracts`、`verify-published-calls` 全綠。Claude Round 5 從 current bytes 重跑，三項同為 10.0/10，且四張 decoded RGBA pixel hashes exact match 出圖收據。

圖卡仍未發布：`published_at=null`，URLs 與 versions 皆空。

<!-- ep50-formal-provenance-review-witness:begin -->
witness_contract: ep50-formal-provenance-review-witness-v1
episode: EP50
model: codex
scope: ep50_non_selection_transition
decision: APPROVE
transition_contract: ep50-formal-provenance-transition-v1
selection_policy_version: a3-sector-first-r1-2026-08-23
selection_policy_sha256: 06d1f33bd761c854af6c5febac93d8a9b881f6bf9744ddbd05e2a39528f38e83
historical_selection_snapshot_sha256: e590f1b1866c7e4c91fc124351ce13b0cdeb26efd628860da6bb9bc4f9176e92
historical_sector_context_sha256: 1867391d5c807036a0c654af85a3672e4eab3dd49737f009c76c9cbaf57e93a3
replay_selection_snapshot_sha256: 85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc
replay_sector_context_sha256: 8c16e8bbbbb4058afcf79c373acb790238ba019ea58d7ade34e8127b7ee8f577
replay_snapshot_relation: only_sector_context_differs_roster_exact
replay_snapshot_difference_component: sector_context_sha256
replay_snapshot_difference_reason_code: historical_scanner_normal_week_gate_2pct_to_event_aware_3pct
roster_q1: EMPTY
roster_q2: 3374,3406
roster_q3: 6435,6291
roster_q4: 6515,5274
authorization_selection_change: false
authorization_roster_change: false
authorization_publication: false
<!-- ep50-formal-provenance-review-witness:end -->
