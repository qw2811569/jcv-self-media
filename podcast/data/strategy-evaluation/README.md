# Q1 strategy evaluation authorities

## Two experiments must never share an identity

- `issuance-cache.json` / `issuance-index.json` /
  `strategy-evaluation-ledger.jsonl` / `strategy-evaluation-report.json` are the
  historical `q1-a2-live-vs-a1-shadow` authority. Their arm names, settlement
  keys, and hash chain are append-only and must not be renamed to A3/A2.
- `a3-a2-issuance-cache.json` / `a3-a2-issuance-index.json` are the prospective
  `q1-a3-live-vs-a2-shadow` issuance authority. They start at EP52 Friday and
  record both arms before the outcome window opens.

EP50 is source-ready but remains `SHADOW_ONLY`; it is not backfilled into the
A3/A2 cohort. Its preflight receipt did not freeze an A2 shadow arm under the
new contract, so it is not a paired strategy observation even though its
published roster remains A3.

## EP52+ fail-closed rule

For an A3 Friday episode from EP52 onward, `preflight-new-call.mjs` must write a
`strategy_cohort` that:

1. pins the immutable governance projection plus the exact A3 live and A2
   shadow policy bytes; mutable `current_episode_state` is intentionally not
   part of the governance identity;
2. resolves `a3_live` and `a2_shadow` from one first-pass scan, one set of raw
   price responses, and one shared source proof;
3. is hash-bound by the preflight receipt and finalization marker; and
4. is registered append-only before the episode can pass issuance registration.

Missing cohort, changed policy bytes, changed roster/source proof, or a cohort
attached before EP52 all block finalization or registration.

The projected governance fields are immutable. A later promotion or policy
change must use a new versioned freeze path/experiment contract; it must not
rewrite the authority used by already registered cohorts.

The legacy A2/A1 cache still pins the whole episode registry. After a registry
bump, run `node podcast/tools/strategy-evaluation-loop.mjs --as-of YYYY-MM-DD`
with the current Asia/Taipei date, review the refreshed legacy authorities, and
commit them in the same change before expecting the CI registration gate to pass.

An empty arm is recorded as `paired_admissible: false` with `a3_no_position` or
`a2_no_position`; it is never silently treated as a zero-return position. Each
receipt calls this only `prospective_pairing_intent`, and each index entry keeps
`settlement: null` until an outcome contract exists.

The A3/A2 files are issuance evidence, not a performance claim. Outcome
collection and an A3/A2 report must be added under the same experiment identity
before anyone reports superiority or changes the live policy automatically.

## Research-mainline buried-stock experiment

`research-mainline-shadow-v1` is a third, independent experiment. It must not
borrow the A3/A2 or historical Q1 identity, ranking, settlement, or score. Its
canonical policy and index are:

- `research-mainline-shadow-policy-v1.json`
- `research-mainline-shadow-index.json`

Each episode freezes `ep<N>/research-mainline-shadow-issuance.json`. EP50 is an
optional weekend `PILOT` with sequence 0 and does not count toward cadence;
EP52+ Friday episodes are mandatory `WEEKLY` sequences. The selection method,
Monday-open execution, user verdict boundaries, CASH/MISSED distinction, and
fixed four-sequence review rule are documented in
`research-mainline-shadow-v1.md` and enforced by
`tools/check-research-mainline-strategy.mjs`.

Every issuance also pins exactly one
`ep<N>/research-mainline-candidate-universe-<YYYY-MM-DD>.json`. The universe
must record both the next-week MOPS window and supply-chain peer expansion;
selected stocks must already be marked for deep dive. This makes discovery
auditable without making the false claim that the scan exhausts every stock.
