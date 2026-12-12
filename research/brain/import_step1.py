"""Read pinned Step1/P3 evidence and reconcile the historical ledger."""

import csv
import re
import subprocess
import unicodedata
from collections import Counter
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

from checks import COUNT_FIELDS, counts, episode_number, version_key
from storage import BrainError, fingerprint, jsonl, parse_json, sha256


CONTRACT_FIELDS = ("conditions", "params", "window", "settle_rule", "data_sources")
VERDICTS = {
    "中": "hit", "大中": "hit", "失準": "miss", "平手": "void",
    "hit": "hit", "miss": "miss", "void": "void", "unknown": "unknown",
    "資料缺": "unknown", "待開": "unknown",
}
COMMIT = re.compile(r"[0-9a-f]{40}|[0-9a-f]{64}")
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


@dataclass
class Evidence:
    raw: bytes
    ref: dict

    def json(self):
        return parse_json(self.raw)


class PodcastGit:
    def __init__(self, repo):
        self.repo = Path(repo).resolve()
        self.objects = {}

    def read(self, ref):
        commit, path = ref["commit"], ref["path"]
        relative = PurePosixPath(path)
        if (not COMMIT.fullmatch(commit) or relative.is_absolute() or ".." in relative.parts
                or not relative.parts or relative.parts[0] != "podcast"
                or {"trial-1", "answer-side-notes"}.intersection(relative.parts)):
            raise BrainError("invalid pinned Podcast source")
        key = (commit, path)
        if key not in self.objects:
            process = subprocess.run(
                ["git", "-C", str(self.repo), "show", f"{commit}:{path}"],
                check=False, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            )
            if process.returncode:
                raise BrainError(f"missing pinned Podcast object {commit}:{path}")
            self.objects[key] = Evidence(
                process.stdout, {"repo": "jcv-podcast", "commit": commit, "path": path,
                                 "sha256": sha256(process.stdout)},
            )
        evidence = self.objects[key]
        if ref.get("sha256", evidence.ref["sha256"]) != evidence.ref["sha256"]:
            raise BrainError(f"pinned Podcast object differs from expected fingerprint: {path}")
        return evidence


def step1_file(directory, name):
    path = directory / name
    if {"trial-1", "answer-side-notes"}.intersection(path.resolve().parts):
        raise BrainError("Step1 source is outside the permitted strategies input")
    raw = path.read_bytes()
    return Evidence(raw, {"path": name, "sha256": sha256(raw)})


def by_key(rows, key, label):
    result = {}
    for row in rows:
        identifier = row[key]
        if identifier in result:
            raise BrainError(f"{label}: duplicate {key}")
        result[identifier] = row
    return result


def strategy_rows(evidence):
    rows = {}
    for index, source in enumerate(jsonl(evidence.raw), 1):
        identifier = source["id"]
        if identifier in rows:
            raise BrainError("Step1 has duplicate strategy id")
        refs = [{**ref, "repo": ref.get("repo"), "commit": ref.get("commit"), "lines": ref.get("lines")}
                for ref in source["sources"]]
        step1_ref = {**evidence.ref, "lines": [index]}
        source_ref = {**step1_ref, "repo": None, "commit": None}
        contract = {field: source[field] for field in CONTRACT_FIELDS}
        cohorts = source["settlement_by_version"]
        versions = []
        for cohort in cohorts or [None]:
            episodes = cohort["ep"] if cohort else []
            versions.append({
                "version": cohort["label"] if cohort else "unversioned",
                "contract": contract,
                "contract_source": "step1_jsonl_shared",
                "first_ep": min(episodes) if episodes else source.get("first_seen_ep"),
                "last_ep": max(episodes) if episodes else source.get("last_seen_ep"),
                "adopted_on": None,
                "enabled_from": None,
                "disabled_on": None,
                "source_refs": [source_ref] + [
                    ref for ref in refs if not episodes or ref.get("ep") in {None, *episodes}
                ],
                "status": "designed",
                "status_evidence": [step1_ref],
                **({
                    "counted_episodes": episodes,
                    "step1_counts": {field: cohort[field] for field in COUNT_FIELDS},
                    "step1_exclusions": cohort.get("exclusions_from_prospective", []),
                    "step1_informative_upper_bound": cohort.get("eligible_informative_windows_upper_bound"),
                } if cohort else {}),
            })
        rows[identifier] = {
            "schema": "brain-strategy/v1",
            "strategy_id": identifier,
            "name": source["name"],
            "direction": source["direction"],
            "versions": versions,
            "status": "designed",
            "status_evidence": [step1_ref],
            "sample_note": "樣本不足",
            "source_sha256": evidence.ref["sha256"],
            "step1_baseline": True,
            **{field: source[field] for field in (*COUNT_FIELDS, "uses_exam_items", "protected_ids")},
        }
    if not rows:
        raise BrainError("Step1 strategies.jsonl is empty")
    return rows


def compare_markdown(strategies, markdown):
    """Cross-check the RS-69 Markdown version table against the JSONL cohorts."""
    expected = {
        (identifier, version["version"]): version["step1_counts"]
        for identifier, strategy in strategies.items()
        for version in strategy["versions"] if "step1_counts" in version
    }
    seen = set()
    conflicts = []
    in_table = False
    for line_number, line in enumerate(markdown.raw.decode().splitlines(), 1):
        if line.startswith("| 策略 | 選股版本與開獎口徑 |"):
            in_table = True
            continue
        if not line.startswith("|"):
            in_table = False
        if not in_table:
            continue
        cells = [cell.strip() for cell in line.strip("|").split("|")]
        if len(cells) < 5 or cells[0] not in strategies:
            continue
        identifier, label, _, total, breakdown = cells[:5]
        key = (identifier, label)
        match = re.fullmatch(r"(\d+)／(\d+)／(\d+)", breakdown)
        table_counts = None
        if total.isdigit() and match:
            table_counts = dict(zip(COUNT_FIELDS, [int(total), *map(int, match.groups())]))
        if key in seen or expected.get(key) != table_counts or key not in expected:
            conflicts.append({"kind": "step1_markdown_version_conflict", "strategy_id": identifier,
                              "version": label, "jsonl": expected.get(key), "markdown": table_counts,
                              "source": {**markdown.ref, "lines": [line_number]}})
        seen.add(key)
    for identifier, label in sorted(expected.keys() - seen):
        conflicts.append({"kind": "step1_markdown_version_missing", "strategy_id": identifier,
                          "version": label, "source": markdown.ref})
    return conflicts


def projected_value(pattern, text):
    try:
        matches = list(re.finditer(pattern, text))
    except re.error as exc:
        raise BrainError("invalid Step1 contract comparison pattern") from exc
    if len(matches) != 1:
        return None
    match = matches[0]
    values = match.groups() or (match.group(),)
    if any(value is None for value in values):
        return None
    return [
        re.sub(r"\s+", "", unicodedata.normalize("NFKC", value))
        .replace("−", "-").replace("～", "~").replace("–", "~").replace("≤", "<=").replace("≥", ">=")
        for value in values
    ]


def compare_step1_contracts(strategies, documents, projections):
    """Compare identifiable facets of the Markdown prose without treating paraphrases as rules."""
    checks = []
    covered = set()
    for projection in projections:
        strategy_id, field = projection["strategy_id"], projection["field"]
        document = projection["document"]
        if field not in {"settle_rule", "window"} or document not in documents:
            raise BrainError("invalid Step1 contract comparison projection")
        evidence = documents[document]
        lines = evidence.raw.decode().splitlines()
        first, last = projection["lines"]
        if type(first) is not int or type(last) is not int or first < 1 or last < first:
            raise BrainError("invalid Step1 contract comparison line range")
        excerpt = "\n".join(lines[first - 1:last])
        strategy = strategies[strategy_id]
        original = strategy["versions"][0]["contract"][field]
        left = projected_value(projection["jsonl_pattern"], original) if isinstance(original, str) else None
        right = projected_value(projection["markdown_pattern"], excerpt)
        status = "unresolved" if left is None or right is None else ("match" if left == right else "conflict")
        item = {
            "strategy_id": strategy_id, "field": field, "facet": projection["facet"], "status": status,
            "jsonl": {"value": left, "text": original, "source": strategy["status_evidence"][0]},
            "markdown": {"value": right, "text": excerpt, "source": {**evidence.ref, "lines": [first, last]}},
        }
        checks.append(item)
        if status != "unresolved":
            covered.add((strategy_id, field, document))
    gaps = []
    for strategy_id in strategies:
        missing = [
            {"field": field, "document": document}
            for field in ("settle_rule", "window") for document in documents
            if (strategy_id, field, document) not in covered
        ]
        unresolved = [item["facet"] for item in checks
                      if item["strategy_id"] == strategy_id and item["status"] == "unresolved"]
        if missing or unresolved:
            gaps.append({"kind": "settle_rule_not_cross_checked", "strategy_id": strategy_id,
                         "missing": missing, "unresolved_facets": unresolved})
    conflicts = [{"kind": "step1_settle_rule_conflict", **check}
                 for check in checks if check["status"] == "conflict"]
    return checks, conflicts, gaps


def observation_window(raw):
    result = {}
    for key in ("start", "end"):
        value = raw.get(key)
        matched = ISO_DATE.match(value) if isinstance(value, str) else None
        result[key] = matched.group() if matched else None
    return result


def publication(source, ref):
    times = [
        version for version in source.get("published_versions", [])
        if (version.get("proof") or {}).get("type") == "url_verified"
        and version.get("url") and version.get("published_at")
    ]
    if times:
        verified = min(times, key=lambda version: version["published_at"])
        return {"value": verified["published_at"], "proof": {
            "kind": "url_verified", "ref": verified["url"], "source": ref,
        }}
    return {"value": None, "proof": None}


def source_prices(reveal, stock, result):
    # Research-mainline prices use a different entry (opening print). The old
    # reveal table's previous-close prices cannot substantiate that opening.
    if not reveal or str(result.get("return_basis", "")).startswith("monday_open"):
        return None
    row = reveal.get(stock)
    if not row:
        return None
    price_window = row.get("price_window")
    if not isinstance(price_window, dict):
        dates = ISO_DATE.findall(row.get("window", ""))
        price_window = dict(zip(("start", "end"), dates)) if len(dates) == 2 else {}
    dates = observation_window(price_window)
    sources = row.get("source_trace")
    if not all(dates.values()) or not sources:
        return None
    if any(type(row.get(field)) not in (int, float) for field in ("close_start", "close_end")):
        return None
    return {
        "base": {"value": row["close_start"], "date": dates["start"], "source": sources[0]["dataset"]},
        "end": {"value": row["close_end"], "date": dates["end"], "source": sources[0]["dataset"]},
        "benchmark_base": None,
        "benchmark_end": None,
    }


def score_version(strategy, episode, conflicts, call_id):
    matches = [row["version"] for row in strategy["versions"]
               if episode in row.get("counted_episodes", ())]
    if len(matches) == 1:
        return matches[0]
    conflicts.append({
        "kind": "step1_version_unresolved", "strategy_id": strategy["strategy_id"],
        "ep": episode, "call_id": call_id, "candidates": matches,
    })
    return None


def benchmark_kind(label):
    if not isinstance(label, str):
        return None
    if any(token in label for token in ("報酬指數", "total_return_index", "type=IND")):
        return "total_return_index"
    if any(token in label for token in ("FMTQIK", "價指數", "price_return")):
        return "price_index"
    return None


def source_conflicts(conflicts, context, published, forecast, contract, verdict, reveal_benchmark):
    if forecast and observation_window(forecast["window"]) != observation_window(published["window"]):
        conflicts.append({"kind": "forecast_window_mismatch", **context,
                          "issued": forecast["window"], "published": published["window"]})
    profile = (contract or {}).get("contract_profile")
    adjudicated = verdict.get("post_result_ruling")
    baseline_profile = verdict.get("issuance_profile") if adjudicated else verdict.get("profile")
    if profile and baseline_profile and profile != baseline_profile:
        conflicts.append({"kind": "forecast_reveal_profile_mismatch", **context,
                          "issued_profile": profile, "reveal_profile": baseline_profile})
    if adjudicated or verdict.get("baseline_verdict", verdict.get("verdict")) != verdict.get("verdict"):
        conflicts.append({"kind": "post_result_ruling", **context, "ruling": adjudicated,
                          "baseline": verdict.get("baseline_verdict"), "effective": verdict.get("verdict")})
    issued_benchmark = (forecast or {}).get("benchmark") or published.get("benchmark")
    if benchmark_kind(issued_benchmark) and benchmark_kind(reveal_benchmark) and (
        benchmark_kind(issued_benchmark) != benchmark_kind(reveal_benchmark)
    ):
        conflicts.append({"kind": "forecast_reveal_benchmark_mismatch", **context,
                          "issued_benchmark": issued_benchmark, "reveal_benchmark": reveal_benchmark})
    traces = verdict.get("trace", [])
    if any("裁定" in line and "作廢" in line for line in traces):
        conflicts.append({"kind": "reveal_rule_changed_after_issuance", **context,
                          "issued_profile": profile})
    if profile and any("ISSUANCE_PROFILE_MISMATCH" in line for line in traces):
        item = {"kind": "reveal_documents_issuance_mismatch", **context}
        conflicts.append(item)
    if verdict.get("return_basis") and forecast:
        policy = forecast.get("profile_snapshots", {}).get(profile, {})
        metric = (policy.get("threshold") or policy.get("stage_b_threshold") or {}).get("metric")
        if metric and verdict.get("metric_values") and metric not in verdict["metric_values"]:
            conflicts.append({"kind": "forecast_reveal_metric_mismatch", **context,
                              "issued_metric": metric, "reveal_basis": verdict["return_basis"]})


def import_episode(entry, reader, manifest, strategies, program, conflicts, gaps):
    ep = episode_number(entry["ep"])
    call_source = reader.read(entry["published"])
    verdict_source = reader.read(entry["verdict"])
    sources = {"published": call_source.ref, "verdict": verdict_source.ref}
    calls, verdicts = call_source.json(), verdict_source.json()
    population = PurePosixPath(f"ep{ep}/published-calls.json")
    parent = PurePosixPath(verdicts["parent_population"])
    if episode_number(calls["episode"]) != ep or parent not in {population, PurePosixPath("podcast") / population}:
        raise BrainError("verdict parent_population does not identify the pinned published-calls")
    forecast = contracts = reveal = None
    benchmark = verdicts.get("benchmark") or {}
    reveal_benchmark = benchmark.get("primary", {}).get("name") if isinstance(benchmark, dict) else benchmark
    if "forecast" in entry:
        evidence = reader.read(entry["forecast"])
        forecast = evidence.json()
        sources["forecast"] = evidence.ref
        if episode_number(forecast["episode"]) != ep:
            raise BrainError("forecast contract is for a different episode")
        contracts = by_key(forecast["contracts"], "call_id", "forecast contracts")
    if "reveal" in entry:
        evidence = reader.read(entry["reveal"])
        reveal_doc = evidence.json()
        reveal = by_key(reveal_doc["rows"], "id", "reveal scan")
        reveal_benchmark = reveal_benchmark or reveal_doc.get("meta", {}).get("_benchmark_source")
        sources["reveal"] = evidence.ref
    if forecast is None:
        gaps.append({"kind": "forecast_contract_missing", "ep": ep})
    published_time = publication(calls, call_source.ref)
    publication_proofs = [
        {key: row[key] for key in ("version", "url", "published_at", "proof") if key in row}
        for row in calls.get("published_versions", [])
    ]
    publication_flags = sorted({
        row["proof"]["type"] for row in publication_proofs
        if isinstance(row.get("proof"), dict) and isinstance(row["proof"].get("type"), str)
    } | ({"finalization_gap"} if calls.get("finalization_gap") is not None else set()))
    recorded = calls.get("published_at")
    if recorded and published_time["proof"] is None:
        gaps.append({"kind": "published_time_unverified", "ep": ep, "recorded": recorded})
    call_map = by_key(calls["calls"], "call_id", "published calls")
    result_map = by_key(verdicts["results"], "call_id", "verdict results")
    settlements = []
    for call_id, call in call_map.items():
        quadrant = call.get("quadrant")
        if quadrant not in (1, 2, 3, 4) or call.get("scored") is False:
            if call_id in result_map:
                gaps.append({"kind": "non_scored_result_excluded", "ep": ep, "call_id": call_id})
            continue
        result = result_map.get(call_id)
        if result is None:
            gaps.append({"kind": "scored_call_without_result", "ep": ep, "call_id": call_id})
            continue
        stock = str(call["code"])
        if result["quadrant"] != quadrant or (result.get("code") is not None and str(result["code"]) != stock):
            raise BrainError("settlement result contradicts published call identity")
        profile = result.get("issuance_profile") or result.get("profile") or ""
        strategy_id = manifest["strategy_by_quadrant"][str(quadrant)]
        for prefix, alternative in manifest.get("strategy_by_profile_prefix", {}).items():
            if profile.startswith(prefix):
                strategy_id = alternative
                break
        strategy = strategies[strategy_id]
        version = score_version(strategy, ep, conflicts, call_id)
        contract = contracts.get(call_id) if contracts is not None else None
        context = {"ep": ep, "call_id": call_id, "strategy_id": strategy_id, "sources": sources}
        source_conflicts(conflicts, context, calls, forecast, contract, result, reveal_benchmark)
        if contracts is not None and contract is None:
            gaps.append({"kind": "forecast_call_missing", **context})
        if version:
            matched = next(row for row in strategy["versions"] if row["version"] == version)
            if contract:
                issued_profile = contract["contract_profile"]
                matched.setdefault("issuance_rules", {})[call_id] = {
                    "source": sources["forecast"], "window": forecast["window"],
                    "benchmark": forecast.get("benchmark"),
                    "contract": contract,
                    "contract_source": "podcast_forecast_contract",
                    "profile_snapshot": forecast.get("profile_snapshots", {}).get(issued_profile),
                }
            if matched.get("step1_exclusions"):
                conflicts.append({"kind": "step1_prospective_exclusion", **context,
                                  "reasons": matched["step1_exclusions"]})
        baseline = result.get("baseline_verdict", result.get("verdict"))
        raw_verdict = VERDICTS.get(baseline)
        if raw_verdict is None:
            gaps.append({"kind": "unrecognized_source_verdict", **context})
        window = observation_window(calls["window"])
        prices = source_prices(reveal, stock, result)
        settlements.append({
            "schema": "brain-settlement/v1",
            "settlement_id": f"EP{ep}-{call_id}",
            "strategy_id": strategy_id, "strategy_version": version,
            "ep": f"EP{ep}", "call_id": call_id, "stock_code": stock, "direction": strategy["direction"],
            "published_at": published_time, "window": window, "prices": prices,
            "excess_pp": result.get("excess_pp"), "verdict": raw_verdict or "unknown",
            "big": baseline == "大中", "origin": "imported", "population": "official",
            "rule_ref": version_key(strategy_id, version) if version else None,
            "inputs_sha256": fingerprint({"sources": sources, "step1": strategy["source_sha256"], "call_id": call_id}),
            "program": program, "supersedes": None,
            "source_evidence": {
                **sources, "quadrant": quadrant, "issuance_profile": (contract or {}).get("contract_profile"),
                "reported_baseline_profile": result.get("issuance_profile") or result.get("profile"),
                "reported_effective_profile": result.get("profile"),
                "reported_baseline_verdict": baseline, "reported_effective_verdict": result.get("verdict"),
                "baseline_fallback": "baseline_verdict" not in result, "post_result_ruling": result.get("post_result_ruling"),
                "publication_flags": publication_flags,
                "publication_evidence": {
                    "published_versions": publication_proofs,
                    "published_urls": calls.get("published_urls", []),
                    "finalization_gap": calls.get("finalization_gap"),
                },
            },
        })
    gaps.extend({"kind": "verdict_without_published_call", "ep": ep, "call_id": call_id}
                for call_id in sorted(result_map.keys() - call_map.keys()))
    return settlements


def import_shadow(spec, official, reader, strategy, program, conflicts, gaps):
    report = reader.read(spec["report"])
    cohorts = report.json()["prospective"]["cohorts"]
    selected = by_key([cohort for cohort in cohorts if cohort["kind"] == "WEEKLY"
                       and cohort["status"] == "SETTLED"], "episode", "shadow cohorts")
    official_by_call = by_key(official, "call_id", "official calls")
    shadow_rows = []
    for ref in spec["issuances"]:
        source = reader.read(ref)
        issuance = source.json()
        ep = episode_number(issuance["episode"])
        cohort = selected.pop(issuance["episode"], None)
        if (cohort is None or issuance["kind"] != "WEEKLY" or issuance["status"] != "FROZEN"
                or issuance["frozen_at"] != cohort["frozen_at"]):
            raise BrainError("shadow issuance does not match a settled weekly cohort")
        projection = issuance["projection"]
        window = observation_window(cohort["window"])
        if observation_window(projection["window"]) != window:
            raise BrainError("shadow issuance and report windows differ")
        cohort_rows = []
        for call in by_key(projection["calls"], "call_id", "shadow projection").values():
            if call["quadrant"] not in (3, 4):
                continue
            call_id = call["call_id"]
            decisions = call["decisions"]
            if decisions["B"] != decisions["C"]:
                conflicts.append({"kind": "shadow_arms_disagree", "ep": ep, "call_id": call_id,
                                  "decisions": decisions, "source": source.ref})
                continue
            if decisions["B"] != "RETAIN":
                continue
            original = official_by_call.get(call_id)
            if (not original or original["ep"] != f"EP{ep}" or original["stock_code"] != str(call["code"])
                    or original["window"] != window):
                gaps.append({"kind": "shadow_call_without_matching_official_result", "ep": ep, "call_id": call_id})
                continue
            shadow_id = f"{call_id}-shadow"
            version = score_version(strategy, ep, conflicts, shadow_id)
            sources = {"issuance": source.ref, "report": report.ref,
                       "official_verdict": original["source_evidence"]["verdict"]}
            cohort_rows.append({
                **original,
                "settlement_id": f"EP{ep}-{shadow_id}", "call_id": shadow_id,
                "strategy_id": strategy["strategy_id"], "strategy_version": version,
                "direction": strategy["direction"], "rule_ref": version_key(strategy["strategy_id"], version) if version else None,
                "population": "shadow", "published_at": {"value": None, "proof": None},
                "inputs_sha256": fingerprint({"sources": sources, "official": original["inputs_sha256"], "call_id": shadow_id}),
                "program": program, "source_evidence": {**sources, "source_call_id": call_id, "arms": ["B", "C"]},
            })
        actual = counts(cohort_rows)
        for arm in ("B", "C"):
            groups = [row for row in cohort["settlement"][arm] if row["key"].startswith(("Q3/", "Q4/"))]
            fields = ("retained_n", "retained_hit", "retained_miss", "retained_tie")
            expected = {key: sum(row[field] for row in groups) for key, field in zip(COUNT_FIELDS, fields)}
            if actual != expected:
                conflicts.append({"kind": "shadow_report_counts_differ", "ep": ep, "arm": arm,
                                  "official_join": actual, "report": expected, "source": report.ref})
        shadow_rows.extend(cohort_rows)
    if selected:
        raise BrainError("missing frozen issuance for a settled shadow cohort")
    return shadow_rows


def candidate_differences(official, pools, reader):
    official_index = {}
    for row in official:
        key = (episode_number(row["ep"]), row["stock_code"], row["source_evidence"]["quadrant"])
        if key in official_index:
            raise BrainError("ambiguous stock/episode/quadrant in official account")
        official_index[key] = row
    pool_index = {}
    for ref in pools:
        source = reader.read(ref)
        for row in csv.DictReader(source.raw.decode("utf-8-sig").splitlines()):
            if row["published"].lower() != "true":
                continue
            key = (episode_number(row["signal_ep"]), row["stock_id"], int(row["quadrant"]))
            if key in pool_index:
                raise BrainError("ambiguous published stock/episode/quadrant in candidate pools")
            pool_index[key] = (row, source.ref)

    differences = []
    for key, row in sorted(official_index.items()):
        matched = pool_index.get(key)
        target = {"ep": key[0], "stock_code": key[1], "quadrant": key[2], "settlement_id": row["settlement_id"]}
        if not matched:
            differences.append({"kind": "official_slot_missing_from_candidate_pool", **target,
                                "source": row["source_evidence"]["published"]})
            continue
        candidate, ref = matched
        verdict = candidate["verdict_official_rule"]
        if VERDICTS.get(verdict) != row["verdict"]:
            differences.append({
                "kind": "candidate_pool_verdict_differs", **target,
                "official": row["source_evidence"]["reported_baseline_verdict"], "candidate": verdict,
                "candidate_excess_pp": candidate.get("next_excess_pp"), "official_excess_pp": row["excess_pp"],
                "official_profile": row["source_evidence"]["reported_baseline_profile"],
                "candidate_source": ref, "official_source": row["source_evidence"]["verdict"],
                "reason": "候選池規則欄與當時開獎檔的基準判定不同，保留開獎檔原判定；成因未由來源直接證實",
            })
    for ep, stock, quadrant in sorted(pool_index.keys() - official_index.keys()):
        differences.append({"kind": "candidate_slot_missing_from_official_ledger",
                            "ep": ep, "stock_code": stock, "quadrant": quadrant,
                            "source": pool_index[(ep, stock, quadrant)][1]})
    return differences


def build_import(step1, manifest_path, podcast_repo, program):
    directory = Path(step1).resolve()
    jsonl_source = step1_file(directory, "strategies.jsonl")
    markdown = step1_file(directory, "strategies.md")
    method = step1_file(directory, "method.md")
    known_gaps = step1_file(directory, "KNOWN-GAPS.md")
    manifest_raw = Path(manifest_path).read_bytes()
    manifest = parse_json(manifest_raw)
    if manifest["schema"] != "brain-step1-sources/v1" or not manifest["episodes"]:
        raise BrainError("invalid or empty Step1 sources manifest")
    reader = PodcastGit(podcast_repo)
    strategies = strategy_rows(jsonl_source)
    conflicts = compare_markdown(strategies, markdown)
    contract_checks, rule_conflicts, gaps = compare_step1_contracts(
        strategies, {"strategies.md": markdown, "method.md": method}, manifest.get("step1_rule_checks", []),
    )
    conflicts.extend(rule_conflicts)
    episodes = set()
    official = []
    for entry in sorted(manifest["episodes"], key=lambda row: episode_number(row["ep"])):
        episode = episode_number(entry["ep"])
        if episode is None or episode in episodes:
            raise BrainError("invalid or duplicate Step1 source episode")
        episodes.add(episode)
        official.extend(import_episode(entry, reader, manifest, strategies, program, conflicts, gaps))

    shadow = []
    shadow_spec = manifest.get("shadow")
    if shadow_spec:
        strategy = strategies[shadow_spec["strategy_id"]]
        strategy["population"] = "shadow"
        shadow = import_shadow(shadow_spec, official, reader, strategy, program, conflicts, gaps)
    differences = candidate_differences(official, manifest["candidate_pools"], reader) if manifest.get("candidate_pools") else []
    return list(strategies.values()), official + shadow, {
        "sources": {
            "strategies": jsonl_source.ref, "markdown": markdown.ref,
            "method": method.ref, "known_gaps": known_gaps.ref,
            "manifest_sha256": sha256(manifest_raw),
        },
        "conflicts": conflicts,
        "source_gaps": gaps,
        "step1_contract_checks": contract_checks,
        "candidate_differences": differences,
        "candidate_difference_counts": dict(Counter(row["kind"] for row in differences)),
    }
