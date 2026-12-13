"""Translate explicitly supported fields in a frozen podcast contract."""

import re

from settle_rules import validate_rule


NUM = r"[+-]?[0-9]+(?:\.[0-9]+)?"
TOTAL = "excess_return_vs_taiex_total_return_pp"
LEGACY = "excess_return_vs_taiex_pp"
ABSOLUTE = "individual_total_return_adjusted_pct"
OPEN = {
    "monday_open_to_friday_close_return_pct",
    "first_trading_day_open_to_friday_close_return_pct",
    "first_trading_day_open_to_last_trading_day_close_return_pct",
}


def band(verdict, *when, big=False):
    result = {"verdict": verdict, "when": [list(check) for check in when]}
    if big:
        result["big"] = True
    return result


def comparison(verdict, expression):
    single = re.fullmatch(rf"excess (<=|>=|<|>) ({NUM})", expression)
    if single:
        return band(verdict, single.groups())
    inclusive = re.fullmatch(rf"({NUM}) <= excess <= ({NUM})", expression)
    if inclusive:
        return band(verdict, (">=", inclusive[1]), ("<=", inclusive[2]))
    raise ValueError("unsupported_frozen_threshold")


def guard(spec):
    atoms = []
    for atom in spec["atoms"]:
        if not isinstance(atom, dict):
            raise ValueError("untyped_frozen_guard")
        translated = {key: atom[key] for key in ("reducer", "op", "value")}
        translated["metric"] = {
            "foreign_lots_window_sum": "foreign_lots",
            "trust_lots_window_sum": "trust_lots",
        }.get(atom["metric"], atom["metric"])
        if "min_days" in atom:
            translated["min_days"] = atom["min_days"]
        atoms.append(translated)
    return {"connector": spec["connector"], "atoms": atoms}


def compile_profile(document, call_id):
    """Compile the particular call's own profile. Unrecognized rulers fail closed."""
    matches = [item for item in document["contracts"] if item["call_id"] == call_id]
    if len(matches) != 1:
        raise ValueError("missing_or_duplicate_frozen_call")
    contract = matches[0]
    profile = document["profile_snapshots"][contract["contract_profile"]]
    threshold = profile.get("threshold") or profile["stage_b_threshold"]
    metric = threshold["metric"]
    rule = {"price_basis": "adjusted_prior_close", "benchmark": None}
    if metric in (TOTAL, LEGACY):
        if metric == LEGACY and document["benchmark"] != "individual_total_return_minus_TAIEX_FMTQIK_price_return_pp":
            raise ValueError("unresolved_legacy_benchmark")
        rule.update(metric="excess_pp", benchmark="taiex_total" if metric == TOTAL else "taiex_price")
        hit = threshold["hit"]
        partial = threshold.get("partial")
        if hit == "excess <= +2（含貼平大盤）":
            hit = "excess <= +2"
        if partial == "（無平手帶）" or partial == "無平手帶":
            partial = None
        rule["bands"] = [comparison("hit", hit), comparison("miss", threshold["miss"])]
        if partial:
            rule["bands"].append(comparison("void", partial))
        if profile.get("stage_a_red_day_guard"):
            stage = profile["stage_a_red_day_guard"]
            if "一律只用觀察窗期末超額報酬" not in profile.get("note", ""):
                definition = stage.get("definition", "")
                basis = stage.get("price_basis", "")
                if ((stage.get("metric"), stage.get("threshold"), stage.get("verdict_if_fired")) !=
                    ("red_days_in_window", ">= 3 of 5 trading days", "失準")
                    or not all(clause in definition for clause in ("收盤 > 前一交易日收盤", "收盤 > 開盤", "取較大值"))
                    or "除權息還原" not in basis):
                    raise ValueError("unsupported_red_day_rule")
                rule["red_days"] = {"min_fraction": "0.6"}
        if profile.get("large_hit_policy") == "none":
            rule["large_hit_policy"] = "none"
        else:
            upgrade = document.get("large_hit_rule")
            minimum = re.match(r"hit 且 \|excess\| >= (" + NUM + r")pp", upgrade or "")
            if minimum:
                rule["large_hit_min_abs"] = minimum[1]
            elif upgrade is not None:
                raise ValueError("unsupported_large_hit_rule")
            elif ("large_hit_upgrade" in document.get("evaluation_order", [])
                  or re.fullmatch(r"(?:EP)?[0-9]+", str(document.get("episode", "")).upper())
                  and int(str(document["episode"]).upper().removeprefix("EP")) >= 62):
                rule["large_hit_min_abs"] = None
    elif metric == ABSOLUTE:
        rule.update(metric="stock_return_pct", precision=6, bands=[
            band("hit", ("<", threshold["hit_lt"])),
            band("miss", (">", threshold["miss_gt"])),
            band("void", (">=", threshold["tie_gte"]), ("<=", threshold["tie_lte"])),
        ])
    elif metric in OPEN:
        rule.update(metric="stock_return_pct", price_basis="adjusted_first_open", bands=[
            band("hit", (">=", threshold["large_hit_min_inclusive"]), big=True),
            band("hit", (">", threshold["hit_min_exclusive"]), ("<", threshold["hit_max_exclusive"])),
            band("miss", ("<", threshold["miss_max_exclusive"])),
            band("void", (">=", threshold["tie_min_inclusive"]), ("<=", threshold["tie_max_inclusive"])),
        ])
    else:
        raise ValueError("unsupported_frozen_metric")
    overrides = contract.get("overrides", {})
    if overrides.keys() - {"invalidation", "confirmation"}:
        raise ValueError("unsupported_frozen_override")
    for key in overrides:
        if not isinstance(overrides[key], dict):
            raise ValueError("untyped_frozen_override")
        rule[key] = guard(overrides[key])
    validate_rule(rule)
    return rule
