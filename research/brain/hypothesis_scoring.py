"""Count paired preregistered lists with the observation week's settlement rule."""

import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

from hypotheses import GateError, episode, has_evidence, nonblank, validate_case


TURNOVER = "sig_avg_daily_turnover_100m"
TURNOVER_SOURCE = "2026-10-11-r2/brief.md:15; RS-69-r3.txt:2440-2465"
ARMS = {"monthly_rank": ("pre_R065", "R065"), "institutional_flow": ("scan", "official")}
MISSING = {"missed_issue", "unavailable"}
SCORING = {"timing": "after_window", "comparison": "paired_week", "turnover_field": TURNOVER,
           "high_min_100m": 3, "improvement_requires": "high", "turnover_source": TURNOVER_SOURCE}


def utc_now():
    return datetime.now(timezone.utc)


def stamp(value):
    if not nonblank(value):
        raise GateError("timestamp required")
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.utcoffset() is None:
        raise GateError("timestamp needs an explicit UTC offset")
    return result


def band(value):
    if isinstance(value, bool):
        raise GateError("invalid signal-week turnover")
    try:
        amount = Decimal(str(value))
    except InvalidOperation as exc:
        raise GateError("signal-week turnover is missing") from exc
    if not amount.is_finite() or amount < 0:
        raise GateError("invalid signal-week turnover")
    return "high" if amount >= 3 else "low"


def validate_design(row, protected):
    kind = row.get("kind", "other")
    frozen = row["frozen"]
    cases = frozen["test_cases"]
    if not isinstance(cases, list):
        raise GateError("new registrations require an array of identified test cases")
    if kind == "other":
        for case in cases:
            validate_case(case, protected)
        return
    if kind not in ARMS or not cases:
        raise GateError("a paired design needs both arms and a frozen week")
    arms = ARMS[kind]
    change = frozen["change"]
    if (not isinstance(change, dict) or set(change) != set(arms)
            or any(not nonblank(change[key]) for key in arms)
            or change[arms[0]] == change[arms[1]]
            or change[arms[0]] != frozen["baseline_version"]):
        raise GateError("frozen.change must name both versions and identify the baseline")
    if frozen["scoring"] != SCORING:
        raise GateError("freeze paired end-of-window scoring and the signal-week turnover rule")
    registered = stamp(row["registered_at"]["value"])
    seen_weeks = set()
    for week in cases:
        start, end = stamp(week["start"]), stamp(week["end"])
        week_key = start.date().isocalendar()[:2]
        if (end <= start or registered >= start or week_key in seen_weeks
                or not nonblank(week["rule_version"]) or set(week["arms"]) != set(arms)):
            raise GateError("invalid or duplicate observation week, rule version or arms")
        seen_weeks.add(week_key)
        for name in arms:
            arm = week["arms"][name]
            if (not has_evidence(arm.get("ref")) or stamp(arm["produced_at"]) >= start
                    or stamp(arm["produced_at"]) > registered):
                raise GateError("each arm needs its source and pre-window production timestamp")
            if name == "pre_R065" and (
                    not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", arm.get("program_commit", ""))
                    or not re.fullmatch("[0-9a-f]{64}", arm.get("input_sha256", ""))):
                raise GateError("pre-R065 needs its scanner commit and input SHA-256")
            if name == "R065" and not (isinstance(arm["ref"], dict)
                                       and all(has_evidence(arm["ref"].get(key))
                                               for key in ("published_calls", "frozen_calls"))):
                raise GateError("R065 needs published-calls and frozen-calls references")
            status = arm["status"]
            seats = arm["seats"]
            if not isinstance(seats, list):
                raise GateError("frozen seats must be an array")
            if status in ({"empty"} | MISSING) and name == "official" and not seats:
                continue
            if status != "issued":
                raise GateError("invalid list status")
            if not seats and name == "official":
                raise GateError("official list needs an explicit empty or missing status")
            ids = set()
            for seat in seats:
                key = validate_case(seat, protected)
                if key in ids:
                    raise GateError("duplicate seat in frozen arm")
                ids.add(key)
                band(seat[TURNOVER])


def score(row, observations, protected):
    from checks import MIN_INFORMATIVE_WINDOWS
    validate_design(row, protected)
    kind = row.get("kind")
    if kind not in ARMS:
        raise GateError("scoring needs a registered paired design")
    weeks = row["frozen"]["test_cases"]
    if any(stamp(w["end"]) >= utc_now() for w in weeks):
        raise GateError("observation period has not ended")
    actual = {}
    for result in observations:
        if result.get("population") == "owner_ruled" or result.get("origin") == "owner_ruled":
            continue
        key = (result["start"], result["arm"], *validate_case(result, protected))
        if key in actual:
            raise GateError("duplicate observed seat")
        actual[key] = result
    cohorts = defaultdict(Counter)
    groups = set()
    windows = defaultdict(set)
    conflicts = []
    week_status = []
    for week in weeks:
        start = week["start"]
        rule = week["rule_version"]
        groups.update((rule, seat["strategy_id"])
                      for entry in week["arms"].values() for seat in entry["seats"])
        official = week["arms"].get("official", {})
        status = official.get("status")
        if status in MISSING or status == "empty":
            week_status.append({"start": start, "status": status})
            if status in MISSING:
                conflicts.append({"start": start, "reason": status, "ref": "method.md:14; RS-69 #4 A"})
            continue
        for arm, entry in week["arms"].items():
            for seat in entry["seats"]:
                level = band(seat[TURNOVER])
                key = (start, arm, episode(seat["episode"]), seat["stock_code"], seat["strategy_id"])
                result = actual.pop(key, None)
                if result is None or result["rule_version"] != rule:
                    raise GateError("missing observation or wrong week-specific settlement rule")
                verdict = result["verdict"]
                if verdict not in {"hit", "miss", "void", "big_hit", "unavailable", "not_applicable",
                                   "not_listed", "missed_issue", "empty", "unknown"}:
                    raise GateError("unsupported verdict")
                if verdict == "big_hit":
                    verdict = "hit"
                cohort = (rule, seat["strategy_id"], arm, level)
                if verdict in ("hit", "miss", "void"):
                    cohorts[cohort][verdict] += 1
                if verdict in ("hit", "miss"):
                    windows[cohort].add(start)
    if actual:
        raise GateError("observed seat outside the frozen comparison")
    strata = []
    for rule, strategy in sorted(groups):
        for level in ("high", "low"):
            for arm in ARMS[kind]:
                key = (rule, strategy, arm, level)
                strata.append({"rule_version": rule, "strategy_id": strategy, "arm": arm, "stratum": level,
                               **{v: cohorts[key][v] for v in ("hit", "miss", "void")},
                               "informative_windows": len(windows[key])})
    # No improvement statistic was approved. Never choose a denominator here.
    conflicts.append({"reason": "improvement_metric_unresolved", "ref": "RS-69 #3 A; method.md:14"})
    baseline, alternative = ARMS[kind]
    paired = [{"rule_version": rule, "strategy_id": strategy,
               "high_informative_windows": len(windows[(rule, strategy, baseline, "high")] &
                                               windows[(rule, strategy, alternative, "high")])}
              for rule, strategy in sorted(groups)]
    conflicts.append({"reason": "paired_threshold_pending_owner_confirmation",
                      "ref": "RS-69 #2 A; RS-69 #6 A", "interpretation_by": "t9"})
    sufficient = any(group["high_informative_windows"] >= MIN_INFORMATIVE_WINDOWS for group in paired)
    return {"strata": strata, "weeks": week_status, "paired": paired, "conflicts": conflicts,
            "status": "conflict" if sufficient else "樣本不足"}
