"""Read-only imports into the private strategy-brain claim ledger."""

import argparse
from contextlib import suppress
from datetime import date, datetime, time, timedelta, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit


SCHEMA = "brain-claim/v1"
MAP_FACTORS = ("漲", "缺", "財", "轉")
TAIPEI = timezone(timedelta(hours=8))
EXTERNAL_PROOF = {"remote_observation", "platform_observation", "buffer_sent"}
PUBLICATION_MARKERS = (
    "_posting_confirmed", "finalization_gap", "source", "publication_evidence",
    "excluded_from_formal_model_alpha", "waived_gates",
)
COMMIT = re.compile(r"(?:[0-9a-f]{40}|[0-9a-f]{64})")
CLAIM_ID = re.compile(r"(?:podcast|map|ig)-[0-9a-f]{12}-[1-9][0-9]*")


class ClaimError(Exception):
    pass


def require(condition, message):
    if not condition:
        raise ClaimError(message)


def sha256(raw):
    return hashlib.sha256(raw).hexdigest()


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                      allow_nan=False).encode("utf-8")


def json_object(raw):
    try:
        value = json.loads(raw)
    except (UnicodeError, ValueError):
        raise ClaimError("Invalid JSON source or ledger row") from None
    require(isinstance(value, dict), "Expected a JSON object")
    return value


def git(repo, *args, check=True):
    env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    env["GIT_NO_REPLACE_OBJECTS"] = "1"
    env["GIT_OPTIONAL_LOCKS"] = "0"
    result = subprocess.run(
        ["git", "-C", str(repo), *args], capture_output=True, env=env, check=False
    )
    if check:
        require(result.returncode == 0, "Could not read the pinned Git object")
    return result


def git_blob(repo, commit, path):
    require(COMMIT.fullmatch(commit), "Use a full commit SHA")
    require(git(repo, "cat-file", "-t", commit).stdout.strip() == b"commit",
            "The SHA must identify a commit")
    object_name = f"{commit}:{path}"
    require(git(repo, "cat-file", "-t", object_name).stdout.strip() == b"blob",
            "The source path must identify a Git blob")
    return git(repo, "show", object_name).stdout


def private_dir(path, create=False):
    root = path.resolve()
    ancestors = (root, *root.parents)
    require(not any((parent / ".git").exists() or (parent / ".git").is_symlink()
                    for parent in ancestors), "Data directory is in a Git working tree")
    existing = next(parent for parent in ancestors if parent.exists())
    require(existing.is_dir(), "Data directory must be a directory")
    probe = git(existing, "rev-parse", "--is-inside-work-tree", "--is-inside-git-dir",
                "--is-bare-repository", check=False)
    require(b"true" not in probe.stdout.splitlines(), "Data directory is inside Git")
    if create:
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
    return root


def regular_file(path):
    require(not path.is_symlink() and (not path.exists() or path.is_file()),
            "Unexpected file in the claim data directory")
    return path


def private_child(root, name):
    path = root / name
    require(not path.is_symlink() and (not path.exists() or path.is_dir()),
            "Unexpected directory in the claim data directory")
    path.mkdir(mode=0o700, exist_ok=True)
    return path


def write_atomic(path, raw):
    fd, temp = tempfile.mkstemp(prefix=".claims-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(raw)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
    finally:
        with suppress(FileNotFoundError):
            os.unlink(temp)


def timestamp(value):
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


def window_start(value):
    parsed = timestamp(value)
    if parsed is not None:
        return parsed
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return None
    try:
        return datetime.combine(date.fromisoformat(value), time.min, TAIPEI)
    except ValueError:
        return None


def is_https(value):
    if not isinstance(value, str):
        return False
    try:
        parsed = urlsplit(value)
        return parsed.scheme == "https" and bool(parsed.hostname) and parsed.username is None
    except ValueError:
        return False


def time_proof(value=None, kind=None, ref=None):
    proof = {"kind": kind, "ref": ref} if kind else None
    return {"value": value, "proof": proof}


def evidence_time(item, kinds):
    if item is None:
        return time_proof()
    require(isinstance(item, dict), "Expected a time evidence object")
    value = item.get("value")
    kind = item.get("proof_kind")
    ref = item.get("proof_ref")
    require(isinstance(kind, str) and kind in kinds and isinstance(ref, str)
            and bool(ref.strip())
            and (timestamp(value) is not None or (value is None and kind == "source_report")),
            "Invalid time evidence")
    require(kind not in EXTERNAL_PROOF | {"rss"} or is_https(ref),
            "External and RSS time evidence require an HTTPS reference")
    if kind == "remote_observation":
        git_page = r"/(?:commit|commits|tree)/[0-9a-f]+(?:\.(?:patch|diff))?/?$"
        require(not re.search(git_page, urlsplit(ref).path, re.I),
                "A Git object page does not prove when the remote first saw it")
    return time_proof(value, kind, ref)


def external_time(proof):
    if (proof.get("proof") or {}).get("kind") in EXTERNAL_PROOF:
        return timestamp(proof["value"])
    return None


def load_evidence(path, source_sha):
    if path is None:
        return {}, time_proof()
    receipt = json_object(path.read_bytes())
    require(receipt.get("schema") == "brain-claim-evidence/v1"
            and receipt.get("source_sha256") == source_sha,
            "Evidence must match the exact source SHA-256")
    entries = receipt.get("entries", {})
    require(isinstance(entries, dict) and all(isinstance(e, dict) for e in entries.values()),
            "Evidence entries must be objects keyed by source claim")
    written = evidence_time(receipt.get("written_at"), {"remote_observation"})
    return entries, written


def claim_text(item, fields):
    text = item.get("text")
    if isinstance(text, str) and text.strip():
        return text.encode("utf-8")
    return encode({key: item[key] for key in fields if key in item})


def source_ref(repo, commit, path, raw):
    return {"repo": repo, "commit": commit, "path": path, "sha256": sha256(raw)}


def check_repo_origin(repo, expected):
    configured = git(repo, "remote", "get-url", "origin", check=False)
    if configured.returncode == 0:
        origin = configured.stdout.decode("utf-8").strip().rstrip("/")
        name = re.split(r"[/\\:]", origin)[-1].removesuffix(".git")
        require(name == expected, "Source repository origin does not match the import kind")


def strategy_refs(entry):
    refs = entry.get("strategy_refs", [])
    require(isinstance(refs, list), "Strategy references must be a list")
    for ref in refs:
        require(isinstance(ref, dict)
                and all(isinstance(ref.get(key), str) and ref[key].strip()
                        for key in ("strategy_id", "strategy_version", "source_ref")),
                "Each strategy reference needs an ID, version and original source reference")
    return refs


def make_claim(kind, source, ordinal, key, pointer, item, text, written, published,
               horizon, entry, imported):
    start = window_start(horizon.get("start")) if horizon else None
    observed = [proof for proof in (written, published) if external_time(proof) is not None]
    require(all(external_time(proof) <= timestamp(imported) for proof in observed),
            "An external observation cannot be later than the import")
    first = min(observed, key=external_time, default=time_proof())
    first_time = external_time(first)
    row = {
        "schema": SCHEMA,
        "claim_id": f"{kind}-{source['sha256'][:12]}-{ordinal}",
        "source_kind": kind,
        "source_ref": dict(source, pointer=pointer, key=key),
        "text_sha256": sha256(text),
        "stock_codes": [item["code"]] if isinstance(item.get("code"), str) else None,
        "direction": item.get("direction") if isinstance(item.get("direction"), str) else None,
        "horizon": horizon or None,
        "written_at": written,
        "published_at": published,
        "imported_at": time_proof(imported, "import_clock", "UTC clock on importing host"),
        "first_available_at": first,
        "time_grade": "A" if first_time and start and first_time < start else "B",
        "strategy_refs": strategy_refs(entry),
    }
    if "supersedes" in entry:
        previous = entry["supersedes"]
        require(isinstance(previous, str) and CLAIM_ID.fullmatch(previous),
                "Invalid superseded claim ID")
        row["supersedes"] = previous
    return row, text


def source_horizon(window):
    if not isinstance(window, dict):
        return None
    return {key: window[key] for key in ("start", "end") if window_start(window.get(key))}


def podcast_publication(document, code, unique_code):
    versions = document.get("published_versions", [])
    require(isinstance(versions, list), "Invalid Podcast publication versions")
    matches = [version for version in versions
               if isinstance(version, dict) and isinstance(version.get("calls"), list)
               and code in version["calls"]]
    # A later correction can change the wording of a call with the same stock code.
    # Use that version's proof or require a receipt for the exact pinned call.
    version = matches[-1] if matches else {}
    url = version.get("url")
    card = document.get("card_html_sha256") or document.get("card_sha256")
    version_card = version.get("card_html_sha256") or version.get("card_sha256")
    flags = [{field: document[field]} for field in PUBLICATION_MARKERS if field in document]
    for match in matches:
        proof = match.get("proof")
        if isinstance(proof, dict) and isinstance(proof.get("type"), str):
            flags.append({"proof.type": proof["type"]})
    number = version.get("version")
    metadata = {
        "publication_flags": flags,
        "published_version_count": len(versions),
        "matched_version": str(number) if type(number) in (int, str) else None,
    }
    linked = (unique_code and is_https(url) and isinstance(card, str)
              and re.fullmatch(r"[0-9a-f]{64}", card) and version_card == card)
    return (time_proof(None, "source_report", url) if linked else time_proof()), metadata


def import_podcast(args, imported):
    path = args.path
    require(re.fullmatch(r"podcast/ep[0-9]+/published-calls\.json", path),
            "Podcast imports require an episode published-calls.json path")
    check_repo_origin(args.repo, "jcv-podcast")
    raw = git_blob(args.repo, args.commit, path)
    document = json_object(raw)
    source = source_ref("jcv-podcast", args.commit, path, raw)
    entries, written = load_evidence(args.evidence, source["sha256"])
    calls = document.get("calls")
    require(isinstance(calls, list) and all(isinstance(call, dict) for call in calls),
            "Invalid Podcast calls")
    codes = [call.get("code") for call in calls]
    seen = set()
    claims = []
    for index, call in enumerate(calls):
        key = call.get("call_id")
        require(isinstance(key, str) and key and key not in seen, "Invalid or duplicate call ID")
        seen.add(key)
        entry = entries.get(key, {})
        published = evidence_time(entry.get("published_at"),
                                  {"platform_observation", "rss", "source_report"})
        reported, publication = podcast_publication(document, call.get("code"),
                                                    codes.count(call.get("code")) == 1)
        if published["proof"] is None:
            published = reported
        horizon = source_horizon(document.get("window"))
        text = claim_text(call, ("code", "name", "slot", "quadrant", "signal", "price_at_issue",
                                 "direction"))
        row, original = make_claim(
            "podcast", source, index + 1, key, f"/calls/{index}", call, text, written,
            published, horizon, entry, imported
        )
        row["source_ref"].update(publication)
        claims.append((row, original))
    require(entries.keys() <= seen, "Evidence references an unknown Podcast claim")
    require(claims, "Podcast source has no calls")
    return claims, source


def import_map(args, imported):
    path = PurePosixPath(args.path)
    require(not path.is_absolute() and ".." not in path.parts
            and path.parent.name == "judgment" and path.suffix == ".json",
            "Map imports require a Git judgment/<bundleId>.json path")
    check_repo_origin(args.repo, "jcv-courses")
    raw = git_blob(args.repo, args.commit, path.as_posix())
    bundle = json_object(raw)
    bundle_id = path.stem
    source = source_ref("jcv-courses", args.commit, path.as_posix(), raw)
    require(bundle.get("schema") == "imap.judgment/v2" and bundle.get("bundleId") == bundle_id,
            "Invalid map judgment bundle")
    approval_path = (path.parent.parent / "approvals" / path.name).as_posix()
    approval_raw = git_blob(args.repo, args.commit, approval_path)
    approval = json_object(approval_raw)
    require(approval.get("schema") == "imap.approval/v1" and approval.get("status") == "adopted"
            and approval.get("bundleId", bundle_id) == bundle_id
            and approval.get("bundleSha256") == source["sha256"],
            "Map approval does not adopt the exact judgment bundle")
    release_raw = args.release_receipt.read_bytes()
    release = json_object(release_raw)
    manifest_raw = args.release_manifest.read_bytes()
    manifest = json_object(manifest_raw)
    judgment = manifest.get("judgment")
    require(manifest.get("schema") == "imap.public-release/v1" and isinstance(judgment, dict)
            and judgment.get("bundleId") == bundle_id
            and judgment.get("sha256") == source["sha256"]
            and judgment.get("approvedAt") == approval.get("decidedAt")
            and isinstance(manifest.get("releaseId"), str) and manifest["releaseId"].strip(),
            "Map release manifest does not match the adopted judgment")
    copy_raw = args.approved_copy.read_bytes()
    copy = json_object(copy_raw)
    require(copy.get("schema") == "jcv.imap-map-approved-copy/v1"
            and copy.get("releaseId") == manifest["releaseId"]
            and copy.get("releaseJsonSha256") == sha256(manifest_raw),
            "Map approved-copy receipt does not match the release manifest")
    require(release.get("schema") == "brain-claim-map-release/v1"
            and release.get("releaseId") == manifest["releaseId"]
            and release.get("releaseJsonSha256") == sha256(manifest_raw)
            and release.get("approvedCopySha256") == sha256(copy_raw)
            and release.get("status") == "switched",
            "Map release receipt does not prove this approved bundle went live")
    published = evidence_time(release.get("published_at"),
                              {"release_receipt", "platform_observation"})
    require(published["proof"] is not None, "Map release receipt needs a publication time")
    source.update(approval_sha256=sha256(approval_raw), release_id=release["releaseId"],
                  release_manifest_sha256=sha256(manifest_raw),
                  approved_copy_sha256=sha256(copy_raw),
                  release_receipt_sha256=sha256(release_raw))
    entries, written = load_evidence(args.evidence, source["sha256"])
    directions = bundle.get("directions")
    require(isinstance(directions, list) and directions, "Map bundle has no directions")
    claims = []
    seen = set()
    for index, direction in enumerate(directions):
        require(isinstance(direction, dict) and isinstance(direction.get("factors"), dict),
                "Invalid map direction")
        direction_id = direction.get("id")
        require(type(direction_id) is int, "Map direction has no numeric ID")
        representative = direction.get("representative")
        item = {}
        if isinstance(representative, dict):
            item["code"] = representative.get("code")
        for factor_name in MAP_FACTORS:
            factor = direction["factors"].get(factor_name)
            if factor is None:
                continue
            require(isinstance(factor, dict), "Invalid map factor")
            key = f"{direction_id}/{factor_name}"
            require(key not in seen, "Duplicate map judgment")
            seen.add(key)
            text = claim_text(factor, ("level", "reason"))
            claims.append(make_claim(
                "map", source, len(claims) + 1, key, f"/directions/{index}/factors/{factor_name}",
                item, text, written, published, source_horizon(factor.get("window")),
                entries.get(key, {}), imported
            ))
    require(entries.keys() <= seen, "Evidence references an unknown map judgment")
    require(claims, "Map bundle has no factor judgments")
    return claims, source


def read_ledger(path):
    path = regular_file(path)
    raw = path.read_bytes() if path.exists() else b""
    require(not raw or raw.endswith(b"\n"), "Incomplete claim ledger")
    rows = {}
    for line in raw.split(b"\n")[:-1]:
        row = json_object(line)
        claim_id = row.get("claim_id")
        require(row.get("schema") == SCHEMA and isinstance(claim_id, str)
                and CLAIM_ID.fullmatch(claim_id) and claim_id not in rows
                and row.get("time_grade") in ("A", "B"), "Invalid or duplicate ledger claim")
        rows[claim_id] = row
    return raw, rows


def time_counts(rows):
    counts = {
        grade: {"claims": 0, "missing_time_proof": 0, "missing_written_at": 0,
                "missing_published_at": 0, "missing_observation_start": 0}
        for grade in ("A", "B")
    }
    for row in rows:
        group = counts[row["time_grade"]]
        written = external_time(row["written_at"]) is None
        published = external_time(row["published_at"]) is None
        missing_start = window_start((row.get("horizon") or {}).get("start")) is None
        group["claims"] += 1
        group["missing_time_proof"] += written and published
        group["missing_written_at"] += row["written_at"]["value"] is None
        group["missing_published_at"] += row["published_at"]["value"] is None
        group["missing_observation_start"] += missing_start
    return counts


def ig_key_counts(rows):
    superseded = {row["supersedes"] for row in rows if "supersedes" in row}
    counts = {"confirmed": 0, "inferred": 0, "legacy": 0}
    for row in rows:
        if row["source_kind"] == "ig" and row["claim_id"] not in superseded:
            counts[row["source_ref"].get("key_status", "legacy")] += 1
    return counts


def new_rows(incoming, existing):
    added = []
    superseded = {row["supersedes"] for row in existing.values() if "supersedes" in row}
    for row, text in incoming:
        previous = existing.get(row["claim_id"])
        if previous is not None:
            require(previous["source_ref"]["sha256"] == row["source_ref"]["sha256"]
                    and previous["text_sha256"] == row["text_sha256"],
                    "Claim ID collision")
            evidence_fields = ("written_at", "published_at", "horizon", "strategy_refs",
                               "supersedes", "evidence", "approval", "dry_run")
            require(all(previous.get(field) == row.get(field) for field in evidence_fields),
                    "Existing claim has different evidence; no rows were updated")
            continue
        if "supersedes" in row:
            old_id = row["supersedes"]
            old = existing.get(old_id)
            require(old is not None and old_id not in superseded
                    and old["source_kind"] == row["source_kind"]
                    and old["source_ref"]["key"] == row["source_ref"]["key"]
                    and (row["source_kind"] != "podcast"
                         or old["source_ref"]["path"] == row["source_ref"]["path"]),
                    "Supersedes must refer to an existing claim for the same source item")
            superseded.add(old_id)
        added.append((row, text))
    return added


def store(args, incoming, source, imported, *, select_rows=None, unpublished=None):
    root = private_dir(args.data_dir, create=True)
    lock = regular_file(root / ".brain.lock")
    with os.fdopen(os.open(lock, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600), "rb") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        ledger = root / "claims.jsonl"
        raw, existing = read_ledger(ledger)
        candidates, issues = select_rows(incoming, existing) if select_rows else (incoming, [])
        added = [] if issues else new_rows(candidates, existing)
        new_data = b"".join(encode(row) + b"\n" for row, _ in added)
        receipt = {
            "schema": "brain-claim-import-receipt/v1",
            "action": args.command,
            "imported_at": imported,
            "source_ref": source,
            "added": len(added),
            "duplicates": len(incoming) - len(added),
            "by_time_grade": time_counts(
                existing.get(row["claim_id"], row) for row, _ in incoming
            ),
        }
        if unpublished is not None:
            receipt["unpublished"] = unpublished
            receipt["dry_run"] = args.allow_dry_run
            receipt["by_ig_key_status"] = ig_key_counts([*existing.values(), *(row for row, _ in added)])
        if issues:
            receipt.update(issues=issues, duplicates=0, rejected=len(incoming))
        receipt_raw = encode(receipt) + b"\n"
        receipts = private_child(root, "receipts")
        receipt_path = regular_file(
            receipts / f"{imported[:10]}-{args.command}-{sha256(receipt_raw)[:12]}.json"
        )
        if added:
            originals = private_child(root, "claim-texts")
            for row, text in added:
                path = regular_file(originals / f"{row['text_sha256']}.txt")
                if path.exists():
                    require(path.read_bytes() == text, "Stored claim original fails its fingerprint")
                else:
                    write_atomic(path, text)
            # Keep every existing byte and publish the whole batch in one rename.
            write_atomic(ledger, raw + new_data)
        write_atomic(receipt_path, receipt_raw)
    return receipt


def parse_args(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for command in ("import-podcast", "import-map"):
        sub = commands.add_parser(command)
        sub.add_argument("--data-dir", required=True, type=Path)
        sub.add_argument("--repo", required=True, type=Path, help="local Git repository")
        sub.add_argument("--commit", required=True, help="full source commit SHA")
        sub.add_argument("--path", required=True, help="source path inside the commit")
        sub.add_argument("--evidence", type=Path, help="private time and strategy evidence")
        if command == "import-map":
            sub.add_argument("--release-manifest", required=True, type=Path)
            sub.add_argument("--approved-copy", required=True, type=Path)
            sub.add_argument("--release-receipt", required=True, type=Path)
    show = commands.add_parser("show")
    show.add_argument("--data-dir", required=True, type=Path)
    show.add_argument("claim_id")
    stats = commands.add_parser("stats")
    stats.add_argument("--data-dir", required=True, type=Path)
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    try:
        if args.command in ("show", "stats"):
            _, rows = read_ledger(private_dir(args.data_dir) / "claims.jsonl")
            if args.command == "show":
                result = rows.get(args.claim_id)
                require(result is not None, "Claim ID not found")
            else:
                result = {"by_time_grade": time_counts(rows.values()),
                          "by_ig_key_status": ig_key_counts(rows.values())}
        else:
            private_dir(args.data_dir)
            imported = datetime.now(timezone.utc).isoformat()
            loader = import_podcast if args.command == "import-podcast" else import_map
            incoming, source = loader(args, imported)
            result = store(args, incoming, source, imported)
        print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
    except ClaimError as exc:
        print(f"claims: {exc}", file=sys.stderr)
        return 1
    except (OSError, ValueError, TypeError, KeyError) as exc:
        print(f"claims: invalid or unavailable input ({type(exc).__name__})", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
