# Codex review · EP50 formal provenance transition

- Reviewed at: 2026-08-29T18:52:25+08:00
- Decision: **APPROVE**
- Scope: `ep50_non_selection_transition`

## What is approved

Only a one-time EP50 provenance transition for the legacy policy-ledger row that predates `producer:scan_biaotai.py`. This approval does not authorize a selection-policy change, roster change, publication, or retroactive ledger rewrite.

## Evidence checked

- The pre-result frozen authority is A3: `a3-sector-first-r1-2026-08-23`, policy SHA `06d1f33bd761c854af6c5febac93d8a9b881f6bf9744ddbd05e2a39528f38e83`.
- Historical producer commit `c6f05b11ce0125c08b59bef054b8de6cf1933f7d` contains `podcast/tools/scan_biaotai.py` with SHA `2bc56bc4d0abdb5f290981f9000a64cd8b600510235bf9cc97034b535a17a22f`.
- The four historical selection artifacts remain byte-identical: scan `29db988c...`, first pass `95307223...`, preflight `fe75efab...`, finalization `1cc56d91...`.
- Ledger revision 4, run id `81267cf1fc858fd46f0f78538043c8d629f6e39b8fd81dccf455ba8877cbcd10`, freezes q1 empty; q2 `3374,3406`; q3 `6435,6291`; q4 `6515,5274`.
- A current frozen-cache replay completed before the observation window with current scanner SHA `4556a29a...`, all source/date gates PASS, A3 policy exact, and the same six-stock roster. Its selection snapshot is `85a674155b79db5a34d096756bd3a1c11a49b2d95cb4345c4cc4f2480376eedc`.
- The A2 rerun is rejected as an unauthorized policy rollback. No A2 or manually selected Q1 stock is approved by this review.

## Boundary

If any bound artifact, ledger row, historical git blob, frozen source manifest, policy identity, replay roster, or review source changes, this approval is void and the formal gate must fail closed.
