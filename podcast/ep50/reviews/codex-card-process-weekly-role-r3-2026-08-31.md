# Codex review｜CARD-WEEKLY-H1-01 role-aware receipt

- Reviewed: 2026-08-31（Asia/Taipei）
- Reviewer: Codex
- Scope: fixed weekly h1 contract、role-aware receipt、shared artifact projection、current EP50 output

## Verification

- Root cause traced to commit `ecec25c2ef9c012a5e3bdda05bf80be1fa268d28`: it changed `coverHeadlineMode` from `series` to `episode_from_ep50` and added a regression test that rejected the correct fixed title.
- Current producer accepts exact `每週台股大小事` and rejects dynamic cover titles for EP50 and EP999; `weekly_event_review` remains dynamic.
- Mutation coverage rejects missing／duplicate／wrong role、marker spoof、wrong h1、invalid relative-path syntax and non-path JSON leaves.
- Targeted role／source suites: 99 pass／0 fail／0 skipped. Weekly suites: 75 pass／0 fail／0 skipped.
- Current EP50: weekly release 2 scopes／9 cards PASS；card QA 3 scopes／13 cards PASS；visual signoff、card process、source alignment、recording binding and Friday structural deliverables PASS.
- Cover image inspected at 1080×1080; visible h1 is exact `每週台股大小事`.

DECISION: PASS
