#!/usr/bin/env python3
"""Settle versioned claims and write private, reproducible receipts."""

import argparse
from datetime import date, datetime, time, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

from settle_prices import LocalPrices, PaidPrices, RelayError, Unavailable
from settle_podcast import FileRequest, from_files, is_owner_ruled, read_document, recorded_call
from settle_release import program_default
from settle_rules import evaluate, number, validate_rule
from settle_store import PrivateStore
from settlement_validation import REVEAL_CARD_GRADES, SettlementValidationError, publication_errors


SOURCES = ("strategies.jsonl", "strategies.md", "forecast-contracts.json")
TAIPEI = timezone(timedelta(hours=8))
SAFE_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.@-]{0,159}\Z")
COMMIT = re.compile(r"[0-9a-f]{40}|[0-9a-f]{64}")
SHA256 = re.compile(r"[0-9a-f]{64}\Z")
BENCHMARKS = {
    "taiex_total": ("index_total", "TAIEX"),
    "taiex_price": ("index_price", "TAIEX"),
    "tpex_total": ("index_total", "TPEx"),
    "tpex_price": ("index_price", "TPEx"),
}


def json_bytes(value):
    return (json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode()


def fingerprint(value):
    return hashlib.sha256(json_bytes(value)).hexdigest()


def date_text(value):
    if not isinstance(value, str) or date.fromisoformat(value).isoformat() != value:
        raise ValueError("invalid_iso_date")
    return value


def ep_number(value):
    if type(value) is int and value > 0:
        return value
    if isinstance(value, str) and re.fullmatch(r"(?:EP|ep)?[1-9][0-9]*", value):
        return int(re.sub(r"^[Ee][Pp]", "", value))
    raise ValueError("invalid_episode")


def identity(value):
    if not isinstance(value, str) or not SAFE_ID.fullmatch(value):
        raise ValueError("invalid_id")
    return value


def select_version(strategy, claim):
    if strategy.get("schema") != "brain-strategy/v1" or strategy.get("strategy_id") != claim["strategy_id"]:
        raise ValueError("strategy_identity_mismatch")
    episode = ep_number(claim["ep"])
    version = claim["strategy_version"]
    candidates = [item for item in strategy["versions"] if item["version"] == version]
    if len(candidates) != 1:
        return None
    item = candidates[0]
    if "episodes" in item and episode not in {ep_number(ep) for ep in item["episodes"]}:
        return None
    if item["first_ep"] is not None and episode < ep_number(item["first_ep"]):
        return None
    if item["last_ep"] is not None and episode > ep_number(item["last_ep"]):
        return None
    return item


def normalized_sources(sources, version, expected_window, release=False, window_blocked=False):
    """Combine compatible evidence and retain every contradictory assertion."""
    by_kind = {}
    for entry in sources:
        kind = entry["kind"]
        if kind not in SOURCES or kind in by_kind:
            raise ValueError("duplicate_or_unknown_rule_source")
        if not isinstance(entry.get("ref"), dict) or not entry["ref"]:
            raise ValueError("missing_rule_source_ref")
        by_kind[kind] = entry
    if release:
        # The verified episode contract supplies the whole ruler for this version.
        by_kind = {kind: entry for kind, entry in by_kind.items() if kind == "forecast-contracts.json"}
    required = ("forecast-contracts.json",) if release else SOURCES
    gaps = [kind for kind in required if kind not in by_kind]
    conflicts = []
    if version is None:
        return None, conflicts, ["release_contract" if release else "historical_strategy_version"]
    strategy = by_kind.get("strategies.jsonl")
    if strategy:
        contract = version["contract"]
        expected_sha = fingerprint({key: contract[key] for key in ("settle_rule", "window")})
        if strategy.get("contract_sha256") != expected_sha:
            conflicts.append({"field": "strategy_contract", "sources": [strategy["ref"]],
                              "values": [strategy.get("contract_sha256"), expected_sha]})
    combined = {"rule": {}, "window": {}}
    for kind, entry in by_kind.items():
        if not entry.get("rule") or not entry.get("window"):
            gaps.append(kind)
    forecast = by_kind.get("forecast-contracts.json", {})
    forecast_rule = forecast.get("rule") or {}
    for field in combined:
        fields = {key for entry in by_kind.values() for key in (entry.get(field) or {})}
        for key in sorted(fields):
            if field == "rule" and key == "large_hit_min_abs" and forecast_rule.get("large_hit_policy") == "none":
                continue
            claims = [(entry["ref"], entry[field][key]) for entry in by_kind.values() if key in (entry.get(field) or {})]
            if field == "rule" and key == "large_hit_policy" and "large_hit_min_abs" in forecast_rule:
                claims.append((forecast["ref"], {"large_hit_min_abs": forecast_rule["large_hit_min_abs"]}))
            if field == "window" and key in expected_window:
                claims.append(({"kind": "claim_window"}, expected_window[key]))
            if len({fingerprint(value) for _, value in claims}) > 1:
                conflicts.append({"field": f"{field}.{key}", "sources": [ref for ref, _ in claims],
                                  "values": [value for _, value in claims]})
            else:
                combined[field][key] = claims[0][1]
    if not gaps and not conflicts and not window_blocked:
        validate_rule(forecast["rule"])
        validate_window(forecast["window"])
        validate_rule(combined["rule"])
        validate_window(combined["window"])
    return combined, conflicts, sorted(gaps)


def validate_window(spec):
    if not isinstance(spec, dict) or spec.keys() - {"start", "end", "base_date", "sessions"}:
        raise ValueError("invalid_rule_window")
    start, end = date_text(spec["start"]), date_text(spec["end"])
    base = spec.get("base_date")
    if start > end or (base is not None and date_text(base) >= start):
        raise ValueError("invalid_rule_window")
    sessions = spec.get("sessions")
    if sessions is not None and (
        not isinstance(sessions, list) or not sessions or sessions != sorted({date_text(day) for day in sessions})
        or sessions[0] != start or sessions[-1] != end
    ):
        raise ValueError("invalid_rule_sessions")


def validate_source_ref(ref):
    if not isinstance(ref, dict) or not ref:
        raise ValueError("missing_source_ref")
    if ref.get("kind") == "runtime_copy":
        path, sha, modified = (ref.get(key) for key in ("path", "sha256", "mtime"))
        if (not isinstance(path, str) or not path or Path(path).is_absolute() or ".." in Path(path).parts
                or not isinstance(sha, str) or not SHA256.fullmatch(sha)
                or not isinstance(modified, str) or not re.match(r"^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d", modified)):
            raise ValueError("invalid_runtime_copy_ref")
        datetime.fromisoformat(modified)
    return ref


class Market:
    def __init__(self, source):
        self.source = source
        self.evidence = []

    def read(self, kind, code, start, end):
        entry = {"kind": kind, "code": code, "start": start, "end": end}
        self.evidence.append(entry)
        try:
            source, rows = self.source.read(kind, code, start, end)
        except Unavailable as error:
            entry["reason"] = str(error)
            return None, {}
        if not isinstance(source, str) or not source or not isinstance(rows, dict):
            raise ValueError("invalid_price_source")
        entry["source"] = source
        entry["rows_sha256"] = fingerprint(rows)
        return source, rows


def endpoint(source, rows, day, column):
    value = rows.get(day, {}).get(column)
    if value is None or number(value) <= 0:
        return None
    return {"value": float(number(value)), "date": day, "source": source}


def return_pct(rows, base, end, basis):
    first = rows.get(base, {}).get(basis)
    last = rows.get(end, {}).get("close")
    if first is None or last is None or number(first) <= 0 or number(last) <= 0:
        return None
    return 100 * (number(last) / number(first) - 1)


def compute(stock_code, rule, window, market, prices, score=True):
    start, end = window["start"], window["end"]
    use_open = rule["price_basis"] == "adjusted_first_open"
    base = start if use_open else window.get("base_date")
    if base is None:
        return None, ("unknown", False, "missing_base_date")
    basis = "open" if use_open else "close"
    source, adjusted = market.read("adjusted", stock_code, base, end)
    prices["base"] = endpoint(source, adjusted, base, basis)
    prices["end"] = endpoint(source, adjusted, end, "close")
    stock_return = return_pct(adjusted, base, end, basis)
    excess = None
    benchmark = rule.get("benchmark")
    if benchmark:
        kind, code = BENCHMARKS[benchmark]
        source, index = market.read(kind, code, base, end)
        prices["benchmark_base"] = endpoint(source, index, base, "close")
        prices["benchmark_end"] = endpoint(source, index, end, "close")
        benchmark_return = return_pct(index, base, end, "close")
        if stock_return is not None and benchmark_return is not None:
            excess = stock_return - benchmark_return
    if not score:
        return excess, ("unknown", False, "prices_only")
    if (stock_return is None or (excess is None and rule["metric"] == "excess_pp")):
        return excess, ("unknown", False, "missing_required_prices")
    guards = [rule.get(name, {}).get("atoms", []) for name in ("invalidation", "confirmation")]
    metrics = {atom["metric"] for group in guards for atom in group}
    raw, flows = {}, {}
    if metrics.intersection(("open", "close")):
        _, raw = market.read("raw", stock_code, base, end)
    if metrics.intersection(("foreign_lots", "trust_lots")):
        _, flows = market.read("flows", stock_code, start, end)
    values = {"excess_pp": excess, "stock_return_pct": stock_return}
    return excess, evaluate(rule, values, raw, adjusted, flows, window.get("sessions"), base)


# Only this outcome has a ruling. A future date adjustment belongs here.
WINDOW_END_NON_TRADING_POLICY = "unknown"


def end_calendar_conflicts(calendar, window, episode):
    end = window["end"]
    if calendar is None:
        if episode == "EP64":
            return [{"field": "window.end", "reason": "missing_window_end_calendar",
                     "values": [end], "sources": []}]
        return []
    ref = calendar.get("ref") if isinstance(calendar, dict) else None
    try:
        supporting = calendar.get("supporting_refs", []) if isinstance(calendar, dict) else []
        if not isinstance(supporting, list) or not all(isinstance(source, dict) and source for source in supporting):
            raise ValueError()
        if not isinstance(ref, dict) or ref.get("kind") != "official_calendar" or not ref.get("path"):
            raise ValueError()
        document, _ = read_document(calendar)
        if (document["year"] != int(end[:4]) or document.get("source_endpoint") !=
                "https://openapi.twse.com.tw/v1/holidaySchedule/holidaySchedule"):
            raise ValueError()
        dates = document["non_trading_dates"]
        if not isinstance(dates, list) or not dates or any(date_text(day)[:4] != end[:4] for day in dates):
            raise ValueError()
    except (KeyError, OSError, TypeError, ValueError):
        return [{"field": "window.end", "reason": "invalid_window_end_calendar",
                 "values": [end], "sources": [ref] if ref else []}]
    if end in dates:
        if WINDOW_END_NON_TRADING_POLICY != "unknown":
            raise ValueError("unsupported_window_end_policy")
        return [{"field": "window.end", "reason": "window_end_non_trading",
                 "values": [end], "sources": [ref, *supporting]}]
    return []


def owner_document(spec, role, episode):
    ref = {"kind": "runtime_copy", **spec["ref"]}
    try:
        if ref["kind"] != "runtime_copy":
            raise ValueError()
        validate_source_ref(ref)
    except ValueError:
        raise SettlementValidationError(["invalid_runtime_copy_ref"]) from None
    try:
        document, _ = read_document(spec)
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise SettlementValidationError(["owner_ruled_invalid_document"]) from None
    except ValueError:
        raise SettlementValidationError(["podcast_source_hash_mismatch"]) from None
    evidence = {key: ref[key] for key in ("kind", "path", "mtime", "sha256")}
    return document, dict(evidence, role=role, episode=episode)


def owner_receipt(claim, files, current, program, pending):
    ep = claim["ep"]
    roster, calls_ref = owner_document(files["published_calls"], "published_calls", ep)
    wrapper, result_ref = owner_document(files["result"], "owner_ruled_result", ep)
    result = wrapper["result"]
    entry, verdict, big = recorded_call(claim, roster, result)
    refs = [calls_ref, result_ref]
    version = f"{ep} owner-ruled {result_ref['sha256'][:12]}"
    window = claim["window"]
    if "window" in roster and any(roster["window"].get(k) != window[k] for k in ("start", "end")):
        raise SettlementValidationError(["owner_ruled_window_mismatch"])
    price_window = result.get("price_window", window)
    ruling = result["owner_ruling_id"]
    evidence = result["recorded_evidence"]
    if not ruling or roster.get("owner_ruling_id", ruling) != ruling or not isinstance(evidence, dict) or not evidence:
        raise SettlementValidationError(["owner_ruled_invalid_evidence"])
    prices = {"base": {"value": entry["price_start"], "date": price_window["start"], "source": result_ref},
              "end": {"value": entry["price_end"], "date": price_window["end"], "source": result_ref},
              "benchmark_base": None, "benchmark_end": None}
    identity_fields = {k: claim[k] for k in ("ep", "call_id", "stock_code", "strategy_id",
                                             "direction", "published_at", "window")}
    sha = fingerprint({"claim": identity_fields, "source_refs": refs})
    row = {"schema": "brain-settlement/v1", "settlement_id": f"{ep}-{claim['call_id']}-c1",
           **identity_fields, "strategy_version": version, "rule_ref": f"{claim['strategy_id']}@{version}",
           "origin": "owner_ruled", "population": "owner_ruled", "excluded_from_formal_model_alpha": True,
           "verdict": verdict, "big": big, "prices": prices, "benchmark": result["benchmark"],
           "return_pct": entry["return_pct"], "excess_pp": entry["excess_pp"],
           "inputs": {"source_refs": refs}, "inputs_sha256": sha, "program": program}
    if "reveal_card_grade" in evidence:
        grade = evidence["reveal_card_grade"]
        if grade not in REVEAL_CARD_GRADES:
            raise SettlementValidationError(["owner_ruled_invalid_card_grade"])
        row["reveal_card_grade"] = grade
    if claim.get("supersedes") is not None:
        row["supersedes"] = identity(claim["supersedes"])
    return {"schema": "brain-settlement-receipt/v1", "date": current.date().isoformat(),
            "status": "pending" if pending else verdict, "reason": "observation_window_open" if pending else "owner_ruled",
            "program": program, "inputs_sha256": sha, "settlement": None if pending else row,
            "source_refs": refs, "owner_ruling_id": ruling, "recorded_evidence": evidence,
            "conflicts": [], "missing": [], "market_evidence": []}


def settle(item, prices_source, as_of, program):
    """Return a deterministic receipt. The caller decides where to persist it."""
    if as_of.tzinfo is None or not COMMIT.fullmatch(program):
        raise ValueError("missing_as_of_timezone_or_commit")
    current = as_of.astimezone(TAIPEI)
    claim = item["claim"]
    ep = f"EP{ep_number(claim['ep'])}"
    claim = {**claim, "ep": ep}
    call_id = identity(claim["call_id"])
    strategy_id = identity(claim["strategy_id"])
    strategy_version = claim["strategy_version"]
    if strategy_version is not None and (not isinstance(strategy_version, str) or not strategy_version):
        raise ValueError("invalid_strategy_version")
    stock_code = identity(claim["stock_code"])
    if not isinstance(claim.get("direction"), str) or not claim["direction"]:
        raise ValueError("invalid_direction")
    window = claim["window"]
    if set(window) != {"start", "end"}:
        raise ValueError("invalid_claim_window")
    validate_window(window)
    publication = claim["published_at"]
    if set(publication) != {"value", "proof"}:
        raise ValueError("invalid_publication_proof")
    issues = publication_errors(publication)
    if issues:
        raise SettlementValidationError(issues)
    proof = publication["proof"]
    if proof is not None:
        if not isinstance(proof, dict) or set(proof) != {"kind", "ref"} or not proof["kind"]:
            raise ValueError("invalid_publication_proof")
        validate_source_ref(proof["ref"])
    if publication["value"] is not None:
        if proof["kind"] == "rss":
            raise ValueError("missing_call_publication_proof")
        parse_as_of(publication["value"])
    pending = current < datetime.combine(date.fromisoformat(window["end"]), time(13, 30), TAIPEI)
    if is_owner_ruled(item):
        try:
            return owner_receipt(claim, item["podcast"]["owner_ruled"], current, program, pending)
        except SettlementValidationError:
            raise
        except (KeyError, TypeError, AttributeError, ValueError, OSError):
            raise SettlementValidationError(["owner_ruled_invalid_document"]) from None
    refs = [validate_source_ref(source["ref"]) for source in item["sources"]]
    refs.extend(validate_source_ref(ref) for ref in item.get("source_refs", []))
    release = ep_number(ep) >= 64
    calendar = item.get("window_end_calendar")
    calendar_conflicts = end_calendar_conflicts(calendar, window, ep)
    if release:
        ref = item.contract_ref if isinstance(item, FileRequest) else None
        version = None
        if ref and ref.get("kind") == "runtime_copy" and item.contract_episode == ep:
            strategy_version = f"{ep} 發行契約 {ref['sha256'][:12]}"
            version = {"version": strategy_version, "source_ref": ref}
    else:
        version = select_version(item["strategy"], claim)
    binding, conflicts, missing = normalized_sources(item["sources"], version, window, release,
                                                     window_blocked=bool(calendar_conflicts))
    conflicts.extend(item.get("conflicts", []))
    conflicts.extend(calendar_conflicts)
    if version is None:
        cause = "missing_release_contract" if release else "unverified_historical_version"
        conflicts.append({"field": "strategy_version", "reason": cause,
                          "values": [strategy_version], "sources": list(refs)})
        strategy_version = None
    program_ref, default, pin_error = None, None, None
    if "release_program" in item or ep_number(ep) >= 62:
        program_ref, default, pin_error = program_default(
            item.get("release_program"), ep, getattr(item, "issued_at", None), getattr(item, "issuance_ref", None))
        if program_ref:
            refs.append(program_ref)
        rule = binding["rule"] if binding else {}
        if "large_hit_min_abs" in rule and rule["large_hit_min_abs"] is None and default is not None:
            rule["large_hit_min_abs"] = default
        if pin_error and pin_error not in {"missing_release_program", "program_commit_unproven", "release_time_unproven"}:
            conflicts.append({"field": "release_program", "reason": pin_error, "sources": [program_ref]})
        elif pin_error and conflicts and program_ref:
            conflicts.append({"field": "release_program", "reason": pin_error, "sources": [program_ref]})
    market = Market(prices_source)
    prices = dict.fromkeys(("base", "end", "benchmark_base", "benchmark_end"))
    excess = None
    if pending:
        reason, row = "observation_window_open", None
    else:
        if conflicts:
            verdict, big, reason = "unknown", False, "rule_conflict"
        elif missing:
            verdict, big, reason = "unknown", False, "missing_rule_source"
        else:
            excess, (verdict, big, reason) = compute(stock_code, binding["rule"], binding["window"], market, prices)
            if reason == "missing_large_hit_threshold" and pin_error:
                reason = pin_error
                conflicts.append({"field": "release_program", "reason": reason,
                                  "sources": [program_ref] if program_ref else []})
            elif reason == "missing_large_hit_threshold":
                conflicts.append({"field": "settle_rule.large_hit_min_abs", "reason": reason,
                                  "values": [None], "sources": [entry["ref"] for entry in item["sources"]]})
            elif verdict == "unknown":
                failures = {entry.get("reason") for entry in market.evidence}
                if "finmind_maintenance" in failures:
                    reason = "finmind_maintenance"
                elif "price_source_unavailable" in failures:
                    reason = "price_source_unavailable"
        if (conflicts or missing) and not calendar_conflicts and item.get("diagnose_prices") is True:
            forecasts = [entry for entry in item["sources"] if entry["kind"] == "forecast-contracts.json"]
            if forecasts and forecasts[0].get("rule") and forecasts[0].get("window"):
                evidence = forecasts[0]
                validate_rule(evidence["rule"])
                validate_window(evidence["window"])
                if all(evidence["window"][key] == window[key] for key in ("start", "end")):
                    compute(stock_code, evidence["rule"], evidence["window"], market, prices, score=False)
        row = {"schema": "brain-settlement/v1", "settlement_id": f"{ep}-{call_id}-c1",
               "strategy_id": strategy_id, "strategy_version": strategy_version, "ep": ep,
               "call_id": call_id, "stock_code": stock_code, "direction": claim["direction"],
               "published_at": publication, "window": window, "prices": prices,
               "excess_pp": float(excess) if excess is not None else None,
               "verdict": verdict, "big": big, "origin": "computed",
               "rule_ref": f"{strategy_id}@{strategy_version}" if strategy_version is not None else None,
               "program": program}
        if claim.get("supersedes") is not None:
            row["supersedes"] = identity(claim["supersedes"])
        runtime = []
        for ref in refs:
            if ref.get("kind") != "runtime_copy":
                continue
            evidence = {key: ref[key] for key in ("kind", "path", "sha256", "mtime")}
            if release and version and ref is version["source_ref"]:
                evidence.update(role="forecast_contract", episode=ep)
            if evidence not in runtime:
                runtime.append(evidence)
        if program_ref and program_ref.get("kind") == "git_object":
            runtime.append(program_ref)
        if runtime:
            row["inputs"] = {"source_refs": runtime}
    inputs = {"claim": claim, "version": version, "sources": item["sources"],
              "source_refs": item.get("source_refs", []),
              "prices": market.evidence, "conflicts": conflicts, "reason": reason}
    if program_ref or pin_error:
        inputs["release_program"] = {"ref": program_ref, "reason": pin_error}
    if calendar is not None:
        inputs["window_end_calendar"] = {key: calendar[key] for key in ("ref", "supporting_refs") if key in calendar} if isinstance(calendar, dict) else None
    sha = fingerprint(inputs)
    if row is not None:
        row["inputs_sha256"] = sha
    return {"schema": "brain-settlement-receipt/v1", "date": current.date().isoformat(),
            "status": "pending" if pending else row["verdict"], "reason": reason,
            "program": program, "inputs_sha256": sha, "settlement": row,
            "source_refs": refs, "conflicts": conflicts, "missing": missing, "market_evidence": market.evidence}


def parse_as_of(value):
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.tzinfo is None:
        raise ValueError("as_of_requires_timezone")
    return result


def program_commit():
    root = Path(__file__).resolve().parents[2]
    def git(*args):
        return subprocess.check_output(["git", "-C", str(root), *args], text=True, stderr=subprocess.DEVNULL).strip()
    if git("status", "--porcelain", "--untracked-files=all", "--", "research/brain", "research/relay/relaylib"):
        raise ValueError("settlement_program_must_be_committed")
    return git("rev-parse", "HEAD")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--input", type=Path, required=True, help="one settlement request or an array")
    parser.add_argument("--price-file", type=Path, help="local replacement for the paid FinMind source")
    parser.add_argument("--finmind-env-file", type=Path, help="existing relay credentials file")
    parser.add_argument("--as-of", type=parse_as_of)
    parser.add_argument("--receipt-only", action="store_true", help="compare or replay without appending to settlements.jsonl")
    args = parser.parse_args()
    try:
        store = PrivateStore(args.data_dir)
        program = program_commit()
        as_of = args.as_of or datetime.now(TAIPEI)
        items = json.loads(args.input.read_bytes())
        if isinstance(items, dict):
            items = [items]
        if not isinstance(items, list) or not items:
            raise ValueError("missing_settlement_requests")
        source = None
        if not all(is_owner_ruled(item) for item in items):
            source = LocalPrices(json.loads(args.price_file.read_bytes())) if args.price_file else PaidPrices(args.finmind_env_file)
        counts = {}
        failures = []
        for index, item in enumerate(items, 1):
            try:
                if not is_owner_ruled(item) and "strategy" not in item and ep_number(item["claim"]["ep"]) < 64:
                    strategy_id = identity(item["claim"]["strategy_id"])
                    item["strategy"] = json.loads((store.root / "strategies" / (strategy_id + ".json")).read_bytes())
                receipt = settle(from_files(item), source, as_of, program)
                store.write(receipt, json_bytes, append=not args.receipt_only)
            except (KeyError, TypeError, ValueError, ZeroDivisionError, OSError) as error:
                failure = {"item": index, "error": type(error).__name__}
                if isinstance(error, SettlementValidationError):
                    failure["codes"] = error.codes
                    print(f"item {index}: {error}", file=sys.stderr)
                failures.append(failure)
                continue
            status = receipt["status"]
            counts[status] = counts.get(status, 0) + 1
        print(json_bytes({"program": program, "counts": counts, "failures": failures,
                          "sample_note": "樣本不足"}).decode(), end="")
        if failures:
            return 1
    except RelayError as error:
        parser.exit(1, "settlement source setup failed: " + error.code + "\n")
    except (KeyError, TypeError, ValueError, ZeroDivisionError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, "settlement failed: " + type(error).__name__ + "\n")


if __name__ == "__main__":
    sys.exit(main())
