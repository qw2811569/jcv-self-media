"""Record whole published IG posts from a private, offline export."""

from datetime import datetime, timezone
import json
import re

import claims
from ingest_map import checked_path, staging_allowed
from settle_store import private_directory
from settlement_validation import publication_errors
from storage import parse_json


POST = re.compile(r"(EP[0-9]+)-.+-IG內文\.md")
NOTES = re.compile(r"^[ \t]*（不貼）[ \t]*來源(?:[：:]|[ \t]*$)", re.MULTILINE)
# Exclude identifiers, date/decimal fragments and common quantities.
CODE = re.compile(r"(?<![A-Za-z0-9_])(?<![0-9][.:/-])[0-9]{4,6}"
                  r"(?![A-Za-z0-9_]|[.:/-][0-9]|[ \t]*(?:年|月|日|元|萬|億|張|股(?!價)|點|人|%|％))")


def episode_basis(record):
    if "episode_basis" not in record:
        return None
    basis = record["episode_basis"]
    claims.require(isinstance(basis, dict)
                   and basis.keys() == {"status", "rule", "ref", "ref_created_at"}
                   and basis["status"] == "inferred"
                   and basis["rule"] == "latest_drive_file_before_publish"
                   and isinstance(basis["ref"], str) and basis["ref"].strip(),
                   "invalid_episode_basis")
    created = claims.timestamp(basis["ref_created_at"])
    published = claims.timestamp(record["published_at"])
    claims.require(created is not None and published is not None and created <= published,
                   "invalid_episode_basis")
    return basis


def publications(path):
    path = checked_path(path)
    claims.require(path.is_file(), "invalid_manifest")
    records = parse_json(path.read_bytes())
    if isinstance(records, dict):
        records = [records]
    claims.require(isinstance(records, list), "invalid_manifest")
    entries = {}
    for record in records:
        claims.require(isinstance(record, dict), "invalid_record")
        name = record.get("file")
        claims.require(isinstance(name, str) and POST.fullmatch(name) and "/" not in name, "invalid_filename")
        claims.require(name not in entries, "duplicate_record")
        value, proof = record.get("published_at"), record.get("proof")
        stamp = {"value": value, "proof": proof}
        claims.require(not publication_errors(stamp), "published_at_unpaired")
        claims.require("published_at" in record and "proof" in record, "invalid_record")
        if value is not None:
            claims.require(claims.timestamp(value) is not None and isinstance(proof, dict)
                           and proof.get("kind") == "buffer_sent"
                           and isinstance(proof.get("ref"), str) and proof["ref"].strip(),
                           "invalid_publication")
            stamp = claims.time_proof(value, "buffer_sent", proof["ref"].strip())
        entries[name] = stamp, episode_basis(record)
    return entries


def read_posts(args, imported):
    entries = publications(args.published)
    incoming, unpublished = [], []
    for path in sorted(checked_path(args.input_dir).iterdir()):
        match = POST.fullmatch(path.name)
        if not match:
            continue
        stamp, basis = entries.pop(path.name, (None, None))
        if not stamp or stamp["value"] is None:
            unpublished.append(path.name)
            continue
        claims.require(not path.is_symlink() and path.is_file(), "invalid_file")
        raw = path.read_bytes()
        post = raw.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")
        body = NOTES.split(post, maxsplit=1)[0].rstrip("\n")
        claims.require(body.strip(), "empty_post")
        source = {"kind": "local_file", "path": path.name, "sha256": claims.sha256(raw),
                  "key_status": "inferred" if basis else "confirmed", "key_basis": basis}
        row, text = claims.make_claim("ig", source, 1, match[1], None, {}, body.encode(),
                                      claims.time_proof(), stamp, None, {}, imported)
        row["stock_codes"] = list(dict.fromkeys(CODE.findall(body))) or None
        row["dry_run"] = args.allow_dry_run
        incoming.append((row, text))
    claims.require(not entries, "missing_post")
    return incoming, unpublished


def publication_second(row):
    instant = claims.timestamp(row["published_at"]["value"])
    claims.require(instant is not None, "invalid_publication")
    return instant.astimezone(timezone.utc).replace(microsecond=0)


def episode_revision(row, previous):
    ref, old = row["source_ref"], previous["source_ref"]
    # Missing legacy fields stay missing on a normal replay.
    if (old.get("key_status", "confirmed") == ref["key_status"]
            and old.get("key_basis") == ref["key_basis"]):
        return None
    if old["path"] != ref["path"] or old["sha256"] != ref["sha256"]:
        return None
    # Only the episode annotation and revision bookkeeping may change.
    expected = dict(previous, claim_id=row["claim_id"], imported_at=row["imported_at"],
                    dry_run=previous.get("dry_run", False),
                    source_ref=dict(old, key_status=ref["key_status"], key_basis=ref["key_basis"]))
    expected.pop("supersedes", None)
    claims.require(row == expected, "existing_claim_evidence_differs")
    prefix, ordinal = previous["claim_id"].rsplit("-", 1)
    return dict(row, claim_id=f"{prefix}-{int(ordinal) + 1}", supersedes=previous["claim_id"])


def select_rows(incoming, existing):
    # Under .brain.lock, find the last revision of each series within an episode.
    latest, seen, proofs = {}, {}, set()
    for row in existing.values():
        if row["source_kind"] == "ig":
            latest[row["source_ref"]["path"]] = row
            seen[row["claim_id"]] = row
            proof = row["published_at"]["proof"]
            claims.require(isinstance(proof, dict) and isinstance(proof.get("ref"), str),
                           "invalid_publication")
            proofs.add(proof["ref"].strip())

    fresh, issues = [], []
    for row, text in incoming:
        ref = row["source_ref"]
        name = ref["path"]
        original = seen.get(row["claim_id"])
        previous = latest.get(name)
        if original:
            claims.require(original["source_ref"]["sha256"] == ref["sha256"], "claim_id_collision")
            # A replay of retired content must never supersede its replacement.
            if not previous or previous["source_ref"]["sha256"] != ref["sha256"]:
                previous = original
        proof_id = row["published_at"]["proof"]["ref"]
        if previous:
            if previous.get("dry_run", False) != row["dry_run"]:
                issues.append({"file": name, "reason": "dry_run_mismatch"})
                continue
            if previous["text_sha256"] == row["text_sha256"]:
                # Includes an exact replay and edits confined to the private notes.
                if any(previous[key] != row[key] for key in ("published_at", "first_available_at")):
                    issues.append({"file": name, "reason": "existing_claim_evidence_differs"})
                elif previous is latest.get(name):
                    revision = episode_revision(row, previous)
                    if revision:
                        fresh.append((revision, text))
                continue
            row["supersedes"] = previous["claim_id"]
        if proof_id in proofs or (previous and publication_second(row) <= publication_second(previous)):
            issues.append({"file": name, "reason": "published_proof_reused"})
            continue
        proofs.add(proof_id)
        seen[row["claim_id"]] = row
        fresh.append((row, text))
    return fresh, issues


def run_ingest(args):
    try:
        if args.allow_dry_run and not staging_allowed(args):
            raise claims.ClaimError("staging_required")
        imported = datetime.now(timezone.utc).isoformat()
        incoming, unpublished = read_posts(args, imported)
        args.data_dir = checked_path(args.data_dir)
        private_directory(args.data_dir)
        sources = [row["source_ref"] for row, _ in incoming]
        receipt = claims.store(args, incoming, sources, imported, select_rows=select_rows,
                               unpublished=unpublished)
        print(json.dumps(receipt, ensure_ascii=False, sort_keys=True))
        return 3 if receipt.get("issues") else 0
    except (claims.ClaimError, OSError, ValueError, TypeError, KeyError) as exc:
        reason = str(exc) if isinstance(exc, claims.ClaimError) else "invalid_input"
        print(json.dumps({"issues": [{"reason": reason}]}))
        return 3
