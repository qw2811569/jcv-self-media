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
from settle_podcast import from_files
from settle_rules import evaluate, number, validate_rule
from settle_store import PrivateStore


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


def normalized_sources(sources, version, expected_window):
    """Combine compatible evidence and retain every contradictory assertion."""
    by_kind = {}
    for entry in sources:
        kind = entry["kind"]
        if kind not in SOURCES or kind in by_kind:
            raise ValueError("duplicate_or_unknown_rule_source")
        if not isinstance(entry.get("ref"), dict) or not entry["ref"]:
            raise ValueError("missing_rule_source_ref")
        by_kind[kind] = entry
    gaps = [kind for kind in SOURCES if kind not in by_kind]
    conflicts = []
    if version is None:
        return None, conflicts, ["historical_strategy_version"]
    contract = version["contract"]
    expected_sha = fingerprint({key: contract[key] for key in ("settle_rule", "window")})
    strategy = by_kind.get("strategies.jsonl", {})
    if strategy and strategy.get("contract_sha256") != expected_sha:
        conflicts.append({"field": "strategy_contract", "sources": [strategy["ref"]],
                          "values": [strategy.get("contract_sha256"), expected_sha]})
    combined = {"rule": {}, "window": {}}
    for kind, entry in by_kind.items():
        if not entry.get("rule") or not entry.get("window"):
            gaps.append(kind)
    for field in combined:
        fields = {key for entry in by_kind.values() for key in (entry.get(field) or {})}
        for key in sorted(fields):
            claims = [(entry["ref"], entry[field][key]) for entry in by_kind.values() if key in (entry.get(field) or {})]
            if field == "window" and key in expected_window:
                claims.append(({"kind": "claim_window"}, expected_window[key]))
            if len({fingerprint(value) for _, value in claims}) > 1:
                conflicts.append({"field": f"{field}.{key}", "sources": [ref for ref, _ in claims],
                                  "values": [value for _, value in claims]})
            else:
                combined[field][key] = claims[0][1]
    forecast = by_kind.get("forecast-contracts.json", {})
    if not gaps and not conflicts:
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


def settle(item, prices_source, as_of, program):
    """Return a deterministic receipt. The caller decides where to persist it."""
    if as_of.tzinfo is None or not COMMIT.fullmatch(program):
        raise ValueError("missing_as_of_timezone_or_commit")
    current = as_of.astimezone(TAIPEI)
    claim, strategy = item["claim"], item["strategy"]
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
    proof = publication["proof"]
    if proof is not None:
        if not isinstance(proof, dict) or set(proof) != {"kind", "ref"} or not proof["kind"]:
            raise ValueError("invalid_publication_proof")
        validate_source_ref(proof["ref"])
    if publication["value"] is not None:
        if proof is None or proof["kind"] == "rss":
            raise ValueError("missing_call_publication_proof")
        parse_as_of(publication["value"])
    refs = [validate_source_ref(source["ref"]) for source in item["sources"]]
    refs.extend(validate_source_ref(ref) for ref in item.get("source_refs", []))
    version = select_version(strategy, claim)
    binding, conflicts, missing = normalized_sources(item["sources"], version, window)
    # Additional contradictions can be recorded by the source adapter, such as
    # a conflicting historical settlement ruler or two different pinned rosters.
    conflicts.extend(item.get("conflicts", []))
    if version is None:
        conflicts.append({"field": "strategy_version", "reason": "unverified_historical_version",
                          "values": [strategy_version], "sources": refs})
        strategy_version = None
    market = Market(prices_source)
    prices = dict.fromkeys(("base", "end", "benchmark_base", "benchmark_end"))
    excess = None
    pending = current < datetime.combine(date.fromisoformat(window["end"]), time(13, 30), TAIPEI)
    if pending:
        reason, row = "observation_window_open", None
    else:
        if conflicts:
            verdict, big, reason = "unknown", False, "rule_conflict"
        elif missing:
            verdict, big, reason = "unknown", False, "missing_rule_source"
        else:
            excess, (verdict, big, reason) = compute(stock_code, binding["rule"], binding["window"], market, prices)
            if reason == "missing_large_hit_threshold":
                conflicts.append({"field": "settle_rule.large_hit_min_abs", "reason": reason,
                                  "values": [None], "sources": [entry["ref"] for entry in item["sources"]]})
            elif verdict == "unknown":
                failures = {entry.get("reason") for entry in market.evidence}
                if "finmind_maintenance" in failures:
                    reason = "finmind_maintenance"
                elif "price_source_unavailable" in failures:
                    reason = "price_source_unavailable"
        if (conflicts or missing) and item.get("diagnose_prices") is True:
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
        runtime = [{key: ref[key] for key in ("kind", "path", "sha256", "mtime")}
                   for ref in refs if ref.get("kind") == "runtime_copy"]
        if runtime:
            row["inputs"] = {"source_refs": runtime}
    inputs = {"claim": claim, "version": version, "sources": item["sources"],
              "source_refs": item.get("source_refs", []),
              "prices": market.evidence, "conflicts": conflicts, "reason": reason}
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
        source = LocalPrices(json.loads(args.price_file.read_bytes())) if args.price_file else PaidPrices(args.finmind_env_file)
        counts = {}
        failures = []
        for index, item in enumerate(items, 1):
            try:
                if "strategy" not in item:
                    strategy_id = identity(item["claim"]["strategy_id"])
                    item["strategy"] = json.loads((store.root / "strategies" / (strategy_id + ".json")).read_bytes())
                receipt = settle(from_files(item), source, as_of, program)
                store.write(receipt, json_bytes, append=not args.receipt_only)
            except (KeyError, TypeError, ValueError, ZeroDivisionError, OSError) as error:
                failures.append({"item": index, "error": type(error).__name__})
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
