#!/usr/bin/env python3
"""Project a new RS-53 evidence generation and its optional JC-98 intake."""

from collections import Counter
from datetime import date, datetime, timedelta, timezone
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[5]
sys.path.insert(0, str(ROOT / "research" / "improvement" / "portable"))
from frames import period_end  # noqa: E402

PREVIOUS = HERE.parent
BASE = PREVIOUS.with_name("rs53")
BASE_COMMIT = "d22f212"
FINANCIAL = {"2882", "2883"}
GROUP_REFS = {
    "factors": "factorsRef",
    "valuation": "valuationInputsRef",
    "catalyst": "catalystRef",
    "headlineTemplate": "headlineTemplateRef",
}


def need(condition, message):
    if not condition:
        raise ValueError(message)


def load(path):
    return json.loads(path.read_bytes())


def encoded(obj):
    return (json.dumps(obj, ensure_ascii=False, sort_keys=True, indent=2) + "\n").encode()


def dump(path, obj):
    path.write_bytes(encoded(obj))


def sha(data):
    return hashlib.sha256(data).hexdigest()


def ref(path):
    return {"path": path.relative_to(ROOT).as_posix(), "sha256": sha(path.read_bytes())}


def key(row):
    code = row["candidateCode"] if "candidateCode" in row else row["code"]
    return row["directionId"], code, row["field"]


def index(rows):
    by_key = {key(row): row for row in rows}
    need(len(by_key) == len(rows), "duplicate evidence key")
    return by_key


def base_file(name):
    path = BASE / name
    pinned = subprocess.check_output(
        ["git", "show", f"{BASE_COMMIT}:{path.relative_to(ROOT).as_posix()}"], cwd=ROOT
    )
    need(pinned == path.read_bytes(), f"RS-53 baseline drift: {name}")
    return load(path)


def stamp(value):
    result = datetime.fromisoformat(value)
    need(result.utcoffset() is not None, "source time lacks a time zone")
    return result


def check_original(capture, original_sha):
    relative = Path(capture["path"])
    path = (ROOT / relative).resolve()
    need(any(path.is_relative_to(parent / "originals") for parent in (PREVIOUS, HERE)),
         f"not a frozen RS-54 original: {relative}")
    data = path.read_bytes()
    original = gzip.decompress(data) if path.suffix == ".gz" else data
    need(sha(data) == capture["sha256"] and sha(original) == original_sha,
         f"source bytes changed: {relative}")


def check_mops_archive():
    collection = load(HERE / "collection.json")
    calendar = collection["calendarReadbacks"]
    decks = [row for row in collection["otherReadbacks"] if row["kind"] == "pdf" and row["usable"]]
    need(len(calendar) == 152 and len(decks) == 34, "incomplete MOPS archive index")
    for row in calendar:
        check_original(row["captureRef"], row["renderedHtmlSha256"])
    for row in decks:
        check_original(row["captureRef"], row["attempts"][-1]["responseSha256"])


def source_for(registry, binding):
    row = registry[binding["id"]]
    check_original(row["rawRef"], row["originalSha256"])
    first = stamp(row["firstObservedAt"])
    fetched = stamp(row["fetchedAt"])
    published = stamp(row["publishedAt"]) if row["publishedAt"] else None
    need((published is None or published <= first) and first <= fetched, "source chronology")
    return dict(row, locator=binding["locator"], dataPeriod=binding["dataPeriod"],
                availableAt=(published or first).isoformat())


def end_of_day(day):
    taipei = timezone(timedelta(hours=8))
    return datetime.fromisoformat(day).replace(hour=23, minute=59, second=59, tzinfo=taipei)


def research_documents():
    base_found = index(base_file("field-evidence.json")["entries"])
    base_gaps = index(base_file("missing-evidence.json")["entries"])
    slices = base_file("research-slices.json")
    rubric = load(ROOT / slices["rubricRef"]["path"])
    need(ref(ROOT / slices["rubricRef"]["path"]) == slices["rubricRef"], "rubric drift")
    source_rows = load(HERE / "sources.json")["sources"]
    registry = {source["id"]: source for source in source_rows}
    need(len(registry) == len(source_rows), "duplicate source")
    decisions = load(HERE / "decisions.json")
    observations = index(decisions["evidence"])
    gap_updates = index(decisions["retainedGaps"])
    groups = index(decisions["groupEvidence"])
    need(not (base_found.keys() & base_gaps.keys()), "overlapping RS-53 partition")
    need((observations.keys() | gap_updates.keys()) <= base_gaps.keys(), "unknown RS-53 gap")
    need(not (observations.keys() & gap_updates.keys()), "retained gap also promoted")
    as_of = stamp(decisions["asOf"])

    found = dict(base_found)
    gaps = {k: dict(v, **gap_updates[k]) if k in gap_updates else v for k, v in base_gaps.items()}
    review = []
    for k, entry in observations.items():
        need(k[1] not in FINANCIAL and entry["value"] is not None, "invalid non-financial evidence")
        sources = [source_for(registry, b) for b in entry["sources"]]
        need(bool(sources), "missing publisher originals")
        available = max(stamp(s["availableAt"]) for s in sources)
        fetched = max(stamp(s["fetchedAt"]) for s in sources)
        need(fetched <= as_of, "evidence captured after the freeze")
        bounds = entry["validityBounds"]
        from_at = max(available, fetched).isoformat() if bounds else None
        until = min([rubric["effectiveTo"], *[bound["through"] for bound in bounds]]) if bounds else None
        if until:
            date.fromisoformat(until)
            need(stamp(from_at) <= end_of_day(until), "empty source validity")
        v = dict(entry, sources=sources, availableAt=available.isoformat(), validFrom=from_at,
                 validUntil=until, status="pending-independent-review")
        found[k] = v
        del gaps[k]
        review.append({name: v[name] for name in ("directionId", "candidateCode", "field", "value", "reason",
                       "sources", "availableAt", "validFrom", "validUntil", "validityBounds", "nextEvidence", "status")})

    need(set(found) | set(gaps) == set(base_found) | set(base_gaps), "incomplete research partition")
    for row in slices["rows"]:
        ident = row["directionId"], row["candidateCode"]
        row["fieldPointers"] += [k[2] for k in observations if k[:2] == ident]
        row["missingFields"] = [f for f in row["missingFields"] if (*ident, f) in gaps]
        need(not row["usableForRotation"] and row["availableAt"] is None, "unapproved research became usable")
        if any(k[:2] == ident for k in observations):
            row["producedAt"] = decisions["asOf"]
        for k in groups:
            if k[:2] == ident:
                source = found[(*ident, "/" + k[2])]
                judgment = source["value"]["judgment"]
                need(source["validUntil"] == judgment["validUntil"], "group validity mismatch")
                row[k[2]] = judgment
    return {
        "field-evidence.json": {"entries": list(found.values())},
        "missing-evidence.json": {"entries": list(gaps.values())},
        "research-slices.json": slices,
        "independent-review.json": {"status": "pending", "acquirer": "RS-54 Codex CLI", "rows": review},
    }, decisions


def install_intake(docs, decisions, commit):
    for filename, obj in docs.items():
        path = HERE / filename
        pinned = subprocess.check_output(
            ["git", "show", f"{commit}:{path.relative_to(ROOT).as_posix()}"], cwd=ROOT
        )
        need(pinned == path.read_bytes() == encoded(obj), f"research commit differs: {filename}")
    intake = HERE / "intake-final"
    intake.mkdir(exist_ok=True)
    manifest = base_file("intake/manifest.json")
    package = {name: base_file(f"intake/{name}") for name in manifest["files"]}
    pool = package["candidate-library.json"]
    pool["poolVersion"] = "RS-54-v2-final-R1-research-pending"
    slices = docs["research-slices.json"]["rows"]
    positions = {(r["directionId"], r["candidateCode"]): i for i, r in enumerate(slices)}
    details = index(docs["field-evidence.json"]["entries"])
    gaps = index(docs["missing-evidence.json"]["entries"])
    groups = index(decisions["groupEvidence"])
    evidence_table = package["field-evidence.json"]
    missing_table = package["missing-evidence.json"]
    group_gaps = index(missing_table["rows"])
    need(groups.keys() <= group_gaps.keys(), "unexpected JC-98 evidence key")
    slice_ref = ref(HERE / "research-slices.json")
    gap_ref = ref(HERE / "missing-evidence.json")
    pending = package["pending-fields.json"]["rows"]
    source_index = {}
    for i, direction in enumerate(pool["directions"]):
        d = direction["directionId"]
        for j, candidate in enumerate(direction["candidates"]):
            code = candidate["code"]
            pos = positions[d, code]
            row = slices[pos]
            research = candidate["research"]
            candidate["researchSliceRef"] = slice_ref
            candidate["dependencyRefs"] = [gap_ref]
            research["missingFields"] = row["missingFields"]
            for field, slot in GROUP_REFS.items():
                k = d, code, field
                group_key = d, code, "/" + field
                if k not in groups:
                    if code in FINANCIAL:
                        group_gaps[k]["detail"] = "金融股待 11/30 後回查 Q3 申報及補正。"
                    elif group_key in gaps and field != "factors":
                        group_gaps[k]["detail"] = gaps[group_key]["reason"]
                    continue
                detail = details[group_key]
                ids = [s["id"] for s in detail["sources"]]
                primary = detail["sources"][ids.index(groups[k]["primarySource"])]
                need(primary["rawRef"]["sha256"] == primary["originalSha256"], "JC-98 needs direct original bytes")
                valid_until = detail["validUntil"]
                need(valid_until and stamp(detail["validFrom"]) <= stamp(decisions["asOf"]) <= end_of_day(valid_until),
                     "JC-98 group is not current at freeze")
                pointer = f"/rows/{pos}"
                locator = dict(repo="qw2811569/jcv-self-media", commit=commit,
                               artifactRef=slice_ref, jsonPointer=pointer)
                research.update(locator=locator, producedAt=row["producedAt"], researchVersionSha=slice_ref["sha256"])
                research[slot] = slice_ref
                pos_evidence = len(research["fieldEvidence"])
                entry = dict(fieldKey=field, jsonPointer="/" + field, valueRef=slice_ref, rawRef=primary["rawRef"],
                             locator=dict(locator, jsonPointer=pointer + "/" + field), dataPeriod=primary["dataPeriod"],
                             observedAt=primary["firstObservedAt"], publishedAt=primary["publishedAt"] or primary["publishedDate"],
                             firstObservedAt=primary["firstObservedAt"], fetchedAt=primary["fetchedAt"],
                             sourceAvailableAt=primary["availableAt"], validFrom=detail["validFrom"],
                             validUntil=valid_until, invalidatedAt=None, reviewRef=None, directionId=d, candidateCode=code)
                research["fieldEvidence"].append(entry)
                pending.append(dict(file="candidate-library.json",
                                    jsonPointer=f"/directions/{i}/candidates/{j}/research/fieldEvidence/{pos_evidence}/reviewRef",
                                    reason="待非取證者回發行者原件覆核。", owner="研究", expectedBy="完成 RS-40 逐欄核實後"))
                source_index[primary["rawRef"]["path"]] = dict(primary["rawRef"], url=primary["url"])
                evidence_table["rows"].append(dict(directionId=d, code=code, field=field, value=row[field],
                                                   sourceUrl=primary["url"], sourceSha256=primary["originalSha256"],
                                                   fetchedAt=primary["fetchedAt"], validFrom=detail["validFrom"],
                                                   validUntil=valid_until))
                del group_gaps[k]

    if source_index:
        evidence_table["sources"] = list(source_index.values())
    missing_table["rows"] = list(group_gaps.values())
    need(len(index(evidence_table["rows"])) + len(group_gaps) == 160, "JC-98 denominator changed")
    pool_sha = sha(encoded(pool))
    policy = package["rotation-policy.json"]
    policy["poolRef"]["sha256"] = pool_sha
    policy_sha = sha(encoded(policy))
    state = package["rotation-state.json"]
    state["policySha"], state["poolSha"] = policy_sha, pool_sha
    state["canonicalInputRef"]["sha256"] = pool_sha
    for entry in state["inputRefs"]:
        if entry["path"] in ("rotation-policy.json", "candidate-library.json"):
            entry["sha256"] = {"rotation-policy.json": policy_sha, "candidate-library.json": pool_sha}[entry["path"]]
    for name, obj in package.items():
        dump(intake / name, obj)
    manifest.update(researchCommit=commit, asOf=decisions["asOf"],
                    files={name: ref(intake / name)["sha256"] for name in package})
    dump(intake / "manifest.json", manifest)
    print(f"JC-98: {len(evidence_table['rows'])}/160 sourced; {len(group_gaps)} missing; {len(pending)} declared nulls")


def frames_for(docs):
    items = []
    for row in docs["independent-review.json"]["rows"]:
        _, code, field = key(row)
        suffix = {"轉": "turn", "缺": "shortage", "漲": "price", "catalyst": "catalyst"}[field.rsplit("/", 1)[-1]]
        claim = f"RS54-{code}-{suffix}"
        sources = [
            dict(origin_id=s["id"], source_tier=s["sourceTier"], locator=s["url"],
                 sha256=s["rawRef"]["sha256"], path=s["rawRef"]["path"],
                 published_at=s["publishedDate"], upstream_origin=None, access_status="read") for s in row["sources"]
        ]
        value = row["value"]
        period = value.get("projectedStartMonth") or value.get("projectedStartQuarter") or row["sources"][0]["dataPeriod"]
        period = {"RS54-3711-turn": "2026-08-27", "RS54-6446-turn": "2026-11"}.get(claim, period)
        observation = period_end(period)
        need(observation is not None, f"invalid claim period: {claim}")
        level = value["level"] if "level" in value else int(value["judgment"]["event"])
        items.append(dict(frame="F1", id=claim, claim_id=claim, statement=row["reason"], entity=code, metric=field,
                          unit="rubric level" if field.startswith("/factors/") else "event flag",
                          denominator="issuer and published scope", period=period,
                          methodology="依 RS-32／33 候選 rubric；期別為主張所屬資料期，催化為原件支持的計畫期間。",
                          as_of=observation.isoformat(), value=str(level), missing=[], status="unverified", sources=sources))
    for i, row in enumerate(docs["missing-evidence.json"]["entries"], 1):
        items.append(dict(frame="F5", id=f"RS54-G-{i}", requirement_id=f"RS54-REQ-{i}",
                          affected_claims=[], status="open", resolved_by=None,
                          reason=row["reason"], trigger=row["nextEvidence"], value=None, scope="non-claim"))
    return dict(schema="rs.frame-batch/v1", batch_id="RS-54-v2", external_ids=[], items=items)


if __name__ == "__main__":
    check_mops_archive()
    docs, decisions = research_documents()
    if len(sys.argv) == 1:
        for name, document in docs.items():
            dump(HERE / name, document)
        dump(HERE / "frame-batch.json", frames_for(docs))
        counts = Counter(entry["field"] for entry in docs["independent-review.json"]["rows"])
        print(f"RS-54 details: {dict(counts)}; missing={len(docs['missing-evidence.json']['entries'])}; usable=0/40")
    elif len(sys.argv) == 3 and sys.argv[1] == "--intake":
        install_intake(docs, decisions, sys.argv[2])
    else:
        sys.exit("usage: build.py [--intake RESEARCH_COMMIT]")
