"""Rules for one final brain-settlement/v1 row, independent of the private ledger."""

import re
from datetime import date
from functools import lru_cache

from storage import SCHEMA_DIR, parse_json, schema_errors


REVEAL_CARD_GRADES = ("confirmed", "inferred")


class SettlementValidationError(ValueError):
    def __init__(self, issues):
        self.codes = list(dict.fromkeys(issue.partition(":")[0] for issue in issues))
        super().__init__(", ".join(self.codes))


@lru_cache(maxsize=1)
def settlement_schema():
    return parse_json((SCHEMA_DIR / "brain-settlement-v1.json").read_bytes())


def publication_errors(stamp):
    value, proof = stamp["value"], stamp["proof"]
    if (value is None) != (proof is None) or (value is not None and not (value and proof)):
        return ["published_at_unpaired"]
    return []


def revision_errors(row):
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
    return ["settlement_revision_invalid: settlement id or supersedes does not match episode, call and revision"]


def informative_candidate(row):
    return (row["verdict"] in {"hit", "miss"} and row["window"]["start"] and row["window"]["end"]
            and row.get("population", "official") == "official" and row.get("prospective_verified") is True
            and row["published_at"]["proof"] and row["published_at"]["value"])


def owner_errors(row):
    if row["origin"] != "owner_ruled":
        if row.get("population") == "owner_ruled" or "reveal_card_grade" in row:
            return ["owner_ruled_origin_mismatch"]
        return []
    errors = []
    if "reveal_card_grade" in row and row["reveal_card_grade"] not in REVEAL_CARD_GRADES:
        errors.append("owner_ruled_invalid_card_grade")
    if row.get("population") != "owner_ruled" or row.get("excluded_from_formal_model_alpha") is not True:
        errors.append("owner_ruled_exclusion_required")
    refs = row.get("inputs", {}).get("source_refs", [])
    roles = {ref.get("role"): ref for ref in refs if ref.get("kind") == "runtime_copy"
             and ref.get("episode") == row["ep"] and ref.get("mtime") and isinstance(ref.get("role"), str)}
    if len(refs) != 2 or roles.keys() != {"published_calls", "owner_ruled_result"}:
        errors.append("owner_ruled_refs_invalid")
    elif row["strategy_version"] != f"{row['ep']} owner-ruled {roles['owner_ruled_result']['sha256'][:12]}":
        errors.append("owner_ruled_version_mismatch")
    if (row["verdict"] == "unknown" or "return_pct" not in row or "benchmark" not in row
            or not row["prices"] or not row["prices"]["base"] or not row["prices"]["end"]):
        errors.append("owner_ruled_result_invalid")
    return errors


def settlement_errors(row):
    spec = settlement_schema()
    errors = [f"settlement_schema_invalid: {issue}" for issue in schema_errors(row, spec, spec, "settlement")]
    if errors:
        return errors
    errors.extend(revision_errors(row))
    errors.extend(owner_errors(row))
    errors.extend(publication_errors(row["published_at"]))
    version = row["strategy_version"]
    ref = row["rule_ref"]
    if version is None:
        if ref is not None or (row["origin"] == "computed" and row["verdict"] != "unknown"):
            errors.append("unresolved_version_requires_null_rule")
    elif ref != f"{row['strategy_id']}@{version}" and not (
        isinstance(ref, dict) and (ref["strategy_id"], ref["version"]) == (row["strategy_id"], version)
    ):
        errors.append("rule_ref_mismatch")
    start, end = row["window"]["start"], row["window"]["end"]
    if start and end and end < start:
        errors.append("observation_window_reversed")
    if row.get("big") and row["verdict"] != "hit":
        errors.append("big_requires_hit")
    if informative_candidate(row):
        try:
            date.fromisoformat(row["published_at"]["value"][:10])
        except ValueError:
            errors.append("invalid_verified_publication_date")
    return errors
