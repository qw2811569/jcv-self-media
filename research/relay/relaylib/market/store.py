"""Private, revisioned market cache. All readers apply the same publication cutoff."""
import csv
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re

from .. import toolbox
from ..common import RelayError, TAIPEI, locked, taipei_now, write_atomic
from . import calendar, sources


def packed(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def safe_path(path):
    path = Path(path).expanduser().absolute()
    if ".." in path.parts:
        raise RelayError("market_dir_invalid")
    for ancestor in (*reversed(path.parents), path):
        if ancestor.is_symlink():
            raise RelayError("state_symlink")
        if (ancestor.name == ".git" or os.path.lexists(ancestor / ".git")
                or ((ancestor / "HEAD").is_file() and (ancestor / "objects").is_dir())):
            raise RelayError("market_dir_inside_git")
    return path


def private_dir(path):
    path = safe_path(path)
    if not path.exists():
        if not path.parent.exists():
            private_dir(path.parent)
        path.mkdir(mode=0o700, exist_ok=True)
    if not path.is_dir() or path.stat().st_mode & 0o077:
        raise RelayError("market_dir_permissions")
    return path


def load(path, default=None):
    path = safe_path(path)
    return json.loads(path.read_bytes()) if path.is_file() else default


def save(path, content):
    private_dir(path.parent)
    write_atomic(safe_path(path), content)


def _trim_spans(spans, excluded):
    if not excluded:
        return spans
    trimmed = []
    delta = dt.timedelta(days=1)
    ordered = sorted(excluded)
    for lo, hi in spans:
        cursor = calendar.day(lo)
        last = calendar.day(hi)
        for d in ordered:
            target = calendar.day(d)
            if target < cursor:
                continue
            if target > last:
                break
            if cursor < target:
                trimmed.append((cursor.isoformat(), (target - delta).isoformat()))
            cursor = target + delta
        if cursor <= last:
            trimmed.append((cursor.isoformat(), last.isoformat()))
    return trimmed


def gaps(start, end, spans):
    cursor = calendar.day(start)
    last = calendar.day(end)
    delta = dt.timedelta(days=1)
    for lo, hi in sorted(spans):
        a, b = calendar.day(lo), calendar.day(hi)
        if a > last:
            break
        if cursor < a:
            yield cursor.isoformat(), (a - delta).isoformat()
        cursor = max(cursor, b + delta)
    if cursor <= last:
        yield cursor.isoformat(), end


class MarketStore:
    def __init__(self, market_dir, *, offline=False, finmind_env_file=None,
                 transports=None, ledger_dir=None, now_fn=None):
        self.root = safe_path(market_dir or os.environ.get("RK_MARKET_DIR")
                              or toolbox.resolve_rk_home() / "market")
        self.offline = offline
        self.now = now_fn or taipei_now
        self.client = sources.Client(finmind_env_file, transports, ledger_dir, self.now)
        self.home = None
        self.market_hint = {}
        self.differences = 0
        self.errors = set()
        self.no_sources = set()

    def _check(self, dataset, code, start, end, as_of):
        if dataset not in sources.UNITS or not re.fullmatch(r"[A-Za-z0-9_]{1,64}", code):
            raise RelayError("market_query_invalid")
        if calendar.day(start) > calendar.day(end):
            raise RelayError("invalid_date_range")
        return calendar.cutoff(as_of)

    def _history(self, dataset, code, start, end):
        records = []
        for year in range(int(start[:4]), int(end[:4]) + 1):
            path = safe_path(self.root / "rows" / dataset / code / ("%04d.jsonl" % year))
            if path.exists():
                with path.open(encoding="utf8") as stream:
                    for line in stream:
                        row = json.loads(line)
                        if row["dataset"] != dataset or row["code"] != code:
                            raise RelayError("market_cache_invalid")
                        if start <= row["date"] <= end:
                            records.append(row)
        return records

    def _receipt(self, action, body):
        raw = packed(body).encode()
        today = self.now().astimezone(TAIPEI).date().isoformat()
        name = "{}-{}-{}.json".format(today, action, digest(raw)[:12])
        save(self.root / "receipts" / name, raw)
        return name

    def _raw(self, sha):
        if not re.fullmatch("[0-9a-f]{64}", str(sha)):
            raise RelayError("market_raw_corrupt")
        raw = safe_path(self.root / "raw" / sha).read_bytes()
        if digest(raw) != sha:
            raise RelayError("market_raw_corrupt")
        return raw

    def _response(self, request):
        # A bulk official response may be reused by many companies. Cache only successful
        # documents. A current snapshot is eligible for revalidation on the next day.
        key = digest(packed(request.key()).encode())
        pointer = self.root / "requests" / (key + ".json")
        meta = load(pointer)
        if meta:
            return self._raw(meta["raw_sha256"]), meta
        raw = self.client.get(request)
        fingerprint = digest(raw)
        path = safe_path(self.root / "raw" / fingerprint)
        if not path.exists():
            save(path, raw)
        meta = {"kind": request.kind, "ref": request.ref, "raw_sha256": fingerprint,
                "fetched_at": self.now().astimezone(TAIPEI).isoformat()}
        save(pointer, packed(meta))
        return raw, meta

    def _min_available(self, rows):
        earliest = {}
        for row in rows:
            when = calendar.cutoff(row["available_at"])
            date = row["date"]
            if date not in earliest or when < earliest[date]:
                earliest[date] = when
        return earliest

    def _merge(self, dataset, code, observations):
        if not observations:
            return
        history = self._history(dataset, code, min(observations), max(observations))
        min_avail = self._min_available(history)
        latest = {}
        for row in history:
            if row["revision"] > latest.get(row["date"], {}).get("revision", -1):
                latest[row["date"]] = row
        changes = {}
        for date, candidates in sorted(observations.items()):
            prior = latest.get(date)
            official = next((r for r in candidates if r["source"]["kind"] != "finmind"), None)
            other = next((r for r in candidates if r["source"]["kind"] == "finmind"), None)
            old_official, old_other = None, None
            if prior:
                if prior["source"]["kind"] == "finmind":
                    old_other = prior
                elif " | crosscheck=" in prior["source"]["ref"]:
                    receipt = prior["source"]["ref"].rsplit(" | crosscheck=", 1)[1]
                    saved = load(self.root / "receipts" / receipt)
                    old_official, old_other = saved["observations"]
                else:
                    old_official = prior
            earliest = min_avail.get(date)
            # A previous parser may have normalized data without evidence for
            # this board, masked it, or stored a pre-release snapshot. Never
            # reuse those values as a fresh observation.
            retained_partial_sbl = False
            if old_official:
                if sources.fetched_before_release(old_official, earliest):
                    old_official = None
                elif sources.stale_units(old_official):
                    old_ref = sources._unit_ref(old_official)
                    if (dataset == "sbl" and old_official["source"]["kind"] == "twse"
                            and sources.UNIT_CHECK_TWSE in old_ref and "sbl_sell=unit_unconfirmed" in old_ref):
                        kept, kept_src = sources.row_evidence(
                            "sbl", dict(old_official["values"], sbl_sell=None),
                            dict(old_official["source"], ref=old_ref), "twse")
                        old_official = dict(old_official, values=kept, source=kept_src)
                        retained_partial_sbl = True
                    else:
                        old_official = None
            if old_other and (sources.stale_units(old_other)
                              or sources.fetched_before_release(old_other, earliest)):
                old_other = None
            official = official or old_official
            other = other or old_other
            if retained_partial_sbl and official is old_official and (not other or other["values"].get("sbl_sell") is None):
                continue
            chosen = official or other
            row = dict(chosen, revision=0, crosscheck=None)
            if official and other:
                primary, secondary = official["values"], other["values"]
                shared = sorted(k for k in primary if primary[k] is not None and secondary[k] is not None)
                diff = [k for k in shared if primary[k] != secondary[k]]
                supplement = sorted(k for k in primary if primary[k] is None and secondary[k] is not None)
                row["values"] = dict(primary, **{k: secondary[k] for k in supplement})
                scope_fields = []
                scope_differences = {}
                if (dataset == "price" and official["source"]["kind"] == "tpex"
                        and any(secondary[k] is not None for k in ("volume", "turnover"))):
                    scope_fields = ["volume", "turnover"]
                    # A pair always has one coherent volume/turnover scope. If the
                    # inclusive source itself lacks a field, leave that field missing.
                    row["values"].update({k: secondary[k] for k in scope_fields})
                    scope_differences = {k: [primary[k], secondary[k]] for k in scope_fields if k in diff}
                    diff = [k for k in diff if k not in scope_fields]
                    shared = [k for k in shared if k not in scope_fields]
                if shared:
                    row["crosscheck"] = {"other_kind": "finmind", "equal": not diff, "fields_differ": diff}
                if diff or supplement or scope_fields:
                    evidence = {"dataset": dataset, "code": code, "date": date,
                                "observations": [official, other], "finmind_fields": sorted(set(supplement + scope_fields)),
                                "differences": {k: [primary[k], secondary[k]] for k in diff}}
                    combined = dict(official["source"])
                    if scope_fields:
                        evidence["official_reporting_units"] = {"volume": "lots", "turnover": "thousand_twd"}
                        evidence["official_reported_values"] = {
                            k: sources.dec(sources.number(primary[k]) / 1000) if primary[k] is not None else None
                            for k in scope_fields}
                        evidence["scope_difference"] = scope_differences
                        evidence["official_minus_finmind"] = {k: sources.dec(sources.diff(*pair))
                                                             for k, pair in scope_differences.items()}
                        evidence["within_one_reporting_unit"] = [
                            k for k, delta in evidence["official_minus_finmind"].items() if abs(sources.number(delta)) < 1000]
                        combined["volume_scope"] = "incl_block"
                        combined["ref"] = combined["ref"].split("#", 1)[0] + "#volume_scope=incl_block_via_FinMind;tradingStock_excludes_blocks"
                    receipt = self._receipt("crosscheck", evidence)
                    row["source"] = dict(combined, ref=combined["ref"] + " | crosscheck=" + receipt)
                    row["available_at"] = max(official["available_at"], other["available_at"])
                    self.differences += bool(diff)
            if prior:
                prior_stale = (sources.legacy_units(prior)
                               or (sources.unconfirmed_units(prior) and not sources.unconfirmed_units(row))
                               or sources.fetched_before_release(prior, earliest))
                if (not prior_stale and prior["values"] == row["values"]
                        and prior["source"]["kind"] == row["source"]["kind"]
                        and prior["source"].get("volume_scope") == row["source"].get("volume_scope")):
                    if not row["crosscheck"] or prior["crosscheck"] == row["crosscheck"]:
                        continue
                row["revision"] = prior["revision"] + 1
                # An observed correction must never rewrite what a past reader could know.
                observed = [r["source"]["fetched_at"] for r in candidates]
                row["available_at"] = max(calendar.cutoff(t) for t in
                                          [row["available_at"], prior["available_at"], *observed]).isoformat()
            changes.setdefault(date[:4], []).append(packed(row) + "\n")
        for year, lines in changes.items():
            path = safe_path(self.root / "rows" / dataset / code / (year + ".jsonl"))
            previous = path.read_bytes() if path.exists() else b""
            save(path, previous + "".join(lines).encode())

    def _fetch(self, dataset, code, start, end, limit):
        now = self.now().astimezone(TAIPEI)
        today = now.date().isoformat()
        hint = self.market_hint.get(code)
        sessions = []
        dated_boards, traded_on = [], {}
        if dataset in sources.BOARD_UNITS:
            if not hint and self.client.finmind:
                self.industry_of(code, as_of=limit.isoformat())
                hint = self.market_hint.get(code)
            dated_boards = load(self.root / "industry" / (code + ".json"), [])
            traded_on = {r["date"]: r["source"]["kind"] for r in self._history("price", code, start, end)
                         if r["source"]["kind"] in ("twse", "tpex")}
        daily = dataset in ("industry_index", "inst", "margin", "sbl", "daytrade", "foreign_hold", "valuation")
        if daily:
            calendar_end = min(now.date(), calendar.day(end) + dt.timedelta(days=21)) if dataset == "daytrade" else calendar.day(end)
            sessions = self.sessions(start, calendar_end.isoformat(), as_of=now.isoformat())
        private_dir(self.root)
        with locked(self.root, "market"):
            mode = "paired" if self.client.finmind else "official"
            path = self.root / "coverage" / mode / dataset / (code + ".json")
            history = load(path, [])
            covered = list(history)
            if not self.client.finmind:
                covered.extend(load(self.root / "coverage" / "paired" / dataset / (code + ".json"), []))
            # A completed lookup can legitimately include an unpublished month,
            # quarter or T+2 session. Reuse that observation until its cutoff changes.
            effective = min(now, limit)
            phase = effective.date().isoformat()
            if dataset not in ("fin_q", "revenue"):
                phase += "-released" if effective >= calendar.cutoff(calendar.available_at(dataset, phase)) else "-pending"
            checked_at = today + "/" + phase
            # Old phase checkpoints cannot satisfy a query on a later day.
            history = [entry for entry in history if entry[2] is None or entry[2].split("/")[0] == today]
            spans = [(lo, hi) for lo, hi, expires in covered if expires in (None, today, checked_at)]
            existing = self._history(dataset, code, start, end)
            min_avail = self._min_available(existing)
            latest = {}
            for row in existing:
                if row["revision"] > latest.get(row["date"], {}).get("revision", -1):
                    latest[row["date"]] = row
            refetch_dates = set()
            early_dates = set()
            for d, row in latest.items():
                if sources.fetched_before_release(row, min_avail.get(d)):
                    early_dates.add(d)
                elif self.client.finmind and dataset in sources.BOARD_UNITS and sources.stale_units(row):
                    row_market = row["source"]["kind"]
                    if row_market not in ("twse", "tpex"):
                        row_market = sources.board_on(d, dated_boards, traded_on)
                    if row_market in ("twse", "tpex"):
                        refetch_dates.add(d)
            if refetch_dates:
                spans = [(lo, hi) for lo, hi in spans if not any(lo <= d <= hi for d in refetch_dates)]
            if early_dates:
                spans = _trim_spans(spans, early_dates)
            missing_ranges = list(gaps(start, end, spans))
            batch_path = self.root / "batches" / (code + ".json")
            batches = load(batch_path, []) if dataset == "price_adj" else []
            if dataset == "price_adj" and self.client.finmind:
                covered = any(b["start"] <= start and end <= b["end"] for b in batches)
                missing_ranges = [(start, end)] if missing_ranges or not covered else []
            for lo, hi in missing_ranges:
                observations = {}
                plans = sources.requests_for(dataset, code, lo, hi, hint, self.client.finmind, today, self.home,
                                              sessions=sessions, limit=min(now, limit), observations=observations)
                requested = False
                new_batch = None
                try:
                    for req in plans:
                        requested = True
                        # A fresh publication or revised table must be queried again after
                        # its release. Older, complete source documents stay content-addressed.
                        if req.vintage and dataset not in ("tdcc", "revenue", "fin_q"):
                            release = calendar.cutoff(calendar.available_at(dataset, today))
                            req.vintage += "-released" if now >= release else "-pending"
                        try:
                            raw, meta = self._response(req)
                            for date, fields, announced in sources.records(req, raw, dataset, code):
                                if not lo <= date <= hi or req.sample and date != req.sample:
                                    continue
                                market = req.kind
                                if dataset in sources.BOARD_UNITS and req.kind == "finmind":
                                    market = sources.board_on(date, dated_boards, traded_on)
                                release_market = market if market in ("twse", "tpex") else ("tpex" if req.kind == "finmind" else market)
                                release = calendar.available_at(dataset, date, announced, market=release_market, sessions=sessions)
                                if not release or (dataset in sources.PRE_RELEASE_GUARD
                                                   and calendar.cutoff(release) > now):
                                    continue
                                fields, evidence = sources.row_evidence(dataset, fields, meta, market)
                                row = {"schema": "market-row/v1", "dataset": dataset, "code": code,
                                       "date": date, "available_at": release, "values": fields,
                                       "units": sources.UNITS[dataset], "source": evidence}
                                observations.setdefault(date, []).append(row)
                            if dataset == "price_adj":
                                new_batch = {"start": lo, "end": hi, "raw_sha256": meta["raw_sha256"]}
                        except (ValueError, UnicodeError, KeyError, TypeError, csv.Error):
                            self.errors.add((dataset, code))
                            raise RelayError("market_source_error", req.endpoint + ": invalid_response") from None
                        except RelayError as exc:
                            if exc.code == "market_source_error":
                                self.errors.add((dataset, code))
                            raise
                finally:
                    self._merge(dataset, code, observations)
                if new_batch and new_batch not in batches and observations:
                    batches.append(new_batch)
                    save(batch_path, packed(batches))
                if not requested:
                    if dataset == "price_adj" and not self._visible(dataset, code, lo, hi, limit):
                        raise RelayError("finmind_token_missing")
                    if dataset == "fin_q" or (dataset == "industry_index"
                                              and calendar.cutoff(calendar.available_at(dataset, lo)) <= now):
                        self.no_sources.add((dataset, code))
                    continue
                mature = sources.cache_through(dataset, lo, hi, min(limit, now) if daily else now, observations)
                if dataset == "daytrade" and hint != "twse":
                    releases = ((d, calendar.available_at(dataset, d, market="tpex", sessions=sessions))
                                for d in sessions if lo <= d <= hi)
                    final = [d for d, release in releases if release and calendar.cutoff(release) <= min(now, limit)]
                    mature = min(mature, final[-1]) if final else None
                if not mature or mature < hi:
                    pending = lo if not mature or mature < lo else (calendar.day(mature) + dt.timedelta(days=1)).isoformat()
                    entry = [pending, hi, checked_at]
                    if entry not in history:
                        history.append(entry)
                    save(path, packed(history))
                if not mature or mature < lo:
                    continue
                if dataset == "industry_index" and self.client.finmind:
                    # A daily official sample cannot certify the surrounding historical interval.
                    continue
                # Only the trailing week can still be revised by the daily source cycle.
                stable = (now.date() - dt.timedelta(days=7)).isoformat()
                if lo <= min(stable, mature):
                    entry = [lo, min(stable, mature), None]
                    if entry not in history:
                        history.append(entry)
                if mature > stable:
                    entry = [max(lo, (calendar.day(stable) + dt.timedelta(days=1)).isoformat()), mature, today]
                    if entry not in history:
                        history.append(entry)
                save(path, packed(history))

    def rows(self, dataset, code, start, end, *, as_of):
        limit = self._check(dataset, code, start, end, as_of)
        end = min(end, limit.date().isoformat())
        if end < start:
            return []
        if not self.offline:
            self.errors.discard((dataset, code))
            self.no_sources.discard((dataset, code))
            fetch_end = min(end, self.now().astimezone(TAIPEI).date().isoformat())
            if fetch_end >= start:
                try:
                    self._fetch(dataset, code, start, fetch_end, limit)
                except RelayError as exc:
                    if exc.code in EXIT_CODES or exc.code in ("state_symlink", "market_dir_inside_git", "market_dir_permissions"):
                        raise
                    self.errors.add((dataset, code))
                    raise RelayError("market_source_error", exc.detail or exc.code) from None
        return self._visible(dataset, code, start, end, limit)

    def _visible(self, dataset, code, start, end, limit):
        history = self._history(dataset, code, start, end)
        min_avail = self._min_available(history)
        latest = {}
        for row in history:
            if sources.fetched_before_release(row, min_avail.get(row["date"])):
                continue
            if calendar.cutoff(row["available_at"]) <= limit:
                if row["revision"] > latest.get(row["date"], {}).get("revision", -1):
                    latest[row["date"]] = row
        result = [latest[key] for key in sorted(latest)]
        if dataset == "price":
            # Preview caches predate the scope field. Their original documents
            # and revisions stay untouched; no value proves its own scope.
            for row in result:
                if not row["source"].get("volume_scope"):
                    row["source"] = dict(row["source"], volume_scope="unknown")
        legacy = [row for row in result if sources.legacy_units(row)]
        if legacy:
            dated_boards, traded_on = [], {}
            if any(row["source"]["kind"] == "finmind" for row in legacy):
                dated_boards = load(self.root / "industry" / (code + ".json"), [])
                traded_on = {r["date"]: r["source"]["kind"] for r in self._history("price", code, start, end)
                             if r["source"]["kind"] in ("twse", "tpex") and calendar.cutoff(r["available_at"]) <= limit}
            for row in legacy:
                source = row["source"]
                market = source["kind"]
                if market == "finmind":
                    market = sources.board_on(row["date"], dated_boards, traded_on)
                # Pre-12/13 legacy OTC rows must stay masked on offline read until refetched.
                effective_market = "twse" if market == "twse" else None
                ref, sep, receipt = source["ref"].partition(" | crosscheck=")
                row["values"], row["source"] = sources.row_evidence(
                    dataset, row["values"], dict(source, ref=ref), effective_market)
                row["source"]["ref"] += sep + receipt
                # Old comparisons included values suppressed under the current unit rules.
                row["crosscheck"] = None
        if dataset == "price_adj" and result:
            return self._one_adjustment_basis(code, start, end, result)
        return result

    def _one_adjustment_basis(self, code, start, end, rows):
        # A split/dividend may change all adjusted prices between two source
        # responses. Never join two independently rebased histories into a return.
        batches = load(self.root / "batches" / (code + ".json"), [])
        if len({row["source"]["raw_sha256"] for row in rows}) == 1:
            return rows
        best = []
        for batch in reversed(batches):
            if batch["end"] < start or batch["start"] > end:
                continue
            sha = batch["raw_sha256"]
            raw = self._raw(sha)
            batch_values = {d: v for d, v, _ in sources.fm_records(raw, "price_adj", code)}
            eligible = [row for row in rows if row["values"] == batch_values.get(row["date"])]
            if len(eligible) > len(best):
                best = eligible
                if len(best) == len(rows):
                    break
        return best

    def hidden_calendar_rows(self, start, end, *, as_of):
        limit = calendar.cutoff(as_of)
        cal_end = min(end, limit.date().isoformat())
        if start > cal_end:
            return []
        cal_history = self._history("index_tr", "TAIEX_TR", start, cal_end)
        cal_min = self._min_available(cal_history)
        cal_visible = {r["date"] for r in self._visible("index_tr", "TAIEX_TR", start, cal_end, limit)}
        latest = {}
        for row in cal_history:
            date = row["date"]
            if (date not in cal_visible
                    and calendar.cutoff(row["available_at"]) <= limit
                    and sources.fetched_before_release(row, cal_min.get(date))):
                if row["revision"] > latest.get(date, {}).get("revision", -1):
                    latest[date] = row
        return [dict(latest[date], values=dict(latest[date]["values"], close=None))
                for date in sorted(latest)]

    def hidden_calendar_dates(self, start, end, *, as_of):
        return [row["date"] for row in self.hidden_calendar_rows(start, end, as_of=as_of)]

    def sessions(self, start, end, *, as_of):
        return sorted(set(calendar.sessions(self, start, end, as_of=as_of))
                      | set(self.hidden_calendar_dates(start, end, as_of=as_of)))

    def _daytrade_gap_counts(self, code, sessions, end, have, missing, limit, board):
        # Distinguish successful lookups that actually cover an asset/date
        # from a day never queried, and from an OTC publication still pending.
        from urllib.parse import parse_qs
        absent, present = set(), set()
        for path in safe_path(self.root / "requests").glob("*.json") if missing else ():
            meta = load(path)
            endpoint, _, query = meta["ref"].partition("?")
            params = parse_qs(query.partition("#")[0])
            sample = set()
            if endpoint == sources.FM["daytrade"] and params.get("data_id") == [code]:
                start, finish = params["start_date"][0], params["end_date"][0]
                sample.update(d for d in missing if start <= d <= finish)
            elif endpoint in ("stat", "TWTB4U") and meta["kind"] == board:
                date = sources.parse_day(params.get("date", [None])[0])
                if date in missing:
                    sample.add(date)
            if sample:
                fetched = calendar.cutoff(meta["fetched_at"])
                sampled = set()
                for d in sample:
                    release = calendar.available_at("daytrade", d, market=board, sessions=sessions)
                    if d in sessions and release and calendar.cutoff(release) <= fetched:
                        sampled.add(d)
                if not sampled:
                    continue
                raw = self._raw(meta["raw_sha256"])
                req = sources.Request(meta["kind"], endpoint, "", {}, date=next(iter(sampled)))
                dates = {d for d, _, _ in sources.records(req, raw, "daytrade", code)}
                present.update(sampled & dates)
                absent.update(sampled - dates)
        inspected = absent - present
        pending = 0
        for d in sessions:
            if d > end or d in have or d in missing:
                continue
            release = calendar.available_at("daytrade", d, market=board, sessions=sessions)
            if not release or calendar.cutoff(release) > limit:
                pending += 1
        return {"awaiting_final": pending, "source_missing": len(inspected),
                "not_fetched": len(missing) - len(inspected)}

    def coverage(self, dataset, code, start, end, *, as_of):
        try:
            rows = self.rows(dataset, code, start, end, as_of=as_of)
        except RelayError as exc:
            if exc.code not in ("finmind_token_missing", "market_source_error"):
                raise
            rows = self._visible(dataset, code, start, end, calendar.cutoff(as_of))
        have = {row["date"] for row in rows}
        limit = calendar.cutoff(as_of)
        hint = self.market_hint.get(code)
        if dataset == "daytrade" and not hint:
            classifications = load(self.root / "industry" / (code + ".json"), [])
            eligible = [r for r in classifications if r["date"] <= limit.date().isoformat()]
            hint = max(eligible, key=lambda r: r["date"])["market"] if eligible else None
            if not hint:
                prices = [r for r in self._history("price", code, start, end)
                          if r["source"]["kind"] in ("twse", "tpex") and calendar.cutoff(r["available_at"]) <= limit]
                hint = max(prices, key=lambda r: r["date"])["source"]["kind"] if prices else "tpex"
        calendar_end = min(calendar.day(end) + dt.timedelta(days=21), limit.date()) if dataset == "daytrade" else calendar.day(end)
        if calendar_end < calendar.day(start):
            result = {"have": 0, "expected": 0, "missing_dates": [], "reason": "not_fetched"}
            if dataset == "daytrade":
                result["gap_counts"] = {"awaiting_final": 0, "source_missing": 0, "not_fetched": 0}
            return result
        sessions = self.sessions(start, calendar_end.isoformat(), as_of=as_of)
        expected = set(calendar.periods(dataset, start, end, sessions, limit, market=hint)) | have
        if dataset not in ("tdcc", "revenue", "fin_q"):
            # Unknown weekdays must not be declared exchange holidays just because
            # this private cache has never fetched that calendar interval.
            checked = []
            for mode in ("official", "paired"):
                saved = load(self.root / "coverage" / mode / "index_tr/TAIEX_TR.json", [])
                checked.extend((a, b) for a, b, expires in saved
                               if not (isinstance(expires, str) and expires.endswith("-pending")))
            hidden_days = self.hidden_calendar_dates(start, min(end, limit.date().isoformat()), as_of=as_of)
            if hidden_days:
                checked = _trim_spans(checked, hidden_days)
            for a, b in gaps(start, min(end, calendar.cutoff(as_of).date().isoformat()), checked):
                for date in calendar.dates(a, b):
                    release = calendar.available_at(dataset, date, market=hint, sessions=sessions)
                    if calendar.day(date).weekday() < 5 and release and calendar.cutoff(release) <= limit:
                        expected.add(date)
        missing = sorted(expected - have)
        reason = None
        if missing or not have:
            reason = "source_error" if (dataset, code) in self.errors else "not_fetched"
        if (dataset, code) in self.errors:
            reason = "source_error"
        elif any("unit_unconfirmed" in r["source"]["ref"] for r in rows):
            reason = "unit_unconfirmed"
        elif not have and (dataset, code) in self.no_sources:
            reason = "no_source"
        result = {"have": len(have), "expected": len(expected), "missing_dates": missing, "reason": reason}
        if dataset == "daytrade":
            result["gap_counts"] = self._daytrade_gap_counts(code, sessions, end, have, missing, limit, hint)
        return result

    def industry_of(self, code, *, as_of):
        self._check("industry_index", code, "1970-01-01", "1970-01-01", as_of)
        return sources.industry_of(self, code, calendar.cutoff(as_of))

    def unit_check(self):
        tracked = set()
        for dataset in ("price", "inst", "margin", "sbl", "daytrade"):
            directory = safe_path(self.root / "rows" / dataset)
            tracked.update(path.name for path in directory.glob("*") if safe_path(path).is_dir())
        sources_by_raw = {}
        for path in safe_path(self.root / "requests").glob("*.json"):
            meta = load(path)
            endpoint = meta["ref"].split("?", 1)[0].split("#", 1)[0]
            if endpoint not in sources.UNIT_ENDPOINTS:
                continue
            sha = meta["raw_sha256"]
            if not re.fullmatch("[0-9a-f]{64}", sha):
                raise RelayError("market_raw_corrupt")
            key = (endpoint, sha)
            observed = calendar.cutoff(meta["fetched_at"])
            sources_by_raw[key] = max(observed, sources_by_raw.get(key, observed))
        series = {}
        for (endpoint, sha), _ in sorted(sources_by_raw.items(), key=lambda item: item[1]):
            raw = self._raw(sha)
            for key, fields in sources.raw_unit_observations(endpoint, raw, tracked):
                for field, value in fields.items():
                    n = sources.number(value)
                    if n is not None:
                        series.setdefault(endpoint + "." + field, {})[key] = n
        return sources.unit_buckets(series)

    def status(self, *, as_of):
        result = []
        root = safe_path(self.root / "rows")
        for dataset in sorted(root.glob("*")):
            for item in sorted(safe_path(dataset).iterdir()):
                years = sorted(safe_path(item).glob("*.jsonl"))
                if not years:
                    continue
                rows = self._history(dataset.name, item.name, years[0].stem + "-01-01", years[-1].stem + "-12-31")
                min_avail = self._min_available(rows)
                days = sorted({r["date"] for r in rows
                               if not sources.fetched_before_release(r, min_avail.get(r["date"]))
                               and calendar.cutoff(r["available_at"]) <= calendar.cutoff(as_of)})
                if days:
                    result.append({"dataset": dataset.name, "code": item.name, "start": days[0],
                                   "end": days[-1], "count": len(days)})
        return {"series": result, "requests_today": self.client.usage()}


EXIT_CODES = {"market_daily_cap": 43, "market_source_blocked": 42, "finmind_maintenance": 3,
              "finmind_token_missing": 3, "market_source_error": 3}


def fetch_company(store, code, end, days, as_of):
    if not 1 <= days <= 10000:
        raise RelayError("market_days_invalid")
    # Extend in calendar months until enough actual sessions are found.
    last = min(calendar.day(end), store.now().astimezone(TAIPEI).date())
    start = last - dt.timedelta(days=(days * 3 // 2 + 14))
    sessions = store.sessions(start.isoformat(), last.isoformat(), as_of=as_of)
    if len(sessions) < days:
        earlier = start - dt.timedelta(days=(days - len(sessions)) * 2 + 14)
        sessions = store.sessions(earlier.isoformat(), (start - dt.timedelta(days=1)).isoformat(), as_of=as_of) + sessions
    sessions = sessions[-days:]
    result = {"sessions": len(sessions), "datasets": {}, "missing": {}, "requests": store.client.counts}
    if not sessions:
        result["missing"]["index_tr"] = "not_fetched"
        return result, 3
    start, end = sessions[0], sessions[-1]
    industry = store.industry_of(code, as_of=as_of)
    targets = [(ds, code) for ds in sources.UNITS if ds not in ("index_tr", "industry_index")]
    targets += [("index_tr", "TAIEX_TR"), ("index_tr", "TPEX_TR")]
    if industry:
        targets.append(("industry_index", industry["index_code"]))
    else:
        result["missing"]["industry_index"] = "not_fetched"
    for dataset, symbol in targets:
        key = symbol if dataset == "index_tr" else dataset
        try:
            rows = store.rows(dataset, symbol, start, end, as_of=as_of)
            result["datasets"][key] = len(rows)
            if not rows:
                result["missing"][key] = "not_fetched"
        except RelayError as exc:
            if exc.code != "finmind_token_missing":
                raise
            result["missing"][key] = "not_fetched"
    result["crosscheck_differences"] = store.differences
    result["requests"] = dict(store.client.counts)
    store._receipt("fetch", dict(result, code=code, as_of=as_of))
    return result, 0 if any(result["datasets"].values()) else 3
