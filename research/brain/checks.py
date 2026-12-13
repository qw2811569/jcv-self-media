"""Cross-record checks and auditable append-only state."""

import re
from datetime import date
from collections import Counter, defaultdict

from hypotheses import GateError, protected_stock_keys, validate_protected, verify_registered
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


def active_ledger(ledger, rows):
    id_key = LEDGERS[ledger]
    known = {}
    superseded = set()
    errors = []
    for row in rows:
        identifier = row[id_key]
        previous = row.get("supersedes")
        if identifier in known:
            errors.append(f"{ledger}/{identifier}: duplicate id")
        elif previous:
            if previous not in known or previous in superseded:
                errors.append(f"{ledger}/{identifier}: supersedes must point to an earlier active id")
            elif ledger == "settlements" and (
                known[previous]["ep"], known[previous]["call_id"], known[previous]["stock_code"],
                known[previous].get("population", "official"), known[previous]["origin"]
            ) != (row["ep"], row["call_id"], row["stock_code"], row.get("population", "official"), row["origin"]):
                errors.append(f"{ledger}/{identifier}: correction changes episode, call, stock, population or origin")
            else:
                superseded.add(previous)
        known[identifier] = row
    return [row for row in rows if row[id_key] not in superseded], errors


def settlement_revision_errors(row):
    base = f"{row['ep']}-{row['call_id']}"
    identifier = row["settlement_id"]
    predecessor = row.get("supersedes")
    if row["origin"] == "imported" and identifier == base:
        if predecessor is None:
            return []
    else:
        tag = "i" if row["origin"] == "imported" else "c"
        revision = re.fullmatch(re.escape(base) + rf"-{tag}([1-9]\d*)", identifier)
        if revision:
            number = int(revision.group(1))
            if tag == "i":
                expected = base if number == 2 else f"{base}-i{number - 1}"
                if number >= 2 and predecessor == expected:
                    return []
            elif predecessor == (None if number == 1 else f"{base}-c{number - 1}"):
                return []
    return [f"{identifier}: settlement id or supersedes does not match episode, call and revision"]


def current_settlements(rows):
    current = {}
    for row in rows:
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
    errors = validate_schemas(records)
    if errors:
        return errors, {}, None

    active, ledger_errors = active_ledger("settlements", records["settlements"])
    errors.extend(ledger_errors)
    active = current_settlements(active)
    _, ledger_errors = active_ledger("claims", records["claims"])
    errors.extend(ledger_errors)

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
    windows = defaultdict(set)
    imported = defaultdict(list)
    population = Counter()
    for row in records["settlements"]:
        identifier = row["settlement_id"]
        strategy_id = row["strategy_id"]
        version = row["strategy_version"]
        key = version_key(strategy_id, version)
        errors.extend(settlement_revision_errors(row))
        if row.get("prospective_verified") and (row["ep"], row["stock_code"].upper()) in seen:
            errors.append(f"{identifier}: protected item cannot count as unseen")
        if strategy_id not in strategies:
            errors.append(f"{identifier}: missing strategy {strategy_id}")
        if version is not None and key not in versions and not release_version_matches(row):
            errors.append(f"{identifier}: missing strategy version {key}")
        ref = row["rule_ref"]
        if version is None:
            if ref is not None or (row["origin"] == "computed" and row["verdict"] != "unknown"):
                errors.append(f"{identifier}: unresolved version requires a null rule and an unknown computed verdict")
        elif ref != key and not (isinstance(ref, dict) and (ref["strategy_id"], ref["version"]) == (strategy_id, version)):
            errors.append(f"{identifier}: rule_ref does not match strategy version")
        start, end = row["window"]["start"], row["window"]["end"]
        if start and end and end < start:
            errors.append(f"{identifier}: observation window reversed")
        if row.get("big") and row["verdict"] != "hit":
            errors.append(f"{identifier}: big only applies to a hit")
        if bool(row["published_at"]["value"]) != bool(row["published_at"]["proof"]):
            errors.append(f"{identifier}: published_at value and proof must be paired")
        if row["origin"] == "imported" and not row.get("supersedes"):
            imported[strategy_id].append(row)
            population[row.get("population", "official")] += row["verdict"] != "unknown"
            strategy = strategies.get(strategy_id, {})
            if row.get("population", "official") != strategy.get("population", "official"):
                errors.append(f"{identifier}: imported population does not match strategy")

    for row in active:
        start, end = row["window"]["start"], row["window"]["end"]
        if (row["verdict"] in {"hit", "miss"} and start and end
                and row.get("population", "official") == "official"
                and row.get("prospective_verified") is True
                and row["published_at"]["proof"] and row["published_at"]["value"]):
            try:
                published = date.fromisoformat(row["published_at"]["value"][:10])
            except ValueError:
                errors.append(f"{row['settlement_id']}: invalid verified publication date")
                continue
            if published.isoformat() < start:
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
            "actual": actual,
            "population": strategy.get("population", "official"),
        }
        for field, total in expected.items():
            if total != actual[field]:
                errors.append(f"{identifier}: {field} does not match the ledger")
        insufficient = False
        for version in strategy["versions"]:
            key = version_key(identifier, version["version"])
            cohort = version.get("step1_counts")
            episode_rows = [row for row in rows if row["strategy_version"] == version["version"]]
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
        "population": {key: population[key] for key in ("official", "shadow")},
        "reconciliation": reconciliation,
    }, current
