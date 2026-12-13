"""Evaluate explicit, versioned settlement rules with exact arithmetic."""

from fractions import Fraction
from operator import eq, ge, gt, le, lt


OPS = {"<": lt, "<=": le, "=": eq, ">=": ge, ">": gt}
METRICS = {"excess_pp", "stock_return_pct"}
VERDICTS = {"hit", "miss", "void"}


def number(value):
    if isinstance(value, bool) or not isinstance(value, (int, str, float)):
        raise ValueError("invalid_number")
    if len(str(value)) > 64:
        raise ValueError("invalid_number")
    if "e" in str(value).lower():
        try:
            exponent = int(str(value).lower().split("e")[1])
        except (ValueError, IndexError):
            raise ValueError("invalid_number") from None
        if abs(exponent) > 30:
            raise ValueError("invalid_number")
    return Fraction(str(value))


def matches(checks, value):
    return all(OPS[op](value, number(bound)) for op, bound in checks)


def evaluate(rule, price, raw_rows, adjusted, flows, sessions, base_date):
    """Return (verdict, big, reason). Missing guard data cannot become false."""
    for name in ("invalidation", "red_days"):
        if name not in rule:
            continue
        if name == "invalidation":
            fired = group(rule[name], raw_rows, flows, sessions)
        else:
            fired = red_days(rule[name], adjusted, sessions or [], base_date)
        if fired is None:
            return "unknown", False, "missing_" + name + "_inputs"
        if fired:
            return "miss", False, name

    value = price[rule["metric"]]
    if value is None:
        return "unknown", False, "missing_rule_prices"
    if "precision" in rule:
        value = round(value, rule["precision"])
    bands = [band for band in rule["bands"] if matches(band["when"], value)]
    if len(bands) != 1:
        return "unknown", False, "rule_bands_gap_or_overlap"
    band = bands[0]
    verdict, big = band["verdict"], band.get("big", False)
    if verdict == "hit" and "confirmation" in rule:
        confirmed = group(rule["confirmation"], raw_rows, flows, sessions)
        if confirmed is None:
            return "unknown", False, "missing_confirmation_inputs"
        if not confirmed:
            return "void", False, "confirmation_not_met"
    if rule.get("large_hit_policy") == "none":
        big = False
    elif verdict == "hit" and "large_hit_min_abs" in rule:
        minimum = rule["large_hit_min_abs"]
        if minimum is None:
            return "unknown", False, "missing_large_hit_threshold"
        big = big or abs(value) >= number(minimum)
    return verdict, big, "threshold"


def group(spec, raw_rows, flows, sessions):
    if not sessions:
        return None
    results = [atom_result(atom, raw_rows, flows, sessions) for atom in spec["atoms"]]
    if spec["connector"] == "AND":
        return False if False in results else None if None in results else True
    return True if True in results else None if None in results else False


def atom_result(atom, raw_rows, flows, sessions):
    metric, reducer = atom["metric"], atom["reducer"]
    rows = raw_rows if metric in ("open", "close") else flows
    values = [rows.get(day, {}).get(metric) for day in sessions]
    available = [number(value) for value in values if value is not None]
    check = OPS[atom["op"]]
    target = number(atom["value"])
    if reducer == "window_sum":
        return check(sum(available), target) if len(available) == len(sessions) else None
    count = sum(check(value, target) for value in available)
    need = atom.get("min_days", 1)
    if count >= need:
        return True
    if count + len(sessions) - len(available) < need:
        return False
    return None


def red_days(spec, rows, sessions, base_date):
    days = [rows.get(day, {}) for day in sessions]
    prior = [rows.get(base_date, {})] + days[:-1]
    if not days or any("open" not in day or "close" not in day for day in days) or "close" not in prior[0]:
        return None
    risen = sum(number(day["close"]) > number(prev["close"]) for day, prev in zip(days, prior))
    red = sum(number(day["close"]) > number(day["open"]) for day in days)
    needed = -(-len(days) * number(spec["min_fraction"]) // 1)
    return max(risen, red) >= needed


def validate_rule(rule):
    allowed = {"metric", "price_basis", "benchmark", "bands", "precision",
               "large_hit_min_abs", "large_hit_policy", "invalidation", "confirmation", "red_days"}
    if not isinstance(rule, dict) or rule.keys() - allowed:
        raise ValueError("invalid_rule")
    if rule.get("metric") not in METRICS or rule.get("price_basis") not in (
        "adjusted_prior_close", "adjusted_first_open"
    ):
        raise ValueError("invalid_rule_metric_or_basis")
    benchmark = rule.get("benchmark")
    if benchmark not in (None, "taiex_total", "taiex_price", "tpex_total", "tpex_price"):
        raise ValueError("invalid_benchmark")
    if rule["metric"] == "excess_pp" and benchmark is None:
        raise ValueError("missing_rule_benchmark")
    if benchmark is not None and rule["price_basis"] == "adjusted_first_open":
        raise ValueError("open_baseline_benchmark_unsupported")
    if "precision" in rule and (type(rule["precision"]) is not int or not 0 <= rule["precision"] <= 12):
        raise ValueError("invalid_rule_precision")
    if "large_hit_policy" in rule and rule["large_hit_policy"] != "none":
        raise ValueError("invalid_large_hit_policy")
    minimum = rule.get("large_hit_min_abs")
    if minimum is not None and number(minimum) <= 0:
        raise ValueError("invalid_large_hit_rule")
    bands = rule.get("bands")
    if not isinstance(bands, list) or not bands:
        raise ValueError("missing_rule_bands")
    for band in bands:
        if not isinstance(band, dict) or band.keys() - {"when", "verdict", "big"} or band.get("verdict") not in VERDICTS:
            raise ValueError("invalid_rule_band")
        if "big" in band and (type(band["big"]) is not bool or band["verdict"] != "hit"):
            raise ValueError("invalid_rule_band_big")
        checks = band.get("when")
        if not isinstance(checks, list) or not checks:
            raise ValueError("missing_rule_comparators")
        for check in checks:
            if not isinstance(check, list) or len(check) != 2 or check[0] not in OPS:
                raise ValueError("invalid_rule_comparator")
            number(check[1])
    for name in ("invalidation", "confirmation"):
        if name in rule:
            validate_group(rule[name])
    if "red_days" in rule:
        spec = rule["red_days"]
        if (not isinstance(spec, dict) or set(spec) != {"min_fraction"}
                or not 0 < number(spec["min_fraction"]) <= 1
                or rule["price_basis"] != "adjusted_prior_close"):
            raise ValueError("invalid_red_days_rule")


def validate_group(group_spec):
    if (not isinstance(group_spec, dict) or set(group_spec) != {"connector", "atoms"}
            or group_spec["connector"] not in ("AND", "OR")
            or not isinstance(group_spec["atoms"], list) or not group_spec["atoms"]):
        raise ValueError("invalid_guard")
    for atom in group_spec["atoms"]:
        if not isinstance(atom, dict) or atom.keys() - {"metric", "reducer", "op", "value", "min_days"}:
            raise ValueError("invalid_guard_atom")
        if atom.get("metric") not in ("close", "open", "foreign_lots", "trust_lots") or atom.get("op") not in OPS:
            raise ValueError("invalid_guard_atom")
        reducer = atom.get("reducer")
        if reducer not in ("window_sum", "any_window", "sustained_n_of_window"):
            raise ValueError("invalid_guard_reducer")
        if reducer == "sustained_n_of_window":
            if type(atom.get("min_days")) is not int or atom["min_days"] < 1:
                raise ValueError("invalid_guard_days")
        elif "min_days" in atom:
            raise ValueError("unexpected_guard_days")
        number(atom.get("value"))
