"""Preregistration and RS-69 reconciliation against the private B1 checkpoint."""

import re
from collections import Counter
from datetime import datetime
from pathlib import Path

from storage import (
    BrainError, SCHEMA_DIR, atomic_write, child, fingerprint, json_bytes, jsonl,
    parse_json, prior_report, schema_errors,
)


class GateError(BrainError):
    """A missing prerequisite, reported as CLI exit 3."""


KINDS = {"official_slot_missing_from_candidate_pool": "seat_missing",
         "candidate_pool_verdict_differs": "verdict_diff"}
EXPECTED = {"seat_missing": 22, "verdict_diff": 6}
RULING = "RS-69 #5 A"
PROTECTED_FIELDS = {"item_id", "episode", "strategy_id", "ref", "reason", "ruling", "pool_strategy_id"}
REASON_FIELDS = ("reason", "evidence_ref", "filled_by", "filled_at")


def nonblank(value):
    return isinstance(value, str) and bool(value.strip())


def has_evidence(value):
    if isinstance(value, dict):
        return any(has_evidence(v) for v in value.values())
    if isinstance(value, list):
        return any(map(has_evidence, value))
    return nonblank(value)


def lines(root, name):
    path = child(root, name)
    return jsonl(path.read_bytes()) if path.exists() else []


def append_rows(path, rows):
    if rows:
        raw = path.read_bytes() if path.exists() else b""
        if raw and not raw.endswith(b"\n"):
            raw += b"\n"
        atomic_write(path, raw + b"".join(map(json_bytes, rows)))


def episode(value):
    match = re.fullmatch(r"(?:EP)?([1-9][0-9]*)", str(value), re.I)
    if not match:
        raise GateError("invalid episode identifier")
    return "EP" + match[1]


def validate_protected(rows):
    identifiers = set()
    for row in rows:
        if (not isinstance(row, dict) or set(row) != PROTECTED_FIELDS
                or row["ruling"] != RULING or not nonblank(row["reason"])
                or not has_evidence(row["ref"]) or not nonblank(row["strategy_id"])
                or not nonblank(row["pool_strategy_id"]) or not nonblank(row["item_id"])):
            raise GateError("invalid identifier or review reference in the protected inventory")
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", row["strategy_id"]):
            raise GateError("invalid protected strategy identifier")
        prefix = episode(row["episode"]) + "-"
        identifier = row["item_id"]
        if not identifier.startswith(prefix) or not re.fullmatch(r"[A-Za-z0-9]+", identifier[len(prefix):]):
            raise GateError("protected item_id does not match its episode and strategy")
        if identifier in identifiers:
            raise GateError("duplicate protected item")
        identifiers.add(identifier)
    if rows and (len(identifiers) != 2 or len({row["strategy_id"] for row in rows}) != 1):
        raise GateError("the original review identifies two items for one strategy")
    return identifiers


def reviewed_protection(source, old):
    incoming = jsonl(Path(source).read_bytes())
    if not validate_protected(incoming):
        raise GateError("the original review identifies two protected items")
    known = {row["item_id"]: row for row in old}
    proposed = {row["item_id"]: row for row in incoming}
    if any(proposed.get(key) != value for key, value in known.items()):
        raise GateError("protected inventory conflicts with its prior entries")
    return old + [row for row in incoming if row["item_id"] not in known]


def protected_stock_keys(rows):
    return {(episode(row["episode"]),
             row["item_id"][len(episode(row["episode"])) + 1:].upper())
            for row in rows}


def correction_details(root):
    path = child(root, "known-corrections.json")
    if not path.exists():
        return {"known_corrections": None, "known_corrections_status": "未提供"}
    rows = parse_json(path.read_bytes())
    schema = parse_json((SCHEMA_DIR / "brain-known-corrections-v1.json").read_bytes())
    errors = list(schema_errors(rows, schema, schema, "known_corrections"))
    if errors:
        raise GateError(", ".join(errors))
    return {"known_corrections": rows, "known_corrections_status": "已提供"}


def apply_protection(strategy, protected):
    if protected and validate_protected(protected) and strategy["strategy_id"] == protected[0]["strategy_id"]:
        strategy.update(uses_exam_items=True, protected_ids=sorted(row["item_id"] for row in protected))


def record_protection(root, prior, protected, existing, corrections):
    from storage import advance_integrity, receipt
    integrity = dict(prior.get("integrity", {}))
    if not integrity:
        raise GateError("B1 checkpoint required before installing protection")
    strategies = dict(integrity["strategies"])
    target = protected[0]["strategy_id"]
    path = child(child(root, "strategies", directory=True), target + ".json")
    changed_strategy = None
    if not path.exists() or target not in strategies:
        raise GateError("protected strategy and B1 checkpoint disagree")
    row = parse_json(path.read_bytes())
    if row["strategy_id"] != target:
        raise GateError("protected strategy identifier disagrees with filename")
    base = {k: v for k, v in row.items() if k != "versions"}
    revised = dict(base)
    apply_protection(revised, protected)
    old = {**revised, "uses_exam_items": False, "protected_ids": []}
    baseline = strategies[target]["record"]
    if base not in (old, revised) or baseline not in (fingerprint(old), fingerprint(revised)):
        raise GateError("unexpected protected strategy content; review the discrepancy")
    if base == old and baseline != fingerprint(old):
        raise GateError("strategy protection was rolled back")
    if base != revised:
        changed_strategy = {**row, **revised}
    strategies[target] = {**strategies[target], "record": fingerprint(revised)}
    updated = {**integrity, "strategies": strategies,
               "protected_items": [fingerprint(item) for item in protected]}
    details = {k: v for k, v in prior.items() if k not in ("schema", "action", "recorded_at")}
    details.update(integrity=updated, **corrections)
    append_rows(child(root, "holdout-protected.jsonl"), protected[len(existing):])
    if changed_strategy is not None:
        atomic_write(path, json_bytes(changed_strategy))
    advance_integrity(root, receipt(root, "hyp-protect", details))


def inventory(prior, settlements):
    differences = prior.get("candidate_differences")
    if not isinstance(differences, list) or not isinstance(prior.get("candidate_difference_counts"), dict):
        raise GateError("B1 candidate differences are missing")
    if any(not isinstance(row, dict) or not nonblank(row.get("kind")) for row in differences):
        raise GateError("invalid B1 difference")
    if Counter(row["kind"] for row in differences) != prior["candidate_difference_counts"]:
        raise GateError("B1 difference counts disagree with its item list")
    hashes = [[row["settlement_id"], fingerprint(row)] for row in settlements]
    old = prior["integrity"]["settlements"]
    if hashes[:len(old)] != old:
        raise GateError("B1 imported settlements disagree with the checkpoint")
    official = {row["settlement_id"]: row for row in settlements[:len(old)]
                if row.get("origin") == "imported" and row.get("population", "official") == "official"}
    expected = {}
    for diff in differences:
        kind = KINDS.get(diff["kind"])
        if kind is None:
            continue
        key = diff.get("settlement_id")
        record = official.get(key)
        if (not record or key in expected or record["ep"] != episode(diff["ep"])
                or record["stock_code"] != diff["stock_code"]):
            raise GateError("B1 difference does not identify one imported official seat")
        expected[key] = {"item_id": key, "kind": kind, "episode": record["ep"],
                         "strategy_id": record["strategy_id"]}
    if Counter(row["kind"] for row in expected.values()) != EXPECTED:
        raise GateError("incomplete B1 difference inventory (expected 22 seats and 6 verdicts)")
    return expected


def reconcile(root, expected, prior_hashes):
    """Append missing templates; only an explicit, sourced completion closes an item."""
    states = {}
    path = child(root, "reconcile-rs69.jsonl")
    history = lines(root, path.name)
    if [fingerprint(row) for row in history[:len(prior_hashes)]] != prior_hashes:
        raise GateError("previous reconciliation reason or evidence changed")
    for row in history:
        key = row.get("item_id")
        identity = expected.get(key)
        if not identity or any(row.get(k) != v for k, v in identity.items()):
            raise GateError("reconciliation entry does not match the B1 inventory")
        if key in states and states[key]:
            raise GateError("completed reconciliation entry cannot be revised")
        filled_at = row.get("filled_at")
        if nonblank(filled_at):
            try:
                datetime.fromisoformat(filled_at.replace("Z", "+00:00"))
            except ValueError:
                raise GateError("invalid reconciliation filled_at timestamp")
        states[key] = (nonblank(row.get("reason")) and has_evidence(row.get("evidence_ref"))
                       and nonblank(row.get("filled_by")) and nonblank(row.get("filled_at")))
    templates = [{**row, **dict.fromkeys(REASON_FIELDS)} for key, row in expected.items()
                 if key not in states]
    append_rows(path, templates)
    return [row for key, row in expected.items() if not states.get(key)]


def validate_case(case, protected):
    if not isinstance(case, dict):
        raise GateError("validation needs structured case identifiers")
    ep = episode(case.get("episode"))
    code = case.get("stock_code")
    strategy = case.get("strategy_id")
    if not nonblank(code) or not re.fullmatch(r"[A-Za-z0-9]+", code) or not nonblank(strategy):
        raise GateError("validation needs episode, stock_code and strategy_id")
    if (ep, code.upper()) in protected:
        raise GateError("protected item cannot be counted as unseen")
    return ep, code, strategy


def validate_registration(row, protected):
    spec = parse_json((SCHEMA_DIR / "brain-hypothesis-v1.json").read_bytes())
    errors = list(schema_errors(row, spec, spec, "hypothesis"))
    if errors:
        raise GateError(", ".join(errors))
    if not has_evidence(row["registered_at"]["proof"]):
        raise GateError("registered_at.proof is missing")
    from hypothesis_scoring import stamp, utc_now, validate_design
    now = utc_now()
    if stamp(row["registered_at"]["value"]) > now:
        raise GateError("registered_at cannot be in the future")
    validate_design(row, protected)
    if row.get("kind") in ("monthly_rank", "institutional_flow") and any(
            now >= stamp(week["start"]) for week in row["frozen"]["test_cases"]):
        raise GateError("registration closed when the first observation window opened")


def check_history(rows, prior_hashes):
    known = {}
    replaced = set()
    for row in rows:
        key = row["hyp_id"]
        old = row.get("supersedes")
        if key in known or (old is not None and (old not in known or old in replaced)):
            raise GateError("duplicate hyp_id or supersedes does not identify an earlier active entry")
        known[key] = fingerprint(row)
        if old is not None:
            replaced.add(old)
    if any(known.get(k) != v for k, v in prior_hashes.items()):
        raise GateError("previously registered content was changed or removed")
    return known


def add_cli(actions):
    parser = actions.add_parser("hyp", help="check and preregister private hypotheses")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("check", "register", "list"):
        sub = commands.add_parser(name)
        sub.add_argument("--data-dir", type=Path, required=True)
        if name == "check":
            sub.add_argument("--import-protected", type=Path, metavar="REVIEWED_JSONL")
            sub.add_argument("--counts-only", action="store_true")
            sub.add_argument("--hyp-id")
            sub.add_argument("--observations", type=Path)
        elif name == "register":
            sub.add_argument("--input", type=Path, required=True)


def recover_registration(root, prior):
    """Complete only the last row whose exact bytes the active receipt authorized."""
    row = prior.get("registered_row")
    if prior.get("action") != "hyp-register" or not isinstance(row, dict):
        return
    expected = prior["integrity"]["hypothesis_ledger"]
    path = child(root, "hypotheses.jsonl")
    recorded = [fingerprint(item) for item in lines(root, path.name)]
    if recorded + [fingerprint(row)] == expected:
        append_rows(path, [row])


def verify_registered(rows, ledger_hashes, integrity):
    known = check_history(rows, integrity.get("hypotheses", {}))
    if ledger_hashes != integrity.get("hypothesis_ledger", []):
        raise GateError("hypothesis ledger does not match authorized registrations")
    if integrity and known != integrity["hypotheses"]:
        raise GateError("unregistered hypothesis in legacy directory")
    return known


def run(root, args):
    from storage import advance_integrity, read_hypotheses, receipt
    prior = prior_report(root)
    integrity = prior.get("integrity", {})
    recover_registration(root, prior)
    rows = read_hypotheses(root)
    path = child(root, "hypotheses.jsonl")
    ledger_hashes = [fingerprint(row) for row in lines(root, path.name)]
    verify_registered(rows, ledger_hashes, integrity)
    if args.command == "list":
        for row in rows:
            print(row["hyp_id"])
        return 0

    corrections = correction_details(root)
    protected = lines(root, "holdout-protected.jsonl")
    old_protected = integrity.get("protected_items", [])
    hashes = [fingerprint(row) for row in protected]
    if hashes[:len(old_protected)] != old_protected:
        raise GateError("protected inventory changed or was removed")
    validate_protected(protected)
    if getattr(args, "import_protected", None):
        if not integrity:
            raise GateError("B1 checkpoint required before installing protection")
        proposed = reviewed_protection(args.import_protected, protected)
        record_protection(root, prior, proposed, protected, corrections)
        protected = proposed
        prior = prior_report(root)
        integrity = prior["integrity"]
    expected = inventory(prior, lines(root, "settlements.jsonl"))
    missing = reconcile(root, expected, integrity.get("reconciliation_log", []))
    log_hashes = [fingerprint(r) for r in lines(root, "reconcile-rs69.jsonl")]
    if (integrity.get("reconciliation_log") != log_hashes
            or any(prior.get(key) != value for key, value in corrections.items())):
        integrity = {**integrity, "reconciliation_log": log_hashes}
        details = {k: v for k, v in prior.items() if k not in ("schema", "action", "recorded_at", "registered_row")}
        advance_integrity(root, receipt(root, "hyp-check", {**details, **corrections, "integrity": integrity}))
    counts = Counter(row["kind"] for row in missing)
    print(f"seat_missing={counts['seat_missing']} verdict_diff={counts['verdict_diff']} protected={len(protected)}")
    if missing and not getattr(args, "counts_only", False):
        print("missing:", " ".join(row["item_id"] for row in missing))
    if len(protected) == 2 and integrity.get("protected_items") != [fingerprint(item) for item in protected]:
        raise GateError("install the reviewed inventory with --import-protected before registration")
    if missing or len(protected) != 2:
        return 3
    keys = protected_stock_keys(protected)
    if args.command == "check":
        if bool(args.observations) != bool(args.hyp_id):
            raise GateError("provide both --hyp-id and --observations")
        if args.observations:
            row = next((r for r in rows if r["hyp_id"] == args.hyp_id), None)
            if row is None:
                raise GateError("unknown hypothesis")
            from hypothesis_scoring import score
            result = score(row, parse_json(args.observations.read_bytes()), keys)
            result["superseded"] = any(r.get("supersedes") == row["hyp_id"] for r in rows)
            print(json_bytes(result).decode().strip())
        return 0
    row = parse_json(args.input.read_bytes())
    validate_registration(row, keys)
    known = check_history(rows + [row], integrity.get("hypotheses", {}))
    # The receipt commits the registration before publishing its recoverable ledger row.
    updated = {**integrity, "hypotheses": known,
               "hypothesis_ledger": ledger_hashes + [fingerprint(row)],
               "protected_items": [fingerprint(item) for item in protected]}
    details = {k: v for k, v in prior.items() if k not in ("schema", "action", "recorded_at", "integrity")}
    advance_integrity(root, receipt(root, "hyp-register", {**details, **corrections, "integrity": updated, "registered_row": row}))
    append_rows(path, [row])
    return 0
