"""Validate offline market evidence before recording a map's factor claims."""

from datetime import date, datetime, time, timezone
import json
import os
from pathlib import Path
import re
import stat

import claims
from settle_store import private_directory, private_path
from storage import parse_json


def checked_path(path):
    path = Path(path).expanduser().absolute()
    if any(p.is_symlink() or p.name in (".git", "..") for p in (path, *path.parents)):
        raise ValueError("unsafe_path")
    return private_path(path)


def read_object(path, source_repo=None):
    # A pinned private Git source may be read from its checkout. Ledger and market
    # paths always go through checked_path, which rejects Git and symlink paths.
    if source_repo and path.absolute().is_relative_to(source_repo.resolve()):
        path = path.absolute()
        if path != path.resolve():
            raise ValueError("unsafe_path")
    else:
        path = checked_path(path)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
            raise ValueError("invalid_file")
        raw = stream.read()
    value = parse_json(raw)
    if not isinstance(value, dict):
        raise ValueError("invalid_object")
    return value, raw


def cutoff(value):
    if isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        day = datetime.fromisoformat(value).date()
        return datetime.combine(day, time(23, 59, 59), claims.TAIPEI)
    stamp = claims.timestamp(value)
    if stamp is None:
        raise ValueError("as_of")
    return stamp


def verify_card(evidence, code, manifest, manifest_sha, market_dir):
    if not isinstance(evidence, dict):
        raise ValueError("missing_evidence")
    if evidence.get("horizon") not in ("short", "swing", "medium"):
        raise ValueError("horizon")
    if evidence.get("code") != code:
        raise ValueError("representative_code_mismatch")
    digest = evidence.get("cardSha256")
    if not isinstance(digest, str) or not re.fullmatch("[a-f0-9]{64}", digest):
        raise ValueError("card_sha256")
    instant = cutoff(manifest["as_of"])
    matches = [row for row in manifest["cards"] if isinstance(row, dict) and row.get("code") == code]
    if len(matches) != 1 or matches[0].get("card_sha256") != digest:
        raise ValueError("card_sha256_not_in_manifest")
    row = matches[0]
    reported = evidence.get("missingDatasets")
    if (not isinstance(reported, list) or not all(isinstance(name, str) for name in reported)
            or reported != sorted(set(reported))):
        raise ValueError("invalid_missingDatasets")
    if reported != row["missing_datasets"]:
        raise ValueError("missingDatasets_mismatch")
    path = Path(row["path"])
    if path.parts != ("cards", manifest["as_of"], code + ".json"):
        raise ValueError("invalid_card_file")
    document, _ = read_object(market_dir / path)
    body = document.get("body")
    if (document.get("schema") != "rk-card/v1" or not isinstance(body, dict)
            or body.get("code") != code or cutoff(body.get("as_of")) != instant
            or document.get("card_sha256") != digest or claims.sha256(claims.encode(body)) != digest):
        raise ValueError("card_sha256_mismatch")
    if set(reported) != {g["dataset"] for g in body["missing"]}:
        raise ValueError("missing_datasets")
    return {"horizon": evidence["horizon"], "card_sha256": digest, "evidence_list_sha256": manifest_sha,
            "missing_datasets": reported, "exit_code": row["exit_code"]}


def validity_issues(direction_id, cells, as_of, approval_day):
    issues = []
    for name, cell in cells:
        value = cell.get("validUntil") if isinstance(cell, dict) else None
        try:
            day = date.fromisoformat(value) if isinstance(value, str) else None
        except ValueError:
            day = None
        if day is None or day.isoformat() != value:
            reason = "valid_until_missing"
            value = None  # Never echo an untrusted string or object.
        elif day < as_of:
            reason = "valid_until_before_as_of"
        elif approval_day is not None and day < approval_day:
            reason = "valid_until_before_approval"
        else:
            continue
        issues.append({"direction_id": direction_id, "reason": reason, "cell": name, "valid_until": value})
    return issues


def factor_claims(bundle, manifest, manifest_sha, source, written, approval, approval_day, imported, market_dir):
    directions = bundle.get("directions")
    if not isinstance(directions, list) or not directions:
        raise ValueError("directions")
    ids = [d.get("id") if isinstance(d, dict) else None for d in directions]
    if not all(type(i) is int for i in ids) or len(set(ids)) != len(ids):
        raise ValueError("direction_id")
    as_of = date.fromisoformat(bundle["evidenceList"]["asOf"])
    incoming = []
    issues = []
    ordinal = 0
    for index, direction in enumerate(directions):
        direction_id = direction["id"]
        factors = direction.get("factors")
        if not isinstance(factors, dict):
            issues.append({"direction_id": direction_id, "reason": "factors"})
            continue
        cells = [(name, factors.get(name)) for name in claims.MAP_FACTORS]
        first = ordinal + 1
        ordinal += len(cells)  # Keep B3 IDs stable even when an earlier direction fails.
        invalid = validity_issues(direction_id, cells + [("valuation", direction.get("valuation"))],
                                  as_of, approval_day)
        if invalid:
            issues.extend(invalid)
            continue
        representative = direction.get("representative")
        code = representative.get("code") if isinstance(representative, dict) else None
        if not isinstance(code, str) or not re.fullmatch("[0-9]{4,6}[A-Z]?", code):
            issues.append({"direction_id": direction_id, "reason": "representative.code"})
            continue
        try:
            evidence = verify_card(direction.get("evidence"), code, manifest, manifest_sha, market_dir)
        except (KeyError, OSError, TypeError, ValueError) as exc:
            # Diagnostics must never echo raw values, a private path, or a claim.
            reason = str(exc) if str(exc) in EVIDENCE_REASONS else "invalid_card_file"
            issues.append({"direction_id": direction_id, "reason": reason})
            continue
        for number, (name, cell) in enumerate(cells, first):
            text = claims.claim_text(cell, ("level", "reason"))
            row, _ = claims.make_claim("map", source, number, f"{direction_id}/{name}",
                f"/directions/{index}/factors/{name}", representative, text, written,
                claims.time_proof(), claims.source_horizon(cell.get("window")), {}, imported)
            row.update(evidence=evidence, approval=approval, dry_run=approval is None)
            incoming.append((row, text))
    return incoming, issues


EVIDENCE_REASONS = {"missing_evidence", "horizon", "card_sha256", "as_of", "as_of_mismatch",
                    "written_at", "as_of_after_written_at", "card_sha256_not_in_manifest",
                    "card_sha256_mismatch", "missing_datasets", "representative_code_mismatch",
                    "invalid_missingDatasets", "missingDatasets_mismatch"}


def run_ingest(args):
    try:
        bundle, raw = read_object(args.judgment, args.source_repo)
        if bundle.get("schema") != "imap.judgment/v3" or not isinstance(bundle.get("bundleId"), str):
            raise ValueError("invalid_judgment")
        manifest, manifest_raw = read_object(args.evidence)
        if manifest.get("schema") != "rk-evidence/v1" or not isinstance(manifest.get("cards"), list):
            raise ValueError("invalid_evidence_manifest")
        manifest_sha = claims.sha256(manifest_raw)
        check_manifest(bundle, manifest, manifest_sha)
        source, written, approval, approval_day = judgment_source(args, bundle, raw, manifest["as_of"])
        imported = datetime.now(timezone.utc).isoformat()
        market_dir = args.market_dir or Path(os.environ.get("RK_MARKET_DIR")
                                             or Path(os.environ.get("RK_HOME", "~/rk-data")).expanduser() / "market")
        incoming, issues = factor_claims(bundle, manifest, manifest_sha, source, written, approval,
                                         approval_day, imported, market_dir)
        added = 0
        if incoming and not issues:
            private_directory(checked_path(args.data_dir))
            added = claims.store(args, incoming, source, imported)["added"]
        print(json.dumps({"added": added, "issues": issues}, sort_keys=True))
        return 3 if issues else 0
    except (claims.ClaimError, KeyError, OSError, TypeError, ValueError) as exc:
        reason = str(exc) if str(exc) in INPUT_REASONS else "invalid_input"
        print(json.dumps({"issues": [{"reason": reason}]}))
        return 3


INPUT_REASONS = {"invalid_judgment", "invalid_evidence_manifest", "directions", "direction_id",
                 "source_ref", "written_at", "as_of_after_written_at", "evidenceList",
                 "evidence_list_sha256", "asOf", "toolCommit", "approval", "staging_required",
                 "exit_code", "missing_datasets", "exit_code_missing_datasets_mismatch"}


def check_manifest(bundle, manifest, digest):
    binding = bundle.get("evidenceList")
    if not isinstance(binding, dict) or binding.get("schema") != "rk-evidence/v1":
        raise ValueError("evidenceList")
    if binding.get("sha256") != digest:
        raise ValueError("evidence_list_sha256")
    day = binding.get("asOf")
    if (not isinstance(day, str) or not re.fullmatch("[0-9]{4}-[0-9]{2}-[0-9]{2}", day)
            or day != manifest.get("as_of") or date.fromisoformat(day).isoformat() != day):
        raise ValueError("asOf")
    commit = binding.get("toolCommit")
    if (not isinstance(commit, str) or not re.fullmatch("[0-9a-f]{40}", commit)
            or commit != manifest.get("tool_commit")):
        raise ValueError("toolCommit")
    for row in manifest["cards"]:
        if not isinstance(row, dict):
            raise ValueError("invalid_evidence_manifest")
        status = row.get("exit_code")
        if type(status) is not int or status not in (0, 3, 42, 43):
            raise ValueError("exit_code")
        gaps = row.get("missing_datasets")
        if not isinstance(gaps, list) or not all(isinstance(name, str) for name in gaps):
            raise ValueError("missing_datasets")
        if (status != 0) != bool(gaps):
            raise ValueError("exit_code_missing_datasets_mismatch")


def verify_approval(args, bundle_id, bundle_sha):
    approval, raw = read_object(args.approval, args.source_repo)
    if (args.approval.name != bundle_id + ".json"
            or args.judgment.name != args.approval.name
            or approval.get("schema") != "imap.approval/v1" or approval.get("status") != "adopted"
            or approval.get("bundleId", bundle_id) != bundle_id
            or approval.get("bundleSha256") != bundle_sha or not approval.get("decidedAt")):
        raise ValueError("approval")
    return claims.sha256(raw), approval["decidedAt"]


def git_source(args, bundle_id, raw):
    repo, commit = args.source_repo, args.source_commit
    if not repo or not commit or not re.fullmatch("[0-9a-f]{40}", commit):
        raise ValueError("source_ref")
    origin = claims.git(repo, "remote", "get-url", "origin", check=False)
    url = origin.stdout.decode().strip().removesuffix(".git")
    if origin.returncode or url not in ("https://github.com/qw2811569/jcv-courses",
                                        "git@github.com:qw2811569/jcv-courses",
                                        "ssh://git@github.com/qw2811569/jcv-courses"):
        raise ValueError("source_ref")
    # Use already-fetched tracking refs; ingestion is offline.
    remote = claims.git(repo, "for-each-ref", "--format=%(refname)", "--contains", commit,
                        "refs/remotes/origin").stdout
    if not remote.strip():
        raise ValueError("source_ref")
    if args.judgment.resolve().is_relative_to(repo.resolve()):
        path = args.judgment.resolve().relative_to(repo.resolve()).as_posix()
    else:
        paths = claims.git(repo, "ls-tree", "-r", "--name-only", "-z", commit).stdout.decode().split("\0")
        matches = [p for p in paths if Path(p).parts[-2:] == ("judgment", bundle_id + ".json")]
        if len(matches) != 1:
            raise ValueError("source_ref")
        path = matches[0]
    if claims.git_blob(repo, commit, path) != raw:
        raise ValueError("source_ref")
    clock = claims.git(repo, "show", "-s", "--format=%cI", commit).stdout.decode().strip()
    return {"kind": "git_object", "repo": str(repo.resolve()), "commit": commit, "path": path}, clock


def staging_allowed(args):
    if not args.allow_dry_run:
        return False
    root = checked_path(args.data_dir)
    try:
        info = (root / ".staging").lstat()
    except FileNotFoundError:
        return False
    return stat.S_ISREG(info.st_mode) and info.st_size == 0 and info.st_nlink == 1


def judgment_source(args, bundle, raw, as_of):
    digest = claims.sha256(raw)
    source = {"kind": "local_file", "path": str(args.judgment.absolute()), "sha256": digest}
    times = []
    approval = None
    approval_day = None
    if args.approval:
        approval, decided = verify_approval(args, bundle["bundleId"], digest)
        source["approval_sha256"] = approval
        times.append((decided, "approval", approval))
    elif not staging_allowed(args):
        raise ValueError("staging_required")
    if args.source_commit or args.source_repo:
        git_ref, clock = git_source(args, bundle["bundleId"], raw)
        source["git_object"] = git_ref
        if args.approval and args.approval.absolute().is_relative_to(args.source_repo.resolve()):
            relative = args.approval.resolve().relative_to(args.source_repo.resolve()).as_posix()
            if claims.sha256(claims.git_blob(args.source_repo, git_ref["commit"], relative)) != approval:
                raise ValueError("approval")
        times.append((clock, "git_commit", git_ref["commit"]))
    if args.written_at and not any(claims.window_start(args.written_at) == claims.window_start(value)
                                   for value, _, _ in times):
        raise ValueError("written_at")
    for value, kind, _ in times:
        stamp = claims.window_start(value)
        if stamp is None:
            raise ValueError("written_at")
        if stamp <= cutoff(as_of):
            raise ValueError("as_of_after_written_at")
        if kind == "approval":
            try:
                approval_day = stamp.astimezone(claims.TAIPEI).date()
            except OverflowError:
                raise ValueError("approval") from None
    if not times:
        return source, claims.time_proof(), approval, approval_day
    value, kind, ref = min(times, key=lambda item: claims.window_start(item[0]))
    return source, claims.time_proof(value, kind, ref), approval, approval_day
