"""Import map judgments and settle representative stocks against the total-return index."""

import argparse
from datetime import date, datetime, time, timedelta, timezone
import fcntl
import json
import os
from pathlib import Path
import re
from statistics import mean, median
import subprocess
import sys
from types import SimpleNamespace

import claims
import settle
from settle_rules import evaluate
from settle_store import PrivateStore, private_directory, private_file, private_path

RULE = "map-excess/v0-provisional"
LENGTHS = {"short": 5, "swing": 40, "medium": 60}
LEGACY_ID = "2026-10-08-legacy929"
LEGACY_COMMIT = "03f664076647a84d59f585be4ceca4f2990e8baf"
LEGACY_PATH = "lecture/新手投資講座/industry-map/research/judgment/" + LEGACY_ID + ".json"
LEGACY_SHA = "cb23f63d7f9c7417bb9ef426a7da4238d21e52891408cea0297a919d6319603c"
ARCHIVE_REF = "be6b93bd27f4284503cd05fbec9ca4e6f022324e"
REFERENCE_DATE = "2026-09-29"
ARCHIVE_DATE = "2026-10-08"


def local_day(value):
    stamp = claims.window_start(value)
    if stamp is None:
        raise ValueError("invalid_date")
    return stamp.astimezone(claims.TAIPEI).date().isoformat()


def checked_root(value):
    path = Path(value).expanduser().absolute()
    if any(part.is_symlink() or part.name in ("..", ".git") for part in (path, *path.parents)):
        raise ValueError("unsafe_directory")
    return private_path(path)


def legacy_claims(bundle, source, evidence, imported):
    entries, written = claims.load_evidence(evidence, source["sha256"])
    incoming = []
    keys = set()
    for index, direction in enumerate(bundle["directions"]):
        for factor_name in claims.MAP_FACTORS:
            cell = direction["factors"].get(factor_name)
            if cell is None:
                continue
            key = f"{direction['id']}/{factor_name}"
            if key in keys:
                raise ValueError("duplicate_factor")
            keys.add(key)
            incoming.append(claims.make_claim(
                "map", source, len(incoming) + 1, key, f"/directions/{index}/factors/{factor_name}",
                direction["representative"], claims.claim_text(cell, ("level", "reason")), written,
                claims.time_proof(), claims.source_horizon(cell.get("window")), entries.get(key, {}), imported))
    if not incoming or entries.keys() - keys:
        raise ValueError("invalid_map_evidence")
    return incoming


def load_bundle(args, imported):
    raw = claims.git_blob(args.repo, args.commit, args.path)
    bundle = claims.json_object(raw)
    if bundle.get("schema") != "imap.judgment/v2":
        raise ValueError("invalid_bundle")
    if bundle["bundleId"] == LEGACY_ID:
        if (args.path, args.commit, claims.sha256(raw)) != (LEGACY_PATH, LEGACY_COMMIT, LEGACY_SHA):
            raise ValueError("legacy_source_mismatch")
        claims.check_repo_origin(args.repo, "jcv-courses")
        source = claims.source_ref("jcv-courses", args.commit, args.path, raw)
        return bundle, legacy_claims(bundle, source, args.evidence, imported), source
    if not all((args.release_manifest, args.approved_copy, args.release_receipt)):
        raise ValueError("missing_map_release_evidence")
    incoming, source = claims.import_map(args, imported)
    return bundle, incoming, source


def classify(days):
    if not days:
        return "unclassified"
    return "short" if len(days) <= 5 else "swing" if len(days) <= 40 else "medium"


def direction_of(value):
    if value in ("long", "bullish", "偏多"):
        return "long"
    if value in ("short", "bearish", "偏空"):
        return "short"
    return "unknown"


class Calendar:
    def __init__(self, store, as_of):
        self.store = store
        self.as_of = as_of
        self.date = local_day(as_of)
        self.cache = {}

    def sessions(self, start, end):
        end = min(end, self.date)
        if start > end:
            return []
        if (start, end) not in self.cache:
            self.cache[start, end] = self.store.sessions(start, end, as_of=self.as_of)
        return self.cache[start, end]

    def before(self, day, inclusive=False):
        end = date.fromisoformat(day) - timedelta(days=0 if inclusive else 1)
        # A missing recent benchmark history cannot establish a prior close.
        days = self.sessions((end - timedelta(days=31)).isoformat(), end.isoformat())
        return days[-1] if days else None

    def windows(self, window, policy, cutoff):
        if policy == "fixed_from_cutoff":
            base = self.before(cutoff, inclusive=True) if self.date >= cutoff else None
            next_day = (date.fromisoformat(cutoff) + timedelta(days=1)).isoformat()
            days = self.sessions(next_day, self.date)
            for horizon, length in LENGTHS.items():
                yield horizon, (days[0] if days else None, days[length-1] if len(days) >= length else None,
                                base, len(days) < length)
        elif not window or not all(window.get(key) for key in ("start", "end")):
            yield "unclassified", (None, None, None, False)
        else:
            start, end = local_day(window["start"]), local_day(window["end"])
            if start > end:
                raise ValueError("invalid_window")
            close = datetime.combine(date.fromisoformat(end), time(17, 30), claims.TAIPEI)
            pending = settle.parse_as_of(self.as_of) < close
            days = self.sessions(start, end)
            horizon = classify(days)
            if pending:
                remaining = max(0, (date.fromisoformat(end) -
                                    date.fromisoformat(max(start, self.date))).days + 1)
                maximum = len(days) + remaining
                if maximum <= 5:
                    horizon = "short"
                elif horizon != "medium" and not (horizon == "swing" and maximum <= 40):
                    horizon = "awaiting_calendar"
            elif not days:
                horizon = "awaiting_calendar"
            yield horizon, (start, end, self.before(start), pending)


def prices_for(store, code, base, end, as_of):
    prices = {}
    returns = []
    for dataset, symbol, prefix in (("price", code, ""), ("index_tr", "TAIEX_TR", "benchmark_")):
        rows = {}
        for label, day in (("base", base), ("end", end)):
            point = None
            if day:
                hits = store.rows(dataset, symbol, day, day, as_of=as_of)
                if hits:
                    row, = hits
                    if (row["dataset"], row["code"], row["date"]) != (dataset, symbol, day):
                        raise ValueError("market_row_identity")
                    rows[day] = row["values"]
                    point = settle.endpoint(dataset, rows, day, "close")
                    if point:
                        point["source"] = {"dataset": dataset, "code": symbol, "revision": row["revision"],
                                           "source": row["source"], "available_at": row["available_at"]}
            prices[prefix + label] = point
        returns.append(settle.return_pct(rows, base, end, "close"))
    excess = None if None in returns else returns[0] - returns[1]
    return prices, excess


def score(bundle_id, direction_id, horizon, members, calendar, cutoff, policies, program, provenance):
    first = members[0][0]
    windows = {tuple(member[2]) for member in members}
    signals = {member[0]["direction"] for member in members}
    direction = "long" if policies[0] == "representative_long" else (
        (next(iter(signals)) or "unknown") if len(signals) == 1 else "unknown")
    start, end, base, pending = next(iter(windows)) if len(windows) == 1 else (None, None, None, False)
    code = first["stock_codes"][0]
    prices = excess = to_date = None
    verdict = "pending" if pending else "unknown"
    gaps = None
    if base:
        through = min(end or calendar.date, calendar.date)
        coverage = calendar.store.coverage("index_tr", "TAIEX_TR", base, through, as_of=calendar.as_of)
        gaps = coverage["missing_dates"] or coverage.get("reason")
    if gaps:
        verdict = "pending" if pending else "unknown"
    elif start and end and not pending:
        days = calendar.sessions(start, end)
        prices, excess = prices_for(calendar.store, code, base, days[-1] if days else None, calendar.as_of)
        if direction in ("long", "short") and excess is not None:
            hit, miss = (">", "<=") if direction == "long" else ("<", ">=")
            rule = {"metric": "excess_pp", "bands": [
                {"when": [[hit, 0]], "verdict": "hit"}, {"when": [[miss, 0]], "verdict": "miss"}]}
            verdict, _, _ = evaluate(rule, {"excess_pp": excess}, {}, {}, {}, days, base)
    elif pending and base and start:
        elapsed = calendar.sessions(start, calendar.date)
        if elapsed:
            prices, to_date = prices_for(calendar.store, code, base, elapsed[-1], calendar.as_of)
    levels = {name: cell.get("level") for _, (name, cell), _ in members}
    observed = {name: cell.get("observedAt") for _, (name, cell), _ in members}
    row = {"schema": "brain-map-settlement/v1", "settlement_id": f"map-{bundle_id}-{direction_id}-{horizon}",
           "bundle_id": bundle_id, "direction_id": direction_id, "horizon": horizon,
           "claim_ids": [claim["claim_id"] for claim, _, _ in members], "levels": levels,
           "stock_code": code, "direction": direction, "published_at": first["published_at"],
           "time_grade": "A" if all(claim["time_grade"] == "A" for claim, _, _ in members) else "B",
           "time_grade_basis": "claim", "calendar_gap": bool(gaps),
           "strategy_id": "map-excess", "strategy_version": "v0-provisional", "rule_ref": RULE,
           "rule_status": "暫定", "direction_policy": policies[0], "window_policy": policies[1],
           "policy_basis": "原文" if policies == ("explicit_only", "explicit_only") else "推定",
           "cutoff": {**provenance, "date": cutoff, "observedAt": observed},
           "window": {"start": start, "end": end}, "prices": prices,
           "verdict": verdict, "excess_pp": float(excess) if excess is not None else None,
           "to_date_excess_pp": float(to_date) if to_date is not None else None,
           "maturity_note": "未到期，不算數" if pending else None,
           "big": False, "origin": "computed"}
    return dict(row, inputs_sha256=settle.fingerprint(row), program=program)


def summarize(rows):
    def stats(group):
        excess = [row["excess_pp"] for row in group if row["excess_pp"] is not None]
        return {"count": len(group), **{key: sum(row["verdict"] == key for row in group)
                                        for key in ("hit", "miss", "unknown", "pending")},
                "mean_excess_pp": mean(excess) if excess else None,
                "median_excess_pp": median(excess) if excess else None}

    groups = {}
    for horizon in (*LENGTHS, "unclassified", "awaiting_calendar"):
        group = [row for row in rows if row["horizon"] == horizon]
        groups[horizon] = {**stats(group), "time_grade": {
            grade: stats([row for row in group if row["time_grade"] == grade]) for grade in ("A", "B")}}
    return {"count": len(rows), "horizons": groups, "rule_ref": RULE, "rule_status": "暫定",
            "cutoff_basis": rows[0]["cutoff"]["basis"], "cutoff_date": rows[0]["cutoff"]["date"],
            "policy_basis": rows[0]["policy_basis"],
            "direction_policy": rows[0]["direction_policy"], "window_policy": rows[0]["window_policy"]}


def numbers_table(rows):
    directions = {}
    for row in rows:
        group = directions.setdefault(row["direction_id"], {"direction_id": row["direction_id"],
                                                            "stock_code": row["stock_code"], "horizons": {}})
        columns = {}
        for name, item in (("primary", row), ("reference", row.get("reference"))):
            if item:
                columns[name] = {"cutoff": item["cutoff"]["date"], "excess_pp": item["excess_pp"],
                                 "to_date_excess_pp": item["to_date_excess_pp"], "note": item["maturity_note"]}
        group["horizons"][row["horizon"]] = columns
    return {"bundle_id": rows[0]["bundle_id"], "rule_ref": RULE, "rule_status": "暫定",
            "policy_basis": rows[0]["policy_basis"], "rows": list(directions.values())}


def write_results(root, rows):
    path = root / "map-settlements.jsonl"
    with private_file(root / ".brain.lock", os.O_CREAT | os.O_RDWR) as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            with private_file(path, os.O_RDONLY) as stream:
                previous = stream.read()
        except FileNotFoundError:
            previous = b""
        if previous and not previous.endswith(b"\n"):
            raise ValueError("incomplete_map_ledger")
        latest = {}
        first = rows[0]
        def context(row):
            return (row["direction_policy"], row["window_policy"], row["cutoff"]["date"],
                    row.get("reference", {}).get("cutoff", {}).get("date"))

        for line in previous.splitlines():
            old = json.loads(line)
            if old["bundle_id"] == first["bundle_id"] and context(old) != context(first):
                raise ValueError("map_policy_or_cutoff_conflict")
            latest[old["settlement_id"]] = old
        added = []
        for row in rows:
            if row["horizon"] == "awaiting_calendar":
                continue
            old = latest.get(row["settlement_id"])
            if old and old["inputs_sha256"] == row["inputs_sha256"]:
                continue
            if old:
                row = dict(row, supersedes=old["inputs_sha256"])
            added.append(settle.json_bytes(row))
        if added:
            PrivateStore.atomic_write(path, previous + b"".join(added), replace=True)
        PrivateStore.atomic_write(root / "map-excess-table.json", settle.json_bytes(numbers_table(rows)), replace=True)


def run(args, store, program, imported):
    root = checked_root(args.data_dir)
    private_directory(root)
    bundle, incoming, source = load_bundle(args, imported)
    ids = [direction["id"] for direction in bundle["directions"]]
    if not ids or any(type(ident) is not int or ident < 0 for ident in ids) or len(set(ids)) != len(ids):
        raise ValueError("invalid_direction_ids")
    calendar = Calendar(store, args.as_of)
    cutoff = settle.date_text(args.cutoff)
    policies = (args.direction_policy, args.window_policy)
    reference = args.reference_cutoff
    if bundle["bundleId"] == LEGACY_ID:
        if (cutoff, reference, policies) != (ARCHIVE_DATE, REFERENCE_DATE, ("representative_long", "fixed_from_cutoff")):
            raise ValueError("invalid_september_comparison")
        provenance = {cutoff: {"basis": "外部可驗寫作時間", "source": ARCHIVE_REF, "frozenFor": REFERENCE_DATE},
                      reference: {"basis": "自述", "source": "research/legacy-929/MANIFEST.json#frozenFor",
                                  "frozenFor": REFERENCE_DATE}}
    else:
        frozen = bundle.get("frozenFor")
        if reference or (frozen is not None and frozen != cutoff):
            raise ValueError("invalid_bundle_cutoff")
        provenance = {cutoff: {"basis": "自述" if frozen else "指定", "source": "frozenFor" if frozen else "cli",
                               "frozenFor": frozen}}
    cutoffs = [cutoff, reference] if reference else [cutoff]
    groups = {day: {} for day in cutoffs}
    for claim, _ in incoming:
        _, _, index, _, name = claim["source_ref"]["pointer"].split("/")
        direction = bundle["directions"][int(index)]
        cell = direction["factors"][name]
        if not claim["stock_codes"] or not re.fullmatch(r"[0-9]{4,6}[A-Z]?", claim["stock_codes"][0]):
            raise ValueError("invalid_direction")
        signal = direction_of(cell.get("direction", direction.get("direction")))
        claim["direction"] = signal if signal != "unknown" else None
        explicit = list(calendar.windows(claim["horizon"], "explicit_only", cutoff))
        if explicit[0][0] != "awaiting_calendar":
            claim["horizon_class"] = explicit[0][0]
        for day in cutoffs:
            for horizon, dates in (explicit if policies[1] == "explicit_only" else
                                   calendar.windows(None, policies[1], day)):
                groups[day].setdefault((direction["id"], horizon), []).append((claim, (name, cell), dates))
    batches = {day: [score(bundle["bundleId"], ident, horizon, members, calendar, day, policies, program,
                           provenance[day])
                     for (ident, horizon), members in groups[day].items()] for day in cutoffs}
    rows = batches[cutoff]
    report = summarize(rows)
    if reference:
        report = {"primary": report, "reference": {**summarize(batches[reference]), "label": "自述起點，參考"}}
        comparisons = {row["settlement_id"]: row for row in batches[reference]}
        for row in rows:
            row["reference"] = comparisons[row["settlement_id"]]
            row["inputs_sha256"] = settle.fingerprint([row["inputs_sha256"], row["reference"]["inputs_sha256"]])
    claims.store(SimpleNamespace(data_dir=root, command="import-map"), incoming, source, imported)
    write_results(root, rows)
    return report


def as_of(value):
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        value += "T23:59:59+08:00"
    return settle.parse_as_of(value).astimezone(claims.TAIPEI).isoformat()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("repo", "data-dir", "market-dir"):
        parser.add_argument("--" + key, type=Path, required=True)
    for key in ("approved-copy", "release-manifest", "release-receipt", "evidence"):
        parser.add_argument("--" + key, type=Path)
    for key in ("commit", "path", "cutoff"):
        parser.add_argument("--" + key, required=True)
    parser.add_argument("--reference-cutoff", help="self-reported September comparison date")
    parser.add_argument("--as-of", type=as_of, required=True)
    parser.add_argument("--direction-policy", choices=("explicit_only", "representative_long"), default="explicit_only")
    parser.add_argument("--window-policy", choices=("explicit_only", "fixed_from_cutoff"), default="explicit_only")
    args = parser.parse_args()
    try:
        from relaylib.market.store import MarketStore
        store = MarketStore(checked_root(args.market_dir), offline=True)
        report = run(args, store, settle.program_commit(), datetime.now(timezone.utc).isoformat())
        print(settle.json_bytes(report).decode(), end="")
        reports = [report["primary"], report["reference"]] if "primary" in report else [report]
        return 0 if any(group["mean_excess_pp"] is not None for column in reports
                        for group in column["horizons"].values()) else 3
    except (ImportError, KeyError, TypeError, ValueError, OSError, claims.ClaimError,
            subprocess.CalledProcessError, settle.RelayError) as error:
        print("map settlement failed (" + type(error).__name__ + ")", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
