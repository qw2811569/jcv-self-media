#!/usr/bin/env python3
"""Import and check the private strategy-brain ledger."""

import argparse
import contextlib
import fcntl
import os
import subprocess
import sys
from pathlib import Path

from checks import audit
from import_step1 import build_import, by_key
from storage import (
    BrainError, advance_integrity, atomic_write, child, json_bytes, lock_data,
    parse_json, prior_integrity, read_records, receipt, receipt_dir, sha256,
)


@contextlib.contextmanager
def locked_ledgers(root):
    """Coordinate with writers that lock the ledger file itself."""
    with contextlib.ExitStack() as stack:
        handles = {}
        for name in ("settlements", "claims"):
            path = child(root, f"{name}.jsonl")
            fd = os.open(path, os.O_CREAT | os.O_NOFOLLOW | os.O_RDWR, 0o600)
            handle = stack.enter_context(os.fdopen(fd, "r+b"))
            fcntl.flock(handle, fcntl.LOCK_EX)
            handles[name] = handle
        yield handles


def current_program():
    root = Path(__file__).resolve().parents[2]
    return subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()


def historical_report(root):
    directory = receipt_dir(root)
    checkpoint = child(directory, ".integrity.json")
    if not checkpoint.exists():
        return {}
    name = parse_json(checkpoint.read_bytes())
    path = child(directory, name)
    raw = path.read_bytes()
    if not name.endswith(f"-{sha256(raw)[:12]}.json"):
        raise BrainError("integrity receipt fingerprint changed")
    payload = parse_json(raw)
    return {key: payload[key] for key in ("sources", "conflicts", "source_gaps",
                                          "candidate_differences", "candidate_difference_counts")
            if key in payload}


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


def append_rows(handle, rows):
    if not rows:
        return
    size = handle.seek(0, os.SEEK_END)
    raw = b"".join(json_bytes(row) for row in rows)
    if size:
        handle.seek(-1, os.SEEK_END)
        if handle.read(1) != b"\n":
            raw = b"\n" + raw
    try:
        handle.write(raw)
        handle.flush()
        os.fsync(handle.fileno())
    except OSError:
        handle.truncate(size)
        handle.flush()
        os.fsync(handle.fileno())
        raise


def finish(root, action, errors, details, integrity=None):
    payload = {"ok": not errors, "errors": errors, **details}
    if not errors:
        payload["integrity"] = integrity
    path = receipt(root, action, payload)
    if errors:
        print(f"{action}: failed ({len(errors)} issues); receipt: {path.name}", file=sys.stderr)
        return 1
    advance_integrity(root, path)
    population = details["population"]
    print(f"{action}: ok; strategies={details['strategies']}, official={population['official']}, "
          f"shadow={population['shadow']}, conflicts={len(details.get('conflicts', []))}; receipt: {path.name}")
    return 0


def run(args):
    with lock_data(args.data_dir) as root, locked_ledgers(root) as ledgers:
        details = {}
        try:
            records = read_records(root)
            previous = prior_integrity(root)
            details = historical_report(root)
            if args.action == "import-step1":
                strategies, settlements, details = build_import(
                    args.step1, args.sources, args.podcast_repo, current_program(),
                )
                new_strategies, new_settlements = merge_import(records, strategies, settlements)
            errors, summary, integrity = audit(records, previous)
            if not any(records.values()):
                errors.append("no private strategy-brain records found")
            details.update(summary)
            if args.action == "import-step1" and not errors:
                parent = child(root, "strategies", directory=True)
                parent.mkdir(mode=0o700, exist_ok=True)
                for row in new_strategies:
                    path = child(parent, f"{row['strategy_id']}.json")
                    atomic_write(path, json_bytes(row))
                append_rows(ledgers["settlements"], new_settlements)
                details["added"] = {"strategies": len(new_strategies), "settlements": len(new_settlements)}
        except (BrainError, ValueError, OSError, KeyError, TypeError) as exc:
            errors = [str(exc)]
            integrity = None
        return finish(root, args.action, errors, details, integrity)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    check = actions.add_parser("check", help="validate the private data and write a receipt")
    import_step1 = actions.add_parser("import-step1", help="import the Step1 historical account")
    for action in (check, import_step1):
        action.add_argument("--data-dir", required=True, type=Path)
    import_step1.add_argument("--step1", required=True, type=Path)
    import_step1.add_argument("--podcast-repo", required=True, type=Path)
    import_step1.add_argument("--sources", required=True, type=Path, help="private pinned sources manifest")
    args = parser.parse_args()
    try:
        return run(args)
    except BrainError as exc:
        print(f"{args.action}: {exc}", file=sys.stderr)
    except OSError:
        print(f"{args.action}: cannot open the private data directory or receipt", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
