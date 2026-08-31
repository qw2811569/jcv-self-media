# Codex R3 · EP50 下週族群表態 recovery sign-off

- Reviewed at: 2026-08-29T19:37:21+08:00
- Decision: **APPROVE**
- Scope: `ep50_non_selection_transition`
- correctness: **10.0 / 10**
- regression-safety: **10.0 / 10**
- audience-comprehension: **10.0 / 10**

## What is approved

Only the current A3 six-stock formal roster and an EP50-only non-selection provenance transition. Q1 remains empty; q2 is `3374,3406`; q3 is `6435,6291`; q4 is `6515,5274`. This review does not authorize a selection-policy change, roster change, Q1 fill, publication, or retroactive ledger rewrite.

## R2 blockers closed

- Card 4 Q1 again exposes the full falsifiable A3 rule: `每個交易日至少一方買超 · 全週外資投信都買 · 週漲跌在 ±3% 內 · 產業確認`. The renderer assertion, an external fixed-series QA assertion, and a negative mutation all require the same text.
- The unsigned A2 `biaotai-editorial-override.json` was removed from the episode. Its exact bytes remain recoverable from git commit `84f00ab`; a formal-carrier provenance mutation now rejects any future episode-root override as a second selection authority.
- The human-readable `biaotai-scan.md` was restored to the historical A3 version with Q1 empty. The formal gate now binds its policy version/SHA and each quadrant roster to the finalized JSON receipt.
- The unauthorized A2 rerun's EP50 entries were removed from strategy issuance cache/index; canonical issuance and the independent 2026-08-24(Mon) strategy report verify.

## Replay truth

The historical artifact snapshot `e590f1b1866c7e4c91fc124351ce13b0cdeb26efd628860da6bb9bc4f9176e92` is not byte-identical to the current-scanner replay snapshot `85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc`. Of the six canonical snapshot components, only `sector_context_sha256` changes: `1867391d5c807036a0c654af85a3672e4eab3dd49737f009c76c9cbaf57e93a3` becomes `8c16e8bbbbb4058afcf79c373acb790238ba019ea58d7ade34e8127b7ee8f577`.

The historical `c6f05b1` scanner used `raw R<=+2% or excess>+5pp`; after `84f00ab`, the current scanner uses `raw event-aware R<=+3% or excess>+5pp`. 神達 3706 returned +2.333%: the historical scanner did not trigger it, while the current scanner admitted it to the candidate set and then rejected it on the 2026-08-25(Tue) daily-accumulation gate and sector confirmation. Both generations therefore produce Q1 empty and the same six-stock final roster, but by different intermediate reasoning. The approved claim is only `exact_roster_match`, never exact artifact reproduction.

The transition validator now recomputes the historical canonical components and the replay snapshot after replacing only sector context. It also requires exact structured witnesses from both Claude and Codex; arbitrary replay hashes, widened authorization, missing witnesses, duplicated witnesses, or identity drift fail closed.

## Card result

Four 2160×2160 PNGs and 240×240 reductions were visually checked. There is no overflow, clipping, or layout drift. The first read is: no ambush stock; two stocks already launched; four stocks are risk-only. Card 3 and Card 4 use the exact same six stocks. The EP48 reveal states `1 大中／2 中／3 失準／1 平手`, labels each measurement basis, and discloses the favorable post-recording ruling that moved 興勤 from 失準 to 平手.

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
