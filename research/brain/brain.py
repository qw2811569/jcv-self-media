#!/usr/bin/env python3
"""Import and check the private strategy-brain ledger."""

import argparse
import subprocess
import sys
from pathlib import Path

if sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import hypotheses
from checks import audit
from import_step1 import build_import, by_key
from storage import (
    BrainError, advance_integrity, atomic_write, child, json_bytes, lock_data,
    prior_report, read_records, receipt,
)


def current_program():
    root = Path(__file__).resolve().parents[2]
    try:
        commit = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
        path = str(Path(__file__).resolve().parent.relative_to(root))
        changed = subprocess.check_output(
            ["git", "-C", str(root), "status", "--porcelain", "--", path], text=True,
        )
    except (OSError, subprocess.CalledProcessError) as exc:
        raise BrainError("cannot establish the import program commit") from exc
    if changed:
        raise BrainError("commit changes to research/brain before importing")
    return commit


def merge_import(records, strategies, settlements):
    existing = by_key(records["strategies"], "strategy_id", "existing strategies")
    new_strategies = []
    for row in strategies:
        if row["strategy_id"] not in existing:
            new_strategies.append(row)
            continue
        old = existing[row["strategy_id"]]
        known_version_count = len(row["versions"])
        prefix = {**old, "versions": old["versions"][:known_version_count]}
        if prefix != row:
            raise BrainError(f"strategy content already recorded under {row['strategy_id']}")
    prior = by_key(records["settlements"], "settlement_id", "existing settlements")
    new_settlements = []
    for row in settlements:
        if row["settlement_id"] not in prior:
            new_settlements.append(row)
            continue
        old = prior[row["settlement_id"]]
        if old != {**row, "program": old["program"]}:
            raise BrainError(f"settlement content already recorded under {row['settlement_id']}")
    records["strategies"].extend(new_strategies)
    records["settlements"].extend(new_settlements)
    return new_strategies, new_settlements


def finish(root, action, errors, details, integrity=None):
    correction_count = ""
    if action == "check":
        details.setdefault("superseded", None)
        count = details["superseded"]
        correction_count = f", superseded={count if count is not None else 'unknown'}"
    payload = {"ok": not errors, "errors": errors, **details}
    if not errors:
        payload["integrity"] = integrity
    path = receipt(root, action, payload)
    if errors:
        print(f"{action}: failed ({len(errors)} issues{correction_count}); receipt: {path.name}", file=sys.stderr)
        return 1
    advance_integrity(root, path)
    population = details["population"]
    print(f"{action}: ok; strategies={details['strategies']}, official={population['official']}, "
          f"shadow={population['shadow']}, conflicts={len(details.get('conflicts', []))}{correction_count}; receipt: {path.name}")
    return 0


def run(args):
    with lock_data(args.data_dir, create=args.action == "import-step1") as root:
        if args.action == "hyp":
            try:
                return hypotheses.run(root, args)
            except (ValueError, TypeError, KeyError, AttributeError) as exc:
                print(f"hyp: {exc}", file=sys.stderr)
                return 3
        details = {}
        try:
            prior = prior_report(root)
            hypotheses.recover_registration(root, prior)
            records = read_records(root)
            details = {
                key: prior[key] for key in (
                    "sources", "conflicts", "source_gaps", "step1_contract_checks",
                    "candidate_differences", "candidate_difference_counts",
                ) if key in prior
            }
            if args.action == "import-step1":
                strategies, settlements, details = build_import(
                    args.step1, args.sources, args.podcast_repo, current_program(),
                )
                for strategy in strategies:
                    hypotheses.apply_protection(strategy, records["protected_items"])
                new_strategies, new_settlements = merge_import(records, strategies, settlements)
            details.update(hypotheses.correction_details(root))
            errors, summary, integrity = audit(records, prior.get("integrity"))
            if not any(records.values()):
                errors.append("no private strategy-brain records found")
            if integrity is not None and "reconciliation_log" in prior.get("integrity", {}):
                integrity["reconciliation_log"] = prior["integrity"]["reconciliation_log"]
            details.update(summary)
            if args.action == "import-step1" and not errors:
                parent = child(root, "strategies", directory=True)
                parent.mkdir(mode=0o700, exist_ok=True)
                for row in new_strategies:
                    path = child(parent, f"{row['strategy_id']}.json")
                    atomic_write(path, json_bytes(row))
                hypotheses.append_rows(child(root, "settlements.jsonl"), new_settlements)
                details["added"] = {"strategies": len(new_strategies), "settlements": len(new_settlements)}
        except (BrainError, ValueError, OSError, KeyError, TypeError) as exc:
            errors = [str(exc)]
            integrity = None
        return finish(root, args.action, errors, details, integrity)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    check = actions.add_parser("check", help="validate the private data and write a receipt")
    daily = actions.add_parser("settle-daily", help="settle the oldest outstanding owner ruling")
    for option in ("--data-dir", "--podcast-root", "--work-dir", "--status-file", "--alert-file", "--quadrant-map"):
        daily.add_argument(option, type=Path, required=True)
    daily.add_argument("--min-free-gib", type=float, default=13)
    daily.add_argument("--as-of", help="ISO timestamp with timezone")
    import_step1 = actions.add_parser("import-step1", help="import the Step1 historical account")
    for action in (check, import_step1):
        action.add_argument("--data-dir", required=True, type=Path)
    import_step1.add_argument("--step1", required=True, type=Path)
    import_step1.add_argument("--podcast-repo", required=True, type=Path)
    import_step1.add_argument("--sources", required=True, type=Path, help="private pinned sources manifest")
    claim_commands = actions.add_parser("claims").add_subparsers(dest="command", required=True)
    ingest = claim_commands.add_parser("ingest-map", help="record map judgments with offline card evidence")
    for option in ("--judgment", "--evidence", "--data-dir"):
        ingest.add_argument(option, required=True, type=Path)
    ingest.add_argument("--approval", type=Path, help="approval of the exact judgment bytes")
    ingest.add_argument("--written-at", help="assert the writing time from the approval or pushed commit")
    ingest.add_argument("--source-repo", type=Path)
    ingest.add_argument("--source-commit")
    ingest.add_argument("--market-dir", type=Path, help="private root containing the evidence card paths")
    ingest.add_argument("--allow-dry-run", action="store_true")
    ig = claim_commands.add_parser("ingest-ig", help="record published IG posts from an offline export")
    for option in ("--input-dir", "--published", "--data-dir"):
        ig.add_argument(option, required=True, type=Path)
    ig.add_argument("--allow-dry-run", action="store_true")
    hypotheses.add_cli(actions)
    args = parser.parse_args()
    if args.action == "claims":
        if args.command == "ingest-ig":
            from ingest_ig import run_ingest
        else:
            from ingest_map import run_ingest
        return run_ingest(args)
    try:
        if args.action == "settle-daily":
            from settle_daily import run_daily
            return run_daily(args)
        return run(args)
    except BrainError as exc:
        print(f"{args.action}: {exc}", file=sys.stderr)
    except OSError:
        print(f"{args.action}: cannot open the private data directory or receipt", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
