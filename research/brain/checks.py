"""Cross-record checks and auditable append-only state."""

import re
from collections import Counter, defaultdict

from hypotheses import GateError, protected_stock_keys, validate_protected, verify_registered
from settlement_validation import informative_candidate, revision_errors, settlement_errors
from storage import LEDGERS, fingerprint, validate_schemas


COUNT_FIELDS = ("settled_n", "hit", "miss", "void")
WIN_RATE_FIELDS = re.compile(r"win_?rate|hit_?rate|勝率|命中率", re.I)
# 本人 2026-12-13 裁示（RS-69 第 6 題 A）。
MIN_INFORMATIVE_WINDOWS = 20


def episode_number(value):
    if type(value) is int and value > 0:
        return value
    if isinstance(value, str) and re.fullmatch(r"(?:EP)?[1-9]\d*", value, re.I):
        return int(re.sub(r"(?i)^ep", "", value))
    return None


def counts(rows):
    verdicts = Counter(row["verdict"] for row in rows)
    return {
        "settled_n": sum(verdicts[field] for field in COUNT_FIELDS[1:]),
        "hit": verdicts["hit"],
        "miss": verdicts["miss"],
        "void": verdicts["void"],
    }


def checkpoint(records):
    strategies = {}
    for row in records["strategies"]:
        versions = row["versions"]
        base = {key: value for key, value in row.items() if key != "versions"}
        strategies[row["strategy_id"]] = {
            "record": fingerprint(base),
            "versions": [[version["version"], fingerprint(version)] for version in versions],
        }
    return {
        "strategies": strategies,
        **{
            key: [[row[id_key], fingerprint(row)] for row in records[key]]
            for key, id_key in LEDGERS.items()
        },
        "hypothesis_ledger": [fingerprint(row) for row in records.get("hypothesis_ledger", [])],
        "protected_items": [fingerprint(row) for row in records.get("protected_items", [])],
        "hypotheses": {row["hyp_id"]: fingerprint(row) for row in records["hypotheses"]},
    }


def append_only_errors(previous, current, strategies):
    errors = []
    if previous is None:
        return errors
    for ledger in LEDGERS:
        old = previous[ledger]
        new = current[ledger]
        if new[:len(old)] != old:
            errors.append(f"{ledger}: prior record changed, was removed or was reordered")
    for name in ("hypothesis_ledger", "protected_items"):
        old = previous.get(name, [])
        if current[name][:len(old)] != old:
            errors.append(f"{name}: previous entries changed or were removed")
    for identifier, value in previous["hypotheses"].items():
        if current["hypotheses"].get(identifier) != value:
            errors.append(f"hypotheses/{identifier}: prior record changed or was removed")
    by_id = {row["strategy_id"]: row for row in strategies}
    for identifier, old in previous["strategies"].items():
        new = current["strategies"].get(identifier)
        if not new or old["record"] != new["record"]:
            errors.append(f"strategies/{identifier}: prior record changed or was removed")
            continue
        length = len(old["versions"])
        if old["versions"] != new["versions"][:length]:
            errors.append(f"strategies/{identifier}: prior version changed, was removed or was reordered")
            continue
        versions = by_id[identifier]["versions"]
        for earlier, later in zip(versions[length - 1:], versions[length:]):
            if earlier["contract"] != later["contract"] and not later.get("owner_ruling"):
                errors.append(f"strategies/{identifier}: changed contract requires a documented owner ruling")
    return errors


def status_error(row, label):
    if row.get("status", "none") != "none" and not any(
        isinstance(item, str) and item.strip()
        or isinstance(item, dict) and any(item.get(key) for key in ("path", "commit", "receipt"))
        for item in row.get("status_evidence", ())
    ):
        return f"{label}: status needs evidence (path, commit or receipt)"
    return None


def claim_ledger_errors(rows):
    known = set()
    superseded = set()
    errors = []
    for row in rows:
        identifier = row["claim_id"]
        previous = row.get("supersedes")
        if identifier in known:
            errors.append(f"claims/{identifier}: duplicate id")
        elif previous:
            if previous not in known or previous in superseded:
                errors.append(f"claims/{identifier}: supersedes must point to an earlier active id")
            else:
                superseded.add(previous)
        known.add(identifier)
    return errors


def settlement_chain_errors(row, known, claimed):
    if not isinstance(row, dict) or not all(isinstance(row.get(key), str) for key in
                                            ("settlement_id", "ep", "call_id", "origin", "stock_code")):
        return ["settlement_schema_invalid: missing or invalid settlement identity"]
    errors = revision_errors(row)
    previous = row.get("supersedes")
    if previous is not None:
        if not isinstance(previous, str) or previous not in known or previous in claimed:
            errors.append("supersedes must point to an earlier active id")
        else:
            parent = known[previous]
            fields = ("ep", "call_id", "stock_code", "origin")
            if (any(parent[key] != row[key] for key in fields)
                    or parent.get("population", "official") != row.get("population", "official")):
                errors.append("correction changes episode, call, stock, population or origin")
    return errors


def effective_settlements(rows, validate):
    # Links are an invariant of the whole ledger, including rows that were later corrected.
    known = {}
    claimed = set()
    errors = []
    identifiers = set()
    for index, row in enumerate(rows, 1):
        identifier = row.get("settlement_id") if isinstance(row, dict) else None
        issues = settlement_chain_errors(row, known, claimed)
        if isinstance(identifier, str):
            if identifier in identifiers:
                issues.append("duplicate id")
            identifiers.add(identifier)
        if issues:
            errors.extend(f"settlements/{identifier or index}: {issue}" for issue in issues)
            continue
        known[identifier] = row
        if row.get("supersedes") is not None:
            claimed.add(row["supersedes"])

    # A valid latest correction retires all its ancestors. An invalid tip retires none itself.
    superseded = set()
    active = []
    for identifier, row in reversed(known.items()):
        if identifier not in superseded:
            issues = validate(row)
            if issues:
                errors.extend(f"settlements/{identifier}: {issue}" for issue in issues)
                continue
            active.append(row)
        if row.get("supersedes") is not None:
            superseded.add(row["supersedes"])
    return active[::-1], errors, len(superseded)


def current_settlements(rows):
    current = {}
    for row in rows:
        if row["origin"] == "owner_ruled":
            continue
        key = (row["ep"], row["call_id"])
        if key not in current or row["origin"] == "computed":
            current[key] = row
    return list(current.values())



def version_key(strategy, version):
    return f"{strategy}@{version}"


def release_version_matches(row):
    """A computed episode contract is its own version, evidenced on the ledger row."""
    episode = row["ep"]
    if row["origin"] != "computed" or episode_number(episode) < 64:
        return False
    refs = [ref for ref in row.get("inputs", {}).get("source_refs", [])
            if ref.get("role") == "forecast_contract" and ref.get("kind") == "runtime_copy"]
    return (len(refs) == 1 and refs[0].get("episode") == episode
            and row["strategy_version"] == f"{episode} 發行契約 {refs[0]['sha256'][:12]}")


def audit(records, previous):
    errors = validate_schemas(records, exclude=("settlements",))
    if errors:
        return errors, {}, None

    errors.extend(claim_ledger_errors(records["claims"]))

    strategies = {row["strategy_id"]: row for row in records["strategies"]}
    versions = {}
    for identifier, strategy in strategies.items():
        error = status_error(strategy, identifier)
        if error:
            errors.append(error)
        for version in strategy["versions"]:
            key = version_key(identifier, version["version"])
            if key in versions:
                errors.append(f"{key}: duplicate version")
            versions[key] = version
            error = status_error(version, key)
            if error:
                errors.append(error)
            if version.get("change_risk") == "relaxation" and not version.get("owner_ruling"):
                errors.append(f"{key}: relaxation requires a documented owner ruling")
            first, last = (episode_number(version[field]) for field in ("first_ep", "last_ep"))
            if first and last and last < first:
                errors.append(f"{key}: episode range reversed")

    protected = records.get("protected_items", [])
    try:
        validate_protected(protected)
        verify_registered(records["hypotheses"], [fingerprint(r) for r in records.get("hypothesis_ledger", [])],
                          previous or {})
    except GateError as exc:
        return [str(exc)], {}, None
    seen = protected_stock_keys(protected)
    if protected:
        target = strategies.get(protected[0]["strategy_id"], {})
        if (target.get("uses_exam_items") is not True
                or target.get("protected_ids") != sorted(row["item_id"] for row in protected)):
            errors.append("import the reviewed identifiers for the protected strategy")
    def validate_settlement(row):
        issues = settlement_errors(row)
        if issues:
            return issues
        strategy_id = row["strategy_id"]
        version = row["strategy_version"]
        key = version_key(strategy_id, version)
        if row.get("prospective_verified") and (row["ep"], row["stock_code"].upper()) in seen:
            issues.append("protected item cannot count as unseen")
        if strategy_id not in strategies:
            issues.append(f"missing strategy {strategy_id}")
        # Owner versions are bound to their result SHA by settlement_errors.
        if (row["origin"] != "owner_ruled" and version is not None
                and key not in versions and not release_version_matches(row)):
            issues.append(f"missing strategy version {key}")
        if row["origin"] == "imported" and row.get("population", "official") != strategies.get(
            strategy_id, {}
        ).get("population", "official"):
            issues.append("imported population does not match strategy")
        return issues

    effective, ledger_errors, superseded = effective_settlements(records["settlements"], validate_settlement)
    errors.extend(ledger_errors)
    if ledger_errors:
        return errors, {"superseded": superseded}, None
    imported = defaultdict(list)
    population = Counter()
    for row in effective:
        if row["origin"] == "imported":
            imported[row["strategy_id"]].append(row)
            population[row.get("population", "official")] += row["verdict"] != "unknown"

    active = current_settlements(effective)
    windows = defaultdict(set)
    for row in active:
        start, end = row["window"]["start"], row["window"]["end"]
        if informative_candidate(row) and row["published_at"]["value"][:10] < start:
            windows[version_key(row["strategy_id"], row["strategy_version"])].add((start, end))

    reconciliation = {}
    for identifier, strategy in strategies.items():
        rows = imported[identifier] if strategy.get("step1_baseline") else [
            row for row in active if row["strategy_id"] == identifier
        ]
        actual = counts(rows)
        expected = {field: strategy[field] for field in COUNT_FIELDS if field in strategy}
        reconciliation[identifier] = {
            "expected": expected,
            "effective": actual,
            "actual": actual,
            "population": strategy.get("population", "official"),
        }
        # Step1's frozen counts describe the original import; corrections change only the effective tally.
        check_rows, check_counts = rows, actual
        if strategy.get("step1_baseline"):
            check_rows = [row for row in records["settlements"] if row.get("origin") == "imported"
                          and not row.get("supersedes") and row.get("strategy_id") == identifier]
            check_counts = counts(check_rows)
            reconciliation[identifier]["frozen_step1"] = {"expected": expected, "actual": check_counts}
        for field, total in expected.items():
            if total != check_counts[field]:
                errors.append(f"{identifier}: {field} does not match the ledger")
        insufficient = False
        for version in strategy["versions"]:
            key = version_key(identifier, version["version"])
            cohort = version.get("step1_counts")
            episode_rows = [row for row in check_rows if row.get("strategy_version") == version["version"]]
            if cohort is not None:
                if not isinstance(cohort, dict) or cohort != counts(episode_rows):
                    errors.append(f"{key}: Step1 version counts do not match the ledger")
                episodes = set(version.get("counted_episodes", ()))
                if any(episode_number(row["ep"]) not in episodes for row in episode_rows):
                    errors.append(f"{key}: settlement outside the recorded Step1 cohort")
            if len(windows[key]) < MIN_INFORMATIVE_WINDOWS:
                insufficient = True
                if any(WIN_RATE_FIELDS.search(field) for field in version):
                    errors.append(f"{key}: win-rate conclusion with insufficient samples")
        if insufficient:
            if strategy["sample_note"] != "樣本不足":
                errors.append(f"{identifier}: sample_note must say 樣本不足")
            if any(WIN_RATE_FIELDS.search(field) for field in strategy):
                errors.append(f"{identifier}: win-rate conclusion with insufficient samples")

    current = checkpoint(records)
    errors.extend(append_only_errors(previous, current, records["strategies"]))
    return errors, {
        "strategies": len(strategies),
        "superseded": superseded,
        "population": {key: population[key] for key in ("official", "shadow")},
        "reconciliation": reconciliation,
    }, current
